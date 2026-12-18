// Investor Buy Box / Guided Setup helpers.
//
// One row per member. The member id always comes from the verified
// Memberstack session or MCP token. Caller-supplied identity fields
// are discarded. String fields are trimmed and length-bounded.

const STEP_KEYS = Object.freeze(['bot', 'market', 'strategy', 'buy_box']);

const LIMITS = Object.freeze({
  botName: 80,
  primaryMarket: 120,
  focusZipCodes: 200,
  maxDriveTime: 80,
  strategies: 200,
  monthlyProfitGoal: 80,
  buyBoxSummary: 2000,
  maxOfferRule: 300,
  minAssignmentFee: 80,
  minDscr: 40,
  dealScoreFloorMin: 0,
  dealScoreFloorMax: 100,
});

const IDENTITY_KEYS = Object.freeze([
  'memberId', 'member_id', 'memberstack_id', 'memberstackId',
  'email', 'token', 'authorization', 'confirm', 'token_id', 'tokenId',
]);

const FIELD_MAP = Object.freeze({
  bot_name: 'botName',
  botName: 'botName',
  primary_market: 'primaryMarket',
  primaryMarket: 'primaryMarket',
  focus_zip_codes: 'focusZipCodes',
  focusZipCodes: 'focusZipCodes',
  max_drive_time: 'maxDriveTime',
  maxDriveTime: 'maxDriveTime',
  strategies: 'strategies',
  monthly_profit_goal: 'monthlyProfitGoal',
  monthlyProfitGoal: 'monthlyProfitGoal',
  buy_box_summary: 'buyBoxSummary',
  buyBoxSummary: 'buyBoxSummary',
  max_offer_rule: 'maxOfferRule',
  maxOfferRule: 'maxOfferRule',
  min_assignment_fee: 'minAssignmentFee',
  minAssignmentFee: 'minAssignmentFee',
  min_dscr: 'minDscr',
  minDscr: 'minDscr',
});

const TEXT_LIMITS = Object.freeze({
  botName: LIMITS.botName,
  primaryMarket: LIMITS.primaryMarket,
  focusZipCodes: LIMITS.focusZipCodes,
  maxDriveTime: LIMITS.maxDriveTime,
  strategies: LIMITS.strategies,
  monthlyProfitGoal: LIMITS.monthlyProfitGoal,
  buyBoxSummary: LIMITS.buyBoxSummary,
  maxOfferRule: LIMITS.maxOfferRule,
  minAssignmentFee: LIMITS.minAssignmentFee,
  minDscr: LIMITS.minDscr,
});

const MISSING_TABLE_MESSAGE = 'Guided Setup is not ready yet. Run sql/migrations/add-investor-buy-box.sql, then try again.';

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

function cleanScoreFloor(value) {
  if (value == null || value === '') return { value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || Math.floor(n) !== n) {
    return { error: 'deal_score_floor must be a whole number from 0 to 100.' };
  }
  if (n < LIMITS.dealScoreFloorMin || n > LIMITS.dealScoreFloorMax) {
    return { error: 'deal_score_floor must be a whole number from 0 to 100.' };
  }
  return { value: n };
}

function emptySteps() {
  return { bot: false, market: false, strategy: false, buy_box: false };
}

function normalizeSteps(value) {
  const steps = emptySteps();
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  STEP_KEYS.forEach((key) => {
    steps[key] = source[key] === true || source[key] === 'true' || source[key] === 1;
  });
  return steps;
}

function completedCount(steps) {
  const clean = normalizeSteps(steps);
  return STEP_KEYS.reduce((sum, key) => sum + (clean[key] ? 1 : 0), 0);
}

function cleanCompletedSteps(value) {
  if (value == null || value === '') return { value: null };
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'completed_steps must be an object.' };
  }
  const next = {};
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (STEP_KEYS.indexOf(key) === -1) return { error: 'completed_steps keys must be bot, market, strategy, or buy_box.' };
    const flag = value[key];
    if (flag !== true && flag !== false && flag !== 'true' && flag !== 'false' && flag !== 1 && flag !== 0) {
      return { error: 'completed_steps values must be true or false.' };
    }
    next[key] = flag === true || flag === 'true' || flag === 1;
  }
  return { value: next };
}

function cleanMarkStep(value) {
  if (value == null || value === '') return { value: null };
  const raw = String(value).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (STEP_KEYS.indexOf(raw) === -1) return { error: 'mark_step must be bot, market, strategy, or buy_box.' };
  return { value: raw };
}

function cleanUpsertInput(args) {
  const body = stripIdentity(args);
  const patch = {};
  const textKeys = Object.keys(TEXT_LIMITS);
  for (let i = 0; i < textKeys.length; i += 1) {
    const camel = textKeys[i];
    const snake = camel.replace(/[A-Z]/g, (ch) => '_' + ch.toLowerCase());
    const hasSnake = Object.prototype.hasOwnProperty.call(body, snake);
    const hasCamel = Object.prototype.hasOwnProperty.call(body, camel);
    if (!hasSnake && !hasCamel) continue;
    const raw = hasSnake ? body[snake] : body[camel];
    const cleaned = optionalText(raw, TEXT_LIMITS[camel], snake);
    if (cleaned.error) return cleaned;
    patch[camel] = cleaned.value;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'deal_score_floor') || Object.prototype.hasOwnProperty.call(body, 'dealScoreFloor')) {
    const floor = cleanScoreFloor(body.deal_score_floor != null ? body.deal_score_floor : body.dealScoreFloor);
    if (floor.error) return floor;
    patch.dealScoreFloor = floor.value;
  }
  const steps = cleanCompletedSteps(body.completed_steps || body.completedSteps);
  if (steps.error) return steps;
  const mark = cleanMarkStep(body.mark_step || body.markStep || body.step);
  if (mark.error) return mark;
  let markDone = null;
  if (Object.prototype.hasOwnProperty.call(body, 'mark_done') || Object.prototype.hasOwnProperty.call(body, 'markDone')) {
    const flag = body.mark_done != null ? body.mark_done : body.markDone;
    markDone = !(flag === false || flag === 'false' || flag === 0 || flag === '0');
  } else if (mark.value) {
    markDone = true;
  }
  return {
    value: {
      patch,
      completedSteps: steps.value,
      markStep: mark.value,
      markDone,
    },
  };
}

function mergeSteps(existing, input) {
  const next = normalizeSteps(existing);
  if (input && input.completedSteps) {
    Object.keys(input.completedSteps).forEach((key) => {
      next[key] = input.completedSteps[key] === true;
    });
  }
  if (input && input.markStep) {
    next[input.markStep] = input.markDone !== false;
  }
  return next;
}

function emptyBuyBox(memberId) {
  return {
    member_id: memberId || null,
    bot_name: null,
    primary_market: null,
    focus_zip_codes: null,
    max_drive_time: null,
    strategies: null,
    monthly_profit_goal: null,
    buy_box_summary: null,
    max_offer_rule: null,
    min_assignment_fee: null,
    min_dscr: null,
    deal_score_floor: null,
    completed_steps: emptySteps(),
    completed_count: 0,
    created_at: null,
    updated_at: null,
  };
}

function presentBuyBox(row, memberId) {
  if (!row) return emptyBuyBox(memberId);
  const steps = normalizeSteps(row.completed_steps || row.completedSteps);
  return {
    member_id: row.member_id || row.memberId || memberId || null,
    bot_name: row.bot_name || row.botName || null,
    primary_market: row.primary_market || row.primaryMarket || null,
    focus_zip_codes: row.focus_zip_codes || row.focusZipCodes || null,
    max_drive_time: row.max_drive_time || row.maxDriveTime || null,
    strategies: row.strategies || null,
    monthly_profit_goal: row.monthly_profit_goal || row.monthlyProfitGoal || null,
    buy_box_summary: row.buy_box_summary || row.buyBoxSummary || null,
    max_offer_rule: row.max_offer_rule || row.maxOfferRule || null,
    min_assignment_fee: row.min_assignment_fee || row.minAssignmentFee || null,
    min_dscr: row.min_dscr || row.minDscr || null,
    deal_score_floor: row.deal_score_floor == null && row.dealScoreFloor == null
      ? null
      : Number(row.deal_score_floor != null ? row.deal_score_floor : row.dealScoreFloor),
    completed_steps: steps,
    completed_count: completedCount(steps),
    created_at: row.created_at || row.createdAt || null,
    updated_at: row.updated_at || row.updatedAt || null,
  };
}

function applyPatch(current, input) {
  const base = presentBuyBox(current, current && (current.member_id || current.memberId));
  const patch = (input && input.patch) || {};
  const next = {
    botName: Object.prototype.hasOwnProperty.call(patch, 'botName') ? patch.botName : base.bot_name,
    primaryMarket: Object.prototype.hasOwnProperty.call(patch, 'primaryMarket') ? patch.primaryMarket : base.primary_market,
    focusZipCodes: Object.prototype.hasOwnProperty.call(patch, 'focusZipCodes') ? patch.focusZipCodes : base.focus_zip_codes,
    maxDriveTime: Object.prototype.hasOwnProperty.call(patch, 'maxDriveTime') ? patch.maxDriveTime : base.max_drive_time,
    strategies: Object.prototype.hasOwnProperty.call(patch, 'strategies') ? patch.strategies : base.strategies,
    monthlyProfitGoal: Object.prototype.hasOwnProperty.call(patch, 'monthlyProfitGoal') ? patch.monthlyProfitGoal : base.monthly_profit_goal,
    buyBoxSummary: Object.prototype.hasOwnProperty.call(patch, 'buyBoxSummary') ? patch.buyBoxSummary : base.buy_box_summary,
    maxOfferRule: Object.prototype.hasOwnProperty.call(patch, 'maxOfferRule') ? patch.maxOfferRule : base.max_offer_rule,
    minAssignmentFee: Object.prototype.hasOwnProperty.call(patch, 'minAssignmentFee') ? patch.minAssignmentFee : base.min_assignment_fee,
    minDscr: Object.prototype.hasOwnProperty.call(patch, 'minDscr') ? patch.minDscr : base.min_dscr,
    dealScoreFloor: Object.prototype.hasOwnProperty.call(patch, 'dealScoreFloor') ? patch.dealScoreFloor : base.deal_score_floor,
    completedSteps: mergeSteps(base.completed_steps, input),
  };
  return next;
}

function activityTitle(row) {
  const presented = presentBuyBox(row);
  const bits = [];
  if (presented.primary_market) bits.push(presented.primary_market);
  if (presented.strategies) bits.push(presented.strategies);
  const suffix = bits.length ? ' · ' + bits.join(' · ') : '';
  return clip('Updated your Buy Box' + suffix, 240);
}

function formatBuyBoxForAris(row) {
  const box = presentBuyBox(row);
  if (!box.updated_at && !box.bot_name && !box.primary_market && !box.strategies && !box.buy_box_summary) {
    return '';
  }
  const lines = [];
  if (box.bot_name) lines.push('- Bot name: ' + box.bot_name);
  if (box.primary_market) lines.push('- Primary market: ' + box.primary_market);
  if (box.focus_zip_codes) lines.push('- Focus ZIP codes: ' + box.focus_zip_codes);
  if (box.max_drive_time) lines.push('- Max drive time: ' + box.max_drive_time);
  if (box.strategies) lines.push('- Strategies: ' + box.strategies);
  if (box.monthly_profit_goal) lines.push('- Monthly profit goal: ' + box.monthly_profit_goal);
  if (box.buy_box_summary) lines.push('- Buy Box: ' + box.buy_box_summary);
  if (box.max_offer_rule) lines.push('- Max offer rule: ' + box.max_offer_rule);
  if (box.min_assignment_fee) lines.push('- Min assignment fee: ' + box.min_assignment_fee);
  if (box.min_dscr) lines.push('- Min DSCR: ' + box.min_dscr);
  if (box.deal_score_floor != null) lines.push('- Deal score floor: ' + box.deal_score_floor);
  lines.push('- Guided Setup: ' + box.completed_count + ' of 4 steps done');
  if (!lines.length) return '';
  return '\n\nINVESTOR BUY BOX — saved on this member\'s Guided Setup. Score deals and draft LOIs against these exact criteria. Do not invent a different market, strategy, or offer rule.\n' + lines.join('\n');
}

function isMissingRelation(error) {
  if (!error) return false;
  const code = String(error.code || error.status || '');
  const message = String(error.message || error.details || error.hint || '');
  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST204') return true;
  return /does not exist|Could not find the table|schema cache/i.test(message);
}

module.exports = {
  STEP_KEYS,
  LIMITS,
  IDENTITY_KEYS,
  FIELD_MAP,
  MISSING_TABLE_MESSAGE,
  stripIdentity,
  clip,
  emptySteps,
  normalizeSteps,
  completedCount,
  cleanUpsertInput,
  mergeSteps,
  emptyBuyBox,
  presentBuyBox,
  applyPatch,
  activityTitle,
  formatBuyBoxForAris,
  isMissingRelation,
};
