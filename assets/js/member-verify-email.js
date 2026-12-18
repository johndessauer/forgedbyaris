// Self-serve FORGE email verification.
//
// Memberstack v2 DOM (window.$memberstackDom):
//   sendMemberVerificationEmail()
//     - no arguments
//     - resolves { data: { success: true } }
//     - a link already sent in the last minute still resolves success
//       and does not send another
//     - logged out: rejects with the string "Unauthorized"
//     - send failed, including verification turned off: rejects with
//       { code: "email-verification-send-failed", message }
//
// This does not verify the member. ARIS email still refuses until
// Memberstack reports the account email as verified.

(function (root, factory) {
  var existing = root && root.ForgeMemberVerify;
  if (existing && typeof existing.sendVerificationLink === 'function') {
    if (typeof module === 'object' && module.exports) module.exports = existing;
    return;
  }
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ForgeMemberVerify = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var COOLDOWN_MS = 60 * 1000;
  var UNVERIFIED_MESSAGE = /verify the email on your forge account/i;
  var DISABLED_MESSAGE = 'Email verification is turned off for FORGE right now, so no link was sent. Email support@forgedbyaris.com and we will confirm your address.';
  var PASSWORDLESS_MESSAGE = 'Verification email is unavailable because passwordless login is on. Email support@forgedbyaris.com and we will confirm your address. Nothing was sent.';
  var GENERIC_FAIL_MESSAGE = 'FORGE could not send the verification link. Nothing was sent. Try again in a minute.';
  var UNAUTHORIZED_MESSAGE = 'Log in again, then send the verification link. Nothing was sent.';
  var UNAVAILABLE_MESSAGE = 'Email verification is not available right now. Refresh the page and try again. Nothing was sent.';
  var SENDING_MESSAGE = 'Sending the verification link...';

  var sharedState = { cooldownUntil: 0 };

  function stateBag(options) {
    var bag = options && options.state ? options.state : sharedState;
    if (typeof bag.cooldownUntil !== 'number') bag.cooldownUntil = 0;
    return bag;
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function clean(value, max) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max || 180);
  }

  function memberNeedsVerification(member) {
    if (!member || typeof member !== 'object') return false;
    if (member.verified === false) return true;
    if (member.emailVerified === false) return true;
    if (member.auth && member.auth.emailVerified === false) return true;
    return false;
  }

  function accountEmail(member) {
    if (!member || typeof member !== 'object') return '';
    var raw = (member.auth && member.auth.email) || member.email || '';
    var email = clean(raw, 180);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
    return email;
  }

  function isUnverifiedEmailError(source) {
    if (source == null || source === false) return false;
    if (typeof source === 'string') return UNVERIFIED_MESSAGE.test(source);
    if (typeof source !== 'object') return false;
    var code = String(source.code || source.errorCode || '');
    if (code === 'email_unverified' || code === 'email-unverified') return true;
    var message = source.error || source.message || '';
    return UNVERIFIED_MESSAGE.test(String(message));
  }

  function errorParts(error) {
    if (error == null) return { code: '', message: '' };
    if (typeof error === 'string') return { code: '', message: error };
    var nested = error.message && typeof error.message === 'object' ? error.message : null;
    var message = nested ? (nested.message || '') : (error.message || error.error || '');
    return {
      code: String(error.code || error.errorCode || (nested && nested.code) || ''),
      message: String(message || ''),
    };
  }

  function verificationDisabled(parts) {
    var code = parts.code.toLowerCase();
    var message = parts.message.toLowerCase();
    if (/passwordless/.test(message)) return 'passwordless';
    if (/disabled|not-enabled|not_enabled|turned-off|turned_off/.test(code)) return 'disabled';
    if (/disabled|not enabled|turned off/.test(message)) return 'disabled';
    return '';
  }

  function safeDetail(message, fallback) {
    var text = clean(message, 180);
    if (!text || /[<>]/.test(text)) return fallback;
    return text;
  }

  function interpretVerificationResult(result, error) {
    if (error) {
      var parts = errorParts(error);
      var unauthorized = error === 'Unauthorized'
        || parts.code === 'login-required'
        || /^unauthorized$/i.test(parts.message.trim());
      if (unauthorized) return { ok: false, code: 'unauthorized', message: UNAUTHORIZED_MESSAGE };
      var disabled = verificationDisabled(parts);
      if (disabled === 'passwordless') return { ok: false, code: 'disabled', message: PASSWORDLESS_MESSAGE };
      if (disabled === 'disabled') return { ok: false, code: 'disabled', message: DISABLED_MESSAGE };
      if (parts.code === 'email-verification-send-failed' || parts.message) {
        return { ok: false, code: 'send_failed', message: safeDetail(parts.message, GENERIC_FAIL_MESSAGE) };
      }
      return { ok: false, code: 'send_failed', message: GENERIC_FAIL_MESSAGE };
    }
    var data = result && result.data && typeof result.data === 'object' ? result.data : result;
    if (data && data.success === true) return { ok: true, code: 'sent', message: '' };
    return { ok: false, code: 'send_failed', message: GENERIC_FAIL_MESSAGE };
  }

  function sentMessage(email) {
    var where = email ? email : 'the email on your FORGE account';
    return 'Verification link sent to ' + where + '. Check your inbox.';
  }

  function cooldownMessage(email) {
    var where = email ? email : 'the email on your FORGE account';
    return 'A verification link was just sent to ' + where + '. Check your inbox, then wait a minute before sending another.';
  }

  function resetCooldown() {
    sharedState.cooldownUntil = 0;
  }

  function currentMemberstack(explicit) {
    if (explicit) return explicit;
    var g = typeof globalThis !== 'undefined' ? globalThis : {};
    return g.$memberstackDom || null;
  }

  function sendVerificationLink(memberstack, options) {
    var opts = options || {};
    var bag = stateBag(opts);
    var now = typeof opts.now === 'number' ? opts.now : Date.now();
    if (now < bag.cooldownUntil) {
      return Promise.resolve({ ok: true, code: 'cooldown', message: '' });
    }
    var ms = currentMemberstack(memberstack);
    if (!ms || typeof ms.sendMemberVerificationEmail !== 'function') {
      return Promise.resolve({ ok: false, code: 'unavailable', message: UNAVAILABLE_MESSAGE });
    }
    return Promise.resolve()
      .then(function () { return ms.sendMemberVerificationEmail(); })
      .then(function (result) {
        var interpreted = interpretVerificationResult(result, null);
        if (interpreted.ok) bag.cooldownUntil = now + COOLDOWN_MS;
        return interpreted;
      })
      .catch(function (error) {
        return interpretVerificationResult(null, error);
      });
  }

  function lookupAccountEmail(memberstack) {
    var ms = currentMemberstack(memberstack);
    if (!ms || typeof ms.getCurrentMember !== 'function') return Promise.resolve('');
    return Promise.resolve()
      .then(function () { return ms.getCurrentMember(); })
      .then(function (res) {
        var member = res && Object.prototype.hasOwnProperty.call(res, 'data') ? res.data : res;
        return accountEmail(member);
      })
      .catch(function () { return ''; });
  }

  function verificationButtonState(state) {
    var src = state || {};
    var mode = src.state || 'idle';
    if (mode !== 'sending' && mode !== 'sent' && mode !== 'error') mode = 'idle';
    var label = mode === 'sending' ? 'Sending...'
      : mode === 'sent' ? 'Link sent'
      : 'Send verification link';
    return {
      state: mode,
      label: label,
      disabled: mode === 'sending' || mode === 'sent',
      busy: mode === 'sending',
    };
  }

  function renderVerificationButtonHtml(state) {
    var painted = verificationButtonState(state);
    return '<button type="button" class="aris-verify-link" data-aris-verify data-state="' + esc(painted.state) + '"'
      + (painted.disabled ? ' disabled' : '')
      + ' aria-busy="' + (painted.busy ? 'true' : 'false') + '"'
      + '>' + esc(painted.label) + '</button>';
  }

  function paintVerificationButton(button, state) {
    if (!button) return null;
    var painted = verificationButtonState(state);
    button.textContent = painted.label;
    if (typeof button.setAttribute === 'function') {
      button.setAttribute('data-state', painted.state);
      button.setAttribute('aria-busy', painted.busy ? 'true' : 'false');
    }
    button.disabled = painted.disabled;
    return painted;
  }

  function paintStatus(el, message, tone) {
    if (!el) return;
    var text = clean(message, 280);
    el.textContent = text;
    if (!text) {
      if (typeof el.setAttribute === 'function') el.setAttribute('hidden', '');
      el.hidden = true;
      if (typeof el.removeAttribute === 'function') el.removeAttribute('data-tone');
      return;
    }
    el.hidden = false;
    if (typeof el.removeAttribute === 'function') el.removeAttribute('hidden');
    if (typeof el.setAttribute === 'function') el.setAttribute('data-tone', tone || 'ok');
  }

  function renderInlinePromptHtml() {
    return renderVerificationButtonHtml({ state: 'idle' })
      + '<p class="aris-verify-status" data-aris-verify-status role="status" aria-live="polite" hidden></p>';
  }

  function scheduleReenable(button, bag) {
    var target = bag || sharedState;
    var wait = Math.max(0, target.cooldownUntil - Date.now());
    var timer = setTimeout(function () {
      if (!button || typeof button.getAttribute !== 'function') return;
      if (button.getAttribute('data-state') !== 'sent') return;
      paintVerificationButton(button, { state: 'idle' });
    }, wait);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return timer;
  }

  function applyVerificationResult(button, statusEl, result, email, opts) {
    if (result && result.ok) {
      paintVerificationButton(button, { state: 'sent' });
      paintStatus(statusEl, result.code === 'cooldown' ? cooldownMessage(email) : sentMessage(email), 'ok');
      if (!opts || opts.schedule !== false) scheduleReenable(button, stateBag(opts));
      return result;
    }
    paintVerificationButton(button, { state: 'error' });
    paintStatus(statusEl, (result && result.message) || GENERIC_FAIL_MESSAGE, 'error');
    return result;
  }

  function runVerificationClick(button, statusEl, opts) {
    if (!button || button.disabled || (typeof button.getAttribute === 'function' && button.getAttribute('data-state') === 'sending')) {
      return Promise.resolve(null);
    }
    var options = opts || {};
    paintVerificationButton(button, { state: 'sending' });
    paintStatus(statusEl, SENDING_MESSAGE, 'pending');
    var memberstack = currentMemberstack(options.memberstack);
    var known = options.email || '';
    return sendVerificationLink(memberstack, options).then(function (result) {
      var emailPromise = known ? Promise.resolve(known) : lookupAccountEmail(memberstack);
      return emailPromise.then(function (email) {
        return applyVerificationResult(button, statusEl, result, email, options);
      });
    }).catch(function () {
      return applyVerificationResult(button, statusEl, { ok: false, code: 'send_failed', message: GENERIC_FAIL_MESSAGE }, known, options);
    });
  }

  function bindVerificationButton(button, statusEl, opts) {
    if (!button || typeof button.addEventListener !== 'function') return false;
    if (typeof button.getAttribute === 'function' && button.getAttribute('data-bound') === '1') return false;
    if (typeof button.setAttribute === 'function') button.setAttribute('data-bound', '1');
    var options = opts || {};
    var bag = stateBag(options);
    if (Date.now() < bag.cooldownUntil) {
      paintVerificationButton(button, { state: 'sent' });
      paintStatus(statusEl, cooldownMessage(options.email || ''), 'ok');
      scheduleReenable(button, bag);
    }
    button.addEventListener('click', function () {
      runVerificationClick(button, statusEl, options);
    });
    return true;
  }

  function promptHost(button) {
    if (!button || !button.parentNode) return null;
    if (typeof button.closest === 'function') {
      var bar = button.closest('.aris-email-bar');
      if (bar) return bar;
    }
    return button.parentNode;
  }

  function attachUnverifiedHelp(button, payload) {
    var host = promptHost(button);
    if (!host) return false;
    var doc = button.ownerDocument || (typeof document !== 'undefined' ? document : null);
    var existing = typeof host.querySelector === 'function' ? host.querySelector('[data-aris-verify-prompt]') : null;
    if (!isUnverifiedEmailError(payload)) {
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      return false;
    }
    if (existing) return true;
    if (!doc || typeof doc.createElement !== 'function') return false;
    if (!button.id) button.id = 'aris-email-unverified-' + Math.random().toString(36).slice(2, 8);
    var prompt = doc.createElement('div');
    prompt.className = 'aris-verify-prompt';
    prompt.setAttribute('data-aris-verify-prompt', '');
    prompt.innerHTML = renderInlinePromptHtml();
    host.appendChild(prompt);
    var verifyButton = prompt.querySelector('[data-aris-verify]');
    var status = prompt.querySelector('[data-aris-verify-status]');
    if (verifyButton) {
      verifyButton.setAttribute('aria-describedby', button.id);
      bindVerificationButton(verifyButton, status, {});
    }
    return true;
  }

  function mountProfilePrompt(root, member) {
    if (!root) return false;
    if (!memberNeedsVerification(member)) {
      root.hidden = true;
      return false;
    }
    root.hidden = false;
    var button = typeof root.querySelector === 'function' ? root.querySelector('[data-aris-verify]') : null;
    var status = typeof root.querySelector === 'function' ? root.querySelector('[data-aris-verify-status]') : null;
    bindVerificationButton(button, status, { email: accountEmail(member) });
    return true;
  }

  return {
    COOLDOWN_MS: COOLDOWN_MS,
    DISABLED_MESSAGE: DISABLED_MESSAGE,
    PASSWORDLESS_MESSAGE: PASSWORDLESS_MESSAGE,
    GENERIC_FAIL_MESSAGE: GENERIC_FAIL_MESSAGE,
    UNAUTHORIZED_MESSAGE: UNAUTHORIZED_MESSAGE,
    UNAVAILABLE_MESSAGE: UNAVAILABLE_MESSAGE,
    SENDING_MESSAGE: SENDING_MESSAGE,
    memberNeedsVerification: memberNeedsVerification,
    accountEmail: accountEmail,
    isUnverifiedEmailError: isUnverifiedEmailError,
    interpretVerificationResult: interpretVerificationResult,
    sentMessage: sentMessage,
    cooldownMessage: cooldownMessage,
    resetCooldown: resetCooldown,
    sendVerificationLink: sendVerificationLink,
    verificationButtonState: verificationButtonState,
    renderVerificationButtonHtml: renderVerificationButtonHtml,
    paintVerificationButton: paintVerificationButton,
    renderInlinePromptHtml: renderInlinePromptHtml,
    attachUnverifiedHelp: attachUnverifiedHelp,
    mountProfilePrompt: mountProfilePrompt,
    bindVerificationButton: bindVerificationButton,
    runVerificationClick: runVerificationClick,
  };
});
