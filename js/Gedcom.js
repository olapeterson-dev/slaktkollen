// Export och import av trädet, som GEDCOM (standardformatet för släktforskning)
// eller som en säkerhetskopia i JSON.
//
// Importen ändrar inte trädet. Den returnerar en lista med [samling, post], t.ex.
// ['persons', {…}] och ['rels', {…}], som sedan kan sparas. Alla poster får nya id:n.
//
// GEDCOM har inte fält för allt i appen. Det som saknas skrivs i egna fält, som enligt
// standarden ska börja med _ och som andra program hoppar över:
//   _FREL, _MREL  kopplingen till fadern/modern, t.ex. Adopted eller Step (används av flera program)
//   _REL          namnet på en partnerkoppling som inte är gift eller skild, t.ex. sambo
//   _NOREL        föräldrarna har barn ihop men är inte partner
//   _SIBL         syskon som är kopplade direkt, utan gemensamma föräldrar
//   _OCCU         yrket under ett boende (RESI)
//   _MOVE         samma id på boenden där en familj flyttade ihop
// Boenden skrivs som RESI med DATE FROM … TO …, PLAC, NOTE (berättelsen) och SOUR (källan).
// Platser som är placerade på kartan får koordinater i PLAC > MAP > LATI/LONG.
// Vem som är "jag", egen syskonordning och könet Annat följer inte med i GEDCOM.

import { uid } from './utils.js';
import { born } from './FamilyTree.js';
import { canMarry } from './marriages.js';
import { isPlaceRecord, placeRecord, savedPlace } from './journey/places.js';
import { newHomeId } from './journey/homes.js';
import { cleanChapters } from './journey/edits.js';

/* ---------- datum ---------- */

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const twoDigits = n => String(n).padStart(2, '0');

/** "1952-04-18" blir "18 APR 1952", "ca 1952" blir "ABT 1952". */
function toGedcomDate(date) {
  const text = String(date || '').trim();
  let m;
  if (m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)) return `${+m[3]} ${MONTHS[m[2] - 1]} ${m[1]}`;
  if (m = text.match(/^(\d{4})-(\d{2})$/)) return `${MONTHS[m[2] - 1]} ${m[1]}`;
  return text.replace(/^ca\.?\s*/i, 'ABT ').replace(/^före\s*/i, 'BEF ').replace(/^efter\s*/i, 'AFT ');
}

/** Motsatsen till toGedcomDate. */
function fromGedcomDate(date) {
  const text = String(date || '').trim().toUpperCase();
  let m;
  if (m = text.match(/^(\d{1,2}) ([A-Z]{3}) (\d{4})$/)) {
    const month = MONTHS.indexOf(m[2]);
    if (month >= 0) return `${m[3]}-${twoDigits(month + 1)}-${twoDigits(m[1])}`;
  }
  if (m = text.match(/^([A-Z]{3}) (\d{4})$/)) {
    const month = MONTHS.indexOf(m[1]);
    if (month >= 0) return `${m[2]}-${twoDigits(month + 1)}`;
  }
  return text.replace(/^(ABT|ABOUT|EST|CAL)\s+/, 'ca ').replace(/^BEF\s+/, 'före ').replace(/^AFT\s+/, 'efter ');
}

/** Tiden för ett boende: "FROM 1890 TO 1902", "FROM ABT 1890" eller "TO BEF 1902". */
function toGedcomPeriod(from, to) {
  if (from && to) return `FROM ${toGedcomDate(from)} TO ${toGedcomDate(to)}`;
  if (from) return 'FROM ' + toGedcomDate(from);
  return to ? 'TO ' + toGedcomDate(to) : '';
}

/** Motsatsen till toGedcomPeriod. Ger [från, till]. "BET 1890 AND 1902" läses också, som andra program skriver. */
function fromGedcomPeriod(text) {
  const value = String(text || '').trim();
  let m;
  if (m = value.match(/^FROM\s+(.+?)\s+TO\s+(.+)$/i)) return [fromGedcomDate(m[1]), fromGedcomDate(m[2])];
  if (m = value.match(/^FROM\s+(.+)$/i)) return [fromGedcomDate(m[1]), ''];
  if (m = value.match(/^TO\s+(.+)$/i)) return ['', fromGedcomDate(m[1])];
  if (m = value.match(/^BET\s+(.+?)\s+AND\s+(.+)$/i)) return [fromGedcomDate(m[1]), fromGedcomDate(m[2])];
  return [fromGedcomDate(value), ''];
}

/* ---------- kopplingen mellan barn och förälder ---------- */

const PARENT_LABELS = { adoptiv: 'Adopted', styv: 'Step', foster: 'Foster' };
/** Värden i andra program som betyder en vanlig eller okänd förälder. */
const PLAIN_PARENT = ['', 'natural', 'birth', 'biological', 'unknown', 'private'];

const isPlainLabel = label => !label || label === 'biologisk';

/** "adoptiv" blir "Adopted". Egna namn, t.ex. "gudförälder", skrivs som de är. */
const toParentRelation = label => isPlainLabel(label) ? 'Natural' : PARENT_LABELS[label] || label;

/** Motsatsen till toParentRelation. */
function fromParentRelation(value = '') {
  const text = value.toLowerCase();
  if (PLAIN_PARENT.includes(text)) return '';
  const known = Object.keys(PARENT_LABELS).find(label => PARENT_LABELS[label].toLowerCase() === text);
  return known || value;
}

/* ---------- export ---------- */

/** Trädet som en säkerhetskopia, med vem som är "jag", platserna och ändrade kapitel i meta. */
export function toJSON(tree) {
  return JSON.stringify({ persons: tree.persons, rels: tree.rels, meta: tree.meta }, null, 1);
}

/** Trädet som GEDCOM-text. */
export function toGedcom(tree) {
  tree.reindex();
  const ids = Object.keys(tree.persons);
  const personRef = {};   // id → "@I1@"
  ids.forEach((id, i) => personRef[id] = '@I' + (i + 1) + '@');

  const families = collectFamilies(tree, ids);
  const asChild = {}, asParent = {};   // id → familjerna där personen är barn respektive förälder
  for (const family of families) {
    family.parents.forEach(p => (asParent[p] ||= []).push(family));
    family.children.forEach(c => (asChild[c] ||= []).push(family));
  }

  const lines = ['0 HEAD', '1 SOUR Slaktkollen', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8'];
  for (const id of ids) {
    lines.push(...personLines(tree, id, personRef[id], asChild[id] || [], asParent[id] || []));
    lines.push(...siblingLines(tree, id, personRef));
  }
  for (const family of families) lines.push(...familyLines(tree, family, personRef));
  lines.push('0 TRLR');
  return lines.join('\n');
}

/** GEDCOM samlar föräldrar och barn i familjer: en för varje par, och en för föräldrar med barn ihop. */
function collectFamilies(tree, ids) {
  const families = new Map(), keyOf = parents => parents.slice().sort().join('|');
  for (const r of Object.values(tree.rels)) {
    if (r.type === 'partner' && tree.person(r.a) && tree.person(r.b)) {
      families.set(keyOf([r.a, r.b]), { parents: [r.a, r.b], children: [], rel: r });
    }
  }
  for (const id of ids) {
    // En familj har högst två föräldrar. Har barnet fler, t.ex. en styvförälder, får det flera familjer.
    const all = tree.parents(id).map(x => x.id);
    for (let i = 0; i < all.length; i += 2) {
      const parents = all.slice(i, i + 2), key = keyOf(parents);
      if (!families.has(key)) families.set(key, { parents, children: [] });
      families.get(key).children.push(id);
    }
  }
  const list = [...families.values()];
  list.forEach((family, i) => family.ref = '@F' + (i + 1) + '@');
  return list;
}

function personLines(tree, id, ref, asChild, asParent) {
  const p = tree.person(id), birthName = born(p);
  const lines = [`0 ${ref} INDI`, `1 NAME ${p.first || ''} /${p.last || ''}/`];
  if (p.first) lines.push('2 GIVN ' + p.first);
  if (p.last) lines.push('2 SURN ' + p.last);
  if (p.call) lines.push('2 NICK ' + p.call);
  if (birthName) lines.push(`1 NAME ${p.first || ''} /${birthName}/`, '2 TYPE birth', '2 SURN ' + birthName);
  lines.push('1 SEX ' + (p.sex === 'm' ? 'M' : p.sex === 'f' ? 'F' : 'U'));

  const addPlace = place => {
    lines.push('2 PLAC ' + place);
    const saved = savedPlace(tree, place);
    if (saved) lines.push('3 MAP', '4 LATI ' + coordinate(saved.lat, 'N', 'S'), '4 LONG ' + coordinate(saved.lon, 'E', 'W'));
  };
  const addEvent = (tag, date, place) => {
    if (!date && !place) return;
    lines.push('1 ' + tag);
    if (date) lines.push('2 DATE ' + toGedcomDate(date));
    if (place) addPlace(place);
  };
  /** Text på flera rader: första raden efter taggen, resten som CONT en nivå ner. */
  const addText = (level, tag, text) => String(text).split(/\n/)
    .forEach((row, i) => lines.push(i ? `${level + 1} CONT ${row}` : `${level} ${tag} ${row}`));
  addEvent('BIRT', p.birth, p.birthPlace);
  addEvent('DEAT', p.death, p.deathPlace);
  if (p.occupation) lines.push('1 OCCU ' + p.occupation);
  if (p.notes) addText(1, 'NOTE', p.notes);
  for (const home of p.homes || []) {
    if (!home.place) continue;
    lines.push('1 RESI');
    const period = toGedcomPeriod(home.from, home.to);
    if (period) lines.push('2 DATE ' + period);
    addPlace(home.place);
    if (home.occupation) lines.push('2 _OCCU ' + home.occupation);
    if (home.story) addText(2, 'NOTE', home.story);
    if (home.source) addText(2, 'SOUR', home.source);
    if (home.move) lines.push('2 _MOVE ' + home.move);
  }

  for (const family of asChild) {
    lines.push('1 FAMC ' + family.ref);
    const label = tree.parents(id).find(x => family.parents.includes(x.id))?.r.label;
    const pedigree = { adoptiv: 'adopted', foster: 'foster', biologisk: 'birth' }[label];
    if (pedigree) lines.push('2 PEDI ' + pedigree);
  }
  for (const family of asParent) lines.push('1 FAMS ' + family.ref);
  return lines;
}

/** Syskon som är kopplade direkt. ASSO är standardens fält för en koppling mellan två personer. */
function siblingLines(tree, id, personRef) {
  return tree.linkedSiblings(id).filter(x => x.r.a === id).flatMap(({ id: sibling, r }) => [
    '1 ASSO ' + personRef[sibling], '2 RELA ' + (r.label || 'syskon'), '2 _SIBL ' + r.label,
  ]);
}

function familyLines(tree, family, personRef) {
  const lines = [`0 ${family.ref} FAM`], [a, b] = family.parents;
  const [husband, wife] = tree.sex(a) === 'f' || tree.sex(b) === 'm' ? [b, a] : [a, b];
  if (husband) lines.push('1 HUSB ' + personRef[husband]);
  if (wife) lines.push('1 WIFE ' + personRef[wife]);
  const label = family.rel?.label;
  if (canMarry(label)) {
    lines.push('1 MARR');
    if (family.rel.married) lines.push('2 DATE ' + toGedcomDate(family.rel.married));
  }
  if (label === 'skild') lines.push('1 DIV');
  if (family.rel && !canMarry(label)) lines.push('1 _REL ' + label);
  if (!family.rel && husband && wife) lines.push('1 _NOREL');

  for (const child of family.children) {
    lines.push('1 CHIL ' + personRef[child]);
    const labelTo = parent => tree.parents(child).find(x => x.id === parent)?.r.label;
    if ([husband, wife].every(parent => isPlainLabel(labelTo(parent)))) continue;
    if (husband) lines.push('2 _FREL ' + toParentRelation(labelTo(husband)));
    if (wife) lines.push('2 _MREL ' + toParentRelation(labelTo(wife)));
  }
  return lines;
}

/** 55.708 blir "N55.708" och -93.254 blir "W93.254". */
const coordinate = (value, positive, negative) => (value < 0 ? negative : positive) + Math.abs(value);

/** Motsatsen till coordinate. NaN om det inte går att läsa. */
function fromCoordinate(text) {
  const m = String(text || '').trim().match(/^([NSEW])?\s*(-?\d+(?:\.\d+)?)$/i);
  if (!m) return NaN;
  return (/[SW]/i.test(m[1] || '') ? -1 : 1) * +m[2];
}

/* ---------- import ---------- */

/** En familjeflytt får ett nytt id vid import, så att samma fil kan läsas in två gånger utan att flyttarna blandas ihop. */
function moveRenamer() {
  const ids = {};
  return move => move ? ids[move] ||= 'f' + uid() : '';
}

/** Boenden med nya id:n. Bara kända fält, som text. */
function copyHomes(homes, renameMove) {
  if (!Array.isArray(homes)) return null;
  const text = value => String(value ?? '');
  const list = homes.filter(home => home && home.place).map(home => {
    const copy = { id: newHomeId(), place: text(home.place), from: text(home.from), to: text(home.to),
      occupation: text(home.occupation), story: text(home.story), source: text(home.source) };
    if (home.move) copy.move = renameMove(home.move);
    return copy;
  });
  return list.length ? list : null;
}

/**
 * Läser en säkerhetskopia. Kastar ett fel om texten inte är giltig JSON.
 * Personerna får nya id:n, och det i meta som pekar på personer pekar på de nya.
 * Äldre kopior har ingen meta, och de läses som förut.
 */
export function fromJSON(text) {
  const data = JSON.parse(text), newId = {}, items = [], renameMove = moveRenamer();
  for (const p of Object.values(data.persons || {})) {
    const id = uid(), person = { ...p, id }, homes = copyHomes(p.homes, renameMove);
    if (homes) person.homes = homes;
    else delete person.homes;
    newId[p.id] = id;
    items.push(['persons', person]);
  }
  for (const r of Object.values(data.rels || {})) {
    if (newId[r.a] && newId[r.b]) items.push(['rels', { ...r, id: uid(), a: newId[r.a], b: newId[r.b] }]);
  }
  for (const record of Object.values(data.meta || {})) {
    if (record?.id === 'settings' && newId[record.home]) items.push(['meta', { id: 'settings', home: newId[record.home] }]);
    else if (isPlaceRecord(record) && Number.isFinite(record.lat) && Number.isFinite(record.lon)) {
      const place = placeRecord(record.name, record);
      if (place.id === record.id) items.push(['meta', place]);
    } else if (record?.id === 'resa' && typeof record === 'object') {
      items.push(['meta', { id: 'resa', root: newId[record.root] || '', chapters: cleanChapters(record.chapters) }]);
    }
  }
  return items;
}

/** Läser GEDCOM-text. */
export function fromGedcom(text) {
  const records = parseRecords(text), items = [], newId = {}, now = Date.now(), renameMove = moveRenamer();
  let count = 0;
  for (const record of records.filter(r => r.tag === 'INDI')) {
    const person = readPerson(record, now + count++, renameMove);
    newId[record.ref] = person.id;
    items.push(['persons', person]);
  }
  items.push(...readPlaces(records));

  const addRel = (type, a, b, label, married) => items.push(['rels', { id: uid(), type, a, b, label, ...(married ? { married } : {}) }]);

  const byRef = new Map(records.map(r => [r.ref, r]));
  const seen = new Set();   // ett barn kan finnas i flera familjer med samma förälder
  for (const family of records.filter(r => r.tag === 'FAM')) {
    const parents = family.items.filter(x => (x.tag === 'HUSB' || x.tag === 'WIFE') && newId[x.value])
      .map(x => ({ id: newId[x.value], relationTag: x.tag === 'HUSB' ? '_FREL' : '_MREL' }));
    const isCouple = parents.length === 2 && !family.items.some(x => x.tag === '_NOREL');
    if (isCouple) {
      const label = partnerLabel(family), wedding = family.items.find(x => x.tag === 'MARR')?.sub.DATE;
      addRel('partner', parents[0].id, parents[1].id, label, canMarry(label) && wedding ? fromGedcomDate(wedding) : '');
    }

    for (const item of family.items.filter(x => x.tag === 'CHIL' && newId[x.value])) {
      const child = newId[item.value];
      for (const parent of parents) {
        const key = parent.id + '>' + child;
        if (seen.has(key)) continue;
        seen.add(key);
        const relation = item.sub[parent.relationTag] ?? pedigree(byRef.get(item.value), family.ref);
        addRel('parent', parent.id, child, fromParentRelation(relation));
      }
    }
  }

  for (const record of records.filter(r => r.tag === 'INDI')) {
    for (const { tag, value, sub } of record.items) {
      if (tag === 'ASSO' && '_SIBL' in sub && newId[value]) addRel('sibling', newId[record.ref], newId[value], sub._SIBL);
    }
  }
  return items;
}

/** Namnet på kopplingen mellan föräldrarna i en familj. */
function partnerLabel(family) {
  const item = tag => family.items.find(x => x.tag === tag);
  if (item('_REL')) return item('_REL').value;
  return item('DIV') ? 'skild' : item('MARR') ? 'gift' : 'partner';
}

/** Standardens fält för barnets koppling till en familj: adopted, foster eller birth. Gäller båda föräldrarna. */
function pedigree(child, familyRef) {
  return child.items.find(x => x.tag === 'FAMC' && x.value === familyRef)?.sub.PEDI;
}

/** Platser med koordinater (PLAC > MAP) i filen, som poster i meta. Samma namn tas bara en gång. */
function readPlaces(records) {
  const places = new Map();
  const visit = node => {
    if (node.tag === 'PLAC' && node.value) {
      const map = node.children.find(child => child.tag === 'MAP');
      const lat = fromCoordinate(map?.children.find(child => child.tag === 'LATI')?.value);
      const lon = fromCoordinate(map?.children.find(child => child.tag === 'LONG')?.value);
      const record = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
        ? placeRecord(node.value, { lat, lon, from: 'gedcom' }) : null;
      if (record && !places.has(record.id)) places.set(record.id, record);
    }
    node.children.forEach(visit);
  };
  records.filter(r => r.tag === 'INDI').forEach(record => record.items.forEach(visit));
  return [...places.values()].map(place => ['meta', place]);
}

/**
 * Delar upp GEDCOM-text i poster: { ref: '@I1@', tag: 'INDI', items: [{ tag, value, sub, children }] }.
 * items är raderna på nivå 1 och sub är raderna på nivå 2 under dem (bara den första med varje tagg).
 * children är alla rader en nivå ner, som { tag, value, children }, hur djupt det än går.
 * Lång text är uppdelad: CONT fortsätter på en ny rad och CONC på samma rad.
 */
function parseRecords(text) {
  const records = {};
  let record = null;
  const open = [];   // raden som är öppen på varje nivå
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?:\s(.*))?$/);
    if (!m) continue;
    const level = +m[1], ref = m[2], tag = m[3], value = (m[4] || '').trim();
    if (level === 0) {
      record = ref ? { ref, tag, items: [] } : null;
      if (record) records[ref] = record;
      open.length = 0;
      continue;
    }
    const parent = level === 1 ? record : open[level - 1];
    if (!parent) continue;
    if (level > 1 && (tag === 'CONT' || tag === 'CONC')) {
      parent.value += (tag === 'CONT' ? '\n' : '') + (m[4] || '');
      continue;
    }
    const node = { tag, value, children: [] };
    if (level === 1) {
      node.sub = {};
      record.items.push(node);
    } else {
      parent.children.push(node);
      if (level === 2 && !(tag in parent.sub)) parent.sub[tag] = value;
    }
    open[level] = node;
    open.length = level + 1;
  }
  return Object.values(records);
}

/** Ett boende (RESI). Null om det inte har någon plats. Hänvisningar till andra poster, t.ex. @S1@, hoppas över. */
function readHome(item, renameMove) {
  const child = tag => item.children.find(x => x.tag === tag)?.value || '';
  const notPointer = text => /^@[^@]+@$/.test(text) ? '' : text;
  const place = child('PLAC') || child('ADDR');
  if (!place) return null;
  const [from, to] = fromGedcomPeriod(child('DATE'));
  const home = { id: newHomeId(), place, from, to, occupation: child('_OCCU'), story: notPointer(child('NOTE')), source: notPointer(child('SOUR')) };
  if (child('_MOVE')) home.move = renameMove(child('_MOVE'));
  return home;
}

function readPerson(record, created, renameMove) {
  const item = tag => record.items.find(x => x.tag === tag);
  const surnameIn = text => (text.match(/\/(.*)\//) || [])[1];   // efternamnet står mellan snedstreck
  const names = record.items.filter(x => x.tag === 'NAME');
  const name = names.find(x => (x.sub.TYPE || '').toLowerCase() !== 'birth') || names[0];
  const birthName = names.find(x => x !== name);
  const fullName = name?.value || '';
  return {
    id: uid(),
    first: (name?.sub.GIVN || fullName.replace(/\/.*\//, '')).trim(),
    last: (name?.sub.SURN || surnameIn(fullName) || '').trim(),
    call: name?.sub.NICK || '',
    birthName: birthName ? (birthName.sub.SURN || surnameIn(birthName.value) || '').trim() : '',
    sex: { M: 'm', F: 'f' }[item('SEX')?.value] || '',
    birth: fromGedcomDate(item('BIRT')?.sub.DATE),
    birthPlace: item('BIRT')?.sub.PLAC || '',
    death: fromGedcomDate(item('DEAT')?.sub.DATE),
    deathPlace: item('DEAT')?.sub.PLAC || '',
    occupation: record.items.filter(x => x.tag === 'OCCU' && x.value).map(x => x.value).join(', '),   // man kan ha haft flera
    notes: item('NOTE')?.value || '',
    created,
    ...homesOf(record, renameMove),
  };
}

/** { homes } om personen har boenden, annars inget, så att personer utan boenden ser ut som förut. */
function homesOf(record, renameMove) {
  const homes = record.items.filter(x => x.tag === 'RESI').map(x => readHome(x, renameMove)).filter(Boolean);
  return homes.length ? { homes } : {};
}
