/**
 * Geoveris travel record (prototype).
 *
 * Remembers which ground the player's character has been near, so that a map
 * can show it. The world is cut into squares of CELL tiles, and each square is
 * either seen or not. Squares are kept in regions of REGION by REGION squares,
 * one bit per square, so that a region can be saved as one short piece of text.
 *
 * This file has no drawing code and does not touch storage. The page calls
 * see() as the character moves, saves the regions that see() says changed,
 * and loads them again at the start.
 *
 * Coordinates: tiles as in worldgen.js, x grows east, y grows north.
 * Square (cx, cy) covers tiles cx * CELL to cx * CELL + CELL - 1, and the same
 * in y. Region (rx, ry) covers squares rx * REGION to rx * REGION + REGION - 1.
 * A region is named 'rx,ry'.
 *
 * Works as a plain browser script (global Travel) and with Node require().
 */
(function (root) {
'use strict';

const CELL = 8;            // tiles along each side of a square of ground, which is either seen or not
const REGION = 64;         // squares along each side of a region
const SPAN = CELL * REGION;    // tiles along each side of a region
const SIGHT = 12;          // tiles; a square whose middle is this near the character has been seen
const BYTES = REGION * REGION / 8;   // a region's bits, 8 to a byte
const NAME = /^-?\d+,-?\d+$/;        // what a region's name looks like

function create() {
  const regions = new Map();   // region name -> Uint8Array(BYTES); only regions with something seen

  // Where square (cx, cy) is kept: its region's name, and its byte and bit there
  function place(cx, cy) {
    const rx = Math.floor(cx / REGION), ry = Math.floor(cy / REGION);
    const i = (cy - ry * REGION) * REGION + (cx - rx * REGION);
    return { name: rx + ',' + ry, byte: i >> 3, bit: 1 << (i & 7) };
  }

  // True if square (cx, cy) has been seen
  function seen(cx, cy) {
    const p = place(cx, cy);
    const bits = regions.get(p.name);
    return !!bits && (bits[p.byte] & p.bit) !== 0;
  }

  // The character is at tile position (x, y): every square whose middle is
  // within SIGHT of it has now been seen. Returns the names of the regions
  // this changed, which is none at all most of the time.
  function see(x, y) {
    const changed = [];
    const half = CELL / 2;
    const cx0 = Math.floor((x - SIGHT) / CELL), cx1 = Math.floor((x + SIGHT) / CELL);
    const cy0 = Math.floor((y - SIGHT) / CELL), cy1 = Math.floor((y + SIGHT) / CELL);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const dx = cx * CELL + half - x, dy = cy * CELL + half - y;
        if (dx * dx + dy * dy > SIGHT * SIGHT) continue;
        const p = place(cx, cy);
        let bits = regions.get(p.name);
        if (bits && (bits[p.byte] & p.bit)) continue;
        if (!bits) {
          bits = new Uint8Array(BYTES);
          regions.set(p.name, bits);
        }
        bits[p.byte] |= p.bit;
        if (changed.indexOf(p.name) < 0) changed.push(p.name);
      }
    }
    return changed;
  }

  // True if anything in region (rx, ry) has been seen
  function has(rx, ry) {
    return regions.has(rx + ',' + ry);
  }

  // A region as text, for saving, or null if nothing in it has been seen
  function encode(name) {
    const bits = regions.get(name);
    if (!bits) return null;
    let text = '';
    for (let i = 0; i < bits.length; i++) text += String.fromCharCode(bits[i]);
    return btoa(text);
  }

  // Take in a region as encode() gave it. What is already seen there stays
  // seen. Returns false, and changes nothing, if the name or the text is not
  // what encode() would have made.
  function decode(name, text) {
    if (typeof name !== 'string' || !NAME.test(name) || typeof text !== 'string') return false;
    let raw;
    try {
      raw = atob(text);
    } catch (e) {
      return false;
    }
    if (raw.length !== BYTES) return false;
    let bits = regions.get(name);
    let any = !!bits;
    if (!bits) bits = new Uint8Array(BYTES);
    for (let i = 0; i < BYTES; i++) {
      const b = raw.charCodeAt(i);
      if (b) any = true;
      bits[i] |= b;
    }
    if (any) regions.set(name, bits);
    return true;
  }

  // How many squares have been seen
  function count() {
    let n = 0;
    for (const bits of regions.values())
      for (let i = 0; i < bits.length; i++)
        for (let b = bits[i]; b; b &= b - 1) n++;
    return n;
  }

  return { see, seen, has, encode, decode, count, names: () => [...regions.keys()] };
}

const Travel = { create, CELL, REGION, SPAN, SIGHT };

if (typeof module !== 'undefined' && module.exports) module.exports = Travel;
else root.Travel = Travel;

})(typeof self !== 'undefined' ? self : this);
