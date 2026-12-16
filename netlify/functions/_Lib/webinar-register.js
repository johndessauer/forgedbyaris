// FORGE weekly live webinar registration. Not FWN.
//
// POST /api/webinar-register  { firstName, lastName, email, phone, smsConsent, src, ref,
//   rep, eventId, fbp, fbc, fbclid, eventSourceUrl, utm_source, utm_medium,
//   utm_campaign, utm_content, utm_term }
// Upserts the contact into FORGE GHL (GHL_LOCATION_ID, the FORGE location only)
// without a tags field, then adds registration tags with POST /contacts/{id}/tags
// so existing tags are kept. Members and
// non-members both land on /webinar/registered?date=<YYYY-MM-DD>. The
// browser is not sent to the live session. Nothing is sent to the registrant
// from here; confirmation and the session link live in a GHL workflow.
//
// Env vars:
//   GHL_API_KEY, GHL_LOCATION_ID   already set for memberstack-webhook.js
//   WEBINAR_JOIN_URL               official Meet link for /webinar/join only; registration does not use it
//   WEBINAR_NEXT_DATE              YYYY-MM-DD of the next live session (default: first date in assets/js/webinar-schedule.js)
//   WEBINAR_NEXT_TIME              display time of the next session (default "8:00 PM CT")
//   META_PIXEL_ID                  numeric pixel id. Unset or invalid: the fallback in meta-pixel-id.js.
//   META_CAPI_ACCESS_TOKEN         Conversions API token for that pixel. Missing: skip CAPI.
//   META_TEST_EVENT_CODE           optional Events Manager test code. Omit in production.
//
// The public cadence (Tuesdays at 8:00 PM America/Chicago; next session
// Tuesday, December 8, 2026) lives in assets/js/webinar-schedule.js. Monday,
// November 30, 2026 is retired and is not tagged or shown. This handler pins
// one date for tagging and rolls a missing, invalid, ended, or retired pin
// forward. GET /api/webinar-register returns { date, time, weekday, label }
// and the pages render the label, e.g. "Tuesday, December 8, 2026 at 8:00 PM CT".
//
// Tags: forge-webinar-reg, webinar-<date>, src-<src>, plus sms-consent when
// the box is checked. A checked box also writes a contact note after the
// tags, recording the consent version, page, IP, phone, and the exact text.
// A failed note is logged and does not fail registration. An unchecked box
// adds no sms-consent tag and no note, removes nothing, and never changes
// DND. There is no session-date custom field. fwn-virtual / fwn-raleigh are
// rejected so FWN stays on /fwn/. ?src= is kept as the source
// forge-webinar:<src> and the tag src-<src> (for example src=joshua-tree).

const https = require('https');
const { json, preflight } = require('./http');
const schedule = require('../../../assets/js/webinar-schedule');
const { upsertThenAddTags } = require('./ghl-contact');
const meta = require('./meta-capi');

const DEFAULT_DATE = schedule.FIRST_DATE;
const DEFAULT_TIME = schedule.TIME_LABEL;

// Existing FORGE members are not re-tagged as webinar registrants. The
// memberstack-webhook.js upsert gives every paying member both 'member' and
// 'paying-member'; either one counts. GHL stores tags lowercase. A member
// who checks the SMS box still receives the sms-consent tag (added, never
// replacing existing tags) and the proof note. A member who leaves it
// unchecked gets no GHL write.
const MEMBER_TAGS = ['paying-member', 'member'];
const FWN_LEAD_SOURCES = new Set(['fwn-virtual', 'fwn-raleigh']);
const SMS_CONSENT_PAGE = 'https://forgedbyaris.com/webinar/register';
const SMS_CONSENT_TEXT =
  'I agree to receive marketing and reminder text messages from FORGE / Dessauer Group II LLC at the phone number provided, including messages sent using automated technology. Consent is not a condition of purchase. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out or HELP for help. See our Privacy Policy and Terms.';
const SMS_CONSENT_VERSION = 'sms-v2-2026-12';

// The Foundry: 2027 Real Estate Investor Planning Edition. A special two-hour Foundry on Tuesday,
// December 29, 2026, 7:00 PM to 9:00 PM CT, registered at /plan2027 (the page
// sends event: 'plan2027'). It replaces the regular Dec 29 Foundry and uses the
// same webinar-<date> tag and the same registration tags. Differences from the
// regular page:
//   - The date is fixed to PLAN2027_DATE (not the rolling pin), and only while
//     that session has not ended. After it ends the registration is a plain
//     regular-page registration for the next session.
//   - FORGE members are welcome. A member is not skipped: they get
//     webinar-<date> and plan2027-member (not forge-webinar-reg) so the
//     confirmation workflow can reach them.
//   - Non-members also get plan2027-reg.
//   - The SMS consent note records the /plan2027 page.
const PLAN2027_EVENT = 'plan2027';
const PLAN2027_DATE = '2026-12-29';
const PLAN2027_PAGE = 'https://forgedbyaris.com/plan2027';
const PLAN2027_HOLDING = '/webinar/plan2027-registered';

function planEvent(body, now = new Date()) {
  if (!body || String(body.event || '').toLowerCase() !== PLAN2027_EVENT) return false;
  const s = schedule.featuredSession(now, PLAN2027_DATE);
  return !!s && s.date === PLAN2027_DATE;
}

function sanitize(v) {
  if (v == null) return '';
  return String(v).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64);
}

// UTM values use the same tag alphabet as src/ref/rep. Tags are added, never
// a replacement of the contact's existing tags. GHL attributionSource is not
// sent: upserting it would overwrite attribution GHL already stored.
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

function utmFrom(body) {
  const utm = {};
  const tags = [];
  const source = body || {};
  for (const key of UTM_KEYS) {
    const clean = sanitize(source[key]);
    if (!clean) continue;
    utm[key] = clean;
    tags.push(key.replace(/_/g, '-') + '-' + clean);
  }
  return { utm, tags };
}

function cleanName(v) {
  return String(v || '').replace(/[<>]/g, '').trim().slice(0, 80);
}

function normalizePhone(v) {
  const digits = String(v || '').replace(/\D/g, '');
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits[0] === '1') return '+' + digits;
  return '';
}

function isEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || ''));
}

function webinarDate(env, now = new Date()) {
  const d = String(env.WEBINAR_NEXT_DATE || '').trim() || DEFAULT_DATE;
  // Rolling: a missing, invalid, already-ended, or retired pin falls forward
  // to the next approved session in assets/js/webinar-schedule.js, so a stale
  // env date never tags registrants into a past, skipped, or retired session.
  const next = schedule.featuredSession(now, '');
  const fallback = next ? next.date : DEFAULT_DATE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return fallback;
  const t = new Date(d + 'T12:00:00Z');
  if (isNaN(t) || t.toISOString().slice(0, 10) !== d) return fallback;
  if (schedule.RETIRED.indexOf(d) !== -1) return fallback;
  const resolved = schedule.featuredSession(now, d).date === d || schedule.DATES.indexOf(d) === -1 ? d : fallback;
  return skipSpecialEdition(resolved, now);
}

// Dec 29, 2026 is The Foundry: 2027 Real Estate Investor Planning Edition, registered only at
// /plan2027 (event: 'plan2027'). The regular Foundry has no Dec 29 session; its next session
// after Dec 22 is Tuesday, Jan 5, 2027. So the regular page and regular registrations skip
// Dec 29 once the Dec 22 session has ended. From Jan 5, 2027 the skip does nothing.
const SPECIAL_EDITION_SKIP = { '2026-12-29': '2026-12-22' };

function skipSpecialEdition(date, now = new Date()) {
  const prev = SPECIAL_EDITION_SKIP[date];
  if (!prev) return date;
  const prevSession = schedule.sessions().find((x) => x.date === prev);
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (prevSession && t < prevSession.endsAt.getTime()) return date;
  const after = schedule.sessions().find((x) => x.date > date);
  return after ? after.date : date;
}

function webinarTime(env) {
  const t = String(env.WEBINAR_NEXT_TIME || '').replace(/[<>]/g, '').trim().slice(0, 40);
  return t || DEFAULT_TIME;
}

// Weekday and long date are computed from the YYYY-MM-DD in UTC, so the
// calendar day never shifts with the server's timezone.
function sessionInfo(env, now = new Date()) {
  const date = webinarDate(env, now);
  const time = webinarTime(env);
  const d = new Date(date + 'T12:00:00Z');
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const longDate = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return { date, time, weekday, label: `${weekday}, ${longDate} at ${time}` };
}

function validate(body, env, now = new Date()) {
  const plan = planEvent(body, now);
  const errors = [];
  const firstName = cleanName(body.firstName);
  const lastName = cleanName(body.lastName);
  const email = String(body.email || '').trim().toLowerCase();
  const phone = normalizePhone(body.phone);
  const smsConsent = body.smsConsent === true || body.smsConsent === 'true';
  const src = sanitize(body.src);
  const ref = sanitize(body.ref);
  const rep = sanitize(body.rep);

  if (!firstName) errors.push('firstName required');
  if (!isEmail(email)) errors.push('valid email required');
  if (!phone) errors.push('valid US phone required');
  if (!src) errors.push('src required');
  if (FWN_LEAD_SOURCES.has(src)) errors.push('FWN sources register on /fwn/');

  const date = plan ? PLAN2027_DATE : webinarDate(env, now);
  const tags = ['forge-webinar-reg', `webinar-${date}`];
  if (plan) tags.push('plan2027-reg');
  const utmBits = utmFrom(body);
  if (src) tags.push(`src-${src}`);
  if (ref) tags.push(`ref-${ref}`);
  if (rep) tags.push(`rep-${rep}`);
  utmBits.tags.forEach((tag) => tags.push(tag));
  if (smsConsent) tags.push('sms-consent');

  return {
    ok: errors.length === 0,
    errors,
    contact: { firstName, lastName, email, phone, smsConsent, src, ref, rep, utm: utmBits.utm, tags, date, plan },
  };
}

function buildPayload(contact, locationId) {
  return {
    locationId,
    firstName: contact.firstName,
    lastName: contact.lastName || undefined,
    email: contact.email,
    phone: contact.phone,
    source: `forge-webinar:${contact.src}`,
    // DND is never sent, whether or not the box is checked. GHL keeps the
    // contact's existing opt-out state. Tags are not sent here.
    // POST /contacts/{id}/tags adds them after upsert.
  };
}

function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  if (!key) return '';
  const raw = headers[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return String(value == null ? '' : value).trim();
}

// Netlify sets x-nf-client-connection-ip. Fall back to the first
// x-forwarded-for entry, then 'unknown'.
function clientIp(headers) {
  const direct = headerValue(headers, 'x-nf-client-connection-ip');
  if (direct) return direct;
  const forwarded = headerValue(headers, 'x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0].trim();
    if (first) return first;
  }
  return 'unknown';
}

function consentNote(contact, headers, now) {
  const page = contact && contact.consentPage ? contact.consentPage : (contact && contact.plan ? PLAN2027_PAGE : SMS_CONSENT_PAGE);
  const at = (now instanceof Date ? now : new Date()).toISOString();
  return 'SMS consent given | ' + at
    + ' | page ' + page
    + ' | version ' + SMS_CONSENT_VERSION
    + ' | IP ' + clientIp(headers)
    + ' | phone ' + contact.phone
    + ' | text: ' + SMS_CONSENT_TEXT;
}

function ghlRequest({ method, path, payload }, env, request = https.request) {
  const apiKey = env.GHL_API_KEY;
  if (!apiKey || !env.GHL_LOCATION_ID) {
    return Promise.resolve({ skipped: true, reason: 'missing GHL env vars' });
  }
  const body = payload ? JSON.stringify(payload) : null;
  const headers = { Authorization: `Bearer ${apiKey}`, Version: '2021-07-28', Accept: 'application/json' };
  if (body) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  return new Promise((resolve) => {
    const req = request({ hostname: 'services.leadconnectorhq.com', path, method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ statusCode: res.statusCode, data }));
    });
    req.on('error', (err) => resolve({ error: err.message }));
    if (body) req.write(body);
    req.end();
  });
}

function ghlUpsert(payload, env, request) {
  return ghlRequest({ method: 'POST', path: '/contacts/upsert', payload }, env, request);
}

function hasMemberTag(tags) {
  if (!Array.isArray(tags)) return false;
  return tags.some((t) => MEMBER_TAGS.includes(String(t).trim().toLowerCase()));
}

// Looks up the existing contact by email in the FORGE location. Fails open:
// if the lookup errors, the registrant is treated as a non-member.
async function lookupContact(email, env, request) {
  const q = `locationId=${encodeURIComponent(env.GHL_LOCATION_ID || '')}&email=${encodeURIComponent(email)}`;
  const res = await ghlRequest({ method: 'GET', path: `/contacts/search/duplicate?${q}` }, env, request);
  if (!(res.statusCode >= 200 && res.statusCode < 300)) return { member: false, contactId: '' };
  try {
    const contact = JSON.parse(res.data || '{}').contact;
    if (!contact) return { member: false, contactId: '' };
    return {
      member: hasMemberTag(contact.tags),
      contactId: contact.id ? String(contact.id) : '',
    };
  } catch (e) {
    return { member: false, contactId: '' };
  }
}

async function isExistingMember(email, env, request) {
  const found = await lookupContact(email, env, request);
  return found.member;
}

// Proof of consent. A failed note is logged and never fails registration.
async function postConsentNote(contactId, contact, env, request, headers, now) {
  if (!contact.smsConsent || !contactId) return;
  try {
    const res = await ghlRequest(
      {
        method: 'POST',
        path: '/contacts/' + encodeURIComponent(contactId) + '/notes',
        payload: { body: consentNote(contact, headers, now) },
      },
      env,
      request
    );
    if (!(res && res.statusCode >= 200 && res.statusCode < 300)) {
      console.error('webinar-register SMS consent note failed', (res && (res.statusCode || res.error || res.reason)) || 'no response');
    }
  } catch (err) {
    console.error('webinar-register SMS consent note failed', err && err.message);
  }
}

// Valid registration only. Honeypot and validation errors never get here.
// CAPI failure is logged inside sendRegistrationLead and does not change the response.
async function registrationResponse(payload, contact, body, env, headers, options) {
  const eventId = meta.resolveEventId(body && body.eventId);
  const now = options.now instanceof Date ? options.now : new Date();
  await meta.sendRegistrationLead({
    env,
    contact,
    eventId,
    body,
    headers,
    now,
    request: options.capiRequest,
    clientIp,
  });
  return json(200, Object.assign({ eventId }, payload));
}

// ---------------------------------------------------------------------------
// Replay gate mode: POST /api/webinar-register with { mode: 'replay', ... }.
//
// Used by the gated Foundry replay page (/webinar-replay, linked from
// /nancy-replay). It creates or updates the FORGE GHL contact and ADDS tags
// only: foundry-replay-viewer, src-<src> (same src reader/alphabet as the
// register page), ref-<ref>, rep-<rep>, utm-*-* tags, and sms-consent when the
// box is checked (with the same proof note, recording the replay page).
// It never adds forge-webinar-reg, webinar-<date>, or plan2027 tags, never
// sends a Meta CAPI Lead, and never changes DND, so replay viewers are not
// enrolled in webinar registration/reminder workflows. Existing members are
// upserted and tagged the same way (attribution only). The contact source is
// forge-replay:<src>.
// ---------------------------------------------------------------------------
const REPLAY_MODE = 'replay';
const REPLAY_TAG = 'foundry-replay-viewer';
const REPLAY_PAGE = 'https://forgedbyaris.com/webinar-replay';

function replayMode(body) {
  return !!body && String(body.mode || '').toLowerCase() === REPLAY_MODE;
}

function validateReplay(body) {
  const errors = [];
  const firstName = cleanName(body.firstName);
  const lastName = cleanName(body.lastName);
  const email = String(body.email || '').trim().toLowerCase();
  const phone = normalizePhone(body.phone);
  const smsConsent = body.smsConsent === true || body.smsConsent === 'true';
  const src = sanitize(body.src) || 'direct';
  const ref = sanitize(body.ref);
  const rep = sanitize(body.rep);

  if (!firstName) errors.push('firstName required');
  if (!isEmail(email)) errors.push('valid email required');
  if (!phone) errors.push('valid US phone required');
  if (FWN_LEAD_SOURCES.has(src)) errors.push('FWN sources register on /fwn/');

  const tags = [REPLAY_TAG];
  const utmBits = utmFrom(body);
  tags.push('src-' + src);
  if (ref) tags.push('ref-' + ref);
  if (rep) tags.push('rep-' + rep);
  utmBits.tags.forEach((tag) => tags.push(tag));
  if (smsConsent) tags.push('sms-consent');

  return {
    ok: errors.length === 0,
    errors,
    contact: {
      firstName, lastName, email, phone, smsConsent, src, ref, rep,
      utm: utmBits.utm, tags, consentPage: REPLAY_PAGE,
    },
  };
}

function buildReplayPayload(contact, locationId) {
  return {
    locationId,
    firstName: contact.firstName,
    lastName: contact.lastName || undefined,
    email: contact.email,
    phone: contact.phone,
    source: 'forge-replay:' + contact.src,
  };
}

async function replayGate(body, env, headers, options, now) {
  if (body.website) return json(200, { ok: true, mode: REPLAY_MODE }); // honeypot
  const v = validateReplay(body);
  if (!v.ok) return json(400, { error: v.errors.join('; ') });
  const outcome = await upsertThenAddTags(
    (req) => ghlRequest(req, env, options.request),
    buildReplayPayload(v.contact, env.GHL_LOCATION_ID),
    v.contact.tags
  );
  if (!outcome.ok) {
    const failed = outcome.tags || outcome.upsert || {};
    console.error('webinar-replay GHL upsert failed', failed.statusCode || failed.error || failed.reason);
    // The gate only opens on a saved contact, so the visitor can retry.
    return json(502, { error: 'We could not save your details. Please try again.' });
  }
  if (v.contact.smsConsent) {
    await postConsentNote(outcome.contactId, v.contact, env, options.request, headers, now);
  }
  return json(200, { ok: true, mode: REPLAY_MODE, ghl: true, src: v.contact.src });
}

async function registerHandler(event, options = {}) {
  const env = options.env || process.env;
  const now = options.now instanceof Date ? options.now : new Date();
  const headers = options.headers || (event && event.headers) || {};
  if (event.httpMethod === 'OPTIONS') return preflight();
  if (event.httpMethod === 'GET') return json(200, sessionInfo(env, now));
  if (event.httpMethod !== 'POST') return json(405, { error: 'GET or POST only' });

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'invalid JSON' }); }
  if (body.website) return json(200, { ok: true, redirect: '/webinar/thank-you' }); // honeypot

  if (replayMode(body)) return replayGate(body, env, headers, options, now);

  const v = validate(body, env, now);
  if (!v.ok) return json(400, { error: v.errors.join('; ') });

  const plan = v.contact.plan;
  const holding = plan
    ? `${PLAN2027_HOLDING}?date=${v.contact.date}`
    : `/webinar/registered?date=${v.contact.date}`;
  const session = plan
    ? 'Tuesday, December 29, 2026 at 7:00 PM CT'
    : sessionInfo(env, now).label;
  const lookedUp = await lookupContact(v.contact.email, env, options.request);
  if (lookedUp.member && plan) {
    // 2027 Real Estate Investor Planning Edition: members are welcome and are registered. They get
    // webinar-<date> and plan2027-member, not forge-webinar-reg, and keep
    // their existing tags.
    const memberTags = [`webinar-${v.contact.date}`, 'plan2027-member'];
    if (v.contact.src) memberTags.push(`src-${v.contact.src}`);
    if (v.contact.smsConsent) memberTags.push('sms-consent');
    let ghl = false;
    if (!lookedUp.contactId) {
      console.error('webinar-register plan2027 member skipped, no contact id');
    } else {
      const tagRes = await ghlRequest(
        {
          method: 'POST',
          path: '/contacts/' + encodeURIComponent(lookedUp.contactId) + '/tags',
          payload: { tags: memberTags },
        },
        env,
        options.request
      );
      ghl = !!(tagRes && tagRes.statusCode >= 200 && tagRes.statusCode < 300);
      if (!ghl) {
        console.error('webinar-register plan2027 member tag failed', (tagRes && (tagRes.statusCode || tagRes.error || tagRes.reason)) || 'no response');
      } else {
        await postConsentNote(lookedUp.contactId, v.contact, env, options.request, headers, now);
      }
    }
    return registrationResponse(
      { ok: true, member: true, ghl, date: v.contact.date, session, redirect: holding },
      v.contact,
      body,
      env,
      headers,
      options
    );
  }
  if (lookedUp.member) {
    // Already a FORGE member: no webinar tags. A checked box still adds
    // sms-consent and the proof note. An unchecked box writes nothing.
    let ghl = false;
    if (v.contact.smsConsent) {
      if (!lookedUp.contactId) {
        console.error('webinar-register member sms consent skipped, no contact id');
      } else {
        const tagRes = await ghlRequest(
          {
            method: 'POST',
            path: '/contacts/' + encodeURIComponent(lookedUp.contactId) + '/tags',
            payload: { tags: ['sms-consent'] },
          },
          env,
          options.request
        );
        ghl = !!(tagRes && tagRes.statusCode >= 200 && tagRes.statusCode < 300);
        if (!ghl) {
          console.error('webinar-register member sms-consent tag failed', (tagRes && (tagRes.statusCode || tagRes.error || tagRes.reason)) || 'no response');
        } else {
          await postConsentNote(lookedUp.contactId, v.contact, env, options.request, headers, now);
        }
      }
    }
    return registrationResponse(
      { ok: true, member: true, ghl, date: v.contact.date, session, redirect: holding },
      v.contact,
      body,
      env,
      headers,
      options
    );
  }

  const outcome = await upsertThenAddTags(
    (req) => ghlRequest(req, env, options.request),
    buildPayload(v.contact, env.GHL_LOCATION_ID),
    v.contact.tags
  );
  const ghlOk = outcome.ok;
  if (!ghlOk) {
    const failed = outcome.tags || outcome.upsert || {};
    console.error('webinar-register GHL upsert failed', failed.statusCode || failed.error || failed.reason);
  } else if (v.contact.smsConsent) {
    await postConsentNote(outcome.contactId, v.contact, env, options.request, headers, now);
  }

  // Registration never opens the live session. /webinar/join is the only
  // path that 302s to WEBINAR_JOIN_URL, and only from reminder links.
  return registrationResponse(
    { ok: true, ghl: ghlOk, date: v.contact.date, session, redirect: holding },
    v.contact,
    body,
    env,
    headers,
    options
  );
}

// ---------------------------------------------------------------------------
// GET /webinar/join?e=<GHL contact id or email>&s=<YYYY-MM-DD>
//
// Attendance tracking link for reminder emails/texts. Tags the FORGE GHL
// contact webinar-joined-<s> (default: the next approved session, Tuesday,
// December 8, 2026 until that session ends), then 302s to
// WEBINAR_JOIN_URL (Google Meet). The redirect ALWAYS happens: a missing or
// unknown identifier, or a GHL error, only skips the tag.
//
// Prefer the contact id so emails stay out of URLs. In GHL reminder links use:
//   https://forgedbyaris.com/webinar/join?e={{contact.id}}&s=2026-12-08
// ---------------------------------------------------------------------------

const CONTACT_ID_RE = /^[A-Za-z0-9]{10,40}$/;

function validDate(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return false;
  const t = new Date(d + 'T12:00:00Z');
  return !isNaN(t) && t.toISOString().slice(0, 10) === d;
}

async function resolveContactId(identifier, env, request) {
  const id = String(identifier || '').trim();
  if (!id) return '';
  if (CONTACT_ID_RE.test(id)) return id;
  if (!isEmail(id)) return '';
  const q = `locationId=${encodeURIComponent(env.GHL_LOCATION_ID || '')}&email=${encodeURIComponent(id.toLowerCase())}`;
  const res = await ghlRequest({ method: 'GET', path: `/contacts/search/duplicate?${q}` }, env, request);
  if (!(res.statusCode >= 200 && res.statusCode < 300)) return '';
  try {
    const c = JSON.parse(res.data || '{}').contact;
    return c && c.id ? String(c.id) : '';
  } catch (e) {
    return '';
  }
}

function joinRedirect(env, date) {
  const url = String(env.WEBINAR_JOIN_URL || '').trim();
  const location = /^https:\/\//.test(url) ? url : `/webinar/registered?date=${date}`;
  return { statusCode: 302, headers: { Location: location, 'Cache-Control': 'no-store' }, body: '' };
}

async function joinHandler(event, options = {}) {
  const env = options.env || process.env;
  const now = options.now instanceof Date ? options.now : new Date();
  const q = event.queryStringParameters || {};
  const date = validDate(q.s) ? q.s : webinarDate(env, now);
  const tag = `webinar-joined-${date}`;
  let tagged = false;
  try {
    const contactId = await resolveContactId(q.e, env, options.request);
    if (contactId) {
      const res = await ghlRequest(
        { method: 'POST', path: `/contacts/${encodeURIComponent(contactId)}/tags`, payload: { tags: [tag] } },
        env,
        options.request
      );
      tagged = res.statusCode >= 200 && res.statusCode < 300;
      if (!tagged) console.error('webinar-join tag failed', res.statusCode || res.error || res.reason);
    }
  } catch (err) {
    console.error('webinar-join error', err && err.message);
  }
  const out = joinRedirect(env, date);
  out.headers['X-Forge-Join-Tagged'] = tagged ? '1' : '0';
  return out;
}

module.exports = {
  joinHandler,
  resolveContactId,

  SMS_CONSENT_TEXT,
  SMS_CONSENT_VERSION,
  PLAN2027_DATE,
  PLAN2027_HOLDING,
  planEvent,
  clientIp,
  consentNote,
  sanitize,
  utmFrom,
  normalizePhone,
  validate,
  sessionInfo,
  DEFAULT_DATE,
  DEFAULT_TIME,
  buildPayload,
  ghlUpsert,
  ghlRequest,
  hasMemberTag,
  isExistingMember,
  MEMBER_TAGS,
  registerHandler,
  replayMode,
  validateReplay,
  buildReplayPayload,
  REPLAY_TAG,
};
