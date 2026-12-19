// Property watch API.
//
//   GET  ?action=demo          example data, no login (deploy-preview review)
//   GET  ?action=pause&token=  pause one watch from an email link
//   GET  ?action=list          this member's watches and matches
//   POST { action: create|update|pause|resume|delete }
//
// Email and the scheduled job stay off until their env flags are set.
// This API still lets a signed-in member save a watch.

const crypto = require('crypto');
const { json, preflight } = require('./_Lib/http');
const { enforceMembership } = require('./_Lib/membership');
const shared = require('../../assets/js/property-watch-shared');
const store = require('./_Lib/property-watch-store');

function originOf(event, env) {
  const headers = (event && event.headers) || {};
  const proto = headers['x-forwarded-proto'] || 'https';
  const host = headers.host || headers.Host;
  if (host) return proto + '://' + host;
  return String((env && env.URL) || 'https://forgedbyaris.com').replace(/\/$/, '');
}

function tokenSecret(env) {
  return String((env && env.PROPERTY_WATCH_TOKEN_SECRET) || '');
}

function pauseToken(env, watchId, memberId) {
  const secret = tokenSecret(env);
  if (!secret) return '';
  const exp = Date.now() + 180 * 24 * 3600 * 1000;
  const payload = Buffer.from(JSON.stringify({ w: watchId, m: memberId, exp: exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return payload + '.' + sig;
}

function readPauseToken(env, token) {
  const secret = tokenSecret(env);
  if (!secret || !token || String(token).indexOf('.') === -1) return null;
  const splitAt = String(token).indexOf('.');
  const payload = String(token).slice(0, splitAt);
  const sig = String(token).slice(splitAt + 1);
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let body;
  try { body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
  catch (err) { return null; }
  if (!body || !body.w || !body.m || Number(body.exp) < Date.now()) return null;
  return { watchId: body.w, memberId: body.m };
}

function html(status, body) {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    body: body,
  };
}

function pausePage(ok) {
  const title = ok ? 'Saved search paused' : 'This link is no longer valid';
  const copy = ok
    ? 'ARIS will stop checking this market. You can resume it from Saved Searches in Property Search.'
    : 'Ask ARIS from Property Search if you still want this saved search paused.';
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>' + title + '</title></head>'
    + '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0D1B2A;color:#fff;font-family:Inter,Arial,sans-serif;">'
    + '<div style="max-width:420px;padding:32px;text-align:center;">'
    + '<div style="color:#C89B3C;letter-spacing:2px;font-size:12px;">FORGE</div>'
    + '<h1 style="font-size:28px;">' + title + '</h1>'
    + '<p style="color:#C9D2DC;line-height:1.5;">' + copy + '</p>'
    + '<p><a href="/property-search.html#saved-searches" style="color:#FF6B2B;">Back to Saved Searches</a></p>'
    + '</div></body></html>';
}

function clientError(err) {
  console.error('property-watches', err && err.message ? err.message : err);
  if (store.isMissingTable(err)) return json(503, { error: 'Saved searches are not set up yet.' });
  return json(500, { error: 'Saved searches are temporarily unavailable.' });
}

function createHandler(options) {
  const opts = options || {};
  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    const env = opts.env || process.env;
    const params = event.queryStringParameters || {};
    const action = params.action || '';

    if (event.httpMethod === 'GET' && action === 'demo') {
      const payload = shared.demoPayload(shared.flagsFromEnv(env));
      const origin = originOf(event, env);
      payload.emailHtml = shared.renderEmailHtml({
        matches: payload.matches,
        note: payload.note,
        market: 'Milwaukee, WI',
        frequency: 'daily',
        tone: 'friendly',
        origin: origin,
        unsubscribeUrl: origin + '/api/property-watches?action=pause&token=example',
      });
      return json(200, payload);
    }

    const supabase = opts.supabase || require('./_Lib/supabase-client').supabase;

    if (event.httpMethod === 'GET' && action === 'pause') {
      const parsed = readPauseToken(env, params.token);
      if (!parsed) return html(400, pausePage(false));
      try {
        const updated = await store.updateWatch(supabase, parsed.memberId, parsed.watchId, { status: 'paused' });
        return html(updated ? 200 : 404, pausePage(!!updated));
      } catch (err) {
        console.error('property-watches pause', err && err.message);
        return html(500, pausePage(false));
      }
    }

    const enforce = opts.enforceMembership || enforceMembership;
    const gate = await enforce(event);
    if (gate.response) return gate.response;
    const memberId = gate.access.memberId;

    try {
      if (event.httpMethod === 'GET') {
        const listed = await store.listForMember(supabase, memberId);
        const extra = await store.extraSlots(supabase, memberId);
        const status = shared.capStatus(listed.watches.length, !!gate.access.empire, extra, shared.flagsFromEnv(env));
        return json(200, Object.assign({ demo: false }, status, {
          watches: listed.watches,
          matches: listed.matches,
          note: listed.note,
        }));
      }

      if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
      const payload = JSON.parse(event.body || '{}');
      const name = payload.action;

      if (name === 'create') {
        const input = shared.normalizeWatchInput(payload);
        if (input.error) return json(400, { error: input.error });
        const listed = await store.listForMember(supabase, memberId);
        const extra = await store.extraSlots(supabase, memberId);
        const flags = shared.flagsFromEnv(env);
        const status = shared.capStatus(listed.watches.length, !!gate.access.empire, extra, flags);
        if (status.atLimit) {
          return json(403, {
            error: status.upgrade.message,
            upgrade: status.upgrade,
            offer: status.offer,
            cap: status.cap,
            used: status.used,
          });
        }
        const watch = await store.insertWatch(supabase, memberId, input);
        const next = shared.capStatus(listed.watches.length + 1, !!gate.access.empire, extra, flags);
        return json(201, { watch: watch, cap: next.cap, used: next.used, atLimit: next.atLimit, upgrade: next.upgrade, offer: next.offer });
      }

      if (!payload.id) return json(400, { error: 'id is required' });

      if (name === 'pause' || name === 'resume') {
        const watch = await store.updateWatch(supabase, memberId, payload.id, {
          status: name === 'pause' ? 'paused' : 'active',
        });
        if (!watch) return json(404, { error: 'Saved search not found' });
        return json(200, { watch: watch });
      }

      if (name === 'delete') {
        await store.deleteWatch(supabase, memberId, payload.id);
        return json(200, { deleted: true });
      }

      if (name === 'update') {
        const input = shared.normalizeWatchInput(payload);
        if (input.error) return json(400, { error: input.error });
        const watch = await store.updateWatch(supabase, memberId, payload.id, {
          market: input.market,
          strategies: input.strategies,
          filters: input.filters,
          frequency: input.frequency,
          tone: input.tone,
          email_opt_in: input.emailOptIn,
        });
        if (!watch) return json(404, { error: 'Saved search not found' });
        return json(200, { watch: watch });
      }

      return json(400, { error: 'Unknown action' });
    } catch (err) {
      return clientError(err);
    }
  };
}

exports.createHandler = createHandler;
exports.handler = createHandler();
exports.pauseToken = pauseToken;
exports.readPauseToken = readPauseToken;
exports.originOf = originOf;
