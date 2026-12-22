// Sökningen: namn, orter, yrken och anteckningar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { searchPersons, whereFound, searchKey } from '../js/search.js';
import { buildTree } from './helpers/trees.js';

function tree() {
  const data = buildTree([
    ['anna', 'f', { first: 'Anna', last: 'Askum', birth: '1880' }],
    ['per', 'm', { first: 'Per', last: 'Ek', birth: '1850', birthPlace: 'Askum' }],
    ['karin', 'f', { first: 'Karin', last: 'Berg', deathPlace: 'Askums socken' }],
    ['olof', 'm', { first: 'Olof', last: 'Holm', homes: [{ id: 'h1', place: 'Askum', from: 'ca 1890', to: '1900' }] }],
    ['lisa', 'f', { first: 'Lisa', last: 'Ek', notes: 'Flyttade till askum som piga.' }],
    ['nils', 'm', { first: 'Nils', last: 'Ek', birthPlace: 'Lund', occupation: 'Smed' }],
  ], []);
  const t = new FamilyTree();
  t.load(data);
  return t;
}

test('en ort hittar alla som har den någonstans, de med namnet först', () => {
  const hits = searchPersons(tree(), 'askum');
  assert.deepEqual(hits.map(h => h.id), ['anna', 'karin', 'lisa', 'olof', 'per']);
  const found = Object.fromEntries(hits.map(h => [h.id, h.found]));
  assert.equal(found.anna, '');
  assert.equal(found.per, 'född i Askum');
  assert.equal(found.karin, 'död i Askums socken');
  assert.equal(found.olof, 'bodde i Askum ca 1890–1900');
  assert.equal(found.lisa, 'i anteckningarna');
});

test('stora och små bokstäver och extra mellanslag spelar ingen roll', () => {
  assert.equal(searchPersons(tree(), '  ASKUM ').length, 5);
  assert.equal(searchKey('Askums   socken'), 'askums socken');
});

test('yrke och namn hittas, och tom sökning ger inget', () => {
  assert.deepEqual(searchPersons(tree(), 'smed').map(h => h.id), ['nils']);
  assert.equal(whereFound(tree().person('nils'), 'smed'), 'Smed');
  assert.deepEqual(searchPersons(tree(), ''), []);
  assert.equal(searchPersons(tree(), 'finns inte').length, 0);
});
