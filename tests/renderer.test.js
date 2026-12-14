import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './helpers/app.js';
import { createOriginal } from './helpers/original.js';
import { allTrees, bigFamily, buildTree } from './helpers/trees.js';

test('kort och linjer ritas exakt som i originalet, med och utan vald person', () => {
  for (const [name, tree] of allTrees()) {
    const now = createApp(tree), original = createOriginal(tree);
    for (const selected of [null, ...Object.keys(tree.persons)]) {
      assert.deepEqual(now.draw(selected), original.draw(selected), `${name}, vald: ${selected}`);
    }
  }
});

test('varje person får ett kort, och den valda markeras', () => {
  const { cards } = createApp(bigFamily()).draw('farmor');
  assert.equal(cards.match(/<button class="card/g).length, Object.keys(bigFamily().persons).length);
  assert.equal(cards.match(/ sel"/g).length, 1);
  assert.match(cards, /class="card f sel" data-go="farmor"/);
});

test('namn med specialtecken visas som text och inte som HTML', () => {
  const { cards } = createApp(buildTree([['a', 'f', { first: '<b>Anna</b>' }]], [])).draw(null);
  assert.ok(cards.includes('&lt;b&gt;Anna&lt;/b&gt;'));
});
