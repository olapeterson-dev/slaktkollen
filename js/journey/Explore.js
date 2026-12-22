// "Utforska fritt": kartan visar var alla bodde ett visst år.
//
// Året väljs på tidslinjen (dra, klicka eller använd piltangenterna) eller med Spela.
// Klicka på en plats för att se vilka som bodde där, och på en person för att se hennes väg
// genom livet. Grenarna kan filtreras, och de utgår från "jag" eller en person man väljer.
// Kartan går att dra och zooma. Allt som går med musen går också med tangentbordet, via panelen.

import { esc } from '../utils.js';
import { BRANCHES, COLORS, curve } from './MapView.js';
import { yearText } from './homes.js';
import { placeKey, savedPlace } from './places.js';
import { branchIndex, findBranches } from './story.js';
import { lifePath, movesIn, placesAt } from './where.js';
import { years } from '../FamilyTree.js';

const FRAME = 14;
const MOBILE = 760;
const GAP = 34;               // panelens avstånd till ramen
const PANEL_WIDTH = 380;
const FIT_PAD = 60;
const MIN_RADIUS = 1.3;
const PLAY_STEP = 260;        // millisekunder per år när man spelar
const PLAY_STEP_CALM = 700;   // med prefers-reduced-motion går det lugnare
const MAX_LISTED = 10;        // så många platser och personer visas i panelen, sedan "och 3 till"
const SERIF = '"IM Fell English"';
const INK = { line: COLORS.ink, text: COLORS.ink, onSweden: COLORS.ink };

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Explore {
  /** view är resan, som äger kartan, tidslinjen och ramen. */
  constructor(view) {
    this.view = view;
    this.tree = view.tree;
    this.map = view.map;
    this.root = view.root;
    this.branches = findBranches(this.tree, this.root);
    this.filter = 'all';        // 'all', 'core' eller grenens nummer
    this.place = null;          // vald plats (nyckel), eller null
    this.person = null;         // vald person (id), eller null
    this.transform = null;      // hur kartan är dragen och zoomad
    this.active = false;
    this.placeOf = name => savedPlace(this.tree, name);
    this.onPanelClick = event => this.handleClick(event);
    this.onPanelChange = event => this.handleChange(event);
  }

  find(selector) {
    return this.view.find(selector);
  }

  /* ---------- öppna och stänga ---------- */

  open(year) {
    const { view } = this;
    const [first, last] = view.story.span;
    this.year = Math.max(first, Math.min(last, year || first));
    this.active = true;
    view.element.classList.add('is-exploring');
    this.find('.j-box').hidden = true;
    const panel = this.find('.j-panel');
    panel.hidden = false;
    panel.innerHTML = this.panelHtml();
    panel.addEventListener('click', this.onPanelClick);
    panel.addEventListener('change', this.onPanelChange);
    this.setupTimeline();
    this.setupZoom();
    this.layout();
    this.find('.j-time').focus({ preventScroll: true });
  }

  close() {
    this.stop();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.active) return;
    this.active = false;
    const { view } = this, panel = this.find('.j-panel');
    panel.hidden = true;
    panel.innerHTML = '';
    panel.removeEventListener('click', this.onPanelClick);
    panel.removeEventListener('change', this.onPanelChange);
    globalThis.d3.select(this.map.svg).on('.zoom', null).on('click', null);
    this.map.svg.style.cursor = '';
    const time = this.find('.j-time');
    time.removeEventListener('pointerdown', this.onPointer);
    time.removeEventListener('keydown', this.onTimeKey);
    for (const name of ['tabindex', 'role', 'aria-label', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) time.removeAttribute(name);
    time.setAttribute('aria-hidden', 'true');
    view.element.classList.remove('is-exploring');
  }

  /** Var panelen och kartan ska stå. Görs om när fönstret ändrar storlek. */
  layout() {
    const { map, view } = this, width = window.innerWidth, height = window.innerHeight;
    const isMobile = width < MOBILE;
    view.element.classList.toggle('is-mobile', isMobile);
    const panel = this.find('.j-panel'), time = this.find('.j-time').getBoundingClientRect();
    panel.style.cssText = '';
    const points = view.story.places.map(name => this.placeOf(name)).filter(Boolean).map(p => [p.lon, p.lat]);
    let region;
    if (isMobile) {
      const mapHeight = Math.round(Math.max(240, (time.top - FRAME) * 0.56));
      map.resize(width, mapHeight);
      Object.assign(panel.style, { top: mapHeight + 'px', bottom: (height - time.top) + 'px' });
      region = [[FRAME + 30, FRAME + 64], [width - FRAME - 30, mapHeight - 30]];
      this.mapHeight = mapHeight;
      this.panelRect = null;
      this.middle = [width / 2, mapHeight / 2];
    } else {
      map.resize(width, height);
      const rect = { x0: FRAME + GAP, y0: FRAME + 70, x1: FRAME + GAP + PANEL_WIDTH, y1: time.top - GAP };
      Object.assign(panel.style, { left: rect.x0 + 'px', top: rect.y0 + 'px', width: PANEL_WIDTH + 'px', maxHeight: (rect.y1 - rect.y0) + 'px' });
      region = [[rect.x1 + FIT_PAD + 20, FRAME + FIT_PAD], [width - FRAME - FIT_PAD, time.top - FIT_PAD]];
      this.mapHeight = height;
      this.panelRect = rect;
      this.middle = [(rect.x1 + width - FRAME) / 2, (FRAME + time.top) / 2];
    }
    this.base = map.fit(points.length ? points : [[15, 62]], region, MIN_RADIUS);
    this.transform = globalThis.d3.zoomIdentity;
    globalThis.d3.select(map.svg).call(this.zoom.transform, this.transform);
    view.drawTimeline();
    this.redraw();
    this.update();
  }

  /* ---------- kartan ---------- */

  setupZoom() {
    const { d3 } = globalThis;
    this.zoom = d3.zoom().scaleExtent([0.4, 60]).clickDistance(5).on('zoom', event => {
      this.transform = event.transform;
      this.frame ||= requestAnimationFrame(() => {
        this.frame = 0;
        this.redraw();
      });
    });
    d3.select(this.map.svg).call(this.zoom).on('dblclick.zoom', null).on('click', event => {
      const hit = event.target.closest?.('[data-place]');
      this.selectPlace(hit ? hit.dataset.place : null);
      if (hit) this.showDetail();
    });
  }

  /** Projektionen med det som användaren har dragit och zoomat. */
  projection() {
    const { d3 } = globalThis, { k, x, y } = this.transform, base = this.base;
    const [tx, ty] = base.translate();
    return d3.geoConicConformal().rotate(base.rotate()).parallels(base.parallels())
      .scale(base.scale() * k).translate([tx * k + x, ty * k + y]);
  }

  redraw() {
    this.map.draw(this.projection());
    this.drawOverlay();
  }

  zoomBy(factor) {
    const { d3 } = globalThis, selection = d3.select(this.map.svg);
    // Zooma kring den valda platsen, annars kring mitten av den del av kartan som syns bredvid panelen.
    const chosen = this.current?.find(p => p.key === this.place);
    const center = chosen ? this.map.project(chosen.lonLat) : this.middle;
    if (reducedMotion()) selection.call(this.zoom.scaleBy, factor, center);
    else selection.transition().duration(350).call(this.zoom.scaleBy, factor, center);
  }

  showAll() {
    globalThis.d3.select(this.map.svg).call(this.zoom.transform, globalThis.d3.zoomIdentity);
  }

  /* ---------- vem räknas ---------- */

  /** Sant om personen hör till det som visas: alla, en gren eller den närmaste familjen. */
  includes(id) {
    if (this.filter === 'all') return true;
    if (this.filter === 'core') return !!this.branches.core?.has(id);
    return !!this.branches[this.filter]?.members.has(id);
  }

  colorOf(id) {
    const branch = branchIndex(this.branches, id);
    return branch !== null && branch >= 0 ? BRANCHES[branch % BRANCHES.length] : INK;
  }

  /** Färgen för en plats: grenen som flest av de boende hör till. */
  placeColor(residents) {
    const count = new Map();
    for (const { person } of residents) {
      const color = this.colorOf(person.id);
      count.set(color, (count.get(color) || 0) + 1);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || INK;
  }

  /* ---------- linjer, platser och namn ---------- */

  drawOverlay() {
    const { map, view } = this, include = id => this.includes(id);
    const { places } = placesAt(this.tree, this.year, this.placeOf, include);
    this.current = places;
    const nordic = map.isNordic(map.projection);
    map.clearOverlay();
    const taken = [];
    if (this.panelRect) taken.push(grow(this.panelRect, 8));
    taken.push(grow(rectOf(this.find('.j-title').getBoundingClientRect()), 6), grow(rectOf(this.find('.j-tools').getBoundingClientRect()), 6));
    const bottom = this.panelRect ? this.find('.j-time').getBoundingClientRect().top - 4 : this.mapHeight - 4;
    const bounds = { x0: FRAME + 4, y0: FRAME + 4, x1: map.width - FRAME - 4, y1: bottom };
    const lines = map.add('g', { class: 'j-routes' });
    const block = route => {
      for (let s = 1; s < 24; s++) {
        const [x, y] = route.at(s / 24);
        taken.push({ x0: x - 3, y0: y - 3, x1: x + 3, y1: y + 3 });
      }
    };

    // Flyttarna det här året.
    for (const move of movesIn(this.tree, this.year, include)) {
      const to = this.placeOf(move.to);
      if (!to) continue;
      for (const leg of move.legs) {
        const from = this.placeOf(leg.from);
        if (!from) continue;
        const route = curve(map.project([from.lon, from.lat]), map.project([to.lon, to.lat]), -0.16);
        map.add('path', { d: route.d, class: 'j-route', stroke: this.colorOf(leg.persons[0].id).line }, lines);
        block(route);
      }
    }

    // Den valda personens väg genom livet, prickad, med årtalen vid platserna.
    const pathLabels = [];
    if (this.person && this.tree.person(this.person)) {
      const homes = lifePath(this.tree.person(this.person), this.placeOf), color = this.colorOf(this.person);
      for (let i = 1; i < homes.length; i++) {
        const a = this.placeOf(homes[i - 1].place), b = this.placeOf(homes[i].place);
        if (a === b || (a.lat === b.lat && a.lon === b.lon)) continue;
        const route = curve(map.project([a.lon, a.lat]), map.project([b.lon, b.lat]), -0.16);
        map.add('path', { d: route.d, class: 'j-route is-dashed', stroke: color.line }, lines);
        block(route);
      }
      for (const home of homes) {
        const p = this.placeOf(home.place);
        pathLabels.push({ name: home.place, lonLat: [p.lon, p.lat], year: yearText(home.from) });
      }
    }

    // Platserna. Ringen blir större ju fler som bodde där.
    const dots = map.add('g', { class: 'j-places' });
    const stops = places.map(place => ({
      ...place, xy: map.project(place.lonLat), r: 3.6 + 2.2 * Math.sqrt(place.residents.length), color: this.placeColor(place.residents),
    }));
    for (const stop of stops) {
      const [x, y] = stop.xy;
      taken.push({ x0: x - stop.r - 2, y0: y - stop.r - 2, x1: x + stop.r + 2, y1: y + stop.r + 2 });
      if (stop.key === this.place) map.add('circle', { cx: x, cy: y, r: stop.r + 4, fill: 'none', stroke: COLORS.ink, 'stroke-width': 1.2 }, dots);
      map.add('circle', { cx: x, cy: y, r: stop.r, class: 'j-ring', stroke: stop.color.line, fill: map.groundAt(stop.lonLat) }, dots);
      map.add('circle', { cx: x, cy: y, r: 1.5, fill: stop.color.line }, dots);
      // En större osynlig yta att klicka på, så att det går att träffa med fingret.
      map.add('circle', { cx: x, cy: y, r: Math.max(stop.r + 6, 16), fill: 'transparent', class: 'j-hit', 'data-place': stop.key }, dots);
    }

    // Namnen: den valda platsen först, sedan de med flest boende.
    const labels = map.add('g', { class: 'j-labels' });
    const ordered = stops.slice().sort((a, b) => (b.key === this.place) - (a.key === this.place) || b.residents.length - a.residents.length);
    for (const stop of ordered) {
      const ground = map.groundAt(stop.lonLat);
      const font = `${nordic ? '' : 'italic '}21px ${SERIF}`;
      const lines = [{ text: stop.name, font, size: 21, cls: 'j-place-label' + (nordic ? ' is-upright' : ''), color: COLORS.ink }];
      const count = stop.residents.length;
      lines.push({ text: count === 1 ? stop.residents[0].person.first?.split(' ')[0] || '1 person' : `${count} personer`, font: `italic 18px ${SERIF}`, size: 18, cls: 'j-note-label', color: ground === COLORS.sweden ? stop.color.onSweden : stop.color.text });
      const spot = view.labelSpot(stop, lines, taken, bounds) || view.labelSpot(stop, lines.slice(0, 1), taken, bounds);
      if (!spot) continue;
      taken.push(spot.rect);
      let y = spot.rect.y0;
      for (const line of lines.slice(0, spot.rect.y1 - spot.rect.y0 > 30 ? 2 : 1)) {
        y += line.size * 0.86;
        view.text(labels, line.text, spot.x, y, { anchor: spot.anchor, cls: line.cls, color: line.color, ground });
        y += line.size * 0.3;
      }
    }

    // Årtalen längs den valda personens väg, där det finns plats.
    for (const label of pathLabels) {
      if (!label.year) continue;
      const [x, y] = map.project(label.lonLat), width = map.textWidth(label.year, `italic 18px ${SERIF}`);
      for (const [dx, dy] of [[-width / 2, 24], [-width / 2, -30], [10, 24], [-width - 10, 24]]) {
        const rect = { x0: x + dx, y0: y + dy - 14, x1: x + dx + width, y1: y + dy + 4 };
        if (!inside(rect, bounds) || taken.some(other => overlaps(rect, other))) continue;
        taken.push(rect);
        view.text(labels, label.year, rect.x0, y + dy, { anchor: 'start', cls: 'j-route-label', color: this.colorOf(this.person).text, ground: map.groundAt(label.lonLat) });
        break;
      }
    }
    this.map.svg.style.cursor = 'grab';
  }

  /* ---------- panelen ---------- */

  panelHtml() {
    const { tree } = this;
    const people = Object.keys(tree.persons).sort((a, b) => tree.name(a).localeCompare(tree.name(b), 'sv'));
    const options = people.map(id => `<option value="${esc(id)}"${id === this.root ? ' selected' : ''}>${esc(tree.name(id))}</option>`).join('');
    return `<div class="j-inner">
      <div class="j-now"><p class="j-year"><span class="j-num"></span></p><p class="j-sum" aria-live="polite"></p></div>
      <div class="j-buttons">
        <button type="button" class="j-btn" data-x="play" aria-pressed="false">Spela</button>
        <button type="button" class="j-btn" data-x="zoomin" aria-label="Zooma in">+</button>
        <button type="button" class="j-btn" data-x="zoomout" aria-label="Zooma ut">−</button>
        <button type="button" class="j-btn" data-x="all">Visa allt</button>
      </div>
      <label class="j-field">Grenarna utgår från<select data-x="root">${options}</select></label>
      <div class="j-chips" role="group" aria-label="Visa gren">${this.chipsHtml()}</div>
      <div class="j-detail"></div>
    </div>`;
  }

  chipsHtml() {
    const chip = (value, text, color) => `<button type="button" class="j-chip" data-filter="${value}" aria-pressed="${String(this.filter) === String(value)}">${color ? `<i style="background:${color}"></i>` : ''}${esc(text)}</button>`;
    return chip('all', 'Alla') + this.branches.map((branch, i) => chip(i, branch.name, BRANCHES[i % BRANCHES.length].line)).join('')
      + (this.branches.length ? chip('core', 'Närmaste familjen', COLORS.ink) : '');
  }

  /** Uppdaterar det som beror på året: årtalet, summan, listan och kartan. */
  update() {
    const { tree } = this, include = id => this.includes(id);
    const { places, unplaced, unknown } = placesAt(tree, this.year, this.placeOf, include);
    this.find('.j-panel .j-num').textContent = this.year;
    const count = places.reduce((sum, p) => sum + p.residents.length, 0);
    const parts = [count ? `${count} ${count === 1 ? 'person' : 'personer'} på ${places.length} ${places.length === 1 ? 'plats' : 'platser'}` : 'Ingen med känd bostad'];
    if (unplaced.length) parts.push(`${unplaced.length} på platser som inte finns på kartan`);
    if (unknown.length) parts.push(`${unknown.length} med okänd bostad`);
    this.find('.j-sum').textContent = parts.join('. ') + '.';
    this.find('.j-detail').innerHTML = this.person ? this.personHtml() : this.place ? this.placeHtml(places) : this.overviewHtml(places, unplaced, unknown);
    this.view.markYear(this.year);
    const time = this.find('.j-time');
    time.setAttribute('aria-valuenow', this.year);
    time.setAttribute('aria-valuetext', `År ${this.year}. ${parts.join('. ')}`);
  }

  overviewHtml(places, unplaced, unknown) {
    if (!places.length && !unplaced.length && !unknown.length) {
      return `<p class="j-note">Ingen ${this.filter === 'all' ? 'i släkten' : 'av dem'} levde det här året, så långt trädet vet.</p>`;
    }
    let html = '';
    if (places.length) {
      html += `<h3 class="j-sub">Platser</h3><ul class="j-list">${places.slice(0, MAX_LISTED).map(place =>
        `<li><button type="button" data-place="${esc(place.key)}">${esc(place.name)}</button> <small>${place.residents.length}</small></li>`).join('')}</ul>`;
      if (places.length > MAX_LISTED) html += `<p class="j-note">och ${places.length - MAX_LISTED} till</p>`;
    }
    const people = (title, list) => list.length ? `<h3 class="j-sub">${title}</h3><ul class="j-list">${list.slice(0, MAX_LISTED).map(person =>
      `<li><button type="button" data-person="${esc(person.id)}">${esc(this.tree.name(person.id))}</button></li>`).join('')}</ul>${list.length > MAX_LISTED ? `<p class="j-note">och ${list.length - MAX_LISTED} till</p>` : ''}` : '';
    html += people('Okänd bostad', unknown);
    html += people('Bodde på en plats som inte finns på kartan', unplaced.map(entry => entry.person));
    return html;
  }

  placeHtml(places) {
    const place = places.find(p => p.key === this.place);
    const name = place?.name || this.placeName || '';
    let html = `<h3 class="j-sub">${esc(name)} år ${this.year}</h3>`;
    if (!place) {
      html += `<p class="j-note">Ingen ${this.filter === 'all' ? '' : 'i den här grenen '}bodde här ${this.year}, så långt trädet vet.</p>`;
    } else {
      html += `<ul class="j-list">${place.residents.map(({ person, home, certain }) => {
        // Osäkert: boendet har inget slutår eller ett ungefärligt år, så det är inte säkert att personen bodde kvar.
        const details = [home.occupation, certain ? '' : 'antas bo kvar'].filter(Boolean).join(', ');
        return `<li><button type="button" data-person="${esc(person.id)}">${esc(this.tree.name(person.id))}</button>${details ? ` <small>${esc(details)}</small>` : ''}</li>`;
      }).join('')}</ul>`;
    }
    return html + '<button type="button" class="j-btn" data-x="back">Alla platser</button>';
  }

  personHtml() {
    const person = this.tree.person(this.person), lived = years(person);
    const homes = lifePath(person, () => true);
    let html = `<h3 class="j-sub">${esc(this.tree.name(person.id))}${lived ? ` <small>${esc(lived)}</small>` : ''}</h3>`;
    if (!homes.length) html += '<p class="j-note">Inga kända boenden.</p>';
    else {
      html += `<ul class="j-list">${homes.map(home => {
        const period = home.derived === 'birth' ? `född ${yearText(home.from) || 'okänt år'}` : home.derived === 'death' ? `död ${yearText(home.from) || 'okänt år'}`
          : [yearText(home.from) || '?', yearText(home.to) || ''].join('–');
        const placed = this.placeOf(home.place);
        const name = placed ? `<button type="button" data-place="${esc(placeKey(home.place))}">${esc(home.place)}</button>` : `${esc(home.place)} <small>(inte på kartan)</small>`;
        return `<li>${name} <small>${esc([period, home.occupation].filter(Boolean).join(', '))}</small></li>`;
      }).join('')}</ul>`;
    }
    return html + `<button type="button" class="j-btn" data-x="back">${this.place ? 'Tillbaka till platsen' : 'Alla platser'}</button>`;
  }

  handleClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    const { x, place, person, filter } = button.dataset;
    if (x === 'play') this.playing ? this.stop() : this.play();
    else if (x === 'zoomin') this.zoomBy(1.6);
    else if (x === 'zoomout') this.zoomBy(1 / 1.6);
    else if (x === 'all') this.showAll();
    else if (x === 'back') this.clearSelection();
    else if (place !== undefined) this.selectPlace(place);
    else if (person) this.selectPerson(person);
    else if (filter !== undefined) this.setFilter(filter);
    // Fokus på den nya listan, så att den som använder tangentbordet inte tappar bort sig.
    if (place !== undefined || person || x === 'back') this.showDetail();
  }

  handleChange(event) {
    if (event.target.dataset.x !== 'root') return;
    this.root = event.target.value;
    this.branches = findBranches(this.tree, this.root);
    this.filter = 'all';
    this.find('.j-chips').innerHTML = this.chipsHtml();
    this.update();
    this.drawOverlay();
  }

  /** Flyttar fokus till listan och scrollar panelen dit, utan att något annat flyttar sig. */
  showDetail() {
    const panel = this.find('.j-panel'), detail = this.find('.j-detail');
    detail.querySelector('button')?.focus({ preventScroll: true });
    panel.scrollTop = Math.max(0, detail.offsetTop - 8);
  }

  /** Tar bort valet av person och plats. */
  clearSelection() {
    if (this.person) this.person = null;
    else this.place = null;
    this.update();
    this.drawOverlay();
  }

  selectPlace(key) {
    this.place = key || null;
    this.person = null;
    this.placeName = this.current?.find(p => p.key === key)?.name || this.placeName;
    this.update();
    this.drawOverlay();
  }

  selectPerson(id) {
    this.person = id;
    this.update();
    this.drawOverlay();
  }

  setFilter(value) {
    this.filter = value === 'all' || value === 'core' ? value : +value;
    for (const chip of this.find('.j-chips').querySelectorAll('[data-filter]')) chip.setAttribute('aria-pressed', String(chip.dataset.filter === String(value)));
    this.update();
    this.drawOverlay();
  }

  /* ---------- året ---------- */

  setYear(year) {
    const [first, last] = this.view.story.span;
    const next = Math.max(first, Math.min(last, Math.round(year)));
    if (next === this.year) return;
    this.year = next;
    this.update();
    this.drawOverlay();
  }

  play() {
    const [first, last] = this.view.story.span;
    if (this.year >= last) this.setYear(first);
    this.playing = setInterval(() => {
      if (this.year >= last) this.stop();
      else this.setYear(this.year + 1);
    }, reducedMotion() ? PLAY_STEP_CALM : PLAY_STEP);
    const button = this.find('[data-x=play]');
    button.textContent = 'Pausa';
    button.setAttribute('aria-pressed', 'true');
  }

  stop() {
    clearInterval(this.playing);
    this.playing = null;
    const button = this.find('[data-x=play]');
    if (!button) return;
    button.textContent = 'Spela';
    button.setAttribute('aria-pressed', 'false');
  }

  /** Tidslinjen blir ett reglage: dra eller klicka, eller använd piltangenterna. */
  setupTimeline() {
    const time = this.find('.j-time'), [first, last] = this.view.story.span;
    time.removeAttribute('aria-hidden');
    Object.entries({ tabindex: '0', role: 'slider', 'aria-label': 'År', 'aria-valuemin': first, 'aria-valuemax': last })
      .forEach(([name, value]) => time.setAttribute(name, value));
    const yearAt = clientX => {
      const scale = this.view.timeScale, x = clientX - time.getBoundingClientRect().left;
      return scale.first + (x - scale.left) / (scale.right - scale.left) * (scale.last - scale.first);
    };
    this.onPointer = event => {
      this.stop();
      time.setPointerCapture(event.pointerId);
      this.setYear(yearAt(event.clientX));
      const move = e => this.setYear(yearAt(e.clientX));
      const up = () => {
        time.removeEventListener('pointermove', move);
        time.removeEventListener('pointerup', up);
        time.removeEventListener('pointercancel', up);
      };
      time.addEventListener('pointermove', move);
      time.addEventListener('pointerup', up);
      time.addEventListener('pointercancel', up);
    };
    this.onTimeKey = event => {
      const steps = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 };
      let year = null;
      if (event.key in steps) year = this.year + steps[event.key];
      else if (event.key === 'Home') year = first;
      else if (event.key === 'End') year = last;
      if (year === null) return;
      event.preventDefault();
      this.stop();
      this.setYear(year);
    };
    time.addEventListener('pointerdown', this.onPointer);
    time.addEventListener('keydown', this.onTimeKey);
  }
}

/* ---------- hjälpfunktioner ---------- */

const grow = (rect, by) => ({ x0: rect.x0 - by, y0: rect.y0 - by, x1: rect.x1 + by, y1: rect.y1 + by });
const rectOf = r => ({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const inside = (rect, bounds) => rect.x0 > bounds.x0 && rect.x1 < bounds.x1 && rect.y0 > bounds.y0 && rect.y1 < bounds.y1;
