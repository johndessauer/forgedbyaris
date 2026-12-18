// POST /api/agent-inbox/review
// Memberstack session required. See _Lib/agent-inbox-http.js.

const { enforceMembership } = require('./_Lib/membership');
const { createReviewHandler } = require('./_Lib/agent-inbox-http');

exports.createHandler = createReviewHandler;
exports.handler = createReviewHandler({ enforceMembership });
