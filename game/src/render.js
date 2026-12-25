// Lanternvale renderer — a warm storybook valley drawn in Canvas 2D.
//
// Everything visual lives here: the pre-rendered terrain, seeded ground
// dressing, buildings and landmarks, the y-sorted cast (courier, townsfolk,
// lantern-core monsters, vehicles, collectible lanterns), weather and
// day/night light, plus the title screen, HUD, minimap and parchment map.
//
// AI paintings in ../assets are layered in when they load; every surface
// keeps a hand-drawn fallback so the game reads complete with zero images.
// Gold (#f6c453) is reserved for the player, the quest and lantern light.

import {
  WORLD, PLACES, ROADS, BUILDINGS, STALLS, ZONES, mulberry, zoneAt,
} from './world.js';

const TAU = Math.PI * 2;
const GOLD = '#f6c453';
const GOLD_LIGHT = '#ffd66e';
const CREAM = '#fff6e0';
const PARCHMENT = '#e8d9b8';
const INK = '#2b2013';
const PANEL_BG = 'rgba(34,26,18,.88)';
const SANS = '"Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
const SERIF = '"Lantern Serif",Georgia,"Times New Roman",serif';
const DISPLAY = '"Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';

// ---------------------------------------------------------------------------
// Small math / canvas helpers
// ---------------------------------------------------------------------------

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

// Deterministic 0..1 hash for per-frame ambient effects (rain, petals…),
// so nothing needs stored state and every screenshot is reproducible.
function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// Rounded-rectangle path only — callers fill/stroke (p0.js and overlay.js
// rely on exactly this semantic).
export function roundRect(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.arcTo(x + w, y, x + w, y + rr, rr);
  g.lineTo(x + w, y + h - rr);
  g.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  g.lineTo(x + rr, y + h);
  g.arcTo(x, y + h, x, y + h - rr, rr);
  g.lineTo(x, y + rr);
  g.arcTo(x, y, x + rr, y, rr);
  g.closePath();
}

function ellipse(g, x, y, rx, ry) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, TAU);
}

function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
}

// Soft cool contact shadow, offset down-right (light comes from top-left).
function groundShadow(g, x, y, rx, ry, alpha = 0.22) {
  g.save();
  g.fillStyle = `rgba(38,44,66,${alpha})`;
  ellipse(g, x + rx * 0.18, y + ry * 0.35, rx, ry);
  g.fill();
  g.restore();
}

// Radial warm glow used for lanterns, windows, lamps and the player halo.
function glow(g, x, y, r, strength = 0.85, hue = '255,214,110') {
  if (r <= 0 || strength <= 0) return;
  const grad = g.createRadialGradient(x, y, 1, x, y, r);
  grad.addColorStop(0, `rgba(${hue},${0.75 * strength})`);
  grad.addColorStop(0.45, `rgba(${hue},${0.28 * strength})`);
  grad.addColorStop(1, `rgba(${hue},0)`);
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = grad;
  circle(g, x, y, r);
  g.fill();
  g.restore();
}

function panel(g, x, y, w, h, alpha = 0.88, radius = 14) {
  g.save();
  g.shadowColor = 'rgba(10,8,4,.45)';
  g.shadowBlur = 14;
  g.shadowOffsetY = 4;
  g.fillStyle = `rgba(34,26,18,${alpha})`;
  roundRect(g, x, y, w, h, radius);
  g.fill();
  g.restore();
  g.strokeStyle = 'rgba(246,196,83,.75)';
  g.lineWidth = 2;
  roundRect(g, x, y, w, h, radius);
  g.stroke();
  g.strokeStyle = 'rgba(255,246,224,.14)';
  g.lineWidth = 1;
  roundRect(g, x + 3, y + 3, w - 6, h - 6, radius - 3);
  g.stroke();
}

// Word-wrap into lines that fit maxWidth under the current font.
function wrapText(g, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    if (g.measureText(trial).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = trial;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

// Draw an image cropped to cover a rectangle (title art, banner strips).
function drawCover(g, img, x, y, w, h, focusY = 0.5) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (img.width - sw) / 2;
  const sy = clamp((img.height - sh) * focusY, 0, img.height - sh);
  g.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

// Draw a sprite anchored by its feet, optionally mirrored. maxWidth caps
// wide paintings so a building portrait never swallows its neighbours.
function drawSprite(g, img, x, footY, height, flip = false, maxWidth = Infinity) {
  let w = height * (img.width / img.height);
  if (w > maxWidth) {
    height *= maxWidth / w;
    w = maxWidth;
  }
  g.save();
  g.translate(x, footY);
  if (flip) g.scale(-1, 1);
  g.drawImage(img, -w / 2, -height, w, height);
  g.restore();
  return w;
}

function vignette(g, VW, VH, strength = 0.34) {
  const grad = g.createRadialGradient(
    VW / 2, VH / 2, Math.min(VW, VH) * 0.42,
    VW / 2, VH / 2, Math.max(VW, VH) * 0.78,
  );
  grad.addColorStop(0, 'rgba(16,12,20,0)');
  grad.addColorStop(1, `rgba(16,12,20,${strength})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, VW, VH);
}

// ---------------------------------------------------------------------------
// Asset loading — paintings are optional, hand-drawn fallbacks everywhere
// ---------------------------------------------------------------------------

const ASSET_FILES = {
  'title-bg': 'title-bg.jpg',
  'region-market': 'region-market.jpg',
  'region-harbor': 'region-harbor.jpg',
  'region-fields': 'region-fields.jpg',
  'region-grove': 'region-grove.jpg',
  'region-mine': 'region-mine.jpg',
  'npc-courier': 'npc-courier.jpg',
  'npc-baker': 'npc-baker.jpg',
  'npc-blacksmith': 'npc-blacksmith.jpg',
  'npc-keeper': 'npc-keeper.jpg',
  festival: 'festival.jpg',
  'map-parchment': 'map-parchment.jpg',
  'tex-grass': 'tex-grass.jpg',
  'tex-cobble': 'tex-cobble.jpg',
  'tex-dirt': 'tex-dirt.jpg',
  'tex-water': 'tex-water.jpg',
  'tex-sand': 'tex-sand.jpg',
  'tex-roof': 'tex-roof.jpg',
  'tex-wheat': 'tex-wheat.jpg',
  'tex-forest': 'tex-forest.jpg',
  'spr-courier': 'spr-courier.png',
  'spr-villager': 'spr-villager.png',
  'spr-tree': 'spr-tree.png',
  'spr-giant-tree': 'spr-giant-tree.png',
  'spr-lantern': 'spr-lantern.png',
  'spr-sailboat': 'spr-sailboat.png',
  'spr-slime-teal': 'spr-slime-teal.png',
  'spr-slime-amber': 'spr-slime-amber.png',
  'spr-slime-violet': 'spr-slime-violet.png',
  'spr-bat': 'spr-bat.png',
  'spr-mushroom': 'spr-mushroom.png',
  'bld-bakery': 'bld-bakery.png',
  'bld-smithy': 'bld-smithy.png',
  'bld-fishmarket': 'bld-fishmarket.png',
  'bld-netloft': 'bld-netloft.png',
  'bld-farmhouse': 'bld-farmhouse.png',
  'bld-chapel': 'bld-chapel.png',
  'bld-lighthouse': 'bld-lighthouse.png',
  'icon-bread': 'icon-bread.png',
  'icon-candle': 'icon-candle.png',
  'icon-crate': 'icon-crate.png',
  'icon-hut': 'icon-hut.png',
  'icon-key': 'icon-key.png',
  'icon-lantern': 'icon-lantern.png',
};

const loadedImages = new Map();
let settledCount = 0;
const assetTotal = Object.keys(ASSET_FILES).length;
let terrainDirty = true;

if (typeof Image !== 'undefined') {
  for (const [key, file] of Object.entries(ASSET_FILES)) {
    const img = new Image();
    img.onload = () => {
      loadedImages.set(key, img);
      settledCount += 1;
      terrainDirty = true; // terrain re-bakes once textures arrive
    };
    img.onerror = () => { settledCount += 1; };
    img.src = new URL('../assets/' + file, import.meta.url).href;
  }
}

export function assetImage(key) {
  return loadedImages.get(key) || null;
}

export function iconImage(name) {
  return assetImage('icon-' + name);
}

// True once every painting has either loaded or failed (screenshot waits).
export function assetsReady() {
  return settledCount >= assetTotal;
}

// ---------------------------------------------------------------------------
// Geography shared by terrain, dressing and the maps
// ---------------------------------------------------------------------------

// The river: down from the north ridge, under the harbor-road bridge at
// about (900, 1280), past the ferry dock and out to sea in the south-west.
const RIVER = [
  [1560, -40], [1440, 260], [1300, 560], [1140, 860], [1010, 1100],
  [900, 1280], [800, 1500], [690, 1720], [600, 1920], [520, 2180], [450, 2540],
];
const BRIDGE = { x: 900, y: 1280, angle: -0.06 };
const PLAZA = { x: 1700, y: 1250, rx: 330, ry: 250 };
const GIANT_TREE = { x: 1500, y: 2130 };
const MINE_MOUTH = { x: 2920, y: 480 };
const LIGHTHOUSE = { x: 620, y: 330 };
const WINDMILL = { x: 1180, y: 430 };
const BOATS = [
  { x: 330, y: 1260, s: 1.15, phase: 0.4, flip: false },
  { x: 270, y: 1560, s: 0.9, phase: 2.1, flip: true },
  { x: 420, y: 1760, s: 0.75, phase: 4.0, flip: false },
  { x: 350, y: 760, s: 0.85, phase: 1.2, flip: true },
  { x: 300, y: 2100, s: 1.0, phase: 5.3, flip: false },
];

// Wavy west coastline; sea lies left of this x for a given y.
function coastX(y) {
  return 310 + Math.sin(y * 0.0038) * 55 + Math.sin(y * 0.011 + 1.7) * 22;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return dist(px, py, ax + dx * t, ay + dy * t);
}

function polylineDist(px, py, line) {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    best = Math.min(best, segDist(px, py, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]));
  }
  return best;
}

const roadDist = (x, y) => Math.min(...ROADS.map((r) => polylineDist(x, y, r)));
const riverDist = (x, y) => polylineDist(x, y, RIVER);

function insideBuilding(x, y, pad = 26) {
  return BUILDINGS.some((b) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(y - b.y) < b.h / 2 + pad);
}

function inPlaza(x, y, pad = 0) {
  const dx = (x - PLAZA.x) / (PLAZA.rx + pad);
  const dy = (y - PLAZA.y) / (PLAZA.ry + pad);
  return dx * dx + dy * dy < 1;
}

// A spot is plantable when it is dry land, off the roads and out of houses.
function plantable(x, y, roadPad = 58) {
  if (x < coastX(y) + 46 || x > WORLD.w - 40 || y < 36 || y > WORLD.h - 36) return false;
  if (riverDist(x, y) < 78) return false;
  if (roadDist(x, y) < roadPad) return false;
  if (insideBuilding(x, y)) return false;
  if (inPlaza(x, y, 84)) return false;
  if (PLACES.some((pl) => dist(x, y, pl.x, pl.y) < 128)) return false;
  if (dist(x, y, GIANT_TREE.x, GIANT_TREE.y) < 150) return false;
  if (dist(x, y, MINE_MOUTH.x, MINE_MOUTH.y) < 150) return false;
  if (dist(x, y, LIGHTHOUSE.x, LIGHTHOUSE.y) < 110) return false;
  if (dist(x, y, WINDMILL.x, WINDMILL.y) < 110) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Seeded set dressing — same valley every visit, culled to the viewport
// ---------------------------------------------------------------------------

const TREES = [];
const FLOWERS = [];
const TUFTS = [];
const ROCKS = [];
const REEDS = [];
const MUSHROOMS = [];
const LAMPS = [];
const CRATES = [];
const BARRELS = [];
const HAYBALES = [];
const FENCES = [];
const SIGNS = [];
const BENCHES = [];
const STUMPS = [];
const BUSHES = [];

(function seedDressing() {
  const rnd = mulberry(20261224);
  // Trees: dense in the grove, pines on the ridge, blossom near market.
  for (let i = 0; i < 2600 && TREES.length < 235; i++) {
    const x = 60 + rnd() * (WORLD.w - 120);
    const y = 50 + rnd() * (WORLD.h - 100);
    const zone = zoneAt(x, y).id;
    const density = { grove: 0.72, ridge: 0.38, harbor: 0.16, farm: 0.18, market: 0.13 }[zone];
    if (rnd() > density || !plantable(x, y, 66)) continue;
    const kind = zone === 'ridge' || (zone === 'grove' && rnd() < 0.35)
      ? 'pine'
      : zone === 'market' && rnd() < 0.16 ? 'blossom' : 'round';
    TREES.push({ x, y, s: 0.52 + rnd() * 0.42, kind, flip: rnd() < 0.5, seed: rnd() * TAU });
  }
  // A deliberate avenue flanking the harbor road into town.
  for (let i = 0; i < 9; i++) {
    const x = 1020 + i * 72;
    TREES.push({ x, y: 1186 + (i % 2) * 14, s: 0.62, kind: 'blossom', flip: i % 2 === 0, seed: i * 1.3 });
    TREES.push({ x: x + 30, y: 1352 - (i % 2) * 12, s: 0.6, kind: 'round', flip: i % 2 !== 0, seed: i * 2.1 });
  }
  const flowerColors = ['#e2574c', '#f6c453', '#fff3d6', '#c97bb5', '#7ac7d9', '#f29b4a'];
  for (let i = 0; i < 1500; i++) {
    const x = 80 + rnd() * (WORLD.w - 160);
    const y = 60 + rnd() * (WORLD.h - 120);
    if (!plantable(x, y, 40)) continue;
    FLOWERS.push({ x, y, c: flowerColors[(rnd() * flowerColors.length) | 0], s: 0.7 + rnd() * 0.8, seed: rnd() * TAU });
  }
  for (let i = 0; i < 2400; i++) {
    const x = 60 + rnd() * (WORLD.w - 120);
    const y = 50 + rnd() * (WORLD.h - 100);
    if (x < coastX(y) + 30 || riverDist(x, y) < 56 || inPlaza(x, y)) continue;
    TUFTS.push({ x, y, s: 0.7 + rnd() * 0.9, seed: rnd() * TAU, dry: zoneAt(x, y).id === 'farm' });
  }
  for (let i = 0; i < 700; i++) {
    const x = 60 + rnd() * (WORLD.w - 120);
    const y = 50 + rnd() * (WORLD.h - 100);
    const zone = zoneAt(x, y).id;
    const want = zone === 'ridge' ? 0.8 : zone === 'harbor' ? 0.45 : 0.16;
    if (rnd() > want || x < coastX(y) - 10 || roadDist(x, y) < 44 || insideBuilding(x, y)) continue;
    ROCKS.push({ x, y, s: 0.6 + rnd() * 1.5, seed: rnd() * TAU, rust: dist(x, y, MINE_MOUTH.x, MINE_MOUTH.y) < 520 });
  }
  // Reeds along the river banks and the shoreline.
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [ax, ay] = RIVER[i];
    const [bx, by] = RIVER[i + 1];
    const steps = Math.floor(dist(ax, ay, bx, by) / 46);
    for (let sIdx = 0; sIdx < steps; sIdx++) {
      const t = sIdx / steps;
      const side = rnd() < 0.5 ? -1 : 1;
      const x = lerp(ax, bx, t) + side * (52 + rnd() * 26);
      const y = lerp(ay, by, t) + (rnd() - 0.5) * 40;
      if (x > coastX(y) + 20) REEDS.push({ x, y, s: 0.8 + rnd() * 0.7, seed: rnd() * TAU });
    }
  }
  for (let y = 90; y < WORLD.h - 60; y += 64) {
    if (rnd() < 0.72) REEDS.push({ x: coastX(y) + 26 + rnd() * 30, y: y + rnd() * 30, s: 0.8 + rnd() * 0.6, seed: rnd() * TAU });
  }
  for (let i = 0; i < 260; i++) {
    const x = 1040 + rnd() * 1160;
    const y = 1680 + rnd() * 760;
    if (plantable(x, y, 44)) MUSHROOMS.push({ x, y, s: 0.6 + rnd() * 0.9, seed: rnd() * TAU, glowCap: rnd() < 0.4 });
  }
  // Lantern posts marching along every road, alternating sides.
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const [ax, ay] = road[i];
      const [bx, by] = road[i + 1];
      const len = dist(ax, ay, bx, by);
      const steps = Math.floor(len / 330);
      for (let sIdx = 1; sIdx <= steps; sIdx++) {
        const t = sIdx / (steps + 1);
        const side = (sIdx + i) % 2 === 0 ? 1 : -1;
        const nx = (-(by - ay) / len) * side;
        const ny = ((bx - ax) / len) * side;
        const x = lerp(ax, bx, t) + nx * 58;
        const y = lerp(ay, by, t) + ny * 58;
        if (x > coastX(y) + 30 && riverDist(x, y) > 70 && !insideBuilding(x, y, 6)) {
          LAMPS.push({ x, y, seed: rnd() * TAU });
        }
      }
    }
  }
  // Plaza lamps ring the fountain; harbor lamps line the quay.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.39;
    LAMPS.push({ x: PLAZA.x + Math.cos(a) * 252, y: PLAZA.y + Math.sin(a) * 188, seed: i * 0.8 });
  }
  for (let i = 0; i < 6; i++) LAMPS.push({ x: 452 + (i % 2) * 26, y: 1120 + i * 118, seed: i * 1.7 });
  // Crates and barrels cluster where work happens.
  const crateSpots = [
    [520, 1330], [610, 1180], [700, 1460], [620, 1840], [1580, 1150], [1840, 1390],
    [1900, 1150], [2740, 1500], [2820, 640], [1330, 2080], [760, 1840], [2060, 1300],
  ];
  for (const [cx, cy] of crateSpots) {
    const n = 2 + ((rnd() * 3) | 0);
    for (let i = 0; i < n; i++) {
      CRATES.push({ x: cx + (rnd() - 0.5) * 74, y: cy + (rnd() - 0.5) * 44, s: 0.8 + rnd() * 0.5, rot: (rnd() - 0.5) * 0.5, stacked: i === n - 1 && rnd() < 0.5 });
    }
    BARRELS.push({ x: cx + 44 + rnd() * 22, y: cy + 16 + rnd() * 20, s: 0.9 + rnd() * 0.3 });
    if (rnd() < 0.6) BARRELS.push({ x: cx - 48 - rnd() * 18, y: cy + 22, s: 0.85 + rnd() * 0.3 });
  }
  for (let i = 0; i < 16; i++) {
    const x = 2420 + rnd() * 820;
    const y = 1180 + rnd() * 980;
    if (plantable(x, y, 70)) HAYBALES.push({ x, y, s: 0.85 + rnd() * 0.5, seed: rnd() * TAU });
  }
  // Fences: farm paddocks, grove garden, chapel churchyard, market gardens.
  const fenceRuns = [
    [2440, 1330, 2760, 1330], [2440, 1330, 2440, 1620], [2440, 1620, 2720, 1620],
    [2920, 1330, 3260, 1330], [3260, 1330, 3260, 1660], [1280, 1960, 1280, 2160],
    [1280, 2160, 1460, 2160], [2160, 660, 2160, 900], [2160, 900, 2400, 900],
    [1330, 920, 1620, 920], [1880, 920, 2140, 920], [1330, 1580, 1600, 1580],
  ];
  for (const [ax, ay, bx, by] of fenceRuns) FENCES.push({ ax, ay, bx, by });
  const signSpots = [
    [1180, 1220, 'Market →'], [760, 1246, '← Harbor'], [1620, 1660, 'Grove ↓'],
    [2280, 1466, 'Farm →'], [2140, 966, 'Chapel ↑'], [1160, 896, 'Windmill ↑'],
    [2620, 666, 'Mine →'], [1020, 1996, '← Dock'],
  ];
  for (const [x, y, text] of signSpots) SIGNS.push({ x, y, text });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.52;
    BENCHES.push({ x: PLAZA.x + Math.cos(a) * 196, y: PLAZA.y + Math.sin(a) * 146, rot: a + Math.PI / 2 });
  }
  for (let i = 0; i < 90; i++) {
    const x = 900 + rnd() * 1500;
    const y = 1500 + rnd() * 940;
    if (plantable(x, y, 52)) STUMPS.push({ x, y, s: 0.7 + rnd() * 0.8, seed: rnd() * TAU });
  }
  for (let i = 0; i < 520; i++) {
    const x = 80 + rnd() * (WORLD.w - 160);
    const y = 60 + rnd() * (WORLD.h - 120);
    if (plantable(x, y, 48)) BUSHES.push({ x, y, s: 0.7 + rnd() * 1.0, seed: rnd() * TAU, berry: rnd() < 0.35 });
  }
})();

function inView(x, y, view, pad = 90) {
  return x > view.x - pad && x < view.x + view.w + pad && y > view.y - pad && y < view.y + view.h + pad;
}

// The visible world rectangle, from S.view when main provides it.
function viewOf(S, VW, VH) {
  if (S.view && S.view.w > 0) return S.view;
  const zoom = (S.cam && S.cam.zoom) || 0.8;
  const cx = S.cam ? S.cam.x : WORLD.w / 2;
  const cy = S.cam ? S.cam.y : WORLD.h / 2;
  return { x: cx - VW / zoom / 2, y: cy - VH / zoom / 2, w: VW / zoom, h: VH / zoom, zoom };
}

// World-space label with a dark pill behind it (p0 markers call this).
export function drawLabel(g, text, x, y, view) {
  if (view && !inView(x, y, view, 160)) return;
  const zoom = (view && view.zoom) || 0.8;
  const size = clamp(13.5 / zoom, 13, 21);
  g.save();
  g.font = `700 ${size}px ${SANS}`;
  const w = g.measureText(text).width + 18;
  g.fillStyle = 'rgba(34,26,18,.78)';
  roundRect(g, x - w / 2, y - size * 0.82, w, size * 1.5, size * 0.72);
  g.fill();
  g.strokeStyle = 'rgba(246,196,83,.55)';
  g.lineWidth = 1.4;
  roundRect(g, x - w / 2, y - size * 0.82, w, size * 1.5, size * 0.72);
  g.stroke();
  g.fillStyle = CREAM;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y - size * 0.05);
  g.restore();
}

// ---------------------------------------------------------------------------
// Terrain — baked once into an offscreen canvas at half resolution, then
// re-baked when texture paintings arrive so patterns replace flat colour.
// ---------------------------------------------------------------------------

const TERRAIN_SCALE = 0.5;
let terrainCanvas = null;
let terrainImageCount = -1;
let terrainBuiltAt = 0;

function makePattern(g, key, scale = 0.5) {
  const img = assetImage(key);
  if (!img) return null;
  const pat = g.createPattern(img, 'repeat');
  if (pat && pat.setTransform && typeof DOMMatrix !== 'undefined') {
    try { pat.setTransform(new DOMMatrix().scale(scale)); } catch (e) { /* older canvas */ }
  }
  return pat;
}

// Fill the current path with a texture pattern, washed by a tint colour.
function textureFill(g, key, fallback, tint, tintAlpha = 0.35, scale = 0.5) {
  const pat = makePattern(g, key, scale);
  g.fillStyle = pat || fallback;
  g.fill();
  if (pat && tint) {
    g.save();
    g.globalAlpha = tintAlpha;
    g.fillStyle = tint;
    g.fill();
    g.restore();
  }
}

function strokePath(g, line, width, style, dash = null) {
  g.save();
  g.strokeStyle = style;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (dash) g.setLineDash(dash);
  g.beginPath();
  g.moveTo(line[0][0], line[0][1]);
  for (let i = 1; i < line.length; i++) {
    const [x, y] = line[i];
    const [px, py] = line[i - 1];
    const mx = (px + x) / 2;
    const my = (py + y) / 2;
    if (i === 1) g.lineTo(mx, my);
    else g.quadraticCurveTo(px, py, mx, my);
  }
  const last = line[line.length - 1];
  g.lineTo(last[0], last[1]);
  g.stroke();
  g.restore();
}

function blobPath(g, cx, cy, rx, ry, seed, wobble = 0.16) {
  g.beginPath();
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * TAU;
    const w = 1 + Math.sin(a * 3 + seed) * wobble + Math.sin(a * 5 + seed * 2.3) * wobble * 0.5;
    const x = cx + Math.cos(a) * rx * w;
    const y = cy + Math.sin(a) * ry * w;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
}

function buildTerrain() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(WORLD.w * TERRAIN_SCALE);
  canvas.height = Math.round(WORLD.h * TERRAIN_SCALE);
  const g = canvas.getContext('2d');
  g.scale(TERRAIN_SCALE, TERRAIN_SCALE);
  const rnd = mulberry(777001);

  // Meadow base: grass texture under a warm green wash.
  g.beginPath();
  g.rect(0, 0, WORLD.w, WORLD.h);
  textureFill(g, 'tex-grass', '#7fae56', '#7fae56', 0.42, 0.42);

  // Large soft meadow tonality so the ground never reads as one flat fill.
  const meadowTones = ['rgba(122,168,79,.35)', 'rgba(143,184,92,.3)', 'rgba(104,150,70,.32)', 'rgba(168,196,105,.26)'];
  for (let i = 0; i < 130; i++) {
    const x = rnd() * WORLD.w;
    const y = rnd() * WORLD.h;
    if (x < coastX(y)) continue;
    g.fillStyle = meadowTones[(rnd() * meadowTones.length) | 0];
    blobPath(g, x, y, 130 + rnd() * 300, 90 + rnd() * 200, rnd() * TAU);
    g.fill();
  }

  // Zone colour washes with feathered edges (concentric fading strokes).
  for (const zone of ZONES) {
    if (zone.id === 'market') continue; // plaza + gardens carry the market
    const w = zone.xMax - zone.xMin;
    const h = zone.yMax - zone.yMin;
    for (let i = 5; i >= 1; i--) {
      g.save();
      g.globalAlpha = 0.16;
      g.fillStyle = zone.tint;
      roundRect(g, zone.xMin - i * 26, zone.yMin - i * 26, w + i * 52, h + i * 52, 120);
      g.fill();
      g.restore();
    }
    g.fillStyle = zone.tint;
    roundRect(g, zone.xMin, zone.yMin, w, h, 90);
    g.fill();
  }

  // North ridge: slate rock shelf with strata bands and scree fans.
  g.beginPath();
  g.moveTo(760, 0);
  g.lineTo(WORLD.w, 0);
  g.lineTo(WORLD.w, 700);
  g.quadraticCurveTo(2600, 880, 2050, 800);
  g.quadraticCurveTo(1500, 720, 1080, 620);
  g.quadraticCurveTo(840, 420, 760, 0);
  g.closePath();
  g.fillStyle = 'rgba(128,148,168,.5)';
  g.fill();
  for (let i = 0; i < 46; i++) {
    const x = 900 + rnd() * 2400;
    const y = 40 + rnd() * 720;
    g.strokeStyle = `rgba(90,108,128,${0.16 + rnd() * 0.2})`;
    g.lineWidth = 5 + rnd() * 13;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 90 + rnd() * 160, y + (rnd() - 0.5) * 60, x + 220 + rnd() * 260, y + (rnd() - 0.5) * 90);
    g.stroke();
  }
  // Copper scree around the mine mouth — rust red against the slate.
  for (let i = 0; i < 7; i++) {
    g.fillStyle = `rgba(168,85,47,${0.16 + i * 0.045})`;
    blobPath(g, MINE_MOUTH.x - i * 14, MINE_MOUTH.y + 30 + i * 10, 470 - i * 52, 330 - i * 36, i * 1.7);
    g.fill();
  }
  for (let i = 0; i < 240; i++) {
    const a = rnd() * TAU;
    const r = Math.pow(rnd(), 0.6) * 430;
    const x = MINE_MOUTH.x + Math.cos(a) * r;
    const y = MINE_MOUTH.y + 40 + Math.sin(a) * r * 0.7;
    g.fillStyle = rnd() < 0.5 ? 'rgba(140,70,40,.55)' : 'rgba(196,116,66,.5)';
    ellipse(g, x, y, 4 + rnd() * 12, 3 + rnd() * 7);
    g.fill();
  }

  // Firefly Grove floor: deep forest texture in a wide dark pool.
  blobPath(g, 1560, 2080, 760, 430, 2.4, 0.12);
  textureFill(g, 'tex-forest', '#33563c', '#2c5236', 0.5, 0.45);
  blobPath(g, 1560, 2080, 560, 320, 4.1, 0.12);
  g.fillStyle = 'rgba(24,58,38,.4)';
  g.fill();
  // A spiral of pale stepping stones curling into the grove heart.
  for (let i = 0; i < 42; i++) {
    const t = i / 42;
    const a = t * TAU * 1.6 + 0.6;
    const r = 40 + t * 330;
    const x = GIANT_TREE.x + Math.cos(a) * r;
    const y = GIANT_TREE.y + Math.sin(a) * r * 0.72;
    g.fillStyle = 'rgba(216,204,172,.8)';
    ellipse(g, x, y, 17 - t * 5, 11 - t * 3);
    g.fill();
    g.strokeStyle = 'rgba(90,84,60,.5)';
    g.lineWidth = 2;
    g.stroke();
  }

  // Barleybrook fields: wheat blocks, ploughed earth and pasture, each
  // with furrow stripes so the farm reads as worked land from afar.
  const fields = [
    { x: 2380, y: 1080, w: 420, h: 260, kind: 'wheat' },
    { x: 2860, y: 1060, w: 430, h: 300, kind: 'plough' },
    { x: 2380, y: 1420, w: 300, h: 300, kind: 'pasture' },
    { x: 2960, y: 1460, w: 360, h: 240, kind: 'wheat' },
    { x: 2420, y: 1820, w: 470, h: 320, kind: 'wheat' },
    { x: 2960, y: 1800, w: 370, h: 380, kind: 'pasture' },
    { x: 2400, y: 2220, w: 560, h: 240, kind: 'plough' },
    { x: 3040, y: 2260, w: 300, h: 200, kind: 'wheat' },
  ];
  for (const f of fields) {
    g.save();
    roundRect(g, f.x, f.y, f.w, f.h, 26);
    g.clip();
    if (f.kind === 'wheat') {
      g.beginPath(); g.rect(f.x, f.y, f.w, f.h);
      textureFill(g, 'tex-wheat', '#dfa83e', '#e0a83c', 0.34, 0.4);
    } else if (f.kind === 'plough') {
      g.fillStyle = '#8a5f3d';
      g.fillRect(f.x, f.y, f.w, f.h);
    } else {
      g.fillStyle = '#86b45e';
      g.fillRect(f.x, f.y, f.w, f.h);
    }
    g.strokeStyle = f.kind === 'wheat' ? 'rgba(160,104,30,.4)' : 'rgba(70,48,26,.38)';
    g.lineWidth = 7;
    for (let x = f.x + 14; x < f.x + f.w; x += 30) {
      g.beginPath();
      g.moveTo(x, f.y - 6);
      g.lineTo(x + 12, f.y + f.h + 6);
      g.stroke();
    }
    g.restore();
    g.strokeStyle = 'rgba(96,74,40,.65)';
    g.lineWidth = 5;
    roundRect(g, f.x, f.y, f.w, f.h, 26);
    g.stroke();
    // Hedge dots along the field rim.
    for (let x = f.x + 18; x < f.x + f.w - 8; x += 44) {
      g.fillStyle = 'rgba(74,110,56,.85)';
      circle(g, x, f.y + 2, 11 + rnd() * 6);
      g.fill();
      circle(g, x + 16, f.y + f.h - 2, 10 + rnd() * 6);
      g.fill();
    }
  }

  // Chapel hill: a pale grassy knoll with a worn ring path.
  blobPath(g, 2280, 780, 330, 250, 1.1, 0.1);
  g.fillStyle = 'rgba(150,182,102,.55)';
  g.fill();
  blobPath(g, 2280, 780, 230, 172, 2.2, 0.1);
  g.fillStyle = 'rgba(172,200,118,.5)';
  g.fill();
  g.strokeStyle = 'rgba(226,208,168,.75)';
  g.lineWidth = 15;
  ellipse(g, 2280, 800, 168, 124);
  g.stroke();

  // Windmill knoll and lighthouse headland.
  blobPath(g, WINDMILL.x, WINDMILL.y + 30, 250, 180, 3.3, 0.12);
  g.fillStyle = 'rgba(158,188,106,.5)';
  g.fill();
  blobPath(g, LIGHTHOUSE.x, LIGHTHOUSE.y + 40, 260, 210, 5.0, 0.14);
  g.fillStyle = 'rgba(140,158,160,.55)';
  g.fill();

  // Sand beach hugging the coast, then the sea itself.
  const beachPath = (inset) => {
    g.beginPath();
    g.moveTo(-40, -40);
    for (let y = -40; y <= WORLD.h + 40; y += 60) g.lineTo(coastX(y) + inset, y);
    g.lineTo(-40, WORLD.h + 40);
    g.closePath();
  };
  beachPath(88);
  textureFill(g, 'tex-sand', '#e6d3a3', '#e6d3a3', 0.3, 0.4);
  beachPath(30);
  g.fillStyle = 'rgba(240,222,178,.85)';
  g.fill();
  beachPath(-6);
  textureFill(g, 'tex-water', '#2e7f9c', '#2e7f9c', 0.45, 0.5);
  // Deep-water gradient darkening toward the west edge.
  const seaGrad = g.createLinearGradient(0, 0, 430, 0);
  seaGrad.addColorStop(0, 'rgba(18,58,84,.72)');
  seaGrad.addColorStop(0.6, 'rgba(28,92,120,.34)');
  seaGrad.addColorStop(1, 'rgba(87,182,207,0)');
  beachPath(6);
  g.fillStyle = seaGrad;
  g.fill();
  // Foam scallops where water meets sand.
  g.strokeStyle = 'rgba(255,250,236,.8)';
  g.lineWidth = 5;
  g.beginPath();
  for (let y = 0; y <= WORLD.h; y += 46) {
    const x = coastX(y) - 8 + Math.sin(y * 0.05) * 7;
    if (y === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  // Static sparkle flecks on the water.
  for (let i = 0; i < 420; i++) {
    const y = rnd() * WORLD.h;
    const x = rnd() * (coastX(y) - 16);
    if (x < 8) continue;
    g.strokeStyle = `rgba(220,244,250,${0.14 + rnd() * 0.3})`;
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 12 + rnd() * 26, y);
    g.stroke();
  }

  // The river: sandy banks, water body, bright centre current.
  strokePath(g, RIVER, 118, 'rgba(230,211,163,.9)');
  strokePath(g, RIVER, 96, 'rgba(120,160,110,.55)');
  const waterPat = makePattern(g, 'tex-water', 0.45);
  strokePath(g, RIVER, 82, waterPat || '#3d93b2');
  strokePath(g, RIVER, 82, 'rgba(61,147,178,.42)');
  strokePath(g, RIVER, 34, 'rgba(140,205,226,.4)');
  // Stepping stones and a shallow ford south of the bridge.
  for (let i = 0; i < 7; i++) {
    const x = 742 + i * 17;
    const y = 1620 - i * 26 + (i % 2) * 14;
    g.fillStyle = '#b9b2a0';
    ellipse(g, x, y, 15, 10);
    g.fill();
    g.strokeStyle = 'rgba(80,76,62,.6)';
    g.lineWidth = 2;
    g.stroke();
  }

  // Harbor quay and ferry dock: plank decks reaching into the water.
  const pier = (x, y, w, h) => {
    g.save();
    g.fillStyle = 'rgba(38,44,66,.25)';
    roundRect(g, x + 8, y + 12, w, h, 8);
    g.fill();
    g.fillStyle = '#9a7648';
    roundRect(g, x, y, w, h, 8);
    g.fill();
    g.strokeStyle = 'rgba(84,58,30,.75)';
    g.lineWidth = 3;
    for (let px = x + 16; px < x + w - 6; px += 24) {
      g.beginPath(); g.moveTo(px, y + 4); g.lineTo(px, y + h - 4); g.stroke();
    }
    g.strokeStyle = '#6e4f2a';
    g.lineWidth = 5;
    roundRect(g, x, y, w, h, 8);
    g.stroke();
    g.fillStyle = '#5d4226';
    for (const [px, py] of [[x + 12, y + 12], [x + w - 12, y + 12], [x + 12, y + h - 12], [x + w - 12, y + h - 12]]) {
      circle(g, px, py, 7);
      g.fill();
    }
    g.restore();
  };
  pier(196, 1306, 268, 92);
  pier(220, 1588, 220, 76);
  pier(330, 1806, 256, 84);
  pier(268, 700, 190, 66);

  // Roads: wide dirt bed, darker worn edges, pale centre where feet fall.
  const dirtPat = makePattern(g, 'tex-dirt', 0.42);
  for (const road of ROADS) strokePath(g, road, 86, 'rgba(146,112,70,.5)');
  for (const road of ROADS) strokePath(g, road, 72, dirtPat || '#c9a86f');
  for (const road of ROADS) strokePath(g, road, 72, 'rgba(201,168,111,.4)');
  for (const road of ROADS) strokePath(g, road, 40, 'rgba(232,211,168,.5)');
  for (const road of ROADS) strokePath(g, road, 5, 'rgba(255,243,214,.4)', [4, 34]);
  // Short spurs from roads to every front door.
  for (const b of BUILDINGS) {
    strokePath(g, [[b.x, b.y + b.h / 2], [b.x + (b.x < PLAZA.x ? -30 : 30), b.y + b.h / 2 + 66]], 30, 'rgba(220,196,150,.55)');
  }

  // Mine-cart rails from the market siding up to Copperdeep.
  const railLine = [[1905, 1525], [2380, 1280], [2720, 920], [2920, 640]];
  strokePath(g, railLine, 17, 'rgba(96,74,50,.8)');
  for (let i = 0; i < railLine.length - 1; i++) {
    const [ax, ay] = railLine[i];
    const [bx, by] = railLine[i + 1];
    const len = dist(ax, ay, bx, by);
    const steps = Math.floor(len / 34);
    g.strokeStyle = 'rgba(70,50,30,.9)';
    g.lineWidth = 6;
    for (let sIdx = 0; sIdx <= steps; sIdx++) {
      const t = sIdx / steps;
      const x = lerp(ax, bx, t);
      const y = lerp(ay, by, t);
      const nx = (-(by - ay) / len) * 15;
      const ny = ((bx - ax) / len) * 15;
      g.beginPath();
      g.moveTo(x - nx, y - ny);
      g.lineTo(x + nx, y + ny);
      g.stroke();
    }
  }
  strokePath(g, railLine, 3, 'rgba(190,196,204,.9)');

  // The bridge over the river on the harbor road.
  g.save();
  g.translate(BRIDGE.x, BRIDGE.y);
  g.rotate(BRIDGE.angle);
  g.fillStyle = 'rgba(38,44,66,.3)';
  roundRect(g, -108, -30, 216, 84, 10);
  g.fill();
  g.fillStyle = '#a37c4c';
  roundRect(g, -112, -42, 224, 84, 10);
  g.fill();
  g.strokeStyle = 'rgba(84,58,30,.8)';
  g.lineWidth = 3;
  for (let x = -100; x <= 100; x += 20) {
    g.beginPath(); g.moveTo(x, -40); g.lineTo(x, 40); g.stroke();
  }
  g.fillStyle = '#7c5a34';
  g.fillRect(-112, -50, 224, 12);
  g.fillRect(-112, 38, 224, 12);
  g.fillStyle = '#5d4226';
  for (let x = -104; x <= 104; x += 26) {
    circle(g, x, -44, 5); g.fill();
    circle(g, x, 44, 5); g.fill();
  }
  g.restore();

  // Market plaza: cobbled ellipse, inlaid rings, fountain basin.
  ellipse(g, PLAZA.x, PLAZA.y, PLAZA.rx + 22, PLAZA.ry + 18);
  g.fillStyle = 'rgba(146,112,70,.55)';
  g.fill();
  ellipse(g, PLAZA.x, PLAZA.y, PLAZA.rx, PLAZA.ry);
  textureFill(g, 'tex-cobble', '#d9c9a8', '#d9c9a8', 0.3, 0.38);
  g.strokeStyle = 'rgba(150,120,78,.8)';
  g.lineWidth = 6;
  ellipse(g, PLAZA.x, PLAZA.y, PLAZA.rx - 16, PLAZA.ry - 14);
  g.stroke();
  g.strokeStyle = 'rgba(246,196,83,.5)';
  g.lineWidth = 4;
  ellipse(g, PLAZA.x, PLAZA.y, 150, 112);
  g.stroke();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    g.strokeStyle = 'rgba(150,120,78,.4)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(PLAZA.x + Math.cos(a) * 158, PLAZA.y + Math.sin(a) * 118);
    g.lineTo(PLAZA.x + Math.cos(a) * (PLAZA.rx - 30), PLAZA.y + Math.sin(a) * (PLAZA.ry - 26));
    g.stroke();
  }
  ellipse(g, PLAZA.x, PLAZA.y, 96, 74);
  g.fillStyle = '#b7a888';
  g.fill();
  ellipse(g, PLAZA.x, PLAZA.y, 82, 62);
  g.fillStyle = '#57a8c4';
  g.fill();

  // Garden plots and flower beds around the market cottages.
  const beds = [
    [1360, 1180], [2060, 1140], [1420, 1520], [2020, 1440], [1620, 950], [1860, 960],
  ];
  for (const [bx, by] of beds) {
    g.fillStyle = '#6e4f2a';
    roundRect(g, bx - 62, by - 30, 124, 60, 12);
    g.fill();
    for (let i = 0; i < 26; i++) {
      const x = bx - 52 + rnd() * 104;
      const y = by - 22 + rnd() * 44;
      g.fillStyle = ['#e2574c', '#f6c453', '#c97bb5', '#fff3d6', '#7ac74f'][(rnd() * 5) | 0];
      circle(g, x, y, 4.5 + rnd() * 3.5);
      g.fill();
    }
  }

  // World-edge treeline silhouettes so the valley feels enclosed.
  g.fillStyle = 'rgba(44,84,52,.9)';
  for (let x = 380; x < WORLD.w; x += 54) {
    circle(g, x + Math.sin(x) * 12, 16 + hash(x) * 22, 34 + hash(x * 2) * 22);
    g.fill();
    circle(g, x + Math.cos(x) * 12, WORLD.h - 14 - hash(x * 3) * 22, 34 + hash(x * 4) * 22);
    g.fill();
  }
  for (let y = 60; y < WORLD.h - 40; y += 54) {
    circle(g, WORLD.w - 14 - hash(y) * 20, y, 34 + hash(y * 2) * 22);
    g.fill();
  }

  terrainCanvas = canvas;
  terrainImageCount = loadedImages.size;
  terrainBuiltAt = typeof performance !== 'undefined' ? performance.now() : 0;
  terrainDirty = false;
  return canvas;
}

function terrain() {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (!terrainCanvas) return buildTerrain();
  // Re-bake when new textures landed, throttled so loading never stutters.
  if (terrainDirty && loadedImages.size !== terrainImageCount && now - terrainBuiltAt > 600) {
    return buildTerrain();
  }
  if (assetsReady() && loadedImages.size !== terrainImageCount) return buildTerrain();
  return terrainCanvas;
}

// ---------------------------------------------------------------------------
// Ground dressing drawn live (sways, glints) but only inside the viewport
// ---------------------------------------------------------------------------

function drawGroundDressing(g, S, view) {
  const time = S.time || 0;
  // Grass tufts: three blades leaning with a shared breeze.
  g.lineCap = 'round';
  for (const t of TUFTS) {
    if (!inView(t.x, t.y, view, 30)) continue;
    const sway = Math.sin(time * 1.6 + t.seed) * 2.2;
    g.strokeStyle = t.dry ? 'rgba(196,158,74,.85)' : 'rgba(84,138,62,.85)';
    g.lineWidth = 2.4;
    for (let b = -1; b <= 1; b++) {
      g.beginPath();
      g.moveTo(t.x + b * 4 * t.s, t.y);
      g.quadraticCurveTo(t.x + b * 6 * t.s + sway * 0.5, t.y - 9 * t.s, t.x + b * 8 * t.s + sway, t.y - 15 * t.s);
      g.stroke();
    }
  }
  // Flower dots with pale centres.
  for (const f of FLOWERS) {
    if (!inView(f.x, f.y, view, 24)) continue;
    const bob = Math.sin(time * 2 + f.seed) * 1.2;
    g.strokeStyle = 'rgba(84,138,62,.8)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(f.x, f.y + 5);
    g.lineTo(f.x, f.y - 4 * f.s + bob);
    g.stroke();
    g.fillStyle = f.c;
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * TAU + f.seed;
      circle(g, f.x + Math.cos(a) * 3.6 * f.s, f.y - 6 * f.s + bob + Math.sin(a) * 3.6 * f.s, 3 * f.s);
      g.fill();
    }
    g.fillStyle = '#fff3d6';
    circle(g, f.x, f.y - 6 * f.s + bob, 2.2 * f.s);
    g.fill();
  }
  // Bushes with optional berries.
  for (const b of BUSHES) {
    if (!inView(b.x, b.y, view, 60)) continue;
    groundShadow(g, b.x, b.y + 6, 26 * b.s, 9 * b.s, 0.16);
    const greens = ['#4d7d45', '#5d8f4f', '#6fa35c'];
    for (let i = 0; i < 5; i++) {
      const a = b.seed + i * 1.26;
      g.fillStyle = greens[i % 3];
      circle(g, b.x + Math.cos(a) * 13 * b.s, b.y - 8 * b.s + Math.sin(a) * 7 * b.s, (13 - i) * b.s + 6);
      g.fill();
    }
    if (b.berry) {
      g.fillStyle = '#c94f4f';
      for (let i = 0; i < 6; i++) {
        circle(g, b.x + (hash(b.seed * 10 + i) - 0.5) * 36 * b.s, b.y - 6 * b.s + (hash(b.seed * 20 + i) - 0.5) * 18 * b.s, 2.6);
        g.fill();
      }
    }
  }
  // Rocks: faceted slate, rust-stained near the mine.
  for (const r of ROCKS) {
    if (!inView(r.x, r.y, view, 60)) continue;
    groundShadow(g, r.x, r.y + 4, 20 * r.s, 7 * r.s, 0.2);
    g.fillStyle = r.rust ? '#9a6a52' : '#8b98a4';
    g.beginPath();
    g.moveTo(r.x - 20 * r.s, r.y + 6 * r.s);
    g.lineTo(r.x - 12 * r.s, r.y - 12 * r.s);
    g.lineTo(r.x + 2 * r.s, r.y - 18 * r.s);
    g.lineTo(r.x + 18 * r.s, r.y - 6 * r.s);
    g.lineTo(r.x + 20 * r.s, r.y + 6 * r.s);
    g.closePath();
    g.fill();
    g.fillStyle = r.rust ? 'rgba(196,116,66,.8)' : 'rgba(196,210,220,.85)';
    g.beginPath();
    g.moveTo(r.x - 12 * r.s, r.y - 12 * r.s);
    g.lineTo(r.x + 2 * r.s, r.y - 18 * r.s);
    g.lineTo(r.x + 8 * r.s, r.y - 4 * r.s);
    g.lineTo(r.x - 4 * r.s, r.y - 2 * r.s);
    g.closePath();
    g.fill();
  }
  // Reeds with cattail heads along water.
  for (const r of REEDS) {
    if (!inView(r.x, r.y, view, 40)) continue;
    const sway = Math.sin(time * 1.3 + r.seed) * 3;
    g.strokeStyle = 'rgba(96,140,84,.9)';
    g.lineWidth = 2.6;
    for (let b = -2; b <= 2; b++) {
      g.beginPath();
      g.moveTo(r.x + b * 5, r.y + 6);
      g.quadraticCurveTo(r.x + b * 6 + sway * 0.4, r.y - 18 * r.s, r.x + b * 7 + sway, r.y - 34 * r.s);
      g.stroke();
    }
    g.fillStyle = '#7c5a34';
    ellipse(g, r.x + sway, r.y - 36 * r.s, 3.4, 8 * r.s);
    g.fill();
  }
  // Grove mushrooms, some with softly glowing caps.
  for (const m of MUSHROOMS) {
    if (!inView(m.x, m.y, view, 36)) continue;
    g.fillStyle = '#efe3c8';
    g.fillRect(m.x - 2.6 * m.s, m.y - 9 * m.s, 5.2 * m.s, 10 * m.s);
    g.fillStyle = m.glowCap ? '#57b6a8' : '#c94f4f';
    g.beginPath();
    g.arc(m.x, m.y - 8 * m.s, 9 * m.s, Math.PI, 0);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,246,224,.9)';
    circle(g, m.x - 3.4 * m.s, m.y - 12 * m.s, 1.8 * m.s);
    g.fill();
    circle(g, m.x + 3.8 * m.s, m.y - 10.5 * m.s, 1.4 * m.s);
    g.fill();
  }
  // Stumps with growth rings.
  for (const s of STUMPS) {
    if (!inView(s.x, s.y, view, 40)) continue;
    groundShadow(g, s.x, s.y + 4, 16 * s.s, 6 * s.s, 0.18);
    g.fillStyle = '#8a6a42';
    ellipse(g, s.x, s.y, 15 * s.s, 9 * s.s);
    g.fill();
    g.fillStyle = '#d9bd8f';
    ellipse(g, s.x, s.y - 3 * s.s, 13 * s.s, 7.5 * s.s);
    g.fill();
    g.strokeStyle = 'rgba(138,106,66,.7)';
    g.lineWidth = 1.6;
    ellipse(g, s.x, s.y - 3 * s.s, 8 * s.s, 4.6 * s.s);
    g.stroke();
    ellipse(g, s.x, s.y - 3 * s.s, 4 * s.s, 2.4 * s.s);
    g.stroke();
  }
  // Fences: two rails on leaning posts.
  g.lineCap = 'round';
  for (const f of FENCES) {
    const mx = (f.ax + f.bx) / 2;
    const my = (f.ay + f.by) / 2;
    if (!inView(mx, my, view, 420)) continue;
    const len = dist(f.ax, f.ay, f.bx, f.by);
    const posts = Math.max(2, Math.round(len / 62));
    g.strokeStyle = '#8a6a42';
    g.lineWidth = 5;
    for (const lift of [16, 30]) {
      g.beginPath();
      g.moveTo(f.ax, f.ay - lift);
      g.lineTo(f.bx, f.by - lift);
      g.stroke();
    }
    g.strokeStyle = '#6e5232';
    g.lineWidth = 6;
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      const x = lerp(f.ax, f.bx, t);
      const y = lerp(f.ay, f.by, t);
      g.beginPath();
      g.moveTo(x, y + 4);
      g.lineTo(x + Math.sin(i * 2.4) * 2, y - 40);
      g.stroke();
    }
  }
  // Hay bales with spiral wrap.
  for (const h of HAYBALES) {
    if (!inView(h.x, h.y, view, 70)) continue;
    groundShadow(g, h.x, h.y + 8, 30 * h.s, 10 * h.s, 0.2);
    g.fillStyle = '#e3b959';
    ellipse(g, h.x, h.y, 30 * h.s, 24 * h.s);
    g.fill();
    g.strokeStyle = 'rgba(160,112,40,.75)';
    g.lineWidth = 3;
    for (const r of [0.78, 0.55, 0.32]) {
      ellipse(g, h.x, h.y, 30 * h.s * r, 24 * h.s * r);
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,230,160,.8)';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(h.x, h.y, 24 * h.s, Math.PI * 1.05, Math.PI * 1.55);
    g.stroke();
  }
  // Crates and barrels.
  for (const c of CRATES) {
    if (!inView(c.x, c.y, view, 60)) continue;
    const w = 34 * c.s;
    const lifts = c.stacked ? [0, -w * 0.82] : [0];
    for (const lift of lifts) {
      g.save();
      g.translate(c.x, c.y + lift);
      g.rotate(c.rot);
      groundShadow(g, 0, w * 0.52, w * 0.55, w * 0.18, 0.2);
      g.fillStyle = '#b08a54';
      roundRect(g, -w / 2, -w / 2, w, w, 4);
      g.fill();
      g.strokeStyle = '#7c5a34';
      g.lineWidth = 3;
      roundRect(g, -w / 2, -w / 2, w, w, 4);
      g.stroke();
      g.beginPath();
      g.moveTo(-w / 2, -w / 2); g.lineTo(w / 2, w / 2);
      g.moveTo(w / 2, -w / 2); g.lineTo(-w / 2, w / 2);
      g.stroke();
      g.restore();
    }
  }
  for (const b of BARRELS) {
    if (!inView(b.x, b.y, view, 50)) continue;
    const w = 27 * b.s;
    const h = 38 * b.s;
    groundShadow(g, b.x, b.y + 4, w * 0.62, 8 * b.s, 0.2);
    g.fillStyle = '#966f42';
    g.beginPath();
    g.moveTo(b.x - w / 2, b.y - h);
    g.quadraticCurveTo(b.x - w * 0.66, b.y - h / 2, b.x - w / 2, b.y);
    g.lineTo(b.x + w / 2, b.y);
    g.quadraticCurveTo(b.x + w * 0.66, b.y - h / 2, b.x + w / 2, b.y - h);
    g.closePath();
    g.fill();
    g.fillStyle = '#c49a62';
    ellipse(g, b.x, b.y - h, w / 2, 6 * b.s);
    g.fill();
    g.strokeStyle = 'rgba(70,50,30,.85)';
    g.lineWidth = 3.4;
    for (const t of [0.24, 0.76]) {
      g.beginPath();
      g.moveTo(b.x - w * 0.58, b.y - h * t);
      g.quadraticCurveTo(b.x, b.y - h * t + 5, b.x + w * 0.58, b.y - h * t);
      g.stroke();
    }
  }
  // Plaza benches facing the fountain.
  for (const bench of BENCHES) {
    if (!inView(bench.x, bench.y, view, 70)) continue;
    g.save();
    g.translate(bench.x, bench.y);
    g.rotate(bench.rot);
    groundShadow(g, 0, 8, 40, 10, 0.2);
    g.fillStyle = '#8a6a42';
    roundRect(g, -38, -8, 76, 13, 5);
    g.fill();
    g.fillStyle = '#a37c4c';
    roundRect(g, -38, -20, 76, 9, 4);
    g.fill();
    g.fillStyle = '#5d4226';
    g.fillRect(-32, 4, 8, 12);
    g.fillRect(24, 4, 8, 12);
    g.restore();
  }
  // Wooden way-signs at the junctions.
  for (const sign of SIGNS) {
    if (!inView(sign.x, sign.y, view, 90)) continue;
    groundShadow(g, sign.x, sign.y + 4, 20, 6, 0.2);
    g.fillStyle = '#6e5232';
    g.fillRect(sign.x - 3.5, sign.y - 44, 7, 48);
    g.font = `700 14px ${SANS}`;
    const w = g.measureText(sign.text).width + 24;
    g.fillStyle = '#a37c4c';
    roundRect(g, sign.x - w / 2, sign.y - 72, w, 30, 6);
    g.fill();
    g.strokeStyle = '#6e4f2a';
    g.lineWidth = 2.6;
    roundRect(g, sign.x - w / 2, sign.y - 72, w, 30, 6);
    g.stroke();
    g.fillStyle = '#fff3d6';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(sign.text, sign.x, sign.y - 56);
    g.textBaseline = 'alphabetic';
  }
  // Lantern posts (their glow joins the night pass).
  for (const lamp of LAMPS) {
    if (!inView(lamp.x, lamp.y, view, 70)) continue;
    drawLampPost(g, lamp, time);
  }
}

function drawLampPost(g, lamp, time) {
  groundShadow(g, lamp.x, lamp.y + 3, 15, 5, 0.2);
  g.strokeStyle = '#4a3a28';
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(lamp.x, lamp.y);
  g.lineTo(lamp.x, lamp.y - 62);
  g.quadraticCurveTo(lamp.x, lamp.y - 74, lamp.x + 14, lamp.y - 74);
  g.stroke();
  const sway = Math.sin(time * 1.8 + lamp.seed) * 2.4;
  const lx = lamp.x + 15 + sway;
  const ly = lamp.y - 58;
  g.strokeStyle = 'rgba(74,58,40,.9)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(lamp.x + 14, lamp.y - 74);
  g.lineTo(lx, ly - 12);
  g.stroke();
  g.fillStyle = '#f2a541';
  ellipse(g, lx, ly, 10, 13);
  g.fill();
  g.strokeStyle = 'rgba(146,84,20,.8)';
  g.lineWidth = 1.8;
  for (const t of [-0.55, 0, 0.55]) {
    g.beginPath();
    g.ellipse(lx, ly, Math.max(2.5, 10 * (1 - Math.abs(t))), 13, 0, 0, TAU);
    g.stroke();
  }
  g.fillStyle = '#8a5a1e';
  g.fillRect(lx - 5, ly - 16, 10, 5);
  g.fillRect(lx - 5, ly + 11, 10, 5);
}

// Animated water: drifting glints on sea and river inside the viewport.
function drawWaterShimmer(g, S, view) {
  const time = S.time || 0;
  g.save();
  g.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const seed = i * 37.7;
    const y = view.y + hash(seed) * view.h;
    const drift = ((time * 14 + hash(seed + 1) * 300) % 340) - 170;
    let x = view.x + hash(seed + 2) * view.w + drift;
    const onSea = x < coastX(y) - 24;
    const onRiver = riverDist(x, y) < 34;
    if (!onSea && !onRiver) continue;
    const twinkle = 0.25 + 0.55 * Math.abs(Math.sin(time * 1.7 + seed));
    g.strokeStyle = `rgba(225,248,252,${twinkle * 0.55})`;
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 16 + hash(seed + 3) * 30, y);
    g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------------------
// Quest guidance: golden route dashes and the objective pillar of light
// ---------------------------------------------------------------------------

function drawRoute(g, S) {
  const route = S.route;
  if (!route || route.length < 2) return;
  const time = S.time || 0;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const trace = () => {
    g.beginPath();
    g.moveTo(route[0].x, route[0].y);
    for (let i = 1; i < route.length; i++) g.lineTo(route[i].x, route[i].y);
  };
  g.strokeStyle = 'rgba(90,58,10,.55)';
  g.lineWidth = 11;
  g.setLineDash([2, 30]);
  g.lineDashOffset = -time * 56;
  trace();
  g.stroke();
  g.strokeStyle = GOLD;
  g.lineWidth = 7;
  trace();
  g.stroke();
  g.strokeStyle = 'rgba(255,246,224,.95)';
  g.lineWidth = 2.6;
  trace();
  g.stroke();
  g.setLineDash([]);
  // Flowing chevrons marching toward the objective.
  let total = 0;
  const segs = [];
  for (let i = 0; i < route.length - 1; i++) {
    const len = dist(route[i].x, route[i].y, route[i + 1].x, route[i + 1].y);
    segs.push(len);
    total += len;
  }
  if (total > 40) {
    const spacing = 150;
    const offset = (time * 110) % spacing;
    for (let d = offset; d < total; d += spacing) {
      let remain = d;
      let idx = 0;
      while (idx < segs.length && remain > segs[idx]) { remain -= segs[idx]; idx++; }
      if (idx >= segs.length) break;
      const a = route[idx];
      const b = route[idx + 1];
      const t = segs[idx] ? remain / segs[idx] : 0;
      const x = lerp(a.x, b.x, t);
      const y = lerp(a.y, b.y, t);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      g.fillStyle = 'rgba(255,214,110,.95)';
      g.beginPath();
      g.moveTo(15, 0);
      g.lineTo(-7, -10);
      g.lineTo(-2, 0);
      g.lineTo(-7, 10);
      g.closePath();
      g.fill();
      g.restore();
    }
  }
  g.restore();
}

function drawObjective(g, S, view) {
  const obj = S.objective;
  if (!obj) return;
  const time = S.time || 0;
  const { x, y } = obj;
  g.save();
  // Pillar of light, brighter toward its foot.
  const beam = g.createLinearGradient(x, y - 330, x, y);
  beam.addColorStop(0, 'rgba(255,214,110,0)');
  beam.addColorStop(0.65, 'rgba(255,214,110,.26)');
  beam.addColorStop(1, 'rgba(255,214,110,.62)');
  g.fillStyle = beam;
  g.beginPath();
  g.moveTo(x - 17, y);
  g.lineTo(x - 30, y - 330);
  g.lineTo(x + 30, y - 330);
  g.lineTo(x + 17, y);
  g.closePath();
  g.fill();
  // Rising motes inside the pillar.
  for (let i = 0; i < 12; i++) {
    const t = (hash(i * 9.3) + time * 0.16) % 1;
    const mx = x + Math.sin(i * 2.7 + time * 1.4) * 15 * (1 - t * 0.4);
    const my = y - t * 300;
    g.fillStyle = `rgba(255,230,160,${(1 - t) * 0.9})`;
    circle(g, mx, my, 2.6 + hash(i) * 2.4);
    g.fill();
  }
  // Pulsing ground rings.
  for (let i = 0; i < 2; i++) {
    const t = (time * 0.55 + i * 0.5) % 1;
    g.strokeStyle = `rgba(246,196,83,${(1 - t) * 0.85})`;
    g.lineWidth = 4.5 - t * 2.4;
    ellipse(g, x, y + 6, 26 + t * 66, 11 + t * 27);
    g.stroke();
  }
  g.fillStyle = 'rgba(255,214,110,.35)';
  ellipse(g, x, y + 6, 42, 17);
  g.fill();
  // Bobbing gold diamond marker.
  const bob = Math.sin(time * 2.6) * 7;
  g.save();
  g.translate(x, y - 118 + bob);
  g.rotate(Math.PI / 4);
  g.shadowColor = 'rgba(246,196,83,.9)';
  g.shadowBlur = 18;
  g.fillStyle = GOLD;
  g.fillRect(-13, -13, 26, 26);
  g.shadowBlur = 0;
  g.strokeStyle = '#8a5a1e';
  g.lineWidth = 3;
  g.strokeRect(-13, -13, 26, 26);
  g.fillStyle = CREAM;
  g.fillRect(-5, -5, 10, 10);
  g.restore();
  if (obj.name) drawLabel(g, obj.name, x, y - 162 + bob, view);
  g.restore();
}

// ---------------------------------------------------------------------------
// Buildings and landmarks
// ---------------------------------------------------------------------------

const BUILDING_SPRITES = {
  bakery: 'bld-bakery',
  smithy: 'bld-smithy',
  fishmarket: 'bld-fishmarket',
  netloft: 'bld-netloft',
  farmhouse: 'bld-farmhouse',
  chapel: 'bld-chapel',
};
const BUILDING_GLYPHS = {
  bakery: '🍞', inn: '🍺', smithy: '⚒', fishmarket: '🐟', netloft: '🕸',
  farmhouse: '🌾', barn: '🐴', chapel: '✦', mineoffice: '⛏',
  herbalist: '🌿', ferryman: '⚓', cottage: '🏮',
};

function drawWindow(g, x, y, w, h, lit, arched = false) {
  g.save();
  g.fillStyle = '#6e5232';
  if (arched) {
    g.beginPath();
    g.moveTo(x - w / 2 - 2, y + h / 2);
    g.lineTo(x - w / 2 - 2, y - h / 4);
    g.arc(x, y - h / 4, w / 2 + 2, Math.PI, 0);
    g.lineTo(x + w / 2 + 2, y + h / 2);
    g.closePath();
    g.fill();
  } else {
    roundRect(g, x - w / 2 - 2, y - h / 2 - 2, w + 4, h + 4, 4);
    g.fill();
  }
  g.fillStyle = lit ? '#ffd66e' : '#7fa8bc';
  if (arched) {
    g.beginPath();
    g.moveTo(x - w / 2, y + h / 2);
    g.lineTo(x - w / 2, y - h / 4);
    g.arc(x, y - h / 4, w / 2, Math.PI, 0);
    g.lineTo(x + w / 2, y + h / 2);
    g.closePath();
    g.fill();
  } else {
    roundRect(g, x - w / 2, y - h / 2, w, h, 3);
    g.fill();
  }
  g.strokeStyle = 'rgba(80,58,34,.85)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x, y - h / 2);
  g.lineTo(x, y + h / 2);
  g.moveTo(x - w / 2, y);
  g.lineTo(x + w / 2, y);
  g.stroke();
  g.restore();
}

function drawBuilding(g, b, S) {
  const time = S.time || 0;
  const night = S.night || 0;
  const footY = b.y + b.h / 2 + 14;
  const spriteKey = BUILDING_SPRITES[b.kind];
  const sprite = spriteKey ? assetImage(spriteKey) : null;
  groundShadow(g, b.x, footY, b.w * 0.62, b.h * 0.2, 0.26);
  // Stone foundation pad the building sits on.
  g.fillStyle = 'rgba(183,168,136,.85)';
  ellipse(g, b.x, footY - 4, b.w * 0.58, b.h * 0.22);
  g.fill();
  g.strokeStyle = 'rgba(130,114,86,.6)';
  g.lineWidth = 3;
  ellipse(g, b.x, footY - 4, b.w * 0.58, b.h * 0.22);
  g.stroke();

  if (sprite) {
    const height = b.h * 2.05 + 46;
    drawSprite(g, sprite, b.x, footY, height, false, b.w * 2.3);
    // Live sign board with the trade glyph, hung at the front corner,
    // plus the painted name plate the hand-drawn houses get.
    if (b.label) {
      drawHangingSign(g, b.x + b.w * 0.34, footY - b.h * 0.72, BUILDING_GLYPHS[b.kind] || '🏮', time);
      drawNamePlate(g, b.x, footY + 8, b.label);
    }
    if (b.kind === 'chapel') drawChapelGlow(g, b, night);
    return;
  }

  // Hand-drawn cottage: cream walls, timber frame, textured roof.
  const w = b.w;
  const wallH = b.h * 0.92;
  const wallTop = footY - wallH;
  const roofH = b.h * 0.78;
  const seed = b.seed || 1;
  g.fillStyle = b.wall;
  roundRect(g, b.x - w / 2, wallTop, w, wallH, 7);
  g.fill();
  // Warm wash on the sun side, cool shade on the east wall.
  const wallGrad = g.createLinearGradient(b.x - w / 2, 0, b.x + w / 2, 0);
  wallGrad.addColorStop(0, 'rgba(255,236,196,.35)');
  wallGrad.addColorStop(0.55, 'rgba(255,236,196,0)');
  wallGrad.addColorStop(1, 'rgba(70,80,110,.22)');
  g.fillStyle = wallGrad;
  roundRect(g, b.x - w / 2, wallTop, w, wallH, 7);
  g.fill();
  // Timber framing.
  g.strokeStyle = 'rgba(110,82,50,.85)';
  g.lineWidth = 5;
  roundRect(g, b.x - w / 2, wallTop, w, wallH, 7);
  g.stroke();
  g.lineWidth = 4;
  for (const fx of [-0.5, -0.17, 0.17, 0.5]) {
    g.beginPath();
    g.moveTo(b.x + fx * w, wallTop + 3);
    g.lineTo(b.x + fx * w, footY - 3);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(b.x - w / 2, wallTop + wallH * 0.45);
  g.lineTo(b.x + w / 2, wallTop + wallH * 0.45);
  g.stroke();
  // Stone footing course.
  g.fillStyle = '#a89a80';
  g.fillRect(b.x - w / 2, footY - 13, w, 13);
  g.strokeStyle = 'rgba(90,80,62,.6)';
  g.lineWidth = 2;
  for (let x = b.x - w / 2 + 16; x < b.x + w / 2; x += 24) {
    g.beginPath(); g.moveTo(x, footY - 13); g.lineTo(x, footY); g.stroke();
  }
  // Roof: trapezoid with overhang, shingle texture, ridge beam.
  const roofTop = wallTop - roofH;
  const ridgeHalf = w * 0.3;
  g.beginPath();
  g.moveTo(b.x - w / 2 - 17, wallTop + 7);
  g.lineTo(b.x - ridgeHalf, roofTop);
  g.lineTo(b.x + ridgeHalf, roofTop);
  g.lineTo(b.x + w / 2 + 17, wallTop + 7);
  g.closePath();
  textureFill(g, 'tex-roof', b.roof, b.roof, 0.62, 0.3);
  g.strokeStyle = 'rgba(60,40,26,.65)';
  g.lineWidth = 3.4;
  g.stroke();
  // Shingle rows.
  g.strokeStyle = 'rgba(40,26,18,.28)';
  g.lineWidth = 2.4;
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    const y = lerp(roofTop, wallTop + 7, t);
    const half = lerp(ridgeHalf, w / 2 + 17, t);
    g.beginPath();
    g.moveTo(b.x - half, y);
    g.lineTo(b.x + half, y);
    g.stroke();
  }
  g.strokeStyle = '#5d4226';
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(b.x - ridgeHalf - 6, roofTop);
  g.lineTo(b.x + ridgeHalf + 6, roofTop);
  g.stroke();
  // Chimney with drifting smoke puffs.
  const chimX = b.x + w * (seed % 2 ? 0.27 : -0.27);
  g.fillStyle = '#9a7a68';
  g.fillRect(chimX - 10, roofTop - 26, 20, 42);
  g.fillStyle = '#7c6052';
  g.fillRect(chimX - 13, roofTop - 32, 26, 9);
  for (let i = 0; i < 4; i++) {
    const t = (hash(seed * 13 + i * 7) + time * 0.09) % 1;
    const px = chimX + t * 34 + Math.sin(time * 0.9 + i * 2 + seed) * 5;
    const py = roofTop - 40 - t * 64;
    g.fillStyle = `rgba(240,238,244,${(1 - t) * 0.5})`;
    circle(g, px, py, 7 + t * 15);
    g.fill();
  }
  // Door with step, lantern bracket and flower boxes.
  const doorX = b.x + (seed % 3 - 1) * w * 0.2;
  g.fillStyle = '#7c5a34';
  roundRect(g, doorX - 15, footY - 54, 30, 54, 12);
  g.fill();
  g.strokeStyle = '#543c20';
  g.lineWidth = 3;
  roundRect(g, doorX - 15, footY - 54, 30, 54, 12);
  g.stroke();
  g.beginPath();
  g.moveTo(doorX, footY - 52);
  g.lineTo(doorX, footY - 2);
  g.stroke();
  g.fillStyle = GOLD;
  circle(g, doorX + 8, footY - 27, 3.4);
  g.fill();
  g.fillStyle = '#b7a888';
  roundRect(g, doorX - 22, footY - 4, 44, 9, 4);
  g.fill();
  // Windows either side of the door; they kindle as night falls.
  const lit = night > 0.25;
  drawWindow(g, b.x - w * 0.33, wallTop + wallH * 0.42, 24, 30, lit);
  drawWindow(g, b.x + w * 0.33, wallTop + wallH * 0.42, 24, 30, lit);
  for (const wx of [b.x - w * 0.33, b.x + w * 0.33]) {
    g.fillStyle = '#7c5a34';
    roundRect(g, wx - 17, wallTop + wallH * 0.42 + 17, 34, 10, 4);
    g.fill();
    for (let i = 0; i < 5; i++) {
      g.fillStyle = ['#e2574c', '#f6c453', '#c97bb5'][i % 3];
      circle(g, wx - 12 + i * 6, wallTop + wallH * 0.42 + 15, 3.6);
      g.fill();
    }
  }
  // Kind-specific dressing.
  if (b.kind === 'inn') drawInnDressing(g, b, footY, time);
  if (b.kind === 'barn') drawBarnDressing(g, b, footY);
  if (b.kind === 'mineoffice') drawMineOfficeDressing(g, b, footY);
  if (b.kind === 'herbalist') drawHerbalistDressing(g, b, footY, time);
  if (b.kind === 'ferryman') drawFerrymanDressing(g, b, footY);
  if (b.label) drawHangingSign(g, b.x + w * 0.42, wallTop + 16, BUILDING_GLYPHS[b.kind] || '🏮', time);
  // Name plate under the eaves for labelled buildings.
  if (b.label) drawNamePlate(g, b.x, footY + 8, b.label);
}

function drawNamePlate(g, x, y, label) {
  g.save();
  g.font = `700 15px ${DISPLAY}`;
  const tw = g.measureText(label).width + 22;
  g.fillStyle = 'rgba(62,42,22,.92)';
  roundRect(g, x - tw / 2, y, tw, 24, 8);
  g.fill();
  g.strokeStyle = 'rgba(246,196,83,.7)';
  g.lineWidth = 1.8;
  roundRect(g, x - tw / 2, y, tw, 24, 8);
  g.stroke();
  g.fillStyle = '#ffe9bd';
  g.textAlign = 'center';
  g.fillText(label, x, y + 17);
  g.restore();
}

function drawHangingSign(g, x, y, glyph, time) {
  const sway = Math.sin(time * 1.5 + x * 0.01) * 0.07;
  g.save();
  g.translate(x, y);
  g.strokeStyle = '#4a3a28';
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-16, -14);
  g.lineTo(16, -14);
  g.stroke();
  g.rotate(sway);
  g.strokeStyle = 'rgba(74,58,40,.9)';
  g.lineWidth = 2.2;
  g.beginPath();
  g.moveTo(-10, -14); g.lineTo(-10, -2);
  g.moveTo(10, -14); g.lineTo(10, -2);
  g.stroke();
  g.fillStyle = '#8a6a42';
  roundRect(g, -19, -2, 38, 38, 8);
  g.fill();
  g.strokeStyle = '#5d4226';
  g.lineWidth = 3;
  roundRect(g, -19, -2, 38, 38, 8);
  g.stroke();
  g.font = `21px ${SANS}`;
  g.textAlign = 'center';
  g.fillText(glyph, 0, 26);
  g.restore();
}

function drawChapelGlow(g, b, night) {
  // Stained-glass colours wash the chapel front after dark.
  if (night < 0.15) return;
  const cols = ['255,110,110', '255,214,110', '110,180,255', '150,230,160'];
  cols.forEach((c, i) => {
    glow(g, b.x - 36 + i * 24, b.y + 6, 52, night * 0.5, c);
  });
}

function drawInnDressing(g, b, footY, time) {
  // Striped awning over the inn door and a lantern string.
  const w = b.w;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#f4eedd' : '#c94f4f';
    g.beginPath();
    const x0 = b.x - w * 0.34 + i * (w * 0.68 / 8);
    g.moveTo(x0, footY - 66);
    g.lineTo(x0 + w * 0.68 / 8, footY - 66);
    g.lineTo(x0 + w * 0.68 / 8 + 5, footY - 46);
    g.lineTo(x0 + 5, footY - 46);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = 'rgba(74,44,10,.6)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(b.x - w * 0.5, footY - b.h * 0.92);
  g.quadraticCurveTo(b.x, footY - b.h * 0.92 + 34, b.x + w * 0.5, footY - b.h * 0.92);
  g.stroke();
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    const x = lerp(b.x - w * 0.5, b.x + w * 0.5, t);
    const y = footY - b.h * 0.92 + Math.sin(t * Math.PI) * 26 + 10 + Math.sin(time * 2 + i) * 1.6;
    g.fillStyle = ['#f6a83c', '#e2574c', '#ffd66e'][i % 3];
    ellipse(g, x, y, 6, 8);
    g.fill();
  }
}

function drawBarnDressing(g, b, footY) {
  // Big cross-braced barn doors and a hay loft hatch.
  g.fillStyle = '#a33f2e';
  roundRect(g, b.x - 34, footY - 76, 68, 76, 6);
  g.fill();
  g.strokeStyle = '#f4eedd';
  g.lineWidth = 5;
  roundRect(g, b.x - 34, footY - 76, 68, 76, 6);
  g.stroke();
  g.beginPath();
  g.moveTo(b.x - 34, footY - 76); g.lineTo(b.x + 34, footY);
  g.moveTo(b.x + 34, footY - 76); g.lineTo(b.x - 34, footY);
  g.moveTo(b.x, footY - 76); g.lineTo(b.x, footY);
  g.stroke();
  g.fillStyle = '#e3b959';
  roundRect(g, b.x - 16, footY - b.h * 0.92 - 6, 32, 26, 4);
  g.fill();
  g.strokeStyle = '#7c5a34';
  g.lineWidth = 3;
  roundRect(g, b.x - 16, footY - b.h * 0.92 - 6, 32, 26, 4);
  g.stroke();
}

function drawMineOfficeDressing(g, b, footY) {
  // Ore sacks, a pick rack and copper nuggets by the office door.
  for (let i = 0; i < 3; i++) {
    const x = b.x - b.w * 0.36 + i * 26;
    g.fillStyle = '#b39a72';
    ellipse(g, x, footY - 12, 15, 14);
    g.fill();
    g.fillStyle = '#c97b4a';
    circle(g, x - 5, footY - 24, 5);
    g.fill();
    circle(g, x + 5, footY - 25, 4.4);
    g.fill();
  }
  g.strokeStyle = '#6e5232';
  g.lineWidth = 4;
  g.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const x = b.x + b.w * 0.34 + i * 18;
    g.beginPath();
    g.moveTo(x, footY);
    g.lineTo(x + 8, footY - 44);
    g.stroke();
    g.strokeStyle = '#9aa6b0';
    g.beginPath();
    g.arc(x + 8, footY - 44, 13, Math.PI * 0.9, Math.PI * 1.9);
    g.stroke();
    g.strokeStyle = '#6e5232';
  }
}

function drawHerbalistDressing(g, b, footY, time) {
  // Hanging herb bundles and a bubbling green cauldron.
  for (let i = 0; i < 4; i++) {
    const x = b.x - b.w * 0.36 + i * 22;
    const sway = Math.sin(time * 1.7 + i * 1.4) * 2.4;
    g.strokeStyle = 'rgba(74,58,40,.9)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, footY - b.h * 0.8);
    g.lineTo(x + sway, footY - b.h * 0.8 + 16);
    g.stroke();
    g.fillStyle = ['#5f8f4f', '#7a9a4d', '#4d7d6a', '#8fae56'][i];
    ellipse(g, x + sway, footY - b.h * 0.8 + 28, 8, 14);
    g.fill();
  }
  const cx = b.x + b.w * 0.36;
  g.fillStyle = '#3c4048';
  ellipse(g, cx, footY - 14, 19, 15);
  g.fill();
  g.fillStyle = '#7ac74f';
  ellipse(g, cx, footY - 25, 16, 6);
  g.fill();
  for (let i = 0; i < 3; i++) {
    const t = (hash(i * 5.1) + time * 0.35) % 1;
    g.fillStyle = `rgba(170,240,150,${(1 - t) * 0.85})`;
    circle(g, cx + (hash(i * 8) - 0.5) * 20, footY - 28 - t * 26, 2.6 + t * 2.6);
    g.fill();
  }
}

function drawFerrymanDressing(g, b, footY) {
  // Coiled rope, a life ring and stacked oars.
  const cx = b.x - b.w * 0.36;
  g.strokeStyle = '#c9a86f';
  g.lineWidth = 5;
  for (const r of [15, 10, 5.5]) {
    ellipse(g, cx, footY - 8, r, r * 0.55);
    g.stroke();
  }
  const rx = b.x + b.w * 0.34;
  const ry = footY - 52;
  g.fillStyle = '#f4eedd';
  circle(g, rx, ry, 17);
  g.fill();
  g.fillStyle = b.wall;
  circle(g, rx, ry, 9);
  g.fill();
  g.fillStyle = '#c94f4f';
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.4;
    g.save();
    g.translate(rx + Math.cos(a) * 13, ry + Math.sin(a) * 13);
    g.rotate(a);
    g.fillRect(-5, -4, 10, 8);
    g.restore();
  }
  g.strokeStyle = '#8a6a42';
  g.lineWidth = 4.4;
  g.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const x = rx - 6 + i * 13;
    g.beginPath();
    g.moveTo(x, footY);
    g.lineTo(x + 10, footY - 52);
    g.stroke();
    g.fillStyle = '#a37c4c';
    ellipse(g, x + 12, footY - 58, 5, 11);
    g.fill();
  }
}

// Market stall: striped canopy, counter goods, corner lanterns.
function drawStall(g, stall, index, S) {
  const time = S.time || 0;
  const { x, y, c } = stall;
  groundShadow(g, x, y + 30, 58, 15, 0.24);
  // Counter and side crates.
  g.fillStyle = '#8a6a42';
  roundRect(g, x - 48, y + 2, 96, 34, 6);
  g.fill();
  g.fillStyle = '#a37c4c';
  roundRect(g, x - 52, y - 6, 104, 14, 5);
  g.fill();
  g.strokeStyle = 'rgba(84,58,30,.7)';
  g.lineWidth = 2.4;
  for (let px = x - 36; px <= x + 36; px += 18) {
    g.beginPath(); g.moveTo(px, y + 10); g.lineTo(px, y + 32); g.stroke();
  }
  // Goods change per stall: bread, fish, pots, greens, cloth, fruit.
  const goods = index % 6;
  for (let i = 0; i < 5; i++) {
    const gx = x - 36 + i * 18;
    const gy = y - 12 - (i % 2) * 4;
    if (goods === 0) { // loaves
      g.fillStyle = '#d99a4e';
      ellipse(g, gx, gy, 9, 6.4);
      g.fill();
      g.strokeStyle = 'rgba(146,92,36,.8)';
      g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(gx - 4, gy - 3); g.lineTo(gx + 1, gy - 5); g.stroke();
    } else if (goods === 1) { // fish on ice
      g.fillStyle = '#dceef2';
      ellipse(g, gx, gy + 3, 10, 5);
      g.fill();
      g.fillStyle = '#7fb6c9';
      ellipse(g, gx, gy, 9, 4.2);
      g.fill();
      g.beginPath();
      g.moveTo(gx + 8, gy);
      g.lineTo(gx + 14, gy - 5);
      g.lineTo(gx + 14, gy + 5);
      g.closePath();
      g.fill();
    } else if (goods === 2) { // clay pots
      g.fillStyle = ['#b5542f', '#96604a', '#a33f2e'][i % 3];
      ellipse(g, gx, gy, 7.4, 8.6);
      g.fill();
      g.fillRect(gx - 4, gy - 12, 8, 5);
    } else if (goods === 3) { // greens
      g.fillStyle = ['#5d8f4f', '#7ac74f', '#4d7d45'][i % 3];
      circle(g, gx, gy, 7.6);
      g.fill();
      g.fillStyle = 'rgba(255,246,224,.5)';
      circle(g, gx - 2.4, gy - 2.6, 2.6);
      g.fill();
    } else if (goods === 4) { // folded cloth
      g.fillStyle = ['#9a5fa0', '#3f7f8c', '#c94f4f', '#e0a83c', '#7a9a4d'][i];
      roundRect(g, gx - 8, gy - 5, 16, 9, 3);
      g.fill();
    } else { // fruit pyramid
      g.fillStyle = ['#e2574c', '#f29b4a', '#e0a83c'][i % 3];
      circle(g, gx, gy, 5.6);
      g.fill();
      if (i % 2 === 0) { circle(g, gx + 3, gy - 8, 5.2); g.fill(); }
    }
  }
  // Posts and striped canopy with scalloped valance.
  g.strokeStyle = '#6e5232';
  g.lineWidth = 5;
  g.lineCap = 'round';
  for (const px of [x - 50, x + 50]) {
    g.beginPath();
    g.moveTo(px, y + 34);
    g.lineTo(px, y - 52);
    g.stroke();
  }
  const canopyY = y - 52;
  for (let i = 0; i < 7; i++) {
    const x0 = x - 62 + i * (124 / 7);
    g.fillStyle = i % 2 ? '#f7ecd4' : c;
    g.beginPath();
    g.moveTo(x0, canopyY + 16);
    g.lineTo(x0 + 124 / 7, canopyY + 16);
    g.lineTo(x + (i - 3) * 7, canopyY - 26);
    g.closePath();
    g.fill();
  }
  g.fillStyle = c;
  for (let i = 0; i < 8; i++) {
    const vx = x - 54 + i * 15.4;
    g.beginPath();
    g.arc(vx, canopyY + 16, 8, 0, Math.PI);
    g.fill();
  }
  g.fillStyle = GOLD;
  circle(g, x, canopyY - 28, 5);
  g.fill();
  // Corner lanterns sway gently.
  for (const side of [-1, 1]) {
    const lx = x + side * 56 + Math.sin(time * 2 + index + side) * 2;
    const ly = canopyY + 30;
    g.fillStyle = '#f6a83c';
    ellipse(g, lx, ly, 6.4, 8.4);
    g.fill();
    g.fillStyle = '#8a5a1e';
    g.fillRect(lx - 3.4, ly - 11, 6.8, 3.6);
  }
}

// Plaza fountain: tiered stone, animated arcs and foam.
function drawFountain(g, S) {
  const time = S.time || 0;
  const { x, y } = PLAZA;
  groundShadow(g, x, y + 46, 88, 20, 0.22);
  g.fillStyle = '#b7a888';
  ellipse(g, x, y + 30, 92, 34);
  g.fill();
  g.fillStyle = '#cbbd9d';
  ellipse(g, x, y + 20, 92, 34);
  g.fill();
  const water = g.createRadialGradient(x, y + 14, 8, x, y + 18, 84);
  water.addColorStop(0, '#8fd0e4');
  water.addColorStop(1, '#3d93b2');
  g.fillStyle = water;
  ellipse(g, x, y + 18, 80, 28);
  g.fill();
  // Expanding ripple rings.
  for (let i = 0; i < 3; i++) {
    const t = (time * 0.4 + i / 3) % 1;
    g.strokeStyle = `rgba(240,252,255,${(1 - t) * 0.65})`;
    g.lineWidth = 2.4;
    ellipse(g, x, y + 18, 14 + t * 62, 5 + t * 21);
    g.stroke();
  }
  // Central column and upper bowl.
  g.fillStyle = '#a89a80';
  g.fillRect(x - 9, y - 52, 18, 72);
  g.fillStyle = '#cbbd9d';
  ellipse(g, x, y - 52, 42, 15);
  g.fill();
  g.fillStyle = '#6fc0d8';
  ellipse(g, x, y - 56, 35, 11);
  g.fill();
  g.fillStyle = '#a89a80';
  g.fillRect(x - 5, y - 84, 10, 30);
  g.fillStyle = GOLD;
  circle(g, x, y - 90, 8);
  g.fill();
  g.fillStyle = '#ffe9bd';
  circle(g, x - 2.6, y - 93, 2.8);
  g.fill();
  // Falling water arcs from the upper bowl, droplets on the way down.
  g.strokeStyle = 'rgba(190,235,248,.85)';
  g.lineWidth = 3;
  g.lineCap = 'round';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const reach = 30 + i * 17;
      g.beginPath();
      g.moveTo(x + side * 30, y - 52);
      g.quadraticCurveTo(x + side * (30 + reach), y - 34, x + side * (34 + reach), y + 16);
      g.stroke();
    }
  }
  for (let i = 0; i < 26; i++) {
    const t = (hash(i * 3.7) + time * 0.85) % 1;
    const side = i % 2 ? 1 : -1;
    const dx = side * (30 + t * 44 + hash(i) * 16);
    const dy = -52 + t * t * 72;
    g.fillStyle = `rgba(225,248,252,${0.95 - t * 0.4})`;
    circle(g, x + dx, y + dy, 2.4);
    g.fill();
  }
  // Coins glinting in the basin — wishes already made.
  for (let i = 0; i < 9; i++) {
    const a = hash(i * 7.9) * TAU;
    const r = 26 + hash(i * 3.1) * 44;
    g.fillStyle = 'rgba(255,214,110,.9)';
    ellipse(g, x + Math.cos(a) * r, y + 18 + Math.sin(a) * r * 0.34, 3.4, 2);
    g.fill();
  }
}

// Gullspire Light: painted sprite or hand tower, always a live beam.
function drawLighthouse(g, S) {
  const time = S.time || 0;
  const night = S.night || 0;
  const { x, y } = LIGHTHOUSE;
  const footY = y + 96;
  groundShadow(g, x, footY, 92, 24, 0.26);
  const sprite = assetImage('bld-lighthouse');
  let lampY;
  if (sprite) {
    const height = 330;
    drawSprite(g, sprite, x, footY, height, false, 300);
    lampY = footY - height * 0.86;
  } else {
    // Tapered red-and-white tower on a rocky plinth.
    g.fillStyle = '#8b98a4';
    blobPath(g, x, footY - 6, 96, 30, 1.4, 0.2);
    g.fill();
    const topY = y - 196;
    const bands = ['#c94f4f', '#f4eedd', '#c94f4f', '#f4eedd', '#c94f4f'];
    for (let i = 0; i < bands.length; i++) {
      const t0 = i / bands.length;
      const t1 = (i + 1) / bands.length;
      const y0 = lerp(footY - 14, topY, t0);
      const y1 = lerp(footY - 14, topY, t1);
      const w0 = lerp(46, 27, t0);
      const w1 = lerp(46, 27, t1);
      g.fillStyle = bands[i];
      g.beginPath();
      g.moveTo(x - w0, y0);
      g.lineTo(x - w1, y1);
      g.lineTo(x + w1, y1);
      g.lineTo(x + w0, y0);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = 'rgba(80,50,40,.5)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x - 46, footY - 14);
    g.lineTo(x - 27, topY);
    g.moveTo(x + 46, footY - 14);
    g.lineTo(x + 27, topY);
    g.stroke();
    // Keeper's door and slit windows.
    g.fillStyle = '#5d4226';
    roundRect(g, x - 12, footY - 52, 24, 40, 10);
    g.fill();
    for (let i = 0; i < 3; i++) {
      drawWindow(g, x, footY - 96 - i * 52, 13, 20, night > 0.2, true);
    }
    // Gallery deck, lamp room and cap.
    g.fillStyle = '#4a3a28';
    ellipse(g, x, topY, 40, 12);
    g.fill();
    g.fillStyle = '#ffe9a8';
    roundRect(g, x - 19, topY - 38, 38, 38, 6);
    g.fill();
    g.strokeStyle = '#4a3a28';
    g.lineWidth = 3.4;
    roundRect(g, x - 19, topY - 38, 38, 38, 6);
    g.stroke();
    g.beginPath();
    g.moveTo(x, topY - 38); g.lineTo(x, topY);
    g.moveTo(x - 19, topY - 19); g.lineTo(x + 19, topY - 19);
    g.stroke();
    g.fillStyle = '#37424e';
    g.beginPath();
    g.moveTo(x - 27, topY - 38);
    g.lineTo(x, topY - 72);
    g.lineTo(x + 27, topY - 38);
    g.closePath();
    g.fill();
    g.fillStyle = GOLD;
    circle(g, x, topY - 76, 5);
    g.fill();
    lampY = topY - 19;
  }
  // Rotating double beam — faint by day, sweeping bright at night.
  const beamStrength = 0.1 + night * 0.75 + (S.dusk || 0) * 0.3;
  const ang = time * 0.32;
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const dir of [ang, ang + Math.PI]) {
    const grad = g.createRadialGradient(x, lampY, 6, x, lampY, 560);
    grad.addColorStop(0, `rgba(255,236,170,${0.5 * beamStrength})`);
    grad.addColorStop(1, 'rgba(255,236,170,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x, lampY);
    g.arc(x, lampY, 560, dir - 0.11, dir + 0.11);
    g.closePath();
    g.fill();
  }
  g.restore();
  glow(g, x, lampY, 66, 0.35 + night * 0.65);
  g.fillStyle = '#fff3c4';
  circle(g, x, lampY, 9);
  g.fill();
  drawLabel(g, 'Gullspire Light', x, footY + 34, S.view);
}

// Old Moth Windmill: stone tower, turning lattice sails, flour sacks.
function drawWindmill(g, S) {
  const time = S.time || 0;
  const night = S.night || 0;
  const { x, y } = WINDMILL;
  const footY = y + 92;
  groundShadow(g, x, footY, 86, 22, 0.26);
  // Tapered tower with warm plaster and stone base.
  const topY = y - 128;
  g.fillStyle = '#efe0c2';
  g.beginPath();
  g.moveTo(x - 52, footY);
  g.lineTo(x - 33, topY);
  g.lineTo(x + 33, topY);
  g.lineTo(x + 52, footY);
  g.closePath();
  g.fill();
  const shade = g.createLinearGradient(x - 52, 0, x + 52, 0);
  shade.addColorStop(0, 'rgba(255,236,196,.4)');
  shade.addColorStop(1, 'rgba(70,80,110,.25)');
  g.fillStyle = shade;
  g.beginPath();
  g.moveTo(x - 52, footY);
  g.lineTo(x - 33, topY);
  g.lineTo(x + 33, topY);
  g.lineTo(x + 52, footY);
  g.closePath();
  g.fill();
  g.fillStyle = '#a89a80';
  g.fillRect(x - 54, footY - 20, 108, 20);
  g.strokeStyle = 'rgba(110,82,50,.7)';
  g.lineWidth = 3.4;
  g.beginPath();
  g.moveTo(x - 52, footY);
  g.lineTo(x - 33, topY);
  g.moveTo(x + 52, footY);
  g.lineTo(x + 33, topY);
  g.stroke();
  // Thatched cap.
  g.fillStyle = '#8a6a42';
  g.beginPath();
  g.moveTo(x - 46, topY + 6);
  g.quadraticCurveTo(x, topY - 78, x + 46, topY + 6);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(90,64,34,.6)';
  g.lineWidth = 2.6;
  for (let i = -3; i <= 3; i++) {
    g.beginPath();
    g.moveTo(x + i * 13, topY + 4);
    g.quadraticCurveTo(x + i * 8, topY - 34, x + i * 3, topY - 62);
    g.stroke();
  }
  // Door, windows, grain sacks and a hand cart.
  g.fillStyle = '#7c5a34';
  roundRect(g, x - 15, footY - 58, 30, 58, 12);
  g.fill();
  g.strokeStyle = '#543c20';
  g.lineWidth = 3;
  roundRect(g, x - 15, footY - 58, 30, 58, 12);
  g.stroke();
  drawWindow(g, x, y - 58, 20, 26, night > 0.25, true);
  drawWindow(g, x - 30, footY - 66, 17, 22, night > 0.25);
  for (let i = 0; i < 3; i++) {
    const sx = x + 58 + (i % 2) * 26;
    const sy = footY - 12 - Math.floor(i / 2) * 24;
    g.fillStyle = '#d9bd8f';
    ellipse(g, sx, sy, 17, 15);
    g.fill();
    g.strokeStyle = 'rgba(138,106,66,.7)';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(sx - 8, sy - 13);
    g.quadraticCurveTo(sx, sy - 7, sx + 8, sy - 13);
    g.stroke();
  }
  // Four lattice sails turning slowly in the ridge wind.
  const hubY = topY - 26;
  const rot = time * 0.42;
  g.save();
  g.translate(x, hubY);
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate(rot + i * Math.PI / 2);
    g.strokeStyle = '#6e5232';
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -132);
    g.stroke();
    // Canvas panel on one side of the spar.
    g.fillStyle = 'rgba(247,236,212,.94)';
    g.beginPath();
    g.moveTo(5, -126);
    g.lineTo(40, -116);
    g.lineTo(34, -34);
    g.lineTo(5, -40);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(140,110,70,.75)';
    g.lineWidth = 2.4;
    g.stroke();
    for (let rIdx = 1; rIdx <= 3; rIdx++) {
      const ry = -40 - rIdx * 21;
      g.beginPath();
      g.moveTo(5, ry);
      g.lineTo(36 - rIdx, ry + 4);
      g.stroke();
    }
    g.restore();
  }
  g.fillStyle = '#5d4226';
  circle(g, 0, 0, 13);
  g.fill();
  g.fillStyle = GOLD;
  circle(g, 0, 0, 6);
  g.fill();
  g.restore();
  drawLabel(g, 'Old Moth Windmill', x, footY + 34, S.view);
}

// The grove's giant tree: sprite or a vast hand-drawn canopy with lanterns.
function drawGiantTree(g, S) {
  const time = S.time || 0;
  const night = S.night || 0;
  const { x, y } = GIANT_TREE;
  const footY = y + 66;
  groundShadow(g, x, footY, 150, 34, 0.3);
  const sprite = assetImage('spr-giant-tree');
  if (sprite) {
    g.save();
    g.beginPath();
    g.moveTo(x - 196, footY + 4);
    g.quadraticCurveTo(x - 210, y - 210, x - 96, y - 322);
    g.quadraticCurveTo(x, y - 392, x + 96, y - 322);
    g.quadraticCurveTo(x + 210, y - 210, x + 196, footY + 4);
    g.closePath();
    g.clip();
    drawSprite(g, sprite, x, footY, 396, false, 420);
    g.restore();
  } else {
    // Massive gnarled trunk with root flares and a hollow door.
    g.fillStyle = '#6e5232';
    g.beginPath();
    g.moveTo(x - 54, footY);
    g.quadraticCurveTo(x - 40, y - 90, x - 26, y - 190);
    g.lineTo(x + 26, y - 190);
    g.quadraticCurveTo(x + 42, y - 90, x + 56, footY);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(52,38,22,.65)';
    g.lineWidth = 4;
    for (const off of [-30, -12, 8, 28]) {
      g.beginPath();
      g.moveTo(x + off, footY - 6);
      g.quadraticCurveTo(x + off * 0.7, y - 80, x + off * 0.55, y - 180);
      g.stroke();
    }
    g.fillStyle = '#543c20';
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(x + side * 44, footY);
      g.quadraticCurveTo(x + side * 104, footY - 8, x + side * 128, footY + 8);
      g.lineTo(x + side * 60, footY + 10);
      g.closePath();
      g.fill();
    }
    // Hollow with a warm interior glow.
    g.fillStyle = '#2e2114';
    g.beginPath();
    g.moveTo(x - 20, footY);
    g.lineTo(x - 20, footY - 52);
    g.arc(x, footY - 52, 20, Math.PI, 0);
    g.lineTo(x + 20, footY);
    g.closePath();
    g.fill();
    glow(g, x, footY - 34, 44, 0.35 + night * 0.6);
    // Layered canopy blobs, deep grove greens with warm rims.
    const canopy = [
      [0, -300, 150], [-118, -252, 104], [118, -252, 104], [-64, -338, 104],
      [70, -340, 108], [0, -228, 118], [-150, -196, 76], [152, -196, 76],
    ];
    const greens = ['#2c5a3c', '#35704a', '#41855a', '#2f6544'];
    canopy.forEach(([ox, oy, r], i) => {
      g.fillStyle = greens[i % greens.length];
      circle(g, x + ox, y + oy, r);
      g.fill();
    });
    g.strokeStyle = 'rgba(190,230,170,.5)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(x - 20, y - 310, 138, Math.PI * 0.95, Math.PI * 1.5);
    g.stroke();
    // Hanging vines.
    g.strokeStyle = 'rgba(70,130,80,.85)';
    g.lineWidth = 3;
    for (let i = 0; i < 9; i++) {
      const vx = x - 150 + i * 38;
      const len = 60 + hash(i * 4.4) * 80;
      const sway = Math.sin(time * 1.1 + i * 1.3) * 6;
      g.beginPath();
      g.moveTo(vx, y - 210 + Math.abs(i - 4) * 12);
      g.quadraticCurveTo(vx + sway, y - 210 + len * 0.6, vx + sway * 1.6, y - 210 + len);
      g.stroke();
      g.fillStyle = '#5d9a5f';
      ellipse(g, vx + sway * 1.6, y - 206 + len, 7, 10);
      g.fill();
    }
  }
  // Paper lanterns strung in the branches, lit day and night.
  for (let i = 0; i < 11; i++) {
    const a = hash(i * 6.1) * TAU;
    const r = 60 + hash(i * 2.9) * 130;
    const lx = x + Math.cos(a) * r;
    const ly = y - 250 + Math.sin(a) * r * 0.55 + Math.sin(time * 1.6 + i * 2) * 3;
    g.strokeStyle = 'rgba(52,38,22,.7)';
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(lx, ly - 26);
    g.lineTo(lx, ly - 10);
    g.stroke();
    g.fillStyle = ['#f6a83c', '#e2574c', '#ffd66e', '#7ac7d9'][i % 4];
    ellipse(g, lx, ly, 10, 13);
    g.fill();
    if (night > 0.1) glow(g, lx, ly, 42, night * 0.75);
  }
  drawLabel(g, 'Firefly Grove', x, footY + 36, S.view);
}

// Copperdeep Mine: timbered adit in a rust hill, crystals, ore cart.
function drawMine(g, S) {
  const time = S.time || 0;
  const night = S.night || 0;
  const { x, y } = MINE_MOUTH;
  const footY = y + 84;
  groundShadow(g, x, footY, 150, 30, 0.28);
  // Rocky hill shoulder.
  g.fillStyle = '#8a6a58';
  blobPath(g, x, y - 26, 196, 138, 2.8, 0.14);
  g.fill();
  g.fillStyle = '#9a7a64';
  blobPath(g, x - 26, y - 56, 150, 104, 4.4, 0.14);
  g.fill();
  g.strokeStyle = 'rgba(96,64,44,.55)';
  g.lineWidth = 5;
  for (let i = 0; i < 6; i++) {
    const sx = x - 140 + i * 52;
    g.beginPath();
    g.moveTo(sx, y - 118 + Math.abs(i - 2.5) * 16);
    g.quadraticCurveTo(sx + 22, y - 60, sx + 8, y + 6);
    g.stroke();
  }
  // Timbered tunnel mouth with darkness and a lantern inside.
  g.fillStyle = '#241a12';
  g.beginPath();
  g.moveTo(x - 58, footY);
  g.lineTo(x - 58, y - 34);
  g.arc(x, y - 34, 58, Math.PI, 0);
  g.lineTo(x + 58, footY);
  g.closePath();
  g.fill();
  const inner = g.createRadialGradient(x, y + 6, 6, x, y + 6, 86);
  inner.addColorStop(0, 'rgba(255,190,90,.5)');
  inner.addColorStop(1, 'rgba(255,190,90,0)');
  g.fillStyle = inner;
  circle(g, x, y + 6, 86);
  g.fill();
  g.strokeStyle = '#6e5232';
  g.lineWidth = 13;
  g.beginPath();
  g.moveTo(x - 64, footY);
  g.lineTo(x - 64, y - 34);
  g.arc(x, y - 34, 64, Math.PI, 0);
  g.lineTo(x + 64, footY);
  g.stroke();
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(x - 78, y - 58);
  g.lineTo(x + 78, y - 58);
  g.stroke();
  // Copper crystals glittering in the spoil.
  for (let i = 0; i < 14; i++) {
    const cx = x - 150 + hash(i * 3.3) * 300;
    const cy = footY - 8 - hash(i * 7.1) * 66;
    if (Math.abs(cx - x) < 72 && cy > y - 60) continue;
    const tw = 0.55 + 0.45 * Math.sin(time * 2.4 + i * 1.9);
    g.fillStyle = `rgba(110,220,205,${0.55 + tw * 0.4})`;
    g.beginPath();
    g.moveTo(cx, cy - 15);
    g.lineTo(cx + 6, cy);
    g.lineTo(cx, cy + 5);
    g.lineTo(cx - 6, cy);
    g.closePath();
    g.fill();
  }
  // Ore cart on short rails spilling from the mouth.
  const cartX = x - 6;
  const cartY = footY + 26;
  g.strokeStyle = 'rgba(70,50,30,.9)';
  g.lineWidth = 5;
  for (const off of [-16, 16]) {
    g.beginPath();
    g.moveTo(x + off, footY - 4);
    g.lineTo(cartX + off * 1.4, cartY + 16);
    g.stroke();
  }
  g.fillStyle = '#5a4a3a';
  g.beginPath();
  g.moveTo(cartX - 34, cartY - 26);
  g.lineTo(cartX + 34, cartY - 26);
  g.lineTo(cartX + 26, cartY + 8);
  g.lineTo(cartX - 26, cartY + 8);
  g.closePath();
  g.fill();
  g.strokeStyle = '#3c2f22';
  g.lineWidth = 3.4;
  g.stroke();
  for (let i = 0; i < 7; i++) {
    g.fillStyle = i % 2 ? '#c97b4a' : '#8b98a4';
    circle(g, cartX - 22 + i * 7.4, cartY - 30 - hash(i * 5) * 8, 7);
    g.fill();
  }
  g.fillStyle = '#2e2a26';
  circle(g, cartX - 19, cartY + 14, 9);
  g.fill();
  circle(g, cartX + 19, cartY + 14, 9);
  g.fill();
  g.fillStyle = '#9aa6b0';
  circle(g, cartX - 19, cartY + 14, 3.4);
  g.fill();
  circle(g, cartX + 19, cartY + 14, 3.4);
  g.fill();
  // Warning lantern pair flanking the adit.
  for (const side of [-1, 1]) {
    const lx = x + side * 88;
    const ly = y - 18 + Math.sin(time * 2 + side) * 2;
    g.fillStyle = '#f6a83c';
    ellipse(g, lx, ly, 9, 12);
    g.fill();
    if (night > 0.1) glow(g, lx, ly, 48, night * 0.8);
  }
  drawLabel(g, 'Copperdeep Mine', x, footY + 58, S.view);
}

// Harbor sailboats bobbing at anchor, sprite or hand-drawn hulls.
function drawBoat(g, boat, S) {
  const time = S.time || 0;
  const bob = Math.sin(time * 1.25 + boat.phase) * 5;
  const rock = Math.sin(time * 0.9 + boat.phase) * 0.035;
  const { x } = boat;
  const y = boat.y + bob;
  g.save();
  // Wake rings.
  g.strokeStyle = 'rgba(230,248,252,.5)';
  g.lineWidth = 2.6;
  for (let i = 0; i < 2; i++) {
    const t = (time * 0.3 + boat.phase + i * 0.5) % 1;
    ellipse(g, x, boat.y + 26, 46 * boat.s + t * 40, 11 + t * 9);
    g.globalAlpha = (1 - t) * 0.7;
    g.stroke();
  }
  g.globalAlpha = 1;
  g.translate(x, y);
  g.rotate(rock);
  if (boat.flip) g.scale(-1, 1);
  g.scale(boat.s, boat.s);
  const sprite = assetImage('spr-sailboat');
  if (sprite) {
    drawSprite(g, sprite, 0, 30, 168);
  } else {
    // Hull with painted stripe.
    g.fillStyle = '#7c5a34';
    g.beginPath();
    g.moveTo(-58, 8);
    g.quadraticCurveTo(-44, 34, 0, 36);
    g.quadraticCurveTo(46, 34, 62, 2);
    g.lineTo(50, -4);
    g.lineTo(-48, -4);
    g.closePath();
    g.fill();
    g.fillStyle = '#c94f4f';
    g.beginPath();
    g.moveTo(-56, 6);
    g.quadraticCurveTo(0, 18, 60, 0);
    g.lineTo(56, 8);
    g.quadraticCurveTo(0, 26, -50, 13);
    g.closePath();
    g.fill();
    g.fillStyle = '#a37c4c';
    g.fillRect(-50, -9, 104, 7);
    // Mast, boom, main and jib sails with a warm seam.
    g.strokeStyle = '#5d4226';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-4, -6);
    g.lineTo(-4, -122);
    g.moveTo(-4, -14);
    g.lineTo(46, -8);
    g.stroke();
    const billow = Math.sin(time * 1.6 + boat.phase) * 5;
    g.fillStyle = '#f7ecd4';
    g.beginPath();
    g.moveTo(0, -118);
    g.quadraticCurveTo(38 + billow, -70, 44, -14);
    g.lineTo(0, -14);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(160,128,84,.7)';
    g.lineWidth = 2.4;
    g.stroke();
    g.fillStyle = '#efe0c2';
    g.beginPath();
    g.moveTo(-9, -112);
    g.quadraticCurveTo(-40 - billow, -64, -46, -12);
    g.lineTo(-9, -12);
    g.closePath();
    g.fill();
    g.stroke();
    // Pennant and stern lantern.
    g.fillStyle = '#e2574c';
    g.beginPath();
    g.moveTo(-4, -122);
    g.lineTo(20 + billow, -116);
    g.lineTo(-4, -109);
    g.closePath();
    g.fill();
    g.fillStyle = '#f6a83c';
    ellipse(g, -52, -16, 6, 8);
    g.fill();
  }
  g.restore();
}

// Trees: painted sprite for round trees, hand pines and blossom trees.
function drawTree(g, tree, S) {
  const time = S.time || 0;
  const { x, y, s, kind } = tree;
  // Canopy near the courier fades so the player is never buried in leaves.
  const nearPlayer = S.player ? dist(x, y, S.player.x, S.player.y) : 999;
  if (nearPlayer < 110) {
    g.save();
    g.globalAlpha = 0.32 + 0.68 * Math.max(0, (nearPlayer - 40) / 70);
    drawTreeBody(g, tree, S);
    g.restore();
    return;
  }
  drawTreeBody(g, tree, S);
}

function drawTreeBody(g, tree, S) {
  const time = S.time || 0;
  const { x, y, s, kind } = tree;
  groundShadow(g, x, y + 6, 44 * s, 13 * s, 0.24);
  const sprite = kind === 'round' ? assetImage('spr-tree') : null;
  if (sprite) {
    drawSprite(g, sprite, x, y + 10, 132 * s, tree.flip);
    return;
  }
  const sway = Math.sin(time * 1.15 + tree.seed) * 2.4 * s;
  // Trunk with a branch fork.
  g.strokeStyle = '#6e5232';
  g.lineCap = 'round';
  g.lineWidth = 13 * s;
  g.beginPath();
  g.moveTo(x, y + 8);
  g.quadraticCurveTo(x + sway * 0.3, y - 34 * s, x + sway * 0.6, y - 62 * s);
  g.stroke();
  g.lineWidth = 7 * s;
  g.beginPath();
  g.moveTo(x + sway * 0.4, y - 42 * s);
  g.quadraticCurveTo(x - 24 * s, y - 58 * s, x - 36 * s + sway, y - 80 * s);
  g.moveTo(x + sway * 0.5, y - 50 * s);
  g.quadraticCurveTo(x + 26 * s, y - 64 * s, x + 38 * s + sway, y - 84 * s);
  g.stroke();
  if (kind === 'pine') {
    const tiers = [[64, -58], [50, -92], [35, -124], [20, -152]];
    const greens = ['#33563c', '#3d6a48', '#478054', '#528c5e'];
    tiers.forEach(([half, oy], i) => {
      g.fillStyle = greens[i];
      g.beginPath();
      g.moveTo(x + sway - half * s, y + oy * s);
      g.quadraticCurveTo(x + sway, y + (oy - 34) * s, x + sway + half * s, y + oy * s);
      g.quadraticCurveTo(x + sway + half * 0.4 * s, y + (oy + 12) * s, x + sway, y + (oy + 8) * s);
      g.quadraticCurveTo(x + sway - half * 0.4 * s, y + (oy + 12) * s, x + sway - half * s, y + oy * s);
      g.closePath();
      g.fill();
    });
    g.fillStyle = 'rgba(255,236,196,.5)';
    circle(g, x + sway - 8 * s, y - 158 * s, 5 * s);
    g.fill();
    return;
  }
  const palette = kind === 'blossom'
    ? ['#e8a7bf', '#f2bfd2', '#f7d3df', '#e29ab4']
    : ['#4d7d45', '#5d8f4f', '#6fa35c', '#55854b'];
  const blobs = [
    [0, -104, 52], [-42, -82, 38], [42, -82, 38], [-20, -124, 40], [24, -126, 42], [0, -76, 42],
  ];
  blobs.forEach(([ox, oy, r], i) => {
    g.fillStyle = palette[i % palette.length];
    circle(g, x + (ox + sway) * s, y + oy * s, r * s);
    g.fill();
  });
  // Warm rim light on the sun side, fruit or blossom flecks throughout.
  g.strokeStyle = kind === 'blossom' ? 'rgba(255,240,246,.8)' : 'rgba(205,238,170,.65)';
  g.lineWidth = 4.4 * s;
  g.beginPath();
  g.arc(x + sway * s - 8 * s, y - 108 * s, 50 * s, Math.PI * 0.95, Math.PI * 1.52);
  g.stroke();
  for (let i = 0; i < 9; i++) {
    const a = hash(tree.seed * 10 + i) * TAU;
    const r = (18 + hash(tree.seed * 20 + i) * 40) * s;
    g.fillStyle = kind === 'blossom' ? 'rgba(255,246,250,.9)' : 'rgba(226,87,76,.85)';
    circle(g, x + sway * s + Math.cos(a) * r, y - 102 * s + Math.sin(a) * r * 0.8, 3.2 * s);
    g.fill();
  }
}

// ---------------------------------------------------------------------------
// The cast: collectible lanterns, vehicles, townsfolk, monsters, courier
// ---------------------------------------------------------------------------

function drawCollectibleLantern(g, lantern, S) {
  const time = S.time || 0;
  const bob = Math.sin(time * 2.2 + (lantern.phase || 0)) * 6;
  const x = lantern.x;
  const y = lantern.y + bob;
  groundShadow(g, lantern.x, lantern.y + 26, 20, 6, 0.2);
  glow(g, x, y, 54, 0.55 + (S.night || 0) * 0.45);
  const sprite = assetImage('spr-lantern');
  if (sprite) {
    drawSprite(g, sprite, x, y + 24, 56);
  } else {
    g.strokeStyle = 'rgba(90,58,20,.9)';
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(x, y - 34);
    g.lineTo(x, y - 20);
    g.stroke();
    const body = g.createRadialGradient(x - 5, y - 6, 3, x, y, 24);
    body.addColorStop(0, '#ffe9a8');
    body.addColorStop(0.6, '#f6a83c');
    body.addColorStop(1, '#e07f2e');
    g.fillStyle = body;
    ellipse(g, x, y, 17, 21);
    g.fill();
    g.strokeStyle = 'rgba(146,84,20,.75)';
    g.lineWidth = 1.8;
    for (const t of [-0.62, -0.3, 0, 0.3, 0.62]) {
      g.beginPath();
      g.ellipse(x, y, Math.max(2.6, 17 * Math.sqrt(1 - t * t)), 21, 0, 0, TAU);
      g.stroke();
    }
    g.fillStyle = '#8a5a1e';
    g.fillRect(x - 7, y - 25, 14, 6);
    g.fillRect(x - 7, y + 19, 14, 6);
    g.strokeStyle = '#c94f4f';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(x, y + 25);
    g.lineTo(x + Math.sin(time * 3 + (lantern.phase || 0)) * 3, y + 38);
    g.stroke();
  }
  // Sparkle cross so stray lanterns catch the eye off the path.
  const tw = 0.5 + 0.5 * Math.sin(time * 3.4 + (lantern.phase || 0) * 2);
  g.strokeStyle = `rgba(255,240,200,${0.35 + tw * 0.6})`;
  g.lineWidth = 2.4;
  g.lineCap = 'round';
  const r = 9 + tw * 7;
  g.beginPath();
  g.moveTo(x - r, y - 30);
  g.lineTo(x + r, y - 30);
  g.moveTo(x, y - 30 - r);
  g.lineTo(x, y - 30 + r);
  g.stroke();
}

function drawVehicle(g, vehicle, S, riddenBy = null) {
  const x = riddenBy ? riddenBy.x : vehicle.x;
  const y = riddenBy ? riddenBy.y : vehicle.y;
  const face = riddenBy ? (riddenBy.face || 1) : 1;
  const color = vehicle.color || '#c94f4f';
  const isCart = vehicle.id === 'cart' || (riddenBy && riddenBy.vehicle === 'cart');
  groundShadow(g, x, y + 18, isCart ? 58 : 42, 12, 0.26);
  g.save();
  g.translate(x, y);
  g.scale(face, 1);
  if (isCart) {
    // Delivery cart: big spoked wheels, slatted bed, parcel stack.
    for (const wx of [-34, 34]) {
      g.strokeStyle = '#5d4226';
      g.lineWidth = 5;
      circle(g, wx, 8, 17);
      g.stroke();
      g.lineWidth = 2.6;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 4 + (S.time || 0) * (riddenBy && riddenBy.moving ? 2.2 : 0);
        g.beginPath();
        g.moveTo(wx - Math.cos(a) * 15, 8 - Math.sin(a) * 15);
        g.lineTo(wx + Math.cos(a) * 15, 8 + Math.sin(a) * 15);
        g.stroke();
      }
      g.fillStyle = GOLD;
      circle(g, wx, 8, 4);
      g.fill();
    }
    g.fillStyle = '#a37c4c';
    roundRect(g, -52, -30, 104, 30, 7);
    g.fill();
    g.strokeStyle = '#6e4f2a';
    g.lineWidth = 3.4;
    roundRect(g, -52, -30, 104, 30, 7);
    g.stroke();
    for (let px = -36; px <= 36; px += 18) {
      g.beginPath(); g.moveTo(px, -28); g.lineTo(px, -2); g.stroke();
    }
    // Parcels tied with string, one stamped with a lantern seal.
    const parcels = [[-32, -52, 40, 26, '#d9bd8f'], [4, -56, 44, 30, '#c9a86f'], [-14, -76, 36, 24, '#e6d3a3']];
    for (const [px, py, pw, ph, pc] of parcels) {
      g.fillStyle = pc;
      roundRect(g, px, py, pw, ph, 4);
      g.fill();
      g.strokeStyle = 'rgba(110,82,50,.85)';
      g.lineWidth = 2.4;
      roundRect(g, px, py, pw, ph, 4);
      g.stroke();
      g.beginPath();
      g.moveTo(px + pw / 2, py); g.lineTo(px + pw / 2, py + ph);
      g.moveTo(px, py + ph / 2); g.lineTo(px + pw, py + ph / 2);
      g.stroke();
    }
    g.fillStyle = '#e2574c';
    circle(g, 26, -41, 6);
    g.fill();
    g.fillStyle = '#ffe9bd';
    g.font = `700 9px ${SANS}`;
    g.textAlign = 'center';
    g.fillText('🏮', 26, -37.5);
    // Pull handles and a front lantern.
    g.strokeStyle = '#6e5232';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(50, -16);
    g.lineTo(78, -4);
    g.stroke();
    g.fillStyle = '#f6a83c';
    ellipse(g, 80, -12, 7, 9);
    g.fill();
  } else {
    // Bicycle: two wheels, diamond frame, basket with a parcel.
    const spin = (S.time || 0) * (riddenBy && riddenBy.moving ? 6 : 0);
    for (const wx of [-30, 32]) {
      g.strokeStyle = '#37424e';
      g.lineWidth = 4.4;
      circle(g, wx, 6, 17);
      g.stroke();
      g.strokeStyle = 'rgba(120,134,148,.9)';
      g.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3 + spin;
        g.beginPath();
        g.moveTo(wx - Math.cos(a) * 15, 6 - Math.sin(a) * 15);
        g.lineTo(wx + Math.cos(a) * 15, 6 + Math.sin(a) * 15);
        g.stroke();
      }
      g.fillStyle = '#9aa6b0';
      circle(g, wx, 6, 3.6);
      g.fill();
    }
    g.strokeStyle = color;
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-30, 6);
    g.lineTo(-8, -20);
    g.lineTo(24, -22);
    g.lineTo(32, 6);
    g.moveTo(-8, -20);
    g.lineTo(2, 6);
    g.lineTo(-30, 6);
    g.moveTo(2, 6);
    g.lineTo(24, -22);
    g.stroke();
    // Saddle, handlebar, pedals.
    g.strokeStyle = '#5d4226';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-8, -20); g.lineTo(-11, -30);
    g.moveTo(24, -22); g.lineTo(28, -34);
    g.stroke();
    g.fillStyle = '#7c5a34';
    ellipse(g, -12, -32, 11, 4.4);
    g.fill();
    g.strokeStyle = '#37424e';
    g.lineWidth = 3.6;
    g.beginPath();
    g.moveTo(20, -36);
    g.quadraticCurveTo(30, -40, 36, -34);
    g.stroke();
    const pedalA = spin * 0.7;
    g.beginPath();
    g.moveTo(2 + Math.cos(pedalA) * 10, 6 + Math.sin(pedalA) * 10);
    g.lineTo(2 - Math.cos(pedalA) * 10, 6 - Math.sin(pedalA) * 10);
    g.stroke();
    // Front basket with a letter bundle.
    g.fillStyle = '#b08a54';
    g.beginPath();
    g.moveTo(34, -30);
    g.lineTo(56, -30);
    g.lineTo(52, -12);
    g.lineTo(38, -12);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(110,82,50,.8)';
    g.lineWidth = 2.2;
    g.stroke();
    g.fillStyle = '#fff3d6';
    roundRect(g, 39, -40, 15, 11, 2);
    g.fill();
    g.strokeStyle = '#c94f4f';
    g.beginPath();
    g.moveTo(39, -40); g.lineTo(46.5, -34); g.lineTo(54, -40);
    g.stroke();
  }
  g.restore();
  if (!riddenBy && vehicle.name) drawLabel(g, vehicle.name, x, y - 66, S.view);
}

// Tinted villager sprites, cached per outfit colour.
const tintCache = new Map();
function tintedSprite(key, color) {
  const img = assetImage(key);
  if (!img) return null;
  const cacheKey = key + '|' + color;
  if (tintCache.has(cacheKey)) return tintCache.get(cacheKey);
  if (typeof document === 'undefined') return img;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const g = canvas.getContext('2d');
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = 0.34;
  g.fillStyle = color;
  g.fillRect(0, 0, canvas.width, canvas.height);
  tintCache.set(cacheKey, canvas);
  return canvas;
}

function drawNpc(g, npc, S) {
  const time = S.time || 0;
  const phase = npc.phase || 0;
  const bob = npc.moving ? Math.abs(Math.sin(time * 9 + phase)) * 4 : Math.sin(time * 2 + phase) * 1.4;
  const footY = npc.y + 16;
  groundShadow(g, npc.x, footY, 21, 7, 0.26);
  const sprite = tintedSprite('spr-villager', npc.color || '#8a6a42');
  if (sprite) {
    drawSprite(g, sprite, npc.x, footY - bob, 76, (npc.face || 1) < 0);
    // Outfit-colour scarf dot keeps identities readable over the tint.
    g.fillStyle = npc.color || '#8a6a42';
    circle(g, npc.x, footY - 44 - bob, 6.4);
    g.fill();
    g.strokeStyle = 'rgba(255,246,224,.85)';
    g.lineWidth = 2;
    circle(g, npc.x, footY - 44 - bob, 6.4);
    g.stroke();
  } else {
    drawLittlePerson(g, npc.x, footY - bob, {
      coat: npc.color || '#8a6a42',
      face: npc.face || 1,
      moving: npc.moving,
      time,
      phase,
      hat: 'cap',
      skin: '#f2c79b',
    });
  }
  // Name plate, and an ellipsis bubble while in conversation.
  drawLabel(g, npc.name, npc.x, footY - 82 - bob, S.view);
  if (npc.talking) {
    const by = footY - 116 - bob + Math.sin(time * 3 + phase) * 2.4;
    g.fillStyle = 'rgba(255,246,224,.96)';
    roundRect(g, npc.x - 21, by - 15, 42, 27, 13);
    g.fill();
    g.beginPath();
    g.moveTo(npc.x - 6, by + 11);
    g.lineTo(npc.x + 2, by + 22);
    g.lineTo(npc.x + 8, by + 11);
    g.closePath();
    g.fill();
    g.fillStyle = '#8a6a42';
    for (let i = 0; i < 3; i++) {
      const lift = Math.max(0, Math.sin(time * 5 + i * 0.9)) * 3.4;
      circle(g, npc.x - 11 + i * 11, by - 1 - lift, 3.2);
      g.fill();
    }
  }
}

// Shared hand-drawn character: coat, legs, arms, head, hat, scarf.
function drawLittlePerson(g, x, footY, opts) {
  const { coat, face, moving, time, phase, hat, skin } = opts;
  const step = moving ? Math.sin(time * 10 + phase) : 0;
  const lean = moving ? face * 0.06 : 0;
  g.save();
  g.translate(x, footY);
  g.rotate(lean);
  g.scale(face, 1);
  // Legs and boots.
  g.strokeStyle = '#4a4038';
  g.lineWidth = 7;
  g.lineCap = 'round';
  for (const side of [-1, 1]) {
    const swing = step * 11 * side;
    g.beginPath();
    g.moveTo(side * 5, -24);
    g.lineTo(side * 6 + swing, -3);
    g.stroke();
    g.fillStyle = '#5d4226';
    ellipse(g, side * 6 + swing + 4, -2, 7.4, 3.8);
    g.fill();
  }
  // Coat body with a belt and buttons.
  g.fillStyle = coat;
  g.beginPath();
  g.moveTo(-14, -22);
  g.quadraticCurveTo(-16, -48, -10, -56);
  g.lineTo(11, -56);
  g.quadraticCurveTo(16, -46, 14, -22);
  g.quadraticCurveTo(0, -16, -14, -22);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(40,28,18,.45)';
  g.lineWidth = 2.4;
  g.stroke();
  g.fillStyle = 'rgba(62,42,22,.9)';
  g.fillRect(-14, -32, 28, 6);
  g.fillStyle = GOLD;
  g.fillRect(-4, -32, 8, 6);
  g.fillStyle = 'rgba(255,246,224,.9)';
  circle(g, 3, -46, 2.2);
  g.fill();
  circle(g, 3, -39, 2.2);
  g.fill();
  // Arms swinging opposite the legs.
  g.strokeStyle = coat;
  g.lineWidth = 7.4;
  for (const side of [-1, 1]) {
    const swing = -step * 9 * side;
    g.beginPath();
    g.moveTo(side * 11, -52);
    g.quadraticCurveTo(side * 17, -40, side * 15 + swing, -27);
    g.stroke();
    g.fillStyle = skin;
    circle(g, side * 15 + swing, -26, 4.4);
    g.fill();
  }
  // Head, hair and face.
  g.fillStyle = skin;
  circle(g, 1, -66, 12.4);
  g.fill();
  g.fillStyle = opts.hair || '#5d4226';
  g.beginPath();
  g.arc(0, -69, 12.4, Math.PI * 0.92, Math.PI * 1.98);
  g.quadraticCurveTo(2, -76, -11, -64);
  g.closePath();
  g.fill();
  g.fillStyle = '#2b2013';
  circle(g, 6.4, -66, 1.9);
  g.fill();
  g.strokeStyle = 'rgba(120,70,50,.8)';
  g.lineWidth = 1.8;
  g.beginPath();
  g.arc(5, -60.5, 3.6, 0.25, Math.PI * 0.72);
  g.stroke();
  g.fillStyle = 'rgba(240,150,130,.55)';
  circle(g, 9.6, -61.5, 3.4);
  g.fill();
  // Hats: courier cap, villager cap, or a wide farm brim.
  if (hat === 'brim') {
    g.fillStyle = '#e3b959';
    ellipse(g, 0, -74, 21, 6);
    g.fill();
    g.beginPath();
    g.arc(0, -74, 11.4, Math.PI, 0);
    g.closePath();
    g.fill();
    g.fillStyle = '#c94f4f';
    g.fillRect(-11.4, -77, 22.8, 4.4);
  } else {
    g.fillStyle = opts.hatColor || coat;
    g.beginPath();
    g.arc(0, -72, 12.8, Math.PI, 0);
    g.closePath();
    g.fill();
    g.fillRect(2, -74, 17, 4.6);
    g.fillStyle = GOLD;
    circle(g, 0, -84.6, 3.2);
    g.fill();
  }
  g.restore();
}

const MONSTER_SPRITES = {
  'slime-teal': 'spr-slime-teal',
  'slime-amber': 'spr-slime-amber',
  'slime-violet': 'spr-slime-violet',
  mushroom: 'spr-mushroom',
  bat: 'spr-bat',
};
const MONSTER_COLORS = {
  'slime-teal': ['#57c7b2', '#2e8f7d'],
  'slime-amber': ['#f2b04a', '#c97b2e'],
  'slime-violet': ['#a87fd9', '#7756b8'],
  mushroom: ['#c94f4f', '#8f3535'],
  bat: ['#6a5a8c', '#453a63'],
};

function drawMonster(g, m, S) {
  if (m.dead) return;
  const time = S.time || 0;
  const phase = m.phase || 0;
  const flying = m.kind === 'bat';
  const hop = flying
    ? Math.sin(time * 3.2 + phase) * 9 - 26
    : -Math.abs(Math.sin(time * 4.6 + phase)) * 13;
  const squash = flying ? 1 : 1 + Math.sin(time * 9.2 + phase) * 0.09;
  const footY = m.y + 15;
  groundShadow(g, m.x, footY + 2, flying ? 20 : 27, 8, flying ? 0.16 : 0.26);
  if (m.windup) {
    // Telegraph: pulsing red ring + shrinking inner ring counts
    // down to the lunge, so the dash is always dodgeable on sight.
    const pulse = 0.72 + 0.28 * Math.sin(time * 26 + phase);
    g.save();
    g.strokeStyle = `rgba(226,87,76,${0.85 * pulse})`;
    g.lineWidth = 4;
    ellipse(g, m.x, footY + 2, 46, 15);
    g.stroke();
    g.strokeStyle = 'rgba(255,120,100,.9)';
    g.lineWidth = 2.4;
    ellipse(g, m.x, footY + 2, 46 * pulse, 15 * pulse);
    g.stroke();
    g.restore();
  }
  const sprite = assetImage(MONSTER_SPRITES[m.kind] || '');
  g.save();
  g.translate(m.x, footY + hop);
  // Windup crouches and trembles; the lunge stretches along facing.
  const crouch = m.windup ? 0.78 + Math.sin(time * 40 + phase) * 0.04 : 1;
  const stretch = m.lunge ? 1.22 : 1;
  g.scale((m.face || 1) * (2 - squash) * 0.96 * stretch / crouch, squash * crouch);
  if (sprite) {
    drawSprite(g, sprite, 0, 0, m.kind === 'bat' ? 72 : 68);
  } else if (m.kind === 'bat') {
    drawHandBat(g, time, phase);
  } else if (m.kind === 'mushroom') {
    drawHandMushroom(g, time, phase);
  } else {
    drawHandSlime(g, m.kind, time, phase);
  }
  // Lantern-core glow at the heart of every monster.
  glow(g, 0, -24, 30, 0.4);
  g.fillStyle = '#ffe9a8';
  circle(g, 0, -24, 5.4);
  g.fill();
  if (m.flash > 0) {
    g.globalAlpha = clamp(m.flash * 2.6, 0, 1) * 0.9;
    g.fillStyle = '#ffffff';
    ellipse(g, 0, -26, 30, 27);
    g.fill();
    g.globalAlpha = 1;
  }
  g.restore();
  // Health bar only once hurt, so the valley stays peaceful at a glance.
  if (m.maxHp && m.hp < m.maxHp) {
    const w = 52;
    const ratio = clamp(m.hp / m.maxHp, 0, 1);
    const bx = m.x - w / 2;
    const by = footY + hop - 74;
    g.fillStyle = 'rgba(34,26,18,.82)';
    roundRect(g, bx - 2, by - 2, w + 4, 11, 5);
    g.fill();
    g.fillStyle = ratio > 0.45 ? '#7ac74f' : ratio > 0.22 ? '#f2b04a' : '#e2574c';
    if (ratio > 0) {
      roundRect(g, bx, by, w * ratio, 7, 3.5);
      g.fill();
    }
  }
}

function drawHandSlime(g, kind, time, phase) {
  const [light, dark] = MONSTER_COLORS[kind] || MONSTER_COLORS['slime-teal'];
  const body = g.createRadialGradient(-9, -38, 6, 0, -24, 38);
  body.addColorStop(0, light);
  body.addColorStop(1, dark);
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(-29, 0);
  g.quadraticCurveTo(-31, -34, -12, -46);
  g.quadraticCurveTo(0, -54, 13, -46);
  g.quadraticCurveTo(31, -33, 29, 0);
  g.quadraticCurveTo(14, 5, 0, 3);
  g.quadraticCurveTo(-15, 5, -29, 0);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(30,50,48,.4)';
  g.lineWidth = 2.6;
  g.stroke();
  // Glossy highlight and a wobbling sprout.
  g.fillStyle = 'rgba(255,255,255,.65)';
  ellipse(g, -13, -38, 8.4, 5.2);
  g.fill();
  const sway = Math.sin(time * 5 + phase) * 4;
  g.strokeStyle = '#4d7d45';
  g.lineWidth = 3.4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0, -50);
  g.quadraticCurveTo(sway * 0.5, -60, sway, -66);
  g.stroke();
  g.fillStyle = '#7ac74f';
  ellipse(g, sway + 6, -67, 8, 4.6);
  g.fill();
  // Determined little face.
  g.fillStyle = '#20302c';
  circle(g, -9, -27, 3.6);
  g.fill();
  circle(g, 11, -27, 3.6);
  g.fill();
  g.fillStyle = '#ffffff';
  circle(g, -10.2, -28.4, 1.3);
  g.fill();
  circle(g, 9.8, -28.4, 1.3);
  g.fill();
  g.strokeStyle = '#20302c';
  g.lineWidth = 2.6;
  g.beginPath();
  g.arc(1, -16, 5.4, Math.PI * 1.12, Math.PI * 1.88);
  g.stroke();
  g.fillStyle = 'rgba(255,170,160,.6)';
  circle(g, -18, -19, 4.6);
  g.fill();
  circle(g, 20, -19, 4.6);
  g.fill();
}

function drawHandMushroom(g, time, phase) {
  // Stubby stem body with root feet.
  g.fillStyle = '#f2e3c8';
  g.beginPath();
  g.moveTo(-15, 0);
  g.quadraticCurveTo(-17, -26, -10, -34);
  g.lineTo(11, -34);
  g.quadraticCurveTo(17, -24, 15, 0);
  g.quadraticCurveTo(0, 5, -15, 0);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(120,96,64,.5)';
  g.lineWidth = 2.4;
  g.stroke();
  // Spotted cap, tilted with the hop.
  g.save();
  g.translate(0, -34);
  g.rotate(Math.sin(time * 4.6 + phase) * 0.06);
  const cap = g.createRadialGradient(-10, -22, 6, 0, -8, 40);
  cap.addColorStop(0, '#e06a5f');
  cap.addColorStop(1, '#a83a34');
  g.fillStyle = cap;
  g.beginPath();
  g.moveTo(-36, 2);
  g.quadraticCurveTo(-34, -30, 0, -36);
  g.quadraticCurveTo(34, -30, 36, 2);
  g.quadraticCurveTo(18, 8, 0, 6);
  g.quadraticCurveTo(-18, 8, -36, 2);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(255,243,214,.92)';
  for (const [sx, sy, sr] of [[-18, -18, 6], [4, -27, 7.4], [20, -13, 5.2], [-2, -12, 4.4], [13, -24, 3.8]]) {
    circle(g, sx, sy, sr);
    g.fill();
  }
  g.restore();
  // Grumpy face under the brim.
  g.fillStyle = '#3a2c20';
  circle(g, -6, -22, 3.2);
  g.fill();
  circle(g, 7, -22, 3.2);
  g.fill();
  g.strokeStyle = '#3a2c20';
  g.lineWidth = 2.6;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-11, -29); g.lineTo(-2, -26.4);
  g.moveTo(12, -29); g.lineTo(3, -26.4);
  g.stroke();
  g.beginPath();
  g.arc(0.5, -10, 4.6, Math.PI * 1.15, Math.PI * 1.85);
  g.stroke();
}

function drawHandBat(g, time, phase) {
  const flap = Math.sin(time * 13 + phase) * 0.55;
  // Scalloped wings.
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    g.rotate(-flap * 0.5);
    g.fillStyle = '#55487a';
    g.beginPath();
    g.moveTo(6, -30);
    g.quadraticCurveTo(34, -52, 52, -38);
    g.quadraticCurveTo(42, -30, 46, -20);
    g.quadraticCurveTo(34, -24, 34, -12);
    g.quadraticCurveTo(22, -18, 18, -8);
    g.quadraticCurveTo(10, -14, 6, -16);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(40,32,62,.6)';
    g.lineWidth = 2.4;
    g.stroke();
    g.restore();
  }
  // Round body, tall ears, fangs.
  const body = g.createRadialGradient(-6, -36, 5, 0, -26, 30);
  body.addColorStop(0, '#7d6ba3');
  body.addColorStop(1, '#453a63');
  g.fillStyle = body;
  ellipse(g, 0, -25, 19, 21);
  g.fill();
  for (const side of [-1, 1]) {
    g.fillStyle = '#55487a';
    g.beginPath();
    g.moveTo(side * 6, -42);
    g.lineTo(side * 13, -62);
    g.lineTo(side * 17, -40);
    g.closePath();
    g.fill();
    g.fillStyle = '#e8a7bf';
    g.beginPath();
    g.moveTo(side * 9, -44);
    g.lineTo(side * 13, -56);
    g.lineTo(side * 15, -43);
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#ffd66e';
  circle(g, -6.4, -31, 3.6);
  g.fill();
  circle(g, 6.4, -31, 3.6);
  g.fill();
  g.fillStyle = '#2b2013';
  circle(g, -6.4, -31, 1.7);
  g.fill();
  circle(g, 6.4, -31, 1.7);
  g.fill();
  g.fillStyle = '#ffffff';
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(side * 3 - 2.4, -19);
    g.lineTo(side * 3 + 2.4, -19);
    g.lineTo(side * 3, -12.4);
    g.closePath();
    g.fill();
  }
  g.fillStyle = 'rgba(255,170,190,.55)';
  circle(g, -12, -23, 4.2);
  g.fill();
  circle(g, 12, -23, 4.2);
  g.fill();
}

// The courier: gold double ring, facing arrow, bouncing diamond, sword arc.
function drawPlayer(g, S) {
  const p = S.player;
  if (!p) return;
  const time = S.time || 0;
  const footY = p.y + 17;
  const face = p.face || 1;
  const bob = p.moving ? Math.abs(Math.sin(time * (p.running ? 13 : 10))) * 4.4 : Math.sin(time * 2.2) * 1.5;
  // Halo and ground rings — the player is always the brightest point.
  const haloR = p.halo ? 92 : 62;
  glow(g, p.x, p.y - 22, haloR, 0.5 + (S.night || 0) * 0.4);
  const pulse = 1 + Math.sin(time * 3.2) * 0.07;
  g.strokeStyle = GOLD;
  g.lineWidth = 4.4;
  ellipse(g, p.x, footY + 3, 34 * pulse, 12.4 * pulse);
  g.stroke();
  g.strokeStyle = 'rgba(255,214,110,.75)';
  g.lineWidth = 2.6;
  ellipse(g, p.x, footY + 3, 45 * pulse, 16.6 * pulse);
  g.stroke();
  // Facing arrow on the ring.
  g.save();
  g.translate(p.x + face * 40 * pulse, footY + 3);
  g.scale(face, 1);
  g.fillStyle = GOLD;
  g.beginPath();
  g.moveTo(11, 0);
  g.lineTo(-6, -7.4);
  g.lineTo(-2, 0);
  g.lineTo(-6, 7.4);
  g.closePath();
  g.fill();
  g.restore();
  groundShadow(g, p.x, footY, 22, 7.4, 0.28);
  if (p.vehicle) {
    drawVehicle(g, { id: p.vehicle, color: p.vehicle === 'cart' ? '#8a6a42' : '#c94f4f' }, S, p);
  }
  const rideLift = p.vehicle ? (p.vehicle === 'cart' ? 34 : 26) : 0;
  const sprite = assetImage('spr-courier');
  const hurtShake = p.hurtT > 0 ? Math.sin(time * 60) * 3 * clamp(p.hurtT, 0, 1) : 0;
  if (sprite) {
    drawSprite(g, sprite, p.x + hurtShake, footY - bob - rideLift, 94, face < 0);
  } else {
    drawLittlePerson(g, p.x + hurtShake, footY - bob - rideLift, {
      coat: '#3f7f8c',
      face,
      moving: p.moving && !p.vehicle,
      time,
      phase: 0,
      hat: 'cap',
      hatColor: '#c94f4f',
      skin: '#f2c79b',
      hair: '#4a3421',
    });
    // Mail satchel with letters peeking out, strap across the chest.
    g.save();
    g.translate(p.x + hurtShake, footY - bob - rideLift);
    g.scale(face, 1);
    g.strokeStyle = '#7c5a34';
    g.lineWidth = 4.4;
    g.beginPath();
    g.moveTo(9, -54);
    g.lineTo(-13, -30);
    g.stroke();
    g.fillStyle = '#a37c4c';
    roundRect(g, -24, -34, 22, 19, 5);
    g.fill();
    g.strokeStyle = '#6e4f2a';
    g.lineWidth = 2.6;
    roundRect(g, -24, -34, 22, 19, 5);
    g.stroke();
    g.fillStyle = '#fff3d6';
    roundRect(g, -20, -41, 13, 9, 2);
    g.fill();
    g.fillStyle = '#e2574c';
    circle(g, -13, -24.4, 3.6);
    g.fill();
    // Red scarf streaming behind.
    const flutter = Math.sin(time * 7) * 4 + (p.moving ? 7 : 0);
    g.fillStyle = '#c94f4f';
    g.beginPath();
    g.moveTo(-4, -57);
    g.quadraticCurveTo(-20 - flutter, -54 + Math.sin(time * 9) * 3, -30 - flutter, -44 + Math.sin(time * 8) * 4);
    g.quadraticCurveTo(-18, -46, -5, -49);
    g.closePath();
    g.fill();
    ellipse(g, 0, -55, 11, 5.4);
    g.fill();
    g.restore();
  }
  if (p.hurtT > 0) {
    g.globalAlpha = clamp(p.hurtT, 0, 1) * 0.55;
    g.fillStyle = '#ff6a5e';
    ellipse(g, p.x, footY - 40 - rideLift, 27, 40);
    g.fill();
    g.globalAlpha = 1;
  }
  // Sword swing: sweeping arc with a bright edge and motion ghosts.
  if (p.swingT > 0) {
    const t = clamp(p.swingT, 0, 1);
    const cx = p.x + face * 8;
    const cy = footY - 42 - rideLift;
    const finisher = p.swingStage === 2;
    const arcR = finisher ? 86 : 66;
    const start = -2.25;
    const sweep = 2.5 * t;
    g.save();
    g.translate(cx, cy);
    g.scale(face, 1);
    for (let ghost = 2; ghost >= 0; ghost--) {
      const gt = clamp(t - ghost * 0.09, 0, 1);
      const a0 = start + 2.5 * gt - 0.85;
      const a1 = start + 2.5 * gt;
      g.fillStyle = finisher
        ? `rgba(255,214,110,${0.5 - ghost * 0.13})`
        : `rgba(190,230,248,${0.34 - ghost * 0.1})`;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, arcR, a0, a1);
      g.closePath();
      g.fill();
    }
    const bladeA = start + sweep;
    g.strokeStyle = '#e8f2f8';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(Math.cos(bladeA) * 14, Math.sin(bladeA) * 14);
    g.lineTo(Math.cos(bladeA) * (arcR + 2), Math.sin(bladeA) * (arcR + 2));
    g.stroke();
    g.strokeStyle = GOLD;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(Math.cos(bladeA) * 10 - Math.sin(bladeA) * 8, Math.sin(bladeA) * 10 + Math.cos(bladeA) * 8);
    g.lineTo(Math.cos(bladeA) * 10 + Math.sin(bladeA) * 8, Math.sin(bladeA) * 10 - Math.cos(bladeA) * 8);
    g.stroke();
    g.restore();
  }
  // Carried parcel icon bobbing overhead.
  if (p.carrying) {
    const py = footY - 104 - rideLift + Math.sin(time * 3.4) * 4;
    glow(g, p.x, py, 34, 0.5);
    const crate = iconImage('crate');
    if (crate) {
      drawSprite(g, crate, p.x, py + 16, 34);
    } else {
      g.fillStyle = '#d9bd8f';
      roundRect(g, p.x - 15, py - 13, 30, 26, 4);
      g.fill();
      g.strokeStyle = '#8a6a42';
      g.lineWidth = 2.6;
      roundRect(g, p.x - 15, py - 13, 30, 26, 4);
      g.stroke();
      g.beginPath();
      g.moveTo(p.x, py - 13); g.lineTo(p.x, py + 13);
      g.moveTo(p.x - 15, py); g.lineTo(p.x + 15, py);
      g.stroke();
      g.fillStyle = '#e2574c';
      circle(g, p.x + 8, py + 6, 4.4);
      g.fill();
    }
  }
  // Bouncing gold diamond overhead — find yourself in any screenshot.
  const dy = footY - 122 - rideLift + Math.sin(time * 3.6) * 5;
  g.save();
  g.translate(p.x, dy);
  g.rotate(Math.PI / 4);
  g.shadowColor = 'rgba(246,196,83,.95)';
  g.shadowBlur = 14;
  g.fillStyle = GOLD;
  g.fillRect(-8.4, -8.4, 16.8, 16.8);
  g.shadowBlur = 0;
  g.strokeStyle = '#8a5a1e';
  g.lineWidth = 2.4;
  g.strokeRect(-8.4, -8.4, 16.8, 16.8);
  g.restore();
}

// ---------------------------------------------------------------------------
// Particles, floating text, day/night light and weather
// ---------------------------------------------------------------------------

function drawParticles(g, S) {
  const particles = S.particles || [];
  for (const p of particles) {
    const life = p.life || 1;
    const t = clamp((p.t || 0) / life, 0, 1);
    const alpha = 1 - t;
    const size = p.size || 4;
    const color = p.color || GOLD_LIGHT;
    g.save();
    g.globalAlpha = alpha;
    switch (p.kind) {
      case 'petal': {
        g.translate(p.x, p.y);
        g.rotate((p.t || 0) * 3 + p.x * 0.01);
        g.fillStyle = color;
        ellipse(g, 0, 0, size, size * 0.55);
        g.fill();
        break;
      }
      case 'spray': {
        g.fillStyle = color;
        circle(g, p.x, p.y, size * (0.6 + t));
        g.fill();
        break;
      }
      case 'pollen': {
        glow(g, p.x, p.y, size * 3.4, alpha * 0.7, '255,230,160');
        g.fillStyle = color;
        circle(g, p.x, p.y, size * 0.55);
        g.fill();
        break;
      }
      case 'firefly': {
        const blink = 0.45 + 0.55 * Math.abs(Math.sin((S.time || 0) * 2.6 + p.x * 0.05));
        glow(g, p.x, p.y, size * 4.6, alpha * blink, '210,255,160');
        g.fillStyle = '#eaffb0';
        circle(g, p.x, p.y, size * 0.5);
        g.fill();
        break;
      }
      case 'splash': {
        g.strokeStyle = color;
        g.lineWidth = 2.2;
        ellipse(g, p.x, p.y, size * (0.5 + t * 2.2), size * (0.22 + t * 0.9));
        g.stroke();
        break;
      }
      case 'coin': {
        const flipW = Math.abs(Math.cos((p.t || 0) * 11 + p.x)) * size + 1.6;
        g.fillStyle = GOLD;
        ellipse(g, p.x, p.y, flipW, size);
        g.fill();
        g.strokeStyle = '#b8860b';
        g.lineWidth = 1.8;
        ellipse(g, p.x, p.y, flipW * 0.66, size * 0.66);
        g.stroke();
        break;
      }
      case 'heart': {
        g.translate(p.x, p.y);
        const s = size / 7;
        g.scale(s, s);
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0, 5.4);
        g.bezierCurveTo(-8.4, -1.4, -5.4, -7.4, 0, -3.4);
        g.bezierCurveTo(5.4, -7.4, 8.4, -1.4, 0, 5.4);
        g.fill();
        break;
      }
      case 'smoke': {
        g.fillStyle = color;
        circle(g, p.x, p.y, size * (0.7 + t * 1.7));
        g.fill();
        break;
      }
      case 'leaf': {
        g.translate(p.x, p.y);
        g.rotate((p.t || 0) * 2.4 + p.y * 0.01);
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0, -size);
        g.quadraticCurveTo(size * 0.85, 0, 0, size);
        g.quadraticCurveTo(-size * 0.85, 0, 0, -size);
        g.fill();
        g.strokeStyle = 'rgba(60,90,44,.7)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(0, -size);
        g.lineTo(0, size);
        g.stroke();
        break;
      }
      default: { // spark
        g.strokeStyle = color;
        g.lineWidth = 2.4;
        g.lineCap = 'round';
        const vx = (p.vx || 0) * 0.045;
        const vy = (p.vy || 0) * 0.045;
        g.beginPath();
        g.moveTo(p.x - vx, p.y - vy);
        g.lineTo(p.x, p.y);
        g.stroke();
        g.fillStyle = '#fff6e0';
        circle(g, p.x, p.y, Math.max(1.4, size * 0.34));
        g.fill();
        break;
      }
    }
    g.restore();
  }
}

function drawFloaters(g, S) {
  const floaters = S.floaters || [];
  g.save();
  g.textAlign = 'center';
  for (const f of floaters) {
    const age = f.t || 0;
    const alpha = clamp(1 - age / 1.7, 0, 1);
    if (alpha <= 0) continue;
    const rise = age * 42;
    const pop = age < 0.16 ? 0.7 + (age / 0.16) * 0.42 : 1.12 - Math.min(0.12, (age - 0.16) * 0.2);
    g.save();
    g.globalAlpha = alpha;
    g.translate(f.x, f.y - rise);
    g.scale(pop * (f.big ? 1.55 : 1), pop * (f.big ? 1.55 : 1));
    g.font = `800 21px ${SANS}`;
    g.lineWidth = 5;
    g.strokeStyle = 'rgba(43,32,19,.88)';
    g.lineJoin = 'round';
    g.strokeText(f.text, 0, 0);
    g.fillStyle = f.color || GOLD_LIGHT;
    g.fillText(f.text, 0, 0);
    g.restore();
  }
  g.restore();
}

// Dusk wash, night veil, then every warm light source punched back through.
function drawLightPass(g, S, view) {
  const time = S.time || 0;
  const night = S.night || 0;
  const dusk = S.dusk || 0;
  if (dusk > 0.01) {
    const grad = g.createLinearGradient(view.x, view.y, view.x, view.y + view.h);
    grad.addColorStop(0, `rgba(255,150,80,${dusk * 0.16})`);
    grad.addColorStop(1, `rgba(120,70,110,${dusk * 0.2})`);
    g.fillStyle = grad;
    g.fillRect(view.x, view.y, view.w, view.h);
  }
  if (night > 0.01) {
    g.fillStyle = `rgba(22,28,64,${night * 0.44})`;
    g.fillRect(view.x, view.y, view.w, view.h);
    // Stars prick through above the ridge when the night is deep.
    if (night > 0.45) {
      for (let i = 0; i < 70; i++) {
        const sx = view.x + hash(i * 13.7) * view.w;
        const sy = view.y + hash(i * 7.3) * view.h * 0.55;
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(time * 1.8 + i * 2.2));
        g.fillStyle = `rgba(240,246,255,${(night - 0.45) * tw})`;
        circle(g, sx, sy, 1.6 + hash(i) * 1.6);
        g.fill();
      }
    }
  }
  const lampGlow = 0.22 + night * 0.78 + dusk * 0.35;
  // Street lanterns.
  for (const lamp of LAMPS) {
    if (!inView(lamp.x, lamp.y, view, 130)) continue;
    const flicker = 0.9 + Math.sin(time * 6 + lamp.seed * 4) * 0.1;
    glow(g, lamp.x + 15, lamp.y - 58, 74, lampGlow * flicker * 0.62);
  }
  // Stall corner lanterns and plaza warmth.
  for (const stall of STALLS) {
    if (!inView(stall.x, stall.y, view, 130)) continue;
    glow(g, stall.x, stall.y - 24, 88, lampGlow * 0.5);
  }
  if (inView(PLAZA.x, PLAZA.y, view, 420)) {
    glow(g, PLAZA.x, PLAZA.y - 60, 210, lampGlow * 0.34);
  }
  // Building windows kindle one by one as darkness falls.
  for (const b of BUILDINGS) {
    if (!inView(b.x, b.y, view, 220)) continue;
    const footY = b.y + b.h / 2 + 14;
    const wins = [
      [b.x - b.w * 0.3, footY - b.h * 0.55],
      [b.x + b.w * 0.3, footY - b.h * 0.55],
      [b.x, footY - b.h * 0.95],
    ];
    wins.forEach(([wx, wy], i) => {
      const threshold = 0.14 + hash(b.x * 0.01 + i * 3.3) * 0.4;
      if (night + dusk * 0.5 > threshold) {
        glow(g, wx, wy, 56, clamp(night + dusk * 0.6, 0, 1) * 0.62);
      }
    });
  }
  // Collectible lanterns, the objective and the courier keep their light.
  for (const lantern of S.lanterns || []) {
    if (lantern.taken || !inView(lantern.x, lantern.y, view, 120)) continue;
    glow(g, lantern.x, lantern.y, 62, 0.4 + night * 0.6);
  }
  if (S.objective && inView(S.objective.x, S.objective.y, view, 200)) {
    glow(g, S.objective.x, S.objective.y - 40, 130, 0.4 + night * 0.5);
  }
  if (S.player) {
    glow(g, S.player.x, S.player.y - 26, S.player.halo ? 150 : 104, 0.34 + night * 0.62);
  }
  // Grove fireflies drift between the trees at night.
  if (night > 0.18) {
    for (let i = 0; i < 46; i++) {
      const seed = i * 17.3;
      const fx = 1020 + hash(seed) * 1080 + Math.sin(time * 0.5 + seed) * 46;
      const fy = 1720 + hash(seed + 1) * 700 + Math.cos(time * 0.4 + seed * 2) * 34;
      if (!inView(fx, fy, view, 60)) continue;
      const blink = Math.max(0, Math.sin(time * 1.9 + seed * 3));
      glow(g, fx, fy, 26, night * blink * 0.9, '210,255,160');
      g.fillStyle = `rgba(234,255,176,${night * blink})`;
      circle(g, fx, fy, 2.6);
      g.fill();
    }
  }
}

// Rain: slanted streaks over the whole view plus puddle ripples.
function drawRain(g, S, view) {
  const amt = S.rainAmt || 0;
  if (amt < 0.02) return;
  const time = S.time || 0;
  g.save();
  g.fillStyle = `rgba(70,90,120,${amt * 0.16})`;
  g.fillRect(view.x, view.y, view.w, view.h);
  g.strokeStyle = `rgba(200,228,246,${0.24 + amt * 0.4})`;
  g.lineWidth = 2.2;
  g.lineCap = 'round';
  const drops = Math.floor(170 * amt);
  for (let i = 0; i < drops; i++) {
    const seed = i * 23.9;
    const fall = (hash(seed) + time * (0.85 + hash(seed + 1) * 0.4)) % 1;
    const x = view.x + hash(seed + 2) * (view.w + 240) - fall * 130 - 60;
    const y = view.y + fall * (view.h + 80) - 40;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - 9, y + 30 + hash(seed + 3) * 18);
    g.stroke();
  }
  // Ripples where drops land.
  g.lineWidth = 1.9;
  for (let i = 0; i < Math.floor(42 * amt); i++) {
    const seed = i * 31.7;
    const t = (hash(seed) + time * 1.15) % 1;
    const x = view.x + hash(seed + 1) * view.w;
    const y = view.y + hash(seed + 2) * view.h;
    g.strokeStyle = `rgba(210,236,250,${(1 - t) * 0.55})`;
    ellipse(g, x, y, 4 + t * 17, 2 + t * 7);
    g.stroke();
  }
  g.restore();
}

// Ambient regional drift: petals, sea spray, pollen, fireflies.
function drawZoneParticles(g, S, view) {
  const kind = S.zoneParticle;
  if (!kind) return;
  const time = S.time || 0;
  const count = kind === 'firefly' ? 34 : 44;
  for (let i = 0; i < count; i++) {
    const seed = i * 19.1;
    const driftX = ((hash(seed) + time * 0.016 * (0.6 + hash(seed + 1))) % 1) * (view.w + 160) - 80;
    const x = view.x + driftX;
    const y = view.y + hash(seed + 2) * view.h + Math.sin(time * (0.8 + hash(seed + 3)) + seed) * 26;
    if (kind === 'petal') {
      g.save();
      g.translate(x, y);
      g.rotate(time * 1.4 + seed);
      g.fillStyle = i % 3 ? 'rgba(247,195,212,.88)' : 'rgba(255,243,214,.9)';
      ellipse(g, 0, 0, 6.4, 3.8);
      g.fill();
      g.restore();
    } else if (kind === 'spray') {
      g.fillStyle = 'rgba(225,246,252,.6)';
      circle(g, x, y, 2 + hash(seed + 4) * 3.4);
      g.fill();
    } else if (kind === 'pollen') {
      glow(g, x, y, 13, 0.4, '255,230,160');
      g.fillStyle = 'rgba(255,236,180,.95)';
      circle(g, x, y, 2.3);
      g.fill();
    } else if (kind === 'firefly') {
      const blink = Math.max(0, Math.sin(time * 2.1 + seed * 2.4));
      glow(g, x, y, 24, blink * 0.85, '210,255,160');
      g.fillStyle = `rgba(234,255,176,${blink})`;
      circle(g, x, y, 2.6);
      g.fill();
    }
  }
}

// ---------------------------------------------------------------------------
// drawWorld — the full valley, camera-transformed, y-sorted cast
// ---------------------------------------------------------------------------

export function drawWorld(g, S, VW, VH) {
  const view = viewOf(S, VW, VH);
  const cam = S.cam || { x: WORLD.w / 2, y: WORLD.h / 2, zoom: 0.8 };
  const zoom = cam.zoom || 0.8;
  g.save();
  g.fillStyle = '#2c4a34';
  g.fillRect(0, 0, VW, VH);
  g.translate(VW / 2, VH / 2);
  g.scale(zoom, zoom);
  g.translate(-cam.x, -cam.y);
  const state = { ...S, view };

  const ground = terrain();
  if (ground) {
    g.imageSmoothingEnabled = true;
    g.drawImage(ground, 0, 0, WORLD.w, WORLD.h);
  } else {
    g.fillStyle = '#7fae56';
    g.fillRect(0, 0, WORLD.w, WORLD.h);
  }
  drawWaterShimmer(g, state, view);
  drawGroundDressing(g, state, view);
  drawRoute(g, state);
  drawObjective(g, state, view);

  // Assemble the y-sorted cast so tall things overlap correctly.
  const cast = [];
  for (const b of BUILDINGS) {
    if (inView(b.x, b.y, view, 300)) cast.push({ y: b.y + b.h / 2 + 14, draw: () => drawBuilding(g, b, state) });
  }
  STALLS.forEach((stall, i) => {
    if (inView(stall.x, stall.y, view, 180)) cast.push({ y: stall.y + 36, draw: () => drawStall(g, stall, i, state) });
  });
  for (const tree of TREES) {
    if (inView(tree.x, tree.y, view, 220)) cast.push({ y: tree.y + 8, draw: () => drawTree(g, tree, state) });
  }
  if (inView(PLAZA.x, PLAZA.y, view, 320)) cast.push({ y: PLAZA.y + 56, draw: () => drawFountain(g, state) });
  if (inView(LIGHTHOUSE.x, LIGHTHOUSE.y, view, 420)) cast.push({ y: LIGHTHOUSE.y + 96, draw: () => drawLighthouse(g, state) });
  if (inView(WINDMILL.x, WINDMILL.y, view, 340)) cast.push({ y: WINDMILL.y + 92, draw: () => drawWindmill(g, state) });
  if (inView(GIANT_TREE.x, GIANT_TREE.y, view, 480)) cast.push({ y: GIANT_TREE.y + 66, draw: () => drawGiantTree(g, state) });
  if (inView(MINE_MOUTH.x, MINE_MOUTH.y, view, 420)) cast.push({ y: MINE_MOUTH.y + 96, draw: () => drawMine(g, state) });
  for (const boat of BOATS) {
    if (inView(boat.x, boat.y, view, 320)) cast.push({ y: boat.y + 34, draw: () => drawBoat(g, boat, state) });
  }
  for (const lantern of S.lanterns || []) {
    if (!lantern.taken && inView(lantern.x, lantern.y, view, 120)) {
      cast.push({ y: lantern.y + 24, draw: () => drawCollectibleLantern(g, lantern, state) });
    }
  }
  for (const vehicle of S.vehicles || []) {
    if (!vehicle.ridden && inView(vehicle.x, vehicle.y, view, 160)) {
      cast.push({ y: vehicle.y + 18, draw: () => drawVehicle(g, vehicle, state) });
    }
  }
  for (const npc of S.npcs || []) {
    if (inView(npc.x, npc.y, view, 160)) cast.push({ y: npc.y + 16, draw: () => drawNpc(g, npc, state) });
  }
  for (const monster of S.monsters || []) {
    if (!monster.dead && inView(monster.x, monster.y, view, 160)) {
      cast.push({ y: monster.y + 15, draw: () => drawMonster(g, monster, state) });
    }
  }
  if (S.player) cast.push({ y: S.player.y + 17, draw: () => drawPlayer(g, state) });
  cast.sort((a, b) => a.y - b.y);
  for (const entry of cast) entry.draw();

  // Chimney smoke wisps over the rooftops in view.
  for (const b of BUILDINGS) {
    if (!inView(b.x, b.y, view, 300)) continue;
    if (BUILDING_SPRITES[b.kind] && assetImage(BUILDING_SPRITES[b.kind])) continue;
    const seed = b.seed || 1;
    const chimX = b.x + b.w * (seed % 2 ? 0.27 : -0.27);
    const chimY = b.y + b.h / 2 + 14 - b.h * 0.92 - b.h * 0.78 - 30;
    for (let i = 0; i < 3; i++) {
      const t = ((S.time || 0) * 0.07 + hash(seed * 31 + i * 7)) % 1;
      g.fillStyle = `rgba(242,240,246,${(1 - t) * 0.34})`;
      circle(g, chimX + t * 52, chimY - t * 76, 8 + t * 19);
      g.fill();
    }
  }

  // Main's world-space extras (p0 boards, markers) inside the camera.
  if (S.hooks && S.hooks.worldOverlay) S.hooks.worldOverlay(g);
  drawParticles(g, state);
  drawFloaters(g, state);
  drawLightPass(g, state, view);
  drawRain(g, state, view);
  drawZoneParticles(g, state, view);
  g.restore();
}

// ---------------------------------------------------------------------------
// Title screen
// ---------------------------------------------------------------------------

function drawTitleSilhouette(g, VW, VH, time) {
  // Hand-painted fallback valley: dusk sky, layered hills, lit village.
  const sky = g.createLinearGradient(0, 0, 0, VH);
  sky.addColorStop(0, '#2c3e63');
  sky.addColorStop(0.45, '#7a5a78');
  sky.addColorStop(0.72, '#e08a5a');
  sky.addColorStop(1, '#f6c453');
  g.fillStyle = sky;
  g.fillRect(0, 0, VW, VH);
  // Stars fading into the dusk and a low sun disc.
  for (let i = 0; i < 90; i++) {
    const sx = hash(i * 11.3) * VW;
    const sy = hash(i * 5.7) * VH * 0.42;
    g.fillStyle = `rgba(255,248,230,${0.25 + hash(i) * 0.6})`;
    circle(g, sx, sy, 1.4 + hash(i * 3) * 1.6);
    g.fill();
  }
  glow(g, VW * 0.5, VH * 0.66, 240, 0.8, '255,190,100');
  g.fillStyle = '#ffdf9e';
  circle(g, VW * 0.5, VH * 0.66, 52);
  g.fill();
  const ridge = (baseY, amp, color, seed) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, VH);
    for (let x = 0; x <= VW; x += 32) {
      const y = baseY - Math.abs(Math.sin(x * 0.004 + seed)) * amp - Math.sin(x * 0.013 + seed * 2) * amp * 0.3;
      g.lineTo(x, y);
    }
    g.lineTo(VW, VH);
    g.closePath();
    g.fill();
  };
  ridge(VH * 0.72, 120, '#4a5578', 1.2);
  ridge(VH * 0.82, 96, '#37486a', 3.9);
  ridge(VH * 0.94, 70, '#24382e', 6.1);
  // Lighthouse silhouette with a sweeping beam on the left headland.
  const lx = VW * 0.13;
  const ly = VH * 0.8;
  g.fillStyle = '#1c2a30';
  g.beginPath();
  g.moveTo(lx - 17, ly);
  g.lineTo(lx - 10, ly - 118);
  g.lineTo(lx + 10, ly - 118);
  g.lineTo(lx + 17, ly);
  g.closePath();
  g.fill();
  g.fillRect(lx - 13, ly - 136, 26, 20);
  const beamA = Math.sin(time * 0.4) * 0.5 - 0.15;
  g.save();
  g.globalCompositeOperation = 'lighter';
  const beamGrad = g.createRadialGradient(lx, ly - 126, 4, lx, ly - 126, 380);
  beamGrad.addColorStop(0, 'rgba(255,236,170,.55)');
  beamGrad.addColorStop(1, 'rgba(255,236,170,0)');
  g.fillStyle = beamGrad;
  g.beginPath();
  g.moveTo(lx, ly - 126);
  g.arc(lx, ly - 126, 380, beamA - 0.09, beamA + 0.09);
  g.closePath();
  g.fill();
  g.restore();
  glow(g, lx, ly - 126, 42, 0.9);
  // Windmill silhouette on the right ridge, sails turning.
  const wx = VW * 0.87;
  const wy = VH * 0.82;
  g.fillStyle = '#1c2a30';
  g.beginPath();
  g.moveTo(wx - 26, wy);
  g.lineTo(wx - 15, wy - 92);
  g.lineTo(wx + 15, wy - 92);
  g.lineTo(wx + 26, wy);
  g.closePath();
  g.fill();
  g.save();
  g.translate(wx, wy - 104);
  g.rotate(time * 0.35);
  g.strokeStyle = '#1c2a30';
  g.lineWidth = 7;
  g.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate(i * Math.PI / 2);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -72);
    g.stroke();
    g.fillStyle = 'rgba(28,42,48,.92)';
    g.fillRect(4, -70, 20, 44);
    g.restore();
  }
  g.restore();
  // Village rooftops with lit windows along the valley floor.
  for (let i = 0; i < 15; i++) {
    const hx = VW * 0.22 + i * VW * 0.04 + hash(i * 7) * 18;
    const hy = VH * 0.9 + hash(i * 3) * VH * 0.05;
    const hw = 44 + hash(i * 5) * 34;
    const hh = 30 + hash(i * 9) * 26;
    g.fillStyle = '#1a2c26';
    g.fillRect(hx - hw / 2, hy - hh, hw, hh);
    g.beginPath();
    g.moveTo(hx - hw / 2 - 7, hy - hh);
    g.lineTo(hx, hy - hh - 24);
    g.lineTo(hx + hw / 2 + 7, hy - hh);
    g.closePath();
    g.fill();
    for (let wIdx = 0; wIdx < 3; wIdx++) {
      if (hash(i * 13 + wIdx) < 0.35) continue;
      const winX = hx - hw / 3 + wIdx * hw / 3;
      const winY = hy - hh * 0.55;
      g.fillStyle = '#ffd66e';
      g.fillRect(winX - 3.4, winY - 4.4, 6.8, 8.8);
      glow(g, winX, winY, 17, 0.55);
    }
  }
}

export function drawTitle(g, S, VW, VH) {
  const time = S.time || 0;
  const titleT = S.titleT || 0;
  const fade = clamp(titleT / 1.1, 0, 1);
  const bg = assetImage('title-bg');
  if (bg) {
    // Slow Ken Burns drift over the painting.
    const drift = 1.04 + Math.sin(time * 0.05) * 0.015;
    g.save();
    g.translate(VW / 2, VH / 2);
    g.scale(drift, drift);
    g.translate(-VW / 2 + Math.sin(time * 0.07) * 9, -VH / 2);
    drawCover(g, bg, -14, -14, VW + 28, VH + 28, 0.46);
    g.restore();
  } else {
    drawTitleSilhouette(g, VW, VH, time);
  }
  // Legibility washes top and bottom, plus vignette.
  const topWash = g.createLinearGradient(0, 0, 0, VH * 0.62);
  topWash.addColorStop(0, 'rgba(16,18,36,.55)');
  topWash.addColorStop(1, 'rgba(16,18,36,0)');
  g.fillStyle = topWash;
  g.fillRect(0, 0, VW, VH * 0.62);
  const botWash = g.createLinearGradient(0, VH * 0.55, 0, VH);
  botWash.addColorStop(0, 'rgba(14,16,30,0)');
  botWash.addColorStop(1, 'rgba(14,16,30,.62)');
  g.fillStyle = botWash;
  g.fillRect(0, VH * 0.55, VW, VH * 0.45);
  vignette(g, VW, VH, 0.42);

  // Strings of festival lanterns sagging across the top corners.
  for (const [x0, x1, sag] of [[-30, VW * 0.42, 74], [VW * 0.58, VW + 30, 74]]) {
    g.strokeStyle = 'rgba(30,22,16,.65)';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(x0, -6);
    g.quadraticCurveTo((x0 + x1) / 2, sag, x1, -6);
    g.stroke();
    const n = 9;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * ((x0 + x1) / 2) + t * t * x1;
      const y = (1 - t) * (1 - t) * -6 + 2 * (1 - t) * t * sag + t * t * -6;
      const sway = Math.sin(time * 1.7 + i * 1.3 + x0) * 3;
      glow(g, x + sway, y + 17, 34, 0.55);
      g.fillStyle = ['#f6a83c', '#e2574c', '#ffd66e', '#7ac7d9'][(i + (x0 > 0 ? 2 : 0)) % 4];
      ellipse(g, x + sway, y + 17, 9.4, 12.4);
      g.fill();
      g.fillStyle = 'rgba(90,58,20,.9)';
      g.fillRect(x + sway - 4, y + 3, 8, 4.4);
    }
  }

  g.save();
  g.globalAlpha = fade;
  g.textAlign = 'center';
  const cx = VW / 2;
  const rise = (1 - fade) * 26;
  // Courier medallion above the title.
  const portrait = assetImage('npc-courier');
  const medY = VH * 0.185 + rise;
  if (portrait) {
    glow(g, cx, medY, 96, 0.55);
    g.save();
    circle(g, cx, medY, 54);
    g.clip();
    drawCover(g, portrait, cx - 54, medY - 54, 108, 108, 0.3);
    g.restore();
    g.strokeStyle = GOLD;
    g.lineWidth = 4;
    circle(g, cx, medY, 54);
    g.stroke();
    g.strokeStyle = 'rgba(255,246,224,.75)';
    g.lineWidth = 1.8;
    circle(g, cx, medY, 60);
    g.stroke();
    // Tiny lantern charm on the medallion rim.
    g.fillStyle = '#f6a83c';
    ellipse(g, cx, medY + 58, 9, 11.4);
    g.fill();
    g.strokeStyle = '#8a5a1e';
    g.lineWidth = 2;
    ellipse(g, cx, medY + 58, 9, 11.4);
    g.stroke();
  }
  // Game name with a warm gradient and deep storybook shadow.
  const titleY = VH * (portrait ? 0.415 : 0.36) + rise;
  g.font = `700 92px ${DISPLAY}`;
  try { g.letterSpacing = '3px'; } catch (e) { /* older canvas */ }
  g.shadowColor = 'rgba(20,12,6,.85)';
  g.shadowBlur = 22;
  g.shadowOffsetY = 7;
  const titleGrad = g.createLinearGradient(0, titleY - 82, 0, titleY + 8);
  titleGrad.addColorStop(0, '#fff6e0');
  titleGrad.addColorStop(0.55, '#ffe3a1');
  titleGrad.addColorStop(1, GOLD);
  g.fillStyle = titleGrad;
  g.fillText('Lanternvale', cx, titleY);
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  try { g.letterSpacing = '0px'; } catch (e) { /* older canvas */ }
  // Ornamental rule with a centre diamond.
  const ruleY = titleY + 30;
  g.strokeStyle = 'rgba(246,196,83,.9)';
  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(cx - 264, ruleY);
  g.lineTo(cx - 26, ruleY);
  g.moveTo(cx + 26, ruleY);
  g.lineTo(cx + 264, ruleY);
  g.stroke();
  g.save();
  g.translate(cx, ruleY);
  g.rotate(Math.PI / 4);
  g.fillStyle = GOLD;
  g.fillRect(-8, -8, 16, 16);
  g.restore();
  for (const side of [-1, 1]) {
    g.fillStyle = GOLD_LIGHT;
    circle(g, cx + side * 282, ruleY, 4.4);
    g.fill();
  }
  g.font = `italic 600 25px ${DISPLAY}`;
  g.fillStyle = '#ffe9bd';
  g.shadowColor = 'rgba(20,12,6,.8)';
  g.shadowBlur = 10;
  g.fillText('the town remembers every delivery', cx, ruleY + 44);
  g.shadowBlur = 0;
  // Breathing begin prompt.
  const breathe = 0.62 + 0.38 * Math.sin(time * 2.3);
  g.globalAlpha = fade * breathe;
  g.font = `700 24px ${SANS}`;
  g.fillStyle = CREAM;
  g.shadowColor = 'rgba(246,196,83,.8)';
  g.shadowBlur = 16 * breathe;
  g.fillText('Press Enter  ·  Click to begin', cx, VH * 0.745);
  g.shadowBlur = 0;
  g.globalAlpha = fade;
  // Controls line in a soft pill.
  const controls = 'WASD / arrows — walk    Shift — run    E — talk & ride    Space — sword    M — map';
  g.font = `600 14.5px ${SANS}`;
  const cw = g.measureText(controls).width + 44;
  g.fillStyle = 'rgba(24,18,12,.58)';
  roundRect(g, cx - cw / 2, VH * 0.79, cw, 34, 17);
  g.fill();
  g.strokeStyle = 'rgba(246,196,83,.45)';
  g.lineWidth = 1.6;
  roundRect(g, cx - cw / 2, VH * 0.79, cw, 34, 17);
  g.stroke();
  g.fillStyle = PARCHMENT;
  g.fillText(controls, cx, VH * 0.79 + 22.4);
  // Festival footnote.
  g.font = `italic 600 15.5px ${SERIF}`;
  g.fillStyle = 'rgba(255,233,189,.92)';
  g.fillText('Six deliveries before the Lantern Festival — and one parcel nobody remembers sending.', cx, VH - 42);
  g.restore();
  g.textAlign = 'left';
}

// ---------------------------------------------------------------------------
// HUD — wallet, quest tracker, banner, toast, dialogue, minimap, prompts
// ---------------------------------------------------------------------------

function compassOf(dx, dy) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const ang = Math.atan2(dx, -dy);
  const idx = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
  return names[idx];
}

function clockText(dayT) {
  const totalMinutes = Math.floor(((dayT % 1) + 1) % 1 * 24 * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

function drawWallet(g, S) {
  const x = 16;
  const y = 14;
  const w = 348;
  const h = 78;
  panel(g, x, y, w, h, 0.86);
  g.textAlign = 'left';
  // Coins with a spinning glint.
  g.font = `700 21px ${SANS}`;
  g.fillStyle = GOLD;
  g.fillText('◉', x + 20, y + 34);
  g.fillStyle = CREAM;
  g.fillText(String(S.coins || 0), x + 48, y + 34);
  g.font = `600 11px ${SANS}`;
  g.fillStyle = 'rgba(232,217,184,.75)';
  g.fillText('coins', x + 50, y + 50);
  // Lanterns gathered.
  g.font = `20px ${SANS}`;
  g.fillText('🏮', x + 128, y + 34);
  g.font = `700 21px ${SANS}`;
  g.fillStyle = CREAM;
  g.fillText(`${S.lanternCount || 0}/${S.lanternTotal || 20}`, x + 160, y + 34);
  g.font = `600 11px ${SANS}`;
  g.fillStyle = 'rgba(232,217,184,.75)';
  g.fillText('lanterns', x + 162, y + 50);
  // Clock, day phase and weather on the right.
  const night = S.night || 0;
  const dusk = S.dusk || 0;
  const phaseIcon = night > 0.5 ? '☾' : dusk > 0.35 ? '◐' : '☀';
  g.textAlign = 'right';
  g.font = `700 19px ${SANS}`;
  g.fillStyle = night > 0.5 ? '#bcd4f2' : GOLD_LIGHT;
  g.fillText(`${phaseIcon} ${clockText(S.dayT || 0)}`, x + w - 20, y + 34);
  g.font = `600 11.5px ${SANS}`;
  g.fillStyle = 'rgba(232,217,184,.8)';
  const weather = (S.rainAmt || 0) > 0.05 ? '🌧 rain over the vale' : night > 0.5 ? 'lanterns lit' : dusk > 0.35 ? 'dusk settling' : 'clear skies';
  g.fillText(weather, x + w - 20, y + 52);
  g.textAlign = 'left';
  // Stamina bar along the bottom edge.
  const stamina = clamp(S.stamina == null ? 100 : S.stamina, 0, 100);
  const bx = x + 20;
  const bw = w - 40;
  g.fillStyle = 'rgba(255,243,214,.16)';
  roundRect(g, bx, y + h - 17, bw, 8, 4);
  g.fill();
  const stamGrad = g.createLinearGradient(bx, 0, bx + bw, 0);
  stamGrad.addColorStop(0, stamina < 25 ? '#e2574c' : '#7ac74f');
  stamGrad.addColorStop(1, stamina < 25 ? '#f29b4a' : '#b8e986');
  g.fillStyle = stamGrad;
  if (stamina > 0) {
    roundRect(g, bx, y + h - 17, bw * stamina / 100, 8, 4);
    g.fill();
  }
  g.font = `700 7.5px ${SANS}`;
  g.fillStyle = 'rgba(43,32,19,.8)';
  g.fillText('STAMINA', bx + 7, y + h - 11.2);
}

function drawQuestTracker(g, S) {
  const x = 16;
  const y = 100;
  const w = 348;
  const h = 74;
  panel(g, x, y, w, h, 0.82);
  g.textAlign = 'left';
  g.fillStyle = GOLD_LIGHT;
  const title = S.questTitle || 'The Lantern Festival';
  let titleSize = 16.5;
  g.font = `700 ${titleSize}px ${DISPLAY}`;
  while (g.measureText('◆ ' + title).width > w - 66 && titleSize > 11) {
    titleSize -= 0.5;
    g.font = `700 ${titleSize}px ${DISPLAY}`;
  }
  g.fillText('◆ ' + title, x + 20, y + 26);
  // Objective name with distance and compass bearing.
  g.font = `600 13.5px ${SANS}`;
  g.fillStyle = CREAM;
  let objectiveLine = S.objectiveName || '';
  if (S.objective && S.player) {
    const dx = S.objective.x - S.player.x;
    const dy = S.objective.y - S.player.y;
    const metres = Math.round(Math.hypot(dx, dy) / 10);
    objectiveLine += `  ·  ${metres} m ${compassOf(dx, dy)}`;
  }
  if (objectiveLine) g.fillText('→ ' + objectiveLine, x + 20, y + 47);
  g.font = `italic 600 12.5px ${SERIF}`;
  g.fillStyle = 'rgba(232,217,184,.85)';
  if (S.questStage) g.fillText(S.questStage, x + 20, y + 65);
  // Gold diamond marker echoing the world pillar.
  g.save();
  g.translate(x + w - 26, y + 24 + Math.sin((S.time || 0) * 3) * 2.4);
  g.rotate(Math.PI / 4);
  g.fillStyle = GOLD;
  g.fillRect(-7, -7, 14, 14);
  g.strokeStyle = '#8a5a1e';
  g.lineWidth = 2;
  g.strokeRect(-7, -7, 14, 14);
  g.restore();
}

const REGION_ART = {
  market: 'region-market',
  harbor: 'region-harbor',
  ridge: 'region-mine',
  farm: 'region-fields',
  grove: 'region-grove',
};

function drawBanner(g, S, VW) {
  const banner = S.banner;
  if (!banner || !banner.zone) return;
  const age = (S.time || 0) - (banner.since || 0);
  if (age < 0 || age > 4.4) return;
  const alpha = age < 0.55 ? age / 0.55 : age > 3.6 ? Math.max(0, (4.4 - age) / 0.8) : 1;
  const zone = banner.zone;
  const w = 560;
  const h = 128;
  const x = VW / 2 - w / 2;
  const y = 58 + (1 - alpha) * -14;
  g.save();
  g.globalAlpha = alpha;
  g.shadowColor = 'rgba(10,8,4,.5)';
  g.shadowBlur = 18;
  g.shadowOffsetY = 6;
  roundRect(g, x, y, w, h, 16);
  g.fillStyle = PANEL_BG;
  g.fill();
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  // Region painting as a wide strip across the top of the card.
  const art = assetImage(REGION_ART[zone.id] || '');
  g.save();
  roundRect(g, x, y, w, h, 16);
  g.clip();
  if (art) {
    drawCover(g, art, x, y, w, 66, 0.5);
    const fadeGrad = g.createLinearGradient(0, y + 26, 0, y + 72);
    fadeGrad.addColorStop(0, 'rgba(34,26,18,0)');
    fadeGrad.addColorStop(1, 'rgba(34,26,18,.96)');
    g.fillStyle = fadeGrad;
    g.fillRect(x, y + 26, w, 46);
  } else {
    const wash = g.createLinearGradient(x, y, x + w, y + h);
    wash.addColorStop(0, zone.accent || GOLD);
    wash.addColorStop(1, 'rgba(34,26,18,1)');
    g.globalAlpha = alpha * 0.5;
    g.fillStyle = wash;
    g.fillRect(x, y, w, h);
    g.globalAlpha = alpha;
  }
  g.restore();
  g.strokeStyle = zone.accent || GOLD;
  g.lineWidth = 2.4;
  roundRect(g, x, y, w, h, 16);
  g.stroke();
  g.textAlign = 'center';
  try { g.letterSpacing = '5px'; } catch (e) { /* older canvas */ }
  g.font = `700 12px ${SANS}`;
  g.fillStyle = zone.accent || GOLD_LIGHT;
  g.fillText('✦  NOW ENTERING  ✦', VW / 2, y + 84);
  try { g.letterSpacing = '1px'; } catch (e) { /* older canvas */ }
  g.font = `700 34px ${DISPLAY}`;
  g.fillStyle = CREAM;
  g.shadowColor = 'rgba(0,0,0,.65)';
  g.shadowBlur = 8;
  g.fillText(zone.name, VW / 2, y + 112);
  g.shadowBlur = 0;
  try { g.letterSpacing = '0px'; } catch (e) { /* older canvas */ }
  if (zone.sub) {
    g.font = `italic 600 14px ${SERIF}`;
    g.fillStyle = 'rgba(255,233,189,.92)';
    // Subtitle sits under the card so the name stays the hero.
    g.fillText(zone.sub, VW / 2, y + h + 24);
  }
  g.restore();
  g.textAlign = 'left';
}

function drawToast(g, S, VW) {
  const toast = S.toast;
  if (!toast || !toast.text) return;
  const age = (S.time || 0) - (toast.since || 0);
  if (age < 0 || age > 3.6) return;
  const alpha = age < 0.3 ? age / 0.3 : age > 3 ? Math.max(0, (3.6 - age) / 0.6) : 1;
  g.save();
  g.globalAlpha = alpha;
  g.font = `700 16px ${SANS}`;
  const w = g.measureText(toast.text).width + 52;
  const x = VW / 2 - w / 2;
  const y = S.banner ? 240 : 26;
  panel(g, x, y, w, 40, 0.9, 20);
  g.fillStyle = GOLD_LIGHT;
  g.textAlign = 'center';
  g.fillText('✦ ' + toast.text, VW / 2, y + 26);
  g.restore();
  g.textAlign = 'left';
}

function drawDialogue(g, S, VW, VH) {
  const d = S.dialogue;
  if (!d) return;
  const w = Math.min(860, VW - 460);
  const h = 98;
  const x = VW / 2 - w / 2;
  const y = VH - h - 12;
  panel(g, x, y, w, h, 0.93, 16);
  let textX = x + 28;
  const portrait = d.portrait ? assetImage(d.portrait) : null;
  if (portrait) {
    const px = x + 20;
    const py = y + 14;
    const ps = h - 28;
    g.save();
    roundRect(g, px, py, ps, ps, 12);
    g.clip();
    drawCover(g, portrait, px, py, ps, ps, 0.28);
    g.restore();
    g.strokeStyle = GOLD;
    g.lineWidth = 2.4;
    roundRect(g, px, py, ps, ps, 12);
    g.stroke();
    textX = px + ps + 22;
  } else {
    // Initial medallion when no portrait painting exists.
    const cx = x + 54;
    const cy = y + h / 2;
    g.fillStyle = '#5d4a30';
    circle(g, cx, cy, 34);
    g.fill();
    g.strokeStyle = GOLD;
    g.lineWidth = 2.4;
    circle(g, cx, cy, 34);
    g.stroke();
    g.fillStyle = GOLD_LIGHT;
    g.font = `700 30px ${DISPLAY}`;
    g.textAlign = 'center';
    g.fillText((d.name || '?').charAt(0), cx, cy + 11);
    g.textAlign = 'left';
    textX = x + 108;
  }
  g.fillStyle = GOLD_LIGHT;
  g.font = `700 18px ${DISPLAY}`;
  g.fillText(d.name || '', textX, y + 32);
  if (d.role) {
    const nameW = g.measureText(d.name || '').width;
    g.font = `italic 600 13.5px ${SERIF}`;
    g.fillStyle = 'rgba(232,217,184,.8)';
    g.fillText('— ' + d.role, textX + nameW + 12, y + 32);
  }
  g.font = `600 16.5px ${SERIF}`;
  g.fillStyle = CREAM;
  const lines = wrapText(g, d.text || '', x + w - textX - 44).slice(0, 2);
  lines.forEach((line, i) => g.fillText(line, textX, y + 58 + i * 23));
  // Advance chevron, gently bouncing.
  const bounce = Math.abs(Math.sin((S.time || 0) * 3.4)) * 4;
  g.fillStyle = GOLD;
  g.font = `700 15px ${SANS}`;
  g.textAlign = 'right';
  g.fillText('▼', x + w - 22, y + h - 14 - bounce);
  g.font = `600 11px ${SANS}`;
  g.fillStyle = 'rgba(232,217,184,.7)';
  g.fillText('E', x + w - 40, y + h - 14 - bounce);
  g.textAlign = 'left';
}

function drawPrompt(g, S, VW, VH) {
  if (!S.prompt) return;
  g.save();
  g.font = `700 16px ${SANS}`;
  const w = g.measureText(S.prompt).width + 76;
  const x = VW / 2 - w / 2;
  const y = S.dialogue ? VH - 202 : VH - 86;
  panel(g, x, y, w, 42, 0.9, 21);
  // Key cap.
  g.fillStyle = GOLD;
  roundRect(g, x + 12, y + 8, 28, 26, 7);
  g.fill();
  g.fillStyle = '#4a3410';
  g.textAlign = 'center';
  g.font = `700 16px ${SANS}`;
  g.fillText('E', x + 26, y + 27);
  g.fillStyle = CREAM;
  g.textAlign = 'left';
  g.fillText(S.prompt, x + 52, y + 27);
  g.restore();
}

const ZONE_MAP_COLORS = {
  market: '#a8bf6a',
  harbor: '#7fb6a8',
  ridge: '#93a7ba',
  farm: '#d9b45e',
  grove: '#4d7d58',
};

function drawMinimap(g, S, VW) {
  const radius = 78;
  const cx = VW - radius - 18;
  const cy = radius + 18;
  const scale = (radius * 2) / WORLD.w;
  const mapX = (wx) => cx - radius + wx * scale;
  const mapY = (wy) => cy - radius + wy * (radius * 2 / WORLD.h);
  g.save();
  g.shadowColor = 'rgba(10,8,4,.5)';
  g.shadowBlur = 14;
  g.shadowOffsetY = 4;
  circle(g, cx, cy, radius + 5);
  g.fillStyle = PANEL_BG;
  g.fill();
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  g.save();
  circle(g, cx, cy, radius);
  g.clip();
  // Zone washes, sea, river and roads in miniature.
  for (const zone of ZONES) {
    g.fillStyle = ZONE_MAP_COLORS[zone.id] || '#8fae6a';
    g.fillRect(mapX(zone.xMin), mapY(zone.yMin), (zone.xMax - zone.xMin) * scale, (zone.yMax - zone.yMin) * (radius * 2 / WORLD.h));
  }
  g.fillStyle = '#3d93b2';
  g.beginPath();
  g.moveTo(mapX(0), mapY(0));
  for (let y = 0; y <= WORLD.h; y += 140) g.lineTo(mapX(coastX(y)), mapY(y));
  g.lineTo(mapX(0), mapY(WORLD.h));
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(87,182,207,.95)';
  g.lineWidth = 3.4;
  g.lineCap = 'round';
  g.beginPath();
  RIVER.forEach(([x, y], i) => (i === 0 ? g.moveTo(mapX(x), mapY(y)) : g.lineTo(mapX(x), mapY(y))));
  g.stroke();
  g.strokeStyle = 'rgba(240,224,186,.85)';
  g.lineWidth = 2.2;
  for (const road of ROADS) {
    g.beginPath();
    road.forEach(([x, y], i) => (i === 0 ? g.moveTo(mapX(x), mapY(y)) : g.lineTo(mapX(x), mapY(y))));
    g.stroke();
  }
  // Route dashes in gold.
  if (S.route && S.route.length > 1) {
    g.strokeStyle = GOLD;
    g.lineWidth = 2.8;
    g.setLineDash([4, 4]);
    g.lineDashOffset = -(S.time || 0) * 18;
    g.beginPath();
    S.route.forEach((p, i) => (i === 0 ? g.moveTo(mapX(p.x), mapY(p.y)) : g.lineTo(mapX(p.x), mapY(p.y))));
    g.stroke();
    g.setLineDash([]);
  }
  // Landmarks as tiny glyphs.
  g.textAlign = 'center';
  for (const place of PLACES) {
    g.font = `10px ${SANS}`;
    const glyph = { lighthouse: '✦', windmill: '✿', mine: '⛏', chapel: '✚', grove: '🌿', harbor: '⚓', market: '🏮', farm: '🌾' }[place.kind] || '·';
    g.fillText(glyph, mapX(place.x), mapY(place.y) + 3.4);
  }
  // Townsfolk dots.
  for (const npc of S.npcs || []) {
    g.fillStyle = npc.color || '#fff3d6';
    circle(g, mapX(npc.x), mapY(npc.y), 2.6);
    g.fill();
    g.strokeStyle = 'rgba(43,32,19,.7)';
    g.lineWidth = 1;
    circle(g, mapX(npc.x), mapY(npc.y), 2.6);
    g.stroke();
  }
  // Objective: pulsing gold point.
  if (S.objective) {
    const ox = mapX(S.objective.x);
    const oy = mapY(S.objective.y);
    const pulse = 5 + Math.sin((S.time || 0) * 4) * 1.8;
    glow(g, ox, oy, 17, 0.8);
    g.fillStyle = GOLD;
    circle(g, ox, oy, pulse);
    g.fill();
    g.strokeStyle = '#8a5a1e';
    g.lineWidth = 1.8;
    circle(g, ox, oy, pulse);
    g.stroke();
  }
  // Player arrow, rotated toward facing.
  if (S.player) {
    const px = mapX(S.player.x);
    const py = mapY(S.player.y);
    glow(g, px, py, 16, 0.75);
    g.save();
    g.translate(px, py);
    g.rotate((S.player.face || 1) > 0 ? 0 : Math.PI);
    g.fillStyle = '#fff6e0';
    g.strokeStyle = '#8a5a1e';
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(9, 0);
    g.lineTo(-6.4, -5.6);
    g.lineTo(-3, 0);
    g.lineTo(-6.4, 5.6);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }
  // Glass sheen.
  const sheen = g.createRadialGradient(cx - radius * 0.4, cy - radius * 0.5, 8, cx, cy, radius * 1.25);
  sheen.addColorStop(0, 'rgba(255,255,255,.2)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  g.restore();
  // Brass rim, tick marks and north marker.
  g.strokeStyle = GOLD;
  g.lineWidth = 3;
  circle(g, cx, cy, radius + 2.4);
  g.stroke();
  g.strokeStyle = 'rgba(255,246,224,.5)';
  g.lineWidth = 1.4;
  circle(g, cx, cy, radius - 3);
  g.stroke();
  g.strokeStyle = 'rgba(246,196,83,.8)';
  g.lineWidth = 2.2;
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * (radius - 7), cy + Math.sin(a) * (radius - 7));
    g.lineTo(cx + Math.cos(a) * (radius - 1), cy + Math.sin(a) * (radius - 1));
    g.stroke();
  }
  g.fillStyle = GOLD;
  circle(g, cx, cy - radius - 2, 11);
  g.fill();
  g.fillStyle = '#4a3410';
  g.font = `700 12px ${SANS}`;
  g.textAlign = 'center';
  g.fillText('N', cx, cy - radius + 2.4);
  // Zone name under the compass.
  if (S.player) {
    const zone = zoneAt(S.player.x, S.player.y);
    g.font = `700 12.5px ${DISPLAY}`;
    const label = zone.name;
    const w = g.measureText(label).width + 26;
    g.fillStyle = 'rgba(34,26,18,.82)';
    roundRect(g, cx - w / 2, cy + radius + 12, w, 24, 12);
    g.fill();
    g.strokeStyle = zone.accent || GOLD;
    g.lineWidth = 1.6;
    roundRect(g, cx - w / 2, cy + radius + 12, w, 24, 12);
    g.stroke();
    g.fillStyle = CREAM;
    g.fillText(label, cx, cy + radius + 28.4);
  }
  g.restore();
  g.textAlign = 'left';
}

// Gold arrow pinned to the screen edge when the objective is off-view.
function drawOffscreenArrow(g, S, VW, VH) {
  if (!S.objective || !S.player || !S.cam) return;
  const zoom = S.cam.zoom || 0.8;
  const sx = VW / 2 + (S.objective.x - S.cam.x) * zoom;
  const sy = VH / 2 + (S.objective.y - S.cam.y) * zoom;
  const margin = 54;
  if (sx > margin && sx < VW - margin && sy > margin && sy < VH - margin) return;
  const cx = VW / 2;
  const cy = VH / 2;
  const ang = Math.atan2(sy - cy, sx - cx);
  let ex = clamp(sx, margin, VW - margin);
  let ey = clamp(sy, margin + 30, VH - margin);
  // Keep the arrow clear of the left HUD column and the minimap.
  if (ex < 404 && ey < 512) ex = 404;
  if (ex > VW - 236 && ey < 236) ey = 236;
  const metres = Math.round(dist(S.player.x, S.player.y, S.objective.x, S.objective.y) / 10);
  g.save();
  glow(g, ex, ey, 44, 0.65);
  g.translate(ex, ey);
  g.rotate(ang);
  const bob = Math.sin((S.time || 0) * 4) * 4;
  g.translate(bob, 0);
  g.fillStyle = GOLD;
  g.strokeStyle = '#8a5a1e';
  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(22, 0);
  g.lineTo(-12, -14);
  g.lineTo(-5, 0);
  g.lineTo(-12, 14);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
  g.save();
  g.font = `700 13px ${SANS}`;
  const label = `${metres} m`;
  const w = g.measureText(label).width + 20;
  g.fillStyle = 'rgba(34,26,18,.85)';
  roundRect(g, ex - w / 2, ey + 20, w, 23, 11);
  g.fill();
  g.fillStyle = GOLD_LIGHT;
  g.textAlign = 'center';
  g.fillText(label, ex, ey + 36);
  g.restore();
  g.textAlign = 'left';
}

function drawWishChoice(g, S, VW, VH) {
  if (!S.wishChoice) return;
  g.save();
  const options = S.wishOptions && S.wishOptions.length ? S.wishOptions : ['Stay.', 'Go and see.', 'Come back.'];
  g.fillStyle = 'rgba(14,16,30,.55)';
  g.fillRect(0, 0, VW, VH);
  const w = 620;
  const h = 360;
  const x = VW / 2 - w / 2;
  const y = VH / 2 - h / 2;
  panel(g, x, y, w, h, 0.95, 20);
  g.textAlign = 'center';
  // Blank lantern waiting for its wish.
  const lx = VW / 2;
  const ly = y + 76 + Math.sin((S.time || 0) * 2) * 4;
  glow(g, lx, ly, 76, 0.75);
  const lanternImg = iconImage('lantern');
  if (lanternImg) {
    drawSprite(g, lanternImg, lx, ly + 34, 72);
  } else {
    g.fillStyle = '#ffe9a8';
    ellipse(g, lx, ly, 27, 33);
    g.fill();
    g.strokeStyle = 'rgba(146,84,20,.7)';
    g.lineWidth = 2.2;
    for (const t of [-0.6, -0.3, 0, 0.3, 0.6]) {
      g.beginPath();
      g.ellipse(lx, ly, Math.max(4, 27 * Math.sqrt(1 - t * t)), 33, 0, 0, TAU);
      g.stroke();
    }
    g.fillStyle = '#8a5a1e';
    g.fillRect(lx - 11, ly - 39, 22, 8);
    g.fillRect(lx - 11, ly + 31, 22, 8);
  }
  g.fillStyle = GOLD_LIGHT;
  g.font = `700 15px ${SANS}`;
  try { g.letterSpacing = '4px'; } catch (e) { /* older canvas */ }
  g.fillText('THE SEVENTH PARCEL', VW / 2, y + 142);
  try { g.letterSpacing = '0px'; } catch (e) { /* older canvas */ }
  g.fillStyle = CREAM;
  g.font = `italic 600 19px ${SERIF}`;
  g.fillText('"For whoever carried everyone else — write yours."', VW / 2, y + 172);
  options.slice(0, 3).forEach((option, i) => {
    const oy = y + 196 + i * 52;
    const ow = 420;
    const ox = VW / 2 - ow / 2;
    g.fillStyle = 'rgba(255,243,214,.08)';
    roundRect(g, ox, oy, ow, 42, 12);
    g.fill();
    g.strokeStyle = 'rgba(246,196,83,.65)';
    g.lineWidth = 2;
    roundRect(g, ox, oy, ow, 42, 12);
    g.stroke();
    g.fillStyle = GOLD;
    circle(g, ox + 30, oy + 21, 14);
    g.fill();
    g.fillStyle = '#4a3410';
    g.font = `700 16px ${SANS}`;
    g.fillText(String(i + 1), ox + 30, oy + 27);
    g.fillStyle = CREAM;
    g.font = `italic 700 20px ${DISPLAY}`;
    g.fillText(option, VW / 2 + 14, oy + 28);
  });
  g.font = `600 13px ${SANS}`;
  g.fillStyle = 'rgba(232,217,184,.8)';
  g.fillText('Press 1 – 3 to write your wish', VW / 2, y + h - 18);
  g.restore();
  g.textAlign = 'left';
}

function drawFestivalCard(g, S, VW, VH) {
  if (!S.festivalCard) return;
  g.fillStyle = 'rgba(14,16,30,.5)';
  g.fillRect(0, 0, VW, VH);
  // Confetti lanterns drifting up behind the card.
  const time = S.time || 0;
  for (let i = 0; i < 36; i++) {
    const seed = i * 13.9;
    const x = hash(seed) * VW + Math.sin(time * 0.9 + seed) * 22;
    const rise = (hash(seed + 1) + time * 0.045) % 1;
    const y = VH - rise * (VH + 80) + 40;
    glow(g, x, y, 30, 0.5);
    g.fillStyle = ['#f6a83c', '#e2574c', '#ffd66e', '#7ac7d9'][(i) % 4];
    ellipse(g, x, y, 8.4, 11);
    g.fill();
  }
  const w = 720;
  const h = 470;
  const x = VW / 2 - w / 2;
  const y = VH / 2 - h / 2;
  panel(g, x, y, w, h, 0.96, 22);
  const art = assetImage('festival');
  g.save();
  roundRect(g, x + 16, y + 16, w - 32, 272, 14);
  g.clip();
  if (art) {
    drawCover(g, art, x + 16, y + 16, w - 32, 272, 0.5);
  } else {
    const grad = g.createLinearGradient(0, y, 0, y + 288);
    grad.addColorStop(0, '#2c3e63');
    grad.addColorStop(1, '#7a4a63');
    g.fillStyle = grad;
    g.fillRect(x + 16, y + 16, w - 32, 272);
    for (let i = 0; i < 42; i++) {
      const lx = x + 40 + hash(i * 7.7) * (w - 80);
      const ly = y + 40 + hash(i * 3.9) * 220;
      glow(g, lx, ly, 26, 0.7);
      g.fillStyle = ['#f6a83c', '#e2574c', '#ffd66e'][i % 3];
      ellipse(g, lx, ly, 7.4, 9.6);
      g.fill();
    }
  }
  g.restore();
  g.strokeStyle = 'rgba(246,196,83,.8)';
  g.lineWidth = 2.4;
  roundRect(g, x + 16, y + 16, w - 32, 272, 14);
  g.stroke();
  g.textAlign = 'center';
  g.fillStyle = GOLD_LIGHT;
  g.font = `700 34px ${DISPLAY}`;
  g.fillText('🏮 The Lantern Festival 🏮', VW / 2, y + 336);
  g.font = `italic 600 18px ${SERIF}`;
  g.fillStyle = CREAM;
  const text = S.festivalText || 'Every lantern lit, every parcel home. Lanternvale glows because you carried the light.';
  wrapText(g, text, w - 120).slice(0, 3).forEach((line, i) => {
    g.fillText(line, VW / 2, y + 370 + i * 26);
  });
  g.font = `600 13px ${SANS}`;
  g.fillStyle = 'rgba(232,217,184,.85)';
  g.fillText(`◉ ${S.coins || 0} coins   ·   🏮 ${S.lanternCount || 0}/${S.lanternTotal || 20} lanterns   ·   press E to keep wandering`, VW / 2, y + h - 24);
  g.textAlign = 'left';
}

export function drawHud(g, S, VW, VH) {
  vignette(g, VW, VH, 0.3);
  drawWallet(g, S);
  drawQuestTracker(g, S);
  drawMinimap(g, S, VW);
  drawBanner(g, S, VW);
  drawToast(g, S, VW);
  drawOffscreenArrow(g, S, VW, VH);
  drawDialogue(g, S, VW, VH);
  drawPrompt(g, S, VW, VH);
  // Controls reminder, bottom-left, kept quiet.
  g.save();
  g.font = `600 12.5px ${SANS}`;
  const hint = 'WASD move · E talk/ride · Space sword · M map · R rain · N dusk · O overlay';
  const w = g.measureText(hint).width + 30;
  g.fillStyle = 'rgba(34,26,18,.62)';
  roundRect(g, 16, VH - 42, w, 28, 14);
  g.fill();
  g.fillStyle = 'rgba(255,243,214,.88)';
  g.textAlign = 'left';
  g.fillText(hint, 31, VH - 23.4);
  g.restore();
  drawWishChoice(g, S, VW, VH);
  drawFestivalCard(g, S, VW, VH);
}

// ---------------------------------------------------------------------------
// Full-screen parchment map
// ---------------------------------------------------------------------------

export function drawBigMap(g, S, VW, VH) {
  const parchment = assetImage('map-parchment');
  if (parchment) {
    drawCover(g, parchment, 0, 0, VW, VH, 0.5);
    g.fillStyle = 'rgba(74,52,28,.18)';
    g.fillRect(0, 0, VW, VH);
  } else {
    const grad = g.createRadialGradient(VW / 2, VH / 2, 120, VW / 2, VH / 2, Math.max(VW, VH) * 0.72);
    grad.addColorStop(0, '#f0dfba');
    grad.addColorStop(0.7, '#e3cd9e');
    grad.addColorStop(1, '#c8ab74');
    g.fillStyle = grad;
    g.fillRect(0, 0, VW, VH);
    // Parchment grain and age spots.
    for (let i = 0; i < 240; i++) {
      g.fillStyle = `rgba(150,116,66,${0.05 + hash(i * 3.3) * 0.1})`;
      circle(g, hash(i * 7.1) * VW, hash(i * 5.3) * VH, 2 + hash(i) * 9);
      g.fill();
    }
  }
  vignette(g, VW, VH, 0.36);

  // Map frame leaves room for title above and legend below.
  const frame = { x: 92, y: 84, w: VW - 184, h: VH - 196 };
  const sx = frame.w / WORLD.w;
  const sy = frame.h / WORLD.h;
  const mx = (wx) => frame.x + wx * sx;
  const my = (wy) => frame.y + wy * sy;
  g.save();
  g.shadowColor = 'rgba(60,40,16,.5)';
  g.shadowBlur = 22;
  g.shadowOffsetY = 8;
  roundRect(g, frame.x - 12, frame.y - 12, frame.w + 24, frame.h + 24, 18);
  g.fillStyle = 'rgba(240,223,186,.92)';
  g.fill();
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  g.strokeStyle = '#8a6a42';
  g.lineWidth = 3.4;
  roundRect(g, frame.x - 12, frame.y - 12, frame.w + 24, frame.h + 24, 18);
  g.stroke();
  g.strokeStyle = 'rgba(138,106,66,.55)';
  g.lineWidth = 1.6;
  roundRect(g, frame.x - 5, frame.y - 5, frame.w + 10, frame.h + 10, 14);
  g.stroke();

  g.save();
  roundRect(g, frame.x, frame.y, frame.w, frame.h, 12);
  g.clip();
  // Painted zone washes with soft blob edges.
  const zoneOrder = ['harbor', 'ridge', 'farm', 'grove', 'market'];
  for (const id of zoneOrder) {
    const zone = ZONES.find((z) => z.id === id);
    if (!zone) continue;
    g.fillStyle = ZONE_MAP_COLORS[id];
    g.globalAlpha = id === 'market' ? 0.85 : 0.72;
    const zx = mx(zone.xMin);
    const zy = my(zone.yMin);
    const zw = (zone.xMax - zone.xMin) * sx;
    const zh = (zone.yMax - zone.yMin) * sy;
    roundRect(g, zx, zy, zw, zh, 46);
    g.fill();
  }
  g.globalAlpha = 1;
  // Sea and river in map blue with a darker coastline ink.
  g.fillStyle = '#6fb3c9';
  g.beginPath();
  g.moveTo(mx(0), my(0));
  for (let y = 0; y <= WORLD.h; y += 90) g.lineTo(mx(coastX(y)), my(y));
  g.lineTo(mx(0), my(WORLD.h));
  g.closePath();
  g.fill();
  g.strokeStyle = '#3d7f9c';
  g.lineWidth = 3;
  g.beginPath();
  for (let y = 0; y <= WORLD.h; y += 90) {
    if (y === 0) g.moveTo(mx(coastX(y)), my(y));
    else g.lineTo(mx(coastX(y)), my(y));
  }
  g.stroke();
  g.strokeStyle = '#57a8c4';
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  RIVER.forEach(([x, y], i) => (i === 0 ? g.moveTo(mx(x), my(y)) : g.lineTo(mx(x), my(y))));
  g.stroke();
  // Wheat hatch on the fields, pine marks on the ridge, grove canopy dots.
  g.strokeStyle = 'rgba(170,118,36,.55)';
  g.lineWidth = 2;
  for (let x = 2420; x < 3300; x += 90) {
    g.beginPath();
    g.moveTo(mx(x), my(1120));
    g.lineTo(mx(x + 40), my(2280));
    g.stroke();
  }
  g.fillStyle = 'rgba(62,94,72,.8)';
  for (let i = 0; i < 90; i++) {
    const x = 1020 + hash(i * 9.7) * 2280;
    const y = 60 + hash(i * 4.3) * 760;
    const px = mx(x);
    const py = my(y);
    g.beginPath();
    g.moveTo(px, py - 9);
    g.lineTo(px - 6.4, py + 5);
    g.lineTo(px + 6.4, py + 5);
    g.closePath();
    g.fill();
  }
  for (let i = 0; i < 80; i++) {
    const x = 1060 + hash(i * 6.9) * 1120;
    const y = 1720 + hash(i * 8.1) * 700;
    g.fillStyle = 'rgba(38,92,58,.75)';
    circle(g, mx(x), my(y), 7 + hash(i) * 6);
    g.fill();
  }
  // Roads inked over the washes.
  g.strokeStyle = 'rgba(122,90,52,.9)';
  g.lineWidth = 5;
  for (const road of ROADS) {
    g.beginPath();
    road.forEach(([x, y], i) => (i === 0 ? g.moveTo(mx(x), my(y)) : g.lineTo(mx(x), my(y))));
    g.stroke();
  }
  g.strokeStyle = 'rgba(255,243,214,.85)';
  g.lineWidth = 2.2;
  for (const road of ROADS) {
    g.beginPath();
    road.forEach(([x, y], i) => (i === 0 ? g.moveTo(mx(x), my(y)) : g.lineTo(mx(x), my(y))));
    g.stroke();
  }
  // Golden route to the objective.
  if (S.route && S.route.length > 1) {
    g.strokeStyle = '#b8860b';
    g.lineWidth = 6.4;
    g.setLineDash([2, 13]);
    g.lineCap = 'round';
    g.lineDashOffset = -(S.time || 0) * 42;
    g.beginPath();
    S.route.forEach((p, i) => (i === 0 ? g.moveTo(mx(p.x), my(p.y)) : g.lineTo(mx(p.x), my(p.y))));
    g.stroke();
    g.strokeStyle = GOLD;
    g.lineWidth = 4;
    g.beginPath();
    S.route.forEach((p, i) => (i === 0 ? g.moveTo(mx(p.x), my(p.y)) : g.lineTo(mx(p.x), my(p.y))));
    g.stroke();
    g.setLineDash([]);
  }
  // Collectible lanterns still straying in the wild.
  for (const lantern of S.lanterns || []) {
    if (lantern.taken) continue;
    g.fillStyle = '#f6a83c';
    ellipse(g, mx(lantern.x), my(lantern.y), 4.4, 5.8);
    g.fill();
    g.strokeStyle = 'rgba(138,90,30,.8)';
    g.lineWidth = 1.2;
    ellipse(g, mx(lantern.x), my(lantern.y), 4.4, 5.8);
    g.stroke();
  }
  // Place icons and serif names.
  const placeGlyphs = {
    market: '🏮', harbor: '⚓', lighthouse: '✦', farm: '🌾', windmill: '✿',
    mine: '⛏', grove: '🌿', chapel: '✚', inn: '🍺', bakery: '🍞', smithy: '⚒', dock: '⛵',
  };
  g.textAlign = 'center';
  for (const place of PLACES) {
    const px = mx(place.x);
    const py = my(place.y);
    g.fillStyle = 'rgba(255,246,224,.92)';
    circle(g, px, py, 15);
    g.fill();
    g.strokeStyle = '#8a6a42';
    g.lineWidth = 2.2;
    circle(g, px, py, 15);
    g.stroke();
    g.font = `15px ${SANS}`;
    g.fillText(placeGlyphs[place.kind] || '✦', px, py + 5.4);
    g.font = `700 14px ${DISPLAY}`;
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(240,223,186,.92)';
    g.lineJoin = 'round';
    g.strokeText(place.name, px, py + 34);
    g.fillStyle = '#4a3410';
    g.fillText(place.name, px, py + 34);
  }
  // Objective pillar point.
  if (S.objective) {
    const ox = mx(S.objective.x);
    const oy = my(S.objective.y);
    const pulse = 1 + Math.sin((S.time || 0) * 3.6) * 0.16;
    glow(g, ox, oy, 44, 0.8);
    g.save();
    g.translate(ox, oy - 16);
    g.rotate(Math.PI / 4);
    g.fillStyle = GOLD;
    g.fillRect(-10 * pulse, -10 * pulse, 20 * pulse, 20 * pulse);
    g.strokeStyle = '#8a5a1e';
    g.lineWidth = 2.4;
    g.strokeRect(-10 * pulse, -10 * pulse, 20 * pulse, 20 * pulse);
    g.restore();
    g.strokeStyle = 'rgba(184,134,11,.85)';
    g.lineWidth = 2.6;
    ellipse(g, ox, oy + 4, 19 * pulse, 7.4 * pulse);
    g.stroke();
  }
  // Player marker with facing wedge.
  if (S.player) {
    const px = mx(S.player.x);
    const py = my(S.player.y);
    glow(g, px, py, 36, 0.8);
    g.fillStyle = '#fff6e0';
    circle(g, px, py, 11);
    g.fill();
    g.strokeStyle = '#b8860b';
    g.lineWidth = 3;
    circle(g, px, py, 11);
    g.stroke();
    g.save();
    g.translate(px, py);
    g.scale(S.player.face || 1, 1);
    g.fillStyle = '#c94f4f';
    g.beginPath();
    g.moveTo(16, 0);
    g.lineTo(4, -6);
    g.lineTo(4, 6);
    g.closePath();
    g.fill();
    g.restore();
    g.font = `700 13px ${SANS}`;
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(240,223,186,.95)';
    g.strokeText('You', px, py - 20);
    g.fillStyle = '#8a5a1e';
    g.fillText('You', px, py - 20);
  }
  g.restore(); // unclip

  // Title, compass rose and legend around the frame.
  g.textAlign = 'center';
  g.fillStyle = '#4a3410';
  g.font = `700 34px ${DISPLAY}`;
  g.fillText('✦  Lanternvale  ✦', VW / 2, 52);
  g.font = `italic 600 15px ${SERIF}`;
  g.fillStyle = 'rgba(90,64,34,.92)';
  g.fillText('every road lit, every parcel home', VW / 2, 76);
  const compassX = VW - 118;
  const compassY = 118;
  g.save();
  g.translate(compassX, compassY);
  g.fillStyle = 'rgba(255,246,224,.88)';
  circle(g, 0, 0, 40);
  g.fill();
  g.strokeStyle = '#8a6a42';
  g.lineWidth = 2.6;
  circle(g, 0, 0, 40);
  g.stroke();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const long = i % 2 === 0;
    g.fillStyle = i === 0 ? '#c94f4f' : '#8a6a42';
    g.save();
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, long ? -36 : -24);
    g.lineTo(6.4, 0);
    g.lineTo(-6.4, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.fillStyle = GOLD;
  circle(g, 0, 0, 6);
  g.fill();
  g.fillStyle = '#4a3410';
  g.font = `700 15px ${DISPLAY}`;
  g.fillText('N', 0, -46);
  g.restore();
  // Legend row under the map.
  const legend = [
    ['◆', GOLD, 'objective'],
    ['- -', '#b8860b', 'golden route'],
    ['🏮', '#f6a83c', 'stray lantern'],
    ['●', '#fff6e0', 'you are here'],
    ['⚓', '#4a3410', 'landmark'],
  ];
  g.font = `700 14px ${SANS}`;
  const legendW = legend.reduce((sum, [, , label]) => sum + g.measureText(label).width + 58, 0);
  let lx = VW / 2 - legendW / 2;
  const ly = VH - 58;
  g.fillStyle = 'rgba(62,42,22,.88)';
  roundRect(g, lx - 22, ly - 24, legendW + 44, 40, 20);
  g.fill();
  g.strokeStyle = 'rgba(246,196,83,.7)';
  g.lineWidth = 1.8;
  roundRect(g, lx - 22, ly - 24, legendW + 44, 40, 20);
  g.stroke();
  g.textAlign = 'left';
  for (const [glyph, color, label] of legend) {
    g.fillStyle = color;
    g.fillText(glyph, lx, ly + 2);
    g.fillStyle = '#ffe9bd';
    g.fillText(label, lx + 30, ly + 2);
    lx += g.measureText(label).width + 58;
  }
  g.textAlign = 'center';
  g.font = `600 13.5px ${SANS}`;
  g.fillStyle = 'rgba(74,52,16,.9)';
  g.fillText('M / Esc — close map', VW / 2, VH - 22);
  g.restore();
  g.textAlign = 'left';
}
