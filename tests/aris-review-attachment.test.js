// ARIS one-click review of bot-uploaded Agent Inbox and Deal CRM files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const attachStore = require('../netlify/functions/_Lib/agent-attachments-store');
const inboxStore = require('../netlify/functions/_Lib/agent-inbox-store');
const buyBoxStore = require('../netlify/functions/_Lib/buy-box-store');
const { createAttachmentsHandler } = require('../netlify/functions/_Lib/agent-attachments-http');
const reviewLib = require('../netlify/functions/_Lib/agent-attachments-review');
const inboxUi = require('../assets/js/agent-command');
const dealUi = require('../assets/js/command-center');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function access(partial) {
  return Object.assign({
    memberId: 'mem_1',
    active: true,
    empire: true,
    comps: true,
    planConnections: [],
  }, partial || {});
}

function sessionEvent(method, query, body) {
  return {
    httpMethod: method,
    queryStringParameters: query || {},
    body: body == null ? '' : (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

async function call(handler, event) {
  const res = await handler(event);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, headers: res.headers };
}

function pdfWithText(text) {
  const parts = [];
  const offsets = [0];
  function obj(n, body) {
    offsets[n] = parts.join('').length;
    parts.push(n + ' 0 obj\n' + body + '\nendobj\n');
  }
  parts.push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
  const stream = 'BT /F1 18 Tf 72 720 Td (' + text + ') Tj ET';
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>');
  obj(4, '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
  obj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const xrefAt = parts.join('').length;
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  parts.push(xref);
  parts.push('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF\n');
  return Buffer.from(parts.join(''));
}

function pngBytes() {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
}

async function docxBytes(text) {
  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`);
  zip.folder('_rels').file('.rels', `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`);
  zip.folder('word').file('document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body>
</w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

function xlsxBytes() {
  const XLSX = require('xlsx');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Item', 'Amount'], ['Asking', 185000]]), 'Offer');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

const REVIEW_TEXT = [
  'Quick Take',
  'The LOI is close, but the offer sits above the Buy Box max.',
  '',
  'What Looks Strong',
  '- Cash close in 14 days is clear.',
  '- The property address matches the inbox draft.',
  '',
  'Risks / Red Flags / Missing Info',
  '- Purchase price is above the 70% ARV rule.',
  '- Repair budget is missing.',
  '',
  'Suggested Next Move',
  '- Retrade to the Buy Box max offer before you approve.',
].join('\n');

function anthropicOk(calls) {
  return async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body), headers: opts.headers });
    return {
      ok: true,
      status: 200,
      json: async () => ({ content: [{ type: 'text', text: REVIEW_TEXT }] }),
    };
  };
}

async function seedFile(store, input) {
  const pathName = input.storagePath;
  await store.uploadBytes(pathName, input.buffer, input.mimeType);
  return store.insert({
    memberId: input.memberId,
    inboxItemId: input.inboxItemId || null,
    dealId: input.dealId || null,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.buffer.length,
    storagePath: pathName,
  });
}

function handlerFor(overrides) {
  const extra = overrides || {};
  let current = extra.access || access();
  const attachmentStore = extra.store || attachStore.createMemoryStore();
  const handler = createAttachmentsHandler({
    store: attachmentStore,
    buyBoxStore: extra.buyBoxStore,
    inboxStore: extra.inboxStore,
    loadDeal: extra.loadDeal,
    env: extra.env || { ANTHROPIC_API_KEY: 'test-key' },
    fetch: extra.fetch,
    enforceMembership: extra.enforceMembership || (async () => ({ access: current })),
  });
  return {
    handler,
    store: attachmentStore,
    setMember(next) { current = next; },
  };
}

test('review requires membership and never leaks another member file', async () => {
  const store = attachStore.createMemoryStore();
  const saved = await seedFile(store, {
    memberId: 'mem_1',
    inboxItemId: 'inbox_1',
    fileName: 'loi.pdf',
    mimeType: 'application/pdf',
    storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-loi.pdf',
    buffer: pdfWithText('Offer 185000'),
  });
  await seedFile(store, {
    memberId: 'mem_other',
    inboxItemId: 'inbox_other',
    fileName: 'secret.pdf',
    mimeType: 'application/pdf',
    storagePath: 'mem_other/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-secret.pdf',
    buffer: pdfWithText('Secret offer 999999'),
  });

  const calls = [];
  const box = handlerFor({ store, fetch: anthropicOk(calls) });

  const unauth = createAttachmentsHandler({
    store,
    fetch: anthropicOk(calls),
    env: { ANTHROPIC_API_KEY: 'test-key' },
    enforceMembership: async () => ({ response: { statusCode: 401, headers: {}, body: JSON.stringify({ error: 'Authentication failed' }) } }),
  });
  const denied = await call(unauth, sessionEvent('POST', {}, { action: 'review', id: saved.id }));
  assert.equal(denied.status, 401);
  assert.equal(calls.length, 0);

  const own = await call(box.handler, sessionEvent('POST', {}, { action: 'review', id: saved.id }));
  assert.equal(own.status, 200);
  assert.equal(own.json.file_name, 'loi.pdf');
  assert.equal(own.json.mime_type, 'application/pdf');
  assert.equal(own.json.model_used, 'claude-sonnet-4-6');
  assert.match(own.json.review, /Quick Take/);
  assert.match(own.json.sections.quick_take, /Buy Box max/);
  assert.equal(own.headers['Cache-Control'], 'no-store');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, 'claude-sonnet-4-6');
  assert.match(JSON.stringify(calls[0].body), /Offer 185000/);

  box.setMember(access({ memberId: 'mem_other' }));
  const stolen = await call(box.handler, sessionEvent('POST', {}, { action: 'review', id: saved.id }));
  assert.equal(stolen.status, 404);
  assert.equal(stolen.json.error, 'Attachment not found');
  assert.equal(JSON.stringify(stolen.json).includes('loi.pdf'), false);
  assert.equal(JSON.stringify(stolen.json).includes('185000'), false);
  assert.equal(calls.length, 1);
});

test('text, CSV, PDF, DOCX, XLSX, and image files extract or pass as vision input', async () => {
  const store = attachStore.createMemoryStore();
  const files = [
    await seedFile(store, {
      memberId: 'mem_1', inboxItemId: 'inbox_txt', fileName: 'notes.txt', mimeType: 'text/plain',
      storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1-notes.txt',
      buffer: Buffer.from('Seller wants 190000 and a 10 day close.', 'utf8'),
    }),
    await seedFile(store, {
      memberId: 'mem_1', inboxItemId: 'inbox_md', fileName: 'notes.md', mimeType: 'text/markdown',
      storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee2-notes.md',
      buffer: Buffer.from('# Comp packet\nARV 210000', 'utf8'),
    }),
    await seedFile(store, {
      memberId: 'mem_1', inboxItemId: 'inbox_csv', fileName: 'rehab.csv', mimeType: 'text/csv',
      storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee3-rehab.csv',
      buffer: Buffer.from('Item,Amount\nRoof,12000\n', 'utf8'),
    }),
    await seedFile(store, {
      memberId: 'mem_1', inboxItemId: 'inbox_pdf', fileName: 'loi.pdf', mimeType: 'application/pdf',
      storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee4-loi.pdf',
      buffer: pdfWithText('Asking price 175000'),
    }),
    await seedFile(store, {
      memberId: 'mem_1', inboxItemId: 'inbox_docx', fileName: 'loi.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee5-loi.docx',
      buffer: await docxBytes('Assignment fee 12000'),
    }),
    await seedFile(store, {
      memberId: 'mem_1', inboxItemId: 'inbox_xlsx', fileName: 'comps.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee6-comps.xlsx',
      buffer: xlsxBytes(),
    }),
    await seedFile(store, {
      memberId: 'mem_1', inboxItemId: 'inbox_img', fileName: 'front.png', mimeType: 'image/png',
      storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee7-front.png',
      buffer: pngBytes(),
    }),
  ];

  const expected = [
    /Seller wants 190000/,
    /ARV 210000/,
    /Roof/,
    /Asking price 175000/,
    /Assignment fee 12000/,
    /Asking/,
    null,
  ];

  for (let i = 0; i < files.length; i += 1) {
    const calls = [];
    const box = handlerFor({ store, fetch: anthropicOk(calls) });
    const result = await call(box.handler, sessionEvent('POST', {}, { action: 'review', id: files[i].id }));
    assert.equal(result.status, 200, files[i].file_name);
    assert.equal(calls.length, 1, files[i].file_name);
    const payload = JSON.stringify(calls[0].body);
    if (files[i].mime_type === 'image/png') {
      const content = calls[0].body.messages[0].content;
      const image = content.find((block) => block && block.type === 'image');
      assert.ok(image, 'image review should send a vision block');
      assert.equal(image.source.media_type, 'image/png');
      assert.equal(image.source.type, 'base64');
    } else {
      assert.match(payload, expected[i], files[i].file_name);
    }
  }
});

test('empty and corrupt files fail cleanly without calling ARIS', async () => {
  const store = attachStore.createMemoryStore();
  const empty = await seedFile(store, {
    memberId: 'mem_1', inboxItemId: 'inbox_empty', fileName: 'empty.txt', mimeType: 'text/plain',
    storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee8-empty.txt',
    buffer: Buffer.from('   \n', 'utf8'),
  });
  const corruptPdf = await seedFile(store, {
    memberId: 'mem_1', inboxItemId: 'inbox_bad', fileName: 'broken.pdf', mimeType: 'application/pdf',
    storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee9-broken.pdf',
    buffer: Buffer.from('%PDF-1.4\nthis is not a readable pdf', 'utf8'),
  });
  const corruptDocx = await seedFile(store, {
    memberId: 'mem_1', inboxItemId: 'inbox_docx_bad', fileName: 'broken.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee10-broken.docx',
    buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]),
  });

  const calls = [];
  const box = handlerFor({ store, fetch: anthropicOk(calls) });

  const emptyRes = await call(box.handler, sessionEvent('POST', {}, { action: 'review', id: empty.id }));
  assert.equal(emptyRes.status, 400);
  assert.match(emptyRes.json.error, /empty/i);

  const pdfRes = await call(box.handler, sessionEvent('POST', {}, { action: 'review', id: corruptPdf.id }));
  assert.equal(pdfRes.status, 200);
  assert.equal(calls.length, 1);
  const pdfBlock = calls[0].body.messages[0].content.find((block) => block && block.type === 'document');
  assert.ok(pdfBlock, 'unextractable PDFs fall back to the same document input ARIS chat uses');
  assert.equal(pdfBlock.source.media_type, 'application/pdf');

  const docxRes = await call(box.handler, sessionEvent('POST', {}, { action: 'review', id: corruptDocx.id }));
  assert.equal(docxRes.status, 400);
  assert.match(docxRes.json.error, /Word|read|corrupt/i);
  assert.equal(calls.length, 1);
});

test('Buy Box and linked deal or inbox context are injected into the ARIS prompt', async () => {
  const store = attachStore.createMemoryStore();
  const inbox = inboxStore.createMemoryStore();
  const boxes = buyBoxStore.createMemoryStore();
  const staged = await inbox.stageItem({
    memberId: 'mem_1',
    actionType: 'loi_draft',
    title: 'Drafted LOI for 1842 Maple Ave',
    draftBody: 'Offer 185000 cash, close in 14 days.',
    propertyAddress: '1842 Maple Ave',
  });
  await boxes.upsertBuyBox({
    memberId: 'mem_1',
    patch: {
      botName: 'Atlas',
      primaryMarket: 'Lafayette, IN',
      strategies: 'wholesale',
      monthlyProfitGoal: '$10,000',
      buyBoxSummary: 'Single family wholesale in Lafayette',
      maxOfferRule: '70% of ARV minus repairs',
      minAssignmentFee: '$10,000',
      minDscr: '1.25',
      dealScoreFloor: 60,
    },
  });
  const saved = await seedFile(store, {
    memberId: 'mem_1',
    inboxItemId: staged.id,
    dealId: 'crm-1',
    fileName: 'loi.pdf',
    mimeType: 'application/pdf',
    storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee11-loi.pdf',
    buffer: pdfWithText('Offer 185000'),
  });

  const calls = [];
  const box = handlerFor({
    store,
    inboxStore: inbox,
    buyBoxStore: boxes,
    loadDeal: async (memberId, dealId) => {
      if (memberId !== 'mem_1' || dealId !== 'crm-1') return null;
      return {
        id: 'crm-1',
        address: '1842 Maple Ave',
        dealType: 'wholesale',
        stage: 'Qualified',
        dealNumbers: { arv: 200000, purchase_price: 175000, repairs: 20000, assignment_fee: 4000 },
      };
    },
    fetch: anthropicOk(calls),
  });

  const result = await call(box.handler, sessionEvent('POST', {}, {
    action: 'review',
    id: saved.id,
    prompt: 'Focus on assignment fee.',
  }));
  assert.equal(result.status, 200);
  const prompt = JSON.stringify(calls[0].body);
  assert.match(prompt, /INVESTOR BUY BOX/);
  assert.match(prompt, /Lafayette, IN/);
  assert.match(prompt, /70% of ARV minus repairs/);
  assert.match(prompt, /\$10,000/);
  assert.match(prompt, /1842 Maple Ave/);
  assert.match(prompt, /wholesale/);
  assert.match(prompt, /purchase_price: 175000/);
  assert.match(prompt, /Drafted LOI for 1842 Maple Ave/);
  assert.match(prompt, /Offer 185000 cash/);
  assert.match(prompt, /Focus on assignment fee/);
  assert.match(calls[0].body.system, /FORGE deal coach/);
  assert.match(calls[0].body.system, /Quick Take/);
});

test('Command Center chips wire Ask ARIS review UI and stay XSS-safe', () => {
  const xss = '<img src=x onerror=alert(1)>';
  const inbox = inboxUi.renderInbox({
    filter: 'pending',
    items: [{
      id: 'inbox_1',
      action_type: 'loi_draft',
      title: 'LOI',
      draft_body: 'Offer',
      status: 'pending',
      attachments: [{
        id: 'att_1',
        file_name: 'loi.pdf',
        mime_type: 'application/pdf',
        size_bytes: 2048,
      }],
    }],
    reviews: {
      att_1: {
        open: true,
        loading: false,
        review: 'Quick Take\nWatch this ' + xss,
        sections: {
          quick_take: 'Watch this ' + xss,
          strong: '- Clear terms',
          risks: '- Missing repairs',
          next_move: '- Retrade',
        },
      },
    },
  });
  assert.match(inbox, /Ask ARIS/);
  assert.match(inbox, /ARIS FILE REVIEW/);
  assert.match(inbox, /What Looks Strong/);
  assert.equal(inbox.includes(xss), false);
  assert.match(inbox, /Watch this &lt;img src=x onerror=alert\(1\)&gt;/);

  const loading = inboxUi.renderReviewPanel('att_1', { open: true, loading: true });
  assert.match(loading, /ARIS is reviewing\.\.\./);

  const dealHtml = dealUi.renderDealAttachments([{
    id: 'att_2',
    file_name: 'rehab.csv',
    mime_type: 'text/csv',
    size_bytes: 512,
  }], {
    att_2: {
      open: true,
      review: 'Hold the offer ' + xss,
      sections: { quick_take: 'Hold the offer ' + xss, strong: '', risks: '', next_move: '' },
    },
  });
  assert.match(dealHtml, /Ask ARIS/);
  assert.match(dealHtml, /Download/);
  assert.equal(dealHtml.includes(xss), false);

  const jsInbox = read('assets/js/agent-command.js');
  const jsDeal = read('assets/js/command-center.js');
  assert.match(jsInbox, /action: 'review'/);
  assert.match(jsDeal, /action: 'review'/);
  assert.match(jsInbox, /reviewCache/);
  assert.match(jsDeal, /dealReviewCache/);
  assert.match(read('assets/css/agent-command.css'), /\.attach-aris/);
  assert.match(read('assets/css/command-center.css'), /\.deal-attach-aris/);
  assert.match(read('netlify/functions/_Lib/agent-attachments-http.js'), /action === 'review'/);
  assert.equal(reviewLib.MODEL, 'claude-sonnet-4-6');
});
