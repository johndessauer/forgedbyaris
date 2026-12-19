// Watch matching (ANY), dedupe, plan caps, and the alert record reserve.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const shared = require('../assets/js/property-watch-shared');
const plans = require('../netlify/functions/_Lib/plans');
const criteria = require('../netlify/functions/_Lib/lead-criteria');
const cycle = require('../netlify/functions/_Lib/property-watch-run');
const radar = require('../netlify/functions/_Lib/property-watch-radar');
const api = require('../netlify/functions/property-watches');
const trigger = require('../netlify/functions/property-watch-run');
const background = require('../netlify/functions/property-watch-run-background');

const NOW = new Date('2026-12-13T15:00:00Z');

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

function sampleGroups() {
  return [
    { strategyId: 'prefore', results: [
      { id: 'a', address: '917 W Clarke St' },
      { id: 'b', address: '2841 N 35th St' },
    ] },
    { strategyId: 'listing', results: [
      { id: 'b', address: '2841 N 35th St' },
      { id: 'c', address: '4512 W Hampton Ave' },
    ] },
  ];
}

test('a watch matches any selected strategy and tags only the ones that fit', () => {
  const merged = shared.mergeByStrategy(sampleGroups());
  const matched = shared.matchAny(merged, ['prefore', 'listing']);
  const byId = {};
  matched.forEach(function (match) { byId[match.property.radarId] = match.strategies; });
  assert.deepEqual(byId.a, ['prefore']);
  assert.deepEqual(byId.b, ['prefore', 'listing']);
  assert.deepEqual(byId.c, ['listing']);
  assert.equal(matched.length, 3);

  const preforeOnly = shared.matchAny(merged, ['prefore']);
  assert.deepEqual(preforeOnly.map(function (match) { return match.property.radarId; }), ['a', 'b']);
  assert.equal(shared.matchAny(merged, ['highequity']).length, 0);
});

test('each watch strategy is its own search, because lead search ANDs criteria', () => {
  const queries = shared.queriesForWatch({
    market: 'Milwaukee, WI',
    strategies: ['prefore', 'listing'],
    filters: { propertyTypes: ['sfr'], propertyMode: 'include', equityMin: '20', equityMax: '' },
  }, criteria.compileSearch, NOW);
  assert.equal(queries.length, 2);
  assert.equal(queries[0].compiled.error, undefined);
  assert.equal(queries[0].compiled.match, 'all');
  assert.deepEqual(queries[0].compiled.playIds, ['prefore']);
  assert.deepEqual(queries[1].compiled.playIds, ['listing']);
  assert.equal(queries[0].compiled.criteria.some(function (item) { return item.name === 'inForeclosure'; }), true);
  assert.equal(queries[1].compiled.criteria.some(function (item) { return item.name === 'isListedForSale'; }), true);
});

test('dedupe drops properties that watch already showed', () => {
  const matched = shared.matchAny(shared.mergeByStrategy(sampleGroups()), ['prefore', 'listing']);
  const fresh = shared.dedupeNew(matched, ['a', 'b']);
  assert.deepEqual(fresh.map(function (match) { return match.property.radarId; }), ['c']);
  const again = shared.dedupeNew(fresh, ['c']);
  assert.deepEqual(again, []);
});

test('Foundation gets 2 watches, Empire including the manual plan gets 5', () => {
  const manual = [{ planId: plans.PLAN_IDS.FOUNDATION_EMPIRE_MANUAL, status: 'ACTIVE' }];
  const foundation = [{ planId: plans.PLAN_IDS.FOUNDATION, status: 'ACTIVE' }];
  const empire = [{ planId: plans.PLAN_IDS.EMPIRE, status: 'ACTIVE' }, { planId: plans.PLAN_IDS.FOUNDATION, status: 'ACTIVE' }];
  assert.equal(plans.hasEmpireAccess(manual), true);
  assert.equal(shared.watchCap(plans.hasEmpireAccess(manual), 0), 5);
  assert.equal(shared.watchCap(plans.hasEmpireAccess(foundation), 0), 2);
  assert.equal(shared.watchCap(plans.hasEmpireAccess(empire), 0), 5);
  assert.equal(shared.watchCap(false, 2), 4);

  const full = shared.capStatus(2, false, 0);
  assert.equal(full.atLimit, true);
  assert.equal(full.upgrade.available, false);
  assert.equal(full.upgrade.price, null);
  assert.match(full.upgrade.message, /coming soon/);
  assert.equal(full.upgrade.message.includes('9.97'), false);
  const onSale = shared.capStatus(2, false, 0, { extraSlotsEnabled: true });
  assert.equal(onSale.upgrade.price, 9.97);
  assert.match(onSale.upgrade.message, /\$9\.97/);
  assert.equal(shared.capStatus(2, true, 0).atLimit, false);
  assert.equal(shared.capStatus(5, true, 1).atLimit, false);
  assert.equal(shared.capStatus(6, true, 1).atLimit, true);
});

test('alerts keep 2,000 records and cannot spend the other 3,000', () => {
  assert.equal(shared.alertReserveFromEnv({}), 2000);
  assert.equal(shared.alertCap(5000, 2000), 2000);
  assert.equal(shared.searchMonthlyCap(5000, 2000), 3000);
  assert.equal(shared.alertCap(5000, 2000) + shared.searchMonthlyCap(5000, 2000), 5000);

  const searchCounter = { records: 400 };
  const crossed = shared.takeRecords({ used: 1500, alerted80: false }, 100, 2000);
  assert.equal(crossed.take, 100);
  assert.equal(crossed.used, 1600);
  assert.equal(crossed.shouldAlert, true);
  assert.equal(searchCounter.records, 400);

  const blocked = shared.takeRecords({ used: 2000, alerted80: true }, 25, 2000);
  assert.equal(blocked.take, 0);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.shouldAlert, false);

  const ps = loadPropertySearch();
  assert.deepEqual(ps.searchCaps({}), { daily: 100, monthly: 3000 });
  assert.equal(ps.searchCaps({ PROPERTY_SEARCH_MEMBER_DAILY_CAP: '250' }).daily, 250);
  assert.equal(ps.searchCaps({
    PROPERTY_SEARCH_MONTHLY_CAP: '5000',
    PROPERTY_WATCH_ALERT_RESERVE: '2000',
    PROPERTY_SEARCH_MEMBER_DAILY_CAP: '250',
  }).monthly, 3000);
});

test('instant mail is rate-limited and a member cannot get more than five alert emails a day', () => {
  const limited = shared.emailDecision({
    frequency: 'instant',
    emailOptIn: true,
    unsentCount: 4,
    lastEmailAt: '2026-12-13T12:00:00Z',
    now: new Date('2026-12-13T14:00:00Z'),
    memberEmailsToday: 1,
    watchEmailsToday: 1,
  });
  assert.equal(limited.send, false);
  assert.equal(limited.reason, 'rate-limit');

  const due = shared.emailDecision({
    frequency: 'instant',
    emailOptIn: true,
    unsentCount: 20,
    lastEmailAt: '2026-12-13T08:00:00Z',
    now: NOW,
    memberEmailsToday: 0,
    watchEmailsToday: 0,
  });
  assert.equal(due.send, true);
  assert.equal(due.take, 8);

  const capped = shared.emailDecision({
    frequency: 'daily',
    emailOptIn: true,
    unsentCount: 2,
    lastEmailAt: null,
    now: NOW,
    memberEmailsToday: 5,
    watchEmailsToday: 0,
  });
  assert.equal(capped.reason, 'member-daily-cap');
  assert.equal(shared.emailDecision({
    frequency: 'weekly',
    emailOptIn: false,
    unsentCount: 3,
    now: NOW,
  }).reason, 'opt-out');
});

test('the note names the goal and each match, and the email lists the same properties as the page', () => {
  const demo = shared.demoPayload();
  const note = shared.buildNote({
    market: 'Milwaukee, WI',
    tone: 'friendly',
    matches: demo.matches,
    facts: { goals: ['buy a rental with equity'] },
    activity: { savedInMarket: 2 },
  });
  assert.equal(note.kind, 'property_watch_digest');
  assert.match(note.text, /buy a rental with equity/);
  assert.match(note.text, /Pre-Foreclosures/);
  assert.match(note.text, /Active Listing/);
  assert.equal(note.propertyNotes.length, 3);
  assert.deepEqual(note.context.goals, ['buy a rental with equity']);

  const html = shared.renderEmailHtml({
    matches: demo.matches,
    note: { text: demo.note.text },
    market: 'Milwaukee, WI',
    frequency: 'daily',
    tone: 'friendly',
    origin: 'https://forgedbyaris.com',
    unsubscribeUrl: 'https://forgedbyaris.com/api/property-watches?action=pause&token=abc',
  });
  demo.matches.forEach(function (card) {
    assert.match(html, new RegExp(card.address.replace(/[.]/g, '\\.')));
    assert.match(html, new RegExp(shared.money(card.price).replace(/\$/g, '\\$')));
  });
  assert.match(html, /Pause this saved search/);
  assert.match(html, /Saved Searches in Property Search/);
  assert.equal(html.includes('My Watches'), false);
  assert.match(html, /Analyze in ARIS/);
  assert.match(html, /I found 3 new matches in Milwaukee/);
});

test('the public demo payload and the preview page stay on the example matches', async () => {
  const handler = api.createHandler({ env: {} });
  const res = await handler({
    httpMethod: 'GET',
    headers: { host: 'preview.example', 'x-forwarded-proto': 'https' },
    queryStringParameters: { action: 'demo' },
  });
  const body = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(body.matches.map(function (card) { return card.address; }), [
    '917 W Clarke St',
    '2841 N 35th St',
    '4512 W Hampton Ave',
  ]);
  assert.match(body.emailHtml, /917 W Clarke St/);
  assert.match(body.emailHtml, /2841 N 35th St/);
  assert.match(body.emailHtml, /4512 W Hampton Ave/);
  assert.equal(body.offer.emailsEnabled, false);
  assert.equal(body.offer.extraSlotsEnabled, false);
  assert.match(body.offer.popoverIntro, /coming soon/);
  assert.equal(body.upgrade.price, null);

  const live = await api.createHandler({
    env: { PROPERTY_WATCH_EMAILS: '1', PROPERTY_WATCH_EXTRA_SLOTS_ENABLED: '1' },
  })({
    httpMethod: 'GET',
    headers: { host: 'preview.example', 'x-forwarded-proto': 'https' },
    queryStringParameters: { action: 'demo' },
  });
  const liveBody = JSON.parse(live.body);
  assert.match(liveBody.offer.popoverIntro, /ARIS will email you when new properties match this market/);
  assert.match(liveBody.offer.popoverIntro, /Grok Bot/);
  assert.equal(liveBody.offer.emailCheckbox, 'Email me when new matches come in');
  assert.equal(liveBody.upgrade.price, 9.97);
  assert.match(liveBody.offer.extraLine, /\$9\.97\/mo/);

  const page = fs.readFileSync(path.join(__dirname, '../property-watch-preview.html'), 'utf8');
  assert.match(page, /Mockup — example data/);
  assert.match(page, /Email alerts are coming soon/);
  assert.equal(page.includes('$9.97'), false);
  assert.equal(page.includes('will email you'), false);
  assert.match(page, /property-watch-shared\.js/);
  assert.match(page, /noindex/);
  assert.match(page, /Saved Searches/);
  assert.match(page, /Save Search/);
  assert.equal(page.includes('My Watches'), false);
  const search = fs.readFileSync(path.join(__dirname, '../property-search.html'), 'utf8');
  assert.match(search, /id="ps-watch-btn"/);
  assert.match(search, /Save Search/);
  assert.match(search, /Saved Searches/);
  assert.equal(search.includes('My Watches'), false);
  assert.match(search, /property-watches-ui\.js/);
});

test('a pause link is signed and a bad signature does not pause', () => {
  const env = { PROPERTY_WATCH_TOKEN_SECRET: 'watch-secret' };
  const token = api.pauseToken(env, 'watch_1', 'mem_1');
  assert.deepEqual(api.readPauseToken(env, token), { watchId: 'watch_1', memberId: 'mem_1' });
  assert.equal(api.readPauseToken(env, token + 'x'), null);
  assert.equal(api.readPauseToken({ PROPERTY_WATCH_TOKEN_SECRET: '' }, token), null);
});

function chain(result) {
  const query = {
    select: function () { return query; },
    eq: function () { return query; },
    order: function () { return query; },
    limit: function () { return query; },
    insert: function () { return query; },
    update: function () { return query; },
    delete: function () { return query; },
    maybeSingle: async function () { return result; },
    single: async function () { return result; },
    then: function (resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
  };
  return query;
}

test('a Foundation member at two watches gets the add-on prompt and no new watch', async () => {
  let inserted = 0;
  const watches = [0, 1].map(function (n) {
    return {
      id: 'w' + n,
      memberstack_id: 'mem_1',
      market: 'City ' + n,
      strategies: ['prefore'],
      frequency: 'daily',
      tone: 'friendly',
      email_opt_in: false,
      status: 'active',
      filters: {},
    };
  });
  const supabase = {
    from: function (table) {
      if (table === 'property_watches') {
        return chain({
          data: watches,
          error: null,
          insert: function () { inserted += 1; },
        });
      }
      if (table === 'property_watch_matches') return chain({ data: [], error: null });
      return chain({ data: null, error: null });
    },
  };
  const realInsert = supabase.from;
  const handler = api.createHandler({
    env: {},
    supabase: {
      from: function (table) {
        const query = realInsert(table);
        const original = query.insert;
        query.insert = function () {
          inserted += 1;
          return original ? original() : query;
        };
        return query;
      },
    },
    enforceMembership: async function () {
      return { access: { memberId: 'mem_1', active: true, empire: false } };
    },
  });
  const res = await handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer t' },
    body: JSON.stringify({
      action: 'create',
      market: 'Milwaukee, WI',
      strategies: ['prefore', 'listing'],
      frequency: 'daily',
      tone: 'friendly',
      emailOptIn: true,
    }),
  });
  const body = JSON.parse(res.body);
  assert.equal(res.statusCode, 403);
  assert.equal(body.upgrade.price, null);
  assert.equal(body.upgrade.available, false);
  assert.match(body.upgrade.message, /coming soon/);
  assert.equal(body.upgrade.message.includes('9.97'), false);
  assert.equal(body.offer.extraSlotsEnabled, false);
  assert.equal(inserted, 0);

  const priced = await api.createHandler({
    env: { PROPERTY_WATCH_EXTRA_SLOTS_ENABLED: '1' },
    supabase: supabase,
    enforceMembership: async function () {
      return { access: { memberId: 'mem_1', active: true, empire: false } };
    },
  })({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer t' },
    body: JSON.stringify({
      action: 'create',
      market: 'Milwaukee, WI',
      strategies: ['prefore'],
      frequency: 'daily',
      tone: 'friendly',
      emailOptIn: false,
    }),
  });
  const pricedBody = JSON.parse(priced.body);
  assert.equal(priced.statusCode, 403);
  assert.equal(pricedBody.upgrade.price, 9.97);
  assert.match(pricedBody.offer.extraLine, /\$9\.97\/mo/);
});

test('email and add-on copy follow the flags, and stay quiet when they are off', () => {
  const off = shared.offerCopy(shared.flagsFromEnv({}));
  assert.equal(off.emailsEnabled, false);
  assert.equal(off.extraSlotsEnabled, false);
  assert.match(off.popoverIntro, /New matches show in Saved Searches/);
  assert.match(off.popoverIntro, /coming soon/);
  assert.match(off.popoverIntro, /Grok Bot/);
  assert.match(off.panelIntro, /built-in property alerts/);
  assert.match(off.panelIntro, /Grok Bot/);
  assert.equal(off.popoverIntro.includes('will email you'), false);
  assert.match(off.emailCheckbox, /once email alerts launch/);
  assert.match(off.extraLine, /coming soon/);
  assert.equal(off.extraLine.includes('9.97'), false);
  assert.equal(off.extraNote.includes('9.97'), false);

  const on = shared.offerCopy(shared.flagsFromEnv({
    PROPERTY_WATCH_EMAILS: '1',
    PROPERTY_WATCH_EXTRA_SLOTS_ENABLED: '1',
  }));
  assert.equal(on.emailsEnabled, true);
  assert.equal(on.extraSlotsEnabled, true);
  assert.match(on.popoverIntro, /ARIS will email you when new properties match this market/);
  assert.match(on.popoverIntro, /Grok Bot/);
  assert.equal(on.emailCheckbox, 'Email me when new matches come in');
  assert.match(on.extraLine, /\$9\.97\/mo/);

  const partial = shared.flagsFromEnv({ PROPERTY_WATCH_EMAILS: '1' });
  assert.equal(partial.emailsEnabled, true);
  assert.equal(partial.extraSlotsEnabled, false);
  assert.equal(shared.offerCopy(partial).extraLine.includes('9.97'), false);
});

function memoryCache() {
  const data = new Map();
  return {
    async get(key) { return data.has(key) ? data.get(key) : null; },
    async set(key, value) { data.set(key, value); },
  };
}

function watch(overrides) {
  return Object.assign({
    id: 'w1',
    market: 'Milwaukee, WI',
    strategies: ['prefore'],
    frequency: 'instant',
    tone: 'direct',
    emailOptIn: true,
    status: 'active',
    lastRunAt: null,
    lastEmailAt: null,
    filters: {},
    memberstackId: 'mem_1',
  }, overrides || {});
}

function rows(ids) {
  return {
    results: ids.map(function (id) {
      return { id: id, radarId: id, address: id + ' Main St', city: 'Milwaukee', state: 'WI', price: 100000, equity: 40 };
    }),
  };
}

test('the watcher stays off, dedupes, shares a cached page, and holds email until the flag is on', async () => {
  let fetches = 0;
  const deps = {
    env: { PROPERTY_WATCH_RUN: '0' },
    now: NOW,
    listWatches: async function () { throw new Error('should not list'); },
    fetchProperties: async function () { fetches += 1; return rows(['a']); },
  };
  const off = await cycle.runCycle(deps);
  assert.equal(off.skipped, true);
  assert.equal(fetches, 0);

  const cache = memoryCache();
  const seen = { w1: [], w2: [] };
  const saved = [];
  const emails = [];
  const alerts = [];
  let budget = { used: 0, alerted80: false };
  const watches = [watch({ id: 'w1' }), watch({ id: 'w2', memberstackId: 'mem_2' })];
  async function run(env) {
    return cycle.runCycle({
      env: env,
      now: NOW,
      cacheGet: cache.get,
      cacheSet: cache.set,
      listWatches: async function () { return watches; },
      seenIds: async function (id) { return seen[id].slice(); },
      fetchProperties: async function () {
        fetches += 1;
        return rows(['a', 'b']);
      },
      emailState: async function () {
        return { unsent: [], memberEmailsToday: 0, watchEmailsToday: 0, lastEmailAt: null, facts: { goals: ['house hack'] }, activity: { savedInMarket: 1 }, email: 'student@example.com' };
      },
      saveMatches: async function (item, matches) {
        matches.forEach(function (card) {
          saved.push(item.id + ':' + card.radarId);
          seen[item.id].push(card.radarId);
        });
      },
      saveDigest: async function () {},
      markEmailed: async function () {},
      markRun: async function (id, when) {
        watches.forEach(function (item) { if (item.id === id) item.lastRunAt = when.toISOString(); });
      },
      readBudget: async function () { return { used: budget.used, alerted80: budget.alerted80 }; },
      writeBudget: async function (month, next) { budget = { used: next.used, alerted80: next.alerted80 }; },
      sendBudgetAlert: async function () { alerts.push('80'); },
      sendEmail: async function (digest) { emails.push(digest.matches.map(function (card) { return card.radarId; })); return { ok: true }; },
    });
  }

  fetches = 0;
  const first = await run({ PROPERTY_WATCH_RUN: '1', PROPERTY_WATCH_EMAILS: '0', PROPERTY_SEARCH_MONTHLY_CAP: '5000' });
  assert.equal(first.skipped, false);
  assert.equal(fetches, 1);
  assert.equal(first.matches, 4);
  assert.equal(first.held, 2);
  assert.equal(emails.length, 0);
  assert.deepEqual(saved.sort(), ['w1:a', 'w1:b', 'w2:a', 'w2:b']);

  watches.forEach(function (item) { item.lastRunAt = null; });
  const second = await run({ PROPERTY_WATCH_RUN: '1', PROPERTY_WATCH_EMAILS: '1', PROPERTY_SEARCH_MONTHLY_CAP: '5000' });
  assert.equal(fetches, 1);
  assert.equal(second.matches, 0);
  assert.equal(emails.length, 0);
});

test('crossing 80 percent of the alert reserve alerts once', async () => {
  const alerts = [];
  let budget = { used: 0, alerted80: false };
  const item = watch({ frequency: 'daily' });
  async function run() {
    return cycle.runCycle({
      env: {
        PROPERTY_WATCH_RUN: '1',
        PROPERTY_WATCH_EMAILS: '0',
        PROPERTY_SEARCH_MONTHLY_CAP: '10',
        PROPERTY_WATCH_ALERT_RESERVE: '10',
        PROPERTY_WATCH_PAGE_SIZE: '10',
      },
      now: NOW,
      cacheGet: async function () { return null; },
      cacheSet: async function () {},
      listWatches: async function () { return [item]; },
      seenIds: async function () { return []; },
      fetchProperties: async function () { return rows(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']); },
      emailState: async function () { return { unsent: [], email: '', facts: {}, activity: {} }; },
      saveMatches: async function () {},
      saveDigest: async function () {},
      markEmailed: async function () {},
      markRun: async function (id, when) { item.lastRunAt = when.toISOString(); },
      readBudget: async function () { return { used: budget.used, alerted80: budget.alerted80 }; },
      writeBudget: async function (month, next) { budget = { used: next.used, alerted80: !!next.alerted80 }; },
      sendBudgetAlert: async function () { alerts.push(budget.used); },
      sendEmail: async function () { return { ok: false }; },
    });
  }
  const first = await run();
  assert.equal(first.alert80, true);
  assert.equal(first.purchased, 8);
  assert.equal(alerts.length, 1);
  assert.equal(budget.alerted80, true);
  item.lastRunAt = null;
  const second = await run();
  assert.equal(second.alert80, false);
  assert.equal(alerts.length, 1);
  assert.equal(budget.used, 10);
});

test('the scheduled trigger does nothing until the run flag and token are set', async () => {
  const quiet = await trigger.createHandler({ env: {} })({
    httpMethod: 'POST',
    body: JSON.stringify({ next_run: '2026-12-13T15:15:00Z' }),
  });
  assert.equal(JSON.parse(quiet.body).reason, 'off');

  let url = '';
  const started = await trigger.createHandler({
    env: { PROPERTY_WATCH_RUN: '1', PROPERTY_WATCH_RUN_TOKEN: 'tok', URL: 'https://forgedbyaris.com' },
    clock: function () { return 1_700_000_000_000; },
    fetch: async function (target) { url = String(target); return { status: 202 }; },
  })({
    httpMethod: 'POST',
    body: JSON.stringify({ next_run: '2026-12-13T15:15:00Z' }),
  });
  assert.equal(JSON.parse(started.body).triggered, true);
  assert.match(url, /property-watch-run-background/);

  const blocked = await background.createHandler({
    env: { PROPERTY_WATCH_RUN: '1' },
  })({ httpMethod: 'POST', headers: {}, body: '{}' });
  assert.equal(blocked.statusCode, 401);

  const noKey = await background.createHandler({
    skipAuth: true,
    env: { PROPERTY_WATCH_RUN: '1' },
  })({ httpMethod: 'POST', body: '{}' });
  assert.equal(JSON.parse(noKey.body).reason, 'no PropertyRadar key');
});

test('a purchased record keeps the public fields and drops nothing the card needs', () => {
  const card = radar.mapRecord({
    RadarID: 'r1',
    Address: '917 W Clarke St',
    City: 'Milwaukee',
    State: 'WI',
    ZipFive: '53206',
    Owner: 'L. Bennett',
    ListingPrice: 89500,
    AvailableEquity: 41000,
    Beds: 4,
    Baths: 2,
    SqFt: 1462,
    YearBuilt: 1914,
  });
  assert.equal(card.radarId, 'r1');
  assert.equal(card.price, 89500);
  assert.equal(card.equity, 41);
  assert.equal(JSON.stringify(card).toLowerCase().includes('propertyradar'), false);
});

test('My Watches is gone from top-level nav and CRM tabs, and Saved Searches lives in Property Search', () => {
  const root = path.join(__dirname, '..');
  const pages = fs.readdirSync(root).filter(function (name) { return name.endsWith('.html'); });
  pages.forEach(function (name) {
    const html = fs.readFileSync(path.join(root, name), 'utf8');
    assert.equal(html.includes('My Watches'), false, name);
    const nav = html.match(/class="nav-item"[\s\S]{0,180}/g) || [];
    nav.forEach(function (item) {
      assert.equal(/Watches|Saved Searches/.test(item), false, name + ' nav');
    });
  });

  const crm = fs.readFileSync(path.join(root, 'crm.html'), 'utf8');
  const tabs = crm.slice(crm.indexOf('class="tabs-row"'), crm.indexOf('class="tabs-row"') + 1200);
  assert.equal(tabs.includes('My Watches'), false);
  assert.equal(tabs.includes('Saved Searches'), false);
  assert.equal(tabs.includes('Watches'), false);
  assert.match(crm, /data-tab="pipeline"/);
  assert.match(crm, /data-tab="setup"/);

  const search = fs.readFileSync(path.join(root, 'property-search.html'), 'utf8');
  assert.match(search, /id="ps-tab-watches">Saved Searches/);
  assert.match(search, /id="ps-watch-btn"[^>]*>Save Search</);
  assert.match(search, /id="ps-watches-panel"/);
  const ui = fs.readFileSync(path.join(root, 'assets/js/property-watches-ui.js'), 'utf8');
  assert.match(ui, /SAVED SEARCHES/);
  assert.match(ui, /saved-searches/);
  assert.match(ui, /name === 'watches'/);
  assert.equal(ui.includes('My Watches'), false);
  assert.equal(ui.includes('MY WATCHES'), false);
  const css = fs.readFileSync(path.join(root, 'assets/css/property-watches.css'), 'utf8');
  assert.match(css, /\.ps-content\[hidden\]/);
  assert.match(css, /#ps-watches-panel\[hidden\]/);
});

test('old /watches links redirect to Property Search Saved Searches', () => {
  const toml = fs.readFileSync(path.join(__dirname, '../netlify.toml'), 'utf8');
  ['/watches', '/watches/', '/watches.html'].forEach(function (from) {
    const block = toml.split('[[redirects]]').find(function (chunk) {
      return chunk.includes('from = "' + from + '"');
    });
    assert.ok(block, from);
    assert.match(block, /to = "\/property-search\.html#saved-searches"/);
    assert.match(block, /status = 302/);
  });
  assert.match(toml, /from = "\/api\/property-watches"/);
});

test('a pause link tells the member to resume from Saved Searches', async () => {
  const handler = api.createHandler({
    env: { PROPERTY_WATCH_TOKEN_SECRET: 'watch-secret' },
    supabase: { from: function () { throw new Error('pause should not write on a bad token'); } },
  });
  const res = await handler({
    httpMethod: 'GET',
    headers: { host: 'preview.example', 'x-forwarded-proto': 'https' },
    queryStringParameters: { action: 'pause', token: 'bad' },
  });
  assert.equal(res.statusCode, 400);
  assert.match(res.body, /Saved Searches/);
  assert.equal(res.body.includes('My Watches'), false);
  assert.match(res.body, /property-search\.html#saved-searches/);
});
