/* Homepage strategy tabs. Example cards only — not live listings. */
(function () {
  var RING = 239;
  var STRATEGIES = {
    rentals: {
      tab: 'tab-rentals',
      score: 81,
      grade: 'A',
      title: '918 Oak Street · Rental',
      meta: 'Example real estate deal · 3 bed / 2 bath · Rent $1,850 · found by Claude',
      numbers: [
        ['Rent', '$1,850'],
        ['DSCR', '1.28'],
        ['Cash flow', '$312']
      ],
      doc: 'PDF · rent-roll.pdf',
      found: 'found by Claude',
      bot: 'Claude',
      prompt: 'Find a rental that still cash-flows after vacancy in my Buy Box.',
      reply: 'Matched an Example rental at 918 Oak Street. Deal Score 81 / A. Rent still covers the payment after vacancy. I saved it for your review.',
      status: 'Saved to FORGE Command Center & Deal CRM'
    },
    flip: {
      tab: 'tab-flip',
      score: 78,
      grade: 'A',
      title: '441 Pine Ave · Fix & Flip',
      meta: 'Example real estate deal · 4 bed / 2 bath · Ask $214,000 · found by ChatGPT',
      numbers: [
        ['ARV', '$312,000'],
        ['Rehab', '$38,000'],
        ['Spread', '$41,000']
      ],
      doc: 'PDF · contractor-bid.pdf',
      found: 'found by ChatGPT',
      bot: 'ChatGPT',
      prompt: 'Score this flip against my rehab budget and ARV.',
      reply: 'Example Deal Score 78 / A. If rehab stays inside your Buy Box, the spread still works. A FORGE ARV is an estimate, not an appraisal. I attached the contractor bid for Ask ARIS.',
      status: 'Saved to FORGE Command Center & Deal CRM'
    },
    wholesale: {
      tab: 'tab-wholesale',
      score: 84,
      grade: 'A',
      title: '220 Lakeview Dr · Wholesale',
      meta: 'Example real estate deal · 3 bed / 1 bath · Ask $176,000 · found by Gemini',
      numbers: [
        ['MAO', '$148,000'],
        ['Spread', '$18,000'],
        ['Play', 'Absentee']
      ],
      doc: 'PDF · seller-notes.pdf',
      found: 'found by Gemini',
      bot: 'Gemini',
      prompt: 'Find a wholesale real estate deal I can assign this week.',
      reply: 'Matched an Example wholesale real estate deal at 220 Lakeview Dr. Deal Score 84 / A. The assignment spread fits your Buy Box. Ready for your approval.',
      status: 'Saved to FORGE Command Center & Deal CRM'
    },
    prefore: {
      tab: 'tab-prefore',
      score: 86,
      grade: 'A',
      title: '1842 Maple Ave · Pre-foreclosure',
      meta: 'Example real estate deal · 3 bed / 2 bath · Ask $289,000 · found by Grok Bot',
      numbers: [
        ['Equity', '42%'],
        ['Ask', '$289,000'],
        ['Play', 'Pre-foreclosure']
      ],
      doc: 'PDF · inspection-notes.pdf',
      found: 'found by Grok Bot',
      bot: 'Grok Bot',
      prompt: 'Find 4 pre-foreclosures under $400k in my market',
      reply: 'Found 4 Example pre-foreclosures under $400k. Top match: 1842 Maple Ave, Deal Score 86 / A. I attached the inspection PDF for Ask ARIS.',
      status: 'Saved to FORGE Command Center & Deal CRM'
    },
    creative: {
      tab: 'tab-creative',
      score: 73,
      grade: 'B+',
      title: '77 Birch Ct · Subject-to',
      meta: 'Example real estate deal · 3 bed / 2 bath · Existing loan on title · found by Claude',
      numbers: [
        ['Entry', '$12,500'],
        ['PITI', '$1,420'],
        ['Terms', 'Subject-to']
      ],
      doc: 'PDF · loan-statement.pdf',
      found: 'found by Claude',
      bot: 'Claude',
      prompt: 'Does this subject-to real estate deal still work if the seller wants terms?',
      reply: 'Example Deal Score 73 / B+. The existing loan can work if cash-to-seller stays inside your Buy Box. ARIS flagged two items to review before you approve.',
      status: 'Saved to FORGE Command Center & Deal CRM'
    },
    commercial: {
      tab: 'tab-commercial',
      score: 82,
      grade: 'A',
      title: '120 Market Street · Mixed-use commercial',
      meta: 'Example commercial real estate deal · Retail + 4 units · Ask $1,140,000 · found by ChatGPT',
      numbers: [
        ['NOI', '$81,400'],
        ['Cap Rate', '7.1%'],
        ['DSCR', '1.34']
      ],
      doc: 'PDF · Offering-Memo.pdf',
      found: 'found by ChatGPT',
      bot: 'ChatGPT',
      prompt: 'Pull off-market commercial real estate deals in my target market and attach the rent roll and offering memo for ARIS to review.',
      reply: 'Top Example commercial real estate deal: 120 Market Street, Deal Score 82 / A. NOI, cap rate, and DSCR are on the card. I attached Offering-Memo.pdf for Ask ARIS and saved the top opportunity for your approval.',
      status: 'Saved to FORGE Command Center & Deal CRM'
    }
  };

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function renderNumbers(rows) {
    var wrap = document.getElementById('heroNumbers');
    if (!wrap) return;
    wrap.textContent = '';
    rows.forEach(function (row) {
      var cell = document.createElement('div');
      var label = document.createElement('span');
      var value = document.createElement('strong');
      label.textContent = row[0];
      value.textContent = row[1];
      cell.appendChild(label);
      cell.appendChild(value);
      wrap.appendChild(cell);
    });
  }

  function apply(key) {
    var data = STRATEGIES[key];
    if (!data) return;
    var dash = Math.round((data.score / 100) * RING);
    var ring = document.getElementById('heroScoreRing');
    if (ring) ring.setAttribute('stroke-dasharray', dash + ' ' + RING);
    setText('heroScore', String(data.score));
    setText('heroGrade', data.grade + ' / 100');
    setText('heroDealTitle', data.title);
    setText('heroDealMeta', data.meta);
    setText('heroScoreChip', 'Deal Score ' + data.score + ' / ' + data.grade);
    setText('heroDocChip', data.doc);
    setText('heroFoundChip', data.found);
    setText('heroBotName', data.bot);
    setText('heroBotLabel', data.bot + ' · Just now');
    setText('heroPrompt', data.prompt);
    setText('heroReply', data.reply);
    setText('heroStatus', data.status);
    setText('heroSaved', 'Saved to FORGE Deal CRM');
    renderNumbers(data.numbers);

    var panel = document.getElementById('hero-showcase');
    if (panel) panel.setAttribute('aria-labelledby', data.tab);

    document.querySelectorAll('.home-strategy__pill').forEach(function (btn) {
      var on = btn.getAttribute('data-strategy') === key;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    });
  }

  function initPaste() {
    var button = document.getElementById('homePasteCopy');
    var prompt = document.getElementById('homePastePrompt');
    if (!button || !prompt) return;
    button.addEventListener('click', function () {
      var text = prompt.textContent || '';
      function done() {
        button.textContent = 'Copied';
        setTimeout(function () { button.textContent = 'Copy'; }, 1600);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(function () {});
      }
    });
  }

  function init() {
    initPaste();
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.home-strategy__pill'));
    if (!tabs.length) return;
    tabs.forEach(function (btn, index) {
      btn.addEventListener('click', function () {
        apply(btn.getAttribute('data-strategy'));
      });
      btn.addEventListener('keydown', function (event) {
        var next = index;
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % tabs.length;
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault();
        tabs[next].focus();
        apply(tabs[next].getAttribute('data-strategy'));
      });
    });
    apply('prefore');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
