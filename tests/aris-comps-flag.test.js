// The ARIS comps wording stays OFF until COMPS_ARIS_LIVE=1 (Build Brief §6.3).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

async function systemPromptFor(promptKey, flag) {
  const edge = path.join(__dirname, '..', 'netlify', 'edge-functions');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aris-'));
  const copy = path.join(dir, 'aris-stream.mjs');
  fs.copyFileSync(path.join(edge, 'aris-stream.js'), copy);
  fs.mkdirSync(path.join(dir, 'lib'));
  for (const file of fs.readdirSync(path.join(edge, 'lib'))) {
    if (file.endsWith('.js')) fs.copyFileSync(path.join(edge, 'lib', file), path.join(dir, 'lib', file));
  }
  globalThis.__forgeTestMembership = async () => ({ ok: true, status: 200, memberId: 'mem_test', active: true, empire: true });
  const env = { ANTHROPIC_API_KEY: 'test-key', COMPS_ARIS_LIVE: flag };
  globalThis.Netlify = { env: { get: k => env[k] } };
  let sent = null;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent = JSON.parse(init.body); return new Response('data: {}\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } }); };
  try {
    const mod = await import(pathToFileURL(copy).href + '?t=' + Math.random());
    await mod.default(new Request('https://x/', { method: 'POST', body: JSON.stringify({ promptKey, messages: [{ role: 'user', content: 'hi' }] }) }), {});
  } finally { globalThis.fetch = realFetch; delete globalThis.__forgeTestMembership; }
  return sent && sent.system;
}

test('flag off (default): no comping-engine claims in any ARIS prompt', async () => {
  for (const key of ['coach', 'deal-analyzer', 'sales']) {
    const sys = await systemPromptFor(key, undefined);
    assert.ok(sys && sys.length > 1000, key);
    assert.ok(!sys.includes('COMPING ENGINE'), key);
  }
});

test('flag on: member prompts get the caveated description; the public widget may not run comps', async () => {
  const coach = await systemPromptFor('coach', '1');
  assert.ok(coach.includes('recorded sales within 1 mi / 90 days and FORGE Cast valuations'));
  assert.ok(coach.includes('Comp a Property'));
  assert.ok(coach.includes('type any address') || coach.includes('type the full address') || coach.includes('type any full address'));
  assert.ok(coach.includes('estimate, not an appraisal') && coach.includes('not verified sales') && coach.includes('coverage varies by market'));
  assert.ok(!/rentcast/i.test(coach));
  const da = await systemPromptFor('deal-analyzer', '1');
  assert.ok(da.includes('COMPING ENGINE (Empire + FORGE Zero, live)'));
  const sales = await systemPromptFor('sales', '1');
  assert.ok(sales.includes('must NOT run comps'));
  assert.ok(!sales.includes('Empire + FORGE Zero, live'));
});
