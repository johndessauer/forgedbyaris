// Profile → Bot & AI Connections.
// Memberstack session required. See _Lib/mcp-token-admin.js.

const { enforceMembership } = require('./_Lib/membership');
const { createHandler } = require('./_Lib/mcp-token-admin');

exports.handler = createHandler({ enforceMembership });
exports.createHandler = createHandler;
