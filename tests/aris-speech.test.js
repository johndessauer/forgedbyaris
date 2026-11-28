// US-property currency and speech normalization.
// Synthetic fixtures only — no member records and no paid TTS calls.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const EDGE = path.join(ROOT, 'netlify', 'edge-functions');

async function loadSpeech() {
  return import(pathToFileURL(path.join(EDGE, 'lib', 'speech-text.js')).href);
}

async function loadEdge(file) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aris-speech-'));
  fs.copyFileSync(path.join(EDGE, file), path.join(dir, file.replace(/\.js$/, '.mjs')));
  fs.mkdirSync(path.join(dir, 'lib'));
  for (const file of fs.readdirSync(path.join(EDGE, 'lib'))) {
    if (file.endsWith('.js')) fs.copyFileSync(path.join(EDGE, 'lib', file), path.join(dir, 'lib', file));
  }
  fs.copyFileSync(path.join(EDGE, 'lib', 'speech-text.js'), path.join(dir, 'lib', 'speech-text.js'));
  fs.copyFileSync(path.join(EDGE, 'lib', 'membership.js'), path.join(dir, 'lib', 'membership.js'));
  const memoryLib = path.join(EDGE, 'lib', 'aris-memory.js');
  if (fs.existsSync(memoryLib)) fs.copyFileSync(memoryLib, path.join(dir, 'lib', 'aris-memory.js'));
  const resolveLib = path.join(EDGE, 'lib', 'resolve-uploads.js');
  if (fs.existsSync(resolveLib)) fs.copyFileSync(resolveLib, path.join(dir, 'lib', 'resolve-uploads.js'));
  const sanitizeLib = path.join(EDGE, 'lib', 'anthropic-messages.js');
  if (fs.existsSync(sanitizeLib)) fs.copyFileSync(sanitizeLib, path.join(dir, 'lib', 'anthropic-messages.js'));
  globalThis.__forgeTestMembership = async () => ({ ok: true, status: 200, memberId: 'mem_test', active: true, empire: true });
  return import(pathToFileURL(path.join(dir, file.replace(/\.js$/, '.mjs'))).href + '?t=' + Math.random());
}

const FRESH_PROFILE = {
  memberstack_id: 'mem_fresh',
  avatar_url: null,
  phone: null,
  why_q1: null,
  why_q2: null,
  why_q3: null,
  why_saved_at: null,
  preferences: {},
  calendar_feed_token: null,
  buy_box: null,
};

const EXISTING_PROFILE = {
  memberstack_id: 'mem_existing',
  preferences: { nudgeSensitivity: 'relaxed' },
  why_q1: 'Build income',
  buy_box: { fields: { markets: 'London' } },
  experience_level: 'intermediate',
};

const US_DEAL = 'Property address: 123 Main St, Austin, TX 78701. ARV: $185,000, MAO: $120,500.50, Spread: $-3,251.';
const UK_DEAL = 'This is a London property in the United Kingdom. Asking price £250,000. Do not convert.';

test('formatUsd uses US grouping for any browser locale and does not rescale', async () => {
  const { formatUsd } = await loadSpeech();
  assert.equal(formatUsd(185000.4), '$185,000');
  assert.equal(formatUsd(-3250.75), '$-3,251');
  assert.equal(formatUsd(0), '$0');
  assert.equal(formatUsd(Number.NaN), '$0');
  const german = Math.round(185000.4).toLocaleString('de-DE');
  assert.equal(german, '185.000');
  assert.notEqual(formatUsd(185000.4), `$${german}`);
});

test('fresh profile, existing profile, and en-GB browser all default to USD', async () => {
  const { analysisCurrencyInstruction } = await loadSpeech();
  const fresh = analysisCurrencyInstruction({ text: US_DEAL, profile: FRESH_PROFILE, browserLocale: 'en-GB' });
  const existing = analysisCurrencyInstruction({ text: US_DEAL, profile: EXISTING_PROFILE, browserLocale: 'en-US' });
  const noSettings = analysisCurrencyInstruction({ text: US_DEAL, profile: null, browserLocale: null });
  assert.equal(fresh, existing);
  assert.equal(fresh, noSettings);
  assert.match(fresh, /United States dollars/);
  assert.match(fresh, /No non-US currency was requested/);
  assert.doesNotMatch(fresh, /explicitly used GBP/);
  assert.match(fresh, /new account with no settings/);
});

test('explicit foreign context is kept and is not converted', async () => {
  const { analysisCurrencyInstruction } = await loadSpeech();
  const gbp = analysisCurrencyInstruction({
    text: UK_DEAL,
    profile: FRESH_PROFILE,
    browserLocale: 'en-US',
  });
  assert.match(gbp, /explicitly used GBP/);
  assert.match(gbp, /Do not convert/);
  assert.match(gbp, /do not relabel it as dollars/i);

  const switched = analysisCurrencyInstruction({
    messages: [
      { role: 'user', content: US_DEAL },
      { role: 'assistant', content: 'That ARV is one hundred eighty-five thousand pounds.' },
      { role: 'user', content: UK_DEAL },
    ],
    profile: EXISTING_PROFILE,
    browserLocale: 'en-GB',
  });
  assert.match(switched, /explicitly used GBP/);

  const assistantMistakeDoesNotStick = analysisCurrencyInstruction({
    messages: [
      { role: 'user', content: US_DEAL },
      { role: 'assistant', content: 'The ARV is £185,000 pounds.' },
      { role: 'user', content: 'What is the biggest risk?' },
    ],
  });
  assert.match(assistantMistakeDoesNotStick, /No non-US currency was requested/);
});

test('an older explicit currency still applies when the newest line does not name one', async () => {
  const { analysisCurrencyInstruction } = await loadSpeech();
  const text = analysisCurrencyInstruction({
    messages: [
      { role: 'user', content: UK_DEAL },
      { role: 'user', content: 'Tell me more about the risk.' },
    ],
  });
  assert.match(text, /explicitly used GBP/);
});

test('speech spells USD as words, keeps explicit pounds, and does not convert the amount', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const spoken = normalizeSpeechText(
    '**ARV** is $185,000 pounds. MAO is $120,500.50. Spread is $-3,251 and cash flow is -$1,250.50 or ($1,250.50). ' +
    'A UK asking price of £250,000 ($315,000) stays put. Also 100 GBP and USD 80.'
  );
  assert.match(spoken, /after-repair value is one hundred eighty-five thousand dollars/);
  assert.doesNotMatch(spoken, /one hundred eighty-five thousand pounds/);
  assert.match(spoken, /maximum allowable offer is one hundred twenty thousand five hundred dollars and fifty cents/);
  assert.match(spoken, /Spread is negative three thousand two hundred fifty-one dollars/);
  assert.match(spoken, /negative one thousand two hundred fifty dollars and fifty cents or \(one thousand two hundred fifty dollars and fifty cents\)/);
  assert.match(spoken, /two hundred fifty thousand pounds \(three hundred fifteen thousand dollars\)/);
  assert.match(spoken, /one hundred pounds/);
  assert.match(spoken, /eighty dollars/);
  assert.equal(spoken.includes('£'), false);
  assert.equal(spoken.includes('$'), false);
  assert.equal(/\d/.test(spoken), false);
});

test('explicit code after a dollar sign follows the code and does not convert', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const spoken = normalizeSpeechText('The figure given as $250,000 GBP is not a US amount. A$185,000 and C$90 are separate.');
  assert.match(spoken, /as two hundred fifty thousand pounds/);
  assert.doesNotMatch(spoken, /two hundred fifty thousand dollars/);
  assert.match(spoken, /one hundred eighty-five thousand Australian dollars/);
  assert.match(spoken, /ninety Canadian dollars/);
});

test('abbreviations expand on word boundaries and leave ARIS, URLs, HTML, and lookalike words', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const spoken = normalizeSpeechText(
    'ARIS reviews ARV, MAO, LTV 75%, LTC, DSCR 1.25, DCR 1.10, ROI, NOI, and cap rate 6.5%. ' +
    'HARVARD CARVING NOISE MAOIST capacity recap rate. ' +
    'See https://example.com/ARV?price=$100 and <span class="ARV">$50</span>.'
  );
  assert.match(spoken, /^ARIS reviews after-repair value/);
  assert.match(spoken, /maximum allowable offer/);
  assert.match(spoken, /loan-to-value seventy-five percent/);
  assert.match(spoken, /loan-to-cost/);
  assert.match(spoken, /debt-service coverage ratio one point two five/);
  assert.match(spoken, /debt coverage ratio one point one zero/);
  assert.match(spoken, /return on investment/);
  assert.match(spoken, /net operating income/);
  assert.match(spoken, /capitalization rate six point five percent/);
  assert.match(
    normalizeSpeechText('NOI / cap rate = $1,200,000 and LTV = 0.75.'),
    /net operating income or capitalization rate equals one million two hundred thousand dollars and loan-to-value equals zero point seven five\./
  );
  assert.match(spoken, /HARVARD CARVING NOISE MAOIST capacity recap rate/);
  assert.doesNotMatch(spoken, /https?:\/\//);
  assert.doesNotMatch(spoken, /one hundred dollars/);
  assert.match(spoken, /<span class="ARV">fifty dollars<\/span>/);
  const prose = spoken.split('See')[0];
  assert.doesNotMatch(prose, /\bARV\b/);
  assert.doesNotMatch(prose, /\bROI\b/);
  assert.doesNotMatch(prose, /\bMAO\b/);
});

test('a partial token is not expanded, and the speech cap does not cut an amount', async () => {
  const { normalizeSpeechText, prepareSpeechText } = await loadSpeech();
  assert.equal(normalizeSpeechText('The AR'), 'The AR');
  assert.match(normalizeSpeechText('The ARV'), /after-repair value/);

  assert.equal(
    normalizeSpeechText('$1,234.56 stays whole'),
    'one thousand two hundred thirty-four dollars and fifty-six cents stays whole'
  );

  const head = 'word '.repeat(8);
  const cut = prepareSpeechText(`${head}$1,234.56 stays whole`, 48);
  assert.ok(cut.length <= 48, cut);
  assert.equal(cut.includes('$'), false);
  assert.equal(cut.includes('1,234'), false);
  assert.equal(/\d/.test(cut), false);
  assert.ok(cut.startsWith('word'));
});

test('spoken numbers follow the approved pronunciation list', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const cases = [
    ['186,421 dollars', 'one hundred eighty-six thousand four hundred twenty-one dollars'],
    ['$186,421', 'one hundred eighty-six thousand four hundred twenty-one dollars'],
    ['185,000 dollars', 'one hundred eighty-five thousand dollars'],
    ['1,200,000 dollars', 'one million two hundred thousand dollars'],
    ['$1,200,000', 'one million two hundred thousand dollars'],
    ['120,500.50 dollars', 'one hundred twenty thousand five hundred dollars and fifty cents'],
    ['$120,500.50', 'one hundred twenty thousand five hundred dollars and fifty cents'],
    ['$120,500.00', 'one hundred twenty thousand five hundred dollars'],
    ['negative 3,251 dollars', 'negative three thousand two hundred fifty-one dollars'],
    ['$-3,251', 'negative three thousand two hundred fifty-one dollars'],
    ['$101', 'one hundred one dollars'],
    ['$1', 'one dollar'],
    ['$1.01', 'one dollar and one cent'],
    ['75%', 'seventy-five percent'],
    ['6.5%', 'six point five percent'],
    ['0.75 LTV', 'zero point seven five loan-to-value'],
    ['DSCR 1.25', 'debt-service coverage ratio one point two five'],
    ['78701', 'seven eight seven oh one'],
    ['06103', 'oh six one oh three'],
    ['33101-1234', 'three three one oh one, one two three four'],
    ['12345-6789', 'one two three four five, six seven eight nine'],
    ['512-555-0123', 'five one two, five five five, oh one two three'],
    ['(512) 555-0123', 'five one two, five five five, oh one two three'],
    ['512.555.0123', 'five one two, five five five, oh one two three'],
    ['555-123-4567', 'five five five, one two three, four five six seven'],
    ['property ID 83702', 'property ID eight three seven oh two'],
    ['123 Main St', '123 Main St'],
    ['100 NE 45th', '100 NE 45th'],
    ['12345 Main St', '12345 Main St'],
    ['Built in 2026.', 'Built in 2026.'],
    ['A 1998 roof.', 'A 1998 roof.'],
    ['1998-2026', '1998 to 2026'],
    [
      '123 Main St, Austin, TX 78701 was built in 1998 and refinanced in 2026.',
      '123 Main St, Austin, Texas seven eight seven oh one was built in 1998 and refinanced in 2026.',
    ],
    [
      'Call (512) 555-0123 about the $186,421 offer at 78701.',
      'Call five one two, five five five, oh one two three about the one hundred eighty-six thousand four hundred twenty-one dollars offer at seven eight seven oh one.',
    ],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }

  const whole = normalizeSpeechText('$186,421');
  assert.equal(whole.includes(' and '), false);
  const cents = normalizeSpeechText('$120,500.50');
  const [dollars, minor] = cents.split(' and ');
  assert.equal(dollars.includes(' and '), false);
  assert.equal(minor, 'fifty cents');
  const phone = normalizeSpeechText('555-123-4567');
  assert.doesNotMatch(phone, /hundred|thousand|fifty/);
});

test('formulas speak math operators and leave prose hyphens alone', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const cap = 'Example: A property generates $18,000 NOI and you paid $200,000.\n$18,000 ÷ $200,000 = 9% cap rate';
  assert.equal(
    normalizeSpeechText(cap),
    'Example: A property generates eighteen thousand dollars net operating income and you paid two hundred thousand dollars. eighteen thousand dollars divided by two hundred thousand dollars equals nine percent capitalization rate'
  );

  const cases = [
    ['$18,000 / $200,000 = 9% cap rate', 'eighteen thousand dollars divided by two hundred thousand dollars equals nine percent capitalization rate'],
    ['$18,000 ÷ $200,000', 'eighteen thousand dollars divided by two hundred thousand dollars'],
    ['NOI divided by the purchase price', 'net operating income divided by the purchase price'],
    ['Divide the NOI. The income was divided. It is divided by the price.', 'Divide the net operating income. The income was divided. It is divided by the price.'],
    ['$18,000 × $2', 'eighteen thousand dollars times two dollars'],
    ['$18,000 * $2', 'eighteen thousand dollars times two dollars'],
    ['$18,000 · $2', 'eighteen thousand dollars times two dollars'],
    ['Multiply the rent. Rent is multiplied by twelve. Twelve times the rent.', 'Multiply the rent. Rent is multiplied by twelve. Twelve times the rent.'],
    ['The lot is 50 x 100.', 'The lot is 50 x 100.'],
    ['$200,000 - $18,000', 'two hundred thousand dollars minus eighteen thousand dollars'],
    ['$200,000 − $18,000', 'two hundred thousand dollars minus eighteen thousand dollars'],
    ['$200,000 – $18,000', 'two hundred thousand dollars minus eighteen thousand dollars'],
    ['200,000 - 18,000', 'two hundred thousand minus eighteen thousand'],
    ['Subtract repairs. The price minus repairs. A subtracted fee is less than the ARV.', 'Subtract repairs. The price minus repairs. A subtracted fee is less than the after-repair value.'],
    ['the spread - which is the risk', 'the spread - which is the risk'],
    ['a well-known plan', 'a well-known plan'],
    ['1998-2026', '1998 to 2026'],
    ['1998 - 2026', '1998 to 2026'],
    ['123-125 Main St', '123 to 125 Main St'],
    ['$18,000 + $2,000 = $20,000', 'eighteen thousand dollars plus two thousand dollars equals twenty thousand dollars'],
    ['Add the fee. Added value is a plus.', 'Add the fee. Added value is a plus.'],
    ['2 * 3 * 4', '2 times 3 times 4'],
    ['See the * note', 'See the note'],
    ['Call * now', 'Call now'],
    ['*NOI*', 'net operating income'],
    ['and/or the NOI', 'and or the net operating income'],
    ['w/ the seller', 'w/ the seller'],
    ['closed on 11/12/2026', 'closed on November 12th, 2026'],
    ['See https://example.com/ARV?price=$100', 'See'],
    ['512-555-0123', 'five one two, five five five, oh one two three'],
    ['property ID 83702', 'property ID eight three seven oh two'],
    ['123 Main St, Austin, TX 78701', '123 Main St, Austin, Texas seven eight seven oh one'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
});

test('currency suffixes are spoken as thousand, million, and billion', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const cases = [
    ['$40K', 'forty thousand dollars'],
    ['$16K', 'sixteen thousand dollars'],
    ['$40k', 'forty thousand dollars'],
    ['$1K', 'one thousand dollars'],
    ['$1.5M', 'one point five million dollars'],
    ['$1.5m', 'one point five million dollars'],
    ['$1M', 'one million dollars'],
    ['$1.5MM', 'one point five million dollars'],
    ['$1.5mm', 'one point five million dollars'],
    ['$2B', 'two billion dollars'],
    ['$2b', 'two billion dollars'],
    ['$2.25B', 'two point two five billion dollars'],
    ['$1,500K', 'one thousand five hundred thousand dollars'],
    ['-$16K', 'negative sixteen thousand dollars'],
    ['($40K)', '(forty thousand dollars)'],
    ['$200,000 - $40K', 'two hundred thousand dollars minus forty thousand dollars'],
    ['£2.5M', 'two point five million pounds'],
    ['A$1.5M', 'one point five million Australian dollars'],
    ['USD 40K', 'forty thousand dollars'],
    ['$40K GBP', 'forty thousand pounds'],
    ['The rehab is $40K.', 'The rehab is forty thousand dollars.'],
    // A spaced word that merely starts with K is not a scale.
    ['$40 Kitchen', 'forty dollars Kitchen'],
    ['$185,000', 'one hundred eighty-five thousand dollars'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
});

test('period slashes are per-unit and formula slashes stay divided by', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const cases = [
    ['$1,967/mo', 'one thousand nine hundred sixty-seven dollars per month'],
    ['$1,967/MO', 'one thousand nine hundred sixty-seven dollars per month'],
    ['$1,967/Mo', 'one thousand nine hundred sixty-seven dollars per month'],
    ['$1,967/month', 'one thousand nine hundred sixty-seven dollars per month'],
    ['Kansas City, MO', 'Kansas City, Missouri'],
    ['$1,967 / mo', 'one thousand nine hundred sixty-seven dollars per month'],
    ['$500/yr', 'five hundred dollars per year'],
    ['$500/year', 'five hundred dollars per year'],
    ['$100/wk', 'one hundred dollars per week'],
    ['$50/day', 'fifty dollars per day'],
    ['$18/sf', 'eighteen dollars per square foot'],
    ['$18/sqft', 'eighteen dollars per square foot'],
    ['$18/sq ft', 'eighteen dollars per square foot'],
    ['$18 / SQ FT', 'eighteen dollars per square foot'],
    ['$2,000/unit', 'two thousand dollars per unit'],
    ['$18,000 / $200,000', 'eighteen thousand dollars divided by two hundred thousand dollars'],
    ['$18,000 / $200,000 = 9%', 'eighteen thousand dollars divided by two hundred thousand dollars equals nine percent'],
    ['NOI / cap rate', 'net operating income or capitalization rate'],
    // A slash between words is "or". A dollar slash stays division.
    ['rent/monthly', 'rent or monthly'],
    ['buy/hold', 'buy or hold'],
    ['closed on 11/12/2026', 'closed on November 12th, 2026'],
    ['and/or the NOI', 'and or the net operating income'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
});

test('PITI is spoken in full, the same way DSCR and ARV are', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  assert.equal(
    normalizeSpeechText('PITI'),
    'principal, interest, taxes, and insurance'
  );
  assert.equal(
    normalizeSpeechText('piti'),
    'principal, interest, taxes, and insurance'
  );
  assert.equal(
    normalizeSpeechText('$1,967/mo PITI'),
    'one thousand nine hundred sixty-seven dollars per month principal, interest, taxes, and insurance'
  );
  assert.equal(normalizeSpeechText('pity'), 'pity');
  assert.equal(normalizeSpeechText('PITIFUL'), 'PITIFUL');
  assert.equal(
    normalizeSpeechText('DSCR and ARV and PITI'),
    'debt-service coverage ratio and after-repair value and principal, interest, taxes, and insurance'
  );
});

test('TCPA, DNC, and CRM are spoken only as whole capital words', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const cases = [
    ['Check TCPA, the DNC list, and the CRM.', 'Check T C P A, the do not call list, and the C R M.'],
    ['TCPA.', 'T C P A.'],
    ['DNC.', 'do not call.'],
    ['Update the CRM before you call.', 'Update the C R M before you call.'],
    ['the DNC in IN', 'the do not call in Indiana'],
    ['CRM in TX', 'C R M in Texas'],
    ['tcpa, dnc, and crm stay written.', 'tcpa, dnc, and crm stay written.'],
    ['Tcpa, Dnc, and Crm stay written.', 'Tcpa, Dnc, and Crm stay written.'],
    ['TCPAs, DNCR, and CRMS stay written.', 'TCPAs, DNCR, and CRMS stay written.'],
    ['microcrm stays written.', 'microcrm stays written.'],
    ['The dancer and the document are sacred.', 'The dancer and the document are sacred.'],
    ['and call', 'and call'],
    ['Dec 2 and the CRM', 'December 2nd and the C R M'],
    ['piti and DSCR', 'principal, interest, taxes, and insurance and debt-service coverage ratio'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
});

test('a number glued to x is times, and a spaced or buried x is not', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const cases = [
    ['1.25x', 'one point two five times'],
    ['2x', 'two times'],
    ['2X', 'two times'],
    ['10x leverage', 'ten times leverage'],
    ['1,250x', 'one thousand two hundred fifty times'],
    ['DSCR 1.25x', 'debt-service coverage ratio one point two five times'],
    ['DSCR 1.25x.', 'debt-service coverage ratio one point two five times.'],
    ['DSCR 1.25', 'debt-service coverage ratio one point two five'],
    ['50 x 100', '50 x 100'],
    ['The lot is 50 x 100.', 'The lot is 50 x 100.'],
    ['1.25 x', '1.25 x'],
    ['2x4', '2x4'],
    ['0xFF', '0xFF'],
    ['0x1F', '0x1F'],
    ['60xmax', '60xmax'],
    ['extra', 'extra'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
});

test('cash-on-cash and a leading tilde or almost-equal sign are spoken', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const cases = [
    ['CoC', 'cash-on-cash'],
    ['COC', 'cash-on-cash'],
    ['coc', 'cash-on-cash'],
    ['CoCR', 'cash-on-cash return'],
    ['COCR', 'cash-on-cash return'],
    ['CoC return', 'cash-on-cash return'],
    ['CoC returns', 'cash-on-cash returns'],
    ['CoC ~23%', 'cash-on-cash about twenty-three percent'],
    ['COC ~23%', 'cash-on-cash about twenty-three percent'],
    ['CoC~23%', 'cash-on-cash about twenty-three percent'],
    ['~23%', 'about twenty-three percent'],
    ['~$5,000', 'about five thousand dollars'],
    ['~ $5,000', 'about five thousand dollars'],
    ['(~$5,000)', '(about five thousand dollars)'],
    ['≈23%', 'about twenty-three percent'],
    ['≈ $5,000', 'about five thousand dollars'],
    ['≈$5,000', 'about five thousand dollars'],
    ['~USD 40K', 'about forty thousand dollars'],
    ['a ~ b', 'a ~ b'],
    ['use ≈ for', 'use ≈ for'],
    ['Denver, CO and CoC ~23%', 'Denver, Colorado and cash-on-cash about twenty-three percent'],
    ['cocoa', 'cocoa'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
});

test('loan terms are spoken and a slash rate stays per month', async () => {
  const { prepareSpeechText, normalizeSpeechText } = await loadSpeech();
  const cases = [
    ['30-yr', 'thirty-year'],
    ['30 yr', 'thirty-year'],
    ['30yr', 'thirty-year'],
    ['30-YR', 'thirty-year'],
    ['5-yr', 'five-year'],
    ['5 yr', 'five-year'],
    ['5yr', 'five-year'],
    ['5 yrs', 'five years'],
    ['5-yrs', 'five years'],
    ['5yrs', 'five years'],
    ['15 yrs', 'fifteen years'],
    ['yrs', 'years'],
    ['over several yrs', 'over several years'],
    ['6 mo', 'six-month'],
    ['6mo', 'six-month'],
    ['18-mo', 'eighteen-month'],
    ['18-MO', 'eighteen-month'],
    ['6 mos', 'six months'],
    ['18-mos', 'eighteen months'],
    ['18-mo balloon', 'eighteen-month balloon'],
    ['5.25% interest, 30-yr', 'five point two five percent interest, thirty-year'],
    ['$1,967/mo', 'one thousand nine hundred sixty-seven dollars per month'],
    ['$1,967/mo PITI', 'one thousand nine hundred sixty-seven dollars per month principal, interest, taxes, and insurance'],
    ['$500/yr', 'five hundred dollars per year'],
    ['Kansas City, MO', 'Kansas City, Missouri'],
    ['the mo stays', 'the mo stays'],
    ['30-year', '30-year'],
    ['18-month balloon', '18-month balloon'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
  assert.equal(
    prepareSpeechText('5.25% interest, 30-yr'),
    'five point two five percent interest, thirty-year'
  );
  assert.equal(prepareSpeechText('18-mo balloon'), 'eighteen-month balloon');
});

test('listening-check lines keep amounts, ZIPs, phones, and formulas', async () => {
  const { prepareSpeechText } = await loadSpeech();
  const cases = [
    [
      '$185,000 purchase, $40K rehab, ARV $250,000',
      'one hundred eighty-five thousand dollars purchase, forty thousand dollars rehab, after-repair value two hundred fifty thousand dollars',
    ],
    [
      '$1,967/mo PITI',
      'one thousand nine hundred sixty-seven dollars per month principal, interest, taxes, and insurance',
    ],
    [
      'Cap rate = $18,000 / $200,000 = 9%',
      'capitalization rate equals eighteen thousand dollars divided by two hundred thousand dollars equals nine percent',
    ],
    ['5.25% interest, 30-yr', 'five point two five percent interest, thirty-year'],
    ['DSCR 1.25x', 'debt-service coverage ratio one point two five times'],
    ['ZIP 75201', 'ZIP seven five two oh one'],
    ['call (214) 555-0147', 'call two one four, five five five, oh one four seven'],
    ['CoC ~23%', 'cash-on-cash about twenty-three percent'],
    [
      'Subject-To with $16K cash to seller',
      'Subject-To with sixteen thousand dollars cash to seller',
    ],
    ['ARV − rehab × 70%', 'after-repair value minus rehab times seventy percent'],
    ['$185,000', 'one hundred eighty-five thousand dollars'],
    ['50 x 100', '50 x 100'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(prepareSpeechText(input), expected, input);
  }
});

test('deal analyzer, capital radar, and market oracle pin US grouping', () => {
  const analyzer = fs.readFileSync(path.join(ROOT, 'deal-analyzer.html'), 'utf8');
  assert.match(analyzer, /function fmt\(n\) \{ return '\$' \+ Math\.round\(n\)\.toLocaleString\('en-US'\); \}/);
  assert.match(analyzer, /Property address: \$\{propertyAddress\}/);
  assert.match(analyzer, /United States dollars, the Deal Analyzer's unit/);
  assert.doesNotMatch(analyzer, /Math\.round\(n\)\.toLocaleString\(\)/);

  const capital = fs.readFileSync(path.join(ROOT, 'capital-radar.html'), 'utf8');
  assert.match(capital, /toLocaleString\('en-US'\)/);
  assert.doesNotMatch(capital, /toLocaleString\(\)/);

  const oracle = fs.readFileSync(path.join(ROOT, 'market-oracle.html'), 'utf8');
  assert.match(oracle, /n\.toLocaleString\('en-US'\)/);
  assert.match(oracle, /US dollars from US Census figures/);
  assert.match(oracle, /Harter Heights, 46617/);
  assert.match(oracle, /cite only these; never invent/i);
  assert.match(oracle, /Authorization.*Bearer/);
});

test('a fresh profile row does not store a currency or locale', () => {
  const src = fs.readFileSync(path.join(ROOT, 'netlify', 'functions', 'profile-data.js'), 'utf8');
  const insertAt = src.indexOf('.insert(');
  assert.ok(insertAt > 0);
  const insert = src.slice(insertAt, insertAt + 180);
  assert.match(insert, /memberstack_id/);
  assert.doesNotMatch(insert, /currency|locale|gbp|usd/i);
  assert.match(src, /preferences: \{\}/);
});

const POSTAL_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts',
  MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
  NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
  VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  DC: 'District of Columbia',
};

test('city/state pairs for all 50 states and DC are spoken as names', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  assert.equal(Object.keys(POSTAL_NAMES).length, 51);
  for (const [abbr, name] of Object.entries(POSTAL_NAMES)) {
    assert.equal(normalizeSpeechText(`Springfield, ${abbr}`), `Springfield, ${name}`, abbr);
    assert.equal(normalizeSpeechText(`Springfield, ${abbr}.`), `Springfield, ${name}.`, abbr);
  }
});

test('addresses, ZIPs, and market phrases use the state name', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  assert.equal(normalizeSpeechText('Dallas, TX'), 'Dallas, Texas');
  assert.equal(normalizeSpeechText('Dallas, Tx'), 'Dallas, Texas');
  assert.equal(normalizeSpeechText('DALLAS, TX'), 'DALLAS, Texas');
  assert.equal(normalizeSpeechText('SOUTH BEND, IN'), 'SOUTH BEND, Indiana');
  assert.equal(normalizeSpeechText('Miami, FL 33101'), 'Miami, Florida three three one oh one');
  assert.equal(normalizeSpeechText('Miami, FL 33101-1234'), 'Miami, Florida three three one oh one, one two three four');
  assert.equal(
    normalizeSpeechText('Property address: 123 Main St, Austin, TX 78701. ARV: $185,000, MAO: $120,500.50.'),
    'Property address: 123 Main St, Austin, Texas seven eight seven oh one. after-repair value: one hundred eighty-five thousand dollars, maximum allowable offer: one hundred twenty thousand five hundred dollars and fifty cents.'
  );
  assert.equal(normalizeSpeechText('St. Louis, MO'), 'St. Louis, Missouri');
  assert.equal(normalizeSpeechText('Winston-Salem, NC'), 'Winston-Salem, North Carolina');
  assert.equal(normalizeSpeechText("O'Fallon, IL"), "O'Fallon, Illinois");
  assert.equal(normalizeSpeechText('Fort Worth, TX'), 'Fort Worth, Texas');
  assert.equal(normalizeSpeechText('Washington, DC'), 'Washington, District of Columbia');
  assert.equal(normalizeSpeechText('Washington, D.C.'), 'Washington, District of Columbia');
  assert.equal(normalizeSpeechText('Washington, D.C. 20001'), 'Washington, District of Columbia two oh oh oh one');
  assert.equal(normalizeSpeechText('Crown Point, IN 46307'), 'Crown Point, Indiana four six three oh seven');
  assert.equal(normalizeSpeechText('South Bend, IN'), 'South Bend, Indiana');
  assert.equal(normalizeSpeechText('123 main st, south bend, IN'), '123 main st, south bend, Indiana');
  assert.equal(normalizeSpeechText('Portland, OR'), 'Portland, Oregon');
  assert.equal(normalizeSpeechText('Portland, OR 97201'), 'Portland, Oregon nine seven two oh one');
  assert.equal(normalizeSpeechText('Portland, ME'), 'Portland, Maine');
  assert.equal(normalizeSpeechText('Tulsa, OK'), 'Tulsa, Oklahoma');
  assert.equal(normalizeSpeechText('Honolulu, HI 96813'), 'Honolulu, Hawaii nine six eight one three');
  assert.equal(normalizeSpeechText('Baltimore, MD 21201'), 'Baltimore, Maryland two one two oh one');
  assert.equal(normalizeSpeechText('New Orleans, LA 70112'), 'New Orleans, Louisiana seven oh one one two');
  assert.equal(normalizeSpeechText('Denver, CO'), 'Denver, Colorado');
  assert.equal(normalizeSpeechText('Seattle, WA'), 'Seattle, Washington');
  assert.equal(normalizeSpeechText('Boise, ID 83702'), 'Boise, Idaho eight three seven oh two');
  assert.equal(normalizeSpeechText('Boise ID 83702'), 'Boise Idaho eight three seven oh two');
  assert.equal(normalizeSpeechText('Omaha, NE 68102'), 'Omaha, Nebraska six eight one oh two');
  assert.equal(normalizeSpeechText('Hartford, CT'), 'Hartford, Connecticut');
  assert.equal(normalizeSpeechText('Little Rock, AR'), 'Little Rock, Arkansas');
  assert.equal(normalizeSpeechText('Columbus, OH'), 'Columbus, Ohio');
  assert.equal(normalizeSpeechText('the TX market and markets in FL'), 'the Texas market and markets in Florida');
  assert.equal(normalizeSpeechText('the IN market'), 'the Indiana market');
  assert.equal(normalizeSpeechText('Investors across WA'), 'Investors across Washington');
  assert.equal(normalizeSpeechText('the state of LA'), 'the state of Louisiana');
  assert.equal(normalizeSpeechText('CT 06103'), 'Connecticut oh six one oh three');
  assert.equal(normalizeSpeechText('LA 70112'), 'Louisiana seven oh one one two');
  assert.equal(normalizeSpeechText('Compare Dallas, TX with Miami, FL.'), 'Compare Dallas, Texas with Miami, Florida.');
});

test('two-letter words and lookalikes are not spoken as states', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const prose = normalizeSpeechText('Buy or sell in Dallas, call me, and say hi if the deal is OK.');
  assert.equal(prose, 'Buy or sell in Dallas, call me, and say hi if the deal is OK.');
  assert.equal(normalizeSpeechText('The AR'), 'The AR');
  assert.equal(normalizeSpeechText('See Smith et al. and ET AL today.'), 'See Smith et al. and ET AL today.');
  assert.equal(
    normalizeSpeechText('Compare Phoenix, AZ, OR Dallas, TX.'),
    'Compare Phoenix, Arizona, OR Dallas, Texas.'
  );
  assert.equal(
    normalizeSpeechText('Compare NOI, OR ARV, before Portland, OR.'),
    'Compare net operating income, OR after-repair value, before Portland, Oregon.'
  );
  assert.equal(normalizeSpeechText('BUY, WATCH, OR AVOID'), 'BUY, WATCH, OR AVOID');
  assert.equal(normalizeSpeechText('Sounds good, OK.'), 'Sounds good, OK.');
  assert.equal(normalizeSpeechText('OK, the ARV is $100.'), 'OK, the after-repair value is one hundred dollars.');
  assert.equal(normalizeSpeechText('HI there.'), 'HI there.');
  assert.equal(normalizeSpeechText('Oh, Columbus, OH is different.'), 'Oh, Columbus, Ohio is different.');
  assert.equal(
    normalizeSpeechText('Markets in the South, IN particular, differ from South Bend, IN.'),
    'Markets in the South, IN particular, differ from South Bend, Indiana.'
  );
  assert.equal(normalizeSpeechText('Markets, IN my view, are softer.'), 'Markets, IN my view, are softer.');
  assert.equal(normalizeSpeechText('The plan, IN order to close, needs cash.'), 'The plan, IN order to close, needs cash.');
  assert.equal(
    normalizeSpeechText('123 NE Main St, Seattle, WA 98101'),
    '123 NE Main St, Seattle, Washington nine eight one oh one'
  );
  assert.equal(normalizeSpeechText('100 NE 68102'), '100 NE six eight one oh two');
  assert.equal(normalizeSpeechText('100 NE 45th'), '100 NE 45th');
  assert.equal(normalizeSpeechText('123 Oak Ct, Hartford, CT'), '123 Oak Ct, Hartford, Connecticut');
  assert.equal(normalizeSpeechText('123 Oak CT 06103'), '123 Oak CT oh six one oh three');
  assert.equal(normalizeSpeechText('property ID 46307'), 'property ID four six three oh seven');
  assert.equal(normalizeSpeechText('property ID 83702'), 'property ID eight three seven oh two');
  assert.equal(normalizeSpeechText('Property ID 83702'), 'Property ID eight three seven oh two');
  assert.equal(normalizeSpeechText('See ID 83702'), 'See ID eight three seven oh two');
  assert.equal(normalizeSpeechText('LA 90001'), 'LA nine oh oh oh one');
  assert.equal(normalizeSpeechText('Los Angeles, LA'), 'Los Angeles, LA');
  assert.equal(normalizeSpeechText('Los Angeles, LA 90001'), 'Los Angeles, LA nine oh oh oh one');
  assert.equal(
    normalizeSpeechText('A rental in LA, not New Orleans, LA.'),
    'A rental in LA, not New Orleans, Louisiana.'
  );
  assert.equal(normalizeSpeechText('the LA market'), 'the LA market');
  assert.equal(normalizeSpeechText('near ME, unlike Portland, ME'), 'near ME, unlike Portland, Maine');
  assert.equal(normalizeSpeechText('believe in ME'), 'believe in ME');
  assert.equal(normalizeSpeechText('ACME CO reported'), 'ACME CO reported');
  assert.equal(normalizeSpeechText('A$185,000 and C$90 and CA$10.'), 'one hundred eighty-five thousand Australian dollars and ninety Canadian dollars and ten Canadian dollars.');
  assert.equal(normalizeSpeechText('code D.C.A stays'), 'code D.C.A stays');
});

test('numeric ranges are spoken with to, and non-ranges stay put', async () => {
  const { normalizeSpeechText, prepareSpeechText } = await loadSpeech();
  const cases = [
    ['Expect 3–5% rent growth', 'Expect three to five percent rent growth'],
    ['3–5%', 'three to five percent'],
    ['3-5%', 'three to five percent'],
    ['3 – 5%', 'three to five percent'],
    ['3 - 5%', 'three to five percent'],
    ['3—5%', 'three to five percent'],
    ['3 — 5%', 'three to five percent'],
    ['3–5', '3 to 5'],
    ['3-5', '3 to 5'],
    ['3–5 percent', '3 to 5 percent'],
    ['6.5%–7%', 'six point five percent to seven percent'],
    ['6.5%-7%', 'six point five percent to seven percent'],
    ['6.5% – 7%', 'six point five percent to seven percent'],
    ['5%–7%', 'five percent to seven percent'],
    ['75%-80%', 'seventy-five percent to eighty percent'],
    ['LTV 75–80%', 'loan-to-value seventy-five to eighty percent'],
    ['~3–5%', 'about three to five percent'],
    ['$100k–$150k', 'one hundred thousand dollars to one hundred fifty thousand dollars'],
    ['$100k-$150k', 'one hundred thousand dollars to one hundred fifty thousand dollars'],
    ['$100k—$150k', 'one hundred thousand dollars to one hundred fifty thousand dollars'],
    ['$1.2M–$1.5M', 'one point two million dollars to one point five million dollars'],
    ['$1.2m–$1.5m', 'one point two million dollars to one point five million dollars'],
    ['£2.5M–£3M', 'two point five million pounds to three million pounds'],
    ['5–10 years', '5 to 10 years'],
    ['5-10 years', '5 to 10 years'],
    ['5 – 10 years', '5 to 10 years'],
    ['5 - 10 years', '5 to 10 years'],
    ['5–10 yrs', 'five to ten years'],
    ['6–12 mos', 'six to twelve months'],
    ['2025–2026', '2025 to 2026'],
    ['2025-2026', '2025 to 2026'],
    ['2025 — 2026', '2025 to 2026'],
    ['1998 - 2026', '1998 to 2026'],
    [
      'Expect 3–5% rent growth and $100k–$150k prices in 2025–2026.',
      'Expect three to five percent rent growth and one hundred thousand dollars to one hundred fifty thousand dollars prices in 2025 to 2026.',
    ],
    ['123-125 Main St', '123 to 125 Main St'],
    [
      '123-125 Main St, Austin, TX 78701',
      '123 to 125 Main St, Austin, Texas seven eight seven oh one',
    ],
    // Not ranges. A leading hyphen is still a negative. Phones, dates, and
    // ZIP+4 keep their hyphens. An em dash after words stays a pause.
    // Spaced currency and comma-grouped dashes stay subtraction.
    ['-5%', '-five percent'],
    ['from -5% to -2%', 'from -five percent to -two percent'],
    ['-$16K', 'negative sixteen thousand dollars'],
    ['$-3,251', 'negative three thousand two hundred fifty-one dollars'],
    ['75%', 'seventy-five percent'],
    ['6.5%', 'six point five percent'],
    ['$40K', 'forty thousand dollars'],
    ['$1.5M', 'one point five million dollars'],
    ['CoC ~23%', 'cash-on-cash about twenty-three percent'],
    ['30-yr', 'thirty-year'],
    ['18-mo balloon', 'eighteen-month balloon'],
    ['a well-known plan', 'a well-known plan'],
    ['the spread - which is the risk', 'the spread - which is the risk'],
    ['555-123-4567', 'five five five, one two three, four five six seven'],
    ['(512) 555-0123', 'five one two, five five five, oh one two three'],
    ['512.555.0123', 'five one two, five five five, oh one two three'],
    ['11-27-2026', '11-27-2026'],
    ['11/27/2026', 'November 27th, 2026'],
    ['closed on 11/12/2026', 'closed on November 12th, 2026'],
    ['2026-11-27', '2026-11-27'],
    ['11-2026', '11-2026'],
    ['33101-1234', 'three three one oh one, one two three four'],
    ['12345-6789', 'one two three four five, six seven eight nine'],
    ['Miami, FL 33101-1234', 'Miami, Florida three three one oh one, one two three four'],
    ['100 NE 45th', '100 NE 45th'],
    ['123 Main St', '123 Main St'],
    ['Rent growth — Expect stronger demand.', 'Rent growth — Expect stronger demand.'],
    ['Rent growth — Expect 3–5% rent growth.', 'Rent growth — Expect three to five percent rent growth.'],
    ['$200,000 - $18,000', 'two hundred thousand dollars minus eighteen thousand dollars'],
    ['$200,000 – $18,000', 'two hundred thousand dollars minus eighteen thousand dollars'],
    ['$200,000 − $18,000', 'two hundred thousand dollars minus eighteen thousand dollars'],
    ['200,000 - 18,000', 'two hundred thousand minus eighteen thousand'],
    ['$200,000 - $40K', 'two hundred thousand dollars minus forty thousand dollars'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }

  const bullet = normalizeSpeechText('Rent growth — Expect stronger demand.');
  assert.equal(bullet.includes('—'), true);
  assert.equal(bullet.includes(' to '), false);

  assert.equal(
    prepareSpeechText('Expect 3–5% rent growth'),
    'Expect three to five percent rent growth'
  );
});

test('bed and bath shorthand is spoken as bedrooms and bathrooms', async () => {
  const { normalizeSpeechText, prepareSpeechText } = await loadSpeech();
  const cases = [
    [
      'Single family, 3/2 or 4/2, in stable neighborhoods',
      'Single family, 3 bedroom, 2 bathroom or 4 bedroom, 2 bathroom, in stable neighborhoods',
    ],
    ['3/2', '3 bedroom, 2 bathroom'],
    ['It is a 3/2.', 'It is a 3 bedroom, 2 bathroom.'],
    ['3 bed/2 bath.', '3 bedroom, 2 bathroom.'],
    ['4/2', '4 bedroom, 2 bathroom'],
    ['3/1.5', '3 bedroom, 1 and a half bathroom'],
    ['3/1½', '3 bedroom, 1 and a half bathroom'],
    ['3/1 ½', '3 bedroom, 1 and a half bathroom'],
    ['4/2.5', '4 bedroom, 2 and a half bathroom'],
    ['3/2/2', '3 bedroom, 2 bathroom, 2 car garage'],
    ['3/1.5/2', '3 bedroom, 1 and a half bathroom, 2 car garage'],
    ['3bd/2ba', '3 bedroom, 2 bathroom'],
    ['3BD/2BA', '3 bedroom, 2 bathroom'],
    ['3 bed/2 bath', '3 bedroom, 2 bathroom'],
    ['3 Bed/2 Bath', '3 bedroom, 2 bathroom'],
    ['3br/2ba', '3 bedroom, 2 bathroom'],
    ['3 br / 2 ba', '3 bedroom, 2 bathroom'],
    ['3 beds/2 baths', '3 bedroom, 2 bathroom'],
    ['9/6', '9 bedroom, 6 bathroom'],
    ['1/2', '1 bedroom, 2 bathroom'],
    // Not bed/bath. Dates, fractions, ratios, percents, formulas, and URLs.
    ['11/27', 'November 27th'],
    ['11/27/2026', 'November 27th, 2026'],
    ['11/27/26', 'November 27th, 2026'],
    ['02/05/2026', 'February 5th, 2026'],
    ['closed on 11/12/2026', 'closed on November 12th, 2026'],
    ['1/2 of the ARV', 'half of the after-repair value'],
    ['1/2 bath', 'half bath'],
    ['1/3', 'one third'],
    ['1/4', 'one quarter'],
    ['2/3', 'two thirds'],
    ['3/4', 'three quarters'],
    ['3/4 of the price', 'three quarters of the price'],
    ['Single family, 3/4', 'Single family, 3 bedroom, 4 bathroom'],
    ['50/50', 'fifty-fifty'],
    ['70/30 split', '70-30 split'],
    ['80/20', '80-20'],
    ['24/7', '24 7'],
    ['10/2', 'October 2nd'],
    ['3/7', 'March 7th'],
    ['13/40', '13-40'],
    ['buy/hold', 'buy or hold'],
    ['75%', 'seventy-five percent'],
    ['NOI / cap rate', 'net operating income or capitalization rate'],
    ['$18,000 / $200,000', 'eighteen thousand dollars divided by two hundred thousand dollars'],
    ['and/or the NOI', 'and or the net operating income'],
    ['See https://example.com/3/2 for the house', 'See for the house'],
    ['ARV × 0.70 − Repairs', 'after-repair value times 70 percent minus Repairs'],
    ['arv x .7 − repairs', 'after-repair value times 70 percent minus repairs'],
    ['ARV x 0.7 − Repairs', 'after-repair value times 70 percent minus Repairs'],
    [
      'MAO = ARV × 0.70 − repair costs',
      'maximum allowable offer equals after-repair value times 70 percent minus repair costs',
    ],
    ['$80,000–$140,000', 'eighty thousand dollars to one hundred forty thousand dollars'],
    [
      'Single family, 3/2 or 4/2, $80,000–$140,000',
      'Single family, 3 bedroom, 2 bathroom or 4 bedroom, 2 bathroom, eighty thousand dollars to one hundred forty thousand dollars',
    ],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
  assert.equal(
    prepareSpeechText('Single family, 3/2 or 4/2, in stable neighborhoods'),
    'Single family, 3 bedroom, 2 bathroom or 4 bedroom, 2 bathroom, in stable neighborhoods'
  );
});

test('voice request speaks a percent range with to', async () => {
  const mod = await loadEdge('aris-voice.js');
  let sent = null;
  const realFetch = globalThis.fetch;
  globalThis.Netlify = { env: { get: (key) => (key === 'ELEVENLABS_API_KEY' ? 'test-key' : undefined) } };
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), body: JSON.parse(init.body) };
    return new Response('audio', { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  };
  try {
    const res = await mod.default(new Request('https://x/api/aris-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Expect 3–5% rent growth' }),
    }), {});
    assert.equal(res.status, 200);
    const played = await res.text();
    assert.equal(played, 'audio');
    assert.equal(played.includes('three to five'), false);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(sent.url.includes('/text-to-speech/'));
  assert.equal(sent.body.text, 'Expect three to five percent rent growth');
  assert.equal(sent.body.text.includes('3–5%'), false);
  assert.equal(sent.body.text.includes('–'), false);
});

test('clocks speak PM and a time zone, and drop :00', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  const cases = [
    ['6:00pm CST', '6 PM Central Standard Time'],
    ['6:00 pm CDT', '6 PM Central Daylight Time'],
    ['6 p.m. CT', '6 PM Central Time'],
    ['6:30pm', '6:30 PM'],
    ['6-7 p.m. CT', '6 to 7 PM Central Time'],
    ['8:00am ET', '8 AM Eastern Time'],
    ['8:15 a.m. EST', '8:15 AM Eastern Standard Time'],
    ['9 pm EDT', '9 PM Eastern Daylight Time'],
    ['5:00pm MT', '5 PM Mountain Time'],
    ['5:45pm MST', '5:45 PM Mountain Standard Time'],
    ['4 p.m. MDT', '4 PM Mountain Daylight Time'],
    ['7:00pm PT', '7 PM Pacific Time'],
    ['7:05pm PST', '7:05 PM Pacific Standard Time'],
    ['3 pm PDT', '3 PM Pacific Daylight Time'],
    ['Hartford, CT', 'Hartford, Connecticut'],
    ['Billings, MT', 'Billings, Montana'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
});

test('images, emoji, rules, and table chrome are not spoken', async () => {
  const { normalizeSpeechText } = await loadSpeech();
  assert.equal(
    normalizeSpeechText('See ![Open house flyer](https://cdn.example.com/a.png) tonight.'),
    'See Open house flyer tonight.'
  );
  assert.equal(
    normalizeSpeechText('See ![flyer.png](https://cdn.example.com/a.png) tonight.'),
    'See tonight.'
  );
  assert.equal(
    normalizeSpeechText('Look <img alt="the porch" src="https://cdn.example.com/p.jpg"> now.'),
    'Look the porch now.'
  );
  assert.equal(
    normalizeSpeechText('Look <img src="data:image/png;base64,aaaa"> now.'),
    'Look now.'
  );
  assert.equal(normalizeSpeechText('Hello 😀 there'), 'Hello there');
  assert.equal(
    normalizeSpeechText('Intro.\n\n---\n\nNext step.'),
    'Intro. Next step.'
  );
  assert.equal(normalizeSpeechText('Before\n\n***\n\nAfter'), 'Before. After');
  assert.equal(normalizeSpeechText('Before\n\n___\n\nAfter'), 'Before. After');
  assert.equal(normalizeSpeechText('Before\n\n———\n\nAfter'), 'Before. After');
  assert.equal(normalizeSpeechText('• Post the offer\n• Call the seller'), 'Post the offer Call the seller');
  assert.equal(normalizeSpeechText('| Rent | $1,200 |\n| --- | --- |'), 'Rent one thousand two hundred dollars');
  assert.equal(normalizeSpeechText('## December plan'), 'December plan');
});

test('month abbreviations are spoken in full only beside a date', async () => {
  const { normalizeSpeechText, prepareSpeechText } = await loadSpeech();
  // eleven_flash_v2_5 already reads an ordinal suffix ("2nd" is "second").
  // The spoken copy keeps the suffix. A bare day gets that same suffix so
  // "Dec 2" is read as "December second", not "December two".
  const cases = [
    ['Dec 2', 'December 2nd'],
    ['Dec. 2nd', 'December 2nd'],
    ['Dec 2, 2026', 'December 2nd, 2026'],
    ['on Dec 2nd', 'on December 2nd'],
    ['on Dec 2nd, we close', 'on December 2nd, we close'],
    ['DEC. 2ND', 'December 2nd'],
    ['dec 2nd', 'December 2nd'],
    ['Dec. 2nd.', 'December 2nd.'],
    ['Closed Dec. 2nd, 2026.', 'Closed December 2nd, 2026.'],
    ['Dec 02', 'December 2nd'],
    ['Dec 2 2026', 'December 2nd, 2026'],
    ['Jan 1', 'January 1st'],
    ['Jan. 1st', 'January 1st'],
    ['Feb 3', 'February 3rd'],
    ['Feb. 3, 2026', 'February 3rd, 2026'],
    ['Mar 15', 'March 15th'],
    ['Mar. 4', 'March 4th'],
    ['MAR 4', 'March 4th'],
    ['Apr 4', 'April 4th'],
    ['Jun 11', 'June 11th'],
    ['Jul 12', 'July 12th'],
    ['Aug 13', 'August 13th'],
    ['Aug 22', 'August 22nd'],
    ['Aug 23', 'August 23rd'],
    ['Sep 21', 'September 21st'],
    ['Sept 22', 'September 22nd'],
    ['Sept. 9', 'September 9th'],
    ['Oct 23', 'October 23rd'],
    ['Nov 31', 'November 31st'],
    ['Dec 2026', 'December 2026'],
    ['Dec. 2026', 'December 2026'],
    ['in Dec 2026', 'in December 2026'],
    ['Jan 1998', 'January 1998'],
    ['on Dec 2nd the ARV is $100', 'on December 2nd the after-repair value is one hundred dollars'],
    ['Dallas, TX on Dec 2', 'Dallas, Texas on December 2nd'],
    ['Mar 3 in Portland, OR', 'March 3rd in Portland, Oregon'],
    // Already spoken, or May, which is not an abbreviation.
    ['December 2nd', 'December 2nd'],
    ['December second', 'December second'],
    ['May 2', 'May 2'],
    ['May 2nd', 'May 2nd'],
    ['May 2026', 'May 2026'],
    // Not a date. Ordinary words, names, and a bare Mar stay as written.
    ['deck', 'deck'],
    ['the deck', 'the deck'],
    ['the deck 2', 'the deck 2'],
    ['Decatur', 'Decatur'],
    ['Dec 2ndary', 'Dec 2ndary'],
    ['Dec 32', 'Dec 32'],
    ['Mar', 'Mar'],
    ['Mar said hello', 'Mar said hello'],
    ['Leave a note for Mar.', 'Leave a note for Mar.'],
    ['See you in Dec.', 'See you in Dec.'],
    ['margin', 'margin'],
    ['March', 'March'],
    ['September', 'September'],
    ['Octopus', 'Octopus'],
    ['decimal', 'decimal'],
    ['decision', 'decision'],
    ['Novelist', 'Novelist'],
    ['2 Dec', '2 Dec'],
    ['the 2nd of Dec', 'the 2nd of Dec'],
    // Slash dates already use the ordinal suffix. Do not spell it out.
    ['11/27', 'November 27th'],
    ['10/2', 'October 2nd'],
    ['closed on 11/12/2026', 'closed on November 12th, 2026'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeSpeechText(input), expected, input);
  }
  assert.equal(prepareSpeechText('Meet on Dec. 2nd, 2026.'), 'Meet on December 2nd, 2026.');
  assert.equal(prepareSpeechText('Meet on Dec. 2nd, 2026.').includes('second'), false);
});

test('voice request normalizes speech and still sends the pronunciation dictionary', async () => {
  const mod = await loadEdge('aris-voice.js');
  let sent = null;
  const realFetch = globalThis.fetch;
  globalThis.Netlify = { env: { get: (key) => (key === 'ELEVENLABS_API_KEY' ? 'test-key' : undefined) } };
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), body: JSON.parse(init.body) };
    return new Response('audio', { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  };
  try {
    const res = await mod.default(new Request('https://x/api/aris-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: '**ARV** is $185,000 in Dallas, TX. The UK price is £250,000. ARIS agrees. Buy or sell.',
      }),
    }), {});
    assert.equal(res.status, 200);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(sent.url.includes('/text-to-speech/'));
  assert.match(sent.body.text, /after-repair value is one hundred eighty-five thousand dollars/);
  assert.match(sent.body.text, /Dallas, Texas/);
  assert.match(sent.body.text, /two hundred fifty thousand pounds/);
  assert.match(sent.body.text, /ARIS agrees/);
  assert.match(sent.body.text, /Buy or sell/);
  assert.equal(sent.body.text.includes('$'), false);
  assert.equal(sent.body.text.includes('TX'), false);
  assert.equal(sent.body.pronunciation_dictionary_locators[0].pronunciation_dictionary_id, 'xnEmPYZk1ReyZxXJB0I4');
  assert.equal(sent.body.pronunciation_dictionary_locators[0].version_id, 'K4NSU6bIVNNrQHZl1PDT');
  assert.equal(sent.body.model_id, 'eleven_flash_v2_5');
  assert.equal(sent.body.voice_settings.stability, 0.58);
  assert.equal(sent.body.previous_text, undefined);
  assert.equal(sent.body.next_text, undefined);
});

test('voice request carries neighboring sentences and still plays one clip without them', async () => {
  const mod = await loadEdge('aris-voice.js');
  let sent = null;
  const realFetch = globalThis.fetch;
  globalThis.Netlify = { env: { get: (key) => (key === 'ELEVENLABS_API_KEY' ? 'test-key' : undefined) } };
  globalThis.fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response('audio', { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  };
  try {
    const res = await mod.default(new Request('https://x/api/aris-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Send the scripts tonight.',
        previousText: 'Post the offer at 6-7 p.m. CT.',
        nextText: 'Then follow up in the morning.',
      }),
    }), {});
    assert.equal(res.status, 200);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.match(sent.text, /Send the scripts tonight/);
  assert.match(sent.previous_text, /6 to 7 PM Central Time/);
  assert.match(sent.next_text, /follow up in the morning/);
  assert.equal(sent.model_id, 'eleven_flash_v2_5');
});

test('voice request expands a month abbreviation and keeps the ordinal suffix', async () => {
  const mod = await loadEdge('aris-voice.js');
  let sent = null;
  const realFetch = globalThis.fetch;
  globalThis.Netlify = { env: { get: (key) => (key === 'ELEVENLABS_API_KEY' ? 'test-key' : undefined) } };
  globalThis.fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response('audio', { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  };
  try {
    const res = await mod.default(new Request('https://x/api/aris-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'The closing is Dec. 2nd.',
        previousText: 'We looked at it on Nov 3, 2026.',
        nextText: 'Decatur stays a city, and the deck does too.',
      }),
    }), {});
    assert.equal(res.status, 200);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent.text, 'The closing is December 2nd.');
  assert.equal(sent.text.includes('second'), false);
  assert.equal(/\bDec\b/.test(sent.text), false);
  assert.equal(sent.previous_text, 'We looked at it on November 3rd, 2026.');
  assert.equal(sent.next_text, 'Decatur stays a city, and the deck does too.');
  assert.equal(sent.model_id, 'eleven_flash_v2_5');
  assert.equal(sent.apply_text_normalization, undefined);
  assert.equal(sent.pronunciation_dictionary_locators[0].pronunciation_dictionary_id, 'xnEmPYZk1ReyZxXJB0I4');
  const session = fs.readFileSync(path.join(ROOT, 'assets/js/aris-talk-session.js'), 'utf8');
  assert.equal(session.includes('normalizeSpeechText'), false);
  assert.equal(session.includes('prepareSpeechText'), false);
  assert.match(session, /text:\s*text/);
});

test('deal-analyzer and coach prompts carry the currency rule for a new session and a resumed one', async () => {
  const mod = await loadEdge('aris-stream.js');
  const realFetch = globalThis.fetch;
  globalThis.Netlify = { env: { get: (key) => (key === 'ANTHROPIC_API_KEY' ? 'test-key' : undefined) } };
  const systems = {};
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('anthropic.com')) {
      systems.last = JSON.parse(init.body).system;
      return new Response('data: {}\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response('', { status: 404 });
  };
  try {
    for (const promptKey of ['deal-analyzer', 'coach']) {
      await mod.default(new Request('https://x/', {
        method: 'POST',
        body: JSON.stringify({
          promptKey,
          messages: [{ role: 'user', content: US_DEAL }],
        }),
      }), {});
      assert.match(systems.last, /No non-US currency was requested/, promptKey);
      assert.match(systems.last, /new account with no settings/, promptKey);
    }
    await mod.default(new Request('https://x/', {
      method: 'POST',
      body: JSON.stringify({
        promptKey: 'deal-analyzer',
        messages: [
          { role: 'user', content: US_DEAL },
          { role: 'assistant', content: 'Previous reply said pounds by mistake.' },
          { role: 'user', content: UK_DEAL },
        ],
      }),
    }), {});
    assert.match(systems.last, /explicitly used GBP/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('talk mode adds a spoken coach addendum and typed chat does not', async () => {
  const mod = await loadEdge('aris-stream.js');
  const realFetch = globalThis.fetch;
  const realNetlify = globalThis.Netlify;
  globalThis.__forgeTestMembership = async () => ({ ok: true, status: 200, memberId: 'mem_test', active: true, empire: true });
  globalThis.Netlify = { env: { get: (key) => (key === 'ANTHROPIC_API_KEY' ? 'test-key' : undefined) } };
  let system = '';
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('anthropic.com')) {
      system = JSON.parse(init.body).system;
      return new Response('data: {}\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response('', { status: 404 });
  };
  const messages = [{ role: 'user', content: 'How do I open a call?' }];
  async function run(body) {
    system = '';
    const res = await mod.default(new Request('https://x/', {
      method: 'POST',
      body: JSON.stringify(body),
    }), {});
    assert.equal(res.status, 200, body.promptKey + ' ' + String(body.voice));
    return system;
  }
  try {
    const voice = await run({ promptKey: 'coach', voice: true, messages });
    assert.match(voice, /SPOKEN REPLY — TALK MODE/);
    assert.match(voice, /2-4 sentences/);
    assert.match(voice, /20-30 seconds/);
    assert.match(voice, /one-line summary/);
    assert.match(voice, /first name/);
    assert.match(voice, /street name/);
    assert.match(voice, /their name/);
    assert.match(voice, /the street/);
    assert.match(voice, /use the script I just gave you/);
    assert.match(voice, /Good question/);
    assert.match(voice, /Great question/);
    assert.match(voice, /No markdown, bullets, or headings/);
    assert.match(voice, /Use \*\*bold\*\*/);
    assert.equal(system.includes('createRequire'), false);

    const typed = await run({ promptKey: 'coach', messages });
    assert.equal(typed.includes('SPOKEN REPLY'), false);
    assert.match(typed, /Use \*\*bold\*\*/);

    const falseFlag = await run({ promptKey: 'coach', voice: false, messages });
    assert.equal(falseFlag.includes('SPOKEN REPLY'), false);

    const stringFlag = await run({ promptKey: 'coach', voice: 'true', messages });
    assert.equal(stringFlag.includes('SPOKEN REPLY'), false);

    const analyzer = await run({ promptKey: 'deal-analyzer', voice: true, messages });
    assert.equal(analyzer.includes('SPOKEN REPLY'), false);

    const sales = await run({ promptKey: 'sales', voice: true, messages });
    assert.equal(sales.includes('SPOKEN REPLY'), false);
  } finally {
    globalThis.fetch = realFetch;
    globalThis.Netlify = realNetlify;
    delete globalThis.__forgeTestMembership;
  }
});

test('a researched answer is spoken without URLs and names sources once', async () => {
  const { normalizeSpeechText, prepareSpeechText } = await loadSpeech();
  const written = [
    'Crown Point has no South Shore Line stop. The nearest stations are on the West Lake Corridor in Munster and Dyer, about a twenty minute drive.',
    '',
    '**Sources**',
    '- [NICTD](https://www.nictd.com/stations)',
    '- [West Lake Corridor](https://nictd.com/west-lake)',
  ].join('\n');
  const spoken = normalizeSpeechText(written);
  assert.equal(spoken.includes('http'), false);
  assert.match(spoken, /no South Shore Line stop/);
  assert.match(spoken, /Source: NICTD and West Lake Corridor\./);
  assert.equal(spoken.split('Source:').length, 2);
  assert.equal(prepareSpeechText(written).includes('nictd.com'), false);
});

test('inline Market Oracle scripts parse as JavaScript', () => {
  const oracle = fs.readFileSync(path.join(ROOT, 'market-oracle.html'), 'utf8');
  const scripts = [...oracle.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  assert.ok(scripts.length > 0);
  const file = path.join(os.tmpdir(), 'market-oracle-inline.js');
  fs.writeFileSync(file, scripts.join('\n;\n'));
  const { status, stderr } = require('child_process').spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(status, 0, stderr);
});
