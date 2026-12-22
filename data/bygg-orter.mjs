// Bygger data/orter.json av Wikidata-listorna och Natural Earth.
// Format: { v: 1, p: [[namn, lat, lon, typ, område], …] }
// typ: s = socken, t = tätort, o = småort, v = ort utanför Sverige
import { readFileSync, writeFileSync } from 'node:fs';

const [dir, out] = process.argv.slice(2);

function csv(text) {
  const rows = [];
  for (const line of text.trim().split('\n').slice(1)) {
    const cells = [];
    let cell = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(cell); cell = ''; }
      else cell += ch;
    }
    cells.push(cell.replace(/\r$/, ''));
    rows.push(cells);
  }
  return rows;
}

const round = n => Math.round(n * 1000) / 1000;
const places = [], seen = new Set();
const add = (name, lat, lon, kind, area) => {
  const key = [name, kind, area, Math.round(lat * 20), Math.round(lon * 20)].join('|');
  if (!name || seen.has(key) || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
  seen.add(key);
  places.push([name, round(lat), round(lon), kind, area]);
};

for (const [file, kind] of [['wd-tatort.csv', 't'], ['wd-smaort.csv', 'o'], ['wd-socken.csv', 's']]) {
  for (const [, name, point, , lan] of csv(readFileSync(dir + '/' + file, 'utf8'))) {
    const m = point.match(/Point\(([-\d.]+) ([-\d.]+)\)/);
    if (!m) continue;
    const clean = kind === 's' ? name.replace(/ (lands)?socken$/, '') : name.replace(/ \(.*\)$/, '');
    add(clean, +m[2], +m[1], kind, lan.replace(/ län$/, ''));
  }
}

const swedishCountry = {};
for (const [admin, , sv] of csv(readFileSync(dir + '/countries.csv', 'utf8'))) swedishCountry[admin] = sv;
for (const [name, nameSv, country, , , lat, lon] of csv(readFileSync(dir + '/pp.csv', 'utf8'))) {
  add(nameSv || name, +lat, +lon, 'v', swedishCountry[country] || country);
  if (nameSv && nameSv !== name) add(name, +lat, +lon, 'v', swedishCountry[country] || country);
}

writeFileSync(out, JSON.stringify({ v: 1, p: places }));
console.log(places.length, 'orter');
