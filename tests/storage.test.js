import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { Storage } from '../js/Storage.js';
import { simpleFamily } from './helpers/trees.js';

const KEY = 'slakttradet-v1';
let saved;   // innehållet i den låtsade webbläsarens localStorage

beforeEach(() => {
  saved = {};
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, writable: true,
    value: { getItem: key => saved[key] ?? null, setItem: (key, value) => { saved[key] = value; } },
  });
  globalThis.window = {};
});
afterEach(() => mock.timers.reset());

function start() {
  const messages = [], counter = { changes: 0 };
  const tree = new FamilyTree({ onSave: (...args) => storage.save(...args) });
  const storage = new Storage(tree, { onChange: () => counter.changes++, onMessage: text => messages.push(text) });
  return { tree, storage, messages, counter };
}

/** En låtsad databas. docs är innehållet, log är alla ändringar i ordning. */
function fakeDatabase(docs = {}) {
  const log = [], listeners = {};
  const db = {
    log, listeners,
    collection: name => ({
      onSnapshot(onData, onError) {
        listeners[name] = { onData, onError };
        onData({ docs: Object.entries(docs[name] || {}).map(([id, data]) => ({ id, data: () => data })) });
      },
    }),
    doc: path => ({
      set: async record => { log.push(['set', path, record]); },
      delete: async () => { log.push(['delete', path]); },
    }),
  };
  window.claude = { use: async () => db };
  return db;
}

test('ett träd som redan är sparat laddas som förut', async () => {
  saved[KEY] = JSON.stringify(simpleFamily());
  const { tree, storage } = start();
  await storage.connect();
  assert.equal(storage.mode, 'local');
  assert.deepEqual(tree.toData(), simpleFamily());
});

test('äldre data utan rels och meta går att ladda', async () => {
  saved[KEY] = '{"persons":{"a":{"id":"a","first":"Anna"}}}';
  const { tree, storage } = start();
  await storage.connect();
  assert.equal(tree.name('a'), 'Anna');
  assert.deepEqual(tree.rels, {});
});

test('trasig eller saknad data ger ett tomt träd', async () => {
  for (const value of [undefined, '{trasig', 'null', '[]']) {
    if (value !== undefined) saved[KEY] = value;
    const { tree, storage, counter } = start();
    await storage.connect();
    assert.deepEqual(tree.toData(), { persons: {}, rels: {}, meta: {} });
    assert.equal(counter.changes, 1);
  }
});

test('varje ändring sparas under samma nyckel och i samma format', async () => {
  const { tree, storage } = start();
  await storage.connect();
  const id = tree.addPerson({ first: 'Anna' });
  assert.deepEqual(Object.keys(saved), [KEY]);
  assert.deepEqual(JSON.parse(saved[KEY]), { persons: { [id]: tree.person(id) }, rels: {}, meta: {} });
  tree.removePerson(id);
  assert.deepEqual(JSON.parse(saved[KEY]), { persons: {}, rels: {}, meta: {} });
});

test('en full eller avstängd localStorage stoppar inte appen', async () => {
  localStorage.setItem = () => { throw new Error('full'); };
  const { tree, storage } = start();
  await storage.connect();
  assert.equal(storage.saveFailed, false);
  assert.equal(tree.name(tree.addPerson({ first: 'Anna' })), 'Anna');
  assert.equal(storage.saveFailed, true);   // då visar sidan en varning
  localStorage.setItem = () => {};
  tree.addPerson({ first: 'Bo' });
  assert.equal(storage.saveFailed, false);
});

test('på claude.ai används databasen i stället för localStorage', async () => {
  const db = fakeDatabase(simpleFamily()), { tree, storage } = start();
  await storage.connect();
  assert.equal(storage.mode, 'db');
  assert.deepEqual(tree.toData(), simpleFamily());
  await Promise.all([tree.write('persons', 'x', { id: 'x' }), tree.write('persons', 'x', null)]);
  assert.deepEqual(db.log, [['set', 'persons/x', { id: 'x' }], ['delete', 'persons/x']]);
  assert.deepEqual(saved, {});
});

test('många poster sparas i omgångar i databasen', async () => {
  const db = fakeDatabase(), { storage, messages } = start();
  await storage.connect();
  await storage.saveAll(Array.from({ length: 20 }, (_, i) => ['persons', { id: 'p' + i }]));
  assert.equal(db.log.length, 20);
  assert.deepEqual(messages, ['Sparar 15 av 20…', 'Sparar 20 av 20…', 'Klart – 20 poster sparade']);
});

test('fel i databasen visas för användaren', async () => {
  const db = fakeDatabase(), { tree, storage, messages } = start();
  await storage.connect();
  db.doc = () => ({ set: async () => { throw new Error('nere'); } });
  await tree.write('persons', 'x', { id: 'x' });
  db.listeners.persons.onError();
  assert.deepEqual(messages, ['Kunde inte spara – kontrollera anslutningen', 'Kunde inte läsa det sparade trädet']);
});

test('localStorage används om databasen saknas eller inte svarar inom tio sekunder', async () => {
  saved[KEY] = JSON.stringify(simpleFamily());
  for (const use of [async () => null, async () => { throw new Error('nej'); }]) {
    window.claude = { use };
    const { tree, storage } = start();
    await storage.connect();
    assert.equal(storage.mode, 'local');
    assert.equal(tree.name('farmor'), 'farmor Test');
  }
  mock.timers.enable({ apis: ['setTimeout'] });
  window.claude = { use: () => new Promise(() => {}) };
  const { storage } = start();
  storage.connect();
  mock.timers.tick(9999);
  assert.equal(storage.mode, 'loading');
  mock.timers.tick(1);
  assert.equal(storage.mode, 'local');
});

test('databasen på claude.ai: boenden, platser och resans inställningar sparas och laddas som andra poster', async () => {
  const place = { id: 'plats-malmö', name: 'Malmö', lat: 55.6, lon: 13, area: 'Skåne', from: 'lista' };
  const resa = { id: 'resa', root: 'a', chapters: { 'move|malmö|1920': { title: 'Till Malmö' } } };
  const db = fakeDatabase({
    persons: { a: { id: 'a', first: 'Anna', homes: [{ id: 'h1', place: 'Malmö', from: '1920', to: '' }] } },
    meta: { 'plats-malmö': place, resa },
  });
  const { tree, storage } = start();
  await storage.connect();
  assert.equal(storage.mode, 'db');
  assert.deepEqual(tree.meta.resa, resa);
  assert.equal(tree.person('a').homes[0].place, 'Malmö');
  await tree.write('meta', 'resa', { ...resa, chapters: {} });
  await tree.write('meta', 'plats-lund', { ...place, id: 'plats-lund', name: 'Lund' });
  assert.deepEqual(db.log.map(([action, path]) => [action, path]), [['set', 'meta/resa'], ['set', 'meta/plats-lund']]);
  // Sökvägarna har bara bokstäver, siffror och bindestreck efter samlingen.
  assert.ok(db.log.every(([, path]) => /^meta\/[\p{L}\p{N}-]+$/u.test(path)));
});
