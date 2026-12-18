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

test('example hints are natural language and a click only fills the input', () => {
  const hints = greetings.operatorHints();
  assert.deepEqual(hints.map((item) => item.text), [
    'Find houses in Lafayette, IN under $300K',
    'Draft an LOI on 1234 Main Street',
    'Analyze 415 Oak Ave as a fix & flip at $185K',
    'Save 415 Oak Ave to my Deal CRM',
    'Prep a direct mail postcard for my saved leads. Stage it for my review. Do not send it and do not charge me.',
  ]);
  const ids = hints.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  hints.forEach((item) => {
    assert.equal(PHONE.test(item.text), false);
    assert.equal(/kingdom\s*320/i.test(item.text), false);
  });
  const marketing = hints.find((item) => item.id === 'marketing');
  assert.match(marketing.text, /review/i);
  assert.match(marketing.text, /Do not send it and do not charge me/);
  assert.doesNotMatch(marketing.text, /I (sent|emailed|charged)/);
  assert.equal(operator.buildNavigation('Marketing').href, 'marketing.html');

  const calls = [];
  const input = {
    value: '',
    focus() { calls.push('focus'); },
    setSelectionRange(start, end) { calls.push(['select', start, end]); },
  };
  assert.equal(greetings.applyHintToInput(input, hints[0].text), true);
  assert.equal(input.value, 'Find houses in Lafayette, IN under $300K');
  assert.deepEqual(calls, ['focus', ['select', input.value.length, input.value.length]]);
  assert.equal(greetings.applyHintToInput(null, hints[0].text), false);
  assert.equal(greetings.applyHintToInput(input, ''), false);

  const fillFn = COACH.slice(COACH.indexOf('function fillOperatorHint'), COACH.indexOf('var placeholderIndex'));
  assert.match(fillFn, /applyHintToInput/);
  assert.doesNotMatch(fillFn, /sendMessage/);
  assert.match(COACH, /fillOperatorHint\(hint\.text\)/);
  assert.match(COACH, /Try asking ARIS:/);
  assert.match(COACH, /data-operator-hint/);
});

test('the input placeholder rotates only while the box is empty and unfocused', () => {
  assert.equal(greetings.PLACEHOLDER_INTERVAL_MS, 5000);
  assert.equal(greetings.defaultPlaceholder(), 'Ask ARIS anything about real estate investing...');
  const examples = greetings.placeholderHints();
  assert.ok(examples.length >= 4);
  assert.match(examples[0], /Ask ARIS anything — e\.g\., Find houses in Lafayette, IN under \$300K/);
  assert.ok(examples.includes('Draft an LOI on 1234 Main Street'));
  assert.ok(examples.includes('Analyze a deal or run FORGE Cast comps'));

  assert.equal(greetings.shouldRotatePlaceholder({ value: '', focused: false, hidden: false }), true);
  assert.equal(greetings.shouldRotatePlaceholder({ value: 'Find houses', focused: false }), false);
  assert.equal(greetings.shouldRotatePlaceholder({ value: '', focused: true }), false);
  assert.equal(greetings.shouldRotatePlaceholder({ value: '', focused: false, hidden: true }), false);

  const first = greetings.rotatePlaceholder({ index: 0, value: '', focused: false });
  assert.equal(first.rotate, true);
  assert.equal(first.index, 0);
  assert.equal(first.placeholder, examples[0]);
  const second = greetings.rotatePlaceholder({ index: first.index, value: '', focused: false, advance: true });
  assert.equal(second.index, 1);
  assert.equal(second.placeholder, examples[1]);
  const paused = greetings.rotatePlaceholder({ index: 2, value: '415 Oak', focused: false, advance: true });
  assert.equal(paused.rotate, false);
  assert.equal(paused.index, 2);
  assert.equal(paused.placeholder, greetings.defaultPlaceholder());
  const focused = greetings.rotatePlaceholder({ index: 3, value: '', focused: true, advance: true });
  assert.equal(focused.rotate, false);
  assert.equal(focused.index, 3);
  assert.equal(focused.placeholder, greetings.defaultPlaceholder());

  const seen = [];
  let index = 0;
  for (let n = 0; n < examples.length; n++) {
    const step = greetings.rotatePlaceholder({ index, value: '', focused: false, advance: n > 0 });
    seen.push(step.placeholder);
    index = step.index;
  }
  assert.deepEqual(seen, examples);
  const wrapped = greetings.rotatePlaceholder({ index, value: '', focused: false, advance: true });
  assert.equal(wrapped.placeholder, examples[0]);

  const stopFn = COACH.slice(COACH.indexOf('function stopPlaceholderRotation'), COACH.indexOf('function syncPlaceholderRotation'));
  const syncFn = COACH.slice(COACH.indexOf('function syncPlaceholderRotation'), COACH.indexOf('function initPlaceholderRotation'));
  assert.match(stopFn, /clearInterval/);
  assert.match(syncFn, /stopPlaceholderRotation\(\)/);
  assert.match(syncFn, /setInterval/);
  assert.match(syncFn, /PLACEHOLDER_INTERVAL_MS/);
  assert.match(syncFn, /rotatePlaceholder/);
  assert.match(COACH, /pagehide', stopPlaceholderRotation/);
  assert.match(COACH, /aria-label="Ask ARIS anything about real estate investing"/);
});

test('the coach paints the welcome in place and keeps Auto-navigate', () => {
  assert.match(COACH, /id="aris-autonav"/);
  assert.match(COACH, /Auto-navigate off/);
  assert.match(COACH, /paintOperatorWelcome\(coachGreetingMember\)/);
  assert.match(COACH, /data-operator-welcome/);
  assert.match(COACH, /if \(bubble && bubble\.textContent !== text\) bubble\.textContent = text/);
  const welcomeFn = COACH.slice(COACH.indexOf('function paintOperatorWelcome'), COACH.indexOf('function messageForHistory'));
  assert.doesNotMatch(welcomeFn, /conversationHistory\.push/);
  assert.match(welcomeFn, /opening\.persist \|\| opening\.includeInModelHistory/);
  const intro = COACH.slice(COACH.indexOf('function showIntro'), COACH.indexOf('function mountOperatorStarters'));
  assert.match(intro, /coachFreshChat = true/);
  assert.match(intro, /paintOperatorWelcome/);
  assert.match(intro, /scrollTop = 0/);
  assert.match(COACH, /hideOperatorStarters\(\)/);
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
