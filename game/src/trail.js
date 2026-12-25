// Lantern trail — "The town remembers every delivery."
// Every step the courier walks leaves a golden trace on the ground;
// traces join into the festival map the player drew themselves.
// Each completed delivery lights that district's main lantern for
// good: a warm halo + light pillar that changes how the place reads
// at dusk and on the return trip. Pure presentation layer: it never
// touches quest rules, collision or economy, and can be removed by
// dropping the three hooks in main.js (update / light / draw).
//
// Save compatibility: the base game has no save system, so the trail
// persists under its own versioned key and ignores anything else.
// Corrupt or foreign data is discarded, never thrown.

const KEY = 'lanternvale-trail-v1';
const MAX_POINTS = 900; // ~23k world units of remembered road
const STEP = 26; // world units between remembered points

const trail = {
  points: [], // [{x, y}] oldest first
  lit: {}, // placeId -> {x, y, name, since}
  loaded: false,
};

function load() {
  trail.loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data && data.v === 1 && Array.isArray(data.points)) {
      trail.points = data.points
        .filter((p) => p && isFinite(p.x) && isFinite(p.y))
        .slice(-MAX_POINTS);
      if (data.lit && typeof data.lit === 'object') trail.lit = data.lit;
    }
  } catch (e) { /* private mode / corrupt: play session-only */ }
}

let saveT = 0;
function save(now) {
  if (now - saveT < 2) return; // throttle: at most one write / 2s
  saveT = now;
  try {
    localStorage.setItem(KEY, JSON.stringify({
      v: 1,
      points: trail.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      lit: trail.lit,
    }));
  } catch (e) { /* quota / private mode: keep playing */ }
}

// Record the courier's path. Called every frame in game mode.
export function updateTrail(player, time) {
  if (!trail.loaded) load();
  if (!player.moving && !player.vehicle) return;
  const last = trail.points[trail.points.length - 1];
  if (last && Math.hypot(player.x - last.x, player.y - last.y) < STEP) return;
  trail.points.push({ x: player.x, y: player.y });
  if (trail.points.length > MAX_POINTS) {
    trail.points.splice(0, trail.points.length - MAX_POINTS);
  }
  save(time);
}

// A delivery landed: the district's main lantern lights permanently.
export function lightDistrict(place, time) {
  if (!trail.loaded) load();
  if (!place || trail.lit[place.id]) return false;
  trail.lit[place.id] = { x: place.x, y: place.y, name: place.name, since: time };
  saveT = 0;
  save(time);
  return true;
}

export function litCount() {
  return Object.keys(trail.lit).length;
}

// Screenshot / demo seeding: lay a remembered road along waypoints
// and light the given places, without touching storage.
export function seedTrail(waypoints, places, time) {
  trail.loaded = true;
  trail.points = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP));
    for (let k = 0; k < n; k++) {
      trail.points.push({
        x: a[0] + ((b[0] - a[0]) * k) / n + Math.sin(k * 0.7 + i) * 9,
        y: a[1] + ((b[1] - a[1]) * k) / n + Math.cos(k * 0.6 + i) * 7,
      });
    }
  }
  trail.lit = {};
  for (const p of places) {
    trail.lit[p.id] = { x: p.x, y: p.y, name: p.name, since: time - 4 };
  }
}

// Draw in world space. The caller passes the same camera the world
// renderer used; we re-apply its transform so the trail sits on the
// ground under buildings' roofs but over roads and grass.
export function drawTrail(g, cam, time, night, VW, VH) {
  if (!trail.loaded) load();
  const zoom = cam.zoom || 0.8;
  g.save();
  g.translate(VW / 2, VH / 2);
  g.scale(zoom, zoom);
  g.translate(-cam.x, -cam.y);

  const pts = trail.points;
  if (pts.length > 1) {
    const glow = 0.92 + night * 0.28; // readable in daylight, radiant at dusk
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // Wide soft halo pass, then a bright core: reads as light spilled
    // on the road, not a painted line.
    // Dark amber under-stroke first: on bright daytime grass the
    // gold core needs a shadow edge or it washes out entirely.
    for (const [width, style] of [
      [17, `rgba(146,84,16,${(0.34 - night * 0.14).toFixed(3)})`],
      [22, `rgba(255,196,84,${(0.26 * glow).toFixed(3)})`],
      [11, `rgba(255,205,96,${(0.5 * glow).toFixed(3)})`],
      [4.5, `rgba(255,226,150,${Math.min(1, 0.98 * glow).toFixed(3)})`],
    ]) {
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.strokeStyle = style;
      g.lineWidth = width;
      g.stroke();
    }
    // Lantern dots along the remembered road, gently breathing.
    for (let i = 0; i < pts.length; i += 3) {
      const p = pts[i];
      const tw = 0.75 + 0.25 * Math.sin(time * 2.2 + i * 0.9);
      const r = 4.6 * tw;
      const grad = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
      grad.addColorStop(0, `rgba(255,230,160,${(0.9 * glow).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255,196,84,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
      g.fill();
    }
  }

  // District main lanterns: warm halo on the ground + a light pillar
  // you can navigate home by. Newly lit ones flare, then settle.
  for (const id of Object.keys(trail.lit)) {
    const L = trail.lit[id];
    const age = Math.max(0, time - (L.since || 0));
    const flare = age < 2.5 ? 1 + (2.5 - age) * 0.55 : 1;
    const pulse = 0.92 + 0.08 * Math.sin(time * 1.8 + L.x * 0.01);
    const R = 190 * flare * pulse;
    const halo = g.createRadialGradient(L.x, L.y, 0, L.x, L.y, R);
    halo.addColorStop(0, `rgba(255,214,120,${(0.42 + night * 0.24).toFixed(3)})`);
    halo.addColorStop(0.55, 'rgba(255,190,90,0.13)');
    halo.addColorStop(1, 'rgba(255,190,90,0)');
    g.fillStyle = halo;
    g.beginPath();
    g.arc(L.x, L.y, R, 0, Math.PI * 2);
    g.fill();
    // Pillar of light above the lantern.
    const pillar = g.createLinearGradient(L.x, L.y - 300 * flare, L.x, L.y);
    pillar.addColorStop(0, 'rgba(255,224,150,0)');
    pillar.addColorStop(1, `rgba(255,224,150,${(0.20 + night * 0.14).toFixed(3)})`);
    g.fillStyle = pillar;
    g.beginPath();
    g.moveTo(L.x - 13, L.y - 6);
    g.lineTo(L.x - 30 * flare, L.y - 300 * flare);
    g.lineTo(L.x + 30 * flare, L.y - 300 * flare);
    g.lineTo(L.x + 13, L.y - 6);
    g.closePath();
    g.fill();
    // The lantern itself.
    g.fillStyle = '#ffdf9e';
    g.beginPath();
    g.arc(L.x, L.y - 26, 9 * flare, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(120,72,20,0.85)';
    g.lineWidth = 2;
    g.stroke();
  }
  g.restore();
}
