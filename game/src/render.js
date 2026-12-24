// Rendering for Lanternvale. Static terrain is pre-rendered once onto an
// offscreen canvas; buildings, people, vehicles and weather draw per frame
// sorted by y so the vale gets a soft 2.5D overlap.

import { WORLD, ROADS, BUILDINGS, STALLS, PLACES, ZONES, mulberry } from './world.js';

export const TREES = [];
export const FLOWERS = [];
const rng = mulberry(20261224);

// ---------- optional tile textures + sprites (v6) ----------
// Drop files into game/assets/ and they are picked up automatically:
//   tex-grass/cobble/dirt/water/sand/roof/wheat/forest.jpg — seamless
//     ground tiles, repeated with createPattern inside the pre-rendered
//     terrain (roofs pattern per building), so per-frame cost is zero.
//   spr-courier/villager/tree/lantern.png — transparent cut-outs drawn
//     in place of the hand-drawn figures.
// Missing files fail silently and every surface keeps its Canvas
// painting exactly as before. Texture loads ask main.js to rebuild the
// terrain once; sprite loads just start being used next frame.
const TEX_FILES = {
  grass: 'assets/tex-grass.jpg', cobble: 'assets/tex-cobble.jpg',
  dirt: 'assets/tex-dirt.jpg', water: 'assets/tex-water.jpg',
  sand: 'assets/tex-sand.jpg', roof: 'assets/tex-roof.jpg',
  wheat: 'assets/tex-wheat.jpg', forest: 'assets/tex-forest.jpg',
};
const SPR_FILES = {
  courier: 'assets/spr-courier.png', villager: 'assets/spr-villager.png',
  tree: 'assets/spr-tree.png', lantern: 'assets/spr-lantern.png',
  // Monster cut-outs (v9): three lantern-core slimes by haunt, the mine
  // bat and the grove mushroom. Any missing one keeps the jelly below.
  'slime-teal': 'assets/spr-slime-teal.png',
  'slime-amber': 'assets/spr-slime-amber.png',
  'slime-violet': 'assets/spr-slime-violet.png',
  bat: 'assets/spr-bat.png', mushroom: 'assets/spr-mushroom.png',
  // Painted building cut-outs (ModelScope): bakery / smithy forge /
  // harbor warehouse sheds / farmhouse / chapel / lighthouse cottage.
  // Any missing one keeps the hand-drawn building below.
  'bld-bakery': 'assets/bld-bakery.png',
  'bld-smithy': 'assets/bld-smithy.png',
  'bld-fishmarket': 'assets/bld-fishmarket.png',
  'bld-netloft': 'assets/bld-netloft.png',
  'bld-farmhouse': 'assets/bld-farmhouse.png',
  'bld-chapel': 'assets/bld-chapel.png',
  'bld-lighthouse': 'assets/bld-lighthouse.png',
  // v13 painted landmarks + item icons (ModelScope). Missing files
  // keep the hand-drawn figures / emoji below.
  'giant-tree': 'assets/spr-giant-tree.png',
  sailboat: 'assets/spr-sailboat.png',
  'icon-crate': 'assets/icon-crate.png', 'icon-bread': 'assets/icon-bread.png',
  'icon-key': 'assets/icon-key.png', 'icon-candle': 'assets/icon-candle.png',
  'icon-lantern': 'assets/icon-lantern.png', 'icon-hut': 'assets/icon-hut.png',
};
const textures = {}; // key -> HTMLImageElement (loaded only)
const sprites = {};
const patternCache = new WeakMap(); // ctx -> Map(key+tile -> CanvasPattern)

export function loadTileArt(onTextureReady) {
  for (const [key, src] of Object.entries(TEX_FILES)) {
    const img = new Image();
    img.onload = () => {
      textures[key] = img;
      for (const m of patternMaps) m.clear();
      if (onTextureReady) onTextureReady();
    };
    img.onerror = () => { /* no texture for this surface: keep painting */ };
    img.src = src;
  }
  for (const [key, src] of Object.entries(SPR_FILES)) {
    const img = new Image();
    img.onload = () => { sprites[key] = img; };
    img.onerror = () => { /* no sprite: keep hand-drawn figure */ };
    img.src = src;
  }
}
const patternMaps = new Set();
// Pattern for a texture scaled so one tile spans `tile` world px.
// Cached per context; the terrain canvas is half-scale but its context
// transform makes pattern coordinates world-space, same as the fills.
function texPattern(g, key, tile = 256) {
  const img = textures[key];
  if (!img) return null;
  let m = patternCache.get(g);
  if (!m) { m = new Map(); patternCache.set(g, m); patternMaps.add(m); }
  const id = key + '@' + tile;
  if (!m.has(id)) {
    const p = g.createPattern(img, 'repeat');
    if (p && p.setTransform) {
      const s = tile / img.width;
      p.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0]));
    }
    m.set(id, p);
  }
  return m.get(id);
}
export function getSprite(key) { return sprites[key] || null; }

function distToRoads(x, y) {
  let best = 1e9;
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const [ax, ay] = road[i], [bx, by] = road[i + 1];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const px = ax + t * dx - x, py = ay + t * dy - y;
      best = Math.min(best, px * px + py * py);
    }
  }
  return Math.sqrt(best);
}

function scatter() {
  if (TREES.length) return;
  // Forest belts: grove south, ridge north, scattered copses elsewhere.
  const belts = [
    { x: 1500, y: 2180, rx: 620, ry: 300, n: 150 },
    { x: 2100, y: 380, rx: 900, ry: 260, n: 110 },
    { x: 900, y: 700, rx: 420, ry: 300, n: 60 },
    { x: 3050, y: 1150, rx: 300, ry: 420, n: 45 },
    { x: 1050, y: 1900, rx: 380, ry: 260, n: 50 },
  ];
  for (const b of belts) {
    for (let i = 0; i < b.n; i++) {
      const x = b.x + (rng() * 2 - 1) * b.rx;
      const y = b.y + (rng() * 2 - 1) * b.ry;
      if (x < 420 || x > WORLD.w - 60 || y < 60 || y > WORLD.h - 60) continue;
      if (distToRoads(x, y) < 78) continue;
      if (BUILDINGS.some((bd) => Math.abs(bd.x - x) < bd.w / 2 + 46 && Math.abs(bd.y - y) < bd.h / 2 + 46)) continue;
      if (PLACES.some((p) => Math.hypot(p.x - x, p.y - y) < 150)) continue;
      // Canopy follows the zone: dark grove, blue-grey ridge pines,
      // blossom-pink near the market, warm orchard green by the fields.
      const zone = y > 1620 && x > 980 && x < 2300 ? 'grove'
        : y < 920 ? 'ridge'
        : Math.hypot(x - 1700, y - 1250) < 640 ? 'market'
        : x > 2300 ? 'farm' : 'vale';
      TREES.push({
        x, y, s: 0.75 + rng() * 0.7, hue: rng(), zone,
        pine: rng() < (zone === 'ridge' ? 0.78 : zone === 'grove' ? 0.55 : 0.3),
      });
    }
  }
  for (let i = 0; i < 900; i++) {
    const x = 380 + rng() * (WORLD.w - 440), y = 40 + rng() * (WORLD.h - 80);
    if (distToRoads(x, y) < 40) continue;
    FLOWERS.push({ x, y, c: ['#f6d365', '#f2a7bb', '#ffffff', '#c3a6e8'][i % 4], s: 2 + rng() * 2.5 });
  }
  TREES.sort((a, b) => a.y - b.y);
}

export function makeTerrain() {
  scatter();
  const S = 0.5; // terrain canvas scale
  const c = document.createElement('canvas');
  c.width = WORLD.w * S; c.height = WORLD.h * S;
  const g = c.getContext('2d');
  g.scale(S, S);

  // Meadow base with soft patchwork (tex-grass tiles underneath when
  // present; the patchwork then reads as light variation over it)
  g.fillStyle = texPattern(g, 'grass', 288) || '#79b657';
  g.fillRect(0, 0, WORLD.w, WORLD.h);
  const patch = ['#82bf60', '#71ad52', '#8ac46a', '#76b45a'];
  for (let i = 0; i < 260; i++) {
    g.fillStyle = patch[i % 4];
    g.globalAlpha = textures.grass ? 0.22 : 0.5;
    g.beginPath();
    g.ellipse(rng() * WORLD.w, rng() * WORLD.h, 90 + rng() * 260, 60 + rng() * 160, rng() * 3, 0, 7);
    g.fill();
  }
  g.globalAlpha = 1;

  // Zone colour washes: each region keeps its own palette at thumbnail
  // size — teal coast, warm market, cool ridge, golden fields, deep grove.
  // Soft radial falloff keeps the seams from reading as hard borders.
  for (const z of ZONES) {
    const cx = (z.xMin + z.xMax) / 2, cy = (z.yMin + z.yMax) / 2;
    const r = Math.max(z.xMax - z.xMin, z.yMax - z.yMin) * 0.72;
    const wash = g.createRadialGradient(cx, cy, r * 0.25, cx, cy, r);
    wash.addColorStop(0, z.tint);
    wash.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = wash;
    g.fillRect(z.xMin - 200, z.yMin - 200, (z.xMax - z.xMin) + 400, (z.yMax - z.yMin) + 400);
  }
  // Grove floor goes properly dark under the canopy; ridge grass greys out.
  // v3: each wild zone owns a second/third dominant colour at thumbnail
  // size — deep teal grove, slate ridge, rust-red copper scree.
  g.fillStyle = 'rgba(18,66,52,.52)';
  g.beginPath(); g.ellipse(1500, 2180, 680, 350, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(24,92,66,.40)';
  g.beginPath(); g.ellipse(1320, 2050, 420, 240, 0.4, 0, 7); g.fill();
  // tex-forest: dark woodland floor tiled over the grove ellipse
  const forestPat = texPattern(g, 'forest', 256);
  if (forestPat) {
    g.save();
    g.globalAlpha = 0.82;
    g.fillStyle = forestPat;
    g.beginPath(); g.ellipse(1500, 2180, 680, 350, 0, 0, 7); g.fill();
    g.restore();
  }
  g.fillStyle = 'rgba(84,102,118,.42)';
  g.beginPath(); g.ellipse(2250, 320, 1100, 390, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(120,140,158,.34)';
  g.beginPath(); g.ellipse(1900, 240, 620, 240, -0.2, 0, 7); g.fill();
  // Pale summit drifts on the high ridge (not a snowfield — wind-scoured
  // limestone caps that catch the light above the chapel road).
  for (let i = 0; i < 26; i++) {
    const x = 1500 + rng() * 1500, y = 60 + rng() * 300;
    g.fillStyle = i % 2 ? 'rgba(232,238,240,.5)' : 'rgba(205,218,226,.45)';
    g.beginPath();
    g.ellipse(x, y, 50 + rng() * 110, 16 + rng() * 30, rng() * 0.6 - 0.3, 0, 7);
    g.fill();
  }
  // Blossom drifts around the market town — pink against the warm plaza.
  for (let i = 0; i < 130; i++) {
    const a = rng() * Math.PI * 2, rr = 300 + rng() * 330;
    g.fillStyle = i % 3 ? 'rgba(242,167,187,.75)' : 'rgba(255,214,224,.85)';
    g.beginPath();
    g.arc(1700 + Math.cos(a) * rr, 1250 + Math.sin(a) * rr * 0.78, 3 + rng() * 4.5, 0, 7);
    g.fill();
  }

  // Farm fields (east) — striped crop rows
  const fields = [
    { x: 2520, y: 1620, w: 620, h: 340, c1: '#e8c65a', c2: '#d4a93e' },
    { x: 2580, y: 1220, w: 520, h: 300, c1: '#a8c94e', c2: '#8fb83e' },
    { x: 2400, y: 2050, w: 560, h: 300, c1: '#c9d66a', c2: '#aec254' },
  ];
  const wheatPat = texPattern(g, 'wheat', 224);
  for (const f of fields) {
    g.fillStyle = wheatPat || f.c1; g.fillRect(f.x, f.y, f.w, f.h);
    if (wheatPat) { // keep each field's tint over the wheat tile
      g.save(); g.globalAlpha = 0.34; g.fillStyle = f.c1;
      g.fillRect(f.x, f.y, f.w, f.h); g.restore();
    }
    g.fillStyle = f.c2;
    g.save(); if (wheatPat) g.globalAlpha = 0.4;
    for (let x = f.x; x < f.x + f.w; x += 36) g.fillRect(x, f.y, 17, f.h);
    g.restore();
    g.strokeStyle = 'rgba(90,70,40,.45)'; g.lineWidth = 5; g.strokeRect(f.x, f.y, f.w, f.h);
  }

  // Northern ridge shading + mine scree
  const ridge = g.createLinearGradient(0, 0, 0, 700);
  ridge.addColorStop(0, 'rgba(120,130,110,.55)');
  ridge.addColorStop(1, 'rgba(120,130,110,0)');
  g.fillStyle = ridge; g.fillRect(700, 0, WORLD.w - 700, 700);
  // Copperdeep scree: a rust-red apron spilling from the mine mouth, so
  // the north-east reads warm against the slate ridge and teal grove.
  g.fillStyle = '#b06a44';
  g.beginPath(); g.ellipse(2920, 520, 430, 300, 0.3, 0, 7); g.fill();
  g.fillStyle = '#9c5636';
  g.beginPath(); g.ellipse(2980, 600, 330, 220, 0.5, 0, 7); g.fill();
  g.fillStyle = '#c47c4e';
  g.beginPath(); g.ellipse(2820, 430, 240, 150, 0.2, 0, 7); g.fill();
  const scree = ['#8a4a30', '#a85f3a', '#7d6a58', '#c98a56'];
  for (let i = 0; i < 170; i++) {
    g.fillStyle = scree[i % 4];
    g.beginPath();
    g.ellipse(2920 + (rng() * 2 - 1) * 390, 520 + (rng() * 2 - 1) * 260, 8 + rng() * 26, 6 + rng() * 16, rng() * 3, 0, 7);
    g.fill();
  }
  // Copper crystal clusters glinting in the scree + spoil heaps.
  for (let i = 0; i < 34; i++) {
    const x = 2620 + rng() * 620, y = 300 + rng() * 480;
    if (distToRoads(x, y) < 46) continue;
    g.fillStyle = '#5a4632';
    g.beginPath(); g.ellipse(x, y + 8, 20, 7, 0, 0, 7); g.fill();
    for (let j = 0; j < 3; j++) {
      const h = 13 + rng() * 17, dx = (j - 1) * 12;
      g.fillStyle = j % 2 ? '#d97e46' : '#b85f33';
      g.beginPath();
      g.moveTo(x + dx - 8, y + 8); g.lineTo(x + dx - 2, y + 8 - h);
      g.lineTo(x + dx + 3, y + 8 - h - 4); g.lineTo(x + dx + 8, y + 8);
      g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,220,170,.8)';
      g.beginPath();
      g.moveTo(x + dx, y + 8 - h); g.lineTo(x + dx + 6, y + 8); g.lineTo(x + dx + 1, y + 8);
      g.closePath(); g.fill();
    }
  }
  // Grove floor dressing: mushroom rings, mossy boulders, fern fans.
  for (let i = 0; i < 40; i++) {
    const x = 980 + rng() * 1250, y = 1760 + rng() * 660;
    if (distToRoads(x, y) < 52) continue;
    if (i % 3 === 0) { // mushroom ring
      for (let j = 0; j < 7; j++) {
        const a = (j / 7) * Math.PI * 2, mx = x + Math.cos(a) * 26, my = y + Math.sin(a) * 15;
        g.fillStyle = '#f2e6cf'; g.fillRect(mx - 2.4, my - 6, 4.8, 8);
        g.fillStyle = j % 2 ? '#c94f4f' : '#e08a4c';
        g.beginPath(); g.arc(mx, my - 6, 7.5, Math.PI, 0); g.fill();
        g.fillStyle = 'rgba(255,255,255,.85)';
        g.beginPath(); g.arc(mx - 2.4, my - 10, 1.8, 0, 7); g.fill();
      }
    } else if (i % 3 === 1) { // mossy boulder
      g.fillStyle = '#6e7f74';
      g.beginPath(); g.ellipse(x, y, 26 + rng() * 18, 17 + rng() * 10, rng(), 0, 7); g.fill();
      g.fillStyle = 'rgba(90,160,90,.75)';
      g.beginPath(); g.ellipse(x - 6, y - 9, 17, 8, -0.3, 0, 7); g.fill();
    } else { // fern fan
      g.strokeStyle = 'rgba(46,130,80,.9)'; g.lineWidth = 3.4; g.lineCap = 'round';
      for (let j = -2; j <= 2; j++) {
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + j * 12, y - 22, x + j * 20, y - 30 - Math.abs(j) * -4);
        g.stroke();
      }
    }
  }
  // Ridge dressing: slate slabs and standing stones along the high road.
  for (let i = 0; i < 46; i++) {
    const x = 1150 + rng() * 2100, y = 70 + rng() * 720;
    if (distToRoads(x, y) < 58) continue;
    g.fillStyle = i % 2 ? '#7d8b96' : '#66788a';
    g.beginPath();
    g.ellipse(x, y, 20 + rng() * 34, 12 + rng() * 16, rng() * 3, 0, 7);
    g.fill();
    g.fillStyle = 'rgba(230,238,242,.4)';
    g.beginPath(); g.ellipse(x - 6, y - 7, 13, 5, -0.4, 0, 7); g.fill();
  }

  // River from the ridge to the harbor (tex-water tiles along it)
  g.strokeStyle = texPattern(g, 'water', 256) || '#4f9db8'; g.lineCap = 'round';
  g.lineWidth = 74;
  g.beginPath();
  g.moveTo(2380, 120); g.bezierCurveTo(2050, 700, 1300, 900, 980, 1250);
  g.bezierCurveTo(760, 1490, 620, 1620, 430, 1700);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 10;
  g.beginPath();
  g.moveTo(2380, 120); g.bezierCurveTo(2050, 700, 1300, 900, 980, 1250);
  g.bezierCurveTo(760, 1490, 620, 1620, 430, 1700);
  g.stroke();
  // Stone arch bridge where the harbor road crosses (v11): voussoir arch,
  // cobbled deck, parapets with lamp piers at both ends.
  g.save();
  g.translate(1010, 1268); g.rotate(-0.06);
  g.fillStyle = 'rgba(25,55,70,.4)';
  g.beginPath(); g.ellipse(0, 52, 118, 26, 0, 0, 7); g.fill();
  g.fillStyle = '#8d99a0'; // arch barrel
  g.beginPath();
  g.moveTo(-112, 44); g.quadraticCurveTo(0, -34, 112, 44);
  g.lineTo(112, 58); g.quadraticCurveTo(0, 2, -112, 58);
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(90,105,115,.8)'; g.lineWidth = 3;
  for (let i = -5; i <= 5; i++) { // arch stones
    g.beginPath();
    g.moveTo(i * 20, 44 - Math.cos(i / 5.6) * 52 + 26);
    g.lineTo(i * 22, 58 - Math.cos(i / 5.6) * 40 + 16);
    g.stroke();
  }
  g.fillStyle = '#a8b4ba'; // deck
  g.beginPath();
  g.moveTo(-112, 30); g.quadraticCurveTo(0, -18, 112, 30);
  g.lineTo(112, 46); g.quadraticCurveTo(0, 0, -112, 46);
  g.closePath(); g.fill();
  g.fillStyle = texPattern(g, 'cobble', 128) || '#b8c2c6';
  g.save(); g.globalAlpha = 0.75;
  g.beginPath();
  g.moveTo(-112, 30); g.quadraticCurveTo(0, -18, 112, 30);
  g.lineTo(112, 46); g.quadraticCurveTo(0, 0, -112, 46);
  g.closePath(); g.fill(); g.restore();
  for (const side of [-1, 1]) { // parapets following the camber
    g.strokeStyle = '#7d8b96'; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-112, 30 + side * 20);
    g.quadraticCurveTo(0, -18 + side * 20, 112, 30 + side * 20);
    g.stroke();
    g.strokeStyle = '#9db0ba'; g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-112, 26 + side * 20);
    g.quadraticCurveTo(0, -22 + side * 20, 112, 26 + side * 20);
    g.stroke();
  }
  for (const px of [-112, 112]) for (const py of [6, 52]) { // lamp piers
    g.fillStyle = '#7d8b96'; g.fillRect(px - 10, py - 26, 20, 30);
    g.fillStyle = '#ffd66e'; g.beginPath(); g.arc(px, py - 34, 8, 0, 7); g.fill();
    g.fillStyle = '#4a3626';
    g.beginPath(); g.moveTo(px - 11, py - 40); g.lineTo(px, py - 50); g.lineTo(px + 11, py - 40);
    g.closePath(); g.fill();
  }
  g.restore();
  // Stepping-stone paths from every door, so buildings sit in the vale
  // instead of on it (v11).
  for (const bd of BUILDINGS) {
    const bx = bd.x, by = bd.y + bd.h / 2;
    for (let i = 0; i < 5; i++) {
      const yy = by + 14 + i * 21, xx = bx + Math.sin(i * 1.7 + bd.x) * 9;
      g.fillStyle = i % 2 ? '#c4b28e' : '#d3bf9c';
      g.beginPath(); g.ellipse(xx, yy, 17 - i, 8.4, Math.sin(bd.x + i) * 0.3, 0, 7); g.fill();
      g.strokeStyle = 'rgba(120,95,60,.45)'; g.lineWidth = 2; g.stroke();
    }
    // worn earth apron in front of the door
    g.fillStyle = 'rgba(180,150,105,.35)';
    g.beginPath(); g.ellipse(bx, by + 22, bd.w * 0.42, 26, 0, 0, 7); g.fill();
  }

  // Sea + beach on the west edge
  const sea = g.createLinearGradient(0, 0, 430, 0);
  sea.addColorStop(0, '#1668a0'); sea.addColorStop(0.55, '#2e93c4');
  sea.addColorStop(0.85, '#57b6cf'); sea.addColorStop(1, '#a5e3e8');
  const seaPath = () => {
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(300, 0);
    g.bezierCurveTo(360, 500, 300, 900, 380, 1300);
    g.bezierCurveTo(430, 1650, 360, 2050, 330, 2500);
    g.lineTo(0, 2500); g.closePath();
  };
  g.fillStyle = sea;
  seaPath(); g.fill();
  const waterPat = texPattern(g, 'water', 256);
  if (waterPat) { // tile over the gradient, keeping its depth falloff
    g.save(); g.globalAlpha = 0.55; g.fillStyle = waterPat;
    seaPath(); g.fill(); g.restore();
  }
  g.strokeStyle = texPattern(g, 'sand', 192) || '#ecd9a8'; g.lineWidth = 34;
  g.beginPath();
  g.moveTo(300, 0);
  g.bezierCurveTo(360, 500, 300, 900, 380, 1300);
  g.bezierCurveTo(430, 1650, 360, 2050, 330, 2500);
  g.stroke();
  // Wave sparkles
  g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 3;
  for (let i = 0; i < 90; i++) {
    const x = rng() * 290, y = rng() * WORLD.h;
    g.beginPath(); g.arc(x, y, 12 + rng() * 18, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  }

  // Harbor piers
  g.fillStyle = '#8a6a48';
  for (const py of [1280, 1400, 1520]) g.fillRect(180, py, 260, 26);
  g.fillStyle = '#6f5436';
  for (const py of [1280, 1400, 1520]) for (let x = 190; x < 440; x += 42) g.fillRect(x, py - 4, 7, 34);

  // Roads (tex-dirt tiles the road bed; centre strip stays painted)
  const dirtPat = texPattern(g, 'dirt', 192);
  for (const road of ROADS) {
    g.strokeStyle = dirtPat || '#c9a86f'; g.lineWidth = 56; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath(); road.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    g.strokeStyle = dirtPat ? 'rgba(220,191,138,.45)' : '#dcbf8a'; g.lineWidth = 44;
    g.beginPath(); road.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    g.strokeStyle = 'rgba(255,250,230,.55)'; g.lineWidth = 4; g.setLineDash([26, 30]);
    g.beginPath(); road.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    g.setLineDash([]);
  }

  // Market plaza cobbles + fountain base (tex-cobble when present)
  g.fillStyle = texPattern(g, 'cobble', 192) || '#d8c49a';
  g.beginPath(); g.ellipse(1700, 1250, 265, 205, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(140,115,75,.5)'; g.lineWidth = 3;
  for (let r = 60; r < 260; r += 42) { g.beginPath(); g.ellipse(1700, 1250, r, r * 0.77, 0, 0, 7); g.stroke(); }

  // Grove clearing
  g.fillStyle = 'rgba(70,110,70,.35)';
  g.beginPath(); g.ellipse(1500, 2130, 330, 220, 0, 0, 7); g.fill();

  // Flowers + grass tufts
  for (const f of FLOWERS) {
    g.fillStyle = f.c;
    g.beginPath(); g.arc(f.x, f.y, f.s, 0, 7); g.fill();
  }
  g.strokeStyle = 'rgba(60,110,50,.6)'; g.lineWidth = 2.4;
  for (let i = 0; i < 700; i++) {
    const x = 380 + rng() * (WORLD.w - 440), y = rng() * WORLD.h;
    g.beginPath();
    g.moveTo(x, y); g.lineTo(x - 4, y - 11);
    g.moveTo(x + 5, y); g.lineTo(x + 8, y - 12);
    g.stroke();
  }
  return c;
}

// ---------- entity drawing ----------

function shadow(g, x, y, rx, ry) {
  g.fillStyle = 'rgba(30,50,30,.28)';
  g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill();
}

// Label avoidance (v4): world labels are checked in screen space against
// the HUD furniture — quest panel, minimap, region banner, dialogue box,
// controls footer — and hidden rather than clipped underneath them.
// `view` is {camX, camY, hide, banner, dialogue} from main.js; without a
// view (title backdrop passes hide) labels draw as before.
const HUD_RECTS = [
  [8, 8, 364, 302],      // quest tracker + wallet + story strip (slim UI)
  [8, 682, 656, 34],     // controls footer
];
export function labelBlocked(sx, sy, w, view) {
  if (!view) return false;
  if (view.hide) return true;
  const x0 = sx - w / 2, x1 = sx + w / 2, y0 = sy - 15, y1 = sy + 15;
  if (x1 < 4 || x0 > 1276 || y1 < 4 || y0 > 716) return true; // off-screen
  const rects = [...HUD_RECTS];
  if (view.banner) rects.push([462, 36, 560, 150]);
  if (view.dialogue) rects.push([220, 598, 840, 118]);
  for (const [rx, ry, rw, rh] of rects) {
    if (x0 < rx + rw && x1 > rx && y0 < ry + rh && y1 > ry) return true;
  }
  // minimap circle
  const dx = Math.max(x0, Math.min(1184, x1)) - 1184;
  const dy = Math.max(y0, Math.min(96, y1)) - 96;
  if (dx * dx + dy * dy < 88 * 88) return true;
  return false;
}

export function drawTree(g, t, time) {
  const sway = Math.sin(time * 0.9 + t.x * 0.01) * 2.2;
  shadow(g, t.x + 14, t.y + 6, 34 * t.s, 12 * t.s);
  const spr = sprites.tree;
  if (spr) { // spr-tree cut-out, anchored at the trunk base, gentle sway
    const hgt = 158 * t.s, wid = hgt * (spr.width / spr.height);
    g.save();
    g.translate(t.x, t.y + 6);
    g.rotate(Math.sin(time * 0.9 + t.x * 0.01) * 0.016);
    if (t.hue > 0.5) g.scale(-1, 1); // mirror half the trees for variety
    g.drawImage(spr, -wid / 2, -hgt, wid, hgt);
    g.restore();
    return;
  }
  g.fillStyle = '#6b4a2e';
  g.fillRect(t.x - 5 * t.s, t.y - 26 * t.s, 10 * t.s, 30 * t.s);
  if (t.pine) {
    const greens = t.zone === 'ridge' ? ['#2c5a52', '#35685c', '#244e47']
      : t.zone === 'grove' ? ['#1f5233', '#265e3a', '#1a472b']
      : ['#2f6b45', '#35754c', '#2a5f3e'];
    for (let i = 0; i < 3; i++) {
      g.fillStyle = greens[i];
      const w = (52 - i * 13) * t.s, top = t.y - (52 + i * 30) * t.s;
      g.beginPath();
      g.moveTo(t.x - w / 2 + sway * i * 0.4, top + 44 * t.s);
      g.lineTo(t.x + sway * (i + 1) * 0.5, top);
      g.lineTo(t.x + w / 2 + sway * i * 0.4, top + 44 * t.s);
      g.closePath(); g.fill();
    }
  } else {
    const greens = t.zone === 'grove' ? ['#2e7040', '#38804a', '#429155', '#55a866']
      : t.zone === 'market' && t.hue > 0.45 ? ['#e8a7bb', '#f2b8c6', '#f6cbd4', '#e58ca8']
      : t.zone === 'farm' ? ['#6fa843', '#7fb84e', '#93c75c', '#a9d672']
      : ['#4d9448', '#5da653', '#6fb75e', '#87c96e'];
    const blobs = [[0, -62, 40], [-30, -42, 30], [30, -44, 32], [-8, -84, 30], [16, -70, 26]];
    blobs.forEach(([dx, dy, r], i) => {
      g.fillStyle = greens[(i + (t.hue * 4 | 0)) % 4];
      g.beginPath(); g.arc(t.x + dx * t.s + sway, t.y + dy * t.s, r * t.s, 0, 7); g.fill();
    });
    g.fillStyle = 'rgba(255,255,220,.35)';
    g.beginPath(); g.arc(t.x - 14 * t.s + sway, t.y - 78 * t.s, 13 * t.s, 0, 7); g.fill();
    if (t.hue > 0.72) { // fruit tree
      g.fillStyle = '#e2574c';
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4 + t.hue * 9;
        g.beginPath();
        g.arc(t.x + Math.cos(a) * 30 * t.s + sway, t.y - 58 * t.s + Math.sin(a) * 22 * t.s, 4.4 * t.s, 0, 7);
        g.fill();
      }
    }
  }
}

// ---------- distinctive buildings (v11) ----------
// Every building reads as its trade at a glance: roof silhouette, wall
// treatment, hanging sign icon and doorstep props differ by kind, and
// cottages vary by seed (roof shape, door/shutter colours, window form).
// Hand-drawn for now; painted ModelScope building art can layer over
// these silhouettes later without changing the layout.
const DOOR_COLS = ['#7a3b2e', '#2e5f6e', '#4a6b35', '#6b4a7a', '#9a5a1e', '#3f5a8c', '#8c4a56', '#5d7a3a'];
const SHUTTER_COLS = ['#c94f4f', '#3f7f8c', '#7a9a4d', '#e0a83c', '#9a5fa0', '#4f6d7a', '#b5542f', '#5f7263'];

function shade(hex, f) { // f<1 darker, f>1 lighter
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) * f) | 0;
  const gg = Math.min(255, ((n >> 8) & 255) * f) | 0;
  const b = Math.min(255, (n & 255) * f) | 0;
  return `rgb(${r},${gg},${b})`;
}

// Roof silhouettes. (x, baseY) is the eave line centre, hw half-width,
// peak height above the eaves. Returns ridge Y.
function roofShape(g, style, x, baseY, hw, peak) {
  g.beginPath();
  if (style === 'hip') { // truncated pyramid, flat ridge
    g.moveTo(x - hw, baseY); g.lineTo(x - hw * 0.42, baseY - peak);
    g.lineTo(x + hw * 0.42, baseY - peak); g.lineTo(x + hw, baseY);
    g.lineTo(x + hw - 12, baseY + 14); g.lineTo(x - hw + 12, baseY + 14);
  } else if (style === 'gambrel') { // barn: two slopes a side
    g.moveTo(x - hw, baseY); g.lineTo(x - hw * 0.72, baseY - peak * 0.62);
    g.lineTo(x - hw * 0.3, baseY - peak); g.lineTo(x + hw * 0.3, baseY - peak);
    g.lineTo(x + hw * 0.72, baseY - peak * 0.62); g.lineTo(x + hw, baseY);
    g.lineTo(x + hw - 12, baseY + 14); g.lineTo(x - hw + 12, baseY + 14);
  } else if (style === 'thatch') { // soft curved eaves, rounded ridge
    g.moveTo(x - hw, baseY + 4);
    g.quadraticCurveTo(x - hw * 0.7, baseY - peak * 0.85, x, baseY - peak);
    g.quadraticCurveTo(x + hw * 0.7, baseY - peak * 0.85, x + hw, baseY + 4);
    g.quadraticCurveTo(x, baseY + 22, x - hw, baseY + 4);
  } else if (style === 'mansard') { // inn: steep skirt + shallow top
    g.moveTo(x - hw, baseY); g.lineTo(x - hw * 0.78, baseY - peak * 0.72);
    g.lineTo(x - hw * 0.34, baseY - peak); g.lineTo(x + hw * 0.34, baseY - peak);
    g.lineTo(x + hw * 0.78, baseY - peak * 0.72); g.lineTo(x + hw, baseY);
    g.lineTo(x + hw - 12, baseY + 14); g.lineTo(x - hw + 12, baseY + 14);
  } else if (style === 'shed') { // lean-to slope (smithy / net loft)
    g.moveTo(x - hw, baseY - peak * 0.35); g.lineTo(x + hw * 0.55, baseY - peak);
    g.lineTo(x + hw, baseY - peak * 0.8); g.lineTo(x + hw, baseY + 8);
    g.lineTo(x - hw + 10, baseY + 14);
  } else { // gable (default), 'steep' just raises the peak
    g.moveTo(x - hw, baseY); g.lineTo(x, baseY - peak); g.lineTo(x + hw, baseY);
    g.lineTo(x + hw - 12, baseY + 14); g.lineTo(x - hw + 12, baseY + 14);
  }
  g.closePath();
  return baseY - peak;
}

function hangingSign(g, x, y, icon, time) {
  const sway = Math.sin(time * 1.6 + x * 0.02) * 0.05;
  g.strokeStyle = '#4a3626'; g.lineWidth = 4.4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x, y - 34); g.lineTo(x, y - 6); g.stroke(); // post stub
  g.save(); g.translate(x, y - 6); g.rotate(sway);
  g.strokeStyle = '#4a3626'; g.lineWidth = 2.6;
  g.beginPath(); g.moveTo(-13, 0); g.lineTo(-13, 8); g.moveTo(13, 0); g.lineTo(13, 8); g.stroke();
  g.fillStyle = '#5a4230'; roundRect(g, -21, 8, 42, 36, 6); g.fill();
  g.fillStyle = '#f6ecd8'; roundRect(g, -17, 12, 34, 28, 4); g.fill();
  g.translate(0, 26);
  if (icon === 'bread') {
    g.fillStyle = '#d99a4e';
    g.beginPath(); g.ellipse(0, 2, 13, 8.4, 0, 0, 7); g.fill();
    g.strokeStyle = '#a86a2e'; g.lineWidth = 2.4;
    for (const dx of [-7, 0, 7]) { g.beginPath(); g.moveTo(dx - 3, -3); g.lineTo(dx + 3, 1); g.stroke(); }
  } else if (icon === 'mug') {
    g.fillStyle = '#b5762e'; roundRect(g, -9, -6, 17, 16, 3); g.fill();
    g.fillStyle = '#fff6e0';
    for (const dx of [-6, 0, 6]) { g.beginPath(); g.arc(dx, -7, 4.6, 0, 7); g.fill(); }
    g.strokeStyle = '#8a5a1e'; g.lineWidth = 3;
    g.beginPath(); g.arc(11, 2, 6, -1.2, 1.2); g.stroke();
  } else if (icon === 'anvil') {
    g.fillStyle = '#4c4c52';
    g.beginPath();
    g.moveTo(-14, -6); g.lineTo(8, -6); g.lineTo(15, -1); g.lineTo(6, 2);
    g.lineTo(3, 2); g.lineTo(3, 7); g.lineTo(8, 10); g.lineTo(-8, 10);
    g.lineTo(-4, 7); g.lineTo(-4, 2); g.lineTo(-10, 0); g.closePath(); g.fill();
  } else if (icon === 'fish') {
    g.fillStyle = '#4f9db8';
    g.beginPath(); g.ellipse(-2, 0, 12, 6.4, 0, 0, 7); g.fill();
    g.beginPath(); g.moveTo(8, 0); g.lineTo(16, -7); g.lineTo(16, 7); g.closePath(); g.fill();
    g.fillStyle = '#22303a'; g.beginPath(); g.arc(-8, -1.6, 1.9, 0, 7); g.fill();
  } else if (icon === 'net') {
    g.strokeStyle = '#4f7a86'; g.lineWidth = 1.9;
    for (let i = -2; i <= 2; i++) {
      g.beginPath(); g.moveTo(i * 7 - 4, -10); g.lineTo(i * 7 + 4, 10); g.stroke();
      g.beginPath(); g.moveTo(-14, i * 5); g.lineTo(14, i * 5 + 3); g.stroke();
    }
    g.fillStyle = '#e2574c'; g.beginPath(); g.arc(10, -10, 3.6, 0, 7); g.fill();
  } else if (icon === 'wheat') {
    g.strokeStyle = '#c9973a'; g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(0, 12); g.lineTo(0, -11); g.stroke();
    g.fillStyle = '#e0a83c';
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      g.beginPath(); g.ellipse(s * 5.4, -8 + i * 5.4, 5.6, 2.8, s * -0.7, 0, 7); g.fill();
    }
  } else if (icon === 'pick') {
    g.strokeStyle = '#7d5c36'; g.lineWidth = 3.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-9, 11); g.lineTo(7, -7); g.stroke();
    g.strokeStyle = '#8d99a0'; g.lineWidth = 4;
    g.beginPath(); g.arc(2, -2, 13, Math.PI * 1.08, Math.PI * 1.85); g.stroke();
  } else if (icon === 'leaf') {
    g.fillStyle = '#5da653';
    g.beginPath(); g.moveTo(0, -12);
    g.quadraticCurveTo(13, -4, 8, 9); g.quadraticCurveTo(0, 13, -8, 9);
    g.quadraticCurveTo(-13, -4, 0, -12); g.fill();
    g.strokeStyle = '#3f7a3a'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(0, -10); g.lineTo(0, 12); g.stroke();
  } else if (icon === 'anchor') {
    g.strokeStyle = '#3d4a56'; g.lineWidth = 3.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, -8); g.lineTo(0, 10); g.stroke();
    g.beginPath(); g.moveTo(-8, -3); g.lineTo(8, -3); g.stroke();
    g.beginPath(); g.arc(0, -1, 11, 0.35, Math.PI - 0.35); g.stroke();
    g.beginPath(); g.arc(0, -11, 3.6, 0, 7); g.stroke();
  }
  g.restore();
}

function windowUnit(g, cx, cy, form, night, shutter) {
  if (night > 0.1) {
    const glow = g.createRadialGradient(cx, cy, 3, cx, cy, 56);
    glow.addColorStop(0, `rgba(255,205,105,${0.6 * night})`);
    glow.addColorStop(1, 'rgba(255,205,105,0)');
    g.fillStyle = glow;
    g.beginPath(); g.arc(cx, cy, 56, 0, 7); g.fill();
  }
  const glass = night > 0.16 ? '#ffe08a' : '#bfe0ea';
  if (shutter) {
    g.fillStyle = shutter;
    g.fillRect(cx - 24, cy - 15, 10, 30); g.fillRect(cx + 14, cy - 15, 10, 30);
    g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 1.8;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(cx - 24, cy - 9 + i * 7); g.lineTo(cx - 14, cy - 9 + i * 7);
      g.moveTo(cx + 14, cy - 9 + i * 7); g.lineTo(cx + 24, cy - 9 + i * 7);
      g.stroke();
    }
  }
  g.fillStyle = glass;
  if (form === 'round') { g.beginPath(); g.arc(cx, cy, 13, 0, 7); g.fill(); }
  else if (form === 'arch') {
    g.beginPath();
    g.moveTo(cx - 12, cy + 15); g.lineTo(cx - 12, cy - 4);
    g.arc(cx, cy - 4, 12, Math.PI, 0); g.lineTo(cx + 12, cy + 15);
    g.closePath(); g.fill();
  } else g.fillRect(cx - 13, cy - 15, 26, 30);
  g.strokeStyle = '#6b4a2e'; g.lineWidth = 3;
  if (form === 'round') { g.beginPath(); g.arc(cx, cy, 13, 0, 7); g.stroke(); }
  else if (form === 'arch') {
    g.beginPath();
    g.moveTo(cx - 12, cy + 15); g.lineTo(cx - 12, cy - 4);
    g.arc(cx, cy - 4, 12, Math.PI, 0); g.lineTo(cx + 12, cy + 15);
    g.closePath(); g.stroke();
  } else g.strokeRect(cx - 13, cy - 15, 26, 30);
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(cx, cy - 15); g.lineTo(cx, cy + 15);
  g.moveTo(cx - 13, cy); g.lineTo(cx + 13, cy);
  g.stroke();
  // flower box under square/arch windows
  if (form !== 'round') {
    g.fillStyle = '#7d5c36'; g.fillRect(cx - 15, cy + 15, 30, 8);
    const cols = ['#e2574c', '#f2a7bb', '#f6d365'];
    for (let i = -1; i < 2; i++) {
      g.fillStyle = cols[i + 1];
      g.beginPath(); g.arc(cx + i * 10, cy + 14, 4.2, 0, 7); g.fill();
    }
  }
}

// Painted building cut-outs by kind: [sprite key, drawn width in world
// units]. Front / three-quarter elevations, matching the hand-drawn
// buildings' read; anchored by their ground line. Missing file = the
// hand-drawn building below, unchanged.
const BLD_SPRITES = {
  bakery: ['bld-bakery', 232], smithy: ['bld-smithy', 154],
  fishmarket: ['bld-fishmarket', 224], netloft: ['bld-netloft', 198],
  farmhouse: ['bld-farmhouse', 272], chapel: ['bld-chapel', 252],
};

export function drawBuilding(g, b, time, night, view) {
  const { x, y, w, h } = b;
  const kind = b.kind || 'cottage';
  const seed = b.seed || 1;
  const base = y + h / 2;             // ground line of the front face
  const eave = y - h / 2 + 30;        // where roof meets wall
  const bld = BLD_SPRITES[kind];
  const bldSpr = bld && sprites[bld[0]];
  if (bldSpr) {
    const wid = bld[1], hgt = wid * (bldSpr.height / bldSpr.width);
    const bottom = base + 16;
    shadow(g, x + 14, bottom + 4, wid * 0.46, 17);
    g.drawImage(bldSpr, x - wid / 2, bottom - hgt, wid, hgt);
    if (night > 0.12) { // warm window glow over the painting
      const glow = g.createRadialGradient(x, bottom - hgt * 0.34, 4, x, bottom - hgt * 0.34, wid * 0.52);
      glow.addColorStop(0, `rgba(255,205,105,${0.34 * night})`);
      glow.addColorStop(1, 'rgba(255,205,105,0)');
      g.fillStyle = glow;
      g.beginPath(); g.arc(x, bottom - hgt * 0.34, wid * 0.52, 0, 7); g.fill();
    }
    if (kind === 'bakery') {
      // lettering on the painted blank sign + chimney smoke
      g.font = '700 13px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
      g.textAlign = 'center'; g.fillStyle = '#7a4a26';
      g.fillText('Crumb & Ember', x - 4, bottom - hgt * 0.285);
      for (const dx of [-wid * 0.36, wid * 0.36]) {
        g.fillStyle = 'rgba(255,255,255,.75)';
        for (let i = 0; i < 5; i++) {
          const ph = (time * 0.3 + i / 5 + (x % 7) / 7) % 1;
          g.globalAlpha = 0.55 * (1 - ph);
          g.beginPath();
          g.arc(x + dx + ph * 36, bottom - hgt - 6 - ph * 66, 6 + ph * 15, 0, 7);
          g.fill();
        }
        g.globalAlpha = 1;
      }
    } else if (kind === 'smithy') { // forge sparks over the painted fire
      g.fillStyle = '#ffd66e';
      for (let i = 0; i < 6; i++) {
        const ph = (time * 0.9 + i / 6) % 1;
        g.globalAlpha = 1 - ph;
        g.beginPath();
        g.arc(x + Math.sin(i * 7 + ph * 6) * 15, bottom - hgt * 0.3 - ph * 54, 2.2, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
    } else if (kind === 'fishmarket') {
      hangingSign(g, x - wid / 2 - 2, bottom - hgt + 56, 'fish', time);
    } else if (kind === 'netloft') {
      hangingSign(g, x + wid / 2 + 2, bottom - hgt + 52, 'net', time);
    }
    return;
  }
  shadow(g, x + 16, base + 10, w * 0.58, 20);

  // ---- walls, by trade ----
  const barnRed = kind === 'barn';
  g.fillStyle = barnRed ? '#a8402f' : b.wall;
  g.fillRect(x - w / 2, eave - 4, w, base - eave + 4);
  if (kind === 'fishmarket' || kind === 'netloft' || kind === 'ferryman' || kind === 'mineoffice') {
    // horizontal weatherboard siding, harbour-grey washed
    g.strokeStyle = 'rgba(90,105,110,.4)'; g.lineWidth = 2.2;
    for (let yy = eave + 8; yy < base; yy += 13) {
      g.beginPath(); g.moveTo(x - w / 2, yy); g.lineTo(x + w / 2, yy); g.stroke();
    }
  } else if (barnRed || kind === 'smithy') {
    // vertical planks
    g.strokeStyle = barnRed ? 'rgba(90,25,18,.5)' : 'rgba(90,65,40,.45)'; g.lineWidth = 2.4;
    for (let xx = x - w / 2 + 14; xx < x + w / 2; xx += 16) {
      g.beginPath(); g.moveTo(xx, eave); g.lineTo(xx, base); g.stroke();
    }
  } else if (kind === 'chapel') {
    // dressed stone courses
    g.strokeStyle = 'rgba(140,135,115,.55)'; g.lineWidth = 2.2;
    for (let yy = eave + 12; yy < base; yy += 17) {
      g.beginPath(); g.moveTo(x - w / 2, yy); g.lineTo(x + w / 2, yy); g.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const xx = x - w / 2 + 18 + i * (w - 30) / 5;
      g.beginPath(); g.moveTo(xx, eave + (i % 2) * 17); g.lineTo(xx, base); g.stroke();
    }
  } else {
    // plaster + timber frame (cottages, bakery, inn, farmhouse, hut)
    g.strokeStyle = 'rgba(110,80,50,.55)'; g.lineWidth = 4;
    g.strokeRect(x - w / 2 + 3, eave, w - 6, base - eave - 3);
    g.beginPath();
    g.moveTo(x - w / 4, eave); g.lineTo(x - w / 4, base);
    g.moveTo(x + w / 4, eave); g.lineTo(x + w / 4, base);
    if (kind === 'inn' || kind === 'bakery') { // diagonal braces
      g.moveTo(x - w / 2 + 4, eave + 26); g.lineTo(x - w / 4, eave);
      g.moveTo(x + w / 2 - 4, eave + 26); g.lineTo(x + w / 4, eave);
    }
    g.stroke();
  }
  // stone footing
  g.fillStyle = 'rgba(110,100,88,.85)';
  g.fillRect(x - w / 2, base - 11, w, 11);
  g.fillStyle = 'rgba(70,62,52,.6)';
  for (let xx = x - w / 2 + 8; xx < x + w / 2 - 6; xx += 24) g.fillRect(xx, base - 11, 3, 11);

  // ---- roof silhouette by kind / cottage seed ----
  const roofStyles = {
    bakery: 'gable', inn: 'mansard', smithy: 'shed', fishmarket: 'hip',
    netloft: 'shed', farmhouse: 'gable', barn: 'gambrel', chapel: 'steep',
    mineoffice: 'hip', herbalist: 'thatch', ferryman: 'gable',
  };
  const cottageRoofs = ['gable', 'hip', 'thatch', 'gable', 'mansard', 'gable', 'hip', 'thatch'];
  const style = kind === 'cottage' ? cottageRoofs[(seed - 1) % 8] : (roofStyles[kind] || 'gable');
  const peak = style === 'steep' ? 96 : style === 'shed' ? 52 : style === 'thatch' ? 62 : 72;
  const hw = w / 2 + 15;
  const roofPat = texPattern(g, 'roof', 160);
  g.fillStyle = roofPat || b.roof;
  roofShape(g, style, x, eave, hw, peak); g.fill();
  if (roofPat) {
    g.save(); g.globalAlpha = style === 'thatch' ? 0.72 : 0.42;
    g.fillStyle = style === 'thatch' ? '#c9a54e' : b.roof;
    roofShape(g, style, x, eave, hw, peak); g.fill(); g.restore();
  }
  // sunlit left slope + eave shadow line
  g.save();
  roofShape(g, style, x, eave, hw, peak); g.clip();
  g.fillStyle = 'rgba(255,244,214,.20)';
  g.fillRect(x - hw, eave - peak, hw, peak + 16);
  g.fillStyle = 'rgba(40,25,15,.20)';
  g.fillRect(x - hw, eave + 6, hw * 2, 10);
  if (style === 'thatch') { // straw strokes
    g.strokeStyle = 'rgba(120,90,35,.5)'; g.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const xx = x - hw + (i / 25) * hw * 2;
      g.beginPath(); g.moveTo(xx, eave - peak * (1 - Math.abs(i / 25 - 0.5) * 1.7));
      g.lineTo(xx + 5, eave + 8); g.stroke();
    }
  } else { // tile courses
    g.strokeStyle = 'rgba(0,0,0,.15)'; g.lineWidth = 2.4;
    for (let i = 1; i < 4; i++) {
      const yy = eave - peak + i * (peak / 3.6);
      g.beginPath(); g.moveTo(x - hw, yy + 10); g.lineTo(x + hw, yy + 10); g.stroke();
    }
  }
  g.restore();
  // ridge cap + finial on proud roofs
  if (style === 'gable' || style === 'steep' || style === 'gambrel' || style === 'mansard') {
    g.strokeStyle = shade(b.roof, 0.72); g.lineWidth = 6; g.lineCap = 'round';
    const rw = style === 'gable' || style === 'steep' ? 7 : hw * 0.32;
    g.beginPath(); g.moveTo(x - rw, eave - peak + 2); g.lineTo(x + rw, eave - peak + 2); g.stroke();
  }
  if (kind === 'inn' || kind === 'bakery') { // weathervane
    const vy = eave - peak;
    g.strokeStyle = '#4a3626'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x, vy); g.lineTo(x, vy - 22); g.stroke();
    g.fillStyle = '#c9973a';
    g.beginPath();
    g.moveTo(x - 13, vy - 20); g.lineTo(x + 10, vy - 24); g.lineTo(x + 16, vy - 19);
    g.lineTo(x + 8, vy - 15); g.lineTo(x - 13, vy - 15); g.closePath(); g.fill();
  }

  // ---- chimney (bakery & smithy smoke hardest) ----
  const chimSide = kind === 'cottage' && seed % 2 ? -1 : 1;
  const cx = x + chimSide * w * 0.29;
  const cy = eave - peak * (style === 'shed' ? 0.82 : 0.62);
  g.fillStyle = kind === 'smithy' ? '#6e5a4a' : '#9a6a52';
  g.fillRect(cx - 10, cy - 30, 20, 38);
  g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(cx - 10, cy - 30, 20, 6);
  g.fillStyle = '#7d5c48'; g.fillRect(cx - 13, cy - 34, 26, 7);
  const smokeN = kind === 'bakery' || kind === 'smithy' ? 7 : 5;
  g.fillStyle = kind === 'smithy' ? 'rgba(210,205,200,.8)' : 'rgba(255,255,255,.75)';
  for (let i = 0; i < smokeN; i++) {
    const ph = (time * 0.3 + i / smokeN + (x % 7) / 7) % 1;
    g.globalAlpha = 0.62 * (1 - ph);
    g.beginPath();
    g.arc(cx + ph * 42 + Math.sin(ph * 9 + x) * 5, cy - 42 - ph * 84, 7 + ph * 18, 0, 7);
    g.fill();
  }
  g.globalAlpha = 1;

  // ---- door + windows ----
  const doorCol = kind === 'cottage' ? DOOR_COLS[(seed - 1) % 8]
    : { bakery: '#a8502e', inn: '#2e5f6e', smithy: '#4a3626', chapel: '#5a4632',
        barn: '#7a2e22', farmhouse: '#4a6b35' }[kind] || '#6b4a2e';
  const shutter = kind === 'cottage' ? SHUTTER_COLS[(seed - 1) % 8]
    : { bakery: '#c94f4f', inn: '#3f7f8c', farmhouse: '#7a9a4d', herbalist: '#5f7263' }[kind] || null;
  if (kind === 'barn') {
    // great X-braced doors + hayloft hatch
    g.fillStyle = '#8c3626'; g.fillRect(x - 42, base - 76, 84, 76);
    g.strokeStyle = '#f2e6cf'; g.lineWidth = 6;
    g.strokeRect(x - 42, base - 76, 84, 76);
    g.beginPath();
    g.moveTo(x - 42, base - 76); g.lineTo(x, base - 38); g.lineTo(x - 42, base);
    g.moveTo(x + 42, base - 76); g.lineTo(x, base - 38); g.lineTo(x + 42, base);
    g.moveTo(x, base - 76); g.lineTo(x, base);
    g.stroke();
    g.fillStyle = '#7a2e22'; g.fillRect(x - 17, eave - 34, 34, 34);
    g.strokeStyle = '#f2e6cf'; g.lineWidth = 4; g.strokeRect(x - 17, eave - 34, 34, 34);
    g.beginPath();
    g.moveTo(x - 17, eave - 34); g.lineTo(x + 17, eave); g.moveTo(x + 17, eave - 34); g.lineTo(x - 17, eave);
    g.stroke();
    // hay bales + pitchfork by the door
    for (const [dx, dy] of [[-w / 2 - 4, -14], [w / 2 + 2, -12]]) {
      g.fillStyle = '#e3bd5e';
      g.beginPath(); g.ellipse(x + dx, base + dy, 24, 17, 0, 0, 7); g.fill();
      g.strokeStyle = '#b98f35'; g.lineWidth = 2.6;
      g.beginPath(); g.ellipse(x + dx, base + dy, 15, 10, 0, 0, 7); g.stroke();
      g.beginPath(); g.ellipse(x + dx, base + dy, 7, 4.6, 0, 0, 7); g.stroke();
    }
  } else if (kind === 'chapel') {
    // tall stained-glass lancets either side of the door
    for (const dx of [-w * 0.3, w * 0.3]) {
      const cols = ['#c94f4f', '#e0a83c', '#4f7ab8', '#7a9a4d', '#9a5fa0'];
      for (let i = 0; i < 5; i++) {
        g.fillStyle = night > 0.16 ? shade(cols[i], 1.25) : cols[i];
        const yy = base - 96 + i * 17;
        g.fillRect(x + dx - 13, yy, 26, 17);
      }
      g.fillStyle = night > 0.16 ? '#ffe9a8' : '#7ab8d8';
      g.beginPath(); g.arc(x + dx, base - 96, 13, Math.PI, 0); g.fill();
      g.strokeStyle = '#5a5040'; g.lineWidth = 3.4;
      g.beginPath();
      g.moveTo(x + dx - 13, base - 11); g.lineTo(x + dx - 13, base - 96);
      g.arc(x + dx, base - 96, 13, Math.PI, 0); g.lineTo(x + dx + 13, base - 11);
      g.stroke();
      g.lineWidth = 2;
      for (let i = 1; i < 5; i++) {
        g.beginPath(); g.moveTo(x + dx - 13, base - 96 + i * 17); g.lineTo(x + dx + 13, base - 96 + i * 17); g.stroke();
      }
      if (night > 0.1) {
        const glow = g.createRadialGradient(x + dx, base - 55, 3, x + dx, base - 55, 72);
        glow.addColorStop(0, `rgba(255,205,105,${0.5 * night})`);
        glow.addColorStop(1, 'rgba(255,205,105,0)');
        g.fillStyle = glow;
        g.beginPath(); g.arc(x + dx, base - 55, 72, 0, 7); g.fill();
      }
    }
    // pointed-arch door
    g.fillStyle = doorCol;
    g.beginPath();
    g.moveTo(x - 17, base); g.lineTo(x - 17, base - 52);
    g.quadraticCurveTo(x - 17, base - 76, x, base - 84);
    g.quadraticCurveTo(x + 17, base - 76, x + 17, base - 52);
    g.lineTo(x + 17, base); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(246,196,83,.8)'; g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(x, base - 80); g.lineTo(x, base); g.stroke();
  } else {
    // arched door with step, wreath on cottages/inn/bakery
    g.fillStyle = 'rgba(110,100,88,.9)'; g.fillRect(x - 21, base - 5, 42, 7);
    g.fillStyle = doorCol;
    g.beginPath();
    g.moveTo(x - 15, base); g.lineTo(x - 15, base - 44);
    g.arc(x, base - 44, 15, Math.PI, 0);
    g.lineTo(x + 15, base); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(x, base - 58); g.lineTo(x, base); g.stroke();
    g.fillStyle = '#f6c453'; g.beginPath(); g.arc(x + 8, base - 24, 3.2, 0, 7); g.fill();
    if (kind === 'cottage' || kind === 'inn' || kind === 'bakery' || kind === 'farmhouse') {
      g.strokeStyle = '#4a7a3a'; g.lineWidth = 5;
      g.beginPath(); g.arc(x, base - 40, 9, 0, 7); g.stroke();
      g.fillStyle = '#e2574c';
      for (let i = 0; i < 5; i++) {
        const a = i * 1.26 + seed;
        g.beginPath(); g.arc(x + Math.cos(a) * 9, base - 40 + Math.sin(a) * 9, 2.6, 0, 7); g.fill();
      }
    }
    // windows: form varies by kind/seed
    const forms = ['square', 'arch', 'round', 'square', 'arch', 'square', 'round', 'arch'];
    const form = kind === 'cottage' ? forms[(seed - 1) % 8]
      : kind === 'inn' || kind === 'bakery' ? 'arch' : 'square';
    windowUnit(g, x - w * 0.32, y + 16, form, night, shutter);
    windowUnit(g, x + w * 0.32, y + 16, form, night, shutter);
    if (kind === 'inn') { // dormers poking through the mansard skirt
      for (const dx of [-w * 0.3, 0, w * 0.3]) {
        g.fillStyle = b.wall; g.fillRect(x + dx - 14, eave - 34, 28, 34);
        g.fillStyle = shade(b.roof, 0.8);
        g.beginPath();
        g.moveTo(x + dx - 18, eave - 32); g.lineTo(x + dx, eave - 52); g.lineTo(x + dx + 18, eave - 32);
        g.closePath(); g.fill();
        windowUnit(g, x + dx, eave - 17, 'arch', night, null);
      }
    }
    if (kind === 'bakery') { // glowing oven mouth beside the door
      const ox = x - w * 0.32, oy = base - 20;
      const flick = 0.75 + Math.sin(time * 9) * 0.25;
      const glow = g.createRadialGradient(ox, oy, 2, ox, oy, 44);
      glow.addColorStop(0, `rgba(255,150,60,${0.75 * flick})`);
      glow.addColorStop(1, 'rgba(255,150,60,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(ox, oy, 44, 0, 7); g.fill();
      g.fillStyle = '#4a2c1a';
      g.beginPath();
      g.moveTo(ox - 16, base); g.lineTo(ox - 16, oy - 6);
      g.arc(ox, oy - 6, 16, Math.PI, 0); g.lineTo(ox + 16, base);
      g.closePath(); g.fill();
      g.fillStyle = `rgba(255,${150 + flick * 60 | 0},60,.95)`;
      g.beginPath(); g.ellipse(ox, base - 8, 11, 8 + flick * 3, 0, 0, 7); g.fill();
      g.fillStyle = '#ffe9a8';
      g.beginPath(); g.ellipse(ox, base - 7, 5.4, 4.6, 0, 0, 7); g.fill();
    }
  }

  // ---- trade dressing: awnings, signs, doorstep props ----
  const awning = (colA, colB) => {
    const aw = w * 0.86, ay = eave + 16;
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? colB : colA;
      g.beginPath();
      g.moveTo(x - aw / 2 + i * aw / 8, ay + 26);
      g.lineTo(x - aw / 2 + i * aw / 8 + 7, ay);
      g.lineTo(x - aw / 2 + (i + 1) * aw / 8 + 7, ay);
      g.lineTo(x - aw / 2 + (i + 1) * aw / 8, ay + 26);
      g.closePath(); g.fill();
    }
    g.fillStyle = colA; // scalloped valance
    for (let i = 0; i < 8; i++) {
      g.beginPath(); g.arc(x - aw / 2 + (i + 0.5) * aw / 8, ay + 26, aw / 16, 0, Math.PI); g.fill();
    }
  };
  const signIcons = { bakery: 'bread', inn: 'mug', smithy: 'anvil', fishmarket: 'fish',
    netloft: 'net', farmhouse: 'wheat', mineoffice: 'pick', herbalist: 'leaf', ferryman: 'anchor' };
  if (kind === 'bakery') {
    awning('#c94f4f', '#f6ecd8');
    hangingSign(g, x + w / 2 + 4, eave + 30, 'bread', time);
    // bread crates + flour sacks
    crate(g, x - w / 2 - 16, base - 16, 36, '#b08a54');
    g.fillStyle = '#e0aa5e';
    for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(x - w / 2 - 26 + i * 11, base - 38, 8, 5.4, -0.3, 0, 7); g.fill(); }
    g.fillStyle = '#e8dcc0';
    g.beginPath(); g.ellipse(x + w / 2 + 12, base - 12, 15, 17, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(140,115,75,.7)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(x + w / 2 + 2, base - 24); g.lineTo(x + w / 2 + 22, base - 24); g.stroke();
  } else if (kind === 'inn') {
    // porch: posts, flat canopy, twin lanterns, bench + barrels
    g.fillStyle = shade(b.roof, 0.85);
    g.beginPath();
    g.moveTo(x - w * 0.42, eave + 34); g.lineTo(x + w * 0.42, eave + 34);
    g.lineTo(x + w * 0.48, eave + 52); g.lineTo(x - w * 0.48, eave + 52);
    g.closePath(); g.fill();
    g.strokeStyle = '#6b4a2e'; g.lineWidth = 5;
    for (const dx of [-w * 0.44, w * 0.44]) {
      g.beginPath(); g.moveTo(x + dx, eave + 52); g.lineTo(x + dx, base); g.stroke();
    }
    for (const dx of [-w * 0.44, w * 0.44]) drawLampHead(g, x + dx, eave + 66, night, time);
    hangingSign(g, x + w / 2 + 6, eave + 26, 'mug', time);
    g.fillStyle = '#8a6a48'; g.fillRect(x - w * 0.4, base - 16, 52, 8);
    g.fillRect(x - w * 0.4 + 4, base - 8, 7, 8); g.fillRect(x - w * 0.4 + 41, base - 8, 7, 8);
    barrel(g, x + w / 2 + 14, base - 18); barrel(g, x + w / 2 + 40, base - 14);
  } else if (kind === 'smithy') {
    hangingSign(g, x - w / 2 - 4, eave + 26, 'anvil', time);
    // open forge lean-to on the right: hood, fire glow, anvil, quench barrel
    const fx = x + w / 2 + 34;
    g.fillStyle = '#5a4632'; g.fillRect(fx - 30, base - 78, 60, 10);
    g.strokeStyle = '#4a3626'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(fx + 26, base - 70); g.lineTo(fx + 26, base); g.stroke();
    const flick = 0.7 + Math.sin(time * 11) * 0.3;
    const glow = g.createRadialGradient(fx, base - 26, 2, fx, base - 26, 66);
    glow.addColorStop(0, `rgba(255,140,50,${0.8 * flick})`);
    glow.addColorStop(1, 'rgba(255,140,50,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(fx, base - 26, 66, 0, 7); g.fill();
    g.fillStyle = '#6e5a4a'; // forge block + hood
    g.fillRect(fx - 24, base - 40, 48, 40);
    g.beginPath();
    g.moveTo(fx - 28, base - 40); g.lineTo(fx, base - 74); g.lineTo(fx + 28, base - 40);
    g.closePath(); g.fill();
    g.fillStyle = `rgba(255,${140 + flick * 70 | 0},50,.97)`;
    g.beginPath(); g.ellipse(fx, base - 18, 15, 11 + flick * 4, 0, 0, 7); g.fill();
    g.fillStyle = '#fff0b8';
    g.beginPath(); g.ellipse(fx, base - 16, 7, 6, 0, 0, 7); g.fill();
    // sparks
    g.fillStyle = '#ffd66e';
    for (let i = 0; i < 6; i++) {
      const ph = (time * 0.9 + i / 6) % 1;
      g.globalAlpha = 1 - ph;
      g.beginPath(); g.arc(fx + Math.sin(i * 7 + ph * 6) * 14, base - 30 - ph * 52, 2.2, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
    // anvil on stump + quench barrel
    g.fillStyle = '#7d5c36'; g.fillRect(x - w / 2 - 34, base - 20, 26, 20);
    g.fillStyle = '#4c4c52';
    g.beginPath();
    g.moveTo(x - w / 2 - 44, base - 34); g.lineTo(x - w / 2 - 14, base - 34);
    g.lineTo(x - w / 2 - 6, base - 28); g.lineTo(x - w / 2 - 18, base - 25);
    g.lineTo(x - w / 2 - 20, base - 20); g.lineTo(x - w / 2 - 30, base - 20);
    g.lineTo(x - w / 2 - 32, base - 25); g.lineTo(x - w / 2 - 40, base - 27);
    g.closePath(); g.fill();
    barrel(g, x - w / 2 - 58, base - 16);
  } else if (kind === 'fishmarket') {
    awning('#3f7f8c', '#f6ecd8');
    hangingSign(g, x - w / 2 - 4, eave + 28, 'fish', time);
    fishBasket(g, x - w / 2 - 22, base - 12, time, 1.2);
    fishBasket(g, x + w / 2 + 20, base - 10, time, 3.8);
    crate(g, x + w / 2 + 18, base - 44, 34, '#a37f52');
    // string of drying fish under the eave
    g.strokeStyle = 'rgba(90,70,45,.8)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x - w * 0.4, eave + 8); g.lineTo(x + w * 0.4, eave + 8); g.stroke();
    for (let i = 0; i < 6; i++) {
      const fx2 = x - w * 0.34 + i * w * 0.135;
      g.fillStyle = i % 2 ? '#c8d8de' : '#9fc0cc';
      g.beginPath(); g.ellipse(fx2, eave + 22, 5, 11, 0.15, 0, 7); g.fill();
      g.beginPath();
      g.moveTo(fx2, eave + 12); g.lineTo(fx2 - 5, eave + 5); g.lineTo(fx2 + 5, eave + 5);
      g.closePath(); g.fill();
    }
  } else if (kind === 'netloft') {
    hangingSign(g, x + w / 2 + 4, eave + 28, 'net', time);
    netRack(g, x - w / 2 - 40, base - 30, time);
    // buoys stacked by the door
    const buoyCols = ['#e2574c', '#f6ecd8', '#3f7f8c'];
    buoyCols.forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath(); g.arc(x + w / 2 + 16 + (i % 2) * 17, base - 12 - (i === 2 ? 16 : 0), 10, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,.5)';
      g.beginPath(); g.arc(x + w / 2 + 12 + (i % 2) * 17, base - 16 - (i === 2 ? 16 : 0), 3.4, 0, 7); g.fill();
    });
  } else if (kind === 'farmhouse') {
    hangingSign(g, x - w / 2 - 4, eave + 28, 'wheat', time);
    // pumpkins + milk churns + sunflowers
    for (const [dx, r] of [[-w / 2 - 14, 13], [-w / 2 + 8, 10], [w / 2 + 30, 11]]) {
      g.fillStyle = '#e07a2e';
      g.beginPath(); g.ellipse(x + dx, base - r * 0.7, r, r * 0.82, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(150,80,25,.7)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(x + dx, base - r * 0.7, r * 0.45, r * 0.8, 0, 0, 7); g.stroke();
      g.strokeStyle = '#4a6b35'; g.lineWidth = 3.4;
      g.beginPath(); g.moveTo(x + dx, base - r * 1.5); g.lineTo(x + dx + 3, base - r * 1.8); g.stroke();
    }
    for (const dx of [w / 2 + 8, w / 2 + 30]) {
      g.fillStyle = '#b8c4c9';
      g.beginPath();
      g.moveTo(x + dx - 9, base); g.lineTo(x + dx - 7, base - 26);
      g.lineTo(x + dx + 7, base - 26); g.lineTo(x + dx + 9, base);
      g.closePath(); g.fill();
      g.fillStyle = '#8d99a0'; g.fillRect(x + dx - 8, base - 31, 16, 6);
    }
  } else if (kind === 'mineoffice') {
    hangingSign(g, x + w / 2 + 4, eave + 28, 'pick', time);
    crate(g, x - w / 2 - 18, base - 18, 38, '#96754a');
    g.fillStyle = '#b87333'; // copper ore heap in the crate
    for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(x - w / 2 - 30 + i * 7, base - 40 - (i % 2) * 5, 6, 0, 7); g.fill(); }
    barrel(g, x + w / 2 + 16, base - 16);
    // assay scales post + lantern
    drawLampHead(g, x - w / 2 - 44, base - 62, night, time);
    g.strokeStyle = '#4a3626'; g.lineWidth = 4.4;
    g.beginPath(); g.moveTo(x - w / 2 - 44, base - 54); g.lineTo(x - w / 2 - 44, base); g.stroke();
  } else if (kind === 'herbalist') {
    hangingSign(g, x + w / 2 + 2, eave + 26, 'leaf', time);
    // moss patches on the thatch + herb bundles under the eave
    g.fillStyle = 'rgba(90,150,80,.8)';
    for (const [dx, dy, r] of [[-30, -38, 15], [22, -48, 12], [44, -26, 10]]) {
      g.beginPath(); g.ellipse(x + dx, eave + dy, r, r * 0.5, -0.3, 0, 7); g.fill();
    }
    for (let i = 0; i < 4; i++) {
      const hx = x - w * 0.36 + i * w * 0.24;
      g.strokeStyle = 'rgba(90,70,45,.8)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(hx, eave + 12); g.lineTo(hx, eave + 24); g.stroke();
      g.fillStyle = ['#7a9a4d', '#9a5fa0', '#5da653', '#c9a54e'][i];
      g.beginPath();
      g.moveTo(hx - 7, eave + 24); g.lineTo(hx + 7, eave + 24); g.lineTo(hx, eave + 46);
      g.closePath(); g.fill();
    }
    // toadstools by the step
    for (const [dx, s] of [[-w / 2 - 12, 1], [w / 2 + 10, 0.75], [w / 2 + 26, 0.55]]) {
      g.fillStyle = '#f2e6cf'; g.fillRect(x + dx - 3 * s, base - 12 * s, 6 * s, 12 * s);
      g.fillStyle = '#c94f4f';
      g.beginPath(); g.arc(x + dx, base - 12 * s, 11 * s, Math.PI, 0); g.fill();
      g.fillStyle = 'rgba(255,255,255,.9)';
      g.beginPath(); g.arc(x + dx - 4 * s, base - 17 * s, 2.2 * s, 0, 7); g.fill();
    }
  } else if (kind === 'ferryman') {
    hangingSign(g, x - w / 2 - 4, eave + 28, 'anchor', time);
    // crossed oars + coiled rope + lantern post
    g.strokeStyle = '#8a6a48'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x + w / 2 + 6, base); g.lineTo(x + w / 2 + 34, base - 74);
    g.moveTo(x + w / 2 + 34, base); g.lineTo(x + w / 2 + 6, base - 74);
    g.stroke();
    g.fillStyle = '#a37f52';
    g.beginPath(); g.ellipse(x + w / 2 + 37, base - 80, 6, 13, 0.6, 0, 7); g.fill();
    g.beginPath(); g.ellipse(x + w / 2 + 3, base - 80, 6, 13, -0.6, 0, 7); g.fill();
    g.strokeStyle = '#c9a86f'; g.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      g.beginPath(); g.ellipse(x - w / 2 - 20, base - 8 - i * 7, 16 - i * 3, 6.4, 0, 0, 7); g.stroke();
    }
    drawLampHead(g, x - w / 2 - 48, base - 66, night, time);
    g.strokeStyle = '#4a3626'; g.lineWidth = 4.4;
    g.beginPath(); g.moveTo(x - w / 2 - 48, base - 58); g.lineTo(x - w / 2 - 48, base); g.stroke();
  } else if (kind === 'cottage') {
    // door lantern + woodpile / garden bits by seed
    drawLampHead(g, x + 26, base - 62, night, time);
    if (seed % 3 === 0) { // woodpile
      for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - (r === 2 ? 1 : 0); i++) {
        const lx = x - w / 2 - 30 + i * 15 + r * 7, ly = base - 9 - r * 13;
        g.fillStyle = '#a37f52';
        g.beginPath(); g.arc(lx, ly, 7.4, 0, 7); g.fill();
        g.strokeStyle = '#7d5c36'; g.lineWidth = 2;
        g.beginPath(); g.arc(lx, ly, 4, 0, 7); g.stroke();
      }
    } else if (seed % 3 === 1) { // potted shrubs
      for (const dx of [-w / 2 - 14, w / 2 + 14]) {
        g.fillStyle = '#b5542f';
        g.beginPath();
        g.moveTo(x + dx - 11, base); g.lineTo(x + dx - 8, base - 18);
        g.lineTo(x + dx + 8, base - 18); g.lineTo(x + dx + 11, base);
        g.closePath(); g.fill();
        g.fillStyle = '#4d9448';
        g.beginPath(); g.arc(x + dx, base - 30, 15, 0, 7); g.fill();
        g.fillStyle = '#e2574c';
        for (let i = 0; i < 4; i++) {
          g.beginPath(); g.arc(x + dx - 8 + i * 6, base - 34 + (i % 2) * 8, 2.8, 0, 7); g.fill();
        }
      }
    } else { // climbing vine up one corner
      const vx = x - w / 2 + 8;
      g.strokeStyle = '#4a7a3a'; g.lineWidth = 3.4;
      g.beginPath();
      g.moveTo(vx, base);
      g.quadraticCurveTo(vx + 16, base - 40, vx + 4, eave + 16);
      g.stroke();
      g.fillStyle = '#5da653';
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        g.beginPath();
        g.ellipse(vx + Math.sin(t * 5 + seed) * 9 + 6, base - 8 - t * (base - eave - 24), 8, 5, t * 2, 0, 7);
        g.fill();
      }
      g.fillStyle = '#f2a7bb';
      for (let i = 0; i < 4; i++) {
        g.beginPath(); g.arc(vx + 10 + Math.sin(i * 3.1 + seed) * 8, base - 24 - i * 22, 3.6, 0, 7); g.fill();
      }
    }
  }

  if (b.chapel) { // bell tower + spire + rose window
    g.fillStyle = b.wall; g.fillRect(x - 24, eave - 148, 48, 104);
    g.strokeStyle = 'rgba(140,135,115,.55)'; g.lineWidth = 2.2;
    for (let yy = eave - 132; yy < eave - 48; yy += 17) {
      g.beginPath(); g.moveTo(x - 24, yy); g.lineTo(x + 24, yy); g.stroke();
    }
    // arched belfry opening with the bell
    g.fillStyle = '#3a3428';
    g.beginPath();
    g.moveTo(x - 13, eave - 96); g.lineTo(x - 13, eave - 126);
    g.arc(x, eave - 126, 13, Math.PI, 0); g.lineTo(x + 13, eave - 96);
    g.closePath(); g.fill();
    const swing = Math.sin(time * 1.4) * 0.14;
    g.save(); g.translate(x, eave - 132); g.rotate(swing);
    g.fillStyle = '#c9973a';
    g.beginPath();
    g.moveTo(-4, 0); g.lineTo(4, 0); g.lineTo(10, 24); g.lineTo(-10, 24);
    g.closePath(); g.fill();
    g.beginPath(); g.arc(0, 27, 4, 0, 7); g.fill();
    g.restore();
    g.fillStyle = b.roof;
    g.beginPath();
    g.moveTo(x - 33, eave - 142); g.lineTo(x, eave - 222); g.lineTo(x + 33, eave - 142);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,244,214,.22)';
    g.beginPath();
    g.moveTo(x - 33, eave - 142); g.lineTo(x, eave - 222); g.lineTo(x, eave - 142);
    g.closePath(); g.fill();
    g.strokeStyle = '#f6c453'; g.lineWidth = 4.4; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, eave - 242); g.lineTo(x, eave - 218);
    g.moveTo(x - 9, eave - 234); g.lineTo(x + 9, eave - 234);
    g.stroke();
    // rose window on the tower face
    const ry = eave - 66;
    if (night > 0.1) {
      const glow = g.createRadialGradient(x, ry, 3, x, ry, 64);
      glow.addColorStop(0, `rgba(255,205,105,${0.62 * night})`);
      glow.addColorStop(1, 'rgba(255,205,105,0)');
      g.fillStyle = glow;
      g.beginPath(); g.arc(x, ry, 64, 0, 7); g.fill();
    }
    const roseCols = ['#c94f4f', '#e0a83c', '#4f7ab8', '#7a9a4d', '#9a5fa0', '#4fb3c9'];
    for (let i = 0; i < 6; i++) {
      g.fillStyle = night > 0.16 ? shade(roseCols[i], 1.3) : roseCols[i];
      g.beginPath();
      g.moveTo(x, ry);
      g.arc(x, ry, 16, i * Math.PI / 3, (i + 1) * Math.PI / 3);
      g.closePath(); g.fill();
    }
    g.fillStyle = night > 0.16 ? '#ffe9a8' : '#f6ecd8';
    g.beginPath(); g.arc(x, ry, 5.4, 0, 7); g.fill();
    g.strokeStyle = '#5a5040'; g.lineWidth = 3.4;
    g.beginPath(); g.arc(x, ry, 16, 0, 7); g.stroke();
  }
  if (b.label) label(g, b.label, x, base + 28, view);
}

// Lantern head shared by street lamps, porches and door posts.
function drawLampHead(g, x, y, night, time) {
  const flick = 0.85 + Math.sin(time * 7 + x) * 0.15;
  const glow = g.createRadialGradient(x, y, 2, x, y, 62);
  glow.addColorStop(0, `rgba(255,214,110,${(0.35 + 0.55 * night) * flick})`);
  glow.addColorStop(1, 'rgba(255,214,110,0)');
  g.fillStyle = glow;
  g.beginPath(); g.arc(x, y, 62, 0, 7); g.fill();
  g.fillStyle = '#ffd66e'; roundRect(g, x - 8, y - 11, 16, 21, 4); g.fill();
  g.strokeStyle = '#4a3626'; g.lineWidth = 2.6; g.strokeRect(x - 8, y - 11, 16, 21);
  g.beginPath(); g.moveTo(x, y - 11); g.lineTo(x, y + 10); g.stroke();
  g.fillStyle = '#4a3626';
  g.beginPath();
  g.moveTo(x - 12, y - 11); g.lineTo(x, y - 21); g.lineTo(x + 12, y - 11);
  g.closePath(); g.fill();
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function drawStall(g, s, time) {
  shadow(g, s.x + 8, s.y + 34, 52, 13);
  g.fillStyle = '#8a6a48'; g.fillRect(s.x - 44, s.y - 2, 88, 34);
  g.fillStyle = '#a37f52'; g.fillRect(s.x - 44, s.y - 2, 88, 9);
  // goods: crates of colour
  const goods = ['#e2574c', '#f6c453', '#7a9a4d', '#9a5fa0'];
  for (let i = 0; i < 4; i++) {
    g.fillStyle = goods[i];
    for (let j = 0; j < 3; j++) {
      g.beginPath(); g.arc(s.x - 30 + i * 20 + (j % 2) * 7, s.y - 8 - j * 6, 7, 0, 7); g.fill();
    }
  }
  // striped awning
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#f6ecd8' : s.c;
    g.beginPath();
    g.moveTo(s.x - 54 + i * 18, s.y - 34);
    g.lineTo(s.x - 45 + i * 18, s.y - 62);
    g.lineTo(s.x - 27 + i * 18, s.y - 62);
    g.lineTo(s.x - 36 + i * 18, s.y - 34);
    g.closePath(); g.fill();
  }
  g.strokeStyle = '#6b4a2e'; g.lineWidth = 4;
  g.beginPath();
  g.moveTo(s.x - 50, s.y + 30); g.lineTo(s.x - 50, s.y - 36);
  g.moveTo(s.x + 50, s.y + 30); g.lineTo(s.x + 50, s.y - 36);
  g.stroke();
  // scalloped awning edge + pennant string + hanging lantern (v11)
  g.fillStyle = s.c;
  for (let i = 0; i < 6; i++) {
    g.beginPath(); g.arc(s.x - 45 + i * 18, s.y - 33, 9, 0, Math.PI); g.fill();
  }
  const cols = ['#e2574c', '#f6c453', '#7ac74f', '#4fb3c9'];
  for (let i = 0; i < 5; i++) {
    const px = s.x - 40 + i * 20, py = s.y - 30 + Math.sin(i / 4 * Math.PI) * 7;
    g.fillStyle = cols[(i + (s.x | 0)) % 4];
    g.beginPath();
    g.moveTo(px - 7, py); g.lineTo(px + 7, py);
    g.lineTo(px + Math.sin(time * 3 + i + s.x) * 2.4, py + 15);
    g.closePath(); g.fill();
  }
  drawLampHead(g, s.x + 50, s.y - 44, 0.55, time);
  // price board leaning on the counter
  g.save(); g.translate(s.x - 58, s.y + 26); g.rotate(-0.16);
  g.fillStyle = '#4a4038'; g.fillRect(-13, -20, 26, 34);
  g.strokeStyle = '#8a6a48'; g.lineWidth = 2.6; g.strokeRect(-13, -20, 26, 34);
  g.strokeStyle = 'rgba(246,236,216,.85)'; g.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    g.beginPath(); g.moveTo(-8, -11 + i * 9); g.lineTo(8 - i * 3, -11 + i * 9); g.stroke();
  }
  g.restore();
}

export function drawFountain(g, x, y, time) {
  shadow(g, x + 8, y + 30, 78, 20);
  g.fillStyle = '#9db4bd';
  g.beginPath(); g.ellipse(x, y, 78, 52, 0, 0, 7); g.fill();
  g.fillStyle = '#6fc3d8';
  g.beginPath(); g.ellipse(x, y - 4, 66, 42, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 2.6;
  for (let i = 0; i < 3; i++) {
    const r = 16 + ((time * 26 + i * 17) % 46);
    g.globalAlpha = 1 - r / 62;
    g.beginPath(); g.ellipse(x, y - 4, r, r * 0.62, 0, 0, 7); g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = '#8ba3ad'; g.fillRect(x - 9, y - 66, 18, 62);
  g.beginPath(); g.ellipse(x, y - 66, 30, 17, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(190,235,250,.9)'; g.lineWidth = 3.4;
  for (const dir of [-1, 1]) {
    g.beginPath();
    g.moveTo(x, y - 92);
    g.quadraticCurveTo(x + dir * 34, y - 96, x + dir * 44, y - 40);
    g.stroke();
  }
  g.fillStyle = '#bfeaf7';
  g.beginPath(); g.arc(x, y - 96, 7 + Math.sin(time * 6) * 1.6, 0, 7); g.fill();
}

export function drawLighthouse(g, x, y, time, night, view) {
  const spr = sprites['bld-lighthouse'];
  if (spr) { // painted lighthouse + keeper's cottages, beam stays live
    const wid = 362, hgt = wid * (spr.height / spr.width), bottom = y + 40;
    shadow(g, x + 18, bottom + 2, wid * 0.42, 17);
    g.drawImage(spr, x - wid / 2, bottom - hgt, wid, hgt);
    if (night > 0.12) {
      const lx = x + 47, ly = bottom - hgt * 0.92, a = time * 0.55;
      for (const dir of [0, Math.PI]) {
        const grad = g.createRadialGradient(lx, ly, 10, lx, ly, 620);
        grad.addColorStop(0, `rgba(255,226,122,${0.34 * night})`);
        grad.addColorStop(1, 'rgba(255,226,122,0)');
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(lx, ly);
        g.arc(lx, ly, 620, a + dir - 0.16, a + dir + 0.16);
        g.closePath(); g.fill();
      }
    }
    label(g, 'Gullspire Light', x, y + 66, view);
    return;
  }
  shadow(g, x + 20, y + 16, 62, 17);
  // rocks
  g.fillStyle = '#8d99a0';
  for (const [dx, dy, r] of [[-52, 10, 30], [48, 14, 36], [0, 26, 42]]) {
    g.beginPath(); g.ellipse(x + dx, y + dy, r, r * 0.55, 0, 0, 7); g.fill();
  }
  // striped tower
  const topY = y - 300;
  for (let i = 0; i < 6; i++) {
    const t0 = i / 6, t1 = (i + 1) / 6;
    const w0 = 46 - t0 * 18, w1 = 46 - t1 * 18;
    g.fillStyle = i % 2 ? '#f4efe2' : '#c94f4f';
    g.beginPath();
    g.moveTo(x - w0, y - t0 * 300); g.lineTo(x + w0, y - t0 * 300);
    g.lineTo(x + w1, y - t1 * 300); g.lineTo(x - w1, y - t1 * 300);
    g.closePath(); g.fill();
  }
  g.fillStyle = '#3d4a56';
  g.fillRect(x - 34, topY - 16, 68, 14);
  g.fillStyle = night > 0.25 ? '#ffe27a' : '#cfe8ef';
  g.fillRect(x - 20, topY - 52, 40, 36);
  g.strokeStyle = '#3d4a56'; g.lineWidth = 4; g.strokeRect(x - 20, topY - 52, 40, 36);
  g.fillStyle = '#c94f4f';
  g.beginPath();
  g.moveTo(x - 30, topY - 52); g.lineTo(x, topY - 92); g.lineTo(x + 30, topY - 52);
  g.closePath(); g.fill();
  g.fillStyle = '#5a4632';
  g.fillRect(x - 11, y - 52, 22, 52);
  // rotating beam at dusk/night
  if (night > 0.12) {
    const a = time * 0.55;
    for (const dir of [0, Math.PI]) {
      const grad = g.createRadialGradient(x, topY - 34, 10, x, topY - 34, 620);
      grad.addColorStop(0, `rgba(255,226,122,${0.34 * night})`);
      grad.addColorStop(1, 'rgba(255,226,122,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(x, topY - 34);
      g.arc(x, topY - 34, 620, a + dir - 0.16, a + dir + 0.16);
      g.closePath(); g.fill();
    }
  }
  label(g, 'Gullspire Light', x, y + 52, view);
}

export function drawWindmill(g, x, y, time, view) {
  shadow(g, x + 18, y + 14, 58, 16);
  g.fillStyle = '#efe3cb';
  g.beginPath();
  g.moveTo(x - 48, y); g.lineTo(x - 30, y - 190); g.lineTo(x + 30, y - 190); g.lineTo(x + 48, y);
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(110,80,50,.5)'; g.lineWidth = 3.4;
  for (let i = 1; i < 4; i++) {
    const yy = y - i * 47, w = 48 - i * 4.5;
    g.beginPath(); g.moveTo(x - w, yy); g.lineTo(x + w, yy); g.stroke();
  }
  g.fillStyle = '#8c5a3b';
  g.beginPath();
  g.moveTo(x - 42, y - 186); g.lineTo(x, y - 246); g.lineTo(x + 42, y - 186);
  g.closePath(); g.fill();
  g.fillStyle = '#6b4a2e'; g.fillRect(x - 13, y - 56, 26, 56);
  g.fillStyle = '#bfe0ea'; g.fillRect(x - 11, y - 140, 22, 26);
  g.strokeStyle = '#6b4a2e'; g.lineWidth = 3; g.strokeRect(x - 11, y - 140, 22, 26);
  // sails
  const hubY = y - 196, a0 = time * 0.5;
  g.strokeStyle = '#7d5c36'; g.lineWidth = 7; g.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const a = a0 + (i * Math.PI) / 2;
    const ex = x + Math.cos(a) * 128, ey = hubY + Math.sin(a) * 128;
    g.beginPath(); g.moveTo(x, hubY); g.lineTo(ex, ey); g.stroke();
    // lattice sail
    const px = Math.cos(a + Math.PI / 2), py = Math.sin(a + Math.PI / 2);
    g.fillStyle = 'rgba(246,236,216,.92)';
    g.beginPath();
    g.moveTo(x + Math.cos(a) * 34, hubY + Math.sin(a) * 34);
    g.lineTo(ex, ey);
    g.lineTo(ex + px * 34, ey + py * 34);
    g.lineTo(x + Math.cos(a) * 34 + px * 34, hubY + Math.sin(a) * 34 + py * 34);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(125,92,54,.7)'; g.lineWidth = 2.4; g.stroke();
    g.strokeStyle = '#7d5c36'; g.lineWidth = 7;
  }
  g.fillStyle = '#5a4632';
  g.beginPath(); g.arc(x, hubY, 13, 0, 7); g.fill();
  label(g, 'Old Moth Windmill', x, y + 40, view);
}

export function drawMine(g, x, y, time, view) {
  shadow(g, x + 14, y + 14, 96, 22);
  // rock face with tunnel mouth
  g.fillStyle = '#8a7a66';
  g.beginPath();
  g.moveTo(x - 130, y + 20); g.lineTo(x - 90, y - 130); g.lineTo(x - 10, y - 185);
  g.lineTo(x + 90, y - 140); g.lineTo(x + 135, y + 20);
  g.closePath(); g.fill();
  g.fillStyle = '#77664f';
  g.beginPath();
  g.moveTo(x - 10, y - 185); g.lineTo(x + 90, y - 140); g.lineTo(x + 135, y + 20); g.lineTo(x + 30, y + 20);
  g.closePath(); g.fill();
  g.fillStyle = '#241c14';
  g.beginPath();
  g.moveTo(x - 44, y + 20); g.lineTo(x - 44, y - 62);
  g.arc(x, y - 62, 44, Math.PI, 0);
  g.lineTo(x + 44, y + 20); g.closePath(); g.fill();
  // timber frame + rails + cart
  g.strokeStyle = '#6b4a2e'; g.lineWidth = 9;
  g.beginPath();
  g.moveTo(x - 52, y + 20); g.lineTo(x - 52, y - 70);
  g.moveTo(x + 52, y + 20); g.lineTo(x + 52, y - 70);
  g.moveTo(x - 60, y - 74); g.lineTo(x + 60, y - 74);
  g.stroke();
  g.strokeStyle = '#4c4c52'; g.lineWidth = 4;
  g.beginPath();
  g.moveTo(x - 18, y + 20); g.lineTo(x - 30, y + 92);
  g.moveTo(x + 18, y + 20); g.lineTo(x + 30, y + 92);
  g.stroke();
  g.strokeStyle = '#7d5c36'; g.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    const yy = y + 34 + i * 18, w = 24 + i * 3;
    g.beginPath(); g.moveTo(x - w, yy); g.lineTo(x + w, yy); g.stroke();
  }
  const bob = Math.sin(time * 2) * 1.5;
  g.fillStyle = '#5a4632'; g.fillRect(x - 30, y + 52 + bob, 60, 30);
  g.fillStyle = '#b87333';
  for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(x - 20 + i * 8, y + 52 + bob, 7, 0, 7); g.fill(); }
  g.fillStyle = '#333';
  for (const dx of [-18, 18]) { g.beginPath(); g.arc(x + dx, y + 88 + bob, 9, 0, 7); g.fill(); }
  label(g, 'Copperdeep Mine', x, y + 126, view);
}

export function label(g, text, x, y, view) {
  g.font = '600 16.5px "Lantern Serif",Georgia,"Times New Roman",serif';
  g.textAlign = 'center';
  const tw = g.measureText(text).width + 20;
  const z = (view && view.zoom) || 1;
  if (view && labelBlocked((x - view.camX) * z, (y - view.camY) * z, tw * z, view)) return;
  g.fillStyle = 'rgba(43,32,20,.78)';
  roundRect(g, x - tw / 2, y - 12.5, tw, 25, 8); g.fill();
  g.fillStyle = '#ffe9bd';
  g.fillText(text, x, y + 5.5);
}

export function drawPerson(g, p, time, opts = {}) {
  const bob = p.moving ? Math.abs(Math.sin(time * 11 + (p.phase || 0))) * 4 : Math.sin(time * 2 + (p.phase || 0)) * 1.2;
  const x = p.x, y = p.y - bob;
  shadow(g, p.x, p.y + 16, 17, 6.5);
  const spr = opts.sprite ? sprites[opts.sprite] : null;
  if (spr) { // spr-courier / spr-villager cut-out, feet at y+16
    const hgt = 86, wid = hgt * (spr.width / spr.height);
    g.save();
    g.translate(x, y + 16);
    if ((p.faceX || 0) < -0.25) g.scale(-1, 1);
    g.drawImage(spr, -wid / 2, -hgt, wid, hgt);
    g.restore();
    if (opts.swing !== undefined && opts.swing !== null) {
      // sword arc over the sprite, same read as the hand-drawn swing
      const face = Math.atan2(p.faceY || 0, p.faceX || 1);
      const a = face - 1.9 + opts.swing * 3.1;
      const hx = x + Math.cos(face) * 12, hy = y - 22 + Math.sin(face) * 8;
      g.fillStyle = 'rgba(170,225,255,.42)';
      g.beginPath(); g.moveTo(hx, hy); g.arc(hx, hy, 92, a - 1.25, a); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,.62)';
      g.beginPath(); g.moveTo(hx, hy); g.arc(hx, hy, 92, a - 0.5, a); g.closePath(); g.fill();
      g.strokeStyle = '#e8f2f8'; g.lineWidth = 6.5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(hx, hy);
      g.lineTo(hx + Math.cos(a) * 58, hy + Math.sin(a) * 58); g.stroke();
    }
    const vz = (opts.view && opts.view.zoom) || 1;
    if (opts.name && !(opts.view && labelBlocked((x - opts.view.camX) * vz, (y - 76 - opts.view.camY) * vz,
        (g.measureText(opts.name).width + 16) * vz, opts.view))) {
      g.font = '600 15px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
      g.textAlign = 'center';
      g.fillStyle = 'rgba(43,32,20,.72)';
      const tw = g.measureText(opts.name).width + 16;
      roundRect(g, x - tw / 2, y - 100, tw, 23, 7); g.fill();
      g.fillStyle = '#fff3d6';
      g.fillText(opts.name, x, y - 84);
    }
    return;
  }
  const legSwing = p.moving ? Math.sin(time * 11 + (p.phase || 0)) * 9 : 0;
  g.strokeStyle = '#4a3b2c'; g.lineWidth = 6.4; g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x, y - 2); g.lineTo(x - 6 + legSwing * 0.6, y + 15);
  g.moveTo(x, y - 2); g.lineTo(x + 6 - legSwing * 0.6, y + 15);
  g.stroke();
  // coat / dress
  g.fillStyle = p.color;
  g.beginPath();
  g.moveTo(x - 13, y + 4); g.quadraticCurveTo(x - 15, y - 26, x - 8, y - 34);
  g.lineTo(x + 8, y - 34); g.quadraticCurveTo(x + 15, y - 26, x + 13, y + 4);
  g.quadraticCurveTo(x, y + 10, x - 13, y + 4);
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,.28)';
  g.fillRect(x - 3, y - 34, 6, 38);
  // arms
  g.strokeStyle = p.color; g.lineWidth = 6;
  const armSwing = p.moving ? Math.sin(time * 11 + (p.phase || 0)) * 8 : 2;
  g.beginPath();
  g.moveTo(x - 10, y - 28); g.lineTo(x - 17, y - 8 + armSwing * 0.5);
  g.stroke();
  if (opts.swing !== undefined && opts.swing !== null) {
    // Courier's short sword: a bright arc sweeping through the facing
    // direction. opts.swing is 0..1 across the swing; the blade and its
    // motion trail are drawn here so the hit reads in a single frame.
    const face = Math.atan2(p.faceY || 0, p.faceX || 1);
    const a = face - 1.9 + opts.swing * 3.1;
    const hx = x + Math.cos(face) * 12, hy = y - 22 + Math.sin(face) * 8;
    // trail wedge
    g.fillStyle = 'rgba(170,225,255,.42)';
    g.beginPath();
    g.moveTo(hx, hy);
    g.arc(hx, hy, 92, a - 1.25, a);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.62)';
    g.beginPath();
    g.moveTo(hx, hy);
    g.arc(hx, hy, 92, a - 0.5, a);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(230,248,255,.95)'; g.lineWidth = 4;
    g.beginPath(); g.arc(hx, hy, 92, a - 1.25, a); g.stroke();
    // arm to grip
    g.strokeStyle = p.color; g.lineWidth = 6;
    g.beginPath(); g.moveTo(x + 10, y - 28); g.lineTo(hx, hy); g.stroke();
    // blade
    const bx = hx + Math.cos(a) * 58, by = hy + Math.sin(a) * 58;
    g.strokeStyle = '#e8f2f8'; g.lineWidth = 6.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(bx, by); g.stroke();
    g.strokeStyle = '#9fc6d8'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(bx, by); g.stroke();
    g.strokeStyle = '#8a5a1e'; g.lineWidth = 5;
    g.beginPath();
    g.moveTo(hx + Math.cos(a + Math.PI / 2) * 9, hy + Math.sin(a + Math.PI / 2) * 9);
    g.lineTo(hx - Math.cos(a + Math.PI / 2) * 9, hy - Math.sin(a + Math.PI / 2) * 9);
    g.stroke();
    g.fillStyle = '#ffd66e';
    g.beginPath(); g.arc(hx - Math.cos(a) * 7, hy - Math.sin(a) * 7, 4.4, 0, 7); g.fill();
  } else {
    g.beginPath();
    g.moveTo(x + 10, y - 28); g.lineTo(x + 17, y - 8 - armSwing * 0.5);
    g.stroke();
    if (opts.swordIdle) {
      // Blade resting at the hip so the courier reads armed at a glance.
      g.strokeStyle = '#dfeaf2'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x + 17, y - 8); g.lineTo(x + 30, y + 22); g.stroke();
      g.strokeStyle = '#8a5a1e'; g.lineWidth = 4.4;
      g.beginPath(); g.moveTo(x + 12, y - 12); g.lineTo(x + 22, y - 3); g.stroke();
    }
  }
  // head + hair/hat
  g.fillStyle = '#f2c79b';
  g.beginPath(); g.arc(x, y - 46, 12.5, 0, 7); g.fill();
  g.fillStyle = p.hair || '#5a4030';
  g.beginPath(); g.arc(x, y - 50, 12.5, Math.PI * 1.02, Math.PI * 1.98); g.fill();
  if (opts.hat) {
    g.fillStyle = '#e0a83c';
    g.beginPath(); g.ellipse(x, y - 55, 19, 6, 0, 0, 7); g.fill();
    g.beginPath(); g.arc(x, y - 56, 11, Math.PI, 0); g.fill();
  }
  // eyes look toward facing
  const fx = (p.faceX || 0) * 3.4, fy = (p.faceY || 0) * 2;
  g.fillStyle = '#2c2118';
  g.beginPath(); g.arc(x - 4.4 + fx, y - 45 + fy, 1.7, 0, 7); g.fill();
  g.beginPath(); g.arc(x + 4.4 + fx, y - 45 + fy, 1.7, 0, 7); g.fill();
  if (opts.satchel) {
    g.fillStyle = '#8a6a42';
    roundRect(g, x + 9, y - 22, 17, 19, 4); g.fill();
    g.fillStyle = '#f6c453'; g.fillRect(x + 9, y - 22, 17, 6);
    g.strokeStyle = '#6b4a2e'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x - 8, y - 34); g.lineTo(x + 16, y - 20); g.stroke();
  }
  if (opts.name && !(opts.view && labelBlocked(x - opts.view.camX, y - 76 - opts.view.camY,
      g.measureText(opts.name).width + 16, opts.view))) {
    g.font = '600 15px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(43,32,20,.72)';
    const tw = g.measureText(opts.name).width + 16;
    roundRect(g, x - tw / 2, y - 88, tw, 23, 7); g.fill();
    g.fillStyle = '#fff3d6';
    g.fillText(opts.name, x, y - 72);
  }
}

// spr-lantern cut-out centred at (x, y) with the usual warm glow.
// Returns false when no sprite is loaded so callers paint as before.
export function drawLanternSprite(g, x, y, size = 46) {
  const spr = sprites.lantern;
  if (!spr) return false;
  const glow = g.createRadialGradient(x, y, 2, x, y, size * 1.15);
  glow.addColorStop(0, 'rgba(255,214,110,.85)');
  glow.addColorStop(1, 'rgba(255,214,110,0)');
  g.fillStyle = glow;
  g.beginPath(); g.arc(x, y, size * 1.15, 0, 7); g.fill();
  const wid = size * (spr.width / spr.height);
  g.drawImage(spr, x - wid / 2, y - size / 2, wid, size);
  return true;
}

// A wild monster: painted cut-out sprite when its file is present (v9),
// else the squash-and-stretch jelly with a lantern-glow core, so it
// belongs to Lanternvale rather than to a generic dungeon. `flash` whites
// it out on the frame it takes a hit; hp bar shows once it has been hurt.
export function drawSlime(g, s, time) {
  const hop = Math.abs(Math.sin(time * 5.2 + s.phase));
  const squash = s.flash > 0 ? 0.72 : 1 - hop * 0.16;
  const w = 34 * (2 - squash) * 0.92, h = 40 * squash;
  const x = s.x, y = s.y - hop * 13;
  shadow(g, s.x, s.y + 15, 30, 10);
  const spr = sprites[s.kind];
  if (spr) {
    // The bat flutters above the scree; the rest hop on the ground.
    const lift = s.kind === 'bat' ? 26 + Math.sin(time * 6.4 + s.phase) * 7 : hop * 13;
    const baseH = s.kind === 'mushroom' ? 84 : 92;
    const dh = baseH * (0.88 + squash * 0.12);
    const dw = dh * (spr.width / spr.height) * (2 - squash) * 0.94;
    const glow = g.createRadialGradient(x, s.y - 34 - lift, 2, x, s.y - 34 - lift, 58);
    glow.addColorStop(0, 'rgba(255,220,130,.5)');
    glow.addColorStop(1, 'rgba(255,220,130,0)');
    g.fillStyle = glow;
    g.beginPath(); g.arc(x, s.y - 34 - lift, 58, 0, 7); g.fill();
    g.save();
    if (s.flash > 0) g.filter = 'brightness(1.55) saturate(.6)';
    if ((s.faceX || 0) < -0.2) { g.translate(x, 0); g.scale(-1, 1); g.translate(-x, 0); }
    g.drawImage(spr, x - dw / 2, s.y + 17 - lift - dh, dw, dh);
    g.restore();
    if (s.hp < s.maxHp) {
      const top = s.y + 17 - lift - dh - 14;
      g.fillStyle = 'rgba(34,26,18,.78)';
      roundRect(g, x - 27, top, 54, 10, 5); g.fill();
      g.fillStyle = '#e2574c';
      roundRect(g, x - 24.5, top + 2.5, 49 * Math.max(0, s.hp / s.maxHp), 5, 2.5); g.fill();
    }
    return;
  }
  const body = s.flash > 0 ? '#ffe3c2' : s.color;
  const dark = s.flash > 0 ? '#f2c894' : s.dark;
  // glow core
  const glow = g.createRadialGradient(x, y - 14, 2, x, y - 14, 52);
  glow.addColorStop(0, 'rgba(255,220,130,.55)');
  glow.addColorStop(1, 'rgba(255,220,130,0)');
  g.fillStyle = glow;
  g.beginPath(); g.arc(x, y - 14, 52, 0, 7); g.fill();
  // jelly dome
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(x - w, y + 14);
  g.quadraticCurveTo(x - w, y - h, x, y - h - 8);
  g.quadraticCurveTo(x + w, y - h, x + w, y + 14);
  g.quadraticCurveTo(x, y + 24, x - w, y + 14);
  g.closePath(); g.fill();
  g.fillStyle = dark;
  g.beginPath();
  g.ellipse(x, y + 13, w * 0.92, 9, 0, 0, Math.PI);
  g.fill();
  // inner lantern flame
  g.fillStyle = '#ffd66e';
  g.beginPath();
  g.ellipse(x, y - h * 0.34, 7.5, 11 + Math.sin(time * 7 + s.phase) * 2, 0, 0, 7);
  g.fill();
  g.fillStyle = '#fff3d6';
  g.beginPath(); g.ellipse(x, y - h * 0.34, 3.4, 6, 0, 0, 7); g.fill();
  // glossy highlight + eyes that track the courier
  g.fillStyle = 'rgba(255,255,255,.65)';
  g.beginPath(); g.ellipse(x - w * 0.42, y - h * 0.72, 9, 5.4, -0.6, 0, 7); g.fill();
  const fx = (s.faceX || 0) * 4, fy = (s.faceY || 0) * 2.4;
  g.fillStyle = '#22301f';
  g.beginPath(); g.arc(x - 11 + fx, y - h * 0.52 + fy, 3.6, 0, 7); g.fill();
  g.beginPath(); g.arc(x + 11 + fx, y - h * 0.52 + fy, 3.6, 0, 7); g.fill();
  g.strokeStyle = 'rgba(34,48,31,.8)'; g.lineWidth = 2.6; g.lineCap = 'round';
  g.beginPath(); g.arc(x + fx, y - h * 0.34 + fy, 6, 0.25, Math.PI - 0.25); g.stroke();
  // sprout on top
  g.strokeStyle = '#3f7a3a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(x, y - h - 6); g.quadraticCurveTo(x + 3, y - h - 18, x + 10, y - h - 20); g.stroke();
  g.fillStyle = '#5da653';
  g.beginPath(); g.ellipse(x + 13, y - h - 21, 8, 4.6, -0.5, 0, 7); g.fill();
  if (s.hp < s.maxHp) {
    g.fillStyle = 'rgba(34,26,18,.78)';
    roundRect(g, x - 27, y - h - 34, 54, 10, 5); g.fill();
    g.fillStyle = '#e2574c';
    roundRect(g, x - 24.5, y - h - 31.5, 49 * Math.max(0, s.hp / s.maxHp), 5, 2.5); g.fill();
  }
}

export function drawVehicle(g, v, time) {
  const x = v.x, y = v.y;
  shadow(g, x, y + 18, v.id === 'cart' ? 52 : 34, 11);
  g.save();
  g.translate(x, y);
  g.rotate(v.angle || 0);
  if (v.id === 'cart') {
    // wheels
    g.fillStyle = '#3a2c1e';
    for (const [dx, dy] of [[-30, -24], [30, -24], [-30, 24], [30, 24]]) {
      g.beginPath(); g.arc(dx, dy, 12, 0, 7); g.fill();
      g.fillStyle = '#c9a86f'; g.beginPath(); g.arc(dx, dy, 4.5, 0, 7); g.fill();
      g.fillStyle = '#3a2c1e';
    }
    // bed + rails + parcels
    g.fillStyle = '#9a7448'; roundRect(g, -48, -30, 96, 60, 8); g.fill();
    g.fillStyle = '#7d5c36'; roundRect(g, -48, -30, 96, 12, 6); g.fill();
    roundRect(g, -48, 18, 96, 12, 6); g.fill();
    const parcels = [[-34, -16, '#c9a86f'], [-6, -18, '#b5542f'], [20, -14, '#7a9a4d'], [-20, 4, '#3f7f8c'], [10, 6, '#e0a83c']];
    for (const [dx, dy, c] of parcels) {
      g.fillStyle = c; roundRect(g, dx, dy, 24, 19, 3); g.fill();
      g.strokeStyle = 'rgba(90,60,30,.7)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(dx + 12, dy); g.lineTo(dx + 12, dy + 19); g.stroke();
    }
    // lantern on a pole
    g.strokeStyle = '#5a4632'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(44, -26); g.lineTo(44, -58); g.stroke();
    const glow = g.createRadialGradient(44, -64, 2, 44, -64, 40);
    glow.addColorStop(0, 'rgba(255,214,110,.95)');
    glow.addColorStop(1, 'rgba(255,214,110,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(44, -64, 40, 0, 7); g.fill();
    g.fillStyle = '#ffd66e'; roundRect(g, 37, -72, 14, 17, 4); g.fill();
    g.strokeStyle = '#5a4632'; g.lineWidth = 2.4; g.strokeRect(37, -72, 14, 17);
  } else {
    // bicycle, top-down-ish side profile along facing
    g.strokeStyle = '#2c2c30'; g.lineWidth = 4.4;
    for (const dx of [-26, 26]) {
      g.beginPath(); g.arc(dx, 8, 15, 0, 7); g.stroke();
      g.beginPath();
      g.moveTo(dx - 15, 8); g.lineTo(dx + 15, 8);
      g.moveTo(dx, -7); g.lineTo(dx, 23);
      g.lineWidth = 1.8; g.stroke(); g.lineWidth = 4.4;
    }
    g.strokeStyle = v.color; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-26, 8); g.lineTo(-4, -14); g.lineTo(20, -12); g.lineTo(26, 8);
    g.moveTo(-4, -14); g.lineTo(2, 8); g.lineTo(20, -12);
    g.stroke();
    g.strokeStyle = '#5a4632'; g.lineWidth = 4.4;
    g.beginPath(); g.moveTo(-12, -18); g.lineTo(2, -18); g.stroke(); // saddle
    g.beginPath(); g.moveTo(20, -12); g.lineTo(26, -22); g.stroke(); // bars
    // basket with flowers
    g.fillStyle = '#b08a54'; roundRect(g, 28, -20, 18, 15, 3); g.fill();
    g.fillStyle = '#e2574c';
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(33 + i * 6, -21, 4, 0, 7); g.fill(); }
  }
  g.restore();
}

export function iconImage(key) { return sprites['icon-' + key] || null; }

// v13: the lantern-hung giant tree anchoring Firefly Grove.
export function drawGiantTree(g, x, y, time) {
  const spr = sprites['giant-tree'];
  shadow(g, x + 20, y + 8, 150, 34);
  if (!spr) return;
  const hgt = 540, wid = hgt * (spr.width / spr.height);
  g.save();
  g.translate(x, y + 10);
  g.rotate(Math.sin(time * 0.7) * 0.006);
  g.drawImage(spr, -wid / 2, -hgt, wid, hgt);
  g.restore();
  const glow = g.createRadialGradient(x, y - 240, 10, x, y - 240, 300);
  glow.addColorStop(0, 'rgba(255,205,105,.20)'); glow.addColorStop(1, 'rgba(255,205,105,0)');
  g.fillStyle = glow; g.beginPath(); g.arc(x, y - 240, 300, 0, 7); g.fill();
}

export function drawBoat(g, b, time) {
  if (b.big && sprites.sailboat) { // v13 painted flagship at anchor
    const spr = sprites.sailboat;
    const bob = Math.sin(time * 1.1 + b.phase) * 5;
    const hgt = 300, wid = hgt * (spr.width / spr.height);
    g.fillStyle = 'rgba(20,60,80,.3)';
    g.beginPath(); g.ellipse(b.x, b.y + 30, wid * 0.42, 16, 0, 0, 7); g.fill();
    g.save();
    g.translate(b.x, b.y + bob);
    g.rotate(Math.sin(time * 0.9 + b.phase) * 0.012);
    g.drawImage(spr, -wid / 2, -hgt + 26, wid, hgt);
    g.restore();
    return;
  }
  const bob = Math.sin(time * 1.4 + b.phase) * 4;
  const x = b.x, y = b.y + bob;
  g.fillStyle = 'rgba(20,60,80,.3)';
  g.beginPath(); g.ellipse(x, y + 26, 62, 13, 0, 0, 7); g.fill();
  g.fillStyle = b.color;
  g.beginPath();
  g.moveTo(x - 62, y); g.lineTo(x + 62, y); g.lineTo(x + 40, y + 26); g.lineTo(x - 40, y + 26);
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,.85)';
  g.fillRect(x - 62, y - 5, 124, 7);
  g.strokeStyle = '#6b4a2e'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 104); g.stroke();
  const billow = Math.sin(time * 1.1 + b.phase) * 7;
  g.fillStyle = '#f8f2df';
  g.beginPath();
  g.moveTo(x + 4, y - 100);
  g.quadraticCurveTo(x + 52 + billow, y - 58, x + 4, y - 14);
  g.closePath(); g.fill();
  g.fillStyle = b.color;
  g.beginPath();
  g.moveTo(x - 4, y - 92);
  g.quadraticCurveTo(x - 38 - billow, y - 56, x - 4, y - 16);
  g.closePath(); g.fill();
  g.fillStyle = '#e2574c';
  g.beginPath();
  g.moveTo(x, y - 104); g.lineTo(x + 26, y - 97); g.lineTo(x, y - 89);
  g.closePath(); g.fill();
}

// Harbor dressing (v4): crates, barrels, fish baskets, drying nets and
// moored rowboats so the piers read as a working harbor, not empty planks.
// Drawn in three y-sorted groups from main.js.
function crate(g, x, y, s2, c) {
  g.fillStyle = 'rgba(30,50,30,.25)';
  g.beginPath(); g.ellipse(x, y + s2 * 0.52, s2 * 0.62, s2 * 0.2, 0, 0, 7); g.fill();
  g.fillStyle = c; g.fillRect(x - s2 / 2, y - s2 / 2, s2, s2);
  g.strokeStyle = 'rgba(90,60,30,.75)'; g.lineWidth = 3;
  g.strokeRect(x - s2 / 2, y - s2 / 2, s2, s2);
  g.beginPath();
  g.moveTo(x - s2 / 2, y - s2 / 2); g.lineTo(x + s2 / 2, y + s2 / 2);
  g.moveTo(x + s2 / 2, y - s2 / 2); g.lineTo(x - s2 / 2, y + s2 / 2);
  g.stroke();
}
function barrel(g, x, y) {
  g.fillStyle = 'rgba(30,50,30,.25)';
  g.beginPath(); g.ellipse(x, y + 20, 19, 7, 0, 0, 7); g.fill();
  g.fillStyle = '#8a6a48';
  g.beginPath(); g.ellipse(x, y, 17, 21, 0, 0, 7); g.fill();
  g.fillStyle = '#a37f52';
  g.beginPath(); g.ellipse(x, y - 19, 14, 6, 0, 0, 7); g.fill();
  g.strokeStyle = '#5a4632'; g.lineWidth = 3.4;
  for (const dy of [-11, 3, 15]) {
    g.beginPath(); g.ellipse(x, y + dy, 17.5, 6.5, 0, 0.15, Math.PI - 0.15); g.stroke();
  }
}
function fishBasket(g, x, y, time, seed) {
  g.fillStyle = 'rgba(30,50,30,.25)';
  g.beginPath(); g.ellipse(x, y + 14, 30, 9, 0, 0, 7); g.fill();
  g.fillStyle = '#b08a54';
  g.beginPath();
  g.moveTo(x - 27, y - 8); g.lineTo(x + 27, y - 8); g.lineTo(x + 19, y + 14); g.lineTo(x - 19, y + 14);
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(110,80,45,.8)'; g.lineWidth = 2.6;
  for (const dy of [-2, 6]) { g.beginPath(); g.moveTo(x - 25, y + dy); g.lineTo(x + 25, y + dy); g.stroke(); }
  // silvery catch heaped on top, one tail still flicking
  for (let i = 0; i < 5; i++) {
    const fx = x - 18 + i * 9, fy = y - 12 - (i % 2) * 5;
    g.fillStyle = i % 2 ? '#c8d8de' : '#9fc0cc';
    g.beginPath(); g.ellipse(fx, fy, 11, 4.6, -0.4 + i * 0.22, 0, 7); g.fill();
    g.beginPath();
    g.moveTo(fx - 10, fy); g.lineTo(fx - 17, fy - 5); g.lineTo(fx - 16, fy + 4);
    g.closePath(); g.fill();
  }
  const flick = Math.sin(time * 6 + seed) * 4;
  g.fillStyle = '#c8d8de';
  g.beginPath();
  g.moveTo(x + 14, y - 16); g.lineTo(x + 26, y - 24 + flick); g.lineTo(x + 24, y - 12);
  g.closePath(); g.fill();
}
function netRack(g, x, y, time) {
  g.strokeStyle = '#6b4a2e'; g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x - 52, y + 26); g.lineTo(x - 52, y - 52);
  g.moveTo(x + 52, y + 26); g.lineTo(x + 52, y - 52);
  g.moveTo(x - 58, y - 52); g.lineTo(x + 58, y - 52);
  g.stroke();
  const sway = Math.sin(time * 1.3 + x) * 3;
  g.strokeStyle = 'rgba(70,110,120,.75)'; g.lineWidth = 1.8;
  for (let i = 0; i <= 6; i++) {
    const nx = x - 52 + i * 17.3;
    g.beginPath();
    g.moveTo(nx, y - 52);
    g.quadraticCurveTo(nx + sway, y - 14, nx + sway * 1.6, y + 16);
    g.stroke();
  }
  for (let j = 0; j < 4; j++) {
    const ny = y - 40 + j * 17;
    g.beginPath();
    g.moveTo(x - 52, ny);
    g.quadraticCurveTo(x + sway, ny + 9, x + 52, ny);
    g.stroke();
  }
  g.fillStyle = '#e2574c'; // cork floats along the top line
  for (let i = 0; i < 5; i++) {
    g.beginPath(); g.arc(x - 42 + i * 21, y - 54, 4.6, 0, 7); g.fill();
  }
}
function rowboat(g, x, y, c, time, seed) {
  const bob = Math.sin(time * 1.6 + seed) * 3;
  g.fillStyle = 'rgba(20,60,80,.3)';
  g.beginPath(); g.ellipse(x, y + 15 + bob, 44, 10, 0, 0, 7); g.fill();
  g.fillStyle = c;
  g.beginPath();
  g.moveTo(x - 46, y + bob); g.lineTo(x + 46, y + bob);
  g.lineTo(x + 30, y + 17 + bob); g.lineTo(x - 30, y + 17 + bob);
  g.closePath(); g.fill();
  g.fillStyle = '#e8dcc0'; g.fillRect(x - 46, y - 4 + bob, 92, 6);
  g.fillStyle = '#8a6a48'; g.fillRect(x - 24, y + 3 + bob, 48, 6); // thwart
  g.strokeStyle = '#6b4a2e'; g.lineWidth = 3.6; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x + 8, y + 4 + bob); g.lineTo(x + 44, y + 22 + bob); g.stroke(); // oar
}
export function drawHarborProps(g, time, group) {
  if (group === 'pier') {
    crate(g, 268, 1252, 44, '#a37f52'); crate(g, 268, 1212, 36, '#b08a54');
    crate(g, 392, 1432, 42, '#a37f52'); barrel(g, 342, 1446); barrel(g, 376, 1458);
    fishBasket(g, 300, 1496, time, 1.7); fishBasket(g, 356, 1506, time, 4.1);
    crate(g, 238, 1552, 40, '#96754a'); barrel(g, 292, 1564);
    rowboat(g, 250, 1348, '#3f7f8c', time, 0.6);
    rowboat(g, 205, 1472, '#c94f4f', time, 2.9);
  } else if (group === 'shore') {
    crate(g, 486, 1338, 46, '#a37f52'); crate(g, 486, 1296, 38, '#b08a54');
    barrel(g, 540, 1352); fishBasket(g, 548, 1466, time, 0.4);
    netRack(g, 706, 1396, time);
    crate(g, 598, 1628, 42, '#96754a'); barrel(g, 652, 1642); barrel(g, 622, 1662);
    fishBasket(g, 540, 1604, time, 2.2);
  } else { // dock
    crate(g, 624, 1846, 44, '#a37f52'); barrel(g, 678, 1860);
    fishBasket(g, 576, 1908, time, 5.3);
    netRack(g, 796, 1868, time);
    rowboat(g, 420, 1936, '#e0a83c', time, 4.4);
  }
}

// ---------- scene dressing (v11) ----------
// Street lamps, fences, flower beds, bunting, dock posts and signposts.
// Each item joins the y-sort in main.js, so the courier walks behind
// lamp posts and in front of fences correctly. Positions are hand-placed
// along roads and around landmarks; nothing here blocks movement.
export const DECOR = [];
{
  const lamp = (x, y) => DECOR.push({ x, y, kind: 'lamp' });
  // market plaza ring + town lanes
  for (const [x, y] of [[1490, 1120], [1910, 1120], [1490, 1390], [1910, 1390],
    [1700, 1060], [1700, 1450], [1330, 1250], [2070, 1250],
    [1180, 1240], [900, 1290], [2140, 960], [2280, 1520]]) lamp(x, y);
  // harbor + dock + lighthouse climb
  for (const [x, y] of [[470, 1310], [520, 1470], [660, 1620], [600, 1790],
    [500, 1060], [560, 700], [660, 420]]) lamp(x, y);
  // farm lane, chapel hill, mine track, grove path
  for (const [x, y] of [[2560, 1500], [2920, 1240], [2920, 820], [2380, 860],
    [1660, 1760], [1560, 2020], [1180, 900], [1180, 620]]) lamp(x, y);

  const fence = (x1, y1, x2, y2) => DECOR.push({ x: x1, y: y1, x2, y2, kind: 'fence' });
  // farm paddock + field edges
  fence(2520, 1360, 2820, 1360); fence(2520, 1360, 2520, 1560);
  fence(3060, 1420, 3060, 1760); fence(2620, 1820, 2980, 1820);
  // chapel garden + cottage gardens in town
  fence(2140, 880, 2420, 880); fence(2140, 880, 2140, 760);
  fence(1450, 1500, 1600, 1500); fence(1860, 1400, 1990, 1400);
  fence(1340, 1370, 1340, 1240);
  // grove clearing + harbor shore
  fence(1240, 2240, 1520, 2280); fence(700, 1660, 860, 1600);

  const bed = (x, y, r, c) => DECOR.push({ x, y, r, c, kind: 'flowerbed' });
  bed(1560, 1100, 46, '#e2574c'); bed(1840, 1100, 46, '#f2a7bb');
  bed(1560, 1410, 46, '#f6d365'); bed(1840, 1410, 46, '#c3a6e8');
  bed(2220, 900, 40, '#ffffff'); bed(2340, 900, 40, '#f2a7bb');
  bed(2760, 1680, 52, '#e0a83c'); bed(1460, 1220, 34, '#e2574c');
  bed(620, 1340, 36, '#f6d365'); bed(1420, 1960, 44, '#c3a6e8');

  // bunting strings: across the plaza and the harbor front
  DECOR.push({ x: 1490, y: 1120, x2: 1910, y2: 1120, kind: 'bunting', sag: 46 });
  DECOR.push({ x: 1490, y: 1390, x2: 1910, y2: 1390, kind: 'bunting', sag: 46 });
  DECOR.push({ x: 470, y: 1310, x2: 520, y2: 1470, kind: 'bunting', sag: 34 });
  DECOR.push({ x: 1560, y: 1100, x2: 1840, y2: 1100, kind: 'bunting', sag: 38 });

  // dock mooring posts with rope + gulls
  for (const [x, y] of [[430, 1266], [430, 1386], [430, 1506], [360, 1266], [360, 1506], [500, 1836]])
    DECOR.push({ x, y, kind: 'dockpost' });
  // signposts at junctions
  DECOR.push({ x: 1180, y: 1210, kind: 'signpost', a: 'Market', b: 'Harbor' });
  DECOR.push({ x: 2040, y: 1030, kind: 'signpost', a: 'Chapel', b: 'Inn' });
  DECOR.push({ x: 2400, y: 1470, kind: 'signpost', a: 'Farm', b: 'Smithy' });
  DECOR.push({ x: 760, y: 1340, kind: 'signpost', a: 'Harbor', b: 'Market' });
  // hay cart + well + water trough dressing
  DECOR.push({ x: 2620, y: 1640, kind: 'haycart' });
  DECOR.push({ x: 1700, y: 1530, kind: 'well' });
  DECOR.push({ x: 540, y: 1600, kind: 'trough' });
}

export function drawDecorItem(g, d, time, night) {
  const { x, y } = d;
  if (d.kind === 'lamp') {
    shadow(g, x + 6, y + 4, 16, 6);
    g.strokeStyle = '#4a3626'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 78); g.stroke();
    g.lineWidth = 3.4;
    g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.stroke();
    drawLampHead(g, x, y - 88, night, time);
  } else if (d.kind === 'fence') {
    const dx = d.x2 - x, dy = d.y2 - y;
    const len = Math.hypot(dx, dy), n = Math.max(2, Math.round(len / 52));
    g.strokeStyle = '#8a6a48'; g.lineWidth = 4.4; g.lineCap = 'round';
    for (const lift of [30, 14]) {
      g.beginPath(); g.moveTo(x, y - lift); g.lineTo(d.x2, d.y2 - lift); g.stroke();
    }
    for (let i = 0; i <= n; i++) {
      const px = x + dx * i / n, py = y + dy * i / n;
      g.fillStyle = '#7d5c36';
      g.fillRect(px - 4, py - 40, 8, 42);
      g.fillStyle = '#96754a';
      g.beginPath();
      g.moveTo(px - 5, py - 40); g.lineTo(px, py - 48); g.lineTo(px + 5, py - 40);
      g.closePath(); g.fill();
    }
  } else if (d.kind === 'flowerbed') {
    g.fillStyle = '#5d4a30';
    g.beginPath(); g.ellipse(x, y, d.r, d.r * 0.55, 0, 0, 7); g.fill();
    g.fillStyle = '#4d9448';
    g.beginPath(); g.ellipse(x, y - 4, d.r * 0.92, d.r * 0.48, 0, 0, 7); g.fill();
    // deterministic flower dots (seeded by position, no flicker)
    const r2 = mulberry((x * 31 + y * 17) | 0);
    const cols = [d.c, '#ffffff', '#f6d365', '#f2a7bb'];
    for (let i = 0; i < 26; i++) {
      const a = r2() * Math.PI * 2, rr = Math.sqrt(r2()) * d.r * 0.85;
      g.fillStyle = cols[i % 4];
      g.beginPath();
      g.arc(x + Math.cos(a) * rr, y - 4 + Math.sin(a) * rr * 0.5, 3.6 + r2() * 2.4, 0, 7);
      g.fill();
    }
    g.strokeStyle = 'rgba(120,95,60,.8)'; g.lineWidth = 3;
    g.beginPath(); g.ellipse(x, y, d.r, d.r * 0.55, 0, 0, 7); g.stroke();
  } else if (d.kind === 'bunting') {
    const mx = (x + d.x2) / 2, my = (y + d.y2) / 2 + d.sag;
    const topY = -96;
    g.strokeStyle = 'rgba(74,54,38,.85)'; g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(x, y + topY);
    g.quadraticCurveTo(mx, my + topY, d.x2, d.y2 + topY);
    g.stroke();
    const cols = ['#e2574c', '#f6c453', '#7ac74f', '#4fb3c9', '#f2a7bb', '#9a5fa0'];
    const n = Math.max(7, Math.round(Math.hypot(d.x2 - x, d.y2 - y) / 44));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const px = (1 - t) * (1 - t) * x + 2 * (1 - t) * t * mx + t * t * d.x2;
      const py = (1 - t) * (1 - t) * (y + topY) + 2 * (1 - t) * t * (my + topY) + t * t * (d.y2 + topY);
      const wave = Math.sin(time * 3.2 + i * 1.3 + x) * 3;
      g.fillStyle = cols[i % cols.length];
      g.beginPath();
      g.moveTo(px - 10, py); g.lineTo(px + 10, py); g.lineTo(px + wave, py + 22);
      g.closePath(); g.fill();
    }
  } else if (d.kind === 'dockpost') {
    g.fillStyle = 'rgba(20,60,80,.3)';
    g.beginPath(); g.ellipse(x, y + 8, 16, 6, 0, 0, 7); g.fill();
    g.fillStyle = '#6f5436'; g.fillRect(x - 7, y - 34, 14, 42);
    g.fillStyle = '#8a6a48';
    g.beginPath(); g.ellipse(x, y - 34, 8, 4, 0, 0, 7); g.fill();
    g.strokeStyle = '#c9a86f'; g.lineWidth = 3.4;
    g.beginPath(); g.ellipse(x, y - 24, 9, 4.4, 0, 0, 7); g.stroke();
    // a gull keeping watch on some posts
    if ((x + y) % 3 === 0) {
      const bob = Math.sin(time * 2.4 + x) * 1.6;
      g.fillStyle = '#f4f7f8';
      g.beginPath(); g.ellipse(x, y - 46 + bob, 11, 7.4, -0.2, 0, 7); g.fill();
      g.beginPath(); g.arc(x + 10, y - 53 + bob, 5, 0, 7); g.fill();
      g.fillStyle = '#e0a83c';
      g.beginPath();
      g.moveTo(x + 14, y - 53 + bob); g.lineTo(x + 22, y - 51 + bob); g.lineTo(x + 14, y - 49 + bob);
      g.closePath(); g.fill();
      g.fillStyle = '#b8c8ce';
      g.beginPath(); g.ellipse(x - 2, y - 47 + bob, 8, 4.4, -0.3, 0, 7); g.fill();
    }
  } else if (d.kind === 'signpost') {
    shadow(g, x + 6, y + 4, 15, 6);
    g.fillStyle = '#6b4a2e'; g.fillRect(x - 4, y - 76, 8, 78);
    g.fillStyle = '#c9973a';
    g.beginPath(); g.arc(x, y - 82, 6, 0, 7); g.fill();
    const board = (txt, yy, dir) => {
      g.font = '600 15px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
      const tw = g.measureText(txt).width + 26;
      g.fillStyle = '#8a6a48';
      g.beginPath();
      const x0 = dir > 0 ? x - 6 : x + 6 - tw;
      g.moveTo(x0, yy); g.lineTo(x0 + tw - dir * 12, yy);
      g.lineTo(x0 + tw, yy + 11); g.lineTo(x0 + tw - dir * 12, yy + 22);
      g.lineTo(x0, yy + 22); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(74,54,38,.7)'; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#fff3d6'; g.textAlign = 'center';
      g.fillText(txt, x0 + tw / 2 - dir * 4, yy + 16);
    };
    board(d.a, y - 74, 1);
    board(d.b, y - 48, -1);
  } else if (d.kind === 'haycart') {
    shadow(g, x + 8, y + 16, 58, 15);
    g.fillStyle = '#3a2c1e';
    for (const dx of [-38, 38]) {
      g.beginPath(); g.arc(x + dx, y + 8, 17, 0, 7); g.fill();
      g.fillStyle = '#c9a86f'; g.beginPath(); g.arc(x + dx, y + 8, 6, 0, 7); g.fill();
      g.fillStyle = '#3a2c1e';
    }
    g.fillStyle = '#9a7448'; g.fillRect(x - 56, y - 14, 112, 18);
    g.strokeStyle = '#7d5c36'; g.lineWidth = 4;
    for (let i = 0; i < 5; i++) {
      g.beginPath(); g.moveTo(x - 52 + i * 26, y - 14); g.lineTo(x - 60 + i * 30, y - 52); g.stroke();
    }
    g.fillStyle = '#e3bd5e';
    g.beginPath(); g.ellipse(x, y - 34, 58, 30, 0, Math.PI, 0); g.fill();
    g.strokeStyle = '#c9973a'; g.lineWidth = 2.6;
    for (let i = 0; i < 9; i++) {
      const hx = x - 46 + i * 12;
      g.beginPath(); g.moveTo(hx, y - 16); g.quadraticCurveTo(hx + 6, y - 44, hx + 14, y - 30 - (i % 3) * 8); g.stroke();
    }
  } else if (d.kind === 'well') {
    shadow(g, x + 8, y + 18, 44, 13);
    g.fillStyle = '#8d99a0';
    g.beginPath(); g.ellipse(x, y, 40, 28, 0, 0, 7); g.fill();
    g.fillStyle = '#3d5a66';
    g.beginPath(); g.ellipse(x, y - 4, 30, 19, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(190,235,250,.7)'; g.lineWidth = 2.4;
    g.beginPath(); g.ellipse(x, y - 4, 18 + Math.sin(time * 2) * 3, 11, 0, 0, 7); g.stroke();
    g.strokeStyle = '#6b4a2e'; g.lineWidth = 5;
    g.beginPath();
    g.moveTo(x - 36, y + 8); g.lineTo(x - 36, y - 62);
    g.moveTo(x + 36, y + 8); g.lineTo(x + 36, y - 62);
    g.moveTo(x - 36, y - 58); g.lineTo(x + 36, y - 58);
    g.stroke();
    g.fillStyle = '#b5542f';
    g.beginPath();
    g.moveTo(x - 46, y - 60); g.lineTo(x, y - 92); g.lineTo(x + 46, y - 60);
    g.lineTo(x + 38, y - 52); g.lineTo(x - 38, y - 52);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(90,70,45,.9)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(x, y - 58); g.lineTo(x, y - 30); g.stroke();
    g.fillStyle = '#8a6a48'; g.fillRect(x - 10, y - 30, 20, 16);
    g.fillStyle = '#6fc3d8'; g.fillRect(x - 10, y - 30, 20, 5);
  } else if (d.kind === 'trough') {
    shadow(g, x + 6, y + 12, 44, 11);
    g.fillStyle = '#7d5c36'; g.fillRect(x - 42, y - 14, 84, 24);
    g.fillStyle = '#6fc3d8'; g.fillRect(x - 37, y - 12, 74, 9);
    g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x - 30 + Math.sin(time * 2.2) * 6, y - 8); g.lineTo(x + 6 + Math.sin(time * 2.2) * 6, y - 8);
    g.stroke();
    g.fillStyle = '#6b4a2e';
    g.fillRect(x - 38, y + 10, 8, 8); g.fillRect(x + 30, y + 10, 8, 8);
  }
}
