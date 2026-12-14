// Startar appen: skapar delarna, kopplar ihop dem och tar emot klick och tangenter.

import { esc } from './utils.js';
import { FamilyTree, years } from './FamilyTree.js';
import { Storage } from './Storage.js';
import { Kinship } from './Kinship.js';
import { Layout } from './Layout.js';
import { Renderer } from './Renderer.js';
import { Panel } from './Panel.js';
import { Dialogs } from './Dialogs.js';
import { AddDialog } from './AddDialog.js';
import { createSampleFamily } from './sampleFamily.js';
import { toast } from './toast.js';

const MAX_SEARCH_HITS = 8;

class App {
  constructor() {
    this.selected = null;   // id för den valda personen
    this.fitted = false;    // sant när trädet har zoomats så att allt syns

    this.tree = new FamilyTree({
      onSave: (collection, id, record) => this.storage.save(collection, id, record),
      onWarning: toast,
    });
    this.storage = new Storage(this.tree, { onChange: () => this.render(), onMessage: toast });
    this.kinship = new Kinship(this.tree);
    this.layout = new Layout(this.tree);
    this.renderer = new Renderer(this.tree, this.kinship, this.layout);
    this.panel = new Panel(this.tree, this.kinship);
    this.dialogs = new Dialogs(this.tree, this.kinship, this);
    this.addDialog = new AddDialog(this.tree, this.kinship, this.dialogs, this);

    this.stats = document.querySelector('#stats');
    this.empty = document.querySelector('#empty');
    this.searchInput = document.querySelector('#q');
    this.searchHits = document.querySelector('#hits');
    this.fileInput = document.querySelector('#openfile');
    this.actions = this.createActions();
  }

  start() {
    document.addEventListener('click', e => this.handleClick(e.target));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') this.handleEscape();
    });
    this.searchInput.addEventListener('input', () => this.showSearchHits());
    this.searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') this.searchHits.querySelector('button')?.click();
    });
    this.fileInput.addEventListener('change', () => this.openFile());
    this.render();
    this.storage.connect();
  }

  /* ---------- visa ---------- */

  /** Ritar om hela sidan. Anropas efter varje ändring. */
  render() {
    if (this.selected && !this.tree.person(this.selected)) this.selected = null;
    this.renderer.update(this.selected);
    this.panel.render(this.selected, this.storage.mode);

    const count = Object.keys(this.tree.persons).length, loading = this.storage.mode === 'loading';
    this.stats.textContent = loading ? 'Laddar…' : this.statsText(count, this.renderer.dims.gens);
    this.empty.hidden = count > 0 || loading;

    // Första gången det finns något att visa: zooma så att hela trädet syns.
    if (!this.fitted && count && !loading) {
      this.fitted = true;
      setTimeout(() => this.renderer.fitAll(), 350);
    }
  }

  statsText(count, generations) {
    if (!count) return 'Inga personer än';
    return count + (count === 1 ? ' person' : ' personer') + ' · '
      + generations + (generations === 1 ? ' generation' : ' generationer');
  }

  /** Väljer en person, och scrollar dit om inte center är false. */
  select(id, center = true) {
    this.selected = id;
    this.render();
    if (center) this.renderer.center(id);
  }

  deselect() {
    this.selected = null;
    this.render();
  }

  showSearchHits() {
    const query = this.searchInput.value.trim().toLowerCase(), { tree } = this;
    if (!query) {
      this.searchHits.hidden = true;
      return;
    }
    const ids = Object.keys(tree.persons).filter(id => tree.searchText(id).includes(query)).slice(0, MAX_SEARCH_HITS);
    this.searchHits.innerHTML = ids.map(id => `<button data-go="${esc(id)}">${esc(tree.name(id))} <small>${esc(years(tree.person(id)))}</small></button>`).join('')
      || '<p class="hint" style="padding:10px 12px;margin:0">Ingen hittades</p>';
    this.searchHits.hidden = false;
  }

  /* ---------- klick och tangenter ---------- */

  /**
   * Alla klick på sidan hamnar här. Vad en knapp gör står i dess data-attribut, t.ex.
   * data-go="id" för att gå till en person eller data-act="edit" för något i createActions.
   */
  handleClick(target) {
    const button = target.closest('[data-go],[data-act],[data-add],[data-lab],[data-un],[data-sex],[data-tab],[data-pick],[data-ek]');
    if (!button) {
      const onBackground = target.closest('#cv') && !target.closest('.zoom,.empty');
      if (target === this.dialogs.overlay) this.dialogs.close();
      else if (onBackground && !this.renderer.dragged && this.selected) this.deselect();
      return;
    }
    const { go, act, add, lab, un, sex, tab, pick, ek } = button.dataset;
    if (go) this.goTo(go, button);
    else if (add) this.addDialog.open(add);            // lägg till en släkting av en viss typ
    else if (lab) this.dialogs.openLabel(lab);         // ändra namn på en koppling
    else if (un) this.confirmUnlink(un);               // ta bort en koppling
    else if (sex != null) this.addDialog.setSex(sex);  // "Mor", "Far" … (tom text betyder "Vet inte")
    else if (tab) this.addDialog.setTab(tab);
    else if (pick) this.addDialog.pick(pick);          // välj någon som redan finns i trädet
    else if (ek) this.dialogs.setExportKind(ek);
    else this.actions[act]?.(button.dataset);
  }

  /** Vad knapparna med data-act gör. De får knappens övriga data-attribut, t.ex. id. */
  createActions() {
    const { dialogs, addDialog, renderer, tree } = this;
    return {
      // sidhuvudet och trädet
      new: () => dialogs.openPerson(),
      sample: () => this.addSampleFamily(),
      openfile: () => this.fileInput.click(),   // visar datorns ruta för att välja fil
      kin: () => dialogs.openKinship(),
      exp: () => dialogs.openExport(),
      imp: () => dialogs.openImport(),
      help: () => dialogs.openHelp(),
      zin: () => renderer.setZoom(renderer.zoom * 1.2),
      zout: () => renderer.setZoom(renderer.zoom / 1.2),
      all: () => renderer.fitAll(),

      // sidopanelen
      edit: () => dialogs.openPerson(this.selected),
      me: () => this.markAsHome(),
      mvl: () => this.moveSibling(-1),
      mvr: () => this.moveSibling(1),
      del: () => dialogs.confirm('Ta bort person?', `${tree.name(this.selected)} och alla kopplingar till personen tas bort. Det går inte att ångra.`, 'delp', this.selected, 'Ta bort'),

      // dialogerna
      close: () => dialogs.close(),
      savep: ({ id }) => dialogs.savePerson(id),
      saveadd: ({ type }) => addDialog.save(type),
      savelab: ({ id }) => dialogs.saveLabel(id),
      swap: () => dialogs.swapKinship(),
      copy: () => dialogs.copyExport(),
      saveexp: () => dialogs.saveExport(),
      doimp: () => dialogs.runImport(),
      wipe: () => dialogs.confirm('Rensa hela trädet?', 'Alla personer och kopplingar raderas. Exportera en säkerhetskopia först om du vill ha kvar något.', 'dowipe', '', 'Radera allt'),

      // efter att man har svarat ja på en fråga
      delp: ({ id }) => this.removePerson(id),
      unlink: ({ id }) => this.unlink(id),
      dowipe: () => this.clearTree(),
    };
  }

  /** Escape stänger det som ligger överst: dialogen, sökträffarna eller panelen. */
  handleEscape() {
    if (this.dialogs.isOpen) this.dialogs.close();
    else if (!this.searchHits.hidden) this.searchHits.hidden = true;
    else if (this.selected) this.deselect();
  }

  goTo(id, button) {
    if (this.renderer.dragged) return;   // slutet på ett drag, inte ett klick
    this.dialogs.close();
    this.searchHits.hidden = true;
    this.searchInput.value = '';
    this.select(id, !button.classList.contains('card'));   // ett kort man klickar på syns redan
  }

  /* ---------- ändra trädet ---------- */

  markAsHome() {
    this.tree.write('meta', 'settings', { id: 'settings', home: this.selected });
    this.render();
    toast('Nu visar korten hur alla är släkt med dig');
  }

  confirmUnlink(relId) {
    const r = this.tree.rels[relId];
    if (!r) return;
    this.dialogs.confirm('Ta bort kopplingen?', `Kopplingen mellan ${this.tree.name(r.a)} och ${this.tree.name(r.b)} tas bort. Personerna finns kvar i trädet.`, 'unlink', relId, 'Ta bort koppling');
  }

  unlink(relId) {
    this.tree.write('rels', relId, null);
    this.dialogs.close();
    this.render();
  }

  removePerson(id) {
    this.dialogs.close();
    this.tree.removePerson(id);
    this.render();
  }

  clearTree() {
    this.dialogs.close();
    this.tree.clear();
    this.render();
    toast('Trädet är rensat');
  }

  /** Flyttar den valda personen ett steg bland sina syskon: -1 åt vänster, 1 åt höger. */
  moveSibling(step) {
    const { tree, selected } = this, { pos } = this.layout;
    const siblings = [selected, ...tree.siblings(selected).map(s => s.id)]
      .filter(id => pos[id] && pos[id].y === pos[selected]?.y)
      .sort((a, b) => pos[a].x - pos[b].x);
    const from = siblings.indexOf(selected), to = from + step;
    if (to < 0 || to >= siblings.length) {
      toast(step < 0 ? 'Står redan längst till vänster' : 'Står redan längst till höger');
      return;
    }
    [siblings[from], siblings[to]] = [siblings[to], siblings[from]];
    siblings.forEach((id, i) => {
      const ord = i * 10;   // ord är användarens egen ordning, se Layout.baseOrder
      if (tree.person(id).ord !== ord) tree.write('persons', id, { ...tree.person(id), ord });
    });
    this.render();
  }

  /** Lägger till importerade poster och zoomar sedan så att allt syns. */
  async importItems(items) {
    this.fitted = false;
    await this.storage.saveAll(items);
  }

  /** Öppnar filen som valdes med "Öppna sparad fil" på den tomma sidan. */
  async openFile() {
    const file = this.fileInput.files[0];
    if (!file) return;
    const text = await file.text();
    this.fileInput.value = '';   // så att samma fil går att välja igen
    await this.dialogs.importText(text);
  }

  addSampleFamily() {
    const { items, selected } = createSampleFamily();
    this.storage.saveAll(items);
    setTimeout(() => {
      this.select(selected, false);
      this.renderer.fitAll();
    }, 50);
    toast('Exempelsläkten Andersson är tillagd – den går att ta bort under Importera');
  }
}

new App().start();
