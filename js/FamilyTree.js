// Släktträdets data: personer och kopplingarna mellan dem.
// Klassen vet inget om webbsidan eller om var trädet sparas.

import { uid, yr } from './utils.js';

/** Efternamnet vid födseln, om det skiljer sig från dagens efternamn. Annars tom text. */
export const born = person =>
  person.birthName && person.birthName.trim().toLowerCase() !== (person.last || '').trim().toLowerCase()
    ? person.birthName.trim()
    : '';

/** Levnadsår, t.ex. "1925–2001", "f. 1952" eller "d. 1970". */
export const years = person => {
  const birth = yr(person.birth), death = yr(person.death);
  if (birth && death) return birth + '–' + death;
  if (birth) return 'f. ' + birth;
  return death ? 'd. ' + death : '';
};

const FULL_SIBLINGS = ['syskon', 'helsyskon', 'biologisk'];
const PARTIAL_SIBLINGS = ['halvsyskon', 'styvsyskon', 'fostersyskon'];

/** Sant för hel- och halvsyskon, men inte för t.ex. styvsyskon. */
export const isBloodSibling = kind => FULL_SIBLINGS.includes(kind) || kind === 'halvsyskon';

/**
 * Vad mitt syskons syskon är för mig. Ett helsyskons halvsyskon är också mitt halvsyskon.
 * Null om det inte går att veta, t.ex. för ett halvsyskons halvsyskon eller ett eget namn på kopplingen.
 */
function combineSiblings(mine, theirs) {
  const isFull = FULL_SIBLINGS.includes(mine), isTheirsFull = FULL_SIBLINGS.includes(theirs);
  if (isFull && isTheirsFull) return 'syskon';
  if (isFull && PARTIAL_SIBLINGS.includes(theirs)) return theirs;
  if (isTheirsFull && PARTIAL_SIBLINGS.includes(mine)) return mine;
  return null;
}

export class FamilyTree {
  /**
   * @param onSave    anropas med (samling, id, post) när något ändras. Posten är null när något tas bort.
   * @param onWarning anropas med en text när en koppling inte går att lägga till.
   */
  constructor({ onSave = () => {}, onWarning = () => {} } = {}) {
    this.onSave = onSave;
    this.onWarning = onWarning;
    this.load({});
  }

  /* ---------- data ---------- */

  /** Byter ut hela trädet. */
  load({ persons, rels, meta }) {
    this.persons = persons || {};
    this.rels = rels || {};   // type är 'parent' (a är förälder till b), 'partner' eller 'sibling'
    this.meta = meta || {};   // meta.settings.home är id för personen som är "jag"
    this.reindex();
  }

  /** Trädet i det format som sparas. */
  toData() {
    return { persons: this.persons, rels: this.rels, meta: this.meta };
  }

  /** Sparar en post i 'persons', 'rels' eller 'meta', eller tar bort den om record är null. */
  write(collection, id, record) {
    if (record) this[collection][id] = record;
    else delete this[collection][id];
    return this.onSave(collection, id, record);
  }

  /** En kopia av trädet med en person och några kopplingar till, för att prova något innan det sparas. */
  copyWith(person, relations) {
    const copy = new FamilyTree();
    copy.load({ persons: { ...this.persons, [person.id]: person }, rels: { ...this.rels }, meta: this.meta });
    relations.forEach(relation => copy.addRel(...relation));
    copy.reindex();
    return copy;
  }

  /** Hur trädet ser ut just nu, så att det går att ångra med restore. */
  snapshot() {
    return { persons: { ...this.persons }, rels: { ...this.rels } };
  }

  /**
   * Lägger tillbaka det som har tagits bort sedan snapshot, på samma plats i ordningen som förut.
   * Ger det som lades tillbaka som en lista med [samling, post], som behöver sparas.
   */
  restore(before) {
    const items = [];
    for (const collection of ['persons', 'rels']) {
      const now = this[collection];
      for (const [id, record] of Object.entries(before[collection])) {
        if (!now[id]) items.push([collection, record]);
      }
      this[collection] = { ...before[collection], ...now };
    }
    return items;
  }

  /* ---------- personer ---------- */

  person(id) {
    return this.persons[id];
  }

  sex(id) {
    return this.person(id)?.sex;
  }

  /** Tilltalsnamn (eller förnamn) och efternamn. */
  name(id) {
    const p = this.person(id);
    if (!p) return 'Okänd';
    return ((p.call || p.first || '') + ' ' + (p.last || '')).trim() || 'Namnlös';
  }

  /** Alla namn i små bokstäver, för sökning. */
  searchText(id) {
    const p = this.person(id);
    return p ? [p.first, p.call, p.last, p.birthName].join(' ').toLowerCase() : '';
  }

  /** Id för personen som är markerad som "jag", eller null. */
  home() {
    const id = this.meta.settings?.home;
    return id && this.person(id) ? id : null;
  }

  /* ---------- släktingar ---------- */

  /**
   * Bygger uppslag från person till föräldrar, barn, partner och syskon.
   * Måste köras när kopplingar har ändrats, innan släktingar slås upp.
   */
  reindex() {
    this.index = { parents: {}, children: {}, partners: {}, siblings: {} };
    this.foundSiblings = new Map();   // svaren från siblings(), så att de inte räknas ut flera gånger
    this.hasLinkedSiblings = false;
    const add = (kind, from, id, r) => (this.index[kind][from] ||= []).push({ id, r });
    for (const r of Object.values(this.rels)) {
      if (!this.person(r.a) || !this.person(r.b)) continue;
      if (r.type === 'parent') {
        add('parents', r.b, r.a, r);
        add('children', r.a, r.b, r);
      } else if (r.type === 'partner') {
        add('partners', r.a, r.b, r);
        add('partners', r.b, r.a, r);
      } else if (r.type === 'sibling') {
        this.hasLinkedSiblings = true;
        add('siblings', r.a, r.b, r);
        add('siblings', r.b, r.a, r);
      }
    }
  }

  // De här fyra ger listor med { id, r }, där r är själva kopplingen.
  parents(id) { return this.index.parents[id] || []; }
  children(id) { return this.index.children[id] || []; }
  partners(id) { return this.index.partners[id] || []; }
  /** Bara syskon som kopplats direkt, inte de som räknas ut från gemensamma föräldrar. */
  linkedSiblings(id) { return this.index.siblings[id] || []; }

  /**
   * Alla syskon, även syskons syskon: är Anna syskon med Bo och Bo med Eva, så är Anna syskon med Eva.
   * Ger { id, kind, r }, där r bara finns för syskon som kopplats direkt.
   */
  siblings(id) {
    if (!this.foundSiblings.has(id)) this.foundSiblings.set(id, this.findSiblings(id));
    return this.foundSiblings.get(id);
  }

  findSiblings(id) {
    const found = new Map(this.closeSiblings(id).map(s => [s.id, s]));
    const queue = [...found.values()];
    while (queue.length) {
      const sibling = queue.shift();
      for (const next of this.closeSiblings(sibling.id)) {
        const kind = combineSiblings(sibling.kind, next.kind);
        if (next.id === id || found.has(next.id) || !kind) continue;
        found.set(next.id, { id: next.id, kind });
        queue.push(found.get(next.id));
      }
    }
    return [...found.values()];
  }

  /** Närmaste syskonen: först de med gemensamma föräldrar, sedan de som kopplats direkt. */
  closeSiblings(id) {
    const myParents = this.parents(id).map(x => x.id), found = new Map();
    for (const parent of myParents) {
      for (const child of this.children(parent)) {
        if (child.id === id || found.has(child.id)) continue;
        const theirParents = this.parents(child.id).map(x => x.id);
        const same = theirParents.length === myParents.length && theirParents.every(x => myParents.includes(x));
        const fullKind = myParents.length > 1 ? 'helsyskon' : 'syskon';
        found.set(child.id, { id: child.id, kind: same ? fullKind : 'halvsyskon' });
      }
    }
    for (const s of this.linkedSiblings(id)) {
      if (!found.has(s.id)) found.set(s.id, { id: s.id, r: s.r, kind: s.r.label || 'syskon' });
    }
    return [...found.values()];
  }

  /** Personen själv och alla förfäder, var och en med vägen dit: Map(id → [id, förälder, …]). */
  ancestors(id) {
    const paths = new Map([[id, [id]]]), queue = [id];
    while (queue.length) {
      const current = queue.shift();
      for (const parent of this.parents(current)) {
        if (paths.has(parent.id)) continue;
        paths.set(parent.id, [...paths.get(current), parent.id]);
        queue.push(parent.id);
      }
    }
    return paths;
  }

  /* ---------- ändringar ---------- */

  /** Lägger till en person och returnerar dess id. */
  addPerson(fields) {
    const person = {
      id: uid(), first: '', last: '', sex: '', birth: '', birthPlace: '', death: '', deathPlace: '',
      notes: '', created: Date.now(), ...fields,
    };
    this.write('persons', person.id, person);
    return person.id;
  }

  /** Personens uppgifter, där det som saknas har fyllts i från fields. Ändrar inte trädet. */
  filledIn(id, fields) {
    const person = { ...this.person(id) };
    for (const [field, value] of Object.entries(fields)) {
      if (value && !person[field]) person[field] = value;
    }
    return person;
  }

  /** Tar bort en person och alla dess kopplingar. */
  removePerson(id) {
    for (const r of Object.values(this.rels)) {
      if (r.a === id || r.b === id) this.write('rels', r.id, null);
    }
    this.write('persons', id, null);
  }

  /** Tar bort alla personer och kopplingar. */
  clear() {
    for (const id of Object.keys(this.rels)) this.write('rels', id, null);
    for (const id of Object.keys(this.persons)) this.write('persons', id, null);
  }

  /** Varför parent inte kan bli förälder till child, som en text att visa. Null om det går bra. */
  parentProblem(parent, child) {
    this.reindex();
    if (parent === child) return this.name(parent) + ' kan inte vara förälder till sig själv';
    if (this.ancestors(parent).has(child)) return this.name(parent) + ' kan inte vara förälder till sin egen förfader';
    return null;
  }

  /** Kopplar ihop två personer. Gör ingenting om kopplingen redan finns. married är vigseldatumet, för gifta. */
  addRel(type, a, b, label, married) {
    if (!a || !b || a === b) return;
    if (type === 'parent') {
      const problem = this.parentProblem(a, b);
      if (problem) {
        this.onWarning(problem);
        return;
      }
    }
    const exists = Object.values(this.rels).some(r => r.type === type &&
      ((r.a === a && r.b === b) || (type !== 'parent' && r.a === b && r.b === a)));
    if (exists) return;
    const rel = { id: uid(), type, a, b, label: label || '' };
    if (married) rel.married = married;
    this.write('rels', rel.id, rel);
  }
}
