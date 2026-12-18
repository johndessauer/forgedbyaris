// Memberstack-authenticated Guided Setup endpoint.
// GET reads the current member's buy box. POST and PUT upsert fields
// and can mark a step done or saved for later. The member id comes
// from the session, never from the request body.

const { json, preflight } = require('./http');
const { enforceMembership } = require('./membership');
const lib = require('./buy-box');
const { createSupabaseStore } = require('./buy-box-store');

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
};

function noStore(res) {
  res.headers = Object.assign({}, CORS_HEADERS, res.headers, { 'Cache-Control': 'no-store' });
  return res;
}

function fail(status, message, extra) {
  return noStore(json(status, Object.assign({ error: message }, extra || {})));
}

function readBody(event) {
  if (event && event.body && String(event.body).length > 20000) return { error: 'too_large' };
  try {
    const payload = JSON.parse((event && event.body) || '{}');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { error: 'invalid' };
    return { payload };
  } catch (err) {
    return { error: 'invalid' };
  }
}

function storeFor(options) {
  if (options.store) return options.store;
  const { supabase } = require('./supabase-client');
  return createSupabaseStore(supabase);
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

function payloadFor(row) {
  const box = lib.presentBuyBox(row, row && row.member_id);
  return {
    buy_box: box,
    completed_count: box.completed_count,
    completed_steps: box.completed_steps,
  };
}

function createBuyBoxHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') {
      return { statusCode: 200, headers: Object.assign({}, CORS_HEADERS, { 'Cache-Control': 'no-store' }), body: '' };
    }
    const method = event.httpMethod;
    if (method !== 'GET' && method !== 'POST' && method !== 'PUT') return fail(405, 'Method not allowed');
    const gated = await gateMember(event, options);
    if (gated.response) return gated.response;
    const store = storeFor(options);
    try {
      if (method === 'GET') {
        const row = await store.getBuyBox(gated.memberId);
        return noStore(json(200, payloadFor(row)));
      }
      const parsed = readBody(event);
      if (parsed.error) return fail(400, 'Invalid JSON body');
      const cleaned = lib.cleanUpsertInput(parsed.payload);
      if (cleaned.error) return fail(400, cleaned.error);
      const at = options.now ? options.now() : new Date();
      const stamp = at instanceof Date ? at.toISOString() : new Date(at).toISOString();
      const saved = await store.upsertBuyBox({
        memberId: gated.memberId,
        patch: cleaned.value.patch,
        completedSteps: cleaned.value.completedSteps,
        markStep: cleaned.value.markStep,
        markDone: cleaned.value.markDone,
        updatedAt: stamp,
      });
      return noStore(json(200, payloadFor(saved)));
    } catch (err) {
      if (missingTables(err)) return fail(503, lib.MISSING_TABLE_MESSAGE);
      console.error('buy-box request failed', err && err.message);
      return fail(500, 'Server error');
    }
  };
}

module.exports = {
  createBuyBoxHandler,
};
