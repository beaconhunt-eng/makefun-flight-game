// world.js — the valley the game flies over, built once from a seed and then
// only read: rolling hills, a river, patchwork fields, a forest, a town, and
// two strips — home at the origin and the far strip out east. heightAt() is
// the one function the flight model and the renderer both trust.

import { LOOK, WORLD } from './config.js';
import { createNoise, createRandom } from './random.js';

const CELL = WORLD.cell;
const HALF = WORLD.half;
const GRID = (HALF * 2) / CELL; // 40 cells across

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function smoothstep(a, b, t) {
  const x = clamp((t - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
}

export function createWorld(seed) {
  const rand = createRandom(seed);
  const hills = createNoise(seed, 8);
  const detail = createNoise(seed + 21, 24);
  const fields = createNoise(seed + 7, 6);
  const forestNoise = createNoise(seed + 13, 5);

  const homeStrip = { x: 0, z: 0, heading: 0, length: 520, width: 26, elevation: 8 };
  const farStrip = { x: 1400, z: -1700, heading: Math.PI / 2, length: 480, width: 26, elevation: 12 };

  // The river winds north to south, east of home.
  function riverX(z) {
    return 950 + 420 * Math.sin(z / 1100) + 120 * Math.sin(z / 340);
  }
  function riverDist(x, z) {
    return Math.abs(x - riverX(z));
  }

  function stripInfluence(x, z, strip) {
    const dx = x - strip.x;
    const dz = z - strip.z;
    const along = Math.abs(dx * Math.sin(strip.heading) + dz * -Math.cos(strip.heading));
    const across = Math.abs(dx * Math.cos(strip.heading) - dz * Math.sin(strip.heading));
    const inRect = along < strip.length / 2 + 160 && across < strip.width / 2 + 160;
    if (!inRect) return 0;
    const d = Math.max(along - strip.length / 2, across - strip.width / 2);
    return 1 - smoothstep(0, 160, Math.max(0, d));
  }

  function baseHeight(x, z) {
    const nx = (x + HALF) / (HALF * 2);
    const nz = (z + HALF) / (HALF * 2);
    let h = 14 + hills(nx * 8, nz * 8) * 40 + detail(nx * 24, nz * 24) * 8;
    // The ridge country rises toward the north and east edges.
    const edge = Math.max(Math.abs(x), Math.abs(z)) / HALF;
    h += smoothstep(0.62, 1, edge) * 110 * (0.5 + hills(nx * 8 + 3, nz * 8 + 3));
    // The river carves a channel.
    const rd = riverDist(x, z);
    if (rd < 130) h = h * smoothstep(40, 130, rd) + (WORLD.waterLevel - 2) * (1 - smoothstep(40, 130, rd));
    // The strips are graded flat.
    const home = stripInfluence(x, z, homeStrip);
    if (home > 0) h = h * (1 - home) + homeStrip.elevation * home;
    const far = stripInfluence(x, z, farStrip);
    if (far > 0) h = h * (1 - far) + farStrip.elevation * far;
    return h;
  }

  // Height grid, one vertex per cell corner.
  const heights = [];
  for (let j = 0; j <= GRID; j += 1) {
    heights.push([]);
    for (let i = 0; i <= GRID; i += 1) {
      heights[j].push(baseHeight(-HALF + i * CELL, -HALF + j * CELL));
    }
  }

  function heightAt(x, z) {
    const gx = clamp((x + HALF) / CELL, 0, GRID - 0.001);
    const gz = clamp((z + HALF) / CELL, 0, GRID - 0.001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const a = heights[j][i];
    const b = heights[j][i + 1];
    const c = heights[j + 1][i];
    const d = heights[j + 1][i + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }

  function onStrip(x, z, strip) {
    const dx = x - strip.x;
    const dz = z - strip.z;
    const along = dx * Math.sin(strip.heading) + dz * -Math.cos(strip.heading);
    const across = dx * Math.cos(strip.heading) - dz * Math.sin(strip.heading);
    return Math.abs(along) <= strip.length / 2 && Math.abs(across) <= strip.width / 2;
  }

  function runwayAt(x, z) {
    return onStrip(x, z, homeStrip) || onStrip(x, z, farStrip);
  }

  function stripAt(x, z) {
    if (onStrip(x, z, homeStrip)) return homeStrip;
    if (onStrip(x, z, farStrip)) return farStrip;
    return null;
  }

  // Land use per cell, for the renderer's ground colours.
  function cellKind(i, j) {
    const cx = -HALF + (i + 0.5) * CELL;
    const cz = -HALF + (j + 0.5) * CELL;
    const h = heights[j][i];
    if (h < WORLD.waterLevel) return 'water';
    if (runwayAt(cx, cz)) return 'runway';
    const townD = Math.hypot(cx - (farStrip.x + 260), cz - (farStrip.z + 120));
    if (townD < 380) return 'town';
    const fn = forestNoise((cx + HALF) / (HALF * 2) * 5, (cz + HALF) / (HALF * 2) * 5);
    if (fn > 0.64 && riverDist(cx, cz) > 120) return 'forest';
    return 'field';
  }

  const kinds = [];
  for (let j = 0; j < GRID; j += 1) {
    kinds.push([]);
    for (let i = 0; i < GRID; i += 1) kinds[j].push(cellKind(i, j));
  }

  function cellColor(i, j) {
    const kind = kinds[j][i];
    if (kind === 'water') return LOOK.water;
    if (kind === 'runway') return LOOK.runway;
    if (kind === 'town') return LOOK.town;
    if (kind === 'forest') return LOOK.forest;
    const cx = -HALF + (i + 0.5) * CELL;
    const cz = -HALF + (j + 0.5) * CELL;
    const fn = fields((cx + HALF) / (HALF * 2) * 6, (cz + HALF) / (HALF * 2) * 6);
    return LOOK.fieldPalette[Math.floor(fn * LOOK.fieldPalette.length) % LOOK.fieldPalette.length];
  }

  // Trees in the forest cells, a few per cell.
  const trees = [];
  for (let j = 0; j < GRID; j += 1) {
    for (let i = 0; i < GRID; i += 1) {
      if (kinds[j][i] !== 'forest') continue;
      const count = 2 + Math.floor(rand() * 3);
      for (let k = 0; k < count; k += 1) {
        const x = -HALF + (i + rand()) * CELL;
        const z = -HALF + (j + rand()) * CELL;
        trees.push({ x, z, h: 9 + rand() * 7 });
      }
    }
  }

  // The town's blocks, kept out of the far strip's approach.
  const buildings = [];
  for (let n = 0; n < 42; n += 1) {
    const x = farStrip.x + 120 + rand() * 480;
    const z = farStrip.z + 40 + rand() * 320;
    if (runwayAt(x, z)) continue;
    buildings.push({ x, z, w: 18 + rand() * 22, d: 14 + rand() * 18, h: 8 + rand() * 16 });
  }

  // Clouds drift with the wind, high above the valley.
  const clouds = [];
  for (let n = 0; n < 16; n += 1) {
    clouds.push({
      x: -HALF + rand() * HALF * 2,
      y: 260 + rand() * 180,
      z: -HALF + rand() * HALF * 2,
      s: 90 + rand() * 160,
      drift: 1 + rand() * 2,
    });
  }

  // A dirt road joins the two strips.
  const road = [
    { x: 0, z: 320 },
    { x: 320, z: -420 },
    { x: 700, z: -900 },
    { x: 1050, z: -1350 },
    { x: 1400, z: -1420 },
  ];

  return {
    heights,
    kinds,
    cellColor,
    heightAt,
    runwayAt,
    stripAt,
    homeStrip,
    farStrip,
    trees,
    buildings,
    clouds,
    road,
    riverX,
    gridSize: GRID,
  };
}
