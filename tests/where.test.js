// Utforska fritt: var alla bodde ett visst år, och vad som är okänt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { savedPlace, placeRecord } from '../js/journey/places.js';
import { aliveIn, lifePath, movesIn, placesAt } from '../js/journey/where.js';
import { buildTree } from './helpers/trees.js';

const home = (place, from, to = '', extra = {}) => ({ id: place + from, place, from, to, ...extra });

function family() {
  const data = buildTree([
    ['far', 'm', { last: 'Berg', birth: '1890', death: '1960', homes: [home('Lund', '1890', '1920'), home('Malmö', '1920', '', { move: 'f1', occupation: 'smed' })] }],
    ['mor', 'f', { last: 'Berg', birth: '1892', death: '1970', homes: [home('Lund', '1912', '1920'), home('Malmö', '1920', '', { move: 'f1' })] }],
    ['son', 'm', { last: 'Berg', birth: '1915', death: '1990', homes: [home('Lund', '1915', '1920'), home('Malmö', '1920', '1938', { move: 'f1' }), home('Narnia', '1938')] }],
    ['moster', 'f', { last: 'Ek', birth: '1895', death: '1980' }],
    ['okand', 'f', { last: 'Ek' }],
  ], [['partner', 'far', 'mor', 'gift'], ['parent', 'far', 'son'], ['parent', 'mor', 'son']]);
  for (const [name, lat, lon] of [['Lund', 55.7, 13.19], ['Malmö', 55.6, 13.0]]) data.meta[placeRecord(name, { lat, lon }).id] = placeRecord(name, { lat, lon });
  const tree = new FamilyTree();
  tree.load(data);
  return { tree, place: name => savedPlace(tree, name) };
}

const summary = result => result.places.map(p => [p.name, p.residents.map(r => r.person.id).sort()]);

test('kartan visar var alla bodde det valda året, flest först', () => {
  const { tree, place } = family();
  assert.deepEqual(summary(placesAt(tree, 1916, place)), [['Lund', ['far', 'mor', 'son']]]);
  assert.deepEqual(summary(placesAt(tree, 1925, place)), [['Malmö', ['far', 'mor', 'son']]]);
  // Före födelsen bor man ingenstans.
  assert.deepEqual(summary(placesAt(tree, 1891, place)), [['Lund', ['far']]]);
});

test('den som levde men inte har något känt boende räknas som okänd, och gissas inte fram', () => {
  const { tree, place } = family();
  const result = placesAt(tree, 1900, place);
  assert.deepEqual(result.unknown.map(p => p.id), ['mor', 'moster']);   // mor flyttade till Lund först 1912
  // Personen utan födelseår vet man inget om, så hon räknas inte alls.
  assert.ok(!result.unknown.some(p => p.id === 'okand'));
  // Efter döden räknas ingen.
  assert.ok(!placesAt(tree, 1985, place).unknown.some(p => p.id === 'moster'));
});

test('en plats som inte finns på kartan visas inte, men räknas', () => {
  const { tree, place } = family();
  const result = placesAt(tree, 1950, place);
  assert.deepEqual(result.unplaced.map(entry => entry.person.id), ['son']);
  assert.ok(!result.places.some(p => p.name === 'Narnia'));
});

test('ett boende utan slutår antas fortsätta, men är inte säkert', () => {
  const { tree, place } = family();
  const malmo = placesAt(tree, 1950, place).places.find(p => p.name === 'Malmö');
  assert.ok(malmo.residents.every(r => r.certain === false));
  const lund = placesAt(tree, 1916, place).places[0];
  assert.ok(lund.residents.every(r => r.certain === true));
});

test('en gren kan visas för sig', () => {
  const { tree, place } = family();
  const onlySon = placesAt(tree, 1925, place, id => id === 'son');
  assert.deepEqual(summary(onlySon), [['Malmö', ['son']]]);
  assert.deepEqual(placesAt(tree, 1900, place, id => id === 'son').unknown, []);
});

test('flyttarna ett visst år: familjen som flyttade ihop är en flytt', () => {
  const { tree } = family();
  const moves = movesIn(tree, 1920);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].to, 'Malmö');
  assert.deepEqual(moves[0].legs.map(leg => [leg.from, leg.persons.length]), [['Lund', 3]]);
  assert.equal(movesIn(tree, 1920, id => id === 'moster').length, 0);
  assert.equal(movesIn(tree, 1921).length, 0);
});

test('vägen genom livet tar bara med platser på kartan', () => {
  const { tree, place } = family();
  assert.deepEqual(lifePath(tree.person('son'), place).map(h => h.place), ['Lund', 'Malmö']);
});

test('levande: med dödsår till dödsåret, utan dödsår högst 110 år', () => {
  assert.equal(aliveIn({ birth: '1900', death: '1950' }, 1950), true);
  assert.equal(aliveIn({ birth: '1900', death: '1950' }, 1951), false);
  assert.equal(aliveIn({ birth: '1900' }, 2009), true);
  assert.equal(aliveIn({ birth: '1900' }, 2010), false);
  assert.equal(aliveIn({}, 1950), false);
});
