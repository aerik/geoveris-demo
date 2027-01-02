/**
 * Geoveris location key (prototype).
 *
 * A tile of the game is a spot on the real Earth, so where a character stands
 * says where its player is. To keep that from being exact, the character is
 * shown shifted: a fixed way off from where the player really is, in a fixed
 * direction. The shift is added on the player's device to every position the
 * device measures, before anything else is done with it, so that neither
 * other players nor a server are ever given the real position.
 *
 * The shift comes from the player's location key, a short word or code kept
 * on the device. The same key gives the same shift on every device. So two
 * players who stand together and use the same key are shown together, and a
 * player may tell their key to someone beside them for that. It is not a
 * secret that protects much once told: whoever knows a player's key can work
 * out from the character where the player is, until the key is changed.
 *
 * Asked for by the user (2027-01-01). The user's first thought was the minute
 * of the hour as the direction and 100 tiles as the length; a key the player
 * can see and change replaced the minute, which anyone watching could know.
 *
 * What a shift cannot do: the character is still within the shift and the
 * leash of its player, and a character that follows a walking player still
 * draws the shape of the way walked.
 *
 * Portability: the shift uses only 32-bit integer math, so every device gets
 * the same whole tiles from the same key.
 *
 * Works as a plain browser script (global Mask) and with Node require().
 */
(function (root) {
'use strict';

const NODE = typeof module !== 'undefined' && module.exports;

const LEAST = 60;          // tiles; the shift is at least this long (a tile is about a meter)
const MOST = 150;          // tiles; and at most this long. With the length unknown as well as the
                           // direction, the player is somewhere in a ring, not on a circle.
const KEY_MAX = 12;        // letters and digits a key can have
const KEY_LENGTH = 5;      // letters and digits of a key made by chance
// What a key made by chance is made of: no 0, O, 1 or I, which are mistaken for each other when read out
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// A key as it is kept: capital letters and digits only, so that it can be
// told to someone without saying how it is written. "amber wolf" is AMBERWOLF.
function clean(text) {
  return String(text === null || text === undefined ? '' : text).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, KEY_MAX);
}

// Scramble a 32-bit number (the lowbias32 mix)
function mix(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

// The shift a key gives, in whole tiles: { x, y }, x east and y north,
// between LEAST and MOST long. Every spot of that ring is as likely as any
// other. No key, no shift.
function offsetOf(key) {
  const k = clean(key);
  if (!k) return { x: 0, y: 0 };
  let h = 0x811c9dc5;                       // FNV-1a over the key's letters
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 0x01000193) >>> 0;
  const span = 2 * MOST + 1;
  for (let n = 0; n < 64; n++) {            // spots of the square around the player, until one is in the ring
    h = mix(h + n);
    const x = h % span - MOST;
    h = mix(h);
    const y = h % span - MOST;
    const d2 = x * x + y * y;
    if (d2 >= LEAST * LEAST && d2 <= MOST * MOST) return { x, y };
  }
  return { x: MOST, y: 0 };                 // not reached in practice: two spots in three are in the ring
}

// A key made by chance. rand gives numbers from 0 up to 1, as Math.random does.
function random(rand) {
  let key = '';
  for (let i = 0; i < KEY_LENGTH; i++) key += ALPHABET.charAt(Math.floor(rand() * ALPHABET.length));
  return key;
}

const Mask = { LEAST, MOST, KEY_MAX, KEY_LENGTH, ALPHABET, clean, offsetOf, random };

if (NODE) module.exports = Mask;
else root.Mask = Mask;

})(typeof self !== 'undefined' ? self : this);
