import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './helpers/app.js';
import { createOriginal } from './helpers/original.js';
import { allTrees, bigFamily, reorderedFamily, simpleFamily } from './helpers/trees.js';

const CARD_WIDTH = 170, CARD_HEIGHT = 86, COUPLE_GAP = 72;
const positions = tree => createApp(tree).layout().pos;
/** Namnen på en rad i trädet, från vänster till höger. */
const row = (pos, id) => Object.keys(pos).filter(i => pos[i].y === pos[id].y).sort((a, b) => pos[a].x - pos[b].x);

test('alla personer får en plats och inga kort överlappar', () => {
  for (const [name, tree] of allTrees()) {
    const pos = positions(tree), ids = Object.keys(pos);
    assert.equal(ids.length, Object.keys(tree.persons).length, name);
    ids.forEach((a, i) => ids.slice(i + 1).forEach(b => {
      const apart = Math.abs(pos[a].x - pos[b].x) >= CARD_WIDTH - 1e-6 || Math.abs(pos[a].y - pos[b].y) >= CARD_HEIGHT;
      assert.ok(apart, `${name}: ${a} och ${b} överlappar`);
    }));
  }
});

test('gifta par står bredvid varandra', () => {
  for (const tree of [simpleFamily(), bigFamily()]) {
    const pos = positions(tree);
    for (const r of Object.values(tree.rels).filter(r => r.type === 'partner' && r.label === 'gift')) {
      assert.equal(pos[r.a].y, pos[r.b].y, `${r.a} och ${r.b} ska stå på samma rad`);
      assert.ok(Math.abs(Math.abs(pos[r.a].x - pos[r.b].x) - CARD_WIDTH - COUPLE_GAP) < 1e-6, `${r.a} och ${r.b} ska stå intill varandra`);
    }
  }
});

test('syskon står ihop, med bara partner emellan', () => {
  const tree = simpleFamily(), pos = positions(tree);
  for (const group of [['jag', 'syster', 'bror'], ['far', 'faster']]) {
    const line = row(pos, group[0]), places = group.map(i => line.indexOf(i));
    const between = line.slice(Math.min(...places), Math.max(...places) + 1).filter(i => !group.includes(i));
    const partners = createApp(tree);
    for (const id of between) assert.ok(partners.partners(id).some(p => group.includes(p.id)), `${id} står mellan syskonen ${group}`);
  }
});

test('syskon står i åldersordning', () => {
  const line = row(positions(simpleFamily()), 'jag');
  assert.deepEqual(line.filter(i => ['jag', 'syster', 'bror'].includes(i)), ['jag', 'syster', 'bror']);
});

test('användarens egen syskonordning gäller före åldern', () => {
  const line = row(positions(reorderedFamily()), 'jag');
  assert.deepEqual(line.filter(i => ['jag', 'syster', 'bror'].includes(i)), ['bror', 'jag', 'syster']);
});

test('föräldrar står ovanför sina barn', () => {
  for (const tree of [simpleFamily(), bigFamily()]) {
    const pos = positions(tree);
    for (const r of Object.values(tree.rels).filter(r => r.type === 'parent')) assert.ok(pos[r.a].y < pos[r.b].y, `${r.a} över ${r.b}`);
  }
});

test('positionerna är exakt samma som i originalet', () => {
  for (const [name, tree] of allTrees()) assert.deepEqual(createApp(tree).layout(), createOriginal(tree).layout(), name);
});
