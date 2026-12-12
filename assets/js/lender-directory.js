// Lender Directory page. Calls /api/lender-directory and hands a lender to
// ARIS through the same localStorage key the dashboard quick chat uses.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ForgeLenderDirectory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var PAGE_SIZE = 25;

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
    var offices = (card.localOffices || []).map(function (office) {
      var hours = office.hours ? '<span class="ld-hours">' + escapeHtml(office.hours) + '</span>' : '';
      return '<li>' + escapeHtml(office.name ? office.name + ' — ' : '') + escapeHtml(addressLine(office)) + hours + '</li>';
    }).join('');
    var more = '';
    if (card.localOfficeCount > (card.localOffices || []).length) {
      more = '<button type="button" class="ld-more" data-lender="' + escapeHtml(card.id) + '">See all ' + card.localOfficeCount + ' locations</button>';
    }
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
      '<p class="ld-why">' + escapeHtml(card.why) + '</p>' +
      terms +
      statesNote +
      verified +
      hq +
      (offices ? '<ul class="ld-offices">' + offices + '</ul>' : '') +
      more +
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
        return;
      }
      status.textContent = 'Searching public lender records…';
      if (!append) {
        offset = 0;
        lastSection = '';
        results.innerHTML = '';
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
      if (!button) return;
      var id = button.getAttribute('data-lender');
      var res = await fetch('/api/lender-directory?lender=' + encodeURIComponent(id) + '&state=' + encodeURIComponent(stateSelect.value), {
        headers: { Authorization: 'Bearer ' + token },
      });
      var body = await res.json();
      if (!res.ok) return;
      var list = (body.offices || []).map(function (office) {
        var hours = office.hours ? '<span class="ld-hours">' + escapeHtml(office.hours) + '</span>' : '';
        return '<li>' + escapeHtml(office.name ? office.name + ' — ' : '') + escapeHtml(addressLine(office)) + hours + '</li>';
      }).join('');
      var card = button.closest('.ld-card');
      var existing = card.querySelector('.ld-offices');
      if (existing) existing.innerHTML = list;
      button.remove();
    });
  }

  return { ASSETS: ASSETS, STATES: STATES, askAris: askAris, renderCard: renderCard, start: start, escapeHtml: escapeHtml };
});
