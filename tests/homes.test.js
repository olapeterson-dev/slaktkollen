// Boenden, familjeflyttar och vem som bodde var ett visst år.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { familyChanges, familyName, familyOf, homeAt, homesOf, movesOf, residentsAt, yearText } from '../js/journey/homes.js';
import { dateProblems } from '../js/checks.js';
import { buildTree } from './helpers/trees.js';

const home = (place, from, to = '', extra = {}) => ({ id: place + from, place, from, to, occupation: '', story: '', source: '', ...extra });

/** En familj som flyttar ihop från Lund till Malmö 1920, och en dotter som sedan flyttar till Chicago. */
function movingFamily() {
  const data = buildTree([
    ['far', 'm', { last: 'Berg', birth: '1890', death: '1960', homes: [home('Lund', '1890', '1920'), home('Malmö', '1920', '', { move: 'f1', occupation: 'smed' })] }],
    ['mor', 'f', { last: 'Berg', birth: '1892', homes: [home('Dalby', '1892', '1915'), home('Lund', '1915', '1920'), home('Malmö', '1920', '', { move: 'f1' })] }],
    ['dotter', 'f', { last: 'Berg', birth: '1915', homes: [home('Lund', '1915', '1920'), home('Malmö', '1920', '1938', { move: 'f1' }), home('Chicago', '1938')] }],
    ['granne', 'm', { last: 'Ek', birth: 'ca 1880', birthPlace: 'Ystad', deathPlace: 'Malmö', death: '1950' }],
  ], [['partner', 'far', 'mor', 'gift'], ['parent', 'far', 'dotter'], ['parent', 'mor', 'dotter']]);
  const tree = new FamilyTree();
  tree.load(data);
  return tree;
}

test('boendena kommer i årsordning, och de utan årtal sist', () => {
  const homes = homesOf({ id: 'a', homes: [home('Ystad', ''), home('Malmö', '1930'), home('Lund', 'ca 1920'), { id: 'x', place: '' }] });
  assert.deepEqual(homes.map(h => h.place), ['Lund', 'Malmö', 'Ystad']);
  assert.ok(homes.every(h => h.person === 'a' && h.derived === ''));
});

test('utan boenden används födelse- och dödsort, och inget annat hittas på', () => {
  assert.deepEqual(homesOf({ id: 'a', birth: '1900', birthPlace: 'Ystad', death: '1950', deathPlace: 'Malmö' })
    .map(h => [h.place, h.from, h.derived]), [['Ystad', '1900', 'birth'], ['Malmö', '1950', 'death']]);
  assert.deepEqual(homesOf({ id: 'a', birth: '1900' }), []);
  // Med egna boenden används inte födelseorten, den är ju redan med om den stämmer.
  assert.deepEqual(homesOf({ id: 'a', birthPlace: 'Ystad', homes: [home('Lund', '1900')] }).map(h => h.place), ['Lund']);
});

test('"ca", "före" och "efter" behålls när årtalet visas', () => {
  assert.deepEqual(['ca 1890', 'Ca. 1890', 'före 1902', 'efter 1910', '1952-04-18', '', 'okänt', 'cirka 1700'].map(yearText),
    ['ca 1890', 'ca 1890', 'före 1902', 'efter 1910', '1952', '', '', 'ca 1700']);
});

test('var någon bodde ett visst år', () => {
  const tree = movingFamily(), where = (id, year) => homeAt(tree.person(id), year);
  assert.equal(where('far', 1889), null);                         // inte född än
  assert.deepEqual([where('far', 1900).home.place, where('far', 1900).certain], ['Lund', true]);
  assert.deepEqual([where('far', 1920).home.place, where('far', 1920).certain], ['Malmö', true]);   // flyttåret räknas till nya stället
  assert.deepEqual([where('far', 1940).home.place, where('far', 1940).certain], ['Malmö', false]); // inget till-år: antaget
  assert.equal(where('far', 1961), null);                         // död
  assert.equal(where('dotter', 1937).home.place, 'Malmö');
  assert.equal(where('dotter', 1950).home.place, 'Chicago');
});

test('en lucka mellan två boenden är okänd', () => {
  const person = { id: 'a', birth: '1900', homes: [home('Lund', '1900', '1910'), home('Malmö', '1920')] };
  assert.equal(homeAt(person, 1915), null);
  assert.equal(homeAt(person, 1910).home.place, 'Lund');
});

test('ett ungefärligt årtal ger aldrig ett säkert boende', () => {
  const tree = movingFamily(), granne = tree.person('granne');
  assert.deepEqual([homeAt(granne, 1880).home.place, homeAt(granne, 1880).certain], ['Ystad', false]);
  assert.deepEqual([homeAt(granne, 1950).home.place, homeAt(granne, 1950).certain], ['Malmö', true]);
});

test('alla som bodde någonstans ett visst år', () => {
  const places = year => Object.fromEntries(residentsAt(movingFamily(), year).map(r => [r.person.id, r.home.place]));
  assert.deepEqual(places(1910), { far: 'Lund', mor: 'Dalby', granne: 'Ystad' });
  assert.deepEqual(places(1925), { far: 'Malmö', mor: 'Malmö', dotter: 'Malmö', granne: 'Ystad' });
});

test('en familj som flyttar ihop blir en flytt med familjens namn', () => {
  const moves = movesOf(movingFamily());
  const together = moves.find(m => m.id === 'f1');
  assert.equal(together.family, 'familjen Berg');
  assert.deepEqual(together.persons.map(p => p.id).sort(), ['dotter', 'far', 'mor']);
  assert.deepEqual(together.legs.map(l => [l.from, l.persons.length]), [['Lund', 3]]);
  const alone = moves.find(m => m.to === 'Chicago');
  assert.deepEqual([alone.family, alone.persons.length, alone.year], ['dotter Berg', 1, '1938']);
  assert.deepEqual(moves.map(m => m.year), ['1915', '1920', '1938', '1950']);   // mor till Lund, familjen, dottern, grannen
});

test('de som flyttar ihop från olika ställen får var sin linje till samma plats', () => {
  const tree = new FamilyTree();
  tree.load(buildTree([
    ['a', 'm', { homes: [home('Lund', '1900'), home('Malmö', '1920', '', { move: 'x' })] }],
    ['b', 'f', { homes: [home('Ystad', '1900'), home('Malmö', '1920', '', { move: 'x' })] }],
  ], []));
  const [move] = movesOf(tree);
  assert.deepEqual(move.legs.map(l => l.from).sort(), ['Lund', 'Ystad']);
});

test('familjens namn är det efternamn som flest har', () => {
  assert.equal(familyName([{ last: 'Berg' }, { last: 'Ek' }, { last: 'Berg' }]), 'familjen Berg');
  assert.equal(familyName([{ first: 'Karl Johan', last: 'Berg' }]), 'Karl Berg');
  assert.equal(familyName([{ first: 'a' }, { first: 'b' }]), 'familjen');
});

test('familjen som kan flytta med är partner, barn, föräldrar och syskon', () => {
  assert.deepEqual(familyOf(movingFamily(), 'far').sort(), ['dotter', 'mor']);
  assert.deepEqual(familyOf(movingFamily(), 'dotter').sort(), ['far', 'mor']);
});

test('ett boende för hela familjen läggs på alla som flyttade med', () => {
  const tree = movingFamily(), stockholm = home('Stockholm', '1930', '', { move: 'f2', occupation: 'smed', story: 'Arbete på varvet' });
  const homes = [...tree.person('far').homes, stockholm];
  const changes = Object.fromEntries(familyChanges(tree, 'far', homes, { f2: ['mor'] }));
  assert.deepEqual(Object.keys(changes), ['mor']);
  const added = changes.mor.find(h => h.move === 'f2');
  assert.deepEqual([added.place, added.from, added.story, added.occupation], ['Stockholm', '1930', 'Arbete på varvet', '']);   // yrket är personens eget
});

test('den som redan bodde där får inte boendet två gånger', () => {
  const tree = movingFamily();
  tree.person('mor').homes.push(home('Stockholm', '1930', '', { occupation: 'lärare' }));
  const changes = Object.fromEntries(familyChanges(tree, 'far', [home('Stockholm', '1930', '', { move: 'f2' })], { f2: ['mor'] }));
  const stockholm = changes.mor.filter(h => h.place === 'Stockholm');
  assert.deepEqual(stockholm.map(h => [h.move, h.occupation]), [['f2', 'lärare']]);
});

test('ändras en familjeflytt ändras den hos alla, och den som inte flyttade med tas bort', () => {
  const tree = movingFamily();
  const homes = tree.person('far').homes.map(h => h.move === 'f1' ? { ...h, place: 'Malmö', from: 'ca 1921' } : h);
  const changes = Object.fromEntries(familyChanges(tree, 'far', homes, { f1: ['mor'] }));
  assert.equal(changes.mor.find(h => h.move === 'f1').from, 'ca 1921');
  assert.equal(changes.dotter.find(h => h.move === 'f1'), undefined);
});

test('tar man bort ett boende hos en person påverkas inte de andra', () => {
  const tree = movingFamily();
  const homes = tree.person('far').homes.filter(h => h.move !== 'f1');
  assert.deepEqual(familyChanges(tree, 'far', homes, { f1: ['mor', 'dotter'] }), []);
});

test('konstiga årtal på ett boende ger varningar', () => {
  const tree = new FamilyTree();
  tree.load(buildTree([['a', 'm', { birth: '1900', death: '1950', homes: [home('Lund', '1890', '1895'), home('Malmö', '1930', '1920'), home('Ystad', '1960')] }]], []));
  assert.deepEqual(dateProblems(tree, 'a'), [
    'a Test bor i Lund före sin födelse', 'Boendet i Malmö slutar innan det börjar', 'a Test flyttar till Ystad efter sin död',
  ]);
});

test('ångra lägger tillbaka en borttagen person med sina boenden', () => {
  const tree = movingFamily(), before = tree.snapshot();
  tree.removePerson('dotter');
  tree.restore(before);
  assert.equal(tree.person('dotter').homes.length, 3);
});
