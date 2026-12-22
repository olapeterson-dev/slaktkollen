// Platser med koordinater. Varje ortnamn placeras en gång per träd och sparas som en post i
// trädets 'meta', med id "plats-" och namnet, t.ex. "plats-lund".
//
// Filen laddas när appen startar (exempelsläkten använder placeRecord), så den ska vara liten.
// Listan med orter i Sverige och världen hämtas först när den behövs.

const PREFIX = 'plats-';
const LIST_URL = new URL('../../data/orter.json', import.meta.url);
const KINDS = { s: 'socken', t: 'tätort', o: 'småort', v: 'ort' };

/** Namnet som det jämförs: små bokstäver och ett mellanslag mellan orden. "Lund " och "lund" är samma. */
export const placeKey = name => String(name || '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Id för platsens post. Bara bokstäver, siffror och bindestreck, eftersom id:t också
 * är sökvägen i databasen på claude.ai. "Ljungby, Kalmar län" blir "plats-ljungby-kalmar-län".
 */
export const placeId = name => PREFIX + placeKey(name).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

export const isPlaceRecord = record => String(record?.id || '').startsWith(PREFIX);

/** Posten som sparas för en plats. from säger var koordinaterna kom ifrån: 'lista', 'karta', 'gedcom' eller 'exempel'. */
export function placeRecord(name, { lat, lon, area = '', from = 'lista' }) {
  return { id: placeId(name), name: String(name).trim(), lat: +lat, lon: +lon, area, from };
}

/** Platsen som är sparad i trädet för ett namn, eller null. */
export function savedPlace(tree, name) {
  const record = placeKey(name) && tree.meta[placeId(name)];
  return record && Number.isFinite(record.lat) && Number.isFinite(record.lon) ? record : null;
}

/* ---------- listan med orter ---------- */

let list = null;

/** Hämtar listan med orter. Den laddas bara en gång. */
export async function loadPlaceList() {
  if (!list) {
    list = fetch(LIST_URL).then(response => response.json()).then(indexPlaces);
    list.catch(() => { list = null; });   // försök igen nästa gång
  }
  return list;
}

/** Gör listan sökbar: namn i små bokstäver → orterna med det namnet. */
export function indexPlaces(data) {
  const byKey = new Map();
  for (const [name, lat, lon, kind, area] of data.p) {
    const key = placeKey(name);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ name, lat, lon, kind: KINDS[kind], area });
  }
  return byKey;
}

/** Avstånd i km mellan två platser. */
export function distanceKm(a, b) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Orterna i listan som har namnet. En tätort och socknen med samma namn ligger ofta på samma
 * ställe, så träffar närmare än 8 km från varandra räknas som en. Ger en lista att välja ur.
 */
export function candidates(byKey, name) {
  const found = [];
  for (const hit of byKey.get(placeKey(name)) || []) {
    if (!found.some(other => distanceKm(other, hit) < 8)) found.push(hit);
  }
  return found;
}

/* ---------- sök och placera ---------- */

const KIND_ORDER = { tätort: 0, socken: 1, småort: 2, ort: 3 };

/**
 * Orter som börjar med det man har skrivit. "Lund, Gävle" söker Lund i ett område som börjar
 * med Gävle. Exakta träffar kommer först, sedan tätorter, socknar, småorter och orter utomlands.
 */
export function searchPlaces(byKey, query, limit = 8) {
  const [name, area = ''] = placeKey(query).split(/\s*,\s*/);
  if (!name) return [];
  const hits = [];
  for (const [key, list] of byKey) {
    if (!key.startsWith(name)) continue;
    for (const hit of list) {
      if (area && !hit.area.toLowerCase().startsWith(area)) continue;
      hits.push({ ...hit, exact: key === name });
    }
  }
  hits.sort((a, b) => b.exact - a.exact || a.name.length - b.name.length || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name, 'sv'));
  const found = [];
  for (const hit of hits) {
    if (!found.some(other => other.name === hit.name && distanceKm(other, hit) < 8)) found.push(hit);
    if (found.length >= limit) break;
  }
  return found;
}

/**
 * Var en plats ligger. status är
 *   'saved'     platsen är redan placerad i trädet (place)
 *   'unique'    listan har bara en ort med namnet (place)
 *   'ambiguous' flera orter har namnet och användaren får välja (options)
 *   'missing'   namnet finns inte i listan, och platsen behöver placeras på kartan
 */
export function resolvePlace(tree, byKey, name) {
  const saved = savedPlace(tree, name);
  if (saved) return { status: 'saved', place: saved };
  const [base, area = ''] = placeKey(name).split(/\s*,\s*/);
  const all = candidates(byKey, base);
  const options = area ? all.filter(hit => hit.area.toLowerCase().startsWith(area)) : all;
  // Området stämmer inte med listan, t.ex. ett gammalt län som "Lund, Malmöhus län".
  // Då får användaren välja bland orterna med namnet, även om det bara finns en.
  if (area && !options.length && all.length) return { status: 'ambiguous', options: all };
  if (options.length === 1) return { status: 'unique', place: options[0] };
  return options.length ? { status: 'ambiguous', options } : { status: 'missing' };
}

/** Text som beskriver en ort, t.ex. "tätort, Skåne län" eller "ort, USA". */
export function describePlace(place) {
  if (!place.kind) return place.area || 'placerad på kartan';
  const area = place.area && place.kind !== 'ort' ? place.area + ' län' : place.area;
  return [place.kind, area].filter(Boolean).join(', ');
}
