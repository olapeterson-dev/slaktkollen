// Var släkten bodde ett visst år, för "Utforska fritt".
// Bara det som står i trädet visas. Den som levde men inte har något känt boende det året
// räknas som okänd, och gissas inte fram.

import { homeAt, homesOf, movesOf, yearOf } from './homes.js';
import { placeKey } from './places.js';

/** Så gammal antas ingen bli. Utan dödsår räknas personen som levande så här länge efter födelsen. */
export const MAX_AGE = 110;

/** Sant om personen säkert levde året, så långt trädet vet. Utan födelseår vet man inte. */
export function aliveIn(person, year) {
  const birth = yearOf(person.birth), death = yearOf(person.death);
  if (birth === null || year < birth) return false;
  return death !== null ? year <= death : year - birth < MAX_AGE;
}

/**
 * Var alla bodde året year.
 * place(name) ger en plats med lat och lon, eller null om den inte är placerad på kartan.
 * include(id) avgör vilka personer som räknas, t.ex. en gren. Utan include räknas alla.
 * Ger { places, unplaced, unknown }:
 *   places    [{ key, name, lonLat, residents: [{ person, home, certain }] }], flest först
 *   unplaced  de som bodde på en plats som inte är placerad på kartan
 *   unknown   de som levde men inte har något känt boende det året
 */
export function placesAt(tree, year, place, include = () => true) {
  const byPlace = new Map(), unplaced = [], unknown = [];
  for (const person of Object.values(tree.persons)) {
    if (!include(person.id)) continue;
    const where = homeAt(person, year);
    if (!where) {
      if (aliveIn(person, year)) unknown.push(person);
      continue;
    }
    const found = place(where.home.place);
    if (!found) {
      unplaced.push({ person, ...where });
      continue;
    }
    const key = placeKey(where.home.place);
    if (!byPlace.has(key)) byPlace.set(key, { key, name: found.name || where.home.place, lonLat: [found.lon, found.lat], residents: [] });
    byPlace.get(key).residents.push({ person, ...where });
  }
  const places = [...byPlace.values()].sort((a, b) => b.residents.length - a.residents.length || a.name.localeCompare(b.name, 'sv'));
  return { places, unplaced, unknown };
}

/**
 * Flyttarna som skedde året year, med de personer som include släpper igenom.
 * En flytt som bara bygger på födelse- och dödsplatsen har inget känt år och är inte med.
 */
export function movesIn(tree, year, include = () => true) {
  return movesOf(tree)
    .filter(move => !move.died && yearOf(move.year) === year)
    .map(move => ({ ...move, legs: move.legs.map(leg => ({ ...leg, persons: leg.persons.filter(p => include(p.id)) })).filter(leg => leg.persons.length) }))
    .filter(move => move.legs.length);
}

/** Personens boenden med årtal och placerade platser, i ordning: vägen genom livet. */
export function lifePath(person, place) {
  return homesOf(person).filter(home => place(home.place));
}
