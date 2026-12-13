// Hourly trigger. Netlify stops a scheduled function at about 30 seconds
// and ignores exports.config on exports.handler, so the schedule lives in
// netlify.toml and the purchase loop lives in property-watch-run-background.
//
// Does nothing unless PROPERTY_WATCH_RUN=1. A second secret,
// PROPERTY_WATCH_RUN_TOKEN, signs the hop to the background function.

const auth = require('./_Lib/property-watch-auth');
const shared = require('../../assets/js/property-watch-shared');

function parseBody(event) {
  let body = event && event.body;
  if (event && event.isBase64Encoded && body) body = Buffer.from(body, 'base64').toString('utf8');
  if (body && typeof body === 'object') return body;
  try { return JSON.parse(body || '{}'); }
  catch (err) { return {}; }
}

function createHandler(options) {
  const opts = options || {};
  return async function handler(event) {
    const env = opts.env || process.env;
    if (!shared.flagOn(env.PROPERTY_WATCH_RUN)) {
      console.log('[property-watch-run] skipped, PROPERTY_WATCH_RUN is off');
      return { statusCode: 200, body: JSON.stringify({ triggered: false, reason: 'off' }) };
    }
    const parsed = parseBody(event);
    const scheduler = !!(parsed && typeof parsed.next_run === 'string' && parsed.next_run);
    if (!scheduler) {
      console.error('[property-watch-run] rejected, not a scheduled invocation');
      return { statusCode: 401, body: JSON.stringify({ error: 'Not authorized' }) };
    }
    const nowMs = typeof opts.clock === 'function' ? Number(opts.clock()) : Date.now();
    const signed = auth.signHeaders(env, nowMs);
    if (!signed) {
      console.error('[property-watch-run] PROPERTY_WATCH_RUN_TOKEN is not configured');
      return { statusCode: 500, body: JSON.stringify({ triggered: false, error: 'Watch run token is not configured' }) };
    }
    const base = String(env.URL || 'https://forgedbyaris.com').replace(/\/$/, '');
    const url = base + '/.netlify/functions/property-watch-run-background';
    const fetchImpl = opts.fetch || fetch;
    const init = {
      method: 'POST',
      headers: Object.assign({ 'content-type': 'application/json' }, signed),
      body: JSON.stringify({ source: 'schedule', next_run: parsed.next_run }),
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      init.signal = AbortSignal.timeout(8000);
    }
    let res;
    try {
      res = await fetchImpl(url, init);
    } catch (err) {
      console.error('[property-watch-run] trigger failed', err && err.message ? err.message : err);
      return { statusCode: 502, body: JSON.stringify({ triggered: false, error: 'Background trigger failed' }) };
    }
    const status = res && res.status ? res.status : 0;
    if (status >= 200 && status < 300) {
      return { statusCode: 202, body: JSON.stringify({ triggered: true, status: status }) };
    }
    return { statusCode: 502, body: JSON.stringify({ triggered: false, status: status }) };
  };
}

exports.createHandler = createHandler;
exports.handler = createHandler();
