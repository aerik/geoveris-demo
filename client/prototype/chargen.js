/**
 * Geoveris character maker (prototype).
 *
 * A character is a short list of choices: a body, a skin tone, ears, eyes,
 * and optionally hair, a beard and clothes. Each choice names one sprite
 * sheet in client/sprites. Drawn on top of each other in a fixed order, the
 * sheets make the character's walk sheet (3 frames across, 4 directions down).
 *
 * Hair and beards are drawn in the art in one color each. Here the style and
 * the color are chosen apart: the page recolors a style's sheet, shade for
 * shade, to the color chosen (see HAIR_COLORS and shades()).
 *
 * This file says what can be chosen and which sheets a character is made of.
 * It has no drawing code: the page loads the sheets and draws them.
 *
 * A character is stored by the names of its parts, not by their position in
 * a list, so adding sprites later does not change anyone's character:
 *   { v, name, body, skin, ears, eyes, hair, hairColor, beard, beardColor,
 *     top, legs, feet, outfit, over, hat }
 * hair, beard and the last six may be null (nothing there).
 *
 * Needs the sprite manifest (client/sprites/manifest.json). Works as a plain
 * browser script (global CharGen) and with Node require().
 */
(function (root) {
'use strict';

const VERSION = 1;
const NAME_MAX = 16;              // characters
const DEFAULT_NAME = 'Traveler';

// ============================================================
// WHAT CAN BE CHOSEN
// ============================================================
// The things a player picks, in the order they are offered.
//   none: true if "nothing" is one of the choices
//   head: true if the choice shows on the head, so a close-up shows it best
const SLOTS = [
  { key: 'body', label: 'Body' },
  { key: 'skin', label: 'Skin', head: true },
  { key: 'ears', label: 'Ears', head: true },
  { key: 'eyes', label: 'Eyes', head: true },
  { key: 'hair', label: 'Hair', none: true, head: true },
  { key: 'hairColor', label: 'Hair color', head: true },
  { key: 'beard', label: 'Beard', none: true, head: true },
  { key: 'beardColor', label: 'Beard color', head: true },
  { key: 'top', label: 'Top', none: true },
  { key: 'legs', label: 'Legs', none: true },
  { key: 'feet', label: 'Feet', none: true },
  { key: 'outfit', label: 'Outfit', none: true },
  { key: 'over', label: 'Over', none: true },
  { key: 'hat', label: 'Hat', none: true },
];

// The order the parts are drawn in, bottom first. The body, head, ears and
// eyes always come first, in that order.
const WORN_ORDER = ['legs', 'feet', 'top', 'outfit', 'over', 'beard', 'hair', 'hat'];

// The starting wardrobe: for each thing worn, the sprites a new character may
// choose from, as [manifest layer, pattern of file names]. Everything else in
// the manifest (crowns, helmets, robes, wizard and cook's hats, the alchemist
// and cleric outfits, the tuxedo and so on) is left out on purpose, to be
// found in the world later.
const WARDROBE = {
  top: [['clothing', /^(shirt|t-shirt)-/]],
  legs: [['clothing', /^pants-/]],
  feet: [['clothing', /^shoes-(?!child)/]],
  outfit: [['clothing', /^(outfit-00[1-7]|overalls-|gi-|suit-002)/], ['dress', /^dress-(?!child)/]],
  over: [['clothing', /^(vest|jacket|cloak-00)/]],
  hat: [['hat', /^(bandana-|hat-00[235])/]],
};

// The bodies offered. The art also has heavy and tough bodies, but the clothes
// are drawn to the outline of the slim ones, so the wider bodies show round
// the edges of everything worn. They are left out until there are clothes
// that fit them.
const BODIES = [{ id: 'f-slim', label: 'Female' }, { id: 'm-slim', label: 'Male' }];
const HEAD_BUILD = 'slim';        // the head that goes with these bodies
// Hair and beard colors, each as its shades from darkest to lightest. Every
// set of shades is taken from a hair sprite in the art. natural: a color hair
// grows in, which a character made by chance usually gets.
const HAIR_COLORS = [
  { id: 'black', label: 'Black', natural: true, ramp: '050505 282828 4b4b4b 6e6e6e' },
  { id: 'brown', label: 'Brown', natural: true, ramp: '100905 23150c 3e2415 53311c 653b22 7c4829' },
  { id: 'red_brown', label: 'Red brown', natural: true, ramp: '450000 5f0900 7a1200 8b1c09' },
  { id: 'copper', label: 'Copper', natural: true, ramp: '42181a 5b291f 7a3e20 99501f b7793d' },
  { id: 'light_brown', label: 'Light brown', natural: true, ramp: '301530 59303a 71494b 8a615c a1796d d0aa8f' },
  { id: 'sandy', label: 'Sandy', natural: true, ramp: '352b35 52473e 6f6347 8c7f50 a99b58 c6b761' },
  { id: 'blonde', label: 'Blonde', natural: true, ramp: 'd56210 f6a418 ffcd31 ffe683' },
  { id: 'gray', label: 'Gray', natural: true, ramp: '34425a 4a556e 767c97 a2a3c0 b8b6d5 cfcaea' },
  { id: 'white', label: 'White', natural: true, ramp: '808080 d9d9d9 fcfcfc' },
  { id: 'red', label: 'Red', ramp: '4a1b3a 682443 8b2442 ae2441 c5515e' },
  { id: 'bright_red', label: 'Bright red', ramp: '341530 502045 741c2e 9a1817 bf1500 e4402f' },
  { id: 'maroon', label: 'Maroon', ramp: '1f0e17 38142c 581f3e 7d2240' },
  { id: 'pink', label: 'Pink', ramp: 'a22b68 ab4479 ce5484 db7da2 e79ebc' },
  { id: 'violet', label: 'Violet', ramp: '310062 41107b 6a20ac 944ad5 ac7bee' },
  { id: 'blue', label: 'Blue', ramp: '000075 002c9c 0058c3 0084eb 19a4ff' },
  { id: 'ice', label: 'Ice', ramp: '5590cf 84bbf6 9cc2eb b7e5ff defdff f8ffff' },
  { id: 'teal', label: 'Teal', ramp: '00202b 003c3c 0f5966 1e7690 2c92ba' },
  { id: 'green', label: 'Green', ramp: '001b0b 003520 085941 2b6e2c 4e8218 5e9c1d' },
  { id: 'light_green', label: 'Light green', ramp: '001b10 103320 204b30 306340 407c50 509460 60ac70' },
  { id: 'lime', label: 'Lime', ramp: '074c00 266600 458000 659a00 82b800' },
  { id: 'sea_green', label: 'Sea green', ramp: '4b543f 667256 81936b 9fb584 b3d49d d6e6bf' },
  { id: 'yellow', label: 'Yellow', ramp: '6c6c00 9f9f18 baba35 e6e639 ffff8b fff6bd' },
];

// Hair styles: [style, the sprite it is recolored from, colors in that sprite
// that are not hair (ties, bands, ribbons, pins, earrings) and stay as drawn].
// One sprite per shape; the art's other colors of the same shape are not used.
// hair-child-001 is left out: it is drawn for a child's smaller body.
// hair-long-007 is left out: it is the same shape as hair-long-005 (the brown
// sprite pixel for pixel, the red and violet ones but for 14 pixels).
const HAIR_STYLES = [
  ['hair-short-001', 'hair-short-001-red'],
  ['hair-short-002', 'hair-short-002-brown'],
  ['hair-short-003', 'hair-short-003-brown'],
  ['hair-short-004', 'hair-short-004-black'],
  ['hair-short-005', 'hair-short-005-yellow'],
  ['hair-short-006', 'hair-short-006-light_green'],
  ['hair-short-007', 'hair-short-007-light_brown'],
  ['hair-short-008', 'hair-short-008-red'],
  ['hair-short-009', 'hair-short-009-yellow'],
  ['hair-short-010', 'hair-short-010-brown'],
  ['hair-short-011', 'hair-short-011-yellow'],
  ['hair-short-012', 'hair-short-012-red', '767c97'],
  ['hair-shoulder-001', 'hair-shoulder-001-black', 'ffffff adffff 81ffff ffe739 e2c600'],
  ['hair-shoulder-002', 'hair-shoulder-002-gray'],
  ['hair-shoulder-003', 'hair-shoulder-003-black', '0058c3'],
  ['hair-long-001', 'hair-long-001-brown-alt'],
  ['hair-long-002', 'hair-long-002-brown'],
  ['hair-long-003', 'hair-long-003-blue'],
  ['hair-long-004', 'hair-long-004-black'],
  ['hair-long-005', 'hair-long-005-red'],
  ['hair-long-006', 'hair-long-006-green'],
  ['hair-ponytail-001', 'hair-ponytail-001-brown', 'e2c600 aa9600 726500 3a3500'],
  ['hair-ponytail-002', 'hair-ponytail-002-black', '8a6eaf 6a5582 554663 493c55 352035'],
  ['hair-ponytail-003', 'hair-ponytail-003-yellow'],
  ['hair-ponytail-004', 'hair-ponytail-004-violet'],
  ['hair-ponytail-005', 'hair-ponytail-005-green', 'e2c600 aa9600 726500 3a3500'],
  ['hair-ponytail-006', 'hair-ponytail-006-green', 'e2c600 aa9600 726500 3a3500'],
  ['hair-ponytail-007', 'hair-ponytail-007-brown', 'e2c600 aa9600'],
  ['hair-ponytail-008', 'hair-ponytail-008-brown', '939393 555555'],
  ['hair-ponytail-009', 'hair-ponytail-009-brown', 'dc7e7a c5515e ae2441 8b2442 682443'],
  ['hair-bun-001', 'hair-bun-001-yellow'],
  ['hair-bun-002', 'hair-bun-002-teal', 'ffe739 6a5582 493c55 352035'],
  ['hair-buns-001', 'hair-buns-001-black'],
  ['hair-fro-001', 'hair-fro-001-black', '1e73c7 175797 134b83'],
  ['hair-cornrows-001', 'hair-cornrows-001-brown'],
  ['hair-mohawk-001', 'hair-mohawk-001-pink'],
  ['hair-balding-001', 'hair-balding-001-black'],
  ['hair-balding-002', 'hair-balding-002-brown'],
  ['hair-balding-003', 'hair-balding-003-brown'],
  ['hair-balding-004', 'hair-balding-004-black'],
];

// Beards and moustaches, in the same form
const BEARD_STYLES = [
  ['beard-001', 'beard-001-black'],
  ['beard-002', 'beard-002-black'],
  ['beard-003', 'beard-003-brown'],
  ['beard-004', 'beard-004-brown'],
  ['beard-005', 'beard-005-brown'],
  ['beard-006', 'beard-006-white'],
  ['moustache-001', 'moustache-001-brown'],
  ['moustache-elder-long-001', 'moustache-elder-long-001-white'],
];
const SAME_STYLE = { 'hair-long-007': 'hair-long-005' };          // a style no longer offered -> the one it is the same as
const STYLED = { hair: HAIR_STYLES, beard: BEARD_STYLES };        // slot -> its styles
const STYLE_LAYERS = ['hair', 'clothing'];                        // manifest layers the style sprites are in
const WORN_LAYERS = ['clothing', 'dress', 'hat', 'armor'];        // manifest layers the clothes and the body armor are in
const COLOR_OF = { hair: 'hairColor', beard: 'beardColor' };      // slot -> the slot that holds its color

// Recoloring. A sprite with this few shades of hair or fewer is flat, with no
// outline of its own, and gets the middle of a color's shades; one with more
// gets all of them, darkest to lightest.
const FLAT_SHADES = 3;
const SAME_SHADE = 3;             // colors no further apart than this, in each of red, green and blue, are one shade

const SKIN_ORDER = ['light', 'light_brown', 'brown', 'light_black', 'black', 'ash', 'dark_ash'];
const EARS = [{ id: 'regular', label: 'Round' }, { id: 'long', label: 'Pointed' }];

// What a new character looks like before anything has been chosen
const STARTER = { body: 'f-slim', skin: 'light', ears: 'regular', eyes: 'brown', hair: 'hair-long-001', hairColor: 'brown',
  beard: null, beardColor: 'brown', top: 'shirt-001-yellow', legs: 'pants-001-blue', feet: 'shoes-001-brown', outfit: null, over: null, hat: null };

// How often a random character has each thing
const RANDOM_POINTED_EARS = 0.15;
const RANDOM_HAIR = 0.92;
const RANDOM_NATURAL_HAIR = 0.8;  // of those with hair or a beard: a color hair grows in
const RANDOM_BEARD = 0.25;        // male bodies only
const RANDOM_OUTFIT = 0.45;       // otherwise a top and legs
const RANDOM_OVER = 0.35;         // with a top and legs
const RANDOM_HAT = 0.15;

// ============================================================
// WORDS
// ============================================================
// "hair-long-001-brown-alt.png" -> "Long 1 brown alt"
function labelOf(file) {
  const words = file.replace(/\.png$/, '').replace(/^hair-/, '').replace('t-shirt', 'tshirt').split(/[-_]/)
    .map(w => /^\d+$/.test(w) ? String(Number(w)) : w);
  const text = words.join(' ').replace('tshirt', 't-shirt');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// A name as the game keeps it: plain text, single spaces, not too long
function cleanName(text) {
  const name = String(text == null ? '' : text).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return name || DEFAULT_NAME;
}

// ============================================================
// RECOLORING
// ============================================================
// Colors are numbers here, 0xRRGGBB.
const hex = (text) => text ? text.split(' ').map(h => parseInt(h, 16)) : [];
const brightness = (c) => 0.299 * (c >> 16) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255);

function sameShade(a, b) {
  return Math.abs((a >> 16) - (b >> 16)) <= SAME_SHADE && Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) <= SAME_SHADE &&
    Math.abs((a & 255) - (b & 255)) <= SAME_SHADE;
}

// The color a fraction t (0 to 1) of the way along `ramp`
function rampAt(ramp, t) {
  const x = Math.max(0, Math.min(1, t)) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(x)), f = x - i;
  if (ramp.length === 1) return ramp[0];
  const mix = (shift) => Math.round(((ramp[i] >> shift) & 255) * (1 - f) + ((ramp[i + 1] >> shift) & 255) * f);
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

// What each color of a hair sprite becomes when the hair is given the shades
// in `ramp`. colors: every color in the sprite. keep: the ones that are not
// hair. Returns { color: new color } for the hair colors only. The sprite's
// shades of hair, darkest to lightest, are spread along the ramp in order.
function shades(colors, keep, ramp) {
  const hair = colors.filter(c => keep.indexOf(c) < 0).sort((a, b) => brightness(a) - brightness(b));
  const step = [];
  hair.forEach((c, i) => { step.push(i === 0 ? 0 : step[i - 1] + (sameShade(c, hair[i - 1]) ? 0 : 1)); });
  const count = hair.length ? step[step.length - 1] + 1 : 0;
  const out = {};
  hair.forEach((c, i) => {
    out[c] = rampAt(ramp, count <= FLAT_SHADES ? (step[i] + 0.5) / count : step[i] / (count - 1));
  });
  return out;
}

// ============================================================
// A MAKER FOR ONE MANIFEST
// ============================================================
function create(manifest) {
  const layers = manifest.layers;
  const idOf = (file) => file.replace(/\.png$/, '');
  const pathOf = (layer, file) => layers[layer].path + '/' + file;

  // The bodies offered, and the skin tones each comes in
  const bodyTones = {};
  for (const s of layers.body.sprites) {
    const id = s.gender + '-' + s.build;
    if (BODIES.some(b => b.id === id)) (bodyTones[id] = bodyTones[id] || {})[s.skinTone] = pathOf('body', s.file);
  }
  const bodies = BODIES.filter(b => bodyTones[b.id]);
  function order(list, id) { const i = list.indexOf(id); return i < 0 ? list.length : i; }

  const headPath = {}, earPath = {};
  for (const s of layers.head.sprites) if (s.build === HEAD_BUILD) headPath[s.skinTone] = pathOf('head', s.file);
  for (const s of layers.ears.sprites) earPath[s.earType + '/' + s.skinTone] = pathOf('ears', s.file);

  const eyes = layers.eyes.sprites.map(s => ({ id: s.color, label: /^\d+$/.test(s.color) ? 'Plain ' + Number(s.color) : labelOf(s.color),
    path: pathOf('eyes', s.file) }));

  // Hair and beard styles, as lists of { id, label, path, keep }
  const colors = HAIR_COLORS.map(c => ({ id: c.id, label: c.label, natural: !!c.natural, ramp: hex(c.ramp), swatch: '#' + c.ramp.split(' ')[Math.floor(c.ramp.split(' ').length / 2)] }));
  const styled = {};
  for (const key in STYLED) {
    styled[key] = [];
    for (const [id, file, keep] of STYLED[key]) {
      const layer = STYLE_LAYERS.filter(l => layers[l].sprites.some(s => s.file === file + '.png'))[0];
      if (layer) styled[key].push({ id, label: labelOf(id), path: pathOf(layer, file + '.png'), keep: hex(keep) });
    }
  }

  // The starting wardrobe, as lists of { id, label, path }
  const worn = {};
  for (const key in WARDROBE) {
    worn[key] = [];
    for (const [layer, pattern] of WARDROBE[key]) {
      for (const s of layers[layer].sprites) {
        if (pattern.test(s.file)) worn[key].push({ id: idOf(s.file), label: labelOf(s.file), path: pathOf(layer, s.file) });
      }
    }
  }

  // Every sprite that can be worn, by its name, whether or not a new character
  // may choose it. Clothing and body armor found in the world (see items.js) are among these.
  const wearable = {};
  for (const layer of WORN_LAYERS) {
    if (!layers[layer]) continue;   // a manifest from before there was armor has no such layer
    for (const s of layers[layer].sprites) wearable[idOf(s.file)] = pathOf(layer, s.file);
  }

  const find = (list, id) => { for (const o of list) if (o.id === id) return o; return null; };

  // The skin tones body `bodyId` comes in
  function skins(bodyId) {
    const tones = bodyTones[bodyId] || {};
    return Object.keys(tones).sort((a, b) => order(SKIN_ORDER, a) - order(SKIN_ORDER, b))
      .map(id => ({ id, label: labelOf(id) }));
  }

  // What can be chosen for slot `key`, as [{ id, label }]. Where nothing is
  // a choice, it comes first with id null. Skin depends on the body chosen.
  function options(key, character) {
    if (key === 'body') return bodies;
    if (key === 'skin') return skins(character.body);
    if (key === 'ears') return EARS;
    if (key === 'eyes') return eyes;
    if (key === 'hairColor' || key === 'beardColor') return colors;
    return [{ id: null, label: 'None' }].concat(styled[key] || worn[key]);
  }

  // The style an older save meant by a sprite's own name, color and all
  // ("hair-long-001-brown"), and that color if it is one of ours
  function fromSprite(key, name) {
    if (typeof name !== 'string') return null;
    const style = styled[key].filter(s => name.indexOf(s.id + '-') === 0)[0];
    return style ? { id: style.id, color: name.slice(style.id.length + 1) } : null;
  }

  // A copy of `character` that is certain to be drawable: anything missing
  // or unknown is replaced by the starter's choice, or by nothing. A body that
  // is not offered (a heavy or tough one from an older save) becomes the
  // offered body of the same gender.
  function clean(character) {
    const c = character || {}, out = { v: VERSION, name: cleanName(c.name) };
    const alike = typeof c.body === 'string' ? bodies.filter(b => b.id.charAt(0) === c.body.charAt(0))[0] : null;
    out.body = find(bodies, c.body) ? c.body : alike ? alike.id : (find(bodies, STARTER.body) ? STARTER.body : bodies[0].id);
    const tones = skins(out.body);
    out.skin = find(tones, c.skin) ? c.skin : (find(tones, STARTER.skin) ? STARTER.skin : tones[0].id);
    out.ears = find(EARS, c.ears) ? c.ears : STARTER.ears;
    out.eyes = find(eyes, c.eyes) ? c.eyes : (find(eyes, STARTER.eyes) ? STARTER.eyes : eyes[0].id);
    for (const key of ['hair', 'beard']) {
      let name = c[key];
      for (const gone in SAME_STYLE) {
        if (typeof name === 'string' && (name + '-').indexOf(gone + '-') === 0) name = SAME_STYLE[gone] + name.slice(gone.length);
      }
      const old = find(styled[key], name) ? null : fromSprite(key, name);
      out[key] = old ? old.id : (find(styled[key], name) ? name : null);
      const color = COLOR_OF[key], given = find(colors, c[color]) ? c[color] : (old && find(colors, old.color) ? old.color : null);
      // A beard with no color of its own takes the hair's
      out[color] = given || (key === 'beard' ? out.hairColor : STARTER.hairColor);
    }
    for (const key in worn) out[key] = find(worn[key], c[key]) ? c[key] : null;
    return out;
  }

  // The character a player starts from
  function starter() {
    return clean(Object.assign({ name: DEFAULT_NAME }, STARTER));
  }

  // A copy of `character` with one choice changed
  function change(character, key, id) {
    const next = Object.assign({}, character);
    next[key] = id;
    return clean(next);
  }

  // A dressed character put together by chance. `rnd` gives numbers from 0
  // up to 1, as Math.random does. The name is kept from `character`, if given.
  function random(rnd, character) {
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const c = { name: character ? character.name : DEFAULT_NAME, hair: null, beard: null };
    for (const key in worn) c[key] = null;
    c.body = pick(bodies).id;
    c.skin = pick(skins(c.body)).id;
    c.ears = rnd() < RANDOM_POINTED_EARS ? 'long' : 'regular';
    c.eyes = pick(eyes).id;
    // One color for hair and beard
    const natural = rnd() < RANDOM_NATURAL_HAIR;
    c.hairColor = c.beardColor = pick(colors.filter(o => o.natural === natural)).id;
    if (rnd() < RANDOM_HAIR) c.hair = pick(styled.hair).id;
    if (c.body.charAt(0) === 'm' && rnd() < RANDOM_BEARD) c.beard = pick(styled.beard).id;
    if (rnd() < RANDOM_OUTFIT) c.outfit = pick(worn.outfit).id;
    else {
      c.top = pick(worn.top).id;
      c.legs = pick(worn.legs).id;
      if (rnd() < RANDOM_OVER) c.over = pick(worn.over).id;
    }
    c.feet = pick(worn.feet).id;
    if (rnd() < RANDOM_HAT) c.hat = pick(worn.hat).id;
    return clean(c);
  }

  // True if `sprite` names something that can be worn
  function canWear(sprite) {
    return typeof sprite === 'string' && Object.prototype.hasOwnProperty.call(wearable, sprite);
  }

  // The sprite sheets `character` is made of, bottom first, each as
  // { path, tint }. path is under client/sprites. tint is null for a sheet
  // drawn as it is, or { id, ramp, keep } for hair and beards: the sheet's
  // colors other than `keep` are to be recolored to `ramp` (see shades()).
  // wearing, if given, is clothing put on over the character's own, as
  // { slot: sprite }: in each slot it names, that sprite is drawn in place of
  // what the character chose. It does not change the character.
  function sheets(character, wearing) {
    const c = clean(character);
    const list = [bodyTones[c.body][c.skin], headPath[c.skin], earPath[c.ears + '/' + c.skin], find(eyes, c.eyes).path]
      .filter(Boolean).map(path => ({ path, tint: null }));
    for (const key of WORN_ORDER) {
      if (wearing && worn[key] && canWear(wearing[key])) {
        list.push({ path: wearable[wearing[key]], tint: null });
        continue;
      }
      if (!c[key]) continue;
      if (styled[key]) {
        const style = find(styled[key], c[key]), color = find(colors, c[COLOR_OF[key]]);
        list.push({ path: style.path, tint: { id: color.id, ramp: color.ramp, keep: style.keep } });
      } else list.push({ path: find(worn[key], c[key]).path, tint: null });
    }
    return list;
  }

  // The same, as paths only
  function files(character, wearing) {
    return sheets(character, wearing).map(s => s.path);
  }

  // Every sheet any character can be made of
  function allFiles() {
    const set = {};
    for (const id in bodyTones) for (const tone in bodyTones[id]) set[bodyTones[id][tone]] = true;
    for (const k in headPath) set[headPath[k]] = true;
    for (const k in earPath) set[earPath[k]] = true;
    for (const e of eyes) set[e.path] = true;
    for (const key in styled) for (const o of styled[key]) set[o.path] = true;
    for (const key in worn) for (const o of worn[key]) set[o.path] = true;
    return Object.keys(set).sort();
  }

  return { slots: SLOTS, options, clean, starter, change, random, sheets, files, allFiles, canWear };
}

const CharGen = { create, cleanName, labelOf, shades, SLOTS, WORN_ORDER, NAME_MAX, DEFAULT_NAME, VERSION };

if (typeof module !== 'undefined' && module.exports) module.exports = CharGen;
else root.CharGen = CharGen;

})(typeof self !== 'undefined' ? self : this);
