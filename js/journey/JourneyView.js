// Resan i helskärm: berättelsen om var släkten har bott, i kapitel som man scrollar igenom.
//
// Kartan ligger still i bakgrunden och glider till nästa kapitels platser. Årtalet räknas upp,
// och flyttarna ritas fram som med en penna. En lång resa med hemresa har två steg: dit, och hem.
//
// Det mesta här handlar om var saker ska stå: rutan med berättelsen får inte täcka platserna
// den handlar om, och ortnamnen får inte krocka med varandra.
//
// Sidan scrollar på riktigt: kartan och rutan ligger i en "sticky" scen, och under den finns ett
// osynligt steg per kapitel. Det fungerar med mus, pekskärm och tangentbord.

import { esc } from '../utils.js';
import { MapView, BRANCHES, COLORS, curve, loadMaps } from './MapView.js';
import { yearOf } from './homes.js';
import { buildStory, defaultRoot, peopleLine } from './story.js';
import { Explore } from './Explore.js';
import { applyEdits, journeySettings, withEdit } from './edits.js';
import { toast } from '../toast.js';

const FRAME = 14;          // ramen ligger så här långt från kanten
const MOBILE = 760;        // smalare än så här: kartan överst och rutan under
const BOX_GAP = 34;        // rutans avstånd till ramen
const FIT_PAD = 70;        // minsta luft runt platserna när kartan zoomas, så att namnen får plats
const MAX_PAD = 150;       // mest luft, även om ett namn är långt
const MIN_RADIUS = 1.3;    // grader runt varje plats som alltid syns, så att man ser kusten och grannorterna
const SERIF = '"IM Fell English"', SMALL_CAPS = '"IM Fell English SC"';
const ROUTE_FONT = `italic 18px ${SERIF}`;
const DRAW_TIME = 1600;    // millisekunder för att rita fram en linje
const FADE_TIME = 180;     // rutan tonar bort så här länge innan nästa kapitel
const INK = { line: COLORS.ink, text: COLORS.ink, onSweden: COLORS.ink };

/** Ringarnas radie för olika slags platser. Finalen är störst. */
const RING = { small: 3, place: 4.2, origin: 4.6, target: 5.4, final: 8.5 };
/** I vilken ordning namnen får välja plats. Finalen och målet först. */
const LABEL_ORDER = { final: 0, target: 1, origin: 2, place: 3, small: 4 };

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const branchColor = branch => branch >= 0 ? BRANCHES[branch % BRANCHES.length] : INK;

/**
 * Öppnar resan för trädet som är öppet i appen.
 * root är personen som släktens grenar utgår från.
 */
export async function openJourney(app, { root = null } = {}) {
  addStyles();
  const view = new JourneyView(app, root);
  try {
    const [maps] = await Promise.all([
      loadMaps(),
      document.fonts.load(`italic 21px ${SERIF}`), document.fonts.load(`21px ${SERIF}`), document.fonts.load(`20px ${SMALL_CAPS}`),
    ]);
    view.start(maps);
  } catch (error) {
    view.close();
    throw error;
  }
}

/** Resans stilmall laddas först när resan öppnas. */
function addStyles() {
  if (document.querySelector('link[data-journey]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/journey.css', import.meta.url).href;
  link.dataset.journey = '';
  document.head.append(link);
}

/** Trädets namn. Heter trädet bara "Mitt träd" används släktnamnet som flest har. */
export function journeyName(app) {
  const name = app.storage.mode === 'shared' ? app.sharedName : app.archive.activeName;
  if (name && name !== 'Mitt träd') return name;
  const count = {};
  for (const p of Object.values(app.tree.persons)) if (p.last) count[p.last] = (count[p.last] || 0) + 1;
  const common = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  return common ? 'Släkten ' + common : 'Släktens resa';
}

class JourneyView {
  constructor(app, root) {
    this.app = app;
    this.tree = app.tree;
    this.root = root || journeySettings(app.tree).root || defaultRoot(app.tree, app.selected);
    // Ett träd från en länk går bara att titta på. På claude.ai går resan inte att dela som länk.
    this.canEdit = app.storage.mode !== 'shared';
    this.canShare = this.canEdit && app.storage.mode !== 'db';
    this.name = journeyName(app);
    this.previousFocus = document.activeElement;
    this.element = document.createElement('div');
    this.element.className = 'journey';
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-modal', 'true');
    this.element.setAttribute('aria-label', 'Resa: ' + this.name);
    this.element.innerHTML = `
      <div class="j-stage">
        <div class="j-map"></div>
        <div class="j-frame" aria-hidden="true"></div>
        <h2 class="j-title">${esc(this.name)}</h2>
        <div class="j-tools"><button class="j-explore" type="button" hidden>Utforska fritt</button><button class="j-share" type="button" hidden>Dela</button><button class="j-close" type="button">Stäng</button></div>
        <section class="j-box" aria-live="polite" hidden><div class="j-inner">
          <p class="j-year"><span class="j-about"></span><span class="j-num"></span></p>
          <div class="j-words"><h3 class="j-head"></h3><p class="j-text"></p><p class="j-people"></p><p class="j-hint"></p>
            <p class="j-edit-row" hidden><button type="button" class="j-link" data-j="edit">Ändra kapitlet</button></p></div>
        </div></section>
        <section class="j-box j-panel" aria-label="Utforska fritt" hidden></section>
        <div class="j-time" aria-hidden="true"><svg></svg></div>
        <p class="j-wait">Hämtar kartan…</p>
      </div>
      <div class="j-steps" aria-hidden="true"></div>`;
    document.body.append(this.element);
    document.body.classList.add('j-open');
    this.find('.j-close').addEventListener('click', () => this.close());
    this.find('.j-explore').addEventListener('click', () => this.toggleExplore());
    this.find('.j-share').addEventListener('click', () => this.openShare());
    this.element.addEventListener('click', event => {
      const action = event.target.closest('[data-j]')?.dataset.j;
      if (action === 'explore') this.toggleExplore();
      else if (action === 'edit') this.startEdit();
      else if (action === 'cancel') this.stopEdit();
      else if (action === 'reset') this.resetEdit();
    });
    this.element.addEventListener('submit', event => {
      event.preventDefault();
      this.saveEdit();
    });
    // Knappen i dialogen Dela resan. Dialogen ligger utanför resan, ovanpå den.
    this.onDialogClick = event => {
      if (event.target.closest('[data-j=copylink]')) this.copyLink();
    };
    this.onDialogChange = event => {
      if (event.target.id === 'jl_living') this.showLink();
    };
    app.dialogs.element.addEventListener('click', this.onDialogClick);
    app.dialogs.element.addEventListener('change', this.onDialogChange);
    this.onKey = event => this.handleKey(event);
    window.addEventListener('keydown', this.onKey, true);
    this.find('.j-close').focus();
  }

  find(selector) {
    return this.element.querySelector(selector);
  }

  /** Berättelsen med användarens egna titlar och texter, och utan dolda kapitel. */
  makeStory() {
    return applyEdits(buildStory(this.tree, { root: this.root, name: this.name }), journeySettings(this.tree).chapters);
  }

  start(maps) {
    this.story = this.makeStory();
    const chapters = this.story.chapters.filter(chapter => chapter.stops.length);
    if (!this.story.places.length || !this.story.span) {
      this.find('.j-time').hidden = true;
      this.find('.j-wait').textContent = 'Det finns för lite att berätta än. Lägg till boenden eller födelseorter på personerna och placera orterna på kartan, så går det att göra en resa.';
      return;
    }
    this.find('.j-wait').hidden = true;
    this.map = new MapView(this.find('.j-map'), maps);
    this.explorer = new Explore(this);
    this.find('.j-explore').hidden = false;
    this.find('.j-share').hidden = !this.canShare;
    this.onResize = () => {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => this.resize(), 120);
    };
    window.addEventListener('resize', this.onResize);
    // För lite för en berättelse, men det finns platser: då går det ändå att utforska fritt.
    this.hasStory = chapters.length >= 2;
    if (!this.hasStory) {
      this.find('.j-explore').hidden = true;
      this.steps = [];
      this.find('.j-stage').style.height = window.innerHeight + 'px';
      this.explorer.open(this.story.span[0]);
      return;
    }
    this.find('.j-box').hidden = false;
    // Ett steg per kapitel, och två för en lång resa med hemresa.
    this.steps = chapters.flatMap(chapter => Array.from({ length: chapter.phases }, (_, phase) => ({ chapter, phase })));
    this.find('.j-steps').innerHTML = this.steps.map(() => '<div class="j-step"></div>').join('');
    this.current = -1;
    this.element.addEventListener('scroll', () => this.onScroll(), { passive: true });
    this.resize();
  }

  close() {
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('resize', this.onResize);
    this.app.dialogs.element.removeEventListener('click', this.onDialogClick);
    this.app.dialogs.element.removeEventListener('change', this.onDialogChange);
    this.stopMotion();
    clearTimeout(this.resizeTimer);   // annars kan en storleksändring rita i en resa som är stängd
    this.explorer?.close();
    this.element.remove();
    document.body.classList.remove('j-open');
    // Knappen som öppnade resan kan ha försvunnit, t.ex. i en dialog. Då får Skapa resa fokus.
    const back = this.previousFocus?.isConnected && this.previousFocus !== document.body ? this.previousFocus : document.querySelector('header [data-act=journey]');
    back?.focus?.();
  }

  stopMotion() {
    cancelAnimationFrame(this.counter);
    cancelAnimationFrame(this.gliding);
    clearTimeout(this.fadeTimer);
  }

  /* ---------- ändra ett kapitel ---------- */

  /** Visar fält för kapitlets rubrik och text i rutan. Inget sparas förrän man klickar Spara. */
  startEdit() {
    const step = this.steps[this.current];
    if (!this.canEdit || !step) return;
    this.stopMotion();
    this.editing = step.chapter;
    const { chapter } = step, isFirst = this.steps[0].chapter === chapter;
    this.element.classList.add('is-editing');
    const words = this.find('.j-words');
    words.innerHTML = `<form class="j-form" aria-label="Ändra kapitlet">
      <label>Rubrik<input id="j_title" maxlength="120" value="${esc(chapter.title)}" autocomplete="off"></label>
      <label>Text<textarea id="j_text" rows="5" maxlength="1200">${esc(chapter.text)}</textarea></label>
      ${isFirst ? '' : '<label class="j-check"><input type="checkbox" id="j_hide"> Dölj kapitlet i resan</label>'}
      <p class="j-note">Ändringen sparas i trädet. Ändrar du i trädet senare skrivs din text inte över.</p>
      <div class="j-buttons"><button type="submit" class="j-btn is-main">Spara</button><button type="button" class="j-btn" data-j="cancel">Avbryt</button>
      ${chapter.edited ? '<button type="button" class="j-btn" data-j="reset">Tillbaka till den automatiska texten</button>' : ''}</div></form>`;
    // Rutan växer uppåt från tidslinjen, så att fälten får plats.
    const box = this.find('.j-box');
    if (!this.element.classList.contains('is-mobile')) {
      const time = this.find('.j-time').getBoundingClientRect();
      Object.assign(box.style, { top: 'auto', bottom: (window.innerHeight - time.top + BOX_GAP) + 'px', maxHeight: (time.top - 2 * BOX_GAP - 60) + 'px' });
    }
    this.find('#j_title').focus();
  }

  /** Slutar ändra utan att spara, och visar kapitlet som förut. */
  stopEdit() {
    if (!this.editing) return;
    this.editing = null;
    this.element.classList.remove('is-editing');
    const words = this.find('.j-words');
    words.innerHTML = `<h3 class="j-head"></h3><p class="j-text"></p><p class="j-people"></p><p class="j-hint"></p>
      <p class="j-edit-row" hidden><button type="button" class="j-link" data-j="edit">Ändra kapitlet</button></p>`;
    this.show(this.current, { animate: false, force: true });
    this.find('[data-j=edit]')?.focus();
  }

  saveEdit() {
    const chapter = this.editing;
    if (!chapter) return;
    const title = this.find('#j_title').value.trim(), text = this.find('#j_text').value.trim();
    const hidden = !!this.find('#j_hide')?.checked;
    // Bara det som skiljer sig från den automatiska texten sparas.
    const edit = {
      title: title && title !== chapter.original.title ? title : '',
      text: text && text !== chapter.original.text ? text : '',
      hidden,
    };
    this.tree.write('meta', 'resa', withEdit(this.tree, chapter.key, edit));
    this.editing = null;
    this.element.classList.remove('is-editing');
    this.rebuild(chapter.key);
    toast(hidden ? 'Kapitlet är dolt. Du kan visa det igen när du skapar resan.' : 'Kapitlet är sparat');
  }

  /** Tar bort de egna ändringarna, så att den automatiska texten visas igen. */
  resetEdit() {
    const chapter = this.editing;
    if (!chapter) return;
    this.tree.write('meta', 'resa', withEdit(this.tree, chapter.key, {}));
    this.editing = null;
    this.element.classList.remove('is-editing');
    this.rebuild(chapter.key);
  }

  /** Bygger berättelsen på nytt efter en ändring, och stannar på samma kapitel eller nästa. */
  rebuild(key) {
    const index = this.current;
    this.story = this.makeStory();
    this.steps = this.story.chapters.filter(chapter => chapter.stops.length)
      .flatMap(chapter => Array.from({ length: chapter.phases }, (_, phase) => ({ chapter, phase })));
    this.find('.j-steps').innerHTML = this.steps.map(() => '<div class="j-step"></div>').join('');
    const words = this.find('.j-words');
    words.innerHTML = `<h3 class="j-head"></h3><p class="j-text"></p><p class="j-people"></p><p class="j-hint"></p>
      <p class="j-edit-row" hidden><button type="button" class="j-link" data-j="edit">Ändra kapitlet</button></p>`;
    const found = this.steps.findIndex(step => step.chapter.key === key);
    this.current = found >= 0 ? found : Math.min(index, this.steps.length - 1);
    this.resize();
    this.find('[data-j=edit]')?.focus();
  }

  /* ---------- dela resan ---------- */

  /** Dialogen där man får en länk till resan. Det som inte ska delas tas bort innan länken görs. */
  openShare() {
    if (this.editing) this.stopEdit();
    const hasEdits = Object.keys(journeySettings(this.tree).chapters).length > 0;
    this.app.dialogs.open(`<h2>Dela resan</h2>
      <p>Den som får länken ser resan som den ser ut nu och kan utforska den fritt, men kan inte ändra något. Ändrar du något sedan behöver du skicka en ny länk.</p>
      <p class="hint">Det här följer inte med i länken: anteckningar, källor, födelsenamn och exakta datum – bara året. <span id="jl_living_text"></span></p>
      ${hasEdits ? '<p class="hint">Rubriker och texter som du har ändrat själv följer med som du skrev dem.</p>' : ''}
      <div class="checks"><label><input type="checkbox" id="jl_living"> Ta med även dem som kan vara i livet, med efternamn, år, platser och yrken</label></div>
      <p class="warn" id="jl_warn" hidden>Fråga dem först. Alla som får länken kan se var de har bott och arbetat.</p>
      <textarea id="jl_link" readonly aria-label="Länken till resan"></textarea>
      <p class="hint" id="jl_size"></p>
      <div class="foot"><button class="btn ghost" data-act="close">Stäng</button><button class="btn pri" data-j="copylink">Kopiera länk</button></div>`);
    this.showLink();
  }

  async showLink() {
    const dialogs = this.app.dialogs, withLiving = !!dialogs.find('#jl_living')?.checked;
    const area = dialogs.find('#jl_link');
    if (!area) return;
    area.value = 'Gör länken…';
    const { createJourneyLink } = await import('./journeyLink.js');
    const { LONG_LINK } = await import('../shareLink.js');
    const { link, living } = await createJourneyLink(this.tree, { name: this.name, root: this.root, withLiving }, location.href);
    if (!area.isConnected) return;
    area.value = link;
    dialogs.find('#jl_warn').hidden = !withLiving;
    dialogs.find('#jl_living_text').textContent = living
      ? `${living} ${living === 1 ? 'person' : 'personer'} som kan vara i livet visas bara med förnamn, utan år, platser och yrken. Det gäller den som saknar dödsdatum och föddes för mindre än 110 år sedan, eller när det inte står när hon föddes.`
      : '';
    dialogs.find('#jl_size').textContent = link.length > LONG_LINK
      ? `Länken är lång (${link.length} tecken) och kan klippas av i vissa program, t.ex. sms. Skicka den hellre i ett mejl.`
      : `Länken är ${link.length} tecken lång.`;
  }

  async copyLink() {
    const area = this.app.dialogs.find('#jl_link');
    if (!area?.value.startsWith('http')) return;
    try {
      await navigator.clipboard.writeText(area.value);
      toast('Länken är kopierad');
    } catch {
      area.select();
      toast('Markera länken och kopiera den');
    }
  }

  /* ---------- scrolla mellan stegen ---------- */

  /** Växlar mellan berättelsen och Utforska fritt. Utforska börjar på året man var på. */
  toggleExplore() {
    if (this.editing) this.stopEdit();
    const button = this.find('.j-explore');
    if (this.explorer.active) {
      this.explorer.close();
      button.textContent = 'Utforska fritt';
      this.find('.j-box').hidden = false;
      this.resize();   // fönstret kan ha ändrat storlek medan man utforskade
      return;
    }
    this.stopMotion();
    button.textContent = 'Berättelsen';
    this.explorer.open(this.shownYear);
  }

  /** Ett steg är lika högt som fönstret, så att ett steg i taget syns. */
  resize() {
    if (this.explorer?.active) {
      this.find('.j-stage').style.height = window.innerHeight + 'px';
      this.layouts = new Map();
      this.explorer.layout();
      return;
    }
    const height = window.innerHeight;
    this.stepHeight = height;
    this.find('.j-stage').style.height = height + 'px';
    this.find('.j-steps').style.marginTop = -height + 'px';
    for (const step of this.element.querySelectorAll('.j-step')) step.style.height = height + 'px';
    this.layouts = new Map();   // var rutan och kartan ska stå beror på fönstrets storlek
    const first = this.current < 0, index = Math.max(0, this.current);
    this.element.scrollTop = index * height;
    this.show(index, { animate: first && !reducedMotion(), force: true });
  }

  onScroll() {
    if (this.explorer?.active || this.editing) return;
    const index = Math.round(this.element.scrollTop / this.stepHeight);
    if (index !== this.current && index >= 0 && index < this.steps.length) this.show(index);
  }

  /** Scrollar till ett steg. Sidan scrollar på riktigt, precis som med musen. */
  goTo(index) {
    const target = Math.max(0, Math.min(this.steps.length - 1, index));
    this.element.scrollTo({ top: target * this.stepHeight, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  handleKey(event) {
    if (this.app.dialogs.isOpen) return;   // dialogen ovanpå resan sköter tangenterna själv
    if (event.key === 'Escape') {
      event.stopPropagation();
      // I Utforska fritt stänger Esc först det som är valt, sedan resan.
      if (this.editing) this.stopEdit();
      else if (this.explorer?.active && (this.explorer.person || this.explorer.place)) this.explorer.clearSelection();
      else this.close();
      return;
    }
    if (!this.steps || this.editing || this.explorer?.active || event.target.closest?.('input,textarea,select')) return;
    const keys = {
      ArrowDown: 1, ArrowRight: 1, PageDown: 1, ' ': event.shiftKey ? -1 : 1,
      ArrowUp: -1, ArrowLeft: -1, PageUp: -1,
      Home: -Infinity, End: Infinity,
    };
    if (!(event.key in keys)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = keys[event.key], from = Math.max(0, this.current);
    this.goTo(Number.isFinite(step) ? from + step : step < 0 ? 0 : this.steps.length - 1);
  }

  /* ---------- visa ett steg ---------- */

  /**
   * Visar steg index. Är det ett nytt kapitel tonar rutan bort, kartan glider till de nya platserna
   * och linjerna ritas fram. Är det nästa steg i samma kapitel ritas bara det nya.
   */
  show(index, { animate = !reducedMotion(), force = false } = {}) {
    const previous = this.steps[this.current], step = this.steps[index];
    this.current = index;
    this.stopMotion();
    if (!force && previous?.chapter === step.chapter) {
      this.showPhase(step, animate);
      return;
    }
    if (!animate || !previous || force) {
      this.enterChapter(step, animate, false);
      return;
    }
    this.find('.j-box').classList.add('is-fading');
    this.fadeTimer = setTimeout(() => this.enterChapter(step, true, true), FADE_TIME);
  }

  enterChapter(step, animate, glide) {
    const { chapter } = step, box = this.find('.j-box');
    this.fillBox(chapter, step.phase);
    const layout = this.layoutFor(chapter);
    this.applyBox(layout);
    this.drawTimeline();
    box.classList.remove('is-fading');
    this.map.clearOverlay();
    const done = () => {
      this.drawOverlay(step, layout, animate ? step.phase : null);
      this.countYear(this.yearOfStep(step), animate);
    };
    if (glide && this.map.projection?.center) this.glide(layout.projection, done);
    else {
      this.map.draw(layout.projection);
      done();
    }
  }

  /** Nästa steg i samma kapitel: hemresan ritas fram och årtalet räknas upp till hemresans år. */
  showPhase(step, animate) {
    const layout = this.layoutFor(step.chapter);
    this.fillBox(step.chapter, step.phase);
    this.drawOverlay(step, layout, animate ? step.phase : null);
    this.countYear(this.yearOfStep(step), animate);
  }

  yearOfStep({ chapter, phase }) {
    return phase > 0 && chapter.backYear ? chapter.backYear : chapter.year;
  }

  /* ---------- rutan med berättelsen ---------- */

  fillBox(chapter, phase) {
    const year = this.yearOfStep({ chapter, phase });
    this.find('.j-about').textContent = year.match(/^\D+/)?.[0].trim() || '';
    this.find('.j-num').textContent = year.replace(/^\D+/, '') || 'okänt år';
    this.find('.j-head').textContent = chapter.title;
    this.find('.j-text').textContent = chapter.text;
    const people = chapter.kind === 'opening' || chapter.kind === 'final' ? '' : peopleLine(this.tree, chapter.people.slice(0, 4));
    this.find('.j-people').textContent = people;
    const first = this.steps[0].chapter === chapter, last = this.steps[this.steps.length - 1].chapter === chapter;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const hint = this.find('.j-hint');
    hint.textContent = first ? (touch ? 'Svep uppåt för att gå vidare.' : 'Scrolla eller använd piltangenterna för att gå vidare.') : '';
    if (last) hint.innerHTML = 'Slut på resan. <button type="button" class="j-link" data-j="explore">Utforska fritt</button> och se var alla bodde ett visst år.';
    this.find('.j-box').dataset.kind = chapter.kind;
    this.find('.j-edit-row').hidden = !this.canEdit;
  }

  /** Var rutan och kartan ska stå för ett kapitel. Räknas ut en gång per fönsterstorlek. */
  layoutFor(chapter) {
    if (this.layouts.has(chapter.key)) return this.layouts.get(chapter.key);
    const { map } = this, width = window.innerWidth, height = window.innerHeight;
    const isMobile = width < MOBILE;
    this.element.classList.toggle('is-mobile', isMobile);
    const box = this.find('.j-box'), time = this.find('.j-time').getBoundingClientRect();
    const points = chapterPoints(chapter);
    let layout;
    if (isMobile) {
      // Kartan överst och rutan under, i full bredd. Tidslinjen ligger kvar längst ner.
      box.style.cssText = '';
      box.dataset.shape = 'narrow';
      const boxHeight = box.getBoundingClientRect().height;
      const mapHeight = Math.max(240, time.top - boxHeight - FRAME);
      if (map.height !== mapHeight || map.width !== width) map.resize(width, mapHeight);
      const projection = map.fit(points, [[FRAME + 34, FRAME + 64], [width - FRAME - 34, mapHeight - 34]], MIN_RADIUS);
      layout = { isMobile, projection, mapHeight, boxRect: null, shape: 'narrow', style: { top: mapHeight + 'px', bottom: (height - time.top) + 'px' } };
    } else {
      if (map.height !== height || map.width !== width) map.resize(width, height);
      const area = { x0: FRAME, y0: FRAME, x1: width - FRAME, y1: time.top };
      const { projection, boxRect } = this.placeBox(area, box, chapter, points);
      layout = {
        isMobile, projection, mapHeight: height, boxRect, shape: boxRect.shape,
        style: { left: boxRect.x0 + 'px', top: boxRect.y0 + 'px', width: (boxRect.x1 - boxRect.x0) + 'px' },
      };
    }
    // Mitten och var den står på skärmen, så att kartan kan glida dit.
    layout.projection.center = centroid(points);
    layout.projection.anchor = layout.projection(layout.projection.center);
    this.layouts.set(chapter.key, layout);
    return layout;
  }

  applyBox(layout) {
    const box = this.find('.j-box');
    box.style.cssText = '';
    box.dataset.shape = layout.shape;
    Object.assign(box.style, layout.style);
    if (this.map.height !== layout.mapHeight || this.map.width !== window.innerWidth) this.map.resize(window.innerWidth, layout.mapHeight);
  }

  /**
   * Hittar en plats för rutan där den inte täcker platserna eller linjerna.
   * Varje förslag provas med kartan över hela ytan, och annars med kartan bredvid rutan.
   * Det förslag där kartan kan zooma in mest vinner.
   */
  placeBox(area, box, chapter, points) {
    const { map } = this, shapes = [];
    for (const shape of chapter.kind === 'opening' ? ['wide'] : ['wide', 'narrow']) {
      box.style.cssText = '';
      box.dataset.shape = shape;
      box.style.width = shape === 'wide' ? Math.min(680, (area.x1 - area.x0) * 0.56) + 'px' : '380px';
      const rect = box.getBoundingClientRect();
      shapes.push({ shape, w: rect.width, h: rect.height });
    }
    const candidates = [], bottom = area.y1 - BOX_GAP;
    for (const { shape, w, h } of shapes) {
      const at = (x0, y0) => ({ shape, x0, y0, x1: x0 + w, y1: y0 + h });
      if (shape === 'wide') candidates.push(at((area.x0 + area.x1 - w) / 2, bottom - h));
      candidates.push(at(area.x0 + BOX_GAP, bottom - h), at(area.x1 - BOX_GAP - w, bottom - h), at(area.x1 - BOX_GAP - w, area.y0 + BOX_GAP + 40));
    }
    // Luften runt platserna räcker för det längsta namnet, så att det får plats även vid kanten.
    const longest = Math.max(0, ...chapter.stops.map(stop => map.textWidth(stop.name, `italic 21px ${SERIF}`)));
    const pad = Math.max(FIT_PAD, Math.min(MAX_PAD, longest + 24));
    const inner = rect => [[rect.x0 + pad, rect.y0 + FIT_PAD], [rect.x1 - pad, rect.y1 - FIT_PAD]];
    let best = null;
    for (const boxRect of candidates) {
      const regions = [area,
        { ...area, y1: boxRect.y0 - 10 },                  // ovanför rutan
        { ...area, x0: boxRect.x1 + 10 },                  // till höger om rutan
        { ...area, x1: boxRect.x0 - 10 },                  // till vänster om rutan
        { ...area, y0: boxRect.y1 + 10 }];                 // under rutan
      for (const region of regions) {
        if (region.x1 - region.x0 < 2 * pad + 120 || region.y1 - region.y0 < 2 * FIT_PAD + 100) continue;
        const projection = map.fit(points, inner(region), MIN_RADIUS);
        if (covers(boxRect, projection, chapter)) continue;
        const scale = projection.scale() * (region === area ? 1.02 : 1);   // hela ytan om det går lika bra
        if (!best || scale > best.scale * 1.001) best = { scale, projection, boxRect };
      }
    }
    if (!best) {
      // Inget förslag fungerar: rutan nere till vänster och kartan till höger om den.
      const boxRect = candidates.find(c => c.shape === 'narrow') || candidates[0];
      best = { boxRect, projection: map.fit(points, inner({ ...area, x0: boxRect.x1 + 10 }), MIN_RADIUS) };
    }
    return best;
  }

  /** Räknar upp årtalet till det nya. Med prefers-reduced-motion visas det direkt. */
  countYear(text, animate) {
    const element = this.find('.j-num');
    const target = /^\d{4}$/.test(text.replace(/^\D+/, '')) ? yearOf(text) : null;
    cancelAnimationFrame(this.counter);
    if (!animate || !target || !this.shownYear || this.shownYear === target) {
      this.shownYear = target || this.shownYear;
      this.markYear(target);
      return;
    }
    const start = this.shownYear, began = performance.now();
    const duration = Math.min(1600, 500 + Math.abs(target - start) * 25);
    const step = now => {
      const t = Math.min(1, (now - began) / duration), eased = 1 - (1 - t) ** 3;
      const year = Math.round(start + (target - start) * eased);
      element.textContent = year;
      this.markYear(year);
      if (t < 1) this.counter = requestAnimationFrame(step);
    };
    element.textContent = start;
    this.counter = requestAnimationFrame(step);
    this.shownYear = target;
  }

  /* ---------- kartan glider ---------- */

  /**
   * Låter kartan glida från den nuvarande projektionen till to: lite ut och sedan in igen
   * om det är långt, som när man flyttar en karta på ett bord. Linjerna ritas när kartan har stannat.
   */
  glide(to, done) {
    const { d3 } = globalThis, { map } = this, from = map.projection;
    // Mitten på en Mercatorkarta och hur bred bit av jorden som syns, så att rörelsen blir jämn.
    const view = projection => {
      const [lon, lat] = projection.center;
      return [lon * Math.PI / 180, mercatorY(lat), map.width / projection.scale() / Math.cos(lat * Math.PI / 180)];
    };
    const zoom = d3.interpolateZoom(view(from), view(to));
    const duration = Math.max(1100, Math.min(2600, zoom.duration * 0.9));
    const parallels = d3.interpolate(from.parallels(), to.parallels());
    const anchor = d3.interpolate(from.anchor, to.anchor);
    const began = performance.now();
    const frame = now => {
      const t = Math.min(1, (now - began) / duration);
      if (t >= 1) {
        map.draw(to);
        done();
        return;
      }
      const e = d3.easeCubicInOut(t), [x, y, w] = zoom(e);
      const lon = x * 180 / Math.PI, lat = latitudeOf(y);
      const k = map.width / w / Math.cos(lat * Math.PI / 180);
      const projection = d3.geoConicConformal().rotate([-lon, 0]).parallels(parallels(e)).scale(k).translate([0, 0]);
      const [px, py] = projection([lon, lat]), [ax, ay] = anchor(e);
      projection.translate([ax - px, ay - py]);
      projection.center = [lon, lat];
      projection.anchor = [ax, ay];
      map.draw(projection);
      this.gliding = requestAnimationFrame(frame);
    };
    this.gliding = requestAnimationFrame(frame);
  }

  /* ---------- linjer, platser och namn ---------- */

  /**
   * Ritar stegets linjer, platser och namn. Linjerna i steget animatePhase ritas fram,
   * de från tidigare steg syns direkt. Med animatePhase null ritas allt direkt.
   */
  drawOverlay({ chapter, phase }, layout, animatePhase) {
    const { map } = this, nordic = map.isNordic(map.projection);
    map.clearOverlay();
    const taken = [];   // rutor där inget namn får stå: rutan, knapparna, platserna och andra namn
    if (layout.boxRect) taken.push(grow(layout.boxRect, 8));
    taken.push(grow(rectOf(this.find('.j-title').getBoundingClientRect()), 6), grow(rectOf(this.find('.j-tools').getBoundingClientRect()), 6));
    const bottom = layout.isMobile ? layout.mapHeight - 4 : this.find('.j-time').getBoundingClientRect().top - 4;
    const bounds = { x0: FRAME + 4, y0: FRAME + 4, x1: map.width - FRAME - 4, y1: bottom };

    // Alla kapitlets linjer, även de som ritas i nästa steg, så att namnen står still mellan stegen.
    const all = mergeRoutes(chapter.routes, map.projection);
    const bends = bendsFor(all);
    all.forEach((route, i) => {
      route.screen = curve(map.project(route.from), map.project(route.to), bends[i]);
      // Namn får inte stå ovanpå en linje. Prov var sjätte pixel längs linjen.
      const [a, b] = [route.screen.at(0), route.screen.at(1)];
      const samples = Math.max(8, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.2 / 6));
      for (let s = 1; s < samples; s++) {
        const [x, y] = route.screen.at(s / samples);
        taken.push({ x0: x - 3, y0: y - 3, x1: x + 3, y1: y + 3, line: true });
      }
    });
    const routes = all.filter(route => route.phase <= phase);
    const lines = map.add('g', { class: 'j-routes' });
    let order = 0;
    routes.forEach((route, i) => {
      const animate = animatePhase !== null && route.phase === animatePhase;
      this.drawRoute(lines, route.screen, route, i, animate ? order++ : -1);
    });

    // Platserna: en liten ring med en prick i mitten, i grenens färg. Finalen är större och i bläck.
    const dots = map.add('g', { class: 'j-places' });
    const stops = chapter.stops.filter(stop => phase > 0 || chapter.kind !== 'journey' || !isOnlyBack(chapter, stop))
      .map(stop => ({ ...stop, xy: map.project(stop.lonLat), r: RING[stop.role] || RING.place }));
    for (const stop of stops) {
      const [x, y] = stop.xy, color = stop.role === 'final' || stop.role === 'small' ? INK : branchColor(stop.branch);
      taken.push({ x0: x - stop.r - 2, y0: y - stop.r - 2, x1: x + stop.r + 2, y1: y + stop.r + 2 });
      map.add('circle', { cx: x, cy: y, r: stop.r, class: 'j-ring' + (stop.role === 'final' ? ' is-final' : ''), stroke: color.line, fill: map.groundAt(stop.lonLat) }, dots);
      map.add('circle', { cx: x, cy: y, r: stop.role === 'final' ? 2.6 : stop.role === 'small' ? 1 : 1.3, fill: color.line }, dots);
    }

    const labels = map.add('g', { class: 'j-labels' });

    // Ortnamnen. Finalen och målet väljer plats först. Hellre färre namn än namn som krockar.
    // På världskartan är namnen kursiva, som på ett gammalt sjökort.
    for (const stop of stops.slice().sort((a, b) => LABEL_ORDER[a.role] - LABEL_ORDER[b.role])) {
      const ground = map.groundAt(stop.lonLat), color = branchColor(stop.branch);
      const lines = [stop.role === 'final'
        ? { text: stop.name, font: `26px ${SMALL_CAPS}`, size: 26, cls: 'j-final-label', color: COLORS.ink }
        : { text: stop.name, font: `${nordic ? '' : 'italic '}21px ${SERIF}`, size: 21, cls: 'j-place-label' + (nordic ? ' is-upright' : ''), color: COLORS.ink }];
      if (stop.note) {
        const noteColor = stop.role === 'final' ? COLORS.ink : ground === COLORS.sweden ? color.onSweden : color.text;
        lines.push({ text: stop.note, font: ROUTE_FONT, size: 18, cls: 'j-note-label', color: noteColor });
      }
      // Finalen och målet måste ha sitt namn. Får det inte plats får det hellre korsa en linje.
      const spot = this.labelSpot(stop, lines, taken, bounds)
        || (LABEL_ORDER[stop.role] <= LABEL_ORDER.target ? this.labelSpot(stop, lines, taken.filter(rect => !rect.line), bounds) : null);
      if (!spot) continue;
      taken.push(spot.rect);
      let y = spot.rect.y0;
      for (const line of lines) {
        y += line.size * 0.86;
        this.text(labels, line.text, spot.x, y, { anchor: spot.anchor, cls: line.cls, color: line.color, ground });
        y += line.size * 0.3;
      }
    }

    // Namnen på linjerna, t.ex. "ut 1920" och "hem 1926", vid linjens mitt, helst på utsidan av bågen.
    routes.forEach(route => {
      if (!route.label) return;
      const middle = route.screen.at(0.5), a = map.project(route.from), b = map.project(route.to);
      const out = norm([middle[0] - (a[0] + b[0]) / 2, middle[1] - (a[1] + b[1]) / 2]);
      const width = map.textWidth(route.label, ROUTE_FONT), color = branchColor(route.branch);
      for (const side of [1, -1]) {
        const center = [middle[0] + out[0] * 20 * side, middle[1] + out[1] * 20 * side];
        const rect = { x0: center[0] - width / 2, y0: center[1] - 11, x1: center[0] + width / 2, y1: center[1] + 9 };
        if (!inside(rect, bounds) || taken.some(other => overlaps(rect, other))) continue;
        taken.push(rect);
        const ground = map.groundAt(map.projection.invert(center));
        const delay = animatePhase !== null && route.phase === animatePhase ? DRAW_TIME : 0;
        this.text(labels, route.label, center[0], center[1] + 6, { anchor: 'middle', cls: 'j-route-label', color: ground === COLORS.sweden ? color.onSweden : color.text, ground, delay });
        break;
      }
    });
  }

  /** En plats för ett namn runt platsen, eller null om det inte får plats någonstans. */
  labelSpot(stop, lines, taken, bounds) {
    const { map } = this, [x, y] = stop.xy, r = stop.r;
    const width = Math.max(...lines.map(line => map.textWidth(line.text, line.font)));
    const height = lines.reduce((sum, line) => sum + line.size * 1.16, 0) - lines[lines.length - 1].size * 0.1;
    const first = lines[0].size;
    const options = [
      { anchor: 'start', x0: x + r + 6, y0: y - first * 0.62 },                 // höger
      { anchor: 'end', x0: x - r - 6 - width, y0: y - first * 0.62 },           // vänster
      { anchor: 'start', x0: x + 3, y0: y - r - 4 - height },                    // ovanför till höger
      { anchor: 'end', x0: x - 3 - width, y0: y + r + 4 },                       // under till vänster
      { anchor: 'end', x0: x - 3 - width, y0: y - r - 4 - height },              // ovanför till vänster
      { anchor: 'start', x0: x + 3, y0: y + r + 4 },                             // under till höger
      { anchor: 'middle', x0: x - width / 2, y0: y - r - 4 - height },           // rakt ovanför
      { anchor: 'middle', x0: x - width / 2, y0: y + r + 4 },                    // rakt under
    ];
    for (const option of options) {
      const rect = { x0: option.x0, y0: option.y0, x1: option.x0 + width, y1: option.y0 + height };
      if (!inside(rect, bounds) || taken.some(other => overlaps(rect, other))) continue;
      const textX = option.anchor === 'start' ? rect.x0 : option.anchor === 'end' ? rect.x1 : (rect.x0 + rect.x1) / 2;
      return { rect, x: textX, anchor: option.anchor };
    }
    return null;
  }

  /** En linje som ritas fram som med en penna. En prickad linje ritas fram genom en mask. order -1 ritar den direkt. */
  drawRoute(parent, line, route, index, order) {
    const { map } = this, color = branchColor(route.branch);
    const path = map.add('path', { d: line.d, class: 'j-route' + (route.dashed ? ' is-dashed' : ''), stroke: color.line }, parent);
    if (order < 0) return;
    const length = path.getTotalLength(), delay = order * (DRAW_TIME * 0.45);
    if (route.dashed) {
      const id = 'j-mask-' + index;
      const mask = map.add('mask', { id, maskUnits: 'userSpaceOnUse' }, parent);
      const pen = map.add('path', { d: line.d, stroke: '#fff', 'stroke-width': 8, fill: 'none' }, mask);
      path.setAttribute('mask', `url(#${id})`);
      animateStroke(pen, length, delay);
    } else {
      animateStroke(path, length, delay);
    }
  }

  /** Text med en tunn kant i underlagets färg, så att den går att läsa över linjer. */
  text(parent, content, x, y, { anchor, cls, color, ground, delay = 0 }) {
    const element = this.map.add('text', { x, y, 'text-anchor': anchor, class: cls, fill: color, stroke: ground }, parent);
    element.textContent = content;
    if (delay) element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay, fill: 'backwards', easing: 'ease-out' });
  }

  /* ---------- tidslinjen ---------- */

  /** Tidslinjen ser ut som skalstocken på en karta: omväxlande mörka och ljusa fält, och ett rött streck för året. */
  drawTimeline() {
    const svg = this.find('.j-time svg'), width = this.find('.j-time').clientWidth;
    if (!this.story.span || !width) return;
    const first = Math.floor(this.story.span[0] / 10) * 10, last = this.story.span[1];
    const pad = Math.min(42, width * 0.05), left = pad, right = width - pad, y = 12, h = 7;
    const x = year => left + (year - first) / (last - first || 1) * (right - left);
    this.timeX = x;
    this.timeScale = { first, last, left, right };
    let html = `<rect x="${left}" y="${y}" width="${right - left}" height="${h}" fill="${COLORS.land}" stroke="${COLORS.ink}" stroke-width="1"/>`;
    for (let year = first, dark = true; year < last; year += 10, dark = !dark) {
      if (dark) html += `<rect x="${x(year)}" y="${y}" width="${x(Math.min(year + 10, last)) - x(year)}" height="${h}" fill="${COLORS.ink}"/>`;
    }
    // Årtal vid jämna 25- eller 50-tal, det första och det sista. Står två för nära varandra hoppas ett över.
    const step = width < MOBILE ? 50 : 25, labels = [first];
    for (let year = Math.ceil((first + 1) / step) * step; year < last; year += step) {
      if (x(year) - x(labels[labels.length - 1]) >= (labels.length === 1 ? 110 : 90)) labels.push(year);
    }
    if (labels.length > 1 && x(last) - x(labels[labels.length - 1]) < 70) labels.pop();
    labels.push(last);
    for (const year of labels) {
      const anchor = year === first ? 'start' : year === last ? 'end' : 'middle';
      html += `<text x="${x(year)}" y="${y + h + 22}" text-anchor="${anchor}">${year}</text>`;
    }
    html += `<line class="j-mark" y1="${y - 7}" y2="${y + h + 7}" stroke="${COLORS.accent}" stroke-width="2.5"/>`;
    svg.setAttribute('viewBox', `0 0 ${width} 52`);
    svg.innerHTML = html;
    this.markYear(this.shownYear);
  }

  /** Flyttar det röda strecket till året. */
  markYear(year) {
    const mark = this.find('.j-mark');
    if (!mark || !this.timeX) return;
    mark.style.display = year ? '' : 'none';
    if (!year) return;
    const x = this.timeX(year);
    mark.setAttribute('x1', x);
    mark.setAttribute('x2', x);
  }
}

/* ---------- hjälpfunktioner ---------- */

/** Alla punkter som ska synas i kapitlet, i alla dess steg, så att kartan står still mellan stegen. */
function chapterPoints(chapter) {
  return [...chapter.stops.map(stop => stop.lonLat), ...chapter.routes.flatMap(route => [route.from, route.to])];
}

const centroid = points => globalThis.d3.geoCentroid({ type: 'MultiPoint', coordinates: points });

/** Sant om en plats bara hör till hemresan, t.ex. en ny hemort. Den visas först i andra steget. */
function isOnlyBack(chapter, stop) {
  const out = chapter.routes.filter(route => route.phase === 0);
  return stop.role !== 'target' && !out.some(route => sameLonLat(route.from, stop.lonLat) || sameLonLat(route.to, stop.lonLat));
}

const sameLonLat = (a, b) => a[0] === b[0] && a[1] === b[1];

/**
 * Linjer som börjar och slutar nästan på samma ställe på skärmen blir en linje, t.ex. när två
 * personer reser från Lund och Dalby till Amerika. Namnen slås ihop: "ut 1920" och "ut 1921"
 * blir "ut 1920 och 1921".
 */
function mergeRoutes(routes, projection) {
  const merged = [], close = (a, b) => {
    const [p, q] = [projection(a), projection(b)];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) < 14;
  };
  for (const route of routes) {
    const same = merged.find(other => other.phase === route.phase && other.dashed === route.dashed
      && close(other.from, route.from) && close(other.to, route.to));
    if (!same) {
      merged.push({ ...route, labels: route.label ? [route.label] : [] });
      continue;
    }
    if (route.label && !same.labels.includes(route.label)) same.labels.push(route.label);
  }
  for (const route of merged) route.label = joinLabels(route.labels);
  return merged;
}

/** "ut 1920" och "ut 1921" blir "ut 1920 och 1921". Olika början skrivs ut var för sig. */
function joinLabels(labels) {
  if (labels.length < 2) return labels[0] || '';
  const words = labels.map(label => label.split(' '));
  const start = words[0].length > 1 && words.every(w => w.length > 1 && w[0] === words[0][0]) ? words[0][0] : '';
  const rest = start ? words.map(w => w.slice(1).join(' ')) : labels;
  const unique = [...new Set(rest)];
  const joined = unique.length < 2 ? unique[0] : unique.slice(0, -1).join(', ') + ' och ' + unique[unique.length - 1];
  return (start ? start + ' ' : '') + joined;
}

/**
 * Hur mycket varje linje böjer. Linjer mellan samma två platser åt samma håll böjer olika mycket,
 * så att de inte ligger på varandra. En linje åt andra hållet böjer redan åt andra sidan.
 */
function bendsFor(routes) {
  const seen = new Map();
  return routes.map(route => {
    const key = route.from.join() + '>' + route.to.join();
    const count = seen.get(key) || 0;
    seen.set(key, count + 1);
    return -0.16 * (1 + count * 0.6);
  });
}

/** Sant om rutan täcker någon plats eller någon del av en linje. */
function covers(rect, projection, chapter) {
  const margin = 18, near = ([x, y]) => x > rect.x0 - margin && x < rect.x1 + margin && y > rect.y0 - margin && y < rect.y1 + margin;
  if (chapter.stops.some(stop => near(projection(stop.lonLat)))) return true;
  const bends = bendsFor(chapter.routes);
  return chapter.routes.some((route, i) => {
    const line = curve(projection(route.from), projection(route.to), bends[i]);
    for (let t = 0; t <= 1; t += 0.05) if (near(line.at(t))) return true;
    return false;
  });
}

function animateStroke(path, length, delay) {
  path.style.strokeDasharray = `${length} ${length}`;
  path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { duration: DRAW_TIME, delay, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' })
    .finished.then(() => { path.style.strokeDasharray = ''; }, () => {});
}

const grow = (rect, by) => ({ x0: rect.x0 - by, y0: rect.y0 - by, x1: rect.x1 + by, y1: rect.y1 + by });
const rectOf = r => ({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const inside = (rect, bounds) => rect.x0 > bounds.x0 && rect.x1 < bounds.x1 && rect.y0 > bounds.y0 && rect.y1 < bounds.y1;

function norm([x, y]) {
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
}

/** Mercators y för en latitud, och tillbaka. Används när kartan glider, så att den rör sig jämnt. */
const mercatorY = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const latitudeOf = y => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
