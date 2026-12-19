// Shared validation and presentation for bot-uploaded Agent Inbox and
// Deal CRM attachments. Bytes travel as base64 through MCP, then land
// in the private agent-attachments bucket under the member's prefix.

const crypto = require('crypto');

const BUCKET = 'agent-attachments';
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_INBOX_ATTACHMENTS = 5;
const MAX_DEAL_ATTACHMENTS = 20;
const MAX_STAGE_ATTACHMENTS = 3;
const MAX_FILE_NAME = 120;
const LIST_DEFAULT = 25;
const LIST_MAX = 50;
const SIGNED_URL_SECONDS = 300;

const BLOCKED_EXTENSIONS = Object.freeze([
  'html', 'htm', 'svg', 'js', 'mjs', 'cjs', 'exe', 'sh', 'bash', 'zip',
  'gz', 'rar', '7z', 'php', 'asp', 'aspx', 'jsp', 'cgi', 'bat', 'cmd',
  'com', 'dll', 'msi', 'jar', 'wasm', 'xml', 'xhtml',
]);

const TYPE_RULES = Object.freeze([
  { ext: 'pdf', mime: 'application/pdf', aliases: ['application/pdf'] },
  { ext: 'png', mime: 'image/png', aliases: ['image/png'] },
  { ext: 'jpg', mime: 'image/jpeg', aliases: ['image/jpeg', 'image/jpg'] },
  { ext: 'jpeg', mime: 'image/jpeg', aliases: ['image/jpeg', 'image/jpg'] },
  { ext: 'webp', mime: 'image/webp', aliases: ['image/webp'] },
  { ext: 'csv', mime: 'text/csv', aliases: ['text/csv', 'application/csv'] },
  { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', aliases: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] },
  { ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', aliases: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'] },
  { ext: 'txt', mime: 'text/plain', aliases: ['text/plain'] },
  { ext: 'md', mime: 'text/markdown', aliases: ['text/markdown'] },
]);

const RULES_BY_EXT = {};
TYPE_RULES.forEach((rule) => { RULES_BY_EXT[rule.ext] = rule; });

const MISSING_TABLES_MESSAGE = 'File attachments are not ready yet. Run sql/migrations/add-agent-attachments.sql, then try again.';

class AttachmentError extends Error {
  constructor(message, statusCode, code) {
    super(message);
    this.name = 'AttachmentError';
    this.statusCode = statusCode || 400;
    this.code = code || 'invalid';
  }
}

function isMissingRelation(error) {
  if (!error) return false;
  const code = String(error.code || error.status || '');
  const message = String(error.message || error.details || error.hint || '');
  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST204') return true;
  return /does not exist|Could not find the table|schema cache|Bucket not found/i.test(message);
}

function clip(value, max) {
  const text = String(value == null ? '' : value).replace(/\u0000/g, '').trim();
  if (!text) return '';
  return text.length > max ? text.slice(0, max) : text;
}

function extensionOf(filename) {
  const base = String(filename || '').split(/[/\\]/).pop() || '';
  const dot = base.lastIndexOf('.');
  if (dot < 1) return '';
  return base.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sanitizeMemberId(memberId) {
  const id = String(memberId || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!id) throw new AttachmentError('Sign in again, then retry.', 401, 'auth');
  return id;
}

function sanitizeFileName(name) {
  let base = String(name || '').split(/[/\\]/).pop() || '';
  base = base.replace(/[\u0000-\u001f\u007f]/g, '');
  base = base.replace(/^\.+/, '');
  base = base.replace(/[^A-Za-z0-9._ -]+/g, '-').replace(/-{2,}/g, '-');
  base = base.replace(/^[-.\s]+/, '').replace(/[-.\s]+$/, '');
  if (!base) base = 'file';
  if (base.length > MAX_FILE_NAME) {
    const ext = extensionOf(base);
    const suffix = ext ? '.' + ext : '';
    const keep = Math.max(1, MAX_FILE_NAME - suffix.length);
    base = base.slice(0, keep).replace(/[-.\s]+$/, '') + suffix;
    if (base.length > MAX_FILE_NAME) base = base.slice(0, MAX_FILE_NAME);
  }
  return base || 'file';
}

function normalizeMime(value) {
  return String(value || '').split(';')[0].trim().toLowerCase();
}

function ruleFor(fileName, mimeType) {
  const ext = extensionOf(fileName);
  if (!ext) throw new AttachmentError('That file needs a supported extension.', 400, 'bad_type');
  if (BLOCKED_EXTENSIONS.indexOf(ext) !== -1) {
    throw new AttachmentError('That file type is not allowed.', 400, 'bad_type');
  }
  const rule = RULES_BY_EXT[ext];
  if (!rule) throw new AttachmentError('That file type is not allowed.', 400, 'bad_type');
  const mime = normalizeMime(mimeType);
  if (!mime || rule.aliases.indexOf(mime) === -1) {
    throw new AttachmentError('File type and MIME type do not match.', 400, 'bad_type');
  }
  return { ext, mime: rule.mime, rule };
}

function looksLikeHtml(buffer) {
  const start = buffer.slice(0, 240).toString('utf8').trim().toLowerCase();
  return start.startsWith('<!doctype html') || start.startsWith('<html') || start.startsWith('<svg') || start.startsWith('<script');
}

function assertMagic(buffer, ext) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new AttachmentError('Choose a file that is not empty.', 400, 'empty');
  }
  if (ext === 'pdf' && buffer.slice(0, 5).toString('latin1') !== '%PDF-') {
    throw new AttachmentError('That file is not a valid PDF.', 400, 'bad_type');
  }
  if (ext === 'png' && !(buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)) {
    throw new AttachmentError('That file is not a valid PNG.', 400, 'bad_type');
  }
  if ((ext === 'jpg' || ext === 'jpeg') && !(buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)) {
    throw new AttachmentError('That file is not a valid JPEG.', 400, 'bad_type');
  }
  if (ext === 'webp') {
    const riff = buffer.slice(0, 4).toString('latin1') === 'RIFF';
    const webp = buffer.slice(8, 12).toString('latin1') === 'WEBP';
    if (!riff || !webp) throw new AttachmentError('That file is not a valid WEBP.', 400, 'bad_type');
  }
  if ((ext === 'xlsx' || ext === 'docx') && !(buffer[0] === 0x50 && buffer[1] === 0x4b)) {
    throw new AttachmentError('That file is not a valid Office document.', 400, 'bad_type');
  }
  if ((ext === 'txt' || ext === 'md' || ext === 'csv') && looksLikeHtml(buffer)) {
    throw new AttachmentError('That file type is not allowed.', 400, 'bad_type');
  }
}

function decodeBase64(value) {
  const raw = String(value == null ? '' : value).replace(/\s/g, '');
  if (!raw) throw new AttachmentError('content_base64 is required.', 400, 'invalid');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length % 4 !== 0) {
    throw new AttachmentError('content_base64 must be valid base64.', 400, 'invalid');
  }
  const buffer = Buffer.from(raw, 'base64');
  if (!buffer.length) throw new AttachmentError('Choose a file that is not empty.', 400, 'empty');
  if (buffer.length > MAX_BYTES) {
    throw new AttachmentError('File is too large. Max 4 MB.', 400, 'too_large');
  }
  return buffer;
}

function cleanUuid(value, field) {
  const id = String(value == null ? '' : value).trim();
  if (!id) return { value: null };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
  const testId = /^[A-Za-z0-9_-]{3,80}$/.test(id);
  if (!uuid && !testId) return { error: (field || 'id') + ' is not valid.' };
  return { value: id };
}

function requireTarget(inboxItemId, dealId) {
  const inbox = cleanUuid(inboxItemId, 'inbox_item_id');
  if (inbox.error) return inbox;
  const deal = cleanUuid(dealId, 'deal_id');
  if (deal.error) return deal;
  if (!inbox.value && !deal.value) {
    return { error: 'Attach the file to an Agent Inbox item, a Deal CRM deal, or both.' };
  }
  return { inboxItemId: inbox.value, dealId: deal.value };
}

function storagePath(memberId, fileName, nonce) {
  const id = sanitizeMemberId(memberId);
  const safe = sanitizeFileName(fileName);
  const token = nonce || crypto.randomUUID();
  if (!/^[A-Za-z0-9-]{8,80}$/.test(token)) {
    throw new AttachmentError('Could not store that file.', 500, 'path');
  }
  const path = id + '/' + token + '-' + safe;
  if (path.includes('..') || path.includes('\\') || path.startsWith('/')) {
    throw new AttachmentError('That file path is not valid.', 400, 'bad_path');
  }
  return path;
}

function assertMemberPath(memberId, objectPath) {
  const path = String(objectPath || '');
  if (!path || path.length > 240 || path.includes('..') || path.includes('\\') || path.startsWith('/') || path.includes('\0')) {
    throw new AttachmentError('That file path is not valid.', 400, 'bad_path');
  }
  const prefix = sanitizeMemberId(memberId) + '/';
  if (!path.startsWith(prefix)) throw new AttachmentError('That file path is not valid.', 403, 'bad_path');
  return path;
}

function validateUpload(input) {
  const body = input && typeof input === 'object' ? input : {};
  const rawName = body.file_name || body.fileName;
  if (rawName == null || String(rawName).trim() === '') {
    throw new AttachmentError('file_name is required.', 400, 'invalid');
  }
  const fileName = sanitizeFileName(rawName);
  const typed = ruleFor(rawName, body.mime_type || body.mimeType);
  const buffer = decodeBase64(body.content_base64 || body.contentBase64);
  assertMagic(buffer, typed.ext);
  const target = requireTarget(body.inbox_item_id || body.inboxItemId, body.deal_id || body.dealId);
  if (target.error) throw new AttachmentError(target.error, 400, 'invalid');
  return {
    fileName: fileName,
    mimeType: typed.mime,
    ext: typed.ext,
    buffer,
    sizeBytes: buffer.length,
    inboxItemId: target.inboxItemId,
    dealId: target.dealId,
  };
}

function validateStageAttachments(list) {
  if (list == null || list === '') return { value: [] };
  if (!Array.isArray(list)) return { error: 'attachments must be an array.' };
  if (list.length > MAX_STAGE_ATTACHMENTS) {
    return { error: 'Attach up to 3 files on stage_agent_action. Use forge_upload_attachment for more.' };
  }
  const files = [];
  let total = 0;
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { error: 'Each attachment needs file_name, mime_type, and content_base64.' };
    }
    try {
      const typed = ruleFor(item.file_name || item.fileName, item.mime_type || item.mimeType);
      const buffer = decodeBase64(item.content_base64 || item.contentBase64);
      assertMagic(buffer, typed.ext);
      total += buffer.length;
      if (total > MAX_BYTES) {
        return { error: 'Inline attachments must stay within 4 MB total. Use forge_upload_attachment for larger files.' };
      }
      files.push({
        fileName: sanitizeFileName(item.file_name || item.fileName),
        mimeType: typed.mime,
        ext: typed.ext,
        buffer,
        sizeBytes: buffer.length,
      });
    } catch (err) {
      return { error: err && err.message ? err.message : 'That attachment is not valid.' };
    }
  }
  return { value: files };
}

function clampLimit(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return LIST_DEFAULT;
  return Math.max(1, Math.min(LIST_MAX, Math.floor(n)));
}

function presentAttachment(row) {
  if (!row) return null;
  return {
    id: row.id,
    file_name: row.file_name || row.fileName,
    mime_type: row.mime_type || row.mimeType,
    size_bytes: row.size_bytes != null ? row.size_bytes : row.sizeBytes,
    inbox_item_id: row.inbox_item_id || row.inboxItemId || null,
    deal_id: row.deal_id || row.dealId || null,
    uploaded_by: row.uploaded_by || row.uploadedBy || 'bot',
    created_at: row.created_at || row.createdAt,
  };
}

function formatBytes(size) {
  const n = Number(size) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

function fileBadge(mime, fileName) {
  const ext = extensionOf(fileName);
  if (ext === 'pdf' || mime === 'application/pdf') return 'PDF';
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || String(mime || '').indexOf('image/') === 0) return 'IMG';
  if (ext === 'csv' || ext === 'xlsx') return 'SHEET';
  if (ext === 'docx') return 'DOC';
  if (ext === 'md') return 'MD';
  return 'TXT';
}

module.exports = {
  BUCKET,
  MAX_BYTES,
  MAX_INBOX_ATTACHMENTS,
  MAX_DEAL_ATTACHMENTS,
  MAX_STAGE_ATTACHMENTS,
  MAX_FILE_NAME,
  LIST_DEFAULT,
  LIST_MAX,
  SIGNED_URL_SECONDS,
  BLOCKED_EXTENSIONS,
  TYPE_RULES,
  MISSING_TABLES_MESSAGE,
  AttachmentError,
  isMissingRelation,
  clip,
  extensionOf,
  sanitizeMemberId,
  sanitizeFileName,
  normalizeMime,
  ruleFor,
  decodeBase64,
  cleanUuid,
  requireTarget,
  storagePath,
  assertMemberPath,
  validateUpload,
  validateStageAttachments,
  clampLimit,
  presentAttachment,
  formatBytes,
  fileBadge,
};
