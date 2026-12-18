// ARIS Operator Mode — shared by the coach page and the Netlify function.
//
// Turns a plain-English request into a FORGE action: a Property Search,
// a Deal CRM save, a Deal Analyzer prefill, an LOI draft, or a page move.
// No DOM. Node tests require() it. The coach page loads it as a plain script.
//
// This file does not call PropertyRadar, FORGE Cast, or any mail API.
// The function runs the search, the CRM write, and email_self. email_self
// sends only to the signed-in member. SMS, mail, and email to anyone else
// stay refused. Paid lookups stay behind the member's existing confirm cards.

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ForgeArisOperator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var AUTONAV_KEY = 'forge-aris-autonav';
  var HANDOFF_KEY = 'forge-aris-operator-handoff';
  var TRANSFER_KEY = 'forge-transfer';
  var CAST_DISCLAIMER = 'FORGE Cast estimate, not an appraisal.';
  var HANDOFF_VERSION = 1;

  var DEAL_TYPES = ['wholesale', 'fix_flip', 'lt_rental', 'str_mtr', 'units_2_4', 'commercial_5plus'];
  var STAGES = ['New Lead', 'Contacted', 'Qualified', 'Making Offer', 'Under Contract', 'Closed', 'Dead'];

  var OUTBOUND_REFUSAL = 'ARIS does not send email, text, or mail, and does not start a paid lookup from Operator Mode. The draft stays in your FORGE account.';
  var THIRD_PARTY_EMAIL_REFUSAL = 'ARIS only emails you, at the address on your FORGE account. I will not email a seller, broker, agent, or anyone else. I can draft the note here, or email that draft to you so you can forward it.';

  var BLOCKED_TOOLS = {
    send_email: true,
    send_sms: true,
    send_text: true,
    direct_mail: true,
    mailer: true,
    skip_trace: true,
    get_owner_contact_info: true,
    refresh_comps: true,
    charge: true,
    purchase: true,
  };

  // Active member pages ARIS may open. Aliases share one spec so
  // "My Entities" and "Video Library" resolve to real files and, where
  // the page already deep-links, a hash that page already understands.
  var MEMBER_ROUTES = [
    { key: 'dashboard', file: 'dashboard.html', name: 'Dashboard', aliases: ['home'] },
    { key: 'property-search', file: 'property-search.html', name: 'Property Search', aliases: ['search'] },
    { key: 'deal-analyzer', file: 'deal-analyzer.html', name: 'Deal Analyzer', aliases: ['analyzer'] },
    { key: 'deal-crm', file: 'crm.html', name: 'Deal CRM', aliases: ['crm'] },
    { key: 'deal-network', file: 'deal-network.html', name: 'Deal Network', aliases: ['network'] },
    { key: 'capital-radar', file: 'capital-radar.html', name: 'Capital Radar', aliases: ['capital'] },
    { key: 'lender-directory', file: 'lender-directory.html', name: 'Lender Directory', aliases: ['lenders'] },
    { key: 'market-oracle', file: 'market-oracle.html', name: 'Market Oracle', aliases: ['oracle'] },
    { key: 'document-vault', file: 'document-vault.html', name: 'Document Vault', aliases: ['vault', 'documents'] },
    { key: 'education', file: 'education.html', name: 'Education', aliases: ['lessons'] },
    { key: 'video-library', file: 'education.html', name: 'Video Library', hash: 'coaching-lessons', aliases: ['videos', 'video-lesson-library'] },
    { key: 'coaching-replays', file: 'education.html', name: 'Coaching Replays', hash: 'group-coaching', aliases: ['group-coaching', 'coaching', 'group-coaching-replays'] },
    { key: 'live-coaching', file: 'education.html', name: 'Live Coaching', hash: 'live-coaching', aliases: ['live-coaching-clips'] },
    { key: 'level-unlocks', file: 'level-unlocks.html', name: 'Level Unlocks', aliases: ['unlocks'] },
    { key: 'real-estate-lab', file: 'real-estate-lab.html', name: 'Real Estate Lab', aliases: ['lab'] },
    { key: 'marketing', file: 'marketing.html', name: 'Marketing' },
    { key: 'profile', file: 'profile.html', name: 'My Profile', aliases: ['my-profile', 'member-profile'] },
    { key: 'connect-bot', file: 'connect-bot.html', name: 'Connect Your Bot', aliases: ['bot-setup', 'connect-your-bot'] },
    { key: 'my-entities', file: 'profile.html', name: 'My Entities', hash: 'entities-section', aliases: ['entities'] },
    { key: 'aris', file: 'aris-coach.html', name: 'ARIS', aliases: ['aris-coach'] },
  ];

  var HASH_BY_FILE = {
    'education.html': { 'coaching-lessons': 1, 'group-coaching': 1, 'live-coaching': 1 },
    'profile.html': { 'entities-section': 1 },
  };

  var SECTIONS = {
    videos: 'coaching-lessons',
    'video-library': 'coaching-lessons',
    'video-lesson-library': 'coaching-lessons',
    coaching: 'group-coaching',
    replays: 'group-coaching',
    'coaching-replays': 'group-coaching',
    'group-coaching': 'group-coaching',
    live: 'live-coaching',
    'live-coaching': 'live-coaching',
    lessons: '',
    entities: 'entities-section',
    'my-entities': 'entities-section',
  };

  var PAGES = {};
  MEMBER_ROUTES.forEach(function (route) {
    var spec = { file: route.file, name: route.name, hash: route.hash || '' };
    PAGES[route.key] = spec;
    (route.aliases || []).forEach(function (alias) { PAGES[alias] = spec; });
  });

  var QUERY_KEYS = { location: 1, plays: 1, ptypes: 1, pmode: 1, emin: 1, emax: 1, match: 1, from: 1, tab: 1 };

  var LEAD_PHRASES = [
    ['pre-foreclosures', 'prefore'],
    ['pre-foreclosure', 'prefore'],
    ['preforeclosure', 'prefore'],
    ['pre foreclosure', 'prefore'],
    ['foreclosure activity', 'foreactivity'],
    ['bank-owned', 'foreclosure'],
    ['bank owned', 'foreclosure'],
    ['foreclosures', 'foreclosure'],
    ['foreclosure', 'foreclosure'],
    ['absentee owners', 'absentee'],
    ['absentee', 'absentee'],
    ['free and clear', 'freeclear'],
    ['free & clear', 'freeclear'],
    ['high equity', 'highequity'],
    ['low equity', 'lowequity'],
    ['upside down', 'upsidedown'],
    ['underwater', 'upsidedown'],
    ['long-term owners', 'longterm'],
    ['long-term owner', 'longterm'],
    ['long term owner', 'longterm'],
    ['cash buyers', 'cashbuyer'],
    ['cash buyer', 'cashbuyer'],
    ['tax delinquent', 'taxdelinquent'],
    ['delinquent tax', 'taxdelinquent'],
    ['zombie', 'zombie'],
    ['probate', 'probate'],
    ['divorce', 'divorce'],
    ['active listings', 'listing'],
    ['active listing', 'listing'],
    ['bored investor', 'bored'],
    ['flipped', 'flipped'],
    ['potentially inherited', 'inherited'],
    ['inherited', 'inherited'],
    ['active investor', 'activeinvestor'],
    ['vacancy', 'vacant'],
    ['vacant', 'vacant'],
  ];

  var PROPERTY_PHRASES = [
    ['single family', 'sfr', 'house'],
    ['single-family', 'sfr', 'house'],
    ['duplexes', 'multifamily', 'duplex'],
    ['duplex', 'multifamily', 'duplex'],
    ['triplex', 'multifamily', 'triplex'],
    ['fourplex', 'multifamily', 'fourplex'],
    ['multi-family', 'multifamily', 'multi-family'],
    ['multifamily', 'multifamily', 'multifamily'],
    ['2-4 unit', 'multifamily', '2-4 unit'],
    ['2 to 4 unit', 'multifamily', '2-4 unit'],
    ['apartments', 'apartment', 'apartment'],
    ['apartment', 'apartment', 'apartment'],
    ['condos', 'condo', 'condo'],
    ['condo', 'condo', 'condo'],
    ['townhomes', 'townhome', 'townhome'],
    ['townhouses', 'townhome', 'townhome'],
    ['townhome', 'townhome', 'townhome'],
    ['townhouse', 'townhome', 'townhome'],
    ['mobile home', 'mobile', 'mobile home'],
    ['manufactured', 'mobile', 'manufactured home'],
    ['vacant land', 'land', 'lot'],
    ['land', 'land', 'lot'],
  ];

  var STATES = {
    alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA',
    colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA',
    hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
    kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD',
    massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO',
    montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
    'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH',
    oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
    'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
    virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
    'district of columbia': 'DC',
  };

  var TAB_FIELDS = {
    wholesale: { address: 'w-address', purchase: 'w-asking', arv: 'w-arv', rehab: 'w-repairs' },
    flip: { address: 'f-address', purchase: 'f-purchase', arv: 'f-arv', rehab: 'f-rehab' },
    rental: { address: 'r-address', purchase: 'r-purchase', rent: 'r-rent' },
    str: { address: 'str-address', purchase: 'str-purchase', rent: 'str-nightly' },
    multi: { address: 'multi-address', purchase: 'multi-purchase', rent: 'multi-rent', units: 'multi-units', arv: 'multi-compvalue' },
  };

  function clip(value, max) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function redactVendors(text) {
    return String(text || '').replace(/\b(RentCast|PropStream|Zillow|Redfin|Realtor\.com|DealMachine|BatchLeads|PrivyX|PropertyRadar|Realeflow)\b/gi, 'FORGE');
  }

  function money(raw, suffix) {
    if (raw == null || String(raw).trim() === '') return null;
    var n = Number(String(raw).replace(/[$,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0) return null;
    var mark = String(suffix || '').toLowerCase();
    if (mark === 'k') n *= 1000;
    if (mark === 'm') n *= 1000000;
    return Math.round(n);
  }

  function list(value) {
    if (Array.isArray(value)) return value.map(function (item) { return clip(item, 40); }).filter(Boolean);
    if (value == null || value === '') return [];
    return String(value).split(',').map(function (item) { return clip(item, 40); }).filter(Boolean);
  }

  function unique(items) {
    var seen = {};
    var out = [];
    items.forEach(function (item) {
      if (!item || seen[item]) return;
      seen[item] = true;
      out.push(item);
    });
    return out;
  }

  function dollars(n) {
  var rounded = Math.round(Number(n));
  var sign = rounded < 0 ? '-' : '';
  var digits = String(Math.abs(rounded));
  var withCommas = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + '$' + withCommas;
}

function plural(noun, count) {
    var word = noun || 'property';
    if (count === 1) return word;
    if (word === 'property') return 'properties';
    if (/[sxz]$/i.test(word) || /(ch|sh)$/i.test(word)) return word + 'es';
    if (/[^aeiou]y$/i.test(word)) return word.slice(0, -1) + 'ies';
    return word + 's';
  }

  function stateCode(name) {
    var key = clip(name, 40).toLowerCase();
    if (/^[a-z]{2}$/i.test(key)) return key.toUpperCase();
    return STATES[key] || '';
  }

  function parseLocation(query) {
    var text = String(query || '');
    var cityState = text.match(/\bin\s+([A-Za-z][A-Za-z .'-]{1,40}?),\s*([A-Za-z][A-Za-z ]{1,24}?)(?=\s+(?:under|over|below|above|with|between|for|priced|at)\b|[,.]|$)/i);
    if (cityState) {
      var code = stateCode(cityState[2]);
      if (code) return clip(cityState[1], 60) + ', ' + code;
    }
    var zip = text.match(/\b(\d{5})(?:-\d{4})?\b/);
    if (zip) return zip[1];
    var bare = text.match(/\bin\s+([A-Za-z][A-Za-z .'-]{1,40})\s+([A-Z]{2})\b/);
    if (bare && stateCode(bare[2])) return clip(bare[1], 60) + ', ' + bare[2].toUpperCase();
    return '';
  }

  function parseQuery(query) {
    var text = String(query || '');
    var lower = text.toLowerCase();
    var leadTypes = [];
    LEAD_PHRASES.forEach(function (pair) {
      if (lower.indexOf(pair[0]) !== -1) leadTypes.push(pair[1]);
    });
    var propertyTypes = [];
    var noun = '';
    PROPERTY_PHRASES.forEach(function (triple) {
      if (lower.indexOf(triple[0]) !== -1) {
        propertyTypes.push(triple[1]);
        if (!noun) noun = triple[2];
      }
    });
    var equityMin = null;
    var equityMax = null;
    var eqMin = lower.match(/(\d+(?:\.\d+)?)\s*%\s*\+\s*equity/) || lower.match(/equity\s*(?:over|above|at least|of)?\s*(\d+(?:\.\d+)?)\s*%?/);
    var eqMax = lower.match(/equity\s*(?:under|below|max(?:imum)?)\s*(\d+(?:\.\d+)?)/);
    if (eqMin) equityMin = Number(eqMin[1]);
    if (eqMax) equityMax = Number(eqMax[1]);
    var priceMin = null;
    var priceMax = null;
    var between = text.match(/(?:between|from)\s*\$?\s*([\d,.]+)\s*([kKmM])?\s*(?:and|to|-|–)\s*\$?\s*([\d,.]+)\s*([kKmM])?/i);
    if (between) {
      priceMin = money(between[1], between[2]);
      priceMax = money(between[3], between[4]);
    } else {
      var under = text.match(/(?:under|below|less than|max(?:imum)?|priced under)\s*\$?\s*([\d,.]+)\s*([kKmM])?/i);
      var over = text.match(/(?:over|above|at least|min(?:imum)?|priced over)\s*\$?\s*([\d,.]+)\s*([kKmM])?/i);
      if (under) priceMax = money(under[1], under[2]);
      if (over) priceMin = money(over[1], over[2]);
    }
    var units = null;
    var unitMatch = lower.match(/\b(\d{1,3})\s*(?:-|\s*to\s*)?\s*units?\b/);
    if (unitMatch && lower.indexOf('duplex') === -1) units = Number(unitMatch[1]);
    if (units != null) {
      if (units >= 5) propertyTypes.push('apartment');
      else if (units >= 2) propertyTypes.push('multifamily');
      else propertyTypes.push('sfr');
      if (!noun) noun = units + ' unit';
    }
    var requested = null;
    var asked = lower.match(/\b(\d{1,3})\s+(duplexes|duplex|triplexes|triplex|fourplexes|houses|homes|properties|condos|apartments)\b/);
    if (asked) requested = Number(asked[1]);
    return {
      location: parseLocation(text),
      leadTypes: unique(leadTypes),
      propertyTypes: unique(propertyTypes),
      equityMin: equityMin,
      equityMax: equityMax,
      priceMin: priceMin,
      priceMax: priceMax,
      units: units,
      noun: noun,
      requestedCount: requested,
    };
  }

  function numberOrNull(value) {
    if (value == null || value === '') return null;
    var n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function parseSearchRequest(input) {
    var src = input || {};
    var fromText = parseQuery(src.query || src.text || '');
    var leadTypes = unique(list(src.lead_types || src.leadTypes || src.plays).concat(fromText.leadTypes));
    var propertyTypes = unique(list(src.property_types || src.propertyTypes || src.ptypes).concat(fromText.propertyTypes));
    var equityMin = numberOrNull(src.equity_min != null ? src.equity_min : src.equityMin);
    var equityMax = numberOrNull(src.equity_max != null ? src.equity_max : src.equityMax);
    if (equityMin == null) equityMin = fromText.equityMin;
    if (equityMax == null) equityMax = fromText.equityMax;
    var priceMin = numberOrNull(src.price_min != null ? src.price_min : src.priceMin);
    var priceMax = numberOrNull(src.price_max != null ? src.price_max : src.priceMax);
    if (priceMin == null) priceMin = fromText.priceMin;
    if (priceMax == null) priceMax = fromText.priceMax;
    var units = numberOrNull(src.units);
    if (units == null) units = fromText.units;
    return {
      location: clip(src.location || fromText.location, 80),
      leadTypes: leadTypes,
      propertyTypes: propertyTypes,
      propertyMode: src.property_types_mode === 'exclude' || src.propertyMode === 'exclude' ? 'exclude' : 'include',
      equityMin: equityMin,
      equityMax: equityMax,
      priceMin: priceMin,
      priceMax: priceMax,
      units: units,
      noun: clip(src.noun || fromText.noun, 40),
      requestedCount: fromText.requestedCount,
    };
  }

  function searchQueryParams(parsed) {
    var params = { action: 'search', location: parsed.location || '' };
    if (parsed.leadTypes.length) params.plays = parsed.leadTypes.join(',');
    else params.open = '1';
    if (parsed.propertyTypes.length) params.ptypes = parsed.propertyTypes.join(',');
    if (parsed.propertyMode === 'exclude') params.pmode = 'exclude';
    if (parsed.equityMin != null) params.emin = String(parsed.equityMin);
    if (parsed.equityMax != null) params.emax = String(parsed.equityMax);
    if (parsed.priceMin != null) params.avmin = String(parsed.priceMin);
    if (parsed.priceMax != null) params.avmax = String(parsed.priceMax);
    return params;
  }

  function applyPriceFilter(results, priceMin, priceMax) {
    var rows = Array.isArray(results) ? results : [];
    if (priceMin == null && priceMax == null) return { results: rows, applied: false, reason: 'none' };
    var priced = rows.filter(function (row) { return row && row.avm != null && Number.isFinite(Number(row.avm)); });
    if (!priced.length) return { results: rows, applied: false, reason: 'no_avm' };
    var kept = rows.filter(function (row) {
      if (!row || row.avm == null || row.avm === '') return false;
      var n = Number(row.avm);
      if (!Number.isFinite(n)) return false;
      if (priceMin != null && n < priceMin) return false;
      if (priceMax != null && n > priceMax) return false;
      return true;
    });
    return { results: kept, applied: true, reason: 'avm' };
  }

  function withFromAris(link) {
    var href = String(link || '');
    if (!href || href.indexOf('from=aris') !== -1) return href;
    var hash = '';
    var hashAt = href.indexOf('#');
    if (hashAt !== -1) {
      hash = href.slice(hashAt);
      href = href.slice(0, hashAt);
    }
    return href + (href.indexOf('?') === -1 ? '?' : '&') + 'from=aris' + hash;
  }

  function searchTitle(parsed, count) {
    var noun = parsed.noun || (parsed.leadTypes.length ? 'lead' : 'property');
    var phrase = plural(noun, count);
    var where = parsed.location ? ' in ' + parsed.location : '';
    if (!count) return 'Searched ' + phrase + where + ' — no matches on this page';
    return 'Searched ' + count + ' ' + phrase + where;
  }

  function searchHandoff(parsed, payload) {
    var results = payload.results || [];
    return {
      v: HANDOFF_VERSION,
      savedAt: Date.now(),
      location: parsed.location || '',
      plays: parsed.leadTypes.slice(),
      propertyTypes: parsed.propertyTypes.slice(),
      propertyMode: parsed.propertyMode || 'include',
      match: 'all',
      equityMin: parsed.equityMin == null ? '' : String(parsed.equityMin),
      equityMax: parsed.equityMax == null ? '' : String(parsed.equityMax),
      hadSearch: true,
      results: results,
      paging: {
        start: results.length,
        total: payload.priceApplied ? results.length : (Number(payload.total) || results.length),
        ids: results.map(function (row) { return row && row.id != null ? String(row.id) : ''; }).filter(Boolean),
        exhausted: !!payload.priceApplied || results.length >= (Number(payload.total) || results.length),
        generation: 1,
      },
      selectedLeadIds: [],
      demo: !!payload.demo,
      rerunSearch: false,
      rerunComp: false,
    };
  }

  function handoffMatches(snapshot, parsedLink) {
    if (!snapshot || !parsedLink) return false;
    var locA = clip(snapshot.location, 80).toLowerCase();
    var locB = clip(parsedLink.location, 80).toLowerCase();
    if (locA !== locB) return false;
    var plays = parsedLink.plays || [];
    var snapPlays = snapshot.plays || [];
    if (plays.length !== snapPlays.length) return false;
    for (var i = 0; i < plays.length; i++) if (plays[i] !== snapPlays[i]) return false;
    var types = parsedLink.propertyTypes || [];
    var snapTypes = snapshot.propertyTypes || [];
    if (types.length !== snapTypes.length) return false;
    for (var t = 0; t < types.length; t++) if (types[t] !== snapTypes[t]) return false;
    var emin = parsedLink.hasEquityMin ? String(parsedLink.equityMin || '') : '';
    var emax = parsedLink.hasEquityMax ? String(parsedLink.equityMax || '') : '';
    if (String(snapshot.equityMin || '') !== emin) return false;
    if (String(snapshot.equityMax || '') !== emax) return false;
    return true;
  }

  function inferTab(input) {
    var named = clip(input.tab || input.strategy || '', 40).toLowerCase();
    if (TAB_FIELDS[named]) return named;
    if (named === 'fix' || named === 'flip' || named === 'fix_flip' || named === 'fix & flip') return 'flip';
    if (named === 'rental' || named === 'lt_rental' || named === 'long-term') return 'rental';
    if (named === 'multi' || named === 'units_2_4' || named === 'duplex') return 'multi';
    if (named === 'str' || named === 'str_mtr') return 'str';
    if (named === 'wholesale') return 'wholesale';
    var units = numberOrNull(input.units);
    if (units != null && units >= 2 && units <= 4) return 'multi';
    if (input.rehab != null || input.rehab_budget != null) return 'flip';
    if (input.rent != null || input.monthly_rent != null) return 'rental';
    return 'wholesale';
  }

  function analyzerTransfer(input) {
    var src = input || {};
    var tab = inferTab(src);
    var map = TAB_FIELDS[tab];
    var fields = {};
    var address = clip(src.address || src.property_address || '', 180);
    var purchase = numberOrNull(src.purchase_price != null ? src.purchase_price : src.purchase);
    var arv = numberOrNull(src.arv != null ? src.arv : (src.comps && src.comps.arv));
    var rehab = numberOrNull(src.rehab != null ? src.rehab : src.rehab_budget);
    var rent = numberOrNull(src.rent != null ? src.rent : src.monthly_rent);
    if (src.comps && rent == null) rent = numberOrNull(src.comps.rent);
    var units = numberOrNull(src.units);
    if (address && map.address) fields[map.address] = address;
    if (purchase != null && map.purchase) fields[map.purchase] = purchase;
    if (arv != null && map.arv) fields[map.arv] = arv;
    if (rehab != null && map.rehab) fields[map.rehab] = rehab;
    if (rent != null && map.rent) fields[map.rent] = rent;
    if (units != null && map.units) fields[map.units] = units;
    var estimates = src.estimates === true || (src.comps && (src.comps.arv != null || src.comps.rent != null)) || src.from_forge_cast === true;
    var transfer = {
      tab: tab,
      fields: fields,
      source: 'aris-operator',
      propertyClass: tab === 'multi' && units != null && units >= 5 ? 'commercial' : 'residential',
    };
    if (estimates) transfer.disclaimer = CAST_DISCLAIMER;
    return transfer;
  }

  function inferDealType(input) {
    var named = clip(input.deal_type || input.dealType || '', 40);
    if (DEAL_TYPES.indexOf(named) !== -1) return named;
    var tab = inferTab(input);
    if (tab === 'flip') return 'fix_flip';
    if (tab === 'rental') return 'lt_rental';
    if (tab === 'str') return 'str_mtr';
    if (tab === 'multi') return 'units_2_4';
    var units = numberOrNull(input.units);
    if (units != null && units >= 5) return 'commercial_5plus';
    if (units != null && units >= 2) return 'units_2_4';
    return 'wholesale';
  }

  function normalizeDeals(input) {
    var src = input || {};
    var rows = [];
    if (Array.isArray(src.deals)) rows = src.deals;
    else if (Array.isArray(src.properties)) rows = src.properties;
    else if (src.address || src.property_address) rows = [src];
    return rows.slice(0, 10).map(function (row) {
      var item = row || {};
      var stage = STAGES.indexOf(item.stage) !== -1 ? item.stage : 'New Lead';
      return {
        property_address: clip(item.address || item.property_address || src.address || '', 180),
        deal_type: inferDealType(Object.assign({}, src, item)),
        stage: stage,
        equity: item.equity != null ? item.equity : src.equity,
        leadLabel: clip(item.lead_label || item.leadLabel || '', 80),
      };
    }).filter(function (row) { return row.property_address; });
  }

  function buyerEntityLines(entity) {
    var lines = [];
    var name = redactVendors(clip(entity.entity_name, 160));
    var type = redactVendors(clip(entity.entity_type, 40));
    lines.push('- Buyer: ' + name + (type ? ' (' + type + ')' : ''));
    var formed = redactVendors(clip(entity.state_of_formation, 40));
    if (formed) lines.push('- State of formation: ' + formed);
    var street = redactVendors(clip(entity.street_address, 180));
    var city = redactVendors(clip(entity.city, 80));
    var state = redactVendors(clip(entity.state, 40));
    var zip = clip(entity.zip, 12);
    var cityLine = [city, state].filter(Boolean).join(', ');
    if (zip) cityLine = cityLine ? cityLine + ' ' + zip : zip;
    var mailing = [street, cityLine].filter(Boolean).join(', ');
    if (mailing) lines.push('- Buyer mailing address: ' + mailing);
    var signer = redactVendors(clip(entity.signer_name, 120));
    var title = redactVendors(clip(entity.signer_title, 80));
    if (signer || title) lines.push('- Signer: ' + [signer, title].filter(Boolean).join(', '));
    var email = clip(entity.contact_email, 160);
    var phone = clip(entity.contact_phone, 40);
    var contact = [email, phone].filter(Boolean).join(' · ');
    if (contact) lines.push('- Buyer contact: ' + contact);
    return lines;
  }

  function resolveLoiBuyer(input) {
    var src = input || {};
    var entitiesApi = null;
    try { entitiesApi = require('./member-entities'); }
    catch (err) { entitiesApi = (typeof globalThis !== 'undefined' && globalThis.ForgeMemberEntities) || null; }
    var pack = src.buyerProfile && typeof src.buyerProfile === 'object' ? src.buyerProfile : null;
    var entity = src.entity && src.entity.entity_name ? src.entity : null;
    var status = src.entityStatus || '';
    if (!entity && pack && entitiesApi && typeof entitiesApi.selectBuyerEntity === 'function') {
      var hint = clip(src.entity_name || src.entityName || '', 180);
      if (!hint) {
        var namedBuyer = clip(src.buyer || '', 180);
        if (namedBuyer && namedBuyer.toLowerCase() !== 'buyer') hint = namedBuyer;
      }
      entity = entitiesApi.selectBuyerEntity(pack.entities, hint);
      if (pack.loaded) status = entity ? 'filled' : 'missing';
      else status = status || 'unknown';
    }
    return { entity: entity, entityStatus: status };
  }

  function loiDraft(input) {
    var src = input || {};
    var address = redactVendors(clip(src.address || src.property_address || 'the property we discussed', 180));
    var resolved = resolveLoiBuyer(src);
    var entity = resolved.entity;
    var buyer = entity
      ? redactVendors(clip(entity.entity_name, 160))
      : redactVendors(clip(src.buyer || 'Buyer', 120));
    var seller = redactVendors(clip(src.seller || 'Seller', 120));
    var price = numberOrNull(src.purchase_price != null ? src.purchase_price : src.purchase);
    var earnest = numberOrNull(src.earnest);
    if (earnest == null && price != null) earnest = Math.max(1000, Math.round(price * 0.01));
    var closeDays = numberOrNull(src.close_days);
    if (closeDays == null) closeDays = 30;
    var inspection = numberOrNull(src.inspection_days);
    if (inspection == null) inspection = 10;
    var rent = numberOrNull(src.rent != null ? src.rent : src.monthly_rent);
    var arv = numberOrNull(src.arv);
    var rehab = numberOrNull(src.rehab != null ? src.rehab : src.rehab_budget);
    var lines = [
      'LOI Prep — ' + address,
      '',
      'Educational draft prepared inside FORGE for ' + buyer + '. This is not legal advice, not a contract, and not an offer until you and your attorney decide to send it. Nothing in this draft was emailed, texted, or mailed.',
      '',
      'PARTIES',
      '',
    ];
    if (entity) lines.push.apply(lines, buyerEntityLines(entity));
    else lines.push('- Buyer: ' + buyer);
    lines.push('- Seller: ' + seller);
    lines.push('- Property: ' + address);
    lines.push('');
    lines.push('PRICING');
    lines.push('');
    lines.push('- Purchase price: ' + (price != null ? dollars(price) : 'To be confirmed from the Deal Analyzer'));
    lines.push('- Earnest money: ' + (earnest != null ? (dollars(earnest) + ', held by the closing agent') : 'To be confirmed'));
    lines.push('- Closing: ' + closeDays + ' days after both parties sign a purchase agreement');
    lines.push('- Inspection period: ' + inspection + ' days');
    if (arv != null) lines.push('- Value note: a FORGE Cast after-repair figure of ' + dollars(arv) + ' was discussed. ' + CAST_DISCLAIMER);
    if (rehab != null) lines.push('- Rehab budget discussed: ' + dollars(rehab));
    if (rent != null) lines.push('- Income discussed: ' + dollars(rent) + ' a month. Confirm the rent roll before you rely on it.');
    lines.push('');
    lines.push('TERMS TO CONFIRM BEFORE ANYONE SENDS THIS');
    lines.push('');
    lines.push('- This letter is non-binding except for confidentiality if you add that clause with your attorney.');
    lines.push('- Financing, assignment, and access for a walkthrough stay blank until you choose them.');
    lines.push('- Title, taxes, and closing costs follow the purchase agreement, not this draft.');
    lines.push('- You review every number on the Deal Analyzer before the price goes in a document you sign.');
    lines.push('');
    lines.push('WHAT FORGE DID');
    lines.push('');
    lines.push('- ARIS wrote this draft in your account from the property and numbers in this chat.');
    if (resolved.entityStatus === 'missing') {
      lines.push('- No buying entity is saved on your profile yet. Add one under Profile → My Entities and the next LOI fills in the legal name, mailing address, signer, and your contact email and phone automatically.');
    } else if (entity) {
      lines.push('- Buyer lines came from ' + redactVendors(clip(entity.entity_name, 160)) + (entity.is_default ? ' (your default)' : '') + ', saved under Profile → My Entities.');
    }
    lines.push('- FORGE did not send it to the seller, a lender, or anyone else.');
    lines.push('- Download the PDF from this message if you want a copy, or save it on the deal. Sending it is your step, outside FORGE.');
    lines.push('');
    lines.push(CAST_DISCLAIMER + ' Use your own attorney before you sign or deliver an offer.');
    return lines.join('\n');
  }

  function safeQueryValue(value) {
    var text = clip(value, 180);
    if (!text) return '';
    if (/^[a-z]+:/i.test(text) || text.indexOf('//') !== -1 || /javascript/i.test(text)) return '';
    return text;
  }

  function normalizePageKey(page) {
    return clip(page, 80)
      .toLowerCase()
      .replace(/\.html?$/i, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function safeHash(file, value) {
    var hash = clip(value, 40).toLowerCase().replace(/^#/, '').split('/')[0];
    var allowed = HASH_BY_FILE[file] || {};
    return allowed[hash] ? hash : '';
  }

  function buildNavigation(page, params) {
    var key = normalizePageKey(page);
    var spec = PAGES[key];
    if (!spec) return { error: 'That is not a FORGE page I can open.' };
    var qs = [];
    var bag = params || {};
    Object.keys(QUERY_KEYS).forEach(function (name) {
      if (bag[name] == null || bag[name] === '') return;
      var value = safeQueryValue(bag[name]);
      if (!value) return;
      qs.push(encodeURIComponent(name) + '=' + encodeURIComponent(value));
    });
    var hash = safeHash(spec.file, spec.hash || '');
    var sectionKey = normalizePageKey(bag.section || '');
    if (sectionKey && Object.prototype.hasOwnProperty.call(SECTIONS, sectionKey)) {
      var next = safeHash(spec.file, SECTIONS[sectionKey]);
      if (SECTIONS[sectionKey] === '' || next) hash = next;
    }
    var requested = safeHash(spec.file, bag.hash);
    if (requested) hash = requested;
    var href = spec.file + (qs.length ? '?' + qs.join('&') : '');
    if (hash) href += '#' + hash;
    return {
      href: href,
      name: spec.name,
      page: key,
    };
  }

  function actionCard(spec) {
    return {
      kind: spec.kind,
      title: redactVendors(clip(spec.title, 180)),
      detail: redactVendors(clip(spec.detail, 400)),
      disclaimer: spec.disclaimer ? CAST_DISCLAIMER : '',
      href: spec.href || '',
      label: spec.label || 'Open',
      navigate: !!spec.navigate,
      pageName: spec.pageName || '',
      moving: spec.moving || (spec.pageName ? 'Moving you to ' + spec.pageName + '...' : ''),
    };
  }

  function renderActionCardHtml(action) {
    if (!action || !action.title) return '';
    var href = action.href && action.href.charAt(0) !== '/' && action.href.indexOf('://') === -1 ? action.href : (action.href || '');
    if (href.indexOf('://') !== -1 || /javascript/i.test(href)) href = '';
    var button = href
      ? '<a class="aris-action-btn" href="' + esc(href) + '">' + esc(action.label || 'Open') + '</a>'
      : '';
    var note = action.disclaimer ? '<p class="aris-action-note">' + esc(action.disclaimer) + '</p>' : '';
    var detail = action.detail ? '<p class="aris-action-detail">' + esc(action.detail) + '</p>' : '';
    var email = action.kind === 'loi'
      ? '<div class="aris-email-bar"><button type="button" class="aris-email-me" data-aris-email data-state="idle" data-doc-type="loi">Email me</button></div>'
      : '';
    return '<article class="aris-action-card" data-kind="' + esc(action.kind || '') + '">' +
      '<div class="aris-action-copy"><div class="aris-action-kicker">ARIS</div>' +
      '<h3 class="aris-action-title">' + esc(action.title) + '</h3>' +
      detail + note + email + '</div>' + button + '</article>';
  }

  function thirdPartyEmail(input) {
    if (!input || typeof input !== 'object') return false;
    var audience = clip(input.audience || input.deliver_to || input.recipient_role || '', 40).toLowerCase();
    if (audience && audience !== 'self' && audience !== 'me' && audience !== 'member' && audience !== 'myself') return true;
    var who = clip(input.to || input.email || input.email_to || input.recipient || input.recipient_email || '', 180).toLowerCase();
    if (!who) return false;
    return who !== 'me' && who !== 'self' && who !== 'member' && who !== 'myself';
  }

  function wantsOutbound(input, tool) {
    if (!input || typeof input !== 'object') return false;
    if (input.send_sms || input.sms_to || input.mail) return true;
    var deliver = clip(input.deliver || input.delivery || '', 40).toLowerCase();
    if (deliver === 'sms' || deliver === 'text' || deliver === 'mail') return true;
    if (tool === 'email_self') return thirdPartyEmail(input);
    if (input.send || input.send_email || input.email_to) return true;
    if (deliver === 'email') return true;
    return false;
  }

  function refusalFor(tool, input) {
    if (thirdPartyEmail(input)) {
      return {
        ok: false,
        refused: true,
        thirdParty: true,
        operator: true,
        error: THIRD_PARTY_EMAIL_REFUSAL,
      };
    }
    return {
      ok: false,
      refused: true,
      operator: true,
      error: OUTBOUND_REFUSAL,
    };
  }

  function modelView(data) {
    var src = data || {};
    return {
      operator: true,
      ok: src.ok !== false && !src.refused,
      refused: !!src.refused,
      error: src.error || '',
      summary: src.summary || '',
      note: src.note || '',
      count: src.count == null ? null : src.count,
      total: src.total == null ? null : src.total,
      link: src.link || '',
      disclaimer: src.disclaimer || (src.action && src.action.disclaimer) || '',
      saved: src.saved || null,
      document: src.document || '',
      emailed: !!src.emailed,
      to: src.to || '',
      buyerEntity: src.buyerEntity || '',
      savedEntities: Array.isArray(src.savedEntities) ? src.savedEntities : [],
      action: src.action || null,
    };
  }

  function parseToolPayload(message) {
    if (!message || !Array.isArray(message.content)) return null;
    var block = null;
    for (var i = 0; i < message.content.length; i++) {
      if (message.content[i] && message.content[i].type === 'tool_result') block = message.content[i];
    }
    if (!block || typeof block.content !== 'string') return null;
    try {
      var parsed = JSON.parse(block.content);
      return parsed && parsed.operator ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function extrasFromMessage(message) {
    var payload = parseToolPayload(message);
    if (!payload) return null;
    return {
      document: payload.document || '',
      action: payload.action || null,
    };
  }

  function autoNavigateEnabled(storage) {
    if (!storage || typeof storage.getItem !== 'function') return false;
    return storage.getItem(AUTONAV_KEY) === '1';
  }

  function setAutoNavigate(storage, on) {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(AUTONAV_KEY, on ? '1' : '0');
    return true;
  }

  function navigationPlan(action, storage) {
    if (!action || !action.navigate || !action.href) return { go: false, href: action && action.href || '' };
    if (action.href.indexOf('://') !== -1) return { go: false, href: '' };
    if (!autoNavigateEnabled(storage)) return { go: false, href: action.href };
    return { go: true, href: action.href, label: action.moving || 'Moving you...' };
  }

  function applyClientEffects(data, stores) {
    var bag = stores || {};
    var local = bag.local;
    var session = bag.session;
    var src = data || {};
    if (src.transfer && local && typeof local.setItem === 'function') {
      var transfer = Object.assign({}, src.transfer, { timestamp: Date.now() });
      local.setItem(TRANSFER_KEY, JSON.stringify(transfer));
    }
    if (src.searchHandoff && session && typeof session.setItem === 'function') {
      var handoff = Object.assign({}, src.searchHandoff, { v: HANDOFF_VERSION, savedAt: Date.now() });
      session.setItem(HANDOFF_KEY, JSON.stringify(handoff));
    }
    return true;
  }

  function loadSearchHandoff(storage) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    var raw = storage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.v !== HANDOFF_VERSION) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  var tools = [
    {
      name: 'run_property_search',
      description: 'Run a live Property Search for this member and open the results. Use when they ask you to search, find, or pull properties (city, ZIP, property type, units, price, or equity). Translates plain English into FORGE Property Search. Do not list owner names. Never name a data vendor. A count-only question can still use search_leads.',
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The member\'s words, for example "10 duplexes in Lafayette, IN under $200k with 40%+ equity".' },
          location: { type: 'string', description: 'ZIP or City, ST. Omit when query already has it.' },
          lead_types: { type: 'array', items: { type: 'string' } },
          property_types: { type: 'array', items: { type: 'string' } },
          equity_min: { type: 'number' },
          equity_max: { type: 'number' },
          price_min: { type: 'number' },
          price_max: { type: 'number' },
          units: { type: 'number' },
        },
      },
    },
    {
      name: 'save_deals',
      description: 'Save one or more properties into this member\'s Deal CRM. Use only when they ask you to save, add, or track a property in the CRM. Does not email or text anyone.',
      input_schema: {
        type: 'object',
        properties: {
          address: { type: 'string' },
          deal_type: { type: 'string', enum: DEAL_TYPES },
          deals: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                address: { type: 'string' },
                deal_type: { type: 'string' },
                equity: { type: 'number' },
              },
            },
          },
        },
      },
    },
    {
      name: 'open_deal_analyzer',
      description: 'Open Deal Analyzer with purchase price, rent, rehab, and any FORGE Cast figures already discussed. Call valuations FORGE Cast. Say they are an estimate, not an appraisal. Do not send the member to an outside site. Do not start a new paid comp lookup.',
      input_schema: {
        type: 'object',
        properties: {
          address: { type: 'string' },
          tab: { type: 'string', description: 'wholesale, flip, rental, str, or multi.' },
          purchase_price: { type: 'number' },
          rent: { type: 'number' },
          rehab: { type: 'number' },
          arv: { type: 'number' },
          units: { type: 'number' },
          estimates: { type: 'boolean', description: 'True when arv or rent came from FORGE Cast.' },
        },
      },
    },
    {
      name: 'prep_loi',
      description: 'Draft an LOI or deal document inside FORGE for a property you are discussing. Buyer name, entity type, mailing address, signer, and the member\'s own contact email and phone are filled from Profile → My Entities. Pass entity_name only when the member named one of their saved entities. Leave buyer empty so the default entity is used. The member downloads it from chat or saves it on the deal. Do not email it to the seller. If they ask you to email the draft to themselves, use email_self. Never put their phone in a FORGE footer.',
      input_schema: {
        type: 'object',
        properties: {
          address: { type: 'string' },
          entity_name: { type: 'string', description: 'A saved buying-entity name, only when the member named one. Omit to use their default.' },
          buyer: { type: 'string', description: 'Only when they named a saved entity. Otherwise omit.' },
          seller: { type: 'string' },
          purchase_price: { type: 'number' },
          earnest: { type: 'number' },
          close_days: { type: 'number' },
          inspection_days: { type: 'number' },
          rent: { type: 'number' },
          rehab: { type: 'number' },
          arv: { type: 'number' },
        },
        required: ['address'],
      },
    },
    {
      name: 'navigate_forge',
      description: 'Move the member to one of their own FORGE pages. Pages: Dashboard, Property Search, Deal Analyzer, Deal CRM, Deal Network, Capital Radar, Lender Directory, Market Oracle, Document Vault, Education, Video Library, Coaching Replays, Live Coaching, Level Unlocks, Real Estate Lab, Marketing, My Profile, and My Entities. Video Library, Coaching Replays, and Live Coaching open Education on that section. My Entities opens this member\'s Profile on their buying entities. Pass location, plays, ptypes, emin, emax, tab, or section when that page can use them. Opening Marketing only shows the page so the member can review a campaign. It does not send mail or charge a card. Never open another member\'s data.',
      input_schema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          location: { type: 'string' },
          plays: { type: 'string' },
          ptypes: { type: 'string' },
          emin: { type: 'string' },
          emax: { type: 'string' },
          tab: { type: 'string' },
          section: { type: 'string', description: 'Education section (videos, coaching, live, lessons) or entities on Profile.' },
        },
        required: ['page'],
      },
    },
    {
      name: 'email_self',
      description: 'Email the signed-in member a clean recap at the email on their own FORGE account. Use when they say "email me that LOI", "email me a summary of those properties", or "send me this deal breakdown". Set audience to self. doc_type is loi, deal_summary, property_recap, or note. Write the recap in body. Set estimates true when the recap includes FORGE Cast comps or values, and say they are an estimate, not an appraisal. Never pass to, email, or email_to. Never email a seller, broker, agent, lender, or anyone except the member. If they ask you to email someone else, do not call this tool: tell them you will not email that person, and offer to draft the note or email the draft to the member so they can forward it.',
      input_schema: {
        type: 'object',
        properties: {
          audience: { type: 'string', enum: ['self'], description: 'Must be self. The server ignores any other recipient.' },
          doc_type: { type: 'string', enum: ['loi', 'deal_summary', 'property_recap', 'note'] },
          subject: { type: 'string' },
          body: { type: 'string', description: 'Plain-text recap. No phone number in a sign-off that looks like a FORGE footer.' },
          estimates: { type: 'boolean', description: 'True when body includes FORGE Cast comps or estimates.' },
        },
        required: ['audience', 'doc_type', 'subject', 'body'],
      },
    },
  ];

  return {
    AUTONAV_KEY: AUTONAV_KEY,
    HANDOFF_KEY: HANDOFF_KEY,
    TRANSFER_KEY: TRANSFER_KEY,
    CAST_DISCLAIMER: CAST_DISCLAIMER,
    OUTBOUND_REFUSAL: OUTBOUND_REFUSAL,
    THIRD_PARTY_EMAIL_REFUSAL: THIRD_PARTY_EMAIL_REFUSAL,
    DEAL_TYPES: DEAL_TYPES,
    BLOCKED_TOOLS: BLOCKED_TOOLS,
    PAGES: PAGES,
    MEMBER_ROUTES: MEMBER_ROUTES,
    tools: tools,
    isOperatorTool: function (name) {
      return tools.some(function (tool) { return tool.name === name; });
    },
    isBlockedTool: function (name) { return !!BLOCKED_TOOLS[name]; },
    parseQuery: parseQuery,
    parseSearchRequest: parseSearchRequest,
    searchQueryParams: searchQueryParams,
    applyPriceFilter: applyPriceFilter,
    withFromAris: withFromAris,
    searchTitle: searchTitle,
    searchHandoff: searchHandoff,
    handoffMatches: handoffMatches,
    analyzerTransfer: analyzerTransfer,
    normalizeDeals: normalizeDeals,
    loiDraft: loiDraft,
    resolveLoiBuyer: resolveLoiBuyer,
    normalizePageKey: normalizePageKey,
    buildNavigation: buildNavigation,
    actionCard: actionCard,
    renderActionCardHtml: renderActionCardHtml,
    thirdPartyEmail: thirdPartyEmail,
    wantsOutbound: wantsOutbound,
    refusalFor: refusalFor,
    modelView: modelView,
    extrasFromMessage: extrasFromMessage,
    autoNavigateEnabled: autoNavigateEnabled,
    setAutoNavigate: setAutoNavigate,
    navigationPlan: navigationPlan,
    applyClientEffects: applyClientEffects,
    loadSearchHandoff: loadSearchHandoff,
    redactVendors: redactVendors,
  };
});
