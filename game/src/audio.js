// audio.js — every sound the game makes, synthesised live with WebAudio:
// the engine's drone, the wind over the wing, a chime for a ring, a thud for
// a touchdown and a thump for a crash. No audio files, no network, and it
// starts only after the player first touches a key or a click.

export function createAudioEngine() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineGain = null;
  let windSource = null;
  let windGain = null;
  let windFilter = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (started) return;
    started = true;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);

      // Engine: a sawtooth through a low-pass, pitched by the throttle.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 320;
      engineOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();

      // Wind: looped noise through a band-pass, louder and higher with speed.
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      windSource = ctx.createBufferSource();
      windSource.buffer = buffer;
      windSource.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 500;
      windFilter.Q.value = 0.6;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSource.start();
    } catch {
      ctx = null;
    }
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  function blip(freq, dur, type, vol, when = 0) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function noiseBurst(dur, vol, filterFreq) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.value = vol;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(t);
  }

  return {
    /** Call on the first user gesture; safe to call any time. */
    unlock() {
      ensure();
      resume();
    },
    /** Continuous engine and wind, from the flight state each frame. */
    update(plane, dt) {
      if (!ctx) return;
      if (muted) {
        engineGain.gain.value = 0;
        windGain.gain.value = 0;
        return;
      }
      const targetEngine = plane.onGround ? 0.02 + plane.throttle * 0.05 : 0.03 + plane.throttle * 0.075;
      const targetFreq = 48 + plane.throttle * 55 + plane.speed * 0.35;
      engineGain.gain.setTargetAtTime(plane.engineOut ? 0 : targetEngine, ctx.currentTime, 0.08);
      engineOsc.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.08);
      const windTarget = Math.min(0.16, plane.groundSpeed * 0.0022);
      windGain.gain.setTargetAtTime(windTarget, ctx.currentTime, 0.15);
      windFilter.frequency.setTargetAtTime(380 + plane.groundSpeed * 9, ctx.currentTime, 0.15);
      void dt;
    },
    ring() {
      blip(880, 0.18, 'sine', 0.22);
      blip(1318, 0.28, 'sine', 0.18, 0.09);
    },
    touchdown() {
      noiseBurst(0.18, 0.3, 420);
      blip(180, 0.15, 'sine', 0.2);
    },
    hardLanding() {
      noiseBurst(0.3, 0.4, 300);
      blip(120, 0.3, 'sine', 0.3);
    },
    crash() {
      noiseBurst(0.7, 0.55, 240);
      blip(70, 0.6, 'sine', 0.4);
    },
    click() {
      blip(660, 0.06, 'square', 0.08);
    },
    stall() {
      blip(220, 0.12, 'square', 0.1);
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    isMuted() {
      return muted;
    },
  };
}
