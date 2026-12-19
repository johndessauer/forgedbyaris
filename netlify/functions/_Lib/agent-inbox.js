// Agent Inbox and Bot Activity Feed helpers.
//
// Staging a draft never sends a message. The member id always comes from
// the verified token or Memberstack session. Caller-supplied identity
// fields are discarded. String fields are trimmed and length-bounded.

const ACTION_TYPES = Object.freeze([
  'follow_up_text',
  'follow_up_email',
  'loi_draft',
  'offer_draft',
  'callback_reminder',
  'lead_note',
]);

const ACTION_LABELS = Object.freeze({
  follow_up_text: 'Follow-up text',
  follow_up_email: 'Follow-up email',
  loi_draft: 'Letter of Intent',
  offer_draft: 'Offer',
  callback_reminder: 'Callback reminder',
  lead_note: 'Lead note',
});

const STATUSES = Object.freeze(['pending', 'approved', 'edited_approved', 'rejected']);
const REVIEWED_STATUSES = Object.freeze(['approved', 'edited_approved', 'rejected']);
const DECISIONS = Object.freeze(['approve', 'edit_approve', 'reject']);
const INBOX_FILTERS = Object.freeze(['pending', 'reviewed', 'all']);

const LIMITS = Object.freeze({
  actionType: 40,
  title: 200,
  subtitle: 300,
  recipientName: 200,
  recipientContact: 200,
  propertyAddress: 300,
  draftSubject: 300,
  draftBody: 20000,
  metadataBytes: 4000,
  activityTitle: 240,
  activityDetail: 500,
  inboxList: 50,
  activityList: 80,
});

const IDENTITY_KEYS = Object.freeze([
  'memberId', 'member_id', 'memberstack_id', 'memberstackId',
  'email', 'token', 'authorization', 'confirm', 'token_id', 'tokenId',
]);

const USAGE_COPY = Object.freeze({
  forge_get_account: { title: 'Checked your FORGE account', detail: 'Plan, credits, and remaining limits', icon: 'lookup' },
  forge_get_credit_balance: { title: 'Checked skip-trace credits', detail: 'Looked up the current credit balance', icon: 'lookup' },
  forge_get_usage_history: { title: 'Reviewed recent bot usage', detail: 'Read the recent connection history', icon: 'lookup' },
  forge_get_topup_link: { title: 'Looked up the credit top-up page', detail: 'Opened the profile link for skip-trace credits', icon: 'lookup' },
  forge_property_search_count: { title: 'Ran a property search count', detail: 'Counted matching properties. No records were purchased', icon: 'search' },
  forge_count_properties: { title: 'Counted FORGE Property Search matches', detail: 'Counted matching properties. No records were purchased', icon: 'search' },
  forge_search_properties: { title: 'Searched FORGE Property Search', detail: 'Pulled matching off-market properties', icon: 'search' },
  forge_create_crm_deal: { title: 'Saved a deal to Deal CRM', detail: 'Added a property to the Deal CRM pipeline', icon: 'lookup' },
  forge_list_saved_leads: { title: 'Looked up saved leads', detail: 'Read saved Property Search leads', icon: 'search' },
  forge_list_saved_deals: { title: 'Looked up saved deals', detail: 'Read saved Deal Analyzer runs', icon: 'lookup' },
  forge_list_crm_deals: { title: 'Looked up CRM deals', detail: 'Read the Deal CRM pipeline', icon: 'lookup' },
  forge_crm_summary: { title: 'Checked the CRM pipeline summary', detail: 'Counted deals by stage', icon: 'lookup' },
  forge_quote_owner_contact: { title: 'Quoted an owner-contact lookup', detail: 'Returned a price quote. No lookup was run', icon: 'search' },
  list_agent_inbox: { title: 'Checked the Agent Inbox', detail: 'Looked up pending and recent drafts', icon: 'lookup' },
  forge_upload_attachment: { title: 'Attached a file', detail: 'Saved a file to Agent Inbox or Deal CRM', icon: 'draft' },
  forge_list_attachments: { title: 'Looked up attachments', detail: 'Read files attached to Agent Inbox or Deal CRM', icon: 'lookup' },
  stage_agent_action: { title: 'Staged a draft for your approval', detail: 'Waiting in Agent Inbox. Nothing was sent', icon: 'draft' },
  get_buy_box: { title: 'Read your Buy Box', detail: 'Loaded Market, Strategy, and Buy Box rules', icon: 'lookup' },
  update_buy_box: { title: 'Updated your Buy Box', detail: 'Saved Guided Setup fields', icon: 'lookup' },
});

const SKIP_USAGE_TOOLS = Object.freeze([
  'initialize',
  'ping',
  'tools/list',
  'tools/call',
  'stage_agent_action',
  'update_buy_box',
  'forge_upload_attachment',
]);

function stripIdentity(payload) {
  const copy = {};
  const source = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  Object.keys(source).forEach((key) => {
    if (IDENTITY_KEYS.indexOf(key) === -1) copy[key] = source[key];
  });
  return copy;
}

function clip(value, max) {
  const text = String(value == null ? '' : value).replace(/\u0000/g, '').trim();
  if (!text) return '';
  return text.length > max ? text.slice(0, max) : text;
}

function optionalText(value, max, field) {
  if (value == null || value === '') return { value: null };
  if (typeof value !== 'string' && typeof value !== 'number') {
    return { error: field + ' must be text.' };
  }
  const text = clip(value, max + 1);
  if (text.length > max) return { error: field + ' is too long.' };
  return { value: text || null };
}

function requiredText(value, max, field) {
  if (value == null || (typeof value !== 'string' && typeof value !== 'number')) {
    return { error: field + ' is required.' };
  }
  const text = clip(value, max + 1);
  if (!text) return { error: field + ' is required.' };
  if (text.length > max) return { error: field + ' is too long.' };
  return { value: text };
}

function cleanActionType(value) {
  const raw = clip(value, LIMITS.actionType + 1).toLowerCase().replace(/[\s-]+/g, '_');
  if (!raw) return { error: 'action_type is required.' };
  if (raw.length > LIMITS.actionType) return { error: 'action_type is too long.' };
  if (!/^[a-z][a-z0-9_]*$/.test(raw)) return { error: 'action_type must be a short name like follow_up_text.' };
  return { value: raw };
}

function cleanMetadata(value) {
  if (value == null || value === '') return { value: {} };
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'metadata must be an object.' };
  }
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch (err) { return { error: 'metadata must be JSON.' }; }
  if (encoded.length > LIMITS.metadataBytes) return { error: 'metadata is too large.' };
  return { value: JSON.parse(encoded) };
}

function cleanStageInput(args) {
  const body = stripIdentity(args);
  const actionType = cleanActionType(body.action_type || body.actionType);
  if (actionType.error) return actionType;
  const title = requiredText(body.title, LIMITS.title, 'title');
  if (title.error) return title;
  const draftBody = requiredText(body.draft_body || body.draftBody, LIMITS.draftBody, 'draft_body');
  if (draftBody.error) return draftBody;
  const subtitle = optionalText(body.subtitle, LIMITS.subtitle, 'subtitle');
  if (subtitle.error) return subtitle;
  const recipientName = optionalText(body.recipient_name || body.recipientName, LIMITS.recipientName, 'recipient_name');
  if (recipientName.error) return recipientName;
  const recipientContact = optionalText(body.recipient_contact || body.recipientContact, LIMITS.recipientContact, 'recipient_contact');
  if (recipientContact.error) return recipientContact;
  const propertyAddress = optionalText(body.property_address || body.propertyAddress, LIMITS.propertyAddress, 'property_address');
  if (propertyAddress.error) return propertyAddress;
  const draftSubject = optionalText(body.draft_subject || body.draftSubject, LIMITS.draftSubject, 'draft_subject');
  if (draftSubject.error) return draftSubject;
  const metadata = cleanMetadata(body.metadata);
  if (metadata.error) return metadata;
  return {
    value: {
      actionType: actionType.value,
      title: title.value,
      subtitle: subtitle.value,
      recipientName: recipientName.value,
      recipientContact: recipientContact.value,
      propertyAddress: propertyAddress.value,
      draftSubject: draftSubject.value,
      draftBody: draftBody.value,
      metadata: metadata.value,
    },
  };
}

function cleanInboxFilter(value) {
  const raw = String(value == null || value === '' ? 'pending' : value).trim().toLowerCase();
  if (INBOX_FILTERS.indexOf(raw) === -1) return { error: 'status must be pending, reviewed, or all.' };
  return { value: raw };
}

function cleanListStatus(value) {
  if (value == null || value === '') return { value: 'all' };
  return cleanInboxFilter(value);
}

function cleanUuid(value) {
  const id = String(value == null ? '' : value).trim();
  if (!id) return { error: 'id is required.' };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
  const testId = /^[A-Za-z0-9_-]{3,80}$/.test(id);
  if (!uuid && !testId) return { error: 'id is required.' };
  return { value: id };
}

function cleanReviewInput(payload) {
  const body = stripIdentity(payload);
  const id = cleanUuid(body.id);
  if (id.error) return id;
  const decision = String(body.decision || '').trim();
  if (DECISIONS.indexOf(decision) === -1) {
    return { error: 'decision must be approve, edit_approve, or reject.' };
  }
  const draftSubject = optionalText(body.draft_subject || body.draftSubject, LIMITS.draftSubject, 'draft_subject');
  if (draftSubject.error) return draftSubject;
  let draftBody = { value: null };
  if (body.draft_body != null || body.draftBody != null) {
    draftBody = requiredText(body.draft_body || body.draftBody, LIMITS.draftBody, 'draft_body');
    if (draftBody.error) return draftBody;
  }
  if (decision === 'edit_approve' && draftBody.value == null && draftSubject.value == null) {
    return { error: 'Edit and approve needs an updated draft.' };
  }
  return {
    value: {
      id: id.value,
      decision,
      draftSubject: draftSubject.value,
      draftBody: draftBody.value,
    },
  };
}

function actionLabel(actionType) {
  return ACTION_LABELS[actionType] || String(actionType || 'Draft').replace(/_/g, ' ');
}

function subjectSuffix(item) {
  if (!item) return '';
  if (item.recipientName || item.recipient_name) return ' · ' + (item.recipientName || item.recipient_name);
  if (item.propertyAddress || item.property_address) return ' · ' + (item.propertyAddress || item.property_address);
  return '';
}

function stageActivityTitle(item) {
  const title = item && item.title ? String(item.title) : '';
  if (title) return clip(title, LIMITS.activityTitle);
  return clip('Drafted ' + actionLabel(item && item.actionType) + subjectSuffix(item), LIMITS.activityTitle);
}

function reviewActivityTitle(decision, item) {
  const label = actionLabel(item && (item.actionType || item.action_type)) + subjectSuffix(item);
  if (decision === 'edit_approve') return clip('You edited and approved: ' + label, LIMITS.activityTitle);
  if (decision === 'reject') return clip('You rejected: ' + label, LIMITS.activityTitle);
  return clip('You approved: ' + label, LIMITS.activityTitle);
}

function reviewStatus(decision) {
  if (decision === 'edit_approve') return 'edited_approved';
  if (decision === 'reject') return 'rejected';
  return 'approved';
}

function reviewEventType(decision) {
  if (decision === 'edit_approve') return 'edit';
  if (decision === 'reject') return 'reject';
  return 'approval';
}

function presentInboxItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    action_type: row.action_type || row.actionType,
    action_label: actionLabel(row.action_type || row.actionType),
    title: row.title,
    subtitle: row.subtitle || null,
    recipient_name: row.recipient_name || row.recipientName || null,
    recipient_contact: row.recipient_contact || row.recipientContact || null,
    property_address: row.property_address || row.propertyAddress || null,
    draft_subject: row.draft_subject || row.draftSubject || null,
    draft_body: row.draft_body || row.draftBody || '',
    metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
    status: row.status,
    reviewed_at: row.reviewed_at || row.reviewedAt || null,
    created_at: row.created_at || row.createdAt,
    updated_at: row.updated_at || row.updatedAt,
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
  };
}

function presentActivityEvent(row) {
  if (!row) return null;
  return {
    id: row.id,
    event_type: row.event_type || row.eventType,
    title: row.title,
    detail: row.detail || null,
    inbox_item_id: row.inbox_item_id || row.inboxItemId || null,
    metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
    created_at: row.created_at || row.createdAt,
    source: 'activity',
  };
}

function usageIcon(toolName) {
  const copy = USAGE_COPY[toolName];
  return copy ? copy.icon : 'lookup';
}

function formatUsageEvent(row) {
  const tool = row && (row.tool || row.toolName || row.tool_name) || '';
  if (!tool || SKIP_USAGE_TOOLS.indexOf(tool) !== -1) return null;
  const copy = USAGE_COPY[tool] || {
    title: 'Used a FORGE connection tool',
    detail: 'The bot called ' + tool.replace(/_/g, ' '),
    icon: 'lookup',
  };
  const status = row.status || 'ok';
  let detail = copy.detail;
  if (status === 'error') detail = 'This call did not complete.';
  if (status === 'denied') detail = 'This call was not allowed for that connection.';
  if (status === 'rate_limited') detail = 'This call waited because the connection hit its rate limit.';
  return {
    id: row.id || ('mcp-' + String(row.createdAt || row.created_at || '') + '-' + status),
    event_type: copy.icon,
    title: copy.title,
    detail: detail,
    inbox_item_id: null,
    metadata: { status: status },
    created_at: row.createdAt || row.created_at,
    source: 'mcp',
  };
}

function mergeActivityFeed(events, usageRows, limit) {
  const cap = Math.max(1, Math.min(LIMITS.activityList, Number(limit) || LIMITS.activityList));
  const items = [];
  (events || []).forEach((row) => {
    const presented = presentActivityEvent(row);
    if (presented) items.push(presented);
  });
  (usageRows || []).forEach((row) => {
    const presented = formatUsageEvent(row);
    if (presented) items.push(presented);
  });
  items.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return items.slice(0, cap);
}

function isMissingRelation(error) {
  if (!error) return false;
  const code = String(error.code || error.status || '');
  const message = String(error.message || error.details || error.hint || '');
  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST204') return true;
  return /does not exist|Could not find the table|schema cache/i.test(message);
}

const MISSING_TABLES_MESSAGE = 'Agent Inbox is not ready yet. Run sql/migrations/add-agent-inbox-activity.sql, then try again.';

module.exports = {
  ACTION_TYPES,
  ACTION_LABELS,
  STATUSES,
  REVIEWED_STATUSES,
  DECISIONS,
  INBOX_FILTERS,
  LIMITS,
  IDENTITY_KEYS,
  USAGE_COPY,
  stripIdentity,
  clip,
  cleanStageInput,
  cleanInboxFilter,
  cleanListStatus,
  cleanReviewInput,
  cleanUuid,
  actionLabel,
  stageActivityTitle,
  reviewActivityTitle,
  reviewStatus,
  reviewEventType,
  presentInboxItem,
  presentActivityEvent,
  formatUsageEvent,
  mergeActivityFeed,
  isMissingRelation,
  MISSING_TABLES_MESSAGE,
};
