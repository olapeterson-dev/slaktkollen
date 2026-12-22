// Kartan i resan, i stilen "Papper och bläck": ett gammalt tryckt sjökort.
//
// Grunden (hav, gradnät, vågringar, land, sjöar och gränser) ritas på en canvas.
// Platser, flyttlinjer och namn ligger ovanpå i SVG, så att de blir skarpa och går att rita fram.
// Allt ritas om med en ny projektion i stället för att skalas, så linjerna har samma tjocklek
// på skärmen hur mycket man än zoomar.
//
// Världskartan används för helheten. När hela utsnittet ligger i Norden tar en mer
// detaljerad karta över, med kustlinje, sjöar och länsgränser. Båda kommer från Natural Earth.

const BASE = new URL('../../', import.meta.url);
const NORDIC_BOX = [-10, 47, 40, 72];   // väst, syd, öst, nord: där den detaljerade kartan finns
const MIN_WORLD_LAKE = 3e-4;   // steradianer, ungefär 12 000 km²
const SWEDEN_WORLD = '752', SWEDEN_NORDIC = 'SWE', ANTARCTICA = '010';

export const COLORS = {
  sea: '#e6e3d6', land: '#f4f1e6', sweden: '#dcd3b4',
  ink: '#1c2942', ink2: '#25344f', border: '#8b8f94', graticule: '#c9c8bf', accent: '#a8261c',
};
/** Släktgrenarnas färger: linjen, och texten (mörkare där det behövs för att gå att läsa). */
export const BRANCHES = [
  { line: '#a8261c', text: '#a8261c', onSweden: '#8f1d14' },
  { line: '#8a5a00', text: '#6b4500', onSweden: '#6b4500' },
  { line: '#1f4f8f', text: '#1f4f8f', onSweden: '#1f4f8f' },
  { line: '#2f6b3c', text: '#25582f', onSweden: '#25582f' },
];

/** Vågringarna: bredd och opacitet för bläcket, bredast först. */
const RINGS = [[26, 0.28], [17, 0.42], [9, 0.6]];
const RING_GAP = 1.5;   // havsfärgen ovanpå är så här mycket smalare, så att en tunn ring blir kvar
const COAST = 0.9;
const MIN_LAKE_PIXELS = 12;   // sjöar mindre än så här på skärmen (kvadratpixlar) ritas inte
const SVG = 'http://www.w3.org/2000/svg';

/* ---------- laddning ---------- */

let loading = null;

/** Laddar D3, topojson och kartorna. Görs en gång, första gången en resa öppnas. */
export function loadMaps() {
  loading ||= (async () => {
    // Filerna är skrivna för att fungera utan moduler och lägger d3 och topojson på globalThis.
    await import(new URL('vendor/d3/d3.min.js', BASE).href);
    await import(new URL('vendor/topojson/topojson-client.min.js', BASE).href);
    const json = path => fetch(new URL(path, BASE)).then(response => {
      if (!response.ok) throw new Error('Kunde inte hämta ' + path);
      return response.json();
    });
    const [world, nordic] = await Promise.all([json('data/karta/varld.json'), json('data/karta/norden.json')]);
    return { world: rewindAll(worldLayers(world)), nordic: rewindAll(nordicLayers(nordic)) };
  })();
  loading.catch(() => { loading = null; });   // försök igen nästa gång
  return loading;
}

function worldLayers(topo) {
  const { topojson } = globalThis, countries = topo.objects.countries;
  // Antarktis går runt hela jordklotet och blir fel efter förenklingen av kartan. Den behövs inte.
  const withoutAntarctica = countries.geometries.filter(g => g.id !== ANTARCTICA);
  return {
    land: topojson.merge(topo, withoutAntarctica),
    sweden: topojson.feature(topo, { type: 'GeometryCollection', geometries: countries.geometries.filter(g => g.id === SWEDEN_WORLD) }),
    borders: topojson.mesh(topo, countries, (a, b) => a !== b),
    // Bara de stora sjöarna syns på världskartan, som på ett tryckt sjökort.
    lakes: bigOnly(topojson.feature(topo, topo.objects.lakes), MIN_WORLD_LAKE),
    regions: null,
  };
}

/** Bara ytor större än minArea. En yta som är vänd (se rewindAll) räknas med sin riktiga storlek. */
function bigOnly(collection, minArea) {
  const area = feature => {
    const value = globalThis.d3.geoArea(feature);
    return Math.min(value, 4 * Math.PI - value);
  };
  return { ...collection, features: collection.features.filter(feature => area(feature) > minArea) };
}

function nordicLayers(topo) {
  const { topojson } = globalThis, countries = topo.objects.countries;
  return {
    land: topojson.merge(topo, countries.geometries),
    sweden: topojson.feature(topo, { type: 'GeometryCollection', geometries: countries.geometries.filter(g => g.properties.id === SWEDEN_NORDIC) }),
    borders: topojson.mesh(topo, countries, (a, b) => a !== b),
    lakes: topojson.feature(topo, topo.objects.lakes),
    regions: topojson.mesh(topo, topo.objects.lan, (a, b) => a !== b),   // länsgränser
  };
}

/**
 * D3 ritar på ett klot, och där avgör ordningen på hörnen vad som är innanför en yta.
 * Förenklingen av kartorna kan vända på den. Då blir en ö "allt utom ön" och täcker hela kartan.
 * En yta som täcker mer än halva klotet vänds därför tillbaka.
 */
function rewindAll(layers) {
  const { d3 } = globalThis;
  const fix = polygon => d3.geoArea({ type: 'Polygon', coordinates: polygon }) > 2 * Math.PI ? polygon.map(ring => ring.slice().reverse()) : polygon;
  const rewind = geometry => {
    if (!geometry) return geometry;
    if (geometry.type === 'Polygon') return { ...geometry, coordinates: fix(geometry.coordinates) };
    if (geometry.type === 'MultiPolygon') return { ...geometry, coordinates: geometry.coordinates.map(fix) };
    if (geometry.type === 'Feature') return { ...geometry, geometry: rewind(geometry.geometry) };
    if (geometry.type === 'FeatureCollection') return { ...geometry, features: geometry.features.map(rewind) };
    return geometry;
  };
  for (const name of ['land', 'sweden', 'lakes']) layers[name] = rewind(layers[name]);
  // Sjöarnas yta i steradianer, så att de minsta kan hoppas över när kartan är utzoomad.
  for (const lake of layers.lakes.features) lake.area = d3.geoArea(lake);
  return layers;
}

/* ---------- kartan ---------- */

export class MapView {
  /** maps kommer från loadMaps. */
  constructor(container, maps) {
    this.maps = maps;
    this.d3 = globalThis.d3;
    this.element = container;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'j-base';
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.setAttribute('class', 'j-over');
    this.svg.setAttribute('aria-hidden', 'true');
    container.append(this.canvas, this.svg);
    this.projection = null;
    this.measurer = document.createElement('canvas').getContext('2d');
  }

  /** Storleken i CSS-pixlar. Canvas ritas med skärmens upplösning, så att linjerna blir skarpa. */
  resize(width, height) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.canvas.style.width = width + 'px';
    this.canvas.style.height = height + 'px';
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.svg.setAttribute('width', width);
    this.svg.setAttribute('height', height);
    this.ratio = ratio;
  }

  /**
   * En projektion som visar alla punkter i rektangeln rect = [[x0, y0], [x1, y1]].
   * En konisk projektion, centrerad på punkterna, som på ett tryckt sjökort.
   * minRadius (grader) hindrar att kartan zoomar in för långt på en enda plats.
   */
  fit(points, rect, minRadius = 0.35) {
    const { d3 } = this;
    const multi = { type: 'MultiPoint', coordinates: points };
    const [lon, lat] = d3.geoCentroid(multi);
    const projection = d3.geoConicConformal().rotate([-lon, 0])
      .parallels([Math.max(-80, lat - 12), Math.min(80, lat + 12)]);
    const circles = points.map(center => d3.geoCircle().center(center).radius(minRadius)());
    projection.fitExtent(rect, { type: 'FeatureCollection', features: circles.map(geometry => ({ type: 'Feature', geometry })) });
    return projection;
  }

  /**
   * Ritar grundkartan med projektionen. Varje lager räknas om till skärmen en gång per bild och
   * sparas som en Path2D, som sedan kan strykas och fyllas flera gånger. Det som ligger utanför
   * skärmen klipps bort först, så att det inte behöver ritas.
   */
  draw(projection) {
    this.projection = projection;
    const { d3 } = this, ctx = this.canvas.getContext('2d');
    const margin = RINGS[0][0];
    const clip = d3.geoClipRectangle(-margin, -margin, this.width + margin, this.height + margin);
    // Klipp på skärmen utan att ändra projektionen, som används till annat också.
    const clipped = { stream: output => projection.stream(clip(output)) };
    const shape = feature => {
      const path2d = new Path2D();
      d3.geoPath(clipped, path2d)(feature);
      return path2d;
    };
    const layers = this.isNordic(projection) ? this.maps.nordic : this.maps.world;
    const stroke = (path2d, color, width, alpha = 1) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.globalAlpha = alpha;
      ctx.stroke(path2d);
      ctx.globalAlpha = 1;
    };
    const fill = (path2d, color) => {
      ctx.fillStyle = color;
      ctx.fill(path2d);
    };
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.lineJoin = ctx.lineCap = 'round';

    // Havet och gradnätet.
    ctx.fillStyle = COLORS.sea;
    ctx.fillRect(0, 0, this.width, this.height);
    stroke(shape(d3.geoGraticule().step(this.graticuleStep(projection))()), COLORS.graticule, 0.6);

    // Vågringarna: bläck, och sedan havets färg lite smalare ovanpå, så att en tunn ring blir kvar.
    const land = shape(layers.land);
    for (const [width, alpha] of RINGS) {
      stroke(land, COLORS.ink, width, alpha);
      stroke(land, COLORS.sea, width - RING_GAP);
    }

    // Landet, Sverige, sjöarna och gränserna.
    fill(land, COLORS.land);
    fill(shape(layers.sweden), COLORS.sweden);
    if (layers.regions) {
      ctx.setLineDash([3, 3]);
      stroke(shape(layers.regions), COLORS.border, 0.5);
      ctx.setLineDash([]);
    }
    stroke(shape(layers.borders), COLORS.border, 0.7);
    // Sjöar som blir mindre än några pixlar på skärmen ritas inte. Det går fortare och syns inte ändå.
    const k2 = projection.scale() ** 2;
    const lakes = shape({ type: 'FeatureCollection', features: layers.lakes.features.filter(lake => lake.area * k2 > MIN_LAKE_PIXELS) });
    fill(lakes, COLORS.sea);
    stroke(lakes, COLORS.ink2, 0.45, 0.8);
    stroke(land, COLORS.ink2, COAST);
  }

  /** Sant när hela utsnittet, med marginal för vågringarna, ligger inom den detaljerade kartan. */
  isNordic(projection) {
    const [west, south, east, north] = NORDIC_BOX, margin = 1;
    const corners = [[0, 0], [this.width, 0], [0, this.height], [this.width, this.height], [this.width / 2, 0], [this.width / 2, this.height]];
    return corners.every(corner => {
      const point = projection.invert(corner);
      return point && point[0] > west + margin && point[0] < east - margin && point[1] > south + margin && point[1] < north - margin;
    });
  }

  /** Tätare gradnät när man har zoomat in. */
  graticuleStep(projection) {
    const a = projection.invert([0, this.height / 2]), b = projection.invert([this.width, this.height / 2]);
    const span = a && b ? Math.abs(b[0] - a[0]) : 360;
    return span > 60 ? [10, 10] : span > 20 ? [5, 5] : [2, 1];
  }

  project(lonLat) {
    return this.projection(lonLat);
  }

  /** Färgen under en punkt: Sverige, annat land eller hav. Namnens kant får samma färg. */
  groundAt(lonLat) {
    const { d3 } = this, layers = this.isNordic(this.projection) ? this.maps.nordic : this.maps.world;
    if (d3.geoContains(layers.sweden, lonLat)) return COLORS.sweden;
    return d3.geoContains(layers.land, lonLat) ? COLORS.land : COLORS.sea;
  }

  /** Bredden på en text i ett typsnitt, t.ex. 'italic 20px "IM Fell English"'. */
  textWidth(text, font) {
    this.measurer.font = font;
    return this.measurer.measureText(text).width;
  }

  /* ---------- linjer, platser och namn ---------- */

  clearOverlay() {
    this.svg.replaceChildren();
  }

  /** Lägger till ett SVG-element med attribut. */
  add(tag, attributes, parent = this.svg) {
    const element = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    parent.append(element);
    return element;
  }
}

/**
 * En mjukt böjd linje från a till b på skärmen, som en kvadratisk kurva.
 * bend är hur mycket den böjer, som en andel av längden. Positivt böjer åt vänster sett från a.
 * Ger { d, at(t) }, där at ger en punkt längs linjen (t mellan 0 och 1).
 */
export function curve(a, b, bend) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const control = [(a[0] + b[0]) / 2 + dy * bend, (a[1] + b[1]) / 2 - dx * bend];
  const at = t => [
    (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * control[0] + t ** 2 * b[0],
    (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * control[1] + t ** 2 * b[1],
  ];
  return { d: `M${a[0]},${a[1]} Q${control[0]},${control[1]} ${b[0]},${b[1]}`, at };
}
