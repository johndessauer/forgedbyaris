// GET/POST/DELETE /api/agent-attachments
// Memberstack session required. POST action=review asks ARIS to read the file.
// See _Lib/agent-attachments-http.js.

const { createAttachmentsHandler } = require('./_Lib/agent-attachments-http');

exports.createHandler = createAttachmentsHandler;
exports.handler = createAttachmentsHandler();
