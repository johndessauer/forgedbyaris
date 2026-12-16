// ARIS document PDF export.
//
// Turns a long, document-style ARIS answer (LOI Prep, offer strategy, due
// diligence plans, and so on) into a branded PDF the member can download,
// attach to a deal in the CRM, or send to someone else.
//
// Three parts, one file:
//   1. parseDocument / isDocument  pure text -> structure (no DOM, no PDF lib)
//   2. buildPdf                    structure -> jsPDF (real selectable text,
//                                  tables, page numbers, footer). jsPDF is
//                                  passed in, so Node tests can use it too.
//   3. browser UI                  the Download PDF / Save to Deal / Share bar
//                                  under an ARIS message, and the deal picker.
//
// Same-origin only. Nothing here sends the chat text anywhere except the
// member's own PDF to /api/deal-documents when they press Save to Deal.
(function (root, factory) {
  var api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ForgeArisDocPdf = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var FOOTER_TEXT = 'Prepared with ARIS by FORGE \u2014 for educational purposes, not legal advice';
  var LOGO_PATH = '/assets/forge-logo-wide.png';
  var JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  var JSPDF_SRI = 'sha512-qZvrmS2ekKPF2mSznTQsxqPgnpkI4DNTlrdUmTzrDgektczlKNRRhy5X5AAOnx5S09ydFYWWNSfcEqDTTHgtNA==';
  var DEFAULT_TITLE = 'ARIS Deal Document';

  // ───────────────────────── text cleanup ─────────────────────────

  // The built-in PDF fonts cover Latin-1 plus a few typographic marks. Keep
  // those, map the common extras to plain text, and drop everything else
  // (emoji, arrows) so nothing prints as a broken glyph.
  function clean(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/\u200b|\u200c|\u200d|\ufeff/g, '');
    s = s.replace(/[\u00a0\u2007\u202f]/g, ' ');
    s = s.replace(/\u2192/g, '->').replace(/\u2190/g, '<-').replace(/\u2265/g, '>=').replace(/\u2264/g, '<=');
    s = s.replace(/\u2212/g, '-').replace(/[\u2010\u2011\u2012]/g, '-').replace(/\u2015/g, '\u2014');
    s = s.replace(/[\u2713\u2714\u2705]/g, '');
    s = s.replace(/[\u25aa\u25cf\u25e6\u2023\u2043]/g, '\u2022');
    // Members see FORGE Cast, never the data vendor behind it.
    s = s.replace(/rent\s?cast/gi, 'FORGE Cast');
    s = s.replace(/[^\t\n\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\u2122]/g, '');
    s = s.replace(/ {2,}/g, ' ');
    return s;
  }

  function stripMd(s) {
    return String(s || '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1$2')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1')
      .trim();
  }

  // ───────────────────────── parsing ─────────────────────────

  var CAPS_LINE = /^[A-Z][A-Z0-9 &\/'\u2019,.\-\u2014\u2013():+%$]{3,90}$/;
  var NUM_CAPS_LINE = /^(\d{1,2})[.)]\s+([A-Z][A-Z0-9 &\/'\u2019,.\-\u2014\u2013():+%$]{2,90})$/;
  var ADDRESS_LINE = /\b\d{1,6}\s+[^,\n]{3,60},\s*[^,\n]{2,40},?\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/;

  function isCapsHeading(line) {
    if (!CAPS_LINE.test(line)) return false;
    if (/[a-z]/.test(line)) return false;
    var letters = line.replace(/[^A-Z]/g, '');
    if (letters.length < 3) return false;
    return line.split(/\s+/).length <= 12;
  }

  function isTableLine(line) { return /^\s*\|.*\|?\s*$/.test(line) && line.indexOf('|', line.indexOf('|') + 1) !== -1; }
  function isTableSeparator(line) { return /^\s*\|?[\s:\-|]+\|?\s*$/.test(line) && line.indexOf('-') !== -1 && line.indexOf('|') !== -1; }

  function splitRow(line) {
    var t = line.trim();
    if (t.charAt(0) === '|') t = t.slice(1);
    if (t.charAt(t.length - 1) === '|') t = t.slice(0, -1);
    return t.split('|').map(function (c) { return c.trim(); });
  }

  // ARIS ends a document reply with "Tap Download PDF below this message...".
  // That line is for the chat, not for the PDF.
  function stripHint(text) {
    return String(text == null ? '' : text).replace(/(?:^|\n)[ \t>*_]*tap download pdf[^\n]*/gi, '').replace(/\s+$/, '');
  }

  // Did the member ask for a PDF / printable version? Used to show the
  // Download PDF bar on ARIS's reply even if the reply is short.
  var PDF_WORD = /\bpdfs?\b/i;
  var PDF_VERB = /\b(give|make|turn|convert|create|send|get|export|save|put|want|need|can i|could you|can you|please|download|generate|share|email)\b/i;
  var PRINT_ASK = /\bprintable\b|\bprinter[- ]friendly\b|\bprint[- ]?outs?\b|\bprint (?:this|that|it|these|out)\b|\bhard copy\b/i;
  function wantsPdf(userText) {
    var t = String(userText == null ? '' : userText);
    if (!t || t.length > 600) return false;
    if (PRINT_ASK.test(t)) return true;
    return PDF_WORD.test(t) && PDF_VERB.test(t);
  }

  function parseDocument(rawText, options) {
    options = options || {};
    var text = stripHint(rawText).replace(/\r\n?/g, '\n').replace(/\t/g, '  ');
    var lines = text.split('\n');
    var blocks = [];
    var para = [];
    var i = 0;

    function flushPara() {
      if (!para.length) return;
      var joined = para.join(' ').replace(/\s+/g, ' ').trim();
      para = [];
      if (!joined) return;
      var callout = joined.length <= 100 && joined.match(/^(?:\*\*)?(Recommended [^:*]{2,40}):(?:\*\*)?\s*(.+)$/i);
      if (callout) {
        blocks.push({ type: 'callout', label: stripMd(callout[1]), value: stripMd(callout[2]) });
      } else if (joined.length <= 110 && /:$/.test(stripMd(joined))) {
        blocks.push({ type: 'label', text: stripMd(joined) });
      } else {
        blocks.push({ type: 'p', text: joined });
      }
    }

    // Title and address: the first line is the title when it reads like one.
    var title = '';
    var address = '';
    while (i < lines.length && !lines[i].trim()) i += 1;
    if (i < lines.length && !options.noTitle) {
      var first = lines[i].trim();
      var md = first.match(/^#{1,2}\s+(.*)$/);
      var plain = !md && !/^[-*\u2022]\s|^\d+[.)]\s|^\||^#{3,}/.test(first) && first.length <= 100 && !/[.!?]$/.test(first) && !isCapsHeading(first);
      if (md || plain) {
        title = stripMd(md ? md[1] : first);
        i += 1;
        var j = i;
        while (j < lines.length && !lines[j].trim()) j += 1;
        if (j < lines.length && lines[j].trim().length <= 120 && ADDRESS_LINE.test(lines[j]) && !/^[-*\u2022|#]/.test(lines[j].trim())) {
          address = stripMd(lines[j]);
          i = j + 1;
        }
      }
    }
    if (!address) {
      var found = text.match(ADDRESS_LINE);
      if (found && options.findAddress !== false) address = found[0].trim();
    }

    for (; i < lines.length; i += 1) {
      var line = lines[i];
      var t = line.trim();
      if (!t) { flushPara(); continue; }

      if (isTableLine(t)) {
        flushPara();
        var rows = [];
        var hasSep = false;
        while (i < lines.length && isTableLine(lines[i].trim())) {
          if (isTableSeparator(lines[i])) hasSep = true;
          else rows.push(splitRow(lines[i]));
          i += 1;
        }
        i -= 1;
        if (rows.length) blocks.push({ type: 'table', header: rows[0], rows: rows.slice(1), headerKnown: hasSep || rows.length > 1 });
        continue;
      }
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(t)) { flushPara(); blocks.push({ type: 'rule' }); continue; }

      var h = t.match(/^(#{1,4})\s+(.*)$/);
      if (h) { flushPara(); blocks.push({ type: 'heading', level: Math.min(h[1].length, 3), text: stripMd(h[2]) }); continue; }

      var nc = t.match(NUM_CAPS_LINE);
      if (nc && !/[a-z]/.test(t)) { flushPara(); blocks.push({ type: 'heading', level: 2, text: nc[1] + '. ' + nc[2] }); continue; }
      if (isCapsHeading(t)) { flushPara(); blocks.push({ type: 'heading', level: 1, text: t }); continue; }
      var boldOnly = t.match(/^\*\*([^*]{2,90})\*\*:?$/);
      if (boldOnly) { flushPara(); blocks.push({ type: 'heading', level: 3, text: boldOnly[1].trim() }); continue; }

      var b = line.match(/^(\s*)([-*\u2022])\s+(.*)$/);
      if (b) {
        flushPara();
        var btxt = b[3].trim();
        // "- What you need access to:" introduces the bullets after it.
        if (btxt.length <= 100 && /:$/.test(stripMd(btxt))) blocks.push({ type: 'label', text: stripMd(btxt) });
        else blocks.push({ type: 'bullet', level: b[1].length >= 2 ? 1 : 0, text: btxt });
        continue;
      }
      var n = line.match(/^(\s*)(\d{1,3})[.)]\s+(.*)$/);
      if (n) {
        flushPara();
        blocks.push({ type: 'number', n: n[2], level: n[1].length >= 2 ? 1 : 0, text: n[3].trim() });
        continue;
      }
      para.push(t);
    }
    flushPara();

    return { title: title || (options.fallbackTitle || DEFAULT_TITLE), hasTitle: !!title, address: address, blocks: blocks };
  }

  // A response is document-style when it is long and carries real structure.
  function isDocument(text) {
    var s = stripHint(text);
    if (s.length < 700) return false;
    if (/^\s*(?:#\s*)?LOI Prep\b/i.test(s) && s.length >= 700) return true;
    if (s.length < 1200) return false;
    var parsed = parseDocument(s, { findAddress: false });
    var headings = 0;
    var tableRows = 0;
    var items = 0;
    parsed.blocks.forEach(function (b) {
      if (b.type === 'heading') headings += 1;
      else if (b.type === 'table') tableRows += b.rows.length;
      else if (b.type === 'bullet' || b.type === 'number') items += 1;
    });
    if (tableRows >= 3 && s.length >= 1200) return true;
    return headings >= 2 && items >= 3;
  }

  // Title for exporting any single ARIS message. Document-style answers keep
  // their own title line; ordinary chat replies become "ARIS — <first line>".
  function exportTitle(text, requested) {
    var body = stripHint(text);
    var parsed = parseDocument(body);
    var docLike = requested || isDocument(body) || (parsed.hasTitle && parsed.blocks.length >= 3);
    if (docLike && parsed.hasTitle) return { title: parsed.title, noTitle: false };
    var firstLine = '';
    var lines = body.split('\n');
    for (var k = 0; k < lines.length; k += 1) {
      var cand = stripMd(lines[k].replace(/^\s*(?:#{1,4}\s+|[-*\u2022]\s+|\d+[.)]\s+|\|)/, '')).replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
      if (cand && !/^[-:| ]+$/.test(cand)) { firstLine = cand; break; }
    }
    firstLine = clean(firstLine);
    if (firstLine.length > 60) firstLine = firstLine.slice(0, 57).replace(/\s+\S*$/, '') + '\u2026';
    return { title: 'ARIS \u2014 ' + (firstLine || 'Message'), noTitle: true };
  }

  function slugify(title) {
    var s = clean(title).replace(/[\u2013\u2014]/g, '-').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return (s || 'ARIS-Document').slice(0, 80);
  }

  // ───────────────────────── PDF layout ─────────────────────────

  var C = {
    navy: [15, 32, 53], gold: [200, 155, 60], ink: [31, 41, 55], grey: [107, 114, 128],
    line: [209, 213, 219], zebra: [243, 244, 246], cream: [251, 245, 230], white: [255, 255, 255]
  };

  // **bold** / *italic* runs
  function inlineRuns(text) {
    var out = [];
    var s = clean(text)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, function (m, label, url) { return label === url ? url : label + ' (' + url + ')'; })
      .replace(/`([^`]+)`/g, '$1');
    var re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*)/g;
    var last = 0;
    var m;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push({ text: s.slice(last, m.index), bold: false, italic: false });
      var tok = m[0];
      if (tok.indexOf('**') === 0 || tok.indexOf('__') === 0) out.push({ text: tok.slice(2, -2), bold: true, italic: false });
      else out.push({ text: tok.slice(1, -1), bold: false, italic: true });
      last = m.index + tok.length;
    }
    if (last < s.length) out.push({ text: s.slice(last), bold: false, italic: false });
    return out;
  }

  // "Label: rest" at the start of a bullet reads better with the label bold.
  function boldLead(text) {
    if (/\*\*|__/.test(text)) return text;
    var m = text.match(/^([A-Za-z][A-Za-z0-9 \/&'\u2019.()+\-]{1,38}):\s+(\S[\s\S]*)$/);
    return m ? '**' + m[1] + ':** ' + m[2] : text;
  }

  function fontName(run) { return run.bold && run.italic ? 'bolditalic' : run.bold ? 'bold' : run.italic ? 'italic' : 'normal'; }

  function buildPdf(JsPDF, parsed, options) {
    options = options || {};
    var doc = new JsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait', compress: true });
    var PW = doc.internal.pageSize.getWidth();
    var PH = doc.internal.pageSize.getHeight();
    var ML = 54, MR = 54;
    var CW = PW - ML - MR;
    var FIRST_BAND = 78, NEXT_BAND = 34;
    var BOTTOM = PH - 58;
    var title = clean(options.title || parsed.title || DEFAULT_TITLE);
    var address = clean(options.address || parsed.address || '');
    var dateText = options.date || new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    var logo = options.logo || null;
    var logoDims = null;
    if (logo) {
      try { var props = doc.getImageProperties(logo); logoDims = { w: props.width, h: props.height }; }
      catch (e) { logo = null; }
    }
    var y = 0;
    var pageNo = 1;

    doc.setProperties({ title: title, subject: 'Prepared with ARIS by FORGE', author: 'FORGE', creator: 'FORGE' });

    function setFill(c) { doc.setFillColor(c[0], c[1], c[2]); }
    function setText(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function setDraw(c) { doc.setDrawColor(c[0], c[1], c[2]); }

    // The built-in fonts are drawn without kerning, so measure without it.
    // (jsPDF's own getTextWidth applies kerning pairs and comes up short,
    // which squeezes the space after words like "T-12" and "You're".)
    function tw(text) {
      return doc.getStringUnitWidth(text, { kerning: {} }) * doc.getFontSize() / doc.internal.scaleFactor;
    }

    function splitPlain(text, width) {
      var words = String(text).split(/\s+/).filter(Boolean);
      var out = [];
      var cur = '';
      words.forEach(function (w) {
        var next = cur ? cur + ' ' + w : w;
        if (tw(next) > width && cur) { out.push(cur); cur = w; } else cur = next;
      });
      if (cur) out.push(cur);
      return out.length ? out : [''];
    }

    function drawLogo(height, x, yy) {
      if (logo && logoDims) {
        doc.addImage(logo, 'PNG', x, yy, height * (logoDims.w / logoDims.h), height);
      } else {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(height * 0.6); setText(C.gold);
        doc.text('FORGE', x, yy + height * 0.7);
      }
    }

    function firstHeader() {
      setFill(C.navy); doc.rect(0, 0, PW, FIRST_BAND, 'F');
      setFill(C.gold); doc.rect(0, FIRST_BAND, PW, 3, 'F');
      drawLogo(52, ML, 13);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); setText(C.gold);
      doc.text('ARIS DOCUMENT', PW - MR, 34, { align: 'right', charSpace: 1.2 });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); setText([210, 217, 226]);
      doc.text('Prepared ' + dateText, PW - MR, 49, { align: 'right' });
      y = FIRST_BAND + 30;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(21); setText(C.navy);
      var tl = splitPlain(title, CW);
      tl.forEach(function (ln) { doc.text(ln, ML, y); y += 26; });
      y -= 8;
      if (address) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(11.5); setText(C.grey);
        splitPlain(address, CW).forEach(function (ln) { y += 6; doc.text(ln, ML, y + 8); y += 8; });
        y += 2;
      }
      y += 12;
      setDraw(C.line); doc.setLineWidth(0.6); doc.line(ML, y, PW - MR, y);
      y += 18;
    }

    function nextHeader() {
      setFill(C.navy); doc.rect(0, 0, PW, NEXT_BAND, 'F');
      setFill(C.gold); doc.rect(0, NEXT_BAND, PW, 1.5, 'F');
      drawLogo(20, ML, 7);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); setText([210, 217, 226]);
      var shortTitle = title;
      while (shortTitle.length > 4 && tw(shortTitle) > CW * 0.6) shortTitle = shortTitle.slice(0, -2);
      if (shortTitle !== title) shortTitle = shortTitle.replace(/\s+$/, '') + '\u2026';
      doc.text(shortTitle, PW - MR, 21, { align: 'right' });
      y = NEXT_BAND + 28;
    }

    function newPage() {
      doc.addPage();
      pageNo += 1;
      nextHeader();
    }

    function ensure(h) { if (y + h > BOTTOM) newPage(); }

    function lineHeight(size) { return size * 1.42; }

    // Greedy wrap of mixed-style runs.
    function wrapRuns(runs, width, size, firstIndent) {
      var lines = [];
      var cur = [];
      var curW = 0;
      var avail = width - (firstIndent || 0);
      function push() { lines.push(cur); cur = []; curW = 0; avail = width; }
      runs.forEach(function (run) {
        var f = fontName(run);
        doc.setFont('helvetica', f); doc.setFontSize(size);
        var parts = run.text.split(/(\s+)/);
        parts.forEach(function (part) {
          if (part === '') return;
          var isSpace = /^\s+$/.test(part);
          if (isSpace && !cur.length) return;
          var w = tw(part);
          if (!isSpace && curW + w > avail && cur.length) push();
          if (!isSpace && w > avail) {
            var chunk = '';
            part.split('').forEach(function (ch) {
              if (tw(chunk + ch) > avail && chunk) {
                cur.push({ text: chunk, font: f }); push(); chunk = '';
              }
              chunk += ch;
            });
            part = chunk; w = tw(part);
          }
          cur.push({ text: part, font: f }); curW += w;
        });
      });
      if (cur.length) lines.push(cur);
      lines.forEach(function (ln) {
        while (ln.length && /^\s+$/.test(ln[ln.length - 1].text)) ln.pop();
      });
      return lines;
    }

    function drawRuns(lines, x, size, color, opts) {
      opts = opts || {};
      var lh = lineHeight(size);
      lines.forEach(function (ln, idx) {
        ensure(lh);
        var cx = x + (idx === 0 ? (opts.firstIndent || 0) : 0);
        ln.forEach(function (seg) {
          doc.setFont('helvetica', seg.font); doc.setFontSize(size); setText(seg.font.indexOf('bold') === 0 && opts.boldColor ? opts.boldColor : color);
          doc.text(seg.text, cx, y + size);
          cx += tw(seg.text);
        });
        y += lh;
      });
    }

    function paragraph(text, opts) {
      opts = opts || {};
      var size = opts.size || 10;
      var runs = inlineRuns(text);
      if (opts.bold) runs.forEach(function (r) { r.bold = true; });
      var lines = wrapRuns(runs, CW - (opts.indent || 0), size);
      ensure(lineHeight(size) * Math.min(lines.length, 2) + (opts.keep || 0));
      drawRuns(lines, ML + (opts.indent || 0), size, opts.color || C.ink, { boldColor: opts.boldColor || C.navy });
      y += opts.after == null ? 6 : opts.after;
    }

    function heading(level, text) {
      var t = clean(text);
      if (level === 1) {
        ensure(70); y += 12;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(13.5); setText(C.navy);
        var l1 = splitPlain(t, CW);
        l1.forEach(function (ln) { doc.text(ln, ML, y + 13); y += 18; });
        setFill(C.gold); doc.rect(ML, y + 1, 46, 2.2, 'F');
        setDraw(C.line); doc.setLineWidth(0.5); doc.line(ML + 50, y + 2.1, PW - MR, y + 2.1);
        y += 14;
      } else if (level === 2) {
        ensure(52); y += 8;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); setText(C.navy);
        splitPlain(t, CW).forEach(function (ln) { doc.text(ln, ML, y + 11.5); y += 16; });
        y += 2;
      } else {
        ensure(44); y += 4;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); setText(C.ink);
        splitPlain(t, CW).forEach(function (ln) { doc.text(ln, ML, y + 10.5); y += 15; });
      }
    }

    function bullet(item) {
      var size = 10;
      var indent = item.level ? 30 : 14;
      var runs = inlineRuns(boldLead(item.text));
      var lines = wrapRuns(runs, CW - indent - 4, size);
      var lh = lineHeight(size);
      ensure(lh * Math.min(lines.length, 2));
      var bx = ML + (item.level ? 16 : 3);
      setFill(item.level ? C.grey : C.gold);
      doc.circle(bx + 2, y + size * 0.62, item.level ? 1.3 : 1.7, 'F');
      drawRuns(lines, ML + indent, size, C.ink, { boldColor: C.navy });
      y += 2.5;
    }

    function numbered(item) {
      var size = 10;
      var indent = item.level ? 40 : 22;
      var lines = wrapRuns(inlineRuns(boldLead(item.text)), CW - indent - 4, size);
      var lh = lineHeight(size);
      ensure(lh * Math.min(lines.length, 2));
      doc.setFont('helvetica', 'bold'); doc.setFontSize(size); setText(C.gold);
      doc.text(item.n + '.', ML + (item.level ? 18 : 2), y + size);
      drawRuns(lines, ML + indent, size, C.ink, { boldColor: C.navy });
      y += 2.5;
    }

    function callout(label, value) {
      var size = 13;
      var runs = [{ text: label + ': ', bold: true, italic: false }, { text: clean(value), bold: true, italic: false }];
      var lines = wrapRuns(runs, CW - 34, size);
      var h = lines.length * lineHeight(size) + 22;
      ensure(h + 10);
      y += 6;
      setFill(C.cream); setDraw(C.gold); doc.setLineWidth(0.8);
      doc.roundedRect(ML, y, CW, h, 3, 3, 'FD');
      setFill(C.gold); doc.rect(ML, y, 5, h, 'F');
      var save = y;
      y += 11;
      drawRuns(lines, ML + 20, size, C.navy, { boldColor: C.navy });
      y = save + h + 12;
    }

    var NUMERIC = /^[\s$\u20ac(]*[-+]?[\d,.]+\s*(?:%|x|X|k|K|m|M|\)|\/\w+)?\s*$/;

    function table(block) {
      var cols = Math.max(block.header.length, block.rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0));
      var pad = 6, size = 9, lh = lineHeight(size);
      function norm(row) { var r = row.slice(0, cols); while (r.length < cols) r.push(''); return r; }
      var header = norm(block.header);
      var rows = block.rows.map(norm);
      var minW = [], maxW = [], numeric = [];
      for (var c = 0; c < cols; c += 1) {
        var mn = 0, mx = 0, allNum = rows.length > 0;
        [header].concat(rows).forEach(function (row, ri) {
          var runs = inlineRuns(row[c]);
          var wmax = 0, wmin = 0;
          runs.forEach(function (r) {
            doc.setFont('helvetica', ri === 0 ? 'bold' : fontName(r)); doc.setFontSize(size);
            wmax += tw(r.text);
            r.text.split(/\s+/).forEach(function (w) { wmin = Math.max(wmin, tw(w)); });
          });
          mn = Math.max(mn, wmin); mx = Math.max(mx, wmax);
          if (ri > 0 && row[c] && !NUMERIC.test(stripMd(clean(row[c])))) allNum = false;
        });
        minW.push(mn + pad * 2 + 2); maxW.push(mx + pad * 2 + 2); numeric.push(allNum);
      }
      var widths;
      var sumMax = maxW.reduce(function (a, b) { return a + b; }, 0);
      var sumMin = minW.reduce(function (a, b) { return a + b; }, 0);
      if (sumMax <= CW) {
        widths = maxW.map(function (w) { return w * (CW / sumMax); });
      } else if (sumMin >= CW) {
        widths = minW.map(function (w) { return w * (CW / sumMin); });
      } else {
        var spare = CW - sumMin;
        var want = maxW.reduce(function (a, w, k) { return a + (w - minW[k]); }, 0);
        widths = minW.map(function (w, k) { return w + spare * ((maxW[k] - w) / want); });
      }

      function rowLayout(row, isHeader) {
        var cells = row.map(function (cell, k) {
          var runs = inlineRuns(cell);
          if (isHeader) runs.forEach(function (r) { r.bold = true; });
          return wrapRuns(runs, widths[k] - pad * 2, size);
        });
        var n = cells.reduce(function (m, l) { return Math.max(m, l.length); }, 1);
        return { cells: cells, h: n * lh + 8 };
      }

      function drawRow(row, isHeader, zebra) {
        var lay = rowLayout(row, isHeader);
        if (!isHeader) ensure(lay.h);
        var x = ML;
        lay.cells.forEach(function (lines, k) {
          if (isHeader) setFill(C.navy); else if (zebra) setFill(C.zebra); else setFill(C.white);
          setDraw(C.line); doc.setLineWidth(0.5);
          doc.rect(x, y, widths[k], lay.h, 'FD');
          lines.forEach(function (ln, li) {
            var lineW = ln.reduce(function (a, seg) { doc.setFont('helvetica', seg.font); doc.setFontSize(size); return a + tw(seg.text); }, 0);
            var cx = x + pad;
            if (numeric[k] && !isHeader) cx = x + widths[k] - pad - lineW;
            else if (numeric[k] && isHeader) cx = x + widths[k] - pad - lineW;
            ln.forEach(function (seg) {
              doc.setFont('helvetica', seg.font); doc.setFontSize(size);
              setText(isHeader ? C.white : C.ink);
              doc.text(seg.text, cx, y + 4 + li * lh + size);
              cx += tw(seg.text);
            });
          });
          x += widths[k];
        });
        y += lay.h;
      }

      var headLay = rowLayout(header, true);
      ensure(headLay.h + (rows.length ? rowLayout(rows[0], false).h : 0) + 6);
      y += 2;
      drawRow(header, true, false);
      rows.forEach(function (row, ri) {
        var lay = rowLayout(row, false);
        if (y + lay.h > BOTTOM) { newPage(); drawRow(header, true, false); }
        drawRow(row, false, ri % 2 === 1);
      });
      y += 10;
    }

    firstHeader();
    parsed.blocks.forEach(function (b) {
      if (b.type === 'heading') heading(b.level, b.text);
      else if (b.type === 'p') paragraph(b.text);
      else if (b.type === 'label') paragraph(b.text, { bold: true, after: 4, keep: 30 });
      else if (b.type === 'bullet') bullet(b);
      else if (b.type === 'number') numbered(b);
      else if (b.type === 'table') table(b);
      else if (b.type === 'callout') callout(b.label, b.value);
      else if (b.type === 'rule') { y += 4; ensure(10); setDraw(C.line); doc.setLineWidth(0.6); doc.line(ML, y, PW - MR, y); y += 10; }
    });

    var total = doc.internal.getNumberOfPages();
    for (var p = 1; p <= total; p += 1) {
      doc.setPage(p);
      setDraw(C.line); doc.setLineWidth(0.6); doc.line(ML, PH - 44, PW - MR, PH - 44);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); setText(C.grey);
      doc.text(FOOTER_TEXT, ML, PH - 30);
      doc.text('Page ' + p + ' of ' + total, PW - MR, PH - 30, { align: 'right' });
    }
    return doc;
  }

  function createPdf(JsPDF, text, options) {
    options = options || {};
    var parsed = parseDocument(text, options);
    var doc = buildPdf(JsPDF, parsed, options);
    var title = options.title || parsed.title;
    return { doc: doc, title: title, address: options.address || parsed.address, filename: slugify(title) + '.pdf', parsed: parsed };
  }

  // ───────────────────────── browser: loading ─────────────────────────

  var jsPdfPromise = null;
  function loadJsPdf() {
    if (root.jspdf && root.jspdf.jsPDF) return Promise.resolve(root.jspdf.jsPDF);
    if (jsPdfPromise) return jsPdfPromise;
    jsPdfPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = JSPDF_URL;
      s.integrity = JSPDF_SRI;
      s.crossOrigin = 'anonymous';
      s.onload = function () { root.jspdf && root.jspdf.jsPDF ? resolve(root.jspdf.jsPDF) : reject(new Error('pdf-lib')); };
      s.onerror = function () { jsPdfPromise = null; reject(new Error('pdf-lib')); };
      document.head.appendChild(s);
    });
    return jsPdfPromise;
  }

  var logoPromise = null;
  function loadLogo() {
    if (logoPromise) return logoPromise;
    logoPromise = fetch(LOGO_PATH, { cache: 'force-cache' })
      .then(function (r) { if (!r.ok) throw new Error('logo'); return r.blob(); })
      .then(function (blob) {
        return new Promise(function (resolve, reject) {
          var fr = new FileReader();
          fr.onload = function () { resolve(String(fr.result)); };
          fr.onerror = function () { reject(new Error('logo')); };
          fr.readAsDataURL(blob);
        });
      })
      .catch(function () { logoPromise = null; return null; });
    return logoPromise;
  }

  function generate(text, options) {
    return Promise.all([loadJsPdf(), loadLogo()]).then(function (res) {
      var made = createPdf(res[0], text, Object.assign({ logo: res[1] }, options || {}));
      made.blob = made.doc.output('blob');
      made.dataUrl = null;
      return made;
    });
  }

  // ───────────────────────── browser: UI ─────────────────────────

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  var STYLE_ID = 'adp-style';
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '.adp-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 4px 0;font-family:inherit}',
      '.adp-bar-label{font-size:11px;color:#9CA3AF;margin-right:2px}',
      '.adp-btn{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:8px;border:1px solid rgba(200,155,60,.45);background:rgba(200,155,60,.10);color:#C89B3C;font-size:12px;font-weight:600;line-height:1;font-family:inherit;cursor:pointer;transition:background .15s,color .15s}',
      '.adp-btn:hover{background:#C89B3C;color:#0D1B2A}',
      '.adp-btn[disabled]{opacity:.55;cursor:default;pointer-events:none}',
      '.adp-btn.adp-primary{background:#C89B3C;color:#0D1B2A}',
      '.adp-btn.adp-primary:hover{background:#d8ac4d}',
      '.adp-icon{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-left:6px;padding:0;border-radius:50%;background:transparent;border:none;color:#6B7280;cursor:pointer;vertical-align:-4px;transition:color .15s,background .15s}',
      '.adp-icon:hover,.adp-icon:focus-visible{color:#C89B3C;background:rgba(200,155,60,.14);outline:none}',
      '.adp-icon.adp-busy{color:#C89B3C;opacity:.6;cursor:progress}',
      '.adp-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#0f2035;color:#fff;border:1px solid rgba(200,155,60,.5);padding:11px 18px;border-radius:10px;font-size:13px;font-weight:500;line-height:1.4;font-family:inherit;z-index:100000;box-shadow:0 8px 28px rgba(0,0,0,.4);max-width:90vw}',
      '.adp-toast.adp-error{border-color:#ef4444}',
      '.adp-toast a{color:#C89B3C;margin-left:8px}',
      '.adp-overlay{position:fixed;inset:0;background:rgba(0,0,0,.62);display:none;align-items:center;justify-content:center;z-index:99999;padding:16px}',
      '.adp-overlay.adp-open{display:flex}',
      '.adp-modal{background:#0f2035;border:1px solid rgba(200,155,60,.4);border-radius:14px;width:100%;max-width:460px;max-height:86vh;display:flex;flex-direction:column;color:#fff;font-family:inherit}',
      '.adp-modal-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;border-bottom:1px solid rgba(255,255,255,.08)}',
      '.adp-modal-title{font-weight:700;font-size:15px}',
      '.adp-close{background:none;border:none;color:#9CA3AF;font-size:22px;cursor:pointer;line-height:1}',
      '.adp-modal-body{padding:14px 18px 18px;overflow:auto}',
      '.adp-doc-line{font-size:12px;color:#9CA3AF;margin-bottom:10px}',
      '.adp-doc-line strong{color:#C89B3C}',
      '.adp-input,.adp-select{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:#0D1B2A;color:#fff;font-size:13px;font-family:inherit;margin-bottom:8px}',
      '.adp-deals{display:flex;flex-direction:column;gap:6px;max-height:210px;overflow:auto;margin-bottom:10px}',
      '.adp-deal{display:flex;flex-direction:column;gap:2px;text-align:left;padding:10px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:#162840;color:#fff;cursor:pointer;font-family:inherit}',
      '.adp-deal:hover{border-color:#C89B3C}',
      '.adp-deal.adp-match{border-color:#C89B3C;background:rgba(200,155,60,.12)}',
      '.adp-deal-addr{font-size:13px;font-weight:600}',
      '.adp-deal-meta{font-size:11px;color:#9CA3AF}',
      '.adp-tag{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:6px;background:#C89B3C;color:#0D1B2A;font-size:10px;font-weight:700}',
      '.adp-empty{font-size:12px;color:#9CA3AF;padding:8px 2px}',
      '.adp-divider{font-size:11px;color:#9CA3AF;text-align:center;margin:8px 0;text-transform:uppercase;letter-spacing:.6px}'
    ].join('');
    document.head.appendChild(st);
  }

  function toast(message, isError, linkHref, linkText) {
    injectStyle();
    var t = document.createElement('div');
    t.className = 'adp-toast' + (isError ? ' adp-error' : '');
    t.setAttribute('role', 'status');
    t.textContent = message;
    if (linkHref) {
      var a = document.createElement('a');
      a.href = linkHref; a.textContent = linkText || 'Open';
      t.appendChild(a);
    }
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, linkHref ? 6000 : 3200);
  }

  function friendlyError(err) {
    if (err && err.message === 'pdf-lib') return 'Could not load the PDF tool. Check your connection and try again.';
    return (err && err.message) || 'Something went wrong. Try again.';
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result)); };
      fr.onerror = function () { reject(new Error('Could not read the PDF.')); };
      fr.readAsDataURL(blob);
    });
  }

  function canShareFiles() {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function' || typeof navigator.share !== 'function' || typeof File !== 'function') return false;
      return navigator.canShare({ files: [new File(['%PDF'], 'x.pdf', { type: 'application/pdf' })] });
    } catch (e) { return false; }
  }

  function normalizeAddress(a) {
    var s = String(a || '').toLowerCase().split(',')[0];
    var map = { avenue: 'ave', street: 'st', road: 'rd', drive: 'dr', boulevard: 'blvd', lane: 'ln', court: 'ct', place: 'pl', circle: 'cir', parkway: 'pkwy', highway: 'hwy', terrace: 'ter', north: 'n', south: 's', east: 'e', west: 'w' };
    return s.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map(function (w) { return map[w] || w; }).join(' ');
  }
  function addressMatches(a, b) {
    var x = normalizeAddress(a), y = normalizeAddress(b);
    if (!x || !y || !/^\d/.test(x) || !/^\d/.test(y)) return false;
    return x === y || x.indexOf(y) === 0 || y.indexOf(x) === 0;
  }

  function guessDealType(text) {
    return /5\s*\+|five or more|multifamily|multi-family|commercial/i.test(String(text || '').slice(0, 4000)) ? 'commercial_5plus' : 'wholesale';
  }

  // opts: { getToken: () => string|Promise<string>, getText, title, address }
  var modalEl = null;
  function ensureModal() {
    if (modalEl) return modalEl;
    injectStyle();
    modalEl = document.createElement('div');
    modalEl.className = 'adp-overlay';
    modalEl.innerHTML = [
      '<div class="adp-modal" role="dialog" aria-modal="true" aria-label="Save to Deal">',
      '<div class="adp-modal-head"><div class="adp-modal-title">Save PDF to a deal</div><button type="button" class="adp-close" aria-label="Close">&times;</button></div>',
      '<div class="adp-modal-body">',
      '<div class="adp-doc-line"></div>',
      '<input class="adp-input adp-search" placeholder="Search your deals...">',
      '<div class="adp-deals"></div>',
      '<div class="adp-divider">or create a new deal</div>',
      '<input class="adp-input adp-new-address" placeholder="Property address">',
      '<select class="adp-select adp-new-type">',
      '<optgroup label="Residential"><option value="wholesale">Wholesale</option><option value="fix_flip">Fix &amp; Flip</option><option value="lt_rental">LT Rental</option><option value="str_mtr">STR / MTR</option><option value="units_2_4">2-4 Units</option></optgroup>',
      '<optgroup label="Commercial"><option value="commercial_5plus">Commercial \u2014 5+ Units</option></optgroup>',
      '</select>',
      '<button type="button" class="adp-btn adp-primary adp-create" style="width:100%;justify-content:center">+ Create deal &amp; save PDF</button>',
      '</div></div>'
    ].join('');
    document.body.appendChild(modalEl);
    modalEl.addEventListener('click', function (e) { if (e.target === modalEl) closeModal(); });
    modalEl.querySelector('.adp-close').addEventListener('click', closeModal);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });
    return modalEl;
  }
  function closeModal() { if (modalEl) modalEl.classList.remove('adp-open'); }

  function authHeaders(token) { return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }; }

  function openSaveToDeal(ctx) {
    var modal = ensureModal();
    var search = modal.querySelector('.adp-search');
    var list = modal.querySelector('.adp-deals');
    var newAddr = modal.querySelector('.adp-new-address');
    var newType = modal.querySelector('.adp-new-type');
    var createBtn = modal.querySelector('.adp-create');
    var docLine = modal.querySelector('.adp-doc-line');
    var deals = null;
    var busy = false;
    var parsed = parseDocument(ctx.text);
    var title = ctx.title || parsed.title;
    var address = ctx.address || parsed.address;

    docLine.innerHTML = 'Saving <strong>' + esc(title) + '</strong> as a PDF.';
    search.value = '';
    newAddr.value = address || '';
    newType.value = guessDealType(ctx.text);
    modal.classList.add('adp-open');

    function setBusy(on) {
      busy = on;
      modal.querySelector('.adp-modal').style.opacity = on ? '.55' : '';
      modal.querySelector('.adp-modal').style.pointerEvents = on ? 'none' : '';
    }

    function render() {
      var q = search.value.trim().toLowerCase();
      var shown = (deals || []).filter(function (d) { return !q || String(d.property_address || '').toLowerCase().indexOf(q) !== -1; });
      shown.sort(function (a, b) { return (addressMatches(b.property_address, address) ? 1 : 0) - (addressMatches(a.property_address, address) ? 1 : 0); });
      if (!shown.length) {
        list.innerHTML = '<div class="adp-empty">' + ((deals || []).length ? 'No deals match that search.' : 'No deals in your CRM yet. Create one below.') + '</div>';
        return;
      }
      list.innerHTML = '';
      shown.forEach(function (d) {
        var b = document.createElement('button');
        var match = addressMatches(d.property_address, address);
        b.type = 'button';
        b.className = 'adp-deal' + (match ? ' adp-match' : '');
        b.innerHTML = '<span class="adp-deal-addr">' + esc(d.property_address || 'Untitled property') + (match ? '<span class="adp-tag">This property</span>' : '') + '</span>' +
          '<span class="adp-deal-meta">' + esc(String(d.deal_type || '').replace(/_/g, ' ')) + (d.stage ? ' \u00b7 ' + esc(d.stage) : '') + '</span>';
        b.addEventListener('click', function () { saveTo(d.id, d.property_address); });
        list.appendChild(b);
      });
    }

    function saveTo(dealId, dealLabel) {
      if (busy) return;
      setBusy(true);
      toast('Building your PDF...');
      Promise.all([Promise.resolve(ctx.getToken()), generate(ctx.text, { title: title, address: address })]).then(function (res) {
        var token = res[0];
        return blobToDataUrl(res[1].blob).then(function (dataUrl) {
          return fetch('/api/deal-documents', {
            method: 'POST',
            headers: authHeaders(token),
            body: JSON.stringify({ action: 'create', deal_id: dealId, source_tool: 'aris_document', title: title, file_data: dataUrl })
          });
        });
      }).then(function (r) {
        if (!r.ok) throw new Error('Could not save to that deal. Try again.');
        closeModal();
        toast('Saved to ' + (dealLabel || 'your deal'), false, '/crm.html', 'Open CRM');
      }).catch(function (err) {
        toast(friendlyError(err), true);
      }).then(function () { setBusy(false); });
    }

    createBtn.onclick = function () {
      if (busy) return;
      var addr = newAddr.value.trim();
      if (!addr) { toast('Enter a property address first.', true); return; }
      setBusy(true);
      Promise.resolve(ctx.getToken()).then(function (token) {
        return fetch('/api/crm-deals', { method: 'POST', headers: authHeaders(token), body: JSON.stringify({ action: 'create', property_address: addr, deal_type: newType.value }) });
      }).then(function (r) {
        if (!r.ok) throw new Error('Could not create the deal. Try again.');
        return r.json();
      }).then(function (data) {
        if (!data || !data.deal || !data.deal.id) throw new Error('Deal created, but it could not be found. Check your CRM pipeline.');
        setBusy(false);
        saveTo(data.deal.id, addr);
      }).catch(function (err) { setBusy(false); toast(friendlyError(err), true); });
    };
    search.oninput = render;

    list.innerHTML = '<div class="adp-empty">Loading your deals...</div>';
    Promise.resolve(ctx.getToken()).then(function (token) {
      if (!token) throw new Error('Still finishing sign-in. Try again in a moment.');
      return fetch('/api/crm-deals?action=list', { headers: { Authorization: 'Bearer ' + token } });
    }).then(function (r) { return r.ok ? r.json() : { deals: [] }; })
      .then(function (data) { deals = (data && data.deals) || []; render(); })
      .catch(function (err) { deals = []; render(); toast(friendlyError(err), true); });
  }

  // Adds the action bar under an ARIS message. host is the message's content
  // column (the element that holds the bubble). Safe to call twice.
  function attach(host, text, opts) {
    opts = opts || {};
    if (!host || host.querySelector(':scope > .adp-bar')) return null;
    if (!opts.force && !opts.requested && !isDocument(text)) return null;
    injectStyle();
    var bar = document.createElement('div');
    bar.className = 'adp-bar';
    var label = document.createElement('span');
    label.className = 'adp-bar-label';
    label.textContent = 'Turn this into a PDF:';
    bar.appendChild(label);

    function btn(textLabel, primary, handler) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'adp-btn' + (primary ? ' adp-primary' : '');
      b.textContent = textLabel;
      b.addEventListener('click', function () {
        if (b.disabled) return;
        var original = b.textContent;
        b.disabled = true; b.textContent = 'Working...';
        Promise.resolve().then(function () { return handler(); })
          .catch(function (err) { toast(friendlyError(err), true); })
          .then(function () { b.disabled = false; b.textContent = original; });
      });
      bar.appendChild(b);
      return b;
    }

    btn('\u2B07 Download PDF', true, function () {
      return generate(text, { title: opts.title, address: opts.address }).then(function (made) { downloadBlob(made.blob, made.filename); });
    });
    btn('\uD83D\uDCBE Save to Deal', false, function () {
      openSaveToDeal({ text: text, title: opts.title, address: opts.address, getToken: opts.getToken || function () { return ''; } });
    });
    if (canShareFiles()) {
      btn('\u2197 Share', false, function () {
        return generate(text, { title: opts.title, address: opts.address }).then(function (made) {
          var file = new File([made.blob], made.filename, { type: 'application/pdf' });
          return navigator.share({ files: [file], title: made.title }).catch(function (err) {
            if (err && err.name === 'AbortError') return;
            throw err;
          });
        });
      });
    }
    host.appendChild(bar);
    return bar;
  }

  // A small PDF icon in an ARIS message's meta row, on every message. It
  // exports just that message through the same renderer. It never opens the
  // deal picker; the gold bar (document-style answers) does that.
  var ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11v6"/><path d="m9.5 14.5 2.5 2.5 2.5-2.5"/></svg>';
  function attachIcon(metaEl, text, opts) {
    opts = opts || {};
    if (!metaEl || metaEl.querySelector('.adp-icon')) return null;
    if (!String(text == null ? '' : text).trim()) return null;
    injectStyle();
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'adp-icon';
    b.setAttribute('aria-label', 'Download this message as a PDF');
    b.title = 'Download this message as a PDF';
    b.innerHTML = ICON_SVG;
    b.addEventListener('click', function () {
      if (b.disabled) return;
      b.disabled = true; b.classList.add('adp-busy');
      var t = exportTitle(text, opts.requested);
      generate(text, { title: t.title, noTitle: t.noTitle }).then(function (made) { downloadBlob(made.blob, made.filename); })
        .catch(function (err) { toast(friendlyError(err), true); })
        .then(function () { b.disabled = false; b.classList.remove('adp-busy'); });
    });
    metaEl.appendChild(b);
    return b;
  }

  return {
    FOOTER_TEXT: FOOTER_TEXT,
    wantsPdf: wantsPdf,
    stripHint: stripHint,
    exportTitle: exportTitle,
    attachIcon: attachIcon,
    clean: clean,
    parseDocument: parseDocument,
    isDocument: isDocument,
    slugify: slugify,
    buildPdf: buildPdf,
    createPdf: createPdf,
    addressMatches: addressMatches,
    guessDealType: guessDealType,
    generate: generate,
    attach: attach
  };
});
