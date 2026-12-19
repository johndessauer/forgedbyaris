// GET/POST/DELETE /api/agent-attachments
// Memberstack session required. See _Lib/agent-attachments-http.js.

const { createAttachmentsHandler } = require('./_Lib/agent-attachments-http');

exports.createHandler = createAttachmentsHandler;
exports.handler = createAttachmentsHandler();
