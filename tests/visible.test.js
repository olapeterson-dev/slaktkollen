import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { visiblePersons, partOfTree, openKey } from '../js/visible.js';
import { createApp } from './helpers/app.js';
import { bigFamily } from './helpers/trees.js';

const load = data => {
  const tree = new FamilyTree();
  tree.load(structuredClone(data));
  return tree;
};

/** g0 är barn till g1, som är barn till g2 och så vidare. */
const chain = length => {
  const persons = {}, rels = {};
  for (let i = 0; i < length; i++) {
    persons['g' + i] = { id: 'g' + i, first: 'G' + i, created: i };
    if (i) rels['r' + i] = { id: 'r' + i, type: 'parent', a: 'g' + i, b: 'g' + (i - 1), label: '' };
  }
  return { persons, rels, meta: {} };
};

test('hela trädet har inget urval', () => {
  assert.equal(visiblePersons(load(bigFamily()), 'all', 'jag'), null);
});

test('närmaste familjen är föräldrar, syskon och barn med partner, inget mer', () => {
  assert.deepEqual([...visiblePersons(load(bigFamily()), 'near', 'jag')].sort(),
    ['jag', 'far', 'mor', 'farsNya', 'syster', 'systersMan', 'halvbror', 'fru', 'son', 'dotter'].sort());
  assert.deepEqual([...visiblePersons(load(chain(9)), 'near', 'g4')].sort(), ['g3', 'g4', 'g5']);
});

test('fliken på pappa visar hela hans sida men inget av mammas', () => {
  const visible = visiblePersons(load(bigFamily()), 'near', 'jag', new Map([[openKey('branch', 'far'), {}]]));
  for (const id of ['farfar', 'farmor', 'farfarsFar', 'farbror', 'faster', 'fastersMan', 'kusin']) assert.ok(visible.has(id), id);
  for (const id of ['morfar', 'mormor', 'morbror', 'moster']) assert.ok(!visible.has(id), id);
});

test('förfäder är bara raka led, fyra generationer bakåt', () => {
  assert.deepEqual([...visiblePersons(load(chain(9)), 'ancestors', 'g1')], ['g1', 'g2', 'g3', 'g4', 'g5']);
  const visible = visiblePersons(load(bigFamily()), 'ancestors', 'jag');
  assert.ok(visible.has('farfar') && !visible.has('syster') && !visible.has('kusin'));
});

test('urvalet ändrar inte trädet och tar bara med kopplingar mellan dem som syns', () => {
  const tree = load(chain(5)), before = structuredClone(tree.toData());
  const part = partOfTree(tree, new Set(['g1', 'g2', 'g4']));
  assert.deepEqual(Object.keys(part.persons), ['g1', 'g2', 'g4']);
  assert.deepEqual(Object.keys(part.rels), ['r2']);
  assert.deepEqual(tree.toData(), before);
});

test('bara de som syns ritas, och kort med dold släkt får en flik', () => {
  const app = createApp(chain(9));
  const { cards } = app.draw(null, visiblePersons(load(chain(9)), 'near', 'g4'));
  assert.equal(cards.match(/<button class="card/g).length, 3);
  assert.match(cards, /class="more up" data-unfold="up" data-id="g5" aria-expanded="false"[^>]*>▲ 3</);
  assert.match(cards, /class="more down" data-unfold="down" data-id="g3" aria-expanded="false"[^>]*>▼ 1</);
  assert.equal(cards.match(/data-unfold/g).length, 2);
});

test('fliken uppåt visar alla förfäder, och fliken neråt barnen', () => {
  const seen = (...opened) => [...visiblePersons(load(chain(12)), 'near', 'g4', new Set(opened))].sort().join(' ');
  const start = 'g3 g4 g5';
  assert.equal(seen(), start);
  assert.equal(seen(openKey('up', 'g5')), 'g10 g11 ' + start + ' g6 g7 g8 g9');
  assert.equal(seen(openKey('down', 'g3')), 'g2 ' + start);
});

test('en öppnad flik räknas bara när kortet syns, oavsett ordning', () => {
  const seen = (...opened) => visiblePersons(load(chain(9)), 'near', 'g4', new Set(opened)).size;
  assert.equal(seen(openKey('down', 'g2')), 3);
  assert.equal(seen(openKey('down', 'g2'), openKey('down', 'g3')), 5);
  assert.equal(seen(openKey('up', 'finns inte')), 3);
});

test('fliken för en sida av släkten tar med föräldrarnas syskon och deras familjer', () => {
  const data = chain(8);
  data.persons.syster = { id: 'syster', first: 'Syster', created: 20 };
  data.rels.s = { id: 's', type: 'parent', a: 'g7', b: 'syster', label: '' };   // syster till g6
  for (const id of ['man', 'kusin', 'kusinbarn', 'ogift']) data.persons[id] = { id, first: id, created: 21 };
  data.rels.p = { id: 'p', type: 'partner', a: 'syster', b: 'man', label: 'gift' };
  data.rels.k = { id: 'k', type: 'parent', a: 'syster', b: 'kusin', label: '' };
  data.rels.o = { id: 'o', type: 'parent', a: 'ogift', b: 'kusinbarn', label: '' };   // inte partner till kusinen
  data.rels.b = { id: 'b', type: 'parent', a: 'kusin', b: 'kusinbarn', label: '' };
  const tree = load(data), seen = side => visiblePersons(tree, 'near', 'g4', new Map([[openKey(side, 'g5'), {}]]));
  assert.ok(!visiblePersons(tree, 'near', 'g4').has('syster'));
  assert.ok(!seen('up').has('syster'));
  for (const id of ['g7', 'syster', 'man', 'kusin', 'kusinbarn', 'ogift']) assert.ok(seen('branch').has(id), id);
});
