// random.js — a small seeded random source so the world, the rings and every
// screenshot are the same every run for the same seed. Mulberry32: tiny, fast,
// good enough for terrain and weather.

export function createRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth 0..1 noise field: random grid values, bilinearly interpolated. */
export function createNoise(seed, gridSize) {
  const rand = createRandom(seed);
  const grid = [];
  for (let i = 0; i <= gridSize; i += 1) {
    grid.push([]);
    for (let j = 0; j <= gridSize; j += 1) grid[i].push(rand());
  }
  const smooth = (t) => t * t * (3 - 2 * t);
  return function noise(x, z) {
    const gx = Math.max(0, Math.min(gridSize - 0.001, x));
    const gz = Math.max(0, Math.min(gridSize - 0.001, z));
    const x0 = Math.floor(gx);
    const z0 = Math.floor(gz);
    const fx = smooth(gx - x0);
    const fz = smooth(gz - z0);
    const a = grid[x0][z0];
    const b = grid[x0 + 1][z0];
    const c = grid[x0][z0 + 1];
    const d = grid[x0 + 1][z0 + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
}
