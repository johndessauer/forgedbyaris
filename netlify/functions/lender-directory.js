// Member search API for the Lender Directory.
// GET /api/lender-directory?state=IN&asset=self_storage&type=all&min=0&q=
// GET /api/lender-directory?lender=fdic:628&state=IN
//
// Active or trialing membership is required, the same check market-data uses.
// The normalized dataset is read from the Netlify Blobs store
// forge-lender-directory. It is not a static file under assets/.
// Private investor lenders are bundled in data/private-lenders.json and
// replace any stale privateLender rows from the blob on each request. Fix &
// Flip, DSCR, and 1-4 construction can answer from that file before a refresh.

const { json, preflight } = require('./_Lib/http');
const { enforceMembership } = require('./_Lib/membership');
const { normalizePrivateLenders, searchLenders, lenderLocations } = require('./_Lib/lender-directory-core');
const { openBlobStore, readCurrent, readVersion, loadPrivateLenders } = require('./_Lib/lender-directory-build');

const RESIDENTIAL_ASSETS = {
  fix_and_flip: true,
  dscr_rental: true,
  construction_1_4: true,
};

const PRIVATE_ONLY_LABEL = 'Private lender details verified from lender websites on Dec 11, 2026';

let bundledPrivateCache = null;

function bundledPrivateLenders() {
  if (bundledPrivateCache) return bundledPrivateCache;
  const file = loadPrivateLenders();
  bundledPrivateCache = normalizePrivateLenders((file && file.lenders) || []);
  return bundledPrivateCache;
}

function overlayPrivateLenders(dataset) {
  const bundled = bundledPrivateLenders();
  const lenders = (dataset.lenders || []).filter((lender) => {
    if (!lender) return false;
    if (lender.privateLender === true) return false;
    if (lender.types && lender.types.indexOf('private_lender') !== -1) return false;
    if (lender.id && String(lender.id).indexOf('private:') === 0) return false;
    return true;
  }).concat(bundled);
  return Object.assign({}, dataset, { lenders: lenders });
}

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
    let dataset = options.dataset || (current && await readVersion(store, current.version));

    const query = queryOf(event);
    if (!dataset || !dataset.lenders) {
      const asset = String(query.asset || '');
      if (!query.lender && RESIDENTIAL_ASSETS[asset]) {
        dataset = {
          lenders: bundledPrivateLenders().slice(),
          meta: { dataAsOf: { label: PRIVATE_ONLY_LABEL } },
        };
      } else {
        return json(503, { error: 'Lender directory is not loaded yet.' });
      }
    } else {
      dataset = overlayPrivateLenders(dataset);
    }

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
