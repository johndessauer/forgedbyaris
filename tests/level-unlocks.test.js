const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const unlocks = require('../assets/js/level-unlocks');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function memoryStorage() {
  const data = {};
  return {
    getItem(key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem(key, value) { data[key] = String(value); },
  };
}

function fakeContainer() {
  return {
    ownerDocument: null,
    innerHTML: '',
    hidden: true,
    removeAttribute(name) { if (name === 'hidden') this.hidden = false; },
    setAttribute(name) { if (name === 'hidden') this.hidden = true; },
    querySelectorAll() { return []; },
  };
}

function levelLists(html) {
  const lists = html.match(/<ul class="level-card__unlocks">[\s\S]*?<\/ul>/g);
  assert.ok(lists && lists.length === 3, 'why-forge.html should have Rookie, Investor, and Mogul unlock lists');
  return lists;
}

function findUnlock(id) {
  const unlock = unlocks.UNLOCKS.find((item) => item.id === id);
  assert.ok(unlock, id);
  return unlock;
}

test('Directed IRA is the first Rookie unlock and stays optional', () => {
  const rookie = unlocks.UNLOCKS.filter((item) => item.level === 'rookie');
  assert.deepEqual(rookie.map((item) => item.id), ['directed-ira-consult', 'rookie-ira-lesson', 'real-estate-h2o']);
  const ira = rookie[0];
  assert.equal(ira.optional, true);
  assert.equal(ira.blocksProgress, false);
  assert.equal(ira.title, 'Directed IRA options');
  assert.equal(ira.href, 'https://directedira32a69.referralrock.com/l/JOHNDESSAU79/');
  assert.equal(ira.disclosure, 'Directed IRA is an independent company. FORGE may receive a referral fee.');
  assert.equal(ira.dismiss, 'Not now');
  assert.equal(ira.cta, 'Explore your options with Directed IRA');
  assert.equal(ira.body, 'Explore your options for using a self-directed IRA, 401(k), or Solo 401(k) to invest in real estate. This does not change your lessons or your level.');
  const lesson = findUnlock('rookie-ira-lesson');
  assert.equal(lesson.optional, true);
  assert.equal(lesson.blocksProgress, false);
  assert.equal(lesson.external, false);
  assert.equal(lesson.href, '/unlocks/rookie#ira-lesson');
  assert.equal(lesson.cta, 'Watch the lesson');
  assert.equal(lesson.dismiss, 'Not now');

  const html = unlocks.cardMarkup(ira);
  assert.match(html, /href="https:\/\/directedira32a69\.referralrock\.com\/l\/JOHNDESSAU79\/"/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener"/);
  assert.match(html, /data-dismiss-unlock="directed-ira-consult"/);
  assert.match(html, />Not now</);
  assert.doesNotMatch(html, /rel="noopener noreferrer"/);
});

test('the consultation is hidden until Rookie and Not now does not change the badge', () => {
  const storage = memoryStorage();
  const badges = { rookie: true, investor: false, mogul: false };
  assert.equal(unlocks.markupFor({ rookie: false }, storage), '');
  const shown = unlocks.markupFor(badges, storage);
  assert.match(shown, /data-unlock-id="directed-ira-consult"/);
  assert.match(shown, /data-unlock-id="rookie-ira-lesson"/);
  assert.match(shown, /data-unlock-id="real-estate-h2o"/);
  assert.doesNotMatch(shown, /apartment-confidential/);

  unlocks.dismiss('directed-ira-consult', storage);
  const after = unlocks.markupFor(badges, storage);
  assert.doesNotMatch(after, /directed-ira-consult/);
  assert.match(after, /data-unlock-id="rookie-ira-lesson"/);
  assert.match(after, /data-unlock-id="real-estate-h2o"/);
  unlocks.dismiss('rookie-ira-lesson', storage);
  const afterLesson = unlocks.markupFor(badges, storage);
  assert.doesNotMatch(afterLesson, /rookie-ira-lesson/);
  assert.match(afterLesson, /data-unlock-id="real-estate-h2o"/);
  assert.deepEqual(badges, { rookie: true, investor: false, mogul: false });
  assert.deepEqual(unlocks.readDismissed(storage), ['directed-ira-consult', 'rookie-ira-lesson']);
});

test('Investor counts as Rookie on the unlock cards', () => {
  const html = unlocks.markupFor({ investor: true }, memoryStorage());
  const iraAt = html.indexOf('data-unlock-id="directed-ira-consult"');
  const lessonAt = html.indexOf('data-unlock-id="rookie-ira-lesson"');
  const bookAt = html.indexOf('data-unlock-id="real-estate-h2o"');
  const investorAt = html.indexOf('data-unlock-id="apartment-confidential"');
  assert.ok(iraAt >= 0 && iraAt < lessonAt && lessonAt < bookAt && bookAt < investorAt);
});

test('render writes the cards into the member page and hides the box when nothing is earned', () => {
  const empty = fakeContainer();
  unlocks.render(empty, {}, memoryStorage());
  assert.equal(empty.hidden, true);
  assert.equal(empty.innerHTML, '');

  const earned = fakeContainer();
  unlocks.render(earned, { rookie: true, investor: true }, memoryStorage());
  assert.equal(earned.hidden, false);
  const iraAt = earned.innerHTML.indexOf('data-unlock-id="directed-ira-consult"');
  const lessonAt = earned.innerHTML.indexOf('data-unlock-id="rookie-ira-lesson"');
  const bookAt = earned.innerHTML.indexOf('data-unlock-id="real-estate-h2o"');
  const investorAt = earned.innerHTML.indexOf('data-unlock-id="apartment-confidential"');
  assert.ok(iraAt >= 0 && iraAt < lessonAt && lessonAt < bookAt && bookAt < investorAt);
});

test('book cards open the member unlock pages and do not use the public PDF', () => {
  const bookFiles = walk(ROOT, []).filter((file) => {
    return /h2o/i.test(path.basename(file)) && /\.(pdf|epub|docx|mobi)$/i.test(file);
  });
  assert.deepEqual(bookFiles, []);

  const h2o = findUnlock('real-estate-h2o');
  assert.equal(h2o.level, 'rookie');
  assert.equal(h2o.href, '/unlocks/rookie');
  assert.equal(h2o.external, false);
  const h2oHtml = unlocks.cardMarkup(h2o);
  assert.match(h2oHtml, /href="\/unlocks\/rookie"/);
  assert.match(h2oHtml, /src="\/assets\/real-estate-h2o-cover\.jpg"/);
  assert.match(h2oHtml, /alt="Cover of Real Estate H2O by John Dessauer: a marina and glass towers under the title Real Estate H2O"/);
  assert.doesNotMatch(h2oHtml, /target="_blank"/);
  assert.equal(h2oHtml.includes('apartment-confidential.pdf'), false);

  const book = findUnlock('apartment-confidential');
  assert.equal(book.level, 'investor');
  assert.equal(book.href, '/unlocks/investor');
  assert.equal(book.external, false);
  const html = unlocks.cardMarkup(book);
  assert.match(html, /href="\/unlocks\/investor"/);
  assert.match(html, /src="\/assets\/apartment-confidential-cover-3d\.jpg"/);
  assert.match(html, /alt="3D cover of Apartment Confidential, a black hardcover by John Dessauer"/);
  assert.equal(html.includes('/assets/apartment-confidential.pdf'), false);
  assert.equal(html.includes('apartment-confidential-cover.jpg'), false);
  assert.doesNotMatch(html, /target="_blank"/);
  assert.equal(unlocks.markupFor({ rookie: true }, memoryStorage()).includes('apartment-confidential'), false);
  assert.match(unlocks.markupFor({ investor: true }, memoryStorage()), /data-unlock-id="apartment-confidential"/);

  const publicPage = read('apartment-confidential.html');
  assert.match(publicPage, /href="\/assets\/apartment-confidential\.pdf"/);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets/apartment-confidential.pdf')), true);
});

test('why-forge maps Real Estate H2O to Rookie and Apartment Confidential to Investor', () => {
  const [rookie, investor, mogul] = levelLists(read('why-forge.html'));
  assert.match(rookie, /Real Estate H2O book/);
  assert.equal(rookie.includes('Apartment Confidential'), false);
  assert.match(investor, /Apartment Confidential book/);
  assert.equal(investor.includes('Real Estate H2O'), false);
  assert.equal(mogul.includes('Apartment Confidential'), false);
  assert.equal(mogul.includes('Real Estate H2O'), false);
  assert.match(investor, /Vetted investment opportunities/);
  assert.match(mogul, /1-on-1 call with the FORGE Founder/);
});

test('unlock copy stays neutral and the cards do not gate lessons', () => {
  const banned = /guarantee|tax advice|legal advice|investment advice|\breturns\b|you should|must book|required to/i;
  for (const unlock of unlocks.UNLOCKS.concat(unlocks.HUB_EXTRAS)) {
    assert.equal(unlock.blocksProgress, false, unlock.id);
    const copy = [unlock.eyebrow, unlock.title, unlock.body, unlock.lockedBody, unlock.disclosure, unlock.cta, unlock.dismiss, ...(unlock.perks || [])].join(' ')
      .replace(/Not legal, tax, insurance, or estate planning advice\./g, '')
      .replace(/Not legal, tax, or investment advice\./g, '');
    assert.doesNotMatch(copy, banned, unlock.id);
  }

  const educationApi = read('netlify/functions/education-data.js');
  assert.match(educationApi, /Score \$\{PASS_THRESHOLD_LABEL\[prior\]\} on the \$\{prior\} quiz first to unlock/);
  assert.equal(educationApi.includes('directedira'), false);
  assert.equal(educationApi.includes('level-unlocks'), false);
  assert.equal(educationApi.includes('apartment-confidential'), false);

  const educationPage = read('education.html');
  assert.match(educationPage, /The 18-lesson Apartment Confidential path is part of FORGE Empire/);
  assert.match(read('netlify/functions/_Lib/empire-lessons.js'), /Apartment Confidential/);
});

test('the dashboard entry is one card and does not list the rewards', () => {
  const entry = unlocks.entryMarkup({ rookie: true, investor: true });
  assert.match(entry, /class="level-unlock-entry"/);
  assert.match(entry, /href="level-unlocks\.html"/);
  assert.match(entry, /Open Level Unlocks/);
  assert.match(entry, /2 levels earned/);
  assert.match(entry, /7 rewards ready/);
  assert.equal(entry.includes('data-unlock-id'), false);
  assert.equal(entry.includes('Real Estate H2O'), false);
  assert.equal(entry.includes('Apartment Confidential'), false);
  assert.equal(entry.includes('data-dismiss-unlock'), false);

  const mogul = unlocks.summarize({ mogul: true });
  assert.equal(mogul.levelsEarned, 3);
  assert.equal(mogul.rewardsReady, 14);
  assert.match(unlocks.entryMarkup({ mogul: true }), /3 levels earned/);
  assert.match(unlocks.entryMarkup({ mogul: true }), /14 rewards ready/);
  assert.equal(unlocks.summarize({}).levelsEarned, 0);
  assert.equal(unlocks.summarize({}).rewardsReady, 0);

  const box = fakeContainer();
  unlocks.renderEntry(box, { rookie: true });
  assert.equal(box.hidden, false);
  assert.match(box.innerHTML, /1 level earned/);
  assert.match(box.innerHTML, /3 rewards ready/);
});

test('the hub keeps dismissed IRA cards and shows locked rewards', () => {
  const storage = memoryStorage();
  unlocks.dismiss('directed-ira-consult', storage);
  unlocks.dismiss('rookie-ira-lesson', storage);
  const hub = unlocks.hubMarkup({ rookie: true }, storage);
  assert.match(hub, /data-unlock-id="directed-ira-consult"/);
  assert.match(hub, /data-unlock-id="rookie-ira-lesson"/);
  assert.match(hub, /data-state="unlocked"/);
  assert.doesNotMatch(hub, /data-dismiss-unlock/);
  assert.match(hub, /data-level="investor" data-state="locked"/);
  assert.match(hub, /data-unlock-id="apartment-confidential"/);
  assert.match(hub, /data-unlock-id="investor-coaching-1"/);
  assert.match(hub, /data-unlock-id="investor-coaching-2"/);
  assert.equal(hub.includes('data-unlock-id="investor-coaching"'), false);
  assert.equal(hub.includes('3 Investor Coaching Calls'), false);
  assert.match(hub, /Unlocks at Investor/);
  assert.match(hub, /data-level="mogul" data-state="locked"/);
  assert.match(hub, /Mogul status/);
  assert.match(hub, /1-on-1 call with the FORGE Founder/);
  assert.equal(hub.includes('data-coaching-book'), false);

  const earned = unlocks.hubMarkup({ investor: true });
  assert.match(earned, /data-coaching-book="apartment-confidential"/);
  assert.match(earned, /data-coaching-part="coaching"/);
  assert.equal(earned.includes('data-coaching-part="mogul-coaching"'), false);
  assert.match(earned, /Book a coaching call/);
  assert.match(earned, /Investor Coaching Call #1 with John/);
  assert.match(earned, /Investor Coaching Call #2 with John — Family Legacy Plan/);
  const ready = unlocks.hubMarkup({ mogul: true });
  assert.match(ready, /data-level="mogul" data-state="unlocked"/);
  assert.match(ready, /not live on this page yet/);
});

test('hub headings show the same Rookie, Investor, and Mogul badge icons as the member pages', () => {
  const icons = [
    ['rookie', 'Rookie', '🔰'],
    ['investor', 'Investor', '💼'],
    ['mogul', 'Mogul', '👑'],
  ];
  const hub = unlocks.hubMarkup({ mogul: true });
  for (const [id, label, icon] of icons) {
    const start = hub.indexOf(`data-level="${id}"`);
    const section = hub.slice(start, hub.indexOf('level-hub__cards', start));
    const badgeAt = section.indexOf('level-hub__badge');
    const labelAt = section.indexOf(`${label} Unlocks`);
    assert.ok(badgeAt >= 0 && labelAt > badgeAt, id);
    assert.match(section, new RegExp(`class="level-hub__badge" aria-hidden="true">${icon}</span>`));
    assert.match(section, new RegExp(`class="level-hub__label">${label} Unlocks</span>`));
  }
  assert.match(unlocks.CSS, /\.level-hub__title\{[^}]*display:flex[^}]*align-items:center/);
  assert.match(unlocks.CSS, /\.level-hub__badge\{[^}]*align-items:center/);
  assert.match(unlocks.CSS, /@media \(max-width:640px\)\{\.level-hub__title\{gap:10px/);

  for (const page of ['dashboard.html', 'education.html', 'profile.html']) {
    const html = read(page);
    for (const [, , icon] of icons) assert.ok(html.includes(icon), page);
  }
  const why = read('why-forge.html');
  assert.match(why, /&#129297;/);
  assert.match(why, /&#128188;/);
  assert.match(why, /&#128081;/);
});

test('the IRA lesson card shows the lesson thumbnail beside the book covers', () => {
  const lesson = findUnlock('rookie-ira-lesson');
  assert.equal(lesson.cover.src, '/assets/rookie-ira-lesson-thumbnail.png');
  assert.equal(lesson.cover.kind, 'thumb');
  assert.equal(lesson.cover.width, 1280);
  assert.equal(lesson.cover.height, 720);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets/rookie-ira-lesson-thumbnail.png')), true);

  const html = unlocks.hubMarkup({ rookie: true });
  const consultAt = html.indexOf('data-unlock-id="directed-ira-consult"');
  const lessonAt = html.indexOf('data-unlock-id="rookie-ira-lesson"');
  const bookAt = html.indexOf('data-unlock-id="real-estate-h2o"');
  assert.ok(consultAt >= 0 && consultAt < lessonAt && lessonAt < bookAt);
  const consultCard = html.slice(consultAt, lessonAt);
  const lessonCard = html.slice(lessonAt, bookAt);
  assert.equal(consultCard.includes('rookie-ira-lesson-thumbnail'), false);
  assert.match(lessonCard, /src="\/assets\/rookie-ira-lesson-thumbnail\.png"/);
  assert.match(lessonCard, /level-unlock-card__cover--thumb/);
  assert.match(lessonCard, /alt="Lesson thumbnail: Real Estate with Your IRA or Solo-K, a Rookie unlock covering 2026 rules and limits"/);
  assert.match(lessonCard, /href="\/unlocks\/rookie#ira-lesson"/);
  assert.match(html.slice(bookAt), /src="\/assets\/real-estate-h2o-cover\.jpg"/);

  const locked = unlocks.hubMarkup({});
  const lockedLesson = locked.slice(
    locked.indexOf('data-unlock-id="rookie-ira-lesson"'),
    locked.indexOf('data-unlock-id="real-estate-h2o"')
  );
  assert.match(lockedLesson, /src="\/assets\/rookie-ira-lesson-thumbnail\.png"/);
  assert.equal(/<a[^>]*level-unlock-card__cover-link/.test(lockedLesson), false);
  assert.match(lockedLesson, /data-state="locked"/);
});

test('Divide & Conquer is a Mogul lesson with the thumbnail, and the player stays locked without the badge', () => {
  const lesson = findUnlock('mogul-divide-and-conquer');
  assert.equal(lesson.level, 'mogul');
  assert.equal(lesson.kind, 'video');
  assert.equal(lesson.optional, false);
  assert.equal(lesson.blocksProgress, false);
  assert.equal(lesson.youtubeId, 'uGEbgg8znAI');
  assert.equal(lesson.watchUrl, 'https://www.youtube.com/watch?v=uGEbgg8znAI');
  assert.equal(lesson.lockedCta, 'Earn Mogul badge to unlock');
  assert.equal(lesson.cta, 'Watch the lesson');
  assert.equal(lesson.cover.src, '/assets/mogul-divide-and-conquer-thumbnail.png');
  assert.equal(lesson.cover.kind, 'thumb');
  assert.equal(lesson.cover.width, 1280);
  assert.equal(lesson.cover.height, 720);
  assert.equal(
    unlocks.videoEmbedUrl(lesson.youtubeId),
    'https://www.youtube-nocookie.com/embed/uGEbgg8znAI?rel=0&cc_load_policy=0'
  );
  assert.equal(fs.existsSync(path.join(ROOT, 'assets/mogul-divide-and-conquer-thumbnail.png')), true);
  assert.deepEqual(unlocks.hubItems().map((item) => item.id), [
    'directed-ira-consult',
    'rookie-ira-lesson',
    'real-estate-h2o',
    'apartment-confidential',
    'investor-family-legacy-plan',
    'investor-coaching-1',
    'investor-coaching-2',
    'mogul-divide-and-conquer',
    'mogul-transfer-rights',
    'mogul-exotic-rights',
    'mogul-coaching-1',
    'mogul-coaching-2',
    'mogul-coaching-3',
    'mogul-status',
  ]);

  const locked = unlocks.hubMarkup({ investor: true });
  const lockedMogul = locked.slice(locked.indexOf('data-level="mogul"'));
  const lessonAt = lockedMogul.indexOf('data-unlock-id="mogul-divide-and-conquer"');
  const nextAt = lockedMogul.indexOf('data-unlock-id="mogul-transfer-rights"');
  assert.ok(lessonAt >= 0 && lessonAt < nextAt);
  const lockedCard = lockedMogul.slice(lessonAt, nextAt);
  assert.match(lockedCard, /src="\/assets\/mogul-divide-and-conquer-thumbnail\.png"/);
  assert.match(lockedCard, /level-unlock-card__cover--thumb/);
  assert.match(lockedCard, /Earn Mogul badge to unlock/);
  assert.match(lockedCard, /data-state="locked"/);
  assert.equal(lockedCard.includes('uGEbgg8znAI'), false);
  assert.equal(lockedCard.includes('youtube'), false);
  assert.equal(lockedCard.includes('data-video-lesson'), false);
  assert.match(lockedMogul, /1-on-1 call with the FORGE Founder/);
  assert.match(lockedMogul, /Invitation to A Night of Divide &amp; Conquer/);
  assert.match(locked, /data-video-modal/);

  const open = unlocks.hubMarkup({ mogul: true });
  const openMogul = open.slice(open.indexOf('data-level="mogul"'));
  const openLessonAt = openMogul.indexOf('data-unlock-id="mogul-divide-and-conquer"');
  const openNextAt = openMogul.indexOf('data-unlock-id="mogul-transfer-rights"');
  assert.ok(openLessonAt >= 0 && openLessonAt < openNextAt);
  const openCard = openMogul.slice(openLessonAt, openNextAt);
  assert.match(openCard, /data-state="unlocked"/);
  assert.match(openCard, /src="\/assets\/mogul-divide-and-conquer-thumbnail\.png"/);
  assert.match(openCard, /alt="Lesson thumbnail: Divide &amp; Conquer, a Mogul unlock. Buy wholesale, sell retail. A \$2\.5M profit in Lafayette, Indiana."/);
  assert.match(openCard, /data-video-embed="https:\/\/www\.youtube-nocookie\.com\/embed\/uGEbgg8znAI\?rel=0&amp;cc_load_policy=0"/);
  assert.match(openCard, />Watch the lesson</);
  assert.doesNotMatch(openCard, /Earn Mogul badge to unlock/);
  const openStatusAt = openMogul.indexOf('data-unlock-id="mogul-status"');
  assert.ok(openStatusAt > openNextAt);
  assert.match(openMogul.slice(openStatusAt), /not live on this page yet/);
  assert.match(openMogul.slice(openStatusAt), /Invitation to A Night of Divide &amp; Conquer/);
  assert.match(open, /data-video-modal/);
  assert.match(open, /<iframe title="Lesson"/);
  assert.equal(open.includes('src="https://www.youtube'), false);

  const investorOnly = unlocks.markupFor({ investor: true }, memoryStorage());
  assert.equal(investorOnly.includes('mogul-divide-and-conquer'), false);
  const earned = unlocks.markupFor({ mogul: true }, memoryStorage());
  assert.match(earned, /data-unlock-id="mogul-divide-and-conquer"/);
  assert.match(earned, /cc_load_policy=0/);
});

test('Family Legacy, Transfer Rights, and Exotic Rights play inline and stay level gated', () => {
  const lessons = [
    {
      id: 'investor-family-legacy-plan',
      level: 'investor',
      youtubeId: 'IA7HdaQfdYU',
      title: 'Family Legacy Plan: The Rockefeller Waterfall Method',
      eyebrow: 'Investor unlock · New',
      cta: 'Watch the lesson + Book a Coaching Call',
      lockedCta: 'Earn Investor badge to unlock',
      thumb: '/assets/investor-family-legacy-plan-thumbnail.png',
      alt: 'Lesson thumbnail: Family Legacy Plan, an Investor unlock. The Rockefeller Waterfall Method. A good person leaves an inheritance for their children\'s children.',
    },
    {
      id: 'mogul-transfer-rights',
      level: 'mogul',
      youtubeId: 'RbrVznBPPmw',
      title: 'Transfer Rights in Real Estate',
      eyebrow: 'Mogul unlock · New',
      cta: 'Watch the lesson',
      lockedCta: 'Earn Mogul badge to unlock',
      thumb: '/assets/mogul-transfer-rights-thumbnail.png',
      alt: 'Lesson thumbnail: Transfer Rights in Real Estate, a Mogul unlock. Getting paid on future sales, even after you no longer own it.',
    },
    {
      id: 'mogul-exotic-rights',
      level: 'mogul',
      youtubeId: '86C_2GtE8YI',
      title: 'Exotic Real Estate Rights: Air, Mineral, Oil & Gas, and Ground Rights',
      eyebrow: 'Mogul unlock · New',
      cta: 'Watch the lesson',
      lockedCta: 'Earn Mogul badge to unlock',
      thumb: '/assets/mogul-exotic-rights-thumbnail.png',
      alt: 'Lesson thumbnail: Exotic Real Estate Rights, a Mogul unlock. Air, mineral, oil and gas, and ground rights.',
    },
  ];
  for (const spec of lessons) {
    const lesson = findUnlock(spec.id);
    assert.equal(lesson.level, spec.level);
    assert.equal(lesson.kind, 'video');
    assert.equal(lesson.optional, false);
    assert.equal(lesson.blocksProgress, false);
    assert.equal(lesson.youtubeId, spec.youtubeId);
    assert.equal(lesson.watchUrl, 'https://www.youtube.com/watch?v=' + spec.youtubeId);
    assert.equal(lesson.title, spec.title);
    assert.equal(lesson.eyebrow, spec.eyebrow);
    assert.equal(lesson.cta, spec.cta);
    assert.equal(lesson.lockedCta, spec.lockedCta);
    assert.match(lesson.body, /This does not change your lessons or your level\.$/);
    assert.match(lesson.disclosure, /^Educational overview only\./);
    assert.equal(lesson.cover.src, spec.thumb);
    assert.equal(lesson.cover.alt, spec.alt);
    assert.equal(lesson.cover.kind, 'thumb');
    assert.equal(lesson.cover.width, 1280);
    assert.equal(lesson.cover.height, 720);
    assert.equal(
      unlocks.videoEmbedUrl(lesson.youtubeId),
      'https://www.youtube-nocookie.com/embed/' + spec.youtubeId + '?rel=0&cc_load_policy=0'
    );
    assert.equal(fs.existsSync(path.join(ROOT, spec.thumb.slice(1))), true);
  }

  const legacy = findUnlock('investor-family-legacy-plan');
  assert.equal(legacy.download.book, 'forge-family-legacy-blueprint');
  assert.equal(legacy.download.label, 'Download Family Legacy Blueprint (PDF)');
  assert.equal(legacy.download.filename, 'Family-Legacy-Blueprint.pdf');
  assert.equal(legacy.lockedBody.includes('3 Investor Coaching Calls'), false);

  const rookie = unlocks.hubMarkup({ rookie: true });
  const lockedLegacy = rookie.slice(
    rookie.indexOf('data-unlock-id="investor-family-legacy-plan"'),
    rookie.indexOf('data-unlock-id="investor-coaching-1"')
  );
  assert.match(lockedLegacy, /data-state="locked"/);
  assert.match(lockedLegacy, /src="\/assets\/investor-family-legacy-plan-thumbnail\.png"/);
  assert.match(lockedLegacy, /Earn Investor badge to unlock/);
  assert.equal(lockedLegacy.includes('IA7HdaQfdYU'), false);
  assert.equal(lockedLegacy.includes('data-book-download'), false);
  assert.equal(lockedLegacy.includes('youtube'), false);

  const investor = unlocks.hubMarkup({ investor: true });
  const openLegacy = investor.slice(
    investor.indexOf('data-unlock-id="investor-family-legacy-plan"'),
    investor.indexOf('data-unlock-id="investor-coaching-1"')
  );
  assert.match(openLegacy, /data-state="unlocked"/);
  assert.match(openLegacy, /data-video-embed="https:\/\/www\.youtube-nocookie\.com\/embed\/IA7HdaQfdYU\?rel=0&amp;cc_load_policy=0"/);
  assert.match(openLegacy, /data-book-download="forge-family-legacy-blueprint"/);
  assert.match(openLegacy, /data-book-filename="Family-Legacy-Blueprint\.pdf"/);
  assert.match(openLegacy, />Download Family Legacy Blueprint \(PDF\)</);
  assert.match(openLegacy, /level-unlock-card__cta--secondary/);
  assert.equal(openLegacy.includes('/assets/forge-family-legacy-blueprint.pdf'), false);
  assert.equal(openLegacy.includes('href='), false);
  const aptAt = investor.indexOf('data-unlock-id="apartment-confidential"');
  const legacyAt = investor.indexOf('data-unlock-id="investor-family-legacy-plan"');
  const call1 = investor.indexOf('data-unlock-id="investor-coaching-1"');
  const call2 = investor.indexOf('data-unlock-id="investor-coaching-2"');
  assert.ok(aptAt >= 0 && aptAt < legacyAt && legacyAt < call1 && call1 < call2);

  const mogul = unlocks.hubMarkup({ mogul: true });
  for (const spec of lessons.filter((item) => item.level === 'mogul')) {
    const card = mogul.slice(mogul.indexOf(`data-unlock-id="${spec.id}"`));
    assert.match(card, new RegExp('youtube-nocookie\\.com/embed/' + spec.youtubeId + '\\?rel=0&amp;cc_load_policy=0'));
    assert.match(card, /data-state="unlocked"/);
  }
  assert.equal(unlocks.hubMarkup({ investor: true }).includes('RbrVznBPPmw'), false);
  assert.equal(unlocks.hubMarkup({ investor: true }).includes('86C_2GtE8YI'), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets/forge-family-legacy-blueprint.pdf')), false);
});

test('Investor has two coaching cards and Mogul has three, each gated by its part', () => {
  const calls = [
    ['investor-coaching-1', 'investor', 'coaching', 'Investor Coaching Call #1 with John'],
    ['investor-coaching-2', 'investor', 'coaching', 'Investor Coaching Call #2 with John — Family Legacy Plan'],
    ['mogul-coaching-1', 'mogul', 'mogul-coaching', 'Mogul Coaching Call #1 with John — Divide & Conquer Strategy'],
    ['mogul-coaching-2', 'mogul', 'mogul-coaching', 'Mogul Coaching Call #2 with John — Transfer Rights'],
    ['mogul-coaching-3', 'mogul', 'mogul-coaching', 'Mogul Coaching Call #3 with John — Exotic Rights & Legacy'],
  ];
  assert.equal(unlocks.HUB_EXTRAS.some((item) => item.id === 'investor-coaching' || item.title === '3 Investor Coaching Calls'), false);
  for (const [id, level, part, title] of calls) {
    const card = unlocks.HUB_EXTRAS.find((item) => item.id === id);
    assert.ok(card, id);
    assert.equal(card.level, level);
    assert.equal(card.kind, 'coaching');
    assert.equal(card.coachingPart, part);
    assert.equal(card.blocksProgress, false);
    assert.equal(card.title, title);
    assert.match(card.body, /John Dessauer/);
    assert.match(card.body, /This does not change your lessons or your level\.$/);
    assert.equal(card.cta, 'Book a coaching call');
    assert.equal(card.href, undefined);
  }

  const investor = unlocks.hubMarkup({ investor: true });
  const investorCalls = investor.slice(
    investor.indexOf('data-unlock-id="investor-coaching-1"'),
    investor.indexOf('data-level="mogul"')
  );
  assert.equal((investorCalls.match(/data-coaching-part="coaching"/g) || []).length, 2);
  assert.equal(investorCalls.includes('data-coaching-part="mogul-coaching"'), false);
  assert.equal(investorCalls.includes('calendar.app'), false);

  const mogul = unlocks.hubMarkup({ mogul: true });
  const mogulCalls = mogul.slice(mogul.indexOf('data-unlock-id="mogul-coaching-1"'), mogul.indexOf('data-unlock-id="mogul-status"'));
  assert.equal((mogulCalls.match(/data-coaching-part="mogul-coaching"/g) || []).length, 3);
  assert.equal(mogulCalls.includes('calendar.app'), false);
  const order = ['mogul-divide-and-conquer', 'mogul-transfer-rights', 'mogul-exotic-rights', 'mogul-coaching-1', 'mogul-coaching-2', 'mogul-coaching-3', 'mogul-status'];
  let at = 0;
  for (const id of order) {
    const next = mogul.indexOf(`data-unlock-id="${id}"`, at);
    assert.ok(next >= at, id);
    at = next + 1;
  }
});

test('member pages link to the hub, and the hub is gated', () => {
  for (const page of ['education.html', 'dashboard.html']) {
    const html = read(page);
    assert.match(html, /<script src="\/assets\/js\/level-unlocks\.js"><\/script>/);
    assert.match(html, /<div id="level-unlocks"/);
    assert.match(html, /ForgeLevelUnlocks\.renderEntry\(document\.getElementById\('level-unlocks'\), badges\)/);
    assert.equal(html.includes("ForgeLevelUnlocks.render(document.getElementById('level-unlocks'), badges, localStorage)"), false);
    assert.match(html, /href="level-unlocks\.html"/);
  }

  const education = read('education.html');
  const loadModules = education.slice(education.indexOf('async function loadModules'), education.indexOf('function renderIncomeFilterTabs'));
  assert.match(loadModules, /ForgeLevelUnlocks\.renderEntry/);
  assert.ok(education.indexOf('if (!hasActiveMembership)') < education.indexOf('await loadModules()'));

  const dashboard = read('dashboard.html');
  const loadBadges = dashboard.slice(dashboard.indexOf('async function loadEducationBadges'), dashboard.indexOf('function escapeHtml'));
  assert.match(loadBadges, /ForgeLevelUnlocks\.renderEntry/);
  assert.ok(dashboard.indexOf('if (!hasActiveMembership)') < dashboard.indexOf('loadEducationBadges()'));

  const hub = read('level-unlocks.html');
  assert.match(hub, /<script src="\/assets\/js\/level-unlocks\.js"><\/script>/);
  assert.match(hub, /id="level-unlock-hub"/);
  assert.match(hub, /ForgeLevelUnlocks\.renderHub\(hub, list\.badges \|\| \{\}\)/);
  assert.match(hub, /\/api\/education-data\?action=list/);
  assert.match(hub, /\/api\/book-download\?book=' \+ encodeURIComponent\(book\) \+ '&part=' \+ encodeURIComponent\(part\)/);
  assert.match(hub, /part !== 'coaching' && part !== 'mogul-coaching'/);
  assert.match(hub, /\/api\/book-download\?book=' \+ encodeURIComponent\(book\)/);
  assert.equal(hub.includes('calendar.app'), false);
  assert.equal(hub.includes('3 Investor Coaching Calls'), false);
  assert.equal(hub.includes('forge-family-legacy-blueprint.pdf'), false);
  assert.match(hub, /noindex, nofollow/);
  assert.match(hub, /#0D1B2A|#F7F5F0|#C89B3C/);
  assert.equal(hub.includes('localStorage'), false);
  assert.equal(hub.includes('directedira32a69'), false);
  assert.match(hub, /class="nav-item active"><span class="nav-icon">🔓<\/span>Level Unlocks/);

  const edge = read('netlify/edge-functions/member-page.js');
  assert.match(edge, /'\/education\.html'/);
  assert.match(edge, /'\/dashboard\.html'/);
  assert.match(edge, /'\/level-unlocks\.html'/);
  assert.match(read('robots.txt'), /Disallow: \/level-unlocks\.html/);

  const scriptAllowed = new Set(['education.html', 'dashboard.html', 'level-unlocks.html']);
  const iraAllowed = new Set([path.join('unlocks', 'rookie.html')]);
  const pages = walk(ROOT, []).filter((file) => file.endsWith('.html'));
  for (const file of pages) {
    const rel = path.relative(ROOT, file);
    const html = fs.readFileSync(file, 'utf8');
    if (html.includes('level-unlocks.js')) assert.ok(scriptAllowed.has(rel), rel);
    if (html.includes('directedira32a69')) assert.ok(iraAllowed.has(rel), rel);
  }
});
