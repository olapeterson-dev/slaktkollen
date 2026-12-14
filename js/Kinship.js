// Räknar ut hur två personer är släkt och vad det heter: farmor, kusin, svåger …

import { gen } from './utils.js';
import { isBloodSibling } from './FamilyTree.js';

const COUSINS = { 2: 'kusin', 3: 'tremänning', 4: 'fyrmänning', 5: 'femmänning', 6: 'sexmänning' };
/** Ordet för släktingar i samma led, där n är antalet steg upp till den gemensamma förfadern. */
const cousin = n => COUSINS[n] || n + '-männing';

/** Vad min partners släkting är för mig. */
const PARTNERS_RELATIVE = {
  far: 'svärfar', mor: 'svärmor', förälder: 'svärförälder',
  bror: 'svåger', syster: 'svägerska', syskon: 'svåger/svägerska',
  son: 'styvson', dotter: 'styvdotter', barn: 'styvbarn',
};

/** Första delen av ordet, t.ex. "styv" för "styvsyskon". */
export const prefixOf = label => ['adoptiv', 'styv', 'foster', 'halv'].find(p => (label || '').toLowerCase().startsWith(p)) || '';

export class Kinship {
  constructor(tree) {
    this.tree = tree;
  }

  /* ---------- ord för en person ---------- */

  /** Väljer ord efter personens kön. */
  bySex(id, male, female, other) {
    const sex = this.tree.sex(id);
    return sex === 'm' ? male : sex === 'f' ? female : other;
  }
  parentWord(id) { return this.bySex(id, 'far', 'mor', 'förälder'); }
  childWord(id) { return this.bySex(id, 'son', 'dotter', 'barn'); }
  siblingWord(id) { return this.bySex(id, 'bror', 'syster', 'syskon'); }

  /** Ordet för en partner, t.ex. make, sambo eller före detta maka. */
  partnerWord(rel, id) {
    const label = (rel.label || '').toLowerCase();
    if (label === 'gift') return this.bySex(id, 'make', 'maka', 'make/maka');
    if (label === 'skild') return 'före detta ' + this.bySex(id, 'make', 'maka', 'partner');
    if (label === 'förlovad') return this.bySex(id, 'fästman', 'fästmö', 'förlovad');
    return label || 'partner';
  }

  /* ---------- ord för flera led ---------- */

  /** Ord för en förfader. ids är vägen uppåt, t.ex. [far, hans mor] ger "farmor". */
  ancestorWord(ids) {
    const words = ids.map(id => this.parentWord(id));
    if (words.length === 1) return words[0];
    let result;
    if (words[0] !== 'förälder' && words[1] !== 'förälder') result = words[0] + words[1];
    else if (words[0] !== 'förälder') result = words[0] + 'förälder';
    else result = gen(words[0]) + ' ' + words[1];
    for (const word of words.slice(2)) result = gen(result) + ' ' + word;
    return result;
  }

  /** Ord för en ättling. ids är vägen nedåt, t.ex. [son, hans dotter] ger "sondotter". */
  descendantWord(ids) {
    const words = ids.map(id => this.childWord(id));
    if (words.length === 1) return words[0];
    let result;
    if (words[0] !== 'barn' && words[1] !== 'barn') result = words[0] + words[1];
    else if (words[0] === 'barn' && words[1] === 'barn') result = 'barnbarn';
    else result = gen(words[0]) + ' ' + words[1];
    for (const word of words.slice(2)) result = gen(result) + ' ' + word;
    return result;
  }

  /* ---------- släktskap ---------- */

  /**
   * Blodsband: vad b är för a, via deras närmaste gemensamma förfader,
   * eller via två syskon vars föräldrar inte är inlagda.
   * Ger { term, path }, där path är vägen från a till b, eller null.
   */
  blood(a, b) {
    if (a === b) return null;
    const { tree } = this;
    const ancestorsA = tree.ancestors(a), ancestorsB = tree.ancestors(b);

    // up = antal steg från a upp till förfadern, down = antal steg därifrån ner till b
    let best = null;
    for (const [ancestor, pathA] of ancestorsA) {
      const pathB = ancestorsB.get(ancestor);
      if (!pathB) continue;
      const up = pathA.length - 1, down = pathB.length - 1;
      if (!best || up + down < best.up + best.down) best = { up, down, pathA, pathB };
    }
    if (!best) best = this.viaSiblings(ancestorsA, ancestorsB);
    if (!best) return null;

    const { up, down, pathA, pathB } = best;
    const downPath = [...pathB].reverse();   // från förfadern ner till b
    let term;
    if (up === 0) {
      term = this.descendantWord(downPath.slice(1));
    } else if (down === 0) {
      term = this.ancestorWord(pathA.slice(1));
    } else if (up === 1 && down === 1) {
      const isHalf = best.siblingKind ? best.siblingKind === 'halvsyskon' : !this.sameParents(a, b);
      term = (isHalf ? 'halv' : '') + this.siblingWord(b);
    } else if (up === 2 && down === 1) {
      // förälders syskon: farbror, faster, morbror, moster
      const parentSex = tree.sex(pathA[1]);
      if (parentSex === 'm') term = this.bySex(b, 'farbror', 'faster', 'fars syskon');
      else if (parentSex === 'f') term = this.bySex(b, 'morbror', 'moster', 'mors syskon');
      else term = 'förälders ' + this.siblingWord(b);
    } else if (up === 1 && down === 2) {
      // syskonbarn: brorsson, systerdotter …
      const siblingSex = tree.sex(pathB[1]), childSex = tree.sex(b);
      const known = siblingSex && siblingSex !== 'x' && childSex && childSex !== 'x';
      term = known
        ? (siblingSex === 'm' ? 'brors' : 'syster') + this.childWord(b)
        : gen(this.siblingWord(pathB[1])) + ' ' + this.childWord(b);
    } else if (up === down) {
      term = cousin(up);
    } else if (down === 1) {
      term = gen(this.ancestorWord(pathA.slice(1, up))) + ' ' + this.siblingWord(b);
    } else if (up === 1) {
      term = gen(this.siblingWord(downPath[1])) + ' ' + this.descendantWord(downPath.slice(2));
    } else if (up > down) {
      term = gen(this.ancestorWord(pathA.slice(1, up - down + 1))) + ' ' + cousin(down);
    } else {
      term = gen(cousin(up)) + ' ' + this.descendantWord(downPath.slice(up + 1));
    }
    return { term, path: [...pathA, ...downPath.slice(1)].filter(Boolean) };
  }

  /**
   * Hittar ett syskonpar där den ena är a eller a:s förfader, och den andra är b eller b:s förfader.
   * Syskonen har en gemensam förälder som inte finns i trädet. Den står som null överst i vägarna.
   */
  viaSiblings(ancestorsA, ancestorsB) {
    const { tree } = this;
    if (!tree.hasLinkedSiblings) return null;
    let best = null;
    for (const [ancestor, pathA] of ancestorsA) {
      for (const sibling of tree.siblings(ancestor)) {
        const pathB = ancestorsB.get(sibling.id);
        if (!pathB || !isBloodSibling(sibling.kind)) continue;
        const up = pathA.length, down = pathB.length;
        if (!best || up + down < best.up + best.down) {
          best = { up, down, pathA: [...pathA, null], pathB: [...pathB, null], siblingKind: sibling.kind };
        }
      }
    }
    return best;
  }

  sameParents(a, b) {
    const parentsA = this.tree.parents(a).map(p => p.id), parentsB = this.tree.parents(b).map(p => p.id);
    return parentsA.length === parentsB.length && parentsA.every(id => parentsB.includes(id));
  }

  /**
   * Vad b är för a, även genom giftermål. Provar i tur och ordning: partner, blodsband,
   * andra syskon (t.ex. styvsyskon), min partners släkt och mina släktingars partner.
   * Ger { term, path } eller null om de inte hänger ihop.
   */
  kinship(a, b) {
    const { tree } = this;
    if (a === b) return { term: 'samma person' };

    const partner = tree.partners(a).find(x => x.id === b);
    if (partner) return { term: this.partnerWord(partner.r, b), path: [a, b] };

    const blood = this.blood(a, b);
    if (blood) return blood;

    const sibling = tree.siblings(a).find(x => x.id === b);
    if (sibling) return { term: prefixOf(sibling.kind) + this.siblingWord(b), path: [a, b] };

    for (const p of tree.partners(a)) {
      if (p.id === b) continue;
      const relative = this.blood(p.id, b);
      if (!relative) continue;
      const term = PARTNERS_RELATIVE[relative.term] || gen(this.partnerWord(p.r, p.id)) + ' ' + relative.term;
      return { term, path: [a, ...relative.path] };
    }

    for (const p of tree.partners(b)) {
      if (p.id === a) continue;
      const relative = this.blood(a, p.id);
      if (!relative) continue;
      const term = this.relativesPartnerWord(a, b, relative.term) || gen(relative.term) + ' ' + this.partnerWord(p.r, b);
      return { term, path: [...relative.path, b] };
    }
    return null;
  }

  /** Vad b är för a när b är partner till a:s släkting, t.ex. svärson. Null om det saknas ett eget ord. */
  relativesPartnerWord(a, b, relativeTerm) {
    if (['son', 'dotter', 'barn'].includes(relativeTerm)) return this.bySex(b, 'svärson', 'svärdotter', 'svärbarn');
    if (['bror', 'syster', 'syskon'].includes(relativeTerm)) return this.bySex(b, 'svåger', 'svägerska', 'svåger/svägerska');
    if (['far', 'mor', 'förälder'].includes(relativeTerm) && !this.tree.parents(a).some(p => p.id === b)) {
      return this.bySex(b, 'styvfar', 'styvmor', 'styvförälder');
    }
    return null;
  }
}
