// Resan i en länk, så att den kan delas. Länken börjar med #r1= och ligger efter # i adressen,
// så den skickas aldrig till någon server.
//
// Länken innehåller bara det resan behöver: förnamn och efternamn, kön, årtal, boenden, platser
// och kopplingar. Allt annat lämnas utanför redan när länken görs, så det finns inte i länken alls:
// anteckningar, källor, födelsenamn och exakta datum (bara året följer med).
//
// Personer som kan vara i livet får bara sitt förnamn med. Deras år, platser, yrken och berättelser
// lämnas utanför. En person kan vara i livet om dödsdatum saknas och hon föddes för mindre än
// 110 år sedan, eller om födelseåret saknas. Användaren kan välja att ta med dem ändå.
//
// Personer som inte syns i resan, och inte behövs för att räkna ut släktens grenar, tas inte med.
// Då blir länken kortare.

import { FamilyTree } from '../FamilyTree.js';
import { packText, unpackText } from '../shareLink.js';
import { homesOf, yearOf, yearText } from './homes.js';
import { placeKey, placeRecord, savedPlace } from './places.js';
import { RESA_ID, cleanChapters, journeySettings } from './edits.js';
import { buildStory, firstName } from './story.js';

const PREFIX = '#r1=';   // 1 är formatets version
const REL_TYPES = ['parent', 'partner', 'sibling'];
/** Så gammal antas ingen bli. Utan dödsdatum kan den som föddes senare vara i livet. */
export const LIVING_YEARS = 110;
const MAX_PERSONS = 5000;

export const isJourneyLink = hash => hash.startsWith(PREFIX);

/** Sant om personen kan vara i livet: inget dödsdatum, och född för mindre än 110 år sedan eller okänt när. */
export function mayBeLiving(person, thisYear = new Date().getFullYear()) {
  if (String(person.death || '').trim()) return false;
  const birth = yearOf(person.birth);
  return birth === null || thisYear - birth < LIVING_YEARS;
}

/**
 * Det som läggs i länken, innan det packas ihop. Exporteras för testerna.
 * @param root      personen som grenarna utgår från
 * @param withLiving sant om personer som kan vara i livet ska tas med helt
 * Ger { data, living }, där living är antalet personer som bara fick förnamnet med.
 */
export function journeyData(tree, { name = '', root = null, withLiving = false, thisYear = new Date().getFullYear() } = {}) {
  tree.reindex();
  const isHidden = person => !withLiving && mayBeLiving(person, thisYear);
  const place = text => savedPlace(tree, text);

  // Det som följer med för varje person. Den som kan vara i livet får bara förnamn och kön.
  const shown = new Map();
  let living = 0;
  for (const person of Object.values(tree.persons)) {
    if (isHidden(person)) {
      living++;
      shown.set(person.id, { first: firstName(person), last: '', sex: person.sex || '', birth: '', death: '', homes: [] });
      continue;
    }
    // Bara boenden på platser som finns på kartan, och bara året.
    const homes = homesOf(person).filter(home => place(home.place)).map(home => ({
      place: home.place.trim(), from: yearText(home.from), to: yearText(home.to),
      occupation: home.occupation || '', story: home.story || '', move: home.move || '', derived: home.derived,
    }));
    shown.set(person.id, { first: person.first || '', last: person.last || '', sex: person.sex || '', birth: yearText(person.birth), death: yearText(person.death) || (person.death ? '?' : ''), homes });
  }

  // Med följer den som syns på kartan, den som grenarna utgår från, och deras förfäder,
  // så att grenarna blir rätt. Andra personer behövs inte.
  const keep = new Set();
  const add = id => {
    if (!id || keep.has(id) || !tree.person(id)) return;
    keep.add(id);
    for (const parent of tree.parents(id)) add(parent.id);
  };
  add(root);
  for (const [id, person] of shown) if (person.homes.length) add(id);
  // Partner till någon som är med följer med, så att par som flyttar ihop syns som par.
  for (const id of [...keep]) for (const partner of tree.partners(id)) if (shown.get(partner.id).homes.length) keep.add(partner.id);

  const ids = [...keep].sort((a, b) => (tree.person(a).created || 0) - (tree.person(b).created || 0));
  const number = new Map(ids.map((id, i) => [id, i]));
  const moves = new Map(), usedPlaces = new Map();
  const homes = [];
  const persons = ids.map((id, i) => {
    const p = shown.get(id);
    let birthPlace = '', deathPlace = '';
    for (const home of p.homes) {
      usedPlaces.set(placeKey(home.place), home.place);
      // Födelse- och dödsorten används när personen saknar egna boenden.
      if (home.derived === 'birth') birthPlace = home.place;
      else if (home.derived === 'death') deathPlace = home.place;
      else {
        if (home.move && !moves.has(home.move)) moves.set(home.move, moves.size + 1);
        homes.push([i, home.place, home.from, home.to, home.occupation, home.story, moves.get(home.move) || 0]);
      }
    }
    return [p.first, p.last, p.sex, p.birth, p.death, birthPlace, deathPlace];
  });
  const rels = Object.values(tree.rels).filter(r => number.has(r.a) && number.has(r.b) && REL_TYPES.includes(r.type))
    .map(r => [REL_TYPES.indexOf(r.type), number.get(r.a), number.get(r.b), r.label || '']);
  const places = [...usedPlaces.values()].map(name => {
    const p = place(name);
    return [p.name, round(p.lat), round(p.lon)];
  });

  // Ändrade kapitel följer med, men bara för kapitel som finns i resan som delas.
  const data = { name, root: number.get(root) ?? -1, persons, rels, homes, places };
  const edits = journeySettings(tree).chapters;
  if (Object.keys(edits).length) {
    const shared = readData(data);
    const keys = new Set(buildStory(shared.tree, { root: shared.root }).chapters.map(c => c.key));
    const chapters = Object.fromEntries(Object.entries(edits).filter(([key]) => keys.has(key)));
    if (Object.keys(chapters).length) data.chapters = chapters;
  }
  return { data, living };
}

/** Länken till resan. page är appens adress. */
export async function createJourneyLink(tree, options, page) {
  const { data, living } = journeyData(tree, options);
  return { link: page.split('#')[0] + PREFIX + await packText(JSON.stringify(data)), living };
}

/**
 * Packar upp resan ur en länk. Kastar ett fel om länken är trasig.
 * Länken kan komma från vem som helst, så allt kontrolleras.
 * Ger { name, tree, root }, där tree har samma format som ett sparat träd.
 */
export async function readJourneyLink(hash) {
  const data = JSON.parse(await unpackText(hash.slice(PREFIX.length)));
  const { tree, root } = readData(data);
  return { name: String(data.name || '').slice(0, 200), tree: tree.toData(), root };
}

/** Bygger ett träd av det som låg i länken. */
function readData(data) {
  if (!data || !Array.isArray(data.persons) || !data.persons.length) throw new Error('Länken innehåller ingen resa');
  const tree = new FamilyTree();
  const text = value => String(value ?? '').slice(0, 300);
  const ids = data.persons.slice(0, MAX_PERSONS).map((row, i) => {
    if (!Array.isArray(row)) row = [];
    const [first, last, sex, birth, death, birthPlace, deathPlace] = row.map(text);
    return tree.addPerson({ first, last, sex: ['m', 'f', 'x'].includes(sex) ? sex : '', birth, death, birthPlace, deathPlace, created: i + 1 });
  });
  for (const rel of Array.isArray(data.rels) ? data.rels : []) {
    if (!Array.isArray(rel)) continue;
    const [type, a, b, label] = rel;
    if (REL_TYPES[type] && ids[a] && ids[b] && a !== b) tree.addRel(REL_TYPES[type], ids[a], ids[b], text(label));
  }
  const moves = {};
  for (const row of Array.isArray(data.homes) ? data.homes : []) {
    if (!Array.isArray(row) || !ids[row[0]]) continue;
    const [, place, from, to, occupation, story, move] = row;
    if (!text(place).trim()) continue;
    const home = { id: 'b' + Math.random().toString(36).slice(2, 10), place: text(place), from: text(from), to: text(to), occupation: text(occupation), story: String(story ?? '').slice(0, 1200), source: '' };
    if (move) home.move = moves[move] ||= 'f' + Math.random().toString(36).slice(2, 10);
    const person = tree.person(ids[row[0]]);
    person.homes = [...(person.homes || []), home];
  }
  for (const row of Array.isArray(data.places) ? data.places : []) {
    if (!Array.isArray(row)) continue;
    const [name, lat, lon] = row;
    if (!text(name).trim() || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const record = placeRecord(text(name), { lat, lon, from: 'länk' });
    tree.meta[record.id] = record;
  }
  const root = ids[data.root] || null;
  tree.meta[RESA_ID] = { id: RESA_ID, root: root || '', chapters: cleanChapters(data.chapters) };
  return { tree, root };
}

const round = value => Math.round(value * 1000) / 1000;
