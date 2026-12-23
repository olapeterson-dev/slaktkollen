// Formulärfält som används i flera dialoger: uppgifter om en person, och namn på en koppling.

import { esc } from './utils.js';
import { canMarry } from './marriages.js';

/* ---------- person ---------- */

const PERSON_FIELDS = ['first', 'call', 'last', 'birthName', 'sex', 'birth', 'birthPlace', 'death', 'deathPlace', 'occupation', 'notes'];
const SEXES = [['', 'Okänt'], ['f', 'Kvinna'], ['m', 'Man'], ['x', 'Annat']];

/** Fält för en person, ifyllda med uppgifterna i p. */
export function personFields(p, { withNotes = false } = {}) {
  const options = SEXES.map(([value, text]) => `<option value="${value}"${(p.sex || '') === value ? ' selected' : ''}>${text}</option>`).join('');
  const notes = `<label class="full">Anteckningar<textarea id="f_notes" class="prose">${esc(p.notes)}</textarea></label>`;
  return `<div class="grid2">
    <label>Förnamn (alla)<input id="f_first" value="${esc(p.first)}" autocomplete="off" placeholder="Karl Johan Albin"></label>
    <label>Tilltalsnamn<input id="f_call" value="${esc(p.call)}" autocomplete="off" placeholder="Om annat än första, t.ex. Albin"></label>
    <label>Efternamn<input id="f_last" value="${esc(p.last)}" autocomplete="off"></label>
    <label>Efternamn vid födseln<input id="f_birthName" value="${esc(p.birthName)}" autocomplete="off" placeholder="Om det har ändrats"></label>
    <label>Kön<select id="f_sex">${options}</select></label>
    <label>Yrke<input id="f_occupation" value="${esc(p.occupation)}" autocomplete="off" placeholder="T.ex. snickare"></label>
    <label>Född (datum eller år)<input id="f_birth" value="${esc(p.birth)}" placeholder="1952-04-18"></label>
    <label>Födelseort<input id="f_birthPlace" value="${esc(p.birthPlace)}"></label>
    <label>Död<input id="f_death" value="${esc(p.death)}" placeholder="Lämna tomt om levande"></label>
    <label>Dödsort<input id="f_deathPlace" value="${esc(p.deathPlace)}"></label>
    ${withNotes ? notes : ''}</div>`;
}

/** Läser av personfälten som finns i dialogen. */
export function readPerson(dialog) {
  const person = {};
  for (const field of PERSON_FIELDS) {
    const input = dialog.querySelector('#f_' + field);
    if (input) person[field] = input.value.trim();
  }
  return person;
}

/* ---------- namn på en koppling ---------- */

// För varje typ: rubriken, och valen som [det som sparas, texten som visas].
const LABELS = {
  parent: {
    title: 'Typ av förälder',
    options: [['', 'Vanlig förälder'], ['adoptiv', 'Adoptivförälder'], ['styv', 'Styvförälder'], ['foster', 'Fosterförälder']],
  },
  child: {
    title: 'Typ av barn',
    options: [['', 'Vanligt barn'], ['adoptiv', 'Adoptivbarn'], ['styv', 'Styvbarn'], ['foster', 'Fosterbarn']],
  },
  partner: {
    title: 'Typ av relation',
    options: [['gift', 'Gift'], ['sambo', 'Sambo'], ['särbo', 'Särbo'], ['förlovad', 'Förlovad'], ['skild', 'Skild'], ['partner', 'Partner']],
  },
  sibling: {
    title: 'Typ av syskon',
    options: [['', 'Vanligt syskon'], ['halvsyskon', 'Halvsyskon'], ['styvsyskon', 'Styvsyskon'], ['fostersyskon', 'Fostersyskon']],
  },
};
const OWN = '__own';   // valet "Eget namn…"

/** Fält för att välja namn på en koppling, eller skriva ett eget. Gifta har också ett vigseldatum. */
export function labelFields(type, label = '', married = '') {
  const { title, options } = LABELS[type];
  const current = ['biologisk', 'syskon', 'helsyskon'].includes(label) ? '' : label;
  const isOwn = current && !options.some(([value]) => value === current);
  const choices = options.map(([value, text]) => `<option value="${value}"${value === current ? ' selected' : ''}>${text}</option>`).join('');
  return `<label class="full">${title}<select id="flab">${choices}<option value="${OWN}"${isOwn ? ' selected' : ''}>Eget namn…</option></select></label>
    <input class="full" id="fown" placeholder="T.ex. gudförälder, bonusbarn" value="${isOwn ? esc(current) : ''}"${isOwn ? '' : ' hidden'} aria-label="Eget namn på kopplingen">`
    + (type === 'partner' ? `<label class="full" id="fwed"${canMarry(current) ? '' : ' hidden'}>Vigseldatum (datum eller år)<input id="f_married" value="${esc(married)}" autocomplete="off" placeholder="1961-06-24"></label>` : '');
}

/** Läser av namnet på kopplingen. */
export function readLabel(dialog) {
  const value = dialog.querySelector('#flab')?.value;
  return value === OWN ? (dialog.querySelector('#fown').value.trim() || 'annan') : value;
}

/** Vigseldatumet i dialogen. Tomt om paret inte är gifta. */
export function readMarried(dialog) {
  return canMarry(readLabel(dialog)) ? dialog.querySelector('#f_married')?.value.trim() || '' : '';
}

/** Visar fältet för eget namn när det är valt, och vigseldatumet för gifta. */
export function toggleOwnLabel(dialog) {
  const own = dialog.querySelector('#fown');
  own.hidden = dialog.querySelector('#flab').value !== OWN;
  if (!own.hidden) own.focus();
  const wedding = dialog.querySelector('#fwed');
  if (wedding) wedding.hidden = !canMarry(dialog.querySelector('#flab').value);
}
