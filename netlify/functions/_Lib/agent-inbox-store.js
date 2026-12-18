// Persistence for Agent Inbox drafts and Bot Activity events.
//
// createMemoryStore is the test double. createSupabaseStore talks to
// agent_inbox_items and agent_activity_events with the service-role key.
// Every read and write is filtered by member_id. A missing table is
// surfaced as error.missingTables so callers can answer 503.

const crypto = require('crypto');
const lib = require('./agent-inbox');

const INBOX_COLUMNS = [
  'id', 'member_id', 'token_id', 'action_type', 'title', 'subtitle',
  'recipient_name', 'recipient_contact', 'property_address', 'draft_subject',
  'draft_body', 'metadata', 'status', 'reviewed_at', 'created_at', 'updated_at',
].join(', ');

const ACTIVITY_COLUMNS = [
  'id', 'member_id', 'token_id', 'event_type', 'title', 'detail',
  'inbox_item_id', 'metadata', 'created_at',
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
  const inbox = [];
  const events = [];
  let seq = 0;

  function nextId(prefix) {
    seq += 1;
    return opts.uuid === false ? (prefix + seq) : crypto.randomUUID();
  }

  return {
    missing: !!opts.missing,
    async stageItem(input) {
      if (opts.missing) throw missingError();
      const at = nowIso(input.createdAt);
      const row = {
        id: input.id || nextId('inbox_'),
        memberId: input.memberId,
        tokenId: input.tokenId || null,
        actionType: input.actionType,
        title: input.title,
        subtitle: input.subtitle || null,
        recipientName: input.recipientName || null,
        recipientContact: input.recipientContact || null,
        propertyAddress: input.propertyAddress || null,
        draftSubject: input.draftSubject || null,
        draftBody: input.draftBody,
        metadata: input.metadata || {},
        status: 'pending',
        reviewedAt: null,
        createdAt: at,
        updatedAt: at,
      };
      inbox.push(row);
      return lib.presentInboxItem(row);
    },
    async listInbox(memberId, filter, limit) {
      if (opts.missing) throw missingError();
      const cap = limit || lib.LIMITS.inboxList;
      const rows = inbox.filter((row) => {
        if (row.memberId !== memberId) return false;
        if (filter === 'pending') return row.status === 'pending';
        if (filter === 'reviewed') return lib.REVIEWED_STATUSES.indexOf(row.status) !== -1;
        return true;
      });
      rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return rows.slice(0, cap).map(lib.presentInboxItem);
    },
    async countPending(memberId) {
      if (opts.missing) throw missingError();
      return inbox.filter((row) => row.memberId === memberId && row.status === 'pending').length;
    },
    async getInboxItem(memberId, id) {
      if (opts.missing) throw missingError();
      const row = inbox.find((item) => item.id === id && item.memberId === memberId);
      return row ? lib.presentInboxItem(row) : null;
    },
    async reviewItem(input) {
      if (opts.missing) throw missingError();
      const row = inbox.find((item) => item.id === input.id && item.memberId === input.memberId);
      if (!row) return null;
      if (row.status !== 'pending') {
        const err = new Error('That draft has already been reviewed.');
        err.code = 'already_reviewed';
        throw err;
      }
      const at = nowIso(input.reviewedAt);
      row.status = input.status;
      row.reviewedAt = at;
      row.updatedAt = at;
      if (input.draftSubject !== undefined) row.draftSubject = input.draftSubject;
      if (input.draftBody != null) row.draftBody = input.draftBody;
      return lib.presentInboxItem(row);
    },
    async logEvent(input) {
      if (opts.missing) throw missingError();
      const row = {
        id: input.id || nextId('evt_'),
        memberId: input.memberId,
        tokenId: input.tokenId || null,
        eventType: input.eventType,
        title: input.title,
        detail: input.detail || null,
        inboxItemId: input.inboxItemId || null,
        metadata: input.metadata || {},
        createdAt: nowIso(input.createdAt),
      };
      events.push(row);
      return lib.presentActivityEvent(row);
    },
    async listEvents(memberId, limit) {
      if (opts.missing) throw missingError();
      const rows = events.filter((row) => row.memberId === memberId);
      rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return rows.slice(0, limit || lib.LIMITS.activityList).map(lib.presentActivityEvent);
    },
    _debugSnapshot() {
      return {
        inbox: inbox.map((row) => Object.assign({}, row)),
        events: events.map((row) => Object.assign({}, row)),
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
    async stageItem(input) {
      const data = await run(supabase
        .from('agent_inbox_items')
        .insert({
          member_id: input.memberId,
          token_id: input.tokenId || null,
          action_type: input.actionType,
          title: input.title,
          subtitle: input.subtitle || null,
          recipient_name: input.recipientName || null,
          recipient_contact: input.recipientContact || null,
          property_address: input.propertyAddress || null,
          draft_subject: input.draftSubject || null,
          draft_body: input.draftBody,
          metadata: input.metadata || {},
          status: 'pending',
        })
        .select(INBOX_COLUMNS)
        .single());
      return lib.presentInboxItem(data);
    },
    async listInbox(memberId, filter, limit) {
      let query = supabase
        .from('agent_inbox_items')
        .select(INBOX_COLUMNS)
        .eq('member_id', memberId)
        .order('created_at', { ascending: false })
        .limit(limit || lib.LIMITS.inboxList);
      if (filter === 'pending') query = query.eq('status', 'pending');
      if (filter === 'reviewed') query = query.in('status', lib.REVIEWED_STATUSES.slice());
      const data = await run(query);
      return (data || []).map(lib.presentInboxItem);
    },
    async countPending(memberId) {
      const { count, error } = await supabase
        .from('agent_inbox_items')
        .select('id', { count: 'exact', head: true })
        .eq('member_id', memberId)
        .eq('status', 'pending');
      if (error) throw wrapStoreError(error);
      return count || 0;
    },
    async getInboxItem(memberId, id) {
      const { data, error } = await supabase
        .from('agent_inbox_items')
        .select(INBOX_COLUMNS)
        .eq('id', id)
        .eq('member_id', memberId)
        .maybeSingle();
      if (error) throw wrapStoreError(error);
      return lib.presentInboxItem(data);
    },
    async reviewItem(input) {
      const patch = {
        status: input.status,
        reviewed_at: nowIso(input.reviewedAt),
        updated_at: nowIso(input.reviewedAt),
      };
      if (input.draftSubject !== undefined) patch.draft_subject = input.draftSubject;
      if (input.draftBody != null) patch.draft_body = input.draftBody;
      const { data, error } = await supabase
        .from('agent_inbox_items')
        .update(patch)
        .eq('id', input.id)
        .eq('member_id', input.memberId)
        .eq('status', 'pending')
        .select(INBOX_COLUMNS);
      if (error) throw wrapStoreError(error);
      if (data && data.length) return lib.presentInboxItem(data[0]);
      const existing = await this.getInboxItem(input.memberId, input.id);
      if (!existing) return null;
      const err = new Error('That draft has already been reviewed.');
      err.code = 'already_reviewed';
      throw err;
    },
    async logEvent(input) {
      const data = await run(supabase
        .from('agent_activity_events')
        .insert({
          member_id: input.memberId,
          token_id: input.tokenId || null,
          event_type: input.eventType,
          title: input.title,
          detail: input.detail || null,
          inbox_item_id: input.inboxItemId || null,
          metadata: input.metadata || {},
        })
        .select(ACTIVITY_COLUMNS)
        .single());
      return lib.presentActivityEvent(data);
    },
    async listEvents(memberId, limit) {
      const data = await run(supabase
        .from('agent_activity_events')
        .select(ACTIVITY_COLUMNS)
        .eq('member_id', memberId)
        .order('created_at', { ascending: false })
        .limit(limit || lib.LIMITS.activityList));
      return (data || []).map(lib.presentActivityEvent);
    },
  };
}

module.exports = {
  createMemoryStore,
  createSupabaseStore,
  missingError,
};
