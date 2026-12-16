// Background watcher. The -background.js name lets the purchase loop run
// longer than the scheduled trigger. It still no-ops unless
// PROPERTY_WATCH_RUN=1, and it does not call PropertyRadar without a key.
// Email sends only when PROPERTY_WATCH_EMAILS=1.

const auth = require('./_Lib/property-watch-auth');
const shared = require('../../assets/js/property-watch-shared');
const radar = require('./_Lib/property-watch-radar');
const store = require('./_Lib/property-watch-store');
const cycle = require('./_Lib/property-watch-run');
const mail = require('./_Lib/property-watch-mail');

function memberEmailLookup(env) {
  return async function memberEmail(memberId) {
    if (!env.MEMBERSTACK_SECRET_KEY || !memberId) return '';
    const admin = require('@memberstack/admin').init(env.MEMBERSTACK_SECRET_KEY);
    const res = await admin.members.retrieve({ id: memberId });
    const member = res && res.data;
    return String((member && member.auth && member.auth.email) || (member && member.email) || '');
  };
}

function openCache() {
  const memory = new Map();
  const local = {
    async get(key) { return memory.has(key) ? memory.get(key) : null; },
    async set(key, value) { memory.set(key, value); },
  };
  try {
    const storeApi = require('@netlify/blobs').getStore('property-watch-cache');
    return {
      async get(key) {
        try { return await storeApi.get(key, { type: 'json' }); }
        catch (err) { return local.get(key); }
      },
      async set(key, value) {
        try { await storeApi.setJSON(key, value); }
        catch (err) { await local.set(key, value); }
      },
    };
  } catch (err) {
    return local;
  }
}

function createHandler(options) {
  const opts = options || {};
  return async function handler(event) {
    const env = opts.env || process.env;
    const nowMs = typeof opts.clock === 'function' ? Number(opts.clock()) : Date.now();
    if (!opts.skipAuth) {
      const gate = auth.authorize(event || {}, env, nowMs);
      if (!gate.ok) {
        console.error('[property-watch-run-background] rejected', gate.status || 401);
        return { statusCode: gate.status || 401, body: JSON.stringify({ error: gate.error || 'Not authorized' }) };
      }
    }
    if (!shared.flagOn(env.PROPERTY_WATCH_RUN)) {
      return { statusCode: 200, body: JSON.stringify({ skipped: true, reason: 'off' }) };
    }
    if (!env.PROPERTYRADAR_API_KEY) {
      console.error('[property-watch-run-background] PROPERTYRADAR_API_KEY is not set');
      return { statusCode: 200, body: JSON.stringify({ skipped: true, reason: 'no PropertyRadar key' }) };
    }

    const supabase = opts.supabase || require('./_Lib/supabase-client').supabase;
    const fetchImpl = opts.fetch || fetch;
    const cache = opts.cache || openCache();
    const origin = String(env.URL || 'https://forgedbyaris.com').replace(/\/$/, '');
    const deps = store.cycleDeps({
      supabase: supabase,
      env: env,
      now: opts.now || new Date(nowMs),
      cacheGet: function (key) { return cache.get(key); },
      cacheSet: function (key, value) { return cache.set(key, value); },
      fetchProperties: opts.fetchProperties || function (criteria, limit, start) {
        return radar.fetchProperties(env, fetchImpl, criteria, limit, start);
      },
      memberEmail: opts.memberEmail || memberEmailLookup(env),
      sendBudgetAlert: opts.sendBudgetAlert || function () {
        return mail.sendBudgetAlert({ env: env, fetch: fetchImpl });
      },
      sendEmail: opts.sendEmail || async function (digest) {
        const { pauseToken } = require('./property-watches');
        const token = pauseToken(env, digest.watch.id, digest.watch.memberstackId || digest.watch.memberstack_id);
        const unsubscribeUrl = token ? (origin + '/api/property-watches?action=pause&token=' + encodeURIComponent(token)) : '';
        const html = shared.renderEmailHtml({
          matches: digest.matches,
          note: digest.note,
          market: digest.watch.market,
          frequency: digest.watch.frequency,
          tone: digest.watch.tone,
          origin: origin,
          unsubscribeUrl: unsubscribeUrl,
        });
        return mail.sendDigest({ env: env, fetch: fetchImpl }, {
          to: digest.to,
          subject: mail.digestSubject(digest.watch.market, digest.matches.length),
          html: html,
        });
      },
      subject: function (digest) { return mail.digestSubject(digest.watch.market, digest.matches.length); },
    });
    if (opts.deps) Object.assign(deps, opts.deps);

    try {
      const summary = await cycle.runCycle(deps);
      console.log('[property-watch-run-background] purchased=' + summary.purchased + ' matches=' + summary.matches + ' emails=' + summary.emails);
      return { statusCode: 200, body: JSON.stringify(summary) };
    } catch (err) {
      console.error('[property-watch-run-background]', err && err.message ? err.message : err);
      return { statusCode: 500, body: JSON.stringify({ error: 'Watch run failed' }) };
    }
  };
}

exports.createHandler = createHandler;
exports.handler = createHandler();
