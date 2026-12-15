// Server-side Lead for The Foundry registration (Meta Conversions API).
// Browser pixel event_id and this event_id must match so Meta dedups them.
// A missing token, a timeout, or a Graph error never fails registration.

const https = require('https');
const crypto = require('crypto');

// Latest Graph API version listed at
// https://developers.facebook.com/docs/graph-api/changelog/versions/
// on December 15, 2026. v26.0 was released July 29, 2026.
const GRAPH_VERSION = 'v26.0';
const PIXEL_ID = '485470295356699';
const LEAD_NAME = 'The Foundry registration';
const DEFAULT_SOURCE_URL = 'https://forgedbyaris.com/webinar/register';
const CAPI_TIMEOUT_MS = 2000;

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function hashEmail(email) {
  const v = String(email || '').trim().toLowerCase();
  if (!v || !v.includes('@')) return '';
  return sha256(v);
}

// Digits only, country code included, leading zeros removed. +1 555-555-1234 -> 15555551234.
function hashPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return '';
  return sha256(digits);
}

// Lowercase, punctuation and spaces removed, letters kept (UTF-8).
function hashName(name) {
  const v = String(name || '').trim().toLowerCase().replace(/[^\p{L}]/gu, '');
  if (!v) return '';
  return sha256(v);
}

function resolveEventId(value) {
  const id = String(value || '').trim();
  if (/^[A-Za-z0-9-]{8,64}$/.test(id)) return id;
  return crypto.randomUUID();
}

function validFbp(value) {
  const v = String(value || '').trim();
  return /^fb\.1\.\d{10,13}\.\d{1,20}$/.test(v) ? v : '';
}

function validFbc(value) {
  const v = String(value || '').trim();
  if (!v || v.length > 520 || /[\s"'<>]/.test(v)) return '';
  return /^fb\.1\.\d{10,13}\..+/.test(v) ? v : '';
}

function fbcFromFbclid(fbclid, now) {
  const id = String(fbclid || '').trim();
  if (!id || id.length > 500 || /[\s"'<>]/.test(id)) return '';
  const ts = (now instanceof Date ? now : new Date()).getTime();
  return validFbc('fb.1.' + ts + '.' + id);
}

function chooseFbp(bodyValue, cookieValue) {
  return validFbp(bodyValue) || validFbp(cookieValue);
}

function chooseFbc(bodyValue, cookieValue, fbclid, now) {
  return validFbc(bodyValue) || validFbc(cookieValue) || fbcFromFbclid(fbclid, now);
}

function cookieValue(cookieHeader, name) {
  const raw = String(cookieHeader || '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(idx + 1).trim()); }
    catch (e) { return part.slice(idx + 1).trim(); }
  }
  return '';
}

function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  if (!key) return '';
  const raw = headers[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return String(value == null ? '' : value).trim();
}

function eventSourceUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    const host = u.hostname.toLowerCase();
    const httpsOk = u.protocol === 'https:' && (
      host === 'forgedbyaris.com' ||
      host === 'www.forgedbyaris.com' ||
      host.endsWith('.netlify.app')
    );
    const local = u.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1');
    if (httpsOk || local) return (u.origin + u.pathname + u.search).slice(0, 1000);
  } catch (e) {}
  return DEFAULT_SOURCE_URL;
}

function buildLeadEvent({ eventId, contact, eventSourceUrl: sourceUrl, fbp, fbc, ip, userAgent, now }) {
  const userData = {};
  const em = hashEmail(contact && contact.email);
  const ph = hashPhone(contact && contact.phone);
  const fn = hashName(contact && contact.firstName);
  const ln = hashName(contact && contact.lastName);
  if (em) userData.em = [em];
  if (ph) userData.ph = [ph];
  if (fn) userData.fn = [fn];
  if (ln) userData.ln = [ln];
  if (ip && ip !== 'unknown') userData.client_ip_address = ip;
  if (userAgent) userData.client_user_agent = String(userAgent).slice(0, 512);
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;

  const customData = { content_name: LEAD_NAME };
  const utm = (contact && contact.utm) || {};
  for (const key of Object.keys(utm)) {
    if (utm[key]) customData[key] = utm[key];
  }
  if (contact && contact.src) customData.src = contact.src;
  if (contact && contact.ref) customData.ref = contact.ref;

  return {
    event_name: 'Lead',
    event_time: Math.floor(((now instanceof Date ? now : new Date()).getTime()) / 1000),
    event_id: eventId,
    action_source: 'website',
    event_source_url: sourceUrl || DEFAULT_SOURCE_URL,
    user_data: userData,
    custom_data: customData,
  };
}

function postGraph(path, body, requestImpl) {
  const request = requestImpl || https.request;
  const payload = JSON.stringify(body);
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let req;
    try {
      req = request({
        hostname: 'graph.facebook.com',
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => done({ statusCode: res.statusCode, data }));
      });
    } catch (err) {
      done({ error: err && err.message });
      return;
    }
    req.setTimeout(CAPI_TIMEOUT_MS, () => {
      req.destroy();
      done({ error: 'timeout' });
    });
    req.on('error', (err) => done({ error: err && err.message }));
    req.write(payload);
    req.end();
  });
}

// Sends one Lead. Resolves { skipped } when META_CAPI_ACCESS_TOKEN is unset.
// Resolves { ok: false } on Graph errors. Does not throw.
async function sendRegistrationLead({ env, contact, eventId, body, headers, now, request, clientIp }) {
  const token = String((env && env.META_CAPI_ACCESS_TOKEN) || '').trim();
  if (!token) return { skipped: true, reason: 'missing META_CAPI_ACCESS_TOKEN' };
  try {
    const when = now instanceof Date ? now : new Date();
    const cookie = headerValue(headers, 'cookie');
    const fbp = chooseFbp(body && body.fbp, cookieValue(cookie, '_fbp'));
    const fbc = chooseFbc(body && body.fbc, cookieValue(cookie, '_fbc'), body && body.fbclid, when);
    const ip = typeof clientIp === 'function' ? clientIp(headers) : '';
    const event = buildLeadEvent({
      eventId,
      contact,
      eventSourceUrl: eventSourceUrl(body && body.eventSourceUrl),
      fbp,
      fbc,
      ip: ip && ip !== 'unknown' ? ip : '',
      userAgent: headerValue(headers, 'user-agent'),
      now: when,
    });
    const payload = { data: [event] };
    const testCode = String((env && env.META_TEST_EVENT_CODE) || '').trim();
    if (/^[A-Za-z0-9_]{1,64}$/.test(testCode)) payload.test_event_code = testCode;
    const path = '/' + GRAPH_VERSION + '/' + PIXEL_ID + '/events?access_token=' + encodeURIComponent(token);
    const result = await postGraph(path, payload, request);
    if (!result || result.error || !(result.statusCode >= 200 && result.statusCode < 300)) {
      console.error('webinar-register CAPI failed', (result && (result.statusCode || result.error)) || 'no response');
      return { ok: false };
    }
    return { ok: true };
  } catch (err) {
    console.error('webinar-register CAPI failed', err && err.message);
    return { ok: false };
  }
}

module.exports = {
  GRAPH_VERSION,
  PIXEL_ID,
  LEAD_NAME,
  DEFAULT_SOURCE_URL,
  sha256,
  hashEmail,
  hashPhone,
  hashName,
  resolveEventId,
  validFbp,
  validFbc,
  fbcFromFbclid,
  chooseFbp,
  chooseFbc,
  cookieValue,
  eventSourceUrl,
  buildLeadEvent,
  sendRegistrationLead,
};
