import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './helpers/app.js';
import { bigFamily, buildTree } from './helpers/trees.js';

test('den valda personens närmaste markeras och resten tonas ner', () => {
  const { cards, lines } = createApp(bigFamily()).draw('far');
  const marks = id => cards.match(new RegExp(`class="card [^"]*" data-go="${id}"`))[0];
  for (const near of ['farfar', 'farmor', 'mor', 'farsNya', 'jag', 'syster', 'halvbror']) assert.match(marks(near), / near"/, near);
  for (const far of ['morfar', 'kusin', 'son']) assert.match(marks(far), / lo"/, far);
  assert.match(marks('far'), / sel"/);
  assert.ok(lines.includes(' hi"') && lines.includes(' lo"'));
});

test('barnlinjerna får olika färger', () => {
  const { lines } = createApp(bigFamily()).draw(null);
  assert.ok(new Set(lines.match(/ c\d"/g)).size >= 3);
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
