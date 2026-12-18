-- FORGE CRM deal numbers.
--
-- Run this in the Supabase SQL editor for the FORGE project BEFORE
-- relying on Deal Numbers in the Edit Deal modal. Netlify does not run
-- this file on deploy. Safe to run more than once.
--
-- Adds deals.deal_numbers so Wholesale, Fix & Flip, rental, creative,
-- and commercial investors can save strategy-specific figures on a CRM
-- deal. Existing rows keep working: the column defaults to {}.
--
-- Row Level Security is enabled. No policies are defined, matching the
-- other FORGE CRM tables: Netlify functions use the service-role key,
-- verify the caller, and only read or write that member's rows.
--
-- Access stays service_role only.

begin;

alter table public.deals
  add column if not exists deal_numbers jsonb not null default '{}'::jsonb;

alter table public.deals enable row level security;

revoke all on table public.deals from anon, authenticated;
grant all on table public.deals to service_role;

commit;
