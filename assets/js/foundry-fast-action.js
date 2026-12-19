/* Foundry 24-hour fast-action bonus.
 * Deadline is Wednesday, December 23, 2026 at 8:00 PM Central Time.
 * December is Central Standard Time (UTC-6), so that instant is
 * 2026-12-24T02:00:00Z. The countdown uses this absolute instant and
 * never renders a negative unit. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined' && root) root.ForgeFoundryFastAction = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var DEADLINE_ISO = '2026-12-24T02:00:00Z';
  var DEADLINE_MS = Date.parse(DEADLINE_ISO);
  var UNITS = ['days', 'hours', 'minutes', 'seconds'];

  function sanitizeSource(value) {
    if (value == null) return '';
    return String(value).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64);
  }

  function isFoundrySource(value) {
    return sanitizeSource(value) === 'foundry';
  }

  function pad2(value) {
    var n = Math.floor(Number(value));
    if (!isFinite(n) || n < 0) n = 0;
    var text = String(n);
    return text.length < 2 ? '0' + text : text;
  }

  function remaining(nowMs, deadlineMs) {
    var now = Number(nowMs);
    var deadline = Number(deadlineMs);
    var zero = { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: 0 };
    if (!isFinite(now) || !isFinite(deadline)) return zero;
    var ms = deadline - now;
    if (ms <= 0) return zero;
    var totalSeconds = Math.floor(ms / 1000);
    return {
      expired: false,
      days: Math.floor(totalSeconds / 86400),
      hours: Math.floor((totalSeconds % 86400) / 3600),
      minutes: Math.floor((totalSeconds % 3600) / 60),
      seconds: totalSeconds % 60,
      totalMs: ms
    };
  }

  function formatParts(parts) {
    return {
      days: pad2(parts && parts.days),
      hours: pad2(parts && parts.hours),
      minutes: pad2(parts && parts.minutes),
      seconds: pad2(parts && parts.seconds)
    };
  }

  function memberRecord(payload) {
    if (!payload || typeof payload !== 'object') return null;
    if (payload.webinar && typeof payload.webinar === 'object') return payload;
    var data = payload.data;
    if (data && typeof data === 'object') {
      if (data.webinar && typeof data.webinar === 'object') return data;
      if (data.data && data.data.webinar && typeof data.data.webinar === 'object') return data.data;
    }
    return null;
  }

  function shouldShowBookingPrompt(input) {
    var src = input && input.src;
    if (isFoundrySource(src)) return true;
    var record = memberRecord(input && (input.memberJson != null ? input.memberJson : input.memberPayload));
    var webinar = record && record.webinar;
    return !!(webinar && isFoundrySource(webinar.lead_source));
  }

  function deadlineFromRoot(root) {
    var raw = root && root.getAttribute ? root.getAttribute('data-deadline') : '';
    var parsed = Date.parse(raw || '');
    return isFinite(parsed) ? parsed : DEADLINE_MS;
  }

  function applyCountdown(doc, nowMs) {
    if (!doc || !doc.getElementById) return null;
    var root = doc.getElementById('fast-action-countdown');
    if (!root) return null;
    var parts = remaining(nowMs, deadlineFromRoot(root));
    var labels = formatParts(parts);
    for (var i = 0; i < UNITS.length; i++) {
      var el = root.querySelector('[data-countdown="' + UNITS[i] + '"]');
      if (!el) continue;
      el.textContent = labels[UNITS[i]];
    }
    var expiredEl = doc.getElementById('fast-action-expired');
    if (parts.expired) {
      root.hidden = true;
      if (expiredEl) expiredEl.hidden = false;
    } else {
      root.hidden = false;
      if (expiredEl) expiredEl.hidden = true;
    }
    // Card callouts and the plan coaching block share this close.
    // The countdown and these offers hide together; the closed line shows.
    syncFastActionOffers(doc, parts.expired);
    return parts;
  }

  function syncFastActionOffers(doc, expired) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    var nodes = doc.querySelectorAll('[data-fast-action-offer]');
    for (var i = 0; i < nodes.length; i++) nodes[i].hidden = !!expired;
  }

  return {
    DEADLINE_ISO: DEADLINE_ISO,
    DEADLINE_MS: DEADLINE_MS,
    sanitizeSource: sanitizeSource,
    isFoundrySource: isFoundrySource,
    pad2: pad2,
    remaining: remaining,
    formatParts: formatParts,
    shouldShowBookingPrompt: shouldShowBookingPrompt,
    applyCountdown: applyCountdown
  };
});

(function () {
  if (typeof document === 'undefined') return;
  var api = typeof globalThis !== 'undefined' ? globalThis.ForgeFoundryFastAction : null;
  if (!api) return;

  function bootCountdown() {
    var root = document.getElementById('fast-action-countdown');
    if (!root || root.getAttribute('data-countdown-started') === '1') return;
    root.setAttribute('data-countdown-started', '1');
    function tick() {
      var parts = api.applyCountdown(document, Date.now());
      return !!(parts && parts.expired);
    }
    if (tick()) return;
    var timer = setInterval(function () {
      if (tick()) clearInterval(timer);
    }, 1000);
  }

  function showBooking(section) {
    section.hidden = false;
  }

  function waitForMemberstack(win, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var start = Date.now();
      (function check() {
        var ms = win.$memberstackDom;
        if (ms && typeof ms.getMemberJSON === 'function') return resolve(ms);
        if (Date.now() - start > timeoutMs) return reject(new Error('memberstack'));
        setTimeout(check, 50);
      })();
    });
  }

  function bootBookingPrompt() {
    var section = document.getElementById('foundry-booking');
    if (!section || section.getAttribute('data-foundry-booking-started') === '1') return;
    section.setAttribute('data-foundry-booking-started', '1');
    var params;
    try { params = new URLSearchParams(window.location.search || ''); }
    catch (err) { params = { get: function () { return ''; } }; }
    if (api.shouldShowBookingPrompt({ src: params.get('src') })) {
      showBooking(section);
      return;
    }
    waitForMemberstack(window, 4000).then(function (memberstack) {
      return memberstack.getMemberJSON();
    }).then(function (payload) {
      if (api.shouldShowBookingPrompt({ memberJson: payload })) showBooking(section);
    }).catch(function () {});
  }

  function boot() {
    bootCountdown();
    bootBookingPrompt();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
