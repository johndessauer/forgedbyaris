// Self-serve verification link: Memberstack send, cooldown, and the
// Email me / profile surfaces. The ARIS send gate stays closed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const verify = require('../assets/js/member-verify-email');
const sidekick = require('../assets/js/aris-sidekick');

const ROOT = path.join(__dirname, '..');
const COACH = fs.readFileSync(path.join(ROOT, 'aris-coach.html'), 'utf8');
const PROFILE = fs.readFileSync(path.join(ROOT, 'profile.html'), 'utf8');
const SIDEKICK_CSS = fs.readFileSync(path.join(ROOT, 'assets/css/aris-sidekick.css'), 'utf8');
const UNVERIFIED = 'Verify the email on your FORGE account before ARIS can email you. Nothing was sent.';

function control() {
  const attrs = {};
  return {
    attrs: attrs,
    textContent: '',
    disabled: false,
    hidden: false,
    getAttribute: function (key) { return Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : null; },
    setAttribute: function (key, value) { attrs[key] = String(value); },
    removeAttribute: function (key) { delete attrs[key]; },
    addEventListener: function (type, fn) {
      this.listeners = this.listeners || {};
      this.listeners[type] = fn;
    },
  };
}

function profileRoot(button, status) {
  return {
    hidden: true,
    querySelector: function (sel) {
      if (sel === '[data-aris-verify]') return button;
      if (sel === '[data-aris-verify-status]') return status;
      return null;
    },
  };
}

test('only an explicitly unverified member is asked to verify', () => {
  assert.equal(verify.memberNeedsVerification(null), false);
  assert.equal(verify.memberNeedsVerification({}), false);
  assert.equal(verify.memberNeedsVerification({ verified: true, auth: { email: 'member@forge.test' } }), false);
  assert.equal(verify.memberNeedsVerification({ verified: false }), true);
  assert.equal(verify.memberNeedsVerification({ emailVerified: false }), true);
  assert.equal(verify.memberNeedsVerification({ verified: true, auth: { emailVerified: false } }), true);
  assert.equal(verify.accountEmail({ auth: { email: ' Member@Forge.test ' } }), 'Member@Forge.test');
  assert.equal(verify.accountEmail({ auth: { email: 'not-an-email' } }), '');
});

test('Email me unverified errors are recognized and other failures are not', () => {
  assert.equal(verify.isUnverifiedEmailError(UNVERIFIED), true);
  assert.equal(verify.isUnverifiedEmailError({ error: UNVERIFIED, code: 'email_unverified' }), true);
  assert.equal(verify.isUnverifiedEmailError({ code: 'email_unverified' }), true);
  assert.equal(verify.isUnverifiedEmailError({ error: 'Could not send' }), false);
  assert.equal(verify.isUnverifiedEmailError({ error: 'You can email yourself up to 6 times an hour. Try again later. Nothing was sent.' }), false);
  assert.equal(verify.isUnverifiedEmailError(null), false);
});

test('Memberstack success, logout, disabled verification, and send failure each get their own result', () => {
  assert.deepEqual(verify.interpretVerificationResult({ data: { success: true } }, null), {
    ok: true,
    code: 'sent',
    message: '',
  });
  assert.equal(verify.interpretVerificationResult({ data: { success: false } }, null).ok, false);
  assert.equal(verify.interpretVerificationResult(null, null).code, 'send_failed');

  const loggedOut = verify.interpretVerificationResult(null, 'Unauthorized');
  assert.equal(loggedOut.code, 'unauthorized');
  assert.match(loggedOut.message, /Log in again/);

  const disabled = verify.interpretVerificationResult(null, {
    code: 'email-verification-send-failed',
    message: 'Email verification is not enabled',
  });
  assert.equal(disabled.code, 'disabled');
  assert.equal(disabled.message, verify.DISABLED_MESSAGE);

  const off = verify.interpretVerificationResult(null, { code: 'email-verification-disabled', message: '' });
  assert.equal(off.code, 'disabled');

  const passwordless = verify.interpretVerificationResult(null, {
    code: 'email-verification-send-failed',
    message: 'Passwordless authentication is enabled',
  });
  assert.equal(passwordless.code, 'disabled');
  assert.match(passwordless.message, /passwordless/i);

  const rejected = verify.interpretVerificationResult(null, {
    code: 'email-verification-send-failed',
    message: 'Mailbox rejected the message',
  });
  assert.equal(rejected.code, 'send_failed');
  assert.match(rejected.message, /Mailbox rejected/);
});

test('sendMemberVerificationEmail is called with no arguments, then cooled down for a minute', async () => {
  const state = { cooldownUntil: 0 };
  let calls = 0;
  const ms = {
    sendMemberVerificationEmail: function () {
      calls += 1;
      assert.equal(arguments.length, 0);
      assert.equal(this, ms);
      return Promise.resolve({ data: { success: true } });
    },
  };
  const first = await verify.sendVerificationLink(ms, { now: 1_000, state: state });
  const second = await verify.sendVerificationLink(ms, { now: 1_000 + 30_000, state: state });
  assert.equal(first.code, 'sent');
  assert.equal(second.code, 'cooldown');
  assert.equal(calls, 1);
  const later = await verify.sendVerificationLink(ms, { now: 1_000 + verify.COOLDOWN_MS, state: state });
  assert.equal(later.code, 'sent');
  assert.equal(calls, 2);

  const missing = await verify.sendVerificationLink({}, { now: 5_000, state: { cooldownUntil: 0 } });
  assert.equal(missing.code, 'unavailable');
  assert.match(missing.message, /not available/);

  const failed = await verify.sendVerificationLink({
    sendMemberVerificationEmail: function () {
      return Promise.reject({ code: 'email-verification-send-failed', message: 'Email verification is turned off' });
    },
  }, { now: 9_000, state: { cooldownUntil: 0 } });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'disabled');
  assert.match(failed.message, /no link was sent/);
});

test('the button shows a loading state, then confirms the account email', async () => {
  const button = control();
  const status = control();
  const state = { cooldownUntil: 0 };
  let sawLoading = false;
  const ms = {
    sendMemberVerificationEmail: function () {
      sawLoading = button.textContent === 'Sending...'
        && button.attrs['aria-busy'] === 'true'
        && status.textContent === verify.SENDING_MESSAGE;
      return Promise.resolve({ data: { success: true } });
    },
    getCurrentMember: function () {
      return Promise.resolve({ data: { verified: false, auth: { email: 'member@forge.test' } } });
    },
  };
  const idle = verify.renderVerificationButtonHtml({ state: 'idle' });
  assert.match(idle, /type="button"/);
  assert.match(idle, />Send verification link</);
  assert.match(idle, /data-aris-verify/);
  assert.equal(/disabled/.test(idle), false);

  const result = await verify.runVerificationClick(button, status, { memberstack: ms, schedule: false, state: state });
  assert.equal(sawLoading, true);
  assert.equal(result.code, 'sent');
  assert.equal(button.textContent, 'Link sent');
  assert.equal(button.disabled, true);
  assert.equal(button.attrs['data-state'], 'sent');
  assert.equal(status.textContent, 'Verification link sent to member@forge.test. Check your inbox.');
  assert.equal(status.attrs['data-tone'], 'ok');
  assert.equal(status.hidden, false);

  const again = control();
  const againStatus = control();
  await verify.runVerificationClick(again, againStatus, {
    memberstack: {
      sendMemberVerificationEmail: function () { return Promise.reject('Unauthorized'); },
    },
    schedule: false,
    state: { cooldownUntil: 0 },
  });
  assert.equal(again.disabled, false);
  assert.equal(again.attrs['data-state'], 'error');
  assert.equal(again.textContent, 'Send verification link');
  assert.match(againStatus.textContent, /Log in again/);
  assert.equal(againStatus.attrs['data-tone'], 'error');
});

test('the profile prompt is hidden until the signed-in member is unverified', () => {
  const button = control();
  const status = control();
  const root = profileRoot(button, status);
  assert.equal(verify.mountProfilePrompt(root, { verified: true, auth: { email: 'member@forge.test' } }), false);
  assert.equal(root.hidden, true);
  assert.equal(button.attrs['data-bound'], undefined);

  assert.equal(verify.mountProfilePrompt(root, { verified: false, auth: { email: 'member@forge.test' } }), true);
  assert.equal(root.hidden, false);
  assert.equal(button.attrs['data-bound'], '1');
  assert.equal(typeof button.listeners.click, 'function');
  assert.equal(verify.mountProfilePrompt(root, { verified: false, auth: { email: 'member@forge.test' } }), true);
  assert.equal(button.listeners.click, button.listeners.click);
});

test('an unverified Email me error gains a Send verification link button, and other errors do not', () => {
  function element() {
    const el = {
      id: '',
      className: '',
      innerHTML: '',
      children: [],
      attrs: {},
      parentNode: null,
      _button: null,
      _status: null,
      setAttribute: function (key, value) { this.attrs[key] = String(value); },
      getAttribute: function (key) { return Object.prototype.hasOwnProperty.call(this.attrs, key) ? this.attrs[key] : null; },
      removeAttribute: function (key) { delete this.attrs[key]; },
      addEventListener: function (type, fn) {
        this.listeners = this.listeners || {};
        this.listeners[type] = fn;
      },
      appendChild: function (child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild: function (child) {
        this.children = this.children.filter(function (item) { return item !== child; });
        child.parentNode = null;
      },
      querySelector: function (sel) {
        if (this.innerHTML && sel === '[data-aris-verify]' && !this._button) {
          this._button = element();
          this._status = element();
        }
        if (sel === '[data-aris-verify]') return this._button || walk(this, sel);
        if (sel === '[data-aris-verify-status]') return this._status || walk(this, sel);
        if (sel === '[data-aris-verify-prompt]') return walk(this, sel);
        return null;
      },
      closest: function (sel) {
        if (sel === '.aris-email-bar' && this.className === 'aris-email-bar') return this;
        return this.parentNode && this.parentNode.closest ? this.parentNode.closest(sel) : null;
      },
    };
    return el;
  }
  function walk(el, sel) {
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i];
      if (sel === '[data-aris-verify-prompt]' && child.attrs['data-aris-verify-prompt'] !== undefined) return child;
      const nested = walk(child, sel);
      if (nested) return nested;
    }
    return null;
  }

  const doc = { createElement: element };
  const bar = element();
  bar.className = 'aris-email-bar';
  const emailButton = element();
  emailButton.ownerDocument = doc;
  bar.appendChild(emailButton);

  assert.equal(verify.attachUnverifiedHelp(emailButton, { error: 'Could not send' }), false);
  assert.equal(bar.children.length, 1);

  assert.equal(verify.attachUnverifiedHelp(emailButton, { code: 'email_unverified', error: UNVERIFIED }), true);
  assert.equal(bar.children.length, 2);
  const prompt = bar.children[1];
  assert.match(prompt.innerHTML, /Send verification link/);
  assert.match(prompt.innerHTML, /data-aris-verify/);
  assert.equal(verify.attachUnverifiedHelp(emailButton, { error: UNVERIFIED }), true);
  assert.equal(bar.children.length, 2);
  assert.equal(prompt._button.getAttribute('aria-describedby'), emailButton.id);
  assert.equal(prompt._button.getAttribute('data-bound'), '1');

  assert.equal(verify.attachUnverifiedHelp(emailButton, { error: 'Could not send' }), false);
  assert.equal(bar.children.length, 1);
});

test('coach, sidekick, and profile all offer the verification link without bypassing the gate', () => {
  assert.match(COACH, /\/assets\/js\/member-verify-email\.js/);
  assert.match(COACH, /attachUnverifiedHelp/);
  assert.match(COACH, /noteEmailResult\(button, data\)/);
  assert.match(COACH, /\.aris-verify-link/);
  const coachVerify = COACH.indexOf('/assets/js/member-verify-email.js');
  const coachEmail = COACH.indexOf('/assets/js/aris-email-self.js');
  assert.equal(coachVerify < coachEmail, true);

  sidekick.HOST_PAGES.forEach(function (file) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const verifyAt = html.indexOf('/assets/js/member-verify-email.js');
    const emailAt = html.indexOf('/assets/js/aris-email-self.js');
    const sidekickAt = html.indexOf('/assets/js/aris-sidekick.js');
    assert.equal(verifyAt !== -1 && verifyAt < emailAt && emailAt < sidekickAt, true, file);
  });

  assert.match(SIDEKICK_CSS, /\.aris-verify-link/);
  assert.match(SIDEKICK_CSS, /data-state="sent"/);
  assert.match(SIDEKICK_CSS, /focus-visible/);

  assert.match(PROFILE, /id="verify-email-prompt" hidden/);
  assert.match(PROFILE, /Verify email/);
  assert.match(PROFILE, /Send verification link/);
  assert.match(PROFILE, /aria-describedby="verify-email-copy"/);
  assert.match(PROFILE, /mountProfilePrompt\(document\.getElementById\('verify-email-prompt'\), member\)/);
  assert.match(PROFILE, /\/assets\/js\/member-verify-email\.js/);
  const profileScript = PROFILE.indexOf('/assets/js/member-verify-email.js');
  const profileMount = PROFILE.indexOf('mountProfilePrompt');
  assert.equal(profileScript < profileMount, true);

  const http = fs.readFileSync(path.join(ROOT, 'netlify/functions/_Lib/aris-email-self-http.js'), 'utf8');
  assert.match(http, /code: 'email_unverified'/);
  assert.match(http, /Verify the email on your FORGE account before ARIS can email you\. Nothing was sent\./);
  assert.match(http, /if \(emailUnverified\(member\)\)/);
});
