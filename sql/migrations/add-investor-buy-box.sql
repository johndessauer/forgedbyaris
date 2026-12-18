-- FORGE Investor Buy Box / Guided Setup.
--
-- Run this in the Supabase SQL editor for the FORGE project AFTER
-- sql/migrations/add-mcp-connector.sql, add-bot-kit-status.sql, and
-- add-agent-inbox-activity.sql. Netlify does not run this file on
-- deploy. Safe to run more than once.
--
-- One row per member. Guided Setup in /crm and the connected Grok Bot
-- both read and write this table through Netlify functions. The member
-- id always comes from the verified session or MCP token.
--
-- Row Level Security is enabled. No policies are defined, matching the
-- other FORGE migrations: Netlify functions use the service-role key,
-- verify the caller, and only read or write that member's row.
--
-- Access stays service_role only, matching add-mcp-connector.sql and
-- add-agent-inbox-activity.sql.

begin;

create table if not exists public.member_buy_box (
  member_id text primary key,
  bot_name text,
  primary_market text,
  focus_zip_codes text,
  max_drive_time text,
  strategies text,
  monthly_profit_goal text,
  buy_box_summary text,
  max_offer_rule text,
  min_assignment_fee text,
  min_dscr text,
  deal_score_floor integer,
  completed_steps jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint member_buy_box_member_len check (char_length(btrim(member_id)) between 1 and 80),
  constraint member_buy_box_bot_name_len check (bot_name is null or char_length(bot_name) <= 80),
  constraint member_buy_box_market_len check (primary_market is null or char_length(primary_market) <= 120),
  constraint member_buy_box_zips_len check (focus_zip_codes is null or char_length(focus_zip_codes) <= 200),
  constraint member_buy_box_drive_len check (max_drive_time is null or char_length(max_drive_time) <= 80),
  constraint member_buy_box_strategies_len check (strategies is null or char_length(strategies) <= 200),
  constraint member_buy_box_profit_len check (monthly_profit_goal is null or char_length(monthly_profit_goal) <= 80),
  constraint member_buy_box_summary_len check (buy_box_summary is null or char_length(buy_box_summary) <= 2000),
  constraint member_buy_box_offer_len check (max_offer_rule is null or char_length(max_offer_rule) <= 300),
  constraint member_buy_box_fee_len check (min_assignment_fee is null or char_length(min_assignment_fee) <= 80),
  constraint member_buy_box_dscr_len check (min_dscr is null or char_length(min_dscr) <= 40),
  constraint member_buy_box_score_floor check (
    deal_score_floor is null or (deal_score_floor >= 0 and deal_score_floor <= 100)
  )
);

alter table public.member_buy_box enable row level security;

revoke all on table public.member_buy_box from anon, authenticated;
grant all on table public.member_buy_box to service_role;

commit;
