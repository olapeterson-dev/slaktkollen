// Kör den ursprungliga appen (tests/fixtures/original.html) utan webbläsare,
// så att testerna kan anropa dess funktioner. Filen är facit och ska inte ändras.
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../fixtures/original.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

// Sista raden startar appen. Här lämnar vi i stället ut funktionerna vi vill testa.
const START = 'render();connect();';
if (script.split(START).length !== 2) throw new Error('Hittar inte startraden i original.html');

// Originalet skrev "brorson" och "brordotter". Appen skriver nu brorsson och brorsdotter,
// så stavningen rättas här för att resten ska kunna jämföras exakt.
const OLD_WORD = "(s==='m'?'bror':'syster')+dW(b)";
if (script.split(OLD_WORD).length !== 2) throw new Error('Hittar inte ordet för syskonbarn i original.html');

const code = script.replace(OLD_WORD, "(s==='m'?'brors':'syster')+dW(b)").replace(START, () => `return {
  setTree(tree) { S = tree; index(); },
  getTree: () => S,
  layout: () => ({ dims: layout(), pos }),
  parents, children, partners, siblings, ancestors, addRel, blood, kinship, toGed, fromGed, fromJSON,
  draw(selected) { sel = selected; dims = layout(); drawTree(); return { lines: $('#lines').innerHTML, cards: $('#cards').innerHTML }; },
};`);

/** Låtsaswebbläsare: samma selektor ger alltid samma element. */
export function fakeBrowser() {
  const elements = {};
  const querySelector = selector => elements[selector] ||= {
    addEventListener() {}, setAttribute() {}, style: {}, hidden: false, textContent: '', innerHTML: '',
  };
  return {
    document: { querySelector, addEventListener() {} },
    window: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} },
    navigator: {}, setTimeout: () => 0, clearTimeout() {},
  };
}

/** Skapar en fristående kopia av originalappen med det givna trädet. */
export function createOriginal(tree) {
  const browser = fakeBrowser();
  const app = new Function(...Object.keys(browser), code)(...Object.values(browser));
  app.setTree(structuredClone(tree));
  return app;
}
