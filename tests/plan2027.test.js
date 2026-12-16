// The Foundry: 2027 Real Estate Investor Planning Edition, registered at /plan2027.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const reg = require('../netlify/functions/_Lib/webinar-register');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const ENV = { GHL_API_KEY: 'k', GHL_LOCATION_ID: '3dQD2B6ZsBjZVIrWF8WR', WEBINAR_JOIN_URL: 'https://meet.google.com/ptf-kebj-kjr' };
const good = { firstName: 'Joe', lastName: 'Investor', email: 'Joe@Example.com', phone: '(555) 555-1234', smsConsent: true, src: 'email-announce', event: 'plan2027' };
const BEFORE = new Date('2026-12-23T15:00:00Z');
const MID = new Date('2026-12-16T15:00:00Z');
const AFTER = new Date('2026-12-30T15:00:00Z');

function fakeRequest(cap, { lookupBody = { contact: null } } = {}) {
  cap.calls = [];
  return (opts, cb) => {
    const req = new EventEmitter();
    let sent = null;
    req.write = (b) => { sent = JSON.parse(b); };
    req.end = () => {
      cap.calls.push({ method: opts.method, path: opts.path, body: sent });
      const res = new EventEmitter();
      res.statusCode = 200;
      cb(res);
      const isGet = opts.method === 'GET';
      const isUpsert = opts.path === '/contacts/upsert';
      res.emit('data', JSON.stringify(isGet ? lookupBody : (isUpsert ? { contact: { id: 'new-contact' } } : {})));
      res.emit('end');
    };
    return req;
  };
}

test('plan2027 registration is pinned to Dec 29 and adds plan2027-reg', () => {
  const v = reg.validate(good, { WEBINAR_NEXT_DATE: '2026-12-22' }, BEFORE);
  assert.equal(v.ok, true);
  assert.deepEqual(v.contact.tags, ['forge-webinar-reg', 'webinar-2026-12-29', 'plan2027-reg', 'src-email-announce', 'sms-consent']);
});

test('without event=plan2027 the regular rolling date is used', () => {
  const v = reg.validate({ ...good, event: undefined }, {}, MID);
  assert.equal(v.contact.tags.includes('plan2027-reg'), false);
  assert.equal(v.contact.tags.includes('webinar-2026-12-29'), false);
});

test('after the Dec 29 session ends the plan2027 event no longer pins the date', () => {
  assert.equal(reg.planEvent(good, AFTER), false);
  const v = reg.validate(good, {}, AFTER);
  assert.equal(v.contact.tags.includes('plan2027-reg'), false);
});

test('non-member registers, is tagged, and lands on the plan2027 holding page', async () => {
  const cap = {};
  const res = await reg.registerHandler({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': '198.51.100.9' }, body: JSON.stringify(good) }, { env: ENV, request: fakeRequest(cap), now: BEFORE });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.redirect, '/webinar/plan2027-registered?date=2026-12-29');
  assert.equal(j.session, 'Tuesday, December 29, 2026 at 7:00 PM CT');
  const tagCall = cap.calls.find((c) => /\/tags$/.test(c.path));
  assert.ok(tagCall.body.tags.includes('webinar-2026-12-29'));
  const note = cap.calls.find((c) => /\/notes$/.test(c.path));
  assert.match(note.body.body, /page https:\/\/forgedbyaris\.com\/plan2027 /);
  assert.match(note.body.body, /version sms-v2-2026-12/);
});

test('a FORGE member is registered, not skipped, and keeps existing tags', async () => {
  const cap = {};
  const req = fakeRequest(cap, { lookupBody: { contact: { id: 'c1', tags: ['member', 'paying-member'] } } });
  const res = await reg.registerHandler({ httpMethod: 'POST', headers: {}, body: JSON.stringify(good) }, { env: ENV, request: req, now: BEFORE });
  const j = JSON.parse(res.body);
  assert.equal(j.member, true);
  assert.equal(j.ghl, true);
  assert.equal(j.redirect, '/webinar/plan2027-registered?date=2026-12-29');
  const posts = cap.calls.filter((c) => c.method === 'POST');
  assert.equal(posts[0].path, '/contacts/c1/tags');
  assert.deepEqual(posts[0].body.tags, ['webinar-2026-12-29', 'plan2027-member', 'src-email-announce', 'sms-consent']);
  assert.equal(posts[0].body.tags.includes('forge-webinar-reg'), false);
  assert.equal(cap.calls.some((c) => c.path === '/contacts/upsert'), false);
});

test('a member on the regular page is still skipped (unchanged)', async () => {
  const cap = {};
  const req = fakeRequest(cap, { lookupBody: { contact: { id: 'c1', tags: ['member'] } } });
  await reg.registerHandler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ ...good, event: undefined, smsConsent: false }) }, { env: ENV, request: req, now: BEFORE });
  assert.equal(cap.calls.filter((c) => c.method === 'POST').length, 0);
});

test('plan2027.html is an unlisted clone of the register page with the approved copy', () => {
  const html = read('plan2027.html');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /Plan Your 2027, Live on ARIS/);
  assert.match(html, /The Foundry: 2027 Real Estate Investor Planning Edition/);
  assert.match(html, /Tuesday, December 29, 2026/);
  assert.match(html, /The Foundry: 2027 Real Estate Investor Planning Edition/);
  assert.doesNotMatch(html, /10:00 PM CT/);
  assert.match(html, /7:00 PM to 9:00 PM CT/);
  assert.match(html, /FORGE members are welcome/);
  assert.match(html, /replay and a 1-on-1 strategy planning session/);
  assert.match(html, /event: 'plan2027'/);
  assert.match(html, /ForgeRef\.getRep/);
  const box = html.slice(html.indexOf('id="sms-consent"'), html.indexOf('id="sms-consent"') + 80);
  assert.equal(/checked/.test(box), false);
  assert.ok(html.includes(reg.SMS_CONSENT_TEXT.replace('Privacy Policy and Terms.', '').replace(/&/g, '&amp;')));
  assert.match(html, /<a href="\/privacy-policy\.html" target="_blank" rel="noopener noreferrer">Privacy Policy<\/a>/);
  assert.match(html, /<a href="\/terms\.html" target="_blank" rel="noopener noreferrer">Terms<\/a>/);
});

test('plan2027 pages carry no vendor names, income claims, other video platforms, or phone numbers', () => {
  for (const f of ['plan2027.html', 'webinar/plan2027-registered.html']) {
    const html = read(f);
    assert.doesNotMatch(html, /propertyradar|rentcast/i, f);
    assert.doesNotMatch(html, /z[o]om|teams\.microsoft|webex/i, f);
    assert.doesNotMatch(html, /\$\s?\d|per month|passive income|guarantee|\bearn|make money/i, f);
    assert.doesNotMatch(html, /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/, f);
  }
  assert.match(read('webinar/plan2027-registered.html'), /href="\/book\?src=plan2027"/);
});

test('netlify.toml serves /plan2027 and keeps it unlisted', () => {
  const toml = read('netlify.toml');
  for (const from of ['/plan2027', '/plan2027/']) {
    assert.match(toml, new RegExp('from = "' + from + '"\\s+to = "/plan2027\\.html"\\s+status = 200\\s+force = true'));
    assert.match(toml, new RegExp('for = "' + from + '"\\s+\\[headers\\.values\\]\\s+X-Robots-Tag = "noindex, nofollow"'));
  }
});
