-- FORGE property watches — ARIS proactive alerts.
-- Run this in the Supabase SQL editor for the FORGE project before turning
-- PROPERTY_WATCH_RUN on.
--
-- Same access pattern as property_search_saves: no Row Level Security.
-- Netlify functions use the service-role key. The browser never talks to
-- these tables. If a client-side Supabase key is added later, add RLS on
-- memberstack_id first.

create extension if not exists "pgcrypto";

create table if not exists property_watches (
  id uuid primary key default gen_random_uuid(),
  memberstack_id text not null,
  market text not null,
  strategies text[] not null,
  filters jsonb not null default '{}'::jsonb,
  frequency text not null,
  tone text not null,
  email_opt_in boolean not null default false,
  status text not null default 'active',
  last_run_at timestamptz,
  last_email_at timestamptz,
  last_note text,
  last_note_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint property_watches_frequency check (frequency in ('instant', 'daily', 'weekly')),
  constraint property_watches_tone check (tone in ('friendly', 'direct', 'analytical')),
  constraint property_watches_status check (status in ('active', 'paused'))
);

create index if not exists idx_property_watches_member on property_watches (memberstack_id);
create index if not exists idx_property_watches_status on property_watches (status);

-- One row per property a watch has already shown that student.
-- radar_id is PropertyRadar's RadarID. The card is the same object the
-- site and the digest email render.
create table if not exists property_watch_matches (
  id uuid primary key default gen_random_uuid(),
  watch_id uuid not null references property_watches (id) on delete cascade,
  memberstack_id text not null,
  radar_id text not null,
  card jsonb not null,
  note text,
  created_at timestamptz not null default now(),
  emailed_at timestamptz,
  unique (watch_id, radar_id)
);

create index if not exists idx_property_watch_matches_watch on property_watch_matches (watch_id, created_at desc);
create index if not exists idx_property_watch_matches_member on property_watch_matches (memberstack_id, created_at desc);

create table if not exists property_watch_digests (
  id uuid primary key default gen_random_uuid(),
  watch_id uuid references property_watches (id) on delete cascade,
  memberstack_id text not null,
  subject text,
  note text,
  note_payload jsonb,
  radar_ids text[] not null default '{}',
  status text not null,
  created_at timestamptz not null default now(),
  constraint property_watch_digests_status check (status in ('sent', 'failed', 'held'))
);

create index if not exists idx_property_watch_digests_member on property_watch_digests (memberstack_id, created_at desc);

-- Alert reserve counter. Separate from the Property Search monthly blob
-- so alerts cannot spend the 3,000 records Property Search keeps.
create table if not exists property_watch_budget (
  month text primary key,
  records integer not null default 0,
  alerted_80 boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Extra watches above the plan cap. Stays 0 until the $9.97 add-on exists.
-- A future Stripe webhook should increment extra_slots. This migration
-- does not create a Stripe product.
create table if not exists property_watch_allowances (
  memberstack_id text primary key,
  extra_slots integer not null default 0,
  updated_at timestamptz not null default now()
);
