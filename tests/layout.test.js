import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from './helpers/app.js';
import { allTrees, bigFamily, reorderedFamily, simpleFamily } from './helpers/trees.js';
import { segments, crossings, overlaps, throughCards } from './helpers/lines.js';
import { CARD_WIDTH, CARD_HEIGHT, COUPLE_GAP, LINE_SPACING } from '../js/Layout.js';

const positions = tree => createApp(tree).layout().pos;
/** Namnen på en rad i trädet, från vänster till höger. */
const row = (pos, id) => Object.keys(pos).filter(i => pos[i].y === pos[id].y).sort((a, b) => pos[a].x - pos[b].x);
/** Ett riktigt släktträd med 99 personer, utan namn och andra uppgifter. Födelseåren är påhittade men i rätt ordning. */
const largeFamily = () => JSON.parse(readFileSync(new URL('./fixtures/stor-slakt.json', import.meta.url), 'utf8'));
const testTrees = () => [...allTrees(), ['stort riktigt träd', largeFamily()]];

test('alla personer får en plats och inga kort överlappar', () => {
  for (const [name, tree] of testTrees()) {
    const pos = positions(tree), ids = Object.keys(pos);
    assert.equal(ids.length, Object.keys(tree.persons).length, name);
    ids.forEach((a, i) => ids.slice(i + 1).forEach(b => {
      const apart = Math.abs(pos[a].x - pos[b].x) >= CARD_WIDTH - 1e-6 || Math.abs(pos[a].y - pos[b].y) >= CARD_HEIGHT;
      assert.ok(apart, `${name}: ${a} och ${b} överlappar`);
      assert.ok(Number.isFinite(pos[a].x) && Number.isFinite(pos[a].y), `${name}: ${a} saknar plats`);
    }));
  }
});

test('gifta par står bredvid varandra', () => {
  for (const tree of [simpleFamily(), bigFamily(), largeFamily()]) {
    const pos = positions(tree);
    for (const r of Object.values(tree.rels).filter(r => r.type === 'partner' && r.label === 'gift')) {
      assert.equal(pos[r.a].y, pos[r.b].y, `${r.a} och ${r.b} ska stå på samma rad`);
      assert.ok(Math.abs(Math.abs(pos[r.a].x - pos[r.b].x) - CARD_WIDTH - COUPLE_GAP) < 1e-6, `${r.a} och ${r.b} ska stå intill varandra`);
    }
  }
});

test('syskon står ihop, med bara partner emellan', () => {
  for (const [tree, groups] of [[simpleFamily(), [['jag', 'syster', 'bror'], ['far', 'faster']]], [largeFamily(), null]]) {
    const app = createApp(tree), pos = app.layout().pos;
    // I det stora trädet: alla som har samma föräldrar.
    const sets = groups || Object.values(Object.keys(tree.persons).reduce((all, id) => {
      const key = Object.values(tree.rels).filter(r => r.type === 'parent' && r.b === id).map(r => r.a).sort().join('|');
      if (key) (all[key] ||= []).push(id);
      return all;
    }, {}));
    for (const group of sets) {
      const line = row(pos, group[0]), places = group.map(i => line.indexOf(i));
      const between = line.slice(Math.min(...places), Math.max(...places) + 1).filter(i => !group.includes(i));
      for (const id of between) assert.ok(app.partners(id).some(p => group.includes(p.id)), `${id} står mellan syskonen ${group}`);
    }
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

test('föräldrar står ovanför sina barn, och syskon och partner på samma höjd', () => {
  for (const [name, tree] of [['enkel', simpleFamily()], ['stor', bigFamily()], ['riktig', largeFamily()]]) {
    const pos = positions(tree), app = createApp(tree);
    for (const r of Object.values(tree.rels).filter(r => r.type === 'parent')) assert.ok(pos[r.a].y < pos[r.b].y, `${name}: ${r.a} över ${r.b}`);
    for (const id of Object.keys(pos)) {
      for (const s of app.siblings(id)) assert.equal(pos[s.id].y, pos[id].y, `${name}: syskonen ${id} och ${s.id}`);
      for (const p of app.partners(id)) assert.equal(pos[p.id].y, pos[id].y, `${name}: partnerna ${id} och ${p.id}`);
    }
  }
});

test('inga linjer går genom kort, och linjer från olika familjer ligger aldrig ovanpå varandra', () => {
  for (const [name, tree] of testTrees()) {
    const app = createApp(tree), { pos } = app.layout(), list = segments(app.draw(null).lines);
    const through = throughCards(list, pos);
    assert.equal(through.length, 0, `${name}: en linje går genom ${through[0]?.[1]}`);
    const both = overlaps(list);
    assert.equal(both.length, 0, `${name}: linjer ligger ovanpå varandra: ${JSON.stringify(both[0])}`);
  }
});

test('barnlinjer som överlappar i sidled har minst 16 px mellan sig', () => {
  for (const [name, tree] of testTrees()) {
    const app = createApp(tree);
    app.layout();
    const routes = app.routes().filter(r => r.direct);
    routes.forEach((a, i) => routes.slice(i + 1).forEach(b => {
      if (a.row !== b.row || a.x1 > b.x2 + LINE_SPACING || b.x1 > a.x2 + LINE_SPACING) return;
      assert.ok(Math.abs(a.barY - b.barY) >= LINE_SPACING - 1e-6, `${name}: barnlinjerna till ${a.kids} och ${b.kids} ligger för nära`);
    }));
  }
});

test('det riktiga trädet har nästan inga korsningar, och de som finns ritas med en båge', () => {
  const app = createApp(largeFamily()), { lines } = app.draw(null);
  const count = crossings(segments(lines));
  // Före den nya layouten: 32 korsningar. En går inte att undvika med partner intill varandra.
  assert.ok(count <= 2, `${count} korsningar`);
  assert.equal((lines.match(/A5 5/g) || []).length, count, 'varje korsning ska ha en båge');
});

test('par från två släkter står ytterst bland sina syskon, vända mot varandra, och linjen till barnen går inte förbi kusiner', () => {
  const tree = largeFamily(), app = createApp(tree), { pos } = app.layout();
  const parentsOf = id => Object.values(tree.rels).filter(r => r.type === 'parent' && r.b === id).map(r => r.a);
  let checked = 0;
  for (const child of Object.keys(pos)) {
    const parents = parentsOf(child);
    if (parents.length !== 2 || !parents.every(p => parentsOf(p).length)) continue;
    const [a, b] = parents.sort((p, q) => pos[p].x - pos[q].x);
    for (const s of app.siblings(a)) assert.ok(pos[s.id].x < pos[a].x, `${s.id} ska stå till vänster om ${a}`);
    for (const s of app.siblings(b)) assert.ok(pos[s.id].x > pos[b].x, `${s.id} ska stå till höger om ${b}`);
    // Linjen till barnet går inte förbi några kusiner.
    const center = id => pos[id].x + CARD_WIDTH / 2;
    const from = (center(a) + center(b)) / 2, to = center(child);
    const cousins = [...app.siblings(a), ...app.siblings(b)].flatMap(s => app.children(s.id));
    for (const c of cousins.filter(c => pos[c].y === pos[child].y)) {
      assert.ok(center(c) < Math.min(from, to) || center(c) > Math.max(from, to), `linjen till ${child} går förbi kusinen ${c}`);
    }
    checked++;
  }
  assert.ok(checked >= 5, 'trädet ska ha flera par från olika släkter');
});

test('en gren håller sin egen yta: inga andra kort mellan grenens kort', () => {
  const tree = largeFamily(), app = createApp(tree), { pos } = app.layout();
  const kids = id => Object.values(tree.rels).filter(r => r.type === 'parent' && r.a === id).map(r => r.b);
  const parentsOf = id => Object.values(tree.rels).filter(r => r.type === 'parent' && r.b === id).map(r => r.a);
  for (const top of Object.keys(pos)) {
    const below = kids(top);
    // Bara grenar som inte är ingifta i en annan släkt längre ner.
    // Partner räknas här som de man är gift med eller har barn med.
    const partnersOf = id => [...new Set([...app.partners(id).map(p => p.id), ...kids(id).flatMap(parentsOf)])].filter(p => p !== id);
    if (!below.length || below.some(k => partnersOf(k).some(p => parentsOf(p).length))) continue;
    const branch = [top, ...partnersOf(top), ...below, ...below.flatMap(partnersOf)];
    const left = Math.min(...branch.map(i => pos[i].x)), right = Math.max(...branch.map(i => pos[i].x + CARD_WIDTH));
    const rows = new Set(branch.map(i => pos[i].y));
    for (const [id, p] of Object.entries(pos)) {
      if (branch.includes(id) || !rows.has(p.y) || p.y === pos[top].y) continue;
      assert.ok(p.x + CARD_WIDTH <= left || p.x >= right, `${id} står i grenen under ${top}`);
    }
  }
});
