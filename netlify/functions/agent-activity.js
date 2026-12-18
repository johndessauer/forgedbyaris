// GET /api/agent-activity
// Memberstack session required. See _Lib/agent-inbox-http.js.

const { enforceMembership } = require('./_Lib/membership');
const { createActivityHandler } = require('./_Lib/agent-inbox-http');

exports.createHandler = createActivityHandler;
exports.handler = createActivityHandler({ enforceMembership });
