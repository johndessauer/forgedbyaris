const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const reg = require('../netlify/functions/_Lib/webinar-register');

const ENV = { GHL_API_KEY: 'k', GHL_LOCATION_ID: '3dQD2B6ZsBjZVIrWF8WR', WEBINAR_JOIN_URL: 'https://meet.google.com/abc-defg-hij' };
const good = { firstName: 'Joe', lastName: 'Investor', email: 'Joe@Example.com', phone: '(555) 555-1234', smsConsent: true, src: '023k', ref: 'eddie' };
// Before the Nov 17 session ends, so the schedule default is still that date.
const EARLY = new Date('2026-11-06T16:00:00Z');
// After Nov 17 and the retired Nov 30 Monday, before the Dec 8 session ends.
const DEC8_WINDOW = new Date('2026-12-02T18:00:00Z');

// Fake https.request. Duplicate lookup (GET) returns lookupBody.
// Upsert (POST /contacts/upsert) returns upsertStatus and a contact id.
// Tag adds (POST /contacts/{id}/tags) use tagStatus, or upsertStatus when
// tagStatus is omitted so join-link failures still follow upsertStatus.
function fakeRequest(capture, { lookupBody = { contact: null }, lookupStatus = 200, upsertStatus = 200, upsertBody = { contact: { id: 'upsert-contact' } }, tagStatus = null, noteStatus = null } = {}) {
  capture.calls = [];
  return (opts, cb) => {
    const req = new EventEmitter();
    let sent = null;
    req.write = (b) => { sent = JSON.parse(b); };
    req.end = () => {
      capture.calls.push({ method: opts.method, path: opts.path, body: sent });
      const isGet = opts.method === 'GET';
      const isTag = opts.method === 'POST' && /\/tags$/.test(opts.path);
      const isNote = opts.method === 'POST' && /\/notes$/.test(opts.path);
      const isUpsert = opts.method === 'POST' && opts.path === '/contacts/upsert';
      if (opts.method === 'POST') { capture.opts = opts; capture.body = sent; }
      if (isUpsert) capture.upsert = sent;
      if (isTag) capture.tag = sent;
      if (isNote) capture.note = sent;
      const res = new EventEmitter();
      if (isGet) res.statusCode = lookupStatus;
      else if (isNote) res.statusCode = noteStatus == null ? 200 : noteStatus;
      else if (isTag) res.statusCode = tagStatus == null ? upsertStatus : tagStatus;
      else res.statusCode = upsertStatus;
      cb(res);
      const payload = isGet ? lookupBody : (isUpsert ? upsertBody : {});
      res.emit('data', JSON.stringify(payload));
      res.emit('end');
    };
    return req;
  };
}

test('validate builds tags with dated webinar tag', () => {
  const v = reg.validate(good, {}, EARLY);
  assert.equal(v.ok, true);
  assert.equal(v.contact.phone, '+15555551234');
  assert.equal(v.contact.email, 'joe@example.com');
  assert.deepEqual(v.contact.tags, ['forge-webinar-reg', 'webinar-2026-11-17', 'src-023k', 'ref-eddie', 'sms-consent']);
});

test('WEBINAR_NEXT_DATE overrides the dated tag', () => {
  const v = reg.validate(good, { WEBINAR_NEXT_DATE: '2026-11-24' });
  assert.ok(v.contact.tags.includes('webinar-2026-11-24'));
});

test('validate adds a rep tag from ?rep= without touching the ref tag', () => {
  const v = reg.validate({ ...good, rep: 'Chris' }, {});
  assert.equal(v.ok, true);
  assert.equal(v.contact.rep, 'chris');
  assert.ok(v.contact.tags.includes('rep-chris'));
  assert.ok(v.contact.tags.includes('ref-eddie'));
});

test('registration adds rep-<slug> on the tag endpoint and leaves the upsert untagged', async () => {
  const cap = {};
  const res = await reg.registerHandler({ httpMethod: 'POST', body: JSON.stringify({ ...good, rep: 'chad' }) }, { env: ENV, request: fakeRequest(cap) });
  assert.equal(JSON.parse(res.body).ghl, true);
  assert.equal(cap.upsert.tags, undefined);
  assert.ok(cap.tag.tags.includes('rep-chad'));
  assert.ok(cap.tag.tags.includes('ref-eddie'));
});

test('a failed tag add still returns the holding page and does not report success', async () => {
  const cap = {};
  const res = await reg.registerHandler({ httpMethod: 'POST', body: JSON.stringify(good) }, { env: ENV, request: fakeRequest(cap, { tagStatus: 500 }), now: EARLY });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.ghl, false);
  assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
  assert.equal(cap.calls.filter((c) => c.path.endsWith('/tags')).length, 1);
});

test('no sms-consent tag without consent', () => {
  const v = reg.validate({ ...good, smsConsent: false }, {});
  assert.ok(!v.contact.tags.includes('sms-consent'));
});

test('rejects FWN sources, missing src, bad phone', () => {
  assert.equal(reg.validate({ ...good, src: 'fwn-virtual' }, {}).ok, false);
  assert.equal(reg.validate({ ...good, src: '' }, {}).ok, false);
  assert.equal(reg.validate({ ...good, phone: '123' }, {}).ok, false);
});

test('handler upserts to FORGE location and returns the holding page even when Meet is configured', async () => {
  const cap = {};
  const res = await reg.registerHandler({ httpMethod: 'POST', body: JSON.stringify(good) }, { env: ENV, request: fakeRequest(cap), now: EARLY });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
  assert.equal(j.redirect.includes('meet.google'), false);
  assert.equal(j.ghl, true);
  const upsert = cap.calls.find((c) => c.path === '/contacts/upsert');
  const tagged = cap.calls.find((c) => c.path === '/contacts/upsert-contact/tags');
  assert.equal(upsert.body.locationId, '3dQD2B6ZsBjZVIrWF8WR');
  assert.equal(upsert.body.tags, undefined);
  assert.ok(tagged.body.tags.includes('forge-webinar-reg'));
  assert.ok(tagged.body.tags.includes('ref-eddie'));
});

test('handler returns the holding page when the live session link is unset', async () => {
  const cap = {};
  const res = await reg.registerHandler({ httpMethod: 'POST', body: JSON.stringify(good) }, { env: { ...ENV, WEBINAR_JOIN_URL: '' }, request: fakeRequest(cap), now: EARLY });
  assert.equal(JSON.parse(res.body).redirect, '/webinar/registered?date=2026-11-17');
});

test('handler rejects other methods and bad input', async () => {
  assert.equal((await reg.registerHandler({ httpMethod: 'PUT' }, { env: ENV })).statusCode, 405);
  assert.equal((await reg.registerHandler({ httpMethod: 'POST', body: '{}' }, { env: ENV })).statusCode, 400);
});

test('sessionInfo defaults to Tuesday, November 17, 2026 at 8:00 PM CT before that session', () => {
  assert.deepEqual(reg.sessionInfo({}, EARLY), {
    date: '2026-11-17', time: '8:00 PM CT', weekday: 'Tuesday',
    label: 'Tuesday, November 17, 2026 at 8:00 PM CT',
  });
});

test('sessionInfo computes the weekday from WEBINAR_NEXT_DATE and uses WEBINAR_NEXT_TIME', () => {
  assert.equal(reg.sessionInfo({ WEBINAR_NEXT_DATE: '2026-11-18', WEBINAR_NEXT_TIME: '6:30 PM CT' }).label,
    'Wednesday, November 18, 2026 at 6:30 PM CT');
  assert.equal(reg.sessionInfo({ WEBINAR_NEXT_DATE: '2026-11-19' }).label,
    'Thursday, November 19, 2026 at 8:00 PM CT');
});

test('invalid WEBINAR_NEXT_DATE falls back to the default', () => {
  assert.equal(reg.sessionInfo({ WEBINAR_NEXT_DATE: '2026-02-30' }, EARLY).date, '2026-11-17');
  assert.equal(reg.sessionInfo({ WEBINAR_NEXT_DATE: 'next week' }, EARLY).date, '2026-11-17');
});

test('GET returns the session info for the pages', async () => {
  const res = await reg.registerHandler({ httpMethod: 'GET' }, { env: { WEBINAR_NEXT_DATE: '2026-11-18', WEBINAR_NEXT_TIME: '7:00 PM CT' } });
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).label, 'Wednesday, November 18, 2026 at 7:00 PM CT');
});

test('registration pages show the approved next session instead of coming soon', () => {
  const fs = require('fs');
  const path = require('path');
  const schedule = require('../assets/js/webinar-schedule');
  const label = schedule.sessionLabel(new Date('2026-11-06T16:00:00Z'));
  assert.equal(label, 'Tuesday, November 17, 2026 at 8:00 PM CT');
  const placeholder = 'Tuesday, December 15, 2026 at 8:00 PM CT';
  for (const f of ['register.html', 'registered.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', 'webinar', f), 'utf8');
    assert.equal(html.includes('coming up soon'), false, f);
    assert.equal(html.includes('data-session-label>' + placeholder), true, f);
    assert.equal(html.includes('November 30, 2026'), false, f);
    assert.equal(html.includes('November 17, 2026'), false, f);
    assert.match(html, /\/assets\/js\/webinar-schedule\.js/, f);
    assert.equal(/meet\.google/i.test(html), false, f);
  }
  const replay = fs.readFileSync(path.join(__dirname, '..', 'webinar', 'replay.html'), 'utf8');
  assert.doesNotMatch(replay, /(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)s?\b/);
});

test('Dec 8 is the tagged session after Nov 30 is retired', () => {
  const info = reg.sessionInfo({}, DEC8_WINDOW);
  assert.equal(info.date, '2026-12-08');
  assert.equal(info.time, '8:00 PM CT');
  assert.equal(info.label, 'Tuesday, December 8, 2026 at 8:00 PM CT');
  const retired = reg.sessionInfo({ WEBINAR_NEXT_DATE: '2026-11-30' }, DEC8_WINDOW);
  assert.equal(retired.date, '2026-12-08');
  assert.equal(retired.label, 'Tuesday, December 8, 2026 at 8:00 PM CT');
  const v = reg.validate(good, { WEBINAR_NEXT_DATE: '2026-11-30' }, DEC8_WINDOW);
  assert.equal(v.ok, true);
  assert.equal(v.contact.date, '2026-12-08');
  assert.ok(v.contact.tags.includes('webinar-2026-12-08'));
  assert.equal(v.contact.tags.includes('webinar-2026-11-30'), false);
  assert.equal(reg.buildPayload(v.contact, 'loc').customFields, undefined);
});

test('src=joshua-tree is kept on the GHL source and src tag for the Dec 8 session', async () => {
  const cap = {};
  const res = await reg.registerHandler(
    { httpMethod: 'POST', body: JSON.stringify({ ...good, src: 'joshua-tree' }) },
    { env: { ...ENV, WEBINAR_NEXT_DATE: '2026-12-08' }, request: fakeRequest(cap), now: DEC8_WINDOW }
  );
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.date, '2026-12-08');
  assert.equal(j.redirect, '/webinar/registered?date=2026-12-08');
  assert.equal(j.session, 'Tuesday, December 8, 2026 at 8:00 PM CT');
  assert.equal(cap.upsert.source, 'forge-webinar:joshua-tree');
  assert.equal(cap.upsert.customFields, undefined);
  assert.ok(cap.tag.tags.includes('src-joshua-tree'));
  assert.ok(cap.tag.tags.includes('webinar-2026-12-08'));
  assert.equal(cap.tag.tags.includes('webinar-2026-11-30'), false);
});

test('a member who does not check gets no GHL write', async () => {
  const cap = {};
  const req = fakeRequest(cap, { lookupBody: { contact: { id: 'c1', tags: ['member', 'paying-member', 'FORGE 997'] } } });
  const res = await reg.registerHandler({ httpMethod: 'POST', body: JSON.stringify({ ...good, smsConsent: false }) }, { env: ENV, request: req, now: EARLY });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.ok, true);
  assert.equal(j.member, true);
  assert.equal(j.ghl, false);
  assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
  assert.equal(cap.calls.length, 1);
  assert.equal(cap.calls[0].method, 'GET');
  assert.match(cap.calls[0].path, /^\/contacts\/search\/duplicate\?locationId=3dQD2B6ZsBjZVIrWF8WR&email=joe%40example\.com$/);
  assert.ok(!cap.calls.some((c) => c.method === 'POST'));
});

test('member tag match is case-insensitive and covers member / paying-member only', () => {
  assert.equal(reg.hasMemberTag(['Paying-Member']), true);
  assert.equal(reg.hasMemberTag(['member']), true);
  assert.equal(reg.hasMemberTag(['waitlist', 'forge-webinar-reg']), false);
  assert.equal(reg.hasMemberTag(undefined), false);
});

const CONSENT_AT = new Date('2026-12-10T18:30:00.000Z');
const CONSENT_NOTE = 'SMS consent given | 2026-12-10T18:30:00.000Z | page https://forgedbyaris.com/webinar/register | version sms-v2-2026-12 | IP 203.0.113.9 | phone +15555551234 | text: ' + reg.SMS_CONSENT_TEXT;

test('checked consent adds the sms-consent tag and posts the proof note with version and IP', async () => {
  const cap = {};
  const res = await reg.registerHandler({
    httpMethod: 'POST',
    headers: { 'x-nf-client-connection-ip': '203.0.113.9', 'x-forwarded-for': '198.51.100.4, 10.0.0.1' },
    body: JSON.stringify(good),
  }, { env: ENV, request: fakeRequest(cap), now: CONSENT_AT });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.ok, true);
  assert.equal(j.ghl, true);
  assert.ok(cap.tag.tags.includes('sms-consent'));
  assert.equal(cap.upsert.dnd, undefined);
  assert.equal(cap.upsert.dndSettings, undefined);
  const tagAt = cap.calls.findIndex((c) => /\/tags$/.test(c.path));
  const noteAt = cap.calls.findIndex((c) => /\/notes$/.test(c.path));
  assert.ok(tagAt >= 0 && noteAt > tagAt);
  assert.equal(cap.calls[noteAt].path, '/contacts/upsert-contact/notes');
  assert.equal(cap.calls[noteAt].body.body, CONSENT_NOTE);
  assert.match(cap.calls[noteAt].body.body, /version sms-v2-2026-12/);
  assert.match(cap.calls[noteAt].body.body, /IP 203\.0\.113\.9/);
});

test('unchecked consent adds no sms-consent tag and no note', async () => {
  const cap = {};
  const res = await reg.registerHandler({
    httpMethod: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.4, 10.0.0.1' },
    body: JSON.stringify({ ...good, smsConsent: false }),
  }, { env: ENV, request: fakeRequest(cap), now: CONSENT_AT });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.ok, true);
  assert.ok(!cap.tag.tags.includes('sms-consent'));
  assert.equal(cap.calls.some((c) => /\/notes$/.test(c.path)), false);
  assert.equal(cap.calls.some((c) => c.method === 'DELETE'), false);
  assert.equal(cap.upsert.dnd, undefined);
  assert.equal(cap.upsert.dndSettings, undefined);
});

test('a member who checks gets only sms-consent plus the note and no webinar tags', async () => {
  const cap = {};
  const req = fakeRequest(cap, { lookupBody: { contact: { id: 'c1', tags: ['member', 'paying-member'] } } });
  const res = await reg.registerHandler({
    httpMethod: 'POST',
    headers: { 'X-Forwarded-For': '198.51.100.7, 10.1.1.1' },
    body: JSON.stringify(good),
  }, { env: ENV, request: req, now: EARLY });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.ok, true);
  assert.equal(j.member, true);
  assert.equal(j.ghl, true);
  assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
  const posts = cap.calls.filter((c) => c.method === 'POST');
  assert.deepEqual(posts.map((c) => c.path), ['/contacts/c1/tags', '/contacts/c1/notes']);
  assert.deepEqual(posts[0].body, { tags: ['sms-consent'] });
  assert.match(posts[1].body.body, /version sms-v2-2026-12/);
  assert.match(posts[1].body.body, /IP 198\.51\.100\.7/);
  assert.match(posts[1].body.body, /phone \+15555551234/);
  assert.equal(cap.calls.some((c) => c.path === '/contacts/upsert'), false);
  for (const call of cap.calls) {
    const tags = (call.body && call.body.tags) || [];
    assert.equal(tags.includes('forge-webinar-reg'), false);
    assert.equal(tags.some((tag) => String(tag).startsWith('webinar-')), false);
    assert.equal(tags.includes('src-023k'), false);
  }
});

test('a failed note write still returns success', async () => {
  const cap = {};
  const logged = [];
  const orig = console.error;
  console.error = (...args) => { logged.push(args.map(String).join(' ')); };
  try {
    const res = await reg.registerHandler({
      httpMethod: 'POST',
      headers: { 'x-nf-client-connection-ip': '203.0.113.9' },
      body: JSON.stringify(good),
    }, { env: ENV, request: fakeRequest(cap, { noteStatus: 500 }), now: EARLY });
    const j = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(j.ok, true);
    assert.equal(j.ghl, true);
    assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
    assert.ok(cap.tag.tags.includes('sms-consent'));
    assert.equal(cap.calls.some((c) => c.path === '/contacts/upsert-contact/notes'), true);
    assert.ok(logged.some((line) => /SMS consent note failed/.test(line)));
  } finally {
    console.error = orig;
  }
});

test('the registration checkbox uses the sms-v2 wording and policy links', () => {
  assert.equal(reg.SMS_CONSENT_VERSION, 'sms-v2-2026-12');
  assert.equal(reg.SMS_CONSENT_TEXT, 'I agree to receive marketing and reminder text messages from FORGE / Dessauer Group II LLC at the phone number provided, including messages sent using automated technology. Consent is not a condition of purchase. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out or HELP for help. See our Privacy Policy and Terms.');
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'webinar', 'register.html'), 'utf8');
  const box = html.slice(html.indexOf('id="sms-consent"'), html.indexOf('id="sms-consent"') + 80);
  assert.equal(/checked/.test(box), false);
  assert.match(html, /<a href="\/privacy-policy\.html" target="_blank" rel="noopener noreferrer">Privacy Policy<\/a>/);
  assert.match(html, /<a href="\/terms\.html" target="_blank" rel="noopener noreferrer">Terms<\/a>/);
  assert.equal(reg.clientIp({}), 'unknown');
  assert.equal(reg.clientIp({ 'X-Forwarded-For': ' 198.51.100.7, 10.0.0.1 ' }), '198.51.100.7');
});

test('privacy policy and terms cover webinar and booking SMS consent', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  for (const file of ['privacy-policy.html', 'terms.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /Last Updated: December 10, 2026/);
    assert.match(html, /FORGE \/ Dessauer Group II LLC/);
    assert.match(html, /FORGE webinar registration form/);
    assert.match(html, /Book a Call scheduling form/);
    assert.match(html, /marketing and reminder/);
    assert.match(html, /automated technology/);
    assert.match(html, /not a condition of purchase/);
    assert.match(html, /Message frequency varies/);
    assert.match(html, /Msg &amp; data rates may apply/);
    assert.match(html, /Reply STOP to opt out or HELP for help/);
    assert.match(html, /not shared or sold to third parties/);
    assert.match(html, /website chat widget/);
  }
});

test('non-member contact is tagged and sent to the holding page', async () => {
  const cap = {};
  const req = fakeRequest(cap, { lookupBody: { contact: { id: 'c2', tags: ['waitlist'] } } });
  const j = JSON.parse((await reg.registerHandler({ httpMethod: 'POST', body: JSON.stringify(good) }, { env: ENV, request: req, now: EARLY })).body);
  assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
  assert.equal(j.ghl, true);
  assert.deepEqual(cap.calls.map((c) => c.method), ['GET', 'POST', 'POST', 'POST']);
  assert.equal(cap.calls[3].path, '/contacts/upsert-contact/notes');
  assert.equal(cap.upsert.tags, undefined);
  assert.ok(cap.tag.tags.includes('forge-webinar-reg'));
});

test('member lookup failure fails open, still registers, and stays on the holding page', async () => {
  const cap = {};
  const req = fakeRequest(cap, { lookupStatus: 500 });
  const j = JSON.parse((await reg.registerHandler({ httpMethod: 'POST', body: JSON.stringify(good) }, { env: ENV, request: req, now: EARLY })).body);
  assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
  assert.equal(cap.upsert.tags, undefined);
  assert.ok(cap.tag.tags.includes('forge-webinar-reg'));
});

test('only Google Meet: no other video-platform references remain', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  for (const f of ['netlify/functions/_Lib/webinar-register.js', 'netlify/functions/webinar-register.js', 'netlify/functions/webinar-join.js',
    'webinar/register.html', 'webinar/registered.html', 'webinar/replay.html']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8'), /z[o]om/i, f);
  }
});

// ---- /webinar/join attendance link ----
const MEET = 'https://meet.google.com/ptf-kebj-kjr';
const JENV = { ...ENV, WEBINAR_JOIN_URL: MEET, WEBINAR_NEXT_DATE: '2026-11-17' };
const join = (q, opts) => reg.joinHandler({ httpMethod: 'GET', queryStringParameters: q }, opts);

test('join for the Dec 8 session tags webinar-joined-2026-12-08 and 302s to the join URL', async () => {
  const cap = {};
  const res = await join({ e: 'AbC123xyz0987', s: '2026-12-08' }, { env: JENV, request: fakeRequest(cap), now: DEC8_WINDOW });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.Location, MEET);
  assert.equal(res.headers['X-Forge-Join-Tagged'], '1');
  assert.equal(cap.calls[0].path, '/contacts/AbC123xyz0987/tags');
  assert.deepEqual(cap.calls[0].body, { tags: ['webinar-joined-2026-12-08'] });
});

test('join with contact id tags webinar-joined-<s> and 302s to the join URL', async () => {
  const cap = {};
  const res = await join({ e: 'AbC123xyz0987', s: '2026-11-18' }, { env: JENV, request: fakeRequest(cap) });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.Location, MEET);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.headers['X-Forge-Join-Tagged'], '1');
  assert.deepEqual(cap.calls.map((c) => c.method), ['POST']);
  assert.equal(cap.calls[0].path, '/contacts/AbC123xyz0987/tags');
  assert.deepEqual(cap.calls[0].body, { tags: ['webinar-joined-2026-11-18'] });
});

test('join defaults the tag date to WEBINAR_NEXT_DATE when s is missing or invalid', async () => {
  for (const s of [undefined, 'tuesday', '2026-02-30']) {
    const cap = {};
    await join({ e: 'AbC123xyz0987', s }, { env: JENV, request: fakeRequest(cap), now: EARLY });
    assert.deepEqual(cap.body, { tags: ['webinar-joined-2026-11-17'] });
  }
});

test('join with email looks the contact up first, then tags it', async () => {
  const cap = {};
  const req = fakeRequest(cap, { lookupBody: { contact: { id: 'Contact0001XYZ', tags: [] } } });
  const res = await join({ e: 'Joe@Example.com' }, { env: JENV, request: req });
  assert.equal(res.headers.Location, MEET);
  assert.deepEqual(cap.calls.map((c) => c.method), ['GET', 'POST']);
  assert.match(cap.calls[0].path, /email=joe%40example\.com/);
  assert.equal(cap.calls[1].path, '/contacts/Contact0001XYZ/tags');
});

test('join still redirects when the identifier is missing or junk (no GHL calls)', async () => {
  for (const e of [undefined, '', 'not an id!', '<script>']) {
    const cap = {};
    const res = await join({ e }, { env: JENV, request: fakeRequest(cap) });
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.Location, MEET);
    assert.equal(res.headers['X-Forge-Join-Tagged'], '0');
    assert.equal(cap.calls.length, 0);
  }
});

test('join still redirects when the email lookup finds nobody or fails', async () => {
  for (const o of [{ lookupBody: { contact: null } }, { lookupStatus: 500 }]) {
    const cap = {};
    const res = await join({ e: 'joe@example.com' }, { env: JENV, request: fakeRequest(cap, o) });
    assert.equal(res.headers.Location, MEET);
    assert.ok(!cap.calls.some((c) => c.method === 'POST'));
  }
});

test('join still redirects when tagging fails or the request throws', async () => {
  const cap = {};
  let res = await join({ e: 'AbC123xyz0987' }, { env: JENV, request: fakeRequest(cap, { upsertStatus: 422 }) });
  assert.equal(res.headers.Location, MEET);
  assert.equal(res.headers['X-Forge-Join-Tagged'], '0');
  res = await join({ e: 'AbC123xyz0987' }, { env: JENV, request: () => { throw new Error('boom'); } });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.Location, MEET);
});

test('join falls back to the holding page when WEBINAR_JOIN_URL is unset', async () => {
  const res = await join({ e: 'AbC123xyz0987' }, { env: { ...JENV, WEBINAR_JOIN_URL: '' }, request: fakeRequest({}), now: EARLY });
  assert.equal(res.headers.Location, '/webinar/registered?date=2026-11-17');
});

test('join still redirects when GHL env vars are missing', async () => {
  const res = await join({ e: 'AbC123xyz0987' }, { env: { WEBINAR_JOIN_URL: MEET } });
  assert.equal(res.headers.Location, MEET);
});

test('netlify.toml routes /webinar/join to the function', () => {
  const toml = require('fs').readFileSync(require('path').join(__dirname, '..', 'netlify.toml'), 'utf8');
  assert.match(toml, /from = "\/webinar\/join"\s+to = "\/\.netlify\/functions\/webinar-join"\s+status = 200\s+force = true/);
});
