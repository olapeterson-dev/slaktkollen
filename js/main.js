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
import { BackupReminder } from './BackupReminder.js';
import { TreeArchive } from './TreeArchive.js';
import { isShareLink, readShareLink } from './shareLink.js';
import { TreesDialog } from './TreesDialog.js';
import { MarriagesDialog } from './MarriagesDialog.js';
import { marriageSuggestions } from './marriages.js';
import { createSampleFamily } from './sampleFamily.js';
import { toast } from './toast.js';
import { searchPersons } from './search.js';
import { BIG_TREE, VIEWS, visiblePersons, openKey } from './visible.js';

const MAX_SEARCH_HITS = 8;
const UNDO_TIME = 10000;             // millisekunder
const MIN_PERSONS_FOR_REMINDER = 3;  // påminn inte om kopia av ett nästan tomt träd

/** Början på en länk till en resa. Koden för att läsa den laddas först när en sådan länk öppnas. */
const JOURNEY_LINK = '#r1=';

class App {
  constructor() {
    this.selected = null;   // id för den valda personen
    this.chosenView = null; // 'near', 'ancestors' eller 'all', eller null när användaren inte har valt
    this.focus = null;      // personen som vyn visar släkten kring, eller null för "jag"
    this.fitted = false;    // sant när trädet har zoomats så att allt syns
    this.sharedName = '';   // namnet på trädet som kom från en länk
    this.undoAction = null; // lägger tillbaka det som togs bort senast
    this.archive = new TreeArchive();
    this.backup = new BackupReminder(this.archive.reminderKeyOf(this.archive.active));

    this.tree = new FamilyTree({
      onSave: (collection, id, record) => {
        this.treeChanged();
        return this.storage.save(collection, id, record);
      },
      onWarning: toast,
    });
    this.storage = new Storage(this.tree, {
      onChange: () => this.render(),
      onMessage: toast,
      getKey: () => this.archive.keyOf(this.archive.active),
    });
    this.kinship = new Kinship(this.tree);
    this.layout = new Layout(this.tree);
    this.renderer = new Renderer(this.tree, this.kinship, this.layout);
    this.panel = new Panel(this.tree, this.kinship, () => this.deselect());
    this.dialogs = new Dialogs(this.tree, this.kinship, this);
    this.addDialog = new AddDialog(this.tree, this.kinship, this.dialogs, this);
    this.treesDialog = new TreesDialog(this.archive, this.dialogs, this);

    this.marriagesDialog = new MarriagesDialog(this.tree, this.dialogs);

    this.stats = document.querySelector('#stats');
    this.weddingsButton = document.querySelector('#weddings');
    this.views = document.querySelector('#views');
    this.empty = document.querySelector('#empty');
    this.notice = document.querySelector('#notice');
    this.treesButton = document.querySelector('header [data-act=trees]');
    this.menu = document.querySelector('#menu');
    this.menuButton = document.querySelector('#menubtn');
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
    this.searchInput.addEventListener('focus', () => this.showSearchHits());
    this.searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') this.searchHits.querySelector('button')?.click();
    });
    this.fileInput.addEventListener('change', () => this.openFile());
    window.addEventListener('hashchange', () => this.openSharedTree());   // en ny länk i samma flik
    this.render();
    this.load();
  }

  /** Visar trädet från länken om det finns ett, annars användarens eget. */
  async load() {
    if (await this.openSharedTree()) return;
    await this.storage.connect();
    this.startReminder();
  }

  /** Träd som aldrig har haft någon påminnelse om säkerhetskopia: börja räkna nu. */
  startReminder() {
    if (this.storage.mode === 'shared') return;
    if (!this.backup.isKnown && Object.keys(this.tree.persons).length) this.backup.treeChanged();
  }

  /** Trädet har ändrats. Ett delat träd är inte användarens eget och behöver ingen säkerhetskopia. */
  treeChanged() {
    if (this.storage.mode !== 'shared') this.backup.treeChanged();
  }

  /* ---------- visa ---------- */

  /** Ritar om hela sidan. Anropas efter varje ändring. */
  render() {
    if (this.selected && !this.tree.person(this.selected)) this.selected = null;
    this.renderer.matches = this.searchMatches();   // trädet kan ha ändrats sedan man sökte
    this.tree.reindex();
    const count = Object.keys(this.tree.persons).length, { view, focusPerson } = this;
    const visible = count ? visiblePersons(this.tree, view, focusPerson, this.renderer.opened) : null;
    this.renderer.nearFocus = view === 'near' && count ? focusPerson : null;
    this.renderer.update(this.selected, visible);
    this.panel.render(this.selected, this.storage.mode, view !== 'all' && this.selected !== focusPerson);
    this.renderViews(count, view, focusPerson);
    const weddings = marriageSuggestions(this.tree).length;   // valet i menyn finns bara när det finns något att föreslå
    this.weddingsButton.hidden = !weddings;
    this.weddingsButton.textContent = `Vigseldatum (${weddings})`;

    const loading = this.storage.mode === 'loading';
    this.stats.textContent = loading ? 'Laddar…' : [this.treeName, visible ? `Visar ${visible.size} av ${count} personer` : this.statsText(count, this.renderer.dims.gens)].filter(Boolean).join(' · ');
    this.treesButton.hidden = this.storage.mode === 'db';   // databasen på claude.ai har bara ett träd
    this.empty.hidden = count > 0 || loading;
    this.renderNotice(count);

    // Första gången det finns något att visa: zooma så att hela trädet syns.
    if (!this.fitted && count && !loading) {
      this.fitted = true;
      setTimeout(() => this.renderer.fitAll(this.focusPerson), 350);
    }
  }

  /** Vyn som visas. Ett stort träd börjar med de närmaste, ett litet visas helt. */
  get view() {
    return this.chosenView || (Object.keys(this.tree.persons).length > BIG_TREE ? 'near' : 'all');
  }

  /** Personen i mitten av vyn: den man har valt att visa släkten kring, annars "jag", annars den som lades till först. */
  get focusPerson() {
    const { tree } = this;
    if (this.focus && tree.person(this.focus)) return this.focus;
    return tree.home() || Object.values(tree.persons).sort((a, b) => (a.created || 0) - (b.created || 0))[0]?.id || null;
  }

  /** Knapparna för att välja vy, och vem vyn handlar om. */
  renderViews(count, view, focusPerson) {
    this.views.parentElement.hidden = !count;
    this.renderer.view.classList.toggle('part', view !== 'all');
    const start = this.tree.home(), away = view !== 'all' && start && start !== focusPerson;
    this.views.innerHTML = Object.entries(VIEWS).map(([id, text]) =>
      `<button data-view="${id}" aria-pressed="${id === view}">${text}</button>`).join('')
      + (view === 'all' ? '' : `<p>kring <b>${esc(this.tree.name(focusPerson))}</b></p>`)
      + (away ? `<button data-around="${esc(start)}">Till mig</button>` : '')
      + (this.renderer.cards.querySelector('.more[aria-expanded=true]') ? '<button data-act="foldall">Dölj alla</button>' : '');
  }

  /** Byter vy. */
  setView(view) {
    if (view !== 'all' && this.selected) this.focus = this.selected;
    this.renderer.opened.clear();
    this.chosenView = view;
    this.render();
    this.renderer.fitAll(this.focusPerson);
  }

  /** Visar släkten kring en person. */
  showAround(id) {
    if (this.renderer.dragged) return;
    this.renderer.opened.clear();
    this.focus = id;
    if (this.view === 'all') this.chosenView = 'near';
    this.render();
    this.renderer.fitAll(id);
  }

  /** Fliken på ett kort: visar släkten uppåt eller barnen, eller döljer dem igen. side står i openKey i visible.js. */
  toggleTab(side, id) {
    const { renderer } = this, { opened } = renderer, key = openKey(side, id);
    if (renderer.dragged) return;
    const before = opened.get(key), open = !before, place = before || renderer.placeOf(id);   // dölj: tillbaka dit man var
    if (open) opened.set(key, place);
    else opened.delete(key);
    this.render();
    if (this.selected && !renderer.visible.has(this.selected)) {   // den valda doldes, så välj kortet med fliken
      this.selected = id;
      this.render();
    }
    renderer.keepPlace(id, place, open ? side : null);
  }

  /** Stänger alla öppnade flikar, så att vyn blir som från början. */
  foldAll() {
    this.renderer.opened.clear();
    this.render();
    if (this.selected && !this.renderer.visible?.has(this.selected)) this.deselect();   // den valda doldes
    this.renderer.fitAll(this.focusPerson);
  }

  /** Raden under sidhuvudet: en varning om trädet inte sparas, eller en påminnelse om säkerhetskopia. */
  renderNotice(count) {
    const { mode, saveFailed } = this.storage, isLocal = mode === 'local';
    const saveButton = '<button class="btn pri" data-act="backup">Spara säkerhetskopia</button>';
    let html = '';
    if (mode === 'shared') {
      const name = this.sharedName ? `: ${esc(this.sharedName)}` : '';
      const replay = this.sharedJourney ? '<button class="btn" data-act="journeyreplay">Visa resan igen</button>' : '';
      html = `<p><b>Du tittar på ${this.sharedJourney ? 'en delad resa' : 'ett delat släktträd'}${name}.</b> Spara det bland dina träd om du vill ha det kvar eller ändra i det.</p>${replay}<button class="btn pri" data-act="keepshared">Spara i Mina träd</button><button class="btn ghost" data-act="leaveshared">Till mitt eget träd</button>`;
    } else if (isLocal && saveFailed) {
      html = `<p><b>Trädet sparas inte.</b> Webbläsarens lagring är full eller avstängd. Spara en säkerhetskopia innan du stänger sidan, annars försvinner dina ändringar.</p>${count ? saveButton : ''}`;
    } else if (isLocal && this.backup.isDue && count >= MIN_PERSONS_FOR_REMINDER) {
      html = `<p><b>Dags för en säkerhetskopia?</b> Trädet finns bara i den här webbläsaren, och du har ändringar som inte är sparade i någon fil.</p>${saveButton}<button class="btn ghost" data-act="snooze">Påminn mig senare</button>`;
    }
    this.notice.hidden = !html;
    if (this.noticeHtml !== html) this.notice.innerHTML = this.noticeHtml = html;
  }

  /** Namnet på trädet som är öppet. Tomt om det bara finns ett, då behövs inget namn. */
  get treeName() {
    if (this.storage.mode === 'shared') return this.sharedName;
    return this.storage.mode === 'local' && this.archive.trees.length > 1 ? this.archive.activeName : '';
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
    const { visible } = this.renderer;
    if (visible && !visible.has(id)) this.showAround(id);   // personen syns inte i vyn, så flytta den dit
    else if (center || !this.renderer.isInView(id)) this.renderer.center(id);   // panelen kan ha täckt kortet
  }

  deselect() {
    this.selected = null;
    this.render();
  }

  /** Id för alla som matchar sökningen, eller null när ingen söker. */
  searchMatches() {
    const query = this.searchInput.value.trim();
    return query ? new Set(searchPersons(this.tree, query).map(hit => hit.id)) : null;
  }

  /**
   * Visar träffarna under sökrutan och markerar dem i trädet. Man kan söka på namn, ort, yrke
   * eller ett ord i anteckningarna. Markeringen ligger kvar tills sökrutan töms.
   */
  showSearchHits() {
    const query = this.searchInput.value.trim(), { tree } = this;
    const hits = searchPersons(tree, query);
    this.renderer.setMatches(query ? new Set(hits.map(hit => hit.id)) : null);
    if (!query) {
      this.searchHits.hidden = true;
      return;
    }
    const shown = hits.slice(0, MAX_SEARCH_HITS), more = hits.length - shown.length;
    const head = hits.length
      ? `<p class="hits-head">${hits.length === 1 ? '1 person' : hits.length + ' personer'}${this.renderer.visible ? '' : ' – markerade i trädet'}</p>` : '';
    this.searchHits.innerHTML = head + (shown.map(({ id, found }) =>
      `<button data-go="${esc(id)}">${esc(tree.name(id))} <small>${esc(found || years(tree.person(id)))}</small></button>`).join('')
      || '<p class="hint" style="padding:10px 12px;margin:0">Ingen hittades</p>')
      + (more > 0 ? `<p class="hits-more">och ${more} till</p>` : '');
    this.searchHits.hidden = false;
  }

  /** Tömmer sökrutan och tar bort markeringen i trädet. */
  clearSearch() {
    this.searchInput.value = '';
    this.searchHits.hidden = true;
    this.renderer.setMatches(null);
  }

  /** Öppnar eller stänger menyn i sidhuvudet. */
  toggleMenu(open) {
    this.menu.hidden = !open;
    this.menuButton.setAttribute('aria-expanded', open);
  }

  /* ---------- klick och tangenter ---------- */

  /**
   * Alla klick på sidan hamnar här. Vad en knapp gör står i dess data-attribut, t.ex.
   * data-go="id" för att gå till en person eller data-act="edit" för något i createActions.
   */
  handleClick(target) {
    if (!target.closest('#menubtn')) this.toggleMenu(false);
    if (!target.closest('.srch')) this.searchHits.hidden = true;   // träffarna stängs, men markeringen ligger kvar
    const button = target.closest('[data-go],[data-act],[data-add],[data-lab],[data-un],[data-sex],[data-tab],[data-pick],[data-ek],[data-view],[data-around],[data-unfold]');
    if (!button) {
      const onBackground = target.closest('#cv') && !target.closest('.zoom,.empty');
      if (target === this.dialogs.overlay) this.dialogs.close();
      else if (onBackground && !this.renderer.dragged && this.selected) this.deselect();
      return;
    }
    const { go, act, add, lab, un, sex, tab, pick, ek, view, around, unfold } = button.dataset;
    if (go) this.goTo(go, button);
    else if (view) this.setView(view);
    else if (around) this.showAround(around);          // visa släkten kring en person
    else if (unfold) this.toggleTab(unfold, button.dataset.id);   // visa eller dölj fler från ett kort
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
      menu: () => this.toggleMenu(this.menu.hidden),
      sample: () => this.addSampleFamily(),
      openfile: () => this.fileInput.click(),   // visar datorns ruta för att välja fil
      trees: () => this.treesDialog.open(),
      kin: () => dialogs.openKinship(),
      weddings: () => this.marriagesDialog.open(),
      saveweddings: () => this.saveWeddings(),
      usewedding: ({ date }) => dialogs.useWedding(date),
      exp: () => dialogs.openExport(),
      imp: () => dialogs.openImport(),
      help: () => dialogs.openHelp(),
      journey: () => this.openJourney(),
      journeytree: ({ id }) => this.openJourney(id),
      journeyreplay: () => this.replayJourney(),
      journeygo: () => this.startJourney(),
      journeyopt: ({ i, j }) => this.prepare?.pickOption(+i, +j),
      journeyagain: ({ i }) => this.prepare?.again(+i),
      journeymap: ({ i }) => this.prepare?.openMap(+i),
      zin: () => renderer.setZoom(renderer.zoom * 1.2),
      zout: () => renderer.setZoom(renderer.zoom / 1.2),
      all: () => renderer.fitAll(this.focusPerson),
      foldall: () => this.foldAll(),

      // sidopanelen
      sheet: () => this.panel.toggleTall(),
      morenotes: () => this.panel.toggleNotes(),
      closepanel: () => this.deselect(),
      edit: () => dialogs.openPerson(this.selected),
      me: () => this.markAsHome(),
      mvl: () => this.moveSibling(-1),
      mvr: () => this.moveSibling(1),
      del: () => dialogs.confirm('Ta bort person?', `${tree.name(this.selected)} och alla kopplingar till personen tas bort.`, 'delp', this.selected, 'Ta bort'),

      // meddelanden
      undo: () => this.undo(),
      backup: () => {
        dialogs.exportKind = 'json';
        dialogs.openExport();
      },
      snooze: () => {
        this.backup.snooze();
        this.render();
      },

      // ett träd från en länk
      keepshared: () => this.keepSharedTree(),
      leaveshared: () => this.showTree(this.archive.active),

      // mina träd
      newtree: () => this.createTree(this.treesDialog.newName),
      opentree: ({ id }) => this.openTree(id),
      deltree: ({ id }) => dialogs.confirm('Ta bort trädet?', `${this.archive.find(id).name} och alla personer i det tas bort. Dina andra träd påverkas inte.`, 'deltreeyes', id, 'Ta bort'),
      deltreeyes: ({ id }) => this.removeTree(id),

      // dialogerna
      close: () => dialogs.close(),
      savep: answers => dialogs.savePerson(answers),
      saveadd: answers => addDialog.save(answers),
      savelab: ({ id }) => dialogs.saveLabel(id),
      swap: () => dialogs.swapKinship(),
      copy: () => dialogs.copyExport(),
      saveexp: () => dialogs.saveExport(),
      doimp: () => dialogs.runImport(),
      wipe: () => dialogs.confirm('Rensa hela trädet?', 'Alla personer och kopplingar raderas. Exportera en säkerhetskopia först om du vill ha kvar något.', 'dowipe', '', 'Radera allt'),

      // boenden i dialogen Redigera person
      homeadd: () => dialogs.homes?.add(),
      homeedit: ({ id }) => dialogs.homes?.edit(id),
      homedel: ({ id }) => dialogs.homes?.remove(id),
      homeok: () => dialogs.homes?.apply(),
      homecancel: () => dialogs.homes?.cancel(),
      placepick: ({ i }) => dialogs.homes?.pickSuggestion(+i),
      placeopt: ({ i }) => dialogs.homes?.pickOption(+i),
      placeagain: () => dialogs.homes?.replace(),
      placemap: () => dialogs.homes?.openMap(),

      // efter att man har svarat ja på en fråga
      delp: ({ id }) => this.removePerson(id),
      unlink: ({ id }) => this.unlink(id),
      dowipe: () => this.clearTree(),
    };
  }

  /** Escape stänger det som ligger överst: dialogen, menyn, sökträffarna eller panelen. */
  handleEscape() {
    if (this.dialogs.isOpen) this.dialogs.close();
    else if (!this.menu.hidden) {
      this.toggleMenu(false);
      this.menuButton.focus();
    } else if (!this.searchHits.hidden) this.searchHits.hidden = true;
    else if (this.selected) this.deselect();
    else if (this.searchInput.value) this.clearSearch();
  }

  goTo(id, button) {
    if (this.renderer.dragged) return;   // slutet på ett drag, inte ett klick
    this.dialogs.close();
    this.searchHits.hidden = true;   // sökningen ligger kvar, så att träffarna är markerade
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
    this.remove('Kopplingen är borttagen', () => this.tree.write('rels', relId, null));
  }

  removePerson(id) {
    this.remove(this.tree.name(id) + ' är borttagen', () => this.tree.removePerson(id));
  }

  clearTree() {
    this.remove('Trädet är rensat', () => this.tree.clear());
  }

  /** Tar bort något genom att köra change, och visar ett meddelande där man kan ångra. */
  remove(message, change) {
    const before = this.tree.snapshot(), { selected } = this;
    this.dialogs.close();
    change();
    this.render();
    this.offerUndo(message, () => {
      const items = this.tree.restore(before);
      this.treeChanged();
      this.selected = selected;
      this.storage.saveAll(items);
    });
  }

  /** Sparar vigseldatumen som är valda i dialogen. Går att ångra. */
  saveWeddings() {
    const chosen = this.marriagesDialog.chosen, before = chosen.map(rel => this.tree.rels[rel.id]);
    if (!chosen.length) {
      toast('Välj minst ett datum');
      return;
    }
    const save = rels => {
      this.treeChanged();
      this.storage.saveAll(rels.map(rel => ['rels', rel]));
    };
    this.dialogs.close();
    save(chosen);
    this.offerUndo(chosen.length === 1 ? '1 vigseldatum sparat' : chosen.length + ' vigseldatum sparade', () => save(before));
  }

  /** Visar ett meddelande med knappen Ångra. action är det som händer om man klickar på den. */
  offerUndo(message, action) {
    this.undoAction = action;
    toast(message, UNDO_TIME, { text: 'Ångra', act: 'undo' });
  }

  /** Lägger tillbaka det som togs bort senast. */
  undo() {
    const action = this.undoAction;
    if (!action) return;
    this.undoAction = null;
    toast('Ångrat');
    action();
  }

  /* ---------- flera träd ---------- */

  /** Byter till ett annat träd. */
  openTree(id) {
    if (this.hasUnsavedChanges()) return;
    this.showTree(id);
    toast('Nu är ' + this.archive.activeName + ' öppet');
  }

  createTree(name) {
    if (this.hasUnsavedChanges()) return;
    const id = this.archive.create(name);
    if (id) this.openTree(id);
    else toast('Trädet gick inte att skapa – webbläsarens lagring är full eller avstängd');
  }

  removeTree(id) {
    if (this.hasUnsavedChanges()) return;
    const wasOpen = id === this.archive.active, removed = this.archive.remove(id);
    this.dialogs.close();
    if (wasOpen) this.showTree(this.archive.trees[0].id);
    else this.render();
    this.offerUndo(removed.tree.name + ' är borttaget', () => {
      this.archive.restore(removed);
      if (wasOpen) this.showTree(id);
      else this.render();
    });
  }

  /** Om webbläsaren inte kan spara skulle ändringarna försvinna när man byter träd. */
  hasUnsavedChanges() {
    if (this.storage.saveFailed) toast('Trädet är inte sparat. Spara en säkerhetskopia först.', 5000);
    return this.storage.saveFailed;
  }

  showTree(id) {
    this.archive.open(id);
    this.backup = new BackupReminder(this.archive.reminderKeyOf(id));
    this.removeLinkFromAddress();
    this.resetView();
    this.storage.openTree();
    this.startReminder();
  }

  /** Glömmer det som hörde till trädet som visades förut. */
  resetView() {
    this.sharedJourney = null;   // sätts igen om trädet kommer från en länk till en resa
    this.undoAction = null;
    this.selected = null;
    this.chosenView = null;
    this.focus = null;
    this.fitted = false;
    this.clearSearch();
    this.dialogs.close();
  }

  /* ---------- träd från en länk ---------- */

  /** Visar trädet i sidans adress. Användarens egna träd ändras inte. Ger false om det inte finns något. */
  async openSharedTree() {
    if (location.hash.startsWith(JOURNEY_LINK)) return this.openJourneyLink();
    if (!isShareLink(location.hash) || this.storage.mode === 'db' || this.hasUnsavedChanges()) return false;
    let shared;
    try {
      shared = await readShareLink(location.hash);
    } catch {
      this.removeLinkFromAddress();
      toast('Länken är trasig eller avklippt. Be om en ny, eller om en fil i stället.', 8000);
      return false;
    }
    this.sharedName = shared.name;
    this.resetView();
    this.storage.showShared(shared.tree);
    return true;
  }

  /**
   * Visar resan i sidans adress. Den visas som ett delat träd, som inte sparas, och resan öppnas direkt.
   * Koden för resan laddas först nu. Ger false om det inte gick.
   */
  async openJourneyLink() {
    if (this.storage.mode === 'db' || this.hasUnsavedChanges()) return false;
    let shared;
    try {
      const { readJourneyLink } = await import('./journey/journeyLink.js');
      shared = await readJourneyLink(location.hash);
    } catch {
      this.removeLinkFromAddress();
      toast('Länken till resan är trasig eller avklippt. Be om en ny.', 8000);
      return false;
    }
    this.sharedName = shared.name;
    this.resetView();
    this.sharedJourney = shared.root || true;
    this.storage.showShared(shared.tree);
    this.replayJourney();
    return true;
  }

  /** Öppnar resan från en länk igen, när man har stängt den. */
  async replayJourney() {
    try {
      const { openJourney } = await import('./journey/JourneyView.js');
      await openJourney(this, { root: typeof this.sharedJourney === 'string' ? this.sharedJourney : null });
    } catch (error) {
      console.error(error);
      toast('Kunde inte öppna resan');
    }
  }

  /** Sparar det delade trädet som ett nytt träd bland användarens egna. */
  keepSharedTree() {
    const id = this.archive.create(this.sharedName || 'Delat träd');
    if (!id) {
      toast('Trädet gick inte att spara – webbläsarens lagring är full eller avstängd');
      return;
    }
    this.archive.open(id);
    this.backup = new BackupReminder(this.archive.reminderKeyOf(id));
    this.removeLinkFromAddress();
    this.storage.keepShared();
    this.startReminder();
    toast('Sparat i Mina träd');
  }

  /** Tar bort trädet ur adressen, så att det inte öppnas igen när man laddar om sidan. */
  removeLinkFromAddress() {
    if (isShareLink(location.hash) || location.hash.startsWith(JOURNEY_LINK)) history.replaceState(null, '', location.pathname + location.search);
  }

  /** Anropas när användaren har sparat trädet som en fil. */
  backupSaved() {
    if (this.storage.mode === 'shared') return;
    this.backup.backupSaved();
    this.render();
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

  /**
   * Öppnar resan. Först visas vad som saknas, och har man flera träd får man välja vilket.
   * treeId är trädet som valdes, t.ex. i Mina träd. Koden och kartan laddas först nu,
   * så att appen startar lika snabbt som förut.
   */
  async openJourney(treeId = null) {
    if (treeId && (treeId !== this.archive.active || this.storage.mode === 'shared')) {
      if (this.hasUnsavedChanges()) return;
      this.showTree(treeId);
    }
    const chooseTree = !treeId && this.storage.mode === 'local' && this.archive.trees.length > 1;
    if (!chooseTree && !Object.keys(this.tree.persons).length) {
      this.dialogs.close();
      toast('Lägg till några personer först');
      return;
    }
    try {
      const { Prepare } = await import('./journey/Prepare.js');
      this.prepare = new Prepare(this, { chooseTree });
      await this.prepare.open();
    } catch (error) {
      console.error(error);
      toast('Kunde inte öppna resan');
    }
  }

  /** Startar resan från dialogen före resan. */
  async startJourney() {
    try {
      await this.prepare?.start();
    } catch (error) {
      console.error(error);
      toast('Kunde inte öppna resan');
    }
  }

  /**
   * Lägger till importerade poster och zoomar sedan så att allt syns.
   * Det som redan finns i trädets meta, t.ex. vem som är "jag" och platser, ändras inte av en import.
   */
  async importItems(all) {
    const items = all.filter(([collection, record]) => collection !== 'meta' || !this.tree.meta[record.id]);
    this.fitted = false;
    this.treeChanged();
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
    const { items: all, selected } = createSampleFamily();
    // En plats som redan finns i trädet kan användaren ha placerat själv. Den ska inte flyttas.
    const items = all.filter(([collection, record]) => collection !== 'meta' || !this.tree.meta[record.id]);
    this.storage.saveAll(items);
    setTimeout(() => {
      this.select(selected, false);
      this.renderer.fitAll(this.focusPerson);
    }, 50);
    toast('Exempelsläkten Andersson är tillagd – den går att ta bort under Importera i menyn');
  }
}

new App().start();
