// Lanternvale — main game logic.
//
// This module owns all mutable state and every rule: movement and
// collision, the six order-locked deliveries, the seventh parcel,
// notice-board side errands, festival prep, the shop, shortcuts,
// vehicles, NPC wandering and dialogue, monster combat, lantern
// collecting, the day cycle, weather, particles, prompts, menus and
// the screenshot compositions. Drawing is delegated: render.js paints
// the world / title / HUD / big map from the plain state object `S`
// assembled here each frame, p0.js paints its boards and menus, and
// overlay.js paints the presentation layer. Nothing here draws world
// or HUD detail directly.

import {
  WORLD, mulberry, PLACES, ROADS, BUILDINGS, NPCS, QUESTS, LANTERNS,
  ZONES, zoneAt, VEHICLES,
} from './world.js';
import {
  BOARD, PREP_BOARD, SHOP, SIDE_QUESTS, PREP_GROUPS, MATERIAL_GROUP,
  SHORTCUTS, SHOP_ITEMS, SEVENTH,
  drawP0World, drawP0Hud, drawP0Menu,
} from './p0.js';
import {
  actFor, drawStoryStrip, drawHotbar, drawDialogueChoices, drawActCard,
} from './overlay.js';
import { initAudio, sfx } from './audio.js';
import { updateTrail, lightDistrict, litCount, seedTrail, drawTrail } from './trail.js';
import {
  assetsReady, drawLabel, drawWorld, drawTitle, drawHud, drawBigMap,
} from './render.js';

// ------------------------------------------------------------------
// Constants and small helpers
// ------------------------------------------------------------------

const VW = 1280;
const VH = 720;
const canvas = document.getElementById('game');
const g = canvas.getContext('2d');

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // title | p0 | combat | map | null

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
const TAU = Math.PI * 2;

function angleDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// Distance from a point to a segment; used for the river collision.
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return dist(px, py, ax + dx * t, ay + dy * t);
}

// Smooth 0..1 ramp between two edges (day-cycle curves).
function ramp(v, lo, hi) {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

const placeById = Object.fromEntries(PLACES.map((p) => [p.id, p]));
const npcDefById = Object.fromEntries(NPCS.map((n) => [n.id, n]));
const sideById = Object.fromEntries(SIDE_QUESTS.map((q) => [q.id, q]));

// Dialogue portraits: only four painted portraits exist; everyone else
// gets the plain dialogue box (portrait null).
const PORTRAITS = {
  mabel: 'npc-baker',
  pell: 'npc-blacksmith',
  'gullspire-keeper': 'npc-keeper',
  courier: 'npc-courier',
};

// Which festival-prep group each main delivery feeds on completion.
// Together with side-quest materials (MATERIAL_GROUP), the +1 light
// for every finished errand, and +1 sky at every five lanterns, a
// thorough courier can light all five groups:
//   light  q2 + q6 + errand bonuses        (need 3)
//   food   q1 + q3 + buns                  (need 2)
//   stage  q4 + ribbon + rivets            (need 2)
//   music  q5 + herbs                      (need 2)
//   sky    lantern milestones 5 / 10       (need 2)
const QUEST_PREP = ['food', 'light', 'food', 'stage', 'music', 'light'];

// Who actually receives each side errand at its destination (the
// `giver` in p0.js is who posted it; the done line is spoken here).
const SIDE_RECIPIENT = { s1: 'ivy', s2: 'tobin', s3: 'fen', s4: 'mabel' };

// River centreline, shared convention with render.js: the river runs
// from the north edge to the sea, ~90 wide, crossed by the bridge
// around (920, 1280). Collision blocks within 45 of the line except
// on the bridge deck.
const RIVER = [[1050, 0], [880, 700], [920, 1280], [760, 1650], [560, 1850]];
const SEA_X = 320; // open water west of this line
const FOUNTAIN = { x: 1700, y: 1250, r: 58 };

// ------------------------------------------------------------------
// Game state
// ------------------------------------------------------------------

const G = {
  mode: 'title', // 'title' | 'game'
  time: 0,
  titleT: 0,
  dayT: 0.38, // 0.25 sunrise, 0.5 noon, 0.75 sunset, 0 midnight
  festival: false,
  festivalCardT: 0,
  wish: null,
  wishChoice: false,
  rain: false,
  rainAmt: 0,
  overlay: params.get('overlay') !== '0',
  bigMap: false,
  menu: null, // 'board' | 'prep' | 'shop'
  dialogue: null,
  actCard: null,
  banner: null,
  toast: null,
  toastQueue: [],
  prompt: null,
  zoneId: null,
  coins: 24,
  lanternCount: 0, // lanterns currently held (shop currency)
  lanternsCollected: 0, // lifetime total (milestones / prep sky)
  deliveries: 0,
  questIdx: 0,
  questStage: 'pickup', // 'pickup' | 'deliver'
  seventhStage: null, // null | 'chapel' | 'wish' | 'done'
  sideState: {}, // id -> 'pickup' | 'deliver' | 'done'
  prep: { light: 0, food: 0, stage: 0, music: 0, sky: 0 },
  shortcuts: { ferry: false, minecart: false, zipline: false },
  owned: {}, // shop item id -> true (permanent goods)
  teaT: 0,
  travel: null, // shortcut ride animation
  routeTimer: 0,
  route: null,
  objective: null,
  fireworkT: 0,
  ambientT: 0,
  shotClock: 0,
};

const player = {
  x: 1700, y: 1330, face: 1, moving: false, running: false,
  swingT: 0, hurtT: 0, vehicle: null, carrying: false, halo: false,
  stamina: 100, exhausted: false, invulnT: 0, swingCd: 0,
  kx: 0, ky: 0, // knockback velocity
  vx: 0, vy: 0, // smoothed movement velocity (accel/decel curves)
  swingStage: 0, swingShown: 0, comboT: 0, swingQueued: false,
  clickTarget: null,
  phase: 0,
};

const cam = { x: 1700, y: 1250, zoom: 0.8 };
// Combat feel: hitstop freezes the world for a beat on contact,
// shake kicks the camera. Both decay in real time (see frame()).
const fx = { hitstopT: 0, shakeT: 0, shakeAmp: 0, shakeX: 0, shakeY: 0 };
function addShake(amp, dur = 0.22) {
  fx.shakeAmp = Math.max(fx.shakeAmp, amp);
  fx.shakeT = Math.max(fx.shakeT, dur);
}

// NPC runtime copies: home anchor from world.js plus wander state.
const npcs = NPCS.map((def, i) => ({
  id: def.id, name: def.name, role: def.role,
  x: def.x, y: def.y, homeX: def.x, homeY: def.y, r: def.r,
  color: def.color, lines: def.lines,
  face: i % 2 ? -1 : 1, moving: false, phase: i * 1.7,
  talking: false, talkCount: 0,
  tx: def.x, ty: def.y, waitT: (i * 0.9) % 3,
}));
const npcById = Object.fromEntries(npcs.map((n) => [n.id, n]));

// Monster colonies, hand-placed off the delivery roads so fighting is
// always a choice: grove slimes + mushroom, mine amber slimes + bat,
// a ridge slime, a harbor slime, strays near windmill, farm, chapel.
const MONSTER_DEFS = [
  { kind: 'slime-violet', x: 1440, y: 2190, hp: 3, speed: 96 },
  { kind: 'slime-teal', x: 1590, y: 2040, hp: 3, speed: 104 },
  { kind: 'mushroom', x: 1370, y: 2260, hp: 4, speed: 78 },
  { kind: 'slime-amber', x: 2820, y: 420, hp: 3, speed: 100 },
  { kind: 'slime-amber', x: 3010, y: 570, hp: 3, speed: 108 },
  { kind: 'bat', x: 2900, y: 350, hp: 2, speed: 138 },
  { kind: 'slime-violet', x: 2110, y: 510, hp: 3, speed: 100 },
  { kind: 'slime-teal', x: 520, y: 1600, hp: 3, speed: 96 },
  { kind: 'slime-violet', x: 1070, y: 640, hp: 3, speed: 98 },
  { kind: 'slime-amber', x: 3030, y: 1390, hp: 3, speed: 102 },
  { kind: 'bat', x: 2430, y: 640, hp: 2, speed: 132 },
];
const monsters = MONSTER_DEFS.map((def, i) => ({
  kind: def.kind, x: def.x, y: def.y, homeX: def.x, homeY: def.y,
  hp: def.hp, maxHp: def.hp, speed: def.speed,
  face: 1, phase: i * 2.3, flash: 0, dead: false,
  windupT: 0, lungeT: 0, lungeVx: 0, lungeVy: 0, attackCd: 1 + (i % 4) * 0.4,
  strafeDir: i % 2 ? 1 : -1,
  tx: def.x, ty: def.y, waitT: i % 3, respawnT: 0, kx: 0, ky: 0,
}));

const lanterns = LANTERNS.map(([x, y], i) => ({
  x, y, taken: false, phase: i * 1.31, magnet: 0,
}));

const vehicles = VEHICLES.map((v) => ({
  id: v.id, name: v.name, x: v.x, y: v.y,
  speed: v.speed, color: v.color, ridden: false,
}));
let mounted = null; // vehicle object the player is riding, or null

const particles = [];
const floaters = [];
const rng = mulberry(20261224);

// ------------------------------------------------------------------
// Feedback helpers: toasts, floaters, particles, banners
// ------------------------------------------------------------------

function toast(text) {
  if (G.toast && G.time - G.toast.since < 1.2) {
    G.toastQueue.push(text);
    if (G.toastQueue.length > 3) G.toastQueue.shift();
  } else {
    G.toast = { text, since: G.time };
  }
}

function updateToast() {
  if (G.toast && G.time - G.toast.since > 3.4) {
    G.toast = G.toastQueue.length
      ? { text: G.toastQueue.shift(), since: G.time }
      : null;
  }
}

function floater(x, y, text, color = '#ffd66e', big = false) {
  floaters.push({ x, y, text, color, t: 0, big });
  if (floaters.length > 24) floaters.shift();
}

const PARTICLE_CAP = 640;
function spawnParticle(p) {
  if (particles.length >= PARTICLE_CAP) particles.shift();
  particles.push({
    x: p.x, y: p.y, vx: p.vx || 0, vy: p.vy || 0,
    t: p.t || 0, life: p.life || 1, color: p.color || '#ffd66e',
    size: p.size || 4, kind: p.kind || 'spark', grav: p.grav || 0,
  });
}

function burst(x, y, n, color, kind = 'spark', speed = 130, life = 0.8) {
  for (let i = 0; i < n; i++) {
    const a = rng() * TAU;
    const s = speed * (0.35 + rng() * 0.85);
    spawnParticle({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 46,
      life: life * (0.6 + rng() * 0.8), color,
      size: 3 + rng() * 4, kind, grav: kind === 'coin' ? 260 : 60,
    });
  }
}

function hearts(x, y, n = 6) {
  for (let i = 0; i < n; i++) {
    spawnParticle({
      x: x + (rng() - 0.5) * 44, y: y - 34 - rng() * 16,
      vx: (rng() - 0.5) * 26, vy: -46 - rng() * 34,
      life: 1.1 + rng() * 0.6, color: '#e2574c',
      size: 6 + rng() * 4, kind: 'heart', grav: -24,
    });
  }
}

function showBanner(zone) {
  G.banner = { zone, since: G.time };
}

function showActCard() {
  G.actCard = { since: G.time, act: actFor(G.questIdx, G.festival) };
}

// ------------------------------------------------------------------
// Festival prep
// ------------------------------------------------------------------

function prepDoneCount() {
  return PREP_GROUPS.filter((gr) => G.prep[gr.id] >= gr.need).length;
}

function feedPrep(groupId, amount = 1, why = '') {
  const group = PREP_GROUPS.find((gr) => gr.id === groupId);
  if (!group) return;
  const before = G.prep[groupId];
  G.prep[groupId] = Math.min(group.need, before + amount);
  if (before < group.need && G.prep[groupId] >= group.need) {
    toast(`🏮 ${group.name} ready — new lights over the plaza!`);
    sfx.bell();
    burst(placeById.market.x, placeById.market.y - 60, 22, '#ffd66e');
  } else if (G.prep[groupId] > before && why) {
    toast(`${group.icon} ${group.name} ${G.prep[groupId]}/${group.need} — ${why}`);
  }
}

// ------------------------------------------------------------------
// Dialogue
//
// A dialogue is a queue of { npcId, text } lines. The current line is
// mirrored into S.dialogue for render.js. onDone fires exactly once,
// however the conversation ends (E through the last line, Space, or
// the "On my way!" reply), so quest hand-offs cannot be skipped past.
// ------------------------------------------------------------------

function speakerInfo(npcId) {
  if (npcId === 'courier') {
    return { name: 'You', role: 'Courier of Lanternvale', portrait: PORTRAITS.courier };
  }
  const def = npcDefById[npcId];
  if (!def) return { name: 'Lanternvale', role: '', portrait: null };
  return { name: def.name, role: def.role, portrait: PORTRAITS[npcId] || null };
}

function startDialogue(lines, onDone = null, more = null) {
  const queue = lines.map((line) =>
    typeof line === 'string' ? { npcId: 'courier', text: line } : line);
  if (!queue.length) { if (onDone) onDone(); return; }
  G.dialogue = { queue, index: 0, onDone, more };
  const npc = npcById[queue[0].npcId];
  if (npc) npc.talking = true;
  sfx.talk();
}

function dialogueLine() {
  if (!G.dialogue) return null;
  const line = G.dialogue.queue[G.dialogue.index];
  const info = speakerInfo(line.npcId);
  return { name: info.name, role: info.role, text: line.text, portrait: info.portrait };
}

function endDialogue() {
  const d = G.dialogue;
  if (!d) return;
  G.dialogue = null;
  for (const n of npcs) n.talking = false;
  if (d.onDone) d.onDone();
}

function advanceDialogue() {
  const d = G.dialogue;
  if (!d) return;
  if (d.index < d.queue.length - 1) {
    d.index++;
    for (const n of npcs) n.talking = false;
    const npc = npcById[d.queue[d.index].npcId];
    if (npc) npc.talking = true;
    sfx.talk();
  } else {
    endDialogue();
  }
}

// Overlay reply choices: 1 = "On my way!" (warm close + hearts),
// 2 = "Tell me more." (next line, or the speaker's extra line).
function dialogueChoice(which) {
  const d = G.dialogue;
  if (!d) return;
  if (which === 1) {
    const line = d.queue[d.index];
    const npc = npcById[line.npcId];
    hearts(npc ? npc.x : player.x, npc ? npc.y : player.y, 7);
    endDialogue();
  } else if (d.index < d.queue.length - 1) {
    advanceDialogue();
  } else if (d.more) {
    const extra = d.more();
    if (extra) {
      d.queue.push(extra);
      advanceDialogue();
    } else {
      endDialogue();
    }
  } else {
    endDialogue();
  }
}

// ------------------------------------------------------------------
// Collision
//
// Buildings are solid rectangles shrunk a little so doorways and
// eaves stay forgiving; the south-centre door strip of each building
// is passable so the courier can step right up to a door. The sea
// (x < 320) and the river block movement except on the bridge deck.
// Axis-separated movement gives wall sliding for free.
// ------------------------------------------------------------------

const PLAYER_R = 15;

function blockedAt(x, y) {
  if (x < 46 || y < 46 || x > WORLD.w - 46 || y > WORLD.h - 46) return true;
  if (x < SEA_X) return true;
  // River, unless standing on the bridge deck.
  const onBridge = y > 1220 && y < 1340 && x > 820 && x < 1020;
  if (!onBridge) {
    for (let i = 0; i < RIVER.length - 1; i++) {
      const [ax, ay] = RIVER[i];
      const [bx, by] = RIVER[i + 1];
      if (segDist(x, y, ax, ay, bx, by) < 45) return true;
    }
  }
  if (dist(x, y, FOUNTAIN.x, FOUNTAIN.y) < FOUNTAIN.r + PLAYER_R - 6) return true;
  for (const b of BUILDINGS) {
    const hw = b.w / 2 - 8;
    const hh = b.h / 2 - 8;
    const dx = Math.abs(x - b.x);
    const dy = Math.abs(y - b.y);
    if (dx < hw + PLAYER_R && dy < hh + PLAYER_R) {
      // Doorway margin: a notch at the south-centre door.
      const inDoor = Math.abs(x - b.x) < 26 && y > b.y + hh - 30;
      if (!inDoor) return true;
    }
  }
  return false;
}

// Move an entity with wall sliding. Returns true if it actually moved.
function moveEntity(e, dx, dy) {
  let moved = false;
  if (dx !== 0 && !blockedAt(e.x + dx, e.y)) { e.x += dx; moved = true; }
  if (dy !== 0 && !blockedAt(e.x, e.y + dy)) { e.y += dy; moved = true; }
  return moved;
}

// ------------------------------------------------------------------
// Main quest chain + seventh parcel
// ------------------------------------------------------------------

function currentQuest() {
  return G.questIdx < QUESTS.length ? QUESTS[G.questIdx] : null;
}

// Where the gold beacon points. Pickups anchor on the `from` place
// (the ask speaker stands nearby, except Sister Wren who sends her
// candles from the market); deliveries anchor on the recipient NPC.
function questTarget() {
  const q = currentQuest();
  if (q) {
    if (G.questStage === 'pickup') {
      const p = placeById[q.from];
      return { x: p.x, y: p.y, name: p.name, place: p, npcId: q.askSpeaker };
    }
    const npc = npcById[q.doneSpeaker];
    const p = placeById[q.to];
    return { x: npc.x, y: npc.y, name: p.name, place: p, npcId: q.doneSpeaker };
  }
  if (G.seventhStage === 'chapel') {
    const p = placeById.chapel;
    return { x: p.x, y: p.y, name: p.name, place: p, npcId: 'wren' };
  }
  return null;
}

function nearQuestTarget() {
  const t = questTarget();
  if (!t) return false;
  if (dist(player.x, player.y, t.x, t.y) < 118) return true;
  const npc = npcById[t.npcId];
  return npc && dist(player.x, player.y, npc.x, npc.y) < 78;
}

function questPrompt() {
  const q = currentQuest();
  if (q) {
    if (G.questStage === 'pickup') {
      const speaker = npcDefById[q.askSpeaker];
      return `E — Pick up ${q.item} (${speaker.name})`;
    }
    const speaker = npcDefById[q.doneSpeaker];
    return `E — Deliver ${q.item} to ${speaker.name}`;
  }
  if (G.seventhStage === 'chapel') return 'E — Open the seventh parcel';
  return null;
}

function interactQuest() {
  const q = currentQuest();
  if (!q) {
    if (G.seventhStage === 'chapel') openSeventhParcel();
    return;
  }
  if (G.questStage === 'pickup') {
    const lines = q.askLines.map((text) => ({ npcId: q.askSpeaker, text }));
    startDialogue(lines, () => {
      G.questStage = 'deliver';
      player.carrying = true;
      sfx.pickup();
      toast(`📦 Carrying ${q.item} → ${placeById[q.to].name}`);
      floater(player.x, player.y - 52, q.item, '#ffe9bd');
      refreshRoute(true);
    });
  } else {
    const lines = q.doneLines.map((text) => ({ npcId: q.doneSpeaker, text }));
    const finishedIdx = G.questIdx;
    startDialogue(lines, () => completeDelivery(q, finishedIdx));
  }
}

function completeDelivery(q, finishedIdx) {
  G.coins += q.pay;
  G.deliveries++;
  G.questIdx++;
  G.questStage = 'pickup';
  player.carrying = hasSideParcel();
  sfx.deliver();
  setTimeout(() => sfx.bell(), 260);
  floater(player.x, player.y - 56, `+${q.pay} coins`);
  burst(player.x, player.y - 30, 18, '#ffd66e', 'coin', 120, 0.9);
  feedPrep(QUEST_PREP[finishedIdx], 1, q.title);
  if (lightDistrict(placeById[q.to], G.time)) {
    floater(player.x, player.y - 92, `🏮 The town remembers — ${litCount()} district${litCount() > 1 ? 's' : ''} lit`, '#ffe9bd');
    burst(player.x, player.y - 60, 26, '#ffcf6e', 'spark', 170, 1.2);
  }
  if (G.questIdx === 2 || G.questIdx === 4) showActCard();
  if (G.questIdx >= QUESTS.length) {
    G.seventhStage = 'chapel';
    G.questStage = 'deliver'; // the seventh parcel rides in the satchel
    player.carrying = true;
    toast(`✉ ${SEVENTH.title} — ${SEVENTH.hook}`);
    setTimeout(() => toast('Take it up to Hilltop Chapel.'), 3600);
  } else {
    toast(`✓ ${q.title} — next: ${QUESTS[G.questIdx].title}`);
  }
  refreshRoute(true);
}

function openSeventhParcel() {
  startDialogue([
    { npcId: 'wren', text: 'A seventh parcel. No sender, no address — just your name.' },
    { npcId: 'courier', text: SEVENTH.chapel },
  ], () => {
    G.seventhStage = 'wish';
    G.wishChoice = true;
    sfx.bell();
  });
}

function chooseWish(index) {
  if (!G.wishChoice || index < 0 || index >= SEVENTH.wishes.length) return;
  G.wish = SEVENTH.wishes[index];
  G.wishChoice = false;
  G.seventhStage = 'done';
  G.festival = true;
  G.festivalCardT = 7;
  G.questStage = 'pickup';
  player.carrying = hasSideParcel();
  showActCard();
  sfx.deliver();
  setTimeout(() => sfx.bell(), 300);
  toast(`✦ Your wish: “${G.wish}” — the festival begins!`);
  launchFirework(player.x, player.y - 260);
  launchFirework(player.x - 220, player.y - 340);
  launchFirework(player.x + 240, player.y - 300);
  refreshRoute(true);
}

function launchFirework(x, y) {
  const colors = ['#ffd66e', '#e2574c', '#57b6cf', '#7ac74f', '#f6a83c', '#c99ae0'];
  const color = colors[Math.floor(rng() * colors.length)];
  burst(x, y, 42, color, 'spark', 230, 1.5);
  burst(x, y, 14, '#fff6e0', 'spark', 120, 1.1);
}

// ------------------------------------------------------------------
// Side errands (notice board)
// ------------------------------------------------------------------

function sideTarget(q) {
  const stage = G.sideState[q.id];
  const place = placeById[stage === 'deliver' ? q.to : q.from];
  return { x: place.x, y: place.y, name: place.name, place };
}

function hasSideParcel() {
  return SIDE_QUESTS.some((q) => G.sideState[q.id] === 'deliver');
}

function activeSideTargets() {
  return SIDE_QUESTS
    .filter((q) => G.sideState[q.id] === 'pickup' || G.sideState[q.id] === 'deliver')
    .map((q) => {
      const t = sideTarget(q);
      return { x: t.x, y: t.y, name: q.title };
    });
}

function acceptSideQuest(q) {
  if (G.sideState[q.id]) {
    toast(G.sideState[q.id] === 'done'
      ? `✓ ${q.title} is already done.`
      : `◇ ${q.title} is already on your list.`);
    return;
  }
  G.sideState[q.id] = 'pickup';
  sfx.pickup();
  toast(`◇ Errand accepted: ${q.title} → ${placeById[q.from].name}`);
}

function interactSideQuest(q) {
  const stage = G.sideState[q.id];
  if (stage === 'pickup') {
    startDialogue([{ npcId: q.giver, text: q.ask }], () => {
      G.sideState[q.id] = 'deliver';
      player.carrying = true;
      sfx.pickup();
      toast(`📦 Carrying ${q.item} → ${placeById[q.to].name}`);
    });
  } else if (stage === 'deliver') {
    const recipient = SIDE_RECIPIENT[q.id] || q.giver;
    startDialogue([{ npcId: recipient, text: q.done }], () => completeSideQuest(q));
  }
}

function completeSideQuest(q) {
  G.sideState[q.id] = 'done';
  G.coins += q.pay;
  player.carrying = Boolean(currentQuest() && G.questStage === 'deliver')
    || G.seventhStage === 'chapel' || hasSideParcel();
  sfx.deliver();
  floater(player.x, player.y - 56, `+${q.pay} coins`);
  burst(player.x, player.y - 30, 14, '#57b6cf', 'spark', 110, 0.8);
  toast(`✓ ${q.title} complete!`);
  const group = MATERIAL_GROUP[q.material];
  if (group) feedPrep(group, 1, q.title);
  feedPrep('light', 1, 'errand done'); // every errand strings more light
  if (q.unlocks && !G.shortcuts[q.unlocks]) {
    G.shortcuts[q.unlocks] = true;
    const sc = SHORTCUTS.find((s) => s.id === q.unlocks);
    setTimeout(() => {
      toast(`⇄ Shortcut open: ${sc.name} (${sc.a.label} ⇄ ${sc.b.label})`);
      sfx.bell();
    }, 900);
  }
}

// ------------------------------------------------------------------
// Shop
// ------------------------------------------------------------------

function buyItem(item) {
  if ((item.id === 'boots' || item.id === 'charm') && G.owned[item.id]) {
    toast(`${item.name} — already yours.`);
    return;
  }
  const purse = item.currency === 'lanterns' ? G.lanternCount : G.coins;
  if (purse < item.cost) {
    toast(`Not enough ${item.currency} for ${item.name} (${item.cost}).`);
    sfx.hit();
    return;
  }
  if (item.currency === 'lanterns') G.lanternCount -= item.cost;
  else G.coins -= item.cost;
  sfx.coin();
  if (item.id === 'roll') {
    player.stamina = 100;
    player.exhausted = false;
    floater(player.x, player.y - 52, 'stamina restored', '#7ac74f');
    toast('🍞 Warm roll — stamina restored.');
  } else if (item.id === 'tea') {
    G.teaT = 60;
    toast('🍵 Barley tea — +speed for 60s.');
  } else if (item.id === 'boots') {
    G.owned.boots = true;
    toast('🥾 Courier boots — +15% speed, forever.');
  } else if (item.id === 'charm') {
    G.owned.charm = true;
    player.halo = true;
    burst(player.x, player.y - 40, 20, '#ffd66e');
    toast('🏮 Lantern charm — your halo glows brighter.');
  }
}

// ------------------------------------------------------------------
// Shortcuts: raft, mine cart, zipline
// ------------------------------------------------------------------

function nearestShortcutEnd() {
  let best = null;
  for (const sc of SHORTCUTS) {
    for (const [end, other] of [[sc.a, sc.b], [sc.b, sc.a]]) {
      const d = dist(player.x, player.y, end.x, end.y);
      if (d < 96 && (!best || d < best.d)) best = { sc, end, other, d };
    }
  }
  return best;
}

function shortcutPrompt(hit) {
  const { sc, other } = hit;
  if (G.shortcuts[sc.id]) return `E — ${sc.name} to ${other.label}`;
  if (sc.id === 'zipline') return `E — Rig the zipline (${sc.cost} coins)`;
  return `🔒 ${sc.name} — ${sc.hint}`;
}

function useShortcut(hit) {
  const { sc, end, other } = hit;
  if (!G.shortcuts[sc.id]) {
    if (sc.id === 'zipline') {
      if (G.coins < sc.cost) {
        toast(`Rigging the zipline takes ${sc.cost} coins — you have ${G.coins}.`);
        sfx.hit();
        return;
      }
      G.coins -= sc.cost;
      G.shortcuts.zipline = true;
      sfx.coin();
      toast('⇄ Zipline rigged — yours forever.');
    } else {
      toast(`🔒 ${sc.name} is not open yet. ${sc.hint}.`);
      return;
    }
  }
  // Ride animation: arc from this end to the other over ~2.5s,
  // input locked, particle trail behind.
  G.travel = {
    sc, t: 0, dur: 2.5,
    fromX: player.x, fromY: player.y,
    toX: other.x, toY: other.y,
    arc: sc.id === 'zipline' ? 130 : sc.id === 'minecart' ? 40 : 12,
  };
  player.clickTarget = null;
  if (sc.id === 'ferry') sfx.splash();
  else sfx.mount();
  toast(`${sc.name} → ${other.label}…`);
}

function updateTravel(dt) {
  const tr = G.travel;
  if (!tr) return;
  tr.t += dt;
  const k = clamp(tr.t / tr.dur, 0, 1);
  const ease = k * k * (3 - 2 * k);
  player.x = lerp(tr.fromX, tr.toX, ease);
  player.y = lerp(tr.fromY, tr.toY, ease) - Math.sin(k * Math.PI) * tr.arc;
  player.face = tr.toX >= tr.fromX ? 1 : -1;
  player.moving = true;
  player.phase += dt * 9;
  if (mounted) { mounted.x = player.x; mounted.y = player.y + 16; }
  const kind = tr.sc.id === 'ferry' ? 'splash' : 'spark';
  spawnParticle({
    x: player.x + (rng() - 0.5) * 30, y: player.y + 12,
    vx: (rng() - 0.5) * 40, vy: 24 + rng() * 40,
    life: 0.7, color: kind === 'splash' ? '#57b6cf' : '#ffd66e',
    size: 4 + rng() * 3, kind,
  });
  if (k >= 1) {
    player.y = tr.toY;
    G.travel = null;
    player.moving = false;
    if (tr.sc.id === 'ferry') sfx.splash();
    toast(`Arrived — ${tr.sc.id === 'ferry' ? 'the far shore' : 'end of the line'}.`);
    refreshRoute(true);
  }
}

// ------------------------------------------------------------------
// Vehicles
// ------------------------------------------------------------------

function nearestVehicle() {
  let best = null;
  for (const v of vehicles) {
    if (v.ridden) continue;
    const d = dist(player.x, player.y, v.x, v.y);
    if (d < 84 && (!best || d < best.d)) best = { v, d };
  }
  return best;
}

function mountVehicle(v) {
  mounted = v;
  v.ridden = true;
  player.vehicle = v.id.startsWith('bike') ? 'bike' : 'cart';
  player.clickTarget = null;
  sfx.mount();
  toast(`🚲 Riding the ${v.name} — E to hop off.`);
}

function dismountVehicle() {
  if (!mounted) return;
  mounted.x = player.x - player.face * 34;
  mounted.y = player.y + 18;
  mounted.ridden = false;
  toast(`Left the ${mounted.name} here.`);
  mounted = null;
  player.vehicle = null;
  sfx.mount();
}

// ------------------------------------------------------------------
// Interaction resolution: one prompt, one E action, sane priority.
// Quest hand-offs beat errands, which beat boards, shortcuts,
// vehicles, and finally plain conversation.
// ------------------------------------------------------------------

function currentInteraction() {
  if (G.mode !== 'game' || G.dialogue || G.menu || G.bigMap || G.travel || G.wishChoice) {
    return null;
  }
  const options = [];
  if (mounted) {
    options.push({ pri: 96, d: 0, prompt: `E — Hop off the ${mounted.name}`, run: dismountVehicle });
  }
  if (nearQuestTarget()) {
    const qt = questTarget();
    options.push({
      pri: 100, d: dist(player.x, player.y, qt.x, qt.y),
      prompt: questPrompt(), run: interactQuest,
    });
  }
  for (const q of SIDE_QUESTS) {
    const stage = G.sideState[q.id];
    if (stage !== 'pickup' && stage !== 'deliver') continue;
    const t = sideTarget(q);
    if (dist(player.x, player.y, t.x, t.y) < 118) {
      options.push({
        pri: 90, d: dist(player.x, player.y, t.x, t.y),
        prompt: stage === 'pickup'
          ? `E — Pick up ${q.item} (${q.title})`
          : `E — Deliver ${q.item} (${q.title})`,
        run: () => interactSideQuest(q),
      });
    }
  }
  if (dist(player.x, player.y, BOARD.x, BOARD.y) < 92) {
    options.push({ pri: 80, d: dist(player.x, player.y, BOARD.x, BOARD.y), prompt: 'E — Notice Board', run: () => { G.menu = 'board'; sfx.talk(); } });
  }
  if (dist(player.x, player.y, PREP_BOARD.x, PREP_BOARD.y) < 92) {
    options.push({ pri: 80, d: dist(player.x, player.y, PREP_BOARD.x, PREP_BOARD.y), prompt: 'E — Festival Prep Board', run: () => { G.menu = 'prep'; sfx.talk(); } });
  }
  if (dist(player.x, player.y, SHOP.x, SHOP.y) < 104) {
    options.push({ pri: 80, d: dist(player.x, player.y, SHOP.x, SHOP.y), prompt: 'E — Festival Stall', run: () => { G.menu = 'shop'; sfx.talk(); } });
  }
  const scHit = nearestShortcutEnd();
  if (scHit) {
    options.push({ pri: 70, d: scHit.d, prompt: shortcutPrompt(scHit), run: () => useShortcut(scHit) });
  }
  if (!mounted) {
    const hit = nearestVehicle();
    if (hit) {
      // High base priority: the market bike/cart park between the
      // two boards, and distance weighting still lets a board win
      // when the courier is standing right in front of it.
      options.push({
        pri: 78, d: hit.d,
        prompt: `E — Ride ${hit.v.name}`,
        run: () => mountVehicle(hit.v),
      });
    }
  }
  let nearestNpc = null;
  for (const n of npcs) {
    const d = dist(player.x, player.y, n.x, n.y);
    if (d < 78 && (!nearestNpc || d < nearestNpc.d)) nearestNpc = { n, d };
  }
  if (nearestNpc) {
    options.push({
      pri: 50, d: nearestNpc.d,
      prompt: `E — Talk to ${nearestNpc.n.name}`,
      run: () => talkToNpc(nearestNpc.n),
    });
  }
  // Priority wins, but distance breaks near-ties: standing on the
  // delivery cart next to the notice board should offer the cart.
  options.sort((a, b) => (b.pri - b.d * 0.16) - (a.pri - a.d * 0.16));
  return options[0] || null;
}

function talkToNpc(npc) {
  player.face = npc.x >= player.x ? 1 : -1;
  npc.face = player.x >= npc.x ? 1 : -1;
  const line = npc.lines[npc.talkCount % npc.lines.length];
  npc.talkCount++;
  startDialogue([{ npcId: npc.id, text: line }], null, () => {
    const next = npc.lines[npc.talkCount % npc.lines.length];
    npc.talkCount++;
    return { npcId: npc.id, text: next };
  });
}

// ------------------------------------------------------------------
// Input
// ------------------------------------------------------------------

const keys = new Set();

function startGame() {
  if (G.mode !== 'title') return;
  initAudio();
  G.mode = 'game';
  cam.x = player.x;
  cam.y = player.y;
  const zone = zoneAt(player.x, player.y);
  G.zoneId = zone.id;
  showBanner(zone);
  showActCard();
  toast('📦 Follow the gold light to the bakery, press E — your trail lights the town.');
  refreshRoute(true);
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    e.preventDefault();
  }
  if (e.repeat) { keys.add(k); return; }
  keys.add(k);
  initAudio();

  if (G.mode === 'title') {
    if (k === 'enter' || k === ' ') startGame();
    return;
  }

  // Wish choice swallows number keys first.
  if (G.wishChoice) {
    if (k >= '1' && k <= '3') chooseWish(Number(k) - 1);
    return;
  }

  // Menus: 1-4 choose, E / Esc close.
  if (G.menu) {
    if (k === 'e' || k === 'escape') { G.menu = null; return; }
    if (k >= '1' && k <= '4') {
      const i = Number(k) - 1;
      if (G.menu === 'board') acceptSideQuest(SIDE_QUESTS[i]);
      else if (G.menu === 'shop') buyItem(SHOP_ITEMS[i]);
    }
    return;
  }

  // Dialogue: E / Space advance, 1 / 2 are the overlay replies.
  if (G.dialogue) {
    if (k === 'e' || k === ' ' || k === 'enter') advanceDialogue();
    else if (k === '1') dialogueChoice(1);
    else if (k === '2') dialogueChoice(2);
    return;
  }

  if (k === 'm') { G.bigMap = !G.bigMap; sfx.talk(); return; }
  if (G.bigMap) {
    if (k === 'escape' || k === 'e') G.bigMap = false;
    return;
  }
  if (k === 'r') {
    G.rain = !G.rain;
    toast(G.rain ? '🌧 Rain rolls over the vale.' : '🌤 The rain eases off.');
    return;
  }
  if (k === 'n') {
    G.dayT = 0.725; // just before sunset
    toast('🌇 Dusk settles over Lanternvale.');
    return;
  }
  if (k === 'o') {
    G.overlay = !G.overlay;
    toast(G.overlay ? 'Presentation overlay on.' : 'Presentation overlay off.');
    return;
  }
  if (k === 'e') {
    const hit = currentInteraction();
    if (hit) hit.run();
    return;
  }
  if (k === ' ' || k === 'j') swingSword();
});

document.querySelectorAll('#touch button').forEach((b) => {
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: b.dataset.k }));
  });
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointerdown', (e) => {
  initAudio();
  if (G.mode === 'title') { startGame(); return; }
  if (G.dialogue || G.menu || G.bigMap || G.wishChoice || G.travel) return;
  const rect = canvas.getBoundingClientRect();
  const sx = (e.clientX - rect.left) * (VW / rect.width);
  const sy = (e.clientY - rect.top) * (VH / rect.height);
  const wx = cam.x + (sx - VW / 2) / cam.zoom;
  const wy = cam.y + (sy - VH / 2) / cam.zoom;
  player.clickTarget = {
    x: clamp(wx, 50, WORLD.w - 50),
    y: clamp(wy, 50, WORLD.h - 50),
  };
  burst(player.clickTarget.x, player.clickTarget.y, 6, '#ffe9bd', 'spark', 60, 0.5);
});

// ------------------------------------------------------------------
// Player movement, stamina, sword
// ------------------------------------------------------------------

function playerSpeed(running) {
  if (mounted) return mounted.speed;
  let speed = running ? 322 : 212;
  if (G.owned.boots) speed *= 1.15;
  if (G.teaT > 0) speed *= 1.22;
  if (G.rainAmt > 0.4) speed *= 0.94;
  return speed;
}

function updatePlayer(dt) {
  player.hurtT = Math.max(0, player.hurtT - dt);
  player.invulnT = Math.max(0, player.invulnT - dt);
  player.swingCd = Math.max(0, player.swingCd - dt);
  player.comboT = Math.max(0, player.comboT - dt);
  if (player.comboT <= 0) player.swingStage = 0;
  if (player.swingT > 0) {
    player.swingT += dt / (player.swingStage === 2 ? 0.38 : 0.3);
    if (player.swingT >= 1) player.swingT = 0;
  }
  if (player.swingQueued && player.swingCd <= 0) {
    player.swingQueued = false;
    swingSword();
  }
  if (G.teaT > 0) G.teaT -= dt;

  // Knockback always applies, even mid-dialogue.
  if (Math.abs(player.kx) > 4 || Math.abs(player.ky) > 4) {
    moveEntity(player, player.kx * dt, player.ky * dt);
    const decay = Math.exp(-7 * dt);
    player.kx *= decay;
    player.ky *= decay;
  }

  const locked = G.dialogue || G.menu || G.bigMap || G.wishChoice || G.travel;
  let mx = 0;
  let my = 0;
  if (!locked) {
    if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
    if (keys.has('d') || keys.has('arrowright')) mx += 1;
    if (keys.has('w') || keys.has('arrowup')) my -= 1;
    if (keys.has('s') || keys.has('arrowdown')) my += 1;
    if (mx !== 0 || my !== 0) player.clickTarget = null;
    else if (player.clickTarget) {
      const dx = player.clickTarget.x - player.x;
      const dy = player.clickTarget.y - player.y;
      const d = Math.hypot(dx, dy);
      if (d < 16) player.clickTarget = null;
      else { mx = dx / d; my = dy / d; }
    }
  }

  // Pulsing marker at the click-to-walk destination.
  if (player.clickTarget && rng() < dt * 9) {
    const a = rng() * TAU;
    spawnParticle({
      x: player.clickTarget.x + Math.cos(a) * 20,
      y: player.clickTarget.y + Math.sin(a) * 9,
      vx: -Math.cos(a) * 26, vy: -Math.sin(a) * 12 - 14,
      life: 0.55, color: '#ffe9bd', size: 3.6, kind: 'spark',
    });
  }

  const wantRun = keys.has('shift') && !mounted;
  player.running = Boolean(wantRun && (mx || my) && !player.exhausted
    && player.stamina > 1);
  const moving = mx !== 0 || my !== 0;
  player.moving = moving && !locked;

  // Acceleration / deceleration curves: velocity eases toward the
  // input direction instead of snapping, so starts, stops and turns
  // all carry a little weight. Mounted turns wider and slower.
  {
    const len = Math.hypot(mx, my) || 1;
    const speed = player.moving ? playerSpeed(player.running) : 0;
    const tx = player.moving ? (mx / len) * speed : 0;
    const ty = player.moving ? (my / len) * speed : 0;
    const rate = mounted ? 3.2 : (player.moving ? 11 : 13);
    const k = 1 - Math.exp(-rate * dt);
    player.vx += (tx - player.vx) * k;
    player.vy += (ty - player.vy) * k;
    if (Math.abs(player.vx) < 2) player.vx = 0;
    if (Math.abs(player.vy) < 2) player.vy = 0;
  }

  if (player.moving || Math.abs(player.vx) > 4 || Math.abs(player.vy) > 4) {
    const len = Math.hypot(mx, my) || 1;
    const speed = Math.hypot(player.vx, player.vy);
    const beforeX = player.x;
    const beforeY = player.y;
    moveEntity(player, player.vx * dt, player.vy * dt);
    if (player.x === beforeX && player.y === beforeY && player.clickTarget) {
      // Click-to-walk ran head-on into an obstacle (the fountain, a
      // wall corner): sidestep around it instead of grinding. Try
      // both perpendiculars; whichever moves wins, and the next
      // frames re-aim at the destination. Only give up if boxed in.
      const px = -my / len;
      const py = mx / len;
      const slid = moveEntity(player, px * speed * dt, py * speed * dt)
        || moveEntity(player, -px * speed * dt, -py * speed * dt);
      if (!slid) player.clickTarget = null;
    }
    if (mx !== 0) player.face = mx > 0 ? 1 : -1;
    player.phase += dt * (4 + speed * 0.032);
    if (mounted) { mounted.x = player.x; mounted.y = player.y + 16; }
    // Footstep dust / rain splashes.
    if (rng() < dt * 7) {
      spawnParticle({
        x: player.x + (rng() - 0.5) * 18, y: player.y + 16,
        vx: (rng() - 0.5) * 22, vy: -8 - rng() * 16,
        life: 0.45, size: 3.4,
        kind: G.rainAmt > 0.4 ? 'splash' : 'smoke',
        color: G.rainAmt > 0.4 ? '#9fd4e8' : 'rgba(232,217,184,.8)',
      });
    }
  }

  // Stamina: running drains, riding sips, resting refills. Hitting
  // zero exhausts the courier until a fifth of the bar is back.
  if (player.running) {
    player.stamina -= 21 * dt;
    if (player.stamina <= 0) {
      player.stamina = 0;
      player.exhausted = true;
      toast('💨 Winded — ease off a moment.');
    }
  } else if (mounted && player.moving) {
    player.stamina -= 2.2 * dt;
  } else {
    player.stamina += (player.moving ? 9 : 16) * dt;
  }
  player.stamina = clamp(player.stamina, 0, 100);
  if (player.exhausted && player.stamina > 22) player.exhausted = false;
}

function swingSword() {
  if (G.mode !== 'game' || G.dialogue || G.menu || G.bigMap || G.travel) return;
  if (mounted) return;
  if (player.swingCd > 0) {
    // Input buffer: a press just before recovery chains the combo
    // instead of being eaten.
    if (player.swingCd < 0.18) player.swingQueued = true;
    return;
  }
  // Three-stage combo: two quick cuts, then a heavier finisher.
  // Pausing between swings resets to stage one.
  const stage = player.comboT > 0 ? player.swingStage : 0;
  player.swingStage = stage;
  player.swingShown = stage;
  player.swingCd = stage === 2 ? 0.56 : 0.38;
  player.comboT = 1.15;
  player.swingT = 0.001;
  sfx.swing();
  // Small step-in lunge so attacks close distance and feel committed.
  const stepIn = stage === 2 ? 190 : 130;
  player.vx += player.face * stepIn;
  const facing = player.face > 0 ? 0 : Math.PI;
  const reach = stage === 2 ? 118 : 104;
  let hits = 0;
  for (const m of monsters) {
    if (m.dead) continue;
    const d = dist(player.x, player.y, m.x, m.y);
    if (d > reach) continue;
    const ang = Math.atan2(m.y - player.y, m.x - player.x);
    if (d > 46 && Math.abs(angleDiff(ang, facing)) > 1.3) continue;
    hitMonster(m, ang, stage);
    hits++;
  }
  if (hits > 0) {
    // Hitstop + shake scale with the combo stage and multi-hits.
    fx.hitstopT = Math.max(fx.hitstopT, stage === 2 ? 0.085 : 0.045);
    addShake(stage === 2 ? 7 : 3.5, stage === 2 ? 0.3 : 0.18);
  }
  player.swingStage = stage === 2 ? 0 : stage + 1;
  if (stage === 2) player.comboT = 0.55; // brief breath after finisher
}

function hitMonster(m, ang, stage = 0) {
  const dmg = stage === 2 ? 2 : 1;
  m.hp -= dmg;
  m.flash = 0.28;
  m.windupT = 0; // a solid hit interrupts the telegraphed lunge
  const kb = stage === 2 ? 560 : 340;
  m.kx += Math.cos(ang) * kb;
  m.ky += Math.sin(ang) * kb;
  sfx.hit();
  // Directional sparks spray away from the blade.
  for (let i = 0; i < (stage === 2 ? 16 : 9); i++) {
    const a = ang + (rng() - 0.5) * 1.5;
    const sp = 140 + rng() * 220;
    spawnParticle({
      x: m.x, y: m.y - 22,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 70,
      life: 0.32 + rng() * 0.3, color: stage === 2 ? '#ffd66e' : '#ffe9bd',
      size: 3.6, kind: 'spark',
    });
  }
  floater(m.x + (rng() - 0.5) * 26, m.y - 58,
    stage === 2 ? `-${dmg}!` : `-${dmg}`,
    stage === 2 ? '#ffd66e' : '#ffffff', stage === 2);
  if (m.hp > 0) return;
  m.dead = true;
  m.respawnT = 18;
  m.windupT = 0;
  m.lungeT = 0;
  fx.hitstopT = Math.max(fx.hitstopT, 0.1);
  addShake(8, 0.32);
  sfx.pop();
  const colors = {
    'slime-teal': '#57b6cf', 'slime-amber': '#f6a83c',
    'slime-violet': '#c99ae0', mushroom: '#e2574c', bat: '#8a7ab8',
  };
  burst(m.x, m.y - 16, 30, colors[m.kind] || '#ffd66e', 'spark', 190, 0.9);
  burst(m.x, m.y - 16, 10, '#ffd66e', 'coin', 150, 0.9);
  const coins = 4 + Math.floor(rng() * 6);
  G.coins += coins;
  sfx.coin();
  floater(m.x, m.y - 84, `+${coins} coins`);
  if (rng() < 0.26) {
    G.lanternCount++;
    G.lanternsCollected++;
    floater(m.x, m.y - 110, '+1 lantern 🏮', '#ffb35c');
    checkLanternMilestones();
  }
}

// ------------------------------------------------------------------
// NPCs: wander near home, gather at dusk, slow in rain, face talkers
// ------------------------------------------------------------------

const MARKET_FOLK = new Set(['mabel', 'pell', 'marco', 'wren']);

function updateNpcs(dt, nightAmt) {
  for (const n of npcs) {
    if (n.talking) { n.moving = false; continue; }
    const evening = nightAmt > 0.35 || G.festival;
    // At dusk the market folk drift to the plaza; everyone else
    // heads home. Rain slows everybody down.
    let anchorX = n.homeX;
    let anchorY = n.homeY;
    let radius = n.r;
    if (evening && MARKET_FOLK.has(n.id)) {
      anchorX = 1700 + (n.homeX - 1700) * 0.32;
      anchorY = 1290 + (n.homeY - 1250) * 0.32;
      radius = 130;
    } else if (evening) {
      radius = Math.min(46, n.r);
    }
    n.waitT -= dt;
    const d = dist(n.x, n.y, n.tx, n.ty);
    if (d < 12 || n.waitT < -6) {
      n.moving = false;
      if (n.waitT <= 0) {
        const a = rng() * TAU;
        const rr = Math.sqrt(rng()) * radius;
        n.tx = anchorX + Math.cos(a) * rr;
        n.ty = anchorY + Math.sin(a) * rr * 0.78;
        n.waitT = 1.6 + rng() * 3.4;
      }
      continue;
    }
    if (n.waitT > 0 && d < 60) { n.moving = false; continue; }
    const speed = (evening ? 44 : 56) * (G.rainAmt > 0.4 ? 0.62 : 1);
    const dx = (n.tx - n.x) / d;
    const dy = (n.ty - n.y) / d;
    const moved = moveEntity(n, dx * speed * dt, dy * speed * dt);
    n.moving = moved;
    if (!moved) n.waitT = 0; // pick a new spot next tick
    if (Math.abs(dx) > 0.18) n.face = dx > 0 ? 1 : -1;
    if (moved) n.phase += dt * 8;
  }
}

// ------------------------------------------------------------------
// Monsters: patrol, hop-chase, contact bump, respawn at home
// ------------------------------------------------------------------

function updateMonsters(dt) {
  for (const m of monsters) {
    m.flash = Math.max(0, m.flash - dt);
    m.attackCd = Math.max(0, m.attackCd - dt);
    if (m.dead) {
      m.respawnT -= dt;
      if (m.respawnT <= 0) {
        m.dead = false;
        m.hp = m.maxHp;
        m.x = m.homeX;
        m.y = m.homeY;
        m.windupT = 0;
        m.lungeT = 0;
        burst(m.x, m.y - 16, 12, '#c99ae0', 'spark', 90, 0.7);
      }
      continue;
    }
    // Knockback from sword hits.
    if (Math.abs(m.kx) > 4 || Math.abs(m.ky) > 4) {
      moveEntity(m, m.kx * dt, m.ky * dt);
      const decay = Math.exp(-6 * dt);
      m.kx *= decay;
      m.ky *= decay;
    }
    m.phase += dt * (m.kind === 'bat' ? 11 : 6.5);
    const toPlayer = dist(m.x, m.y, player.x, player.y);
    const aggro = G.mode === 'game' && toPlayer < 265 && !G.travel;

    // Telegraph -> lunge -> recover. The windup is the readable
    // promise: squash, "!" and a red ring, then a committed dash
    // at where the courier stood. Sidestep it and it whiffs.
    if (m.windupT > 0) {
      m.windupT -= dt;
      m.face = player.x >= m.x ? 1 : -1;
      if (m.windupT <= 0) {
        const ang = Math.atan2(player.y - m.y, player.x - m.x);
        const dash = m.kind === 'bat' ? 520 : 430;
        m.lungeVx = Math.cos(ang) * dash;
        m.lungeVy = Math.sin(ang) * dash;
        m.lungeT = 0.34;
        m.attackCd = 1.6 + rng() * 0.9;
      }
    } else if (m.lungeT > 0) {
      m.lungeT -= dt;
      moveEntity(m, m.lungeVx * dt, m.lungeVy * dt);
      const decay = Math.exp(-4.5 * dt);
      m.lungeVx *= decay;
      m.lungeVy *= decay;
      if (rng() < dt * 22) {
        spawnParticle({
          x: m.x, y: m.y + 12, vx: -m.lungeVx * 0.12, vy: -14,
          life: 0.35, size: 3.2, kind: 'smoke', color: 'rgba(232,217,184,.75)',
        });
      }
    } else if (aggro && toPlayer > 52 && toPlayer < 175 && m.attackCd <= 0
        && Math.abs(m.kx) < 60) {
      m.windupT = m.kind === 'bat' ? 0.36 : 0.48;
      floater(m.x, m.y - 78, '!', '#e2574c', true);
    } else {
      let tx;
      let ty;
      let speed;
      if (aggro) {
        // Strafe-orbit at mid range instead of beelining into the
        // blade: circle the courier, flip direction now and then,
        // and only close in when the lunge is ready.
        if (rng() < dt * 0.35) m.strafeDir *= -1;
        const ang = Math.atan2(m.y - player.y, m.x - player.x);
        const orbitR = m.attackCd > 0 ? 118 : 86;
        const oa = ang + m.strafeDir * (0.55 + 46 / Math.max(60, toPlayer));
        tx = player.x + Math.cos(oa) * orbitR;
        ty = player.y + Math.sin(oa) * orbitR * 0.82;
        speed = m.speed * 1.32;
      } else {
        m.waitT -= dt;
        if (dist(m.x, m.y, m.tx, m.ty) < 14 && m.waitT <= 0) {
          const a = rng() * TAU;
          m.tx = m.homeX + Math.cos(a) * 130 * rng();
          m.ty = m.homeY + Math.sin(a) * 100 * rng();
          m.waitT = 1 + rng() * 2.6;
        }
        tx = m.tx;
        ty = m.ty;
        speed = m.speed * 0.42;
      }
      const d = dist(m.x, m.y, tx, ty);
      if (d > 8) {
        // Hop-gait: slimes and mushrooms move in pulses, bats glide.
        const hop = m.kind === 'bat'
          ? 1
          : 0.25 + Math.max(0, Math.sin(m.phase)) * 1.15;
        const dx = (tx - m.x) / d;
        const dy = (ty - m.y) / d;
        moveEntity(m, dx * speed * hop * dt, dy * speed * hop * dt);
        if (Math.abs(dx) > 0.15) m.face = dx > 0 ? 1 : -1;
      }
    }
    // Contact: no death, no health bar — a bump costs stamina and
    // knocks the courier back, with a breath of invulnerability.
    // A connecting lunge bumps harder and shakes the camera.
    if (G.mode === 'game' && toPlayer < 44 && player.invulnT <= 0 && !G.travel) {
      const lunging = m.lungeT > 0;
      player.invulnT = 1.05;
      player.hurtT = 0.45;
      const ang = Math.atan2(player.y - m.y, player.x - m.x);
      const kb = lunging ? 520 : 360;
      player.kx += Math.cos(ang) * kb;
      player.ky += Math.sin(ang) * kb;
      player.stamina = clamp(player.stamina - (lunging ? 20 : 14), 0, 100);
      player.clickTarget = null;
      if (lunging) { addShake(6, 0.28); fx.hitstopT = Math.max(fx.hitstopT, 0.05); }
      sfx.hit();
      floater(player.x, player.y - 56, 'bumped! -stamina', '#e2574c');
      burst(player.x, player.y - 24, 10, '#e2574c', 'spark', 140, 0.55);
    }
  }
}

// ------------------------------------------------------------------
// Lanterns: drift toward the courier, then pop into the satchel
// ------------------------------------------------------------------

function checkLanternMilestones() {
  const n = G.lanternsCollected;
  if (n === 5 || n === 10 || n === 15 || n === 20) {
    toast(`🏮 ${n} paper lanterns gathered!`);
    sfx.bell();
  }
  if (n > 0 && n % 5 === 0) feedPrep('sky', 1, `${n} lanterns`);
}

function updateLanterns(dt) {
  for (const l of lanterns) {
    if (l.taken) continue;
    l.phase += dt * 2.2;
    if (G.mode !== 'game') continue;
    const d = dist(player.x, player.y, l.x, l.y);
    if (d < 118) {
      // Magnet drift: the lantern leans in, faster as it nears.
      const pull = (1 - d / 118) * 300 + 40;
      l.x += ((player.x - l.x) / (d || 1)) * pull * dt;
      l.y += ((player.y - l.y) / (d || 1)) * pull * dt;
      l.magnet = 1;
    }
    if (d < 40) {
      l.taken = true;
      G.lanternCount++;
      G.lanternsCollected++;
      sfx.pickup();
      floater(player.x, player.y - 56, '+1 lantern 🏮', '#ffb35c');
      burst(l.x, l.y - 14, 14, '#ffb35c', 'spark', 110, 0.8);
      checkLanternMilestones();
    }
  }
}

// ------------------------------------------------------------------
// Day cycle, weather, ambient particles, festival fireworks
// ------------------------------------------------------------------

function dayAmounts() {
  // Sun elevation: -1 at midnight, +1 at noon.
  const elev = Math.sin((G.dayT - 0.25) * TAU);
  const night = clamp(-elev * 1.7, 0, 1);
  const dusk = clamp(1 - Math.abs(elev) / 0.38, 0, 1)
    * (G.dayT > 0.5 ? 1 : 0.55);
  return { night, dusk: dusk * (1 - night * 0.55) };
}

function updateWorld(dt) {
  // A full day lasts about six minutes; the festival pins the night.
  if (G.festival) {
    const target = 0.97;
    let diff = target - G.dayT;
    if (diff < -0.5) diff += 1;
    G.dayT = (G.dayT + clamp(diff, -dt * 0.02, dt * 0.02) + 1) % 1;
  } else {
    G.dayT = (G.dayT + dt / 360) % 1;
  }
  G.rainAmt += clamp((G.rain ? 1 : 0) - G.rainAmt, -dt * 0.55, dt * 0.55);
  if (G.festivalCardT > 0) G.festivalCardT -= dt;

  const { night } = dayAmounts();
  const zone = zoneAt(player.x, player.y);
  if (G.mode === 'game' && zone.id !== G.zoneId) {
    G.zoneId = zone.id;
    showBanner(zone);
  }

  // Ambient drift for the current region, spawned around the camera.
  G.ambientT -= dt;
  if (G.ambientT <= 0) {
    G.ambientT = 0.14;
    const kind = night > 0.45 && zone.id === 'grove' ? 'firefly' : zone.particle;
    const colors = {
      petal: '#f2b8c6', spray: '#bfe6f2', pollen: '#f6e3a1',
      firefly: '#c8f27a', leaf: '#9ac47a',
    };
    spawnParticle({
      x: cam.x + (rng() - 0.5) * 1500,
      y: cam.y + (rng() - 0.5) * 860,
      vx: kind === 'firefly' ? (rng() - 0.5) * 30 : 14 + rng() * 26,
      vy: kind === 'firefly' ? (rng() - 0.5) * 22 : 10 + rng() * 20,
      life: 2.6 + rng() * 2.2,
      color: colors[kind] || '#ffe9bd',
      size: kind === 'firefly' ? 3.6 : 4.4,
      kind,
    });
    if (night > 0.5 && rng() < 0.5) {
      // Fireflies belong to the grove, but a few stray everywhere.
      spawnParticle({
        x: cam.x + (rng() - 0.5) * 1300,
        y: cam.y + (rng() - 0.5) * 760,
        vx: (rng() - 0.5) * 34, vy: (rng() - 0.5) * 26,
        life: 2.4 + rng() * 2, color: '#c8f27a', size: 3.4, kind: 'firefly',
      });
    }
  }

  // Rain splashes on the ground around the camera.
  if (G.rainAmt > 0.25 && rng() < G.rainAmt * 0.9) {
    spawnParticle({
      x: cam.x + (rng() - 0.5) * 1500,
      y: cam.y + (rng() - 0.5) * 860,
      vx: 0, vy: 6, life: 0.5, color: '#9fd4e8', size: 4, kind: 'splash',
    });
  }

  // Festival night keeps launching fireworks over the market.
  if (G.festival) {
    G.fireworkT -= dt;
    if (G.fireworkT <= 0) {
      G.fireworkT = 1.5 + rng() * 1.8;
      launchFirework(
        placeById.market.x + (rng() - 0.5) * 900,
        placeById.market.y - 300 - rng() * 260,
      );
    }
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.t += dt;
    if (p.t >= p.life) { particles.splice(i, 1); continue; }
    p.vy += (p.grav || 0) * dt;
    if (p.kind === 'petal' || p.kind === 'leaf') {
      p.x += Math.sin(G.time * 2.4 + p.y * 0.02) * 26 * dt;
    }
    if (p.kind === 'firefly') {
      p.vx += Math.sin(G.time * 1.7 + p.x * 0.01) * 14 * dt;
      p.vy += Math.cos(G.time * 1.3 + p.y * 0.01) * 12 * dt;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.t += dt;
    f.y -= 42 * dt;
    if (f.t > 1.7) floaters.splice(i, 1);
  }
}

// ------------------------------------------------------------------
// Route guide: dotted path from courier to objective, following the
// road network. ROADS polylines become a graph (shared endpoints are
// junctions); Dijkstra over ~35 nodes is trivially cheap and runs a
// couple of times a second as the courier moves. Short hops and
// off-road objectives fall back to a straight dotted line.
// ------------------------------------------------------------------

const roadGraph = (() => {
  const nodes = new Map(); // "x,y" -> { x, y, edges: [{to, w}] }
  const nodeFor = (x, y) => {
    const key = `${x},${y}`;
    if (!nodes.has(key)) nodes.set(key, { x, y, edges: [] });
    return nodes.get(key);
  };
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const a = nodeFor(road[i][0], road[i][1]);
      const b = nodeFor(road[i + 1][0], road[i + 1][1]);
      const w = dist(a.x, a.y, b.x, b.y);
      a.edges.push({ to: b, w });
      b.edges.push({ to: a, w });
    }
  }
  return [...nodes.values()];
})();

function nearestRoadNode(x, y) {
  let best = null;
  let bestD = Infinity;
  for (const n of roadGraph) {
    const d = dist(x, y, n.x, n.y);
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

function roadPath(fromX, fromY, toX, toY) {
  const start = nearestRoadNode(fromX, fromY);
  const goal = nearestRoadNode(toX, toY);
  if (!start || !goal) return null;
  if (start === goal) return [start];
  const distTo = new Map([[start, 0]]);
  const prev = new Map();
  const open = new Set([start]);
  while (open.size) {
    let node = null;
    let nodeD = Infinity;
    for (const n of open) {
      const d = distTo.get(n);
      if (d < nodeD) { nodeD = d; node = n; }
    }
    open.delete(node);
    if (node === goal) break;
    for (const edge of node.edges) {
      const nd = nodeD + edge.w;
      if (nd < (distTo.get(edge.to) ?? Infinity)) {
        distTo.set(edge.to, nd);
        prev.set(edge.to, node);
        open.add(edge.to);
      }
    }
  }
  if (!distTo.has(goal)) return null;
  const path = [];
  let node = goal;
  while (node) {
    path.unshift({ x: node.x, y: node.y });
    node = prev.get(node);
  }
  return path;
}

// Resample a polyline into evenly spaced dots for the guide.
function dotify(points, spacing = 88) {
  if (points.length < 2) return points;
  const dots = [{ x: points[0].x, y: points[0].y }];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = dist(a.x, a.y, b.x, b.y);
    let travelled = spacing - carry;
    while (travelled < segLen) {
      const k = travelled / segLen;
      dots.push({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) });
      travelled += spacing;
    }
    carry = (carry + segLen) % spacing;
  }
  const last = points[points.length - 1];
  dots.push({ x: last.x, y: last.y });
  return dots;
}

function refreshRoute(force = false) {
  const target = questTarget();
  G.objective = target
    ? { x: target.x, y: target.y, name: target.name }
    : null;
  if (!target) { G.route = null; return; }
  if (!force && G.routeTimer > 0) return;
  G.routeTimer = 0.6;
  const direct = dist(player.x, player.y, target.x, target.y);
  if (direct < 300) {
    G.route = dotify([
      { x: player.x, y: player.y },
      { x: target.x, y: target.y },
    ]);
    return;
  }
  const path = roadPath(player.x, player.y, target.x, target.y);
  if (!path) {
    G.route = dotify([
      { x: player.x, y: player.y },
      { x: target.x, y: target.y },
    ]);
    return;
  }
  G.route = dotify([
    { x: player.x, y: player.y },
    ...path,
    { x: target.x, y: target.y },
  ]);
}

// ------------------------------------------------------------------
// Camera
// ------------------------------------------------------------------

function updateCamera(dt) {
  if (G.mode === 'title') {
    // Slow pan across the living market behind the title.
    cam.zoom = lerp(cam.zoom, 0.72, dt * 1.5);
    cam.x = 1700 + Math.sin(G.time * 0.07) * 270;
    cam.y = 1250 + Math.cos(G.time * 0.052) * 130;
    return;
  }
  const targetZoom = mounted ? 0.74 : (player.running ? 0.765 : 0.8);
  cam.zoom = lerp(cam.zoom, targetZoom, 1 - Math.exp(-2.4 * dt));
  // Look ahead along actual velocity (not just facing) so the view
  // leads turns; exponential smoothing keeps it float-free.
  const lookX = player.x + player.face * 30 + player.vx * 0.34;
  const lookY = player.y - 18 + player.vy * 0.26;
  const k = 1 - Math.exp(-3.4 * dt);
  cam.x = lerp(cam.x, lookX, k);
  cam.y = lerp(cam.y, lookY, k);
  // Clamp so the view never strays far past the valley edge.
  const halfW = VW / cam.zoom / 2;
  const halfH = VH / cam.zoom / 2;
  cam.x = clamp(cam.x, halfW - 240, WORLD.w - halfW + 240);
  cam.y = clamp(cam.y, halfH - 200, WORLD.h - halfH + 200);
}

function viewRect() {
  const w = VW / cam.zoom;
  const h = VH / cam.zoom;
  return { x: cam.x - w / 2, y: cam.y - h / 2, w, h, zoom: cam.zoom };
}

// ------------------------------------------------------------------
// State assembly for render.js (the `S` contract) + p0/overlay states
// ------------------------------------------------------------------

function questTitleText() {
  const q = currentQuest();
  if (q) return q.tracker;
  if (G.seventhStage === 'chapel') return 'Deliver the seventh parcel to Hilltop Chapel';
  if (G.seventhStage === 'wish') return 'Make a wish';
  if (G.festival) return 'Festival Night — free roam';
  return SEVENTH.title;
}

function buildState() {
  const { night, dusk } = dayAmounts();
  const zone = zoneAt(player.x, player.y);
  const q = currentQuest();
  const target = questTarget();
  return {
    time: G.time,
    dayT: G.dayT,
    night,
    dusk,
    rainAmt: G.rainAmt,
    cam: { x: cam.x + fx.shakeX, y: cam.y + fx.shakeY, zoom: cam.zoom },
    view: viewRect(),
    player: {
      x: player.x, y: player.y, face: player.face,
      moving: player.moving, running: player.running,
      swingT: player.swingT, swingStage: player.swingShown, hurtT: player.hurtT,
      vehicle: player.vehicle, carrying: player.carrying,
      halo: player.halo,
    },
    npcs: npcs.map((n) => ({
      id: n.id, name: n.name, role: n.role, x: n.x, y: n.y,
      color: n.color, face: n.face, moving: n.moving,
      phase: n.phase, talking: n.talking,
    })),
    monsters: monsters.map((m) => ({
      kind: m.kind, x: m.x, y: m.y, hp: m.hp, maxHp: m.maxHp,
      face: m.face, phase: m.phase, flash: m.flash, dead: m.dead,
      windup: m.windupT > 0, lunge: m.lungeT > 0,
    })),
    lanterns: lanterns.map((l) => ({
      x: l.x, y: l.y, taken: l.taken, phase: l.phase,
    })),
    vehicles: vehicles.map((v) => ({
      id: v.id, name: v.name, x: v.x, y: v.y,
      color: v.color, ridden: v.ridden,
    })),
    particles,
    floaters,
    coins: G.coins,
    lanternCount: G.lanternCount,
    lanternTotal: LANTERNS.length,
    stamina: player.stamina,
    questTitle: questTitleText(),
    objectiveName: target ? target.name : (G.festival ? 'Lantern Market' : ''),
    questStage: G.questStage,
    objective: G.objective,
    route: G.route,
    banner: G.banner,
    toast: G.toast,
    dialogue: dialogueLine(),
    prompt: G.prompt,
    zoneParticle: zone.particle,
    titleT: G.titleT,
    wishChoice: G.wishChoice,
    wishOptions: SEVENTH.wishes,
    festivalCard: G.festivalCardT > 0,
    festivalText: G.wish
      ? `“${G.wish}” — and every lantern in the vale answers.`
      : 'The Night of Lanterns begins.',
    hooks: {
      worldOverlay: (ctx) => {
        drawP0World(ctx, {
          time: G.time,
          prepDone: prepDoneCount(),
          shortcuts: G.shortcuts,
          sideTargets: activeSideTargets(),
          view: viewRect(),
        }, drawLabel);
      },
    },
    // Extra context render may use if it wants it; the contract above
    // is the guaranteed surface.
    quest: q ? { title: q.title, toName: placeById[q.to].name } : null,
    festival: G.festival,
    deliveries: G.deliveries,
  };
}

function p0HudState() {
  const side = SIDE_QUESTS
    .filter((q) => G.sideState[q.id])
    .map((q) => ({
      done: G.sideState[q.id] === 'done',
      stage: G.sideState[q.id],
      title: q.title,
      targetName: sideTarget(q).name,
    }));
  let seventh = null;
  if (G.seventhStage === 'chapel') seventh = 'deliver to Hilltop Chapel';
  else if (G.seventhStage === 'wish') seventh = 'make a wish';
  else if (G.seventhStage === 'done') seventh = 'delivered';
  return {
    side,
    prep: G.prep,
    prepDone: prepDoneCount(),
    seventh,
    wish: G.wish,
  };
}

function draw() {
  const S = buildState();
  if (G.mode === 'title') {
    // Living market underneath, title art and type over it.
    drawWorld(g, S, VW, VH);
    drawTrail(g, S.cam, G.time, S.night, VW, VH);
    drawTitle(g, S, VW, VH);
    return;
  }
  drawWorld(g, S, VW, VH);
  drawTrail(g, S.cam, G.time, S.night, VW, VH);
  drawHud(g, S, VW, VH);
  if (G.overlay) {
    drawStoryStrip(g, {
      questIdx: G.questIdx,
      deliveries: G.deliveries,
      festival: G.festival,
      quests: QUESTS,
    });
  }
  // The p0 HUD (errands / prep / seventh) stays up even when the
  // presentation overlay is toggled off with O.
  drawP0Hud(g, p0HudState());
  if (G.overlay) {
    const q = currentQuest();
    drawHotbar(g, {
      questStage: G.questStage,
      quest: q
        ? { toName: placeById[q.to].name }
        : (G.seventhStage === 'chapel' ? { toName: 'Hilltop Chapel' } : null),
      coins: G.coins,
      lanternCount: G.lanternCount,
      lanternTotal: LANTERNS.length,
      festival: G.festival,
    }, VW, VH);
    drawDialogueChoices(g, {
      dialogueActive: Boolean(G.dialogue),
      deliveries: G.deliveries,
    }, VW, VH);
    drawActCard(g, { actCard: G.actCard, time: G.time }, VW, VH);
  }
  if (G.menu) {
    drawP0Menu(g, {
      menu: G.menu,
      sideState: G.sideState,
      coins: G.coins,
      lanternCount: G.lanternCount,
      owned: G.owned,
      prep: G.prep,
    }, VW, VH);
  }
  if (G.bigMap) drawBigMap(g, S, VW, VH);
}

// ------------------------------------------------------------------
// Screenshot compositions (?shot=title|p0|combat|map)
//
// Each shot freezes a composed, good-looking moment: time barely
// moves, entities hold their poses, and the first frame waits for
// the painted assets (up to three seconds) so captures never catch
// the hand-drawn fallback mid-load.
// ------------------------------------------------------------------

function shotCommon() {
  G.time = 30;
  G.banner = null;
  G.toast = null;
  G.toastQueue = [];
  G.actCard = null;
  G.dialogue = null;
  G.menu = null;
  G.prompt = null;
}

function trailFlareInn() {
  // Re-light the inn at shot time so its flare is mid-bloom.
  lightDistrict({ id: 'inn-flare', x: placeById.inn.x, y: placeById.inn.y, name: placeById.inn.name }, G.time);
}

function setupShot(name) {
  shotCommon();
  if (name === 'title') {
    G.mode = 'title';
    G.titleT = 3.2; // fade-in complete
    G.time = 2;
    G.dayT = 0.655; // golden hour over the market
    cam.x = 1738;
    cam.y = 1379;
    cam.zoom = 0.72;
    return;
  }
  G.mode = 'game';
  G.overlay = params.get('overlay') !== '0';

  if (name === 'p0') {
    // Market at golden hour, mid-story: second delivery in hand, two
    // errands active, two prep groups lit so the plaza strings glow.
    G.dayT = 0.665;
    G.questIdx = 1;
    G.questStage = 'deliver';
    G.deliveries = 1;
    G.coins = 86;
    G.lanternCount = 7;
    G.lanternsCollected = 7;
    G.sideState = { s1: 'deliver', s3: 'pickup' };
    G.prep = { light: 3, food: 2, stage: 1, music: 0, sky: 1 };
    player.x = 1680;
    player.y = 1322;
    player.face = 1;
    player.carrying = true;
    player.stamina = 88;
    cam.x = 1700;
    cam.y = 1246;
    cam.zoom = 0.8;
    refreshRoute(true);
    return;
  }

  if (name === 'combat') {
    // Firefly Grove at dusk, sword mid-swing, three monsters close
    // and hurt, sparks in the air.
    G.dayT = 0.79;
    G.questIdx = 5;
    G.questStage = 'pickup';
    G.deliveries = 5;
    G.coins = 64;
    G.lanternCount = 9;
    G.lanternsCollected = 9;
    G.sideState = { s1: 'done', s2: 'done' };
    G.prep = { light: 3, food: 2, stage: 2, music: 1, sky: 1 };
    G.shortcuts.ferry = true;
    player.x = 1732;
    player.y = 2188;
    player.face = 1;
    player.swingT = 0.45;
    player.swingShown = 2;
    player.stamina = 72;
    G.overlay = false;
    const trio = [
      { x: 1836, y: 2142, hp: 2 },
      { x: 1644, y: 2262, hp: 1 },
      { x: 1796, y: 2300, hp: 3 },
    ];
    trio.forEach((spot, i) => {
      const m = monsters[i];
      m.x = spot.x;
      m.y = spot.y;
      m.hp = spot.hp;
      m.face = spot.x > player.x ? -1 : 1;
      m.flash = i === 0 ? 0.24 : 0;
      m.windupT = i === 1 ? 0.3 : 0;
      m.phase = 1.2 + i * 1.4;
    });
    floater(monsters[0].x, monsters[0].y - 64, '-2!', '#ffd66e', true);
    floater(monsters[1].x, monsters[1].y - 84, '!', '#e2574c', true);
    burst(player.x + 62, player.y - 30, 26, '#ffe9bd', 'spark', 210, 1.0);
    burst(monsters[0].x, monsters[0].y - 20, 14, '#c99ae0', 'spark', 160, 0.9);
    for (const p of particles) p.t = p.life * rng() * 0.55;
    cam.x = 1730;
    cam.y = 2140;
    cam.zoom = 0.92;
    refreshRoute(true);
    return;
  }

  if (name === 'trail') {
    // The mechanism moment: rolls just delivered at the inn, its main
    // lantern flaring to life, the golden remembered road winding
    // back through the market to the bakery, hearts still in the air.
    G.dayT = 0.77;
    G.questIdx = 1;
    G.questStage = 'pickup';
    G.deliveries = 1;
    G.coins = 36;
    G.lanternCount = 3;
    G.lanternsCollected = 3;
    G.prep = { light: 0, food: 1, stage: 0, music: 0, sky: 0 };
    player.x = 1652;
    player.y = 1446;
    player.face = -1;
    player.carrying = false;
    seedTrail(
      [[1460, 1090], [1520, 1210], [1620, 1330], [1740, 1345], [1760, 1380], [1652, 1446]],
      [placeById.bakery, placeById.market, placeById.inn],
      G.time,
    );
    trailFlareInn();
    G.overlay = false;
    hearts(player.x - 40, player.y - 70, 7);
    burst(player.x, player.y - 60, 30, '#ffcf6e', 'spark', 190, 1.3);
    cam.x = 1756;
    cam.y = 1248;
    cam.zoom = 0.95;
    refreshRoute(true);
    return;
  }

  if (name === 'map') {
    // Big map over a bright market, route to Gullspire visible.
    G.dayT = 0.44;
    G.questIdx = 1;
    G.questStage = 'deliver';
    G.deliveries = 1;
    G.coins = 86;
    G.lanternCount = 7;
    G.lanternsCollected = 7;
    G.sideState = { s1: 'deliver' };
    G.prep = { light: 2, food: 2, stage: 1, music: 0, sky: 1 };
    player.x = 1700;
    player.y = 1310;
    player.carrying = true;
    G.bigMap = true;
    cam.x = 1700;
    cam.y = 1250;
    cam.zoom = 0.8;
    refreshRoute(true);
  }
}

// ------------------------------------------------------------------
// Main loop
// ------------------------------------------------------------------

let lastTs = null;

function frame(ts) {
  requestAnimationFrame(frame);
  if (lastTs === null) lastTs = ts;
  const rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
  lastTs = ts;

  if (SHOT) {
    // Hold the composition: only particles drift, very slowly, and
    // the first frame waits for assets (max ~3s) before painting.
    G.shotClock += rawDt;
    updateParticles(rawDt * 0.12);
    if (!assetsReady() && G.shotClock < 3) return;
    draw();
    return;
  }

  // Hitstop: the world crawls for a beat while real time (and the
  // shake decay) keeps running, so impacts land with weight.
  let dt = rawDt;
  if (fx.hitstopT > 0) {
    fx.hitstopT -= rawDt;
    dt = rawDt * 0.07;
  }
  if (fx.shakeT > 0) {
    fx.shakeT -= rawDt;
    const a = fx.shakeAmp * clamp(fx.shakeT / 0.25, 0, 1);
    fx.shakeX = (rng() - 0.5) * 2 * a;
    fx.shakeY = (rng() - 0.5) * 2 * a;
    if (fx.shakeT <= 0) { fx.shakeAmp = 0; fx.shakeX = 0; fx.shakeY = 0; }
  }
  G.time += dt;
  if (G.mode === 'title') G.titleT += dt;
  updateToast();
  updateWorld(dt);
  updateNpcs(dt, dayAmounts().night);
  updateMonsters(dt);
  updateLanterns(dt);
  updateParticles(dt);
  if (G.mode === 'game') {
    updateTravel(dt);
    updatePlayer(dt);
    updateTrail(player, G.time);
    G.routeTimer -= dt;
    refreshRoute();
    const hit = currentInteraction();
    G.prompt = hit ? hit.prompt : null;
  } else {
    G.prompt = null;
  }
  updateCamera(dt);
  draw();
}

if (SHOT) setupShot(SHOT);
requestAnimationFrame(frame);
