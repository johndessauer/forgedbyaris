// PropertyRadar page for one watch strategy. Purchase=1 bills per record
// returned. Callers pass a Limit that already fits the alert reserve.

const API_BASE = 'https://api.propertyradar.com/v1';

const FIELDS = [
  'RadarID', 'Address', 'City', 'State', 'ZipFive',
  'Owner', 'OwnerFirstName', 'OwnerLastName',
  'Beds', 'Baths', 'SqFt', 'YearBuilt',
  'AvailableEquity', 'AVM', 'ListingPrice',
  'Latitude', 'Longitude',
];

function mapRecord(row) {
  const owner = row.Owner || [row.OwnerFirstName, row.OwnerLastName].filter(Boolean).join(' ') || '';
  const price = row.ListingPrice != null ? Number(row.ListingPrice) : (row.AVM != null ? Number(row.AVM) : null);
  return {
    id: row.RadarID ? String(row.RadarID) : '',
    radarId: row.RadarID ? String(row.RadarID) : '',
    address: row.Address || '',
    city: row.City || '',
    state: row.State || '',
    zip: row.ZipFive ? String(row.ZipFive) : '',
    owner: owner,
    price: Number.isFinite(price) ? Math.round(price) : null,
    equity: row.AvailableEquity != null ? Math.round(Number(row.AvailableEquity) / 1000) : null,
    beds: row.Beds != null ? row.Beds : null,
    baths: row.Baths != null ? row.Baths : null,
    sqft: row.SqFt != null ? row.SqFt : null,
    yearBuilt: row.YearBuilt != null ? row.YearBuilt : null,
  };
}

async function fetchProperties(env, fetchImpl, criteria, limit, start) {
  const qs = new URLSearchParams({
    Purchase: '1',
    Limit: String(limit),
    Start: String(start || 0),
    Fields: FIELDS.join(','),
  });
  const resp = await fetchImpl(API_BASE + '/properties?' + qs.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + env.PROPERTYRADAR_API_KEY,
    },
    body: JSON.stringify({ Criteria: criteria }),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(function () { return ''; });
    throw new Error('PropertyRadar API error ' + resp.status + (text ? ': ' + text.slice(0, 180) : ''));
  }
  const data = await resp.json();
  return {
    results: (data.results || []).map(mapRecord).filter(function (row) { return row.radarId; }),
  };
}

module.exports = {
  FIELDS,
  mapRecord,
  fetchProperties,
};
