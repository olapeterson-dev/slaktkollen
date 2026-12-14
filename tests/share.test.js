import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { Storage } from '../js/Storage.js';
import { createShareLink, isShareLink, readShareLink } from '../js/shareLink.js';
import { createApp } from './helpers/app.js';
import { allTrees, buildTree, simpleFamily } from './helpers/trees.js';

const PAGE = 'https://example.org/slaktkollen/';
const linkTo = (data, name = '') => {
  const tree = new FamilyTree();
  tree.load(data);
  return createShareLink(tree, name, PAGE + '#gammalt');
};
const hashOf = link => new URL(link).hash;

/** En länk med valfritt innehåll, som någon annan kan ha gjort. */
async function linkWith(data) {
  const packed = await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
  return '#t1=' + Buffer.from(packed).toString('base64url');
}

test('trädet ser likadant ut hos den som öppnar länken', async () => {
  // Kort och linjer jämförs utan id:n, eftersom personerna får nya.
  const drawn = data => {
    const { lines, cards } = createApp(data).draw(null);
    return [lines, cards.replace(/data-go="[^"]*"/g, '')];
  };
  for (const [name, data] of allTrees()) {
    if (!Object.keys(data.persons).length) continue;
    const link = await linkTo(data, 'Släkten Å & Ö');
    assert.match(link, /^https:\/\/example\.org\/slaktkollen\/#t1=[\w-]+$/);
    const shared = await readShareLink(hashOf(link));
    assert.equal(shared.name, 'Släkten Å & Ö');
    assert.deepEqual(drawn(shared.tree), drawn(data), name);
  }
});

test('alla uppgifter följer med', async () => {
  const extra = { call: 'Å', birthName: 'Ö', birth: 'ca 1900', birthPlace: 'Lund', death: '1950', deathPlace: 'Ystad', occupation: 'Bonde', notes: 'rad 1\nrad <2>', ord: 10 };
  const { tree } = await readShareLink(hashOf(await linkTo(buildTree([['a', 'x', extra]], [], 'a'))));
  const [person] = Object.values(tree.persons);
  assert.deepEqual({ ...extra, ...person }, person);
  assert.deepEqual([person.ord, person.sex, tree.meta.settings.home], [10, 'x', person.id]);
});

test('trasiga och avklippta länkar ger fel', async () => {
  const hash = hashOf(await linkTo(simpleFamily()));
  for (const broken of [hash.slice(0, -20), '#t1=', '#t1=%%%', await linkWith({}), await linkWith({ persons: [], rels: [] })]) {
    await assert.rejects(readShareLink(broken));
  }
  assert.ok(isShareLink(hash));
  assert.ok(!isShareLink('') && !isShareLink('#annat'));
});

test('konstigt innehåll i en länk rensas bort', async () => {
  const { tree } = await readShareLink(await linkWith({
    home: 99, persons: [['A', '', '', '', '" onclick="x'], ['B']],
    rels: [[0, 0, 1, ''], [0, 1, 0, ''], [0, 0, 7, ''], [9, 0, 1, ''], [0, 0, 0, '']],
  }));
  assert.equal(Object.values(tree.persons)[0].sex, '');
  assert.equal(Object.keys(tree.rels).length, 1);   // ingen blir sin egen förfader
  assert.deepEqual(tree.meta, {});
});

test('ett delat träd sparas inte förrän man väljer det', async () => {
  const saved = {};
  globalThis.window = {};
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, writable: true, value: { getItem: key => saved[key] ?? null, setItem: (key, value) => { saved[key] = value; } },
  });
  const tree = new FamilyTree({ onSave: (...args) => storage.save(...args) });
  const storage = new Storage(tree, { onChange() {}, onMessage() {}, getKey: () => 'nyckel' });
  storage.showShared(simpleFamily());
  tree.addPerson({ first: 'Ny' });
  await storage.saveAll([['persons', { id: 'x' }]]);
  assert.deepEqual(saved, {});
  storage.keepShared();
  assert.equal(Object.keys(JSON.parse(saved.nyckel).persons).length, 12);
});
