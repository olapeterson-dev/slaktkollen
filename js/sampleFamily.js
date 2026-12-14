// Exempelsläkten Andersson, som visas när man klickar på "Visa ett exempel".

import { uid } from './utils.js';

// nyckel, förnamn, efternamn, efternamn vid födseln, kön, född, födelseort, död
const PEOPLE = [
  ['karl', 'Karl', 'Andersson', '', 'm', '1925-03-02', 'Ystad', '2001-11-20'],
  ['greta', 'Greta', 'Andersson', 'Nilsson', 'f', '1928-07-14', 'Lund', '2015-01-09'],
  ['nils', 'Nils', 'Nilsson', '', 'm', '1898', 'Lund', '1970'],
  ['hilda', 'Hilda', 'Nilsson', '', 'f', '1901', 'Dalby', '1985'],
  ['lars', 'Lars', 'Andersson', '', 'm', '1952-05-30', 'Lund', ''],
  ['eva', 'Eva', 'Andersson', 'Berg', 'f', '1954-10-02', 'Malmö', ''],
  ['anna', 'Anna', 'Holm', 'Andersson', 'f', '1955-12-11', 'Lund', ''],
  ['per', 'Per', 'Holm', '', 'm', '1953', 'Kalmar', ''],
  ['johan', 'Johan', 'Andersson', '', 'm', '1980-02-17', 'Malmö', ''],
  ['sara', 'Sara', 'Andersson', '', 'f', '1983-08-08', 'Malmö', ''],
  ['elin', 'Elin', 'Holm', '', 'f', '1988-06-21', 'Lund', ''],
  ['maja', 'Maja', 'Andersson', '', 'f', '2012-04-03', 'Malmö', ''],
];

// typ, person a, person b, namn på kopplingen. För 'parent' är a förälder till b.
const RELATIONS = [
  ['partner', 'karl', 'greta', 'gift'], ['partner', 'nils', 'hilda', 'gift'],
  ['parent', 'nils', 'greta', ''], ['parent', 'hilda', 'greta', ''],
  ['parent', 'karl', 'lars', ''], ['parent', 'greta', 'lars', ''],
  ['parent', 'karl', 'anna', ''], ['parent', 'greta', 'anna', ''],
  ['partner', 'lars', 'eva', 'gift'], ['partner', 'anna', 'per', 'sambo'],
  ['parent', 'lars', 'johan', ''], ['parent', 'eva', 'johan', ''],
  ['parent', 'lars', 'sara', ''], ['parent', 'eva', 'sara', ''],
  ['parent', 'anna', 'elin', ''], ['parent', 'per', 'elin', 'adoptiv'],
  ['parent', 'johan', 'maja', ''],
];

/** Skapar släkten med nya id:n. Ger posterna som ska sparas, och id för Lars som ska väljas. */
export function createSampleFamily() {
  const now = Date.now(), ids = {}, items = [];
  PEOPLE.forEach(([key, first, last, birthName, sex, birth, birthPlace, death], i) => {
    ids[key] = uid();
    items.push(['persons', {
      id: ids[key], first, last, birthName, sex, birth, birthPlace, death, deathPlace: '', notes: '', created: now + i,
    }]);
  });
  for (const [type, a, b, label] of RELATIONS) {
    items.push(['rels', { id: uid(), type, a: ids[a], b: ids[b], label }]);
  }
  return { items, selected: ids.lars };
}
