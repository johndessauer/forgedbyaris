// Upload, list, download, and delete helpers shared by MCP and the
// member Command Center API. Ownership is always checked against the
// authenticated member id.

const lib = require('./agent-attachments');

function unavailable() {
  const err = new Error(lib.MISSING_TABLES_MESSAGE);
  err.missingTables = true;
  err.code = 'unavailable';
  return err;
}

async function assertInboxOwner(agentStore, memberId, inboxItemId) {
  if (!inboxItemId) return null;
  if (!agentStore || !agentStore.getInboxItem) throw unavailable();
  const item = await agentStore.getInboxItem(memberId, inboxItemId);
  if (!item) {
    const err = new lib.AttachmentError('Agent Inbox item not found.', 404, 'not_found');
    throw err;
  }
  return item;
}

async function assertDealOwner(store, data, memberId, dealId) {
  if (!dealId) return null;
  if (data && data.getCrmDeal) {
    const deal = await data.getCrmDeal(memberId, dealId);
    if (!deal) throw new lib.AttachmentError('Deal not found.', 404, 'not_found');
    return deal;
  }
  if (store && store.getDeal) {
    const deal = await store.getDeal(memberId, dealId);
    if (!deal) throw new lib.AttachmentError('Deal not found.', 404, 'not_found');
    return deal;
  }
  throw unavailable();
}

async function assertCaps(store, memberId, inboxItemId, dealId, extra) {
  const add = extra || 1;
  if (inboxItemId) {
    const count = await store.countForInbox(memberId, inboxItemId);
    if (count + add > lib.MAX_INBOX_ATTACHMENTS) {
      throw new lib.AttachmentError('This Agent Inbox item already has 5 attachments.', 400, 'too_many');
    }
  }
  if (dealId) {
    const count = await store.countForDeal(memberId, dealId);
    if (count + add > lib.MAX_DEAL_ATTACHMENTS) {
      throw new lib.AttachmentError('This deal already has 20 attachments.', 400, 'too_many');
    }
  }
}

async function uploadOne(options) {
  const store = options.store;
  if (!store) throw unavailable();
  const memberId = options.memberId;
  const file = options.file;
  const inboxItemId = options.inboxItemId || null;
  const dealId = options.dealId || null;
  await assertInboxOwner(options.agentStore, memberId, inboxItemId);
  await assertDealOwner(store, options.data, memberId, dealId);
  await assertCaps(store, memberId, inboxItemId, dealId, 1);

  const path = lib.storagePath(memberId, file.fileName);
  lib.assertMemberPath(memberId, path);
  await store.uploadBytes(path, file.buffer, file.mimeType);
  try {
    return await store.insert({
      memberId,
      inboxItemId,
      dealId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      storagePath: path,
      uploadedBy: options.uploadedBy || 'bot',
    });
  } catch (err) {
    try { await store.removeObject(path); } catch (cleanupErr) { /* keep original error */ }
    throw err;
  }
}

async function uploadFromArgs(options) {
  const file = lib.validateUpload(options.args || {});
  return uploadOne({
    store: options.store,
    agentStore: options.agentStore,
    data: options.data,
    memberId: options.memberId,
    file,
    inboxItemId: file.inboxItemId,
    dealId: file.dealId,
    uploadedBy: options.uploadedBy || 'bot',
  });
}

async function uploadMany(options) {
  const files = options.files || [];
  const saved = [];
  for (let i = 0; i < files.length; i += 1) {
    saved.push(await uploadOne({
      store: options.store,
      agentStore: options.agentStore,
      data: options.data,
      memberId: options.memberId,
      file: files[i],
      inboxItemId: options.inboxItemId || null,
      dealId: options.dealId || null,
      uploadedBy: options.uploadedBy || 'bot',
    }));
  }
  return saved;
}

function groupByInbox(rows) {
  const grouped = {};
  (rows || []).forEach((row) => {
    const id = row.inbox_item_id;
    if (!id) return;
    if (!grouped[id]) grouped[id] = [];
    grouped[id].push(row);
  });
  return grouped;
}

async function attachToInboxItems(store, memberId, items) {
  const list = Array.isArray(items) ? items : [];
  if (!store || !store.listForInboxIds || !list.length) {
    return list.map((item) => Object.assign({}, item, { attachments: item.attachments || [] }));
  }
  try {
    const rows = await store.listForInboxIds(memberId, list.map((item) => item.id));
    const grouped = groupByInbox(rows);
    return list.map((item) => Object.assign({}, item, { attachments: grouped[item.id] || [] }));
  } catch (err) {
    if (err && (err.missingTables || lib.isMissingRelation(err))) {
      return list.map((item) => Object.assign({}, item, { attachments: [] }));
    }
    throw err;
  }
}

module.exports = {
  unavailable,
  assertInboxOwner,
  assertDealOwner,
  assertCaps,
  uploadOne,
  uploadFromArgs,
  uploadMany,
  attachToInboxItems,
};
