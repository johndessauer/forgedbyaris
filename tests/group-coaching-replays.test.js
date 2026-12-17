const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'education.html'), 'utf8');

function extractBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) throw new Error(`Could not extract ${startMarker}`);
  return source.slice(start, end);
}

function loadCoaching(hash) {
  const elements = {};
  for (const id of ['coaching-featured-container', 'coaching-clips-container', 'coaching-grid-section', 'coaching-grid', 'coaching-embed']) {
    elements[id] = { innerHTML: '' };
  }
  const sandbox = {
    URLSearchParams,
    encodeURIComponent,
    console,
    history: { replaceState() {} },
    window: { location: { hash } },
    document: {
      getElementById(id) { return elements[id] || null; },
      createElement() {
        const el = { textContent: '' };
        Object.defineProperty(el, 'innerHTML', {
          get() {
            return String(el.textContent)
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;');
          },
        });
        return el;
      },
    },
  };
  const source = [
    'function escapeHtml(str) {',
    '  const div = document.createElement("div");',
    '  div.textContent = str == null ? "" : str;',
    '  return div.innerHTML;',
    '}',
    extractBetween(html, 'const GROUP_COACHING_REPLAYS = ', 'function selectCoachingSession'),
    'globalThis.api = {',
    '  GROUP_COACHING_REPLAYS,',
    '  coachingTopicItems,',
    '  coachingTopicsBlock,',
    '  coachingTopicsCard,',
    '  coachingEmbedUrl,',
    '  coachingDate,',
    '  renderCoachingFeatured,',
    '  renderCoachingReplays,',
    '  renderCoachingGrid,',
    '  coachingBriefHtml,',
    '  toggleCoachingBrief,',
    '  setMembership(v) { membershipVerified = v; },',
    '  setRendered(v) { coachingRendered = v; },',
    '  setCurrent(index, clip) { coachingCurrent = index; coachingCurrentClip = clip; },',
    '};',
  ].join('\n');
  vm.runInNewContext(source, sandbox, { filename: 'education.html coaching' });
  return { api: sandbox.api, elements };
}

function session(api, n) {
  const found = api.GROUP_COACHING_REPLAYS.find((s) => s.session === n);
  assert.ok(found, `session ${n}`);
  return found;
}

function topicBlockCount(markup) {
  return (markup.match(/Topics covered/g) || []).length;
}

// Values created inside the education.html vm have a different realm, so
// compare their JSON instead of the objects themselves.
function json(value) {
  return JSON.parse(JSON.stringify(value));
}

const PROPOSED = {
  1: [
    'Choose your investing strategy and set your Why with ARIS',
    'Evaluate your market with Market Oracle',
    'Build your capital stack with Capital Radar',
  ],
  2: [
    'Wholesaling, fix-and-flip, BRRRR and rental strategy choices',
    'Market analysis with ARIS and making offers using deal numbers',
    'Backup offers, creative finance and the due-on-sale clause',
    'Four ways real estate pays you and choosing your starting lane',
  ],
  3: [
    'Grade markets using Buy / Watch / Avoid',
    'Review five key market data points and a Crown Point example',
    'Match strategies to Class A, B and C markets',
  ],
  4: [
    'Compare residential sales comps with commercial valuation',
    'Find comps through MLS, agent CMA/BPO, public records and FORGE',
    'Calculate ARV and maximum allowable offer',
    'Build contingencies and test FORGE Property Search',
  ],
};

test('education inline script still parses', () => {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let found = 0;
  let match;
  while ((match = re.exec(html))) {
    if (/\bsrc\s*=/.test(match[1] || '') || !match[2].trim()) continue;
    found += 1;
    new vm.Script(match[2], { filename: 'education.html' });
  }
  assert.equal(found, 1);
});

test('session dates, studio durations, and video ids stay on the published uploads', () => {
  const { api } = loadCoaching('');
  const replays = api.GROUP_COACHING_REPLAYS;
  assert.deepEqual(json(replays.map((s) => s.session)), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(json(replays.map((s) => s.youtubeId)), [
    'xhyzD7PASVY',
    'jLqna4xsFwI',
    'uK7ceAESd4c',
    'iFnOAI2p96g',
    '-z8SHWsxr-w',
    't-PRLfCXFTc',
    'F5NGUHBeAQw',
    'Dp8cqmMoHg4',
    'hUWw3BUte5Y',
    'SxgQqVXivNI',
  ]);

  const s1 = session(api, 1);
  assert.equal(s1.date, '2026-10-14');
  assert.equal(api.coachingDate(s1.date), 'Oct 14, 2026');
  assert.equal(s1.duration, '5:16');
  assert.equal(s1.topics, undefined);
  assert.deepEqual(json(s1.summary), PROPOSED[1]);
  assert.match(s1.description, /The Oct 14 live call was not recorded, so John re-recorded this short lesson\./);
  assert.doesNotMatch(s1.description, /hour-?long/i);
  assert.doesNotMatch(s1.title, /hour/i);

  const s2 = session(api, 2);
  assert.equal(s2.date, '2026-10-21');
  assert.equal(s2.duration, '58:52');
  assert.equal(s2.summary, undefined);
  assert.equal(s2.description, 'John covers wholesaling, fix-and-flip, BRRRR, and rental strategy choices; a live market analysis with ARIS and how to make offers using deal numbers; backup offers, creative finance, and the due-on-sale clause; and the four ways real estate pays you, so you can choose your starting lane.');
  assert.deepEqual(json(s2.chapters), [
    ['0:00', 'Welcome and homework review'],
    ['3:24', 'Wholesaling: strategy and considerations'],
    ['10:43', 'Fix-and-flip: active income, costs and risks'],
    ['19:41', 'Working with contractors'],
    ['21:03', 'Live ARIS market analysis'],
    ['28:01', 'Maximum allowable offer and deal preparation'],
    ['32:26', 'Making offers and following up'],
    ['38:12', 'BRRRR and rental strategies'],
    ['44:27', 'Four ways real estate pays you'],
    ['49:44', 'Lease options and subject-to discussion'],
    ['54:53', 'FORGE education updates and action steps'],
  ]);
  const gaps = s2.chapters.map(([time]) => time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  assert.equal(gaps[0], 0);
  for (let i = 1; i < gaps.length; i += 1) assert.ok(gaps[i] - gaps[i - 1] >= 10);
  assert.ok(gaps[gaps.length - 1] < (58 * 60 + 52));
  assert.deepEqual(json(s2.topics), [
    'The truth about flipping houses today',
    'Why contractors can ruin your flip',
    'Watch ARIS analyze a market live',
    'Volume of offers equals velocity of deals',
    'The backup-offer trick to beat other wholesalers',
    'Subject-to and the due-on-sale clause',
  ]);

  const s3 = session(api, 3);
  assert.equal(s3.date, '2026-10-28');
  assert.equal(s3.duration, '15:55');
  assert.equal(s3.summary, undefined);
  assert.match(s3.description, /\(The live call was not recorded, so John re-recorded the core lesson\.\)/);
  assert.doesNotMatch(s3.description, /hour-?long/i);

  const s4 = session(api, 4);
  assert.equal(s4.date, '2026-11-04');
  assert.equal(s4.duration, '50:41');
  assert.equal(s4.summary, undefined);
  assert.deepEqual(json(s4.chapters), [
    ['0:00', 'Introduction'],
    ['0:36', 'Residential vs Commercial & Cap Rate'],
    ['5:24', 'Sales Comparison Approach'],
    ['13:45', 'Appraisals & Slowing Markets'],
    ['16:13', 'Four Ways to Get Comps'],
    ['24:05', 'After Repair Value (ARV)'],
    ['26:50', 'Maximum Allowable Offer (MAO)'],
    ['35:15', 'Safety Nets & Contingencies'],
    ['40:01', 'FORGE Property Search Live Demo'],
    ['49:35', 'Where to Find Replays'],
  ]);

  const s5 = session(api, 5);
  assert.equal(s5.date, '2026-11-11');
  assert.equal(api.coachingDate(s5.date), 'Nov 11, 2026');
  assert.equal(s5.duration, '1:05:01');
  assert.equal(s5.summary, undefined);
  assert.deepEqual(json(s5.clips), []);
  assert.equal(s5.description, 'FORGE Group Coaching Session 5 (Nov 11, 2026): finding motivated sellers and distressed property leads. You\'ll learn what makes a motivated seller, why pre-foreclosures (notice of default, roughly 80–90 days to auction) and tax delinquencies signal urgency — including commercial properties where taxes usually aren\'t escrowed — plus absentee owners, divorce vs probate, and why cash (or capital you can access fast) wins. John covers vacant properties and "the worst house on the best block" (a C property in a B market, never a B property in a C market), the soil-and-crops way to match your strategy to your market, and stacking distress indicators. Member Q&A covers marketing to tax-delinquent commercial owners (professional letters, not postcards, with 5+ weekly touches), where to find tax data, and a word-for-word door-knocking opener. Then the negotiation: empathy, asking questions and listening, the "If I could, would you?" line from Chris Voss\'s Never Split the Difference, a live role-play lab, the three things that make a deal, the four negotiator types, and why capital readiness is what lets you commit to a tight close. Wrap-up: log seller notes in FORGE CRM and have ARIS draft your "If I could, would you?" scripts.');
  assert.deepEqual(json(s5.chapters), [
    ['0:00', 'Welcome'],
    ['1:25', 'What Makes a Motivated Seller'],
    ['2:41', 'Pre-Foreclosures & Tax Delinquencies'],
    ['5:00', 'Absentee Owners & the Finance Pattern'],
    ['6:23', 'Why Cash Offers Win'],
    ['8:56', 'Divorce vs Probate'],
    ['12:54', 'Vacant Properties'],
    ['14:58', 'Worst House on the Best Block'],
    ['18:10', 'Soil & Crops: Match Strategy to Market'],
    ['24:02', 'Stacking Distress Indicators'],
    ['25:30', 'Q&A: Marketing to Tax-Delinquent Commercial'],
    ['30:27', 'Letters, Not Postcards: 5+ Touches'],
    ['34:27', 'Where to Find Tax-Delinquency Data'],
    ['37:23', 'Door-Knocking Scripts'],
    ['41:25', 'Members\' Door-Knocking Experience'],
    ['46:13', 'Empathy, Ask Questions & Listen'],
    ['50:00', '“If I Could, Would You?”'],
    ['53:12', 'Role-Play Lab'],
    ['54:46', 'Three Things That Make a Deal'],
    ['59:32', 'Four Negotiator Types'],
    ['1:01:25', 'Committing to a Close Date: Capital Is Key'],
    ['1:02:38', 'Notes in FORGE CRM & ARIS Scripts'],
    ['1:04:08', 'Wrap-Up & Where to Find Replays'],
  ]);
  const s5Gaps = s5.chapters.map(([time]) => time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  assert.equal(s5Gaps[0], 0);
  for (let i = 1; i < s5Gaps.length; i += 1) assert.ok(s5Gaps[i] - s5Gaps[i - 1] >= 10);
  assert.ok(s5Gaps[s5Gaps.length - 1] < (65 * 60 + 1));

  assert.equal(html.includes('Never Split the Difference'), true);

  const s6 = session(api, 6);
  assert.equal(s6.date, '2026-11-18');
  assert.equal(api.coachingDate(s6.date), 'Nov 18, 2026');
  assert.equal(s6.duration, '1:09:31');
  assert.equal(s6.title, 'Build Your Deal Pipeline & Follow-Up System: FORGE CRM + ARIS | FORGE Group Coaching');
  assert.deepEqual(json(s6.clips), []);
  assert.equal(s6.description, 'FORGE Group Coaching Session 6 (Nov 18, 2026): building your deal pipeline and follow-up system. Staying organized and following up is what keeps real estate deals moving. John explains why a pipeline-based CRM changes how you work: how to set up the stages from new lead to closed (or dead), what should happen every time a lead moves to the right, and how to nurture buyers lists, sellers and tenants so they keep coming back. He walks live through the FORGE Deal CRM: adding a deal from Property Search, linking contacts, attaching notes and documents, syncing closing dates to your calendar, and how ARIS flags any deal that goes stale after 30 days. You\'ll also see how Market Oracle grades a neighborhood before you work a lead, why off-market owners usually take 5–8 touches, how to have ARIS write a cold-call script for you (built on the "If I could, would you?" framework), and a live objection role-play with ARIS for a Texas storage-unit owner. Homework: practice your script out loud three times and log every call in your CRM.');
  assert.deepEqual(json(s6.chapters), [
    ['0:00', 'Welcome & Tonight\'s Topic'],
    ['1:29', 'Why You Need a CRM'],
    ['4:43', 'Touches & Monetizing Your Leads'],
    ['8:23', 'Buyers Lists & Reverse Wholesaling'],
    ['9:52', 'Repeat Deals & Staying in Touch'],
    ['11:54', 'Email Service Providers & Staying Compliant'],
    ['15:50', 'What Is a Pipeline CRM?'],
    ['17:41', 'Nurturing Buyers & Tenants'],
    ['20:51', 'Inside the FORGE Deal CRM'],
    ['26:51', 'Adding a Deal & Syncing Your Calendar'],
    ['29:10', 'Contacts, Notes & Documents'],
    ['32:22', 'ARIS Flags Stale Real Estate Deals'],
    ['33:28', 'Market Oracle: Grade the Market First'],
    ['42:44', 'How Many Touches Does a Lead Take?'],
    ['45:49', 'Door Knocking & Staying Safe'],
    ['47:54', 'Let ARIS Write Your Cold-Call Script'],
    ['52:08', 'The Core Questions on Every Call'],
    ['57:19', 'Homework: Practice & Log Your Notes'],
    ['1:00:20', 'ARIS Objection Role-Play: Storage Units'],
    ['1:07:14', 'Real Estate Lab Role-Play'],
    ['1:08:08', 'Wrap-Up'],
  ]);
  const s6Secs = s6.chapters.map(([time]) => time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  assert.equal(s6Secs[0], 0);
  for (let i = 1; i < s6Secs.length; i += 1) assert.ok(s6Secs[i] - s6Secs[i - 1] >= 10);
  assert.ok(s6Secs[s6Secs.length - 1] < (69 * 60 + 32));
  {
    const liveBlock6 = html.slice(html.indexOf('const LIVE_COACHING_VIDEOS'), html.indexOf('let liveCoachingRendered'));
    const session6Clips = [
      ['E3sjbtGHEs0', 'What Is a Pipeline CRM? Stages, Nurturing & Your Buyers List'],
      ['OYE-F8_pyyQ', 'How to Add a Real Estate Deal to Your FORGE CRM (and Sync It to Your Calendar)'],
      ['W-LTFuPNPt0', 'Use Market Oracle to Grade the Market Before You Work a Lead'],
      ['Gno8HNQYn4M', 'How Many Touches Does a Real Estate Lead Take? Listed vs. Not Listed'],
      ['rzj34RPQcf4', 'Let ARIS Write Your Cold-Call Script for Real Estate Deals'],
      ['G-l2RSL0QEY', 'Practice Seller Objections With ARIS: Storage Unit Role-Play'],
    ];
    let at6 = liveBlock6.indexOf('8DPxw0SpcSM');
    assert.ok(at6 > 0);
    for (const [id, title] of session6Clips) {
      const at = liveBlock6.indexOf(id);
      assert.ok(at > at6, id);
      assert.ok(liveBlock6.includes(title), title);
      at6 = at;
    }
  }

  const s7 = session(api, 7);
  assert.equal(s7.date, '2026-11-25');
  assert.equal(api.coachingDate(s7.date), 'Nov 25, 2026');
  assert.equal(s7.duration, '58:44');
  assert.equal(s7.title, 'Strategic Networking, Pattern Interrupts & Follow-Up | FORGE Group Coaching');
  assert.deepEqual(json(s7.clips), []);
  assert.equal(s7.description, 'FORGE Group Coaching Session 7 (Nov 25, 2026): strategic networking, pattern interrupts, building trust, and turning holiday conversations into real estate deals. John opens with FORGE Phase 2 updates (expanded Property Search with owner contact details and mortgage documents, 25 MB uploads, persistent ARIS chat history, and direct marketing) before explaining why networking is about "who knows you" rather than who you know. You\'ll learn how to position yourself as the go-to investor, lead with pattern interrupts and positive energy, use the Benjamin Franklin effect to build trust, avoid pitching skeptical friends and family at holiday gatherings (letting your results speak), craft a 30-second value-first intro using micro-expressions and one-word hooks, and follow up within 24 hours with Market Oracle and FORGE Deal CRM. Homework: write your 30-second intro with ARIS, practice over the weekend, post it on social media, and lead and leave conversations with authentic gratitude.');
  assert.deepEqual(json(s7.chapters), [
    ['0:00', 'Welcome & Thanksgiving Gratitude'],
    ['1:16', 'FORGE Phase 2 Updates: Property Search, 25MB Uploads & ARIS Memory'],
    ['3:38', 'FORGE Social Media Rollout'],
    ['6:04', 'Gratitude Week & Tonight\'s Topic: Networking'],
    ['8:36', 'Why Relationships Create Deal Flow'],
    ['10:34', 'Who Knows You Beats Who You Know'],
    ['13:05', 'Building Your Real Estate Team in FORGE CRM'],
    ['15:43', 'How to Network So It Turns Into Deals'],
    ['18:31', 'Pattern Interrupts & Leading With Positive Energy'],
    ['21:44', 'The Sunrise Story: Attracting Curiosity Without Bragging'],
    ['27:32', 'The Benjamin Franklin Effect: Give Value to Build Trust'],
    ['31:35', 'Holiday Gatherings: Don\'t Pitch Friends & Family'],
    ['33:16', 'Let Your Results Speak (Key West & Weight-Loss Examples)'],
    ['37:32', 'The 30-Second Intro: Never Say \'I\'m in Real Estate\''],
    ['39:52', 'Reading Micro-Expressions & One-Word Hooks'],
    ['43:29', 'Market Strategy, 2006–2007 Rhymes & Symbiotic Deals'],
    ['45:15', 'Practicing Networking Prompts With ARIS'],
    ['48:06', '24-Hour Follow-Up With Market Oracle & Deal CRM'],
    ['50:00', 'CRM QR Code Idea & Proactive ARIS Vision'],
    ['52:23', 'Holiday Homework: Write & Share Your 30-Second Intro'],
    ['55:59', 'Extra Credit: Lead & Leave With Authentic Gratitude'],
  ]);
  const s7Secs = s7.chapters.map(([time]) => time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  assert.equal(s7Secs[0], 0);
  for (let i = 1; i < s7Secs.length; i += 1) assert.ok(s7Secs[i] - s7Secs[i - 1] >= 10);
  assert.ok(s7Secs[s7Secs.length - 1] < 3525);
  {
    const liveBlock7 = html.slice(html.indexOf('const LIVE_COACHING_VIDEOS'), html.indexOf('let liveCoachingRendered'));
    const session7Clips = [
      ['RXorkP3Lw_E', 'Real Estate Networking: Why "Who Knows You" Beats Who You Know'],
      ['BdlxLcW0jbI', 'Pattern Interrupts: How to Spark Curiosity When Networking'],
      ['MeCFAcCF5VY', 'The Benjamin Franklin Effect: Build Instant Trust in Real Estate Networking'],
      ['uGMGigFB1c4', 'Stop Pitching Friends & Family: Let Your Real Estate Results Speak'],
      ['F7bDQuKCFCw', 'Never Say "I\'m in Real Estate": Craft a 30-Second Intro With a Hook'],
      ['u83YFINDEPM', 'The 24-Hour Follow-Up Rule: Turn Holiday Conversations Into Deals'],
    ];
    let at7 = liveBlock7.indexOf('G-l2RSL0QEY');
    assert.ok(at7 > 0);
    for (const [id, title] of session7Clips) {
      const at = liveBlock7.indexOf(id);
      assert.ok(at > at7, id);
      assert.ok(liveBlock7.includes(title), title);
      at7 = at;
    }
  }

  const s8 = session(api, 8);
  assert.equal(s8.date, '2026-12-02');
  assert.equal(api.coachingDate(s8.date), 'Dec 2, 2026');
  assert.equal(s8.duration, '56:23');
  assert.equal(s8.thumbnail, '/assets/group-coaching-session-8.jpg');
  assert.equal(s8.title, 'Talking to Sellers: The BOOST Framework, Seller Scripts & ARIS Role-Play | FORGE Group Coaching');
  assert.deepEqual(json(s8.clips), []);
  assert.equal(s8.description, 'FORGE Group Coaching Session 8 (Dec 2, 2026): talking to sellers, from the first call to a deal you can track. John lays out BOOST, the five-step framework he has used for 30 years on every seller conversation: Build trust and rapport, Observe the situation with empathy, craft the Offer from what you observe, Secure the deal, and Track everything in your CRM. He pulls a live pre-foreclosure in Property Search, runs instant comps, equity, and rent comps with ARIS, saves the lead to Deal CRM, and walks through the Seller Lead Sheet: opening questions, the company pitch, questions sellers can say no to, motivation and price, and why a notice of default makes ready capital so powerful. Then he practices live with the ARIS AI Coach and a Real Estate Lab role-play, where ARIS grades the call a 4 out of 10 for quoting a price too early. Homework: complete 2 Real Estate Lab scenarios, download and study the Seller Lead Sheet, and make 3 real seller calls this week using the script.');
  assert.deepEqual(json(s8.chapters), [
    ['0:00', 'Welcome & Tonight\'s Topic: Talking to Sellers'],
    ['2:33', 'Before You Call: Skip Trace Owner Contacts in FORGE'],
    ['3:21', 'A 30-Year System for Seller Conversations'],
    ['4:25', 'B: Build Trust & Rapport'],
    ['5:10', 'O: Observe Like a Listener'],
    ['6:18', 'Property Search: Distressed Seller Lead Types'],
    ['6:57', 'It\'s Almost Always a Financial Problem: Lead With Empathy'],
    ['8:22', 'O: Craft the Offer From What You Observe'],
    ['8:51', 'Live Example: Pulling a Houston Pre-Foreclosure'],
    ['10:42', 'Instant Comps, Equity & Rent Comps With ARIS'],
    ['12:55', 'Building the Offer & Why the Prior Owner Should Move Out'],
    ['15:03', 'S: Secure the Deal'],
    ['16:33', 'T: Track It From the Property Command Center to the CRM'],
    ['18:43', 'Saving the Lead to Deal CRM & Syncing Your Calendar'],
    ['20:43', 'Don\'t Sound Scripted: The Seller Lead Sheet'],
    ['23:04', 'Opening Questions: Name, Marketing Source & Contact Info'],
    ['24:37', 'Empathy Through Tonality & Micro-Expressions'],
    ['26:29', 'Motivation & Price: Your Company Pitch'],
    ['27:27', 'Ask Questions They Can Say No To'],
    ['28:07', 'Why Are They Selling? Lead With What You Know'],
    ['30:07', 'Timeframe: Notice of Default, Sheriff Sale & Ready Capital'],
    ['31:16', 'Q&A: How Do I Avoid Sounding Mechanical?'],
    ['33:53', 'Price Questions: Number in Mind, Flexibility & Liens'],
    ['35:21', 'Practice Method 1: ARIS AI Coach'],
    ['38:59', 'Practice Method 2: Real Estate Lab Role-Play'],
    ['40:15', 'Live Role-Play: Motivated Seller Call'],
    ['49:50', 'ARIS Debrief: Graded 4/10 for Quoting a Price Too Early'],
    ['53:26', 'Why Research Before the Call Matters'],
    ['53:57', 'Homework: 2 Lab Scenarios, the Seller Script & 3 Seller Calls'],
  ]);
  const s8Secs = s8.chapters.map(([time]) => time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  assert.equal(s8Secs[0], 0);
  for (let i = 1; i < s8Secs.length; i += 1) assert.ok(s8Secs[i] - s8Secs[i - 1] >= 10);
  assert.ok(s8Secs[s8Secs.length - 1] < 3384);
  {
    const liveBlock8 = html.slice(html.indexOf('const LIVE_COACHING_VIDEOS'), html.indexOf('let liveCoachingRendered'));
    const session8Clips = [
      ['q4DItzpMOv4', 'The BOOST Framework: 5 Steps to Every Seller Conversation'],
      ['L-HqjoaHrYk', 'Lead With Empathy: What 90% of Distressed Sellers Are Really Facing'],
      ['RuuGmgjpBXw', '“Is Now a Bad Time?” Why Easy No\'s Lead to the Yes on Seller Calls'],
      ['6_A3x8O1u_0', 'Beat the Sheriff Sale: Why Ready Capital Makes You the Hero in Pre-Foreclosure'],
      ['NEDOkOAkeBU', 'The #1 Seller Call Mistake: Quoting a Price Too Early (ARIS Graded Me 4/10)'],
    ];
    let at8 = liveBlock8.indexOf('u83YFINDEPM');
    assert.ok(at8 > 0);
    for (const [id, title] of session8Clips) {
      const at = liveBlock8.indexOf(id);
      assert.ok(at > at8, id);
      assert.ok(liveBlock8.includes(title), title);
      at8 = at;
    }
  }

  const s10 = session(api, 10);
  assert.equal(s10.date, '2026-12-16');
  assert.equal(api.coachingDate(s10.date), 'Dec 16, 2026');
  assert.equal(s10.duration, '1:00:56');
  assert.equal(s10.title, 'Contracts 101 for Real Estate Investors: Buyer & Seller Contract Terms | FORGE Group Coaching');
  assert.deepEqual(json(s10.clips), []);
  assert.deepEqual(json(s10.chapters), [["0:00", "Welcome & Tonight's Topic: Contracts 101"], ["1:45", "Disclaimer: I'm Not an Attorney (AI vs. Attorneys)"], ["2:39", "What a Contract Is: It's the Deal"], ["3:41", "Earnest Money & Why It Makes a Contract Valid"], ["4:53", "Take Contracts Seriously: State Forms, AI & Attorney Review"], ["7:19", "Ask ARIS: What Matters Most in a Buyer Contract"], ["9:38", "ARIS's Buyer Answer: Parties, Vesting & Assignment"], ["12:13", "Buyer Whiteboard: The 5 Core Contract Terms"], ["14:55", "Closing Date Strategy: The Full-Month Rent Credit"], ["21:29", "Property Condition, As-Is & Inspections"], ["23:22", "Closing Costs: Who Pays for What"], ["24:50", "Default, Title & Deeds, Addendums, Time Is of the Essence"], ["29:57", "The Seller Side of the Contract"], ["31:56", "Seller Priorities: Buyer Qualification, Earnest Money & Contingencies"], ["38:16", "Negotiation Trick: The Outrageous Clause"], ["41:15", "Property Condition & Disclosures (Seller)"], ["43:04", "ARIS: Turning These Lists Into Contract Guides"], ["43:52", "Seller Default, Title & the Kick-Out Clause"], ["48:32", "Why Every Buyer Needs an Assignability Clause"], ["51:36", "Common Mistakes: Skipping Inspections & Appraisals"], ["54:16", "Homework: Have ARIS Explain a Contract Clause"], ["57:34", "Q&A: How Much Earnest Money on an LOI?"], ["59:46", "New in FORGE: The Lender Directory"], ["1:00:11", "Next Week's Holiday Call"]]);
  const s10Secs = s10.chapters.map(([time]) => time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  assert.equal(s10Secs[0], 0);
  for (let i = 1; i < s10Secs.length; i += 1) assert.ok(s10Secs[i] - s10Secs[i - 1] >= 10);
  assert.deepEqual(json(s10.downloads.map((d) => d.href)), ['/assets/group-coaching-session-10-buyer-contract-guide.pdf', '/assets/group-coaching-session-10-seller-contract-guide.pdf']);

  const s9 = session(api, 9);
  assert.equal(s9.date, '2026-12-09');
  assert.equal(api.coachingDate(s9.date), 'Dec 9, 2026');
  assert.equal(s9.duration, '1:00:55');
  assert.equal(s9.title, 'Year-End Tax Planning for Real Estate Investors: Write-Offs, Entities & ARIS | FORGE Group Coaching');
  assert.deepEqual(json(s9.clips), []);
  assert.equal(s9.description, 'FORGE Group Coaching Session 9 (Dec 9, 2026): year-end tax planning for real estate investors. John explains what to get in front of your CPA before December 31, including capital improvements vs. operating expenses, depreciation on the 27.5-year schedule, expenses you can prepay, carrying losses forward, and concessions as a marketing expense. He also covers how LLCs, S corps, C corps, and trusts are taxed, and why real estate in a self-directed IRA, 401k, or SPE is different. Then he has ARIS build a year-end document checklist and a list of CPA questions live, including a checklist for an LLC with no property yet and documenting personal spending on education and tools as capital contributions before December 31. Homework: ask ARIS for your own year-end tax document list and CPA questions, and take both to your accountant. This is education, not tax advice. Talk to your own CPA.');
  assert.deepEqual(json(s9.chapters), [
    ['0:00', 'Welcome & Tonight\'s Topic: Year-End Tax Planning'],
    ['4:50', 'Accountant vs. CPA vs. Bookkeeper'],
    ['6:09', 'Why December 31st Matters'],
    ['8:41', 'Capital Improvements vs. Operating Expenses'],
    ['11:28', 'Earn, Tax, Spend: Why an Entity Flips the Script'],
    ['15:30', 'Self-Directed IRA & SPE: Tax-Advantaged Gains'],
    ['17:48', 'Depreciation & the 27.5-Year Schedule'],
    ['20:45', 'Repairs vs. Improvements: Why NOI Matters'],
    ['22:13', 'Expenses to Prepay Before December 31'],
    ['24:26', 'Had a Bad Year? Carry Losses Forward'],
    ['26:02', 'Closing Docs, Collections & Concessions as Marketing'],
    ['33:50', 'Record Keeping: Everything in One Place'],
    ['39:36', 'How Each Entity Is Taxed: LLC, S Corp, C Corp'],
    ['43:20', 'Structuring Trusts, Holding Companies & LLCs'],
    ['46:46', 'ARIS Live: Your Year-End Document Checklist'],
    ['52:13', 'ARIS Questions to Bring to Your CPA'],
    ['55:25', 'An LLC With No Property Yet: Your Checklist'],
    ['57:51', 'Capital Contributions: Document Before Dec 31'],
    ['59:15', 'Q&A: Can Contributions Offset W-2 Income?'],
  ]);
  const s9Secs = s9.chapters.map(([time]) => time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  assert.equal(s9Secs[0], 0);
  for (let i = 1; i < s9Secs.length; i += 1) assert.ok(s9Secs[i] - s9Secs[i - 1] >= 10);
  assert.ok(s9Secs[s9Secs.length - 1] < 3656);
  {
    const liveBlock9 = html.slice(html.indexOf('const LIVE_COACHING_VIDEOS'), html.indexOf('let liveCoachingRendered'));
    const session9Clips = [
      ['x-mHKibu3XQ', 'Your CPA Files the Paperwork: How to Legally Pay Less in Taxes'],
      ['Dgbh_nsyG50', 'Real Estate Depreciation Explained: How a $1M Property Lowers Your Taxable Income'],
      ['OEvW2wpXsVc', 'Prepay Expenses Before December 31: A Year-End Tax Move for Real Estate Investors'],
      ['8Bir2iz2hSw', 'Let ARIS Build Your Year-End Tax Document List for Your CPA'],
      ['iJjpM0Qea3M', 'Capital Contributions to Your LLC: Document Them Before December 31'],
      ['nUhVcaaFBrU', 'Concessions Are a Marketing Expense: Track Every Giveaway in Your Real Estate Business'],
    ];
    let at9 = liveBlock9.indexOf('NEDOkOAkeBU');
    assert.ok(at9 > 0);
    for (const [id, title] of session9Clips) {
      const at = liveBlock9.indexOf(id);
      assert.ok(at > at9, id);
      assert.ok(liveBlock9.includes(title), title);
      at9 = at;
    }
  }

  const liveStart = html.indexOf('const LIVE_COACHING_VIDEOS');
  const liveEnd = html.indexOf('let liveCoachingRendered');
  const liveBlock = html.slice(liveStart, liveEnd);
  const session5Clips = [
    ['2K6LyqD_lF8', 'What Makes a Motivated Seller? Pre-Foreclosures, Tax Delinquencies & Absentee Owners'],
    ['lf5IhK51e3A', 'Worst House on the Best Block: Why You Buy a C Property in a B Market'],
    ['J-w9DM0w_no', 'Door-Knocking a Tax-Delinquent Commercial Property: What to Say'],
    ['8DPxw0SpcSM', '"If I Could, Would You?" The Negotiation Line That Closes Motivated Sellers'],
  ];
  let clipAt = liveBlock.indexOf('BF0AMw5my64');
  assert.ok(clipAt > 0);
  for (const [id, title] of session5Clips) {
    const at = liveBlock.indexOf(id);
    assert.ok(at > clipAt, id);
    assert.ok(liveBlock.includes(title), title);
    clipAt = at;
  }
  assert.ok(html.indexOf('id="nov-10-2026-webinar-highlights"') < html.indexOf('id="live-coaching-container"'));
  assert.equal(html.includes('2026-10-18'), false);
  assert.equal(html.includes('Wholesaling: buyers, leads and local rules'), false);
  assert.equal(html.includes('Homework: choose your starting lane'), false);
  assert.equal(html.includes('The backup-offer approach'), false);
  assert.equal(html.includes('Creative finance and due-on-sale'), false);
  assert.equal(html.includes('STRATEGY. MARKET. MONEY.'), false);
  for (const n of [2, 3, 4]) {
    for (const line of PROPOSED[n]) assert.equal(html.includes(line), false, line);
  }
});

test('each replay shows one topic list, and a short summary does not duplicate a longer list', () => {
  const { api } = loadCoaching('');
  for (const s of api.GROUP_COACHING_REPLAYS) {
    const items = api.coachingTopicItems(s);
    assert.equal(items.placeholder, false);
    assert.ok(items.items.length >= 3);
    const block = api.coachingTopicsBlock(s);
    const card = api.coachingTopicsCard(s);
    assert.equal(topicBlockCount(block), 1);
    assert.equal(topicBlockCount(card), 1);
    assert.equal((block.match(/<ul class="coaching-topics">/g) || []).length, 1);
    assert.equal((block.match(/<li/g) || []).length, items.items.length);
    assert.equal((card.match(/<ul/g) || []).length, 0);
    for (const item of items.items) {
      assert.equal(block.includes(item), true);
      assert.equal(card.includes(item), true);
    }
    if (s.topics) {
      assert.deepEqual(json(items.items), json(s.topics));
      const proposed = PROPOSED[s.session];
      if (proposed) {
        for (const line of proposed) assert.equal(block.includes(line), false);
      }
    } else {
      assert.deepEqual(json(items.items), PROPOSED[s.session]);
    }
  }

  const both = api.coachingTopicsBlock({
    topics: ['Longer topic already on the replay', 'Second existing topic'],
    summary: ['Short summary that must stay hidden'],
  });
  assert.equal(topicBlockCount(both), 1);
  assert.match(both, /Longer topic already on the replay/);
  assert.match(both, /Second existing topic/);
  assert.doesNotMatch(both, /Short summary that must stay hidden/);
  assert.equal((both.match(/<ul class="coaching-topics">/g) || []).length, 1);

  const summaryOnly = api.coachingTopicItems({ summary: ['  Only the short summary  ', ''] });
  assert.deepEqual(json(summaryOnly), { placeholder: false, items: ['Only the short summary'] });

  const empty = api.coachingTopicItems({});
  assert.equal(empty.placeholder, true);
  assert.equal(topicBlockCount(api.coachingTopicsBlock({})), 1);

  assert.equal(api.coachingBriefHtml({}), '');
  assert.equal(api.coachingBriefHtml({ description: '   ' }), '');
  const brief = api.coachingBriefHtml({ description: 'One paragraph recap.' });
  assert.equal((brief.match(/Group Coaching Call Brief/g) || []).length, 1);
  assert.equal((brief.match(/One paragraph recap\./g) || []).length, 1);
  assert.match(brief, /<p [^>]*hidden>/);
  assert.doesNotMatch(brief, /<ul|<li/);
});

test('member gate still hides replays, and a verified player renders one summary with captions off', () => {
  const locked = loadCoaching('#group-coaching/session-1');
  locked.api.setMembership(false);
  locked.api.setRendered(false);
  locked.api.renderCoachingReplays();
  assert.match(locked.elements['coaching-featured-container'].innerHTML, /Loading replays/);
  assert.equal(locked.elements['coaching-featured-container'].innerHTML.includes('Topics covered'), false);
  assert.match(html, /planNeedsPayment \? 'billing\.html\?payment=failed' : 'signup\.html'/);
  assert.match(html, /pln_foundation--s11cv0hs9/);
  assert.match(html, /prc_empire-plan--401c10a7h/);

  const open = loadCoaching('#group-coaching/session-1');
  open.api.setMembership(true);
  open.api.setRendered(false);
  open.api.renderCoachingReplays();
  const featured = open.elements['coaching-featured-container'].innerHTML;
  assert.equal(topicBlockCount(featured), 1);
  assert.match(featured, /Choose your investing strategy and set your Why with ARIS/);
  assert.match(featured, /Evaluate your market with Market Oracle/);
  assert.match(featured, /Build your capital stack with Capital Radar/);
  assert.match(featured, /Oct 14, 2026/);
  assert.match(featured, /re-recorded this short lesson/);
  assert.equal((featured.match(/re-recorded this short lesson/g) || []).length, 1);
  assert.match(featured, /5:16/);
  assert.match(featured, /youtube-nocookie\.com\/embed\/SxgQqVXivNI\?/);
  assert.match(featured, /cc_load_policy=0/);
  assert.doesNotMatch(featured, /cc_load_policy=1/);
  assert.equal((featured.match(/<ul class="coaching-topics">/g) || []).length, 1);

  const card = open.elements['coaching-grid'].innerHTML;
  assert.match(card, /Session 1/);
  assert.match(card, /Oct 14, 2026/);
  assert.match(card, /src="\/assets\/group-coaching-session-5\.jpg"/);
  assert.match(card, /src="\/assets\/group-coaching-session-8\.jpg"/);
  assert.equal((card.match(/i\.ytimg\.com\/vi\/t-PRLfCXFTc\/hqdefault\.jpg/g) || []).length, 0);
  for (const id of ['xhyzD7PASVY', 'jLqna4xsFwI', 'iFnOAI2p96g', '-z8SHWsxr-w', 'F5NGUHBeAQw', 'Dp8cqmMoHg4', 'hUWw3BUte5Y', 'SxgQqVXivNI']) {
    assert.match(card, new RegExp(`i\\.ytimg\\.com/vi/${id}/hqdefault\\.jpg`));
  }
  assert.equal(topicBlockCount(card), 10);
  assert.equal((card.match(/coaching-topics-placeholder/g) || []).length, 0);
  assert.equal(card.includes('Group Coaching Call Brief'), false);
  assert.equal(card.includes('re-recorded this short lesson'), false);
  assert.equal(card.includes('choose your starting lane'), false);

  for (const replay of open.api.GROUP_COACHING_REPLAYS) {
    open.api.setCurrent(open.api.GROUP_COACHING_REPLAYS.indexOf(replay), null);
    open.api.renderCoachingFeatured(false);
    const view = open.elements['coaching-featured-container'].innerHTML;
    assert.equal(topicBlockCount(view), 1, `session ${replay.session} topic blocks`);
    assert.match(view, new RegExp(`embed/${replay.youtubeId}\\?`));
    assert.match(view, /cc_load_policy=0/);
    assert.doesNotMatch(view, /Placeholder: topics/);
    if (replay.chapters.length) {
      assert.equal((view.match(/class="coaching-chip"/g) || []).length, replay.chapters.length);
      assert.match(view, new RegExp(replay.chapters[0][1].replace(/&/g, '&amp;').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    } else {
      assert.doesNotMatch(view, /coaching-chip/);
    }
    const briefAt = view.indexOf('>Group Coaching Call Brief<');
    const iframeAt = view.indexOf('<iframe');
    const titleAt = view.indexOf('coaching-title');
    assert.ok(iframeAt >= 0 && briefAt > iframeAt, `session ${replay.session} brief sits under the player`);
    assert.ok(titleAt > briefAt, `session ${replay.session} brief is not in the title column`);
    assert.equal((view.match(/Group Coaching Call Brief/g) || []).length, 1);
    assert.match(view, /id="coaching-call-brief"[^>]*hidden/);
    assert.equal((view.match(/class="coaching-desc/g) || []).length, 1);
    const paragraph = replay.description
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    assert.equal(view.split(paragraph).length - 1, 1);
  }

  open.elements['coaching-call-brief'] = { hidden: true };
  const link = { setAttribute(name, value) { this[name] = value; } };
  open.api.toggleCoachingBrief(link);
  assert.equal(open.elements['coaching-call-brief'].hidden, false);
  assert.equal(link['aria-expanded'], 'true');
  open.api.toggleCoachingBrief(link);
  assert.equal(open.elements['coaching-call-brief'].hidden, true);
  assert.equal(link['aria-expanded'], 'false');

  const embed = open.api.coachingEmbedUrl('SxgQqVXivNI', { start: 42 });
  assert.equal(embed.includes('cc_load_policy=0'), true);
  assert.equal(embed.includes('start=42'), true);
  assert.match(html, /cc_load_policy=0&rel=0/);
  assert.equal(html.includes('cc_load_policy=1'), false);
  assert.equal(html.includes("cc_load_policy: '1'"), false);
});

test('session 10 shows one-click Buyer and Seller contract guide downloads under the player', () => {
  const open = loadCoaching('#group-coaching/session-10');
  open.api.setMembership(true);
  open.api.setRendered(false);
  open.api.renderCoachingReplays();
  const view = open.elements['coaching-featured-container'].innerHTML;
  assert.ok(view.includes('embed/xhyzD7PASVY?'));
  assert.match(view, /cc_load_policy=0/);
  const iframeAt = view.indexOf('<iframe');
  const dlAt = view.indexOf('coaching-downloads');
  const briefAt = view.indexOf('>Group Coaching Call Brief<');
  assert.ok(iframeAt >= 0 && dlAt > iframeAt && briefAt > dlAt);
  assert.ok(view.includes('href="/assets/group-coaching-session-10-buyer-contract-guide.pdf" download>'));
  assert.ok(view.includes('href="/assets/group-coaching-session-10-seller-contract-guide.pdf" download>'));
  assert.ok(view.includes('Download Buyer Contract Guide (PDF)'));
  assert.ok(view.includes('Download Seller Contract Guide (PDF)'));
  open.api.setCurrent(1, null);
  open.api.renderCoachingFeatured(false);
  assert.equal(open.elements['coaching-featured-container'].innerHTML.includes('coaching-downloads'), false);
});
