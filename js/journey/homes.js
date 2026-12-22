// Var personerna har bott. Ett boende sparas på personen, i fältet homes:
//   { id, place, from, to, occupation, story, source, move }
// from och to är text, så att "ca 1890", "före 1902" och "efter 1910" behålls som de skrevs.
// move är samma id på alla boenden i en familjeflytt, så att de ritas som en gemensam linje.
//
// Har personen inga boenden används födelseplats och dödsplats. Inget annat gissas fram.

import { yr } from '../utils.js';

/** Årtalet i en text som tal, t.ex. "ca 1920" ger 1920. Null om det saknas. */
export const yearOf = text => yr(text) ? +yr(text) : null;

/** Årtalet att visa, med "ca", "före" och "efter" kvar. Ett helt datum visas som bara året. */
export function yearText(text) {
  const value = String(text || '').trim();
  if (!yearOf(value)) return '';
  const prefix = value.match(/^(ca\.?|cirka|omkring|före|innan|efter)\s*/i);
  return (prefix ? prefix[1].toLowerCase().replace(/\.$/, '').replace('cirka', 'ca') + ' ' : '') + yr(value);
}

/** Sant när årtalet är osäkert, t.ex. "ca 1920" eller "före 1920". */
export const isUncertain = text => /^(ca|cirka|omkring|före|innan|efter)|\?/i.test(String(text || '').trim());

/**
 * Personens boenden, äldst först. Utan egna boenden blir födelse- och dödsplatsen boenden.
 * Varje boende får person (id) och derived: 'birth', 'death' eller '' för ett riktigt boende.
 * Boenden utan årtal kommer sist, i den ordning de skrevs.
 */
export function homesOf(person) {
  let homes = (person.homes || []).filter(home => home?.place).map(home => ({ ...home, person: person.id, derived: '' }));
  if (!homes.length) {
    if (person.birthPlace) homes.push({ id: person.id + '-f', place: person.birthPlace, from: person.birth || '', to: '', person: person.id, derived: 'birth' });
    if (person.deathPlace) homes.push({ id: person.id + '-d', place: person.deathPlace, from: person.death || '', to: person.death || '', person: person.id, derived: 'death' });
  }
  return sortHomes(homes);
}

/** Boendena äldst först. De utan årtal kommer sist, i den ordning de skrevs. */
export function sortHomes(homes) {
  const order = home => yearOf(home.from) ?? Infinity;
  return homes.map((home, i) => ({ home, i })).sort((a, b) => order(a.home) - order(b.home) || a.i - b.i).map(x => x.home);
}

/* ---------- vem bodde var? ---------- */

/**
 * Var personen bodde ett visst år. Ger { home, certain } eller null om det inte är känt.
 * certain är sant bara när året ligger mellan boendets från- och till-år, eller är flyttåret.
 * Ett boende utan till-år antas vara kvar tills nästa boende eller döden, men då är certain falskt.
 * Före födelsen och efter döden bodde personen ingenstans.
 */
export function homeAt(person, year) {
  const birth = yearOf(person.birth), death = yearOf(person.death);
  if ((birth && year < birth) || (death && year > death)) return null;
  const homes = homesOf(person).filter(home => yearOf(home.from) !== null);
  const found = homes.filter(home => yearOf(home.from) <= year).pop();
  if (!found) return null;
  const from = yearOf(found.from), to = yearOf(found.to);
  if (to !== null && year > to) return null;   // en lucka mellan två boenden: okänt
  const certain = !isUncertain(found.from) && (year === from || (to !== null && !isUncertain(found.to)));
  return { home: found, certain };
}

/** Alla som bodde någonstans ett visst år: [{ person, home, certain }]. */
export function residentsAt(tree, year) {
  const result = [];
  for (const person of Object.values(tree.persons)) {
    const where = homeAt(person, year);
    if (where) result.push({ person, ...where });
  }
  return result;
}

/* ---------- flyttar ---------- */

/**
 * Alla flyttar i trädet. En flytt är när en person byter boende till en annan plats.
 * De som flyttar med samma move-id blir en gemensam flytt, med en linje för varje ställe de kom ifrån.
 * Ger [{ id, year, to, legs: [{ from, persons }], persons, homes, family }], äldst först.
 * homes är boendena som flytten ledde till, ett för varje person.
 * family är "familjen Nilsson" för en familj och personens namn när någon flyttar ensam.
 * died är sant när flytten bara bygger på födelse- och dödsplatsen. Då vet man inte när personen
 * flyttade, bara att hen dog på den nya platsen, och year är dödsåret.
 */
export function movesOf(tree) {
  const groups = new Map();
  for (const person of Object.values(tree.persons)) {
    const homes = homesOf(person);
    for (let i = 1; i < homes.length; i++) {
      const before = homes[i - 1], home = homes[i];
      if (samePlace(before.place, home.place) || yearOf(home.from) === null) continue;
      const id = home.move || 'ensam:' + home.id;
      if (!groups.has(id)) groups.set(id, { id, year: home.from, to: home.place, legs: [], persons: [], homes: [], died: home.derived === 'death' });
      const group = groups.get(id);
      group.persons.push(person);
      group.homes.push(home);
      let leg = group.legs.find(l => samePlace(l.from, before.place));
      if (!leg) group.legs.push(leg = { from: before.place, persons: [] });
      leg.persons.push(person);
    }
  }
  const moves = [...groups.values()];
  for (const move of moves) move.family = familyName(move.persons);
  return moves.sort((a, b) => yearOf(a.year) - yearOf(b.year));
}

const samePlace = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** "familjen Nilsson" efter det efternamn som flest har. En person ensam får sitt eget namn. */
export function familyName(persons) {
  if (persons.length === 1) {
    const p = persons[0];
    return ((p.call || p.first || '').split(/\s+/)[0] + ' ' + (p.last || '')).trim() || 'Okänd';
  }
  const count = {};
  for (const p of persons) if (p.last) count[p.last] = (count[p.last] || 0) + 1;
  const name = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  return name ? 'familjen ' + name : 'familjen';
}

/** De i familjen som kan flytta med: partner, barn, föräldrar och syskon. */
export function familyOf(tree, id) {
  tree.reindex();
  const ids = [...tree.partners(id), ...tree.children(id), ...tree.parents(id), ...tree.siblings(id)].map(x => x.id);
  return [...new Set(ids)].filter(other => other !== id && tree.person(other));
}

/**
 * Sparar en persons boenden, och lägger samma flyttar på familjen som flyttade med.
 * homes är personens nya lista. moved är, för varje move-id, id:n för de andra som flyttade med.
 * Ett boende som delas med andra får samma plats, år, källa och berättelse hos alla, men
 * yrket är personens eget. Tar man bort ett boende hos en person påverkas inte de andra.
 * Ger personerna som har ändrats: [[id, homes]].
 */
export function familyChanges(tree, id, homes, moved) {
  const changes = new Map();
  const homesOfOther = other => changes.get(other) || (tree.person(other).homes || []).map(home => ({ ...home }));
  // Bara flyttar som finns i moved ändras. De andra har användaren inte rört.
  for (const home of homes.filter(h => h.move && Array.isArray(moved[h.move]))) {
    const members = new Set(moved[home.move]);
    for (const other of Object.keys(tree.persons)) {
      if (other === id) continue;
      const list = homesOfOther(other), index = list.findIndex(h => h.move === home.move);
      if (members.has(other)) {
        const shared = { place: home.place, from: home.from, to: home.to, source: home.source, story: home.story, move: home.move };
        // Har personen redan bott där från samma år blir det boendet en del av flytten, i stället för en kopia.
        const same = index >= 0 ? -1 : list.findIndex(h => !h.move && samePlace(h.place, home.place) && yearOf(h.from) === yearOf(home.from));
        if (index >= 0) list[index] = { ...list[index], ...shared };
        else if (same >= 0) list[same] = { ...list[same], move: home.move, to: list[same].to || home.to, source: list[same].source || home.source, story: list[same].story || home.story };
        else list.push({ id: newHomeId(), occupation: '', ...shared });
        changes.set(other, list);
      } else if (index >= 0) {
        list.splice(index, 1);   // personen flyttade inte med längre
        changes.set(other, list);
      }
    }
  }
  return [...changes.entries()];
}

/** De andra som har ett boende med samma move-id. */
export function movedWith(tree, id, move) {
  return Object.values(tree.persons).filter(p => p.id !== id && (p.homes || []).some(h => h.move === move)).map(p => p.id);
}

export const newHomeId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
