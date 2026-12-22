// Berättelsen i resan: kapitlen, grenarna och finalen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { createSampleFamily } from '../js/sampleFamily.js';
import { buildStory, defaultRoot, findBranches, listWords } from '../js/journey/story.js';
import { indexPlaces, placeRecord, resolvePlace } from '../js/journey/places.js';
import { buildTree } from './helpers/trees.js';

/** Exempelsläkten som ett träd, och id för Lars. */
function sample() {
  const { items, selected } = createSampleFamily();
  const data = { persons: {}, rels: {}, meta: {} };
  for (const [collection, record] of items) data[collection][record.id] = record;
  const tree = new FamilyTree();
  tree.load(data);
  return { tree, lars: selected };
}

const idOf = (tree, first) => Object.values(tree.persons).find(p => p.first === first).id;

test('exempelsläkten börjar med en översikt och slutar där grenarna möts', () => {
  const { tree, lars } = sample();
  const story = buildStory(tree, { root: lars, name: 'Släkten Andersson' });
  const kinds = story.chapters.map(c => c.kind);
  assert.equal(kinds[0], 'opening');
  assert.equal(kinds[kinds.length - 1], 'final');
  assert.equal(story.chapters[0].title, 'Släkten Andersson');
  const final = story.chapters[story.chapters.length - 1];
  assert.equal(final.title, 'Grenarna möts i Lund');
  assert.equal(final.stops[0].role, 'final');
  // Kapitlen kommer i tidsordning.
  const years = story.chapters.slice(1, -1).map(c => c.sortYear);
  assert.deepEqual(years, years.slice().sort((a, b) => a - b));
  // Varje kapitel har en nyckel som är unik, så att ändringar i kapitlen kan sparas.
  const keys = story.chapters.map(c => c.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('grenarna utgår från en person: en för varje far- och morförälder', () => {
  const { tree, lars } = sample();
  const branches = findBranches(tree, lars);
  assert.deepEqual(branches.map(b => b.name), ['Fars sida', 'Morfars gren', 'Mormors gren']);
  assert.ok(branches[0].members.has(idOf(tree, 'Karl')));
  assert.ok(branches[1].members.has(idOf(tree, 'Nils')));
  assert.ok(!branches[0].members.has(lars), 'personen själv hör inte till en gren');
  assert.ok(branches.core.has(lars));
});

test('finalen räknas ut från trädet: flyttar alla grenar till Malmö blir det finalen', () => {
  const { tree, lars } = sample();
  // Alla som bor i Lund bor i stället i Malmö. Då är det där grenarna möts.
  for (const person of Object.values(tree.persons)) {
    tree.persons[person.id] = { ...person, homes: (person.homes || []).map(h => h.place === 'Lund' ? { ...h, place: 'Malmö' } : h) };
  }
  const story = buildStory(tree, { root: lars });
  assert.equal(story.chapters[story.chapters.length - 1].title, 'Grenarna möts i Malmö');
});

test('en lång resa och hemresan blir ett kapitel i två steg', () => {
  const { tree, lars } = sample();
  const journey = buildStory(tree, { root: lars }).chapters.find(c => c.kind === 'journey');
  assert.equal(journey.phases, 2);
  assert.equal(journey.year, '1920');
  assert.equal(journey.backYear, '1926');
  const out = journey.routes.filter(r => r.phase === 0), back = journey.routes.filter(r => r.phase === 1);
  assert.ok(out.every(r => !r.dashed && r.label.startsWith('ut ')));
  assert.equal(back.length, 1);
  assert.ok(back[0].dashed);
  assert.equal(back[0].label, 'hem 1926');
  assert.match(journey.text, /Minneapolis är Nils snickare och Hilda sömmerska/);
  assert.match(journey.text, /hem igen till Lund, efter sex år|tillbaka till Lund|hem igen till Lund/);
});

test('en familj som flyttar ihop blir en linje, inte en per person', () => {
  const { tree, lars } = sample();
  const holm = buildStory(tree, { root: lars }).chapters.find(c => c.kind === 'move' && c.title.includes('Kalmar') && c.sortYear === 1989);
  assert.ok(holm, 'flytten till Kalmar 1989 finns');
  assert.equal(holm.routes.length, 1);
  assert.match(holm.routes[0].label, /^Familjen Holm 1989$/);
  assert.match(holm.text, /familjen Holm \(Anna, Per och Elin\)/);
});

test('inget hittas på: osäkra år behålls, och okända platser och år kommer inte med', () => {
  const data = buildTree([
    ['far', 'm', { last: 'Ek', birth: 'ca 1850', homes: [
      { id: 'h1', place: 'Hjo', from: 'ca 1850', to: '1880' },
      { id: 'h2', place: 'Ingenstans', from: '1880' }] }],
    ['son', 'm', { last: 'Ek', birth: 'efter 1875', homes: [{ id: 'h3', place: 'Hjo', from: 'efter 1875' }] }],
    ['okand', 'f', { last: 'Ek' }],
  ], [['parent', 'far', 'son']]);
  data.meta[placeRecord('Hjo', { lat: 58.3, lon: 14.28 }).id] = placeRecord('Hjo', { lat: 58.3, lon: 14.28 });
  const tree = new FamilyTree();
  tree.load(data);
  const story = buildStory(tree, { root: 'son' });
  const origin = story.chapters.find(c => c.kind === 'origin');
  assert.equal(origin.year, 'ca 1850');
  assert.match(origin.text, /ca 1850/);
  const all = JSON.stringify(story.chapters);
  assert.ok(!all.includes('Ingenstans'), 'platsen som inte är placerad visas inte');
  assert.ok(!all.includes('okand'), 'personen utan uppgifter är inte med');
  // Sonen föddes där fadern redan bodde, så han blir inget eget kapitel.
  assert.equal(story.chapters.filter(c => c.kind === 'origin').length, 1);
});

test('personen som grenarna utgår från: jag, annars den valda, annars den med flest förfäder', () => {
  const { tree, lars } = sample();
  const nils = idOf(tree, 'Nils');
  assert.equal(defaultRoot(tree, nils), nils);
  const best = defaultRoot(tree, null);
  assert.ok(tree.ancestors(best).size >= tree.ancestors(lars).size);
  tree.meta.settings = { id: 'settings', home: lars };
  assert.equal(defaultRoot(tree, nils), lars);
});

test('ett gammalt län i platsnamnet ger ett val i stället för att platsen saknas', () => {
  const byKey = indexPlaces({ p: [['Lund', 55.7, 13.19, 't', 'Skåne'], ['Lund', 60.6, 16.8, 't', 'Gävleborgs']] });
  const tree = new FamilyTree();
  tree.load({ persons: {}, rels: {}, meta: {} });
  assert.equal(resolvePlace(tree, byKey, 'Lund, Malmöhus län').status, 'ambiguous');
  assert.equal(resolvePlace(tree, byKey, 'Lund, Skåne').status, 'unique');
  assert.equal(resolvePlace(tree, byKey, 'Lund, Malmöhus län, Sverige').options.length, 2);
});

test('namn räknas upp som i vanlig text', () => {
  assert.equal(listWords(['Anna']), 'Anna');
  assert.equal(listWords(['Anna', 'Per']), 'Anna och Per');
  assert.equal(listWords(['Anna', 'Per', 'Elin', 'Johan', 'Lars']), 'Anna, Per, Elin och 2 till');
});

test('bara födelse- och dödsort ger ingen påhittad flytt dödsåret', () => {
  const data = buildTree([
    ['a', 'f', { first: 'Anna', last: 'Ek', birth: '1880', birthPlace: 'Hjo', death: '1950', deathPlace: 'Lund' }],
  ], []);
  for (const [name, lat, lon] of [['Hjo', 58.3, 14.28], ['Lund', 55.7, 13.19]]) data.meta[placeRecord(name, { lat, lon }).id] = placeRecord(name, { lat, lon });
  const tree = new FamilyTree();
  tree.load(data);
  const move = buildStory(tree, { root: 'a' }).chapters.find(c => c.kind === 'move');
  assert.equal(move.text, 'Anna Ek har flyttat från Hjo till Lund och dör där 1950.');
  assert.doesNotMatch(move.text, /1950 flyttar/);
});
