// Bearer auth for /api/mcp.
//
// The member id always comes from the token row. Tool arguments are never
// consulted. The Memberstack plan is loaded live and cached for at most
// 60 seconds. A missing admin key, a Memberstack error, a canceled plan,
// or a tier that is not eligible fails closed.

const { AuthError, accessFromMember } = require('./membership');
const {
  TOKEN_PREFIX,
  mcpEnabled,
  isMcpEligible,
  tierDenialMessage,
  rateCaps,
  planCacheTtl,
} = require('./mcp-config');
const { hashToken, bearerSecret } = require('./mcp-tokens');

function createPlanCache(options) {
  const opts = options || {};
  const ttlMs = opts.ttlMs == null ? 60000 : opts.ttlMs;
  const now = opts.now || (() => Date.now());
  const map = new Map();
  return {
    ttl: ttlMs,
    get(id) {
      const row = map.get(id);
      if (!row) return null;
      if (now() - row.at > ttlMs) {
        map.delete(id);
        return null;
      }
      return row.value;
    },
    set(id, value) {
      map.set(id, { at: now(), value });
    },
    clear() {
      map.clear();
    },
  };
}

let memberstackClient = null;
let memberstackKey = '';
function defaultGetMember(id, env) {
  const source = env || process.env;
  const key = source.MEMBERSTACK_SECRET_KEY;
  if (!key) throw new AuthError('Membership verification is not configured', 503);
  if (!memberstackClient || memberstackKey !== key) {
    memberstackClient = require('@memberstack/admin').init(key);
    memberstackKey = key;
  }
  return memberstackClient.members.retrieve({ id }).then((res) => (res && res.data) || null);
}

function rpcError(statusCode, id, code, message, extraHeaders) {
  return {
    statusCode,
    headers: Object.assign({
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Protocol-Version',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    }, extraHeaders || {}),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: id === undefined ? null : id,
      error: { code, message },
    }),
  };
}

function disabledResponse() {
  return rpcError(503, null, -32000, 'FORGE connections are turned off.');
}

function statusToCode(status) {
  if (status === 401) return -32001;
  if (status === 403) return -32002;
  if (status === 429) return -32003;
  return -32000;
}

async function loadAccess(memberId, options) {
  const cache = options.cache;
  const cached = cache ? cache.get(memberId) : null;
  if (cached) return { access: cached, cached: true };
  const getMember = options.getMember || defaultGetMember;
  let member;
  try {
    member = await getMember(memberId, options.env || process.env);
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError('Could not verify membership', 503);
  }
  const access = accessFromMember(memberId, member);
  if (cache) cache.set(memberId, access);
  return { access, cached: false };
}

async function authenticateMcp(event, options) {
  const opts = options || {};
  const env = opts.env || process.env;
  const store = opts.store;
  const secret = bearerSecret(event);
  const requestId = opts.requestId === undefined ? null : opts.requestId;

  function fail(status, message, log, extraHeaders) {
    return {
      ok: false,
      response: rpcError(status, requestId, statusToCode(status), message, extraHeaders),
      log: log || null,
    };
  }

  if (!secret || secret.length > 200 || secret.indexOf(TOKEN_PREFIX) !== 0) {
    return fail(401, 'Invalid or revoked token', null, { 'WWW-Authenticate': 'Bearer realm="forge-mcp"' });
  }

  let token;
  try {
    token = await store.findByHash(hashToken(secret));
  } catch (err) {
    console.error('mcp token lookup failed', err && err.message);
    return fail(503, 'FORGE connections are temporarily unavailable.');
  }
  if (!token || token.revokedAt) {
    return fail(401, 'Invalid or revoked token', null, { 'WWW-Authenticate': 'Bearer realm="forge-mcp"' });
  }

  const logBase = { memberId: token.memberstackId, tokenId: token.id };

  let loaded;
  try {
    loaded = await loadAccess(token.memberstackId, opts);
  } catch (err) {
    const status = err && err.statusCode ? err.statusCode : 503;
    return fail(status, (err && err.message) || 'Could not verify membership', Object.assign({
      toolName: 'auth',
      status: status === 403 ? 'denied' : 'error',
      errorCode: 'plan_unavailable',
    }, logBase));
  }

  const access = loaded.access;
  if (!isMcpEligible(access, env)) {
    const message = access.active ? tierDenialMessage(env) : 'Active membership required';
    return fail(403, message, Object.assign({
      toolName: 'auth',
      status: 'denied',
      errorCode: access.active ? 'tier' : 'inactive',
    }, logBase));
  }

  const caps = opts.rateCaps || rateCaps(env);
  const now = opts.now ? opts.now() : new Date();
  let rate;
  try {
    rate = await store.consumeRate({
      tokenId: token.id,
      now,
      minuteCap: caps.minute,
      hourCap: caps.hour,
    });
  } catch (err) {
    console.error('mcp rate limit failed', err && err.message);
    return fail(503, 'FORGE connections are temporarily unavailable.', Object.assign({
      toolName: 'auth',
      status: 'error',
      errorCode: 'rate_unavailable',
    }, logBase));
  }
  if (!rate || rate.ok === false) {
    const code = rate && rate.code === 'hour' ? 'hour' : 'minute';
    const cap = code === 'hour' ? caps.hour : caps.minute;
    const unit = code === 'hour' ? 'hour' : 'minute';
    return fail(429, 'This token has reached its limit of ' + cap + ' requests per ' + unit + '.', Object.assign({
      toolName: 'auth',
      status: 'rate_limited',
      errorCode: code,
    }, logBase), { 'Retry-After': code === 'hour' ? '3600' : '60' });
  }

  try {
    await store.touchToken(token.id, now.toISOString());
  } catch (err) {
    console.error('mcp last-used update failed', err && err.message);
  }

  return {
    ok: true,
    token,
    access,
    rate,
    now,
  };
}

module.exports = {
  createPlanCache,
  loadAccess,
  authenticateMcp,
  disabledResponse,
  rpcError,
  defaultGetMember,
};
