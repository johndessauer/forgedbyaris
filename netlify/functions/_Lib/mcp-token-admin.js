// Profile token API. Memberstack session auth, not the MCP bearer token.
// Create and list are scoped to the verified member. A client-supplied
// member id is ignored. The plaintext secret is returned once and is not
// stored.
//
// POST { action: 'create', name, scopes?, monthlySpendCapCents? }
// POST { action: 'revoke', id }
// GET  -> tokens, eligibility, endpoint, and whether MCP_ENABLED is on

const { json, preflight } = require('./http');
const { enforceMembership } = require('./membership');
const config = require('./mcp-config');
const tokenLib = require('./mcp-tokens');
const { createSupabaseStore } = require('./mcp-store');

const SECRET_WARNING = 'Copy this token now. FORGE stores only a hash and cannot show it again. Anyone with the token can read your FORGE account until you revoke it.';

function readBody(event) {
  try { return JSON.parse(event.body || '{}'); }
  catch (err) { return null; }
}

function stripIdentity(payload) {
  const copy = Object.assign({}, payload || {});
  delete copy.memberstack_id;
  delete copy.memberId;
  delete copy.member_id;
  delete copy.email;
  delete copy.token;
  delete copy.secret;
  return copy;
}

function publicToken(row) {
  if (!row) return row;
  const copy = Object.assign({}, row);
  delete copy.memberstackId;
  return copy;
}

function meta(access, env) {
  return {
    eligible: config.isMcpEligible(access, env),
    enabled: config.mcpEnabled(env),
    endpoint: config.endpointUrl(env),
    scopes: config.SCOPE_INFO,
    defaultMonthlySpendCapCents: config.DEFAULT_MONTHLY_SPEND_CAP_CENTS,
    maxActiveTokens: config.MAX_ACTIVE_TOKENS,
    eligibility: config.eligibleTier(env),
  };
}

function createHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    const env = options.env || process.env;
    const enforce = options.enforceMembership || enforceMembership;
    const gate = await enforce(event);
    if (gate.response) return gate.response;
    const access = gate.access;
    const memberId = access.memberId;
    const store = options.store || createSupabaseStore(require('./supabase-client').supabase);

    try {
      if (event.httpMethod === 'GET') {
        const tokens = (await store.listTokens(memberId)).map(publicToken);
        return json(200, Object.assign({ tokens }, meta(access, env)));
      }
      if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
      const payload = readBody(event);
      if (!payload) return json(400, { error: 'Invalid JSON body' });
      const body = stripIdentity(payload);

      if (body.action === 'create') {
        if (!config.isMcpEligible(access, env)) {
          return json(403, { error: config.tierDenialMessage(env) });
        }
        const name = tokenLib.cleanName(body.name);
        if (name.error) return json(400, { error: name.error });
        const scopes = tokenLib.cleanScopes(body.scopes);
        if (scopes.error) return json(400, { error: scopes.error });
        const cap = tokenLib.cleanSpendCap(body.monthlySpendCapCents);
        if (cap.error) return json(400, { error: cap.error });
        const active = await store.countActive(memberId);
        if (active >= config.MAX_ACTIVE_TOKENS) {
          return json(400, { error: 'You can have up to ' + config.MAX_ACTIVE_TOKENS + ' active connections. Revoke one to create another.' });
        }
        const generated = tokenLib.generateToken();
        const saved = await store.createToken({
          memberId,
          name: name.name,
          scopes: scopes.scopes,
          monthlySpendCapCents: cap.cents,
          tokenHash: generated.tokenHash,
          prefix: generated.prefix,
        });
        return json(201, {
          token: publicToken(saved),
          secret: generated.token,
          warning: SECRET_WARNING,
        });
      }

      if (body.action === 'revoke') {
        if (!body.id) return json(400, { error: 'id is required' });
        const revoked = await store.revokeToken(memberId, String(body.id), new Date().toISOString());
        if (!revoked) return json(404, { error: 'Token not found' });
        return json(200, { token: publicToken(revoked) });
      }

      return json(400, { error: 'Unknown action' });
    } catch (err) {
      console.error('mcp-tokens error', err && err.message);
      return json(500, { error: 'Server error' });
    }
  };
}

module.exports = { createHandler, SECRET_WARNING };
