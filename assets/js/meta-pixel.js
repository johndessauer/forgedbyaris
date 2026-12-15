// Shared Meta Pixel for forgedbyaris.com.
// Pages include this file once. It loads fbevents.js, sends one PageView,
// and exposes ForgeMeta for Lead / Schedule. It does not fire Lead on load.
// The publish step replaces the placeholder from META_PIXEL_ID. Do not hardcode an id.
(function (window, document) {
  var PIXEL_ID = '__META_PIXEL_ID__';
  var LEAD_KEY = 'forge_meta_lead';
  var LEAD_NAME = 'The Foundry registration';

  if (window.ForgeMeta && window.ForgeMeta.booted) return;

  function readCookie(name) {
    var parts = ('; ' + (document.cookie || '')).split('; ' + name + '=');
    if (parts.length < 2) return '';
    try { return decodeURIComponent(parts.pop().split(';').shift() || ''); }
    catch (e) { return ''; }
  }

  function fbclid() {
    try { return new URLSearchParams(window.location.search).get('fbclid') || ''; }
    catch (e) { return ''; }
  }

  // Set _fbc before fbevents.js runs so the browser event and CAPI share it.
  function ensureFbc() {
    var existing = readCookie('_fbc');
    if (existing) return existing;
    var click = fbclid();
    if (!click || /[\s"'<>]/.test(click) || click.length > 500) return '';
    var value = 'fb.1.' + Date.now() + '.' + click;
    var expires = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toUTCString();
    document.cookie = '_fbc=' + encodeURIComponent(value) + '; expires=' + expires + '; path=/; SameSite=Lax';
    return value;
  }

  ensureFbc();

  var hadPixel = typeof window.fbq === 'function';
  if (!hadPixel) {
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return;
      n = f.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      };
      if (!f._fbq) f._fbq = n;
      n.push = n;
      n.loaded = !0;
      n.version = '2.0';
      n.queue = [];
      t = b.createElement(e);
      t.async = !0;
      t.src = v;
      s = b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t, s);
    }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('init', PIXEL_ID);
    window.fbq('track', 'PageView');
  }

  function newEventId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  function track(eventName, params, eventId) {
    if (!window.fbq || !eventId) return;
    window.fbq('track', eventName, params || {}, { eventID: eventId });
  }

  function trackLead(eventId, user) {
    // Phone is intentionally omitted. The privacy policy says mobile numbers
    // are not shared with third parties.
    if (user && window.fbq) {
      var ud = {};
      if (user.em) ud.em = String(user.em).trim().toLowerCase();
      if (user.fn) ud.fn = String(user.fn).trim().toLowerCase();
      if (user.ln) ud.ln = String(user.ln).trim().toLowerCase();
      if (ud.em || ud.fn || ud.ln) {
        try { window.fbq('init', PIXEL_ID, ud); } catch (e) {}
      }
    }
    track('Lead', { content_name: LEAD_NAME }, eventId);
  }

  function rememberLead(eventId) {
    try {
      window.sessionStorage.setItem(LEAD_KEY, JSON.stringify({
        eventId: eventId,
        content_name: LEAD_NAME,
      }));
    } catch (e) {}
  }

  // Fires the same event_id again after the redirect. Meta dedups on event_id.
  // Removes the key first so a refresh does not create another Lead.
  function consumePendingLead() {
    var raw = '';
    try { raw = window.sessionStorage.getItem(LEAD_KEY) || ''; } catch (e) { return; }
    if (!raw) return;
    try { window.sessionStorage.removeItem(LEAD_KEY); } catch (e) {}
    var saved;
    try { saved = JSON.parse(raw); } catch (e) { return; }
    if (!saved || !saved.eventId) return;
    track('Lead', { content_name: saved.content_name || LEAD_NAME }, saved.eventId);
  }

  window.ForgeMeta = {
    booted: true,
    pixelId: PIXEL_ID,
    leadName: LEAD_NAME,
    newEventId: newEventId,
    fbclid: fbclid,
    fbp: function () { return readCookie('_fbp'); },
    fbc: function () { return readCookie('_fbc'); },
    track: track,
    trackLead: trackLead,
    rememberLead: rememberLead,
    consumePendingLead: consumePendingLead,
  };
})(window, document);
