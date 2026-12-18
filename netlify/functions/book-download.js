// Gated book download. Membership comes from enforceMembership (the same
// Memberstack plan check as the other member functions). The education
// level comes from education-badges.js, the same badge rule as
// education-data.js: topics this member is allowed to take, plus any
// level already stored so a new topic does not take it away.
//
// Real Estate H2O requires Rookie or higher.
// Apartment Confidential and the Family Legacy Blueprint require Investor
// or higher. Mogul counts as both.
//
// Book bytes are read from the Netlify Blobs store "forge-books"
// (keys real-estate-h2o.pdf and apartment-confidential.pdf).
// A missing blob is a friendly 404, not a stack trace.
// The Family Legacy Blueprint also ships beside this function. That file is
// used only when the blob is missing, and only after the Investor check.
//
// Investor coaching is returned only from ?part=coaching, and only to a
// member who has Investor or higher. Mogul coaching is ?part=mogul-coaching
// and requires Mogul. The calendar URL is not embedded in public pages
// or public scripts. Both parts use the same booking link.

const path = require('path');
const fs = require('fs');
const { enforceMembership } = require('./_Lib/membership');
const { json, preflight } = require('./_Lib/http');
const {
  BOOK_STORE,
  BOOKS,
  LEVEL_LABEL,
  meetsLevel,
  denialMessage,
  missingMessage,
} = require('./_Lib/education-badges');

const COACHING_BOOKING_URL = 'https://calendar.app.google/eyhEYt8ApK1DAQWY6';
const COACHING_PARTS = {
  coaching: 'investor',
  'mogul-coaching': 'mogul',
};
const BOOK_FILE_DIR = path.join(__dirname, 'books');

function defaultGetStore(name) {
  const { getStore } = require('@netlify/blobs');
  return getStore(name);
}

async function defaultLoadBadges(memberId, access) {
  const { supabase } = require('./_Lib/supabase-client');
  const { persistNewlyEarned } = require('./_Lib/education-awards');
  const { data: modules, error: moduleError } = await supabase
    .from('education_modules')
    .select('id, category')
    .eq('published', true);
  if (moduleError) throw moduleError;
  const { data: progress, error: progressError } = await supabase
    .from('education_progress')
    .select('module_id, tier, passed')
    .eq('memberstack_id', memberId);
  if (progressError) throw progressError;
  return persistNewlyEarned(supabase, memberId, modules || [], progress || [], access || null);
}

async function readBlobBody(body) {
  if (!body) return null;
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks = [];
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      chunks.push(Buffer.from(step.value));
    }
    return Buffer.concat(chunks);
  }
  if (typeof body[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    for await (const chunk of body) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  }
  return null;
}

function bundledPdfPath(book) {
  if (!book || book.bundled !== true) return null;
  const name = book.blobKey;
  if (typeof name !== 'string' || !/^[a-z0-9.-]+\.pdf$/.test(name)) return null;
  const file = path.resolve(BOOK_FILE_DIR, name);
  if (path.dirname(file) !== path.resolve(BOOK_FILE_DIR)) return null;
  return file;
}

function readBundledPdf(book) {
  const file = bundledPdfPath(book);
  if (!file) return null;
  try {
    const bytes = fs.readFileSync(file);
    return bytes.length ? bytes : null;
  } catch (err) {
    if (err && err.code !== 'ENOENT') console.error('book-download bundled read failed:', err);
    return null;
  }
}

async function loadPdfBytes(book, openStore) {
  try {
    const store = openStore(BOOK_STORE);
    const raw = await store.get(book.blobKey, { type: 'stream' });
    const bytes = await readBlobBody(raw);
    if (bytes && bytes.length) return bytes;
  } catch (err) {
    console.error('book-download read failed:', err);
  }
  return readBundledPdf(book);
}

function pdfResponse(book, bytes) {
  return {
    statusCode: 200,
    isBase64Encoded: true,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${book.filename}"`,
      'Cache-Control': 'private, no-store',
    },
    body: bytes.toString('base64'),
  };
}

function createHandler(deps) {
  const options = deps || {};
  const enforce = options.enforceMembership || enforceMembership;
  const loadBadges = options.loadBadges || defaultLoadBadges;
  const openStore = options.getStore || defaultGetStore;

  return async function handler(event) {
    if (event.httpMethod === 'OPTIONS') return preflight();
    if (event.httpMethod !== 'GET' && event.httpMethod !== 'HEAD') {
      return json(405, { error: 'Method not allowed' });
    }

    const gate = await enforce(event);
    if (gate.response) return gate.response;

    const params = event.queryStringParameters || {};
    const book = BOOKS[params.book];
    if (!book) return json(400, { error: 'Unknown book.' });

    let badges;
    try {
      badges = await loadBadges(gate.access.memberId, gate.access);
    } catch (err) {
      console.error('book-download badge lookup failed:', err);
      return json(500, { error: 'Could not check your level. Try again in a moment.' });
    }

    if (!meetsLevel(badges, book.minLevel)) {
      return json(403, { error: denialMessage(book) });
    }

    if (Object.prototype.hasOwnProperty.call(COACHING_PARTS, params.part)) {
      if (book.id !== 'apartment-confidential') {
        return json(404, { error: 'This book does not include coaching calls.' });
      }
      const minLevel = COACHING_PARTS[params.part];
      if (!meetsLevel(badges, minLevel)) {
        return json(403, { error: `Earn the ${LEVEL_LABEL[minLevel]} level to book a coaching call.` });
      }
      return json(200, {
        url: COACHING_BOOKING_URL,
        callsUsed: 0,
        callsTotal: 3,
        callsNote: 'Placeholder. This count is not tracked.',
      });
    }
    if (params.part) return json(400, { error: 'Unknown book request.' });

    const bytes = await loadPdfBytes(book, openStore);
    if (!bytes || !bytes.length) return json(404, { error: missingMessage(book) });

    if (event.httpMethod === 'HEAD') {
      return {
        statusCode: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${book.filename}"`,
          'Cache-Control': 'private, no-store',
        },
        body: '',
      };
    }
    return pdfResponse(book, bytes);
  };
}

module.exports = {
  handler: createHandler(),
  createHandler,
  COACHING_BOOKING_URL,
  COACHING_PARTS,
  readBlobBody,
  bundledPdfPath,
};
