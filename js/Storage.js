// Laddar och sparar trädet. Vanligtvis i webbläsarens localStorage, men när appen körs
// som en sida på claude.ai används databasen där, så att trädet finns på alla enheter.

// Ändra inte nyckeln eller formatet { persons, rels, meta }: då försvinner användarnas sparade träd.
const STORAGE_KEY = 'slakttradet-v1';
const COLLECTIONS = ['persons', 'rels', 'meta'];
const DATABASE_TIMEOUT = 10000;   // millisekunder
const BATCH_SIZE = 15;            // antal poster som sparas samtidigt i databasen

export class Storage {
  /**
   * @param tree      trädet som ska laddas och sparas
   * @param onChange  anropas när trädet har laddats eller ändrats och behöver ritas om
   * @param onMessage anropas med (text, millisekunder) när användaren ska få ett meddelande
   * @param getKey    ger nyckeln i localStorage för trädet som är öppet
   */
  constructor(tree, { onChange, onMessage, getKey = () => STORAGE_KEY }) {
    this.tree = tree;
    this.onChange = onChange;
    this.onMessage = onMessage;
    this.getKey = getKey;
    // 'loading', 'local' (localStorage), 'db' (databasen på claude.ai)
    // eller 'shared' (ett träd från en länk, som visas utan att sparas)
    this.mode = 'loading';
    this.db = null;
    this.pending = {};       // "samling/id" → den senaste sparningen av posten
    this.saveFailed = false; // sant när webbläsaren inte kan spara trädet
  }

  /* ---------- ladda ---------- */

  /** Laddar trädet. Använder databasen om den finns och svarar i tid, annars localStorage. */
  async connect() {
    if (!window.claude || !window.claude.use) {
      this.loadLocal();
      return;
    }
    const timeout = setTimeout(() => this.loadLocal(), DATABASE_TIMEOUT);
    let db = null;
    try { db = await window.claude.use('db'); } catch { /* ingen databas, använd localStorage */ }
    if (this.mode !== 'loading') return;   // det tog för lång tid, localStorage används redan
    if (!db) {
      clearTimeout(timeout);
      this.loadLocal();
      return;
    }

    this.db = db;
    this.mode = 'db';
    for (const collection of COLLECTIONS) {
      // Anropas direkt med det som finns, och sedan varje gång något ändras, även från andra enheter.
      db.collection(collection).onSnapshot(snapshot => {
        clearTimeout(timeout);
        const records = {};
        snapshot.docs.forEach(doc => { records[doc.id] = doc.data(); });
        this.tree[collection] = records;
        this.onChange();
      }, () => {
        clearTimeout(timeout);
        this.onMessage('Kunde inte läsa det sparade trädet');
      });
    }
    this.onChange();
  }

  loadLocal() {
    if (this.mode !== 'loading') return;
    this.openTree();
  }

  /** Läser in trädet som är öppet från localStorage, i stället för det som visas nu. */
  openTree() {
    this.mode = 'local';
    this.tree.load({});
    let text = null;
    try { text = localStorage.getItem(this.getKey()); } catch { this.saveFailed = true; /* lagringen är avstängd */ }
    try {
      const data = JSON.parse(text || 'null');
      if (data && data.persons) this.tree.load(data);
    } catch { /* går inte att läsa, börja med ett tomt träd */ }
    this.onChange();
  }

  /* ---------- spara ---------- */

  /** Visar ett träd från en länk. Inget sparas förrän keepShared anropas. */
  showShared(data) {
    this.mode = 'shared';
    this.tree.load(data);
    this.onChange();
  }

  /** Sparar det delade trädet i webbläsaren, under nyckeln som getKey ger. */
  keepShared() {
    this.mode = 'local';
    this.saveLocal();
    this.onChange();
  }

  saveLocal() {
    if (this.mode === 'shared') return;
    try {
      localStorage.setItem(this.getKey(), JSON.stringify(this.tree.toData()));
      this.saveFailed = false;
    } catch {
      this.saveFailed = true;   // lagringen är full eller avstängd, sidan visar en varning
    }
  }

  /** Sparar en post som redan har ändrats i trädet. record är null när posten har tagits bort. */
  save(collection, id, record) {
    if (this.mode !== 'db') {
      this.saveLocal();
      return Promise.resolve();
    }
    // Ändringar av samma post väntar på varandra, så att den senaste alltid gäller.
    const path = collection + '/' + id;
    const previous = this.pending[path] || Promise.resolve();
    return this.pending[path] = previous
      .then(() => record ? this.db.doc(path).set(record) : this.db.doc(path).delete())
      .catch(() => this.onMessage('Kunde inte spara – kontrollera anslutningen'));
  }

  /** Lägger till och sparar många poster på en gång. items är en lista med [samling, post]. */
  async saveAll(items) {
    items.forEach(([collection, record]) => this.tree[collection][record.id] = record);
    if (this.mode !== 'db') {
      this.saveLocal();
      this.onChange();
      return;
    }
    this.onChange();
    const total = items.length;
    for (let i = 0; i < total; i += BATCH_SIZE) {
      const batch = items.slice(i, i + BATCH_SIZE);
      await Promise.all(batch.map(([collection, record]) => this.tree.write(collection, record.id, record)));
      this.onMessage('Sparar ' + Math.min(total, i + BATCH_SIZE) + ' av ' + total + '…', 1500);
    }
    this.onMessage('Klart – ' + total + ' poster sparade');
  }
}
