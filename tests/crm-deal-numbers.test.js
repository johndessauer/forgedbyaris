// CRM deal bot actions, strategy-aware Deal Numbers, API persistence, and MCP reads.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ui = require('../assets/js/command-center');
const numbers = require('../netlify/functions/_Lib/deal-numbers');
const { presentCrmDeal, createMemoryData } = require('../netlify/functions/_Lib/mcp-data');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('renderDealActions returns the three buttons without a nested deal-bot-actions wrapper', () => {
  const html = ui.renderDealActions();
  assert.match(html, /Draft follow-up/);
  assert.match(html, /Open LOI/);
  assert.match(html, /Ask your bot/);
  assert.equal(html.includes('deal-bot-actions'), false);
  assert.equal((html.match(/<button /g) || []).length, 3);

  const page = read('crm.html');
  assert.match(page, /<div class="deal-bot-actions" id="deal-bot-actions"><\/div>/);
  const css = read('assets/css/command-center.css');
  assert.match(css, /\.deal-bot-actions \{[^}]*display:\s*none;/);
  const js = read('assets/js/command-center.js');
  assert.match(js, /actions\.style\.display = deal \? 'flex' : 'none'/);
  assert.match(js, /actions\.innerHTML = deal \? renderDealActions\(\) : ''/);
});

test('strategy-aware missingDealInputs follows the CRM deal type', () => {
  assert.equal(ui.strategyForDealType('wholesale'), 'wholesale');
  assert.equal(ui.strategyForDealType('fix_flip'), 'flip');
  assert.equal(ui.strategyForDealType('lt_rental'), 'rental');
  assert.equal(ui.strategyForDealType('str_mtr'), 'rental');
  assert.equal(ui.strategyForDealType('brrrr'), 'rental');
  assert.equal(ui.strategyForDealType('subject_to'), 'creative');
  assert.equal(ui.strategyForDealType('seller_finance'), 'creative');
  assert.equal(ui.strategyForDealType('units_2_4'), 'commercial');
  assert.equal(ui.strategyForDealType('commercial_5plus'), 'commercial');

  assert.deepEqual(ui.missingDealInputs({ deal_type: 'wholesale' }), ['ARV', 'Purchase Price', 'Repairs']);
  assert.deepEqual(ui.missingDealInputs({ deal_type: 'fix_flip', arv: 200000 }), ['Purchase Price', 'Repairs']);
  assert.deepEqual(
    ui.missingDealInputs({ deal_type: 'lt_rental', deal_numbers: { purchase_price: 150000 } }),
    ['Monthly Rent', 'Monthly Expenses']
  );
  assert.deepEqual(
    ui.missingDealInputs({ deal_type: 'str_mtr', purchase_price: 180000, monthly_rent: 1600, monthly_expenses: 700 }),
    []
  );
  assert.deepEqual(
    ui.missingDealInputs({ deal_type: 'subject_to', deal_numbers: { purchase_price: 210000, entry_fee: 8000 } }),
    ['Monthly Payment']
  );
  assert.deepEqual(
    ui.missingDealInputs({ deal_type: 'commercial_5plus', purchase_price: 900000 }),
    ['Annual NOI']
  );
  assert.deepEqual(
    ui.missingDealInputs({ deal_type: 'units_2_4', deal_numbers: { purchase_price: 420000, monthly_gross_income: 3800 } }),
    []
  );

  const wholesaleFields = ui.fieldsForDealType('wholesale').map((field) => field.key);
  assert.deepEqual(wholesaleFields, ['arv', 'purchase_price', 'repairs', 'assignment_fee']);
  assert.deepEqual(ui.fieldsForDealType('fix_flip').map((field) => field.key), ['arv', 'purchase_price', 'repairs']);
  assert.deepEqual(
    ui.fieldsForDealType('lt_rental').map((field) => field.key),
    ['purchase_price', 'arv', 'repairs', 'monthly_rent', 'monthly_expenses']
  );
  assert.match(ui.renderDealNumbers('wholesale', { arv: 195000 }), /Est\. Assignment Fee/);
  assert.match(ui.renderDealNumbers('commercial_5plus', { units: 8 }), /Annual NOI/);
  assert.equal(ui.renderDealNumbers('fix_flip', { arv: '<img>' }).includes('<img>'), false);

  const prompts = ui.dealPrompts({
    property_address: '1842 Maple Ave',
    deal_type: 'lt_rental',
    stage: 'Qualified',
    deal_numbers: { purchase_price: 150000, monthly_rent: 1450, monthly_expenses: 620, arv: 210000 },
  });
  assert.match(prompts.ask, /Purchase Price: 150000/);
  assert.match(prompts.ask, /Monthly Rent: 1450/);
  assert.match(prompts.followUp, /Monthly Expenses: 620/);
  assert.match(prompts.loi, /ARV: 210000/);
});

test('deal numbers sanitizer keeps known figures and drops junk', () => {
  assert.deepEqual(numbers.sanitizeDealNumbers({
    arv: '$195,000',
    purchasePrice: '120000',
    repairs: 25000,
    assignment_fee: '10000',
    monthly_rent: '1,450',
    secret: 'nope',
    member_id: 'mem_other',
  }).value, {
    arv: 195000,
    purchase_price: 120000,
    repairs: 25000,
    assignment_fee: 10000,
    monthly_rent: 1450,
  });
  assert.equal(numbers.sanitizeDealNumbers({ arv: 'abc' }).error, 'arv must be a number.');
  assert.equal(numbers.sanitizeDealNumbers({ interest_rate: 120 }).error, 'interest_rate must be from 0 to 100.');
  assert.equal(numbers.sanitizeDealNumbers({ units: 2.5 }).error, 'units must be a whole number.');
  assert.deepEqual(numbers.presentDealNumbers({}), {});
  assert.equal(numbers.isMissingDealNumbersColumn({ message: 'column deals.deal_numbers does not exist' }), true);
});

test('MCP CRM deal reads include saved deal numbers', async () => {
  const presented = presentCrmDeal({
    id: 'crm-1',
    property_address: '1 Main',
    deal_type: 'wholesale',
    stage: 'New Lead',
    closing_date: null,
    deal_numbers: { arv: 195000, purchase_price: 120000, repairs: 25000, junk: true },
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-05T00:00:00Z',
  });
  assert.deepEqual(presented.dealNumbers, { arv: 195000, purchase_price: 120000, repairs: 25000 });

  const data = createMemoryData({
    crmDeals: [{
      id: 'crm-9',
      memberstack_id: 'mem_1',
      property_address: '9 Oak',
      deal_type: 'lt_rental',
      stage: 'Contacted',
      deal_numbers: { purchase_price: 160000, monthly_rent: 1500, monthly_expenses: 640 },
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    }],
  });
  const listed = await data.listCrmDeals('mem_1', { limit: 10 });
  assert.equal(listed.deals[0].dealNumbers.monthly_rent, 1500);
  assert.equal(listed.deals[0].dealNumbers.purchase_price, 160000);

  const mcp = read('netlify/functions/_Lib/mcp-data.js');
  assert.match(mcp, /deal_numbers/);
  assert.match(mcp, /dealNumbers: presentDealNumbers\(row\)/);
  const tools = read('netlify/functions/_Lib/mcp-tools.js');
  assert.match(tools, /including saved deal numbers/);
});

test('CRM deals API persists sanitized deal numbers and falls back when the column is missing', async () => {
  const state = {
    seq: 0,
    deals: [{
      id: 'deal-1',
      memberstack_id: 'mem_1',
      property_address: '1842 Maple Ave',
      deal_type: 'wholesale',
      stage: 'New Lead',
      closing_date: null,
      deal_numbers: { arv: 190000 },
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-02T00:00:00.000Z',
    }],
    notes: [],
    profiles: [{ memberstack_id: 'mem_1', preferences: {} }],
    missingColumn: false,
  };
  const handler = loadDealsHandler(state, { access: { memberId: 'mem_1' } });

  const listed = await handler({ httpMethod: 'GET', queryStringParameters: { action: 'list' } });
  assert.equal(listed.statusCode, 200);
  assert.deepEqual(JSON.parse(listed.body).deals[0].deal_numbers, { arv: 190000 });

  const created = await handler({
    httpMethod: 'POST',
    body: JSON.stringify({
      action: 'create',
      property_address: '22 Pine',
      deal_type: 'fix_flip',
      deal_numbers: { arv: '$250,000', purchase_price: '140000', repairs: 30000, hacker: 'nope' },
    }),
  });
  assert.equal(created.statusCode, 201);
  assert.deepEqual(JSON.parse(created.body).deal.deal_numbers, { arv: 250000, purchase_price: 140000, repairs: 30000 });

  const bad = await handler({
    httpMethod: 'POST',
    body: JSON.stringify({
      action: 'update',
      id: 'deal-1',
      deal_numbers: { arv: 'not-a-number' },
    }),
  });
  assert.equal(bad.statusCode, 400);

  const updated = await handler({
    httpMethod: 'POST',
    body: JSON.stringify({
      action: 'update',
      id: 'deal-1',
      deal_type: 'lt_rental',
      deal_numbers: { purchase_price: 155000, monthly_rent: 1495, monthly_expenses: 610 },
    }),
  });
  assert.equal(updated.statusCode, 200);
  assert.deepEqual(JSON.parse(updated.body).deal.deal_numbers, {
    purchase_price: 155000,
    monthly_rent: 1495,
    monthly_expenses: 610,
  });

  state.missingColumn = true;
  const fallback = await handler({
    httpMethod: 'POST',
    body: JSON.stringify({
      action: 'update',
      id: 'deal-1',
      property_address: '1842 Maple Ave',
      deal_numbers: { arv: 1 },
    }),
  });
  assert.equal(fallback.statusCode, 200);
  assert.equal(JSON.parse(fallback.body).deal.property_address, '1842 Maple Ave');
});

test('scoreDeal is strategy-aware, Buy Box aware, and locked until required numbers exist', () => {
  const box = {
    max_offer_rule: '70% of ARV minus repairs',
    min_assignment_fee: '$10,000',
    min_dscr: '1.25',
    deal_score_floor: 60,
  };

  const locked = ui.scoreDeal({ deal_type: 'wholesale', arv: 200000 }, box);
  assert.equal(locked.ready, false);
  assert.deepEqual(locked.missing, ['Purchase Price', 'Repairs']);
  assert.equal(locked.score, null);
  assert.match(ui.renderDealScoreCard(locked), /Purchase Price, Repairs/);
  assert.match(ui.renderDealScoreCard(locked), /deal-score-card locked/);
  const readyNote = ui.renderDealNote({ missing: [] });
  assert.equal(readyNote, '');
  assert.equal(ui.renderDealNote({ missing: ['ARV', 'Purchase Price', 'Repairs'] }), '');

  const wholesaleStrong = ui.scoreDeal({
    deal_type: 'wholesale',
    deal_numbers: { arv: 200000, purchase_price: 110000, repairs: 20000, assignment_fee: 15000 },
  }, box);
  const wholesaleWeak = ui.scoreDeal({
    deal_type: 'wholesale',
    deal_numbers: { arv: 200000, purchase_price: 175000, repairs: 20000, assignment_fee: 4000 },
  }, box);
  assert.equal(wholesaleStrong.ready, true);
  assert.equal(wholesaleStrong.strategy, 'wholesale');
  assert.ok(wholesaleStrong.score > wholesaleWeak.score);
  assert.ok(wholesaleStrong.score >= 0 && wholesaleStrong.score <= 100);
  assert.match(ui.renderDealScoreCard(wholesaleStrong), /FORGE Deal Score/);
  assert.match(ui.renderDealScoreCard(wholesaleStrong), /MAO fit/);
  assert.match(ui.renderDealScorePill(wholesaleStrong), /deal-score-pill/);

  const flipStrong = ui.scoreDeal({
    deal_type: 'fix_flip',
    deal_numbers: { arv: 250000, purchase_price: 140000, repairs: 30000 },
  }, box);
  const flipWeak = ui.scoreDeal({
    deal_type: 'fix_flip',
    deal_numbers: { arv: 250000, purchase_price: 220000, repairs: 30000 },
  }, box);
  assert.equal(flipStrong.strategy, 'flip');
  assert.ok(flipStrong.score > flipWeak.score);

  const rentalStrong = ui.scoreDeal({
    deal_type: 'lt_rental',
    deal_numbers: { purchase_price: 150000, monthly_rent: 1800, monthly_expenses: 600 },
  }, box);
  const rentalWeak = ui.scoreDeal({
    deal_type: 'brrrr',
    deal_numbers: { purchase_price: 150000, monthly_rent: 900, monthly_expenses: 850 },
  }, box);
  assert.equal(rentalStrong.strategy, 'rental');
  assert.equal(rentalWeak.strategy, 'rental');
  assert.ok(rentalStrong.score > rentalWeak.score);
  assert.equal(ui.scoreDeal({ deal_type: 'str_mtr' }, box).missing.includes('Monthly Rent'), true);

  const creativeStrong = ui.scoreDeal({
    deal_type: 'subject_to',
    deal_numbers: { purchase_price: 200000, entry_fee: 5000, monthly_payment: 1100, arv: 240000, interest_rate: 3.5 },
  }, box);
  const creativeWeak = ui.scoreDeal({
    deal_type: 'seller_finance',
    deal_numbers: { purchase_price: 200000, entry_fee: 50000, monthly_payment: 2400, arv: 205000, interest_rate: 9 },
  }, box);
  assert.equal(creativeStrong.strategy, 'creative');
  assert.ok(creativeStrong.score > creativeWeak.score);

  const commercialStrong = ui.scoreDeal({
    deal_type: 'commercial_5plus',
    deal_numbers: { purchase_price: 800000, annual_noi: 80000, units: 12, arv: 950000 },
  }, box);
  const commercialWeak = ui.scoreDeal({
    deal_type: 'units_2_4',
    deal_numbers: { purchase_price: 800000, annual_noi: 24000, units: 3, arv: 810000 },
  }, box);
  assert.equal(commercialStrong.strategy, 'commercial');
  assert.ok(commercialStrong.score > commercialWeak.score);

  const floored = ui.scoreDeal({
    deal_type: 'wholesale',
    deal_numbers: { arv: 200000, purchase_price: 175000, repairs: 20000 },
  }, { deal_score_floor: 90, max_offer_rule: '70% of ARV minus repairs' });
  assert.equal(floored.belowFloor, true);
  assert.equal(floored.verdict, 'Pass');

  const html = read('crm.html');
  assert.match(html, /id="deal-score-root"/);
  assert.match(html, /renderDealScorePill/);
  const css = read('assets/css/command-center.css');
  assert.match(css, /\.deal-score-card/);
  assert.match(css, /\.score-dial/);
  assert.match(css, /\.deal-score-pill/);
});

test('CRM modal, migration, and schema include Deal Numbers', () => {
  const html = read('crm.html');
  assert.match(html, /id="deal-numbers"/);
  assert.match(html, /Deal Numbers/);
  assert.match(html, /deal_numbers: dealNumbers/);
  assert.match(html, /option value="wholesale"/);
  assert.match(html, /option value="fix_flip"/);
  assert.match(html, /option value="lt_rental"/);
  assert.match(html, /option value="str_mtr"/);
  assert.match(html, /option value="units_2_4"/);
  assert.match(html, /option value="commercial_5plus"/);

  const sql = read('sql/migrations/add-crm-deal-numbers.sql');
  assert.match(sql, /add column if not exists deal_numbers jsonb not null default '\{\}'::jsonb/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.deals from anon, authenticated/);
  assert.match(sql, /grant all on table public\.deals to service_role/);
  assert.match(sql, /begin;/);
  assert.match(sql, /commit;/);

  const schema = read('schema.sql');
  assert.match(schema, /deal_numbers jsonb not null default '\{\}'::jsonb/);
});

function loadDealsHandler(state, gate) {
  const memPath = require.resolve('../netlify/functions/_Lib/membership');
  const sbPath = require.resolve('../netlify/functions/_Lib/supabase-client');
  const stubs = {
    [memPath]: {
      enforceMembership: async () => gate || ({ response: { statusCode: 401, body: JSON.stringify({ error: 'Authentication failed' }) } }),
    },
    [sbPath]: { supabase: fakeSupabase(state) },
  };
  const orig = Module._load;
  Module._load = function (request, parent, isMain) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
    return orig.apply(this, arguments);
  };
  try {
    const resolved = require.resolve('../netlify/functions/crm-deals');
    delete require.cache[resolved];
    delete require.cache[require.resolve('../netlify/functions/_Lib/deal-numbers')];
    return require('../netlify/functions/crm-deals').handler;
  } finally {
    Module._load = orig;
  }
}

function fakeSupabase(state) {
  return {
    from(table) {
      const ctx = { filters: [], op: 'select' };
      const builder = {
        select() { return builder; },
        eq(col, val) { ctx.filters.push([col, val]); return builder; },
        in(col, vals) { ctx.filters.push([col, vals, 'in']); return builder; },
        order() { return builder; },
        insert(row) { ctx.op = 'insert'; ctx.payload = row; return builder; },
        update(row) { ctx.op = 'update'; ctx.payload = row; return builder; },
        maybeSingle() { return Promise.resolve(builder._one()); },
        single() { return Promise.resolve(builder._one()); },
        then(resolve, reject) {
          try { resolve(builder._many()); }
          catch (err) { reject(err); }
        },
        _rows() {
          const source = table === 'deals' ? state.deals : table === 'notes' ? state.notes : state.profiles;
          let rows = source.slice();
          for (const filter of ctx.filters) {
            const [col, val, kind] = filter;
            if (kind === 'in') rows = rows.filter((row) => val.includes(row[col]));
            else rows = rows.filter((row) => row[col] === val);
          }
          return rows;
        },
        _missing() {
          return { data: null, error: { message: 'column deals.deal_numbers does not exist', code: '42703' } };
        },
        _many() {
          return { data: builder._rows().map((row) => ({ ...row })), error: null };
        },
        _one() {
          if (state.missingColumn && ctx.payload && Object.prototype.hasOwnProperty.call(ctx.payload, 'deal_numbers')) {
            return builder._missing();
          }
          if (ctx.op === 'insert') {
            const row = {
              id: 'new-' + (++state.seq),
              created_at: '2026-12-18T00:00:00.000Z',
              updated_at: '2026-12-18T00:00:00.000Z',
              ...ctx.payload,
            };
            state.deals.push(row);
            return { data: { ...row }, error: null };
          }
          if (ctx.op === 'update') {
            const rows = builder._rows();
            if (!rows.length) return { data: null, error: null };
            Object.assign(rows[0], ctx.payload);
            return { data: { ...rows[0] }, error: null };
          }
          const rows = builder._rows();
          if (!rows.length) return { data: null, error: null };
          return { data: { ...rows[0] }, error: null };
        },
      };
      return builder;
    },
  };
}
