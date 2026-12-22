// Det som visas innan resan startar: vilket träd, vem grenarna utgår från, och vad som saknas.
//
// Platser som inte finns på kartan och personer utan årtal kommer inte med i resan. Här kan man
// fylla i dem direkt, eller hoppa över dem. Inget gissas: en ort som finns flera gånger i listan
// får användaren välja, och en ort som inte finns pekar användaren ut på kartan.
// Inget sparas förrän man klickar på Starta resan.

import { esc } from '../utils.js';
import { homesOf, yearOf } from './homes.js';
import { describePlace, loadPlaceList, placeKey, placeRecord, resolvePlace, savedPlace } from './places.js';
import { showPlaceMap } from './placeMap.js';
import { buildStory, defaultRoot } from './story.js';
import { RESA_ID, journeySettings, withSettings } from './edits.js';

const MAX_LISTED = 12;   // fler personer utan årtal än så visas som "och 5 till"

export class Prepare {
  /** app är appen. chooseTree är sant om användaren ska få välja träd först. */
  constructor(app, { chooseTree = false } = {}) {
    this.app = app;
    this.tree = app.tree;
    this.chooseTree = chooseTree;
    this.places = [];    // platser som saknas: { name, status, place, options, chosen }
    this.undated = [];   // personer utan några årtal
  }

  get dialogs() {
    return this.app.dialogs;
  }

  find(selector) {
    return this.dialogs.find(selector);
  }

  get canEdit() {
    return this.app.storage.mode !== 'shared';
  }

  async open() {
    const { app } = this;
    if (this.chooseTree) {
      this.showTrees();
      return;
    }
    this.dialogs.open('<h2>Skapa resa</h2><p class="hint">Letar efter platserna på kartan…</p>');
    let byKey = null;
    try {
      byKey = await loadPlaceList();
    } catch {
      // Utan listan kan platserna fortfarande pekas ut på kartan.
    }
    if (app.prepare !== this) return;   // användaren har hunnit göra något annat
    this.findMissing(byKey);
    this.render();
  }

  /** Flera träd: användaren väljer vilket. */
  showTrees() {
    const { archive } = this.app;
    archive.read();
    const rows = archive.trees.map(({ id, name }) => {
      const isOpen = id === archive.active;
      const count = isOpen ? Object.keys(this.tree.persons).length : archive.countPersons(id);
      return `<div class="tree"><span class="name">${esc(name)}</span><small>${count} ${count === 1 ? 'person' : 'personer'}${isOpen ? ' · öppet nu' : ''}</small>
        ${count ? `<button class="btn${isOpen ? ' pri' : ''}" data-act="journeytree" data-id="${esc(id)}">Välj</button>` : ''}</div>`;
    }).join('');
    this.dialogs.open(`<h2>Skapa resa</h2><p class="hint" style="margin:-6px 0 14px">Vilket träd ska resan handla om?</p>
      <div class="trees">${rows}</div><div class="foot"><button class="btn ghost" data-act="close">Avbryt</button></div>`);
  }

  /* ---------- det som saknas ---------- */

  /** Platser som inte är placerade och personer utan årtal. Platser som bara finns en gång i listan placeras direkt. */
  findMissing(byKey) {
    const names = new Map();
    for (const person of Object.values(this.tree.persons)) {
      for (const home of homesOf(person)) {
        if (home.place && !names.has(placeKey(home.place))) names.set(placeKey(home.place), home.place.trim());
      }
    }
    this.places = [];
    this.placeCount = names.size;
    for (const name of names.values()) {
      const found = byKey ? resolvePlace(this.tree, byKey, name) : { status: savedPlace(this.tree, name) ? 'saved' : 'missing' };
      if (found.status === 'saved') continue;
      this.places.push({ name, ...found, chosen: found.status === 'unique' ? found.place : null });
    }
    this.places.sort((a, b) => (a.status === 'unique') - (b.status === 'unique') || a.name.localeCompare(b.name, 'sv'));
    this.undated = Object.values(this.tree.persons).filter(person =>
      yearOf(person.birth) === null && yearOf(person.death) === null && !homesOf(person).some(home => yearOf(home.from) !== null));
  }

  render() {
    const { tree } = this;
    const root = journeySettings(tree).root || defaultRoot(tree, this.app.selected);
    const people = Object.keys(tree.persons).sort((a, b) => tree.name(a).localeCompare(tree.name(b), 'sv'));
    const options = people.map(id => `<option value="${esc(id)}"${id === root ? ' selected' : ''}>${esc(tree.name(id))}</option>`).join('');
    const auto = this.places.filter(p => p.status === 'unique');
    const open = this.places.filter(p => p.status !== 'unique');
    let html = `<h2>Skapa resa</h2>
      <label>Släktens grenar utgår från<select id="jroot">${options}</select></label>
      <p class="hint">Resan visar en gren för varje far- och morförälder till personen.</p>`;
    // Utan några platser alls finns inget att visa på kartan.
    if (!this.placeCount) {
      html += `<p class="warn">Ingen i trädet har någon plats än, så det finns inget att visa på kartan.
        ${this.canEdit ? 'Lägg till boenden, födelseort eller dödsort på personerna först.' : ''}</p>
        <div class="foot"><button class="btn pri" data-act="close">Okej</button></div>`;
      this.dialogs.open(html);
      return;
    }
    if (open.length || (this.undated.length && this.canEdit)) {
      html += '<p class="hint">Det här saknas för att allt ska komma med. Fyll i det du vet, resten hoppas över.</p>';
    } else {
      html += '<p class="hint">Alla platser finns på kartan.</p>';
    }
    if (open.length) {
      html += `<div class="sec"><h3>Platser som inte finns på kartan</h3>${open.map(p => this.placeHtml(p)).join('')}</div>`;
    }
    if (auto.length) {
      html += `<p class="hint">Hittade på kartan: ${esc(auto.map(p => p.name).join(', '))}.</p>`;
    }
    if (this.undated.length && this.canEdit) {
      const shown = this.undated.slice(0, MAX_LISTED);
      const more = this.undated.length - shown.length;
      html += `<div class="sec"><h3>Personer utan årtal</h3>
        <p class="hint" style="margin-top:0">Utan något år vet resan inte när de levde. Skriv födelseåret om du vet det, gärna med ca, före eller efter.</p>
        ${shown.map(person => `<label class="undated">${esc(tree.name(person.id))}<input data-birth="${esc(person.id)}" inputmode="text" autocomplete="off" placeholder="Födelseår, t.ex. ca 1850"${this.canEdit ? '' : ' disabled'}></label>`).join('')}
        ${more ? `<p class="hint">och ${more} till</p>` : ''}</div>`;
    }
    if (this.canEdit) html += this.chaptersHtml(root);
    html += '<div class="foot"><button class="btn ghost" data-act="close">Avbryt</button><button class="btn pri" data-act="journeygo">Starta resan</button></div>';
    this.dialogs.open(html);
  }

  /**
   * Kapitlen i resan, med en ruta för att visa eller dölja vart och ett. Rubrikerna är de som
   * användaren har skrivit, annars de automatiska. Det första kapitlet visas alltid.
   */
  chaptersHtml(root) {
    const { chapters: edits } = journeySettings(this.tree);
    const chapters = buildStory(this.tree, { root, name: '' }).chapters.filter(c => c.stops.length).slice(1);
    if (!chapters.length) return '';
    const rows = chapters.map(chapter => {
      const edit = edits[chapter.key] || {};
      return `<label><input type="checkbox" data-chapter="${esc(chapter.key)}"${edit.hidden ? '' : ' checked'}> ${esc(chapter.year)} · ${esc(edit.title || chapter.title)}</label>`;
    }).join('');
    return `<details class="sec prep-chapters"><summary><h3>Kapitel</h3></summary>
      <p class="hint" style="margin-top:0">Bocka ur de kapitel som inte ska visas. Rubrik och text ändrar du i resan, med Ändra kapitlet.</p>
      <div class="checks">${rows}</div></details>`;
  }

  placeHtml(place) {
    const i = this.places.indexOf(place);
    let state;
    if (place.chosen) {
      state = `<span class="ok">${esc(describePlace(place.chosen))}</span> <button type="button" class="chip" data-act="journeyagain" data-i="${i}">Ändra</button>`;
    } else if (place.status === 'ambiguous') {
      state = `Flera orter heter så. Vilken?<span class="opts">${place.options.map((option, j) =>
        `<button type="button" class="chip" data-act="journeyopt" data-i="${i}" data-j="${j}">${esc(option.name)}, ${esc(describePlace(option))}</button>`).join('')}
        <button type="button" class="chip" data-act="journeymap" data-i="${i}">Ingen av dem – peka på kartan</button></span>`;
    } else {
      state = `Finns inte i listan. <button type="button" class="chip" data-act="journeymap" data-i="${i}">Peka ut på kartan</button>`;
    }
    if (!this.canEdit) state = 'Kommer inte med, eftersom trädet bara visas.';
    return `<div class="rel prep-place" data-place="${i}"><div class="go">${esc(place.name)}<small class="where">${state}</small></div></div><div class="pickmap" data-map="${i}" hidden></div>`;
  }

  /* ---------- knapparna ---------- */

  pickOption(i, j) {
    const place = this.places[i];
    if (!place?.options?.[j]) return;
    place.chosen = place.options[j];
    this.refreshPlace(i);
  }

  /** Ångrar valet för en plats, så att man kan välja igen. */
  again(i) {
    const place = this.places[i];
    if (!place) return;
    place.chosen = null;
    this.refreshPlace(i);
  }

  async openMap(i) {
    const place = this.places[i], box = this.find(`[data-map="${i}"]`);
    if (!place || !box) return;
    const known = Object.values(this.tree.meta).concat(this.places.map(p => p.chosen).filter(Boolean));
    await showPlaceMap(box, {
      name: place.name, chosen: place.chosen, known,
      onPick: (lat, lon) => {
        place.chosen = { lat, lon, area: '', kind: '', from: 'karta' };
        this.refreshPlace(i, false);
      },
    });
  }

  /** Ritar om raden för en plats. Kartan stängs om closeMap är sant. */
  refreshPlace(i, closeMap = true) {
    const row = this.find(`[data-place="${i}"]`);
    if (!row) return;
    const template = document.createElement('template');
    template.innerHTML = this.placeHtml(this.places[i]);
    row.replaceWith(template.content.firstElementChild);
    const map = this.find(`[data-map="${i}"]`);
    if (closeMap && map) {
      map.hidden = true;
      map.innerHTML = '';
    }
  }

  /** Sparar det som har fyllts i och startar resan. */
  async start() {
    const { tree, app } = this;
    const root = this.find('#jroot')?.value || null;
    if (this.canEdit) {
      for (const place of this.places) {
        if (place.chosen) tree.write('meta', placeRecord(place.name, place.chosen).id, placeRecord(place.name, place.chosen));
      }
      for (const input of this.dialogs.element.querySelectorAll('[data-birth]')) {
        const value = input.value.trim(), person = tree.person(input.dataset.birth);
        if (value && person && yearOf(value) !== null) tree.write('persons', person.id, { ...person, birth: value });
      }
      // Personen som grenarna utgår från och de dolda kapitlen sparas, så att resan ser likadan ut nästa gång.
      const hidden = {};
      for (const box of this.dialogs.element.querySelectorAll('[data-chapter]')) hidden[box.dataset.chapter] = !box.checked;
      const before = tree.meta[RESA_ID], next = withSettings(tree, { root, hidden });
      if (JSON.stringify(before || {}) !== JSON.stringify(next) && (before || root !== defaultRoot(tree, app.selected) || Object.values(hidden).some(Boolean))) {
        tree.write('meta', RESA_ID, next);
      }
    }
    this.dialogs.close();
    app.prepare = null;
    app.render();
    const { openJourney } = await import('./JourneyView.js');
    await openJourney(app, { root });
  }
}
