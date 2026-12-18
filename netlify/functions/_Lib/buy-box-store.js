// Persistence for the member Investor Buy Box.
//
// createMemoryStore is the test double. createSupabaseStore talks to
// member_buy_box with the service-role key. Every read and write is
// filtered by member_id. A missing table is surfaced as
// error.missingTables so callers can answer 503.

const lib = require('./buy-box');

const COLUMNS = [
  'member_id', 'bot_name', 'primary_market', 'focus_zip_codes', 'max_drive_time',
  'strategies', 'monthly_profit_goal', 'buy_box_summary', 'max_offer_rule',
  'min_assignment_fee', 'min_dscr', 'deal_score_floor', 'completed_steps',
  'created_at', 'updated_at',
].join(', ');

function missingError() {
  const err = new Error(lib.MISSING_TABLE_MESSAGE);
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

function rowFromSaved(memberId, saved, stamp, createdAt) {
  return {
    member_id: memberId,
    bot_name: saved.botName,
    primary_market: saved.primaryMarket,
    focus_zip_codes: saved.focusZipCodes,
    max_drive_time: saved.maxDriveTime,
    strategies: saved.strategies,
    monthly_profit_goal: saved.monthlyProfitGoal,
    buy_box_summary: saved.buyBoxSummary,
    max_offer_rule: saved.maxOfferRule,
    min_assignment_fee: saved.minAssignmentFee,
    min_dscr: saved.minDscr,
    deal_score_floor: saved.dealScoreFloor,
    completed_steps: saved.completedSteps,
    created_at: createdAt,
    updated_at: stamp,
  };
}

function createMemoryStore(options) {
  const opts = options || {};
  const rows = new Map();

  return {
    missing: !!opts.missing,
    async getBuyBox(memberId) {
      if (opts.missing) throw missingError();
      const row = rows.get(memberId);
      return row ? lib.presentBuyBox(row, memberId) : lib.emptyBuyBox(memberId);
    },
    async upsertBuyBox(input) {
      if (opts.missing) throw missingError();
      const memberId = input.memberId;
      const current = rows.get(memberId) || null;
      const saved = lib.applyPatch(current, input);
      const stamp = nowIso(input.updatedAt);
      const createdAt = current && current.created_at ? current.created_at : stamp;
      const row = rowFromSaved(memberId, saved, stamp, createdAt);
      rows.set(memberId, row);
      return lib.presentBuyBox(row, memberId);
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
    async getBuyBox(memberId) {
      const { data, error } = await supabase
        .from('member_buy_box')
        .select(COLUMNS)
        .eq('member_id', memberId)
        .maybeSingle();
      if (error) throw wrapStoreError(error);
      return data ? lib.presentBuyBox(data, memberId) : lib.emptyBuyBox(memberId);
    },
    async upsertBuyBox(input) {
      const current = await this.getBuyBox(input.memberId);
      const saved = lib.applyPatch(current && current.updated_at ? current : null, input);
      const stamp = nowIso(input.updatedAt);
      const payload = {
        member_id: input.memberId,
        bot_name: saved.botName,
        primary_market: saved.primaryMarket,
        focus_zip_codes: saved.focusZipCodes,
        max_drive_time: saved.maxDriveTime,
        strategies: saved.strategies,
        monthly_profit_goal: saved.monthlyProfitGoal,
        buy_box_summary: saved.buyBoxSummary,
        max_offer_rule: saved.maxOfferRule,
        min_assignment_fee: saved.minAssignmentFee,
        min_dscr: saved.minDscr,
        deal_score_floor: saved.dealScoreFloor,
        completed_steps: saved.completedSteps,
        updated_at: stamp,
      };
      if (!current || !current.updated_at) payload.created_at = stamp;
      const data = await run(supabase
        .from('member_buy_box')
        .upsert(payload, { onConflict: 'member_id' })
        .select(COLUMNS)
        .single());
      return lib.presentBuyBox(data, input.memberId);
    },
  };
}

module.exports = {
  createMemoryStore,
  createSupabaseStore,
  missingError,
};
