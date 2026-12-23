// Kopplar ihop appens delar för testerna, med samma funktioner som originalet i original.js.
import { FamilyTree } from '../../js/FamilyTree.js';
import { Kinship } from '../../js/Kinship.js';
import { Layout } from '../../js/Layout.js';
import { Renderer } from '../../js/Renderer.js';
import { toGedcom, fromGedcom, fromJSON } from '../../js/Gedcom.js';
import { fakeBrowser } from './original.js';

export function createApp(data) {
  const tree = new FamilyTree(), kinship = new Kinship(tree), layout = new Layout(tree);
  tree.load(structuredClone(data));
  return {
    getTree: () => tree.toData(),
    siblings: id => tree.siblings(id),
    partners: id => tree.partners(id),
    children: id => tree.children(id).map(c => c.id),
    addRel: (...args) => tree.addRel(...args),
    blood: (a, b) => kinship.blood(a, b),
    kinship: (a, b) => kinship.kinship(a, b),
    layout: () => ({ dims: layout.compute(), pos: layout.pos }),
    routes: () => layout.routes,
    toGed: () => toGedcom(tree),
    fromGed: fromGedcom,
    fromJSON,
    draw(selected, visible = null) {
      const browser = fakeBrowser();
      Object.assign(globalThis, { document: browser.document, window: browser.window });
      const renderer = new Renderer(tree, kinship, layout);
      renderer.update(selected, visible);
      return { lines: renderer.svg.innerHTML, cards: renderer.cards.innerHTML };
    },
  };
}
