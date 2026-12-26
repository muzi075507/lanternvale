# RUSTCORE — press V, enter the cockpit

**4 regions × 6 guns × 5 NPCs × 3 bosses × 5 chapters.**
Command from above, kill from inside: god view scans, marks weak points,
launches swarm missiles and lays magnetic mines; first-person cockpit
fires the railgun into glowing cores. Some enemies cannot be beaten
without switching — the shield warden only flips when mined from above,
then its belly core can only be shot from the cockpit.

[![make.fun bounty](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/muzi075507/lanternvale/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/muzi075507/lanternvale/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)

An original 3D open-world mech game that plays offline in a desktop
browser (Three.js vendored locally, no network, no build step).
You are "Crow", a scavenger piloting the hand-built mech Iron Crow across
a rusted wasteland after the Rust Day: four regions (scavenger camp,
salt canyon, sunken factory, furnace arena), five NPCs with dialogue and
services, six weapons with distinct effects and elemental counters,
three multi-phase bosses, a five-chapter quest line, backpack and
crafting, minimap, synthesized WebAudio music and effects, and a slim
translucent collapsible HUD that keeps the center of the screen clear.

## Play

Serve the folder (ES modules need http) or open via any static server:

- `npx serve game` or `python3 -m http.server -d game`, then open the page.

- **WASD** move · **V** god view / first-person cockpit
- **Mouse drag** look · **Click** fire · **1–6** switch weapon
- **Q** scan / swarm missiles (god view) · **E** magnetic mines
- **F** talk · **B** backpack · **H** repair kit · **G** energy cell
- **U** hide/show UI · **M** mute · **N** advance quest chapter

## What's in the world

- Dual-view exclusive abilities: scanning, part-tearing and heat
  management borrowed from Armored Core VI (ACS stagger), Horizon
  (component removal), Titanfall 2 (battery/core) and MechWarrior (heat)
- True skeletal animation (18-bone mech, 15-bone boss with jaw),
  procedural rust textures, PBR materials, eclipse sky, factory-city
  skyline, lava cracks, searchlights and ember particles — zero
  external assets
- Weapon/attack/dialogue effects, damage numbers, combo counter,
  hitstop, screen shake, health/energy/heat bars, backpack, minimap

## Layout

- `game/` — the static game (`index.html` + `main.js` + vendored Three.js)
- `screenshots/` — real renders of the game
- `main.ts` — hands the entry in: copies `game/` + `screenshots/` to the
  output directory and writes `dossier.json` via `vendor/makefun-game.ts`

Entered in [Make the best open world game](https://make.fun/bounty/best-open-world-game-20261224-0000) on make.fun.
