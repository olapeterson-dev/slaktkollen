// Dialogen som föreslår vigseldatum från anteckningarna. Inget sparas förrän man har godkänt det.

import { esc, gen } from './utils.js';
import { marriageSuggestions } from './marriages.js';

export class MarriagesDialog {
  constructor(tree, dialogs) {
    this.tree = tree;
    this.dialogs = dialogs;
    this.suggestions = [];
  }

  open() {
    const { tree } = this;
    this.suggestions = marriageSuggestions(tree);
    const rows = this.suggestions.map(({ rel, date, unsure, sources }, i) => {
      const from = sources.map(({ id, quote }) => `${esc(gen(tree.name(id)))} anteckningar: ”${esc(quote)}”`).join('<br>');
      return `<label><input type="checkbox" class="wed" value="${i}"${unsure ? '' : ' checked'}><span>${esc(tree.name(rel.a))} och ${esc(tree.name(rel.b))}, <b>${esc(date)}</b>
        <small>${unsure ? 'Uppgifterna säger emot varandra. ' : ''}${from}</small></span></label>`;
    }).join('');
    this.dialogs.open(`<h2>Vigseldatum</h2><p class="hint" style="margin-top:0">De här datumen står i anteckningarna. Bocka av dem som inte stämmer. Anteckningarna ändras inte.</p>
      <div class="checks weds">${rows || '<p>Det finns inga fler vigseldatum i anteckningarna.</p>'}</div>
      <div class="foot"><button class="btn ghost" data-act="close">Avbryt</button>${rows ? '<button class="btn pri" data-act="saveweddings">Spara valda</button>' : ''}</div>`);
  }

  /** Kopplingarna som är valda, med sina nya datum. */
  get chosen() {
    return [...this.dialogs.element.querySelectorAll('.wed:checked')].map(box => {
      const { rel, date } = this.suggestions[box.value];
      return { ...rel, married: date };
    });
  }
}
