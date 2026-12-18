const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const core = require('../netlify/functions/_Lib/lender-directory-core');
const build = require('../netlify/functions/_Lib/lender-directory-build');
const api = require('../netlify/functions/lender-directory');
const refresh = require('../netlify/functions/lender-directory-refresh');
const background = require('../netlify/functions/lender-directory-refresh-background');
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
  assert.equal(bank.metrics.res14, 0);
  assert.equal(bank.metrics.res14First, 0);
  assert.equal(bank.metrics.cons14, 0);
  assert.equal(bank.phone, null);
  assert.equal(bank.website, 'https://www.firstin.example');
  assert.equal(bank.hq.city, 'Indianapolis');
  const scaled = core.normalizeFdic({
    institutions: [{ CERT: 628, NAME: 'SAMPLE BANK', WEBADDR: 'sample.example', ADDRESS: '1 MAIN', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', ACTIVE: 1 }],
    financials: [{ CERT: 628, REPDTE: '20260930', ASSET: 1000, LNRECONS: 19206, LNRENRES: 0, LNREMULT: 0, LNRERES: 322996, LNRERSFM: 304857, LNRECNFM: 2363 }],
    locations: [{ CERT: 628, ADDRESS: '1 MAIN', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', MAINOFF: 1 }],
  })[0];
  assert.equal(scaled.metrics.res14, 322996000);
  assert.equal(scaled.metrics.res14First, 304857000);
  assert.equal(scaled.metrics.cons14, 2363000);
  assert.equal(build.FDIC_FINANCIAL_FIELDS, 'CERT,REPDTE,ASSET,LNRECONS,LNRENRES,LNREMULT,LNRERES,LNRERSFM,LNRECNFM');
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
  const latest = store.files.get('logs/latest.json');
  assert.equal(latest.status, 'published');
  assert.equal(latest.steps.some((step) => step.step === 'validate' && step.phase === 'done'), true);
  assert.equal(latest.steps.some((step) => step.step === 'writeVersion' && step.phase === 'done'), true);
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

const FIXED_TS = 1700000000000;
const MEMBER_SECRET = 'memberstack-test-secret';
const REFRESH_SECRET = 'refresh-test-secret';

function refreshSig(secret, ts) {
  return crypto.createHmac('sha256', secret).update('forge-lender-directory-refresh-v1:' + ts).digest('hex');
}

function backgroundHandler(env, extra) {
  return background.createHandler(Object.assign({
    env: env,
    clock: () => FIXED_TS,
    store: memoryStore(),
    now: () => new Date('2026-12-12T00:00:00Z'),
    periods: { fdic: '2026-09-30', ncua: '2026-09-30', sba: '2026-09-30' },
    build: async () => version,
  }, extra || {}));
}

test('the scheduled refresh dispatches a signed background POST', async () => {
  const env = { MEMBERSTACK_SECRET_KEY: MEMBER_SECRET, URL: 'https://forgedbyaris.com/' };
  let unexpected = false;
  const closed = await refresh.createHandler({
    env: env,
    fetch: async () => { unexpected = true; return { status: 202 }; },
  })({ httpMethod: 'POST', body: '{}' });
  assert.equal(closed.statusCode, 401);
  assert.equal(unexpected, false);

  let captured;
  const opened = await refresh.createHandler({
    env: env,
    clock: () => FIXED_TS,
    fetch: async (url, init) => {
      captured = { url: url, init: init };
      return { status: 202, ok: true };
    },
  })({ httpMethod: 'POST', body: JSON.stringify({ next_run: '2027-01-15T09:00:00.000Z' }) });
  assert.equal(opened.statusCode, 202);
  assert.deepEqual(JSON.parse(opened.body), { triggered: true, status: 202 });
  assert.equal(captured.url, 'https://forgedbyaris.com/.netlify/functions/lender-directory-refresh-background');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['x-forge-refresh-ts'], String(FIXED_TS));
  assert.equal(captured.init.headers['x-forge-refresh-sig'], refreshSig(MEMBER_SECRET, FIXED_TS));
  assert.equal(JSON.stringify(captured.init).includes(MEMBER_SECRET), false);

  const ran = await backgroundHandler({ MEMBERSTACK_SECRET_KEY: MEMBER_SECRET })({
    httpMethod: 'POST',
    headers: captured.init.headers,
    body: captured.init.body,
  });
  assert.equal(ran.statusCode, 200);
  assert.equal(JSON.parse(ran.body).updated, true);

  const encoded = Buffer.from(JSON.stringify({ next_run: '2027-01-15T09:00:00.000Z' })).toString('base64');
  let decoded = false;
  const fromB64 = await refresh.createHandler({
    env: env,
    clock: () => FIXED_TS,
    fetch: async () => { decoded = true; return { status: 202 }; },
  })({ httpMethod: 'POST', isBase64Encoded: true, body: encoded });
  assert.equal(fromB64.statusCode, 202);
  assert.equal(decoded, true);

  let bearerCalled = false;
  const manual = await refresh.createHandler({
    env: { LENDER_DIRECTORY_REFRESH_TOKEN: REFRESH_SECRET, URL: 'https://forgedbyaris.com' },
    clock: () => FIXED_TS,
    fetch: async (url, init) => {
      bearerCalled = true;
      assert.equal(init.headers['x-forge-refresh-sig'], refreshSig(REFRESH_SECRET, FIXED_TS));
      return { status: 200, ok: true };
    },
  })({
    httpMethod: 'POST',
    headers: { Authorization: 'Bearer ' + REFRESH_SECRET },
    body: '{}',
  });
  assert.equal(bearerCalled, true);
  assert.equal(manual.statusCode, 200);
  assert.deepEqual(JSON.parse(manual.body), { triggered: true, status: 200 });

  let fetched = false;
  const denied = await refresh.createHandler({
    env: { LENDER_DIRECTORY_REFRESH_TOKEN: REFRESH_SECRET },
    fetch: async () => { fetched = true; return { status: 202 }; },
  })({ httpMethod: 'POST', headers: { Authorization: 'Bearer wrong' }, body: '{}' });
  assert.equal(denied.statusCode, 403);
  assert.equal(fetched, false);

  assert.equal(refresh.config, undefined);
  assert.equal(background.config, undefined);
  const triggerSrc = read('netlify/functions/lender-directory-refresh.js');
  const workerSrc = read('netlify/functions/lender-directory-refresh-background.js');
  assert.equal(/exports\.config\s*=/.test(triggerSrc), false);
  assert.equal(triggerSrc.includes('runRefresh'), false);
  assert.equal(triggerSrc.includes('15 minute'), false);
  assert.match(triggerSrc, /lender-directory-refresh-background/);
  assert.equal(/exports\.config\s*=/.test(workerSrc), false);
  assert.match(workerSrc, /runRefresh/);
  assert.match(workerSrc, /probeSources/);
  assert.equal(read('netlify.toml').includes('15 minute'), false);
  assert.match(read('netlify/functions/_Lib/lender-directory-refresh-auth.js'), /timingSafeEqual/);
  assert.match(read('netlify/functions/_Lib/lender-directory-refresh-auth.js'), /forge-lender-directory-refresh-v1/);
});

test('the background refresh accepts bearer and HMAC and rejects bad signatures', async () => {
  let builds = 0;
  const missing = await background.createHandler({
    env: { MEMBERSTACK_SECRET_KEY: MEMBER_SECRET },
    clock: () => FIXED_TS,
    store: memoryStore(),
    build: async () => { builds += 1; return version; },
  })({ httpMethod: 'POST', body: '{}' });
  assert.equal(missing.statusCode, 401);
  assert.equal(builds, 0);

  const invalid = await backgroundHandler({ MEMBERSTACK_SECRET_KEY: MEMBER_SECRET })({
    httpMethod: 'POST',
    headers: { 'x-forge-refresh-ts': String(FIXED_TS), 'x-forge-refresh-sig': 'deadbeef' },
    body: '{}',
  });
  assert.equal(invalid.statusCode, 403);
  assert.equal(JSON.parse(invalid.body).error, 'Invalid signature');

  const shortSig = await backgroundHandler({ MEMBERSTACK_SECRET_KEY: MEMBER_SECRET })({
    httpMethod: 'POST',
    headers: { 'x-forge-refresh-ts': String(FIXED_TS), 'x-forge-refresh-sig': 'abc' },
    body: '{}',
  });
  assert.equal(shortSig.statusCode, 403);

  const old = FIXED_TS - (5 * 60 * 1000) - 1;
  const expired = await backgroundHandler({ MEMBERSTACK_SECRET_KEY: MEMBER_SECRET })({
    httpMethod: 'POST',
    headers: {
      'X-Forge-Refresh-Ts': String(old),
      'X-Forge-Refresh-Sig': refreshSig(MEMBER_SECRET, old),
    },
    body: '{}',
  });
  assert.equal(expired.statusCode, 403);
  assert.equal(JSON.parse(expired.body).error, 'Expired signature');

  const edge = FIXED_TS - (5 * 60 * 1000);
  const withinWindow = await backgroundHandler({ MEMBERSTACK_SECRET_KEY: MEMBER_SECRET })({
    httpMethod: 'POST',
    headers: {
      'x-forge-refresh-ts': String(edge),
      'x-forge-refresh-sig': refreshSig(MEMBER_SECRET, edge),
    },
    body: '{}',
  });
  assert.equal(withinWindow.statusCode, 200);
  assert.equal(JSON.parse(withinWindow.body).updated, true);

  const wrongKey = await backgroundHandler({
    LENDER_DIRECTORY_REFRESH_TOKEN: REFRESH_SECRET,
    MEMBERSTACK_SECRET_KEY: MEMBER_SECRET,
  })({
    httpMethod: 'POST',
    headers: {
      'x-forge-refresh-ts': String(FIXED_TS),
      'x-forge-refresh-sig': refreshSig(MEMBER_SECRET, FIXED_TS),
    },
    body: '{}',
  });
  assert.equal(wrongKey.statusCode, 403);

  const rightKey = await backgroundHandler({
    LENDER_DIRECTORY_REFRESH_TOKEN: REFRESH_SECRET,
    MEMBERSTACK_SECRET_KEY: MEMBER_SECRET,
  })({
    httpMethod: 'POST',
    headers: {
      'x-forge-refresh-ts': String(FIXED_TS),
      'x-forge-refresh-sig': refreshSig(REFRESH_SECRET, FIXED_TS),
    },
    body: '{}',
  });
  assert.equal(rightKey.statusCode, 200);
  assert.equal(JSON.parse(rightKey.body).updated, true);

  const bearer = await backgroundHandler({ LENDER_DIRECTORY_REFRESH_TOKEN: REFRESH_SECRET })({
    httpMethod: 'POST',
    headers: { Authorization: 'Bearer ' + REFRESH_SECRET },
    body: '{}',
  });
  assert.equal(bearer.statusCode, 200);
  assert.equal(JSON.parse(bearer.body).updated, true);

  const badBearer = await backgroundHandler({ LENDER_DIRECTORY_REFRESH_TOKEN: REFRESH_SECRET })({
    httpMethod: 'POST',
    headers: { Authorization: 'Bearer nope' },
    body: '{}',
  });
  assert.equal(badBearer.statusCode, 403);
  assert.equal(JSON.parse(badBearer.body).error, 'Invalid token');

  const netlifyBearer = await backgroundHandler({ NETLIFY_AUTH_TOKEN: 'netlify-test-token' })({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer netlify-test-token' },
    body: '{}',
  });
  assert.equal(netlifyBearer.statusCode, 200);
  const netlifyLog = JSON.parse(netlifyBearer.body).log;
  assert.equal(netlifyLog.status, 'published');
  assert.equal(netlifyLog.steps.some((step) => step.step === 'writeVersion' && step.phase === 'done'), true);
});

test('writeVersion writes blob files in batches of 10', async () => {
  assert.equal(build.WRITE_BATCH, 10);
  const store = memoryStore();
  let active = 0;
  let maxActive = 0;
  const realSet = store.setJSON.bind(store);
  store.setJSON = async function (key, value) {
    active += 1;
    if (active > maxActive) maxActive = active;
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    return realSet(key, value);
  };
  await build.writeVersion(store, version);
  assert.equal(maxActive, 10);
  assert.equal(active, 0);
  const prefix = 'v/' + version.version + '/';
  const written = Array.from(store.files.keys()).filter((key) => key.indexOf(prefix) === 0);
  assert.equal(written.length, 2 + (core.STATES.length * 2));
  assert.deepEqual(store.files.get(prefix + 'presence/IN.json'), version.presence.IN || []);
  assert.deepEqual(store.files.get(prefix + 'sba/TX.json'), version.sba.TX || {});
  assert.deepEqual(store.files.get(prefix + 'meta.json'), version.meta);
});

test('Fannie Mae fetch sends a browser User-Agent', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url: String(url), headers: (options && options.headers) || {} });
    return {
      ok: true,
      status: 200,
      text: async () => '<h2>Example Lender LLC</h2><p>Pat Lee</p> pat@example.com',
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };
  await build.loadAgency({
    fetch: fetchImpl,
    now: () => new Date('2026-12-12T00:00:00Z'),
  });
  const fannie = seen.find((call) => call.url.indexOf('fanniemae.com') !== -1);
  const hud = seen.find((call) => call.url.indexOf('hud.gov') !== -1);
  const freddie = seen.find((call) => call.url.indexOf('freddiemac.com') !== -1);
  assert.ok(fannie);
  assert.ok(hud);
  assert.ok(freddie);
  for (const call of [fannie, hud, freddie]) {
    assert.match(call.headers['User-Agent'], /Mozilla\/5.0/);
    assert.equal(call.headers['User-Agent'], build.AGENCY_HEADERS['User-Agent']);
    assert.match(call.headers.Accept, /text\/html/);
    assert.match(call.headers.Accept, /application\/xhtml\+xml/);
    assert.equal(call.headers.Accept, build.AGENCY_HEADERS.Accept);
  }
});

test('refresh failures are stored and a log error does not hide a published version', async () => {
  const failedStore = memoryStore();
  const failed = await build.runRefresh({
    store: failedStore,
    force: true,
    build: async () => { throw new Error('download exploded'); },
  });
  assert.equal(failed.updated, false);
  assert.equal(failed.reason, 'failed');
  assert.match(failedStore.files.get('logs/latest.json').error, /download exploded/);
  assert.equal(failedStore.files.get('logs/latest.json').status, 'failed');

  const writeStore = memoryStore();
  const realWrite = writeStore.setJSON.bind(writeStore);
  writeStore.setJSON = async function (key, value) {
    if (String(key).indexOf('/presence/') !== -1) throw new Error('blob write failed');
    return realWrite(key, value);
  };
  const writeFailed = await build.runRefresh({
    store: writeStore,
    force: true,
    build: async () => version,
  });
  assert.equal(writeFailed.updated, false);
  assert.equal(writeFailed.reason, 'failed');
  assert.match(writeFailed.error, /blob write failed/);
  assert.equal(writeStore.files.get('logs/latest.json').status, 'failed');
  assert.equal(writeStore.files.get('logs/latest.json').step, 'writeVersion');
  assert.equal(await build.readCurrent(writeStore), null);

  const quiet = memoryStore();
  const realQuiet = quiet.setJSON.bind(quiet);
  quiet.setJSON = async function (key, value) {
    if (String(key).indexOf('logs/') === 0) throw new Error('log blob failed');
    return realQuiet(key, value);
  };
  const published = await build.runRefresh({
    store: quiet,
    force: true,
    build: async () => version,
  });
  assert.equal(published.updated, true);
  assert.equal(published.version, version.version);
  const current = await build.readCurrent(quiet);
  assert.equal(current.version, version.version);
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
  const directoryItem = items.find((item) => item.id === 'lender-directory');
  assert.ok(directoryItem);
  assert.equal(directoryItem.link, 'lender-directory.html');
  const privateLenders = items.find((item) => item.id === 'lender-directory-private-lenders');
  assert.ok(privateLenders);
  assert.equal(privateLenders.link, 'lender-directory.html');
  assert.match(page, /value="private"/);
  assert.match(read('assets/js/lender-directory.js'), /fix_and_flip/);
  assert.match(read('assets/js/lender-directory.js'), /dscr_rental/);
  assert.match(read('assets/js/lender-directory.js'), /construction_1_4/);
});

test('Ask ARIS from a card uses the dashboard handoff', () => {
  const storage = { value: '', setItem: function (key, value) { this.value = key + '=' + value; } };
  const location = { href: '' };
  client.askAris('Prepare the intro.', storage, location);
  assert.equal(storage.value, 'forge-quick-chat=Prepare the intro.');
  assert.equal(location.href, 'aris-coach.html');
});

const ALLOWED_PROGRAMS = ['fix_and_flip', 'dscr_rental', 'rental_portfolio', 'ground_up_construction', 'bridge', 'multifamily_5plus'];

function privateDirectory() {
  const file = JSON.parse(read('data/private-lenders.json'));
  return core.assembleVersion({
    lenders: version.lenders.concat(core.normalizePrivateLenders(file.lenders)),
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
    periods: version.meta.periods,
  });
}

function namesIn(result, group) {
  return result.cards.filter((card) => card.group === group).map((card) => card.name);
}

test('private lender file keeps verified facts and an empty partner slot', () => {
  const file = JSON.parse(read('data/private-lenders.json'));
  const partners = JSON.parse(read('data/lender-partners.json'));
  assert.deepEqual(partners.partners, []);
  assert.equal(Array.isArray(file.lenders), true);
  assert.equal(file.lenders.length, 11);
  const ids = new Set();
  for (const lender of file.lenders) {
    assert.equal(ids.has(lender.id), false, lender.id);
    ids.add(lender.id);
    assert.equal(lender.id.startsWith('private:'), true, lender.id);
    assert.equal(lender.website.startsWith('https://'), true, lender.id);
    assert.match(lender.verifiedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(Array.isArray(lender.sourceUrls) && lender.sourceUrls.length > 0, true, lender.id);
    assert.equal(lender.featured, false, lender.id);
    assert.equal(lender.partnerBadge, null, lender.id);
    assert.equal(lender.referralUrl, null, lender.id);
    assert.notDeepEqual(lender.states, []);
    for (const program of lender.programs) assert.equal(ALLOWED_PROGRAMS.includes(program), true, program);
    const lists = [lender.states];
    if (lender.statesByProgram) {
      for (const key of Object.keys(lender.statesByProgram)) lists.push(lender.statesByProgram[key]);
    }
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      assert.equal(list.length > 0, true, lender.id);
      for (const st of list) assert.equal(core.STATES.includes(st), true, lender.id + ' ' + st);
    }
    for (const map of [lender.statesConditional, lender.statesUnconfirmed]) {
      if (!map) continue;
      for (const st of Object.keys(map)) assert.equal(core.STATES.includes(st), true, st);
    }
  }
  assert.deepEqual(core.COUNT_KEYS, ['fdic', 'ncua', 'sba7a', 'sba504', 'hud', 'fannie', 'freddie']);
});

test('private lender normalization keeps nulls and rejects a featured record without disclosure', () => {
  const dropped = core.normalizePrivateLenders([
    { name: '', website: 'https://missing-name.example', verifiedAt: '2026-12-11' },
    { name: 'No Site', website: '', verifiedAt: '2026-12-11' },
    { name: 'No Date', website: 'https://no-date.example', verifiedAt: '' },
    {
      name: 'Kept Nulls',
      website: 'https://kept.example',
      verifiedAt: '2026-12-11',
      phone: null,
      hqCity: null,
      hqState: null,
      programs: ['fix_and_flip'],
      states: ['IN'],
      sourceUrls: ['https://kept.example'],
      featured: false,
      partnerBadge: null,
      referralUrl: null,
    },
  ]);
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].id, 'private:kept-nulls');
  assert.equal(dropped[0].phone, null);
  assert.equal(dropped[0].hq.city, '');
  assert.equal(dropped[0].hq.state, '');
  assert.equal(dropped[0].hq.address, '');
  assert.equal(dropped[0].privateLender, true);
  assert.equal(dropped[0].private.featured, false);
  assert.equal(dropped[0].private.partnerBadge, null);
  assert.equal(dropped[0].private.referralUrl, null);

  const featured = core.normalizePrivateLenders([{
    name: 'Featured Co',
    website: 'https://featured.example',
    verifiedAt: '2026-12-11',
    featured: true,
    programs: ['fix_and_flip'],
    states: ['IN'],
    sourceUrls: ['https://featured.example'],
    programTerms: [{ program: 'fix_and_flip', label: 'Fix', minLoan: 100000, maxLoan: 200000, ltvNote: 'Up to 80% LTC' }],
  }]);
  const bad = core.assembleVersion({
    lenders: featured,
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
  });
  const rejected = core.validateVersion(bad, null);
  assert.equal(rejected.ok, false);
  assert.match(rejected.errors.join('\n'), /featured/);

  const disclosed = core.normalizePrivateLenders([{
    name: 'Disclosed Co',
    website: 'https://disclosed.example',
    verifiedAt: '2026-12-11',
    featured: true,
    partnerDisclosure: 'FORGE may receive a referral fee if you close.',
    partnerBadge: 'Sample Partner',
    referralUrl: 'https://disclosed.example/apply',
    programs: ['fix_and_flip'],
    states: ['IN'],
    sourceUrls: ['https://disclosed.example'],
    programTerms: [{ program: 'fix_and_flip', label: 'Fix', minLoan: 100000, maxLoan: 200000, ltvNote: 'Up to 80% LTC' }],
  }]);
  const okVersion = core.assembleVersion({
    lenders: disclosed,
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
  });
  assert.equal(core.validateVersion(okVersion, null).ok, true);
  const card = core.searchLenders(okVersion, { state: 'IN', asset: 'fix_and_flip' }).cards[0];
  assert.equal(card.group, 'featured');
  assert.equal(card.featured, true);
  assert.equal(card.partnerBadge, 'Sample Partner');
  assert.equal(card.referralUrl, 'https://disclosed.example/apply');
  assert.equal(card.phoneNote, undefined);
  assert.equal(card.hqNote, undefined);
});

test('fix-and-flip and DSCR search follows each lender state list', () => {
  const directory = privateDirectory();
  const indiana = core.searchLenders(directory, { state: 'IN', asset: 'fix_and_flip', limit: 100 });
  assert.deepEqual(namesIn(indiana, 'private'), [
    'Anchor Loans',
    'CoreVest Finance',
    'Dominion Financial',
    'Easy Street Capital',
    'Kiavi',
    'LendingOne',
    'Lima One Capital',
    'RCN Capital',
  ]);
  assert.deepEqual(namesIn(indiana, 'private_confirm'), ['Groundfloor Lending', 'New Silver']);
  assert.equal(indiana.cards.some((card) => card.name === 'Visio Lending'), false);
  assert.equal(namesIn(indiana, 'featured').length, 0);
  const groups = indiana.cards.map((card) => card.group);
  assert.ok(groups.lastIndexOf('private') < groups.indexOf('private_confirm'));
  const privateNames = namesIn(indiana, 'private');
  assert.deepEqual(privateNames, privateNames.slice().sort((a, b) => a.localeCompare(b)));
  const lima = indiana.cards.find((card) => card.name === 'Lima One Capital');
  assert.match(lima.why, /Publishes FixNFlip \(1-4 units\) for Indiana: \$100,000–\$5,000,000/);
  assert.match(lima.why, /lender's website, verified Dec 11, 2026/);
  assert.match(lima.askAris, /asked about FixNFlip \(1-4 units\) financing/);
  assert.match(lima.askAris, /Do not quote rates/);
  assert.equal(lima.loanRange, '$100,000–$5,000,000');

  const nevada = core.searchLenders(directory, { state: 'NV', asset: 'fix_and_flip', limit: 100 });
  assert.deepEqual(namesIn(nevada, 'private'), ['Anchor Loans', 'Easy Street Capital', 'Kiavi', 'Lima One Capital']);
  for (const name of ['Dominion Financial', 'RCN Capital', 'CoreVest Finance', 'LendingOne']) {
    assert.equal(nevada.cards.some((card) => card.name === name), false, name);
  }

  const rentalLouisiana = core.searchLenders(directory, { state: 'LA', asset: 'dscr_rental', limit: 100 });
  assert.equal(namesIn(rentalLouisiana, 'private').includes('Easy Street Capital'), true);
  const flipLouisiana = core.searchLenders(directory, { state: 'LA', asset: 'fix_and_flip', limit: 100 });
  assert.equal(flipLouisiana.cards.some((card) => card.name === 'Easy Street Capital'), false);

  const vermont = core.searchLenders(directory, { state: 'VT', asset: 'fix_and_flip', limit: 100 });
  const corevest = vermont.cards.find((card) => card.name === 'CoreVest Finance');
  assert.equal(corevest.group, 'private');
  assert.match(corevest.statesNote, /\$1,000,000/);
  for (const name of ['Lima One Capital', 'RCN Capital', 'Anchor Loans']) {
    assert.equal(vermont.cards.some((card) => card.name === name), false, name);
  }

  const idaho = core.searchLenders(directory, { state: 'ID', asset: 'fix_and_flip', limit: 100 });
  assert.equal(idaho.cards.find((card) => card.name === 'CoreVest Finance').group, 'private_confirm');
  assert.equal(namesIn(idaho, 'private').includes('CoreVest Finance'), false);

  const illinois = core.searchLenders(directory, { state: 'IL', asset: 'fix_and_flip', limit: 100 });
  const easy = illinois.cards.find((card) => card.name === 'Easy Street Capital');
  assert.equal(easy.group, 'private');
  assert.match(easy.statesNote, /Not offered in: Chicago, IL/);

  const district = core.searchLenders(directory, { state: 'DC', asset: 'fix_and_flip', limit: 100 });
  assert.deepEqual(namesIn(district, 'private'), ['Anchor Loans', 'Kiavi']);
  assert.deepEqual(namesIn(district, 'private_confirm'), ['Groundfloor Lending', 'New Silver']);
});

test('1-4 family bank balances rank the new filters and old blobs stay blank', () => {
  const bank = core.normalizeFdic({
    institutions: [{ CERT: 700, NAME: 'FAMILY BANK', WEBADDR: 'family.example', ADDRESS: '1 MAIN', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', ACTIVE: 1 }],
    financials: [{ CERT: 700, REPDTE: '20260930', LNRERES: 100, LNRERSFM: 80, LNRECNFM: 5, LNRECONS: 10, LNRENRES: 0, LNREMULT: 0, ASSET: 1000 }],
    locations: [{ CERT: 700, ADDRESS: '1 MAIN', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', MAINOFF: 1 }],
  })[0];
  const dataset = core.assembleVersion({
    lenders: privateDirectory().lenders.concat([bank]),
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
  });
  const flip = core.searchLenders(dataset, { state: 'IN', asset: 'fix_and_flip', limit: 100 });
  const family = flip.cards.find((card) => card.id === 'fdic:700');
  assert.equal(family.group, 'bank');
  assert.match(family.why, /1-4 family residential loans/);
  assert.match(family.why, /Confirm investor and rehab lending directly\./);
  const order = flip.cards.map((card) => card.group);
  assert.ok(order.lastIndexOf('private') < order.indexOf('private_confirm'));
  assert.ok(order.indexOf('private_confirm') < order.indexOf('bank'));

  const rental = core.searchLenders(dataset, { state: 'IN', asset: 'dscr_rental', limit: 100 });
  assert.equal(rental.cards.find((card) => card.id === 'fdic:700').group, 'bank');
  const construction = core.searchLenders(dataset, { state: 'IN', asset: 'construction_1_4', limit: 100 });
  assert.equal(construction.cards.find((card) => card.id === 'fdic:700').group, 'bank');

  const old = core.normalizeFdic({
    institutions: [{ CERT: 701, NAME: 'OLD BALANCE BANK', WEBADDR: 'old.example', ADDRESS: '2 MAIN', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', ACTIVE: 1 }],
    financials: [{ CERT: 701, REPDTE: '20260930', LNRECONS: 10, LNRENRES: 1, LNREMULT: 1, ASSET: 1000 }],
    locations: [{ CERT: 701, ADDRESS: '2 MAIN', CITY: 'INDIANAPOLIS', STALP: 'IN', ZIP: '46204', MAINOFF: 1 }],
  })[0];
  assert.equal(old.metrics.res14, 0);
  assert.equal(old.metrics.res14First, 0);
  assert.equal(old.metrics.cons14, 0);
  const hidden = core.searchLenders(core.assembleVersion({
    lenders: [old],
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
  }), { state: 'IN', asset: 'fix_and_flip' });
  assert.equal(hidden.cards.some((card) => card.id === 'fdic:701'), false);
  assert.equal(hidden.total, 0);
});

test('the directory API serves bundled private lenders before a blob refresh', async () => {
  const member = async () => ({ access: { memberId: 'mem_test', active: true } });
  const withDataset = await api.createHandler({
    enforceMembership: member,
    dataset: version,
  })({ httpMethod: 'GET', queryStringParameters: { state: 'IN', asset: 'fix_and_flip', limit: '100' } });
  assert.equal(withDataset.statusCode, 200);
  const listed = JSON.parse(withDataset.body);
  assert.equal(listed.cards.some((card) => card.name === 'Kiavi'), true);

  const stale = JSON.parse(JSON.stringify(version));
  stale.lenders = stale.lenders.concat([{
    id: 'private:kiavi',
    name: 'STALE KIAVI',
    types: ['private_lender'],
    privateLender: true,
    partner: false,
    hq: { address: '', city: '', state: '', zip: '' },
    metrics: {},
    sources: [],
    officesByState: {},
    sba: { byState: {} },
  }]);
  const replaced = await api.createHandler({
    enforceMembership: member,
    dataset: stale,
  })({ httpMethod: 'GET', queryStringParameters: { state: 'IN', asset: 'fix_and_flip', limit: '100' } });
  const replacedBody = JSON.parse(replaced.body);
  assert.equal(replacedBody.cards.some((card) => card.name === 'STALE KIAVI'), false);
  assert.equal(replacedBody.cards.filter((card) => card.name === 'Kiavi').length, 1);

  const missing = await api.createHandler({
    enforceMembership: member,
    store: memoryStore(),
  })({ httpMethod: 'GET', queryStringParameters: { state: 'IN', asset: 'fix_and_flip', limit: '100' } });
  assert.equal(missing.statusCode, 200);
  const missingBody = JSON.parse(missing.body);
  assert.equal(missingBody.dataAsOf.label, 'Private lender details verified from lender websites on Dec 11, 2026');
  assert.equal(missingBody.cards.some((card) => card.name === 'Lima One Capital'), true);

  const stillBlocked = await api.createHandler({
    enforceMembership: member,
    store: memoryStore(),
  })({ httpMethod: 'GET', queryStringParameters: { state: 'IN', asset: 'multifamily' } });
  assert.equal(stillBlocked.statusCode, 503);
});

test('schema 1 is rebuilt when the quarters have not changed', async () => {
  const store = memoryStore();
  const stored = core.assembleVersion({
    lenders: version.lenders,
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-01T00:00:00Z',
    periods: { fdic: '2026-09-30', ncua: '2026-09-30', sba: '2026-09-30' },
  });
  stored.meta.schema = 1;
  await build.writeVersion(store, stored);
  await build.writeJson(store, 'current.json', { version: stored.version, previousVersion: null, dataAsOf: stored.meta.dataAsOf });
  let builtTimes = 0;
  const result = await build.runRefresh({
    store: store,
    periods: { fdic: '2026-09-30', ncua: '2026-09-30', sba: '2026-09-30' },
    build: async () => { builtTimes += 1; return version; },
  });
  assert.equal(builtTimes, 1);
  assert.equal(result.reason, undefined);
  assert.equal(result.updated, true);
  const directory = privateDirectory();
  assert.equal(directory.meta.schema, 2);
  assert.equal(directory.meta.counts.private, 11);
  const validation = core.validateVersion(directory, version.meta);
  assert.equal(validation.ok, true, validation.errors.join('; '));
});

test('a private lender card escapes terms and keeps the apply link sponsored', () => {
  const html = client.renderCard({
    id: 'private:sample',
    name: 'A & B <script>',
    badges: ['Private / Investor Lender'],
    programs: ['Fix & Flip'],
    why: 'Publishes loans',
    loanRange: '$100,000–$5,000,000',
    ltvNote: 'Up to 95% LTC, 75% LTARV',
    statesNote: 'Not offered in: Chicago, IL',
    verifiedAt: '2026-12-11',
    website: 'https://example.com',
    sources: [{ id: 'lender-site', label: 'Lender website (verified 2026-12-11)', url: 'https://example.com' }],
    featured: true,
    referralUrl: 'https://example.com/apply',
    partnerBadge: 'Sample Badge',
    hq: { city: 'Austin', state: 'TX' },
    localOffices: [],
    askAris: 'ask',
  });
  assert.match(html, /Loan size \$100,000–\$5,000,000 · Up to 95% LTC, 75% LTARV/);
  assert.match(html, /Details from the lender's website, verified Dec 11, 2026/);
  assert.match(html, /Source: Lender website/);
  assert.match(html, /rel="sponsored noopener noreferrer"/);
  assert.match(html, /ld-badge-partner/);
  assert.match(html, /Not offered in: Chicago, IL/);
  assert.match(html, /A &amp; B &lt;script&gt;/);
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('phoneNote'), false);
});

function officeListHtml(html) {
  const match = String(html || '').match(/<ul class="ld-offices">([\s\S]*?)<\/ul>/);
  return match ? match[1] : '';
}

function liCount(html) {
  return (officeListHtml(html).match(/<li>/g) || []).length;
}

test('lendsOn lists only verified balances, programs, and badges', () => {
  const multi = core.searchLenders(version, { state: 'IN', asset: 'multifamily' });
  const bank = multi.cards.find((card) => card.id === 'fdic:100');
  assert.equal(bank.lendsOn, 'Multifamily (5+ units), Commercial real estate, Construction & land, SBA 7(a), SBA 504');
  assert.equal(bank.lendsOn.includes('1\u20134'), false);
  const hoosier = multi.cards.find((card) => card.name === 'Hoosier Community');
  assert.equal(hoosier.lendsOn, 'Multifamily (5+ units), Commercial real estate, Construction & land');
  assert.equal(hoosier.lendsOn.includes('SBA'), false);

  assert.equal(core.lendsOn({
    types: ['bank'],
    metrics: { multifamily: 0, cre: 0, construction: 0, res14: 0, res14First: 0, cons14: 0 },
  }), '');
  assert.equal(core.lendsOn({
    types: ['bank'],
    metrics: { multifamily: 0, cre: 10, construction: null, res14: '', cons14: 0, res14First: 0 },
  }), 'Commercial real estate');
  assert.equal(core.lendsOn({
    types: ['bank'],
    metrics: { multifamily: 1, cre: 2, construction: 3, res14: 4, cons14: 5 },
  }), 'Multifamily (5+ units), Commercial real estate, Construction & land, 1\u20134 unit residential, 1\u20134 unit construction');
  assert.equal(core.lendsOn({
    types: ['bank', 'sba_7a', 'sba_504', 'hud_map', 'fannie_dus', 'freddie_optigo'],
    metrics: { multifamily: 1, cre: 0, construction: 0, res14: 0, res14First: 80, cons14: 0 },
  }), 'Multifamily (5+ units), 1\u20134 unit residential, SBA 7(a), SBA 504, HUD / FHA Multifamily, Fannie Mae DUS, Freddie Mac Optigo');
  assert.equal(core.lendsOn({ types: ['bank'] }), '');
  assert.equal(core.lendsOn({
    types: ['credit_union'],
    metrics: { multifamily: 0, cre: 0, construction: 0, res14: 500, cons14: 500 },
  }), '');
  assert.equal(core.lendsOn({
    types: ['credit_union'],
    metrics: { multifamily: 2000000, cre: 0, construction: 0 },
  }), 'Multifamily (5+ units)');
  assert.equal(core.lendsOn({
    types: ['credit_union', 'sba_7a', 'sba_504'],
    metrics: { multifamily: 0, cre: 0, construction: 0 },
  }), 'SBA 7(a), SBA 504');

  const agency = core.searchLenders(version, { state: 'IN', asset: 'multifamily', type: 'agency' });
  assert.equal(agency.cards.find((card) => card.name === 'Adroc Capital, LLC').lendsOn, 'HUD / FHA multifamily');
  assert.equal(agency.cards.find((card) => card.id === 'fannie:arbor-commercial-funding-i-llc').lendsOn, 'Fannie Mae DUS multifamily');
  assert.equal(agency.cards.find((card) => card.name === 'Arbor Agency Lending LLC').lendsOn, 'Freddie Mac Optigo multifamily');

  const sba = core.searchLenders(version, { state: 'IN', asset: 'sba_commercial', limit: 100 });
  assert.equal(sba.cards.find((card) => card.name === 'Specialty Storage Capital').lendsOn, 'SBA 7(a) business & commercial real estate');
  assert.equal(sba.cards.find((card) => card.name === 'Midwest Development Company').lendsOn, 'SBA 504 owner-occupied commercial real estate');

  const directory = privateDirectory();
  const flip = core.searchLenders(directory, { state: 'IN', asset: 'fix_and_flip', limit: 100 });
  const lima = flip.cards.find((card) => card.name === 'Lima One Capital');
  assert.equal(lima.lendsOn, 'Fix & Flip / Rehab, DSCR Long-Term Rentals, Rental Portfolio, Ground-Up Construction, Bridge ($100K\u2013$5M)');
  const dscr = core.searchLenders(directory, { state: 'IN', asset: 'dscr_rental', type: 'private', limit: 100 });
  const visio = dscr.cards.find((card) => card.name === 'Visio Lending');
  assert.equal(visio.lendsOn, 'DSCR Long-Term Rentals');
  assert.equal(visio.lendsOn.includes('$'), false);

  assert.equal(core.lendsOn({
    types: ['private_lender'],
    privateLender: true,
    private: {
      programs: ['fix_and_flip', 'made_up'],
      programTerms: [{ program: 'bridge', label: 'Mystery Bridge', minLoan: 75000, maxLoan: 2000000 }],
      minLoan: null,
      maxLoan: null,
    },
  }), 'Fix & Flip / Rehab, Bridge');
  assert.equal(core.lendsOn({
    types: ['private_lender'],
    private: { programs: ['dscr_rental'], programTerms: [], minLoan: null, maxLoan: 3000000 },
  }), 'DSCR Long-Term Rentals (up to $3M)');
  assert.equal(core.lendsOn({
    types: ['private_lender'],
    private: { programs: ['rental_portfolio'], programTerms: [], minLoan: 100000, maxLoan: null },
  }), 'Rental Portfolio ($100K+)');
  assert.equal(core.lendsOn({
    types: ['private_lender'],
    private: { programs: [], programTerms: [], minLoan: 100000, maxLoan: 5000000 },
  }), '');

  const shown = client.renderCard({
    id: 'fdic:100',
    name: 'First Bank',
    badges: ['Bank'],
    why: 'Holds loans',
    lendsOn: 'Multifamily (5+ units), SBA 7(a)',
    localOffices: [],
    sources: [],
    askAris: '',
  });
  assert.ok(shown.indexOf('ld-lends') < shown.indexOf('ld-why'));
  assert.match(shown, /<span class="ld-lends-label">Lends on:<\/span> Multifamily \(5\+ units\), SBA 7\(a\)/);
  const escaped = client.renderCard({
    id: 'x',
    name: 'A',
    why: 'Because',
    lendsOn: 'A & B <script>',
    localOffices: [],
    sources: [],
    askAris: '',
  });
  assert.match(escaped, /A &amp; B &lt;script&gt;/);
  assert.equal(escaped.includes('<script>'), false);
});

test('results summary header explains the selected financing and lender type', () => {
  const multi = core.searchLenders(version, { state: 'IN', asset: 'multifamily', type: 'credit_union' });
  assert.equal(multi.dataAsOf.quarter, 'Q3 2026');
  assert.equal(multi.stateName, 'Indiana');
  assert.equal(multi.assetLabel, 'Apartments / Multifamily (5+ units)');
  const unions = client.resultsSummary({
    stateName: multi.stateName,
    asset: multi.asset,
    assetLabel: multi.assetLabel,
    type: 'credit_union',
    quarter: multi.dataAsOf.quarter,
  });
  assert.equal(unions.title, 'Indiana · Apartments / Multifamily (5+ units) · Credit Unions');
  assert.equal(unions.text, 'Local credit unions actively holding 5+ unit multifamily loans on their own books, ranked by federal Q3 2026 call-report balances.');

  const commercial = core.searchLenders(version, { state: 'IN', asset: 'commercial', type: 'bank' });
  const banks = client.resultsSummary({
    stateName: commercial.stateName,
    asset: commercial.asset,
    assetLabel: commercial.assetLabel,
    type: 'bank',
    quarter: commercial.dataAsOf.quarter,
  });
  assert.equal(banks.title, 'Indiana · Commercial / Retail / Industrial · Banks');
  assert.equal(banks.text, 'Local FDIC banks actively holding commercial real estate loans on their own books, ranked by federal Q3 2026 call-report balances.');
  assert.equal(banks.text.includes('multifamily'), false);

  const allMulti = client.resultsSummary({
    stateName: 'Indiana',
    asset: 'multifamily',
    assetLabel: 'Apartments / Multifamily (5+ units)',
    type: 'all',
    quarter: 'Q3 2026',
  });
  assert.match(allMulti.text, /HUD, Fannie Mae, and Freddie Mac agency lenders/);
  assert.match(allMulti.text, /local banks and credit unions actively holding 5\+ unit multifamily loans on their own books, ranked by federal Q3 2026 call-report balances/);

  const flip = client.resultsSummary({
    stateName: 'Indiana',
    asset: 'fix_and_flip',
    assetLabel: 'Fix & Flip / Rehab (1-4 units)',
    type: 'all',
    quarter: 'Q3 2026',
  });
  assert.equal(flip.title, 'Indiana · Fix & Flip / Rehab (1-4 units) · All lenders');
  assert.equal(flip.text, 'National private investor lenders offering fix-and-flip rehab loans, alongside local FDIC banks with active 1\u20134 family real estate portfolios.');

  const dscr = client.resultsSummary({
    stateName: 'Texas',
    asset: 'dscr_rental',
    assetLabel: 'DSCR / Long-Term Rental (1-4 units)',
    type: 'private',
    quarter: '',
  });
  assert.equal(dscr.title, 'Texas · DSCR / Long-Term Rental (1-4 units) · Private / Investor Lenders');
  assert.equal(dscr.text, 'National private investor lenders offering DSCR long-term rental loans.');
  assert.equal(dscr.text.includes('FDIC'), false);

  const sba = client.resultsSummary({
    stateName: 'Indiana',
    asset: 'sba_commercial',
    assetLabel: 'SBA Commercial',
    type: 'sba',
    quarter: 'Q3 2026',
  });
  assert.match(sba.text, /SBA 7\(a\) and 504 lenders with approved small-business loans/);
  const agency = client.resultsSummary({
    stateName: 'Indiana',
    asset: 'multifamily',
    assetLabel: 'Apartments / Multifamily (5+ units)',
    type: 'agency',
    quarter: 'Q3 2026',
  });
  assert.match(agency.text, /HUD \/ FHA MAP, Fannie Mae DUS, and Freddie Mac Optigo/);

  const undated = client.resultsSummary({
    stateName: 'Indiana',
    asset: 'multifamily',
    assetLabel: 'Apartments / Multifamily (5+ units)',
    type: 'bank',
    quarter: '',
  });
  assert.equal(undated.text.includes('Q3'), false);
  assert.match(undated.text, /ranked by federal call-report balances/);

  const html = client.renderSummary({
    stateName: 'Indiana <script>',
    asset: 'multifamily',
    assetLabel: 'Apartments / Multifamily (5+ units)',
    type: 'credit_union',
    quarter: 'Q3 2026',
  });
  assert.match(html, /class="ld-summary-title"/);
  assert.match(html, /Indiana &lt;script&gt;/);
  assert.equal(html.includes('<script>'), false);
  assert.match(read('lender-directory.html'), /id="ld-summary"/);
  assert.match(read('assets/js/lender-directory.js'), /showSummary/);
});

test('every card with more than 3 locations collapses to 3 until expanded', () => {
  const branches = [];
  for (let i = 0; i < 9; i++) {
    branches.push({
      name: 'Branch ' + i,
      address: (i + 1) + ' Oak',
      city: 'Indianapolis',
      zip: '4620' + i,
      main: i === 0,
      hours: null,
    });
  }
  const everwise = {
    id: 'ncua:everwise',
    name: 'Everwise Credit Union',
    types: ['credit_union'],
    partner: false,
    hq: { address: '1 Oak', city: 'Indianapolis', state: 'IN', zip: '46204' },
    metrics: { multifamily: 1000, cre: 0, construction: 0, res14: 0, res14First: 0, cons14: 0, reportDate: '2026-09-30' },
    sba: { byState: {} },
    sources: [],
    officesByState: { IN: branches },
  };
  const dataset = core.assembleVersion({
    lenders: [everwise],
    quarterEnding: '2026-09-30',
    builtAt: '2026-12-12T00:00:00Z',
  });
  const result = core.searchLenders(dataset, { state: 'IN', asset: 'multifamily', type: 'credit_union' });
  assert.equal(result.cards.length, 1);
  assert.equal(result.cards[0].localOfficeCount, 9);
  assert.equal(result.cards[0].localOffices.length, core.OFFICE_PREVIEW);
  const sliced = client.renderCard(result.cards[0]);
  assert.equal(liCount(sliced), 3);
  assert.match(sliced, /See all 9 locations/);
  assert.equal(sliced.includes('Show fewer locations'), false);
  assert.match(officeListHtml(sliced), /Branch 0/);
  assert.equal(officeListHtml(sliced).includes('Branch 3'), false);

  const fullPayload = Object.assign({}, result.cards[0], {
    localOffices: branches.slice(),
    localOfficeCount: branches.length,
  });
  const expandedByDefault = client.renderCard(fullPayload);
  assert.equal(liCount(expandedByDefault), 3);
  assert.match(expandedByDefault, /See all 9 locations/);
  assert.equal(officeListHtml(expandedByDefault).includes('Branch 8'), false);
  const opened = client.officeBlock(fullPayload, true);
  assert.equal(liCount(opened), 9);
  assert.match(opened, /Show fewer locations/);
  assert.match(officeListHtml(opened), /Branch 8/);

  const four = client.renderCard(Object.assign({}, fullPayload, {
    localOffices: branches.slice(0, 4),
    localOfficeCount: 4,
  }));
  assert.equal(liCount(four), 3);
  assert.match(four, /See all 4 locations/);

  const previewOnly = client.renderCard(Object.assign({}, result.cards[0], { localOfficeCount: 7 }));
  assert.equal(liCount(previewOnly), 3);
  assert.match(previewOnly, /See all 7 locations/);
  assert.equal(previewOnly.includes('data-offices'), false);

  const exact = client.renderCard(Object.assign({}, fullPayload, {
    localOffices: branches.slice(0, 3),
    localOfficeCount: 3,
  }));
  assert.equal(liCount(exact), 3);
  assert.equal(exact.includes('ld-more'), false);

  const shortList = client.renderCard(Object.assign({}, fullPayload, {
    localOffices: branches.slice(0, 2),
    localOfficeCount: 2,
  }));
  assert.equal(liCount(shortList), 2);
  assert.equal(shortList.includes('ld-more'), false);
  assert.equal(client.OFFICE_PREVIEW, 3);
  assert.match(read('assets/js/lender-directory.js'), /Show fewer locations/);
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
