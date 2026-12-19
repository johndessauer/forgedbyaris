// Shared Property Search core for the web handler and the MCP connector.
//
// Count previews use Purchase=0 and never touch spend caps. Live searches
// purchase records through PropertyRadar, enforce the same daily/monthly
// caps as property-search.js, and fall back to the labeled demo dataset
// when PROPERTYRADAR_API_KEY is unset.

const { compileSearch, LEAD_CRITERIA } = require('./lead-criteria');
const spend = require('./property-search-spend');
const watchShared = require('../../../assets/js/property-watch-shared');
const loanRecords = require('./loan-records');

const PROPERTYRADAR_FIELDS = [
  'RadarID', 'Address', 'City', 'State', 'ZipFive',
  'Latitude', 'Longitude',
  'Owner', 'OwnerFirstName', 'OwnerLastName',
  'OwnerAddress', 'OwnerCity', 'OwnerState', 'OwnerZipFive',
  'isSameMailingOrExempt',
  'EquityPercent', 'AvailableEquity', 'AVM',
  'PType', 'Beds', 'Baths', 'SqFt', 'YearBuilt', 'LotSizeAcres', 'Stories',
  'Pool', 'GarageSize',
].concat(loanRecords.LOAN_EXPORT_FIELDS);

const SECOND_LOAN_FIELDS = new Set([
  'SecondDate', 'SecondTermInYears', 'SecondAmount', 'SecondLenderOriginal', 'SecondRate',
]);

const LIVE_UNAVAILABLE = 'Live data is temporarily unavailable, please try again shortly.';
const PROPERTYRADAR_API_BASE = 'https://api.propertyradar.com/v1';
const PAGE_SIZE = 25;

const DEMO_POINTS = [
  { addr: '412 W Joliet St, Crown Point, IN 46307', lat: 41.4235, lng: -87.3711, plays: ['prefore', 'zombie'], owner: 'M. Delgado', ownerFirstName: 'M.', ownerLastName: 'Delgado', equity: 89 },
  { addr: '2107 Delaware Pkwy, Crown Point, IN 46307', lat: 41.4102, lng: -87.3599, plays: ['taxdelinquent'], owner: 'R. Nowak', ownerFirstName: 'R.', ownerLastName: 'Nowak', equity: 34 },
  { addr: '9541 Randolph St, Crown Point, IN 46307', lat: 41.4310, lng: -87.3480, plays: ['prefore', 'vacant', 'zombie'], owner: 'Unknown', equity: 21 },
  { addr: '1188 S Court St, Crown Point, IN 46307', lat: 41.4050, lng: -87.3820, plays: ['absentee', 'bored', 'longterm', 'freeclear'], owner: 'J. Whitfield', ownerFirstName: 'J.', ownerLastName: 'Whitfield', equity: 58, mail: { address: '500 Mail St', city: 'Chicago', state: 'IL', zip: '60601' } },
  { addr: '733 N Main St, Crown Point, IN 46307', lat: 41.4278, lng: -87.3602, plays: ['prefore', 'highequity'], owner: 'T. Alvarez', ownerFirstName: 'T.', ownerLastName: 'Alvarez', equity: 112 },
  { addr: '5502 Broadway, Crown Point, IN 46307', lat: 41.4155, lng: -87.3455, plays: ['taxdelinquent', 'lowequity'], owner: 'S. Krueger', equity: 27 },
  { addr: '861 E 93rd Ave, Crown Point, IN 46307', lat: 41.4330, lng: -87.3750, plays: ['absentee', 'cashbuyer'], owner: 'D. Okafor', equity: 45 },
  { addr: '3390 Ross Township Rd, Crown Point, IN 46307', lat: 41.4400, lng: -87.3450, plays: ['highequity'], owner: 'L. Chen', equity: 158 },
  { addr: '2214 Franciscan Dr, Crown Point, IN 46307', lat: 41.4290, lng: -87.3550, plays: ['highequity', 'listing'], owner: 'P. Osei', equity: 141 },
  { addr: '77 N Court St, Crown Point, IN 46307', lat: 41.4120, lng: -87.3900, plays: ['probate', 'inherited'], owner: 'Estate of R. Hayes', equity: 16 },
  { addr: '990 E 101st Ave, Crown Point, IN 46307', lat: 41.4060, lng: -87.3400, plays: ['absentee', 'taxdelinquent', 'activeinvestor'], owner: 'K. Bianchi', equity: 52 },
  { addr: '1402 Taft St, Crown Point, IN 46307', lat: 41.4180, lng: -87.3660, plays: ['flipped'], owner: 'A. Berger', equity: 40 },
  { addr: '608 Maple Ln, Crown Point, IN 46307', lat: 41.4210, lng: -87.3520, plays: ['upsidedown'], owner: 'C. Walsh', equity: 8 },
  { addr: '77 N Grant St, Crown Point, IN 46307', lat: 41.4165, lng: -87.3780, plays: ['foreclosure'], owner: 'Lender REO', equity: 19 },
  { addr: '2550 E 93rd Ave, Crown Point, IN 46307', lat: 41.4340, lng: -87.3410, plays: ['foreactivity'], owner: 'M. Patel', equity: 33 },
  { addr: '15 S Main St, Crown Point, IN 46307', lat: 41.4144, lng: -87.3655, plays: ['divorce'], owner: 'J. and R. Cole', equity: 47 },
];

function pageOf(list, start, size) {
  const offset = Math.max(0, Number(start) || 0);
  const width = size == null ? PAGE_SIZE : Math.max(1, Number(size) || PAGE_SIZE);
  return list.slice(offset, offset + width);
}

function runtimeEnv(env) {
  return Object.assign({}, process.env, env || {});
}

function isLiveModeEnabled(env) {
  return !!runtimeEnv(env).PROPERTYRADAR_API_KEY;
}

function flagOrNull(value) {
  if (value === 0 || value === '0') return false;
  if (value === 1 || value === '1') return true;
  return null;
}

function mapRadarRecord(r, i, playIds) {
  const lat = r.Latitude ?? null;
  const lng = r.Longitude ?? null;
  const addressFull = [r.Address, r.City, r.State, r.ZipFive].filter(Boolean).join(', ');
  const sameMailing = flagOrNull(r.isSameMailingOrExempt);
  return {
    id: r.RadarID || `pr-${i}`,
    address: r.Address || 'Unknown address',
    lat,
    lng,
    playIds: Array.isArray(playIds) ? playIds : ['prefore'],
    owner: r.Owner || [r.OwnerFirstName, r.OwnerLastName].filter(Boolean).join(' ') || null,
    ownerFirstName: r.OwnerFirstName || null,
    ownerLastName: r.OwnerLastName || null,
    equity: r.AvailableEquity != null ? Math.round(r.AvailableEquity / 1000) : null,
    avm: r.AVM != null && r.AVM !== '' && Number.isFinite(Number(r.AVM)) ? Number(r.AVM) : null,
    details: {
      city: r.City || null,
      state: r.State || null,
      zip: r.ZipFive || null,
      ownerFirstName: r.OwnerFirstName || null,
      ownerLastName: r.OwnerLastName || null,
      ownerAddress: r.OwnerAddress || null,
      ownerCity: r.OwnerCity || null,
      ownerState: r.OwnerState || null,
      ownerZip: r.OwnerZipFive || null,
      absenteeMail: sameMailing === false ? true : (sameMailing === true ? false : null),
      propertyType: r.PType || null,
      beds: r.Beds ?? null,
      baths: r.Baths ?? null,
      sqft: r.SqFt ?? null,
      yearBuilt: r.YearBuilt ?? null,
      lotSizeAcres: r.LotSizeAcres ?? null,
      stories: r.Stories ?? null,
      pool: r.Pool === true || r.Pool === 1 ? true : (r.Pool === false || r.Pool === 0 ? false : null),
      garageSize: r.GarageSize ?? null,
      sample: false,
      loans: loanRecords.loansFromRadar(r),
    },
    mapUrl: buildMapUrl(lat, lng),
    zillowUrl: buildZillowUrl(addressFull),
  };
}

function buildDemoResults(playIds) {
  const wanted = playIds.length ? playIds : null;
  return DEMO_POINTS
    .filter(p => !wanted || wanted.every(pl => p.plays.includes(pl)))
    .map((p, i) => ({
      id: 'demo-' + i,
      address: p.addr,
      lat: p.lat,
      lng: p.lng,
      playIds: p.plays,
      owner: p.owner,
      ownerFirstName: p.ownerFirstName || null,
      ownerLastName: p.ownerLastName || null,
      equity: p.equity,
      details: Object.assign({
        sample: true,
        loans: null,
        ownerFirstName: p.ownerFirstName || null,
        ownerLastName: p.ownerLastName || null,
      }, p.mail ? {
        ownerAddress: p.mail.address,
        ownerCity: p.mail.city,
        ownerState: p.mail.state,
        ownerZip: p.mail.zip,
        absenteeMail: true,
      } : {}),
      mapUrl: buildMapUrl(p.lat, p.lng),
      zillowUrl: buildZillowUrl(p.addr),
    }));
}

function buildMapUrl(lat, lng) {
  if (lat == null || lng == null) return null;
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

function buildZillowUrl(addressFull) {
  if (!addressFull || !addressFull.trim()) return null;
  const slug = addressFull.trim().replace(/,/g, '').replace(/\s+/g, '-');
  return `https://www.zillow.com/homes/${encodeURIComponent(slug)}_rb/`;
}

function purchaseFields(includeSecondLoans) {
  if (includeSecondLoans) return PROPERTYRADAR_FIELDS;
  return PROPERTYRADAR_FIELDS.filter((name) => !SECOND_LOAN_FIELDS.has(name));
}

function logRadarFailure(err, env) {
  const status = err && Number.isInteger(err.status) ? err.status : 'network';
  let text = '';
  if (err && err.body != null && String(err.body) !== '') text = String(err.body);
  else if (err && err.message) text = String(err.message);
  const key = (env || process.env).PROPERTYRADAR_API_KEY;
  if (key) text = text.split(key).join('[redacted]');
  text = text.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
  text = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  console.error('PropertyRadar request failed', status, text);
}

function radarHttpError(status, body) {
  const error = new Error('PropertyRadar API error ' + status);
  error.status = status;
  error.body = body || '';
  return error;
}

function liveUnavailable(compiled) {
  return {
    results: [],
    total: 0,
    demo: false,
    liveError: LIVE_UNAVAILABLE,
    link: compiled.link,
  };
}

async function searchPropertyRadar(criteria, playIds, start, options) {
  const opts = options || {};
  const env = runtimeEnv(opts.env);
  const fetchImpl = opts.fetch || fetch;
  const qs = new URLSearchParams({
    Purchase: opts.purchase ? '1' : '0',
    Limit: String(opts.limit),
    Start: String(start || 0),
  });
  if (opts.purchase) qs.set('Fields', (opts.fields || PROPERTYRADAR_FIELDS).join(','));

  const resp = await fetchImpl(`${PROPERTYRADAR_API_BASE}/properties?${qs.toString()}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.PROPERTYRADAR_API_KEY}`,
    },
    body: JSON.stringify({
      Criteria: criteria,
    }),
  });

  if (!resp.ok) {
    const text = typeof resp.text === 'function' ? await resp.text().catch(() => '') : '';
    throw radarHttpError(resp.status, text);
  }

  const data = await resp.json();
  if (!opts.purchase) {
    return { total: data.totalResultCount ?? 0, results: [] };
  }
  const rawResults = data.results || [];
  const mapped = rawResults.map((r, i) => mapRadarRecord(r, i, playIds));
  return {
    results: mapped,
    total: data.totalResultCount ?? mapped.length,
  };
}

function retryWithoutSecondLoans(err) {
  return !!err && (err.status === 400 || err.status === 403);
}

async function purchaseRecords(criteria, playIds, start, limit, deps) {
  const options = deps || {};
  try {
    return await searchPropertyRadar(criteria, playIds, start, {
      purchase: true,
      limit,
      fields: purchaseFields(true),
      env: options.env,
      fetch: options.fetch,
    });
  } catch (err) {
    logRadarFailure(err, options.env);
    if (!retryWithoutSecondLoans(err)) throw err;
    try {
      return await searchPropertyRadar(criteria, playIds, start, {
        purchase: true,
        limit,
        fields: purchaseFields(false),
        env: options.env,
        fetch: options.fetch,
      });
    } catch (retryErr) {
      logRadarFailure(retryErr, options.env);
      throw retryErr;
    }
  }
}

function countPayload(compiled, count, demo, liveError) {
  const body = {
    count,
    demo,
    location: compiled.location,
    leadTypes: compiled.leadTypes,
    approximate: compiled.approximate,
    link: compiled.link,
    propertyTypes: compiled.propertyTypes,
    propertyMode: compiled.propertyMode,
    match: compiled.match,
  };
  if (liveError) body.liveError = liveError;
  return body;
}

function searchParams(params) {
  const source = params || {};
  return {
    location: source.location,
    plays: source.plays,
    ptypes: source.ptypes,
    pmode: source.pmode,
    match: source.match,
    emin: source.emin,
    emax: source.emax,
    open: source.open,
    avmin: source.avmin,
    avmax: source.avmax,
  };
}

function searchCaps(env) {
  const source = runtimeEnv(env);
  const caps = spend.capsFromEnv(source);
  const reserve = watchShared.alertReserveFromEnv(source);
  return {
    daily: caps.daily,
    monthly: watchShared.searchMonthlyCap(caps.monthly, reserve),
  };
}

async function openSpend(memberId, env) {
  const caps = searchCaps(env);
  const now = new Date();
  let store = spend.openStore();
  try {
    const status = await spend.inspect(store, memberId, now, caps);
    return { store, status, now, caps };
  } catch (err) {
    if (!spend.isStoreUnavailable(err)) throw err;
    console.error('Property search spend store unavailable, using in-memory counters:', err.message);
    store = spend.memoryStore();
    const status = await spend.inspect(store, memberId, now, caps);
    return { store, status, now, caps };
  }
}

function publicCount(preview) {
  const body = {
    count: preview.count,
    demo: preview.demo,
    location: preview.location,
    leadTypes: preview.leadTypes,
    approximate: preview.approximate,
    link: preview.link,
    propertyTypes: preview.propertyTypes,
    propertyMode: preview.propertyMode,
    match: preview.match,
  };
  if (preview.liveError) body.liveError = preview.liveError;
  return body;
}

async function previewCount(params, deps) {
  const compiled = compileSearch(searchParams(params || {}));
  if (compiled.error) return { ok: false, status: compiled.status || 400, error: compiled.error };
  const env = runtimeEnv(deps && deps.env);
  const live = deps && Object.prototype.hasOwnProperty.call(deps, 'live') ? !!deps.live : isLiveModeEnabled(env);
  if (!live) {
    return Object.assign({ ok: true, billed: false }, countPayload(compiled, buildDemoResults(compiled.playIds).length, true));
  }
  const search = (deps && deps.search) || ((criteria, playIds, start, opts) => searchPropertyRadar(criteria, playIds, start, Object.assign({}, opts, {
    env,
    fetch: deps && deps.fetch,
  })));
  try {
    const preview = await search(compiled.criteria, compiled.playIds, 0, { purchase: false, limit: 1 });
    return Object.assign({ ok: true, billed: false }, countPayload(compiled, preview.total, false));
  } catch (err) {
    logRadarFailure(err, env);
    return Object.assign({ ok: true, billed: false }, countPayload(compiled, null, false, LIVE_UNAVAILABLE));
  }
}

function quotaFromGuard(guard) {
  if (!guard || !guard.status || !guard.caps) return null;
  return {
    dailyLimit: guard.caps.daily,
    dailyUsed: guard.status.dailyUsed,
    dailyRemaining: Math.max(0, guard.caps.daily - guard.status.dailyUsed),
    monthlyLimit: guard.caps.monthly,
    monthlyUsed: guard.status.monthlyUsed,
    monthlyRemaining: Math.max(0, guard.caps.monthly - guard.status.monthlyUsed),
    room: guard.status.room,
  };
}

async function recordSpend(guard, memberId, count) {
  if (!guard || !count) return;
  try {
    await spend.record(guard.store, memberId, count, guard.now);
  } catch (err) {
    console.error('Property search spend record failed after purchase:', err);
  }
}

// Web Property Search page: always requests up to PAGE_SIZE records,
// limited by remaining cap room. Behavior matches the previous handler.
async function runWebSearch(memberId, params, start, deps) {
  const compiled = compileSearch(searchParams(params || {}));
  if (compiled.error) return { ok: false, status: compiled.status || 400, error: compiled.error };
  const env = runtimeEnv(deps && deps.env);
  const live = deps && Object.prototype.hasOwnProperty.call(deps, 'live') ? !!deps.live : isLiveModeEnabled(env);
  const offset = Math.max(0, parseInt(start, 10) || 0);

  if (!live) {
    const demoResults = buildDemoResults(compiled.playIds);
    return {
      ok: true,
      results: pageOf(demoResults, offset),
      total: demoResults.length,
      demo: true,
      link: compiled.link,
    };
  }

  let guard;
  try {
    guard = (deps && deps.openSpend) ? await deps.openSpend(memberId) : await openSpend(memberId, env);
  } catch (err) {
    console.error('Property search spend check failed:', err);
    return { ok: false, status: 503, error: 'Property Search is temporarily unavailable. Try again in a moment.' };
  }
  if (guard.status.blocked) return { ok: false, status: 429, error: guard.status.blocked.message };

  try {
    const purchase = (deps && deps.purchaseRecords) || purchaseRecords;
    const { results, total } = await purchase(
      compiled.criteria,
      compiled.playIds,
      offset,
      Math.min(PAGE_SIZE, guard.status.room),
      { env, fetch: deps && deps.fetch }
    );
    await recordSpend(guard, memberId, results.length);
    return { ok: true, results, total, demo: false, link: compiled.link };
  } catch (err) {
    return Object.assign({ ok: true }, liveUnavailable(compiled));
  }
}

function clampSearchLimit(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 10;
  return Math.max(1, Math.min(PAGE_SIZE, Math.floor(n)));
}

function clampStart(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function parseAvmBound(value, field) {
  if (value == null || value === '') return { value: null };
  const n = Number(value);
  if (!Number.isFinite(n)) return { error: field + ' has to be a number.' };
  if (n < 0) return { error: field + ' cannot be negative.' };
  return { value: n };
}

function avmFetchLimit(limit) {
  return Math.min(PAGE_SIZE, Math.max(limit * 3, 15));
}

function matchesAvm(row, minAvm, maxAvm) {
  if (minAvm == null && maxAvm == null) return true;
  if (row.avm == null || !Number.isFinite(Number(row.avm))) return false;
  const avm = Number(row.avm);
  if (minAvm != null && avm < minAvm) return false;
  if (maxAvm != null && avm > maxAvm) return false;
  return true;
}

function presentMcpProperty(row) {
  const details = row && row.details && typeof row.details === 'object' ? row.details : {};
  const mailing = [details.ownerAddress, details.ownerCity, details.ownerState, details.ownerZip].filter(Boolean).join(', ');
  return {
    id: row.id,
    address: row.address || null,
    city: details.city || null,
    state: details.state || null,
    zip: details.zip || null,
    owner: row.owner || null,
    owner_mailing: mailing || null,
    avm: row.avm == null ? null : row.avm,
    equity_thousands: row.equity == null ? null : row.equity,
    play_ids: Array.isArray(row.playIds) ? row.playIds : [],
    property_type: details.propertyType || null,
    beds: details.beds == null ? null : details.beds,
    baths: details.baths == null ? null : details.baths,
    sqft: details.sqft == null ? null : details.sqft,
    year_built: details.yearBuilt == null ? null : details.yearBuilt,
    loans: details.loans || null,
    zillow_url: row.zillowUrl || null,
    map_url: row.mapUrl || null,
  };
}

function mcpFilterParams(input) {
  const source = input || {};
  const plays = source.plays;
  const propertyTypes = source.property_types != null ? source.property_types : source.ptypes;
  const propertyMode = source.property_mode != null ? source.property_mode : source.pmode;
  const equityMin = source.equity_min != null ? source.equity_min : source.emin;
  const equityMax = source.equity_max != null ? source.equity_max : source.emax;
  const playList = Array.isArray(plays) ? plays : plays;
  const hasPlays = Array.isArray(playList) ? playList.length > 0 : !!(playList && String(playList).trim());
  return {
    location: source.location,
    plays: playList,
    ptypes: propertyTypes,
    pmode: propertyMode,
    match: source.match,
    emin: equityMin,
    emax: equityMax,
    open: hasPlays ? source.open : '1',
    avmin: source.min_avm != null ? source.min_avm : source.avmin,
    avmax: source.max_avm != null ? source.max_avm : source.avmax,
  };
}

function filtersApplied(compiled, extras) {
  return {
    location: compiled.location,
    plays: compiled.playIds,
    property_types: compiled.propertyTypes,
    property_mode: compiled.propertyMode,
    match: compiled.match,
    equity_min: extras && extras.equityMin != null ? extras.equityMin : null,
    equity_max: extras && extras.equityMax != null ? extras.equityMax : null,
    min_avm: extras && extras.minAvm != null ? extras.minAvm : null,
    max_avm: extras && extras.maxAvm != null ? extras.maxAvm : null,
    lead_types: compiled.leadTypes,
  };
}

async function runMemberCount(params, deps) {
  const mapped = mcpFilterParams(params);
  if (!String(mapped.location || '').trim()) {
    return { ok: false, status: 400, error: 'location is required.' };
  }
  const preview = await previewCount(mapped, deps);
  if (!preview.ok) return preview;
  const compiled = compileSearch(searchParams(mapped));
  return {
    ok: true,
    count: preview.count,
    demo: !!preview.demo,
    lead_types: preview.leadTypes,
    filters_applied: compiled.error ? null : filtersApplied(compiled, {
      equityMin: mapped.emin,
      equityMax: mapped.emax,
    }),
    forge_search_url: preview.link,
    liveError: preview.liveError || null,
    billed: false,
  };
}

async function runMemberSearch(memberId, params, deps) {
  const mapped = mcpFilterParams(params);
  if (!String(mapped.location || '').trim()) {
    return { ok: false, status: 400, error: 'location is required.' };
  }
  const compiled = compileSearch(searchParams(mapped));
  if (compiled.error) return { ok: false, status: compiled.status || 400, error: compiled.error };

  const limit = clampSearchLimit(params && params.limit);
  const start = clampStart(params && params.start);
  const minAvm = parseAvmBound(params && (params.min_avm != null ? params.min_avm : params.avmin), 'min_avm');
  if (minAvm.error) return { ok: false, status: 400, error: minAvm.error };
  const maxAvm = parseAvmBound(params && (params.max_avm != null ? params.max_avm : params.avmax), 'max_avm');
  if (maxAvm.error) return { ok: false, status: 400, error: maxAvm.error };
  if (minAvm.value != null && maxAvm.value != null && minAvm.value > maxAvm.value) {
    return { ok: false, status: 400, error: 'min_avm cannot be higher than max_avm.' };
  }
  const avmFilter = minAvm.value != null || maxAvm.value != null;
  const env = runtimeEnv(deps && deps.env);
  const live = deps && Object.prototype.hasOwnProperty.call(deps, 'live') ? !!deps.live : isLiveModeEnabled(env);

  if (!live) {
    const demoResults = buildDemoResults(compiled.playIds);
    const windowed = demoResults.slice(start);
    const fetched = avmFilter ? windowed.slice(0, avmFetchLimit(limit)) : windowed.slice(0, limit);
    const matched = fetched.filter((row) => matchesAvm(row, minAvm.value, maxAvm.value));
    const returned = matched.slice(0, limit).map(presentMcpProperty);
    return {
      ok: true,
      properties: returned,
      total: demoResults.length,
      fetched_count: fetched.length,
      matched_count: matched.length,
      returned_count: returned.length,
      demo: true,
      billed: false,
      filters_applied: filtersApplied(compiled, {
        equityMin: mapped.emin,
        equityMax: mapped.emax,
        minAvm: minAvm.value,
        maxAvm: maxAvm.value,
      }),
      forge_search_url: compiled.link,
      quota: null,
    };
  }

  let guard;
  try {
    guard = (deps && deps.openSpend) ? await deps.openSpend(memberId) : await openSpend(memberId, env);
  } catch (err) {
    console.error('Property search spend check failed:', err);
    return { ok: false, status: 503, error: 'Property Search is temporarily unavailable. Try again in a moment.', code: 'unavailable' };
  }
  if (guard.status.blocked) {
    return {
      ok: false,
      status: 429,
      error: guard.status.blocked.message,
      code: 'spend_cap',
      quota: quotaFromGuard(guard),
    };
  }

  const requested = avmFilter ? avmFetchLimit(limit) : limit;
  const purchaseLimit = Math.min(PAGE_SIZE, requested, guard.status.room);
  if (purchaseLimit <= 0) {
    return {
      ok: false,
      status: 429,
      error: (guard.status.blocked && guard.status.blocked.message) || spend.dailyMessage(guard.caps.daily),
      code: 'spend_cap',
      quota: quotaFromGuard(guard),
    };
  }

  try {
    const purchase = (deps && deps.purchaseRecords) || purchaseRecords;
    const { results, total } = await purchase(
      compiled.criteria,
      compiled.playIds,
      start,
      purchaseLimit,
      { env, fetch: deps && deps.fetch }
    );
    await recordSpend(guard, memberId, results.length);
    const matched = results.filter((row) => matchesAvm(row, minAvm.value, maxAvm.value));
    const returned = matched.slice(0, limit).map(presentMcpProperty);
    let quota = quotaFromGuard(guard);
    try {
      const after = await spend.inspect(guard.store, memberId, guard.now, guard.caps);
      quota = quotaFromGuard({ status: after, caps: guard.caps });
    } catch (err) {
      quota = quotaFromGuard(guard);
    }
    return {
      ok: true,
      properties: returned,
      total,
      fetched_count: results.length,
      matched_count: matched.length,
      returned_count: returned.length,
      demo: false,
      billed: results.length > 0,
      filters_applied: filtersApplied(compiled, {
        equityMin: mapped.emin,
        equityMax: mapped.emax,
        minAvm: minAvm.value,
        maxAvm: maxAvm.value,
      }),
      forge_search_url: compiled.link,
      quota,
    };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: LIVE_UNAVAILABLE,
      code: 'unavailable',
    };
  }
}

module.exports = {
  PAGE_SIZE,
  PROPERTYRADAR_FIELDS,
  LEAD_CRITERIA,
  LIVE_UNAVAILABLE,
  DEMO_POINTS,
  pageOf,
  isLiveModeEnabled,
  mapRadarRecord,
  buildDemoResults,
  searchPropertyRadar,
  purchaseRecords,
  searchParams,
  searchCaps,
  openSpend,
  previewCount,
  publicCount,
  runWebSearch,
  runMemberCount,
  runMemberSearch,
  presentMcpProperty,
  mcpFilterParams,
  clampSearchLimit,
  liveUnavailable,
};
