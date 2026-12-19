// assets/js/property-watch-shared.js
//
// Rules for ARIS property watches. The page, the API, the scheduled job,
// and the tests all use this file so a match on the site is the same match
// in the email.
//
// Property Search ANDs lead types. A watch matches if a property fits ANY
// selected strategy. The lead search cannot OR different criteria, so the job
// asks once per strategy and the tags are the strategies that returned it.
//
// Node tests require() it. The page loads it as a plain script.

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ForgePropertyWatchShared = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FOUNDATION_CAP = 2;
  var EMPIRE_CAP = 5;
  var EXTRA_PRICE = 9.97;
  var DEFAULT_ALERT_RESERVE = 2000;
  var MEMBER_DAILY_EMAIL_CAP = 5;
  var DEFAULT_PAGE_SIZE = 10;
  var DEFAULT_MAX_PAGES = 2;

  var EMAIL_RULES = {
    instant: { gapHours: 4, maxPerEmail: 8, maxPerDay: 3 },
    daily: { gapHours: 20, maxPerEmail: 15, maxPerDay: 1 },
    weekly: { gapHours: 144, maxPerEmail: 25, maxPerDay: 1 },
  };

  var TONES = ['friendly', 'direct', 'analytical'];
  var FREQUENCIES = ['instant', 'daily', 'weekly'];

  function catalog() {
    if (typeof require === 'function') {
      try { return require('./lead-filters'); } catch (err) { /* browser */ }
    }
    if (typeof ForgeLeadFilters !== 'undefined') return ForgeLeadFilters;
    return null;
  }

  function labelFor(id) {
    var book = catalog();
    var types = book && book.LEAD_TYPES;
    if (types) {
      for (var i = 0; i < types.length; i++) {
        if (types[i].id === id) return types[i].label;
      }
    }
    return id;
  }

  function colorFor(id) {
    var book = catalog();
    var types = book && book.LEAD_TYPES;
    if (types) {
      for (var i = 0; i < types.length; i++) {
        if (types[i].id === id) return types[i].color || '#C89B3C';
      }
    }
    return '#C89B3C';
  }

  function knownStrategy(id) {
    var book = catalog();
    var types = book && book.LEAD_TYPES;
    if (!types) return !!id;
    for (var i = 0; i < types.length; i++) if (types[i].id === id) return true;
    return false;
  }

  function unique(list) {
    var seen = {};
    var out = [];
    (list || []).forEach(function (item) {
      var id = String(item || '').trim();
      if (!id || seen[id]) return;
      seen[id] = true;
      out.push(id);
    });
    return out;
  }

  function parseCap(value, fallback) {
    if (value == null || String(value).trim() === '') return fallback;
    var n = Number(value);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.floor(n);
  }

  function flagOn(value) {
    return String(value || '').trim() === '1';
  }

  // A property matches when it fits at least one selected strategy.
  // `strategyIds` on the property are the strategies whose separate
  // search returned it.
  function strategiesFit(property, selected) {
    var wanted = {};
    unique(selected).forEach(function (id) { wanted[id] = true; });
    var fit = [];
    unique(property && property.strategyIds).forEach(function (id) {
      if (wanted[id]) fit.push(id);
    });
    return fit;
  }

  function matchAny(properties, selected) {
    var out = [];
    (properties || []).forEach(function (property) {
      var fit = strategiesFit(property, selected);
      if (!fit.length) return;
      out.push({ property: property, strategies: fit });
    });
    return out;
  }

  // Union per-strategy result lists. The same RadarID can come back from
  // more than one strategy; it keeps every strategy that returned it.
  function mergeByStrategy(groups) {
    var map = {};
    var order = [];
    (groups || []).forEach(function (group) {
      var strategyId = group && group.strategyId;
      if (!strategyId) return;
      (group.results || []).forEach(function (row) {
        var id = String((row && (row.radarId || row.id)) || '').trim();
        if (!id) return;
        if (!map[id]) {
          var copy = {};
          Object.keys(row || {}).forEach(function (key) { copy[key] = row[key]; });
          copy.id = id;
          copy.radarId = id;
          copy.strategyIds = [];
          map[id] = copy;
          order.push(id);
        }
        if (map[id].strategyIds.indexOf(strategyId) === -1) map[id].strategyIds.push(strategyId);
      });
    });
    return order.map(function (id) { return map[id]; });
  }

  function dedupeNew(matches, seenIds) {
    var seen = {};
    (seenIds || []).forEach(function (id) { seen[String(id)] = true; });
    var out = [];
    (matches || []).forEach(function (match) {
      var property = match && match.property ? match.property : match;
      var id = String((property && (property.radarId || property.id)) || '');
      if (!id || seen[id]) return;
      seen[id] = true;
      out.push(match);
    });
    return out;
  }

  function watchCap(empire, extraSlots) {
    var base = empire ? EMPIRE_CAP : FOUNDATION_CAP;
    var extra = Math.max(0, Math.floor(Number(extraSlots) || 0));
    return base + extra;
  }

  // Member-facing copy. Email wording and the paid add-on stay hidden until
  // the matching env flag is 1. The API puts this object on list and demo
  // responses so the page does not read the flag itself.
  function offerCopy(flags) {
    var source = flags || {};
    var emails = !!source.emailsEnabled;
    var extras = !!source.extraSlotsEnabled;
    return {
      emailsEnabled: emails,
      extraSlotsEnabled: extras,
      popoverIntro: emails
        ? 'ARIS will email you when new properties match this market. A connected Grok Bot can monitor this same saved search.'
        : 'New matches show in Saved Searches. Email alerts are coming soon. A connected Grok Bot can monitor this same saved search.',
      emailCheckbox: emails
        ? 'Email me when new matches come in'
        : 'Email me new matches once email alerts launch',
      extraLine: extras
        ? 'Extra saved searches $9.97/mo each'
        : 'Extra saved searches are coming soon',
      extraNote: extras
        ? 'Extra saved searches are $9.97 a month each.'
        : 'Extra saved searches are coming soon.',
      panelIntro: 'FORGE checks these markets for new matches, so members without a bot still get built-in property alerts. If you connected a Grok Bot, it can monitor these same saved searches.',
    };
  }

  function flagsFromEnv(env) {
    var source = env || {};
    return {
      emailsEnabled: flagOn(source.PROPERTY_WATCH_EMAILS),
      extraSlotsEnabled: flagOn(source.PROPERTY_WATCH_EXTRA_SLOTS_ENABLED),
    };
  }

  function capStatus(count, empire, extraSlots, flags) {
    var cap = watchCap(empire, extraSlots);
    var used = Math.max(0, Math.floor(Number(count) || 0));
    var atLimit = used >= cap;
    var plan = empire ? 'empire' : 'foundation';
    var included = empire ? 'Empire includes 5 saved searches.' : 'Foundation includes 2 saved searches.';
    var offer = offerCopy(flags);
    return {
      cap: cap,
      used: used,
      remaining: Math.max(0, cap - used),
      atLimit: atLimit,
      plan: plan,
      extraSlots: Math.max(0, Math.floor(Number(extraSlots) || 0)),
      offer: offer,
      upgrade: atLimit ? {
        price: offer.extraSlotsEnabled ? EXTRA_PRICE : null,
        currency: 'usd',
        interval: 'month',
        available: false,
        message: included + ' ' + offer.extraNote,
      } : null,
    };
  }

  function alertReserveFromEnv(env) {
    return parseCap(env && env.PROPERTY_WATCH_ALERT_RESERVE, DEFAULT_ALERT_RESERVE);
  }

  // Alerts may use at most `reserve` records, and never more than the
  // site-wide monthly cap. Search keeps the rest.
  function alertCap(monthlyCap, reserve) {
    var cap = Math.max(0, Math.floor(Number(monthlyCap) || 0));
    var hold = Math.max(0, Math.floor(Number(reserve) || 0));
    return Math.min(hold, cap);
  }

  function searchMonthlyCap(monthlyCap, reserve) {
    var cap = Math.max(0, Math.floor(Number(monthlyCap) || 0));
    return cap - alertCap(cap, reserve);
  }

  function takeRecords(state, count, cap) {
    var used = Math.max(0, Math.floor(Number(state && state.used) || 0));
    var want = Math.max(0, Math.floor(Number(count) || 0));
    var limit = Math.max(0, Math.floor(Number(cap) || 0));
    var room = Math.max(0, limit - used);
    var take = Math.min(room, want);
    var next = used + take;
    var pct = limit > 0 ? next / limit : (want > 0 ? 1 : 0);
    var alerted = !!(state && state.alerted80);
    return {
      take: take,
      used: next,
      blocked: take < want,
      pct: pct,
      shouldAlert: !alerted && limit > 0 && pct >= 0.8,
    };
  }

  function hoursBetween(earlier, later) {
    if (!earlier || !later) return Infinity;
    var a = new Date(earlier).getTime();
    var b = new Date(later).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
    return (b - a) / 36e5;
  }

  function cacheTtlHours(frequency) {
    if (frequency === 'weekly') return 144;
    if (frequency === 'daily') return 20;
    return 3;
  }

  function searchDue(watch, now, ttlHours) {
    if (!watch || watch.status === 'paused') return false;
    if (!watch.lastRunAt) return true;
    return hoursBetween(watch.lastRunAt, now) >= Number(ttlHours);
  }

  function cacheFresh(fetchedAt, now, ttlHours) {
    if (!fetchedAt) return false;
    return hoursBetween(fetchedAt, now) < Number(ttlHours);
  }

  function emailDecision(input) {
    var source = input || {};
    var rules = EMAIL_RULES[source.frequency] || EMAIL_RULES.daily;
    var unsent = Math.max(0, Math.floor(Number(source.unsentCount) || 0));
    if (!source.emailOptIn) return { send: false, reason: 'opt-out', take: 0 };
    if (!unsent) return { send: false, reason: 'none', take: 0 };
    if ((Number(source.memberEmailsToday) || 0) >= MEMBER_DAILY_EMAIL_CAP) {
      return { send: false, reason: 'member-daily-cap', take: 0 };
    }
    if ((Number(source.watchEmailsToday) || 0) >= rules.maxPerDay) {
      return { send: false, reason: 'watch-daily-cap', take: 0 };
    }
    if (hoursBetween(source.lastEmailAt, source.now) < rules.gapHours) {
      return { send: false, reason: 'rate-limit', take: 0 };
    }
    return { send: true, reason: 'due', take: Math.min(unsent, rules.maxPerEmail) };
  }

  function queriesForWatch(watch, compileSearch, now) {
    var filters = watch && watch.filters || {};
    var types = filters.propertyTypes || [];
    return unique(watch && watch.strategies).map(function (id) {
      var compiled = compileSearch({
        location: watch.market,
        plays: id,
        ptypes: Array.isArray(types) ? types.join(',') : types,
        pmode: filters.propertyMode,
        match: 'all',
        emin: filters.equityMin,
        emax: filters.equityMax,
      }, now);
      return { strategyId: id, compiled: compiled };
    });
  }

  function money(n) {
    var v = Number(n);
    if (!Number.isFinite(v)) return '';
    return '$' + Math.round(v).toLocaleString('en-US');
  }

  function bedsLine(card) {
    var parts = [];
    if (card.beds != null && card.beds !== '') parts.push(card.beds + ' bd');
    if (card.baths != null && card.baths !== '') parts.push(card.baths + ' ba');
    if (card.sqft != null && card.sqft !== '') parts.push(Number(card.sqft).toLocaleString('en-US') + ' sqft');
    return parts.join(' · ');
  }

  function strategyTags(ids) {
    return unique(ids).map(function (id) {
      return { id: id, label: labelFor(id), color: colorFor(id) };
    });
  }

  function toCard(property, strategies) {
    var tags = strategyTags(strategies || property.strategyIds);
    return {
      radarId: String(property.radarId || property.id),
      address: property.address || '',
      city: property.city || '',
      state: property.state || '',
      zip: property.zip || '',
      owner: property.owner || '',
      price: property.price != null ? property.price : null,
      equity: property.equity != null ? property.equity : null,
      beds: property.beds != null ? property.beds : null,
      baths: property.baths != null ? property.baths : null,
      sqft: property.sqft != null ? property.sqft : null,
      yearBuilt: property.yearBuilt != null ? property.yearBuilt : null,
      strategies: tags,
      strategyIds: tags.map(function (tag) { return tag.id; }),
    };
  }

  function pickLead(cards) {
    var best = null;
    cards.forEach(function (card) {
      if (!best) { best = card; return; }
      var a = Number(card.equity);
      var b = Number(best.equity);
      if (Number.isFinite(a) && (!Number.isFinite(b) || a > b)) best = card;
    });
    return best;
  }

  function sentenceJoin(list) {
    if (!list.length) return '';
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + ' and ' + list[1];
    return list.slice(0, -1).join(', ') + ', and ' + list[list.length - 1];
  }

  function buildNote(input) {
    var source = input || {};
    var cards = source.matches || [];
    var tone = TONES.indexOf(source.tone) === -1 ? 'friendly' : source.tone;
    var market = source.market || 'your market';
    var facts = source.facts || {};
    var goals = Array.isArray(facts.goals) ? facts.goals.filter(Boolean) : [];
    var n = cards.length;
    var labels = [];
    var seenLabel = {};
    cards.forEach(function (card) {
      (card.strategies || []).forEach(function (tag) {
        var label = typeof tag === 'string' ? labelFor(tag) : tag.label;
        if (!label || seenLabel[label]) return;
        seenLabel[label] = true;
        labels.push(label);
      });
    });
    var lead = pickLead(cards);
    var open;
    if (tone === 'direct') {
      open = n + ' new ' + (n === 1 ? 'match' : 'matches') + ' in ' + market + '.';
    } else if (tone === 'analytical') {
      open = n + ' new ' + (n === 1 ? 'property meets' : 'properties meet') + ' this saved search in ' + market + '.';
    } else {
      open = 'I found ' + n + ' new ' + (n === 1 ? 'match' : 'matches') + ' in ' + market + '.';
    }
    if (labels.length) open += ' Strategies: ' + sentenceJoin(labels) + '.';
    var focus = '';
    if (lead) {
      var where = lead.address || 'One of them';
      var equity = Number(lead.equity);
      if (tone === 'analytical') {
        focus = where + (Number.isFinite(equity) ? ' shows an estimated equity of ' + money(equity * 1000) + '.' : ' is the strongest fit on the numbers I have.');
      } else if (tone === 'direct') {
        focus = 'Start with ' + where + (Number.isFinite(equity) ? '. Estimated equity ' + money(equity) + 'K.' : '.');
      } else {
        focus = where + ' is the one I would look at first' + (Number.isFinite(equity) ? ': estimated equity is ' + money(equity) + 'K' : '') + '.';
      }
    }
    var goal = '';
    if (goals.length) {
      goal = tone === 'direct'
        ? 'This lines up with your goal: ' + goals[0] + '.'
        : 'This fits the goal you set with me: ' + goals[0] + '.';
    }
    var activity = '';
    var saved = source.activity && Number(source.activity.savedInMarket);
    if (saved > 0) {
      activity = 'You have already saved ' + saved + ' ' + (saved === 1 ? 'lead' : 'leads') + ' in this market.';
    }
    var close = tone === 'analytical'
      ? 'Open a property and I will run the numbers with you.'
      : 'Want me to run the numbers?';
    var text = [open, focus, goal, activity, close].filter(Boolean).join(' ');
    return {
      kind: 'property_watch_digest',
      text: text,
      tone: tone,
      market: market,
      propertyNotes: cards.map(function (card) {
        var tag = (card.strategies && card.strategies[0] && (card.strategies[0].label || card.strategies[0])) || 'match';
        return {
          radarId: card.radarId,
          text: (card.address || 'This property') + ' fits ' + tag + (card.price ? ' at ' + money(card.price) : '') + '.',
        };
      }),
      context: {
        goals: goals.slice(),
        buyBox: Array.isArray(facts.buyBox) ? facts.buyBox.slice() : [],
        markets: Array.isArray(facts.markets) ? facts.markets.slice() : [],
        savedInMarket: saved > 0 ? saved : 0,
        strategies: labels.slice(),
      },
    };
  }

  function planWatch(watch, groups, seenIds, now, emailState) {
    var state = emailState || {};
    var merged = mergeByStrategy(groups);
    var matched = matchAny(merged, watch.strategies || []);
    var fresh = dedupeNew(matched, seenIds);
    var cards = fresh.map(function (match) {
      return toCard(match.property, match.strategies);
    });
    var prior = (state.unsent || []).map(function (card) { return card; });
    var pool = prior.concat(cards);
    var note = buildNote({
      market: watch.market,
      tone: watch.tone,
      matches: pool.length ? pool : cards,
      facts: state.facts || watch.facts || {},
      activity: state.activity || {},
    });
    var decision = emailDecision({
      frequency: watch.frequency,
      emailOptIn: !!watch.emailOptIn,
      unsentCount: pool.length,
      memberEmailsToday: state.memberEmailsToday || 0,
      watchEmailsToday: state.watchEmailsToday || 0,
      lastEmailAt: state.lastEmailAt || watch.lastEmailAt || null,
      now: now,
    });
    return {
      matches: cards,
      email: decision,
      emailMatches: decision.send ? pool.slice(0, decision.take) : [],
      note: note,
    };
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function analyzeUrl(origin, card) {
    var base = String(origin || 'https://forgedbyaris.com').replace(/\/$/, '');
    var ask = 'Run the numbers on ' + (card.address || 'this property');
    if (card.city) ask += ' in ' + card.city;
    var tag = card.strategies && card.strategies[0] && (card.strategies[0].label || card.strategies[0]);
    if (tag) ask += '. It came up as ' + tag + ' on my saved search.';
    return base + '/aris-coach.html?ask=' + encodeURIComponent(ask);
  }

  function renderEmailHtml(input) {
    var source = input || {};
    var cards = source.matches || [];
    var note = source.note && source.note.text ? source.note.text : (source.noteText || '');
    var market = source.market || '';
    var origin = source.origin || 'https://forgedbyaris.com';
    var rows = cards.map(function (card) {
      var place = [card.city, card.state, card.zip].filter(Boolean).join(', ');
      var meta = [place, card.price ? money(card.price) : '', bedsLine(card)].filter(Boolean).join(' · ');
      var tags = (card.strategies || []).map(function (tag) {
        return typeof tag === 'string' ? labelFor(tag) : tag.label;
      }).join(' · ');
      var owner = card.owner ? '<div style="color:#9CA3AF;font-size:13px;margin-top:4px;">Owner: ' + esc(card.owner) + '</div>' : '';
      return ''
        + '<tr><td style="padding:0 0 12px;">'
        + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#13283f;border:1px solid rgba(255,255,255,0.08);border-radius:12px;">'
        + '<tr><td style="padding:16px 18px;">'
        + '<div style="font-size:11px;letter-spacing:1px;color:#FF6B2B;font-weight:700;">NEW</div>'
        + '<div style="color:#fff;font-size:18px;font-weight:700;margin:4px 0;">' + esc(card.address) + '</div>'
        + '<div style="color:#C9D2DC;font-size:14px;">' + esc(meta) + (tags ? ' · ' + esc(tags) : '') + '</div>'
        + owner
        + '<div style="margin-top:12px;"><a href="' + esc(analyzeUrl(origin, card)) + '" style="background:#FF6B2B;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 14px;border-radius:8px;display:inline-block;">Analyze in ARIS</a></div>'
        + '</td></tr></table></td></tr>';
    }).join('');
    var unsub = source.unsubscribeUrl
      ? '<p style="color:#9CA3AF;font-size:12px;line-height:1.5;">You are receiving this because you turned on email alerts for your ' + esc(market) + ' saved search (' + esc(source.frequency || '') + ', ' + esc(source.tone || '') + ').<br><a href="' + esc(source.unsubscribeUrl) + '" style="color:#C89B3C;">Pause this saved search</a></p>'
      : '<p style="color:#9CA3AF;font-size:12px;line-height:1.5;">You are receiving this because you turned on email alerts for your ' + esc(market) + ' saved search.</p>';
    return ''
      + '<div style="background:#0D1B2A;padding:24px;font-family:Inter,Arial,sans-serif;">'
      + '<div style="max-width:640px;margin:0 auto;background:#101e30;border:1px solid rgba(200,155,60,0.25);border-radius:16px;padding:28px;">'
      + '<div style="color:#C89B3C;letter-spacing:2px;font-size:12px;font-weight:700;">ARIS — ' + esc(String(source.frequency || 'digest').toUpperCase()) + ' DIGEST</div>'
      + '<h1 style="color:#fff;font-size:28px;letter-spacing:0.5px;margin:12px 0;">' + esc(cards.length) + ' NEW ' + (cards.length === 1 ? 'MATCH' : 'MATCHES') + (market ? ' IN ' + esc(String(market).toUpperCase()) : '') + '</h1>'
      + '<p style="color:#E5E7EB;font-size:16px;line-height:1.6;">' + esc(note) + '</p>'
      + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + rows + '</table>'
      + '<p style="color:#C89B3C;font-weight:700;">— ARIS</p>'
      + unsub
      + '<p style="color:#6B7280;font-size:11px;">Delivered through FORGE. Pause any time from the link above or from Saved Searches in Property Search.</p>'
      + '</div></div>';
  }

  function pageSize(env) {
    return Math.max(1, parseCap(env && env.PROPERTY_WATCH_PAGE_SIZE, DEFAULT_PAGE_SIZE));
  }

  function maxPages(env) {
    return Math.max(1, parseCap(env && env.PROPERTY_WATCH_MAX_PAGES, DEFAULT_MAX_PAGES));
  }

  function normalizeWatchInput(body) {
    var source = body || {};
    var strategies = unique(source.strategies || source.plays);
    var frequency = FREQUENCIES.indexOf(source.frequency) === -1 ? '' : source.frequency;
    var tone = TONES.indexOf(source.tone) === -1 ? '' : source.tone;
    var market = String(source.market || source.location || '').trim();
    var filters = source.filters || {};
    if (!market) return { error: 'Enter a city, state, or ZIP to save this search.' };
    if (!strategies.length) return { error: 'Pick at least one strategy.' };
    var unknown = strategies.filter(function (id) { return !knownStrategy(id); });
    if (unknown.length) return { error: 'Unknown strategy.' };
    if (!frequency) return { error: 'Pick how often ARIS should check.' };
    if (!tone) return { error: 'Pick a note tone.' };
    return {
      market: market,
      strategies: strategies,
      frequency: frequency,
      tone: tone,
      emailOptIn: source.emailOptIn === true || source.email === true,
      filters: {
        propertyTypes: unique(filters.propertyTypes || []),
        propertyMode: filters.propertyMode === 'exclude' ? 'exclude' : 'include',
        equityMin: filters.equityMin != null ? String(filters.equityMin) : '',
        equityMax: filters.equityMax != null ? String(filters.equityMax) : '',
      },
    };
  }

  function demoPayload(flags) {
    var matches = [
      {
        radarId: 'demo-clarke',
        address: '917 W Clarke St',
        city: 'Milwaukee',
        state: 'WI',
        zip: '53206',
        owner: 'L. Bennett',
        price: 89500,
        equity: 41,
        beds: 4,
        baths: 2,
        sqft: 1462,
        yearBuilt: 1914,
        strategyIds: ['prefore'],
        strategies: strategyTags(['prefore']),
      },
      {
        radarId: 'demo-35th',
        address: '2841 N 35th St',
        city: 'Milwaukee',
        state: 'WI',
        zip: '53210',
        owner: 'R. Kowalski',
        price: 149000,
        equity: 64,
        beds: 3,
        baths: 1,
        sqft: 1184,
        yearBuilt: 1928,
        strategyIds: ['prefore'],
        strategies: strategyTags(['prefore']),
      },
      {
        radarId: 'demo-hampton',
        address: '4512 W Hampton Ave',
        city: 'Milwaukee',
        state: 'WI',
        zip: '53218',
        owner: 'M. Ortiz',
        price: 215000,
        equity: 48,
        beds: 3,
        baths: 2,
        sqft: 1356,
        yearBuilt: 1956,
        strategyIds: ['listing'],
        strategies: strategyTags(['listing']),
      },
    ];
    var noteText = 'I found 3 new matches in Milwaukee this morning — two pre-foreclosures on the near north side and one new active listing on Hampton. The Clarke Street four-bed is the one I\'d look at first: estimated equity is solid, and it\'s been in pre-foreclosure long enough that a respectful, direct approach could open a conversation. Want me to run the numbers?';
    var watches = [
      {
        id: 'demo-mke',
        market: 'Milwaukee, WI',
        strategies: strategyTags(['prefore', 'listing']),
        frequency: 'daily',
        tone: 'friendly',
        emailOptIn: true,
        status: 'active',
        newCount: 3,
      },
      {
        id: 'demo-msn',
        market: 'Madison, WI',
        strategies: strategyTags(['highequity']),
        frequency: 'weekly',
        tone: 'analytical',
        emailOptIn: true,
        status: 'paused',
        newCount: 0,
      },
    ];
    var status = capStatus(2, false, 0, flags);
    return {
      demo: true,
      example: true,
      plan: 'foundation',
      cap: 2,
      used: 2,
      extraSlots: 0,
      atLimit: true,
      offer: status.offer,
      upgrade: status.upgrade,
      watches: watches,
      matches: matches.map(function (card) { return Object.assign({ watchId: 'demo-mke' }, card); }),
      note: { watchId: 'demo-mke', text: noteText, tone: 'friendly', kind: 'property_watch_digest' },
    };
  }

  return {
    FOUNDATION_CAP: FOUNDATION_CAP,
    EMPIRE_CAP: EMPIRE_CAP,
    EXTRA_PRICE: EXTRA_PRICE,
    DEFAULT_ALERT_RESERVE: DEFAULT_ALERT_RESERVE,
    MEMBER_DAILY_EMAIL_CAP: MEMBER_DAILY_EMAIL_CAP,
    EMAIL_RULES: EMAIL_RULES,
    TONES: TONES,
    FREQUENCIES: FREQUENCIES,
    labelFor: labelFor,
    colorFor: colorFor,
    knownStrategy: knownStrategy,
    strategiesFit: strategiesFit,
    matchAny: matchAny,
    mergeByStrategy: mergeByStrategy,
    dedupeNew: dedupeNew,
    watchCap: watchCap,
    offerCopy: offerCopy,
    flagsFromEnv: flagsFromEnv,
    capStatus: capStatus,
    alertReserveFromEnv: alertReserveFromEnv,
    alertCap: alertCap,
    searchMonthlyCap: searchMonthlyCap,
    takeRecords: takeRecords,
    hoursBetween: hoursBetween,
    cacheTtlHours: cacheTtlHours,
    searchDue: searchDue,
    cacheFresh: cacheFresh,
    emailDecision: emailDecision,
    queriesForWatch: queriesForWatch,
    toCard: toCard,
    buildNote: buildNote,
    planWatch: planWatch,
    renderEmailHtml: renderEmailHtml,
    analyzeUrl: analyzeUrl,
    pageSize: pageSize,
    maxPages: maxPages,
    normalizeWatchInput: normalizeWatchInput,
    demoPayload: demoPayload,
    money: money,
    bedsLine: bedsLine,
    flagOn: flagOn,
    esc: esc,
  };
}));
