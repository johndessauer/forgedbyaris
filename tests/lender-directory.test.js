const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const core = require('../netlify/functions/_Lib/lender-directory-core');
const build = require('../netlify/functions/_Lib/lender-directory-build');
const api = require('../netlify/functions/lender-directory');
const refresh = require('../netlify/functions/lender-directory-refresh');
const client = require('../assets/js/lender-directory');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function memoryStore() {
  const files = new Map();
  return {
    files: files,
    async get(key, options) {
      if (!files.has(key)) return null;
      const value = files.get(key);
      if (options && options.type === 'json') return JSON.parse(JSON.stringify(value));
      return typeof value === 'string' ? value : JSON.stringify(value);
    },
    async setJSON(key, value) { files.set(key, JSON.parse(JSON.stringify(value))); },
    async set(key, value) { files.set(key, value); },
  };
}

function dataset() {
  const fdic = core.normalizeFdic({
    reportDate: '2026-09-30',
    institutions: [
      { CERT: 100, NAME: 'FIRST BANK OF INDIANA', WEBADDR: 'www.firstin.example', ADDRESS: '1 MAIN ST', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', ACTIVE: 1 },
      { CERT: 200, NAME: 'LONE STAR BANK', WEBADDR: 'www.lonestar.example', ADDRESS: '2 CONGRESS', CITY: 'AUSTIN', STALP: 'TX', ZIP: '78701', ACTIVE: 1 },
      { CERT: 300, NAME: 'REGIONAL BANK', WEBADDR: 'www.regional.example', ADDRESS: '9 HIGH ST', CITY: 'COLUMBUS', STALP: 'OH', ZIP: '43004', ACTIVE: 1 },
      { CERT: 400, NAME: 'CLOSED BANK', WEBADDR: 'www.closed.example', ADDRESS: '1 GONE', CITY: 'GARY', STALP: 'IN', ZIP: '46402', ACTIVE: 0 },
    ],
    financials: [
      { CERT: 100, REPDTE: '20260930', LNREMULT: 50000, LNRENRES: 80000, LNRECONS: 10000, ASSET: 500000 },
      { CERT: 200, REPDTE: '20260930', LNREMULT: 90000, LNRENRES: 10000, LNRECONS: 1000, ASSET: 200000 },
      { CERT: 300, REPDTE: '20260930', LNREMULT: 5000, LNRENRES: 200000, LNRECONS: 60000, ASSET: 900000 },
    ],
    locations: [
      { CERT: 100, OFFNAME: 'MAIN', ADDRESS: '1 MAIN ST', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', MAINOFF: 1 },
      { CERT: 100, OFFNAME: 'NORTH', ADDRESS: '50 COLLEGE', CITY: 'SOUTH BEND', STALP: 'IN', ZIP: '46601', MAINOFF: 0 },
      { CERT: 100, OFFNAME: 'EAST', ADDRESS: '8 WASHINGTON', CITY: 'FORT WAYNE', STALP: 'IN', ZIP: '46802', MAINOFF: 0 },
      { CERT: 100, OFFNAME: 'WEST', ADDRESS: '3 SYCAMORE', CITY: 'TERRE HAUTE', STALP: 'IN', ZIP: '47807', MAINOFF: 0 },
      { CERT: 200, OFFNAME: 'MAIN', ADDRESS: '2 CONGRESS', CITY: 'AUSTIN', STALP: 'TX', ZIP: '78701', MAINOFF: 1 },
      { CERT: 300, OFFNAME: 'INDIANA', ADDRESS: '12 MERIDIAN', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', MAINOFF: 0 },
      { CERT: 300, OFFNAME: 'TEXAS', ADDRESS: '44 LAMAR', CITY: 'DALLAS', STALP: 'TX', ZIP: '75201', MAINOFF: 0 },
    ],
  });
  const ncua = core.normalizeNcua({
    institutions: [{ CU_NUMBER: '55', CU_NAME: 'HOOSIER COMMUNITY', STREET: '4 CIRCLE', CITY: 'INDIANAPOLIS', STATE: 'IN', ZIP_CODE: '46204', CYCLE_DATE: '9/30/2026 0:00:00' }],
    profileRows: [{ CU_NUMBER: '55', Phone: '3175550199', Acct_891: 'http://hoosier.example' }],
    loanRows: [{ CU_NUMBER: '55', CYCLE_DATE: '9/30/2026 0:00:00', ACCT_400M: '2000000', ACCT_718A5: '4000000', ACCT_143B3: '1000000' }],
    branchRows: [{
      CU_NUMBER: '55', CU_NAME: 'HOOSIER COMMUNITY', SiteName: 'HOOSIER MAIN', MainOffice: 'Yes',
      PhysicalAddressLine1: '4 CIRCLE', PhysicalAddressCity: 'INDIANAPOLIS', PhysicalAddressStateCode: 'IN',
      PhysicalAddressPostalCode: '46204', PhoneNumber: '3175550100', HoursOfOperation: 'MONDAY - FRIDAY, 9:00 AM - 5:00 PM',
    }],
  });
  const sba7a = core.aggregateSba7a([
    { AsOfDate: '2026-09-30', BankName: 'First Bank of Indiana National Association', BankFDICNumber: '00100', BankNCUANumber: '', BankStreet: '1 Main St', BankCity: 'Indianapolis', BankState: 'IN', BankZip: '46204', ProjectState: 'IN', ApprovalDate: '2024-06-01', GrossApproval: '1500000', NaicsCode: '531130', LoanStatus: 'P I F', BorrName: 'Should Not Store', BorrStreet: '99 Secret' },
    { AsOfDate: '2026-09-30', BankName: 'Specialty Storage Capital', BankFDICNumber: '', BankNCUANumber: '', BankStreet: '9 Storage', BankCity: 'Carmel', BankState: 'IN', BankZip: '46032', ProjectState: 'IN', ApprovalDate: '2025-01-15', GrossApproval: '800000', NaicsCode: '531130', LoanStatus: 'COMMIT', BorrName: 'Hidden Borrower' },
    { AsOfDate: '2026-09-30', BankName: 'Specialty Storage Capital', BankFDICNumber: '', BankNCUANumber: '', BankStreet: '9 Storage', BankCity: 'Carmel', BankState: 'IN', BankZip: '46032', ProjectState: 'IN', ApprovalDate: '2025-03-01', GrossApproval: '900000', NaicsCode: '531130', LoanStatus: 'EXEMPT', BorrName: 'Hidden Borrower' },
    { AsOfDate: '2026-09-30', BankName: 'Specialty Storage Capital', BankFDICNumber: '', BankNCUANumber: '', BankStreet: '9 Storage', BankCity: 'Carmel', BankState: 'IN', BankZip: '46032', ProjectState: 'IN', ApprovalDate: '2020-01-01', GrossApproval: '5000000', NaicsCode: '531130', LoanStatus: 'P I F', BorrName: 'Old Loan' },
    { AsOfDate: '2026-09-30', BankName: 'Specialty Storage Capital', BankFDICNumber: '', BankNCUANumber: '', BankStreet: '9 Storage', BankCity: 'Carmel', BankState: 'IN', BankZip: '46032', ProjectState: 'IN', ApprovalDate: '2025-04-01', GrossApproval: '700000', NaicsCode: '531130', LoanStatus: 'CANCLD', BorrName: 'Cancelled' },
    { AsOfDate: '2026-09-30', BankName: 'Plain CRE Lender', BankFDICNumber: '', BankNCUANumber: '', BankStreet: '2 Retail', BankCity: 'Evansville', BankState: 'IN', BankZip: '47708', ProjectState: 'IN', ApprovalDate: '2024-11-01', GrossApproval: '400000', NaicsCode: '531120', LoanStatus: 'COMMIT', BorrName: 'Shop Owner' },
    { AsOfDate: '2026-09-30', BankName: 'Park Lender Co', BankFDICNumber: '', BankNCUANumber: '', BankStreet: '6 Camp', BankCity: 'Nashville', BankState: 'IN', BankZip: '47448', ProjectState: 'IN', ApprovalDate: '2024-08-01', GrossApproval: '650000', NaicsCode: '721211', LoanStatus: 'COMMIT', BorrName: 'Camp Owner' },
  ], { asOf: '2026-09-30' });
  const sba504 = core.aggregateSba504([
    { AsOfDate: '2026-09-30', CDC_Name: 'Midwest Development Company', CDC_Street: '10 CDC Way', CDC_City: 'Indianapolis', CDC_State: 'IN', CDC_Zip: '46204', ThirdPartyLender_Name: 'First Bank of Indiana', ThirdPartyLender_City: 'Indianapolis', ThirdPartyLender_State: 'IN', ProjectState: 'IN', ApprovalDate: '2024-02-01', GrossApproval: '2000000', NaicsCode: '531120', LoanStatus: 'COMMIT', BorrName: 'CDC Borrower' },
  ], { asOf: '2026-09-30' });
  const hud = core.parseHudText([
    'Last Update – 11/03/2026 9:39 am By: LA',
    'Mr. Avi Brum',
    'Manager',
    '*Adroc Capital, LLC',
    '1425 RXR Plaza',
    'Uniondale, NY 11556',
    'PHONE: (516) 260-4100',
    'FAX: (516) 260-4500',
    'abrum@adroccap.com',
    'Ms. Holly Grogan',
    'Chief Underwriter',
    '*Eastern Mortgage Capital LLC',
    '100 Main Street',
    'McLean, Virginia 22102',
    'PHONE: 703-555-0199',
    'holly@eastern.example',
  ].join('\n'));
  const freddie = core.parseFreddieHtml([
    '<h3 class="h4"><a href="https://arbor.example/freddie">Arbor Agency Lending LLC</a></h3>',
    '<h3 class="h4"><a href="https://bwe.example/freddie">BWE</a></h3>',
  ].join('\n'));
  const fannie = core.parseFannieHtml([
    '<h2>DUS Lenders</h2><p>Intro</p>',
    '<h2>Arbor Commercial Funding I, LLC</h2><p>Jane Doe, Senior Vice President</p><a href="tel:202-555-0100">202-555-0100</a> jane@arbor.example',
  ].join(''));
  assert.equal(hud.ok, true);
  assert.equal(freddie.ok, true);
  assert.equal(fannie.ok, true);
  const version = core.assembleVersion({
    fdic: fdic,
    ncua: ncua,
    sba7a: sba7a,
    sba504: sba504,
    agency: hud.lenders.concat(freddie.lenders, fannie.lenders),
    partners: [],
    builtAt: '2026-12-12T00:00:00Z',
    quarterEnding: '2026-09-30',
    hudUpdated: hud.hudUpdated,
    fannieAsOf: '2026-12-12',
    freddieAsOf: '2026-12-12',
    sbaWindowStart: sba7a.windowStart,
    sba7aLoans: sba7a.loans,
    sba504Loans: sba504.loans,
    periods: { fdic: '2026-09-30', ncua: '2026-09-30', sba: '2026-09-30', hud: '2026-11-03', fannie: '2026-12-12', freddie: '2026-12-12' },
  });
  return { version: version, sba7a: sba7a, sba504: sba504, hud: hud };
}

const built = dataset();
const version = built.version;

function names(result) {
  return result.cards.map((card) => card.name);
}

test('FDIC balances are converted from thousands and banks have no phone', () => {
  const bank = version.lenders.find((lender) => lender.id === 'fdic:100');
  assert.equal(bank.metrics.multifamily, 50000000);
  assert.equal(bank.metrics.cre, 80000000);
  assert.equal(bank.metrics.construction, 10000000);
  assert.equal(bank.phone, null);
  assert.equal(bank.website, 'https://www.firstin.example');
  assert.equal(bank.hq.city, 'Indianapolis');
  assert.equal(version.lenders.some((lender) => lender.name === 'Closed Bank'), false);
  assert.equal(core.formatMoney(50000000), '$50 million');
  assert.equal(core.formatMoney(12500000), '$12.5 million');
});

test('NCUA credit unions keep the main-office phone, website, and dollar balances', () => {
  const cu = version.lenders.find((lender) => lender.id === 'ncua:55');
  assert.equal(cu.phone, '(317) 555-0100');
  assert.equal(cu.website, 'http://hoosier.example');
  assert.equal(cu.metrics.multifamily, 2000000);
  assert.equal(cu.metrics.cre, 4000000);
  assert.equal(cu.officesByState.IN[0].hours, 'MONDAY - FRIDAY, 9:00 AM - 5:00 PM');
  assert.equal(cu.types.includes('credit_union'), true);
});

test('SBA rows in the window are aggregated and borrower fields are not stored', () => {
  assert.equal(built.sba7a.windowStart, '2023-09-30');
  assert.equal(built.sba7a.loans, 5);
  const dumped = JSON.stringify(version.lenders);
  assert.equal(dumped.includes('Should Not Store'), false);
  assert.equal(dumped.includes('Hidden Borrower'), false);
  assert.equal(dumped.includes('BorrName'), false);
  assert.equal(dumped.includes('99 Secret'), false);
  const bank = version.lenders.find((lender) => lender.id === 'fdic:100');
  assert.equal(bank.types.includes('sba_7a'), true);
  assert.equal(bank.types.includes('sba_504'), true);
  assert.equal(bank.sba.byState.IN.self_storage.count, 1);
  assert.equal(bank.sba.byState.IN.cre.count, 1);
  const specialty = version.lenders.find((lender) => lender.name === 'Specialty Storage Capital');
  assert.equal(specialty.sba.byState.IN.self_storage.count, 2);
  assert.equal(version.lenders.filter((lender) => lender.fdicCert === '100').length, 1);
});

test('a 504 CDC stays its own card and a third-party bank merges on name', () => {
  const cdc = version.lenders.find((lender) => lender.name === 'Midwest Development Company');
  assert.ok(cdc);
  assert.equal(cdc.types.includes('sba_504_cdc'), true);
  assert.equal(cdc.hq.address, '10 CDC Way');
  assert.equal(version.lenders.some((lender) => lender.id.indexOf('sba504tp:') === 0 && /first bank of indiana/i.test(lender.name)), false);
});

test('HUD, Fannie, and Freddie cards keep only the contact fields those sources publish', () => {
  assert.equal(built.hud.hudUpdated, '2026-11-03');
  const hud = version.lenders.find((lender) => lender.id === 'hud:adroc-capital-llc');
  assert.equal(hud.contact.name, 'Avi Brum');
  assert.equal(hud.contact.title, 'Manager');
  assert.equal(hud.phone, '(516) 260-4100');
  assert.equal(hud.email, 'abrum@adroccap.com');
  assert.equal(hud.hq.state, 'NY');
  const virginia = version.lenders.find((lender) => lender.name === 'Eastern Mortgage Capital LLC');
  assert.equal(virginia.hq.state, 'VA');
  const odd = core.parseHudText([
    'Michael Bisanz',
    'Executive Vice President',
    '*Colliers Mortgage LLC',
    '90 South Seventh Street',
    'Minneapolis, MN 55402',
    'Direct Phone: +1 612-376-4000',
    'mike.bisanz@colliers.com',
    'Mr. Jonathan Camps',
    'Managing Director',
    '*Forbright Bank',
    '4445 Willard Avenue',
    'Chevy Chase, MD 20815',
    '240-658-8905 (office) | 202-321-0245 (mobile)',
    'jcamps@forbrightbank.com',
  ].join('\n'));
  assert.equal(odd.lenders[0].phone, '(612) 376-4000');
  assert.equal(odd.lenders[1].phone, '(240) 658-8905');
  const freddie = version.lenders.find((lender) => lender.name === 'Arbor Agency Lending LLC');
  assert.equal(freddie.website, 'https://arbor.example/freddie');
  assert.equal(freddie.phone, null);
  assert.equal(freddie.email, null);
  const fannie = version.lenders.find((lender) => lender.id === 'fannie:arbor-commercial-funding-i-llc');
  assert.equal(fannie.phone, '(202) 555-0100');
  assert.equal(fannie.email, 'jane@arbor.example');
});

test('multifamily ranking is agency, then in-state banks by balance, then credit unions', () => {
  const result = core.searchLenders(version, { state: 'IN', asset: 'multifamily' });
  assert.deepEqual(names(result).slice(0, 6), [
    'Adroc Capital, LLC',
    'Eastern Mortgage Capital LLC',
    'Arbor Commercial Funding I, LLC',
    'Arbor Agency Lending LLC',
    'BWE',
    'First Bank of Indiana',
  ]);
  const bank = result.cards.find((card) => card.name === 'First Bank of Indiana');
  assert.equal(bank.why, 'Holds $50 million in multifamily loans (FDIC, Q3 2026)');
  assert.equal(bank.phone, null);
  assert.equal(bank.website, 'https://www.firstin.example');
  assert.equal(bank.localOfficeCount, 4);
  assert.equal(bank.localOffices.length, 3);
  assert.equal(bank.badges.includes('Bank'), true);
  assert.equal(bank.badges.includes('SBA 7(a)'), true);
  const regional = result.cards.find((card) => card.name === 'Regional Bank');
  const firstAt = names(result).indexOf('First Bank of Indiana');
  const regionalAt = names(result).indexOf('Regional Bank');
  const cuAt = names(result).indexOf('Hoosier Community');
  assert.ok(firstAt < regionalAt && regionalAt < cuAt);
  assert.equal(regional.why.includes('$5 million'), true);
  assert.equal(names(result).includes('Lone Star Bank'), false);
  const cu = result.cards.find((card) => card.name === 'Hoosier Community');
  assert.equal(cu.why, 'Holds $2 million in multifamily loans (NCUA, Q3 2026)');
  assert.equal(cu.phone, '(317) 555-0100');
  const texas = core.searchLenders(version, { state: 'TX', asset: 'multifamily' });
  assert.equal(names(texas).includes('Adroc Capital, LLC'), true);
  assert.equal(names(texas).includes('Lone Star Bank'), true);
  assert.equal(names(texas).includes('First Bank of Indiana'), false);
});

test('self-storage leads with SBA matches and backfills banks on commercial real estate', () => {
  const result = core.searchLenders(version, { state: 'IN', asset: 'self_storage' });
  assert.equal(result.cards[0].name, 'Specialty Storage Capital');
  assert.equal(result.cards[0].why, 'Funded 2 SBA self-storage loans in Indiana since 2023');
  assert.equal(result.cards[1].name, 'First Bank of Indiana');
  assert.equal(result.cards[1].why, 'Funded 1 SBA self-storage loan in Indiana since 2023');
  const backfill = result.cards.find((card) => card.section === 'Banks matched on commercial real estate');
  assert.equal(backfill.name, 'Regional Bank');
  assert.match(backfill.why, /commercial real estate/);
});

test('commercial, construction, SBA, and mobile-home filters use their own metrics', () => {
  const commercial = core.searchLenders(version, { state: 'IN', asset: 'commercial' });
  assert.equal(commercial.cards[0].name, 'Regional Bank');
  assert.match(commercial.cards[0].why, /Holds \$200 million in commercial real estate loans \(FDIC, Q3 2026\)/);
  const first = commercial.cards.find((card) => card.name === 'First Bank of Indiana');
  assert.match(first.why, /Also funded 1 SBA nonresidential loan in Indiana since 2023/);
  assert.ok(names(commercial).indexOf('Hoosier Community') > names(commercial).indexOf('First Bank of Indiana'));
  assert.equal(names(commercial).includes('Plain CRE Lender'), true);

  const construction = core.searchLenders(version, { state: 'IN', asset: 'construction' });
  assert.deepEqual(names(construction), ['Regional Bank', 'First Bank of Indiana', 'Hoosier Community']);
  assert.match(construction.cards[0].why, /construction and land development loans/);

  const sba = core.searchLenders(version, { state: 'IN', asset: 'sba_commercial' });
  assert.equal(sba.cards[0].why.startsWith('Approved '), true);
  assert.equal(sba.cards.every((card) => card.group === 'sba'), true);
  assert.equal(names(sba).includes('Midwest Development Company'), true);
  assert.equal(names(sba).includes('Regional Bank'), false);

  const parks = core.searchLenders(version, { state: 'IN', asset: 'mh_rv' });
  assert.equal(parks.cards[0].group, 'agency');
  assert.match(parks.cards[0].why, /Confirm park lending directly/);
  const park = parks.cards.find((card) => card.name === 'Park Lender Co');
  assert.match(park.why, /RV park and campground/);
  const proxy = parks.cards.find((card) => card.name === 'Regional Bank');
  assert.equal(proxy.why, 'Matched on multifamily / commercial real estate activity; confirm park lending directly.');
});

test('lender type, portfolio minimum, keyword, and empty filters narrow the list', () => {
  const banks = core.searchLenders(version, { state: 'IN', asset: 'multifamily', type: 'bank' });
  assert.deepEqual(names(banks), ['First Bank of Indiana', 'Regional Bank']);
  const unions = core.searchLenders(version, { state: 'IN', asset: 'multifamily', type: 'credit_union' });
  assert.deepEqual(names(unions), ['Hoosier Community']);
  const agency = core.searchLenders(version, { state: 'tx', asset: 'multifamily', type: 'agency' });
  assert.equal(agency.cards.every((card) => card.group === 'agency'), true);
  assert.equal(names(agency).includes('Lone Star Bank'), false);
  const big = core.searchLenders(version, { state: 'IN', asset: 'multifamily', min: '50000000' });
  assert.deepEqual(names(big), ['First Bank of Indiana']);
  const keyword = core.searchLenders(version, { state: 'IN', asset: 'multifamily', q: 'hoosier' });
  assert.deepEqual(names(keyword), ['Hoosier Community']);
  const none = core.searchLenders(version, { state: 'WY', asset: 'construction' });
  assert.equal(none.total, 0);
  assert.equal(none.emptyMessage, core.EMPTY_MESSAGE);
  assert.equal(core.searchLenders(version, { asset: 'multifamily' }).status, 400);
  assert.equal(core.searchLenders(version, { state: 'IN' }).status, 400);
});

test('the first page is 25 cards and locations returns every office', () => {
  const lenders = [];
  for (let i = 0; i < 30; i++) {
    const lender = core.assembleLenders({
      fdic: core.normalizeFdic({
        institutions: [{ CERT: 1000 + i, NAME: 'BANK ' + String(i).padStart(2, '0'), WEBADDR: '', ADDRESS: '1 ST', CITY: 'CITY', STALP: 'IN', ZIP: '46204', ACTIVE: 1 }],
        financials: [{ CERT: 1000 + i, REPDTE: '20260930', LNREMULT: 30 - i, LNRENRES: 0, LNRECONS: 0 }],
        locations: [{ CERT: 1000 + i, ADDRESS: '1 ST', CITY: 'CITY', STALP: 'IN', ZIP: '46204', MAINOFF: 1 }],
      }),
    })[0];
    lenders.push(lender);
  }
  const page = core.assembleVersion({ lenders: lenders, quarterEnding: '2026-09-30', builtAt: '2026-12-12T00:00:00Z' });
  const first = core.searchLenders(page, { state: 'IN', asset: 'multifamily' });
  assert.equal(first.cards.length, 25);
  assert.equal(first.total, 30);
  assert.equal(first.hasMore, true);
  assert.equal(first.cards[0].name, 'Bank 00');
  const second = core.searchLenders(page, { state: 'IN', asset: 'multifamily', offset: 25 });
  assert.equal(second.cards.length, 5);
  const offices = core.lenderLocations(version, 'fdic:100', 'IN');
  assert.equal(offices.total, 4);
  assert.equal(offices.offices[0].main, true);
  assert.equal(core.lenderLocations(version, 'missing', 'IN').status, 404);
});

test('Ask ARIS prompt uses the public match and the data stamp names the quarter', () => {
  const result = core.searchLenders(version, { state: 'IN', asset: 'multifamily' });
  const card = result.cards.find((item) => item.name === 'First Bank of Indiana');
  assert.match(card.askAris, /Apartments \/ Multifamily \(5\+ units\) deal in Indiana/);
  assert.match(card.askAris, /First Bank of Indiana \(Bank, SBA 7\(a\), SBA 504\)/);
  assert.match(card.askAris, /Holds \$50 million in multifamily loans/);
  assert.match(card.askAris, /short intro email I can send/);
  assert.equal(card.askAris.includes('BorrName'), false);
  assert.match(version.meta.dataAsOf.label, /Data as of Q3 2026 \(FDIC\/NCUA\/SBA, quarter ending Sep 30, 2026\)/);
  assert.match(version.meta.dataAsOf.label, /HUD MAP lenders updated Nov 3, 2026/);
});

test('Layer 2 partners are omitted unless the record is real and disclosed', () => {
  const skipped = core.normalizePartners([
    { name: 'Placeholder Capital', partner: false, partnerDisclosure: 'nope' },
    { name: 'Missing Disclosure', partner: true },
  ]);
  assert.equal(skipped.length, 0);
  const partners = core.normalizePartners([{
    name: 'Real Partner Lending',
    partner: true,
    partnerDisclosure: 'FORGE may receive compensation if you close a loan with this partner.',
    assets: ['multifamily'],
  }]);
  const withPartner = core.assembleVersion({
    lenders: version.lenders.concat(partners),
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
    counts: version.meta.counts,
    periods: version.meta.periods,
  });
  const listed = core.searchLenders(version, { state: 'IN', asset: 'multifamily', type: 'partner' });
  assert.equal(listed.total, 0);
  const shown = core.searchLenders(withPartner, { state: 'IN', asset: 'multifamily', type: 'partner' });
  assert.equal(shown.cards.length, 1);
  assert.equal(shown.cards[0].partner, true);
  assert.match(shown.cards[0].partnerDisclosure, /compensation/);
  assert.equal(core.searchLenders(withPartner, { state: 'IN', asset: 'construction', type: 'partner' }).total, 0);
  const file = JSON.parse(read('data/lender-partners.json'));
  assert.deepEqual(file.partners, []);
});

test('validation keeps a version inside 20 percent and rejects a broken one', () => {
  const ok = core.validateVersion(version, null);
  assert.equal(ok.ok, true, ok.errors.join('; '));
  assert.equal(core.STATES.length, 51);
  assert.equal(version.presence.WY instanceof Array, true);
  assert.equal(typeof version.sba.DC, 'object');
  const previous = { counts: Object.assign({}, version.meta.counts) };
  assert.equal(core.validateVersion(version, previous).ok, true);
  const dropped = JSON.parse(JSON.stringify(version.meta));
  dropped.counts.fdic = Math.floor(version.meta.counts.fdic * 0.5);
  const failed = core.validateVersion({ lenders: version.lenders, presence: version.presence, sba: version.sba, meta: dropped }, previous);
  assert.equal(failed.ok, false);
  assert.match(failed.errors.join('\n'), /fdic count/);
  const missing = core.validateVersion({ lenders: [{ id: 'x' }], presence: {}, sba: {}, meta: { counts: {} } }, null);
  assert.equal(missing.ok, false);
});

test('a failed agency parse keeps the previous agency list', () => {
  const previousHud = version.lenders.filter((lender) => lender.types.includes('hud_map'));
  const stripped = core.assembleVersion({
    lenders: version.lenders.filter((lender) => !lender.types.includes('hud_map')),
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
    flags: ['hud_kept_previous'],
    periods: version.meta.periods,
  });
  const kept = core.keepPreviousAgency(stripped, previousHud);
  assert.equal(kept.lenders.some((lender) => lender.id === 'hud:adroc-capital-llc'), true);
});

test('refresh publishes only after validation and leaves the current version when nothing is newer', async () => {
  const store = memoryStore();
  const older = core.assembleVersion({
    lenders: version.lenders,
    quarterEnding: '2026-06-30',
    builtAt: '2026-08-01T00:00:00Z',
    periods: { fdic: '2026-06-30', ncua: '2026-06-30', sba: '2026-06-30' },
  });
  await build.writeVersion(store, older);
  await build.writeJson(store, 'current.json', { version: older.version, previousVersion: null, dataAsOf: older.meta.dataAsOf });

  let builtTimes = 0;
  const same = await build.runRefresh({
    store: store,
    periods: { fdic: '2026-06-30', ncua: '2026-06-30', sba: '2026-06-30' },
    build: async () => { builtTimes += 1; return version; },
  });
  assert.equal(same.updated, false);
  assert.equal(same.reason, 'unchanged');
  assert.equal(builtTimes, 0);

  const bad = core.assembleVersion({
    lenders: version.lenders.slice(0, 2),
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
    counts: { fdic: 1, ncua: 1, sba7a: 1, sba504: 1, hud: 1, fannie: 1, freddie: 1 },
    periods: { fdic: '2026-09-30', ncua: '2026-09-30', sba: '2026-09-30' },
  });
  const rejected = await build.runRefresh({
    store: store,
    periods: { fdic: '2026-09-30', ncua: '2026-09-30', sba: '2026-09-30' },
    build: async () => bad,
  });
  assert.equal(rejected.updated, false);
  assert.equal(rejected.reason, 'validation_failed');
  const still = await build.readCurrent(store);
  assert.equal(still.version, older.version);

  const published = await build.runRefresh({
    store: store,
    periods: { fdic: '2026-09-30', ncua: '2026-09-30', sba: '2026-09-30' },
    build: async () => version,
  });
  assert.equal(published.updated, true);
  const current = await build.readCurrent(store);
  assert.equal(current.version, version.version);
  assert.equal(current.previousVersion, older.version);
  assert.ok(store.files.has('v/' + version.version + '/presence/IN.json'));
  assert.ok(store.files.has('v/' + version.version + '/sba/TX.json'));
  assert.equal(store.files.get('logs/latest.json').status, 'published');
});

test('the search API requires an active membership and does not serve a missing dataset', async () => {
  const denied = await api.createHandler({
    enforceMembership: async () => ({ response: { statusCode: 401, body: JSON.stringify({ error: 'Authentication failed' }) } }),
    dataset: version,
  })({ httpMethod: 'GET', queryStringParameters: { state: 'IN', asset: 'multifamily' } });
  assert.equal(denied.statusCode, 401);

  const lapsed = await api.createHandler({
    enforceMembership: async () => ({ response: { statusCode: 403, body: JSON.stringify({ error: 'Active membership required' }) } }),
    dataset: version,
  })({ httpMethod: 'GET', queryStringParameters: { state: 'IN', asset: 'multifamily' } });
  assert.equal(lapsed.statusCode, 403);

  const handler = api.createHandler({
    enforceMembership: async () => ({ access: { memberId: 'mem_test', active: true } }),
    dataset: version,
  });
  const res = await handler({ httpMethod: 'GET', queryStringParameters: { state: 'IN', asset: 'self_storage', type: 'sba' } });
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.cards[0].name, 'Specialty Storage Capital');
  assert.match(body.dataAsOf.label, /Q3 2026/);
  const offices = await handler({ httpMethod: 'GET', queryStringParameters: { lender: 'fdic:100', state: 'IN' } });
  assert.equal(JSON.parse(offices.body).total, 4);

  const empty = await api.createHandler({
    enforceMembership: async () => ({ access: { active: true } }),
    store: memoryStore(),
  })({ httpMethod: 'GET', queryStringParameters: { state: 'IN', asset: 'multifamily' } });
  assert.equal(empty.statusCode, 503);
});

test('the scheduled refresh rejects a public caller and accepts the scheduler', async () => {
  const closed = await refresh.createHandler({ store: memoryStore() })({ httpMethod: 'POST', body: '{}' });
  assert.equal(closed.statusCode, 401);
  const opened = await refresh.createHandler({
    allow: true,
    store: memoryStore(),
    periods: { fdic: '2026-09-30', ncua: '2026-09-30', sba: '2026-09-30' },
    build: async () => version,
  })({ httpMethod: 'POST', body: JSON.stringify({ next_run: '2027-01-15T09:00:00Z' }) });
  assert.equal(opened.statusCode, 200);
  assert.equal(JSON.parse(opened.body).updated, true);
});

test('CSV and ZIP readers keep quoted fields and deflated entries', () => {
  const rows = core.parseCsv('"BankName","Note"\n"Smith, Jones LLC","He said ""hello"""\n');
  assert.equal(rows[0].BankName, 'Smith, Jones LLC');
  assert.equal(rows[0].Note, 'He said "hello"');
  const payload = Buffer.from('CU_NUMBER,CU_NAME\n55,HOOSIER\n');
  const zip = storedZip('FOICU.txt', payload);
  const entries = core.readZip(zip);
  assert.match(entries['FOICU.txt'].toString(), /HOOSIER/);
});

test('quarter probe dates walk backward from the latest finished quarter', () => {
  assert.equal(core.quarterEndsBefore(new Date('2026-12-12T00:00:00Z'), 3)[0], '2026-09-30');
  assert.deepEqual(core.quarterEndsBefore(new Date('2026-06-30T00:00:00Z'), 2), ['2026-06-30', '2026-03-31']);
  assert.equal(build.sbaFileUrl('7a', '2026-09-30'), 'https://data.sba.gov/sites/default/files/uploaded_resources/FOIA_7a_FY2020_Present_asof_260930.csv');
  assert.equal(build.ncuaZipUrl('2026-09-30'), 'https://ncua.gov/files/publications/analysis/call-report-data-2026-09.zip');
});

test('the member page, gate, schedule, and navigation match the directory', () => {
  const page = read('lender-directory.html');
  for (const line of core.FULL_DISCLAIMER.split('\n')) assert.equal(page.includes(line), true, line);
  assert.equal(page.includes(core.SHORT_NOTICE), true);
  assert.match(page, /noindex/);
  assert.match(page, /Ask ARIS/);
  assert.match(page, /data-partner-hook="reserved"/);
  assert.match(read('assets/js/lender-directory.js'), /See all /);
  assert.match(page, /capital-radar\.html/);
  assert.equal(page.includes('assets/lender'), false);

  const edge = read('netlify/edge-functions/member-page.js');
  assert.match(edge, /'\/lender-directory'/);
  assert.match(edge, /'\/lender-directory\.html'/);
  const toml = read('netlify.toml');
  assert.match(toml, /\/api\/lender-directory/);
  assert.match(toml, /lender-directory-refresh/);
  assert.match(toml, /schedule = "0 9 15 \* \*"/);
  const robots = read('robots.txt');
  assert.match(robots, /Disallow: \/lender-directory\.html/);

  const radar = read('capital-radar.html');
  assert.match(radar, /See named lenders in the Lender Directory/);
  assert.match(radar, /href="lender-directory\.html"/);

  const dashboard = read('dashboard.html');
  assert.match(dashboard, /href="lender-directory\.html"/);
  assert.match(dashboard, /Find banks, credit unions, SBA, and agency lenders active in your market/);
  assert.match(dashboard, /11 tools\. One empire\./);

  const pages = [
    'dashboard.html', 'capital-radar.html', 'market-oracle.html', 'property-search.html',
    'deal-analyzer.html', 'crm.html', 'deal-network.html', 'document-vault.html',
    'education.html', 'real-estate-lab.html', 'aris-coach.html', 'profile.html', 'marketing.html',
  ];
  for (const rel of pages) {
    const html = read(rel);
    const marker = html.includes('capital-radar.html') ? 'capital-radar.html' : 'Capital Radar';
    const at = html.indexOf(marker);
    assert.ok(at !== -1, rel);
    assert.ok(html.indexOf('lender-directory.html', at) > at, rel + ' link is not under Capital Radar');
  }

  const coach = read('aris-coach.html');
  assert.match(coach, /forge-quick-chat/);
  assert.match(read('assets/js/lender-directory.js'), /forge-quick-chat/);
  assert.match(read('assets/js/lender-directory.js'), /aris-coach\.html/);
  const items = JSON.parse(read('assets/whats-new.json'));
  assert.equal(items[0].id, 'lender-directory');
  assert.equal(items[0].link, 'lender-directory.html');
});

test('Ask ARIS from a card uses the dashboard handoff', () => {
  const storage = { value: '', setItem: function (key, value) { this.value = key + '=' + value; } };
  const location = { href: '' };
  client.askAris('Prepare the intro.', storage, location);
  assert.equal(storage.value, 'forge-quick-chat=Prepare the intro.');
  assert.equal(location.href, 'aris-coach.html');
});

function storedZip(name, data) {
  const crc = zlib.crc32(data);
  const nameBuf = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  const centralSize = central.length + nameBuf.length;
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(local.length + nameBuf.length + data.length, 16);
  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd]);
}
