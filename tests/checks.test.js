import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { BackupReminder } from '../js/BackupReminder.js';
import { dateProblems, findDuplicate, newDateProblems, yearRange } from '../js/checks.js';
import { allTrees, bigFamily, buildTree, simpleFamily } from './helpers/trees.js';

function load(data) {
  const tree = new FamilyTree();
  tree.load(structuredClone(data));
  return tree;
}

/* ---------- årtal ---------- */

test('årtal kan vara ungefärliga', () => {
  assert.deepEqual(yearRange('1952-04-18'), { min: 1952, max: 1952 });
  assert.deepEqual(yearRange('ca 1952'), { min: 1947, max: 1957 });
  assert.deepEqual(yearRange('före 1952'), { min: -Infinity, max: 1952 });
  assert.deepEqual(yearRange('efter 1952'), { min: 1952, max: Infinity });
  assert.deepEqual(yearRange('1950-talet'), { min: 1950, max: 1959 });
  assert.deepEqual(yearRange('1800-talet'), { min: 1800, max: 1899 });
  assert.deepEqual(yearRange('BET 1950 AND 1955'), { min: 1950, max: 1955 });
  assert.deepEqual(yearRange('19520418'), { min: 1952, max: 1952 });
  assert.equal(yearRange('okänt'), null);
  assert.equal(yearRange(undefined), null);
});

test('konstiga årtal för en person', () => {
  const problems = fields => dateProblems(load(buildTree([['a', 'f', fields]], [])), 'a');
  assert.deepEqual(problems({ birth: '1950', death: '1940' }), ['a Test dog före sin egen födelse']);
  assert.deepEqual(problems({ birth: '1950-05-02', death: '1950-05-01' }), ['a Test dog före sin egen födelse']);
  assert.deepEqual(problems({ birth: '1800', death: '1950' }), ['a Test blev mer än 120 år']);
  assert.deepEqual(problems({ birth: '1952-02-31' }), ['a Tests födelsedatum 1952-02-31 finns inte']);
  assert.deepEqual(problems({ death: '1952-13' }), ['a Tests dödsdatum 1952-13 finns inte']);
  assert.deepEqual(problems({ birth: '3000' }), ['a Test är född i framtiden']);
  for (const fields of [{}, { birth: '1950', death: '1950' }, { birth: 'ca 1952', death: '1950' }, { birth: '1900', death: 'efter 1920' }, { birth: '2000-02-29' }]) {
    assert.deepEqual(problems(fields), []);
  }
});

test('konstiga årtal mellan förälder och barn', () => {
  const problems = (parent, birth, sex = 'f', label = '') =>
    dateProblems(load(buildTree([['p', sex, parent], ['b', 'm', { birth }]], [['parent', 'p', 'b', label]])), 'b');
  assert.deepEqual(problems({ birth: '1980' }, '1950'), ['p Test är född efter sitt barn b Test']);
  assert.deepEqual(problems({ birth: '1945' }, '1950'), ['p Test var yngre än 12 år när b Test föddes']);
  assert.deepEqual(problems({ birth: '1850' }, '1950'), ['p Test var äldre än 60 år när b Test föddes']);
  assert.deepEqual(problems({ death: '1949' }, '1950'), ['p Test dog innan b Test föddes']);
  assert.deepEqual(problems({ death: '1949' }, '1950', 'm'), []);   // fadern dog under graviditeten
  assert.deepEqual(problems({ birth: '1980' }, '1950', 'f', 'styv'), []);
  assert.deepEqual(problems({ birth: '1920' }, '1950'), []);
});

test('vanliga träd ger inga varningar', () => {
  for (const data of [bigFamily(), simpleFamily()]) {
    const tree = load(data);
    for (const id of Object.keys(tree.persons)) assert.deepEqual(dateProblems(tree, id), [], id);
  }
});

test('bara nya problem tas upp när man sparar', () => {
  const tree = load(buildTree([['a', 'f', { birth: '1950', death: '1940' }], ['b', 'm', { birth: '1930' }]], []));
  assert.deepEqual(newDateProblems(tree, { ...tree.person('a'), notes: 'ny text' }), []);
  assert.deepEqual(newDateProblems(tree, { id: 'ny', first: 'Ny', sex: 'm', birth: '1990' }, [['parent', 'ny', 'b', '']]), ['Ny är född efter sitt barn b Test']);
  assert.equal(Object.keys(tree.persons).length, 2);
});

/* ---------- dubbletter ---------- */

test('hittar personer som redan finns', () => {
  const tree = load(buildTree([
    ['a', 'f', { first: 'Anna Maria', call: 'Anna', last: 'Holm', birthName: 'Berg', birth: '1950-01-02' }],
    ['b', 'm', { first: 'Bo', last: 'Holm' }],
  ], []));
  const find = (first, last, birth, isPossible) => findDuplicate(tree, { first, last, birth }, isPossible);
  assert.equal(find('anna', 'HOLM', '1950'), 'a');
  assert.equal(find('Anna Maria', 'Berg', ''), 'a');
  assert.equal(find('Anna', 'Holm', '1951'), null);
  assert.equal(find('Anna', '', ''), null);
  assert.equal(find('Bo', 'Holm', '1980'), 'b');
  assert.equal(find('Bo', 'Holm', '1980', id => id !== 'b'), null);
});

test('bara uppgifter som saknas fylls i', () => {
  const tree = load(buildTree([['a', 'f', { birth: '1950' }]], []));
  const person = tree.filledIn('a', { birth: '1951', birthPlace: 'Lund', call: '' });
  assert.deepEqual([person.id, person.birth, person.birthPlace], ['a', '1950', 'Lund']);
  assert.equal(tree.person('a').birthPlace, '');
});

/* ---------- ångra ---------- */

test('ångra ger tillbaka exakt samma träd, i samma ordning', () => {
  for (const [name, data] of allTrees()) {
    const tree = load(data), [someone] = Object.keys(tree.persons);
    for (const change of [() => tree.removePerson(someone), () => tree.clear()]) {
      const before = tree.snapshot();
      change();
      tree.restore(before);
      assert.equal(JSON.stringify(tree.toData()), JSON.stringify(load(data).toData()), name);
    }
  }
});

test('det som lagts till efter borttagningen finns kvar när man ångrar', () => {
  const tree = load(simpleFamily()), before = tree.snapshot();
  tree.removePerson('kusin');
  const id = tree.addPerson({ first: 'Ny' });
  const items = tree.restore(before);
  assert.ok(tree.person(id) && tree.person('kusin'));
  assert.deepEqual(items.map(([collection]) => collection), ['persons', 'rels', 'rels']);
});

/* ---------- påminnelsen ---------- */

const DAY = 24 * 60 * 60 * 1000;
let saved;
beforeEach(() => {
  saved = {};
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, writable: true,
    value: { getItem: key => saved[key] ?? null, setItem: (key, value) => { saved[key] = value; } },
  });
});

test('påminnelsen kommer två veckor efter första ändringen och försvinner när en kopia sparas', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const reminder = new BackupReminder();
  assert.equal(reminder.isKnown, false);
  reminder.treeChanged();
  t.mock.timers.tick(10 * DAY);
  reminder.treeChanged();   // fler ändringar skjuter inte upp påminnelsen
  assert.equal(reminder.isDue, false);
  t.mock.timers.tick(4 * DAY);
  assert.equal(new BackupReminder().isDue, true);   // även när sidan laddas om
  reminder.snooze();
  assert.equal(reminder.isDue, false);
  t.mock.timers.tick(7 * DAY);
  assert.equal(reminder.isDue, true);
  reminder.backupSaved();
  t.mock.timers.tick(100 * DAY);
  assert.equal(new BackupReminder().isDue, false);
  assert.equal(new BackupReminder().isKnown, true);
});

test('avstängd lagring stoppar inte påminnelsen', () => {
  localStorage.getItem = localStorage.setItem = () => { throw new Error('avstängd'); };
  new BackupReminder().treeChanged();
});
