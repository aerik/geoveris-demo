/**
 * Geoveris creature generator (prototype).
 *
 * Says which creatures and people are where, and where each one is standing
 * at a given moment. Like the world itself, all of it is a pure function of
 * coordinates and the clock: nothing is stored, and every player sees the
 * same wolf in the same place at the same time.
 *
 * This file has no drawing code and knows nothing about sprites. A creature
 * names its art by id (see client/sprites/creatures.json); the page draws it.
 *
 * It also says how a creature feels about the player (its mood for the day)
 * and how it moves in answer when the player comes near. Those reactions are
 * the one part that is not shared: each player's device works them out from
 * that player's own position, so two players can see the same creature in
 * different places while it reacts to one of them.
 *
 * The `kind` of a creature only records which frequency rule placed it.
 * What the player can do with a creature is decided by the page.
 *
 * Portability: like worldgen.js, results use only 32-bit integer math plus
 * + - * / , Math.floor and Math.sqrt (which is exact in every engine).
 *
 * Needs worldgen.js loaded first. Works as a plain browser script (global
 * CreatureGen) and with Node require().
 */
(function (root) {
'use strict';

const WG = (typeof module !== 'undefined' && module.exports) ? require('./worldgen.js') : root.WorldGen;
const hash = WG.hash;

// ============================================================
// CONSTANTS
// ============================================================
const SPAWN_GRID = 16;        // tiles; the world is cut into squares this size, at most one wild creature in each
const MAX_CELLS = 4096;       // cached squares before the oldest is dropped

// How often a square holds something, by kind. These follow the design notes:
// nuisances are everywhere, hostiles thin out as population rises, friendly
// faces become common as it rises. The numbers themselves are first guesses.
const NUISANCE_CHANCE = 0.22;   // the same everywhere
const HOSTILE_CHANCE = 0.45;    // divided by (1 + population)
const FRIENDLY_BASE = 0.01;     // even the wilds have the odd traveler
const FRIENDLY_CHANCE = 0.30;   // times population / 15

const STAY_HOME = 0.3;        // share of wander periods a creature spends going back to its home spot
const MAX_TRAVEL = 0.8;       // a walk takes at most this share of a period, so it always arrives
const SITE_CLEARANCE = 2;     // tiles; wild creatures keep this far outside a site's clearing
const LURKER_PEST = 0.5;      // share of creatures flushed out of hiding that are pests, where hostile ones live too (user, 2026-12-28)

// One small creature in this many is drawn as Platino, the hidden sprite the
// DawnLike author asks every game using the pack to include. See CREDITS.md.
const PLATINO_ODDS = 1000;

// Hash channels (worldgen.js uses numbers below 80 and 999)
const S_ROLL = 80, S_PICK = 81, S_X = 82, S_Y = 83, S_SEED = 84, S_VARIANT = 85, S_RARE = 86,
      S_WANDER = 90, S_RES_COUNT = 95, S_RES_PICK = 96, S_RES_X = 97, S_RES_Y = 98, S_RES_SEED = 99,
      S_MOOD = 100, S_LINE = 101, S_TALK = 102, S_CHAT = 103, S_MERCHANT = 104, S_LEVEL = 105, S_LURK = 106;

// Level: what is at stake in meeting a creature, whatever its attitude. A
// trader with rare goods is as high as a monster with rare loot.
// The ground has a level. At a village it is VILLAGE_LEVEL, and it is one
// more for every LEVEL_STEP tiles from the center of the nearest village, up
// to what the place allows: the emptier the place, the higher (MAX_LEVEL
// minus its population). So every place has a low end around its villages,
// wherever a player starts, and how wild it gets away from them follows the
// population.
// Villagers are of the level of their village, and those who live in a cave
// are of the level of the ground there. A merchant is of the level its place
// allows, however near a village it stands: its goods are what is at stake.
// A wild creature is of the level of its ground or up to LEVEL_SPREAD below,
// each as likely, so that a player finds something between the nuisances and
// the strongest a place holds. Nuisances are the small stuff found everywhere
// and are always level 0.
const MAX_POP = 15;           // highest population value in the geodata
const MAX_LEVEL = MAX_POP;    // so levels run 0 to 15
const VILLAGE_LEVEL = 1;      // the level of the ground at a village
const LEVEL_STEP = 20;        // tiles from the center of the nearest village for one level more
const LEVEL_SPREAD = 4;       // a wild creature is at most this many levels below the level of its ground

// Reacting to the player, in tiles and seconds
const NOTICE = 7;             // a creature reacts when the player comes within this distance
const KEEP = 5;               // a wary creature backs off to keep the player this far away
const GREET = 5;              // a friendly creature stops and faces the player within this distance
const CLOSE = 1.5;            // an aggressive creature comes this close and no closer
const CALM = 10;              // a creature that has moved goes back to its own business once the player is this far away
const ROAM = 10;              // how far beyond its wander radius a creature will go when fleeing or chasing
const FLEE_MIN_SPEED = 3;     // tiles per second; faster than the player walks, so a timid creature gets away
const CHASE_MIN_SPEED = 1.2;  // tiles per second
const RETURN_MIN_SPEED = 1;   // tiles per second
const DAY_SECS = 86400;       // a creature's mood lasts one day

// What people know, for talking
const KNOWS_SITES = 6;        // site grid squares each way within which a person knows the sites (about 1.2 km)
const KNOWS_NEAREST = 6;      // on a given day it has one of this many nearest sites in mind
const KNOWS_DANGER = 150;     // tiles around its home within which a person knows of dangerous creatures

// ============================================================
// HOW CREATURES MOVE
//   radius: how far from home it wanders, in tiles
//   speed:  tiles per second while walking
//   period: seconds between choosing a new spot to walk to. Long enough that
//           the longest walk (corner to corner of the wander square, about
//           2.83 x radius) is done at `speed` within MAX_TRAVEL of the period;
//           the rest of the time the creature stands where it arrived.
// ============================================================
const MOVES = {
  small:  { radius: 3,   speed: 1.5, period: 8 },
  flying: { radius: 5,   speed: 2.5, period: 8 },
  slow:   { radius: 1.5, speed: 0.4, period: 14 },
  person: { radius: 4,   speed: 1.0, period: 15 },
  shamble:{ radius: 3,   speed: 0.6, period: 18 },
  beast:  { radius: 5,   speed: 1.6, period: 12 },
  grazer: { radius: 3,   speed: 0.7, period: 16 },
  giant:  { radius: 5,   speed: 0.9, period: 20 },
  swimmer:{ radius: 3,   speed: 0.8, period: 14 },
};

// Art id -> how it moves. Anything not listed: people walk like a person, the rest like a small animal.
const MOVE_OF = {};
const setMove = (move, ids) => ids.forEach(id => { MOVE_OF[id] = move; });
setMove('flying', ['bat', 'giant-bat', 'raven', 'bee', 'bat-001']);
setMove('slow', ['worm', 'gray-ooze', 'blue-jelly', 'mushroom-001', 'flower-001', 'flower-002',
  'seed-001', 'shrump-001', 'poprigunchik-001']);
setMove('person', ['orc-001', 'grass_spirit-001', 'elemental-earth-m-001', 'elemental-fire-f-001',
  'elemental-wind-m-001']);
setMove('shamble', ['zombie-m-001', 'zombie-f-001']);
setMove('beast', ['lion-001']);
setMove('grazer', ['sheep-001']);
setMove('giant', ['giant-001']);
setMove('swimmer', ['mermaid-001', 'mermaid-002', 'elemental-water-f-001']);

// These live in water and never leave it. Everything else stays on land.
const AQUATIC = ['mermaid-001', 'mermaid-002', 'elemental-water-f-001'];

// ============================================================
// WHAT LIVES WHERE
// Art ids are creature ids from client/sprites/creatures.json, or
// 'group:<name>' for one of the people in that group.
//   nuisance: small things found at any population
//   hostile:  [art, lowest population, highest population]. This is the
//             ecology from the design notes: apex creatures where nobody
//             goes, predators further in, scavengers and pests near people.
//   friendly: as hostile, for this terrain only (FRIENDLY_ANYWHERE is added to it)
// An entry can have a weight after it: [art, lowest, highest, weight], or
// [art, weight] for a nuisance. One of weight 2 is picked twice as often as
// one without (which is 1).
// ============================================================
const G = (name) => 'group:' + name;

const TERRAIN_GROUP = ['water', 'water', 'coast', 'plains', 'plains', 'plains', 'plateau',
  'hills', 'hills', 'hills', 'mountains', 'mountains', 'alpine', 'alpine', 'alpine', 'alpine'];

const SPAWNS = {
  water: {
    nuisance: [],
    hostile: [['mermaid-001', 0, 15], ['mermaid-002', 0, 15], ['elemental-water-f-001', 0, 6]],
    friendly: [],
  },
  coast: {
    nuisance: ['lizard', 'raven', 'gray-ooze', 'snake', 'worm'],
    hostile: [['blue-jelly', 0, 15], [G('pirate-f'), 2, 10], ['jackal', 0, 6],
      ['mermaid-001', 0, 15], ['mermaid-002', 0, 15], ['elemental-water-f-001', 0, 4]],
    friendly: [],
  },
  plains: {
    // 2026-12-30: with only masked men and giant rats where many people live, and only
    // lions on the highest ground, a player met the same things over and over. So strays
    // and cultists reach into the towns, wargs and orcs share the far wilds with the lion,
    // masked men (the user's "bandits") come more often, and there are more pests.
    nuisance: ['rat', 'mole', 'bee', 'snake', 'ant', 'raven', 'beetle', 'worm', 'lizard', 'fox'],
    hostile: [['lion-001', 0, 1], ['warg', 0, 3], ['orc-001', 0, 4], ['wolf', 0, 4], ['cobra', 0, 4],
      ['wildcat', 0, 8], ['snake-001', 0, 9], ['jackal', 0, 10], [G('cultist'), 0, 4], [G('cultist'), 8, 15],
      [G('masked-m'), 3, 12, 2], ['giant-rat', 3, 15]],
    friendly: [['sheep-001', 2, 9]],
  },
  plateau: {
    nuisance: ['lizard', 'snake', 'ant', 'fire-ant', 'beetle'],
    hostile: [['lion-001', 0, 2], ['elemental-fire-f-001', 0, 2], ['cobra', 0, 6], ['jackal', 0, 6],
      [G('masked-m'), 3, 10], ['giant-rat', 5, 15]],
    friendly: [],
  },
  hills: {
    nuisance: ['rat', 'bat', 'beetle', 'snake', 'fox', 'worm', 'bee', 'mole'],
    hostile: [['warg', 0, 2], [G('cultist'), 0, 3], ['grass_spirit-001', 0, 4], ['flower-001', 0, 4],
      ['flower-002', 0, 4], ['wolf', 0, 5], ['orc-001', 0, 5], ['shrump-001', 0, 5], ['wildcat', 0, 6],
      ['spider-001', 0, 6], ['mushroom-001', 0, 6], [G('masked-m'), 3, 10], ['giant-rat', 5, 15]],
    friendly: [['sheep-001', 2, 8], ['poprigunchik-001', 0, 8], ['seed-001', 0, 8]],
  },
  mountains: {
    nuisance: ['bat', 'giant-bat', 'raven', 'mole', 'beetle'],
    hostile: [['giant-001', 0, 1], ['elemental-earth-m-001', 0, 2], ['warg', 0, 4], [G('cultist'), 0, 4],
      ['orc-001', 0, 6], ['spider-001', 0, 6], ['wildcat', 0, 6], ['bat-001', 0, 8], ['giant-rat', 6, 15]],
    friendly: [],
  },
  alpine: {
    nuisance: ['raven', 'bat', 'mole'],
    hostile: [['giant-001', 0, 2], ['elemental-wind-m-001', 0, 3], ['winter-wolf', 0, 6], ['blue-jelly', 0, 8],
      ['warg', 2, 8]],
    friendly: [[G('snow-m'), 0, 15]],
  },
};

// People met on any land, by population: hermits and rangers in the wild,
// townsfolk and entertainers where it is busy
const FRIENDLY_ANYWHERE = [
  [G('townfolk-elder-m'), 0, 2], [G('townfolk-bearded_man'), 0, 3], [G('ranger-m'), 0, 6], [G('ranger-f'), 0, 6],
  [G('fighter-m'), 2, 8], [G('fighter-f'), 2, 8], [G('mage-m'), 2, 7], [G('mage-f'), 2, 7], [G('bard'), 3, 15],
  [G('cleric-m'), 4, 15], [G('cleric-f'), 4, 15], [G('townfolk-adult-m'), 5, 15], [G('townfolk-adult-f'), 5, 15],
  [G('townfolk-elder-f'), 5, 15], ['cat-001', 6, 15], [G('townfolk-child-m'), 7, 15], [G('townfolk-child-f'), 7, 15],
  // Entertainers and nobles are a rare sight: there are two pictures of a dancer to nineteen of a townswoman
  [G('dancer-f'), 9, 15, 0.3], [G('clown-m'), 10, 15, 0.3], [G('aristocrate-m'), 10, 15, 0.5], [G('aristocrate-f'), 10, 15, 0.5],
];

// What a cover adds to what lives on its terrain (see COVER in worldgen.js).
// The lists are as in SPAWNS and are added to the terrain's own, and each of
// their entries counts COVER_WEIGHT times, so that a wood is mostly wolves
// and spiders but a giant rat of the plains still turns up in it.
//   noFriendly: nobody friendly is met there; a hostile creature is, in their place
const COVER_WEIGHT = 3;
const COVER_SPAWNS = {
  wooded: {
    nuisance: ['fox', 'bat', 'beetle', 'raven'],
    hostile: [['wolf', 0, 10], ['wildcat', 0, 11], ['spider-001', 0, 11], ['grass_spirit-001', 0, 8], [G('masked-m'), 2, 12],
      ['orc-001', 0, 6], ['warg', 0, 4]],
    friendly: [[G('ranger-m'), 0, 11, 0.5], [G('ranger-f'), 0, 11, 0.5]],
  },
  marsh: {
    nuisance: ['snake', 'worm', 'gray-ooze', 'lizard'],
    hostile: [['blue-jelly', 0, 15], ['snake-001', 0, 11], ['cobra', 0, 8], ['elemental-water-f-001', 0, 4]],
    friendly: [],
  },
  scrub: {
    nuisance: ['lizard', 'fire-ant', 'snake', 'beetle'],
    hostile: [['jackal', 0, 12], ['cobra', 0, 10], ['lion-001', 0, 3], [G('masked-m'), 2, 12]],
    friendly: [],
  },
  rocky: {
    nuisance: ['beetle', 'bat', 'lizard', 'giant-bat'],
    hostile: [['bat-001', 0, 12], ['shrump-001', 0, 9], ['spider-001', 0, 9], ['orc-001', 0, 8], ['elemental-earth-m-001', 0, 3]],
    friendly: [],
  },
  blighted: {
    nuisance: ['raven', 'worm', 'bat', 'rat'],
    hostile: [['zombie-m-001', 0, 6], ['zombie-f-001', 0, 6], [G('ghost_maiden'), 0, 6], [G('cultist'), 0, 6], ['warg', 0, 4]],
    friendly: [], noFriendly: true,
  },
  flowering: {
    nuisance: [['bee', 3], 'ant', 'beetle'],
    hostile: [['flower-001', 0, 12], ['flower-002', 0, 12], ['mushroom-001', 0, 12]],
    friendly: [['sheep-001', 0, 10], ['poprigunchik-001', 0, 12], ['seed-001', 0, 12]],
  },
};
// [[art, weight], ...] with each art once: the entries of `lists` that are right for population `pop`
// (nuisances are right anywhere) and pass `fits`, the weights of the list at index n times scale[n]
function gather(lists, scale, pop, fits) {
  const out = [], at = {};
  lists.forEach((list, n) => {
    for (const e of list) {
      const art = typeof e === 'string' ? e : e[0];
      const ranged = typeof e !== 'string' && e.length >= 3;
      if (ranged && (pop < e[1] || pop > e[2])) continue;
      if (!fits(art)) continue;
      const weight = (typeof e === 'string' ? 1 : ranged ? (e[3] === undefined ? 1 : e[3]) : e[1]) * scale[n];
      if (at[art] === undefined) { at[art] = out.length; out.push([art, weight]); } else out[at[art]][1] += weight;
    }
  });
  return out;
}
// What of `kind` ('nuisance', 'hostile' or 'friendly') can live on ground `here` (as ground() gives it): [[art, weight], ...]
function livesOn(here, kind, fits) {
  const table = SPAWNS[TERRAIN_GROUP[here.ter]];
  const cover = COVER_SPAWNS[WG.COVERS[here.cover || 0]];
  const lists = [table[kind]], scale = [1];
  if (cover) { lists.push(cover[kind]); scale.push(COVER_WEIGHT); }
  if (kind === 'friendly' && !here.water) { lists.push(FRIENDLY_ANYWHERE); scale.push(1); }
  return gather(lists, scale, here.pop, fits);
}
// What hides in shallow water besides the kinds that live in it (mermaids and
// the like): land kinds that lie in wait there. [[art, weight], ...] as
// livesOn() gives. A marsh pool near a village would hold nothing otherwise,
// its only dweller being the water elemental, which is never of a low level.
const WATER_HIDERS = [['blue-jelly', 2], ['snake-001', 1]];
const WATER_PESTS = [['snake', 2], ['gray-ooze', 1], ['worm', 1]];
// One of [[art, weight], ...] by roll (0 to 1)
function weighted(options, roll) {
  let total = 0;
  for (const o of options) total += o[1];
  let at = roll * total;
  for (const o of options) { if (at < o[1]) return o[0]; at -= o[1]; }
  return options[options.length - 1][0];
}

// What a kind of creature can be worth: [lowest level, highest level], for
// the kinds that are hostile in the wild, hide, or live in a cave (asked for
// by the user, 2026-12-29: "no level one lions"). The level still comes from
// the ground; the kind is then picked from those that can be of that level,
// so the small kinds are met near villages and the great ones far out. Pests
// are always level 0 and people who mean no harm are not in it: any level.
const KIND_LEVELS = {
  'giant-rat': [0, 4], 'jackal': [1, 5], 'bat-001': [0, 5], 'giant-bat': [0, 4], 'blue-jelly': [0, 6],
  'flower-001': [1, 5], 'flower-002': [1, 5], 'mushroom-001': [1, 5],
  'snake-001': [2, 7], 'cobra': [2, 7], 'wildcat': [2, 7], 'grass_spirit-001': [2, 7],
  'group:masked-m': [2, 9], 'group:pirate-f': [2, 9],
  'wolf': [3, 9], 'spider-001': [3, 9], 'shrump-001': [3, 9], 'zombie-m-001': [3, 9], 'zombie-f-001': [3, 9],
  'group:cultist': [3, 11], 'mermaid-001': [0, 12], 'mermaid-002': [0, 12],
  'orc-001': [4, 11], 'winter-wolf': [4, 11], 'group:ghost_maiden': [5, 12],
  'warg': [6, 13], 'lion-001': [7, 15],
  'elemental-water-f-001': [8, 15], 'elemental-fire-f-001': [9, 15], 'elemental-earth-m-001': [9, 15],
  'elemental-wind-m-001': [9, 15], 'giant-001': [10, 15],
};
// One of `options` (art ids, or [art, weight] pairs) for a creature of `level`,
// and the level it then has: { art, level }. It is one of those whose range
// holds the level, picked by roll (0 to 1). Where there is none, it is the kind that comes nearest
// from below, at the top of its range: the creature is weaker than its ground,
// never stronger. Where every kind there starts above the level it is null:
// nothing of that kind lives there. (So the pools of a marsh near a village
// are empty, the water elemental being the only thing that could be in them.)
function kindFor(options, level, roll) {
  const all = options.map(o => typeof o === 'string' ? [o, 1] : o);
  const range = (o) => KIND_LEVELS[o[0]] || [0, MAX_LEVEL];
  const fit = all.filter(o => level >= range(o)[0] && level <= range(o)[1]);
  if (fit.length) return { art: weighted(fit, roll), level };
  const below = all.filter(o => range(o)[1] < level);
  if (below.length) {
    const top = Math.max.apply(null, below.map(o => range(o)[1]));
    return { art: weighted(below.filter(o => range(o)[1] === top), roll), level: top };
  }
  return null;
}

// Who lives at a site: [fewest, most] and the art to pick from
const RESIDENTS = {
  village: { count: [2, 4], kind: 'friendly', art: [G('townfolk-adult-m'), G('townfolk-adult-f'), G('townfolk-adult-m'),
    G('townfolk-adult-f'), G('townfolk-child-m'), G('townfolk-child-f'), G('townfolk-elder-m'), G('townfolk-elder-f'),
    G('townfolk-bearded_man'), G('townfolk-mayor-m')] },
  cave: { count: [1, 2], kind: 'hostile', art: ['bat-001', 'giant-bat', 'spider-001', 'zombie-m-001', 'zombie-f-001',
    'orc-001', G('ghost_maiden'), G('cultist')] },
};

// Every village has one merchant besides its residents. It stands beside the
// signpost at the middle of the village and does not wander, so a player
// always knows where to look, and it is one of these people. What it sells
// and pays is in items.js.
const MERCHANT_ART = [G('townfolk-adult-m'), G('townfolk-adult-f'), G('townfolk-elder-m'), G('townfolk-elder-f')];
// From the signpost: one tile east and one south. No tent ever covers that
// tile (see makeSite in worldgen.js), and a person standing there hides
// neither the signpost nor the village's name above it.
const MERCHANT_SPOT = { dx: 1, dy: -1 };

// ============================================================
// TEMPERAMENT AND MOOD
// A temperament is what a kind of creature is usually like. It sets the odds
// of its mood on a given day, so most wolves are aggressive but some keep
// their distance. Anything not listed gets the temperament of its kind:
// nuisances are timid, friendly creatures friendly, hostile ones aggressive.
// ============================================================
const MOODS = ['timid', 'indifferent', 'friendly', 'wary', 'aggressive'];

// Temperament -> [mood, chance] pairs; chances add up to 1
const MOOD_ODDS = {
  timid:       [['timid', 0.85], ['indifferent', 0.15]],
  indifferent: [['indifferent', 0.9], ['timid', 0.1]],
  friendly:    [['friendly', 0.8], ['indifferent', 0.2]],
  wary:        [['wary', 0.6], ['aggressive', 0.25], ['timid', 0.15]],
  aggressive:  [['aggressive', 0.7], ['wary', 0.3]],
};
const KIND_TEMPERAMENT = { nuisance: 'timid', friendly: 'friendly', hostile: 'aggressive' };

const TEMPERAMENT = {};
const setTemper = (temper, ids) => ids.forEach(id => { TEMPERAMENT[id] = temper; });
setTemper('indifferent', ['ant', 'fire-ant', 'beetle', 'worm', 'bee', 'gray-ooze', 'sheep-001', 'cat-001',
  'mushroom-001', 'flower-001', 'flower-002', 'seed-001', 'shrump-001', 'poprigunchik-001', G('townfolk-child-m'),
  G('townfolk-child-f')]);
setTemper('wary', ['snake', 'cobra', 'snake-001', 'wildcat', 'jackal', 'giant-rat', 'spider-001', 'blue-jelly',
  'mermaid-001', 'mermaid-002', 'grass_spirit-001', G('cultist'), G('masked-m'), G('ghost_maiden'),
  G('townfolk-bearded_man')]);

// ============================================================
// NAMES AND WORDS
// What the player is shown. Names are lower case; the page capitalizes them.
// ============================================================
const NAMES = {
  'rat': 'rat', 'giant-rat': 'giant rat', 'mole': 'mole', 'ant': 'ant', 'fire-ant': 'fire ant', 'beetle': 'beetle',
  'worm': 'worm', 'bee': 'bee', 'bat': 'bat', 'giant-bat': 'giant bat', 'raven': 'raven', 'snake': 'snake',
  'cobra': 'cobra', 'lizard': 'lizard', 'jackal': 'jackal', 'fox': 'fox', 'wolf': 'wolf', 'warg': 'warg',
  'winter-wolf': 'winter wolf', 'wildcat': 'wildcat', 'gray-ooze': 'gray ooze', 'blue-jelly': 'blue jelly',
  'platino': 'platino',
  'bat-001': 'cave bat', 'cat-001': 'cat', 'lion-001': 'lion', 'sheep-001': 'sheep', 'snake-001': 'great snake',
  'spider-001': 'giant spider', 'flower-001': 'snapping flower', 'flower-002': 'snapping flower',
  'grass_spirit-001': 'grass spirit', 'mermaid-001': 'mermaid', 'mermaid-002': 'mermaid',
  'mushroom-001': 'walking mushroom', 'poprigunchik-001': 'hopper', 'seed-001': 'seedling',
  'shrump-001': 'shrump', 'elemental-earth-m-001': 'earth elemental', 'elemental-fire-f-001': 'fire elemental',
  'elemental-water-f-001': 'water elemental', 'elemental-wind-m-001': 'wind elemental',
  'zombie-m-001': 'zombie', 'zombie-f-001': 'zombie', 'orc-001': 'orc', 'giant-001': 'giant',
  'group:townfolk-adult-m': 'townsman', 'group:townfolk-adult-f': 'townswoman', 'group:townfolk-child-m': 'boy',
  'group:townfolk-child-f': 'girl', 'group:townfolk-elder-m': 'old man', 'group:townfolk-elder-f': 'old woman',
  'group:townfolk-bearded_man': 'hermit', 'group:townfolk-mayor-m': 'mayor', 'group:aristocrate-m': 'nobleman',
  'group:aristocrate-f': 'noblewoman', 'group:fighter-m': 'fighter', 'group:fighter-f': 'fighter',
  'group:ranger-m': 'ranger', 'group:ranger-f': 'ranger', 'group:mage-m': 'mage', 'group:mage-f': 'mage',
  'group:cleric-m': 'cleric', 'group:cleric-f': 'cleric', 'group:bard': 'bard', 'group:dancer-f': 'dancer',
  'group:clown-m': 'clown', 'group:cultist': 'cultist', 'group:masked-m': 'masked man', 'group:pirate-f': 'pirate',
  'group:snow-m': 'snow walker', 'group:ghost_maiden': 'ghost maiden',
};

// What the player reads on meeting a creature, by its mood. {n} is its name.
const LINES = {
  timid: ['The {n} watches you, ready to bolt.', 'The {n} freezes, then edges away from you.',
    'The {n} shrinks back. It wants nothing to do with you.'],
  indifferent: ['The {n} pays you no attention.', 'The {n} carries on as if you were not there.',
    'The {n} glances at you and loses interest.'],
  friendly: ['The {n} greets you.', 'The {n} seems glad of the company.', 'The {n} gives you a friendly nod.'],
  wary: ['The {n} watches every move you make.', 'The {n} keeps a careful distance.',
    'The {n} does not trust you, and shows it.'],
  aggressive: ['The {n} is looking for a fight.', 'The {n} stands in your way.',
    'The {n} has decided you are a threat.'],
};

// Said when a person has told what it knows. Nothing here claims a fact about the world.
const CHAT = ['Mind how you go.', 'Not many come this way.', 'The roads are long. Rest when you can.',
  'Keep your eyes open out there.'];

function nameOf(art) { return NAMES[art] || art; }

// What a creature is called. A merchant is called by its trade, whoever it is.
function nameFor(c) { return c.role === 'merchant' ? 'merchant' : nameOf(c.art); }

function isPerson(art) { return art.indexOf('group:') === 0; }

// Only people talk, and only when they feel friendly that day
function canTalk(c, t) { return isPerson(c.art) && moodAt(c, t) === 'friendly'; }

// Clerics heal, when they are in a mood to talk
const HEALERS = [G('cleric-m'), G('cleric-f')];
function canHeal(c, t) { return HEALERS.indexOf(c.art) >= 0 && canTalk(c, t); }

// A merchant trades, on any day
function canTrade(c) { return c.role === 'merchant'; }

// Anything can be fought, except a creature of a friendly kind (townsfolk,
// travelers, sheep) that is not showing any hostility that day
function canFight(c, t) {
  const mood = moodAt(c, t);
  return c.kind !== 'friendly' || mood === 'wary' || mood === 'aggressive';
}

// The mood of a creature on the day that holds time t (seconds). A merchant
// is at its trade every day, so it is always friendly. A creature that has
// been flushed out of its hiding place is aggressive, whatever its kind is like.
function moodAt(c, t) {
  if (c.role === 'merchant') return 'friendly';
  if (c.role === 'lurker') return 'aggressive';
  const day = Math.floor(t / DAY_SECS);
  if (c._moodDay !== day) {
    const odds = MOOD_ODDS[TEMPERAMENT[c.art] || KIND_TEMPERAMENT[c.kind]];
    let roll = hash(c.seed, day, S_MOOD);
    c._mood = odds[odds.length - 1][0];
    for (const pair of odds) {
      if (roll < pair[1]) { c._mood = pair[0]; break; }
      roll -= pair[1];
    }
    c._moodDay = day;
  }
  return c._mood;
}

// The line of text for meeting a creature at time t
function lineFor(c, t) {
  const list = LINES[moodAt(c, t)];
  const day = Math.floor(t / DAY_SECS);
  return list[Math.floor(hash(c.seed, day, S_LINE) * list.length)].replace('{n}', nameFor(c));
}

// Every art id the tables can produce, so the page can check them against creatures.json
const ALL_ART = (function () {
  const set = new Set(['platino']);
  for (const name in SPAWNS) {
    SPAWNS[name].nuisance.forEach(a => set.add(a));
    SPAWNS[name].hostile.forEach(e => set.add(e[0]));
    SPAWNS[name].friendly.forEach(e => set.add(e[0]));
  }
  FRIENDLY_ANYWHERE.forEach(e => set.add(e[0]));
  for (const type in RESIDENTS) RESIDENTS[type].art.forEach(a => set.add(a));
  return Array.from(set).sort();
})();

const FAM_DEEP = WG.FAMILIES.indexOf('deep'), FAM_WATER = WG.FAMILIES.indexOf('water');

// The chance of each kind in a square, from the population there
function chances(pop) {
  return {
    nuisance: NUISANCE_CHANCE,
    hostile: HOSTILE_CHANCE / (1 + pop),
    friendly: FRIENDLY_BASE + FRIENDLY_CHANCE * pop / 15,
  };
}

function moveOf(art) {
  return MOVES[MOVE_OF[art] || (art.indexOf('group:') === 0 ? 'person' : 'small')];
}

// The level of a wild creature that is not a nuisance, on ground of level
// placeLevel. It is never below 1, unless the ground itself is level 0.
function wildLevel(placeLevel, seed) {
  const below = Math.floor(hash(seed, 0, S_LEVEL) * (LEVEL_SPREAD + 1));
  return Math.max(Math.min(placeLevel, 1), placeLevel - below);
}

// placeLevel: the level of the ground at its home, or for a merchant the level its place allows
function makeCreature(id, art, kind, x, y, seed, variant, site, placeLevel) {
  const move = moveOf(art);
  return {
    id, art, kind,
    level: kind === 'nuisance' ? 0 : site ? placeLevel : wildLevel(placeLevel, seed),
    x, y,                               // home tile
    variant,                            // 0-255, picks the person within a group
    seed,                               // integer; drives this creature's wandering
    radius: move.radius, speed: move.speed, period: move.period,
    phase: (seed % 1000) / 1000 * move.period,   // so creatures do not all set off at once
    aquatic: AQUATIC.indexOf(art) >= 0,
    site: site || null,                 // the site it lives at, if any
    role: null,                         // 'merchant' for a village's merchant, 'lurker' for a creature flushed out of hiding; otherwise null
    _k: null, _from: null, _to: null,   // cache of the current walk
    _moodDay: null, _mood: null,        // cache of the day's mood
  };
}

// ============================================================
// GENERATOR
// world is a WorldGen instance (from WorldGen.create), which supplies the
// ground, the geodata behind it and the sites.
// ============================================================
function create(world) {
  const cells = new Map();
  const residents = new Map();
  const C = WG.CHUNK;

  // Ground at a tile: { water, ter, pop }, or null if its geodata has not loaded
  function ground(x, y) {
    const kx = Math.floor(x / C), ky = Math.floor(y / C);
    const chunk = world.chunk(kx, ky);
    if (chunk.pending) return null;
    const i = (y - ky * C) * C + (x - kx * C);
    const fam = chunk.fam[i];
    return { water: fam === FAM_DEEP || fam === FAM_WATER, ter: chunk.ter[i], pop: chunk.pop[i], cover: chunk.cover ? chunk.cover[i] : 0 };
  }

  // The level of the ground at tile (x, y), where the population is `pop`, or
  // undefined if the geodata needed to know the villages around has not loaded yet
  function groundLevel(x, y, pop) {
    const top = MAX_LEVEL - pop;
    if (top <= VILLAGE_LEVEL) return top;
    const far = (top - VILLAGE_LEVEL) * LEVEL_STEP;   // a village this far away or further changes nothing
    const g = WG.SITE_GRID;
    let nearest = far * far;                          // the square of the distance to the nearest village
    for (let gy = Math.floor((y - far) / g); gy <= Math.floor((y + far) / g); gy++)
      for (let gx = Math.floor((x - far) / g); gx <= Math.floor((x + far) / g); gx++) {
        const site = world.siteAt(gx, gy);
        if (site === undefined) return undefined;
        if (!site || site.type !== 'village') continue;
        const d = (site.x - x) * (site.x - x) + (site.y - y) * (site.y - y);
        if (d < nearest) nearest = d;
      }
    return Math.min(top, VILLAGE_LEVEL + Math.floor(Math.sqrt(nearest) / LEVEL_STEP));
  }

  // The wild creature of spawn square (gx, gy): a creature, null if the square
  // is empty, or undefined if the geodata needed to decide has not loaded yet
  function cellCreature(gx, gy) {
    const key = gx + ',' + gy;
    if (cells.has(key)) return cells.get(key);
    const x = gx * SPAWN_GRID + Math.floor(hash(gx, gy, S_X) * SPAWN_GRID);
    const y = gy * SPAWN_GRID + Math.floor(hash(gx, gy, S_Y) * SPAWN_GRID);
    const here = ground(x, y);
    if (!here) return undefined;
    const site = world.siteAt(Math.floor(x / WG.SITE_GRID), Math.floor(y / WG.SITE_GRID));
    if (site === undefined) return undefined;

    let creature = null;
    const insideSite = site && (x - site.x) * (x - site.x) + (y - site.y) * (y - site.y)
      < (site.radius + SITE_CLEARANCE) * (site.radius + SITE_CLEARANCE);
    if (!insideSite) {
      const chance = chances(here.pop);
      const roll = hash(gx, gy, S_ROLL);
      let kind = roll < chance.nuisance ? 'nuisance'
        : roll < chance.nuisance + chance.hostile ? 'hostile'
        : roll < chance.nuisance + chance.hostile + chance.friendly ? 'friendly' : null;
      const cover = COVER_SPAWNS[WG.COVERS[here.cover]];
      if (kind === 'friendly' && cover && cover.noFriendly) kind = 'hostile';
      if (kind) {
        // What can be here: right kind, right population, and right for water or land
        const fits = (art) => (AQUATIC.indexOf(art) >= 0) === here.water;
        const options = livesOn(here, kind, fits);
        if (options.length) {
          const level = kind === 'nuisance' ? 0 : groundLevel(x, y, here.pop);
          if (level === undefined) return undefined;
          const seed = Math.floor(hash(gx, gy, S_SEED) * 0x7fffffff);
          let art = weighted(options, hash(gx, gy, S_PICK));
          if (kind === 'nuisance' && hash(gx, gy, S_RARE) * PLATINO_ODDS < 1) art = 'platino';
          // A hostile one is of a kind that can be of its level (see KIND_LEVELS)
          const of = kind === 'hostile' ? kindFor(options, wildLevel(level, seed), hash(gx, gy, S_PICK)) : null;
          if (of) art = of.art;
          if (of || kind !== 'hostile') {
            creature = makeCreature('c:' + key, art, kind, x, y, seed, Math.floor(hash(gx, gy, S_VARIANT) * 256), null, level);
            if (of) creature.level = of.level;
          }
        }
      }
    }
    cells.set(key, creature);
    if (cells.size > MAX_CELLS) cells.delete(cells.keys().next().value);
    return creature;
  }

  // True if a creature may stand on tile (x, y): right ground, and for a site
  // resident, inside its clearing and not on one of the site's structures
  function canStand(c, x, y) {
    const here = ground(x, y);
    if (!here || here.water !== c.aquatic) return false;
    if (c.site) {
      const dx = x - c.site.x, dy = y - c.site.y;
      const reach = c.site.radius - 2;
      if (dx * dx + dy * dy > reach * reach) return false;
      if (c.site.items.has(WG.itemKey(dx, dy))) return false;
    }
    return true;
  }

  // The merchant of the village in site grid square (sx, sy), where the population is `pop`
  function merchantOf(site, sx, sy, pop) {
    const art = MERCHANT_ART[Math.floor(hash(sx, sy, S_MERCHANT) * MERCHANT_ART.length)];
    const seed = Math.floor(hash(sx + 1, sy, S_MERCHANT) * 0x7fffffff);
    const c = makeCreature('s:' + site.id + ':m', art, 'friendly', site.x + MERCHANT_SPOT.dx, site.y + MERCHANT_SPOT.dy,
      seed, seed % 256, site, MAX_LEVEL - pop);
    c.role = 'merchant';
    c.radius = 0;   // it keeps to its spot
    return c;
  }

  // The creature that was hiding at tile (x, y) and has been flushed out (see
  // spots.js): most often one of the hostile kinds that live on that ground,
  // otherwise one of its pests. In water it is one of the water kinds that
  // live there or one of WATER_HIDERS, or a pest of WATER_PESTS. Undefined if
  // the geodata there has not loaded yet. `id` names
  // it, `seed` is the hiding place's for the day, and placeLevel is the level
  // of the ground there, as groundLevel() gives it or lower. It wanders
  // around the place it hid in, as a wild creature does around its home.
  function lurker(id, x, y, seed, placeLevel) {
    const here = ground(x, y);
    if (!here) return undefined;
    const onLand = (art) => AQUATIC.indexOf(art) < 0, inWater = (art) => AQUATIC.indexOf(art) >= 0;
    const hostile = here.water ? livesOn(here, 'hostile', inWater).concat(WATER_HIDERS) : livesOn(here, 'hostile', onLand);
    const pests = here.water ? WATER_PESTS : livesOn(here, 'nuisance', onLand);
    let pest = !hostile.length || (pests.length > 0 && hash(seed, 0, S_LURK) < LURKER_PEST);
    let of = pest ? null : kindFor(hostile, wildLevel(placeLevel, seed), hash(seed, 1, S_LURK));
    if (!pest && !of) pest = true;   // no hostile kind there can be of so low a level: a pest, then
    const options = pest ? pests : hostile;
    if (!options.length) return null;
    const art = of ? of.art : weighted(options, hash(seed, 1, S_LURK));
    const c = makeCreature(id, art, pest ? 'nuisance' : 'hostile', x, y, seed, Math.floor(hash(seed, 2, S_LURK) * 256), null, placeLevel);
    if (of) c.level = of.level;
    c.role = 'lurker';
    return c;
  }

  // The people or creatures living at a site, and for a village its merchant,
  // who is the last of them. Nobody, for now, while the geodata needed to know
  // their level has not loaded: that answer is not kept, so they are there
  // once it has.
  function siteResidents(site) {
    if (residents.has(site.id)) return residents.get(site.id);
    const def = RESIDENTS[site.type];
    const list = [];
    if (def) {
      const center = ground(site.x, site.y);
      if (!center) return [];
      // At a village the ground is VILLAGE_LEVEL, or lower if the place allows less
      const level = site.type === 'village' ? Math.min(MAX_LEVEL - center.pop, VILLAGE_LEVEL)
        : groundLevel(site.x, site.y, center.pop);
      if (level === undefined) return [];
      const parts = site.id.split(',');
      const sx = parseInt(parts[0], 10), sy = parseInt(parts[1], 10);
      const count = def.count[0] + Math.floor(hash(sx, sy, S_RES_COUNT) * (def.count[1] - def.count[0] + 1));
      const reach = site.radius - 3;
      for (let n = 0; n < count; n++) {
        // Those in a cave are of a kind that can be of the level of its ground (see KIND_LEVELS)
        const of = def.kind === 'hostile' ? kindFor(def.art, level, hash(sx * 31 + n, sy, S_RES_PICK)) : null;
        if (def.kind === 'hostile' && !of) continue;
        const art = of ? of.art : def.art[Math.floor(hash(sx * 31 + n, sy, S_RES_PICK) * def.art.length)];
        const seed = Math.floor(hash(sx * 31 + n, sy, S_RES_SEED) * 0x7fffffff);
        const c = makeCreature('s:' + site.id + ':' + n, art, def.kind, site.x, site.y, seed, seed % 256, site, level);
        if (of) c.level = of.level;
        // A home spot inside the clearing; a few tries to find free ground
        for (let t = 0; t < 8; t++) {
          const x = site.x + Math.floor((hash(sx * 31 + n, sy * 8 + t, S_RES_X) * 2 - 1) * reach);
          const y = site.y + Math.floor((hash(sx * 31 + n, sy * 8 + t, S_RES_Y) * 2 - 1) * reach);
          if ((x !== site.x || y !== site.y) && canStand(c, x, y)) { c.x = x; c.y = y; list.push(c); break; }
        }
      }
      if (site.type === 'village') list.push(merchantOf(site, sx, sy, center.pop));
    }
    residents.set(site.id, list);
    if (residents.size > MAX_CELLS) residents.delete(residents.keys().next().value);
    return list;
  }

  // All creatures whose home is within `range` tiles of (wx, wy)
  function near(wx, wy, range) {
    const found = [];
    const g0x = Math.floor((wx - range) / SPAWN_GRID), g1x = Math.floor((wx + range) / SPAWN_GRID);
    const g0y = Math.floor((wy - range) / SPAWN_GRID), g1y = Math.floor((wy + range) / SPAWN_GRID);
    for (let gy = g0y; gy <= g1y; gy++)
      for (let gx = g0x; gx <= g1x; gx++) {
        const c = cellCreature(gx, gy);
        if (c && Math.abs(c.x - wx) <= range && Math.abs(c.y - wy) <= range) found.push(c);
      }
    const s0x = Math.floor((wx - range) / WG.SITE_GRID), s1x = Math.floor((wx + range) / WG.SITE_GRID);
    const s0y = Math.floor((wy - range) / WG.SITE_GRID), s1y = Math.floor((wy + range) / WG.SITE_GRID);
    for (let sy = s0y; sy <= s1y; sy++)
      for (let sx = s0x; sx <= s1x; sx++) {
        const site = world.siteAt(sx, sy);
        if (!site) continue;
        for (const c of siteResidents(site))
          if (Math.abs(c.x - wx) <= range && Math.abs(c.y - wy) <= range) found.push(c);
      }
    return found;
  }

  // The spot a creature heads for in wander period k: somewhere within its
  // radius of home, or home itself if that spot is no good
  function target(c, k) {
    if (hash(c.seed, k, S_WANDER) < STAY_HOME) return { x: c.x, y: c.y };
    const x = c.x + (hash(c.seed + 1, k, S_WANDER) * 2 - 1) * c.radius;
    const y = c.y + (hash(c.seed + 2, k, S_WANDER) * 2 - 1) * c.radius;
    return canStand(c, Math.floor(x + 0.5), Math.floor(y + 0.5)) ? { x, y } : { x: c.x, y: c.y };
  }

  // Where a creature is at time t (seconds; use the wall clock so that all
  // players agree). Returns { x, y, moving, faceX, faceY }.
  // In each period it walks from the last period's spot to this period's, then waits.
  function positionAt(c, t) {
    const tt = t + c.phase;
    const k = Math.floor(tt / c.period);
    if (c._k !== k) {
      c._from = c._k === k - 1 && c._to ? c._to : target(c, k - 1);
      c._to = target(c, k);
      c._k = k;
    }
    const a = c._from, b = c._to;
    const dx = b.x - a.x, dy = b.y - a.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 0.01) return { x: b.x, y: b.y, moving: false, faceX: 0, faceY: 0 };
    let travel = dist / c.speed;
    if (travel > c.period * MAX_TRAVEL) travel = c.period * MAX_TRAVEL;
    const into = tt - k * c.period;
    if (into >= travel) return { x: b.x, y: b.y, moving: false, faceX: dx, faceY: dy };
    const u = into / travel;
    return { x: a.x + dx * u, y: a.y + dy * u, moving: true, faceX: dx, faceY: dy };
  }

  // Where a creature is at time t once it has reacted to the player, and which
  // way it faces. Returns { x, y, moving, faceX, faceY, mood, reacting }.
  //   player: { x, y } in tiles
  //   dt:     seconds since the last call for this creature
  //   mem:    an object the caller keeps for this creature between calls
  //           (start with {}); it remembers where the creature has got to
  //           while it is away from its usual wandering
  //   hold:   true to make it stand and face the player whatever its mood,
  //           for example while the player is dealing with it
  //   as:     a mood to act on in place of its own for the day; leave out
  //           to use its own. The page uses this to make a creature close in
  //           during a fight, or lose interest in a player it has done with.
  //           The mood returned is the one it acted on.
  // Timid creatures run, wary ones back off and watch, friendly ones stop and
  // face the player, aggressive ones come close. None goes further than ROAM
  // beyond its wander radius, so walking away always ends it, and each walks
  // back to its usual wandering once the player has gone.
  function react(c, t, dt, player, mem, hold, as) {
    const base = positionAt(c, t);
    const mood = as || moodAt(c, t);
    const hx = mem.off ? mem.x : base.x, hy = mem.off ? mem.y : base.y;
    const px = player.x - hx, py = player.y - hy;
    const d = Math.sqrt(px * px + py * py);

    let want = null, speed = 0;   // want: 'away', 'toward' or 'stay'
    if (hold) want = 'stay';
    else if (mood === 'timid') { if (d < NOTICE) { want = 'away'; speed = Math.max(FLEE_MIN_SPEED, c.speed * 2); } }
    else if (mood === 'wary') { if (d < KEEP) { want = 'away'; speed = c.speed; } else if (d < NOTICE) want = 'stay'; }
    else if (mood === 'friendly') { if (d < GREET) want = 'stay'; }
    else if (mood === 'aggressive') {
      if (d < NOTICE) { want = d > CLOSE ? 'toward' : 'stay'; speed = Math.max(CHASE_MIN_SPEED, c.speed * 1.3); }
    }
    // Having moved, it stays where it is and keeps watching until the player is well away
    if (!want && mem.off && d < CALM) want = 'stay';

    if (!want) {
      if (!mem.off) return { x: base.x, y: base.y, moving: base.moving, faceX: base.faceX, faceY: base.faceY, mood, reacting: false };
      // Walk back to wherever its wandering has got to
      const bx = base.x - hx, by = base.y - hy;
      const gap = Math.sqrt(bx * bx + by * by);
      const step = Math.max(RETURN_MIN_SPEED, c.speed * 1.5) * dt;
      if (gap <= step) {
        mem.off = false;
        return { x: base.x, y: base.y, moving: base.moving, faceX: base.faceX, faceY: base.faceY, mood, reacting: false };
      }
      mem.x = hx + bx / gap * step;
      mem.y = hy + by / gap * step;
      return { x: mem.x, y: mem.y, moving: true, faceX: bx, faceY: by, mood, reacting: false };
    }

    let nx = hx, ny = hy, moved = false;
    if (want !== 'stay' && d > 0.001) {
      const sign = want === 'away' ? -1 : 1;
      let step = speed * dt;
      if (want === 'toward' && step > d - CLOSE) step = d - CLOSE;
      const sx = sign * px / d * step, sy = sign * py / d * step;
      const reach = c.radius + ROAM;
      const ok = (x, y) => (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y) <= reach * reach &&
        canStand(c, Math.floor(x + 0.5), Math.floor(y + 0.5));
      // Straight if it can; otherwise slide along whichever axis is still open
      if (ok(hx + sx, hy + sy)) { nx = hx + sx; ny = hy + sy; moved = true; }
      else if (sx !== 0 && ok(hx + sx, hy)) { nx = hx + sx; moved = true; }
      else if (sy !== 0 && ok(hx, hy + sy)) { ny = hy + sy; moved = true; }
    }
    mem.off = true;
    mem.x = nx;
    mem.y = ny;
    // A fleeing creature looks where it is going; the others keep facing the player
    const fleeing = mood === 'timid' && moved;
    return { x: nx, y: ny, moving: moved, faceX: fleeing ? nx - hx : px, faceY: fleeing ? ny - hy : py, mood, reacting: true };
  }

  // What a person can tell the player on the day that holds time t, as a list
  // in the order it tells them:
  //   { type: 'place', site }       a real site near its home, or null if it knows of none
  //   { type: 'danger', creature }  the most dangerous creature near its home that is in
  //                                 an aggressive mood today, or null if there is none
  //   { type: 'chat', text }        something to say when it has no more to tell
  // Everything it says is true, because it is read from the same world the
  // player walks through. It depends only on the person and the day, so the
  // same person tells every player the same things.
  function knows(c, t) {
    const day = Math.floor(t / DAY_SECS);
    const dist2 = (o) => (o.x - c.x) * (o.x - c.x) + (o.y - c.y) * (o.y - c.y);

    const places = world.sitesNear(c.x, c.y, KNOWS_SITES)
      .filter(site => !c.site || site.id !== c.site.id)
      .sort((a, b) => dist2(a) - dist2(b) || (a.id < b.id ? -1 : 1))
      .slice(0, KNOWS_NEAREST);
    const site = places.length ? places[Math.floor(hash(c.seed, day, S_TALK) * places.length)] : null;

    let creature = null;
    for (const other of near(c.x, c.y, KNOWS_DANGER)) {
      if (other.id === c.id || moodAt(other, t) !== 'aggressive') continue;
      if (!creature || other.level > creature.level ||
          (other.level === creature.level && dist2(other) < dist2(creature))) creature = other;
    }

    const place = { type: 'place', site }, danger = { type: 'danger', creature };
    const chat = { type: 'chat', text: CHAT[Math.floor(hash(c.seed, day, S_CHAT) * CHAT.length)] };
    return hash(c.seed + 1, day, S_TALK) < 0.5 ? [place, danger, chat] : [danger, place, chat];
  }

  return {
    near,
    residents: siteResidents,
    lurker,
    groundLevel,
    positionAt,
    react,
    knows,
    clear: () => { cells.clear(); residents.clear(); },
  };
}

const CreatureGen = {
  create, chances, moodAt, lineFor, nameOf, nameFor, isPerson, canTalk, canFight, canHeal, canTrade,
  MOODS, MOOD_ODDS, TEMPERAMENT, NAMES, LINES, MAX_LEVEL, VILLAGE_LEVEL, LEVEL_STEP, LEVEL_SPREAD, wildLevel, NOTICE, KEEP, GREET, CLOSE, CALM, ROAM,
  LURKER_PEST,
  SPAWN_GRID, SPAWNS, COVER_SPAWNS, COVER_WEIGHT, livesOn, weighted, FRIENDLY_ANYWHERE, RESIDENTS, KIND_LEVELS, kindFor, MERCHANT_ART, TERRAIN_GROUP, MOVES, AQUATIC, ALL_ART, PLATINO_ODDS,
};

if (typeof module !== 'undefined' && module.exports) module.exports = CreatureGen;
else root.CreatureGen = CreatureGen;

})(typeof self !== 'undefined' ? self : this);
