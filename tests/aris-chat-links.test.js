// ARIS chat link rendering. Willie Holmes (Dec 8, 2026) could not click the
// Property Search links ARIS gave him for ZIP 44301: ARIS wrote them as
// markdown links, [Open in Property Search](/property-search.html?...), inside
// a markdown table, and the chat renderer only linked bare paths and
// [text](https://...) links.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const coach = fs.readFileSync(path.join(__dirname, '../aris-coach.html'), 'utf8');

function loadFormatter() {
  const start = coach.indexOf('  // ── RENDER HELPERS ──');
  const end = coach.indexOf('  function getTime() {');
  assert.ok(start > -1 && end > start, 'render helpers found in aris-coach.html');
  const sandbox = {};
  new Function('exports', coach.slice(start, end) + '\nexports.formatMarkdown = formatMarkdown;')(sandbox);
  return sandbox.formatMarkdown;
}

const formatMarkdown = loadFormatter();
const PREFORE = '/property-search.html?location=44301&plays=prefore';
const ABSENTEE = '/property-search.html?location=44301&plays=absentee';
const TAX = '/property-search.html?location=44301&plays=taxdelinquent';

// Willie's actual ARIS reply, Dec 9, 2026 04:50 UTC (stored conversation).
const WILLIE_REPLY = [
  "Here's what's sitting in 44301 right now:",
  '',
  '---',
  '',
  '**YOUR LEAD COUNTS IN ZIP 44301**',
  '',
  '| Lead Type | Count | Link |',
  '|---|---|---|',
  `| 🔴 Pre-Foreclosures | **15** | [Open in Property Search](${PREFORE}) |`,
  `| 🟡 Absentee Owners | **3,615** | [Open in Property Search](${ABSENTEE}) |`,
  `| 🟠 Tax Delinquent | **724** | [Open in Property Search](${TAX}) |`,
  '',
  'Click any link above to open Property Search with those filters already loaded.',
].join('\n');

function hrefs(html) {
  return Array.from(html.matchAll(/<a href="([^"]+)"/g)).map((m) => m[1].replace(/&amp;/g, '&'));
}

test("Willie's markdown-table Property Search links render as clickable anchors", () => {
  const html = formatMarkdown(WILLIE_REPLY);
  assert.deepEqual(hrefs(html), [PREFORE, ABSENTEE, TAX]);
  assert.equal((html.match(/>Open in Property Search<\/a>/g) || []).length, 3);
  assert.ok(!html.includes(']('), 'no leftover markdown link syntax');
});

test('markdown links with a relative path or a forgedbyaris.com URL become links', () => {
  assert.deepEqual(hrefs(formatMarkdown(`[Open](${PREFORE})`)), [PREFORE]);
  assert.deepEqual(hrefs(formatMarkdown(`[Open](https://forgedbyaris.com${PREFORE})`)), ['https://forgedbyaris.com' + PREFORE]);
  assert.ok(!formatMarkdown(`[Open](https://forgedbyaris.com${PREFORE})`).includes('target="_blank"'), 'FORGE links stay in the same tab');
});

test('bare paths and bare full URLs still become links, without trailing punctuation', () => {
  assert.deepEqual(hrefs(formatMarkdown(`Here you go:\n\n${PREFORE}`)), [PREFORE]);
  assert.deepEqual(hrefs(formatMarkdown(`Open ${PREFORE}.`)), [PREFORE]);
  assert.deepEqual(hrefs(formatMarkdown(`Here: https://forgedbyaris.com${PREFORE}`)), ['https://forgedbyaris.com' + PREFORE]);
  assert.ok(formatMarkdown(PREFORE).includes('>Open these filters in Property Search</a>'));
});

test('a combined-filter link keeps every lead type', () => {
  const combined = '/property-search.html?location=44301&plays=prefore%2Ctaxdelinquent%2Cabsentee';
  assert.deepEqual(hrefs(formatMarkdown(`[All three](${combined})`)), [combined]);
  const catalog = require('../assets/js/lead-filters');
  assert.deepEqual(catalog.parsePropertySearchLink(combined.split('?')[1]).plays, ['prefore', 'taxdelinquent', 'absentee']);
  assert.equal(catalog.parsePropertySearchLink(combined.split('?')[1]).location, '44301');
});

test('outside links still open in a new tab; unsafe schemes never become links', () => {
  const hud = formatMarkdown('See [HUD](https://www.hud.gov/program).');
  assert.ok(hud.includes('<a href="https://www.hud.gov/program" target="_blank" rel="noopener noreferrer">HUD</a>'));
  const evil = formatMarkdown('[x](javascript:alert(1)) [y](//evil.com/a) <img src=x onerror=alert(1)>');
  assert.equal(hrefs(evil).length, 0);
  assert.ok(!evil.includes('<img'));
});

test('bold and italic around a link do not break the anchor', () => {
  const html = formatMarkdown(`**[Open](${PREFORE})**`);
  assert.deepEqual(hrefs(html), [PREFORE]);
  assert.ok(html.includes('<strong><a '));
});

test('every search_leads link from a multi-search turn is kept', () => {
  assert.ok(coach.includes('let pendingLeadLinks = [];'));
  assert.ok(coach.includes('pendingLeadLinks.push(data.link)'));
  assert.ok(coach.includes("const missingLeadLinks = pendingLeadLinks.filter((link) => reply.indexOf(link) === -1);"));
  assert.ok(!/pendingLeadLink\b(?!s)/.test(coach), 'old single-link variable removed');
});
