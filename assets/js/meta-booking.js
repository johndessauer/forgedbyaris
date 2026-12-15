// Listens for a confirmed GoHighLevel calendar booking inside the /book iframe.
// The widget posts ["msgsndr-booking-complete", { calendarId }] only after
// the appointment is confirmed. Date clicks do not send that message.
// There is no server hook for bookings, so this is browser-only.
(function (window) {
  var ROOTS = ['leadconnectorhq.com', 'msgsndr.com', 'gohighlevel.com'];

  function allowedOrigin(origin) {
    var url;
    try { url = new URL(origin); } catch (e) { return false; }
    if (url.protocol !== 'https:') return false;
    var host = url.hostname.toLowerCase();
    for (var i = 0; i < ROOTS.length; i++) {
      var root = ROOTS[i];
      if (host === root || host.slice(-(root.length + 1)) === '.' + root) return true;
    }
    return false;
  }

  function isBookingComplete(data) {
    return Array.isArray(data) && data[0] === 'msgsndr-booking-complete';
  }

  var fired = false;
  window.addEventListener('message', function (event) {
    if (fired) return;
    if (!allowedOrigin(event.origin)) return;
    if (!isBookingComplete(event.data)) return;
    var meta = window.ForgeMeta;
    if (!meta || !meta.track || !meta.newEventId) return;
    fired = true;
    meta.track('Schedule', { content_name: 'Book a call' }, meta.newEventId());
  });
})(window);
