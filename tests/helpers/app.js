// Den kod som testas: filerna i js/ och det som fortfarande ligger kvar i index.html.
// Koden i index.html körs utan webbläsare, på samma sätt som originalet i original.js.
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const script = readFileSync(new URL('index.html', root), 'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1];

// Hämta det som index.html importerar, så att vi kan skicka in det som vanliga variabler.
const IMPORT = /^import\s*\{([^}]*)\}\s*from\s*'([^']+)';$/gm;
const imported = {};
for (const [, names, path] of script.matchAll(IMPORT)) {
  const module = await import(new URL(path, root));
  for (const item of names.split(',')) {
    const [name, alias = name] = item.trim().split(' as ');
    imported[alias] = module[name];
  }
}

// Sista raden startar appen. Här lämnar vi i stället ut funktionerna vi vill testa.
const START = 'render();storage.connect();';
if (script.split(START).length !== 2) throw new Error('Hittar inte startraden i index.html');
const code = '"use strict";' + script.replace(IMPORT, '').replace(START, () => `return {
  setTree(data) { tree.load(data); },
  getTree: () => tree.toData(),
  layout: () => ({ dims: treeLayout.compute(), pos: treeLayout.pos }),
  parents, children, partners, siblings, ancestors, addRel, kinship, blood: (a, b) => kin.blood(a, b), toGed: () => toGedcom(tree), fromGed: fromGedcom, fromJSON,
};`);

const fakeElement = () => ({
  addEventListener() {}, style: {}, hidden: false, textContent: '', innerHTML: '',
});

/** Startar appen med det givna trädet. */
export function createApp(data) {
  const browser = {
    document: { querySelector: fakeElement, addEventListener() {} },
    window: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} },
    navigator: {}, setTimeout: () => 0, clearTimeout() {},
  };
  const variables = { ...browser, ...imported };
  const app = new Function(...Object.keys(variables), code)(...Object.values(variables));
  app.setTree(structuredClone(data));
  return app;
}
