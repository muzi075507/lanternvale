# Lanternvale — the town remembers every delivery

**6 deliveries × 5 districts × 30 lanterns × 12 places × 4 errands × 1 letter.**
Every road you walk leaves a golden lantern trail; every delivery lights
that district's main lantern for good. The festival map is the one you drew.

[![make.fun bounty](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/muzi075507/lanternvale/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/muzi075507/lanternvale/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)

An original open-world game that plays offline in a desktop browser.
You are the courier of Lanternvale, a hand-placed valley town: cross it
on foot, by bicycle, or in the parcel cart; carry six deliveries in story order between
the harbor, market, farm, mine, chapel and lighthouse; take free side
errands from the market notice board in any order; feed the festival
prep board; spend coins and lanterns at the festival stall; open raft,
mine-cart and zipline shortcuts; gather twenty stray paper lanterns;
and deliver the seventh parcel — the one nobody remembers sending.

## Play

Open `game/index.html` in Chrome (or serve the folder: `node serve.ts`,
then visit http://localhost:8080). No network, no build step.

- **WASD / arrows** move · **Shift** run · **E** talk / pick up / ride
- **Space / J** swing your sword at wild monsters
- **M** big map with route · **R** rain · **N** skip to dusk · **O** overlay on/off
- **E** at the notice board / prep board / festival stall opens menus (**1–4** choose)
- **Click** anywhere to walk there

## What's in the world

- A 3400×2500 valley: Saltwind Harbor, Lantern Market, Barleybrook Farm,
  Copperdeep Mine, Gullspire Light, Old Moth Windmill, Hilltop Chapel,
  Firefly Grove and more, joined by roads and a river bridge
- Six chained delivery quests (order-locked) plus four free side errands,
  a five-group festival prep board that strings lights across the plaza
  as it fills, a coin/lantern shop (rolls, tea, courier boots, lantern
  charm), three permanent shortcuts (river raft, mine cart, windmill
  zipline), and the seventh-parcel letter ending with a wish choice,
  in a three-act story (Act I First Light,
  Act II The Town Wakes, Act III The Night of Lanterns) with a dotted
  route guide, a quest tracker (objective, distance, compass, progress
  pips, festival countdown, six-delivery checklist), dialogue reply
  choices with friendship hearts, a read-only satchel hotbar (parcel /
  lanterns / coins), act title cards, and a pillar of light over the
  current objective — the presentation overlay toggles with **O**
- Five regions with their own palettes and ambient drift — teal harbor
  spray, market blossom petals, slate ridge, golden farm fields,
  deep-teal firefly grove, rust-red copper scree at the mine — each
  announced by a serif name banner on entry
- A title screen over the living, slowly panning market
- Light swordplay: lantern-core slimes (teal and violet in the grove,
  amber on the mine scree), a grove mushroom and a lantern bat hop
  after you; pop them for coins and paper lanterns (the delivery
  route never requires a fight)
- Twelve NPCs with three lines of dialogue each (talk again to hear the
  next), boats, a rotating lighthouse beam,
  turning windmill sails, market stalls and a fountain
- Day cycle with dusk and night lights, rain, fireflies, festival lights
- Minimap + full map, stamina, coins, collectible lanterns
- World art drawn in Canvas 2D, all sound synthesized with WebAudio,
  plus AI-generated paintings (SDXL on free GPUs) in `game/assets/`:
  the title-screen panorama, five region banner cards, portraits for
  the courier, Mabel the baker, Pell the smith and the Gullspire
  keeper, a lantern-festival finale card, a parchment frame for the
  big map, seamless ground textures, character sprites and painted
  monster sprites, and painted building cut-outs for the bakery,
smithy forge, harbor sheds, farmhouse, chapel and lighthouse.
  Delete the folder and the hand-drawn Canvas scene shows instead

## Layout

- `game/` — the static game (`index.html` + `src/` ES modules)
- `screenshots/` — real renders of the game
- `main.ts` — hands the entry in: copies `game/` + `screenshots/` to the
  output directory and writes `dossier.json` via `vendor/makefun-game.ts`

Entered in [Make the best open world game](https://make.fun/bounty/best-open-world-game-20261224-0000) on make.fun.
