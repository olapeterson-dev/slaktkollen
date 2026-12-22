// Dialogen "Mina träd", där man byter mellan sina träd, skapar nya, byter namn och tar bort.

import { esc } from './utils.js';
import { MAX_NAME_LENGTH } from './TreeArchive.js';

export class TreesDialog {
  /** app ska ha tree (det öppna trädet), storage, createTree(namn) och render(). */
  constructor(archive, dialogs, app) {
    this.archive = archive;
    this.dialogs = dialogs;
    this.app = app;
    dialogs.element.addEventListener('change', e => {
      if (!e.target.dataset.rename) return;
      archive.rename(e.target.dataset.rename, e.target.value);
      e.target.value = archive.find(e.target.dataset.rename)?.name || '';   // ett tomt namn sparas inte
      app.render();
    });
    dialogs.element.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.id === 'tname') app.createTree(this.newName);
    });
  }

  get newName() {
    return this.dialogs.find('#tname').value;
  }

  open() {
    this.archive.read();
    this.dialogs.open(`<h2>Mina träd</h2><p class="hint" style="margin:-6px 0 14px">Varje träd är helt för sig. Klicka på ett namn för att ändra det.</p>
      <div class="trees">${this.archive.trees.map(tree => this.rowHtml(tree)).join('')}</div>
      <label style="margin-top:18px">Skapa ett nytt träd<span class="newtree"><input id="tname" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" placeholder="T.ex. Mammas släkt"><button class="btn pri" data-act="newtree">Skapa</button></span></label>
      <div class="foot"><button class="btn ghost" data-act="close">Stäng</button></div>`);
  }

  rowHtml({ id, name }) {
    const { archive, app } = this, isOpen = id === archive.active && app.storage.mode !== 'shared';
    const count = isOpen ? Object.keys(app.tree.persons).length : archive.countPersons(id);
    const open = isOpen ? '<span class="chip">Öppet nu</span>' : `<button class="btn" data-act="opentree" data-id="${esc(id)}">Öppna</button>`;
    const remove = archive.trees.length > 1
      ? `<button class="x" data-act="deltree" data-id="${esc(id)}" aria-label="Ta bort ${esc(name)}" title="Ta bort">×</button>` : '';
    const journey = count ? `<button class="btn" data-act="journeytree" data-id="${esc(id)}" aria-label="Skapa resa av ${esc(name)}">Resa</button>` : '';
    return `<div class="tree"><input data-rename="${esc(id)}" value="${esc(name)}" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" aria-label="Trädets namn">
      <small>${count} ${count === 1 ? 'person' : 'personer'}</small>${journey}${open}${remove}</div>`;
  }
}
