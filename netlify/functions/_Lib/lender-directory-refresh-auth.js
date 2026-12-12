// Shared auth for the scheduled trigger and the background refresh.
// The signature covers a domain-separated timestamp only. The raw secret
// never goes on the wire.

const crypto = require('crypto');

const DOMAIN = 'forge-lender-directory-refresh-v1';
const WINDOW_MS = 5 * 60 * 1000;
const TS_HEADER = 'x-forge-refresh-ts';
const SIG_HEADER = 'x-forge-refresh-sig';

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
  const source = env || {};
  return source.LENDER_DIRECTORY_REFRESH_TOKEN || source.MEMBERSTACK_SECRET_KEY || '';
}

function bearerSecret(env) {
  const source = env || {};
  return source.LENDER_DIRECTORY_REFRESH_TOKEN || source.NETLIFY_AUTH_TOKEN || '';
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function stamp(nowMs) {
  const n = Number(nowMs);
  if (!Number.isFinite(n)) return '';
  return String(Math.trunc(n));
}

function sign(secret, ts) {
  return crypto.createHmac('sha256', secret).update(DOMAIN + ':' + ts).digest('hex');
}

function signHeaders(env, nowMs) {
  const secret = signingSecret(env);
  const ts = stamp(nowMs);
  if (!secret || !ts) return null;
  return {
    'x-forge-refresh-ts': ts,
    'x-forge-refresh-sig': sign(secret, ts),
  };
}

function verifyBearer(headers, env) {
  const auth = headerValue(headers, 'authorization');
  if (!auth) return { ok: false, present: false, status: 401, error: 'Not authorized' };
  const expected = bearerSecret(env);
  if (!expected) return { ok: false, present: true, status: 401, error: 'Not authorized' };
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match || !safeEqual(match[1], expected)) {
    return { ok: false, present: true, status: 403, error: 'Invalid token' };
  }
  return { ok: true, present: true, via: 'bearer' };
}

function verifyHmac(headers, env, nowMs) {
  const ts = headerValue(headers, TS_HEADER);
  const sig = headerValue(headers, SIG_HEADER);
  if (!ts && !sig) return { ok: false, present: false, status: 401, error: 'Not authorized' };
  const secret = signingSecret(env);
  if (!secret) return { ok: false, present: true, status: 401, error: 'Not authorized' };
  if (!ts || !sig || !/^\d+$/.test(ts)) {
    return { ok: false, present: true, status: 403, error: 'Invalid signature' };
  }
  if (!safeEqual(sig, sign(secret, ts))) {
    return { ok: false, present: true, status: 403, error: 'Invalid signature' };
  }
  const now = Number(nowMs);
  const signedAt = Number(ts);
  if (!Number.isFinite(now) || Math.abs(now - signedAt) > WINDOW_MS) {
    return { ok: false, present: true, status: 403, error: 'Expired signature' };
  }
  return { ok: true, present: true, via: 'hmac' };
}

function authorize(event, env, nowMs) {
  const headers = (event && event.headers) || {};
  const bearer = verifyBearer(headers, env);
  if (bearer.ok) return bearer;
  const hmac = verifyHmac(headers, env, nowMs);
  if (hmac.ok) return hmac;
  if (hmac.present && hmac.status === 403) return hmac;
  if (bearer.present && bearer.status === 403) return bearer;
  if (hmac.present) return hmac;
  if (bearer.present) return bearer;
  return { ok: false, status: 401, error: 'Not authorized' };
}

module.exports = {
  DOMAIN,
  SIG_HEADER,
  TS_HEADER,
  WINDOW_MS,
  authorize,
  bearerSecret,
  signHeaders,
  signingSecret,
};
