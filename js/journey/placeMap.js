// En karta där man klickar ut var en plats ligger. Används när en ort inte finns i ortlistan.
// Dra för att flytta kartan och zooma med hjulet eller två fingrar. Den som inte kan använda
// en mus kan skriva in latitud och longitud i stället.

import { esc } from '../utils.js';

const SWEDEN = [[11, 55.3], [24, 69]];
const inNordic = ([lon, lat]) => lon > 4 && lon < 32 && lat > 54 && lat < 70;

/**
 * Visar kartan i box.
 * @param name   platsens namn, för texten
 * @param chosen platsen som redan är vald, eller null
 * @param known  platser som redan finns, så att kartan börjar där släkten bor
 * @param onPick anropas med (lat, lon) när man har valt
 */
export async function showPlaceMap(box, { name, chosen = null, known = [], onPick }) {
  box.hidden = false;
  box.innerHTML = '<p class="hint">Hämtar kartan…</p>';
  let MapView, maps;
  try {
    const module = await import('./MapView.js');
    MapView = module.MapView;
    maps = await module.loadMaps();
  } catch {
    box.innerHTML = '<p class="hint">Kartan gick inte att hämta.</p>';
    return;
  }
  if (!box.isConnected) return;
  box.innerHTML = `<div class="pickmap-map"></div><p class="hint">Klicka där ${esc(name)} ligger. Dra för att flytta kartan och zooma med hjulet eller två fingrar.</p>
    <div class="grid2 coords"><label>Latitud<input data-coord="lat" inputmode="decimal" placeholder="t.ex. 55.70"></label><label>Longitud<input data-coord="lon" inputmode="decimal" placeholder="t.ex. 13.19"></label></div>`;
  const area = box.querySelector('.pickmap-map'), { d3 } = globalThis;
  const latInput = box.querySelector('[data-coord=lat]'), lonInput = box.querySelector('[data-coord=lon]');
  const view = new MapView(area, maps), width = area.clientWidth, height = area.clientHeight;
  view.resize(width, height);
  // Kartan börjar över släktens platser i Norden, eller över Sverige. Man kan zooma ut för resten av världen.
  const points = known.filter(p => Number.isFinite(p?.lat)).map(p => [p.lon, p.lat]).filter(inNordic);
  const base = view.fit(points.length ? points : SWEDEN, [[24, 24], [width - 24, height - 24]], 2);
  const scale = base.scale(), [tx, ty] = base.translate();
  let marker = chosen, frame = 0, transform = d3.zoomIdentity;

  const draw = () => {
    frame = 0;
    base.scale(scale * transform.k).translate([tx * transform.k + transform.x, ty * transform.k + transform.y]);
    view.draw(base);
    view.clearOverlay();
    if (marker) {
      const [x, y] = base([marker.lon, marker.lat]);
      view.add('circle', { cx: x, cy: y, r: 6, fill: 'none', stroke: '#a8261c', 'stroke-width': 2 });
      view.add('circle', { cx: x, cy: y, r: 1.8, fill: '#a8261c' });
    }
  };
  const place = (latitude, longitude) => {
    // Fyra decimaler är ungefär tio meter, mer än nog för en ort.
    const lat = Math.round(latitude * 1e4) / 1e4, lon = Math.round(longitude * 1e4) / 1e4;
    marker = { lat, lon };
    latInput.value = lat;
    lonInput.value = lon;
    onPick(lat, lon);
    draw();
  };
  d3.select(view.svg).call(d3.zoom().scaleExtent([0.3, 80]).on('zoom', event => {
    transform = event.transform;
    frame ||= requestAnimationFrame(draw);
  })).on('dblclick.zoom', null);
  view.svg.addEventListener('click', event => {
    const point = base.invert(d3.pointer(event, view.svg));
    if (point) place(point[1], point[0]);
  });
  box.addEventListener('change', event => {
    if (!event.target.dataset.coord) return;
    const lat = parseFloat(latInput.value.replace(',', '.')), lon = parseFloat(lonInput.value.replace(',', '.'));
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) place(lat, lon);
  });
  if (marker) {
    latInput.value = marker.lat;
    lonInput.value = marker.lon;
  }
  draw();
}
