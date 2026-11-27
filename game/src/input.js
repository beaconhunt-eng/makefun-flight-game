// input.js — keyboard and mouse. Held keys steer the plane every frame;
// one-shot presses (confirm, pause, toggles, mission picks) are queued as flags
// and taken once by the loop, so a press between two frames is never lost and
// never counted twice. The mouse is for the menus: click a mission, a button,
// or anywhere to confirm.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_FLAPS = 4;
export const ACTION_GEAR = 8;
export const ACTION_CAMERA = 16;
export const ACTION_MUTE = 32;
export const ACTION_RESTART = 64;
export const ACTION_MISSION_1 = 128;
export const ACTION_MISSION_2 = 256;
export const ACTION_MISSION_3 = 512;

const ROLL_LEFT = new Set(['ArrowLeft', 'KeyA']);
const ROLL_RIGHT = new Set(['ArrowRight', 'KeyD']);
const PITCH_UP = new Set(['ArrowUp']);
const PITCH_DOWN = new Set(['ArrowDown']);
const THROTTLE_UP = new Set(['KeyW']);
const THROTTLE_DOWN = new Set(['KeyS']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);

export function createInput(target) {
  const held = new Set();
  let actions = 0;
  const clicks = [];

  function press(code, event) {
    if (ROLL_LEFT.has(code) || ROLL_RIGHT.has(code) || PITCH_UP.has(code) || PITCH_DOWN.has(code)
      || THROTTLE_UP.has(code) || THROTTLE_DOWN.has(code)) {
      held.add(code);
    } else if (CONFIRM.has(code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (code === 'KeyF' && !event.repeat) actions |= ACTION_FLAPS;
    else if (code === 'KeyG' && !event.repeat) actions |= ACTION_GEAR;
    else if (code === 'KeyC' && !event.repeat) actions |= ACTION_CAMERA;
    else if (code === 'KeyM' && !event.repeat) actions |= ACTION_MUTE;
    else if (code === 'KeyR' && !event.repeat) actions |= ACTION_RESTART;
    else if (code === 'Digit1' && !event.repeat) actions |= ACTION_MISSION_1;
    else if (code === 'Digit2' && !event.repeat) actions |= ACTION_MISSION_2;
    else if (code === 'Digit3' && !event.repeat) actions |= ACTION_MISSION_3;
    else return;
    event.preventDefault();
  }

  window.addEventListener('keydown', (event) => press(event.code, event));
  window.addEventListener('keyup', (event) => held.delete(event.code));
  // A key released while the tab is hidden never sends keyup: let go on blur.
  window.addEventListener('blur', () => held.clear());
  target.addEventListener('pointerdown', (event) => {
    const rect = target.getBoundingClientRect();
    clicks.push({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    actions |= ACTION_CONFIRM;
  });

  function hasAny(set) {
    for (const code of set) if (held.has(code)) return true;
    return false;
  }

  return {
    /** -1 left, 1 right, 0 neither or both. */
    roll() {
      return (hasAny(ROLL_RIGHT) ? 1 : 0) - (hasAny(ROLL_LEFT) ? 1 : 0);
    },
    /** -1 nose down, 1 nose up, 0 neither or both. */
    pitch() {
      return (hasAny(PITCH_UP) ? 1 : 0) - (hasAny(PITCH_DOWN) ? 1 : 0);
    },
    /** -1 throttle down, 1 throttle up, 0 neither or both. */
    throttle() {
      return (hasAny(THROTTLE_UP) ? 1 : 0) - (hasAny(THROTTLE_DOWN) ? 1 : 0);
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** Click positions since the last call, in canvas CSS pixels. */
    takeClicks() {
      return clicks.splice(0, clicks.length);
    },
  };
}
