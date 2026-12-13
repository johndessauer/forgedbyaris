// Supabase reads and writes for property watches. The service-role client
// is passed in. A missing table surfaces as a normal error to the caller.

const shared = require('../../../assets/js/property-watch-shared');

function tags(ids) {
  return (ids || []).map(function (id) {
    return { id: id, label: shared.labelFor(id), color: shared.colorFor(id) };
  });
}

function watchFromRow(row, newCount) {
  return {
    id: row.id,
    market: row.market,
    strategies: tags(row.strategies),
    strategyIds: row.strategies || [],
    frequency: row.frequency,
    tone: row.tone,
    emailOptIn: !!row.email_opt_in,
    status: row.status,
    newCount: newCount || 0,
    lastRunAt: row.last_run_at || null,
    lastEmailAt: row.last_email_at || null,
    filters: row.filters || {},
    memberstackId: row.memberstack_id,
  };
}

function cardFromRow(row) {
  const card = Object.assign({}, row.card || {});
  card.watchId = row.watch_id;
  card.radarId = card.radarId || row.radar_id;
  card.createdAt = row.created_at;
  card.emailedAt = row.emailed_at || null;
  return card;
}

function isMissingTable(error) {
  const msg = String((error && error.message) || '');
  return /property_watch|schema cache|does not exist|relation/i.test(msg);
}

async function listForMember(supabase, memberId) {
  const watchesRes = await supabase
    .from('property_watches')
    .select('*')
    .eq('memberstack_id', memberId)
    .order('created_at', { ascending: false });
  if (watchesRes.error) throw watchesRes.error;
  const matchRes = await supabase
    .from('property_watch_matches')
    .select('*')
    .eq('memberstack_id', memberId)
    .order('created_at', { ascending: false })
    .limit(60);
  if (matchRes.error) throw matchRes.error;
  const matches = (matchRes.data || []).map(cardFromRow);
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const watches = (watchesRes.data || []).map(function (row) {
    const count = matches.filter(function (card) {
      return card.watchId === row.id && new Date(card.createdAt).getTime() >= weekAgo;
    }).length;
    return watchFromRow(row, count);
  });
  let note = null;
  const withNote = (watchesRes.data || []).find(function (row) { return row.last_note; });
  if (withNote) {
    note = {
      watchId: withNote.id,
      text: withNote.last_note,
      tone: withNote.tone,
      kind: 'property_watch_digest',
      payload: withNote.last_note_payload || null,
    };
  }
  return { watches: watches, matches: matches, note: note, rows: watchesRes.data || [] };
}

async function extraSlots(supabase, memberId) {
  const res = await supabase
    .from('property_watch_allowances')
    .select('extra_slots')
    .eq('memberstack_id', memberId)
    .maybeSingle();
  if (res.error) {
    if (isMissingTable(res.error)) return 0;
    throw res.error;
  }
  return res.data ? Number(res.data.extra_slots) || 0 : 0;
}

async function insertWatch(supabase, memberId, input) {
  const res = await supabase
    .from('property_watches')
    .insert({
      memberstack_id: memberId,
      market: input.market,
      strategies: input.strategies,
      filters: input.filters,
      frequency: input.frequency,
      tone: input.tone,
      email_opt_in: input.emailOptIn,
      status: 'active',
    })
    .select('*')
    .single();
  if (res.error) throw res.error;
  return watchFromRow(res.data, 0);
}

async function updateWatch(supabase, memberId, id, patch) {
  const res = await supabase
    .from('property_watches')
    .update(Object.assign({ updated_at: new Date().toISOString() }, patch))
    .eq('id', id)
    .eq('memberstack_id', memberId)
    .select('*')
    .maybeSingle();
  if (res.error) throw res.error;
  return res.data ? watchFromRow(res.data, 0) : null;
}

async function deleteWatch(supabase, memberId, id) {
  const res = await supabase
    .from('property_watches')
    .delete()
    .eq('id', id)
    .eq('memberstack_id', memberId);
  if (res.error) throw res.error;
}

function dayStart(now) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

// Deps for runCycle. Cache is an async get/set pair (Netlify Blobs in production).
function cycleDeps(options) {
  const supabase = options.supabase;
  const env = options.env || {};
  const fetchImpl = options.fetch;
  const now = options.now || new Date();
  const radar = options.fetchProperties;
  const cacheGet = options.cacheGet;
  const cacheSet = options.cacheSet;

  return {
    env: env,
    now: now,
    cacheGet: cacheGet,
    cacheSet: cacheSet,
    fetchProperties: radar,
    listWatches: async function () {
      const res = await supabase.from('property_watches').select('*').eq('status', 'active');
      if (res.error) throw res.error;
      return (res.data || []).map(function (row) {
        const watch = watchFromRow(row, 0);
        watch.emailOptIn = !!row.email_opt_in;
        watch.lastRunAt = row.last_run_at;
        watch.lastEmailAt = row.last_email_at;
        watch.strategies = row.strategies || [];
        return watch;
      });
    },
    seenIds: async function (watchId) {
      const res = await supabase.from('property_watch_matches').select('radar_id').eq('watch_id', watchId);
      if (res.error) throw res.error;
      return (res.data || []).map(function (row) { return row.radar_id; });
    },
    emailState: async function (watch) {
      const unsentRes = await supabase
        .from('property_watch_matches')
        .select('card')
        .eq('watch_id', watch.id)
        .is('emailed_at', null)
        .order('created_at', { ascending: true })
        .limit(40);
      if (unsentRes.error) throw unsentRes.error;
      const start = dayStart(now);
      const memberRes = await supabase
        .from('property_watch_digests')
        .select('id', { count: 'exact', head: true })
        .eq('memberstack_id', watch.memberstackId || watch.memberstack_id)
        .eq('status', 'sent')
        .gte('created_at', start);
      const watchRes = await supabase
        .from('property_watch_digests')
        .select('id', { count: 'exact', head: true })
        .eq('watch_id', watch.id)
        .eq('status', 'sent')
        .gte('created_at', start);
      let facts = {};
      try {
        const factRes = await supabase
          .from('aris_member_facts')
          .select('facts')
          .eq('memberstack_id', watch.memberstackId || watch.memberstack_id)
          .maybeSingle();
        if (!factRes.error && factRes.data && factRes.data.facts) facts = factRes.data.facts;
      } catch (err) { facts = {}; }
      let savedInMarket = 0;
      try {
        const city = String(watch.market || '').split(',')[0].trim();
        if (city) {
          const saved = await supabase
            .from('property_search_saves')
            .select('id', { count: 'exact', head: true })
            .eq('memberstack_id', watch.memberstackId || watch.memberstack_id)
            .ilike('address', '%' + city + '%');
          if (!saved.error) savedInMarket = saved.count || 0;
        }
      } catch (err) { savedInMarket = 0; }
      let email = '';
      if (options.memberEmail) {
        try { email = await options.memberEmail(watch.memberstackId || watch.memberstack_id) || ''; }
        catch (err) { email = ''; }
      }
      return {
        unsent: (unsentRes.data || []).map(function (row) { return row.card; }).filter(Boolean),
        memberEmailsToday: memberRes.count || 0,
        watchEmailsToday: watchRes.count || 0,
        lastEmailAt: watch.lastEmailAt || watch.last_email_at || null,
        facts: facts,
        activity: { savedInMarket: savedInMarket },
        email: email,
      };
    },
    saveMatches: async function (watch, matches, note) {
      if (!matches.length) return;
      const rows = matches.map(function (card) {
        return {
          watch_id: watch.id,
          memberstack_id: watch.memberstackId || watch.memberstack_id,
          radar_id: card.radarId,
          card: card,
          note: note && note.text,
        };
      });
      const res = await supabase.from('property_watch_matches').upsert(rows, { onConflict: 'watch_id,radar_id' });
      if (res.error) throw res.error;
      if (note && note.text) {
        await supabase.from('property_watches').update({
          last_note: note.text,
          last_note_payload: note,
          updated_at: new Date().toISOString(),
        }).eq('id', watch.id);
      }
    },
    saveDigest: async function (digest, status) {
      const watch = digest.watch;
      const res = await supabase.from('property_watch_digests').insert({
        watch_id: watch.id,
        memberstack_id: watch.memberstackId || watch.memberstack_id,
        subject: options.subject ? options.subject(digest) : (digest.matches.length + ' new matches'),
        note: digest.note && digest.note.text,
        note_payload: digest.note || null,
        radar_ids: (digest.matches || []).map(function (card) { return card.radarId; }),
        status: status,
      });
      if (res.error) throw res.error;
    },
    markEmailed: async function (watchId, radarIds, when) {
      const stamp = (when || now).toISOString();
      const res = await supabase
        .from('property_watch_matches')
        .update({ emailed_at: stamp })
        .eq('watch_id', watchId)
        .in('radar_id', radarIds);
      if (res.error) throw res.error;
      await supabase.from('property_watches').update({
        last_email_at: stamp,
        updated_at: stamp,
      }).eq('id', watchId);
    },
    markRun: async function (watchId, when) {
      const stamp = (when || now).toISOString();
      await supabase.from('property_watches').update({
        last_run_at: stamp,
        updated_at: stamp,
      }).eq('id', watchId);
    },
    readBudget: async function (month) {
      const res = await supabase.from('property_watch_budget').select('*').eq('month', month).maybeSingle();
      if (res.error) throw res.error;
      if (!res.data) return { used: 0, alerted80: false };
      return { used: Number(res.data.records) || 0, alerted80: !!res.data.alerted_80 };
    },
    writeBudget: async function (month, budget) {
      const res = await supabase.from('property_watch_budget').upsert({
        month: month,
        records: budget.used || 0,
        alerted_80: !!budget.alerted80,
        updated_at: new Date().toISOString(),
      });
      if (res.error) throw res.error;
    },
    sendBudgetAlert: options.sendBudgetAlert || async function () { return { sent: 0 }; },
    sendEmail: options.sendEmail || async function () { return { ok: false, skipped: 'no sender' }; },
    fetchImpl: fetchImpl,
  };
}

module.exports = {
  watchFromRow,
  cardFromRow,
  isMissingTable,
  listForMember,
  extraSlots,
  insertWatch,
  updateWatch,
  deleteWatch,
  cycleDeps,
};
