import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { Kinship } from '../js/Kinship.js';
import { previewRelations } from '../js/relationPreview.js';
import { buildTree, simpleFamily } from './helpers/trees.js';

function load(data) {
  const tree = new FamilyTree();
  tree.load(data);
  return tree;
}
const kinds = (tree, id) => Object.fromEntries(tree.siblings(id).map(s => [s.id, s.kind]));
const texts = rows => rows.map(r => [r.before, r.names, r.after].filter(Boolean).join(' '));

test('ett nytt syskon blir syskon med alla syskon, även utan inlagda föräldrar', () => {
  const tree = load(buildTree([['a', 'f'], ['b', 'm'], ['c', 'f'], ['ny', 'm']], [['sibling', 'a', 'b'], ['sibling', 'a', 'c'], ['sibling', 'c', 'ny']]));
  assert.deepEqual(kinds(tree, 'b'), { a: 'syskon', c: 'syskon', ny: 'syskon' });
  assert.deepEqual(kinds(tree, 'ny'), { c: 'syskon', a: 'syskon', b: 'syskon' });
});

test('syskon via både föräldrar och direkt koppling', () => {
  const tree = load(buildTree([['mor', 'f'], ['a', 'f'], ['b', 'm'], ['ny', 'm']], [['parent', 'mor', 'a'], ['parent', 'mor', 'b'], ['sibling', 'a', 'ny']]));
  assert.deepEqual(kinds(tree, 'ny'), { a: 'syskon', b: 'syskon' });
});

test('halvsyskon följer med helsyskon, men inte halvsyskons halvsyskon', () => {
  const tree = load(buildTree([['a', 'f'], ['b', 'm'], ['halv', 'f'], ['halv2', 'm']],
    [['sibling', 'a', 'b'], ['sibling', 'b', 'halv', 'halvsyskon'], ['sibling', 'halv', 'halv2', 'halvsyskon']]));
  assert.deepEqual(kinds(tree, 'a'), { b: 'syskon', halv: 'halvsyskon' });
});

test('förhandsvisning: nytt syskon', () => {
  const tree = load(simpleFamily());
  const rows = texts(previewRelations(tree, { id: 'ny', sex: 'f' }, [['parent', 'far', 'ny', ''], ['parent', 'mor', 'ny', '']], 'jag'));
  assert.deepEqual(rows, [
    'Får Johan Test som far', 'Får mor Test som mor', 'Syster till syster Test, bror Test',
    'Sondotter till farfar Test, farmor Test', 'Brorsdotter till faster Test', 'Kusin till kusin Test',
  ]);
});

test('förhandsvisning: ny hustru som är mor till barnen', () => {
  const tree = load(buildTree([['far', 'm'], ['son', 'm'], ['dotter', 'f'], ['farmor', 'f']], [['parent', 'far', 'son'], ['parent', 'far', 'dotter'], ['parent', 'farmor', 'far']]));
  const rows = texts(previewRelations(tree, { id: 'ny', sex: 'f' },
    [['partner', 'far', 'ny', 'gift'], ['parent', 'ny', 'son', ''], ['parent', 'ny', 'dotter', '']], 'far'));
  assert.deepEqual(rows, ['Mor till son Test, dotter Test', 'Svärdotter till farmor Test']);
});

test('förhandsvisningen ändrar inte trädet, och visar bara det som är nytt för någon som redan finns', () => {
  const data = simpleFamily(), tree = load(data), before = structuredClone(tree.toData());
  assert.deepEqual(previewRelations(tree, tree.person('kusin'), [['partner', 'farfar', 'farmor', 'gift']], 'jag'), []);
  assert.deepEqual(tree.toData(), before);
});

test('släkt via syskon utan inlagda föräldrar', () => {
  const tree = load(buildTree(
    [['anna', 'f'], ['bo', 'm'], ['eva', 'f'], ['boFru', 'f'], ['annasSon', 'm'], ['evasDotter', 'f'], ['annasSonson', 'm'], ['evasDotterson', 'm'], ['styv', 'm'], ['styvsSon', 'm']],
    [['sibling', 'anna', 'bo'], ['sibling', 'bo', 'eva'], ['partner', 'bo', 'boFru', 'gift'], ['parent', 'anna', 'annasSon'], ['parent', 'eva', 'evasDotter'],
      ['parent', 'annasSon', 'annasSonson'], ['parent', 'evasDotter', 'evasDotterson'], ['sibling', 'anna', 'styv', 'styvsyskon'], ['parent', 'styv', 'styvsSon']]));
  const kinship = new Kinship(tree), word = (a, b) => kinship.kinship(a, b)?.term;
  assert.equal(word('anna', 'eva'), 'syster');
  assert.equal(word('anna', 'evasDotter'), 'systerdotter');
  assert.equal(word('evasDotter', 'anna'), 'moster');
  assert.equal(word('annasSon', 'bo'), 'morbror');
  assert.equal(word('annasSon', 'evasDotter'), 'kusin');
  assert.equal(word('annasSonson', 'evasDotterson'), 'tremänning');
  assert.equal(word('annasSon', 'evasDotterson'), 'kusins son');
  assert.equal(word('annasSonson', 'eva'), 'farmors syster');
  assert.equal(word('anna', 'evasDotterson'), 'systers dotterson');
  assert.equal(word('anna', 'boFru'), 'svägerska');
  assert.equal(word('boFru', 'eva'), 'svägerska');
  assert.equal(word('anna', 'styv'), 'styvbror');
  assert.equal(word('anna', 'styvsSon'), undefined);
  assert.deepEqual(kinship.kinship('annasSon', 'evasDotter').path, ['annasSon', 'anna', 'eva', 'evasDotter']);
});
