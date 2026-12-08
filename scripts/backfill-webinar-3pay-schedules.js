#!/usr/bin/env node
// Attach the missing 3-pay subscription schedule to specific FORGE subscriptions.
//
// Dry-run is the default. This file does not call Stripe unless you pass
// --apply, and --apply also requires CONFIRM_3PAY_BACKFILL=yes in the
// environment. It never charges, refunds, or changes a subscription that is
// not on the $332.33 or $332.34 3-pay price.
//
// Do not run this against live Stripe until the schedule fix is deployed and
// you have read the phases it will write. Sean Denson is still in installment
// 1 until about Jan 30, 2027. Meilssa Policart is still in installment 1 until
// about Feb 8, 2027. Running it during installment 1 writes:
//   current period  $332.33  (already paid)
//   next month      $332.33
//   the month after $332.34
//   then            $97/month, open ended
// If a buyer is already in a later period, the same function omits installments
// that have already started so it does not add an extra charge.
//
// The $97 phase is one month on the schedule. end_behavior=release then leaves
// the subscription on that price, so billing stays $97/month. The 4% Memberstack
// application fee is not sent on phases: this account's own key cannot set
// application_fee_percent. from_subscription copies it onto the schedule
// default_settings, and the phase update leaves that default in place.
//
// A subscription that already has a one-phase schedule (the Dec 8, 2026
// backfill stopped after from_subscription) is updated in place. If this run
// creates a schedule and the phase update fails, that new schedule is released
// so the buyer is not left on a schedule that would release back to $332.33.
//
// From the repo root, with STRIPE_SECRET_KEY set to the FORGE live secret
// (acct_1TZE0vK4zh6RSWCr) in the environment, not on the command line:
//
//   node scripts/backfill-webinar-3pay-schedules.js \
//     sub_1UhcgrK4zh6RSWCr1ppNQ1wv \
//     sub_1UkRjMK4zh6RSWCrUZPN0uI6
//
// That prints the phase plan and does not call Stripe. To write the schedules:
//
//   CONFIRM_3PAY_BACKFILL=yes node scripts/backfill-webinar-3pay-schedules.js --apply \
//     sub_1UhcgrK4zh6RSWCr1ppNQ1wv \
//     sub_1UkRjMK4zh6RSWCrUZPN0uI6
//
// A second run is a no-op when the schedule already has these phases, including
// when the $97 phase has the one-month end date Stripe stores and the 4% fee
// is on default_settings rather than on each phase.
// Price ids come from the same defaults as the webhook:
//   STRIPE_PRICE_WEBINAR_997_3PAY        price_1UfT4tK4zh6RSWCrKNWjj2Po
//   STRIPE_PRICE_WEBINAR_997_3PAY_LAST   price_1UfT4vK4zh6RSWCroLs1Fwb2
//   STRIPE_PRICE_WEBINAR_997_MONTHLY     price_1UVHvYK4zh6RSWCrkRo8EsHE

const https = require('https');
const webinar = require('../netlify/functions/_Lib/webinar');

function parseArgs(argv) {
  const args = argv.slice(2);
  const apply = args.indexOf('--apply') !== -1;
  const ids = args.filter((arg) => arg !== '--apply' && arg !== '--dry-run');
  return { apply: apply, ids: ids };
}

function stripeRequest(secret, method, path, formBody, apiVersion) {
  const body = formBody || '';
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.stripe.com',
      path: path,
      method: method,
      headers: {
        Authorization: 'Bearer ' + secret,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Stripe-Version': apiVersion || webinar.STRIPE_SCHEDULE_API_VERSION,
        'Content-Length': Buffer.byteLength(body),
      },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed = {};
        try { parsed = data ? JSON.parse(data) : {}; } catch (err) { parsed = {}; }
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(parsed);
        else {
          const message = (parsed.error && parsed.error.message) || ('Stripe HTTP ' + res.statusCode);
          const error = new Error(message);
          error.stripe = parsed;
          reject(error);
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function planForInstallment(starting) {
  return webinar.threePaySchedulePhases({
    mode: 'after_third',
    startingInstallment: starting,
    currentPriceId: 'price_1UfT4tK4zh6RSWCrKNWjj2Po',
    lastInstallmentPriceId: 'price_1UfT4vK4zh6RSWCroLs1Fwb2',
    monthlyPriceId: 'price_1UVHvYK4zh6RSWCrkRo8EsHE',
  }).map((phase) => ({
    price: phase.items[0].price,
    installment: phase.metadata.installment_number || 'monthly',
    duration: phase.duration || null,
    application_fee_percent: null,
  }));
}

async function main(argv, env, stripe) {
  const options = parseArgs(argv || process.argv);
  if (!options.ids.length) {
    console.error('Pass one or more subscription ids. No Stripe request was made.');
    return 1;
  }
  console.log(JSON.stringify({
    mode: options.apply ? 'apply' : 'dry-run',
    apiVersion: webinar.STRIPE_SCHEDULE_API_VERSION,
    subscriptions: options.ids,
    period1Phases: planForInstallment(1),
    applicationFee: 'Not sent on phases. The subscription fee stays on schedule default_settings.application_fee_percent.',
    monthlyPhase: 'One month on the schedule, then end_behavior=release leaves the subscription billing $97/month.',
    note: 'The live run reads each subscription and drops installments that have already started.',
  }, null, 2));
  if (!options.apply) {
    console.log('Dry run only. Stripe was not called. Re-run with --apply and CONFIRM_3PAY_BACKFILL=yes to write schedules.');
    return 0;
  }
  if (String(env.CONFIRM_3PAY_BACKFILL || '') !== 'yes') {
    console.error('Refusing to write. Set CONFIRM_3PAY_BACKFILL=yes. Stripe was not called.');
    return 1;
  }
  if (!env.STRIPE_SECRET_KEY) {
    console.error('Refusing to write. STRIPE_SECRET_KEY is not set. Stripe was not called.');
    return 1;
  }
  const client = stripe || stripeRequest;
  let failed = 0;
  for (let i = 0; i < options.ids.length; i++) {
    const subId = options.ids[i];
    try {
      const result = await webinar.applyThreePaySchedule({
        subscription: subId,
        metadata: { package: 'webinar-997-3pay' },
      }, env, client);
      console.log(subId + ' ' + JSON.stringify(result));
      if (result.status !== 'scheduled') failed += 1;
    } catch (err) {
      failed += 1;
      const detail = webinar.stripeErrorDetail(err);
      console.error(subId + ' failed type=' + detail.type + ' message=' + detail.message + ' param=' + detail.param);
    }
  }
  return failed ? 1 : 0;
}

if (require.main === module) {
  main(process.argv, process.env).then((code) => {
    process.exit(code);
  }).catch((err) => {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = { parseArgs, planForInstallment, main };
