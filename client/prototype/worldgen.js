/**
 * Geoveris world generator (prototype).
 *
 * Turns coarse geodata (one terrain and one population value per ~464 m cell)
 * into 1 m tiles. Everything is a pure function of tile coordinates, so every
 * player computes the same world and nothing is stored.
 *
 * This file has no drawing code. It says what each tile is (ground family,
 * edge shape, decoration); the page decides which sprites show that.
 *
 * Portability: results use only 32-bit integer math plus + - * / and
 * Math.floor on doubles. No sin, cos or pow, whose last bits can differ
 * between engines. Keep it that way so a server or another client agrees
 * exactly.
 *
 * Coordinates: integer tiles, x grows east, y grows north.
 *
 * Works as a plain browser script (global WorldGen) and with Node require().
 */
(function (root) {
'use strict';

// ============================================================
// CONSTANTS
// ============================================================
const CHUNK = 16;          // tiles per chunk side
const COARSE = 2;          // ground is decided per 2x2 block of tiles (see EDGES below)
const MAX_CHUNKS = 256;    // cached chunks before the oldest is dropped

const WARP_SCALE = 64;     // tiles; wavelength of the wobble on geodata cell borders
const WARP_AMP = 48;       // tiles; how far a cell border can be pushed
const PATCH_SCALE = 32;    // tiles; typical size of ground patches
const WEAR_SCALE = 20;     // tiles; typical size of worn ground near people
const GROVE_SCALE = 26;    // tiles; typical size of groves and clearings
const COVER_SCALE = 140;   // tiles; typical size of a stretch of woods, marsh and the like (see COVER)

const SITE_GRID = 200;     // tiles; the world is cut into squares this size, at most one site in each
const SITE_MARGIN = 30;    // tiles; a site's center keeps this far from the edge of its square,
                           // which is more than any site radius, so a site never leaves its square
const MAX_SITES = 4096;    // cached squares before the oldest is dropped

// Hash channels. Each use of the hash gets its own, so the patterns are unrelated.
const S_WARP_X = 11, S_WARP_Y = 12, S_GROVE = 30, S_PATCH = 40, S_DECOR = 50,
      S_PICK = 51, S_VARIANT = 52, S_WEAR = 60, S_QUANTILE = 999,
      S_SITE = 70, S_SITE_X = 71, S_SITE_Y = 72, S_SITE_SIZE = 73, S_SITE_NAME = 74,
      S_SITE_EDGE = 75, S_SITE_ITEM = 76, S_SITE_TREE = 77,
      S_COVER = 200;   // and two channels for each cover after it, to 213

// Ground families. A family's position here is its number in chunk data and
// in the hash channels, so do not reorder this list: that would reshuffle the world.
const FAMILIES = ['deep', 'water', 'snow', 'grass', 'sand', 'dirt', 'meadow', 'stone'];
// Grass has had edge art since 2026-12-30 (tiles/Grass.png): it lies only on water, so it is what rounds a shore or a pool.
const HAS_EDGES = [false, false, true, true, true, true, true, true];
const F = {};
FAMILIES.forEach((name, i) => { F[name] = i; });

// Which ground lies on top where two families meet, lowest first. The higher
// one is drawn over the other with a shaped edge, if it has edge art (HAS_EDGES).
// Snow lies on everything.
const LAYERS = ['deep', 'water', 'grass', 'sand', 'dirt', 'meadow', 'stone', 'snow'];
const RANK = FAMILIES.map(name => LAYERS.indexOf(name));

// EDGES
// Edge codes 0-8 are a position in a 3x3 patch, row * 3 + col, with row 0 on
// the north side: 0 is the north-west corner piece, 4 the interior, 8 the
// south-east corner piece. Codes 9-12 are interior tiles with one corner cut
// out, for where two straight edges meet on the inside.
// Because ground is decided per 2x2 block, a region is never one tile wide,
// so these 13 shapes cover every case.
const EDGE_FILL = 4;
const EDGE_HOLE_SE = 9, EDGE_HOLE_SW = 10, EDGE_HOLE_NE = 11, EDGE_HOLE_NW = 12;

// Decorations. A tile stores an index into this list (0 = none).
const DECOR_KEYS = ['', 'roundTrees', 'darkRoundTrees', 'pines', 'darkPines', 'deadTrees',
  'bushes', 'darkBushes', 'plants', 'flowers', 'scrub', 'brownRocks', 'mossyBrownRocks',
  'grayRocks', 'mossyGrayRocks', 'rubble', 'grassStones', 'waterRocks',
  // Site structures. A tent is four tiles: NW and NE on the north row, SW and SE below.
  'signpost', 'tentGreenNW', 'tentGreenNE', 'tentGreenSW', 'tentGreenSE',
  'tentCreamNW', 'tentCreamNE', 'tentCreamSW', 'tentCreamSE', 'caveLeft', 'caveRight'];
const D = {};
DECOR_KEYS.forEach((name, i) => { D[name] = i; });
// These cover the whole tile, so they only go on plain interior ground
const FULL_TILE_DECOR = [D.rubble, D.grassStones, D.waterRocks];

// ============================================================
// TERRAIN TYPES
// What each of the 16 geodata terrain types is made of.
//   ground:  the main ground family
//   patches: other ground mixed in, [family, cover] with cover the rough share of area
//   trees:   chance of a tree per tile of grass or meadow, before groves and population
//   kind:    'round', 'pine' or 'mixed'
//   rocks:   chance of a rock per tile
//   flowers: chance of a flower per tile of grass
//   arid:    dry scrub instead of green plants on dirt and sand
// ============================================================
const TERRAIN = [
  /*  0 Deep ocean       */ { ground: 'deep',   patches: [] },
  /*  1 Shallow water    */ { ground: 'water',  patches: [['sand', 0.05]] },
  /*  2 Tidal flat       */ { ground: 'sand',   patches: [['water', 0.12], ['grass', 0.15]], rocks: 0.01 },
  /*  3 Flatlands        */ { ground: 'grass',  patches: [['meadow', 0.22], ['dirt', 0.04]], trees: 0.03, kind: 'round', rocks: 0.004, flowers: 0.02 },
  /*  4 Plains           */ { ground: 'grass',  patches: [['meadow', 0.15], ['dirt', 0.05]], trees: 0.015, kind: 'round', rocks: 0.004, flowers: 0.03 },
  /*  5 High plains      */ { ground: 'grass',  patches: [['dirt', 0.12], ['meadow', 0.08]], trees: 0.005, kind: 'round', rocks: 0.012, flowers: 0.008 },
  /*  6 Plateau          */ { ground: 'dirt',   patches: [['stone', 0.12], ['sand', 0.15]], rocks: 0.02, arid: true },
  /*  7 Rolling hills    */ { ground: 'meadow', patches: [['grass', 0.20], ['dirt', 0.04]], trees: 0.10, kind: 'round', rocks: 0.004, flowers: 0.02 },
  /*  8 Foothills        */ { ground: 'meadow', patches: [['stone', 0.08], ['grass', 0.12], ['dirt', 0.05]], trees: 0.08, kind: 'mixed', rocks: 0.02, flowers: 0.01 },
  /*  9 Rugged lowlands  */ { ground: 'dirt',   patches: [['stone', 0.22], ['meadow', 0.10]], trees: 0.03, kind: 'mixed', rocks: 0.06 },
  /* 10 Mountain valleys */ { ground: 'meadow', patches: [['stone', 0.10], ['grass', 0.10]], trees: 0.10, kind: 'pine', rocks: 0.02, flowers: 0.01 },
  /* 11 Rugged mountains */ { ground: 'stone',  patches: [['meadow', 0.15], ['dirt', 0.08]], trees: 0.06, kind: 'pine', rocks: 0.05 },
  /* 12 Alpine meadow    */ { ground: 'grass',  patches: [['stone', 0.12], ['meadow', 0.15]], trees: 0.01, kind: 'pine', rocks: 0.03, flowers: 0.06 },
  /* 13 Alpine slopes    */ { ground: 'stone',  patches: [['snow', 0.18], ['meadow', 0.06]], trees: 0.01, kind: 'pine', rocks: 0.08 },
  /* 14 Extreme peaks    */ { ground: 'snow',   patches: [['stone', 0.28]], rocks: 0.05 },
  /* 15 Impassable       */ { ground: 'stone',  patches: [['snow', 0.10]], rocks: 0.30 },
];

// ============================================================
// HASH AND NOISE
// ============================================================

// Deterministic hash of two integers and a channel, in [0, 1).
// 32-bit integer math only, so any language can reproduce it exactly.
function hash(x, y, s) {
  let h = (s | 0) ^ 0x9E3779B9;
  h = Math.imul(h ^ (x | 0), 0x85EBCA6B); h ^= h >>> 13;
  h = Math.imul(h ^ (y | 0), 0xC2B2AE35); h ^= h >>> 16;
  h = Math.imul(h, 0x27D4EB2F); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// Smooth noise in [0, 1): random values on a grid `scale` tiles apart, blended between
function vnoise(x, y, scale, s) {
  const fx = x / scale, fy = y / scale;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  let tx = fx - x0, ty = fy - y0;
  tx = tx * tx * (3 - 2 * tx);
  ty = ty * ty * (3 - 2 * ty);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s);
  const c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  const top = a + (b - a) * tx;
  return top + (c + (d - c) * tx - top) * ty;
}

// Two layers of vnoise: broad shapes with finer detail on top
function fnoise(x, y, scale, s) {
  return (vnoise(x, y, scale, s) * 2 + vnoise(x, y, scale / 2.3, s + 1)) / 3;
}

// fnoise values bunch up around 0.5, so "above 0.8" is not "20% of the area".
// This table of sorted samples turns a wanted share of area into the noise
// level that gives it. The sample points are fixed, so it is the same everywhere.
const QUANTILES = (function () {
  const n = 64, vals = new Float64Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++)
      vals[j * n + i] = fnoise(i * 37.31, j * 53.77, 10, S_QUANTILE);
  vals.sort();
  return vals;
})();

// Noise level that is exceeded over about `cover` (0-1) of the area
function coverThreshold(cover) {
  if (cover <= 0) return 2;
  const i = Math.floor((1 - cover) * QUANTILES.length);
  return QUANTILES[Math.max(0, Math.min(QUANTILES.length - 1, i))];
}

// ============================================================
// POPULATION
// ============================================================

// 0 in the wild, rising to 1 in dense places. Population bucket is 0-15.
function development(pop) {
  const d = (pop - 4) / 8;
  return d < 0 ? 0 : d > 1 ? 1 : d;
}

// How much grows: lusher than normal in the wild, thinned out where people are
function vegetationFactor(pop) {
  if (pop <= 1) return 1.3;
  return 1 - 0.75 * development(pop);
}

// ============================================================
// DECORATION TABLE
// For each terrain type and ground family: what can stand on a tile.
// Entries are [chance, decor index, grows], where "grows" marks vegetation
// that follows groves and population.
// ============================================================
function decorFor(t, fam) {
  const trees = t.trees || 0, rocks = t.rocks || 0, flowers = t.flowers || 0;
  // What a cover changes besides those (see COVER): how many bushes and plants
  // (1 is the usual), how many dead trees on dirt, and bare for ground where nothing green grows
  const bushes = t.bushes === undefined ? 1 : t.bushes, plants = t.plants === undefined ? 1 : t.plants;
  const dead = t.dead === undefined ? 0.006 : t.dead, green = t.bare ? 0 : 1;
  const round = t.kind === 'round' || t.kind === 'mixed';
  const pine = t.kind === 'pine' || t.kind === 'mixed';
  const share = t.kind === 'mixed' ? 0.5 : 1;
  const out = [];
  const add = (chance, key, grows) => { if (chance > 0) out.push([chance, key, !!grows]); };

  if (fam === F.grass) {
    if (round) add(trees * share, D.roundTrees, true);
    if (pine) add(trees * share, D.pines, true);
    add(0.025 * bushes * green, D.bushes, true);
    add(0.04 * plants * green, D.plants, true);
    add(flowers * green, D.flowers, true);
    add(rocks * 0.5, D.grassStones, false);
    add(rocks * 0.5, D.mossyGrayRocks, false);
  } else if (fam === F.meadow) {
    // Light green trees and bushes all but vanish on meadow, so only dark ones here
    if (round) add(trees * share, D.darkRoundTrees, true);
    if (pine) add(trees * share, D.darkPines, true);
    add(0.03 * bushes * green, D.darkBushes, true);
    add(0.02 * plants * green, D.plants, true);
    add(rocks, D.mossyGrayRocks, false);
  } else if (fam === F.dirt) {
    add((t.arid ? 0.02 : 0.01) * plants * green, t.arid ? D.scrub : D.plants, true);
    add(0.01 + rocks * 0.6, D.brownRocks, false);
    add(rocks * 0.4, D.mossyBrownRocks, false);
    add(dead, D.deadTrees, false);
  } else if (fam === F.stone) {
    // Gray rocks are the same gray as stone ground, so brown and mossy ones here
    add(0.06 + rocks, D.rubble, false);
    add(0.02 + rocks * 0.5, D.brownRocks, false);
    add(0.02, D.mossyGrayRocks, false);
    add(trees * 0.15, D.darkPines, true);
  } else if (fam === F.sand) {
    add(0.008, D.brownRocks, false);
    add((t.arid ? 0.012 : 0.008) * plants * green, t.arid ? D.scrub : D.plants, true);
  } else if (fam === F.snow) {
    add(0.04, D.grayRocks, false);
    add(0.015, D.brownRocks, false);
  } else if (fam === F.water) {
    add(0.004, D.waterRocks, false);
  }
  return out;
}

// ============================================================
// COVER
// A stretch of ground of one terrain type can be of another character than
// the usual: wooded plains, rocky hills. The geodata knows nothing of this;
// it is made up from noise, in stretches COVER_SCALE tiles or so across, the
// same for every player. Asked for by the user (2026-12-30), who set the
// share of woods: about 30% of plains, hills and mountains, and wooded means
// many more trees, not a tile of trees on every tile.
//   COVERS       the covers; a tile stores its number (0 is open, the usual)
//   COVER_SHARE  for each terrain type, [cover, share of its area], in the
//                order they are tried; what is left is open
//   COVER_MAX_POP a cover found only where the population is this or lower
//   COVER_DEF    what a cover makes of a terrain type (see TERRAIN for the
//                fields; bushes and plants are times the usual, dead is the
//                chance of a dead tree on dirt, bare means nothing green, and
//                a patch can have its own size after its share)
// ============================================================
const COVERS = ['open', 'wooded', 'marsh', 'scrub', 'rocky', 'blighted', 'flowering'];
const CV = {};
COVERS.forEach((name, i) => { CV[name] = i; });
const WOODED = 0.30;
const MARSH_POOL = 9;      // tiles; typical size of a pool in a marsh, where other patches are PATCH_SCALE
const COVER_SHARE = [
  /*  0 Deep ocean       */ [],
  /*  1 Shallow water    */ [],
  /*  2 Tidal flat       */ [['marsh', 0.25]],
  /*  3 Flatlands        */ [['wooded', WOODED], ['marsh', 0.10], ['flowering', 0.08], ['blighted', 0.04]],
  /*  4 Plains           */ [['wooded', WOODED], ['flowering', 0.08], ['marsh', 0.05], ['scrub', 0.05], ['blighted', 0.04]],
  /*  5 High plains      */ [['wooded', WOODED], ['scrub', 0.12], ['flowering', 0.05], ['blighted', 0.04]],
  /*  6 Plateau          */ [['scrub', 0.30], ['rocky', 0.12], ['blighted', 0.05]],
  /*  7 Rolling hills    */ [['wooded', WOODED], ['flowering', 0.08], ['rocky', 0.06], ['blighted', 0.04]],
  /*  8 Foothills        */ [['wooded', WOODED], ['rocky', 0.10], ['flowering', 0.05], ['blighted', 0.04]],
  /*  9 Rugged lowlands  */ [['wooded', WOODED], ['rocky', 0.15], ['scrub', 0.08], ['blighted', 0.05]],
  /* 10 Mountain valleys */ [['wooded', WOODED], ['rocky', 0.10], ['flowering', 0.06], ['blighted', 0.04]],
  /* 11 Rugged mountains */ [['wooded', WOODED], ['rocky', 0.20], ['blighted', 0.04]],
  /* 12 Alpine meadow    */ [['flowering', 0.15], ['rocky', 0.15]],
  /* 13 Alpine slopes    */ [['rocky', 0.20]],
  /* 14 Extreme peaks    */ [],
  /* 15 Impassable       */ [],
];
const COVER_MAX_POP = { blighted: 6 };   // nobody lives by a blighted place
const COVER_DEF = {
  open: (t) => t,
  // 0.22 until 2026-12-31, when the user asked for more trees in the woods
  wooded: (t) => Object.assign({}, t, { trees: 0.30, kind: t.kind || 'round', bushes: 2 }),
  marsh: (t) => Object.assign({}, t, { ground: 'grass', patches: [['water', 0.26, MARSH_POOL], ['meadow', 0.15]],
    trees: (t.trees || 0) * 0.5, plants: 3, rocks: 0.002, flowers: 0.01 }),
  scrub: (t) => Object.assign({}, t, { ground: 'dirt', patches: [['sand', 0.20], ['grass', 0.12]],
    trees: 0.003, arid: true, plants: 4, rocks: Math.max(t.rocks || 0, 0.015), flowers: 0 }),
  rocky: (t) => Object.assign({}, t, { patches: [['stone', 0.30]].concat(t.patches.filter(p => p[0] !== 'stone')),
    rocks: (t.rocks || 0) * 2 + 0.04 }),
  blighted: (t) => Object.assign({}, t, { ground: 'dirt', patches: [['stone', 0.10]], trees: 0, flowers: 0,
    bare: true, dead: 0.09, rocks: Math.max(t.rocks || 0, 0.02) }),
  flowering: (t) => Object.assign({}, t, { ground: 'grass', patches: [['meadow', 0.25]], trees: (t.trees || 0) * 0.5,
    kind: t.kind || 'round', flowers: 0.22, rocks: (t.rocks || 0) * 0.3 }),
};
// The terrain types as each cover makes them: COVERED[cover * 16 + terrain type]
const COVERED = [];
for (let cover = 0; cover < COVERS.length; cover++)
  for (let ter = 0; ter < TERRAIN.length; ter++)
    COVERED.push(COVER_DEF[COVERS[cover]](TERRAIN[ter]));
// The noise level over which a terrain type has each of its covers. The
// covers have a noise field each, so one that is tried later is found only
// where the earlier ones are not: its level is set for its share of what they leave.
const COVER_LEVELS = COVER_SHARE.map(list => {
  let left = 1;
  return list.map(e => {
    const level = coverThreshold(Math.min(1, e[1] / left));
    left -= e[1];
    return { cover: CV[e[0]], level, maxPop: COVER_MAX_POP[e[0]] === undefined ? 15 : COVER_MAX_POP[e[0]] };
  });
});
// The cover of tile (x, y), where the terrain type is `ter` and the population `pop`
function coverOf(x, y, ter, pop) {
  const list = COVER_LEVELS[ter];
  for (let i = 0; i < list.length; i++) {
    if (pop <= list[i].maxPop && fnoise(x, y, COVER_SCALE, S_COVER + list[i].cover * 2) > list[i].level) return list[i].cover;
  }
  return 0;
}

// What can stand on a tile: DECOR_TABLE[(cover * 16 + terrain type) * families + family]
const DECOR_TABLE = [];
for (let i = 0; i < COVERED.length; i++)
  for (let fam = 0; fam < FAMILIES.length; fam++)
    DECOR_TABLE.push(decorFor(COVERED[i], fam));

// Patch thresholds and main ground per cover and terrain type, worked out once
const PATCHES = COVERED.map(t => t.patches.map(p => ({ fam: F[p[0]], level: coverThreshold(p[1]), scale: p[2] || PATCH_SCALE })));
const GROUND = COVERED.map(t => F[t.ground]);

// In a village that stands in the woods a few trees are left standing in the
// clearing (user, 2026-12-30): this chance per tile, away from the signpost
// and from what stands there.
const SITE_TREE_CHANCE = 0.03, SITE_TREE_CLEAR = 4;

// ============================================================
// SITES
// Villages and caves, placed by hash. A site exists as a function of its grid
// square: nothing is stored, and every player finds the same site in the same
// place. Each one clears a patch of ground and stands a few structures on it.
//   ground: the ground family of the clearing
//   radius: [smallest, largest] clearing radius in tiles. Kept generous on
//           purpose: GPS is only good to a few meters, so a site has to be
//           easy to walk into.
// ============================================================
const SITE_TYPES = {
  village: { ground: 'dirt',  radius: [9, 14] },
  cave:    { ground: 'stone', radius: [6, 8] },
};

const VILLAGE_NAME_A = ['Ald', 'Ash', 'Brak', 'Bren', 'Cor', 'Dun', 'El', 'Fen', 'Gar', 'Hol', 'Ith', 'Kel',
  'Lor', 'Mar', 'Nor', 'Oak', 'Pen', 'Rav', 'Sel', 'Stan', 'Thorn', 'Tor', 'Wil', 'Wyn'];
const VILLAGE_NAME_B = ['brook', 'by', 'dale', 'field', 'ford', 'haven', 'holm', 'mere', 'moor', 'stead', 'ton', 'wick'];
const CAVE_NAME_A = ['Black', 'Bone', 'Echo', 'Ember', 'Frost', 'Grim', 'Iron', 'Moss', 'Shadow', 'Storm', 'Whisper', 'Wolf'];
const CAVE_NAME_B = ['Burrow', 'Cavern', 'Delve', 'Den', 'Grotto', 'Hollow', 'Maw', 'Pit'];

// Names are dealt out by rule, not picked by hash. Picked by hash, two places
// side by side can draw the same name, and a player sent to "Stanstead" has to
// be sent to one place. So every grid square has a name of each kind, whether
// or not a site stands in it: square (gx, gy) has name number
// (gx + step * gy) mod n in a list of n names. With the right step a number
// comes again only far away, in every direction. The price is that the names
// lie in a pattern that repeats across the world.

// The step that keeps two squares with the same number furthest apart, and
// how far apart that is: the larger of their east-west and north-south
// distances, in squares.
function nameSpread(n) {
  let best = { step: 1, apart: 1 };
  for (let step = 2; step < n; step++) {
    let apart = n;   // along a row the number comes again after n squares
    for (let dy = 1; dy < apart; dy++) {
      const r = ((-step * dy) % n + n) % n;   // how far east the number of this square is found dy rows up
      apart = Math.min(apart, Math.max(dy, Math.min(r, n - r)));
    }
    if (apart > best.apart) best = { step, apart };
  }
  return best;
}

// Every name two lists can make, with the step to deal them out by. Their
// order is mixed by hash, so that neighbors do not get names that follow each
// other in the lists.
function dealNames(first, second, join) {
  const names = [];
  for (const a of first) for (const b of second) names.push(a + join + b);
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(hash(i, names.length, S_SITE_NAME) * (i + 1));
    const held = names[i]; names[i] = names[j]; names[j] = held;
  }
  return Object.assign({ names }, nameSpread(names.length));
}

const SITE_NAMES = {
  village: dealNames(VILLAGE_NAME_A, VILLAGE_NAME_B, ''),
  cave:    dealNames(CAVE_NAME_A, CAVE_NAME_B, ' '),
};

// The name of a site of this type in grid square (gx, gy)
function siteName(type, gx, gy) {
  const deal = SITE_NAMES[type], n = deal.names.length;
  return deal.names[((gx + deal.step * gy) % n + n) % n];
}

// Structures are stored by their offset from the site center, packed into one number
function itemKey(dx, dy) { return (dx + 64) * 128 + (dy + 64); }

// The chance that a grid square holds each kind of site, from the geodata at its center.
// More people and easier ground mean more villages; rough ground means more caves.
function siteChances(ter, pop) {
  const access = 1 - (ter - 2) / 13;
  const people = pop / 8 < 0.15 ? 0.15 : pop / 8 > 1 ? 1 : pop / 8;
  return { village: 0.05 + 0.30 * access * people, cave: 0.03 + 0.25 * (1 - access) };
}

function makeSite(gx, gy, type, x, y) {
  const def = SITE_TYPES[type];
  const radius = def.radius[0] + Math.floor(hash(gx, gy, S_SITE_SIZE) * (def.radius[1] - def.radius[0] + 1));
  const name = siteName(type, gx, gy);
  const items = new Map();
  // Deterministic stream of rolls for laying out this site
  let n = 0;
  const roll = () => hash(gx * 7919 + n++, gy, S_SITE_ITEM);

  if (type === 'village') {
    items.set(itemKey(0, 0), D.signpost);
    // Tents: 2x2 tiles, away from the signpost, inside the clearing, not touching each other
    const want = 3 + Math.floor(roll() * 3);
    const tents = [];
    const reach = radius - 3;
    for (let tries = 0; tries < 60 && tents.length < want; tries++) {
      const dx = Math.floor(roll() * (2 * reach + 1)) - reach;
      const dy = Math.floor(roll() * (2 * reach + 1)) - reach;
      const d2 = (dx + 1) * (dx + 1) + (dy + 1) * (dy + 1);
      if (d2 < 9 || d2 > reach * reach) continue;
      let clear = true;
      for (const t of tents) if (Math.abs(t[0] - dx) < 3 && Math.abs(t[1] - dy) < 3) clear = false;
      if (!clear) continue;
      tents.push([dx, dy]);
      const cream = roll() < 0.5;
      items.set(itemKey(dx, dy + 1), cream ? D.tentCreamNW : D.tentGreenNW);
      items.set(itemKey(dx + 1, dy + 1), cream ? D.tentCreamNE : D.tentGreenNE);
      items.set(itemKey(dx, dy), cream ? D.tentCreamSW : D.tentGreenSW);
      items.set(itemKey(dx + 1, dy), cream ? D.tentCreamSE : D.tentGreenSE);
    }
  } else {
    // Cave mouth two tiles wide at the center, boulders around it, the approach from the south left open
    items.set(itemKey(0, 0), D.caveLeft);
    items.set(itemKey(1, 0), D.caveRight);
    const want = 6 + Math.floor(roll() * 4);
    let placed = 0;
    for (let tries = 0; tries < 60 && placed < want; tries++) {
      const dx = Math.floor(roll() * (2 * radius - 1)) - (radius - 1);
      const dy = Math.floor(roll() * (2 * radius - 1)) - (radius - 1);
      const d2 = dx * dx + dy * dy;
      if (d2 < 4 || d2 > (radius - 1) * (radius - 1)) continue;
      if (dy < 0 && dx >= -1 && dx <= 2) continue;
      if (items.has(itemKey(dx, dy))) continue;
      items.set(itemKey(dx, dy), roll() < 0.5 ? D.brownRocks : D.mossyBrownRocks);
      placed++;
    }
  }
  return { id: gx + ',' + gy, type, name, x, y, radius, ground: F[def.ground], items };
}

// ============================================================
// GENERATOR
// lookup(wx, wy) must return { ter, pop, pending } for a tile, where pending
// is true if the geodata for that spot has not loaded yet.
// ============================================================
function create(lookup) {
  const chunks = new Map();
  const sites = new Map();

  // The site in grid square (gx, gy): a site object, null if the square is
  // empty, or undefined if the geodata needed to decide has not loaded yet.
  function siteAt(gx, gy) {
    const key = gx + ',' + gy;
    if (sites.has(key)) return sites.get(key);
    const span = SITE_GRID - 2 * SITE_MARGIN;
    const x = gx * SITE_GRID + SITE_MARGIN + Math.floor(hash(gx, gy, S_SITE_X) * span);
    const y = gy * SITE_GRID + SITE_MARGIN + Math.floor(hash(gx, gy, S_SITE_Y) * span);
    const cell = lookup(x, y);
    if (cell.pending) return undefined;
    let site = null;
    if (cell.ter >= 2) {                       // no sites in open water
      const chance = siteChances(cell.ter, cell.pop);
      const roll = hash(gx, gy, S_SITE);
      const type = roll < chance.village ? 'village' : roll < chance.village + chance.cave ? 'cave' : null;
      if (type) site = makeSite(gx, gy, type, x, y);
    }
    sites.set(key, site);
    if (sites.size > MAX_SITES) sites.delete(sites.keys().next().value);
    return site;
  }

  // All known sites within `range` grid squares of a tile
  function sitesNear(wx, wy, range) {
    const gx0 = Math.floor(wx / SITE_GRID), gy0 = Math.floor(wy / SITE_GRID);
    const found = [];
    for (let gy = gy0 - range; gy <= gy0 + range; gy++)
      for (let gx = gx0 - range; gx <= gx0 + range; gx++) {
        const site = siteAt(gx, gy);
        if (site) found.push(site);
      }
    return found;
  }

  // Geodata for a tile, read from a wobbled position so that the straight
  // borders of the 464 m geodata cells come out as irregular ones
  function sample(x, y) {
    const wx = x + (fnoise(x, y, WARP_SCALE, S_WARP_X) - 0.5) * 2 * WARP_AMP;
    const wy = y + (fnoise(x, y, WARP_SCALE, S_WARP_Y) - 0.5) * 2 * WARP_AMP;
    return lookup(Math.floor(wx), Math.floor(wy));
  }

  // Ground family of the 2x2 tile block (cx, cy). Writes into `out`.
  function coarse(cx, cy, out) {
    const x = cx * COARSE + 1, y = cy * COARSE + 1;
    const cell = sample(x, y);
    const ter = cell.ter, pop = cell.pop;
    const cover = coverOf(x, y, ter, pop), kind = cover * TERRAIN.length + ter;
    let fam = GROUND[kind];

    let patched = false;
    // Worn ground where people are: bare dirt, more of it the denser the place
    if (ter >= 2 && fam !== F.dirt) {
      const wear = 0.20 * development(pop);
      if (wear > 0 && fnoise(x, y, WEAR_SCALE, S_WEAR) > coverThreshold(wear)) {
        fam = F.dirt;
        patched = true;
      }
    }
    // Natural patches. Each family has its own noise field, shared by all
    // terrain types, so a patch carries on across a terrain border.
    if (!patched) {
      const patches = PATCHES[kind];
      for (let i = 0; i < patches.length; i++) {
        if (fnoise(x, y, patches[i].scale, S_PATCH + patches[i].fam * 2) > patches[i].level) {
          fam = patches[i].fam;
          break;
        }
      }
    }

    // A site clears its own ground. The edge of the clearing is slightly ragged.
    let site = siteAt(Math.floor(x / SITE_GRID), Math.floor(y / SITE_GRID));
    const siteUnknown = site === undefined;
    if (site) {
      const dx = x - site.x, dy = y - site.y;
      const reach = site.radius * (0.85 + 0.3 * vnoise(x, y, 5, S_SITE_EDGE));
      if (dx * dx + dy * dy < reach * reach) fam = site.ground;
      else site = null;
    }

    out.fam = fam;
    out.ter = ter;
    out.pop = pop;
    out.cover = cover;
    out.site = site || null;
    out.pending = !!cell.pending || siteUnknown;
  }

  function build(kx, ky) {
    const n = CHUNK / COARSE;      // blocks per chunk side
    const g = n + 2;               // plus a one-block border, for neighbors
    const cfam = new Int8Array(g * g), cter = new Uint8Array(g * g), cpop = new Uint8Array(g * g), ccover = new Uint8Array(g * g);
    const csite = new Array(g * g);
    const info = { fam: 0, ter: 0, pop: 0, cover: 0, site: null, pending: false };
    let pending = false;
    for (let j = 0; j < g; j++) {
      for (let i = 0; i < g; i++) {
        coarse(kx * n - 1 + i, ky * n - 1 + j, info);
        cfam[j * g + i] = info.fam;
        cter[j * g + i] = info.ter;
        cpop[j * g + i] = info.pop;
        ccover[j * g + i] = info.cover;
        csite[j * g + i] = info.site;
        if (info.pending) pending = true;
      }
    }

    const size = CHUNK * CHUNK;
    const c = {
      pending,
      fam: new Int8Array(size),      // ground family index
      under: new Int8Array(size),    // family showing through an edge piece, or -1
      edge: new Uint8Array(size),    // edge code, EDGE_FILL for plain ground
      variant: new Uint8Array(size), // 0-255, for picking between look-alike ground tiles
      decor: new Uint8Array(size),   // index into DECOR_KEYS, 0 for none
      pick: new Uint8Array(size),    // 0-255, for picking a sprite within the decor set
      ter: new Uint8Array(size),
      pop: new Uint8Array(size),
      cover: new Uint8Array(size),   // index into COVERS, 0 for open ground
    };

    // Family of the tile at chunk-local (tx, ty); may reach one tile outside the chunk
    const famAt = (tx, ty) => cfam[((ty >> 1) + 1) * g + (tx >> 1) + 1];

    for (let ty = 0; ty < CHUNK; ty++) {
      for (let tx = 0; tx < CHUNK; tx++) {
        const i = ty * CHUNK + tx;
        const wx = kx * CHUNK + tx, wy = ky * CHUNK + ty;
        const ci = ((ty >> 1) + 1) * g + (tx >> 1) + 1;
        const fam = cfam[ci], ter = cter[ci], pop = cpop[ci], cover = ccover[ci];

        // Edge shape: a neighbor that lies lower (see LAYERS) counts as open ground
        let edge = EDGE_FILL, under = -1;
        if (HAS_EDGES[fam]) {
          const rank = RANK[fam];
          const fn = famAt(tx, ty + 1), fs = famAt(tx, ty - 1);
          const fe = famAt(tx + 1, ty), fw = famAt(tx - 1, ty);
          const col = RANK[fw] < rank ? 0 : RANK[fe] < rank ? 2 : 1;
          const row = RANK[fn] < rank ? 0 : RANK[fs] < rank ? 2 : 1;
          edge = row * 3 + col;
          if (edge !== EDGE_FILL) {
            under = row === 0 ? fn : row === 2 ? fs : col === 0 ? fw : fe;
          } else {
            const fnw = famAt(tx - 1, ty + 1), fne = famAt(tx + 1, ty + 1);
            const fsw = famAt(tx - 1, ty - 1), fse = famAt(tx + 1, ty - 1);
            if (RANK[fnw] < rank) { edge = EDGE_HOLE_NW; under = fnw; }
            else if (RANK[fne] < rank) { edge = EDGE_HOLE_NE; under = fne; }
            else if (RANK[fsw] < rank) { edge = EDGE_HOLE_SW; under = fsw; }
            else if (RANK[fse] < rank) { edge = EDGE_HOLE_SE; under = fse; }
          }
        }

        // Decoration: at most one per tile; each entry owns a slice of one roll.
        // Inside a site clearing nothing grows; only the site's own structures stand there.
        let decor = 0;
        const site = csite[ci];
        const list = DECOR_TABLE[(cover * TERRAIN.length + ter) * FAMILIES.length + fam];
        if (site) {
          const dx = wx - site.x, dy = wy - site.y;
          decor = site.items.get(itemKey(dx, dy)) || 0;
          // A village in the woods keeps a few trees. None near the signpost, where the
          // merchant stands, and none beside or just south of what stands there: a tree
          // is drawn two tiles tall and would cover it.
          if (!decor && cover === CV.wooded && site.type === 'village' && edge === EDGE_FILL
              && dx * dx + dy * dy >= SITE_TREE_CLEAR * SITE_TREE_CLEAR && hash(wx, wy, S_SITE_TREE) < SITE_TREE_CHANCE) {
            let free = true;
            for (let oy = -1; oy <= 2 && free; oy++)
              for (let ox = -1; ox <= 1; ox++) if (site.items.has(itemKey(dx + ox, dy + oy))) { free = false; break; }
            if (free) decor = COVERED[ter].kind === 'pine' ? D.pines : D.roundTrees;
          }
        } else if (list.length) {
          const grove = fnoise(wx, wy, GROVE_SCALE, S_GROVE);
          // A wood is not thinned out where people live: it was a third as thick in a town as in the wild
          const lush = grove * grove * 3.6 * (cover === CV.wooded ? Math.max(1, vegetationFactor(pop)) : vegetationFactor(pop));
          let roll = hash(wx, wy, S_DECOR);
          for (let k = 0; k < list.length; k++) {
            const chance = list[k][0] * (list[k][2] ? lush : 1);
            if (roll < chance) {
              const key = list[k][1];
              if (edge === EDGE_FILL || FULL_TILE_DECOR.indexOf(key) < 0) decor = key;
              break;
            }
            roll -= chance;
          }
        }

        c.fam[i] = fam;
        c.under[i] = under;
        c.edge[i] = edge;
        c.variant[i] = Math.floor(hash(wx, wy, S_VARIANT) * 256);
        c.decor[i] = decor;
        c.pick[i] = Math.floor(hash(wx, wy, S_PICK) * 256);
        c.ter[i] = ter;
        c.pop[i] = pop;
        c.cover[i] = cover;
      }
    }
    return c;
  }

  // The chunk holding tiles (kx * CHUNK .. +15, ky * CHUNK .. +15).
  // Tile (tx, ty) within it is at index ty * CHUNK + tx.
  function chunk(kx, ky) {
    const key = kx + ',' + ky;
    let c = chunks.get(key);
    if (c) return c;
    c = build(kx, ky);
    // A chunk built before its geodata arrived is not kept, so it is redone next time
    if (!c.pending) {
      chunks.set(key, c);
      if (chunks.size > MAX_CHUNKS) chunks.delete(chunks.keys().next().value);
    }
    return c;
  }

  // Ground family of tile (x, y), for drawing a map: what chunk() says the
  // ground there is, without working out the edges and decorations around it.
  // -1 if the geodata needed to decide has not loaded yet.
  const probe = { fam: 0, ter: 0, pop: 0, cover: 0, site: null, pending: false };
  function groundAt(x, y) {
    coarse(Math.floor(x / COARSE), Math.floor(y / COARSE), probe);
    return probe.pending ? -1 : probe.fam;
  }

  return {
    chunk,
    groundAt,
    siteAt,
    sitesNear,
    clear: () => { chunks.clear(); sites.clear(); },
  };
}

const WorldGen = {
  create, hash, vnoise, fnoise,
  CHUNK, FAMILIES, HAS_EDGES, LAYERS, RANK, DECOR_KEYS, TERRAIN, COVERS, COVER_SHARE, COVER_MAX_POP, COVER_SCALE, coverOf, SITE_GRID, SITE_TYPES, SITE_NAMES, siteChances, siteName, itemKey,
  EDGE_FILL, EDGE_HOLE_SE, EDGE_HOLE_SW, EDGE_HOLE_NE, EDGE_HOLE_NW,
};

if (typeof module !== 'undefined' && module.exports) module.exports = WorldGen;
else root.WorldGen = WorldGen;

})(typeof self !== 'undefined' ? self : this);
