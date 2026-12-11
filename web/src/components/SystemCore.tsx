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
 */
export function SystemCore({ compact = false }: { compact?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = themeById(useUi().theme);
  const st = useRef({ I: 0, H: 0, cpu: 0, gpu: 0, ram: 0, crit: 0, rot: 0, rot2: 0, phase: 0, particles: [] as Particle[], spawn: 0, glyphs: [] as string[] });

  useFrame((t, dt) => {
    const c = ref.current; if (!c || c.clientWidth === 0) return;
    const s = store.snapshot;
    const th = serverSettings.get()?.thresholds ?? DEFAULT_THRESHOLDS;
    const k = st.current;
    const cpu = s?.cpu?.load, gpu = s?.gpus[0]?.load, ram = s?.memory?.load;
    const targetI = Math.max(has(cpu) ? cpu : 0, has(gpu) ? gpu : 0) / 100;
    const heat = (v: number | undefined, w: number, cr: number) => (has(v) ? Math.max(0, Math.min(1, (v - (w - 25)) / (cr - (w - 25)))) : 0);
    const targetH = Math.max(heat(s?.cpu?.packageTemp, th.cpuTempWarn, th.cpuTempCritical), heat(s?.gpus[0]?.temp, th.gpuTempWarn, th.gpuTempCritical), heat(s?.gpus[0]?.hotspotTemp, th.gpuHotspotWarn, th.gpuHotspotCritical));
    const crit = s?.alerts.some(a => a.severity === 'Critical') ? 1 : 0;
    const ease = 1 - Math.exp(-dt * 2.2);
    k.I += (targetI - k.I) * ease; k.H += (targetH - k.H) * ease; k.crit += (crit - k.crit) * ease;
    k.cpu += ((has(cpu) ? cpu : 0) / 100 - k.cpu) * ease; k.gpu += ((has(gpu) ? gpu : 0) / 100 - k.gpu) * ease; k.ram += ((has(ram) ? ram : 0) / 100 - k.ram) * ease;
    k.rot += dt * (0.05 + k.I * 0.6); k.rot2 -= dt * (0.08 + k.I * 1.1);
    k.phase += dt * Math.PI * 2 * (0.22 + k.I * 1.1);

    const lvl = effectsLevel();
    const { ctx, w, h } = setupCanvas(c, lvl === 2 ? 2 : 1);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const R = Math.min(w, h) * (compact ? 0.46 : 0.43);
    const pulse = 1 + Math.sin(k.phase) * (0.012 + k.I * 0.025);
    const base = theme.c.a1, sec = theme.c.a3, tert = theme.c.a2;
    const col = mix(base, theme.c.hot, k.H * 0.85);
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

    // Lastbögen: CPU, GPU, RAM
    const arcs: [number, string, number][] = [[k.cpu, base, 0.86], [k.gpu, sec, 0.785], [k.ram, tert, 0.71]];
    for (const [v, c2, rr] of arcs) {
      const r = R * rr; const lw = Math.max(3, R * 0.035);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = rgba(theme.c.line, 1); ctx.lineWidth = lw;
      ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, Math.PI * 1.5); ctx.stroke();
      if (v > 0.002) {
        const end = -Math.PI / 2 + v * Math.PI * 2 * 0.999;
        const ac = mix(c2, theme.c.hot, k.H * 0.5);
        if (glow > 0) { ctx.strokeStyle = rgba(ac, 0.18 * glow); ctx.lineWidth = lw * 3.2; ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, end); ctx.stroke(); ctx.lineWidth = lw; }
        ctx.strokeStyle = ac; ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, end); ctx.stroke();
      }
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

    // Kern
    const cr = R * 0.44;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
    g.addColorStop(0, rgba(mix(col, '#ffffff', 0.2), 0.20 + k.I * 0.22));
    g.addColorStop(0.7, rgba(col, 0.06 + k.I * 0.08));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, cr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = rgba(col, 0.45); ctx.lineWidth = 1;
    if (style === 'hex') { poly(ctx, 6, cr); ctx.stroke(); } else { ctx.beginPath(); ctx.arc(0, 0, cr, 0, Math.PI * 2); ctx.stroke(); }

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
