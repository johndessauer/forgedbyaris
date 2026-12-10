// Server-side plan gate. Plan ids match the member pages; the browser is
// not what decides whether a function or a member page is served.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { pathToFileURL } = require('url');

const {
  PLAN_IDS,
  hasActiveMembership,
  hasEmpireAccess,
  hasNonLivePlan,
  isEmpireCategory,
  isEmpireAnalyzerTab,
  isCreativeFinanceCommercial,
  requiresEmpireAnalyzer,
  EMPIRE_SCENARIO_TITLE,
} = require('../netlify/functions/_Lib/plans');
const { requireMembership, enforceMembership, empireLessonPayload, creativeFinanceLessonPayload } = require('../netlify/functions/_Lib/membership');
const { CREATIVE_FINANCE_COMMERCIAL_VIDEOS } = require('../netlify/functions/_Lib/creative-finance-lessons');
const { createHandler: createQuote } = require('../netlify/functions/aris-quote');

function pc(planId, status, priceId) {
  return { planId, status: status || 'ACTIVE', payment: priceId ? { priceId } : undefined };
}

test('live plan rules match the member pages and do not widen Empire', () => {
  const memberOnly = [
    PLAN_IDS.FOUNDATION,
    PLAN_IDS.FOUNDATION_180,
    PLAN_IDS.FORTIVA_1997,
    PLAN_IDS.FORTIVA_1497,
    PLAN_IDS.WEBINAR_997_FOUNDATION,
  ];
  for (const id of memberOnly) {
    assert.equal(hasActiveMembership([pc(id, 'ACTIVE')]), true, id);
    assert.equal(hasEmpireAccess([pc(id, 'ACTIVE')]), false, id);
    assert.equal(hasActiveMembership([pc(id, 'TRIALING')]), true, id);
    assert.equal(hasActiveMembership([pc(id, 'CANCELED')]), false, id);
    assert.equal(hasActiveMembership([pc(id, 'PAST_DUE')]), false, id);
    assert.equal(hasActiveMembership([pc(id, 'REQUIRES_PAYMENT')]), false, id);
    assert.equal(hasNonLivePlan([pc(id, 'REQUIRES_PAYMENT')]), true, id);
    assert.equal(hasNonLivePlan([pc(id, 'PAST_DUE')]), true, id);
    assert.equal(hasNonLivePlan([pc(id, 'ACTIVE')]), false, id);
    assert.equal(hasNonLivePlan([pc(id, 'TRIALING')]), false, id);
  }

  const both = [
    PLAN_IDS.FORGE_ZERO,
    PLAN_IDS.FOUNDATION_EMPIRE,
    PLAN_IDS.FOUNDATION_EMPIRE_MANUAL,
    PLAN_IDS.FOUNDING_MEMBER,
    PLAN_IDS.FOUNDING_MEMBER_VIP,
    PLAN_IDS.FWN_LAUNCH,
    PLAN_IDS.FWN_ACCELERATOR,
    PLAN_IDS.FWN_997,
    PLAN_IDS.FWN_1797,
    PLAN_IDS.WEBINAR_997,
    PLAN_IDS.WEBINAR_1797,
    PLAN_IDS.WEBINAR_2997_RICH,
  ];
  for (const id of both) {
    assert.equal(hasActiveMembership([pc(id, 'ACTIVE')]), true, id);
    assert.equal(hasEmpireAccess([pc(id, 'ACTIVE')]), true, id);
  }

  // Legacy founding / beta prices, including a plan id the pages do not list.
  assert.equal(hasActiveMembership([pc('pln_other', 'ACTIVE', 'prc_-97-direct-ka9b0lq3')]), true);
  assert.equal(hasEmpireAccess([pc('pln_other', 'ACTIVE', 'prc_497-97-3m13d01j8')]), true);
  assert.equal(hasActiveMembership([pc('pln_other', 'CANCELED', 'prc_497-97-3m13d01j8')]), false);

  // Empire add-on alone is not base access. It is a live plan, so it is not
  // a failed payment — the pages still send that member to signup.
  assert.equal(hasActiveMembership([pc(PLAN_IDS.EMPIRE, 'ACTIVE')]), false);
  assert.equal(hasEmpireAccess([pc(PLAN_IDS.EMPIRE, 'ACTIVE')]), true);
  assert.equal(hasNonLivePlan([pc(PLAN_IDS.EMPIRE, 'ACTIVE')]), false);
  assert.equal(hasActiveMembership([]), false);
  assert.equal(hasActiveMembership(null), false);
  assert.equal(hasNonLivePlan([]), false);
  assert.equal(hasNonLivePlan(null), false);
  assert.equal(hasNonLivePlan([pc(PLAN_IDS.FOUNDING_MEMBER, 'REQUIRES_PAYMENT')]), true);
  assert.equal(hasNonLivePlan([pc(PLAN_IDS.FOUNDING_MEMBER, 'past_due')]), true);
  assert.equal(hasActiveMembership([pc(PLAN_IDS.FOUNDING_MEMBER, 'REQUIRES_PAYMENT')]), false);

  assert.equal(isEmpireCategory('Syndication'), true);
  assert.equal(isEmpireCategory('hotels & hospitality'), true);
  assert.equal(isEmpireCategory('Wholesaling'), false);
  assert.equal(isEmpireAnalyzerTab('Hotel'), true);
  assert.equal(isEmpireAnalyzerTab('hotel'), true);
  assert.equal(isEmpireAnalyzerTab('wholesale'), false);
  assert.equal(isEmpireAnalyzerTab('multi'), false);
  assert.equal(isEmpireAnalyzerTab('lease-option'), false);
  assert.equal(isEmpireAnalyzerTab('subject-to'), false);
  assert.equal(isEmpireAnalyzerTab('assumption'), false);

  // Residential creative-finance views stay on Foundation. The commercial
  // section is Empire-only, judged from the saved payload.
  for (const tab of ['lease-option', 'subject-to', 'assumption']) {
    assert.equal(requiresEmpireAnalyzer(tab, { propertyClass: 'residential' }), false, tab);
    assert.equal(requiresEmpireAnalyzer(tab, { propertyClass: 'commercial' }), true, tab);
    assert.equal(isCreativeFinanceCommercial(tab, { inputs: { propertyClass: 'commercial' } }), true, tab);
    assert.equal(requiresEmpireAnalyzer(tab, null), false, tab);
  }
  assert.equal(requiresEmpireAnalyzer('hotel', { propertyClass: 'residential' }), true);
  assert.equal(requiresEmpireAnalyzer('wholesale', { propertyClass: 'commercial' }), false);
});

test('creative finance tabs are residential, and the page wires them by data-tab', () => {
  const html = fs.readFileSync(path.join(__dirname, '../deal-analyzer.html'), 'utf8');
  const saved = fs.readFileSync(path.join(__dirname, '../netlify/functions/saved-deals.js'), 'utf8');
  assert.match(html, /data-tab="lease-option"/);
  assert.match(html, /data-tab="subject-to"/);
  assert.match(html, /data-tab="assumption"/);
  assert.match(html, /VA loans are assumable/);
  assert.match(html, /creative-finance-calc\.js/);
  assert.match(html, /querySelector\('#' \+ groupId \+ ' \.tab-btn\[data-tab="/);
  assert.equal(html.includes('tabMap[tab]'), false);
  assert.match(saved, /requiresEmpireAnalyzer/);
  assert.match(saved, /'lease-option': 'lt_rental'/);
  assert.match(saved, /'subject-to': 'lt_rental'/);
  assert.match(saved, /assumption: 'lt_rental'/);
});

test('requireMembership uses the verified memberstack id and the live plan', async () => {
  await assert.rejects(
    () => requireMembership({ headers: {} }, {
      verifyMember: async () => { const e = new Error('Missing or malformed Authorization header'); e.statusCode = 401; throw e; },
      getMember: async () => { throw new Error('member should not be loaded'); },
    }),
    (e) => e.statusCode === 401
  );

  const foundation = { planConnections: [pc(PLAN_IDS.FOUNDATION, 'ACTIVE')] };
  const access = await requireMembership({ headers: { authorization: 'Bearer tok' } }, {
    verifyMember: async () => 'mem_foundation',
    getMember: async (id) => {
      assert.equal(id, 'mem_foundation');
      return foundation;
    },
  });
  assert.equal(access.memberId, 'mem_foundation');
  assert.equal(access.active, true);
  assert.equal(access.empire, false);
  assert.equal(access.comps, false);

  await assert.rejects(
    () => requireMembership({}, {
      need: 'empire',
      verifyMember: async () => 'mem_foundation',
      getMember: async () => foundation,
    }),
    (e) => e.statusCode === 403 && /Empire/.test(e.message)
  );

  await assert.rejects(
    () => requireMembership({}, {
      verifyMember: async () => 'mem_lapsed',
      getMember: async () => ({ planConnections: [pc(PLAN_IDS.FOUNDATION_EMPIRE, 'CANCELED')] }),
    }),
    (e) => e.statusCode === 403 && e.paymentIssue === true && /Active membership/.test(e.message)
  );

  await assert.rejects(
    () => requireMembership({}, {
      verifyMember: async () => 'mem_card',
      getMember: async () => ({ planConnections: [pc(PLAN_IDS.FOUNDING_MEMBER, 'REQUIRES_PAYMENT')] }),
    }),
    (e) => e.statusCode === 403 && e.paymentIssue === true
  );

  await assert.rejects(
    () => requireMembership({}, {
      verifyMember: async () => 'mem_new',
      getMember: async () => ({ planConnections: [] }),
    }),
    (e) => e.statusCode === 403 && e.paymentIssue === false
  );

  await assert.rejects(
    () => requireMembership({}, {
      verifyMember: async () => 'mem_empire_only',
      getMember: async () => ({ planConnections: [pc(PLAN_IDS.EMPIRE, 'ACTIVE')] }),
    }),
    (e) => e.statusCode === 403 && e.paymentIssue === false
  );

  const empire = await requireMembership({}, {
    need: 'empire',
    verifyMember: async () => 'mem_empire',
    getMember: async () => ({ planConnections: [pc(PLAN_IDS.FWN_1797, 'TRIALING')] }),
  });
  assert.equal(empire.memberId, 'mem_empire');
  assert.equal(empire.empire, true);
});

test('empire lesson video ids are served only with empire and are not in the page', () => {
  const html = fs.readFileSync(path.join(__dirname, '../education.html'), 'utf8');
  assert.equal(html.includes('St5NUR2RbLI'), false);
  assert.equal(html.includes('fv5w8ssXuR0'), false);
  assert.match(html, /cc_load_policy=0/);
  assert.match(html, /cc_load_policy:\s*'0'/);

  const locked = empireLessonPayload({ empire: false });
  assert.equal(locked.length, 5);
  assert.equal(locked[0].lessons[0].title.includes('Tenants Pay the Mortgage'), true);
  assert.equal(locked[0].lessons[0].youtubeId, undefined);
  assert.equal(locked[0].lessons[0].description, undefined);

  const open = empireLessonPayload({ empire: true });
  const ids = open.flatMap(m => m.lessons.map(l => l.youtubeId));
  assert.equal(ids.length, 18);
  assert.equal(ids[0], 'St5NUR2RbLI');
  assert.ok(open[0].lessons[0].description);

  const lab = fs.readFileSync(path.join(__dirname, '../real-estate-lab.html'), 'utf8');
  assert.ok(lab.includes(EMPIRE_SCENARIO_TITLE));
  const edge = fs.readFileSync(path.join(__dirname, '../netlify/edge-functions/lib/membership.js'), 'utf8');
  assert.ok(edge.includes(EMPIRE_SCENARIO_TITLE));
});

test('creative finance commercial lesson ids are not returned without Empire', () => {
  const published = {
    'lease-option:7': 'od_uMZmmr3Q',
    'lease-option:8': 'JiVPxFBlLvM',
    'subject-to:11': 'F-m8Gigh90s',
    'assumption:8': 'S4Y8Xy9uIUo',
  };
  assert.deepEqual(CREATIVE_FINANCE_COMMERCIAL_VIDEOS, published);

  const injected = {
    'lease-option:7': 'SECRET_LEASE_7',
    'lease-option:8': 'SECRET_LEASE_8',
    'subject-to:11': 'SECRET_SUBJECT_11',
    'assumption:8': 'SECRET_ASSUMPTION_8',
  };
  for (const access of [null, undefined, { empire: false, active: true }, { active: true }]) {
    const body = JSON.stringify(creativeFinanceLessonPayload(access, injected));
    for (const id of Object.values(injected)) assert.equal(body.includes(id), false, id);
    assert.equal(body.includes('youtubeId'), false);
  }

  const empire = creativeFinanceLessonPayload({ empire: true }, injected);
  assert.equal(empire.paths['lease-option'].find((l) => l.n === 7).youtubeId, 'SECRET_LEASE_7');
  assert.equal(empire.paths['lease-option'].find((l) => l.n === 8).youtubeId, 'SECRET_LEASE_8');
  assert.equal(empire.paths['subject-to'].find((l) => l.n === 11).youtubeId, 'SECRET_SUBJECT_11');
  assert.equal(empire.paths.assumption.find((l) => l.n === 8).youtubeId, 'SECRET_ASSUMPTION_8');
  assert.equal(empire.paths['lease-option'].every((l) => l.empire === true), true);

  const blank = creativeFinanceLessonPayload({ empire: true }, { 'assumption:8': '   ' });
  assert.equal(blank.paths.assumption[0].youtubeId, undefined);

  const shipped = creativeFinanceLessonPayload({ empire: true });
  assert.equal(shipped.paths['lease-option'].find((l) => l.n === 7).youtubeId, 'od_uMZmmr3Q');
  assert.equal(shipped.paths['lease-option'].find((l) => l.n === 8).youtubeId, 'JiVPxFBlLvM');
  assert.equal(shipped.paths['subject-to'].find((l) => l.n === 11).youtubeId, 'F-m8Gigh90s');
  assert.equal(shipped.paths.assumption.find((l) => l.n === 8).youtubeId, 'S4Y8Xy9uIUo');
  assert.deepEqual(shipped.paths['lease-option'].map((l) => l.n), [7, 8]);
  assert.deepEqual(shipped.paths['subject-to'].map((l) => l.n), [11]);
  assert.deepEqual(shipped.paths.assumption.map((l) => l.n), [8]);

  const shippedFoundation = JSON.stringify(creativeFinanceLessonPayload({ empire: false }));
  assert.equal(shippedFoundation.includes('youtubeId'), false);
  for (const id of Object.values(published)) assert.equal(shippedFoundation.includes(id), false, id);

  const html = fs.readFileSync(path.join(__dirname, '../education.html'), 'utf8');
  for (const id of Object.values(injected)) assert.equal(html.includes(id), false, id);
  for (const id of Object.values(published)) assert.equal(html.includes(id), false, id);
  assert.match(html, /action=creative_finance_lessons/);
  assert.match(html, /creative-finance-lessons\.js/);
  const edu = fs.readFileSync(path.join(__dirname, '../netlify/functions/education-data.js'), 'utf8');
  assert.match(edu, /creative_finance_lessons/);
  assert.match(edu, /creativeFinanceLessonPayload\(access\)/);
});

test('member content functions call the shared gate', () => {
  const root = path.join(__dirname, '../netlify/functions');
  const files = [
    'education-data.js', 'video-library.js', 'lab-scenarios.js', 'property-search.js',
    'crm-contacts.js', 'crm-deals.js', 'crm-notes.js', 'saved-deals.js',
    'deal-documents.js', 'profile-data.js', 'member-stats.js', 'membership-check.js',
    'storage-upload.js',
    'calendar-feed.js',
  ];
  for (const name of files) {
    const src = fs.readFileSync(path.join(root, name), 'utf8');
    assert.match(src, /enforceMembership|requireMembership/, name);
  }
  const quote = fs.readFileSync(path.join(root, 'aris-quote.js'), 'utf8');
  assert.match(quote, /requireMembership/);
  const edu = fs.readFileSync(path.join(root, 'education-data.js'), 'utf8');
  assert.match(edu, /isEmpireCategory/);
  assert.match(edu, /empire_lessons/);
  const comps = fs.readFileSync(path.join(root, 'rentcast-comps.js'), 'utf8');
  assert.match(comps, /hasCompsAccess/);
});

test('education get refuses an empire category unless the plan includes empire', async () => {
  const memPath = path.join(__dirname, '../netlify/functions/_Lib/membership.js');
  const sbPath = path.join(__dirname, '../netlify/functions/_Lib/supabase-client.js');
  const state = { empire: false };
  const chain = () => {
    const q = {
      select() { return q; },
      eq() { return q; },
      order() { return Promise.resolve({ data: [], error: null }); },
      maybeSingle: async () => ({ data: { id: 'mod-1', category: 'Syndication', title: 'Syndication' }, error: null }),
    };
    return q;
  };
  const stubs = {
    [memPath]: {
      enforceMembership: async () => ({ access: { memberId: 'mem_1', active: true, empire: state.empire, comps: state.empire } }),
      isEmpireCategory: (c) => String(c || '').toLowerCase() === 'syndication',
      empireLessonPayload: () => [{ module: 1, title: 'Locked', lessons: [{ n: 1, title: 'T' }] }],
      creativeFinanceLessonPayload: (access) => creativeFinanceLessonPayload(access, {
        'lease-option:7': 'SECRET_LEASE_7',
        'lease-option:8': 'SECRET_LEASE_8',
        'subject-to:11': 'SECRET_SUBJECT_11',
        'assumption:8': 'SECRET_ASSUMPTION_8',
      }),
    },
    [sbPath]: { supabase: { from() { return chain(); } } },
  };
  const orig = Module._load;
  Module._load = function (request, parent, isMain) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
    return orig.apply(this, arguments);
  };
  try {
    const resolved = require.resolve('../netlify/functions/education-data');
    delete require.cache[resolved];
    const mod = require('../netlify/functions/education-data');
    const event = {
      httpMethod: 'GET',
      headers: { authorization: 'Bearer tok' },
      queryStringParameters: { action: 'get', id: 'mod-1', tier: 'rookie' },
    };
    const denied = await mod.handler(event);
    assert.equal(denied.statusCode, 403);
    assert.match(denied.body, /Empire/);

    state.empire = true;
    const allowed = await mod.handler(event);
    assert.equal(allowed.statusCode, 200);
    const body = JSON.parse(allowed.body);
    assert.equal(body.module.category, 'Syndication');

    const lessons = await mod.handler({ ...event, queryStringParameters: { action: 'empire_lessons' } });
    assert.equal(lessons.statusCode, 200);
    assert.equal(JSON.parse(lessons.body).modules[0].title, 'Locked');

    state.empire = false;
    const hiddenVideos = await mod.handler({ ...event, queryStringParameters: { action: 'creative_finance_lessons' } });
    assert.equal(hiddenVideos.statusCode, 200);
    assert.equal(hiddenVideos.body.includes('SECRET_LEASE_7'), false);
    assert.equal(hiddenVideos.body.includes('SECRET_LEASE_8'), false);
    assert.equal(hiddenVideos.body.includes('SECRET_SUBJECT_11'), false);
    assert.equal(hiddenVideos.body.includes('SECRET_ASSUMPTION_8'), false);
    assert.equal(hiddenVideos.body.includes('youtubeId'), false);
    const hiddenJson = JSON.parse(hiddenVideos.body);
    assert.deepEqual(hiddenJson.paths['lease-option'].map((l) => l.n), [7, 8]);
    assert.equal(hiddenJson.paths['subject-to'][0].n, 11);
    assert.equal(hiddenJson.paths.assumption[0].n, 8);

    state.empire = true;
    const shownVideos = await mod.handler({ ...event, queryStringParameters: { action: 'creative_finance_lessons' } });
    assert.equal(shownVideos.statusCode, 200);
    const shownJson = JSON.parse(shownVideos.body);
    assert.equal(shownJson.paths['lease-option'].find((l) => l.n === 7).youtubeId, 'SECRET_LEASE_7');
    assert.equal(shownJson.paths['lease-option'].find((l) => l.n === 8).youtubeId, 'SECRET_LEASE_8');
    assert.equal(shownJson.paths['subject-to'].find((l) => l.n === 11).youtubeId, 'SECRET_SUBJECT_11');
    assert.equal(shownJson.paths.assumption.find((l) => l.n === 8).youtubeId, 'SECRET_ASSUMPTION_8');
  } finally {
    Module._load = orig;
    delete require.cache[require.resolve('../netlify/functions/education-data')];
  }
});

test('aris-quote does not call Anthropic without a live plan', async () => {
  let called = false;
  const handler = createQuote({
    env: { ANTHROPIC_API_KEY: 'k' },
    requireMembership: async () => { const e = new Error('Active membership required'); e.statusCode = 403; throw e; },
    fetch: async () => { called = true; return { json: async () => ({}) }; },
  });
  const res = await handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer tok' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
  });
  assert.equal(res.statusCode, 403);
  assert.equal(called, false);
  assert.match(res.body, /membership_required/);
});

async function loadEdge(name) {
  const edge = path.join(__dirname, '../netlify/edge-functions');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  fs.mkdirSync(path.join(dir, 'lib'));
  fs.copyFileSync(path.join(edge, name), path.join(dir, name.replace(/\.js$/, '.mjs')));
  for (const file of fs.readdirSync(path.join(edge, 'lib'))) {
    if (file.endsWith('.js')) fs.copyFileSync(path.join(edge, 'lib', file), path.join(dir, 'lib', file));
  }
  fs.copyFileSync(path.join(edge, 'lib', 'membership.js'), path.join(dir, 'lib', 'membership.js'));
  const speech = path.join(edge, 'lib', 'speech-text.js');
  if (fs.existsSync(speech)) fs.copyFileSync(speech, path.join(dir, 'lib', 'speech-text.js'));
  const memoryLib = path.join(edge, 'lib', 'aris-memory.js');
  if (fs.existsSync(memoryLib)) fs.copyFileSync(memoryLib, path.join(dir, 'lib', 'aris-memory.js'));
  const resolveLib = path.join(edge, 'lib', 'resolve-uploads.js');
  if (fs.existsSync(resolveLib)) fs.copyFileSync(resolveLib, path.join(dir, 'lib', 'resolve-uploads.js'));
  const sanitizeLib = path.join(edge, 'lib', 'anthropic-messages.js');
  if (fs.existsSync(sanitizeLib)) fs.copyFileSync(sanitizeLib, path.join(dir, 'lib', 'anthropic-messages.js'));
  return import(pathToFileURL(path.join(dir, name.replace(/\.js$/, '.mjs'))).href + '?t=' + Math.random());
}

test('member pages and vault files are not served before the plan check', async () => {
  delete globalThis.__forgeTestMembership;
  const mod = await loadEdge('member-page.js');
  let served = false;
  const res = await mod.default(new Request('https://preview.example/education.html'), {
    next: async () => { served = true; return new Response('SECRET PAGE'); },
  });
  const text = await res.text();
  assert.equal(served, false);
  assert.match(text, /Checking your membership/);
  assert.equal(text.includes('SECRET PAGE'), false);

  const doc = await mod.default(new Request('https://preview.example/docs/FORGE-Bill-of-Sale.docx'), {
    next: async () => { served = true; return new Response('DOC BYTES'); },
  });
  assert.equal(served, false);
  assert.match(await doc.text(), /Checking your membership/);
});

test('a live plan receives the page; foundation does not receive deal network', async () => {
  delete globalThis.__forgeTestMembership;
  const mod = await loadEdge('member-page.js');
  const realFetch = globalThis.fetch;
  const flags = { empire: false };
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/\.netlify\/functions\/membership-check$/);
    return new Response(JSON.stringify({ memberId: 'mem_1', active: true, empire: flags.empire, comps: flags.empire }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const page = await mod.default(new Request('https://preview.example/property-search.html', {
      headers: { cookie: 'forge_ms=' + encodeURIComponent('jwt') },
    }), { next: async () => new Response('PROPERTY SEARCH') });
    assert.equal(await page.text(), 'PROPERTY SEARCH');
    assert.equal(page.headers.get('cache-control'), 'private, no-store');

    const network = await mod.default(new Request('https://preview.example/deal-network', {
      headers: { cookie: 'forge_ms=jwt' },
    }), { next: async () => new Response('DEAL NETWORK') });
    const lock = await network.text();
    assert.equal(lock.includes('DEAL NETWORK'), false);
    assert.match(lock, /Empire/);

    flags.empire = true;
    const open = await mod.default(new Request('https://preview.example/deal-network.html', {
      headers: { cookie: 'forge_ms=jwt' },
    }), { next: async () => new Response('DEAL NETWORK') });
    assert.equal(await open.text(), 'DEAL NETWORK');

    flags.empire = false;
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Active membership required', paymentIssue: false }), { status: 403 });
    const signup = await mod.default(new Request('https://preview.example/crm.html', {
      headers: { cookie: 'forge_ms=jwt' },
    }), { next: async () => new Response('CRM') });
    assert.equal(signup.status, 302);
    assert.equal(signup.headers.get('location'), 'https://preview.example/signup.html');

    let servedBilling = false;
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Active membership required', paymentIssue: true }), { status: 403 });
    const billing = await mod.default(new Request('https://preview.example/dashboard.html', {
      headers: { cookie: 'forge_ms=jwt' },
    }), { next: async () => { servedBilling = true; return new Response('DASHBOARD'); } });
    assert.equal(servedBilling, false);
    assert.equal(billing.status, 302);
    assert.equal(billing.headers.get('location'), 'https://preview.example/billing.html?payment=failed');

    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'expired', paymentIssue: true }), { status: 401 });
    const retry = await mod.default(new Request('https://preview.example/dashboard.html', {
      headers: { cookie: 'forge_ms=stale' },
    }), { next: async () => new Response('DASHBOARD') });
    assert.equal(retry.status, 200);
    assert.match(await retry.text(), /Checking your membership/);
    assert.equal(retry.headers.get('location'), null);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a non-live plan is a payment issue and an empty plan list is not', async () => {
  const failed = await enforceMembership({}, {
    verifyMember: async () => 'mem_card',
    getMember: async () => ({ planConnections: [pc(PLAN_IDS.FOUNDING_MEMBER, 'REQUIRES_PAYMENT')] }),
  });
  assert.equal(failed.response.statusCode, 403);
  const failedBody = JSON.parse(failed.response.body);
  assert.equal(failedBody.paymentIssue, true);
  assert.match(failedBody.error, /Active membership/);

  const pastDue = await enforceMembership({}, {
    verifyMember: async () => 'mem_due',
    getMember: async () => ({ planConnections: [pc(PLAN_IDS.FOUNDING_MEMBER, 'PAST_DUE')] }),
  });
  assert.equal(JSON.parse(pastDue.response.body).paymentIssue, true);

  const none = await enforceMembership({}, {
    verifyMember: async () => 'mem_new',
    getMember: async () => ({ planConnections: [] }),
  });
  assert.equal(JSON.parse(none.response.body).paymentIssue, false);

  const live = await enforceMembership({}, {
    verifyMember: async () => 'mem_ok',
    getMember: async () => ({ planConnections: [pc(PLAN_IDS.FOUNDING_MEMBER, 'TRIALING')] }),
  });
  assert.equal(live.access.active, true);
  assert.equal(live.response, undefined);
});

test('first visit with a failed payment is sent to billing, not the signup form', async () => {
  delete globalThis.__forgeTestMembership;
  const mod = await loadEdge('member-page.js');
  const bootstrap = await mod.default(new Request('https://preview.example/dashboard.html'), {
    next: async () => new Response('SECRET PAGE'),
  });
  const text = await bootstrap.text();
  assert.equal(bootstrap.status, 200);
  assert.equal(text.includes('SECRET PAGE'), false);
  assert.match(text, /if \(!member\)/);
  assert.match(text, /sendToCoachingPreview\(\)/);
  assert.match(text, /location\.replace\('\/group-coaching\.html'\)/);
  assert.match(text, /#group-coaching/);
  assert.match(text, /location\.replace\('\/login\.html'\)/);
  assert.match(text, /gate\.paymentIssue \? '\/billing\.html\?payment=failed' : '\/signup\.html'/);
  assert.match(text, /if \(!res\.ok\) \{ location\.replace\('\/login\.html'\)/);
  assert.equal(mod.config.path.some(p => String(p).includes('billing')), false);
});

test('billing page states the payment failure and can open the portal', () => {
  const billing = fs.readFileSync(path.join(__dirname, '../billing.html'), 'utf8');
  const message = 'Your payment did not go through. You may need to add an alternative payment method.';
  assert.ok(billing.includes(message));
  assert.match(billing, /\[hidden\] \{ display: none !important; \}/);
  assert.match(billing, /launchStripeCustomerPortal/);
  assert.match(billing, /get\('payment'\) === 'failed'/);
  const show = billing.indexOf("go.textContent = 'Add a payment method'");
  const auto = billing.indexOf('await openPortal(ms)');
  assert.ok(show !== -1 && auto !== -1 && show < auto);
  assert.match(billing.slice(show, auto), /return;/);
});

test('member pages send a non-live plan to billing and leave the live-plan rule alone', () => {
  const pages = [
    'dashboard.html', 'crm.html', 'deal-analyzer.html', 'deal-network.html',
    'capital-radar.html', 'market-oracle.html', 'education.html',
    'document-vault.html', 'aris-coach.html', 'profile.html',
    'property-search.html', 'real-estate-lab.html', 'marketing.html',
  ];
  const redirect = /planNeedsPayment \? 'billing\.html\?payment=failed' : 'signup\.html'/;
  for (const name of pages) {
    const html = fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
    assert.match(html, redirect, name);
    assert.match(html, /status === 'ACTIVE' \|\| .*status === 'TRIALING'/, name);
    assert.equal(html.includes("window.location.href = 'signup.html'"), false, name);
    assert.ok(html.includes('pln_founding-member-a1p70rff'), name);
  }
  const sales = fs.readFileSync(path.join(__dirname, '../founding-member.html'), 'utf8');
  assert.match(sales, /href="signup\.html"/);
  const login = fs.readFileSync(path.join(__dirname, '../login.html'), 'utf8');
  assert.match(login, /window\.location\.href = 'dashboard\.html'/);
});

test('coach and voice require a plan; the public sales widget does not', async () => {
  delete globalThis.__forgeTestMembership;
  const stream = await loadEdge('aris-stream.js');
  const voice = await loadEdge('aris-voice.js');
  const realFetch = globalThis.fetch;
  let anthropic = 0;
  globalThis.Netlify = { env: { get: (k) => (k === 'ANTHROPIC_API_KEY' || k === 'ELEVENLABS_API_KEY' ? 'k' : '') } };
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('anthropic')) {
      anthropic += 1;
      return new Response('data: {}\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (u.includes('elevenlabs') || u.includes('text-to-speech')) {
      return new Response('audio', { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
    }
    return new Response(JSON.stringify({ error: 'no' }), { status: 401 });
  };
  try {
    const denied = await stream.default(new Request('https://preview.example/api/aris-stream', {
      method: 'POST',
      body: JSON.stringify({ promptKey: 'coach', messages: [{ role: 'user', content: 'hi' }] }),
    }), {});
    assert.equal(denied.status, 401);
    assert.equal(anthropic, 0);

    const sales = await stream.default(new Request('https://preview.example/api/aris-stream', {
      method: 'POST',
      body: JSON.stringify({ promptKey: 'sales', messages: [{ role: 'user', content: 'hi' }] }),
    }), {});
    assert.equal(sales.status, 200);
    assert.equal(anthropic, 1);

    const noVoice = await voice.default(new Request('https://preview.example/api/aris-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello from ARIS.' }),
    }), {});
    assert.equal(noVoice.status, 401);

    globalThis.__forgeTestMembership = async () => ({ ok: true, status: 200, memberId: 'mem_1', active: true, empire: true });
    const yesVoice = await voice.default(new Request('https://preview.example/api/aris-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
      body: JSON.stringify({ text: 'Hello from ARIS.' }),
    }), {});
    assert.equal(yesVoice.status, 200);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.__forgeTestMembership;
  }
});
