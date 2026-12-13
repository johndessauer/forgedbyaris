// One pass of the property watcher. The scheduled function only starts the
// background worker; this module does the work and is what the tests call.
//
// Purchases are cached by criteria so two students watching the same market
// and strategy share one PropertyRadar page. Alerts spend the reserve only.
// The pass does not run unless PROPERTY_WATCH_RUN=1, and it does not send
// email unless PROPERTY_WATCH_EMAILS=1. Matches are still saved either way.

const crypto = require('crypto');
const shared = require('../../../assets/js/property-watch-shared');
const spend = require('./property-search-spend');
const criteria = require('./lead-criteria');
const mail = require('./property-watch-mail');

function monthKey(now) {
  return now.toISOString().slice(0, 7);
}

function cacheKey(criteriaList, start) {
  const body = JSON.stringify(criteriaList || []) + ':' + String(start || 0);
  return crypto.createHash('sha256').update(body).digest('hex');
}

function compile(input, now) {
  return criteria.compileSearch(input, now);
}

async function loadPage(deps, compiled, start, limit, ttl, now) {
  const key = cacheKey(compiled.criteria, start);
  const cached = await deps.cacheGet(key);
  if (cached && shared.cacheFresh(cached.fetchedAt, now, ttl) && Array.isArray(cached.results)) {
    return { results: cached.results, purchased: 0 };
  }
  const page = await deps.fetchProperties(compiled.criteria, limit, start);
  const results = (page && page.results) || [];
  await deps.cacheSet(key, { fetchedAt: now.toISOString(), results: results });
  return { results: results, purchased: results.length };
}

async function searchWatch(deps, watch, budget, reserve, summary, now) {
  const env = deps.env || {};
  const ttl = shared.cacheTtlHours(watch.frequency);
  const seen = await deps.seenIds(watch.id);
  const seenSet = {};
  (seen || []).forEach(function (id) { seenSet[String(id)] = true; });
  const groups = [];
  const queries = shared.queriesForWatch(watch, deps.compileSearch || compile, now);
  const pages = shared.maxPages(env);

  for (let q = 0; q < queries.length; q++) {
    const query = queries[q];
    if (!query.compiled || query.compiled.error) continue;
    const collected = [];
    let start = 0;
    for (let p = 0; p < pages; p++) {
      const room = reserve - budget.used;
      if (room <= 0) break;
      const limit = Math.min(shared.pageSize(env), room);
      const page = await loadPage(deps, query.compiled, start, limit, ttl, now);
      let results = page.results;
      if (page.purchased) {
        const taken = shared.takeRecords(budget, page.purchased, reserve);
        if (taken.shouldAlert) summary.alert80 = true;
        budget = { used: taken.used, alerted80: !!budget.alerted80 };
        summary.purchased += taken.take;
        results = page.results.slice(0, taken.take);
      }
      collected.push.apply(collected, results);
      const anyNew = results.some(function (row) {
        const id = String((row && (row.radarId || row.id)) || '');
        return id && !seenSet[id];
      });
      if (anyNew || results.length < limit) break;
      start += limit;
    }
    groups.push({ strategyId: query.strategyId, results: collected });
  }

  return { groups: groups, seen: seen, budget: budget };
}

async function deliver(deps, watch, groups, seen, now, summary) {
  const env = deps.env || {};
  const emailState = await deps.emailState(watch);
  const plan = shared.planWatch(watch, groups, seen, now, emailState);
  if (plan.matches.length) {
    await deps.saveMatches(watch, plan.matches, plan.note);
    summary.matches += plan.matches.length;
  }
  if (!shared.flagOn(env.PROPERTY_WATCH_EMAILS) || !plan.email.send || !plan.emailMatches.length) {
    if (plan.email.send && !shared.flagOn(env.PROPERTY_WATCH_EMAILS)) summary.held += 1;
    return;
  }
  const digest = {
    watch: watch,
    matches: plan.emailMatches,
    note: plan.note,
    to: emailState && emailState.email,
    market: watch.market,
    frequency: watch.frequency,
    tone: watch.tone,
  };
  const sent = await deps.sendEmail(digest);
  await deps.saveDigest(digest, sent && sent.ok ? 'sent' : 'failed');
  if (sent && sent.ok) {
    summary.emails += 1;
    await deps.markEmailed(watch.id, plan.emailMatches.map(function (card) { return card.radarId; }), now);
  }
}

async function runCycle(deps) {
  const env = (deps && deps.env) || {};
  const now = (deps && deps.now) || new Date();
  if (!shared.flagOn(env.PROPERTY_WATCH_RUN)) {
    return { skipped: true, reason: 'off', purchased: 0, matches: 0, emails: 0, held: 0 };
  }
  const watches = await deps.listWatches();
  const monthly = spend.capsFromEnv(env).monthly;
  const reserve = shared.alertCap(monthly, shared.alertReserveFromEnv(env));
  let budget = await deps.readBudget(monthKey(now));
  if (!budget || typeof budget !== 'object') budget = { used: 0, alerted80: false };
  const summary = {
    skipped: false,
    purchased: 0,
    matches: 0,
    emails: 0,
    held: 0,
    alert80: false,
    reserve: reserve,
    watches: 0,
  };
  const active = (watches || []).filter(function (watch) { return watch && watch.status === 'active'; });

  for (let i = 0; i < active.length; i++) {
    const watch = active[i];
    const ttl = shared.cacheTtlHours(watch.frequency);
    const due = shared.searchDue(watch, now, ttl);
    let groups = [];
    let seen = [];
    if (due) {
      summary.watches += 1;
      const searched = await searchWatch(deps, watch, budget, reserve, summary, now);
      groups = searched.groups;
      seen = searched.seen;
      budget = searched.budget;
      await deps.markRun(watch.id, now);
    } else if (shared.flagOn(env.PROPERTY_WATCH_EMAILS)) {
      seen = await deps.seenIds(watch.id);
    } else {
      continue;
    }
    await deliver(deps, watch, groups, seen, now, summary);
  }

  if (summary.alert80 && !budget.alerted80) {
    await deps.sendBudgetAlert();
    budget = { used: budget.used, alerted80: true };
  }
  await deps.writeBudget(monthKey(now), budget);
  summary.used = budget.used;
  return summary;
}

module.exports = {
  monthKey,
  cacheKey,
  runCycle,
  mail,
};
