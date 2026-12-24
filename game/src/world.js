// Lanternvale world data: one hand-placed valley, 3400 x 2500 world units.
// Zones sit around a market town; roads join every landmark so the whole
// map can be crossed on foot, by bicycle, or in the delivery cart.

export const WORLD = { w: 3400, h: 2500 };

// Seeded RNG so trees, flowers and grass tufts land in the same place
// every visit (and in every screenshot).
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Named places. `kind` drives the landmark drawing in render.js.
export const PLACES = [
  { id: 'market',   name: 'Lantern Market',   x: 1700, y: 1250, kind: 'market' },
  { id: 'harbor',   name: 'Saltwind Harbor',  x: 430,  y: 1380, kind: 'harbor' },
  { id: 'lighthouse', name: 'Gullspire Light', x: 620, y: 330,  kind: 'lighthouse' },
  { id: 'farm',     name: 'Barleybrook Farm', x: 2850, y: 1560, kind: 'farm' },
  { id: 'windmill', name: 'Old Moth Windmill', x: 1180, y: 430, kind: 'windmill' },
  { id: 'mine',     name: 'Copperdeep Mine',  x: 2920, y: 480,  kind: 'mine' },
  { id: 'grove',    name: 'Firefly Grove',    x: 1500, y: 2130, kind: 'grove' },
  { id: 'chapel',   name: 'Hilltop Chapel',   x: 2280, y: 760,  kind: 'chapel' },
  { id: 'inn',      name: 'The Sleepy Otter Inn', x: 1960, y: 1080, kind: 'inn' },
  { id: 'bakery',   name: 'Crumb & Ember Bakery', x: 1460, y: 1090, kind: 'bakery' },
  { id: 'smithy',   name: 'Pell the Smith',   x: 1830, y: 1460, kind: 'smithy' },
  { id: 'dock',     name: 'Ferry Dock',       x: 560,  y: 1850, kind: 'dock' },
];

// Roads as polylines through the valley. Drawn wide with a lighter centre.
export const ROADS = [
  // Harbor road: dock -> harbor -> market
  [[560, 1850], [500, 1620], [430, 1380], [760, 1300], [1180, 1270], [1700, 1250]],
  // Lighthouse climb
  [[430, 1380], [470, 1020], [540, 640], [620, 330]],
  // Windmill lane
  [[1180, 1270], [1160, 900], [1180, 430]],
  // North ridge: windmill -> chapel -> mine
  [[1180, 430], [1650, 520], [2280, 760], [2620, 620], [2920, 480]],
  // Market -> inn -> chapel
  [[1700, 1250], [1960, 1080], [2140, 920], [2280, 760]],
  // Market -> smithy -> farm
  [[1700, 1250], [1830, 1460], [2280, 1520], [2850, 1560]],
  // Farm -> mine track
  [[2850, 1560], [2920, 1080], [2920, 480]],
  // Grove path
  [[1700, 1250], [1620, 1720], [1500, 2130]],
  // Grove -> dock shore path
  [[1500, 2130], [1020, 2050], [560, 1850]],
  // Bakery alley
  [[1460, 1090], [1560, 1180], [1700, 1250]],
];

// Buildings: x,y = centre, w,h footprint, roof colour, label shown up close.
export const BUILDINGS = [
  // Market town ring
  { x: 1460, y: 1090, w: 150, h: 110, roof: '#b5542f', wall: '#f2dfc2', label: 'Bakery', kind: 'bakery' },
  { x: 1960, y: 1080, w: 190, h: 130, roof: '#5d7a8c', wall: '#efe6d0', label: 'Sleepy Otter Inn', kind: 'inn' },
  { x: 1830, y: 1460, w: 140, h: 105, roof: '#6e5546', wall: '#d9c9ae', label: 'Smithy', kind: 'smithy' },
  { x: 1520, y: 1420, w: 120, h: 95,  roof: '#8c4a56', wall: '#f4e8d4', label: '', kind: 'cottage', seed: 1 },
  { x: 1920, y: 1320, w: 115, h: 90,  roof: '#7a8450', wall: '#f0e4cc', label: '', kind: 'cottage', seed: 2 },
  { x: 1580, y: 1010, w: 110, h: 85,  roof: '#a06a35', wall: '#f6ecd8', label: '', kind: 'cottage', seed: 3 },
  { x: 2050, y: 1240, w: 105, h: 85,  roof: '#94553b', wall: '#eeddc0', label: '', kind: 'cottage', seed: 4 },
  { x: 1400, y: 1300, w: 100, h: 80,  roof: '#5f7263', wall: '#f2e6cf', label: '', kind: 'cottage', seed: 5 },
  // Harbor sheds
  { x: 560, y: 1240, w: 150, h: 95, roof: '#4f6d7a', wall: '#e3d3b4', label: 'Fish Market', kind: 'fishmarket' },
  { x: 640, y: 1520, w: 130, h: 90, roof: '#7c5a3a', wall: '#e8d8ba', label: 'Net Loft', kind: 'netloft' },
  { x: 760, y: 1170, w: 105, h: 80, roof: '#96604a', wall: '#f0e2c8', label: '', kind: 'cottage', seed: 6 },
  // Farm
  { x: 2850, y: 1560, w: 170, h: 120, roof: '#a33f2e', wall: '#f3e3c4', label: 'Barleybrook Farm', kind: 'farmhouse' },
  { x: 2680, y: 1420, w: 150, h: 100, roof: '#8a6a42', wall: '#e6d2ac', label: 'Barn', kind: 'barn' },
  { x: 3020, y: 1720, w: 110, h: 85, roof: '#7a8450', wall: '#f0e4cc', label: '', kind: 'cottage', seed: 7 },
  // Chapel + cottage
  { x: 2280, y: 760, w: 130, h: 170, roof: '#54657e', wall: '#f4eedd', label: 'Hilltop Chapel', chapel: true, kind: 'chapel' },
  { x: 2460, y: 860, w: 105, h: 80, roof: '#8c4a56', wall: '#f4e8d4', label: '', kind: 'cottage', seed: 8 },
  // Mine office
  { x: 2760, y: 560, w: 130, h: 90, roof: '#5a4a3a', wall: '#d8c6a4', label: 'Mine Office', kind: 'mineoffice' },
  // Grove hut + dock hut
  { x: 1360, y: 2020, w: 105, h: 80, roof: '#5f7263', wall: '#e9dcbe', label: 'Herbalist Hut', kind: 'herbalist' },
  { x: 700, y: 1780, w: 110, h: 80, roof: '#4f6d7a', wall: '#e8d8ba', label: 'Ferryman', kind: 'ferryman' },
];

// Market stalls around the plaza fountain.
export const STALLS = [
  { x: 1610, y: 1170, c: '#c94f4f' }, { x: 1790, y: 1170, c: '#3f7f8c' },
  { x: 1610, y: 1330, c: '#e0a83c' }, { x: 1790, y: 1330, c: '#7a9a4d' },
  { x: 1700, y: 1140, c: '#9a5fa0' }, { x: 1700, y: 1360, c: '#c96f3b' },
];

// NPCs with a home anchor, wander radius and three lines of dialogue
// (v4 dialogue pack: the town names each other and points at the festival;
// talking again cycles to the next line). The lighthouse keeper and the
// miller are stationed at their landmarks so quest deliveries q2/q3 are
// handed to a real person standing there.
export const NPCS = [
  { id: 'mabel', name: 'Mabel', role: 'Baker', x: 1500, y: 1180, r: 90, color: '#c94f4f',
    lines: ['Warm rolls, still crackling!', 'Marco counts rolls. I count smiles.', 'For the festival, I bake moon-shaped buns.'] },
  { id: 'pell', name: 'Pell', role: 'Smith', x: 1780, y: 1540, r: 80, color: '#5a4a3a',
    lines: ['Your cart axle sings in B-flat.', 'Bring rivets before the festival, courier.', "Mabel's oven squeaks. I fix, she feeds."] },
  { id: 'wren', name: 'Sister Wren', role: 'Chapel keeper', x: 2240, y: 880, r: 110, color: '#54657e',
    lines: ['From the chapel steps you can see every lantern in the vale.', 'Candles first, prayers second, tea always.', 'When the string lights glow, ring twice.'] },
  { id: 'tobin', name: 'Old Tobin', role: 'Ferryman', x: 640, y: 1900, r: 90, color: '#4f6d7a',
    lines: ['River is kind today.', 'Yesterday, she stole my hat twice.', 'Festival night, I ferry lanterns, not people.'] },
  { id: 'juno', name: 'Juno', role: 'Fisher', x: 470, y: 1500, r: 120, color: '#3f7f8c',
    lines: ['Mackerel are running past Gullspire Light.', 'Marco buys my catch, calls it soup.', 'Follow the beacon, courier. Gullspire waits.'] },
  { id: 'hattie', name: 'Hattie', role: 'Farmer', x: 2780, y: 1660, r: 140, color: '#7a9a4d',
    lines: ['Barley is waist-high already.', 'Old Moth grinds slow, but never lies.', 'Festival ale starts as my barley.'] },
  { id: 'fen', name: 'Fen', role: 'Miner', x: 2860, y: 620, r: 100, color: '#8a6a42',
    lines: ['Copperdeep hums when rain is coming.', "Pell's rivets sing underground first.", 'Festival lanterns need copper that remembers light.'] },
  { id: 'ivy', name: 'Ivy', role: 'Herbalist', x: 1440, y: 2060, r: 120, color: '#5f7263',
    lines: ['Fireflies gather where the grove is happiest.', 'Follow the glow, but step softly.', 'For the festival, we borrow their light.'] },
  { id: 'marco', name: 'Marco', role: 'Innkeeper', x: 1900, y: 1160, r: 90, color: '#94553b',
    lines: ["Soup tonight: barley, leek, Juno's catch.", "Mabel's rolls make my soup famous.", 'Festival guests get seconds. Couriers get thirds.'] },
  { id: 'pip', name: 'Pip', role: 'Kite runner', x: 1200, y: 560, r: 160, color: '#e0a83c',
    lines: ['My kite touched the windmill sail!', 'Hattie saw it. Ask her!', 'Festival night, my kite joins the string lights.'] },
  { id: 'gullspire-keeper', name: 'The Keeper', role: 'Gullspire Light', x: 700, y: 420, r: 70, color: '#c94f4f',
    lines: ['Oil received. The coast breathes easier.', 'Ships will find home tonight.', 'Mind the rocks on your way down.'] },
  { id: 'miller', name: 'The Miller', role: 'Old Moth Windmill', x: 1265, y: 500, r: 70, color: '#8c5a3b',
    lines: ['Barley in. The sails approve.', 'Festival flour starts right here.', 'Sails turn, flour follows.'] },
];

// Delivery quest chain: pick up at `from`, carry to `to`, earn coins.
// askLines/doneLines are the v4 dialogue pack; askSpeaker/doneSpeaker are
// NPC ids (see NPCS) so the dialogue box names the actual person.
export const QUESTS = [
  { id: 'q1', title: 'Warm Rolls for the Inn', from: 'bakery', to: 'inn', item: 'a basket of warm rolls', pay: 12,
    askSpeaker: 'mabel', doneSpeaker: 'marco', tracker: 'Deliver warm rolls to the inn',
    askLines: ['Marco needs these rolls still warm.', 'Run, courier \u2014 crackle waits for no one.'],
    doneLines: ['Still crackling! Mabel outdid herself again.', 'Coins counted. Soup meets rolls at last.'] },
  { id: 'q2', title: 'Lantern Oil for Gullspire', from: 'harbor', to: 'lighthouse', item: 'a flask of lantern oil', pay: 20,
    askSpeaker: 'juno', doneSpeaker: 'gullspire-keeper', tracker: 'Take lantern oil to Gullspire Light',
    askLines: ["Gullspire's light is thirsty tonight.", 'Follow the golden route, courier.'],
    doneLines: ['Oil received. The coast breathes easier.', 'Ships will find home tonight.'] },
  { id: 'q3', title: 'Barley Sacks to the Windmill', from: 'farm', to: 'windmill', item: 'two sacks of barley', pay: 24,
    askSpeaker: 'hattie', doneSpeaker: 'miller', tracker: 'Haul barley sacks to the windmill',
    askLines: ['Two barley sacks for Old Moth.', 'Mind the ridge wind, courier.'],
    doneLines: ['Barley in. The sails approve.', 'Festival flour starts right here.'] },
  { id: 'q4', title: 'Copper Rivets for Pell', from: 'mine', to: 'smithy', item: 'a pouch of copper rivets', pay: 26,
    askSpeaker: 'fen', doneSpeaker: 'pell', tracker: 'Bring copper rivets to Pell',
    askLines: ['Pell needs rivets before festival repairs.', 'Copperdeep dug them. You deliver them.'],
    doneLines: ['Rivets! Now the lantern frames behave.', 'Tell Fen his copper sings true.'] },
  { id: 'q5', title: 'Chapel Candles', from: 'market', to: 'chapel', item: 'a box of chapel candles', pay: 18,
    askSpeaker: 'wren', doneSpeaker: 'wren', tracker: 'Carry chapel candles up the hill',
    askLines: ['Candles for the chapel, please, courier.', 'The vale looks darker without them.'],
    doneLines: ['Every candle lit, every window answered.', 'Festival light begins on this hill.'] },
  { id: 'q6', title: 'Firefly Lanterns for the Festival', from: 'grove', to: 'market', item: 'a crate of firefly lanterns', pay: 40,
    askSpeaker: 'ivy', doneSpeaker: 'mabel', tracker: 'Bring firefly lanterns to the market',
    askLines: ['Firefly lanterns, ready for the festival.', 'Carry them gently.', 'They are still dreaming.'],
    doneLines: ['Look \u2014 the whole market is glowing!', 'Lanternvale lights up, thanks to you!'] },
];

// Collectible paper lanterns scattered off the beaten path.
export const LANTERNS = [
  [900, 900], [2050, 620], [2550, 1180], [1050, 1650], [1900, 1900],
  [3100, 900], [760, 2100], [2380, 1980], [1350, 760], [2980, 2050],
  [480, 760], [2150, 1420], [880, 1420], [2620, 340], [1700, 420],
  [1180, 1980], [3200, 1500], [640, 2280], [2250, 2280], [3050, 2200],
];

// Zones: the vale reads as five distinct regions. Entering one raises its
// name banner; `tint` washes the terrain, `particle` is its ambient drift,
// and `accent` colours the banner rule and minimap wash. Bounds are checked
// in order, so the market town wins over the meadows around it.
export const ZONES = [
  { id: 'market', name: 'Lantern Market', sub: 'Where every lantern finds a hand',
    xMin: 1280, xMax: 2140, yMin: 920, yMax: 1620,
    tint: 'rgba(246,196,83,.16)', accent: '#f6c453', particle: 'petal' },
  { id: 'harbor', name: 'Saltwind Harbor', sub: 'Salt air, bright water, busy boats',
    xMin: 0, xMax: 980, yMin: 0, yMax: 2500,
    tint: 'rgba(63,159,184,.20)', accent: '#57b6cf', particle: 'spray' },
  { id: 'ridge', name: 'The North Ridge', sub: 'Wind, stone, and the whole vale below',
    xMin: 980, xMax: 3400, yMin: 0, yMax: 920,
    tint: 'rgba(110,128,150,.24)', accent: '#a8c4dc', particle: 'pollen' },
  { id: 'farm', name: 'Barleybrook Fields', sub: 'Barley gold under a wide sky',
    xMin: 2300, xMax: 3400, yMin: 920, yMax: 2500,
    tint: 'rgba(224,168,60,.20)', accent: '#e0a83c', particle: 'pollen' },
  { id: 'grove', name: 'Firefly Grove', sub: 'Follow the glow, step softly',
    xMin: 980, xMax: 2300, yMin: 1620, yMax: 2500,
    tint: 'rgba(38,92,58,.30)', accent: '#7ac74f', particle: 'firefly' },
];

export function zoneAt(x, y) {
  return ZONES.find((z) => x >= z.xMin && x < z.xMax && y >= z.yMin && y < z.yMax) || ZONES[0];
}

// Vehicles the player can mount with E.
export const VEHICLES = [
  { id: 'bike', name: 'Bicycle', x: 1760, y: 1200, speed: 340, color: '#c94f4f' },
  { id: 'cart', name: 'Delivery Cart', x: 1620, y: 1210, speed: 430, color: '#8a6a42' },
  { id: 'bike2', name: 'Bicycle', x: 520, y: 1460, speed: 340, color: '#3f7f8c' },
];
