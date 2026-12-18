// Docked ARIS sidekick for FORGE member pages.
//
// The full command center stays on aris-coach.html. Everywhere else this
// drawer keeps the same sessionStorage chat (aris-chat-history) and the
// same Auto-navigate flag (forge-aris-autonav). Email me sends only to
// the signed-in member. Text, mail, charges, and email to anyone else
// stay refused by Operator Mode.
//
// No DOM is required to load the module. Node tests require() it.
// The browser script mounts itself unless the page is the command center.

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ForgeArisSidekick = api;
  if (typeof document !== 'undefined') {
    var boot = function () { api.mount(document); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SESSION_KEY = 'aris-chat-history';
  var OPEN_KEY = 'forge-aris-sidekick-open';
  var REFUSAL = 'ARIS does not send email, text, or mail, and does not start a paid lookup from Operator Mode. The draft stays in your FORGE account.';

  var HOST_PAGES = [
    'dashboard.html',
    'property-search.html',
    'deal-analyzer.html',
    'crm.html',
    'deal-network.html',
    'capital-radar.html',
    'lender-directory.html',
    'market-oracle.html',
    'document-vault.html',
    'education.html',
    'level-unlocks.html',
    'real-estate-lab.html',
    'marketing.html',
    'profile.html',
    'connect-bot.html',
  ];

  var PROMPTS = {
    'dashboard.html': ['Open Property Search', 'Open Deal Analyzer', 'Open My Entities'],
    'property-search.html': ['Open Deal Analyzer', 'Open Deal CRM', 'Take me to the Dashboard'],
    'deal-analyzer.html': ['Open Property Search', 'Open Deal CRM', 'Open Document Vault'],
    'crm.html': ['Open Property Search', 'Open Deal Analyzer', 'Take me to the Dashboard'],
    'deal-network.html': ['Open Deal CRM', 'Open Capital Radar', 'Take me to the Dashboard'],
    'capital-radar.html': ['Open Lender Directory', 'Open Deal CRM', 'Take me to the Dashboard'],
    'lender-directory.html': ['Open Capital Radar', 'Open My Profile', 'Take me to the Dashboard'],
    'market-oracle.html': ['Open Property Search', 'Open Deal Analyzer', 'Take me to the Dashboard'],
    'document-vault.html': ['Open Deal Analyzer', 'Open Deal CRM', 'Take me to the Dashboard'],
    'education.html': ['Open the Video Library', 'Open Coaching Replays', 'Take me to the Dashboard'],
    'level-unlocks.html': ['Open Education', 'Open the Dashboard', 'Open My Profile'],
    'real-estate-lab.html': ['Open Education', 'Open Deal Analyzer', 'Take me to the Dashboard'],
    'marketing.html': ['Review this page with me', 'Open Property Search', 'Take me to the Dashboard'],
    'profile.html': ['Open My Entities', 'Open the Dashboard', 'Open Property Search'],
    'connect-bot.html': ['Open My Profile', 'Open Property Search', 'Take me to the Dashboard'],
  };

  function operatorApi() {
    var g = typeof globalThis !== 'undefined' ? globalThis : {};
    if (g.ForgeArisOperator) return g.ForgeArisOperator;
    if (typeof require === 'function') {
      try { return require('./aris-operator.js'); }
      catch (err) { return null; }
    }
    return null;
  }

  function emailApi() {
    var g = typeof globalThis !== 'undefined' ? globalThis : {};
    if (g.ForgeArisEmail) return g.ForgeArisEmail;
    if (typeof require === 'function') {
      try { return require('./aris-email-self.js'); }
      catch (err) { return null; }
    }
    return null;
  }

  function verifyApi() {
    var g = typeof globalThis !== 'undefined' ? globalThis : {};
    if (g.ForgeMemberVerify) return g.ForgeMemberVerify;
    if (typeof require === 'function') {
      try { return require('./member-verify-email.js'); }
      catch (err) { return null; }
    }
    return null;
  }

  function noteEmailResult(button, payload) {
    var verify = verifyApi();
    if (!verify || typeof verify.attachUnverifiedHelp !== 'function') return;
    verify.attachUnverifiedHelp(button, payload);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pathOf(loc) {
    var path = '';
    if (typeof loc === 'string') path = loc;
    else if (loc && loc.pathname) path = loc.pathname;
    return String(path || '').split('?')[0].split('#')[0].toLowerCase();
  }

  function fileOf(loc) {
    return pathOf(loc).split('/').pop();
  }

  function isCommandCenter(loc) {
    return /(?:^|\/)aris-coach(?:\.html)?$/.test(pathOf(loc));
  }

  function shouldMount(loc) {
    return !isCommandCenter(loc);
  }

  function quickPrompts(file) {
    var name = fileOf(file || '');
    var list = PROMPTS[name] || ['Open the Dashboard', 'Open Property Search', 'Open My Profile'];
    return list.slice();
  }

  function readChatSession(storage) {
    if (!storage || typeof storage.getItem !== 'function') return { id: null, messages: [] };
    try {
      var raw = JSON.parse(storage.getItem(SESSION_KEY) || 'null');
      if (Array.isArray(raw)) return { id: null, messages: raw };
      if (raw && Array.isArray(raw.messages)) return { id: raw.id || null, messages: raw.messages };
    } catch (err) {}
    return { id: null, messages: [] };
  }

  function writeChatSession(storage, record) {
    if (!storage || typeof storage.setItem !== 'function') return false;
    var messages = record && Array.isArray(record.messages) ? record.messages : [];
    storage.setItem(SESSION_KEY, JSON.stringify({
      id: record && record.id ? record.id : null,
      messages: messages,
    }));
    return true;
  }

  function setSidekickOpen(storage, on) {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(OPEN_KEY, on ? '1' : '0');
    return true;
  }

  function sidekickShouldOpen(storage, search) {
    var q = String(search || '');
    if (/(?:^|[?&])from=aris(?:&|$)/.test(q)) return true;
    if (storage && typeof storage.getItem === 'function' && storage.getItem(OPEN_KEY) === '1') return true;
    return false;
  }

  function visibleText(message) {
    if (!message) return '';
    var content = message.content;
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    var parts = [];
    content.forEach(function (block) {
      if (block && block.type === 'text' && block.text) parts.push(block.text);
    });
    return parts.join('\n');
  }

  function transcriptPieces(messages) {
    var pieces = [];
    (messages || []).forEach(function (message) {
      var text = visibleText(message);
      if (!text) return;
      pieces.push({ role: message.role === 'assistant' ? 'aris' : 'user', text: text });
    });
    return pieces;
  }

  function actionsFromMessages(messages) {
    var op = operatorApi();
    if (!op || typeof op.extrasFromMessage !== 'function') return [];
    var actions = [];
    (messages || []).forEach(function (message) {
      var extras = op.extrasFromMessage(message);
      if (extras && extras.action) actions.push(extras.action);
    });
    return actions;
  }

  function planNavigation(action, storage) {
    var op = operatorApi();
    if (!op) return { go: false, href: action && action.href || '' };
    var plan = op.navigationPlan(action, storage);
    if (plan.go) setSidekickOpen(storage, true);
    return plan;
  }

  function messagesForModel(messages) {
    var memory = typeof globalThis !== 'undefined' ? globalThis.ForgeArisMemory : null;
    var list = Array.isArray(messages) ? messages.slice() : [];
    if (memory && typeof memory.trimMessagesToBudget === 'function') list = memory.trimMessagesToBudget(list);
    else if (list.length > 20) list = list.slice(list.length - 20);
    return list.map(function (message) {
      if (!message || (message.role !== 'user' && message.role !== 'assistant') || message.content == null) return null;
      return { role: message.role, content: message.content };
    }).filter(Boolean);
  }

  function isUuid(value) {
    return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  }

  function renderSidekickHtml(state) {
    var src = state || {};
    var open = !!src.open;
    var auto = !!src.autoNavigate;
    var prompts = Array.isArray(src.prompts) ? src.prompts : quickPrompts(src.page);
    var chips = prompts.map(function (text) {
      return '<button type="button" class="aris-sidekick-prompt" data-aris-prompt="' + esc(text) + '">' + esc(text) + '</button>';
    }).join('');
    return '' +
      '<button type="button" class="aris-sidekick-launcher" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="aris-sidekick-drawer" aria-label="' + (open ? 'Close ARIS' : 'Open ARIS') + '">' +
        '<span class="aris-sidekick-mark">ARIS</span>' +
      '</button>' +
      '<aside id="aris-sidekick-drawer" class="aris-sidekick-drawer" role="dialog" aria-label="ARIS"' + (open ? '' : ' hidden') + '>' +
        '<header class="aris-sidekick-head">' +
          '<div class="aris-sidekick-id"><span class="aris-sidekick-mark">ARIS</span><span class="aris-sidekick-sub">On this page</span></div>' +
          '<div class="aris-sidekick-tools">' +
            '<button type="button" class="aris-sidekick-autonav" data-aris-autonav aria-pressed="' + (auto ? 'true' : 'false') + '">' + (auto ? 'Auto-navigate on' : 'Auto-navigate off') + '</button>' +
            '<a class="aris-sidekick-full" data-aris-full href="aris-coach.html">Open ARIS</a>' +
            '<button type="button" class="aris-sidekick-close" data-aris-close aria-label="Close ARIS">Close</button>' +
          '</div>' +
        '</header>' +
        '<p class="aris-sidekick-status" data-aris-status hidden></p>' +
        '<div class="aris-sidekick-thread" data-aris-thread role="log" aria-live="polite"></div>' +
        '<div class="aris-sidekick-prompts" data-aris-prompts>' + chips + '</div>' +
        '<form class="aris-sidekick-form" data-aris-form>' +
          '<label class="aris-sidekick-label" for="aris-sidekick-input">Message ARIS</label>' +
          '<textarea id="aris-sidekick-input" data-aris-input rows="2" maxlength="2000" placeholder="Ask ARIS to open a page or keep going"></textarea>' +
          '<button type="submit" class="aris-sidekick-send" data-aris-send>Send</button>' +
        '</form>' +
      '</aside>';
  }

  function paintAuto(button, storage) {
    var op = operatorApi();
    var on = !!(op && op.autoNavigateEnabled(storage));
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
    button.textContent = on ? 'Auto-navigate on' : 'Auto-navigate off';
    return on;
  }

  function mount(doc, options) {
    var document = doc || (typeof globalThis !== 'undefined' ? globalThis.document : null);
    if (!document || !document.body || document.getElementById('aris-sidekick')) return null;
    var opts = options || {};
    var loc = opts.location || (typeof globalThis !== 'undefined' && globalThis.location) || { pathname: '', search: '' };
    if (!shouldMount(loc)) return null;
    var local = opts.localStorage || (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
    var session = opts.sessionStorage || (typeof globalThis !== 'undefined' ? globalThis.sessionStorage : null);
    var op = operatorApi();
    var open = sidekickShouldOpen(session, loc.search || '');
    var auto = !!(op && op.autoNavigateEnabled(local));
    var page = fileOf(loc);
    var root = document.createElement('div');
    root.id = 'aris-sidekick';
    root.className = 'aris-sidekick';
    root.setAttribute('data-open', open ? 'true' : 'false');
    root.innerHTML = renderSidekickHtml({
      open: open,
      autoNavigate: auto,
      prompts: quickPrompts(page),
      page: page,
    });
    document.body.appendChild(root);
    if (session) setSidekickOpen(session, open);

    var launcher = root.querySelector('.aris-sidekick-launcher');
    var drawer = root.querySelector('.aris-sidekick-drawer');
    var thread = root.querySelector('[data-aris-thread]');
    var statusEl = root.querySelector('[data-aris-status]');
    var input = root.querySelector('[data-aris-input]');
    var sendBtn = root.querySelector('[data-aris-send]');
    var autoBtn = root.querySelector('[data-aris-autonav]');
    var chat = readChatSession(session);
    var state = {
      id: chat.id,
      messages: chat.messages.slice(),
      persisted: chat.messages.length,
      busy: false,
    };

    function setStatus(text) {
      if (!text) {
        statusEl.hidden = true;
        statusEl.textContent = '';
        return;
      }
      statusEl.hidden = false;
      statusEl.textContent = text;
    }

    function save() {
      writeChatSession(session, state);
    }

    function setOpen(on) {
      root.setAttribute('data-open', on ? 'true' : 'false');
      launcher.setAttribute('aria-expanded', on ? 'true' : 'false');
      launcher.setAttribute('aria-label', on ? 'Close ARIS' : 'Open ARIS');
      if (on) drawer.removeAttribute('hidden');
      else drawer.setAttribute('hidden', '');
      setSidekickOpen(session, on);
      if (on && input) input.focus();
    }

    function bindEmailButton(button, text, docType) {
      if (!button || button.getAttribute('data-bound') === '1') return;
      button.setAttribute('data-bound', '1');
      button.addEventListener('click', function () {
        sendEmailControl(button, text, docType);
      });
    }

    async function sendEmailControl(button, text, docType) {
      var mail = emailApi();
      if (!mail) return;
      mail.paintEmailButton(button, { state: 'sending' });
      noteEmailResult(button, null);
      try {
        var token = await authToken();
        if (!token) {
          mail.paintEmailButton(button, { state: 'error', error: 'Log in again, then try Email me.' });
          noteEmailResult(button, null);
          return;
        }
        var payload = mail.payloadFromText(text, docType);
        if (payload.error) {
          mail.paintEmailButton(button, { state: 'error', error: payload.error });
          noteEmailResult(button, null);
          return;
        }
        var res = await fetch('/api/aris-email-self', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token,
          },
          body: JSON.stringify(payload),
        });
        var data = {};
        try { data = await res.json(); } catch (err) { data = {}; }
        if (!res.ok || !data.ok) {
          mail.paintEmailButton(button, { state: 'error', error: data.error || 'Could not send' });
          noteEmailResult(button, data);
          return;
        }
        mail.paintEmailButton(button, { state: 'sent', email: data.to });
        noteEmailResult(button, null);
      } catch (err) {
        mail.paintEmailButton(button, { state: 'error', error: 'Could not send' });
        noteEmailResult(button, null);
      }
    }

    function attachEmail(host, text, docType) {
      var mail = emailApi();
      if (!mail || !host || !String(text || '').trim()) return;
      var bar = document.createElement('div');
      bar.className = 'aris-email-bar';
      bar.innerHTML = mail.renderEmailButtonHtml({ state: 'idle', docType: docType || mail.inferDocType(text) });
      host.appendChild(bar);
      bindEmailButton(bar.querySelector('[data-aris-email]'), text, docType || mail.inferDocType(text));
    }

    function addBubble(role, text) {
      var aris = role === 'assistant' || role === 'aris';
      var bubble = document.createElement('div');
      bubble.className = 'aris-sidekick-msg ' + (aris ? 'aris' : 'user');
      var who = document.createElement('div');
      who.className = 'aris-sidekick-who';
      who.textContent = aris ? 'ARIS' : 'You';
      var body = document.createElement('div');
      body.className = 'aris-sidekick-body';
      body.textContent = text || '';
      bubble.appendChild(who);
      bubble.appendChild(body);
      if (aris) attachEmail(bubble, text);
      thread.appendChild(bubble);
      thread.scrollTop = thread.scrollHeight;
      return body;
    }

    function addCard(action, emailText) {
      if (!op || !action) return;
      var html = op.renderActionCardHtml(action);
      if (!html) return;
      var holder = document.createElement('div');
      holder.innerHTML = html;
      var card = holder.firstElementChild;
      if (!card) return;
      thread.appendChild(card);
      if (action.kind === 'loi') {
        var note = emailText || [action.title, action.detail, action.disclaimer].filter(Boolean).join('\n\n');
        var button = card.querySelector('[data-aris-email]');
        bindEmailButton(button, note, 'loi');
      }
      thread.scrollTop = thread.scrollHeight;
    }

    function paintStored() {
      thread.textContent = '';
      var shown = 0;
      state.messages.forEach(function (message) {
        var text = visibleText(message);
        var extras = op && op.extrasFromMessage ? op.extrasFromMessage(message) : null;
        if (text) {
          addBubble(message.role, text);
          shown += 1;
        } else if (extras && extras.document) {
          addBubble('assistant', extras.document);
          shown += 1;
        }
        if (extras && extras.action) {
          addCard(extras.action, extras.document || text);
          shown += 1;
        }
      });
      if (!shown) {
        var empty = document.createElement('p');
        empty.className = 'aris-sidekick-empty';
        empty.textContent = 'I stay with you on this page. Ask me to open a FORGE tool, or continue the chat you started.';
        thread.appendChild(empty);
      }
    }

    function memberWhy() {
      try {
        var why = JSON.parse(local.getItem('forge-member-why') || 'null');
        if (why && (why.q1 || why.q2 || why.q3 || why.experienceLevel || why.primaryStrategy || why.biggestObstacle)) return why;
      } catch (err) {}
      return null;
    }

    function waitForMemberstack() {
      return new Promise(function (resolve) {
        var start = Date.now();
        (function poll() {
          var ms = globalThis.$memberstackDom;
          if (ms && typeof ms.getMemberCookie === 'function') return resolve(ms);
          if (Date.now() - start > 1500) return resolve(null);
          setTimeout(poll, 100);
        })();
      });
    }

    async function authToken() {
      var ms = globalThis.$memberstackDom;
      if (!ms || typeof ms.getMemberCookie !== 'function') ms = await waitForMemberstack();
      if (!ms) return '';
      try { return (await ms.getMemberCookie()) || ''; }
      catch (err) { return ''; }
    }

    async function persistDelta(token) {
      if (!token || state.persisted >= state.messages.length) return;
      var memory = globalThis.ForgeArisMemory;
      var slice = state.messages.slice(state.persisted);
      var batch = slice.map(function (message) {
        if (memory && typeof memory.sanitizeMessageForStorage === 'function') return memory.sanitizeMessageForStorage(message);
        if (!message || (message.role !== 'user' && message.role !== 'assistant')) return null;
        return { role: message.role, content: message.content };
      }).filter(Boolean);
      if (!batch.length) {
        state.persisted = state.messages.length;
        return;
      }
      var first = batch[0];
      var plain = memory && typeof memory.messagePlainText === 'function'
        ? memory.messagePlainText(first)
        : (typeof first.content === 'string' ? first.content : '');
      var body = {
        action: 'append',
        messages: batch,
        idempotencyKey: ('sidekick:' + state.persisted + ':' + batch.length + ':' + String(plain).slice(0, 24)).slice(0, 160),
      };
      if (isUuid(state.id)) body.conversationId = state.id;
      try {
        var res = await fetch('/api/aris-memory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify(body),
        });
        if (!res.ok) return;
        var data = await res.json();
        if (data && data.conversationId) state.id = data.conversationId;
        state.persisted = state.messages.length;
        save();
      } catch (err) {}
    }

    async function readSse(res, onText) {
      if (!res.body || typeof res.body.getReader !== 'function') {
        var fallback = await res.text();
        return { text: fallback, stopReason: null, toolBlocks: {} };
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var text = '';
      var stopReason = null;
      var toolBlocks = {};
      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        var events = buffer.split('\n\n');
        buffer = events.pop();
        events.forEach(function (evt) {
          var lines = evt.split('\n');
          var dataLine = '';
          for (var i = 0; i < lines.length; i++) if (lines[i].indexOf('data:') === 0) dataLine = lines[i];
          if (!dataLine) return;
          var jsonStr = dataLine.slice(5).trim();
          if (!jsonStr) return;
          var parsed;
          try { parsed = JSON.parse(jsonStr); } catch (err) { return; }
          if (parsed.type === 'content_block_start' && parsed.content_block && parsed.content_block.type === 'tool_use') {
            toolBlocks[parsed.index] = { id: parsed.content_block.id, name: parsed.content_block.name, jsonBuf: '' };
          } else if (parsed.type === 'content_block_delta' && parsed.delta) {
            if (parsed.delta.type === 'text_delta') {
              text += parsed.delta.text || '';
              onText(text);
            } else if (parsed.delta.type === 'input_json_delta' && toolBlocks[parsed.index]) {
              toolBlocks[parsed.index].jsonBuf += parsed.delta.partial_json || '';
            }
          } else if (parsed.type === 'message_delta' && parsed.delta && parsed.delta.stop_reason) {
            stopReason = parsed.delta.stop_reason;
          }
        });
      }
      return { text: text, stopReason: stopReason, toolBlocks: toolBlocks };
    }

    async function runOperator(name, input, token) {
      if (!op) return { ok: false, operator: true, error: 'ARIS navigation is still loading. Refresh this page.' };
      if (op.isBlockedTool(name) || op.wantsOutbound(input, name)) {
        if (op.refusalFor) return op.refusalFor(name, input);
        return { ok: false, refused: true, operator: true, error: REFUSAL };
      }
      if (!op.isOperatorTool(name)) {
        return { error: 'That action stays on the full ARIS page. You can still open a FORGE page with navigate_forge. Do not invent pipeline data, and do not send email, text, mail, or a charge.' };
      }
      var res = await fetch('/api/aris-operator', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ tool: name, input: input || {} }),
      });
      var data = {};
      try { data = await res.json(); } catch (err) { data = { error: 'ARIS could not finish that.' }; }
      if (!res.ok && !data.error) data.error = 'ARIS could not finish that.';
      var view = op.modelView(data);
      op.applyClientEffects(data, { local: local, session: session });
      return view;
    }

    function leave(plan) {
      setStatus(plan.label || 'Moving you...');
      setSidekickOpen(session, true);
      setTimeout(function () {
        if (plan.href && plan.href.indexOf('://') === -1) globalThis.location.href = plan.href;
      }, 700);
    }

    async function streamLoop(token, depth) {
      if (depth > 4) {
        addBubble('assistant', 'I have gone as far as I should on this one. Tell me the page or the deal in one line.');
        state.messages.push({ role: 'assistant', content: 'I have gone as far as I should on this one. Tell me the page or the deal in one line.' });
        save();
        return;
      }
      setStatus(depth ? 'Working...' : '');
      var res = await fetch('/api/aris-stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-6',
          max_tokens: 2200,
          promptKey: 'coach',
          memberWhy: memberWhy(),
          messages: messagesForModel(state.messages),
          conversationId: isUuid(state.id) ? state.id : undefined,
          tools: op ? op.tools : [],
        }),
      });
      if (!res.ok) {
        var errBody = {};
        try { errBody = await res.json(); } catch (err) { errBody = {}; }
        var detail = (errBody.error && errBody.error.message) || errBody.message || errBody.error || ('HTTP ' + res.status);
        addBubble('assistant', res.status === 401 ? 'Log in again, then ask me from here.' : ('ARIS hit a snag: ' + detail));
        return;
      }
      var live = addBubble('assistant', '');
      var outcome = await readSse(res, function (text) { live.textContent = text; });
      if (outcome.stopReason !== 'tool_use') {
        var reply = (outcome.text || '').replace(/<<<DEAL_DATA[\s\S]*?DEAL_DATA>>>/g, '').trim() || 'ARIS did not return a response. Try again.';
        live.textContent = reply;
        state.messages.push({ role: 'assistant', content: reply });
        save();
        setStatus('');
        return;
      }
      var assistantContent = [];
      if (outcome.text) assistantContent.push({ type: 'text', text: outcome.text });
      else if (live.parentNode) live.parentNode.remove();
      var indexes = Object.keys(outcome.toolBlocks).map(Number).sort(function (a, b) { return a - b; });
      indexes.forEach(function (index) {
        var block = outcome.toolBlocks[index];
        var parsed = {};
        try { parsed = block.jsonBuf ? JSON.parse(block.jsonBuf) : {}; } catch (err) { parsed = {}; }
        block.input = parsed;
        assistantContent.push({ type: 'tool_use', id: block.id, name: block.name, input: parsed });
      });
      state.messages.push({ role: 'assistant', content: assistantContent });
      var leaving = null;
      for (var t = 0; t < indexes.length; t++) {
        var tool = outcome.toolBlocks[indexes[t]];
        setStatus('Working...');
        var view;
        try { view = await runOperator(tool.name, tool.input, token); }
        catch (err) { view = { error: 'That action did not finish.' }; }
        if (view.document) addBubble('assistant', view.document);
        if (view.action) {
          addCard(view.action, view.document);
          var plan = planNavigation(view.action, local);
          if (plan.go) leaving = plan;
          else if (view.action.navigate && view.action.href) setStatus('Auto-navigate is off. Tap the button to open it.');
        } else if (view.refused || view.error) {
          setStatus(view.error || REFUSAL);
        }
        state.messages.push({
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: tool.id, content: JSON.stringify(view) }],
        });
      }
      save();
      if (leaving) {
        leave(leaving);
        return;
      }
      await streamLoop(token, depth + 1);
    }

    async function sendText(text) {
      var clean = String(text || '').trim();
      if (!clean || state.busy) return;
      if (!op) {
        setStatus('ARIS navigation is still loading. Refresh this page.');
        return;
      }
      var empty = thread.querySelector('.aris-sidekick-empty');
      if (empty) empty.remove();
      state.busy = true;
      sendBtn.disabled = true;
      addBubble('user', clean);
      state.messages.push({ role: 'user', content: clean });
      save();
      input.value = '';
      setStatus('Working...');
      try {
        var token = await authToken();
        if (!token) {
          addBubble('assistant', 'Log in again, then ask me from here.');
          setStatus('');
        } else {
          await streamLoop(token, 0);
          await persistDelta(token);
        }
      } catch (err) {
        addBubble('assistant', 'Connection interrupted. Check your network and try again.');
        setStatus('');
      }
      state.busy = false;
      sendBtn.disabled = false;
    }

    launcher.addEventListener('click', function () {
      setOpen(root.getAttribute('data-open') !== 'true');
    });
    root.querySelector('[data-aris-close]').addEventListener('click', function () { setOpen(false); });
    autoBtn.addEventListener('click', function () {
      if (!op) return;
      op.setAutoNavigate(local, !op.autoNavigateEnabled(local));
      paintAuto(autoBtn, local);
    });
    root.querySelector('[data-aris-form]').addEventListener('submit', function (event) {
      event.preventDefault();
      sendText(input.value);
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendText(input.value);
      }
    });
    root.querySelector('[data-aris-prompts]').addEventListener('click', function (event) {
      var button = event.target.closest('[data-aris-prompt]');
      if (!button) return;
      sendText(button.getAttribute('data-aris-prompt'));
    });
    root.addEventListener('click', function (event) {
      if (event.target.closest('.aris-action-btn')) setSidekickOpen(session, true);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && root.getAttribute('data-open') === 'true') setOpen(false);
    });

    paintStored();
    paintAuto(autoBtn, local);
    return root;
  }

  return {
    SESSION_KEY: SESSION_KEY,
    OPEN_KEY: OPEN_KEY,
    HOST_PAGES: HOST_PAGES,
    REFUSAL: REFUSAL,
    isCommandCenter: isCommandCenter,
    shouldMount: shouldMount,
    quickPrompts: quickPrompts,
    readChatSession: readChatSession,
    writeChatSession: writeChatSession,
    setSidekickOpen: setSidekickOpen,
    sidekickShouldOpen: sidekickShouldOpen,
    visibleText: visibleText,
    transcriptPieces: transcriptPieces,
    actionsFromMessages: actionsFromMessages,
    planNavigation: planNavigation,
    messagesForModel: messagesForModel,
    renderSidekickHtml: renderSidekickHtml,
    mount: mount,
  };
});
