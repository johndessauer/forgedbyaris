// /foundry is the unlisted Foundry live-training offer page.
// Foundation checkout must stay on the Foundation plan. Empire checkout
// is the $1,797 webinar plan. Neither button may use the Empire-granting
// $997 plan.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const webinar = require('../netlify/functions/_Lib/webinar');

const root = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function redirectRules(toml) {
  return toml.split('[[redirects]]').slice(1).map((block) => {
    const from = block.match(/^\s*from\s*=\s*"([^"]+)"/m);
    const to = block.match(/^\s*to\s*=\s*"([^"]+)"/m);
    const status = block.match(/^\s*status\s*=\s*(\d+)/m);
    return {
      from: from && from[1],
      to: to && to[1],
      status: status ? Number(status[1]) : null,
      force: /^\s*force\s*=\s*true/m.test(block),
    };
  });
}

function headerBlock(toml, headerPath) {
  return toml.split('[[headers]]').slice(1).find((block) => {
    return new RegExp('^\\s*for\\s*=\\s*"' + headerPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"', 'm').test(block);
  });
}

function article(html, id) {
  const match = html.match(new RegExp('<article\\b[^>]*\\bid="' + id + '"[\\s\\S]*?</article>'));
  assert.ok(match, id);
  return match[0];
}

function visibleCopy(text) {
  return text
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

function stripAllowed(text) {
  const phrases = [
    'First-Deal Launch Call',
    'first deal analysis',
    'Real Estate Deal-Setup',
    'real estate deals',
    'real estate deal',
    'Deal Analyzer',
    'Deal CRM',
    'Deal Network',
    'Earnings Disclaimer',
  ];
  let out = visibleCopy(text);
  phrases.forEach((phrase) => {
    out = out.split(phrase).join(' ');
  });
  return out;
}

const html = read('foundry.html');
const foundation = article(html, 'foundation-plan');
const empire = article(html, 'empire-plan');

test('/foundry and /foundry/ rewrite to foundry.html with HTTP 200', () => {
  const rules = redirectRules(read('netlify.toml'));
  for (const from of ['/foundry', '/foundry/']) {
    const rule = rules.find((item) => item.from === from);
    assert.ok(rule, from);
    assert.equal(rule.to, '/foundry.html', from);
    assert.equal(rule.status, 200, from);
    assert.equal(rule.force, true, from);
  }
  assert.equal(fs.existsSync(path.join(root, 'foundry.html')), true);
});

test('/foundry is noindex and is not in the sitemap', () => {
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  const toml = read('netlify.toml');
  for (const headerPath of ['/foundry', '/foundry/', '/foundry.html']) {
    const block = headerBlock(toml, headerPath);
    assert.ok(block, headerPath);
    assert.match(block, /X-Robots-Tag = "noindex, nofollow"/, headerPath);
  }
  const robots = read('robots.txt');
  assert.match(robots, /Disallow: \/foundry\b/);
  assert.match(robots, /Disallow: \/foundry\.html/);
  assert.equal(read('sitemap.xml').includes('foundry'), false);
});

test('Foundation checkout is the Foundation plan, not the Empire-granting $997 plan', () => {
  const pkg = webinar.PACKAGES['997-foundation'];
  assert.equal(pkg.defaultPlanId, 'pln_forge-webinar-997-foundation-ry00fq6');
  assert.equal(pkg.defaultPriceId, 'prc_forge-webinar-997-foundation-97-i910fkd');
  assert.equal(pkg.path, '/webinar/997-foundation');
  assert.match(foundation, /data-checkout="997-foundation"/);
  assert.match(foundation, new RegExp('data-plan="' + pkg.defaultPlanId + '"'));
  assert.match(foundation, new RegExp('data-price="' + pkg.defaultPriceId + '"'));
  assert.match(foundation, /href="\/webinar\/997-foundation\?src=foundry"/);
  assert.match(read('webinar/997-foundation.html'), /data-webinar-package="997-foundation"/);
  assert.equal(html.includes('pln_forge-webinar-997-lw00b81'), false);
  assert.equal(html.includes('prc_forge-webinar-997-97-ui20bdr'), false);
  assert.equal(/href="\/webinar\/997(?:\?|")/.test(html), false);
  assert.equal(foundation.includes('/webinar/1797'), false);
  assert.equal(foundation.includes('pln_forge-webinar-1-797'), false);
});

test('Empire checkout is the $1,797 webinar plan with src=foundry', () => {
  const pkg = webinar.PACKAGES['1797'];
  assert.equal(pkg.defaultPlanId, 'pln_forge-webinar-1-797-uf10b07');
  assert.equal(pkg.defaultPriceId, 'prc_forge-webinar-1-797-97-s830bts');
  assert.equal(pkg.path, '/webinar/1797');
  assert.match(empire, /data-checkout="1797"/);
  assert.match(empire, new RegExp('data-plan="' + pkg.defaultPlanId + '"'));
  assert.match(empire, new RegExp('data-price="' + pkg.defaultPriceId + '"'));
  assert.match(empire, /href="\/webinar\/1797\?src=foundry"/);
  assert.match(read('webinar/1797.html'), /data-webinar-package="1797"/);
  assert.equal(empire.includes('997-foundation'), false);
  assert.equal(empire.includes('pln_forge-webinar-997'), false);
});

test('checkout links keep foundry as the source and pass ref, rep, and sold_by', () => {
  assert.match(html, /\/assets\/js\/ref-capture\.js/);
  assert.match(html, /ForgeRef\.getRef/);
  assert.match(html, /ForgeRef\.getRep/);
  assert.match(html, /sold_by/);
  assert.match(html, /query = 'src=foundry'/);
  assert.equal(/fwn-checkout|data-fwn-package|\/api\/fwn-checkout/.test(html), false);
  assert.equal(webinar.attributionFromInput({ src: 'foundry' }).lead_source, 'foundry');
  assert.equal(webinar.EVENT_TAG_SOURCES.has('foundry'), true);
  assert.deepEqual(
    webinar.eventTagsForMember({ memberJson: { webinar: { lead_source: 'foundry', rep: 'chris' } } }),
    ['foundry', 'rep-chris']
  );
});

test('the question link books 15 minutes with src=foundry', async () => {
  assert.match(html, /Still have a question\?/);
  assert.match(html, /Book 15 minutes with our team/);
  assert.match(html, /href="https:\/\/forgedbyaris\.com\/book\?src=foundry"/);
  const { bookLocation } = await import('../netlify/edge-functions/book.js');
  const params = new URL(bookLocation('?src=foundry')).searchParams;
  assert.equal(params.get('src'), 'foundry');
  assert.equal(params.get('utm_source'), 'foundry');
});

test('the fast-action bonus names the Wednesday deadline, the launch call, and the three deliverables', () => {
  const fast = require('../assets/js/foundry-fast-action');
  assert.match(html, /24-hour fast-action bonus/);
  assert.match(html, /Foundation and Empire/);
  assert.match(html, /Wednesday, December 16, 2026 at 8:00 PM CT/);
  assert.match(html, /Private 1-on-1 First-Deal Launch Call \(20[\u2013-]30 min\)/);
  assert.match(html, /You walk away with:/);
  assert.match(html, /Set up your target market in Property Search/);
  assert.match(html, /Pull your first live lead list into Deal CRM/);
  assert.match(html, /Run your first deal analysis \+ lender match in ARIS together/);
  assert.match(html, /\/assets\/js\/foundry-fast-action\.js/);
  assert.match(html, new RegExp('data-deadline="' + fast.DEADLINE_ISO + '"'));
  assert.match(html, /id="fast-action-countdown"/);
  assert.match(html, /data-countdown="days"/);
  assert.match(html, /data-countdown="hours"/);
  assert.match(html, /data-countdown="minutes"/);
  assert.match(html, /data-countdown="seconds"/);
  assert.match(html, /id="fast-action-expired" hidden/);
  assert.match(html, /Fast-action bonus window has closed/);
});

test('the fast-action countdown hits Wednesday 8:00 PM CT and never goes negative', () => {
  const fast = require('../assets/js/foundry-fast-action');
  assert.equal(fast.DEADLINE_ISO, '2026-12-17T02:00:00Z');
  const deadline = Date.parse(fast.DEADLINE_ISO);
  assert.equal(fast.DEADLINE_MS, deadline);
  const wall = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).format(new Date(deadline));
  assert.match(wall, /Wednesday/);
  assert.match(wall, /December/);
  assert.match(wall, /\b16\b/);
  assert.match(wall, /2026/);
  assert.match(wall, /8:00/);
  assert.match(wall, /PM/);
  assert.match(wall, /CST/);

  const span = ((3 * 86400) + (4 * 3600) + (5 * 60) + 6) * 1000;
  const left = fast.remaining(deadline - span, deadline);
  assert.equal(left.expired, false);
  assert.deepEqual([left.days, left.hours, left.minutes, left.seconds], [3, 4, 5, 6]);
  assert.deepEqual(fast.formatParts(left), { days: '03', hours: '04', minutes: '05', seconds: '06' });

  const oneSecond = fast.remaining(deadline - 1000, deadline);
  assert.equal(oneSecond.expired, false);
  assert.deepEqual([oneSecond.days, oneSecond.hours, oneSecond.minutes, oneSecond.seconds], [0, 0, 0, 1]);

  for (const now of [deadline, deadline + 1, deadline + 86400000]) {
    const closed = fast.remaining(now, deadline);
    assert.equal(closed.expired, true, String(now));
    assert.deepEqual([closed.days, closed.hours, closed.minutes, closed.seconds], [0, 0, 0, 0], String(now));
    const painted = fast.formatParts(closed);
    for (const unit of Object.values(painted)) {
      assert.equal(unit.includes('-'), false, unit);
      assert.match(unit, /^\d+$/);
    }
  }
  assert.equal(fast.pad2(-4), '00');
  assert.equal(fast.remaining(Number.NaN, deadline).expired, true);

  const nodes = {};
  const root = {
    hidden: false,
    attrs: { 'data-deadline': fast.DEADLINE_ISO },
    getAttribute: function (name) { return this.attrs[name] || null; },
    querySelector: function (selector) {
      const match = selector.match(/data-countdown="([^"]+)"/);
      return match ? nodes[match[1]] : null;
    },
  };
  for (const unit of ['days', 'hours', 'minutes', 'seconds']) nodes[unit] = { textContent: '--' };
  const expired = { hidden: true, textContent: 'Fast-action bonus window has closed' };
  const doc = {
    getElementById: function (id) {
      if (id === 'fast-action-countdown') return root;
      if (id === 'fast-action-expired') return expired;
      return null;
    },
  };
  const open = fast.applyCountdown(doc, deadline - span);
  assert.equal(open.expired, false);
  assert.equal(root.hidden, false);
  assert.equal(expired.hidden, true);
  assert.equal(nodes.days.textContent, '03');
  assert.equal(nodes.seconds.textContent, '06');
  const closed = fast.applyCountdown(doc, deadline + 5000);
  assert.equal(closed.expired, true);
  assert.equal(root.hidden, true);
  assert.equal(expired.hidden, false);
  assert.equal(nodes.days.textContent, '00');
  assert.equal(nodes.hours.textContent, '00');
  assert.equal(nodes.minutes.textContent, '00');
  assert.equal(nodes.seconds.textContent, '00');
  assert.equal(expired.textContent, 'Fast-action bonus window has closed');
});

test('Empire is the first plan card and Foundation is the second', () => {
  assert.match(html, /Pick Empire or Foundation, then continue to checkout\./);
  assert.equal(html.includes('Pick Foundation or Empire'), false);
  const rowStart = html.indexOf('<div class="offer-row">');
  const empireAt = html.indexOf('id="empire-plan"');
  const foundationAt = html.indexOf('id="foundation-plan"');
  assert.ok(rowStart >= 0);
  assert.ok(empireAt > rowStart);
  assert.ok(foundationAt > empireAt);
  assert.match(empire, /class="offer-standout">Most popular</);
  assert.equal(foundation.includes('Most popular'), false);
  assert.equal(foundation.includes('offer-standout'), false);
});

test('Empire fast-action adds three coaching calls with John Dessauer', () => {
  const bonus = html.match(/<section class="bonus"[\s\S]*?<\/section>/);
  assert.ok(bonus);
  assert.match(bonus[0], /FORGE Empire/);
  assert.match(bonus[0], /24-hour window/);
  assert.match(bonus[0], /3 Private 1-on-1 Coaching Calls with John Dessauer/);
  assert.match(bonus[0], /first 90 days of enrollment/);
  assert.match(bonus[0], /in addition to the First-Deal Launch Call/);
  assert.match(bonus[0], /Empire · larger bonus/);
  assert.match(bonus[0], /FORGE Foundation/);
  assert.match(bonus[0], /1 Private 1-on-1 Coaching Call with John Dessauer/);
  assert.match(bonus[0], /Use it within the first 90 days of enrollment/);
  const empireAt = bonus[0].indexOf('3 Private 1-on-1 Coaching Calls with John Dessauer');
  const foundationAt = bonus[0].indexOf('1 Private 1-on-1 Coaching Call with John Dessauer');
  assert.ok(empireAt >= 0 && foundationAt > empireAt);
  assert.match(empire, /class="empire-fast-action"/);
  assert.match(empire, /data-fast-action-offer/);
  assert.match(empire, /3 Private 1-on-1 Coaching Calls with John Dessauer/);
  assert.match(empire, /first 90 days/);
  assert.match(empire, /First-Deal Launch Call/);
  assert.equal(empire.includes('1 Private 1-on-1 Coaching Call'), false);
  assert.equal(empire.includes('<ul>'), true);
  assert.match(foundation, /class="empire-fast-action"/);
  assert.match(foundation, /data-fast-action-offer/);
  assert.match(foundation, /<span>Fast-action bonus<\/span>/);
  assert.match(foundation, /1 Private 1-on-1 Coaching Call with John Dessauer/);
  assert.match(foundation, /used within the first 90 days, in addition to your First-Deal Launch Call/);
  assert.equal(foundation.includes('3 Private 1-on-1 Coaching Calls'), false);
  assert.equal(foundation.includes('Coaching Calls'), false);
});

test('coaching-call offers hide together when the fast-action countdown closes', () => {
  const fast = require('../assets/js/foundry-fast-action');
  assert.equal((html.match(/data-fast-action-offer/g) || []).length, 3);
  const offers = [
    { hidden: false },
    { hidden: false },
    { hidden: false },
  ];
  const nodes = {};
  const root = {
    hidden: false,
    attrs: { 'data-deadline': fast.DEADLINE_ISO },
    getAttribute: function (name) { return this.attrs[name] || null; },
    querySelector: function (selector) {
      const match = selector.match(/data-countdown="([^"]+)"/);
      return match ? nodes[match[1]] : null;
    },
  };
  for (const unit of ['days', 'hours', 'minutes', 'seconds']) nodes[unit] = { textContent: '--' };
  const expired = { hidden: true, textContent: 'Fast-action bonus window has closed' };
  const doc = {
    getElementById: function (id) {
      if (id === 'fast-action-countdown') return root;
      if (id === 'fast-action-expired') return expired;
      return null;
    },
    querySelectorAll: function (selector) {
      return selector === '[data-fast-action-offer]' ? offers : [];
    },
  };
  const open = fast.applyCountdown(doc, fast.DEADLINE_MS - 1000);
  assert.equal(open.expired, false);
  assert.equal(root.hidden, false);
  assert.equal(expired.hidden, true);
  for (const offer of offers) assert.equal(offer.hidden, false);
  const closed = fast.applyCountdown(doc, fast.DEADLINE_MS + 1000);
  assert.equal(closed.expired, true);
  assert.equal(root.hidden, true);
  assert.equal(expired.hidden, false);
  for (const offer of offers) assert.equal(offer.hidden, true);
});

test('the webinar thank-you page offers the launch call only for Foundry buyers', () => {
  const fast = require('../assets/js/foundry-fast-action');
  const thanks = read('webinar/thank-you.html');
  assert.match(thanks, /name="robots" content="noindex, nofollow"/);
  assert.match(thanks, /FORGE webinar enrollment/);
  assert.match(thanks, /Payment received/);
  assert.match(thanks, /href="\/login\.html"/);
  assert.match(thanks, /id="foundry-booking" hidden/);
  assert.match(thanks, /Schedule your First-Deal Launch Call/);
  assert.match(thanks, /Private 1-on-1 First-Deal Launch Call \(20[\u2013-]30 min\)/);
  assert.match(thanks, /3 Private 1-on-1 Coaching Calls with John Dessauer/);
  assert.match(thanks, /1 Private 1-on-1 Coaching Call with John Dessauer/);
  const empireThanks = thanks.indexOf('3 Private 1-on-1 Coaching Calls with John Dessauer');
  const foundationThanks = thanks.indexOf('1 Private 1-on-1 Coaching Call with John Dessauer');
  assert.ok(empireThanks >= 0 && foundationThanks > empireThanks);
  assert.match(thanks, /href="https:\/\/forgedbyaris\.com\/book\?src=foundry"/);
  assert.match(thanks, /\/assets\/js\/foundry-fast-action\.js/);
  assert.match(thanks, /memberstack\.js/);
  assert.match(read('assets/js/foundry-fast-action.js'), /getMemberJSON/);
  assert.match(read('assets/js/foundry-fast-action.js'), /lead_source/);
  assert.equal(fast.shouldShowBookingPrompt({ src: 'foundry' }), true);
  assert.equal(fast.shouldShowBookingPrompt({ src: 'Foundry' }), true);
  assert.equal(fast.shouldShowBookingPrompt({ src: ' foundry ' }), true);
  assert.equal(fast.shouldShowBookingPrompt({ src: 'organic' }), false);
  assert.equal(fast.shouldShowBookingPrompt({ src: 'foundry-replay' }), false);
  assert.equal(fast.shouldShowBookingPrompt({ src: '' }), false);
  assert.equal(fast.shouldShowBookingPrompt({}), false);
  assert.equal(fast.shouldShowBookingPrompt({
    memberJson: { webinar: { lead_source: 'foundry', package: 'webinar-997-foundation' } },
  }), true);
  assert.equal(fast.shouldShowBookingPrompt({
    memberJson: { data: { webinar: { lead_source: 'foundry', package: 'webinar-1797' } } },
  }), true);
  assert.equal(fast.shouldShowBookingPrompt({
    src: 'organic',
    memberJson: { webinar: { lead_source: 'weekly-webinar' } },
  }), false);
  assert.equal(fast.shouldShowBookingPrompt({
    src: 'weekly-webinar',
    memberJson: { webinar: { lead_source: 'foundry' } },
  }), true);
});

test('Empire is the featured tier and Foundation checkout is the quieter button', () => {
  assert.match(empire, /class="offer offer--empire"/);
  assert.match(empire, /class="offer-standout">Most popular</);
  assert.equal(foundation.includes('Most popular'), false);
  assert.match(empire, /class="btn-primary"/);
  assert.match(foundation, /class="btn-outline"/);
  assert.equal(/class="btn-primary"/.test(foundation), false);
  assert.match(foundation, /Continue to Checkout/);
  assert.match(empire, /Continue to Checkout/);
  assert.match(html, /offer--empire/);
  assert.match(html, /a\.btn-outline/);
});

test('plan cards list the verified Foundation and Empire access', () => {
  assert.match(html, /\$997 today, then \$97\/mo/);
  assert.match(html, /\$1,797 today, then \$97\/mo/);
  assert.match(html, /There is no free trial and no free months/);
  assert.equal(/free trial included|start your free trial|30-day trial/i.test(html), false);

  for (const line of [
    'Residential real estate deal education',
    'Property Search',
    'Deal Analyzer',
    'Wholesale',
    'Fix &amp; Flip',
    'LT Rental',
    'STR / MTR',
    'Lease Option',
    'Subject-To',
    'Loan Assumption',
    'Deal CRM',
    'ARIS AI Coach',
    'Weekly Group Coaching',
    'Lender Directory',
    'Empire tools are not included in this plan.',
  ]) {
    assert.equal(foundation.includes(line), true, line);
  }
  for (const blocked of ['Comps', 'ARV', 'Owner Contact', 'skip tracing', 'Deal Network', 'Multifamily', 'Self-Storage', 'Syndication']) {
    assert.equal(foundation.includes(blocked), false, blocked);
  }

  assert.match(empire, /Everything in FORGE Foundation, plus/);
  for (const line of [
    'Commercial real estate deal education',
    'Multifamily 5+',
    'Self-Storage',
    'Mobile Home Parks',
    'Mixed-Use',
    'Office &amp; Industrial',
    'Hotels &amp; Hospitality',
    'Syndication',
    'Build-to-Rent',
    'New Construction',
    'Apartments (5+ Units)',
    'Comps and ARV',
    'Get Owner Contact Info (skip tracing)',
    'Deal Network',
    'A FORGE ARV is an estimate from recorded sales, not an appraisal.',
  ]) {
    assert.equal(empire.includes(line), true, line);
  }
});

test('foundry copy has no bare deal, vendor name, phone number, or income claim', () => {
  const stripped = stripAllowed(html);
  const bare = stripped.match(/\bdeals?\b/i);
  assert.equal(bare, null, bare && bare[0]);
  assert.equal(/\b(income|profit|profits|guarantee|guaranteed|earnings|roi)\b/i.test(stripped), false);
  assert.equal(/cash flow|make money|financial freedom/i.test(stripped), false);
  for (const vendor of ['PropertyRadar', 'RentCast', 'rentcast', 'PropStream', 'BatchLeads', 'REISift', 'ATTOM', 'CoreLogic']) {
    assert.equal(html.toLowerCase().includes(vendor.toLowerCase()), false, vendor);
  }
  assert.equal(/\(\d{3}\)\s*\d{3}/.test(html), false);
  assert.equal(/\b\d{3}-\d{3}-\d{4}\b/.test(html), false);
  assert.equal(/tel:/i.test(html), false);
});
