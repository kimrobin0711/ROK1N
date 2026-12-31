import { useEffect, useState } from 'react';

/** Namensschild auf dem Monitorfuß (Etikett 54 × 25 mm): ein-/ausblendbar, in Foto- und 3D-Ansicht dieselbe Einstellung */
const KEY = 'rok1n.ws.nameplate'; const subs = new Set<() => void>();
export const NAMEPLATE = { first: 'ROBIN', last: 'Treutner', company: 'SoftMate GmbH', team: 'Consulting', w: 0.054, h: 0.025, /** Lage auf der Fußplatte (m, von der Monitormitte) */ x: 0.1240, y: -0.0795, z: 0.0113 };
export function getNameplate(): boolean { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } }
export function setNameplate(v: boolean) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* egal */ } subs.forEach(f => f()); }
export function useNameplate(): boolean { const [v, s] = useState(getNameplate); useEffect(() => { const f = () => s(getNameplate()); subs.add(f); return () => { subs.delete(f); }; }, []); return v; }

export function drawNameplate(): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 500; const x = c.getContext('2d')!; const f = '"Segoe UI", Aptos, Arial, sans-serif';
  x.beginPath(); x.roundRect(4, 4, 1072, 492, 34); x.fillStyle = '#eceae8'; x.fill(); x.save(); x.clip();
  x.fillStyle = '#3f8f3a'; x.fillRect(0, 418, 1080, 42); x.restore();
  x.fillStyle = '#121212'; x.textBaseline = 'alphabetic';
  x.font = `800 124px ${f}`; x.fillText(NAMEPLATE.first, 118, 146); x.font = `700 76px ${f}`; x.fillText(NAMEPLATE.last, 118, 232); x.font = `400 58px ${f}`; x.fillText(NAMEPLATE.company, 118, 306);
  x.fillStyle = '#3f8f3a'; x.font = `700 72px ${f}`; x.fillText(NAMEPLATE.team, 186, 390);
  x.strokeStyle = '#3f8f3a'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath(); x.arc(143, 352, 21, Math.PI * 0.72, Math.PI * 2.28); x.lineTo(152, 382); x.moveTo(131, 370); x.lineTo(134, 382); x.moveTo(133, 390); x.lineTo(153, 390); x.stroke();   // Glühbirne
  return c;
}
