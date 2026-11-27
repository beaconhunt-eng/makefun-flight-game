// missions.js — the three sorties. Each one is a different job for the same
// valley: rings against the clock, a parcel for the far strip, and rings
// through the ridge country with a crosswind. Rings are placed over the
// terrain with room to spare; the score pays for rings, for the delivery, for
// a gentle landing, and for time left on the clock.

import { MISSIONS, SCORE } from './config.js';
import { EVENT_CRASH, EVENT_LANDED, EVENT_STOPPED, EVENT_TOUCHDOWN } from './flight.js';

export const MISSION_RING = 1;
export const MISSION_DONE = 2;
export const MISSION_FAILED = 4;

const RING_RADIUS = 20;

function ringCourse(world, count, area) {
  // A loop over the valley: out along the river, around the far end, home.
  const base = [
    [0, 110, -450], [380, 130, -950], [820, 150, -1150], [720, 170, -1750],
    [120, 145, -1950], [-520, 125, -1450], [-720, 105, -750], [-80, 95, -260],
    [420, 160, -2050], [1250, 190, -2300], [1980, 210, -1900], [2250, 185, -1200],
  ];
  const picks = area === 'canyon' ? base.slice(8).concat(base.slice(0, 2)) : base.slice(0, 8);
  const rings = [];
  for (let i = 0; i < count; i += 1) {
    const p = picks[i % picks.length];
    const y = Math.max(p[1], world.heightAt(p[0], p[2]) + 60);
    rings.push({ x: p[0], y, z: p[2], r: RING_RADIUS, passed: false });
  }
  // Each ring faces the next one, so it reads as a gate on the course.
  for (let i = 0; i < rings.length; i += 1) {
    const next = rings[(i + 1) % rings.length];
    const dx = next.x - rings[i].x;
    const dz = next.z - rings[i].z;
    rings[i].heading = Math.atan2(dx, -dz);
  }
  return rings;
}

export function createMission(defId, world) {
  const def = MISSIONS.find((m) => m.id === defId) ?? MISSIONS[0];
  const area = defId === 'canyon' ? 'canyon' : 'valley';
  const rings = def.ringCount ? ringCourse(world, def.ringCount, area) : [];
  const state = {
    def,
    rings,
    nextRing: 0,
    ringsPassed: 0,
    timeLeft: def.timeLimit,
    elapsed: 0,
    score: 0,
    status: 'brief',
    reason: '',
    landing: null,
    delivered: false,
    started: false,
  };

  function startPosition() {
    if (defId === 'courier') {
      const s = world.homeStrip;
      return { x: s.x, y: s.elevation + 1.2, z: s.z + 180, heading: 0 };
    }
    // Ring sorties start in the air, on the run-in to the first ring.
    const first = rings[0];
    const heading = Math.atan2(first.x - 0, -(first.z - 320));
    return { x: 0, y: first.y + 25, z: 320, heading };
  }

  function start() {
    state.status = 'flying';
    state.started = true;
    state.timeLeft = def.timeLimit;
    state.elapsed = 0;
    state.score = 0;
    state.ringsPassed = 0;
    state.nextRing = 0;
    for (const ring of rings) ring.passed = false;
  }

  function landingQuality(plane) {
    const strip = world.stripAt(plane.x, plane.z);
    const vs = Math.abs(plane.verticalSpeed);
    const centre = strip
      ? Math.abs((plane.x - strip.x) * Math.cos(strip.heading) - (plane.z - strip.z) * Math.sin(strip.heading))
      : 40;
    const vsScore = Math.max(0, 1 - Math.max(0, vs - 0.6) / 2.6);
    const centreScore = Math.max(0, 1 - centre / 12);
    const speedScore = plane.speed >= 16 && plane.speed <= 42 ? 1 : 0.4;
    const quality = Math.round(SCORE.landingMax * (0.4 * vsScore + 0.35 * centreScore + 0.25 * speedScore));
    return { quality, vs, centre: Math.round(centre), speed: Math.round(plane.speed) };
  }

  /**
   * Advance the mission one step. `plane` is the flight state, `events` the
   * flight model's flags this step. Returns MISSION_* flags.
   */
  function update(dt, plane, events) {
    if (state.status !== 'flying') return 0;
    let out = 0;
    state.elapsed += dt;
    state.timeLeft -= dt;

    if (state.timeLeft <= 0) {
      state.status = 'failed';
      state.reason = 'Out of time — the clock ran out.';
      return MISSION_FAILED;
    }

    // Rings: the plane crosses the ring's plane within its radius.
    if (state.nextRing < rings.length) {
      const ring = rings[state.nextRing];
      const dx = plane.x - ring.x;
      const dy = plane.y - ring.y;
      const dz = plane.z - ring.z;
      const dist = Math.hypot(dx, dy, dz);
      const through = Math.abs(dx * Math.sin(ring.heading) + dz * -Math.cos(ring.heading)) < 7;
      if (dist < ring.r && through) {
        ring.passed = true;
        state.ringsPassed += 1;
        state.nextRing += 1;
        state.score += SCORE.ring;
        out |= MISSION_RING;
        if (state.nextRing >= rings.length) {
          state.status = 'done';
          state.reason = 'All rings threaded.';
          state.score += Math.round(state.timeLeft) * SCORE.timeBonusPerSecond;
          return out | MISSION_DONE;
        }
      }
    }

    if (defId === 'courier' && !state.delivered) {
      const strip = world.stripAt(plane.x, plane.z);
      if ((events & EVENT_TOUCHDOWN) && strip === world.farStrip) {
        state.delivered = true;
        state.landing = landingQuality(plane);
        state.score += SCORE.delivery + state.landing.quality;
      }
      if (state.delivered && (events & EVENT_STOPPED)) {
        state.status = 'done';
        state.reason = 'Parcel delivered, and the landing was a gentle one.';
        state.score += Math.round(state.timeLeft) * SCORE.timeBonusPerSecond;
        return out | MISSION_DONE;
      }
      if (state.delivered && (events & EVENT_CRASH)) {
        state.status = 'failed';
        state.reason = 'Delivered — then the plane was lost on the ground.';
        return out | MISSION_FAILED;
      }
    }

    if (events & EVENT_CRASH) {
      state.status = 'failed';
      state.reason = plane.damage >= 100
        ? 'The airframe gave up — too much damage.'
        : 'Crashed. The valley keeps what it catches.';
      return out | MISSION_FAILED;
    }
    return out;
  }

  function objectiveText() {
    if (defId === 'courier') {
      if (state.delivered) return 'Delivered — shut her down on the strip.';
      return 'Fly the parcel to the far strip and land.';
    }
    return `Thread ring ${Math.min(state.nextRing + 1, rings.length)} of ${rings.length}.`;
  }

  return { state, start, startPosition, update, objectiveText, landingQuality };
}
