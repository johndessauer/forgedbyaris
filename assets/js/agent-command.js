/* FORGE CRM Agent Inbox and Bot Activity Feed.
 * Rendering is XSS-safe: every bot- or member-supplied string is escaped
 * before it is written into HTML. The CRM page calls mount() after login. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined') root.ForgeAgentCommand = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var POLL_MS = 8000;
  var ACTION_LABELS = {
    follow_up_text: 'Follow-up text',
    follow_up_email: 'Follow-up email',
    loi_draft: 'Letter of Intent',
    offer_draft: 'Offer',
    callback_reminder: 'Callback reminder',
    lead_note: 'Lead note',
  };
  var ICONS = {
    approval: '✅',
    edit: '✏️',
    reject: '🚫',
    draft: '📝',
    search: '🔎',
    lookup: '📋',
  };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function actionLabel(item) {
    if (item && item.action_label) return String(item.action_label);
    var type = item && item.action_type;
    return ACTION_LABELS[type] || String(type || 'Draft').replace(/_/g, ' ');
  }

  function headerLine(item) {
    var parts = [];
    if (item && item.recipient_name) parts.push(item.recipient_name);
    if (item && item.recipient_contact) parts.push(item.recipient_contact);
    if (item && item.property_address) parts.push(item.property_address);
    return parts.join(' · ');
  }

  function formatWhen(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try { return d.toLocaleString(); } catch (err) { return String(iso); }
  }

  function statusLabel(status) {
    if (status === 'edited_approved') return 'Edited and approved';
    if (status === 'approved') return 'Approved';
    if (status === 'rejected') return 'Rejected';
    return 'Pending';
  }

  function iconFor(eventType) {
    return ICONS[eventType] || ICONS.lookup;
  }

  function formatBytes(size) {
    var n = Number(size) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function fileBadge(file) {
    var name = String((file && (file.file_name || file.fileName)) || '');
    var mime = String((file && (file.mime_type || file.mimeType)) || '');
    var ext = name.split('.').pop().toLowerCase();
    if (ext === 'pdf' || mime === 'application/pdf') return 'PDF';
    if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || mime.indexOf('image/') === 0) return 'IMG';
    if (ext === 'csv' || ext === 'xlsx') return 'SHEET';
    if (ext === 'docx') return 'DOC';
    if (ext === 'md') return 'MD';
    return 'TXT';
  }

  var reviewCache = {};

  function reviewState(id) {
    return reviewCache[id] || { open: false, loading: false, error: '', review: '', sections: null };
  }

  function renderReviewPanel(id, state) {
    var s = state || reviewState(id);
    if (!s || !s.open) return '';
    var html = '<div class="aris-attach-review" data-review-for="' + esc(id) + '">';
    html += '<div class="aris-attach-review-head">';
    html += '<div class="aris-attach-kicker">ARIS FILE REVIEW</div>';
    html += '<div class="aris-attach-review-tools">';
    if (s.review && !s.loading) {
      html += '<button type="button" data-inbox="review-refresh" data-attachment-id="' + esc(id) + '">Refresh</button>';
    }
    html += '<button type="button" data-inbox="review-dismiss" data-attachment-id="' + esc(id) + '">Dismiss</button>';
    html += '</div></div>';
    if (s.loading) {
      html += '<div class="aris-attach-status" role="status">ARIS is reviewing...</div>';
    } else if (s.error) {
      html += '<div class="aris-attach-status aris-attach-error" role="status">' + esc(s.error) + '</div>';
    } else if (s.sections && (s.sections.quick_take || s.sections.strong || s.sections.risks || s.sections.next_move)) {
      html += '<div class="aris-attach-take">' + esc(s.sections.quick_take || '') + '</div>';
      html += '<div class="aris-attach-points">';
      if (s.sections.strong) html += '<div class="aris-attach-point"><span>What Looks Strong</span>' + esc(s.sections.strong) + '</div>';
      if (s.sections.risks) html += '<div class="aris-attach-point"><span>Risks / Red Flags / Missing Info</span>' + esc(s.sections.risks) + '</div>';
      if (s.sections.next_move) html += '<div class="aris-attach-point"><span>Suggested Next Move</span>' + esc(s.sections.next_move) + '</div>';
      html += '</div>';
    } else if (s.review) {
      html += '<div class="aris-attach-body">' + esc(s.review) + '</div>';
    }
    html += '</div>';
    return html;
  }

  function renderAttachments(files, cache) {
    var list = Array.isArray(files) ? files : [];
    if (!list.length) return '';
    var reviews = cache || reviewCache;
    var html = '<div class="inbox-attachments">';
    list.forEach(function (file) {
      var id = file.id;
      html += '<div class="inbox-attach-block" data-attachment-id="' + esc(id) + '">';
      html += '<div class="attach-chip">';
      html += '<span class="attach-badge">' + esc(fileBadge(file)) + '</span>';
      html += '<span class="attach-name">' + esc(file.file_name || file.fileName || 'file') + '</span>';
      html += '<span class="attach-size">' + esc(formatBytes(file.size_bytes || file.sizeBytes)) + '</span>';
      html += '<button type="button" class="attach-dl" data-inbox="download" data-attachment-id="' + esc(id) + '">Download</button>';
      html += '<button type="button" class="attach-aris" data-inbox="review" data-attachment-id="' + esc(id) + '">Ask ARIS</button>';
      html += '</div>';
      html += renderReviewPanel(id, reviews[id]);
      html += '</div>';
    });
    html += '</div>';
    return html;
  }

  function renderInbox(state) {
    var s = state || {};
    var items = s.items || [];
    var filter = s.filter === 'reviewed' ? 'reviewed' : 'pending';
    var html = '';
    html += '<div class="agent-toolbar">';
    html += '<div class="agent-toolbar-copy">';
    html += '<div class="agent-kicker">Approval queue</div>';
    html += '<div class="agent-lead">Review drafts your bot staged. Nothing is sent until you approve it.</div>';
    html += '</div>';
    html += '<div class="agent-toggle">';
    html += '<button type="button" class="filter-chip' + (filter === 'pending' ? ' active' : '') + '" data-inbox="filter" data-filter="pending">Pending</button>';
    html += '<button type="button" class="filter-chip' + (filter === 'reviewed' ? ' active' : '') + '" data-inbox="filter" data-filter="reviewed">Recently reviewed</button>';
    html += '</div></div>';

    if (s.unavailable) {
      html += '<div class="agent-unavailable" role="status">' + esc(s.unavailable) + '</div>';
      return html;
    }

    if (!items.length) {
      html += '<div class="empty-state agent-empty">';
      html += '<div class="empty-state-icon">📥</div>';
      html += '<div class="empty-state-title">' + (filter === 'reviewed' ? 'No reviewed drafts yet' : 'No drafts waiting') + '</div>';
      html += '<div class="empty-state-sub">';
      if (filter === 'reviewed') {
        html += 'Approved, edited, and rejected drafts will show up here.';
      } else {
        html += 'When your bot drafts a follow-up, LOI, or offer, it will wait here for you. <a href="/connect-bot">Connect your bot</a> if you have not already.';
      }
      html += '</div></div>';
      return html;
    }

    html += '<div class="inbox-list">';
    items.forEach(function (item) {
      var pending = item.status === 'pending';
      html += '<article class="inbox-card" data-id="' + esc(item.id) + '">';
      html += '<div class="inbox-card-head">';
      html += '<span class="inbox-pill">' + esc(actionLabel(item)) + '</span>';
      html += '<span class="inbox-status ' + esc(item.status || 'pending') + '">' + esc(statusLabel(item.status)) + '</span>';
      html += '</div>';
      html += '<div class="inbox-title">' + esc(item.title || 'Untitled draft') + '</div>';
      if (item.subtitle) html += '<div class="inbox-meta">' + esc(item.subtitle) + '</div>';
      var header = headerLine(item);
      if (header) html += '<div class="inbox-meta">' + esc(header) + '</div>';
      if (item.draft_subject) html += '<div class="inbox-subject">Subject: ' + esc(item.draft_subject) + '</div>';
      html += '<div class="inbox-body">' + esc(item.draft_body || '') + '</div>';
      html += renderAttachments(item.attachments, s.reviews);
      if (pending) {
        html += '<div class="inbox-edit">';
        html += '<label class="form-label" for="inbox-subject-' + esc(item.id) + '">Subject</label>';
        html += '<input class="form-input" id="inbox-subject-' + esc(item.id) + '" data-inbox="subject" value="' + esc(item.draft_subject || '') + '">';
        html += '<label class="form-label" for="inbox-body-' + esc(item.id) + '" style="margin-top:10px;">Draft</label>';
        html += '<textarea class="form-textarea" id="inbox-body-' + esc(item.id) + '" data-inbox="body">' + esc(item.draft_body || '') + '</textarea>';
        html += '</div>';
        html += '<div class="inbox-actions inbox-actions-view">';
        html += '<button type="button" class="btn-approve" data-inbox="approve">Approve</button>';
        html += '<button type="button" class="btn-secondary" data-inbox="edit">Edit &amp; Approve</button>';
        html += '<button type="button" class="btn-secondary" data-inbox="copy">Copy</button>';
        html += '<button type="button" class="btn-reject" data-inbox="reject">Reject</button>';
        html += '</div>';
        html += '<div class="inbox-actions inbox-actions-edit">';
        html += '<button type="button" class="btn-approve" data-inbox="save-approve">Save &amp; Approve</button>';
        html += '<button type="button" class="btn-secondary" data-inbox="cancel-edit">Cancel</button>';
        html += '</div>';
      } else {
        html += '<div class="inbox-actions">';
        html += '<button type="button" class="btn-secondary" data-inbox="copy">Copy</button>';
        html += '</div>';
      }
      html += '</article>';
    });
    html += '</div>';
    return html;
  }

  function renderActivity(state) {
    var s = state || {};
    var items = s.items || [];
    var html = '';
    html += '<div class="agent-toolbar">';
    html += '<div class="agent-toolbar-copy">';
    html += '<div class="agent-kicker">Bot Activity Feed</div>';
    html += '<div class="agent-lead">A record of what your bot did.</div>';
    html += '</div></div>';

    if (s.unavailable) {
      html += '<div class="agent-unavailable" role="status">' + esc(s.unavailable) + '</div>';
      return html;
    }

    if (!items.length) {
      html += '<div class="empty-state agent-empty">';
      html += '<div class="empty-state-icon">🛰️</div>';
      html += '<div class="empty-state-title">No bot activity yet</div>';
      html += '<div class="empty-state-sub">When your bot searches, looks up the CRM, or stages a draft, it will show up here. <a href="/connect-bot">Connect your bot</a></div>';
      html += '</div>';
      return html;
    }

    html += '<div class="activity-feed">';
    items.forEach(function (item) {
      html += '<article class="activity-card">';
      html += '<div class="activity-icon" aria-hidden="true">' + iconFor(item.event_type) + '</div>';
      html += '<div>';
      html += '<div class="activity-title">' + esc(item.title || 'Bot activity') + '</div>';
      if (item.detail) html += '<div class="activity-detail">' + esc(item.detail) + '</div>';
      html += '<div class="activity-when">' + esc(formatWhen(item.created_at)) + '</div>';
      html += '</div></article>';
    });
    html += '</div>';
    return html;
  }

  function badgeText(count) {
    var n = Number(count) || 0;
    if (n <= 0) return '';
    return n > 99 ? '99+' : String(n);
  }

  var mounted = null;

  function setBadge(count) {
    var el = document.getElementById('inbox-pending-badge');
    if (!el) return;
    var text = badgeText(count);
    el.textContent = text;
    if (text) el.removeAttribute('hidden');
    else el.setAttribute('hidden', 'hidden');
  }

  async function refreshInbox(filter) {
    if (!mounted) return;
    var nextFilter = filter || mounted.filter || 'pending';
    mounted.filter = nextFilter;
    try {
      var data = await mounted.apiCall('agent-inbox?status=' + encodeURIComponent(nextFilter));
      mounted.pendingCount = data.pending_count || 0;
      setBadge(mounted.pendingCount);
      var root = document.getElementById('inbox-root');
      if (root) root.innerHTML = renderInbox({ items: data.items || [], filter: nextFilter, reviews: reviewCache });
    } catch (err) {
      var message = err && err.message ? err.message : 'Could not load Agent Inbox.';
      var unavailable = /not ready yet|503/i.test(message) ? message : '';
      var rootEl = document.getElementById('inbox-root');
      if (rootEl) {
        rootEl.innerHTML = renderInbox({
          items: [],
          filter: nextFilter,
          unavailable: unavailable || '',
        });
        if (!unavailable) mounted.showToast('Could not load Agent Inbox: ' + message, true);
      }
    }
  }

  async function refreshActivity() {
    if (!mounted) return;
    try {
      var data = await mounted.apiCall('agent-activity');
      var root = document.getElementById('activity-root');
      if (root) root.innerHTML = renderActivity({ items: data.items || [] });
    } catch (err) {
      var message = err && err.message ? err.message : 'Could not load the activity feed.';
      var unavailable = /not ready yet|503/i.test(message) ? message : '';
      var rootEl = document.getElementById('activity-root');
      if (rootEl) {
        rootEl.innerHTML = renderActivity({ items: [], unavailable: unavailable || '' });
        if (!unavailable) mounted.showToast('Could not load activity: ' + message, true);
      }
    }
  }

  async function refreshBadge() {
    if (!mounted) return;
    try {
      var data = await mounted.apiCall('agent-inbox?status=pending');
      mounted.pendingCount = data.pending_count || 0;
      setBadge(mounted.pendingCount);
    } catch (err) {
      setBadge(0);
    }
  }

  function cardFrom(node) {
    while (node && node !== document) {
      if (node.classList && node.classList.contains('inbox-card')) return node;
      node = node.parentNode;
    }
    return null;
  }

  async function review(id, decision, extra) {
    var payload = Object.assign({ id: id, decision: decision }, extra || {});
    var data = await mounted.apiCall('agent-inbox/review', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    mounted.pendingCount = data.pending_count || 0;
    setBadge(mounted.pendingCount);
    await refreshInbox(mounted.filter);
    if (mounted.showToast) {
      if (decision === 'reject') mounted.showToast('Draft rejected');
      else if (decision === 'edit_approve') mounted.showToast('Draft edited and approved');
      else mounted.showToast('Draft approved');
    }
    return data;
  }

  async function downloadAttachment(id) {
    if (!mounted || !id) return;
    try {
      var data = await mounted.apiCall('agent-attachments?action=download&id=' + encodeURIComponent(id));
      if (!data || !data.url) throw new Error('Download link missing');
      var link = document.createElement('a');
      link.href = data.url;
      link.download = data.file_name || 'attachment';
      link.rel = 'noopener';
      link.target = '_blank';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      if (mounted.showToast) mounted.showToast(err.message || 'Could not download that file', true);
    }
  }

  function paintInboxReview(id) {
    if (typeof document === 'undefined') return;
    var block = document.querySelector('.inbox-attach-block[data-attachment-id="' + id + '"]');
    if (!block) return;
    var existing = block.querySelector('.aris-attach-review');
    var html = renderReviewPanel(id, reviewCache[id]);
    if (existing) existing.remove();
    if (html) block.insertAdjacentHTML('beforeend', html);
  }

  async function reviewAttachment(id, refresh) {
    if (!mounted || !id) return;
    var cached = reviewCache[id];
    if (!refresh && cached && cached.review && !cached.loading) {
      reviewCache[id] = Object.assign({}, cached, { open: true, error: '' });
      paintInboxReview(id);
      return;
    }
    reviewCache[id] = { open: true, loading: true, error: '', review: '', sections: null };
    paintInboxReview(id);
    try {
      var data = await mounted.apiCall('agent-attachments', {
        method: 'POST',
        body: JSON.stringify({ action: 'review', id: id }),
      });
      reviewCache[id] = {
        open: true,
        loading: false,
        error: '',
        review: data.review || '',
        sections: data.sections || null,
      };
    } catch (err) {
      reviewCache[id] = {
        open: true,
        loading: false,
        error: (err && err.message) || 'ARIS could not review that file right now.',
        review: '',
        sections: null,
      };
    }
    paintInboxReview(id);
  }

  function copyDraft(card) {
    var body = card.querySelector('.inbox-body');
    var subject = card.querySelector('.inbox-subject');
    var text = '';
    if (subject) text += subject.textContent.replace(/^Subject:\s*/, '') + '\n\n';
    text += body ? body.textContent : '';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        if (mounted && mounted.showToast) mounted.showToast('Draft copied');
      }).catch(function () {
        if (mounted && mounted.showToast) mounted.showToast('Could not copy the draft', true);
      });
    }
  }

  function onInboxClick(event) {
    var btn = event.target.closest('[data-inbox]');
    if (!btn || !mounted) return;
    var action = btn.getAttribute('data-inbox');
    if (action === 'filter') {
      refreshInbox(btn.getAttribute('data-filter'));
      return;
    }
    var card = cardFrom(btn);
    if (!card) return;
    var id = card.getAttribute('data-id');
    if (action === 'copy') {
      copyDraft(card);
      return;
    }
    if (action === 'download') {
      downloadAttachment(btn.getAttribute('data-attachment-id'));
      return;
    }
    if (action === 'review') {
      reviewAttachment(btn.getAttribute('data-attachment-id'), false);
      return;
    }
    if (action === 'review-refresh') {
      reviewAttachment(btn.getAttribute('data-attachment-id'), true);
      return;
    }
    if (action === 'review-dismiss') {
      var dismissId = btn.getAttribute('data-attachment-id');
      if (reviewCache[dismissId]) reviewCache[dismissId].open = false;
      paintInboxReview(dismissId);
      return;
    }
    if (action === 'edit') {
      card.classList.add('editing');
      return;
    }
    if (action === 'cancel-edit') {
      card.classList.remove('editing');
      return;
    }
    if (action === 'approve') {
      review(id, 'approve').catch(function (err) {
        mounted.showToast(err.message || 'Could not approve that draft', true);
      });
      return;
    }
    if (action === 'reject') {
      review(id, 'reject').catch(function (err) {
        mounted.showToast(err.message || 'Could not reject that draft', true);
      });
      return;
    }
    if (action === 'save-approve') {
      var subjectEl = card.querySelector('[data-inbox="subject"]');
      var bodyEl = card.querySelector('[data-inbox="body"]');
      review(id, 'edit_approve', {
        draft_subject: subjectEl ? subjectEl.value : '',
        draft_body: bodyEl ? bodyEl.value : '',
      }).catch(function (err) {
        mounted.showToast(err.message || 'Could not approve that draft', true);
      });
    }
  }

  function mount(options) {
    mounted = {
      apiCall: options.apiCall,
      showToast: options.showToast || function () {},
      filter: 'pending',
      pendingCount: 0,
    };
    var inboxRoot = document.getElementById('inbox-root');
    if (inboxRoot && !inboxRoot.getAttribute('data-bound')) {
      inboxRoot.setAttribute('data-bound', '1');
      inboxRoot.addEventListener('click', onInboxClick);
    }
    refreshBadge();
    if (mounted.timer) clearInterval(mounted.timer);
    mounted.timer = setInterval(refreshBadge, POLL_MS);
    return mounted;
  }

  function showInbox() {
    return refreshInbox(mounted && mounted.filter);
  }

  function showActivity() {
    return refreshActivity();
  }

  return {
    POLL_MS: POLL_MS,
    esc: esc,
    renderInbox: renderInbox,
    renderAttachments: renderAttachments,
    renderReviewPanel: renderReviewPanel,
    renderActivity: renderActivity,
    badgeText: badgeText,
    formatWhen: formatWhen,
    mount: mount,
    showInbox: showInbox,
    showActivity: showActivity,
    refreshBadge: refreshBadge,
  };
});
