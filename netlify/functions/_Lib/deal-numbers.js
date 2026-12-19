// Sanitize CRM deal numbers stored on deals.deal_numbers.
// Unknown keys are dropped. Values are finite numbers at or above 0.
// Units must be a whole number. Interest rate is a percent from 0 to 100.

const NUMBER_KEYS = Object.freeze([
  'arv',
  'purchase_price',
  'repairs',
  'assignment_fee',
  'monthly_rent',
  'monthly_expenses',
  'entry_fee',
  'loan_balance',
  'interest_rate',
  'monthly_payment',
  'units',
  'annual_noi',
  'monthly_gross_income',
]);

const ALIASES = Object.freeze({
  arv: ['arv', 'after_repair_value', 'afterRepairValue'],
  purchase_price: ['purchase_price', 'purchasePrice', 'purchase', 'asking_price', 'askingPrice', 'offer_price', 'offerPrice'],
  repairs: ['repairs', 'rehab', 'rehab_estimate', 'rehabEstimate', 'repair_cost', 'repairCost', 'rehab_cost', 'rehabCost'],
  assignment_fee: ['assignment_fee', 'assignmentFee', 'est_assignment_fee', 'estAssignmentFee'],
  monthly_rent: ['monthly_rent', 'monthlyRent', 'rent'],
  monthly_expenses: ['monthly_expenses', 'monthlyExpenses', 'expenses'],
  entry_fee: ['entry_fee', 'entryFee', 'down_payment', 'downPayment'],
  loan_balance: ['loan_balance', 'loanBalance', 'existing_balance', 'existingBalance', 'loan'],
  interest_rate: ['interest_rate', 'interestRate', 'rate'],
  monthly_payment: ['monthly_payment', 'monthlyPayment', 'payment'],
  units: ['units', 'unit_count', 'unitCount'],
  annual_noi: ['annual_noi', 'annualNoi', 'noi'],
  monthly_gross_income: ['monthly_gross_income', 'monthlyGrossIncome', 'gross_income', 'grossIncome'],
});

const MAX_VALUE = 1e12;

function isMissingDealNumbersColumn(error) {
  const msg = String((error && (error.message || error.details || error.hint || error.code)) || error || '');
  return /deal_numbers/i.test(msg) && /column|schema cache|does not exist|42703/i.test(msg);
}

function parseNumber(value, key) {
  if (value == null || value === '') return { empty: true };
  if (typeof value === 'boolean' || Array.isArray(value) || (typeof value === 'object')) {
    return { error: key + ' must be a number.' };
  }
  const raw = String(value).replace(/[$,%\s]/g, '').trim();
  if (!raw) return { empty: true };
  const n = Number(raw);
  if (!Number.isFinite(n)) return { error: key + ' must be a number.' };
  if (n < 0) return { error: key + ' cannot be negative.' };
  if (n > MAX_VALUE) return { error: key + ' is too large.' };
  if (key === 'units' && Math.floor(n) !== n) return { error: 'units must be a whole number.' };
  if (key === 'interest_rate' && n > 100) return { error: 'interest_rate must be from 0 to 100.' };
  return { value: n };
}

function firstPresent(source, aliases) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return undefined;
  for (let i = 0; i < aliases.length; i += 1) {
    if (Object.prototype.hasOwnProperty.call(source, aliases[i])) return source[aliases[i]];
  }
  return undefined;
}

function sanitizeDealNumbers(input) {
  if (input == null || input === '') return { value: {} };
  let source = input;
  if (typeof input === 'string') {
    try { source = JSON.parse(input); }
    catch (err) { return { error: 'deal_numbers must be an object.' }; }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return { error: 'deal_numbers must be an object.' };
  }
  const nested = source.deal_numbers && typeof source.deal_numbers === 'object' && !Array.isArray(source.deal_numbers)
    ? source.deal_numbers
    : null;
  const bag = nested ? Object.assign({}, nested, source) : source;
  const value = {};
  for (let i = 0; i < NUMBER_KEYS.length; i += 1) {
    const key = NUMBER_KEYS[i];
    const raw = firstPresent(bag, ALIASES[key] || [key]);
    if (raw === undefined) continue;
    const parsed = parseNumber(raw, key);
    if (parsed.error) return parsed;
    if (!parsed.empty) value[key] = parsed.value;
  }
  return { value };
}

function presentDealNumbers(row) {
  const source = row && typeof row === 'object' ? row : {};
  const nested = source.deal_numbers != null ? source.deal_numbers : source.dealNumbers;
  const cleaned = sanitizeDealNumbers(nested || {});
  return cleaned.value || {};
}

module.exports = {
  NUMBER_KEYS,
  ALIASES,
  sanitizeDealNumbers,
  presentDealNumbers,
  isMissingDealNumbersColumn,
};
