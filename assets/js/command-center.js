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
  var NUMBER_FIELDS = [
    { key: 'arv', label: 'ARV', aliases: ['arv', 'after_repair_value', 'afterRepairValue'] },
    { key: 'purchase_price', label: 'Purchase Price', aliases: ['purchase_price', 'purchasePrice', 'purchase', 'asking_price', 'askingPrice', 'offer_price', 'offerPrice'] },
    { key: 'repairs', label: 'Repairs', aliases: ['repairs', 'rehab', 'repair_cost', 'repairCost', 'rehab_cost', 'rehabCost'] },
    { key: 'assignment_fee', label: 'Est. Assignment Fee', aliases: ['assignment_fee', 'assignmentFee', 'est_assignment_fee', 'estAssignmentFee'], optional: true },
    { key: 'monthly_rent', label: 'Monthly Rent', aliases: ['monthly_rent', 'monthlyRent', 'rent'] },
    { key: 'monthly_expenses', label: 'Monthly Expenses', aliases: ['monthly_expenses', 'monthlyExpenses', 'expenses'] },
    { key: 'entry_fee', label: 'Entry Fee / Down Payment', aliases: ['entry_fee', 'entryFee', 'down_payment', 'downPayment'] },
    { key: 'loan_balance', label: 'Loan / Existing Balance', aliases: ['loan_balance', 'loanBalance', 'existing_balance', 'existingBalance', 'loan'] },
    { key: 'interest_rate', label: 'Interest Rate (%)', aliases: ['interest_rate', 'interestRate', 'rate'] },
    { key: 'monthly_payment', label: 'Monthly Payment', aliases: ['monthly_payment', 'monthlyPayment', 'payment'] },
    { key: 'units', label: 'Units', aliases: ['units', 'unit_count', 'unitCount'] },
    { key: 'annual_noi', label: 'Annual NOI', aliases: ['annual_noi', 'annualNoi', 'noi'] },
    { key: 'monthly_gross_income', label: 'Monthly Gross Income', aliases: ['monthly_gross_income', 'monthlyGrossIncome', 'gross_income', 'grossIncome'], optional: true },
  ];
  var FIELD_BY_KEY = NUMBER_FIELDS.reduce(function (map, field) {
    map[field.key] = field;
    return map;
  }, {});
  var STRATEGY_FIELDS = {
    wholesale: ['arv', 'purchase_price', 'repairs', 'assignment_fee'],
    flip: ['arv', 'purchase_price', 'repairs'],
    rental: ['purchase_price', 'arv', 'repairs', 'monthly_rent', 'monthly_expenses'],
    creative: ['purchase_price', 'arv', 'repairs', 'entry_fee', 'loan_balance', 'interest_rate', 'monthly_payment'],
    commercial: ['purchase_price', 'units', 'annual_noi', 'monthly_gross_income', 'arv', 'repairs'],
  };
  var STRATEGY_REQUIRED = {
    wholesale: ['arv', 'purchase_price', 'repairs'],
    flip: ['arv', 'purchase_price', 'repairs'],
    rental: ['purchase_price', 'monthly_rent', 'monthly_expenses'],
    creative: ['purchase_price', 'entry_fee', 'monthly_payment'],
    commercial: ['purchase_price', 'annual_noi'],
  };
  var CORE_INPUTS = [
    { key: 'arv', label: 'ARV', aliases: FIELD_BY_KEY.arv.aliases },
    { key: 'purchase', label: 'Purchase Price', aliases: FIELD_BY_KEY.purchase_price.aliases },
    { key: 'repairs', label: 'Repairs', aliases: FIELD_BY_KEY.repairs.aliases },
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

  function nestedNumbers(row) {
    if (!row || typeof row !== 'object') return {};
    if (row.deal_numbers && typeof row.deal_numbers === 'object' && !Array.isArray(row.deal_numbers)) return row.deal_numbers;
    if (row.dealNumbers && typeof row.dealNumbers === 'object' && !Array.isArray(row.dealNumbers)) return row.dealNumbers;
    return {};
  }

  function dealSource(deal, extra) {
    var row = deal && typeof deal === 'object' ? deal : {};
    var extraRow = extra && typeof extra === 'object' ? extra : {};
    return Object.assign({}, nestedNumbers(row), row, nestedNumbers(extraRow), extraRow);
  }

  function normalizeDealType(value) {
    return String(value || '').trim().toLowerCase().replace(/[\s\-\/]+/g, '_');
  }

  function strategyForDealType(dealType) {
    var type = normalizeDealType(dealType);
    if (!type || type === 'wholesale') return 'wholesale';
    if (type === 'fix_flip' || type === 'flip' || type === 'fix_and_flip') return 'flip';
    if (
      type === 'lt_rental' || type === 'str_mtr' || type === 'rental' || type === 'brrrr' ||
      type === 'buy_hold' || type === 'buy_and_hold' || type === 'hold'
    ) return 'rental';
    if (
      type === 'subject_to' || type === 'sub_to' || type === 'subto' || type === 'seller_finance' ||
      type === 'creative' || type === 'creative_finance' || type === 'lease_option' || type === 'assumption'
    ) return 'creative';
    if (
      type === 'units_2_4' || type === 'commercial_5plus' || type === 'multifamily' || type === 'multi' ||
      type === 'commercial' || type === 'land' || type === 'other'
    ) return 'commercial';
    return 'wholesale';
  }

  function fieldsForDealType(dealType) {
    var keys = STRATEGY_FIELDS[strategyForDealType(dealType)] || STRATEGY_FIELDS.wholesale;
    return keys.map(function (key) { return FIELD_BY_KEY[key]; }).filter(Boolean);
  }

  function missingDealInputs(deal, extra) {
    var source = dealSource(deal, extra);
    var strategy = strategyForDealType(source.deal_type || source.dealType);
    var required = STRATEGY_REQUIRED[strategy] || STRATEGY_REQUIRED.wholesale;
    return required.filter(function (key) {
      if (key === 'annual_noi' && firstValue(source, FIELD_BY_KEY.monthly_gross_income.aliases)) return false;
      return !firstValue(source, FIELD_BY_KEY[key].aliases);
    }).map(function (key) { return FIELD_BY_KEY[key].label; });
  }

  function dealNumbers(deal, extra) {
    var source = dealSource(deal, extra);
    var nums = {
      arv: firstValue(source, FIELD_BY_KEY.arv.aliases),
      purchase: firstValue(source, FIELD_BY_KEY.purchase_price.aliases),
      repairs: firstValue(source, FIELD_BY_KEY.repairs.aliases),
    };
    NUMBER_FIELDS.forEach(function (field) {
      nums[field.key] = firstValue(source, field.aliases);
    });
    nums.purchase_price = nums.purchase_price || nums.purchase;
    return nums;
  }

  function parseAmount(value) {
    if (value == null || value === '') return null;
    var n = Number(String(value).replace(/[$,%\s]/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  function parsePercent(text, fallback) {
    var match = String(text || '').match(/(\d+(?:\.\d+)?)\s*%/);
    if (!match) return fallback;
    var n = Number(match[1]);
    return Number.isFinite(n) ? n / 100 : fallback;
  }

  function parseMoneyHint(text, fallback) {
    var match = String(text || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
    if (!match) return fallback;
    var n = Number(match[1]);
    return Number.isFinite(n) ? n : fallback;
  }

  function clampScore(value) {
    var n = Math.round(Number(value) || 0);
    if (n < 0) return 0;
    if (n > 100) return 100;
    return n;
  }

  function scoreColor(score) {
    if (score >= 70) return 'var(--green)';
    if (score >= 45) return 'var(--yellow)';
    return 'var(--red)';
  }

  function scoreFillClass(score) {
    if (score >= 70) return 'green';
    if (score >= 45) return 'yellow';
    return 'red';
  }

  function gradeFromScore(score) {
    if (score >= 75) return 'A';
    if (score >= 55) return 'B+';
    if (score >= 40) return 'B';
    if (score >= 25) return 'C+';
    return 'C';
  }

  function verdictFromScore(score) {
    if (score >= 80) return 'Strong Buy';
    if (score >= 65) return 'Solid';
    if (score >= 45) return 'Watch';
    return 'Pass';
  }

  function numericDealNumbers(deal, extra) {
    var raw = dealNumbers(deal, extra);
    var nums = {};
    NUMBER_FIELDS.forEach(function (field) {
      nums[field.key] = parseAmount(raw[field.key]);
    });
    nums.purchase = nums.purchase_price;
    return nums;
  }

  function factor(label, score, detail) {
    return { label: label, score: clampScore(score), detail: detail || '' };
  }

  function scoreWholesaleLike(nums, box, wholesale) {
    var arv = nums.arv;
    var purchase = nums.purchase_price;
    var repairs = nums.repairs || 0;
    var pct = parsePercent(box && box.max_offer_rule, 0.70);
    var mao = pct * arv - repairs;
    var equity = arv - purchase - repairs;
    var equityPct = arv > 0 ? equity / arv : 0;
    var maoFit = 20;
    if (mao > 0) {
      maoFit = purchase <= mao ? 100 : clampScore(100 - ((purchase - mao) / Math.max(arv, 1)) * 220);
    } else if (purchase < arv) {
      maoFit = 45;
    }
    var equityScore = clampScore((equityPct / 0.30) * 100);
    var factors = [
      factor('MAO fit', maoFit, purchase <= mao ? 'At or under the Buy Box max offer' : 'Above the Buy Box max offer'),
      factor('Equity margin', equityScore, Math.round(equityPct * 100) + '% of ARV after repairs'),
    ];
    var score;
    if (wholesale) {
      var minFee = parseMoneyHint(box && box.min_assignment_fee, 10000);
      var fee = nums.assignment_fee;
      var feeScore = fee == null ? 70 : (fee >= minFee ? 100 : clampScore((fee / Math.max(minFee, 1)) * 100));
      factors.push(factor('Assignment fee', feeScore, fee == null ? 'Optional fee not entered' : 'Vs Buy Box minimum fee'));
      score = clampScore(maoFit * 0.50 + equityScore * 0.35 + feeScore * 0.15);
    } else {
      score = clampScore(maoFit * 0.55 + equityScore * 0.45);
    }
    return { score: score, factors: factors };
  }

  function scoreRentalLike(nums, box) {
    var rent = nums.monthly_rent;
    var expenses = nums.monthly_expenses;
    var purchase = nums.purchase_price;
    var cash = rent - expenses;
    var expenseRatio = rent > 0 ? expenses / rent : 1;
    var noi = cash * 12;
    var cap = purchase > 0 ? noi / purchase : 0;
    var cashScore = cash <= 0 ? clampScore(25 + cash / 20) : clampScore(55 + Math.min(45, cash / 12));
    var expenseScore = expenseRatio <= 0.40 ? 100 : expenseRatio >= 0.85 ? 15 : clampScore(100 - ((expenseRatio - 0.40) / 0.45) * 85);
    var capScore = cap >= 0.08 ? 100 : cap <= 0.03 ? 20 : clampScore(20 + ((cap - 0.03) / 0.05) * 80);
    var coverage = expenses > 0 ? rent / expenses : (rent > 0 ? 3 : 0);
    var minDscr = parseAmount(box && box.min_dscr);
    var dscrScore = minDscr ? (coverage >= minDscr ? 100 : clampScore((coverage / minDscr) * 100)) : clampScore(coverage / 1.25 * 80);
    return {
      score: clampScore(cashScore * 0.35 + expenseScore * 0.20 + capScore * 0.30 + dscrScore * 0.15),
      factors: [
        factor('Cash flow', cashScore, cash >= 0 ? 'Positive monthly cash flow' : 'Negative monthly cash flow'),
        factor('Expense ratio', expenseScore, Math.round(expenseRatio * 100) + '% of rent'),
        factor('Cap rate', capScore, (cap * 100).toFixed(1) + '%'),
        factor('Coverage', dscrScore, minDscr ? 'Vs min DSCR ' + minDscr : 'Rent vs expenses'),
      ],
    };
  }

  function scoreCreativeLike(nums) {
    var purchase = nums.purchase_price;
    var entry = nums.entry_fee;
    var payment = nums.monthly_payment;
    var rate = nums.interest_rate;
    var arv = nums.arv;
    var entryPct = purchase > 0 ? entry / purchase : 1;
    var entryScore = entryPct <= 0.05 ? 100 : entryPct >= 0.25 ? 20 : clampScore(100 - ((entryPct - 0.05) / 0.20) * 80);
    var rateScore = rate == null ? 70 : (rate <= 4 ? 100 : rate >= 10 ? 25 : clampScore(100 - ((rate - 4) / 6) * 75));
    var paymentPct = purchase > 0 ? (payment * 12) / purchase : 1;
    var paymentScore = paymentPct <= 0.08 ? 100 : paymentPct >= 0.18 ? 20 : clampScore(100 - ((paymentPct - 0.08) / 0.10) * 80);
    var equityPct = arv && arv > 0 ? (arv - purchase) / arv : 0;
    var equityScore = arv ? clampScore((equityPct / 0.25) * 100) : 60;
    return {
      score: clampScore(entryScore * 0.30 + paymentScore * 0.30 + rateScore * 0.20 + equityScore * 0.20),
      factors: [
        factor('Entry fee', entryScore, Math.round(entryPct * 100) + '% of purchase'),
        factor('Payment load', paymentScore, (paymentPct * 100).toFixed(1) + '% of price per year'),
        factor('Interest rate', rateScore, rate == null ? 'Rate not entered' : rate + '%'),
        factor('Equity', equityScore, arv ? Math.round(equityPct * 100) + '% below ARV' : 'ARV not entered'),
      ],
    };
  }

  function scoreCommercialLike(nums) {
    var purchase = nums.purchase_price;
    var noi = nums.annual_noi != null ? nums.annual_noi : (nums.monthly_gross_income != null ? nums.monthly_gross_income * 12 : null);
    var cap = purchase > 0 && noi != null ? noi / purchase : 0;
    var capScore = cap >= 0.08 ? 100 : cap <= 0.03 ? 20 : clampScore(20 + ((cap - 0.03) / 0.05) * 80);
    var noiScore = noi == null ? 20 : clampScore(Math.min(100, 40 + noi / 2000));
    var unitsScore = nums.units == null ? 60 : clampScore(50 + Math.min(50, nums.units * 4));
    var equityScore = nums.arv && nums.arv > 0 ? clampScore(((nums.arv - purchase) / nums.arv) / 0.25 * 100) : 60;
    return {
      score: clampScore(capScore * 0.45 + noiScore * 0.30 + unitsScore * 0.10 + equityScore * 0.15),
      factors: [
        factor('Cap rate', capScore, (cap * 100).toFixed(1) + '%'),
        factor('NOI', noiScore, noi == null ? 'NOI missing' : 'Annual NOI supports the price'),
        factor('Units', unitsScore, nums.units == null ? 'Units not entered' : nums.units + ' units'),
        factor('Equity', equityScore, nums.arv ? 'Price vs ARV' : 'ARV not entered'),
      ],
    };
  }

  function scoreDeal(deal, buyBox) {
    var box = buyBox && typeof buyBox === 'object' ? buyBox : {};
    var missing = missingDealInputs(deal);
    var strategy = strategyForDealType((deal && (deal.deal_type || deal.dealType)) || 'wholesale');
    if (missing.length) {
      return {
        ready: false,
        missing: missing,
        strategy: strategy,
        score: null,
        verdict: null,
        grade: null,
        factors: [],
        belowFloor: false,
        floor: box.deal_score_floor == null || box.deal_score_floor === '' ? null : Number(box.deal_score_floor),
      };
    }
    var nums = numericDealNumbers(deal);
    var result;
    if (strategy === 'flip') result = scoreWholesaleLike(nums, box, false);
    else if (strategy === 'rental') result = scoreRentalLike(nums, box);
    else if (strategy === 'creative') result = scoreCreativeLike(nums);
    else if (strategy === 'commercial') result = scoreCommercialLike(nums);
    else result = scoreWholesaleLike(nums, box, true);
    var floor = box.deal_score_floor == null || box.deal_score_floor === '' ? null : Number(box.deal_score_floor);
    var belowFloor = floor != null && Number.isFinite(floor) && result.score < floor;
    var verdict = belowFloor ? 'Pass' : verdictFromScore(result.score);
    return {
      ready: true,
      missing: [],
      strategy: strategy,
      score: result.score,
      verdict: verdict,
      grade: gradeFromScore(result.score),
      color: scoreColor(result.score),
      fillClass: scoreFillClass(result.score),
      factors: result.factors,
      belowFloor: belowFloor,
      floor: floor,
    };
  }

  function dialSVG(score, color) {
    var r = 38;
    var cx = 45;
    var cy = 45;
    var circ = 2 * Math.PI * r;
    var dash = (score / 100) * circ * 0.75;
    var gap = circ - dash;
    return '<svg viewBox="0 0 90 90" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">'
      + '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="7" stroke-dasharray="' + (circ * 0.75) + ' ' + (circ * 0.25) + '" stroke-linecap="round" transform="rotate(-225 ' + cx + ' ' + cy + ')"/>'
      + '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + esc(color) + '" stroke-width="7" stroke-dasharray="' + dash + ' ' + (gap + circ * 0.25) + '" stroke-linecap="round" transform="rotate(-225 ' + cx + ' ' + cy + ')"/>'
      + '</svg>';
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
    NUMBER_FIELDS.forEach(function (field) {
      if (nums[field.key]) bits.push(field.label + ': ' + nums[field.key]);
    });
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
      var missing = Array.isArray(s.missing) ? s.missing : missingDealInputs({ deal_type: s.dealType || 'wholesale' });
      if (!missing.length) {
        html += '<div class="bot-note-title">Numbers are in for this deal</div>';
        html += '<div class="bot-note-body">Your bot can score this deal against your Buy Box. Use Ask your bot for the next move.</div>';
      } else {
        html += '<div class="bot-note-title">Need a few numbers to score this deal</div>';
        html += '<div class="bot-note-body">Add ' + esc(missing.join(', ')) + ' so your bot can score this deal against your Buy Box.</div>';
      }
    }
    html += '</div>';
    return html;
  }

  function renderDealScoreCard(result) {
    var scored = result || {};
    var html = '<div class="deal-score-card' + (scored.ready ? '' : ' locked') + '" id="deal-score-card">';
    if (!scored.ready) {
      var missing = scored.missing && scored.missing.length ? scored.missing : ['ARV', 'Purchase Price', 'Repairs'];
      html += '<div class="deal-score-kicker">Deal Score</div>';
      html += '<div class="deal-score-locked-title">Score unlocks with the strategy numbers</div>';
      html += '<div class="deal-score-locked-body">Add ' + esc(missing.join(', ')) + ' to score this deal against your Buy Box.</div>';
      html += '</div>';
      return html;
    }
    html += '<div class="score-dial">' + dialSVG(scored.score, scored.color) + '<div class="score-center"><div class="score-number" style="color:' + esc(scored.color) + '">' + esc(String(scored.score)) + '</div><div class="score-label">Score</div></div></div>';
    html += '<div class="deal-score-details">';
    html += '<div class="score-title">FORGE Deal Score</div>';
    html += '<div class="score-class" style="color:' + esc(scored.color) + '">' + esc(scored.verdict) + '</div>';
    html += '<div class="score-verdict">Grade ' + esc(scored.grade) + (scored.belowFloor ? ' · Below your Buy Box floor of ' + esc(String(scored.floor)) : ' · Scored against your saved Buy Box') + '</div>';
    html += '<div class="deal-score-factors">';
    (scored.factors || []).forEach(function (item) {
      html += '<div class="deal-score-factor">';
      html += '<div class="deal-score-factor-head"><span>' + esc(item.label) + '</span><strong style="color:' + esc(scoreColor(item.score)) + '">' + esc(String(item.score)) + '</strong></div>';
      html += '<div class="strategy-score-bar"><div class="strategy-score-fill ' + esc(scoreFillClass(item.score)) + '" style="width:' + clampScore(item.score) + '%"></div></div>';
      if (item.detail) html += '<div class="deal-score-factor-detail">' + esc(item.detail) + '</div>';
      html += '</div>';
    });
    html += '</div></div></div>';
    return html;
  }

  function renderDealScorePill(result) {
    if (!result || !result.ready) return '';
    return '<span class="deal-score-pill ' + esc(result.fillClass) + '" title="Deal Score ' + esc(String(result.score)) + '">' + esc(String(result.score)) + ' · ' + esc(result.verdict) + '</span>';
  }

  function renderDealActions() {
    var html = '';
    html += '<button type="button" class="btn-secondary" data-deal-bot="followup">Draft follow-up</button>';
    html += '<button type="button" class="btn-secondary" data-deal-bot="loi">Open LOI</button>';
    html += '<button type="button" class="btn-secondary" data-deal-bot="ask">Ask your bot</button>';
    return html;
  }

  function renderDealNumbers(dealType, values) {
    var fields = fieldsForDealType(dealType);
    var nums = dealNumbers({ deal_type: dealType, deal_numbers: values || {} }, values || {});
    var html = '<div class="deal-numbers-grid">';
    fields.forEach(function (field) {
      var id = 'deal-number-' + field.key;
      var optional = field.optional ? ' <span class="deal-numbers-optional">(optional)</span>' : '';
      html += '<div class="form-group deal-number-field" data-number-key="' + esc(field.key) + '">';
      html += '<label class="form-label" for="' + esc(id) + '">' + esc(field.label) + optional + '</label>';
      html += '<input class="form-input" id="' + esc(id) + '" data-deal-number="' + esc(field.key) + '" inputmode="decimal" value="' + esc(nums[field.key] || '') + '" placeholder="0">';
      html += '</div>';
    });
    html += '</div>';
    return html;
  }

  function collectDealNumbers(rootEl) {
    var root = rootEl || (typeof document !== 'undefined' ? document : null);
    var values = {};
    if (!root || !root.querySelectorAll) return values;
    var inputs = root.querySelectorAll('[data-deal-number]');
    var visible = {};
    for (var i = 0; i < inputs.length; i += 1) {
      var key = inputs[i].getAttribute('data-deal-number');
      if (!key) continue;
      visible[key] = String(inputs[i].value || '').trim();
    }
    var stored = mounted && mounted.dealNumberDraft ? mounted.dealNumberDraft : {};
    var merged = Object.assign({}, stored, visible);
    Object.keys(merged).forEach(function (key) {
      if (merged[key] != null && String(merged[key]).trim() !== '') values[key] = merged[key];
    });
    return values;
  }

  function currentDealType() {
    if (typeof document === 'undefined') return 'wholesale';
    var el = document.getElementById('deal-type');
    return el && el.value ? el.value : 'wholesale';
  }

  function liveDealSnapshot(deal) {
    var snapshot = Object.assign({}, deal || {});
    snapshot.deal_type = currentDealType() || snapshot.deal_type || 'wholesale';
    snapshot.deal_numbers = collectDealNumbers();
    return snapshot;
  }

  function paintDealNumbers(dealType, values) {
    if (typeof document === 'undefined') return;
    var root = document.getElementById('deal-numbers-fields');
    if (!root) return;
    if (mounted) mounted.dealNumberDraft = Object.assign({}, mounted.dealNumberDraft || {}, values || {});
    root.innerHTML = renderDealNumbers(dealType, (mounted && mounted.dealNumberDraft) || values || {});
  }

  function paintDealScore() {
    if (!mounted || typeof document === 'undefined') return;
    var root = document.getElementById('deal-score-root');
    if (!root) return;
    if (!mounted.activeDeal) {
      root.innerHTML = '';
      root.style.display = 'none';
      return;
    }
    root.style.display = 'block';
    root.innerHTML = renderDealScoreCard(scoreDeal(liveDealSnapshot(mounted.activeDeal), mounted.buyBox));
  }

  function refreshDealNoteCallout() {
    if (!mounted || typeof document === 'undefined') return;
    paintDealScore();
    var noteRoot = document.getElementById('deal-bot-note');
    if (!noteRoot || noteRoot.style.display === 'none') return;
    if (mounted.dealNote && (mounted.dealNote.body || mounted.dealNote.title)) return;
    var snapshot = liveDealSnapshot(mounted.activeDeal);
    var missing = missingDealInputs(snapshot);
    noteRoot.innerHTML = renderDealNote({ missing: missing, dealType: snapshot.deal_type });
  }

  function getBuyBox() {
    return (mounted && mounted.buyBox) || {};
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
    if (typeof window !== 'undefined' && typeof window.renderKanban === 'function') window.renderKanban();
    paintDealScore();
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
    var prompts = dealPrompts(liveDealSnapshot(deal));
    var action = btn.getAttribute('data-deal-bot');
    if (action === 'followup') copyText(prompts.followUp, 'Follow-up prompt copied for your bot');
    if (action === 'loi') copyText(prompts.loi, 'LOI prompt copied for your bot');
    if (action === 'ask') copyText(prompts.ask, 'Deal prompt copied for your bot');
  }

  function onDealTypeChange() {
    if (!mounted) return;
    mounted.dealNumberDraft = collectDealNumbers();
    paintDealNumbers(currentDealType(), mounted.dealNumberDraft);
    refreshDealNoteCallout();
  }

  function onDealNumberInput() {
    if (!mounted) return;
    mounted.dealNumberDraft = collectDealNumbers();
    refreshDealNoteCallout();
  }

  function bindDealModal() {
    if (typeof document === 'undefined') return;
    var typeEl = document.getElementById('deal-type');
    if (typeEl && !typeEl.getAttribute('data-deal-numbers-bound')) {
      typeEl.setAttribute('data-deal-numbers-bound', '1');
      typeEl.addEventListener('change', onDealTypeChange);
    }
    var numbersRoot = document.getElementById('deal-numbers');
    if (numbersRoot && !numbersRoot.getAttribute('data-bound')) {
      numbersRoot.setAttribute('data-bound', '1');
      numbersRoot.addEventListener('input', onDealNumberInput);
    }
  }

  async function showDeal(deal) {
    if (!mounted) return;
    mounted.activeDeal = deal || null;
    mounted.dealNote = null;
    mounted.dealNumberDraft = deal ? Object.assign({}, nestedNumbers(deal), deal.deal_numbers || {}) : {};
    bindDealModal();
    var actions = document.getElementById('deal-bot-actions');
    var noteRoot = document.getElementById('deal-bot-note');
    var numbersRoot = document.getElementById('deal-numbers');
    if (actions) {
      actions.style.display = deal ? 'flex' : 'none';
      actions.innerHTML = deal ? renderDealActions() : '';
    }
    if (numbersRoot) {
      numbersRoot.style.display = 'block';
      paintDealNumbers(currentDealType() || (deal && deal.deal_type) || 'wholesale', mounted.dealNumberDraft);
    }
    paintDealScore();
    if (!noteRoot) return;
    if (!deal) {
      noteRoot.innerHTML = '';
      noteRoot.style.display = 'none';
      paintDealScore();
      return;
    }
    noteRoot.style.display = 'block';
    var snapshot = liveDealSnapshot(deal);
    paintDealScore();
    noteRoot.innerHTML = renderDealNote({ missing: missingDealInputs(snapshot), dealType: snapshot.deal_type });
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
    mounted.dealNote = note;
    snapshot = liveDealSnapshot(deal);
    paintDealScore();
    noteRoot.innerHTML = renderDealNote({ note: note, missing: missingDealInputs(snapshot), dealType: snapshot.deal_type });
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
      dealNote: null,
      dealNumberDraft: {},
    };
    bindDealModal();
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
    scoreDeal: scoreDeal,
    strategyForDealType: strategyForDealType,
    fieldsForDealType: fieldsForDealType,
    getBuyBox: getBuyBox,
    latestDealNote: latestDealNote,
    dealPrompts: dealPrompts,
    renderStrip: renderStrip,
    renderGuidedSetup: renderGuidedSetup,
    renderDealNote: renderDealNote,
    renderDealScoreCard: renderDealScoreCard,
    renderDealScorePill: renderDealScorePill,
    renderDealActions: renderDealActions,
    renderDealNumbers: renderDealNumbers,
    collectDealNumbers: collectDealNumbers,
    stepPayload: stepPayload,
    mount: mount,
    showSetup: showSetup,
    showDeal: showDeal,
    refreshStrip: refreshStrip,
  };
});
