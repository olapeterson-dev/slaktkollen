// Väljer vilka personer som ritas. En stor släkt blir för bred för att gå att läsa,
// så då visas bara en del av den, kring en person i taget.

import { FamilyTree } from './FamilyTree.js';

export const BIG_TREE = 60;          // fler personer än så: börja med de närmaste i stället för hela trädet
const ANCESTOR_GENERATIONS = 4;      // så många generationer bakåt i vyn Förfäder

export const VIEWS = { near: 'Närmaste släkten', ancestors: 'Förfäder', all: 'Hela trädet' };

const ids = relatives => relatives.map(x => x.id);

/** Id för alla som ska synas i vyn, eller null när alla ska synas. focus är personen i mitten. */
export function visiblePersons(tree, view, focus) {
  if (view === 'near') return nearest(tree, focus);
  if (view === 'ancestors') return ancestors(tree, focus);
  return null;
}

/** Far- och morföräldrar, föräldrar, deras syskon, kusiner, syskon och syskonbarn, partner, barn och barnbarn. */
function nearest(tree, focus) {
  const parents = ids(tree.parents(focus)), siblings = ids(tree.siblings(focus));
  const parentSiblings = parents.flatMap(id => ids(tree.siblings(id)));
  const children = ids(tree.children(focus));
  const blood = [
    focus, ...parents, ...parents.flatMap(id => ids(tree.parents(id))), ...siblings, ...parentSiblings, ...children,
    ...[...siblings, ...parentSiblings, ...children].flatMap(id => ids(tree.children(id))),
  ];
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
