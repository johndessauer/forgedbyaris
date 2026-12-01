-- Let the CRM label PDFs made from ARIS answers as "ARIS Document".
--
-- Run this in the Supabase SQL editor for the FORGE project. Netlify does not
-- run this file. Safe to run more than once. It changes no member data, plans,
-- billing, or prices.
--
-- Not required for the feature to work: until this runs, "Save to Deal" on an
-- ARIS PDF stores the file with the source "Document Vault" instead (the
-- function falls back when the database rule rejects the new value). After it
-- runs, new saves show as "ARIS Document".

begin;

alter table public.deal_documents
  drop constraint if exists deal_documents_source_tool_check;

alter table public.deal_documents
  add constraint deal_documents_source_tool_check
  check (source_tool = any (array[
    'deal_analyzer',
    'market_oracle',
    'capital_radar',
    'manual_upload',
    'document_vault',
    'comp_report',
    'aris_document'
  ]::text[]));

commit;
