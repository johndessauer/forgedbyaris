-- Let a deal document live in Storage (storage_path) with no inline file_data.
--
-- Run this in the Supabase SQL editor for the FORGE project. Netlify does not
-- run this file. Safe to run more than once. It changes no member data, plans,
-- billing, or prices.
--
-- Why: add-member-uploads.sql added deal_documents.storage_path, and
-- deal-documents.js now stores new uploads there with file_data and file_url
-- both empty. The older rule deal_documents_has_content still requires
-- file_data or file_url, so those inserts are rejected by the database.
-- This widens the rule to accept any one of the three.

begin;

alter table public.deal_documents
  drop constraint if exists deal_documents_has_content;

alter table public.deal_documents
  add constraint deal_documents_has_content
  check (file_data is not null or file_url is not null or storage_path is not null);

commit;
