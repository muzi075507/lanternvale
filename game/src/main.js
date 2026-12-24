// Lanternvale — a tiny open-world courier tale.
// You are the vale's courier: take delivery quests from the market board,
// cross the valley on foot, by bicycle or in the parcel cart, talk to the
// locals, gather stray paper lanterns, and light the festival.
//
// Controls: WASD / arrows move · Shift run · E talk / pick up / mount ·
// Space / J swing sword · M big map · R rain · N skip to dusk ·
// O toggle presentation overlay · mouse click sets a walk target.

import { WORLD, PLACES, BUILDINGS, STALLS, NPCS, QUESTS, LANTERNS, VEHICLES, zoneAt } from './world.js';
import {
  makeTerrain, TREES, drawTree, drawBuilding, drawStall, drawFountain,
  drawLighthouse, drawWindmill, drawMine, drawPerson, drawVehicle, drawBoat, drawSlime,
  drawHarborProps, roundRect, label, labelBlocked, loadTileArt, drawLanternSprite, drawGiantTree,
  DECOR, drawDecorItem,
} from './render.js';
import { initAudio, sfx } from './audio.js';
import { actFor, drawStoryStrip, drawHotbar, drawDialogueChoices, drawActCard } from './overlay.js';
import { BOARD, PREP_BOARD, SHOP, SIDE_QUESTS, PREP_GROUPS, MATERIAL_GROUP, SHORTCUTS, SHOP_ITEMS, SEVENTH, drawP0World, drawP0Hud, drawP0Menu } from './p0.js';

// Bundled storybook fonts (assets/fonts/, OFL): kick off loading now; the
// render loop picks them up as soon as they arrive, Georgia until then.
if (document.fonts) {
  for (const f of ['700 40px "Lantern Display"', '600 20px "Lantern Display"',
    'italic 20px "Lantern Display"', '20px "Lantern Serif"', '600 20px "Lantern Serif"',
    'italic 20px "Lantern Serif"', '600 16px "Lantern Sans"', '700 16px "Lantern Sans"']) {
    document.fonts.load(f).catch(() => { /* fallback stack stays */ });
  }
}
const canvas = document.getElementById('game');
const g = canvas.getContext('2d');
const VW = canvas.width, VH = canvas.height;
// Wider view (user feedback: frame felt cramped): the world renders at
// 0.8x so ~1600x900 world units are visible instead of 1280x720.
// HUD / banner / dialogue stay in screen space and shrink separately.
const ZOOM = 0.8, VIEW_W = VW / ZOOM, VIEW_H = VH / ZOOM;
let terrain = makeTerrain();
// Tile textures (v6): each loaded tex-*.jpg rebuilds the pre-rendered
// terrain with its pattern baked in; sprites need no rebuild. With no
// texture files present nothing reloads and the scene is unchanged.
loadTileArt(() => { terrain = makeTerrain(); });
const placeById = Object.fromEntries(PLACES.map((p) => [p.id, p]));
const params = new URLSearchParams(location.search);

// Optional AI-generated art (v4): drop files into game/assets/ and they
// are used automatically — title-bg.jpg behind the title lettering, and
// region-<zone>.jpg as the backdrop card of each region banner (the
// ridge banner uses the mine art, the farm banner the fields art).
// Missing files fail silently and the hand-drawn Canvas scene is used
// exactly as before, so the game ships fine with an empty assets folder.
const ASSET_FILES = {
  title: 'assets/title-bg.jpg',
  market: 'assets/region-market.jpg',
  harbor: 'assets/region-harbor.jpg',
  ridge: 'assets/region-mine.jpg',
  farm: 'assets/region-fields.jpg',
  grove: 'assets/region-grove.jpg',
  festival: 'assets/festival.jpg', // finale card when the vale is lit
  parchment: 'assets/map-parchment.jpg', // painted frame behind the big map
};
const art = {};
for (const [key, src] of Object.entries(ASSET_FILES)) {
  const img = new Image();
  img.onload = () => { art[key] = img; };
  img.onerror = () => { /* no art for this slot: keep Canvas drawing */ };
  img.src = src;
}
// AI-generated portraits (v5/v6), keyed by speaker id: Mabel the baker,
// Pell the smith and the Gullspire keeper get dialogue avatars; the
// courier portrait is the title-screen medallion.
const PORTRAIT_FILES = {
  courier: 'assets/npc-courier.jpg',
  mabel: 'assets/npc-baker.jpg',
  pell: 'assets/npc-blacksmith.jpg',
  'gullspire-keeper': 'assets/npc-keeper.jpg',
};
const portraits = {};
for (const [key, src] of Object.entries(PORTRAIT_FILES)) {
  const img = new Image();
  img.onload = () => { portraits[key] = img; };
  img.onerror = () => { /* portrait missing: dialogue stays text-only */ };
  img.src = src;
}
// Draw an image cover-fit into a rect (centre crop), optional slow zoom.
function drawArtCover(img, x, y, w, h, zoom = 1) {
  const scale = Math.max(w / img.width, h / img.height) * zoom;
  const dw = img.width * scale, dh = img.height * scale;
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  g.restore();
}

// ---------- state ----------
const player = {
  x: 1700, y: 1330, vx: 0, vy: 0, faceX: 0, faceY: 1, moving: false,
  color: '#c94f4f', hair: '#3a2a1e', phase: 0, stamina: 1,
};
let vehicle = null; // mounted vehicle object or null
const vehicles = VEHICLES.map((v) => ({ ...v, angle: -0.4 }));
const npcs = NPCS.map((n, i) => ({
  ...n, phase: i * 1.7, tx: n.x, ty: n.y, wait: i * 0.8, moving: false, faceX: 0, faceY: 1,
  talkIdx: 0,
}));
const npcById = Object.fromEntries(npcs.map((n) => [n.id, n]));
function speakerName(id) {
  const n = npcById[id];
  return n ? n.name + ' · ' + n.role : 'Lanternvale';
}
const boats = [
  { x: 240, y: 1780, color: '#c94f4f', phase: 0, big: true },
  { x: 160, y: 1560, color: '#3f7f8c', phase: 2.1 },
  { x: 250, y: 1980, color: '#e0a83c', phase: 4.2 },
];
const lanterns = LANTERNS.map(([x, y]) => ({ x, y, taken: false }));
let coins = 0, lanternCount = 0, deliveries = 0;
// v13 P0 state: free side errands, festival prep, shop, shortcuts,
// seventh parcel. Main quest order stays locked (hao's call).
const sideState = {}; // id -> 'pickup'|'deliver'|'done'
const prep = Object.fromEntries(PREP_GROUPS.map((gr) => [gr.id, 0]));
const shortcuts = { ferry: false, minecart: false, zipline: false };
const owned = { boots: false, charm: false };
let teaUntil = -1, menu = null; // 'board'|'prep'|'shop'
let seventh = 'sealed in your satchel'; let wish = null;
let questIdx = 0, questStage = 'pickup'; // pickup -> deliver -> (next)
let festival = false;
let festivalAt = -1e9; // time the finale lit, for the festival card
let dialogue = null; // {name, text, until}
let toast = null;
let showMap = false, started = false;
let overlayOn = true; // presentation overlay switch (O key / ?overlay=0)
let actCard = null; // {act, since} brief act title card, display only
let dayT = 0.32; // 0..1 across a full day; start mid-morning
let raining = false;
let time = 0;
let walkTarget = null;
const particles = [];
const ambient = []; // drifting petals / spray / pollen / fireflies, per zone
// Light combat: a handful of wild monsters haunt the grove and the mine
// scree — teal/violet slimes and a mushroom in the grove, amber slimes
// and a lantern bat at the mine. They wander, hop after the courier up
// close, and pop into coins (sometimes a paper lantern). The delivery
// route never requires a fight. `kind` picks the painted sprite; the
// colours are the hand-drawn fallback jelly.
const slimes = [
  { x: 1330, y: 2220, homeX: 1330, homeY: 2220, hp: 30, maxHp: 30, kind: 'slime-teal', color: '#4fb3a9', dark: '#38857e', phase: 0.4 },
  { x: 1680, y: 2280, homeX: 1680, homeY: 2280, hp: 30, maxHp: 30, kind: 'mushroom', color: '#c94f4f', dark: '#9c3838', phase: 2.2 },
  { x: 1410, y: 1960, homeX: 1410, homeY: 1960, hp: 42, maxHp: 42, kind: 'slime-violet', color: '#9a6fd9', dark: '#7450b3', phase: 4.1 },
  { x: 2720, y: 700, homeX: 2720, homeY: 700, hp: 30, maxHp: 30, kind: 'slime-amber', color: '#e08a4c', dark: '#b96a34', phase: 1.3 },
  { x: 3060, y: 760, homeX: 3060, homeY: 760, hp: 42, maxHp: 42, kind: 'bat', color: '#6a6f8c', dark: '#4a4e66', phase: 3.4 },
  { x: 2620, y: 380, homeX: 2620, homeY: 380, hp: 30, maxHp: 30, kind: 'slime-violet', color: '#9a6fd9', dark: '#7450b3', phase: 5.2 },
].map((s) => ({ ...s, vx: 0, vy: 0, faceX: 0, faceY: 1, flash: 0, wait: Math.random() * 2, tx: s.x, ty: s.y, dead: false, respawn: 0 }));
const drops = []; // {x,y,kind:'coin'|'lantern',value,phase}
const floaters = []; // damage / reward numbers rising off a hit
let swingT = -1; // 0..1 while the sword is mid-swing, -1 idle
let swingCooldown = 0;
let slimesPopped = 0;
let currentZone = null;
let banner = null; // {zone, since} region name banner on zone entry
const keys = new Set();

// Screenshot staging: ?shot=title|market|harbor|hill|grove|combat|map
// places the courier mid-quest so each frame shows the world, HUD, route
// and task together. `title` leaves the title screen up over the market.
const shot = params.get('shot');
if (params.get('overlay') === '0') overlayOn = false;
if (shot) {
  started = shot !== 'title';
  const stage = {
    title:  { x: 1700, y: 1330, quest: 0, stage: 'pickup', day: 0.36 },
    market: { x: 1580, y: 1350, quest: 0, stage: 'deliver', day: 0.34 },
    harbor: { x: 330, y: 1550, quest: 1, stage: 'pickup', day: 0.42 },
    hill:   { x: 2180, y: 880,  quest: 4, stage: 'deliver', day: 0.72 },
    grove:  { x: 1500, y: 2060, quest: 5, stage: 'pickup',  day: 0.78 },
    combat: { x: 2580, y: 820, quest: 3, stage: 'pickup', day: 0.4 },
    map:    { x: 1700, y: 1250, quest: 2, stage: 'deliver', day: 0.36, map: true },
    p0:     { x: 1660, y: 1460, quest: 2, stage: 'pickup', day: 0.62 },
    board:  { x: 1588, y: 1280, quest: 0, stage: 'pickup', day: 0.4 },
    shop:   { x: 1700, y: 1280, quest: 0, stage: 'pickup', day: 0.4 },
  }[shot];
  if (stage) {
    player.x = stage.x; player.y = stage.y;
    questIdx = stage.quest; questStage = stage.stage;
    dayT = stage.day; showMap = !!stage.map;
    coins = 64; lanternCount = 7; deliveries = stage.quest;
    if (shot === 'board') menu = 'board';
    if (shot === 'shop') menu = 'shop';
    if (shot === 'p0') {
      sideState.s1 = 'deliver'; sideState.s2 = 'pickup'; sideState.s4 = 'done';
      prep.light = 3; prep.food = 2; prep.stage = 1; prep.music = 1;
      shortcuts.ferry = true;
    }
    if (shot === 'harbor') { vehicle = vehicles[2]; vehicle.x = player.x; vehicle.y = player.y; }
    if (shot === 'market') { vehicle = vehicles[1]; vehicle.x = 1620; vehicle.y = 1210; }
    if (shot === 'combat') {
      // Freeze the money frame: sword mid-arc, one slime flashing with a
      // damage number over it, a second hopping in, coins on the scree.
      player.faceX = 1; player.faceY = 0.25;
      swingT = 0.62;
      const [a, b] = [slimes[3], slimes[4]];
      a.x = player.x + 92; a.y = player.y + 26; a.hp = 14; a.flash = 0.12;
      a.faceX = -1; a.faceY = 0;
      b.x = player.x + 168; b.y = player.y - 168; b.hp = 42;
      b.faceX = -0.9; b.faceY = 0.4;
      slimes[5].x = player.x - 272; slimes[5].y = player.y + 132;
      floaters.push({ x: a.x + 6, y: a.y - 92, text: '-16', c: '#fff3d6', life: 0.18, max: 1.05, big: true });
      floaters.push({ x: player.x - 60, y: player.y - 108, text: '+6 coins', c: '#ffd66e', life: 0.3, max: 1.15 });
      drops.push({ x: player.x - 88, y: player.y + 64, kind: 'coin', value: 6, phase: 1 });
      drops.push({ x: player.x + 150, y: player.y + 118, kind: 'lantern', value: 3, phase: 3 });
    }
    if (shot !== 'combat' && shot !== 'title' && shot !== 'p0') {
      const q = QUESTS[questIdx];
      dialogue = {
        avatar: questStage === 'pickup' ? q.askSpeaker : q.doneSpeaker,
        name: speakerName(questStage === 'pickup' ? q.askSpeaker : q.doneSpeaker),
        text: '"' + (questStage === 'pickup' ? q.askLines : q.doneLines).join(' ') + '"',
        until: 1e9,
      };
    }
    // Hold the region banner up in staged shots, as if just arrived.
    currentZone = zoneAt(player.x, player.y);
    if (started && shot !== 'combat' && shot !== 'p0') banner = { zone: currentZone, since: -1.1, hold: true };
  }
}

function prepDone() { return PREP_GROUPS.filter((gr) => prep[gr.id] >= gr.need).length; }
function addPrep(group, n = 1) {
  const gr = PREP_GROUPS.find((x) => x.id === group);
  if (!gr || prep[group] >= gr.need) return;
  prep[group] = Math.min(gr.need, prep[group] + n);
  if (prep[group] >= gr.need) showToast('Festival prep: ' + gr.name + ' lit! ' + prepDone() + '/' + PREP_GROUPS.length);
}
function sideTargets() {
  return SIDE_QUESTS.filter((q) => sideState[q.id] && sideState[q.id] !== 'done')
    .map((q) => ({ ...placeById[sideState[q.id] === 'pickup' ? q.from : q.to], quest: q }));
}
function near(x, y, d = 120) { return Math.hypot(x - player.x, y - player.y) < d; }

function questTarget() {
  if (questIdx >= QUESTS.length) {
    if (seventh === 'take it to Hilltop Chapel') return placeById.chapel;
    if (seventh && seventh !== 'sealed in your satchel') return placeById.market;
    return null;
  }
  const q = QUESTS[questIdx];
  return placeById[questStage === 'pickup' ? q.from : q.to];
}

function say(name, text, secs = 5.5, avatar = null) {
  dialogue = { name, text, until: time + secs, avatar };
}
function showToast(text) { toast = { text, until: time + 3.2 }; }

function burst(x, y, colors, n = 26) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 150;
    particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90,
      life: 0, max: 0.8 + Math.random() * 0.9,
      c: colors[i % colors.length], s: 2.5 + Math.random() * 3.5,
    });
  }
}

// ---------- input ----------
addEventListener('keydown', (e) => {
  initAudio();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (!started && (k === 'enter' || k === ' ')) { started = true; return; }
  if ((k === ' ' || k === 'j') && started && !showMap) swingSword();
  if (k === 'm') showMap = !showMap;
  if (k === 'r') { raining = !raining; showToast(raining ? 'Rain rolls over the vale…' : 'The rain eases off.'); }
  if (k === 'n') { dayT = 0.74; showToast('Dusk settles over Lanternvale.'); }
  if (k === 'o') { overlayOn = !overlayOn; showToast(overlayOn ? 'Overlay on (O)' : 'Overlay off (O)'); }
  if (menu && ['1', '2', '3', '4'].includes(k)) { menuChoose(Number(k) - 1); return; }
  if (menu && (k === 'escape' || k === 'e')) { menu = null; return; }
  if (seventh === 'choose your wish' && ['1', '2', '3'].includes(k)) {
    wish = SEVENTH.wishes[Number(k) - 1];
    seventh = null; festival = true; festivalAt = time; dayT = 0.79;
    say('The Seventh Parcel', '"Write yours." Your lantern rises: \u201c' + wish + '\u201d', 8);
    showToast('Festival night! Every lantern in the vale is lit.');
    return;
  }
  if ((k === '1' || k === '2') && dialogue && time < dialogue.until) {
    dialogue = { ...dialogue, until: time + 5.5,
      text: k === '1' ? '"On my way — the festival won\'t light itself!"'
        : '"Tell me more when the lanterns are lit, courier."' };
  }
  if (k === 'e') interact();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => {
  initAudio();
  if (!started) { started = true; return; }
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * (VW / r.width);
  const my = (e.clientY - r.top) * (VH / r.height);
  if (showMap) { showMap = false; return; }
  const cam = camera();
  walkTarget = { x: cam.x + mx / ZOOM, y: cam.y + my / ZOOM };
});

function nearest(list, maxDist, filter = () => true) {
  let best = null, bd = maxDist;
  for (const item of list) {
    if (!filter(item)) continue;
    const d = Math.hypot(item.x - player.x, item.y - player.y);
    if (d < bd) { bd = d; best = item; }
  }
  return best;
}

// One sword swing: hits every slime inside the facing arc, knocks it
// back, floats the damage number, and pops it into drops at zero hp.
function swingSword() {
  if (swingCooldown > 0 || vehicle) return;
  swingT = 0;
  swingCooldown = 0.42;
  sfx.swing();
  const face = Math.atan2(player.faceY, player.faceX);
  for (const s of slimes) {
    if (s.dead) continue;
    const dx = s.x - player.x, dy = s.y - player.y;
    const d = Math.hypot(dx, dy);
    if (d > 128) continue;
    let da = Math.atan2(dy, dx) - face;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    if (Math.abs(da) > 1.35) continue;
    const dmg = 14 + Math.floor(Math.random() * 7);
    s.hp -= dmg;
    s.flash = 0.16;
    s.vx += (dx / (d || 1)) * 340;
    s.vy += (dy / (d || 1)) * 340;
    floaters.push({
      x: s.x + (Math.random() - 0.5) * 22, y: s.y - 88,
      text: '-' + dmg, c: '#fff3d6', life: 0, max: 1.0, big: true,
    });
    burst(s.x, s.y - 26, [s.color, '#ffd66e', '#ffffff'], 14);
    if (s.hp <= 0) {
      s.dead = true;
      s.respawn = 26;
      slimesPopped++;
      sfx.pop(); setTimeout(() => sfx.coin(), 140);
      burst(s.x, s.y - 24, [s.color, s.dark, '#ffd66e', '#fff3d6'], 34);
      const coinValue = 5 + Math.floor(Math.random() * 6);
      drops.push({ x: s.x, y: s.y + 8, kind: 'coin', value: coinValue, phase: Math.random() * 6 });
      if (Math.random() < 0.4) {
        drops.push({ x: s.x + 34, y: s.y + 22, kind: 'lantern', value: 3, phase: Math.random() * 6 });
      }
      floaters.push({
        x: s.x, y: s.y - 118, text: 'POP!', c: '#ffd66e', life: 0, max: 1.15, big: true,
      });
      if (slimesPopped === 1) showToast('Monster popped! Space / J swings your sword.');
    } else {
      sfx.hit();
    }
  }
}

function menuChoose(i) {
  if (menu === 'board') {
    const q = SIDE_QUESTS[i];
    if (!q || sideState[q.id]) { showToast(q && sideState[q.id] === 'done' ? 'Already done.' : 'Already on your list.'); return; }
    sideState[q.id] = 'pickup'; sfx.pickup();
    showToast('Errand accepted: ' + q.title + ' — pick up at ' + placeById[q.from].name);
    menu = null;
  } else if (menu === 'shop') {
    const it = SHOP_ITEMS[i];
    if (!it) return;
    if (owned[it.id]) { showToast('Already yours.'); return; }
    if (it.currency === 'coins' && coins < it.cost) { showToast('Not enough coins.'); return; }
    if (it.currency === 'lanterns' && lanternCount < it.cost) { showToast('Not enough lanterns.'); return; }
    if (it.currency === 'coins') coins -= it.cost; else lanternCount -= it.cost;
    if (it.id === 'roll') player.stamina = 1;
    if (it.id === 'tea') teaUntil = time + 60;
    if (it.id === 'boots' || it.id === 'charm') owned[it.id] = true;
    sfx.coin(); showToast(it.name + ' — ' + it.desc);
  }
}

function interact() {
  if (menu) { menu = null; return; }
  if (!started) { started = true; return; }
  // Boards/stall first when standing right at them (they sit inside
  // the market quest radius).
  if (near(BOARD.x, BOARD.y, 78)) { menu = 'board'; sfx.talk(); return; }
  if (near(PREP_BOARD.x, PREP_BOARD.y, 78)) { menu = 'prep'; sfx.talk(); return; }
  if (near(SHOP.x, SHOP.y - 46, 78)) { menu = 'shop'; sfx.talk(); return; }
  // Main quest pickup / delivery (order-locked chain)
  const target = questTarget();
  if (questIdx < QUESTS.length && target && Math.hypot(target.x - player.x, target.y - player.y) < 190) {
    const q = QUESTS[questIdx];
    if (questStage === 'pickup') {
      questStage = 'deliver';
      sfx.pickup();
      say(speakerName(q.askSpeaker) + ' — picked up ' + q.item,
        '"' + q.askLines.join(' ') + '"', 5.5, q.askSpeaker);
      burst(player.x, player.y - 40, ['#f6c453', '#fff3d6'], 16);
      return;
    }
    coins += q.pay; deliveries++; addPrep(['food', 'light', 'food', 'stage', 'music', 'sky'][questIdx] || 'light');
    sfx.deliver(); setTimeout(() => sfx.coin(), 260);
    burst(target.x, target.y - 60, ['#f6c453', '#e2574c', '#7a9a4d', '#3f7f8c'], 42);
    say(speakerName(q.doneSpeaker) + ' — ' + q.title + ' delivered! +' + q.pay + ' coins',
      '"' + q.doneLines.join(' ') + '"', 7, q.doneSpeaker);
    questIdx++; questStage = 'pickup';
    if (questIdx === 2 || questIdx === 4) {
      const act = actFor(questIdx, false);
      setTimeout(() => { actCard = { act, since: time }; }, 2400);
    }
    if (questIdx >= QUESTS.length) {
      seventh = 'take it to Hilltop Chapel';
      setTimeout(() => say('The Seventh Parcel', '"' + SEVENTH.hook + '" Sister Wren is waiting at the chapel.', 8), 2600);
      showToast('The seventh parcel stirs in your satchel…');
    }
    return;
  }
  // Seventh parcel: after six deliveries, chapel then market wish.
  if (seventh === 'take it to Hilltop Chapel' && near(placeById.chapel.x, placeById.chapel.y, 190)) {
    seventh = 'bring the blank lantern to the market';
    say('Sister Wren · Hilltop Chapel', '"' + SEVENTH.chapel + '"', 8, 'wren');
    burst(player.x, player.y - 50, ['#ffd66e', '#fff3d6'], 30);
    return;
  }
  if (seventh === 'bring the blank lantern to the market' && near(placeById.market.x, placeById.market.y, 190)) {
    seventh = 'choose your wish';
    say('The Seventh Parcel', 'Write your wish:  1 Stay.   2 Go and see.   3 Come back.', 12);
    return;
  }
  // Side errands: pickup / deliver at their places, any order.
  for (const t of sideTargets()) {
    if (!near(t.x, t.y, 190)) continue;
    const q = t.quest;
    if (sideState[q.id] === 'pickup') {
      sideState[q.id] = 'deliver'; sfx.pickup();
      say(q.title, '"' + q.ask + '" Carry ' + q.item + ' to ' + placeById[q.to].name + '.', 6, q.giver);
    } else {
      sideState[q.id] = 'done'; coins += q.pay;
      sfx.deliver(); setTimeout(() => sfx.coin(), 220);
      burst(t.x, t.y - 50, ['#57b6cf', '#ffd66e', '#fff3d6'], 34);
      say(q.title + ' done! +' + q.pay + ' coins', '"' + q.done + '"', 7, q.giver);
      if (q.material && MATERIAL_GROUP[q.material]) addPrep(MATERIAL_GROUP[q.material]);
      if (q.unlocks && !shortcuts[q.unlocks]) {
        shortcuts[q.unlocks] = true;
        const sc = SHORTCUTS.find((x) => x.id === q.unlocks);
        setTimeout(() => showToast('Shortcut open: ' + sc.name + ' ⇄'), 900);
      }
    }
    return;
  }
  // Boards + stall menus
  if (near(BOARD.x, BOARD.y, 130)) { menu = 'board'; sfx.talk(); return; }
  if (near(PREP_BOARD.x, PREP_BOARD.y, 130)) { menu = 'prep'; sfx.talk(); return; }
  if (near(SHOP.x, SHOP.y - 46, 130)) { menu = 'shop'; sfx.talk(); return; }
  // Shortcuts: teleport between ends; zipline rigs for coins.
  for (const sc of SHORTCUTS) {
    for (const [from, to] of [[sc.a, sc.b], [sc.b, sc.a]]) {
      if (!near(from.x, from.y, 110)) continue;
      if (!shortcuts[sc.id]) {
        if (sc.cost && coins >= sc.cost) {
          coins -= sc.cost; shortcuts[sc.id] = true;
          showToast(sc.name + ' rigged for ' + sc.cost + ' coins!');
        } else { showToast(sc.name + ' locked — ' + sc.hint); return; }
      }
      player.x = to.x; player.y = to.y + 30;
      if (vehicle) { vehicle.x = player.x; vehicle.y = player.y; }
      walkTarget = null; sfx.mount();
      burst(player.x, player.y - 40, ['#7ac74f', '#ffd66e'], 26);
      showToast(sc.name + ' → ' + to.label);
      return;
    }
  }
  // Mount / dismount
  if (vehicle) {
    player.x = vehicle.x + 34; player.y = vehicle.y + 10;
    vehicle = null; sfx.mount();
    showToast('On foot again.');
    return;
  }
  const v = nearest(vehicles, 95);
  if (v) {
    vehicle = v; sfx.mount();
    showToast('Riding the ' + v.name + ' — E to hop off.');
    return;
  }
  // Talk
  const npc = nearest(npcs, 105);
  if (npc) {
    sfx.talk();
    npc.faceX = Math.sign(player.x - npc.x); npc.faceY = 0.4;
    // Three lines each; talking again cycles to the next.
    say(npc.name + ' · ' + npc.role, '"' + npc.lines[npc.talkIdx % npc.lines.length] + '"', 5.5, npc.id);
    npc.talkIdx++;
  }
}

// ---------- simulation ----------
function camera() {
  if (!started) {
    // Title backdrop: the living market, drifting in a slow ellipse so
    // stalls, fountain and lantern light slide behind the lettering.
    const cx = 1700 + Math.sin(time * 0.07) * 300;
    const cy = 1240 + Math.cos(time * 0.052) * 130;
    return {
      x: Math.max(0, Math.min(WORLD.w - VIEW_W, cx - VIEW_W / 2)),
      y: Math.max(0, Math.min(WORLD.h - VIEW_H, cy - VIEW_H / 2)),
    };
  }
  return {
    x: Math.max(0, Math.min(WORLD.w - VIEW_W, player.x - VIEW_W / 2)),
    y: Math.max(0, Math.min(WORLD.h - VIEW_H, player.y - VIEW_H / 2)),
  };
}

function collide(nx, ny) {
  // Buildings and the sea block movement; roads and meadows are free.
  if (nx < 395 && ny > 60) return true; // shoreline
  for (const b of BUILDINGS) {
    if (Math.abs(nx - b.x) < b.w / 2 + 12 && Math.abs(ny - b.y) < b.h / 2 + 8) return true;
  }
  return false;
}

function update(dt) {
  time += dt;
  if (!shot) dayT = (dayT + dt / 240) % 1; // a full day every 4 minutes

  // Region banner: entering a new zone raises its name, open-world style.
  const zone = zoneAt(player.x, player.y);
  if (started && zone !== currentZone) {
    currentZone = zone;
    banner = { zone, since: time, hold: false };
  }

  // Ambient drift follows the zone the camera is in: blossom petals over
  // the market, sea spray on the coast, golden pollen over the fields,
  // fireflies in the grove (brighter after dusk).
  const cam = camera();
  if (ambient.length < 58 && Math.random() < dt * 13) {
    const kind = zone.particle;
    ambient.push({
      kind,
      x: cam.x + Math.random() * VIEW_W, y: cam.y - 20 + Math.random() * 120,
      vx: 14 + Math.random() * 26, vy: 16 + Math.random() * 30,
      life: 0, max: 5 + Math.random() * 5, seed: Math.random() * 9,
      s: kind === 'petal' ? 3.4 + Math.random() * 2.6 : 1.8 + Math.random() * 2.2,
    });
  }
  for (let i = ambient.length - 1; i >= 0; i--) {
    const p = ambient[i];
    p.life += dt;
    p.x += (p.vx + Math.sin(time * 1.6 + p.seed) * 22) * dt;
    p.y += p.vy * dt + Math.cos(time * 1.3 + p.seed) * 9 * dt;
    if (p.y > cam.y + VIEW_H + 30 || p.x > cam.x + VIEW_W + 40) ambient.splice(i, 1);
  }

  // NPC wandering
  for (const n of npcs) {
    n.wait -= dt;
    const dx = n.tx - n.x, dy = n.ty - n.y;
    const d = Math.hypot(dx, dy);
    if (d < 8) {
      n.moving = false;
      if (n.wait <= 0) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * n.r;
        n.tx = n.x + Math.cos(a) * r * 0.6 + (NPCS[npcs.indexOf(n)].x - n.x) * 0.4;
        n.ty = n.y + Math.sin(a) * r * 0.6 + (NPCS[npcs.indexOf(n)].y - n.y) * 0.4;
        n.wait = 1.5 + Math.random() * 3.5;
      }
    } else {
      n.moving = true;
      n.x += (dx / d) * 52 * dt; n.y += (dy / d) * 52 * dt;
      n.faceX = dx / d; n.faceY = dy / d;
    }
  }

  if (!started || showMap) return;

  // Player movement
  let mx = 0, my = 0;
  if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
  if (keys.has('d') || keys.has('arrowright')) mx += 1;
  if (keys.has('w') || keys.has('arrowup')) my -= 1;
  if (keys.has('s') || keys.has('arrowdown')) my += 1;
  if ((mx || my) && walkTarget) walkTarget = null;
  if (!mx && !my && walkTarget) {
    const dx = walkTarget.x - player.x, dy = walkTarget.y - player.y;
    if (Math.hypot(dx, dy) < 14) walkTarget = null;
    else { mx = dx; my = dy; }
  }
  const len = Math.hypot(mx, my);
  player.moving = len > 0;
  if (len > 0) {
    mx /= len; my /= len;
    const running = (keys.has('shift')) && !vehicle && player.stamina > 0.02;
    let speed = vehicle ? vehicle.speed : running ? 300 : 185;
    if (!vehicle && owned.boots) speed *= 1.15;
    if (time < teaUntil) speed *= 1.18;
    if (raining && !vehicle) speed *= 0.92;
    player.stamina = Math.max(0, Math.min(1,
      player.stamina + (running ? -dt * 0.32 : dt * 0.22)));
    const nx = player.x + mx * speed * dt;
    const ny = player.y + my * speed * dt;
    if (!collide(nx, player.y)) player.x = Math.max(30, Math.min(WORLD.w - 30, nx));
    if (!collide(player.x, ny)) player.y = Math.max(40, Math.min(WORLD.h - 30, ny));
    player.faceX = mx; player.faceY = my;
    if (vehicle) {
      vehicle.x = player.x; vehicle.y = player.y;
      vehicle.angle = Math.atan2(my, mx);
    }
    if (Math.random() < dt * (vehicle ? 14 : 5)) {
      particles.push({
        x: player.x - mx * 16, y: player.y + 14,
        vx: -mx * 24 + (Math.random() - 0.5) * 18, vy: -14 - Math.random() * 16,
        life: 0, max: 0.55, c: 'rgba(220,200,160,.8)', s: 3 + Math.random() * 3,
      });
    }
  } else {
    player.stamina = Math.min(1, player.stamina + dt * 0.25);
  }

  // Lantern pickups
  for (const l of lanterns) {
    if (!l.taken && Math.hypot(l.x - player.x, l.y - player.y) < 46) {
      l.taken = true; lanternCount++; coins += 3; addPrep('light');
      sfx.bell();
      burst(l.x, l.y - 30, ['#ffd66e', '#fff3d6', '#f6a83c'], 22);
      showToast('Paper lantern found! ' + lanternCount + ' / ' + lanterns.length + '  (+3 coins)');
    }
  }

  // --- light combat upkeep ---
  if (swingCooldown > 0) swingCooldown -= dt;
  if (swingT >= 0 && shot !== 'combat') {
    swingT += dt / 0.26;
    if (swingT >= 1) swingT = -1;
  }
  if (shot !== 'combat') {
    for (const s of slimes) {
      if (s.flash > 0) s.flash -= dt;
      if (s.dead) {
        s.respawn -= dt;
        if (s.respawn <= 0) {
          s.dead = false; s.hp = s.maxHp;
          s.x = s.homeX; s.y = s.homeY; s.vx = 0; s.vy = 0;
        }
        continue;
      }
      const dx = player.x - s.x, dy = player.y - s.y;
      const d = Math.hypot(dx, dy);
      let mx2 = 0, my2 = 0, speed = 0;
      if (d < 300 && !vehicle) {
        // Hop after the courier, but stop at a polite jelly distance —
        // slimes are a nuisance to pop, never a threat to the route.
        if (d > 74) { mx2 = dx / d; my2 = dy / d; speed = 96; }
        s.faceX = dx / (d || 1); s.faceY = dy / (d || 1);
      } else {
        s.wait -= dt;
        const tx = s.tx - s.x, ty = s.ty - s.y, td = Math.hypot(tx, ty);
        if (td < 10) {
          if (s.wait <= 0) {
            const a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 170;
            s.tx = s.homeX + Math.cos(a) * r;
            s.ty = s.homeY + Math.sin(a) * r * 0.7;
            s.wait = 1 + Math.random() * 2.6;
          }
        } else { mx2 = tx / td; my2 = ty / td; speed = 44; s.faceX = mx2; s.faceY = my2; }
      }
      s.x += (mx2 * speed + s.vx) * dt;
      s.y += (my2 * speed + s.vy) * dt;
      s.vx *= Math.pow(0.0018, dt); // knockback decays fast
      s.vy *= Math.pow(0.0018, dt);
      s.x = Math.max(420, Math.min(WORLD.w - 40, s.x));
      s.y = Math.max(60, Math.min(WORLD.h - 40, s.y));
    }
  }
  // Drops bob until collected; coins and lanterns both feed the wallet.
  for (let i = drops.length - 1; i >= 0; i--) {
    const dr = drops[i];
    if (Math.hypot(dr.x - player.x, dr.y - player.y) < 52 && shot !== 'combat') {
      coins += dr.value;
      if (dr.kind === 'lantern') lanternCount = Math.min(lanterns.length, lanternCount + 1);
      sfx.coin();
      floaters.push({
        x: player.x, y: player.y - 96,
        text: '+' + dr.value + ' coins', c: '#ffd66e', life: 0, max: 1.1,
      });
      burst(dr.x, dr.y - 18, ['#ffd66e', '#fff3d6'], 12);
      drops.splice(i, 1);
    }
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    if (shot !== 'combat') f.life += dt;
    if (f.life > f.max) floaters.splice(i, 1);
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt;
    if (p.life > p.max) particles.splice(i, 1);
  }
}

// ---------- drawing ----------
function nightAmount() {
  // 0 at midday, 1 deep night; smooth dusk around dayT 0.72-0.86
  const t = dayT;
  if (t < 0.62) return 0;
  if (t < 0.8) return (t - 0.62) / 0.18;
  if (t < 0.95) return 1;
  return 1 - (t - 0.95) / 0.05;
}

// A vertical pillar of light over a place, drawn in screen space after the
// day/night tint so it stays readable at dusk. The quest target gets the
// tall golden column; every other landmark keeps a faint one, so at least
// one vertical anchor sells the scale of the vale in any frame.
function drawBeacon(sx, sy, strong) {
  const h = strong ? 980 : 380;
  const w = strong ? 38 : 15;
  const pulse = 0.85 + Math.sin(time * 2.6 + sx * 0.01) * 0.15;
  const grad = g.createLinearGradient(0, sy - h, 0, sy);
  const a = (strong ? 0.62 : 0.18) * pulse;
  grad.addColorStop(0, 'rgba(255,214,110,0)');
  grad.addColorStop(0.45, `rgba(255,214,110,${a * 0.7})`);
  grad.addColorStop(1, `rgba(255,226,150,${a})`);
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(sx - w, sy);
  g.lineTo(sx - w * 0.32, sy - h);
  g.lineTo(sx + w * 0.32, sy - h);
  g.lineTo(sx + w, sy);
  g.closePath(); g.fill();
  // bright core
  const core = g.createLinearGradient(0, sy - h, 0, sy);
  core.addColorStop(0, 'rgba(255,246,210,0)');
  core.addColorStop(1, `rgba(255,246,210,${a * 0.9})`);
  g.fillStyle = core;
  g.fillRect(sx - (strong ? 5 : 2.6), sy - h, strong ? 10 : 5.2, h);
  // rising sparkles inside the column
  g.fillStyle = 'rgba(255,240,190,.95)';
  const n = strong ? 16 : 6;
  for (let i = 0; i < n; i++) {
    const ph = (time * 0.24 + i / n + (sx % 13) / 13) % 1;
    const px = sx + Math.sin(ph * 11 + i * 2.1) * w * 0.55 * (1 - ph * 0.6);
    g.globalAlpha = (1 - ph) * (strong ? 0.95 : 0.6);
    g.beginPath(); g.arc(px, sy - ph * h * 0.92, strong ? 3.4 : 2.2, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  // ground ring
  g.strokeStyle = `rgba(255,214,110,${strong ? 0.7 : 0.4})`;
  g.lineWidth = strong ? 3.6 : 2.4;
  const rr = (strong ? 46 : 34) * (1 + Math.sin(time * 3) * 0.08);
  g.beginPath(); g.ellipse(sx, sy, rr, rr * 0.42, 0, 0, 7); g.stroke();
}

function drawBeacons(cam) {
  if (!started) return;
  const target = questTarget();
  // Faint pillars only over true landmarks, so the skyline stays clean.
  const landmarks = new Set(['lighthouse', 'windmill', 'chapel', 'mine', 'grove', 'harbor', 'farm']);
  for (const p of PLACES) {
    if (!landmarks.has(p.id)) continue;
    const sx = (p.x - cam.x) * ZOOM, sy = (p.y - cam.y) * ZOOM;
    if (sx < -80 || sx > VW + 80 || sy < -60 || sy > VH + 160) continue;
    if (target && p.id === target.id) continue; // strong one drawn last
    drawBeacon(sx, sy, false);
  }
  if (target) {
    const sx = (target.x - cam.x) * ZOOM, sy = (target.y - cam.y) * ZOOM;
    if (sx > -90 && sx < VW + 90 && sy > -80 && sy < VH + 180) {
      drawBeacon(sx, sy, true);
    } else {
      // Off-screen objective: edge arrow with distance, so the goal is
      // never lost even when its pillar is beyond the horizon.
      const dx = target.x - player.x, dy = target.y - player.y;
      const dist = Math.round(Math.hypot(dx, dy) / 10);
      const ang = Math.atan2(dy, dx);
      const ex = Math.max(56, Math.min(VW - 56, VW / 2 + Math.cos(ang) * (VW / 2 - 70)));
      const ey = Math.max(215, Math.min(VH - 170, VH / 2 + Math.sin(ang) * (VH / 2 - 110)));
      g.save();
      g.translate(ex, ey); g.rotate(ang);
      g.fillStyle = '#ffd66e';
      g.beginPath();
      g.moveTo(22, 0); g.lineTo(-12, -14); g.lineTo(-5, 0); g.lineTo(-12, 14);
      g.closePath(); g.fill();
      g.strokeStyle = '#8a5a1e'; g.lineWidth = 2.6; g.stroke();
      g.restore();
      g.font = '700 12.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif'; g.textAlign = 'center';
      const labelText = target.name + ' · ' + dist + ' m';
      const tw = g.measureText(labelText).width + 24;
      panel(ex - tw / 2, ey + 20, tw, 30, 0.85);
      g.fillStyle = '#ffe9bd';
      g.fillText(labelText, ex, ey + 41);
    }
  }
}

function drawAmbient(cam, night) {
  for (const p of ambient) {
    const sx = (p.x - cam.x) * ZOOM, sy = (p.y - cam.y) * ZOOM;
    const fade = Math.min(1, p.life / 1.2, (p.max - p.life) / 1.2);
    if (p.kind === 'petal') {
      g.save();
      g.translate(sx, sy); g.rotate(time * 1.8 + p.seed);
      g.fillStyle = `rgba(246,183,199,${0.9 * fade})`;
      g.beginPath(); g.ellipse(0, 0, p.s, p.s * 0.55, 0, 0, 7); g.fill();
      g.restore();
    } else if (p.kind === 'firefly') {
      const tw = 0.3 + 0.7 * Math.abs(Math.sin(time * 2.6 + p.seed * 3));
      const glow = g.createRadialGradient(sx, sy, 0, sx, sy, 15);
      glow.addColorStop(0, `rgba(255,238,150,${(0.35 + night * 0.6) * tw * fade})`);
      glow.addColorStop(1, 'rgba(255,238,150,0)');
      g.fillStyle = glow;
      g.beginPath(); g.arc(sx, sy, 15, 0, 7); g.fill();
      g.fillStyle = `rgba(255,244,180,${tw * fade})`;
      g.beginPath(); g.arc(sx, sy, 2.4, 0, 7); g.fill();
    } else if (p.kind === 'spray') {
      g.fillStyle = `rgba(220,245,252,${0.75 * fade})`;
      g.beginPath(); g.arc(sx, sy, p.s * 0.8, 0, 7); g.fill();
    } else { // pollen
      g.fillStyle = `rgba(255,224,130,${0.8 * fade})`;
      g.beginPath(); g.arc(sx, sy, p.s * 0.75, 0, 7); g.fill();
    }
  }
}

let lastCam = { x: 0, y: 0 };
function drawWorld() {
  const cam = camera();
  lastCam = cam;
  const night = nightAmount();
  // Screen-space context so world labels can dodge the HUD (v4). On the
  // title screen every world label hides behind the lettering.
  const view = {
    camX: cam.x, camY: cam.y, zoom: ZOOM, hide: !started,
    banner: !!(banner && started && !showMap),
    dialogue: !!(dialogue && time < dialogue.until),
  };
  g.drawImage(terrain, cam.x * 0.5, cam.y * 0.5, VIEW_W * 0.5, VIEW_H * 0.5, 0, 0, VW, VH);

  g.save();
  g.scale(ZOOM, ZOOM);
  g.translate(-cam.x, -cam.y);

  // Route guide (v4): a bold golden dashed route from courier to quest
  // target — dark underlay so it reads over pale roads, bright dashes on
  // top, and chevrons marching along it so direction is unmistakable in
  // a single screenshot frame.
  const target = questTarget();
  if (target && started) {
    const p0 = { x: player.x, y: player.y - 6 };
    const p1 = { x: (player.x + target.x) / 2, y: (player.y + target.y) / 2 - 90 };
    const p2 = { x: target.x, y: target.y - 10 };
    const routePath = () => {
      g.beginPath();
      g.moveTo(p0.x, p0.y);
      g.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
    };
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(74,44,10,.72)';
    g.lineWidth = 11; g.setLineDash([2, 26]); g.lineDashOffset = -time * 52;
    routePath(); g.stroke();
    g.strokeStyle = '#ffd66e';
    g.lineWidth = 6.5;
    routePath(); g.stroke();
    g.setLineDash([]);
    // chevrons along the curve, pointing at the target
    const routeLen = Math.hypot(p2.x - p0.x, p2.y - p0.y);
    const chevrons = Math.max(1, Math.floor(routeLen / 150));
    for (let i = 1; i <= chevrons; i++) {
      const t = (i / (chevrons + 1) + (time * 0.045) % (1 / (chevrons + 1))) % 1;
      const qx = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x;
      const qy = (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y;
      const tx = 2 * (1 - t) * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
      const ty = 2 * (1 - t) * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
      const ang = Math.atan2(ty, tx);
      g.save();
      g.translate(qx, qy); g.rotate(ang);
      g.fillStyle = '#ffd66e';
      g.strokeStyle = 'rgba(74,44,10,.85)'; g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(17, 0); g.lineTo(-9, -12); g.lineTo(-3, 0); g.lineTo(-9, 12);
      g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    // pulsing beacon over the target
    const pulse = 1 + Math.sin(time * 4) * 0.16;
    g.fillStyle = 'rgba(255,214,110,.30)';
    g.beginPath(); g.ellipse(target.x, target.y, 74 * pulse, 40 * pulse, 0, 0, 7); g.fill();
    g.fillStyle = '#ffd66e';
    g.beginPath();
    g.moveTo(target.x, target.y - 118 + Math.sin(time * 3.2) * 7);
    g.lineTo(target.x - 15, target.y - 148 + Math.sin(time * 3.2) * 7);
    g.lineTo(target.x + 15, target.y - 148 + Math.sin(time * 3.2) * 7);
    g.closePath(); g.fill();
    g.strokeStyle = '#8a5a1e'; g.lineWidth = 2.4; g.stroke();
    label(g, target.name, target.x, target.y - 168 + Math.sin(time * 3.2) * 7, view);
  }

  if (started) drawP0World(g, { time, prepDone: prepDone(), shortcuts, view,
    sideTargets: sideTargets().map((t) => ({ x: t.x, y: t.y, name: t.quest.title })) }, label);
  for (const b of boats) drawBoat(g, b, time);

  // Y-sorted drawables
  const drawables = [];
  // Harbor dressing groups join the y-sort with everything else.
  drawables.push({ y: 1560, fn: () => drawHarborProps(g, time, 'pier') });
  drawables.push({ y: 1670, fn: () => drawHarborProps(g, time, 'shore') });
  drawables.push({ y: 1910, fn: () => drawHarborProps(g, time, 'dock') });
  for (const t of TREES) {
    if (t.x > cam.x - 140 && t.x < cam.x + VIEW_W + 140 && t.y > cam.y - 160 && t.y < cam.y + VIEW_H + 140) {
      drawables.push({ y: t.y, fn: () => drawTree(g, t, time) });
    }
  }
  drawables.push({ y: 2160, fn: () => drawGiantTree(g, 1360, 2160, time) });
  for (const b of BUILDINGS) drawables.push({ y: b.y + b.h / 2, fn: () => drawBuilding(g, b, time, night, { ...view, hide: true }) });
  for (const s of STALLS) drawables.push({ y: s.y + 34, fn: () => drawStall(g, s, time) });
  // Scene dressing (v11): lamps, fences, flower beds, bunting, dock
  // posts, signposts — y-sorted and culled like the trees.
  for (const d of DECOR) {
    const dy = d.kind === 'fence' || d.kind === 'bunting' ? Math.max(d.y, d.y2) : d.y;
    if (d.x > cam.x - 480 && d.x < cam.x + VIEW_W + 480 && dy > cam.y - 220 && dy < cam.y + VIEW_H + 220) {
      drawables.push({ y: dy, fn: () => drawDecorItem(g, d, time, night) });
    }
  }
  drawables.push({ y: 1290, fn: () => drawFountain(g, 1700, 1250, time) });
  drawables.push({ y: placeById.lighthouse.y + 30, fn: () => drawLighthouse(g, placeById.lighthouse.x, placeById.lighthouse.y, time, night, { ...view, hide: true }) });
  drawables.push({ y: placeById.windmill.y + 10, fn: () => drawWindmill(g, placeById.windmill.x, placeById.windmill.y, time, { ...view, hide: true }) });
  drawables.push({ y: placeById.mine.y + 60, fn: () => drawMine(g, placeById.mine.x, placeById.mine.y, time, { ...view, hide: true }) });
  for (const v of vehicles) {
    if (v !== vehicle) drawables.push({ y: v.y + 16, fn: () => drawVehicle(g, v, time) });
  }
  for (const n of npcs) {
    drawables.push({
      y: n.y + 14,
      fn: () => drawPerson(g, n, time, {
        name: Math.hypot(n.x - player.x, n.y - player.y) < 330 ? n.name : null,
        view, sprite: 'villager',
      }),
    });
  }
  // Collectible lanterns float and glow
  for (const l of lanterns) {
    if (l.taken) continue;
    drawables.push({
      y: l.y + 10,
      fn: () => {
        const bobY = Math.sin(time * 2.2 + l.x * 0.02) * 6;
        if (drawLanternSprite(g, l.x, l.y - 34 + bobY, 48)) return;
        const glow = g.createRadialGradient(l.x, l.y - 34 + bobY, 2, l.x, l.y - 34 + bobY, 52);
        glow.addColorStop(0, 'rgba(255,214,110,.85)');
        glow.addColorStop(1, 'rgba(255,214,110,0)');
        g.fillStyle = glow;
        g.beginPath(); g.arc(l.x, l.y - 34 + bobY, 52, 0, 7); g.fill();
        g.fillStyle = '#f6a83c';
        g.beginPath(); g.ellipse(l.x, l.y - 34 + bobY, 15, 19, 0, 0, 7); g.fill();
        g.strokeStyle = '#b5542f'; g.lineWidth = 2.2;
        for (const dx of [-8, 0, 8]) {
          g.beginPath();
          g.moveTo(l.x + dx, l.y - 52 + bobY);
          g.quadraticCurveTo(l.x + dx * 1.7, l.y - 34 + bobY, l.x + dx, l.y - 16 + bobY);
          g.stroke();
        }
        g.fillStyle = '#8a5a1e'; g.fillRect(l.x - 7, l.y - 56 + bobY, 14, 6);
      },
    });
  }
  // Wild slimes (grove + mine scree) and their drops
  for (const s of slimes) {
    if (s.dead) continue;
    if (s.x < cam.x - 120 || s.x > cam.x + VIEW_W + 120 || s.y < cam.y - 140 || s.y > cam.y + VIEW_H + 120) continue;
    drawables.push({ y: s.y + 15, fn: () => drawSlime(g, s, time) });
  }
  for (const dr of drops) {
    drawables.push({
      y: dr.y + 8,
      fn: () => {
        const bobY = Math.sin(time * 3 + dr.phase) * 5;
        const glow = g.createRadialGradient(dr.x, dr.y - 16 + bobY, 2, dr.x, dr.y - 16 + bobY, 40);
        glow.addColorStop(0, 'rgba(255,214,110,.8)');
        glow.addColorStop(1, 'rgba(255,214,110,0)');
        g.fillStyle = glow;
        g.beginPath(); g.arc(dr.x, dr.y - 16 + bobY, 40, 0, 7); g.fill();
        if (dr.kind === 'coin') {
          g.fillStyle = '#f6c453';
          g.beginPath(); g.arc(dr.x, dr.y - 16 + bobY, 13, 0, 7); g.fill();
          g.strokeStyle = '#b57f1e'; g.lineWidth = 3; g.stroke();
          g.fillStyle = '#b57f1e';
          g.font = '600 15px "Lantern Serif",Georgia,"Times New Roman",serif'; g.textAlign = 'center';
          g.fillText('◉', dr.x, dr.y - 10 + bobY);
        } else if (drawLanternSprite(g, dr.x, dr.y - 18 + bobY, 38)) {
          // spr-lantern drop, glow included
        } else {
          g.fillStyle = '#f6a83c';
          g.beginPath(); g.ellipse(dr.x, dr.y - 18 + bobY, 12, 15, 0, 0, 7); g.fill();
          g.strokeStyle = '#b5542f'; g.lineWidth = 2;
          g.beginPath(); g.moveTo(dr.x, dr.y - 33 + bobY); g.lineTo(dr.x, dr.y - 3 + bobY); g.stroke();
          g.fillStyle = '#8a5a1e'; g.fillRect(dr.x - 6, dr.y - 37 + bobY, 12, 5);
        }
      },
    });
  }
  // Player (+ mounted vehicle under them)
  drawables.push({
    y: player.y + 16,
    fn: () => {
      // Hero pop: warm lantern halo + ground ring, never camouflaged.
      const haloR = owned.charm ? 150 : 96;
      const halo = g.createRadialGradient(player.x, player.y - 26, 4, player.x, player.y - 26, haloR);
      halo.addColorStop(0, `rgba(255,214,110,${0.34 + night * 0.3})`);
      halo.addColorStop(1, 'rgba(255,214,110,0)');
      g.fillStyle = halo;
      g.beginPath(); g.arc(player.x, player.y - 26, haloR, 0, 7); g.fill();
      // Player marker (v4): double gold ring at the feet, a chevron on
      // the facing edge, and a bobbing diamond overhead — the courier
      // can never be mistaken for an NPC, even at thumbnail size.
      const ringR = 27 + Math.sin(time * 3.4) * 2.6;
      g.strokeStyle = 'rgba(74,44,10,.65)'; g.lineWidth = 6.4;
      g.beginPath(); g.ellipse(player.x, player.y + 15, ringR, ringR * 0.42, 0, 0, 7); g.stroke();
      g.strokeStyle = '#ffd66e'; g.lineWidth = 3.8;
      g.beginPath(); g.ellipse(player.x, player.y + 15, ringR, ringR * 0.42, 0, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(255,246,224,.95)'; g.lineWidth = 2.2;
      g.beginPath(); g.ellipse(player.x, player.y + 15, ringR * 0.72, ringR * 0.3, 0, 0, 7); g.stroke();
      const faceAng = Math.atan2(player.faceY, player.faceX);
      const chx = player.x + Math.cos(faceAng) * (ringR + 9);
      const chy = player.y + 15 + Math.sin(faceAng) * (ringR * 0.42 + 6);
      g.save();
      g.translate(chx, chy); g.rotate(faceAng);
      g.fillStyle = '#ffd66e';
      g.strokeStyle = 'rgba(74,44,10,.85)'; g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(13, 0); g.lineTo(-7, -9); g.lineTo(-2, 0); g.lineTo(-7, 9);
      g.closePath(); g.fill(); g.stroke();
      g.restore();
      const diaY = player.y - 92 + Math.sin(time * 3.6) * 4;
      g.save();
      g.translate(player.x, diaY); g.rotate(Math.PI / 4);
      g.fillStyle = '#ffd66e';
      g.strokeStyle = 'rgba(74,44,10,.9)'; g.lineWidth = 2.4;
      g.fillRect(-7, -7, 14, 14); g.strokeRect(-7, -7, 14, 14);
      g.restore();
      if (vehicle) {
        drawVehicle(g, vehicle, time);
        const rider = { ...player, y: player.y - 26, moving: false };
        drawPerson(g, rider, time, { hat: true, satchel: true, sprite: 'courier' });
      } else {
        drawPerson(g, player, time, {
          hat: true, satchel: true, sprite: 'courier',
          swing: swingT >= 0 ? swingT : null,
          swordIdle: swingT < 0,
        });
      }
    },
  });
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.fn();
  // Place labels draw last (v4) so NPCs/trees never clip them; the
  // avoidance check still hides any that would sit under the HUD.
  for (const b of BUILDINGS) {
    if (b.label) label(g, b.label, b.x, b.y + b.h / 2 + 28, view);
  }
  label(g, 'Gullspire Light', placeById.lighthouse.x, placeById.lighthouse.y + 52, view);
  label(g, 'Old Moth Windmill', placeById.windmill.x, placeById.windmill.y + 40, view);
  label(g, 'Copperdeep Mine', placeById.mine.x, placeById.mine.y + 126, view);

  // Festival string lights across the plaza
  if (festival || night > 0.55) {
    const anchors = [[1520, 1120], [1700, 1250], [1880, 1120], [1520, 1380], [1880, 1380]];
    g.strokeStyle = 'rgba(60,45,30,.8)'; g.lineWidth = 2.4;
    const cols = ['#ffd66e', '#e2574c', '#7ac74f', '#4fb3c9', '#f2a7bb'];
    for (let i = 0; i < anchors.length - 1; i++) {
      const [ax, ay] = anchors[i], [bx, by] = anchors[i + 1];
      g.beginPath();
      g.moveTo(ax, ay - 90);
      g.quadraticCurveTo((ax + bx) / 2, Math.max(ay, by) - 30, bx, by - 90);
      g.stroke();
      for (let j = 1; j < 9; j++) {
        const t = j / 9;
        const x = (1 - t) * (1 - t) * ax + 2 * (1 - t) * t * ((ax + bx) / 2) + t * t * bx;
        const y = (1 - t) * (1 - t) * (ay - 90) + 2 * (1 - t) * t * (Math.max(ay, by) - 30) + t * t * (by - 90);
        g.fillStyle = cols[(j + i) % cols.length];
        g.beginPath(); g.arc(x, y + 7, 5.4, 0, 7); g.fill();
      }
    }
  }

  // Fireflies in the grove at dusk
  if (night > 0.3) {
    for (let i = 0; i < 46; i++) {
      const fx = 1500 + Math.sin(time * 0.7 + i * 2.39) * 330;
      const fy = 2100 + Math.cos(time * 0.53 + i * 1.71) * 190;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * 2.4 + i));
      g.fillStyle = `rgba(255,236,150,${tw * night})`;
      g.beginPath(); g.arc(fx, fy, 3.2, 0, 7); g.fill();
    }
  }

  for (const p of particles) {
    g.globalAlpha = 1 - p.life / p.max;
    g.fillStyle = p.c;
    g.beginPath(); g.arc(p.x, p.y, p.s, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  // Damage / reward floaters: outlined, rising, fading — combat feedback
  // that survives a single screenshot frame.
  for (const f of floaters) {
    const t = f.life / f.max;
    const fy = f.y - t * 56;
    const scale = f.big ? 1 + Math.max(0, 0.35 - t) * 0.9 : 1;
    g.save();
    g.globalAlpha = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
    g.translate(f.x, fy);
    g.scale(scale, scale);
    g.font = `700 ${f.big ? 27 : 19}px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif`;
    g.textAlign = 'center';
    g.lineWidth = 5; g.strokeStyle = 'rgba(43,32,20,.9)';
    g.strokeText(f.text, 0, 0);
    g.fillStyle = f.c;
    g.fillText(f.text, 0, 0);
    g.restore();
  }
  g.restore();

  // Day / dusk / night tint + warm vignette
  if (night > 0.02) {
    // Dusk stays warm (v4): amber-violet rather than flat blue-grey, so
    // window glow and lantern light carry the frame.
    g.fillStyle = `rgba(52,38,84,${night * 0.4})`;
    g.fillRect(0, 0, VW, VH);
    const duskBand = g.createLinearGradient(0, 0, 0, VH);
    duskBand.addColorStop(0, `rgba(255,128,72,${night * 0.16})`);
    duskBand.addColorStop(0.55, `rgba(255,160,90,${night * 0.07})`);
    duskBand.addColorStop(1, 'rgba(255,160,90,0)');
    g.fillStyle = duskBand; g.fillRect(0, 0, VW, VH);
    const warm = g.createRadialGradient(VW / 2, VH / 2, 180, VW / 2, VH / 2, 760);
    warm.addColorStop(0, `rgba(255,190,90,${night * 0.13})`);
    warm.addColorStop(1, 'rgba(255,190,90,0)');
    g.fillStyle = warm; g.fillRect(0, 0, VW, VH);
  }
  if (dayT > 0.58 && dayT < 0.84) { // sunset wash, warmest at the top
    const wash = g.createLinearGradient(0, 0, 0, VH);
    wash.addColorStop(0, 'rgba(255,126,64,.20)');
    wash.addColorStop(0.6, 'rgba(255,150,80,.10)');
    wash.addColorStop(1, 'rgba(255,170,100,.04)');
    g.fillStyle = wash;
    g.fillRect(0, 0, VW, VH);
  }
  if (raining) {
    g.strokeStyle = 'rgba(190,220,245,.55)'; g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i < 130; i++) {
      const x = ((i * 173 + time * 620) % (VW + 120)) - 60;
      const y = ((i * 271 + time * 880) % (VH + 80)) - 40;
      g.moveTo(x, y); g.lineTo(x - 7, y + 24);
    }
    g.stroke();
    g.fillStyle = 'rgba(70,90,120,.16)'; g.fillRect(0, 0, VW, VH);
  }
  // Beacons and ambient drift sit above the tint so they read at any hour.
  drawAmbient(cam, night);
  drawBeacons(cam);
}

// ---------- HUD ----------
function panel(x, y, w, h, alpha = 0.82) {
  g.fillStyle = `rgba(34,26,18,${alpha})`;
  roundRect(g, x, y, w, h, 14); g.fill();
  g.strokeStyle = 'rgba(246,196,83,.75)'; g.lineWidth = 2.4;
  roundRect(g, x, y, w, h, 14); g.stroke();
}

function wrapText(text, x, y, maxW, lineH, maxLines = 3) {
  const words = text.split(' ');
  let line = '', lines = 0;
  for (const word of words) {
    if (g.measureText(line + word).width > maxW && line) {
      g.fillText(line, x, y + lines * lineH);
      line = ''; lines++;
      if (lines >= maxLines) return;
    }
    line += word + ' ';
  }
  if (line && lines < maxLines) g.fillText(line.trim(), x, y + lines * lineH);
}

function drawMinimap() {
  const cx = VW - 96, cy = 96, r = 78;
  g.save();
  g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip();
  g.drawImage(terrain, 0, 0, WORLD.w * 0.5, WORLD.h * 0.5, cx - r, cy - r * (WORLD.h / WORLD.w), r * 2, r * 2 * (WORLD.h / WORLD.w));
  const sx = (x) => cx - r + (x / WORLD.w) * r * 2;
  const sy = (y) => cy - r * (WORLD.h / WORLD.w) + (y / WORLD.h) * r * 2 * (WORLD.h / WORLD.w);
  for (const p of PLACES) {
    g.fillStyle = '#fff3d6';
    g.beginPath(); g.arc(sx(p.x), sy(p.y), 3.4, 0, 7); g.fill();
  }
  const target = questTarget();
  if (target) {
    g.strokeStyle = 'rgba(255,214,110,.95)'; g.lineWidth = 3;
    g.setLineDash([2, 7]); g.lineCap = 'round'; g.lineDashOffset = -time * 26;
    g.beginPath();
    g.moveTo(sx(player.x), sy(player.y));
    g.quadraticCurveTo((sx(player.x) + sx(target.x)) / 2,
      (sy(player.y) + sy(target.y)) / 2 - 16, sx(target.x), sy(target.y));
    g.stroke(); g.setLineDash([]);
    g.fillStyle = '#ffd66e';
    const pulse = 6 + Math.sin(time * 5) * 2;
    g.beginPath(); g.arc(sx(target.x), sy(target.y), pulse, 0, 7); g.fill();
    g.strokeStyle = '#8a5a1e'; g.lineWidth = 2; g.stroke();
  }
  for (const t of sideTargets()) {
    g.fillStyle = '#57b6cf';
    g.beginPath(); g.arc(sx(t.x), sy(t.y), 4.6, 0, 7); g.fill();
  }
  g.fillStyle = '#e2574c';
  g.beginPath(); g.arc(sx(player.x), sy(player.y), 5.4, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 2.2; g.stroke();
  g.restore();
  g.strokeStyle = 'rgba(246,196,83,.9)'; g.lineWidth = 3.4;
  g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke();
  g.fillStyle = 'rgba(34,26,18,.85)';
  roundRect(g, cx - 50, cy + r - 10, 100, 22, 8); g.fill();
  g.fillStyle = '#ffe9bd';
  g.font = '600 11.5px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif'; g.textAlign = 'center';
  g.fillText('LANTERNVALE', cx, cy + r + 5);
}

// Region banner: big letter-spaced serif name with a rule and subtitle,
// fading in, holding, then fading out — the classic open-world arrival beat.
function drawBanner() {
  if (!banner || showMap) return;
  const age = time - banner.since;
  const total = banner.hold ? 1e9 : 4.2;
  if (age > total) { banner = null; return; }
  const alpha = banner.hold ? 1
    : age < 0.7 ? age / 0.7
    : age > total - 1.1 ? Math.max(0, (total - age) / 1.1) : 1;
  const rise = banner.hold ? 0 : Math.max(0, 14 - age * 22);
  const cy = 110 - rise;
  const cx = 742; // centred in the gap between quest panel and minimap
  g.save();
  g.globalAlpha = alpha;
  g.textAlign = 'center';
  const regionArt = art[banner.zone.id];
  if (regionArt) {
    // AI region art as a banner card (v4): image strip, dark gradient
    // for legibility, accent border. Falls back to the wash below when
    // game/assets/region-*.jpg is absent.
    const bw = 540, bh = 132, bx = cx - bw / 2, by = cy - 68;
    g.save();
    roundRect(g, bx, by, bw, bh, 18); g.clip();
    drawArtCover(regionArt, bx, by, bw, bh);
    const shade = g.createLinearGradient(0, by, 0, by + bh);
    shade.addColorStop(0, 'rgba(16,12,8,.42)');
    shade.addColorStop(0.55, 'rgba(16,12,8,.30)');
    shade.addColorStop(1, 'rgba(16,12,8,.58)');
    g.fillStyle = shade; g.fillRect(bx, by, bw, bh);
    g.restore();
    g.strokeStyle = banner.zone.accent; g.lineWidth = 2.6;
    roundRect(g, bx, by, bw, bh, 18); g.stroke();
  } else {
    // soft dark wash behind the type so it reads over bright meadows
    const wash = g.createRadialGradient(cx, cy, 40, cx, cy, 350);
    wash.addColorStop(0, 'rgba(24,20,14,.5)');
    wash.addColorStop(1, 'rgba(24,20,14,0)');
    g.fillStyle = wash;
    g.fillRect(cx - 360, cy - 86, 720, 172);
  }
  try { g.letterSpacing = '5px'; } catch { /* older canvas */ }
  // Auto-fit between the quest panel and the minimap (letter-spacing is
  // not counted by measureText, so leave headroom for it).
  let fontSize = 40;
  g.font = `700 ${fontSize}px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif`;
  const nameW = g.measureText(banner.zone.name.toUpperCase()).width
    + banner.zone.name.length * 5;
  if (nameW > 505) {
    fontSize = Math.floor(fontSize * 505 / nameW);
    g.font = `700 ${fontSize}px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif`;
  }
  g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 10; g.shadowOffsetY = 3;
  g.fillStyle = '#fff6e0';
  g.fillText(banner.zone.name.toUpperCase(), cx, cy);
  g.shadowBlur = 0; g.shadowOffsetY = 0;
  try { g.letterSpacing = '0px'; } catch { /* older canvas */ }
  // accent rule with a centre diamond
  const rw = 220;
  g.strokeStyle = banner.zone.accent; g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(cx - rw, cy + 24); g.lineTo(cx - 18, cy + 24);
  g.moveTo(cx + 18, cy + 24); g.lineTo(cx + rw, cy + 24);
  g.stroke();
  g.fillStyle = banner.zone.accent;
  g.save();
  g.translate(cx, cy + 24); g.rotate(Math.PI / 4);
  g.fillRect(-7, -7, 14, 14);
  g.restore();
  g.font = 'italic 17px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
  g.fillStyle = '#ffe9bd';
  g.fillText(banner.zone.sub, cx, cy + 50);
  g.restore();
}

function compass(dx, dy) {
  const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  const idx = Math.round(Math.atan2(dy, dx) / (Math.PI / 4) + 8) % 8;
  return dirs[idx];
}

function drawHUD() {
  // Quest tracker: title, one short objective line, distance + compass,
  // and a row of delivery pips so progress reads at a glance.
  panel(16, 16, 348, 112, 0.78);
  g.fillStyle = '#f6c453';
  roundRect(g, 16, 16, 6, 112, 3); g.fill();
  g.textAlign = 'left';
  g.font = '700 12.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
  g.fillText(festival ? '★ FESTIVAL NIGHT ★' : '✉ COURIER QUEST ' + Math.min(questIdx + 1, QUESTS.length) + ' / ' + QUESTS.length, 38, 40);
  // delivery pips
  for (let i = 0; i < QUESTS.length; i++) {
    g.beginPath();
    g.arc(272 + i * 13, 36, 4.4, 0, 7);
    g.fillStyle = i < deliveries ? '#ffd66e' : 'rgba(255,243,214,.28)';
    g.fill();
    if (i === questIdx && !festival) {
      g.strokeStyle = '#ffd66e'; g.lineWidth = 2;
      g.beginPath(); g.arc(272 + i * 13, 36, 7.4, 0, 7); g.stroke();
    }
  }
  g.fillStyle = '#fff3d6';
  g.font = '700 16.5px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
  const q = QUESTS[questIdx];
  g.fillText(festival ? 'The vale is lit!' : q ? q.title : SEVENTH.title, 38, 67);
  if (festival) {
    g.font = '14.5px "Lantern Serif",Georgia,"Times New Roman",serif';
    g.fillStyle = '#e8d9b8';
    wrapText('Every delivery done. Wander the vale, gather the last lanterns, enjoy the lights.', 38, 90, 308, 18, 2);
  } else if (!q) {
    g.font = '14.5px "Lantern Serif",Georgia,"Times New Roman",serif';
    g.fillStyle = '#e8d9b8';
    wrapText(SEVENTH.hook + ' ' + (seventh || ''), 38, 90, 308, 18, 2);
  } else {
    const target = questTarget();
    const dx = target.x - player.x, dy = target.y - player.y;
    const dist = Math.round(Math.hypot(dx, dy) / 10);
    // objective diamond + short English objective
    g.save();
    g.translate(45, 86); g.rotate(Math.PI / 4);
    g.fillStyle = '#ffd66e'; g.fillRect(-5, -5, 10, 10);
    g.restore();
    g.font = '700 14.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
    g.fillStyle = '#ffe9bd';
    g.fillText(questStage === 'pickup' ? 'Pick up at ' + target.name : q.tracker, 60, 92);
    g.font = '600 12.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
    g.fillStyle = '#e8d9b8';
    g.fillText(q.item + '  ·  ' + dist + ' m ' + compass(dx, dy) + '  ·  +' + q.pay + ' coins', 60, 113);
  }

  // Wallet + clock strip under the quest panel
  panel(16, 136, 348, 38, 0.68);
  g.font = '700 15.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
  g.fillStyle = '#ffd66e';
  g.fillText('◉ ' + coins + ' coins', 38, 161);
  g.fillStyle = '#ffb35c';
  g.fillText('🏮 ' + lanternCount + '/' + lanterns.length, 168, 161);
  const hours = Math.floor(dayT * 24), mins = Math.floor((dayT * 24 - hours) * 60);
  g.fillStyle = '#cfe4f2';
  g.fillText((nightAmount() > 0.5 ? '☾ ' : '☀ ') +
    String(hours).padStart(2, '0') + ':' + String(mins).padStart(2, '0'), 264, 161);

  drawMinimap();
  if (started && !showMap) {
    drawP0Hud(g, { prep, prepDone: prepDone(), seventh, wish,
      side: SIDE_QUESTS.filter((q) => sideState[q.id]).map((q) => ({
        title: q.title, stage: sideState[q.id], done: sideState[q.id] === 'done',
        targetName: placeById[sideState[q.id] === 'pickup' ? q.from : q.to].name })) });
    drawP0Menu(g, { menu, sideState, prep, coins, lanternCount, owned }, VW, VH);
  }

  if (overlayOn && !showMap) {
    drawStoryStrip(g, { questIdx, deliveries, festival, quests: QUESTS });
    const qNow = QUESTS[questIdx];
    drawHotbar(g, {
      questStage, coins, lanternCount, lanternTotal: lanterns.length, festival,
      quest: qNow ? { ...qNow, toName: placeById[qNow.to].name } : null,
    }, VW, VH);
    drawDialogueChoices(g, {
      dialogueActive: !!(dialogue && time < dialogue.until), deliveries,
    }, VW, VH);
  }

  // Stamina (only while it matters)
  if (!vehicle && player.stamina < 0.98) {
    g.fillStyle = 'rgba(34,26,18,.7)';
    roundRect(g, VW / 2 - 76, VH - 88, 152, 11, 6); g.fill();
    g.fillStyle = '#7ac74f';
    roundRect(g, VW / 2 - 73, VH - 85.5, 146 * player.stamina, 6, 3); g.fill();
  }

  // Context prompt
  let prompt = null;
  const target = questTarget();
  if (target && Math.hypot(target.x - player.x, target.y - player.y) < 190) {
    prompt = questStage === 'pickup' ? 'E — pick up ' + QUESTS[questIdx].item
      : 'E — deliver to ' + target.name;
  } else if (near(BOARD.x, BOARD.y, 130)) prompt = 'E — Notice Board (side errands)';
  else if (near(PREP_BOARD.x, PREP_BOARD.y, 130)) prompt = 'E — Festival Prep Board';
  else if (near(SHOP.x, SHOP.y - 46, 130)) prompt = 'E — Festival Stall (shop)';
  else if (sideTargets().some((t) => near(t.x, t.y, 190))) prompt = 'E — side errand';
  else if (vehicle) prompt = 'E — hop off the ' + vehicle.name;
  else {
    const v = nearest(vehicles, 95);
    const npc = nearest(npcs, 105);
    if (v) prompt = 'E — ride the ' + v.name;
    else if (npc) prompt = 'E — talk to ' + npc.name;
  }
  if (prompt && started && !showMap && !(dialogue && time < dialogue.until)) {
    // Pill prompt with a key cap: [E] action, floating over the courier.
    const action = prompt.replace(/^E — /, '');
    g.font = '700 15.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
    const tw = g.measureText(action).width + 72;
    const px = VW / 2 - tw / 2, py = VH - 128;
    g.fillStyle = 'rgba(34,26,18,.9)';
    roundRect(g, px, py, tw, 38, 19); g.fill();
    g.strokeStyle = 'rgba(246,196,83,.85)'; g.lineWidth = 2.4;
    roundRect(g, px, py, tw, 38, 19); g.stroke();
    // key cap
    g.fillStyle = '#f6c453';
    roundRect(g, px + 9, py + 7, 26, 24, 6); g.fill();
    g.fillStyle = 'rgba(255,255,255,.45)';
    roundRect(g, px + 9, py + 7, 26, 11, 6); g.fill();
    g.fillStyle = '#4a3410'; g.textAlign = 'center';
    g.font = '700 15.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
    g.fillText('E', px + 22, py + 25);
    g.fillStyle = '#ffe9bd'; g.textAlign = 'left';
    g.fillText(action, px + 45, py + 25);
  }

  // Dialogue box (with the speaker's portrait when one is wired up)
  if (dialogue && time < dialogue.until) {
    panel(230, VH - 104, VW - 460, 82, 0.88);
    let tx = 258;
    const face = dialogue.avatar && portraits[dialogue.avatar];
    if (face) {
      g.save();
      roundRect(g, 244, VH - 95, 64, 64, 10); g.clip();
      g.drawImage(face, 244, VH - 95, 64, 64);
      g.restore();
      g.strokeStyle = 'rgba(246,196,83,.9)'; g.lineWidth = 2.4;
      roundRect(g, 244, VH - 95, 64, 64, 10); g.stroke();
      tx = 324;
    }
    g.textAlign = 'left';
    g.fillStyle = '#f6c453';
    g.font = '700 15.5px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
    g.fillText(dialogue.name, tx, VH - 76);
    g.fillStyle = '#fff6e0';
    g.font = 'italic 16.5px "Lantern Serif",Georgia,"Times New Roman",serif';
    wrapText(dialogue.text, tx, VH - 50, VW - 230 - tx - 28, 21, 2);
  }

  if (toast && time < toast.until) {
    g.font = '700 20px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
    const tw = g.measureText(toast.text).width + 40;
    panel(VW / 2 - tw / 2, 20, tw, 38, 0.88);
    g.fillStyle = '#ffe9bd'; g.textAlign = 'center';
    g.fillText(toast.text, VW / 2, 45);
  }

  // Controls footer
  g.font = '600 12px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
  g.textAlign = 'left';
  g.fillStyle = 'rgba(20,16,10,.62)';
  roundRect(g, 12, VH - 34, 648, 25, 8); g.fill();
  g.fillStyle = '#f2e6cf';
  g.fillText('WASD move · Shift run · E interact / ride · Space sword · M map · R rain · N dusk · click to walk', 24, VH - 17);
}

// Tiny landmark icons for the big map (v4): house, tower, sails, anchor…
function drawMapIcon(x, y, kind) {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(43,32,20,.88)';
  g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fill();
  g.strokeStyle = 'rgba(246,196,83,.95)'; g.lineWidth = 2.2; g.stroke();
  g.strokeStyle = '#ffe9bd'; g.fillStyle = '#ffe9bd'; g.lineWidth = 2.4; g.lineCap = 'round';
  if (kind === 'lighthouse') {
    g.beginPath(); g.moveTo(-4, 8); g.lineTo(-2.4, -6); g.lineTo(2.4, -6); g.lineTo(4, 8); g.closePath(); g.fill();
    g.beginPath(); g.arc(0, -8.4, 2.6, 0, 7); g.fill();
  } else if (kind === 'windmill') {
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.6;
      g.moveTo(0, -1); g.lineTo(Math.cos(a) * 9, -1 + Math.sin(a) * 9);
    }
    g.stroke();
    g.beginPath(); g.moveTo(-4, 9); g.lineTo(0, 1); g.lineTo(4, 9); g.stroke();
  } else if (kind === 'harbor' || kind === 'dock') { // anchor
    g.beginPath(); g.arc(0, -6.4, 2.8, 0, 7); g.stroke();
    g.beginPath();
    g.moveTo(0, -3.6); g.lineTo(0, 8);
    g.moveTo(-6, -0.4); g.lineTo(6, -0.4);
    g.moveTo(-7.4, 3.4); g.quadraticCurveTo(-7, 8.6, 0, 8.6);
    g.quadraticCurveTo(7, 8.6, 7.4, 3.4);
    g.stroke();
  } else if (kind === 'mine') { // pick
    g.beginPath();
    g.moveTo(-8, -4); g.quadraticCurveTo(0, -11, 8, -4);
    g.moveTo(0, -7.4); g.lineTo(-3.4, 8.6);
    g.stroke();
  } else if (kind === 'grove') { // lantern
    g.beginPath(); g.ellipse(0, 0.6, 5.4, 7, 0, 0, 7); g.fill();
    g.fillRect(-3, -9.4, 6, 3);
  } else if (kind === 'chapel') { // spire + cross
    g.beginPath(); g.moveTo(-5, 9); g.lineTo(0, -5); g.lineTo(5, 9); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0, -11); g.lineTo(0, -5); g.moveTo(-3, -8.6); g.lineTo(3, -8.6); g.stroke();
  } else if (kind === 'market') { // stall awning
    g.beginPath(); g.moveTo(-8.4, -2); g.lineTo(0, -8.4); g.lineTo(8.4, -2); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(-6, 1.4); g.lineTo(-6, 8.4); g.moveTo(6, 1.4); g.lineTo(6, 8.4);
    g.moveTo(-6, 8.4); g.lineTo(6, 8.4); g.stroke();
  } else { // house: bakery / inn / smithy / farm
    g.beginPath(); g.moveTo(-8, -1.4); g.lineTo(0, -8.6); g.lineTo(8, -1.4); g.closePath(); g.fill();
    g.fillRect(-5.6, -0.6, 11.2, 8.6);
    g.fillStyle = 'rgba(43,32,20,.9)';
    g.fillRect(-1.9, 2.6, 3.8, 5.4);
  }
  g.restore();
}

function drawBigMap() {
  g.fillStyle = 'rgba(18,22,30,.72)';
  g.fillRect(0, 0, VW, VH);
  const mh = 548, mw = mh * (WORLD.w / WORLD.h);
  const mx = (VW - mw) / 2, my = (VH - mh) / 2 - 8;
  panel(mx - 18, my - 58, mw + 36, mh + 104, 0.94);
  if (art.parchment) {
    // Painted parchment map as the frame (v7): visible in the margins
    // around the live terrain map, darkened so the title stays readable.
    // Missing file keeps the plain panel above.
    g.save();
    roundRect(g, mx - 18, my - 58, mw + 36, mh + 104, 14); g.clip();
    drawArtCover(art.parchment, mx - 18, my - 58, mw + 36, mh + 104);
    g.fillStyle = 'rgba(34,26,18,.38)';
    g.fillRect(mx - 18, my - 58, mw + 36, mh + 58);
    g.fillRect(mx - 18, my + mh, mw + 36, 46);
    g.restore();
    g.strokeStyle = 'rgba(246,196,83,.75)'; g.lineWidth = 2.4;
    roundRect(g, mx - 18, my - 58, mw + 36, mh + 104, 14); g.stroke();
  }
  g.fillStyle = '#f6c453';
  g.font = '700 24px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif'; g.textAlign = 'center';
  g.fillText('✦  Map of Lanternvale  ✦', VW / 2, my - 18);
  g.save();
  roundRect(g, mx, my, mw, mh, 10); g.clip();
  g.drawImage(terrain, 0, 0, WORLD.w * 0.5, WORLD.h * 0.5, mx, my, mw, mh);
  const sx = (x) => mx + (x / WORLD.w) * mw;
  const sy = (y) => my + (y / WORLD.h) * mh;
  // route (v4): dark underlay + bold gold dashes + chevrons, matching
  // the in-world route guide
  const target = questTarget();
  if (target) {
    const ax = sx(player.x), ay = sy(player.y), bx2 = sx(target.x), by2 = sy(target.y);
    const cxp = (ax + bx2) / 2, cyp = (ay + by2) / 2 - 40;
    const mapRoute = () => {
      g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(cxp, cyp, bx2, by2);
    };
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(74,44,10,.75)'; g.lineWidth = 8;
    g.setLineDash([2, 15]); g.lineDashOffset = -time * 34;
    mapRoute(); g.stroke();
    g.strokeStyle = '#ffd66e'; g.lineWidth = 5;
    mapRoute(); g.stroke(); g.setLineDash([]);
    for (const t of [0.3, 0.55, 0.8]) {
      const qx = (1 - t) * (1 - t) * ax + 2 * (1 - t) * t * cxp + t * t * bx2;
      const qy = (1 - t) * (1 - t) * ay + 2 * (1 - t) * t * cyp + t * t * by2;
      const ang = Math.atan2(2 * (1 - t) * (cyp - ay) + 2 * t * (by2 - cyp),
        2 * (1 - t) * (cxp - ax) + 2 * t * (bx2 - cxp));
      g.save(); g.translate(qx, qy); g.rotate(ang);
      g.fillStyle = '#ffd66e'; g.strokeStyle = 'rgba(74,44,10,.85)'; g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(13, 0); g.lineTo(-7, -9); g.lineTo(-2, 0); g.lineTo(-7, 9);
      g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
  }
  for (const l of lanterns) {
    if (l.taken) continue;
    g.fillStyle = 'rgba(255,179,92,.95)';
    g.beginPath(); g.arc(sx(l.x), sy(l.y), 4.4, 0, 7); g.fill();
  }
  // Place markers (v4): a small building/landmark icon per kind instead
  // of a plain dot, and hand-tuned label offsets so the crowded market
  // centre (bakery / inn / market / smithy) never overlaps.
  const LABEL_OFF = {
    market: [0, 30], bakery: [-82, 24], inn: [66, -4], smithy: [52, 22],
    harbor: [0, -20], lighthouse: [-6, -20], windmill: [34, -20],
    farm: [0, -20], mine: [0, -20], grove: [0, -20], chapel: [0, -20],
    dock: [0, -20],
  };
  for (const p of PLACES) {
    drawMapIcon(sx(p.x), sy(p.y), p.kind);
    const [ox, oy] = LABEL_OFF[p.id] || [0, -20];
    g.font = '600 14px "Lantern Serif",Georgia,"Times New Roman",serif';
    g.fillStyle = 'rgba(43,32,20,.88)';
    const tw = g.measureText(p.name).width + 14;
    roundRect(g, sx(p.x) + ox - tw / 2, sy(p.y) + oy - 17, tw, 23, 6); g.fill();
    g.fillStyle = '#ffe9bd'; g.textAlign = 'center';
    g.fillText(p.name, sx(p.x) + ox, sy(p.y) + oy);
  }
  if (target) {
    g.fillStyle = '#ffd66e';
    g.beginPath(); g.arc(sx(target.x), sy(target.y), 11 + Math.sin(time * 5) * 2.4, 0, 7); g.fill();
    g.strokeStyle = '#8a5a1e'; g.lineWidth = 3; g.stroke();
  }
  g.fillStyle = '#e2574c';
  g.beginPath(); g.arc(sx(player.x), sy(player.y), 8.4, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
  // YOU ARE HERE tag, offset clear of the market labels
  g.font = '700 14.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif'; g.textAlign = 'center';
  const youW = g.measureText('YOU ARE HERE').width + 18;
  const youX = sx(player.x) - 118, youY = sy(player.y) - 52;
  g.strokeStyle = 'rgba(255,243,214,.9)'; g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(youX + youW / 2 - 6, youY + 12);
  g.lineTo(sx(player.x) - 7, sy(player.y) - 6); g.stroke();
  g.fillStyle = '#e2574c';
  roundRect(g, youX - youW / 2, youY - 13, youW, 25, 7); g.fill();
  g.strokeStyle = '#fff3d6'; g.stroke();
  g.fillStyle = '#fff6e0';
  g.fillText('YOU ARE HERE', youX, youY + 4);
  // Compass, top-right inside the map
  const compX = mx + mw - 44, compY = my + 48;
  g.fillStyle = 'rgba(43,32,20,.82)';
  g.beginPath(); g.arc(compX, compY, 30, 0, 7); g.fill();
  g.strokeStyle = 'rgba(246,196,83,.9)'; g.lineWidth = 2.4; g.stroke();
  g.fillStyle = '#e2574c';
  g.beginPath();
  g.moveTo(compX, compY - 22); g.lineTo(compX - 7, compY + 2); g.lineTo(compX + 7, compY + 2);
  g.closePath(); g.fill();
  g.fillStyle = '#ffe9bd';
  g.beginPath();
  g.moveTo(compX, compY + 22); g.lineTo(compX - 7, compY - 2); g.lineTo(compX + 7, compY - 2);
  g.closePath(); g.fill();
  g.font = '700 13px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
  g.fillText('N', compX, compY - 36);
  // Legend, bottom-left inside the map
  const legX = mx + 14, legY = my + mh - 104;
  g.fillStyle = 'rgba(43,32,20,.86)';
  roundRect(g, legX, legY, 196, 90, 10); g.fill();
  g.strokeStyle = 'rgba(246,196,83,.8)'; g.lineWidth = 2.2; g.stroke();
  g.textAlign = 'left';
  g.font = '600 12.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
  g.strokeStyle = '#ffd66e'; g.lineWidth = 4; g.setLineDash([2, 8]); g.lineCap = 'round';
  g.beginPath(); g.moveTo(legX + 14, legY + 22); g.lineTo(legX + 46, legY + 22); g.stroke();
  g.setLineDash([]);
  g.fillStyle = '#ffe9bd'; g.fillText('quest route', legX + 56, legY + 27);
  g.fillStyle = '#ffd66e';
  g.beginPath(); g.arc(legX + 30, legY + 46, 8, 0, 7); g.fill();
  g.strokeStyle = '#8a5a1e'; g.lineWidth = 2.4; g.stroke();
  g.fillStyle = '#ffe9bd'; g.fillText('objective', legX + 56, legY + 51);
  g.fillStyle = '#e2574c';
  g.beginPath(); g.arc(legX + 30, legY + 70, 7, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 2.2; g.stroke();
  g.fillStyle = 'rgba(255,179,92,.95)';
  g.beginPath(); g.arc(legX + 112, legY + 70, 5, 0, 7); g.fill();
  g.fillStyle = '#ffe9bd';
  g.fillText('you', legX + 46, legY + 75);
  g.fillText('lantern', legX + 124, legY + 75);
  g.restore();
  g.fillStyle = '#e8d9b8';
  g.font = '14.5px "Lantern Serif",Georgia,"Times New Roman",serif'; g.textAlign = 'center';
  const q = QUESTS[questIdx];
  g.fillText(festival ? 'Festival night — the whole vale glows.'
    : 'Quest: ' + q.title + '  ·  ' + (questStage === 'pickup' ? 'pick up at ' : 'deliver to ') +
      questTarget().name + '     (M or click to close)', VW / 2, my + mh + 34);
}

// Title screen over the living market: the world keeps rendering and the
// camera drifts (see camera()), lettering sits on a soft vignette rather
// than a box, feature pills spell out the scope, and a real button starts.
function drawTitle() {
  if (art.title) {
    // AI title art (v4): cover-fit with a slow breathing zoom; the
    // lettering, pills and button below draw over it unchanged.
    drawArtCover(art.title, 0, 0, VW, VH, 1.04 + Math.sin(time * 0.14) * 0.02);
  } else {
    drawWorld();
  }
  // Vignette: dark at the edges, clear in the middle where the market is.
  const vig = g.createRadialGradient(VW / 2, VH * 0.46, 240, VW / 2, VH * 0.52, 820);
  vig.addColorStop(0, 'rgba(14,20,30,.06)');
  vig.addColorStop(0.62, 'rgba(14,20,30,.34)');
  vig.addColorStop(1, 'rgba(10,16,26,.78)');
  g.fillStyle = vig;
  g.fillRect(0, 0, VW, VH);
  const topShade = g.createLinearGradient(0, 0, 0, 330);
  topShade.addColorStop(0, 'rgba(12,18,28,.62)');
  topShade.addColorStop(1, 'rgba(12,18,28,0)');
  g.fillStyle = topShade;
  g.fillRect(0, 0, VW, 330);
  const botShade = g.createLinearGradient(0, VH - 250, 0, VH);
  botShade.addColorStop(0, 'rgba(12,18,28,0)');
  botShade.addColorStop(1, 'rgba(12,18,28,.72)');
  g.fillStyle = botShade;
  g.fillRect(0, VH - 250, VW, 250);

  g.textAlign = 'center';
  // Lantern crest above the name
  const crestY = 104 + Math.sin(time * 1.8) * 4;
  const crestGlow = g.createRadialGradient(VW / 2, crestY, 2, VW / 2, crestY, 64);
  crestGlow.addColorStop(0, 'rgba(255,214,110,.85)');
  crestGlow.addColorStop(1, 'rgba(255,214,110,0)');
  g.fillStyle = crestGlow;
  g.beginPath(); g.arc(VW / 2, crestY, 64, 0, 7); g.fill();
  g.fillStyle = '#f6a83c';
  g.beginPath(); g.ellipse(VW / 2, crestY, 21, 26, 0, 0, 7); g.fill();
  g.strokeStyle = '#b5542f'; g.lineWidth = 2.6;
  for (const dx of [-11, 0, 11]) {
    g.beginPath();
    g.moveTo(VW / 2 + dx, crestY - 25);
    g.quadraticCurveTo(VW / 2 + dx * 1.8, crestY, VW / 2 + dx, crestY + 25);
    g.stroke();
  }
  g.fillStyle = '#8a5a1e';
  g.fillRect(VW / 2 - 10, crestY - 32, 20, 8);
  g.fillRect(VW / 2 - 10, crestY + 25, 20, 8);

  // The name, letter-spaced with a warm gradient and deep shadow.
  try { g.letterSpacing = '7px'; } catch { /* older canvas */ }
  g.font = '700 84px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
  const nameGrad = g.createLinearGradient(0, 150, 0, 250);
  nameGrad.addColorStop(0, '#fff3d6');
  nameGrad.addColorStop(0.55, '#ffd66e');
  nameGrad.addColorStop(1, '#e8a83c');
  g.shadowColor = 'rgba(0,0,0,.72)';
  g.shadowBlur = 16; g.shadowOffsetY = 5;
  g.fillStyle = nameGrad;
  g.fillText('LANTERNVALE', VW / 2, 226);
  g.shadowBlur = 0; g.shadowOffsetY = 0;
  try { g.letterSpacing = '0px'; } catch { /* older canvas */ }

  // Rule with centre diamond, then the subtitle.
  g.strokeStyle = 'rgba(246,196,83,.9)'; g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(VW / 2 - 250, 250); g.lineTo(VW / 2 - 18, 250);
  g.moveTo(VW / 2 + 18, 250); g.lineTo(VW / 2 + 250, 250);
  g.stroke();
  g.save();
  g.translate(VW / 2, 250); g.rotate(Math.PI / 4);
  g.fillStyle = '#f6c453'; g.fillRect(-7.5, -7.5, 15, 15);
  g.restore();
  g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 8; g.shadowOffsetY = 2;
  g.fillStyle = '#fff6e0';
  g.font = 'italic 24px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
  g.fillText('a tiny open-world courier tale', VW / 2, 288);
  g.shadowBlur = 0; g.shadowOffsetY = 0;

  // Feature pills: the scope of the world in one glance.
  const pills = ['✦ 12 locations', '✉ 6 deliveries', '🎒 satchel & tracker', '💬 talk to locals', '☀ day–night ☾'];
  g.font = '700 15.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
  const widths = pills.map((p) => g.measureText(p).width + 30);
  const totalW = widths.reduce((a, b) => a + b, 0) + (pills.length - 1) * 11;
  let px = VW / 2 - totalW / 2;
  const py = 318;
  pills.forEach((p, i) => {
    g.fillStyle = 'rgba(30,24,16,.78)';
    roundRect(g, px, py, widths[i], 34, 17); g.fill();
    g.strokeStyle = 'rgba(246,196,83,.85)'; g.lineWidth = 2.2;
    roundRect(g, px, py, widths[i], 34, 17); g.stroke();
    g.fillStyle = '#ffe9bd';
    g.fillText(p, px + widths[i] / 2, py + 23);
    px += widths[i] + 11;
  });

  // Start button (click anywhere or Enter also works).
  const bw = 300, bh = 56, bx = VW / 2 - bw / 2, by = 428;
  const pulse = 0.5 + Math.sin(time * 3.2) * 0.5;
  g.shadowColor = `rgba(246,168,60,${0.45 + pulse * 0.4})`;
  g.shadowBlur = 26 + pulse * 16;
  const btnGrad = g.createLinearGradient(0, by, 0, by + bh);
  btnGrad.addColorStop(0, '#f6c453');
  btnGrad.addColorStop(1, '#dd9432');
  g.fillStyle = btnGrad;
  roundRect(g, bx, by, bw, bh, 28); g.fill();
  g.shadowBlur = 0;
  g.strokeStyle = '#fff3d6'; g.lineWidth = 2.6;
  roundRect(g, bx, by, bw, bh, 28); g.stroke();
  g.fillStyle = '#4a2c08';
  g.font = '700 24px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
  g.fillText('▶  Begin the route', VW / 2, by + 37);

  g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = 7; g.shadowOffsetY = 2;
  g.fillStyle = '#f2e6cf';
  g.font = '600 14.5px "Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
  g.fillText('WASD move · Shift run · E talk / pick up / ride · Space sword · M map', VW / 2, 548);
  g.fillStyle = 'rgba(242,230,207,.82)';
  g.font = 'italic 15px "Lantern Serif",Georgia,"Times New Roman",serif';
  g.fillText('Six deliveries in order, errands in any order — and a seventh parcel with no sender.', VW / 2, 578);
  g.shadowBlur = 0; g.shadowOffsetY = 0;

  // Courier medallion: that's you, bottom-right (AI portrait, v5).
  if (portraits.courier) {
    const cx = VW - 88, cy = VH - 92, r = 50;
    g.save();
    g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip();
    g.drawImage(portraits.courier, cx - r, cy - r, r * 2, r * 2);
    g.restore();
    g.strokeStyle = 'rgba(246,196,83,.95)'; g.lineWidth = 3.4;
    g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke();
    g.fillStyle = '#ffe9bd';
    g.font = 'italic 14px "Lantern Serif",Georgia,"Times New Roman",serif';
    g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 6;
    g.fillText('you, the courier', cx, cy + r + 22);
    g.shadowBlur = 0;
  }
}

// Festival finale card (v7): the painted lantern-festival art rises as a
// postcard for a few seconds when the last delivery lights the vale, then
// fades so the lit world itself is the ending. No art file, no card.
function drawFestivalCard() {
  if (!festival || !art.festival || showMap) return;
  const age = time - festivalAt;
  if (age > 10) return;
  const alpha = age < 0.8 ? age / 0.8 : age > 8.6 ? Math.max(0, (10 - age) / 1.4) : 1;
  const cw = 700, ch = 405, cx = VW / 2 - cw / 2, cy = VH / 2 - ch / 2 - 14;
  g.save();
  g.globalAlpha = alpha;
  g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 34; g.shadowOffsetY = 10;
  g.fillStyle = '#241a10';
  roundRect(g, cx - 10, cy - 10, cw + 20, ch + 20, 20); g.fill();
  g.shadowBlur = 0; g.shadowOffsetY = 0;
  g.save();
  roundRect(g, cx, cy, cw, ch, 14); g.clip();
  drawArtCover(art.festival, cx, cy, cw, ch, 1 + Math.min(age, 10) * 0.004);
  const shade = g.createLinearGradient(0, cy + ch - 150, 0, cy + ch);
  shade.addColorStop(0, 'rgba(16,12,8,0)');
  shade.addColorStop(1, 'rgba(16,12,8,.78)');
  g.fillStyle = shade; g.fillRect(cx, cy, cw, ch);
  g.restore();
  g.strokeStyle = 'rgba(246,196,83,.95)'; g.lineWidth = 3;
  roundRect(g, cx, cy, cw, ch, 14); g.stroke();
  g.textAlign = 'center';
  g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 9; g.shadowOffsetY = 3;
  g.fillStyle = '#ffd66e';
  g.font = '700 36px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
  g.fillText('★ FESTIVAL NIGHT ★', VW / 2, cy + ch - 58);
  g.fillStyle = '#fff6e0';
  g.font = 'italic 18px "Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';
  g.fillText('Every delivery done — the whole vale glows.', VW / 2, cy + ch - 24);
  g.restore();
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  if (!started) drawTitle();
  else {
    drawWorld();
    drawBanner(); // under the HUD panels, over the world
    if (!showMap) drawBeacons(lastCam); // beacon stays readable over the banner wash
    drawHUD();
    if (overlayOn) drawActCard(g, { actCard, time }, VW, VH);
    drawFestivalCard();
    if (showMap) drawBigMap();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
