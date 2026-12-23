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

test('närmaste släkten har med far- och morföräldrar, syskon och kusiner', () => {
  const visible = visiblePersons(load(bigFamily()), 'near', 'jag');
  for (const id of ['jag', 'far', 'mor', 'farfar', 'farmor', 'morfar', 'syster', 'halvbror', 'kusin', 'son']) assert.ok(visible.has(id), id);
});

test('närmaste släkten slutar vid far- och morföräldrar och barnbarn', () => {
  assert.deepEqual([...visiblePersons(load(chain(9)), 'near', 'g4')].sort(), ['g2', 'g3', 'g4', 'g5', 'g6']);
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
  assert.equal(cards.match(/<button class="card/g).length, 5);
  assert.match(cards, /class="more up" data-unfold="up" data-id="g6" aria-expanded="false"[^>]*>▲ 2</);
  assert.match(cards, /class="more down" data-unfold="down" data-id="g2" aria-expanded="false"[^>]*>▼ 1</);
  assert.equal(cards.match(/data-unfold/g).length, 2);
});

test('fliken uppåt visar alla förfäder, och fliken neråt barnen', () => {
  const seen = (...opened) => [...visiblePersons(load(chain(12)), 'near', 'g4', new Set(opened))].sort().join(' ');
  const start = 'g2 g3 g4 g5 g6';
  assert.equal(seen(), start);
  assert.equal(seen(openKey('up', 'g6')), 'g10 g11 ' + start + ' g7 g8 g9');
  assert.equal(seen(openKey('down', 'g2')), 'g1 ' + start);
});

test('en öppnad flik räknas bara när kortet syns, oavsett ordning', () => {
  const seen = (...opened) => visiblePersons(load(chain(9)), 'near', 'g4', new Set(opened)).size;
  assert.equal(seen(openKey('down', 'g1')), 5);
  assert.equal(seen(openKey('down', 'g1'), openKey('down', 'g2')), 7);
  assert.equal(seen(openKey('up', 'finns inte')), 5);
});
