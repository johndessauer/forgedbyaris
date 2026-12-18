// ARIS "Email me this".
//
// Shared by the coach page, the docked sidekick, and the Netlify function.
// No DOM required to load it. Node tests require() it.
//
// Delivery is never decided here. The function locks the recipient to the
// signed-in member's own account email. This module only validates the
// note, builds the branded message, and paints the Email me button.

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ForgeArisEmail = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DOC_TYPES = ['loi', 'deal_summary', 'property_recap', 'note'];
  var SUBJECT_MAX = 140;
  var BODY_MAX = 12000;
  var HOUR_MS = 60 * 60 * 1000;
  var DAY_MS = 24 * HOUR_MS;
  var DEFAULT_HOUR_CAP = 6;
  var DEFAULT_DAY_CAP = 20;
  var CAST_LINE = 'FORGE Cast figures in this note are an estimate, not an appraisal.';
  var FOOTER_TEXT = [
    'Sent to you by ARIS through FORGE because you asked for this copy.',
    'support@forgedbyaris.com',
    'https://forgedbyaris.com',
  ].join('\n');

  var DOC_LABELS = {
    loi: 'Letter of intent',
    deal_summary: 'Deal summary',
    property_recap: 'Property search recap',
    note: 'Note from ARIS',
  };

  var RECIPIENT_KEYS = [
    'to', 'email', 'recipient', 'email_to', 'emailTo', 'recipient_email',
    'cc', 'bcc', 'from', 'email_from', 'emailFrom',
  ];

  function clip(value, max) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function parseCap(value, fallback) {
    if (value == null || String(value).trim() === '') return fallback;
    var n = Number(value);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.floor(n);
  }

  function limitsFromEnv(env) {
    var source = env || {};
    return {
      hour: parseCap(source.ARIS_EMAIL_SELF_HOUR_CAP, DEFAULT_HOUR_CAP),
      day: parseCap(source.ARIS_EMAIL_SELF_DAY_CAP, DEFAULT_DAY_CAP),
    };
  }

  function stripForbidden(value) {
    return String(value == null ? '' : value).replace(/kingdom\s*320/gi, '');
  }

  function htmlToText(value) {
    return String(value == null ? '' : value)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  }

  function cleanBody(value) {
    var text = stripForbidden(htmlToText(value));
    text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
    return text.slice(0, BODY_MAX);
  }

  function normalizeDocType(value) {
    var key = String(value == null ? '' : value).trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (key === 'deal' || key === 'summary' || key === 'deal_analysis') key = 'deal_summary';
    if (key === 'recap' || key === 'search' || key === 'search_recap' || key === 'properties') key = 'property_recap';
    if (key === 'letter' || key === 'loi_draft') key = 'loi';
    if (!key) return 'note';
    if (DOC_TYPES.indexOf(key) === -1) return '';
    return key;
  }

  function inferDocType(text) {
    var src = String(text || '');
    if (/^LOI Prep\b/i.test(src) || /\bletter of intent\b/i.test(src)) return 'loi';
    if (/\bproperty search\b/i.test(src) || /\bmatches in\b/i.test(src)) return 'property_recap';
    if (/\bdeal summary\b/i.test(src) || /\bdeal breakdown\b/i.test(src) || /\bnet profit\b/i.test(src)) return 'deal_summary';
    return 'note';
  }

  function defaultSubject(docType, text) {
    var label = DOC_LABELS[docType] || DOC_LABELS.note;
    var first = String(text || '').split('\n').map(function (line) { return line.trim(); }).filter(Boolean)[0] || '';
    first = first.replace(/^LOI Prep\s+[—-]\s+/i, '');
    if (first && first.length <= 80) return label + ': ' + first;
    return label;
  }

  function needsCastDisclaimer(text, flag) {
    if (flag === true || flag === 'true' || flag === 1 || flag === '1') return true;
    return /FORGE Cast|\bcomps?\b|\bARV\b|after-repair|not an appraisal/i.test(String(text || ''));
  }

  function ignoredRecipient(source) {
    var src = source || {};
    return RECIPIENT_KEYS.some(function (key) {
      return src[key] != null && String(src[key]).trim() !== '';
    });
  }

  function validatePayload(input) {
    var src = input && typeof input === 'object' ? input : {};
    var docType = normalizeDocType(src.doc_type || src.docType || src.kind);
    if (!docType) return { error: 'Choose a note, LOI, deal summary, or property recap.' };
    var rawBody = src.text != null ? src.text : (src.body != null ? src.body : src.document);
    if ((rawBody == null || String(rawBody).trim() === '') && src.html) rawBody = src.html;
    var text = cleanBody(rawBody);
    var subject = clip(stripForbidden(src.subject || defaultSubject(docType, text)), SUBJECT_MAX);
    if (!subject) return { error: 'Add a subject before ARIS emails you.' };
    if (!text) return { error: 'Add the note before ARIS emails you.' };
    return {
      ignoredRecipient: ignoredRecipient(src),
      payload: {
        subject: subject,
        text: text,
        docType: docType,
        estimates: needsCastDisclaimer(text, src.estimates),
      },
    };
  }

  function payloadFromText(text, docType) {
    var validated = validatePayload({
      text: text,
      doc_type: docType || inferDocType(text),
    });
    if (validated.error) return { error: validated.error };
    return validated.payload;
  }

  function textToHtml(text) {
    return esc(text).replace(/\n/g, '<br>');
  }

  function renderEmail(input) {
    var src = input || {};
    var docType = normalizeDocType(src.docType || src.doc_type) || 'note';
    var text = cleanBody(src.text || src.body || '');
    var subject = clip(stripForbidden(src.subject || defaultSubject(docType, text)), SUBJECT_MAX);
    var disclaimer = needsCastDisclaimer(text, src.estimates);
    var label = DOC_LABELS[docType] || DOC_LABELS.note;
    var plain = [
      'ARIS — FORGE',
      label,
      '',
      text,
      '',
    ];
    if (disclaimer) plain.push(CAST_LINE, '');
    plain.push(FOOTER_TEXT);
    var disclaimerHtml = disclaimer
      ? '<p style="margin:18px 0 0;color:#C89B3C;font-size:13px;line-height:1.5;">' + esc(CAST_LINE) + '</p>'
      : '';
    var html = ''
      + '<div style="background:#0D1B2A;padding:24px;font-family:Inter,Arial,sans-serif;">'
      + '<div style="max-width:640px;margin:0 auto;background:#101e30;border:1px solid rgba(200,155,60,0.35);border-radius:16px;padding:28px;">'
      + '<div style="color:#C89B3C;letter-spacing:2px;font-size:12px;font-weight:700;">ARIS</div>'
      + '<div style="color:#ffffff;font-size:22px;font-weight:700;letter-spacing:0.4px;margin:6px 0 0;">FORGE</div>'
      + '<p style="color:#FF6B2B;font-size:13px;font-weight:700;letter-spacing:0.4px;margin:14px 0 0;">' + esc(label.toUpperCase()) + '</p>'
      + '<h1 style="color:#ffffff;font-size:22px;line-height:1.35;margin:8px 0 0;">' + esc(subject) + '</h1>'
      + '<div style="color:#E5E7EB;font-size:15px;line-height:1.6;margin-top:16px;">' + textToHtml(text) + '</div>'
      + disclaimerHtml
      + '<!-- forge-footer -->'
      + '<div style="margin-top:22px;padding-top:14px;border-top:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;line-height:1.6;">'
      + esc(FOOTER_TEXT).replace(/\n/g, '<br>')
      + '</div>'
      + '<!-- /forge-footer -->'
      + '</div></div>';
    return {
      subject: subject,
      text: plain.join('\n'),
      html: html,
      docType: docType,
      disclaimer: disclaimer ? CAST_LINE : '',
      footerText: FOOTER_TEXT,
    };
  }

  function footerSlice(html) {
    var src = String(html || '');
    var start = src.indexOf('<!-- forge-footer -->');
    var end = src.indexOf('<!-- /forge-footer -->');
    if (start === -1 || end === -1 || end < start) return '';
    return src.slice(start, end);
  }

  function assessRate(stamps, now, limits) {
    var caps = limits || { hour: DEFAULT_HOUR_CAP, day: DEFAULT_DAY_CAP };
    var t = now instanceof Date ? now.getTime() : new Date(now).getTime();
    var kept = (Array.isArray(stamps) ? stamps : []).map(Number).filter(function (n) {
      return Number.isFinite(n) && t - n < DAY_MS && t >= n;
    });
    var hourCount = kept.filter(function (n) { return t - n < HOUR_MS; }).length;
    if (hourCount >= caps.hour) {
      return {
        ok: false,
        scope: 'hour',
        stamps: kept,
        error: 'You can email yourself up to ' + caps.hour + ' times an hour. Try again later. Nothing was sent.',
      };
    }
    if (kept.length >= caps.day) {
      return {
        ok: false,
        scope: 'day',
        stamps: kept,
        error: 'You can email yourself up to ' + caps.day + ' times a day. Try again tomorrow. Nothing was sent.',
      };
    }
    return { ok: true, stamps: kept, hourCount: hourCount, dayCount: kept.length };
  }

  function emailButtonState(state) {
    var src = state || {};
    var mode = src.state || 'idle';
    if (mode !== 'sending' && mode !== 'sent' && mode !== 'error') mode = 'idle';
    var email = clip(src.email || '', 180);
    var label = mode === 'sending' ? 'Sending...'
      : mode === 'sent' ? ('Sent to ' + (email || 'you'))
      : mode === 'error' ? (clip(src.error || 'Could not send', 180) || 'Could not send')
      : 'Email me';
    return {
      state: mode,
      label: label,
      disabled: mode === 'sending' || mode === 'sent',
    };
  }

  function renderEmailButtonHtml(state) {
    var painted = emailButtonState(state);
    var docType = normalizeDocType((state && (state.docType || state.doc_type)) || '') || '';
    return '<button type="button" class="aris-email-me" data-aris-email data-state="' + esc(painted.state) + '"'
      + (docType ? ' data-doc-type="' + esc(docType) + '"' : '')
      + (painted.disabled ? ' disabled' : '')
      + '>' + esc(painted.label) + '</button>';
  }

  function paintEmailButton(button, state) {
    if (!button) return null;
    var painted = emailButtonState(state);
    button.textContent = painted.label;
    button.setAttribute('data-state', painted.state);
    button.disabled = painted.disabled;
    return painted;
  }

  return {
    DOC_TYPES: DOC_TYPES,
    DOC_LABELS: DOC_LABELS,
    CAST_LINE: CAST_LINE,
    FOOTER_TEXT: FOOTER_TEXT,
    DEFAULT_HOUR_CAP: DEFAULT_HOUR_CAP,
    DEFAULT_DAY_CAP: DEFAULT_DAY_CAP,
    RECIPIENT_KEYS: RECIPIENT_KEYS,
    limitsFromEnv: limitsFromEnv,
    normalizeDocType: normalizeDocType,
    inferDocType: inferDocType,
    needsCastDisclaimer: needsCastDisclaimer,
    ignoredRecipient: ignoredRecipient,
    validatePayload: validatePayload,
    payloadFromText: payloadFromText,
    renderEmail: renderEmail,
    footerSlice: footerSlice,
    assessRate: assessRate,
    emailButtonState: emailButtonState,
    renderEmailButtonHtml: renderEmailButtonHtml,
    paintEmailButton: paintEmailButton,
    esc: esc,
  };
});
