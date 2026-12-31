/**
 * Geoveris hiding places (prototype).
 *
 * Says which rocks, bushes, trees and stretches of water have something hidden
 * in them on a given day, and what a player who searches one finds: a thing, a
 * creature that was hiding there, or nothing after all.
 *
 * The world is cut into squares, and on any one day some squares have one
 * hiding place: one of the rocks, bushes or trees that worldgen.js put there,
 * or a tile of its water (asked for by the user, 2026-12-31).
 * The next day they are somewhere else. Like the world, the creatures and the
 * things lying on the ground, a hiding place and what it holds are a pure
 * function of where and when, so every player sees the same ones and a
 * server can work out the same. Whether a player has searched one is the
 * page's to remember.
 *
 * A hiding place is plain data:
 *   { id, day, x, y, decor, kind, seed, phase }
 *   id      names it among that day's: the square it is in
 *   x, y    the tile of the rock, bush or tree
 *   decor   what stands on that tile, as worldgen.js numbers it
 *   kind    'bush', 'rock', 'stones', 'deadTree' or 'tree'; in water 'water' or 'waterRock'
 *   seed    an integer; decides what it holds
 *   phase   0 up to 1, so that hiding places do not all glint at once
 *
 * What is hidden is gold or a thing (items.js says which), or a creature
 * (creaturegen.js makes it). Both go by the level of the ground there.
 *
 * This file has no drawing code. It words what is said about a hiding place,
 * because the wording goes with the kind of thing it is.
 *
 * Portability: like worldgen.js, results use only 32-bit integer math plus
 * + - * / and Math.floor.
 *
 * Needs worldgen.js, creaturegen.js and items.js loaded first. Works as a
 * plain browser script (global Spots) and with Node require().
 */
(function (root) {
'use strict';

const NODE = typeof module !== 'undefined' && module.exports;
const WG = NODE ? require('./worldgen.js') : root.WorldGen;
const Items = NODE ? require('./items.js') : root.Items;
const hash = WG.hash;

// ============================================================
// CONSTANTS
// Every number here is a first guess, to be tuned by playing.
// ============================================================
const VERSION = 1;
const SPOT_GRID = 28;           // tiles along each side of a square; at most one hiding place in each
const SPOT_CHANCE = 0.6;        // share of squares that have one on a given day. With FIND_CHANCE in items.js that
                                // is three hiding places for every thing lying on the ground (user, 2026-12-28).
const SITE_CLEARANCE = 2;       // tiles; nothing within this of a site's clearing is a hiding place
// What a hiding place turns out to hold, as shares of all of them; the rest
// hold nothing. Set by the user (2026-12-28): half a creature, a quarter
// gold or an item, a quarter nothing.
const HOLDS = [['thing', 0.25], ['creature', 0.5]];
// A square with water in it has its hiding place in the water on some days:
// WATER_PULL times as often as the share of its tiles that are water, and
// always if nothing on its land can hide a thing. A pond of 80 tiles in a
// square of 784 is a tenth of it, so three days in ten. Only shallow water
// counts; nothing is hidden in the deep.
const WATER_PULL = 3;
const MAX_SQUARES = 1024;       // squares kept ready before the oldest is dropped

// Hash channels (worldgen.js uses numbers below 80 and 999, creaturegen.js 80 to 106, combat.js 110 to 114,
// items.js 120 to 127, errands.js 130 to 136)
const S_SPOT = 140, S_WHICH = 141, S_SEED = 142, S_PHASE = 143, S_HOLDS = 144, S_LINE = 145, S_WET = 146;

// ============================================================
// WHAT CAN HIDE SOMETHING
// Which of the things worldgen.js stands on a tile, and what kind of hiding
// place each makes on land. In shallow water a tile is a hiding place of kind
// 'water', or 'waterRock' if a rock stands in it.
// ============================================================
const KIND_OF = {
  bushes: 'bush', darkBushes: 'bush', scrub: 'bush',
  brownRocks: 'rock', mossyBrownRocks: 'rock', grayRocks: 'rock', mossyGrayRocks: 'rock',
  rubble: 'stones', grassStones: 'stones',
  deadTrees: 'deadTree',
  roundTrees: 'tree', darkRoundTrees: 'tree', pines: 'tree', darkPines: 'tree',
};
// The same by decoration number, for speed: the kind, or undefined
const KIND_AT = WG.DECOR_KEYS.map(key => KIND_OF[key]);
// Trees can stand two tiles tall, and the crown of one is drawn over the tile
// to its north. A rock or a bush on that tile is hidden behind the tree, so
// it is not a hiding place: its glint would seem to be the tree's.
const WATER_ROCKS = WG.DECOR_KEYS.indexOf('waterRocks');
const TALL_AT = WG.DECOR_KEYS.map(key => KIND_OF[key] === 'tree' || KIND_OF[key] === 'deadTree');

// What is said of each kind.
//   name    what it is called
//   at      where something was, for "Found ..." and "... was hiding ..."
//   near    where a glint is, for the line that says a hiding place is near: short, it is a heading
//   look    what catches the eye, before it is searched
//   heard   what gives a creature in it away, HEARD_SHARE of the times one is there
//   empty   what is there when it holds nothing
const KINDS = {
  bush: {
    name: 'bush', at: 'in the bush', near: 'in a bush',
    look: ['Something glints among the leaves.', 'The twigs are bent, as if something had been pushed in.'],
    heard: ['You hear a rustling among the leaves.', 'The leaves shake, though there is no wind.'],
    empty: ['Nothing but leaves and a spider web.', 'A bird flies up. There is nothing else.'],
  },
  rock: {
    name: 'rock', at: 'under the rock', near: 'under a rock',
    look: ['Something glints in a crack under the rock.', 'The earth at the foot of the rock has been dug at.'],
    heard: ['You hear a scratching under the rock.', 'Something shifts in the crack under the rock.'],
    empty: ['Only damp earth and a few beetles.', 'The crack is empty.'],
  },
  stones: {
    name: 'heap of stones', at: 'among the stones', near: 'among some stones',
    look: ['Something glints between the stones.', 'The stones look as if someone had stacked them.'],
    heard: ['You hear a scratching between the stones.', 'A stone shifts, though nothing touched it.'],
    empty: ['Stones, and under them more stones.', 'Nothing but a startled lizard.'],
  },
  deadTree: {
    name: 'dead tree', at: 'in the dead tree', near: 'in a dead tree',
    look: ['Something glints in the hollow of the trunk.', 'There is a hollow in the trunk, big enough to hide in.'],
    heard: ['You hear a rustling in the hollow of the trunk.', 'Something stirs in the hollow of the trunk.'],
    empty: ['The hollow holds only dry leaves.', 'Rotten wood, and nothing more.'],
  },
  tree: {
    name: 'tree', at: 'at the foot of the tree', near: 'by a tree',
    look: ['Something glints among the roots.', 'The earth between the roots has been dug at.'],
    heard: ['You hear a rustling among the roots.', 'Something stirs among the roots.'],
    empty: ['Roots and earth, and nothing more.', 'Only an old bird nest, fallen from above.'],
  },
  water: {
    name: 'water', at: 'under the water', near: 'in the water',
    look: ['Something glints under the water.', 'Something pale lies on the bottom.'],
    heard: ['Bubbles rise where nothing should be breathing.', 'The water stirs, though there is no wind.'],
    empty: ['Only a smooth stone, bright while it is wet.', 'Mud and a few water weeds.'],
  },
  waterRock: {
    name: 'rock in the water', at: 'under the rock in the water', near: 'by a rock in the water',
    look: ['Something glints in the water at the foot of the rock.', 'Something is wedged under the rock, below the waterline.'],
    heard: ['Something splashes behind the rock.', 'Ripples spread from the rock, though nothing fell in.'],
    empty: ['Only weed and a few snails.', 'The water under the rock is empty.'],
  },
};

// "a wolf", "an orc"
function a(name) {
  return ('aeiou'.indexOf(name.charAt(0).toLowerCase()) >= 0 ? 'an ' : 'a ') + name;
}
function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
// One of a list of lines, the same one for the same hiding place
function lineOf(spot, list, n) {
  return list[Math.floor(hash(spot.seed, n, S_LINE) * list.length)];
}

// What a hiding place is called: "bush", "heap of stones"
function nameOf(spot) { return KINDS[spot.kind].name; }

// What the player is told when one comes within reach: "A glint in a bush",
// "Something odd under a rock". It is a heading, so of the ways to begin it
// only those that keep it to NOTICE_MOST letters are used for a hiding place;
// which of them, its seed says. The first fits every kind.
const NOTICES = ['A glint', 'A glimmer', 'Something odd', 'Something peculiar', 'You notice something'];
const NOTICE_MOST = 34;
function noticeText(spot) {
  const near = KINDS[spot.kind].near;
  const fit = NOTICES.filter(begin => begin.length + 1 + near.length <= NOTICE_MOST);
  return lineOf(spot, fit, 4) + ' ' + near;
}

// What is seen of it before it is searched. A creature that hides in it gives
// itself away HEARD_SHARE of the time (asked for by the user, 2026-12-28, to
// even out that such a creature strikes first): then the line is one of the
// kind's heard lines, which are said of nothing else.
const HEARD_SHARE = 0.5;
function heard(spot) { return holds(spot) === 'creature' && hash(spot.seed, 2, S_LINE) < HEARD_SHARE; }
function lookText(spot) {
  return heard(spot) ? lineOf(spot, KINDS[spot.kind].heard, 3) : lineOf(spot, KINDS[spot.kind].look, 0);
}

// What is said when it holds nothing
function emptyText(spot) { return lineOf(spot, KINDS[spot.kind].empty, 1); }

// The heading over what was found in it: "Found in the bush"
function foundText(spot) { return 'Found ' + KINDS[spot.kind].at; }

// What is said when the thing in it is too heavy for the pack. find is what open() gave.
function fullText(spot, find) {
  const name = Items.get(find.items[0]).name;
  return capitalize(a(name.charAt(0).toLowerCase() + name.slice(1))) + ' is hidden here, but your pack is too full to take it.';
}

// What is said when a creature comes out of it. name is the creature's, as creaturegen.js names it.
function flushText(spot, name) {
  return capitalize(a(name)) + ' was hiding ' + KINDS[spot.kind].at + '!';
}

// What a hiding place holds: 'thing', 'creature' or 'nothing'
function holds(spot) {
  let roll = hash(spot.seed, 0, S_HOLDS);
  for (const pair of HOLDS) {
    if (roll < pair[1]) return pair[0];
    roll -= pair[1];
  }
  return 'nothing';
}

// ============================================================
// GENERATOR
// world is a WorldGen instance and creatures a CreatureGen instance made from
// it; they supply what stands on the ground, the sites and the creatures.
// ============================================================
function create(world, creatures) {
  const squares = new Map();   // 'gx,gy,day' -> a hiding place, or null
  const C = WG.CHUNK, FAM_DEEP = WG.FAMILIES.indexOf('deep'), FAM_WATER = WG.FAMILIES.indexOf('water');

  // What stands on tile (x, y), as worldgen.js numbers it, or -1 if the
  // geodata there has not loaded yet
  let nearChunk = null, nearX = NaN, nearY = NaN;
  function decorAt(x, y) {
    const kx = Math.floor(x / C), ky = Math.floor(y / C);
    if (kx !== nearX || ky !== nearY) {
      nearChunk = world.chunk(kx, ky);
      nearX = kx;
      nearY = ky;
    }
    return nearChunk.pending ? -1 : nearChunk.decor[(y - ky * C) * C + (x - kx * C)];
  }

  // The hiding place of square (gx, gy) on a given day: a hiding place, null
  // if the square has none that day, or undefined if the geodata needed to
  // decide has not loaded yet
  function at(gx, gy, day) {
    const key = gx + ',' + gy + ',' + day;
    if (squares.has(key)) return squares.get(key);
    // The day is folded into the coordinates, as items.js does for the things on the ground
    const p = gx ^ Math.imul(day, 0x9E3779B1), q = gy + day;
    let spot = null;
    if (hash(p, q, S_SPOT) < SPOT_CHANCE) {
      // Every rock, bush and tree of the square that is not at a site and not
      // hidden behind a tree, row by row; and every tile of its shallow water
      const found = [], wet = [];
      const x0 = gx * SPOT_GRID, y0 = gy * SPOT_GRID;
      let chunk = null, chunkX = NaN, chunkY = NaN, site = null, siteX = NaN, siteY = NaN;
      for (let y = y0; y < y0 + SPOT_GRID; y++) {
        for (let x = x0; x < x0 + SPOT_GRID; x++) {
          const kx = Math.floor(x / C), ky = Math.floor(y / C);
          if (kx !== chunkX || ky !== chunkY) {
            chunk = world.chunk(kx, ky);
            if (chunk.pending) return undefined;
            chunkX = kx;
            chunkY = ky;
          }
          const i = (y - ky * C) * C + (x - kx * C);
          const decor = chunk.decor[i];
          const water = chunk.fam[i] === FAM_WATER;
          if (chunk.fam[i] === FAM_DEEP || (!water && !KIND_AT[decor])) continue;
          const sx = Math.floor(x / WG.SITE_GRID), sy = Math.floor(y / WG.SITE_GRID);
          if (sx !== siteX || sy !== siteY) {
            site = world.siteAt(sx, sy);
            if (site === undefined) return undefined;
            siteX = sx;
            siteY = sy;
          }
          if (site) {
            const reach = site.radius + SITE_CLEARANCE;
            if ((x - site.x) * (x - site.x) + (y - site.y) * (y - site.y) <= reach * reach) continue;
          }
          const south = decorAt(x, y - 1);
          if (south < 0) return undefined;
          if (TALL_AT[south]) continue;
          (water ? wet : found).push(x, y, decor);
        }
      }
      const n = found.length / 3, w = wet.length / 3;
      const inWater = w > 0 && (n === 0 || hash(p, q, S_WET) < WATER_PULL * w / (SPOT_GRID * SPOT_GRID));
      const from = inWater ? wet : found;
      if (from.length) {
        const k = 3 * Math.floor(hash(p, q, S_WHICH) * (from.length / 3));
        spot = {
          id: gx + ',' + gy, day, x: from[k], y: from[k + 1], decor: from[k + 2],
          kind: inWater ? (from[k + 2] === WATER_ROCKS ? 'waterRock' : 'water') : KIND_AT[from[k + 2]],
          seed: Math.floor(hash(p, q, S_SEED) * 0x7fffffff), phase: hash(p, q, S_PHASE),
        };
      }
    }
    squares.set(key, spot);
    if (squares.size > MAX_SQUARES) squares.delete(squares.keys().next().value);
    return spot;
  }

  // The hiding place with this id on a given day, as at() gives it
  function byId(id, day) {
    const parts = String(id).split(',');
    const gx = parseInt(parts[0], 10), gy = parseInt(parts[1], 10);
    return parts.length === 2 && gx === gx && gy === gy ? at(gx, gy, day) : null;
  }

  // The hiding places of a day within `range` tiles of tile (x, y), each way.
  // Those whose ground has not loaded yet are left out for now.
  function near(x, y, range, day) {
    const list = [];
    const gx0 = Math.floor((x - range) / SPOT_GRID), gx1 = Math.floor((x + range) / SPOT_GRID);
    const gy0 = Math.floor((y - range) / SPOT_GRID), gy1 = Math.floor((y + range) / SPOT_GRID);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const spot = at(gx, gy, day);
        if (spot && Math.abs(spot.x - x) <= range && Math.abs(spot.y - y) <= range) list.push(spot);
      }
    }
    return list;
  }

  // The level of the ground at a hiding place, 0 to 15, as for a creature
  // living there, or undefined if the geodata needed to know has not loaded yet
  function levelAt(spot) {
    const kx = Math.floor(spot.x / C), ky = Math.floor(spot.y / C);
    const chunk = world.chunk(kx, ky);
    if (chunk.pending) return undefined;
    return creatures.groundLevel(spot.x, spot.y, chunk.pop[(spot.y - ky * C) * C + (spot.x - kx * C)]);
  }

  // What a player who searches a hiding place finds. level is that of the
  // ground there, as levelAt() gives it, or lower where the caller holds it
  // down. Returns one of
  //   { what: 'thing', find }         find is { gold, items: [id, ...] }, as in items.js
  //   { what: 'creature', creature }  as creaturegen.js makes it; it is aggressive
  //   { what: 'nothing' }
  // or undefined if the geodata needed has not loaded yet.
  function open(spot, level) {
    const what = holds(spot);
    if (what === 'thing') return { what, find: Items.hidden(spot.seed, level) };
    if (what === 'creature') {
      const creature = creatures.lurker('l:' + spot.id + ':' + spot.day, spot.x, spot.y, spot.seed, level);
      if (creature === undefined) return undefined;
      if (creature) return { what, creature };
    }
    return { what: 'nothing' };
  }

  return {
    at,
    byId,
    near,
    levelAt,
    open,
    clear: () => { squares.clear(); nearChunk = null; nearX = nearY = NaN; },
  };
}

const Spots = {
  create, holds, heard, HEARD_SHARE, NOTICES, NOTICE_MOST, nameOf, noticeText, lookText, emptyText, foundText, fullText, flushText,
  KINDS, KIND_OF, HOLDS, VERSION, SPOT_GRID, SPOT_CHANCE, SITE_CLEARANCE, WATER_PULL,
};

if (NODE) module.exports = Spots;
else root.Spots = Spots;

})(typeof self !== 'undefined' ? self : this);
