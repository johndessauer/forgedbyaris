// Full-site ARIS navigation and the docked sidekick.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const operator = require('../assets/js/aris-operator');
const sidekick = require('../assets/js/aris-sidekick');
const { createHandler } = require('../netlify/functions/_Lib/aris-operator-dispatch');

const ROOT = path.join(__dirname, '..');
const PROMPT = fs.readFileSync(path.join(ROOT, 'netlify/edge-functions/aris-stream.js'), 'utf8');
const COACH = fs.readFileSync(path.join(ROOT, 'aris-coach.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'assets/css/aris-sidekick.css'), 'utf8');
const EDUCATION = fs.readFileSync(path.join(ROOT, 'education.html'), 'utf8');
const PROFILE = fs.readFileSync(path.join(ROOT, 'profile.html'), 'utf8');

function memory() {
  const data = new Map();
  return {
    getItem: function (key) { return data.has(key) ? data.get(key) : null; },
    setItem: function (key, value) { data.set(key, String(value)); },
    removeItem: function (key) { data.delete(key); },
  };
}

function memberGate(event) {
  const headers = event.headers || {};
  const auth = headers.authorization || headers.Authorization || '';
  if (!/^Bearer\s+\S+/.test(auth)) {
    return { response: { statusCode: 401, body: JSON.stringify({ error: 'Please log in again.' }) } };
  }
  return { access: { memberId: 'mem_from_token', active: true } };
}

function call(body) {
  const handler = createHandler({
    enforceMembership: memberGate,
    invoke: async function () { throw new Error('navigation does not call another service'); },
  });
  return handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer tok' },
    body: JSON.stringify(body),
  }).then(function (res) {
    return { status: res.statusCode, body: JSON.parse(res.body) };
  });
}

test('every ARIS member route points at a page that exists', () => {
  const seen = new Set();
  operator.MEMBER_ROUTES.forEach(function (route) {
    assert.equal(typeof route.file, 'string');
    assert.equal(route.file.includes('..'), false);
    assert.match(route.file, /\.html$/);
    const full = path.join(ROOT, route.file);
    assert.equal(fs.existsSync(full), true, route.file);
    const built = operator.buildNavigation(route.key);
    assert.equal(built.error, undefined, route.key);
    assert.equal(built.href.startsWith(route.file), true, route.key);
    assert.equal(built.name, route.name);
    if (route.hash) {
      assert.equal(built.href.endsWith('#' + route.hash), true, route.key);
    }
    (route.aliases || []).forEach(function (alias) {
      const aliasBuilt = operator.buildNavigation(alias);
      assert.equal(aliasBuilt.href, built.href, alias);
      assert.equal(aliasBuilt.name, route.name, alias);
    });
    seen.add(route.file);
  });
  [
    'dashboard.html',
    'property-search.html',
    'deal-analyzer.html',
    'crm.html',
    'deal-network.html',
    'capital-radar.html',
    'lender-directory.html',
    'market-oracle.html',
    'document-vault.html',
    'education.html',
    'level-unlocks.html',
    'real-estate-lab.html',
    'marketing.html',
    'profile.html',
    'connect-bot.html',
  ].forEach(function (file) {
    assert.equal(seen.has(file), true, file);
  });
});

test('education and profile deep links use hashes those pages already handle', () => {
  assert.match(EDUCATION, /#coaching-lessons/);
  assert.match(EDUCATION, /#group-coaching/);
  assert.match(EDUCATION, /#live-coaching/);
  assert.match(PROFILE, /id="entities-section"/);
  assert.equal(operator.buildNavigation('Video Library').href, 'education.html#coaching-lessons');
  assert.equal(operator.buildNavigation('Coaching Replays').href, 'education.html#group-coaching');
  assert.equal(operator.buildNavigation('Live Coaching').href, 'education.html#live-coaching');
  assert.equal(operator.buildNavigation('My Entities').href, 'profile.html#entities-section');
  assert.equal(operator.buildNavigation('My Profile').name, 'My Profile');
  assert.equal(operator.buildNavigation('education', { section: 'videos' }).href, 'education.html#coaching-lessons');
  assert.equal(operator.buildNavigation('profile', { section: 'entities' }).href, 'profile.html#entities-section');
  const poisoned = operator.buildNavigation('education', { hash: 'javascript:alert(1)', section: 'lessons' });
  assert.equal(poisoned.href, 'education.html');
  assert.equal(poisoned.href.includes('javascript'), false);
});

test('navigation stays inside FORGE and Auto-navigate is off until the member turns it on', () => {
  assert.ok(operator.buildNavigation('https://evil.example/phish').error);
  assert.ok(operator.buildNavigation('javascript:alert(1)').error);
  assert.ok(operator.buildNavigation('not-a-forge-page').error);
  const page = operator.buildNavigation('Market Oracle', { location: 'Lafayette, IN' });
  assert.equal(page.href, 'market-oracle.html?location=Lafayette%2C%20IN');
  const storage = memory();
  const action = operator.actionCard({
    kind: 'navigate',
    title: 'Opening Dashboard',
    href: 'dashboard.html?from=aris',
    navigate: true,
    pageName: 'Dashboard',
    label: 'Go to Dashboard',
  });
  const held = sidekick.planNavigation(action, storage);
  assert.equal(held.go, false);
  assert.equal(held.href, 'dashboard.html?from=aris');
  assert.equal(storage.getItem(sidekick.OPEN_KEY), null);
  const card = operator.renderActionCardHtml(action);
  assert.match(card, /href="dashboard\.html\?from=aris"/);
  assert.match(card, /Go to Dashboard/);
  operator.setAutoNavigate(storage, true);
  const plan = sidekick.planNavigation(action, storage);
  assert.equal(plan.go, true);
  assert.equal(plan.label, 'Moving you to Dashboard...');
  assert.equal(storage.getItem(sidekick.OPEN_KEY), '1');
  assert.equal(operator.withFromAris('education.html#group-coaching'), 'education.html?from=aris#group-coaching');
});

test('operator navigation opens the requested page and does not send or charge', async () => {
  const library = await call({ tool: 'navigate_forge', input: { page: 'Video Library' } });
  assert.equal(library.body.ok, true);
  assert.equal(library.body.action.href, 'education.html?from=aris#coaching-lessons');
  assert.equal(library.body.action.navigate, true);
  const entities = await call({ tool: 'navigate_forge', input: { page: 'My Entities' } });
  assert.equal(entities.body.action.href, 'profile.html?from=aris#entities-section');
  assert.match(entities.body.action.label, /My Entities/);
  const marketing = await call({ tool: 'navigate_forge', input: { page: 'Marketing' } });
  assert.equal(marketing.body.action.href, 'marketing.html?from=aris');
  assert.equal(/sent|charged|email/i.test(marketing.body.summary), false);
  const mailed = await call({ tool: 'navigate_forge', input: { page: 'Marketing', send: true } });
  assert.equal(mailed.body.refused, true);
  assert.equal(mailed.body.action, undefined);
  const outside = await call({ tool: 'navigate_forge', input: { page: 'https://evil.example' } });
  assert.equal(outside.body.ok, false);
  assert.match(PROMPT, /Video Library/);
  assert.match(PROMPT, /Coaching Replays/);
  assert.match(PROMPT, /My Entities/);
  assert.match(PROMPT, /Never say you sent a campaign/);
  assert.match(PROMPT, /another member/);
});

test('the sidekick drawer collapses to a launcher and keeps the same chat', () => {
  const closed = sidekick.renderSidekickHtml({ open: false, page: 'dashboard.html' });
  assert.match(closed, /class="aris-sidekick-launcher"/);
  assert.match(closed, /aria-expanded="false"/);
  assert.match(closed, /aria-label="Open ARIS"/);
  assert.match(closed, /hidden/);
  assert.match(closed, /data-aris-autonav/);
  assert.match(closed, /Auto-navigate off/);
  assert.match(closed, /href="aris-coach\.html"/);
  assert.match(closed, /data-aris-thread/);
  assert.match(closed, /data-aris-form/);
  assert.match(closed, /Open Property Search/);
  const open = sidekick.renderSidekickHtml({ open: true, autoNavigate: true, page: 'property-search.html' });
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /Auto-navigate on/);
  assert.match(open, /class="aris-sidekick-drawer"[^>]*aria-label="ARIS">/);
  assert.doesNotMatch(open, /class="aris-sidekick-drawer"[^>]*\shidden/);
  const hostile = sidekick.renderSidekickHtml({ open: true, prompts: ['<script>alert(1)</script>'] });
  assert.equal(hostile.includes('<script>'), false);
  assert.match(hostile, /&lt;script&gt;/);
  assert.match(CSS, /\.aris-sidekick-launcher\s*\{[^}]*width:\s*56px/);
  assert.match(CSS, /\.aris-sidekick-launcher\s*\{[^}]*height:\s*56px/);
  assert.match(CSS, /\[data-open="false"\] \.aris-sidekick-drawer\s*\{[^}]*display:\s*none/);
  assert.equal(/\.aris-sidekick\s*\{[^}]*inset:\s*0/.test(CSS), false);
  assert.equal(CSS.includes('aris-sidekick-backdrop'), false);

  const storage = memory();
  const record = {
    id: '11111111-1111-4111-8111-111111111111',
    messages: [
      { role: 'user', content: 'Take me to Property Search' },
      { role: 'assistant', content: 'Opening Property Search.' },
      {
        role: 'user',
        content: [{
          type: 'tool_result',
          tool_use_id: 'tool-1',
          content: JSON.stringify({
            operator: true,
            action: {
              kind: 'navigate',
              title: 'Opening Property Search',
              href: 'property-search.html?from=aris',
              label: 'Go to Property Search',
              navigate: true,
            },
          }),
        }],
      },
    ],
  };
  assert.equal(sidekick.writeChatSession(storage, record), true);
  const loaded = sidekick.readChatSession(storage);
  assert.equal(loaded.id, record.id);
  assert.equal(loaded.messages.length, 3);
  assert.deepEqual(sidekick.transcriptPieces(loaded.messages).map(function (piece) { return piece.text; }), [
    'Take me to Property Search',
    'Opening Property Search.',
  ]);
  assert.equal(sidekick.actionsFromMessages(loaded.messages)[0].title, 'Opening Property Search');
  const shaped = JSON.parse(storage.getItem(sidekick.SESSION_KEY));
  assert.deepEqual(Object.keys(shaped).sort(), ['id', 'messages']);
  assert.equal(sidekick.sidekickShouldOpen(storage, ''), false);
  sidekick.setSidekickOpen(storage, true);
  assert.equal(sidekick.sidekickShouldOpen(storage, ''), true);
  sidekick.setSidekickOpen(storage, false);
  assert.equal(sidekick.sidekickShouldOpen(storage, '?from=aris'), true);
  assert.equal(sidekick.sidekickShouldOpen(storage, '?from=aristotle'), false);
  assert.equal(sidekick.shouldMount('/aris-coach.html'), false);
  assert.equal(sidekick.shouldMount('/aris-coach'), false);
  assert.equal(sidekick.shouldMount('/dashboard.html'), true);
  assert.equal(sidekick.shouldMount('/property-search.html'), true);
  sidekick.quickPrompts('marketing.html').forEach(function (prompt) {
    assert.equal(/send the|charge|mail it/i.test(prompt), false);
  });
});

test('member pages dock the sidekick and the command center does not', () => {
  sidekick.HOST_PAGES.forEach(function (file) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(html, /\/assets\/css\/aris-sidekick\.css/, file);
    assert.match(html, /\/assets\/js\/aris-operator\.js/, file);
    assert.match(html, /\/assets\/js\/aris-sidekick\.js/, file);
    assert.equal(operator.MEMBER_ROUTES.some(function (route) { return route.file === file; }), true, file);
  });
  assert.equal(COACH.includes('aris-sidekick.js'), false);
  assert.match(COACH, /forge-aris-sidekick-open/);
  assert.equal(fs.readFileSync(path.join(ROOT, 'login.html'), 'utf8').includes('aris-sidekick.js'), false);
  assert.equal(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').includes('aris-sidekick.js'), false);
});
