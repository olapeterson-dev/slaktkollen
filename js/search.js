// Sökning i trädet. Man kan söka på namn, men också på en ort, ett yrke eller ett ord i en
// anteckning: "askum" hittar alla som är födda, döda eller har bott i Askum, eller där Askum
// står någon annanstans på personen.

import { years } from './FamilyTree.js';

/** Texten som det söks i: små bokstäver och ett mellanslag mellan orden. */
export const searchKey = text => String(text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Var på personen sökordet står, som en kort text att visa vid träffen, t.ex. "född i Askum".
 * Ger '' när namnet matchar (då syns det redan), och null när inget matchar.
 * query ska redan ha gjorts om med searchKey.
 */
export function whereFound(person, query) {
  if (!person || !query) return null;
  const has = text => searchKey(text).includes(query);
  if (has([person.first, person.call, person.last, person.birthName].join(' '))) return '';
  if (has(person.birthPlace)) return 'född i ' + person.birthPlace.trim();
  if (has(person.deathPlace)) return 'död i ' + person.deathPlace.trim();
  for (const home of person.homes || []) {
    const when = [home.from, home.to].map(t => String(t || '').trim()).filter(Boolean).join('–');
    if (has(home.place)) return 'bodde i ' + home.place.trim() + (when ? ' ' + when : '');
    if (has(home.occupation)) return home.occupation.trim() + ' i ' + String(home.place || '').trim();
    if (has(home.story) || has(home.source)) return 'boende i ' + String(home.place || '').trim();
  }
  if (has(person.occupation)) return person.occupation.trim();
  if (has(person.birth) || has(person.death)) return years(person);
  if (has(person.notes)) return 'i anteckningarna';
  return null;
}

/**
 * Alla som matchar sökordet: [{ id, found }], de vars namn matchar först.
 * found är texten från whereFound.
 */
export function searchPersons(tree, text) {
  const query = searchKey(text);
  if (!query) return [];
  const hits = [];
  for (const person of Object.values(tree.persons)) {
    const found = whereFound(person, query);
    if (found !== null) hits.push({ id: person.id, found });
  }
  const byName = (a, b) => tree.name(a.id).localeCompare(tree.name(b.id), 'sv');
  return hits.sort((a, b) => (a.found !== '') - (b.found !== '') || byName(a, b));
}
