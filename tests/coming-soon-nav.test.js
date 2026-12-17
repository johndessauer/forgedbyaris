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
    const scrollAt = html.indexOf('<div class="sidebar-scroll">');
    const soonAt = html.indexOf('<div class="sidebar-section sidebar-section-soon"');
    const footerAt = html.indexOf('<div class="sidebar-footer">', soonAt);
    assert.ok(scrollAt !== -1 && scrollAt < soonAt && soonAt < footerAt, page);
    const inside = html.slice(scrollAt, soonAt);
    const insideOpen = (inside.match(/<div\b/g) || []).length;
    const insideClose = (inside.match(/<\/div>/g) || []).length;
    assert.equal(insideOpen, insideClose + 1, page + ' Coming Soon should sit inside the scroll region');
    const through = html.slice(scrollAt, footerAt);
    const throughOpen = (through.match(/<div\b/g) || []).length;
    const throughClose = (through.match(/<\/div>/g) || []).length;
    assert.equal(throughOpen, throughClose, page + ' scroll region should close before the profile footer');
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

test('Marketing stays in the scrollable nav, ahead of Coming Soon', () => {
  const html = read('marketing.html');
  const scrollAt = html.indexOf('<div class="sidebar-scroll">');
  const marketing = html.indexOf('href="marketing.html"');
  const soon = html.indexOf('data-coming-soon-nav="1"');
  const footer = html.indexOf('<div class="sidebar-footer">');
  assert.ok(scrollAt !== -1 && scrollAt < marketing && marketing < soon && soon < footer);
});
