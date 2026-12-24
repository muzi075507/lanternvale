# AI-generated art (SDXL, free GPUs; v7 paintings refreshed)

These paintings ship with the game and are picked up automatically.
Missing files are fine — the hand-drawn Canvas scene is used instead.

- `title-bg.jpg` — title screen backdrop (landscape, ideally 1920x1080)
- `region-market.jpg` — Lantern Market banner card
- `region-harbor.jpg` — Saltwind Harbor banner card
- `region-fields.jpg` — Barleybrook Fields banner card
- `region-grove.jpg` — Firefly Grove banner card
- `region-mine.jpg` — The North Ridge banner card (mine / ridge art)

Banner cards are centre-cropped to a wide strip, so keep the subject
in the middle band of the image.

- `npc-courier.jpg` — the courier, title-screen medallion
- `npc-blacksmith.jpg` — Pell the smith, dialogue avatar
- `npc-keeper.jpg` — the Gullspire keeper, dialogue avatar
- `npc-baker.jpg` — Mabel the baker, dialogue avatar
- `festival.jpg` — lantern-festival finale card (last delivery)
- `map-parchment.jpg` — painted parchment frame behind the big map

## Tile textures + sprites (v6)

Seamless ground tiles, repeated with `createPattern` inside the
pre-rendered terrain (roofs pattern per building). Any subset may be
present; missing surfaces keep their hand-drawn painting.

- `tex-grass.jpg` — meadow base · `tex-cobble.jpg` — market plaza
- `tex-dirt.jpg` — road bed · `tex-water.jpg` — river + sea
- `tex-sand.jpg` — beach strip · `tex-roof.jpg` — building roofs
  (building colour stays as a tint over it)
- `tex-wheat.jpg` — farm fields · `tex-forest.jpg` — grove floor

Transparent cut-out sprites, drawn instead of the hand-drawn figures:

- `spr-courier.png` — the player (faces right; mirrored when walking left)
- `spr-villager.png` — every NPC
- `spr-tree.png` — every tree (half mirrored for variety)
- `spr-lantern.png` — collectible + dropped paper lanterns
- `spr-slime-teal.png` / `spr-slime-amber.png` / `spr-slime-violet.png`
  — lantern-core slimes (grove / mine scree / grove+ridge)
- `spr-bat.png` — the mine lantern bat · `spr-mushroom.png` — grove
  mushroom (missing monster sprites keep the hand-drawn jelly)

## Painted buildings (ModelScope)

Cut-out building elevations drawn instead of the hand-drawn buildings
(ground-line anchored; missing file keeps the hand-drawn version):

- `bld-bakery.png` — Crumb & Ember Bakery (sign lettered in code)
- `bld-smithy.png` — Pell's stone forge (cropped from a building sheet)
- `bld-fishmarket.png` / `bld-netloft.png` — harbor warehouse sheds
  (cropped from a warehouse pattern sheet; fish/net signs stay live)
- `bld-farmhouse.png` — Barleybrook Farm thatched farmhouse
- `bld-chapel.png` — Hilltop Chapel
- `bld-lighthouse.png` — Gullspire Light + keeper's cottages
  (the rotating beam is still drawn live over the painting)
