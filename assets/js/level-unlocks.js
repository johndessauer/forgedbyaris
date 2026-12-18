/* Member-facing level unlocks.
 *
 * Badges come from education-data.js `list`. A higher level counts for the
 * ones below it. These cards never gate a
 * lesson, a quiz, or the next badge. education-data.js remains the only
 * place that decides whether the next tier opens.
 *
 * Dashboard and Education show one entry card that links to
 * level-unlocks.html. That page lists every reward, including cards a
 * member previously dismissed. Dismiss state only hides optional cards
 * from render() and renderUnlock().
 *
 * Book cards open the member unlock pages. The PDF itself is not linked
 * here. Download goes through /api/book-download, which reads Netlify Blobs
 * after checking the same education badge. The Family Legacy Blueprint uses
 * that same Investor-or-higher check. Its button is a request, not a file URL.
 * Investor coaching is booked from level-unlocks.html through that same
 * function (?part=coaching). Mogul coaching uses ?part=mogul-coaching, which
 * the function refuses below Mogul. The calendar URL is not stored in this file.
 * Covers: /assets/real-estate-h2o-cover.jpg on the Rookie book card,
 * /assets/rookie-ira-lesson-thumbnail.png on the Self-Directed IRA lesson
 * card, /assets/apartment-confidential-cover-3d.jpg on the Investor book
 * card, /assets/investor-family-legacy-plan-thumbnail.png on the Family
 * Legacy Plan card, /assets/mogul-divide-and-conquer-thumbnail.png on the
 * Mogul Divide & Conquer lesson card, /assets/mogul-transfer-rights-thumbnail.png
 * on Transfer Rights, and /assets/mogul-exotic-rights-thumbnail.png on
 * Exotic Real Estate Rights.
 * The public page apartment-confidential.html keeps its own cover file.
 * Apartment Confidential's public PDF is not the member download.
 * The Empire lesson path stays behind the Empire plan.
 * Mogul and Investor video lessons play on the hub once that badge is earned.
 * The player matches the Rookie IRA lesson: youtube-nocookie embed, rel=0,
 * and cc_load_policy=0 so captions stay off until the member turns them on.
 * Each Investor coaching call and each Mogul coaching call is its own card.
 * The other Mogul perks are still noted on the hub and are not live links.
 * Each hub heading uses the same badge glyph as Dashboard, Education, and
 * Profile: Rookie 🔰, Investor 💼, Mogul 👑.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined') root.ForgeLevelUnlocks = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var DISMISS_KEY = 'forge_level_unlock_dismissed';
  var DIRECTED_IRA_URL = 'https://directedira32a69.referralrock.com/l/JOHNDESSAU79/';

  // Order in this array is the order a member sees earned cards.
  // Directed IRA options are the first Rookie unlock. The lesson is optional.
  var UNLOCKS = [
    {
      id: 'directed-ira-consult',
      level: 'rookie',
      kind: 'link',
      optional: true,
      blocksProgress: false,
      eyebrow: 'Rookie unlock · Optional',
      title: 'Directed IRA options',
      body: 'Explore your options for using a self-directed IRA, 401(k), or Solo 401(k) to invest in real estate. This does not change your lessons or your level.',
      disclosure: 'Directed IRA is an independent company. FORGE may receive a referral fee.',
      cta: 'Explore your options with Directed IRA',
      dismiss: 'Not now',
      href: DIRECTED_IRA_URL,
      external: true,
    },
    {
      id: 'rookie-ira-lesson',
      level: 'rookie',
      kind: 'link',
      optional: true,
      blocksProgress: false,
      eyebrow: 'Rookie unlock · Optional',
      title: 'Investing in Real Estate with Your IRA, 401(k), or Solo 401(k)',
      body: 'Watch a short ARIS lesson on using a self-directed IRA, 401(k), or Solo 401(k) to invest in real estate, 2026 rules, and questions to ask first. This does not change your lessons or your level.',
      disclosure: 'Educational overview only. Consult your own CPA or attorney.',
      cta: 'Watch the lesson',
      dismiss: 'Not now',
      href: '/unlocks/rookie#ira-lesson',
      external: false,
      cover: {
        src: '/assets/rookie-ira-lesson-thumbnail.png',
        alt: 'Lesson thumbnail: Real Estate with Your IRA or Solo-K, a Rookie unlock covering 2026 rules and limits',
        width: 1280,
        height: 720,
        kind: 'thumb',
      },
    },
    {
      id: 'real-estate-h2o',
      level: 'rookie',
      kind: 'link',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Rookie unlock',
      title: 'Real Estate H2O',
      body: 'You unlocked John\'s book. Open the page to download your copy.',
      disclosure: '',
      cta: 'Open your book',
      dismiss: '',
      href: '/unlocks/rookie',
      external: false,
      cover: {
        src: '/assets/real-estate-h2o-cover.jpg',
        alt: 'Cover of Real Estate H2O by John Dessauer: a marina and glass towers under the title Real Estate H2O',
        width: 800,
        height: 997,
        kind: 'flat',
      },
    },
    {
      id: 'apartment-confidential',
      level: 'investor',
      kind: 'link',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Investor unlock',
      title: 'Apartment Confidential',
      body: 'You unlocked John\'s book. Open the page to download your copy.',
      disclosure: '',
      cta: 'Open your book',
      dismiss: '',
      href: '/unlocks/investor',
      external: false,
      cover: {
        src: '/assets/apartment-confidential-cover-3d.jpg',
        alt: '3D cover of Apartment Confidential, a black hardcover by John Dessauer',
        width: 800,
        height: 1032,
        kind: '3d',
      },
    },
    {
      id: 'investor-family-legacy-plan',
      level: 'investor',
      kind: 'video',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Investor unlock · New',
      title: 'Family Legacy Plan: The Rockefeller Waterfall Method',
      body: 'Watch the ARIS lesson on how the Rockefellers kept wealth growing for six generations, get your step-by-step Family Legacy Blueprint, and book a coaching call with John Dessauer to get started. This does not change your lessons or your level.',
      lockedBody: 'The Family Legacy Plan unlocks at Investor, along with Apartment Confidential and your Investor Coaching Calls.',
      lockedCta: 'Earn Investor badge to unlock',
      disclosure: 'Educational overview only. Not legal, tax, insurance, or estate planning advice. Consult a qualified estate planning attorney, licensed insurance professional, and CPA.',
      cta: 'Watch the lesson + Book a Coaching Call',
      dismiss: '',
      href: '',
      youtubeId: 'IA7HdaQfdYU',
      watchUrl: 'https://www.youtube.com/watch?v=IA7HdaQfdYU',
      external: false,
      download: {
        book: 'forge-family-legacy-blueprint',
        label: 'Download Family Legacy Blueprint (PDF)',
        filename: 'Family-Legacy-Blueprint.pdf',
      },
      cover: {
        src: '/assets/investor-family-legacy-plan-thumbnail.png',
        alt: 'Lesson thumbnail: Family Legacy Plan, an Investor unlock. The Rockefeller Waterfall Method. A good person leaves an inheritance for their children\'s children.',
        width: 1280,
        height: 720,
        kind: 'thumb',
      },
    },
    {
      id: 'mogul-divide-and-conquer',
      level: 'mogul',
      kind: 'video',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Mogul unlock',
      title: 'Divide & Conquer',
      body: 'Watch the Mogul lesson on buying wholesale and selling retail, including the $2.5M profit in Lafayette, Indiana. This does not change your lessons or your level.',
      lockedBody: 'Divide & Conquer stays locked until the Mogul badge is earned. The other Mogul perks are noted below.',
      lockedCta: 'Earn Mogul badge to unlock',
      disclosure: 'Educational overview only.',
      cta: 'Watch the lesson',
      dismiss: '',
      href: '',
      youtubeId: 'uGEbgg8znAI',
      watchUrl: 'https://www.youtube.com/watch?v=uGEbgg8znAI',
      external: false,
      cover: {
        src: '/assets/mogul-divide-and-conquer-thumbnail.png',
        alt: 'Lesson thumbnail: Divide & Conquer, a Mogul unlock. Buy wholesale, sell retail. A $2.5M profit in Lafayette, Indiana.',
        width: 1280,
        height: 720,
        kind: 'thumb',
      },
    },
    {
      id: 'mogul-transfer-rights',
      level: 'mogul',
      kind: 'video',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Mogul unlock · New',
      title: 'Transfer Rights in Real Estate',
      body: 'Watch the Mogul lesson on how sophisticated commercial investors structure transfer rights so a property can keep paying even after it\'s sold, then book a coaching call with John Dessauer to walk through getting started on a real deal. This does not change your lessons or your level.',
      lockedBody: 'Transfer Rights in Real Estate stays locked until the Mogul badge is earned.',
      lockedCta: 'Earn Mogul badge to unlock',
      disclosure: 'Educational overview only. Not legal, tax, or investment advice. Consult a qualified commercial real estate attorney.',
      cta: 'Watch the lesson',
      dismiss: '',
      href: '',
      youtubeId: 'RbrVznBPPmw',
      watchUrl: 'https://www.youtube.com/watch?v=RbrVznBPPmw',
      external: false,
      cover: {
        src: '/assets/mogul-transfer-rights-thumbnail.png',
        alt: 'Lesson thumbnail: Transfer Rights in Real Estate, a Mogul unlock. Getting paid on future sales, even after you no longer own it.',
        width: 1280,
        height: 720,
        kind: 'thumb',
      },
    },
    {
      id: 'mogul-exotic-rights',
      level: 'mogul',
      kind: 'video',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Mogul unlock · New',
      title: 'Exotic Real Estate Rights: Air, Mineral, Oil & Gas, and Ground Rights',
      body: 'Watch the Mogul lesson on the "bundle of sticks" to discover the invisible layers of real estate—air, mineral, oil and gas, and ground rights—then book a coaching call with John Dessauer to review a property and get started. This does not change your lessons or your level.',
      lockedBody: 'Exotic Real Estate Rights stays locked until the Mogul badge is earned.',
      lockedCta: 'Earn Mogul badge to unlock',
      disclosure: 'Educational overview only. Not legal, tax, or investment advice. Consult a qualified real estate attorney and title company.',
      cta: 'Watch the lesson',
      dismiss: '',
      href: '',
      youtubeId: '86C_2GtE8YI',
      watchUrl: 'https://www.youtube.com/watch?v=86C_2GtE8YI',
      external: false,
      cover: {
        src: '/assets/mogul-exotic-rights-thumbnail.png',
        alt: 'Lesson thumbnail: Exotic Real Estate Rights, a Mogul unlock. Air, mineral, oil and gas, and ground rights.',
        width: 1280,
        height: 720,
        kind: 'thumb',
      },
    },
  ];

  // Hub-only rewards. Coaching never carries a calendar URL. Investor calls
  // ask /api/book-download?part=coaching. Mogul calls ask ?part=mogul-coaching.
  // The function checks the level again before it returns a booking link.
  var HUB_EXTRAS = [
    {
      id: 'investor-coaching-1',
      level: 'investor',
      kind: 'coaching',
      coachingPart: 'coaching',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Investor unlock',
      title: 'Investor Coaching Call #1 with John',
      body: 'A private 1:1 strategy and multifamily deal review with John Dessauer to help you move your next deal forward. This does not change your lessons or your level.',
      lockedBody: 'Investor Coaching Call #1 with John unlocks at Investor, along with Apartment Confidential.',
      lockedCta: 'Earn Investor badge to unlock',
      disclosure: '',
      cta: 'Book a coaching call',
      dismiss: '',
    },
    {
      id: 'investor-coaching-2',
      level: 'investor',
      kind: 'coaching',
      coachingPart: 'coaching',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Investor unlock',
      title: 'Investor Coaching Call #2 with John — Family Legacy Plan',
      body: 'A private 1:1 session with John Dessauer to walk through your Family Legacy Blueprint and get started. This does not change your lessons or your level.',
      lockedBody: 'Investor Coaching Call #2 with John unlocks at Investor, along with the Family Legacy Plan.',
      lockedCta: 'Earn Investor badge to unlock',
      disclosure: '',
      cta: 'Book a coaching call',
      dismiss: '',
    },
    {
      id: 'mogul-coaching-1',
      level: 'mogul',
      kind: 'coaching',
      coachingPart: 'mogul-coaching',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Mogul unlock',
      title: 'Mogul Coaching Call #1 with John — Divide & Conquer Strategy',
      body: 'A private 1:1 session with John Dessauer on scaling, repositioning, and Divide & Conquer deals. This does not change your lessons or your level.',
      lockedBody: 'Mogul Coaching Call #1 stays locked until the Mogul badge is earned.',
      lockedCta: 'Earn Mogul badge to unlock',
      disclosure: '',
      cta: 'Book a coaching call',
      dismiss: '',
    },
    {
      id: 'mogul-coaching-2',
      level: 'mogul',
      kind: 'coaching',
      coachingPart: 'mogul-coaching',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Mogul unlock',
      title: 'Mogul Coaching Call #2 with John — Transfer Rights',
      body: 'A private 1:1 session with John Dessauer to evaluate transfer rights and commercial deal structures. This does not change your lessons or your level.',
      lockedBody: 'Mogul Coaching Call #2 stays locked until the Mogul badge is earned.',
      lockedCta: 'Earn Mogul badge to unlock',
      disclosure: '',
      cta: 'Book a coaching call',
      dismiss: '',
    },
    {
      id: 'mogul-coaching-3',
      level: 'mogul',
      kind: 'coaching',
      coachingPart: 'mogul-coaching',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Mogul unlock',
      title: 'Mogul Coaching Call #3 with John — Exotic Rights & Legacy',
      body: 'A private 1:1 session with John Dessauer to review exotic property rights and multi-generational strategy. This does not change your lessons or your level.',
      lockedBody: 'Mogul Coaching Call #3 stays locked until the Mogul badge is earned.',
      lockedCta: 'Earn Mogul badge to unlock',
      disclosure: '',
      cta: 'Book a coaching call',
      dismiss: '',
    },
    {
      id: 'mogul-status',
      level: 'mogul',
      kind: 'status',
      optional: false,
      blocksProgress: false,
      eyebrow: 'Mogul unlock',
      title: 'Mogul status',
      body: 'Mogul is earned. Your badge stays on your account. Founder calls, mastermind events, and priority access to new opportunities are not live on this page yet.',
      lockedBody: 'Pass every Mogul topic you can take to earn this badge. The perks below are not live yet.',
      disclosure: '',
      cta: '',
      dismiss: '',
      perks: [
        'Mastermind-level events',
        'Priority access to new investment opportunities',
        '1-on-1 call with the FORGE Founder',
        'Mogul-exclusive special events',
        'Invitation to A Night of Divide & Conquer',
      ],
    },
  ];

  // Same glyphs as the member badge chips on dashboard.html, education.html, and profile.html.
  var LEVELS = [
    { id: 'rookie', label: 'Rookie', icon: '🔰' },
    { id: 'investor', label: 'Investor', icon: '💼' },
    { id: 'mogul', label: 'Mogul', icon: '👑' },
  ];

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function readDismissed(storage) {
    if (!storage || typeof storage.getItem !== 'function') return [];
    try {
      var parsed = JSON.parse(storage.getItem(DISMISS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter(function (id) { return typeof id === 'string'; }) : [];
    } catch (e) {
      return [];
    }
  }

  function dismiss(id, storage) {
    var next = readDismissed(storage);
    if (next.indexOf(id) === -1) next.push(id);
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(DISMISS_KEY, JSON.stringify(next));
    }
    return next;
  }

  function isEarned(unlock, badges) {
    var order = ['rookie', 'investor', 'mogul'];
    var need = order.indexOf(unlock.level);
    if (need < 0) return false;
    return order.some(function (tier, index) {
      return index >= need && badges && badges[tier];
    });
  }

  function levelLabel(id) {
    for (var i = 0; i < LEVELS.length; i++) {
      if (LEVELS[i].id === id) return LEVELS[i].label;
    }
    return id;
  }

  function cascadeBadges(badges) {
    var out = {
      rookie: !!(badges && badges.rookie),
      investor: !!(badges && badges.investor),
      mogul: !!(badges && badges.mogul),
    };
    if (out.mogul) out.investor = true;
    if (out.investor) out.rookie = true;
    return out;
  }

  function hubItems() {
    var items = [];
    LEVELS.forEach(function (level) {
      UNLOCKS.forEach(function (unlock) {
        if (unlock.level === level.id) items.push(unlock);
      });
      HUB_EXTRAS.forEach(function (unlock) {
        if (unlock.level === level.id) items.push(unlock);
      });
    });
    return items;
  }

  function summarize(badges) {
    var levels = cascadeBadges(badges);
    return {
      levels: levels,
      levelsEarned: LEVELS.filter(function (level) { return levels[level.id]; }).length,
      rewardsReady: hubItems().filter(function (item) { return isEarned(item, levels); }).length,
    };
  }

  function countPhrase(n, singular, plural) {
    return n + ' ' + (n === 1 ? singular : plural);
  }

  function visibleUnlocks(badges, storage) {
    var dismissed = readDismissed(storage);
    return UNLOCKS.filter(function (unlock) {
      if (!isEarned(unlock, badges)) return false;
      if (unlock.optional && dismissed.indexOf(unlock.id) !== -1) return false;
      return true;
    });
  }

  function videoEmbedUrl(youtubeId) {
    return 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(youtubeId) + '?rel=0&cc_load_policy=0';
  }

  function videoTriggerMarkup(unlock, part) {
    var embed = videoEmbedUrl(unlock.youtubeId);
    var attrs = ' data-video-lesson="' + escapeHtml(unlock.id) + '" data-video-embed="' + escapeHtml(embed) +
      '" data-video-title="' + escapeHtml(unlock.title) + '"';
    if (part === 'cover') {
      return '<button type="button" class="level-unlock-card__cover-link"' + attrs + ' aria-label="' +
        escapeHtml(unlock.cta || 'Watch the lesson') + '">' + coverImage(unlock) + '</button>';
    }
    return '<button type="button" class="level-unlock-card__cta"' + attrs + '>' + escapeHtml(unlock.cta) + '</button>';
  }

  function videoModalMarkup() {
    return '<div class="level-unlock-modal" data-video-modal hidden>' +
      '<button type="button" class="level-unlock-modal__backdrop" data-video-close aria-label="Close lesson"></button>' +
      '<div class="level-unlock-modal__panel" role="dialog" aria-modal="true" aria-labelledby="level-unlock-video-title">' +
        '<div class="level-unlock-modal__bar">' +
          '<h2 class="level-unlock-modal__title" id="level-unlock-video-title" data-video-title></h2>' +
          '<button type="button" class="level-unlock-modal__close" data-video-close>Close</button>' +
        '</div>' +
        '<div class="level-unlock-modal__frame">' +
          '<iframe title="Lesson" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function coachingPart(unlock) {
    if (unlock.coachingPart === 'mogul-coaching' || unlock.coachingPart === 'coaching') return unlock.coachingPart;
    return unlock.level === 'mogul' ? 'mogul-coaching' : 'coaching';
  }

  function downloadButtonMarkup(unlock) {
    if (!unlock.download || !unlock.download.book) return '';
    return '<button type="button" class="level-unlock-card__cta level-unlock-card__cta--secondary" data-book-download="' +
      escapeHtml(unlock.download.book) + '" data-book-filename="' + escapeHtml(unlock.download.filename || 'download.pdf') + '">' +
      escapeHtml(unlock.download.label || 'Download') + '</button>' +
      '<p class="level-unlock-card__status" data-download-status role="status"></p>';
  }

  function coachingButtonMarkup(unlock) {
    return '<button type="button" class="level-unlock-card__cta" data-coaching-book="apartment-confidential" data-coaching-part="' +
      escapeHtml(coachingPart(unlock)) + '">' + escapeHtml(unlock.cta) + '</button>' +
      '<p class="level-unlock-card__status" data-coaching-status role="status"></p>';
  }

  function actionMarkup(unlock) {
    if (unlock.kind === 'video' && unlock.youtubeId) return videoTriggerMarkup(unlock) + downloadButtonMarkup(unlock);
    // A placeholder is never an anchor, even if href is filled in later by mistake.
    if (unlock.kind === 'placeholder' || !unlock.href) {
      return '<button type="button" class="level-unlock-card__cta is-disabled" disabled aria-disabled="true">' +
        escapeHtml(unlock.cta) + '</button>';
    }
    var external = unlock.external ? ' target="_blank" rel="noopener"' : '';
    return '<a class="level-unlock-card__cta" href="' + escapeHtml(unlock.href) + '"' + external + '>' +
      escapeHtml(unlock.cta) + '</a>';
  }

  function coverKindClass(unlock) {
    if (!unlock.cover) return '';
    if (unlock.cover.kind === '3d') return ' level-unlock-card__cover--3d';
    if (unlock.cover.kind === 'thumb') return ' level-unlock-card__cover--thumb';
    return '';
  }

  function coverImage(unlock) {
    return '<img class="level-unlock-card__cover' + coverKindClass(unlock) + '" src="' + escapeHtml(unlock.cover.src) +
      '" alt="' + escapeHtml(unlock.cover.alt) + '" width="' + unlock.cover.width + '" height="' + unlock.cover.height + '">';
  }

  function coverMarkup(unlock) {
    if (!unlock.cover) return '';
    if (unlock.kind === 'video' && unlock.youtubeId) return videoTriggerMarkup(unlock, 'cover');
    var img = coverImage(unlock);
    if (unlock.href && !unlock.external) {
      return '<a class="level-unlock-card__cover-link" href="' + escapeHtml(unlock.href) + '">' + img + '</a>';
    }
    return img;
  }

  function cardMarkup(unlock) {
    var placeholder = unlock.kind !== 'video' && (unlock.kind === 'placeholder' || !unlock.href);
    var disclosure = unlock.disclosure
      ? '<p class="level-unlock-card__disclosure">' + escapeHtml(unlock.disclosure) + '</p>'
      : '';
    var dismissBtn = unlock.optional && unlock.dismiss
      ? '<button type="button" class="level-unlock-card__dismiss" data-dismiss-unlock="' + escapeHtml(unlock.id) + '">' +
        escapeHtml(unlock.dismiss) + '</button>'
      : '';
    return '<article class="level-unlock-card" data-unlock-id="' + escapeHtml(unlock.id) + '" data-level="' +
      escapeHtml(unlock.level) + '"' + (placeholder ? ' data-placeholder="true"' : '') + '>' +
      coverMarkup(unlock) +
      '<div class="level-unlock-card__copy">' +
        '<div class="level-unlock-card__eyebrow">' + escapeHtml(unlock.eyebrow) + '</div>' +
        '<h2 class="level-unlock-card__title">' + escapeHtml(unlock.title) + '</h2>' +
        '<p class="level-unlock-card__body">' + escapeHtml(unlock.body) + '</p>' +
        disclosure +
      '</div>' +
      '<div class="level-unlock-card__actions">' + actionMarkup(unlock) + dismissBtn + '</div>' +
      '</article>';
  }

  function markupFor(badges, storage) {
    return visibleUnlocks(badges, storage).map(cardMarkup).join('');
  }

  function entryMarkup(badges) {
    var summary = summarize(badges);
    return '<article class="level-unlock-entry">' +
      '<div class="level-unlock-entry__copy">' +
        '<div class="level-unlock-entry__eyebrow">Level Unlocks</div>' +
        '<h2 class="level-unlock-entry__title">Your rewards, in one place</h2>' +
        '<p class="level-unlock-entry__meta">' +
          escapeHtml(countPhrase(summary.levelsEarned, 'level earned', 'levels earned')) +
          ' · ' +
          escapeHtml(countPhrase(summary.rewardsReady, 'reward ready', 'rewards ready')) +
        '</p>' +
      '</div>' +
      '<a class="level-unlock-entry__cta" href="level-unlocks.html">Open Level Unlocks</a>' +
      '</article>';
  }

  function perkMarkup(unlock) {
    if (!unlock.perks || !unlock.perks.length) return '';
    return '<ul class="level-unlock-card__perks">' + unlock.perks.map(function (perk) {
      return '<li>' + escapeHtml(perk) + '</li>';
    }).join('') + '</ul>';
  }

  function hubActionMarkup(unlock, earned) {
    if (!earned) {
      var lockedLabel = unlock.lockedCta || ('Unlocks at ' + levelLabel(unlock.level));
      return '<button type="button" class="level-unlock-card__cta is-disabled" disabled aria-disabled="true">' +
        escapeHtml(lockedLabel) + '</button>';
    }
    if (unlock.kind === 'video' && unlock.youtubeId) return videoTriggerMarkup(unlock) + downloadButtonMarkup(unlock);
    if (unlock.kind === 'coaching') return coachingButtonMarkup(unlock);
    if (unlock.kind === 'status' || !unlock.href) {
      return '<span class="level-unlock-card__ready">Ready</span>';
    }
    return actionMarkup(unlock);
  }

  function hubCoverMarkup(unlock, earned) {
    if (!unlock.cover) return '';
    if (earned && unlock.kind === 'video' && unlock.youtubeId) return videoTriggerMarkup(unlock, 'cover');
    var img = coverImage(unlock);
    if (earned && unlock.href && !unlock.external) {
      return '<a class="level-unlock-card__cover-link" href="' + escapeHtml(unlock.href) + '">' + img + '</a>';
    }
    return img;
  }

  function hubCardMarkup(unlock, earned) {
    var body = earned ? unlock.body : (unlock.lockedBody || (unlock.title + ' unlocks at ' + levelLabel(unlock.level) + '.'));
    var disclosure = earned && unlock.disclosure
      ? '<p class="level-unlock-card__disclosure">' + escapeHtml(unlock.disclosure) + '</p>'
      : '';
    return '<article class="level-unlock-card ' + (earned ? 'is-unlocked' : 'is-locked') + '" data-unlock-id="' +
      escapeHtml(unlock.id) + '" data-level="' + escapeHtml(unlock.level) + '" data-state="' +
      (earned ? 'unlocked' : 'locked') + '">' +
      hubCoverMarkup(unlock, earned) +
      '<div class="level-unlock-card__copy">' +
        '<div class="level-unlock-card__eyebrow">' + escapeHtml(unlock.eyebrow) + '</div>' +
        '<h3 class="level-unlock-card__title">' + escapeHtml(unlock.title) + '</h3>' +
        '<p class="level-unlock-card__body">' + escapeHtml(body) + '</p>' +
        disclosure +
        perkMarkup(unlock) +
      '</div>' +
      '<div class="level-unlock-card__actions">' + hubActionMarkup(unlock, earned) + '</div>' +
      '</article>';
  }

  // Permanent catalog. Dismissed ids in localStorage are ignored on purpose.
  function hubMarkup(badges) {
    var levels = cascadeBadges(badges);
    var earnedVideo = hubItems().some(function (item) {
      return item.kind === 'video' && item.youtubeId && isEarned(item, levels);
    });
    return '<div class="level-hub">' + LEVELS.map(function (level) {
      var earned = !!levels[level.id];
      var cards = hubItems().filter(function (item) { return item.level === level.id; });
      return '<section class="level-hub__section" data-level="' + escapeHtml(level.id) + '" data-state="' +
        (earned ? 'unlocked' : 'locked') + '">' +
        '<header class="level-hub__head">' +
          '<h2 class="level-hub__title">' +
            '<span class="level-hub__badge" aria-hidden="true">' + escapeHtml(level.icon) + '</span>' +
            '<span class="level-hub__label">' + escapeHtml(level.label) + ' Unlocks</span>' +
          '</h2>' +
          '<span class="level-hub__state ' + (earned ? 'is-unlocked' : 'is-locked') + '">' +
            (earned ? 'Unlocked' : 'Locked') +
          '</span>' +
        '</header>' +
        '<div class="level-hub__cards">' + cards.map(function (item) {
          return hubCardMarkup(item, earned);
        }).join('') + '</div>' +
        '</section>';
    }).join('') + '</div>' + (earnedVideo ? videoModalMarkup() : '');
  }

  function bindVideoLessons(container) {
    if (!container || typeof container.querySelector !== 'function') return;
    var doc = container.ownerDocument;
    var modal = container.querySelector('[data-video-modal]');
    if (doc && typeof doc.getElementById === 'function') {
      var stale = doc.getElementById('level-unlock-video-modal');
      if (stale && stale !== modal) stale.remove();
    }
    if (!modal) return;
    modal.id = 'level-unlock-video-modal';
    if (doc && doc.body && modal.parentNode !== doc.body) doc.body.appendChild(modal);
    var frame = modal.querySelector('iframe');
    var titleEl = modal.querySelector('[data-video-title]');
    function close() {
      modal.hidden = true;
      if (frame) frame.removeAttribute('src');
    }
    function open(trigger) {
      var embed = trigger.getAttribute('data-video-embed');
      if (!embed || !frame) return;
      var title = trigger.getAttribute('data-video-title') || 'Lesson';
      frame.src = embed;
      frame.title = title;
      if (titleEl) titleEl.textContent = title;
      modal.hidden = false;
      var closeBtn = modal.querySelector('.level-unlock-modal__close');
      if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus();
    }
    Array.prototype.forEach.call(container.querySelectorAll('[data-video-lesson]'), function (el) {
      el.addEventListener('click', function (event) {
        if (event && typeof event.preventDefault === 'function') event.preventDefault();
        open(el);
      });
    });
    Array.prototype.forEach.call(modal.querySelectorAll('[data-video-close]'), function (el) {
      el.addEventListener('click', close);
    });
    if (doc && typeof doc.addEventListener === 'function' && !doc.__forgeLevelVideoKeys) {
      doc.__forgeLevelVideoKeys = true;
      doc.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape' || typeof doc.getElementById !== 'function') return;
        var openModal = doc.getElementById('level-unlock-video-modal');
        if (!openModal || openModal.hidden) return;
        openModal.hidden = true;
        var iframe = openModal.querySelector('iframe');
        if (iframe) iframe.removeAttribute('src');
      });
    }
  }

  var CSS = [
    '#level-unlocks[hidden]{display:none !important;}',
    '#level-unlocks{margin:0 0 18px;}',
    '.level-unlock-entry{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px 18px;',
    'background:#0D1B2A;border:1px solid rgba(200,155,60,0.55);border-radius:12px;padding:14px 16px;}',
    '.level-unlock-entry__eyebrow{font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#C89B3C;margin-bottom:4px;}',
    '.level-unlock-entry__title{font-family:"Bebas Neue",sans-serif;font-weight:400;font-size:28px;letter-spacing:1px;line-height:1;color:#F7F5F0;margin:0 0 6px;}',
    '.level-unlock-entry__meta{margin:0;font-size:13px;line-height:1.4;color:#F7F5F0;}',
    '.level-unlock-entry__cta{display:inline-flex;align-items:center;justify-content:center;background:#C89B3C;color:#0D1B2A;',
    'font-family:"Bebas Neue",sans-serif;font-size:18px;letter-spacing:1.2px;text-decoration:none;padding:12px 18px;border-radius:8px;white-space:nowrap;}',
    '.level-unlock-entry__cta:hover{filter:brightness(1.06);}',
    '.level-hub{display:flex;flex-direction:column;gap:28px;}',
    '.level-hub__head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 12px;}',
    '.level-hub__title{display:flex;align-items:center;gap:12px;min-width:0;margin:0;font-family:"Bebas Neue",sans-serif;font-weight:400;font-size:32px;letter-spacing:1px;line-height:1;color:#F7F5F0;}',
    '.level-hub__badge{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:36px;height:36px;font-size:28px;line-height:1;letter-spacing:0;}',
    '.level-hub__label{min-width:0;}',
    '@media (max-width:640px){.level-hub__title{gap:10px;font-size:28px;}.level-hub__badge{width:32px;height:32px;font-size:24px;}}',
    '.level-hub__state{font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;}',
    '.level-hub__state.is-unlocked{color:#C89B3C;}',
    '.level-hub__state.is-locked{color:#9CA3AF;}',
    '.level-hub__cards{display:flex;flex-direction:column;gap:12px;}',
    '.level-unlock-card.is-locked{border-style:dashed;}',
    '.level-unlock-card__perks{margin:10px 0 0;padding-left:18px;color:#F7F5F0;font-size:13px;line-height:1.6;}',
    '.level-unlock-card__ready{display:inline-flex;align-items:center;justify-content:center;color:#0D1B2A;background:#C89B3C;',
    'font-family:"Bebas Neue",sans-serif;font-size:16px;letter-spacing:1.2px;padding:8px 12px;border-radius:8px;}',
    '.level-unlock-card__status{margin:0;min-height:1em;font-size:12px;line-height:1.4;color:#9CA3AF;}',
    '.level-unlock-card{display:flex;flex-wrap:wrap;gap:16px 20px;align-items:center;justify-content:space-between;',
    'background:var(--navy,#0f2035);border:1px solid rgba(200,155,60,0.45);border-radius:12px;padding:16px 18px;}',
    '.level-unlock-card__cover-link{flex:0 0 auto;line-height:0;}',
    '.level-unlock-card__cover{display:block;width:74px;height:auto;border-radius:3px;box-shadow:0 8px 18px rgba(0,0,0,0.4);}',
    '.level-unlock-card__cover--3d{width:86px;background:#fff;border-radius:8px;padding:4px;box-shadow:0 8px 18px rgba(0,0,0,0.28);}',
    '.level-unlock-card__cover--thumb{width:220px;max-width:100%;height:auto;border-radius:8px;object-fit:cover;}',
    'button.level-unlock-card__cover-link{background:transparent;border:0;padding:0;cursor:pointer;}',
    'button.level-unlock-card__cta{cursor:pointer;}',
    '.level-unlock-modal[hidden]{display:none !important;}',
    '.level-unlock-modal{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;padding:24px;}',
    '.level-unlock-modal__backdrop{position:absolute;inset:0;background:rgba(13,27,42,0.82);border:0;padding:0;cursor:pointer;}',
    '.level-unlock-modal__panel{position:relative;width:min(960px,100%);background:#0f2035;border:1px solid rgba(200,155,60,0.55);border-radius:12px;padding:16px 16px 18px;}',
    '.level-unlock-modal__bar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;}',
    '.level-unlock-modal__title{font-family:"Bebas Neue",sans-serif;font-weight:400;font-size:28px;letter-spacing:1px;color:#F7F5F0;margin:0;}',
    '.level-unlock-modal__close{background:transparent;border:1px solid rgba(255,255,255,0.16);color:#F7F5F0;font-family:Inter,sans-serif;font-size:12px;font-weight:600;padding:8px 12px;border-radius:8px;cursor:pointer;}',
    '.level-unlock-modal__frame{position:relative;width:100%;padding-top:56.25%;background:#0D1B2A;border-radius:8px;overflow:hidden;}',
    '.level-unlock-modal__frame iframe{position:absolute;inset:0;width:100%;height:100%;border:0;}',
    '@media (max-width:640px){.level-unlock-card__cover{width:64px}.level-unlock-card__cover--3d{width:74px}.level-unlock-card__cover--thumb{width:min(100%,280px)}.level-unlock-card__actions{flex:1 1 100%;}}',
    '.level-unlock-card[data-placeholder="true"]{border-style:dashed;}',
    '.level-unlock-card__copy{flex:1 1 280px;min-width:0;}',
    '.level-unlock-card__eyebrow{font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:var(--gold,#C89B3C);margin-bottom:6px;}',
    '.level-unlock-card__title{font-family:"Bebas Neue",sans-serif;font-weight:400;font-size:26px;letter-spacing:1px;line-height:1;color:var(--white,#fff);margin:0 0 8px;}',
    '.level-unlock-card__body{margin:0;font-size:13px;line-height:1.55;color:var(--grey-light,#9CA3AF);max-width:68ch;}',
    '.level-unlock-card__disclosure{margin:8px 0 0;font-size:12px;line-height:1.5;color:var(--grey,#6B7280);}',
    '.level-unlock-card__actions{display:flex;flex-direction:column;gap:8px;flex:0 0 230px;}',
    '.level-unlock-card__cta{display:inline-flex;align-items:center;justify-content:center;text-align:center;background:var(--gold,#C89B3C);color:var(--black,#0D1B2A);',
    'font-family:"Bebas Neue",sans-serif;font-size:16px;letter-spacing:1.2px;text-decoration:none;padding:12px 16px;border-radius:8px;border:1px solid transparent;}',
    '.level-unlock-card__actions .level-unlock-card__cta{width:100%;white-space:normal;}',
    '.level-unlock-card__cta--secondary{background:transparent;color:var(--gold,#C89B3C);border-color:rgba(200,155,60,0.55);}',
    '.level-unlock-card__cta.is-disabled,.level-unlock-card__cta:disabled{background:transparent;color:var(--grey,#6B7280);border-color:rgba(200,155,60,0.35);cursor:not-allowed;',
    'font-family:Inter,sans-serif;font-size:13px;font-weight:600;letter-spacing:0.2px;}',
    '.level-unlock-card__dismiss{background:transparent;border:1px solid rgba(255,255,255,0.12);color:var(--grey-light,#9CA3AF);font-family:Inter,sans-serif;',
    'font-size:12px;font-weight:600;padding:8px 12px;border-radius:8px;cursor:pointer;}',
    '.level-unlock-card__dismiss:hover{border-color:var(--gold,#C89B3C);color:var(--gold,#C89B3C);}',
  ].join('');

  function ensureStyles(doc) {
    if (!doc || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
    if (doc.getElementById('forge-level-unlock-styles')) return;
    var style = doc.createElement('style');
    style.id = 'forge-level-unlock-styles';
    style.textContent = CSS;
    var parent = doc.head || doc.documentElement;
    if (parent && typeof parent.appendChild === 'function') parent.appendChild(style);
  }

  function renderEntry(container, badges) {
    if (!container) return '';
    ensureStyles(container.ownerDocument);
    var html = entryMarkup(badges);
    show(container, html);
    return html;
  }

  function renderHub(container, badges) {
    if (!container) return '';
    ensureStyles(container.ownerDocument);
    var html = hubMarkup(badges);
    show(container, html);
    bindVideoLessons(container);
    return html;
  }

  function render(container, badges, storage) {
    if (!container) return '';
    ensureStyles(container.ownerDocument);
    var html = markupFor(badges, storage);
    container.innerHTML = html;
    if (html) {
      if (typeof container.removeAttribute === 'function') container.removeAttribute('hidden');
      container.hidden = false;
    } else {
      if (typeof container.setAttribute === 'function') container.setAttribute('hidden', '');
      container.hidden = true;
    }
    if (typeof container.querySelectorAll === 'function') {
      var buttons = container.querySelectorAll('[data-dismiss-unlock]');
      Array.prototype.forEach.call(buttons, function (button) {
        button.addEventListener('click', function () {
          dismiss(button.getAttribute('data-dismiss-unlock'), storage);
          render(container, badges, storage);
        });
      });
    }
    return html;
  }

  function show(container, html) {
    container.innerHTML = html;
    if (html) {
      if (typeof container.removeAttribute === 'function') container.removeAttribute('hidden');
      container.hidden = false;
    } else {
      if (typeof container.setAttribute === 'function') container.setAttribute('hidden', '');
      container.hidden = true;
    }
  }

  function bindDismiss(container, storage, rerender) {
    if (typeof container.querySelectorAll !== 'function') return;
    var buttons = container.querySelectorAll('[data-dismiss-unlock]');
    Array.prototype.forEach.call(buttons, function (button) {
      button.addEventListener('click', function () {
        dismiss(button.getAttribute('data-dismiss-unlock'), storage);
        rerender();
      });
    });
  }

  function renderUnlock(container, id, storage) {
    if (!container) return '';
    ensureStyles(container.ownerDocument);
    var unlock = null;
    for (var i = 0; i < UNLOCKS.length; i++) {
      if (UNLOCKS[i].id === id) unlock = UNLOCKS[i];
    }
    if (!unlock) return '';
    var hidden = unlock.optional && readDismissed(storage).indexOf(unlock.id) !== -1;
    var html = hidden ? '' : cardMarkup(unlock);
    show(container, html);
    bindDismiss(container, storage, function () { renderUnlock(container, id, storage); });
    return html;
  }

  return {
    DISMISS_KEY: DISMISS_KEY,
    DIRECTED_IRA_URL: DIRECTED_IRA_URL,
    UNLOCKS: UNLOCKS,
    HUB_EXTRAS: HUB_EXTRAS,
    CSS: CSS,
    readDismissed: readDismissed,
    dismiss: dismiss,
    isEarned: isEarned,
    cascadeBadges: cascadeBadges,
    hubItems: hubItems,
    summarize: summarize,
    videoEmbedUrl: videoEmbedUrl,
    visibleUnlocks: visibleUnlocks,
    cardMarkup: cardMarkup,
    entryMarkup: entryMarkup,
    hubMarkup: hubMarkup,
    markupFor: markupFor,
    render: render,
    renderEntry: renderEntry,
    renderHub: renderHub,
    renderUnlock: renderUnlock,
  };
});
