// FORGE Lender Directory — normalization, ranking, and search.
//
// FDIC Call Report balances are published in thousands of dollars and
// converted to dollars here. NCUA balances are already in dollars. SBA rows
// are reduced to lender/state/asset counts; borrower names and addresses are
// never copied onto a lender record. Private investor lenders are a separate
// bundled list. They are alphabetical, not ranked.
//
// Ranking stays inside one source at a time. A bank that also makes SBA
// loans stays one card and gains an SBA badge. Agency offices are national:
// they are not dropped because the member picked a state.

const SHORT_NOTICE = 'Informational only. FORGE is not a lender or loan broker and does not guarantee any loan, rate, or terms. Data from public federal records and lender websites; verify details directly with each lender.';

const FULL_DISCLAIMER = [
  'FORGE Lender Directory: please read.',
  'FORGE and Dessauer Group II LLC are an educational and research platform. We are not a bank, lender, loan broker, mortgage broker, or financial advisor, and we do not originate, underwrite, arrange, negotiate, or recommend loans.',
  'Directory listings are for informational purposes only. A listing is not an endorsement, a referral, a pre-qualification, or a guarantee that any lender will approve a loan or offer any particular rate, term, or loan amount. Rankings reflect publicly reported lending activity and are not a measure of lender quality.',
  'Lender information comes from public records published by the FDIC, NCUA, U.S. Small Business Administration, HUD, Fannie Mae, and Freddie Mac, as of the date shown. Records can be incomplete, delayed, or out of date. Before contacting or working with any lender, verify its licensing, current programs, and terms directly with the lender, and consider advice from your own attorney or financial professional.',
  "Private and investor lender listings (fix-and-flip, DSCR, and rental lenders) show information each lender publishes on its own website, as of the verified date on the card. Loan sizes, leverage, and states are the lender's marketing terms ('up to', 'as low as') and can change or exclude your property or entity type. Listings are alphabetical and are not ranked, rated, endorsed, or pre-qualified. Confirm eligibility, licensing in your state, rates, fees, and terms directly with the lender.",
  'FORGE receives no compensation from lenders listed in this directory.',
].join('\n');

const EMPTY_MESSAGE = 'No lenders matched these filters. Try All lender types or a broader asset type.';

const PAGE_SIZE = 25;

const OFFICE_PREVIEW = 3;

const STORE_NAME = 'forge-lender-directory';

const COUNT_KEYS = ['fdic', 'ncua', 'sba7a', 'sba504', 'hud', 'fannie', 'freddie'];

const SCHEMA_VERSION = 2;

const MIN_PORTFOLIOS = [0, 10000000, 50000000, 250000000];

const ASSETS = {
  multifamily: 'Apartments / Multifamily (5+ units)',
  self_storage: 'Self-Storage',
  commercial: 'Commercial / Retail / Industrial',
  construction: 'Construction & Development',
  sba_commercial: 'SBA Commercial',
  mh_rv: 'Mobile Home / RV Parks',
  fix_and_flip: 'Fix & Flip / Rehab (1-4 units)',
  dscr_rental: 'DSCR / Long-Term Rental (1-4 units)',
  construction_1_4: 'Residential Construction (1-4 units)',
};

const LENDER_TYPES = ['all', 'bank', 'credit_union', 'sba', 'agency', 'partner', 'private'];

const ASSET_PROGRAMS = {
  fix_and_flip: ['fix_and_flip'],
  dscr_rental: ['dscr_rental', 'rental_portfolio'],
  construction_1_4: ['ground_up_construction'],
};

const PROGRAM_LABELS = {
  fix_and_flip: 'Fix & Flip',
  dscr_rental: 'DSCR Rental',
  rental_portfolio: 'Rental Portfolio',
  ground_up_construction: 'Ground-Up Construction',
  bridge: 'Bridge',
  multifamily_5plus: 'Multifamily (5+)',
};

const RESIDENTIAL_METRIC = {
  fix_and_flip: 'res14',
  dscr_rental: 'res14First',
  construction_1_4: 'cons14',
};

const RESIDENTIAL_GROUPS = ['featured', 'private', 'private_confirm', 'bank', 'credit_union', 'partner'];

const RESIDENTIAL_SECTIONS = {
  featured: 'Featured lenders',
  private: 'National private & investor lenders (state coverage per lender website)',
  private_confirm: 'Private & investor lenders — confirm state availability',
  bank: 'Banks active in 1–4 family lending',
  credit_union: 'Credit unions',
  partner: 'FORGE Partners',
};

const PRIVATE_CONFIRM_NOTE = 'State availability not verified, confirm with the lender';

// Asset-specific bucket order. Self-storage and SBA Commercial lead with the
// SBA matches those filters are defined by, so a commercial-real-estate
// backfill does not bury the named SBA lenders. Multifamily and mobile home
// / RV keep agency lenders first. Dollars are never blended across buckets.
const GROUP_ORDER = {
  multifamily: ['agency', 'bank', 'credit_union', 'partner'],
  self_storage: ['sba', 'bank', 'partner'],
  commercial: ['bank', 'credit_union', 'sba', 'partner'],
  construction: ['bank', 'credit_union', 'partner'],
  sba_commercial: ['sba', 'partner'],
  mh_rv: ['agency', 'sba', 'bank', 'credit_union', 'partner'],
  fix_and_flip: RESIDENTIAL_GROUPS,
  dscr_rental: RESIDENTIAL_GROUPS,
  construction_1_4: RESIDENTIAL_GROUPS,
};

const SECTION_LABEL = {
  multifamily: {
    agency: 'Agency multifamily lenders',
    bank: 'Banks',
    credit_union: 'Credit unions',
    partner: 'FORGE Partners',
  },
  self_storage: {
    sba: 'SBA self-storage lenders',
    bank: 'Banks matched on commercial real estate',
    partner: 'FORGE Partners',
  },
  commercial: {
    bank: 'Banks',
    credit_union: 'Credit unions',
    sba: 'SBA commercial real estate lenders',
    partner: 'FORGE Partners',
  },
  construction: {
    bank: 'Banks',
    credit_union: 'Credit unions',
    partner: 'FORGE Partners',
  },
  sba_commercial: {
    sba: 'SBA 7(a) and 504 lenders',
    partner: 'FORGE Partners',
  },
  mh_rv: {
    agency: 'Agency multifamily lenders',
    sba: 'SBA RV park and campground lenders',
    bank: 'Banks matched on multifamily and commercial real estate',
    credit_union: 'Credit unions matched on multifamily and commercial real estate',
    partner: 'FORGE Partners',
  },
  fix_and_flip: RESIDENTIAL_SECTIONS,
  dscr_rental: RESIDENTIAL_SECTIONS,
  construction_1_4: RESIDENTIAL_SECTIONS,
};

const BADGE = {
  bank: 'Bank',
  credit_union: 'Credit Union',
  sba_7a: 'SBA 7(a)',
  sba_504: 'SBA 504',
  sba_504_cdc: 'SBA 504 CDC',
  hud_map: 'HUD MAP',
  fannie_dus: 'Fannie Mae DUS',
  freddie_optigo: 'Freddie Mac Optigo',
  private_lender: 'Private / Investor Lender',
};

const SOURCE = {
  fdic: { id: 'fdic', label: 'FDIC', url: 'https://banks.data.fdic.gov/bankfind-suite/bankfind' },
  ncua: { id: 'ncua', label: 'NCUA', url: 'https://ncua.gov/analysis/credit-union-corporate-call-report-data/quarterly-data' },
  sba: { id: 'sba', label: 'SBA', url: 'https://data.sba.gov/dataset/7a-504-foia' },
  hud: { id: 'hud', label: 'HUD', url: 'https://www.hud.gov/sites/dfiles/Housing/documents/Approved-MAP-Lenders.pdf' },
  fannie: { id: 'fannie', label: 'Fannie Mae', url: 'https://multifamily.fanniemae.com/about-multifamily/our-partners/dus-lenders' },
  freddie: { id: 'freddie', label: 'Freddie Mac', url: 'https://mf.freddiemac.com/borrowers/optigo-lenders' },
};

const CRE_NAICS = new Set(['531120', '531190']);
const SELF_STORAGE_NAICS = '531130';
const RV_NAICS = '721211';

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

const STATES = Object.keys(STATE_NAMES);
const STATE_SET = new Set(STATES);
const NAME_TO_STATE = {};
for (const code of STATES) NAME_TO_STATE[STATE_NAMES[code].toUpperCase()] = code;

const AGENCY_PROGRAM_RANK = { hud_map: 0, fannie_dus: 1, freddie_optigo: 2 };

function stateCode(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if (STATE_SET.has(upper)) return upper;
  return NAME_TO_STATE[upper] || '';
}

function stateName(code) {
  return STATE_NAMES[stateCode(code)] || String(code || '');
}

function certId(value) {
  const digits = String(value == null ? '' : value).replace(/\D/g, '').replace(/^0+/, '');
  return digits;
}

function num(value) {
  if (value == null || value === '') return 0;
  const n = Number(String(value).replace(/[$,]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function zip5(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits ? digits.slice(0, 5) : '';
}

function naicsCode(value) {
  const digits = String(value == null ? '' : value).replace(/\D/g, '');
  return digits.slice(0, 6);
}

function slug(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'lender';
}

function nameKey(value) {
  let s = String(value || '').toUpperCase();
  s = s.replace(/&/g, ' AND ');
  s = s.replace(/[^A-Z0-9 ]/g, ' ');
  s = s.replace(/\b(NATIONAL ASSOCIATION|N A|LLC|L L C|INC|INCORPORATED|CORPORATION|CORP|COMPANY|CO|LP|LLP|PLC|FCU)\b/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

function titleCaseName(value) {
  const s = String(value || '').replace(/\s+/g, ' ').trim();
  if (!s || s !== s.toUpperCase()) return s;
  const small = new Set(['of', 'and', 'the', 'a', 'for']);
  const keep = { llc: 'LLC', na: 'NA', fcu: 'FCU', inc: 'Inc', lp: 'LP', llp: 'LLP', plc: 'PLC', usa: 'USA' };
  return s.toLowerCase().split(' ').map((word, i) => {
    const bare = word.replace(/[^a-z0-9]/g, '');
    if (keep[bare]) return word.replace(new RegExp(bare, 'i'), keep[bare]);
    if (i > 0 && small.has(bare)) return word.toLowerCase();
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(' ');
}

function normalizeWebsite(value) {
  const s = String(value || '').trim();
  if (!s || s === '0' || /^n\/?a$/i.test(s) || s === 'null') return null;
  if (/^https?:\/\//i.test(s)) return s;
  return 'https://' + s.replace(/^\/\//, '');
}

function formatPhone(value) {
  const raw = String(value || '').trim();
  if (!raw || /^n\/?a$/i.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  const d = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (d.length === 10) return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6);
  return raw;
}

function reportDate(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 8) return digits.slice(0, 4) + '-' + digits.slice(4, 6) + '-' + digits.slice(6, 8);
  const iso = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : '';
}

function quarterLabel(iso) {
  const date = reportDate(iso);
  if (!date) return '';
  const month = Number(date.slice(5, 7));
  const year = date.slice(0, 4);
  const q = month <= 3 ? 1 : month <= 6 ? 2 : month <= 9 ? 3 : 4;
  return 'Q' + q + ' ' + year;
}

function formatLongDate(iso) {
  const date = reportDate(iso);
  if (!date) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(date.slice(5, 7)) - 1] || '';
  const day = String(Number(date.slice(8, 10)));
  return month + ' ' + day + ', ' + date.slice(0, 4);
}

function formatMoney(value) {
  const n = Math.abs(Number(value) || 0);
  if (n >= 1e9) {
    const scaled = Math.round((n / 1e9) * 10) / 10;
    return '$' + String(scaled).replace(/\.0$/, '') + ' billion';
  }
  if (n >= 1e6) {
    const scaled = Math.round((n / 1e6) * 10) / 10;
    return '$' + String(scaled).replace(/\.0$/, '') + ' million';
  }
  return '$' + Math.round(n).toLocaleString('en-US');
}

function sbaWindowStart(asOf) {
  const date = reportDate(asOf);
  if (!date) return '';
  const year = Number(date.slice(0, 4)) - 3;
  return String(year) + date.slice(4);
}

function parseIsoDate(value) {
  const date = reportDate(value);
  if (!date) return null;
  const time = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(time) ? time : null;
}

function isCancelledStatus(status) {
  const s = String(status || '').toUpperCase().replace(/[^A-Z]/g, '');
  return s.startsWith('CANCEL') || s === 'CANCLD';
}

function emptySbaBuckets() {
  return {
    all: { count: 0, dollars: 0 },
    self_storage: { count: 0, dollars: 0 },
    cre: { count: 0, dollars: 0 },
    rv: { count: 0, dollars: 0 },
  };
}

function addSbaDollars(bucket, naics, dollars) {
  bucket.all.count += 1;
  bucket.all.dollars += dollars;
  const code = naicsCode(naics);
  let target = null;
  if (code === SELF_STORAGE_NAICS) target = bucket.self_storage;
  else if (CRE_NAICS.has(code)) target = bucket.cre;
  else if (code === RV_NAICS) target = bucket.rv;
  if (!target) return;
  target.count += 1;
  target.dollars += dollars;
}

function blankLender(id, name) {
  return {
    id: id,
    name: name,
    types: [],
    hq: { address: '', city: '', state: '', zip: '' },
    website: null,
    phone: null,
    email: null,
    contact: null,
    fdicCert: null,
    ncuaNumber: null,
    officesByState: {},
    metrics: { multifamily: 0, cre: 0, construction: 0, assets: 0, reportDate: '', res14: 0, res14First: 0, cons14: 0 },
    sba: { byState: {} },
    agency: null,
    sources: [],
    partner: false,
    partnerDisclosure: null,
    assets: null,
  };
}

function pushSource(lender, source) {
  if (!source) return;
  if (!lender.sources.some((item) => item.id === source.id)) lender.sources.push(source);
}

function pushType(lender, type) {
  if (type && lender.types.indexOf(type) === -1) lender.types.push(type);
}

function addOffice(lender, state, office) {
  const st = stateCode(state);
  if (!st || !office) return;
  if (!lender.officesByState[st]) lender.officesByState[st] = [];
  const key = [office.address, office.city, office.zip].join('|').toUpperCase();
  const list = lender.officesByState[st];
  if (list.some((item) => [item.address, item.city, item.zip].join('|').toUpperCase() === key)) return;
  list.push({
    name: office.name || lender.name,
    address: office.address || '',
    city: office.city || '',
    zip: office.zip || '',
    main: !!office.main,
    hours: office.hours || null,
  });
}

function mergeSbaStats(lender, state, stats) {
  const st = stateCode(state);
  if (!st || !stats) return;
  if (!lender.sba.byState[st]) lender.sba.byState[st] = emptySbaBuckets();
  const dest = lender.sba.byState[st];
  for (const key of ['all', 'self_storage', 'cre', 'rv']) {
    dest[key].count += stats[key] ? stats[key].count : 0;
    dest[key].dollars += stats[key] ? stats[key].dollars : 0;
  }
}

function isMainOffice(value) {
  const raw = String(value == null ? '' : value).trim().toLowerCase();
  return raw === '1' || raw === 'y' || raw === 'yes' || raw === 'true' || value === true;
}

function normalizeFdic(parts) {
  const input = parts || {};
  const financials = new Map();
  for (const row of input.financials || []) {
    const cert = certId(row.CERT);
    if (cert) financials.set(cert, row);
  }
  const offices = new Map();
  for (const row of input.locations || []) {
    const cert = certId(row.CERT);
    if (!cert) continue;
    if (!offices.has(cert)) offices.set(cert, []);
    offices.get(cert).push(row);
  }
  const lenders = [];
  for (const row of input.institutions || []) {
    const cert = certId(row.CERT);
    const active = row.ACTIVE == null || String(row.ACTIVE) === '1' || String(row.ACTIVE).toLowerCase() === 'true';
    if (!cert || !active) continue;
    const fin = financials.get(cert) || null;
    const lender = blankLender('fdic:' + cert, titleCaseName(row.NAME));
    lender.types = ['bank'];
    lender.fdicCert = cert;
    lender.hq = {
      address: titleCaseName(row.ADDRESS),
      city: titleCaseName(row.CITY),
      state: stateCode(row.STALP),
      zip: zip5(row.ZIP),
    };
    lender.website = normalizeWebsite(row.WEBADDR);
    lender.phone = null;
    lender.metrics = {
      multifamily: num(fin && fin.LNREMULT) * 1000,
      cre: num(fin && fin.LNRENRES) * 1000,
      construction: num(fin && fin.LNRECONS) * 1000,
      assets: num(fin && fin.ASSET) * 1000,
      reportDate: reportDate(fin && fin.REPDTE) || reportDate(input.reportDate),
      res14: num(fin && fin.LNRERES) * 1000,
      res14First: num(fin && fin.LNRERSFM) * 1000,
      cons14: num(fin && fin.LNRECNFM) * 1000,
    };
    for (const office of offices.get(cert) || []) {
      addOffice(lender, office.STALP, {
        name: titleCaseName(office.OFFNAME || office.NAME || row.NAME),
        address: titleCaseName(office.ADDRESS),
        city: titleCaseName(office.CITY),
        zip: zip5(office.ZIP),
        main: isMainOffice(office.MAINOFF),
      });
    }
    if (!Object.keys(lender.officesByState).length && lender.hq.state) {
      addOffice(lender, lender.hq.state, {
        name: lender.name,
        address: lender.hq.address,
        city: lender.hq.city,
        zip: lender.hq.zip,
        main: true,
      });
    }
    pushSource(lender, SOURCE.fdic);
    lenders.push(lender);
  }
  return lenders;
}

function rowByHeader(header, row) {
  const out = {};
  for (let i = 0; i < header.length; i++) out[header[i]] = row[i] == null ? '' : row[i];
  return out;
}

function pickRows(rows, fields) {
  return (rows || []).map((row) => {
    const out = {};
    for (const field of fields) {
      if (row[field] != null) out[field] = row[field];
      else {
        const found = Object.keys(row).find((key) => key.toLowerCase() === field.toLowerCase());
        out[field] = found ? row[found] : '';
      }
    }
    return out;
  });
}

function normalizeNcua(parts) {
  const input = parts || {};
  const websites = new Map();
  const phones = new Map();
  for (const row of input.profileRows || []) {
    const id = certId(row.CU_NUMBER);
    if (!id) continue;
    if (row.Acct_891) websites.set(id, row.Acct_891);
    if (row.Phone) phones.set(id, row.Phone);
  }
  const metrics = new Map();
  for (const row of input.loanRows || []) {
    const id = certId(row.CU_NUMBER);
    if (!id) continue;
    metrics.set(id, {
      multifamily: num(row.ACCT_400M),
      cre: num(row.ACCT_718A5),
      construction: num(row.ACCT_143B3),
      reportDate: reportDate(row.CYCLE_DATE),
    });
  }
  const branches = new Map();
  for (const row of input.branchRows || []) {
    const id = certId(row.CU_NUMBER);
    if (!id) continue;
    if (!branches.has(id)) branches.set(id, []);
    branches.get(id).push(row);
  }
  const lenders = [];
  for (const row of input.institutions || []) {
    const id = certId(row.CU_NUMBER);
    if (!id) continue;
    const lender = blankLender('ncua:' + id, titleCaseName(row.CU_NAME));
    lender.types = ['credit_union'];
    lender.ncuaNumber = id;
    lender.hq = {
      address: titleCaseName(row.STREET),
      city: titleCaseName(row.CITY),
      state: stateCode(row.STATE),
      zip: zip5(row.ZIP_CODE),
    };
    lender.website = normalizeWebsite(websites.get(id));
    const metric = metrics.get(id) || { multifamily: 0, cre: 0, construction: 0, reportDate: reportDate(row.CYCLE_DATE) };
    lender.metrics = {
      multifamily: metric.multifamily,
      cre: metric.cre,
      construction: metric.construction,
      assets: 0,
      reportDate: metric.reportDate || reportDate(input.reportDate),
      res14: 0,
      res14First: 0,
      cons14: 0,
    };
    let mainPhone = '';
    for (const branch of branches.get(id) || []) {
      const main = isMainOffice(branch.MainOffice);
      if (main && branch.PhoneNumber) mainPhone = branch.PhoneNumber;
      addOffice(lender, branch.PhysicalAddressStateCode, {
        name: titleCaseName(branch.SiteName || branch.CU_NAME || row.CU_NAME),
        address: titleCaseName(branch.PhysicalAddressLine1),
        city: titleCaseName(branch.PhysicalAddressCity),
        zip: zip5(branch.PhysicalAddressPostalCode),
        main: main,
        hours: String(branch.HoursOfOperation || '').trim() || null,
      });
    }
    lender.phone = formatPhone(mainPhone || phones.get(id) || '');
    if (!Object.keys(lender.officesByState).length && lender.hq.state) {
      addOffice(lender, lender.hq.state, {
        name: lender.name,
        address: lender.hq.address,
        city: lender.hq.city,
        zip: lender.hq.zip,
        main: true,
      });
    }
    pushSource(lender, SOURCE.ncua);
    lenders.push(lender);
  }
  return lenders;
}

function inSbaWindow(row, asOf, windowStart) {
  if (isCancelledStatus(row.LoanStatus)) return false;
  const approved = parseIsoDate(row.ApprovalDate);
  const start = parseIsoDate(windowStart);
  const end = parseIsoDate(asOf);
  if (approved == null || start == null) return false;
  if (approved < start) return false;
  if (end != null && approved > end) return false;
  return true;
}

function ensureAggregate(map, id, seed) {
  if (!map.has(id)) {
    map.set(id, {
      id: id,
      name: seed.name || '',
      fdicCert: seed.fdicCert || null,
      ncuaNumber: seed.ncuaNumber || null,
      hq: seed.hq || { address: '', city: '', state: '', zip: '' },
      byState: {},
    });
  }
  const item = map.get(id);
  if (!item.name && seed.name) item.name = seed.name;
  if (!item.hq.address && seed.hq && seed.hq.address) item.hq = seed.hq;
  return item;
}

function createSba7aSink(asOf) {
  const date = reportDate(asOf);
  const windowStart = sbaWindowStart(date);
  const map = new Map();
  let loans = 0;
  return {
    push: function (row) {
      const rowAsOf = date || reportDate(row && row.AsOfDate);
      const start = windowStart || sbaWindowStart(rowAsOf);
      if (!inSbaWindow(row, rowAsOf, start)) return;
      const fdic = certId(row.BankFDICNumber);
      const ncua = certId(row.BankNCUANumber);
      const name = titleCaseName(row.BankName);
      const id = fdic ? 'fdic:' + fdic : ncua ? 'ncua:' + ncua : 'sba7:' + slug(name);
      const item = ensureAggregate(map, id, {
        name: name,
        fdicCert: fdic || null,
        ncuaNumber: ncua || null,
        hq: {
          address: titleCaseName(row.BankStreet),
          city: titleCaseName(row.BankCity),
          state: stateCode(row.BankState),
          zip: zip5(row.BankZip),
        },
      });
      const st = stateCode(row.ProjectState);
      if (!st) return;
      if (!item.byState[st]) item.byState[st] = emptySbaBuckets();
      addSbaDollars(item.byState[st], row.NaicsCode, num(row.GrossApproval));
      loans += 1;
    },
    finish: function () {
      return { asOf: date, windowStart: windowStart || sbaWindowStart(date), loans: loans, lenders: Array.from(map.values()), program: '7a' };
    },
  };
}

function aggregateSba7a(rows, options) {
  const opts = options || {};
  const asOf = reportDate(opts.asOf || (rows[0] && rows[0].AsOfDate));
  const sink = createSba7aSink(asOf);
  for (const row of rows || []) sink.push(row);
  return sink.finish();
}

function createSba504Sink(asOf) {
  const date = reportDate(asOf);
  const windowStart = sbaWindowStart(date);
  const cdcs = new Map();
  const thirds = new Map();
  let loans = 0;
  return {
    push: function (row) {
      const rowAsOf = date || reportDate(row && row.AsOfDate);
      const start = windowStart || sbaWindowStart(rowAsOf);
      if (!inSbaWindow(row, rowAsOf, start)) return;
      const st = stateCode(row.ProjectState);
      if (!st) return;
      const dollars = num(row.GrossApproval);
      const cdcName = titleCaseName(row.CDC_Name);
      if (cdcName) {
        const item = ensureAggregate(cdcs, 'sba504:' + slug(cdcName), {
          name: cdcName,
          hq: {
            address: titleCaseName(row.CDC_Street),
            city: titleCaseName(row.CDC_City),
            state: stateCode(row.CDC_State),
            zip: zip5(row.CDC_Zip),
          },
        });
        if (!item.byState[st]) item.byState[st] = emptySbaBuckets();
        addSbaDollars(item.byState[st], row.NaicsCode, dollars);
      }
      const thirdName = titleCaseName(row.ThirdPartyLender_Name);
      if (thirdName) {
        const item = ensureAggregate(thirds, 'sba504tp:' + slug(thirdName), {
          name: thirdName,
          hq: { address: '', city: titleCaseName(row.ThirdPartyLender_City), state: stateCode(row.ThirdPartyLender_State), zip: '' },
        });
        if (!item.byState[st]) item.byState[st] = emptySbaBuckets();
        addSbaDollars(item.byState[st], row.NaicsCode, dollars);
      }
      loans += 1;
    },
    finish: function () {
      return {
        asOf: date,
        windowStart: windowStart || sbaWindowStart(date),
        loans: loans,
        cdcs: Array.from(cdcs.values()),
        thirdParties: Array.from(thirds.values()),
      };
    },
  };
}

function aggregateSba504(rows, options) {
  const opts = options || {};
  const asOf = reportDate(opts.asOf || (rows[0] && rows[0].AsOfDate));
  const sink = createSba504Sink(asOf);
  for (const row of rows || []) sink.push(row);
  return sink.finish();
}

function applySbaAggregate(byId, nameIndex, aggregate, type) {
  let unmatched = 0;
  for (const item of aggregate || []) {
    let lender = byId.get(item.id) || null;
    if (!lender && item.id.indexOf('sba504tp:') === 0) {
      const matches = nameIndex.get(nameKey(item.name)) || [];
      if (matches.length === 1) lender = matches[0];
    }
    if (!lender) {
      lender = blankLender(item.id, item.name || 'SBA lender');
      lender.hq = item.hq || lender.hq;
      if (item.hq && item.hq.state) {
        addOffice(lender, item.hq.state, {
          name: lender.name,
          address: item.hq.address,
          city: item.hq.city,
          zip: item.hq.zip,
          main: true,
        });
      }
      byId.set(lender.id, lender);
      const key = nameKey(lender.name);
      if (key) {
        if (!nameIndex.has(key)) nameIndex.set(key, []);
        nameIndex.get(key).push(lender);
      }
      unmatched += 1;
    }
    if (item.fdicCert && !lender.fdicCert) lender.fdicCert = item.fdicCert;
    if (item.ncuaNumber && !lender.ncuaNumber) lender.ncuaNumber = item.ncuaNumber;
    pushType(lender, type);
    pushSource(lender, SOURCE.sba);
    for (const st of Object.keys(item.byState || {})) mergeSbaStats(lender, st, item.byState[st]);
  }
  return unmatched;
}

function parseCityStateZip(line) {
  const text = String(line || '').replace(/\s+/g, ' ').trim();
  const match = text.match(/^(.*?)[,\s]+([A-Za-z][A-Za-z .]+?)\s+(\d{5})(?:-\d{4})?$/);
  if (!match) return null;
  const st = stateCode(match[2]);
  if (!st) return null;
  return { city: titleCaseName(match[1].replace(/,/g, '').trim()), state: st, zip: match[3] };
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function parseHudText(text) {
  const raw = String(text || '').replace(/\r/g, '');
  const updated = (raw.match(/Last Update\s*[–-]\s*(\d{1,2}\/\d{1,2}\/\d{4})/i) || [])[1] || '';
  let hudUpdated = '';
  if (updated) {
    const parts = updated.split('/');
    hudUpdated = parts[2] + '-' + parts[0].padStart(2, '0') + '-' + parts[1].padStart(2, '0');
  }
  const lines = raw.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const blocks = [];
  let current = [];
  for (const line of lines) {
    if (/^Multifamily Accelerated Processing/i.test(line)) continue;
    if (/^The following list/i.test(line) || /^for multifamily/i.test(line) || /^company\./i.test(line)) continue;
    if (/^Corrections of names/i.test(line) || /^terry\.w\.clark@hud\.gov/i.test(line)) continue;
    if (/^Last Update/i.test(line)) continue;
    if (/^An asterisk/i.test(line) || /^Section 232/i.test(line)) continue;
    current.push(line);
    if (isEmail(line)) {
      blocks.push(current);
      current = [];
    }
  }
  const lenders = [];
  for (const block of blocks) {
    const email = block.filter(isEmail).pop() || null;
    let phone = null;
    for (const line of block) {
      if (isEmail(line) || /^FAX:/i.test(line)) continue;
      if (!/phone/i.test(line) && !/\(\s*office\s*\)/i.test(line)) continue;
      const match = line.match(/(\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/);
      if (match) {
        phone = formatPhone(match[0]);
        break;
      }
    }
    const body = block.filter((line) => {
      if (isEmail(line)) return false;
      if (/^(PHONE|FAX|CELL)\b/i.test(line)) return false;
      return true;
    });
    let cityIdx = -1;
    let city = null;
    for (let i = body.length - 1; i >= 0; i--) {
      city = parseCityStateZip(body[i]);
      if (city) { cityIdx = i; break; }
    }
    if (cityIdx < 0) continue;
    const head = body.slice(0, cityIdx);
    let name = (head[0] || '').replace(/^(Mr\.|Ms\.|Mrs\.|Dr\.)\s+/i, '').replace(/^\*/, '').trim();
    let title = '';
    let companyStart = 1;
    if (/,/.test(name) && /CEO|President|Vice|Manager|Director|Underwriter|Officer|Principal|Head/i.test(name)) {
      const splitAt = name.indexOf(',');
      title = name.slice(splitAt + 1).trim();
      name = name.slice(0, splitAt).trim();
    } else if (head[1] && !/^\*/.test(head[1]) && !/^\d/.test(head[1])) {
      title = head[1];
      companyStart = 2;
    }
    const rest = head.slice(companyStart);
    let streetStart = rest.findIndex((line) => /^\d/.test(line));
    if (streetStart < 0) streetStart = rest.length;
    const company = rest.slice(0, streetStart).join(' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
    const street = rest.slice(streetStart).join(', ').replace(/\s+/g, ' ').trim();
    if (!company) continue;
    const lender = blankLender('hud:' + slug(company), company);
    lender.types = ['hud_map'];
    lender.email = email;
    lender.phone = phone;
    lender.contact = name ? { name: name, title: title } : null;
    lender.hq = { address: street, city: city.city, state: city.state, zip: city.zip };
    lender.agency = { program: 'hud_map', businessLines: ['MAP'] };
    if (city.state) {
      addOffice(lender, city.state, { name: company, address: street, city: city.city, zip: city.zip, main: true });
    }
    pushSource(lender, SOURCE.hud);
    lenders.push(lender);
  }
  return { ok: lenders.length > 0, hudUpdated: hudUpdated, lenders: lenders, error: lenders.length ? '' : 'HUD MAP list could not be parsed' };
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#8239;/g, ' ')
    .replace(/&#8480;/g, '')
    .replace(/&reg;/g, '')
    .replace(/&#\d+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFreddieHtml(html) {
  const source = String(html || '');
  if (/cf-browser-verification|Just a moment/i.test(source) && !/optigo/i.test(source)) {
    return { ok: false, lenders: [], error: 'Freddie Mac Optigo page was not readable' };
  }
  const lenders = [];
  const re = /<h3[^>]*class="h4"[^>]*>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/h3>/gi;
  let match;
  while ((match = re.exec(source))) {
    const website = decodeHtml(match[1]);
    const name = decodeHtml(match[2].replace(/<[^>]+>/g, ''));
    if (!name || !/^https?:\/\//i.test(website)) continue;
    const lender = blankLender('freddie:' + slug(name), name);
    lender.types = ['freddie_optigo'];
    lender.website = website;
    lender.agency = {
      program: 'freddie_optigo',
      businessLines: ['Optigo'],
    };
    pushSource(lender, SOURCE.freddie);
    lenders.push(lender);
  }
  return { ok: lenders.length > 0, lenders: lenders, error: lenders.length ? '' : 'Freddie Mac Optigo list could not be parsed' };
}

function parseFannieHtml(html) {
  const source = String(html || '');
  if (!source || /Just a moment|cf-mitigated|cf-browser-verification/i.test(source) && !/DUS Lender/i.test(source)) {
    return { ok: false, lenders: [], error: 'Fannie Mae DUS page was not readable' };
  }
  const chunks = source.split(/<h[23][^>]*>/i).slice(1);
  const lenders = [];
  for (const chunk of chunks) {
    const nameMatch = chunk.match(/^([\s\S]*?)<\/h[23]>/i);
    if (!nameMatch) continue;
    const name = decodeHtml(nameMatch[1].replace(/<[^>]+>/g, ''));
    if (!name || /lender|partner|affordable|manufactured|seniors|small loan|industry/i.test(name) && name.length < 40 && !/LLC|Inc|Bank|Capital|Association/i.test(name)) {
      if (!/LLC|Inc|Bank|Capital|Association|Corporation/i.test(name)) continue;
    }
    if (!/LLC|Inc|Bank|Capital|Association|Corporation|Company|National/i.test(name)) continue;
    const rest = chunk.slice(nameMatch[0].length);
    const phoneMatch = rest.match(/(?:tel:|PHONE:?\s*)([^"<]{7,20})/i);
    const emailMatch = rest.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const titleMatch = rest.match(/(?:Senior Vice President|Vice President|President|Director|Managing Director|Head of [A-Za-z ]+)/i);
    const contactMatch = rest.match(/(?:Mr\.|Ms\.|Mrs\.)\s+([A-Z][A-Za-z .'-]+)/);
    const lender = blankLender('fannie:' + slug(name), name);
    lender.types = ['fannie_dus'];
    lender.phone = phoneMatch ? formatPhone(phoneMatch[1]) : null;
    lender.email = emailMatch ? emailMatch[0] : null;
    lender.contact = (contactMatch || titleMatch) ? {
      name: contactMatch ? contactMatch[1].trim() : '',
      title: titleMatch ? titleMatch[0] : '',
    } : null;
    lender.agency = { program: 'fannie_dus', businessLines: ['DUS'] };
    pushSource(lender, SOURCE.fannie);
    lenders.push(lender);
  }
  return { ok: lenders.length > 0, lenders: lenders, error: lenders.length ? '' : 'Fannie Mae DUS list could not be parsed' };
}

function copyStateMap(value) {
  if (value == null) return null;
  const out = {};
  for (const key of Object.keys(value)) out[key] = value[key];
  return out;
}

function copyStatesByProgram(value) {
  if (value == null) return null;
  const out = {};
  for (const key of Object.keys(value)) {
    const list = value[key];
    out[key] = Array.isArray(list) ? list.slice() : list == null ? null : list;
  }
  return out;
}

function normalizePrivateLenders(list) {
  const out = [];
  for (const raw of list || []) {
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name || '').trim();
    const website = normalizeWebsite(raw.website);
    const verifiedAt = String(raw.verifiedAt || '').trim();
    if (!name || !website || !verifiedAt) continue;
    const id = raw.id && String(raw.id).indexOf('private:') === 0 ? String(raw.id) : ('private:' + slug(name));
    const lender = blankLender(id, name);
    lender.types = ['private_lender'];
    lender.privateLender = true;
    lender.website = website;
    lender.phone = raw.phone == null || raw.phone === '' ? null : formatPhone(raw.phone);
    lender.hq = {
      address: '',
      city: raw.hqCity || '',
      state: raw.hqState || '',
      zip: '',
    };
    const sourceUrl = Array.isArray(raw.sourceUrls) && raw.sourceUrls[0] ? raw.sourceUrls[0] : website;
    lender.sources = [{
      id: 'lender-site',
      label: 'Lender website (verified ' + verifiedAt + ')',
      url: sourceUrl,
    }];
    lender.partner = false;
    lender.partnerDisclosure = raw.partnerDisclosure ? String(raw.partnerDisclosure).trim() : null;
    lender.featured = raw.featured === true;
    lender.private = {
      programs: Array.isArray(raw.programs) ? raw.programs.slice() : [],
      programTerms: Array.isArray(raw.programTerms) ? raw.programTerms.map((term) => Object.assign({}, term)) : [],
      states: Array.isArray(raw.states) ? raw.states.slice() : raw.states == null ? null : raw.states,
      statesByProgram: copyStatesByProgram(raw.statesByProgram),
      statesConditional: copyStateMap(raw.statesConditional),
      statesUnconfirmed: copyStateMap(raw.statesUnconfirmed),
      cityExclusions: Array.isArray(raw.cityExclusions) ? raw.cityExclusions.slice() : raw.cityExclusions == null ? null : raw.cityExclusions,
      statesNote: raw.statesNote == null ? null : raw.statesNote,
      statesSourceUrl: raw.statesSourceUrl || null,
      minLoan: raw.minLoan == null ? null : raw.minLoan,
      maxLoan: raw.maxLoan == null ? null : raw.maxLoan,
      loanRangeNote: raw.loanRangeNote == null ? null : raw.loanRangeNote,
      maxLtvNote: raw.maxLtvNote == null ? null : raw.maxLtvNote,
      hqNote: raw.hqNote == null ? null : raw.hqNote,
      phoneNote: raw.phoneNote == null ? null : raw.phoneNote,
      sourceUrls: Array.isArray(raw.sourceUrls) ? raw.sourceUrls.slice() : [],
      verifiedAt: verifiedAt,
      featured: raw.featured === true,
      partnerBadge: raw.partnerBadge == null ? null : raw.partnerBadge,
      referralUrl: raw.referralUrl == null ? null : raw.referralUrl,
    };
    out.push(lender);
  }
  return out;
}

function normalizePartners(list) {
  const out = [];
  for (const raw of list || []) {
    if (!raw || raw.partner !== true) continue;
    const name = String(raw.name || '').trim();
    const disclosure = String(raw.partnerDisclosure || '').trim();
    if (!name || !disclosure) continue;
    const lender = blankLender(raw.id || ('partner:' + slug(name)), name);
    lender.types = Array.isArray(raw.types) && raw.types.length ? raw.types.slice() : [];
    pushType(lender, 'partner');
    lender.partner = true;
    lender.partnerDisclosure = disclosure;
    lender.website = normalizeWebsite(raw.website);
    lender.phone = formatPhone(raw.phone);
    lender.email = raw.email || null;
    lender.hq = raw.hq || lender.hq;
    lender.assets = Array.isArray(raw.assets) ? raw.assets.slice() : null;
    if (raw.contact && raw.contact.name) lender.contact = { name: raw.contact.name, title: raw.contact.title || '' };
    out.push(lender);
  }
  return out;
}

function assembleLenders(parts) {
  const input = parts || {};
  const byId = new Map();
  const nameIndex = new Map();
  function remember(lender) {
    if (!lender || !lender.id) return;
    if (!byId.has(lender.id)) byId.set(lender.id, lender);
    const key = nameKey(lender.name);
    if (!key) return;
    if (!nameIndex.has(key)) nameIndex.set(key, []);
    nameIndex.get(key).push(byId.get(lender.id));
  }
  for (const lender of input.fdic || []) remember(lender);
  for (const lender of input.ncua || []) remember(lender);
  const sba7 = input.sba7a || { lenders: [] };
  const sba504 = input.sba504 || { cdcs: [], thirdParties: [] };
  applySbaAggregate(byId, nameIndex, sba7.lenders, 'sba_7a');
  applySbaAggregate(byId, nameIndex, sba504.thirdParties, 'sba_504');
  applySbaAggregate(byId, nameIndex, sba504.cdcs, 'sba_504_cdc');
  for (const lender of input.agency || []) {
    if (!byId.has(lender.id)) byId.set(lender.id, lender);
  }
  for (const lender of normalizePartners(input.partners)) {
    if (!byId.has(lender.id)) byId.set(lender.id, lender);
  }
  const readyPrivate = [];
  const rawPrivate = [];
  for (const item of input.privateLenders || []) {
    if (item && item.privateLender === true && item.private) readyPrivate.push(item);
    else rawPrivate.push(item);
  }
  for (const lender of readyPrivate.concat(normalizePrivateLenders(rawPrivate))) {
    if (!byId.has(lender.id)) byId.set(lender.id, lender);
  }
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function indexDataset(lenders) {
  const presence = {};
  const sba = {};
  const byId = {};
  for (const st of STATES) {
    presence[st] = [];
    sba[st] = {};
  }
  for (const lender of lenders || []) {
    byId[lender.id] = lender;
    for (const st of Object.keys(lender.officesByState || {})) {
      if (presence[st] && lender.officesByState[st].length) presence[st].push(lender.id);
    }
    for (const st of Object.keys((lender.sba && lender.sba.byState) || {})) {
      if (sba[st]) sba[st][lender.id] = lender.sba.byState[st];
    }
  }
  return { lenders: lenders || [], byId: byId, presence: presence, sba: sba };
}

function buildDataAsOf(meta) {
  const quarterEnding = reportDate(meta && meta.quarterEnding);
  const quarter = quarterLabel(quarterEnding);
  const ending = formatLongDate(quarterEnding);
  let label = quarter && ending
    ? 'Data as of ' + quarter + ' (FDIC/NCUA/SBA, quarter ending ' + ending + ')'
    : 'Data as of the latest public release';
  const extra = [];
  if (meta && meta.hudUpdated) extra.push('HUD MAP lenders updated ' + formatLongDate(meta.hudUpdated));
  if (meta && meta.fannieAsOf) extra.push('Fannie Mae DUS list as of ' + formatLongDate(meta.fannieAsOf));
  if (meta && meta.freddieAsOf) extra.push('Freddie Mac Optigo list as of ' + formatLongDate(meta.freddieAsOf));
  if (extra.length) label += '. ' + extra.join('. ');
  return {
    label: label,
    quarter: quarter,
    quarterEnding: quarterEnding,
    hudUpdated: (meta && meta.hudUpdated) || '',
    fannieAsOf: (meta && meta.fannieAsOf) || '',
    freddieAsOf: (meta && meta.freddieAsOf) || '',
  };
}

function countSources(lenders, sba7aLoans, sba504Loans) {
  const counts = { fdic: 0, ncua: 0, sba7a: 0, sba504: 0, hud: 0, fannie: 0, freddie: 0, private: 0, lenders: (lenders || []).length };
  for (const lender of lenders || []) {
    if (lender.fdicCert) counts.fdic += 1;
    if (lender.ncuaNumber && lender.types.indexOf('credit_union') !== -1) counts.ncua += 1;
    if (lender.types.indexOf('sba_7a') !== -1) counts.sba7a += 1;
    if (lender.types.indexOf('sba_504') !== -1 || lender.types.indexOf('sba_504_cdc') !== -1) counts.sba504 += 1;
    if (lender.types.indexOf('hud_map') !== -1) counts.hud += 1;
    if (lender.types.indexOf('fannie_dus') !== -1) counts.fannie += 1;
    if (lender.types.indexOf('freddie_optigo') !== -1) counts.freddie += 1;
    if (lender.privateLender === true || (lender.types && lender.types.indexOf('private_lender') !== -1)) counts.private += 1;
  }
  counts.sba7aLoans = sba7aLoans || 0;
  counts.sba504Loans = sba504Loans || 0;
  return counts;
}

function assembleVersion(parts) {
  const input = parts || {};
  const lenders = input.lenders || assembleLenders(input);
  const indexed = indexDataset(lenders);
  const builtAt = input.builtAt || new Date().toISOString();
  const quarterEnding = reportDate(input.quarterEnding);
  const counts = input.counts || countSources(lenders, input.sba7aLoans, input.sba504Loans);
  const meta = {
    schema: SCHEMA_VERSION,
    builtAt: builtAt,
    quarterEnding: quarterEnding,
    hudUpdated: input.hudUpdated || '',
    fannieAsOf: input.fannieAsOf || '',
    freddieAsOf: input.freddieAsOf || '',
    sbaWindowStart: input.sbaWindowStart || sbaWindowStart(quarterEnding),
    counts: counts,
    periods: input.periods || {},
    flags: input.flags || [],
    dataAsOf: buildDataAsOf({
      quarterEnding: quarterEnding,
      hudUpdated: input.hudUpdated,
      fannieAsOf: input.fannieAsOf,
      freddieAsOf: input.freddieAsOf,
    }),
  };
  const stamp = builtAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '').slice(0, 15);
  return {
    version: (quarterEnding || 'undated') + '.' + stamp,
    lenders: lenders,
    presence: indexed.presence,
    sba: indexed.sba,
    meta: meta,
  };
}

function withinBand(next, prev) {
  const before = Number(prev) || 0;
  const after = Number(next) || 0;
  if (before === 0) return true;
  const ratio = after / before;
  return ratio >= 0.8 && ratio <= 1.2;
}

function validateVersion(version, previous) {
  const errors = [];
  const presence = version && version.presence;
  const sba = version && version.sba;
  for (const st of STATES) {
    if (!presence || !Array.isArray(presence[st])) errors.push('Missing presence for ' + st);
    if (!sba || sba[st] == null || typeof sba[st] !== 'object') errors.push('Missing SBA aggregate for ' + st);
  }
  for (const lender of (version && version.lenders) || []) {
    if (!lender.id || !lender.name || !Array.isArray(lender.types)) {
      errors.push('Lender missing id, name, or types');
      continue;
    }
    if (typeof lender.partner !== 'boolean') errors.push(lender.id + ' is missing the partner flag');
    if (lender.partner === true && !lender.partnerDisclosure) errors.push(lender.id + ' is missing a partner disclosure');
    const featured = lender.featured === true || (lender.private && lender.private.featured === true);
    if (featured && !lender.partnerDisclosure) errors.push(lender.id + ' is featured without a partner disclosure');
    if (!lender.hq) errors.push(lender.id + ' is missing headquarters');
    const dumped = JSON.stringify(lender);
    if (/"BorrName"|"BorrStreet"|"Borrower"/.test(dumped)) errors.push(lender.id + ' stored a borrower field');
  }
  const counts = (version && version.meta && version.meta.counts) || {};
  const prevCounts = previous && (previous.counts || (previous.meta && previous.meta.counts));
  if (prevCounts) {
    for (const key of COUNT_KEYS) {
      if (!withinBand(counts[key] || 0, prevCounts[key] || 0)) {
        errors.push(key + ' count changed from ' + (prevCounts[key] || 0) + ' to ' + (counts[key] || 0));
      }
    }
  }
  return { ok: errors.length === 0, errors: errors };
}

function keepPreviousAgency(version, previousLenders) {
  const flags = (version.meta && version.meta.flags) || [];
  const failed = new Set(flags.filter((flag) => /_kept_previous$/.test(flag)).map((flag) => flag.replace(/_kept_previous$/, '')));
  if (!failed.size || !previousLenders) return version;
  const typeFor = { hud: 'hud_map', fannie: 'fannie_dus', freddie: 'freddie_optigo' };
  const kept = [];
  for (const flag of failed) {
    const type = typeFor[flag];
    if (!type) continue;
    for (const lender of previousLenders) {
      if (lender.types && lender.types.indexOf(type) !== -1) kept.push(lender);
    }
  }
  if (!kept.length) return version;
  const fresh = version.lenders.filter((lender) => {
    return !lender.types.some((type) => {
      if (type === 'hud_map' && failed.has('hud')) return true;
      if (type === 'fannie_dus' && failed.has('fannie')) return true;
      if (type === 'freddie_optigo' && failed.has('freddie')) return true;
      return false;
    });
  });
  const lenders = fresh.concat(kept);
  const rebuilt = assembleVersion({
    lenders: lenders,
    builtAt: version.meta.builtAt,
    quarterEnding: version.meta.quarterEnding,
    hudUpdated: failed.has('hud') ? '' : version.meta.hudUpdated,
    fannieAsOf: failed.has('fannie') ? '' : version.meta.fannieAsOf,
    freddieAsOf: failed.has('freddie') ? '' : version.meta.freddieAsOf,
    sbaWindowStart: version.meta.sbaWindowStart,
    periods: version.meta.periods,
    flags: version.meta.flags,
    counts: countSources(lenders),
  });
  rebuilt.version = version.version;
  return rebuilt;
}

function isAgencyType(type) {
  return type === 'hud_map' || type === 'fannie_dus' || type === 'freddie_optigo';
}

function passesType(lender, type) {
  if (!type || type === 'all') return true;
  if (type === 'partner') return lender.partner === true;
  if (type === 'bank') return lender.types.indexOf('bank') !== -1;
  if (type === 'credit_union') return lender.types.indexOf('credit_union') !== -1;
  if (type === 'sba') {
    return lender.types.some((item) => item === 'sba_7a' || item === 'sba_504' || item === 'sba_504_cdc');
  }
  if (type === 'agency') return lender.types.some(isAgencyType);
  if (type === 'private') return lender.types.indexOf('private_lender') !== -1;
  return false;
}

function hasOffice(lender, state) {
  const offices = lender.officesByState && lender.officesByState[state];
  return !!(offices && offices.length);
}

function sbaBucket(lender, state, key) {
  const stats = lender.sba && lender.sba.byState && lender.sba.byState[state];
  if (!stats || !stats[key]) return { count: 0, dollars: 0 };
  return stats[key];
}

function sourceLabel(lender) {
  if (lender.types.indexOf('credit_union') !== -1) return 'NCUA';
  if (lender.types.indexOf('bank') !== -1) return 'FDIC';
  return (lender.sources[0] && lender.sources[0].label) || 'public records';
}

function balanceWhy(label, dollars, lender, quarter) {
  return 'Holds ' + formatMoney(dollars) + ' in ' + label + ' (' + sourceLabel(lender) + ', ' + quarter + ')';
}

function partnerAllowed(lender, asset) {
  if (lender.partner !== true) return false;
  if (!Array.isArray(lender.assets) || !lender.assets.length) return true;
  return lender.assets.indexOf(asset) !== -1;
}

function formatWholeDollars(value) {
  return '$' + Math.round(Number(value)).toLocaleString('en-US');
}

function formatLoanRange(minLoan, maxLoan) {
  const hasMin = minLoan != null && minLoan !== '' && Number.isFinite(Number(minLoan));
  const hasMax = maxLoan != null && maxLoan !== '' && Number.isFinite(Number(maxLoan));
  if (!hasMin && !hasMax) return '';
  if (hasMin && hasMax) return formatWholeDollars(minLoan) + '\u2013' + formatWholeDollars(maxLoan);
  if (hasMax) return 'up to ' + formatWholeDollars(maxLoan);
  return formatWholeDollars(minLoan) + '+';
}

function coverageList(priv, program) {
  const byProgram = priv && priv.statesByProgram;
  if (byProgram && byProgram[program] !== undefined) return byProgram[program];
  return priv ? priv.states : null;
}

function cityExclusionNote(priv, state) {
  const list = priv && priv.cityExclusions;
  if (!Array.isArray(list) || !list.length || !state) return '';
  const suffix = ', ' + state;
  const hits = list.filter((item) => String(item || '').toUpperCase().endsWith(suffix));
  if (!hits.length) return '';
  return 'Not offered in: ' + hits.join('; ');
}

function termForProgram(priv, program) {
  const terms = ((priv && priv.programTerms) || []).filter((term) => term && term.program === program);
  return terms.find((term) => term.minLoan != null && term.maxLoan != null)
    || terms.find((term) => term.minLoan != null || term.maxLoan != null || term.ltvNote)
    || terms[0]
    || null;
}

function privateWhy(lender, state, program, term) {
  const priv = lender.private || {};
  const label = (term && term.label) || PROGRAM_LABELS[program] || 'loans';
  const range = term ? formatLoanRange(term.minLoan, term.maxLoan) : '';
  const ltv = term && term.ltvNote ? String(term.ltvNote) : '';
  const parts = [];
  if (range) parts.push(range);
  if (ltv) parts.push(ltv);
  const detail = parts.length ? ': ' + parts.join(', ') : '';
  const verified = formatLongDate(priv.verifiedAt);
  const stamp = verified ? ', verified ' + verified : '';
  return 'Publishes ' + label + ' for ' + stateName(state) + detail + " (from the lender's website" + stamp + ')';
}

function scorePrivateLender(lender, asset, state) {
  const wanted = ASSET_PROGRAMS[asset];
  if (!wanted || lender.privateLender !== true) return null;
  const priv = lender.private || {};
  const offered = new Set(priv.programs || []);
  let confirmed = null;
  let confirm = null;
  for (const program of wanted) {
    if (!offered.has(program)) continue;
    const list = coverageList(priv, program);
    const unconfirmed = priv.statesUnconfirmed && priv.statesUnconfirmed[state];
    const conditional = priv.statesConditional && priv.statesConditional[state] ? String(priv.statesConditional[state]) : '';
    if (unconfirmed) {
      if (!confirm) confirm = { program: program, note: String(unconfirmed) };
      continue;
    }
    if (Array.isArray(list) && list.indexOf(state) !== -1) {
      confirmed = { program: program, condition: conditional };
      break;
    }
    if (conditional) {
      confirmed = { program: program, condition: conditional };
      break;
    }
    if (list == null) {
      if (!confirm) confirm = { program: program, note: PRIVATE_CONFIRM_NOTE };
    }
  }
  const picked = confirmed || confirm;
  if (!picked) return null;
  const exclusion = cityExclusionNote(priv, state);
  let statesNote = confirmed ? (confirmed.condition || '') : (confirm.note || PRIVATE_CONFIRM_NOTE);
  if (exclusion) statesNote = statesNote ? statesNote + ' ' + exclusion : exclusion;
  const disclosure = String(lender.partnerDisclosure || '').trim();
  const featured = priv.featured === true && !!disclosure;
  const term = termForProgram(priv, picked.program);
  return {
    group: featured ? 'featured' : (confirmed ? 'private' : 'private_confirm'),
    kind: 'private',
    dollars: 0,
    count: 0,
    program: picked.program,
    term: term,
    statesNote: statesNote,
    why: privateWhy(lender, state, picked.program, term),
  };
}

function scoreLender(lender, asset, state, meta) {
  const quarter = (meta && meta.dataAsOf && meta.dataAsOf.quarter) || quarterLabel(lender.metrics && lender.metrics.reportDate) || 'the latest quarter';
  const year = ((meta && meta.sbaWindowStart) || '').slice(0, 4) || '';
  const since = year ? ' since ' + year : '';
  const place = stateName(state);
  const agencyType = lender.types.find(isAgencyType) || '';
  const storage = sbaBucket(lender, state, 'self_storage');
  const creSba = sbaBucket(lender, state, 'cre');
  const rv = sbaBucket(lender, state, 'rv');
  const all = sbaBucket(lender, state, 'all');
  const metrics = lender.metrics || {};

  if (asset === 'multifamily') {
    if (agencyType) {
      const why = agencyType === 'hud_map'
        ? 'HUD MAP-approved multifamily lender'
        : agencyType === 'fannie_dus'
          ? 'Fannie Mae DUS multifamily lender'
          : 'Freddie Mac Optigo multifamily lender';
      return { group: 'agency', kind: 'agency', dollars: 0, count: 0, program: agencyType, why: why };
    }
    if ((lender.types.indexOf('bank') !== -1 || lender.types.indexOf('credit_union') !== -1) && hasOffice(lender, state) && metrics.multifamily > 0) {
      return {
        group: lender.types.indexOf('credit_union') !== -1 ? 'credit_union' : 'bank',
        kind: 'balance',
        dollars: metrics.multifamily,
        count: 0,
        why: balanceWhy('multifamily loans', metrics.multifamily, lender, quarter),
      };
    }
  }

  if (asset === 'self_storage') {
    if (storage.count > 0) {
      return {
        group: 'sba',
        kind: 'sba',
        dollars: storage.dollars,
        count: storage.count,
        why: 'Funded ' + storage.count + ' SBA self-storage loan' + (storage.count === 1 ? '' : 's') + ' in ' + place + since,
      };
    }
    if (lender.types.indexOf('bank') !== -1 && hasOffice(lender, state) && metrics.cre > 0) {
      return {
        group: 'bank',
        kind: 'balance',
        dollars: metrics.cre,
        count: 0,
        why: balanceWhy('commercial real estate loans', metrics.cre, lender, quarter) + '. No self-storage-coded SBA loans in this state; matched on commercial real estate activity.',
      };
    }
  }

  if (asset === 'commercial') {
    if (lender.types.indexOf('bank') !== -1 && hasOffice(lender, state) && metrics.cre > 0) {
      let why = balanceWhy('commercial real estate loans', metrics.cre, lender, quarter);
      if (creSba.count > 0) {
        why += '. Also funded ' + creSba.count + ' SBA nonresidential loan' + (creSba.count === 1 ? '' : 's') + ' in ' + place + since;
      }
      return { group: 'bank', kind: 'balance', dollars: metrics.cre, count: creSba.count, why: why };
    }
    if (lender.types.indexOf('credit_union') !== -1 && hasOffice(lender, state) && metrics.cre > 0) {
      return {
        group: 'credit_union',
        kind: 'balance',
        dollars: metrics.cre,
        count: 0,
        why: balanceWhy('commercial real estate loans', metrics.cre, lender, quarter),
      };
    }
    if (creSba.count > 0) {
      return {
        group: 'sba',
        kind: 'sba',
        dollars: creSba.dollars,
        count: creSba.count,
        why: 'Funded ' + creSba.count + ' SBA commercial real estate loan' + (creSba.count === 1 ? '' : 's') + ' in ' + place + since,
      };
    }
  }

  if (asset === 'construction') {
    if ((lender.types.indexOf('bank') !== -1 || lender.types.indexOf('credit_union') !== -1) && hasOffice(lender, state) && metrics.construction > 0) {
      return {
        group: lender.types.indexOf('credit_union') !== -1 ? 'credit_union' : 'bank',
        kind: 'balance',
        dollars: metrics.construction,
        count: 0,
        why: balanceWhy('construction and land development loans', metrics.construction, lender, quarter),
      };
    }
  }

  if (asset === 'sba_commercial') {
    if (all.count > 0) {
      return {
        group: 'sba',
        kind: 'sba',
        dollars: all.dollars,
        count: all.count,
        why: 'Approved ' + all.count + ' SBA loan' + (all.count === 1 ? '' : 's') + ' in ' + place + ', ' + formatMoney(all.dollars) + ' total',
      };
    }
  }

  if (asset === 'mh_rv') {
    if (agencyType) {
      const program = agencyType === 'hud_map'
        ? 'HUD MAP-approved multifamily lender'
        : agencyType === 'fannie_dus'
          ? 'Fannie Mae DUS multifamily lender'
          : 'Freddie Mac Optigo lender. Freddie Mac describes its Conventional lenders as covering manufactured housing communities.';
      return {
        group: 'agency',
        kind: 'agency',
        dollars: 0,
        count: 0,
        program: agencyType,
        why: program + ' Confirm park lending directly.',
      };
    }
    if (rv.count > 0) {
      return {
        group: 'sba',
        kind: 'sba',
        dollars: rv.dollars,
        count: rv.count,
        why: 'Funded ' + rv.count + ' SBA RV park and campground loan' + (rv.count === 1 ? '' : 's') + ' in ' + place + since + '. Confirm park lending directly.',
      };
    }
    const proxy = (metrics.multifamily || 0) + (metrics.cre || 0);
    if ((lender.types.indexOf('bank') !== -1 || lender.types.indexOf('credit_union') !== -1) && hasOffice(lender, state) && proxy > 0) {
      return {
        group: lender.types.indexOf('credit_union') !== -1 ? 'credit_union' : 'bank',
        kind: 'balance',
        dollars: proxy,
        count: 0,
        why: 'Matched on multifamily / commercial real estate activity; confirm park lending directly.',
      };
    }
  }

  if (RESIDENTIAL_METRIC[asset]) {
    const matched = scorePrivateLender(lender, asset, state);
    if (matched) return matched;
    const metricKey = RESIDENTIAL_METRIC[asset];
    const dollars = metrics[metricKey] || 0;
    if (lender.types.indexOf('bank') !== -1 && hasOffice(lender, state) && dollars > 0) {
      return {
        group: 'bank',
        kind: 'balance',
        dollars: dollars,
        count: 0,
        why: balanceWhy('1-4 family residential loans', dollars, lender, quarter) + ' Confirm investor and rehab lending directly.',
      };
    }
  }

  if (partnerAllowed(lender, asset)) {
    return {
      group: 'partner',
      kind: 'partner',
      dollars: 0,
      count: 0,
      why: 'FORGE Partner',
    };
  }
  return null;
}

function compareScore(a, b) {
  if (a.kind === 'private' && b.kind === 'private') return 0;
  if (a.kind === 'agency' || b.kind === 'agency') {
    const ar = AGENCY_PROGRAM_RANK[a.program] == null ? 9 : AGENCY_PROGRAM_RANK[a.program];
    const br = AGENCY_PROGRAM_RANK[b.program] == null ? 9 : AGENCY_PROGRAM_RANK[b.program];
    if (ar !== br) return ar - br;
  }
  if (a.kind === 'sba' || b.kind === 'sba') {
    if (b.count !== a.count) return b.count - a.count;
    if (b.dollars !== a.dollars) return b.dollars - a.dollars;
    return 0;
  }
  if (b.dollars !== a.dollars) return b.dollars - a.dollars;
  return 0;
}

function badgesFor(lender) {
  const badges = [];
  for (const type of lender.types) {
    if (BADGE[type] && badges.indexOf(BADGE[type]) === -1) badges.push(BADGE[type]);
  }
  if (lender.partner === true && badges.indexOf('FORGE Partner') === -1) badges.push('FORGE Partner');
  return badges;
}

function officesInState(lender, state) {
  const list = ((lender.officesByState && lender.officesByState[state]) || []).slice();
  list.sort((a, b) => Number(b.main === true) - Number(a.main === true) || String(a.city).localeCompare(String(b.city)) || String(a.address).localeCompare(String(b.address)));
  return list;
}

function askArisPrompt(card, asset, state) {
  const assetLabel = ASSETS[asset] || asset;
  if (card.types && card.types.indexOf('private_lender') !== -1) {
    const program = card.programLabel || assetLabel;
    return "I'm looking at financing for a " + assetLabel + ' deal in ' + stateName(state) + '. The FORGE Lender Directory matched ' + card.name + ', and I asked about ' + program + ' financing. Help me prepare questions, the documents I will need, and a short intro email. Do not quote rates.';
  }
  const typeLabel = (card.badges || []).filter((badge) => badge !== 'FORGE Partner').join(', ') || 'lender';
  return "I'm looking at financing for a " + assetLabel + ' deal in ' + stateName(state) + '. The FORGE Lender Directory matched ' + card.name + ' (' + typeLabel + ') because ' + card.why + '. Help me prepare to contact them: what to ask, what documents to have ready, and a short intro email I can send.';
}

const BANK_BALANCE_LABELS = [
  ['multifamily', 'Multifamily (5+ units)'],
  ['cre', 'Commercial real estate'],
  ['construction', 'Construction & land'],
];

const DEPOSITORY_PROGRAMS = [
  ['sba_7a', 'SBA 7(a)'],
  ['sba_504', 'SBA 504'],
  ['sba_504_cdc', 'SBA 504'],
  ['hud_map', 'HUD / FHA Multifamily'],
  ['fannie_dus', 'Fannie Mae DUS'],
  ['freddie_optigo', 'Freddie Mac Optigo'],
];

const PROGRAM_ONLY_LABELS = [
  ['sba_7a', 'SBA 7(a) business & commercial real estate'],
  ['sba_504', 'SBA 504 owner-occupied commercial real estate'],
  ['sba_504_cdc', 'SBA 504 owner-occupied commercial real estate'],
  ['hud_map', 'HUD / FHA multifamily'],
  ['fannie_dus', 'Fannie Mae DUS multifamily'],
  ['freddie_optigo', 'Freddie Mac Optigo multifamily'],
];

const PRIVATE_LENDS_ON = [
  ['fix_and_flip', 'Fix & Flip / Rehab'],
  ['dscr_rental', 'DSCR Long-Term Rentals'],
  ['rental_portfolio', 'Rental Portfolio'],
  ['ground_up_construction', 'Ground-Up Construction'],
  ['bridge', 'Bridge'],
  ['multifamily_5plus', 'Multifamily (5+ units)'],
];

function positiveBalance(metrics, key) {
  if (!metrics || metrics[key] == null || metrics[key] === '') return false;
  const n = Number(metrics[key]);
  return Number.isFinite(n) && n > 0;
}

function pushUnique(list, label) {
  if (label && list.indexOf(label) === -1) list.push(label);
}

function labelsForTypes(types, rows) {
  const out = [];
  for (const row of rows) {
    if (types.indexOf(row[0]) !== -1) pushUnique(out, row[1]);
  }
  return out;
}

function publishedAmount(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function compactMoney(value) {
  const n = Math.abs(Number(value) || 0);
  if (n >= 1e6) {
    const scaled = Math.round((n / 1e6) * 10) / 10;
    return '$' + String(scaled).replace(/\.0$/, '') + 'M';
  }
  if (n >= 1e3) {
    const scaled = Math.round((n / 1e3) * 10) / 10;
    return '$' + String(scaled).replace(/\.0$/, '') + 'K';
  }
  return '$' + Math.round(n).toLocaleString('en-US');
}

function formatPublishedRange(minLoan, maxLoan) {
  const min = publishedAmount(minLoan);
  const max = publishedAmount(maxLoan);
  if (min == null && max == null) return '';
  if (min != null && max != null) return '(' + compactMoney(min) + '\u2013' + compactMoney(max) + ')';
  if (max != null) return '(up to ' + compactMoney(max) + ')';
  return '(' + compactMoney(min) + '+)';
}

function privateLendsOn(lender) {
  const priv = lender.private || {};
  const offered = new Set();
  for (const program of priv.programs || []) {
    if (program) offered.add(program);
  }
  for (const term of priv.programTerms || []) {
    if (term && term.program) offered.add(term.program);
  }
  const labels = [];
  for (const row of PRIVATE_LENDS_ON) {
    if (offered.has(row[0])) pushUnique(labels, row[1]);
  }
  if (!labels.length) return '';
  const range = formatPublishedRange(priv.minLoan, priv.maxLoan);
  return range ? labels.join(', ') + ' ' + range : labels.join(', ');
}

function bankLendsOn(lender) {
  const metrics = lender.metrics || {};
  const labels = [];
  for (const row of BANK_BALANCE_LABELS) {
    if (positiveBalance(metrics, row[0])) pushUnique(labels, row[1]);
  }
  if (positiveBalance(metrics, 'res14') || positiveBalance(metrics, 'res14First')) {
    pushUnique(labels, '1\u20134 unit residential');
  }
  if (positiveBalance(metrics, 'cons14')) pushUnique(labels, '1\u20134 unit construction');
  return labels.concat(labelsForTypes(lender.types || [], DEPOSITORY_PROGRAMS)).join(', ');
}

function creditUnionLendsOn(lender) {
  const metrics = lender.metrics || {};
  const labels = [];
  for (const row of BANK_BALANCE_LABELS) {
    if (positiveBalance(metrics, row[0])) pushUnique(labels, row[1]);
  }
  return labels.concat(labelsForTypes(lender.types || [], DEPOSITORY_PROGRAMS)).join(', ');
}

function lendsOn(lender) {
  if (!lender) return '';
  const types = lender.types || [];
  if (lender.privateLender === true || types.indexOf('private_lender') !== -1) return privateLendsOn(lender);
  if (types.indexOf('bank') !== -1) return bankLendsOn(lender);
  if (types.indexOf('credit_union') !== -1) return creditUnionLendsOn(lender);
  return labelsForTypes(types, PROGRAM_ONLY_LABELS).join(', ');
}

function toCard(lender, scored, state, asset, meta) {
  const offices = officesInState(lender, state);
  const card = {
    id: lender.id,
    name: lender.name,
    types: lender.types.slice(),
    badges: badgesFor(lender),
    section: (SECTION_LABEL[asset] && SECTION_LABEL[asset][scored.group]) || scored.group,
    group: scored.group,
    why: scored.why,
    lendsOn: lendsOn(lender),
    hq: lender.hq,
    website: lender.website || null,
    phone: lender.phone || null,
    email: lender.email || null,
    contact: lender.contact || null,
    localOffices: offices.slice(0, OFFICE_PREVIEW),
    localOfficeCount: offices.length,
    sources: lender.sources || [],
    partner: lender.partner === true,
    partnerDisclosure: lender.partner === true ? lender.partnerDisclosure : null,
  };
  if (lender.privateLender === true && lender.private) {
    const priv = lender.private;
    const term = scored.term || null;
    const featured = scored.group === 'featured';
    card.programs = (priv.programs || []).map((program) => PROGRAM_LABELS[program] || program);
    card.loanRange = term ? formatLoanRange(term.minLoan, term.maxLoan) : '';
    card.ltvNote = term && term.ltvNote ? term.ltvNote : null;
    card.statesNote = scored.statesNote || null;
    card.verifiedAt = priv.verifiedAt || null;
    card.featured = featured;
    card.partnerBadge = featured ? (priv.partnerBadge || null) : null;
    card.referralUrl = featured ? (priv.referralUrl || null) : null;
    card.programLabel = (term && term.label) || PROGRAM_LABELS[scored.program] || '';
  }
  card.askAris = askArisPrompt(card, asset, state);
  return card;
}

function searchLenders(dataset, query) {
  const input = query || {};
  const state = stateCode(input.state);
  if (!state) return { status: 400, error: 'Choose a state.' };
  const asset = String(input.asset || '');
  if (!ASSETS[asset]) return { status: 400, error: 'Choose what you are financing.' };
  const type = String(input.type || 'all');
  if (LENDER_TYPES.indexOf(type) === -1) return { status: 400, error: 'Unknown lender type.' };
  const min = Number(input.min || 0);
  if (MIN_PORTFOLIOS.indexOf(min) === -1) return { status: 400, error: 'Unknown minimum portfolio.' };
  const keyword = String(input.q || '').trim().toLowerCase();
  const offset = Math.max(0, Math.floor(Number(input.offset || 0) || 0));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(input.limit || PAGE_SIZE) || PAGE_SIZE)));
  const lenders = dataset && dataset.lenders ? dataset.lenders : [];
  const meta = (dataset && dataset.meta) || {};
  const order = GROUP_ORDER[asset];
  const matches = [];
  let partnerCount = 0;
  for (const lender of lenders) {
    if (lender.partner === true) partnerCount += 1;
    if (!passesType(lender, type)) continue;
    if (keyword && lender.name.toLowerCase().indexOf(keyword) === -1) continue;
    const scored = scoreLender(lender, asset, state, meta);
    if (!scored) continue;
    if (min > 0 && scored.kind !== 'private' && scored.dollars < min) continue;
    matches.push({ lender: lender, scored: scored });
  }
  matches.sort((a, b) => {
    const group = order.indexOf(a.scored.group) - order.indexOf(b.scored.group);
    if (group) return group;
    return compareScore(a.scored, b.scored) || a.lender.name.localeCompare(b.lender.name) || a.lender.id.localeCompare(b.lender.id);
  });
  const page = matches.slice(offset, offset + limit);
  return {
    status: 200,
    state: state,
    stateName: stateName(state),
    asset: asset,
    assetLabel: ASSETS[asset],
    total: matches.length,
    offset: offset,
    limit: limit,
    hasMore: offset + limit < matches.length,
    dataAsOf: meta.dataAsOf || null,
    partnerCount: partnerCount,
    emptyMessage: matches.length ? '' : EMPTY_MESSAGE,
    cards: page.map((item) => toCard(item.lender, item.scored, state, asset, meta)),
  };
}

function lenderLocations(dataset, id, stateValue) {
  const state = stateCode(stateValue);
  if (!id) return { status: 400, error: 'Choose a lender.' };
  if (!state) return { status: 400, error: 'Choose a state.' };
  const lenders = (dataset && dataset.lenders) || [];
  const lender = lenders.find((item) => item.id === id);
  if (!lender) return { status: 404, error: 'Lender not found.' };
  const offices = officesInState(lender, state);
  return { status: 200, id: lender.id, name: lender.name, state: state, total: offices.length, offices: offices };
}

function periodsAreNewer(next, previous) {
  if (!previous) return true;
  const prev = previous.periods || previous;
  const keys = ['fdic', 'ncua', 'sba', 'hud', 'fannie', 'freddie'];
  for (const key of keys) {
    if (!next || !next[key]) continue;
    if (!prev[key]) return true;
    if (String(next[key]) !== String(prev[key])) return true;
  }
  return false;
}

function readZip(buffer) {
  const zlib = require('zlib');
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let eocd = -1;
  const min = Math.max(0, buf.length - 22 - 65536);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP directory not found');
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const entries = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) throw new Error('Bad ZIP central directory');
    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.slice(offset + 46, offset + 46 + nameLen).toString('utf8');
    offset += 46 + nameLen + extraLen + commentLen;
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.slice(dataStart, dataStart + compSize);
    if (method === 0) entries[name] = compressed;
    else if (method === 8) entries[name] = zlib.inflateRawSync(compressed);
    else throw new Error('Unsupported ZIP method ' + method + ' for ' + name);
  }
  return entries;
}

function takeCsvRecords(text) {
  const records = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') records.push(row);
      row = [];
      start = i + 1;
    } else if (c !== '\r') {
      field += c;
    }
  }
  return { records: records, rest: text.slice(start) };
}

function recordsToObjects(records) {
  if (!records.length) return [];
  const header = records[0].map((cell) => String(cell || '').trim());
  const out = [];
  for (let i = 1; i < records.length; i++) {
    const row = records[i];
    if (!row.some((cell) => cell !== '')) continue;
    out.push(rowByHeader(header, row));
  }
  return out;
}

function parseCsv(text) {
  const extracted = takeCsvRecords(String(text || '').replace(/^\uFEFF/, '') + '\n');
  return recordsToObjects(extracted.records);
}

function quarterEndsBefore(now, count) {
  const date = now instanceof Date ? now : new Date(now || Date.now());
  const months = [3, 6, 9, 12];
  const days = { 3: 31, 6: 30, 9: 30, 12: 31 };
  let year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  let quarterMonth = 0;
  for (let i = months.length - 1; i >= 0; i--) {
    const candidate = months[i];
    if (candidate < month || (candidate === month && day >= 28)) {
      quarterMonth = candidate;
      break;
    }
  }
  if (!quarterMonth) {
    quarterMonth = 12;
    year -= 1;
  }
  const list = [];
  while (list.length < (count || 4)) {
    const mm = String(quarterMonth).padStart(2, '0');
    const dd = String(days[quarterMonth]).padStart(2, '0');
    list.push(year + '-' + mm + '-' + dd);
    quarterMonth -= 3;
    if (quarterMonth <= 0) {
      quarterMonth += 12;
      year -= 1;
    }
  }
  return list;
}

module.exports = {
  ASSET_PROGRAMS,
  ASSETS,
  BADGE,
  COUNT_KEYS,
  CRE_NAICS,
  EMPTY_MESSAGE,
  FULL_DISCLAIMER,
  GROUP_ORDER,
  LENDER_TYPES,
  MIN_PORTFOLIOS,
  OFFICE_PREVIEW,
  PAGE_SIZE,
  PROGRAM_LABELS,
  SCHEMA_VERSION,
  SHORT_NOTICE,
  SOURCE,
  STATES,
  STATE_NAMES,
  STORE_NAME,
  addOffice,
  aggregateSba504,
  aggregateSba7a,
  createSba504Sink,
  createSba7aSink,
  askArisPrompt,
  assembleLenders,
  assembleVersion,
  buildDataAsOf,
  certId,
  compareScore,
  countSources,
  formatMoney,
  formatPhone,
  indexDataset,
  keepPreviousAgency,
  lenderLocations,
  lendsOn,
  nameKey,
  normalizeFdic,
  normalizeNcua,
  normalizePartners,
  normalizePrivateLenders,
  normalizeWebsite,
  parseCsv,
  parseFannieHtml,
  parseFreddieHtml,
  parseHudText,
  periodsAreNewer,
  pickRows,
  quarterEndsBefore,
  quarterLabel,
  readZip,
  recordsToObjects,
  reportDate,
  sbaWindowStart,
  searchLenders,
  stateCode,
  stateName,
  takeCsvRecords,
  titleCaseName,
  validateVersion,
  withinBand,
};
