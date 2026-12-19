const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const PUBLIC_PAGES = ['index.html', 'why-forge.html', 'about.html', 'about-aris.html', 'blog.html'];
const PRICE = /\$97\/mo|\$97\/month|\$997|\$1,797|\$30,000|\$10K/;
const VENDORS = /PropertyRadar|RentCast|PropStream|Tracerfy/i;

test('public marketing pages stay price-free and keep the locked CTAs', () => {
  for (const rel of PUBLIC_PAGES) {
    const html = read(rel);
    assert.equal(PRICE.test(html), false, rel);
    assert.equal(VENDORS.test(html), false, rel);
    assert.match(html, /Member Login/);
    assert.match(html, /Reserve Your Spot/);
    assert.match(html, /Grok, Claude, ChatGPT, and Gemini are trademarks of their respective owners/);
    assert.match(html, /FORGE Cast/);
    assert.match(html, /estimate from recorded sales, not an appraisal/);
  }
});

test('homepage uses the locked operating-system positioning', () => {
  const index = read('index.html');
  assert.match(index, /THE REAL ESTATE INVESTING OPERATING SYSTEM FOR YOUR AI|The Real Estate Investing Operating System for Your AI/);
  assert.match(index, /Reserve Your Foundry Spot/);
  assert.match(index, /Book a Walkthrough/);
  assert.match(index, /href="\/webinar\/register"/);
  assert.match(index, /href="\/book"/);
  assert.match(index, /Three Roles\. One System\./);
  assert.match(index, /How a Real Estate Deal Moves While You Sleep/);
  assert.match(index, /Inside FORGE: What/);
  assert.match(index, /Example/);
  assert.match(index, /Needs You Inbox/);
  assert.match(index, /Find 4 pre-foreclosures under \$400k in my market/);
  assert.match(index, /Rentals/);
  assert.match(index, /Fix &amp; Flip/);
  assert.match(index, /Wholesaling/);
  assert.match(index, /Pre-Foreclosures/);
  assert.match(index, /Creative Finance/);
  assert.match(index, />Commercial</);
  assert.match(index, /commercial real estate deals/);
  assert.match(index, /Saved to FORGE Command Center &amp; Deal CRM/);
  assert.match(index, /assets\/js\/home\.js/);
  assert.match(index, /Unlike a pure data hub with no built-in coach/);
  assert.match(index, /Connect Your AI in 3 Steps/);
  assert.match(index, /Paste this into your AI/);
  assert.match(index, /forgedbyaris\.com\/connect-bot and pull my Buy Box so we can start hunting real estate deals/);
  assert.match(index, /personal setup link inside/);
  assert.match(index, /under 2 minutes, no code required/);
  assert.match(index, /Pro-level real estate investing tools at a fraction of the cost/);
  assert.match(index, /Marcus T\./);
  assert.match(index, /Sarah K\./);
  assert.match(index, /Leads That Move Forward While You Sleep/);
  assert.match(index, /Your AI is the Worker Bee\. ARIS is the Brain\./);
  assert.match(index, /Your AI · Worker Bee/);
  assert.match(index, /Hunts leads · gathers docs · drafts offers/);
  assert.match(index, /Grade · Coach/);
  assert.match(index, /Active Market Listings/);
  assert.match(index, /Pre-Foreclosures &amp; Foreclosures/);
  assert.match(index, /Probate &amp; Inherited Properties/);
  assert.match(index, /Absentee Owners &amp; Tired Landlords/);
  assert.match(index, /Tax Delinquent \/ Vacant \/ Off-Market Commercial/);
  assert.match(index, /Source &amp; Filter Leads/);
  assert.match(index, /Analyze &amp; Grade \(0–100 Deal Score\)/);
  assert.match(index, /Draft Offers &amp; Follow-Ups/);
  assert.match(index, /Move Forward While You Sleep/);
  assert.match(index, /You stay in control of final approvals before anything sends/);
  assert.match(index, /Offer Drafted/);
  assert.match(index, /ARIS Graded/);
  assert.match(index, /Queued in Needs You/);
  assert.match(index, /id="leads"/);
  assert.match(index, /id="roadmap"/);
  assert.match(index, /Built to Run the Entire Lifecycle/);
  assert.match(index, /Real Estate Accounting/);
  assert.match(index, /Property Management/);
  assert.match(index, /Portfolio &amp; Entity Operations/);
  assert.match(index, /Automated Closing &amp; Rehab Coordination/);
  assert.match(index, /Coming Soon/);
  assert.match(index, /On the Roadmap/);
  assert.match(index, /id="aris-brain"/);
  assert.match(index, /ARIS · The Brain/);
  assert.match(index, /Your AI/);
  assert.match(index, /Grok · Claude · ChatGPT · Gemini/);
  assert.match(index, /Offers, LOIs and Follow-ups/);
  assert.match(index, /Needs You inbox · your approval/);
  assert.doesNotMatch(index, /Offers &amp; Needs You Inbox/);
  assert.match(index, /class="home-works"/);
  assert.match(index, /Works with/);
  assert.match(index, /\+ any AI bot/);
  assert.match(index, /I found the leads, and I'm sending them to ARIS to analyze, grade, and coordinate next steps/);
  assert.doesNotMatch(index, /Found 4 Example pre-foreclosures/);
  assert.match(index, /Overnight loop/);
  assert.match(index, /Portfolio &amp; What’s Next/);
  assert.match(index, /home-brain__mobile/);
  assert.match(index, /Active Market, Foreclosures, Divorce, Probate, Commercial/);
  assert.doesNotMatch(index, /\$30,000 coaching/);
  assert.doesNotMatch(index, /foundry\.html|href="\/foundry"/);
  assert.doesNotMatch(index, /make money while you sleep/i);
});

test('homepage brain graphic respects reduced motion', () => {
  const css = read('assets/home.css');
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /home-brain-flow/);
  assert.match(css, /home-brain-spin/);
  assert.match(css, /\.home-brain__stage[\s\S]*aspect-ratio:\s*860 \/ 560/);
});

test('why-forge no longer shows the unfinished referral placeholder or membership prices', () => {
  const why = read('why-forge.html');
  assert.doesNotMatch(why, /still being finalized/);
  assert.doesNotMatch(why, /more details coming soon/);
  assert.doesNotMatch(why, /\$97/);
  assert.match(why, /Pro-level real estate investing tools at a fraction of the cost/);
});

test('homepage strategy script swaps Example cards for every pill', () => {
  const js = read('assets/js/home.js');
  for (const key of ['rentals', 'flip', 'wholesale', 'prefore', 'creative', 'commercial']) {
    assert.match(js, new RegExp(key + ':'));
  }
  assert.match(js, /Offering-Memo\.pdf/);
  assert.match(js, /Cap Rate/);
  assert.match(js, /commercial real estate deal/);
  assert.match(js, /found by Grok Bot/);
  assert.match(js, /found by Claude/);
  assert.match(js, /found by ChatGPT/);
  assert.match(js, /found by Gemini/);
  assert.match(js, /Saved to FORGE Command Center & Deal CRM/);
  assert.match(js, /I found the leads, and I'm sending them to ARIS to analyze, grade, and coordinate next steps/);
  assert.match(js, /I found the rental leads, and I'm sending them to ARIS/);
  assert.match(js, /I found the fix-and-flip leads, and I'm sending them to ARIS/);
  assert.match(js, /I found the wholesale leads, and I'm sending them to ARIS/);
  assert.match(js, /I found the creative finance leads, and I'm sending them to ARIS/);
  assert.match(js, /I found the commercial leads, and I'm sending them to ARIS/);
  assert.doesNotMatch(js, /Found 4 Example pre-foreclosures/);
  assert.doesNotMatch(js, /Example Deal Score/);
});

test('founding-member URLs 302 to Foundry registration', () => {
  const toml = read('netlify.toml');
  for (const from of ['/founding-member', '/founding-member/', '/founding-member.html']) {
    const block = toml.split('[[redirects]]').find((chunk) => chunk.includes('from = "' + from + '"'));
    assert.ok(block, from);
    assert.match(block, /to = "\/webinar\/register"/);
    assert.match(block, /status = 302/);
    assert.match(block, /force = true/);
  }
});
