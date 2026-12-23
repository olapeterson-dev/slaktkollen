// Dialogrutan och de flesta av dess innehåll: person, namn på koppling, släktskap,
// export, import, hjälp och frågor. Dialogen för att lägga till släktingar finns i AddDialog.js.
//
// Knapparna har data-act med namnet på det som ska hända. Klicken tas emot där appen startas.

import { esc, gen } from './utils.js';
import { years } from './FamilyTree.js';
import { toGedcom, fromGedcom, toJSON, fromJSON } from './Gedcom.js';
import { SAVE_HINTS } from './Panel.js';
import { findDuplicate, newDateProblems } from './checks.js';
import { isImpossibleDate } from './checks.js';
import { marriageSuggestions } from './marriages.js';
import { labelFields, personFields, readLabel, readMarried, readPerson, toggleOwnLabel } from './forms.js';
import { createTreeImage } from './TreeImage.js';
import { saveFile } from './saveFile.js';
import { LONG_LINK, createShareLink } from './shareLink.js';
import { toast } from './toast.js';
import { HomesEditor } from './journey/HomesEditor.js';
import { familyChanges } from './journey/homes.js';

const CANCEL = '<button class="btn ghost" data-act="close">Avbryt</button>';
const EXPORT_HINTS = {
  ged: 'GEDCOM är standardformatet för släktforskning. Spara filen och importera den i t.ex. MyHeritage, Geni eller Ancestry.',
  json: 'Spara filen på datorn. Den kan läsas in här igen med alla kopplingar och namn kvar.',
  link: 'Den som öppnar länken ser trädet som det är nu. Ändringar du gör sedan följer inte med, då behöver du skicka en ny länk. Alla som får länken kan se allt i trädet, även födelsedatum och anteckningar.',
  png: 'Hela trädet som en bild. Zooma in i bilden för att läsa namnen i ett stort träd.',
};
const REL_NAMES = { parent: 'förälder', child: 'barn', partner: 'partner', sibling: 'syskon' };

export class Dialogs {
  /**
   * @param app det dialogerna behöver från appen: selected (vald person), render(), select(id),
   *            importItems(poster), backupSaved(), storage, renderer och
   *            treeName (namnet på trädet, tomt om det bara finns ett)
   */
  constructor(tree, kinship, app) {
    this.tree = tree;
    this.kinship = kinship;
    this.app = app;
    this.exportKind = 'ged';   // 'ged', 'json', 'png' eller 'link', det som valdes senast
    this.exportContent = '';   // texten eller bilden som sparas
    this.overlay = document.querySelector('#ov');
    this.element = document.querySelector('#dlg');
    this.element.addEventListener('change', e => {
      if (e.target.id === 'flab') toggleOwnLabel(this.element);
      this.hideWarning();   // uppgifterna har ändrats och kontrolleras på nytt när man sparar
      if (e.target.id === 'ka' || e.target.id === 'kb') this.showKinship();
    });
    this.element.addEventListener('input', e => {
      this.hideWarning();
      if (e.target.id === 'h_place') this.homes?.onInput();
    });
  }

  /* ---------- rutan ---------- */

  get isOpen() {
    return !this.overlay.hidden;
  }
  find(selector) {
    return this.element.querySelector(selector);
  }
  open(html) {
    this.homes = null;   // boendena hör bara till dialogen Redigera person
    this.element.innerHTML = html;
    this.overlay.hidden = false;
    this.find('input:not([type=checkbox]),select,textarea,button')?.focus();
  }
  close() {
    this.overlay.hidden = true;
    this.element.innerHTML = '';
    this.homes = null;
  }

  /** Markerar en av flera knappar som vald, t.ex. [data-tab]. */
  markButton(selector, isActive) {
    this.element.querySelectorAll(selector).forEach(button => button.classList.toggle('on', isActive(button)));
  }

  /** En fråga där action är det som händer om man svarar ja. */
  confirm(title, text, action, id, yes) {
    this.open(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="foot">${CANCEL}<button class="btn pri" data-act="${action}" data-id="${esc(id || '')}">${esc(yes)}</button></div>`);
  }

  /* ---------- varningar innan man sparar ---------- */

  /** Visar en varning ovanför knapparna, utan att det man har skrivit försvinner. */
  showWarning(title, texts, buttons) {
    this.hideWarning();
    this.find('.foot').insertAdjacentHTML('beforebegin', `<div class="warn" id="warn" role="alert"><b>${esc(title)}</b>
      <ul>${texts.map(text => `<li>${esc(text)}</li>`).join('')}</ul><div class="row">${buttons}</div></div>`);
    this.find('#warn').scrollIntoView({ block: 'nearest' });
  }
  hideWarning() {
    this.find('#warn')?.remove();
  }

  /**
   * Frågar om personen redan finns i trädet. button är början på knapparna, t.ex. 'data-act="savep"'.
   * data-same är personen som redan finns, och data-checked vad användaren redan har svarat på.
   */
  askDuplicate(id, button) {
    const { tree } = this, lived = years(tree.person(id));
    this.showWarning('Är det samma person?',
      [`${tree.name(id)}${lived ? ` (${lived})` : ''} finns redan i trädet. Om det är samma person läggs bara de uppgifter till som saknas.`],
      `<button class="btn" ${button} data-same="${esc(id)}">Ja, samma person</button><button class="btn" ${button} data-checked="duplicate">Nej, lägg till ändå</button>`);
  }

  askDates(problems, button, same) {
    this.showWarning('Stämmer det här?', problems,
      `<button class="btn" ${button} data-checked="all"${same ? ` data-same="${esc(same)}"` : ''}>Spara ändå</button>`);
  }

  openHelp() {
    this.open(`<h2>Så funkar det</h2><p>Klicka på ett kort i trädet för att se personen, ändra kopplingar och lägga till förälder, syskon, partner eller barn.</p><p>Klicka på bakgrunden för att stänga panelen igen. Dra i bakgrunden för att flytta runt, och använd − och + för att zooma. <b>Passa in</b> zoomar så att allt får plats.</p><p>Ett stort träd visas en del i taget. Välj <b>Närmaste familjen</b>, <b>Förfäder</b> eller <b>Hela trädet</b> ovanför trädet. Klicka på ▲ på mamma eller pappa för att visa den sidan av släkten, och på ▼ för att visa någons barn. Siffran är hur många som kommer fram. Klicka på <b>Dölj</b> för att gömma dem igen.</p><p>Tips: välj dig själv och klicka på <b>Markera som jag</b>, så visar varje kort hur personen är släkt med dig.</p><p class="hint">${SAVE_HINTS[this.app.storage.mode] || SAVE_HINTS.local}</p><div class="foot"><button class="btn pri" data-act="close">Okej</button></div>`);
  }

  /* ---------- ny person och redigera person ---------- */

  /** Utan id skapas en ny person. */
  openPerson(id) {
    const person = id ? this.tree.person(id) : {};
    const homes = new HomesEditor(this.tree, id, this.element);
    this.open(`<h2>${id ? 'Redigera person' : 'Ny person'}</h2>${personFields(person, { withNotes: true })}<div id="homes">${homes.html()}</div><div class="foot">${CANCEL}<button class="btn pri" data-act="savep" data-id="${esc(id || '')}">Spara</button></div>`);
    this.homes = homes;   // efter open, som glömmer det förra utkastet
  }

  /**
   * @param id      personen som redigeras, tomt för en ny person
   * @param same    en person som redan finns, när användaren har svarat att det är samma
   * @param checked 'duplicate' när frågan om dubbletter är besvarad, 'all' när man vill spara ändå
   */
  savePerson({ id, same, checked }) {
    const { tree } = this;
    const fields = readPerson(this.element);
    if (!fields.first && !fields.last) {
      toast('Skriv minst ett namn');
      return;
    }
    const { homes, places, moved } = this.homes?.result() || {};
    if (homes) fields.homes = homes;
    const button = `data-act="savep" data-id="${esc(id || '')}"`;
    const duplicate = !id && !same && !checked && findDuplicate(tree, fields);
    if (duplicate) {
      this.askDuplicate(duplicate, button);
      return;
    }
    const existing = same || id;
    const person = same ? tree.filledIn(same, fields) : { ...tree.person(id), id: id || 'ny', ...fields };
    const problems = checked === 'all' ? [] : newDateProblems(tree, person);
    if (problems.length) {
      this.askDates(problems, button, same);
      return;
    }

    if (existing) tree.write('persons', existing, person);
    const savedId = existing || tree.addPerson(fields);
    // Platserna som valdes, och samma boende hos dem i familjen som flyttade med.
    for (const place of places || []) tree.write('meta', place.id, place);
    if (homes) {
      for (const [other, list] of familyChanges(tree, savedId, homes, moved)) tree.write('persons', other, { ...tree.person(other), homes: list });
    }
    this.close();
    if (id) this.app.render();
    else this.app.select(savedId);
  }

  /* ---------- namn på en koppling ---------- */

  openLabel(relId) {
    const r = this.tree.rels[relId], { selected } = this.app;
    if (!r) return;
    const type = r.type === 'parent' ? (r.b === selected ? 'parent' : 'child') : r.type;
    const other = r.a === selected ? r.b : r.a;
    const suggestion = type === 'partner' && marriageSuggestions(this.tree).find(x => x.rel.id === relId);
    const hint = suggestion ? `<p class="hint" id="wedhint">I anteckningarna står ${esc(suggestion.date)}. <button class="chip" data-act="usewedding" data-date="${esc(suggestion.date)}">Använd</button></p>` : '';
    this.open(`<h2>${esc(this.tree.name(other))}</h2><p class="hint" style="margin:-6px 0 14px">Vad för slags ${REL_NAMES[type]} är det?</p><div class="grid2">${labelFields(type, r.label, r.married)}</div>${hint}
      <div class="foot">${CANCEL}<button class="btn pri" data-act="savelab" data-id="${esc(relId)}">Spara</button></div>`);
  }

  saveLabel(relId) {
    const r = this.tree.rels[relId];
    const married = readMarried(this.element);
    if (isImpossibleDate(married)) {
      toast(`Datumet ${married} finns inte`);
      return;
    }
    if (r) {
      const rel = { ...r, label: readLabel(this.element), married };
      if (!married) delete rel.married;
      this.tree.write('rels', r.id, rel);
    }
    this.close();
    this.app.render();
  }

  /** Fyller i datumet som föreslås från anteckningarna. */
  useWedding(date) {
    this.find('#f_married').value = date;
    this.find('#wedhint').remove();
  }

  /* ---------- hur är de släkt? ---------- */

  openKinship() {
    const { tree } = this, { selected } = this.app;
    const ids = Object.keys(tree.persons).sort((a, b) => tree.name(a).localeCompare(tree.name(b), 'sv'));
    if (ids.length < 2) {
      toast('Lägg till minst två personer först');
      return;
    }
    const a = tree.home() || selected || ids[0];
    const b = selected && selected !== a ? selected : ids.find(id => id !== a);
    const options = chosen => ids.map(id => {
      const lived = years(tree.person(id));
      return `<option value="${esc(id)}"${id === chosen ? ' selected' : ''}>${esc(tree.name(id))}${lived ? ' (' + esc(lived) + ')' : ''}</option>`;
    }).join('');
    this.open(`<h2>Hur är de släkt?</h2><div class="grid2"><label>Person A<select id="ka">${options(a)}</select></label><label>Person B<select id="kb">${options(b)}</select></label></div>
      <div class="res" id="kres"></div><div class="foot"><button class="btn ghost" data-act="swap">Byt plats</button><button class="btn pri" data-act="close">Klar</button></div>`);
    this.showKinship();
  }

  showKinship() {
    const a = this.find('#ka').value, b = this.find('#kb').value;
    const nameOf = id => esc(this.tree.name(id)), relation = this.kinship.kinship(a, b);
    let html;
    if (relation) {
      const { term, path } = relation;
      const via = path && path.length > 2 ? `<small>Via: ${path.map(nameOf).join(' → ')}</small>` : '';
      html = `<b>${nameOf(b)} är ${esc(gen(this.tree.name(a)))} ${esc(term)}</b>${via}`;
    } else {
      html = `<b>Ingen koppling hittad</b><small>${nameOf(a)} och ${nameOf(b)} hänger inte ihop via föräldrar, barn eller partner i trädet ännu.</small>`;
    }
    this.find('#kres').innerHTML = html;
  }

  swapKinship() {
    const a = this.find('#ka'), b = this.find('#kb');
    [a.value, b.value] = [b.value, a.value];
    this.showKinship();
  }

  /* ---------- export ---------- */

  openExport() {
    if (!Object.keys(this.tree.persons).length) {
      toast('Trädet är tomt');
      return;
    }
    const tab = (kind, text) => `<button data-ek="${kind}"${this.exportKind === kind ? ' class="on"' : ''}>${text}</button>`;
    this.open(`<h2>Exportera trädet</h2><div class="tabs">${tab('ged', 'GEDCOM')}${tab('json', 'Säkerhetskopia (JSON)')}${tab('png', 'Bild')}${this.app.storage.mode === 'db' ? '' : tab('link', 'Dela länk')}</div>
      <p class="hint" id="ehint"></p><textarea id="etxt" readonly></textarea><img id="eimg" alt="Förhandsvisning av hela trädet" hidden>
      <div class="foot"><button class="btn ghost" data-act="close">Stäng</button><button class="btn" id="ecopy" data-act="copy">Kopiera text</button><button class="btn pri" id="esave" data-act="saveexp">Spara som fil</button></div>`);
    this.showExport();
  }

  setExportKind(kind) {
    this.exportKind = kind;
    this.markButton('[data-ek]', button => button.dataset.ek === kind);
    this.showExport();
  }

  /** Visar det som ska sparas: text, eller en förhandsvisning av bilden. */
  showExport() {
    const isImage = this.exportKind === 'png', isLink = this.exportKind === 'link';
    this.find('#ehint').textContent = EXPORT_HINTS[this.exportKind];
    this.find('#etxt').hidden = isImage;
    this.find('#ecopy').hidden = isImage;
    this.find('#eimg').hidden = true;
    this.find('#esave').disabled = isImage;   // tills bilden är klar
    this.find('#esave').hidden = isLink;
    this.find('#ecopy').textContent = isLink ? 'Kopiera länk' : 'Kopiera text';
    this.find('#ecopy').classList.toggle('pri', isLink);
    if (isLink) {
      this.showLink();
      return;
    }
    if (isImage) {
      this.showImage();
      return;
    }
    this.exportContent = this.exportKind === 'ged' ? toGedcom(this.tree) : toJSON(this.tree);
    this.find('#etxt').value = this.exportContent;
  }

  async showLink() {
    const textarea = this.find('#etxt');
    textarea.value = '';
    let link;
    try {
      link = await createShareLink(this.tree, this.app.treeName, location.href);
    } catch {
      toast('Webbläsaren är för gammal för att skapa en länk');
      return;
    }
    if (!textarea.isConnected || this.exportKind !== 'link') return;   // man har hunnit byta flik
    textarea.value = link;
    if (link.length > LONG_LINK) {
      this.find('#ehint').textContent += ' Trädet är stort, så länken är lång och kan klippas av i vissa program. Prova den själv först, eller skicka en säkerhetskopia som fil.';
    }
  }

  async showImage() {
    const preview = this.find('#eimg');
    let image;
    try {
      image = await createTreeImage(this.app.renderer);
    } catch {
      if (preview.isConnected) toast('Kunde inte skapa bilden');
      return;
    }
    // Dialogen kan ha stängts eller bytt flik medan bilden skapades.
    if (!preview.isConnected || this.exportKind !== 'png') return;
    this.exportContent = image;
    const url = URL.createObjectURL(image);
    preview.onload = preview.onerror = () => URL.revokeObjectURL(url);
    preview.src = url;
    preview.hidden = false;
    this.find('#esave').disabled = false;
  }

  async saveExport() {
    const result = await saveFile(this.exportContent, this.exportKind, this.app.treeName);
    if (result === 'cancelled') return;
    if (this.exportKind !== 'png') this.app.backupSaved();
    if (result === 'saved') toast('Filen är sparad');
    if (result === 'downloaded') toast('Filen hamnar bland dina hämtade filer');
  }

  copyExport() {
    const textarea = this.find('#etxt');
    if (!textarea.value) return;
    this.copy(textarea.value).then(() => toast('Kopierat'), () => {
      textarea.select();
      toast('Markerat – tryck Ctrl/Cmd+C');
    });
  }

  /**
   * Kopierar text. En länk kopieras också som en klickbar rubrik, så att den blir kort och snygg i ett mejl.
   * Program som bara tar emot vanlig text får hela adressen.
   */
  async copy(text) {
    if (this.exportKind !== 'link' || !window.ClipboardItem) return navigator.clipboard.writeText(text);
    const title = this.app.treeName ? 'Släktträd: ' + this.app.treeName : 'Släktträd i Släktkollen';
    const html = `<a href="${esc(text)}">${esc(title)}</a>`;
    const blob = (content, type) => new Blob([content], { type });
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': blob(html, 'text/html'), 'text/plain': blob(text, 'text/plain') })]);
    } catch {
      await navigator.clipboard.writeText(text);
    }
  }

  /* ---------- import ---------- */

  openImport() {
    this.open(`<h2>Importera</h2><p class="hint" style="margin-top:0">Välj en GEDCOM-fil (.ged) från en annan tjänst eller en säkerhetskopia (.json). Personerna läggs till i trädet som är öppet. Skapa först ett nytt under Mina träd om du vill ha dem för sig.</p>
      <label style="margin-top:12px">Fil<input type="file" id="ifile" accept=".ged,.json,.txt"></label>
      <label style="margin-top:12px">…eller klistra in texten<textarea id="itxt" placeholder="0 HEAD …"></textarea></label>
      <div class="foot"><button class="btn ghost" data-act="wipe" style="margin-right:auto;color:var(--acc)">Rensa hela trädet</button>${CANCEL}<button class="btn pri" data-act="doimp">Importera</button></div>`);
  }

  async runImport() {
    const file = this.find('#ifile').files[0];
    let text = this.find('#itxt').value.trim();
    if (file) text = await file.text();
    if (!text) {
      toast('Välj en fil eller klistra in text');
      return;
    }
    await this.importText(text);
  }

  /** Lägger till personerna i en GEDCOM-fil eller säkerhetskopia i trädet. */
  async importText(text) {
    let items;
    try {
      const isJSON = /^\s*[{[]/.test(text);
      items = isJSON ? fromJSON(text) : fromGedcom(text);
    } catch {
      toast('Kunde inte läsa filen');
      return;
    }
    const count = items.filter(([collection]) => collection === 'persons').length;
    if (!count) {
      toast('Hittade inga personer i filen');
      return;
    }
    this.close();
    await this.app.importItems(items);
    toast(count + ' personer importerade');
  }
}
