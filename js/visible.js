// Väljer vilka personer som ritas. En stor släkt blir för bred för att gå att läsa,
// så då visas bara en del av den, kring en person i taget.

import { FamilyTree } from './FamilyTree.js';

export const BIG_TREE = 60;          // fler personer än så: börja med de närmaste i stället för hela trädet
const ANCESTOR_GENERATIONS = 4;      // så många generationer bakåt i vyn Förfäder

export const VIEWS = { near: 'Närmaste familjen', ancestors: 'Förfäder', all: 'Hela trädet' };

const ids = relatives => relatives.map(x => x.id);

/**
 * Id för alla som ska synas i vyn, eller null när alla ska synas. focus är personen i mitten.
 * opened är flikarna på korten som är öppnade, se openKey.
 */
export function visiblePersons(tree, view, focus, opened = new Map()) {
  if (view === 'near') return withOpened(tree, nearest(tree, focus), opened);
  if (view === 'ancestors') return withOpened(tree, ancestors(tree, focus), opened);
  return null;
}

/** En öppnad flik: side är 'up' (alla förfäder), 'branch' (förfäderna, och syskonens och föräldrarnas syskons familjer) eller 'down' (barnen). */
export const openKey = (side, id) => side + ' ' + id;

/** De som en flik visar, se openKey. Neråt är det barnen med partner och personens egen partner. */
export function behindTab(tree, side, id) {
  if (side !== 'down') {
    const above = [...tree.ancestors(id).keys()].filter(other => other !== id);
    if (side === 'up') return above;
    const siblings = [id, ...ids(tree.parents(id))].flatMap(person => ids(tree.siblings(person)));
    return [...new Set([...above, ...families(tree, siblings)])].filter(other => other !== id);
  }
  const children = ids(tree.children(id));
  return [...children, ...[id, ...children].flatMap(other => ids(tree.partners(other)))];
}

/** Personerna och alla deras ättlingar, med partner och barnens andra förälder (som inte behöver vara partner). */
function families(tree, persons) {
  const blood = new Set(persons);
  for (const id of blood) ids(tree.children(id)).forEach(child => blood.add(child));   // även de som läggs till på vägen
  return [...blood, ...[...blood].flatMap(id => [
    ...ids(tree.partners(id)), ...ids(tree.children(id)).flatMap(child => ids(tree.parents(child))),
  ])];
}

/** Lägger till dem som de öppnade flikarna visar. En flik på ett kort som inte syns räknas inte. */
function withOpened(tree, visible, opened) {
  const waiting = new Set(opened.keys());
  let found = true;
  while (found) {
    found = false;
    for (const key of waiting) {
      const [side, id] = key.split(/ (.*)/s);
      if (!visible.has(id)) continue;
      for (const other of behindTab(tree, side, id)) visible.add(other);
      waiting.delete(key);
      found = true;   // den kan ha visat ett kort med en annan öppnad flik
    }
  }
  return visible;
}

/** Föräldrar, syskon och barn, med partner. Resten av släkten kommer fram med flikarna på korten. */
function nearest(tree, focus) {
  const blood = [focus, ...ids(tree.parents(focus)), ...ids(tree.siblings(focus)), ...ids(tree.children(focus))];
  return new Set([...blood, ...blood.flatMap(id => ids(tree.partners(id)))]);
}

function ancestors(tree, focus) {
  return new Set([...tree.ancestors(focus)].filter(([, path]) => path.length <= ANCESTOR_GENERATIONS + 1).map(([id]) => id));
}

/** Ett träd med bara personerna i visible och kopplingarna mellan dem. */
export function partOfTree(tree, visible) {
  const part = new FamilyTree();
  part.load({
    persons: Object.fromEntries(Object.entries(tree.persons).filter(([id]) => visible.has(id))),
    rels: Object.fromEntries(Object.entries(tree.rels).filter(([, r]) => visible.has(r.a) && visible.has(r.b))),
    meta: tree.meta,
  });
  return part;
}
