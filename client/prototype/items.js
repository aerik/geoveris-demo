/**
 * Geoveris items (prototype).
 *
 * Says what there is to carry, what a pack holds and what can be done with
 * it, and what is found where: what a beaten creature leaves behind, what a
 * place holds for the one who reaches it, the odd thing lying on the ground,
 * and what is hidden in a rock or a bush (which rock or bush is for spots.js
 * to say). It also says what a village's merchant has for sale on a given
 * day, and what buying and selling cost and pay.
 *
 * Every item has a kind, a weight, a value and a power:
 *   kind    'weapon', 'armor', 'potion' or 'clothing'. It decides what power
 *           means and what can be done with the item.
 *   weight  what it adds to the load, in units of 4 oz (a quarter of a
 *           pound), which is what a healing potion weighs. How much a pack
 *           carries depends on the level of the player who bears it: see
 *           carry().
 *   value   what it is worth, in gold.
 *   power   weapon:   added to the player's strike while it is wielded
 *           armor:    its protection: taken off every hit that lands on the
 *                     player while it is worn (see combat.js for how far)
 *           potion:   the health it gives back
 *           clothing: nothing; clothing only changes how the character looks
 *
 * Armor is worn as clothing is, one thing in each place: body armor over the
 * clothes, a helmet on the head, where a hat would be, and a shield on the
 * arm. The protection of everything worn is added up by gear().
 *
 * Gold is a number, not an item. It weighs nothing.
 *
 * A pack is plain data, so it can be saved as it is:
 *   { v, gold, items: { id: how many }, wield: id or null, wear: { slot: id } }
 * What is wielded or worn stays in the pack and counts toward its weight.
 * A pack does not know whose it is, so whatever puts something into one is
 * told the most it may weigh: `carry`, which is carry(the player's level).
 *
 * Like the world and the creatures, what is found is a pure function of
 * where, when and which fight, so that a server can work out the same finds.
 * Whether a player has already taken a find is the page's to remember. What
 * a merchant has for sale is a pure function of its village and the day in
 * the same way.
 *
 * This file has no drawing code and knows nothing about pictures, except that
 * clothing and armor name the sprite they are (see chargen.js; a shield's is
 * for the page to draw).
 *
 * Portability: like worldgen.js, results use only 32-bit integer math plus
 * + - * / and Math.floor.
 *
 * Needs worldgen.js loaded first. Works as a plain browser script (global
 * Items) and with Node require().
 */
(function (root) {
'use strict';

const WG = (typeof module !== 'undefined' && module.exports) ? require('./worldgen.js') : root.WorldGen;
const hash = WG.hash;

// ============================================================
// CONSTANTS
// Every number here is a first guess, to be tuned by playing.
// ============================================================
const VERSION = 1;
const CARRY = 300;              // the most weight the pack of a level 1 player holds, in units of 4 oz: 75 lb
const CARRY_PER_LEVEL = 10;     // and this much more for every level above the first
const KINDS = ['weapon', 'armor', 'potion', 'clothing'];   // also the order a pack is listed in

// What a beaten creature leaves, by its level (0 to 15, see creaturegen.js)
const DROP_GOLD_PEST_CHANCE = 0.4;   // a level 0 creature has a coin or two this often
const DROP_GOLD_PEST_MAX = 3;
const DROP_GOLD_BASE = 2;            // others: this times (level + 1), plus up to ...
const DROP_GOLD_SPREAD = 4;          // ... this times (level + 1)
const DROP_ITEM_PEST_CHANCE = 0.08;  // how often a level 0 creature leaves an item
const DROP_ITEM_BASE = 0.2;          // others: this plus ...
const DROP_ITEM_PER_LEVEL = 0.04;    // ... this for each level, up to ...
const DROP_ITEM_MAX = 0.6;           // ... this

// Which items turn up at a level: those worth no more than the cap, and no
// less than a share of it, so that the cheap things fall away as levels rise
const PICK_CAP_BASE = 20, PICK_CAP_PER_LEVEL = 15;
const PICK_FLOOR_SHARE = 0.25;
// How many chances each kind gets in a pick. Potions are used up, so they turn up most.
const PICK_CHANCES = { weapon: 2, armor: 1, potion: 4, clothing: 1 };

// What a place holds for the player who first walks into it
const VILLAGE_GOLD = [5, 14];        // a village: a healing potion and this much gold
const VILLAGE_ITEM = 'potion';
const CAVE_GOLD_PER_LEVEL = 5;       // a cave: this times (level + 1) in gold, and half as much again at most,
const CAVE_LEVELS_UP = 2;            // and an item picked as for a creature this many levels higher

// Things lying on the ground. The world is cut into squares, and on any one
// day some squares hold one find. The next day they are somewhere else.
const FIND_GRID = 24;           // tiles along each side of a square
const FIND_CHANCE = 0.15;       // share of squares that hold something on a given day (halved by the user, 2026-12-28)
const FIND_MARGIN = 2;          // tiles a find keeps from the edge of its square
const FIND_ONE_COIN = 0.55;     // share of finds that are a single gold piece
const FIND_COINS = 0.35;        // share that are a few: 2 up to FIND_COINS_MAX
const FIND_COINS_MAX = 5;
const FIND_ITEM = 'potion';     // the rest are one of these
const DAY_SECS = 86400;

// What is hidden in a rock, a bush or a tree (see spots.js): gold, half as
// much as a creature of the level of that ground would leave, or one thing
// picked as for such a creature
const HIDDEN_GOLD_SHARE = 0.5;  // share of hidden things that are gold
const HIDDEN_GOLD_PART = 2;     // hidden gold is what such a creature leaves, divided by this

// Trade. A merchant asks what a thing is worth and pays a share of that. Its
// shelf holds every potion it can get, and a few weapons and pieces of armor
// and of clothing that change from day to day. What it can get depends on the
// level of its village (0 to 15, as for a creature living there): things
// worth no more than a cap that rises with the level. Of the weapons, armor
// and clothing it takes only the dearer ones, so that better goods are found
// in wilder places.
const SELL_SHARE = 0.5;         // a merchant pays this share of what a thing is worth, and never less than 1 gold
const STOCK_CAP_BASE = 40, STOCK_CAP_PER_LEVEL = 20;   // worth no more than this base, plus this for each level
const STOCK_FLOOR_SHARE = 0.2;  // weapons, armor and clothing: and no less than this share of the cap, unless too few are
const STOCK_COUNT = { weapon: 2, armor: 2, clothing: 2 };   // how many of each of these kinds are on the shelf on any one day

// Hash channels (worldgen.js uses numbers below 80 and 999, creaturegen.js 80 to 105, combat.js 110 to 114)
const S_DROP = 120, S_SITE_FIND = 121, S_FIND = 122, S_FIND_X = 123, S_FIND_Y = 124, S_FIND_WHAT = 125,
      S_STOCK = 126, S_HIDDEN = 127;

// ============================================================
// WHAT THERE IS
// wear: for clothing and armor, the slot of the character it goes in and the
// sprite it is, both as chargen.js names them. One thing is worn in each
// slot, so a helmet takes the place of a hat. 'shield' is a slot of its own
// that chargen.js does not know: the page draws a shield over the finished
// character, as it does a weapon.
// ============================================================
const hat = (sprite) => ({ slot: 'hat', sprite });
const outfit = (sprite) => ({ slot: 'outfit', sprite });
const over = (sprite) => ({ slot: 'over', sprite });
const shield = (sprite) => ({ slot: 'shield', sprite });

const LIST = [
  { id: 'club',          name: 'Club',                  kind: 'weapon',   weight: 10,  value: 8,   power: 1 },
  { id: 'dagger',        name: 'Dagger',                kind: 'weapon',   weight: 4,   value: 15,  power: 1 },
  { id: 'staff',         name: 'Staff',                 kind: 'weapon',   weight: 16,  value: 40,  power: 2 },
  { id: 'spear',         name: 'Spear',                 kind: 'weapon',   weight: 16,  value: 50,  power: 3 },
  { id: 'sword',         name: 'Sword',                 kind: 'weapon',   weight: 10,  value: 60,  power: 3 },
  { id: 'axe',           name: 'Axe',                   kind: 'weapon',   weight: 12,  value: 80,  power: 4 },

  { id: 'wooden-shield', name: 'Wooden shield',         kind: 'armor',    weight: 32,  value: 35,  power: 1, wear: shield('wooden-shield') },
  { id: 'leather-armor', name: 'Leather armor',         kind: 'armor',    weight: 36,  value: 45,  power: 1, wear: over('armor-leather') },
  { id: 'iron-helmet',   name: 'Iron helmet',           kind: 'armor',    weight: 16,  value: 50,  power: 1, wear: hat('helmet-001') },
  { id: 'iron-shield',   name: 'Iron shield',           kind: 'armor',    weight: 40,  value: 100, power: 2, wear: shield('iron-shield') },
  { id: 'chainmail',     name: 'Chainmail',             kind: 'armor',    weight: 100, value: 110, power: 2, wear: over('armor-chain') },
  { id: 'plate-armor',   name: 'Plate armor',           kind: 'armor',    weight: 200, value: 220, power: 3, wear: over('armor-plate') },

  { id: 'potion',        name: 'Healing potion',        kind: 'potion',   weight: 1,   value: 20,  power: 10 },
  { id: 'potion-strong', name: 'Strong healing potion', kind: 'potion',   weight: 1,   value: 60,  power: 25 },

  { id: 'cook-hat',          name: "Cook's hat",         kind: 'clothing', weight: 1,   value: 12,  power: 0, wear: hat('hat-001') },
  { id: 'beret',             name: 'Violet beret',       kind: 'clothing', weight: 1,   value: 18,  power: 0, wear: hat('hat-006-violet') },
  { id: 'jester-cap',        name: "Jester's cap",       kind: 'clothing', weight: 1,   value: 25,  power: 0, wear: hat('jester_hat-001') },
  { id: 'wizard-hat-violet', name: 'Violet wizard hat',  kind: 'clothing', weight: 1,   value: 30,  power: 0, wear: hat('hat-007-violet') },
  { id: 'wizard-hat-red',    name: 'Red wizard hat',     kind: 'clothing', weight: 1,   value: 30,  power: 0, wear: hat('hat-009-red') },
  { id: 'mage-robes',        name: "Mage's robes",       kind: 'clothing', weight: 10,  value: 90,  power: 0, wear: outfit('outfit-009-violet-red') },
  { id: 'vestments',         name: "Cleric's vestments", kind: 'clothing', weight: 12,  value: 100, power: 0, wear: outfit('outfit-cleric-m-001') },
  { id: 'tuxedo',            name: 'Tuxedo',             kind: 'clothing', weight: 12,  value: 150, power: 0, wear: outfit('tuxedo-001-black') },
  { id: 'gold-crown',        name: 'Gold crown',         kind: 'clothing', weight: 8,   value: 180, power: 0, wear: hat('crown-002') },
  { id: 'royal-robes',       name: 'Royal robes',        kind: 'clothing', weight: 20,  value: 200, power: 0, wear: outfit('robes-001') },
  { id: 'jeweled-crown',     name: 'Jeweled crown',      kind: 'clothing', weight: 10,  value: 240, power: 0, wear: hat('crown-001') },
];

const BY_ID = {};
for (const item of LIST) BY_ID[item.id] = item;

// The item with this id, or null
function get(id) {
  return (typeof id === 'string' && Object.prototype.hasOwnProperty.call(BY_ID, id)) ? BY_ID[id] : null;
}

// ============================================================
// A PACK
// ============================================================
function emptyPack() {
  return { v: VERSION, gold: 0, items: {}, wield: null, wear: {} };
}

// A pack made from whatever was saved: anything missing, unknown or
// impossible is left out, so that what comes back is always usable.
function clean(saved) {
  const pack = emptyPack(), s = saved && typeof saved === 'object' ? saved : {};
  if (typeof s.gold === 'number' && s.gold > 0 && s.gold === s.gold) pack.gold = Math.min(Math.floor(s.gold), 0x7fffffff);
  if (s.items && typeof s.items === 'object') {
    for (const item of LIST) {
      const n = Object.prototype.hasOwnProperty.call(s.items, item.id) ? s.items[item.id] : 0;
      if (typeof n === 'number' && n >= 1 && n === n) pack.items[item.id] = Math.min(Math.floor(n), 9999);
    }
  }
  if (count(pack, s.wield) && get(s.wield).kind === 'weapon') pack.wield = s.wield;
  if (s.wear && typeof s.wear === 'object') {
    for (const slot in s.wear) {
      const item = get(s.wear[slot]);
      if (item && item.wear && item.wear.slot === slot && count(pack, item.id)) pack.wear[slot] = item.id;
    }
  }
  return pack;
}

// How many of an item the pack holds
function count(pack, id) {
  return get(id) && pack.items[id] ? pack.items[id] : 0;
}

// The weight of everything in the pack
function load(pack) {
  let weight = 0;
  for (const id in pack.items) weight += pack.items[id] * BY_ID[id].weight;
  return weight;
}

// The most weight the pack of a player of this level holds. A player starts
// at level 1; anything lower or unusable counts as that.
function carry(level) {
  const l = Math.floor(level);
  return CARRY + CARRY_PER_LEVEL * (l >= 1 ? l - 1 : 0);
}

// The limit a caller gave, as a number that can be used: a level 1 player's if it gave none
function limit(carry) {
  return typeof carry === 'number' && carry === carry ? carry : CARRY;
}

// How many more of an item a pack that may weigh `carry` has room for
function room(pack, id, carry) {
  const item = get(id);
  if (!item) return 0;
  return Math.max(0, Math.floor((limit(carry) - load(pack)) / item.weight));
}

// Put up to n of an item in a pack that may weigh `carry`. Returns how many went in.
function add(pack, id, n, carry) {
  const fit = Math.min(n === undefined ? 1 : Math.max(0, Math.floor(n)), room(pack, id, carry));
  if (fit > 0) pack.items[id] = count(pack, id) + fit;
  return fit;
}

// Take up to n of an item out of the pack. The last one of a thing that is
// wielded or worn comes out of the hand or off the character. Returns how many came out.
function remove(pack, id, n) {
  const out = Math.min(n === undefined ? 1 : Math.max(0, Math.floor(n)), count(pack, id));
  if (out <= 0) return 0;
  if (pack.items[id] > out) pack.items[id] -= out;
  else {
    delete pack.items[id];
    if (pack.wield === id) pack.wield = null;
    for (const slot in pack.wear) if (pack.wear[slot] === id) delete pack.wear[slot];
  }
  return out;
}

// Take a weapon in hand, or with null put away the one that is. One weapon at
// a time. Returns true if that could be done.
function wield(pack, id) {
  if (id === null) { pack.wield = null; return true; }
  const item = get(id);
  if (!item || item.kind !== 'weapon' || !count(pack, id)) return false;
  pack.wield = id;
  return true;
}

// Put a piece of clothing or armor on, in place of whatever was worn in its slot
function wear(pack, id) {
  const item = get(id);
  if (!item || !item.wear || !count(pack, id)) return false;
  pack.wear[item.wear.slot] = id;
  return true;
}

// Take off a piece of clothing or armor that is being worn
function takeOff(pack, id) {
  const item = get(id);
  if (!item || !item.wear || pack.wear[item.wear.slot] !== id) return false;
  delete pack.wear[item.wear.slot];
  return true;
}

// True if the item is in the hand or on the character
function using(pack, id) {
  if (pack.wield === id) return true;
  for (const slot in pack.wear) if (pack.wear[slot] === id) return true;
  return false;
}

// What the things in use add to the player in a fight: { power, armor }, the
// wielded weapon's power and the protection of all the armor worn
function gear(pack) {
  const weapon = get(pack.wield);
  let armor = 0;
  for (const slot in pack.wear) {
    const item = get(pack.wear[slot]);
    if (item && item.kind === 'armor' && count(pack, item.id)) armor += item.power;
  }
  return { power: weapon && count(pack, weapon.id) ? weapon.power : 0, armor };
}

// The sprites of the clothing and armor worn, as chargen.js takes them:
// { slot: sprite }. A shield is among them, under 'shield'.
function wearing(pack) {
  const out = {};
  for (const slot in pack.wear) {
    const item = get(pack.wear[slot]);
    if (item && item.wear && count(pack, item.id)) out[slot] = item.wear.sprite;
  }
  return out;
}

// The potion to drink for a player short of `missing` health: the strongest
// one none of which would go to waste, or if every potion in the pack gives
// more than is missing, the weakest. Null if there is none.
function potionFor(pack, missing) {
  let fits = null, least = null;
  for (const item of LIST) {
    if (item.kind !== 'potion' || !count(pack, item.id)) continue;
    if (item.power <= missing && (!fits || item.power > fits.power)) fits = item;
    if (!least || item.power < least.power) least = item;
  }
  return fits ? fits.id : least ? least.id : null;
}

// Everything in the pack, as [{ item, count, using }]: weapons, then armor,
// potions and clothing, the most valuable of each first
function contents(pack) {
  const list = [];
  for (const item of LIST) if (count(pack, item.id)) list.push({ item, count: count(pack, item.id), using: using(pack, item.id) });
  return list.sort((a, b) => KINDS.indexOf(a.item.kind) - KINDS.indexOf(b.item.kind) || b.item.value - a.item.value);
}

// Put a find ({ gold, items: [id, ...] }) in a pack that may weigh `carry`.
// The gold always goes in. Returns { gold, taken: [id, ...], left: [id, ...] }:
// left is what there was no room for.
function take(pack, find, carry) {
  const taken = [], left = [];
  pack.gold = Math.min(pack.gold + find.gold, 0x7fffffff);
  for (const id of find.items) (add(pack, id, 1, carry) ? taken : left).push(id);
  return { gold: find.gold, taken, left };
}

// True if a pack that may weigh `carry` has room for every item of a find together
function fits(pack, find, carry) {
  let weight = load(pack);
  for (const id of find.items) weight += BY_ID[id].weight;
  return weight <= limit(carry);
}

// ============================================================
// WHAT IS FOUND
// ============================================================
function clampLevel(level) {
  const l = Math.floor(level);
  return l < 0 || l !== l ? 0 : l > 15 ? 15 : l;
}

// The ids of the items that can turn up at a level, each as often as its kind
// has chances. Never empty: the cheapest thing is worth less than the lowest cap.
const picksAt = [];
for (let level = 0; level <= 15; level++) {
  const cap = PICK_CAP_BASE + PICK_CAP_PER_LEVEL * level, least = Math.floor(cap * PICK_FLOOR_SHARE);
  const ids = [];
  for (const item of LIST) {
    if (item.value > cap || item.value < least) continue;
    for (let i = 0; i < PICK_CHANCES[item.kind]; i++) ids.push(item.id);
  }
  picksAt.push(ids);
}

// One item for a level, from a roll of 0 up to 1
function pick(level, roll) {
  const ids = picksAt[clampLevel(level)];
  return ids[Math.min(ids.length - 1, Math.floor(roll * ids.length))];
}

// What a beaten creature leaves: { gold, items: [id, ...] }. `seed` is the
// seed of the fight (see combat.js), so the same fight always leaves the same.
function drop(seed, level) {
  const l = clampLevel(level);
  const r = (n) => hash(seed, n, S_DROP);
  let gold;
  if (l === 0) gold = r(0) < DROP_GOLD_PEST_CHANCE ? 1 + Math.floor(r(1) * DROP_GOLD_PEST_MAX) : 0;
  else gold = DROP_GOLD_BASE * (l + 1) + Math.floor(r(1) * (DROP_GOLD_SPREAD * (l + 1) + 1));
  const chance = l === 0 ? DROP_ITEM_PEST_CHANCE : Math.min(DROP_ITEM_MAX, DROP_ITEM_BASE + DROP_ITEM_PER_LEVEL * l);
  return { gold, items: r(2) < chance ? [pick(l, r(3))] : [] };
}

// What is hidden in a hiding place (see spots.js) on ground of this level:
// { gold, items: [id, ...] }. It is gold or one thing, never both and never
// nothing. `seed` is the hiding place's for the day, so everyone who searches
// it finds the same.
function hidden(seed, level) {
  const l = clampLevel(level);
  const r = (n) => hash(seed, n, S_HIDDEN);
  if (r(0) >= HIDDEN_GOLD_SHARE) return { gold: 0, items: [pick(l, r(2))] };
  const gold = l === 0 ? 1 + Math.floor(r(1) * DROP_GOLD_PEST_MAX)
    : DROP_GOLD_BASE * (l + 1) + Math.floor(r(1) * (DROP_GOLD_SPREAD * (l + 1) + 1));
  return { gold: Math.max(1, Math.floor(gold / HIDDEN_GOLD_PART)), items: [] };
}

// What the place in site grid square (gx, gy) holds for the player who first
// walks into it: { gold, items: [id, ...] }. type is 'village' or 'cave', as
// worldgen.js names them. level is how wild the place is, 0 to 15, as for a
// creature living there.
function siteFind(gx, gy, type, level) {
  const l = clampLevel(level);
  const r = (n) => hash(gx * 7919 + n, gy, S_SITE_FIND);
  if (type === 'village') {
    return { gold: VILLAGE_GOLD[0] + Math.floor(r(0) * (VILLAGE_GOLD[1] - VILLAGE_GOLD[0] + 1)), items: [VILLAGE_ITEM] };
  }
  const base = CAVE_GOLD_PER_LEVEL * (l + 1);
  return { gold: base + Math.floor(r(0) * (Math.floor(base / 2) + 1)), items: [pick(l + CAVE_LEVELS_UP, r(1))] };
}

// The day that holds time t (seconds since 1970)
function dayOf(t) {
  return Math.floor(t / DAY_SECS);
}

// What lies on the ground in square (gx, gy) of the find grid on a given day,
// or null: { id, x, y, gold, items: [id, ...] }. (x, y) is the tile it lies
// on. The id names the find among that day's. Whether the tile is ground that
// can be walked on is for the caller to check.
function findAt(gx, gy, day) {
  // The day is folded into the coordinates, so each day's finds are unrelated to the last
  const a = gx ^ Math.imul(day, 0x9E3779B1), b = gy + day;
  if (hash(a, b, S_FIND) >= FIND_CHANCE) return null;
  const span = FIND_GRID - 2 * FIND_MARGIN;
  const x = gx * FIND_GRID + FIND_MARGIN + Math.floor(hash(a, b, S_FIND_X) * span);
  const y = gy * FIND_GRID + FIND_MARGIN + Math.floor(hash(a, b, S_FIND_Y) * span);
  const what = hash(a, b, S_FIND_WHAT);
  let gold = 0, items = [];
  if (what < FIND_ONE_COIN) gold = 1;
  else if (what < FIND_ONE_COIN + FIND_COINS) {
    gold = 2 + Math.floor((what - FIND_ONE_COIN) / FIND_COINS * (FIND_COINS_MAX - 1));
  } else items = [FIND_ITEM];
  return { id: gx + ',' + gy, x, y, gold, items };
}

// The finds of a day within `range` tiles of tile (x, y), each way
function findsNear(x, y, range, day) {
  const list = [];
  const gx0 = Math.floor((x - range) / FIND_GRID), gx1 = Math.floor((x + range) / FIND_GRID);
  const gy0 = Math.floor((y - range) / FIND_GRID), gy1 = Math.floor((y + range) / FIND_GRID);
  for (let gy = gy0; gy <= gy1; gy++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const find = findAt(gx, gy, day);
      if (find && Math.abs(find.x - x) <= range && Math.abs(find.y - y) <= range) list.push(find);
    }
  }
  return list;
}

// ============================================================
// TRADE
// ============================================================
// What a merchant asks for an item, in gold
function price(id) {
  const item = get(id);
  return item ? item.value : 0;
}

// What a merchant pays for an item, in gold
function offer(id) {
  const item = get(id);
  return item ? Math.max(1, Math.floor(item.value * SELL_SHARE)) : 0;
}

// What a merchant of each level can get, by kind, dearest first: the things
// worth no more than the cap for that level. Of a kind it shows only some of
// (see STOCK_COUNT) it takes those worth no less than a share of the cap, and
// where that leaves fewer than it shows, the next dearest below make up the
// number. Things of the same value keep the order of LIST.
const shelvesAt = [];
for (let level = 0; level <= 15; level++) {
  const cap = STOCK_CAP_BASE + STOCK_CAP_PER_LEVEL * level, least = Math.floor(cap * STOCK_FLOOR_SHARE);
  const shelf = {};
  for (const kind of KINDS) {
    const under = LIST.filter(item => item.kind === kind && item.value <= cap)
      .map((item, i) => ({ item, i })).sort((a, b) => b.item.value - a.item.value || a.i - b.i).map(e => e.item);
    let keep = under.length;
    if (STOCK_COUNT[kind] !== undefined) {
      keep = 0;
      while (keep < under.length && under[keep].value >= least) keep++;
      keep = Math.max(keep, STOCK_COUNT[kind]);
    }
    shelf[kind] = under.slice(0, keep).map(item => item.id);
  }
  shelvesAt.push(shelf);
}

// What the merchant of the village in site grid square (gx, gy) has for sale
// on a given day: a list of item ids, each of which it sells as many of as
// the player can pay for. level is that of the village, 0 to 15. It has every
// potion it can get, and STOCK_COUNT weapons and pieces of armor and of
// clothing picked for the day from those it can get. The list is in the order
// a pack is listed in: weapons, armor, potions, clothing, the dearest of each first.
function stock(gx, gy, level, day) {
  const shelf = shelvesAt[clampLevel(level)];
  // The day is folded into the coordinates, as for the things on the ground
  const a = gx ^ Math.imul(day, 0x9E3779B1), b = gy + day;
  let n = 0;
  const ids = [];
  for (const kind of KINDS) {
    const from = shelf[kind].slice(), want = STOCK_COUNT[kind];
    if (want === undefined) { for (const id of from) ids.push(id); continue; }
    // Pick without repeats: each pick takes one of those left
    for (let i = 0; i < want && from.length; i++) {
      const at = Math.floor(hash(a + 7919 * n++, b, S_STOCK) * from.length);
      ids.push(from.splice(at, 1)[0]);
    }
  }
  return ids.sort((x, y) => KINDS.indexOf(BY_ID[x].kind) - KINDS.indexOf(BY_ID[y].kind) ||
    BY_ID[y].value - BY_ID[x].value || LIST.indexOf(BY_ID[x]) - LIST.indexOf(BY_ID[y]));
}

// Why the owner of a pack that may weigh `carry` cannot buy an item: 'gold'
// if they have too little, 'room' if it is too heavy for what they already
// carry, or null if they can
function cannotBuy(pack, id, carry) {
  const item = get(id);
  if (!item || pack.gold < item.value) return 'gold';
  return room(pack, id, carry) < 1 ? 'room' : null;
}

// Buy one of an item from a merchant whose stock is `selling` (see stock),
// for a pack that may weigh `carry`. Returns true if it was bought: it has to
// be on the shelf, paid for and carried.
function buy(pack, id, selling, carry) {
  if (selling.indexOf(id) < 0 || cannotBuy(pack, id, carry)) return false;
  pack.gold -= price(id);
  add(pack, id, 1, carry);
  return true;
}

// Sell one of an item to a merchant, who buys anything. Returns the gold
// paid, or 0 if the pack held none of it.
function sell(pack, id) {
  if (!remove(pack, id, 1)) return 0;
  const paid = offer(id);
  pack.gold = Math.min(pack.gold + paid, 0x7fffffff);
  return paid;
}

const Items = {
  get, emptyPack, clean, count, load, carry, room, add, remove, wield, wear, takeOff, using, gear, wearing, potionFor,
  contents, take, fits, pick, drop, hidden, siteFind, dayOf, findAt, findsNear,
  price, offer, stock, cannotBuy, buy, sell,
  LIST, KINDS, CARRY, CARRY_PER_LEVEL, FIND_GRID, VERSION,
};

if (typeof module !== 'undefined' && module.exports) module.exports = Items;
else root.Items = Items;

})(typeof self !== 'undefined' ? self : this);
