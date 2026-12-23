// Beräknar var varje persons kort ska stå i trädet, och på vilken höjd varje familjs barnlinje går.
//
// Så här går det till, för varje släkt som hänger ihop:
//  1. Alla får en generation: föräldrar raden ovanför, barn raden under. Samma generation står på samma höjd.
//  2. Ordningen på varje rad bestäms gren för gren (LayoutOrder.js). Där det finns ett val, t.ex. vilken
//     förälder som står till vänster, provas båda hållen och det som ger minst korsningar behålls.
//  3. Platsen i sidled räknas ut med ordningen som villkor (LayoutSolver.js): partner står ihop, syskon
//     samlade, olika familjer en bit isär, och en gren håller sin egen yta. Inom det dras föräldrar och
//     barn mot varandra så att linjerna blir korta.
//  4. Varje familjs vågräta barnlinje får en egen höjd mellan raderna, och avståndet mellan raderna
//     växer när många linjer ska få plats.

import { buildFamilies, baseOrder, countCrossings, Orderer } from './LayoutOrder.js';
import { satisfy, reaches } from './LayoutSolver.js';

// Alla mått är i pixlar vid 100 % zoom.
export const CARD_WIDTH = 190;
export const CARD_HEIGHT = 86;
export const COUPLE_GAP = 48;      // mellan två partner
export const SIBLING_GAP = 32;     // mellan syskon
export const FAMILY_GAP = 120;     // mellan olika familjer och kusingrupper på samma rad
export const BRANCH_GAP = 32;      // minsta avstånd mellan en gren och kort på andra rader bredvid den
export const TREE_GAP = 240;       // mellan släkter som inte hänger ihop alls
export const GENERATION_GAP = 140; // minsta luften mellan två rader
export const LINE_SPACING = 16;    // mellan två barnlinjer på olika höjd
export const LINE_MARGIN = 44;     // från korten till närmaste barnlinje, så att texten "barn" får plats
export const LINE_COLORS = 8;      // antal färger på barnlinjerna, se --l0 … --l7 i css/style.css
export const MARGIN_X = 900;       // tom yta runt trädet, så att det går att dra åt alla håll
export const MARGIN_Y = 500;

const ROUNDS = 80;                 // varv när platserna i sidled räknas ut
const MAX_ORDER_TRIES = 600;       // högst så många ordningar provas för en släkt
const MAX_ORDER_MS = 200;          // och högst så lång tid, så att stora träd inte blir sega att ändra i
const PULL_PARENT = 1, PULL_CHILD = 1, PULL_SIBLING = 8;   // hur hårt föräldrar, barn och syskon dras mot sin plats

/** Medelvärde, eller null för en tom lista. */
const avg = list => list.length ? list.reduce((sum, v) => sum + v, 0) / list.length : null;

export class Layout {
  constructor(tree) {
    this.tree = tree;
    this.pos = {};      // id → { x, y } för kortets övre vänstra hörn
    this.routes = [];   // barnlinjerna, se route()
  }

  /**
   * Räknar ut this.pos och this.routes för alla personer. Returnerar trädets mått: W och H med marginaler,
   * cw och ch utan marginaler, och gens som är antalet generationer.
   */
  compute() {
    const { tree } = this;
    tree.reindex();
    this.pos = {};
    this.routes = [];
    const ids = Object.values(tree.persons).sort((a, b) => (a.created || 0) - (b.created || 0)).map(p => p.id);
    const home = tree.home();
    const seen = new Set();
    let offset = 0, maxH = 0, maxGen = 0;

    // Varje varv placerar en släkt som hänger ihop. "Jag" och min släkt kommer först.
    for (const start of home ? [home, ...ids] : ids) {
      if (seen.has(start)) continue;
      const { members, gen } = this.collectFamily(start, seen);
      const families = buildFamilies(tree, members);
      const rows = this.chooseOrder(start, members, gen, families);
      const x = this.placeInRows(rows, gen, families);
      const { routes, rowTop, height } = this.route(members, gen, x);

      const minX = Math.min(...members.map(i => x[i])), maxX = Math.max(...members.map(i => x[i] + CARD_WIDTH));
      const dx = offset - minX + MARGIN_X;
      for (const i of members) this.pos[i] = { x: x[i] + dx, y: rowTop[gen[i]] + MARGIN_Y };
      for (const r of routes) {
        r.startX += dx; r.x1 += dx; r.x2 += dx; r.kidXs = r.kidXs.map(k => k + dx);
        r.startY += MARGIN_Y; r.barY += MARGIN_Y;
        this.routes.push(r);
      }
      offset += maxX - minX + TREE_GAP;
      maxH = Math.max(maxH, height);
      maxGen = Math.max(maxGen, new Set(Object.values(gen)).size);
    }

    const empty = !Object.keys(this.pos).length;
    return {
      W: empty ? 0 : offset - TREE_GAP + 2 * MARGIN_X,
      H: empty ? 0 : maxH + 2 * MARGIN_Y,
      cw: Math.max(0, offset - TREE_GAP),
      ch: maxH,
      gens: maxGen,
    };
  }

  /** Hittar alla som hänger ihop med start och ger dem en generation: id → generation. */
  collectFamily(start, seen) {
    const { tree } = this;
    const gen = { [start]: 0 }, members = [start], queue = [start];
    seen.add(start);
    while (queue.length) {
      const person = queue.shift(), own = gen[person];
      const neighbours = [
        ...tree.parents(person).map(x => [x.id, own - 1]),
        ...tree.partners(person).map(x => [x.id, own]),
        ...tree.closeSiblings(person).map(x => [x.id, own]),
        ...tree.children(person).map(x => [x.id, own + 1]),
      ];
      for (const [id, generation] of neighbours) {
        if (id in gen) continue;
        gen[id] = generation;
        seen.add(id);
        members.push(id);
        queue.push(id);
      }
    }
    // Personerna i den ordning de lades till, så att resultatet inte beror på var vi började leta.
    const created = id => tree.person(id).created || 0;
    members.sort((a, b) => created(a) - created(b));
    return { members, gen };
  }

  /**
   * Ordningen på varje rad, med så få korsningar som möjligt. Börjar med de vanliga valen och vänder
   * sedan på ett val i taget. En ändring behålls bara om den ger färre korsningar.
   */
  chooseOrder(start, members, gen, families) {
    const flips = {};
    const attempt = () => {
      const orderer = new Orderer(this.tree, families, gen, flips);
      const rows = orderer.run(start, members);
      return { rows, keys: orderer.keys, cost: countCrossings(this.tree, rows, gen) };
    };
    const started = Date.now();
    let best = attempt(), tries = 1;
    for (let round = 0; round < 3 && best.cost > 0; round++) {
      let improved = false;
      for (const key of [...best.keys]) {
        if (tries++ >= MAX_ORDER_TRIES || Date.now() - started > MAX_ORDER_MS) break;
        flips[key] = !flips[key];
        const next = attempt();
        if (next.cost < best.cost) {
          best = next;
          improved = true;
        } else flips[key] = !flips[key];
      }
      if (!improved) break;
    }
    return best.rows;
  }

  /**
   * Platsen i sidled för varje kort, när ordningen på raderna är bestämd: id → x för vänsterkanten.
   * Kort som står ihop (partner) blir en enhet. Villkoren håller ordningen och avstånden.
   */
  placeInRows(rows, gen, families) {
    const { tree } = this;
    const units = [], unitOf = {}, offsetOf = {};
    const together = (a, b) => tree.partners(a).some(p => p.id === b) ||
      tree.children(a).some(c => tree.parents(c.id).some(p => p.id === b));

    // Enheter: kort i följd som är partner, eller föräldrar till samma barn.
    const rowUnits = new Map();
    for (const row of [...rows.keys()].sort((a, b) => a - b)) {
      const list = [];
      let previous = null;
      for (const id of rows.get(row)) {
        if (previous && together(previous, id)) {
          const unit = list[list.length - 1];
          offsetOf[id] = unit.width + COUPLE_GAP;
          unit.width += COUPLE_GAP + CARD_WIDTH;
          unit.ids.push(id);
          unitOf[id] = unit.index;
        } else {
          const unit = { index: units.length, row, ids: [id], width: CARD_WIDTH };
          units.push(unit);
          list.push(unit);
          unitOf[id] = unit.index;
          offsetOf[id] = 0;
        }
        previous = id;
      }
      rowUnits.set(row, list);
    }

    // Syskon (och deras partner) står närmare varandra än olika familjer.
    const birthOf = id => families.birth[id];
    const siblings = (a, b) => a.ids.some(i => birthOf(i) && b.ids.some(j => birthOf(j) === birthOf(i)));

    const constraints = [], outgoing = units.map(() => []), springs = [];
    const require = (left, right, distance) => {
      const c = { left, right, distance };
      constraints.push(c);
      outgoing[left].push(c);
    };
    for (const list of rowUnits.values()) {
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1], b = list[i], close = siblings(a, b);
        require(a.index, b.index, a.width + (close ? SIBLING_GAP : FAMILY_GAP));
        if (close) springs.push([a.index, b.index, a.width + SIBLING_GAP]);
      }
    }
    for (const [left, right, distance] of this.branchConstraints(rows, gen, families, rowUnits, unitOf, units)) {
      if (!reaches(outgoing, right, left)) require(left, right, distance);
    }

    // Startläge: varje rad tätt packad och centrerad kring noll.
    let x = units.map(() => 0);
    for (const list of rowUnits.values()) {
      let at = 0;
      for (const unit of list) {
        x[unit.index] = at;
        at += unit.width + FAMILY_GAP;
      }
      list.forEach(unit => x[unit.index] -= at / 2);
    }

    // Familjer med föräldrar och barn som syns, för att dra dem mot varandra.
    const links = families.list.filter(f => f.parents.length && f.kids.length);
    // Barn dras hårdare mot föräldrar med en stor släkt ovanför sig. Då står huvudgrenen kvar rakt,
    // och en liten ingift familj får en längre linje i stället.
    const lineage = new Map(links.map(f => {
      const above = new Set(f.parents.flatMap(p => [...tree.ancestors(p).keys()]));
      return [f, above.size];
    }));
    const center = id => x[unitOf[id]] + offsetOf[id] + CARD_WIDTH / 2;

    for (let round = 0; round < ROUNDS; round++) {
      const sum = units.map(() => 0), weight = units.map(() => 0);
      const pull = (unit, wanted, w) => { sum[unit] += wanted * w; weight[unit] += w; };
      for (const f of links) {
        const parentCenter = avg(f.parents.map(center)), kidCenter = avg(f.kids.map(center));
        for (const unit of new Set(f.parents.map(p => unitOf[p]))) pull(unit, x[unit] + kidCenter - parentCenter, PULL_PARENT);
        // Dragningen flyttar barnens medelpunkt, så den delas mellan barnen.
        const kidUnits = new Set(f.kids.map(k => unitOf[k]));
        for (const unit of kidUnits) pull(unit, x[unit] + parentCenter - kidCenter, PULL_CHILD * lineage.get(f) / kidUnits.size);
      }
      for (const [a, b, distance] of springs) {
        pull(b, x[a] + distance, PULL_SIBLING);
        pull(a, x[b] - distance, PULL_SIBLING);
      }
      const targets = units.map((_, i) => weight[i] ? sum[i] / weight[i] : x[i]);
      x = satisfy(units.length, constraints, targets, weight.map(w => w || .01));
    }

    const result = {};
    for (const id in unitOf) result[id] = x[unitOf[id]] + offsetOf[id];
    return result;
  }

  /**
   * Villkor som ger en gren sin egen yta: en person med partner och alla ättlingar under sig.
   * Kort på andra rader bredvid grenen får inte stå inom grenens bredd.
   * Gäller bara grenar som inte är ihopgifta med andra släkter längre ner, och där inga andra linjer korsar grenen.
   */
  branchConstraints(rows, gen, families, rowUnits, unitOf, units) {
    const { tree } = this, result = [];
    const index = {};
    for (const ids of rows.values()) ids.forEach((id, i) => index[id] = i);

    for (const id of Object.keys(index)) {
      const top = units[unitOf[id]];
      if (!(families.own[id] || []).some(f => f.kids.length)) continue;

      // Grenen: enheten personen står i, och alla ättlingar med partner.
      const branch = new Set(top.ids), queue = [...top.ids];
      let independent = true;
      while (queue.length && independent) {
        const person = queue.shift();
        for (const child of tree.children(person)) {
          if (branch.has(child.id) || !(child.id in index)) continue;
          if (tree.parents(child.id).some(p => !branch.has(p.id))) { independent = false; break; }
          branch.add(child.id);
          queue.push(child.id);
          for (const partner of tree.partners(child.id)) {
            if (families.birth[partner.id]) { independent = false; break; }
            branch.add(partner.id);
          }
        }
      }
      if (!independent || branch.size === top.ids.length) continue;

      // Grenens del av varje rad måste vara sammanhängande.
      const parts = new Map();
      for (const member of branch) {
        const row = gen[member];
        if (!parts.has(row)) parts.set(row, []);
        parts.get(row).push(index[member]);
      }
      const ranges = new Map();
      let ok = true;
      for (const [row, list] of parts) {
        const min = Math.min(...list), max = Math.max(...list);
        if (max - min + 1 !== list.length) ok = false;
        ranges.set(row, [min, max]);
      }
      // Inga andra familjers linjer får gå tvärs över grenen.
      for (const [row, [min, max]] of ranges) {
        const below = ranges.get(row + 1);
        if (!below || !ok) continue;
        for (const kid of rows.get(row + 1) || []) {
          if (branch.has(kid)) continue;
          const side = (i, [a, b]) => i < a ? -1 : i > b ? 1 : 0;
          for (const p of tree.parents(kid)) {
            if (branch.has(p.id) || gen[p.id] !== row) continue;
            if (side(index[p.id], [min, max]) !== side(index[kid], below)) ok = false;
          }
        }
      }
      if (!ok) continue;

      const unitsIn = (row, [min, max]) => [units[unitOf[rows.get(row)[min]]], units[unitOf[rows.get(row)[max]]]];
      for (const [row, range] of ranges) {
        const list = rowUnits.get(row), [first, last] = unitsIn(row, range);
        const before = list[list.indexOf(first) - 1], after = list[list.indexOf(last) + 1];
        for (const [other, otherRange] of ranges) {
          if (other === row) continue;
          const [otherFirst, otherLast] = unitsIn(other, otherRange);
          if (before) result.push([before.index, otherFirst.index, before.width + BRANCH_GAP]);
          if (after) result.push([otherLast.index, after.index, otherLast.width + BRANCH_GAP]);
        }
      }
    }
    return result;
  }

  /**
   * Barnlinjerna och radernas höjd. Varje familj (föräldrar och deras gemensamma barn) får en linje:
   * lodrätt ner från föräldrarna, vågrätt på en egen höjd (barY) och lodrätt ner till varje barn.
   * Linjer som överlappar i sidled får olika höjd, i den ordning som ger minst korsningar.
   */
  route(members, gen, x) {
    const { tree } = this;
    const groups = new Map();
    for (const id of members) {
      const parents = tree.parents(id).map(p => p.id).filter(p => p in x);
      if (!parents.length) continue;
      const key = parents.slice().sort().join('|');
      if (!groups.has(key)) groups.set(key, { parents, kids: [] });
      groups.get(key).kids.push(id);
    }

    const middle = id => x[id] + CARD_WIDTH / 2;
    const routes = [];
    for (const { parents, kids } of groups.values()) {
      const row = Math.max(...parents.map(p => gen[p]));
      const direct = parents.every(p => gen[p] === row) && kids.every(k => gen[k] === row + 1);
      const sorted = parents.slice().sort((a, b) => x[a] - x[b]);
      const isCouple = sorted.length === 2 && direct && x[sorted[1]] - x[sorted[0]] <= CARD_WIDTH + COUPLE_GAP + 1;
      let startX, fromMiddle = false;
      if (isCouple) {
        startX = (middle(sorted[0]) + middle(sorted[1])) / 2;
        fromMiddle = true;
      } else {
        // Föräldrarna står inte ihop: börja under den som har minst andra partner.
        const parent = parents.slice().sort((a, b) => tree.partners(a).length - tree.partners(b).length)[0];
        startX = middle(parent);
      }
      const kidXs = kids.map(middle);
      routes.push({
        parents, kids: baseOrder(tree, kids), row, direct, startX, fromMiddle,
        x1: Math.min(startX, ...kidXs), x2: Math.max(startX, ...kidXs), kidXs,
      });
    }

    // Höjden för varje linje, rad för rad.
    const gens = [...new Set(members.map(i => gen[i]))].sort((a, b) => a - b);
    const tracks = new Map();
    for (const row of gens) {
      const list = routes.filter(r => r.direct && r.row === row);
      tracks.set(row, this.assignTracks(list));
    }
    const rowTop = {}, gapBelow = {};
    let y = 0;
    gens.forEach((row, i) => {
      rowTop[row] = y;
      gapBelow[row] = Math.max(GENERATION_GAP, 2 * LINE_MARGIN + (tracks.get(row) - 1) * LINE_SPACING);
      if (i < gens.length - 1) y += CARD_HEIGHT + gapBelow[row];
    });
    for (const r of routes) {
      const top = rowTop[r.row], count = tracks.get(r.row);
      r.barY = r.direct
        ? top + CARD_HEIGHT + (gapBelow[r.row] - (count - 1) * LINE_SPACING) / 2 + r.track * LINE_SPACING
        : top + CARD_HEIGHT;
      r.startY = top + (r.fromMiddle ? CARD_HEIGHT / 2 : CARD_HEIGHT);
    }

    // Färger: linjer som ligger nära varandra får olika färg.
    for (const row of gens) {
      routes.filter(r => r.row === row).sort((a, b) => a.x1 - b.x1).forEach((r, i) => r.color = (((i + row * 3) % LINE_COLORS) + LINE_COLORS) % LINE_COLORS);
    }
    return { routes, rowTop, height: y + CARD_HEIGHT };
  }

  /**
   * Ger varje linje i en rad en höjd (track, 0 är högst upp). Linjer som överlappar i sidled får olika höjd.
   * Ordningen uppifrån och ner väljs så att lodräta linjer från andra familjer korsar så få som möjligt.
   * Returnerar antalet höjder som behövs.
   */
  assignTracks(routes) {
    const near = LINE_SPACING + 1e-6;   // även linjer som är precis så här långt ifrån varandra räknas som nära
    const overlaps = (a, b) => a.x1 <= b.x2 + near && b.x1 <= a.x2 + near;
    const inside = (value, r) => value > r.x1 + 1 && value < r.x2 - 1;
    // Korsningar om a ligger ovanför b: b:s linje från föräldrarna går ner genom a, och a:s linjer till barnen går ner genom b.
    const cost = (a, b) => (inside(b.startX, a) ? 1 : 0) + a.kidXs.filter(k => inside(k, b)).length;

    const order = [];
    for (const route of routes.slice().sort((a, b) => (b.x2 - b.x1) - (a.x2 - a.x1))) {
      let best = 0, bestCost = Infinity;
      for (let at = 0; at <= order.length; at++) {
        let total = 0;
        order.forEach((other, i) => {
          if (overlaps(route, other)) total += i < at ? cost(other, route) : cost(route, other);
        });
        if (total < bestCost) { best = at; bestCost = total; }
      }
      order.splice(best, 0, route);
    }
    let count = 1;
    order.forEach((route, i) => {
      route.track = 0;
      for (const other of order.slice(0, i)) if (overlaps(route, other)) route.track = Math.max(route.track, other.track + 1);
      count = Math.max(count, route.track + 1);
    });
    return count;
  }
}
