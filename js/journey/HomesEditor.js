// Boendena i dialogen "Redigera person". Inget sparas förrän man klickar på Spara i dialogen:
// fram till dess ändras bara ett utkast här.
//
// Platsen söks i listan med orter. Har flera orter samma namn får man välja, och finns orten inte
// klickar man på kartan. Platsen sparas för trädet, så samma namn behöver bara placeras en gång.
// Ortlistan och kartan laddas först när man lägger till eller ändrar ett boende.

import { esc } from '../utils.js';
import { familyOf, movedWith, newHomeId, sortHomes, yearText } from './homes.js';
import { describePlace, loadPlaceList, placeId, placeKey, placeRecord, resolvePlace, searchPlaces } from './places.js';
import { showPlaceMap } from './placeMap.js';

const HOME_FIELDS = ['place', 'from', 'to', 'occupation', 'story', 'source'];
const SEARCH_DELAY = 120;           // millisekunder efter senaste tangenttrycket

export class HomesEditor {
  /**
   * @param tree    trädet
   * @param id      personen som redigeras, tomt för en ny person
   * @param element dialogen, där fälten finns
   */
  constructor(tree, id, element) {
    this.tree = tree;
    this.id = id;
    this.element = element;
    const person = id ? tree.person(id) : {};
    this.homes = (person.homes || []).map(home => ({ ...home }));
    this.hadHomes = Array.isArray(person.homes);
    this.moved = {};   // move-id → de andra som flyttade med
    for (const home of this.homes) if (home.move) this.moved[home.move] = movedWith(tree, id, home.move);
    this.places = new Map();   // platser som har valts nu och sparas med personen: id → post
    this.editing = null;       // boendet som visas i formuläret, eller null
    this.byKey = null;
    this.suggestions = [];
    this.options = [];
  }

  find(selector) {
    return this.element.querySelector(selector);
  }

  /* ---------- listan ---------- */

  html() {
    const rows = this.homes.map(home => this.rowHtml(home)).join('')
      || '<p class="none">Inga boenden än. Utan boenden används födelse- och dödsort i resan.</p>';
    return `<div class="sec homes"><h3>Boenden${this.editing ? '' : '<button type="button" data-act="homeadd">+ Lägg till</button>'}</h3>
      ${rows}${this.editing ? this.formHtml() : ''}</div>`;
  }

  rowHtml(home) {
    const period = [yearText(home.from) || '?', yearText(home.to) || '?'].join('–');
    const others = (this.moved[home.move] || []).map(other => this.tree.name(other).split(' ')[0]);
    const details = [period, home.occupation, others.length ? 'med ' + others.join(', ') : ''].filter(Boolean).join(' · ');
    return `<div class="rel"><div class="go">${esc(home.place)}<small>${esc(details)}</small></div>
      <button type="button" class="chip" data-act="homeedit" data-id="${esc(home.id)}">Ändra</button>
      <button type="button" class="x" data-act="homedel" data-id="${esc(home.id)}" aria-label="Ta bort boendet i ${esc(home.place)}" title="Ta bort">×</button></div>`;
  }

  render() {
    const container = this.find('#homes');
    if (container) container.innerHTML = this.html();
  }

  /* ---------- formuläret ---------- */

  formHtml() {
    const h = this.editing;
    const field = (name, label, extra = '') => `<label>${label}<input id="h_${name}" value="${esc(h[name])}" autocomplete="off"${extra}></label>`;
    const family = this.familyIds();
    const moved = new Set(this.moved[h.move] || []);
    const checks = family.map(other => `<label><input type="checkbox" data-moved="${esc(other)}"${moved.has(other) ? ' checked' : ''}>${esc(this.tree.name(other))}</label>`).join('');
    return `<div class="homeform" role="group" aria-label="Boende">
      <label class="full">Plats<input id="h_place" value="${esc(h.place)}" autocomplete="off" placeholder="T.ex. Lund eller Ljungby, Kalmar" aria-describedby="h_where"></label>
      <div id="h_sugg" class="sugg" hidden></div>
      <div id="h_where" class="where" aria-live="polite"></div>
      <div id="h_map" class="pickmap" hidden></div>
      <div class="grid2">
        ${field('from', 'Från år', ' placeholder="1890, ca 1890 eller före 1890"')}
        ${field('to', 'Till år', ' placeholder="Tomt om okänt"')}
        ${field('occupation', 'Yrke', ' placeholder="T.ex. snickare"')}
        ${field('source', 'Källa', ' placeholder="T.ex. husförhör 1895"')}
        <label class="full">Kort berättelse<textarea id="h_story" class="prose short" placeholder="Det som är känt om tiden här">${esc(h.story)}</textarea></label>
      </div>
      ${family.length ? `<div class="checks"><b class="label">Flyttade med</b>${checks}<p class="hint">De som flyttade med får samma boende, och på kartan blir det en gemensam linje.</p></div>` : ''}
      <div class="foot"><button type="button" class="btn ghost" data-act="homecancel">Avbryt</button><button type="button" class="btn" data-act="homeok">Klar</button></div>
    </div>`;
  }

  /** De som kan ha flyttat med: familjen, och de som redan har flyttat med i det här boendet. */
  familyIds() {
    if (!this.id) return [];
    return [...new Set([...familyOf(this.tree, this.id), ...(this.moved[this.editing.move] || [])])];
  }

  add() {
    this.open({ id: newHomeId(), place: '', from: '', to: '', occupation: '', story: '', source: '', isNew: true });
  }

  edit(homeId) {
    const home = this.homes.find(h => h.id === homeId);
    if (home) this.open({ ...home });
  }

  open(home) {
    this.editing = home;
    this.render();
    this.find('#h_place').focus();
    this.loadList().then(() => this.showWhere());
  }

  remove(homeId) {
    this.homes = this.homes.filter(h => h.id !== homeId);
    this.render();
  }

  cancel() {
    this.editing = null;
    this.render();
  }

  /** Läser formuläret och lägger boendet i utkastet. Ger false om det inte finns någon plats. */
  apply() {
    const home = this.editing;
    if (!home) return true;
    for (const field of HOME_FIELDS) home[field] = this.find('#h_' + field).value.trim();
    if (!home.place) {
      this.find('#h_place').focus();
      return false;
    }
    const moved = [...this.element.querySelectorAll('[data-moved]:checked')].map(box => box.dataset.moved);
    if (moved.length) {
      home.move ||= 'f' + newHomeId();
      this.moved[home.move] = moved;
    } else if (home.move) {
      this.moved[home.move] = [];   // ingen flyttade med längre, men de andras boenden ska tas bort
    }
    // En ort som bara finns en gång i listan placeras direkt.
    if (this.byKey && !this.placeFor(home.place)) {
      const found = resolvePlace(this.tree, this.byKey, home.place);
      if (found.status === 'unique') this.choosePlace(home.place, found.place);
    }
    const { isNew, ...saved } = home;
    const index = this.homes.findIndex(h => h.id === home.id);
    if (index >= 0) this.homes[index] = saved;
    else this.homes.push(saved);
    this.homes = sortHomes(this.homes);
    this.editing = null;
    this.render();
    return true;
  }

  /** Det som sparas med personen: { homes, places, moved }. homes är null om inget ska ändras. */
  result() {
    if (this.editing && this.find('#h_place')?.value.trim()) this.apply();
    const homes = this.homes.length || this.hadHomes ? this.homes : null;
    return { homes, places: [...this.places.values()], moved: this.moved };
  }

  /* ---------- platsen ---------- */

  async loadList() {
    if (this.byKey) return;
    this.setWhere('<span class="hint">Hämtar ortlistan…</span>');
    try {
      this.byKey = await loadPlaceList();
    } catch {
      this.setWhere('<span class="hint">Ortlistan gick inte att hämta. Du kan ändå placera platsen på kartan.</span> <button type="button" class="chip" data-act="placemap">Placera på kartan</button>');
    }
  }

  /** Platsen som är vald nu, eller som redan är sparad i trädet. */
  placeFor(name) {
    return this.places.get(placeId(name)) || (placeKey(name) && this.tree.meta[placeId(name)]) || null;
  }

  choosePlace(name, place) {
    const record = placeRecord(name, { ...place, from: place.from || 'lista' });
    record.kind = place.kind || '';
    this.places.set(record.id, record);
  }

  /** Anropas när man skriver i fältet för plats. */
  onInput() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.showSuggestions();
      this.showWhere();
    }, SEARCH_DELAY);
  }

  showSuggestions() {
    const box = this.find('#h_sugg'), query = this.find('#h_place')?.value.trim();
    if (!box) return;
    this.suggestions = this.byKey && query ? searchPlaces(this.byKey, query) : [];
    const exact = this.suggestions.length === 1 && placeKey(this.suggestions[0].name) === placeKey(query);
    box.hidden = !this.suggestions.length || exact;
    box.innerHTML = this.suggestions.map((hit, i) => `<button type="button" data-act="placepick" data-i="${i}">${esc(hit.name)} <small>${esc(describePlace(hit))}</small></button>`).join('');
  }

  pickSuggestion(i) {
    const hit = this.suggestions[i];
    if (!hit) return;
    const input = this.find('#h_place');
    // Finns flera orter med samma namn i trädet sparas området med, t.ex. "Lund, Gävleborg".
    const name = this.needsArea(hit) ? `${hit.name}, ${hit.area}` : hit.name;
    input.value = name;
    this.choosePlace(name, hit);
    this.find('#h_sugg').hidden = true;
    this.showWhere();
    input.focus();
  }

  /** Sant om namnet redan är placerat någon annanstans i trädet. Då behövs området för att skilja dem åt. */
  needsArea(hit) {
    const other = this.placeFor(hit.name);
    return other && (Math.abs(other.lat - hit.lat) > 0.05 || Math.abs(other.lon - hit.lon) > 0.05);
  }

  pickOption(i) {
    const hit = this.options[i], name = this.find('#h_place').value.trim();
    if (!hit) return;
    this.choosePlace(name, hit);
    this.showWhere();
  }

  /** Väljer platsen igen, fast den redan är placerad. */
  replace() {
    const name = this.find('#h_place').value.trim();
    this.places.delete(placeId(name));
    this.showWhere(true);
  }

  /** Visar var platsen ligger, eller vad som behöver väljas. */
  showWhere(again = false) {
    const name = this.find('#h_place')?.value.trim();
    if (!name) return this.setWhere('');
    const chosen = !again && this.placeFor(name);
    const mapButton = '<button type="button" class="chip" data-act="placemap">Placera på kartan</button>';
    if (chosen) {
      const text = chosen.kind || chosen.area ? `Placerad: ${esc(chosen.name)}, ${esc(describePlace(chosen))}.` : 'Placerad på kartan.';
      return this.setWhere(`<span class="ok">${text}</span> <button type="button" class="chip" data-act="placeagain">Välj en annan</button>`);
    }
    if (!this.byKey) return this.setWhere(mapButton);
    const found = resolvePlace({ meta: {} }, this.byKey, name);
    this.options = found.options || (found.place ? [found.place] : []);
    if (found.status === 'missing') {
      return this.setWhere(`<span class="hint">${esc(name)} finns inte i ortlistan.</span> ${mapButton}`);
    }
    if (found.status === 'unique') {
      return this.setWhere(`<span class="hint">${esc(name)}, ${esc(describePlace(found.place))}. Placeras när du klickar på Klar.</span> ${mapButton}`);
    }
    const buttons = this.options.map((hit, i) => `<button type="button" class="chip" data-act="placeopt" data-i="${i}">${esc(describePlace(hit))}</button>`).join('');
    this.setWhere(`<span class="hint">${this.options.length} orter heter ${esc(name)}. Vilken är det?</span><span class="opts">${buttons} ${mapButton}</span>`);
  }

  setWhere(html) {
    const where = this.find('#h_where');
    if (where) where.innerHTML = html;
  }

  /* ---------- kartan ---------- */

  /** Visar en karta där man klickar ut platsen. */
  async openMap() {
    const box = this.find('#h_map'), name = this.find('#h_place').value.trim();
    if (!name) {
      this.find('#h_place').focus();
      return;
    }
    await showPlaceMap(box, {
      name,
      chosen: this.placeFor(name),
      known: [...Object.values(this.tree.meta), ...this.places.values()],
      onPick: (lat, lon) => {
        this.choosePlace(name, { lat, lon, area: '', kind: '', from: 'karta' });
        this.showWhere();
      },
    });
  }
}
