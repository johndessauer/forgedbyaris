// ARIS Operator Mode: plain-English actions, member scoping, caps, cards, navigation.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const operator = require('../assets/js/aris-operator');
const pdf = require('../assets/js/aris-doc-pdf');
const criteria = require('../netlify/functions/_Lib/lead-criteria');
const spend = require('../netlify/functions/_Lib/property-search-spend');
const { createHandler, childEvent } = require('../netlify/functions/_Lib/aris-operator-dispatch');

const COACH = fs.readFileSync(path.join(__dirname, '../aris-coach.html'), 'utf8');
const OPERATOR_JS = fs.readFileSync(path.join(__dirname, '../assets/js/aris-operator.js'), 'utf8');
const PROMPT = fs.readFileSync(path.join(__dirname, '../netlify/edge-functions/aris-stream.js'), 'utf8');
const SEARCH_PAGE = fs.readFileSync(path.join(__dirname, '../property-search.html'), 'utf8');
const ANALYZER = fs.readFileSync(path.join(__dirname, '../deal-analyzer.html'), 'utf8');

function loadPropertySearch() {
  const stubs = {
    [path.join(__dirname, '../netlify/functions/_Lib/verify-member.js')]: { verifyMember: async () => 'mem_1', AuthError: class extends Error {} },
    [path.join(__dirname, '../netlify/functions/_Lib/membership.js')]: {
      enforceMembership: async () => ({ access: { memberId: 'mem_1', active: true, empire: true, comps: true } }),
    },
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
    return require('../netlify/functions/property-search');
  } finally {
    Module._load = orig;
  }
}

function memberGate(event) {
  const headers = event.headers || {};
  const auth = headers.authorization || headers.Authorization || '';
  if (!/^Bearer\s+\S+/.test(auth) || /Bearer\s+null$/.test(auth)) {
    return { response: { statusCode: 401, body: JSON.stringify({ error: 'Please log in again.' }) } };
  }
  return { access: { memberId: 'mem_from_token', active: true } };
}

function handlerWith(invoke) {
  return createHandler({ enforceMembership: memberGate, invoke: invoke });
}

function call(handler, body, auth) {
  return handler({
    httpMethod: 'POST',
    headers: auth === undefined ? { authorization: 'Bearer tok' } : (auth ? { authorization: auth } : {}),
    body: JSON.stringify(body),
  }).then(function (res) {
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  });
}

test('plain English becomes a Property Search for duplexes in Lafayette', () => {
  const parsed = operator.parseSearchRequest({
    query: '10 duplexes in Lafayette, IN under $200k with 40%+ equity',
  });
  assert.equal(parsed.location, 'Lafayette, IN');
  assert.deepEqual(parsed.propertyTypes, ['multifamily']);
  assert.equal(parsed.noun, 'duplex');
  assert.equal(parsed.priceMax, 200000);
  assert.equal(parsed.equityMin, 40);
  assert.equal(parsed.requestedCount, 10);
  assert.deepEqual(parsed.leadTypes, []);
  const params = operator.searchQueryParams(parsed);
  assert.equal(params.action, 'search');
  assert.equal(params.open, '1');
  assert.equal(params.ptypes, 'multifamily');
  assert.equal(params.emin, '40');
  assert.equal(params.avmax, '200000');
  assert.equal(params.plays, undefined);
  const compiled = criteria.compileSearch(params);
  assert.equal(compiled.error, undefined);
  assert.ok(compiled.criteria.some(function (item) { return item.name === 'City' && item.value[0] === 'Lafayette'; }));
  assert.ok(compiled.criteria.some(function (item) { return item.name === 'DefaultState'; }));
  assert.ok(compiled.criteria.some(function (item) { return item.name === 'EquityPercent'; }));
  assert.equal(compiled.criteria.some(function (item) { return item.name === 'AVM'; }), false);
  assert.match(compiled.link, /ptypes=multifamily/);
  assert.match(compiled.link, /emin=40/);
});

test('a named lead type stays on the existing search and an open search still needs a filter', () => {
  const absentee = operator.parseSearchRequest({ query: 'absentee owners in 46307' });
  assert.deepEqual(absentee.leadTypes, ['absentee']);
  assert.equal(absentee.location, '46307');
  assert.equal(operator.searchQueryParams(absentee).open, undefined);
  assert.equal(operator.searchQueryParams(absentee).plays, 'absentee');
  const bare = criteria.compileSearch({ location: 'Lafayette, IN', open: '1' });
  assert.equal(bare.status, 400);
  const stillRequired = criteria.compileSearch({ location: '46307' });
  assert.match(stillRequired.error, /lead type/);
});

test('price filter uses the value on the record and leaves the list alone when there is no value', () => {
  const priced = operator.applyPriceFilter([
    { id: 'a', avm: 150000 },
    { id: 'b', avm: 240000 },
    { id: 'c', avm: null },
  ], null, 200000);
  assert.equal(priced.applied, true);
  assert.deepEqual(priced.results.map(function (row) { return row.id; }), ['a']);
  const missing = operator.applyPriceFilter([{ id: 'a' }, { id: 'b' }], null, 200000);
  assert.equal(missing.applied, false);
  assert.equal(missing.results.length, 2);
});

test('missing login never reaches Property Search or the CRM', async () => {
  const calls = [];
  const handler = handlerWith(async function (name) { calls.push(name); });
  const res = await call(handler, { tool: 'run_property_search', input: { query: 'duplexes in Lafayette, IN' } }, null);
  assert.equal(res.status, 401);
  assert.deepEqual(calls, []);
  const blocked = await call(handler, { tool: 'send_email', input: { address: '1 Main' } });
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.refused, true);
  assert.match(blocked.body.error, /does not send email/);
  assert.deepEqual(calls, []);
});

test('a client-supplied member id is stripped and the CRM write uses the session token', async () => {
  const calls = [];
  const handler = handlerWith(async function (name, event) {
    calls.push({ name: name, event: event });
    if (name === 'crm-deals') {
      return { statusCode: 201, body: JSON.stringify({ deal: { id: 'deal-1', property_address: '12 Oak St' } }) };
    }
    return { statusCode: 201, body: JSON.stringify({ note: { id: 'n1' } }) };
  });
  const res = await call(handler, {
    tool: 'save_deals',
    memberstack_id: 'mem_other',
    input: {
      memberstack_id: 'mem_other',
      deals: [
        { address: '12 Oak St', deal_type: 'wholesale', equity: 40 },
        { address: '14 Oak St' },
      ],
    },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.saved.length, 2);
  assert.equal(res.body.action.title, 'Saved 2 deals to Deal CRM');
  assert.equal(res.body.action.href, 'crm.html?from=aris');
  const creates = calls.filter(function (item) { return item.name === 'crm-deals'; });
  assert.equal(creates.length, 2);
  creates.forEach(function (item) {
    const body = JSON.parse(item.event.body);
    assert.equal(body.action, 'create');
    assert.equal(body.memberstack_id, undefined);
    assert.equal(body.memberId, undefined);
    assert.equal(item.event.headers.authorization, 'Bearer tok');
    assert.equal(body.stage, 'New Lead');
  });
  assert.equal(JSON.parse(creates[0].event.body).deal_type, 'wholesale');
  assert.equal(calls.some(function (item) { return item.name === 'rentcast-comps'; }), false);
});

test('the daily Property Search cap is enforced by the existing search handler', async () => {
  const ps = loadPropertySearch();
  const previousKey = process.env.PROPERTYRADAR_API_KEY;
  const previousDaily = process.env.PROPERTY_SEARCH_MEMBER_DAILY_CAP;
  const realFetch = global.fetch;
  const seen = [];
  spend.resetMemory();
  global.fetch = async function (url) {
    seen.push(String(url));
    return { ok: true, status: 200, json: async function () { return { results: [], totalResultCount: 0 }; }, text: async function () { return ''; } };
  };
  try {
    process.env.PROPERTYRADAR_API_KEY = 'test-key';
    process.env.PROPERTY_SEARCH_MEMBER_DAILY_CAP = '0';
    const handler = handlerWith(function (name, event) {
      assert.equal(name, 'property-search');
      assert.equal(event.queryStringParameters.memberstack_id, undefined);
      return ps.handler(event);
    });
    const res = await call(handler, {
      tool: 'run_property_search',
      input: { query: 'absentee owners in 46307' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, false);
    assert.match(res.body.error, /today's Property Search limit/);
    assert.equal(seen.length, 0);
    assert.ok(!res.body.action);
  } finally {
    global.fetch = realFetch;
    spend.resetMemory();
    if (previousKey == null) delete process.env.PROPERTYRADAR_API_KEY;
    else process.env.PROPERTYRADAR_API_KEY = previousKey;
    if (previousDaily == null) delete process.env.PROPERTY_SEARCH_MEMBER_DAILY_CAP;
    else process.env.PROPERTY_SEARCH_MEMBER_DAILY_CAP = previousDaily;
  }
});

test('a live search returns an action card and a handoff that does not buy the page again', async () => {
  const handler = handlerWith(async function (name) {
    assert.equal(name, 'property-search');
    return {
      statusCode: 200,
      body: JSON.stringify({
        results: [
          { id: '1', address: '10 Main', avm: 180000, owner: 'Hidden Owner' },
          { id: '2', address: '11 Main', avm: 260000, owner: 'Other Owner' },
        ],
        total: 2,
        demo: false,
        link: '/property-search.html?location=Lafayette%2C+IN&ptypes=multifamily&emin=40',
      }),
    };
  });
  const res = await call(handler, {
    tool: 'run_property_search',
    input: { query: '10 duplexes in Lafayette, IN under $200k with 40%+ equity' },
  });
  assert.equal(res.body.ok, true);
  assert.equal(res.body.count, 1);
  assert.equal(res.body.action.title, 'Searched 1 duplex in Lafayette, IN');
  assert.match(res.body.action.href, /from=aris/);
  assert.equal(res.body.searchHandoff.results.length, 1);
  assert.equal(res.body.searchHandoff.rerunSearch, false);
  assert.equal(JSON.stringify(operator.modelView(res.body)).includes('Hidden Owner'), false);
  const card = operator.renderActionCardHtml(res.body.action);
  assert.match(card, /Searched 1 duplex in Lafayette, IN/);
  assert.match(card, /aris-action-card/);
  assert.match(card, /Open results/);
  const storage = memory();
  operator.applyClientEffects(res.body, { session: storage, local: storage });
  const loaded = operator.loadSearchHandoff(storage);
  const href = res.body.link;
  const parsed = require('../assets/js/lead-filters').parsePropertySearchLink(href.slice(href.indexOf('?')));
  assert.equal(operator.handoffMatches(loaded, parsed), true);
});

test('Deal Analyzer prefill and the LOI draft stay inside FORGE', async () => {
  const calls = [];
  const handler = handlerWith(async function (name) { calls.push(name); });
  const opened = await call(handler, {
    tool: 'open_deal_analyzer',
    input: {
      address: '500 Ferry St, Lafayette, IN',
      tab: 'flip',
      purchase_price: 180000,
      rehab: 25000,
      arv: 260000,
      estimates: true,
    },
  });
  assert.equal(opened.body.transfer.tab, 'flip');
  assert.equal(opened.body.transfer.fields['f-purchase'], 180000);
  assert.equal(opened.body.transfer.fields['f-rehab'], 25000);
  assert.equal(opened.body.transfer.fields['f-arv'], 260000);
  assert.equal(opened.body.transfer.fields['f-address'], '500 Ferry St, Lafayette, IN');
  assert.equal(opened.body.transfer.source, 'aris-operator');
  assert.equal(opened.body.disclaimer, operator.CAST_DISCLAIMER);
  assert.equal(JSON.stringify(opened.body).toLowerCase().includes('rentcast'), false);
  assert.match(opened.body.action.title, /Deal Analyzer/);
  assert.equal(calls.length, 0);

  const loi = await call(handler, {
    tool: 'prep_loi',
    input: { address: '500 Ferry St', purchase_price: 180000, arv: 260000, buyer: 'Alex Investor' },
  });
  assert.equal(pdf.isDocument(loi.body.document), true);
  assert.match(loi.body.document, /^LOI Prep — 500 Ferry St/);
  assert.match(loi.body.document, /Nothing in this draft was emailed/);
  assert.match(loi.body.document, /FORGE Cast/);
  assert.match(loi.body.document, /not an appraisal/);
  assert.equal(/kingdom\s*320/i.test(loi.body.document), false);
  assert.equal(/\b\d{3}[-.)]\s*\d{3}[-.)]\s*\d{4}\b/.test(loi.body.document), false);
  assert.equal(/rentcast|propstream/i.test(loi.body.document), false);
  assert.equal(loi.body.action.navigate, false);

  const sent = await call(handler, { tool: 'prep_loi', input: { address: '500 Ferry St', send: true } });
  assert.equal(sent.body.refused, true);
  assert.equal(sent.body.document, undefined);
});

test('navigation stays on FORGE pages and auto-navigate is off until the member turns it on', () => {
  const bad = operator.buildNavigation('https://evil.example/phish', { location: '46307' });
  assert.ok(bad.error);
  const js = operator.buildNavigation('javascript:alert(1)');
  assert.ok(js.error);
  const page = operator.buildNavigation('Market Oracle', { location: 'Lafayette, IN' });
  assert.equal(page.href, 'market-oracle.html?location=Lafayette%2C%20IN');
  const lender = operator.buildNavigation('lender-directory');
  assert.equal(lender.name, 'Lender Directory');
  const storage = memory();
  const action = operator.actionCard({
    kind: 'navigate',
    title: 'Opening Deal Analyzer',
    href: 'deal-analyzer.html',
    navigate: true,
    pageName: 'Deal Analyzer',
  });
  assert.equal(operator.navigationPlan(action, storage).go, false);
  operator.setAutoNavigate(storage, true);
  const plan = operator.navigationPlan(action, storage);
  assert.equal(plan.go, true);
  assert.equal(plan.label, 'Moving you to Deal Analyzer...');
  const escaped = operator.renderActionCardHtml(operator.actionCard({
    kind: 'search',
    title: '<script>alert(1)</script>',
    href: 'property-search.html',
    label: 'Open',
    navigate: true,
  }));
  assert.equal(escaped.includes('<script>'), false);
  assert.match(escaped, /&lt;script&gt;/);
});

test('the coach, the prompt, and Property Search are wired for operator cards', () => {
  assert.match(COACH, /name: 'search_leads'/);
  assert.match(COACH, /aris-operator\.js/);
  assert.match(COACH, /ForgeArisOperator\.tools/);
  assert.match(OPERATOR_JS, /name: 'run_property_search'/);
  assert.match(COACH, /id="aris-autonav"/);
  assert.match(COACH, /id="aris-moving"/);
  assert.match(COACH, /renderOperatorCard/);
  assert.match(COACH, /executeOperatorTool/);
  assert.match(PROMPT, /run_property_search/);
  assert.match(PROMPT, /FORGE Cast/);
  assert.match(PROMPT, /estimate, not an appraisal/);
  assert.match(PROMPT, /Never send the member to PropStream/);
  assert.match(SEARCH_PAGE, /from'\) !== 'aris'/);
  assert.match(SEARCH_PAGE, /readArisHandoff/);
  assert.match(SEARCH_PAGE, /aris-operator\.js/);
  assert.match(ANALYZER, /aris-operator/);
  assert.match(ANALYZER, /transfer\.disclaimer/);
  assert.equal(/kingdom\s*320/i.test(COACH + PROMPT), false);
});

test('child events keep the bearer token and drop a forged member id', () => {
  const event = childEvent(
    { headers: { Authorization: 'Bearer real-token' } },
    'POST',
    null,
    { action: 'create', property_address: '1 Main', memberstack_id: 'mem_other', memberId: 'mem_other' }
  );
  assert.equal(event.headers.authorization, 'Bearer real-token');
  const body = JSON.parse(event.body);
  assert.equal(body.property_address, '1 Main');
  assert.equal(body.memberstack_id, undefined);
  assert.equal(body.memberId, undefined);
});

function memory() {
  const data = new Map();
  return {
    getItem: function (key) { return data.has(key) ? data.get(key) : null; },
    setItem: function (key, value) { data.set(key, String(value)); },
    removeItem: function (key) { data.delete(key); },
  };
}
