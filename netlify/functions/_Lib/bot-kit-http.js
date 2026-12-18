// HTTP handlers for the FORGE Bot Kit.
//
// GET  /api/bot-kit/installer  bearer forge_mcp_...  text/plain script
// POST /api/bot-kit/checkin    bearer forge_mcp_...  { kit_version }
// GET  /api/bot-kit/status     Memberstack session
//
// Installer and check-in use the same token hash and the same fail-closed
// live Memberstack check as /api/mcp. They do not spend the MCP rate budget.
// MCP_ENABLED off answers 503 before any token lookup.

const { json, preflight } = require('./http');
const { AuthError } = require('./membership');
const { loadAccess } = require('./mcp-auth');
const config = require('./mcp-config');
const { hashToken, bearerSecret } = require('./mcp-tokens');
const { createSupabaseStore } = require('./mcp-store');
const kit = require('./bot-kit');

function noStore(res) {
  res.headers = Object.assign({}, res.headers, { 'Cache-Control': 'no-store' });
  return res;
}

function fail(status, message, extraHeaders) {
  return noStore(Object.assign(json(status, { error: message }), {
    headers: Object.assign({}, json(status, { error: message }).headers, extraHeaders || {}, { 'Cache-Control': 'no-store' }),
  }));
}

function unauthorized() {
  return fail(401, 'Invalid or revoked token', { 'WWW-Authenticate': 'Bearer realm="forge-mcp"' });
}

function storeFor(options) {
  if (options.store) return options.store;
  return createSupabaseStore(require('./supabase-client').supabase);
}

function readJson(event) {
  if (event && event.body && String(event.body).length > 4000) return { error: 'too_large' };
  try {
    const payload = JSON.parse((event && event.body) || '{}');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { error: 'invalid' };
    return { payload };
  } catch (err) {
    return { error: 'invalid' };
  }
}

async function authenticateKitBearer(event, options) {
  const opts = options || {};
  const env = opts.env || process.env;
  if (!config.mcpEnabled(env)) {
    return { ok: false, response: fail(503, 'FORGE connections are turned off.') };
  }
  const secret = bearerSecret(event);
  if (!secret || secret.length > 200 || secret.indexOf(config.TOKEN_PREFIX) !== 0) {
    return { ok: false, response: unauthorized() };
  }
  const store = opts.store;
  let token;
  try {
    token = await store.findByHash(hashToken(secret));
  } catch (err) {
    console.error('bot-kit token lookup failed', err && err.message);
    return { ok: false, response: fail(503, 'FORGE connections are temporarily unavailable.') };
  }
  if (!token || token.revokedAt) return { ok: false, response: unauthorized() };

  let loaded;
  try {
    loaded = await loadAccess(token.memberstackId, {
      env,
      cache: opts.cache,
      getMember: opts.getMember,
    });
  } catch (err) {
    const status = err instanceof AuthError && err.statusCode ? err.statusCode : 503;
    return { ok: false, response: fail(status, (err && err.message) || 'Could not verify membership') };
  }
  if (!config.isMcpEligible(loaded.access, env)) {
    const message = loaded.access.active ? config.tierDenialMessage(env) : 'Active membership required';
    return { ok: false, response: fail(403, message) };
  }
  return { ok: true, token, access: loaded.access };
}

function stamp(options) {
  const value = options.now ? options.now() : new Date();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  return date.toISOString();
}

function pickToken(tokens) {
  const active = (tokens || []).filter((row) => row && !row.revokedAt);
  const connected = active.filter((row) => row.kitInstalledAt);
  connected.sort((a, b) => String(b.kitInstalledAt).localeCompare(String(a.kitInstalledAt)));
  if (connected.length) return { token: connected[0], connected: true };
  active.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return { token: active[0] || null, connected: false };
}

function lastSeenAt(token, connected) {
  if (!connected || !token) return null;
  const installed = token.kitInstalledAt || '';
  const used = token.lastUsedAt || '';
  if (!installed && !used) return null;
  return used > installed ? used : (installed || used);
}

function statusBody(access, env, tokens) {
  const picked = pickToken(tokens);
  const connected = picked.connected;
  const token = picked.token;
  return {
    enabled: config.mcpEnabled(env),
    eligible: config.isMcpEligible(access, env),
    latest_version: kit.BOT_KIT_VERSION,
    connected,
    installed_version: connected && token && token.kitVersion ? token.kitVersion : null,
    last_seen_at: lastSeenAt(token, connected),
    token_name: token && token.name ? token.name : null,
    installer_sha256: kit.getInstallerSha256(env),
    setup_message: kit.getSetupMessage(env),
  };
}

function createInstallerHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    const env = options.env || process.env;
    if (!config.mcpEnabled(env)) return fail(503, 'FORGE connections are turned off.');
    if (event.httpMethod !== 'GET') return fail(405, 'Method not allowed');
    const store = storeFor(options);
    const auth = await authenticateKitBearer(event, {
      env,
      store,
      getMember: options.getMember,
      cache: options.cache,
    });
    if (!auth.ok) return auth.response;
    const script = kit.getInstallerScript(env);
    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Forge-Kit-Version': kit.BOT_KIT_VERSION,
        'X-Forge-Kit-Sha256': kit.getInstallerSha256(env),
      },
      body: script,
    };
  };
}

function createCheckinHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    const env = options.env || process.env;
    if (!config.mcpEnabled(env)) return fail(503, 'FORGE connections are turned off.');
    if (event.httpMethod !== 'POST') return fail(405, 'Method not allowed');
    const store = storeFor(options);
    const auth = await authenticateKitBearer(event, {
      env,
      store,
      getMember: options.getMember,
      cache: options.cache,
    });
    if (!auth.ok) return auth.response;
    const parsed = readJson(event);
    if (parsed.error) return fail(400, 'Invalid JSON body');
    const version = kit.cleanKitVersion(parsed.payload.kit_version);
    if (version.error) return fail(400, version.error);
    const at = stamp(options);
    let saved;
    try {
      saved = await store.recordKitCheckin(auth.token.id, version.version, at);
    } catch (err) {
      console.error('bot-kit check-in failed', err && err.message);
      return fail(503, 'FORGE connections are temporarily unavailable.');
    }
    if (!saved) return unauthorized();
    return noStore(json(200, {
      ok: true,
      kit_version: saved.kitVersion,
      connected_at: saved.kitInstalledAt,
    }));
  };
}

function createStatusHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    const env = options.env || process.env;
    if (event.httpMethod !== 'GET') return fail(405, 'Method not allowed');
    const enforce = options.enforceMembership || require('./membership').enforceMembership;
    const gate = await enforce(event);
    if (gate.response) return noStore(gate.response);
    const store = storeFor(options);
    let tokens;
    try {
      tokens = await store.listKitTokens(gate.access.memberId);
    } catch (err) {
      console.error('bot-kit status failed', err && err.message);
      return fail(503, 'FORGE connections are temporarily unavailable.');
    }
    return noStore(json(200, statusBody(gate.access, env, tokens)));
  };
}

module.exports = {
  createInstallerHandler,
  createCheckinHandler,
  createStatusHandler,
  statusBody,
  pickToken,
};
