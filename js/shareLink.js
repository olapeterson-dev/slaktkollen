// Packar ett helt träd i en länk, och packar upp det igen hos den som öppnar länken.
//
// Trädet ligger efter # i adressen. Den delen skickar webbläsaren aldrig till servern,
// så trädet finns bara i själva länken och sparas inte på någon annan plats.

import { FamilyTree } from './FamilyTree.js';
import { isPlaceRecord, placeRecord } from './journey/places.js';
import { newHomeId } from './journey/homes.js';

const PREFIX = '#t1=';   // 1 är formatets version
/** Ordningen får inte ändras, då slutar gamla länkar att fungera. Nya fält läggs till sist. */
const FIELDS = ['first', 'call', 'last', 'birthName', 'sex', 'birth', 'birthPlace', 'death', 'deathPlace', 'occupation', 'notes', 'ord'];
const REL_TYPES = ['parent', 'partner', 'sibling'];
/** Boenden och platser ligger i egna listor, som bara finns i länken när trädet har några. */
const HOME_FIELDS = ['place', 'from', 'to', 'occupation', 'story', 'source'];

/** Länkar som är längre än så här kan klippas av i vissa program. */
export const LONG_LINK = 8000;

export const isShareLink = hash => hash.startsWith(PREFIX);

/** Ger länken till trädet. page är appens adress. */
export async function createShareLink(tree, name, page) {
  const people = Object.values(tree.persons).sort((a, b) => (a.created || 0) - (b.created || 0));
  const numbers = new Map(people.map((p, i) => [p.id, i]));   // korta nummer i stället för långa id:n
  const data = {
    name,
    home: numbers.get(tree.home()) ?? -1,
    persons: people.map(p => FIELDS.map(field => p[field] ?? '')),
    rels: Object.values(tree.rels).filter(r => numbers.has(r.a) && numbers.has(r.b))
      .map(r => [REL_TYPES.indexOf(r.type), numbers.get(r.a), numbers.get(r.b), r.label || '', ...(r.married ? [r.married] : [])]),
  };
  // Boenden: [person, plats, från, till, yrke, berättelse, källa, flytt]. Flytten är ett kort nummer.
  const moves = new Map(), homes = [];
  people.forEach((p, i) => (p.homes || []).forEach(home => {
    if (home.move && !moves.has(home.move)) moves.set(home.move, moves.size + 1);
    homes.push([i, ...HOME_FIELDS.map(field => home[field] || ''), moves.get(home.move) || 0]);
  }));
  if (homes.length) data.homes = homes;
  // Platser: [namn, latitud, longitud, område], med koordinater på ungefär 100 meter när.
  const places = Object.values(tree.meta).filter(isPlaceRecord)
    .map(place => [place.name, round(place.lat), round(place.lon), place.area || '']);
  if (places.length) data.places = places;
  return page.split('#')[0] + PREFIX + toBase64(await convert(JSON.stringify(data), new CompressionStream('deflate-raw')));
}

/**
 * Packar upp trädet ur en länk. Kastar ett fel om länken är trasig.
 * Länken kan komma från vem som helst, så allt kontrolleras: bara kända fält, och inga omöjliga kopplingar.
 * Ger { name, tree }, där tree har samma format som ett sparat träd.
 */
export async function readShareLink(hash) {
  const bytes = fromBase64(hash.slice(PREFIX.length));
  const data = JSON.parse(new TextDecoder().decode(await convert(bytes, new DecompressionStream('deflate-raw'))));
  const tree = new FamilyTree();
  const ids = data.persons.map((values, i) => {
    const fields = { created: i + 1 };
    FIELDS.forEach((field, n) => fields[field] = String(values[n] ?? ''));
    if (!['m', 'f', 'x'].includes(fields.sex)) fields.sex = '';
    const order = parseFloat(fields.ord);
    delete fields.ord;
    if (Number.isFinite(order)) fields.ord = order;
    return tree.addPerson(fields);
  });
  for (const [type, a, b, label, married] of data.rels) {
    if (REL_TYPES[type] && ids[a] && ids[b]) tree.addRel(REL_TYPES[type], ids[a], ids[b], String(label), String(married ?? ''));
  }
  if (!ids.length) throw new Error('Länken innehåller inga personer');
  if (ids[data.home]) tree.write('meta', 'settings', { id: 'settings', home: ids[data.home] });
  readHomes(tree, ids, data.homes);
  readPlaces(tree, data.places);
  return { name: String(data.name || ''), tree: tree.toData() };
}

const round = value => Math.round(value * 1000) / 1000;

/** Lägger boendena från länken på personerna. Bara rader som går att läsa. */
function readHomes(tree, ids, rows) {
  if (!Array.isArray(rows)) return;
  const moves = {};
  for (const row of rows) {
    if (!Array.isArray(row) || !ids[row[0]]) continue;
    const home = { id: newHomeId() };
    HOME_FIELDS.forEach((field, n) => home[field] = String(row[n + 1] ?? ''));
    if (!home.place) continue;
    const move = row[HOME_FIELDS.length + 1];
    if (move) home.move = moves[move] ||= 'f' + newHomeId();
    const person = tree.person(ids[row[0]]);
    person.homes = [...(person.homes || []), home];
  }
}

/** Platserna från länken, med koordinater som finns på jorden. */
function readPlaces(tree, rows) {
  if (!Array.isArray(rows)) return;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [name, lat, lon, area] = row;
    if (!String(name ?? '').trim() || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const place = placeRecord(String(name), { lat, lon, area: String(area ?? ''), from: 'länk' });
    tree.meta[place.id] = place;
  }
}

/* ---------- packa ihop och packa upp ---------- */

/** Text som packas ihop till tecken som får stå i en adress. Används också av resans länk. */
export async function packText(text) {
  return toBase64(await convert(text, new CompressionStream('deflate-raw')));
}

/** Packar upp text som packText har packat. Kastar ett fel om den är trasig. */
export async function unpackText(packed) {
  return new TextDecoder().decode(await convert(fromBase64(packed), new DecompressionStream('deflate-raw')));
}

/** Skickar text eller bytes genom en ström som packar ihop eller packar upp. */
async function convert(content, stream) {
  return new Uint8Array(await new Response(new Blob([content]).stream().pipeThrough(stream)).arrayBuffer());
}

/** Bytes som tecken som får stå i en adress. */
function toBase64(bytes) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64(text) {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}
