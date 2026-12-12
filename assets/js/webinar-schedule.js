/* Public non-FWN live webinar cadence.
 * Tuesdays at 8:00 PM America/Chicago. Tuesday, November 24, 2026 is skipped
 * (Thanksgiving week). Monday, November 30, 2026 was a one-night stand-in for
 * Tuesday, December 1 and is retired: it is not an upcoming session. The next
 * session after November 17 is Tuesday, December 8, 2026 at 8:00 PM CT, then
 * December 15, 22, and 29, and the Tuesday cadence after that. December 1
 * stays off this list.
 *
 * This list is the schedule the homepage banner reads. Registration still
 * pins a single next date with WEBINAR_NEXT_DATE (default: the first date
 * here) and rolls a missing, invalid, ended, or retired pin forward. The
 * banner ignores a pin that is not in this list, or that has already ended,
 * so a stale env date cannot put an expired session, the retired Monday, or
 * a skipped Tuesday back on the public page.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined') root.ForgeWebinarSchedule = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var TIME_ZONE = 'America/Chicago';
  var TIME_LABEL = '8:00 PM CT';
  var START_HOUR = 20;
  var DURATION_MS = 2 * 60 * 60 * 1000;
  // Explicit dates. Do not generate these from "every Tuesday".
  // 2026-11-24 and 2026-12-01 stay skipped. 2026-11-30 is retired.
  var RETIRED = ['2026-11-30'];
  var DATES = [
    '2026-11-17',
    '2026-12-08',
    '2026-12-15',
    '2026-12-22',
    '2026-12-29',
    '2027-01-05',
    '2027-01-12',
    '2027-01-19',
    '2027-01-26',
    '2027-02-02',
    '2027-02-09',
    '2027-02-16',
    '2027-02-23',
    '2027-03-02',
    '2027-03-09',
    '2027-03-16',
    '2027-03-23',
    '2027-03-30',
    '2027-04-06',
    '2027-04-13',
    '2027-04-20',
    '2027-04-27',
    '2027-05-04',
    '2027-05-11',
    '2027-05-18',
    '2027-05-25',
    '2027-06-01',
    '2027-06-08',
    '2027-06-15',
    '2027-06-22',
    '2027-06-29'
  ];

  function weekdayOf(date) {
    return new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  }

  function longDateOf(date) {
    return new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', {
      month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC'
    });
  }

  // 8:00 PM on the calendar date in America/Chicago, as a UTC instant.
  function zonedStart(date) {
    var hh = String(START_HOUR).padStart(2, '0');
    var utcGuess = new Date(date + 'T' + hh + ':00:00Z');
    var fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    function asUtc(instant) {
      var map = {};
      fmt.formatToParts(instant).forEach(function (p) {
        if (p.type !== 'literal') map[p.type] = p.value;
      });
      return Date.UTC(+map.year, +map.month - 1, +map.day, +map.hour, +map.minute, +map.second);
    }
    var offset = asUtc(utcGuess) - utcGuess.getTime();
    var start = new Date(utcGuess.getTime() - offset);
    var offset2 = asUtc(start) - start.getTime();
    if (offset2 !== offset) start = new Date(utcGuess.getTime() - offset2);
    return start;
  }

  function sessions() {
    return DATES.map(function (date) {
      var startsAt = zonedStart(date);
      return {
        date: date,
        weekday: weekdayOf(date),
        longDate: longDateOf(date),
        startsAt: startsAt,
        endsAt: new Date(startsAt.getTime() + DURATION_MS)
      };
    });
  }

  // The session the public banner should name. A registration pin wins only
  // when it is one of the approved dates and that session has not ended.
  function featuredSession(now, pinnedDate) {
    var list = sessions();
    var t = now instanceof Date ? now.getTime() : new Date(now).getTime();
    if (pinnedDate) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].date === pinnedDate && list[i].endsAt.getTime() > t) return list[i];
      }
    }
    for (var j = 0; j < list.length; j++) {
      if (list[j].endsAt.getTime() > t) return list[j];
    }
    return null;
  }

  function isValidDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return false;
    var t = new Date(date + 'T12:00:00Z');
    return !isNaN(t) && t.toISOString().slice(0, 10) === date;
  }

  function formatSession(date, time) {
    return weekdayOf(date) + ', ' + longDateOf(date) + ' at ' + (time || TIME_LABEL);
  }

  // Visible label for the registration pages. An explicit off-list pin is
  // shown as given (WEBINAR_NEXT_DATE). A listed pin is shown only while
  // that session has not ended; otherwise the next approved date is used.
  // Listed sessions are always 8:00 PM CT. There is no "coming up soon".
  function sessionLabel(now, pinnedDate, pinnedTime) {
    var t = now instanceof Date ? now : new Date(now);
    if (RETIRED.indexOf(pinnedDate) !== -1) pinnedDate = '';
    if (pinnedDate && isValidDate(pinnedDate) && DATES.indexOf(pinnedDate) === -1) {
      return formatSession(pinnedDate, pinnedTime || TIME_LABEL);
    }
    var session = featuredSession(t, pinnedDate);
    if (!session) return 'Tuesdays at ' + TIME_LABEL;
    var time = TIME_LABEL;
    if (pinnedDate && session.date === pinnedDate && pinnedTime) time = pinnedTime;
    return formatSession(session.date, time);
  }

  function whenLabel(session) {
    return session.weekday + ', ' + session.longDate + ' at ' + TIME_LABEL;
  }

  // compact is the narrow-screen banner: same session, shorter lead.
  function bannerLead(compact) {
    return compact
      ? 'The Foundry — free live training for non-members'
      : 'The Foundry — a free live training for non-members with John Dessauer';
  }

  function bannerText(now, pinnedDate, compact) {
    var list = sessions();
    var session = featuredSession(now, pinnedDate);
    var name = bannerLead(!!compact);
    if (!session) return name + ', Tuesdays at ' + TIME_LABEL + '.';
    var when = whenLabel(session);
    var t = now instanceof Date ? now.getTime() : new Date(now).getTime();
    if (session.date === list[0].date && t < session.startsAt.getTime()) {
      return name + ' starts ' + when + '.';
    }
    if (t >= session.startsAt.getTime() && t < session.endsAt.getTime()) {
      return name + ' is live: ' + when + '.';
    }
    return name + '. Next session: ' + when + '.';
  }

  return {
    TIME_ZONE: TIME_ZONE,
    TIME_LABEL: TIME_LABEL,
    DATES: DATES.slice(),
    RETIRED: RETIRED.slice(),
    FIRST_DATE: DATES[0],
    sessions: sessions,
    featuredSession: featuredSession,
    bannerText: bannerText,
    sessionLabel: sessionLabel,
    weekdayOf: weekdayOf
  };
});

// Registration pages include this file. Fill [data-session-label] from the
// schedule immediately, then reconcile with GET /api/webinar-register so an
// env pin (WEBINAR_NEXT_DATE / WEBINAR_NEXT_TIME) still wins when it should.
if (typeof document !== 'undefined' && document.querySelector) {
  function paintWebinarSessionLabels(info) {
    var api = window.ForgeWebinarSchedule;
    var nodes = document.querySelectorAll('[data-session-label]');
    if (!nodes.length || !api) return;
    var label = api.sessionLabel(new Date(), info && info.date, info && info.time);
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = label;
  }
  function bootWebinarSessionLabels() {
    if (!document.querySelector('[data-session-label]')) return;
    paintWebinarSessionLabels(null);
    if (typeof fetch !== 'function') return;
    fetch('/api/webinar-register').then(function (r) { return r.json(); }).then(function (info) {
      paintWebinarSessionLabels(info);
    }).catch(function () {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootWebinarSessionLabels);
  else bootWebinarSessionLabels();
}
