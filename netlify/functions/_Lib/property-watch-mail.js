// Member digest email and the 80% budget alert.
//
// FORGE does not send member email bodies from this repo today. GoHighLevel
// is used to upsert a contact and add a tag, and a workflow John built sends
// the actual email (comps budget alerts, dunning, unlock tags). A digest has
// a different body every time, so a tag cannot carry the property list.
//
// The send path below uses the FORGE GHL location only
// (GHL_API_KEY + GHL_LOCATION_ID) and the Conversations email API. It stays
// off until PROPERTY_WATCH_EMAILS=1. Digests are still stored, so the site
// shows the same matches either way.
//
// The budget warning reuses the comps-alert pattern: upsert with no tags,
// remove then add one tag, and let the existing GHL workflow email John
// and Simon. Recipients are PROPERTY_WATCH_ALERT_EMAILS, or
// COMPS_ALERT_EMAILS when that list is already the two of them.

const shared = require('../../../assets/js/property-watch-shared');

const GHL_BASE = 'https://services.leadconnectorhq.com';
const GHL_VERSION = '2021-07-28';
const BUDGET_TAG = 'forge-property-watch-budget-80';

function alertEmails(env) {
  const raw = (env && (env.PROPERTY_WATCH_ALERT_EMAILS || env.COMPS_ALERT_EMAILS)) || '';
  return String(raw).split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
}

async function ghl(fetchImpl, env, method, path, body) {
  const res = await fetchImpl(GHL_BASE + path, {
    method: method,
    headers: {
      Authorization: 'Bearer ' + env.GHL_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Version: GHL_VERSION,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (err) { data = null; }
  return { status: res.status, ok: res.ok, data: data };
}

function contactIdFrom(data) {
  if (!data || typeof data !== 'object') return '';
  return String((data.contact && data.contact.id) || data.id || '');
}

async function sendBudgetAlert(deps) {
  const env = deps.env || {};
  const fetchImpl = deps.fetch;
  const log = deps.log || console;
  const emails = alertEmails(env);
  if (!env.GHL_API_KEY || !env.GHL_LOCATION_ID) {
    log.error('Property watch budget alert: GHL env vars missing');
    return { sent: 0, skipped: 'missing GHL env vars' };
  }
  if (!emails.length) {
    log.error('Property watch budget alert: no recipient emails');
    return { sent: 0, skipped: 'no alert emails' };
  }
  let sent = 0;
  for (let i = 0; i < emails.length; i++) {
    try {
      const up = await ghl(fetchImpl, env, 'POST', '/contacts/upsert', {
        email: emails[i],
        locationId: env.GHL_LOCATION_ID,
      });
      const contactId = contactIdFrom(up.data);
      if (!up.ok || !contactId) {
        log.error('Property watch budget alert: upsert failed', up.status);
        continue;
      }
      await ghl(fetchImpl, env, 'DELETE', '/contacts/' + contactId + '/tags', { tags: [BUDGET_TAG] });
      const add = await ghl(fetchImpl, env, 'POST', '/contacts/' + contactId + '/tags', { tags: [BUDGET_TAG] });
      if (add.ok) sent += 1;
      else log.error('Property watch budget alert: add tag failed', add.status);
    } catch (err) {
      log.error('Property watch budget alert: request error', err && err.message);
    }
  }
  return { sent: sent, tag: BUDGET_TAG };
}

async function sendDigest(deps, digest) {
  const env = deps.env || {};
  if (!shared.flagOn(env.PROPERTY_WATCH_EMAILS)) {
    return { ok: false, skipped: 'PROPERTY_WATCH_EMAILS is off' };
  }
  if (!env.GHL_API_KEY || !env.GHL_LOCATION_ID) {
    return { ok: false, skipped: 'missing GHL env vars' };
  }
  if (!digest || !digest.to) return { ok: false, skipped: 'no recipient' };
  const fetchImpl = deps.fetch;
  const up = await ghl(fetchImpl, env, 'POST', '/contacts/upsert', {
    email: digest.to,
    locationId: env.GHL_LOCATION_ID,
  });
  const contactId = contactIdFrom(up.data);
  if (!up.ok || !contactId) return { ok: false, skipped: 'upsert failed', status: up.status };
  const body = {
    type: 'Email',
    contactId: contactId,
    emailTo: digest.to,
    subject: digest.subject,
    html: digest.html,
  };
  if (env.PROPERTY_WATCH_EMAIL_FROM) body.emailFrom = env.PROPERTY_WATCH_EMAIL_FROM;
  if (env.PROPERTY_WATCH_EMAIL_PROVIDER_ID) body.conversationProviderId = env.PROPERTY_WATCH_EMAIL_PROVIDER_ID;
  const sent = await ghl(fetchImpl, env, 'POST', '/conversations/messages', body);
  return { ok: !!sent.ok, status: sent.status, contactId: contactId };
}

function digestSubject(market, count) {
  const n = Number(count) || 0;
  const where = market ? ' in ' + market : '';
  return n + ' new ' + (n === 1 ? 'match' : 'matches') + where;
}

module.exports = {
  BUDGET_TAG,
  alertEmails,
  sendBudgetAlert,
  sendDigest,
  digestSubject,
};
