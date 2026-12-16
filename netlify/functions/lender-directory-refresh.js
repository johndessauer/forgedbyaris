// Scheduled trigger for the lender directory refresh.
// Netlify runs this on the 15th at 09:00 UTC, and when someone clicks
// Run now. Both send a JSON body with next_run. This function only signs
// a short request to the background function and returns. The download
// and Blobs write happen there.

const { authorize, signHeaders } = require('./_Lib/lender-directory-refresh-auth');

function parseBody(event) {
  let body = event && event.body;
  if (event && event.isBase64Encoded && body) {
    body = Buffer.from(body, 'base64').toString('utf8');
  }
  if (body && typeof body === 'object') return body;
  try {
    return JSON.parse(body || '{}');
  } catch (err) {
    return {};
  }
}

function createHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    const env = options.env || process.env;
    const parsed = parseBody(event);
    const scheduler = !!(parsed && typeof parsed.next_run === 'string' && parsed.next_run);
    const nowMs = typeof options.clock === 'function' ? Number(options.clock()) : Date.now();
    const auth = authorize(event || {}, env, nowMs);
    if (!scheduler && !auth.ok) {
      console.error('[lender-directory-refresh] rejected', auth.status || 401, auth.error || 'Not authorized');
      return {
        statusCode: auth.status || 401,
        body: JSON.stringify({ error: auth.error || 'Not authorized' }),
      };
    }

    const signed = signHeaders(env, nowMs);
    if (!signed) {
      console.error('[lender-directory-refresh] signing secret is not configured');
      return {
        statusCode: 500,
        body: JSON.stringify({ triggered: false, error: 'Refresh signing secret is not configured' }),
      };
    }

    const base = String(env.URL || 'https://forgedbyaris.com').replace(/\/$/, '');
    const url = base + '/.netlify/functions/lender-directory-refresh-background';
    console.log('[lender-directory-refresh] POST ' + url);
    const fetchImpl = options.fetch || fetch;
    const init = {
      method: 'POST',
      headers: Object.assign({ 'content-type': 'application/json' }, signed),
      body: JSON.stringify({
        source: scheduler ? 'schedule' : auth.via,
        next_run: parsed.next_run || null,
      }),
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      init.signal = AbortSignal.timeout(8000);
    }

    let res;
    try {
      res = await fetchImpl(url, init);
    } catch (err) {
      console.error('[lender-directory-refresh] trigger failed', err && err.message ? err.message : err);
      return {
        statusCode: 502,
        body: JSON.stringify({ triggered: false, error: 'Background trigger failed' }),
      };
    }

    const status = res && res.status ? res.status : 0;
    console.log('[lender-directory-refresh] background responded ' + status);
    if (status === 202) {
      return { statusCode: 202, body: JSON.stringify({ triggered: true, status: status }) };
    }
    if (status >= 200 && status < 300) {
      return { statusCode: 200, body: JSON.stringify({ triggered: true, status: status }) };
    }
    return {
      statusCode: 502,
      body: JSON.stringify({ triggered: false, status: status, error: 'Background trigger failed' }),
    };
  };
}

exports.createHandler = createHandler;
exports.handler = (event) => createHandler()(event);
