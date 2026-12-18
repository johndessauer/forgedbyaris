// GET /api/bot-kit/status
// Memberstack session, same gate as /api/mcp-tokens.
// See _Lib/bot-kit-http.js.

const { enforceMembership } = require('./_Lib/membership');
const { createStatusHandler } = require('./_Lib/bot-kit-http');

exports.createHandler = createStatusHandler;
exports.handler = createStatusHandler({ enforceMembership });
