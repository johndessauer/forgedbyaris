// netlify/functions/member-entities.js
//
// Buying entities for LOIs and deal documents (Profile → My Entities).
// Every request must carry a valid Memberstack Bearer token.
// All reads and writes are scoped to the verified member ID. A client
// cannot read or write another member's entity by supplying a different ID.
//
// Routes:
//   GET                                          -> list this member's entities
//   POST { action: 'create', ...fields }
//   POST { action: 'update', id, ...fields }
//   POST { action: 'delete', id }
//   POST { action: 'set_default', id }

const { enforceMembership } = require('./_Lib/membership');
const { supabase } = require('./_Lib/supabase-client');
const { json, preflight } = require('./_Lib/http');
const entities = require('../../assets/js/member-entities');

const COLUMNS = 'id, memberstack_id, entity_name, entity_type, street_address, city, state, zip, signer_name, signer_title, contact_email, contact_phone, state_of_formation, is_default, created_at, updated_at';

function readBody(event) {
  try { return JSON.parse(event.body || '{}'); }
  catch (err) { return null; }
}

function stripMemberIds(payload) {
  const copy = Object.assign({}, payload || {});
  delete copy.memberstack_id;
  delete copy.memberId;
  delete copy.member_id;
  delete copy.email;
  return copy;
}

async function listForMember(memberId) {
  const { data, error } = await supabase
    .from('member_entities')
    .select(COLUMNS)
    .eq('memberstack_id', memberId)
    .order('is_default', { ascending: false })
    .order('entity_name', { ascending: true });
  if (error) throw error;
  return data || [];
}

async function clearDefaults(memberId) {
  const { error } = await supabase
    .from('member_entities')
    .update({ is_default: false, updated_at: new Date().toISOString() })
    .eq('memberstack_id', memberId)
    .eq('is_default', true);
  if (error) throw error;
}

async function loadOwned(id, memberId) {
  const { data, error } = await supabase
    .from('member_entities')
    .select(COLUMNS)
    .eq('id', id)
    .eq('memberstack_id', memberId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

exports.handler = async function (event) {
  if (event.httpMethod === 'OPTIONS') return preflight();

  const gate = await enforceMembership(event);
  if (gate.response) return gate.response;
  const memberId = gate.access.memberId;

  try {
    if (event.httpMethod === 'GET') {
      const rows = await listForMember(memberId);
      return json(200, { entities: rows });
    }

    if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

    const payload = readBody(event);
    if (!payload) return json(400, { error: 'Invalid JSON body' });
    const body = stripMemberIds(payload);
    const action = body.action;

    if (action === 'create') {
      const validated = entities.validateEntity(body);
      if (validated.error) return json(400, { error: validated.error });
      const existing = await listForMember(memberId);
      if (existing.length >= entities.MAX_ENTITIES) {
        return json(400, { error: 'You can save up to 12 buying entities.' });
      }
      const makeDefault = validated.fields.is_default || existing.length === 0;
      if (makeDefault) await clearDefaults(memberId);
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('member_entities')
        .insert(Object.assign({}, validated.fields, {
          memberstack_id: memberId,
          is_default: makeDefault,
          created_at: now,
          updated_at: now,
        }))
        .select(COLUMNS)
        .single();
      if (error) throw error;
      return json(201, { entity: data });
    }

    if (action === 'update') {
      if (!body.id) return json(400, { error: 'id is required' });
      const current = await loadOwned(body.id, memberId);
      if (!current) return json(404, { error: 'Entity not found' });
      const merged = Object.assign({}, current, body, { is_default: body.is_default != null ? body.is_default : current.is_default });
      const validated = entities.validateEntity(merged);
      if (validated.error) return json(400, { error: validated.error });
      const makeDefault = !!validated.fields.is_default;
      let promoteId = '';
      if (makeDefault && !current.is_default) await clearDefaults(memberId);
      if (!makeDefault && current.is_default) {
        const others = (await listForMember(memberId)).filter(function (row) { return row.id !== current.id; });
        if (!others.length) return json(400, { error: 'Choose another entity as the default first.' });
        promoteId = others[0].id;
      }
      const { data, error } = await supabase
        .from('member_entities')
        .update(Object.assign({}, validated.fields, {
          is_default: makeDefault,
          updated_at: new Date().toISOString(),
        }))
        .eq('id', current.id)
        .eq('memberstack_id', memberId)
        .select(COLUMNS)
        .single();
      if (error) throw error;
      if (!data) return json(404, { error: 'Entity not found' });
      if (promoteId) {
        await supabase
          .from('member_entities')
          .update({ is_default: true, updated_at: new Date().toISOString() })
          .eq('id', promoteId)
          .eq('memberstack_id', memberId);
      }
      return json(200, { entity: data });
    }

    if (action === 'set_default') {
      if (!body.id) return json(400, { error: 'id is required' });
      const current = await loadOwned(body.id, memberId);
      if (!current) return json(404, { error: 'Entity not found' });
      if (!current.is_default) {
        await clearDefaults(memberId);
        const { data, error } = await supabase
          .from('member_entities')
          .update({ is_default: true, updated_at: new Date().toISOString() })
          .eq('id', current.id)
          .eq('memberstack_id', memberId)
          .select(COLUMNS)
          .single();
        if (error) throw error;
        if (!data) return json(404, { error: 'Entity not found' });
        return json(200, { entity: data });
      }
      return json(200, { entity: current });
    }

    if (action === 'delete') {
      if (!body.id) return json(400, { error: 'id is required' });
      const current = await loadOwned(body.id, memberId);
      if (!current) return json(404, { error: 'Entity not found' });
      const { error } = await supabase
        .from('member_entities')
        .delete()
        .eq('id', current.id)
        .eq('memberstack_id', memberId);
      if (error) throw error;
      if (current.is_default) {
        const rest = await listForMember(memberId);
        if (rest.length) {
          await supabase
            .from('member_entities')
            .update({ is_default: true, updated_at: new Date().toISOString() })
            .eq('id', rest[0].id)
            .eq('memberstack_id', memberId);
        }
      }
      return json(200, { deleted: current.id });
    }

    return json(400, { error: 'Unknown action' });
  } catch (err) {
    console.error('member-entities error:', err);
    return json(500, { error: 'Server error' });
  }
};
