-- FORGE bot-to-member file attachments for Agent Inbox and Deal CRM.
--
-- Run this in the Supabase SQL editor for the FORGE project AFTER
-- sql/migrations/add-agent-inbox-activity.sql. Netlify does not run
-- this file on deploy. Safe to run more than once.
--
-- The live Agent Inbox table is public.agent_inbox_items (uuid id),
-- not agent_inbox. Deal CRM rows live in public.deals (uuid id) and
-- are owned by deals.memberstack_id.
--
-- agent-attachments is a private Storage bucket. There is no public
-- read policy and no anon insert policy. Netlify functions verify the
-- caller, keep every object under that member's prefix, and mint a
-- short-lived signed download URL.
--
-- Row Level Security is enabled. No policies are defined, matching
-- member_buy_box and deals: Netlify functions use the service-role
-- key, verify the caller, and only read or write that member's rows.
--
-- Access stays service_role only.

begin;

create extension if not exists pgcrypto;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'agent-attachments',
  'agent-attachments',
  false,
  4194304,
  array[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'text/csv',
    'application/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown'
  ]::text[]
)
on conflict (id) do nothing;

create table if not exists public.agent_attachments (
  id uuid primary key default gen_random_uuid(),
  member_id text not null,
  inbox_item_id uuid references public.agent_inbox_items (id) on delete cascade,
  deal_id uuid references public.deals (id) on delete cascade,
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null,
  storage_path text not null unique,
  uploaded_by text not null default 'bot',
  created_at timestamptz not null default now(),
  constraint agent_attachments_member_len check (char_length(btrim(member_id)) between 1 and 80),
  constraint agent_attachments_file_name_len check (char_length(btrim(file_name)) between 1 and 120),
  constraint agent_attachments_mime_len check (char_length(btrim(mime_type)) between 1 and 120),
  constraint agent_attachments_size check (size_bytes > 0 and size_bytes <= 4194304),
  constraint agent_attachments_path_len check (char_length(btrim(storage_path)) between 3 and 240),
  constraint agent_attachments_uploaded_by_len check (char_length(btrim(uploaded_by)) between 1 and 40),
  constraint agent_attachments_target check (inbox_item_id is not null or deal_id is not null)
);

create index if not exists agent_attachments_member_inbox_idx
  on public.agent_attachments (member_id, inbox_item_id);

create index if not exists agent_attachments_member_deal_idx
  on public.agent_attachments (member_id, deal_id);

alter table public.agent_attachments enable row level security;

revoke all on table public.agent_attachments from anon, authenticated;
grant all on table public.agent_attachments to service_role;

commit;
