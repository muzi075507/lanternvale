// Lanternvale presentation overlay (v10, four-party narrowed scope).
//
// Display layer only: quest-tracker story strip, dialogue reply choices
// with friendship hearts, and a read-only backpack hotbar. Everything is
// derived from state the v9 core already owns (quest index/stage, coins,
// lantern count) — no new save data, no inventory, no core-loop changes.
// Independent switch: press O in game, or load with ?overlay=0.
// If this file is deleted and its three call sites in main.js removed,
// the game is exactly v9 again.

import { roundRect } from './render.js';

// Three-act story framing (systems copy pack): Q1-Q2 Act I, Q3-Q4 Act II,
// Q5-Q6 Act III. Purely a label over the existing six deliveries.
export const ACTS = [
  { title: 'Act I — First Light', line: 'Every parcel brings the light closer.' },
  { title: 'Act II — The Town Wakes', line: 'Everyone is counting on you now.' },
  { title: 'Act III — The Night of Lanterns', line: 'Carry the living light home.' },
];
export function actFor(questIdx, festival) {
  if (festival) return { title: 'Festival Night', line: 'The festival begins — because you carried the light.' };
  return ACTS[Math.min(2, Math.floor(questIdx / 2))];
}

const SANS = '"Lantern Sans","Trebuchet MS","Segoe UI",Verdana,sans-serif';
const SERIF = '"Lantern Serif",Georgia,"Times New Roman",serif';
const DISPLAY = '"Lantern Display","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif';

function panel(g, x, y, w, h, alpha = 0.88) {
  g.fillStyle = `rgba(34,26,18,${alpha})`;
  roundRect(g, x, y, w, h, 14); g.fill();
  g.strokeStyle = 'rgba(246,196,83,.75)'; g.lineWidth = 2.4;
  roundRect(g, x, y, w, h, 14); g.stroke();
}

// Story strip under the wallet panel: act title, festival countdown and
// the six-delivery checklist (Done / current / not yet). Read-only.
export function drawStoryStrip(g, st) {
  const { questIdx, deliveries, festival, quests } = st;
  const act = actFor(questIdx, festival);
  const x = 16, y = 182, w = 348, h = 84;
  panel(g, x, y, w, h, 0.66);
  g.textAlign = 'left';
  g.fillStyle = '#ffd66e';
  g.font = `700 14.5px ${DISPLAY}`;
  g.fillText('✦ ' + act.title, x + 20, y + 24);
  g.fillStyle = '#e8d9b8';
  g.font = `italic 13px ${SERIF}`;
  g.fillText(festival ? act.line
    : 'Festival in ' + (quests.length - deliveries) + ' deliveries',
    x + 20, y + 43);
  g.font = `600 10.5px ${SANS}`;
  quests.forEach((q, i) => {
    const done = i < deliveries;
    const active = i === questIdx && !festival;
    g.fillStyle = done ? '#7ac74f' : active ? '#ffd66e' : 'rgba(232,217,184,.55)';
    const short = q.title.replace(' for the Inn', '').replace(' for Gullspire', '')
      .replace(' to the Windmill', '').replace(' for Pell', '')
      .replace(' for the Festival', '').replace(' Sacks', '');
    g.fillText((done ? '✓ ' : active ? '▶ ' : '· ') + short,
      x + 20 + (i % 3) * 112, y + 64 + Math.floor(i / 3) * 18);
  });
}

// Read-only backpack hotbar: what the courier is carrying, derived from
// core state. The parcel slot is gold while a delivery is in hand.
export function drawHotbar(g, st, VW, VH) {
  const { questStage, quest, coins, lanternCount, lanternTotal, festival } = st;
  const carrying = !festival && questStage === 'deliver';
  const slots = [
    { icon: '📦', label: carrying ? 'PARCEL' : 'satchel',
      sub: carrying && quest ? '→ ' + quest.toName
        .replace('The Sleepy Otter Inn', 'the Inn').replace('Gullspire Light', 'Gullspire')
        .replace('Old Moth Windmill', 'Windmill').replace('Hilltop Chapel', 'Chapel')
        .replace('Lantern Market', 'Market').replace('Pell the Smith', 'Pell')
        : 'empty', gold: carrying },
    { icon: '🏮', label: 'lanterns', sub: lanternCount + ' / ' + lanternTotal, gold: false },
    { icon: '◉', label: 'coins', sub: String(coins), gold: false },
  ];
  slots.forEach((slot, i) => {
    const hx = VW - 224 + i * 72, hy = VH - 88;
    g.fillStyle = slot.gold ? 'rgba(74,52,16,.92)' : 'rgba(34,26,18,.82)';
    roundRect(g, hx, hy, 64, 54, 10); g.fill();
    g.strokeStyle = slot.gold ? '#ffd66e' : 'rgba(246,196,83,.65)';
    g.lineWidth = slot.gold ? 3 : 2.2;
    roundRect(g, hx, hy, 64, 54, 10); g.stroke();
    g.textAlign = 'center';
    g.font = `20px ${SANS}`;
    g.fillStyle = '#ffd66e';
    g.fillText(slot.icon, hx + 32, hy + 25);
    g.font = `700 11px ${SANS}`;
    g.fillStyle = slot.gold ? '#ffd66e' : '#e8d9b8';
    g.fillText(slot.label, hx + 32, hy + 40);
    g.font = `600 12px ${SANS}`;
    g.fillStyle = '#cbbd9d';
    g.fillText(slot.sub, hx + 32, hy + 51);
    g.textAlign = 'left';
  });
}

// Dialogue reply choices + hearts, drawn over the core dialogue box.
// Display only: pressing 1/2 swaps the line (handled in main.js), no
// friendship state is stored.
export function drawDialogueChoices(g, st, VW, VH) {
  if (!st.dialogueActive) return;
  const bx = 230, bw = VW - 460;
  const by = VH - 104 - 40;
  panel(g, bx, by, bw, 34, 0.88);
  g.textAlign = 'left';
  g.font = `700 14px ${SANS}`;
  g.fillStyle = '#ffd66e';
  g.fillText('1  On my way!', bx + 24, by + 22);
  g.fillStyle = '#e8d9b8';
  g.fillText('2  Tell me more.', bx + 180, by + 22);
  // hearts: derived from deliveries completed (town warms up as you help)
  const hearts = Math.min(5, st.deliveries);
  g.font = `700 14.5px ${SANS}`;
  for (let i = 0; i < 5; i++) {
    g.fillStyle = i < hearts ? '#e2574c' : 'rgba(255,243,214,.28)';
    g.fillText('♥', bx + bw - 128 + i * 20, by + 23);
  }
  g.fillStyle = '#cbbd9d';
  g.font = `italic 12.5px ${SERIF}`;
  g.fillText('friendship', bx + bw - 198, by + 22);
}

// Act title card: shown briefly when a new act begins (non-blocking,
// fades on its own; the world keeps running underneath).
export function drawActCard(g, st, VW, VH) {
  if (!st.actCard) return;
  const age = st.time - st.actCard.since;
  if (age > 4.6) return;
  const alpha = age < 0.6 ? age / 0.6 : age > 3.6 ? Math.max(0, (4.6 - age)) : 1;
  g.save();
  g.globalAlpha = alpha;
  g.textAlign = 'center';
  const cy = VH * 0.34;
  const wash = g.createRadialGradient(VW / 2, cy, 40, VW / 2, cy, 430);
  wash.addColorStop(0, 'rgba(20,16,10,.62)');
  wash.addColorStop(1, 'rgba(20,16,10,0)');
  g.fillStyle = wash;
  g.fillRect(VW / 2 - 460, cy - 110, 920, 220);
  try { g.letterSpacing = '4px'; } catch (e) { /* older canvas */ }
  g.fillStyle = '#ffd66e';
  g.font = `700 16px ${SANS}`;
  g.fillText(st.actCard.act.title.split(' — ')[0].toUpperCase(), VW / 2, cy - 34);
  try { g.letterSpacing = '0px'; } catch (e) { /* older canvas */ }
  g.fillStyle = '#fff6e0';
  g.font = `700 42px ${DISPLAY}`;
  g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 12; g.shadowOffsetY = 4;
  g.fillText(st.actCard.act.title.split(' — ')[1] || st.actCard.act.title, VW / 2, cy + 24);
  g.shadowBlur = 0; g.shadowOffsetY = 0;
  g.strokeStyle = 'rgba(246,196,83,.9)'; g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(VW / 2 - 240, cy + 44); g.lineTo(VW / 2 - 18, cy + 44);
  g.moveTo(VW / 2 + 18, cy + 44); g.lineTo(VW / 2 + 240, cy + 44);
  g.stroke();
  g.fillStyle = '#ffe9bd';
  g.font = `italic 17px ${DISPLAY}`;
  g.fillText(st.actCard.act.line, VW / 2, cy + 78);
  g.restore();
  g.textAlign = 'left';
}
