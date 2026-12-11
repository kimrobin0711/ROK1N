import { ui } from './ui';

// Optionale UI-Sounds, vollständig synthetisch per WebAudio (keine Audiodateien). Standardmäßig aus.
let ctx: AudioContext | undefined;

function ac() {
  if (!ctx) { try { ctx = new AudioContext(); } catch { return undefined; } }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number, delay = 0) {
  const u = ui.get();
  if (!u.sounds) return;
  const a = ac(); if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain(), f = a.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = 4200;
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain * u.soundVolume, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(f).connect(g).connect(a.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

export const sfx = {
  tick: () => tone(2400, 0.04, 'square', 0.05),
  nav: () => { tone(880, 0.07, 'sine', 0.12, 1320); tone(1760, 0.05, 'sine', 0.05, undefined, 0.04); },
  toggle: (on: boolean) => tone(on ? 660 : 440, 0.09, 'triangle', 0.12, on ? 990 : 330),
  confirm: () => { tone(740, 0.08, 'sine', 0.12); tone(1110, 0.12, 'sine', 0.1, undefined, 0.07); },
  warn: () => { tone(520, 0.16, 'sawtooth', 0.06, 390); tone(520, 0.16, 'sawtooth', 0.06, 390, 0.22); },
  boot: () => { tone(110, 0.9, 'sine', 0.18, 440); tone(1320, 0.25, 'sine', 0.05, 2640, 0.6); },
};
