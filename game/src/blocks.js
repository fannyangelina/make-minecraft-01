(function (TTI) {
'use strict';

// Block types, and the two rules the player has for changing them.
//
// Each entry carries the three face colours the mesher bakes into its vertices and the
// hardness that sets how long a pick takes. The registry lives here so the terrain code
// can ask for a block by name and the HUD can paint a swatch from the same numbers.
//
// The generator also records which sky-crystal cells it grew (rather than ones the player
// placed) in `crystalNodes`; breaking one of those is what charges the gate.

const AIR = 0;
const TURF = 1;
const LOAM = 2;
const SLATE = 3;
const TIMBER = 4;
const FRONDS = 5;
const SKYCRYSTAL = 6;
const CLOUD = 7;
const WATER = 8;

/** Palette entries indexed by block id. `top`, `side` and `bottom` are 0xRRGGBB. */
const BLOCKS = [];

BLOCKS[AIR] = { id: AIR, name: 'Air', solid: false, hardness: 0, top: 0x000000, side: 0x000000, bottom: 0x000000 };

// Turf is green on both its outer faces: the hanging island grows its meadow downward,
// so the ceiling reads as grass when you look up at it from the flip band.
BLOCKS[TURF] = { id: TURF, name: 'Turf', solid: true, hardness: 0.45, top: 0x6cbf46, side: 0x7c5a35, bottom: 0x58a83c };
BLOCKS[LOAM] = { id: LOAM, name: 'Loam', solid: true, hardness: 0.4, top: 0x7b5734, side: 0x74512f, bottom: 0x684827 };
BLOCKS[SLATE] = { id: SLATE, name: 'Slate', solid: true, hardness: 0.95, top: 0x929bad, side: 0x828b9c, bottom: 0x707a8b };
BLOCKS[TIMBER] = { id: TIMBER, name: 'Timber', solid: true, hardness: 0.7, top: 0xc9a273, side: 0x6f4b2c, bottom: 0xc9a273 };
BLOCKS[FRONDS] = { id: FRONDS, name: 'Fronds', solid: true, hardness: 0.25, top: 0x55b45c, side: 0x449d50, bottom: 0x377f43 };
BLOCKS[SKYCRYSTAL] = { id: SKYCRYSTAL, name: 'Sky-crystal', solid: true, hardness: 0.85, top: 0x9df3ff, side: 0x2fd2f2, bottom: 0x5ce4ff };
BLOCKS[CLOUD] = { id: CLOUD, name: 'Cloud', solid: true, hardness: 0.2, top: 0xf7fdff, side: 0xe4f3ff, bottom: 0xcee6f8 };
BLOCKS[WATER] = { id: WATER, name: 'Water', solid: false, hardness: 0, top: 0x48b4dd, side: 0x3399c6, bottom: 0x2b86b0 };

/** The seven buildable blocks, in hotbar slot order. */
const HOTBAR = [TURF, LOAM, SLATE, TIMBER, FRONDS, SKYCRYSTAL, CLOUD];

/** Anything that stops a body. Water can be waded through and air is empty. */
function isSolid(id) {
  return id !== AIR && id !== WATER;
}

/** Sky-crystal cells grown by the generator and not yet mined. */
const crystalNodes = new Set();

const keyOf = (x, y, z) => `${x},${y},${z}`;

/**
 * Remove one cell. Returns `{ id, crystal }` where `id` is the block that was there
 * (AIR if there was nothing to take) and `crystal` says whether that block was a
 * generator-grown sky-crystal.
 */
function breakBlock(store, x, y, z) {
  const id = store.get(x, y, z);
  if (id === AIR || id === WATER) return { id: AIR, crystal: false };
  store.set(x, y, z, AIR);
  const crystal = id === SKYCRYSTAL && crystalNodes.delete(keyOf(x, y, z));
  return { id, crystal };
}

/** Whether a body's axis-aligned box overlaps the unit cell at x,y,z. */
function boxHitsCell(box, x, y, z) {
  return (
    box.maxX > x && box.minX < x + 1 &&
    box.maxY > y && box.minY < y + 1 &&
    box.maxZ > z && box.minZ < z + 1
  );
}

/**
 * Put a block into an empty or water-filled cell, unless it would end up inside `box`
 * (the player's own body). Returns true when the block was placed.
 */
function placeBlock(store, x, y, z, id, box) {
  if (id === AIR || !store.inBounds(x, y, z)) return false;
  const current = store.get(x, y, z);
  if (current !== AIR && current !== WATER) return false;
  if (box && boxHitsCell(box, x, y, z)) return false;
  store.set(x, y, z, id);
  return true;
}

Object.assign(TTI, {
  AIR,
  TURF,
  LOAM,
  SLATE,
  TIMBER,
  FRONDS,
  SKYCRYSTAL,
  CLOUD,
  WATER,
  // short aliases, so the rest of the game can talk about familiar materials
  GRASS: TURF,
  DIRT: LOAM,
  STONE: SLATE,
  WOOD: TIMBER,
  LEAVES: FRONDS,
  CRYSTAL: SKYCRYSTAL,
  BLOCKS,
  HOTBAR,
  isSolid,
  crystalNodes,
  keyOf,
  breakBlock,
  boxHitsCell,
  placeBlock,
});
})(window.TTI = window.TTI || {});
