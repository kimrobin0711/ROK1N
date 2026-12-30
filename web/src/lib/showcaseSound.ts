// Optionales Sounddesign für den Showcase: leise, synthetisch erzeugt (WebAudio), keine Audiodateien, keine Aufnahme.
// Standardmäßig aus; startet nur nach ausdrücklicher Aktivierung (Klick = Nutzergeste).
let ctx: AudioContext | null = null; let pad: { stop: () => void } | null = null; let master: GainNode | null = null;

function ensure() {
  if (!ctx) { ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = 0.0; master.connect(ctx.destination); }
  return ctx;
}
function startPad() {
  const c = ensure(); if (pad) return;
  const g = c.createGain(); g.gain.value = 0.018; g.connect(master!);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.connect(g);
  const os = [55, 82.4, 110.3].map((f, k) => { const o = c.createOscillator(); o.type = k === 2 ? 'triangle' : 'sine'; o.frequency.value = f; o.detune.value = (k - 1) * 6; o.connect(lp); o.start(); return o; });
  const lfo = c.createOscillator(); lfo.frequency.value = 0.07; const lg = c.createGain(); lg.gain.value = 160; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
  pad = { stop: () => { const t = c.currentTime; g.gain.setTargetAtTime(0, t, 0.4); setTimeout(() => { os.forEach(o => o.stop()); lfo.stop(); g.disconnect(); }, 1600); } };
}
export const showcaseSound = {
  enable(on: boolean) {
    if (!on) { if (master && ctx) master.gain.setTargetAtTime(0, ctx.currentTime, 0.3); pad?.stop(); pad = null; return; }
    try { const c = ensure(); void c.resume(); startPad(); master!.gain.setTargetAtTime(0.9, c.currentTime, 0.8); } catch { /* kein Audio verfügbar */ }
  },
  /** weicher Übergang: gefiltertes Rauschen, das an- und abschwillt */
  transition() {
    if (!ctx || !master || !pad) return;
    const c = ctx, n = c.sampleRate * 1.6, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (let k = 0; k < n; k++) d[k] = (Math.random() * 2 - 1) * Math.sin(Math.PI * k / n) ** 2;
    const src = c.createBufferSource(); src.buffer = buf; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(300, c.currentTime); bp.frequency.exponentialRampToValueAtTime(1800, c.currentTime + 1.2);
    const g = c.createGain(); g.gain.value = 0.05; src.connect(bp); bp.connect(g); g.connect(master); src.start();
  },
};
