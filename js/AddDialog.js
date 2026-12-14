// Dialogen "Lägg till släkting". Den nya släktingen kopplas till den valda personen,
// antingen direkt (förälder, syskon, partner, barn) eller via någon annan (t.ex. kusin).

import { esc, gen } from './utils.js';
import { years } from './FamilyTree.js';
import { labelFields, personFields, readLabel, readPerson } from './forms.js';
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
    const labels = `<div class="grid2" style="margin-top:14px"><div class="full" id="labwrap"${hideLabel ? ' hidden' : ''}>${via ? '' : labelFields(type, type === 'partner' ? 'gift' : '')}</div>${this.sharedParentsHtml(type)}</div>`;
    const showsPreview = ['child', 'cousin', 'grandchild'].includes(type);

    this.dialogs.open(`${heading}
      ${via ? `<div class="grid2" style="margin-bottom:14px">${this.viaHtml(type, via)}</div>` : ''}
      ${sexButtons}
      <div class="tabs"><button class="on" data-tab="new">Ny person</button><button data-tab="old">Finns redan i trädet</button></div>
      <div id="tNew">${personFields({ last: type === 'partner' ? '' : tree.person(selected).last })}</div>
      <div id="tOld" hidden><input id="fq" type="search" placeholder="Sök namn…" autocomplete="off" aria-label="Sök befintlig person"><div class="pick" id="plist"></div></div>
      ${via ? '' : labels}
      ${showsPreview ? '<div class="prev" id="prev"></div>' : ''}
      <div class="foot"><button class="btn ghost" data-act="close">Avbryt</button><button class="btn pri" data-act="saveadd" data-type="${type}">Lägg till</button></div>`);
    this.showMatches('');
    this.showOtherParents();
    this.showPreview();
  }

  viaHtml(type, via) {
    const choices = via.ids.map((id, i) => `<label><input type="radio" name="via" class="via" value="${esc(id)}"${i ? '' : ' checked'}>${esc(via.text(id))}</label>`).join('');
    const otherParents = type === 'cousin' || type === 'grandchild' ? '<div class="checks full" id="vp"></div>' : '';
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

  /** Visar partner till den som en kusin eller ett barnbarn kopplas via. */
  showOtherParents() {
    const box = this.find('#vp');
    if (!box) return;
    const partners = this.via ? this.tree.partners(this.via) : [];
    box.innerHTML = partners.length ? this.partnerCheckboxes(partners) : '';
    this.showPreview();
  }

  /** Visar vilka andra släktskap ett nytt barn får automatiskt. */
  showPreview() {
    const box = this.find('#prev'), { tree } = this;
    if (!box) return;
    const parents = [this.via || this.app.selected, ...this.checkedParents];
    const collect = (ids, relatives) => [...new Set(ids.flatMap(id => relatives(id).map(x => x.id)))].filter(id => tree.person(id));
    const siblings = collect(parents, id => tree.children(id));
    const grandparents = collect(parents, id => tree.parents(id));
    const aunts = collect(parents, id => tree.siblings(id)).filter(id => !parents.includes(id));
    const cousins = collect(aunts, id => tree.children(id)).filter(id => !siblings.includes(id));
    const rows = [['Syskon till', siblings], ['Barnbarn till', grandparents], ['Syskonbarn till', aunts], ['Kusin till', cousins]]
      .filter(([, ids]) => ids.length)
      .map(([text, ids]) => `<div class="pl"><span>✓</span><div><b>${text}</b> ${esc(ids.map(id => tree.name(id)).join(', '))}</div></div>`);
    box.innerHTML = rows.length ? `<span class="hint">Barnet blir automatiskt också:</span>${rows.join('')}` : '';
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
    if (input.classList.contains('via')) this.showOtherParents();
    else if (input.id === 'ftype') this.open(input.value);
    else if (input.id === 'f_sex') this.dialogs.markButton('[data-sex]', button => button.dataset.sex === input.value);
    else if (input.classList.contains('cp')) {
      this.showPreview();
      // Ett syskon utan gemensamma föräldrar behöver ett namn på kopplingen.
      const labels = this.find('#labwrap');
      if (labels && this.find('[data-type=sibling]')) labels.hidden = this.checkedParents.length > 0;
    }
  }

  /* ---------- klick ---------- */

  setSex(sex) {
    this.dialogs.markButton('[data-sex]', button => button.dataset.sex === sex);
    const select = this.find('#f_sex');
    if (select) select.value = sex;
  }

  /** Byter mellan "Ny person" (new) och "Finns redan i trädet" (old). */
  setTab(tab) {
    this.dialogs.markButton('[data-tab]', button => button.dataset.tab === tab);
    this.find('#tNew').hidden = tab !== 'new';
    this.find('#tOld').hidden = tab !== 'old';
    if (tab === 'old') this.find('#fq').focus();
  }

  pick(id) {
    this.picked = id;
    this.showMatches(this.find('#fq').value);
  }

  /* ---------- spara ---------- */

  save(type) {
    const { tree } = this;
    let id;
    if (!this.find('#tNew').hidden) {
      const fields = readPerson(this.dialogs.element);
      if (!fields.first && !fields.last) {
        toast('Skriv minst ett namn');
        return;
      }
      id = tree.addPerson(fields);
    } else {
      if (!this.picked) {
        toast('Välj en person i listan');
        return;
      }
      id = this.picked;
    }

    const relations = this.relationsFor(type, id);
    // Kontrollera allt innan något sparas. Vid problem är dialogen kvar, så att man kan välja om.
    for (const [relType, a, b] of relations) {
      const problem = relType === 'parent' && tree.parentProblem(a, b);
      if (problem) {
        toast(problem);
        return;
      }
    }
    relations.forEach(relation => tree.addRel(...relation));
    this.dialogs.close();
    this.app.render();
    toast(tree.name(id) + ' tillagd');
  }

  /** Kopplingarna som behövs för att id ska bli rätt sorts släkting: [typ, a, b, namn på kopplingen]. */
  relationsFor(type, id) {
    const { tree, via, checkedParents } = this, { selected } = this.app, label = readLabel(this.dialogs.element);
    const childOf = (parents, parentLabel) => parents.map(p => ['parent', p, id, parentLabel]);
    switch (type) {
      case 'parent': return [['parent', id, selected, label]];
      case 'child': return childOf([selected, ...checkedParents], label);
      case 'partner': return [['partner', selected, id, label]];
      case 'sibling': {
        if (!checkedParents.length) return [['sibling', selected, id, label]];
        // Syskonet får samma slags koppling till föräldrarna som den valda personen har.
        const labelOf = p => tree.parents(selected).find(x => x.id === p)?.r.label || '';
        return checkedParents.map(p => ['parent', p, id, labelOf(p)]);
      }
      case 'grand': return [['parent', id, via, '']];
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
