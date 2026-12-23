// Dialogen "Lägg till släkting". Den nya släktingen kopplas till den valda personen,
// antingen direkt (förälder, syskon, partner, barn) eller via någon annan (t.ex. kusin).

import { esc, gen } from './utils.js';
import { years } from './FamilyTree.js';
import { findDuplicate, newDateProblems } from './checks.js';
import { labelFields, personFields, readLabel, readMarried, readPerson } from './forms.js';
import { previewRelations } from './relationPreview.js';
import { toast } from './toast.js';

const TYPES = [
  ['parent', 'Förälder'], ['sibling', 'Syskon'], ['partner', 'Partner'], ['child', 'Barn'],
  ['grand', 'Mor- eller farförälder'], ['aunt', 'Moster, faster, morbror eller farbror'], ['cousin', 'Kusin'], ['grandchild', 'Barnbarn'],
];
/** Genvägar som sätter kön på den nya personen. */
const SEX_BUTTONS = {
  parent: [['f', 'Mor'], ['m', 'Far'], ['', 'Vet inte']],
  child: [['f', 'Dotter'], ['m', 'Son'], ['', 'Vet inte']],
};
const MAX_MATCHES = 60;
const NEW_ID = 'ny';   // står för den nya personen tills den sparas och får ett riktigt id

export class AddDialog {
  /** app ska ha selected (den valda personen) och render(). */
  constructor(tree, kinship, dialogs, app) {
    this.tree = tree;
    this.kinship = kinship;
    this.dialogs = dialogs;
    this.app = app;
    this.picked = null;   // vald person under "Finns redan i trädet"
    dialogs.element.addEventListener('change', e => this.handleChange(e.target));
    dialogs.element.addEventListener('input', e => {
      if (e.target.id === 'fq') this.showMatches(e.target.value);
    });
  }

  find(selector) {
    return this.dialogs.find(selector);
  }

  /**
   * Släktingar som kopplas via någon annan: vilka det kan gå via (ids), hur valet beskrivs (text)
   * och vad som visas om det inte finns någon att gå via (missing). Null för nära släktingar.
   */
  viaFor(type) {
    const { tree, kinship } = this, { selected } = this.app, idsOf = list => list.map(x => x.id);
    switch (type) {
      case 'grand': return {
        ids: idsOf(tree.parents(selected)),
        text: id => `Förälder till ${tree.name(id)} (din ${kinship.parentWord(id)})`,
        missing: 'Lägg först till en förälder – mor- och farföräldrar kopplas via dem.',
      };
      case 'aunt': return {
        ids: idsOf(tree.parents(selected)),
        text: id => `Syskon till ${tree.name(id)} (din ${kinship.parentWord(id)})`,
        missing: 'Lägg först till en förälder – mostrar och farbröder kopplas via dem.',
      };
      case 'cousin': return {
        ids: [...new Set(tree.parents(selected).flatMap(p => idsOf(tree.siblings(p.id))))],
        text: id => `Barn till ${tree.name(id)} (din ${kinship.kinship(selected, id)?.term || 'släkting'})`,
        missing: 'Lägg först till en moster, faster, morbror eller farbror – kusiner är deras barn.',
      };
      case 'grandchild': return {
        ids: idsOf(tree.children(selected)),
        text: id => `Barn till ${tree.name(id)} (din ${kinship.childWord(id)})`,
        missing: 'Lägg först till ett barn – barnbarn kopplas via det.',
      };
      default: return null;
    }
  }

  /* ---------- visa dialogen ---------- */

  open(type) {
    this.picked = null;
    const { tree } = this, { selected } = this.app, via = this.viaFor(type);
    const heading = `<h2>Lägg till släkting</h2><label style="margin-bottom:14px">Relation – ny person är ${esc(gen(tree.name(selected)))}…<select id="ftype">${TYPES.map(([value, text]) => `<option value="${value}"${value === type ? ' selected' : ''}>${text}</option>`).join('')}</select></label>`;
    if (via && !via.ids.length) {
      this.dialogs.open(`${heading}<p>${esc(via.missing)}</p><div class="foot"><button class="btn pri" data-act="close">OK</button></div>`);
      return;
    }

    const sexButtons = SEX_BUTTONS[type]
      ? `<div class="tabs seg" style="margin-bottom:14px">${SEX_BUTTONS[type].map(([sex, text]) => `<button data-sex="${sex}"${sex === '' ? ' class="on"' : ''}>${text}</button>`).join('')}</div>`
      : '';
    // Syskon med gemensamma föräldrar behöver inget namn på kopplingen, den räknas ut.
    const hideLabel = type === 'sibling' && tree.parents(selected).length;
    const labels = `<div class="grid2" style="margin-top:14px"><div class="full" id="labwrap"${hideLabel ? ' hidden' : ''}>${via ? '' : labelFields(type, type === 'partner' ? 'gift' : '')}</div>${this.sharedParentsHtml(type)}<div class="checks full" id="kids"></div></div>`;
    this.dialogs.open(`${heading}
      ${via ? `<div class="grid2" style="margin-bottom:14px">${this.viaHtml(type, via)}</div>` : ''}
      ${sexButtons}
      <div class="tabs"><button class="on" data-tab="new">Ny person</button><button data-tab="old">Finns redan i trädet</button></div>
      <div id="tNew">${personFields({ last: type === 'partner' ? '' : tree.person(selected).last })}</div>
      <div id="tOld" hidden><input id="fq" type="search" placeholder="Sök namn…" autocomplete="off" aria-label="Sök befintlig person"><div class="pick" id="plist"></div></div>
      ${via ? '' : labels}
      <div class="prev" id="prev" aria-live="polite" hidden></div>
      <div class="foot"><button class="btn ghost" data-act="close">Avbryt</button><button class="btn pri" data-act="saveadd" data-type="${type}">Lägg till</button></div>`);
    this.type = type;
    this.showMatches('');
    this.showOtherParents();
    this.showSharedChildren();
    this.showPreview();
  }

  viaHtml(type, via) {
    const choices = via.ids.map((id, i) => `<label><input type="radio" name="via" class="via" value="${esc(id)}"${i ? '' : ' checked'}>${esc(via.text(id))}</label>`).join('');
    const otherParents = '<div class="checks full" id="vp"></div><div class="checks full" id="kids"></div>';
    return `<div class="checks full"><span class="hint">Hur hänger personen ihop med ${esc(this.tree.name(this.app.selected))}?</span>${choices}</div>${otherParents}`;
  }

  /** Kryssrutor för ett barns andra förälder, eller för de föräldrar ett syskon delar. */
  sharedParentsHtml(type) {
    const partners = this.tree.partners(this.app.selected), parents = this.tree.parents(this.app.selected);
    if (type === 'child' && partners.length) return `<div class="checks full">${this.partnerCheckboxes(partners)}</div>`;
    if (type === 'sibling' && parents.length) {
      return `<div class="checks full"><span class="hint">Gemensamma föräldrar (avmarkera en för halvsyskon):</span>${parents.map(x => this.parentCheckbox(x.id, true)).join('')}</div>`;
    }
    return '';
  }
  partnerCheckboxes(partners) {
    return `<span class="hint">Barnet är också barn till:</span>${partners.map((x, i) => this.parentCheckbox(x.id, i === 0 && x.r.label !== 'skild')).join('')}`;
  }
  parentCheckbox(id, checked) {
    return `<label><input type="checkbox" class="cp" value="${esc(id)}"${checked ? ' checked' : ''}>${esc(this.tree.name(id))}</label>`;
  }

  /* ---------- uppdatera dialogen ---------- */

  /** Personen som den nya släktingen kopplas via. */
  get via() {
    return this.find('.via:checked')?.value;
  }
  /** Ikryssade föräldrar. */
  get checkedParents() {
    return [...this.dialogs.element.querySelectorAll('.cp:checked')].map(box => box.value);
  }
  /** Ikryssade barn, som också får den nya personen som förälder. */
  get checkedChildren() {
    return [...this.dialogs.element.querySelectorAll('.ck:checked')].map(box => box.value);
  }

  /** Visar partner till den som en kusin eller ett barnbarn kopplas via. */
  showOtherParents() {
    const box = this.find('#vp');
    if (!box || !['cousin', 'grandchild'].includes(this.type)) return;
    const partners = this.via ? this.tree.partners(this.via) : [];
    box.innerHTML = partners.length ? this.partnerCheckboxes(partners) : '';
  }

  /**
   * Visar andra som kan ha den nya personen som förälder: syskon när man lägger till en förälder,
   * och barnen när man lägger till en partner. De som redan har två föräldrar visas inte.
   */
  showSharedChildren() {
    const box = this.find('#kids'), { tree } = this, { selected } = this.app;
    if (!box) return;
    let candidates = [];
    if (this.type === 'partner') candidates = tree.children(selected).map(x => ({ id: x.id, checked: true }));
    if (this.type === 'parent' || this.type === 'grand') {
      const child = this.type === 'parent' ? selected : this.via;
      candidates = tree.siblings(child).map(x => ({ id: x.id, checked: ['syskon', 'helsyskon'].includes(x.kind) }));
    }
    candidates = candidates.filter(x => tree.parents(x.id).length < 2);
    const boxes = candidates.map(x => `<label><input type="checkbox" class="ck" value="${esc(x.id)}"${x.checked ? ' checked' : ''}>${esc(tree.name(x.id))}</label>`);
    box.innerHTML = boxes.length ? `<span class="hint">Personen är också förälder till:</span>${boxes.join('')}` : '';
  }

  /** Visar vilka andra släktskap personen får, utöver det man har valt. */
  showPreview() {
    const box = this.find('#prev');
    if (!box) return;
    this.dialogs.hideWarning();
    const isNew = !this.find('#tNew').hidden;
    const person = isNew ? { id: NEW_ID, sex: this.find('#f_sex').value } : this.tree.person(this.picked);
    const rows = person ? previewRelations(this.tree, person, this.relationsFor(this.type, person.id), this.app.selected) : [];
    const bold = text => text ? `<b>${esc(text)}</b>` : '';
    box.hidden = !rows.length;
    box.innerHTML = `<span class="hint">Personen blir automatiskt också:</span>${rows.map(({ before, names, after }) =>
      `<div class="pl"><span>✓</span><div>${bold(before)} ${esc(names)} ${bold(after)}</div></div>`).join('')}`;
  }

  /** Listar personer som redan finns i trädet och matchar sökningen. */
  showMatches(query) {
    const list = this.find('#plist'), { tree } = this;
    if (!list) return;
    const ids = Object.keys(tree.persons)
      .filter(id => id !== this.app.selected && tree.searchText(id).includes(query.toLowerCase()))
      .sort((a, b) => tree.name(a).localeCompare(tree.name(b), 'sv'))
      .slice(0, MAX_MATCHES);
    list.innerHTML = ids.map(id => `<button data-pick="${esc(id)}"${id === this.picked ? ' class="on"' : ''}>${esc(tree.name(id))} <small>${esc(years(tree.person(id)))}</small></button>`).join('')
      || '<p class="hint" style="padding:8px 12px">Inga träffar</p>';
  }

  handleChange(input) {
    if (input.id === 'ftype') {
      this.open(input.value);
      return;
    }
    if (input.classList.contains('via')) {
      this.showOtherParents();
      this.showSharedChildren();
    }
    if (input.id === 'f_sex') this.dialogs.markButton('[data-sex]', button => button.dataset.sex === input.value);
    if (input.classList.contains('cp')) {
      // Ett syskon utan gemensamma föräldrar behöver ett namn på kopplingen.
      const labels = this.find('#labwrap');
      if (labels && this.find('[data-type=sibling]')) labels.hidden = this.checkedParents.length > 0;
    }
    this.showPreview();
  }

  /* ---------- klick ---------- */

  setSex(sex) {
    this.dialogs.markButton('[data-sex]', button => button.dataset.sex === sex);
    const select = this.find('#f_sex');
    if (select) select.value = sex;
    this.showPreview();
  }

  /** Byter mellan "Ny person" (new) och "Finns redan i trädet" (old). */
  setTab(tab) {
    this.dialogs.markButton('[data-tab]', button => button.dataset.tab === tab);
    this.find('#tNew').hidden = tab !== 'new';
    this.find('#tOld').hidden = tab !== 'old';
    if (tab === 'old') this.find('#fq').focus();
    this.showPreview();
  }

  pick(id) {
    this.picked = id;
    this.showMatches(this.find('#fq').value);
    this.showPreview();
  }

  /* ---------- spara ---------- */

  /**
   * @param type    sorts släkting
   * @param same    en person som redan finns, när användaren har svarat att det är samma
   * @param checked 'duplicate' när frågan om dubbletter är besvarad, 'all' när man vill spara ändå
   */
  save({ type, same, checked }) {
    const { tree, dialogs } = this, button = `data-act="saveadd" data-type="${esc(type)}"`;
    const fields = this.find('#tNew').hidden ? null : readPerson(dialogs.element);
    if (fields && !fields.first && !fields.last) {
      toast('Skriv minst ett namn');
      return;
    }
    if (!fields && !this.picked) {
      toast('Välj en person i listan');
      return;
    }

    // Kontrollera allt innan något sparas. Vid problem är dialogen kvar, så att man kan ändra.
    if (fields && !same && !checked) {
      const duplicate = findDuplicate(tree, fields, id => id !== this.app.selected && !this.parentProblem(this.relationsFor(type, id)));
      if (duplicate) {
        dialogs.askDuplicate(duplicate, button);
        return;
      }
    }
    const existing = fields ? same : this.picked;
    const relations = this.relationsFor(type, existing || NEW_ID), problem = this.parentProblem(relations);
    if (problem) {
      toast(problem);
      return;
    }
    const person = existing ? tree.filledIn(existing, fields || {}) : { ...fields, id: NEW_ID };
    const dateProblems = checked === 'all' ? [] : newDateProblems(tree, person, relations);
    if (dateProblems.length) {
      dialogs.askDates(dateProblems, button, same);
      return;
    }

    if (same) tree.write('persons', same, person);
    const id = existing || tree.addPerson(fields);
    this.relationsFor(type, id).forEach(relation => tree.addRel(...relation));
    dialogs.close();
    this.app.render();
    toast(tree.name(id) + ' tillagd');
  }

  /** Varför kopplingarna inte går att lägga till, eller null. */
  parentProblem(relations) {
    for (const [type, a, b] of relations) {
      const problem = type === 'parent' && this.tree.parentProblem(a, b);
      if (problem) return problem;
    }
    return null;
  }

  /** Kopplingarna som behövs för att id ska bli rätt sorts släkting: [typ, a, b, namn på kopplingen, vigseldatum]. */
  relationsFor(type, id) {
    const { tree, via, checkedParents } = this, { selected } = this.app, label = readLabel(this.dialogs.element);
    const childOf = (parents, parentLabel) => parents.map(p => ['parent', p, id, parentLabel]);
    const parentOf = (children, parentLabel) => children.filter(c => c !== id).map(c => ['parent', id, c, parentLabel]);
    switch (type) {
      case 'parent': return [['parent', id, selected, label], ...parentOf(this.checkedChildren, label)];
      case 'child': return childOf([selected, ...checkedParents], label);
      case 'partner': return [['partner', selected, id, label, readMarried(this.dialogs.element)], ...parentOf(this.checkedChildren, '')];
      case 'sibling': {
        if (!checkedParents.length) return [['sibling', selected, id, label]];
        // Syskonet får samma slags koppling till föräldrarna som den valda personen har.
        const labelOf = p => tree.parents(selected).find(x => x.id === p)?.r.label || '';
        return checkedParents.map(p => ['parent', p, id, labelOf(p)]);
      }
      case 'grand': return [['parent', id, via, ''], ...parentOf(this.checkedChildren, '')];
      case 'aunt': {
        const grandparents = tree.parents(via).map(p => p.id);
        return grandparents.length ? childOf(grandparents, '') : [['sibling', via, id, '']];
      }
      case 'cousin':
      case 'grandchild': return childOf([via, ...checkedParents], '');
      default: return [];
    }
  }
}
