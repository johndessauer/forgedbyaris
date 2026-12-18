// ARIS "Email me this".
//
// POST /api/aris-email-self
// The Memberstack bearer token picks the member. The message goes only to
// that member's own account email. A recipient in the body is ignored.
//
// Live sends need the FORGE GHL location already used by member email:
//   GHL_API_KEY
//   GHL_LOCATION_ID
// Optional: ARIS_EMAIL_FROM or PROPERTY_WATCH_EMAIL_FROM,
//   ARIS_EMAIL_PROVIDER_ID or PROPERTY_WATCH_EMAIL_PROVIDER_ID.
// Caps: ARIS_EMAIL_SELF_HOUR_CAP (default 6), ARIS_EMAIL_SELF_DAY_CAP (default 20).
// If those GHL vars are missing, the function returns a clear error and
// does not pretend the email was sent.

const { createHandler } = require('./_Lib/aris-email-self-http');

exports.createHandler = createHandler;

let prod = null;
exports.handler = function handler(event, context) {
  if (!prod) prod = createHandler({});
  return prod(event, context);
};
