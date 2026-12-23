// Ritar trädet: korten som HTML-knappar och linjerna som SVG.
// Sköter också zoom, scrollning och att dra i bakgrunden.

import { esc } from './utils.js';
import { born, years } from './FamilyTree.js';
import { CARD_WIDTH, CARD_HEIGHT, COUPLE_GAP, MARGIN_X, MARGIN_Y } from './Layout.js';
import { partOfTree, openKey, behindTab } from './visible.js';

const NBSP = '\u00a0';   // hårt mellanslag, så att raden med årtal tar plats även när den är tom
const MIN_ZOOM = .03, MAX_ZOOM = 2;   // låg min-zoom så att även stora släkter får plats
const READABLE_ZOOM = .7;             // under det går texten på korten knappt att läsa
const DRAG_THRESHOLD = 5;
const HOP_RADIUS = 5;     // bågen där en linje hoppar över en annan   // så många pixlar måste musen flyttas för att räknas som drag och inte klick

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
    this.visible = null;   // id för dem som ritas, eller null när alla ritas, se visible.js
    this.nearFocus = null;   // personen i mitten av vyn Närmaste familjen, annars null
    this.opened = new Map();   // öppnade flikar på korten (openKey i visible.js) och var kortet stod innan
    this.matches = null;   // träffarna från sökningen, se setMatches
    this.hovered = null;    // personen under muspekaren, som markeras tillfälligt i stället för den valda
    this.zoom = 1;
    this.dragged = false;   // sant precis när ett drag avslutas, så att det inte också räknas som ett klick

    this.view = document.querySelector('#cv');       // ytan som scrollas
    this.stage = document.querySelector('#stage');   // lika stor som trädet efter zoom
    this.inner = document.querySelector('#inner');   // själva trädet, som skalas
    this.svg = document.querySelector('#lines');
    this.cards = document.querySelector('#cards');
    this.listenForZoomAndDrag();
  }

  /**
   * Räknar om placeringen och ritar trädet. selected är id för den valda personen, eller null.
   * visible är id för dem som ska ritas, eller null för alla.
   */
  update(selected, visible = null) {
    this.visible = visible;
    this.layout.tree = visible ? partOfTree(this.tree, visible) : this.tree;
    this.dims = this.layout.compute();
    this.selected = selected;
    if (this.hovered && !this.layout.pos[this.hovered]) this.hovered = null;
    this.draw();
  }

  /** Ritar trädet utan att räkna om placeringen, t.ex. efter zoom. */
  draw() {
    const { W, H } = this.dims, { zoom } = this;
    this.stage.style.width = W * zoom + 'px';
    this.stage.style.height = H * zoom + 'px';
    this.stage.style.marginTop = this.topGap() + 'px';
    this.inner.style.transform = `scale(${zoom})`;
    this.inner.style.width = W + 'px';
    this.inner.style.height = H + 'px';
    this.svg.setAttribute('width', W);
    this.svg.setAttribute('height', H);

    const near = this.near(this.focus());
    this.above = this.nearFocus ? this.tree.ancestors(this.nearFocus) : new Map();   // vägen till varje förfader
    this.svg.innerHTML = this.createDrawing(this.focus()).toSvg();
    this.cards.innerHTML = Object.keys(this.layout.pos).map(id => this.cardHtml(id, near)).join('');
  }

  /** Luften ovanför ett träd som är lägre än ytan, så att det hamnar i mitten. */
  topGap() {
    return Math.max(0, (this.view.clientHeight - this.dims.H * this.zoom) / 2) || 0;
  }

  /** Personen som markeras: den under muspekaren, annars den valda. */
  focus() {
    return this.hovered ?? this.selected;
  }

  /** Personen och dess närmaste: föräldrar, partner och barn. Tom om ingen är markerad. */
  near(id) {
    if (!id || !this.tree.person(id)) return new Set();
    const { tree } = this;
    return new Set([id, ...tree.parents(id), ...tree.partners(id), ...tree.children(id)].map(x => x.id ?? x));
  }

  /** Markerar personen under muspekaren, eller tar bort markeringen (null), utan att räkna om placeringen. */
  setHover(id) {
    if (id === this.hovered) return;
    this.hovered = id;
    this.svg.innerHTML = this.createDrawing(this.focus()).toSvg();
    this.refreshMarks();
  }

  /**
   * Markerar träffarna från sökningen. matches är en Set med id, eller null när ingen söker.
   * Ritar inte om trädet, utan byter bara markeringen på korten.
   */
  setMatches(matches) {
    this.matches = matches;
    this.refreshMarks();
  }

  /** Byter markeringarna på korten som redan är ritade. */
  refreshMarks() {
    const focus = this.focus(), near = this.near(focus);
    for (const card of this.cards.querySelectorAll('.card')) {
      const id = card.dataset.go;
      for (const [name, on] of Object.entries(this.marksOf(id, focus, near))) card.classList.toggle(name, on);
    }
  }

  /**
   * Markeringarna för ett kort. När man söker tonas de ner som inte matchar, utom den valda.
   * Annars tonas de ner som inte är nära släkt med den som är vald eller under muspekaren.
   */
  marksOf(id, focus, near) {
    const { matches } = this;
    return {
      sel: id === this.selected,
      lo: matches ? !matches.has(id) && id !== focus : near.size > 0 && !near.has(id),
      near: near.has(id) && id !== focus,
      hit: !!matches && matches.has(id),
    };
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

  cardHtml(id, near = new Set()) {
    const { x, y } = this.layout.pos[id], { sexClass, name, birthName, years, relation } = this.cardContent(id);
    const marks = Object.entries(this.marksOf(id, this.focus(), near)).filter(([, on]) => on).map(([name]) => ' ' + name).join('');
    return `<button class="card ${sexClass}${marks}" data-go="${esc(id)}" style="left:${x}px;top:${y}px">
      <b>${esc(name)}</b>${birthName ? `<small>${esc(birthName)}</small>` : ''}<span>${esc(years || NBSP)}</span>${relation ? `<em>${esc(relation)}</em>` : ''}</button>${this.moreHtml(id)}`;
  }

  /**
   * Flikar på kanten av kortet när personen har släkt uppåt eller barn som inte ritas.
   * Ett tryck visar dem, och då står det "Dölj" på fliken i stället.
   * I Närmaste familjen sitter fliken uppåt på mamma och pappa, en för varje sida av släkten, och inte på
   * deras föräldrar. I Förfäder är det meningen att syskon saknas, så där räknas de inte som dolda.
   */
  moreHtml(id) {
    const { tree, visible } = this, { x, y } = this.layout.pos[id];
    if (!visible) return '';
    const isHidden = other => !visible.has(other), children = tree.children(id).map(c => c.id);
    const tab = (side, sign, word, top, count) => {
      const open = this.opened.has(openKey(side, id));
      if (!open && !count) return '';
      const text = open ? `Dölj ${word} till ${tree.name(id)}` : `Visa ${word} till ${tree.name(id)} (${count})`;
      return `<button class="more ${side === 'down' ? 'down' : 'up'}" data-unfold="${side}" data-id="${esc(id)}" aria-expanded="${open}" style="left:${x + CARD_WIDTH / 2}px;top:${top}px" title="${esc(text)}" aria-label="${esc(text)}">${open ? 'Dölj' : `${sign} ${count}`}</button>`;
    };

    const steps = (this.above.get(id)?.length || 0) - 1;   // 1 för mamma och pappa, 2 för deras föräldrar …
    const side = this.nearFocus ? 'branch' : 'up';
    const hasMore = steps === 1 || (steps < 1 && tree.parents(id).some(p => isHidden(p.id)));
    const above = hasMore ? behindTab(tree, side, id).filter(isHidden).length : 0;

    // Barn till ett par räknas bara på ett av korten, så att inte båda får en flik.
    const hidden = children.filter(isHidden);
    const mine = hidden.filter(child => tree.parents(child).find(p => !isHidden(p.id)).id === id);
    const below = this.nearFocus || hidden.length === children.length ? mine.length : 0;
    return tab(side, '▲', 'släkten uppåt', y, above) + tab('down', '▼', 'barnen', y + CARD_HEIGHT, below);
  }

  /* ---------- linjer ---------- */

  /**
   * Linjer från föräldrar ner till deras barn, längs barnlinjerna som Layout har räknat ut.
   * Varje barn får en egen linje, så att den kan markeras när barnet är valt. Där en vågrät linje
   * korsar en lodrät linje från en annan familj ritas en liten båge över den.
   */
  drawParentLines(drawing) {
    const { tree, kinship } = this, { pos, routes } = this.layout;
    const verticals = verticalLines(routes, pos);

    for (const route of routes) {
      const { parents, kids, startX, startY, barY } = route, color = ' c' + route.color;
      const rels = kid => tree.parents(kid).filter(p => parents.includes(p.id)).map(p => p.r);

      // Föräldrar som inte är partner har ingen linje mellan sig, så rita en.
      if (route.fromMiddle && !parents.some(a => tree.partners(a).some(x => parents.includes(x.id)))) {
        const [left, right] = parents.map(p => pos[p]).sort((a, b) => a.x - b.x);
        drawing.line(`M${left.x + CARD_WIDTH} ${left.y + CARD_HEIGHT / 2}H${right.x}`, 'cp', parents);
      }

      if (!route.direct) {
        // Ovanligt: något barn står inte raden under sina föräldrar. Rita raka streck i stället.
        for (const kid of kids) {
          drawing.line(`M${startX} ${startY}L${middleX(pos[kid])} ${pos[kid].y}`, 'dash' + color, [...parents, kid]);
        }
        continue;
      }

      const others = verticals.filter(v => v.route !== route && v.y1 < barY - 1 && v.y2 > barY + 1);
      for (const kid of kids) {
        const kidX = middleX(pos[kid]), ids = [...parents, kid];
        const special = rels(kid).find(r => !isBiological(r));
        const path = `M${startX} ${startY}V${barY}` + hopLine(startX, kidX, barY, others.map(v => v.x)) + `V${pos[kid].y}`;
        drawing.line(path, (special ? 'dash' : '') + color, ids);
        if (special) {
          const { label } = special, isPrefix = ['adoptiv', 'styv', 'foster'].includes(label);
          drawing.text(kidX + 7, pos[kid].y - 6, isPrefix ? label + kinship.childWord(kid) : label, 'start', '', ids);
        }
      }
      if (kids.length > 1 || rels(kids[0]).every(isBiological)) {
        const word = kids.length > 1 ? 'barn' : kinship.childWord(kids[0]);
        const parentBottom = Math.max(...parents.map(p => pos[p].y)) + CARD_HEIGHT;
        drawing.text(startX + 7, (parentBottom + barY) / 2 + 4, word, 'start', '', [...parents, ...kids]);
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
        // De står inte intill varandra: rita en båge ovanför korten. Den går ner en bit vid sidan av
        // kortens mitt, där linjen från föräldrarna kommer in.
        const y = Math.min(a.y, b.y) - 12;
        drawing.line(`M${left.x + CARD_WIDTH * .75} ${left.y}V${y}H${right.x + CARD_WIDTH * .25}V${right.y}`, 'pt dash', ids);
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

  /** Zoomar så att allt som ritas syns. Går det inte att läsa då visas i stället trakten kring personen focus. */
  fitAll(focus = null) {
    const { view, dims } = this;
    if (!dims.cw) return;
    const fits = Math.min((view.clientWidth - 60) / dims.cw, (view.clientHeight - 90) / dims.ch);
    const tooSmall = focus && this.visible && fits < READABLE_ZOOM;
    this.zoom = Math.min(1, Math.max(tooSmall ? READABLE_ZOOM : MIN_ZOOM, fits));
    this.draw();
    if (tooSmall) {
      this.showNear(focus);
      return;
    }
    view.scrollTo({
      left: (MARGIN_X + dims.cw / 2) * this.zoom - view.clientWidth / 2,
      top: (MARGIN_Y + dims.ch / 2) * this.zoom - view.clientHeight / 2,
    });
  }

  /** Som center, men utan att visa mer tom yta utanför trädet än vad som behövs. */
  showNear(id) {
    const { view, zoom, dims } = this, box = this.layout.pos[id], edge = 40;
    const scroll = (middle, margin, size, length) => {
      const first = margin * zoom - edge, last = (margin + size) * zoom + edge - length;
      if (last < first) return (first + last) / 2;   // allt får plats: lägg det i mitten
      return Math.min(last, Math.max(first, middle * zoom - length / 2));
    };
    view.scrollTo({
      left: scroll(middleX(box), MARGIN_X, dims.cw, view.clientWidth),
      top: scroll(box.y + CARD_HEIGHT / 2, MARGIN_Y, dims.ch, view.clientHeight),
    });
  }

  /** Sant om hela kortet syns på ytan. */
  isInView(id) {
    const { view, zoom } = this, box = this.layout.pos[id];
    if (!box) return false;
    const x = box.x * zoom - view.scrollLeft, y = box.y * zoom + this.topGap() - view.scrollTop;
    return x >= 0 && y >= 0 && x + CARD_WIDTH * zoom <= view.clientWidth && y + CARD_HEIGHT * zoom <= view.clientHeight;
  }

  /** Var kortet är på ytan just nu, i pixlar från ytans övre vänstra hörn. */
  placeOf(id) {
    const { view, zoom } = this, box = this.layout.pos[id];
    return { x: box.x * zoom - view.scrollLeft, y: box.y * zoom + this.topGap() - view.scrollTop, zoom };
  }

  /**
   * Scrollar så att kortet hamnar på platsen place (från placeOf), så att det står stilla när trädet ändras.
   * Hela kortet ska synas, så en plats utanför kanten flyttas in.
   * Med side har en flik just öppnats: zooma ut så långt det går att läsa, och flytta kortet så att så många
   * som möjligt av de nya syns. Utan side blir zoomen som den var i place.
   */
  keepPlace(id, place, side = null) {
    this.zoom = side ? Math.min(place.zoom, READABLE_ZOOM) : place.zoom;
    this.draw();
    const { view, zoom } = this, { pos } = this.layout, box = pos[id];
    const edge = 50, last = view.clientHeight - CARD_HEIGHT * zoom - edge;
    const rows = side ? behindTab(this.tree, side, id).filter(other => pos[other]).map(other => pos[other].y) : [];
    let { x, y } = place;
    if (side && side !== 'down') x = (view.clientWidth - CARD_WIDTH * zoom) / 2;   // släkten uppåt breder ut sig åt båda håll
    if (side && side !== 'down') y = Math.min(last, Math.max(y, (box.y - Math.min(box.y, ...rows)) * zoom + edge));
    if (side === 'down') y = Math.max(edge, Math.min(y, last - (Math.max(box.y, ...rows) - box.y) * zoom));
    x = Math.max(10, Math.min(x, view.clientWidth - CARD_WIDTH * zoom - 10));
    y = Math.max(edge / 2, Math.min(y, last));
    view.scrollTo({ left: box.x * zoom - x, top: box.y * zoom + this.topGap() - y });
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
    const center = (view.scrollTop + view.clientHeight / 2 - this.topGap()) / this.zoom;
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    this.draw();
    view.scrollLeft = middle * this.zoom - view.clientWidth / 2;
    view.scrollTop = center * this.zoom - view.clientHeight / 2;
  }

  listenForZoomAndDrag() {
    const { view } = this;

    // Muspekaren över ett kort markerar personen och de närmaste. Bara med mus, inte med finger.
    this.cards.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse' || view.classList.contains('drag')) return;
      const card = e.target.closest?.('.card');
      if (card) this.setHover(card.dataset.go);
    });
    this.cards.addEventListener('pointerout', e => {
      if (e.pointerType === 'mouse' && !e.relatedTarget?.closest?.('.card')) this.setHover(null);
    });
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

/** Alla lodräta delar av barnlinjerna: { route, x, y1, y2 }. */
function verticalLines(routes, pos) {
  const lines = [];
  for (const route of routes) {
    if (!route.direct) continue;
    lines.push({ route, x: route.startX, y1: route.startY, y2: route.barY });
    for (const kid of route.kids) lines.push({ route, x: middleX(pos[kid]), y1: route.barY, y2: pos[kid].y });
  }
  return lines;
}

/**
 * En vågrät linje från x1 till x2 på höjden y, som SVG-kommandon efter att pennan står i (x1, y).
 * Där en annan linje korsar (crossings är deras x) ritas en liten båge över den.
 */
export function hopLine(x1, x2, y, crossings) {
  const dir = Math.sign(x2 - x1);
  if (!dir) return '';
  const hops = crossings
    .filter(x => (x - x1) * dir > HOP_RADIUS + 1 && (x2 - x) * dir > HOP_RADIUS + 1)
    .sort((a, b) => (a - b) * dir);
  let path = '';
  let last = -Infinity;
  for (const x of hops) {
    if (Math.abs(x - last) < 2 * HOP_RADIUS + 2) continue;   // två linjer tätt intill: en båge räcker
    path += `H${x - dir * HOP_RADIUS}A${HOP_RADIUS} ${HOP_RADIUS} 0 0 ${dir > 0 ? 1 : 0} ${x + dir * HOP_RADIUS} ${y}`;
    last = x;
  }
  return path + `H${x2}`;
}
