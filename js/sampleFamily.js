// Exempelsläkten Andersson, som visas när man klickar på "Visa ett exempel".

import { uid } from './utils.js';
import { placeRecord } from './journey/places.js';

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

// Boenden: plats, från år, till år, yrke och en nyckel för flyttar som familjen gjorde ihop.
// Släkten är påhittad, så uppgifterna är det också.
const HOMES = {
  nils: [['Lund', '1898', '1920', 'lantarbetare'], ['Minneapolis', '1920', '1926', 'snickare'], ['Lund', '1926', '1970', 'snickare', 'hem']],
  hilda: [['Dalby', '1901', '1921', 'piga'], ['Minneapolis', '1921', '1926', 'sömmerska'], ['Lund', '1926', '1985', 'sömmerska', 'hem']],
  karl: [['Ystad', '1925', '1947', 'fiskare'], ['Lund', '1947', '2001', 'brevbärare']],
  greta: [['Lund', '1928', '2015', 'sjuksköterska']],
  lars: [['Lund', '1952', '1975', ''], ['Malmö', '1975', '', 'lärare']],
  eva: [['Malmö', '1954', '', 'bibliotekarie']],
  anna: [['Lund', '1955', '1989', 'lärare'], ['Kalmar', '1989', '', 'lärare', 'holm']],
  per: [['Kalmar', '1953', '1974', ''], ['Lund', '1974', '1989', 'ingenjör'], ['Kalmar', '1989', '', 'ingenjör', 'holm']],
  elin: [['Lund', '1988', '1989', ''], ['Kalmar', '1989', '2007', '', 'holm'], ['Stockholm', '2007', '', 'student']],
  johan: [['Malmö', '1980', '2004', ''], ['Uppsala', '2004', '2009', 'student'], ['Malmö', '2009', '', 'läkare']],
};

// Platserna i exempelsläkten: namn, latitud, longitud och område.
const PLACES = [
  ['Lund', 55.708, 13.199, 'Skåne'], ['Ystad', 55.435, 13.825, 'Skåne'], ['Dalby', 55.664, 13.356, 'Skåne'],
  ['Malmö', 55.583, 13, 'Skåne'], ['Kalmar', 56.664, 16.366, 'Kalmar'], ['Minneapolis', 44.982, -93.254, 'USA'],
  ['Stockholm', 59.31, 18.046, 'Stockholms'], ['Uppsala', 59.85, 17.639, 'Uppsala'],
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

/**
 * Skapar släkten med nya id:n. Ger posterna som ska sparas, och id för Lars som ska väljas.
 * Platserna kommer sist, som poster i 'meta'.
 */
export function createSampleFamily() {
  const now = Date.now(), ids = {}, items = [], moves = {};
  PEOPLE.forEach(([key, first, last, birthName, sex, birth, birthPlace, death], i) => {
    ids[key] = uid();
    const person = { id: ids[key], first, last, birthName, sex, birth, birthPlace, death, deathPlace: '', notes: '', created: now + i };
    if (HOMES[key]) {
      person.homes = HOMES[key].map(([place, from, to, occupation, move]) => {
        const home = { id: uid(), place, from, to, occupation, story: '', source: '' };
        if (move) home.move = moves[move] ||= 'f' + uid();   // samma flytt får samma id hos alla
        return home;
      });
    }
    items.push(['persons', person]);
  });
  for (const [type, a, b, label] of RELATIONS) {
    items.push(['rels', { id: uid(), type, a: ids[a], b: ids[b], label }]);
  }
  for (const [name, lat, lon, area] of PLACES) items.push(['meta', placeRecord(name, { lat, lon, area, from: 'exempel' })]);
  return { items, selected: ids.lars };
}
