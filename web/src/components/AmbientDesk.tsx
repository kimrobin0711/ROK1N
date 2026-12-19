import { useRef } from 'react';
import { ambient, DESK_H, DESK_W, type AmbientState, type Device } from '../lib/ambient';
import { effectsLevel, setupCanvas, useFrame } from '../lib/anim';

/**
 * Schreibtisch-Vorschau des AMBIENT STUDIO. Zeigt die von der Engine tatsächlich berechneten LED-Farben –
 * dieselben, die an die Geräte gehen. Geräte lassen sich verschieben, damit Effekte räumlich passen.
 */
export function AmbientDesk({ state, selected, onSelect, onMove, compact }: {
  state: AmbientState; selected?: string | null; onSelect?: (id: string | null) => void; onMove?: (id: string, x: number, y: number) => void; compact?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const k = useRef({ drag: null as null | { id: string; dx: number; dy: number; moved: boolean; x: number; y: number }, hover: null as string | null, view: { s: 1, ox: 0, oy: 0 } });

  useFrame(t => {
    const cv = ref.current; if (!cv || !cv.clientWidth) return;
    const fx = effectsLevel();
    const { ctx, w, h } = setupCanvas(cv, fx === 2 ? 2 : 1);
    ctx.clearRect(0, 0, w, h);
    const s = Math.min((w - 16) / DESK_W, (h - 16) / DESK_H);
    const ox = (w - DESK_W * s) / 2, oy = (h - DESK_H * s) / 2;
    k.current.view = { s, ox, oy };
    const X = (x: number) => ox + x * s, Y = (y: number) => oy + y * s;
    const frame = ambient.frame;
    const devs = state.devices.map(d => ({ d, p: k.current.drag?.id === d.id ? { ...d.placement, x: k.current.drag.x, y: k.current.drag.y } : d.placement }));

    // Tischplatte: tiefes Schwarz mit feinem Raster
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(80,140,170,0.06)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let gx = 0; gx <= DESK_W; gx += 10) { ctx.moveTo(X(gx), Y(0)); ctx.lineTo(X(gx), Y(DESK_H)); }
    for (let gy = 0; gy <= DESK_H; gy += 10) { ctx.moveTo(X(0), Y(gy)); ctx.lineTo(X(DESK_W), Y(gy)); }
    ctx.stroke();

    // Monitor (Odyssey G9, 32:9) als Kulisse – keine steuerbare Beleuchtung
    if (!compact) {
      ctx.save();
      ctx.beginPath(); ctx.moveTo(X(20), Y(14)); ctx.quadraticCurveTo(X(105), Y(2), X(190), Y(14)); ctx.lineTo(X(190), Y(19)); ctx.quadraticCurveTo(X(105), Y(7), X(20), Y(19)); ctx.closePath();
      ctx.fillStyle = 'rgba(20,28,34,.9)'; ctx.fill(); ctx.strokeStyle = 'rgba(140,170,190,.25)'; ctx.stroke();
      ctx.font = `${Math.max(9, 3.2 * s)}px 'Saira Semi Condensed', sans-serif`; ctx.fillStyle = 'rgba(140,160,175,.55)'; ctx.textAlign = 'center';
      ctx.fillText('Monitor · Rückbeleuchtung nur über das Monitormenü', X(105), Y(26));
      ctx.restore();
    }

    // Gehäuse um alle Geräte im PC
    const inCase = devs.filter(x => x.d.inCase);
    if (inCase.length) {
      const x0 = Math.min(...inCase.map(x => x.p.x)) - 5, y0 = Math.min(...inCase.map(x => x.p.y)) - 6, x1 = Math.max(...inCase.map(x => x.p.x + x.p.w)) + 5, y1 = Math.max(...inCase.map(x => x.p.y + x.p.h)) + 5;
      ctx.beginPath(); ctx.roundRect(X(x0), Y(y0), (x1 - x0) * s, (y1 - y0) * s, 6);
      ctx.fillStyle = 'rgba(8,14,18,.85)'; ctx.fill(); ctx.strokeStyle = 'rgba(140,180,200,.28)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.font = `${Math.max(9, 2.6 * s)}px 'Saira Semi Condensed', sans-serif`; ctx.fillStyle = 'rgba(140,160,175,.6)'; ctx.textAlign = 'left';
      ctx.fillText('PC-GEHÄUSE', X(x0) + 6, Y(y0) + 12);
    }

    // Lichtschein (additiv) – erst alle Geräte, dann die Körper darüber
    const col = (d: Device, i: number): [number, number, number] => { const c = frame?.colors[d.id]; return c && c.length >= i * 3 + 3 ? [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]] : [0, 0, 0]; };
    if (fx > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const { d, p } of devs) {
        if (!p.enabled) continue;
        const rad = (d.type === 'Keyboard' ? 4 : d.type === 'Mousemat' ? 7 : d.inCase ? 5 : 6) * s;
        const step = d.leds.length > 140 ? 2 : 1;
        for (let i = 0; i < d.leds.length; i += step) {
          const [, , , u, v] = d.leds[i]; const [r, g, b] = col(d, i);
          if (r + g + b < 12) continue;
          const cx = X(p.x + u * p.w), cy = Y(p.y + v * p.h);
          const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          gr.addColorStop(0, `rgba(${r},${g},${b},${fx === 2 ? 0.28 : 0.18})`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
          ctx.fillStyle = gr; ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
        }
      }
      ctx.restore();
    }

    for (const { d, p } of devs) {
      const x = X(p.x), y = Y(p.y), ww = p.w * s, hh = p.h * s;
      const sel = selected === d.id, hov = k.current.hover === d.id;
      ctx.globalAlpha = p.enabled ? 1 : 0.35;
      if (d.type === 'Keyboard' || d.type === 'Keypad') {
        ctx.beginPath(); ctx.roundRect(x - 2, y - 2, ww + 4, hh + 4, 4); ctx.fillStyle = '#05080b'; ctx.fill(); ctx.strokeStyle = 'rgba(160,190,210,.25)'; ctx.stroke();
        const mz = d.zones.find(z => z.kind === 'matrix');
        const kw = mz ? ww / mz.matrixWidth * 0.84 : Math.max(4, ww / 22), kh = mz ? hh / mz.matrixHeight * 0.8 : Math.max(4, hh / 6);
        d.leds.forEach(([, name, , u, v], i) => {
          const [r, g, b] = col(d, i); const cx = x + u * ww, cy = y + v * hh;
          const wide = /Leertaste|Space/i.test(name) ? 5 : /Enter|Umschalt|Shift|Rück|Backspace|Feststell|Caps|Tab/i.test(name) ? 1.6 : 1;
          ctx.beginPath(); ctx.roundRect(cx - kw * wide / 2, cy - kh / 2, kw * wide, kh, Math.min(3, kw * 0.18));
          ctx.fillStyle = `rgba(${r},${g},${b},${0.22 + 0.5 * Math.max(r, g, b) / 255})`; ctx.fill();
          ctx.strokeStyle = `rgba(${Math.min(255, r + 60)},${Math.min(255, g + 60)},${Math.min(255, b + 60)},0.85)`; ctx.lineWidth = 1; ctx.stroke();
        });
      } else if (d.type === 'Mousemat') {
        ctx.beginPath(); ctx.roundRect(x, y, ww, hh, 6); ctx.fillStyle = '#04070a'; ctx.fill();
        // LEDs entlang der Kante als leuchtende Abschnitte
        ctx.lineCap = 'round';
        d.leds.forEach(([, , , u, v], i) => {
          const [r, g, b] = col(d, i); const nx = d.leds[(i + 1) % d.leds.length];
          ctx.strokeStyle = `rgb(${r},${g},${b})`; ctx.lineWidth = Math.max(2, 1.1 * s);
          if (fx === 2) { ctx.shadowColor = `rgb(${r},${g},${b})`; ctx.shadowBlur = 8; }
          ctx.beginPath(); ctx.moveTo(x + u * ww, y + v * hh); ctx.lineTo(x + nx[3] * ww, y + nx[4] * hh); ctx.stroke();
        });
        ctx.shadowBlur = 0;
      } else {
        // Lüfter/Kühler (Ringe), Streifen, Mainboard usw.: LEDs als leuchtende Punkte
        if (d.type !== 'LedStrip') { ctx.beginPath(); ctx.roundRect(x, y, ww, hh, 3); ctx.fillStyle = 'rgba(10,16,20,.9)'; ctx.fill(); ctx.strokeStyle = 'rgba(140,180,200,.2)'; ctx.stroke(); }
        const dot = Math.max(1.4, Math.min(1.1 * s, Math.min(ww, hh) / Math.max(6, Math.sqrt(d.leds.length) * 3)));
        d.leds.forEach(([, , , u, v], i) => {
          const [r, g, b] = col(d, i);
          ctx.beginPath(); ctx.arc(x + u * ww, y + v * hh, dot, 0, Math.PI * 2);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          if (fx === 2 && r + g + b > 30) { ctx.shadowColor = `rgb(${r},${g},${b})`; ctx.shadowBlur = 6; }
          ctx.fill(); ctx.shadowBlur = 0;
        });
      }
      ctx.globalAlpha = 1;
      if (sel || hov) {
        ctx.setLineDash(sel ? [] : [4, 3]); ctx.strokeStyle = sel ? '#E6F6FF' : 'rgba(0,229,255,.6)'; ctx.lineWidth = sel ? 1.5 : 1;
        ctx.strokeRect(x - 5, y - 5, ww + 10, hh + 10); ctx.setLineDash([]);
      }
      if (!compact) {
        ctx.font = `600 ${Math.max(10, 2.6 * s)}px 'Saira Semi Condensed', sans-serif`; ctx.textAlign = 'left';
        ctx.fillStyle = sel ? '#E6F6FF' : 'rgba(180,200,215,.75)';
        const label = (d.simulated ? '◇ ' : '') + d.name;
        if (!d.inCase || sel || hov) ctx.fillText(label.length > 34 ? label.slice(0, 32) + '…' : label, x, y + hh + Math.max(12, 4 * s));
      }
    }
    if (!state.devices.length) {
      ctx.font = "15px 'Saira Semi Condensed', sans-serif"; ctx.fillStyle = 'rgba(160,180,195,.8)'; ctx.textAlign = 'center';
      ctx.fillText('Noch keine RGB-Geräte gefunden – siehe „Geräte“: OpenRGB verbinden oder die Simulation einschalten.', w / 2, h / 2);
    }
    void t;
  });

  const hit = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect(); const { s, ox, oy } = k.current.view;
    const x = (e.clientX - r.left - ox) / s, y = (e.clientY - r.top - oy) / s;
    // kleinste Fläche gewinnt (Geräte im Gehäuse liegen übereinander)
    const c = state.devices.filter(d => x >= d.placement.x - 2 && x <= d.placement.x + d.placement.w + 2 && y >= d.placement.y - 2 && y <= d.placement.y + d.placement.h + 2)
      .sort((a, b) => a.placement.w * a.placement.h - b.placement.w * b.placement.h)[0];
    return { d: c, x, y };
  };

  return <canvas ref={ref} className={`amb-desk${compact ? ' compact' : ''}`} role="img" aria-label="Schreibtisch-Vorschau mit den aktuell berechneten LED-Farben"
    onPointerDown={e => {
      const { d, x, y } = hit(e);
      if (!d) { onSelect?.(null); return; }
      if (onMove) { k.current.drag = { id: d.id, dx: x - d.placement.x, dy: y - d.placement.y, moved: false, x: d.placement.x, y: d.placement.y }; e.currentTarget.setPointerCapture(e.pointerId); }
      else onSelect?.(d.id);
    }}
    onPointerMove={e => {
      const g = k.current.drag; const { x, y, d } = hit(e);
      if (g) { const nx = Math.round((x - g.dx) * 2) / 2, ny = Math.round((y - g.dy) * 2) / 2; if (Math.abs(nx - g.x) + Math.abs(ny - g.y) > 0.5) g.moved = true; g.x = nx; g.y = ny; e.currentTarget.style.cursor = 'grabbing'; return; }
      k.current.hover = d?.id ?? null; e.currentTarget.style.cursor = d ? (onMove ? 'grab' : 'pointer') : 'default';
    }}
    onPointerUp={() => {
      const g = k.current.drag; k.current.drag = null; if (!g) return;
      if (g.moved) onMove?.(g.id, g.x, g.y); else onSelect?.(g.id);
    }}
    onPointerLeave={() => { k.current.hover = null; }} />;
}
