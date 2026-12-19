// MCP Property Search counts, capped live pulls, and Deal CRM writes.
const test = require('node:test');
const assert = require('node:assert/strict');

const { PLAN_IDS } = require('../netlify/functions/_Lib/plans');
const config = require('../netlify/functions/_Lib/mcp-config');
const tokenLib = require('../netlify/functions/_Lib/mcp-tokens');
const storeLib = require('../netlify/functions/_Lib/mcp-store');
const inboxStore = require('../netlify/functions/_Lib/agent-inbox-store');
const { createMemoryData } = require('../netlify/functions/_Lib/mcp-data');
const { createMemoryStore: skipMemory } = require('../netlify/functions/_Lib/skip-trace-store');
const { createPlanCache } = require('../netlify/functions/_Lib/mcp-auth');
const { createHandler: mcpHandler } = require('../netlify/functions/mcp');
const spend = require('../netlify/functions/_Lib/property-search-spend');
const core = require('../netlify/functions/_Lib/property-search-core');
const kit = require('../netlify/functions/_Lib/bot-kit');

function pc(planId, status) {
  return { planId, status: status || 'ACTIVE' };
}

function member(planId, status) {
  return { id: 'mem_1', planConnections: [pc(planId, status)] };
}

async function issue(store, memberId) {
  const generated = tokenLib.generateToken();
  const saved = await store.createToken({
    memberId,
    name: 'Search bot',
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
    crmDeals: extra.crmDeals || [],
  });
  const agentStore = extra.agentStore || inboxStore.createMemoryStore();
  const handler = mcpHandler({
    env: Object.assign({ MCP_ENABLED: 'true' }, extra.env || {}),
    store,
    data,
    skipTraceStore: skipMemory(),
    agentStore,
    cache: createPlanCache({ ttlMs: 60000 }),
    now: () => new Date('2026-12-18T15:00:30.000Z'),
    getMember: async () => extra.member || member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE'),
    previewCount: extra.previewCount,
    countProperties: extra.countProperties,
    searchProperties: extra.searchProperties,
    fetch: async () => { throw new Error('skip-trace vendor must not be called'); },
  });
  return { handler, store, data, agentStore };
}

function event(body, token) {
  return {
    httpMethod: 'POST',
    headers: { accept: 'application/json', authorization: token ? 'Bearer ' + token : '' },
    body: JSON.stringify(body),
  };
}

async function rpc(box, token, name, args) {
  const res = await box.handler(event({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args || {} },
  }, token));
  const body = JSON.parse(res.body);
  const payload = JSON.parse(body.result.content[0].text);
  return { status: res.statusCode, body, payload, isError: body.result.isError };
}

function radarRow(id, extras) {
  return Object.assign({
    RadarID: id,
    Address: id + ' Main St',
    City: 'Crown Point',
    State: 'IN',
    ZipFive: '46307',
    Latitude: 41.42,
    Longitude: -87.37,
    Owner: 'Jane Public',
    AvailableEquity: 45000,
    AVM: 210000,
    PType: 'SFR',
    Beds: 3,
    Baths: 2,
    SqFt: 1400,
    YearBuilt: 1998,
  }, extras || {});
}

test('forge_count_properties compiles filters, stays free, and supports demo and live modes', async () => {
  spend.resetMemory();
  const previousKey = process.env.PROPERTYRADAR_API_KEY;
  delete process.env.PROPERTYRADAR_API_KEY;
  const box = world();
  const issued = await issue(box.store, 'mem_1');
  try {
    const demo = await rpc(box, issued.secret, 'forge_count_properties', {
      location: '46307',
      plays: ['prefore', 'vacant'],
      property_types: ['sfr'],
      property_mode: 'include',
      match: 'all',
      equity_min: 20,
      memberId: 'mem_other',
    });
    assert.equal(demo.isError, false);
    assert.equal(demo.payload.demo, true);
    assert.equal(demo.payload.billed, false);
    assert.equal(typeof demo.payload.count, 'number');
    assert.ok(demo.payload.count >= 1);
    assert.deepEqual(demo.payload.lead_types.map((row) => row.id), ['prefore', 'vacant']);
    assert.equal(demo.payload.filters_applied.plays.join(','), 'prefore,vacant');
    assert.match(demo.payload.forge_search_url, /property-search\.html/);
    const afterCount = await spend.inspect(spend.memoryStore(), 'mem_1', new Date('2026-12-18T15:00:30.000Z'), spend.capsFromEnv({}));
    assert.equal(afterCount.dailyUsed, 0);

    const missing = await rpc(box, issued.secret, 'forge_count_properties', { plays: ['prefore'] });
    assert.equal(missing.isError, true);
    assert.match(missing.payload.error, /location is required/);

    process.env.PROPERTYRADAR_API_KEY = 'test-pr-key';
    const seen = [];
    const realFetch = global.fetch;
    global.fetch = async (url, opts) => {
      seen.push({ url: String(url), body: opts && opts.body });
      return { ok: true, status: 200, json: async () => ({ totalResultCount: 18, results: [{ Address: 'should not leak' }] }) };
    };
    try {
      const live = await rpc(box, issued.secret, 'forge_count_properties', {
        location: 'Reno NV',
        plays: ['freeclear', 'highequity'],
        equity_min: 40,
      });
      assert.equal(live.isError, false);
      assert.equal(live.payload.demo, false);
      assert.equal(live.payload.count, 18);
      assert.equal(live.payload.billed, false);
      const preview = new URL(seen[0].url);
      assert.equal(preview.searchParams.get('Purchase'), '0');
      assert.equal(preview.searchParams.has('Fields'), false);
      const criteria = JSON.parse(seen[0].body).Criteria;
      assert.equal(criteria.some((row) => row.name === 'NumberLoans'), true);
      assert.equal(criteria.some((row) => row.name === 'EquityPercent'), true);
      const afterLive = await spend.inspect(spend.memoryStore(), 'mem_1', new Date(), spend.capsFromEnv({}));
      assert.equal(afterLive.dailyUsed, 0);
    } finally {
      global.fetch = realFetch;
    }
  } finally {
    if (previousKey == null) delete process.env.PROPERTYRADAR_API_KEY;
    else process.env.PROPERTYRADAR_API_KEY = previousKey;
  }
});

test('forge_search_properties honors filters, limit, AVM bounds, and spend caps', async () => {
  spend.resetMemory();
  const previousKey = process.env.PROPERTYRADAR_API_KEY;
  const previousDaily = process.env.PROPERTY_SEARCH_MEMBER_DAILY_CAP;
  process.env.PROPERTYRADAR_API_KEY = 'test-pr-key';
  const box = world();
  const issued = await issue(box.store, 'mem_1');
  const seen = [];
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    const parsed = new URL(String(url));
    seen.push({
      purchase: parsed.searchParams.get('Purchase'),
      limit: parsed.searchParams.get('Limit'),
      start: parsed.searchParams.get('Start'),
      body: opts && opts.body,
    });
    const limit = Number(parsed.searchParams.get('Limit') || 0);
    const results = [];
    for (let i = 0; i < limit; i += 1) {
      results.push(radarRow('R' + i, { AVM: i === 0 ? 90000 : (i === 1 ? null : 250000) }));
    }
    return { ok: true, status: 200, json: async () => ({ totalResultCount: 40, results }) };
  };
  try {
    const pulled = await rpc(box, issued.secret, 'forge_search_properties', {
      location: '46307',
      plays: ['prefore'],
      property_types: ['sfr'],
      equity_min: 10,
      limit: 4,
      memberId: 'mem_other',
    });
    assert.equal(pulled.isError, false);
    assert.equal(pulled.payload.returned_count, 4);
    assert.equal(pulled.payload.fetched_count, 4);
    assert.equal(pulled.payload.demo, false);
    assert.equal(pulled.payload.properties[0].city, 'Crown Point');
    assert.equal(pulled.payload.properties[0].equity_thousands, 45);
    assert.equal(seen[0].purchase, '1');
    assert.equal(seen[0].limit, '4');
    const after = await spend.inspect(spend.memoryStore(), 'mem_1', new Date(), spend.capsFromEnv({}));
    assert.equal(after.dailyUsed, 4);

    const capped = await rpc(box, issued.secret, 'forge_search_properties', {
      location: '46307',
      plays: ['vacant'],
      limit: 40,
    });
    assert.equal(capped.isError, false);
    assert.equal(seen[1].limit, '25');
    assert.equal(capped.payload.fetched_count, 25);

    const avm = await rpc(box, issued.secret, 'forge_search_properties', {
      location: '46307',
      plays: ['prefore'],
      limit: 4,
      min_avm: 200000,
    });
    assert.equal(avm.isError, false);
    assert.equal(Number(seen[2].limit) > 4, true);
    assert.equal(Number(seen[2].limit) <= 25, true);
    assert.equal(avm.payload.fetched_count, Number(seen[2].limit));
    assert.equal(avm.payload.matched_count < avm.payload.fetched_count, true);
    assert.equal(avm.payload.properties.every((row) => row.avm >= 200000), true);
    assert.equal(avm.payload.properties.some((row) => row.avm == null), false);

    process.env.PROPERTY_SEARCH_MEMBER_DAILY_CAP = '0';
    const beforeBlocked = seen.length;
    const blocked = await rpc(box, issued.secret, 'forge_search_properties', {
      location: '46307',
      plays: ['prefore'],
      limit: 4,
    });
    assert.equal(blocked.isError, true);
    assert.equal(blocked.payload.code, 'spend_cap');
    assert.match(blocked.payload.error, /Property Search limit/);
    assert.equal(seen.length, beforeBlocked);

    const events = await box.agentStore.listEvents('mem_1', 10);
    assert.equal(events.some((row) => /Searched FORGE Property Search/.test(row.title)), true);
  } finally {
    global.fetch = realFetch;
    if (previousKey == null) delete process.env.PROPERTYRADAR_API_KEY;
    else process.env.PROPERTYRADAR_API_KEY = previousKey;
    if (previousDaily == null) delete process.env.PROPERTY_SEARCH_MEMBER_DAILY_CAP;
    else process.env.PROPERTY_SEARCH_MEMBER_DAILY_CAP = previousDaily;
    spend.resetMemory();
  }
});

test('forge_search_properties demo mode does not charge caps', async () => {
  spend.resetMemory();
  const previousKey = process.env.PROPERTYRADAR_API_KEY;
  delete process.env.PROPERTYRADAR_API_KEY;
  const box = world();
  const issued = await issue(box.store, 'mem_1');
  try {
    const demo = await rpc(box, issued.secret, 'forge_search_properties', {
      location: 'Crown Point, IN',
      plays: ['prefore'],
      limit: 3,
    });
    assert.equal(demo.isError, false);
    assert.equal(demo.payload.demo, true);
    assert.equal(demo.payload.returned_count <= 3, true);
    assert.equal(demo.payload.properties[0].play_ids.includes('prefore'), true);
    const after = await spend.inspect(spend.memoryStore(), 'mem_1', new Date(), spend.capsFromEnv({}));
    assert.equal(after.dailyUsed, 0);
  } finally {
    if (previousKey == null) delete process.env.PROPERTYRADAR_API_KEY;
    else process.env.PROPERTYRADAR_API_KEY = previousKey;
  }
});

test('forge_create_crm_deal is member-scoped, writes deal_numbers, and guards duplicates', async () => {
  const data = createMemoryData({
    crmDeals: [
      { id: 'crm-other', memberstack_id: 'mem_other', property_address: '10 Oak Ave, Crown Point, IN 46307', deal_type: 'wholesale', stage: 'New Lead', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    ],
  });
  const box = world({ data });
  const issued = await issue(box.store, 'mem_1');

  const missing = await rpc(box, issued.secret, 'forge_create_crm_deal', { city: 'Crown Point' });
  assert.equal(missing.isError, true);
  assert.match(missing.payload.error, /address is required/);

  const badStage = await rpc(box, issued.secret, 'forge_create_crm_deal', { address: '10 Oak Ave', stage: 'Nope' });
  assert.equal(badStage.isError, true);

  const created = await rpc(box, issued.secret, 'forge_create_crm_deal', {
    address: '10 Oak Ave',
    city: 'Crown Point',
    state: 'IN',
    zip: '46307',
    strategy: 'fix_flip',
    seller_name: 'Jane Public',
    seller_phone: '219-555-0100',
    seller_email: 'jane@example.com',
    asking_price: 120000,
    arv: 210000,
    rehab_estimate: 35000,
    deal_numbers: { assignment_fee: 8000 },
    notes: 'High equity pre-foreclosure',
    zillow_url: 'https://www.zillow.com/homes/10-Oak',
    property_radar_id: 'R10',
    source: 'forge_search_properties',
    memberId: 'mem_other',
    memberstack_id: 'mem_other',
  });
  assert.equal(created.isError, false);
  assert.equal(created.payload.created, true);
  assert.equal(created.payload.deal.dealType, 'fix_flip');
  assert.equal(created.payload.deal.stage, 'New Lead');
  assert.equal(created.payload.deal.dealNumbers.purchase_price, 120000);
  assert.equal(created.payload.deal.dealNumbers.arv, 210000);
  assert.equal(created.payload.deal.dealNumbers.repairs, 35000);
  assert.equal(created.payload.deal.dealNumbers.assignment_fee, 8000);
  assert.match(created.payload.deal.address, /10 Oak Ave/);
  assert.match(created.payload.crm_url, /crm\.html/);

  const snap = data._debugCrm();
  assert.equal(snap.deals.filter((row) => row.memberstack_id === 'mem_1').length, 1);
  assert.equal(snap.deals.some((row) => row.memberstack_id === 'mem_other'), true);
  assert.equal(snap.contacts[0].name, 'Jane Public');
  assert.equal(snap.notes[0].body.includes('High equity pre-foreclosure'), true);

  const duplicate = await rpc(box, issued.secret, 'forge_create_crm_deal', {
    address: '  10 oak ave, crown point, in 46307 ',
  });
  assert.equal(duplicate.isError, false);
  assert.equal(duplicate.payload.created, false);
  assert.equal(duplicate.payload.already_exists, true);
  assert.equal(duplicate.payload.deal.id, created.payload.deal.id);
  assert.equal(data._debugCrm().deals.filter((row) => row.memberstack_id === 'mem_1').length, 1);

  const allowed = await rpc(box, issued.secret, 'forge_create_crm_deal', {
    address: '10 Oak Ave, Crown Point, IN 46307',
    allow_duplicate: true,
    strategy: 'wholesale',
  });
  assert.equal(allowed.payload.created, true);
  assert.equal(data._debugCrm().deals.filter((row) => row.memberstack_id === 'mem_1').length, 2);

  const events = await box.agentStore.listEvents('mem_1', 10);
  assert.equal(events.some((row) => row.title === 'Added 10 Oak Ave, Crown Point, IN 46307 to Deal CRM'), true);
  assert.equal(events.some((row) => row.metadata && row.metadata.deal_id === allowed.payload.deal.id), true);
});

test('Bot Kit 1.3.0 documents the new Property Search and Deal CRM tools', () => {
  assert.equal(kit.BOT_KIT_VERSION, '1.3.0');
  const script = kit.getInstallerScript();
  assert.match(script, /forge_count_properties/);
  assert.match(script, /forge_search_properties/);
  assert.match(script, /forge_create_crm_deal/);
  assert.match(script, /kit_version":"1.3.0"/);
  assert.equal(core.PAGE_SIZE, 25);
});
