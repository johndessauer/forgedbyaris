// Lender directory refresh worker.
// The -background.js name makes this a Netlify background function, so the
// download can run for up to 15 minutes. A v1 scheduled function cannot do
// that work itself: Netlify stops it at 30 seconds, and it ignores
// exports.config on an exports.handler. The schedule lives on
// lender-directory-refresh.js, which only POSTs here.
//
// Nothing is switched live until record counts stay within 20 percent of
// the previous version and every state file is present. A failed agency
// page keeps that agency's previous list.

const { runRefresh, openBlobStore, probeSources, appendLog } = require('./_Lib/lender-directory-build');
const { periodsAreNewer } = require('./_Lib/lender-directory-core');
const { authorize } = require('./_Lib/lender-directory-refresh-auth');

function createHandler(deps) {
  const options = deps || {};
  return async function handler(event) {
    const env = options.env || process.env;
    const nowMs = typeof options.clock === 'function' ? Number(options.clock()) : Date.now();
    const auth = authorize(event || {}, env, nowMs);
    if (!auth.ok) {
      console.error('[lender-directory-refresh-background] rejected', auth.status || 401, auth.error || 'Not authorized');
      return {
        statusCode: auth.status || 401,
        body: JSON.stringify({ error: auth.error || 'Not authorized' }),
      };
    }

    console.log('[lender-directory-refresh-background] authorized via ' + auth.via);
    const started = Date.now();
    let store;
    try {
      store = options.store || (options.getStore && options.getStore(event)) || openBlobStore(event);
    } catch (err) {
      const message = err && err.message ? err.message : 'Refresh failed';
      console.error('[lender-directory-refresh-background] store failed', message);
      return { statusCode: 500, body: JSON.stringify({ updated: false, error: message }) };
    }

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
      });
      const ms = Date.now() - started;
      if (result && result.updated) {
        console.log('[lender-directory-refresh-background] published ' + result.version + ' ' + ms + 'ms');
      } else if (result && result.reason === 'failed') {
        console.error('[lender-directory-refresh-background] failed ' + (result.error || '') + ' ' + ms + 'ms');
      } else {
        console.log('[lender-directory-refresh-background] finished ' + ((result && result.reason) || 'done') + ' ' + ms + 'ms');
      }
      return { statusCode: 200, body: JSON.stringify(result) };
    } catch (err) {
      const message = err && err.message ? err.message : 'Refresh failed';
      const ms = Date.now() - started;
      console.error('[lender-directory-refresh-background] failed ' + message + ' ' + ms + 'ms');
      if (store) {
        try {
          await appendLog(store, { status: 'failed', error: message, ms: ms });
        } catch (logErr) {
          console.error('[lender-directory-refresh-background] log failed', logErr && logErr.message ? logErr.message : logErr);
        }
      }
      return {
        statusCode: 500,
        body: JSON.stringify({ updated: false, error: message }),
      };
    }
  };
}

exports.createHandler = createHandler;
exports.handler = (event) => createHandler()(event);
