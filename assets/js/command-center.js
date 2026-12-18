/* FORGE CRM Command Center, Guided Setup, and Deal Detail bot verdict.
 * Rendering is XSS-safe: every bot- or member-supplied string is escaped
 * before it is written into HTML. The CRM page calls mount() after login. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined') root.ForgeCommandCenter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var STEPS = [
    { id: 'bot', title: 'Your Bot', lead: 'Name the bot that will work this pipeline with you.' },
    { id: 'market', title: 'Market', lead: 'Where you buy, which ZIP codes, and how far you will drive.' },
    { id: 'strategy', title: 'Strategy', lead: 'How you make money on a deal, and the monthly profit you want.' },
    { id: 'buy_box', title: 'Buy Box', lead: 'The rules your bot should use to score every deal and write every LOI.' },
  ];
  var CORE_INPUTS = [
    { key: 'arv', label: 'ARV', aliases: ['arv', 'after_repair_value', 'afterRepairValue'] },
    { key: 'purchase', label: 'Purchase Price', aliases: ['purchase_price', 'purchasePrice', 'asking_price', 'askingPrice', 'offer_price', 'offerPrice'] },
    { key: 'repairs', label: 'Repairs', aliases: ['repairs', 'rehab', 'repair_cost', 'repairCost', 'rehab_cost', 'rehabCost'] },
  ];

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatWhen(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try { return d.toLocaleString(); } catch (err) { return String(iso); }
  }

  function completedCount(steps) {
    var source = steps && typeof steps === 'object' ? steps : {};
    return STEPS.reduce(function (sum, step) { return sum + (source[step.id] === true ? 1 : 0); }, 0);
  }

  function progressLabel(count) {
    var n = Number(count) || 0;
    if (n < 0) n = 0;
    if (n > 4) n = 4;
    return n + ' of 4 steps done';
  }

  function kitLabel(version) {
    var raw = String(version == null ? '' : version).trim();
    return raw ? 'Kit v' + raw : 'Kit not installed';
  }

  function botStatusLabel(status) {
    return status && status.connected === true ? 'Connected' : 'Not connected';
  }

  function latestActivityLine(items) {
    var row = items && items[0];
    if (!row) return 'No bot activity yet';
    return String(row.title || 'Bot activity');
  }

  function firstValue(source, aliases) {
    if (!source || typeof source !== 'object') return '';
    for (var i = 0; i < aliases.length; i += 1) {
      var value = source[aliases[i]];
      if (value == null || value === '') continue;
      return String(value);
    }
    return '';
  }

  function missingDealInputs(deal, extra) {
    var source = Object.assign({}, extra || {}, deal || {});
    return CORE_INPUTS.filter(function (input) {
      return !firstValue(source, input.aliases);
    }).map(function (input) { return input.label; });
  }

  function dealNumbers(deal, extra) {
    var source = Object.assign({}, extra || {}, deal || {});
    return {
      arv: firstValue(source, CORE_INPUTS[0].aliases),
      purchase: firstValue(source, CORE_INPUTS[1].aliases),
      repairs: firstValue(source, CORE_INPUTS[2].aliases),
    };
  }

  function addressMatch(value, address) {
    var left = String(value || '').trim().toLowerCase();
    var right = String(address || '').trim().toLowerCase();
    if (!left || !right) return false;
    return left === right || left.indexOf(right) !== -1 || right.indexOf(left) !== -1;
  }

  function latestDealNote(input) {
    var opts = input || {};
    var deal = opts.deal || {};
    var address = deal.property_address || deal.address || '';
    var dealId = deal.id || '';
    var inbox = opts.inboxItems || [];
    var activity = opts.activityItems || [];
    var notes = opts.notes || [];
    var i;
    for (i = 0; i < inbox.length; i += 1) {
      var item = inbox[i] || {};
      var metaId = item.metadata && (item.metadata.deal_id || item.metadata.dealId);
      if ((dealId && metaId && String(metaId) === String(dealId)) || addressMatch(item.property_address, address)) {
        return {
          source: 'inbox',
          title: item.title || 'Note from your bot',
          body: item.draft_body || item.subtitle || '',
          when: item.updated_at || item.created_at || '',
        };
      }
    }
    for (i = 0; i < notes.length; i += 1) {
      var note = notes[i] || {};
      if (note.created_by === 'aris' && note.body) {
        return { source: 'note', title: 'Note from your bot', body: note.body, when: note.created_at || '' };
      }
    }
    for (i = 0; i < activity.length; i += 1) {
      var event = activity[i] || {};
      var hay = String(event.title || '') + ' ' + String(event.detail || '');
      if (address && hay.toLowerCase().indexOf(String(address).toLowerCase()) !== -1) {
        return { source: 'activity', title: event.title || 'Note from your bot', body: event.detail || '', when: event.created_at || '' };
      }
    }
    return null;
  }

  function dealPrompts(deal, extra) {
    var row = deal || {};
    var nums = dealNumbers(row, extra);
    var address = row.property_address || row.address || 'this property';
    var bits = [
      'Address: ' + address,
      'Deal type: ' + (row.deal_type || 'unknown'),
      'Stage: ' + (row.stage || 'unknown'),
    ];
    if (nums.arv) bits.push('ARV: ' + nums.arv);
    if (nums.purchase) bits.push('Purchase Price: ' + nums.purchase);
    if (nums.repairs) bits.push('Repairs: ' + nums.repairs);
    var facts = bits.join('\n');
    return {
      followUp: 'Draft a seller follow-up for this FORGE CRM deal and stage it in Agent Inbox. Do not send it.\n\n' + facts,
      loi: 'Draft an LOI for this FORGE CRM deal against my saved Buy Box and stage it in Agent Inbox. Do not send it.\n\n' + facts,
      ask: 'Look at this FORGE CRM deal, score it against my saved Buy Box, and tell me the next move.\n\n' + facts,
    };
  }

  function renderStrip(state) {
    var s = state || {};
    var bot = s.bot || {};
    var pending = Number(s.pendingCount) || 0;
    var done = Number(s.completedCount) || 0;
    var pct = Math.round((Math.max(0, Math.min(4, done)) / 4) * 100);
    var html = '';
    html += '<div class="cc-strip" id="command-center-strip">';
    html += '<a class="cc-card" href="/connect-bot" data-cc="bot">';
    html += '<div class="cc-kicker">Your Bot</div>';
    html += '<div class="cc-value">' + esc(botStatusLabel(bot)) + '</div>';
    html += '<div class="cc-meta">' + esc(kitLabel(bot.installed_version || bot.latest_version)) + '</div>';
    html += '<div class="cc-meta">' + esc(bot.last_seen_at ? 'Last active ' + formatWhen(bot.last_seen_at) : 'No check-in yet') + '</div>';
    html += '<div class="cc-link">Connect your bot</div>';
    html += '</a>';
    html += '<button type="button" class="cc-card" data-cc="inbox">';
    html += '<div class="cc-kicker">Needs You</div>';
    html += '<div class="cc-value">' + esc(String(pending)) + '</div>';
    html += '<div class="cc-meta">' + (pending === 1 ? 'draft waiting in Agent Inbox' : 'drafts waiting in Agent Inbox') + '</div>';
    html += '<div class="cc-link">Open Agent Inbox</div>';
    html += '</button>';
    html += '<button type="button" class="cc-card" data-cc="setup">';
    html += '<div class="cc-kicker">Guided Setup</div>';
    html += '<div class="cc-value">' + esc(progressLabel(done)) + '</div>';
    html += '<div class="cc-progress" aria-hidden="true"><span style="width:' + pct + '%"></span></div>';
    html += '<div class="cc-link">Open Guided Setup</div>';
    html += '</button>';
    html += '<button type="button" class="cc-card" data-cc="activity">';
    html += '<div class="cc-kicker">What Your Bot Did</div>';
    html += '<div class="cc-value cc-activity">' + esc(latestActivityLine(s.activityItems)) + '</div>';
    html += '<div class="cc-link">Open Activity Feed</div>';
    html += '</button>';
    html += '</div>';
    return html;
  }

  function field(id, label, value, placeholder, multiline) {
    var html = '<label class="form-label" for="' + esc(id) + '">' + esc(label) + '</label>';
    if (multiline) {
      html += '<textarea class="form-textarea" id="' + esc(id) + '" data-setup="' + esc(id) + '" placeholder="' + esc(placeholder || '') + '">' + esc(value || '') + '</textarea>';
    } else {
      html += '<input class="form-input" id="' + esc(id) + '" data-setup="' + esc(id) + '" value="' + esc(value || '') + '" placeholder="' + esc(placeholder || '') + '">';
    }
    return html;
  }

  function setupActions(step) {
    var html = '<div class="setup-actions">';
    html += '<button type="button" class="btn-primary" data-setup-save="' + esc(step) + '" data-done="1">Save and mark done</button>';
    html += '<button type="button" class="btn-secondary" data-setup-save="' + esc(step) + '" data-done="0">Save for later</button>';
    html += '</div>';
    return html;
  }

  function renderGuidedSetup(state) {
    var s = state || {};
    var box = s.buyBox || {};
    var steps = box.completed_steps || {};
    var html = '';
    html += '<div class="agent-toolbar">';
    html += '<div class="agent-toolbar-copy">';
    html += '<div class="agent-kicker">Guided Setup</div>';
    html += '<div class="agent-lead">Lock in your bot, market, strategy, and Buy Box. Your bot scores every deal against these rules.</div>';
    html += '</div>';
    html += '<div class="setup-progress-copy">' + esc(progressLabel(box.completed_count != null ? box.completed_count : completedCount(steps))) + '</div>';
    html += '</div>';
    if (s.unavailable) {
      html += '<div class="agent-unavailable" role="status">' + esc(s.unavailable) + '</div>';
      return html;
    }
    html += '<div class="setup-grid">';
    html += '<section class="setup-card" data-step="bot">';
    html += '<div class="setup-card-head"><div class="setup-title">Your Bot</div><span class="setup-flag' + (steps.bot ? ' done' : '') + '">' + (steps.bot ? 'Done' : 'Not done') + '</span></div>';
    html += '<p class="setup-lead">' + esc(STEPS[0].lead) + '</p>';
    html += field('setup-bot-name', 'Bot name', box.bot_name, 'e.g. Atlas');
    html += setupActions('bot');
    html += '</section>';

    html += '<section class="setup-card" data-step="market">';
    html += '<div class="setup-card-head"><div class="setup-title">Market</div><span class="setup-flag' + (steps.market ? ' done' : '') + '">' + (steps.market ? 'Done' : 'Not done') + '</span></div>';
    html += '<p class="setup-lead">' + esc(STEPS[1].lead) + '</p>';
    html += field('setup-primary-market', 'Primary market', box.primary_market, 'e.g. Northwest Indiana');
    html += field('setup-zips', 'Focus ZIP codes', box.focus_zip_codes, 'e.g. 46307, 46321');
    html += field('setup-drive', 'Max drive time', box.max_drive_time, 'e.g. 45 minutes');
    html += setupActions('market');
    html += '</section>';

    html += '<section class="setup-card" data-step="strategy">';
    html += '<div class="setup-card-head"><div class="setup-title">Strategy</div><span class="setup-flag' + (steps.strategy ? ' done' : '') + '">' + (steps.strategy ? 'Done' : 'Not done') + '</span></div>';
    html += '<p class="setup-lead">' + esc(STEPS[2].lead) + '</p>';
    html += field('setup-strategies', 'Strategies', box.strategies, 'e.g. Wholesale, fix and flip');
    html += field('setup-profit', 'Monthly profit goal', box.monthly_profit_goal, 'e.g. $10,000');
    html += setupActions('strategy');
    html += '</section>';

    html += '<section class="setup-card" data-step="buy_box">';
    html += '<div class="setup-card-head"><div class="setup-title">Buy Box</div><span class="setup-flag' + (steps.buy_box ? ' done' : '') + '">' + (steps.buy_box ? 'Done' : 'Not done') + '</span></div>';
    html += '<p class="setup-lead">' + esc(STEPS[3].lead) + '</p>';
    html += field('setup-summary', 'Buy Box summary', box.buy_box_summary, 'What you will buy, and what you will walk away from.', true);
    html += field('setup-offer', 'Max offer rule', box.max_offer_rule, 'e.g. 70% of ARV minus repairs');
    html += field('setup-fee', 'Min assignment fee', box.min_assignment_fee, 'e.g. $10,000');
    html += field('setup-dscr', 'Min DSCR', box.min_dscr, 'e.g. 1.25');
    html += field('setup-score', 'Deal score floor', box.deal_score_floor == null ? '' : box.deal_score_floor, '0 to 100');
    html += setupActions('buy_box');
    html += '</section>';
    html += '</div>';
    return html;
  }

  function renderDealNote(state) {
    var s = state || {};
    var html = '<div class="bot-note-card">';
    html += '<div class="bot-note-kicker">Note from your bot</div>';
    if (s.note && (s.note.body || s.note.title)) {
      html += '<div class="bot-note-title">' + esc(s.note.title || 'Note from your bot') + '</div>';
      if (s.note.body) html += '<div class="bot-note-body">' + esc(s.note.body) + '</div>';
      if (s.note.when) html += '<div class="bot-note-when">' + esc(formatWhen(s.note.when)) + '</div>';
    } else {
      var missing = s.missing && s.missing.length ? s.missing : ['ARV', 'Purchase Price', 'Repairs'];
      html += '<div class="bot-note-title">Need a few numbers to score this deal</div>';
      html += '<div class="bot-note-body">Add ' + esc(missing.join(', ')) + ' so your bot can score this deal against your Buy Box.</div>';
    }
    html += '</div>';
    return html;
  }

  function renderDealActions() {
    var html = '<div class="deal-bot-actions">';
    html += '<button type="button" class="btn-secondary" data-deal-bot="followup">Draft follow-up</button>';
    html += '<button type="button" class="btn-secondary" data-deal-bot="loi">Open LOI</button>';
    html += '<button type="button" class="btn-secondary" data-deal-bot="ask">Ask your bot</button>';
    html += '</div>';
    return html;
  }

  function stepPayload(step, done, rootEl) {
    var root = rootEl || (typeof document !== 'undefined' ? document : null);
    function val(id) {
      if (!root) return '';
      var el = root.querySelector ? root.querySelector('#' + id) : null;
      if (!el && root.getElementById) el = root.getElementById(id);
      return el ? String(el.value || '') : '';
    }
    var payload = { mark_step: step, mark_done: done === true };
    if (step === 'bot') payload.bot_name = val('setup-bot-name');
    if (step === 'market') {
      payload.primary_market = val('setup-primary-market');
      payload.focus_zip_codes = val('setup-zips');
      payload.max_drive_time = val('setup-drive');
    }
    if (step === 'strategy') {
      payload.strategies = val('setup-strategies');
      payload.monthly_profit_goal = val('setup-profit');
    }
    if (step === 'buy_box') {
      payload.buy_box_summary = val('setup-summary');
      payload.max_offer_rule = val('setup-offer');
      payload.min_assignment_fee = val('setup-fee');
      payload.min_dscr = val('setup-dscr');
      payload.deal_score_floor = val('setup-score');
    }
    return payload;
  }

  var mounted = null;

  function switchCrmTab(tab) {
    if (typeof window !== 'undefined' && typeof window.switchTab === 'function') window.switchTab(tab);
  }

  async function refreshStrip() {
    if (!mounted) return;
    var bot = {};
    var pendingCount = 0;
    var completedCountValue = 0;
    var activityItems = [];
    try { bot = await mounted.apiCall('bot-kit/status'); } catch (err) { bot = {}; }
    try {
      var inbox = await mounted.apiCall('agent-inbox?status=pending');
      pendingCount = inbox.pending_count || 0;
    } catch (err) { pendingCount = 0; }
    try {
      var box = await mounted.apiCall('buy-box');
      mounted.buyBox = box.buy_box || {};
      completedCountValue = box.completed_count || 0;
    } catch (err) {
      mounted.buyBox = mounted.buyBox || {};
    }
    try {
      var activity = await mounted.apiCall('agent-activity');
      activityItems = activity.items || [];
      mounted.activityItems = activityItems;
    } catch (err) { activityItems = []; }
    mounted.bot = bot;
    mounted.pendingCount = pendingCount;
    mounted.completedCount = completedCountValue;
    var root = document.getElementById('command-center-root');
    if (root) {
      root.innerHTML = renderStrip({
        bot: bot,
        pendingCount: pendingCount,
        completedCount: completedCountValue,
        activityItems: activityItems,
      });
    }
  }

  async function refreshSetup() {
    if (!mounted) return;
    var root = document.getElementById('setup-root');
    if (!root) return;
    try {
      var data = await mounted.apiCall('buy-box');
      mounted.buyBox = data.buy_box || {};
      mounted.completedCount = data.completed_count || 0;
      root.innerHTML = renderGuidedSetup({ buyBox: mounted.buyBox });
    } catch (err) {
      var message = err && err.message ? err.message : 'Could not load Guided Setup.';
      var unavailable = /not ready yet|503/i.test(message) ? message : '';
      root.innerHTML = renderGuidedSetup({ buyBox: {}, unavailable: unavailable || '' });
      if (!unavailable && mounted.showToast) mounted.showToast('Could not load Guided Setup: ' + message, true);
    }
  }

  function copyText(text, okMessage) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        if (mounted && mounted.showToast) mounted.showToast(okMessage || 'Copied');
      }).catch(function () {
        if (mounted && mounted.showToast) mounted.showToast('Could not copy that prompt', true);
      });
    }
  }

  async function saveStep(step, done) {
    var payload = stepPayload(step, done, document.getElementById('setup-root'));
    var data = await mounted.apiCall('buy-box', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    mounted.buyBox = data.buy_box || {};
    mounted.completedCount = data.completed_count || 0;
    await refreshSetup();
    await refreshStrip();
    if (mounted.showToast) mounted.showToast(done ? 'Saved and marked done' : 'Saved for later');
    return data;
  }

  function onStripClick(event) {
    var card = event.target.closest('[data-cc]');
    if (!card) return;
    var action = card.getAttribute('data-cc');
    if (action === 'inbox') switchCrmTab('inbox');
    if (action === 'setup') switchCrmTab('setup');
    if (action === 'activity') switchCrmTab('activity');
  }

  function onSetupClick(event) {
    var btn = event.target.closest('[data-setup-save]');
    if (!btn || !mounted) return;
    var step = btn.getAttribute('data-setup-save');
    var done = btn.getAttribute('data-done') === '1';
    saveStep(step, done).catch(function (err) {
      mounted.showToast(err.message || 'Could not save Guided Setup', true);
    });
  }

  function onDealClick(event) {
    var btn = event.target.closest('[data-deal-bot]');
    if (!btn || !mounted) return;
    var deal = mounted.activeDeal;
    if (!deal) return;
    var prompts = dealPrompts(deal);
    var action = btn.getAttribute('data-deal-bot');
    if (action === 'followup') copyText(prompts.followUp, 'Follow-up prompt copied for your bot');
    if (action === 'loi') copyText(prompts.loi, 'LOI prompt copied for your bot');
    if (action === 'ask') copyText(prompts.ask, 'Deal prompt copied for your bot');
  }

  async function showDeal(deal) {
    if (!mounted) return;
    mounted.activeDeal = deal || null;
    var actions = document.getElementById('deal-bot-actions');
    var noteRoot = document.getElementById('deal-bot-note');
    if (actions) {
      actions.style.display = deal ? 'flex' : 'none';
      actions.innerHTML = deal ? renderDealActions() : '';
    }
    if (!noteRoot) return;
    if (!deal) {
      noteRoot.innerHTML = '';
      noteRoot.style.display = 'none';
      return;
    }
    noteRoot.style.display = 'block';
    var inboxItems = [];
    var activityItems = mounted.activityItems || [];
    var notes = [];
    try {
      var inbox = await mounted.apiCall('agent-inbox?status=all');
      inboxItems = inbox.items || [];
    } catch (err) { inboxItems = []; }
    try {
      var activity = await mounted.apiCall('agent-activity');
      activityItems = activity.items || [];
    } catch (err) { activityItems = activityItems; }
    try {
      var noteData = await mounted.apiCall('crm-notes?deal_id=' + encodeURIComponent(deal.id));
      notes = noteData.notes || [];
    } catch (err) { notes = []; }
    var note = latestDealNote({ deal: deal, inboxItems: inboxItems, activityItems: activityItems, notes: notes });
    var missing = missingDealInputs(deal);
    noteRoot.innerHTML = renderDealNote({ note: note, missing: missing });
  }

  function mount(options) {
    mounted = {
      apiCall: options.apiCall,
      showToast: options.showToast || function () {},
      buyBox: {},
      bot: {},
      pendingCount: 0,
      completedCount: 0,
      activityItems: [],
      activeDeal: null,
    };
    var strip = document.getElementById('command-center-root');
    if (strip && !strip.getAttribute('data-bound')) {
      strip.setAttribute('data-bound', '1');
      strip.addEventListener('click', onStripClick);
    }
    var setup = document.getElementById('setup-root');
    if (setup && !setup.getAttribute('data-bound')) {
      setup.setAttribute('data-bound', '1');
      setup.addEventListener('click', onSetupClick);
    }
    var dealActions = document.getElementById('deal-bot-actions');
    if (dealActions && !dealActions.getAttribute('data-bound')) {
      dealActions.setAttribute('data-bound', '1');
      dealActions.addEventListener('click', onDealClick);
    }
    refreshStrip();
    return mounted;
  }

  function showSetup() {
    return refreshSetup();
  }

  return {
    STEPS: STEPS,
    esc: esc,
    formatWhen: formatWhen,
    completedCount: completedCount,
    progressLabel: progressLabel,
    kitLabel: kitLabel,
    botStatusLabel: botStatusLabel,
    latestActivityLine: latestActivityLine,
    missingDealInputs: missingDealInputs,
    dealNumbers: dealNumbers,
    latestDealNote: latestDealNote,
    dealPrompts: dealPrompts,
    renderStrip: renderStrip,
    renderGuidedSetup: renderGuidedSetup,
    renderDealNote: renderDealNote,
    renderDealActions: renderDealActions,
    stepPayload: stepPayload,
    mount: mount,
    showSetup: showSetup,
    showDeal: showDeal,
    refreshStrip: refreshStrip,
  };
});
