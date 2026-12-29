/**
 * Geoveris fight rules (prototype).
 *
 * A fight is a handful of rounds. Each round the creature shows what it is
 * about to do (its intent), and the player picks one of three things:
 *   strike: hit it; it then hits back
 *   guard:  take much less from its hit, then hit back lightly. Guarding a
 *           heavy blow leaves the creature open, and the hit back is a full one.
 *   back:   leave the fight. It always works and costs one parting hit.
 * A player who carries a healing potion has a fourth choice:
 *   drink:  get health back, and take the creature's hit in full.
 * A creature that was hiding and is flushed out by a search strikes first: one
 * usual hit before the player has any choice (an ambush).
 *
 * What the player is using counts too: a weapon in hand adds its power to
 * every strike, and armor takes its protection off every hit that lands on
 * the player (see items.js).
 *
 * Everything that happens follows from a seed and the list of choices made.
 * There is no clock and nothing is rolled at the moment of play, so a fight
 * can be replayed from { seed, levels, health, gear, ambush, choices } and must
 * come out the same. That is what would let a server check a fight it did not watch.
 *
 * This file has no drawing code. The page shows the fight; this says what happens.
 *
 * Portability: like worldgen.js, results use only 32-bit integer math plus
 * + - * / and Math.floor.
 *
 * Needs worldgen.js loaded first. Works as a plain browser script (global
 * Combat) and with Node require().
 */
(function (root) {
'use strict';

const WG = (typeof module !== 'undefined' && module.exports) ? require('./worldgen.js') : root.WorldGen;
const hash = WG.hash;

// ============================================================
// CONSTANTS
// Every number here is a first guess, to be tuned by playing.
// ============================================================
// The player, by level (levels start at 1)
const PLAYER_HEALTH_BASE = 20, PLAYER_HEALTH_PER_LEVEL = 6;
const PLAYER_STRIKE_BASE = 3, PLAYER_STRIKE_PER_LEVEL = 1.5;

// A creature, by its level (0 to 15, see creaturegen.js). Tuned on 2026-12-28
// so that a win over a creature of the player's own level costs a player with
// the gear of that level about a third of their health, one two levels up
// about six tenths, and one three levels up can win. Before that (health 8 + 4
// a level, damage 2 + 1.2 a level) such a player lost a tenth to their equal
// and never lost to anything within three levels.
const CREATURE_HEALTH_BASE = 8, CREATURE_HEALTH_PER_LEVEL = 7;
const CREATURE_DAMAGE_BASE = 1, CREATURE_DAMAGE_PER_LEVEL = 1.8;

const HEAVY_CHANCE = 0.3;       // share of rounds in which the creature winds up a heavy blow
const HEAVY_FACTOR = 2;         // a heavy blow does this many times the usual damage
const GUARD_TAKES = 0.5;        // share of a usual hit that gets through a guard
const GUARD_TAKES_HEAVY = 0.25; // share of a heavy blow that gets through a guard
const GUARD_JAB = 0.3;          // share of a strike the player lands back after guarding a usual hit
const GUARD_COUNTER = 1;        // and after guarding a heavy blow
const PARTING_SHARE = 0.5;      // share of a usual hit taken when backing off
const IGNORE_SHARE = 0.5;       // share of a usual hit taken for walking away from a creature that came to fight
const SPREAD = 0.15;            // every hit varies this much either side of its usual size
const ARMOR_MOST = 0.5;         // armor never takes more than this share off a hit, however much of it is worn

const XP_PER_CREATURE_LEVEL = 10;  // a win gives this times (creature level + 1) ...
// ... times this, by how many levels the creature is below the player: none or
// one, all of it; then less; five or more, XP_LEAST. Without it pests alone
// took a player past everything that lives near a village.
const XP_SHARE_BELOW = [1, 1, 0.75, 0.5, 0.25];
const XP_LEAST = 1;
const XP_NEXT = 20;                // going up from level n takes this times n times (n + 1): 40, 120, 240, 400 ...
const BEYOND = 3;               // a creature this many levels above the player is called out as far beyond them

// Hash channels (worldgen.js uses numbers below 80 and 999, creaturegen.js 80 to 106)
const S_FIGHT = 110, S_INTENT = 111, S_PLAYER = 112, S_CREATURE = 113, S_INTENT_LINE = 114, S_AMBUSH = 115;

const CHOICES = ['strike', 'guard', 'back'];
const DRINK = 'drink:';         // a fourth choice is this followed by the health the potion gives back, as in 'drink:10'

// What the player reads before each round, by intent. {n} is the creature's name.
// A line must tell the two intents apart without the player having to learn it.
const INTENT_LINES = {
  attack: ['The {n} circles, looking for an opening.', 'The {n} comes at you.', 'The {n} presses in.'],
  heavy: ['The {n} draws back for a heavy blow.', 'The {n} gathers itself for a heavy blow.',
    'The {n} rears up for a heavy blow.'],
};

// ============================================================
// STATS
// ============================================================
function playerStats(level) {
  return {
    health: PLAYER_HEALTH_BASE + PLAYER_HEALTH_PER_LEVEL * level,
    strike: PLAYER_STRIKE_BASE + PLAYER_STRIKE_PER_LEVEL * level,
  };
}

function creatureStats(level) {
  return {
    health: CREATURE_HEALTH_BASE + CREATURE_HEALTH_PER_LEVEL * level,
    damage: CREATURE_DAMAGE_BASE + CREATURE_DAMAGE_PER_LEVEL * level,
  };
}

// A hit of about `size`: a whole number, never less than 1
function amount(size) {
  return Math.max(1, Math.floor(size + 0.5));
}

// How much bigger or smaller than usual the hit in a given round is, for one side
function spread(seed, round, channel) {
  return 1 - SPREAD + 2 * SPREAD * hash(seed, round, channel);
}

function intentAt(seed, round) {
  return hash(seed, round, S_INTENT) < HEAVY_CHANCE ? 'heavy' : 'attack';
}

// True if a creature of this level is far enough above the player to warn about
function beyond(playerLevel, creatureLevel) {
  return creatureLevel - playerLevel >= BEYOND;
}

// ============================================================
// A FIGHT
// ============================================================
// The seed for a fight with a creature begun at a given second. `creatureSeed`
// is the creature's own seed from creaturegen.js.
function fightSeed(creatureSeed, second) {
  return Math.floor(hash(creatureSeed, second, S_FIGHT) * 0x7fffffff);
}

// What the things a player is using add, from whatever was given for them:
// { power, armor }, the wielded weapon's power and the protection of the
// armor worn, each a whole number and never less than nothing
function gearOf(gear) {
  const whole = (n) => typeof n === 'number' && n > 0 ? Math.floor(n) : 0;
  return { power: whole(gear && gear.power), armor: whole(gear && gear.armor) };
}

// What a hit of `damage` takes from a player wearing armor worth `armor`: the
// armor takes its protection off, but never more than ARMOR_MOST of the hit,
// so a hit always costs something
function through(damage, armor) {
  return damage - Math.min(armor, Math.floor(damage * ARMOR_MOST));
}

// Begin a fight. playerHealth is what the player has left, a whole number.
// gear is what the player is using, as items.js gives it: { power, armor }.
// Left out, the player fights with bare hands and no armor.
// Returns the state that step() moves on:
//   { seed, round, player: { level, health, max, strike, power, armor }, creature: { level, health, max, damage },
//     intent: 'attack' | 'heavy' | null, over: null | 'won' | 'lost' | 'left', choices: [] }
// strike already has the weapon's power in it. armor is what comes off each hit on the player.
// With ambush, the creature strikes first (asked for by the user, 2026-12-28,
// for a creature that a search flushes out): one usual hit lands before round
// 0. Armor takes its part, and like a parting hit it never takes the last of
// the player's health. The state then has ambush: true and opening, that hit
// as step() would report it, with kind 'ambush'.
function start(seed, playerLevel, playerHealth, creatureLevel, gear, ambush) {
  const state = begin(seed, playerLevel, playerHealth, creatureLevel, gear);
  if (ambush) {
    const p = state.player;
    const full = amount(state.creature.damage * spread(seed, 0, S_AMBUSH)), landed = through(full, p.armor);
    const damage = Math.max(0, Math.min(p.health - 1, landed));
    p.health -= damage;
    state.ambush = true;
    state.opening = { by: 'creature', kind: 'ambush', damage, guarded: false, stopped: full - landed };
  }
  return state;
}
function begin(seed, playerLevel, playerHealth, creatureLevel, gear) {
  const p = playerStats(playerLevel), c = creatureStats(creatureLevel), g = gearOf(gear);
  return {
    seed, round: 0,
    player: { level: playerLevel, health: Math.max(1, Math.min(Math.floor(playerHealth), p.health)), max: p.health,
      strike: p.strike + g.power, power: g.power, armor: g.armor },
    creature: { level: creatureLevel, health: c.health, max: c.health, damage: c.damage },
    intent: intentAt(seed, 0),
    over: null,
    choices: [],
  };
}

// The choice that drinks a potion giving back `health`
function drink(health) {
  return DRINK + Math.floor(health);
}

// The health a drink choice gives back, or 0 if `choice` is not one
function drinkOf(choice) {
  if (typeof choice !== 'string' || choice.indexOf(DRINK) !== 0) return 0;
  const text = choice.slice(DRINK.length), n = /^[1-9][0-9]{0,5}$/.test(text) ? parseInt(text, 10) : 0;
  return n;
}

// Play one round. Changes `state` and returns what happened, in order, as a list of
//   { by: 'player' | 'creature', kind, damage, guarded }
// A creature's hit also has `stopped`, the part of it the player's armor took.
// kind is 'strike', 'jab', 'counter' or 'drink' for the player and 'attack',
// 'heavy' or 'parting' for the creature. guarded is true for a creature's hit
// that the player took on their guard. A drink does no damage; it has
// `healed`, the health it gave back, which is less than the potion's power
// when the player was nearly whole.
function step(state, choice) {
  const potion = drinkOf(choice);
  if (CHOICES.indexOf(choice) < 0 && !potion) throw new Error('Unknown choice: ' + choice);
  const events = [];
  if (state.over) return events;
  const p = state.player, c = state.creature;
  const pv = spread(state.seed, state.round, S_PLAYER), cv = spread(state.seed, state.round, S_CREATURE);
  const heavy = state.intent === 'heavy';

  const playerHits = (kind, share) => {
    const damage = Math.min(c.health, amount(p.strike * share * pv));
    c.health -= damage;
    events.push({ by: 'player', kind, damage, guarded: false });
    if (c.health <= 0) state.over = 'won';
  };
  const creatureHits = (kind, share, guarded) => {
    const full = amount(c.damage * share * cv), landed = through(full, p.armor);
    const damage = Math.min(p.health, landed);
    p.health -= damage;
    events.push({ by: 'creature', kind, damage, guarded, stopped: full - landed });
    if (p.health <= 0) state.over = 'lost';
  };

  if (choice === 'back') {
    // Backing off always works: the parting hit never takes the last of the player's health
    const full = amount(c.damage * PARTING_SHARE * cv), landed = through(full, p.armor);
    const damage = Math.min(p.health - 1, landed);
    p.health -= damage;
    events.push({ by: 'creature', kind: 'parting', damage, guarded: false, stopped: full - landed });
    state.over = 'left';
  } else if (choice === 'strike') {
    playerHits('strike', 1);
    if (!state.over) creatureHits(heavy ? 'heavy' : 'attack', heavy ? HEAVY_FACTOR : 1, false);
  } else if (potion) {
    // Drinking takes the round: the health comes back first, then the creature's hit lands in full
    const healed = Math.min(potion, p.max - p.health);
    p.health += healed;
    events.push({ by: 'player', kind: 'drink', damage: 0, healed, guarded: false });
    creatureHits(heavy ? 'heavy' : 'attack', heavy ? HEAVY_FACTOR : 1, false);
  } else {
    creatureHits(heavy ? 'heavy' : 'attack', heavy ? HEAVY_FACTOR * GUARD_TAKES_HEAVY : GUARD_TAKES, true);
    if (!state.over) playerHits(heavy ? 'counter' : 'jab', heavy ? GUARD_COUNTER : GUARD_JAB);
  }

  state.choices.push(choice);
  state.round++;
  state.intent = state.over ? null : intentAt(state.seed, state.round);
  return events;
}

// The whole of a fight from its beginning and the choices made in it. Returns
// the state it ends in. This is what a server would run to check a fight.
function replay(seed, playerLevel, playerHealth, creatureLevel, choices, gear, ambush) {
  const state = start(seed, playerLevel, playerHealth, creatureLevel, gear, ambush);
  for (const choice of choices) {
    if (state.over) break;
    step(state, choice);
  }
  return state;
}

// The line shown before the coming round of a fight, for a creature with this name
function intentLine(state, name) {
  const list = INTENT_LINES[state.intent];
  return list[Math.floor(hash(state.seed, state.round, S_INTENT_LINE) * list.length)].replace('{n}', name);
}

// What walking away from a creature that came to fight costs: one small hit,
// which never takes the last of the player's health. gear is what the player
// is using, as for start(): armor takes its protection off this hit too.
function ignoreHit(creatureLevel, playerHealth, gear) {
  const landed = through(amount(creatureStats(creatureLevel).damage * IGNORE_SHARE), gearOf(gear).armor);
  return Math.max(0, Math.min(Math.floor(playerHealth) - 1, landed));
}

// ============================================================
// EXPERIENCE
// ============================================================
// What a win over a creature gives. With playerLevel, what it gives that
// player, which is less for a creature well below them; without, all of it.
function xpFor(creatureLevel, playerLevel) {
  const full = XP_PER_CREATURE_LEVEL * (creatureLevel + 1);
  if (playerLevel === undefined) return full;
  const below = playerLevel - creatureLevel;
  if (below <= 0) return full;
  return Math.max(XP_LEAST, Math.floor(full * (XP_SHARE_BELOW[below] || 0)));
}

// What going up from `level` takes. It is as much as 2 x level wins over
// creatures of the player's own level, so each level takes longer than the last.
// Wins over creatures well below the player count for less (see xpFor).
function xpToNext(level) { return XP_NEXT * level * (level + 1); }

// A player at `level` with `xp` toward the next one beats a creature.
// Returns { level, xp, gained, levelsUp }.
function award(level, xp, creatureLevel) {
  const gained = xpFor(creatureLevel, level);
  let levelsUp = 0;
  xp += gained;
  while (xp >= xpToNext(level)) {
    xp -= xpToNext(level);
    level++;
    levelsUp++;
  }
  return { level, xp, gained, levelsUp };
}

const Combat = {
  playerStats, creatureStats, beyond, fightSeed, start, step, replay, drink, drinkOf, intentAt, intentLine, ignoreHit,
  xpFor, xpToNext, award,
  CHOICES, INTENT_LINES, HEAVY_CHANCE, BEYOND, ARMOR_MOST, XP_SHARE_BELOW,
};

if (typeof module !== 'undefined' && module.exports) module.exports = Combat;
else root.Combat = Combat;

})(typeof self !== 'undefined' ? self : this);
