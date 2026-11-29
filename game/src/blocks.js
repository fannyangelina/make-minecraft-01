(function (TTI) {
'use strict';

// Block registry: the ids, colours and hardness of every block, plus the rules for
// breaking and placing one. Holds no world state of its own apart from the set of
// crystal nodes still growing in the terrain.

const AIR = 0;
const GRASS = 1;
const DIRT = 2;
const STONE = 3;
const WOOD = 4;
const LEAVES = 5;
const CRYSTAL = 6;
const CLOUD = 7;
const WATER = 8;

/** Every block type, indexed by id. `top`/`side`/`bottom` are 0xRRGGBB face colours. */
const BLOCKS = [];

BLOCKS[AIR] = { id: AIR, name: 'Air', solid: false, hardness: 0, top: 0x000000, side: 0x000000, bottom: 0x000000 };
// Turf is green on both faces: the underside island grows it downward, so the ceiling
// of that island is a meadow seen from below.
BLOCKS[GRASS] = { id: GRASS, name: 'Turf', solid: true, hardness: 0.45, top: 0x6cbf46, side: 0x7c5a35, bottom: 0x58a83c };
BLOCKS[DIRT] = { id: DIRT, name: 'Loam', solid: true, hardness: 0.4, top: 0x7b5734, side: 0x74512f, bottom: 0x684827 };
BLOCKS[STONE] = { id: STONE, name: 'Slate', solid: true, hardness: 0.95, top: 0x929bad, side: 0x828b9c, bottom: 0x707a8b };
BLOCKS[WOOD] = { id: WOOD, name: 'Timber', solid: true, hardness: 0.7, top: 0xc9a273, side: 0x6f4b2c, bottom: 0xc9a273 };
BLOCKS[LEAVES] = { id: LEAVES, name: 'Fronds', solid: true, hardness: 0.25, top: 0x55b45c, side: 0x449d50, bottom: 0x377f43 };
BLOCKS[CRYSTAL] = { id: CRYSTAL, name: 'Sky-crystal', solid: true, hardness: 0.85, top: 0x9df3ff, side: 0x2fd2f2, bottom: 0x5ce4ff };
BLOCKS[CLOUD] = { id: CLOUD, name: 'Cloud', solid: true, hardness: 0.2, top: 0xf7fdff, side: 0xe4f3ff, bottom: 0xcee6f8 };
BLOCKS[WATER] = { id: WATER, name: 'Water', solid: false, hardness: 0, top: 0x48b4dd, side: 0x3399c6, bottom: 0x2b86b0 };

/** The seven blocks on the hotbar, in slot order. */
const HOTBAR = [GRASS, DIRT, STONE, WOOD, LEAVES, CRYSTAL, CLOUD];

/** Whether a block stops a body (water is swimmable, air is nothing). */
function isSolid(id) {
  return id !== AIR && id !== WATER;
}

/** Crystal nodes still in the ground: breaking one of these is what lights the gate. */
const crystalNodes = new Set();

const keyOf = (x, y, z) => `${x},${y},${z}`;

/**
 * Remove the block at a cell. Returns `{ id, crystal }`: the block removed (AIR when
 * there was nothing breakable) and whether it was a natural sky-crystal.
 */
function breakBlock(store, x, y, z) {
  const id = store.get(x, y, z);
  if (id === AIR || id === WATER) return { id: AIR, crystal: false };
  store.set(x, y, z, AIR);
  const crystal = id === CRYSTAL && crystalNodes.delete(keyOf(x, y, z));
  return { id, crystal };
}

/** Whether a body's axis-aligned box overlaps the unit cell at x,y,z. */
function boxHitsCell(box, x, y, z) {
  return box.maxX > x && box.minX < x + 1 && box.maxY > y && box.minY < y + 1 && box.maxZ > z && box.minZ < z + 1;
}

/**
 * Put a block in an empty cell, unless it would land inside `box` (the player's body).
 * Returns true when the block was placed.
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
  GRASS,
  DIRT,
  STONE,
  WOOD,
  LEAVES,
  CRYSTAL,
  CLOUD,
  WATER,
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
