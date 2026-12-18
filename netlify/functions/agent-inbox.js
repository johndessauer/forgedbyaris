// GET /api/agent-inbox
// Memberstack session required. See _Lib/agent-inbox-http.js.

const { enforceMembership } = require('./_Lib/membership');
const { createInboxHandler } = require('./_Lib/agent-inbox-http');

exports.createHandler = createInboxHandler;
exports.handler = createInboxHandler({ enforceMembership });
