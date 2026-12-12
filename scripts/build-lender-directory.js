#!/usr/bin/env node
// Build the FORGE Lender Directory and publish it to Netlify Blobs.
//
// The dataset is the store "forge-lender-directory". It is not written
// under assets/, which the public site would serve without a login.
//
// First load, from a machine that can reach the federal sources:
//
//   NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... node scripts/build-lender-directory.js
//
// Check the counts without writing:
//
//   node scripts/build-lender-directory.js --dry-run
//
// Optional saved pages when a source blocks the download:
//
//   --hud-text path   --fannie-html path   --freddie-html path
//
// A personal access token needs access to the site's blobs. Create one in
// the Netlify user settings. The site id is in Site configuration > General.

const fs = require('fs');
const path = require('path');
const { buildDataset, openCliStore, runRefresh } = require('../netlify/functions/_Lib/lender-directory-build');

function arg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return '';
  return process.argv[index + 1] || '';
}

function readOptional(flag) {
  const file = arg(flag);
  if (!file) return '';
  return fs.readFileSync(path.resolve(file), 'utf8');
}

async function main() {
  const dryRun = process.argv.indexOf('--dry-run') !== -1;
  const help = process.argv.indexOf('--help') !== -1 || process.argv.indexOf('-h') !== -1;
  if (help) {
    console.log('Usage: node scripts/build-lender-directory.js [--dry-run] [--hud-text file] [--fannie-html file] [--freddie-html file]');
    console.log('Publishes to the Netlify Blobs store forge-lender-directory.');
    console.log('Requires NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN unless --dry-run is set.');
    return;
  }

  const overrides = {
    fetch: fetch,
    now: () => new Date(),
    hudText: readOptional('--hud-text'),
    fannieHtml: readOptional('--fannie-html'),
    freddieHtml: readOptional('--freddie-html'),
  };

  if (dryRun) {
    const version = await buildDataset(overrides);
    const counts = version.meta.counts;
    console.log(version.meta.dataAsOf.label);
    console.log('Version ' + version.version);
    console.log('Lenders ' + counts.lenders);
    console.log('FDIC ' + counts.fdic + '  NCUA ' + counts.ncua);
    console.log('SBA 7(a) lenders ' + counts.sba7a + '  504 lenders ' + counts.sba504);
    console.log('HUD ' + counts.hud + '  Fannie ' + counts.fannie + '  Freddie ' + counts.freddie);
    if (version.meta.flags.length) console.log('Flags: ' + version.meta.flags.join(', '));
    console.log('Dry run only. Nothing was written.');
    return;
  }

  const store = openCliStore();
  const result = await runRefresh(Object.assign({ store: store, force: true }, overrides));
  if (!result.updated) {
    console.error('Lender directory was not published.');
    console.error(result.error || result.reason || 'unknown error');
    if (result.validation) console.error(result.validation.errors.join('\n'));
    process.exit(1);
  }
  console.log('Published ' + result.version);
  console.log(result.dataAsOf && result.dataAsOf.label);
  console.log(JSON.stringify(result.counts));
  if (result.flags && result.flags.length) console.log('Flags: ' + result.flags.join(', '));
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
