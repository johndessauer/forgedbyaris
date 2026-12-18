// Server-side ARIS Operator dispatch.
//
// The member id always comes from enforceMembership on the incoming event.
// A memberstack_id in the body is ignored. Property Search and Deal CRM
// run by calling the existing function handlers with that same bearer
// token, so daily and monthly caps, and the CRM's own ownership checks,
// stay where they already are. This module does not call FORGE Cast.
// email_self sends only to the signed-in member. SMS, mail, and email
// to anyone else are refused.

const operator = require('../../../assets/js/aris-operator');
const { json, preflight } = require('./http');

function readBody(event) {
  try { return JSON.parse(event.body || '{}'); }
  catch (err) { return null; }
}

function readJson(res) {
  let body = {};
  try { body = JSON.parse((res && res.body) || '{}'); }
  catch (err) { body = {}; }
  return { status: res ? res.statusCode : 500, body: body };
}

function authHeader(event) {
  const headers = (event && event.headers) || {};
  return headers.authorization || headers.Authorization || '';
}

function childEvent(event, method, query, body) {
  const headers = {};
  const auth = authHeader(event);
  if (auth) headers.authorization = auth;
  const clean = body ? Object.assign({}, body) : null;
  if (clean) {
    delete clean.memberstack_id;
    delete clean.memberId;
    delete clean.member_id;
    delete clean.email;
  }
  return {
    httpMethod: method,
    headers: headers,
    queryStringParameters: query || {},
    body: clean ? JSON.stringify(clean) : '',
  };
}

function defaultSendSelf(event, payload) {
  const handler = require('./aris-email-self-http').createHandler();
  return handler(childEvent(event, 'POST', null, payload));
}

async function runSearch(event, input, deps) {
  const parsed = operator.parseSearchRequest(input);
  if (!parsed.location) return { ok: false, error: 'Tell me a city, state, or ZIP to search.' };
  if (!parsed.leadTypes.length && !parsed.propertyTypes.length && parsed.equityMin == null && parsed.equityMax == null && parsed.priceMin == null && parsed.priceMax == null) {
    return { ok: false, error: 'Add a lead type, property type, price, or equity range so the search stays specific.' };
  }
  const query = operator.searchQueryParams(parsed);
  const res = readJson(await deps.invoke('property-search', childEvent(event, 'GET', query, null)));
  if (res.status === 429) return { ok: false, error: res.body.error || 'Property Search limit reached.' };
  if (res.status >= 400) return { ok: false, error: res.body.error || 'Property Search did not run.' };
  if (res.body.liveError) return { ok: false, error: res.body.liveError, link: res.body.link || '' };
  const priced = operator.applyPriceFilter(res.body.results || [], parsed.priceMin, parsed.priceMax);
  const results = priced.results;
  const link = operator.withFromAris(res.body.link || '');
  const payload = {
    results: results,
    total: res.body.total,
    demo: !!res.body.demo,
    priceApplied: priced.applied,
  };
  let detail = res.body.demo ? 'Preview rows, not a live purchase.' : 'Results are loaded in Property Search.';
  if (parsed.priceMin != null || parsed.priceMax != null) {
    if (priced.applied) detail += ' Price filter used the value on each record.';
    else detail += ' No sale price was on these records, so the price range was not applied to the list.';
  }
  if (parsed.equityMin != null) detail += ' Equity minimum ' + parsed.equityMin + '%.';
  const action = operator.actionCard({
    kind: 'search',
    title: operator.searchTitle(parsed, results.length),
    detail: detail,
    href: link,
    label: 'Open results',
    navigate: true,
    pageName: 'Property Search',
  });
  return {
    ok: true,
    operator: true,
    summary: action.title,
    note: 'Do not list owner names. The link is already on the action card.',
    count: results.length,
    total: res.body.total == null ? results.length : res.body.total,
    link: link,
    demo: !!res.body.demo,
    priceApplied: priced.applied,
    action: action,
    searchHandoff: operator.searchHandoff(parsed, payload),
  };
}

async function saveDeals(event, input, deps) {
  const deals = operator.normalizeDeals(input);
  if (!deals.length) return { ok: false, error: 'I need a property address before I can save it to Deal CRM.' };
  const saved = [];
  for (let i = 0; i < deals.length; i++) {
    const deal = deals[i];
    const created = readJson(await deps.invoke('crm-deals', childEvent(event, 'POST', null, {
      action: 'create',
      property_address: deal.property_address,
      deal_type: deal.deal_type,
      stage: deal.stage,
    })));
    if (created.status >= 400 || !created.body.deal) {
      return {
        ok: false,
        error: created.body.error || 'Deal CRM did not save that property.',
        saved: saved,
      };
    }
    const noteBits = ['Saved from ARIS.'];
    if (deal.leadLabel) noteBits.push('Lead type: ' + operator.redactVendors(deal.leadLabel) + '.');
    if (deal.equity != null && deal.equity !== '') noteBits.push('Equity note from the conversation: ' + deal.equity + '.');
    try {
      await deps.invoke('crm-notes', childEvent(event, 'POST', null, {
        deal_id: created.body.deal.id,
        body: operator.redactVendors(noteBits.join(' ')),
        created_by: 'aris',
      }));
    } catch (err) {
      // The deal row is already the member's. A note failure does not undo it.
    }
    saved.push({ id: created.body.deal.id, property_address: created.body.deal.property_address || deal.property_address });
  }
  const noun = saved.length === 1 ? 'deal' : 'deals';
  const action = operator.actionCard({
    kind: 'crm',
    title: 'Saved ' + saved.length + ' ' + noun + ' to Deal CRM',
    detail: saved.map(function (row) { return row.property_address; }).join('; '),
    href: operator.withFromAris('crm.html'),
    label: 'Open Deal CRM',
    navigate: true,
    pageName: 'Deal CRM',
  });
  return {
    ok: true,
    operator: true,
    summary: action.title,
    note: 'Saved on this member\'s CRM only. Nothing was emailed or texted.',
    saved: saved,
    action: action,
  };
}

function openAnalyzer(input) {
  const transfer = operator.analyzerTransfer(input);
  if (!Object.keys(transfer.fields).length) {
    return { ok: false, error: 'I need at least an address or a number before I open Deal Analyzer.' };
  }
  const action = operator.actionCard({
    kind: 'analyzer',
    title: 'Opened Deal Analyzer with numbers pre-filled',
    detail: 'Purchase price, rent, rehab, and any figures from this chat are on the form.',
    disclaimer: !!transfer.disclaimer,
    href: operator.withFromAris('deal-analyzer.html'),
    label: 'Open Deal Analyzer',
    navigate: true,
    pageName: 'Deal Analyzer',
  });
  return {
    ok: true,
    operator: true,
    summary: action.title,
    note: transfer.disclaimer ? transfer.disclaimer + ' Do not name a data vendor or send the member to an outside site.' : 'Numbers came from this chat. No new comp lookup was run.',
    disclaimer: transfer.disclaimer || '',
    transfer: transfer,
    action: action,
  };
}

function loiNote(profile, usedName) {
  const names = (profile.entities || []).map(function (row) { return row && row.entity_name; }).filter(Boolean);
  const tail = ' Do not say the LOI was emailed, texted, or mailed. The member can download the PDF or save it on the deal.';
  if (!profile.loaded) {
    return 'The saved buying entity could not be loaded. Do not invent an address, signer, or phone.' + tail;
  }
  if (!names.length) {
    return 'No buying entity is saved yet. The draft points the member to Profile → My Entities.' + tail;
  }
  return 'Saved entities: ' + names.join(', ') + '. This draft used ' + (usedName || 'the buyer name in the draft') + '.' + tail;
}

async function prepLoi(input, deps, memberId) {
  if (!input || !(input.address || input.property_address)) {
    return { ok: false, error: 'I need a property address before I draft an LOI.' };
  }
  const profile = await deps.loadEntities(memberId);
  const drafted = operator.resolveLoiBuyer(Object.assign({}, input, { buyerProfile: profile }));
  const document = operator.loiDraft(Object.assign({}, input, {
    entity: drafted.entity,
    entityStatus: drafted.entityStatus,
  }));
  const address = (input.address || input.property_address);
  const action = operator.actionCard({
    kind: 'loi',
    title: 'LOI draft ready',
    detail: 'Draft for ' + address + ' is in this chat. Nothing was sent.',
    disclaimer: /FORGE Cast/.test(document),
    href: '',
    label: '',
    navigate: false,
  });
  const savedEntities = (profile.entities || []).map(function (row) {
    return { name: row.entity_name, is_default: !!row.is_default };
  });
  return {
    ok: true,
    operator: true,
    summary: 'LOI draft is in the chat. It was not sent.',
    note: loiNote(profile, drafted.entity && drafted.entity.entity_name),
    document: document,
    savedEntities: savedEntities,
    buyerEntity: drafted.entity ? drafted.entity.entity_name : '',
    disclaimer: action.disclaimer,
    action: action,
  };
}

async function emailSelf(event, input, deps) {
  const mail = require('../../../assets/js/aris-email-self');
  const validated = mail.validatePayload(input);
  if (validated.error) return { ok: false, operator: true, error: validated.error };
  let sent;
  try {
    sent = readJson(await deps.sendSelf(event, validated.payload));
  } catch (err) {
    sent = { status: 503, body: { error: 'ARIS could not email you. Nothing was sent.' } };
  }
  const failure = sent.status >= 400 || !sent.body.ok;
  const action = operator.actionCard({
    kind: 'email',
    title: failure ? 'Email did not send' : 'Emailed to you',
    detail: failure
      ? (sent.body.error || 'Nothing was sent.')
      : ('Sent to ' + (sent.body.to || 'your account email') + '.'),
    disclaimer: !!(sent.body && sent.body.disclaimer),
    href: '',
    label: '',
    navigate: false,
  });
  if (failure) {
    return {
      ok: false,
      operator: true,
      error: sent.body.error || 'ARIS could not email you. Nothing was sent.',
      code: sent.body.code || '',
      document: validated.payload.text,
      action: action,
    };
  }
  return {
    ok: true,
    operator: true,
    emailed: true,
    to: sent.body.to || '',
    summary: 'Emailed to you at ' + (sent.body.to || 'your account email') + '.',
    note: 'Sent only to this member. Do not say it went to a seller, broker, or anyone else.',
    document: validated.payload.text,
    disclaimer: action.disclaimer,
    action: action,
  };
}

function navigate(input) {
  const src = Object.assign({}, input || {});
  delete src.from;
  const built = operator.buildNavigation(src.page, src);
  if (built.error) return { ok: false, error: built.error };
  const href = operator.withFromAris(built.href);
  const action = operator.actionCard({
    kind: 'navigate',
    title: 'Opening ' + built.name,
    detail: 'The page opens with the context from this request.',
    href: href,
    label: 'Go to ' + built.name,
    navigate: true,
    pageName: built.name,
  });
  return {
    ok: true,
    operator: true,
    summary: action.title,
    link: href,
    action: action,
  };
}

async function dispatch(event, deps) {
  if (!event || event.httpMethod === 'OPTIONS') return preflight();
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  let access;
  try {
    const gate = await deps.enforceMembership(event);
    if (gate && gate.response) return gate.response;
    access = gate && gate.access;
  } catch (err) {
    const status = err && err.statusCode ? err.statusCode : 401;
    return json(status, { error: err.message || 'Please log in again.' });
  }
  if (!access || !access.memberId) return json(401, { error: 'Please log in again.' });

  const body = readBody(event);
  if (!body) return json(400, { error: 'Invalid JSON body' });
  const tool = String(body.tool || body.action || '').trim();
  const input = body.input && typeof body.input === 'object' ? body.input : body;

  if (operator.wantsOutbound(input, tool) || operator.isBlockedTool(tool)) {
    return json(200, operator.refusalFor(tool, input));
  }

  let result;
  if (tool === 'run_property_search') result = await runSearch(event, input, deps);
  else if (tool === 'save_deals') result = await saveDeals(event, input, deps);
  else if (tool === 'open_deal_analyzer') result = openAnalyzer(input);
  else if (tool === 'prep_loi') result = await prepLoi(input, deps, access.memberId);
  else if (tool === 'navigate_forge') result = navigate(input);
  else if (tool === 'email_self') result = await emailSelf(event, input, deps);
  else return json(400, { error: 'Unknown operator tool.' });

  return json(200, result);
}

async function defaultLoadEntities(memberId) {
  if (!memberId || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { loaded: false, entities: [] };
  }
  try {
    const { supabase } = require('./supabase-client');
    const { data, error } = await supabase
      .from('member_entities')
      .select('id, entity_name, entity_type, street_address, city, state, zip, signer_name, signer_title, contact_email, contact_phone, state_of_formation, is_default')
      .eq('memberstack_id', memberId)
      .order('is_default', { ascending: false })
      .order('entity_name', { ascending: true });
    if (error) return { loaded: false, entities: [] };
    return { loaded: true, entities: data || [] };
  } catch (err) {
    return { loaded: false, entities: [] };
  }
}

function defaultInvoke(name, event) {
  if (name === 'property-search') return require('../property-search').handler(event);
  if (name === 'crm-deals') return require('../crm-deals').handler(event);
  if (name === 'crm-notes') return require('../crm-notes').handler(event);
  return Promise.resolve({ statusCode: 400, body: JSON.stringify({ error: 'Unknown service' }) });
}

function createHandler(deps) {
  const options = deps || {};
  const invoke = options.invoke || defaultInvoke;
  const enforce = options.enforceMembership || function (event) {
    return require('./membership').enforceMembership(event);
  };
  const loadEntities = options.loadEntities || defaultLoadEntities;
  const sendSelf = options.sendSelf || defaultSendSelf;
  return function handler(event) {
    return dispatch(event, {
      invoke: invoke,
      enforceMembership: enforce,
      loadEntities: loadEntities,
      sendSelf: sendSelf,
    });
  };
}

module.exports = {
  createHandler: createHandler,
  dispatch: dispatch,
  childEvent: childEvent,
};
