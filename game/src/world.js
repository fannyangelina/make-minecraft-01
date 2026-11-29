(function (TTI) {
'use strict';

const {
  AIR, TURF, LOAM, SLATE, TIMBER, FRONDS, SKYCRYSTAL, CLOUD, WATER,
  keyOf, crystalNodes,
} = TTI;

// The voxel world.
//
// Both isles live in one flat byte grid. The apex island sits below the flip band: turf,
// loam and slate, a shallow lake and timber. The underside island hangs above it, its
// meadow facing down and crystal gardens growing out of its ceiling. Everything is grown
// from a seed, so a new run is a new pair of isles but the same world twice for a seed.
// This file also owns cell queries and the ray that finds the block under the crosshair.

// Grid extents: x and z run -32..31, y runs -28..41.
const X0 = -32;
const Z0 = -32;
const Y0 = -28;
const SX = 64;
const SZ = 64;
const SY = 70;
const X1 = X0 + SX;
const Y1 = Y0 + SY;
const Z1 = Z0 + SZ;

const cells = new Uint8Array(SX * SY * SZ);
const TAU = Math.PI * 2;
const indexOf = (x, y, z) => ((y - Y0) * SZ + (z - Z0)) * SX + (x - X0);

/** Where the Sky Gate stands on the apex island. */
const GATE = { x: 0, z: -13, y: 1 };

/** The plateau the player starts on; its y is filled in once the terrain is grown. */
const SPAWN = { x: 4, z: 8, y: 1 };

/** The lake's still surface. Water is only ever laid below this height. */
const WATER_LEVEL = -3;

function inBounds(x, y, z) {
  return x >= X0 && x < X1 && y >= Y0 && y < Y1 && z >= Z0 && z < Z1;
}

function getBlock(x, y, z) {
  if (!inBounds(x, y, z)) return AIR;
  return cells[indexOf(x, y, z)];
}

function setBlock(x, y, z, id) {
  if (!inBounds(x, y, z)) return;
  cells[indexOf(x, y, z)] = id;
}

/** The tiny read/write surface blocks.js uses for its break and place rules. */
const world = { get: getBlock, set: setBlock, inBounds };

/** The highest solid cell in a column at or below `from`. */
function topSolidY(x, z, from = Y1 - 1) {
  for (let y = from; y >= Y0; y--) {
    const id = getBlock(x, y, z);
    if (id !== AIR && id !== WATER) return y;
  }
  return null;
}

/** The lowest solid cell in a column at or above `from`. */
function bottomSolidY(x, z, from = Y0) {
  for (let y = from; y < Y1; y++) {
    const id = getBlock(x, y, z);
    if (id !== AIR && id !== WATER) return y;
  }
  return null;
}

/** Terrain only: turf, loam, slate or crystal — never a trunk, a frond or a cloud. */
const isTerrain = (id) => id === TURF || id === LOAM || id === SLATE || id === SKYCRYSTAL;

/** The walkable surface of the apex island: its highest terrain cell below the band. */
function surfaceY(x, z) {
  for (let y = 9; y >= Y0; y--) {
    if (isTerrain(getBlock(x, y, z))) return y;
  }
  return null;
}

/** The walkable ceiling of the underside island: its lowest terrain cell above the band. */
function ceilingY(x, z) {
  for (let y = 9; y < Y1; y++) {
    if (isTerrain(getBlock(x, y, z))) return y;
  }
  return null;
}

// ---------------------------------------------------------------- noise

function hash(x, y, z, seed) {
  let h =
    Math.imul(x | 0, 374761393) +
    Math.imul(y | 0, 668265263) +
    Math.imul(z | 0, 1274126177) +
    Math.imul(seed | 0, 2654435761);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const fade = (t) => t * t * (3 - 2 * t);

function noise2(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const a = hash(ix, iy, 0, seed);
  const b = hash(ix + 1, iy, 0, seed);
  const c = hash(ix, iy + 1, 0, seed);
  const d = hash(ix + 1, iy + 1, 0, seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function noise3(x, y, z, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);
  const at = (dx, dy, dz) => hash(ix + dx, iy + dy, iz + dz, seed);
  const x00 = at(0, 0, 0) + (at(1, 0, 0) - at(0, 0, 0)) * fx;
  const x10 = at(0, 1, 0) + (at(1, 1, 0) - at(0, 1, 0)) * fx;
  const x01 = at(0, 0, 1) + (at(1, 0, 1) - at(0, 0, 1)) * fx;
  const x11 = at(0, 1, 1) + (at(1, 1, 1) - at(0, 1, 1)) * fx;
  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

/** A tiny seeded PRNG, for scattering trees and crystal gardens. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- the apex island

const LAKE = { x: -8, z: 6, r: 7 };

/**
 * The apex island: a ragged turf disc over loam and slate, a shallow lake carved into
 * one side, a flat plateau for the gate, and caves through the deep stone.
 */
function genTop(seed) {
  for (let x = X0; x < X1; x++) {
    for (let z = Z0; z < Z1; z++) {
      const cx = x + 0.5;
      const cz = z + 0.5;
      const radius =
        23 +
        5 * noise2(cx * 0.055, cz * 0.055, seed + 1) +
        2.5 * noise2(cx * 0.14, cz * 0.14, seed + 2);
      const t = 1 - Math.hypot(cx, cz) / radius;
      if (t <= 0) continue;

      // The walking surface stays at y 0 or 1: low enough that a jump from it can never
      // reach the band. Flipping is always a choice (a leap stone, a built tower, a leap
      // from the rim), never something a careless jump does for you.
      let h =
        -1 +
        Math.round(
          0.85 * noise2(cx * 0.085, cz * 0.085, seed + 3) +
          0.55 * noise2(cx * 0.19, cz * 0.19, seed + 4)
        );
      h = Math.min(h, -1 + Math.floor(t * 3));

      // A flat square for the gate.
      const nearGate = Math.abs(cx - GATE.x) <= 5 && Math.abs(cz - GATE.z) <= 5;
      if (nearGate) h = -1;

      // The lake basin, blended in so its lip is not a cliff.
      const lakeT = 1 - Math.hypot(cx - LAKE.x, cz - LAKE.z) / LAKE.r;
      if (lakeT > 0 && t > 0.3) {
        const f = Math.min(1, lakeT * 2.4);
        h = Math.round(-5 * f + h * (1 - f));
      }

      const depth = Math.floor(2 + 12 * Math.pow(t, 0.8) + 3 * noise2(cx * 0.115, cz * 0.115, seed + 5));
      const bottom = h - depth;

      for (let y = bottom; y <= h; y++) {
        let id = SLATE;
        if (y === h) id = h <= -2 ? LOAM : TURF;
        else if (y > h - 4) id = LOAM;

        if (id === SLATE && y < h - 4 && y > bottom + 1) {
          const n = noise3(cx * 0.105, y * 0.16, cz * 0.105, seed + 6);
          if (n > 0.6) continue; // carved cave
          if (n > 0.575 && hash(x, y, z, seed + 61) > 0.45) {
            setBlock(x, y, z, SKYCRYSTAL);
            crystalNodes.add(keyOf(x, y, z));
            continue;
          }
        }
        setBlock(x, y, z, id);
      }

      // Water only inside the carved basin, and only where the floor is below the lake's
      // surface. Columns whose ground is level with the water get no water on top, so
      // the lake reads as a hollow instead of teal patches lying on flat turf.
      if (lakeT > 0.12 && h < WATER_LEVEL) {
        for (let y = h + 1; y <= WATER_LEVEL; y++) setBlock(x, y, z, WATER);
      }
    }
  }
}

// ---------------------------------------------------------------- the underside island

const UNDERSIDE = { x: 8, z: -2, r: 15 };

/** The hanging island: a meadow ceiling at y 12, its bulk above, crystal in its rim. */
function genUnderside(seed) {
  for (let x = X0; x < X1; x++) {
    for (let z = Z0; z < Z1; z++) {
      const cx = x + 0.5;
      const cz = z + 0.5;
      const radius =
        UNDERSIDE.r +
        3.5 * noise2(cx * 0.07, cz * 0.07, seed + 1) +
        1.8 * noise2(cx * 0.18, cz * 0.18, seed + 2);
      const t = 1 - Math.hypot(cx - UNDERSIDE.x, cz - UNDERSIDE.z) / radius;
      if (t <= 0) continue;

      // A flat walkable ceiling at y 12 across the island. Standing on it puts the
      // player's head just under the band, and a jump always carries them into it.
      const face = 12;
      const depth = Math.floor(3 + 8 * Math.pow(t, 0.9) + 1.5 * noise2(cx * 0.1, cz * 0.1, seed + 4));

      for (let y = face; y <= face + depth; y++) {
        let id = y === face ? TURF : y <= face + 3 ? LOAM : SLATE;

        if (id === SLATE && y > face + 4) {
          const n = noise3(cx * 0.1, y * 0.15, cz * 0.1, seed + 5);
          if (n > 0.57) continue;
          if (n > 0.55 && hash(x, y, z, seed + 8) > 0.5) {
            setBlock(x, y, z, SKYCRYSTAL);
            crystalNodes.add(keyOf(x, y, z));
            continue;
          }
        }

        // A glittering skin of crystal around the island's rim.
        if (id === SLATE && t < 0.3 && hash(x, y, z, seed + 7) > 0.93) {
          setBlock(x, y, z, SKYCRYSTAL);
          crystalNodes.add(keyOf(x, y, z));
          continue;
        }

        setBlock(x, y, z, id);
      }
    }
  }
}

/** 2x2 crystal gardens embedded in the walkable ceiling. */
function plantUndersideCrystals(seed) {
  const rng = mulberry32(seed);
  let made = 0;
  for (let tries = 0; tries < 900 && made < 14; tries++) {
    const a = rng() * TAU;
    const r = 3 + rng() * (UNDERSIDE.r - 2);
    const x = Math.round(UNDERSIDE.x + Math.cos(a) * r);
    const z = Math.round(UNDERSIDE.z + Math.sin(a) * r);
    const y = ceilingY(x, z);
    if (y === null || y !== 12 || getBlock(x, y, z) !== TURF) continue;
    let grew = 0;
    for (let dx = 0; dx < 2; dx++) {
      for (let dz = 0; dz < 2; dz++) {
        const bx = x + dx;
        const bz = z + dz;
        if (getBlock(bx, y, bz) !== TURF) continue;
        setBlock(bx, y, bz, SKYCRYSTAL);
        crystalNodes.add(keyOf(bx, y, bz));
        grew++;
      }
    }
    if (grew > 0) made++;
  }
}

/** Grow a trunk and a loose crown, either up (`dir` +1) or down (`dir` -1). */
function growTree(x, baseY, z, dir, rng, seed) {
  const height = 4 + Math.floor(rng() * 3);
  for (let i = 0; i < height; i++) {
    if (getBlock(x, baseY + dir * i, z) === AIR) setBlock(x, baseY + dir * i, z, TIMBER);
  }
  const crown = baseY + dir * height;
  for (let dy = -2; dy <= 1; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        if (dx * dx + dz * dz + dy * dy * 1.4 > 5.4) continue;
        if (hash(dx, dy, dz, seed) < 0.12) continue;
        const bx = x + dx;
        const by = crown + dir * dy;
        const bz = z + dz;
        if (getBlock(bx, by, bz) === AIR) setBlock(bx, by, bz, FRONDS);
      }
    }
  }
}

function plantTrees(seed) {
  const rng = mulberry32(seed);
  let made = 0;
  for (let tries = 0; tries < 400 && made < 24; tries++) {
    const a = rng() * TAU;
    const r = 5 + rng() * 16;
    const x = Math.floor(Math.cos(a) * r);
    const z = Math.floor(Math.sin(a) * r);
    if (Math.abs(x - GATE.x) < 6 && Math.abs(z - GATE.z) < 6) continue;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 3) continue;
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 7) continue;
    const sy = surfaceY(x, z);
    if (sy === null || sy > 3 || getBlock(x, sy, z) !== TURF) continue;
    growTree(x, sy + 1, z, 1, rng, seed + made);
    made++;
  }
}

/**
 * Two-block stone outcrops under the hanging island: a deliberate place to jump from, so
 * a flip is always one step away without the player having to stack blocks first.
 */
function buildLeapStones(seed) {
  const rng = mulberry32(seed);
  const spots = [
    [9, -2],
    [4, 2],
    [14, 3],
    [3, 9],
    [13, 10],
    [12, -8],
  ];
  for (const [sx, sz] of spots) {
    const x = sx + Math.round((rng() - 0.5) * 2);
    const z = sz + Math.round((rng() - 0.5) * 2);
    const base = surfaceY(x, z);
    // Only build where the underside island hangs overhead; anywhere else the jump would
    // throw the player into open sky and cost a heart.
    if (base === null || base < -1 || ceilingY(x, z) === null) continue;
    const cap = base + 2;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const ground = surfaceY(x + dx, z + dz);
        if (ground === null || ground > cap) continue;
        const plus = Math.abs(dx) + Math.abs(dz) <= 1;
        for (let y = ground + 1; y <= cap; y++) {
          if (y === cap && !plus) continue;
          setBlock(x + dx, y, z + dz, y === cap ? SLATE : LOAM);
        }
      }
    }
  }
}

/** The arch on the plateau: two slate legs, a crystal keystone and crystal plinths. */
function buildGate() {
  const { x: gx, z: gz } = GATE;

  for (let dx = -4; dx <= 4; dx++) {
    for (let dz = -1; dz <= 1; dz++) setBlock(gx + dx, 0, gz + dz, SLATE);
  }
  for (let dy = 1; dy <= 5; dy++) {
    setBlock(gx - 3, dy, gz, SLATE);
    setBlock(gx + 3, dy, gz, SLATE);
  }
  for (let dx = -3; dx <= 3; dx++) {
    setBlock(gx + dx, 6, gz, Math.abs(dx) <= 1 ? SKYCRYSTAL : SLATE);
  }
  for (const sx of [-5, 5]) {
    setBlock(gx + sx, 1, gz, SLATE);
    setBlock(gx + sx, 2, gz, SKYCRYSTAL);
  }
}

/** Four scruffy cloud shelves out past the isles, for depth in the sky. */
function scatterClouds(seed) {
  const patches = [
    [-27, 28, -25],
    [25, 29, 26],
    [-25, 27, 26],
    [27, 30, -12],
  ];
  for (let p = 0; p < patches.length; p++) {
    const [px, py, pz] = patches[p];
    const rng = mulberry32(seed + p * 31);
    const w = 3 + Math.floor(rng() * 3);
    const d = 2 + Math.floor(rng() * 3);
    for (let dx = -w; dx <= w; dx++) {
      for (let dz = -d; dz <= d; dz++) {
        if (rng() < 0.28) continue;
        const height = rng() < 0.3 ? 1 : 0;
        for (let dy = 0; dy <= height; dy++) {
          if (getBlock(px + dx, py + dy, pz + dz) === AIR) {
            setBlock(px + dx, py + dy, pz + dz, CLOUD);
          }
        }
      }
    }
  }
}

/** Fill the grid with a fresh pair of isles and put the spawn point on solid ground. */
function generate(seed = 12) {
  cells.fill(AIR);
  crystalNodes.clear();
  const s = (seed | 0) * 1013;

  genTop(s);
  genUnderside(s + 77);
  plantUndersideCrystals(s + 331);
  buildLeapStones(s + 402);
  buildGate();
  scatterClouds(s + 511);
  plantTrees(s + 900);

  const ground = surfaceY(SPAWN.x, SPAWN.z);
  SPAWN.y = (ground === null ? 0 : ground + 1) + 0.02;
}

// ---------------------------------------------------------------- picking

/**
 * Walk the grid from `origin` along `dir` and return the first solid cell, plus the
 * face normal crossed to reach it, within `maxDist`. Water is seen through.
 */
function raycast(ox, oy, oz, dx, dy, dz, maxDist = 6) {
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;

  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);

  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;

  const invX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const invY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const invZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX = dx !== 0 ? (dx > 0 ? x + 1 - ox : ox - x) * invX : Infinity;
  let tMaxY = dy !== 0 ? (dy > 0 ? y + 1 - oy : oy - y) * invY : Infinity;
  let tMaxZ = dz !== 0 ? (dz > 0 ? z + 1 - oz : oz - z) * invZ : Infinity;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let t = 0;

  for (let guard = 0; guard < 256; guard++) {
    const id = getBlock(x, y, z);
    if (id !== AIR && id !== WATER) return { x, y, z, nx, ny, nz, id, distance: t };

    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      t = tMaxX;
      tMaxX += invX;
      nx = -stepX;
      ny = 0;
      nz = 0;
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      t = tMaxY;
      tMaxY += invY;
      nx = 0;
      ny = -stepY;
      nz = 0;
    } else {
      z += stepZ;
      t = tMaxZ;
      tMaxZ += invZ;
      nx = 0;
      ny = 0;
      nz = -stepZ;
    }

    if (t > maxDist) return null;
  }
  return null;
}

Object.assign(TTI, {
  X0,
  Z0,
  Y0,
  SX,
  SZ,
  SY,
  X1,
  Y1,
  Z1,
  GATE,
  SPAWN,
  WATER_LEVEL,
  inBounds,
  getBlock,
  setBlock,
  world,
  topSolidY,
  bottomSolidY,
  surfaceY,
  ceilingY,
  generate,
  raycast,
});
})(window.TTI = window.TTI || {});
