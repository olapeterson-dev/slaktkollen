// Ritar trädet: korten som HTML-knappar och linjerna som SVG.
// Sköter också zoom, scrollning och att dra i bakgrunden.

import { esc } from './utils.js';
import { born, years } from './FamilyTree.js';
import { CARD_WIDTH, CARD_HEIGHT, COUPLE_GAP, MARGIN_X, MARGIN_Y } from './Layout.js';

const NBSP = '\u00a0';   // hårt mellanslag, så att raden med årtal tar plats även när den är tom
const MIN_ZOOM = .35, MAX_ZOOM = 2;
const DRAG_THRESHOLD = 5;   // så många pixlar måste musen flyttas för att räknas som drag och inte klick

const middleX = box => box.x + CARD_WIDTH / 2;
const isBiological = rel => !rel.label || rel.label === 'biologisk';

/**
 * Samlar linjer och texter, som sedan blir SVG på sidan eller en bild (se TreeImage.js). När en person är vald markeras det som rör
 * personen (hi) och resten tonas ner (lo). Markerade linjer ritas sist, så att de hamnar överst.
 */
class Drawing {
  constructor(selected) {
    this.selected = selected;
    this.lines = [];
    this.highlighted = [];
    this.texts = [];
  }
  touches(ids) {
    return this.selected && ids.includes(this.selected);
  }
  emphasis(ids) {
    if (!this.selected) return '';
    return this.touches(ids) ? ' hi' : ' lo';
  }
  /** path är SVG-kommandon: M = flytta till, H = vågrätt till, V = lodrätt till, L = rakt till. */
  line(path, className, ids) {
    (this.touches(ids) ? this.highlighted : this.lines).push({ path, className: className + this.emphasis(ids) });
  }
  text(x, y, text, anchor, className, ids) {
    this.texts.push({ x, y, text, anchor, className: className + this.emphasis(ids) });
  }
  toSvg() {
    const lines = [...this.lines, ...this.highlighted].map(l => `<path d="${l.path}" class="${l.className}"/>`);
    const texts = this.texts.map(t => `<text x="${t.x}" y="${t.y}" text-anchor="${t.anchor}" class="${t.className}">${esc(t.text)}</text>`);
    return [...lines, ...texts].join('');
  }
}

export class Renderer {
  constructor(tree, kinship, layout) {
    this.tree = tree;
    this.kinship = kinship;
    this.layout = layout;
    this.dims = { W: 0, H: 0, gens: 0 };   // trädets mått, se Layout.compute
    this.selected = null;
    this.zoom = 1;
    this.dragged = false;   // sant precis när ett drag avslutas, så att det inte också räknas som ett klick

    this.view = document.querySelector('#cv');       // ytan som scrollas
    this.stage = document.querySelector('#stage');   // lika stor som trädet efter zoom
    this.inner = document.querySelector('#inner');   // själva trädet, som skalas
    this.svg = document.querySelector('#lines');
    this.cards = document.querySelector('#cards');
    this.listenForZoomAndDrag();
  }

  /** Räknar om placeringen och ritar trädet. selected är id för den valda personen, eller null. */
  update(selected) {
    this.dims = this.layout.compute();
    this.selected = selected;
    this.draw();
  }

  /** Ritar trädet utan att räkna om placeringen, t.ex. efter zoom. */
  draw() {
    const { W, H } = this.dims, { zoom } = this;
    this.stage.style.width = W * zoom + 'px';
    this.stage.style.height = H * zoom + 'px';
    this.inner.style.transform = `scale(${zoom})`;
    this.inner.style.width = W + 'px';
    this.inner.style.height = H + 'px';
    this.svg.setAttribute('width', W);
    this.svg.setAttribute('height', H);

    this.svg.innerHTML = this.createDrawing(this.selected).toSvg();
    this.cards.innerHTML = Object.keys(this.layout.pos).map(id => this.cardHtml(id)).join('');
  }

  /** Alla linjer och texter i trädet. */
  createDrawing(selected) {
    const drawing = new Drawing(selected);
    this.drawParentLines(drawing);
    this.drawPartnerLines(drawing);
    this.drawSiblingLines(drawing);
    return drawing;
  }

  /** Det som står på en persons kort. Tom text betyder att raden saknas. */
  cardContent(id) {
    const p = this.tree.person(id), home = this.tree.home();
    return {
      sexClass: p.sex === 'm' || p.sex === 'f' ? p.sex : '',
      name: this.tree.name(id),
      birthName: born(p) ? 'f. ' + born(p) : '',
      years: years(p),
      relation: home === id ? 'Jag' : (home && this.kinship.kinship(home, id)?.term) || '',
    };
  }

  cardHtml(id) {
    const { x, y } = this.layout.pos[id], { sexClass, name, birthName, years, relation } = this.cardContent(id);
    return `<button class="card ${sexClass}${id === this.selected ? ' sel' : ''}" data-go="${esc(id)}" style="left:${x}px;top:${y}px">
      <b>${esc(name)}</b>${birthName ? `<small>${esc(birthName)}</small>` : ''}<span>${esc(years || NBSP)}</span>${relation ? `<em>${esc(relation)}</em>` : ''}</button>`;
  }

  /* ---------- linjer ---------- */

  /** Linjer från föräldrar ner till deras barn. */
  drawParentLines(drawing) {
    const { tree, kinship } = this, { pos } = this.layout;

    // Samla barn som har samma föräldrar, så att de delar på en linje.
    const families = new Map();
    for (const id in pos) {
      const links = tree.parents(id).filter(p => pos[p.id]);
      if (!links.length) continue;
      const key = links.map(p => p.id).sort().join('|');
      if (!families.has(key)) families.set(key, { parents: links.map(p => p.id), kids: [] });
      families.get(key).kids.push({ id, rels: links.map(p => p.r) });
    }

    const lanes = {};   // barnens rad (y) → banor med upptagna sträckor [från, till], se freeLane
    for (const { parents, kids } of families.values()) {
      const boxes = parents.map(i => pos[i]).sort((a, b) => a.x - b.x);
      const parentTop = Math.max(...boxes.map(p => p.y)), parentBottom = parentTop + CARD_HEIGHT;
      const isCouple = parents.length > 1 && boxes.every(p => p.y === boxes[0].y);
      const farApart = isCouple && boxes.length === 2 && boxes[1].x - boxes[0].x > CARD_WIDTH + COUPLE_GAP + 1;

      // Var linjen börjar: mellan föräldrarna, eller under en av dem om de inte står intill varandra.
      let startX = boxes.reduce((sum, p) => sum + p.x + CARD_WIDTH / 2, 0) / boxes.length;
      let startY = parentBottom;
      if (farApart) {
        const parent = parents.slice().sort((a, b) => tree.partners(a).length - tree.partners(b).length)[0];
        startX = middleX(pos[parent]);
        startY = pos[parent].y + CARD_HEIGHT;
      } else if (isCouple) {
        startY = parentTop + CARD_HEIGHT / 2;
        // Föräldrar som inte är partner har ingen linje mellan sig, så rita en.
        const arePartners = parents.some(a => tree.partners(a).some(x => parents.includes(x.id) && x.id !== a));
        if (!arePartners) {
          for (let i = 0; i < boxes.length - 1; i++) {
            drawing.line(`M${boxes[i].x + CARD_WIDTH} ${boxes[i].y + CARD_HEIGHT / 2}H${boxes[i + 1].x}`, 'cp', parents);
          }
        }
      }

      if (!kids.every(k => pos[k.id].y > parentBottom)) {
        // Ovanligt: något barn står inte under sina föräldrar. Rita raka streck i stället.
        for (const k of kids) {
          drawing.line(`M${startX} ${startY}L${middleX(pos[k.id])} ${pos[k.id].y}`, 'dash', [...parents, k.id]);
        }
        continue;
      }

      const kidsTop = Math.min(...kids.map(k => pos[k.id].y)), kidsX = kids.map(k => middleX(pos[k.id]));
      const lane = freeLane(lanes[kidsTop] ||= [], Math.min(startX, ...kidsX), Math.max(startX, ...kidsX));
      const turnY = kidsTop - 24 - lane * 12;   // höjden där linjen viker av åt sidan
      for (const k of kids) {
        const kidX = middleX(pos[k.id]), kidY = pos[k.id].y, ids = [...parents, k.id];
        const special = k.rels.find(r => !isBiological(r));
        drawing.line(`M${startX} ${startY}V${turnY}H${kidX}V${kidY}`, special ? 'dash' : '', ids);
        if (special) {
          const { label } = special, isPrefix = ['adoptiv', 'styv', 'foster'].includes(label);
          drawing.text(kidX + 7, kidY - 6, isPrefix ? label + kinship.childWord(k.id) : label, 'start', '', ids);
        }
      }
      if (kids.length > 1 || kids[0].rels.every(isBiological)) {
        const word = kids.length > 1 ? 'barn' : kinship.childWord(kids[0].id);
        drawing.text(startX + 7, (parentBottom + turnY) / 2 + 4, word, 'start', '', [...parents, ...kids.map(k => k.id)]);
      }
    }
  }

  /** Linjer mellan partner, med t.ex. "gift" ovanför. */
  drawPartnerLines(drawing) {
    const { pos } = this.layout;
    for (const r of Object.values(this.tree.rels)) {
      const a = pos[r.a], b = pos[r.b];
      if (r.type !== 'partner' || !a || !b) continue;
      const [left, right] = a.x < b.x ? [a, b] : [b, a], label = r.label || 'partner', ids = [r.a, r.b];
      const sideBySide = a.y === b.y && Math.abs(right.x - left.x - CARD_WIDTH) <= COUPLE_GAP + 1;
      if (sideBySide) {
        const y = left.y + CARD_HEIGHT / 2;
        drawing.line(`M${left.x + CARD_WIDTH} ${y}H${right.x}`, 'pt' + (r.label === 'skild' ? ' dash' : ''), ids);
        drawing.text((left.x + CARD_WIDTH + right.x) / 2, y - 8, label, 'middle', 'pt', ids);
      } else {
        // De står inte intill varandra: rita en båge ovanför korten.
        const y = Math.min(a.y, b.y) - 12;
        drawing.line(`M${middleX(left)} ${left.y}V${y}H${middleX(right)}V${right.y}`, 'pt dash', ids);
        drawing.text((left.x + right.x) / 2 + CARD_WIDTH / 2, y - 6, label, 'middle', 'pt', ids);
      }
    }
  }

  /** Prickade linjer mellan syskon som är kopplade direkt, utan gemensamma föräldrar i trädet. */
  drawSiblingLines(drawing) {
    const { tree } = this, { pos } = this.layout;

    // Slå ihop syskon som hänger ihop till en grupp (union-find), så att de delar på en linje.
    const root = {}, labels = {};
    const find = i => root[i] == null || root[i] === i ? (root[i] = i) : (root[i] = find(root[i]));
    for (const r of Object.values(tree.rels)) {
      if (r.type !== 'sibling' || !pos[r.a] || !pos[r.b] || pos[r.a].y !== pos[r.b].y) continue;
      if (tree.parents(r.a).some(x => tree.parents(r.b).some(y => y.id === x.id))) continue;
      const a = find(r.a), b = find(r.b);
      if (a !== b) root[b] = a;
      (labels[r.a] ||= new Set()).add(r.label || 'syskon');
    }
    const groups = {};
    for (const i in root) (groups[find(i)] ||= []).push(i);

    for (const ids of Object.values(groups)) {
      if (ids.length < 2) continue;
      const xs = ids.map(i => middleX(pos[i])), y = pos[ids[0]].y - 18;
      const left = Math.min(...xs), right = Math.max(...xs);
      const groupLabels = new Set(ids.flatMap(i => [...(labels[i] || [])]));
      drawing.line(`M${left} ${y}H${right}` + xs.map(x => `M${x} ${y}V${y + 18}`).join(''), 'dot', ids);
      drawing.text((left + right) / 2, y - 6, groupLabels.size === 1 ? [...groupLabels][0] : 'syskon', 'middle', '', ids);
    }
  }

  /* ---------- zoom och scrollning ---------- */

  /** Zoomar så att hela trädet syns. */
  fitAll() {
    const { view, dims } = this;
    if (!dims.cw) return;
    const fits = Math.min((view.clientWidth - 60) / dims.cw, (view.clientHeight - 120) / dims.ch);
    this.zoom = Math.min(1, Math.max(MIN_ZOOM, fits));
    this.draw();
    view.scrollTo({
      left: (MARGIN_X + dims.cw / 2) * this.zoom - view.clientWidth / 2,
      top: (MARGIN_Y + dims.ch / 2) * this.zoom - (view.clientHeight + 56) / 2,
    });
  }

  /** Scrollar så att personen hamnar i mitten. */
  center(id) {
    const { view, zoom } = this, box = this.layout.pos[id];
    if (!box) return;
    view.scrollTo({
      left: middleX(box) * zoom - view.clientWidth / 2,
      top: (box.y + CARD_HEIGHT / 2) * zoom - view.clientHeight / 2,
      behavior: 'smooth',
    });
  }

  /** Ändrar zoomen (1 = 100 %) och behåller mitten av bilden på samma plats. */
  setZoom(zoom) {
    const { view } = this;
    const middle = (view.scrollLeft + view.clientWidth / 2) / this.zoom;
    const center = (view.scrollTop + view.clientHeight / 2) / this.zoom;
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    this.draw();
    view.scrollLeft = middle * this.zoom - view.clientWidth / 2;
    view.scrollTop = center * this.zoom - view.clientHeight / 2;
  }

  listenForZoomAndDrag() {
    const { view } = this;
    view.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return;   // vanlig scrollning
      e.preventDefault();
      this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });

    let start = null;   // var draget började
    view.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('.zoom,.empty button')) return;
      start = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop };
      this.dragged = false;
    });
    window.addEventListener('pointermove', e => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > DRAG_THRESHOLD) {
        this.dragged = true;
        view.classList.add('drag');
      }
      if (this.dragged) {
        view.scrollLeft = start.left - dx;
        view.scrollTop = start.top - dy;
      }
    });
    window.addEventListener('pointerup', () => {
      start = null;
      view.classList.remove('drag');
      // Webbläsarens klick kommer direkt efter pointerup. Vänta tills det har hanterats.
      setTimeout(() => this.dragged = false, 0);
    });
  }
}

/**
 * Hittar första lediga banan för en vågrät linje mellan x1 och x2, så att linjer från olika
 * familjer inte ritas på varandra. Det finns fem banor. Är alla upptagna används den första.
 */
function freeLane(lanes, x1, x2) {
  const isTaken = lane => (lanes[lane] || []).some(([a, b]) => x1 < b + 14 && x2 > a - 14);
  let lane = 0;
  while (lane < 5 && isTaken(lane)) lane++;
  if (lane >= 5) lane = 0;
  (lanes[lane] ||= []).push([x1, x2]);
  return lane;
}
