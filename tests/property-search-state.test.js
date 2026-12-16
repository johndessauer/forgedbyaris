// Property Search remembers the last search in this tab. Coming back from
// Deal Analyzer re-renders those results and the open comp report. It does
// not buy another PropertyRadar page or a FORGE Cast lookup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const State = require('../assets/js/property-search-state');

function memory() {
  const data = new Map();
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
    _data: data,
  };
}

function sample(extra) {
  return Object.assign({
    location: 'Gary, IN',
    plays: ['prefore', 'vacant'],
    propertyTypes: ['sfr'],
    propertyMode: 'exclude',
    match: 'any',
    equityMin: '20',
    equityMax: '80',
    hadSearch: true,
    results: [
      { id: 'R1', address: '10 Main St', lat: 41.6, lng: -87.3, playIds: ['prefore'], owner: 'A. Jones', equity: 40 },
      { id: 'R2', address: '12 Main St', lat: 41.61, lng: -87.31, playIds: ['vacant'], owner: 'B. Lee', equity: 12 },
    ],
    paging: { start: 25, total: 40, ids: ['R1', 'R2'], exhausted: false, generation: 3 },
    selectedLeadIds: ['R2'],
    map: { lat: 41.6, lng: -87.33, zoom: 13 },
    scrollTop: 480,
    demo: false,
    compForm: { street: '10 Main St', city: 'Gary', state: 'IN', zip: '46402' },
    comp: {
      address: '10 Main St, Gary, IN 46402',
      overrides: { beds: 3, baths: 2, sqft: 1400 },
      reportId: 'rep_1',
      tab: 'rent',
      resp: { reportId: 'rep_1', subject: { address: '10 Main St, Gary, IN 46402' }, comps: [], cached: { value: true } },
      rent: { status: 'ok', data: { rent: 1200 }, cached: true },
    },
  }, extra || {});
}

test('save and load round-trip the search, keyed by member email', () => {
  const store = memory();
  assert.equal(State.save(store, 'Rep@Forge.com', sample()), true);
  const back = State.load(store, 'rep@forge.com');
  assert.equal(back.location, 'Gary, IN');
  assert.deepEqual(back.plays, ['prefore', 'vacant']);
  assert.deepEqual(back.propertyTypes, ['sfr']);
  assert.equal(back.propertyMode, 'exclude');
  assert.equal(back.match, 'any');
  assert.equal(back.equityMin, '20');
  assert.equal(back.equityMax, '80');
  assert.equal(back.hadSearch, true);
  assert.equal(back.results.length, 2);
  assert.equal(back.results[0].address, '10 Main St');
  assert.deepEqual(back.paging, { start: 25, total: 40, ids: ['R1', 'R2'], exhausted: false, generation: 3 });
  assert.deepEqual(back.selectedLeadIds, ['R2']);
  assert.deepEqual(back.map, { lat: 41.6, lng: -87.33, zoom: 13 });
  assert.equal(back.scrollTop, 480);
  assert.equal(back.compForm.city, 'Gary');
  assert.equal(back.comp.reportId, 'rep_1');
  assert.equal(back.comp.tab, 'rent');
  assert.equal(back.comp.resp.subject.address, '10 Main St, Gary, IN 46402');
  assert.equal(back.comp.rent.data.rent, 1200);
  assert.equal(back.rerunSearch, false);
  assert.equal(back.rerunComp, false);

  assert.equal(State.load(store, 'other@forge.com'), null);
  State.save(store, 'other@forge.com', sample({ location: 'South Bend, IN' }));
  assert.equal(State.load(store, 'rep@forge.com').location, 'Gary, IN');
  assert.equal(State.load(store, 'other@forge.com').location, 'South Bend, IN');
});

test('a caller cannot mark a restore as a new paid search or comp lookup', () => {
  const store = memory();
  State.save(store, 'a@b.com', sample({ rerunSearch: true, rerunComp: true }));
  const back = State.load(store, 'a@b.com');
  assert.equal(back.rerunSearch, false);
  assert.equal(back.rerunComp, false);
});

test('corrupt session data is ignored and clear removes only that member', () => {
  const store = memory();
  store.setItem(State.memberKey('a@b.com'), '{not json');
  assert.equal(State.load(store, 'a@b.com'), null);
  store.setItem(State.memberKey('a@b.com'), JSON.stringify({ v: 2, location: 'Gary, IN' }));
  assert.equal(State.load(store, 'a@b.com'), null);
  State.save(store, 'a@b.com', sample());
  State.save(store, 'b@b.com', sample({ location: 'Hammond, IN' }));
  assert.equal(State.clear(store, 'a@b.com'), true);
  assert.equal(State.load(store, 'a@b.com'), null);
  assert.equal(State.load(store, 'b@b.com').location, 'Hammond, IN');
});

test('restored location wins over the default market and over an empty box', () => {
  const saved = { location: 'Gary, IN', hadSearch: true };
  const restored = State.resolveLocation({
    saved: saved,
    defaultMarket: 'South Bend, IN',
    inputValue: 'Crown Point, IN 46307',
  });
  assert.equal(restored.source, 'saved');
  assert.equal(restored.location, 'Gary, IN');
  assert.equal(restored.applyDefault, false);

  const fresh = State.resolveLocation({
    saved: null,
    defaultMarket: 'South Bend, IN',
    inputValue: '',
  });
  assert.equal(fresh.source, 'default');
  assert.equal(fresh.location, 'South Bend, IN');
  assert.equal(fresh.applyDefault, true);

  const blankSession = State.resolveLocation({
    saved: { location: '', hadSearch: false },
    defaultMarket: 'South Bend, IN',
    inputValue: '',
  });
  assert.equal(blankSession.source, 'default');
  assert.equal(blankSession.applyDefault, true);

  const searchedBlank = State.resolveLocation({
    saved: { location: '  ', hadSearch: true },
    defaultMarket: 'South Bend, IN',
    inputValue: '',
  });
  assert.equal(searchedBlank.source, 'saved');
  assert.equal(searchedBlank.applyDefault, false);

  const linked = State.resolveLocation({
    linkWins: true,
    urlHasLocation: true,
    urlLocation: 'Reno, NV',
    saved: saved,
    defaultMarket: 'South Bend, IN',
    inputValue: '',
  });
  assert.equal(linked.source, 'link');
  assert.equal(linked.location, 'Reno, NV');
  assert.equal(linked.applyDefault, false);

  const untouched = State.resolveLocation({ saved: null, defaultMarket: '', inputValue: '' });
  assert.equal(untouched.source, 'empty');
  assert.equal(untouched.location, '');
});

test('reopening a comp uses the cached report and never asks for a new lookup', () => {
  const plan = State.compRestorePlan(sample().comp);
  assert.equal(plan.reopen, true);
  assert.equal(plan.fetch, false);
  assert.equal(plan.address, '10 Main St, Gary, IN 46402');
  assert.equal(plan.reportId, 'rep_1');
  assert.equal(plan.tab, 'rent');
  assert.deepEqual(plan.overrides, { beds: 3, baths: 2, sqft: 1400 });

  const missing = State.compRestorePlan({ address: '10 Main St', reportId: 'rep_1', tab: 'comps' });
  assert.equal(missing.reopen, false);
  assert.equal(missing.fetch, false);
  assert.equal(missing.reason, 'no-cached-report');
  assert.equal(State.compRestorePlan(null).fetch, false);
});

function sliceBetween(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  const end = src.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, 'missing ' + startMarker);
  assert.ok(end > start, 'missing ' + endMarker);
  return src.slice(start, end);
}

test('the page restores before the default market and does not rerun a saved search', () => {
  const html = fs.readFileSync(path.join(__dirname, '../property-search.html'), 'utf8');
  assert.match(html, /property-search-state\.js/);
  assert.match(html, /id="ps-location-input"[^>]*placeholder="Crown Point, IN 46307"/);
  assert.doesNotMatch(html, /value="Crown Point, IN 46307"/);
  assert.doesNotMatch(html, /id="ps-map-badge">Crown Point/);
  assert.match(html, /id="ps-new-search"[^>]*>New search</);
  assert.match(html, />Clear Search</);

  const loadAt = html.indexOf('ForgePropertySearchState.load');
  const marketAt = html.indexOf('ForgePreferences.defaultMarket');
  assert.ok(loadAt > 0 && marketAt > loadAt, 'saved search must load before the default market');
  assert.match(html, /event\.persisted/);
  assert.match(html, /pagehide/);

  const restore = sliceBetween(html, 'function applySavedSearch', '\nfunction initPropertySearch');
  assert.match(restore, /compRestorePlan/);
  assert.match(restore, /plan\.fetch === false/);
  assert.doesNotMatch(restore, /runPropertySearch/);
  assert.doesNotMatch(restore, /ForgeComps\.open\(/);

  const back = sliceBetween(html, "addEventListener('pageshow'", '});');
  assert.match(back, /event\.persisted/);
  assert.doesNotMatch(back, /runPropertySearch/);
  assert.doesNotMatch(back, /action:\s*'comp'/);
});

test('Deal Analyzer offers a way back when the handoff came from comps or property command', () => {
  const deal = fs.readFileSync(path.join(__dirname, '../deal-analyzer.html'), 'utf8');
  assert.match(deal, /id="da-back-search"/);
  assert.match(deal, /Back to Property Search/);
  assert.match(deal, /href="property-search\.html"/);
  assert.match(deal, /source === 'comps'/);
  assert.match(deal, /source === 'property-search'/);
  assert.match(deal, /source === 'property-command'/);
  const back = deal.indexOf('da-back-search');
  assert.match(deal.slice(back, back + 180), /hidden/);

  const command = fs.readFileSync(path.join(__dirname, '../assets/js/property-command.js'), 'utf8');
  const analyze = sliceBetween(command, 'function analyze', 'async function authPost');
  assert.ok(analyze.indexOf('__forgeSavePropertySearch') < analyze.indexOf("location.href = 'deal-analyzer.html'"));

  const panel = fs.readFileSync(path.join(__dirname, '../assets/js/comp-panel.js'), 'utf8');
  const send = sliceBetween(panel, 'function sendToAnalyzer', 'const normAddr');
  assert.ok(send.indexOf('__forgeSavePropertySearch') < send.indexOf("window.location.href = 'deal-analyzer.html'"));
  const reopen = sliceBetween(panel, 'function restore', 'window.ForgeComps');
  assert.match(reopen, /noFetch:\s*true/);
  assert.doesNotMatch(reopen, /\bapi\(/);
  assert.doesNotMatch(reopen, /action:\s*'comp'/);
  assert.match(panel, /function open\(address/);
  assert.match(sliceBetween(panel, 'async function open', 'function applyResponse'), /action:\s*'comp'/);
});
