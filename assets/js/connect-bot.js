/* Connect Your Bot — 3-step setup.
 * Step 1 creates a forge_mcp_ key through /api/mcp-tokens.
 * Step 2 copies a prompt that does not contain the key.
 * Step 3 polls /api/bot-kit/status every 5 seconds.
 * The key is shown once and is never written to localStorage. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined') root.ForgeConnectBot = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var POLL_MS = 5000;
  var NAME_MAX = 60;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function statusLabels(status) {
    var row = status || {};
    var connected = row.connected === true;
    return {
      status: connected ? 'Connected' : 'Waiting for your bot',
      installed: connected && row.installed_version ? String(row.installed_version) : 'None yet',
      latest: row.latest_version ? String(row.latest_version) : '1.2.0',
    };
  }

  function activeTokens(tokens) {
    return (tokens || []).filter(function (token) { return token && !token.revokedAt; });
  }

  function render(state) {
    var s = state || {};
    var labels = statusLabels(s.status);
    var message = (s.status && s.status.setup_message) || '';
    var sha = (s.status && s.status.installer_sha256) || '';
    var html = '';

    html += '<section class="bot-step" data-connect="step-1">';
    html += '<div class="bot-step-num">1</div>';
    html += '<div class="bot-step-body">';
    html += '<h2>Create your key</h2>';
    html += '<p class="pw-intro">Name the key, then store it somewhere safe. FORGE shows it once and keeps only a hash.</p>';
    if (s.eligible === false) {
      html += '<div class="pw-msg error" role="status">' + esc(s.denial || 'This connection requires an active Empire plan.') + '</div>';
    } else {
      html += '<form class="pw-form" data-connect="create-form">';
      html += '<div class="pw-field"><label for="connect-key-name">Key name</label>';
      html += '<input class="pw-input" id="connect-key-name" data-connect="name" maxlength="60" placeholder="My FORGE Real Estate Bot" value="' + esc(s.name || '') + '" required>';
      html += '<div class="pw-hint">60 characters max.</div></div>';
      var msgClass = s.error ? ' error' : (s.notice ? ' success' : '');
      html += '<div class="pw-msg' + msgClass + '" data-connect="msg" role="status">' + esc(s.error || s.notice || '') + '</div>';
      html += '<div class="pw-actions"><button type="submit" class="pw-submit" data-connect="create"' + (s.busy ? ' disabled' : '') + '>Create key</button></div>';
      html += '</form>';
    }
    if (s.secret) {
      html += '<div class="mcp-secret" data-connect="secret">';
      html += '<div class="mcp-secret-title">Your key</div>';
      html += '<div class="mcp-warn">Copy this key now. This is the only time it will be shown. Paste it into your bot\'s secure box, not into the chat.</div>';
      html += '<div class="mcp-secret-token" data-connect="secret-value">' + esc(s.secret) + '</div>';
      html += '<div class="pw-actions">';
      html += '<button type="button" class="pw-submit" data-connect="copy-key" data-copy="' + esc(s.secret) + '">' + (s.copied === 'key' ? 'Copied.' : 'Copy key') + '</button>';
      html += '<button type="button" class="profile-edit-btn" data-connect="hide-key">I stored it, hide the key</button>';
      html += '</div></div>';
    }
    var keys = activeTokens(s.tokens);
    html += '<details class="bot-details" data-connect="keys">';
    html += '<summary>Active keys (' + keys.length + ')</summary>';
    if (!keys.length) {
      html += '<p class="pw-hint">No active keys yet.</p>';
    }
    keys.forEach(function (token) {
      html += '<div class="mcp-token" data-connect-token="' + esc(token.id) + '">';
      html += '<div class="mcp-token-head"><strong>' + esc(token.name) + '</strong></div>';
      html += '<div class="mcp-token-meta"><span>Prefix</span> ' + esc(token.prefix || '') + '</div>';
      html += '<button type="button" class="profile-edit-btn" data-connect="revoke" data-token-id="' + esc(token.id) + '" data-token-name="' + esc(token.name) + '">Revoke</button>';
      html += '</div>';
    });
    html += '</details>';
    html += '</div></section>';

    html += '<section class="bot-step" data-connect="step-2">';
    html += '<div class="bot-step-num">2</div>';
    html += '<div class="bot-step-body">';
    html += '<h2>Copy this message and paste it to your bot</h2>';
    html += '<p class="bot-note">The message does not include your key. Paste it in a direct chat with your bot, not in a group chat.</p>';
    html += '<div class="pw-actions">';
    html += '<button type="button" class="pw-submit" data-connect="copy-message" data-copy="' + esc(message) + '">' + (s.copied === 'message' ? 'Copied.' : 'Copy message') + '</button>';
    html += '</div>';
    html += '<details class="bot-details" data-connect="details">';
    html += '<summary>Show technical details</summary>';
    html += '<p class="pw-hint">Exact prompt</p>';
    html += '<pre class="bot-pre" data-connect="prompt">' + esc(message) + '</pre>';
    html += '<p class="pw-hint">SHA-256</p>';
    html += '<code class="bot-sha" data-connect="sha">' + esc(sha) + '</code>';
    html += '</details>';
    html += '</div></section>';

    html += '<section class="bot-step" data-connect="step-3">';
    html += '<div class="bot-step-num">3</div>';
    html += '<div class="bot-step-body">';
    html += '<h2>Your bot will show a secure box asking for your key</h2>';
    html += '<p class="bot-note">Paste the key there, never in the chat.</p>';
    if (s.enabled === false) {
      html += '<div class="pw-msg error" role="status">Connections are paused by FORGE right now. Your bot cannot check in until they are turned back on.</div>';
    }
    html += '<div class="bot-status' + (labels.status === 'Connected' ? ' is-connected' : '') + '" data-connect="status-bar" aria-live="polite">';
    html += '<div class="bot-stat"><span>STATUS</span><strong data-stat="status">' + esc(labels.status) + '</strong></div>';
    html += '<div class="bot-stat"><span>INSTALLED VERSION</span><strong data-stat="installed">' + esc(labels.installed) + '</strong></div>';
    html += '<div class="bot-stat"><span>LATEST VERSION</span><strong data-stat="latest">' + esc(labels.latest) + '</strong></div>';
    html += '</div>';
    html += '</div></section>';
    return html;
  }

  function copyText(text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return Promise.reject(new Error('clipboard'));
  }

  function denialFor(eligibility) {
    if (eligibility === 'member') return 'Active membership required.';
    if (eligibility === 'comps') return 'This connection requires an active comps plan.';
    return 'This connection requires an active Empire plan.';
  }

  function mount(opts) {
    var options = opts || {};
    var rootEl = options.root;
    if (!rootEl) return null;
    var pollMs = options.pollMs || POLL_MS;
    var timer = null;
    var state = {
      name: '',
      secret: '',
      tokens: [],
      eligible: true,
      enabled: true,
      denial: '',
      error: '',
      notice: '',
      busy: false,
      copied: '',
      status: null,
    };

    function rememberName() {
      var input = rootEl.querySelector('[data-connect="name"]');
      if (input) state.name = input.value;
    }

    function draw() {
      rememberName();
      rootEl.innerHTML = render(state);
      bind();
    }

    function applyStatus(body) {
      state.status = body || {};
      if (body && body.eligible === false) state.eligible = false;
      if (body && body.enabled === false) state.enabled = false;
      var labels = statusLabels(state.status);
      var statusNode = rootEl.querySelector('[data-stat="status"]');
      var installedNode = rootEl.querySelector('[data-stat="installed"]');
      var latestNode = rootEl.querySelector('[data-stat="latest"]');
      var bar = rootEl.querySelector('[data-connect="status-bar"]');
      if (!statusNode || !installedNode || !latestNode) {
        draw();
        return;
      }
      statusNode.textContent = labels.status;
      installedNode.textContent = labels.installed;
      latestNode.textContent = labels.latest;
      if (bar) bar.classList.toggle('is-connected', labels.status === 'Connected');
      var prompt = rootEl.querySelector('[data-connect="prompt"]');
      if (prompt) prompt.textContent = state.status.setup_message || '';
      var sha = rootEl.querySelector('[data-connect="sha"]');
      if (sha) sha.textContent = state.status.installer_sha256 || '';
      var copyBtn = rootEl.querySelector('[data-connect="copy-message"]');
      if (copyBtn) copyBtn.setAttribute('data-copy', state.status.setup_message || '');
    }

    function request(url, method, payload) {
      var headers = { Authorization: 'Bearer ' + options.getToken() };
      var init = { method: method, headers: headers };
      if (payload) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(payload);
      }
      return fetch(url, init).then(function (res) {
        return res.json().then(function (body) {
          if (!res.ok) throw new Error((body && body.error) || 'Request failed');
          return body || {};
        });
      });
    }

    function refreshTokens() {
      return request('/api/mcp-tokens', 'GET').then(function (body) {
        state.tokens = body.tokens || [];
        state.eligible = body.eligible !== false;
        state.enabled = body.enabled !== false;
        state.denial = denialFor(body.eligibility);
        return body;
      });
    }

    function refreshStatus() {
      return request('/api/bot-kit/status', 'GET').then(function (body) {
        applyStatus(body);
        return body;
      }).catch(function (err) {
        state.error = err.message || 'Could not check your bot.';
        draw();
      });
    }

    function bind() {
      rootEl.querySelectorAll('[data-connect="copy-key"], [data-connect="copy-message"]').forEach(function (button) {
        button.addEventListener('click', function () {
          var which = button.getAttribute('data-connect') === 'copy-key' ? 'key' : 'message';
          var value = button.getAttribute('data-copy') || '';
          if (which === 'message') {
            var prompt = rootEl.querySelector('[data-connect="prompt"]');
            value = prompt ? prompt.textContent : value;
          }
          copyText(value).then(function () {
            state.copied = which;
            draw();
            setTimeout(function () {
              if (state.copied === which) {
                state.copied = '';
                draw();
              }
            }, 1500);
          }).catch(function () {
            state.error = 'Select the value and copy it manually.';
            draw();
          });
        });
      });
      var form = rootEl.querySelector('[data-connect="create-form"]');
      if (form) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          var name = ((rootEl.querySelector('[data-connect="name"]') || {}).value || '').trim();
          state.name = name;
          if (!name) {
            state.error = 'Name this key.';
            state.secret = '';
            draw();
            return;
          }
          if (name.length > NAME_MAX) {
            state.error = 'Key name must be 60 characters or fewer.';
            draw();
            return;
          }
          state.busy = true;
          state.error = '';
          state.notice = '';
          draw();
          request('/api/mcp-tokens', 'POST', { action: 'create', name: name }).then(function (body) {
            state.secret = body.secret || '';
            state.busy = false;
            state.copied = '';
            return refreshTokens();
          }).then(function () {
            draw();
          }).catch(function (err) {
            state.secret = '';
            state.busy = false;
            state.error = err.message || 'Could not create that key.';
            draw();
          });
        });
      }
      var hide = rootEl.querySelector('[data-connect="hide-key"]');
      if (hide) {
        hide.addEventListener('click', function () {
          state.secret = '';
          state.copied = '';
          draw();
        });
      }
      rootEl.querySelectorAll('[data-connect="revoke"]').forEach(function (button) {
        button.addEventListener('click', function () {
          var id = button.getAttribute('data-token-id');
          var tokenName = button.getAttribute('data-token-name') || 'this key';
          var ok = typeof options.confirm === 'function'
            ? options.confirm(tokenName)
            : (typeof window === 'undefined' || window.confirm('Revoke "' + tokenName + '"? Bots using this key stop immediately.'));
          if (!ok) return;
          request('/api/mcp-tokens', 'POST', { action: 'revoke', id: id }).then(function () {
            state.secret = '';
            state.notice = 'Key revoked.';
            return refreshTokens();
          }).then(function () {
            return refreshStatus();
          }).then(function () {
            draw();
          }).catch(function (err) {
            state.error = err.message || 'Could not revoke that key.';
            draw();
          });
        });
      });
    }

    function arm() {
      if (timer) clearInterval(timer);
      timer = setInterval(function () { refreshStatus(); }, pollMs);
    }

    draw();
    refreshTokens().then(function () {
      return refreshStatus();
    }).then(function () {
      draw();
      arm();
    }).catch(function (err) {
      state.error = err.message || 'Could not load your keys.';
      draw();
      arm();
    });

    return {
      refresh: function () {
        return refreshTokens().then(function () { return refreshStatus(); });
      },
      stop: function () {
        if (timer) clearInterval(timer);
        timer = null;
      },
    };
  }

  return {
    POLL_MS: POLL_MS,
    NAME_MAX: NAME_MAX,
    render: render,
    statusLabels: statusLabels,
    mount: mount,
  };
});
