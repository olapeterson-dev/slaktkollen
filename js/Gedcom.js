// Export och import av trädet, som GEDCOM (standardformatet för släktforskning)
// eller som en säkerhetskopia i JSON.
//
// Importen ändrar inte trädet. Den returnerar en lista med [samling, post], t.ex.
// ['persons', {…}] och ['rels', {…}], som sedan kan sparas. Alla poster får nya id:n.
//
// GEDCOM rymmer inte allt i appen. Vid import försvinner bl.a. sambo, adoptiv och
// syskon utan föräldrar. Säkerhetskopian i JSON behåller alla personer och kopplingar.

import { uid } from './utils.js';
import { born } from './FamilyTree.js';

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

/* ---------- export ---------- */

/** Trädet som en säkerhetskopia. */
export function toJSON(tree) {
  return JSON.stringify({ persons: tree.persons, rels: tree.rels }, null, 1);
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
  for (const id of ids) lines.push(...personLines(tree, id, personRef[id], asChild[id] || [], asParent[id] || []));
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
    const parents = tree.parents(id).map(x => x.id).slice(0, 2);
    if (!parents.length) continue;
    const key = keyOf(parents);
    if (!families.has(key)) families.set(key, { parents, children: [] });
    families.get(key).children.push(id);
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

  const addEvent = (tag, date, place) => {
    if (!date && !place) return;
    lines.push('1 ' + tag);
    if (date) lines.push('2 DATE ' + toGedcomDate(date));
    if (place) lines.push('2 PLAC ' + place);
  };
  addEvent('BIRT', p.birth, p.birthPlace);
  addEvent('DEAT', p.death, p.deathPlace);
  if (p.notes) p.notes.split(/\n/).forEach((text, i) => lines.push((i ? '2 CONT ' : '1 NOTE ') + text));

  for (const family of asChild) {
    lines.push('1 FAMC ' + family.ref);
    const label = tree.parents(id).find(x => family.parents.includes(x.id))?.r.label;
    const pedigree = { adoptiv: 'adopted', foster: 'foster', biologisk: 'birth' }[label];
    if (pedigree) lines.push('2 PEDI ' + pedigree);
  }
  for (const family of asParent) lines.push('1 FAMS ' + family.ref);
  return lines;
}

function familyLines(tree, family, personRef) {
  const lines = [`0 ${family.ref} FAM`], [a, b] = family.parents;
  const [husband, wife] = tree.sex(a) === 'f' || tree.sex(b) === 'm' ? [b, a] : [a, b];
  if (husband) lines.push('1 HUSB ' + personRef[husband]);
  if (wife) lines.push('1 WIFE ' + personRef[wife]);
  const label = family.rel?.label;
  if (label === 'gift' || label === 'skild') lines.push('1 MARR');
  if (label === 'skild') lines.push('1 DIV');
  family.children.forEach(c => lines.push('1 CHIL ' + personRef[c]));
  return lines;
}

/* ---------- import ---------- */

/** Läser en säkerhetskopia. Kastar ett fel om texten inte är giltig JSON. */
export function fromJSON(text) {
  const data = JSON.parse(text), newId = {}, items = [];
  for (const p of Object.values(data.persons || {})) {
    const id = uid();
    newId[p.id] = id;
    items.push(['persons', { ...p, id }]);
  }
  for (const r of Object.values(data.rels || {})) {
    if (newId[r.a] && newId[r.b]) items.push(['rels', { ...r, id: uid(), a: newId[r.a], b: newId[r.b] }]);
  }
  return items;
}

/** Läser GEDCOM-text. */
export function fromGedcom(text) {
  const records = parseRecords(text), items = [], newId = {}, now = Date.now();
  let count = 0;
  for (const record of records.filter(r => r.tag === 'INDI')) {
    const person = readPerson(record, now + count++);
    newId[record.ref] = person.id;
    items.push(['persons', person]);
  }

  const seen = new Set();
  for (const record of records.filter(r => r.tag === 'FAM')) {
    const has = tag => record.items.some(x => x.tag === tag);
    const parents = record.items.filter(x => x.tag === 'HUSB' || x.tag === 'WIFE').map(x => newId[x.value]).filter(Boolean);
    if (parents.length === 2) {
      const label = has('DIV') ? 'skild' : has('MARR') ? 'gift' : 'partner';
      items.push(['rels', { id: uid(), type: 'partner', a: parents[0], b: parents[1], label }]);
    }
    for (const child of record.items.filter(x => x.tag === 'CHIL').map(x => newId[x.value])) {
      for (const parent of parents) {
        const key = parent + '>' + child;
        if (!child || seen.has(key)) continue;
        seen.add(key);
        items.push(['rels', { id: uid(), type: 'parent', a: parent, b: child, label: '' }]);
      }
    }
  }
  return items;
}

/**
 * Delar upp GEDCOM-text i poster: { ref: '@I1@', tag: 'INDI', items: [{ tag, value, sub }] }.
 * items är raderna på nivå 1 och sub är raderna på nivå 2 under dem. Djupare nivåer läses inte.
 */
function parseRecords(text) {
  const records = {};
  let record = null, item = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?:\s(.*))?$/);
    if (!m) continue;
    const level = +m[1], ref = m[2], tag = m[3], value = (m[4] || '').trim();
    if (level === 0) {
      record = ref ? { ref, tag, items: [] } : null;
      if (record) records[ref] = record;
      item = null;
    } else if (level === 1 && record) {
      item = { tag, value, sub: {} };
      record.items.push(item);
    } else if (level === 2 && item && !(tag in item.sub)) {
      item.sub[tag] = value;
    }
  }
  return Object.values(records);
}

function readPerson(record, created) {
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
    notes: item('NOTE')?.value || '',
    created,
  };
}
