// Buying entities: validation, member isolation, the default flag,
// the profile page, and ARIS LOI auto-fill.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const entities = require('../assets/js/member-entities');
const operator = require('../assets/js/aris-operator');
const pdf = require('../assets/js/aris-doc-pdf');
const { createHandler } = require('../netlify/functions/_Lib/aris-operator-dispatch');

const ROOT = path.join(__dirname, '..');

const SAMPLE = {
  entity_name: '  Dessauer Holdings LLC ',
  entity_type: 'LLC',
  street_address: '100 N Michigan St',
  city: 'South Bend',
  state: 'in',
  zip: '46601',
  signer_name: 'John Dessauer',
  signer_title: 'Managing Member',
  contact_email: 'John@Dessauer.Example',
  contact_phone: '(574) 555-0148',
  state_of_formation: 'in',
  is_default: true,
};

function fieldsOf(extra) {
  const validated = entities.validateEntity(Object.assign({}, SAMPLE, extra || {}));
  assert.equal(validated.error, undefined);
  return validated.fields;
}

test('entity validation accepts a complete buyer profile and rejects bad fields', () => {
  const ok = entities.validateEntity(SAMPLE);
  assert.equal(ok.error, undefined);
  assert.equal(ok.fields.entity_name, 'Dessauer Holdings LLC');
  assert.equal(ok.fields.entity_type, 'LLC');
  assert.equal(ok.fields.state, 'IN');
  assert.equal(ok.fields.state_of_formation, 'IN');
  assert.equal(ok.fields.contact_email, 'john@dessauer.example');
  assert.equal(ok.fields.contact_phone, '(574) 555-0148');
  assert.equal(ok.fields.is_default, true);
  assert.equal(entities.validateEntity(Object.assign({}, SAMPLE, { state_of_formation: '' })).fields.state_of_formation, null);

  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { entity_name: '  ' })).error, /Entity name/);
  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { entity_type: 'Partnership' })).error, /Entity type/);
  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { street_address: '' })).error, /Mailing address/);
  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { state: 'Indiana' })).error, /2-letter/);
  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { zip: '466' })).error, /ZIP/);
  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { signer_title: '' })).error, /Signer/);
  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { contact_email: 'not-an-email' })).error, /email/);
  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { contact_phone: '555-0100' })).error, /phone/);
  assert.match(entities.validateEntity(Object.assign({}, SAMPLE, { state_of_formation: 'Indiana' })).error, /formation/);
  assert.deepEqual(entities.ENTITY_TYPES, ['LLC', 'Trust', 'Corporation', 'LP', 'Individual', 'Other']);
});

test('the profile page renders My Entities and does not put a phone in the footer', () => {
  const profile = fs.readFileSync(path.join(ROOT, 'profile.html'), 'utf8');
  assert.match(profile, /id="entities-section"/);
  assert.match(profile, /My Entities/);
  assert.match(profile, /\/assets\/js\/member-entities\.js/);
  assert.match(profile, /id="entity-name"/);
  assert.match(profile, /id="entity-type"/);
  assert.match(profile, /id="entity-street"/);
  assert.match(profile, /id="entity-phone"/);
  assert.match(profile, /id="entity-is-default"/);
  assert.match(profile, /ForgeMemberEntities\.renderEntityList/);
  assert.match(profile, /\/api\/member-entities/);
  assert.equal(profile.includes('memberstack_id'), false);
  const footer = profile.slice(profile.lastIndexOf('The Dessauer Group'));
  assert.equal(/\(\d{3}\)/.test(footer), false);
  assert.equal(/tel:/.test(profile), false);

  const html = entities.renderEntityList([
    Object.assign({ id: 'ent-1' }, fieldsOf(), { is_default: true }),
    Object.assign({ id: 'ent-2' }, fieldsOf({
      entity_name: '<script>alert(1)</script> LP',
      entity_type: 'LP',
      is_default: false,
    })),
  ]);
  assert.match(html, /Dessauer Holdings LLC/);
  assert.match(html, /class="entity-default">Default/);
  assert.match(html, /100 N Michigan St, South Bend, IN 46601/);
  assert.match(html, /John Dessauer, Managing Member/);
  assert.match(html, /john@dessauer\.example/);
  assert.match(html, /\(574\) 555-0148/);
  assert.match(html, /data-entity-id="ent-2"/);
  assert.match(html, /Set as default/);
  assert.equal(html.includes('<script>'), false);
  assert.match(html, /&lt;script&gt;/);
  const empty = entities.renderEntityList([]);
  assert.match(empty, /id="entity-empty"/);
  assert.match(empty, /No buying entities yet/);
});

test('member id comes from the token, defaults switch, and another member stays untouched', async () => {
  const state = { seq: 0, rows: [] };
  const mine = loadHandler(state, { access: { memberId: 'mem_1' } });
  const other = loadHandler(state, { access: { memberId: 'mem_2' } });
  const signedOut = loadHandler(state, null);

  const denied = await signedOut({ httpMethod: 'GET', queryStringParameters: {} });
  assert.equal(denied.statusCode, 401);

  const bad = await post(mine, { action: 'create', entity_name: 'Nope LLC', entity_type: 'LLC' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Mailing address/);

  const first = await post(mine, Object.assign({ action: 'create', memberstack_id: 'mem_other' }, SAMPLE, { is_default: false }));
  assert.equal(first.status, 201);
  assert.equal(first.body.entity.memberstack_id, 'mem_1');
  assert.equal(first.body.entity.is_default, true);
  assert.equal(first.body.entity.entity_name, 'Dessauer Holdings LLC');

  const second = await post(mine, Object.assign({ action: 'create' }, SAMPLE, {
    entity_name: 'Other Holdings LP',
    entity_type: 'LP',
    is_default: true,
  }));
  assert.equal(second.status, 201);
  assert.equal(second.body.entity.is_default, true);
  assert.equal(state.rows.filter((row) => row.memberstack_id === 'mem_1' && row.is_default).length, 1);
  assert.equal(state.rows.find((row) => row.entity_name === 'Dessauer Holdings LLC').is_default, false);

  const listed = await mine({ httpMethod: 'GET', queryStringParameters: { memberstack_id: 'mem_2' } });
  const listedBody = JSON.parse(listed.body);
  assert.deepEqual(listedBody.entities.map((row) => row.entity_name), ['Other Holdings LP', 'Dessauer Holdings LLC']);

  const switched = await post(mine, { action: 'set_default', id: first.body.entity.id, memberstack_id: 'mem_2' });
  assert.equal(switched.status, 200);
  assert.equal(switched.body.entity.is_default, true);
  assert.equal(state.rows.filter((row) => row.is_default).length, 1);
  assert.equal(state.rows.find((row) => row.id === second.body.entity.id).is_default, false);

  const stolen = await post(other, { action: 'update', id: first.body.entity.id, entity_name: 'Stolen LLC' });
  assert.equal(stolen.status, 404);
  assert.equal(state.rows.find((row) => row.id === first.body.entity.id).entity_name, 'Dessauer Holdings LLC');

  const theirOwn = await post(other, Object.assign({ action: 'create' }, SAMPLE, { entity_name: 'Other Member Trust', entity_type: 'Trust' }));
  assert.equal(theirOwn.status, 201);
  assert.equal(theirOwn.body.entity.memberstack_id, 'mem_2');

  const mineAfter = JSON.parse((await mine({ httpMethod: 'GET' })).body);
  assert.equal(mineAfter.entities.some((row) => row.entity_name === 'Other Member Trust'), false);
  assert.equal(mineAfter.entities.length, 2);

  const removed = await post(mine, { action: 'delete', id: first.body.entity.id, memberstack_id: 'mem_2' });
  assert.equal(removed.status, 200);
  assert.equal(state.rows.some((row) => row.id === first.body.entity.id), false);
  assert.equal(state.rows.find((row) => row.id === second.body.entity.id).is_default, true);
  assert.equal(state.rows.find((row) => row.entity_name === 'Other Member Trust').is_default, true);

  const crossDelete = await post(mine, { action: 'delete', id: theirOwn.body.entity.id });
  assert.equal(crossDelete.status, 404);
  assert.equal(state.rows.some((row) => row.id === theirOwn.body.entity.id), true);
});

test('LOI prep fills the default entity, a named entity, or a profile note', async () => {
  const saved = [
    Object.assign({ id: 'a', memberstack_id: 'mem_from_token' }, fieldsOf(), { is_default: true }),
    Object.assign({ id: 'b', memberstack_id: 'mem_from_token' }, fieldsOf({
      entity_name: 'River Trust',
      entity_type: 'Trust',
      signer_name: 'Ada Stone',
      signer_title: 'Trustee',
      contact_email: 'ada@river.example',
      contact_phone: '5745550199',
      street_address: '8 River Rd',
      is_default: false,
    })),
    Object.assign({ id: 'c', memberstack_id: 'mem_other' }, fieldsOf({ entity_name: 'Not Their LLC' })),
  ];
  const seen = [];
  const handler = createHandler({
    enforceMembership: (event) => {
      const auth = (event.headers || {}).authorization || '';
      if (!/^Bearer\s+\S+/.test(auth)) {
        return { response: { statusCode: 401, body: JSON.stringify({ error: 'Please log in again.' }) } };
      }
      return { access: { memberId: 'mem_from_token', active: true } };
    },
    loadEntities: async (memberId) => {
      seen.push(memberId);
      return { loaded: true, entities: saved.filter((row) => row.memberstack_id === memberId) };
    },
    invoke: async () => { throw new Error('LOI prep must not call another service'); },
  });

  const filled = await call(handler, {
    tool: 'prep_loi',
    memberstack_id: 'mem_other',
    input: { address: '500 Ferry St', purchase_price: 180000, buyer: 'Someone Else' },
  });
  assert.equal(filled.status, 200);
  assert.equal(filled.body.buyerEntity, 'Dessauer Holdings LLC');
  assert.deepEqual(seen, ['mem_from_token']);
  assert.equal(pdf.isDocument(filled.body.document), true);
  assert.match(filled.body.document, /Buyer: Dessauer Holdings LLC \(LLC\)/);
  assert.match(filled.body.document, /100 N Michigan St, South Bend, IN 46601/);
  assert.match(filled.body.document, /Signer: John Dessauer, Managing Member/);
  assert.match(filled.body.document, /john@dessauer\.example/);
  assert.match(filled.body.document, /\(574\) 555-0148/);
  assert.match(filled.body.document, /State of formation: IN/);
  assert.match(filled.body.document, /Profile → My Entities/);
  assert.equal(filled.body.document.includes('Someone Else'), false);
  assert.equal(filled.body.document.includes('Not Their LLC'), false);
  assert.match(filled.body.note, /Saved entities: Dessauer Holdings LLC, River Trust/);
  assert.equal(filled.body.savedEntities.length, 2);

  const named = await call(handler, {
    tool: 'prep_loi',
    input: { address: '500 Ferry St', entity_name: 'River Trust', purchase_price: 180000 },
  });
  assert.equal(named.body.buyerEntity, 'River Trust');
  assert.match(named.body.document, /Buyer: River Trust \(Trust\)/);
  assert.match(named.body.document, /Ada Stone, Trustee/);
  assert.match(named.body.document, /ada@river\.example/);
  assert.match(named.body.document, /\(574\) 555-0199/);
  assert.equal(named.body.document.includes('Dessauer Holdings LLC'), false);

  const emptyHandler = createHandler({
    enforceMembership: async () => ({ access: { memberId: 'mem_from_token', active: true } }),
    loadEntities: async () => ({ loaded: true, entities: [] }),
    invoke: async () => { throw new Error('unused'); },
  });
  const missing = await call(emptyHandler, {
    tool: 'prep_loi',
    input: { address: '500 Ferry St', buyer: 'Alex Investor', purchase_price: 180000, arv: 260000 },
  });
  assert.equal(pdf.isDocument(missing.body.document), true);
  assert.match(missing.body.document, /^LOI Prep — 500 Ferry St/);
  assert.match(missing.body.document, /Buyer: Alex Investor/);
  assert.match(missing.body.document, /Profile → My Entities/);
  assert.match(missing.body.document, /No buying entity is saved/);
  assert.match(missing.body.document, /FORGE Cast/);
  assert.equal(/\b\d{3}[-.)]\s*\d{3}[-.)]\s*\d{4}\b/.test(missing.body.document), false);
  assert.equal(/kingdom\s*320/i.test(missing.body.document), false);
  assert.match(missing.body.note, /Profile → My Entities/);

  const direct = operator.loiDraft({
    address: '9 Pine',
    entity: fieldsOf(),
    entityStatus: 'filled',
  });
  assert.match(direct, /Buyer: Dessauer Holdings LLC \(LLC\)/);
  assert.match(operator.loiDraft({ address: '9 Pine', entityStatus: 'missing', buyer: 'Buyer' }), /Profile → My Entities/);
});

test('the migration is idempotent and the function ignores a client member id', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'sql/migrations/add-member-entities.sql'), 'utf8');
  assert.match(sql, /create table if not exists public\.member_entities/i);
  assert.match(sql, /member_entities_one_default_idx/);
  assert.match(sql, /member_entities_member_idx/);
  assert.match(sql, /member_entities_type_check/);
  assert.match(sql, /'LLC'/);
  assert.match(sql, /'Trust'/);
  assert.match(sql, /'Corporation'/);
  assert.match(sql, /'Individual'/);
  assert.match(sql, /is_default/);
  assert.match(sql, /state_of_formation/);
  assert.match(sql, /begin;/);
  assert.match(sql, /commit;/);
  assert.match(sql, /Run this in the Supabase SQL editor/);
  assert.equal(/drop\s+table/i.test(sql), false);
  assert.equal(/delete\s+from/i.test(sql), false);

  const fn = fs.readFileSync(path.join(ROOT, 'netlify/functions/member-entities.js'), 'utf8');
  assert.match(fn, /enforceMembership/);
  assert.match(fn, /gate\.access\.memberId/);
  assert.equal(/payload\.memberstack_id/.test(fn), false);
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  assert.match(toml, /from = "\/api\/member-entities"/);
  const prompt = fs.readFileSync(path.join(ROOT, 'netlify/edge-functions/aris-stream.js'), 'utf8');
  assert.match(prompt, /member_entities\?memberstack_id=eq\./);
  assert.match(prompt, /BUYER ENTITIES/);
  assert.match(prompt, /Never copy that phone into a FORGE footer/);
});

function post(handler, body) {
  return handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer tok' },
    body: JSON.stringify(body),
  }).then((res) => ({ status: res.statusCode, body: JSON.parse(res.body) }));
}

function call(handler, body) {
  return handler({
    httpMethod: 'POST',
    headers: { authorization: 'Bearer tok' },
    body: JSON.stringify(body),
  }).then((res) => ({ status: res.statusCode, body: JSON.parse(res.body) }));
}

function loadHandler(state, gate) {
  const memPath = require.resolve('../netlify/functions/_Lib/membership');
  const sbPath = require.resolve('../netlify/functions/_Lib/supabase-client');
  const stubs = {
    [memPath]: {
      enforceMembership: async () => gate || ({ response: { statusCode: 401, body: JSON.stringify({ error: 'Please log in again.' }) } }),
    },
    [sbPath]: { supabase: fakeSupabase(state) },
  };
  const orig = Module._load;
  Module._load = function (request, parent, isMain) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
    return orig.apply(this, arguments);
  };
  try {
    const resolved = require.resolve('../netlify/functions/member-entities');
    delete require.cache[resolved];
    return require('../netlify/functions/member-entities').handler;
  } finally {
    Module._load = orig;
  }
}

function fakeSupabase(state) {
  return {
    from() {
      const ctx = { filters: [], orders: [], op: 'select', payload: null };
      const builder = {
        select() { return builder; },
        eq(col, val) { ctx.filters.push({ op: 'eq', col, val }); return builder; },
        order(col, opts) { ctx.orders.push({ col, ascending: !(opts && opts.ascending === false) }); return builder; },
        insert(row) { ctx.op = 'insert'; ctx.payload = row; return builder; },
        update(row) { ctx.op = 'update'; ctx.payload = row; return builder; },
        delete() { ctx.op = 'delete'; return builder; },
        maybeSingle() { return Promise.resolve(builder._finish(true)); },
        single() { return Promise.resolve(builder._finish(true)); },
        then(resolve, reject) {
          try { resolve(builder._finish(false)); }
          catch (err) { reject(err); }
        },
        _match(row) {
          return ctx.filters.every((filter) => filter.op === 'eq' ? row[filter.col] === filter.val : row[filter.col] !== filter.val);
        },
        _rows() {
          const rows = state.rows.filter((row) => builder._match(row));
          for (let i = ctx.orders.length - 1; i >= 0; i -= 1) {
            const spec = ctx.orders[i];
            const dir = spec.ascending ? 1 : -1;
            rows.sort((a, b) => {
              if (a[spec.col] === b[spec.col]) return 0;
              return (a[spec.col] < b[spec.col] ? -1 : 1) * dir;
            });
          }
          return rows;
        },
        _finish(one) {
          if (ctx.op === 'insert') {
            const row = Object.assign({ id: 'ent-' + (++state.seq) }, ctx.payload);
            state.rows.push(row);
            return { data: Object.assign({}, row), error: null };
          }
          if (ctx.op === 'update') {
            const rows = builder._rows();
            rows.forEach((row) => Object.assign(row, ctx.payload));
            if (one) return { data: rows[0] ? Object.assign({}, rows[0]) : null, error: null };
            return { data: rows.map((row) => Object.assign({}, row)), error: null };
          }
          if (ctx.op === 'delete') {
            const rows = builder._rows();
            state.rows = state.rows.filter((row) => rows.indexOf(row) === -1);
            if (one) return { data: rows[0] ? Object.assign({}, rows[0]) : null, error: null };
            return { data: rows.map((row) => Object.assign({}, row)), error: null };
          }
          const rows = builder._rows().map((row) => Object.assign({}, row));
          if (one) return { data: rows[0] || null, error: null };
          return { data: rows, error: null };
        },
      };
      return builder;
    },
  };
}
