// Sidopanelen som visar den valda personen och dess släktingar.

import { esc } from './utils.js';
import { born, years } from './FamilyTree.js';
import { prefixOf } from './Kinship.js';
import { dateProblems } from './checks.js';
import { splitNotes } from './notes.js';
import { sortHomes, yearText } from './journey/homes.js';

/** Hur trädet sparas, för varje läge i Storage. */
export const SAVE_HINTS = {
  db: 'Trädet sparas automatiskt och finns kvar på alla dina enheter.',
  shared: 'Det här trädet kommer från en länk. Ändringar sparas inte förrän du sparar det bland dina träd.',
  local: 'Trädet sparas i den här webbläsaren. Exportera då och då för att ha en kopia.',
};

/** Vanliga namn på kopplingar. De syns redan i släktskapsordet och behöver inte skrivas ut igen. */
const STANDARD_LABELS = [
  '', 'biologisk', 'adoptiv', 'styv', 'foster', 'halvsyskon', 'styvsyskon', 'fostersyskon', 'syskon', 'helsyskon',
  'gift', 'sambo', 'särbo', 'förlovad', 'skild', 'partner',
];
const MAX_OTHER_RELATIVES = 40;
const MIN_HIDDEN = 60;   // en anteckning kortas bara av om minst så många pixlar göms, annars är det ingen vinst
const SWIPE = 40;   // så många pixlar måste fingret dras för att panelen ska öppnas mer eller stängas

export class Panel {
  /** onClose anropas när man drar ner panelen på mobilen för att stänga den. */
  constructor(tree, kinship, onClose = () => {}) {
    this.tree = tree;
    this.kinship = kinship;
    this.onClose = onClose;
    this.element = document.querySelector('#panel');
    this.main = document.querySelector('main');
    this.shown = null;   // id för personen som visas
    this.tall = false;   // sant när panelen täcker hela skärmen på mobilen
    this.allNotes = false; // sant när hela den långa anteckningen visas
    this.swiped = false; // sant precis efter ett drag, så att det inte också räknas som ett klick
    this.listenForSwipe();
  }

  /** selected är id för den valda personen, eller null. mode är läget i Storage.
   *  canFocus är sant när trädet kan visa släkten kring personen i stället för den som visas nu. */
  render(selected, mode, canFocus = false) {
    this.main.classList.toggle('nosel', !selected);   // döljer panelen när ingen är vald
    if (!selected) this.setTall(false);
    if (selected !== this.shown) this.allNotes = false;
    const hint = `<p class="mode">${SAVE_HINTS[mode] || ''}</p>`;
    if (selected) this.element.innerHTML = this.handleHtml() + this.personHtml(selected, canFocus) + hint;
    else this.element.innerHTML = this.introHtml() + hint;
    if (selected !== this.shown) this.element.scrollTop = 0;   // en ny person börjar överst
    this.shown = selected;
    this.shortenNotes();
  }

  /* ---------- anteckningar ---------- */

  /** Anteckningarna, och källorna på en egen liten rad under. */
  notesHtml(notes) {
    const { text, sources } = splitNotes(notes);
    const source = sources.length ? `<p class="source">${sources.length > 1 ? 'Källor' : 'Källa'}: ${esc(sources.join('; '))}</p>` : '';
    if (!text) return source;
    return `<div class="sec"><h3>Anteckningar</h3><div class="notes"><div class="notetext" id="notetext">${esc(text)}</div><button class="morenotes" data-act="morenotes" aria-controls="notetext" hidden></button></div>${source}</div>`;
  }

  /** Kortar av en lång anteckning och visar knappen "Visa mer". Hur lång den är beror på panelens bredd, så den mäts. */
  shortenNotes() {
    const text = this.element.querySelector('.notetext');
    if (!text) return;
    const button = this.element.querySelector('.morenotes');
    text.classList.add('short');
    const long = text.scrollHeight - text.clientHeight >= MIN_HIDDEN;
    text.classList.toggle('short', long && !this.allNotes);
    button.hidden = !long;
    button.textContent = this.allNotes ? 'Visa mindre' : 'Visa mer';
    button.setAttribute('aria-expanded', this.allNotes);
  }

  toggleNotes() {
    this.allNotes = !this.allNotes;
    this.shortenNotes();
    if (!this.allNotes) this.element.querySelector('.notes').scrollIntoView({ block: 'nearest' });
  }

  /* ---------- på mobilen, där panelen kommer upp nerifrån ---------- */

  /** Handtaget och krysset överst i panelen. Syns bara på små skärmar, se css/style.css. */
  handleHtml() {
    return `<div class="sheet"><button class="grip" data-act="sheet" aria-expanded="${this.tall}" aria-label="Visa mer av personen"></button><button class="x" data-act="closepanel" aria-label="Stäng">×</button></div>`;
  }

  /** Visar panelen på hela skärmen, eller bara på den nedre delen. */
  setTall(tall) {
    this.tall = tall;
    this.main.classList.toggle('tall', tall);
    this.element.querySelector('.grip')?.setAttribute('aria-expanded', tall);
  }

  toggleTall() {
    if (!this.swiped) this.setTall(!this.tall);
  }

  /** Dra handtaget uppåt för att se mer, och neråt för att se mindre eller stänga. */
  listenForSwipe() {
    let startY = null;
    this.element.addEventListener('pointerdown', e => {
      startY = e.target.closest('.sheet') ? e.clientY : null;
      this.swiped = false;
    });
    window.addEventListener('pointerup', e => {
      if (startY == null) return;
      const distance = e.clientY - startY;
      startY = null;
      if (Math.abs(distance) < SWIPE) return;
      this.swiped = true;
      setTimeout(() => this.swiped = false, 0);   // efter webbläsarens klick
      if (distance < 0) this.setTall(true);
      else if (this.tall) this.setTall(false);
      else this.onClose();
    });
    window.addEventListener('pointercancel', () => startY = null);
  }

  introHtml() {
    if (Object.keys(this.tree.persons).length) {
      return `<h2>Välj en person</h2><p class="meta">Klicka på ett kort i trädet för att se detaljer, namnge kopplingar och lägga till föräldrar, syskon, partner eller barn.</p><p class="meta">Dra i bakgrunden för att flytta runt i trädet. Tips: markera dig själv som <b>Jag</b> så visar varje kort hur personen är släkt med dig.</p>`;
    }
    return `<h2>Så funkar det</h2><p class="meta">1. Lägg till en första person.<br>2. Välj personen och klicka på + Förälder, + Syskon, + Partner eller + Barn.<br>3. Ge kopplingarna namn, till exempel gift, sambo, adoptiv eller styv.<br>4. Använd Släktskap för att se hur två personer är släkt.</p>`;
  }

  /** Var personen har bott, äldst först. Visas bara om det finns boenden. */
  homesHtml(p) {
    if (!p.homes?.length) return '';
    const rows = sortHomes(p.homes).map(home => {
      const period = [yearText(home.from) || '?', yearText(home.to) || '?'].join('–');
      return `<li><span>${esc(period)}</span><div>${esc(home.place)}${home.occupation ? `, <i>${esc(home.occupation)}</i>` : ''}</div></li>`;
    }).join('');
    return `<div class="sec"><h3>Boenden</h3><ul class="homelist">${rows}</ul></div>`;
  }

  personHtml(id, canFocus) {
    const { tree } = this, p = tree.person(id), home = tree.home(), siblings = tree.siblings(id);
    const relation = home && home !== id ? this.kinship.kinship(home, id) : null;
    const dateAndPlace = (date, place) => [date, place].filter(Boolean).join(', ');
    const info = [];
    if (p.birth || p.birthPlace) info.push('Född ' + dateAndPlace(p.birth, p.birthPlace));
    if (p.death || p.deathPlace) info.push('Död ' + dateAndPlace(p.death, p.deathPlace));

    if (p.occupation) info.push('Yrke: ' + p.occupation);
    const problems = dateProblems(tree, id);

    let relationText = '';
    if (home === id) relationText = '<span class="kin">Det här är du</span>';
    else if (relation) relationText = `<span class="kin">Din ${esc(relation.term)}</span>`;

    const moveButtons = `<div class="row" style="margin-top:8px"><button class="btn ghost" data-act="mvl" style="flex:1" aria-label="Flytta åt vänster bland syskonen" title="Flytta åt vänster bland syskonen">◀ Flytta</button><button class="btn ghost" data-act="mvr" style="flex:1" aria-label="Flytta åt höger bland syskonen" title="Flytta åt höger bland syskonen">Flytta ▶</button></div>`;

    // "Markera som jag" behövs direkt i ett nytt träd. När det är gjort räcker det att den finns längst ner.
    const meButton = '<button class="btn ghost" data-act="me">Markera som jag</button>';
    const aroundButton = canFocus ? `<button class="btn ghost" data-around="${esc(id)}">Visa släkten härifrån</button>` : '';

    return `<h2>${this.fullNameHtml(id)}</h2>${born(p) ? `<p class="meta" style="margin-top:4px">född ${esc(born(p))}</p>` : ''}
      ${info.length ? `<p class="meta">${info.map(esc).join('<br>')}</p>` : ''}
      ${relationText}
      ${problems.length ? `<div class="warn"><b>Stämmer det här?</b><ul>${problems.map(text => `<li>${esc(text)}</li>`).join('')}</ul></div>` : ''}
      <div class="row"><button class="btn pri" data-add="parent">+ Lägg till släkting</button><button class="btn" data-act="edit">Redigera</button>${home ? '' : meButton}${aroundButton}</div>
      ${this.sectionHtml('Föräldrar', tree.parents(id), 'parent')}
      ${this.sectionHtml('Partner', tree.partners(id), 'partner')}
      ${this.sectionHtml('Barn', tree.children(id), 'child')}
      ${this.sectionHtml('Syskon', siblings, 'sibling')}${siblings.length ? moveButtons : ''}
      ${this.homesHtml(p)}
      ${this.notesHtml(p.notes)}
      ${this.otherRelativesHtml(id)}
      <div class="row last">${home && home !== id ? meButton : ''}<button class="danger" data-act="del">Ta bort ${esc(tree.name(id))}</button></div>
      `;
  }

  /** Hela namnet med tilltalsnamnet understruket, t.ex. "Karl <u>Johan</u> Holm". */
  fullNameHtml(id) {
    const p = this.tree.person(id), call = (p.call || '').trim().toLowerCase();
    let found = false;
    const first = (p.first || '').split(/\s+/).filter(Boolean).map(word => {
      if (!call || found || word.toLowerCase() !== call) return esc(word);
      found = true;
      return `<u title="Tilltalsnamn">${esc(word)}</u>`;
    }).join(' ');
    const nickname = call && !found ? ` "${esc(p.call)}"` : '';   // tilltalsnamnet är inget av förnamnen
    return (first + nickname + ' ' + esc(p.last || '')).trim() || 'Namnlös';
  }

  sectionHtml(title, relatives, type) {
    const rows = relatives.map(x => this.relativeHtml(x, type)).join('') || '<div class="none">Ingen tillagd</div>';
    return `<div class="sec"><h3>${title}<button data-add="${type}">+ Lägg till</button></h3>${rows}</div>`;
  }

  /** En rad för en nära släkting. Kopplingen går att ändra och ta bort om den finns i trädet (r). */
  relativeHtml({ id, r, kind }, type) {
    const word = esc(this.relativeWord(type, { id, r, kind }));
    const link = r
      ? `<button class="chip" data-lab="${esc(r.id)}" title="Ändra typ av koppling">${word}</button><button class="x" data-un="${esc(r.id)}" aria-label="Ta bort koppling">×</button>`
      : `<span class="chip" title="Räknas ut automatiskt från föräldrar och syskon">${word}</span><span style="width:36px"></span>`;
    return `<div class="rel">${this.goButtonHtml(id, r?.married ? 'gifta ' + r.married : '')}
      ${link}</div>`;
  }

  goButtonHtml(id, more = '') {
    const details = [years(this.tree.person(id)), more].filter(Boolean).join(' · ');
    return `<button class="go" data-go="${esc(id)}">${esc(this.tree.name(id))}<small>${esc(details)}</small></button>`;
  }

  /** Vad släktingen är, t.ex. "adoptivfar" eller "mor · gudförälder" om kopplingen har ett eget namn. */
  relativeWord(type, { id, r, kind }) {
    const { kinship } = this, label = r?.label || '';
    let word;
    if (type === 'parent') word = prefixOf(label) + kinship.parentWord(id);
    else if (type === 'child') word = prefixOf(label) + kinship.childWord(id);
    else if (type === 'partner') word = kinship.partnerWord(r, id);
    else word = prefixOf(kind) + kinship.siblingWord(id);
    return STANDARD_LABELS.includes(label.toLowerCase()) ? word : word + ' · ' + label;
  }

  /** Släktingar som inte redan står i någon av listorna, de närmaste först. */
  otherRelativesHtml(id) {
    const { tree } = this;
    const close = [...tree.parents(id), ...tree.children(id), ...tree.partners(id), ...tree.siblings(id)];
    const listed = new Set([id, ...close.map(x => x.id)]);
    const distance = relation => relation.path?.length || 0;
    const others = Object.keys(tree.persons)
      .filter(other => !listed.has(other))
      .map(other => ({ id: other, relation: this.kinship.kinship(id, other) }))
      .filter(x => x.relation)
      .sort((a, b) => distance(a.relation) - distance(b.relation) || tree.name(a.id).localeCompare(tree.name(b.id), 'sv'))
      .slice(0, MAX_OTHER_RELATIVES);
    const rows = others.map(x => `<div class="rel">${this.goButtonHtml(x.id)}<span class="chip">${esc(x.relation.term)}</span><span style="width:36px"></span></div>`).join('');
    return `<div class="sec"><h3>Övrig släkt</h3>${rows || '<div class="none">Mor- och farföräldrar, kusiner, mostrar och andra släktingar visas här automatiskt.</div>'}
      </div>`;
  }
}
