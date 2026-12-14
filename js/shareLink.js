// Packar ett helt träd i en länk, och packar upp det igen hos den som öppnar länken.
//
// Trädet ligger efter # i adressen. Den delen skickar webbläsaren aldrig till servern,
// så trädet finns bara i själva länken och sparas inte på någon annan plats.

import { FamilyTree } from './FamilyTree.js';

const PREFIX = '#t1=';   // 1 är formatets version
/** Ordningen får inte ändras, då slutar gamla länkar att fungera. Nya fält läggs till sist. */
const FIELDS = ['first', 'call', 'last', 'birthName', 'sex', 'birth', 'birthPlace', 'death', 'deathPlace', 'occupation', 'notes', 'ord'];
const REL_TYPES = ['parent', 'partner', 'sibling'];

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
      .map(r => [REL_TYPES.indexOf(r.type), numbers.get(r.a), numbers.get(r.b), r.label || '']),
  };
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
  for (const [type, a, b, label] of data.rels) {
    if (REL_TYPES[type] && ids[a] && ids[b]) tree.addRel(REL_TYPES[type], ids[a], ids[b], String(label));
  }
  if (!ids.length) throw new Error('Länken innehåller inga personer');
  if (ids[data.home]) tree.write('meta', 'settings', { id: 'settings', home: ids[data.home] });
  return { name: String(data.name || ''), tree: tree.toData() };
}

/* ---------- packa ihop och packa upp ---------- */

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
