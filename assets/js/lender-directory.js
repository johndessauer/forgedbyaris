// Lender Directory page. Calls /api/lender-directory and hands a lender to
// ARIS through the same localStorage key the dashboard quick chat uses.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ForgeLenderDirectory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var PAGE_SIZE = 25;
  var OFFICE_PREVIEW = 3;

  var TYPE_LABELS = {
    all: 'All lenders',
    bank: 'Banks',
    credit_union: 'Credit Unions',
    sba: 'SBA 7(a)/504 Lenders',
    agency: 'Agency Multifamily',
    private: 'Private / Investor Lenders',
    partner: 'FORGE Partners',
  };

  var ASSETS = [
    ['multifamily', 'Apartments / Multifamily (5+ units)'],
    ['self_storage', 'Self-Storage'],
    ['commercial', 'Commercial / Retail / Industrial'],
    ['construction', 'Construction & Development'],
    ['sba_commercial', 'SBA Commercial'],
    ['mh_rv', 'Mobile Home / RV Parks'],
    ['fix_and_flip', 'Fix & Flip / Rehab (1-4 units)'],
    ['dscr_rental', 'DSCR / Long-Term Rental (1-4 units)'],
    ['construction_1_4', 'Residential Construction (1-4 units)'],
  ];

  var RESIDENTIAL = {
    fix_and_flip: true,
    dscr_rental: true,
    construction_1_4: true,
  };

  var STATES = [
    ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'],
    ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'],
    ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'],
    ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'],
    ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'],
    ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'],
    ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'],
    ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'],
    ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'],
    ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'],
    ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'],
    ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'],
    ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
  ];

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function phoneHref(display) {
    var digits = String(display || '').replace(/\D/g, '');
    if (digits.length === 10) digits = '1' + digits;
    return digits ? 'tel:+' + digits : '';
  }

  function askAris(prompt, storage, location) {
    var text = String(prompt || '').trim();
    if (!text) return;
    (storage || localStorage).setItem('forge-quick-chat', text);
    (location || window.location).href = 'aris-coach.html';
  }

  function fillSelect(select, options, placeholder) {
    var html = '<option value="">' + escapeHtml(placeholder) + '</option>';
    for (var i = 0; i < options.length; i++) {
      html += '<option value="' + escapeHtml(options[i][0]) + '">' + escapeHtml(options[i][1]) + '</option>';
    }
    select.innerHTML = html;
  }

  function addressLine(parts) {
    return [parts.address, parts.city, parts.state, parts.zip].filter(Boolean).join(', ');
  }

  function formatVerified(iso) {
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!match) return String(iso || '');
    return months[Number(match[2]) - 1] + ' ' + Number(match[3]) + ', ' + match[1];
  }

  function rankedBy(quarter) {
    return quarter
      ? 'ranked by federal ' + quarter + ' call-report balances'
      : 'ranked by federal call-report balances';
  }

  function depositoryWho(type, capital) {
    var who = type === 'bank'
      ? 'local FDIC banks'
      : type === 'credit_union'
        ? 'local credit unions'
        : 'local banks and credit unions';
    if (capital === false) return who;
    return who.charAt(0).toUpperCase() + who.slice(1);
  }

  function onBooks(type, holding, quarter, capital) {
    return depositoryWho(type, capital) + ' actively holding ' + holding + ' on their own books, ' + rankedBy(quarter);
  }

  function resultsExplainer(asset, type, quarter, assetLabel) {
    if (type === 'partner') {
      return 'FORGE Partners included for ' + (assetLabel || 'this financing type') + '.';
    }
    if (asset === 'multifamily') {
      if (type === 'agency') return 'HUD / FHA MAP, Fannie Mae DUS, and Freddie Mac Optigo lenders approved to finance multifamily properties of 5 or more units.';
      if (type === 'sba') return 'SBA 7(a) and 504 programs finance small-business and owner-occupied commercial real estate; multifamily (5+ unit) listings here come from call reports and HUD, Fannie Mae, and Freddie Mac approvals.';
      if (type === 'private') return 'Private investor lenders are not ranked on multifamily call-report balances; 5+ unit results come from FDIC, NCUA, HUD, Fannie Mae, and Freddie Mac records.';
      if (type === 'all') return 'HUD, Fannie Mae, and Freddie Mac agency lenders, plus ' + onBooks('all', '5+ unit multifamily loans', quarter, false) + '.';
      return onBooks(type, '5+ unit multifamily loans', quarter) + '.';
    }
    if (asset === 'commercial') {
      if (type === 'sba') return 'SBA lenders with approved commercial real estate loans in this state, from SBA 7(a) and 504 FOIA records.';
      if (type === 'agency') return 'Commercial matches come from call-report commercial real estate balances and SBA commercial real estate loans, not from HUD, Fannie Mae, or Freddie Mac multifamily programs.';
      if (type === 'private') return 'Private investor lenders are not ranked on commercial call-report balances; commercial results come from FDIC, NCUA, and SBA records.';
      if (type === 'all') return onBooks('all', 'commercial real estate loans', quarter) + ', plus SBA lenders with commercial real estate loans in this state.';
      return onBooks(type, 'commercial real estate loans', quarter) + '.';
    }
    if (asset === 'construction') {
      if (type === 'sba' || type === 'agency' || type === 'private') return 'Construction and development matches are institutions holding construction and land development loans on their own books in federal call reports.';
      return onBooks(type, 'construction and land development loans', quarter) + '.';
    }
    if (asset === 'self_storage') {
      if (type === 'sba') return 'SBA lenders that funded self-storage loans in this state, from SBA FOIA records.';
      if (type === 'bank') return 'FDIC banks holding commercial real estate loans, listed for self-storage when no self-storage-coded SBA loan is on file for that bank.';
      if (type === 'credit_union' || type === 'agency' || type === 'private') return 'Self-storage matches are SBA lenders with self-storage loans in this state, with FDIC banks holding commercial real estate loans used only as a backfill.';
      return 'SBA lenders that funded self-storage loans in this state, with FDIC banks that hold commercial real estate loans included when no self-storage-coded SBA loan is on file.';
    }
    if (asset === 'sba_commercial') {
      return 'SBA 7(a) and 504 lenders with approved small-business loans in this state, ranked by approval count in SBA FOIA records.';
    }
    if (asset === 'mh_rv') {
      if (type === 'agency') return 'HUD / FHA MAP, Fannie Mae DUS, and Freddie Mac Optigo multifamily lenders, with Freddie Mac describing its Conventional lenders as covering manufactured housing communities; confirm park lending directly.';
      if (type === 'sba') return 'SBA lenders that funded RV park and campground loans in this state, from SBA FOIA records; confirm park lending directly.';
      if (type === 'bank' || type === 'credit_union') return onBooks(type, 'multifamily or commercial real estate loans', quarter) + ', listed for mobile-home and RV parks; confirm park lending directly.';
      return 'Agency multifamily lenders, SBA lenders with RV park and campground loans in this state, and local banks and credit unions holding multifamily or commercial real estate loans; confirm park lending directly.';
    }
    if (asset === 'fix_and_flip' || asset === 'dscr_rental' || asset === 'construction_1_4') {
      var product = asset === 'dscr_rental'
        ? 'DSCR long-term rental'
        : asset === 'construction_1_4'
          ? 'ground-up construction'
          : 'fix-and-flip rehab';
      var bankBook = asset === 'construction_1_4'
        ? 'active 1\u20134 family construction portfolios'
        : 'active 1\u20134 family real estate portfolios';
      if (type === 'private') return 'National private investor lenders offering ' + product + ' loans.';
      if (type === 'bank') {
        var confirm = asset === 'dscr_rental'
          ? 'confirm DSCR rental lending directly'
          : asset === 'construction_1_4'
            ? 'confirm investor construction lending directly'
            : 'confirm investor and rehab lending directly';
        return 'Local FDIC banks with ' + bankBook + ', ' + rankedBy(quarter) + '; ' + confirm + '.';
      }
      if (type === 'credit_union' || type === 'sba' || type === 'agency') {
        return 'This search lists national private investor lenders offering ' + product + ' loans and local FDIC banks with ' + bankBook + '.';
      }
      return 'National private investor lenders offering ' + product + ' loans, alongside local FDIC banks with ' + bankBook + '.';
    }
    return 'Lenders matched from public federal records and lender websites for ' + (assetLabel || 'this financing type') + '.';
  }

  function resultsSummary(input) {
    var query = input || {};
    var type = query.type || 'all';
    var typeLabel = TYPE_LABELS[type] || '';
    var title = [query.stateName, query.assetLabel, typeLabel].filter(Boolean).join(' \u00b7 ');
    return {
      title: title,
      text: resultsExplainer(query.asset || '', type, query.quarter || '', query.assetLabel || ''),
    };
  }

  function renderSummary(input) {
    var summary = input && input.title != null ? input : resultsSummary(input);
    return '<h2 class="ld-summary-title">' + escapeHtml(summary.title) + '</h2>' +
      '<p class="ld-summary-text">' + escapeHtml(summary.text) + '</p>';
  }

  function renderOfficeItem(office) {
    var hours = office.hours ? '<span class="ld-hours">' + escapeHtml(office.hours) + '</span>' : '';
    return '<li>' + escapeHtml(office.name ? office.name + ' \u2014 ' : '') + escapeHtml(addressLine(office)) + hours + '</li>';
  }

  function officeCount(card, offices) {
    var count = Number(card && card.localOfficeCount);
    if (!isFinite(count) || count < offices.length) count = offices.length;
    return count;
  }

  function officeBlock(card, expanded) {
    var offices = (card && card.localOffices) || [];
    var total = officeCount(card, offices);
    var shown = expanded ? offices : offices.slice(0, OFFICE_PREVIEW);
    var list = shown.length ? '<ul class="ld-offices">' + shown.map(renderOfficeItem).join('') + '</ul>' : '';
    if (total <= OFFICE_PREVIEW) return list;
    var label = expanded ? 'Show fewer locations' : ('See all ' + total + ' locations');
    var embedded = offices.length >= total
      ? ' data-offices="' + escapeHtml(JSON.stringify(offices)) + '"'
      : '';
    return list +
      '<button type="button" class="ld-more" data-lender="' + escapeHtml((card && card.id) || '') + '" data-count="' + total + '"' + embedded + ' aria-expanded="' + (expanded ? 'true' : 'false') + '">' + label + '</button>';
  }

  function renderCard(card) {
    var badges = (card.badges || []).map(function (badge) {
      var partner = badge === 'FORGE Partner' ? ' ld-badge-partner' : '';
      return '<span class="ld-badge' + partner + '">' + escapeHtml(badge) + '</span>';
    }).join('');
    var programs = (card.programs || []).map(function (label) {
      return '<span class="ld-badge ld-badge-program">' + escapeHtml(label) + '</span>';
    }).join('');
    if (card.partnerBadge) {
      badges += '<span class="ld-badge ld-badge-partner">' + escapeHtml(card.partnerBadge) + '</span>';
    }
    var contact = '';
    if (card.contact && (card.contact.name || card.contact.title)) {
      contact += '<div class="ld-contact"><strong>' + escapeHtml(card.contact.name || '') + '</strong>';
      if (card.contact.title) contact += '<span>' + escapeHtml(card.contact.title) + '</span>';
      contact += '</div>';
    }
    if (card.phone) {
      contact += '<a class="ld-link" href="' + escapeHtml(phoneHref(card.phone)) + '">' + escapeHtml(card.phone) + '</a>';
    }
    if (card.email) {
      contact += '<a class="ld-link" href="mailto:' + escapeHtml(card.email) + '">' + escapeHtml(card.email) + '</a>';
    }
    if (card.website) {
      contact += '<a class="ld-link" href="' + escapeHtml(card.website) + '" target="_blank" rel="noopener noreferrer">Website</a>';
    }
    if (card.featured && card.referralUrl) {
      contact += '<a class="ld-link" href="' + escapeHtml(card.referralUrl) + '" target="_blank" rel="sponsored noopener noreferrer">Apply</a>';
    }
    var hq = card.hq && (card.hq.address || card.hq.city) ? '<div class="ld-hq">Headquarters: ' + escapeHtml(addressLine(card.hq)) + '</div>' : '';
    var lends = card.lendsOn
      ? '<p class="ld-lends"><span class="ld-lends-label">Lends on:</span> ' + escapeHtml(card.lendsOn) + '</p>'
      : '';
    var sources = (card.sources || []).map(function (source) {
      var label = source.id === 'lender-site' ? 'Lender website' : source.label;
      return '<a href="' + escapeHtml(source.url) + '" target="_blank" rel="noopener noreferrer">Source: ' + escapeHtml(label) + '</a>';
    }).join('');
    var terms = '';
    if (card.loanRange || card.ltvNote) {
      var bits = [];
      if (card.loanRange) bits.push('Loan size ' + card.loanRange);
      if (card.ltvNote) bits.push(card.ltvNote);
      terms = '<p class="ld-terms">' + escapeHtml(bits.join(' · ')) + '</p>';
    }
    var verified = card.verifiedAt
      ? '<p class="ld-verified">Details from the lender\'s website, verified ' + escapeHtml(formatVerified(card.verifiedAt)) + '; terms change, confirm with the lender</p>'
      : '';
    var statesNote = card.statesNote ? '<p class="ld-states">' + escapeHtml(card.statesNote) + '</p>' : '';
    var disclosure = card.partner && card.partnerDisclosure
      ? '<p class="ld-disclosure">' + escapeHtml(card.partnerDisclosure) + '</p>'
      : '';
    return '<article class="ld-card" data-id="' + escapeHtml(card.id) + '">' +
      '<header><h3>' + escapeHtml(card.name) + '</h3><div class="ld-badges">' + badges + programs + '</div></header>' +
      lends +
      '<p class="ld-why">' + escapeHtml(card.why) + '</p>' +
      terms +
      statesNote +
      verified +
      hq +
      officeBlock(card, false) +
      '<div class="ld-contact-row">' + contact + '</div>' +
      disclosure +
      '<footer><div class="ld-sources">' + sources + '</div>' +
      '<button type="button" class="ld-ask" data-prompt="' + escapeHtml(card.askAris || '') + '">Ask ARIS</button></footer>' +
      '</article>';
  }

  function start(options) {
    var opts = options || {};
    var doc = opts.document || document;
    var token = opts.token || '';
    var stateSelect = doc.getElementById('ld-state');
    var assetSelect = doc.getElementById('ld-asset');
    fillSelect(stateSelect, STATES, 'Select a state');
    fillSelect(assetSelect, ASSETS, 'What are you financing?');
    var offset = 0;
    var lastSection = '';

    function summaryQuery(body) {
      var dataAsOf = (body && body.dataAsOf) || {};
      return {
        stateName: (body && body.stateName) || '',
        asset: (body && body.asset) || assetSelect.value,
        assetLabel: (body && body.assetLabel) || '',
        type: doc.getElementById('ld-type').value || 'all',
        quarter: dataAsOf.quarter || '',
      };
    }

    function clearSummary() {
      var el = doc.getElementById('ld-summary');
      if (!el) return;
      el.hidden = true;
      el.innerHTML = '';
    }

    function showSummary(body) {
      var el = doc.getElementById('ld-summary');
      if (!el) return;
      el.innerHTML = renderSummary(summaryQuery(body));
      el.hidden = false;
    }

    function paintOffices(cardEl, button, offices, expanded, total) {
      var html = officeBlock({
        id: button.getAttribute('data-lender'),
        localOffices: offices,
        localOfficeCount: total,
      }, expanded);
      var list = cardEl.querySelector('.ld-offices');
      if (list) list.remove();
      button.insertAdjacentHTML('beforebegin', html);
      button.remove();
    }

    function storedOffices(button) {
      var raw = button.getAttribute('data-offices');
      if (!raw) return null;
      try {
        var parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : null;
      } catch (err) {
        return null;
      }
    }

    function residentialSelected() {
      return !!RESIDENTIAL[assetSelect.value];
    }

    function syncAssetChrome() {
      var minLabel = doc.getElementById('ld-min-label');
      var notice = doc.getElementById('ld-private-notice');
      var residential = residentialSelected();
      if (minLabel) minLabel.hidden = residential;
      if (notice) notice.hidden = !residential;
    }

    function params(nextOffset) {
      return new URLSearchParams({
        state: stateSelect.value,
        asset: assetSelect.value,
        type: doc.getElementById('ld-type').value || 'all',
        min: residentialSelected() ? '0' : (doc.getElementById('ld-min').value || '0'),
        q: doc.getElementById('ld-q').value || '',
        offset: String(nextOffset || 0),
        limit: String(PAGE_SIZE),
      });
    }

    async function search(append) {
      var status = doc.getElementById('ld-status');
      var results = doc.getElementById('ld-results');
      var more = doc.getElementById('ld-show-more');
      if (!stateSelect.value || !assetSelect.value) {
        status.textContent = 'Choose a state and what you are financing.';
        clearSummary();
        return;
      }
      status.textContent = 'Searching public lender records…';
      if (!append) {
        offset = 0;
        lastSection = '';
        results.innerHTML = '';
        clearSummary();
      }
      var res = await fetch('/api/lender-directory?' + params(offset).toString(), {
        headers: { Authorization: 'Bearer ' + token },
      });
      var body = {};
      try { body = await res.json(); } catch (err) { body = {}; }
      if (res.status === 401) {
        window.location.href = 'login.html';
        return;
      }
      if (res.status === 403) {
        window.location.href = body.paymentIssue ? 'billing.html?payment=failed' : 'signup.html';
        return;
      }
      if (!res.ok) {
        status.textContent = body.error || 'The lender directory could not be loaded.';
        return;
      }
      showSummary(body);
      var stamp = doc.getElementById('ld-as-of');
      if (stamp) stamp.textContent = body.dataAsOf && body.dataAsOf.label ? body.dataAsOf.label : '';
      var partner = doc.querySelector('[data-partner-hook="reserved"]');
      if (partner) partner.hidden = !(body.partnerCount > 0);
      if (!body.cards || !body.cards.length) {
        if (!append) results.innerHTML = '<p class="ld-empty">' + escapeHtml(body.emptyMessage || 'No lenders matched these filters. Try All lender types or a broader asset type.') + '</p>';
        status.textContent = body.total ? (body.total + ' lenders') : 'No matches';
        more.hidden = true;
        return;
      }
      var html = '';
      for (var i = 0; i < body.cards.length; i++) {
        var card = body.cards[i];
        if (card.section && card.section !== lastSection) {
          html += '<h2 class="ld-section">' + escapeHtml(card.section) + '</h2>';
          lastSection = card.section;
        }
        html += renderCard(card);
      }
      results.insertAdjacentHTML('beforeend', html);
      offset += body.cards.length;
      status.textContent = 'Showing ' + offset + ' of ' + body.total;
      more.hidden = !body.hasMore;
    }

    assetSelect.addEventListener('change', syncAssetChrome);
    syncAssetChrome();
    doc.getElementById('ld-search').addEventListener('click', function () { search(false); });
    doc.getElementById('ld-show-more').addEventListener('click', function () { search(true); });
    doc.getElementById('ld-results').addEventListener('click', async function (event) {
      var ask = event.target.closest('.ld-ask');
      if (ask) {
        askAris(ask.getAttribute('data-prompt'), opts.storage, opts.location);
        return;
      }
      var button = event.target.closest('.ld-more');
      if (!button || button.disabled) return;
      var cardEl = button.closest('.ld-card');
      var total = Number(button.getAttribute('data-count')) || 0;
      var expanded = button.getAttribute('aria-expanded') === 'true';
      var known = storedOffices(button);
      if (expanded) {
        paintOffices(cardEl, button, known || [], false, total);
        return;
      }
      if (known && known.length >= total && known.length > OFFICE_PREVIEW) {
        paintOffices(cardEl, button, known, true, total);
        return;
      }
      button.disabled = true;
      var id = button.getAttribute('data-lender');
      try {
        var res = await fetch('/api/lender-directory?lender=' + encodeURIComponent(id) + '&state=' + encodeURIComponent(stateSelect.value), {
          headers: { Authorization: 'Bearer ' + token },
        });
        var body = {};
        try { body = await res.json(); } catch (err) { body = {}; }
        if (!res.ok) return;
        paintOffices(cardEl, button, body.offices || [], true, total);
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    });
  }

  return {
    ASSETS: ASSETS,
    STATES: STATES,
    OFFICE_PREVIEW: OFFICE_PREVIEW,
    askAris: askAris,
    officeBlock: officeBlock,
    renderCard: renderCard,
    renderSummary: renderSummary,
    resultsSummary: resultsSummary,
    start: start,
    escapeHtml: escapeHtml,
  };
});
