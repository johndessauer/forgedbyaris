-- Buying entities for LOIs and deal documents (Profile → My Entities).
--
-- Run this in the Supabase SQL editor for the FORGE project BEFORE
-- the profile page can save a buying entity, or right after the
-- member-entities function is deployed. Netlify does not run this file.
-- Safe to run more than once.
--
-- No Row Level Security policies are defined here, matching schema.sql.
-- All access goes through the member-entities Netlify function with the
-- service-role key. That function verifies the Memberstack member and
-- only reads or writes rows for that memberstack_id. A client-supplied
-- member id is ignored. If a client-side Supabase key is ever introduced,
-- add RLS scoped on memberstack_id before exposing this table.
--
-- contact_email and contact_phone are the member's own details for the
-- documents they draft. They are not FORGE support contacts.

begin;

create table if not exists public.member_entities (
  id uuid primary key default gen_random_uuid(),
  memberstack_id text not null,
  entity_name text not null,
  entity_type text not null,
  street_address text not null,
  city text not null,
  state text not null,
  zip text not null,
  signer_name text not null,
  signer_title text not null,
  contact_email text not null,
  contact_phone text not null,
  state_of_formation text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.member_entities add column if not exists entity_name text;
alter table public.member_entities add column if not exists entity_type text;
alter table public.member_entities add column if not exists street_address text;
alter table public.member_entities add column if not exists city text;
alter table public.member_entities add column if not exists state text;
alter table public.member_entities add column if not exists zip text;
alter table public.member_entities add column if not exists signer_name text;
alter table public.member_entities add column if not exists signer_title text;
alter table public.member_entities add column if not exists contact_email text;
alter table public.member_entities add column if not exists contact_phone text;
alter table public.member_entities add column if not exists state_of_formation text;
alter table public.member_entities add column if not exists is_default boolean not null default false;
alter table public.member_entities add column if not exists created_at timestamptz not null default now();
alter table public.member_entities add column if not exists updated_at timestamptz not null default now();

alter table public.member_entities drop constraint if exists member_entities_type_check;
alter table public.member_entities add constraint member_entities_type_check
  check (entity_type in ('LLC', 'Trust', 'Corporation', 'LP', 'Individual', 'Other'));

alter table public.member_entities drop constraint if exists member_entities_name_check;
alter table public.member_entities add constraint member_entities_name_check
  check (char_length(btrim(entity_name)) between 1 and 160);

alter table public.member_entities drop constraint if exists member_entities_state_check;
alter table public.member_entities add constraint member_entities_state_check
  check (state ~ '^[A-Z]{2}$');

alter table public.member_entities drop constraint if exists member_entities_zip_check;
alter table public.member_entities add constraint member_entities_zip_check
  check (zip ~ '^\d{5}(-\d{4})?$');

alter table public.member_entities drop constraint if exists member_entities_formation_check;
alter table public.member_entities add constraint member_entities_formation_check
  check (state_of_formation is null or state_of_formation ~ '^[A-Z]{2}$');

create index if not exists member_entities_member_idx
  on public.member_entities (memberstack_id, entity_name);

-- One default buying entity per member. Clearing the previous default
-- and then setting the new one is what the function does. This index
-- rejects a second default if those two writes ever overlap.
create unique index if not exists member_entities_one_default_idx
  on public.member_entities (memberstack_id)
  where is_default;

commit;
