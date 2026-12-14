import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './helpers/app.js';
import { createOriginal } from './helpers/original.js';
import { allTrees, buildTree, oddFamily, simpleFamily } from './helpers/trees.js';

const FIELDS = ['first', 'call', 'last', 'birthName', 'sex', 'birth', 'birthPlace', 'death', 'deathPlace', 'occupation', 'notes'];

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

test('alla sorters kopplingar finns kvar efter GEDCOM', () => {
  const tree = buildTree([
    ['far', 'm'], ['mor', 'f'], ['styvfar', 'm'], ['barn', 'm'], ['barn2', 'f'], ['e', 'm'], ['f', 'x'], ['g', 'f'], ['h', 'f'],
  ], [
    ['partner', 'mor', 'styvfar', 'sambo'],
    ['parent', 'far', 'barn'], ['parent', 'mor', 'barn', 'adoptiv'], ['parent', 'styvfar', 'barn', 'styv'],
    ['parent', 'mor', 'barn2', 'gudmor'], ['parent', 'styvfar', 'barn2', 'foster'],
    ['sibling', 'e', 'barn', 'halvsyskon'], ['sibling', 'f', 'e'],
    ['partner', 'e', 'g', 'förlovad'], ['partner', 'g', 'h', 'särbo'], ['partner', 'f', 'h', 'egen sort'],
  ]);
  assert.deepEqual(comparable(viaGedcom(tree)).rels, comparable(tree).rels);
});

test('alla testträd har samma kopplingar efter GEDCOM', () => {
  for (const [name, tree] of allTrees()) assert.deepEqual(comparable(viaGedcom(tree)).rels, comparable(tree).rels, name);
});

test('anteckningar med flera rader följer med', () => {
  const notes = 'rad ett\n  indragen rad\n\n0 HEAD är ingen post';
  const tree = buildTree([['a', 'm', { notes }]], []);
  assert.equal(comparable(viaGedcom(tree)).persons[0].notes, notes);
});

test('yrke följer med, och flera yrken från andra program blir en lista', () => {
  const tree = buildTree([['a', 'm', { occupation: 'Snickare' }]], []);
  assert.equal(comparable(viaGedcom(tree)).persons[0].occupation, 'Snickare');
  const [[, person]] = createApp(tree).fromGed('0 @I1@ INDI\n1 NAME A /B/\n1 OCCU Dräng\n2 DATE 1880\n1 OCCU Bonde');
  assert.equal(person.occupation, 'Dräng, Bonde');
});

test('filer från andra program: PEDI, _FREL, CONC och familjer utan vigsel', () => {
  const items = createApp(buildTree([], [])).fromGed([
    '0 @P1@ INDI', '1 NAME Far /X/', '1 NOTE En lång', '2 CONC  text', '2 CONT ny rad', '0 @P2@ INDI', '1 NAME Mor /X/',
    '0 @C1@ INDI', '1 NAME Ett /X/', '1 FAMC @F1@', '2 PEDI adopted', '0 @C2@ INDI', '1 NAME Två /X/', '1 FAMC @F1@', '2 PEDI birth',
    '0 @C3@ INDI', '1 NAME Tre /X/', '0 @F1@ FAM', '1 HUSB @P1@', '1 WIFE @P2@',
    '1 CHIL @C1@', '1 CHIL @C2@', '1 CHIL @C3@', '2 _FREL Step', '2 _MREL Natural',
  ].join('\r\n'));
  const { persons, rels } = comparable(toTree(items));
  assert.equal(persons[0].notes, 'En lång text\nny rad');
  assert.deepEqual(rels, [
    'parent 0 2 adoptiv', 'parent 0 3 ', 'parent 0 4 styv', 'parent 1 2 adoptiv', 'parent 1 3 ', 'parent 1 4 ', 'partner 0 1 partner',
  ]);
});

test('standardraderna i exporten är samma som i originalet, bara de extra fälten är nya', () => {
  for (const [name, tree] of allTrees()) {
    const standard = createApp(tree).toGed().split('\n').filter(line => !/^1 ASSO |^2 RELA |^\d _/.test(line));
    assert.deepEqual(standard, createOriginal(tree).toGed().split('\n'), name);
  }
});

test('import av filer utan de extra fälten är samma som i originalet', () => {
  for (const [name, tree] of allTrees()) {
    const original = createOriginal(tree), ged = original.toGed().replace(/\n2 PEDI .*/g, '');
    assert.deepEqual(comparable(toTree(createApp(tree).fromGed(ged))), comparable(toTree(original.fromGed(ged))), name);
  }
});
