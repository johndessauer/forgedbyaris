// netlify/functions/crm-deals.js
//
// CRUD for CRM deals, including pipeline stage moves.
// Every request must carry a valid Memberstack Bearer token.
// All queries are scoped to the verified member ID.
//
// Routes:
//   GET  ?action=list                       -> list all deals for this member
//   GET  ?action=list&stage=Under+Contract  -> list deals filtered by stage
//   GET  ?action=summary                    -> counts per stage (for ARIS / dashboard)
//   POST { action: 'create', property_address, deal_type }
//   POST { action: 'update', id, ...fields to change (incl. stage) }
//   POST { action: 'link_contact', deal_id, contact_id, role }

const { enforceMembership } = require('./_Lib/membership');
const { nudgeMultiplier } = require('./_Lib/member-preferences');
const { supabase } = require('./_Lib/supabase-client');
const { json, preflight } = require('./_Lib/http');
const { sanitizeDealNumbers, presentDealNumbers, isMissingDealNumbersColumn } = require('./_Lib/deal-numbers');

const VALID_STAGES = ['New Lead', 'Contacted', 'Qualified', 'Making Offer', 'Under Contract', 'Closed', 'Dead'];
const VALID_DEAL_TYPES = ['wholesale', 'fix_flip', 'lt_rental', 'str_mtr', 'units_2_4', 'commercial_5plus'];

exports.handler = async function (event, context) {
  if (event.httpMethod === 'OPTIONS') return preflight();

  const gate = await enforceMembership(event);
  if (gate.response) return gate.response;
  const memberId = gate.access.memberId;

  try {
    if (event.httpMethod === 'GET') {
      const params = event.queryStringParameters || {};

      if (params.action === 'deal_contacts') {
        if (!params.deal_id) return json(400, { error: 'deal_id is required' });
        // Verify the deal belongs to this member before returning anything linked to it.
        const { data: deal } = await supabase
          .from('deals')
          .select('id')
          .eq('id', params.deal_id)
          .eq('memberstack_id', memberId)
          .single();
        if (!deal) return json(404, { error: 'Deal not found' });

        const { data: links, error: linksError } = await supabase
          .from('deal_contacts')
          .select('role, contacts(*)')
          .eq('deal_id', params.deal_id);
        if (linksError) throw linksError;

        const contacts = (links || [])
          .filter((l) => l.contacts)
          .map((l) => ({ ...l.contacts, role: l.role }));
        return json(200, { contacts });
      }

      if (params.action === 'summary') {
        const { data, error } = await supabase
          .from('deals')
          .select('stage')
          .eq('memberstack_id', memberId);
        if (error) throw error;

        const counts = Object.fromEntries(VALID_STAGES.map((s) => [s, 0]));
        for (const row of data) {
          if (counts[row.stage] !== undefined) counts[row.stage] += 1;
        }
        return json(200, { summary: counts, total: data.length });
      }

      let query = supabase
        .from('deals')
        .select('*')
        .eq('memberstack_id', memberId)
        .order('updated_at', { ascending: false });

      if (params.stage) {
        if (!VALID_STAGES.includes(params.stage)) {
          return json(400, { error: `Invalid stage. Must be one of: ${VALID_STAGES.join(', ')}` });
        }
        query = query.eq('stage', params.stage);
      }

      const { data, error } = await query;
      if (error) throw error;

      // Read the member's nudge sensitivity preference (set on the Profile
      // page) so stale-deal thresholds can be scaled up or down per member
      // rather than every member sharing one fixed schedule.
      const { data: profileRow } = await supabase
        .from('member_profiles')
        .select('preferences')
        .eq('memberstack_id', memberId)
        .maybeSingle();
      const sensitivityMultiplier = nudgeMultiplier(profileRow?.preferences);

      // Enrich each deal with a last_activity_at (latest note, or the deal's
      // own updated_at if it has no notes), a stale flag, and — when
      // stale — a stage-specific nudge_message. Thresholds vary by stage
      // (see STALE_THRESHOLDS below) rather than one flat 30-day rule,
      // since how urgently a deal needs a touch depends heavily on where
      // it sits in the pipeline. This powers the "Needs Follow-up" badge
      // in the CRM UI and ARIS's find_stale_deals tool, computed once
      // here so neither has to guess from raw timestamps.
      const dealIds = data.map((d) => d.id);
      let latestNoteByDeal = {};
      if (dealIds.length) {
        const { data: notesData, error: notesError } = await supabase
          .from('notes')
          .select('deal_id, created_at')
          .in('deal_id', dealIds)
          .order('created_at', { ascending: false });
        if (!notesError && notesData) {
          for (const n of notesData) {
            if (!latestNoteByDeal[n.deal_id]) latestNoteByDeal[n.deal_id] = n.created_at;
          }
        }
      }

      const BASE_STALE_THRESHOLDS = {
        // Days without activity before a deal is flagged, tuned per stage —
        // a brand-new lead going cold for a week is a much bigger problem
        // than a deal already Under Contract sitting a week between
        // scheduled milestones. Closed/Dead are excluded entirely below.
        // Scaled by the member's nudge sensitivity preference below.
        'New Lead': 1,
        Contacted: 3,
        Qualified: 5,
        'Making Offer': 2,
        'Under Contract': 5,
      };
      const NUDGE_MESSAGES = {
        'New Lead': 'New leads go cold fast — reach out today.',
        Contacted: "It's been a few days since your last touch — follow up before they lose interest.",
        Qualified: 'Keep the momentum going — check in on where their decision stands.',
        'Making Offer': 'Your offer is waiting on a response — confirm where things stand.',
        'Under Contract': 'Confirm the closing timeline is still on track.',
      };
      const now = Date.now();
      const enriched = data.map((deal) => {
        const lastNote = latestNoteByDeal[deal.id];
        const lastActivityAt = lastNote && new Date(lastNote) > new Date(deal.updated_at) ? lastNote : deal.updated_at;
        const daysSinceActivity = Math.floor((now - new Date(lastActivityAt).getTime()) / (1000 * 60 * 60 * 24));
        const baseThreshold = BASE_STALE_THRESHOLDS[deal.stage];
        const threshold = baseThreshold !== undefined ? Math.max(1, Math.round(baseThreshold * sensitivityMultiplier)) : undefined;
        const stale = deal.stage !== 'Closed' && deal.stage !== 'Dead' && threshold !== undefined && daysSinceActivity >= threshold;
        return {
          ...deal,
          deal_numbers: presentDealNumbers(deal),
          last_activity_at: lastActivityAt,
          days_since_activity: daysSinceActivity,
          stale,
          nudge_message: stale ? NUDGE_MESSAGES[deal.stage] || 'This deal needs a follow-up.' : null,
        };
      });


      return json(200, { deals: enriched });
    }

    if (event.httpMethod === 'POST') {
      const payload = JSON.parse(event.body || '{}');
      const { action } = payload;

      if (action === 'create') {
        const { property_address, deal_type, stage, closing_date } = payload;
        if (!deal_type || !VALID_DEAL_TYPES.includes(deal_type)) {
          return json(400, { error: `deal_type is required and must be one of: ${VALID_DEAL_TYPES.join(', ')}` });
        }
        if (stage && !VALID_STAGES.includes(stage)) {
          return json(400, { error: `Invalid stage. Must be one of: ${VALID_STAGES.join(', ')}` });
        }
        const cleanedNumbers = sanitizeDealNumbers(payload.deal_numbers != null ? payload.deal_numbers : payload);
        if (cleanedNumbers.error) return json(400, { error: cleanedNumbers.error });

        const insertRow = {
          memberstack_id: memberId,
          property_address: property_address || null,
          deal_type,
          stage: stage || 'New Lead',
          closing_date: closing_date || null,
          deal_numbers: cleanedNumbers.value,
        };
        let created = await supabase.from('deals').insert(insertRow).select().single();
        if (created.error && isMissingDealNumbersColumn(created.error)) {
          delete insertRow.deal_numbers;
          created = await supabase.from('deals').insert(insertRow).select().single();
        }
        if (created.error) throw created.error;
        return json(201, { deal: Object.assign({}, created.data, { deal_numbers: presentDealNumbers(created.data) }) });
      }

      if (action === 'update') {
        const { id, ...fields } = payload;
        if (!id) return json(400, { error: 'id is required' });

        const allowed = ['property_address', 'deal_type', 'stage', 'closing_date'];
        const updates = {};
        for (const key of allowed) {
          if (key in fields) updates[key] = fields[key];
        }
        if ('deal_numbers' in fields) {
          const cleanedNumbers = sanitizeDealNumbers(fields.deal_numbers);
          if (cleanedNumbers.error) return json(400, { error: cleanedNumbers.error });
          updates.deal_numbers = cleanedNumbers.value;
        }
        if (updates.stage && !VALID_STAGES.includes(updates.stage)) {
          return json(400, { error: `Invalid stage. Must be one of: ${VALID_STAGES.join(', ')}` });
        }
        if (updates.deal_type && !VALID_DEAL_TYPES.includes(updates.deal_type)) {
          return json(400, { error: `Invalid deal_type. Must be one of: ${VALID_DEAL_TYPES.join(', ')}` });
        }
        if (Object.keys(updates).length === 0) {
          return json(400, { error: 'No valid fields to update' });
        }

        let updated = await supabase
          .from('deals')
          .update(updates)
          .eq('id', id)
          .eq('memberstack_id', memberId)
          .select()
          .single();
        if (updated.error && isMissingDealNumbersColumn(updated.error) && 'deal_numbers' in updates) {
          const withoutNumbers = Object.assign({}, updates);
          delete withoutNumbers.deal_numbers;
          if (Object.keys(withoutNumbers).length === 0) {
            return json(200, { deal: { id, deal_numbers: {} } });
          }
          updated = await supabase
            .from('deals')
            .update(withoutNumbers)
            .eq('id', id)
            .eq('memberstack_id', memberId)
            .select()
            .single();
        }

        if (updated.error) throw updated.error;
        if (!updated.data) return json(404, { error: 'Deal not found' });
        return json(200, { deal: Object.assign({}, updated.data, { deal_numbers: presentDealNumbers(updated.data) }) });
      }

      if (action === 'link_contact') {
        const { deal_id, contact_id, role } = payload;
        if (!deal_id || !contact_id) {
          return json(400, { error: 'deal_id and contact_id are required' });
        }

        // Verify both the deal and the contact actually belong to this member
        // before linking them — prevents cross-member linkage via guessed IDs.
        const [{ data: deal }, { data: contact }] = await Promise.all([
          supabase.from('deals').select('id').eq('id', deal_id).eq('memberstack_id', memberId).single(),
          supabase.from('contacts').select('id').eq('id', contact_id).eq('memberstack_id', memberId).single(),
        ]);
        if (!deal) return json(404, { error: 'Deal not found' });
        if (!contact) return json(404, { error: 'Contact not found' });

        // Upsert on the (deal_id, contact_id) pair -- a deal can have several
        // contacts, and re-linking one (e.g. to change their role) shouldn't
        // error just because the link already exists.
        const { data, error } = await supabase
          .from('deal_contacts')
          .upsert({ deal_id, contact_id, role: role || null }, { onConflict: 'deal_id,contact_id' })
          .select()
          .single();

        if (error) throw error;
        return json(201, { deal_contact: data });
      }

      if (action === 'unlink_contact') {
        const { deal_id, contact_id } = payload;
        if (!deal_id || !contact_id) {
          return json(400, { error: 'deal_id and contact_id are required' });
        }

        // Same ownership check as linking -- only the member who owns the
        // deal can remove a contact from it.
        const { data: deal } = await supabase
          .from('deals')
          .select('id')
          .eq('id', deal_id)
          .eq('memberstack_id', memberId)
          .single();
        if (!deal) return json(404, { error: 'Deal not found' });

        const { error } = await supabase
          .from('deal_contacts')
          .delete()
          .eq('deal_id', deal_id)
          .eq('contact_id', contact_id);

        if (error) throw error;
        return json(200, { success: true });
      }

      return json(400, { error: 'Unknown action' });
    }

    return json(405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('crm-deals error:', err);
    return json(500, { error: 'Internal server error' });
  }
};
