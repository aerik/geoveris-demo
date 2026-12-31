/**
 * Geoveris leash (prototype).
 *
 * The player's character stands where the player stands, and the joystick can
 * take it a way off from there: the leash. This file says how long the leash
 * is at a place, and how fast the character goes on it.
 *
 * Why it is not the same everywhere (the user, 2026-12-31): where few people
 * live or the ground is rough there is often no legal or safe way to walk up
 * to a monster, a hiding place or the goal of an errand. A player who has
 * driven out or is on a hike stands on a road or a trail and the thing is in a
 * field or up a slope. The geodata knows no roads, but it knows how many
 * people live at a place and how rough the ground is, and where either says
 * "wild" the leash is longer.
 *
 * In a crowded, flat place it is BASE tiles, as it was everywhere before. In
 * the emptiest or roughest it is MOST. A place is as wild as the wilder of its
 * population and its terrain says, so that either alone lengthens the leash.
 *
 * It is measured where the player stands, not where the character is, and
 * over the ground around that spot, so that it does not jump when the player
 * crosses from one cell of the geodata into the next.
 *
 * This file has no drawing code. Works as a plain browser script (global
 * Leash) and with Node require(). A server can work out the same leash to
 * check where a character may be.
 */
(function (root) {
'use strict';

const NODE = typeof module !== 'undefined' && module.exports;

const BASE = 200;          // tiles; the leash in a crowded, flat place (a tile is about a meter)
const MOST = 700;          // tiles; the leash in the emptiest or roughest place. Farm roads often lie a mile
                           // apart, which puts the middle of a field about this far from the nearest one.
const TAME_POP = 8;        // a population this high or higher does not lengthen the leash (0 lengthens it all the way)
// How wild each of the 16 terrain types of the geodata is, 0 to 1, by its roughness alone.
// Water is 0: a player there is in a boat or on a bridge, and the population decides.
const TERRAIN_WILD = [
  /*  0 Deep ocean       */ 0,
  /*  1 Shallow water    */ 0,
  /*  2 Tidal flat       */ 0,
  /*  3 Flatlands        */ 0,
  /*  4 Plains           */ 0,
  /*  5 High plains      */ 0,
  /*  6 Plateau          */ 0.2,
  /*  7 Rolling hills    */ 0.3,
  /*  8 Foothills        */ 0.5,
  /*  9 Rugged lowlands  */ 0.7,
  /* 10 Mountain valleys */ 0.6,
  /* 11 Rugged mountains */ 0.9,
  /* 12 Alpine meadow    */ 1,
  /* 13 Alpine slopes    */ 1,
  /* 14 Extreme peaks    */ 1,
  /* 15 Impassable       */ 1,
];
const SPREAD = 200;        // tiles; the leash at a spot is the mean over that spot and the eight spots
                           // this far around it (a cell of the geodata is about 400 tiles across)

// On a long leash the character goes faster once it is far from the player,
// or the way out would be minutes of holding the joystick: up to FAR_PACE
// times the usual speed, reached PACE_RAMP tiles beyond the first BASE.
const FAR_PACE = 2, PACE_RAMP = 100;

// How wild a place of population `pop` (0 to 15) and terrain type `ter` (0 to 15) is: 0 to 1
function wildness(pop, ter) {
  const empty = Math.max(0, Math.min(1, (TAME_POP - pop) / TAME_POP));
  return Math.max(empty, TERRAIN_WILD[ter] || 0);
}

// The leash at such a place, in tiles, before the ground around it is taken in
function lengthOf(pop, ter) {
  return BASE + (MOST - BASE) * wildness(pop, ter);
}

// The leash of a player who stands at tile (x, y), in whole tiles. lookup(x, y)
// gives { pop, ter, pending } for a tile, pending while its geodata has not
// loaded. Spots still pending are left out; with none known it is BASE.
function at(lookup, x, y) {
  let sum = 0, n = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cell = lookup(x + i * SPREAD, y + j * SPREAD);
      if (!cell || cell.pending) continue;
      sum += lengthOf(cell.pop, cell.ter);
      n++;
    }
  }
  return n ? Math.round(sum / n) : BASE;
}

// How many times its usual speed the character goes under the joystick when it is `distance` tiles from the player
function pace(distance) {
  if (distance <= BASE) return 1;
  return 1 + (FAR_PACE - 1) * Math.min(1, (distance - BASE) / PACE_RAMP);
}

const Leash = { BASE, MOST, TAME_POP, TERRAIN_WILD, SPREAD, FAR_PACE, PACE_RAMP, wildness, lengthOf, at, pace };

if (NODE) module.exports = Leash;
else root.Leash = Leash;

})(typeof self !== 'undefined' ? self : this);
