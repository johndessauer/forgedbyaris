// Downloads the public sources, writes a versioned Netlify Blobs dataset,
// and switches current.json only after validation. The scheduled refresh
// and scripts/build-lender-directory.js both call runRefresh.

const fs = require('fs');
const path = require('path');
const core = require('./lender-directory-core');

const FDIC_INSTITUTION_FIELDS = 'CERT,NAME,WEBADDR,ADDRESS,CITY,STALP,ZIP,ACTIVE';
const FDIC_LOCATION_FIELDS = 'CERT,NAME,OFFNAME,ADDRESS,CITY,STALP,ZIP,COUNTY,MAINOFF';
const FDIC_FINANCIAL_FIELDS = 'CERT,REPDTE,ASSET,LNRECONS,LNRENRES,LNREMULT,LNRERES,LNRERSFM,LNRECNFM';

const DEFAULT_URLS = {
  hud: 'https://www.hud.gov/sites/dfiles/Housing/documents/Approved-MAP-Lenders.pdf',
  fannie: 'https://multifamily.fanniemae.com/about-multifamily/our-partners/dus-lenders',
  freddie: 'https://mf.freddiemac.com/borrowers/optigo-lenders',
};

function repdte(iso) {
  return core.reportDate(iso).replace(/-/g, '');
}

function sbaFileUrl(kind, iso) {
  const date = core.reportDate(iso);
  const stamp = date.slice(2, 4) + date.slice(5, 7) + date.slice(8, 10);
  if (kind === '7a') {
    return 'https://data.sba.gov/sites/default/files/uploaded_resources/FOIA_7a_FY2020_Present_asof_' + stamp + '.csv';
  }
  return 'https://data.sba.gov/sites/default/files/uploaded_resources/FOIA_504_FY2010_Present_asof_' + stamp + '.csv';
}

function ncuaZipUrl(iso) {
  const date = core.reportDate(iso);
  return 'https://ncua.gov/files/publications/analysis/call-report-data-' + date.slice(0, 4) + '-' + date.slice(5, 7) + '.zip';
}

async function readBody(res) {
  if (!res) return Buffer.alloc(0);
  if (typeof res.arrayBuffer === 'function') return Buffer.from(await res.arrayBuffer());
  if (typeof res.buffer === 'function') return Buffer.from(await res.buffer());
  if (Buffer.isBuffer(res.body)) return res.body;
  return Buffer.alloc(0);
}

async function fetchOk(fetchImpl, url, options) {
  const res = await fetchImpl(url, options || {});
  if (!res || !res.ok) {
    const status = res && res.status ? res.status : 0;
    const err = new Error('Request failed (' + status + ') for ' + url);
    err.statusCode = status || 502;
    throw err;
  }
  return res;
}

async function fetchFdicCollection(fetchImpl, resource, params) {
  const rows = [];
  let offset = 0;
  const limit = 10000;
  let total = Infinity;
  while (offset < total) {
    const url = new URL('https://api.fdic.gov/banks/' + resource);
    for (const key of Object.keys(params || {})) url.searchParams.set(key, params[key]);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('offset', String(offset));
    const res = await fetchOk(fetchImpl, url.toString(), { headers: { Accept: 'application/json' } });
    const json = await res.json();
    const batch = ((json && json.data) || []).map((item) => (item && item.data) || item);
    total = json && json.meta && Number(json.meta.total);
    if (!Number.isFinite(total)) total = offset + batch.length;
    rows.push.apply(rows, batch);
    offset += batch.length;
    if (!batch.length || batch.length < limit) break;
  }
  return rows;
}

async function probeFdic(fetchImpl, now) {
  const candidates = core.quarterEndsBefore(now, 5);
  for (const iso of candidates) {
    const url = 'https://api.fdic.gov/banks/financials?filters=REPDTE:' + repdte(iso) + '&fields=REPDTE&limit=1';
    const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
    if (!res || !res.ok) continue;
    const json = await res.json();
    const total = json && json.meta && Number(json.meta.total);
    if (total > 0) return iso;
  }
  throw new Error('FDIC Call Report quarter could not be found');
}

async function probeUrl(fetchImpl, url) {
  let res = await fetchImpl(url, { method: 'HEAD' });
  if (res && (res.status === 405 || res.status === 403 || res.status === 501)) {
    res = await fetchImpl(url, { headers: { Range: 'bytes=0-0' } });
  }
  return !!(res && res.ok);
}

async function probeSources(deps) {
  const fetchImpl = deps.fetch;
  const now = deps.now ? deps.now() : new Date();
  const quarters = core.quarterEndsBefore(now, 5);
  const fdic = deps.fdicPeriod || await probeFdic(fetchImpl, now);
  let ncua = deps.ncuaPeriod || '';
  if (!ncua) {
    for (const iso of quarters) {
      if (await probeUrl(fetchImpl, ncuaZipUrl(iso))) { ncua = iso; break; }
    }
  }
  if (!ncua) throw new Error('NCUA quarterly file could not be found');
  let sba = deps.sbaPeriod || '';
  if (!sba) {
    for (const iso of quarters) {
      if (await probeUrl(fetchImpl, sbaFileUrl('7a', iso))) { sba = iso; break; }
    }
  }
  if (!sba) throw new Error('SBA FOIA file could not be found');
  return {
    fdic: fdic,
    ncua: ncua,
    sba: sba,
    hud: deps.hudPeriod || '',
    fannie: deps.fanniePeriod || '',
    freddie: deps.freddiePeriod || '',
    fdicUrl: 'https://api.fdic.gov/banks/',
    ncuaUrl: ncuaZipUrl(ncua),
    sba7Url: deps.sba7Url || sbaFileUrl('7a', sba),
    sba504Url: deps.sba504Url || sbaFileUrl('504', sba),
    hudUrl: deps.hudUrl || DEFAULT_URLS.hud,
    fannieUrl: deps.fannieUrl || DEFAULT_URLS.fannie,
    freddieUrl: deps.freddieUrl || DEFAULT_URLS.freddie,
  };
}

function ncuaObjects(csvText, fields) {
  const rows = core.parseCsv(csvText);
  return rows.map((row) => {
    const out = {};
    for (const field of fields) {
      const found = Object.keys(row).find((key) => key.toLowerCase() === field.toLowerCase());
      out[field] = found ? row[found] : '';
    }
    return out;
  });
}

async function loadNcua(fetchImpl, url) {
  const res = await fetchOk(fetchImpl, url);
  const entries = core.readZip(await readBody(res));
  function file(name) {
    const found = Object.keys(entries).find((key) => key.split('/').pop().toLowerCase() === name.toLowerCase());
    if (!found) throw new Error('NCUA zip is missing ' + name);
    return entries[found].toString('utf8');
  }
  return core.normalizeNcua({
    institutions: ncuaObjects(file('FOICU.txt'), ['CU_NUMBER', 'CYCLE_DATE', 'CU_NAME', 'CITY', 'STATE', 'ZIP_CODE', 'STREET']),
    profileRows: ncuaObjects(file('FS220D.txt'), ['CU_NUMBER', 'CYCLE_DATE', 'Phone', 'Acct_891']),
    loanRows: ncuaObjects(file('FS220L.txt'), ['CU_NUMBER', 'CYCLE_DATE', 'ACCT_400M', 'ACCT_718A5', 'ACCT_143B3']),
    branchRows: ncuaObjects(file('Credit Union Branch Information.txt'), [
      'CU_NUMBER', 'CU_NAME', 'SiteName', 'MainOffice', 'PhysicalAddressLine1',
      'PhysicalAddressCity', 'PhysicalAddressStateCode', 'PhysicalAddressPostalCode',
      'PhoneNumber', 'HoursOfOperation',
    ]),
    reportDate: '',
  });
}

async function forEachCsv(res, onRow) {
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) {
    const text = typeof res.text === 'function' ? await res.text() : '';
    const rows = core.parseCsv(text);
    for (const row of rows) onRow(row);
    return;
  }
  const decoder = new TextDecoder('utf-8');
  let pending = '';
  let header = null;
  while (true) {
    const step = await reader.read();
    pending += decoder.decode(step.value || new Uint8Array(), { stream: !step.done });
    if (step.done) pending += '\n';
    const extracted = core.takeCsvRecords(pending);
    pending = extracted.rest;
    for (const record of extracted.records) {
      if (!header) header = record.map((cell) => String(cell || '').replace(/^\uFEFF/, '').trim());
      else onRow(coreRow(header, record));
    }
    if (step.done) break;
  }
}

function coreRow(header, record) {
  const out = {};
  for (let i = 0; i < header.length; i++) out[header[i]] = record[i] == null ? '' : record[i];
  return out;
}

async function loadSba(fetchImpl, url, kind, asOf) {
  const res = await fetchOk(fetchImpl, url);
  const sink = kind === '7a' ? core.createSba7aSink(asOf) : core.createSba504Sink(asOf);
  await forEachCsv(res, (row) => sink.push(row));
  return sink.finish();
}

async function pdfText(buffer) {
  const unpdf = require('unpdf');
  const pdf = await unpdf.getDocumentProxy(new Uint8Array(buffer));
  const result = await unpdf.extractText(pdf, { mergePages: true });
  const text = result && result.text;
  return Array.isArray(text) ? text.join('\n') : String(text || '');
}

async function loadAgency(deps, previousLenders) {
  const fetchImpl = deps.fetch;
  const flags = [];
  const lenders = [];
  let hudUpdated = '';
  let fannieAsOf = '';
  let freddieAsOf = '';
  const today = core.reportDate((deps.now ? deps.now() : new Date()).toISOString());

  try {
    const hudSource = deps.hudText
      ? deps.hudText
      : deps.hudPdf
        ? await pdfText(deps.hudPdf)
        : await pdfText(await readBody(await fetchOk(fetchImpl, deps.hudUrl || DEFAULT_URLS.hud)));
    const hud = core.parseHudText(hudSource);
    if (!hud.ok) throw new Error(hud.error || 'HUD parse failed');
    lenders.push.apply(lenders, hud.lenders);
    hudUpdated = hud.hudUpdated || today;
  } catch (err) {
    flags.push('hud_kept_previous');
    flags.push('hud_error:' + (err && err.message ? err.message : 'failed'));
  }

  try {
    const html = deps.fannieHtml || await (await fetchOk(fetchImpl, deps.fannieUrl || DEFAULT_URLS.fannie)).text();
    const fannie = core.parseFannieHtml(html);
    if (!fannie.ok) throw new Error(fannie.error || 'Fannie parse failed');
    lenders.push.apply(lenders, fannie.lenders);
    fannieAsOf = today;
  } catch (err) {
    flags.push('fannie_kept_previous');
    flags.push('fannie_error:' + (err && err.message ? err.message : 'failed'));
  }

  try {
    const html = deps.freddieHtml || await (await fetchOk(fetchImpl, deps.freddieUrl || DEFAULT_URLS.freddie)).text();
    const freddie = core.parseFreddieHtml(html);
    if (!freddie.ok) throw new Error(freddie.error || 'Freddie parse failed');
    lenders.push.apply(lenders, freddie.lenders);
    freddieAsOf = today;
  } catch (err) {
    flags.push('freddie_kept_previous');
    flags.push('freddie_error:' + (err && err.message ? err.message : 'failed'));
  }

  return { lenders: lenders, flags: flags, hudUpdated: hudUpdated, fannieAsOf: fannieAsOf, freddieAsOf: freddieAsOf, previousLenders: previousLenders || [] };
}

function loadPrivateLenders(filePath) {
  if (filePath) {
    if (!fs.existsSync(filePath)) return { lenders: [] };
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (Array.isArray(parsed)) return { lenders: parsed };
    return parsed && parsed.lenders ? parsed : { lenders: [] };
  }
  // require() is what the function bundler includes. A runtime fs read of
  // data/ would be missing from the deployed function.
  const parsed = require('../../../data/private-lenders.json');
  if (Array.isArray(parsed)) return { lenders: parsed };
  return parsed || { lenders: [] };
}

function loadPartnerFile(filePath) {
  if (filePath) {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (Array.isArray(parsed)) return parsed;
    return (parsed && parsed.partners) || [];
  }
  // require() is what the function bundler includes. A runtime fs read of
  // data/ would be missing from the deployed function.
  const parsed = require('../../../data/lender-partners.json');
  if (Array.isArray(parsed)) return parsed;
  return (parsed && parsed.partners) || [];
}

async function buildDataset(deps) {
  const fetchImpl = deps.fetch || fetch;
  const periods = deps.periods || await probeSources({ fetch: fetchImpl, now: deps.now, ...deps });
  const fdicPeriod = periods.fdic;
  const [institutions, locations, financials] = await Promise.all([
    fetchFdicCollection(fetchImpl, 'institutions', { filters: 'ACTIVE:1', fields: FDIC_INSTITUTION_FIELDS }),
    fetchFdicCollection(fetchImpl, 'locations', { fields: FDIC_LOCATION_FIELDS }),
    fetchFdicCollection(fetchImpl, 'financials', { filters: 'REPDTE:' + repdte(fdicPeriod), fields: FDIC_FINANCIAL_FIELDS }),
  ]);
  const fdic = core.normalizeFdic({ institutions: institutions, locations: locations, financials: financials, reportDate: fdicPeriod });
  const ncua = await loadNcua(fetchImpl, periods.ncuaUrl);
  const sba7a = await loadSba(fetchImpl, periods.sba7Url, '7a', periods.sba);
  const sba504 = await loadSba(fetchImpl, periods.sba504Url, '504', periods.sba);
  const agency = await loadAgency(Object.assign({ fetch: fetchImpl }, deps, periods), deps.previousLenders);
  const partners = deps.partners || loadPartnerFile(deps.partnersPath);
  const privateLenders = deps.privateLenders || loadPrivateLenders(deps.privateLendersPath).lenders;
  let version = core.assembleVersion({
    fdic: fdic,
    ncua: ncua,
    sba7a: sba7a,
    sba504: sba504,
    agency: agency.lenders,
    partners: partners,
    privateLenders: privateLenders,
    builtAt: (deps.now ? deps.now() : new Date()).toISOString(),
    quarterEnding: periods.fdic,
    hudUpdated: agency.hudUpdated,
    fannieAsOf: agency.fannieAsOf,
    freddieAsOf: agency.freddieAsOf,
    sbaWindowStart: sba7a.windowStart,
    sba7aLoans: sba7a.loans,
    sba504Loans: sba504.loans,
    periods: {
      fdic: periods.fdic,
      ncua: periods.ncua,
      sba: periods.sba,
      hud: agency.hudUpdated,
      fannie: agency.fannieAsOf,
      freddie: agency.freddieAsOf,
    },
    flags: agency.flags,
  });
  version = core.keepPreviousAgency(version, deps.previousLenders || []);
  return version;
}

async function readJson(store, key) {
  if (!store || typeof store.get !== 'function') return null;
  const raw = await store.get(key, { type: 'json' });
  if (raw == null || raw === '') return null;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); }
  catch (err) { return null; }
}

async function writeJson(store, key, value) {
  if (typeof store.setJSON === 'function') {
    await store.setJSON(key, value);
    return;
  }
  await store.set(key, JSON.stringify(value));
}

async function writeVersion(store, version) {
  const base = 'v/' + version.version;
  await writeJson(store, base + '/meta.json', version.meta);
  await writeJson(store, base + '/lenders.json', version.lenders);
  for (const st of core.STATES) {
    await writeJson(store, base + '/presence/' + st + '.json', version.presence[st] || []);
    await writeJson(store, base + '/sba/' + st + '.json', version.sba[st] || {});
  }
}

async function readCurrent(store) {
  return readJson(store, 'current.json');
}

async function readVersion(store, versionId) {
  if (!versionId) return null;
  const meta = await readJson(store, 'v/' + versionId + '/meta.json');
  const lenders = await readJson(store, 'v/' + versionId + '/lenders.json');
  if (!meta || !lenders) return null;
  return { version: versionId, meta: meta, lenders: lenders };
}

async function appendLog(store, entry) {
  const stamped = Object.assign({ at: new Date().toISOString() }, entry);
  const key = 'logs/' + stamped.at.replace(/[:.]/g, '-') + '.json';
  await writeJson(store, key, stamped);
  await writeJson(store, 'logs/latest.json', stamped);
  return stamped;
}

async function runRefresh(deps) {
  const store = deps.store;
  if (!store) throw new Error('Lender directory storage is not configured');
  const current = await readCurrent(store);
  const currentVersion = current ? await readVersion(store, current.version) : null;
  let periods = deps.periods || null;
  const schemaStale = !!(currentVersion && ((currentVersion.meta && currentVersion.meta.schema) || 1) < core.SCHEMA_VERSION);
  if (!deps.force && currentVersion) {
    if (!periods && deps.probe) {
      const probed = await deps.probe(currentVersion.meta);
      if (probed && probed.newer === false && !schemaStale) {
        const log = await appendLog(store, { status: 'unchanged', version: current.version });
        return { updated: false, reason: 'unchanged', version: current.version, log: log };
      }
      if (probed && probed.periods) periods = probed.periods;
    } else if (periods && !core.periodsAreNewer(periods, currentVersion.meta) && !schemaStale) {
      const log = await appendLog(store, { status: 'unchanged', version: current.version });
      return { updated: false, reason: 'unchanged', version: current.version, log: log };
    }
  }
  let version;
  try {
    if (deps.build) version = await deps.build(currentVersion);
    else {
      version = await buildDataset({
        fetch: deps.fetch || fetch,
        now: deps.now,
        periods: periods || undefined,
        previousLenders: currentVersion ? currentVersion.lenders : [],
        partners: deps.partners,
        partnersPath: deps.partnersPath,
        privateLenders: deps.privateLenders,
        privateLendersPath: deps.privateLendersPath,
        hudText: deps.hudText,
        fannieHtml: deps.fannieHtml,
        freddieHtml: deps.freddieHtml,
      });
    }
  } catch (err) {
    const log = await appendLog(store, {
      status: 'failed',
      version: current && current.version,
      error: err && err.message ? err.message : 'build failed',
    });
    return { updated: false, reason: 'failed', error: err && err.message, log: log };
  }
  const validation = core.validateVersion(version, currentVersion && currentVersion.meta);
  if (!validation.ok) {
    const log = await appendLog(store, {
      status: 'validation_failed',
      version: current && current.version,
      errors: validation.errors,
    });
    return { updated: false, reason: 'validation_failed', validation: validation, version: current && current.version, log: log };
  }
  await writeVersion(store, version);
  const pointer = {
    version: version.version,
    previousVersion: current && current.version ? current.version : null,
    dataAsOf: version.meta.dataAsOf,
    updatedAt: version.meta.builtAt,
  };
  await writeJson(store, 'current.json', pointer);
  const log = await appendLog(store, {
    status: 'published',
    version: version.version,
    previousVersion: pointer.previousVersion,
    counts: version.meta.counts,
    flags: version.meta.flags,
    dataAsOf: version.meta.dataAsOf,
  });
  return { updated: true, version: version.version, dataAsOf: version.meta.dataAsOf, counts: version.meta.counts, flags: version.meta.flags, log: log };
}

function openBlobStore(event) {
  const blobs = require('@netlify/blobs');
  if (event && event.blobs && typeof blobs.connectLambda === 'function') blobs.connectLambda(event);
  return blobs.getStore(core.STORE_NAME);
}

function openCliStore() {
  const siteID = process.env.NETLIFY_SITE_ID || process.env.SITE_ID;
  const token = process.env.NETLIFY_AUTH_TOKEN || process.env.NETLIFY_TOKEN || process.env.NETLIFY_BLOBS_TOKEN;
  if (!siteID || !token) {
    const err = new Error('Set NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN to publish the lender directory.');
    err.statusCode = 1;
    throw err;
  }
  const { getStore } = require('@netlify/blobs');
  return getStore({ name: core.STORE_NAME, siteID: siteID, token: token });
}

module.exports = {
  DEFAULT_URLS,
  appendLog,
  buildDataset,
  fetchFdicCollection,
  forEachCsv,
  FDIC_FINANCIAL_FIELDS,
  loadPartnerFile,
  loadPrivateLenders,
  ncuaZipUrl,
  openBlobStore,
  openCliStore,
  probeSources,
  readCurrent,
  readJson,
  readVersion,
  runRefresh,
  sbaFileUrl,
  writeJson,
  writeVersion,
};
