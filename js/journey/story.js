// Gör en berättelse i kapitel av trädet. Texten byggs bara av det som står i trädet: namn, platser,
// år, yrken och de berättelser användaren har skrivit på boendena. Det som inte är känt skrivs inte,
// eller skrivs som okänt.
//
// Kapitlen är, i tidsordning:
//   opening  trädets namn, tidsspannet och alla platser
//   origin   där personer dyker upp i berättelsen: de föds eller bor någonstans utan att ha flyttat dit
//            från en förälders hem. Barn som föds där föräldrarna redan bor blir inget eget kapitel.
//   move     en eller flera flyttar till samma plats inom några år
//   journey  en lång resa, t.ex. till Amerika och kanske tillbaka. Får två steg när man scrollar.
//   final    platsen där flest av släktens grenar har bott
//
// Grenarna utgår från en person (root): en gren för varje farförälder och morförälder.
// Saknas en förälders föräldrar blir föräldern själv en gren, t.ex. "Fars sida".

import { homeAt, homesOf, isUncertain, movesOf, yearOf, yearText } from './homes.js';
import { distanceKm, placeKey, savedPlace } from './places.js';
import { years } from '../FamilyTree.js';

/** En flytt längre än så här räknas som en lång resa, t.ex. till Amerika, och får ett eget kapitel. */
export const LONG_JOURNEY_KM = 1500;
/** Kommer personen sedan så här nära startplatsen igen räknas det som en hemresa. */
const HOME_AGAIN_KM = 400;
/** Flyttar till samma plats inom så här många år blir samma kapitel. */
const MERGE_YEARS = 10;
/** Fler kapitel än så blir för långt. De med minst folk tas bort, men aldrig långa resor. */
const MAX_CHAPTERS = 16;
const MAX_NAMES = 3;   // så många namn skrivs ut i en mening, sedan "och 2 till"

/* ---------- namn och ord ---------- */

/** Förnamnet som personen kallades: tilltalsnamnet, annars det första förnamnet. */
export const firstName = person => (person.call || (person.first || '').split(/\s+/)[0] || person.last || 'Okänd').trim();
const fullName = person => `${firstName(person)} ${person.last || ''}`.trim();
const capitalize = text => text ? text[0].toUpperCase() + text.slice(1) : text;

/** "Anna", "Anna och Per", "Anna, Per och Elin", "Anna, Per, Elin och 2 till". */
export function listWords(words) {
  const shown = words.length > MAX_NAMES + 1 ? [...words.slice(0, MAX_NAMES), `${words.length - MAX_NAMES} till`] : words;
  return shown.length < 2 ? shown.join('') : shown.slice(0, -1).join(', ') + ' och ' + shown[shown.length - 1];
}

const NUMBER_WORDS = ['noll', 'ett', 'två', 'tre', 'fyra', 'fem', 'sex', 'sju', 'åtta', 'nio', 'tio', 'elva', 'tolv',
  'tretton', 'fjorton', 'femton', 'sexton', 'sjutton', 'arton', 'nitton', 'tjugo'];
/** Små tal med bokstäver, som i en tryckt text: 6 blir "sex". */
export const numberWord = n => NUMBER_WORDS[n] || String(n);

const samePlace = (a, b) => placeKey(a) === placeKey(b);

/**
 * "Nils är snickare och Hilda sömmerska." eller "I Minneapolis är Nils snickare …".
 * "är" passar för alla yrken, även student. Tom text om ingen har ett känt yrke.
 */
function workSentence(entries, where = '') {
  const known = entries.filter(e => e.occupation).slice(0, MAX_NAMES);
  if (!known.length) return '';
  const [first, ...rest] = known;
  const start = where ? `I ${where} är ${firstName(first.person)}` : `${firstName(first.person)} är`;
  return listWords([`${start} ${first.occupation}`, ...rest.map(e => `${firstName(e.person)} ${e.occupation}`)]) + '.';
}

/* ---------- grenar ---------- */

/**
 * Släktens grenar från root: [{ head, name, members: Set }]. Högst fyra.
 * En persons gren är den farförälder eller morförälder hon härstammar från eller är förfader till,
 * och syskon och kusiner på den sidan. Root, root:s syskon och ättlingar hör till alla grenar.
 * Partner till någon i en gren hör till samma gren, om de inte redan hör till en annan.
 */
export function findBranches(tree, root) {
  if (!root || !tree.person(root)) return [];
  tree.reindex();
  const bySex = list => list.slice().sort((a, b) => (tree.sex(a.id) === 'm' ? 0 : 1) - (tree.sex(b.id) === 'm' ? 0 : 1));
  const parents = bySex(tree.parents(root).filter(p => !p.r.label || p.r.label === 'biologisk')).slice(0, 2);
  const word = id => ({ m: 'far', f: 'mor' })[tree.sex(id)];
  const branches = [];
  for (const parent of parents) {
    const grand = bySex(tree.parents(parent.id).filter(p => !p.r.label || p.r.label === 'biologisk')).slice(0, 2);
    const side = word(parent.id);
    if (!grand.length) {
      branches.push({ head: parent.id, name: side ? capitalize(side) + 's sida' : tree.name(parent.id).split(' ')[0] + 's sida' });
      continue;
    }
    for (const g of grand) {
      const name = side && word(g.id) ? capitalize(side + word(g.id)) + 's gren' : 'Gren: ' + tree.name(g.id);
      branches.push({ head: g.id, name });
    }
  }
  const core = descendants(tree, root);
  for (const sibling of tree.siblings(root)) for (const id of descendants(tree, sibling.id)) core.add(id);
  for (const branch of branches) {
    const members = new Set();
    for (const ancestor of tree.ancestors(branch.head).keys()) {
      for (const id of descendants(tree, ancestor)) if (!core.has(id)) members.add(id);
    }
    // Saknar föräldern egna föräldrar i trädet är grenen bara föräldern, utan root:s syskon.
    branch.members = members;
  }
  const inSome = id => branches.some(b => b.members.has(id));
  for (const branch of branches) {
    for (const id of [...branch.members]) {
      for (const partner of tree.partners(id)) if (!core.has(partner.id) && !inSome(partner.id)) branch.members.add(partner.id);
    }
  }
  branches.core = core;
  return branches;
}

function descendants(tree, id) {
  const found = new Set([id]), queue = [id];
  while (queue.length) {
    for (const child of tree.children(queue.shift())) {
      if (!found.has(child.id)) {
        found.add(child.id);
        queue.push(child.id);
      }
    }
  }
  return found;
}

/**
 * Personen som grenarna utgår från om ingen har valts: den som är markerad som "jag",
 * annars den valda personen, annars den som har flest förfäder i trädet.
 */
export function defaultRoot(tree, selected = null) {
  if (tree.home()) return tree.home();
  if (selected && tree.person(selected)) return selected;
  tree.reindex();
  let best = null, most = -1;
  for (const id of Object.keys(tree.persons)) {
    const count = tree.ancestors(id).size;
    if (count > most) {
      best = id;
      most = count;
    }
  }
  return best;
}

/** Grenens nummer för en person: första grenen hon hör till, -1 för root:s familj, null för övriga. */
export function branchIndex(branches, id) {
  const index = branches.findIndex(b => b.members.has(id));
  if (index >= 0) return index;
  return branches.core?.has(id) ? -1 : null;
}

/* ---------- långa resor ---------- */

/**
 * Alla långa resor i trädet: { person, from, to, back }.
 * from och to är boendena, och back boendet där personen kom tillbaka, eller null.
 * place(name) ger platsen med koordinater, eller null om den inte är placerad.
 */
export function longJourneys(tree, place) {
  const journeys = [];
  for (const person of Object.values(tree.persons)) {
    const homes = homesOf(person).filter(home => place(home.place) && yearOf(home.from) !== null);
    for (let i = 1; i < homes.length; i++) {
      const from = homes[i - 1], to = homes[i];
      // Bara födelse- och dödsplats: när resan gjordes vet man inte. Den blir en vanlig flytt.
      if (to.derived === 'death') continue;
      if (distanceKm(place(from.place), place(to.place)) < LONG_JOURNEY_KM) continue;
      const next = homes[i + 1];
      const back = next && distanceKm(place(next.place), place(from.place)) < HOME_AGAIN_KM ? next : null;
      journeys.push({ person, from, to, back });
      if (back) i++;
    }
  }
  return journeys.sort((a, b) => yearOf(a.to.from) - yearOf(b.to.from));
}

/* ---------- berättelsen ---------- */

/**
 * Hela berättelsen för trädet: { title, span, places, branches, chapters, missing }.
 * root är personen grenarna utgår från. name är trädets namn.
 * Varje kapitel: { key, kind, year, title, text, people, stops, routes, phases }.
 *   stops   platserna som syns: [{ name, lonLat, role, branch, note }]
 *   routes  linjerna: [{ from, to, branch, label, dashed, phase }]
 *   phases  antal steg när man scrollar (2 för en lång resa med hemresa)
 */
export function buildStory(tree, { root = null, name = '' } = {}) {
  tree.reindex();
  const place = text => savedPlace(tree, text);
  const lonLat = text => {
    const p = place(text);
    return [p.lon, p.lat];
  };
  const branches = findBranches(tree, root);
  const branchOf = id => branchIndex(branches, id);
  const persons = Object.values(tree.persons);

  // Långa resor först, så att flyttarna som ingår i dem inte blir egna kapitel.
  const journeys = longJourneys(tree, place);
  const inJourney = new Set(journeys.flatMap(j => [j.to.id, j.back?.id]).filter(Boolean));

  const chapters = [];
  for (const group of groupJourneys(journeys)) chapters.push(journeyChapter(group, lonLat, branchOf));
  chapters.push(...originChapters(tree, persons, place, lonLat, branchOf));
  chapters.push(...moveChapters(tree, place, lonLat, branchOf, inJourney));
  chapters.sort((a, b) => a.sortYear - b.sortYear);
  trim(chapters);

  const allPlaces = placedNames(persons, place);
  const span = yearSpan(persons);
  const opening = openingChapter(tree, name, span, allPlaces, lonLat, chapters);
  const final = finalChapter(tree, branches, persons, place, lonLat);
  return {
    title: name, span, branches, places: allPlaces,
    chapters: [opening, ...chapters, ...(final ? [final] : [])],
  };
}

/** Alla platsnamn i trädet som är placerade på kartan, ett av varje. */
function placedNames(persons, place) {
  const names = new Map();
  for (const person of persons) {
    for (const home of homesOf(person)) if (place(home.place) && !names.has(placeKey(home.place))) names.set(placeKey(home.place), home.place);
  }
  return [...names.values()];
}

/** Första och sista kända året i trädet. Lever någon i trädet slutar tiden i år. */
function yearSpan(persons) {
  const found = [];
  let living = false;
  for (const person of persons) {
    found.push(yearOf(person.birth), yearOf(person.death), ...homesOf(person).flatMap(h => [yearOf(h.from), yearOf(h.to)]));
    if (yearOf(person.birth) && !yearOf(person.death)) living = true;
  }
  const known = found.filter(Boolean);
  if (!known.length) return null;
  return [Math.min(...known), living ? Math.max(new Date().getFullYear(), ...known) : Math.max(...known)];
}

/** Tar bort kapitel med minst folk tills det inte är för många. Långa resor och det första kapitlet blir kvar. */
function trim(chapters) {
  while (chapters.length > MAX_CHAPTERS) {
    let weakest = -1;
    chapters.forEach((chapter, i) => {
      if (i === 0 || chapter.kind === 'journey') return;
      if (weakest < 0 || chapter.people.length < chapters[weakest].people.length) weakest = i;
    });
    if (weakest < 0) return;
    chapters.splice(weakest, 1);
  }
}

/** Ett kapitels gren: den gren som flest av personerna hör till. */
function mainBranch(ids, branchOf) {
  const count = new Map();
  for (const id of ids) {
    const branch = branchOf(id);
    if (branch !== null) count.set(branch, (count.get(branch) || 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
}

/* ---------- där personer dyker upp ---------- */

function originChapters(tree, persons, place, lonLat, branchOf) {
  const events = [];
  for (const person of persons) {
    const first = homesOf(person).find(home => yearOf(home.from) !== null);
    if (!first || !place(first.place)) continue;
    const year = yearOf(first.from);
    // Bor en förälder redan där är det ingen ny plats i berättelsen.
    const withParent = tree.parents(person.id).some(({ id }) => {
      const where = homeAt(tree.person(id), year);
      return where && samePlace(where.home.place, first.place);
    });
    if (!withParent) events.push({ person, home: first, year });
  }
  // Det som händer inom MERGE_YEARS från gruppens första år blir ett kapitel.
  const groups = [];
  for (const event of events.sort((a, b) => a.year - b.year)) {
    const last = groups[groups.length - 1];
    if (last && event.year - last[0].year < MERGE_YEARS) last.push(event);
    else groups.push([event]);
  }
  return groups.map(group => {
    const places = [...new Map(group.map(e => [placeKey(e.home.place), e.home.place])).values()];
    const sentences = [];
    for (const placeName of places) {
      const here = group.filter(e => samePlace(e.home.place, placeName));
      const born = here.filter(e => e.home.derived === 'birth' || (yearOf(e.person.birth) === e.year && samePlace(e.person.birthPlace, placeName)));
      const lived = here.filter(e => !born.includes(e));
      if (born.length) sentences.push(`${listWords(born.map(e => fullName(e.person)))} föds i ${placeName}${born.length === 1 ? ' ' + yearText(born[0].home.from) : ''}.`);
      if (lived.length) sentences.push(`${listWords(lived.map(e => fullName(e.person)))} bor i ${placeName} från ${yearText(lived[0].home.from)}.`);
      const work = workSentence(here.map(e => ({ person: e.person, occupation: e.home.occupation })));
      if (work) sentences.push(work);
      for (const e of here) if (e.home.story) sentences.push(e.home.story);
    }
    const ids = group.map(e => e.person.id);
    return {
      key: 'origin|' + places.map(placeKey).join('+') + '|' + group[0].year,
      kind: 'origin',
      sortYear: group[0].year,
      year: yearText(group[0].home.from),
      title: listWords(places),
      text: sentences.join(' '),
      people: ids,
      // Varje plats får färgen för grenen som flest av personerna där hör till.
      stops: places.map(name => ({
        name, lonLat: lonLat(name), role: 'place',
        branch: mainBranch(group.filter(e => samePlace(e.home.place, name)).map(e => e.person.id), branchOf),
      })),
      routes: [],
      phases: 1,
    };
  });
}

/* ---------- flyttar ---------- */

function moveChapters(tree, place, lonLat, branchOf, inJourney) {
  const moves = movesOf(tree).filter(move => place(move.to) && !move.homes.some(h => inJourney.has(h.id)));
  // Flyttar till samma plats inom några år blir ett kapitel.
  const groups = [];
  for (const move of moves) {
    const year = yearOf(move.year);
    const group = groups.find(g => samePlace(g.to, move.to) && year - g.lastYear <= MERGE_YEARS);
    if (group) {
      group.moves.push(move);
      group.lastYear = year;
    } else {
      groups.push({ to: move.to, firstYear: year, lastYear: year, moves: [move] });
    }
  }
  return groups.map(group => {
    const sentences = [], routes = [], ids = [];
    for (const move of group.moves) {
      const legs = move.legs.filter(leg => place(leg.from));
      const isFamily = move.persons.length > 1;
      const who = isFamily
        ? `${move.family} (${listWords(move.persons.map(firstName))})`
        : fullName(move.persons[0]);
      const froms = listWords(legs.map(leg => leg.from));
      // Bygger flytten bara på dödsplatsen är det dödsåret som är känt, inte när flytten skedde.
      if (move.died) sentences.push(`${who} har flyttat${froms ? ' från ' + froms : ''} till ${move.to} och dör där${yearText(move.year) ? ' ' + yearText(move.year) : ''}.`);
      else sentences.push(`${capitalize(yearText(move.year))} flyttar ${who}${froms ? ' från ' + froms : ''} till ${move.to}.`);
      const work = workSentence(move.persons.map((person, i) => ({ person, occupation: move.homes[i].occupation })));
      if (work) sentences.push(work);
      const story = move.homes.find(h => h.story)?.story;
      if (story) sentences.push(story);
      const branch = mainBranch(move.persons.map(p => p.id), branchOf);
      for (const leg of legs) {
        routes.push({ from: lonLat(leg.from), to: lonLat(move.to), fromName: leg.from, branch,
          label: (isFamily ? capitalize(move.family) : firstName(leg.persons[0])) + (move.died ? ', död ' : ' ') + yearText(move.year), dashed: false, phase: 0 });
      }
      ids.push(...move.persons.map(p => p.id));
    }
    const first = group.moves[0], branch = mainBranch(ids, branchOf);
    const whoTitle = first.persons.length > 1 ? capitalize(first.family) : firstName(first.persons[0]);
    const stops = [{ name: group.to, lonLat: lonLat(group.to), branch, role: 'target' }];
    for (const route of routes) {
      if (!stops.some(s => samePlace(s.name, route.fromName))) stops.push({ name: route.fromName, lonLat: route.from, branch: route.branch, role: 'place' });
    }
    return {
      key: 'move|' + placeKey(group.to) + '|' + group.firstYear,
      kind: 'move',
      sortYear: group.firstYear,
      year: yearText(first.year),
      title: `${group.moves.length > 1 ? 'Till' : whoTitle + ' till'} ${group.to}`,
      text: sentences.join(' '),
      people: [...new Set(ids)],
      stops, routes, phases: 1,
    };
  });
}

/* ---------- långa resor ---------- */

/** Resor till samma plats inom fem år, som kom hem samma år, blir ett kapitel. */
function groupJourneys(journeys) {
  const groups = [];
  for (const journey of journeys) {
    const group = groups.find(g => samePlace(g[0].to.place, journey.to.place)
      && Math.abs(yearOf(g[0].to.from) - yearOf(journey.to.from)) <= 5
      && yearOf(g[0].back?.from) === yearOf(journey.back?.from));
    if (group) group.push(journey);
    else groups.push([journey]);
  }
  return groups;
}

/** Kapitlet för en eller flera långa resor till samma plats. Två steg: dit, och sedan hem. */
function journeyChapter(group, lonLat, branchOf) {
  const destination = group[0].to.place, sentences = [];
  for (const { person, from, to } of group) {
    const out = yearOf(to.from), birth = yearOf(person.birth);
    const age = out && birth && !isUncertain(to.from) ? out - birth : null;
    const about = isUncertain(person.birth) ? 'omkring ' : '';
    const who = from.occupation ? `${fullName(person)}, ${from.occupation},` : fullName(person);
    sentences.push(`${who} lämnar ${from.place} ${yearText(to.from)}${age > 0 ? `, ${about}${age} år gammal` : ''}.`);
  }
  const work = workSentence(group.map(j => ({ person: j.person, occupation: j.to.occupation })), destination);
  sentences.push(work || `${listWords(group.map(j => firstName(j.person)))} bosätter sig i ${destination}.`);
  for (const j of group) if (j.to.story) sentences.push(j.to.story);

  const backs = group.filter(j => j.back);
  if (backs.length) {
    const back = backs[0].back, names = backs.map(j => firstName(j.person));
    const stay = backs.length === 1 && !isUncertain(back.from) && !isUncertain(backs[0].to.from) ? yearOf(back.from) - yearOf(backs[0].to.from) : null;
    const allSame = backs.every(j => samePlace(j.back.place, j.from.place));
    sentences.push(`${capitalize(yearText(back.from))} flyttar ${listWords(names)} ${allSame ? 'tillbaka' : 'hem igen'} till ${back.place}${stay > 0 ? `, efter ${numberWord(stay)} år` : ''}.`);
  }

  const ids = group.map(j => j.person.id), branch = mainBranch(ids, branchOf);
  const routes = group.map(({ person, from, to }) => ({
    from: lonLat(from.place), to: lonLat(to.place), fromName: from.place, branch: branchOf(person.id) ?? branch,
    label: 'ut ' + yearText(to.from), dashed: false, phase: 0,
  }));
  // En prickad linje hem för varje ställe de kom hem till.
  const homes = new Map(backs.map(j => [placeKey(j.back.place), j]));
  for (const j of homes.values()) {
    routes.push({ from: lonLat(destination), to: lonLat(j.back.place), fromName: destination, branch,
      label: 'hem ' + yearText(j.back.from), dashed: true, phase: 1 });
  }
  const stops = [{ name: destination, lonLat: lonLat(destination), branch, role: 'target' }];
  for (const name of [...group.map(j => j.from.place), ...backs.map(j => j.back.place)]) {
    if (!stops.some(s => samePlace(s.name, name))) stops.push({ name, lonLat: lonLat(name), branch, role: 'place' });
  }
  const first = group[0];
  return {
    // Hemresans år är med, eftersom två resor dit samma år kan ha kommit hem olika år.
    key: 'journey|' + placeKey(destination) + '|' + yearOf(first.to.from) + (backs.length ? '-' + yearOf(backs[0].back.from) : ''),
    kind: 'journey',
    sortYear: yearOf(first.to.from),
    year: yearText(first.to.from),
    backYear: backs.length ? yearText(backs[0].back.from) : '',
    title: group.length === 1 ? `${firstName(first.person)} lämnar ${first.from.place}` : `${listWords(group.map(j => firstName(j.person)))} i ${destination}`,
    text: sentences.join(' '),
    people: ids, stops, routes,
    phases: backs.length ? 2 : 1,
  };
}

/* ---------- början och slut ---------- */

function openingChapter(tree, name, span, places, lonLat, chapters) {
  const count = Object.keys(tree.persons).length;
  const moves = chapters.filter(c => c.kind === 'move' || c.kind === 'journey').reduce((sum, c) => sum + c.routes.filter(r => !r.dashed).length, 0);
  const parts = [`${count} ${count === 1 ? 'person' : 'personer'}`, `${places.length} ${places.length === 1 ? 'plats' : 'platser'}`];
  if (moves) parts.push(`${moves} ${moves === 1 ? 'flytt' : 'flyttar'}`);
  return {
    key: 'opening', kind: 'opening', sortYear: span?.[0] ?? 0,
    year: span ? `${span[0]}–${span[1]}` : '',
    title: name || 'Släktens resa',
    text: `${capitalize(listWords(parts))} på kartan.`,
    people: [], phases: 1, routes: [],
    stops: places.map(place => ({ name: place, lonLat: lonLat(place), branch: -1, role: 'small' })),
  };
}

/**
 * Finalen: platsen där flest grenar har bott. Vid lika många vinner platsen där grenarna möttes först.
 * Utan grenar blir det platsen där flest personer har bott.
 * Från varje grens första kända plats går en linje till finalen.
 */
function finalChapter(tree, branches, persons, place, lonLat) {
  // För varje plats: första året varje grupp (gren eller person) bodde där.
  const groupsOf = person => branches.length
    ? branches.map((b, i) => b.members.has(person.id) ? i : null).filter(i => i !== null)
    : [person.id];
  const seen = new Map();   // platsnyckel → { name, first: Map(grupp → år) }
  for (const person of persons) {
    for (const home of homesOf(person)) {
      const year = yearOf(home.from);
      if (!place(home.place) || year === null) continue;
      const key = placeKey(home.place);
      if (!seen.has(key)) seen.set(key, { name: home.place, first: new Map() });
      for (const group of groupsOf(person)) {
        const before = seen.get(key).first.get(group);
        if (before === undefined || year < before) seen.get(key).first.set(group, year);
      }
    }
  }
  const candidates = [...seen.values()].map(c => ({ ...c, count: c.first.size, met: Math.max(...c.first.values()) }))
    .filter(c => c.count > 0)
    .sort((a, b) => b.count - a.count || a.met - b.met);
  const best = candidates[0];
  if (!best || (branches.length && best.count < 2)) return null;

  const stops = [{ name: best.name, lonLat: lonLat(best.name), branch: -1, role: 'final' }];
  const routes = [];
  let text;
  if (branches.length) {
    const met = [...best.first.keys()].sort((a, b) => a - b);
    met.forEach(i => {
      const origin = branchOrigin(branches[i], tree, place);
      const note = [branches[i].name, origin?.home.occupation].filter(Boolean).join(', ');
      if (origin && !samePlace(origin.home.place, best.name)) {
        stops.push({ name: origin.home.place, lonLat: lonLat(origin.home.place), branch: i, role: 'origin', note });
        routes.push({ from: lonLat(origin.home.place), to: lonLat(best.name), fromName: origin.home.place, branch: i, label: '', dashed: false, phase: 0 });
      } else {
        stops[0].note = stops[0].note ? stops[0].note + ' · ' + branches[i].name : branches[i].name;
      }
    });
    const all = met.length === branches.length;
    text = (all ? `Alla släktens ${numberWord(branches.length)} grenar` : `${capitalize(numberWord(met.length))} av släktens ${numberWord(branches.length)} grenar`)
      + ` har bott i ${best.name}. År ${best.met} har ${all ? 'alla' : 'de'} ${numberWord(met.length)} grenarna bott här.`;
  } else {
    text = best.count === 1 ? `I ${best.name} har en person i släkten bott.` : `I ${best.name} har flest i släkten bott: ${numberWord(best.count)} personer.`;
  }
  return {
    key: 'final', kind: 'final', sortYear: best.met,
    year: String(best.met),
    title: branches.length ? `Grenarna möts i ${best.name}` : best.name,
    text: text.trim(),
    people: [], stops, routes, phases: 1,
  };
}

/** Grenens första kända plats: det äldsta boendet bland grenens personer. */
function branchOrigin(branch, tree, place) {
  let best = null;
  for (const id of branch.members) {
    const person = tree.person(id);
    for (const home of homesOf(person)) {
      const year = yearOf(home.from);
      if (year !== null && place(home.place) && (!best || year < best.year)) best = { home, year, person };
    }
  }
  return best;
}

/* ---------- personer i ett kapitel ---------- */

/** Personerna i kapitlet som text, t.ex. "Nils Nilsson 1898–1970 · Hilda Nilsson 1901–1985". */
export function peopleLine(tree, ids) {
  return ids.slice(0, 6).map(id => {
    const lived = years(tree.person(id));
    return tree.name(id) + (lived ? ' ' + lived : '');
  }).join(' · ') + (ids.length > 6 ? ` · och ${ids.length - 6} till` : '');
}
