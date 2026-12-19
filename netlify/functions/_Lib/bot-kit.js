// Versioned FORGE Bot Kit.
//
// BOT_KIT_VERSION is the only kit version. The installer script, its
// SHA-256, and the copy-paste setup message are all derived from it.
// Nothing here embeds a member key. The script and the message say
// $FORGE_AGENT_KEY, which the bot fills from a secure secret box.

const crypto = require('crypto');
const { publicOrigin, ENDPOINT_PATH } = require('./mcp-config');

const BOT_KIT_VERSION = '1.4.0';
const INSTALLER_PATH = '/api/bot-kit/installer';
const CHECKIN_PATH = '/api/bot-kit/checkin';
const INSTALLED_MESSAGE = 'FORGE Bot Kit v1.4.0 is installed and verified — say **Start Here** whenever you\'re ready to name me and lock in your buy box.';

function originOf(env) {
  return publicOrigin(env);
}

function installerUrl(env) {
  return originOf(env) + INSTALLER_PATH;
}

function checkinUrl(env) {
  return originOf(env) + CHECKIN_PATH;
}

function mcpUrl(env) {
  return originOf(env) + ENDPOINT_PATH;
}

function cleanKitVersion(value) {
  const version = String(value == null ? '' : value).trim();
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version) || version.length > 32) {
    return { error: 'kit_version must be a semantic version like 1.0.0.' };
  }
  return { version };
}

function getInstallerScript(env) {
  const version = BOT_KIT_VERSION;
  const checkin = checkinUrl(env);
  const mcp = mcpUrl(env);
  const lines = [
    '#!/bin/sh',
    '# FORGE Bot Kit installer ' + version,
    '# Deterministic file. Verify with sha256sum before you run it.',
    'set -eu',
    'if [ -z "${FORGE_AGENT_KEY:-}" ]; then',
    '  echo "FORGE_AGENT_KEY is missing. Request it in a secure secret box, export it, and run this installer again." >&2',
    '  exit 1',
    'fi',
    'curl -fsS -X POST "' + checkin + '" -H "Authorization: Bearer $FORGE_AGENT_KEY" -H "Content-Type: application/json" -H "Accept: application/json" --data \'{"kit_version":"' + version + '"}\'',
    'echo',
    "cat <<'FORGE_KIT_INSTRUCTIONS'",
    'FORGE Bot Kit ' + version,
    '',
    'Connect the FORGE MCP server',
    '- Server: ' + mcp,
    '- Authorization: Bearer $FORGE_AGENT_KEY',
    '- Transport: Streamable HTTP JSON-RPC (initialize, tools/list, tools/call).',
    '',
    'Install FORGE Bot Kit ' + version + ' in this order:',
    '1. Verify the live FORGE connection. Call get_buy_box and list_agent_inbox. Then check in:',
    '   POST ' + checkin,
    '   Authorization: Bearer $FORGE_AGENT_KEY',
    '   {"kit_version":"' + version + '"}',
    '2. Install these private FORGE skills with UpdateSkill. Keep each skill concise and wired to the real MCP tools named in it.',
    '',
    'UpdateSkill forge-start-here',
    'When the member says "Start Here":',
    '- Ask what they want to name their bot, then save that name with UpdateProfile and update_buy_box (bot_name, mark_step bot).',
    '- Walk them conversationally through Market: primary market, focus ZIP codes, and max drive time. Save with update_buy_box and mark_step market.',
    '- Walk them through Strategy: strategies and monthly profit goal. Save with update_buy_box and mark_step strategy.',
    '- Walk them through Buy Box: summary, max offer rule, min assignment fee, min DSCR, and deal score floor. Save with update_buy_box and mark_step buy_box.',
    '- Run a quick pipeline and deal readiness check with forge_crm_summary, forge_list_crm_deals, and get_buy_box. Tell them what is ready and what is still missing.',
    '',
    'UpdateSkill forge-deal-underwriter',
    '- Call get_buy_box before scoring a deal. Use the member\'s market, strategy, max offer rule, min assignment fee, min DSCR, and deal score floor.',
    '- Read the CRM with forge_list_crm_deals and forge_crm_summary. Read saved analyses with forge_list_saved_deals.',
    '- If ARV, purchase price, or repairs are missing, say which inputs are still needed. Do not invent numbers.',
    '- Use forge_count_properties (free, $0) to check lead counts for any FORGE filter combination, including pre-foreclosures, tax delinquent, vacant, absentee, probate, and high equity, before pulling records.',
    '- Use forge_search_properties to pull matching off-market properties from FORGE. Respect the daily and monthly caps and request only what the member needs.',
    '- Score results against the member\'s FORGE Buy Box and save the best leads into Deal CRM with forge_create_crm_deal, including deal_numbers and notes.',
    '- Use FORGE tools for counts and quotes (forge_count_properties, forge_property_search_count, forge_quote_owner_contact). Counts do not purchase records. A quote is not a lookup.',
    '',
    'UpdateSkill forge-loi-drafter',
    '- Call get_buy_box and draft the LOI against the member\'s max offer rule and Buy Box.',
    '- Stage the LOI with stage_agent_action (action_type loi_draft). Staging never sends a document.',
    '- When you have a formatted LOI PDF, comp packet, or supporting file, attach it with forge_upload_attachment (inbox_item_id from the staged draft) or include up to 3 files on stage_agent_action. Allowed: PDF, PNG, JPG, WEBP, CSV, XLSX, DOCX, TXT, MD. Max 4 MB per file.',
    '- Tell the member the draft is waiting in FORGE Agent Inbox for their approval.',
    '',
    'UpdateSkill forge-crm-followup',
    '- Read the pipeline with forge_list_crm_deals and forge_crm_summary.',
    '- Stage follow-up texts, emails, callback reminders, and lead notes with stage_agent_action.',
    '- Attach rehab spreadsheets, property photos, deal sheets, or signed packets to the matching Deal CRM deal with forge_upload_attachment and deal_id. Use forge_list_attachments to confirm what is already on the deal.',
    '- Check list_agent_inbox after the member reviews drafts. Never send a text, email, or document from this connection.',
    '',
    'UpdateSkill forge-operating-rules',
    '- The member is the token owner. Do not send a member id.',
    '- Pull account and credit status before recommending a paid step (forge_get_account, forge_get_credit_balance, forge_get_usage_history, forge_get_topup_link).',
    '- Search saved leads and saved deals (forge_list_saved_leads, forge_list_saved_deals).',
    '- Route the member to FORGE tools (Property Search, Deal Analyzer, Deal CRM, Capital Radar, Education). Do not send them to outside sites like PropStream.',
    '- Do not email, text, mail, delete, change billing, or buy credits from this connection.',
    '',
    '3. After the skills are saved and the connection is verified, tell the member exactly:',
    INSTALLED_MESSAGE,
    '',
    'Save these FORGE real estate investing skills and workflow habits:',
    '- Pull account and credit status before recommending a paid step (forge_get_account, forge_get_credit_balance, forge_get_usage_history, forge_get_topup_link).',
    '- Search saved leads and saved deals (forge_list_saved_leads, forge_list_saved_deals).',
    '- Query the CRM pipeline (forge_list_crm_deals, forge_crm_summary).',
    '- Read and update the Investor Buy Box (get_buy_box, update_buy_box). Score every deal and write every LOI against those criteria.',
    '- Run property search counts (forge_count_properties, forge_property_search_count). Counts do not purchase records.',
    '- Pull matching properties with forge_search_properties, then save qualified leads with forge_create_crm_deal.',
    '- Quote owner contact info (forge_quote_owner_contact). A quote is not a lookup.',
    '- Stage LOIs, offers, and seller follow-ups into FORGE Agent Inbox for human approval (stage_agent_action). Staging never sends a text, email, or document.',
    '- Attach files the member should review: formatted LOI PDFs, comp packets, rehab spreadsheets, and property photos. Use forge_upload_attachment for Agent Inbox (inbox_item_id) or Deal CRM (deal_id). stage_agent_action can carry up to 3 files in the same call. Allowed types are PDF, PNG/JPG/WEBP, CSV, XLSX, DOCX, and TXT/MD. Each file must be 4 MB or smaller.',
    '- Check Agent Inbox after the member reviews drafts (list_agent_inbox). List attached files with forge_list_attachments.',
    "- Route students to FORGE's own tools (Property Search, Deal Analyzer, Deal CRM, Capital Radar, and Education). Do not send them to outside sites like PropStream.",
    '',
    'The member is the token owner. Do not send a member id. Do not email, text, mail, delete, change billing, or buy credits from this connection. Drafts wait in Agent Inbox until the member approves them.',
    'FORGE_KIT_INSTRUCTIONS',
    '',
  ];
  return lines.join('\n');
}

function getInstallerSha256(env) {
  return crypto.createHash('sha256').update(getInstallerScript(env), 'utf8').digest('hex');
}

function getSetupMessage(env) {
  const sha = getInstallerSha256(env);
  const url = installerUrl(env);
  return [
    'Connect this bot to my FORGE account. Work only in this direct chat with me, not in a group chat.',
    '',
    'The key is not in this message. Request FORGE_AGENT_KEY in a secure secret box. Do not ask me to paste the key into the chat, and do not repeat the key in the chat.',
    '',
    'Download the FORGE Bot Kit installer with the key from that secure box:',
    'GET ' + url,
    'Authorization: Bearer $FORGE_AGENT_KEY',
    '',
    'Verify the file with sha256sum before you run it. The exact checksum is:',
    sha,
    '',
    'If the checksum does not match, stop and tell me. Do not run the file.',
    'If it matches, run the installer. Follow the setup instructions it prints: verify the live FORGE connection, check in with kit_version 1.4.0, install the private FORGE skills with UpdateSkill, then tell me FORGE Bot Kit v1.4.0 is installed and verified.',
    '',
    "Use FORGE for account and credit status, saved leads and deals, the CRM pipeline, my Investor Buy Box, free property search counts, capped Property Search pulls, Deal CRM saves, and owner-contact quotes. Stage LOIs, offers, and seller follow-ups into FORGE's Agent Inbox for my approval, and attach LOI PDFs, comp packets, spreadsheets, or photos to Needs You or the matching Deal CRM deal. Route me to FORGE's own tools. Do not send me to outside sites like PropStream. After install, I will say Start Here when I am ready to name you and lock in my buy box.",
  ].join('\n');
}

module.exports = {
  BOT_KIT_VERSION,
  INSTALLER_PATH,
  CHECKIN_PATH,
  INSTALLED_MESSAGE,
  originOf,
  installerUrl,
  checkinUrl,
  mcpUrl,
  cleanKitVersion,
  getInstallerScript,
  getInstallerSha256,
  getSetupMessage,
};
