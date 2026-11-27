// flight.js — the flight model: one bush plane, "Kestrel", flown as a point with
// a nose. Throttle makes thrust, speed makes lift, bank makes the turn, and
// gravity always collects. Below stall speed the wing quits: the nose drops,
// the controls go mushy and the plane sinks. The ground is honest: a gentle
// touchdown on a strip with the gear down is a landing; anything else is a
// crash, a hard landing, or a belly slide. No drawing and no browser in here.

import { PLANE } from './config.js';

export const EVENT_NONE = 0;
export const EVENT_CRASH = 1;
export const EVENT_LANDED = 2;
export const EVENT_TOUCHDOWN = 4;
export const EVENT_HARD_LANDING = 8;
export const EVENT_STALL = 16;
export const EVENT_STOPPED = 32;

const G = 9.81;
const GEAR_HEIGHT = 1.2;

export function createPlane() {
  const state = {
    x: 0, y: 0, z: 0,
    heading: 0, pitch: 0, roll: 0,
    speed: 0,
    throttle: 0,
    fuel: PLANE.fuelCapacity,
    damage: 0,
    gearDown: true,
    flaps: false,
    onGround: true,
    stopped: true,
    engineOut: false,
    stalled: false,
    verticalSpeed: 0,
    groundSpeed: 0,
    distanceFlown: 0,
  };

  function reset(x, y, z, heading) {
    state.x = x;
    state.y = y;
    state.z = z;
    state.heading = heading;
    state.pitch = 0;
    state.roll = 0;
    state.speed = 0;
    state.throttle = 0;
    state.fuel = PLANE.fuelCapacity;
    state.damage = 0;
    state.gearDown = true;
    state.flaps = false;
    state.onGround = true;
    state.stopped = true;
    state.engineOut = false;
    state.stalled = false;
    state.verticalSpeed = 0;
    state.groundSpeed = 0;
    state.distanceFlown = 0;
  }

  /**
   * One fixed step. `ctl` is { roll, pitch, throttle } in -1..1. `wind` is the
   * air's own motion { x, z } in m/s. `ground` answers heightAt(x, z) and
   * runwayAt(x, z). Returns EVENT_* flags for what happened this step.
   */
  function step(dt, ctl, wind, ground) {
    let events = EVENT_NONE;
    const wasOnGround = state.onGround;

    // Throttle: W and S move it, half travel a second; empty tanks kill the engine.
    state.throttle = Math.max(0, Math.min(1, state.throttle + ctl.throttle * 0.55 * dt));
    if (state.fuel <= 0) {
      state.fuel = 0;
      state.engineOut = true;
    }
    const thrust = state.engineOut ? 0 : state.throttle * PLANE.maxThrust;

    // Control authority fades toward the stall, so slow flight feels mushy.
    const speedRatio = Math.max(0, Math.min(1, state.speed / PLANE.stallSpeed));
    const authority = PLANE.pitchAuthority + (1 - PLANE.pitchAuthority) * speedRatio;

    if (state.onGround) {
      // On the ground the plane rolls, steers a little with the bank keys, and
      // brakes to a stop; it lifts off once the wing has the speed for it.
      state.roll = 0;
      state.pitch = 0;
      state.heading += ctl.roll * 0.25 * dt * Math.min(1, state.speed / 12);
      state.speed += (thrust - PLANE.dragK * state.speed * state.speed - 2.2) * dt;
      if (state.speed < 0) state.speed = 0;
      const liftOff = state.speed > PLANE.stallSpeed + 6;
      if (liftOff) {
        state.onGround = false;
        state.stopped = false;
        state.pitch = 0.08;
        state.y = ground.heightAt(state.x, state.z) + GEAR_HEIGHT + 0.5;
      } else {
        state.y = ground.heightAt(state.x, state.z) + GEAR_HEIGHT;
      }
    } else {
      // In the air: bank, pitch, and the turn that follows the bank.
      state.roll += ctl.roll * PLANE.rollRate * authority * dt;
      state.roll = Math.max(-1.15, Math.min(1.15, state.roll));
      if (ctl.roll === 0) {
        const level = 0.35 * dt;
        state.roll -= Math.sign(state.roll) * Math.min(Math.abs(state.roll), level);
      }
      state.pitch += ctl.pitch * PLANE.pitchRate * authority * dt;
      state.pitch = Math.max(-0.55, Math.min(0.55, state.pitch));
      if (ctl.pitch === 0) {
        state.pitch *= Math.exp(-0.35 * dt);
      }
      const turnRate = (G * Math.tan(state.roll)) / Math.max(10, state.speed);
      state.heading += turnRate * dt;

      // Speed: thrust against drag, gravity on the climb, and the wing's bill.
      let drag = PLANE.dragK * state.speed * state.speed;
      if (state.flaps) drag += PLANE.flapDrag * state.speed * state.speed;
      if (state.gearDown) drag += PLANE.gearDrag * state.speed * state.speed;
      drag += 0.0016 * state.speed * state.speed * Math.abs(Math.sin(state.roll));
      state.speed += (thrust - drag - G * Math.sin(state.pitch)) * dt;
      if (state.speed < 0) state.speed = 0;

      // Lift: below stall speed the nose drops and the plane sinks.
      state.stalled = state.speed < PLANE.stallSpeed;
      if (state.stalled) {
        state.pitch -= (1 - speedRatio) * 0.9 * dt;
        events |= EVENT_STALL;
      }
      const climb = state.speed * Math.sin(state.pitch) * (state.stalled ? speedRatio : 1);
      const sink = state.stalled ? (1 - speedRatio) * 9 : 0;
      state.verticalSpeed = climb - sink;
      state.y += state.verticalSpeed * dt;

      // Overspeed hurts the airframe.
      if (state.speed > PLANE.maxSpeed) {
        state.damage += (state.speed - PLANE.maxSpeed) * 2.2 * dt;
      }
    }

    // Fuel: the throttle sets the burn.
    if (!state.engineOut && state.throttle > 0) {
      const burn = PLANE.burnCruise + (PLANE.burnFull - PLANE.burnCruise) * state.throttle;
      state.fuel = Math.max(0, state.fuel - burn * dt);
    }

    // Move: the nose points the way, the wind pushes the track.
    // (Altitude already advanced above, from climb minus sink.)
    const fx = Math.sin(state.heading) * Math.cos(state.pitch);
    const fz = -Math.cos(state.heading) * Math.cos(state.pitch);
    const vx = fx * state.speed + wind.x;
    const vz = fz * state.speed + wind.z;
    const ox = state.x;
    const oz = state.z;
    state.x += vx * dt;
    state.z += vz * dt;
    state.groundSpeed = Math.hypot(vx, vz);
    state.distanceFlown += Math.hypot(state.x - ox, state.z - oz);

    // The ground: landing is a decision the pilot makes, and the strip judges it.
    const groundY = ground.heightAt(state.x, state.z);
    if (!state.onGround && state.y <= groundY + GEAR_HEIGHT) {
      const vs = -state.verticalSpeed;
      const onStrip = ground.runwayAt(state.x, state.z);
      const gentle = vs <= PLANE.hardLandingVs;
      const aligned = Math.abs(state.roll) < 0.4 && state.pitch > -0.12;
      const speedOk = state.speed >= 14 && state.speed <= 48;
      if (onStrip && gentle && aligned && speedOk && state.gearDown) {
        state.onGround = true;
        state.y = groundY + GEAR_HEIGHT;
        state.verticalSpeed = 0;
        state.pitch = 0;
        state.roll = 0;
        events |= EVENT_TOUCHDOWN;
        if (state.speed < 3) events |= EVENT_STOPPED;
      } else if (onStrip && gentle && aligned && speedOk && !state.gearDown) {
        state.damage += PLANE.gearUpPenalty;
        state.onGround = true;
        state.y = groundY + 0.4;
        state.verticalSpeed = 0;
        state.speed *= 0.55;
        events |= EVENT_HARD_LANDING;
      } else if (onStrip && !gentle && aligned && speedOk) {
        state.damage += (vs - PLANE.hardLandingVs) * PLANE.damageHardLanding;
        state.y = groundY + GEAR_HEIGHT + 1.5;
        state.verticalSpeed = Math.abs(state.verticalSpeed) * 0.35;
        state.speed *= 0.9;
        events |= EVENT_HARD_LANDING;
      } else if (!onStrip && gentle && speedOk && state.gearDown) {
        // A rough field landing: survivable, expensive, and the sortie is over.
        state.damage += 22;
        state.onGround = true;
        state.y = groundY + GEAR_HEIGHT;
        state.verticalSpeed = 0;
        state.speed = 0;
        events |= EVENT_TOUCHDOWN;
        events |= EVENT_STOPPED;
      } else {
        events |= EVENT_CRASH;
      }
    }
    if (state.onGround && state.speed < 2 && !wasOnGround) {
      events |= EVENT_STOPPED;
    }
    if (state.damage >= 100) {
      state.damage = 100;
      events |= EVENT_CRASH;
    }
    // Out of the world: turn back with a warning is the world's job; here just cap.
    const maxR = 2900;
    const r = Math.hypot(state.x, state.z);
    if (r > maxR) {
      const s = maxR / r;
      state.x *= s;
      state.z *= s;
    }
    return events;
  }

  return { state, reset, step };
}
