# Credits

Geoveris uses art and data made by other people. This file lists every
third-party work that is in this repository, who made it, and under what
terms.

**Keeping this current:** whenever a third-party file is added to, removed
from, or regenerated in the repository, update this file in the same change.
Each entry names the files it covers so a missing one is easy to spot.

Last checked against the repository: 2026-12-27.

---

## Art

### Kenney Roguelike/RPG pack

- **Files:** `client/prototype/tiles/Kenney.png`
- **Author:** Kenney Vleugels for Kenney (www.kenney.nl), with help by Lynn Evers
- **License:** Creative Commons Zero (CC0 1.0), http://creativecommons.org/publicdomain/zero/1.0/
- **Source:** https://kenney.nl/assets/roguelike-rpg-pack
- **Changes:** none
- **Used for:** all ground, plants, rocks and site structures in the prototype
- Credit is not required by the license. It is given here because it is deserved.

### Snow tiles (derived from the Kenney pack)

- **Files:** `client/prototype/tiles/Snow.png`
- **Based on:** the sand tiles of the Kenney Roguelike/RPG pack above (CC0)
- **Changes:** recolored from sand to snow and cut into a small sheet by
  `tools/make_snow_tiles.py`. The shapes are Kenney's; only the four colors differ.
- **Used for:** snow ground in the prototype

### Grass shore tiles (derived from the Kenney pack)

- **Files:** `client/prototype/tiles/Grass.png`
- **Based on:** the sand tiles of the Kenney Roguelike/RPG pack above (CC0)
- **Changes:** recolored by `tools/make_grass_tiles.py` to the pack's own grass
  green, with the rim in the earth colors of the pack's pond bank and one pixel
  of its shallow water color added outside the rim. The shapes are Kenney's.
- **Used for:** the edge of grass where it meets water (shores and marsh pools)

### DawnLike 16x16 Universal Rogue-like tileset v1.81

- **Files:**
  - `client/sprites/creature/small/` (23 files): small creatures
  - `client/sprites/item/` (18 files): pictures of the things a player carries,
    and of an errand
  - `client/prototype/tiles/Floor.png`, `Ground0.png`, `Hill0.png`, `Tree0.png`,
    `Wall.png`: terrain sheets
- **Author:** DragonDePlatino. Palette by DawnBringer.
- **License:** Creative Commons Attribution 4.0 (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/
- **Source:** https://opengameart.org/content/dawnlike-16x16-universal-rogue-like-tileset-v181
- **Changes:**
  - Small creatures: each one's two animation frames were cut out of the pack's
    `Characters` sheets and put side by side in a file of its own, by
    `tools/build_creatures.py`. The pixels are unchanged. The file names
    (rat, wolf and so on) are ours; the pack does not name its sprites.
  - Item pictures: each one was cut out of the pack's `Items` sheets
    (`ShortWep`, `MedWep`, `LongWep`, `Shield`, `Armor`, `Hat`, `Potion`,
    `Money`, `Chest0`, `Scroll`) and put in a file of its own, by
    `tools/build_item_icons.py`. The pixels are unchanged. The file names
    (sword, chainmail, potion and so on), and which picture stands for which
    item, are ours.
  - Terrain sheets: none.
- **Used for:** the small creatures are drawn by the prototype as the small,
  common creatures of the world. The item pictures are shown in the
  prototype's pack and trade screens, as the coins and potions lying on the
  ground, beside the gold and load counts, and (the scroll) over the head of
  a villager who has an errand to give. The terrain sheets are not drawn by the game
  (the prototype stopped using them on 2026-12-22); they can still be browsed
  in `client/prototype/tileviewer.html`.
- **Author's request:** the pack's README asks anyone who uses the tileset to
  credit DawnBringer for the palette, and to include the "Platino" sprite from
  the pack somewhere in the game, hidden very well. The sprite is in the
  repository as `client/sprites/creature/small/platino.png` and is marked
  hidden in `client/sprites/creatures.json`. In the prototype, one small
  creature in a thousand is drawn as Platino (`PLATINO_ODDS` in
  `client/prototype/creaturegen.js`). Do not advertise where.

### Cabbit Bases Collection 0.3 (character bodies)

- **Files:** `client/sprites/base/` and `client/sprites/parts/` (147 files)
- **Authors:** sprite bases created by, or based on work by, Svetlana
  Kushnariova (Cabbit) and diamonddmgirl. Collected by AntumDeluge.
- **License:** Creative Commons Zero (CC0 1.0)
- **Source:** https://opengameart.org/node/79237
  - Original sprites by Cabbit: https://opengameart.org/node/24944
  - Additional sprites by diamonddmgirl: https://opengameart.org/node/67861
- **Changes:** none. Copied and sorted into folders by `tools/build_sprite_manifest.py`.
- **Used for:** the player's character. The prototype's character builder puts
  it together from the bodies, heads, ears and eyes in `client/sprites/parts/`;
  `client/charbuilder.html` is an older stand-alone builder.

### Cabbit Art Collection (outfits, people, creatures)

- **Files:**
  - `client/sprites/outfit/` (171 files): hair, hats and clothing
  - `client/sprites/people/` (148 files): ready-made people
  - `client/sprites/creature/cabbit/` (19 files): animals, creatures and elementals
- **Authors:** artwork by, or based on work by, Svetlana Kushnariova (Cabbit).
  The collection also draws on submissions by diamonddmgirl. Collected by AntumDeluge.
- **License:** OpenGameArt.org Attribution (OGA-BY) 3.0. The license text is in
  the collection's `LICENSE.txt`. The collection's README states that OGA-BY
  allows re-licensing under Creative Commons Attribution (CC BY) 3.0,
  https://creativecommons.org/licenses/by/3.0/
- **Source:** https://opengameart.org/node/79804
  - Cabbit: https://opengameart.org/node/24823, https://opengameart.org/node/50909,
    https://opengameart.org/node/72969
  - diamonddmgirl: https://opengameart.org/node/66147, https://opengameart.org/node/72198
- **Changes:** the files are unchanged. Copied and sorted into folders by
  `tools/build_sprite_manifest.py` (outfits) and `tools/build_creatures.py`
  (people and creatures). The prototype recolors the hair and beard sprites
  while it runs, so that every style can be had in every hair color
  (`client/prototype/chargen.js`); the colors used are taken from the hair
  sprites themselves.
- **Used for:** the hair and clothes of the player's character, chosen in the
  prototype's character builder (and in the older `client/charbuilder.html`).
  The people and creatures are drawn by the prototype as human-sized enemies,
  townsfolk and beasts.

### Derived creatures (made from the Cabbit art above)

- **Files:** `client/sprites/creature/derived/` (4 files): `zombie-m-001.png`,
  `zombie-f-001.png`, `orc-001.png`, `giant-001.png`
- **Based on:** bodies from the Cabbit Bases Collection (CC0) and clothing and
  hair from the Cabbit Art Collection (OGA-BY 3.0), both credited above. The
  exact files each one is made from are listed under `madeFrom` in
  `client/sprites/creatures.json`.
- **Changes:** made by `tools/build_creatures.py`. The original work has been
  modified:
  - zombies: an unchanged ash-toned body with clothing and hair layered on
  - orc: the skin of the body recolored green, with clothing layered on
  - giant: the skin of the body recolored pale blue, clothing layered on, and
    the result enlarged to twice the size with the Scale2x rule
- **License:** because they include OGA-BY 3.0 clothing and hair, these files
  carry that license's attribution requirement.
- **Used for:** humanoid monsters in the prototype.

---

## Our own art

Not third-party work. Listed so that nobody goes looking for a source.

### Held weapons

- **Files:** `client/sprites/weapon/` (6 files): `axe.png`, `club.png`,
  `dagger.png`, `spear.png`, `staff.png`, `sword.png`
- **Made by:** `tools/make_weapons.py`, which draws each one pixel by pixel
  from small pictures written in the script itself. No third-party art goes
  into them. Where the hand is in each frame was read off the slim bodies of
  the Cabbit Bases Collection, so that the weapons fit those bodies, and the
  outline color of the wooden ones is the one the Cabbit canes use.
- **Used for:** the weapon in the hand of the player's character in the
  prototype.

### Body armor and shields

- **Files:**
  - `client/sprites/armor/` (3 files): `armor-chain.png`, `armor-leather.png`,
    `armor-plate.png`, the body armor as worn
  - `client/sprites/shield/` (2 files): `iron-shield.png`, `wooden-shield.png`,
    the shields as carried
- **Made by:** `tools/make_armor.py`. The shields are drawn pixel by pixel from
  small pictures written in the script itself, and no third-party art goes into
  them. The body armor is painted by the script onto the shape of the slim
  bodies of the Cabbit Bases Collection (CC0, credited above): where a body
  has its outline the armor gets an outline, and where it has skin the armor
  gets its metal or leather. Only the shape is taken from the bodies; the
  colors and patterns are the script's. Where a shield sits in each frame was
  read off the same bodies.
- **Used for:** the armor and shield worn by the player's character in the
  prototype. The helmet a character wears is `helmet-001.png` of the Cabbit
  Art Collection, and the small pictures of armor in the pack and trade
  screens are from DawnLike; both are credited above.

---

## Data

The files in `data/geodata/v1/` (1,561 `.bin` files) are our own product. Each
cell holds one terrain class and one population class, worked out from the two
sources below by the scripts in `tools/geodata/`. The source files themselves
are not in the repository.

### Elevation: Viewfinder Panoramas DEM3

- **Author:** Jonathan de Ferranti, https://viewfinderpanoramas.org/dem3.html
- **What it is:** 3 arc-second digital elevation models. The site says they are
  "mainly based on data collected by the 2000 Shuttle Radar Topography Mission"
  (NASA SRTM), with gaps filled and corrected from other sources.
- **Obtained from:** the mirror at https://bailu.ch/dem3/, which repackages the
  Viewfinder Panoramas tiles and asks public projects to mention the source.
- **Terms:** the site gives terms of use rather than a named license. As read
  on 2026-12-23 at https://www.viewfinderpanoramas.org: data "may be reproduced
  for research and private use", "Limited commercial use is OK, but anyone
  contemplating large scale reproduction should contact me", and reuse needs
  an acknowledgement with a link to the source page, or written permission.
- **Used for:** the terrain class of each cell (elevation and roughness)

### Population: WorldPop

- **Author:** WorldPop, https://www.worldpop.org
- **What it is:** population counts for the USA, 2020, from the "Unconstrained
  individual countries 2000-2020 (100m resolution)" dataset
  (file `usa_ppp_2020.tif`, from
  https://data.worldpop.org/GIS/Population/Global_2000_2020/2020/USA/)
- **License:** the WorldPop site states that "WorldPop datasets are licensed
  under the Creative Commons Attribution 4.0 International License",
  https://creativecommons.org/licenses/by/4.0/
- **Used for:** the population class of each cell

---

## To confirm

These points could not be settled from the sources at hand. They are listed so
that nobody mistakes a gap for a checked fact.

- **WorldPop citation and DOI.** WorldPop asks for a specific citation for each
  dataset. The page for the USA 2020 file could not be read on 2026-12-23, so
  the exact citation text and DOI are missing above.
- **Viewfinder Panoramas and a public release.** The terms allow private use and
  "limited commercial use". Whether shipping terrain classes derived from the
  data in a public game is within that has not been asked of the author.
- **Individual authors of the outfit sprites.** The Cabbit Art Collection names
  its contributors as a group, not per file.

---

## Not in the repository

Other packs have been downloaded for evaluation and are kept outside the
repository. They need an entry above on the day any of their files is added:
Kenney Roguelike Caves and Dungeons, Kenney Roguelike Characters, Kenney
Roguelike Indoors (all CC0), Kyrise's 16x16 RPG Icon Pack (CC BY 4.0), the rest
of DawnLike (CC BY 4.0), the rest of the Cabbit Art Collection (OGA-BY 3.0),
and Golden UI by Buch.
