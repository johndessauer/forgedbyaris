-- FORGE MCP / bot connector (PR 1).
--
-- Run this in the Supabase SQL editor for the FORGE project BEFORE
-- turning on MCP_ENABLED. Netlify does not run this file on deploy.
-- Safe to run more than once. Requires sql/migrations/add-skip-trace.sql
-- (the wallet and ledger this file extends).
--
-- Tokens: only the SHA-256 hex hash is stored. The plaintext secret is
-- shown once in the profile response and never written here.
--
-- No Row Level Security policies, matching the other FORGE migrations.
-- Netlify functions use the service-role key, verify the caller, and
-- only read or write that member's rows.
--
-- Paid metering is not implemented. The wallet/ledger columns and
-- mcp_credit_reservations table are scaffolding for PR 2. Do not debit
-- credits from this migration.

begin;

create extension if not exists pgcrypto;

create table if not exists public.mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  memberstack_id text not null,
  token_hash text not null,
  prefix text not null,
  name text not null,
  scopes text[] not null default array['account', 'property', 'deals', 'owner']::text[],
  monthly_spend_cap_cents integer,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  constraint mcp_tokens_hash_sha256 check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint mcp_tokens_prefix_len check (char_length(prefix) between 8 and 24),
  constraint mcp_tokens_name_len check (char_length(btrim(name)) between 1 and 80),
  constraint mcp_tokens_scopes_known check (
    cardinality(scopes) > 0
    and scopes <@ array['account', 'property', 'deals', 'owner']::text[]
  ),
  constraint mcp_tokens_spend_cap_nonneg check (
    monthly_spend_cap_cents is null or monthly_spend_cap_cents >= 0
  )
);

create unique index if not exists mcp_tokens_hash_uidx
  on public.mcp_tokens (token_hash);

create index if not exists mcp_tokens_member_idx
  on public.mcp_tokens (memberstack_id, created_at desc);

create table if not exists public.mcp_usage_log (
  id uuid primary key default gen_random_uuid(),
  member_id text not null,
  token_id uuid references public.mcp_tokens (id),
  tool_name text not null,
  status text not null,
  duration_ms integer,
  source text not null default 'mcp',
  error_code text,
  created_at timestamptz not null default now(),
  constraint mcp_usage_log_status check (status in ('ok', 'error', 'denied', 'rate_limited')),
  constraint mcp_usage_log_source check (source = 'mcp'),
  constraint mcp_usage_log_duration_nonneg check (duration_ms is null or duration_ms >= 0)
);

create index if not exists mcp_usage_log_member_idx
  on public.mcp_usage_log (member_id, created_at desc);

create index if not exists mcp_usage_log_token_idx
  on public.mcp_usage_log (token_id, created_at desc);

-- One row per token per window. mcp_consume_rate locks these rows so two
-- requests at the same moment cannot both pass a 30/min or 300/hr cap.
create table if not exists public.mcp_rate_buckets (
  token_id uuid not null references public.mcp_tokens (id) on delete cascade,
  window_kind text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (token_id, window_kind, window_start),
  constraint mcp_rate_buckets_kind check (window_kind in ('minute', 'hour')),
  constraint mcp_rate_buckets_hits_nonneg check (hits >= 0)
);

-- In-flight paid calls per member. Read tools do not take a slot.
-- PR 2 acquires one before a vendor call and releases it after.
create table if not exists public.mcp_concurrency (
  memberstack_id text primary key,
  inflight integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint mcp_concurrency_nonneg check (inflight >= 0)
);

-- PR 2 reservation table. Empty until paid tools hold a credit unit.
-- idempotency_key stops a bot retry from holding twice. A sweeper can
-- release rows left in 'held' for more than 10 minutes.
create table if not exists public.mcp_credit_reservations (
  id uuid primary key default gen_random_uuid(),
  memberstack_id text not null,
  token_id uuid references public.mcp_tokens (id),
  tool text not null,
  units integer not null,
  idempotency_key text not null,
  status text not null default 'held',
  vendor_cost_usd numeric(12, 4),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint mcp_credit_reservations_units check (units > 0),
  constraint mcp_credit_reservations_status check (status in ('held', 'settled', 'released')),
  constraint mcp_credit_reservations_idem_len check (char_length(idempotency_key) between 1 and 200),
  unique (memberstack_id, idempotency_key)
);

create index if not exists mcp_credit_reservations_held_idx
  on public.mcp_credit_reservations (status, created_at)
  where status = 'held';

-- Wallet stays the single member balance. included_units / included_month
-- are the monthly allowance PR 2 will spend before paid cents. No rollover
-- is applied here.
alter table public.skip_trace_wallets
  add column if not exists included_units integer not null default 0;

alter table public.skip_trace_wallets
  add column if not exists included_month text;

alter table public.skip_trace_wallets drop constraint if exists skip_trace_wallets_included_nonneg;
alter table public.skip_trace_wallets
  add constraint skip_trace_wallets_included_nonneg check (included_units >= 0);

alter table public.skip_trace_wallets drop constraint if exists skip_trace_wallets_included_month;
alter table public.skip_trace_wallets
  add constraint skip_trace_wallets_included_month check (
    included_month is null or included_month ~ '^[0-9]{4}-[0-9]{2}$'
  );

alter table public.skip_trace_ledger
  add column if not exists channel text not null default 'app';

alter table public.skip_trace_ledger
  add column if not exists tool text;

alter table public.skip_trace_ledger
  add column if not exists units integer;

alter table public.skip_trace_ledger
  add column if not exists vendor_cost_usd numeric(12, 4);

alter table public.skip_trace_ledger
  add column if not exists idempotency_key text;

alter table public.skip_trace_ledger drop constraint if exists skip_trace_ledger_channel_check;
alter table public.skip_trace_ledger
  add constraint skip_trace_ledger_channel_check check (channel in ('app', 'mcp'));

alter table public.skip_trace_ledger drop constraint if exists skip_trace_ledger_units_check;
alter table public.skip_trace_ledger
  add constraint skip_trace_ledger_units_check check (units is null or units >= 0);

create unique index if not exists skip_trace_ledger_idempotency_uidx
  on public.skip_trace_ledger (memberstack_id, idempotency_key)
  where idempotency_key is not null;

-- p_now is for tests. Production omits it so every isolate shares the
-- database clock. Callers cannot pick a window to dodge the cap unless
-- they already hold the service-role key.
create or replace function public.mcp_consume_rate(
  p_token uuid,
  p_minute_cap integer,
  p_hour_cap integer,
  p_now timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_minute timestamptz := date_trunc('minute', v_now);
  v_hour timestamptz := date_trunc('hour', v_now);
  v_minute_hits integer := 0;
  v_hour_hits integer := 0;
begin
  if p_token is null or p_minute_cap is null or p_minute_cap < 0 or p_hour_cap is null or p_hour_cap < 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  insert into public.mcp_rate_buckets (token_id, window_kind, window_start, hits)
  values (p_token, 'minute', v_minute, 0)
  on conflict (token_id, window_kind, window_start) do nothing;

  insert into public.mcp_rate_buckets (token_id, window_kind, window_start, hits)
  values (p_token, 'hour', v_hour, 0)
  on conflict (token_id, window_kind, window_start) do nothing;

  -- hour then minute. Both transactions take the locks in this order.
  perform 1 from public.mcp_rate_buckets
    where token_id = p_token
      and (
        (window_kind = 'hour' and window_start = v_hour)
        or (window_kind = 'minute' and window_start = v_minute)
      )
    order by window_kind, window_start
    for update;

  select hits into v_minute_hits from public.mcp_rate_buckets
    where token_id = p_token and window_kind = 'minute' and window_start = v_minute;
  select hits into v_hour_hits from public.mcp_rate_buckets
    where token_id = p_token and window_kind = 'hour' and window_start = v_hour;

  if v_minute_hits >= p_minute_cap then
    return jsonb_build_object(
      'ok', false, 'code', 'minute',
      'minuteHits', v_minute_hits, 'hourHits', v_hour_hits,
      'minuteCap', p_minute_cap, 'hourCap', p_hour_cap
    );
  end if;
  if v_hour_hits >= p_hour_cap then
    return jsonb_build_object(
      'ok', false, 'code', 'hour',
      'minuteHits', v_minute_hits, 'hourHits', v_hour_hits,
      'minuteCap', p_minute_cap, 'hourCap', p_hour_cap
    );
  end if;

  update public.mcp_rate_buckets
    set hits = hits + 1
    where token_id = p_token and window_kind = 'minute' and window_start = v_minute;
  update public.mcp_rate_buckets
    set hits = hits + 1
    where token_id = p_token and window_kind = 'hour' and window_start = v_hour;

  return jsonb_build_object(
    'ok', true,
    'minuteHits', v_minute_hits + 1,
    'hourHits', v_hour_hits + 1,
    'minuteCap', p_minute_cap,
    'hourCap', p_hour_cap
  );
end;
$$;

create or replace function public.mcp_acquire_concurrency(
  p_member text,
  p_cap integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inflight integer := 0;
begin
  if p_member is null or length(btrim(p_member)) = 0 or p_cap is null or p_cap < 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  insert into public.mcp_concurrency (memberstack_id, inflight)
  values (p_member, 0)
  on conflict (memberstack_id) do nothing;

  select inflight into v_inflight from public.mcp_concurrency
    where memberstack_id = p_member
    for update;

  if v_inflight >= p_cap then
    return jsonb_build_object('ok', false, 'code', 'concurrency', 'inflight', v_inflight, 'cap', p_cap);
  end if;

  update public.mcp_concurrency
    set inflight = inflight + 1, updated_at = now()
    where memberstack_id = p_member
    returning inflight into v_inflight;

  return jsonb_build_object('ok', true, 'inflight', v_inflight, 'cap', p_cap);
end;
$$;

create or replace function public.mcp_release_concurrency(
  p_member text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inflight integer := 0;
begin
  if p_member is null or length(btrim(p_member)) = 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  insert into public.mcp_concurrency (memberstack_id, inflight)
  values (p_member, 0)
  on conflict (memberstack_id) do nothing;

  select inflight into v_inflight from public.mcp_concurrency
    where memberstack_id = p_member
    for update;

  update public.mcp_concurrency
    set inflight = greatest(inflight - 1, 0), updated_at = now()
    where memberstack_id = p_member
    returning inflight into v_inflight;

  return jsonb_build_object('ok', true, 'inflight', v_inflight);
end;
$$;

revoke all on function public.mcp_consume_rate(uuid, integer, integer, timestamptz) from public;
revoke all on function public.mcp_consume_rate(uuid, integer, integer, timestamptz) from anon, authenticated;
grant execute on function public.mcp_consume_rate(uuid, integer, integer, timestamptz) to service_role;

revoke all on function public.mcp_acquire_concurrency(text, integer) from public;
revoke all on function public.mcp_acquire_concurrency(text, integer) from anon, authenticated;
grant execute on function public.mcp_acquire_concurrency(text, integer) to service_role;

revoke all on function public.mcp_release_concurrency(text) from public;
revoke all on function public.mcp_release_concurrency(text) from anon, authenticated;
grant execute on function public.mcp_release_concurrency(text) to service_role;

revoke all on table public.mcp_tokens from anon, authenticated;
revoke all on table public.mcp_usage_log from anon, authenticated;
revoke all on table public.mcp_rate_buckets from anon, authenticated;
revoke all on table public.mcp_concurrency from anon, authenticated;
revoke all on table public.mcp_credit_reservations from anon, authenticated;

grant all on table public.mcp_tokens to service_role;
grant all on table public.mcp_usage_log to service_role;
grant all on table public.mcp_rate_buckets to service_role;
grant all on table public.mcp_concurrency to service_role;
grant all on table public.mcp_credit_reservations to service_role;

commit;
