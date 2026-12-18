// GET /api/bot-kit/installer
// Authorization: Bearer forge_mcp_...
// See _Lib/bot-kit-http.js.

const { createInstallerHandler } = require('./_Lib/bot-kit-http');

exports.createHandler = createInstallerHandler;
exports.handler = createInstallerHandler();
