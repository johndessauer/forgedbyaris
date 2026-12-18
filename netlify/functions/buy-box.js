// GET/POST/PUT /api/buy-box
// Memberstack session required. See _Lib/buy-box-http.js.

const { enforceMembership } = require('./_Lib/membership');
const { createBuyBoxHandler } = require('./_Lib/buy-box-http');

exports.createHandler = createBuyBoxHandler;
exports.handler = createBuyBoxHandler({ enforceMembership });
