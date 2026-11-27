// TAILWIND — a bush-pilot courier flight game.
// config.js — every tunable number in one place: flight feel, world size,
// missions, scoring and the look. Nothing here is a secret; the fun lives here.

export const STEP = 1 / 60;
export const BEST_KEY = 'tailwind-best-v1';

// World: metres, x east, z south, y up. Home strip at the origin, runway along -z.
export const WORLD = {
  half: 3000,
  cell: 75,
  waterLevel: 2.5,
  fogNear: 700,
  fogFar: 2200,
  viewDistance: 2400,
};

// The aircraft: a single-engine bush plane, "Kestrel", built for short strips.
export const PLANE = {
  maxThrust: 34, // m/s^2 of acceleration at full throttle
  dragK: 0.0062, // quadratic drag, 1/m
  flapDrag: 0.0045,
  gearDrag: 0.0022,
  liftK: 0.055, // how hard speed turns into climb
  stallSpeed: 24, // m/s — below this the wing quits and the nose drops
  cruiseSpeed: 52,
  maxSpeed: 82, // Vne: faster and the airframe takes damage
  minSpeed: 0,
  rollRate: 1.9, // rad/s at full deflection
  pitchRate: 1.1,
  pitchAuthority: 0.55, // control left at stall speed
  fuelCapacity: 100,
  burnCruise: 0.24, // fuel per second at cruise throttle
  burnFull: 0.62,
  damageHardLanding: 14, // per m/s of vertical speed past the limit
  hardLandingVs: 3.2,
  gearUpPenalty: 26, // landing with the gear up
};

export const MISSIONS = [
  {
    id: 'rings',
    name: 'Ring Rally',
    short: 'RINGS',
    briefing: 'Eight rings over the valley. Thread them all before the clock runs out. Smooth flying pays: every ring is 100 points, and the clock hands back what you do not spend.',
    timeLimit: 150,
    ringCount: 8,
    ringReward: 100,
    wind: 3,
    gusts: 2,
  },
  {
    id: 'courier',
    name: 'Courier Run',
    short: 'COURIER',
    briefing: 'A parcel for the far strip, 2.4 km out. Take off from home, watch your fuel, and set her down gentle — a smooth landing is worth as much as the delivery.',
    timeLimit: 360,
    deliveryReward: 500,
    wind: 5,
    gusts: 3,
  },
  {
    id: 'canyon',
    name: 'Canyon Run',
    short: 'CANYON',
    briefing: 'Ten rings through the ridge country, with a crosswind that gusts and bites. Low and fast wins, but the rock does not forgive.',
    timeLimit: 180,
    ringCount: 10,
    ringReward: 100,
    wind: 8,
    gusts: 6,
  },
];

export const SCORE = {
  ring: 100,
  delivery: 500,
  landingMax: 300,
  timeBonusPerSecond: 2,
};

// Look: one palette for sky, ground and metal, so the whole game reads as one place.
export const LOOK = {
  skyTop: '#2f6fb2',
  skyMid: '#7fb2dd',
  skyLow: '#cfe6f2',
  haze: '#d7e8f0',
  sun: '#fff3c4',
  fieldPalette: ['#7fae56', '#8fbf5f', '#6d9c48', '#a8a35a', '#b5a05e', '#c2a878', '#5d8a44'],
  forest: '#3e6b34',
  water: '#4d8fb5',
  waterLight: '#7fb8d4',
  town: '#8a8d90',
  road: '#5a5148',
  runway: '#3c4046',
  runwayMark: '#e8e8e0',
  grass: '#79a854',
};
