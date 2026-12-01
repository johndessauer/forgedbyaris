const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const pdf = require('../assets/js/aris-doc-pdf');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const LOI = [
  'LOI Prep \u2014 Cigar City Flats',
  '',
  '911 E 23rd Ave, Tampa, FL 33605',
  '',
  'PRICING STRATEGY FIRST',
  '',
  'Let me give you the full value picture so you go in with confidence, not just a number.',
  '',
  'The Valuation Range Based on What We Know:',
  '',
  '| Basis | NOI Used | Cap Rate | Implied Value |',
  '|---|---|---|---|',
  '| T-12 Actual (as-is) | $62,037 | 8.9% | $697,045 |',
  '| T-12 Actual (as-is) | $62,037 | 8.0% | $775,463 |',
  '| Pro Forma Stabilized | $71,570 | 8.9% | $804,157 |',
  '| Pro Forma Stabilized | $71,570 | 8.0% | $894,625 |',
  '',
  'Recommended Offer: $775,000',
  '',
  'LOI \u2014 KEY ITEMS TO INCLUDE',
  '',
  '1. PARTIES',
  '',
  '- Buyer: Your name or acquiring entity (LLC, etc.)',
  '- Seller: Current owner of record',
  '- Buyer\'s Agent / Broker: Your agent\'s name',
  '',
  '5. DUE DILIGENCE PERIOD',
  '',
  '- What You Need Access To During This Period:',
  '- Complete rent roll',
  '- All current leases',
  '',
  'YOUR MOVE',
  '',
  'Two things to confirm before the LOI goes out:',
  '',
  '1. What entity is taking title? LLC, personal name, or trust.',
  '2. Do you have a lender or financing source lined up?',
  '',
  'Filler so the document is long enough to count as a document. '.repeat(14),
].join('\n');

test('parses title, address, headings, table, callout, bullets and numbered items', () => {
  const doc = pdf.parseDocument(LOI);
  assert.equal(doc.title, 'LOI Prep \u2014 Cigar City Flats');
  assert.equal(doc.address, '911 E 23rd Ave, Tampa, FL 33605');
  const types = doc.blocks.map((b) => b.type);
  assert.ok(types.includes('table'));
  assert.ok(types.includes('callout'));
  const heads = doc.blocks.filter((b) => b.type === 'heading');
  assert.deepEqual(heads.slice(0, 4).map((h) => [h.level, h.text]), [
    [1, 'PRICING STRATEGY FIRST'],
    [1, 'LOI \u2014 KEY ITEMS TO INCLUDE'],
    [2, '1. PARTIES'],
    [2, '5. DUE DILIGENCE PERIOD'],
  ]);
  const table = doc.blocks.find((b) => b.type === 'table');
  assert.deepEqual(table.header, ['Basis', 'NOI Used', 'Cap Rate', 'Implied Value']);
  assert.equal(table.rows.length, 4);
  assert.deepEqual(table.rows[1], ['T-12 Actual (as-is)', '$62,037', '8.0%', '$775,463']);
  const callout = doc.blocks.find((b) => b.type === 'callout');
  assert.equal(callout.label, 'Recommended Offer');
  assert.equal(callout.value, '$775,000');
  assert.equal(doc.blocks.filter((b) => b.type === 'bullet').length, 5);
  assert.equal(doc.blocks.filter((b) => b.type === 'number').length, 2);
  // a bullet that ends in a colon introduces the bullets after it
  assert.ok(doc.blocks.some((b) => b.type === 'label' && /Access To During/.test(b.text)));
});

test('markdown headings and a first-line title also work', () => {
  const doc = pdf.parseDocument('# Offer Strategy\n\n## Step one\n\nText here.\n\n### Detail\n\n- a\n- b');
  assert.equal(doc.title, 'Offer Strategy');
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((h) => h.level), [2, 3]);
});

test('document-style detection: long and structured yes, chat replies no', () => {
  assert.equal(pdf.isDocument(LOI), true);
  assert.equal(pdf.isDocument('Sure, the cap rate is 8%.'), false);
  assert.equal(pdf.isDocument('A long answer. '.repeat(120)), false);
  assert.equal(pdf.isDocument(''), false);
  assert.equal(pdf.isDocument(null), false);
});

test('text cleanup keeps typography, drops emoji, and never shows the data vendor', () => {
  assert.equal(pdf.clean('Offer \u2014 $775,000 \u2713 \uD83D\uDE80 done'), 'Offer \u2014 $775,000 done');
  assert.equal(pdf.clean('x \u2265 y \u2192 z'), 'x >= y -> z');
  assert.equal(pdf.clean('Comps from RentCast and Rent Cast'), 'Comps from FORGE Cast and FORGE Cast');
});

test('file names and address matching', () => {
  assert.equal(pdf.slugify('LOI Prep \u2014 Cigar City Flats'), 'LOI-Prep-Cigar-City-Flats');
  assert.equal(pdf.slugify(''), 'ARIS-Document');
  assert.equal(pdf.addressMatches('911 East 23rd Avenue, Tampa, FL', '911 E 23rd Ave, Tampa, FL 33605'), true);
  assert.equal(pdf.addressMatches('912 E 23rd Ave', '911 E 23rd Ave, Tampa'), false);
  assert.equal(pdf.addressMatches('', '911 E 23rd Ave'), false);
  assert.equal(pdf.guessDealType('Multifamily residential, 5+ units'), 'commercial_5plus');
  assert.equal(pdf.guessDealType('Flip on Maple St'), 'wholesale');
});

// A recording stand-in for jsPDF, enough to check the layout calls.
function fakeJsPdf() {
  return class FakeJsPdf {
    constructor() {
      this.pages = [[]];
      this.cur = 0;
      this.size = 10;
      this.internal = {
        scaleFactor: 1,
        pageSize: { getWidth: () => 612, getHeight: () => 792 },
        getNumberOfPages: () => this.pages.length,
      };
    }
    setProperties(p) { this.props = p; }
    getImageProperties() { return { width: 480, height: 154 }; }
    addImage() { this.pages[this.cur].push({ image: true }); }
    setFont() {} setTextColor() {} setFillColor() {} setDrawColor() {} setLineWidth() {}
    setFontSize(n) { this.size = n; }
    getFontSize() { return this.size; }
    getStringUnitWidth(t) { return String(t).length * 0.5; }
    text(t, x, y) { this.pages[this.cur].push({ text: String(t), x, y }); }
    rect() {} roundedRect() {} circle() {} line() {}
    addPage() { this.pages.push([]); this.cur = this.pages.length - 1; }
    setPage(n) { this.cur = n - 1; }
  };
}

test('PDF has the logo, title, address, date, table values, and a footer on every page', () => {
  const Fake = fakeJsPdf();
  const long = LOI + '\n\n' + Array.from({ length: 160 }, (_, i) => '- Item number ' + i + ': detail that takes up a line').join('\n');
  const made = pdf.createPdf(Fake, long, { logo: 'data:image/png;base64,AAAA', date: 'December 1, 2026' });
  const pages = made.doc.pages;
  assert.ok(pages.length >= 2);
  const all = pages.map((p) => p.filter((o) => o.text).map((o) => o.text));
  assert.ok(pages[0].some((o) => o.image), 'logo on page one');
  assert.ok(all[0].includes('LOI Prep \u2014 Cigar City Flats'));
  assert.ok(all[0].includes('911 E 23rd Ave, Tampa, FL 33605'));
  assert.ok(all[0].includes('Prepared December 1, 2026'));
  for (const v of ['$62,037', '8.9%', '$697,045', '$775,463', '$804,157', '$894,625']) {
    assert.ok(all[0].includes(v), v);
  }
  all.forEach((texts, i) => {
    assert.ok(texts.includes(pdf.FOOTER_TEXT), 'footer on page ' + (i + 1));
    assert.ok(texts.includes('Page ' + (i + 1) + ' of ' + pages.length));
  });
  assert.equal(pdf.FOOTER_TEXT, 'Prepared with ARIS by FORGE \u2014 for educational purposes, not legal advice');
  assert.equal(made.filename, 'LOI-Prep-Cigar-City-Flats.pdf');
});

test('the PDF module names no vendor', () => {
  const src = read('assets/js/aris-doc-pdf.js').replace(/rent\\s\?cast/gi, '');
  const visible = src.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.equal(/anthropic|claude|openai|elevenlabs|supabase|rentcast/i.test(visible), false);
});

test('the coach and Deal Analyzer chats load the module and attach it to ARIS replies', () => {
  for (const page of ['aris-coach.html', 'deal-analyzer.html']) {
    const html = read(page);
    assert.match(html, /<script src="\/assets\/js\/aris-doc-pdf\.js"><\/script>/, page);
    assert.match(html, /ForgeArisDocPdf\.attach\(/, page);
    assert.match(html, /attachDocPdf\(contentEl, rawText, metaEl\)/, page);
  }
});

test('Save to Deal accepts the ARIS source, falls back safely, and the CRM labels it', () => {
  const fn = read('netlify/functions/deal-documents.js');
  assert.match(fn, /VALID_SOURCE_TOOLS = \[[^\]]*'aris_document'/);
  assert.match(fn, /FALLBACK_SOURCE_TOOL = \{ aris_document: 'document_vault' \}/);
  assert.match(fn, /error\.code === CHECK_VIOLATION/);
  assert.doesNotMatch(fn, /createRequire/);
  assert.match(read('crm.html'), /aris_document: 'ARIS Document'/);
  assert.match(read('sql/migrations/add-aris-document-source.sql'), /'aris_document'/);
});

test('the client saves the PDF inline so it works before any database change', () => {
  const src = read('assets/js/aris-doc-pdf.js');
  assert.match(src, /source_tool: 'aris_document'/);
  assert.match(src, /file_data: dataUrl/);
  assert.match(src, /\/api\/deal-documents/);
});
