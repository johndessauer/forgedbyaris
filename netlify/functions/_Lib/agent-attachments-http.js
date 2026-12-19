// Memberstack-authenticated Command Center endpoints for listing,
// downloading, and deleting bot attachments. The member id comes from
// the session, never from the request body.

const { json, preflight } = require('./http');
const { enforceMembership } = require('./membership');
const lib = require('./agent-attachments');
const { createSupabaseStore } = require('./agent-attachments-store');
const { createSupabaseStore: createBuyBoxStore } = require('./buy-box-store');
const { createSupabaseStore: createInboxStore } = require('./agent-inbox-store');
const { createSupabaseData } = require('./mcp-data');
const reviewLib = require('./agent-attachments-review');

function noStore(res) {
  res.headers = Object.assign({}, res.headers, { 'Cache-Control': 'no-store' });
  return res;
}

function fail(status, message, extra) {
  return noStore(json(status, Object.assign({ error: message }, extra || {})));
}

function readBody(event) {
  if (event && event.body && String(event.body).length > 8000) return { error: 'too_large' };
  if (!event || event.body == null || event.body === '') return { payload: {} };
  try {
    const payload = JSON.parse(event.body);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { error: 'invalid' };
    return { payload };
  } catch (err) {
    return { error: 'invalid' };
  }
}

function storesFor(options) {
  if (options.store) {
    return {
      store: options.store,
      buyBoxStore: options.buyBoxStore || null,
      inboxStore: options.inboxStore || null,
      loadDeal: options.loadDeal || null,
    };
  }
  const { supabase } = require('./supabase-client');
  const data = options.data || createSupabaseData(supabase);
  return {
    store: createSupabaseStore(supabase),
    buyBoxStore: options.buyBoxStore || createBuyBoxStore(supabase),
    inboxStore: options.inboxStore || createInboxStore(supabase),
    loadDeal: options.loadDeal || ((memberId, dealId) => data.getCrmDeal(memberId, dealId)),
  };
}

function missingTables(err) {
  return !!(err && (err.missingTables || lib.isMissingRelation(err)));
}

async function gateMember(event, options) {
  const enforce = options.enforceMembership || enforceMembership;
  const gate = await enforce(event);
  if (gate.response) return { response: noStore(gate.response) };
  return { memberId: gate.access.memberId, access: gate.access };
}

function createAttachmentsHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    const gated = await gateMember(event, options);
    if (gated.response) return gated.response;
    const bound = storesFor(options);
    const params = event.queryStringParameters || {};
    const parsed = event.httpMethod === 'GET' ? { payload: {} } : readBody(event);
    if (parsed.error) return fail(400, 'Invalid JSON body');
    const action = String(params.action || parsed.payload.action || '').trim().toLowerCase();

    try {
      if (event.httpMethod === 'GET' && (action === 'list' || (!action && (params.inbox_item_id || params.deal_id)))) {
        const inbox = lib.cleanUuid(params.inbox_item_id, 'inbox_item_id');
        if (inbox.error) return fail(400, inbox.error);
        const deal = lib.cleanUuid(params.deal_id, 'deal_id');
        if (deal.error) return fail(400, deal.error);
        if (!inbox.value && !deal.value) return fail(400, 'inbox_item_id or deal_id is required.');
        const items = await bound.store.list(gated.memberId, {
          inboxItemId: inbox.value,
          dealId: deal.value,
        }, lib.clampLimit(params.limit));
        return noStore(json(200, { items }));
      }

      if (event.httpMethod === 'GET' && action === 'download') {
        const id = lib.cleanUuid(params.id, 'id');
        if (id.error || !id.value) return fail(400, 'id is required.');
        const row = await bound.store.get(gated.memberId, id.value);
        if (!row) return fail(404, 'Attachment not found');
        lib.assertMemberPath(gated.memberId, row.storage_path);
        const url = await bound.store.signedDownloadUrl(row.storage_path, row.file_name);
        if (!url) return fail(404, 'Attachment not found');
        return noStore(json(200, {
          url,
          file_name: row.file_name,
          mime_type: row.mime_type,
          size_bytes: row.size_bytes,
        }));
      }

      if (event.httpMethod === 'POST' && action === 'review') {
        const id = lib.cleanUuid(parsed.payload.id, 'id');
        if (id.error || !id.value) return fail(400, 'id is required.');
        const result = await reviewLib.reviewAttachment({
          store: bound.store,
          memberId: gated.memberId,
          id: id.value,
          prompt: parsed.payload.prompt,
          buyBoxStore: bound.buyBoxStore,
          inboxStore: bound.inboxStore,
          loadDeal: bound.loadDeal,
          env: options.env || process.env,
          fetch: options.fetch || fetch,
        });
        return noStore(json(200, result));
      }

      const wantsDelete = (event.httpMethod === 'POST' && action === 'delete')
        || event.httpMethod === 'DELETE';
      if (wantsDelete) {
        const rawId = parsed.payload.id || params.id;
        const id = lib.cleanUuid(rawId, 'id');
        if (id.error || !id.value) return fail(400, 'id is required.');
        const removed = await bound.store.remove(gated.memberId, id.value);
        if (!removed) return fail(404, 'Attachment not found');
        if (removed.storage_path) {
          try { await bound.store.removeObject(removed.storage_path); }
          catch (storageErr) { console.error('agent-attachments storage delete failed', storageErr && storageErr.message); }
        }
        return noStore(json(200, { deleted: true, id: removed.id }));
      }

      if (event.httpMethod !== 'GET' && event.httpMethod !== 'POST' && event.httpMethod !== 'DELETE') {
        return fail(405, 'Method not allowed');
      }
      return fail(400, 'Unknown action');
    } catch (err) {
      if (missingTables(err)) return fail(503, lib.MISSING_TABLES_MESSAGE);
      if (err && err.statusCode) return fail(err.statusCode, err.message);
      console.error('agent-attachments failed', err && err.message);
      return fail(500, 'Server error');
    }
  };
}

module.exports = {
  createAttachmentsHandler,
};
