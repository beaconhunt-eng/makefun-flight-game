// shots.js — the screenshot scenes behind ?shot=play|cockpit|landing|complete.
// Each one flies the real rules forward with a simple autopilot (steer at the
// next ring, hold the speed, flare for the strip), so the frame is what a
// short game really looks like and the same seed always gives the same frame.

import { STEP } from './config.js';
import { EVENT_CRASH } from './flight.js';
import { SCREEN_DONE, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

// A pilot that steers at a point: bank toward the heading error, pitch toward
// the altitude error, and hold the speed with the throttle.
function autopilot(plane, tx, ty, tz, targetSpeed) {
  const dx = tx - plane.x;
  const dz = tz - plane.z;
  const wantHeading = Math.atan2(dx, -dz);
  let headingError = wantHeading - plane.heading;
  while (headingError > Math.PI) headingError -= Math.PI * 2;
  while (headingError < -Math.PI) headingError += Math.PI * 2;
  const wantRoll = Math.max(-0.8, Math.min(0.8, headingError * 1.4));
  const wantPitch = Math.max(-0.3, Math.min(0.3, (ty - plane.y) * 0.012));
  const wantThrottle = plane.speed < targetSpeed - 3 ? 0.95 : plane.speed > targetSpeed + 3 ? 0.35 : 0.65;
  return {
    roll: Math.max(-1, Math.min(1, (wantRoll - plane.roll) * 3)),
    pitch: Math.max(-1, Math.min(1, (wantPitch - plane.pitch) * 3)),
    throttle: Math.max(-1, Math.min(1, (wantThrottle - plane.throttle) * 2)),
  };
}

function flyFor(world, plane, mission, seconds, target, wind, ground) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const ctl = autopilot(plane.state, target.x, target.y, target.z, target.speed);
    const events = plane.step(STEP, ctl, wind, ground);
    mission.update(STEP, plane.state, events);
    if (events & EVENT_CRASH) break;
    if (mission.state.status === 'done' || mission.state.status === 'failed') break;
  }
}

/**
 * Set the world to the named scene and return the screen and camera to draw.
 * `setup` gives the pieces the scene needs: { world, plane, mission, ground, wind }.
 */
export function stageShot(name, setup) {
  const { world, plane, mission, ground, wind } = setup;
  if (name === 'cockpit') {
    mission.start();
    const first = mission.state.rings[0];
    flyFor(world, plane, mission, 12, { x: first.x, y: first.y, z: first.z, speed: 46 }, wind, ground);
    return { screen: SCREEN_PLAY, camera: 'cockpit' };
  }
  if (name === 'landing') {
    mission.start();
    // Courier, flown to final: gear and flaps down, on the glideslope home.
    // The fields south of the strip sit near 29 m, so the approach stays
    // above 35 m until the ground grades down to the strip.
    const strip = world.homeStrip;
    plane.state.gearDown = true;
    plane.state.flaps = true;
    plane.state.x = 0;
    plane.state.y = strip.elevation + 90;
    plane.state.z = 800;
    plane.state.heading = 0;
    plane.state.pitch = -0.06;
    plane.state.roll = 0;
    plane.state.speed = 38;
    plane.state.throttle = 0.42;
    plane.state.onGround = false;
    plane.state.stopped = false;
    const target = { x: strip.x, y: strip.elevation + 45, z: strip.z - 60, speed: 34 };
    flyFor(world, plane, mission, 12, target, wind, ground);
    return { screen: SCREEN_PLAY, camera: 'chase' };
  }
  if (name === 'complete') {
    mission.start();
    // Fly the whole rally with the autopilot, re-aiming at the next ring
    // every step: a fixed 5 s target lets the plane fly back toward a ring
    // it already threaded and orbit it instead of moving on.
    let t = 0;
    while (mission.state.status === 'flying' && t < 200) {
      const ring = mission.state.rings[mission.state.nextRing];
      const ctl = autopilot(plane.state, ring.x, ring.y, ring.z, 48);
      const events = plane.step(STEP, ctl, wind, ground);
      mission.update(STEP, plane.state, events);
      t += STEP;
      if (events & EVENT_CRASH) break;
    }
    // Let the wings come level so the results panel sits over calm sky.
    for (let i = 0; i < Math.round(3 / STEP); i += 1) {
      const ctl = {
        roll: Math.max(-1, Math.min(1, (0 - plane.state.roll) * 3)),
        pitch: Math.max(-1, Math.min(1, (0 - plane.state.pitch) * 3)),
        throttle: Math.max(-1, Math.min(1, (0.62 - plane.state.throttle) * 2)),
      };
      plane.step(STEP, ctl, wind, ground);
    }
    return { screen: SCREEN_DONE, camera: 'chase' };
  }
  // Default: the play scene — on the run-in to the first ring, chase view,
  // the ring ahead and the valley below.
  mission.start();
  const first = mission.state.rings[0];
  flyFor(world, plane, mission, 12, { x: first.x, y: first.y, z: first.z, speed: 46 }, wind, ground);
  return { screen: SCREEN_PLAY, camera: 'chase' };
}

export function stageTitle(setup) {
  const { world, plane } = setup;
  // Parked on the home strip at dawn, nose to the valley.
  const strip = world.homeStrip;
  plane.state.x = strip.x;
  plane.state.y = strip.elevation + 1.2;
  plane.state.z = strip.z + 200;
  plane.state.heading = 0;
  plane.state.pitch = 0;
  plane.state.roll = 0;
  plane.state.speed = 0;
  plane.state.throttle = 0;
  plane.state.onGround = true;
  plane.state.stopped = true;
  return { screen: SCREEN_TITLE, camera: 'chase' };
}
