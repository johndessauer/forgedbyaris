// FORGE member email through the same GoHighLevel location the property
// watch digests use (GHL_API_KEY + GHL_LOCATION_ID, Conversations email API).
//
// Optional from / provider, in order:
//   ARIS_EMAIL_FROM, PROPERTY_WATCH_EMAIL_FROM
//   ARIS_EMAIL_PROVIDER_ID, PROPERTY_WATCH_EMAIL_PROVIDER_ID
//
// Missing GHL credentials return a clear skip. This module never invents
// a delivered message.

const GHL_BASE = 'https://services.leadconnectorhq.com';
const GHL_VERSION = '2021-07-28';

const UNCONFIGURED = 'Email is not configured on this FORGE environment yet. Nothing was sent.';
const FAILED = 'FORGE could not reach email delivery. Nothing was sent.';

function contactIdFrom(data) {
  if (!data || typeof data !== 'object') return '';
  return String((data.contact && data.contact.id) || data.id || '');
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

async function sendMemberEmail(deps, message) {
  const env = (deps && deps.env) || {};
  const note = message || {};
  if (!env.GHL_API_KEY || !env.GHL_LOCATION_ID) {
    return { ok: false, code: 'email_unconfigured', error: UNCONFIGURED };
  }
  if (typeof (deps && deps.fetch) !== 'function') {
    return { ok: false, code: 'email_unconfigured', error: UNCONFIGURED };
  }
  if (!note.to || !note.subject || !note.html) {
    return { ok: false, code: 'email_invalid', error: 'ARIS could not build that email. Nothing was sent.' };
  }
  try {
    const up = await ghl(deps.fetch, env, 'POST', '/contacts/upsert', {
      email: note.to,
      locationId: env.GHL_LOCATION_ID,
    });
    const contactId = contactIdFrom(up.data);
    if (!up.ok || !contactId) {
      return { ok: false, code: 'email_failed', error: FAILED, status: up.status };
    }
    const body = {
      type: 'Email',
      contactId: contactId,
      emailTo: note.to,
      subject: note.subject,
      html: note.html,
      message: note.text || '',
    };
    const from = env.ARIS_EMAIL_FROM || env.PROPERTY_WATCH_EMAIL_FROM;
    const provider = env.ARIS_EMAIL_PROVIDER_ID || env.PROPERTY_WATCH_EMAIL_PROVIDER_ID;
    if (from) body.emailFrom = from;
    if (provider) body.conversationProviderId = provider;
    const sent = await ghl(deps.fetch, env, 'POST', '/conversations/messages', body);
    if (!sent.ok) return { ok: false, code: 'email_failed', error: FAILED, status: sent.status };
    return { ok: true, status: sent.status, contactId: contactId };
  } catch (err) {
    return { ok: false, code: 'email_failed', error: FAILED };
  }
}

module.exports = {
  UNCONFIGURED: UNCONFIGURED,
  FAILED: FAILED,
  sendMemberEmail: sendMemberEmail,
};
