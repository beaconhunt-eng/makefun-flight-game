// Boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The game moves between five screens: title,
// play, paused, mission complete and crashed.
//
// ?seed=N fixes the world. ?mission=rings|courier|canyon picks the sortie.
// ?shot=play|cockpit|landing|complete (with &seed=N) stages that scene instead
// of running the loop, paints it twice and sets window.__shotReady for a
// screenshot.

import { BEST_KEY, MISSIONS, STEP } from './config.js';
import { createAudioEngine } from './audio.js';
import { createPlane, EVENT_CRASH, EVENT_HARD_LANDING, EVENT_TOUCHDOWN } from './flight.js';
import {
  ACTION_CAMERA, ACTION_CONFIRM, ACTION_FLAPS, ACTION_GEAR, ACTION_MISSION_1,
  ACTION_MISSION_2, ACTION_MISSION_3, ACTION_MUTE, ACTION_PAUSE, ACTION_RESTART,
  createInput,
} from './input.js';
import { createMission, MISSION_DONE, MISSION_FAILED, MISSION_RING } from './missions.js';
import { createRenderer, CAM_CHASE, CAM_COCKPIT, SCREEN_DONE, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { createWorld } from './world.js';
import { stageShot, stageTitle } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 20261127;
const missionParam = params.get('mission') ?? 'rings';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(seed);
const plane = createPlane();
const renderer = createRenderer(canvas);
const audio = createAudioEngine();
const ground = { heightAt: (x, z) => world.heightAt(x, z), runwayAt: (x, z) => world.runwayAt(x, z) };

let missionIndex = Math.max(0, MISSIONS.findIndex((m) => m.id === missionParam));
let mission = createMission(MISSIONS[missionIndex].id, world);
let camera = CAM_CHASE;
let screen = SCREEN_TITLE;
let best = readBest();
let time = 0;
let stallBeepAt = 0;

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function windAt(t) {
  const def = mission.state.def;
  const speed = def.wind + Math.sin(t * 0.5) * def.gusts * 0.5 + Math.sin(t * 1.31) * def.gusts * 0.3;
  return { x: speed, z: speed * 0.35 };
}

function placePlaneAtStart() {
  const pos = mission.startPosition();
  plane.reset(pos.x, pos.y, pos.z, pos.heading);
  if (mission.state.def.id === 'courier') {
    plane.state.speed = 0;
    plane.state.onGround = true;
  } else {
    plane.state.speed = 46;
    plane.state.throttle = 0.62;
    plane.state.onGround = false;
    plane.state.stopped = false;
  }
}

function viewMission() {
  return {
    state: mission.state,
    objectiveText: () => mission.objectiveText(),
    cards: MISSIONS.map((m) => ({
      name: m.name,
      briefing: m.briefing,
      tag: m.ringCount
        ? `${m.ringCount} RINGS · ${m.timeLimit} S · WIND ${m.wind}`
        : `DELIVERY · ${m.timeLimit} S · WIND ${m.wind}`,
    })),
    selected: missionIndex,
  };
}

function drawFrame() {
  renderer.draw({
    world,
    plane: plane.state,
    mission: viewMission(),
    screen,
    camera,
    time,
    best,
  });
}

function runShot(name) {
  if (name === 'start') {
    const scene = stageTitle({ world, plane });
    screen = scene.screen;
    camera = scene.camera;
  } else {
    mission = createMission(MISSIONS[missionIndex].id, world);
    placePlaneAtStart();
    const scene = stageShot(name, { world, plane, mission, ground, wind: windAt(0) });
    screen = scene.screen;
    camera = scene.camera === 'cockpit' ? CAM_COCKPIT : CAM_CHASE;
  }
  let painted = 0;
  function paint() {
    drawFrame();
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  placePlaneAtStart();
  let accumulator = 0;
  let last = performance.now();

  function announce(message) {
    status.textContent = message;
  }

  function startMission() {
    mission = createMission(MISSIONS[missionIndex].id, world);
    mission.start();
    placePlaneAtStart();
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce(`Flying ${mission.state.def.name}. ${mission.objectiveText()}`);
  }

  function endMission(done) {
    screen = done ? SCREEN_DONE : SCREEN_OVER;
    if (mission.state.score > best) {
      best = mission.state.score;
      saveBest(best);
    }
    announce(done ? `Mission complete. Score ${mission.state.score}.` : `Crashed. Score ${mission.state.score}.`);
  }

  function pickMission(index) {
    missionIndex = index;
    mission = createMission(MISSIONS[missionIndex].id, world);
    placePlaneAtStart();
    audio.click();
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (actions & ACTION_CAMERA && screen === SCREEN_PLAY) {
      camera = camera === CAM_CHASE ? CAM_COCKPIT : CAM_CHASE;
    }
    if (actions & ACTION_RESTART && (screen === SCREEN_PLAY || screen === SCREEN_OVER || screen === SCREEN_DONE)) {
      startMission();
      return;
    }
    if (screen === SCREEN_TITLE) {
      if (actions & ACTION_MISSION_1) pickMission(0);
      else if (actions & ACTION_MISSION_2) pickMission(1);
      else if (actions & ACTION_MISSION_3) pickMission(2);
      else if (actions & ACTION_CONFIRM) startMission();
      for (const click of input.takeClicks()) {
        const cards = renderer.view.titleCards ?? [];
        const hit = cards.find((c) => click.x >= c.x && click.x <= c.x + c.w && click.y >= c.y && click.y <= c.y + c.h);
        if (hit) {
          pickMission(hit.index);
          startMission();
          return;
        }
      }
    } else if (screen === SCREEN_PLAY) {
      if (actions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (actions & ACTION_FLAPS) {
        plane.state.flaps = !plane.state.flaps;
        announce(plane.state.flaps ? 'Flaps down.' : 'Flaps up.');
      } else if (actions & ACTION_GEAR) {
        plane.state.gearDown = !plane.state.gearDown;
        announce(plane.state.gearDown ? 'Gear down.' : 'Gear up.');
      }
      input.takeClicks();
    } else if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) {
        screen = SCREEN_PLAY;
        announce('Flying.');
      }
    } else if (screen === SCREEN_OVER || screen === SCREEN_DONE) {
      if (actions & ACTION_CONFIRM) startMission();
    }
  }

  function step() {
    time += STEP;
    if (screen === SCREEN_TITLE) return;
    const wind = windAt(time);
    const ctl = {
      roll: input.roll(),
      pitch: input.pitch(),
      throttle: input.throttle(),
    };
    const events = plane.step(STEP, ctl, wind, ground);
    const missionEvents = mission.update(STEP, plane.state, events);
    if (missionEvents & MISSION_RING) audio.ring();
    if (events & EVENT_TOUCHDOWN) audio.touchdown();
    if (events & EVENT_HARD_LANDING) audio.hardLanding();
    if (events & EVENT_CRASH) {
      audio.crash();
      endMission(false);
      return;
    }
    if (missionEvents & MISSION_DONE) {
      endMission(true);
      return;
    }
    if (missionEvents & MISSION_FAILED) {
      endMission(false);
      return;
    }
    if (plane.state.stalled && !plane.state.onGround && time > stallBeepAt) {
      audio.stall();
      stallBeepAt = time + 0.6;
    }
    audio.update(plane.state, STEP);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    drawFrame();
  }

  // Sound starts on the first gesture, as browsers require.
  window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
  window.addEventListener('keydown', () => audio.unlock(), { once: true });

  // Leaving the tab pauses a running game rather than letting it fly unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Tailwind. Pick a mission, then press Space to fly.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
