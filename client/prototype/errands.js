/**
 * Geoveris errands (prototype).
 *
 * Says what the people of a village ask of a player passing through: to
 * carry something to a village nearby, or to fetch something back from a
 * cave. An errand gives a walk somewhere to go, and pays at the end of it.
 *
 * An errand belongs to a village and a day. Like the world, the creatures
 * and the finds it is a pure function of where and when, so every player is
 * asked the same thing by the same villager, and a server can work out the
 * same errand and what it pays. Whether a player has taken it or done it is
 * the page's to remember.
 *
 * An errand is plain data, so it can be saved as it is:
 *   { v, id, day, kind, thing, from, to, tiles, reward, stage }
 *   id      the village's id and the day: one errand per village per day
 *   kind    'carry' (take the thing to `to`, a village, and be paid there) or
 *           'fetch' (get the thing at `to`, a cave, and be paid back at `from`)
 *   thing   which thing it is about: an index into the list of its kind
 *   from    the village that asks: { id, name, type, x, y, radius }
 *   to      the place it sends the player to, in the same form
 *   tiles   how far apart the two are
 *   reward  { gold, items: [id, ...] }, as a find is in items.js
 *   stage   'out' on the way to `to`, 'back' on the way home with the thing
 *           (a fetch only), 'done' once it is finished
 * Nothing is added to the pack while an errand is on: the thing carried
 * weighs nothing and cannot be sold or lost.
 *
 * This file has no drawing code. It words what is said about an errand,
 * because the wording goes with the kind of errand; where a place lies from
 * the player is worded by the page, which knows where the player is.
 *
 * Portability: like worldgen.js, results use only 32-bit integer math plus
 * + - * / , Math.floor and Math.sqrt (which is exact in every engine).
 *
 * Needs worldgen.js, creaturegen.js and items.js loaded first. Works as a
 * plain browser script (global Errands) and with Node require().
 */
(function (root) {
'use strict';

const NODE = typeof module !== 'undefined' && module.exports;
const WG = NODE ? require('./worldgen.js') : root.WorldGen;
const CG = NODE ? require('./creaturegen.js') : root.CreatureGen;
const Items = NODE ? require('./items.js') : root.Items;
const hash = WG.hash;

// ============================================================
// CONSTANTS
// Every number here is a first guess, to be tuned by playing.
// ============================================================
const VERSION = 1;
const OFFER_CHANCE = 0.6;       // share of villages that have an errand on a given day
const FAR = 600;                // tiles; an errand never sends the player further than this, one way
const REACH = 3;                // site grid squares searched each way, which covers FAR
const CARRY_NEAREST = 3;        // a thing is carried to one of this many nearest villages
const FETCH_NEAREST = 2;        // and fetched from one of this many nearest caves
const FETCH_SHARE = 0.35;       // share of errands that are a fetch, where a village has both a cave and a village in reach
const GOLD_BASE = 5;            // an errand pays this, plus one gold for every ...
const TILES_PER_GOLD = 20;      // ... this many tiles of the walk: there, and for a fetch back again
const ITEM_SHARE = 0.25;        // share of errands that pay in a thing in place of gold, where there is a thing of the right worth
const ITEM_WORTH_MOST = 1.6;    // such a thing is worth at least the gold it stands for, and at most this many times it
const PAY_KINDS = ['weapon', 'armor', 'potion'];   // the kinds of thing an errand pays in: things of use
const DAY_SECS = 86400;

// Hash channels (worldgen.js uses numbers below 80 and 999, creaturegen.js 80 to 105, combat.js 110 to 114, items.js 120 to 126)
const S_OFFER = 130, S_KIND = 131, S_WHERE = 132, S_THING = 133, S_PAY = 134, S_PAY_ITEM = 135, S_GIVER = 136;

// What is carried and what is fetched: how it reads with "a" and with "the"
const thing = (a, name) => ({ a: a + ' ' + name, the: 'the ' + name });
const THINGS = {
  carry: [thing('a', 'letter'), thing('a', 'parcel'), thing('a', 'basket of eggs'), thing('a', 'jar of honey'),
    thing('a', 'sack of flour'), thing('a', 'bundle of herbs'), thing('a', 'pair of boots'), thing('a', 'wheel of cheese')],
  fetch: [thing('a', 'silver locket'), thing('a', 'brass lantern'), thing('a', 'hunting horn'), thing('a', 'carved box'),
    thing('a', 'set of keys'), thing('a', 'gold ring'), thing('a', 'copper kettle'), thing('an', 'old ledger')],
};
const KINDS = ['carry', 'fetch'];
const STAGES = ['out', 'back', 'done'];

// ============================================================
// WHAT A VILLAGE ASKS
// ============================================================
// The day is folded into the coordinates, as for the finds in items.js, so
// each day's errands are unrelated to the last
function daySeed(gx, gy, day) {
  return { a: gx ^ Math.imul(day, 0x9E3779B1), b: gy + day };
}

function squareOf(site) {
  const at = site.id.split(',');
  return { gx: parseInt(at[0], 10), gy: parseInt(at[1], 10) };
}

function place(site) {
  return { id: site.id, name: site.name, type: site.type, x: site.x, y: site.y, radius: site.radius };
}

// What an errand of `gold` pays in when it pays in a thing: the things of use
// worth at least that much and not too much more, cheapest first
function payItems(gold) {
  return Items.LIST.filter(item => PAY_KINDS.indexOf(item.kind) >= 0 &&
    item.value >= gold && item.value <= gold * ITEM_WORTH_MOST)
    .sort((p, q) => p.value - q.value || (p.id < q.id ? -1 : 1));
}

// The errand the village `site` has on a day, ready to be taken up with
// accept(): an errand as described at the top, without its stage. Null if the
// village has none that day. Undefined while the world around the village is
// not known yet (its geodata is still loading), because the answer depends on
// which places lie around it; ask again later.
// `world` is a WorldGen instance.
function offer(world, site, day) {
  if (!site || site.type !== 'village') return null;
  const { gx, gy } = squareOf(site);
  const { a, b } = daySeed(gx, gy, day);
  if (hash(a, b, S_OFFER) >= OFFER_CHANCE) return null;

  // The places within reach, nearest first
  const dist2 = (o) => (o.x - site.x) * (o.x - site.x) + (o.y - site.y) * (o.y - site.y);
  const villages = [], caves = [];
  for (let dy = -REACH; dy <= REACH; dy++) {
    for (let dx = -REACH; dx <= REACH; dx++) {
      if (!dx && !dy) continue;
      const other = world.siteAt(gx + dx, gy + dy);
      if (other === undefined) return undefined;
      if (!other || dist2(other) > FAR * FAR) continue;
      if (other.type === 'village') villages.push(other);
      else if (other.type === 'cave') caves.push(other);
    }
  }
  const nearest = (list, n) => list.sort((p, q) => dist2(p) - dist2(q) || (p.id < q.id ? -1 : 1)).slice(0, n);
  const carryTo = nearest(villages, CARRY_NEAREST), fetchFrom = nearest(caves, FETCH_NEAREST);
  if (!carryTo.length && !fetchFrom.length) return null;

  const kind = fetchFrom.length && (!carryTo.length || hash(a, b, S_KIND) < FETCH_SHARE) ? 'fetch' : 'carry';
  const choices = kind === 'fetch' ? fetchFrom : carryTo;
  const to = choices[Math.floor(hash(a, b, S_WHERE) * choices.length)];
  const tiles = Math.floor(Math.sqrt(dist2(to)));

  const gold = GOLD_BASE + Math.floor(tiles * (kind === 'fetch' ? 2 : 1) / TILES_PER_GOLD);
  const things = payItems(gold);
  const reward = things.length && hash(a, b, S_PAY) < ITEM_SHARE
    ? { gold: 0, items: [things[Math.floor(hash(a, b, S_PAY_ITEM) * things.length)].id] }
    : { gold, items: [] };

  return {
    v: VERSION, id: site.id + ':' + day, day, kind,
    thing: Math.floor(hash(a, b, S_THING) * THINGS[kind].length),
    from: place(site), to: place(to), tiles, reward,
  };
}

// Who in the village asks, on that day: one of the people living there who
// is in a mood to talk, or null if none of them is. `residents` is the list
// of everyone living at the village (see residents() in creaturegen.js). The
// merchant has its own business and does not ask.
function giver(residents, site, day) {
  const t = day * DAY_SECS;
  const able = residents.filter(c => c.role !== 'merchant' && CG.canTalk(c, t));
  if (!able.length) return null;
  const { gx, gy } = squareOf(site);
  const { a, b } = daySeed(gx, gy, day);
  return able[Math.floor(hash(a, b, S_GIVER) * able.length)];
}

// ============================================================
// DOING AN ERRAND
// ============================================================
// Take up an offer: the errand the player now has
function accept(made) {
  return clean(Object.assign({}, made, { stage: 'out' }));
}

// The place an errand leads to now: { id, name, type, x, y, radius }
function target(errand) {
  return errand.stage === 'back' ? errand.from : errand.to;
}

// The player has walked into the place with this id. Moves the errand on if
// that is where it leads, and says what happened: 'got' (the thing to fetch
// is found, and is now to be taken back), 'done' (the errand is finished and
// is to be paid, see pay()), or null (nothing to do with the errand).
function arrive(errand, siteId) {
  if (errand.stage === 'done' || siteId !== target(errand).id) return null;
  if (errand.stage === 'out' && errand.kind === 'fetch') {
    errand.stage = 'back';
    return 'got';
  }
  errand.stage = 'done';
  return 'done';
}

// Pay a finished errand into a pack that may weigh `carry` (see items.js). A
// thing there is no room for is paid as what a merchant would give for it.
// Returns { gold, items: [id, ...], instead: [id, ...] }: the gold paid in
// all, the things given, and the things paid in gold instead. Pays nothing
// for an errand that is not done.
function pay(errand, pack, carry) {
  const paid = { gold: 0, items: [], instead: [] };
  if (errand.stage !== 'done') return paid;
  paid.gold = errand.reward.gold;
  for (const id of errand.reward.items) {
    if (Items.add(pack, id, 1, carry)) paid.items.push(id);
    else {
      paid.instead.push(id);
      paid.gold += Items.offer(id);
    }
  }
  pack.gold = Math.min(pack.gold + paid.gold, 0x7fffffff);
  return paid;
}

// An errand as saved, made safe to use: null unless it is whole
function clean(saved) {
  const whole = (n) => typeof n === 'number' && n === Math.floor(n);
  const spot = (p, type) => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.name === 'string' &&
    p.type === type && whole(p.x) && whole(p.y) && whole(p.radius) && p.radius > 0
    ? { id: p.id, name: p.name, type: p.type, x: p.x, y: p.y, radius: p.radius } : null;
  if (!saved || typeof saved !== 'object' || saved.v !== VERSION) return null;
  if (typeof saved.id !== 'string' || !whole(saved.day) || KINDS.indexOf(saved.kind) < 0) return null;
  if (!whole(saved.thing) || saved.thing < 0 || saved.thing >= THINGS[saved.kind].length) return null;
  if (STAGES.indexOf(saved.stage) < 0 || (saved.stage === 'back' && saved.kind !== 'fetch')) return null;
  const from = spot(saved.from, 'village'), to = spot(saved.to, saved.kind === 'fetch' ? 'cave' : 'village');
  const r = saved.reward;
  if (!from || !to || !whole(saved.tiles) || saved.tiles < 0) return null;
  if (!r || typeof r !== 'object' || !whole(r.gold) || r.gold < 0 || !Array.isArray(r.items)) return null;
  if (r.items.some(id => !Items.get(id))) return null;
  return {
    v: VERSION, id: saved.id, day: saved.day, kind: saved.kind, thing: saved.thing, from, to, tiles: saved.tiles,
    reward: { gold: r.gold, items: r.items.slice() }, stage: saved.stage,
  };
}

// ============================================================
// WHAT IS SAID
// `where` is where the place lies from the player, as the page words it:
// "320 m north-east".
// ============================================================
// The thing an errand is about: { a: 'a letter', the: 'the letter' }
function thingOf(errand) {
  return THINGS[errand.kind][errand.thing];
}

// "an iron shield": an item's name as it reads in the middle of a sentence
function aThing(id) {
  const name = Items.get(id).name;
  return ('AEIOU'.indexOf(name.charAt(0)) >= 0 ? 'an ' : 'a ') + name.charAt(0).toLowerCase() + name.slice(1);
}

// What an errand pays, in a few words: "18 gold", "a healing potion"
function payText(errand) {
  const parts = errand.reward.items.map(aThing);
  if (errand.reward.gold || !parts.length) parts.unshift(errand.reward.gold + ' gold');
  return parts.join(' and ');
}

// What the villager says to ask it
function ask(made, where) {
  const what = thingOf(made);
  return made.kind === 'fetch'
    ? `I lost ${what.a} at ${made.to.name}, ${where}. Bring it back for ${payText(made)}.`
    : `Would you carry ${what.a} to ${made.to.name}, ${where}? It pays ${payText(made)}.`;
}

// What the villager says when the player takes it
function agreed(errand, where) {
  return errand.kind === 'fetch'
    ? `Thank you. ${errand.to.name} is ${where}. You are paid when it is back here.`
    : `Thank you. ${errand.to.name} is ${where}. They pay you there.`;
}

// What a villager with an errand says to a player who is on another one (`current`)
function busy(current) {
  return `I have work for you, once your errand for ${current.from.name} is done.`;
}

// What is to be done now, in one line: for the pack screen
function task(errand) {
  const what = thingOf(errand);
  if (errand.stage === 'done') return 'Done.';
  if (errand.kind === 'carry') return `Carry ${what.the} to ${errand.to.name}. Pays ${payText(errand)}.`;
  return errand.stage === 'back'
    ? `Take ${what.the} back to ${errand.from.name}. Pays ${payText(errand)}.`
    : `Fetch ${what.the} from ${errand.to.name}. Pays ${payText(errand)}.`;
}

// What was paid, as one line, from what pay() returned: "You are paid 18 gold",
// "You are given a healing potion", "Your pack is full: 50 gold instead".
// The last is kept short, to fit a narrow screen; what it was instead of was
// said when the errand was asked.
function paidText(paid) {
  if (paid.instead.length) return `Your pack is full: ${paid.gold} gold instead`;
  const parts = paid.items.map(aThing);
  if (paid.gold || !parts.length) parts.unshift(paid.gold + ' gold');
  return (paid.gold || !paid.items.length ? 'You are paid ' : 'You are given ') + parts.join(' and ');
}

const Errands = {
  offer, giver, accept, target, arrive, pay, clean,
  thingOf, payText, ask, agreed, busy, task, paidText, payItems,
  THINGS, KINDS, STAGES, VERSION, OFFER_CHANCE, FAR, REACH, CARRY_NEAREST, FETCH_NEAREST, FETCH_SHARE,
  GOLD_BASE, TILES_PER_GOLD, ITEM_SHARE, ITEM_WORTH_MOST, PAY_KINDS,
};

if (NODE) module.exports = Errands;
else root.Errands = Errands;

})(typeof self !== 'undefined' ? self : this);
