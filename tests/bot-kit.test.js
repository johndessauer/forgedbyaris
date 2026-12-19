// FORGE Bot Kit. Versioned installer, check-in, member status, and the
// 3-step connect page. The setup message never carries a key.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { PLAN_IDS } = require('../netlify/functions/_Lib/plans');
const { AuthError } = require('../netlify/functions/_Lib/membership');
const config = require('../netlify/functions/_Lib/mcp-config');
const tokenLib = require('../netlify/functions/_Lib/mcp-tokens');
const storeLib = require('../netlify/functions/_Lib/mcp-store');
const kit = require('../netlify/functions/_Lib/bot-kit');
const { createInstallerHandler, createCheckinHandler, createStatusHandler } = require('../netlify/functions/_Lib/bot-kit-http');
const ui = require('../assets/js/connect-bot');
const profileUi = require('../assets/js/mcp-connections');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function pc(planId, status) {
  return { planId, status: status || 'ACTIVE' };
}

function member(planId, status) {
  return { id: 'mem_1', planConnections: [pc(planId, status)] };
}

async function issue(store, memberId, name) {
  const generated = tokenLib.generateToken();
  const saved = await store.createToken({
    memberId,
    name: name || 'My FORGE Real Estate Bot',
    scopes: config.ALL_SCOPES.slice(),
    monthlySpendCapCents: 5000,
    tokenHash: generated.tokenHash,
    prefix: generated.prefix,
  });
  return { secret: generated.token, saved };
}

function world(extra) {
  const opts = extra || {};
  const store = opts.store || storeLib.createMemoryStore();
  let current = opts.member || member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE');
  const seen = { members: 0 };
  const env = Object.assign({ MCP_ENABLED: 'true' }, opts.env || {});
  const deps = {
    env,
    store,
    now: opts.now || (() => new Date('2026-12-18T20:15:00.000Z')),
    getMember: async () => {
      seen.members += 1;
      if (opts.getMemberError) throw opts.getMemberError;
      return current;
    },
  };
  return {
    env,
    store,
    seen,
    installer: createInstallerHandler(deps),
    checkin: createCheckinHandler(deps),
    setMember(next) { current = next; },
  };
}

function event(method, token, body) {
  return {
    httpMethod: method,
    headers: { authorization: token ? 'Bearer ' + token : '' },
    body: body == null ? '' : (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

async function call(handler, method, token, body) {
  const res = await handler(event(method, token, body));
  let parsed = null;
  if (res.body && res.headers && String(res.headers['Content-Type'] || '').includes('application/json')) {
    parsed = JSON.parse(res.body);
  }
  return { status: res.statusCode, headers: res.headers, body: res.body, json: parsed };
}

function access(partial) {
  return Object.assign({
    memberId: 'mem_1',
    active: true,
    empire: true,
    comps: true,
    planConnections: [],
  }, partial || {});
}

test('installer script and checksum are deterministic and contain no key', () => {
  const first = kit.getInstallerScript();
  const second = kit.getInstallerScript();
  assert.equal(first, second);
  assert.equal(first.endsWith('\n'), true);
  const sha = kit.getInstallerSha256();
  assert.equal(sha, crypto.createHash('sha256').update(first, 'utf8').digest('hex'));
  assert.equal(sha, kit.getInstallerSha256());
  assert.equal(sha.length, 64);
  assert.equal(kit.BOT_KIT_VERSION, '1.4.0');

  const secret = tokenLib.generateToken().token;
  assert.equal(first.includes(secret), false);
  assert.equal(/forge_mcp_[A-Za-z0-9_-]{8,}/.test(first), false);
  assert.match(first, /POST "https:\/\/forgedbyaris\.com\/api\/bot-kit\/checkin"/);
  assert.match(first, /Authorization: Bearer \$FORGE_AGENT_KEY/);
  assert.match(first, /\{"kit_version":"1\.4\.0"\}/);
  assert.match(first, /https:\/\/forgedbyaris\.com\/api\/mcp/);
  assert.match(first, /account and credit status/);
  assert.match(first, /saved leads and saved deals/);
  assert.match(first, /CRM pipeline/);
  assert.match(first, /property search counts/);
  assert.match(first, /owner contact info/);
  assert.match(first, /stage_agent_action/);
  assert.match(first, /list_agent_inbox/);
  assert.match(first, /get_buy_box/);
  assert.match(first, /update_buy_box/);
  assert.match(first, /UpdateSkill forge-start-here/);
  assert.match(first, /UpdateSkill forge-deal-underwriter/);
  assert.match(first, /UpdateSkill forge-loi-drafter/);
  assert.match(first, /UpdateSkill forge-crm-followup/);
  assert.match(first, /UpdateSkill forge-operating-rules/);
  assert.match(first, /Start Here/);
  assert.match(first, /FORGE Bot Kit v1\.4\.0 is installed and verified/);
  assert.match(first, /forge_upload_attachment/);
  assert.match(first, /forge_list_attachments/);
  assert.match(first, /forge_count_properties/);
  assert.match(first, /forge_search_properties/);
  assert.match(first, /forge_create_crm_deal/);
  assert.match(first, /Agent Inbox/);
  assert.match(first, /PropStream/);
  assert.match(first, /FORGE's own tools/);

  const message = kit.getSetupMessage();
  assert.equal(message, kit.getSetupMessage());
  assert.equal(message.includes(secret), false);
  assert.equal(message.includes('forge_mcp_'), false);
  assert.match(message, /secure secret box/);
  assert.match(message, /Authorization: Bearer \$FORGE_AGENT_KEY/);
  assert.match(message, /GET https:\/\/forgedbyaris\.com\/api\/bot-kit\/installer/);
  assert.match(message, /sha256sum/);
  assert.match(message, /Agent Inbox/);
  assert.match(message, /kit_version 1\.4\.0/);
  assert.match(message, /Start Here/);
  assert.match(message, new RegExp(sha));
  assert.equal(message.includes(first), false);

  const preview = kit.getInstallerScript({ MCP_PUBLIC_ORIGIN: 'https://preview.forgedbyaris.com' });
  assert.notEqual(preview, first);
  assert.match(preview, /https:\/\/preview\.forgedbyaris\.com\/api\/bot-kit\/checkin/);
  assert.match(kit.getSetupMessage({ MCP_PUBLIC_ORIGIN: 'https://preview.forgedbyaris.com' }), new RegExp(kit.getInstallerSha256({ MCP_PUBLIC_ORIGIN: 'https://preview.forgedbyaris.com' })));
});

test('installer returns 503, 401, 403, and the exact script', async () => {
  const off = world({ env: { MCP_ENABLED: '' } });
  const issuedOff = await issue(off.store, 'mem_1');
  const disabled = await call(off.installer, 'GET', issuedOff.secret);
  assert.equal(disabled.status, 503);
  assert.equal(off.seen.members, 0);
  assert.match(disabled.json.error, /turned off/);

  const box = world();
  const issued = await issue(box.store, 'mem_1', 'Laptop bot');
  const missing = await call(box.installer, 'GET', '');
  assert.equal(missing.status, 401);
  const garbage = await call(box.installer, 'GET', 'not-a-forge-key');
  assert.equal(garbage.status, 401);
  const unknown = await call(box.installer, 'GET', 'forge_mcp_does_not_exist_token_value');
  assert.equal(unknown.status, 401);
  assert.equal(box.seen.members, 0);

  await box.store.revokeToken('mem_1', issued.saved.id, '2026-12-18T00:00:00.000Z');
  const revoked = await call(box.installer, 'GET', issued.secret);
  assert.equal(revoked.status, 401);
  assert.equal(box.seen.members, 0);

  const fresh = await issue(box.store, 'mem_1', 'Laptop bot');
  box.setMember(member(PLAN_IDS.FOUNDATION, 'ACTIVE'));
  const tier = await call(box.installer, 'GET', fresh.secret);
  assert.equal(tier.status, 403);
  assert.match(tier.json.error, /Empire/);

  box.setMember(member(PLAN_IDS.FOUNDATION_EMPIRE, 'CANCELED'));
  const inactive = await call(box.installer, 'GET', fresh.secret);
  assert.equal(inactive.status, 403);
  assert.match(inactive.json.error, /Active membership required/);

  const broken = world({ getMemberError: new AuthError('Membership verification is not configured', 503) });
  const brokenKey = await issue(broken.store, 'mem_1');
  const unavailable = await call(broken.installer, 'GET', brokenKey.secret);
  assert.equal(unavailable.status, 503);

  box.setMember(member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE'));
  const ok = await call(box.installer, 'GET', fresh.secret);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['Content-Type'], 'text/plain; charset=utf-8');
  assert.equal(ok.body, kit.getInstallerScript(box.env));
  assert.equal(ok.headers['X-Forge-Kit-Sha256'], kit.getInstallerSha256(box.env));
  assert.equal(ok.body.includes(fresh.secret), false);
  const wrongMethod = await call(box.installer, 'POST', fresh.secret, { kit_version: '1.0.0' });
  assert.equal(wrongMethod.status, 405);
});

test('check-in records the kit version and ignores a caller member id', async () => {
  const box = world();
  const mine = await issue(box.store, 'mem_1', 'My FORGE Real Estate Bot');
  const other = await issue(box.store, 'mem_other', 'Someone else');

  const off = world({ env: { MCP_ENABLED: 'false' }, store: box.store });
  assert.equal((await call(off.checkin, 'POST', mine.secret, { kit_version: '1.0.0' })).status, 503);

  assert.equal((await call(box.checkin, 'POST', '', { kit_version: '1.0.0' })).status, 401);
  await box.store.revokeToken('mem_1', mine.saved.id, '2026-12-18T01:00:00.000Z');
  assert.equal((await call(box.checkin, 'POST', mine.secret, { kit_version: '1.0.0' })).status, 401);
  assert.equal((await box.store.findByHash(tokenLib.hashToken(mine.secret))).kitInstalledAt, null);

  const live = await issue(box.store, 'mem_1', 'My FORGE Real Estate Bot');
  const bad = await call(box.checkin, 'POST', live.secret, { kit_version: 'latest', member_id: 'mem_other' });
  assert.equal(bad.status, 400);
  const empty = await call(box.checkin, 'POST', live.secret, 'not-json');
  assert.equal(empty.status, 400);

  box.setMember(member(PLAN_IDS.FOUNDATION, 'ACTIVE'));
  const denied = await call(box.checkin, 'POST', live.secret, { kit_version: '1.0.0' });
  assert.equal(denied.status, 403);
  box.setMember(member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE'));

  const ok = await call(box.checkin, 'POST', live.secret, {
    kit_version: '1.0.0',
    member_id: 'mem_other',
    memberId: 'mem_other',
    token: live.secret,
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, {
    ok: true,
    kit_version: '1.0.0',
    connected_at: '2026-12-18T20:15:00.000Z',
  });
  assert.equal(ok.json.token, undefined);
  const row = await box.store.findByHash(tokenLib.hashToken(live.secret));
  assert.equal(row.kitVersion, '1.0.0');
  assert.equal(row.kitInstalledAt, '2026-12-18T20:15:00.000Z');
  assert.equal(row.lastUsedAt, '2026-12-18T20:15:00.000Z');
  const untouched = await box.store.findByHash(tokenLib.hashToken(other.secret));
  assert.equal(untouched.kitInstalledAt, null);
  assert.equal(JSON.stringify(box.store._debugSnapshot()).includes(live.secret), false);

  const again = await call(box.checkin, 'POST', live.secret, { kit_version: '1.3.0' });
  assert.equal(again.status, 200);
  assert.equal(again.json.kit_version, '1.3.0');
  assert.equal((await box.store.findByHash(tokenLib.hashToken(live.secret))).kitVersion, '1.3.0');
});

test('status reports waiting, then connected, without a key', async () => {
  const store = storeLib.createMemoryStore();
  const env = { MCP_ENABLED: 'true', MCP_ELIGIBLE_TIERS: 'empire' };
  const issued = await issue(store, 'mem_1', 'My FORGE Real Estate Bot');
  await issue(store, 'mem_other', 'Not mine');

  function handlerFor(memberAccess) {
    return createStatusHandler({
      env,
      store,
      enforceMembership: async () => ({ access: memberAccess }),
    });
  }

  const signedOut = createStatusHandler({
    env,
    store,
    enforceMembership: async () => ({ response: { statusCode: 401, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Authentication failed' }) } }),
  });
  const denied = await call(signedOut, 'GET', '');
  assert.equal(denied.status, 401);

  const waiting = await call(handlerFor(access()), 'GET', '');
  assert.equal(waiting.status, 200);
  assert.equal(waiting.json.enabled, true);
  assert.equal(waiting.json.eligible, true);
  assert.equal(waiting.json.latest_version, '1.4.0');
  assert.equal(waiting.json.connected, false);
  assert.equal(waiting.json.installed_version, null);
  assert.equal(waiting.json.last_seen_at, null);
  assert.equal(waiting.json.token_name, 'My FORGE Real Estate Bot');
  assert.equal(waiting.json.installer_sha256, kit.getInstallerSha256(env));
  assert.equal(waiting.json.setup_message, kit.getSetupMessage(env));
  assert.equal(waiting.json.setup_message.includes(issued.secret), false);
  assert.equal(waiting.json.setup_message.includes('forge_mcp_'), false);
  assert.equal(JSON.stringify(waiting.json).includes(issued.secret), false);

  await store.recordKitCheckin(issued.saved.id, '1.0.0', '2026-12-18T20:15:00.000Z');
  const connected = await call(handlerFor(access()), 'GET', '');
  assert.equal(connected.json.connected, true);
  assert.equal(connected.json.installed_version, '1.0.0');
  assert.equal(connected.json.last_seen_at, '2026-12-18T20:15:00.000Z');
  assert.equal(connected.json.token_name, 'My FORGE Real Estate Bot');
  assert.equal(connected.json.latest_version, '1.4.0');

  const older = await issue(store, 'mem_1', 'Older bot');
  await store.recordKitCheckin(older.saved.id, '0.9.0', '2026-12-18T19:00:00.000Z');
  const newest = await call(handlerFor(access()), 'GET', '');
  assert.equal(newest.json.token_name, 'My FORGE Real Estate Bot');
  assert.equal(newest.json.installed_version, '1.0.0');

  await store.revokeToken('mem_1', issued.saved.id, '2026-12-18T21:00:00.000Z');
  const afterRevoke = await call(handlerFor(access()), 'GET', '');
  assert.equal(afterRevoke.json.connected, true);
  assert.equal(afterRevoke.json.token_name, 'Older bot');
  assert.equal(afterRevoke.json.installed_version, '0.9.0');

  const foundation = await call(handlerFor(access({ empire: false, comps: false })), 'GET', '');
  assert.equal(foundation.status, 200);
  assert.equal(foundation.json.eligible, false);
  assert.equal(foundation.json.setup_message.includes('forge_mcp_'), false);

  const paused = createStatusHandler({
    env: { MCP_ENABLED: 'false' },
    store,
    enforceMembership: async () => ({ access: access() }),
  });
  const off = await call(paused, 'GET', '');
  assert.equal(off.status, 200);
  assert.equal(off.json.enabled, false);
  assert.equal(off.json.connected, true);
});

test('migration, routes, and the connect page stay locked to the member', () => {
  const sql = read('sql/migrations/add-bot-kit-status.sql');
  assert.match(sql, /add column if not exists kit_version text/i);
  assert.match(sql, /add column if not exists kit_installed_at timestamptz/i);
  assert.match(sql, /revoke all on table public\.mcp_tokens from anon, authenticated/i);
  assert.match(sql, /grant all on table public\.mcp_tokens to service_role/i);
  assert.equal(/grant .+ to anon/i.test(sql), false);
  assert.equal(/grant .+ to authenticated/i.test(sql), false);

  const toml = read('netlify.toml');
  assert.match(toml, /from = "\/api\/bot-kit\/installer"/);
  assert.match(toml, /from = "\/api\/bot-kit\/checkin"/);
  assert.match(toml, /from = "\/api\/bot-kit\/status"/);
  assert.match(toml, /from = "\/connect-bot"/);
  assert.match(toml, /to = "\/connect-bot\.html"/);

  const edge = read('netlify/edge-functions/member-page.js');
  assert.match(edge, /'\/connect-bot'/);
  assert.match(edge, /'\/connect-bot\.html'/);
  assert.match(read('robots.txt'), /Disallow: \/connect-bot\.html/);
  assert.match(read('robots.txt'), /Disallow: \/connect-bot\n/);

  const page = read('connect-bot.html');
  assert.match(page, /noindex, nofollow/);
  assert.match(page, /data-memberstack-app=/);
  assert.match(page, /pln_founding-member-a1p70rff/);
  assert.match(page, /planNeedsPayment \? 'billing\.html\?payment=failed' : 'signup\.html'/);
  assert.match(page, /ForgeConnectBot\.mount/);
  assert.match(page, /assets\/js\/connect-bot\.js/);
  assert.match(page, /assets\/css\/coming-soon-nav\.css/);
  assert.match(page, /assets\/js\/aris-sidekick\.js/);
  assert.equal(page.includes('forge_mcp_'), false);

  const profile = read('profile.html');
  assert.match(profile, /href="\/connect-bot">Guided 3-Step Bot Setup/);
  const rendered = profileUi.render({ endpoint: 'https://forgedbyaris.com/api/mcp', eligible: true, enabled: true, tokens: [] });
  assert.match(rendered, /href="\/connect-bot">Guided 3-Step Bot Setup/);
});

test('connect page render shows the three steps and hides the key on request', () => {
  assert.equal(ui.POLL_MS, 5000);
  assert.deepEqual(ui.statusLabels({ connected: false, latest_version: '1.0.0' }), {
    status: 'Waiting for your bot',
    installed: 'None yet',
    latest: '1.0.0',
  });
  assert.deepEqual(ui.statusLabels({ connected: true, installed_version: '1.0.0', latest_version: '1.0.0' }), {
    status: 'Connected',
    installed: '1.0.0',
    latest: '1.0.0',
  });

  const secret = 'forge_mcp_shown_once_only';
  const message = 'Request FORGE_AGENT_KEY in a secure secret box.\nAuthorization: Bearer $FORGE_AGENT_KEY';
  const view = ui.render({
    name: '',
    secret,
    tokens: [{ id: 'tok_1', name: 'My <bot>', prefix: 'forge_mcp_abcd', revokedAt: null }],
    eligible: true,
    enabled: true,
    copied: '',
    status: {
      connected: false,
      installed_version: null,
      latest_version: '1.0.0',
      setup_message: message,
      installer_sha256: 'abc123',
    },
  });
  assert.match(view, /Create your key/);
  assert.match(view, /maxlength="60"/);
  assert.match(view, /My FORGE Real Estate Bot/);
  assert.match(view, /Create key/);
  assert.match(view, /Copy key/);
  assert.match(view, /I stored it, hide the key/);
  assert.match(view, /data-connect="revoke"/);
  assert.match(view, /Copy message/);
  assert.match(view, /Show technical details/);
  assert.match(view, /Waiting for your bot/);
  assert.match(view, /None yet/);
  assert.match(view, />1\.0\.0</);
  assert.match(view, /STATUS/);
  assert.match(view, /INSTALLED VERSION/);
  assert.match(view, /LATEST VERSION/);
  assert.match(view, /The message does not include your key/);
  assert.match(view, /Paste the key there, never in the chat/);
  assert.match(view, /My &lt;bot&gt;/);
  assert.equal(view.includes('My <bot>'), false);
  assert.match(view, new RegExp(secret));

  const copied = ui.render({
    copied: 'message',
    status: { connected: true, installed_version: '1.0.0', latest_version: '1.0.0', setup_message: message, installer_sha256: 'abc123' },
  });
  assert.match(copied, /Copied\./);
  assert.match(copied, /data-stat="status">Connected/);
  const hidden = ui.render({
    secret: '',
    status: { connected: false, latest_version: '1.0.0', setup_message: message, installer_sha256: 'abc123' },
  });
  assert.equal(hidden.includes('data-connect="secret"'), false);
  assert.equal(hidden.includes(secret), false);
});
