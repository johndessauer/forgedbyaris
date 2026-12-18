-- FORGE Agent Inbox and Bot Activity Feed.
--
-- Run this in the Supabase SQL editor for the FORGE project AFTER
-- sql/migrations/add-mcp-connector.sql (and add-bot-kit-status.sql if
-- that file has not been applied yet). Netlify does not run this file
-- on deploy. Safe to run more than once.
--
-- agent_inbox_items holds drafts a connected bot staged for human
-- approval. Staging never sends a text, email, or document.
-- agent_activity_events is the human-readable record of what the bot
-- and the member did with those drafts.
--
-- No Row Level Security policies, matching the other FORGE migrations.
-- Netlify functions use the service-role key, verify the caller, and
-- only read or write that member's rows.
--
-- Access stays service_role only, matching add-mcp-connector.sql.

begin;

create extension if not exists pgcrypto;

create table if not exists public.agent_inbox_items (
  id uuid primary key default gen_random_uuid(),
  member_id text not null,
  token_id uuid,
  action_type text not null,
  title text not null,
  subtitle text,
  recipient_name text,
  recipient_contact text,
  property_address text,
  draft_subject text,
  draft_body text not null,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agent_inbox_items_member_len check (char_length(btrim(member_id)) between 1 and 80),
  constraint agent_inbox_items_action_type_len check (char_length(btrim(action_type)) between 1 and 40),
  constraint agent_inbox_items_title_len check (char_length(btrim(title)) between 1 and 200),
  constraint agent_inbox_items_subtitle_len check (subtitle is null or char_length(subtitle) <= 300),
  constraint agent_inbox_items_recipient_name_len check (recipient_name is null or char_length(recipient_name) <= 200),
  constraint agent_inbox_items_recipient_contact_len check (recipient_contact is null or char_length(recipient_contact) <= 200),
  constraint agent_inbox_items_property_len check (property_address is null or char_length(property_address) <= 300),
  constraint agent_inbox_items_subject_len check (draft_subject is null or char_length(draft_subject) <= 300),
  constraint agent_inbox_items_body_len check (char_length(draft_body) between 1 and 20000),
  constraint agent_inbox_items_status check (status in ('pending', 'approved', 'edited_approved', 'rejected'))
);

create index if not exists agent_inbox_items_member_status_idx
  on public.agent_inbox_items (member_id, status, created_at desc);

create table if not exists public.agent_activity_events (
  id uuid primary key default gen_random_uuid(),
  member_id text not null,
  token_id uuid,
  event_type text not null,
  title text not null,
  detail text,
  inbox_item_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint agent_activity_events_member_len check (char_length(btrim(member_id)) between 1 and 80),
  constraint agent_activity_events_type_len check (char_length(btrim(event_type)) between 1 and 40),
  constraint agent_activity_events_title_len check (char_length(btrim(title)) between 1 and 240),
  constraint agent_activity_events_detail_len check (detail is null or char_length(detail) <= 500)
);

create index if not exists agent_activity_events_member_idx
  on public.agent_activity_events (member_id, created_at desc);

revoke all on table public.agent_inbox_items from anon, authenticated;
revoke all on table public.agent_activity_events from anon, authenticated;

grant all on table public.agent_inbox_items to service_role;
grant all on table public.agent_activity_events to service_role;

commit;
