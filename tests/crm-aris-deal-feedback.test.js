// Edit Deal locked score, ARIS coaching, bot-note visibility, and XSS safety.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ui = require('../assets/js/command-center');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const BOX = {
  max_offer_rule: '70% of ARV minus repairs',
  min_assignment_fee: '$10,000',
  min_dscr: '1.25',
  deal_score_floor: 60,
};

test('missing strategy numbers render only the locked Deal Score card', () => {
  const locked = ui.scoreDeal({ deal_type: 'wholesale', arv: 200000 }, BOX);
  const scoreHtml = ui.renderDealScoreCard(locked);
  const noteHtml = ui.renderDealNote({ missing: locked.missing, dealType: 'wholesale' });
  const arisHtml = ui.renderArisDealFeedback(ui.arisDealFeedback({ deal_type: 'wholesale', arv: 200000 }, BOX));
  const combined = scoreHtml + arisHtml + noteHtml;

  assert.equal(locked.ready, false);
  assert.match(scoreHtml, /deal-score-card locked/);
  assert.match(scoreHtml, /Score unlocks with the strategy numbers/);
  assert.equal(noteHtml, '');
  assert.equal(arisHtml, '');
  assert.equal((combined.match(/Need a few numbers to score this deal/g) || []).length, 0);
  assert.equal((combined.match(/Note from your bot/g) || []).length, 0);
  assert.equal((combined.match(/class="deal-score-card/g) || []).length, 1);
  assert.equal((combined.match(/Score unlocks with the strategy numbers/g) || []).length, 1);
  assert.equal(combined.includes('ARIS DEAL FEEDBACK'), false);

  const html = read('crm.html');
  assert.match(html, /id="deal-score-root"/);
  assert.match(html, /id="deal-aris-feedback-root"/);
  assert.match(html, /id="deal-bot-note"/);
  const js = read('assets/js/command-center.js');
  assert.match(js, /paintDealBotNote/);
  assert.equal(js.includes('Need a few numbers to score this deal'), false);
  assert.equal(js.includes('Numbers are in for this deal'), false);
});

test('ARIS DEAL FEEDBACK renders strategy-aware coaching once numbers are in', async () => {
  const wholesale = {
    id: 'deal-w',
    property_address: '1842 Maple Ave',
    deal_type: 'wholesale',
    stage: 'Qualified',
    deal_numbers: { arv: 200000, purchase_price: 175000, repairs: 20000, assignment_fee: 4000 },
  };
  const rental = {
    deal_type: 'lt_rental',
    deal_numbers: { purchase_price: 150000, monthly_rent: 900, monthly_expenses: 850 },
  };
  const creative = {
    deal_type: 'subject_to',
    deal_numbers: { purchase_price: 200000, entry_fee: 50000, monthly_payment: 2400, arv: 205000, interest_rate: 9 },
  };
  const commercial = {
    deal_type: 'commercial_5plus',
    deal_numbers: { purchase_price: 800000, annual_noi: 24000, units: 3, arv: 810000 },
  };

  const wholesaleTake = ui.arisDealFeedback(wholesale, BOX);
  const rentalTake = ui.arisDealFeedback(rental, BOX);
  const creativeTake = ui.arisDealFeedback(creative, BOX);
  const commercialTake = ui.arisDealFeedback(commercial, BOX);
  assert.equal(wholesaleTake.strategy, 'wholesale');
  assert.equal(rentalTake.strategy, 'rental');
  assert.equal(creativeTake.strategy, 'creative');
  assert.equal(commercialTake.strategy, 'commercial');
  assert.match(wholesaleTake.take, /Buy Box max offer/);
  assert.match(wholesaleTake.strongest, /Buy Box max offer/);
  assert.match(wholesaleTake.risk, /above your Buy Box max offer/);
  assert.equal(wholesaleTake.strongest.includes('Vs Buy Box minimum fee'), false);
  assert.match(wholesaleTake.move, /Open at/);
  const strongWholesale = ui.arisDealFeedback({
    deal_type: 'wholesale',
    deal_numbers: { arv: 200000, purchase_price: 120000, repairs: 20000, assignment_fee: 12000 },
  }, BOX);
  assert.match(strongWholesale.strongest, /clears your Buy Box minimum/);
  assert.equal(strongWholesale.risk.includes('Vs Buy Box minimum fee'), false);
  assert.match(rentalTake.risk, /cash-flow negative|Coverage|Cap rate/);
  assert.match(rentalTake.move, /Negotiate the purchase/);
  assert.match(creativeTake.risk, /Entry fee|Interest rate|payment load/);
  assert.match(creativeTake.move, /entry fee|monthly payment/);
  assert.match(commercialTake.risk, /Cap rate|Unit count/);
  assert.match(commercialTake.move, /Retrade|Hold the offer/);

  const html = ui.renderArisDealFeedback(wholesaleTake);
  assert.match(html, /ARIS DEAL FEEDBACK/);
  assert.match(html, /Ask ARIS for deeper coaching/);
  assert.match(html, /Strongest/);
  assert.match(html, /Watch/);
  assert.match(html, /Move/);
  assert.match(ui.renderDealScoreCard(ui.scoreDeal(wholesale, BOX)), /FORGE Deal Score/);

  const payload = ui.arisDeepDivePayload(wholesale, BOX);
  assert.equal(payload.messages[0].role, 'user');
  assert.match(payload.system, /ARIS/);
  assert.match(payload.messages[0].content, /1842 Maple Ave/);
  assert.match(payload.messages[0].content, /Deal Score:/);
  assert.match(payload.messages[0].content, /Buy Box max offer rule/);

  let called = null;
  const deep = await ui.fetchArisDeepDive(async (fn, opts) => {
    called = { fn: fn, opts: opts };
    return { content: [{ text: 'Hold the wholesale offer at the Buy Box max and protect the assignment fee.' }] };
  }, wholesale, BOX);
  assert.equal(called.fn, 'aris-quote');
  assert.equal(called.opts.method, 'POST');
  assert.match(called.opts.body, /1842 Maple Ave/);
  assert.match(deep, /Buy Box max/);

  const loading = ui.renderArisDealFeedback(wholesaleTake, { loading: true });
  assert.match(loading, /ARIS is reading this deal/);
  assert.match(loading, /disabled/);
  const fallback = ui.renderArisDealFeedback(wholesaleTake, {
    error: 'ARIS deep dive is unavailable right now. The coaching take above still uses this deal\'s numbers and your Buy Box.',
  });
  assert.match(fallback, /unavailable right now/);
  const noted = ui.renderArisDealFeedback(wholesaleTake, { deepDive: deep });
  assert.match(noted, /protect the assignment fee/);

  const js = read('assets/js/command-center.js');
  assert.match(js, /apiCall\('aris-quote'/);
  assert.match(js, /Ask ARIS for deeper coaching/);
  const page = read('crm.html');
  assert.match(page, /Authorization.*Bearer/);
  assert.match(ui.renderDealActions(), /Draft follow-up/);
  assert.match(ui.renderDealActions(), /Open LOI/);
  assert.match(ui.renderDealActions(), /Ask your bot/);
});

test('NOTE FROM YOUR BOT renders only when the connected bot has real deal activity', () => {
  const deal = { id: 'crm-1', property_address: '1842 Maple Ave' };
  assert.equal(ui.latestDealNote({ deal: deal, inboxItems: [], activityItems: [], notes: [] }), null);
  assert.equal(ui.renderDealNote({}), '');
  assert.equal(ui.renderDealNote({ note: null, missing: ['ARV'] }), '');

  const arisNote = ui.latestDealNote({
    deal: deal,
    notes: [{ created_by: 'aris', body: 'ARIS already coached this deal', created_at: '2026-12-18T22:00:00.000Z' }],
  });
  assert.equal(arisNote, null);
  const studentNote = ui.latestDealNote({
    deal: deal,
    notes: [{ created_by: 'student', body: 'Called the seller', created_at: '2026-12-18T22:00:00.000Z' }],
  });
  assert.equal(studentNote, null);

  const inbox = ui.latestDealNote({
    deal: deal,
    inboxItems: [{
      property_address: '1842 Maple Ave',
      title: 'Needs You: wholesale verdict',
      draft_body: 'Walk away unless they meet MAO.',
      created_at: '2026-12-18T22:00:00.000Z',
    }],
  });
  assert.equal(inbox.source, 'inbox');
  assert.match(ui.renderDealNote({ note: inbox }), /Note from your bot/);
  assert.match(ui.renderDealNote({ note: inbox }), /Walk away unless they meet MAO/);

  const activity = ui.latestDealNote({
    deal: deal,
    activityItems: [{ title: 'Scored 1842 Maple Ave', detail: 'Pass against the Buy Box', created_at: '2026-12-18T21:00:00.000Z' }],
  });
  assert.equal(activity.source, 'activity');
  assert.match(ui.renderDealNote({ note: activity }), /Pass against the Buy Box/);

  const botNote = ui.latestDealNote({
    deal: deal,
    notes: [{ created_by: 'bot', body: 'Seller asked for a callback', created_at: '2026-12-18T20:00:00.000Z' }],
  });
  assert.equal(botNote.source, 'note');
  assert.match(ui.renderDealNote({ note: botNote }), /Seller asked for a callback/);
});

test('Deal Score, ARIS feedback, and bot notes stay XSS-safe', async () => {
  const xss = '<img src=x onerror=alert(1)>';
  const deal = {
    property_address: '1842 Maple Ave ' + xss,
    deal_type: 'wholesale',
    deal_numbers: { arv: 200000, purchase_price: 120000, repairs: 25000, assignment_fee: 12000 },
  };
  const locked = ui.renderDealScoreCard(ui.scoreDeal({ deal_type: 'wholesale' }, { max_offer_rule: xss }));
  assert.equal(locked.includes(xss), false);

  const scored = ui.scoreDeal(deal, BOX);
  const scoreHtml = ui.renderDealScoreCard(scored);
  assert.equal(scoreHtml.includes(xss), false);

  const feedback = ui.arisDealFeedback(deal, Object.assign({}, BOX, { max_offer_rule: '70% of ARV minus repairs ' + xss }));
  const arisHtml = ui.renderArisDealFeedback(feedback, { deepDive: 'Watch this ' + xss });
  assert.equal(arisHtml.includes(xss), false);
  assert.match(arisHtml, /Watch this &lt;img src=x onerror=alert\(1\)&gt;/);

  const payload = ui.arisDeepDivePayload(deal, BOX);
  assert.match(payload.messages[0].content, /1842 Maple Ave/);

  const note = ui.latestDealNote({
    deal: { id: 'crm-1', property_address: '1842 Maple Ave' },
    inboxItems: [{
      property_address: '1842 Maple Ave',
      title: 'Score ' + xss,
      draft_body: 'Walk away ' + xss,
      created_at: '2026-12-18T22:00:00.000Z',
    }],
  });
  const noteHtml = ui.renderDealNote({ note: note });
  assert.equal(noteHtml.includes(xss), false);
  assert.match(noteHtml, /Walk away &lt;img src=x onerror=alert\(1\)&gt;/);

  const failed = await ui.fetchArisDeepDive(async () => {
    throw new Error('offline');
  }, deal, BOX).then(() => 'ok', () => 'failed');
  assert.equal(failed, 'failed');
});
