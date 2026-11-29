(function (TTI) {
'use strict';

// Every sound in the game is synthesised here with WebAudio. No audio files and no
// samples: oscillators carry the tones and one seeded noise buffer feeds the gritty
// voices. Pick thunks, place clicks, crystal chimes, the flip whoosh and the fanfare
// all come out of these few primitives.

class Synth {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  /** Call from a click or key press: browsers only start audio after a gesture. */
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;

    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);

    // One second of brown-ish noise; the filtered noise voices loop it.
    const rate = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, rate, rate);
    const channel = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < channel.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      channel[i] = last * 3.5;
    }
    this.noiseBuffer = buffer;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  get ready() {
    return !!this.ctx && !this.muted;
  }

  /** One enveloped oscillator, optionally gliding between two frequencies. */
  tone({ freq, to, dur = 0.2, type = 'sine', gain = 0.2, delay = 0 }) {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to && to !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    }
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.02, dur * 0.3));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env);
    env.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** Band-passed noise sweeping between two centre frequencies. */
  noise({ dur = 0.2, gain = 0.2, from = 1200, to = 300, q = 1, delay = 0 }) {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, to), t0 + dur);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.03, dur * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  /** A pick biting into stone. */
  mine(pitch = 1) {
    this.tone({ freq: 150 * pitch, to: 62 * pitch, dur: 0.13, type: 'triangle', gain: 0.16 });
    this.noise({ dur: 0.11, gain: 0.12, from: 1600, to: 420, q: 1.4 });
  }

  /** A block set down. */
  place() {
    this.tone({ freq: 620, to: 520, dur: 0.07, type: 'square', gain: 0.07 });
    this.noise({ dur: 0.06, gain: 0.1, from: 2600, to: 1200, q: 2 });
  }

  /** A sky-crystal gathered: a rising arpeggio with a sparkle on top. */
  crystal() {
    [880, 1174, 1568, 2093].forEach((f, i) => {
      this.tone({ freq: f, dur: 0.5, type: 'sine', gain: 0.13, delay: i * 0.075 });
      this.tone({ freq: f * 2, dur: 0.3, type: 'triangle', gain: 0.03, delay: i * 0.075 });
    });
  }

  /** Gravity turning over: a wide sweep up with a falling edge behind it. */
  flip() {
    this.noise({ dur: 0.85, gain: 0.2, from: 180, to: 4200, q: 0.8 });
    this.tone({ freq: 90, to: 340, dur: 0.7, type: 'sine', gain: 0.12 });
    this.tone({ freq: 900, to: 180, dur: 0.5, type: 'triangle', gain: 0.05, delay: 0.12 });
  }

  /** A heart lost. */
  hurt() {
    this.tone({ freq: 190, to: 70, dur: 0.42, type: 'sawtooth', gain: 0.12 });
    this.noise({ dur: 0.3, gain: 0.1, from: 700, to: 120, q: 0.7 });
  }

  /** The gate taking the eighth crystal. */
  gate() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone({ freq: f, dur: 0.75, type: 'triangle', gain: 0.12, delay: i * 0.11 });
    });
  }

  /** The run is won. */
  win() {
    const tune = [
      [523.25, 0.0],
      [659.25, 0.14],
      [783.99, 0.28],
      [1046.5, 0.42],
      [783.99, 0.62],
      [1046.5, 0.74],
      [1318.5, 0.9],
    ];
    for (const [f, d] of tune) {
      this.tone({ freq: f, dur: 0.55, type: 'triangle', gain: 0.14, delay: d });
      this.tone({ freq: f * 0.5, dur: 0.5, type: 'sine', gain: 0.08, delay: d });
    }
  }

  /** A soft step, used sparingly. */
  step() {
    this.noise({ dur: 0.06, gain: 0.05, from: 900, to: 300, q: 1.1 });
  }
}

const audio = new Synth();

Object.assign(TTI, {
  audio,
});
})(window.TTI = window.TTI || {});
