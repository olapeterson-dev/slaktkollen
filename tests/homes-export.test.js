// Boenden, platser och meta i säkerhetskopian, GEDCOM och delningslänken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { fromGedcom, fromJSON, toGedcom, toJSON } from '../js/Gedcom.js';
import { createShareLink, readShareLink } from '../js/shareLink.js';
import { candidates, describePlace, indexPlaces, placeId, placeRecord, resolvePlace, savedPlace, searchPlaces } from '../js/journey/places.js';
import { buildTree, simpleFamily } from './helpers/trees.js';

const home = (place, from, to = '', extra = {}) => ({ id: 'h-' + place + from, place, from, to, occupation: '', story: '', source: '', ...extra });

/** Ett träd med boenden, en familjeflytt, platser och en person som är "jag". */
function treeWithHomes() {
  const data = buildTree([
    ['far', 'm', { birth: '1890', birthPlace: 'Lund', homes: [
      home('Lund', 'ca 1890', 'före 1920', { occupation: 'smed', story: 'Rad ett\nRad två', source: 'Husförhör AI:12' }),
      home('Minneapolis', '1920', '1926', { move: 'resa1', occupation: 'snickare' }),
    ] }],
    ['mor', 'f', { homes: [home('Minneapolis', '1920', '1926', { move: 'resa1' })] }],
    ['barn', 'f'],
  ], [['partner', 'far', 'mor', 'gift'], ['parent', 'far', 'barn'], ['parent', 'mor', 'barn']], 'barn');
  data.meta[placeId('Lund')] = placeRecord('Lund', { lat: 55.708, lon: 13.199, area: 'Skåne' });
  data.meta[placeId('Minneapolis')] = placeRecord('Minneapolis', { lat: 44.982, lon: -93.254, area: 'USA' });
  const tree = new FamilyTree();
  tree.load(data);
  return tree;
}

/** Importerade poster som ett träd. */
function load(items) {
  const tree = new FamilyTree();
  const data = { persons: {}, rels: {}, meta: {} };
  for (const [collection, record] of items) data[collection][record.id] = record;
  tree.load(data);
  return tree;
}

const byName = tree => Object.fromEntries(Object.values(tree.persons).map(p => [p.first, p]));
const fields = h => [h.place, h.from, h.to, h.occupation, h.story, h.source];

/** Samma boenden och samma familjeflytt, fast id:na är nya. */
function assertSameHomes(copy) {
  const { far, mor, barn } = byName(copy);
  assert.deepEqual(far.homes.map(fields), treeWithHomes().person('far').homes.map(fields));
  assert.deepEqual(mor.homes.map(fields), treeWithHomes().person('mor').homes.map(fields));
  assert.equal(barn.homes, undefined);   // personer utan boenden ser ut som förut
  const moveFar = far.homes[1].move, moveMor = mor.homes[0].move;
  assert.ok(moveFar && moveFar === moveMor, 'familjeflytten hänger ihop');
  assert.equal(far.homes[0].move, undefined);
}

/* ---------- säkerhetskopia ---------- */

test('säkerhetskopian har med boenden, platser och vem som är jag', () => {
  const copy = load(fromJSON(toJSON(treeWithHomes())));
  assertSameHomes(copy);
  assert.equal(copy.meta.settings.home, byName(copy).barn.id);   // pekar på barnets nya id
  assert.deepEqual([savedPlace(copy, 'Minneapolis').lat, savedPlace(copy, 'minneapolis ').lon], [44.982, -93.254]);
});

test('personerna får nya id:n, och familjeflytten får ett nytt id vid varje import', () => {
  const text = toJSON(treeWithHomes()), first = load(fromJSON(text)), second = load(fromJSON(text));
  assert.ok(!Object.keys(first.persons).some(id => ['far', 'mor', 'barn'].includes(id)));
  assert.notEqual(byName(first).far.homes[1].move, byName(second).far.homes[1].move);
});

test('en gammal säkerhetskopia utan meta läses som förut', () => {
  const { persons, rels } = simpleFamily();
  const items = fromJSON(JSON.stringify({ persons, rels }));
  assert.equal(items.filter(([c]) => c === 'meta').length, 0);
  assert.equal(items.filter(([c]) => c === 'persons').length, Object.keys(persons).length);
});

test('konstigt innehåll i meta läses inte in', () => {
  const items = fromJSON(JSON.stringify({ persons: { a: { id: 'a', first: 'A' } }, meta: {
    settings: { id: 'settings', home: 'finns-inte' },
    'plats-lund': { id: 'plats-lund', name: 'Lund', lat: 'norr', lon: 13 },
    'plats-fel': { id: 'plats-fel', name: 'Malmö', lat: 55, lon: 13 },   // id och namn hör inte ihop
    annat: { id: 'annat', x: 1 },
  } }));
  assert.deepEqual(items.filter(([c]) => c === 'meta'), []);
});

/* ---------- GEDCOM ---------- */

test('boenden blir RESI i GEDCOM, med plats, tid, koordinater, berättelse och källa', () => {
  const lines = toGedcom(treeWithHomes()).split('\n');
  const start = lines.indexOf('1 RESI');
  assert.deepEqual(lines.slice(start, start + 12), [
    '1 RESI', '2 DATE FROM ABT 1890 TO BEF 1920', '2 PLAC Lund', '3 MAP', '4 LATI N55.708', '4 LONG E13.199',
    '2 _OCCU smed', '2 NOTE Rad ett', '3 CONT Rad två', '2 SOUR Husförhör AI:12', '1 RESI', '2 DATE FROM 1920 TO 1926',
  ]);
  assert.ok(lines.includes('4 LONG W93.254'));
  assert.equal(lines.filter(line => line.startsWith('2 _MOVE')).length, 2);
});

test('boenden och platser kommer tillbaka från GEDCOM', () => {
  const copy = load(fromGedcom(toGedcom(treeWithHomes())));
  assertSameHomes(copy);
  assert.deepEqual([savedPlace(copy, 'Lund').lat, savedPlace(copy, 'Lund').lon, savedPlace(copy, 'Lund').from], [55.708, 13.199, 'gedcom']);
  assert.equal(savedPlace(copy, 'Minneapolis').lon, -93.254);
});

test('ett träd utan boenden och platser ger samma GEDCOM som förut', () => {
  const ged = toGedcom(load(fromJSON(JSON.stringify(simpleFamily()))));
  assert.ok(!/RESI|_MOVE|_OCCU|MAP/.test(ged));
});

test('boenden från andra program läses också', () => {
  const ged = ['0 HEAD', '0 @I1@ INDI', '1 NAME Anna /Berg/', '1 RESI', '2 DATE BET 1900 AND 1910', '2 PLAC Ystad, Skåne, Sverige',
    '2 NOTE @N1@', '2 SOUR @S1@', '1 RESI', '2 ADDR Storgatan 1', '2 DATE 1915', '1 RESI', '2 DATE 1920', '0 TRLR'].join('\n');
  const [, person] = fromGedcom(ged)[0];
  assert.deepEqual(person.homes.map(fields), [
    ['Ystad, Skåne, Sverige', '1900', '1910', '', '', ''],
    ['Storgatan 1', '1915', '', '', '', ''],
  ]);
});

/* ---------- delningslänk ---------- */

test('boenden, familjeflytten och platserna följer med i en länk', async () => {
  const link = await createShareLink(treeWithHomes(), 'Släkten', 'https://example.org/');
  const shared = load(Object.entries((await readShareLink(new URL(link).hash)).tree)
    .flatMap(([collection, records]) => Object.values(records).map(record => [collection, record])));
  assertSameHomes(shared);
  assert.deepEqual([savedPlace(shared, 'Lund').lat, savedPlace(shared, 'Lund').area], [55.708, 'Skåne']);
});

test('en länk med konstiga boenden och platser läses ändå', async () => {
  const data = { persons: [['A'], ['B']], rels: [], homes: [[0, 'Lund', '1900'], [5, 'X'], 'fel', [1, ''], [1, 'Ystad', 1910, null]],
    places: [['Lund', 55.7, 13.2, 'Skåne'], ['Mars', 200, 0], ['', 1, 1], 'fel', ['Ystad', '55', 13]] };
  const packed = await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
  const { tree } = await readShareLink('#t1=' + Buffer.from(packed).toString('base64url'));
  const [a, b] = Object.values(tree.persons);
  assert.deepEqual(a.homes.map(h => [h.place, h.from]), [['Lund', '1900']]);
  assert.deepEqual(b.homes.map(h => [h.place, h.from, h.to]), [['Ystad', '1910', '']]);
  assert.deepEqual(Object.keys(tree.meta), ['plats-lund']);
});

/* ---------- platser ---------- */

const LIST = indexPlaces({ p: [
  ['Lund', 55.708, 13.199, 't', 'Skåne'], ['Lund', 55.71, 13.2, 's', 'Skåne'], ['Lund', 60.667, 17.017, 't', 'Gävleborgs'],
  ['Lunds', 57.0, 15.0, 'o', 'Kalmar'], ['Ystad', 55.435, 13.825, 't', 'Skåne'], ['Minneapolis', 44.982, -93.254, 'v', 'USA'],
] });

test('samma ort i listan räknas en gång, men två olika orter med samma namn är tvetydiga', () => {
  assert.equal(candidates(LIST, 'lund').length, 2);
  const empty = new FamilyTree();
  assert.equal(resolvePlace(empty, LIST, 'Lund').status, 'ambiguous');
  assert.equal(resolvePlace(empty, LIST, 'Lund, Gävle').status, 'unique');
  assert.equal(resolvePlace(empty, LIST, 'Ystad').place.lat, 55.435);
  assert.equal(resolvePlace(empty, LIST, 'Gamla torpet').status, 'missing');
});

test('en plats som är placerad i trädet behöver inte väljas igen', () => {
  const tree = new FamilyTree();
  tree.meta[placeId('Lund')] = placeRecord('Lund', { lat: 60.667, lon: 17.017, area: 'Gävleborgs' });
  const found = resolvePlace(tree, LIST, ' LUND ');
  assert.deepEqual([found.status, found.place.lat], ['saved', 60.667]);
});

test('sökningen visar exakta träffar först', () => {
  assert.deepEqual(searchPlaces(LIST, 'lun').map(hit => [hit.name, hit.area]), [['Lund', 'Skåne'], ['Lund', 'Gävleborgs'], ['Lunds', 'Kalmar']]);
  assert.deepEqual(searchPlaces(LIST, 'lund, gä').map(hit => hit.area), ['Gävleborgs']);
  assert.deepEqual(searchPlaces(LIST, ''), []);
});

test('platsens id går att använda som sökväg i databasen', () => {
  assert.equal(placeId('Ljungby, Kalmar län'), 'plats-ljungby-kalmar-län');
  assert.equal(placeId(' Lund '), placeId('lund'));
  assert.ok(!placeId('a/b c').includes('/'));
});

test('orten beskrivs med typ och område', () => {
  assert.equal(describePlace({ kind: 'tätort', area: 'Skåne' }), 'tätort, Skåne län');
  assert.equal(describePlace({ kind: 'ort', area: 'USA' }), 'ort, USA');
  assert.equal(describePlace({ area: '' }), 'placerad på kartan');
});
