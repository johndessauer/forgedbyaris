// "Give me a PDF": ARIS writes a titled document, and the site always shows
// the Download PDF bar for it. Every ARIS message also gets a small PDF icon.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const pdf = require('../assets/js/aris-doc-pdf');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('PDF intent is detected from the member request', () => {
  for (const yes of [
    'give me a PDF', 'Turn this into a PDF', 'make that a pdf please', 'can you send me a PDF of that?',
    'I need a printable version', 'can I print this', 'put it in a PDF I can email', 'export the LOI as a PDF',
    'printer-friendly copy?', 'I want a hard copy',
  ]) assert.equal(pdf.wantsPdf(yes), true, yes);
  for (const no of [
    '', 'What cap rate should I use?', 'Walk me through the LOI', 'Do you read PDFs I upload?'.replace('Do you read', 'What about'),
    'x'.repeat(700) + ' pdf give me',
  ]) assert.equal(pdf.wantsPdf(no), false, no.slice(0, 40));
  assert.equal(pdf.wantsPdf(null), false);
});

test('the closing "Tap Download PDF" line never lands in the PDF', () => {
  const reply = 'Offer Summary \u2014 55 Oak St\n\n55 Oak St, Austin, TX 78701\n\nPRICING\n\n- Offer: $200,000\n\nTap Download PDF below this message to save it or send it.';
  assert.equal(pdf.stripHint(reply).includes('Tap Download'), false);
  const doc = pdf.parseDocument(reply);
  assert.equal(doc.title, 'Offer Summary \u2014 55 Oak St');
  assert.equal(doc.address, '55 Oak St, Austin, TX 78701');
  assert.equal(JSON.stringify(doc.blocks).includes('Tap Download'), false);
});

test('a short titled reply to a PDF request still exports with its own title', () => {
  const reply = 'Offer Summary \u2014 55 Oak St\n\nPRICING\n\n- Offer: $200,000\n- Close: 30 days\n\nTap Download PDF below this message to save it or send it.';
  assert.equal(pdf.isDocument(reply), false);
  assert.deepEqual(pdf.exportTitle(reply, true), { title: 'Offer Summary \u2014 55 Oak St', noTitle: false });
});

test('ordinary messages export as "ARIS \u2014 <first line>"', () => {
  assert.deepEqual(pdf.exportTitle('Sure thing. Here is how a cap rate works.', false), { title: 'ARIS \u2014 Sure thing. Here is how a cap rate works.', noTitle: true });
  assert.deepEqual(pdf.exportTitle('**Short answer:** yes.\n\nMore detail follows.', false).title, 'ARIS \u2014 Short answer: yes.');
  assert.equal(pdf.exportTitle('- first bullet\n- second', false).title, 'ARIS \u2014 first bullet');
  const long = pdf.exportTitle('A very long opening sentence that keeps going well past what fits in a title line for a PDF file name.', false).title;
  assert.ok(long.length <= 'ARIS \u2014 '.length + 60, long);
  assert.ok(long.endsWith('\u2026'));
  assert.equal(pdf.exportTitle('', false).title, 'ARIS \u2014 Message');
  // a real document keeps its own title
  assert.equal(pdf.exportTitle('LOI Prep \u2014 Cigar City Flats\n\nPRICING\n\n- a\n- b\n- c', false).title, 'LOI Prep \u2014 Cigar City Flats');
});

test('noTitle keeps the first line as body text', () => {
  const doc = pdf.parseDocument('Sure thing\n\nHere is the answer.', { noTitle: true });
  assert.equal(doc.hasTitle, false);
  assert.equal(doc.blocks.length >= 1, true);
  assert.ok(JSON.stringify(doc.blocks).includes('Sure thing'));
});

function fakeDom() {
  const mk = () => {
    const el = {
      children: [], attrs: {}, listeners: {}, className: '', disabled: false, title: '', innerHTML: '',
      classList: { add() {}, remove() {} },
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(t, f) { this.listeners[t] = f; },
      appendChild(c) { this.children.push(c); return c; },
      querySelector(sel) { return this.children.find((c) => sel === '.adp-icon' ? c.className === 'adp-icon' : false) || null; },
    };
    return el;
  };
  return { mk };
}

test('icon: one per message, accessible label, nothing for empty text', () => {
  const dom = fakeDom();
  const prevDoc = global.document;
  global.document = { getElementById: () => ({}), createElement: () => dom.mk(), head: { appendChild() {} }, body: { appendChild() {} } };
  try {
    const meta = dom.mk();
    const btn = pdf.attachIcon(meta, 'Hello there', {});
    assert.ok(btn);
    assert.equal(btn.attrs['aria-label'], 'Download this message as a PDF');
    assert.equal(btn.title, 'Download this message as a PDF');
    assert.equal(btn.attrs['type'], undefined);
    assert.equal(btn.type, 'button');
    assert.equal(pdf.attachIcon(meta, 'Hello again', {}), null, 'no duplicate');
    assert.equal(meta.children.length, 1);
    assert.equal(pdf.attachIcon(dom.mk(), '   ', {}), null);
    assert.equal(pdf.attachIcon(null, 'x', {}), null);
  } finally { global.document = prevDoc; }
});

test('pages pass the member request and the meta row to the PDF module', () => {
  for (const page of ['aris-coach.html', 'deal-analyzer.html']) {
    const html = read(page);
    assert.match(html, /ForgeArisDocPdf\.wantsPdf\(lastUserText\)/, page);
    assert.match(html, /ForgeArisDocPdf\.attachIcon\(metaEl, text, \{ requested \}\)/, page);
    assert.match(html, /ForgeArisDocPdf\.attach\(hostEl, text, \{ getToken: [^}]*requested \}\)/, page);
    assert.match(html, /row\.querySelector\('\.msg-meta'\)\)/, page);
  }
});

test('the PDF module still names no vendor and the icon has an accessible name', () => {
  const src = read('assets/js/aris-doc-pdf.js');
  const visible = src.replace(/rent\\s\?cast/gi, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.equal(/anthropic|claude|openai|elevenlabs|supabase|rentcast/i.test(visible), false);
  assert.match(src, /aria-label', 'Download this message as a PDF'/);
  assert.equal(src.includes('createRequire'), false);
});

async function loadEdge() {
  const edge = path.join(ROOT, 'netlify/edge-functions');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-edge-'));
  fs.mkdirSync(path.join(dir, 'lib'));
  fs.copyFileSync(path.join(edge, 'aris-stream.js'), path.join(dir, 'aris-stream.mjs'));
  for (const file of fs.readdirSync(path.join(edge, 'lib'))) {
    if (file.endsWith('.js')) fs.copyFileSync(path.join(edge, 'lib', file), path.join(dir, 'lib', file));
  }
  return import(pathToFileURL(path.join(dir, 'aris-stream.mjs')).href + '?t=' + Math.random());
}

test('coach and Deal Analyzer prompts carry the PDF instructions; the public sales chat does not', async () => {
  const prevFetch = globalThis.fetch;
  const prevNetlify = globalThis.Netlify;
  const prevMembership = globalThis.__forgeTestMembership;
  try {
    const stream = await loadEdge();
    const env = { ANTHROPIC_API_KEY: 'test-key' };
    globalThis.Netlify = { env: { get: (k) => env[k] } };
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const target = String(url);
      if (target.includes('anthropic.com')) {
        calls.push(JSON.parse(init.body));
        return new Response('data: {}\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      throw new Error('unexpected ' + target);
    };
    globalThis.__forgeTestMembership = async () => ({ ok: true, status: 200, memberId: 'mem_test', active: true, empire: true });
    const messages = [{ role: 'user', content: 'give me a PDF of that' }];
    const systemOf = (call) => (typeof call.system === 'string' ? call.system : JSON.stringify(call.system));
    for (const promptKey of ['coach', 'deal-analyzer']) {
      calls.length = 0;
      const res = await stream.default(new Request('https://x/api/aris-stream', { method: 'POST', body: JSON.stringify({ promptKey, messages }) }), {});
      assert.equal(res.status, 200, promptKey);
      const sys = systemOf(calls[0]);
      assert.ok(sys.includes('PDF AND PRINTABLE DOCUMENT REQUESTS'), promptKey);
      assert.ok(sys.includes('Tap Download PDF below this message'), promptKey);
      assert.ok(sys.includes('Line 1 is a plain-text title'), promptKey);
    }
    calls.length = 0;
    const sales = await stream.default(new Request('https://x/api/aris-stream', { method: 'POST', body: JSON.stringify({ promptKey: 'sales', messages }) }), {});
    assert.equal(sales.status, 200);
    assert.equal(systemOf(calls[0]).includes('PDF AND PRINTABLE DOCUMENT REQUESTS'), false);
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.Netlify = prevNetlify;
    globalThis.__forgeTestMembership = prevMembership;
  }
});

test('the PDF instructions name no vendor and the edge function stays free of createRequire', () => {
  const src = read('netlify/edge-functions/aris-stream.js');
  const block = src.slice(src.indexOf('const PDF_DOCUMENT_BLOCK'), src.indexOf('// \u2500\u2500 "THIS WEEK AT FORGE"'));
  assert.ok(block.length > 500);
  assert.equal(/anthropic|claude|openai|elevenlabs|supabase|rentcast|propstream/i.test(block), false);
  assert.equal(src.includes('createRequire'), false);
});
