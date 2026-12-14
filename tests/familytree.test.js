import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree, born, years } from '../js/FamilyTree.js';
import { simpleFamily } from './helpers/trees.js';

/** Ett träd som minns vad det har sparat och vilka varningar det har gett. */
function createTree() {
  const saved = [], warnings = [];
  const tree = new FamilyTree({ onSave: (...args) => saved.push(args), onWarning: text => warnings.push(text) });
  tree.load(simpleFamily());
  return { tree, saved, warnings };
}

test('en ny person får alla fält och sparas', () => {
  const { tree, saved } = createTree(), id = tree.addPerson({ first: 'Ny', last: 'Person' });
  assert.equal(tree.name(id), 'Ny Person');
  assert.deepEqual(Object.keys(tree.person(id)),
    ['id', 'first', 'last', 'sex', 'birth', 'birthPlace', 'death', 'deathPlace', 'notes', 'created']);
  assert.deepEqual(saved, [['persons', id, tree.person(id)]]);
});

test('samma koppling läggs bara till en gång, även åt andra hållet', () => {
  const { tree, saved } = createTree();
  tree.addRel('partner', 'farmor', 'farfar', 'gift');
  tree.addRel('parent', 'far', 'jag', '');
  assert.equal(saved.length, 0);
});

test('varning när någon skulle bli förälder till sin egen förfader', () => {
  const { tree, saved, warnings } = createTree();
  tree.addRel('parent', 'jag', 'farfar', '');
  assert.deepEqual(warnings, ['jag Test kan inte vara förälder till sin egen förfader']);
  assert.equal(saved.length, 0);
});

test('parentProblem säger varför någon inte kan bli förälder', () => {
  const { tree } = createTree();
  assert.equal(tree.parentProblem('jag', 'farfar'), 'jag Test kan inte vara förälder till sin egen förfader');
  assert.equal(tree.parentProblem('jag', 'jag'), 'jag Test kan inte vara förälder till sig själv');
  assert.equal(tree.parentProblem('farfar', 'jag'), null);
});

test('när en person tas bort försvinner också kopplingarna', () => {
  const { tree } = createTree();
  tree.removePerson('far');
  assert.equal(tree.person('far'), undefined);
  assert.ok(!Object.values(tree.rels).some(r => r.a === 'far' || r.b === 'far'));
});

test('det sparade formatet är oförändrat', () => {
  const { tree } = createTree();
  assert.deepEqual(tree.toData(), simpleFamily());
  assert.deepEqual(Object.keys(tree.toData()), ['persons', 'rels', 'meta']);
});

test('levnadsår och efternamn vid födseln', () => {
  assert.equal(years({ birth: '1925-03-02', death: '2001' }), '1925–2001');
  assert.equal(years({ birth: 'ca 1954' }), 'f. 1954');
  assert.equal(years({ death: '1970' }), 'd. 1970');
  assert.equal(years({}), '');
  assert.equal(born({ last: 'Holm', birthName: 'Berg' }), 'Berg');
  assert.equal(born({ last: 'Berg', birthName: 'berg ' }), '');
});
