// Chess sounds, made in the browser: no sound files, nothing copyrighted.
// To use your own sounds instead, put files named move, capture, castle, promote, check, checkmate,
// correct, wrong or solved (.mp3 .wav .ogg .m4a) in the "data/sounds" folder. Any you leave out stay synthesised.
import { state } from './app.js';
import { soundFor } from '/shared/sounds.js';

let ctx = null;
const own = fetch('/api/sounds').then((r) => r.json()).catch(() => ({}));   // your own files, if any
const decoded = {};                                                         // name -> decoded file (cached)
const audio = () => { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };

// A short burst of filtered noise is the "click" of a piece on a wooden board.
function click(c, dst, t, freq, dur, gain) {
  const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.1; g.gain.value = gain;
  s.connect(f).connect(g).connect(dst); s.start(t);
}
function tone(c, dst, t, freq, dur, gain, { type = 'sine', to } = {}) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dst); o.start(t); o.stop(t + dur + 0.02);
}
const thud = (c, d, t, big) => { click(c, d, t, big ? 1300 : 1800, big ? 0.09 : 0.05, big ? 1.1 : 0.8); tone(c, d, t, big ? 130 : 170, big ? 0.14 : 0.09, big ? 0.4 : 0.28, { to: 80 }); };
const SYNTH = {
  move: (c, d, t) => thud(c, d, t, false),
  capture: (c, d, t) => { thud(c, d, t, true); click(c, d, t + 0.045, 2200, 0.04, 0.5); },
  castle: (c, d, t) => { thud(c, d, t, false); thud(c, d, t + 0.13, false); },
  promote: (c, d, t) => { thud(c, d, t, false); [523, 659, 880].forEach((f, i) => tone(c, d, t + 0.08 + i * 0.07, f, 0.14, 0.12)); },
  check: (c, d, t) => { thud(c, d, t, true); tone(c, d, t + 0.05, 988, 0.22, 0.14, { type: 'triangle' }); tone(c, d, t + 0.12, 1319, 0.26, 0.12, { type: 'triangle' }); },
  checkmate: (c, d, t) => { thud(c, d, t, true); [196, 247, 294, 392].forEach((f) => tone(c, d, t + 0.05, f, 0.9, 0.12, { type: 'triangle' })); },
  correct: (c, d, t) => { tone(c, d, t, 660, 0.12, 0.13); tone(c, d, t + 0.09, 880, 0.2, 0.13); },
  wrong: (c, d, t) => { tone(c, d, t, 150, 0.3, 0.2, { type: 'sawtooth', to: 90 }); },
  solved: (c, d, t) => { [523, 659, 784, 1047].forEach((f, i) => tone(c, d, t + i * 0.09, f, 0.28, 0.14)); },
};

/** Play a named sound. Does nothing when sounds are off (unless `force`, used by the Settings test button). */
export async function play(kind, force = false) {
  if (!kind || !SYNTH[kind] || !(force || state.settings.soundOn)) return;
  try {
    const c = audio(); const file = (await own)[kind];
    if (file) {
      try {
        decoded[kind] ||= fetch(file).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b));
        const s = c.createBufferSource(); s.buffer = await decoded[kind]; s.connect(c.destination); s.start(); return;
      } catch { delete decoded[kind]; }                                    // a broken file falls back to the built-in sound
    }
    const d = c.createGain(); d.gain.value = 0.6; d.connect(c.destination);
    SYNTH[kind](c, d, c.currentTime + 0.005);
  } catch { /* sound is a nicety: never break the page */ }
}
export const playMove = (san) => play(soundFor(san));
export const playLater = (kind, ms) => setTimeout(() => play(kind), ms);
