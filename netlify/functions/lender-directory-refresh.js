// Monthly check for a new FDIC, NCUA, or SBA quarter.
// Runs on the 15th at 09:00 UTC. The SBA FOIA files are large, so this
// function is a background function (15 minute limit). A scheduled
// function would stop at 30 seconds.
//
// Nothing is switched live until record counts stay within 20 percent of
// the previous version and every state file is present. A failed agency
// page keeps that agency's previous list.

const { runRefresh, openBlobStore, probeSources } = require('./_Lib/lender-directory-build');
const { periodsAreNewer } = require('./_Lib/lender-directory-core');

function isScheduler(event) {
  let body = event && event.body;
  if (event && event.isBase64Encoded && body) {
    body = Buffer.from(body, 'base64').toString('utf8');
  }
  try {
    const parsed = typeof body === 'string' ? JSON.parse(body || '{}') : (body || {});
    return !!(parsed && typeof parsed.next_run === 'string' && parsed.next_run);
  } catch (err) {
    return false;
  }
}

function authorized(event, env) {
  if (isScheduler(event)) return true;
  const expected = env && (env.LENDER_DIRECTORY_REFRESH_TOKEN || env.NETLIFY_AUTH_TOKEN);
  if (!expected) return false;
  const header = (event && event.headers) || {};
  const auth = header.authorization || header.Authorization || '';
  return auth === 'Bearer ' + expected;
}

function createHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    const env = options.env || process.env;
    if (!options.allow && !authorized(event || {}, env)) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Not authorized' }) };
    }
    const store = options.store || options.getStore && options.getStore(event) || openBlobStore(event);
    const fetchImpl = options.fetch || fetch;
    const now = options.now || (() => new Date());
    try {
      const result = await runRefresh({
        store: store,
        fetch: fetchImpl,
        now: now,
        force: !!options.force,
        build: options.build,
        periods: options.periods,
        probe: options.probe || (async (meta) => {
          const periods = await probeSources({ fetch: fetchImpl, now: now });
          return { newer: periodsAreNewer(periods, meta), periods: periods };
        }),
        periods: options.periods,
      });
      return { statusCode: 200, body: JSON.stringify(result) };
    } catch (err) {
      return {
        statusCode: 500,
        body: JSON.stringify({ updated: false, error: err && err.message ? err.message : 'Refresh failed' }),
      };
    }
  };
}

exports.config = { background: true };
exports.createHandler = createHandler;
exports.handler = (event) => createHandler()(event);
