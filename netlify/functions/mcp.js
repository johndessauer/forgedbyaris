// Remote MCP endpoint. Stateless Streamable HTTP / JSON-RPC.
//
// POST /api/mcp
//   Authorization: Bearer forge_mcp_...
//   initialize, ping, tools/list, tools/call
//
// MCP_ENABLED must be true. Every call checks the token hash, that it is
// not revoked, and that the member's live plan is still eligible.
// The member id comes from the token row only.

const config = require('./_Lib/mcp-config');
const { createPlanCache, authenticateMcp, disabledResponse, rpcError } = require('./_Lib/mcp-auth');
const { dispatch, encodeBody, failure } = require('./_Lib/mcp-protocol');
const { createSupabaseStore } = require('./_Lib/mcp-store');
const { createSupabaseData } = require('./_Lib/mcp-data');
const { createSupabaseStore: createAgentStore } = require('./_Lib/agent-inbox-store');
const { createSupabaseStore: createBuyBoxStore } = require('./_Lib/buy-box-store');
const { createSupabaseStore: createAttachmentStore } = require('./_Lib/agent-attachments-store');

let sharedCache = null;

function cacheFor(env, override) {
  if (override) return override;
  const ttl = config.planCacheTtl(env);
  if (!sharedCache || sharedCache.ttl !== ttl) sharedCache = createPlanCache({ ttlMs: ttl });
  return sharedCache;
}

function corsHeaders(contentType, extra) {
  return Object.assign({
    'Content-Type': contentType || 'application/json',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Protocol-Version',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }, extra || {});
}

function preflight() {
  return { statusCode: 204, headers: corsHeaders('application/json'), body: '' };
}

function send(event, status, body, extra) {
  const encoded = encodeBody(event, body);
  return {
    statusCode: status,
    headers: corsHeaders(encoded.contentType, extra),
    body: encoded.body,
  };
}

function resources(options, env) {
  if (options.store && options.data && options.skipTraceStore) {
    return {
      store: options.store,
      data: options.data,
      skipTraceStore: options.skipTraceStore,
      agentStore: options.agentStore || null,
      buyBoxStore: options.buyBoxStore || null,
      attachmentStore: options.attachmentStore || null,
    };
  }
  const { supabase } = require('./_Lib/supabase-client');
  return {
    store: options.store || createSupabaseStore(supabase),
    data: options.data || createSupabaseData(supabase, env),
    skipTraceStore: options.skipTraceStore || require('./_Lib/skip-trace-store').createSupabaseStore(supabase),
    agentStore: options.agentStore || createAgentStore(supabase),
    buyBoxStore: options.buyBoxStore || createBuyBoxStore(supabase),
    attachmentStore: options.attachmentStore || createAttachmentStore(supabase),
  };
}

async function safeLog(store, entry) {
  if (!entry || !entry.memberId || !entry.toolName) return;
  try {
    await store.logUsage(entry);
  } catch (err) {
    console.error('mcp audit log failed', err && err.message);
  }
}

function attemptedTool(message) {
  if (!message || typeof message.method !== 'string') return '';
  if (message.method === 'tools/call' && message.params && typeof message.params.name === 'string') {
    return message.params.name;
  }
  return message.method;
}

function blockVendor() {
  throw new Error('vendor calls are not part of this connection');
}

function createHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    const env = options.env || process.env;
    if (!config.mcpEnabled(env)) return disabledResponse();
    if (event.httpMethod !== 'POST') {
      return rpcError(405, null, -32601, 'POST a JSON-RPC message to this endpoint.');
    }

    const started = Date.now();
    let message;
    try {
      message = JSON.parse(event.body || '');
    } catch (err) {
      return rpcError(400, null, -32700, 'Parse error');
    }
    if (Array.isArray(message) || !message || typeof message !== 'object') {
      return rpcError(400, null, -32600, 'Batch requests are not supported.');
    }

    const bound = resources(options, env);
    const auth = await authenticateMcp(event, {
      env,
      store: bound.store,
      getMember: options.getMember,
      cache: cacheFor(env, options.cache),
      now: options.now,
      requestId: Object.prototype.hasOwnProperty.call(message, 'id') ? message.id : null,
      rateCaps: options.rateCaps,
    });
    if (!auth.ok) {
      if (auth.log) {
        auth.log.toolName = attemptedTool(message) || auth.log.toolName;
        auth.log.durationMs = Date.now() - started;
        await safeLog(bound.store, auth.log);
      }
      return auth.response;
    }

    const ctx = {
      env,
      memberId: auth.token.memberstackId,
      token: auth.token,
      access: auth.access,
      rate: auth.rate,
      now: auth.now,
      store: bound.store,
      data: bound.data,
      skipTraceStore: bound.skipTraceStore,
      agentStore: bound.agentStore,
      buyBoxStore: bound.buyBoxStore,
      attachmentStore: bound.attachmentStore,
      previewCount: options.previewCount || defaultPreviewCount,
      countProperties: options.countProperties || null,
      searchProperties: options.searchProperties || null,
      fetch: options.fetch || blockVendor,
    };

    let dispatched;
    try {
      dispatched = await dispatch(message, ctx);
    } catch (err) {
      console.error('mcp dispatch failed', err && err.message);
      dispatched = {
        status: 500,
        body: failure(message.id, -32603, 'Internal error'),
        log: { toolName: attemptedTool(message) || 'mcp', status: 'error', errorCode: 'internal' },
      };
    }
    if (dispatched.log) {
      await safeLog(bound.store, {
        memberId: auth.token.memberstackId,
        tokenId: auth.token.id,
        toolName: dispatched.log.toolName,
        status: dispatched.log.status,
        errorCode: dispatched.log.errorCode || null,
        durationMs: Date.now() - started,
      });
    }
    return send(event, dispatched.status, dispatched.body);
  };
}

function defaultPreviewCount(params) {
  return require('./_Lib/property-search-core').previewCount(params);
}

exports.handler = createHandler();
exports.createHandler = createHandler;
