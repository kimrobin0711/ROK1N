import { useRef } from 'react';
import { effectsLevel, setupCanvas, useFrame } from '../lib/anim';
import { store } from '../lib/store';
import { useUi } from '../lib/ui';
import { mix, rgba, themeById } from '../lib/themes';
import { DEFAULT_THRESHOLDS, serverSettings } from '../lib/metrics';
import { has } from '../lib/format';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }

const GLYPHS = '0123456789ABCDEF<>/\\|=+*#';

/**
 * Der animierte System-Core. Reagiert ausschließlich auf echte Messwerte:
 *  • Intensität = max(CPU-, GPU-Auslastung) → Puls-Frequenz, Rotation, Partikelrate
 *  • Hitze = Temperatur relativ zu den konfigurierten Grenzwerten → Farbverschiebung Richtung Warnfarbe
 *  • Kritischer Zustand (Alarm „Critical“) → rotierender Warnring
 * Fehlen Werte, bleibt der Core ruhig (keine erfundene Aktivität).
 * Zustände: Leerlauf (ruhig atmend), Last (schneller), Gaming (Akzent der GPU dominiert), Warnung (Warnfarbe, Teilring).
 * Energieimpulse laufen auf den Lastbögen; ihre Geschwindigkeit entspricht der gemessenen Auslastung.
 */
export type CoreMode = 'idle' | 'load' | 'gaming' | 'warning';
export function coreMode(s: typeof store.snapshot): CoreMode {
  if (s?.alerts.some(a => a.severity !== 'Info')) return 'warning';
  if (s?.activeSession) return 'gaming';
  return Math.max(s?.cpu?.load ?? 0, s?.gpus[0]?.load ?? 0) > 35 ? 'load' : 'idle';
}
/** thermische Farbe 0..1 (kalt → warm → heiß) für die Temperaturringe */
const tcol = (x: number, base: string, hot: string) => (x < 0.6 ? mix(base, '#3CF0B0', x / 0.6 * 0.35) : x < 0.85 ? mix('#FFC23A', '#FF7A1A', (x - 0.6) / 0.25) : mix('#FF7A1A', hot, (x - 0.85) / 0.15));

/**
 * hero = System-Core 3.0 (Cockpit-Mitte): zusätzlich räumliche Orbitalbahnen (Datenfluss je Komponente, Tempo ∝ Last),
 * Temperatur-Halbringe links CPU / rechts GPU mit Skala und Warnmarke, Sensorabdeckungs-Ring.
 */
export function SystemCore({ compact = false, hero = false }: { compact?: boolean; hero?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = themeById(useUi().theme);
  const st = useRef({ I: 0, H: 0, cpu: 0, gpu: 0, ram: 0, pw: 0, crit: 0, warn: 0, game: 0, rot: 0, rot2: 0, phase: 0, pulse: [0, 0.33, 0.66], particles: [] as Particle[], spawn: 0, glyphs: [] as string[], orb: [0, 2.1, 4.2], ct: 0, gt: 0, tilt: 0 });

  useFrame((t, dt) => {
    const c = ref.current; if (!c || c.clientWidth === 0) return;
    const s = store.snapshot;
    const th = s?.thresholds ?? serverSettings.get()?.thresholds ?? DEFAULT_THRESHOLDS;
    const k = st.current;
    const cpu = s?.cpu?.load, gpu = s?.gpus[0]?.load, ram = s?.memory?.load;
    const targetI = Math.max(has(cpu) ? cpu : 0, has(gpu) ? gpu : 0) / 100;
    const heat = (v: number | undefined, w: number, cr: number) => (has(v) ? Math.max(0, Math.min(1, (v - (w - 25)) / (cr - (w - 25)))) : 0);
    const targetH = Math.max(heat(s?.cpu?.packageTemp, th.cpuTempWarn, th.cpuTempCritical), heat(s?.gpus[0]?.temp, th.gpuTempWarn, th.gpuTempCritical), heat(s?.gpus[0]?.hotspotTemp, th.gpuHotspotWarn, th.gpuHotspotCritical));
    const crit = s?.alerts.some(a => a.severity === 'Critical') ? 1 : 0;
    const mode = coreMode(s);
    const pwr = s?.power?.estimatedTotalW;
    const ease = 1 - Math.exp(-dt * 2.2);
    k.I += (targetI - k.I) * ease; k.H += (targetH - k.H) * ease; k.crit += (crit - k.crit) * ease;
    k.warn += ((mode === 'warning' ? 1 : 0) - k.warn) * ease; k.game += ((mode === 'gaming' ? 1 : 0) - k.game) * ease;
    k.pw += ((has(pwr) ? Math.min(1, pwr / Math.max(100, th.powerWarnW)) : 0) - k.pw) * ease;
    k.cpu += ((has(cpu) ? cpu : 0) / 100 - k.cpu) * ease; k.gpu += ((has(gpu) ? gpu : 0) / 100 - k.gpu) * ease; k.ram += ((has(ram) ? ram : 0) / 100 - k.ram) * ease;
    k.rot += dt * (0.05 + k.I * 0.6 + k.game * 0.25); k.rot2 -= dt * (0.08 + k.I * 1.1 + k.game * 0.4);
    k.phase += dt * Math.PI * 2 * (0.22 + k.I * 1.1);

    const lvl = effectsLevel();
    const { ctx, w, h } = setupCanvas(c, lvl === 2 ? 2 : 1);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const R = Math.min(w, h) * (compact ? 0.46 : hero ? 0.34 : 0.43);
    const pulse = 1 + Math.sin(k.phase) * (0.012 + k.I * 0.025);
    const base = theme.c.a1, sec = theme.c.a3, tert = theme.c.a2;
    const col = mix(mix(base, sec, k.game * 0.45), theme.c.hot, Math.max(k.H * 0.85, k.warn * 0.35));
    const glow = theme.glow;
    const style = theme.core;

    // Aura
    const aura = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.35);
    aura.addColorStop(0, rgba(col, (0.10 + k.I * 0.14) * glow));
    aura.addColorStop(0.55, rgba(mix(col, sec, 0.5), (0.04 + k.I * 0.05) * glow));
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura; ctx.fillRect(0, 0, w, h);

    ctx.save(); ctx.translate(cx, cy); ctx.scale(pulse, pulse);

    // Außenring mit Teilung
    ctx.save(); ctx.rotate(k.rot);
    if (style === 'hex' || style === 'monolith') {
      ctx.strokeStyle = rgba(col, style === 'monolith' ? 0.5 : 0.65); ctx.lineWidth = 1;
      poly(ctx, 6, R); ctx.stroke();
      if (style === 'hex') { ctx.rotate(Math.PI / 6); ctx.strokeStyle = rgba(sec, 0.35); poly(ctx, 6, R * 0.94); ctx.stroke(); }
    } else if (style === 'glyph') {
      if (k.glyphs.length === 0 || Math.random() < 0.08) k.glyphs = Array.from({ length: 48 }, () => GLYPHS[(Math.random() * GLYPHS.length) | 0]);
      ctx.fillStyle = rgba(col, 0.75); ctx.font = `${Math.max(9, R * 0.075)}px Consolas, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      k.glyphs.forEach((g, i) => { const a = (i / 48) * Math.PI * 2; ctx.save(); ctx.rotate(a); ctx.fillText(g, 0, -R); ctx.restore(); });
    } else {
      const n = 120;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2; const major = i % 10 === 0;
        const r0 = R - (major ? 9 : 4);
        ctx.strokeStyle = rgba(major ? col : theme.c.dim, major ? 0.9 : 0.5);
        ctx.lineWidth = major ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R); ctx.stroke();
      }
    }
    ctx.restore();

    // Leistungsring (geschätzter Systemverbrauch relativ zur Warnschwelle) – feine Linie außerhalb der Teilung
    if (!compact && has(pwr)) {
      const r = R * 1.045, a0 = -Math.PI / 2;
      ctx.lineWidth = 1.2; ctx.strokeStyle = rgba(theme.c.line, 1); ctx.beginPath(); ctx.arc(0, 0, r, a0, a0 + Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = rgba(mix(tert, theme.c.hot, Math.max(0, k.pw - 0.8) * 5), 0.9); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, r, a0, a0 + k.pw * Math.PI * 2); ctx.stroke();
    }

    // Lastbögen: CPU, GPU, RAM – mit Skala (alle 10 %, beschriftet bei 25/50/75) und Energieimpulsen
    const arcs: [number, string, number, string][] = [[k.cpu, base, 0.86, 'CPU'], [k.gpu, sec, 0.785, 'GPU'], [k.ram, tert, 0.71, 'RAM']];
    const big = !compact && R > 110;
    if (big) {
      const rs = R * 0.905;
      ctx.font = `${Math.max(9, Math.round(R * 0.045))}px 'Chakra Petch', sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < 40; i++) {
        const a = -Math.PI / 2 + (i / 40) * Math.PI * 2, major = i % 10 === 0, mid = i % 4 === 0;
        const r0 = rs - (major ? 6 : mid ? 4 : 2);
        ctx.strokeStyle = rgba(theme.c.dim, major ? 0.9 : 0.45); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * rs, Math.sin(a) * rs); ctx.stroke();
        if (major && i > 0) { ctx.fillStyle = rgba(theme.c.dim, 0.95); ctx.fillText(String(i * 2.5), Math.cos(a) * (rs + R * 0.05), Math.sin(a) * (rs + R * 0.05)); }
      }
    }
    arcs.forEach(([v, c2, rr, label], ai) => {
      const r = R * rr; const lw = Math.max(3, R * 0.035);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = rgba(theme.c.line, 1); ctx.lineWidth = lw;
      ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, Math.PI * 1.5); ctx.stroke();
      if (v > 0.002) {
        const end = -Math.PI / 2 + v * Math.PI * 2 * 0.999;
        const ac = mix(c2, theme.c.hot, k.H * 0.5);
        if (glow > 0) { ctx.strokeStyle = rgba(ac, 0.18 * glow); ctx.lineWidth = lw * 3.2; ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, end); ctx.stroke(); ctx.lineWidth = lw; }
        ctx.strokeStyle = ac; ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, end); ctx.stroke();
        // Energieimpuls: läuft vom Start bis zum aktuellen Wert, Tempo ∝ Auslastung (bei 0 % steht er)
        k.pulse[ai] = (k.pulse[ai] + dt * (0.15 + v * 1.4)) % 1;
        const pa = -Math.PI / 2 + v * Math.PI * 2 * k.pulse[ai];
        const pr = ctx.createRadialGradient(Math.cos(pa) * r, Math.sin(pa) * r, 0, Math.cos(pa) * r, Math.sin(pa) * r, lw * 2.4);
        pr.addColorStop(0, rgba(mix(ac, '#ffffff', 0.6), 0.95)); pr.addColorStop(1, rgba(ac, 0));
        ctx.fillStyle = pr; ctx.beginPath(); ctx.arc(Math.cos(pa) * r, Math.sin(pa) * r, lw * 2.4, 0, Math.PI * 2); ctx.fill();
      }
      if (big) {
        // Beschriftung links vom Startpunkt (12 Uhr)
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = rgba(c2, 0.9);
        ctx.font = `600 ${Math.max(9, Math.round(R * 0.042))}px 'Chakra Petch', sans-serif`;
        ctx.fillText(label, -lw * 1.2, -r);
      }
    });

    // Warnzustand: pulsierender Teilring in Warnfarbe (ohne kritischen Alarm)
    if (k.warn > 0.02 && k.crit < 0.5) {
      ctx.save(); ctx.rotate(k.rot * 0.5);
      ctx.strokeStyle = rgba(theme.c.hot, k.warn * (0.25 + 0.25 * Math.sin(t * 2.2))); ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, R * 1.09, i * Math.PI * 2 / 3, i * Math.PI * 2 / 3 + 0.5); ctx.stroke(); }
      ctx.restore();
    }

    // Gegenläufiger Segmentring / Blende
    ctx.save(); ctx.rotate(k.rot2);
    const ir = R * 0.6;
    if (style === 'iris') {
      const open = 0.35 + k.I * 0.5;
      for (let i = 0; i < 8; i++) {
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = rgba(i % 2 ? sec : col, 0.55); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(ir * 0.35, 0, ir * (0.7 + open * 0.2), Math.PI * 0.6, Math.PI * 1.15); ctx.stroke();
      }
    } else if (style !== 'monolith') {
      const segs = style === 'hex' ? 6 : 8;
      ctx.lineWidth = Math.max(2, R * 0.02);
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2 + 0.08, a1 = ((i + 0.62) / segs) * Math.PI * 2;
        ctx.strokeStyle = rgba(i % 2 ? sec : col, 0.4 + k.I * 0.45);
        ctx.beginPath(); ctx.arc(0, 0, ir, a0, a1); ctx.stroke();
      }
    }
    ctx.restore();


    // ---------- Core 3.0: Orbitalbahnen (Rückseite) ----------
    const orbits: [number, number, string, number | undefined][] = [[1.18, 0.32, base, cpu], [1.3, -0.5, sec, gpu], [1.42, 1.15, tert, ram]];
    const drawOrbit = (front: boolean) => {
      if (!hero) return;
      orbits.forEach(([rr, rot0, oc, load], i) => {
        const rx = R * rr, ry = R * rr * 0.26; const rot = rot0 + Math.sin(t * 0.05 + i) * 0.04;
        ctx.save(); ctx.rotate(rot);
        ctx.strokeStyle = rgba(oc, front ? 0.32 : 0.12); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); ctx.stroke();
        // Datenpakete: Anzahl und Tempo aus der echten Auslastung; ohne Messwert keine Bewegung
        if (has(load) && lvl > 0) {
          const v = Math.max(0, Math.min(1, load / 100));
          k.orb[i] = (k.orb[i] + dt * (0.12 + v * 1.6)) % (Math.PI * 2);
          const n = 1 + Math.round(v * 5);
          for (let j = 0; j < n; j++) {
            const a = k.orb[i] + (j / n) * Math.PI * 2; const sa = Math.sin(a);
            if ((sa >= 0) !== front) continue;
            const px = Math.cos(a) * rx, py = sa * ry, z = 0.55 + 0.45 * sa;
            const pg = ctx.createRadialGradient(px, py, 0, px, py, 5 + z * 5);
            pg.addColorStop(0, rgba(mix(oc, '#ffffff', 0.5), 0.9 * z)); pg.addColorStop(1, rgba(oc, 0));
            ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(px, py, 5 + z * 5, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.restore();
      });
    };
    drawOrbit(false);

    // ---------- Core 3.0: Temperatur-Halbringe (links CPU, rechts GPU) ----------
    if (hero) {
      const ctT = s?.cpu?.packageTemp, gtT = s?.gpus[0]?.temp;
      const rel = (v: number | undefined, crit: number) => (has(v) ? Math.max(0, Math.min(1, (v - 20) / (crit - 20))) : 0);
      k.ct += (rel(ctT, th.cpuTempCritical) - k.ct) * ease; k.gt += (rel(gtT, th.gpuTempCritical) - k.gt) * ease;
      const rT = R * 1.11, lw = Math.max(2, R * 0.018);
      const half = (left: boolean, x: number, v: number | undefined, warn: number, crit: number, label: string) => {
        // links: von unten (90°) über 180° nach oben (270°); rechts: von unten (90°) gegen den Uhrzeigersinn nach oben (-90°)
        const a0 = Math.PI / 2 + (left ? 0.08 : -0.08), span = Math.PI - 0.16;
        const at = (f: number) => (left ? a0 + f * span : a0 - f * span);
        ctx.lineWidth = lw; ctx.strokeStyle = rgba(theme.c.line, 1);
        ctx.beginPath(); ctx.arc(0, 0, rT, Math.min(at(0), at(1)), Math.max(at(0), at(1))); ctx.stroke();
        // Skala: alle 10 °C ab 20 °C, Warn- und kritische Marke
        for (let d = 20; d <= crit; d += 10) {
          const a = at((d - 20) / (crit - 20)); const major = d % 20 === 0;
          ctx.strokeStyle = rgba(theme.c.dim, major ? 0.8 : 0.4); ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(Math.cos(a) * (rT + lw), Math.sin(a) * (rT + lw)); ctx.lineTo(Math.cos(a) * (rT + lw + (major ? 7 : 4)), Math.sin(a) * (rT + lw + (major ? 7 : 4))); ctx.stroke();
        }
        for (const [mk, c3] of [[warn, '#FFC23A'], [crit, theme.c.hot]] as [number, string][]) {
          const a = at((mk - 20) / (crit - 20));
          ctx.strokeStyle = c3; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(Math.cos(a) * (rT - lw * 1.6), Math.sin(a) * (rT - lw * 1.6)); ctx.lineTo(Math.cos(a) * (rT + lw * 1.6), Math.sin(a) * (rT + lw * 1.6)); ctx.stroke();
        }
        if (x > 0.003) {
          // Farbe aus der (geglätteten) Temperatur relativ zu den Grenzwerten: bis 15 °C unter Warnung kühl, dann warm, ab Warnung heiß
          const te = 20 + x * (crit - 20);
          const c4 = tcol(te < warn - 15 ? (te - 20) / Math.max(1, warn - 35) * 0.6 : te < warn ? 0.6 + (te - (warn - 15)) / 15 * 0.25 : 0.85 + Math.min(1, (te - warn) / Math.max(1, crit - warn)) * 0.15, base, theme.c.hot);
          if (glow > 0) { ctx.strokeStyle = rgba(c4, 0.2 * glow); ctx.lineWidth = lw * 3; ctx.beginPath(); ctx.arc(0, 0, rT, Math.min(at(0), at(x)), Math.max(at(0), at(x))); ctx.stroke(); }
          ctx.strokeStyle = c4; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(0, 0, rT, Math.min(at(0), at(x)), Math.max(at(0), at(x))); ctx.stroke();
        }
        // Beschriftung außen unten (die Mitte bleibt frei für die Datenleitungen)
        const fs = Math.max(11, Math.round(R * 0.06));
        const la = at(0.12);
        const lx = Math.cos(la) * (rT + lw + 14), ly = Math.sin(la) * (rT + lw + 14);
        ctx.textAlign = left ? 'right' : 'left'; ctx.textBaseline = 'middle';
        ctx.font = `600 ${Math.round(fs * 0.72)}px 'Chakra Petch', sans-serif`; ctx.fillStyle = rgba(theme.c.dim, 0.95);
        ctx.fillText(`${label} °C`, lx, ly - fs * 0.8);
        ctx.font = `500 ${fs}px 'Chakra Petch', sans-serif`; ctx.fillStyle = has(v) ? (v >= warn ? theme.c.hot : theme.c.ink) : theme.c.dim;
        ctx.fillText(has(v) ? `${Math.round(v)}` : '—', lx, ly + fs * 0.3);
      };
      half(true, k.ct, ctT, th.cpuTempWarn, th.cpuTempCritical, 'CPU');
      half(false, k.gt, gtT, th.gpuTempWarn, th.gpuTempCritical, 'GPU');
      // Sensorabdeckung: feiner Punktring innen (beleuchteter Anteil = Abdeckung)
      const cov = s?.health?.coverage;
      if (cov && cov.expected > 0) {
        const n = 72, lit = Math.round(n * cov.present / cov.expected), rc = R * 0.52;
        for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; ctx.fillStyle = rgba(i < lit ? tert : theme.c.dim, i < lit ? 0.75 : 0.25); ctx.fillRect(Math.cos(a) * rc - 1, Math.sin(a) * rc - 1, 2, 2); }
      }
    }

    // Kern
    const cr = R * 0.44;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
    g.addColorStop(0, rgba(mix(col, '#ffffff', 0.2), 0.20 + k.I * 0.22));
    g.addColorStop(0.7, rgba(col, 0.06 + k.I * 0.08));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, cr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = rgba(col, 0.45); ctx.lineWidth = 1;
    if (style === 'hex') { poly(ctx, 6, cr); ctx.stroke(); } else { ctx.beginPath(); ctx.arc(0, 0, cr, 0, Math.PI * 2); ctx.stroke(); }
    drawOrbit(true);

    // Kritischer Warnring
    if (k.crit > 0.02) {
      ctx.save(); ctx.rotate(-k.rot * 3);
      ctx.setLineDash([R * 0.08, R * 0.05]); ctx.lineWidth = 2;
      ctx.strokeStyle = rgba(theme.c.hot, k.crit * (0.5 + 0.5 * Math.abs(Math.sin(t * 3))));
      ctx.beginPath(); ctx.arc(0, 0, R * 1.06, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]); ctx.restore();
    }
    ctx.restore();

    // Partikel (nur bei voller/reduzierter Effektstufe, Rate proportional zur echten Last)
    if (lvl > 0 && theme.particles !== 'none') {
      const rate = (theme.particles === 'dust' ? 3 : 4) + k.I * (lvl === 2 ? 70 : 22);
      k.spawn += rate * dt;
      while (k.spawn >= 1) {
        k.spawn -= 1;
        const a = Math.random() * Math.PI * 2;
        const r0 = cr * (0.9 + Math.random() * 0.2);
        const sp = R * (0.25 + k.I * 0.9) * (0.6 + Math.random() * 0.6);
        const p: Particle = { x: cx + Math.cos(a) * r0, y: cy + Math.sin(a) * r0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.9 + Math.random() * 1.1, size: 0.8 + Math.random() * 1.6 };
        if (theme.particles === 'rain') { p.x = cx + (Math.random() - 0.5) * R * 2.4; p.y = cy - R * 1.2; p.vx = 0; p.vy = R * (0.5 + k.I); }
        if (theme.particles === 'snow') { p.vx *= 0.25; p.vy = Math.abs(p.vy) * 0.3 + 10; }
        if (theme.particles === 'embers') { p.vy = -Math.abs(p.vy) * 0.8; p.vx *= 0.4; }
        if (k.particles.length < 260) k.particles.push(p);
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = k.particles.length - 1; i >= 0; i--) {
        const p = k.particles[i];
        p.life += dt; if (p.life > p.max) { k.particles.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (theme.particles === 'embers') p.vx += (Math.random() - 0.5) * 30 * dt;
        const a = 1 - p.life / p.max;
        ctx.fillStyle = rgba(theme.particles === 'rain' ? theme.c.a1 : mix(col, sec, Math.random() * 0.3), a * 0.9);
        if (theme.particles === 'rain') ctx.fillRect(p.x, p.y, 1, 6); else ctx.fillRect(p.x, p.y, p.size, p.size);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  });

  return <canvas ref={ref} className="core-canvas" aria-hidden="true" />;
}

function poly(ctx: CanvasRenderingContext2D, n: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2 - Math.PI / 2; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
}
