/**
 * Geoveris piles (prototype).
 *
 * A pile is a few things lying on the ground: what a player put down out of
 * their pack, or what a beaten creature left behind that the pack had no
 * room for. It lies where it fell for the rest of the day (the UTC day, as
 * for everything else that changes daily) and is then gone. A pile is taken
 * from by hand: nothing is picked up from one by walking over it, or a thing
 * just put down would jump back into the pack.
 *
 * Unlike the world, the creatures and the finds, a pile does not follow from
 * where and when: somebody made it. So piles have to be kept. For now the
 * page keeps them on the device, and only the player who made a pile sees
 * it. Once there is a server it is to keep them, so that other players see
 * a pile and can take from it (decided 2026-12-28). This file is the part
 * both can use: what a pile is, and what can be done with one.
 *
 * A pile is plain data:
 *   { id, x, y, items: { id: how many } }
 *   id      names it among those on the ground
 *   x, y    the tile it lies on
 *   items   what is in it, as in a pack
 *
 * The ground is the piles of one day, the oldest first. It is plain data
 * too, so it can be saved as it is:
 *   { v, day, next, piles: [pile, ...] }
 *   day     the day the piles were made on; the next day they are gone
 *   next    the number the next pile's id is made from
 *
 * Gold is never in a pile: it weighs nothing, so there is always room for it.
 *
 * This file has no drawing code. Where on the ground a thing falls (beside
 * the one who dropped it, on a tile that is free) is for the caller to say.
 *
 * Needs items.js loaded first (and worldgen.js, which that needs). Works as
 * a plain browser script (global Piles) and with Node require().
 */
(function (root) {
'use strict';

const NODE = typeof module !== 'undefined' && module.exports;
const Items = NODE ? require('./items.js') : root.Items;

// ============================================================
// CONSTANTS
// Every number here is a first guess, to be tuned by playing.
// ============================================================
const VERSION = 1;
const MAX_PILES = 20;           // piles kept at once; one more, and the oldest is gone
const JOIN = 1.5;               // tiles; a thing put down this close to a pile goes on that pile
const MAX_COUNT = 9999;         // the most of one thing in a pile, as in a pack
const SHOWN = 3;                // a pile is pictured by at most this many of its things

function own(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}
// True for a number a tile coordinate can be
function whole(n) {
  return typeof n === 'number' && n === Math.floor(n) && n >= -0x7fffffff && n <= 0x7fffffff;
}

// ============================================================
// THE GROUND
// ============================================================
// The ground of a day, with nothing lying on it
function empty(day) {
  return { v: VERSION, day, next: 1, piles: [] };
}

// The ground of `day` made from whatever was saved: anything missing, unknown
// or impossible is left out, so that what comes back is always usable. What
// was saved on another day comes back empty: its piles are gone.
function clean(saved, day) {
  const ground = empty(day), s = saved && typeof saved === 'object' ? saved : {};
  if (s.day !== day || !Array.isArray(s.piles)) return ground;
  const ids = new Set();
  for (const p of s.piles) {
    if (!p || typeof p !== 'object' || !whole(p.x) || !whole(p.y)) continue;
    if (typeof p.id !== 'string' || !p.id || ids.has(p.id) || !p.items || typeof p.items !== 'object') continue;
    const items = {};
    for (const item of Items.LIST) {
      const n = own(p.items, item.id) ? p.items[item.id] : 0;
      if (typeof n === 'number' && n >= 1 && n === n) items[item.id] = Math.min(Math.floor(n), MAX_COUNT);
    }
    if (!Object.keys(items).length) continue;
    ids.add(p.id);
    ground.piles.push({ id: p.id, x: p.x, y: p.y, items });
  }
  if (ground.piles.length > MAX_PILES) ground.piles = ground.piles.slice(-MAX_PILES);
  if (whole(s.next) && s.next >= 1) ground.next = s.next;
  // No new pile may be given the id of one that is there
  for (const p of ground.piles) {
    const m = /^p(\d{1,9})$/.exec(p.id);
    if (m && Number(m[1]) >= ground.next) ground.next = Number(m[1]) + 1;
  }
  return ground;
}

// ============================================================
// A PILE
// ============================================================
// How many of an item a pile holds
function count(pile, id) {
  return pile && Items.get(id) && pile.items[id] ? pile.items[id] : 0;
}

// How many things a pile holds in all
function total(pile) {
  let n = 0;
  for (const id in pile.items) n += pile.items[id];
  return n;
}

// The weight of everything in a pile
function weight(pile) {
  let w = 0;
  for (const id in pile.items) w += pile.items[id] * Items.get(id).weight;
  return w;
}

// Everything in a pile, as [{ item, count }], in the order a pack is listed in
function contents(pile) {
  return Items.contents({ items: pile.items, wield: null, wear: {} }).map(e => ({ item: e.item, count: e.count }));
}

// The things to picture a pile by, as item ids: the most valuable first, at
// most SHOWN of them. Something the pile holds several of is named that often,
// so that three potions show as three.
function shown(pile) {
  const list = [];
  for (const item of Items.LIST) if (count(pile, item.id)) list.push(item);
  list.sort((a, b) => b.value - a.value);
  const ids = [];
  for (const item of list) {
    for (let i = 0; i < count(pile, item.id) && ids.length < SHOWN; i++) ids.push(item.id);
    if (ids.length >= SHOWN) break;
  }
  return ids;
}

// What a pile is called in a sentence: the thing itself when it is one thing
// ("dagger", "healing potion"), or "pile"
function nameOf(pile) {
  if (total(pile) !== 1) return 'pile';
  const name = Items.get(Object.keys(pile.items)[0]).name;
  return name.charAt(0).toLowerCase() + name.slice(1);
}

// The pile nearest to (x, y) that is within `reach` tiles of it, or null.
// With a reach of 0, the pile on that very tile.
function at(ground, x, y, reach) {
  let best = null, bestDist = Infinity;
  for (const pile of ground.piles) {
    const dist = Math.hypot(pile.x - x, pile.y - y);
    if (dist <= reach && dist < bestDist) { best = pile; bestDist = dist; }
  }
  return best;
}

// The piles within `range` tiles of (x, y) each way
function near(ground, x, y, range) {
  return ground.piles.filter(pile => Math.abs(pile.x - x) <= range && Math.abs(pile.y - y) <= range);
}

// ============================================================
// PUTTING DOWN AND TAKING
// ============================================================
// Lay n of an item (one if n is not given) on the ground at tile (x, y). It
// goes on the nearest pile within JOIN tiles, or makes a new pile there. A
// new pile beyond MAX_PILES pushes the oldest off the ground. Returns the
// pile it lies in, or null if there is no such item or nothing to lay down.
function put(ground, x, y, id, n) {
  const many = n === undefined ? 1 : Math.floor(n);
  if (!Items.get(id) || !(many >= 1) || !whole(Math.round(x)) || !whole(Math.round(y))) return null;
  const tx = Math.round(x), ty = Math.round(y);
  let pile = at(ground, tx, ty, JOIN);
  if (!pile) {
    pile = { id: 'p' + ground.next, x: tx, y: ty, items: {} };
    ground.next += 1;
    ground.piles.push(pile);
    while (ground.piles.length > MAX_PILES) ground.piles.shift();
  }
  pile.items[id] = Math.min(count(pile, id) + many, MAX_COUNT);
  return pile;
}

// Take up to n of an item (one if n is not given) off a pile. A pile with
// nothing left in it is gone from the ground. Returns how many came off.
function take(ground, pile, id, n) {
  if (ground.piles.indexOf(pile) < 0) return 0;
  const out = Math.min(n === undefined ? 1 : Math.max(0, Math.floor(n)), count(pile, id));
  if (!(out >= 1)) return 0;
  if (pile.items[id] > out) pile.items[id] -= out;
  else delete pile.items[id];
  if (!total(pile)) ground.piles.splice(ground.piles.indexOf(pile), 1);
  return out;
}

// A player puts one of a thing down out of their pack, at tile (x, y). The
// last one of a thing that is wielded or worn comes out of the hand or off
// the character, as when it is sold. Returns the pile it lies in, or null if
// the pack holds none of it.
function putDown(ground, pack, id, x, y) {
  if (!Items.count(pack, id) || !whole(Math.round(x)) || !whole(Math.round(y))) return null;
  Items.remove(pack, id, 1);
  return put(ground, x, y, id, 1);
}

// A player takes one of a thing off a pile into a pack that may weigh
// `carry`. Returns true if it went in. If the pack has no room for it, or the
// pile holds none, nothing changes.
function pickUp(ground, pile, pack, id, carry) {
  if (ground.piles.indexOf(pile) < 0 || !count(pile, id) || Items.room(pack, id, carry) < 1) return false;
  take(ground, pile, id, 1);
  Items.add(pack, id, 1, carry);
  return true;
}

// Things a pack had no room for are left on the ground at tile (x, y). ids
// is a list of item ids, as the `left` of Items.take(). Returns the pile
// they lie in, or null if there was nothing to leave.
function leave(ground, x, y, ids) {
  let pile = null;
  for (const id of ids) pile = put(ground, x, y, id, 1) || pile;
  return pile;
}

const Piles = {
  empty, clean, count, total, weight, contents, shown, nameOf, at, near, put, take, putDown, pickUp, leave,
  VERSION, MAX_PILES, JOIN, MAX_COUNT, SHOWN,
};

if (NODE) module.exports = Piles;
else root.Piles = Piles;

})(typeof self !== 'undefined' ? self : this);
