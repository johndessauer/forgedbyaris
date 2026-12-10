// assets/js/property-search-state.js
//
// Property Search session memory. The page saves here whenever the search
// changes and reads it back on the next visit in this tab, including the
// browser Back button and the sidebar link. Nothing in this file calls
// PropertyRadar or FORGE Cast. Restoring results re-renders the saved rows.
// Restoring an open comp uses the report already stored on the snapshot.
//
// No DOM. Node tests require() this file. The page loads it as a plain script.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ForgePropertySearchState = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = 1;
  var PREFIX = 'forge-ps-state:';
  var MAX_JSON = 4500000;
  var COMP_TABS = { comps: true, rent: true, market: true, property: true };

  function memberKey(email) {
    var id = String(email || '').trim().toLowerCase();
    if (!id || id.length > 200) id = 'member';
    return PREFIX + id;
  }

  function clip(value, max) {
    return String(value == null ? '' : value).slice(0, max);
  }

  function idList(value, max) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = {};
    for (var i = 0; i < value.length && out.length < max; i++) {
      var id = clip(value[i], 200).trim();
      if (!id || seen[id]) continue;
      seen[id] = true;
      out.push(id);
    }
    return out;
  }

  function plainBag(value, maxKeys) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    var out = {};
    var keys = Object.keys(value).slice(0, maxKeys || 24);
    for (var i = 0; i < keys.length; i++) {
      var v = value[keys[i]];
      var t = typeof v;
      if (v === null || t === 'string' || t === 'number' || t === 'boolean') {
        out[keys[i]] = t === 'string' ? clip(v, 200) : v;
      }
    }
    return out;
  }

  function cloneJson(value) {
    if (value === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(value)); }
    catch (err) { return undefined; }
  }

  function finite(value) {
    var n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function okSection(value) {
    var copy = cloneJson(value);
    if (!copy || copy.status !== 'ok') return null;
    return copy;
  }

  function sanitizeComp(comp) {
    if (!comp || typeof comp !== 'object' || Array.isArray(comp)) return null;
    var resp = cloneJson(comp.resp);
    var tab = COMP_TABS[comp.tab] ? comp.tab : 'comps';
    var out = {
      address: clip(comp.address, 300),
      overrides: plainBag(comp.overrides, 16),
      reportId: comp.reportId ? clip(comp.reportId, 80) : (resp && resp.reportId ? clip(resp.reportId, 80) : null),
      tab: tab,
      resp: resp && typeof resp === 'object' && !Array.isArray(resp) ? resp : null,
      filters: cloneJson(comp.filters) || null,
      ladder: Array.isArray(comp.ladder) ? comp.ladder.filter(function (id) { return typeof id === 'string'; }).slice(0, 20) : [],
      manual: plainBag(comp.manual, 600),
      adjustments: cloneJson(comp.adjustments) || null,
      sort: plainBag(comp.sort, 4),
      showExcluded: !!comp.showExcluded,
      equity: finite(comp.equity),
      pulled: cloneJson(comp.pulled) || null,
      rent: okSection(comp.rent),
      market: okSection(comp.market),
      rentals: okSection(comp.rentals),
      bestUse: okSection(comp.bestUse),
    };
    if (!out.resp) return {
      address: out.address,
      overrides: out.overrides,
      reportId: out.reportId,
      tab: out.tab,
      resp: null,
    };
    return out;
  }

  function sanitize(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    if (input.v !== VERSION) return null;
    var results = [];
    var rawResults = Array.isArray(input.results) ? input.results : [];
    for (var i = 0; i < rawResults.length && results.length < 400; i++) {
      var row = cloneJson(rawResults[i]);
      if (row && typeof row === 'object' && !Array.isArray(row) && row.id != null) results.push(row);
    }
    var paging = input.paging && typeof input.paging === 'object' ? input.paging : {};
    var map = input.map && typeof input.map === 'object' ? input.map : null;
    var lat = map ? finite(map.lat) : null;
    var lng = map ? finite(map.lng) : null;
    var zoom = map ? finite(map.zoom) : null;
    var scrollTop = finite(input.scrollTop);
    return {
      v: VERSION,
      savedAt: finite(input.savedAt) || Date.now(),
      location: clip(input.location, 200),
      plays: idList(input.plays, 40),
      propertyTypes: idList(input.propertyTypes, 20),
      propertyMode: input.propertyMode === 'exclude' ? 'exclude' : 'include',
      match: input.match === 'any' ? 'any' : 'all',
      equityMin: clip(input.equityMin, 12),
      equityMax: clip(input.equityMax, 12),
      hadSearch: !!input.hadSearch,
      results: results,
      paging: {
        start: Math.max(0, finite(paging.start) || 0),
        total: Math.max(0, finite(paging.total) || 0),
        ids: idList(paging.ids, 400),
        exhausted: !!paging.exhausted,
        generation: Math.max(0, finite(paging.generation) || 0),
      },
      selectedLeadIds: idList(input.selectedLeadIds, 400),
      map: lat === null || lng === null ? null : { lat: lat, lng: lng, zoom: zoom === null ? 12 : zoom },
      scrollTop: scrollTop === null || scrollTop < 0 ? 0 : Math.min(scrollTop, 10000000),
      demo: !!input.demo,
      compForm: plainBag(input.compForm, 12),
      comp: sanitizeComp(input.comp),
      // Restoring never buys another PropertyRadar page or FORGE Cast lookup.
      rerunSearch: false,
      rerunComp: false,
    };
  }

  // Saved location wins over the member's default market and over any sample
  // text that used to be prefilled. A deep link wins over the saved session.
  // Default market applies only when nothing was restored and the box is empty.
  function resolveLocation(options) {
    var o = options || {};
    var input = clip(o.inputValue, 200).replace(/\s+/g, ' ').trim();
    var market = clip(o.defaultMarket, 200).replace(/\s+/g, ' ').trim();
    if (o.linkWins) {
      if (o.urlHasLocation) {
        return { location: clip(o.urlLocation, 200), source: 'link', applyDefault: false };
      }
      if (!input && market) return { location: market, source: 'default', applyDefault: true };
      return { location: input, source: input ? 'input' : 'empty', applyDefault: false };
    }
    if (o.saved && typeof o.saved === 'object') {
      var savedLoc = typeof o.saved.location === 'string' ? o.saved.location : '';
      // A real saved location, including one that already ran a search,
      // wins over the default market. A blank box with no search can still
      // take the default market the way a first visit does.
      if (String(savedLoc).trim() || o.saved.hadSearch) {
        return { location: savedLoc, source: 'saved', applyDefault: false };
      }
      if (market) return { location: market, source: 'default', applyDefault: true };
      return { location: '', source: 'saved', applyDefault: false };
    }
    if (!input && market) return { location: market, source: 'default', applyDefault: true };
    return { location: input, source: input ? 'input' : 'empty', applyDefault: false };
  }

  // The panel reopens only from the report already on the snapshot.
  // fetch is always false: a cache miss on a new comp call would spend a lookup.
  function compRestorePlan(comp) {
    var clean = sanitizeComp(comp);
    if (!clean || !clean.resp) {
      return { reopen: false, fetch: false, reason: 'no-cached-report' };
    }
    return {
      reopen: true,
      fetch: false,
      address: clean.address,
      overrides: clean.overrides,
      reportId: clean.reportId,
      tab: clean.tab,
    };
  }

  function shrink(clean) {
    var json = JSON.stringify(clean);
    if (json.length <= MAX_JSON) return json;
    if (clean.comp && clean.comp.resp) {
      clean.comp = {
        address: clean.comp.address,
        overrides: clean.comp.overrides,
        reportId: clean.comp.reportId,
        tab: clean.comp.tab,
        resp: null,
      };
      clean.rerunComp = false;
      json = JSON.stringify(clean);
    }
    if (json.length > MAX_JSON) {
      clean.results = [];
      clean.paging.ids = [];
      json = JSON.stringify(clean);
    }
    return json;
  }

  function save(storage, email, state) {
    if (!storage || typeof storage.setItem !== 'function') return false;
    var draft = Object.assign({}, state || {}, {
      v: VERSION,
      savedAt: Date.now(),
      rerunSearch: false,
      rerunComp: false,
    });
    var clean = sanitize(draft);
    if (!clean) return false;
    try {
      storage.setItem(memberKey(email), shrink(clean));
      return true;
    } catch (err) {
      return false;
    }
  }

  function load(storage, email) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    var raw;
    try { raw = storage.getItem(memberKey(email)); }
    catch (err) { return null; }
    if (!raw) return null;
    try { return sanitize(JSON.parse(raw)); }
    catch (err) { return null; }
  }

  function clear(storage, email) {
    if (!storage || typeof storage.removeItem !== 'function') return false;
    try {
      storage.removeItem(memberKey(email));
      return true;
    } catch (err) {
      return false;
    }
  }

  return {
    VERSION: VERSION,
    memberKey: memberKey,
    sanitize: sanitize,
    resolveLocation: resolveLocation,
    compRestorePlan: compRestorePlan,
    save: save,
    load: load,
    clear: clear,
  };
}));
