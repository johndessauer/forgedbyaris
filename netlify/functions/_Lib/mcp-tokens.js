// Token secrets. generateToken() returns the plaintext once. Everything
// persisted is the SHA-256 hex digest. A raw secret passed into the store
// is refused by mcp-store.

const crypto = require('crypto');
const {
  TOKEN_PREFIX,
  ALL_SCOPES,
  DEFAULT_MONTHLY_SPEND_CAP_CENTS,
  MAX_MONTHLY_SPEND_CAP_CENTS,
} = require('./mcp-config');

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function hashToken(secret) {
  return crypto.createHash('sha256').update(String(secret), 'utf8').digest('hex');
}

function generateToken() {
  const secret = TOKEN_PREFIX + base64url(crypto.randomBytes(32));
  return {
    token: secret,
    tokenHash: hashToken(secret),
    prefix: secret.slice(0, 16),
  };
}

function cleanName(value) {
  const name = String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return { error: 'Name this connection.' };
  if (name.length > 80) return { error: 'Connection name must be 80 characters or fewer.' };
  return { name };
}

function cleanScopes(value) {
  if (value == null) return { scopes: ALL_SCOPES.slice() };
  if (!Array.isArray(value) || value.length === 0) return { error: 'Pick at least one scope.' };
  const scopes = [];
  for (let i = 0; i < value.length; i += 1) {
    const id = String(value[i] == null ? '' : value[i]).trim();
    if (ALL_SCOPES.indexOf(id) === -1) return { error: 'Unknown scope.' };
    if (scopes.indexOf(id) === -1) scopes.push(id);
  }
  if (!scopes.length) return { error: 'Pick at least one scope.' };
  return { scopes };
}

function cleanSpendCap(value) {
  if (value == null || value === '') return { cents: DEFAULT_MONTHLY_SPEND_CAP_CENTS };
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > MAX_MONTHLY_SPEND_CAP_CENTS) {
    return { error: 'Monthly ceiling must be a whole number of cents from 0 to 1000000.' };
  }
  return { cents: n };
}

function bearerSecret(event) {
  const headers = (event && event.headers) || {};
  const raw = headers.authorization || headers.Authorization || '';
  const match = /^Bearer\s+(\S+)\s*$/i.exec(String(raw));
  if (!match) return '';
  return match[1];
}

module.exports = {
  hashToken,
  generateToken,
  cleanName,
  cleanScopes,
  cleanSpendCap,
  bearerSecret,
};
