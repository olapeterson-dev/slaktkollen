// Påhittade släktträd som testerna använder.

/** Bygger ett träd i appens format. Personernas id är samma som deras namn i testet. */
export function buildTree(people, relations, home = '') {
  const tree = { persons: {}, rels: {}, meta: {} };
  people.forEach(([id, sex, extra = {}], i) => {
    tree.persons[id] = {
      id, first: id, last: 'Test', sex, birth: '', birthPlace: '', death: '', deathPlace: '',
      notes: '', created: 1000 + i, ...extra,
    };
  });
  relations.forEach(([type, a, b, label = ''], i) => {
    if (!tree.persons[a] || !tree.persons[b]) throw new Error(`Okänd person i testträdet: ${a}, ${b}`);
    tree.rels['r' + i] = { id: 'r' + i, type, a, b, label };
  });
  if (home) tree.meta.settings = { id: 'settings', home };
  return tree;
}

/** Genväg: gör båda föräldrarna till föräldrar åt alla barnen. */
const kids = (parents, children) => children.flatMap(c => parents.map(p => ['parent', p, c]));

/** Tre generationer på både fars och mors sida. */
export const bigFamily = () => buildTree([
  ['jag', 'm', { birth: '1980-02-17' }], ['syster', 'f', { birth: '1983' }],
  ['far', 'm', { birth: '1952-05-30', birthPlace: 'Lund' }], ['mor', 'f', { birth: '1954', birthName: 'Berg' }],
  ['farfar', 'm', { birth: '1925', death: '2001-11-20', deathPlace: 'Lund' }], ['farmor', 'f', { birth: '1928-07' }],
  ['morfar', 'm'], ['mormor', 'f'],
  ['farbror', 'm', { birth: '1955' }], ['faster', 'f', { birth: '1950' }], ['morbror', 'm'], ['moster', 'f'],
  ['fastersMan', 'm'], ['kusin', 'f'], ['halvbror', 'm', { birth: '1990' }], ['farsNya', 'f'],
  ['fru', 'f'], ['svärfar', 'm'], ['svärmor', 'f'], ['svåger', 'm'], ['systersMan', 'm'],
  ['son', 'm'], ['dotter', 'f'], ['systerson', 'm'], ['sonson', 'm'], ['farfarsFar', 'm'],
], [
  ['partner', 'farfar', 'farmor', 'gift'], ['partner', 'morfar', 'mormor', 'gift'],
  ['partner', 'far', 'mor', 'skild'], ['partner', 'far', 'farsNya', 'gift'],
  ['partner', 'faster', 'fastersMan', 'gift'], ['partner', 'jag', 'fru', 'gift'],
  ['partner', 'svärfar', 'svärmor', 'gift'], ['partner', 'syster', 'systersMan', 'gift'],
  ['parent', 'farfarsFar', 'farfar'],
  ...kids(['farfar', 'farmor'], ['far', 'farbror', 'faster']),
  ...kids(['morfar', 'mormor'], ['mor', 'morbror', 'moster']),
  ...kids(['far', 'mor'], ['jag', 'syster']), ...kids(['far', 'farsNya'], ['halvbror']),
  ...kids(['faster', 'fastersMan'], ['kusin']), ...kids(['svärfar', 'svärmor'], ['fru', 'svåger']),
  ...kids(['jag', 'fru'], ['son', 'dotter']), ...kids(['syster', 'systersMan'], ['systerson']),
  ['parent', 'son', 'sonson'],
], 'jag');

/** Gifta par och deras barn, utan skilsmässor eller specialfall. */
export const simpleFamily = () => buildTree([
  ['farfar', 'm', { birth: '1925-03-02', birthPlace: 'Ystad', death: '2001-11-20', deathPlace: 'Lund' }],
  ['farmor', 'f', { birth: '1928-07', birthName: 'Nilsson' }],
  ['far', 'm', { birth: '1952', first: 'Karl Johan', call: 'Johan' }], ['mor', 'f', { birth: 'ca 1954' }],
  ['faster', 'f', { birth: '1955', notes: 'Bodde i Kalmar' }], ['fastersMan', 'm', { death: 'före 1999' }],
  ['jag', 'm', { birth: '1980' }], ['syster', 'f', { birth: '1983' }], ['bror', 'm', { birth: '1986' }],
  ['kusin', '', { birth: '1988' }],
], [
  ['partner', 'farfar', 'farmor', 'gift'], ['partner', 'far', 'mor', 'gift'],
  ['partner', 'faster', 'fastersMan', 'skild'],
  ...kids(['farfar', 'farmor'], ['far', 'faster']), ...kids(['far', 'mor'], ['jag', 'syster', 'bror']),
  ...kids(['faster', 'fastersMan'], ['kusin']),
], 'jag');

/** Syskon utan inlagda föräldrar, egna kopplingsnamn och två släkter som inte hänger ihop. */
export const oddFamily = () => buildTree([
  ['a', 'f'], ['b', 'm'], ['c', ''], ['d', 'x'], ['e', 'f'], ['f', 'm'], ['g', 'm'], ['h', 'f'],
], [
  ['sibling', 'a', 'b'], ['sibling', 'b', 'c', 'styvsyskon'], ['partner', 'a', 'd', 'sambo'],
  ['parent', 'a', 'e', 'adoptiv'], ['parent', 'd', 'e'], ['partner', 'g', 'h', 'förlovad'],
  ['parent', 'g', 'f', 'gudförälder'],
]);

/** Syskon som användaren själv har flyttat med Flytta vänster/höger (fältet ord). */
export const reorderedFamily = () => {
  const tree = simpleFamily();
  tree.persons.bror.ord = 0; tree.persons.jag.ord = 10; tree.persons.syster.ord = 20;
  return tree;
};

/** Slumpat men upprepbart träd: samma seed ger alltid samma träd. */
export function randomTree(seed) {
  let n = seed * 7919 + 1;
  const rnd = () => (n = (n * 48271) % 2147483647) / 2147483647;
  const pick = list => list[Math.floor(rnd() * list.length)];
  const people = [], rels = [];
  const add = extra => { const id = 'p' + people.length; people.push([id, pick(['m', 'f', 'm', 'f', 'x', '']), extra]); return id; };
  let generation = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => add({ birth: String(1900 + Math.floor(rnd() * 15)) }));
  for (let g = 1; g < 4; g++) {
    const next = [];
    for (const person of generation) {
      if (rnd() < .25) continue;
      const others = generation.filter(x => x !== person);
      const partner = others.length && rnd() < .2 ? pick(others) : add({});
      if (!rels.some(r => r[0] === 'partner' && r.includes(person) && r.includes(partner)))
        rels.push(['partner', person, partner, pick(['gift', 'sambo', 'skild', ''])]);
      for (let k = Math.floor(rnd() * 4); k > 0; k--) {
        const child = add(rnd() < .7 ? { birth: String(1900 + g * 28 + Math.floor(rnd() * 15)) } : {});
        rels.push(['parent', person, child, rnd() < .1 ? 'adoptiv' : '']);
        if (rnd() < .85) rels.push(['parent', partner, child]);
        next.push(child);
      }
    }
    if (!next.length) break;
    generation = next;
  }
  return buildTree(people, rels, rnd() < .5 ? pick(people)[0] : '');
}

/** Alla träd som används när ny kod jämförs med originalet. */
export const allTrees = () => [
  ['tomt träd', buildTree([], [])], ['en person', buildTree([['ensam', 'f']], [])],
  ['stor släkt', bigFamily()], ['enkel släkt', simpleFamily()], ['udda kopplingar', oddFamily()],
  ['egen syskonordning', reorderedFamily()],
  ...Array.from({ length: 60 }, (_, i) => [`slumpat träd ${i + 1}`, randomTree(i + 1)]),
];
