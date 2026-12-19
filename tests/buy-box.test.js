// Investor Buy Box, Guided Setup API, MCP tools, Bot Kit 1.3.0, and CRM helpers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { PLAN_IDS } = require('../netlify/functions/_Lib/plans');
const config = require('../netlify/functions/_Lib/mcp-config');
const tokenLib = require('../netlify/functions/_Lib/mcp-tokens');
const storeLib = require('../netlify/functions/_Lib/mcp-store');
const inboxStore = require('../netlify/functions/_Lib/agent-inbox-store');
const buyBoxLib = require('../netlify/functions/_Lib/buy-box');
const buyBoxStore = require('../netlify/functions/_Lib/buy-box-store');
const { createBuyBoxHandler } = require('../netlify/functions/_Lib/buy-box-http');
const { createPlanCache } = require('../netlify/functions/_Lib/mcp-auth');
const { createMemoryData } = require('../netlify/functions/_Lib/mcp-data');
const { createMemoryStore: skipMemory } = require('../netlify/functions/_Lib/skip-trace-store');
const { createHandler: mcpHandler } = require('../netlify/functions/mcp');
const kit = require('../netlify/functions/_Lib/bot-kit');
const ui = require('../assets/js/command-center');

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
  const boxes = extra.buyBoxStore || buyBoxStore.createMemoryStore();
  const data = extra.data || createMemoryData({});
  const skipTraceStore = extra.skipTraceStore || skipMemory();
  let current = extra.member || member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE');
  const handler = mcpHandler({
    env: Object.assign({ MCP_ENABLED: 'true' }, extra.env || {}),
    store,
    data,
    skipTraceStore,
    agentStore,
    buyBoxStore: boxes,
    cache: extra.cache || createPlanCache({ ttlMs: 60000 }),
    now: extra.now || (() => new Date('2026-12-18T22:00:00.000Z')),
    getMember: async () => current,
    previewCount: async () => ({ ok: true, count: 1, demo: true, billed: false }),
    fetch: async () => { throw new Error('vendor must not be called'); },
  });
  return { handler, store, agentStore, buyBoxStore: boxes, setMember(next) { current = next; } };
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

function sessionEvent(method, body) {
  return {
    httpMethod: method,
    queryStringParameters: {},
    body: body == null ? '' : (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

async function call(handler, event) {
  const res = await handler(event);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, headers: res.headers };
}

function sessionHandler(extra) {
  const opts = extra || {};
  const store = opts.store || buyBoxStore.createMemoryStore();
  let current = opts.access || access();
  const enforce = opts.enforceMembership || (async () => ({ access: current }));
  return {
    store,
    setAccess(next) { current = next; },
    handler: createBuyBoxHandler({
      store,
      enforceMembership: enforce,
      now: opts.now || (() => new Date('2026-12-18T22:05:00.000Z')),
    }),
  };
}

test('buy box helpers bound fields, count steps, and ignore a caller member id', () => {
  const cleaned = buyBoxLib.cleanUpsertInput({
    member_id: 'mem_other',
    bot_name: '  Atlas  ',
    primary_market: 'Northwest Indiana',
    deal_score_floor: 70,
    mark_step: 'market',
    mark_done: true,
  });
  assert.equal(cleaned.error, undefined);
  assert.equal(cleaned.value.patch.botName, 'Atlas');
  assert.equal(cleaned.value.patch.dealScoreFloor, 70);
  assert.equal(cleaned.value.markStep, 'market');
  assert.equal(cleaned.value.markDone, true);
  assert.equal(buyBoxLib.completedCount({ bot: true, market: true }), 2);
  assert.equal(buyBoxLib.cleanUpsertInput({ deal_score_floor: 140 }).error.includes('deal_score_floor'), true);
  assert.equal(buyBoxLib.cleanUpsertInput({ completed_steps: { nope: true } }).error.includes('completed_steps'), true);
  const presented = buyBoxLib.presentBuyBox({
    member_id: 'mem_1',
    bot_name: 'Atlas',
    completed_steps: { bot: true, market: false, strategy: false, buy_box: false },
    updated_at: '2026-12-18T22:00:00.000Z',
  });
  assert.equal(presented.completed_count, 1);
  assert.match(buyBoxLib.formatBuyBoxForAris(presented), /INVESTOR BUY BOX/);
  assert.match(buyBoxLib.formatBuyBoxForAris(presented), /Atlas/);
});

test('GET /api/buy-box returns the session member and POST/PUT upsert without trusting body identity', async () => {
  const box = sessionHandler();
  const empty = await call(box.handler, sessionEvent('GET'));
  assert.equal(empty.status, 200);
  assert.equal(empty.json.completed_count, 0);
  assert.equal(empty.json.buy_box.bot_name, null);

  const saved = await call(box.handler, sessionEvent('POST', {
    member_id: 'mem_other',
    bot_name: 'Atlas',
    primary_market: 'Northwest Indiana',
    mark_step: 'bot',
    mark_done: true,
  }));
  assert.equal(saved.status, 200);
  assert.equal(saved.json.buy_box.bot_name, 'Atlas');
  assert.equal(saved.json.buy_box.member_id, 'mem_1');
  assert.equal(saved.json.completed_count, 1);
  assert.equal(saved.json.completed_steps.bot, true);

  const later = await call(box.handler, sessionEvent('PUT', {
    strategies: 'Wholesale',
    monthly_profit_goal: '$10,000',
    mark_step: 'strategy',
    mark_done: false,
  }));
  assert.equal(later.status, 200);
  assert.equal(later.json.buy_box.strategies, 'Wholesale');
  assert.equal(later.json.buy_box.bot_name, 'Atlas');
  assert.equal(later.json.completed_steps.strategy, false);
  assert.equal(later.json.completed_count, 1);

  const other = sessionHandler({ access: access({ memberId: 'mem_2' }), store: box.store });
  const isolated = await call(other.handler, sessionEvent('GET'));
  assert.equal(isolated.json.buy_box.bot_name, null);

  const signedOut = createBuyBoxHandler({
    store: box.store,
    enforceMembership: async () => ({ response: { statusCode: 401, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Authentication failed' }) } }),
  });
  assert.equal((await call(signedOut, sessionEvent('GET'))).status, 401);

  const missing = sessionHandler({ store: buyBoxStore.createMemoryStore({ missing: true }) });
  const unavailable = await call(missing.handler, sessionEvent('GET'));
  assert.equal(unavailable.status, 503);
  assert.match(unavailable.json.error, /add-investor-buy-box\.sql/);

  const bad = await call(box.handler, sessionEvent('POST', '{'));
  assert.equal(bad.status, 400);
  const wrong = await call(box.handler, sessionEvent('PATCH', { bot_name: 'Nope' }));
  assert.equal(wrong.status, 405);
});

test('get_buy_box and update_buy_box stay on the token member and log activity', async () => {
  const box = mcpWorld();
  const mine = await issue(box.store, 'mem_1');
  await issue(box.store, 'mem_other');

  const empty = await rpc(box, mine.secret, 'tools/call', { name: 'get_buy_box', arguments: { member_id: 'mem_other' } });
  assert.equal(empty.body.result.isError, false);
  assert.equal(toolData(empty).completed_count, 0);

  const updated = await rpc(box, mine.secret, 'tools/call', {
    name: 'update_buy_box',
    arguments: {
      member_id: 'mem_other',
      bot_name: 'Atlas',
      primary_market: 'Northwest Indiana',
      strategies: 'Wholesale',
      buy_box_summary: 'Brick ranches under $180k',
      max_offer_rule: '70% of ARV minus repairs',
      mark_step: 'buy_box',
      mark_done: true,
    },
  });
  assert.equal(updated.body.result.isError, false);
  const saved = toolData(updated);
  assert.equal(saved.buy_box.bot_name, 'Atlas');
  assert.equal(saved.buy_box.member_id, 'mem_1');
  assert.equal(saved.completed_steps.buy_box, true);
  assert.equal(JSON.stringify(saved).includes('mem_other'), false);

  const read = await rpc(box, mine.secret, 'tools/call', { name: 'get_buy_box', arguments: {} });
  assert.equal(toolData(read).buy_box.primary_market, 'Northwest Indiana');
  assert.match(toolData(read).note, /Score every deal/);

  const otherToken = await issue(box.store, 'mem_other');
  const otherRead = await rpc(box, otherToken.secret, 'tools/call', { name: 'get_buy_box', arguments: {} });
  assert.equal(toolData(otherRead).buy_box.bot_name, null);

  const events = await box.agentStore.listEvents('mem_1', 10);
  assert.equal(events.length, 1);
  assert.match(events[0].title, /Updated your Buy Box/);
  assert.match(events[0].detail, /1 of 4/);

  const invalid = await rpc(box, mine.secret, 'tools/call', {
    name: 'update_buy_box',
    arguments: { deal_score_floor: 140 },
  });
  assert.equal(invalid.body.result.isError, true);

  const missing = mcpWorld({ buyBoxStore: buyBoxStore.createMemoryStore({ missing: true }) });
  const missingToken = await issue(missing.store, 'mem_1');
  const unavailable = await rpc(missing, missingToken.secret, 'tools/call', { name: 'get_buy_box', arguments: {} });
  assert.equal(unavailable.body.result.isError, true);
  assert.equal(toolData(unavailable).code, 'unavailable');
});

test('Bot Kit 1.3.0 installer verifies the connection and installs Start Here skills', () => {
  assert.equal(kit.BOT_KIT_VERSION, '1.3.0');
  const script = kit.getInstallerScript();
  assert.match(script, /kit_version":"1.3.0"/);
  assert.match(script, /forge_count_properties/);
  assert.match(script, /forge_search_properties/);
  assert.match(script, /forge_create_crm_deal/);
  assert.match(script, /get_buy_box/);
  assert.match(script, /list_agent_inbox/);
  assert.match(script, /UpdateSkill forge-start-here/);
  assert.match(script, /UpdateProfile/);
  assert.match(script, /update_buy_box/);
  assert.match(script, /forge-deal-underwriter/);
  assert.match(script, /forge-loi-drafter/);
  assert.match(script, /forge-crm-followup/);
  assert.match(script, /forge-operating-rules/);
  assert.equal(script.includes(kit.INSTALLED_MESSAGE), true);
  assert.match(kit.getSetupMessage(), /Start Here/);
});

test('Command Center and Guided Setup helpers stay XSS-safe and CRM wires the new surfaces', () => {
  const xss = '<img src=x onerror=alert(1)>';
  const strip = ui.renderStrip({
    bot: { connected: true, installed_version: '1.2.0', last_seen_at: '2026-12-18T22:00:00.000Z' },
    pendingCount: 2,
    completedCount: 3,
    activityItems: [{ title: 'Updated ' + xss }],
  });
  assert.match(strip, /Your Bot/);
  assert.match(strip, /Connected/);
  assert.match(strip, /Kit v1\.2\.0/);
  assert.match(strip, /Needs You/);
  assert.match(strip, /3 of 4 steps done/);
  assert.match(strip, /What Your Bot Did/);
  assert.equal(strip.includes(xss), false);
  assert.match(strip, /Updated &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.equal(ui.botStatusLabel({ connected: false }), 'Not connected');
  assert.equal(ui.progressLabel(0), '0 of 4 steps done');

  const setup = ui.renderGuidedSetup({
    buyBox: {
      bot_name: xss,
      primary_market: 'Gary',
      completed_steps: { bot: true },
      completed_count: 1,
    },
  });
  assert.match(setup, /Your Bot/);
  assert.match(setup, /Market/);
  assert.match(setup, /Strategy/);
  assert.match(setup, /Buy Box/);
  assert.match(setup, /Save and mark done/);
  assert.match(setup, /Save for later/);
  assert.equal(setup.includes(xss), false);

  const missing = ui.missingDealInputs({ property_address: '1842 Maple Ave' });
  assert.deepEqual(missing, ['ARV', 'Purchase Price', 'Repairs']);
  assert.equal(ui.renderDealNote({ missing: missing }), '');
  assert.equal(ui.renderDealNote({ missing: [] }), '');
  const verdict = ui.latestDealNote({
    deal: { id: 'crm-1', property_address: '1842 Maple Ave' },
    inboxItems: [{ property_address: '1842 Maple Ave', title: 'Score ' + xss, draft_body: 'Walk away ' + xss, created_at: '2026-12-18T22:00:00.000Z' }],
  });
  assert.equal(verdict.source, 'inbox');
  const rendered = ui.renderDealNote({ note: verdict });
  assert.match(rendered, /Note from your bot/);
  assert.equal(rendered.includes(xss), false);
  const prompts = ui.dealPrompts({ property_address: '1842 Maple Ave', deal_type: 'wholesale', stage: 'New Lead', arv: 195000 });
  assert.match(prompts.ask, /1842 Maple Ave/);
  assert.match(prompts.ask, /ARV: 195000/);
  assert.match(ui.renderDealActions(), /Draft follow-up/);
  assert.match(ui.renderDealActions(), /Open LOI/);
  assert.match(ui.renderDealActions(), /Ask your bot/);

  const html = read('crm.html');
  assert.match(html, /command-center-root/);
  assert.match(html, /data-tab="setup"/);
  assert.match(html, /Guided Setup/);
  assert.match(html, /deal-bot-actions/);
  assert.match(html, /deal-bot-note/);
  assert.match(html, /assets\/js\/command-center\.js/);
  assert.match(html, /assets\/css\/command-center\.css/);

  const sql = read('sql/migrations/add-investor-buy-box.sql');
  assert.match(sql, /create table if not exists public\.member_buy_box/);
  assert.match(sql, /member_id text primary key/);
  assert.match(sql, /completed_steps jsonb not null default '\{\}'::jsonb/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.member_buy_box from anon, authenticated/);
  assert.match(sql, /grant all on table public\.member_buy_box to service_role/);
  assert.equal(/grant .+ to anon/i.test(sql), false);

  const toml = read('netlify.toml');
  assert.match(toml, /from = "\/api\/buy-box"/);
  assert.match(toml, /to = "\/\.netlify\/functions\/buy-box"/);
});
