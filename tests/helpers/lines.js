// Läser linjerna i ritningen (SVG-koden från Renderer) som raka bitar, så att testerna kan
// kontrollera att de inte korsar, överlappar eller går genom kort.
import { CARD_WIDTH, CARD_HEIGHT } from '../../js/Layout.js';

/**
 * Alla raka bitar i ritningen: { x1, y1, x2, y2, family, className }.
 * family är samma för alla linjer från samma föräldrar: de börjar i samma punkt.
 * En båge (A) där en linje hoppar över en annan räknas som en rak bit, eftersom linjerna ändå korsar där.
 */
export function segments(svg) {
  const result = [];
  for (const [, d, className] of svg.matchAll(/<path d="([^"]+)" class="([^"]*)"/g)) {
    const family = className.split(' ').includes('pt') ? 'partner ' + d : d.match(/^M[-\d.]+ [-\d.]+/)[0];
    let x = 0, y = 0;
    for (const [, command, ...args] of d.matchAll(/([MHVLA])([-\d. ]+)/g)) {
      const n = args[0].trim().split(/\s+/).map(Number);
      if (command === 'M') { [x, y] = n; continue; }
      const [nx, ny] = command === 'H' ? [n[0], y] : command === 'V' ? [x, n[0]] : command === 'L' ? n : n.slice(5);
      result.push({ x1: x, y1: y, x2: nx, y2: ny, family, className, straight: command === 'L' });
      [x, y] = [nx, ny];
    }
  }
  return result;
}

const horizontal = s => Math.abs(s.y1 - s.y2) < .01;
const vertical = s => Math.abs(s.x1 - s.x2) < .01;
const span = (a, b) => [Math.min(a, b), Math.max(a, b)];

/** Antal ställen där en vågrät och en lodrät linje från olika familjer korsar varandra. */
export function crossings(list) {
  let count = 0;
  for (const h of list.filter(horizontal)) {
    const [x1, x2] = span(h.x1, h.x2);
    for (const v of list.filter(vertical)) {
      if (v.family === h.family) continue;
      const [y1, y2] = span(v.y1, v.y2);
      if (v.x1 > x1 + .5 && v.x1 < x2 - .5 && h.y1 > y1 + .5 && h.y1 < y2 - .5) count++;
    }
  }
  return count;
}

/** Par av linjer från olika familjer som ligger ovanpå varandra en bit. */
export function overlaps(list) {
  const found = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.family === b.family) continue;
      for (const [along, across, test] of [[['x1', 'x2'], 'y1', horizontal], [['y1', 'y2'], 'x1', vertical]]) {
        if (!test(a) || !test(b) || Math.abs(a[across] - b[across]) > .5) continue;
        const [a1, a2] = span(a[along[0]], a[along[1]]), [b1, b2] = span(b[along[0]], b[along[1]]);
        if (Math.min(a2, b2) - Math.max(a1, b1) > 1) found.push([a, b]);
      }
    }
  }
  return found;
}

/** Linjer som går in i ett kort (inte bara fram till kanten). Raka streck (L) räknas inte. */
export function throughCards(list, pos) {
  const found = [];
  for (const s of list.filter(s => !s.straight)) {
    const [x1, x2] = span(s.x1, s.x2), [y1, y2] = span(s.y1, s.y2);
    for (const [id, p] of Object.entries(pos)) {
      if (x2 > p.x + 1 && x1 < p.x + CARD_WIDTH - 1 && y2 > p.y + 1 && y1 < p.y + CARD_HEIGHT - 1) found.push([s, id]);
    }
  }
  return found;
}
