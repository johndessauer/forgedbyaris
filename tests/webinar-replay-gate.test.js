const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const reg = require('../netlify/functions/_Lib/webinar-register');

const ENV = { GHL_API_KEY: 'k', GHL_LOCATION_ID: 'loc' };
const root = path.join(__dirname, '..');

function fakeRequest(capture, { upsertStatus = 200, tagStatus = 200 } = {}) {
  capture.calls = [];
  return (opts, cb) => {
    const req = new EventEmitter();
    let sent = null;
    req.write = (b) => { sent = JSON.parse(b); };
    req.end = () => {
      capture.calls.push({ method: opts.method, path: opts.path, body: sent });
      const res = new EventEmitter();
      const isTag = /\/tags$/.test(opts.path);
      res.statusCode = isTag ? tagStatus : upsertStatus;
      cb(res);
      res.emit('data', JSON.stringify(opts.path === '/contacts/upsert' ? { contact: { id: 'c1' } } : {}));
      res.emit('end');
    };
    return req;
  };
}
const post = (body, cap, opts = {}) => reg.registerHandler(
  { httpMethod: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) },
  { env: ENV, request: fakeRequest(cap, opts) }
);
const viewer = { mode: 'replay', firstName: 'Ann', lastName: 'Viewer', email: 'Ann@Example.com', phone: '(555) 555-1234', src: 'nancy', utm_source: 'nancy', utm_medium: 'referral', utm_campaign: 'foundry-replay' };

test('replay mode upserts the contact and adds only replay/attribution tags', async () => {
  const cap = {};
  const res = await post(viewer, cap);
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.ok, true);
  assert.equal(j.mode, 'replay');
  assert.equal(j.redirect, undefined);
  assert.deepEqual(cap.calls.map((c) => c.method + ' ' + c.path), ['POST /contacts/upsert', 'POST /contacts/c1/tags']);
  assert.equal(cap.calls[0].body.tags, undefined);
  assert.equal(cap.calls[0].body.source, 'forge-replay:nancy');
  assert.equal(cap.calls[0].body.email, 'ann@example.com');
  assert.equal(cap.calls[0].body.phone, '+15555551234');
  assert.deepEqual(cap.calls[1].body.tags, ['foundry-replay-viewer', 'src-nancy', 'utm-source-nancy', 'utm-medium-referral', 'utm-campaign-foundry-replay']);
  const all = cap.calls[1].body.tags.join(' ');
  assert.doesNotMatch(all, /forge-webinar-reg|webinar-\d|plan2027/);
});

test('replay mode with the SMS box checked adds sms-consent and the proof note naming the replay page', async () => {
  const cap = {};
  const res = await post({ ...viewer, smsConsent: true }, cap);
  assert.equal(res.statusCode, 200);
  assert.ok(cap.calls[1].body.tags.includes('sms-consent'));
  assert.equal(cap.calls[2].path, '/contacts/c1/notes');
  assert.match(cap.calls[2].body.body, /page https:\/\/forgedbyaris\.com\/webinar-replay/);
});

test('replay mode defaults a missing src to direct', async () => {
  const cap = {};
  const { src, ...noSrc } = viewer;
  await post(noSrc, cap);
  assert.ok(cap.calls[1].body.tags.includes('src-direct'));
});

test('replay mode validation errors return 400 and never call GHL', async () => {
  for (const body of [{ mode: 'replay' }, { ...viewer, email: 'nope' }, { ...viewer, phone: '123' }, { ...viewer, firstName: '' }]) {
    const cap = {};
    const res = await post(body, cap);
    assert.equal(res.statusCode, 400);
    assert.equal(cap.calls.length, 0);
  }
});

test('replay mode honeypot returns ok without calling GHL', async () => {
  const cap = {};
  const res = await post({ ...viewer, website: 'spam' }, cap);
  assert.equal(res.statusCode, 200);
  assert.equal(cap.calls.length, 0);
});

test('replay mode returns 502 when GHL fails so the gate stays closed', async () => {
  const cap = {};
  const res = await post(viewer, cap, { upsertStatus: 500 });
  assert.equal(res.statusCode, 502);
});

test('a normal registration (no mode) still gets the webinar registration tags', async () => {
  const cap = {};
  const { mode, ...plain } = viewer;
  const res = await post(plain, cap);
  assert.equal(res.statusCode, 200);
  const tagCall = cap.calls.find((c) => /\/tags$/.test(c.path));
  assert.ok(tagCall.body.tags.includes('forge-webinar-reg'));
});

test('replay page is gated, embeds the Dec 15 Foundry replay without captions, and is noindex', () => {
  const html = fs.readFileSync(path.join(root, 'webinar-replay.html'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /data-youtube-id="g8-dI2K3sl8"/);
  assert.equal(html.includes('CgX_lCjI8-I'), false);
  assert.match(html, /cc_load_policy=0/);
  assert.match(html, /<div class="replay-wrap" id="replay" hidden>/);
  assert.match(html, /mode: 'replay'/);
  assert.match(html, /forge_foundry_replay_unlocked/);
  assert.match(html, /id="sms-consent"/);
  assert.match(html, /fetch\('\/api\/webinar-register'/);
  assert.doesNotMatch(html, /\d{3}[-. ]\d{3}[-. ]\d{4}/);
});

test('netlify.toml sends /nancy-replay to the gated replay with Nancy referral params', () => {
  const toml = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
  for (const from of ['/nancy-replay', '/nancy-replay/']) {
    const re = new RegExp('from = "' + from + '"\\s+to = "/webinar-replay\\?src=nancy&utm_source=nancy&utm_medium=referral&utm_campaign=foundry-replay"\\s+status = 302\\s+force = true');
    assert.match(toml, re);
  }
});
