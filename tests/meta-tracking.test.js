const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const reg = require('../netlify/functions/_Lib/webinar-register');
const meta = require('../netlify/functions/_Lib/meta-capi');
const pixelIds = require('../netlify/functions/_Lib/meta-pixel-id');
const { publishSite } = require('../scripts/publish-site');

const root = path.join(__dirname, '..');
const EARLY = new Date('2026-11-06T16:00:00Z');
const EVENT_ID = '11111111-2222-4333-8444-555555555555';
const good = {
  firstName: 'Joe',
  lastName: "O'Brien",
  email: 'Joe@Example.com',
  phone: '(555) 555-1234',
  smsConsent: true,
  src: '023k',
  ref: 'eddie',
  eventId: EVENT_ID,
  utm_source: 'facebook',
  utm_medium: 'paid',
  utm_campaign: 'foundry-dec',
  fbp: 'fb.1.1558571054388.1098115397',
  fbc: 'fb.1.1554763741205.AbCdEfGhIjKl',
  eventSourceUrl: 'https://forgedbyaris.com/webinar/register?src=023k&utm_source=facebook',
};

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function fakeCapi(capture, statusCode = 200) {
  capture.calls = [];
  return (opts, cb) => {
    const req = new EventEmitter();
    let sent = '';
    req.write = (b) => { sent += b; };
    req.end = () => {
      capture.calls.push({ path: opts.path, body: JSON.parse(sent) });
      const res = new EventEmitter();
      res.statusCode = statusCode;
      cb(res);
      res.emit('data', '{}');
      res.emit('end');
    };
    req.setTimeout = () => {};
    req.destroy = () => {};
    return req;
  };
}

function ghlOk(capture) {
  capture.calls = [];
  return (opts, cb) => {
    const req = new EventEmitter();
    let sent = null;
    req.write = (b) => { sent = JSON.parse(b); };
    req.end = () => {
      capture.calls.push({ method: opts.method, path: opts.path, body: sent });
      const res = new EventEmitter();
      res.statusCode = 200;
      cb(res);
      const body = opts.method === 'GET' ? { contact: null } : (opts.path === '/contacts/upsert' ? { contact: { id: 'c-utm' } } : {});
      res.emit('data', JSON.stringify(body));
      res.emit('end');
    };
    return req;
  };
}

test('pixel id is one env value, with a single fallback in source', () => {
  assert.equal(meta.GRAPH_VERSION, 'v26.0');
  assert.equal(pixelIds.pixelId({}), pixelIds.FALLBACK_PIXEL_ID);
  assert.equal(pixelIds.pixelId({ META_PIXEL_ID: '' }), pixelIds.FALLBACK_PIXEL_ID);
  assert.equal(pixelIds.pixelId({ META_PIXEL_ID: 'not-a-pixel' }), pixelIds.FALLBACK_PIXEL_ID);
  assert.equal(pixelIds.pixelId({ META_PIXEL_ID: ' 123456789012345 ' }), '123456789012345');
  const pixel = read('assets/js/meta-pixel.js');
  assert.match(pixel, new RegExp(pixelIds.PIXEL_PLACEHOLDER));
  assert.equal(pixel.includes(pixelIds.FALLBACK_PIXEL_ID), false);
  assert.match(pixel, /content_name: LEAD_NAME/);
  assert.match(pixel, /eventID: eventId/);
  assert.match(pixel, /The Foundry registration/);
  assert.doesNotMatch(pixel, /fbq\('track', 'Lead'/);

  const skip = new Set(['node_modules', '.git', 'public']);
  const hits = [];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && full !== path.join(root, 'netlify/functions/_Lib/meta-pixel-id.js')) {
        const text = fs.readFileSync(full);
        if (text.includes(Buffer.from(pixelIds.FALLBACK_PIXEL_ID))) hits.push(path.relative(root, full));
      }
    }
  }
  walk(root);
  assert.deepEqual(hits, []);
});

test('hashes match Meta normalization', () => {
  assert.equal(meta.hashEmail('  Joe@Example.com '), meta.sha256('joe@example.com'));
  assert.equal(meta.hashName("  O'Brien "), meta.sha256('obrien'));
  assert.equal(meta.hashName('Mary Ann'), meta.sha256('maryann'));
  assert.equal(meta.hashName(''), '');
  assert.equal(meta.hashEmail('not-an-email'), '');
});

test('fbc prefers the browser value, then the cookie, then fbclid', () => {
  const now = new Date('2026-12-15T15:00:00Z');
  const browser = 'fb.1.1554763741205.AbCdEfGhIjKl';
  assert.equal(meta.chooseFbc(browser, 'fb.1.1554763741206.cookie', 'click', now), browser);
  assert.equal(meta.chooseFbc('nope', 'fb.1.1554763741206.cookie', 'click', now), 'fb.1.1554763741206.cookie');
  assert.equal(meta.chooseFbc('', '', 'TESTCLICK', now), 'fb.1.' + now.getTime() + '.TESTCLICK');
  assert.equal(meta.chooseFbc('', '', 'bad click', now), '');
  assert.equal(meta.cookieValue('_fbp=fb.1.1558571054388.1098115397; _fbc=fb.1.1.abc', '_fbp'), 'fb.1.1558571054388.1098115397');
});

test('event source url stays on our site', () => {
  assert.equal(
    meta.eventSourceUrl('https://forgedbyaris.com/webinar/register?src=a'),
    'https://forgedbyaris.com/webinar/register?src=a'
  );
  assert.match(meta.eventSourceUrl('https://deploy-preview-1--forgedbyaris.netlify.app/webinar/register'), /netlify\.app\/webinar\/register$/);
  assert.equal(meta.eventSourceUrl('https://evil.example/steal'), meta.DEFAULT_SOURCE_URL);
  assert.equal(meta.eventSourceUrl('javascript:alert(1)'), meta.DEFAULT_SOURCE_URL);
});

test('a valid registration sends one Lead and keeps utm tags off the GHL source', async () => {
  const ghl = {};
  const capi = {};
  const res = await reg.registerHandler({
    httpMethod: 'POST',
    headers: {
      'user-agent': 'TestAgent/1.0',
      'x-nf-client-connection-ip': '203.0.113.9',
      cookie: '_fbp=fb.1.1558571054388.1098115397',
    },
    body: JSON.stringify(good),
  }, {
    env: { GHL_API_KEY: 'k', GHL_LOCATION_ID: 'loc', META_CAPI_ACCESS_TOKEN: 'test-token', META_TEST_EVENT_CODE: 'TEST12345', META_PIXEL_ID: '123456789012345' },
    request: ghlOk(ghl),
    capiRequest: fakeCapi(capi),
    now: EARLY,
  });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(j.eventId, EVENT_ID);
  assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
  assert.equal(j.ghl, true);
  const upsert = ghl.calls.find((c) => c.path === '/contacts/upsert');
  assert.equal(upsert.body.source, 'forge-webinar:023k');
  assert.equal(upsert.body.tags, undefined);
  const tags = ghl.calls.find((c) => c.path === '/contacts/c-utm/tags').body.tags;
  assert.ok(tags.includes('src-023k'));
  assert.ok(tags.includes('ref-eddie'));
  assert.ok(tags.includes('utm-source-facebook'));
  assert.ok(tags.includes('utm-medium-paid'));
  assert.ok(tags.includes('utm-campaign-foundry-dec'));
  assert.ok(tags.includes('sms-consent'));
  assert.equal(capi.calls.length, 1);
  assert.match(capi.calls[0].path, /\/v26\.0\/123456789012345\/events\?access_token=test-token$/);
  const event = capi.calls[0].body.data[0];
  assert.equal(capi.calls[0].body.test_event_code, 'TEST12345');
  assert.equal(event.event_name, 'Lead');
  assert.equal(event.event_id, EVENT_ID);
  assert.equal(event.action_source, 'website');
  assert.equal(event.event_source_url, good.eventSourceUrl);
  assert.equal(event.custom_data.content_name, 'The Foundry registration');
  assert.equal(event.custom_data.utm_source, 'facebook');
  assert.equal(event.custom_data.src, '023k');
  assert.equal(event.user_data.em[0], meta.hashEmail('joe@example.com'));
  assert.equal(event.user_data.ph, undefined);
  assert.equal(event.user_data.fn[0], meta.sha256('joe'));
  assert.equal(event.user_data.ln[0], meta.sha256('obrien'));
  assert.equal(event.user_data.client_ip_address, '203.0.113.9');
  assert.equal(event.user_data.client_user_agent, 'TestAgent/1.0');
  assert.equal(event.user_data.fbp, good.fbp);
  assert.equal(event.user_data.fbc, good.fbc);
  const serialized = JSON.stringify(capi.calls[0].body);
  assert.equal(serialized.includes('15555551234'), false);
  assert.equal(serialized.includes(meta.sha256('15555551234')), false);
  assert.equal(serialized.includes('Joe@Example.com'), false);
  assert.equal(serialized.includes("O'Brien"), false);
});

test('a missing token skips CAPI and still returns the event id', async () => {
  const capi = { calls: [] };
  const res = await reg.registerHandler({
    httpMethod: 'POST',
    headers: {},
    body: JSON.stringify({ ...good, smsConsent: false, eventId: '' }),
  }, {
    env: {},
    capiRequest: fakeCapi(capi),
    now: EARLY,
  });
  const j = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.match(j.eventId, /^[0-9a-f-]{36}$/);
  assert.equal(capi.calls.length, 0);
});

test('a CAPI failure still registers', async () => {
  const logged = [];
  const orig = console.error;
  console.error = (...args) => { logged.push(args.map(String).join(' ')); };
  try {
    const res = await reg.registerHandler({
      httpMethod: 'POST',
      body: JSON.stringify(good),
    }, {
      env: { META_CAPI_ACCESS_TOKEN: 'test-token' },
      capiRequest: () => { throw new Error('graph down'); },
      now: EARLY,
    });
    const j = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(j.ok, true);
    assert.equal(j.eventId, EVENT_ID);
    assert.equal(j.redirect, '/webinar/registered?date=2026-11-17');
    assert.ok(logged.some((line) => /CAPI failed/.test(line)));
  } finally {
    console.error = orig;
  }
});

test('a Graph 500 does not fail registration', async () => {
  const capi = {};
  const logged = [];
  const orig = console.error;
  console.error = (...args) => { logged.push(args.map(String).join(' ')); };
  try {
    const res = await reg.registerHandler({
      httpMethod: 'POST',
      body: JSON.stringify(good),
    }, {
      env: { META_CAPI_ACCESS_TOKEN: 'test-token' },
      capiRequest: fakeCapi(capi, 500),
      now: EARLY,
    });
    assert.equal(JSON.parse(res.body).ok, true);
    assert.equal(capi.calls.length, 1);
    assert.ok(logged.some((line) => /CAPI failed/.test(line) && /500/.test(line)));
  } finally {
    console.error = orig;
  }
});

test('the honeypot and invalid forms do not send a Lead', async () => {
  const capi = {};
  const honey = await reg.registerHandler({
    httpMethod: 'POST',
    body: JSON.stringify({ ...good, website: 'http://spam.test' }),
  }, { env: { META_CAPI_ACCESS_TOKEN: 'test-token' }, capiRequest: fakeCapi(capi), now: EARLY });
  const honeyBody = JSON.parse(honey.body);
  assert.equal(honeyBody.redirect, '/webinar/thank-you');
  assert.equal(honeyBody.eventId, undefined);
  const bad = await reg.registerHandler({
    httpMethod: 'POST',
    body: JSON.stringify({ ...good, email: 'nope' }),
  }, { env: { META_CAPI_ACCESS_TOKEN: 'test-token' }, capiRequest: fakeCapi(capi), now: EARLY });
  assert.equal(bad.statusCode, 400);
  assert.equal(capi.calls.length, 0);
});

test('fbclid becomes fbc when the cookie was not sent', async () => {
  const capi = {};
  await reg.registerHandler({
    httpMethod: 'POST',
    headers: { cookie: '' },
    body: JSON.stringify({ ...good, fbp: '', fbc: '', fbclid: 'TESTCLICK' }),
  }, {
    env: { META_CAPI_ACCESS_TOKEN: 'test-token' },
    capiRequest: fakeCapi(capi),
    now: EARLY,
  });
  assert.equal(capi.calls[0].body.data[0].user_data.fbc, 'fb.1.' + EARLY.getTime() + '.TESTCLICK');
  assert.equal(capi.calls[0].body.data[0].user_data.fbp, undefined);
  assert.match(capi.calls[0].path, new RegExp('/v26.0/' + pixelIds.FALLBACK_PIXEL_ID + '/events'));
});

test('key landing pages include the shared pixel once and do not inline it', () => {
  const pages = [
    'index.html',
    'about.html',
    'why-forge.html',
    'blog.html',
    'foundry.html',
    'fwn-webinar.html',
    'apartment-confidential.html',
    'webinar/register.html',
    'webinar/registered.html',
    'webinar/replay.html',
    'webinar/thank-you.html',
    'webinar/997.html',
    'webinar/997-3pay.html',
    'webinar/997-foundation.html',
    'webinar/1797.html',
    'webinar/2997-rich.html',
  ];
  for (const rel of pages) {
    const html = read(rel);
    assert.equal((html.match(/meta-pixel\.js/g) || []).length, 1, rel);
    assert.equal((html.match(/fbq\('init'/g) || []).length, 0, rel);
    assert.equal(html.includes('connect.facebook.net'), false, rel);
  }
  const register = read('webinar/register.html');
  assert.match(register, /trackLead\(eventId/);
  assert.equal(register.includes('ph: body.phone'), false);
  assert.match(register, /smsConsent: document\.getElementById\('sms-consent'\)\.checked/);
  assert.equal(/id="sms-consent"[^>]*checked/.test(register), false);
  const registered = read('webinar/registered.html');
  assert.match(registered, /consumePendingLead/);
  assert.equal(read('assets/site.js').includes("fbq('track'"), false);
  assert.match(read('assets/js/meta-booking.js'), /msgsndr-booking-complete/);
  assert.match(read('docs/meta-tracking.md'), /META_CAPI_ACCESS_TOKEN/);
  assert.match(read('docs/meta-tracking.md'), /META_TEST_EVENT_CODE/);
  assert.match(read('docs/meta-tracking.md'), /phone number is intentionally not sent/);
  assert.match(read('docs/meta-tracking.md'), /META_PIXEL_ID/);
  assert.equal(read('assets/js/meta-pixel.js').includes('ud.ph'), false);
});

test('publish writes META_PIXEL_ID into the pixel script and falls back when it is unset', () => {
  const os = require('os');
  const withId = publishSite(fs.mkdtempSync(path.join(os.tmpdir(), 'forge-pixel-')), { META_PIXEL_ID: '123456789012345' });
  const stamped = fs.readFileSync(path.join(withId, 'assets/js/meta-pixel.js'), 'utf8');
  assert.match(stamped, /var PIXEL_ID = '123456789012345'/);
  assert.equal(stamped.includes(pixelIds.PIXEL_PLACEHOLDER), false);
  const fallback = publishSite(fs.mkdtempSync(path.join(os.tmpdir(), 'forge-pixel-')), {});
  const plain = fs.readFileSync(path.join(fallback, 'assets/js/meta-pixel.js'), 'utf8');
  assert.match(plain, new RegExp("var PIXEL_ID = '" + pixelIds.FALLBACK_PIXEL_ID + "'"));
  assert.equal(plain.includes(pixelIds.PIXEL_PLACEHOLDER), false);
});

test('the pixel fires one PageView and Lead only through trackLead', () => {
  const src = read('assets/js/meta-pixel.js');
  const document = {
    cookie: '',
    createElement() { return {}; },
    getElementsByTagName() { return [{ parentNode: { insertBefore() {} } }]; },
  };
  const storage = new Map();
  const window = {
    location: { search: '?fbclid=TESTCLICK', href: 'https://forgedbyaris.com/webinar/register?fbclid=TESTCLICK' },
    sessionStorage: {
      setItem: (k, v) => storage.set(k, v),
      getItem: (k) => storage.get(k) || null,
      removeItem: (k) => storage.delete(k),
    },
    crypto,
  };
  const stamped = pixelIds.stampPixelScript(src, {});
  vm.runInNewContext(stamped, { window, document, URL, URLSearchParams, Date, Math });
  vm.runInNewContext(stamped, { window, document, URL, URLSearchParams, Date, Math });
  const pageViews = window.fbq.queue.filter((args) => args[0] === 'track' && args[1] === 'PageView');
  assert.equal(pageViews.length, 1);
  assert.match(document.cookie, /_fbc=fb\.1\.\d+\.TESTCLICK/);
  window.ForgeMeta.trackLead(EVENT_ID, { em: 'Joe@Example.com', ph: '5555551234', fn: 'Joe', ln: '' });
  const matched = window.fbq.queue.filter((args) => args[0] === 'init' && args[2]);
  assert.equal(matched.length, 1);
  assert.equal(matched[0][2].em, 'joe@example.com');
  assert.equal(matched[0][2].fn, 'joe');
  assert.equal(matched[0][2].ph, undefined);
  const leads = window.fbq.queue.filter((args) => args[0] === 'track' && args[1] === 'Lead');
  assert.equal(leads.length, 1);
  assert.equal(leads[0][2].content_name, 'The Foundry registration');
  assert.equal(leads[0][3].eventID, EVENT_ID);
  window.ForgeMeta.rememberLead(EVENT_ID);
  window.ForgeMeta.consumePendingLead();
  window.ForgeMeta.consumePendingLead();
  const leadsAfter = window.fbq.queue.filter((args) => args[0] === 'track' && args[1] === 'Lead');
  assert.equal(leadsAfter.length, 2);
  assert.equal(leadsAfter[1][3].eventID, EVENT_ID);
  assert.equal(storage.size, 0);
});

test('booking Schedule fires once, only for a confirmed widget message', () => {
  const src = read('assets/js/meta-booking.js');
  const tracked = [];
  const listeners = [];
  const window = {
    addEventListener: (type, fn) => listeners.push({ type, fn }),
    ForgeMeta: {
      newEventId: () => 'booking-event-id',
      track: (name, params, id) => tracked.push({ name, params, id }),
    },
  };
  vm.runInNewContext(src, { window, URL });
  const onMessage = listeners.find((item) => item.type === 'message').fn;
  onMessage({ origin: 'https://leadconnectorhq.com.evil.com', data: ['msgsndr-booking-complete', {}] });
  onMessage({ origin: 'http://api.leadconnectorhq.com', data: ['msgsndr-booking-complete', {}] });
  onMessage({ origin: 'https://api.leadconnectorhq.com', data: ['set-sticky-contacts', {}, '{}'] });
  onMessage({ origin: 'https://api.leadconnectorhq.com', data: 'msgsndr-booking-complete' });
  assert.equal(tracked.length, 0);
  onMessage({ origin: 'https://link.msgsndr.com', data: ['msgsndr-booking-complete', { calendarId: 'JlM6SoqbqCKmDois6PHx' }] });
  onMessage({ origin: 'https://api.leadconnectorhq.com', data: ['msgsndr-booking-complete', {}] });
  assert.equal(tracked.length, 1);
  assert.equal(tracked[0].name, 'Schedule');
  assert.equal(tracked[0].params.content_name, 'Book a call');
  assert.equal(tracked[0].id, 'booking-event-id');
});

test('event id fallback is a uuid', () => {
  assert.equal(meta.resolveEventId(EVENT_ID), EVENT_ID);
  assert.match(meta.resolveEventId('short'), /^[0-9a-f-]{36}$/);
  assert.equal(crypto.createHash('sha256').update('joe@example.com').digest('hex'), meta.hashEmail('joe@example.com'));
});
