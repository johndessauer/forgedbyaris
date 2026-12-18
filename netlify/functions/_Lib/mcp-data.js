// Read models for the PR 1 tools. Identity is the memberId argument the
// caller already took from the token. These functions do not accept a
// member id from tool arguments.

const { CRM_STAGES } = require('./mcp-config');
const spend = require('./property-search-spend');
const { presentDealNumbers, isMissingDealNumbersColumn } = require('./deal-numbers');

const LEAD_COLUMNS = 'id, lead_id, address, play_id, owner, equity, lat, lng, crm_deal_id, details, created_at';
const DEAL_COLUMNS = 'id, display_name, nickname, address, street, city, state, zip, tab, verdict, verdict_text, created_at';
const CRM_COLUMNS = 'id, property_address, deal_type, stage, closing_date, deal_numbers, created_at, updated_at';
const CRM_COLUMNS_LEGACY = 'id, property_address, deal_type, stage, closing_date, created_at, updated_at';

function clampLimit(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(50, Math.floor(n)));
}

function presentLead(row) {
  const details = row.details && typeof row.details === 'object' ? row.details : {};
  return {
    id: row.id,
    leadId: row.lead_id,
    address: row.address || null,
    leadTypes: String(row.play_id || '').split(',').map((part) => part.trim()).filter(Boolean),
    owner: row.owner || null,
    equityThousands: row.equity == null ? null : row.equity,
    lat: row.lat == null ? null : row.lat,
    lng: row.lng == null ? null : row.lng,
    crmDealId: row.crm_deal_id || null,
    beds: details.beds == null ? null : details.beds,
    baths: details.baths == null ? null : details.baths,
    sqft: details.sqft == null ? null : details.sqft,
    propertyType: details.propertyType || null,
    createdAt: row.created_at,
  };
}

function presentSavedDeal(row) {
  return {
    id: row.id,
    name: row.display_name,
    nickname: row.nickname || null,
    address: row.address || null,
    street: row.street || null,
    city: row.city || null,
    state: row.state || null,
    zip: row.zip || null,
    tab: row.tab,
    verdict: row.verdict || null,
    verdictText: row.verdict_text || null,
    createdAt: row.created_at,
  };
}

function presentCrmDeal(row) {
  return {
    id: row.id,
    address: row.property_address || null,
    dealType: row.deal_type,
    stage: row.stage,
    closingDate: row.closing_date || null,
    dealNumbers: presentDealNumbers(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function summarizeStages(rows) {
  const counts = {};
  CRM_STAGES.forEach((stage) => { counts[stage] = 0; });
  (rows || []).forEach((row) => {
    if (counts[row.stage] !== undefined) counts[row.stage] += 1;
  });
  return { summary: counts, total: (rows || []).length };
}

function createMemoryData(seed) {
  const data = seed || {};
  const leads = data.leads || [];
  const savedDeals = data.savedDeals || [];
  const crmDeals = data.crmDeals || [];
  const credits = data.credits || {};
  return {
    async getCredits(memberId) {
      const row = credits[memberId] || {};
      return {
        balanceCents: row.balanceCents || 0,
        heldCents: row.heldCents || 0,
        includedUnits: row.includedUnits || 0,
        includedMonth: row.includedMonth || null,
      };
    },
    async listSavedLeads(memberId, limit) {
      return leads.filter((row) => row.memberstack_id === memberId).slice(0, limit).map(presentLead);
    },
    async listSavedDeals(memberId, limit) {
      return savedDeals.filter((row) => row.memberstack_id === memberId).slice(0, limit).map(presentSavedDeal);
    },
    async listCrmDeals(memberId, opts) {
      const stage = opts && opts.stage;
      if (stage && CRM_STAGES.indexOf(stage) === -1) {
        return { error: 'Invalid stage. Must be one of: ' + CRM_STAGES.join(', ') };
      }
      let rows = crmDeals.filter((row) => row.memberstack_id === memberId);
      if (stage) rows = rows.filter((row) => row.stage === stage);
      rows.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
      return { deals: rows.slice(0, opts.limit).map(presentCrmDeal) };
    },
    async crmSummary(memberId) {
      const rows = crmDeals.filter((row) => row.memberstack_id === memberId);
      return summarizeStages(rows);
    },
    async propertyLimits(memberId) {
      const row = (data.propertyLimits && data.propertyLimits[memberId]) || {};
      return {
        dailyLimit: row.dailyLimit == null ? 100 : row.dailyLimit,
        dailyUsed: row.dailyUsed || 0,
        dailyRemaining: row.dailyRemaining == null ? 100 : row.dailyRemaining,
      };
    },
  };
}

async function readWallet(supabase, memberId) {
  const full = await supabase
    .from('skip_trace_wallets')
    .select('balance_cents, held_cents, included_units, included_month')
    .eq('memberstack_id', memberId)
    .maybeSingle();
  if (full.error && /included_units|included_month|column/i.test(String(full.error.message || full.error.details || ''))) {
    const basic = await supabase
      .from('skip_trace_wallets')
      .select('balance_cents, held_cents')
      .eq('memberstack_id', memberId)
      .maybeSingle();
    if (basic.error) throw basic.error;
    return basic.data || null;
  }
  if (full.error) throw full.error;
  return full.data || null;
}

function creditsFromRow(row) {
  return {
    balanceCents: row && row.balance_cents ? row.balance_cents : 0,
    heldCents: row && row.held_cents ? row.held_cents : 0,
    includedUnits: row && row.included_units ? row.included_units : 0,
    includedMonth: row && row.included_month ? row.included_month : null,
  };
}

function createSupabaseData(supabase, env) {
  return {
    async getCredits(memberId) {
      const row = await readWallet(supabase, memberId);
      return creditsFromRow(row);
    },
    async listSavedLeads(memberId, limit) {
      const { data, error } = await supabase
        .from('property_search_saves')
        .select(LEAD_COLUMNS)
        .eq('memberstack_id', memberId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data || []).map(presentLead);
    },
    async listSavedDeals(memberId, limit) {
      const { data, error } = await supabase
        .from('saved_deal_analyses')
        .select(DEAL_COLUMNS)
        .eq('memberstack_id', memberId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data || []).map(presentSavedDeal);
    },
    async listCrmDeals(memberId, opts) {
      const stage = opts && opts.stage;
      if (stage && CRM_STAGES.indexOf(stage) === -1) {
        return { error: 'Invalid stage. Must be one of: ' + CRM_STAGES.join(', ') };
      }
      async function readCrm(columns) {
        let query = supabase
          .from('deals')
          .select(columns)
          .eq('memberstack_id', memberId)
          .order('updated_at', { ascending: false })
          .limit(opts.limit);
        if (stage) query = query.eq('stage', stage);
        return query;
      }
      let listed = await readCrm(CRM_COLUMNS);
      if (listed.error && isMissingDealNumbersColumn(listed.error)) {
        listed = await readCrm(CRM_COLUMNS_LEGACY);
      }
      if (listed.error) throw listed.error;
      return { deals: (listed.data || []).map(presentCrmDeal) };
    },
    async crmSummary(memberId) {
      const { data, error } = await supabase
        .from('deals')
        .select('stage')
        .eq('memberstack_id', memberId);
      if (error) throw error;
      return summarizeStages(data || []);
    },
    async propertyLimits(memberId, now) {
      const caps = spend.capsFromEnv(env || process.env);
      let store = spend.openStore();
      try {
        const status = await spend.inspect(store, memberId, now || new Date(), caps);
        return {
          dailyLimit: caps.daily,
          dailyUsed: status.dailyUsed,
          dailyRemaining: Math.max(0, caps.daily - status.dailyUsed),
        };
      } catch (err) {
        if (!spend.isStoreUnavailable(err)) throw err;
        store = spend.memoryStore();
        const status = await spend.inspect(store, memberId, now || new Date(), caps);
        return {
          dailyLimit: caps.daily,
          dailyUsed: status.dailyUsed,
          dailyRemaining: Math.max(0, caps.daily - status.dailyUsed),
        };
      }
    },
  };
}

module.exports = {
  clampLimit,
  presentLead,
  presentSavedDeal,
  presentCrmDeal,
  createMemoryData,
  createSupabaseData,
  creditsFromRow,
};
