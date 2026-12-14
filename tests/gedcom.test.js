import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './helpers/app.js';
import { createOriginal } from './helpers/original.js';
import { allTrees, buildTree, oddFamily, simpleFamily } from './helpers/trees.js';

const FIELDS = ['first', 'call', 'last', 'birthName', 'sex', 'birth', 'birthPlace', 'death', 'deathPlace', 'notes'];

/** Importerade poster blir ett träd, precis som när appen sparar dem. */
function toTree(items) {
  const tree = { persons: {}, rels: {}, meta: {} };
  for (const [collection, item] of items) tree[collection][item.id] = item;
  return tree;
}
/** Importen ger nya id:n. Byt dem mot ordningsnummer så att två träd går att jämföra. */
function comparable(tree) {
  const ids = Object.keys(tree.persons), nr = id => ids.indexOf(id);
  return {
    persons: ids.map(id => Object.fromEntries(FIELDS.map(f => [f, tree.persons[id][f] || '']))),
    rels: Object.values(tree.rels).map(r => {
      const pair = [nr(r.a), nr(r.b)];
      if (r.type !== 'parent') pair.sort((a, b) => a - b);
      return [r.type, ...pair, r.label].join(' ');
    }).sort(),
  };
}
const viaGedcom = tree => toTree(createApp(tree).fromGed(createApp(tree).toGed()));

test('export till GEDCOM och import ger samma träd', () => {
  assert.deepEqual(comparable(viaGedcom(simpleFamily())), comparable(simpleFamily()));
});

test('säkerhetskopia i JSON och import ger samma träd, med alla kopplingsnamn', () => {
  for (const tree of [simpleFamily(), oddFamily()]) {
    const { persons, rels } = tree;
    assert.deepEqual(comparable(toTree(createApp(tree).fromJSON(JSON.stringify({ persons, rels })))), comparable(tree));
  }
});

test('datum skrivs i GEDCOM-format', () => {
  const ged = createApp(simpleFamily()).toGed();
  for (const line of ['2 DATE 2 MAR 1925', '2 DATE JUL 1928', '2 DATE 1952', '2 DATE ABT 1954', '2 DATE BEF 1999']) {
    assert.ok(ged.split('\n').includes(line), line);
  }
});

// Testerna nedan beskriver begränsningar som appen har i dag, inte hur det borde vara.
test('känd begränsning: kopplingar som GEDCOM-importen förenklar', () => {
  const tree = buildTree([['a', 'm'], ['b', 'f'], ['barn', 'm'], ['c', 'm'], ['d', 'f'], ['barn2', 'f'], ['e', 'm'], ['f', 'm']], [
    ['partner', 'a', 'b', 'sambo'], ['parent', 'a', 'barn', 'adoptiv'], ['parent', 'b', 'barn', 'adoptiv'],
    ['parent', 'c', 'barn2'], ['parent', 'd', 'barn2'], ['sibling', 'e', 'f'],
  ]);
  const rels = comparable(viaGedcom(tree)).rels;
  assert.ok(rels.includes('partner 0 1 partner'), 'sambo blir partner');
  assert.ok(rels.includes('parent 0 2 '), 'adoptiv försvinner');
  assert.ok(rels.includes('partner 3 4 partner'), 'föräldrar som inte är ett par blir partner');
  assert.ok(!rels.some(r => r.startsWith('sibling')), 'syskon utan föräldrar tappar kopplingen');
});

test('känd begränsning: bara första raden i anteckningar importeras', () => {
  const tree = buildTree([['a', 'm', { notes: 'rad ett\nrad två' }]], []);
  assert.equal(comparable(viaGedcom(tree)).persons[0].notes, 'rad ett');
});

test('export och import är exakt samma som i originalet', () => {
  for (const [name, tree] of allTrees()) {
    const now = createApp(tree), original = createOriginal(tree), ged = original.toGed();
    assert.equal(now.toGed(), ged, name);
    assert.deepEqual(comparable(toTree(now.fromGed(ged))), comparable(toTree(original.fromGed(ged))), name);
    const json = JSON.stringify({ persons: tree.persons, rels: tree.rels });
    assert.deepEqual(comparable(toTree(now.fromJSON(json))), comparable(toTree(original.fromJSON(json))), name);
  }
});
