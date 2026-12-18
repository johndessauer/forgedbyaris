-- FORGE Bot Kit status on the MCP token row.
--
-- Run this in the Supabase SQL editor for the FORGE project AFTER
-- sql/migrations/add-mcp-connector.sql and BEFORE members use
-- /connect-bot. Netlify does not run this file on deploy.
-- Safe to run more than once. Existing tokens keep working: both
-- columns are nullable and stay null until a bot checks in.
--
-- Access stays service_role only, matching add-mcp-connector.sql.
-- New columns inherit the table grants. The statements below re-apply
-- that lock so a re-run cannot leave the table open to anon.

begin;

alter table public.mcp_tokens
  add column if not exists kit_version text,
  add column if not exists kit_installed_at timestamptz;

revoke all on table public.mcp_tokens from anon, authenticated;
grant all on table public.mcp_tokens to service_role;

commit;
