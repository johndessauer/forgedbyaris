// Read models for the PR 1 tools. Identity is the memberId argument the
// caller already took from the token. These functions do not accept a
// member id from tool arguments.

const { CRM_STAGES } = require('./mcp-config');
const spend = require('./property-search-spend');
const { sanitizeDealNumbers, presentDealNumbers, isMissingDealNumbersColumn } = require('./deal-numbers');

const LEAD_COLUMNS = 'id, lead_id, address, play_id, owner, equity, lat, lng, crm_deal_id, details, created_at';
const DEAL_COLUMNS = 'id, display_name, nickname, address, street, city, state, zip, tab, verdict, verdict_text, created_at';
const CRM_COLUMNS = 'id, property_address, deal_type, stage, closing_date, deal_numbers, created_at, updated_at';
const CRM_COLUMNS_LEGACY = 'id, property_address, deal_type, stage, closing_date, created_at, updated_at';
const VALID_DEAL_TYPES = Object.freeze(['wholesale', 'fix_flip', 'lt_rental', 'str_mtr', 'units_2_4', 'commercial_5plus']);
const INACTIVE_STAGES = Object.freeze(['Closed', 'Dead']);
const DEAL_TYPE_ALIASES = Object.freeze({
  wholesale: 'wholesale',
  flip: 'fix_flip',
  fix_flip: 'fix_flip',
  fix_and_flip: 'fix_flip',
  rental: 'lt_rental',
  lt_rental: 'lt_rental',
  buy_hold: 'lt_rental',
  buy_and_hold: 'lt_rental',
  brrrr: 'lt_rental',
  hold: 'lt_rental',
  str: 'str_mtr',
  mtr: 'str_mtr',
  str_mtr: 'str_mtr',
  units_2_4: 'units_2_4',
  multifamily: 'units_2_4',
  commercial: 'commercial_5plus',
  commercial_5plus: 'commercial_5plus',
});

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

function normalizeAddress(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[.,#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function composePropertyAddress(input) {
  const source = input || {};
  const street = String(source.address || source.property_address || '').trim();
  const city = String(source.city || '').trim();
  const state = String(source.state || '').trim();
  const zip = String(source.zip || '').trim();
  if (!street) return '';
  const alreadyFull = city && street.toLowerCase().indexOf(city.toLowerCase()) !== -1;
  if (alreadyFull) return street;
  const region = [state, zip].filter(Boolean).join(' ');
  return [street, city, region].filter(Boolean).join(', ');
}

function resolveDealType(value) {
  if (value == null || String(value).trim() === '') return { value: 'wholesale' };
  const key = String(value).trim().toLowerCase().replace(/[\s-]+/g, '_');
  const mapped = DEAL_TYPE_ALIASES[key];
  if (!mapped || VALID_DEAL_TYPES.indexOf(mapped) === -1) {
    return { error: 'strategy must be one of: ' + VALID_DEAL_TYPES.join(', ') };
  }
  return { value: mapped };
}

function resolveStage(value) {
  if (value == null || String(value).trim() === '') return { value: 'New Lead' };
  const stage = String(value).trim();
  if (CRM_STAGES.indexOf(stage) === -1) {
    return { error: 'Invalid stage. Must be one of: ' + CRM_STAGES.join(', ') };
  }
  return { value: stage };
}

function clipText(value, max) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.length > max ? text.slice(0, max) : text;
}

function dealNumbersFromInput(args) {
  const source = args || {};
  const bag = {};
  if (source.deal_numbers != null) bag.deal_numbers = source.deal_numbers;
  if (source.asking_price != null) bag.asking_price = source.asking_price;
  if (source.arv != null) bag.arv = source.arv;
  if (source.rehab_estimate != null) bag.rehab_estimate = source.rehab_estimate;
  return sanitizeDealNumbers(bag);
}

function presentCreatedDeal(row) {
  return Object.assign({}, presentCrmDeal(row), {
    propertyAddress: row.property_address || null,
  });
}

function isActiveDeal(row) {
  return row && INACTIVE_STAGES.indexOf(row.stage) === -1;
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
    async getCrmDeal(memberId, dealId) {
      const row = crmDeals.find((item) => item.id === dealId && item.memberstack_id === memberId);
      return row ? presentCrmDeal(row) : null;
    },
    async findActiveCrmDealByAddress(memberId, address) {
      const wanted = normalizeAddress(address);
      if (!wanted) return null;
      const row = crmDeals.find((item) => (
        item.memberstack_id === memberId
        && isActiveDeal(item)
        && normalizeAddress(item.property_address) === wanted
      ));
      return row ? presentCreatedDeal(row) : null;
    },
    async createCrmDeal(memberId, input) {
      const now = new Date().toISOString();
      const row = {
        id: input.id || ('crm-' + (crmDeals.length + 1)),
        memberstack_id: memberId,
        property_address: input.propertyAddress,
        deal_type: input.dealType,
        stage: input.stage,
        closing_date: null,
        deal_numbers: input.dealNumbers || {},
        created_at: now,
        updated_at: now,
      };
      crmDeals.push(row);
      if (input.sellerName) {
        data.contacts = data.contacts || [];
        data.dealContacts = data.dealContacts || [];
        const contact = {
          id: 'contact-' + (data.contacts.length + 1),
          memberstack_id: memberId,
          name: input.sellerName,
          type: 'seller',
          phone: input.sellerPhone || null,
          email: input.sellerEmail || null,
        };
        data.contacts.push(contact);
        data.dealContacts.push({ deal_id: row.id, contact_id: contact.id, role: 'seller' });
      }
      if (input.notes) {
        data.notes = data.notes || [];
        data.notes.push({
          memberstack_id: memberId,
          deal_id: row.id,
          body: input.notes,
          created_by: 'student',
        });
      }
      return presentCreatedDeal(row);
    },
    _debugCrm() {
      return {
        deals: crmDeals.map((row) => Object.assign({}, row)),
        contacts: (data.contacts || []).map((row) => Object.assign({}, row)),
        notes: (data.notes || []).map((row) => Object.assign({}, row)),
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
    async getCrmDeal(memberId, dealId) {
      async function readCrm(columns) {
        return supabase
          .from('deals')
          .select(columns)
          .eq('id', dealId)
          .eq('memberstack_id', memberId)
          .maybeSingle();
      }
      let found = await readCrm(CRM_COLUMNS);
      if (found.error && isMissingDealNumbersColumn(found.error)) {
        found = await readCrm(CRM_COLUMNS_LEGACY);
      }
      if (found.error) throw found.error;
      return found.data ? presentCrmDeal(found.data) : null;
    },
    async findActiveCrmDealByAddress(memberId, address) {
      const wanted = normalizeAddress(address);
      if (!wanted) return null;
      async function readCrm(columns) {
        return supabase
          .from('deals')
          .select(columns)
          .eq('memberstack_id', memberId);
      }
      let listed = await readCrm(CRM_COLUMNS);
      if (listed.error && isMissingDealNumbersColumn(listed.error)) {
        listed = await readCrm(CRM_COLUMNS_LEGACY);
      }
      if (listed.error) throw listed.error;
      const row = (listed.data || []).find((item) => (
        isActiveDeal(item) && normalizeAddress(item.property_address) === wanted
      ));
      return row ? presentCreatedDeal(row) : null;
    },
    async createCrmDeal(memberId, input) {
      const insertRow = {
        memberstack_id: memberId,
        property_address: input.propertyAddress || null,
        deal_type: input.dealType,
        stage: input.stage || 'New Lead',
        closing_date: null,
        deal_numbers: input.dealNumbers || {},
      };
      let created = await supabase.from('deals').insert(insertRow).select().single();
      if (created.error && isMissingDealNumbersColumn(created.error)) {
        delete insertRow.deal_numbers;
        created = await supabase.from('deals').insert(insertRow).select().single();
      }
      if (created.error) throw created.error;
      const deal = created.data;

      if (input.sellerName) {
        const contactInsert = await supabase
          .from('contacts')
          .insert({
            memberstack_id: memberId,
            name: input.sellerName,
            type: 'seller',
            phone: input.sellerPhone || null,
            email: input.sellerEmail || null,
          })
          .select()
          .single();
        if (contactInsert.error) throw contactInsert.error;
        const linked = await supabase
          .from('deal_contacts')
          .insert({ deal_id: deal.id, contact_id: contactInsert.data.id, role: 'seller' });
        if (linked.error) throw linked.error;
      }

      if (input.notes) {
        const noteInsert = await supabase
          .from('notes')
          .insert({
            memberstack_id: memberId,
            deal_id: deal.id,
            body: input.notes,
            created_by: 'student',
          });
        if (noteInsert.error) throw noteInsert.error;
      }

      return presentCreatedDeal(deal);
    },
  };
}

module.exports = {
  clampLimit,
  presentLead,
  presentSavedDeal,
  presentCrmDeal,
  presentCreatedDeal,
  createMemoryData,
  createSupabaseData,
  creditsFromRow,
  normalizeAddress,
  composePropertyAddress,
  resolveDealType,
  resolveStage,
  dealNumbersFromInput,
  clipText,
  VALID_DEAL_TYPES,
};
