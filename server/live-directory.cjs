const DOCUMENTS = 'https://firestore.googleapis.com/v1/projects/greaz-4b00c/databases/(default)/documents/';
const PUBLIC_FIELDS = new Map([
  ['mechanics_public', 'active address bio certification city lat lng name photo_url pricing rayon schedule services type vehicle_types'],
  ['partners', 'active badge cities city color cta description icon lat link lng name offer phone radius_km']
]);

function fieldValue(field) {
  if (field.arrayValue) return (field.arrayValue.values || []).map(fieldValue);
  if (field.integerValue !== undefined) return Number(field.integerValue);
  return field.stringValue ?? field.doubleValue ?? field.booleanValue ?? null;
}

function publicDirectoryRequest(collection) {
  const allowed = PUBLIC_FIELDS.get(collection);
  if (!allowed) throw new Error('Unknown public directory');
  const fields = allowed.split(' ');
  const url = new URL(collection, DOCUMENTS);
  for (const field of fields) url.searchParams.append('mask.fieldPaths', field);
  return { url, fields };
}

async function listLiveDirectory(collection, { after, size } = {}) {
  const { url, fields } = publicDirectoryRequest(collection);
  url.searchParams.set('pageSize', String(size || 100));
  if (after) url.searchParams.set('pageToken', after);
  const records = [];
  const signal = AbortSignal.timeout(15000);
  do {
    const response = await fetch(url, { signal, redirect: 'error' });
    if (!response.ok) throw new Error(`Live Firestore returned HTTP ${response.status}`);
    const page = await response.json();
    for (const document of page.documents || []) {
      const record = { id: document.name.split('/').pop() };
      for (const field of fields) {
        if (document.fields?.[field]) record[field] = fieldValue(document.fields[field]);
      }
      if (record.active !== false) records.push(record);
    }
    if (size) return { records, next:page.nextPageToken || null };
    if (!page.nextPageToken) return records;
    url.searchParams.set('pageToken', page.nextPageToken);
  } while (true);
}

async function readLiveProfessional(id) {
  const { url, fields } = publicDirectoryRequest('mechanics_public');
  url.pathname += '/' + encodeURIComponent(id);
  const response = await fetch(url, { signal:AbortSignal.timeout(8000), redirect:'error' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Live Firestore returned HTTP ${response.status}`);
  const document = await response.json();
  const record = { id };
  for (const field of fields) if (document.fields?.[field]) record[field] = fieldValue(document.fields[field]);
  return record.active === false ? null : record;
}

module.exports = { listLiveDirectory, readLiveProfessional };
