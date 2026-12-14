// Kör den ursprungliga appen (tests/fixtures/original.html) utan webbläsare,
// så att testerna kan anropa dess funktioner. Filen är facit och ska inte ändras.
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../fixtures/original.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

// Sista raden startar appen. Här lämnar vi i stället ut funktionerna vi vill testa.
const START = 'render();connect();';
if (script.split(START).length !== 2) throw new Error('Hittar inte startraden i original.html');
const code = script.replace(START, () => `return {
  setTree(tree) { S = tree; index(); },
  getTree: () => S,
  layout: () => ({ dims: layout(), pos }),
  parents, children, partners, siblings, ancestors, addRel, blood, kinship, toGed, fromGed, fromJSON,
};`);

// Ett låtsaselement som tål allt appen gör med sidan när den laddas.
const fakeElement = () => ({
  addEventListener() {}, style: {}, hidden: false, textContent: '', innerHTML: '',
});

/** Skapar en fristående kopia av originalappen med det givna trädet. */
export function createOriginal(tree) {
  const document = { querySelector: fakeElement, addEventListener() {} };
  const window = { addEventListener() {} };
  const localStorage = { getItem: () => null, setItem() {} };
  const app = new Function('document', 'window', 'localStorage', 'navigator', 'setTimeout', 'clearTimeout', code)(
    document, window, localStorage, {}, () => 0, () => {},
  );
  app.setTree(structuredClone(tree));
  return app;
}
