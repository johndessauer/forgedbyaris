// FORGE MCP settings. One place for the kill switch, who may connect,
// burst caps, and which read tools each scope unlocks.
//
// MCP_ENABLED            unset / anything but true|1|yes|on turns the
//                        remote endpoint off. Profile revoke still works.
// MCP_ELIGIBLE_TIERS     empire (default) | comps | member
//                        empire and comps both require an active plan.
//                        Unknown values stay on empire.
// MCP_RATE_PER_MINUTE    default 30. MCP_RATE_PER_HOUR default 300.
// MCP_PLAN_CACHE_MS      live Memberstack check. Clamped to 0..60000.
// MCP_PUBLIC_ORIGIN      https://forgedbyaris.com
//
// Paid tools are not in this list. PR 2 adds them behind the credit hold.

const { PLAN_IDS, isLive, hasActiveMembership, hasEmpireAccess, hasCompsAccess } = require('./plans');

const TOKEN_PREFIX = 'forge_mcp_';
const ENDPOINT_PATH = '/api/mcp';
const DEFAULT_ORIGIN = 'https://forgedbyaris.com';
const DEFAULT_MINUTE_CAP = 30;
const DEFAULT_HOUR_CAP = 300;
const DEFAULT_PLAN_CACHE_MS = 60000;
const MAX_PLAN_CACHE_MS = 60000;
const DEFAULT_MONTHLY_SPEND_CAP_CENTS = 5000;
const MAX_MONTHLY_SPEND_CAP_CENTS = 1000000;
const MAX_ACTIVE_TOKENS = 10;
const PAID_CONCURRENCY_CAP = 2;

const SCOPE_TOOLS = Object.freeze({
  account: Object.freeze([
    'forge_get_account',
    'forge_get_credit_balance',
    'forge_get_usage_history',
    'forge_get_topup_link',
  ]),
  property: Object.freeze([
    'forge_property_search_count',
    'forge_count_properties',
    'forge_search_properties',
    'forge_list_saved_leads',
  ]),
  deals: Object.freeze([
    'forge_list_saved_deals',
    'forge_list_crm_deals',
    'forge_crm_summary',
    'forge_create_crm_deal',
    'stage_agent_action',
    'list_agent_inbox',
    'forge_upload_attachment',
    'forge_list_attachments',
    'get_buy_box',
    'update_buy_box',
  ]),
  owner: Object.freeze(['forge_quote_owner_contact']),
});

const ALL_SCOPES = Object.freeze(Object.keys(SCOPE_TOOLS));

const SCOPE_INFO = Object.freeze([
  { id: 'account', label: 'Account', detail: 'Plan, credits, usage, and the top-up link' },
  { id: 'property', label: 'Property Search', detail: 'Free match counts, capped live searches, and saved leads' },
  { id: 'deals', label: 'Deals', detail: 'Saved analyses, the CRM pipeline, Deal CRM writes, Agent Inbox drafts, file attachments, and the Investor Buy Box' },
  { id: 'owner', label: 'Owner contact', detail: 'A price quote only. No lookup is run' },
]);

const PLAN_LABELS = Object.freeze({
  [PLAN_IDS.FORGE_ZERO]: 'FORGE Zero',
  [PLAN_IDS.EMPIRE]: 'Empire',
  [PLAN_IDS.FOUNDATION_EMPIRE]: 'Foundation & Empire',
  [PLAN_IDS.FOUNDATION_EMPIRE_MANUAL]: 'Foundation & Empire',
  [PLAN_IDS.FOUNDATION]: 'Foundation',
  [PLAN_IDS.FOUNDATION_180]: 'Foundation',
  [PLAN_IDS.FOUNDING_MEMBER]: 'Founding Member',
  [PLAN_IDS.FOUNDING_MEMBER_VIP]: 'Founding Member VIP',
  [PLAN_IDS.FORTIVA_1997]: 'Foundation',
  [PLAN_IDS.FORTIVA_1497]: 'Foundation',
  [PLAN_IDS.FWN_LAUNCH]: 'FORGE Launch',
  [PLAN_IDS.FWN_ACCELERATOR]: 'FORGE Accelerator',
  [PLAN_IDS.FWN_997]: 'FORGE 997',
  [PLAN_IDS.FWN_1797]: 'FORGE 1,797',
  [PLAN_IDS.WEBINAR_997]: 'FORGE Webinar 997',
  [PLAN_IDS.WEBINAR_1797]: 'FORGE Webinar 1,797',
  [PLAN_IDS.WEBINAR_2997_RICH]: 'FORGE Webinar 2,997',
  [PLAN_IDS.WEBINAR_997_FOUNDATION]: 'Foundation',
});

const CRM_STAGES = Object.freeze([
  'New Lead', 'Contacted', 'Qualified', 'Making Offer', 'Under Contract', 'Closed', 'Dead',
]);

function truthyFlag(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function mcpEnabled(env) {
  return truthyFlag(env && env.MCP_ENABLED);
}

function eligibleTier(env) {
  const raw = String((env && env.MCP_ELIGIBLE_TIERS) || 'empire').trim().toLowerCase();
  if (raw === 'member' || raw === 'active') return 'member';
  if (raw === 'comps') return 'comps';
  return 'empire';
}

function isMcpEligible(access, env) {
  if (!access || !access.active) return false;
  const tier = eligibleTier(env);
  if (tier === 'member') return true;
  if (tier === 'comps') return !!access.comps;
  return !!access.empire;
}

function tierDenialMessage(env) {
  const tier = eligibleTier(env);
  if (tier === 'member') return 'Active membership required';
  if (tier === 'comps') return 'This connection requires an active comps plan.';
  return 'This connection requires an active Empire plan.';
}

function parseCap(value, fallback) {
  if (value == null || String(value).trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function rateCaps(env) {
  const source = env || {};
  return {
    minute: parseCap(source.MCP_RATE_PER_MINUTE, DEFAULT_MINUTE_CAP),
    hour: parseCap(source.MCP_RATE_PER_HOUR, DEFAULT_HOUR_CAP),
  };
}

function planCacheTtl(env) {
  const n = Number(env && env.MCP_PLAN_CACHE_MS);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_PLAN_CACHE_MS;
  return Math.min(MAX_PLAN_CACHE_MS, Math.floor(n));
}

function publicOrigin(env) {
  const raw = String((env && env.MCP_PUBLIC_ORIGIN) || DEFAULT_ORIGIN).trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(raw)) return DEFAULT_ORIGIN;
  return raw;
}

function endpointUrl(env) {
  return publicOrigin(env) + ENDPOINT_PATH;
}

function topupUrl(env) {
  return publicOrigin(env) + '/profile#skip-trace-credits';
}

function planSummary(planConnections) {
  const active = hasActiveMembership(planConnections);
  const empire = hasEmpireAccess(planConnections);
  const comps = hasCompsAccess(planConnections);
  let tier = 'Inactive';
  if (empire) tier = 'Empire';
  else if (active) tier = 'Foundation';
  const names = [];
  (planConnections || []).forEach((pc) => {
    if (!isLive(pc)) return;
    const label = PLAN_LABELS[pc.planId];
    if (label && names.indexOf(label) === -1) names.push(label);
  });
  return {
    tier,
    planName: names.length ? names.join(' + ') : tier,
    active,
    empire,
    comps,
  };
}

function toolsForScopes(scopes) {
  const names = [];
  (scopes || []).forEach((scope) => {
    (SCOPE_TOOLS[scope] || []).forEach((name) => {
      if (names.indexOf(name) === -1) names.push(name);
    });
  });
  return names;
}

function scopeForTool(toolName) {
  const scopes = Object.keys(SCOPE_TOOLS);
  for (let i = 0; i < scopes.length; i += 1) {
    if (SCOPE_TOOLS[scopes[i]].indexOf(toolName) !== -1) return scopes[i];
  }
  return '';
}

module.exports = {
  TOKEN_PREFIX,
  ENDPOINT_PATH,
  DEFAULT_ORIGIN,
  DEFAULT_MINUTE_CAP,
  DEFAULT_HOUR_CAP,
  DEFAULT_PLAN_CACHE_MS,
  MAX_PLAN_CACHE_MS,
  DEFAULT_MONTHLY_SPEND_CAP_CENTS,
  MAX_MONTHLY_SPEND_CAP_CENTS,
  MAX_ACTIVE_TOKENS,
  PAID_CONCURRENCY_CAP,
  SCOPE_TOOLS,
  ALL_SCOPES,
  SCOPE_INFO,
  CRM_STAGES,
  mcpEnabled,
  eligibleTier,
  isMcpEligible,
  tierDenialMessage,
  rateCaps,
  planCacheTtl,
  publicOrigin,
  endpointUrl,
  topupUrl,
  planSummary,
  toolsForScopes,
  scopeForTool,
};
