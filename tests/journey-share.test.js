// Ändrade kapitel, och resan som delas i en länk: inget om levande personer får följa med.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { fromJSON, toJSON } from '../js/Gedcom.js';
import { isShareLink } from '../js/shareLink.js';
import { placeRecord } from '../js/journey/places.js';
import { buildStory } from '../js/journey/story.js';
import { applyEdits, cleanChapters, journeySettings, withEdit, withSettings } from '../js/journey/edits.js';
import { createJourneyLink, isJourneyLink, journeyData, mayBeLiving, readJourneyLink } from '../js/journey/journeyLink.js';
import { buildTree } from './helpers/trees.js';

const THIS_YEAR = 2026;
const home = (place, from, to = '', extra = {}) => ({ id: place + from, place, from, to, occupation: '', story: '', source: '', ...extra });

/** Farfar och farmor är döda. Far och barnbarnet kan vara i livet. */
function tree() {
  const data = buildTree([
    ['farfar', 'm', { first: 'Nils', last: 'Berg', birth: '1890-03-02', death: '1960-11-01', birthName: 'Nilsson', notes: 'Hemlig anteckning om farfar',
      homes: [home('Lund', '1890', '1920', { occupation: 'smed', source: 'Husförhör 1910' }), home('Chicago', '1920', '1926', { story: 'Byggde hus.' }), home('Lund', '1926')] }],
    ['farmor', 'f', { first: 'Hilda', last: 'Berg', birth: '1892', death: '1970', birthPlace: 'Dalby', deathPlace: 'Lund' }],
    ['far', 'm', { first: 'Karl Johan', call: 'Johan', last: 'Berg', birth: '1950-04-18', notes: 'Bor på Storgatan 3', homes: [home('Malmö', '1950', '', { occupation: 'lärare', story: 'Tycker om segling.' })] }],
    ['barn', 'f', { first: 'Elin', last: 'Berg', notes: 'Telefon 070-123' , homes: [home('Ystad', '2000', '', { occupation: 'student' })] }],
    ['moster', 'f', { first: 'Ruth', last: 'Ek', birth: '1880', notes: 'Ingen dödsdag känd' }],
  ], [['partner', 'farfar', 'farmor', 'gift'], ['parent', 'farfar', 'far'], ['parent', 'farmor', 'far'], ['parent', 'far', 'barn']]);
  for (const [name, lat, lon] of [['Lund', 55.7, 13.19], ['Chicago', 41.88, -87.63], ['Dalby', 55.67, 13.35], ['Malmö', 55.6, 13.0], ['Ystad', 55.43, 13.82]]) {
    data.meta[placeRecord(name, { lat, lon }).id] = placeRecord(name, { lat, lon });
  }
  const t = new FamilyTree();
  t.load(data);
  return t;
}

test('den som saknar dödsdatum och föddes för mindre än 110 år sedan, eller okänt när, kan vara i livet', () => {
  assert.equal(mayBeLiving({ birth: '1950' }, THIS_YEAR), true);
  assert.equal(mayBeLiving({}, THIS_YEAR), true);
  assert.equal(mayBeLiving({ birth: '1880' }, THIS_YEAR), false);
  assert.equal(mayBeLiving({ birth: '1917' }, THIS_YEAR), true);
  assert.equal(mayBeLiving({ birth: '1916' }, THIS_YEAR), false);
  assert.equal(mayBeLiving({ birth: '1990', death: '2020' }, THIS_YEAR), false);
  assert.equal(mayBeLiving({ birth: '1990', death: 'död' }, THIS_YEAR), false);
});

test('levande personer får bara förnamnet med: inga år, platser, yrken eller berättelser finns i länken', () => {
  const { data, living } = journeyData(tree(), { name: 'Bergs', root: 'barn', thisYear: THIS_YEAR });
  const text = JSON.stringify(data);
  assert.equal(living, 2);
  for (const secret of ['Malmö', 'Ystad', 'lärare', 'student', 'segling', '1950', '2000', 'Karl', 'Storgatan', '070-123']) {
    assert.ok(!text.includes(secret), `${secret} får inte finnas i länken`);
  }
  // Tilltalsnamnet räcker, och efternamnet följer inte med.
  const persons = data.persons.map(p => p.slice(0, 2));
  assert.deepEqual(persons.find(p => p[0] === 'Johan'), ['Johan', '']);
  assert.deepEqual(persons.find(p => p[0] === 'Elin'), ['Elin', '']);
});

test('för döda följer resan med, men inte anteckningar, källor, födelsenamn eller exakta datum', () => {
  const { data } = journeyData(tree(), { root: 'barn', thisYear: THIS_YEAR });
  const text = JSON.stringify(data);
  for (const secret of ['Hemlig', 'Husförhör', 'Nilsson', '1890-03-02', '03-02', '1960-11-01', 'Ingen dödsdag']) {
    assert.ok(!text.includes(secret), `${secret} får inte finnas i länken`);
  }
  for (const kept of ['Chicago', 'smed', 'Byggde hus.', 'Dalby']) assert.ok(text.includes(kept), `${kept} ska vara med`);
  assert.deepEqual(data.persons.find(p => p[0] === 'Nils').slice(0, 5), ['Nils', 'Berg', 'm', '1890', '1960']);
  // Den som inte syns på kartan och inte behövs för grenarna tas inte med.
  assert.ok(!data.persons.some(p => p[0] === 'Ruth'));
  // Bara platser som används.
  assert.deepEqual(data.places.map(p => p[0]).sort(), ['Chicago', 'Dalby', 'Lund']);
});

test('den som väljer det kan ta med levande personer fullt ut', () => {
  const { data, living } = journeyData(tree(), { root: 'barn', withLiving: true, thisYear: THIS_YEAR });
  const text = JSON.stringify(data);
  assert.equal(living, 0);
  assert.ok(text.includes('Malmö') && text.includes('lärare'));
  assert.ok(!text.includes('Storgatan'), 'anteckningar följer aldrig med');
});

test('länken går att öppna, och resan blir densamma som hos den som delade den', async () => {
  const t = tree();
  const { link } = await createJourneyLink(t, { name: 'Bergs resa', root: 'barn', withLiving: true }, 'https://example.org/slakt/#gammalt');
  assert.ok(link.startsWith('https://example.org/slakt/#r1='));
  const hash = link.slice(link.indexOf('#'));
  assert.ok(isJourneyLink(hash) && !isShareLink(hash), 'gamla trädlänkar och resor blandas inte ihop');
  const shared = await readJourneyLink(hash);
  assert.equal(shared.name, 'Bergs resa');
  const copy = new FamilyTree();
  copy.load(shared.tree);
  const before = buildStory(t, { root: 'barn' }).chapters.map(c => [c.key, c.title]);
  const after = buildStory(copy, { root: shared.root }).chapters.map(c => [c.key, c.title]);
  assert.deepEqual(after, before);
});

test('en trasig eller påhittad länk ger ett fel eller ignoreras', async () => {
  await assert.rejects(readJourneyLink('#r1=inte-en-resa'));
  const { link } = await createJourneyLink(tree(), { root: 'barn' }, 'https://x/');
  const shared = await readJourneyLink(link.slice(link.indexOf('#')));
  assert.ok(Object.values(shared.tree.persons).every(p => !('notes' in p) || p.notes === ''));
});

test('ändrade kapitel: egen rubrik och text, dolda kapitel, och tillbaka till det automatiska', () => {
  const t = tree();
  const story = buildStory(t, { root: 'barn', name: 'Bergs' });
  const [opening, second] = story.chapters;
  t.meta.resa = withEdit(t, second.key, { title: 'Till Amerika', text: '', hidden: false });
  let edited = applyEdits(story, journeySettings(t).chapters);
  assert.equal(edited.chapters[1].title, 'Till Amerika');
  assert.equal(edited.chapters[1].text, second.text);
  assert.equal(edited.chapters[1].original.title, second.title);
  t.meta.resa = withEdit(t, second.key, { hidden: true });
  edited = applyEdits(story, journeySettings(t).chapters);
  assert.ok(!edited.chapters.some(c => c.key === second.key));
  // Det första kapitlet går inte att dölja.
  t.meta.resa = withSettings(t, { hidden: { [opening.key]: true } });
  assert.equal(applyEdits(story, journeySettings(t).chapters).chapters[0].key, opening.key);
  t.meta.resa = withEdit(t, second.key, {});
  assert.ok(!(second.key in journeySettings(t).chapters));
});

test('kapiteländringar från en fil eller länk kontrolleras', () => {
  assert.deepEqual(cleanChapters({ a: { title: ' Ny ', text: 5, hidden: 'ja', extra: 1 }, b: null, c: { hidden: true } }),
    { a: { title: 'Ny' }, c: { hidden: true } });
  assert.deepEqual(cleanChapters('skräp'), {});
  assert.equal(cleanChapters({ a: { text: 'x'.repeat(5000) } }).a.text.length, 1200);
});

test('ändrade kapitel följer med i säkerhetskopian, även när personerna får nya id', () => {
  const t = tree();
  const key = buildStory(t, { root: 'barn' }).chapters[1].key;
  t.meta.resa = { ...withEdit(t, key, { title: 'Egen rubrik' }), root: 'barn' };
  const items = fromJSON(toJSON(t));
  const resa = items.find(([collection, record]) => collection === 'meta' && record.id === 'resa')[1];
  const barn = items.find(([collection, record]) => collection === 'persons' && record.first === 'Elin')[1];
  assert.equal(resa.root, barn.id);
  assert.deepEqual(resa.chapters, { [key]: { title: 'Egen rubrik' } });
});

test('ändrade texter följer bara med för kapitel som finns i resan som delas', () => {
  const t = tree();
  const story = buildStory(t, { root: 'barn' });
  const elin = story.chapters.find(c => c.key.includes('ystad'));
  assert.ok(elin, 'Elins kapitel finns hemma');
  t.meta.resa = withEdit(t, elin.key, { text: 'Elin flyttar till Ystad och läser.' });
  const { data } = journeyData(t, { root: 'barn', thisYear: THIS_YEAR });
  assert.ok(!JSON.stringify(data).includes('läser'), 'texten om en levande person följer inte med');
});
