// Persistence for agent_attachments and the private Storage bucket.
//
// createMemoryStore is the test double. createSupabaseStore talks to
// agent_attachments and storage with the service-role key. Every read
// and write is filtered by member_id.

const crypto = require('crypto');
const lib = require('./agent-attachments');

const COLUMNS = [
  'id', 'member_id', 'inbox_item_id', 'deal_id', 'file_name', 'mime_type',
  'size_bytes', 'storage_path', 'uploaded_by', 'created_at',
].join(', ');

function missingError() {
  const err = new Error(lib.MISSING_TABLES_MESSAGE);
  err.missingTables = true;
  err.code = '42P01';
  return err;
}

function wrapStoreError(error) {
  if (lib.isMissingRelation(error)) return missingError();
  return error;
}

function nowIso(value) {
  if (!value) return new Date().toISOString();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  return date.toISOString();
}

function createMemoryStore(options) {
  const opts = options || {};
  const rows = [];
  const objects = new Map();
  const deals = Array.isArray(opts.deals) ? opts.deals.slice() : [];

  return {
    missing: !!opts.missing,
    deals,
    async getDeal(memberId, dealId) {
      if (opts.missing) throw missingError();
      const row = deals.find((item) => item.id === dealId && (item.memberstack_id === memberId || item.memberId === memberId));
      return row ? { id: row.id } : null;
    },
    async countForInbox(memberId, inboxItemId) {
      if (opts.missing) throw missingError();
      return rows.filter((row) => row.memberId === memberId && row.inboxItemId === inboxItemId).length;
    },
    async countForDeal(memberId, dealId) {
      if (opts.missing) throw missingError();
      return rows.filter((row) => row.memberId === memberId && row.dealId === dealId).length;
    },
    async insert(input) {
      if (opts.missing) throw missingError();
      const row = {
        id: input.id || crypto.randomUUID(),
        memberId: input.memberId,
        inboxItemId: input.inboxItemId || null,
        dealId: input.dealId || null,
        fileName: input.fileName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        storagePath: input.storagePath,
        uploadedBy: input.uploadedBy || 'bot',
        createdAt: nowIso(input.createdAt),
      };
      rows.push(row);
      return lib.presentAttachment(row);
    },
    async list(memberId, filter, limit) {
      if (opts.missing) throw missingError();
      const cap = lib.clampLimit(limit);
      const matched = rows.filter((row) => {
        if (row.memberId !== memberId) return false;
        if (filter && filter.inboxItemId && row.inboxItemId !== filter.inboxItemId) return false;
        if (filter && filter.dealId && row.dealId !== filter.dealId) return false;
        return true;
      });
      matched.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return matched.slice(0, cap).map(lib.presentAttachment);
    },
    async listForInboxIds(memberId, ids) {
      if (opts.missing) throw missingError();
      const wanted = {};
      (ids || []).forEach((id) => { wanted[id] = true; });
      return rows
        .filter((row) => row.memberId === memberId && row.inboxItemId && wanted[row.inboxItemId])
        .map(lib.presentAttachment);
    },
    async get(memberId, id) {
      if (opts.missing) throw missingError();
      const row = rows.find((item) => item.id === id && item.memberId === memberId);
      return row ? Object.assign(lib.presentAttachment(row), {
        storage_path: row.storagePath,
        member_id: row.memberId,
      }) : null;
    },
    async remove(memberId, id) {
      if (opts.missing) throw missingError();
      const index = rows.findIndex((item) => item.id === id && item.memberId === memberId);
      if (index === -1) return null;
      const row = rows.splice(index, 1)[0];
      objects.delete(row.storagePath);
      return Object.assign(lib.presentAttachment(row), { storage_path: row.storagePath });
    },
    async uploadBytes(path, buffer, mimeType) {
      if (opts.missing) throw missingError();
      objects.set(path, { buffer: Buffer.from(buffer), mimeType });
    },
    async downloadBytes(path) {
      if (opts.missing) throw missingError();
      const stored = objects.get(path);
      if (!stored) return null;
      return { buffer: Buffer.from(stored.buffer), contentType: stored.mimeType || '' };
    },
    async removeObject(path) {
      objects.delete(path);
    },
    async signedDownloadUrl(path, fileName) {
      if (opts.missing) throw missingError();
      if (!objects.has(path)) return null;
      return 'https://signed.example/' + encodeURIComponent(path) + '?download=' + encodeURIComponent(fileName || 'file');
    },
    _debugSnapshot() {
      return {
        rows: rows.map((row) => Object.assign({}, row)),
        objects: Array.from(objects.keys()),
      };
    },
  };
}

function createSupabaseStore(supabase) {
  async function run(query) {
    const { data, error } = await query;
    if (error) throw wrapStoreError(error);
    return data;
  }

  return {
    async getDeal(memberId, dealId) {
      const { data, error } = await supabase
        .from('deals')
        .select('id')
        .eq('id', dealId)
        .eq('memberstack_id', memberId)
        .maybeSingle();
      if (error) throw wrapStoreError(error);
      return data || null;
    },
    async countForInbox(memberId, inboxItemId) {
      const { count, error } = await supabase
        .from('agent_attachments')
        .select('id', { count: 'exact', head: true })
        .eq('member_id', memberId)
        .eq('inbox_item_id', inboxItemId);
      if (error) throw wrapStoreError(error);
      return count || 0;
    },
    async countForDeal(memberId, dealId) {
      const { count, error } = await supabase
        .from('agent_attachments')
        .select('id', { count: 'exact', head: true })
        .eq('member_id', memberId)
        .eq('deal_id', dealId);
      if (error) throw wrapStoreError(error);
      return count || 0;
    },
    async insert(input) {
      const data = await run(supabase
        .from('agent_attachments')
        .insert({
          member_id: input.memberId,
          inbox_item_id: input.inboxItemId || null,
          deal_id: input.dealId || null,
          file_name: input.fileName,
          mime_type: input.mimeType,
          size_bytes: input.sizeBytes,
          storage_path: input.storagePath,
          uploaded_by: input.uploadedBy || 'bot',
        })
        .select(COLUMNS)
        .single());
      return lib.presentAttachment(data);
    },
    async list(memberId, filter, limit) {
      let query = supabase
        .from('agent_attachments')
        .select(COLUMNS)
        .eq('member_id', memberId)
        .order('created_at', { ascending: false })
        .limit(lib.clampLimit(limit));
      if (filter && filter.inboxItemId) query = query.eq('inbox_item_id', filter.inboxItemId);
      if (filter && filter.dealId) query = query.eq('deal_id', filter.dealId);
      const data = await run(query);
      return (data || []).map(lib.presentAttachment);
    },
    async listForInboxIds(memberId, ids) {
      const list = (ids || []).filter(Boolean);
      if (!list.length) return [];
      const data = await run(supabase
        .from('agent_attachments')
        .select(COLUMNS)
        .eq('member_id', memberId)
        .in('inbox_item_id', list)
        .order('created_at', { ascending: true }));
      return (data || []).map(lib.presentAttachment);
    },
    async get(memberId, id) {
      const { data, error } = await supabase
        .from('agent_attachments')
        .select(COLUMNS)
        .eq('id', id)
        .eq('member_id', memberId)
        .maybeSingle();
      if (error) throw wrapStoreError(error);
      if (!data) return null;
      return Object.assign(lib.presentAttachment(data), {
        storage_path: data.storage_path,
        member_id: data.member_id,
      });
    },
    async remove(memberId, id) {
      const existing = await this.get(memberId, id);
      if (!existing) return null;
      const { error } = await supabase
        .from('agent_attachments')
        .delete()
        .eq('id', id)
        .eq('member_id', memberId);
      if (error) throw wrapStoreError(error);
      return existing;
    },
    async uploadBytes(path, buffer, mimeType) {
      const { error } = await supabase.storage.from(lib.BUCKET).upload(path, buffer, {
        contentType: mimeType,
        upsert: false,
      });
      if (error) throw wrapStoreError(error);
    },
    async downloadBytes(path) {
      const { data, error } = await supabase.storage.from(lib.BUCKET).download(path);
      if (error) throw wrapStoreError(error);
      if (!data) return null;
      const buffer = Buffer.from(await data.arrayBuffer());
      return { buffer, contentType: data.type || '' };
    },
    async removeObject(path) {
      if (!path) return;
      await supabase.storage.from(lib.BUCKET).remove([path]);
    },
    async signedDownloadUrl(path, fileName) {
      const { data, error } = await supabase.storage
        .from(lib.BUCKET)
        .createSignedUrl(path, lib.SIGNED_URL_SECONDS, { download: fileName || true });
      if (error) throw wrapStoreError(error);
      return data && (data.signedUrl || data.signedURL) || null;
    },
  };
}

module.exports = {
  createMemoryStore,
  createSupabaseStore,
  missingError,
};
