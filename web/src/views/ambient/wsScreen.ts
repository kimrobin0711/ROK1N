import type { AmbientState } from '../../lib/ambient';
import { drawScreen } from './DeviceViews';

/** Monitorinhalt im Ambient-Arbeitsplatz – Foto- und 3D-Ansicht teilen dieselbe Wahl. Standard: ruhiges Hintergrundbild ohne Messwerte. */
export type WsScreen = 'off' | 'wallpaper' | 'command' | 'live';
const KEY = 'rok1n.ws.screen';
export function loadWsScreen(): WsScreen { try { const v = localStorage.getItem(KEY); return v === 'off' || v === 'command' || v === 'live' ? v : 'wallpaper'; } catch { return 'wallpaper'; } }
export function saveWsScreen(v: WsScreen) { try { localStorage.setItem(KEY, v); } catch { /* egal */ } }

/** aus (OLED-Schwarz), Hintergrundbild (ruhiger Verlauf in den Akzentfarben), Command Center, Live-Vorschau */
export function drawWs(scr: HTMLCanvasElement, st: AmbientState, m: WsScreen, live: { w: number; h: number; rgb: Uint8Array } | null) {
  const x = scr.getContext('2d')!; const W = scr.width, H = scr.height;
  if (m === 'command') { drawScreen(scr, st, 'command'); return; }
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  if (m === 'wallpaper') {
    const cs = getComputedStyle(document.documentElement); const a1 = cs.getPropertyValue('--a1').trim() || '#00e5ff', a2 = cs.getPropertyValue('--a2').trim() || '#7c4dff';
    const g = x.createLinearGradient(0, H, W, 0); g.addColorStop(0, '#020308'); g.addColorStop(0.45, a2 + '55'); g.addColorStop(0.7, a1 + '33'); g.addColorStop(1, '#020308');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    const r = x.createRadialGradient(W * 0.62, H * 0.58, 0, W * 0.62, H * 0.58, H * 1.1); r.addColorStop(0, a1 + '40'); r.addColorStop(1, '#00000000'); x.fillStyle = r; x.fillRect(0, 0, W, H);
  } else if (m === 'live' && live) {
    const t = document.createElement('canvas'); t.width = live.w; t.height = live.h; const tx = t.getContext('2d')!; const id = tx.createImageData(live.w, live.h);
    for (let i = 0; i < live.w * live.h; i++) { id.data[i * 4] = live.rgb[i * 3]; id.data[i * 4 + 1] = live.rgb[i * 3 + 1]; id.data[i * 4 + 2] = live.rgb[i * 3 + 2]; id.data[i * 4 + 3] = 255; }
    tx.putImageData(id, 0, 0); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(t, 0, 0, W, H);
  }
}
