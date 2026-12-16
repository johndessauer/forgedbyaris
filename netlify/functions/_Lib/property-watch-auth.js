// Signs the hop from the scheduled trigger to the background watcher.
// The raw token never goes on the wire. PROPERTY_WATCH_RUN_TOKEN is required
// when the job is turned on. This does not fall back to other secrets.

const crypto = require('crypto');

const DOMAIN = 'forge-property-watch-run-v1';
const WINDOW_MS = 5 * 60 * 1000;
const TS_HEADER = 'x-forge-watch-ts';
const SIG_HEADER = 'x-forge-watch-sig';

function headerValue(headers, name) {
  if (!headers) return '';
  const wanted = String(name || '').toLowerCase();
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    if (String(keys[i]).toLowerCase() !== wanted) continue;
    const value = headers[keys[i]];
    if (Array.isArray(value)) return value.length ? String(value[0]) : '';
    return value == null ? '' : String(value);
  }
  return '';
}

function signingSecret(env) {
  return String((env && env.PROPERTY_WATCH_RUN_TOKEN) || '');
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sign(secret, ts) {
  return crypto.createHmac('sha256', secret).update(DOMAIN + ':' + ts).digest('hex');
}

function signHeaders(env, nowMs) {
  const secret = signingSecret(env);
  const ts = String(Math.trunc(Number(nowMs)));
  if (!secret || !/^\d+$/.test(ts)) return null;
  return {
    'x-forge-watch-ts': ts,
    'x-forge-watch-sig': sign(secret, ts),
  };
}

function authorize(event, env, nowMs) {
  const headers = (event && event.headers) || {};
  const ts = headerValue(headers, TS_HEADER);
  const sig = headerValue(headers, SIG_HEADER);
  const secret = signingSecret(env);
  if (!secret) return { ok: false, status: 401, error: 'Not authorized' };
  if (!ts || !sig || !/^\d+$/.test(ts)) return { ok: false, status: 403, error: 'Invalid signature' };
  if (!safeEqual(sig, sign(secret, ts))) return { ok: false, status: 403, error: 'Invalid signature' };
  const now = Number(nowMs);
  const signedAt = Number(ts);
  if (!Number.isFinite(now) || Math.abs(now - signedAt) > WINDOW_MS) {
    return { ok: false, status: 403, error: 'Expired signature' };
  }
  return { ok: true, via: 'hmac' };
}

module.exports = {
  DOMAIN,
  WINDOW_MS,
  authorize,
  signHeaders,
  signingSecret,
};
