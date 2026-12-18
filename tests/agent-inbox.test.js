// Agent Inbox, Bot Activity Feed, MCP staging tools, and XSS-safe CRM render.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { PLAN_IDS } = require('../netlify/functions/_Lib/plans');
const config = require('../netlify/functions/_Lib/mcp-config');
const tokenLib = require('../netlify/functions/_Lib/mcp-tokens');
const storeLib = require('../netlify/functions/_Lib/mcp-store');
const inboxLib = require('../netlify/functions/_Lib/agent-inbox');
const inboxStore = require('../netlify/functions/_Lib/agent-inbox-store');
const { createPlanCache } = require('../netlify/functions/_Lib/mcp-auth');
const { createMemoryData } = require('../netlify/functions/_Lib/mcp-data');
const { createMemoryStore: skipMemory } = require('../netlify/functions/_Lib/skip-trace-store');
const { createHandler: mcpHandler } = require('../netlify/functions/mcp');
const { createInboxHandler, createReviewHandler, createActivityHandler } = require('../netlify/functions/_Lib/agent-inbox-http');
const kit = require('../netlify/functions/_Lib/bot-kit');
const ui = require('../assets/js/agent-command');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function pc(planId, status) {
  return { planId, status: status || 'ACTIVE' };
}

function member(planId, status) {
  return { id: 'mem_1', planConnections: [pc(planId, status)] };
}

function access(partial) {
  return Object.assign({
    memberId: 'mem_1',
    active: true,
    empire: true,
    comps: true,
    planConnections: [],
  }, partial || {});
}

async function issue(store, memberId, name) {
  const generated = tokenLib.generateToken();
  const saved = await store.createToken({
    memberId,
    name: name || 'Laptop',
    scopes: config.ALL_SCOPES.slice(),
    monthlySpendCapCents: 5000,
    tokenHash: generated.tokenHash,
    prefix: generated.prefix,
  });
  return { secret: generated.token, saved };
}

function mcpWorld(overrides) {
  const extra = overrides || {};
  const store = extra.store || storeLib.createMemoryStore();
  const agentStore = extra.agentStore || inboxStore.createMemoryStore();
  const data = extra.data || createMemoryData({});
  const skipTraceStore = extra.skipTraceStore || skipMemory();
  let current = extra.member || member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE');
  const handler = mcpHandler({
    env: Object.assign({ MCP_ENABLED: 'true' }, extra.env || {}),
    store,
    data,
    skipTraceStore,
    agentStore,
    cache: extra.cache || createPlanCache({ ttlMs: 60000 }),
    now: extra.now || (() => new Date('2026-12-18T21:00:00.000Z')),
    getMember: async () => current,
    previewCount: async () => ({ ok: true, count: 1, demo: true, billed: false }),
    fetch: async () => { throw new Error('vendor must not be called'); },
  });
  return { handler, store, agentStore, setMember(next) { current = next; } };
}

function mcpEvent(body, token) {
  return {
    httpMethod: 'POST',
    headers: { accept: 'application/json', authorization: token ? 'Bearer ' + token : '' },
    body: JSON.stringify(body),
  };
}

async function rpc(box, token, method, params) {
  const res = await box.handler(mcpEvent({ jsonrpc: '2.0', id: 1, method, params: params || {} }, token));
  return { status: res.statusCode, body: JSON.parse(res.body) };
}

function toolData(response) {
  return JSON.parse(response.body.result.content[0].text);
}

function sessionEvent(method, query, body) {
  return {
    httpMethod: method,
    queryStringParameters: query || {},
    body: body == null ? '' : (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

async function call(handler, event) {
  const res = await handler(event);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, headers: res.headers };
}

function sessionHandlers(extra) {
  const opts = extra || {};
  const store = opts.store || inboxStore.createMemoryStore();
  const mcpStore = opts.mcpStore || storeLib.createMemoryStore();
  let current = opts.access || access();
  const enforce = opts.enforceMembership || (async () => ({ access: current }));
  return {
    store,
    mcpStore,
    setAccess(next) { current = next; },
    inbox: createInboxHandler({ store, mcpStore, enforceMembership: enforce, now: opts.now }),
    review: createReviewHandler({ store, mcpStore, enforceMembership: enforce, now: opts.now || (() => new Date('2026-12-18T21:05:00.000Z')) }),
    activity: createActivityHandler({ store, mcpStore, enforceMembership: enforce }),
  };
}

const DRAFT = {
  action_type: 'loi_draft',
  title: 'Drafted LOI for 1842 Maple Ave',
  recipient_name: 'Patricia Reeves',
  recipient_contact: 'patricia@example.com',
  property_address: '1842 Maple Ave',
  draft_subject: 'Letter of Intent · 1842 Maple Ave',
  draft_body: 'We are prepared to offer $185,000 cash, close in 14 days.',
};

test('stage_agent_action writes a pending draft for the token member and never sends', async () => {
  const box = mcpWorld();
  const mine = await issue(box.store, 'mem_1');
  const other = await issue(box.store, 'mem_other');

  const staged = await rpc(box, mine.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: Object.assign({}, DRAFT, {
      member_id: 'mem_other',
      memberId: 'mem_other',
      memberstack_id: 'mem_other',
    }),
  });
  assert.equal(staged.status, 200);
  assert.equal(staged.body.result.isError, false);
  const data = toolData(staged);
  assert.equal(data.sent, false);
  assert.match(data.note, /Nothing was sent/);
  assert.equal(data.item.status, 'pending');
  assert.equal(data.item.title, DRAFT.title);
  assert.equal(data.item.draft_body, DRAFT.draft_body);
  assert.equal(JSON.stringify(data).includes('mem_other'), false);

  const mineRows = await box.agentStore.listInbox('mem_1', 'pending');
  const otherRows = await box.agentStore.listInbox('mem_other', 'pending');
  assert.equal(mineRows.length, 1);
  assert.equal(otherRows.length, 0);
  const events = await box.agentStore.listEvents('mem_1');
  assert.equal(events.length, 1);
  assert.equal(events[0].title, 'Drafted LOI for 1842 Maple Ave');
  assert.equal(events[0].detail, 'Waiting in Agent Inbox');
  assert.equal(events[0].event_type, 'draft');
  assert.equal((await box.agentStore.listEvents('mem_other')).length, 0);

  const listed = await rpc(box, mine.secret, 'tools/call', {
    name: 'list_agent_inbox',
    arguments: { member_id: 'mem_other', status: 'pending' },
  });
  const inbox = toolData(listed);
  assert.equal(inbox.pending_count, 1);
  assert.equal(inbox.items.length, 1);
  assert.equal(inbox.items[0].id, data.item.id);

  const foreign = await rpc(box, other.secret, 'tools/call', { name: 'list_agent_inbox', arguments: {} });
  assert.equal(toolData(foreign).items.length, 0);
  assert.equal(toolData(foreign).pending_count, 0);
});

test('stage_agent_action validates lengths and missing tables without breaking other tools', async () => {
  const box = mcpWorld();
  const issued = await issue(box.store, 'mem_1');

  const missingBody = await rpc(box, issued.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: { action_type: 'follow_up_text', title: 'Hi' },
  });
  assert.equal(missingBody.body.result.isError, true);
  assert.equal(toolData(missingBody).code, 'invalid');

  const tooLong = await rpc(box, issued.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: {
      action_type: 'follow_up_text',
      title: 'x'.repeat(201),
      draft_body: 'Hello',
    },
  });
  assert.equal(toolData(tooLong).code, 'invalid');
  assert.match(toolData(tooLong).error, /too long/);

  const badType = await rpc(box, issued.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: { action_type: 'send now!', title: 'Hi', draft_body: 'Hello' },
  });
  assert.equal(toolData(badType).code, 'invalid');

  const missing = mcpWorld({ agentStore: inboxStore.createMemoryStore({ missing: true }) });
  const key = await issue(missing.store, 'mem_1');
  const unavailable = await rpc(missing, key.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: DRAFT,
  });
  assert.equal(unavailable.body.result.isError, true);
  assert.equal(toolData(unavailable).code, 'unavailable');
  assert.match(toolData(unavailable).error, /add-agent-inbox-activity\.sql/);

  const account = await rpc(missing, key.secret, 'tools/call', { name: 'forge_get_account', arguments: {} });
  assert.equal(account.body.result.isError, false);
  const crm = await rpc(missing, key.secret, 'tools/call', { name: 'forge_crm_summary', arguments: {} });
  assert.equal(crm.body.result.isError, false);
});

test('GET /api/agent-inbox and review stay scoped to the signed-in member', async () => {
  const box = sessionHandlers();
  const staged = await box.store.stageItem({
    memberId: 'mem_1',
    actionType: 'follow_up_text',
    title: 'Follow-up text for Patricia Reeves',
    recipientName: 'Patricia Reeves',
    draftBody: 'Just checking in on Maple Ave.',
  });
  await box.store.stageItem({
    memberId: 'mem_other',
    actionType: 'offer_draft',
    title: 'Not yours',
    draftBody: 'Secret offer',
  });

  const pending = await call(box.inbox, sessionEvent('GET', { status: 'pending' }));
  assert.equal(pending.status, 200);
  assert.equal(pending.json.pending_count, 1);
  assert.equal(pending.json.items.length, 1);
  assert.equal(pending.json.items[0].id, staged.id);
  assert.equal(JSON.stringify(pending.json).includes('Secret offer'), false);
  assert.equal(JSON.stringify(pending.json).includes('mem_other'), false);

  const stolen = await call(box.review, sessionEvent('POST', {}, {
    id: staged.id,
    decision: 'approve',
    member_id: 'mem_other',
  }));
  assert.equal(stolen.status, 200);
  assert.equal(stolen.json.item.status, 'approved');
  assert.equal(stolen.json.pending_count, 0);
  assert.equal(stolen.json.activity_title, 'You approved: Follow-up text · Patricia Reeves');

  box.setAccess(access({ memberId: 'mem_other' }));
  const otherPending = await call(box.inbox, sessionEvent('GET', { status: 'all' }));
  assert.equal(otherPending.json.items.length, 1);
  assert.equal(otherPending.json.items[0].title, 'Not yours');

  const notOwned = await call(box.review, sessionEvent('POST', {}, { id: staged.id, decision: 'reject' }));
  assert.equal(notOwned.status, 404);

  const signedOut = createInboxHandler({
    store: box.store,
    enforceMembership: async () => ({ response: { statusCode: 401, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Authentication failed' }) } }),
  });
  assert.equal((await call(signedOut, sessionEvent('GET'))).status, 401);
});

test('edit and approve updates the draft and reject writes activity', async () => {
  const box = sessionHandlers();
  const loi = await box.store.stageItem({
    memberId: 'mem_1',
    actionType: 'loi_draft',
    title: 'Drafted LOI for 1842 Maple Ave',
    propertyAddress: '1842 Maple Ave',
    draftSubject: 'LOI',
    draftBody: 'Original LOI body',
  });
  const edited = await call(box.review, sessionEvent('POST', {}, {
    id: loi.id,
    decision: 'edit_approve',
    draft_subject: 'Letter of Intent · 1842 Maple Ave',
    draft_body: 'Updated LOI body',
    memberId: 'mem_other',
  }));
  assert.equal(edited.status, 200);
  assert.equal(edited.json.item.status, 'edited_approved');
  assert.equal(edited.json.item.draft_body, 'Updated LOI body');
  assert.equal(edited.json.activity_title, 'You edited and approved: Letter of Intent · 1842 Maple Ave');

  const again = await call(box.review, sessionEvent('POST', {}, { id: loi.id, decision: 'approve' }));
  assert.equal(again.status, 409);

  const text = await box.store.stageItem({
    memberId: 'mem_1',
    actionType: 'follow_up_text',
    title: 'Follow-up text for Patricia Reeves',
    recipientName: 'Patricia Reeves',
    draftBody: 'Hello Patricia',
  });
  const rejected = await call(box.review, sessionEvent('POST', {}, { id: text.id, decision: 'reject' }));
  assert.equal(rejected.status, 200);
  assert.equal(rejected.json.item.status, 'rejected');
  assert.equal(rejected.json.activity_title, 'You rejected: Follow-up text · Patricia Reeves');

  const reviewed = await call(box.inbox, sessionEvent('GET', { status: 'reviewed' }));
  assert.equal(reviewed.json.pending_count, 0);
  assert.equal(reviewed.json.items.length, 2);

  const bad = await call(box.review, sessionEvent('POST', {}, { id: text.id, decision: 'send' }));
  assert.equal(bad.status, 400);
});

test('activity feed merges human-readable MCP calls with inbox events', async () => {
  const mcpStore = storeLib.createMemoryStore();
  const box = sessionHandlers({ mcpStore });
  await box.store.logEvent({
    memberId: 'mem_1',
    eventType: 'draft',
    title: 'Drafted LOI for 1842 Maple Ave',
    detail: 'Waiting in Agent Inbox',
    createdAt: '2026-12-18T21:00:00.000Z',
  });
  await box.store.logEvent({
    memberId: 'mem_other',
    eventType: 'draft',
    title: 'Someone else drafted',
    createdAt: '2026-12-18T21:01:00.000Z',
  });
  await mcpStore.logUsage({
    memberId: 'mem_1',
    toolName: 'forge_list_crm_deals',
    status: 'ok',
    createdAt: '2026-12-18T20:59:00.000Z',
  });
  await mcpStore.logUsage({
    memberId: 'mem_1',
    toolName: 'forge_property_search_count',
    status: 'ok',
    createdAt: '2026-12-18T20:58:00.000Z',
  });
  await mcpStore.logUsage({
    memberId: 'mem_1',
    toolName: 'tools/list',
    status: 'ok',
    createdAt: '2026-12-18T20:57:00.000Z',
  });
  await mcpStore.logUsage({
    memberId: 'mem_other',
    toolName: 'forge_get_account',
    status: 'ok',
    createdAt: '2026-12-18T21:02:00.000Z',
  });
  await mcpStore.logUsage({
    memberId: 'mem_1',
    toolName: 'stage_agent_action',
    status: 'ok',
    createdAt: '2026-12-18T21:00:01.000Z',
  });

  const feed = await call(box.activity, sessionEvent('GET'));
  assert.equal(feed.status, 200);
  const titles = feed.json.items.map((item) => item.title);
  assert.deepEqual(titles, [
    'Drafted LOI for 1842 Maple Ave',
    'Looked up CRM deals',
    'Ran a property search count',
  ]);
  assert.equal(feed.json.items[0].detail, 'Waiting in Agent Inbox');
  assert.equal(JSON.stringify(feed.json).includes('Someone else'), false);
  assert.equal(JSON.stringify(feed.json).includes('mem_other'), false);
  assert.equal(JSON.stringify(feed.json).includes('forge_list_crm_deals'), false);
  assert.equal(JSON.stringify(feed.json).includes('tools/list'), false);
  feed.json.items.forEach((item) => {
    assert.equal(typeof item.title, 'string');
    assert.equal(item.title.indexOf('{'), -1);
  });
});

test('inbox APIs answer 503 when the migration tables are missing', async () => {
  const store = inboxStore.createMemoryStore({ missing: true });
  const box = sessionHandlers({ store });
  const listed = await call(box.inbox, sessionEvent('GET'));
  assert.equal(listed.status, 503);
  assert.match(listed.json.error, /add-agent-inbox-activity\.sql/);
  const reviewed = await call(box.review, sessionEvent('POST', {}, { id: 'inbox_1', decision: 'approve' }));
  assert.equal(reviewed.status, 503);
  const feed = await call(box.activity, sessionEvent('GET'));
  assert.equal(feed.status, 503);
});

test('CRM render escapes draft HTML and the page wires the new tabs', () => {
  const xss = '<img src=x onerror=alert(1)>';
  const inbox = ui.renderInbox({
    filter: 'pending',
    items: [{
      id: 'inbox_1',
      action_type: 'follow_up_email',
      title: 'Email ' + xss,
      recipient_name: 'Pat ' + xss,
      property_address: '1 Main ' + xss,
      draft_subject: 'Hello ' + xss,
      draft_body: 'Body ' + xss,
      status: 'pending',
    }],
  });
  assert.match(inbox, /Follow-up email/);
  assert.match(inbox, /Approve/);
  assert.match(inbox, /Edit &amp; Approve/);
  assert.match(inbox, /Copy/);
  assert.match(inbox, /Reject/);
  assert.match(inbox, /Recently reviewed/);
  assert.equal(inbox.includes(xss), false);
  assert.match(inbox, /Email &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(inbox, /Body &lt;img src=x onerror=alert\(1\)&gt;/);

  const empty = ui.renderInbox({ items: [], filter: 'pending' });
  assert.match(empty, /href="\/connect-bot"/);
  assert.match(empty, /Connect your bot/);

  const feed = ui.renderActivity({
    items: [{
      event_type: 'draft',
      title: 'Drafted ' + xss,
      detail: 'Waiting ' + xss,
      created_at: '2026-12-18T21:00:00.000Z',
    }],
  });
  assert.match(feed, /A record of what your bot did\./);
  assert.equal(feed.includes(xss), false);
  assert.match(feed, /Drafted &lt;img src=x onerror=alert\(1\)&gt;/);

  const html = read('crm.html');
  assert.match(html, /data-tab="inbox"/);
  assert.match(html, /Agent Inbox/);
  assert.match(html, /id="inbox-pending-badge"/);
  assert.match(html, /Activity Feed/);
  assert.match(html, /assets\/js\/agent-command\.js/);
  assert.match(html, /assets\/css\/agent-command\.css/);
  assert.match(html, /panel-inbox/);
  assert.match(html, /panel-activity/);
  const css = read('assets/css/agent-command.css');
  assert.match(css, /\.inbox-actions-edit \{ display: none; \}/);
  assert.match(css, /\.inbox-card\.editing \.inbox-actions-edit \{ display: flex; \}/);
  assert.equal(/\.inbox-actions, \.inbox-actions-edit \{\s*display: flex;/.test(css), false);

  const sql = read('sql/migrations/add-agent-inbox-activity.sql');
  assert.match(sql, /create table if not exists public\.agent_inbox_items/);
  assert.match(sql, /create table if not exists public\.agent_activity_events/);
  assert.match(sql, /agent_inbox_items_member_status_idx/);
  assert.match(sql, /member_id, status, created_at desc/);
  assert.match(sql, /agent_activity_events_member_idx/);
  assert.match(sql, /member_id, created_at desc/);
  assert.match(sql, /revoke all on table public\.agent_inbox_items from anon, authenticated/);
  assert.match(sql, /grant all on table public\.agent_inbox_items to service_role/);
  assert.match(sql, /revoke all on table public\.agent_activity_events from anon, authenticated/);
  assert.match(sql, /grant all on table public\.agent_activity_events to service_role/);
  assert.equal(/grant .+ to anon/i.test(sql), false);

  const toml = read('netlify.toml');
  assert.match(toml, /from = "\/api\/agent-inbox"/);
  assert.match(toml, /from = "\/api\/agent-inbox\/review"/);
  assert.match(toml, /from = "\/api\/agent-activity"/);

  assert.equal(kit.BOT_KIT_VERSION, '1.1.0');
  assert.match(kit.getInstallerScript(), /stage_agent_action/);
  assert.equal(ui.badgeText(0), '');
  assert.equal(ui.badgeText(3), '3');
  assert.equal(inboxLib.reviewActivityTitle('approve', { action_type: 'follow_up_text', recipient_name: 'Patricia Reeves' }), 'You approved: Follow-up text · Patricia Reeves');
});
