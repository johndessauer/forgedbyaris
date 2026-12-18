// ARIS Operator Mode.
//
// POST /api/aris-operator { tool, input }
// Member identity comes from the Memberstack bearer token. The body cannot
// choose a member id. Search, CRM saves, analyzer prefill, LOI drafts, and
// in-app navigation run here. Email, SMS, mail, and paid comp lookups do not.

const { createHandler } = require('./_Lib/aris-operator-dispatch');

exports.createHandler = createHandler;

let prod = null;
exports.handler = function handler(event, context) {
  if (!prod) prod = createHandler({});
  return prod(event, context);
};
