// Save Search and Saved Searches. The live page calls mount(). The public
// preview calls renderPreview() with example data and does not need a login.

(function (root) {
  'use strict';

  var shared = root.ForgePropertyWatchShared;
  if (!shared) return;

  var STRATEGIES = ['prefore', 'listing', 'highequity', 'vacant', 'absentee', 'foreclosure', 'taxdelinquent', 'probate'];

  function el(html) {
    var wrap = document.createElement('div');
    wrap.innerHTML = html.trim();
    return wrap.firstChild;
  }

  function esc(value) {
    return shared.esc(value);
  }

  function money(n) {
    return shared.money(n);
  }

  function chip(id, on) {
    var label = shared.labelFor(id);
    return '<button type="button" class="pw-chip' + (on ? ' on' : '') + '" data-strategy="' + esc(id) + '">' + esc(label) + '</button>';
  }

  function choice(group, value, label, on) {
    return '<button type="button" class="pw-choice' + (on ? ' on' : '') + '" data-group="' + group + '" data-value="' + value + '">' + label + '</button>';
  }

  function stateFrom(data) {
    data = data || {};
    return {
      demo: !!data.demo,
      watches: data.watches || [],
      matches: data.matches || [],
      note: data.note || null,
      cap: data.cap != null ? data.cap : 2,
      used: data.used != null ? data.used : (data.watches || []).length,
      plan: data.plan || 'foundation',
      upgrade: data.upgrade || null,
      atLimit: !!data.atLimit,
      offer: data.offer || shared.offerCopy({}),
    };
  }

  function offerOf(state) {
    return (state && state.offer) || shared.offerCopy({});
  }

  function usageLine(state) {
    var plan = state.plan === 'empire' ? 'Empire' : 'Foundation';
    return 'You\'re using ' + state.used + ' of ' + state.cap + ' saved searches included in ' + plan;
  }

  function renderPanel(state) {
    var note = '';
    if (state.note && state.note.text) {
      note = '<section class="pw-note"><div class="pw-note-kicker">ARIS — new matches</div><p>'
        + esc(state.note.text) + '</p><div class="sig">— ARIS</div></section>';
    }
    var watches = state.watches.map(function (watch) {
      var pills = (watch.strategies || []).map(function (tag) {
        var label = tag.label || shared.labelFor(tag.id || tag);
        var color = tag.color || shared.colorFor(tag.id || tag);
        return '<span class="pw-pill" style="color:' + esc(color) + ';border-color:' + esc(color) + '">' + esc(label) + '</span>';
      }).join('');
      var badge = watch.status === 'paused'
        ? '<span class="pw-paused">PAUSED</span>'
        : (watch.newCount ? '<span class="pw-new">' + watch.newCount + ' new</span>' : '');
      var pauseLabel = watch.status === 'paused' ? 'Resume' : 'Pause';
      return '<article class="pw-watch' + (watch.status === 'paused' ? ' paused' : '') + '" data-id="' + esc(watch.id) + '">'
        + '<div class="pw-watch-top"><div><div class="pw-market">' + esc(watch.market) + '</div><div>' + pills + '</div>'
        + '<div class="pw-meta">' + esc(freqLabel(watch.frequency)) + ' digest · ' + esc(toneLabel(watch.tone)) + ' tone'
        + (watch.newCount ? ' · ' + watch.newCount + ' new' : '') + '</div></div>' + badge + '</div>'
        + '<div class="pw-row-actions">'
        + '<button type="button" data-act="pause">' + pauseLabel + '</button>'
        + '<button type="button" data-act="edit">Edit</button>'
        + '<button type="button" data-act="delete">Delete</button>'
        + '</div></article>';
    }).join('');
    var groups = {};
    state.matches.forEach(function (card) {
      var key = card.watchId || 'matches';
      if (!groups[key]) groups[key] = [];
      groups[key].push(card);
    });
    var matchHtml = '';
    Object.keys(groups).forEach(function (key) {
      var cards = groups[key];
      if (!cards.length) return;
      var market = (cards[0].city && cards[0].state) ? (cards[0].city + ', ' + cards[0].state) : '';
      matchHtml += '<div class="pw-match-head"><h2>NEW MATCHES</h2><div class="pw-sub">' + esc(market) + ' · last 24 hours</div></div>';
      cards.forEach(function (card) {
        var tag = (card.strategies && card.strategies[0]) || null;
        var tagLabel = tag ? (tag.label || shared.labelFor(tag.id || tag)) : '';
        var tagColor = tag ? (tag.color || shared.colorFor(tag.id || tag)) : '#C89B3C';
        var meta = [card.city, card.state, card.zip].filter(Boolean).join(', ');
        var facts = shared.bedsLine(card);
        var href = state.demo ? '#analyze-' + esc(card.radarId) : shared.analyzeUrl('', card);
        matchHtml += '<article class="pw-match"><div class="pw-match-body">'
          + '<div class="pw-new">NEW</div>'
          + '<div class="pw-match-title">' + esc(card.address) + '</div>'
          + '<div class="pw-meta">' + esc([meta, facts].filter(Boolean).join(' · ')) + '</div>'
          + '<div class="pw-price">' + esc(money(card.price)) + '</div>'
          + (tagLabel ? '<span class="pw-pill" style="color:' + esc(tagColor) + ';border-color:' + esc(tagColor) + '">' + esc(tagLabel) + '</span>' : '')
          + (card.owner ? '<div class="pw-meta">Owner: ' + esc(card.owner) + '</div>' : '')
          + '</div><a class="pw-analyze" data-demo="' + (state.demo ? '1' : '0') + '" href="' + href + '">Analyze in ARIS</a></article>';
      });
    });
    if (!matchHtml) matchHtml = '<div class="pw-empty">No new matches yet. ARIS will list them here when a saved search finds one.</div>';
    var intro = offerOf(state).panelIntro || 'FORGE checks these markets for new matches. A connected Grok Bot can monitor these same saved searches.';
    return '<div class="pw-panel">'
      + '<div class="pw-panel-head"><div><h2>SAVED SEARCHES</h2><div class="pw-sub">' + esc(usageLine(state)) + '</div>'
      + '<p class="pw-help">' + esc(intro) + '</p></div>'
      + '<button type="button" class="pw-add" data-act="add">+ Save another search<small>' + esc(offerOf(state).extraLine) + '</small></button></div>'
      + note + (watches || '<div class="pw-empty">No saved searches yet. Save a market from Search.</div>')
      + matchHtml
      + (state.demo ? '<div class="pw-example">Mockup — example data</div>' : '')
      + '</div>';
  }

  function freqLabel(value) {
    if (value === 'instant') return 'Instant';
    if (value === 'weekly') return 'Weekly';
    return 'Daily';
  }

  function toneLabel(value) {
    if (value === 'direct') return 'Direct';
    if (value === 'analytical') return 'Analytical';
    return 'Friendly';
  }

  function openPopover(anchor, draft, state, onSave) {
    closePopover();
    var selected = {};
    (draft.strategies || ['prefore']).forEach(function (id) { selected[id] = true; });
    var frequency = draft.frequency || 'daily';
    var tone = draft.tone || 'friendly';
    var email = draft.emailOptIn !== false && draft.emailOptIn !== undefined ? !!draft.emailOptIn : false;
    if (draft.emailOptIn === undefined) email = !!draft.prefillEmail;
    var box = el('<div class="pw-popover" role="dialog" aria-label="Save this search"></div>');
    function paint() {
      var ids = STRATEGIES.slice();
      Object.keys(selected).forEach(function (id) { if (ids.indexOf(id) === -1) ids.push(id); });
      var offer = offerOf(state);
      var limitNote = state.atLimit && state.upgrade && state.upgrade.message
        ? state.upgrade.message
        : offer.extraNote;
      box.innerHTML = '<h2>SAVE THIS SEARCH</h2>'
        + '<p>' + esc(offer.popoverIntro) + '</p>'
        + '<div class="pw-label">Market</div><div>' + esc(draft.market || 'Pick a market on the search form') + '</div>'
        + '<div class="pw-label">Strategy tags</div><div class="pw-chips">' + ids.map(function (id) { return chip(id, !!selected[id]); }).join('') + '</div>'
        + '<p class="pw-help">A property matches if it fits any selected strategy. Property Search still requires every lead type at once.</p>'
        + '<div class="pw-label">Digest frequency</div><div class="pw-chips">'
        + choice('frequency', 'instant', 'Instant', frequency === 'instant')
        + choice('frequency', 'daily', 'Daily', frequency === 'daily')
        + choice('frequency', 'weekly', 'Weekly', frequency === 'weekly')
        + '</div>'
        + '<div class="pw-label">ARIS message tone</div><div class="pw-chips">'
        + choice('tone', 'friendly', 'Friendly', tone === 'friendly')
        + choice('tone', 'direct', 'Direct', tone === 'direct')
        + choice('tone', 'analytical', 'Analytical', tone === 'analytical')
        + '</div>'
        + '<label class="pw-check"><input type="checkbox" data-email="' + (email ? '1' : '0') + '"' + (email ? ' checked' : '') + '> ' + esc(offer.emailCheckbox) + '</label>'
        + '<div class="pw-usage">' + esc(usageLine(state))
        + '<span>' + esc(limitNote) + '</span></div>'
        + '<div class="pw-error" hidden></div>'
        + '<div class="pw-actions"><button type="button" class="pw-btn ghost" data-act="cancel">Cancel</button>'
        + '<button type="button" class="pw-btn primary" data-act="save">Save Search</button></div>';
      var err = box.querySelector('.pw-error');
      box.querySelectorAll('[data-strategy]').forEach(function (button) {
        button.addEventListener('click', function () {
          var id = button.getAttribute('data-strategy');
          selected[id] = !selected[id];
          paint();
        });
      });
      box.querySelectorAll('[data-group]').forEach(function (button) {
        button.addEventListener('click', function () {
          var group = button.getAttribute('data-group');
          var value = button.getAttribute('data-value');
          if (group === 'frequency') frequency = value;
          if (group === 'tone') tone = value;
          paint();
        });
      });
      var check = box.querySelector('[data-email]');
      if (check) check.addEventListener('change', function () { email = check.checked; });
      box.querySelector('[data-act="cancel"]').addEventListener('click', closePopover);
      box.querySelector('[data-act="save"]').addEventListener('click', function () {
        var strategies = Object.keys(selected).filter(function (id) { return selected[id]; });
        if (!draft.market) { err.hidden = false; err.textContent = 'Enter a city, state, or ZIP first.'; return; }
        if (!strategies.length) { err.hidden = false; err.textContent = 'Pick at least one strategy.'; return; }
        if (state.atLimit && !draft.id) { err.hidden = false; err.textContent = 'You\'re at the saved search limit.'; return; }
        onSave({
          id: draft.id || '',
          market: draft.market,
          strategies: strategies,
          frequency: frequency,
          tone: tone,
          emailOptIn: email,
          filters: draft.filters || {},
        });
      });
    }
    paint();
    document.body.appendChild(box);
    var rect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 24, bottom: 80, width: 280, right: 300, top: 80 };
    var width = Math.min(420, window.innerWidth - 16);
    var left = rect.left;
    if (!rect.width) left = 16;
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
    box.style.left = left + 'px';
    box.style.top = '8px';
    var place = function () {
      var boxRect = box.getBoundingClientRect();
      var top = rect.bottom && rect.bottom > 0 ? rect.bottom + 8 : 8;
      if (top + boxRect.height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - boxRect.height - 8);
      box.style.top = top + 'px';
    };
    place();
    function onKey(event) {
      if (event.key === 'Escape') closePopover();
    }
    document.addEventListener('keydown', onKey);
    box.__pwKey = onKey;
  }

  function closePopover() {
    var open = document.querySelector('.pw-popover');
    if (!open) return;
    if (open.__pwKey) document.removeEventListener('keydown', open.__pwKey);
    if (open.parentNode) open.parentNode.removeChild(open);
  }

  function bind(panel, state, handlers) {
    panel.querySelectorAll('[data-act="pause"]').forEach(function (button) {
      button.addEventListener('click', function () {
        var id = button.closest('[data-id]').getAttribute('data-id');
        var watch = state.watches.filter(function (item) { return item.id === id; })[0];
        handlers.onPause(id, watch && watch.status === 'paused' ? 'resume' : 'pause');
      });
    });
    panel.querySelectorAll('[data-act="delete"]').forEach(function (button) {
      button.addEventListener('click', function () {
        handlers.onDelete(button.closest('[data-id]').getAttribute('data-id'));
      });
    });
    panel.querySelectorAll('[data-act="edit"], [data-act="add"]').forEach(function (button) {
      button.addEventListener('click', function () {
        var card = button.closest('[data-id]');
        handlers.onEdit(card ? card.getAttribute('data-id') : '', button);
      });
    });
    panel.querySelectorAll('.pw-analyze').forEach(function (link) {
      if (link.getAttribute('data-demo') !== '1') return;
      link.addEventListener('click', function (event) {
        event.preventDefault();
        var note = document.getElementById('pw-demo-toast');
        if (!note) note = el('<div id="pw-demo-toast" class="pw-usage">Example only. On the live site this opens ARIS for this property.</div>');
        panel.insertBefore(note, panel.firstChild);
        note.scrollIntoView({ block: 'nearest' });
      });
    });
  }

  function paint(panel, state, handlers) {
    panel.innerHTML = renderPanel(state);
    bind(panel, state, handlers);
    var badge = document.getElementById('ps-watch-count');
    if (badge) {
      var total = state.watches.reduce(function (sum, watch) { return sum + (watch.newCount || 0); }, 0);
      badge.hidden = total <= 0;
      badge.textContent = String(total);
    }
  }

  async function api(token, method, body) {
    var res = await fetch('/api/property-watches' + (method === 'GET' ? '?action=list' : ''), {
      method: method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: token ? 'Bearer ' + token : '',
      },
      body: method === 'GET' ? undefined : JSON.stringify(body),
    });
    var data = {};
    try { data = await res.json(); } catch (err) { data = {}; }
    if (!res.ok) {
      var error = new Error(data.error || 'Request failed');
      error.payload = data;
      throw error;
    }
    return data;
  }

  function mount(options) {
    try { mountLive(options || {}); }
    catch (err) { console.error('saved searches', err && err.message ? err.message : err); }
  }

  function mountLive(options) {
    var button = document.getElementById('ps-watch-btn');
    var panel = document.getElementById('ps-watches-panel');
    var searchTab = document.getElementById('ps-tab-search');
    var watchTab = document.getElementById('ps-tab-watches');
    var content = document.querySelector('.ps-content');
    if (!button || !panel || !searchTab || !watchTab) return;
    var state = stateFrom({ demo: false, cap: 2, used: 0, plan: 'foundation' });

    function savedSearchesHash(hash) {
      var name = String(hash || '').replace(/^#/, '').toLowerCase();
      return name === 'saved-searches' || name === 'savedsearches' || name === 'watches' || name === 'my-watches';
    }

    function writeHash(which) {
      if (typeof history === 'undefined' || !history.replaceState || typeof window === 'undefined') return;
      var next = which === 'watches' ? '#saved-searches' : '';
      var current = window.location.hash || '';
      if (which !== 'watches' && !savedSearchesHash(current)) return;
      if (current === next) return;
      history.replaceState(null, '', window.location.pathname + window.location.search + next);
    }

    function show(which, syncHash) {
      var watches = which === 'watches';
      searchTab.classList.toggle('active', !watches);
      watchTab.classList.toggle('active', watches);
      if (content) content.hidden = watches;
      panel.hidden = !watches;
      if (syncHash !== false) writeHash(watches ? 'watches' : 'search');
    }

    searchTab.addEventListener('click', function () { show('search'); });
    watchTab.addEventListener('click', function () { show('watches'); });
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', function () {
        show(savedSearchesHash(window.location.hash) ? 'watches' : 'search', false);
      });
    }

    function handlers() {
      return {
        onPause: async function (id, action) {
          var token = options.getToken ? options.getToken() : '';
          try {
            await api(token, 'POST', { action: action, id: id });
            await refresh();
          } catch (err) { window.alert(err.message); }
        },
        onDelete: async function (id) {
          var token = options.getToken ? options.getToken() : '';
          try {
            await api(token, 'POST', { action: 'delete', id: id });
            await refresh();
          } catch (err) { window.alert(err.message); }
        },
        onEdit: function (id, anchorEl) {
          var watch = state.watches.filter(function (item) { return item.id === id; })[0];
          var draft = watch ? {
            id: watch.id,
            market: watch.market,
            strategies: (watch.strategies || []).map(function (tag) { return tag.id || tag; }),
            frequency: watch.frequency,
            tone: watch.tone,
            emailOptIn: watch.emailOptIn,
            filters: watch.filters || {},
          } : draftFromPage();
          openPopover(anchorEl || button, draft, state, async function (body) {
            var token = options.getToken ? options.getToken() : '';
            try {
              await api(token, 'POST', { action: body.id ? 'update' : 'create', id: body.id, market: body.market, strategies: body.strategies, frequency: body.frequency, tone: body.tone, emailOptIn: body.emailOptIn, filters: body.filters });
              closePopover();
              await refresh();
              show('watches');
            } catch (err) {
              var node = document.querySelector('.pw-popover .pw-error');
              if (node) { node.hidden = false; node.textContent = err.message; }
            }
          });
        },
      };
    }

    function draftFromPage() {
      var draft = options.getDraft ? options.getDraft() : { market: '', strategies: [], filters: {} };
      draft.prefillEmail = false;
      return draft;
    }

    async function refresh() {
      var token = options.getToken ? options.getToken() : '';
      if (!token) {
        panel.innerHTML = '<div class="pw-empty">Sign in on the live site to save a search. This preview can still show example saved searches from the public demo page.</div>';
        return;
      }
      try {
        state = stateFrom(await api(token, 'GET'));
        paint(panel, state, handlers());
      } catch (err) {
        panel.innerHTML = '<div class="pw-empty">' + esc(err.message) + '</div>';
      }
    }

    button.addEventListener('click', function () { handlers().onEdit(''); });
    if (typeof window !== 'undefined' && savedSearchesHash(window.location.hash)) show('watches');
    refresh();
  }

  function renderPreview(rootNode) {
    var data = shared.demoPayload();
    var state = stateFrom(data);
    var panel = rootNode.querySelector('[data-pw-panel]') || rootNode;
    function localHandlers() {
      return {
        onPause: function (id, action) {
          state.watches.forEach(function (watch) {
            if (watch.id === id) watch.status = action === 'pause' ? 'paused' : 'active';
          });
          paint(panel, state, localHandlers());
        },
        onDelete: function (id) {
          state.watches = state.watches.filter(function (watch) { return watch.id !== id; });
          state.matches = state.matches.filter(function (card) { return card.watchId !== id; });
          state.used = state.watches.length;
          state.atLimit = state.used >= state.cap;
          paint(panel, state, localHandlers());
        },
        onEdit: function (id, anchorEl) {
          var watch = state.watches.filter(function (item) { return item.id === id; })[0];
          var draft = watch ? {
            id: watch.id,
            market: watch.market,
            strategies: (watch.strategies || []).map(function (tag) { return tag.id; }),
            frequency: watch.frequency,
            tone: watch.tone,
            emailOptIn: watch.emailOptIn,
          } : { market: 'Milwaukee, WI', strategies: ['prefore', 'listing'], frequency: 'daily', tone: 'friendly', prefillEmail: true, filters: {} };
          openPopover(anchorEl || panel, draft, state, function (body) {
            if (!body.id && state.atLimit) return;
            closePopover();
            var tags = body.strategies.map(function (sid) {
              return { id: sid, label: shared.labelFor(sid), color: shared.colorFor(sid) };
            });
            if (body.id) {
              state.watches.forEach(function (watch) {
                if (watch.id !== body.id) return;
                watch.market = body.market;
                watch.frequency = body.frequency;
                watch.tone = body.tone;
                watch.emailOptIn = body.emailOptIn;
                watch.strategies = tags;
              });
            } else {
              state.watches.unshift({
                id: 'demo-new-' + state.watches.length,
                market: body.market,
                strategies: tags,
                frequency: body.frequency,
                tone: body.tone,
                emailOptIn: body.emailOptIn,
                status: 'active',
                newCount: 0,
              });
              state.used = state.watches.length;
              state.atLimit = state.used >= state.cap;
              if (state.atLimit) {
                state.upgrade = shared.capStatus(state.used, state.plan === 'empire', state.extraSlots || 0, state.offer).upgrade;
              }
            }
            paint(panel, state, localHandlers());
          });
        },
      };
    }
    paint(panel, state, localHandlers());
    function applyOfferNote() {
      var note = rootNode.querySelector('[data-pw-email-note]');
      if (!note) return;
      var on = offerOf(state).emailsEnabled;
      note.textContent = on
        ? 'The same three matches as Saved Searches. Email alerts are on for members who opt in.'
        : 'The same three matches as Saved Searches. Email alerts are coming soon.';
    }
    applyOfferNote();
    if (typeof fetch === 'function') {
      fetch('/api/property-watches?action=demo').then(function (res) {
        return res.ok ? res.json() : null;
      }).then(function (data) {
        if (!data || !data.offer) return;
        state.offer = data.offer;
        state.upgrade = data.upgrade || state.upgrade;
        paint(panel, state, localHandlers());
        applyOfferNote();
      }).catch(function () {});
    }
    var email = rootNode.querySelector('[data-pw-email]');
    if (email) {
      var html = shared.renderEmailHtml({
        matches: state.matches,
        note: state.note,
        market: 'Milwaukee, WI',
        frequency: 'daily',
        tone: 'friendly',
        origin: 'https://forgedbyaris.com',
        unsubscribeUrl: '#pause-example',
      });
      email.innerHTML = html;
      email.querySelectorAll('a').forEach(function (link) {
        if ((link.textContent || '').indexOf('Analyze') === -1) return;
        link.setAttribute('href', '#');
        link.addEventListener('click', function (event) { event.preventDefault(); });
      });
    }
    var open = rootNode.querySelector('[data-pw-open]');
    if (open) open.addEventListener('click', function () { localHandlers().onEdit('', open); });
  }

  root.ForgePropertyWatches = {
    mount: mount,
    renderPreview: renderPreview,
    renderPanel: renderPanel,
    closePopover: closePopover,
  };
}(typeof window !== 'undefined' ? window : globalThis));
