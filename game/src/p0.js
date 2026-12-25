// Lanternvale v13 P0 layer (hao-approved direction: main quest stays
// order-locked, side content is free). Notice board side quests,
// festival prep board, coin/lantern shop, permanent shortcuts and the
// seventh parcel letter. Data + drawing live here; main.js owns state
// transitions so the v12 core loop is untouched and v12-fallback can
// be restored by checking out that tag.

import { roundRect, iconImage } from './render.js';

export const BOARD = { x: 1588, y: 1212, name: 'Notice Board' };
export const PREP_BOARD = { x: 1816, y: 1212, name: 'Festival Prep Board' };
export const SHOP = { x: 1700, y: 1140, name: 'Festival Stall' };

// Four free side quests crossing the main route (P0 scope). Accept any
// subset, in any order, alongside the locked main chain.
export const SIDE_QUESTS = [
  { id: 's1', title: "Ivy's Brass Key", from: 'market', to: 'grove', item: 'a brass key', pay: 14,
    material: 'herbs', giver: 'ivy',
    ask: 'My brass key slipped toward the grove path. Bring it home?',
    done: 'Found it! The herb hut opens again — thank you.' },
  { id: 's2', title: "Pip's Paper Boat", from: 'windmill', to: 'dock', item: 'a paper boat', pay: 16,
    material: 'ribbon', giver: 'pip', unlocks: 'ferry',
    ask: 'Race my paper boat to the ferry dock, courier!',
    done: 'It made it! Tobin says the raft is yours whenever you need it.' },
  { id: 's3', title: 'Fen\'s First Shift', from: 'smithy', to: 'mine', item: 'a miner\'s lamp', pay: 22,
    material: 'rivets', giver: 'fen', unlocks: 'minecart',
    ask: 'Pell mended my lamp. Carry it up to Copperdeep?',
    done: 'Light underground! The old mine cart runs again, too.' },
  { id: 's4', title: "Marco's Missing Menu", from: 'inn', to: 'bakery', item: 'a menu card', pay: 15,
    material: 'buns', giver: 'marco',
    ask: 'Ask Mabel what the festival menu should say.',
    done: 'Moon buns, barley soup, seconds for couriers. Perfect.' },
];

// Festival prep: five groups. Main deliveries, side materials and
// lanterns feed them; each finished group visibly lights the market.
export const PREP_GROUPS = [
  { id: 'light', name: 'Lantern Light', need: 3, icon: '🏮' },
  { id: 'food', name: 'Festival Food', need: 2, icon: '🍞' },
  { id: 'stage', name: 'Stage & Strings', need: 2, icon: '🎀' },
  { id: 'music', name: 'Music', need: 2, icon: '🔔' },
  { id: 'sky', name: 'Night Sky', need: 2, icon: '✦' },
];
export const MATERIAL_GROUP = {
  herbs: 'music', ribbon: 'stage', rivets: 'stage', buns: 'food',
};

// Three permanent shortcuts. Ferry and mine cart unlock via side
// quests; the windmill zipline is bought with coins at either end.
export const SHORTCUTS = [
  { id: 'ferry', name: 'River Raft', a: { x: 560, y: 1850, label: 'Ferry Dock' },
    b: { x: 2620, y: 1960, label: 'Barley Shore' }, hint: "Finish Pip's Paper Boat" },
  { id: 'minecart', name: 'Mine Cart', a: { x: 1905, y: 1525, label: 'Market Siding' },
    b: { x: 2920, y: 640, label: 'Copperdeep Mine' }, hint: "Finish Fen's First Shift" },
  { id: 'zipline', name: 'Windmill Zipline', a: { x: 1180, y: 560, label: 'Old Moth Windmill' },
    b: { x: 1500, y: 2020, label: 'Firefly Grove' }, cost: 20, hint: '20 coins to rig' },
];

// Coin + lantern sinks at the festival stall.
export const SHOP_ITEMS = [
  { id: 'roll', name: 'Warm Roll', cost: 8, currency: 'coins', desc: 'restore stamina' },
  { id: 'tea', name: 'Barley Tea', cost: 10, currency: 'coins', desc: '+speed 60s' },
  { id: 'boots', name: 'Courier Boots', cost: 60, currency: 'coins', desc: '+15% speed, forever' },
  { id: 'charm', name: 'Lantern Charm', cost: 5, currency: 'lanterns', desc: 'brighter halo, forever' },
];

export const SEVENTH = {
  title: 'The Seventh Parcel',
  hook: 'One parcel. No sender. Deliver last.',
  chapel: 'Your grandmother left a blank lantern here, and a pen. "For whoever carried everyone else — write yours."',
  wishes: ['Stay.', 'Go and see.', 'Come back.'],
};

const SANS = '"Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
const DISPLAY = '"Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';

function panel(g, x, y, w, h, alpha = 0.9) {
  g.fillStyle = `rgba(34,26,18,${alpha})`;
  roundRect(g, x, y, w, h, 14); g.fill();
  g.strokeStyle = 'rgba(246,196,83,.8)'; g.lineWidth = 2.4;
  roundRect(g, x, y, w, h, 14); g.stroke();
}

// World markers: boards, stall, shortcut posts, side-quest targets.
// Drawn in world space (main.js has already applied camera transform).
export function drawP0World(g, st, label) {
  const { time, prepDone, shortcuts, sideTargets } = st;
  const post = (x, y, icon, text, gold) => {
    g.fillStyle = 'rgba(74,44,10,.85)';
    g.fillRect(x - 4, y - 6, 8, 44);
    g.fillStyle = gold ? '#f6c453' : '#e8d9b8';
    roundRect(g, x - 34, y - 52, 68, 48, 8); g.fill();
    g.strokeStyle = '#8a5a1e'; g.lineWidth = 2.4; g.stroke();
    g.font = `22px ${SANS}`; g.textAlign = 'center';
    g.fillText(icon, x, y - 20);
    label(g, text, x, y + 58, st.view);
  };
  post(BOARD.x, BOARD.y, '📌', 'Notice Board', true);
  post(PREP_BOARD.x, PREP_BOARD.y, '🏮', 'Festival Prep', prepDone >= PREP_GROUPS.length);
  post(SHOP.x, SHOP.y - 46, '◉', 'Festival Stall', false);
  for (const sc of SHORTCUTS) {
    for (const end of [sc.a, sc.b]) {
      const open = shortcuts[sc.id];
      g.fillStyle = open ? '#7ac74f' : 'rgba(120,105,85,.9)';
      g.beginPath(); g.arc(end.x, end.y - 34 + Math.sin(time * 2.4 + end.x) * 3, 13, 0, 7); g.fill();
      g.strokeStyle = '#4a3410'; g.lineWidth = 2.2; g.stroke();
      g.fillStyle = '#fff6e0'; g.font = `700 14px ${SANS}`; g.textAlign = 'center';
      g.fillText(open ? '⇄' : '🔒', end.x, end.y - 29 + Math.sin(time * 2.4 + end.x) * 3);
      label(g, sc.name, end.x, end.y + 34, st.view);
    }
    if (shortcuts[sc.id]) { // dashed link on the ground when open
      g.save();
      g.strokeStyle = 'rgba(122,199,79,.4)'; g.lineWidth = 4;
      g.setLineDash([3, 22]); g.lineCap = 'round'; g.lineDashOffset = -time * 40;
      g.beginPath(); g.moveTo(sc.a.x, sc.a.y); g.lineTo(sc.b.x, sc.b.y); g.stroke();
      g.restore();
    }
  }
  // Side targets: teal diamonds, distinct from the gold main beacon.
  for (const t of sideTargets) {
    const bob = Math.sin(time * 3 + t.x * 0.01) * 6;
    g.save();
    g.translate(t.x, t.y - 104 + bob); g.rotate(Math.PI / 4);
    g.fillStyle = '#57b6cf'; g.strokeStyle = 'rgba(20,50,60,.9)'; g.lineWidth = 2.4;
    g.fillRect(-10, -10, 20, 20); g.strokeRect(-10, -10, 20, 20);
    g.restore();
    label(g, t.name, t.x, t.y - 132 + bob, st.view);
  }
  // Prep progress lights the plaza: one string per finished group.
  if (prepDone > 0) {
    for (let s = 0; s < prepDone; s++) {
      const y0 = 1130 + s * 26;
      g.strokeStyle = 'rgba(74,44,10,.55)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(1520, y0); g.quadraticCurveTo(1700, y0 + 42, 1880, y0); g.stroke();
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const x = (1 - t) * (1 - t) * 1520 + 2 * (1 - t) * t * 1700 + t * t * 1880;
        const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * (y0 + 42) + t * t * y0;
        const glow = g.createRadialGradient(x, y + 10, 1, x, y + 10, 20);
        glow.addColorStop(0, 'rgba(255,214,110,.9)'); glow.addColorStop(1, 'rgba(255,214,110,0)');
        g.fillStyle = glow; g.beginPath(); g.arc(x, y + 10, 20, 0, 7); g.fill();
        g.fillStyle = ['#f6a83c', '#e2574c', '#ffd66e', '#7ac74f', '#57b6cf'][(i + s) % 5];
        g.beginPath(); g.ellipse(x, y + 10, 6, 8, 0, 0, 7); g.fill();
      }
    }
  }
}

// HUD panel: side quests + prep + seventh parcel, under story strip.
export function drawP0Hud(g, st) {
  const { side, prep, prepDone, seventh, wish } = st;
  const x = 16, y = 284, w = 348;
  const rows = Math.max(1, side.length);
  const h = 58 + rows * 19 + (seventh ? 22 : 0);
  panel(g, x, y, w, h, 0.66);
  g.textAlign = 'left';
  g.fillStyle = '#57b6cf'; g.font = `700 13px ${DISPLAY}`;
  g.fillText('◇ SIDE ERRANDS — free order', x + 20, y + 23);
  g.font = `600 12.5px ${SANS}`;
  if (!side.length) {
    g.fillStyle = 'rgba(232,217,184,.75)';
    g.fillText('Check the Notice Board in the market (E)', x + 20, y + 44);
  }
  side.forEach((s, i) => {
    g.fillStyle = s.done ? '#7ac74f' : '#ffe9bd';
    g.fillText((s.done ? '✓ ' : s.stage === 'pickup' ? '○ ' : '◆ ') + s.title +
      (s.done ? '' : '  → ' + s.targetName), x + 20, y + 44 + i * 19);
  });
  const py = y + 44 + rows * 19;
  g.fillStyle = '#ffd66e'; g.font = `700 12.5px ${SANS}`;
  g.fillText('🏮 Festival prep ' + prepDone + '/' + PREP_GROUPS.length + '  ' +
    PREP_GROUPS.map((gr) => (prep[gr.id] >= gr.need ? '●' : '○')).join(' '), x + 20, py);
  if (seventh) {
    g.fillStyle = '#ffb35c'; g.font = `italic 700 12.5px ${SANS}`;
    g.fillText('✉ ' + (wish ? 'Wish: "' + wish + '"' : SEVENTH.title + ' — ' + seventh), x + 20, py + 21);
  }
}

// Modal menus (board / prep / shop), keys 1-4 choose, E or Esc closes.
export function drawP0Menu(g, st, VW, VH) {
  if (!st.menu) return;
  const w = 560, h = st.menu === 'prep' ? 330 : 356;
  const x = VW / 2 - w / 2, y = VH / 2 - h / 2;
  panel(g, x, y, w, h, 0.94);
  g.textAlign = 'left';
  g.fillStyle = '#ffd66e'; g.font = `700 21px ${DISPLAY}`;
  const titles = { board: '📌 Notice Board — pick errands (1–4)',
    prep: '🏮 Festival Prep Board', shop: '◉ Festival Stall — spend coins & lanterns (1–4)' };
  g.fillText(titles[st.menu], x + 28, y + 42);
  g.font = `600 14.5px ${SANS}`;
  if (st.menu === 'board') {
    SIDE_QUESTS.forEach((q, i) => {
      const s = st.sideState[q.id];
      g.fillStyle = s === 'done' ? '#7ac74f' : s ? '#57b6cf' : '#fff3d6';
      g.fillText((i + 1) + '. ' + q.title + '  +' + q.pay + ' coins' +
        (s === 'done' ? '  ✓ done' : s ? '  (active)' : ''), x + 28, y + 84 + i * 52);
      g.fillStyle = 'rgba(232,217,184,.8)'; g.font = `italic 13px ${SANS}`;
      g.fillText('"' + q.ask + '"', x + 48, y + 106 + i * 52);
      g.font = `600 14.5px ${SANS}`;
    });
  } else if (st.menu === 'shop') {
    g.fillStyle = '#ffe9bd';
    g.fillText('You have ◉ ' + st.coins + ' coins · 🏮 ' + st.lanternCount + ' lanterns', x + 28, y + 72);
    const shopIcons = { roll: 'bread', tea: 'candle', boots: 'key', charm: 'lantern' };
    SHOP_ITEMS.forEach((it, i) => {
      const owned = st.owned[it.id];
      const ic = iconImage(shopIcons[it.id]);
      if (ic) { const ih = Math.min(40, 44 * ic.height / ic.width); g.drawImage(ic, x + w - 96, y + 86 + i * 48, ih * ic.width / ic.height, ih); }
      g.fillStyle = owned ? '#7ac74f' : '#fff3d6';
      g.fillText((i + 1) + '. ' + it.name + ' — ' + it.cost + ' ' + it.currency +
        ' · ' + it.desc + (owned ? '  ✓' : ''), x + 28, y + 112 + i * 48);
    });
  } else {
    const prepIcons = { light: 'lantern', food: 'bread', stage: 'crate', music: 'candle', sky: 'hut' };
    PREP_GROUPS.forEach((gr, i) => {
      const have = Math.min(st.prep[gr.id], gr.need);
      const ic = iconImage(prepIcons[gr.id]);
      if (ic) { const ih = Math.min(32, 36 * ic.height / ic.width); g.drawImage(ic, x + w - 64, y + 60 + i * 40, ih * ic.width / ic.height, ih); }
      g.fillStyle = have >= gr.need ? '#7ac74f' : '#fff3d6';
      g.fillText(gr.icon + ' ' + gr.name + '  ' + have + ' / ' + gr.need +
        (have >= gr.need ? '  ✓ lit' : ''), x + 28, y + 88 + i * 40);
      g.fillStyle = 'rgba(255,243,214,.25)';
      roundRect(g, x + 330, y + 74 + i * 40, 190, 12, 6); g.fill();
      g.fillStyle = '#f6c453';
      if (have) { roundRect(g, x + 330, y + 74 + i * 40, 190 * have / gr.need, 12, 6); g.fill(); }
    });
    g.fillStyle = 'rgba(232,217,184,.85)'; g.font = `italic 13.5px ${SANS}`;
    g.fillText('Deliveries, errands and lanterns feed the prep. Each finished', x + 28, y + h - 48);
    g.fillText('group strings new lights across the market plaza.', x + 28, y + h - 28);
  }
  g.fillStyle = 'rgba(232,217,184,.75)'; g.font = `600 12.5px ${SANS}`;
  g.fillText('E / Esc — close', x + w - 118, y + h - 18);
}
