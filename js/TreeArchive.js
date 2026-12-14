// Håller reda på användarens alla träd: vad de heter, var de är sparade och vilket som är öppet.
// Själva träden laddas och sparas av Storage.
//
// Det första trädet ligger kvar under samma nyckel som innan man kunde ha flera.
// De andra får samma nyckel med sitt id efter, och är sparade i samma format.

import { uid } from './utils.js';

const LIST_KEY = 'slakttradet-lista';   // { active: id, trees: [{ id, name }] }
const TREE_KEY = 'slakttradet-v1', REMINDER_KEY = 'slakttradet-kopia';
const FIRST = 'main';
export const MAX_NAME_LENGTH = 40;

export class TreeArchive {
  constructor() {
    this.trees = [{ id: FIRST, name: 'Mitt träd' }];
    this.active = this.read() || this.trees[0].id;
  }

  /** Läser listan på nytt, eftersom den kan ha ändrats i en annan flik. Ger trädet som var öppet senast. */
  read() {
    try {
      const list = JSON.parse(localStorage.getItem(LIST_KEY) || 'null');
      if (!list?.trees?.length) return null;
      this.trees = list.trees;
      return this.find(list.active) ? list.active : null;
    } catch {
      return null;   // går inte att läsa, behåll listan som den är
    }
  }

  /** Sparar listan. Ger false om det inte går. */
  write() {
    try {
      localStorage.setItem(LIST_KEY, JSON.stringify({ active: this.active, trees: this.trees }));
      return true;
    } catch {
      return false;
    }
  }

  find(id) {
    return this.trees.find(tree => tree.id === id);
  }
  get activeName() {
    return this.find(this.active)?.name || '';
  }

  /** Nyckeln i localStorage för ett träd, och för påminnelsen om säkerhetskopia av det. */
  keyOf(id) {
    return id === FIRST ? TREE_KEY : TREE_KEY + '-' + id;
  }
  reminderKeyOf(id) {
    return id === FIRST ? REMINDER_KEY : REMINDER_KEY + '-' + id;
  }

  /** Antal personer i ett sparat träd. */
  countPersons(id) {
    try {
      return Object.keys(JSON.parse(localStorage.getItem(this.keyOf(id)) || '{}').persons || {}).length;
    } catch {
      return 0;
    }
  }

  /* ---------- ändringar ---------- */

  open(id) {
    this.active = id;
    this.write();
  }

  /** Skapar ett tomt träd och ger dess id, eller null om det inte går att spara. */
  create(name) {
    this.read();
    const tree = { id: uid(), name: cleanName(name) || 'Träd ' + (this.trees.length + 1) };
    this.trees.push(tree);
    if (this.write()) return tree.id;
    this.trees.pop();
    return null;
  }

  rename(id, name) {
    this.read();
    const tree = this.find(id);
    if (tree && cleanName(name)) tree.name = cleanName(name);
    this.write();
  }

  /** Tar bort ett träd. Ger det som behövs för att ångra med restore. */
  remove(id) {
    this.read();
    const index = this.trees.findIndex(tree => tree.id === id), [tree] = this.trees.splice(index, 1);
    const content = localStorage.getItem(this.keyOf(id));
    this.write();
    localStorage.removeItem(this.keyOf(id));
    localStorage.removeItem(this.reminderKeyOf(id));
    return { tree, index, content };
  }

  restore({ tree, index, content }) {
    this.read();
    if (content !== null) localStorage.setItem(this.keyOf(tree.id), content);
    this.trees.splice(index, 0, tree);
    this.write();
  }
}

const cleanName = name => String(name || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH);
