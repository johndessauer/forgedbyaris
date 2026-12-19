// Memberstack-authenticated CRM endpoints for Agent Inbox and the
// Bot Activity Feed. The member id comes from the session, never from
// the request body. Missing migration tables answer 503 and leave the
// rest of CRM alone.

const { json, preflight } = require('./http');
const { enforceMembership } = require('./membership');
const lib = require('./agent-inbox');
const { createSupabaseStore } = require('./agent-inbox-store');
const { createSupabaseStore: createMcpStore } = require('./mcp-store');
const { createSupabaseStore: createAttachmentStore } = require('./agent-attachments-store');
const attachService = require('./agent-attachments-service');

function noStore(res) {
  res.headers = Object.assign({}, res.headers, { 'Cache-Control': 'no-store' });
  return res;
}

function fail(status, message, extra) {
  return noStore(json(status, Object.assign({ error: message }, extra || {})));
}

function readBody(event) {
  if (event && event.body && String(event.body).length > 30000) return { error: 'too_large' };
  try {
    const payload = JSON.parse((event && event.body) || '{}');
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
      mcpStore: options.mcpStore || null,
      attachmentStore: options.attachmentStore || null,
    };
  }
  const { supabase } = require('./supabase-client');
  return {
    store: createSupabaseStore(supabase),
    mcpStore: options.mcpStore || createMcpStore(supabase),
    attachmentStore: options.attachmentStore || createAttachmentStore(supabase),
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

function createInboxHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    if (event.httpMethod !== 'GET') return fail(405, 'Method not allowed');
    const gated = await gateMember(event, options);
    if (gated.response) return gated.response;
    const params = event.queryStringParameters || {};
    const filter = lib.cleanInboxFilter(params.status);
    if (filter.error) return fail(400, filter.error);
    const bound = storesFor(options);
    try {
      const pendingCount = await bound.store.countPending(gated.memberId);
      const items = await attachService.attachToInboxItems(
        bound.attachmentStore,
        gated.memberId,
        await bound.store.listInbox(gated.memberId, filter.value, lib.LIMITS.inboxList)
      );
      return noStore(json(200, {
        pending_count: pendingCount,
        status: filter.value,
        items: items,
      }));
    } catch (err) {
      if (missingTables(err)) return fail(503, lib.MISSING_TABLES_MESSAGE);
      console.error('agent-inbox list failed', err && err.message);
      return fail(500, 'Server error');
    }
  };
}

function createReviewHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    if (event.httpMethod !== 'POST') return fail(405, 'Method not allowed');
    const gated = await gateMember(event, options);
    if (gated.response) return gated.response;
    const parsed = readBody(event);
    if (parsed.error) return fail(400, 'Invalid JSON body');
    const review = lib.cleanReviewInput(parsed.payload);
    if (review.error) return fail(400, review.error);
    const bound = storesFor(options);
    const at = options.now ? options.now() : new Date();
    const stamp = at instanceof Date ? at.toISOString() : new Date(at).toISOString();
    try {
      const current = await bound.store.getInboxItem(gated.memberId, review.value.id);
      if (!current) return fail(404, 'Draft not found');
      const patch = {
        id: review.value.id,
        memberId: gated.memberId,
        status: lib.reviewStatus(review.value.decision),
        reviewedAt: stamp,
      };
      if (review.value.decision === 'edit_approve') {
        if (review.value.draftSubject != null) patch.draftSubject = review.value.draftSubject;
        if (review.value.draftBody != null) patch.draftBody = review.value.draftBody;
      }
      const saved = await bound.store.reviewItem(patch);
      if (!saved) return fail(404, 'Draft not found');
      const title = lib.reviewActivityTitle(review.value.decision, saved);
      try {
        await bound.store.logEvent({
          memberId: gated.memberId,
          eventType: lib.reviewEventType(review.value.decision),
          title: title,
          detail: saved.action_label + (saved.property_address ? ' · ' + saved.property_address : ''),
          inboxItemId: saved.id,
          metadata: { decision: review.value.decision, status: saved.status },
          createdAt: stamp,
        });
      } catch (logErr) {
        console.error('agent-inbox review activity failed', logErr && logErr.message);
      }
      const pendingCount = await bound.store.countPending(gated.memberId);
      return noStore(json(200, {
        item: saved,
        pending_count: pendingCount,
        activity_title: title,
      }));
    } catch (err) {
      if (missingTables(err)) return fail(503, lib.MISSING_TABLES_MESSAGE);
      if (err && err.code === 'already_reviewed') return fail(409, err.message);
      console.error('agent-inbox review failed', err && err.message);
      return fail(500, 'Server error');
    }
  };
}

function createActivityHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    if (event.httpMethod !== 'GET') return fail(405, 'Method not allowed');
    const gated = await gateMember(event, options);
    if (gated.response) return gated.response;
    const bound = storesFor(options);
    try {
      const events = await bound.store.listEvents(gated.memberId, lib.LIMITS.activityList);
      let usage = [];
      if (bound.mcpStore && bound.mcpStore.listUsage) {
        try {
          usage = await bound.mcpStore.listUsage(gated.memberId, lib.LIMITS.activityList);
        } catch (usageErr) {
          console.error('agent-activity usage log failed', usageErr && usageErr.message);
          usage = [];
        }
      }
      return noStore(json(200, {
        items: lib.mergeActivityFeed(events, usage, lib.LIMITS.activityList),
      }));
    } catch (err) {
      if (missingTables(err)) return fail(503, lib.MISSING_TABLES_MESSAGE);
      console.error('agent-activity list failed', err && err.message);
      return fail(500, 'Server error');
    }
  };
}

module.exports = {
  createInboxHandler,
  createReviewHandler,
  createActivityHandler,
};
