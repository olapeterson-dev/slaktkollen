// Räknar ut vilka andra släktskap en person får när den läggs till, så att man ser det innan man sparar.
// Kopplingarna provas i en kopia av trädet. Därför stämmer det som visas alltid med det som sparas.

import { gen } from './utils.js';
import { FamilyTree } from './FamilyTree.js';
import { Kinship, prefixOf } from './Kinship.js';

const MAX_ROWS = 8, MAX_NAMES = 6;

/**
 * @param person    personen som läggs till, { id, sex, … }. Den kan redan finnas i trädet.
 * @param relations kopplingarna som ska läggas till: [typ, a, b, namn på kopplingen]
 * @param selected  den valda personen. Släktskapet till den har användaren redan valt, så det visas inte.
 * @returns rader med { before, names, after }, t.ex. { before: 'Syster till', names: 'Bo, Eva', after: '' }
 */
export function previewRelations(tree, person, relations, selected) {
  const copy = new FamilyTree();
  copy.load({ persons: { ...tree.persons, [person.id]: person }, rels: { ...tree.rels }, meta: tree.meta });
  const describeBefore = describer(copy, person.id), before = {};
  const others = Object.keys(tree.persons).filter(id => id !== person.id && id !== selected);
  for (const id of others) before[id] = describeBefore(id)?.term;

  relations.forEach(relation => copy.addRel(...relation));
  copy.reindex();
  const describe = describer(copy, person.id);

  // Samla personer med samma släktskap på en rad, de närmaste först.
  const rows = new Map();
  const changed = others.map(id => ({ id, ...describe(id) })).filter(x => x.term && x.term !== before[x.id]);
  for (const { id, term, isParent } of changed.sort((a, b) => b.isParent - a.isParent || a.distance - b.distance)) {
    const key = (isParent ? 'får ' : '') + term;
    if (!rows.has(key)) rows.set(key, { term, isParent, names: [] });
    rows.get(key).names.push(tree.name(id));
  }
  return [...rows.values()].slice(0, MAX_ROWS).map(toRow);
}

/** Ger en funktion som beskriver personens släktskap med någon annan: { term, isParent, distance } eller null. */
function describer(tree, personId) {
  const kinship = new Kinship(tree);
  const parents = new Map(tree.parents(personId).map(x => [x.id, x.r])), children = new Map(tree.children(personId).map(x => [x.id, x.r]));
  const siblings = new Set(tree.siblings(personId).map(x => x.id));
  return other => {
    // För föräldrar visas vad de blir för personen: "Får Anna som mor".
    if (parents.has(other)) {
      return { term: prefixOf(parents.get(other).label) + kinship.parentWord(other), isParent: true, distance: 2 };
    }
    const relation = kinship.kinship(other, personId);
    if (!relation) return null;
    const { term, path } = relation, isClose = path.length === 2 || siblings.has(other);
    // Hoppa över långsökta släktskap genom giftermål, t.ex. "före detta makas brorsdotter".
    if (!isClose && term.includes(' ') && !kinship.blood(other, personId)) return null;
    const prefix = children.has(other) ? prefixOf(children.get(other).label) : '';
    return { term: prefix + term, isParent: false, distance: isClose ? 2 : path.length };
  };
}

function toRow({ term, isParent, names }) {
  const rest = names.length - MAX_NAMES, shown = names.slice(0, MAX_NAMES);
  const list = words => words.join(', ') + (rest > 0 ? ` och ${rest} till` : '');
  if (isParent) return { before: 'Får', names: list(shown), after: 'som ' + term };
  // Ord i flera delar blir tydligare så här: "Annas brors barn".
  if (term.includes(' ')) return { before: '', names: list(shown.map(gen)), after: term };
  return { before: term.charAt(0).toUpperCase() + term.slice(1) + ' till', names: list(shown), after: '' };
}
