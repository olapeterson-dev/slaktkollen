// Bestämmer ordningen från vänster till höger på varje rad i trädet. Var korten hamnar i sidled
// räknas ut senare (LayoutSolver.js), men ordningen avgör hur trädet ser ut.
//
// Trädet byggs av block, ett per gren, som läggs bredvid varandra. Ett block är bara en lista
// med personer per rad, och två block bredvid varandra blir raderna efter varandra (hcat).
//  - En persons gren: personen, partner och alla barn och barnbarn under dem.
//  - En familj: föräldrarna ovanför och syskonen under, där varje syskon har sin gren.
//  - Kommer man till en familj underifrån, från ett barn, står barnet ytterst bland syskonen,
//    på den sida där barnets partner står. Syskonen med egna familjer skjuts utåt, bort från det.
//    Så går en gemensam gren rakt ner mellan två släkter som är ingifta i varandra.
//
// Några val går att göra åt båda hållen, t.ex. vilken förälder som står till vänster.
// Varje sådant val har en nyckel, och Layout provar att vända på dem för att få färre korsningar.

import { yr } from './utils.js';

const opposite = side => side === 'left' ? 'right' : 'left';

/** Ett block: personerna per rad (generation → id:n från vänster till höger). */
const emptyBlock = () => ({ rows: new Map(), lineage: false, pull: null, displaced: null });

/** Blocken bredvid varandra, i den ordning de anges. */
function hcat(...blocks) {
  const result = emptyBlock();
  for (const block of blocks) {
    if (!block) continue;
    for (const [row, ids] of block.rows) {
      if (!result.rows.has(row)) result.rows.set(row, []);
      result.rows.get(row).push(...ids);
    }
  }
  return result;
}

/** Bara raderna som pick väljer ut. */
function only(block, pick) {
  const result = emptyBlock();
  if (!block) return result;
  for (const [row, ids] of block.rows) if (pick(row)) result.rows.set(row, ids.slice());
  return result;
}

/**
 * Samlar personerna i familjer: föräldrar och deras gemensamma barn. Ett par utan barn är också
 * en familj. Syskon som är kopplade direkt, utan föräldrar i trädet, hamnar i samma familj.
 * Ger { list, birth: id → familjen där personen är barn, own: id → familjerna där personen är förälder }.
 */
export function buildFamilies(tree, members) {
  const inTree = new Set(members), byKey = new Map(), birth = {}, own = {};
  const family = parents => {
    const key = parents.slice().sort().join('|');
    if (!byKey.has(key)) {
      const created = { key, parents: parents.slice(), kids: [] };
      byKey.set(key, created);
      parents.forEach(p => (own[p] ||= []).push(created));
    }
    return byKey.get(key);
  };

  for (const id of members) {
    const parents = tree.parents(id).map(p => p.id).filter(p => inTree.has(p));
    if (!parents.length) continue;
    birth[id] = family(parents);
    birth[id].kids.push(id);
  }
  for (const id of members) {
    for (const p of tree.partners(id)) if (inTree.has(p.id)) family([id, p.id]);
  }

  // Direkt kopplade syskon: följ med syskonet till dess familj, eller bilda en egen grupp.
  for (const id of members) {
    if (birth[id]) continue;
    const sibling = tree.linkedSiblings(id).map(s => s.id).find(s => inTree.has(s) && birth[s]);
    if (sibling) {
      birth[id] = birth[sibling];
      birth[id].kids.push(id);
    }
  }
  for (const id of members) {
    if (birth[id] || !tree.linkedSiblings(id).length) continue;
    const group = [id], queue = [id];
    while (queue.length) {
      for (const s of tree.linkedSiblings(queue.shift())) {
        if (inTree.has(s.id) && !birth[s.id] && !group.includes(s.id)) { group.push(s.id); queue.push(s.id); }
      }
    }
    if (group.length < 2) continue;
    const created = { key: 'syskon:' + id, parents: [], kids: group };
    byKey.set(created.key, created);
    group.forEach(g => birth[g] = created);
  }
  return { list: [...byKey.values()], birth, own };
}

/**
 * Syskonens grundordning: som de lades till, men de med känt födelseår i åldersordning.
 * Användarens egen ordning (ord, från Flytta vänster/höger) går före.
 */
export function baseOrder(tree, ids) {
  const person = id => tree.person(id);
  const list = ids.slice().sort((a, b) => (person(a).created || 0) - (person(b).created || 0));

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

export class Orderer {
  /**
   * @param families från buildFamilies
   * @param gen      id → generation
   * @param flips    nyckel → sant för de val som ska göras åt andra hållet än vanligt
   */
  constructor(tree, families, gen, flips) {
    this.tree = tree;
    this.families = families;
    this.gen = gen;
    this.flips = flips;
    this.keys = new Set();   // valen som fanns med den här gången
  }

  /** Ordningen på varje rad: generation → id:n. Börjar i start, och tar sedan med resten. */
  run(start, members) {
    this.placed = new Set();
    this.used = new Set();   // familjer som redan har lagts ut
    let block = this.person(start, null, null, null);
    for (const id of members) if (!this.placed.has(id)) block = hcat(block, this.person(id, null, null, null));
    return block.rows;
  }

  flipped(key) {
    this.keys.add(key);
    return !!this.flips[key];
  }

  /**
   * En person med sin gren, och med släkten ovanför om den inte redan är utlagd.
   * from:   familjen vi kom ifrån
   * face:   'left' eller 'right' om personen ska stå ytterst åt det hållet på sin rad (mot sin partner)
   * prefer: åt vilket håll en partner från en annan släkt helst ska stå
   */
  person(id, from, face, prefer) {
    this.placed.add(id);
    const own = this.own(id, from, face, prefer);
    const birth = this.families.birth[id];
    if (birth && birth !== from && !this.used.has(birth.key)) return this.family(birth, id, own, face);
    return own;
  }

  /** Personen, partnerna bredvid och barnen under dem. */
  own(id, from, face, prefer) {
    const row = this.gen[id];
    const families = (this.families.own[id] || []).filter(f => f !== from && !this.used.has(f.key));
    families.forEach(f => this.used.add(f.key));

    const withPartner = [], alone = [];
    for (const f of families) {
      const others = f.parents.filter(p => p !== id && !this.placed.has(p));
      others.forEach(p => this.placed.add(p));
      (others.length ? withPartner : alone).push({ f, others });
    }

    // Åt vilket håll varje partner står. Står personen ytterst åt ena hållet måste partnerna stå åt det andra.
    let first = prefer || 'right';
    if (this.flipped('sida:' + id)) first = opposite(first);
    const sides = withPartner.map((_, i) => face ? opposite(face) : i % 2 ? opposite(first) : first);

    const left = [], right = [];
    let pull = null;
    withPartner.forEach(({ f, others }, i) => {
      const side = sides[i];
      const partners = others.map(p => this.person(p, f, opposite(side), null));
      if (!pull && partners.some(b => b.lineage)) pull = side;
      const entry = { partner: hcat(...(side === 'right' ? partners : partners.reverse())), kids: this.kids(f) };
      (side === 'right' ? right : left).push(entry);
    });
    const ownKids = hcat(...alone.map(({ f }) => this.kids(f)));

    // Rader ovanför och på personens rad: partnernas block, med personen mellan dem.
    // Rader nedanför: barnen under paren, och partnernas egna grenar längst ut.
    const outerLeft = left.slice().reverse();
    const me = emptyBlock();
    me.rows.set(row, [id]);
    const above = hcat(...outerLeft.map(e => only(e.partner, r => r <= row)), me, ...right.map(e => only(e.partner, r => r <= row)));
    const below = hcat(
      ...outerLeft.flatMap(e => [only(e.partner, r => r > row), e.kids]),
      ownKids,
      ...right.flatMap(e => [e.kids, only(e.partner, r => r > row)]),
    );
    const block = hcat(above, below);
    block.pull = pull;
    return block;
  }

  /** Barnen i en familj som vi kom till från en förälder. */
  kids(f) {
    const kids = baseOrder(this.tree, f.kids.filter(k => !this.placed.has(k)));
    kids.forEach(k => this.placed.add(k));
    return this.siblings(f, kids, null, null, null);
  }

  /**
   * Syskonen bredvid varandra, var och en med sin gren. slot är barnet vi kom ifrån (dess block är
   * slotBlock) och face åt vilket håll det ska stå ytterst.
   */
  siblings(f, kids, slot, slotBlock, face) {
    const outward = face ? opposite(face) : null;
    const items = kids.map(k => ({ id: k, block: k === slot ? slotBlock : this.person(k, f, null, outward), slot: k === slot }));
    const hasBranch = item => [...item.block.rows.keys()].some(r => r > this.gen[item.id]);
    const userOrdered = kids.some(k => this.tree.person(k).ord != null);

    let order = items;
    if (!userOrdered) {
      if (face) {
        // Syskon utan egna familjer närmast, de med familjer längre ut.
        const others = items.filter(i => !i.slot), slotItem = items.find(i => i.slot);
        const near = others.filter(i => !hasBranch(i)), far = others.filter(hasBranch);
        order = face === 'right' ? [...far, ...near, slotItem] : [slotItem, ...near, ...far];
      }
      // Ett syskon med partner från en annan släkt står ytterst, på den sida där partnern står.
      const fixed = i => i.slot && face;
      const toLeft = order.filter(i => !fixed(i) && i.block.pull === 'left');
      const toRight = order.filter(i => !fixed(i) && i.block.pull === 'right');
      const middle = order.filter(i => !toLeft.includes(i) && !toRight.includes(i));
      order = [...toLeft, ...middle, ...toRight];
    }
    // Barnet vi kom ifrån står alltid ytterst, bredvid sin partner, även när användaren har ordnat syskonen själv.
    if (face === 'left') order = [...order.filter(i => i.slot), ...order.filter(i => !i.slot)];
    if (face === 'right') order = [...order.filter(i => !i.slot), ...order.filter(i => i.slot)];
    const result = hcat(...order.map(i => i.block));
    // Syskonens svärföräldrar och deras släkt står på raderna ovanför syskonen. De ska stå längst ut,
    // på den sida där syskonets partner står, så att de inte hamnar mellan föräldrarna.
    const row = this.gen[kids[0]];
    const upper = (item, k) => item.block.pull ? item.block.pull === 'left' : k < order.length / 2;
    result.upperLeft = hcat(...order.filter(upper).map(i => only(i.block, r => r < row)));
    result.upperRight = hcat(...order.filter((i, k) => !upper(i, k)).map(i => only(i.block, r => r < row)));
    return result;
  }

  /** En familj som vi kom till underifrån, från barnet slot: föräldrarna och deras släkt ovanför syskonen. */
  family(f, slot, slotBlock, face) {
    this.used.add(f.key);
    const kids = baseOrder(this.tree, f.kids.filter(k => k === slot || !this.placed.has(k)));
    kids.forEach(k => this.placed.add(k));
    let parents = f.parents.filter(p => !this.placed.has(p));
    parents.forEach(p => this.placed.add(p));

    const siblings = this.siblings(f, kids, slot, slotBlock, face);
    const kidRow = this.gen[slot];

    if (parents.length === 2) {
      const [a, b] = parents, sex = id => this.tree.sex(id);
      // Vanligtvis mannen till vänster. Flippen byter plats på föräldrarna.
      if (sex(a) === 'f' || sex(b) === 'm') parents = [b, a];
      if (this.flipped('familj:' + f.key)) parents.reverse();
    }

    let blocks, kidsAt;
    if (parents.length === 1) {
      // En förälder: barnen till höger om förälderns släkt, eller till vänster.
      const side = this.flipped('ensam:' + f.key) ? 'left' : 'right';
      blocks = [this.person(parents[0], f, side, null)];
      kidsAt = side === 'right' ? 1 : 0;
    } else {
      blocks = parents.map((p, i) => this.person(p, f, i === 0 ? 'right' : i === parents.length - 1 ? 'left' : null, null));
      kidsAt = Math.min(1, blocks.length);
    }

    const around = list => [...blocks.slice(0, kidsAt), ...list, ...blocks.slice(kidsAt)];
    const result = hcat(
      only(hcat(siblings.upperLeft, ...blocks, siblings.upperRight), r => r < kidRow),
      // På barnets rad ska barnet stå ytterst åt face-hållet. Kusinerna får stå på andra sidan.
      ...(face === 'left' ? [siblings, ...blocks] : face === 'right' ? [...blocks, siblings] : around([siblings]))
        .map(b => only(b, r => r === kidRow)),
      ...around([only(siblings, r => r >= kidRow)]).map(b => only(b, r => r > kidRow)),
    );
    // Kusinerna som hade stått på face-sidan om barnet, om det hade fått stå fritt. Den som anropar
    // kan flytta dem till andra sidan om barnets partner, närmare sina egna föräldrar.
    const moved = face === 'left' ? blocks.slice(0, kidsAt) : face === 'right' ? blocks.slice(kidsAt) : [];
    const ids = moved.flatMap(b => b.rows.get(kidRow) || []);
    if (ids.length) result.displaced = { row: kidRow, side: face, ids };

    // Mina föräldrars kusiner, som behövde flytta undan på sina rader: ställ dem på andra sidan om
    // den andra föräldern i stället. Förälder 1 står till vänster med ansiktet åt höger, förälder 2 tvärtom.
    if (parents.length === 2 && !this.flipped('kusiner:' + f.key)) {
      const [first, second] = blocks;
      for (const [block, side] of [[second, 'left'], [first, 'right']]) {
        const d = block.displaced;
        if (!d || d.side !== side || !result.rows.has(d.row)) continue;
        const row = result.rows.get(d.row).filter(id => !d.ids.includes(id));
        result.rows.set(d.row, side === 'left' ? [...d.ids, ...row] : [...row, ...d.ids]);
      }
    }
    result.lineage = true;
    result.pull = slotBlock.pull;
    return result;
  }
}

/**
 * Ungefär hur många linjer som korsar varandra med den här ordningen. Räknar par av linjer
 * från förälder till barn, i olika familjer, som byter ordning mellan två rader.
 * Partner som inte står intill varandra räknas också, som ett större fel.
 */
export function countCrossings(tree, rows, gen) {
  const index = {};
  for (const ids of rows.values()) ids.forEach((id, i) => index[id] = i);
  const edges = new Map();   // föräldrarnas rad → [{ family, from, to }]
  let penalty = 0;
  for (const ids of rows.values()) {
    for (const id of ids) {
      const parents = tree.parents(id).map(p => p.id).filter(p => p in index);
      if (!parents.length || parents.some(p => gen[p] !== gen[id] - 1)) continue;
      const from = parents.reduce((sum, p) => sum + index[p], 0) / parents.length;
      const row = gen[id] - 1;
      if (!edges.has(row)) edges.set(row, []);
      edges.get(row).push({ family: parents.slice().sort().join('|'), from, to: index[id] });
      if (parents.length === 2 && Math.abs(index[parents[0]] - index[parents[1]]) > 1) penalty += 3;
    }
    for (const id of ids) {
      for (const p of tree.partners(id)) {
        if (p.id > id && p.id in index && gen[p.id] === gen[id] && Math.abs(index[p.id] - index[id]) > 1) penalty += 3;
      }
    }
  }
  let crossings = 0;
  for (const list of edges.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.family !== b.family && (a.from - b.from) * (a.to - b.to) < 0) crossings++;
      }
    }
  }
  return crossings + penalty;
}
