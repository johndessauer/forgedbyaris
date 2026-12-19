// netlify/functions/property-search.js
//
// Property Search backend — PropertyRadar-backed motivated-seller lead finder.
//
// Real-data mode requires PROPERTYRADAR_API_KEY as a Netlify environment
// variable (set on the paid-tier account). Until that key is set, every
// search request falls back to a small, clearly-labeled demo dataset
// (`demo: true` in the response) so the page renders and is clickable
// end-to-end before the key is configured.
//
// Count, search, record mapping, demo fallback, and spend-cap checks live
// in _Lib/property-search-core.js so the MCP connector uses the same path.
//
// Routes:
//   GET  ?action=search&location=&plays=&ptypes=&pmode=&match=&emin=&emax=&start=
//        -> { results: [...], total, demo }   Purchase=1, page of 25, spend-capped
//   GET  ?action=count&location=&plays=&ptypes=&pmode=&match=&emin=&emax=
//        -> { count, link, demo, leadTypes }  Purchase=0, no records, no cap charge
//   GET  ?action=list
//        -> { leads: [...] }  (this member's saved leads)
//   POST { action: 'save', leadId, address, playId, lat, lng, owner, equity }
//        -> { saved: true }
//   POST { action: 'delete', id }
//        -> { deleted: true }

const { enforceMembership } = require('./_Lib/membership');
const { supabase } = require('./_Lib/supabase-client');
const { json, preflight } = require('./_Lib/http');
const { compileSearch, labelFor } = require('./_Lib/lead-criteria');
const loanRecords = require('./_Lib/loan-records');
const core = require('./_Lib/property-search-core');

function searchParams(params) {
  return core.searchParams(params);
}

exports.mapRadarRecord = core.mapRadarRecord;
exports.PROPERTYRADAR_FIELDS = core.PROPERTYRADAR_FIELDS;
exports.searchCaps = core.searchCaps;
exports.previewCount = core.previewCount;
exports.publicCount = core.publicCount;
exports.handler = async function (event, context) {
  if (event.httpMethod === 'OPTIONS') return preflight();

  const gate = await enforceMembership(event);
  if (gate.response) return gate.response;
  const memberId = gate.access.memberId;

  try {
    if (event.httpMethod === 'GET') {
      const params = event.queryStringParameters || {};
      const action = params.action;

      if (action === 'search' || action === 'count') {
        const compiled = compileSearch(searchParams(params));
        if (compiled.error) return json(compiled.status || 400, { error: compiled.error });
        const start = Math.max(0, parseInt(params.start, 10) || 0);

        if (action === 'count') {
          const preview = await core.previewCount(params);
          if (!preview.ok) return json(preview.status || 400, { error: preview.error });
          return json(200, core.publicCount(preview));
        }

        const searched = await core.runWebSearch(memberId, params, start);
        if (!searched.ok) return json(searched.status || 500, { error: searched.error });
        const body = {
          results: searched.results,
          total: searched.total,
          demo: searched.demo,
          link: searched.link,
        };
        if (searched.liveError) body.liveError = searched.liveError;
        return json(200, body);
      }

      if (action === 'list') {
        const { data, error } = await supabase
          .from('property_search_saves')
          .select('*')
          .eq('memberstack_id', memberId)
          .order('created_at', { ascending: false });
        if (error) throw error;
        return json(200, { leads: data || [] });
      }

      return json(400, { error: 'Unknown action' });
    }

    if (event.httpMethod === 'POST') {
      const payload = JSON.parse(event.body || '{}');

      if (payload.action === 'save') {
        const { leadId, address, playIds, lat, lng, owner, equity, details } = payload;
        if (!leadId) return json(400, { error: 'leadId is required' });
        const savedDetails = Object.assign({}, details || {});
        if (payload.ownerFirstName) savedDetails.ownerFirstName = payload.ownerFirstName;
        if (payload.ownerLastName) savedDetails.ownerLastName = payload.ownerLastName;
        if (Object.prototype.hasOwnProperty.call(savedDetails, 'loans')) {
          savedDetails.loans = loanRecords.loansFromStored(savedDetails.loans);
        }
        if (Object.prototype.hasOwnProperty.call(savedDetails, 'sample')) {
          savedDetails.sample = savedDetails.sample === true;
        }

        const playIdValue = Array.isArray(playIds) ? playIds.join(',') : (playIds || null);

        const { data, error } = await supabase
          .from('property_search_saves')
          .insert({
            memberstack_id: memberId,
            lead_id: leadId,
            address: address || null,
            play_id: playIdValue,
            lat: lat || null,
            lng: lng || null,
            owner: owner || null,
            equity: equity || null,
            details: Object.keys(savedDetails).length ? savedDetails : null,
          })
          .select()
          .single();
        if (error) throw error;
        return json(201, { saved: true, lead: data });
      }

      if (payload.action === 'delete') {
        const { id } = payload;
        if (!id) return json(400, { error: 'id is required' });
        const { error } = await supabase
          .from('property_search_saves')
          .delete()
          .eq('id', id)
          .eq('memberstack_id', memberId);
        if (error) throw error;
        return json(200, { deleted: true });
      }

      if (payload.action === 'send_to_crm') {
        const { id } = payload;
        if (!id) return json(400, { error: 'id is required' });

        const { data: saved, error: fetchError } = await supabase
          .from('property_search_saves')
          .select('*')
          .eq('id', id)
          .eq('memberstack_id', memberId)
          .maybeSingle();
        if (fetchError) throw fetchError;
        if (!saved) return json(404, { error: 'Saved lead not found' });

        if (saved.crm_deal_id) {
          return json(400, { error: 'This lead has already been sent to the CRM' });
        }

        const { data: crmDeal, error: crmError } = await supabase
          .from('deals')
          .insert({
            memberstack_id: memberId,
            property_address: saved.address,
            deal_type: 'wholesale',
            stage: 'New Lead',
          })
          .select()
          .single();
        if (crmError) throw crmError;

        if (saved.owner && saved.owner.trim() && saved.owner.trim().toLowerCase() !== 'unknown') {
          const { data: contact, error: contactError } = await supabase
            .from('contacts')
            .insert({
              memberstack_id: memberId,
              name: saved.owner.trim(),
              type: 'seller',
            })
            .select()
            .single();
          if (contactError) throw contactError;

          const { error: linkError } = await supabase
            .from('deal_contacts')
            .insert({ deal_id: crmDeal.id, contact_id: contact.id, role: 'seller' });
          if (linkError) throw linkError;
        }

        const tags = (saved.play_id || '').split(',').filter(Boolean).map(t => labelFor(t)).join(', ');

        const d = saved.details || {};
        const charParts = [];
        if (d.beds != null) charParts.push(`${d.beds} bd`);
        if (d.baths != null) charParts.push(`${d.baths} ba`);
        if (d.sqft != null) charParts.push(`${d.sqft} sqft`);
        if (d.yearBuilt != null) charParts.push(`built ${d.yearBuilt}`);
        if (d.propertyType) charParts.push(d.propertyType);
        const charsLine = charParts.length ? ` ${charParts.join(', ')}.` : '';
        const linkParts = [];
        if (d.mapUrl) linkParts.push(`Map: ${d.mapUrl}`);
        if (d.zillowUrl) linkParts.push(`Zillow: ${d.zillowUrl}`);
        const linksLine = linkParts.length ? ` ${linkParts.join(' | ')}` : '';

        const noteBody = `Sent from Property Search.${tags ? ` Lead type: ${tags}.` : ''}${saved.equity ? ` Est. equity: $${saved.equity}K.` : ''}${charsLine}${linksLine}`;
        const { error: noteError } = await supabase
          .from('notes')
          .insert({ memberstack_id: memberId, deal_id: crmDeal.id, body: noteBody, created_by: 'student' });
        if (noteError) throw noteError;

        const { error: updateError } = await supabase
          .from('property_search_saves')
          .update({ crm_deal_id: crmDeal.id })
          .eq('id', id)
          .eq('memberstack_id', memberId);
        if (updateError) throw updateError;

        return json(200, { crmDeal });
      }

      return json(400, { error: 'Unknown action' });
    }

    return json(405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('property-search error:', err);
    return json(500, { error: 'Server error' });
  }
};
