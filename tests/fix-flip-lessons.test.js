// Fix & Flip in the Video Lesson Library.
// F01–F17 play for Foundation. F18 is Empire-only: locked title and upgrade
// teaser for lower tiers, and the video only when the plan includes Empire.
// The player uses coachingIframe, which sets cc_load_policy=0.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'education.html'), 'utf8');

const IDS = [
  'aHHxOWGaXgw', 'xwYMGu1uXrw', 'XBwsyL-ZnXU', 'q_aST9fwIhE', 'mSJ9YmyjLB0',
  'LIxxaLtwmTk', 'jW2nNhi0nGI', 'XHQwOVSca5E', 'lngNTYPo5lM', '0JBco8_p5M4',
  'f3l7JPw-bmI', 'kLybgb04Lxo', 'GZoke7dhoDY', 'cdlzKe_IC4I', '2e2KcKpFC1I',
  '5dUVOQkMinI', 'aF1MLOZBRD4', 'PdZqtIQ9Cos',
];

const SECTIONS = [
  ['Flip Foundations', [1, 2, 3]],
  ['Numbers, Comps, and the Buy', [4, 5, 6, 7]],
  ['Funding the Flip', [8, 9]],
  ['Running the Rehab', [10, 11, 12, 13]],
  ['Exit, Taxes, and Your Next Deal', [14, 15, 16, 17]],
  ['Multifamily 5+ Units', [18]],
];

function extractBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) throw new Error('Could not extract ' + startMarker);
  return source.slice(start, end);
}

function loadPath() {
  const elements = {};
  const sandbox = {
    console,
    encodeURIComponent,
    URLSearchParams,
    hasEmpireAccess: false,
    elements,
    localStorage: {
      store: {},
      getItem(key) { return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null; },
      setItem(key, value) { this.store[key] = String(value); },
    },
    history: { replaceState() {} },
    window: {
      location: { hash: '' },
      addEventListener() {},
    },
    document: {
      getElementById(id) {
        if (!elements[id]) elements[id] = { id, innerHTML: '', style: {}, scrollIntoView() {} };
        return elements[id];
      },
      addEventListener() {},
      querySelector() { return null; },
    },
  };
  const source = [
    'let membershipVerified = true;',
    'function escapeHtml(str) {',
    '  return String(str == null ? "" : str)',
    '    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");',
    '}',
    'function showEmpireLockModal() {}',
    'function handleUnlockEmpireEducation() {}',
    'function switchEduSection() {}',
    extractBetween(html, 'function coachingEmbedUrl(youtubeId, opts = {}) {', 'function coachingParseHash() {'),
    extractBetween(html, 'const FORGE_FIX_FLIP_LESSONS = ', 'function createLessonPath(cfg)'),
    extractBetween(html, 'function createLessonPath(cfg) {', 'const h2oPath = createLessonPath('),
    extractBetween(html, 'const fixFlipPath = createLessonPath(', 'const leaseOptionPath = createLessonPath('),
    'function setHasEmpireAccess(value) { hasEmpireAccess = value; fixFlipPath.render(); }',
    'globalThis.api = { FORGE_FIX_FLIP_LESSONS, fixFlipPath, setHasEmpireAccess };',
  ].join('\n');
  vm.runInNewContext(source, sandbox, { filename: 'education.html fix and flip' });
  return sandbox;
}

function flatLessons(modules) {
  return modules.flatMap((mod) => mod.lessons.map((lesson) => ({ ...lesson, moduleTitle: mod.title })));
}

test('fix and flip lessons follow the curriculum sections and youtube ids', () => {
  const { api } = loadPath();
  const lessons = flatLessons(api.FORGE_FIX_FLIP_LESSONS);
  assert.equal(lessons.length, 18);
  assert.equal(JSON.stringify(lessons.map((lesson) => lesson.n)), JSON.stringify(IDS.map((_, i) => i + 1)));
  assert.equal(JSON.stringify(lessons.map((lesson) => lesson.youtubeId)), JSON.stringify(IDS));
  assert.equal(JSON.stringify(api.FORGE_FIX_FLIP_LESSONS.map((mod) => mod.title)), JSON.stringify(SECTIONS.map((row) => row[0])));
  SECTIONS.forEach(([title, numbers]) => {
    const mod = api.FORGE_FIX_FLIP_LESSONS.find((row) => row.title === title);
    assert.equal(JSON.stringify(mod.lessons.map((lesson) => lesson.n)), JSON.stringify(numbers));
    mod.lessons.forEach((lesson) => {
      assert.equal(lesson.quizSection, title);
      assert.equal(lesson.duration, undefined);
      assert.ok(lesson.title);
      assert.ok(lesson.description);
    });
  });
  lessons.slice(0, 17).forEach((lesson) => assert.equal(lesson.empire, undefined));
  assert.equal(lessons[17].empire, true);
  assert.equal(lessons[17].lockedTitle, 'Empire lesson');
  assert.match(lessons[17].teaser, /Upgrade to FORGE Empire/);
  assert.equal(html.includes('hash: \'fix-flip-lessons\''), true);
  assert.equal(html.includes('id="view-fix-flip-path"'), true);
  assert.match(extractBetween(html, 'function coachingEmbedUrl(youtubeId, opts = {}) {', 'function coachingIframe'), /cc_load_policy: '0'/);
});

test('foundation sees a locked F18 title and no empire video', () => {
  const sandbox = loadPath();
  sandbox.api.fixFlipPath.render();
  const markup = sandbox.elements['fix-flip-path-container'].innerHTML;
  assert.equal((markup.match(/path-row locked/g) || []).length, 1);
  assert.match(markup, /aria-label="Lesson 18: Empire lesson \(Empire only\)"/);
  assert.match(markup, /Upgrade to FORGE Empire to watch this lesson/);
  assert.equal(markup.includes('PdZqtIQ9Cos'), false);
  assert.equal(markup.includes('class="path-row-title">Multifamily 5+ Units'), false);
  IDS.slice(0, 17).forEach((id) => assert.equal(markup.includes(id), true));

  sandbox.api.fixFlipPath.open(1, true);
  const playing = sandbox.elements['fix-flip-path-container'].innerHTML;
  assert.match(playing, /cc_load_policy=0/);
  assert.match(playing, /youtube-nocookie\.com\/embed\/aHHxOWGaXgw/);
  assert.match(playing, /Go deeper: Flip Foundations/);
  assert.equal(playing.includes('PdZqtIQ9Cos'), false);
});

test('empire can play F18 and open the multifamily quiz section', () => {
  const sandbox = loadPath();
  sandbox.api.setHasEmpireAccess(true);
  sandbox.api.fixFlipPath.open(18, true);
  const markup = sandbox.elements['fix-flip-path-container'].innerHTML;
  assert.equal(markup.includes('path-row locked'), false);
  assert.match(markup, /cc_load_policy=0/);
  assert.match(markup, /youtube-nocookie\.com\/embed\/PdZqtIQ9Cos/);
  assert.match(markup, /Go deeper: Multifamily 5\+ Units/);
});
