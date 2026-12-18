// POST /api/bot-kit/checkin
// Authorization: Bearer forge_mcp_...
// Body: { "kit_version": "1.0.0" }
// See _Lib/bot-kit-http.js.

const { createCheckinHandler } = require('./_Lib/bot-kit-http');

exports.createHandler = createCheckinHandler;
exports.handler = createCheckinHandler();
