// Member search API for the Lender Directory.
// GET /api/lender-directory?state=IN&asset=self_storage&type=all&min=0&q=
// GET /api/lender-directory?lender=fdic:628&state=IN
//
// Active or trialing membership is required, the same check market-data uses.
// The normalized dataset is read from the Netlify Blobs store
// forge-lender-directory. It is not a static file under assets/.

const { json, preflight } = require('./_Lib/http');
const { enforceMembership } = require('./_Lib/membership');
const { searchLenders, lenderLocations } = require('./_Lib/lender-directory-core');
const { openBlobStore, readCurrent, readVersion } = require('./_Lib/lender-directory-build');

function queryOf(event) {
  return (event && event.queryStringParameters) || {};
}

function createHandler(deps) {
  const options = deps || {};
  const enforce = options.enforceMembership || enforceMembership;
  const openStore = options.getStore || openBlobStore;

  return async function handler(event) {
    if (!event || event.httpMethod === 'OPTIONS') return preflight();
    if (event.httpMethod !== 'GET' && event.httpMethod !== 'HEAD') {
      return json(405, { error: 'Method not allowed' });
    }

    const gate = await enforce(event);
    if (gate.response) return gate.response;

    let store = options.store || null;
    if (!options.dataset && !store) {
      try {
        store = openStore(event);
      } catch (err) {
        return json(503, { error: 'Lender directory storage is not available.' });
      }
    }

    const current = options.dataset
      ? { version: 'test', dataAsOf: options.dataset.meta && options.dataset.meta.dataAsOf }
      : await readCurrent(store);
    const dataset = options.dataset || (current && await readVersion(store, current.version));
    if (!dataset || !dataset.lenders) {
      return json(503, { error: 'Lender directory is not loaded yet.' });
    }

    const query = queryOf(event);
    const result = query.lender
      ? lenderLocations(dataset, query.lender, query.state)
      : searchLenders(dataset, query);
    if (result.status !== 200) return json(result.status, { error: result.error });
    if (event.httpMethod === 'HEAD') return json(200, {});
    const body = Object.assign({}, result);
    delete body.status;
    return json(200, body);
  };
}

exports.createHandler = createHandler;
exports.handler = (event) => createHandler()(event);
