// RUSTCORE — press V, enter the cockpit.
// A dual-view open-world mech game. God view commands from above:
// scan, mark weak points, launch swarm missiles, lay magnetic mines.
// First-person cockpit kills from inside: railgun into glowing cores.
// Some enemies cannot be beaten without switching views.
// Rewritten and developed in-session: world, mechs, combat, quests, HUD.
import * as THREE from 'three';

// ---------------------------------------------------------------- setup
const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.28;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8a5638);
scene.fog = new THREE.Fog(0x9a5f3a, 70, 340);
const camera = new THREE.PerspectiveCamera(
  55, innerWidth / innerHeight, 0.1, 700);

const hemi = new THREE.HemisphereLight(0xffd9b0, 0x4a2c1c, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffb36b, 2.6);
sun.position.set(-60, 80, -40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -90;
sun.shadow.camera.right = 90;
sun.shadow.camera.top = 90;
sun.shadow.camera.bottom = -90;
scene.add(sun);
const rim = new THREE.DirectionalLight(0x54e0d2, 0.75);
rim.position.set(35, 22, -60);
scene.add(rim);
const bossLight = new THREE.PointLight(0xff6a1e, 1400, 95, 1.8);
bossLight.position.set(0, 10, -34);
scene.add(bossLight);
const cyanLight = new THREE.PointLight(0x54e0d2, 650, 80, 1.9);
cyanLight.position.set(-8, 8, 14);
scene.add(cyanLight);

// ------------------------------------------------------- procedural rust
function rustTexture(base, rust, seed = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  let s = seed * 7919 + 13;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rnd() < 0.55 ? rust : base;
    g.globalAlpha = 0.08 + rnd() * 0.3;
    const r = 2 + rnd() * 26;
    g.beginPath();
    g.arc(rnd() * 256, rnd() * 256, r, 0, 7);
    g.fill();
  }
  g.globalAlpha = 0.5;
  g.strokeStyle = 'rgba(0,0,0,.55)';
  for (let i = 0; i < 26; i++) {
    g.beginPath();
    const x = rnd() * 256, y = rnd() * 256;
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 90, y + (rnd() - 0.5) * 90);
    g.stroke();
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function mat(base, rust, rough = 0.48, metal = 0.62, seed = 1) {
  return new THREE.MeshStandardMaterial({
    map: rustTexture(base, rust, seed),
    roughness: rough, metalness: metal,
  });
}
const glow = (c, i = 2) => new THREE.MeshStandardMaterial({
  color: c, emissive: c, emissiveIntensity: i,
  roughness: 0.25, metalness: 0.1,
});
const darkMetal = new THREE.MeshStandardMaterial({
  color: 0x252a2e, roughness: 0.38, metalness: 0.85,
});
const basic = (c, op = 1) => new THREE.MeshBasicMaterial({
  color: c, transparent: op < 1, opacity: op, depthWrite: op >= 1,
});

// ------------------------------------------------------------- geometry
const BOX = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const SPH = (r, w = 24, h = 16) => new THREE.SphereGeometry(r, w, h);
const CYL = (rt, rb, h, s = 16) => new THREE.CylinderGeometry(rt, rb, h, s);
const CONE = (r, h, s = 14) => new THREE.ConeGeometry(r, h, s);
const TOR = (r, t, arc = Math.PI * 2) =>
  new THREE.TorusGeometry(r, t, 12, 36, arc);
function part(parent, geo, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
let seed = 9;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rr = (a, b) => a + rnd() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ----------------------------------------------------------------- mech
// A hand-built scavenger mech from primitives: armored torso, glowing
// core, shoulder pauldrons, articulated arms and legs, antenna, backpack
// thrusters. Limbs are groups so the walk cycle can swing them.
function makeMech(palette) {
  const main = mat(palette.main, '#4c2415', 0.5, 0.6, palette.seed);
  const plate = mat(palette.plate, '#6e3b22', 0.42, 0.55, palette.seed + 1);
  const accent = mat(palette.accent, '#3a1c0e', 0.45, 0.5, palette.seed + 2);
  const coreMat = glow(palette.core, 2.4);
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 3.1;
  root.add(hips);
  part(hips, BOX(1.7, 0.9, 1.15), darkMetal, 0, 0, 0);
  part(hips, BOX(1.9, 0.35, 1.3), accent, 0, 0.42, 0);
  const torso = new THREE.Group();
  torso.position.y = 0.55;
  hips.add(torso);
  part(torso, BOX(2.3, 1.9, 1.5), main, 0, 1.05, 0);
  part(torso, BOX(2.55, 0.5, 1.7), plate, 0, 1.95, 0);
  part(torso, BOX(1.5, 1.1, 0.28), plate, 0, 1.15, 0.82, -0.12);
  part(torso, SPH(0.42), coreMat, 0, 1.12, 0.95);
  part(torso, TOR(0.58, 0.09), darkMetal, 0, 1.12, 0.92);
  part(torso, BOX(0.5, 0.22, 0.1), coreMat, -0.72, 1.72, 0.8);
  part(torso, BOX(0.5, 0.22, 0.1), coreMat, 0.72, 1.72, 0.8);
  const head = new THREE.Group();
  head.position.y = 2.45;
  torso.add(head);
  part(head, BOX(0.85, 0.7, 0.85), plate, 0, 0.25, 0);
  part(head, BOX(0.72, 0.16, 0.08), coreMat, 0, 0.32, 0.45);
  part(head, CYL(0.03, 0.03, 1.5), darkMetal, 0.34, 1.1, -0.2, 0, 0, -0.18);
  part(head, SPH(0.09), coreMat, 0.48, 1.82, -0.2);
  part(head, BOX(0.2, 0.5, 0.6), accent, -0.52, 0.25, 0);
  part(head, BOX(0.2, 0.5, 0.6), accent, 0.52, 0.25, 0);
  part(torso, BOX(1.7, 1.6, 0.7), darkMetal, 0, 1.15, -1.05);
  part(torso, CYL(0.34, 0.46, 1.1), accent, -0.62, 0.55, -1.15, 0.25);
  part(torso, CYL(0.34, 0.46, 1.1), accent, 0.62, 0.55, -1.15, 0.25);
  part(torso, SPH(0.2), coreMat, -0.62, 0.05, -1.28);
  part(torso, SPH(0.2), coreMat, 0.62, 0.05, -1.28);
  function arm(side) {
    const sh = new THREE.Group();
    sh.position.set(1.45 * side, 1.85, 0);
    torso.add(sh);
    part(sh, SPH(0.62), plate, 0.18 * side, 0.1, 0);
    part(sh, BOX(0.95, 0.7, 1.15), accent, 0.3 * side, 0.42, 0);
    part(sh, CYL(0.3, 0.36, 1.35), main, 0.22 * side, -0.75, 0);
    const el = new THREE.Group();
    el.position.set(0.22 * side, -1.42, 0);
    sh.add(el);
    part(el, SPH(0.34), darkMetal, 0, 0, 0);
    part(el, BOX(0.72, 1.25, 0.85), plate, 0, -0.62, 0.05);
    part(el, BOX(0.8, 0.4, 0.95), accent, 0, -1.05, 0.05);
    part(el, BOX(0.55, 0.55, 0.7), darkMetal, 0, -1.5, 0.1);
    return { sh, el };
  }
  const armL = arm(-1), armR = arm(1);
  function leg(side) {
    const hip = new THREE.Group();
    hip.position.set(0.62 * side, -0.35, 0);
    hips.add(hip);
    part(hip, CYL(0.42, 0.34, 1.5), main, 0, -0.75, 0);
    part(hip, BOX(0.85, 1.0, 0.3), plate, 0, -0.7, 0.42);
    const knee = new THREE.Group();
    knee.position.y = -1.5;
    hip.add(knee);
    part(knee, SPH(0.36), accent, 0, 0, 0.1);
    part(knee, CYL(0.3, 0.4, 1.35), plate, 0, -0.68, -0.05);
    part(knee, BOX(0.7, 0.9, 0.25), main, 0, -0.65, -0.42);
    part(knee, BOX(0.85, 0.32, 1.35), darkMetal, 0, -1.42, 0.22);
    part(knee, BOX(0.9, 0.18, 0.5), accent, 0, -1.3, 0.75);
    return { hip, knee };
  }
  const legL = leg(-1), legR = leg(1);
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return { mesh: root, hips, torso, head, armL, armR, legL, legR, coreMat };
}
function animateMech(unit, speed, phase, attackT) {
  const k = clamp(speed / 9, 0, 1);
  const swing = Math.sin(phase) * k;
  const lift = Math.max(0, Math.cos(phase)) * k;
  unit.legL.hip.rotation.x = swing * 0.62;
  unit.legR.hip.rotation.x = -swing * 0.62;
  unit.legL.knee.rotation.x = lift * 0.85;
  unit.legR.knee.rotation.x =
    Math.max(0, -Math.cos(phase)) * k * 0.85;
  unit.armL.sh.rotation.x = -swing * 0.5;
  unit.armR.sh.rotation.x = swing * 0.5;
  unit.armL.el.rotation.x = -0.35 - lift * 0.3;
  unit.armR.el.rotation.x = -0.35 - (1 - lift) * 0.3;
  unit.hips.position.y = 3.1 + Math.abs(Math.sin(phase)) * 0.14 * k;
  unit.torso.rotation.x = k * 0.12;
  unit.torso.rotation.y = swing * 0.08;
  if (attackT > 0) {
    const a = Math.sin((1 - attackT) * Math.PI);
    unit.armR.sh.rotation.x = -1.5 * a;
    unit.armR.el.rotation.x = -0.15 * a;
    unit.torso.rotation.y += 0.35 * a;
  }
  unit.coreMat.emissiveIntensity = 2.2 + Math.sin(phase * 0.5) * 0.5;
}

// ----------------------------------------------------------------- boss
// The furnace maw: a huge rusted guardian with a jaw, furnace core,
// shoulder smokestacks and claw arms. Its belly core is the weak point
// that only cockpit fire can reach after a god-view mine flips it.
function makeBoss() {
  const hull = mat('#7a3b26', '#33150a', 0.55, 0.6, 71);
  const plate = mat('#a85a34', '#4c2415', 0.45, 0.55, 73);
  const coreMat = glow(0xff6a1e, 3);
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 4.6;
  root.add(body);
  part(body, SPH(3.4, 28, 20), hull, 0, 0.6, 0).scale.set(1.15, 0.95, 1);
  part(body, BOX(5.6, 1.1, 4.4), plate, 0, 2.6, -0.4, 0.1);
  part(body, BOX(4.4, 0.8, 3.4), darkMetal, 0, 3.3, -0.6);
  for (let i = -2; i <= 2; i++) {
    part(body, CONE(0.42, 1.7), darkMetal, i * 1.15, 3.6, -1.9, -0.5);
    part(body, BOX(0.5, 1.3, 0.18), plate, i * 1.3, 1.9, 2.55, 0.35);
  }
  // furnace mouth: ring, teeth, jaw, glowing throat
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.6, 2.9);
  body.add(jaw);
  part(jaw, TOR(1.75, 0.34), darkMetal, 0, 0.5, 0.3);
  part(jaw, SPH(1.35), coreMat, 0, 0.45, -0.35);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    part(jaw, CONE(0.2, 0.85), plate,
      Math.cos(a) * 1.55, 0.5 + Math.sin(a) * 1.55, 0.55,
      Math.PI / 2 + Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
  }
  part(jaw, BOX(3.1, 0.55, 1.9), hull, 0, -1.35, 0.7, 0.28);
  part(jaw, BOX(0.34, 0.34, 0.1), coreMat, -1.5, 2.1, 2.2);
  part(jaw, BOX(0.34, 0.34, 0.1), coreMat, 1.5, 2.1, 2.2);
  // belly core (weak point)
  const belly = part(body, SPH(0.95), coreMat, 0, -2.5, 1.5);
  part(body, TOR(1.2, 0.16), darkMetal, 0, -2.5, 1.45, 0.5);
  // smokestacks
  for (const side of [-1, 1]) {
    part(body, CYL(0.55, 0.75, 3.6), hull, 2.9 * side, 3.4, -1.2, 0, 0, 0.16 * side);
    part(body, CYL(0.72, 0.6, 0.6), darkMetal, 3.2 * side, 5.2, -1.2);
    part(body, SPH(0.3), coreMat, 3.2 * side, 5.45, -1.2);
  }
  // claw arms
  function clawArm(side) {
    const sh = new THREE.Group();
    sh.position.set(3.6 * side, 1.4, 0.4);
    body.add(sh);
    part(sh, SPH(1.15), plate, 0.3 * side, 0, 0);
    part(sh, CYL(0.55, 0.7, 3.4), hull, 0.7 * side, -1.7, 0, 0, 0, 0.2 * side);
    const el = new THREE.Group();
    el.position.set(1.05 * side, -3.3, 0);
    sh.add(el);
    part(el, BOX(1.5, 2.0, 1.7), plate, 0, -0.9, 0.2);
    for (let i = -1; i <= 1; i++) {
      part(el, CONE(0.26, 1.6), darkMetal, i * 0.55, -2.5, 0.55, 2.7);
    }
    return { sh, el };
  }
  const armL = clawArm(-1), armR = clawArm(1);
  // pillar legs
  for (const side of [-1, 1]) {
    part(root, CYL(0.85, 1.05, 3.4), hull, 2.1 * side, 2.2, -0.4, 0, 0, 0.12 * side);
    part(root, BOX(1.9, 0.7, 2.8), darkMetal, 2.35 * side, 0.35, 0.1);
    part(root, CYL(0.6, 0.75, 3.0), plate, 1.7 * side, 2.0, -2.2, 0.3);
    part(root, BOX(1.5, 0.6, 2.2), darkMetal, 1.7 * side, 0.3, -2.7);
  }
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return { mesh: root, body, jaw, belly, armL, armR, coreMat };
}

// ---------------------------------------------------------------- world
// Four regions on one wasteland: scavenger camp (south), salt canyon
// (west), sunken factory (east), furnace arena (north, the boss).
function groundH(x, z) {
  return Math.sin(x * 0.045) * Math.cos(z * 0.038) * 1.15 +
    Math.sin((x + z) * 0.021) * 1.5;
}
const envMats = {
  conc: mat('#9a958a', '#6e3b22', 0.8, 0.12, 51),
  rust: mat('#9a5636', '#4c2415', 0.62, 0.45, 53),
  sand: mat('#c98d54', '#8a5638', 0.95, 0.02, 57),
  dark: mat('#4a4038', '#2a1a12', 0.7, 0.3, 59),
  salt: mat('#e8e0d0', '#b09a7a', 0.9, 0.05, 61),
};
const colliders = []; // {x,z,r}
function addMesh(geo, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
function solid(x, z, r) { colliders.push({ x, z, r }); }

// ground disc with vertex-color patches
{
  const geo = new THREE.CircleGeometry(190, 72);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = [];
  const cA = new THREE.Color(0xb07a48), cB = new THREE.Color(0x8a5638);
  const cC = new THREE.Color(0xd8c8a8), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, groundH(x, z) - 0.4);
    const n = Math.sin(x * 0.11) * Math.cos(z * 0.09);
    tmp.copy(cA).lerp(cB, clamp(n * 0.5 + 0.5, 0, 1));
    if (x < -45) tmp.lerp(cC, clamp((-x - 45) / 60, 0, 0.8)); // salt
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, metalness: 0.02,
    map: rustTexture('#c09060', '#7a4a2c', 99),
  }));
  ground.receiveShadow = true;
  scene.add(ground);
}
// eclipse sky: dark disc, corona ring, low sun glow
{
  const sky = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(26, 40),
    basic(0x1c1016));
  disc.position.set(-90, 95, -260);
  sky.add(disc);
  const corona = new THREE.Mesh(TOR(27.5, 1.6), basic(0xffc37a, 0.9));
  corona.position.copy(disc.position);
  sky.add(corona);
  const halo = new THREE.Mesh(TOR(33, 4), basic(0xff8a4a, 0.28));
  halo.position.copy(disc.position);
  sky.add(halo);
  for (let i = 0; i < 160; i++) { // ember stars
    const s = new THREE.Mesh(SPH(rr(0.2, 0.55), 6, 5),
      basic(i % 3 ? 0xffd9b0 : 0x54e0d2, 0.8));
    s.position.set(rr(-260, 260), rr(45, 150), rr(-280, -120));
    sky.add(s);
  }
  scene.add(sky);
}
// distant factory-city skyline silhouettes
{
  const sil = basic(0x3d2226);
  const sil2 = basic(0x2a1a22);
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rr(-0.04, 0.04);
    const d = rr(150, 185);
    const h = rr(14, 52);
    const m = new THREE.Mesh(BOX(rr(7, 16), h, rr(7, 14)),
      i % 2 ? sil : sil2);
    m.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d);
    m.rotation.y = rr(0, 3);
    scene.add(m);
    if (i % 4 === 0) {
      const stack = new THREE.Mesh(CYL(1.2, 1.8, h * 0.7), sil2);
      stack.position.set(m.position.x + 4, h * 0.8, m.position.z);
      scene.add(stack);
    }
  }
}
function tower(x, z, h, r, material) {
  const y = groundH(x, z);
  addMesh(CYL(r * 0.8, r, h, 10), material, x, y + h / 2, z);
  addMesh(TOR(r * 0.95, 0.16), darkMetal, x, y + h * 0.72, z, Math.PI / 2);
  addMesh(CONE(r * 1.25, r * 1.1, 10), envMats.rust, x, y + h + r * 0.5, z);
  addMesh(SPH(0.22), glow(0xff5a36, 2), x, y + h + r * 1.15, z);
  solid(x, z, r + 0.6);
}
function ruin(x, z, w, h, d, ry) {
  const y = groundH(x, z);
  addMesh(BOX(w, h, d), envMats.conc, x, y + h / 2 - 0.3, z, 0, ry, rr(-0.03, 0.03));
  addMesh(BOX(w * 0.7, h * 0.35, d * 0.8), envMats.rust,
    x + rr(-1, 1), y + h + h * 0.12, z, 0, ry + 0.2);
  for (let i = 0; i < 3; i++) {
    addMesh(BOX(0.7, 0.9, 0.1), glow(0xffb35c, 1.4),
      x + Math.sin(ry) * (d / 2 + 0.06) + rr(-w / 3, w / 3),
      y + rr(1.5, h - 1), z + Math.cos(ry) * (d / 2 + 0.06), 0, ry);
  }
  solid(x, z, Math.max(w, d) * 0.62);
}
function rock(x, z, s, material) {
  const y = groundH(x, z);
  const m = addMesh(new THREE.DodecahedronGeometry(s, 0), material,
    x, y + s * 0.45, z, rr(0, 3), rr(0, 3), rr(0, 3));
  m.scale.y = rr(0.7, 1.5);
  solid(x, z, s * 0.95);
}
function wreck(x, z, ry) { // dead mech husk half-buried
  const y = groundH(x, z);
  addMesh(BOX(2.4, 1.8, 1.6), envMats.rust, x, y + 0.7, z, 0.4, ry, 0.3);
  addMesh(SPH(0.5), darkMetal, x + 1.6, y + 0.4, z + 0.8);
  addMesh(CYL(0.3, 0.4, 2.6), envMats.dark, x - 1.8, y + 0.5, z - 0.6, 1.2, 0, 0.6);
  addMesh(BOX(0.9, 0.3, 1.4), darkMetal, x + 0.6, y + 0.25, z - 1.7, 0, ry);
  solid(x, z, 2.2);
}
function lampPost(x, z, color) {
  const y = groundH(x, z);
  addMesh(CYL(0.09, 0.13, 4.6), darkMetal, x, y + 2.3, z);
  addMesh(SPH(0.3), glow(color, 2.2), x, y + 4.75, z);
  addMesh(CONE(0.55, 0.5, 8), envMats.rust, x, y + 5.15, z);
  const l = new THREE.PointLight(color, 60, 22, 1.9);
  l.position.set(x, y + 4.7, z);
  scene.add(l);
  solid(x, z, 0.5);
}
const beacons = [], smokes = [], lavaCracks = [], fans = [];
function beacon(x, z, color) {
  const y = groundH(x, z);
  addMesh(CYL(0.5, 0.8, 1.6, 8), darkMetal, x, y + 0.8, z);
  const orb = addMesh(SPH(0.42), glow(color, 2.6), x, y + 2.1, z);
  const beamM = addMesh(CYL(0.16, 0.5, 26, 8), basic(color, 0.16),
    x, y + 15, z);
  beacons.push({ orb, beam: beamM, x, z });
  solid(x, z, 1);
}
function smokeStack(x, z, h) {
  const y = groundH(x, z);
  addMesh(CYL(1.1, 1.7, h, 12), envMats.rust, x, y + h / 2, z);
  addMesh(TOR(1.25, 0.2), darkMetal, x, y + h, z, Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const puff = addMesh(SPH(rr(0.9, 1.6), 10, 8),
      basic(0x6a5548, 0.34), x, y + h + i * 1.7, z);
    smokes.push({ puff, x, y: y + h, z, t: i / 6 });
  }
  solid(x, z, 2);
}
function lavaCrack(x, z, len, ry) {
  const y = groundH(x, z);
  const m = addMesh(BOX(len, 0.12, 0.55), glow(0xff5a1e, 2.6),
    x, y + 0.06, z, 0, ry);
  lavaCracks.push(m);
  addMesh(BOX(len * 0.6, 0.1, 0.3), glow(0xffb35c, 2.2),
    x + rr(-1, 1), y + 0.08, z + rr(-0.6, 0.6), 0, ry + 0.5);
}
function fanTower(x, z) {
  const y = groundH(x, z);
  addMesh(CYL(0.35, 0.55, 9, 8), envMats.dark, x, y + 4.5, z);
  const hub = new THREE.Group();
  hub.position.set(x, y + 9.2, z + 0.5);
  scene.add(hub);
  part(hub, SPH(0.45), darkMetal, 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const blade = part(hub, BOX(0.5, 3.6, 0.1), envMats.rust, 0, 1.9, 0);
    const holder = new THREE.Group();
    holder.rotation.z = (i / 3) * Math.PI * 2;
    hub.add(holder);
    holder.add(blade);
    blade.position.set(0, 1.9, 0);
  }
  fans.push(hub);
  solid(x, z, 1);
}
// --- region dressing
// scavenger camp (south)
tower(-14, 26, 13, 2.6, envMats.rust);
tower(16, 30, 10, 2.2, envMats.conc);
ruin(-22, 14, 8, 6, 7, 0.4);
ruin(20, 16, 7, 5, 6, -0.3);
ruin(4, 38, 10, 7, 8, 0.1);
wreck(-8, 18, 0.7);
wreck(12, 8, 2.1);
lampPost(-5, 12, 0xffb35c);
lampPost(7, 20, 0x54e0d2);
lampPost(-16, 32, 0xffb35c);
beacon(0, 24, 0x54e0d2);
fanTower(-26, 30);
// salt canyon (west)
for (let i = 0; i < 16; i++) {
  rock(rr(-105, -48), rr(-55, 55), rr(2, 6.5), envMats.salt);
}
tower(-62, -18, 16, 3, envMats.salt);
ruin(-74, 12, 9, 8, 7, 0.9);
wreck(-56, 26, 1.4);
beacon(-66, 2, 0xffb35c);
lampPost(-52, -6, 0x54e0d2);
// sunken factory (east)
smokeStack(58, -22, 22);
smokeStack(70, -8, 17);
smokeStack(52, 6, 14);
ruin(64, 18, 12, 9, 9, -0.2);
ruin(48, -34, 9, 7, 8, 0.5);
tower(78, 26, 15, 2.8, envMats.dark);
wreck(44, -14, 2.8);
beacon(60, -2, 0xff5a36);
fanTower(84, -20);
lampPost(50, 14, 0xffb35c);
// furnace arena (north)
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2;
  const x = Math.cos(a) * 30, z = -40 + Math.sin(a) * 30;
  addMesh(CYL(0.7, 1.0, rr(5, 9), 8), envMats.dark, x, groundH(x, z) + 3, z);
  addMesh(SPH(0.34), glow(0xff6a1e, 2.4), x, groundH(x, z) + rr(6, 9.4), z);
  solid(x, z, 1.3);
}
for (let i = 0; i < 9; i++) {
  lavaCrack(rr(-26, 26), rr(-66, -16), rr(4, 11), rr(0, 3));
}
smokeStack(-30, -58, 19);
smokeStack(32, -60, 16);
beacon(0, -14, 0xff6a1e);
// scattered rocks, wrecks, dead trees everywhere
for (let i = 0; i < 70; i++) {
  const x = rr(-120, 120), z = rr(-95, 70);
  if (Math.hypot(x, z - 6) < 14) continue;
  rock(x, z, rr(0.7, 2.6), i % 3 ? envMats.rust : envMats.dark);
}
for (let i = 0; i < 26; i++) {
  const x = rr(-110, 110), z = rr(-85, 60);
  const y = groundH(x, z);
  addMesh(CYL(0.14, 0.34, rr(2.6, 4.6), 6), envMats.dark, x, y + 1.8, z,
    rr(-0.2, 0.2), 0, rr(-0.25, 0.25));
  addMesh(CYL(0.05, 0.1, 1.8, 5), envMats.dark, x + 0.7, y + 3.4, z,
    0, 0, -0.9);
  addMesh(CYL(0.05, 0.1, 1.5, 5), envMats.dark, x - 0.6, y + 3.8, z,
    0.4, 0, 0.9);
}
// drifting embers
const EMBERS = 420;
const emberGeo = new THREE.BufferGeometry();
{
  const p = new Float32Array(EMBERS * 3);
  for (let i = 0; i < EMBERS; i++) {
    p[i * 3] = rr(-90, 90);
    p[i * 3 + 1] = rr(0.5, 26);
    p[i * 3 + 2] = rr(-90, 60);
  }
  emberGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
}
const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({
  color: 0xffb35c, size: 0.32, transparent: true, opacity: 0.85,
}));
scene.add(embers);

// --------------------------------------------------------------- actors
const player = makeMech({
  main: '#66704f', plate: '#d8d2c4', accent: '#ff5a36',
  core: 0x54e0d2, seed: 3,
});
scene.add(player.mesh);
// railgun in the right fist
const gun = new THREE.Group();
gun.position.set(0, -1.55, 0.35);
player.armR.el.add(gun);
part(gun, BOX(0.34, 0.44, 2.3), darkMetal, 0, 0, 0.7);
part(gun, CYL(0.09, 0.09, 1.7), glow(0x54e0d2, 2.2), 0, 0.1, 1.5, Math.PI / 2);
part(gun, BOX(0.5, 0.6, 0.7), mat('#ff5a36', '#3a1c0e', 0.45, 0.5, 8), 0, -0.1, -0.35);
part(gun, TOR(0.3, 0.07), glow(0x54e0d2, 1.8), 0, 0.05, 1.15);
part(gun, TOR(0.3, 0.07), glow(0x54e0d2, 1.8), 0, 0.05, 1.75);

const boss = makeBoss();
boss.mesh.position.set(1.5, groundH(1.5, -40), -40);
boss.mesh.scale.setScalar(1.28);
boss.mesh.rotation.y = 0.08;
scene.add(boss.mesh);

// enemy roster: kinds teach the view-switch lesson
//  crawler - plain melee, either view
//  warden  - shielded front; god-view mine flips it, belly core opens
//  spitter - ranged, keeps distance, weak to missiles
//  brute   - slow, huge stagger bar, heat weapon melts it
const ENEMY_KINDS = {
  crawler: { hp: 420, speed: 4.6, dmg: 26, scale: 0.92, range: 4.2,
    palette: { main: '#8a3d2c', plate: '#5c4634', accent: '#ffb35c', core: 0xff6a1e, seed: 13 } },
  warden: { hp: 900, speed: 3.1, dmg: 40, scale: 1.12, range: 5,
    palette: { main: '#2e5a5e', plate: '#8d8a80', accent: '#54e0d2', core: 0xffb35c, seed: 23 } },
  spitter: { hp: 340, speed: 3.8, dmg: 20, scale: 0.85, range: 26,
    palette: { main: '#5e4a7a', plate: '#9a8ab0', accent: '#c39aff', core: 0xc39aff, seed: 31 } },
  brute: { hp: 1500, speed: 2.4, dmg: 62, scale: 1.35, range: 5.6,
    palette: { main: '#6e2a1e', plate: '#3d2c24', accent: '#ff5a36', core: 0xff3b1e, seed: 37 } },
};
const enemies = [];
function spawnEnemy(kind, x, z) {
  const def = ENEMY_KINDS[kind];
  const unit = makeMech(def.palette);
  unit.mesh.scale.setScalar(def.scale);
  unit.mesh.position.set(x, groundH(x, z), z);
  scene.add(unit.mesh);
  const shield = kind === 'warden'
    ? part(unit.torso, new THREE.SphereGeometry(2.6, 18, 12, 0, Math.PI * 2, 0, 1.9),
        basic(0x54e0d2, 0.2), 0, 1.1, 0.4)
    : null;
  const e = {
    kind, def, unit, hp: def.hp, hpMax: def.hp, stagger: 0,
    phase: rr(0, 6), speedNow: 0, attackCd: rr(0.4, 1.4),
    flipped: 0, marked: 0, dead: false, deathT: 0, shield,
    home: new THREE.Vector3(x, 0, z),
  };
  enemies.push(e);
  return e;
}
spawnEnemy('crawler', -12, -2);
spawnEnemy('crawler', 14, 2);
spawnEnemy('warden', -4, -22);
spawnEnemy('spitter', 24, -18);
spawnEnemy('crawler', -38, 10);
spawnEnemy('warden', -58, -8);
spawnEnemy('spitter', -70, 20);
spawnEnemy('brute', 56, -16);
spawnEnemy('crawler', 46, 8);
spawnEnemy('spitter', 66, 24);
spawnEnemy('warden', 10, -30);
spawnEnemy('brute', -18, -52);

// NPCs: five scavengers with services
const NPCS = [
  { name: '老扳手 · 修理工', x: 3.5, z: 14, color: 0xffb35c,
    palette: { main: '#2e6b6e', plate: '#d8d2c4', accent: '#ffb35c', core: 0xffb35c, seed: 41 },
    lines: ['铁鸦又冒烟了？按 H 用修复药剂，或者在我这儿补满装甲。',
      '守卫者正面有盾，上帝视角按 E 埋磁雷，翻过来打肚子！',
      '熔炉巨口在北边。先把五章委托做完再去送死。'] },
  { name: '盐婆婆 · 补给商', x: -58, z: 4, color: 0x54e0d2,
    palette: { main: '#8d8a80', plate: '#e8e0d0', accent: '#54e0d2', core: 0x54e0d2, seed: 43 },
    lines: ['盐原的风能把装甲磨薄。能量电池按 G 用，别省。',
      '喷吐者在远处放冷枪，上帝视角 Q 扫描后导弹招呼。',
      '锈核碎片是硬通货，攒够了去营地换武器。'] },
  { name: '炉心 · 锻造师', x: 56, z: 12, color: 0xff5a36,
    palette: { main: '#6e2a1e', plate: '#a85a34', accent: '#ff5a36', core: 0xff6a1e, seed: 47 },
    lines: ['六把枪六种脾气：1 磁轨 2 散射 3 电弧 4 热熔 5 冰霜 6 蜂群。',
      '蛮兽怕热，热熔枪贴脸烧；电弧专治扎堆的爬行者。',
      '热量条满了会过载停火，留三分余量。'] },
  { name: '哑巴哨兵', x: -20, z: 30, color: 0xc39aff,
    palette: { main: '#4a4038', plate: '#8d8a80', accent: '#c39aff', core: 0xc39aff, seed: 53 },
    lines: ['（他指了指北方，又指了指你的驾驶舱。）',
      '（他在沙地上画了一个 V，又画了一只眼睛。）'] },
  { name: '乌鸦信使', x: 18, z: -12, color: 0xffd9b0,
    palette: { main: '#252a2e', plate: '#66704f', accent: '#ffd9b0', core: 0xffd9b0, seed: 59 },
    lines: ['委托按 N 推进章节，每章都有赏金。',
      '上帝视角看得远，驾驶舱打得准——切换本身就是武器。',
      '小地图在右上角，红点是敌人，金点是委托。'] },
];
for (const n of NPCS) {
  n.unit = makeMech(n.palette);
  n.unit.mesh.scale.setScalar(0.88);
  n.unit.mesh.position.set(n.x, groundH(n.x, n.z), n.z);
  n.unit.mesh.rotation.y = rr(0, 6.28);
  scene.add(n.unit.mesh);
  n.ring = addMesh(TOR(2.4, 0.07), glow(n.color, 1.6),
    n.x, groundH(n.x, n.z) + 0.25, n.z, Math.PI / 2);
  n.phase = rr(0, 6);
  n.line = 0;
  solid(n.x, n.z, 1.4);
}

// ---------------------------------------------------------------- state
const S = {
  hp: 820, hpMax: 1000, en: 64, enMax: 100, heat: 18,
  bossHp: 7200, bossMax: 10000, bossStagger: 0, bossPhase: 1,
  weapon: 0, combo: 0, comboT: 0, kills: 0, shards: 12,
  chapter: 0, scanned: 0, overheat: 0, shake: 0, hitstop: 0,
  view: params.get('view') || 'god',
};
const WEAPONS = [
  { name: '磁轨炮', dmg: 150, cd: 0.42, heat: 13, color: 0x54e0d2, speed: 0 },
  { name: '散射炮', dmg: 42, cd: 0.8, heat: 16, color: 0xffb35c, pellets: 7 },
  { name: '电弧枪', dmg: 85, cd: 0.55, heat: 12, color: 0xc39aff, chain: 3 },
  { name: '热熔枪', dmg: 34, cd: 0.12, heat: 4, color: 0xff5a1e, stream: true },
  { name: '冰霜枪', dmg: 70, cd: 0.5, heat: 9, color: 0x9ae8ff, slow: 0.45 },
  { name: '蜂群巢', dmg: 60, cd: 1.1, heat: 20, color: 0xffd9b0, swarm: 5 },
];
const CHAPTERS = [
  '第一章 · 营地清剿：击退营地附近的爬行者（0/2）',
  '第二章 · 盐原信标：前往西边盐原，与盐婆婆会合',
  '第三章 · 工厂锻造：在东边工厂找炉心升级武器',
  '第四章 · 守卫者试炼：用磁雷翻倒一名盾卫者',
  '第五章 · 熔炉巨口：北上竞技场，终结锈核守卫',
];
const BAG = [
  ['✚', '修复药剂', 3, 'H 使用'], ['⚡', '能量电池', 4, 'G 使用'],
  ['◆', '锈核碎片', 12, '货币'], ['⬢', '磁雷', 6, 'E 埋设'],
  ['➶', '蜂群导弹', 8, 'Q 发射'], ['✦', '核心电池', 1, '任务道具'],
];

// ------------------------------------------------------------------- fx
const fx = []; // {obj, vel, life, max, grav, spin}
const fxLight = new THREE.PointLight(0x54e0d2, 0, 42, 1.8);
scene.add(fxLight);
function addFx(obj, vel, life, grav = 0, spin = 0) {
  scene.add(obj);
  fx.push({ obj, vel, life, max: life, grav, spin });
}
function tracer(from, to, color, r = 0.09, life = 0.34) {
  const dir = to.clone().sub(from);
  const len = dir.length();
  const m = new THREE.Mesh(CYL(r, r, len, 6), basic(color, 0.92));
  m.position.copy(from).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.normalize());
  addFx(m, new THREE.Vector3(), life);
  const head = new THREE.Mesh(SPH(r * 2.6, 10, 8), glow(color, 3));
  head.position.copy(to);
  addFx(head, new THREE.Vector3(), life * 0.8);
}
function burst(at, color, n = 30, speed = 11, size = 0.16) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(BOX(size, size, size), glow(color, 2.2));
    m.position.copy(at);
    const v = new THREE.Vector3(rr(-1, 1), rr(-0.4, 1.2), rr(-1, 1))
      .normalize().multiplyScalar(speed * rr(0.35, 1));
    addFx(m, v, rr(0.35, 0.9), -16, rr(-9, 9));
  }
  fxLight.color.set(color);
  fxLight.position.copy(at);
  fxLight.intensity = 900;
}
function shockwave(at, color) {
  const m = new THREE.Mesh(TOR(0.6, 0.14), basic(color, 0.85));
  m.position.copy(at).y += 0.3;
  m.rotation.x = Math.PI / 2;
  addFx(m, new THREE.Vector3(), 0.55);
  m.userData.grow = 26;
}
function muzzle(at, color) {
  const m = new THREE.Mesh(SPH(0.42, 10, 8), glow(color, 3.2));
  m.position.copy(at);
  addFx(m, new THREE.Vector3(), 0.12);
  fxLight.color.set(color);
  fxLight.position.copy(at);
  fxLight.intensity = 500;
}
const dmgLayer = document.createElement('div');
dmgLayer.style.cssText =
  'position:fixed;inset:0;pointer-events:none;z-index:6;overflow:hidden';
document.body.appendChild(dmgLayer);
const dmgNums = [];
function dmgNumber(worldPos, text, crit = false) {
  const el = document.createElement('div');
  el.textContent = text;
  el.style.cssText = 'position:absolute;font-weight:800;' +
    `font-size:${crit ? 30 : 19}px;color:${crit ? '#ffd24a' : '#ffe9d2'};` +
    'text-shadow:0 2px 6px #000;transform:translate(-50%,-50%)';
  dmgLayer.appendChild(el);
  dmgNums.push({ el, pos: worldPos.clone(), life: 0.95 });
}
// homing projectiles (swarm missiles, spitter shots)
const projectiles = [];
function launchProjectile(from, target, color, dmg, friendly) {
  const m = new THREE.Mesh(CONE(0.22, 1.1, 8), glow(color, 2.6));
  m.position.copy(from);
  scene.add(m);
  projectiles.push({
    mesh: m, target, dmg, friendly, color,
    vel: new THREE.Vector3(rr(-3, 3), 13, rr(-3, 3)), life: 6,
  });
}
const mines = [];
function layMine(at) {
  const m = new THREE.Group();
  m.position.copy(at);
  part(m, CYL(0.65, 0.85, 0.4, 10), darkMetal, 0, 0.2, 0);
  part(m, SPH(0.3), glow(0xff5a36, 2.6), 0, 0.55, 0);
  part(m, TOR(2.6, 0.05), basic(0xff5a36, 0.4), 0, 0.12, 0, Math.PI / 2);
  scene.add(m);
  mines.push({ mesh: m, at: at.clone(), armT: 0.5, pulse: 0 });
}

// ------------------------------------------------------------------ HUD
// Slim translucent collapsible HUD: center of the screen stays clear.
const $ = id => document.getElementById(id);
const uiStyle = document.createElement('style');
uiStyle.textContent = `
#panel{position:fixed;left:18px;top:96px;z-index:7;color:#ffe9d2;
 background:rgba(16,10,8,.52);border:1px solid rgba(255,179,92,.35);
 border-radius:10px;padding:10px 13px;font-size:13px;line-height:1.65;
 backdrop-filter:blur(3px);max-width:300px}
#panel b{color:#ffb35c;letter-spacing:1px}
#quest{color:#9ae8ff}
#weapons{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);
 z-index:7;display:flex;gap:6px}
.wslot{width:64px;text-align:center;color:#ffe9d2;font-size:12px;
 background:rgba(16,10,8,.52);border:1px solid rgba(255,179,92,.3);
 border-radius:8px;padding:6px 2px}
.wslot.on{border-color:#54e0d2;color:#54e0d2;background:rgba(8,30,32,.6)}
#bag{position:fixed;right:18px;top:96px;z-index:7;color:#ffe9d2;
 background:rgba(16,10,8,.55);border:1px solid rgba(84,224,210,.35);
 border-radius:10px;padding:10px 13px;font-size:13px;display:none;
 min-width:190px;line-height:1.8}
#toast{position:fixed;left:50%;top:18%;transform:translateX(-50%);
 z-index:8;color:#fff;font-size:19px;font-weight:700;letter-spacing:1px;
 text-shadow:0 2px 10px #000;opacity:0;transition:opacity .25s;
 pointer-events:none;text-align:center;max-width:80vw}
#dlg{position:fixed;left:50%;bottom:104px;transform:translateX(-50%);
 z-index:8;width:min(560px,86vw);color:#ffe9d2;display:none;
 background:rgba(12,8,6,.66);border:1px solid rgba(255,179,92,.45);
 border-radius:12px;padding:12px 16px;font-size:15px;line-height:1.6}
#dlg b{color:#ffb35c}
#combo{position:fixed;right:26px;top:38%;z-index:7;color:#ffd24a;
 font-size:30px;font-weight:900;text-shadow:0 2px 10px #000;display:none}
#minimap{position:fixed;right:18px;top:18px;z-index:7;border-radius:50%;
 border:2px solid rgba(84,224,210,.5);background:rgba(10,14,14,.55)}
#viewtag{position:fixed;left:50%;top:76px;transform:translateX(-50%);
 z-index:7;color:#54e0d2;font-size:13px;letter-spacing:3px;
 text-shadow:0 2px 8px #000}
.heatbar{height:8px;background:#0009;border:1px solid #ff8a4a88;margin-top:4px}
.heatbar i{display:block;height:100%;background:linear-gradient(90deg,#ffb35c,#ff3b1e)}
`;
document.head.appendChild(uiStyle);
const panel = document.createElement('div');
panel.id = 'panel';
panel.innerHTML =
  '<b>委托</b> <span id="quest"></span><br>' +
  '击毁 <span id="kills">0</span> · 锈核碎片 ◆<span id="shards">12</span><br>' +
  '热量<div class="heatbar"><i id="heatfill" style="width:18%"></i></div>' +
  '<span style="opacity:.85">Q 扫描/蜂群 · E 磁雷 · F 对话 · B 背包<br>' +
  '1–6 武器 · H 修复 · G 能量 · N 章节 · U 界面 · M 静音</span>';
document.body.appendChild(panel);
const weaponsBar = document.createElement('div');
weaponsBar.id = 'weapons';
document.body.appendChild(weaponsBar);
const bagEl = document.createElement('div');
bagEl.id = 'bag';
document.body.appendChild(bagEl);
const toastEl = document.createElement('div');
toastEl.id = 'toast';
document.body.appendChild(toastEl);
const dlgEl = document.createElement('div');
dlgEl.id = 'dlg';
document.body.appendChild(dlgEl);
const comboEl = document.createElement('div');
comboEl.id = 'combo';
document.body.appendChild(comboEl);
const viewTag = document.createElement('div');
viewTag.id = 'viewtag';
document.body.appendChild(viewTag);
const minimap = document.createElement('canvas');
minimap.id = 'minimap';
minimap.width = minimap.height = 132;
document.body.appendChild(minimap);
const mm = minimap.getContext('2d');

function renderBag() {
  bagEl.innerHTML = '<b style="color:#54e0d2">背包</b><br>' +
    BAG.map(x => `${x[0]} ${x[1]} ×${x[2]} <span style="opacity:.7">${x[3]}</span>`)
      .join('<br>');
}
let toastTimer = 0;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.style.opacity = 0, 2600);
}
function renderUI() {
  $('quest').textContent = CHAPTERS[S.chapter];
  $('kills').textContent = S.kills;
  $('shards').textContent = S.shards;
  $('heatfill').style.width = clamp(S.heat, 0, 100) + '%';
  const bars = document.querySelectorAll('#bars .bar i');
  if (bars[0]) bars[0].style.width = clamp(S.hp / S.hpMax * 100, 0, 100) + '%';
  if (bars[1]) bars[1].style.width = clamp(S.en / S.enMax * 100, 0, 100) + '%';
  const bb = document.querySelector('#bossbar .bar i');
  if (bb) bb.style.width = clamp(S.bossHp / S.bossMax * 100, 0, 100) + '%';
  weaponsBar.innerHTML = WEAPONS.map((w, i) =>
    `<div class="wslot${i === S.weapon ? ' on' : ''}">${i + 1}<br>${w.name}</div>`
  ).join('');
  viewTag.textContent = S.view === 'god'
    ? '— 上帝视角 · 指挥 —' : '— 驾驶舱 · 猎杀 —';
  comboEl.style.display = S.combo >= 3 ? 'block' : 'none';
  comboEl.textContent = S.combo + ' 连击';
  renderBag();
}
function drawMinimap() {
  const c = 66, scale = 0.55;
  mm.clearRect(0, 0, 132, 132);
  mm.fillStyle = 'rgba(20,26,24,.6)';
  mm.beginPath(); mm.arc(c, c, 64, 0, 7); mm.fill();
  const dot = (x, z, color, r) => {
    const dx = (x - playerPos.x) * scale, dz = (z - playerPos.z) * scale;
    if (Math.hypot(dx, dz) > 62) return;
    mm.fillStyle = color;
    mm.beginPath(); mm.arc(c + dx, c + dz, r, 0, 7); mm.fill();
  };
  for (const e of enemies) {
    if (!e.dead) dot(e.unit.mesh.position.x, e.unit.mesh.position.z,
      e.marked > 0 ? '#ffd24a' : '#ff5a36', e.kind === 'brute' ? 4 : 3);
  }
  for (const n of NPCS) dot(n.x, n.z, '#54e0d2', 3);
  dot(boss.mesh.position.x, boss.mesh.position.z, '#ff3b1e', 6);
  dot(0, 24, '#ffd24a', 3);
  mm.fillStyle = '#fff';
  mm.beginPath();
  mm.moveTo(c, c - 7); mm.lineTo(c - 5, c + 5); mm.lineTo(c + 5, c + 5);
  mm.closePath(); mm.fill();
}

// ---------------------------------------------------------------- audio
// Synthesized WebAudio: no assets. A low drone, wind noise, weapon zaps.
let audioCtx = null, muted = false, masterGain = null;
function initAudio() {
  if (audioCtx) return;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(audioCtx.destination);
    const drone = audioCtx.createOscillator();
    drone.type = 'sawtooth';
    drone.frequency.value = 55;
    const droneGain = audioCtx.createGain();
    droneGain.gain.value = 0.035;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    drone.connect(filter).connect(droneGain).connect(masterGain);
    drone.start();
    const lfo = audioCtx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = audioCtx.createGain();
    lfoGain.gain.value = 90;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();
  } catch (e) { /* audio is optional */ }
}
function beep(freq, dur, type = 'square', vol = 0.12, slide = 0) {
  if (!audioCtx || muted) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(
    Math.max(30, freq + slide), audioCtx.currentTime + dur);
  g.gain.setValueAtTime(vol, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  o.connect(g).connect(masterGain);
  o.start();
  o.stop(audioCtx.currentTime + dur);
}
function noiseBurst(dur = 0.35, vol = 0.25) {
  if (!audioCtx || muted) return;
  const len = audioCtx.sampleRate * dur;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) *
    (1 - i / len);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const g = audioCtx.createGain();
  g.gain.value = vol;
  const f = audioCtx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 900;
  src.connect(f).connect(g).connect(masterGain);
  src.start();
}

// --------------------------------------------------------------- combat
const playerPos = new THREE.Vector3(-4.5, 0, 8);
let yaw = -0.16, pitch = -0.08, recoil = 0, attackT = 0;
let fireCd = 0, scanCd = 0, mineCd = 0;
const keys = {};
function gunTip() {
  const v = new THREE.Vector3();
  gun.getWorldPosition(v);
  v.y += 0.4;
  return v;
}
function aimPoint() {
  // where the crosshair / god-view cursor is pointing in the world
  const dir = new THREE.Vector3(
    Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch) + 0.12,
    Math.cos(yaw) * Math.cos(pitch)).negate();
  if (S.view === 'fp') {
    return playerPos.clone().add(new THREE.Vector3(0, 5.4, 0))
      .addScaledVector(dir, 60);
  }
  return playerPos.clone().addScaledVector(
    new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), 26)
    .setY(3);
}
function nearestEnemy(from, maxDist, needMarked = false) {
  let best = null, bd = maxDist;
  for (const e of enemies) {
    if (e.dead) continue;
    if (needMarked && e.marked <= 0) continue;
    const d = e.unit.mesh.position.distanceTo(from);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function damageEnemy(e, dmg, crit = false, element = '') {
  if (e.dead) return;
  // warden shield: frontal hits glance off until flipped by a mine
  if (e.kind === 'warden' && e.flipped <= 0 && element !== 'mine') {
    const toPlayer = playerPos.clone().sub(e.unit.mesh.position);
    const facing = new THREE.Vector3(
      Math.sin(e.unit.mesh.rotation.y), 0, Math.cos(e.unit.mesh.rotation.y));
    if (toPlayer.normalize().dot(facing) > 0.25) {
      dmgNumber(e.unit.mesh.position.clone().add(new THREE.Vector3(0, 6, 0)),
        '盾挡!', false);
      burst(e.unit.mesh.position.clone().add(new THREE.Vector3(0, 4, 0)),
        0x54e0d2, 10, 6, 0.12);
      beep(880, 0.08, 'square', 0.06);
      return;
    }
  }
  if (e.flipped > 0) { dmg *= 1.8; crit = true; }
  if (element === 'heat' && e.kind === 'brute') dmg *= 1.7;
  if (element === 'frost') e.slowT = 2.5;
  e.hp -= dmg;
  e.stagger += dmg * 0.6;
  S.combo++;
  S.comboT = 2.2;
  const at = e.unit.mesh.position.clone().add(new THREE.Vector3(0, 4.6, 0));
  dmgNumber(at, String(Math.round(dmg)), crit);
  burst(at, crit ? 0xffd24a : 0xff8a4a, crit ? 26 : 14, 9, 0.15);
  if (e.stagger > 380 && e.hp > 0) { // ACS-style stagger break
    e.stagger = 0;
    e.stunT = 2.2;
    dmgNumber(at.clone().y += 1.2, '失衡!', true);
    shockwave(e.unit.mesh.position, 0xffd24a);
    S.hitstop = 0.09;
    beep(160, 0.3, 'sawtooth', 0.16, -90);
  }
  if (e.hp <= 0) killEnemy(e);
  renderUI();
}
function killEnemy(e) {
  e.dead = true;
  e.deathT = 0;
  S.kills++;
  const loot = e.kind === 'brute' ? 9 : e.kind === 'warden' ? 6 : 3;
  S.shards += loot;
  BAG[2][2] = S.shards;
  const at = e.unit.mesh.position.clone().add(new THREE.Vector3(0, 3.5, 0));
  burst(at, 0xff6a1e, 60, 15, 0.22);
  burst(at, 0xffd24a, 30, 10, 0.16);
  shockwave(e.unit.mesh.position, 0xff8a4a);
  noiseBurst(0.5, 0.3);
  S.shake = Math.max(S.shake, 0.35);
  toast(`击毁${{ crawler: '爬行者', warden: '盾卫者', spitter: '喷吐者', brute: '蛮兽' }[e.kind]} ◆+${loot}`);
  if (S.chapter === 0 && S.kills >= 2) advanceChapter();
  if (S.chapter === 3 && e.kind === 'warden') advanceChapter();
}
function damageBoss(dmg, crit = false) {
  if (S.bossHp <= 0) return;
  S.bossHp -= dmg;
  S.bossStagger += dmg * 0.4;
  S.combo++;
  S.comboT = 2.2;
  const at = boss.mesh.position.clone().add(new THREE.Vector3(0, 8, 2));
  dmgNumber(at, String(Math.round(dmg)), crit);
  burst(at, crit ? 0xffd24a : 0xff6a1e, crit ? 30 : 16, 11, 0.18);
  if (S.bossHp < S.bossMax * 0.45 && S.bossPhase === 1) {
    S.bossPhase = 2;
    toast('熔炉巨口狂暴了！颚口张开，核心暴露——切驾驶舱打！');
    shockwave(boss.mesh.position, 0xff3b1e);
    S.shake = 0.8;
    noiseBurst(0.8, 0.35);
  }
  if (S.bossStagger > 900) {
    S.bossStagger = 0;
    S.bossStunT = 3;
    dmgNumber(at.clone().y += 2, '巨口失衡!', true);
    S.hitstop = 0.12;
  }
  if (S.bossHp <= 0) {
    S.bossHp = 0;
    burst(at, 0xffd24a, 140, 20, 0.26);
    shockwave(boss.mesh.position, 0xffd24a);
    toast('锈核守卫倒下！荒原的炉火熄灭了。你是铁鸦，荒原之王。');
    S.shards += 100;
    noiseBurst(1.2, 0.4);
    S.shake = 1.2;
  }
  renderUI();
}
function fire() {
  initAudio();
  if (fireCd > 0 || S.hp <= 0) return;
  const w = WEAPONS[S.weapon];
  if (S.overheat > 0) { toast('过载！等热量降下来'); return; }
  fireCd = w.cd;
  S.heat = clamp(S.heat + w.heat, 0, 115);
  if (S.heat >= 100) {
    S.overheat = 1.6;
    toast('武器过载停火！');
    beep(220, 0.4, 'sawtooth', 0.14, -140);
  }
  attackT = 1;
  recoil = 1;
  const from = gunTip();
  muzzle(from, w.color);
  const aim = aimPoint();
  const target = nearestEnemy(aim, 30) || nearestEnemy(playerPos, 42);
  const bossDist = boss.mesh.position.distanceTo(playerPos);
  const hitBoss = bossDist < 46 &&
    (!target || bossDist < target.unit.mesh.position.distanceTo(playerPos) + 6);
  const element = S.weapon === 3 ? 'heat' : S.weapon === 4 ? 'frost' : '';
  beep(S.weapon === 0 ? 1200 : 700, 0.14, 'square', 0.1, -500);
  if (w.swarm) {
    for (let i = 0; i < w.swarm; i++) {
      const t = nearestEnemy(playerPos, 60, true) || target;
      launchProjectile(from.clone().add(new THREE.Vector3(rr(-1, 1), 1, rr(-1, 1))),
        t ? t.unit.mesh : boss.mesh, w.color, w.dmg, true);
    }
    renderUI();
    return;
  }
  const pellets = w.pellets || 1;
  for (let p = 0; p < pellets; p++) {
    const spread = pellets > 1 ? 2.6 : 0.4;
    const end = (hitBoss
      ? boss.mesh.position.clone().add(new THREE.Vector3(0, 7, 2))
      : target
        ? target.unit.mesh.position.clone().add(new THREE.Vector3(0, 4.2, 0))
        : aim).add(new THREE.Vector3(rr(-spread, spread), rr(-1, 1), rr(-spread, spread)));
    tracer(from, end, w.color, S.weapon === 0 ? 0.14 : 0.08,
      w.stream ? 0.14 : 0.34);
    if (hitBoss) {
      // cockpit core shots crit; god view chips the hull
      const crit = S.view === 'fp' || S.bossPhase === 2;
      damageBoss(w.dmg * (crit ? 1.9 : 0.55) / pellets, crit);
    } else if (target) {
      const crit = S.view === 'fp' && rnd() < 0.35;
      damageEnemy(target, w.dmg * (crit ? 1.8 : 1), crit, element);
      if (w.chain) { // arc jumps to neighbours
        let fromE = target;
        for (let c = 0; c < w.chain; c++) {
          const next = enemies.find(e => !e.dead && e !== fromE &&
            e.unit.mesh.position.distanceTo(fromE.unit.mesh.position) < 17);
          if (!next) break;
          tracer(fromE.unit.mesh.position.clone().add(new THREE.Vector3(0, 4.5, 0)),
            next.unit.mesh.position.clone().add(new THREE.Vector3(0, 4.5, 0)),
            0xc39aff, 0.07, 0.3);
          damageEnemy(next, w.dmg * 0.55, false, 'arc');
          fromE = next;
        }
      }
    }
  }
  S.shake = Math.max(S.shake, S.weapon === 0 ? 0.22 : 0.1);
  renderUI();
}
function scanAndSwarm() {
  initAudio();
  if (S.view !== 'god') { toast('扫描与蜂群只能在上帝视角（V 切换）'); return; }
  if (scanCd > 0) return;
  if (S.en < 18) { toast('核心能量不足，按 G 用能量电池'); return; }
  scanCd = 1.2;
  S.en -= 18;
  let marked = 0;
  for (const e of enemies) {
    if (!e.dead && e.unit.mesh.position.distanceTo(playerPos) < 65) {
      e.marked = 6;
      marked++;
      shockwave(e.unit.mesh.position, 0xffd24a);
    }
  }
  shockwave(playerPos, 0x54e0d2);
  beep(1560, 0.25, 'sine', 0.12, 600);
  toast(marked ? `扫描标记 ${marked} 个弱点，蜂群发射！` : '扫描完成，附近无敌人');
  const targets = enemies.filter(e => !e.dead && e.marked > 0);
  targets.slice(0, 4).forEach((e, i) => {
    setTimeout(() => launchProjectile(
      playerPos.clone().add(new THREE.Vector3(0, 7, 0)),
      e.unit.mesh, 0xffd9b0, 95, true), i * 140);
  });
  if (!targets.length && boss.mesh.position.distanceTo(playerPos) < 70) {
    launchProjectile(playerPos.clone().add(new THREE.Vector3(0, 7, 0)),
      boss.mesh, 0xffd9b0, 95, true);
  }
  renderUI();
}
function layMagneticMine() {
  initAudio();
  if (S.view !== 'god') { toast('磁雷只能在上帝视角埋设（V 切换）'); return; }
  if (mineCd > 0) return;
  if (BAG[3][2] <= 0) { toast('磁雷用完了'); return; }
  mineCd = 0.8;
  BAG[3][2]--;
  const at = playerPos.clone().add(new THREE.Vector3(
    -Math.sin(yaw) * 7, 0, -Math.cos(yaw) * 7));
  at.y = groundH(at.x, at.z);
  layMine(at);
  toast('磁雷已埋设：引守卫者踩上去，翻倒后切驾驶舱打肚子！');
  beep(440, 0.15, 'square', 0.08);
  renderUI();
}
function advanceChapter() {
  if (S.chapter >= CHAPTERS.length - 1) return;
  S.chapter++;
  S.shards += 15;
  BAG[2][2] = S.shards;
  toast('委托推进 ◆+15：' + CHAPTERS[S.chapter]);
  beep(880, 0.3, 'sine', 0.14, 440);
  renderUI();
}
let dlgNpc = null;
function talk() {
  let best = null, bd = 11;
  for (const n of NPCS) {
    const d = Math.hypot(n.x - playerPos.x, n.z - playerPos.z);
    if (d < bd) { bd = d; best = n; }
  }
  if (!best) { toast('附近没人。青色光圈是 NPC，走近按 F'); return; }
  dlgNpc = best;
  dlgEl.style.display = 'block';
  dlgEl.innerHTML = `<b>${best.name}</b><br>${best.lines[best.line % best.lines.length]}` +
    '<br><span style="opacity:.7">F 继续 · 走开关闭</span>';
  best.line++;
  if (S.chapter === 1 && best.name.includes('盐婆婆')) advanceChapter();
  if (S.chapter === 2 && best.name.includes('炉心')) advanceChapter();
  beep(660, 0.12, 'sine', 0.08);
}
function setView(v) {
  S.view = v;
  $('cross').style.display = v === 'fp' ? 'block' : 'none';
  $('frame').style.display = v === 'fp' ? 'block' : 'none';
  player.mesh.visible = v === 'god';
  toast(v === 'god'
    ? '上帝视角：Q 扫描蜂群 · E 磁雷 · 看清全场'
    : '驾驶舱：点击开火打核心，暴击率大增');
  beep(v === 'god' ? 980 : 520, 0.18, 'sine', 0.1);
  renderUI();
}
function setWeapon(i) {
  S.weapon = i;
  toast('武器：' + WEAPONS[i].name);
  beep(740 + i * 60, 0.09, 'square', 0.07);
  renderUI();
}
let uiHidden = false;
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  initAudio();
  if (k === 'v') setView(S.view === 'god' ? 'fp' : 'god');
  if (k >= '1' && k <= '6') setWeapon(Number(k) - 1);
  if (k === 'q') scanAndSwarm();
  if (k === 'e') layMagneticMine();
  if (k === 'f') talk();
  if (k === 'b') bagEl.style.display =
    bagEl.style.display === 'block' ? 'none' : 'block';
  if (k === 'h') {
    if (BAG[0][2] > 0 && S.hp < S.hpMax) {
      BAG[0][2]--;
      S.hp = clamp(S.hp + 320, 0, S.hpMax);
      burst(playerPos.clone().add(new THREE.Vector3(0, 4, 0)), 0x7dff9a, 24, 6, 0.14);
      toast('修复药剂：装甲 +320');
    } else toast('没有修复药剂或装甲已满');
    renderUI();
  }
  if (k === 'g') {
    if (BAG[1][2] > 0) {
      BAG[1][2]--;
      S.en = clamp(S.en + 45, 0, S.enMax);
      toast('能量电池：核心 +45');
    } else toast('能量电池用完了');
    renderUI();
  }
  if (k === 'n') advanceChapter();
  if (k === 'm') { muted = !muted; toast(muted ? '已静音' : '声音开'); }
  if (k === 'u') {
    uiHidden = !uiHidden;
    for (const id of ['title', 'bars', 'bossbar', 'help']) {
      $(id).style.display = uiHidden ? 'none' : '';
    }
    panel.style.display = uiHidden ? 'none' : '';
    weaponsBar.style.display = uiHidden ? 'none' : 'flex';
    minimap.style.display = uiHidden ? 'none' : '';
    viewTag.style.display = uiHidden ? 'none' : '';
  }
  if (k === ' ') { e.preventDefault(); fire(); }
});
addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
let drag = null;
renderer.domElement.addEventListener('pointerdown', e => {
  drag = [e.clientX, e.clientY];
  initAudio();
});
addEventListener('pointerup', () => drag = null);
addEventListener('pointermove', e => {
  if (!drag) return;
  yaw -= (e.clientX - drag[0]) * 0.005;
  pitch = clamp(pitch - (e.clientY - drag[1]) * 0.004, -0.65, 0.55);
  drag = [e.clientX, e.clientY];
});
renderer.domElement.addEventListener('click', () => fire());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ------------------------------------------------------------- main loop
const clock = new THREE.Clock();
let elapsed = 0, playerPhase = 0, bossAtkCd = 3, bossPhaseT = 0;
let demoT = params.get('demo') ? 0 : -1;
function hurtPlayer(dmg) {
  if (S.hp <= 0) return;
  S.hp -= dmg;
  S.shake = Math.max(S.shake, 0.3);
  burst(playerPos.clone().add(new THREE.Vector3(0, 4.5, 0)), 0xff5a36, 16, 8, 0.15);
  beep(140, 0.22, 'sawtooth', 0.15, -60);
  if (S.hp <= 0) {
    S.hp = 0;
    toast('铁鸦倒下了……按 R 在营地重生');
    noiseBurst(1, 0.4);
  }
  renderUI();
}
addEventListener('keydown', e => {
  if (e.key.toLowerCase() === 'r' && S.hp <= 0) {
    S.hp = S.hpMax * 0.7;
    playerPos.set(-4.5, 0, 8);
    toast('在营地重生，装甲恢复 70%');
    renderUI();
  }
});
function updatePlayer(dt) {
  const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const move = new THREE.Vector3();
  if (keys.w) move.add(fwd);
  if (keys.s) move.sub(fwd);
  if (keys.d) move.add(right);
  if (keys.a) move.sub(right);
  const speed = (keys.shift ? 14.5 : 9) * (S.view === 'fp' ? 1.08 : 1);
  let moving = 0;
  if (move.lengthSq() > 0 && S.hp > 0) {
    move.normalize();
    playerPos.addScaledVector(move, speed * dt);
    moving = speed;
    playerPhase += dt * speed * 0.85;
  }
  playerPos.x = clamp(playerPos.x, -125, 125);
  playerPos.z = clamp(playerPos.z, -95, 75);
  for (const c of colliders) {
    const dx = playerPos.x - c.x, dz = playerPos.z - c.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01 && d < c.r + 1.1) {
      playerPos.x = c.x + dx / d * (c.r + 1.1);
      playerPos.z = c.z + dz / d * (c.r + 1.1);
    }
  }
  const gy = groundH(playerPos.x, playerPos.z);
  player.mesh.position.set(playerPos.x, gy, playerPos.z);
  player.mesh.rotation.y = yaw + Math.PI;
  attackT = Math.max(0, attackT - dt * 2.6);
  animateMech(player, moving, playerPhase, attackT);
  // energy + heat economy
  S.en = clamp(S.en + dt * 3.2, 0, S.enMax);
  S.heat = clamp(S.heat - dt * (S.overheat > 0 ? 34 : 15), 0, 115);
  S.overheat = Math.max(0, S.overheat - dt);
  fireCd -= dt;
  scanCd -= dt;
  mineCd -= dt;
  if (S.comboT > 0) { S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; }
  return gy;
}
function updateEnemies(dt) {
  for (const e of enemies) {
    const pos = e.unit.mesh.position;
    if (e.dead) {
      e.deathT += dt;
      e.unit.mesh.rotation.x = Math.min(Math.PI / 2, e.deathT * 1.6);
      e.unit.mesh.position.y = groundH(pos.x, pos.z) - e.deathT * 0.4;
      if (e.deathT > 4) e.unit.mesh.visible = false;
      continue;
    }
    e.marked = Math.max(0, e.marked - dt);
    if (e.shield) e.shield.visible = e.flipped <= 0;
    const toPlayer = playerPos.clone().sub(pos);
    const dist = Math.hypot(toPlayer.x, toPlayer.z);
    const aggro = dist < 46 || e.hp < e.hpMax;
    let speed = 0;
    if (e.flipped > 0) {
      e.flipped -= dt;
      e.unit.mesh.rotation.x = lerp(e.unit.mesh.rotation.x, -1.15, dt * 6);
      pos.y = groundH(pos.x, pos.z) + 1.2;
    } else if (e.stunT > 0) {
      e.stunT -= dt;
      e.unit.mesh.rotation.x = lerp(e.unit.mesh.rotation.x, 0.22, dt * 8);
    } else {
      e.unit.mesh.rotation.x = lerp(e.unit.mesh.rotation.x, 0, dt * 6);
      pos.y = groundH(pos.x, pos.z);
      if (aggro && S.hp > 0) {
        e.unit.mesh.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
        const want = e.kind === 'spitter' ? 20 : e.def.range * 0.8;
        const slowK = e.slowT > 0 ? 0.45 : 1;
        e.slowT = Math.max(0, (e.slowT || 0) - dt);
        if (dist > want) {
          speed = e.def.speed * slowK;
          pos.x += toPlayer.x / dist * speed * dt;
          pos.z += toPlayer.z / dist * speed * dt;
        } else if (e.kind === 'spitter' && dist < 11) {
          speed = e.def.speed * 0.7;
          pos.x -= toPlayer.x / dist * speed * dt;
          pos.z -= toPlayer.z / dist * speed * dt;
        }
        e.attackCd -= dt;
        if (e.attackCd <= 0 && dist < (e.kind === 'spitter' ? 34 : e.def.range)) {
          e.attackCd = e.kind === 'spitter' ? 2.4 : 1.5;
          if (e.kind === 'spitter') {
            launchProjectile(pos.clone().add(new THREE.Vector3(0, 5, 0)),
              player.mesh, 0xc39aff, e.def.dmg, false);
            beep(500, 0.2, 'square', 0.06, 300);
          } else {
            hurtPlayer(e.def.dmg);
            shockwave(pos, 0xff5a36);
          }
        }
      } else { // patrol around home
        e.phase += dt * 0.4;
        const tx = e.home.x + Math.sin(e.phase * 0.37) * 7;
        const tz = e.home.z + Math.cos(e.phase * 0.29) * 7;
        const dx = tx - pos.x, dz = tz - pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 1) {
          speed = 1.6;
          pos.x += dx / d * speed * dt;
          pos.z += dz / d * speed * dt;
          e.unit.mesh.rotation.y = Math.atan2(dx, dz);
        }
      }
    }
    e.phase += dt * (2 + speed);
    animateMech(e.unit, speed, e.phase, 0);
    if (e.marked > 0) e.unit.coreMat.emissiveIntensity = 4.5;
  }
}
function updateBoss(dt) {
  if (S.bossHp <= 0) {
    boss.mesh.rotation.x = Math.min(0.5, boss.mesh.rotation.x + dt * 0.2);
    boss.coreMat.emissiveIntensity = Math.max(0.2,
      boss.coreMat.emissiveIntensity - dt);
    return;
  }
  bossPhaseT += dt;
  const dist = boss.mesh.position.distanceTo(playerPos);
  boss.mesh.rotation.y = lerp(boss.mesh.rotation.y,
    Math.atan2(playerPos.x - boss.mesh.position.x,
      playerPos.z - boss.mesh.position.z), dt * 0.7);
  boss.body.position.y = 4.6 + Math.sin(bossPhaseT * 1.3) * 0.22;
  boss.jaw.rotation.x = 0.12 + Math.sin(bossPhaseT * (S.bossPhase === 2 ? 3.2 : 1.6)) * 0.16;
  boss.armL.sh.rotation.x = Math.sin(bossPhaseT * 1.1) * 0.35;
  boss.armR.sh.rotation.x = Math.cos(bossPhaseT * 1.1) * 0.35;
  boss.coreMat.emissiveIntensity = 2.6 + Math.sin(bossPhaseT * 4) * 0.9;
  if (S.bossStunT > 0) { S.bossStunT -= dt; return; }
  bossAtkCd -= dt;
  if (dist < 55 && bossAtkCd <= 0 && S.hp > 0) {
    bossAtkCd = S.bossPhase === 2 ? 2.1 : 3.2;
    const roll = rnd();
    if (dist < 15) { // ground slam
      shockwave(boss.mesh.position, 0xff6a1e);
      burst(boss.mesh.position.clone().add(new THREE.Vector3(0, 2, 4)),
        0xff8a4a, 40, 13, 0.2);
      hurtPlayer(55);
      S.shake = 0.7;
      noiseBurst(0.6, 0.35);
      toast('熔炉巨口砸地！拉开距离或切上帝视角走位');
    } else if (roll < 0.55) { // furnace volley
      for (let i = 0; i < (S.bossPhase === 2 ? 5 : 3); i++) {
        setTimeout(() => launchProjectile(
          boss.mesh.position.clone().add(new THREE.Vector3(0, 11, 0)),
          player.mesh, 0xff6a1e, 34, false), i * 220);
      }
      beep(300, 0.4, 'sawtooth', 0.12, 500);
    } else { // summon crawlers
      spawnEnemy('crawler', boss.mesh.position.x + rr(-16, 16),
        boss.mesh.position.z + rr(8, 18));
      toast('巨口吐出了一只爬行者！');
    }
  }
}
function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    const targetPos = p.target.position.clone().add(
      new THREE.Vector3(0, p.friendly ? 4.2 : 4.6, 0));
    const to = targetPos.sub(p.mesh.position);
    const dist = to.length();
    p.vel.addScaledVector(to.normalize(), 95 * dt);
    p.vel.clampLength(0, 46);
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.lookAt(p.mesh.position.clone().add(p.vel));
    p.mesh.rotateX(Math.PI / 2);
    if (rnd() < 0.7) {
      const trail = new THREE.Mesh(SPH(0.14, 6, 5), basic(p.color, 0.7));
      trail.position.copy(p.mesh.position);
      addFx(trail, new THREE.Vector3(), 0.35);
    }
    if (dist < 2.6 || p.life <= 0) {
      burst(p.mesh.position, p.color, 22, 10, 0.16);
      noiseBurst(0.3, 0.18);
      if (p.friendly) {
        const e = enemies.find(en => en.unit.mesh === p.target);
        if (e) damageEnemy(e, p.dmg, e.marked > 0, 'missile');
        else if (p.target === boss.mesh) damageBoss(p.dmg, false);
      } else if (dist < 4) {
        hurtPlayer(p.dmg);
      }
      scene.remove(p.mesh);
      projectiles.splice(i, 1);
    }
  }
}
function updateMines(dt) {
  for (let i = mines.length - 1; i >= 0; i--) {
    const m = mines[i];
    m.armT -= dt;
    m.pulse += dt * 6;
    m.mesh.children[1].scale.setScalar(1 + Math.sin(m.pulse) * 0.25);
    if (m.armT > 0) continue;
    const victim = enemies.find(e => !e.dead &&
      e.unit.mesh.position.distanceTo(m.at) < 4.6);
    const bossNear = boss.mesh.position.distanceTo(m.at) < 8;
    if (victim || bossNear) {
      burst(m.at.clone().add(new THREE.Vector3(0, 1.5, 0)), 0xff5a36, 55, 16, 0.2);
      shockwave(m.at, 0xff5a36);
      noiseBurst(0.6, 0.35);
      S.shake = Math.max(S.shake, 0.55);
      if (victim) {
        if (victim.kind === 'warden') {
          victim.flipped = 5;
          toast('盾卫者被磁雷掀翻！切驾驶舱（V）打它肚子核心！');
          if (S.chapter === 3) advanceChapter();
        }
        damageEnemy(victim, 260, true, 'mine');
      }
      if (bossNear) {
        damageBoss(420, true);
        S.bossStunT = 2.4;
        toast('磁雷震晕熔炉巨口，核心暴露！');
      }
      scene.remove(m.mesh);
      mines.splice(i, 1);
      renderUI();
    }
  }
}
function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.life -= dt;
    f.vel.y += f.grav * dt;
    f.obj.position.addScaledVector(f.vel, dt);
    if (f.spin) { f.obj.rotation.x += f.spin * dt; f.obj.rotation.y += f.spin * dt; }
    if (f.obj.userData.grow) {
      const s = 1 + (1 - f.life / f.max) * f.obj.userData.grow;
      f.obj.scale.set(s, s, 1);
      f.obj.material.opacity = 0.85 * (f.life / f.max);
    } else if (f.obj.material && f.obj.material.transparent) {
      f.obj.material.opacity = Math.max(0, f.life / f.max);
    }
    if (f.life <= 0) { scene.remove(f.obj); fx.splice(i, 1); }
  }
  fxLight.intensity = Math.max(0, fxLight.intensity - dt * 5200);
  for (let i = dmgNums.length - 1; i >= 0; i--) {
    const d = dmgNums[i];
    d.life -= dt;
    d.pos.y += dt * 2.6;
    const v = d.pos.clone().project(camera);
    d.el.style.left = ((v.x * 0.5 + 0.5) * innerWidth) + 'px';
    d.el.style.top = ((-v.y * 0.5 + 0.5) * innerHeight) + 'px';
    d.el.style.opacity = clamp(d.life / 0.95, 0, 1);
    if (d.life <= 0 || v.z > 1) { d.el.remove(); dmgNums.splice(i, 1); }
  }
}
function updateWorld(dt) {
  for (const b of beacons) {
    b.orb.position.y = groundH(b.x, b.z) + 2.1 + Math.sin(elapsed * 2.2 + b.x) * 0.3;
    b.beam.material.opacity = 0.11 + Math.sin(elapsed * 3 + b.z) * 0.05;
  }
  for (const s of smokes) {
    s.t += dt * 0.14;
    if (s.t > 1) s.t = 0;
    s.puff.position.set(s.x + s.t * 6, s.y + s.t * 15, s.z + s.t * 2);
    const sc = 0.7 + s.t * 2.2;
    s.puff.scale.set(sc, sc, sc);
    s.puff.material.opacity = 0.34 * (1 - s.t);
  }
  for (const f of fans) f.rotation.z += dt * 1.7;
  for (const l of lavaCracks) {
    l.material.emissiveIntensity = 2.2 + Math.sin(elapsed * 3.4 + l.position.x) * 0.8;
  }
  embers.rotation.y = elapsed * 0.008;
  embers.position.y = Math.sin(elapsed * 0.4) * 0.8;
  for (const n of NPCS) {
    n.phase += dt * 1.4;
    animateMech(n.unit, 0, n.phase, 0);
    n.ring.scale.setScalar(1 + Math.sin(elapsed * 2.6 + n.x) * 0.08);
    if (dlgNpc === n && Math.hypot(n.x - playerPos.x, n.z - playerPos.z) > 13) {
      dlgEl.style.display = 'none';
      dlgNpc = null;
    }
  }
}
function updateCamera(dt, gy) {
  recoil = Math.max(0, recoil - dt * 5);
  S.shake = Math.max(0, S.shake - dt * 2.2);
  const shakeV = new THREE.Vector3(
    rr(-1, 1), rr(-1, 1), rr(-1, 1)).multiplyScalar(S.shake * 0.35);
  if (S.view === 'god') {
    const dist = 34, height = 27;
    const cx = playerPos.x + Math.sin(yaw) * dist;
    const cz = playerPos.z + Math.cos(yaw) * dist;
    camera.position.lerp(new THREE.Vector3(cx, gy + height, cz),
      1 - Math.pow(0.0018, dt));
    camera.position.add(shakeV);
    camera.lookAt(playerPos.x, gy + 3.4, playerPos.z);
  } else {
    const head = new THREE.Vector3(playerPos.x, gy + 5.9, playerPos.z);
    camera.position.copy(head).add(shakeV);
    const look = head.clone().add(new THREE.Vector3(
      -Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch) - recoil * 0.05,
      -Math.cos(yaw) * Math.cos(pitch)));
    camera.lookAt(look);
  }
}
// demo mode for screenshots: scripted poses via ?view=&demo=
function runDemo(dt) {
  demoT += dt;
  yaw = -0.16 + Math.sin(demoT * 0.24) * 0.35;
  if (demoT > 0.6 && demoT < 0.75) scanAndSwarm();
  if (demoT > 1.4 && demoT < 1.55) fire();
  if (demoT > 2.6 && S.view === 'god' && !params.get('view')) setView('fp');
}
function tick() {
  requestAnimationFrame(tick);
  let dt = Math.min(clock.getDelta(), 0.05);
  if (S.hitstop > 0) { S.hitstop -= dt; dt *= 0.12; }
  elapsed += dt;
  const gy = updatePlayer(dt);
  updateEnemies(dt);
  updateBoss(dt);
  updateProjectiles(dt);
  updateMines(dt);
  updateFx(dt);
  updateWorld(dt);
  if (demoT >= 0) runDemo(dt);
  updateCamera(dt, gy);
  drawMinimap();
  renderer.render(scene, camera);
}
// opening state: pose for the first frame, teach the hook in one line
player.mesh.position.set(playerPos.x, groundH(playerPos.x, playerPos.z), playerPos.z);
animateMech(player, 0, 0.6, 0);
for (const e of enemies) animateMech(e.unit, 0, e.phase, 0);
setView(S.view);
renderUI();
toast('RUSTCORE 锈核荒原：上帝视角指挥（Q蜂群 E磁雷），按 V 进驾驶舱打核心');
tick();
