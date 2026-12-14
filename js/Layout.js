// Beräknar var varje persons kort ska stå i trädet.
//
// Så här går det till:
//  1. Personer som hänger ihop får en generation var: föräldrar raden ovanför, barn raden under.
//  2. Varje rad delas in i syskongrupper, och grupper som är ihopgifta bildar kedjor (rowTopology).
//  3. Raderna placeras om och om igen, uppifrån och ner och sedan nerifrån och upp, så att
//     barn hamnar under sina föräldrar och föräldrar ovanför sina barn (placeRow).
//
// Stegens ordning och alla avstånd påverkar resultatet. Ändra försiktigt och kör testerna.

import { yr } from './utils.js';

// Alla mått är i pixlar vid 100 % zoom.
export const CARD_WIDTH = 170;
export const CARD_HEIGHT = 86;
export const COUPLE_GAP = 72;    // mellan två partner
export const MARGIN_X = 900;     // tom yta runt trädet, så att det går att dra åt alla håll
export const MARGIN_Y = 500;
const SIBLING_GAP = 40;          // mellan andra kort i samma block
const BLOCK_GAP = 60;            // mellan block på samma rad
const FAMILY_GAP = 120;          // mellan släkter som inte hänger ihop
const ROW_HEIGHT = CARD_HEIGHT + 92;

/** Medelvärde, eller null för en tom lista. */
const avg = list => list.length ? list.reduce((sum, v) => sum + v, 0) / list.length : null;
/** Samma nyckel oavsett vilken ordning personerna anges i. */
const pairKey = (a, b) => [a, b].sort().join('|');

export class Layout {
  constructor(tree) {
    this.tree = tree;
    this.pos = {};   // id → { x, y } för kortets övre vänstra hörn
  }

  /**
   * Räknar ut this.pos för alla personer. Returnerar trädets mått: W och H med marginaler,
   * cw och ch utan marginaler, och gens som är antalet generationer.
   */
  compute() {
    const { tree } = this;
    tree.reindex();
    this.pos = {};
    const ids = Object.values(tree.persons).sort((a, b) => (a.created || 0) - (b.created || 0)).map(p => p.id);
    const home = tree.home();
    const seen = new Set();
    let offset = 0, maxH = 0, maxGen = 0;

    // Varje varv placerar en släkt som hänger ihop. "Jag" och min släkt kommer först.
    for (const start of home ? [home, ...ids] : ids) {
      if (seen.has(start)) continue;
      const family = this.collectFamily(start, seen);
      const { members, gen, gens, cx } = family;
      maxGen = Math.max(maxGen, gens.length);
      this.placeFamily(family);

      const minX = Math.min(...members.map(i => cx[i] - CARD_WIDTH / 2));
      const maxX = Math.max(...members.map(i => cx[i] + CARD_WIDTH / 2));
      for (const i of members) {
        this.pos[i] = {
          x: cx[i] - CARD_WIDTH / 2 - minX + offset + MARGIN_X,
          y: (gen[i] - gens[0]) * ROW_HEIGHT + MARGIN_Y,
        };
      }
      offset += maxX - minX + FAMILY_GAP;
      maxH = Math.max(maxH, (gens.length - 1) * ROW_HEIGHT + CARD_HEIGHT);
    }

    const empty = !Object.keys(this.pos).length;
    return {
      W: empty ? 0 : offset - FAMILY_GAP + 2 * MARGIN_X,
      H: empty ? 0 : maxH + 2 * MARGIN_Y,
      cw: Math.max(0, offset - FAMILY_GAP),
      ch: maxH,
      gens: maxGen,
    };
  }

  /**
   * Hittar alla som hänger ihop med start och ger dem en generation.
   * gen: id → generation, gens: generationerna uppifrån och ner, rows: personerna per generation,
   * cx: id → kortets mitt i x-led (fylls i av placeRow).
   */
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
    const gens = [...new Set(members.map(i => gen[i]))].sort((a, b) => a - b);
    const rows = gens.map(G => members.filter(i => gen[i] === G));
    const topology = rows.map(row => this.rowTopology(row, gen));
    return { members, gen, gens, rows, topology, cx: {} };
  }

  /** Placerar alla rader, flera gånger om, så att varje rad rättar sig efter raderna intill. */
  placeFamily(family) {
    const { tree } = this, { gen, gens, rows, cx } = family;
    const centerOf = (relatives, generation) =>
      avg(relatives.filter(p => gen[p.id] === generation && cx[p.id] != null).map(p => cx[p.id]));
    const overParents = (row, i) => centerOf(tree.parents(i), gens[row] - 1);
    const overChildren = (row, i) => centerOf(tree.children(i), gens[row] + 1);

    const down = () => {
      for (let row = 1; row < rows.length; row++) {
        this.placeRow(family, row, i => overParents(row, i) ?? overChildren(row, i));
      }
    };
    const up = () => {
      for (let row = rows.length - 2; row >= 0; row--) {
        this.placeRow(family, row, i => overChildren(row, i) ?? overParents(row, i));
      }
    };

    rows.forEach((_, row) => this.placeRow(family, row, () => null));
    for (let round = 0; round < 5; round++) {
      down();
      up();
    }
  }

  /**
   * Syskonens grundordning: som de lades till, men de med känt födelseår i åldersordning.
   * Användarens egen ordning (ord, från Flytta vänster/höger) går före.
   */
  baseOrder(members) {
    const person = id => this.tree.person(id);
    const list = members.slice().sort((a, b) => (person(a).created || 0) - (person(b).created || 0));

    // Sortera bara de platser där födelseåret är känt. Övriga står kvar.
    const places = list.map((id, i) => yr(person(id).birth) ? i : -1).filter(i => i >= 0);
    const byAge = places.map(i => list[i]).sort((a, b) => +yr(person(a).birth) - +yr(person(b).birth));
    places.forEach((place, k) => list[place] = byAge[k]);

    if (list.some(id => person(id).ord != null)) {
      const key = new Map(list.map((id, i) => [id, person(id).ord != null ? +person(id).ord : i * 10]));
      list.sort((a, b) => key.get(a) - key.get(b));
    }
    return list;
  }

  /**
   * Delar in en rad i syskongrupper och ser hur grupperna är ihopgifta. Returnerar
   *  chains:  listor av grupper som ska stå intill varandra,
   *  links:   grupp → [{ to, a, b }], där a i gruppen hör ihop med b i gruppen to,
   *  couples: nycklar (pairKey) för alla par på raden.
   * En grupp är { m: syskonen, att: { syskon: [ingifta partner] } }.
   */
  rowTopology(row, gen) {
    const { tree } = this, inRow = new Set(row);

    // 1. Slå ihop personer som delar förälder eller är kopplade som syskon (union-find).
    const root = {};
    row.forEach(i => root[i] = i);
    const find = i => root[i] === i ? i : (root[i] = find(root[i]));
    const union = (a, b) => { a = find(a); b = find(b); if (a !== b) root[b] = a; };
    const byParent = {};
    for (const i of row) for (const p of tree.parents(i)) (byParent[p.id] ||= []).push(i);
    for (const kids of Object.values(byParent)) for (const kid of kids.slice(1)) union(kids[0], kid);
    for (const i of row) for (const s of tree.linkedSiblings(i)) if (inRow.has(s.id)) union(i, s.id);

    const membersOf = {};
    for (const i of row) (membersOf[find(i)] ||= []).push(i);
    let groups = Object.values(membersOf).map(m => ({ m, att: {} }));
    const groupOf = {};
    groups.forEach(group => group.m.forEach(i => groupOf[i] = group));

    // 2. Hitta alla par: partner, och föräldrar som har barn ihop.
    const pairs = [], couples = new Set();
    const addPair = (a, b) => {
      if (!inRow.has(a) || !inRow.has(b) || a === b) return;
      const key = pairKey(a, b);
      if (couples.has(key)) return;
      couples.add(key);
      pairs.push([a, b]);
    };
    for (const i of row) {
      for (const p of tree.partners(i)) addPair(i, p.id);
      for (const c of tree.children(i)) for (const p of tree.parents(c.id)) addPair(i, p.id);
    }

    // 3. En ensam person med en enda partner hängs på partnerns grupp (absorbed).
    const hasParentsAbove = i => tree.parents(i).some(p => gen[p.id] === gen[i] - 1);
    let changed = true;
    while (changed) {
      changed = false;
      for (const group of groups) {
        if (group.absorbed || group.m.length !== 1 || Object.keys(group.att).length) continue;
        const single = group.m[0];
        const others = [...new Set(pairs.filter(pair => pair.includes(single)).map(([a, b]) => a === single ? b : a))]
          .filter(o => groupOf[o] !== group);
        if (others.length !== 1) continue;
        const other = others[0], target = groupOf[other];
        if (target.absorbed) continue;
        // Två ensamma: den som har föräldrar ovanför behåller sin plats, annars mannen.
        if (target.m.length === 1 && (hasParentsAbove(single) ||
          (!hasParentsAbove(other) && tree.sex(single) === 'm' && tree.sex(other) !== 'm'))) continue;
        (target.att[other] ||= []).push(single);
        group.absorbed = true;
        groupOf[single] = target;
        changed = true;
      }
    }
    groups = groups.filter(group => !group.absorbed);

    // 4. Länka grupper som är ihopgifta med varandra.
    const links = new Map(groups.map(group => [group, []]));
    for (const [a, b] of pairs) {
      const A = groupOf[a], B = groupOf[b];
      if (A !== B && links.has(A) && links.has(B) && A.m.includes(a) && B.m.includes(b)) {
        links.get(A).push({ to: B, a, b });
        links.get(B).push({ to: A, a: b, b: a });
      }
    }

    // 5. Gör en kedja av varje uppsättning länkade grupper. Börja i en ände, där det finns minst länkar.
    const chains = [], visited = new Set();
    const degree = group => new Set(links.get(group).map(e => e.to)).size;
    for (const first of groups) {
      if (visited.has(first)) continue;
      const linked = [], stack = [first];
      visited.add(first);
      while (stack.length) {
        const group = stack.pop();
        linked.push(group);
        for (const e of links.get(group)) if (!visited.has(e.to)) { visited.add(e.to); stack.push(e.to); }
      }
      let current = linked.reduce((best, group) => degree(group) < degree(best) ? group : best, linked[0]);
      const chain = [current], used = new Set([current]);
      while (chain.length < linked.length) {
        current = links.get(current).map(e => e.to).find(t => !used.has(t)) || linked.find(t => !used.has(t));
        chain.push(current);
        used.add(current);
      }
      chains.push(chain);
    }
    return { chains, links, couples };
  }

  /**
   * Placerar en rad, dvs. fyller i cx för alla på raden.
   * want(id) är var personens mitt helst ska hamna, eller null om det inte spelar någon roll.
   */
  placeRow(family, row, want) {
    const { cx } = family;
    const blocks = family.topology[row].chains.map((chain, i) => this.buildBlock(family, row, chain, i, want));
    blocks.sort((a, b) => a.key - b.key);

    // Alla kort på raden från vänster, med avstånd till kortet före och önskad vänsterkant.
    const cards = [];
    blocks.forEach((block, nr) => block.items.forEach((id, i) => {
      const center = want(id);
      cards.push({
        id,
        gap: i ? block.rel[i] - block.rel[i - 1] - CARD_WIDTH : (nr ? BLOCK_GAP : 0),
        left: center == null ? null : center - CARD_WIDTH / 2,
      });
    }));

    // Par sitter ihop i klungor. En klunga står där dess kort i medeltal vill stå (sum / n).
    // Krockar den med klungan till vänster slås de ihop och får en gemensam plats.
    const clusters = [];
    for (const card of cards) {
      const previous = clusters[clusters.length - 1];
      if (previous && card.gap === COUPLE_GAP) {
        const offset = previous.width + COUPLE_GAP;
        previous.ids.push(card.id);
        previous.offsets.push(offset);
        previous.width = offset + CARD_WIDTH;
        if (card.left != null) { previous.sum += card.left - offset; previous.n++; }
        if (previous.n) previous.x = previous.sum / previous.n;
      } else {
        const cluster = {
          ids: [card.id], offsets: [0], width: CARD_WIDTH, gap: card.gap,
          sum: card.left != null ? card.left : 0, n: card.left != null ? 1 : 0,
        };
        if (cluster.n) cluster.x = cluster.sum / cluster.n;
        else cluster.x = previous ? previous.x + previous.width + cluster.gap : 0;
        clusters.push(cluster);
      }
      while (clusters.length > 1) {
        const a = clusters[clusters.length - 2], b = clusters[clusters.length - 1];
        if (b.x >= a.x + a.width + b.gap) break;
        const offset = a.width + b.gap;
        b.ids.forEach((id, k) => { a.ids.push(id); a.offsets.push(offset + b.offsets[k]); });
        a.sum += b.sum - offset * b.n;
        a.n += b.n;
        a.width = offset + b.width;
        if (a.n) a.x = a.sum / a.n;
        clusters.pop();
      }
    }
    for (const c of clusters) c.ids.forEach((id, k) => cx[id] = c.x + c.offsets[k] + CARD_WIDTH / 2);
  }

  /**
   * Gör ett block av en kedja: korten i ordning (items), deras plats i blocket (rel)
   * och ett värde att sortera blocken på raden efter (key).
   */
  buildBlock(family, row, chain, index, want) {
    const { cx } = family, { links, couples } = family.topology[row];
    const wantedCenter = group => avg(group.m.map(want).filter(v => v != null));

    let groups = chain.slice();
    if (groups.length > 1) {
      const first = wantedCenter(groups[0]), last = wantedCenter(groups[groups.length - 1]);
      if (first != null && last != null && first > last) groups.reverse();
    }

    const items = [];
    groups.forEach((group, k) => {
      // Personen i gruppen som hör ihop med gruppen till vänster respektive höger.
      const linkTo = other => other ? (links.get(group).find(e => e.to === other) || {}).a : null;
      const left = linkTo(groups[k - 1]), right = linkTo(groups[k + 1]);
      const members = this.orderMembers(family, row, group, left, right);

      members.forEach((id, j) => {
        const attached = this.baseOrder(group.att[id] || []);
        let before = [], after = [];
        if (id === right && id !== left) before = attached;
        else if (id === left) after = attached;
        else if (attached.length > 1) attached.forEach((x, n) => (n % 2 ? before : after).push(x));
        else if (j === 0 && members.length > 1) before = attached;
        else after = attached;
        items.push(...before.slice().reverse(), id, ...after);
      });
    });

    const rel = [];
    let x = 0;
    items.forEach((id, i) => {
      if (i) x += CARD_WIDTH + (couples.has(pairKey(items[i - 1], id)) ? COUPLE_GAP : SIBLING_GAP);
      rel.push(x);
    });
    const relOf = new Map(items.map((id, i) => [id, rel[i]]));

    // Hur långt blocket behöver flyttas för att grupperna ska hamna där de vill.
    const shifts = groups.map(group => {
      const wanted = wantedCenter(group);
      return wanted == null ? null : wanted - avg(group.m.map(i => relOf.get(i) + CARD_WIDTH / 2));
    }).filter(v => v != null);

    let key;
    if (shifts.length) key = avg(shifts) + (x + CARD_WIDTH) / 2;
    else if (items.every(i => cx[i] != null)) key = avg(items.map(i => cx[i]));
    else key = index * 10000;
    return { items, rel, key };
  }

  /**
   * Ordningen inom en syskongrupp. left och right är personerna som är gifta med gruppen
   * till vänster respektive höger. De ska stå ytterst på sin sida.
   */
  orderMembers(family, row, group, left, right) {
    const { tree } = this, { cx, gen, gens, rows } = family;
    const parentsKey = i => tree.parents(i).map(p => p.id).sort().join('|');
    const centerOf = relatives => avg(relatives.filter(p => cx[p.id] != null).map(p => cx[p.id]));
    const userOrdered = group.m.some(i => tree.person(i).ord != null);

    // Helsyskon hålls ihop. Halvsyskon får egna undergrupper, ordnade efter föräldrarnas plats.
    const byParents = new Map();
    for (const i of this.baseOrder(group.m)) {
      const key = parentsKey(i);
      if (!byParents.has(key)) byParents.set(key, []);
      byParents.get(key).push(i);
    }
    const subgroups = [...byParents.values()];
    if (!userOrdered) {
      subgroups.sort((a, b) => (centerOf(tree.parents(a[0])) ?? 0) - (centerOf(tree.parents(b[0])) ?? 0));
    }
    if (left) {
      const k = subgroups.findIndex(s => s.includes(left));
      if (k > 0) subgroups.unshift(...subgroups.splice(k, 1));
    }
    if (right && right !== left) {
      const k = subgroups.findIndex(s => s.includes(right));
      if (k >= 0 && k < subgroups.length - 1 && !(left && subgroups[k].includes(left))) {
        subgroups.push(...subgroups.splice(k, 1));
      }
    }

    let members = [];
    for (const subgroup of subgroups) {
      members.push(...(!userOrdered && row < rows.length - 1 ? orderByChildren(subgroup) : subgroup));
    }

    // Syskon med barn flyttas utåt, åt det håll där barnen står.
    function orderByChildren(subgroup) {
      const childCenter = i => centerOf(tree.children(i).filter(c => gen[c.id] === gens[row] + 1));
      const withChildren = subgroup.filter(i => childCenter(i) != null);
      if (!withChildren.length) return subgroup;
      const middle = avg(subgroup.filter(i => cx[i] != null).map(i => cx[i]));
      if (middle == null) return subgroup;
      const byCenter = (a, b) => childCenter(a) - childCenter(b);
      return [
        ...withChildren.filter(i => childCenter(i) < middle).sort(byCenter),
        ...subgroup.filter(i => !withChildren.includes(i)),
        ...withChildren.filter(i => childCenter(i) >= middle).sort(byCenter),
      ];
    }

    if (left) members = [left, ...members.filter(x => x !== left)];
    if (right && right !== left) members = [...members.filter(x => x !== right), right];

    // I en fri ände: ställ ett syskon med ingift partner ytterst, så att partnern inte hamnar mellan syskonen.
    const hasAttached = x => (group.att[x] || []).length;
    if (!left) {
      const key = parentsKey(members[0]);
      const outer = members.find(x => x !== left && x !== right && parentsKey(x) === key && hasAttached(x));
      if (outer) members = [outer, ...members.filter(x => x !== outer)];
    }
    if (!right) {
      const key = parentsKey(members[members.length - 1]);
      const outer = members.filter(x => x !== members[0] && x !== left && parentsKey(x) === key && hasAttached(x)).pop();
      if (outer) members = [...members.filter(x => x !== outer), outer];
    }
    return members;
  }
}
