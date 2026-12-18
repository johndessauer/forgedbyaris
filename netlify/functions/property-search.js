// netlify/functions/property-search.js
//
// Property Search backend — PropertyRadar-backed motivated-seller lead finder.
//
// Real-data mode requires PROPERTYRADAR_API_KEY as a Netlify environment
// variable (set on the paid-tier account). Until that key is set, every
// search request falls back to a small, clearly-labeled demo dataset
// (`demo: true` in the response) so the page renders and is clickable
// end-to-end before the key is configured.
//
// CONFIRMED against a real live PropertyRadar account and a real returned
// record (Sept 22, 2026): base URL, endpoint path, auth scheme, the
// Criteria array format, Purchase/Fields as query params (not JSON body
// fields), the DefaultState/ZipFive criteria names, and every response
// field mapped below (RadarID, Address, City, State, ZipFive, Latitude,
// Longitude, Owner/OwnerFirstName/OwnerLastName, EquityPercent,
// AvailableEquity, AVM). Purchase=0 is confirmed to return totalResultCount
// (a real match count) but never actual records (resultCount/results are
// always 0/empty) — real data requires Purchase=1, which bills per record
// but this account carries a free allotment (quantityFreeRemaining) that
// has absorbed every test so far at $0 cost.
//
// Still unverified live: whether 'City' alone (no state) actually narrows
// results. Every real-data test so far used a zip and took the ZipFive branch.
// Multiple Criteria objects are ANDed (documented on the criteria guide).
// Values inside one criterion are ORed. There is no cross-criterion OR.
//
// Routes:
//   GET  ?action=search&location=&plays=&ptypes=&pmode=&match=&emin=&emax=&start=
//        -> { results: [...], total, demo }   Purchase=1, page of 25, spend-capped
//   GET  ?action=count&location=&plays=&ptypes=&pmode=&match=&emin=&emax=
//        -> { count, link, demo, leadTypes }  Purchase=0, no records, no cap charge
//   GET  ?action=list
//        -> { leads: [...] }  (this member's saved leads)
//   POST { action: 'save', leadId, address, playId, lat, lng, owner, equity }
//        -> { saved: true }
//   POST { action: 'delete', id }
//        -> { deleted: true }

const { enforceMembership } = require('./_Lib/membership');
const { supabase } = require('./_Lib/supabase-client');
const { json, preflight } = require('./_Lib/http');
const { compileSearch, labelFor, LEAD_CRITERIA } = require('./_Lib/lead-criteria');
const spend = require('./_Lib/property-search-spend');
const watchShared = require('../../assets/js/property-watch-shared');
const loanRecords = require('./_Lib/loan-records');

// Fields requested from PropertyRadar on every live search. Names confirmed
// against PropertyRadar's Properties response schema (Sept 2026).
const PROPERTYRADAR_FIELDS = [
  'RadarID', 'Address', 'City', 'State', 'ZipFive',
  'Latitude', 'Longitude',
  'Owner', 'OwnerFirstName', 'OwnerLastName',
  'OwnerAddress', 'OwnerCity', 'OwnerState', 'OwnerZipFive',
  'isSameMailingOrExempt',
  'EquityPercent', 'AvailableEquity', 'AVM',
  // Property characteristics added Sept 22, 2026. Field names below are
  // NOT yet confirmed against a real payload (everything above this line
  // was speculative too, until it was tested) — treat the first live
  // search after this ships as the verification step, same as before.
  'PType', 'Beds', 'Baths', 'SqFt', 'YearBuilt', 'LotSizeAcres', 'Stories',
  'Pool', 'GarageSize',
  // Loan and lien scalars. Same Purchase=1 export, same per-property
  // charge: one field or fifty is still one export. Transactions is not
  // here — that history is a separate pay-per-record endpoint billed per
  // transaction, and the docs do not keep it inside this one export.
  // Do not backfill these with GET /properties/{RadarID}. That purchases
  // the RadarID again. Older saved leads simply have no loans object.
].concat(loanRecords.LOAN_EXPORT_FIELDS);

// Documented second-loan ids. Dropped only on a 400 retry. First-loan
// fields stay on that retry.
const SECOND_LOAN_FIELDS = new Set([
  'SecondDate', 'SecondTermInYears', 'SecondAmount', 'SecondLenderOriginal', 'SecondRate',
]);

const LIVE_UNAVAILABLE = 'Live data is temporarily unavailable, please try again shortly.';

const PROPERTYRADAR_API_BASE = 'https://api.propertyradar.com/v1'; // Confirmed correct: PropertyRadar's endpoint reference documents POST /v1/properties off base https://api.propertyradar.com

// Production page size. John capped each purchase at 25 records
// (Sept 22, 2026). "Load 25 More" requests the next window with Start.
const PAGE_SIZE = 25;

function pageOf(list, start) {
  const offset = Math.max(0, Number(start) || 0);
  return list.slice(offset, offset + PAGE_SIZE);
}

function isLiveModeEnabled() {
  return !!process.env.PROPERTYRADAR_API_KEY;
}

// --- Demo fallback data (used until a real API key is configured) ---
// `plays` is an array, not a single value — a property can genuinely satisfy
// more than one lead type at once (e.g. a pre-foreclosure that's also
// high-equity, or a vacant property that's also pre-foreclosure), and the
// UI now surfaces every matching tag instead of forcing one bucket per lead.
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

function flagOrNull(value) {
  if (value === 0 || value === '0') return false;
  if (value === 1 || value === '1') return true;
  return null;
}

// One search row. Property city/state/ZIP stay on the card. Owner mailing
// fields are kept beside them so Marketing can mail an absentee owner at
// the mailing address when the county has one.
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
  // An empty list means no lead-type filter (operator open search).
  // A named list still has to match every requested type.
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

// "Pics" — PropertyRadar has no photo/image data in its API or product
// (confirmed against its own docs), and a Google Street View Static API
// integration would require a brand-new user-provided credential. Simplest
// no-new-credential option: plain link-outs built from data we already
// have. No extra API call, no extra cost, no double-billing risk.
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

// Status plus a short body. The key is never written, even if the upstream
// body echoes it.
function logRadarFailure(err) {
  const status = err && Number.isInteger(err.status) ? err.status : 'network';
  let text = '';
  if (err && err.body != null && String(err.body) !== '') text = String(err.body);
  else if (err && err.message) text = String(err.message);
  const key = process.env.PROPERTYRADAR_API_KEY;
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

// --- Real PropertyRadar call ---
// purchase=false is the count preview (Purchase=0): totalResultCount, no
// records, no charge. purchase=true buys up to `limit` records.
async function searchPropertyRadar(criteria, playIds, start, { purchase, limit, fields }) {
  // CONFIRMED live (Sept 22, 2026 real API response): PropertyRadar rejects
  // Purchase/Fields as JSON body fields — they must be URL query params.
  // Criteria stays in the JSON body.
  //
  // Purchase=1 is required to get actual property records back (Purchase=0
  // only ever returns a count/cost preview — confirmed via a live test that
  // showed totalResultCount:22363 with resultCount/totalCost stuck at 0).
  // PropertyRadar bills per record returned and it's non-refundable, though
  // this account has a free allotment (quantityFreeRemaining) that has
  // covered every record returned so far at $0 cost. Limit=25 is the
  // production cap John set (Sept 22, 2026). The spend safeguard can lower
  // Limit further so a page cannot cross the daily or monthly cap.
  //
  // Start is CONFIRMED against PropertyRadar's own live API reference docs
  // (developers.propertyradar.com, Sept 22, 2026): "Offset from which to
  // begin returning records. Used for paging." Powers the "Load 25 more"
  // button — each additional page is its own Purchase=1 batch.
  const qs = new URLSearchParams({
    Purchase: purchase ? '1' : '0',
    Limit: String(limit),
    Start: String(start || 0),
  });
  if (purchase) qs.set('Fields', (fields || PROPERTYRADAR_FIELDS).join(','));

  const resp = await fetch(`${PROPERTYRADAR_API_BASE}/properties?${qs.toString()}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.PROPERTYRADAR_API_KEY}`,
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
  if (!purchase) {
    return { total: data.totalResultCount ?? 0, results: [] };
  }
  const rawResults = data.results || [];

  // Criteria are ANDed, so each returned property matches every requested
  // lead type. The cards show those requested tags. A single response does
  // not say which extra, unrequested types the property would also match.
  const mapped = rawResults.map((r, i) => mapRadarRecord(r, i, playIds));

  return {
    results: mapped,
    // totalResultCount is the real total match count for this Criteria —
    // independent of how many records were actually purchased in this call.
    // Falls back to what we got back if the field is ever missing, so
    // "Load more" just quietly has nothing further to offer.
    total: data.totalResultCount ?? mapped.length,
  };
}

// The documented second-loan ids go out on the first purchase. A 400
// (rejected field) or 403 (feature not on this account) is retried once
// without those ids. First-loan fields stay. 401, 402, 429, and 500
// are not retried.
function retryWithoutSecondLoans(err) {
  return !!err && (err.status === 400 || err.status === 403);
}

async function purchaseRecords(criteria, playIds, start, limit) {
  try {
    return await searchPropertyRadar(criteria, playIds, start, {
      purchase: true,
      limit,
      fields: purchaseFields(true),
    });
  } catch (err) {
    logRadarFailure(err);
    if (!retryWithoutSecondLoans(err)) throw err;
    try {
      return await searchPropertyRadar(criteria, playIds, start, {
        purchase: true,
        limit,
        fields: purchaseFields(false),
      });
    } catch (retryErr) {
      logRadarFailure(retryErr);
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
  return {
    location: params.location,
    plays: params.plays,
    ptypes: params.ptypes,
    pmode: params.pmode,
    match: params.match,
    emin: params.emin,
    emax: params.emax,
    open: params.open,
    avmin: params.avmin,
    avmax: params.avmax,
  };
}

// Room left under the daily member cap and the monthly global cap.
// A missing blob context (unit tests, local node) uses in-memory counters.
// The monthly site cap stays 5,000. Alerts keep a reserve (default 2,000)
// in their own counter. Search can only spend what is left, so a watch
// run cannot eat the records Property Search still has, and a search
// cannot eat the alert reserve. The per-member daily cap is unchanged.
function searchCaps(env) {
  const source = env || process.env;
  const caps = spend.capsFromEnv(source);
  const reserve = watchShared.alertReserveFromEnv(source);
  return {
    daily: caps.daily,
    monthly: watchShared.searchMonthlyCap(caps.monthly, reserve),
  };
}

async function openSpend(memberId) {
  const caps = searchCaps(process.env);
  const now = new Date();
  let store = spend.openStore();
  try {
    const status = await spend.inspect(store, memberId, now, caps);
    return { store, status, now };
  } catch (err) {
    if (!spend.isStoreUnavailable(err)) throw err;
    console.error('Property search spend store unavailable, using in-memory counters:', err.message);
    store = spend.memoryStore();
    const status = await spend.inspect(store, memberId, now, caps);
    return { store, status, now };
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

// Purchase=0 only. MCP and the count action both come through here so a
// match-count cannot buy records.
async function previewCount(params, deps) {
  const compiled = compileSearch(searchParams(params || {}));
  if (compiled.error) return { ok: false, status: compiled.status || 400, error: compiled.error };
  const live = deps && Object.prototype.hasOwnProperty.call(deps, 'live') ? !!deps.live : isLiveModeEnabled();
  if (!live) {
    return Object.assign({ ok: true, billed: false }, countPayload(compiled, buildDemoResults(compiled.playIds).length, true));
  }
  const search = (deps && deps.search) || searchPropertyRadar;
  try {
    const preview = await search(compiled.criteria, compiled.playIds, 0, { purchase: false, limit: 1 });
    return Object.assign({ ok: true, billed: false }, countPayload(compiled, preview.total, false));
  } catch (err) {
    logRadarFailure(err);
    return Object.assign({ ok: true, billed: false }, countPayload(compiled, null, false, LIVE_UNAVAILABLE));
  }
}

exports.mapRadarRecord = mapRadarRecord;
exports.PROPERTYRADAR_FIELDS = PROPERTYRADAR_FIELDS;
exports.searchCaps = searchCaps;
exports.previewCount = previewCount;
exports.publicCount = publicCount;
exports.handler = async function (event, context) {
  if (event.httpMethod === 'OPTIONS') return preflight();

  const gate = await enforceMembership(event);
  if (gate.response) return gate.response;
  const memberId = gate.access.memberId;

  try {
    if (event.httpMethod === 'GET') {
      const params = event.queryStringParameters || {};
      const action = params.action;

      if (action === 'search' || action === 'count') {
        const compiled = compileSearch(searchParams(params));
        if (compiled.error) return json(compiled.status || 400, { error: compiled.error });
        // Offset for "Load 25 more" — 0 on the first page of a search.
        // Count previews ignore it. Purchase=0 does not buy records.
        const start = Math.max(0, parseInt(params.start, 10) || 0);

        if (action === 'count') {
          const preview = await previewCount(params);
          if (!preview.ok) return json(preview.status || 400, { error: preview.error });
          return json(200, publicCount(preview));
        }

        if (!isLiveModeEnabled()) {
          const demoResults = buildDemoResults(compiled.playIds);
          // Same Start window as a live search, so a later page cannot
          // append the rows the first page already returned.
          return json(200, { results: pageOf(demoResults, start), total: demoResults.length, demo: true, link: compiled.link });
        }

        let guard;
        try {
          guard = await openSpend(memberId);
        } catch (err) {
          console.error('Property search spend check failed:', err);
          return json(503, { error: 'Property Search is temporarily unavailable. Try again in a moment.' });
        }
        if (guard.status.blocked) return json(429, { error: guard.status.blocked.message });

        try {
          const { results, total } = await purchaseRecords(
            compiled.criteria,
            compiled.playIds,
            start,
            Math.min(PAGE_SIZE, guard.status.room)
          );
          try {
            await spend.record(guard.store, memberId, results.length, guard.now);
          } catch (err) {
            // The records were already purchased. Losing the counter write
            // must not hide them from the member.
            console.error('Property search spend record failed after purchase:', err);
          }
          return json(200, { results, total, demo: false, link: compiled.link });
        } catch (err) {
          return json(200, liveUnavailable(compiled));
        }
      }

      if (action === 'list') {
        const { data, error } = await supabase
          .from('property_search_saves')
          .select('*')
          .eq('memberstack_id', memberId)
          .order('created_at', { ascending: false });
        if (error) throw error;
        return json(200, { leads: data || [] });
      }

      return json(400, { error: 'Unknown action' });
    }

    if (event.httpMethod === 'POST') {
      const payload = JSON.parse(event.body || '{}');

      if (payload.action === 'save') {
        const { leadId, address, playIds, lat, lng, owner, equity, details } = payload;
        if (!leadId) return json(400, { error: 'leadId is required' });
        const savedDetails = Object.assign({}, details || {});
        if (payload.ownerFirstName) savedDetails.ownerFirstName = payload.ownerFirstName;
        if (payload.ownerLastName) savedDetails.ownerLastName = payload.ownerLastName;
        // Loan facts stay in the existing details JSON. Drop anything that
        // is not one of the mapped scalars (no transaction dump, no vendor URL).
        if (Object.prototype.hasOwnProperty.call(savedDetails, 'loans')) {
          savedDetails.loans = loanRecords.loansFromStored(savedDetails.loans);
        }
        if (Object.prototype.hasOwnProperty.call(savedDetails, 'sample')) {
          savedDetails.sample = savedDetails.sample === true;
        }

        // play_id is a single text column (see add-property-search-saves-table.sql)
        // but a lead can now carry more than one matching tag — flatten to a
        // comma-joined string (e.g. "prefore,highequity") rather than losing
        // every tag past the first. Revisit if this ever needs to be queried
        // by individual tag.
        const playIdValue = Array.isArray(playIds) ? playIds.join(',') : (playIds || null);

        const { data, error } = await supabase
          .from('property_search_saves')
          .insert({
            memberstack_id: memberId,
            lead_id: leadId,
            address: address || null,
            play_id: playIdValue,
            lat: lat || null,
            lng: lng || null,
            owner: owner || null,
            equity: equity || null,
            // Characteristics + map/Zillow links, bundled as one JSON blob
            // (details jsonb — see add-property-search-details-column.sql)
            // rather than one column per field, since the field set is
            // still unverified and likely to change.
            details: Object.keys(savedDetails).length ? savedDetails : null,
          })
          .select()
          .single();
        if (error) throw error;
        return json(201, { saved: true, lead: data });
      }

      if (payload.action === 'delete') {
        const { id } = payload;
        if (!id) return json(400, { error: 'id is required' });
        const { error } = await supabase
          .from('property_search_saves')
          .delete()
          .eq('id', id)
          .eq('memberstack_id', memberId);
        if (error) throw error;
        return json(200, { deleted: true });
      }

      // Stage 2 CRM handoff — mirrors saved-deals.js's add_to_pipeline: a
      // saved lead means "I want to keep this," sending it to the CRM means
      // "I'm actively working this deal." Creates a real deal, links a
      // seller contact when we know the owner's name, and leaves a note so
      // the lead-type tags and equity estimate aren't lost once it's just
      // another CRM deal.
      if (payload.action === 'send_to_crm') {
        const { id } = payload;
        if (!id) return json(400, { error: 'id is required' });

        const { data: saved, error: fetchError } = await supabase
          .from('property_search_saves')
          .select('*')
          .eq('id', id)
          .eq('memberstack_id', memberId)
          .maybeSingle();
        if (fetchError) throw fetchError;
        if (!saved) return json(404, { error: 'Saved lead not found' });

        if (saved.crm_deal_id) {
          return json(400, { error: 'This lead has already been sent to the CRM' });
        }

        // Property Search leads (pre-foreclosure, absentee, tax delinquent,
        // probate, etc.) are motivated-seller leads — 'wholesale' is the
        // right default deal_type; the member can change it in the CRM
        // once they know how they actually want to work the deal.
        const { data: crmDeal, error: crmError } = await supabase
          .from('deals')
          .insert({
            memberstack_id: memberId,
            property_address: saved.address,
            deal_type: 'wholesale',
            stage: 'New Lead',
          })
          .select()
          .single();
        if (crmError) throw crmError;

        // Link a seller contact when we actually have a name — PropertyRadar
        // (and the demo fallback) sometimes returns 'Unknown' for skip-traced
        // owners, which isn't a real contact worth creating.
        if (saved.owner && saved.owner.trim() && saved.owner.trim().toLowerCase() !== 'unknown') {
          const { data: contact, error: contactError } = await supabase
            .from('contacts')
            .insert({
              memberstack_id: memberId,
              name: saved.owner.trim(),
              type: 'seller',
            })
            .select()
            .single();
          if (contactError) throw contactError;

          const { error: linkError } = await supabase
            .from('deal_contacts')
            .insert({ deal_id: crmDeal.id, contact_id: contact.id, role: 'seller' });
          if (linkError) throw linkError;
        }

        const tags = (saved.play_id || '').split(',').filter(Boolean).map(t => labelFor(t)).join(', ');

        // Property characteristics + map/Zillow links, when present, so
        // "transfer the property info (including pics) to the CRM" lands
        // somewhere real — the deal's note — not just in Property Search.
        const d = saved.details || {};
        const charParts = [];
        if (d.beds != null) charParts.push(`${d.beds} bd`);
        if (d.baths != null) charParts.push(`${d.baths} ba`);
        if (d.sqft != null) charParts.push(`${d.sqft} sqft`);
        if (d.yearBuilt != null) charParts.push(`built ${d.yearBuilt}`);
        if (d.propertyType) charParts.push(d.propertyType);
        const charsLine = charParts.length ? ` ${charParts.join(', ')}.` : '';
        const linkParts = [];
        if (d.mapUrl) linkParts.push(`Map: ${d.mapUrl}`);
        if (d.zillowUrl) linkParts.push(`Zillow: ${d.zillowUrl}`);
        const linksLine = linkParts.length ? ` ${linkParts.join(' | ')}` : '';

        const noteBody = `Sent from Property Search.${tags ? ` Lead type: ${tags}.` : ''}${saved.equity ? ` Est. equity: $${saved.equity}K.` : ''}${charsLine}${linksLine}`;
        const { error: noteError } = await supabase
          .from('notes')
          .insert({ memberstack_id: memberId, deal_id: crmDeal.id, body: noteBody, created_by: 'student' });
        if (noteError) throw noteError;

        const { error: updateError } = await supabase
          .from('property_search_saves')
          .update({ crm_deal_id: crmDeal.id })
          .eq('id', id)
          .eq('memberstack_id', memberId);
        if (updateError) throw updateError;

        return json(200, { crmDeal });
      }

      return json(400, { error: 'Unknown action' });
    }

    return json(405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('property-search error:', err);
    return json(500, { error: 'Server error' });
  }
};
