// Bot-to-FORGE file attachments for Agent Inbox and Deal CRM.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { PLAN_IDS } = require('../netlify/functions/_Lib/plans');
const config = require('../netlify/functions/_Lib/mcp-config');
const tokenLib = require('../netlify/functions/_Lib/mcp-tokens');
const storeLib = require('../netlify/functions/_Lib/mcp-store');
const inboxStore = require('../netlify/functions/_Lib/agent-inbox-store');
const attachLib = require('../netlify/functions/_Lib/agent-attachments');
const attachStore = require('../netlify/functions/_Lib/agent-attachments-store');
const { createPlanCache } = require('../netlify/functions/_Lib/mcp-auth');
const { createMemoryData } = require('../netlify/functions/_Lib/mcp-data');
const { createMemoryStore: skipMemory } = require('../netlify/functions/_Lib/skip-trace-store');
const { createHandler: mcpHandler } = require('../netlify/functions/mcp');
const { createInboxHandler } = require('../netlify/functions/_Lib/agent-inbox-http');
const { createAttachmentsHandler } = require('../netlify/functions/_Lib/agent-attachments-http');
const kit = require('../netlify/functions/_Lib/bot-kit');
const inboxUi = require('../assets/js/agent-command');
const dealUi = require('../assets/js/command-center');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function b64(buffer) {
  return Buffer.from(buffer).toString('base64');
}

function pdfBytes(extra) {
  return Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), extra || Buffer.alloc(0)]);
}

function pngBytes() {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
}

function jpegBytes() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
}

function webpBytes() {
  return Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0x00, 0x00, 0x00]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);
}

function zipBytes() {
  return Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
}

function textBytes(text) {
  return Buffer.from(text || 'hello forge', 'utf8');
}

function pc(planId, status) {
  return { planId, status: status || 'ACTIVE' };
}

function member(planId, status) {
  return { id: 'mem_1', planConnections: [pc(planId, status)] };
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

async function issue(store, memberId, name) {
  const generated = tokenLib.generateToken();
  const saved = await store.createToken({
    memberId,
    name: name || 'Laptop',
    scopes: config.ALL_SCOPES.slice(),
    monthlySpendCapCents: 5000,
    tokenHash: generated.tokenHash,
    prefix: generated.prefix,
  });
  return { secret: generated.token, saved };
}

function mcpWorld(overrides) {
  const extra = overrides || {};
  const store = extra.store || storeLib.createMemoryStore();
  const agentStore = extra.agentStore || inboxStore.createMemoryStore();
  const attachmentStore = extra.attachmentStore || attachStore.createMemoryStore({
    deals: extra.deals || [
      { id: 'crm-1', memberstack_id: 'mem_1' },
      { id: 'crm-other', memberstack_id: 'mem_other' },
    ],
  });
  const data = extra.data || createMemoryData({
    crmDeals: extra.deals || [
      { id: 'crm-1', memberstack_id: 'mem_1', property_address: '1 Main', deal_type: 'wholesale', stage: 'New Lead', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' },
      { id: 'crm-other', memberstack_id: 'mem_other', property_address: '9 Other', deal_type: 'wholesale', stage: 'New Lead', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' },
    ],
  });
  const skipTraceStore = extra.skipTraceStore || skipMemory();
  let current = extra.member || member(PLAN_IDS.FOUNDATION_EMPIRE, 'ACTIVE');
  const handler = mcpHandler({
    env: Object.assign({ MCP_ENABLED: 'true' }, extra.env || {}),
    store,
    data,
    skipTraceStore,
    agentStore,
    attachmentStore,
    cache: extra.cache || createPlanCache({ ttlMs: 60000 }),
    now: extra.now || (() => new Date('2026-12-19T13:00:00.000Z')),
    getMember: async () => current,
    previewCount: async () => ({ ok: true, count: 1, demo: true, billed: false }),
    fetch: async () => { throw new Error('vendor must not be called'); },
  });
  return { handler, store, agentStore, attachmentStore, data, setMember(next) { current = next; } };
}

function mcpEvent(body, token) {
  return {
    httpMethod: 'POST',
    headers: { accept: 'application/json', authorization: token ? 'Bearer ' + token : '' },
    body: JSON.stringify(body),
  };
}

async function rpc(box, token, method, params) {
  const res = await box.handler(mcpEvent({ jsonrpc: '2.0', id: 1, method, params: params || {} }, token));
  return { status: res.statusCode, body: JSON.parse(res.body) };
}

function toolData(response) {
  return JSON.parse(response.body.result.content[0].text);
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

const DRAFT = {
  action_type: 'loi_draft',
  title: 'Drafted LOI for 1842 Maple Ave',
  recipient_name: 'Patricia Reeves',
  property_address: '1842 Maple Ave',
  draft_body: 'We are prepared to offer $185,000 cash, close in 14 days.',
};

test('allowlist accepts matching extension and MIME pairs and rejects dangerous types', () => {
  const allowed = [
    ['loi.pdf', 'application/pdf', pdfBytes()],
    ['photo.png', 'image/png', pngBytes()],
    ['photo.jpg', 'image/jpeg', jpegBytes()],
    ['photo.jpeg', 'image/jpeg', jpegBytes()],
    ['photo.webp', 'image/webp', webpBytes()],
    ['rehab.csv', 'text/csv', textBytes('address,arv\n1 Main,200000')],
    ['rehab.csv', 'application/csv', textBytes('address,arv\n1 Main,200000')],
    ['comps.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zipBytes()],
    ['loi.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', zipBytes()],
    ['notes.txt', 'text/plain', textBytes('plain notes')],
    ['notes.md', 'text/markdown', textBytes('# Notes')],
  ];
  allowed.forEach(([file_name, mime_type, bytes]) => {
    const typed = attachLib.ruleFor(file_name, mime_type);
    assert.equal(typed.mime.length > 0, true, file_name);
    const decoded = attachLib.decodeBase64(b64(bytes));
    assert.equal(decoded.length, bytes.length);
  });

  const blocked = [
    ['page.html', 'text/html'],
    ['page.htm', 'text/html'],
    ['icon.svg', 'image/svg+xml'],
    ['app.js', 'application/javascript'],
    ['setup.exe', 'application/octet-stream'],
    ['run.sh', 'text/plain'],
    ['pack.zip', 'application/zip'],
  ];
  blocked.forEach(([file_name, mime_type]) => {
    assert.throws(() => attachLib.ruleFor(file_name, mime_type), /not allowed|not valid|supported/);
  });

  assert.throws(() => attachLib.ruleFor('loi.pdf', 'image/png'), /do not match/);
  assert.throws(() => attachLib.ruleFor('photo.png', 'application/pdf'), /do not match/);
  assert.throws(() => attachLib.validateUpload({
    file_name: 'notes.txt',
    mime_type: 'text/plain',
    content_base64: b64(Buffer.from('<!doctype html><html></html>')),
    inbox_item_id: 'inbox_1',
  }), /not allowed/);
});

test('4 MB size limit, filename sanitization, and member-scoped storage paths', () => {
  const tooBig = Buffer.concat([pdfBytes(), Buffer.alloc(attachLib.MAX_BYTES)]);
  assert.throws(() => attachLib.decodeBase64(b64(tooBig)), /4 MB/);

  assert.equal(attachLib.sanitizeFileName('../../etc/passwd.pdf'), 'passwd.pdf');
  assert.equal(attachLib.sanitizeFileName('..\\secret\\loi.pdf'), 'loi.pdf');
  assert.equal(attachLib.sanitizeFileName('.hidden.pdf'), 'hidden.pdf');
  assert.equal(attachLib.sanitizeFileName('LOI 1842 Maple.pdf'), 'LOI 1842 Maple.pdf');
  const long = 'a'.repeat(200) + '.pdf';
  assert.equal(attachLib.sanitizeFileName(long).length <= 120, true);
  assert.equal(attachLib.sanitizeFileName(long).endsWith('.pdf'), true);
  assert.equal(attachLib.sanitizeFileName('bad\u0000name.pdf').includes('\u0000'), false);

  const pathValue = attachLib.storagePath('mem_1', 'LOI Maple.pdf', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  assert.equal(pathValue, 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-LOI Maple.pdf');
  assert.equal(attachLib.assertMemberPath('mem_1', pathValue), pathValue);
  assert.throws(() => attachLib.assertMemberPath('mem_1', 'mem_other/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-LOI.pdf'), /not valid/);
  assert.equal(attachLib.sanitizeMemberId('mem/../x'), 'memx');
  assert.throws(() => attachLib.sanitizeMemberId(''), /Sign in/);
});

test('forge_upload_attachment and forge_list_attachments stay member-scoped', async () => {
  const box = mcpWorld();
  const mine = await issue(box.store, 'mem_1');
  const other = await issue(box.store, 'mem_other');

  const staged = await rpc(box, mine.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: DRAFT,
  });
  const item = toolData(staged).item;

  const uploaded = await rpc(box, mine.secret, 'tools/call', {
    name: 'forge_upload_attachment',
    arguments: {
      file_name: 'Maple-LOI.pdf',
      mime_type: 'application/pdf',
      content_base64: b64(pdfBytes()),
      inbox_item_id: item.id,
      member_id: 'mem_other',
    },
  });
  assert.equal(uploaded.body.result.isError, false);
  const payload = toolData(uploaded);
  assert.equal(payload.uploaded, true);
  assert.equal(payload.attachment.file_name, 'Maple-LOI.pdf');
  assert.equal(payload.attachment.mime_type, 'application/pdf');
  assert.equal(payload.attachment.inbox_item_id, item.id);
  assert.equal(payload.attachment.deal_id, null);
  assert.equal(JSON.stringify(payload).includes('mem_other'), false);
  assert.equal(JSON.stringify(payload).includes('content_base64'), false);

  const listed = await rpc(box, mine.secret, 'tools/call', {
    name: 'forge_list_attachments',
    arguments: { inbox_item_id: item.id },
  });
  assert.equal(toolData(listed).items.length, 1);
  assert.equal(toolData(listed).items[0].file_name, 'Maple-LOI.pdf');

  const stolenInbox = await rpc(box, other.secret, 'tools/call', {
    name: 'forge_upload_attachment',
    arguments: {
      file_name: 'stolen.pdf',
      mime_type: 'application/pdf',
      content_base64: b64(pdfBytes()),
      inbox_item_id: item.id,
    },
  });
  assert.equal(stolenInbox.body.result.isError, true);
  assert.equal(toolData(stolenInbox).code, 'not_found');

  const stolenDeal = await rpc(box, mine.secret, 'tools/call', {
    name: 'forge_upload_attachment',
    arguments: {
      file_name: 'deal.pdf',
      mime_type: 'application/pdf',
      content_base64: b64(pdfBytes()),
      deal_id: 'crm-other',
    },
  });
  assert.equal(stolenDeal.body.result.isError, true);
  assert.equal(toolData(stolenDeal).code, 'not_found');

  const dealUpload = await rpc(box, mine.secret, 'tools/call', {
    name: 'forge_upload_attachment',
    arguments: {
      file_name: 'rehab.csv',
      mime_type: 'text/csv',
      content_base64: b64(textBytes('item,cost\nroof,12000')),
      deal_id: 'crm-1',
    },
  });
  assert.equal(toolData(dealUpload).attachment.deal_id, 'crm-1');

  const foreignList = await rpc(box, other.secret, 'tools/call', {
    name: 'forge_list_attachments',
    arguments: {},
  });
  assert.equal(toolData(foreignList).items.length, 0);

  const events = await box.agentStore.listEvents('mem_1');
  assert.equal(events.some((row) => row.title === 'Attached Maple-LOI.pdf'), true);
  assert.equal(events.some((row) => row.metadata && row.metadata.inbox_item_id === item.id), true);

  const inbox = await rpc(box, mine.secret, 'tools/call', {
    name: 'list_agent_inbox',
    arguments: { status: 'pending' },
  });
  assert.equal(toolData(inbox).items[0].attachments.length, 1);
  assert.equal(toolData(inbox).items[0].attachments[0].file_name, 'Maple-LOI.pdf');
});

test('count caps, missing target, and stage_agent_action inline attachments', async () => {
  const box = mcpWorld();
  const mine = await issue(box.store, 'mem_1');
  const staged = toolData(await rpc(box, mine.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: DRAFT,
  })).item;

  for (let i = 0; i < 5; i += 1) {
    const uploaded = await rpc(box, mine.secret, 'tools/call', {
      name: 'forge_upload_attachment',
      arguments: {
        file_name: 'file-' + i + '.txt',
        mime_type: 'text/plain',
        content_base64: b64(textBytes('file ' + i)),
        inbox_item_id: staged.id,
      },
    });
    assert.equal(uploaded.body.result.isError, false);
  }
  const sixth = await rpc(box, mine.secret, 'tools/call', {
    name: 'forge_upload_attachment',
    arguments: {
      file_name: 'file-6.txt',
      mime_type: 'text/plain',
      content_base64: b64(textBytes('too many')),
      inbox_item_id: staged.id,
    },
  });
  assert.equal(sixth.body.result.isError, true);
  assert.equal(toolData(sixth).code, 'too_many');

  const missingTarget = await rpc(box, mine.secret, 'tools/call', {
    name: 'forge_upload_attachment',
    arguments: {
      file_name: 'loi.pdf',
      mime_type: 'application/pdf',
      content_base64: b64(pdfBytes()),
    },
  });
  assert.equal(toolData(missingTarget).code, 'invalid');

  const withFiles = await rpc(box, mine.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: Object.assign({}, DRAFT, {
      title: 'LOI with packet',
      deal_id: 'crm-1',
      attachments: [
        { file_name: 'loi.pdf', mime_type: 'application/pdf', content_base64: b64(pdfBytes()) },
        { file_name: 'photo.jpg', mime_type: 'image/jpeg', content_base64: b64(jpegBytes()) },
      ],
    }),
  });
  assert.equal(withFiles.body.result.isError, false);
  const packed = toolData(withFiles);
  assert.equal(packed.attachments.length, 2);
  assert.equal(packed.item.attachments.length, 2);
  assert.equal(packed.item.metadata.deal_id, 'crm-1');
  assert.equal(packed.attachments[0].deal_id, 'crm-1');

  const tooManyInline = await rpc(box, mine.secret, 'tools/call', {
    name: 'stage_agent_action',
    arguments: Object.assign({}, DRAFT, {
      title: 'Too many files',
      attachments: [1, 2, 3, 4].map((n) => ({
        file_name: 'n' + n + '.txt',
        mime_type: 'text/plain',
        content_base64: b64(textBytes('n' + n)),
      })),
    }),
  });
  assert.equal(toolData(tooManyInline).code, 'invalid');
  assert.match(toolData(tooManyInline).error, /3 files/);

  // stage_agent_action already attached 2 files to crm-1.
  for (let i = 0; i < 18; i += 1) {
    const uploaded = await rpc(box, mine.secret, 'tools/call', {
      name: 'forge_upload_attachment',
      arguments: {
        file_name: 'deal-' + i + '.txt',
        mime_type: 'text/plain',
        content_base64: b64(textBytes('deal ' + i)),
        deal_id: 'crm-1',
      },
    });
    assert.equal(uploaded.body.result.isError, false, 'deal upload ' + i);
  }
  const overflow = await rpc(box, mine.secret, 'tools/call', {
    name: 'forge_upload_attachment',
    arguments: {
      file_name: 'deal-overflow.txt',
      mime_type: 'text/plain',
      content_base64: b64(textBytes('overflow')),
      deal_id: 'crm-1',
    },
  });
  assert.equal(toolData(overflow).code, 'too_many');
});

test('member download and delete stay scoped, and inbox list includes attachments', async () => {
  const agentStore = inboxStore.createMemoryStore();
  const attachmentStore = attachStore.createMemoryStore({
    deals: [{ id: 'crm-1', memberstack_id: 'mem_1' }],
  });
  const staged = await agentStore.stageItem({
    memberId: 'mem_1',
    actionType: 'loi_draft',
    title: 'Drafted LOI',
    draftBody: 'Offer attached.',
  });
  await attachmentStore.uploadBytes('mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-loi.pdf', pdfBytes(), 'application/pdf');
  const saved = await attachmentStore.insert({
    memberId: 'mem_1',
    inboxItemId: staged.id,
    dealId: 'crm-1',
    fileName: 'loi.pdf',
    mimeType: 'application/pdf',
    sizeBytes: pdfBytes().length,
    storagePath: 'mem_1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-loi.pdf',
  });
  await attachmentStore.insert({
    memberId: 'mem_other',
    inboxItemId: 'inbox_other',
    fileName: 'secret.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 12,
    storagePath: 'mem_other/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-secret.pdf',
  });

  let current = access();
  const inbox = createInboxHandler({
    store: agentStore,
    attachmentStore,
    enforceMembership: async () => ({ access: current }),
  });
  const files = createAttachmentsHandler({
    store: attachmentStore,
    enforceMembership: async () => ({ access: current }),
  });

  const listedInbox = await call(inbox, sessionEvent('GET', { status: 'pending' }));
  assert.equal(listedInbox.status, 200);
  assert.equal(listedInbox.json.items[0].attachments.length, 1);
  assert.equal(listedInbox.json.items[0].attachments[0].file_name, 'loi.pdf');
  assert.equal(JSON.stringify(listedInbox.json).includes('secret.pdf'), false);

  const listed = await call(files, sessionEvent('GET', { action: 'list', inbox_item_id: staged.id }));
  assert.equal(listed.json.items.length, 1);

  const download = await call(files, sessionEvent('GET', { action: 'download', id: saved.id }));
  assert.equal(download.status, 200);
  assert.equal(download.json.file_name, 'loi.pdf');
  assert.match(download.json.url, /signed\.example/);
  assert.equal(download.headers['Cache-Control'], 'no-store');

  current = access({ memberId: 'mem_other' });
  const stolen = await call(files, sessionEvent('GET', { action: 'download', id: saved.id }));
  assert.equal(stolen.status, 404);
  const stolenList = await call(files, sessionEvent('GET', { action: 'list', deal_id: 'crm-1' }));
  assert.equal(stolenList.json.items.length, 0);

  current = access();
  const removed = await call(files, sessionEvent('POST', {}, { action: 'delete', id: saved.id }));
  assert.equal(removed.status, 200);
  assert.equal(removed.json.deleted, true);
  const after = await call(files, sessionEvent('GET', { action: 'list', inbox_item_id: staged.id }));
  assert.equal(after.json.items.length, 0);
});

test('CRM render escapes attachment names and Bot Kit 1.4.0 documents the tools', () => {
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
        file_name: 'loi' + xss + '.pdf',
        mime_type: 'application/pdf',
        size_bytes: 2048,
      }],
    }],
  });
  assert.match(inbox, /Download/);
  assert.match(inbox, /Ask ARIS/);
  assert.match(inbox, /PDF/);
  assert.equal(inbox.includes(xss), false);
  assert.match(inbox, /loi&lt;img src=x onerror=alert\(1\)&gt;\.pdf/);

  const dealHtml = dealUi.renderDealAttachments([{
    id: 'att_2',
    file_name: 'rehab' + xss + '.csv',
    mime_type: 'text/csv',
    size_bytes: 512,
  }]);
  assert.match(dealHtml, /SHEET/);
  assert.match(dealHtml, /Ask ARIS/);
  assert.equal(dealHtml.includes(xss), false);
  assert.equal(dealUi.renderDealAttachments([]), '');

  const html = read('crm.html');
  assert.match(html, /id="deal-attachments-group"/);
  assert.match(html, /id="deal-attachments-list"/);
  const css = read('assets/css/agent-command.css');
  assert.match(css, /\.attach-chip/);
  const toml = read('netlify.toml');
  assert.match(toml, /from = "\/api\/agent-attachments"/);

  const sql = read('sql/migrations/add-agent-attachments.sql');
  assert.match(sql, /insert into storage\.buckets/);
  assert.match(sql, /'agent-attachments'/);
  assert.match(sql, /false/);
  assert.match(sql, /4194304/);
  assert.match(sql, /on conflict \(id\) do nothing/);
  assert.match(sql, /create table if not exists public\.agent_attachments/);
  assert.match(sql, /references public\.agent_inbox_items \(id\) on delete cascade/);
  assert.match(sql, /references public\.deals \(id\) on delete cascade/);
  assert.match(sql, /agent_attachments_member_inbox_idx/);
  assert.match(sql, /agent_attachments_member_deal_idx/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.agent_attachments from anon, authenticated/);
  assert.match(sql, /grant all on table public\.agent_attachments to service_role/);
  assert.equal(/grant .+ to anon/i.test(sql), false);

  assert.equal(kit.BOT_KIT_VERSION, '1.4.0');
  const script = kit.getInstallerScript();
  assert.match(script, /forge_upload_attachment/);
  assert.match(script, /forge_list_attachments/);
  assert.match(script, /4 MB/);
  assert.match(script, /PDF, PNG, JPG, WEBP, CSV, XLSX, DOCX, TXT, MD/);
});
