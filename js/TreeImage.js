// Gör en bild (PNG) av hela trädet, oavsett vad som syns på skärmen.
// Bilden ritas på en canvas med samma placering och linjer som på sidan, och alltid i ljusa färger.

import { Layout, CARD_WIDTH, CARD_HEIGHT, LINE_COLORS, MARGIN_X, MARGIN_Y } from './Layout.js';

const PADDING = 60;                // tom kant runt trädet
const BEST_SCALE = 2;              // dubbel storlek, så att texten är skarp när man zoomar in
const MAX_SIDE = 16000;            // webbläsare klarar inte hur stora bilder som helst
const MAX_PIXELS = 100_000_000;
const NAME_FONT = '18px "IM Fell English", Georgia, serif';
const SANS = '"Source Sans 3", "Helvetica Neue", Arial, sans-serif';   // samma som --sans i css/style.css

// Utseendet ska stämma med .card och #inner i css/style.css.
const LINE_COLOR = '#25344f', PARTNER_COLOR = '#8f1d14';
const DASHES = { dash: [6, 5], dot: [2, 4] };

/** Hur mycket bilden kan förstoras utan att bli för stor. Stora träd förminskas i stället. */
export function imageScale(width, height) {
  return Math.min(BEST_SCALE, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)));
}

/** Skapar bilden som en Blob. Kastar ett fel om webbläsaren inte klarar det. */
export async function createTreeImage(renderer) {
  // Canvas väntar inte på typsnitt, så se till att de är laddade först.
  await Promise.all([NAME_FONT, '15px ' + SANS].map(font => document.fonts.load(font))).catch(() => {});

  // En egen placering av alla personer, eftersom sidan kanske bara visar en del av trädet.
  const layout = new Layout(renderer.tree), dims = layout.compute();
  const whole = Object.assign(Object.create(renderer), { layout, dims, visible: null });
  const width = dims.cw + 2 * PADDING, height = dims.ch + 2 * PADDING;
  // Mobiler klarar mindre bilder än datorer. Prova med mindre tills det går.
  for (let scale = imageScale(width, height), tries = 0; tries < 4; scale /= 2, tries++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    const colors = readColors();
    ctx.scale(scale, scale);
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);
    ctx.translate(PADDING - MARGIN_X, PADDING - MARGIN_Y);

    const drawing = whole.createDrawing(null);
    drawing.lines.forEach(line => drawLine(ctx, line, colors));
    drawing.texts.forEach(text => drawLabel(ctx, text, colors));
    for (const id in layout.pos) drawCard(ctx, whole.cardContent(id), layout.pos[id], colors);

    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (blob) return blob;
  }
  throw new Error('Bilden blev för stor');
}

/** Läser färgerna från css/style.css, i den ljusa varianten. */
function readColors() {
  const probe = document.createElement('span');
  probe.style.colorScheme = 'light';
  document.body.append(probe);
  const read = variable => {
    probe.style.color = `var(${variable})`;
    return getComputedStyle(probe).color;
  };
  const colors = {
    background: read('--cv'), card: read('--card'), border: read('--ink'), text: read('--ink'), muted: read('--mut'),
    accent: read('--acc'), m: read('--m'), f: read('--f'), other: read('--x'),
    lines: Array.from({ length: LINE_COLORS }, (_, i) => read('--l' + i)),
  };
  probe.remove();
  return colors;
}

function drawLine(ctx, { path, className }, colors) {
  const classes = className.split(' '), isPartner = classes.includes('pt');
  const family = classes.map(c => c.match(/^c(\d+)$/)?.[1]).find(Boolean);   // barnlinjens färg, se --l0 … i css/style.css
  ctx.strokeStyle = isPartner ? PARTNER_COLOR : family != null ? colors.lines[family] : LINE_COLOR;
  ctx.lineWidth = isPartner ? 2.6 : 2.4;
  ctx.lineJoin = 'round';
  ctx.setLineDash(DASHES[classes.find(c => DASHES[c])] || []);
  ctx.stroke(new Path2D(path));
  ctx.setLineDash([]);
}

/** Text vid en linje, t.ex. "gift", med en kant i bakgrundsfärgen så att den syns ovanpå linjen. */
function drawLabel(ctx, { x, y, text, anchor, className }, colors) {
  ctx.font = '14px ' + SANS;
  ctx.textAlign = anchor === 'middle' ? 'center' : 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.strokeStyle = colors.background;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = className === 'pt' ? PARTNER_COLOR : colors.muted;
  ctx.fillText(text, x, y);
}

function drawCard(ctx, { sexClass, name, birthName, years, relation }, { x, y }, colors) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + .5, y + .5, CARD_WIDTH - 1, CARD_HEIGHT - 1);   // raka hörn, som på sidan
  ctx.fillStyle = colors.card;
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.clip();
  ctx.fillStyle = colors[sexClass] || colors.other;
  ctx.fillRect(x + 1, y, 5, CARD_HEIGHT);

  // Raderna på kortet, centrerade på höjden. Raden med årtal tar plats även när den är tom.
  const rows = [{ text: name, font: NAME_FONT, height: 21, color: colors.text }];
  if (birthName) rows.push({ text: birthName, font: '14px ' + SANS, height: 16, color: colors.muted });
  rows.push({ text: years, font: '15px ' + SANS, height: 20, color: colors.muted });
  if (relation) rows.push({ text: relation, font: '15px ' + SANS, height: 20, color: colors.accent });

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let top = y + (CARD_HEIGHT - rows.reduce((sum, row) => sum + row.height, 0)) / 2;
  for (const { text, font, height, color } of rows) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(shorten(ctx, text, CARD_WIDTH - 30), x + 17, top + height / 2);
    top += height;
  }
  ctx.restore();
}

/** Kortar av text som inte får plats, med … på slutet. */
function shorten(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let length = text.length;
  while (length > 0 && ctx.measureText(text.slice(0, length) + '…').width > maxWidth) length--;
  return text.slice(0, length) + '…';
}
