// FORGE MCP connector. Token hashing, live plan gating, rate limits,
// the kill switch, and the read-only JSON-RPC tools.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { PLAN_IDS } = require('../netlify/functions/_Lib/plans');
const config = require('../netlify/functions/_Lib/mcp-config');
const tokenLib = require('../netlify/functions/_Lib/mcp-tokens');
const storeLib = require('../netlify/functions/_Lib/mcp-store');
const { createPlanCache } = require('../netlify/functions/_Lib/mcp-auth');
const { TOOL_DEFS } = require('../netlify/functions/_Lib/mcp-tools');
const { createMemoryData } = require('../netlify/functions/_Lib/mcp-data');
const { createMemoryStore: skipMemory } = require('../netlify/functions/_Lib/skip-trace-store');
const { createHandler: mcpHandler } = require('../netlify/functions/mcp');
const { createHandler: tokenHandler } = require('../netlify/functions/mcp-tokens');
const ui = require('../assets/js/mcp-connections');

const ROOT = path.join(__dirname, '..');
const PR1_TOOLS = [
  'forge_get_account',
  'forge_get_credit_balance',
  'forge_get_usage_history',
  'forge_get_topup_link',
  'forge_property_search_count',
  'forge_count_properties',
  'forge_search_properties',
  'forge_list_saved_leads',
  'forge_list_saved_deals',
  'forge_list_crm_deals',
  'forge_crm_summary',
  'forge_create_crm_deal',
  'forge_quote_owner_contact',
  'stage_agent_action',
  'list_agent_inbox',
  'forge_upload_attachment',
  'forge_list_attachments',
  'get_buy_box',
  'update_buy_box',
];

function pc(planId, status) {
  return { planId, status: status || 'ACTIVE' };
}

function member(planId, status) {
  return { id: 'mem_1', planConnections: [pc(planId, status)] };
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

async function issue(store, memberId, name) {
  const generated = tokenLib.generateToken();
  const saved = await store.createToken({
    memberId: memberId,
    name: name || 'Laptop',
    scopes: config.ALL_SCOPES.slice(),
    monthlySpendCapCents: 5000,
    tokenHash: generated.tokenHash,
    prefix: generated.prefix,
  });
  return { secret: generated.token, saved };
}

function world(overrides) {
  const extra = overrides || {};
  const store = extra.store || storeLib.createMemoryStore();
  const data = extra.data || createMemoryData({
    leads: [
      { id: 'lead-1', memberstack_id: 'mem_1', lead_id: 'r1', address: '1 Main', play_id: 'prefore', owner: 'A', equity: 10, created_at: '2026-12-01T00:00:00Z', details: { beds: 3, ownerAddress: 'hidden mailing' } },
      { id: 'lead-2', memberstack_id: 'mem_other', lead_id: 'r2', address: '9 Other St', play_id: 'absentee', owner: 'B', equity: 4, created_at: '2026-12-02T00:00:00Z' },
    ],
    savedDeals: [
      { id: 'sd-1', memberstack_id: 'mem_1', display_name: 'My flip', tab: 'flip', address: '1 Main', verdict: 'buy', created_at: '2026-12-03T00:00:00Z', deal_data: { secret: true }, chat_history: ['hidden'] },
      { id: 'sd-2', memberstack_id: 'mem_other', display_name: 'Not mine', tab: 'flip', created_at: '2026-12-04T00:00:00Z' },
    ],
    crmDeals: [
      { id: 'crm-1', memberstack_id: 'mem_1', property_address: '1 Main', deal_type: 'wholesale', stage: 'New Lead', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' },
      { id: 'crm-2', memberstack_id: 'mem_1', property_address: '2 Main', deal_type: 'fix_flip', stage: 'Under Contract', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-06T00:00:00Z' },
      { id: 'crm-3', memberstack_id: 'mem_other', property_address: 'Other', deal_type: 'wholesale', stage: 'Closed', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-07T00:00:00Z' },
    ],
    credits: { mem_1: { balanceCents: 2000, heldCents: 20, includedUnits: 0, includedMonth: null } },
    propertyLimits: { mem_1: { dailyLimit: 100, dailyUsed: 40, dailyRemaining: 60 } },
  });
  const skipTraceStore = extra.skipTraceStore || skipMemory();
  const seen = { members: 0, preview: [], fetched: 0 };
  let current = extra.member || member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE');
  const clock = { t: extra.clock == null ? 1_000 : extra.clock };
  const cache = extra.cache || createPlanCache({ ttlMs: config.planCacheTtl(extra.env), now: () => clock.t });
  const handler = mcpHandler({
    env: Object.assign({ MCP_ENABLED: 'true' }, extra.env || {}),
    store,
    data,
    skipTraceStore,
    cache,
    now: extra.now || (() => new Date('2026-12-18T15:00:30.000Z')),
    rateCaps: extra.rateCaps,
    getMember: async () => {
      seen.members += 1;
      if (extra.getMemberError) throw extra.getMemberError;
      return current;
    },
    previewCount: async (params) => {
      seen.preview.push(params);
      if (extra.preview) return extra.preview(params);
      return { ok: true, count: 18, demo: false, billed: false, location: params.location, leadTypes: [{ id: 'prefore', label: 'Pre-Foreclosures' }], link: '/property-search.html' };
    },
    fetch: async () => {
      seen.fetched += 1;
      throw new Error('vendor must not be called');
    },
  });
  return { handler, store, data, skipTraceStore, seen, clock, cache, setMember(next) { current = next; } };
}

function event(body, token, headers) {
  return {
    httpMethod: 'POST',
    headers: Object.assign({ accept: 'application/json', authorization: token ? 'Bearer ' + token : '' }, headers || {}),
    body: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

async function rpc(box, token, method, params, id) {
  const res = await box.handler(event({ jsonrpc: '2.0', id: id === undefined ? 1 : id, method, params: params || {} }, token));
  let body = null;
  if (res.body) body = JSON.parse(res.body);
  return { status: res.statusCode, body, headers: res.headers };
}

function toolData(response) {
  const content = response.body && response.body.result && response.body.result.content;
  assert.ok(content && content[0] && content[0].type === 'text');
  return JSON.parse(content[0].text);
}

test('token secrets are hashed and never stored', async () => {
  const generated = tokenLib.generateToken();
  assert.equal(generated.token.startsWith('forge_mcp_'), true);
  assert.equal(Buffer.from(generated.token.slice('forge_mcp_'.length), 'base64url').length, 32);
  assert.equal(generated.tokenHash, crypto.createHash('sha256').update(generated.token).digest('hex'));
  assert.equal(generated.tokenHash.length, 64);
  assert.notEqual(generated.tokenHash, generated.token);
  assert.equal(generated.prefix, generated.token.slice(0, 16));

  const again = tokenLib.generateToken();
  assert.notEqual(again.token, generated.token);
  assert.equal(tokenLib.hashToken(generated.token), generated.tokenHash);

  const store = storeLib.createMemoryStore();
  await assert.rejects(() => store.createToken({ token: generated.token, tokenHash: generated.tokenHash, memberId: 'mem_1', name: 'A', scopes: ['account'], prefix: generated.prefix, monthlySpendCapCents: 5000 }));
  const saved = await store.createToken({
    memberId: 'mem_1',
    name: 'A',
    scopes: ['account'],
    prefix: generated.prefix,
    tokenHash: generated.tokenHash,
    monthlySpendCapCents: 0,
  });
  const snap = JSON.stringify(store._debugSnapshot());
  assert.equal(snap.includes(generated.token), false);
  assert.equal(snap.includes(generated.token.slice(16)), false);
  assert.equal(saved.monthlySpendCapCents, 0);
  assert.equal(Object.prototype.hasOwnProperty.call(saved, 'tokenHash'), false);
  const found = await store.findByHash(generated.tokenHash);
  assert.equal(found.id, saved.id);
  assert.equal(await store.findByHash(tokenLib.hashToken('forge_mcp_nope')), null);
});

test('revoke is immediate and limited to the owner', async () => {
  const store = storeLib.createMemoryStore();
  const issued = await issue(store, 'mem_1');
  assert.equal(await store.revokeToken('mem_other', issued.saved.id), null);
  assert.equal((await store.findByHash(tokenLib.hashToken(issued.secret))).revokedAt, null);
  const revoked = await store.revokeToken('mem_1', issued.saved.id, '2026-12-18T00:00:00.000Z');
  assert.equal(revoked.revokedAt, '2026-12-18T00:00:00.000Z');
  const again = await store.revokeToken('mem_1', issued.saved.id, '2026-12-19T00:00:00.000Z');
  assert.equal(again.revokedAt, '2026-12-18T00:00:00.000Z');
  assert.equal(await store.countActive('mem_1'), 0);
});

test('overlapping rate and concurrency updates cannot pass the cap twice', async () => {
  let inside = 0;
  let maxInside = 0;
  const store = storeLib.createMemoryStore({
    yieldPoint: async () => {
      inside += 1;
      maxInside = Math.max(maxInside, inside);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inside -= 1;
    },
  });
  const issued = await issue(store, 'mem_1');
  const now = new Date('2026-12-18T15:00:00.000Z');
  const results = await Promise.all(Array.from({ length: 40 }, () => store.consumeRate({
    tokenId: issued.saved.id,
    now,
    minuteCap: 30,
    hourCap: 300,
  })));
  assert.equal(maxInside, 1);
  assert.equal(results.filter((row) => row.ok).length, 30);
  assert.equal(results.filter((row) => row.code === 'minute').length, 10);

  const hourNow = { minuteCap: 100, hourCap: 2, tokenId: issued.saved.id };
  const hourFirst = await store.consumeRate(Object.assign({ now: new Date('2026-12-18T16:00:00.000Z') }, hourNow));
  const hourSecond = await store.consumeRate(Object.assign({ now: new Date('2026-12-18T16:10:00.000Z') }, hourNow));
  const hourDenied = await store.consumeRate(Object.assign({ now: new Date('2026-12-18T16:20:00.000Z') }, hourNow));
  assert.equal(hourFirst.ok, true);
  assert.equal(hourSecond.ok, true);
  assert.equal(hourDenied.ok, false);
  assert.equal(hourDenied.code, 'hour');

  const other = await issue(store, 'mem_1', 'Other');
  const separate = await store.consumeRate({
    tokenId: other.saved.id,
    now,
    minuteCap: 30,
    hourCap: 300,
  });
  assert.equal(separate.ok, true);

  const rolled = await store.consumeRate({
    tokenId: issued.saved.id,
    now: new Date('2026-12-18T15:01:00.000Z'),
    minuteCap: 30,
    hourCap: 300,
  });
  assert.equal(rolled.ok, true);

  const slots = await Promise.all(Array.from({ length: 8 }, () => store.acquireConcurrency('mem_1', 2)));
  assert.equal(slots.filter((row) => row.ok).length, 2);
  assert.equal(maxInside, 1);
  await store.releaseConcurrency('mem_1');
  await store.releaseConcurrency('mem_1');
  const again = await store.acquireConcurrency('mem_1', 2);
  const filled = await store.acquireConcurrency('mem_1', 2);
  const stopped = await store.acquireConcurrency('mem_1', 2);
  assert.equal(again.ok, true);
  assert.equal(filled.ok, true);
  assert.equal(stopped.ok, false);
  assert.equal(stopped.code, 'concurrency');
});

test('usage rows are always source mcp', async () => {
  const store = storeLib.createMemoryStore();
  await store.logUsage({ memberId: 'mem_1', tokenId: 't', toolName: 'ping', status: 'ok', source: 'app', durationMs: 4 });
  const rows = await store.listUsage('mem_1', 10);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, 'mcp');
  assert.equal(rows[0].tool, 'ping');
  assert.deepEqual(await store.listUsage('mem_other', 10), []);
});

test('supabase rate helper calls the locked RPC and does not store the secret', async () => {
  const rpcCalls = [];
  const inserts = [];
  function chain(result) {
    const api = {
      insert(payload) { inserts.push(payload); return api; },
      update() { return api; },
      select() { return api; },
      eq() { return api; },
      is() { return api; },
      order() { return api; },
      limit() { return api; },
      single: async () => ({ data: result, error: null }),
      maybeSingle: async () => ({ data: result, error: null }),
    };
    return api;
  }
  const row = {
    id: 'tok_1',
    memberstack_id: 'mem_1',
    prefix: 'forge_mcp_abcd1234',
    name: 'Laptop',
    scopes: ['account'],
    monthly_spend_cap_cents: 5000,
    created_at: '2026-12-18T00:00:00Z',
    last_used_at: null,
    revoked_at: null,
  };
  const supabase = {
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      return { data: { ok: true, minuteHits: 1, hourHits: 1, minuteCap: 30, hourCap: 300 }, error: null };
    },
    from() { return chain(row); },
  };
  const store = storeLib.createSupabaseStore(supabase);
  const generated = tokenLib.generateToken();
  const saved = await store.createToken({
    memberId: 'mem_1',
    name: 'Laptop',
    scopes: ['account'],
    prefix: generated.prefix,
    tokenHash: generated.tokenHash,
    monthlySpendCapCents: 5000,
  });
  assert.equal(inserts[0].token_hash, generated.tokenHash);
  assert.equal(Object.prototype.hasOwnProperty.call(inserts[0], 'token'), false);
  assert.equal(JSON.stringify(inserts[0]).includes(generated.token), false);
  assert.equal(saved.name, 'Laptop');
  const rate = await store.consumeRate({ tokenId: 'tok_1', minuteCap: 30, hourCap: 300, now: new Date() });
  assert.equal(rate.ok, true);
  assert.equal(rpcCalls[0].name, 'mcp_consume_rate');
  assert.equal(Object.prototype.hasOwnProperty.call(rpcCalls[0].args, 'p_now'), false);
  await store.acquireConcurrency('mem_1', 2);
  await store.releaseConcurrency('mem_1');
  assert.deepEqual(rpcCalls.map((call) => call.name), ['mcp_consume_rate', 'mcp_acquire_concurrency', 'mcp_release_concurrency']);
});

test('tier helper defaults to Empire and stays configurable', () => {
  const empire = { active: true, empire: true, comps: true };
  const foundation = { active: true, empire: false, comps: false };
  const split = { active: true, empire: false, comps: true };
  const canceled = { active: false, empire: false, comps: false };
  assert.equal(config.eligibleTier({}), 'empire');
  assert.equal(config.eligibleTier({ MCP_ELIGIBLE_TIERS: 'nope' }), 'empire');
  assert.equal(config.isMcpEligible(empire, {}), true);
  assert.equal(config.isMcpEligible(foundation, {}), false);
  assert.equal(config.isMcpEligible(canceled, {}), false);
  assert.equal(config.isMcpEligible(foundation, { MCP_ELIGIBLE_TIERS: 'member' }), true);
  assert.equal(config.isMcpEligible(split, { MCP_ELIGIBLE_TIERS: 'comps' }), true);
  assert.equal(config.isMcpEligible(split, { MCP_ELIGIBLE_TIERS: 'empire' }), false);
  assert.equal(config.planCacheTtl({}), 60000);
  assert.equal(config.planCacheTtl({ MCP_PLAN_CACHE_MS: '120000' }), 60000);
  assert.equal(config.planCacheTtl({ MCP_PLAN_CACHE_MS: '5000' }), 5000);
  assert.equal(config.planCacheTtl({ MCP_PLAN_CACHE_MS: '-1' }), 60000);
  assert.equal(config.mcpEnabled({}), false);
  assert.equal(config.mcpEnabled({ MCP_ENABLED: 'true' }), true);
  assert.equal(config.mcpEnabled({ MCP_ENABLED: 'false' }), false);
  assert.deepEqual(config.rateCaps({}), { minute: 30, hour: 300 });
});

test('MCP_ENABLED kill switch rejects every call the same way', async () => {
  const box = world({ env: { MCP_ENABLED: '' } });
  const issued = await issue(box.store, 'mem_1');
  const withToken = await box.handler(event({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, issued.secret));
  const without = await box.handler(event('not-json', ''));
  const off = await box.handler(event({ jsonrpc: '2.0', id: 1, method: 'initialize' }, issued.secret, {}));
  for (const res of [withToken, without, off]) {
    assert.equal(res.statusCode, 503);
    assert.equal(JSON.parse(res.body).error.message, 'FORGE connections are turned off.');
  }
  assert.equal(box.seen.members, 0);
  assert.equal(box.seen.preview.length, 0);
});

test('missing Memberstack key and a canceled plan fail closed', async () => {
  const store = storeLib.createMemoryStore();
  const issued = await issue(store, 'mem_1');
  const handler = mcpHandler({
    env: { MCP_ENABLED: 'true' },
    store,
    data: createMemoryData(),
    skipTraceStore: skipMemory(),
    cache: createPlanCache({ ttlMs: 60000, now: () => 0 }),
    previewCount: async () => ({ ok: true, count: 0 }),
  });
  const missing = await handler(event({ jsonrpc: '2.0', id: 1, method: 'ping' }, issued.secret));
  assert.equal(missing.statusCode, 503);
  assert.match(JSON.parse(missing.body).error.message, /not configured/);

  let calls = 0;
  let clock = 0;
  let current = member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE');
  const live = mcpHandler({
    env: { MCP_ENABLED: 'true', MEMBERSTACK_SECRET_KEY: 'should-not-be-used' },
    store,
    data: createMemoryData(),
    skipTraceStore: skipMemory(),
    cache: createPlanCache({ ttlMs: 60000, now: () => clock }),
    now: () => new Date('2026-12-18T15:00:00.000Z'),
    getMember: async () => {
      calls += 1;
      return current;
    },
    previewCount: async () => ({ ok: true, count: 0 }),
  });
  const ok = await live(event({ jsonrpc: '2.0', id: 1, method: 'ping' }, issued.secret));
  assert.equal(ok.statusCode, 200);
  const cached = await live(event({ jsonrpc: '2.0', id: 2, method: 'ping' }, issued.secret));
  assert.equal(cached.statusCode, 200);
  assert.equal(calls, 1);
  clock = 60001;
  current = member(PLAN_IDS.FOUNDATION_EMPIRE, 'CANCELED');
  const canceled = await live(event({ jsonrpc: '2.0', id: 3, method: 'ping' }, issued.secret));
  assert.equal(canceled.statusCode, 403);
  assert.equal(calls, 2);
  current = member(PLAN_IDS.FOUNDATION_EMPIRE, 'PAST_DUE');
  clock = 120002;
  const pastDue = await live(event({ jsonrpc: '2.0', id: 4, method: 'ping' }, issued.secret));
  assert.equal(pastDue.statusCode, 403);
  assert.match(JSON.parse(pastDue.body).error.message, /Active membership required/);
});

test('Foundation is rejected until the tier setting says member', async () => {
  const denied = world({ member: member(PLAN_IDS.FOUNDATION, 'ACTIVE') });
  const issued = await issue(denied.store, 'mem_1');
  const no = await rpc(denied, issued.secret, 'tools/list');
  assert.equal(no.status, 403);
  assert.match(no.body.error.message, /Empire/);

  const allowed = world({
    member: member(PLAN_IDS.FOUNDATION, 'ACTIVE'),
    env: { MCP_ELIGIBLE_TIERS: 'member' },
  });
  const token = await issue(allowed.store, 'mem_1');
  const yes = await rpc(allowed, token.secret, 'ping');
  assert.equal(yes.status, 200);
  assert.deepEqual(yes.body.result, {});
});

test('revoked, unknown, and empty tokens are rejected', async () => {
  const box = world();
  const issued = await issue(box.store, 'mem_1');
  await box.store.revokeToken('mem_1', issued.saved.id);
  const revoked = await rpc(box, issued.secret, 'tools/list');
  assert.equal(revoked.status, 401);
  assert.match(revoked.body.error.message, /Invalid or revoked/);
  const unknown = await rpc(box, 'forge_mcp_' + 'a'.repeat(43), 'tools/list');
  assert.equal(unknown.status, 401);
  const missing = await rpc(box, '', 'tools/list');
  assert.equal(missing.status, 401);
  assert.equal(box.seen.members, 0);
});

test('burst limits return 429 and are logged', async () => {
  const box = world({ rateCaps: { minute: 2, hour: 300 } });
  const issued = await issue(box.store, 'mem_1');
  const first = await rpc(box, issued.secret, 'ping');
  const second = await rpc(box, issued.secret, 'ping');
  const third = await rpc(box, issued.secret, 'tools/list');
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(third.status, 429);
  assert.match(third.body.error.message, /2 requests per minute/);
  assert.equal(third.headers['Retry-After'], '60');
  const rows = await box.store.listUsage('mem_1', 10);
  assert.equal(rows.filter((row) => row.status === 'rate_limited' && row.tool === 'tools/list').length, 1);
  assert.ok(rows.every((row) => row.source === 'mcp'));
});

test('JSON-RPC lists only the free tools and ignores a caller member id', async () => {
  const box = world();
  await box.skipTraceStore.credit({ memberId: 'mem_1', amountCents: 2000, note: 'test' });
  const issued = await issue(box.store, 'mem_1');
  const bad = await box.handler(event('{', issued.secret));
  assert.equal(bad.statusCode, 400);
  assert.equal(JSON.parse(bad.body).error.code, -32700);

  const init = await rpc(box, issued.secret, 'initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '0' } });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.protocolVersion, '2025-03-26');
  assert.equal(init.body.result.serverInfo.name, 'FORGE');
  assert.match(init.body.result.instructions, /cannot email/i);

  const listed = await rpc(box, issued.secret, 'tools/list');
  const names = listed.body.result.tools.map((tool) => tool.name);
  assert.deepEqual(names, PR1_TOOLS);
  assert.equal(TOOL_DEFS.map((tool) => tool.name).join(','), PR1_TOOLS.join(','));
  for (const tool of listed.body.result.tools) {
    assert.equal(tool.annotations.readOnlyHint, tool.name !== 'stage_agent_action' && tool.name !== 'update_buy_box' && tool.name !== 'forge_search_properties' && tool.name !== 'forge_create_crm_deal' && tool.name !== 'forge_upload_attachment');
    assert.equal(tool.annotations.destructiveHint, false);
  }
  const blocked = ['forge_get_owner_contact', 'forge_save_lead', 'forge_send_lead_to_crm', 'forge_get_comps', 'forge_ask_aris', 'forge_delete_deal'];
  for (const name of blocked) assert.equal(names.includes(name), false, name);

  const account = await rpc(box, issued.secret, 'tools/call', {
    name: 'forge_get_account',
    arguments: { memberId: 'mem_other', email: 'other@example.com' },
  });
  assert.equal(account.body.result.isError, false);
  const accountData = toolData(account);
  assert.equal(accountData.plan.tier, 'Empire');
  assert.equal(accountData.credits.balanceCents, 2000);
  assert.equal(accountData.limits.propertySearch.dailyRemaining, 60);
  assert.equal(accountData.limits.skipTrace.dailyLimit, 25);
  assert.equal(accountData.token.prefix, issued.saved.prefix);
  assert.equal(JSON.stringify(accountData).includes('mem_other'), false);

  const leads = await rpc(box, issued.secret, 'tools/call', {
    name: 'forge_list_saved_leads',
    arguments: { memberId: 'mem_other', memberstack_id: 'mem_other' },
  });
  const leadData = toolData(leads);
  assert.deepEqual(leadData.leads.map((lead) => lead.address), ['1 Main']);
  assert.equal(JSON.stringify(leadData).includes('hidden mailing'), false);
  assert.equal(JSON.stringify(leadData).includes('9 Other'), false);

  const deals = await rpc(box, issued.secret, 'tools/call', { name: 'forge_list_saved_deals', arguments: { memberId: 'mem_other' } });
  const dealData = toolData(deals);
  assert.deepEqual(dealData.deals.map((deal) => deal.name), ['My flip']);
  assert.equal(JSON.stringify(dealData).includes('chat'), false);

  const crm = await rpc(box, issued.secret, 'tools/call', { name: 'forge_list_crm_deals', arguments: { memberId: 'mem_other' } });
  assert.deepEqual(toolData(crm).deals.map((deal) => deal.address), ['2 Main', '1 Main']);
  const summary = await rpc(box, issued.secret, 'tools/call', { name: 'forge_crm_summary', arguments: {} });
  const counts = toolData(summary);
  assert.equal(counts.summary['New Lead'], 1);
  assert.equal(counts.summary['Under Contract'], 1);
  assert.equal(counts.total, 2);

  const balance = await rpc(box, issued.secret, 'tools/call', { name: 'forge_get_credit_balance', arguments: { memberId: 'mem_other' } });
  assert.equal(toolData(balance).balanceCents, 2000);
  const link = await rpc(box, issued.secret, 'tools/call', { name: 'forge_get_topup_link', arguments: {} });
  assert.equal(toolData(link).url, 'https://forgedbyaris.com/profile#skip-trace-credits');

  const history = await rpc(box, issued.secret, 'tools/call', { name: 'forge_get_usage_history', arguments: { limit: 10 } });
  const historyData = toolData(history);
  assert.ok(historyData.calls.some((row) => row.tool === 'initialize' && row.source === 'mcp'));
  assert.equal(historyData.calls.some((row) => row.memberId), false);

  const unknown = await rpc(box, issued.secret, 'tools/call', { name: 'forge_get_owner_contact', arguments: { confirm: true } });
  assert.equal(unknown.body.error.message, 'Unknown tool.');
  assert.equal(box.seen.fetched, 0);
});

test('property count is a free preview and owner quote does not call the vendor', async () => {
  const box = world({
    preview(params) {
      assert.equal(params.memberId, undefined);
      assert.equal(params.confirm, undefined);
      return {
        ok: true,
        count: 18,
        results: [{ address: 'billed record' }],
        billed: true,
        demo: false,
        location: '46307',
        leadTypes: [{ id: 'prefore', label: 'Pre-Foreclosures' }],
        link: '/property-search.html?plays=prefore',
      };
    },
  });
  await box.skipTraceStore.credit({ memberId: 'mem_1', amountCents: 2000, note: 'test' });
  const issued = await issue(box.store, 'mem_1');
  const count = await rpc(box, issued.secret, 'tools/call', {
    name: 'forge_property_search_count',
    arguments: { location: '46307', plays: 'prefore', memberId: 'mem_other', confirm: true },
  });
  const countData = toolData(count);
  assert.equal(countData.count, 18);
  assert.equal(countData.billed, false);
  assert.deepEqual(countData.records, []);
  assert.equal(JSON.stringify(countData).includes('billed record'), false);
  assert.equal(box.seen.preview.length, 1);
  assert.equal(box.seen.preview[0].location, '46307');

  const quote = await rpc(box, issued.secret, 'tools/call', {
    name: 'forge_quote_owner_contact',
    arguments: {
      street: '412 W Joliet St',
      city: 'Crown Point',
      state: 'IN',
      zip: '46307',
      confirm: true,
      memberId: 'mem_other',
    },
  });
  const quoteData = toolData(quote);
  assert.equal(quote.body.result.isError, false);
  assert.equal(quoteData.quote, true);
  assert.equal(quoteData.lookupRan, false);
  assert.equal(quoteData.costCents, 20);
  assert.equal(quoteData.balanceCents, 2000);
  assert.equal(quoteData.cached, false);
  assert.equal(box.seen.fetched, 0);
  const wallet = await box.skipTraceStore.getWallet('mem_1');
  assert.equal(wallet.balanceCents, 2000);
  assert.equal(wallet.heldCents, 0);

  const narrow = await issue(box.store, 'mem_1', 'Counts only');
  await box.store.revokeToken('mem_1', narrow.saved.id);
  const scoped = tokenLib.generateToken();
  await box.store.createToken({
    memberId: 'mem_1',
    name: 'Counts only',
    scopes: ['property'],
    prefix: scoped.prefix,
    tokenHash: scoped.tokenHash,
    monthlySpendCapCents: 5000,
  });
  const hidden = await rpc(box, scoped.token, 'tools/list');
  assert.deepEqual(hidden.body.result.tools.map((tool) => tool.name), ['forge_property_search_count', 'forge_count_properties', 'forge_search_properties', 'forge_list_saved_leads']);
  const refused = await rpc(box, scoped.token, 'tools/call', { name: 'forge_get_account', arguments: {} });
  assert.equal(refused.body.result.isError, true);
  assert.equal(toolData(refused).code, 'insufficient_scope');
});

test('profile token API shows the secret once and revokes by member', async () => {
  const store = storeLib.createMemoryStore();
  function accessFor(memberId, empire) {
    return {
      memberId,
      active: true,
      empire: !!empire,
      comps: !!empire,
      planConnections: [pc(empire ? PLAN_IDS.FOUNDATION_EMPIRE : PLAN_IDS.FOUNDATION)],
    };
  }
  let access = accessFor('mem_1', true);
  const handler = tokenHandler({
    env: { MCP_ENABLED: 'false' },
    store,
    enforceMembership: async () => ({ access }),
  });
  const created = await handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer session' },
    body: JSON.stringify({ action: 'create', name: 'Claude', memberId: 'mem_other', monthlySpendCapCents: 2500, scopes: ['account', 'deals'] }),
  });
  assert.equal(created.statusCode, 201);
  const createdBody = JSON.parse(created.body);
  assert.match(createdBody.secret, /^forge_mcp_/);
  assert.match(createdBody.warning, /only time|hash/i);
  assert.equal(createdBody.token.memberstackId, undefined);
  const snap = JSON.stringify(store._debugSnapshot());
  assert.equal(snap.includes(createdBody.secret), false);

  const listed = await handler({ httpMethod: 'GET', headers: { authorization: 'Bearer session' } });
  const listBody = JSON.parse(listed.body);
  assert.equal(listBody.enabled, false);
  assert.equal(listBody.eligible, true);
  assert.equal(listBody.endpoint, 'https://forgedbyaris.com/api/mcp');
  assert.equal(listBody.tokens.length, 1);
  assert.equal(JSON.stringify(listBody).includes(createdBody.secret), false);
  assert.equal(listBody.tokens[0].monthlySpendCapCents, 2500);
  assert.deepEqual(listBody.tokens[0].scopes, ['account', 'deals']);

  access = accessFor('mem_other', true);
  const stolen = await handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer session' },
    body: JSON.stringify({ action: 'revoke', id: createdBody.token.id }),
  });
  assert.equal(stolen.statusCode, 404);
  access = accessFor('mem_1', false);
  const blocked = await handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer session' },
    body: JSON.stringify({ action: 'create', name: 'Another' }),
  });
  assert.equal(blocked.statusCode, 403);
  const revoked = await handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer session' },
    body: JSON.stringify({ action: 'revoke', id: createdBody.token.id }),
  });
  assert.equal(revoked.statusCode, 200);
  assert.ok(JSON.parse(revoked.body).token.revokedAt);
});

test('the active token cap is enforced', async () => {
  const store = storeLib.createMemoryStore();
  const handler = tokenHandler({
    env: {},
    store,
    enforceMembership: async () => ({ access: { memberId: 'mem_1', active: true, empire: true, comps: true, planConnections: [] } }),
  });
  for (let i = 0; i < config.MAX_ACTIVE_TOKENS; i += 1) {
    const res = await handler({
      httpMethod: 'POST',
      headers: {},
      body: JSON.stringify({ action: 'create', name: 'Token ' + i }),
    });
    assert.equal(res.statusCode, 201);
  }
  const extra = await handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ action: 'create', name: 'One more' }) });
  assert.equal(extra.statusCode, 400);
  assert.match(JSON.parse(extra.body).error, /10 active/);
});

test('property count preview never purchases records', async () => {
  const Module = require('module');
  const stubs = {
    [path.join(__dirname, '../netlify/functions/_Lib/supabase-client.js')]: { supabase: {} },
  };
  const orig = Module._load;
  Module._load = function (request, parent, isMain) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
    return orig.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve('../netlify/functions/property-search')];
    const { previewCount } = require('../netlify/functions/property-search');
    let seen = null;
    const live = await previewCount({ location: '46307', plays: 'prefore' }, {
      live: true,
      search: async (criteria, playIds, start, opts) => {
        seen = { criteria, playIds, start, opts };
        return { total: 12, results: [{ Address: 'should not leak' }] };
      },
    });
    assert.equal(seen.opts.purchase, false);
    assert.equal(seen.opts.limit, 1);
    assert.equal(live.count, 12);
    assert.equal(live.billed, false);
    assert.equal(live.results, undefined);
    const demo = await previewCount({ location: '46307', plays: 'prefore' }, {
      live: false,
      search: async () => { throw new Error('demo must not search'); },
    });
    assert.equal(demo.demo, true);
    assert.equal(demo.billed, false);
    assert.equal(typeof demo.count, 'number');
  } finally {
    Module._load = orig;
  }
});

test('migration locks counters and does not store plaintext tokens', () => {
  const sql = read('sql/migrations/add-mcp-connector.sql');
  const tableStart = sql.indexOf('create table if not exists public.mcp_tokens');
  const tableEnd = sql.indexOf('create unique index if not exists mcp_tokens_hash_uidx');
  const table = sql.slice(tableStart, tableEnd);
  assert.match(table, /token_hash text not null/);
  assert.match(table, /monthly_spend_cap_cents/);
  assert.equal(/\bsecret\b/i.test(table), false);
  assert.equal(/\btoken\s+text\b/i.test(table), false);
  assert.match(sql, /mcp_usage_log/);
  assert.match(sql, /source text not null default 'mcp'/);
  assert.match(sql, /included_units/);
  assert.match(sql, /channel text not null default 'app'/);
  assert.match(sql, /mcp_credit_reservations/);
  assert.match(sql, /for update/i);
  const consume = sql.slice(sql.indexOf('function public.mcp_consume_rate'), sql.indexOf('function public.mcp_acquire_concurrency'));
  const acquire = sql.slice(sql.indexOf('function public.mcp_acquire_concurrency'), sql.indexOf('function public.mcp_release_concurrency'));
  const release = sql.slice(sql.indexOf('function public.mcp_release_concurrency'), sql.indexOf('revoke all on function public.mcp_consume_rate'));
  assert.match(consume, /for update/i);
  assert.match(consume, /order by window_kind, window_start/);
  assert.match(acquire, /for update/i);
  assert.match(release, /for update/i);
  assert.equal(/skip_trace_credit\s*\(/i.test(sql), false);
  assert.match(read('netlify.toml'), /from = "\/api\/mcp"/);
  assert.match(read('netlify.toml'), /from = "\/api\/mcp-tokens"/);
});

test('profile section renders the endpoint, one-time token, scopes, and revoke', () => {
  const html = read('profile.html');
  assert.match(html, /Bot &amp; AI Connections/);
  assert.match(html, /id="mcp-connections"/);
  assert.match(html, /assets\/js\/mcp-connections\.js/);
  assert.match(html, /ForgeMcpConnections\.mount/);
  assert.deepEqual(ui.SCOPES.map((scope) => scope.id), config.ALL_SCOPES.slice());
  const view = ui.render({
    endpoint: 'https://forgedbyaris.com/api/mcp',
    eligible: true,
    enabled: true,
    defaultMonthlySpendCapCents: 5000,
    secret: 'forge_mcp_shown_once',
    tokens: [{
      id: 'tok_1',
      name: 'Claude <laptop>',
      prefix: 'forge_mcp_abcd',
      scopes: ['account', 'owner'],
      lastUsedAt: '2026-12-18T15:04:00.000Z',
      revokedAt: null,
      monthlySpendCapCents: 5000,
    }],
  });
  assert.match(view, /https:\/\/forgedbyaris\.com\/api\/mcp/);
  assert.match(view, /Copy URL/);
  assert.match(view, /forge_mcp_shown_once/);
  assert.match(view, /only time it will be shown/);
  assert.match(view, /data-mcp="revoke"/);
  assert.match(view, /data-last-used="2026-12-18T15:04:00.000Z"/);
  assert.match(view, /Account/);
  assert.match(view, /Owner contact/);
  assert.match(view, /Claude &lt;laptop&gt;/);
  assert.equal(view.includes('<laptop>'), false);
  const paused = ui.render({ endpoint: 'https://forgedbyaris.com/api/mcp', eligible: false, enabled: false, tokens: [], denial: 'This connection requires an active Empire plan.' });
  assert.match(paused, /paused by FORGE/);
  assert.match(paused, /active Empire plan/);
  assert.equal(paused.includes('data-mcp="create"'), false);
  assert.deepEqual(ui.dollarsToCents('50'), { cents: 5000 });
  assert.deepEqual(ui.dollarsToCents('10.5'), { cents: 1050 });
  assert.deepEqual(ui.dollarsToCents(''), { cents: null });
  assert.ok(ui.dollarsToCents('abc').error);
});
