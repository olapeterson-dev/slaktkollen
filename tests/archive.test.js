import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { Storage } from '../js/Storage.js';
import { TreeArchive } from '../js/TreeArchive.js';
import { simpleFamily } from './helpers/trees.js';

const KEY = 'slakttradet-v1';
let saved;
beforeEach(() => {
  saved = {};
  globalThis.window = {};
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, writable: true,
    value: {
      getItem: key => saved[key] ?? null, setItem: (key, value) => { saved[key] = value; }, removeItem: key => { delete saved[key]; },
    },
  });
});

async function start() {
  const archive = new TreeArchive();
  const tree = new FamilyTree({ onSave: (...args) => storage.save(...args) });
  const storage = new Storage(tree, { onChange() {}, onMessage() {}, getKey: () => archive.keyOf(archive.active) });
  await storage.connect();
  return { archive, tree, storage };
}

test('trädet man redan har öppnas som förut och ligger kvar på samma plats', async () => {
  saved[KEY] = JSON.stringify(simpleFamily());
  const { archive, tree } = await start();
  assert.deepEqual(tree.toData(), simpleFamily());
  assert.equal(archive.trees.length, 1);
  assert.deepEqual(Object.keys(saved), [KEY]);
});

test('ändringar i ett nytt träd påverkar inte det första', async () => {
  saved[KEY] = JSON.stringify(simpleFamily());
  const { archive, tree, storage } = await start(), before = saved[KEY];
  const id = archive.create('  Mammas   släkt ');
  archive.open(id);
  storage.openTree();
  assert.deepEqual(tree.toData(), { persons: {}, rels: {}, meta: {} });
  tree.addPerson({ first: 'Anna' });
  assert.equal(saved[KEY], before);
  assert.equal(archive.countPersons(id), 1);

  // Samma träd är öppet när sidan laddas om
  const again = await start();
  assert.equal(again.archive.activeName, 'Mammas släkt');
  assert.equal(Object.keys(again.tree.persons).length, 1);
  again.archive.open('main');
  again.storage.openTree();
  assert.deepEqual(again.tree.toData(), simpleFamily());
});

test('byta namn, ta bort och ångra', () => {
  saved[KEY] = JSON.stringify(simpleFamily());
  const archive = new TreeArchive(), id = archive.create('');
  assert.equal(archive.find(id).name, 'Träd 2');
  archive.rename(id, ' ');
  assert.equal(archive.find(id).name, 'Träd 2');
  archive.rename('main', 'Pappas');
  archive.open(id);
  const removed = archive.remove('main');
  assert.equal(KEY in saved, false);
  assert.deepEqual(new TreeArchive().trees.map(t => t.name), ['Träd 2']);
  archive.restore(removed);
  assert.deepEqual(JSON.parse(saved[KEY]), simpleFamily());
  assert.deepEqual(new TreeArchive().trees.map(t => t.name), ['Pappas', 'Träd 2']);
});

test('träd som skapats i en annan flik försvinner inte', () => {
  const one = new TreeArchive(), two = new TreeArchive();
  one.create('Ett');
  two.create('Två');
  assert.deepEqual(new TreeArchive().trees.map(t => t.name), ['Mitt träd', 'Ett', 'Två']);
});

test('trasig lista eller full lagring stoppar inte appen', () => {
  saved['slakttradet-lista'] = '{trasig';
  const archive = new TreeArchive();
  assert.equal(archive.active, 'main');
  localStorage.setItem = () => { throw new Error('full'); };
  assert.equal(archive.create('Nytt'), null);
  assert.equal(archive.trees.length, 1);
});
