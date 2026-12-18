// Fresh ARIS chat: named welcome, nameless fallback, Operator Mode starters,
// and the dashboard What's New announcement.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const greetings = require('../assets/js/aris-greetings');
const operator = require('../assets/js/aris-operator');
const whatsNew = require('../assets/js/whats-new');

const ROOT = path.join(__dirname, '..');
const COACH = fs.readFileSync(path.join(ROOT, 'aris-coach.html'), 'utf8');
const DASHBOARD = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
const FEED = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/whats-new.json'), 'utf8'));

const PHONE = /\b\d{3}[-.)]\s*\d{3}[-.)]\s*\d{4}\b/;
const ASK = "Would you like me to search for properties, analyze deals, save leads to your Deal CRM, or draft an LOI on your behalf?";

function john() {
  return {
    id: 'mem_john',
    customFields: { 'first-name': 'John', 'last-name': 'Smith', 'full-name': 'John Smith' },
    auth: { email: 'john@example.com' },
  };
}

test('a fresh chat greets the member by first name and falls back when the name is blank', () => {
  const named = greetings.operatorWelcome({ member: john() });
  assert.equal(
    named.text,
    'Hello, John, welcome back! I\'m your mentor, employee, and trusted strategist. ' + ASK
  );
  assert.equal(named.firstName, 'John');
  assert.equal(named.persist, false);
  assert.equal(named.includeInModelHistory, false);
  assert.equal(Object.prototype.hasOwnProperty.call(named, 'role'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(named, 'content'), false);

  const shouted = greetings.operatorWelcome({
    member: { customFields: [{ key: 'first-name', value: 'JOHN' }], auth: { email: 'john@example.com' } },
  });
  assert.equal(shouted.firstName, 'John');
  assert.match(shouted.text, /^Hello, John, welcome back!/);

  const waiting = greetings.operatorWelcome({});
  const emailOnly = greetings.operatorWelcome({
    member: { id: 'mem_ada', auth: { email: 'ada@example.com' } },
  });
  const blank = greetings.operatorWelcome({
    member: { customFields: { 'first-name': '   ', 'full-name': 'ada@example.com' } },
  });
  for (const result of [waiting, emailOnly, blank]) {
    assert.equal(result.firstName, '');
    assert.equal(
      result.text,
      'Welcome back! I\'m your mentor, employee, and trusted strategist. ' + ASK
    );
    assert.equal(result.persist, false);
    assert.equal(result.includeInModelHistory, false);
    assert.doesNotMatch(result.text, /ada|@|Hello,/);
  }

  const resolved = greetings.operatorWelcome({ member: john() });
  assert.notEqual(waiting.text, resolved.text);
  assert.match(resolved.text, /^Hello, John, welcome back!/);
  assert.match(resolved.text, /mentor, employee, and trusted strategist/);
});

test('operator starters are one-tap prompts and marketing stays a review step', () => {
  const starters = greetings.operatorStarters();
  assert.deepEqual(starters.map((item) => item.label), [
    'Search Properties',
    'Analyze a Deal',
    'Save to Deal CRM',
    'Draft an LOI',
    'Prep Marketing',
  ]);
  const ids = starters.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  starters.forEach((item) => {
    assert.match(item.id, /^[a-z]+$/);
    assert.ok(item.prompt.length > 40);
    assert.equal(PHONE.test(item.prompt), false);
    assert.equal(/kingdom\s*320/i.test(item.prompt), false);
  });
  assert.match(starters[0].prompt, /Property Search/);
  assert.match(starters[1].prompt, /Deal Analyzer/);
  assert.match(starters[1].prompt, /not an appraisal/);
  assert.match(starters[2].prompt, /Deal CRM/);
  assert.match(starters[3].prompt, /Do not email, text, or send it/);
  const marketing = starters.find((item) => item.id === 'marketing');
  assert.match(marketing.prompt, /review/i);
  assert.match(marketing.prompt, /Do not send mail, email, or texts, and do not charge me/);
  assert.doesNotMatch(marketing.prompt, /I (sent|emailed|charged)/);
  assert.equal(operator.buildNavigation('Marketing').href, 'marketing.html');
  assert.equal(operator.buildNavigation('Marketing').name, 'Marketing');
});

test('the coach paints the welcome in place and keeps Auto-navigate', () => {
  assert.match(COACH, /id="aris-autonav"/);
  assert.match(COACH, /Auto-navigate off/);
  assert.match(COACH, /paintOperatorWelcome\(coachGreetingMember\)/);
  assert.match(COACH, /data-operator-starter/);
  assert.match(COACH, /data-operator-welcome/);
  assert.match(COACH, /Operator Mode quick starts/);
  assert.match(COACH, /if \(bubble && bubble\.textContent !== text\) bubble\.textContent = text/);
  const welcomeFn = COACH.slice(COACH.indexOf('function paintOperatorWelcome'), COACH.indexOf('function messageForHistory'));
  assert.doesNotMatch(welcomeFn, /conversationHistory\.push/);
  assert.match(welcomeFn, /opening\.persist \|\| opening\.includeInModelHistory/);
  const intro = COACH.slice(COACH.indexOf('function showIntro'), COACH.indexOf('function mountOperatorStarters'));
  assert.match(intro, /coachFreshChat = true/);
  assert.match(intro, /paintOperatorWelcome/);
  assert.match(intro, /scrollTop = 0/);
  assert.match(COACH, /hideOperatorStarters\(\)/);
  assert.match(COACH, /runOperatorStarter\(starter\.prompt\)/);
  assert.equal(/kingdom\s*320/i.test(COACH), false);
  assert.equal(PHONE.test(greetings.operatorWelcome({ member: john() }).text), false);
});

test('dashboard What\'s New announces Operator Mode with an Open ARIS button', () => {
  const item = FEED.find((row) => row.id === 'aris-operator-mode');
  assert.ok(item);
  assert.equal(whatsNew.newestId(FEED), 'aris-operator-mode');
  assert.equal(item.date, '2026-12-18');
  assert.equal(item.link, 'aris-coach.html');
  assert.equal(item.cta, 'Open ARIS');
  assert.match(item.description, /mentor, employee, and trusted strategist/);
  assert.match(item.description, /Deal CRM/);
  assert.match(item.description, /LOI/);
  assert.equal(/kingdom\s*320/i.test(JSON.stringify(item)), false);
  assert.equal(PHONE.test(JSON.stringify(item)), false);

  const html = whatsNew.markup(FEED, { empire: true });
  const card = html.slice(html.indexOf('data-whats-new-id="aris-operator-mode"'), html.indexOf('data-whats-new-id="aris-operator-mode"') + 800);
  assert.match(card, /ARIS Operator Mode/);
  assert.match(card, /class="whats-new-link whats-new-cta"/);
  assert.match(card, /href="aris-coach\.html"/);
  assert.match(card, />Open ARIS</);
  assert.match(DASHBOARD, /id="whats-new-section"/);
  assert.match(DASHBOARD, /whats-new-cta/);
  assert.match(DASHBOARD, /ForgeWhatsNew\.mount/);
});
