// POST /api/aris-email-self
//
// Emails the signed-in member a note they asked ARIS to send them.
// The recipient is always the email on the verified Memberstack profile.
// Client fields named to, email, recipient, cc, or bcc are ignored.

const mail = require('../../../assets/js/aris-email-self');
const { json, preflight } = require('./http');
const { sendMemberEmail } = require('./ghl-member-email');

const STORE_NAME = 'aris-email-self';

function readBody(event) {
  try { return JSON.parse(event.body || '{}'); }
  catch (err) { return null; }
}

function memberEmail(member) {
  if (!member || typeof member !== 'object') return '';
  const raw = (member.auth && member.auth.email) || '';
  const email = String(raw).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  return email;
}

function emailUnverified(member) {
  if (!member || typeof member !== 'object') return true;
  if (member.verified === false) return true;
  if (member.emailVerified === false) return true;
  if (member.auth && member.auth.emailVerified === false) return true;
  return false;
}

function rateKey(memberId) {
  return 'member:' + memberId;
}

let memory = new Map();

function resetMemory() {
  memory = new Map();
}

function memoryStore() {
  return {
    async get(key) {
      return memory.has(key) ? memory.get(key) : null;
    },
    async set(key, value) {
      memory.set(key, value);
    },
  };
}

function isStoreUnavailable(err) {
  const msg = String((err && err.message) || err || '');
  return /not been configured|Missing Blobs|Cannot find module|blobs context|No such module/i.test(msg);
}

function openStore() {
  try {
    const { getStore } = require('@netlify/blobs');
    const store = getStore(STORE_NAME);
    return {
      async get(key) {
        return store.get(key, { type: 'json' });
      },
      async set(key, value) {
        await store.setJSON(key, value);
      },
    };
  } catch (err) {
    if (isStoreUnavailable(err)) return memoryStore();
    throw err;
  }
}

async function defaultGetMember(id) {
  if (!process.env.MEMBERSTACK_SECRET_KEY) {
    const err = new Error('Membership verification is not configured');
    err.statusCode = 503;
    throw err;
  }
  const admin = require('@memberstack/admin').init(process.env.MEMBERSTACK_SECRET_KEY);
  const res = await admin.members.retrieve({ id: id });
  return (res && res.data) || null;
}

function defaultEnforce(event) {
  return require('./membership').enforceMembership(event);
}

async function handle(event, deps) {
  if (!event || event.httpMethod === 'OPTIONS') return preflight();
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  const options = deps || {};
  const enforce = options.enforceMembership || defaultEnforce;
  const getMember = options.getMember || defaultGetMember;
  const env = options.env || process.env;
  const now = options.now ? options.now() : new Date();
  const store = options.store || openStore();

  let access;
  try {
    const gate = await enforce(event);
    if (gate && gate.response) return gate.response;
    access = gate && gate.access;
  } catch (err) {
    const status = err && err.statusCode ? err.statusCode : 401;
    return json(status, { error: err.message || 'Please log in again. Nothing was sent.' });
  }
  if (!access || !access.memberId) return json(401, { error: 'Please log in again. Nothing was sent.' });

  const body = readBody(event);
  if (!body || typeof body !== 'object') return json(400, { error: 'Invalid JSON body' });

  let member;
  try {
    member = await getMember(access.memberId);
  } catch (err) {
    return json(503, { error: 'Could not verify your account email. Nothing was sent.' });
  }
  const to = memberEmail(member);
  if (!to) return json(403, { error: 'Your FORGE account does not have an email address on file. Nothing was sent.' });
  // Unverified accounts stay blocked. The code only lets the Email me
  // button offer Memberstack's verification link. It does not send the note.
  if (emailUnverified(member)) {
    return json(403, {
      error: 'Verify the email on your FORGE account before ARIS can email you. Nothing was sent.',
      code: 'email_unverified',
    });
  }

  const validated = mail.validatePayload(body);
  if (validated.error) return json(400, { error: validated.error });

  const limits = mail.limitsFromEnv(env);
  const key = rateKey(access.memberId);
  let prior = [];
  try {
    const stored = await store.get(key);
    prior = stored && Array.isArray(stored.stamps) ? stored.stamps : [];
  } catch (err) {
    prior = [];
  }
  const gateLimit = mail.assessRate(prior, now, limits);
  if (!gateLimit.ok) return json(429, { error: gateLimit.error, code: 'rate_limited' });

  const rendered = mail.renderEmail(validated.payload);
  const send = options.sendEmail || function (message) {
    return sendMemberEmail({ env: env, fetch: options.fetch || global.fetch }, message);
  };

  let sent;
  try {
    sent = await send({
      to: to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      docType: rendered.docType,
    });
  } catch (err) {
    return json(503, { error: 'FORGE could not reach email delivery. Nothing was sent.' });
  }
  if (!sent || !sent.ok) {
    const status = sent && sent.code === 'email_unconfigured' ? 503 : 502;
    return json(status, {
      error: (sent && sent.error) || 'FORGE could not reach email delivery. Nothing was sent.',
      code: (sent && sent.code) || 'email_failed',
    });
  }

  try {
    await store.set(key, { stamps: gateLimit.stamps.concat([now.getTime()]) });
  } catch (err) {
    // The message already went out. A counter miss must not look like a failed send.
  }

  return json(200, {
    ok: true,
    sent: true,
    to: to,
    subject: rendered.subject,
    docType: rendered.docType,
    disclaimer: rendered.disclaimer,
    ignoredRecipient: !!validated.ignoredRecipient,
  });
}

function createHandler(deps) {
  return function handler(event) {
    return handle(event, deps || {});
  };
}

module.exports = {
  createHandler: createHandler,
  handle: handle,
  memberEmail: memberEmail,
  emailUnverified: emailUnverified,
  resetMemory: resetMemory,
  memoryStore: memoryStore,
  STORE_NAME: STORE_NAME,
};
