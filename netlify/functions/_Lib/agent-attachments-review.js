// ARIS review of a bot-uploaded Agent Inbox or Deal CRM attachment.
// Bytes stay in the private agent-attachments bucket. Extraction reuses
// the same PDF, spreadsheet, Word, and image path ARIS chat already uses.

const attachLib = require('./agent-attachments');
const uploads = require('./member-uploads');
const buyBoxLib = require('./buy-box');

const MODEL = 'claude-sonnet-4-6';
const MAX_TOKENS = 900;
const MAX_PROMPT_CHARS = 500;
const MAX_CONTEXT_CHARS = 4000;

const SYSTEM_PROMPT = [
  'You are ARIS, John Dessauer\'s FORGE deal coach.',
  'Review the attached file for this real estate investor in a concise, practical, investor-focused voice.',
  'Use the member\'s Investor Buy Box, linked deal, and Agent Inbox draft when they are provided.',
  'Do not invent numbers, comps, or facts that are not in the file or the context.',
  'If the file is thin, say what is missing.',
  'Return exactly these four labeled sections, with no preamble and no extra headings:',
  'Quick Take',
  '1-2 sentences.',
  'What Looks Strong',
  '2-3 bullets.',
  'Risks / Red Flags / Missing Info',
  '2-3 bullets.',
  'Suggested Next Move',
  '1-2 concrete steps.',
].join('\n');

function reviewError(message, statusCode, code) {
  return new attachLib.AttachmentError(message, statusCode, code);
}

function clipText(value, max) {
  return attachLib.clip(value, max);
}

function formatDealContext(deal) {
  if (!deal || typeof deal !== 'object') return '';
  const lines = [];
  const address = deal.property_address || deal.address;
  if (address) lines.push('Address: ' + address);
  const dealType = deal.deal_type || deal.dealType;
  if (dealType) lines.push('Deal type: ' + dealType);
  if (deal.stage) lines.push('Stage: ' + deal.stage);
  if (deal.closing_date || deal.closingDate) lines.push('Closing date: ' + (deal.closing_date || deal.closingDate));
  const nums = deal.deal_numbers || deal.dealNumbers;
  if (nums && typeof nums === 'object' && !Array.isArray(nums)) {
    Object.keys(nums).forEach((key) => {
      const value = nums[key];
      if (value == null || value === '') return;
      lines.push(key + ': ' + String(value));
    });
  }
  if (!lines.length) return '';
  return 'LINKED DEAL\n' + lines.join('\n');
}

function formatInboxContext(item) {
  if (!item || typeof item !== 'object') return '';
  const lines = [];
  if (item.title) lines.push('Title: ' + item.title);
  if (item.action_label || item.action_type) lines.push('Action: ' + (item.action_label || item.action_type));
  if (item.property_address) lines.push('Property: ' + item.property_address);
  if (item.recipient_name) lines.push('Recipient: ' + item.recipient_name);
  if (item.draft_subject) lines.push('Subject: ' + item.draft_subject);
  if (item.draft_body) lines.push('Draft:\n' + clipText(item.draft_body, 2000));
  if (!lines.length) return '';
  return 'LINKED AGENT INBOX ITEM\n' + lines.join('\n');
}

function buildReviewContext(input) {
  const parts = [];
  const buyBoxText = buyBoxLib.formatBuyBoxForAris(input && input.buyBox);
  if (buyBoxText) parts.push(buyBoxText.trim());
  const dealText = formatDealContext(input && input.deal);
  if (dealText) parts.push(dealText);
  const inboxText = formatInboxContext(input && input.inboxItem);
  if (inboxText) parts.push(inboxText);
  const extra = clipText(input && input.prompt, MAX_PROMPT_CHARS);
  if (extra) parts.push('MEMBER REQUEST\n' + extra);
  const joined = parts.join('\n\n');
  return joined.length > MAX_CONTEXT_CHARS ? joined.slice(0, MAX_CONTEXT_CHARS) : joined;
}

function isTextMime(mime, fileName) {
  const ext = attachLib.extensionOf(fileName);
  return mime === 'text/plain' || mime === 'text/markdown' || ext === 'txt' || ext === 'md';
}

function isImageMime(mime, fileName) {
  const ext = attachLib.extensionOf(fileName);
  return String(mime || '').indexOf('image/') === 0 || ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp';
}

function textFromPlain(buffer, fileName) {
  const raw = Buffer.isBuffer(buffer) ? buffer.toString('utf8').replace(/^\uFEFF/, '') : '';
  if (raw.includes('\u0000')) throw reviewError('That text file could not be read.', 400, 'unreadable');
  const text = uploads.chunkPlain(raw);
  if (!text) throw reviewError('That file is empty.', 400, 'empty');
  return {
    type: 'text',
    text: 'Attached ' + (attachLib.extensionOf(fileName) === 'md' ? 'Markdown' : 'text') + ' file "' + attachLib.sanitizeFileName(fileName) + '":\n\n' + text,
    truncated: text.indexOf('[Middle of the file left out.') !== -1,
  };
}

async function extractAttachmentContent(file) {
  const buffer = Buffer.isBuffer(file && file.buffer) ? file.buffer : Buffer.from((file && file.buffer) || []);
  const fileName = (file && (file.fileName || file.file_name)) || 'file';
  const mime = attachLib.normalizeMime(file && (file.mimeType || file.mime_type || file.contentType));
  if (!buffer.length) throw reviewError('That file is empty.', 400, 'empty');

  if (isTextMime(mime, fileName)) return textFromPlain(buffer, fileName);

  try {
    const block = await uploads.contentBlockFromBytes({
      buffer,
      contentType: mime,
      name: fileName,
    }, {
      binaryMax: Math.max(uploads.DIRECT_PDF_MAX_BYTES, uploads.DIRECT_IMAGE_MAX_BYTES),
    });
    if (block && block.type === 'text' && (!block.text || !String(block.text).trim())) {
      throw reviewError('That file is empty.', 400, 'empty');
    }
    if (block && block.type === 'text') {
      block.truncated = /left out/i.test(String(block.text || ''));
    }
    return block;
  } catch (err) {
    if (err instanceof attachLib.AttachmentError) throw err;
    if (err && err.name === 'UploadError') {
      throw reviewError(err.message || 'Could not read that file.', err.statusCode || 400, err.code || 'unreadable');
    }
    const message = String((err && err.message) || '');
    if (/password|encrypt/i.test(message)) {
      throw reviewError('That file looks encrypted or password-protected.', 400, 'encrypted');
    }
    throw reviewError('Could not read that file. It may be empty, encrypted, or corrupt.', 400, 'unreadable');
  }
}

function anthropicText(data) {
  if (!data || typeof data !== 'object') return '';
  const blocks = Array.isArray(data.content) ? data.content : [];
  return blocks.map((block) => (block && block.type === 'text' ? String(block.text || '') : '')).join('\n').trim();
}

function sectionAfter(text, heading, nextHeadings) {
  const source = String(text || '');
  const start = source.search(new RegExp('(?:^|\\n)\\s*' + heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?\\s*', 'i'));
  if (start === -1) return '';
  const from = source.slice(start).replace(new RegExp('^\\s*' + heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?\\s*', 'i'), '');
  let end = from.length;
  (nextHeadings || []).forEach((next) => {
    const idx = from.search(new RegExp('\\n\\s*' + next.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?', 'i'));
    if (idx !== -1 && idx < end) end = idx;
  });
  return from.slice(0, end).trim();
}

function parseReviewSections(text) {
  const review = String(text || '').trim();
  return {
    quick_take: sectionAfter(review, 'Quick Take', ['What Looks Strong', 'Risks / Red Flags / Missing Info', 'Suggested Next Move']),
    strong: sectionAfter(review, 'What Looks Strong', ['Risks / Red Flags / Missing Info', 'Suggested Next Move']),
    risks: sectionAfter(review, 'Risks / Red Flags / Missing Info', ['Suggested Next Move']),
    next_move: sectionAfter(review, 'Suggested Next Move', []),
  };
}

async function askAris(options) {
  const env = options.env || process.env;
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) throw reviewError('ARIS review is not configured.', 500, 'config');
  const fetchImpl = options.fetch || fetch;
  const content = [];
  const intro = [
    'Review this FORGE attachment for the member.',
    'File: ' + (options.fileName || 'file'),
    'Type: ' + (options.mimeType || 'unknown'),
  ];
  if (options.context) intro.push('', options.context);
  content.push({ type: 'text', text: intro.join('\n') });
  if (options.block) content.push(options.block);

  let response;
  try {
    response = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content }],
      }),
    });
  } catch (err) {
    throw reviewError('ARIS could not review that file right now.', 502, 'model');
  }

  let data = null;
  try { data = await response.json(); } catch (err) { data = null; }
  if (!response || !response.ok) {
    throw reviewError('ARIS could not review that file right now.', 502, 'model');
  }
  const review = anthropicText(data);
  if (!review) throw reviewError('ARIS returned an empty review.', 502, 'empty_review');
  return review;
}

async function loadOptional(loader, fallback) {
  if (typeof loader !== 'function') return fallback;
  try {
    return await loader();
  } catch (err) {
    if (err && (err.missingTables || attachLib.isMissingRelation(err) || buyBoxLib.isMissingRelation(err))) return fallback;
    throw err;
  }
}

async function reviewAttachment(options) {
  const store = options.store;
  const memberId = options.memberId;
  const id = options.id;
  if (!store || typeof store.get !== 'function') throw reviewError(attachLib.MISSING_TABLES_MESSAGE, 503, 'unavailable');

  const row = await store.get(memberId, id);
  if (!row) throw reviewError('Attachment not found', 404, 'not_found');
  if (String(row.member_id || '') !== String(memberId)) {
    throw reviewError('Attachment not found', 404, 'not_found');
  }
  attachLib.assertMemberPath(memberId, row.storage_path);

  if (typeof store.downloadBytes !== 'function') throw reviewError('Could not read that file.', 500, 'storage');
  const loaded = await store.downloadBytes(row.storage_path);
  if (!loaded || !loaded.buffer || !loaded.buffer.length) {
    throw reviewError('Could not read that file.', 404, 'missing');
  }

  const block = await extractAttachmentContent({
    buffer: loaded.buffer,
    mimeType: row.mime_type,
    fileName: row.file_name,
  });

  const buyBox = await loadOptional(
    options.buyBoxStore && options.buyBoxStore.getBuyBox
      ? () => options.buyBoxStore.getBuyBox(memberId)
      : null,
    null,
  );
  const deal = row.deal_id
    ? await loadOptional(
      options.loadDeal ? () => options.loadDeal(memberId, row.deal_id) : null,
      null,
    )
    : null;
  const inboxItem = row.inbox_item_id
    ? await loadOptional(
      options.inboxStore && options.inboxStore.getInboxItem
        ? () => options.inboxStore.getInboxItem(memberId, row.inbox_item_id)
        : null,
      null,
    )
    : null;

  const context = buildReviewContext({
    buyBox,
    deal,
    inboxItem,
    prompt: options.prompt,
  });

  const review = await askAris({
    env: options.env,
    fetch: options.fetch,
    fileName: row.file_name,
    mimeType: row.mime_type,
    context,
    block,
  });

  return {
    review,
    file_name: row.file_name,
    mime_type: row.mime_type,
    model_used: MODEL,
    sections: parseReviewSections(review),
    truncated: !!(block && block.truncated),
  };
}

module.exports = {
  MODEL,
  MAX_TOKENS,
  SYSTEM_PROMPT,
  formatDealContext,
  formatInboxContext,
  buildReviewContext,
  extractAttachmentContent,
  parseReviewSections,
  reviewAttachment,
};
