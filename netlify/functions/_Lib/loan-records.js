// Loan and lien facts that ride on the existing property export.
//
// POST /v1/properties bills one export per property record returned.
// Requesting one field or fifty on that same record is still one export
// (PropertyRadar pay-per-record guide). These scalars are added to the
// Fields list of that existing Purchase=1 call. Nothing here calls
// GET /properties/{RadarID}, which would purchase that RadarID again.
//
// Transactions is omitted. Transaction history is a separate pay-per-record
// endpoint, GET /v1/properties/{RadarID}/transactions, billed per
// transaction returned (Limit is "the maximum number of records returned
// and billed"). The property schema lists a Transactions field, but the
// docs do not say that requesting it stays inside the one property export.
// Document images use that transactions endpoint and the documents
// endpoint, and only from the disabled loan-records function.

const LOAN_EXPORT_FIELDS = [
  'NumberLoans',
  'TotalLoanBalance',
  'FirstLenderOriginal',
  'FirstAmount',
  'FirstDate',
  'FirstRate',
  'FirstLoanType',
  'FirstTermInYears',
  // Second loan scalars on the same Purchase=1 export. PropertyRadar API
  // 5.4.0.0 lists these ids in the Fields enum for POST /v1/properties.
  // The export list titles them Second Loan Date, Term, Amount, Original
  // Lender, and Rate. There is no different id to substitute. A 400 or
  // 403 on the purchase call is retried once without this group so a
  // rejection of a second-loan field cannot blank out the rest of the search.
  'SecondDate',
  'SecondTermInYears',
  'SecondAmount',
  'SecondLenderOriginal',
  'SecondRate',
  'CLTV',
  'PropertyHasOpenLiens',
  'isFreeAndClear',
  'RecorderSearchURL',
];

const VENDOR_RE = /propertyradar/i;

function numberOrNull(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).replace(/[$,%\s,]/g, '');
  if (!text || VENDOR_RE.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

const MATURITY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// PropertyRadar returns the term as a year count (30, "30") or a label
// ("30 years", "15 yrs", "1 year"). "Other" and "Unknown" are enumerated
// labels, not terms. A plain Number() parse turns "30 years" into NaN
// because the word is still attached after the spaces are removed.
function termYearsOrNull(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) return null;
    return value;
  }
  const text = String(value).trim().replace(/\s+/g, ' ');
  if (!text || VENDOR_RE.test(text)) return null;
  if (/^(other|unknown)$/i.test(text)) return null;
  const match = text.match(/^(\d+)(?:\.0+)?(?:[\s-]*(?:years?|yrs?\.?))?$/i);
  if (!match) return null;
  const n = Number(match[1]);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function parseLoanDate(value) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!text || VENDOR_RE.test(text)) return null;
  let year;
  let month;
  let day;
  const ymd = text.match(/^(\d{4})-(\d{2})-(\d{2})/) || text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (ymd) {
    year = Number(ymd[1]);
    month = Number(ymd[2]);
    day = Number(ymd[3]);
  } else {
    const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!us) return null;
    month = Number(us[1]);
    day = Number(us[2]);
    year = Number(us[3]);
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) return null;
  return { year, month };
}

// Month and year only. Adding years on the calendar month keeps Feb 29
// from rolling into March. Null when the date or the term cannot be read.
function maturityLabel(dateValue, termValue) {
  const years = termYearsOrNull(termValue);
  const date = parseLoanDate(dateValue);
  if (years == null || !date) return null;
  return MATURITY_MONTHS[date.month - 1] + ' ' + (date.year + years);
}

function secondLoanPresent(loans) {
  return [loans.secondLender, loans.secondAmount, loans.secondDate, loans.secondRate, loans.secondTermYears]
    .some((value) => value != null && value !== '');
}

function estimatesClosed(loans) {
  return !loans || loans.numberLoans === 0 || loans.freeAndClear === true;
}

function withMaturity(loans) {
  const closed = estimatesClosed(loans);
  const allowSecond = !closed && loans.numberLoans !== 1 && secondLoanPresent(loans);
  return Object.assign({}, loans, {
    estimatedMaturity: closed ? null : maturityLabel(loans.date, loans.termYears),
    secondEstimatedMaturity: allowSecond ? maturityLabel(loans.secondDate, loans.secondTermYears) : null,
  });
}

function textOrNull(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text || VENDOR_RE.test(text)) return null;
  return text.slice(0, 180);
}

function flagOrNull(value) {
  if (value === true || value === 1 || value === '1' || value === 'true' || value === 'yes') return true;
  if (value === false || value === 0 || value === '0' || value === 'false' || value === 'no') return false;
  return null;
}

function safeRecorderUrl(value) {
  const text = textOrNull(value);
  if (!text) return null;
  let url;
  try { url = new URL(text); }
  catch (err) { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (VENDOR_RE.test(url.hostname) || VENDOR_RE.test(url.href)) return null;
  return url.toString().slice(0, 500);
}

function emptyLoans() {
  return {
    numberLoans: null,
    totalLoanBalance: null,
    lender: null,
    originalAmount: null,
    date: null,
    rate: null,
    type: null,
    termYears: null,
    estimatedMaturity: null,
    cltv: null,
    openLiens: null,
    freeAndClear: null,
    recorderUrl: null,
    secondLender: null,
    secondAmount: null,
    secondDate: null,
    secondRate: null,
    secondTermYears: null,
    secondEstimatedMaturity: null,
  };
}

function loansFromRadar(record) {
  const row = record || {};
  return withMaturity({
    numberLoans: numberOrNull(row.NumberLoans),
    totalLoanBalance: numberOrNull(row.TotalLoanBalance),
    lender: textOrNull(row.FirstLenderOriginal),
    originalAmount: numberOrNull(row.FirstAmount),
    date: textOrNull(row.FirstDate),
    rate: numberOrNull(row.FirstRate),
    type: textOrNull(row.FirstLoanType),
    termYears: termYearsOrNull(row.FirstTermInYears),
    cltv: numberOrNull(row.CLTV),
    openLiens: flagOrNull(row.PropertyHasOpenLiens),
    freeAndClear: flagOrNull(row.isFreeAndClear),
    recorderUrl: safeRecorderUrl(row.RecorderSearchURL),
    secondLender: textOrNull(row.SecondLenderOriginal),
    secondAmount: numberOrNull(row.SecondAmount),
    secondDate: textOrNull(row.SecondDate),
    secondRate: numberOrNull(row.SecondRate),
    secondTermYears: termYearsOrNull(row.SecondTermInYears),
  });
}

// Saved leads store the mapped shape, not the upstream field names.
// Unknown keys are dropped so a client cannot persist a transaction dump.
function loansFromStored(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const looksUpstream = [
    'NumberLoans', 'FirstAmount', 'FirstLenderOriginal', 'FirstDate', 'FirstTermInYears',
    'RecorderSearchURL', 'CLTV', 'isFreeAndClear', 'PropertyHasOpenLiens',
    'SecondDate', 'SecondTermInYears', 'SecondAmount', 'SecondLenderOriginal', 'SecondRate',
  ].some((key) => value[key] != null && value[key] !== '');
  if (looksUpstream) return loansFromRadar(value);
  return withMaturity({
    numberLoans: numberOrNull(value.numberLoans),
    totalLoanBalance: numberOrNull(value.totalLoanBalance),
    lender: textOrNull(value.lender),
    originalAmount: numberOrNull(value.originalAmount),
    date: textOrNull(value.date),
    rate: numberOrNull(value.rate),
    type: textOrNull(value.type),
    termYears: termYearsOrNull(value.termYears),
    cltv: numberOrNull(value.cltv),
    openLiens: flagOrNull(value.openLiens),
    freeAndClear: flagOrNull(value.freeAndClear),
    recorderUrl: safeRecorderUrl(value.recorderUrl),
    secondLender: textOrNull(value.secondLender),
    secondAmount: numberOrNull(value.secondAmount),
    secondDate: textOrNull(value.secondDate),
    secondRate: numberOrNull(value.secondRate),
    secondTermYears: termYearsOrNull(value.secondTermYears),
  });
}

function hasLoanFacts(loans) {
  if (!loans || typeof loans !== 'object') return false;
  return Object.keys(emptyLoans()).some((key) => loans[key] != null);
}

module.exports = {
  LOAN_EXPORT_FIELDS,
  emptyLoans,
  loansFromRadar,
  loansFromStored,
  hasLoanFacts,
  safeRecorderUrl,
  flagOrNull,
  numberOrNull,
  textOrNull,
  termYearsOrNull,
  maturityLabel,
};
