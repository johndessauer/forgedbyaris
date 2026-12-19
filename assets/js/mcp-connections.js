/* Profile → Bot & AI Connections.
 * Renders the token list, the one-time secret, and the MCP endpoint.
 * The profile page calls mount() after the member session is ready.
 * No token is written to localStorage. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined') root.ForgeMcpConnections = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var SCOPES = [
    { id: 'account', label: 'Account', detail: 'Plan, credits, usage, and the top-up link' },
    { id: 'property', label: 'Property Search', detail: 'Free match counts, capped live searches, and saved leads' },
    { id: 'deals', label: 'Deals', detail: 'Saved analyses, the CRM pipeline, Deal CRM writes, and Agent Inbox drafts' },
    { id: 'owner', label: 'Owner contact', detail: 'A price quote only. No lookup is run' },
  ];

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function money(cents) {
    var n = Math.round(Number(cents) || 0);
    var abs = Math.abs(n);
    return (n < 0 ? '-' : '') + '$' + Math.floor(abs / 100) + '.' + String(abs % 100).padStart(2, '0');
  }

  function dollarsToCents(value) {
    var raw = String(value == null ? '' : value).trim();
    if (!raw) return { cents: null };
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) return { error: 'Enter a dollar amount like 50 or 50.00.' };
    var parts = raw.split('.');
    var dollars = parseInt(parts[0], 10);
    var fraction = parts[1] ? parseInt((parts[1] + '0').slice(0, 2), 10) : 0;
    return { cents: dollars * 100 + fraction };
  }

  function formatWhen(iso) {
    if (!iso) return 'Never';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return 'Never';
    try { return d.toLocaleString(); } catch (err) { return iso; }
  }

  function scopeLabel(id) {
    for (var i = 0; i < SCOPES.length; i += 1) {
      if (SCOPES[i].id === id) return SCOPES[i].label;
    }
    return id;
  }

  function render(state) {
    var s = state || {};
    var endpoint = s.endpoint || '';
    var tokens = s.tokens || [];
    var html = '';
    html += '<a class="pw-submit mcp-guided" href="/connect-bot">Guided 3-Step Bot Setup</a>';
    html += '<p class="pw-intro">Connect Claude, Cursor, or another assistant to your FORGE account with a personal token. The assistant can read your plan, credits, saved leads, and CRM, run FORGE Property Search within your existing daily cap, and save deals to your Deal CRM. It cannot email, text, or buy skip-trace credits.</p>';
    if (s.enabled === false) {
      html += '<div class="pw-msg error" role="status">Connections are paused by FORGE right now. Tokens you already created will not work until they are turned back on. You can still revoke them here.</div>';
    }
    if (s.eligible === false) {
      html += '<div class="pw-msg error" role="status">' + esc(s.denial || 'This connection requires an active Empire plan.') + ' You can still revoke a token you already created.</div>';
    }
    html += '<div class="mcp-endpoint">';
    html += '<label for="mcp-endpoint">MCP endpoint</label>';
    html += '<div class="mcp-endpoint-row">';
    html += '<input class="pw-input" id="mcp-endpoint" readonly data-mcp="endpoint" value="' + esc(endpoint) + '">';
    html += '<button type="button" class="profile-edit-btn" data-mcp="copy-endpoint" data-copy="' + esc(endpoint) + '">Copy URL</button>';
    html += '</div></div>';

    if (s.secret) {
      html += '<div class="mcp-secret" data-mcp="secret">';
      html += '<div class="mcp-secret-title">Your new token</div>';
      html += '<div class="mcp-warn">Copy this token now. This is the only time it will be shown. FORGE stores a hash, not the token itself. Anyone with it can read your account until you revoke it.</div>';
      html += '<div class="mcp-secret-token" data-mcp="secret-value">' + esc(s.secret) + '</div>';
      html += '<button type="button" class="pw-submit" data-mcp="copy-secret" data-copy="' + esc(s.secret) + '">Copy token</button>';
      html += '</div>';
    }

    if (s.eligible !== false) {
      var capDollars = s.defaultMonthlySpendCapCents == null ? '50.00' : (Math.floor(s.defaultMonthlySpendCapCents / 100) + '.' + String(s.defaultMonthlySpendCapCents % 100).padStart(2, '0'));
      html += '<form class="pw-form" id="mcp-create-form" data-mcp="create-form">';
      html += '<div class="pw-field"><label for="mcp-name">Connection name</label>';
      html += '<input class="pw-input" id="mcp-name" data-mcp="name" maxlength="80" placeholder="Claude on my laptop" required></div>';
      html += '<div class="pw-field"><label>Scopes</label>';
      SCOPES.forEach(function (scope) {
        html += '<label class="pw-show" for="mcp-scope-' + scope.id + '"><input type="checkbox" id="mcp-scope-' + scope.id + '" data-mcp-scope="' + scope.id + '" checked> ' + esc(scope.label) + ' <span class="pw-hint" style="display:inline;">' + esc(scope.detail) + '</span></label>';
      });
      html += '</div>';
      html += '<div class="pw-field"><label for="mcp-cap">Monthly paid-tool ceiling</label>';
      html += '<input class="pw-input" id="mcp-cap" data-mcp="cap" inputmode="decimal" placeholder="' + esc(capDollars) + '" value="' + esc(capDollars) + '">';
      html += '<div class="pw-hint">Saved on the token for when paid tools launch. Nothing on this connection is billed yet. Default ' + esc(money(s.defaultMonthlySpendCapCents == null ? 5000 : s.defaultMonthlySpendCapCents)) + '.</div></div>';
      var msgClass = s.error ? ' error' : (s.notice ? ' success' : '');
      html += '<div class="pw-msg' + msgClass + '" id="mcp-msg" role="status">' + esc(s.error || s.notice || '') + '</div>';
      html += '<div class="pw-actions"><button type="submit" class="pw-submit" data-mcp="create">Create token</button></div>';
      html += '</form>';
    } else if (s.error) {
      html += '<div class="pw-msg error" role="status">' + esc(s.error) + '</div>';
    }

    html += '<div class="mcp-list" data-mcp="list">';
    if (!tokens.length) {
      html += '<p class="pw-hint">No tokens yet.</p>';
    }
    tokens.forEach(function (token) {
      var scopes = (token.scopes || []).map(scopeLabel).join(', ');
      html += '<div class="mcp-token' + (token.revokedAt ? ' is-revoked' : '') + '" data-mcp-token="' + esc(token.id) + '">';
      html += '<div class="mcp-token-head"><strong>' + esc(token.name) + '</strong>';
      if (token.revokedAt) html += '<span class="mcp-revoked">Revoked</span>';
      html += '</div>';
      html += '<div class="mcp-token-meta"><span>Prefix</span> ' + esc(token.prefix) + '</div>';
      html += '<div class="mcp-token-meta"><span>Scopes</span> ' + esc(scopes) + '</div>';
      html += '<div class="mcp-token-meta"><span>Last used</span> <time data-last-used="' + esc(token.lastUsedAt || '') + '">' + esc(formatWhen(token.lastUsedAt)) + '</time></div>';
      html += '<div class="mcp-token-meta"><span>Monthly ceiling</span> ' + esc(money(token.monthlySpendCapCents)) + '</div>';
      if (!token.revokedAt) {
        html += '<button type="button" class="profile-edit-btn" data-mcp="revoke" data-token-id="' + esc(token.id) + '" data-token-name="' + esc(token.name) + '">Revoke</button>';
      }
      html += '</div>';
    });
    html += '</div>';
    return html;
  }

  function selectedScopes(root) {
    var nodes = root.querySelectorAll('[data-mcp-scope]');
    var scopes = [];
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].checked) scopes.push(nodes[i].getAttribute('data-mcp-scope'));
    }
    return scopes;
  }

  function copyText(text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return Promise.reject(new Error('clipboard'));
  }

  function mount(opts) {
    var options = opts || {};
    var rootEl = options.root;
    if (!rootEl) return;
    var state = {
      tokens: [],
      eligible: true,
      enabled: true,
      endpoint: '',
      defaultMonthlySpendCapCents: 5000,
      secret: '',
      error: '',
      notice: '',
    };

    function draw() {
      rootEl.innerHTML = render(state);
      bind();
    }

    function bind() {
      rootEl.querySelectorAll('[data-copy]').forEach(function (button) {
        button.addEventListener('click', function () {
          var value = button.getAttribute('data-copy') || '';
          var previous = button.textContent;
          copyText(value).then(function () {
            button.textContent = 'Copied';
            setTimeout(function () {
              if (button.textContent === 'Copied') button.textContent = previous;
            }, 1500);
          }).catch(function () {
            var msg = rootEl.querySelector('#mcp-msg');
            if (msg) {
              msg.className = 'pw-msg error';
              msg.textContent = 'Select the value and copy it manually.';
            }
          });
        });
      });
      var form = rootEl.querySelector('[data-mcp="create-form"]');
      if (form) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          var name = (rootEl.querySelector('[data-mcp="name"]') || {}).value || '';
          var capRaw = (rootEl.querySelector('[data-mcp="cap"]') || {}).value || '';
          var cap = dollarsToCents(capRaw);
          if (cap.error) {
            state.error = cap.error;
            state.secret = '';
            draw();
            return;
          }
          var scopes = selectedScopes(rootEl);
          if (!scopes.length) {
            state.error = 'Pick at least one scope.';
            draw();
            return;
          }
          state.error = '';
          var payload = { action: 'create', name: name, scopes: scopes };
          if (cap.cents != null) payload.monthlySpendCapCents = cap.cents;
          request('POST', payload).then(function (body) {
            state.secret = body.secret || '';
            state.notice = '';
            state.error = '';
            return refresh();
          }).catch(function (err) {
            state.secret = '';
            state.error = err.message || 'Could not create that token.';
            draw();
          });
        });
      }
      rootEl.querySelectorAll('[data-mcp="revoke"]').forEach(function (button) {
        button.addEventListener('click', function () {
          var id = button.getAttribute('data-token-id');
          var tokenName = button.getAttribute('data-token-name') || 'this token';
          var ok = typeof options.confirm === 'function' ? options.confirm(tokenName) : (typeof window === 'undefined' || window.confirm('Revoke "' + tokenName + '"? Bots using this token stop immediately.'));
          if (!ok) return;
          request('POST', { action: 'revoke', id: id }).then(function () {
            state.secret = '';
            state.notice = 'Token revoked.';
            return refresh();
          }).catch(function (err) {
            state.error = err.message || 'Could not revoke that token.';
            draw();
          });
        });
      });
    }

    function request(method, payload) {
      var headers = { Authorization: 'Bearer ' + options.getToken() };
      var init = { method: method, headers: headers };
      if (payload) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(payload);
      }
      return fetch('/api/mcp-tokens', init).then(function (res) {
        return res.json().then(function (body) {
          if (!res.ok) throw new Error((body && body.error) || 'Request failed');
          return body || {};
        });
      });
    }

    function refresh() {
      return request('GET').then(function (body) {
        state.tokens = body.tokens || [];
        state.eligible = body.eligible !== false;
        state.enabled = body.enabled !== false;
        state.endpoint = body.endpoint || '';
        state.denial = body.eligibility === 'member' ? 'Active membership required.' : 'This connection requires an active Empire plan.';
        if (body.defaultMonthlySpendCapCents != null) state.defaultMonthlySpendCapCents = body.defaultMonthlySpendCapCents;
        draw();
        return state;
      }).catch(function (err) {
        state.error = err.message || 'Could not load connections.';
        draw();
        return state;
      });
    }

    refresh();
    return { refresh: refresh };
  }

  return {
    SCOPES: SCOPES,
    render: render,
    mount: mount,
    dollarsToCents: dollarsToCents,
    money: money,
  };
});
