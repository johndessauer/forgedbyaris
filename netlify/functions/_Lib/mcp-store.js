// MCP persistence.
//
// createMemoryStore mirrors the SQL helpers for tests: a per-key queue so
// overlapping consumeRate / acquireConcurrency calls cannot both read the
// same counter and both increment it.
//
// createSupabaseStore calls mcp_consume_rate, mcp_acquire_concurrency, and
// mcp_release_concurrency. Those functions lock the row (FOR UPDATE). The
// rate RPC uses the database clock. Do not pass a caller-supplied window.

const { PAID_CONCURRENCY_CAP } = require('./mcp-config');

const PUBLIC_COLUMNS = 'id, memberstack_id, prefix, name, scopes, monthly_spend_cap_cents, created_at, last_used_at, revoked_at';

function windowStart(now, kind) {
  const d = new Date(now instanceof Date ? now.getTime() : now);
  if (Number.isNaN(d.getTime())) throw new Error('bad time');
  d.setUTCSeconds(0, 0);
  if (kind === 'hour') d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

function presentToken(row) {
  if (!row) return null;
  return {
    id: row.id,
    memberstackId: row.memberstack_id || row.memberstackId,
    name: row.name,
    prefix: row.prefix,
    scopes: Array.isArray(row.scopes) ? row.scopes.slice() : [],
    monthlySpendCapCents: row.monthly_spend_cap_cents != null ? row.monthly_spend_cap_cents : (row.monthlySpendCapCents != null ? row.monthlySpendCapCents : null),
    createdAt: row.created_at || row.createdAt,
    lastUsedAt: row.last_used_at || row.lastUsedAt || null,
    revokedAt: row.revoked_at || row.revokedAt || null,
    kitVersion: row.kit_version != null ? row.kit_version : (row.kitVersion != null ? row.kitVersion : null),
    kitInstalledAt: row.kit_installed_at != null ? row.kit_installed_at : (row.kitInstalledAt != null ? row.kitInstalledAt : null),
  };
}

function assertHashOnly(input) {
  if (!input || input.token || input.secret || input.plaintext) {
    throw new Error('refusing to store a raw token');
  }
  if (!/^[0-9a-f]{64}$/.test(String(input.tokenHash || ''))) {
    throw new Error('token hash must be SHA-256 hex');
  }
}

function rpcData(data) {
  if (data && typeof data === 'object') return data;
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch (err) { return {}; }
  }
  return {};
}

function createMemoryStore(options) {
  const opts = options || {};
  const tokens = new Map();
  const byHash = new Map();
  const buckets = new Map();
  const inflight = new Map();
  const usage = [];
  const chains = new Map();
  let seq = 0;

  function exclusive(key, fn) {
    const prev = chains.get(key) || Promise.resolve();
    const run = prev.then(() => fn());
    chains.set(key, run.then(() => null, () => null));
    return run;
  }

  function yieldPoint() {
    if (typeof opts.yieldPoint === 'function') return opts.yieldPoint();
    return null;
  }

  return {
    async createToken(input) {
      assertHashOnly(input);
      if (byHash.has(input.tokenHash)) throw new Error('token hash already exists');
      seq += 1;
      const row = {
        id: input.id || ('tok_' + seq),
        memberstackId: input.memberId,
        name: input.name,
        prefix: input.prefix,
        scopes: input.scopes.slice(),
        monthlySpendCapCents: input.monthlySpendCapCents,
        createdAt: input.createdAt || new Date().toISOString(),
        lastUsedAt: null,
        revokedAt: null,
        kitVersion: null,
        kitInstalledAt: null,
      };
      tokens.set(row.id, row);
      byHash.set(input.tokenHash, row.id);
      return presentToken(row);
    },
    async listTokens(memberId) {
      const rows = [];
      tokens.forEach((row) => {
        if (row.memberstackId === memberId) rows.push(presentToken(row));
      });
      rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return rows;
    },
    async revokeToken(memberId, id, at) {
      const row = tokens.get(id);
      if (!row || row.memberstackId !== memberId) return null;
      if (!row.revokedAt) row.revokedAt = at || new Date().toISOString();
      return presentToken(row);
    },
    async findByHash(hash) {
      const id = byHash.get(String(hash || ''));
      if (!id) return null;
      return presentToken(tokens.get(id));
    },
    async touchToken(id, at) {
      const row = tokens.get(id);
      if (!row) return null;
      row.lastUsedAt = at;
      return presentToken(row);
    },
    async recordKitCheckin(id, kitVersion, at) {
      const row = tokens.get(id);
      if (!row || row.revokedAt) return null;
      row.kitVersion = kitVersion;
      row.kitInstalledAt = at;
      row.lastUsedAt = at;
      return presentToken(row);
    },
    async listKitTokens(memberId) {
      return this.listTokens(memberId);
    },
    async countActive(memberId) {
      let n = 0;
      tokens.forEach((row) => {
        if (row.memberstackId === memberId && !row.revokedAt) n += 1;
      });
      return n;
    },
    async consumeRate(input) {
      const tokenId = input.tokenId;
      return exclusive('rate:' + tokenId, async () => {
        const now = input.now || new Date();
        const minuteKey = tokenId + ':minute:' + windowStart(now, 'minute');
        const hourKey = tokenId + ':hour:' + windowStart(now, 'hour');
        const minuteHits = buckets.get(minuteKey) || 0;
        const hourHits = buckets.get(hourKey) || 0;
        await yieldPoint();
        if (minuteHits >= input.minuteCap) {
          return { ok: false, code: 'minute', minuteHits, hourHits, minuteCap: input.minuteCap, hourCap: input.hourCap };
        }
        if (hourHits >= input.hourCap) {
          return { ok: false, code: 'hour', minuteHits, hourHits, minuteCap: input.minuteCap, hourCap: input.hourCap };
        }
        buckets.set(minuteKey, minuteHits + 1);
        buckets.set(hourKey, hourHits + 1);
        return {
          ok: true,
          minuteHits: minuteHits + 1,
          hourHits: hourHits + 1,
          minuteCap: input.minuteCap,
          hourCap: input.hourCap,
        };
      });
    },
    async acquireConcurrency(memberId, cap) {
      const limit = cap == null ? PAID_CONCURRENCY_CAP : cap;
      return exclusive('con:' + memberId, async () => {
        const current = inflight.get(memberId) || 0;
        await yieldPoint();
        if (current >= limit) return { ok: false, code: 'concurrency', inflight: current, cap: limit };
        inflight.set(memberId, current + 1);
        return { ok: true, inflight: current + 1, cap: limit };
      });
    },
    async releaseConcurrency(memberId) {
      return exclusive('con:' + memberId, async () => {
        const current = inflight.get(memberId) || 0;
        const next = Math.max(0, current - 1);
        inflight.set(memberId, next);
        return { ok: true, inflight: next };
      });
    },
    async logUsage(entry) {
      const row = {
        id: 'log_' + (usage.length + 1),
        memberId: entry.memberId,
        tokenId: entry.tokenId || null,
        toolName: entry.toolName,
        status: entry.status,
        durationMs: entry.durationMs == null ? null : entry.durationMs,
        source: 'mcp',
        errorCode: entry.errorCode || null,
        createdAt: entry.createdAt || new Date().toISOString(),
      };
      if (entry.source && entry.source !== 'mcp') row.source = 'mcp';
      usage.push(row);
      return row;
    },
    async listUsage(memberId, limit) {
      const rows = usage.filter((row) => row.memberId === memberId);
      rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return rows.slice(0, limit || 25).map((row) => ({
        tool: row.toolName,
        status: row.status,
        durationMs: row.durationMs,
        errorCode: row.errorCode,
        createdAt: row.createdAt,
        source: row.source,
      }));
    },
    // Test hook. Confirms the secret never landed in a row.
    _debugSnapshot() {
      return {
        tokens: Array.from(tokens.values()).map((row) => Object.assign({}, row)),
        hashes: Array.from(byHash.keys()),
        usage: usage.slice(),
      };
    },
  };
}

function createSupabaseStore(supabase) {
  return {
    async createToken(input) {
      assertHashOnly(input);
      const { data, error } = await supabase
        .from('mcp_tokens')
        .insert({
          memberstack_id: input.memberId,
          token_hash: input.tokenHash,
          prefix: input.prefix,
          name: input.name,
          scopes: input.scopes,
          monthly_spend_cap_cents: input.monthlySpendCapCents,
        })
        .select(PUBLIC_COLUMNS)
        .single();
      if (error) throw error;
      return presentToken(data);
    },
    async listTokens(memberId) {
      const { data, error } = await supabase
        .from('mcp_tokens')
        .select(PUBLIC_COLUMNS)
        .eq('memberstack_id', memberId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []).map(presentToken);
    },
    async revokeToken(memberId, id, at) {
      const { data, error } = await supabase
        .from('mcp_tokens')
        .update({ revoked_at: at || new Date().toISOString() })
        .eq('id', id)
        .eq('memberstack_id', memberId)
        .is('revoked_at', null)
        .select(PUBLIC_COLUMNS);
      if (error) throw error;
      if (data && data.length) return presentToken(data[0]);
      const { data: existing, error: readError } = await supabase
        .from('mcp_tokens')
        .select(PUBLIC_COLUMNS)
        .eq('id', id)
        .eq('memberstack_id', memberId)
        .maybeSingle();
      if (readError) throw readError;
      return presentToken(existing);
    },
    async findByHash(hash) {
      const { data, error } = await supabase
        .from('mcp_tokens')
        .select(PUBLIC_COLUMNS)
        .eq('token_hash', hash)
        .maybeSingle();
      if (error) throw error;
      return presentToken(data);
    },
    async touchToken(id, at) {
      const { error } = await supabase
        .from('mcp_tokens')
        .update({ last_used_at: at })
        .eq('id', id);
      if (error) throw error;
      return true;
    },
    // Kit columns are selected only here. The MCP queries above stay on
    // PUBLIC_COLUMNS so a deploy before the bot-kit migration still serves
    // /api/mcp. Check-in fails closed until that migration has been run.
    async recordKitCheckin(id, kitVersion, at) {
      const { data, error } = await supabase
        .from('mcp_tokens')
        .update({
          kit_version: kitVersion,
          kit_installed_at: at,
          last_used_at: at,
        })
        .eq('id', id)
        .is('revoked_at', null)
        .select('id, name, prefix, kit_version, kit_installed_at, last_used_at, revoked_at');
      if (error) throw error;
      if (!data || !data.length) return null;
      return presentToken(data[0]);
    },
    async listKitTokens(memberId) {
      const { data, error } = await supabase
        .from('mcp_tokens')
        .select(PUBLIC_COLUMNS + ', kit_version, kit_installed_at')
        .eq('memberstack_id', memberId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []).map(presentToken);
    },
    async countActive(memberId) {
      const { count, error } = await supabase
        .from('mcp_tokens')
        .select('id', { count: 'exact', head: true })
        .eq('memberstack_id', memberId)
        .is('revoked_at', null);
      if (error) throw error;
      return count || 0;
    },
    async consumeRate(input) {
      const { data, error } = await supabase.rpc('mcp_consume_rate', {
        p_token: input.tokenId,
        p_minute_cap: input.minuteCap,
        p_hour_cap: input.hourCap,
      });
      if (error) throw error;
      return rpcData(data);
    },
    async acquireConcurrency(memberId, cap) {
      const { data, error } = await supabase.rpc('mcp_acquire_concurrency', {
        p_member: memberId,
        p_cap: cap == null ? PAID_CONCURRENCY_CAP : cap,
      });
      if (error) throw error;
      return rpcData(data);
    },
    async releaseConcurrency(memberId) {
      const { data, error } = await supabase.rpc('mcp_release_concurrency', {
        p_member: memberId,
      });
      if (error) throw error;
      return rpcData(data);
    },
    async logUsage(entry) {
      const { error } = await supabase.from('mcp_usage_log').insert({
        member_id: entry.memberId,
        token_id: entry.tokenId || null,
        tool_name: entry.toolName,
        status: entry.status,
        duration_ms: entry.durationMs == null ? null : entry.durationMs,
        source: 'mcp',
        error_code: entry.errorCode || null,
      });
      if (error) throw error;
      return true;
    },
    async listUsage(memberId, limit) {
      const { data, error } = await supabase
        .from('mcp_usage_log')
        .select('tool_name, status, duration_ms, error_code, source, created_at')
        .eq('member_id', memberId)
        .order('created_at', { ascending: false })
        .limit(limit || 25);
      if (error) throw error;
      return (data || []).map((row) => ({
        tool: row.tool_name,
        status: row.status,
        durationMs: row.duration_ms,
        errorCode: row.error_code,
        createdAt: row.created_at,
        source: row.source,
      }));
    },
  };
}

module.exports = {
  windowStart,
  presentToken,
  createMemoryStore,
  createSupabaseStore,
};
