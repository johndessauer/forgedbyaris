// MCP tool handlers. Every handler reads ctx.memberId from the token.
// Arguments named memberId, email, or confirm are discarded.
//
// Paid property search must call store.acquireConcurrency(memberId, 2)
// before the vendor request and releaseConcurrency in a finally block.
// Count previews and CRM writes do not take a concurrency slot.

const config = require('./mcp-config');
const dataLib = require('./mcp-data');
const skipTrace = require('./skip-trace-http');
const inboxLib = require('./agent-inbox');
const buyBoxLib = require('./buy-box');
const attachLib = require('./agent-attachments');
const attachService = require('./agent-attachments-service');
const searchCore = require('./property-search-core');
const { LEAD_CRITERIA } = require('./lead-criteria');

const PLAY_IDS = Object.keys(LEAD_CRITERIA);
const PROPERTY_TYPE_IDS = ['sfr', 'condo', 'townhome', 'multifamily', 'apartment', 'land', 'mobile', 'other'];

const INSTRUCTIONS = 'FORGE connection. The member is the token owner. Do not send a member id. You can read the account, credits, usage, a top-up link, saved leads, saved deal analyses, the CRM, and the member\'s Investor Buy Box. Use forge_count_properties for a free $0 match count, then forge_search_properties to pull matching records within the member\'s daily Property Search cap. Save qualified leads into Deal CRM with forge_create_crm_deal. Owner contact returns a price quote only and does not run a lookup. Score every deal and write every LOI against the Buy Box from get_buy_box. You may save Buy Box fields during onboarding with update_buy_box. You may stage follow-up texts, emails, LOIs, offers, callback reminders, and lead notes into the member\'s Agent Inbox with stage_agent_action. Staging never sends a message. You may attach PDFs, images, spreadsheets, Word docs, and text files to an Agent Inbox item or Deal CRM deal with forge_upload_attachment, or include up to 3 files on stage_agent_action. The member reviews those drafts in FORGE CRM. Use list_agent_inbox and forge_list_attachments to see what was approved, edited, rejected, or attached. You cannot email, text, mail, delete, change billing, or buy credits.';

function toolDef(name, description, properties, required, readOnly) {
  return {
    name,
    description,
    inputSchema: {
      type: 'object',
      properties: properties || {},
      additionalProperties: false,
      required: required || [],
    },
    annotations: {
      readOnlyHint: readOnly !== false,
      destructiveHint: false,
      openWorldHint: name === 'forge_property_search_count' || name === 'forge_count_properties' || name === 'forge_search_properties',
    },
    _required: required || [],
  };
}

const TOOL_DEFS = [
  toolDef('forge_get_account', 'Plan tier, token scopes, remaining daily limits, and the current skip-trace balance. The member is the token owner.', {}),
  toolDef('forge_get_credit_balance', 'Current skip-trace credit balance in cents. This connection cannot buy credits.', {}),
  toolDef('forge_get_usage_history', 'Recent MCP calls for this member, plus recent owner-contact lookups.', {
    limit: { type: 'integer', description: 'How many rows to return. 1 to 50. Default 25.' },
  }),
  toolDef('forge_get_topup_link', 'Profile URL where the member can add skip-trace credits. The bot cannot open checkout or charge a card.', {}),
  toolDef('forge_property_search_count', 'Free Property Search match count. Does not return records and does not bill.', {
    location: { type: 'string', description: 'City and state, or a ZIP code.' },
    plays: { type: 'string', description: 'Comma-separated lead type ids, such as prefore or highequity.' },
    ptypes: { type: 'string', description: 'Comma-separated property type ids.' },
    pmode: { type: 'string', description: 'include or exclude.' },
    match: { type: 'string', description: 'all. any is rejected when more than one lead type is selected.' },
    emin: { type: 'string', description: 'Minimum equity percent.' },
    emax: { type: 'string', description: 'Maximum equity percent.' },
    open: { type: 'string', description: '1 to allow a count with no lead type when another filter is set.' },
  }),
  toolDef('forge_count_properties', 'Free FORGE Property Search match count. Purchase=0, $0 cost, and no daily or monthly cap charge. Does not return records. Valid plays: ' + PLAY_IDS.join(', ') + '. Valid property_types: ' + PROPERTY_TYPE_IDS.join(', ') + '. property_mode is include or exclude. match is all or any; any is rejected when more than one play is selected.', {
    location: { type: 'string', description: 'Required. ZIP code, city and state, or another FORGE Property Search location.' },
    plays: { type: 'array', items: { type: 'string' }, description: 'FORGE play IDs: ' + PLAY_IDS.join(', ') + '.' },
    property_types: { type: 'array', items: { type: 'string' }, description: 'Property type ids: ' + PROPERTY_TYPE_IDS.join(', ') + '.' },
    property_mode: { type: 'string', description: 'include or exclude. Default include.' },
    match: { type: 'string', description: 'all or any. Default all. any is rejected when more than one play is selected.' },
    equity_min: { type: 'number', description: 'Minimum equity percent.' },
    equity_max: { type: 'number', description: 'Maximum equity percent.' },
  }, ['location']),
  toolDef('forge_search_properties', 'Live FORGE Property Search. Purchases matching records and enforces the member daily cap and the site monthly cap. Request only the records you need. limit defaults to 10 and cannot exceed 25. Valid plays: ' + PLAY_IDS.join(', ') + '.', {
    location: { type: 'string', description: 'Required. ZIP code, city and state, or another FORGE Property Search location.' },
    plays: { type: 'array', items: { type: 'string' }, description: 'FORGE play IDs: ' + PLAY_IDS.join(', ') + '.' },
    property_types: { type: 'array', items: { type: 'string' }, description: 'Property type ids: ' + PROPERTY_TYPE_IDS.join(', ') + '.' },
    property_mode: { type: 'string', description: 'include or exclude. Default include.' },
    match: { type: 'string', description: 'all or any. Default all. any is rejected when more than one play is selected.' },
    equity_min: { type: 'number', description: 'Minimum equity percent.' },
    equity_max: { type: 'number', description: 'Maximum equity percent.' },
    limit: { type: 'integer', description: 'How many properties to return. 1 to 25. Default 10.' },
    start: { type: 'integer', description: 'Pagination offset. Default 0.' },
    min_avm: { type: 'number', description: 'Keep properties whose AVM is at least this amount. Null AVM rows are dropped when this is set.' },
    max_avm: { type: 'number', description: 'Keep properties whose AVM is at most this amount. Null AVM rows are dropped when this is set.' },
  }, ['location'], false),
  toolDef('forge_list_saved_leads', 'Saved Property Search leads for this member. Summary fields only.', {
    limit: { type: 'integer' },
  }),
  toolDef('forge_list_saved_deals', 'Saved Deal Analyzer runs for this member. Numbers and chat transcripts are not included.', {
    limit: { type: 'integer' },
  }),
  toolDef('forge_list_crm_deals', 'CRM pipeline deals for this member, including saved deal numbers.', {
    stage: { type: 'string', description: 'Optional stage filter.' },
    limit: { type: 'integer' },
  }),
  toolDef('forge_crm_summary', 'Count of this member\'s CRM deals by stage.', {}),
  toolDef('forge_create_crm_deal', 'Save a property into this member\'s Deal CRM. The member id always comes from the connection token. Duplicate active addresses are refused unless allow_duplicate is true. strategy is a CRM deal type such as wholesale, fix_flip, lt_rental, str_mtr, units_2_4, or commercial_5plus.', {
    address: { type: 'string', description: 'Required street address, or a full one-line property address.' },
    city: { type: 'string' },
    state: { type: 'string' },
    zip: { type: 'string' },
    strategy: { type: 'string', description: 'CRM deal type. Default wholesale.' },
    stage: { type: 'string', description: 'CRM stage. Default New Lead.' },
    seller_name: { type: 'string' },
    seller_phone: { type: 'string' },
    seller_email: { type: 'string' },
    asking_price: { type: 'number' },
    arv: { type: 'number' },
    rehab_estimate: { type: 'number' },
    deal_numbers: { type: 'object', description: 'Strategy deal numbers stored on deals.deal_numbers.' },
    notes: { type: 'string' },
    zillow_url: { type: 'string' },
    property_radar_id: { type: 'string' },
    source: { type: 'string' },
    allow_duplicate: { type: 'boolean', description: 'True to create another deal at the same address. Default false.' },
  }, ['address'], false),
  toolDef('forge_quote_owner_contact', 'Price quote for an owner-contact lookup. Does not call the lookup vendor and does not charge.', {
    street: { type: 'string' },
    address: { type: 'string', description: 'Street address. A full one-line address is accepted when city and state are included.' },
    city: { type: 'string' },
    state: { type: 'string', description: 'Two-letter state.' },
    zip: { type: 'string' },
    ownerName: { type: 'string' },
    firstName: { type: 'string' },
    lastName: { type: 'string' },
  }),
  toolDef('stage_agent_action', 'Stage a draft follow-up, LOI, offer, callback reminder, or lead note in the member\'s Agent Inbox. Does not send anything. The member must approve it in FORGE CRM.', {
    action_type: { type: 'string', description: 'follow_up_text, follow_up_email, loi_draft, offer_draft, callback_reminder, or lead_note.' },
    title: { type: 'string', description: 'Short title shown in Agent Inbox, such as Drafted LOI for 1842 Maple Ave.' },
    subtitle: { type: 'string' },
    recipient_name: { type: 'string' },
    recipient_contact: { type: 'string', description: 'Phone or email the member would use after they approve.' },
    property_address: { type: 'string' },
    draft_subject: { type: 'string' },
    draft_body: { type: 'string', description: 'Full draft the member will review. Required.' },
    metadata: { type: 'object', description: 'Optional extra fields. Keep it small.' },
    deal_id: { type: 'string', description: 'Optional Deal CRM deal to link this draft and any inline attachments to.' },
    attachments: {
      type: 'array',
      description: 'Optional files to attach to the staged draft. Max 3 files and 4 MB total. Each item needs file_name, mime_type, and content_base64.',
      items: {
        type: 'object',
        properties: {
          file_name: { type: 'string' },
          mime_type: { type: 'string' },
          content_base64: { type: 'string' },
        },
        required: ['file_name', 'mime_type', 'content_base64'],
      },
    },
  }, ['action_type', 'title', 'draft_body'], false),
  toolDef('list_agent_inbox', 'Read this member\'s Agent Inbox. Use it to see which drafts are still pending and which were approved, edited, or rejected. Does not send anything.', {
    status: { type: 'string', description: 'pending, reviewed, or all. Default all.' },
    limit: { type: 'integer', description: 'How many rows to return. 1 to 50. Default 25.' },
  }),
  toolDef('forge_upload_attachment', 'Upload a file and attach it to this member\'s Agent Inbox item, Deal CRM deal, or both. Allowed types: PDF, PNG, JPG, WEBP, CSV, XLSX, DOCX, TXT, MD. Max 4 MB. Does not send anything.', {
    file_name: { type: 'string', description: 'Original file name, including extension.' },
    mime_type: { type: 'string', description: 'MIME type that matches the extension.' },
    content_base64: { type: 'string', description: 'Base64-encoded file bytes. Max 4 MB decoded.' },
    inbox_item_id: { type: 'string', description: 'Agent Inbox item id. Required unless deal_id is set.' },
    deal_id: { type: 'string', description: 'Deal CRM deal id. Required unless inbox_item_id is set.' },
  }, ['file_name', 'mime_type', 'content_base64'], false),
  toolDef('forge_list_attachments', 'List this member\'s Agent Inbox or Deal CRM attachments. Metadata only. Does not return file bytes.', {
    inbox_item_id: { type: 'string', description: 'Optional Agent Inbox item id.' },
    deal_id: { type: 'string', description: 'Optional Deal CRM deal id.' },
    limit: { type: 'integer', description: 'How many rows to return. 1 to 50. Default 25.' },
  }),
  toolDef('get_buy_box', 'Read this member\'s saved Market, Strategy, Buy Box rules, bot name, and Guided Setup completion so you can score every deal and write every LOI against their exact criteria.', {}),
  toolDef('update_buy_box', 'Save or update this member\'s Buy Box fields during onboarding or chat. Marks Guided Setup steps when asked. Does not send messages or change billing.', {
    bot_name: { type: 'string', description: 'What the member wants to name their bot.' },
    primary_market: { type: 'string', description: 'Primary city, metro, or county.' },
    focus_zip_codes: { type: 'string', description: 'ZIP codes the member wants to focus on.' },
    max_drive_time: { type: 'string', description: 'How far the member will drive for a deal.' },
    strategies: { type: 'string', description: 'Wholesale, fix and flip, rental, or other strategies.' },
    monthly_profit_goal: { type: 'string', description: 'Monthly profit goal in the member\'s words.' },
    buy_box_summary: { type: 'string', description: 'Short summary of the deals the member will buy.' },
    max_offer_rule: { type: 'string', description: 'How the member wants max offer calculated.' },
    min_assignment_fee: { type: 'string', description: 'Minimum assignment fee.' },
    min_dscr: { type: 'string', description: 'Minimum DSCR for rental deals.' },
    deal_score_floor: { type: 'integer', description: 'Lowest deal score the member will pursue, 0 to 100.' },
    completed_steps: { type: 'object', description: 'Optional flags for bot, market, strategy, and buy_box.' },
    mark_step: { type: 'string', description: 'bot, market, strategy, or buy_box.' },
    mark_done: { type: 'boolean', description: 'True to mark the step done. False to save for later.' },
  }, [], false),
];

const TOOLS_BY_NAME = {};
TOOL_DEFS.forEach((tool) => { TOOLS_BY_NAME[tool.name] = tool; });

const IDENTITY_KEYS = [
  'memberId', 'member_id', 'memberstack_id', 'memberstackId',
  'email', 'token', 'authorization', 'confirm',
];

function publicTool(tool) {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: tool.annotations,
  };
}

function listTools(scopes) {
  const allowed = config.toolsForScopes(scopes);
  return TOOL_DEFS.filter((tool) => allowed.indexOf(tool.name) !== -1).map(publicTool);
}

function stripIdentity(args) {
  const copy = {};
  const source = args && typeof args === 'object' ? args : {};
  Object.keys(source).forEach((key) => {
    if (IDENTITY_KEYS.indexOf(key) === -1) copy[key] = source[key];
  });
  return copy;
}

function usageBuckets(now, memberId) {
  const iso = now.toISOString();
  return { day: memberId + ':' + iso.slice(0, 10), month: iso.slice(0, 7) };
}

function remaining(limit, used) {
  return Math.max(0, limit - used);
}

async function accountPayload(ctx) {
  const now = ctx.now || new Date();
  const caps = skipTrace.capsFromEnv(ctx.env || {});
  const slot = usageBuckets(now, ctx.memberId);
  let usage = { daily: 0, monthly: 0 };
  try {
    if (ctx.skipTraceStore && ctx.skipTraceStore.peekUsage) {
      usage = await ctx.skipTraceStore.peekUsage(slot.day, slot.month);
    }
  } catch (err) {
    usage = null;
  }
  let credits = { balanceCents: 0, heldCents: 0, includedUnits: 0, includedMonth: null };
  try {
    credits = await ctx.data.getCredits(ctx.memberId);
  } catch (err) {
    credits = null;
  }
  let property = null;
  try {
    property = await ctx.data.propertyLimits(ctx.memberId, now);
  } catch (err) {
    property = null;
  }
  const plan = config.planSummary(ctx.access.planConnections);
  const rate = ctx.rate || {};
  return {
    plan: plan,
    scopes: ctx.token.scopes,
    tools: config.toolsForScopes(ctx.token.scopes),
    token: {
      id: ctx.token.id,
      name: ctx.token.name,
      prefix: ctx.token.prefix,
      monthlySpendCapCents: ctx.token.monthlySpendCapCents,
    },
    limits: {
      skipTrace: usage ? {
        dailyLimit: caps.daily,
        dailyUsed: usage.daily,
        dailyRemaining: remaining(caps.daily, usage.daily),
        monthlyVendorLimit: caps.monthly,
        monthlyVendorUsed: usage.monthly,
      } : null,
      propertySearch: property,
      requests: {
        perMinute: rate.minuteCap,
        perHour: rate.hourCap,
        minuteUsed: rate.minuteHits,
        hourUsed: rate.hourHits,
        minuteRemaining: rate.minuteCap == null ? null : remaining(rate.minuteCap, rate.minuteHits),
        hourRemaining: rate.hourCap == null ? null : remaining(rate.hourCap, rate.hourHits),
      },
    },
    credits: credits,
    topupUrl: config.topupUrl(ctx.env),
    note: 'Monthly spend ceiling is stored for paid tools and is not charged by this connection.',
  };
}

async function quoteOwner(ctx, args) {
  const body = stripIdentity(args);
  const response = await skipTrace.runLookup({
    env: ctx.env || {},
    store: ctx.skipTraceStore,
    memberId: ctx.memberId,
    body: body,
    fetch: ctx.fetch,
    now: ctx.now || new Date(),
  });
  let payload = {};
  try { payload = JSON.parse(response.body || '{}'); } catch (err) { payload = { error: 'Quote could not be read.' }; }
  payload.quote = true;
  payload.lookupRan = false;
  if (response.statusCode >= 400) {
    return { isError: true, data: payload };
  }
  return { isError: false, data: payload };
}

async function propertyCount(ctx, args) {
  const params = stripIdentity(args);
  const previewCount = ctx.previewCount;
  if (!previewCount) return { isError: true, data: { error: 'Property Search count is unavailable.', code: 'unavailable' } };
  const preview = await previewCount(params);
  if (!preview || preview.ok === false) {
    return { isError: true, data: { error: (preview && preview.error) || 'That count could not be run.', code: 'invalid' } };
  }
  return {
    isError: false,
    data: {
      count: preview.count,
      demo: !!preview.demo,
      location: preview.location,
      leadTypes: preview.leadTypes,
      approximate: preview.approximate,
      link: preview.link,
      propertyTypes: preview.propertyTypes,
      propertyMode: preview.propertyMode,
      match: preview.match,
      liveError: preview.liveError || null,
      billed: false,
      records: [],
      note: 'Match count only. No records were purchased.',
    },
  };
}

async function logActivity(ctx, entry) {
  if (!ctx.agentStore || !ctx.agentStore.logEvent) return;
  try {
    await ctx.agentStore.logEvent(entry);
  } catch (err) {
    console.error('mcp activity log failed', err && err.message);
  }
}

async function countProperties(ctx, args) {
  const run = ctx.countProperties || ((params) => searchCore.runMemberCount(params, { env: ctx.env }));
  const preview = await run(stripIdentity(args));
  if (!preview || preview.ok === false) {
    return { isError: true, data: { error: (preview && preview.error) || 'That count could not be run.', code: preview && preview.status === 400 ? 'invalid' : 'unavailable' } };
  }
  await logActivity(ctx, {
    memberId: ctx.memberId,
    tokenId: ctx.token && ctx.token.id,
    eventType: 'search',
    title: inboxLib.clip('Counted FORGE Property Search matches', inboxLib.LIMITS.activityTitle),
    detail: inboxLib.clip((preview.count == null ? 'Count unavailable' : preview.count + ' matches') + (args.location ? ' in ' + args.location : '') + '. No records were purchased.', inboxLib.LIMITS.activityDetail),
    metadata: { source: 'forge_count_properties', billed: false, count: preview.count },
  });
  return {
    isError: false,
    data: {
      count: preview.count,
      demo: !!preview.demo,
      lead_types: preview.lead_types,
      filters_applied: preview.filters_applied,
      forge_search_url: preview.forge_search_url,
      liveError: preview.liveError || null,
      billed: false,
      note: 'Match count only. No records were purchased and no spend cap was charged.',
    },
  };
}

async function searchProperties(ctx, args) {
  const clean = stripIdentity(args);
  let acquired = false;
  if (ctx.store && ctx.store.acquireConcurrency) {
    const slot = await ctx.store.acquireConcurrency(ctx.memberId, config.PAID_CONCURRENCY_CAP);
    if (!slot || slot.ok === false) {
      return { isError: true, data: { error: 'This connection already has two Property Search requests running. Try again in a moment.', code: 'concurrency' } };
    }
    acquired = true;
  }
  try {
    const run = ctx.searchProperties || ((memberId, params) => searchCore.runMemberSearch(memberId, params, { env: ctx.env }));
    const searched = await run(ctx.memberId, clean);
    if (!searched || searched.ok === false) {
      const code = searched && searched.code ? searched.code : (searched && searched.status === 400 ? 'invalid' : (searched && searched.status === 429 ? 'spend_cap' : 'unavailable'));
      return {
        isError: true,
        data: {
          error: (searched && searched.error) || 'That search could not be run.',
          code,
          quota: searched && searched.quota ? searched.quota : null,
        },
      };
    }
    await logActivity(ctx, {
      memberId: ctx.memberId,
      tokenId: ctx.token && ctx.token.id,
      eventType: 'search',
      title: inboxLib.clip('Searched FORGE Property Search', inboxLib.LIMITS.activityTitle),
      detail: inboxLib.clip('Returned ' + searched.returned_count + ' properties' + (clean.location ? ' in ' + clean.location : '') + '.', inboxLib.LIMITS.activityDetail),
      metadata: {
        source: 'forge_search_properties',
        returned_count: searched.returned_count,
        fetched_count: searched.fetched_count,
        demo: !!searched.demo,
      },
    });
    return {
      isError: false,
      data: {
        properties: searched.properties,
        total: searched.total,
        fetched_count: searched.fetched_count,
        matched_count: searched.matched_count,
        returned_count: searched.returned_count,
        demo: !!searched.demo,
        billed: !!searched.billed,
        filters_applied: searched.filters_applied,
        forge_search_url: searched.forge_search_url,
        quota: searched.quota || null,
      },
    };
  } finally {
    if (acquired && ctx.store && ctx.store.releaseConcurrency) {
      try { await ctx.store.releaseConcurrency(ctx.memberId); }
      catch (err) { console.error('mcp concurrency release failed', err && err.message); }
    }
  }
}

function extraDealNote(args) {
  const parts = [];
  if (args.notes) parts.push(String(args.notes).trim());
  if (args.source) parts.push('Source: ' + String(args.source).trim());
  if (args.property_radar_id) parts.push('Property Search id: ' + String(args.property_radar_id).trim());
  if (args.zillow_url) parts.push('Zillow: ' + String(args.zillow_url).trim());
  return parts.filter(Boolean).join('\n') || null;
}

async function createCrmDeal(ctx, args) {
  if (!ctx.data || !ctx.data.createCrmDeal) {
    return { isError: true, data: { error: 'Deal CRM is unavailable.', code: 'unavailable' } };
  }
  const clean = stripIdentity(args);
  const address = dataLib.composePropertyAddress(clean);
  if (!address) return { isError: true, data: { error: 'address is required.', code: 'invalid' } };
  const dealType = dataLib.resolveDealType(clean.strategy);
  if (dealType.error) return { isError: true, data: { error: dealType.error, code: 'invalid' } };
  const stage = dataLib.resolveStage(clean.stage);
  if (stage.error) return { isError: true, data: { error: stage.error, code: 'invalid' } };
  const numbers = dataLib.dealNumbersFromInput(clean);
  if (numbers.error) return { isError: true, data: { error: numbers.error, code: 'invalid' } };

  const allowDuplicate = clean.allow_duplicate === true || clean.allow_duplicate === 'true';
  if (!allowDuplicate && ctx.data.findActiveCrmDealByAddress) {
    const existing = await ctx.data.findActiveCrmDealByAddress(ctx.memberId, address);
    if (existing) {
      return {
        isError: false,
        data: {
          created: false,
          already_exists: true,
          deal: existing,
          crm_url: config.publicOrigin(ctx.env) + '/crm.html',
        },
      };
    }
  }

  const sellerName = dataLib.clipText(clean.seller_name, 200);
  const deal = await ctx.data.createCrmDeal(ctx.memberId, {
    propertyAddress: address,
    dealType: dealType.value,
    stage: stage.value,
    dealNumbers: numbers.value,
    sellerName: sellerName,
    sellerPhone: dataLib.clipText(clean.seller_phone, 40),
    sellerEmail: dataLib.clipText(clean.seller_email, 200),
    notes: extraDealNote(clean),
  });

  await logActivity(ctx, {
    memberId: ctx.memberId,
    tokenId: ctx.token && ctx.token.id,
    eventType: 'crm',
    title: inboxLib.clip('Added ' + address + ' to Deal CRM', inboxLib.LIMITS.activityTitle),
    detail: inboxLib.clip(clean.notes || ('Saved ' + address + ' to Deal CRM.'), inboxLib.LIMITS.activityDetail),
    metadata: { source: 'forge_create_crm_deal', deal_id: deal.id, address: address },
  });

  return {
    isError: false,
    data: {
      created: true,
      deal: deal,
      crm_url: config.publicOrigin(ctx.env) + '/crm.html',
    },
  };
}

function inboxUnavailable() {
  return { isError: true, data: { error: inboxLib.MISSING_TABLES_MESSAGE, code: 'unavailable' } };
}

function attachmentsUnavailable() {
  return { isError: true, data: { error: attachLib.MISSING_TABLES_MESSAGE, code: 'unavailable' } };
}

function attachmentFailure(err) {
  if (err && (err.missingTables || attachLib.isMissingRelation(err))) return attachmentsUnavailable();
  if (err && err.name === 'AttachmentError') {
    return { isError: true, data: { error: err.message, code: err.code || 'invalid' } };
  }
  throw err;
}

function buyBoxUnavailable() {
  return { isError: true, data: { error: buyBoxLib.MISSING_TABLE_MESSAGE, code: 'unavailable' } };
}

async function getBuyBox(ctx) {
  if (!ctx.buyBoxStore || !ctx.buyBoxStore.getBuyBox) return buyBoxUnavailable();
  const box = await ctx.buyBoxStore.getBuyBox(ctx.memberId);
  return {
    isError: false,
    data: {
      buy_box: box,
      completed_count: box.completed_count,
      completed_steps: box.completed_steps,
      note: 'Score every deal and write every LOI against these saved criteria. Empty fields mean Guided Setup is not finished yet.',
    },
  };
}

async function updateBuyBox(ctx, args) {
  if (!ctx.buyBoxStore || !ctx.buyBoxStore.upsertBuyBox) return buyBoxUnavailable();
  const cleaned = buyBoxLib.cleanUpsertInput(args);
  if (cleaned.error) return { isError: true, data: { error: cleaned.error, code: 'invalid' } };
  const saved = await ctx.buyBoxStore.upsertBuyBox({
    memberId: ctx.memberId,
    patch: cleaned.value.patch,
    completedSteps: cleaned.value.completedSteps,
    markStep: cleaned.value.markStep,
    markDone: cleaned.value.markDone,
  });
  if (ctx.agentStore && ctx.agentStore.logEvent) {
    try {
      await ctx.agentStore.logEvent({
        memberId: ctx.memberId,
        tokenId: ctx.token && ctx.token.id,
        eventType: 'lookup',
        title: buyBoxLib.activityTitle(saved),
        detail: 'Guided Setup is ' + saved.completed_count + ' of 4 steps done',
        metadata: { completed_count: saved.completed_count, source: 'update_buy_box' },
      });
    } catch (err) {
      console.error('buy box activity log failed', err && err.message);
    }
  }
  return {
    isError: false,
    data: {
      buy_box: saved,
      completed_count: saved.completed_count,
      completed_steps: saved.completed_steps,
      note: 'Buy Box saved. Score the next deal against these criteria.',
    },
  };
}

async function stageAgentAction(ctx, args) {
  if (!ctx.agentStore || !ctx.agentStore.stageItem) return inboxUnavailable();
  const cleaned = inboxLib.cleanStageInput(args);
  if (cleaned.error) return { isError: true, data: { error: cleaned.error, code: 'invalid' } };
  const dealIdRaw = args && (args.deal_id || args.dealId);
  const dealCheck = attachLib.cleanUuid(dealIdRaw, 'deal_id');
  if (dealCheck.error) return { isError: true, data: { error: dealCheck.error, code: 'invalid' } };
  const stagedFiles = attachLib.validateStageAttachments(args && args.attachments);
  if (stagedFiles.error) return { isError: true, data: { error: stagedFiles.error, code: 'invalid' } };
  if (stagedFiles.value.length && (!ctx.attachmentStore)) return attachmentsUnavailable();
  if (dealCheck.value) {
    try {
      await attachService.assertDealOwner(ctx.attachmentStore, ctx.data, ctx.memberId, dealCheck.value);
    } catch (err) {
      return attachmentFailure(err);
    }
  }
  const metadata = Object.assign({}, cleaned.value.metadata);
  if (dealCheck.value) metadata.deal_id = dealCheck.value;
  const item = await ctx.agentStore.stageItem({
    memberId: ctx.memberId,
    tokenId: ctx.token && ctx.token.id,
    actionType: cleaned.value.actionType,
    title: cleaned.value.title,
    subtitle: cleaned.value.subtitle,
    recipientName: cleaned.value.recipientName,
    recipientContact: cleaned.value.recipientContact,
    propertyAddress: cleaned.value.propertyAddress,
    draftSubject: cleaned.value.draftSubject,
    draftBody: cleaned.value.draftBody,
    metadata: metadata,
  });
  let attachments = [];
  if (stagedFiles.value.length) {
    try {
      attachments = await attachService.uploadMany({
        store: ctx.attachmentStore,
        agentStore: ctx.agentStore,
        data: ctx.data,
        memberId: ctx.memberId,
        files: stagedFiles.value,
        inboxItemId: item.id,
        dealId: dealCheck.value,
      });
    } catch (err) {
      return attachmentFailure(err);
    }
  }
  try {
    await ctx.agentStore.logEvent({
      memberId: ctx.memberId,
      tokenId: ctx.token && ctx.token.id,
      eventType: 'draft',
      title: inboxLib.stageActivityTitle(item),
      detail: attachments.length ? ('Waiting in Agent Inbox with ' + attachments.length + ' file' + (attachments.length === 1 ? '' : 's')) : 'Waiting in Agent Inbox',
      inboxItemId: item.id,
      metadata: { action_type: item.action_type, status: 'pending', deal_id: dealCheck.value || null, attachment_count: attachments.length },
    });
  } catch (err) {
    console.error('agent inbox activity log failed', err && err.message);
  }
  return {
    isError: false,
    data: {
      item: Object.assign({}, item, { attachments: attachments }),
      attachments: attachments,
      sent: false,
      note: 'Draft staged in Agent Inbox. Nothing was sent. The member must approve it in FORGE CRM.',
    },
  };
}

async function listAgentInbox(ctx, args) {
  if (!ctx.agentStore || !ctx.agentStore.listInbox) return inboxUnavailable();
  const filter = inboxLib.cleanListStatus(args.status);
  if (filter.error) return { isError: true, data: { error: filter.error, code: 'invalid' } };
  const limit = dataLib.clampLimit(args.limit, 25);
  const items = await attachService.attachToInboxItems(
    ctx.attachmentStore,
    ctx.memberId,
    await ctx.agentStore.listInbox(ctx.memberId, filter.value, limit)
  );
  const pendingCount = await ctx.agentStore.countPending(ctx.memberId);
  return {
    isError: false,
    data: {
      pending_count: pendingCount,
      status: filter.value,
      items: items,
      note: 'These drafts stay in FORGE until the member approves, edits, or rejects them. This tool does not send messages.',
    },
  };
}

async function uploadAttachment(ctx, args) {
  if (!ctx.attachmentStore) return attachmentsUnavailable();
  try {
    const attachment = await attachService.uploadFromArgs({
      store: ctx.attachmentStore,
      agentStore: ctx.agentStore,
      data: ctx.data,
      memberId: ctx.memberId,
      args: args,
    });
    await logActivity(ctx, {
      memberId: ctx.memberId,
      tokenId: ctx.token && ctx.token.id,
      eventType: 'attachment',
      title: inboxLib.clip('Attached ' + attachment.file_name, inboxLib.LIMITS.activityTitle),
      detail: inboxLib.clip(
        (attachment.inbox_item_id ? 'Agent Inbox' : 'Deal CRM') + ' · ' + attachLib.formatBytes(attachment.size_bytes),
        inboxLib.LIMITS.activityDetail
      ),
      inboxItemId: attachment.inbox_item_id,
      metadata: {
        source: 'forge_upload_attachment',
        attachment_id: attachment.id,
        inbox_item_id: attachment.inbox_item_id,
        deal_id: attachment.deal_id,
        file_name: attachment.file_name,
        size_bytes: attachment.size_bytes,
      },
    });
    return {
      isError: false,
      data: {
        uploaded: true,
        attachment: {
          id: attachment.id,
          file_name: attachment.file_name,
          mime_type: attachment.mime_type,
          size_bytes: attachment.size_bytes,
          inbox_item_id: attachment.inbox_item_id,
          deal_id: attachment.deal_id,
          created_at: attachment.created_at,
        },
      },
    };
  } catch (err) {
    return attachmentFailure(err);
  }
}

async function listAttachments(ctx, args) {
  if (!ctx.attachmentStore) return attachmentsUnavailable();
  const inbox = attachLib.cleanUuid(args.inbox_item_id || args.inboxItemId, 'inbox_item_id');
  if (inbox.error) return { isError: true, data: { error: inbox.error, code: 'invalid' } };
  const deal = attachLib.cleanUuid(args.deal_id || args.dealId, 'deal_id');
  if (deal.error) return { isError: true, data: { error: deal.error, code: 'invalid' } };
  try {
    if (inbox.value) await attachService.assertInboxOwner(ctx.agentStore, ctx.memberId, inbox.value);
    if (deal.value) await attachService.assertDealOwner(ctx.attachmentStore, ctx.data, ctx.memberId, deal.value);
    const items = await ctx.attachmentStore.list(ctx.memberId, {
      inboxItemId: inbox.value,
      dealId: deal.value,
    }, attachLib.clampLimit(args.limit));
    return { isError: false, data: { items: items } };
  } catch (err) {
    return attachmentFailure(err);
  }
}

async function callTool(name, args, ctx) {
  const allowed = config.toolsForScopes(ctx.token.scopes);
  if (!TOOLS_BY_NAME[name]) return { unknown: true };
  if (allowed.indexOf(name) === -1) {
    return { isError: true, data: { error: 'This token does not include that tool.', code: 'insufficient_scope' } };
  }
  const clean = stripIdentity(args);
  try {
    if (name === 'forge_get_account') return { isError: false, data: await accountPayload(ctx) };
    if (name === 'forge_get_credit_balance') {
      const credits = await ctx.data.getCredits(ctx.memberId);
      return {
        isError: false,
        data: Object.assign({}, credits, {
          availableCents: credits.balanceCents,
          topupUrl: config.topupUrl(ctx.env),
          note: 'Skip-trace balance in cents. This connection cannot buy credits.',
        }),
      };
    }
    if (name === 'forge_get_usage_history') {
      const limit = dataLib.clampLimit(clean.limit, 25);
      const calls = await ctx.store.listUsage(ctx.memberId, limit);
      let skipTraceRecent = [];
      if (ctx.skipTraceStore && ctx.skipTraceStore.listRecent) {
        skipTraceRecent = await ctx.skipTraceStore.listRecent(ctx.memberId, limit);
      }
      return { isError: false, data: { calls, skipTrace: skipTraceRecent } };
    }
    if (name === 'forge_get_topup_link') {
      return {
        isError: false,
        data: {
          url: config.topupUrl(ctx.env),
          note: 'Open this page while signed in to add skip-trace credits. This connection cannot buy or charge anything.',
        },
      };
    }
    if (name === 'forge_property_search_count') return propertyCount(ctx, clean);
    if (name === 'forge_count_properties') return countProperties(ctx, clean);
    if (name === 'forge_search_properties') return searchProperties(ctx, clean);
    if (name === 'forge_create_crm_deal') return createCrmDeal(ctx, clean);
    if (name === 'forge_list_saved_leads') {
      const leads = await ctx.data.listSavedLeads(ctx.memberId, dataLib.clampLimit(clean.limit, 25));
      return { isError: false, data: { leads } };
    }
    if (name === 'forge_list_saved_deals') {
      const deals = await ctx.data.listSavedDeals(ctx.memberId, dataLib.clampLimit(clean.limit, 25));
      return { isError: false, data: { deals } };
    }
    if (name === 'forge_list_crm_deals') {
      const listed = await ctx.data.listCrmDeals(ctx.memberId, {
        stage: clean.stage ? String(clean.stage) : '',
        limit: dataLib.clampLimit(clean.limit, 25),
      });
      if (listed.error) return { isError: true, data: { error: listed.error, code: 'invalid' } };
      return { isError: false, data: listed };
    }
    if (name === 'forge_crm_summary') {
      return { isError: false, data: await ctx.data.crmSummary(ctx.memberId) };
    }
    if (name === 'forge_quote_owner_contact') return quoteOwner(ctx, args);
    if (name === 'stage_agent_action') return await stageAgentAction(ctx, clean);
    if (name === 'list_agent_inbox') return await listAgentInbox(ctx, clean);
    if (name === 'forge_upload_attachment') return await uploadAttachment(ctx, clean);
    if (name === 'forge_list_attachments') return await listAttachments(ctx, clean);
    if (name === 'get_buy_box') return await getBuyBox(ctx);
    if (name === 'update_buy_box') return await updateBuyBox(ctx, clean);
  } catch (err) {
    if (err && err.name === 'AttachmentError') {
      return { isError: true, data: { error: err.message, code: err.code || 'invalid' } };
    }
    if (err && (err.missingTables || inboxLib.isMissingRelation(err) || buyBoxLib.isMissingRelation(err) || attachLib.isMissingRelation(err))) {
      const message = attachLib.isMissingRelation(err) && err.message === attachLib.MISSING_TABLES_MESSAGE
        ? attachLib.MISSING_TABLES_MESSAGE
        : (buyBoxLib.isMissingRelation(err) && !(err && err.message === inboxLib.MISSING_TABLES_MESSAGE)
          ? buyBoxLib.MISSING_TABLE_MESSAGE
          : inboxLib.MISSING_TABLES_MESSAGE);
      return { isError: true, data: { error: err.missingTables && err.message ? err.message : message, code: 'unavailable' } };
    }
    console.error('mcp tool failed', name, err && err.message);
    return { isError: true, data: { error: 'That request could not be completed.', code: 'unavailable' } };
  }
  return { unknown: true };
}

module.exports = {
  INSTRUCTIONS,
  TOOL_DEFS,
  listTools,
  callTool,
  stripIdentity,
  publicTool,
};
