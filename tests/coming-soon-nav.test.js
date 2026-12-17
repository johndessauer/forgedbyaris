const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

// Document Vault already ships as a live left-rail link and a working
// library. It is not badged Coming Soon, which would hide a tool members
// can open today.
const FEATURES = [
  'Property Management',
  'Accounting',
  'Developers & Contractors',
];

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function memberRails() {
  return fs.readdirSync(root)
    .filter((name) => name.endsWith('.html'))
    .filter((name) => read(name).includes('class="sidebar-section"'))
    .sort();
}

function soonBlock(html) {
  const start = html.indexOf('data-coming-soon-nav="1"');
  const end = html.indexOf('class="sidebar-footer"', start);
  assert.ok(start !== -1 && end !== -1, 'coming soon block is missing');
  return html.slice(start, end);
}

test('every member left rail lists the upcoming features with Coming Soon badges', () => {
  const pages = memberRails();
  assert.ok(pages.includes('dashboard.html'));
  assert.ok(pages.includes('marketing.html'));
  assert.ok(pages.includes('document-vault.html'));
  assert.equal(pages.includes('property-watch-preview.html'), false);

  const css = read('assets/css/coming-soon-nav.css');
  assert.match(css, /\.nav-badge/);
  assert.match(css, /cursor:\s*default/);

  for (const page of pages) {
    const html = read(page);
    assert.match(html, /\/assets\/css\/coming-soon-nav\.css/, page);
    const scrollAt = html.indexOf('class="sidebar-scroll"');
    const soonAt = html.indexOf('sidebar-section-soon');
    const footerAt = html.indexOf('class="sidebar-footer"', soonAt);
    assert.ok(scrollAt !== -1 && scrollAt < soonAt && soonAt < footerAt, page);
    const between = html.slice(scrollAt, soonAt);
    const opened = (between.match(/<div\b/g) || []).length;
    const closed = (between.match(/<\/div>/g) || []).length;
    assert.equal(opened, closed, page + ' scroll region should close before Coming Soon');
    const block = soonBlock(html);
    assert.equal((block.match(/class="nav-badge"/g) || []).length, 3, page);
    assert.equal((block.match(/Coming Soon/g) || []).length, 4, page);
    assert.equal((block.match(/aria-disabled="true"/g) || []).length, 3, page);
    assert.equal((block.match(/type="button"/g) || []).length, 3, page);
    assert.equal(block.includes('Document Vault'), false, page);
    assert.equal(block.includes('href='), false, page);
    assert.equal(block.includes('<a'), false, page);
    assert.equal(block.includes('onclick'), false, page);
    const visible = block.replace(/&amp;/g, '&');
    let cursor = 0;
    for (const name of FEATURES) {
      const at = visible.indexOf(name, cursor);
      assert.ok(at > cursor, page + ' is missing ' + name);
      cursor = at;
    }
  }
});

test('the live Document Vault link stays in the working nav', () => {
  for (const page of ['dashboard.html', 'document-vault.html', 'marketing.html']) {
    const html = read(page);
    const soon = html.indexOf('data-coming-soon-nav="1"');
    const live = html.indexOf('href="document-vault.html"');
    assert.ok(live !== -1 && live < soon, page);
  }
});
