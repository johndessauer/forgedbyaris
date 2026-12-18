// ARIS "Email me this": member-locked send, rate limit, third-party refusal, brand.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const mail = require('../assets/js/aris-email-self');
const operator = require('../assets/js/aris-operator');
const sidekick = require('../assets/js/aris-sidekick');
const { createHandler } = require('../netlify/functions/_Lib/aris-email-self-http');
const { createHandler: operatorHandler } = require('../netlify/functions/_Lib/aris-operator-dispatch');
const { sendMemberEmail, UNCONFIGURED } = require('../netlify/functions/_Lib/ghl-member-email');

const ROOT = path.join(__dirname, '..');
const COACH = fs.readFileSync(path.join(ROOT, 'aris-coach.html'), 'utf8');
const SIDEKICK = fs.readFileSync(path.join(ROOT, 'assets/js/aris-sidekick.js'), 'utf8');
const SIDEKICK_CSS = fs.readFileSync(path.join(ROOT, 'assets/css/aris-sidekick.css'), 'utf8');
const PROMPT = fs.readFileSync(path.join(ROOT, 'netlify/edge-functions/aris-stream.js'), 'utf8');
const PHONE = /\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/;

function memberGate(event) {
  const headers = (event && event.headers) || {};
  const auth = headers.authorization || headers.Authorization || '';
  if (!/^Bearer\s+\S+/.test(auth)) {
    return { response: { statusCode: 401, body: JSON.stringify({ error: 'Please log in again. Nothing was sent.' }) } };
  }
  return { access: { memberId: 'mem_from_token', active: true } };
}

function isolatedStore() {
  const data = new Map();
  return {
    get: async function (key) { return data.has(key) ? data.get(key) : null; },
    set: async function (key, value) { data.set(key, value); },
  };
}

function callEmail(handler, body, auth) {
  return handler({
    httpMethod: 'POST',
    headers: auth === null ? {} : { authorization: auth || 'Bearer tok' },
    body: JSON.stringify(body || {}),
  }).then(function (res) {
    return { status: res.statusCode, body: JSON.parse(res.body || '{}') };
  });
}

test('the account email is the only recipient, even when the client names someone else', async () => {
  const sent = [];
  const lookedUp = [];
  const handler = createHandler({
    enforceMembership: memberGate,
    getMember: async function (id) {
      lookedUp.push(id);
      return { id: id, verified: true, auth: { email: 'Member@Forge.test' } };
    },
    store: isolatedStore(),
    env: {},
    now: function () { return new Date('2026-12-18T15:00:00Z'); },
    sendEmail: async function (message) {
      sent.push(message);
      return { ok: true };
    },
  });

  const missing = await callEmail(handler, { subject: 'Note', text: 'Hello' }, null);
  assert.equal(missing.status, 401);
  assert.equal(lookedUp.length, 0);
  assert.equal(sent.length, 0);

  const res = await callEmail(handler, {
    to: 'victim@evil.test',
    email: 'broker@evil.test',
    recipient: 'seller@evil.test',
    cc: 'agent@evil.test',
    bcc: 'lender@evil.test',
    subject: 'LOI draft',
    text: 'Purchase price $180,000. This is for me to forward.',
    doc_type: 'loi',
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.to, 'member@forge.test');
  assert.equal(res.body.ignoredRecipient, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'member@forge.test');
  assert.equal(JSON.stringify(sent[0]).includes('evil.test'), false);
  assert.equal(lookedUp[0], 'mem_from_token');
  assert.match(sent[0].html, /ARIS/);
  assert.match(sent[0].html, /FORGE/);
  assert.match(sent[0].text, /Purchase price/);
});

test('an unverified account and a missing address do not send', async () => {
  const sent = [];
  function handlerFor(member) {
    return createHandler({
      enforceMembership: memberGate,
      getMember: async function () { return member; },
      store: isolatedStore(),
      env: {},
      sendEmail: async function (message) { sent.push(message); return { ok: true }; },
    });
  }
  const unverified = await callEmail(handlerFor({
    verified: false,
    auth: { email: 'member@forge.test' },
  }), { subject: 'Note', text: 'Hello' });
  assert.equal(unverified.status, 403);
  assert.equal(unverified.body.code, 'email_unverified');
  assert.match(unverified.body.error, /Verify the email/);
  const mirror = await callEmail(handlerFor({
    verified: true,
    auth: { email: 'member@forge.test', emailVerified: false },
  }), { subject: 'Note', text: 'Hello' });
  assert.equal(mirror.status, 403);
  assert.equal(mirror.body.code, 'email_unverified');
  assert.match(mirror.body.error, /Nothing was sent/);
  const empty = await callEmail(handlerFor({ verified: true, auth: {} }), { subject: 'Note', text: 'Hello' });
  assert.equal(empty.status, 403);
  assert.match(empty.body.error, /does not have an email/);
  assert.equal(sent.length, 0);
});

test('rate limit and payload checks stop a send before GHL', async () => {
  const sent = [];
  const handler = createHandler({
    enforceMembership: memberGate,
    getMember: async function () { return { verified: true, auth: { email: 'member@forge.test' } }; },
    store: isolatedStore(),
    env: { ARIS_EMAIL_SELF_HOUR_CAP: '2', ARIS_EMAIL_SELF_DAY_CAP: '4' },
    now: function () { return new Date('2026-12-18T15:00:00Z'); },
    sendEmail: async function () { sent.push(1); return { ok: true }; },
  });
  const badType = await callEmail(handler, { subject: 'Note', text: 'Hello', doc_type: 'blast' });
  assert.equal(badType.status, 400);
  const empty = await callEmail(handler, { subject: 'Note', text: '   ' });
  assert.equal(empty.status, 400);
  assert.match(empty.body.error, /Add the note/);
  const first = await callEmail(handler, { subject: 'Note', text: 'One' });
  const second = await callEmail(handler, { subject: 'Note', text: 'Two' });
  const third = await callEmail(handler, { subject: 'Note', text: 'Three' });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(third.status, 429);
  assert.equal(third.body.code, 'rate_limited');
  assert.match(third.body.error, /Nothing was sent/);
  assert.equal(sent.length, 2);

  const day = mail.assessRate([Date.parse('2026-12-18T10:00:00Z')], new Date('2026-12-18T15:00:00Z'), { hour: 6, day: 1 });
  assert.equal(day.ok, false);
  assert.equal(day.scope, 'day');
});

test('GHL sends only when the FORGE location is configured, and never invents delivery', async () => {
  const calls = [];
  const fetchImpl = async function (url, init) {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    if (String(url).includes('/contacts/upsert')) {
      return { ok: true, status: 200, json: async function () { return { contact: { id: 'contact-1' } }; } };
    }
    return { ok: true, status: 201, json: async function () { return { messageId: 'msg-1' }; } };
  };
  const missing = await sendMemberEmail({ env: {}, fetch: fetchImpl }, {
    to: 'member@forge.test', subject: 'Note', html: '<p>Hi</p>', text: 'Hi',
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, UNCONFIGURED);
  assert.equal(calls.length, 0);

  const handler = createHandler({
    enforceMembership: memberGate,
    getMember: async function () { return { verified: true, auth: { email: 'member@forge.test' } }; },
    store: isolatedStore(),
    env: {},
    fetch: async function () { throw new Error('fetch should not run'); },
    now: function () { return new Date('2026-12-18T16:00:00Z'); },
  });
  const unconfigured = await callEmail(handler, { subject: 'Note', text: 'Hello from ARIS' });
  assert.equal(unconfigured.status, 503);
  assert.match(unconfigured.body.error, /not configured/);
  assert.match(unconfigured.body.error, /Nothing was sent/);

  const rendered = mail.renderEmail({
    subject: 'Lafayette recap',
    text: 'Two duplexes in Lafayette. FORGE Cast value $210,000. Owner phone (574) 555-0199. Kingdom 320 stays out.',
    docType: 'property_recap',
    estimates: true,
  });
  const sent = await sendMemberEmail({
    env: {
      GHL_API_KEY: 'test-key',
      GHL_LOCATION_ID: '3dQD2B6ZsBjZVIrWF8WR',
      ARIS_EMAIL_FROM: 'ARIS <aris@forgedbyaris.com>',
    },
    fetch: fetchImpl,
  }, { to: 'member@forge.test', subject: rendered.subject, html: rendered.html, text: rendered.text });
  assert.equal(sent.ok, true);
  assert.equal(calls[0].body.email, 'member@forge.test');
  assert.equal(calls[0].body.locationId, '3dQD2B6ZsBjZVIrWF8WR');
  assert.equal(calls[0].body.phone, undefined);
  assert.equal(calls[1].body.type, 'Email');
  assert.equal(calls[1].body.emailTo, 'member@forge.test');
  assert.equal(calls[1].body.emailFrom, 'ARIS <aris@forgedbyaris.com>');
  assert.equal(calls[1].body.html, rendered.html);
  assert.match(calls[1].body.message, /Lafayette/);
});

test('the branded note has a FORGE footer with no phone number and a cast disclaimer only when estimates appear', () => {
  const cast = mail.renderEmail({
    subject: 'Deal breakdown',
    docType: 'deal_summary',
    text: 'FORGE Cast comps put the after-repair value at $260,000. Kingdom 320 is not part of this note.',
    estimates: true,
  });
  assert.match(cast.html, /ARIS/);
  assert.match(cast.html, />FORGE</);
  assert.match(cast.html, /estimate, not an appraisal/);
  assert.match(cast.text, /estimate, not an appraisal/);
  assert.equal(/kingdom\s*320/i.test(cast.html), false);
  assert.equal(/kingdom\s*320/i.test(cast.text), false);
  const footer = mail.footerSlice(cast.html);
  assert.match(footer, /support@forgedbyaris.com/);
  assert.match(footer, /forgedbyaris.com/);
  assert.equal(PHONE.test(footer), false);
  assert.equal(PHONE.test(mail.FOOTER_TEXT), false);
  assert.equal(/tel:/i.test(cast.html), false);
  assert.equal(/kingdom\s*320/i.test(footer), false);
  const withPhone = mail.renderEmail({
    subject: 'LOI',
    docType: 'loi',
    text: 'Seller contact on the draft: (574) 555-0148. The FORGE footer stays plain.',
  });
  assert.equal(PHONE.test(mail.footerSlice(withPhone.html)), false);
  assert.match(withPhone.html, /555-0148/);

  const plain = mail.renderEmail({ subject: 'Checklist', docType: 'note', text: 'Walk the property and confirm the rent roll.' });
  assert.equal(/not an appraisal/.test(plain.html), false);
  assert.equal(/not an appraisal/.test(plain.text), false);

  const hostile = mail.validatePayload({
    subject: 'Note',
    html: '<script>alert(1)</script><b>Keep the words</b>',
  });
  assert.match(hostile.payload.text, /Keep the words/);
  assert.equal(hostile.payload.text.includes('<'), false);
  const safe = mail.renderEmail(hostile.payload);
  assert.equal(safe.html.includes('<script>'), false);
  assert.equal(safe.html.includes('<b>'), false);
});

test('operator mode emails the member and refuses a seller, broker, or agent', async () => {
  const sent = [];
  const handler = operatorHandler({
    enforceMembership: memberGate,
    sendSelf: async function (event, payload) {
      const body = JSON.parse(event.body);
      sent.push(payload);
      assert.equal(body.input.to, undefined);
      assert.equal(payload.to, undefined);
      assert.equal(payload.email, undefined);
      assert.equal(payload.recipient, undefined);
      return {
        statusCode: 200,
        body: JSON.stringify({
          ok: true,
          to: 'member@forge.test',
          subject: payload.subject,
          disclaimer: payload.estimates ? mail.CAST_LINE : '',
        }),
      };
    },
  });
  const self = await handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer tok' },
    body: JSON.stringify({
      tool: 'email_self',
      input: {
        audience: 'self',
        doc_type: 'property_recap',
        subject: 'Lafayette properties',
        body: 'Three duplexes in Lafayette. FORGE Cast value about $210,000.',
        estimates: true,
        to: 'seller@evil.test',
      },
    }),
  }).then(function (res) { return { status: res.statusCode, body: JSON.parse(res.body) }; });
  assert.equal(self.body.refused, true);
  assert.equal(self.body.thirdParty, true);
  assert.match(self.body.error, /will not email a seller, broker, agent/);
  assert.match(self.body.error, /email that draft to you/);
  assert.equal(sent.length, 0);

  const seller = operator.refusalFor('email_self', { audience: 'broker', subject: 'Offer', body: 'Hello' });
  assert.equal(seller.thirdParty, true);
  assert.match(seller.error, /I can draft the note here/);
  const blocked = operator.refusalFor('send_email', { address: '1 Main St' });
  assert.equal(blocked.thirdParty, undefined);
  assert.match(blocked.error, /does not send email/);

  const clean = await handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer tok' },
    body: JSON.stringify({
      tool: 'email_self',
      input: {
        audience: 'self',
        doc_type: 'loi',
        subject: 'LOI for 10 Oak',
        body: 'LOI Prep — 10 Oak St\n\nPrice $180,000. FORGE Cast after-repair value $260,000.',
        estimates: true,
      },
    }),
  }).then(function (res) { return JSON.parse(res.body); });
  assert.equal(clean.ok, true);
  assert.equal(clean.emailed, true);
  assert.equal(clean.to, 'member@forge.test');
  assert.match(clean.summary, /Emailed to you/);
  assert.match(clean.disclaimer, /estimate, not an appraisal/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].docType, 'loi');
  assert.equal(JSON.stringify(sent[0]).includes('@'), false);

  const loiCard = operator.renderActionCardHtml(operator.actionCard({
    kind: 'loi',
    title: 'LOI draft ready',
    detail: 'Draft for 10 Oak St is in this chat.',
    navigate: false,
    href: '',
    label: '',
  }));
  assert.match(loiCard, /data-aris-email/);
  assert.match(loiCard, /data-doc-type="loi"/);
  assert.match(loiCard, />Email me</);
});

test('Email me button states are the same on the coach page and the docked sidekick', () => {
  assert.equal(mail.emailButtonState({ state: 'idle' }).label, 'Email me');
  assert.equal(mail.emailButtonState({ state: 'sending' }).label, 'Sending...');
  assert.equal(mail.emailButtonState({ state: 'sending' }).disabled, true);
  assert.equal(mail.emailButtonState({ state: 'sent', email: 'member@forge.test' }).label, 'Sent to member@forge.test');
  assert.match(mail.emailButtonState({ state: 'error', error: 'You can email yourself up to 6 times an hour. Try again later. Nothing was sent.' }).label, /Nothing was sent/);
  const idle = mail.renderEmailButtonHtml({ state: 'idle', docType: 'note' });
  const sending = mail.renderEmailButtonHtml({ state: 'sending' });
  const sent = mail.renderEmailButtonHtml({ state: 'sent', email: 'member@forge.test' });
  const failed = mail.renderEmailButtonHtml({ state: 'error', error: 'Email is not configured on this FORGE environment yet. Nothing was sent.' });
  assert.match(idle, /data-state="idle"/);
  assert.match(idle, />Email me</);
  assert.match(sending, /data-state="sending"/);
  assert.match(sending, /Sending\.\.\./);
  assert.match(sending, /disabled/);
  assert.match(sent, /Sent to member@forge.test/);
  assert.match(failed, /not configured/);

  const button = {
    textContent: '',
    disabled: false,
    attrs: {},
    setAttribute: function (key, value) { this.attrs[key] = value; },
  };
  mail.paintEmailButton(button, { state: 'sending' });
  assert.equal(button.textContent, 'Sending...');
  assert.equal(button.disabled, true);
  mail.paintEmailButton(button, { state: 'sent', email: 'member@forge.test' });
  assert.equal(button.textContent, 'Sent to member@forge.test');
  mail.paintEmailButton(button, { state: 'error', error: 'Could not send' });
  assert.equal(button.disabled, false);
  assert.equal(button.attrs['data-state'], 'error');

  const payload = mail.payloadFromText('Email me that LOI for 10 Oak.', 'loi');
  assert.equal(payload.docType, 'loi');
  assert.equal(payload.to, undefined);
  assert.equal(payload.email, undefined);
  assert.equal(payload.recipient, undefined);

  assert.match(COACH, /\/assets\/js\/aris-email-self\.js/);
  assert.match(COACH, /function attachEmailMe/);
  assert.match(COACH, /function sendEmailMe/);
  assert.match(COACH, /member-verify-email\.js/);
  assert.match(COACH, /attachUnverifiedHelp/);
  assert.match(COACH, /noteEmailResult\(button, data\)/);
  assert.match(COACH, /paintEmailButton\(button, \{ state: 'sending' \}\)/);
  assert.match(COACH, /paintEmailButton\(button, \{ state: 'sent', email: data\.to \}\)/);
  assert.match(COACH, /action\.kind === 'loi'/);
  assert.match(COACH, /data-state="sending"/);
  assert.match(COACH, /data-state="sent"/);
  assert.match(COACH, /data-state="error"/);

  assert.match(SIDEKICK, /function sendEmailControl/);
  assert.match(SIDEKICK, /attachUnverifiedHelp/);
  assert.match(SIDEKICK, /noteEmailResult\(button, data\)/);
  assert.match(SIDEKICK, /\/api\/aris-email-self/);
  assert.match(SIDEKICK, /paintEmailButton\(button, \{ state: 'sending' \}\)/);
  assert.match(SIDEKICK, /paintEmailButton\(button, \{ state: 'sent', email: data\.to \}\)/);
  assert.match(SIDEKICK, /action\.kind === 'loi'/);
  assert.match(SIDEKICK, /refusalFor/);
  assert.match(SIDEKICK_CSS, /data-state="sent"/);
  assert.match(SIDEKICK_CSS, /data-state="sending"/);
  assert.match(SIDEKICK_CSS, /data-state="error"/);

  sidekick.HOST_PAGES.forEach(function (file) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(html, /\/assets\/js\/aris-email-self\.js/, file);
    const emailAt = html.indexOf('/assets/js/aris-email-self.js');
    const operatorAt = html.indexOf('/assets/js/aris-operator.js');
    const sidekickAt = html.indexOf('/assets/js/aris-sidekick.js');
    assert.equal(emailAt < operatorAt && operatorAt < sidekickAt, true, file);
  });

  assert.match(PROMPT, /email_self/);
  assert.match(PROMPT, /email me that LOI/i);
  assert.match(PROMPT, /Lafayette/);
  assert.match(PROMPT, /seller, broker, agent/);
  assert.match(PROMPT, /estimate, not an appraisal/);
  assert.equal(/kingdom\s*320/i.test(PROMPT), false);
  assert.match(operator.tools.find(function (tool) { return tool.name === 'email_self'; }).description, /Never pass to, email, or email_to/);
});
