export type GaugeStyle = 'arc' | 'segment' | 'hairline' | 'watch';
export type CoreStyle = 'reactor' | 'hex' | 'iris' | 'glyph' | 'monolith';
export type ParticleStyle = 'sparks' | 'embers' | 'snow' | 'rain' | 'dust' | 'none';
export type GridStyle = 'lines' | 'dots' | 'hex' | 'diagonal' | 'fine' | 'none';
export type Corner = 'chamfer' | 'notch' | 'fine' | 'square';

export interface Theme {
  id: string; name: string; tagline: string;
  c: { bg: string; ink: string; dim: string; line: string; a1: string; a2: string; a3: string; hot: string; ok: string };
  gauge: GaugeStyle; core: CoreStyle; particles: ParticleStyle; grid: GridStyle; corner: Corner;
  glow: number; scan: boolean; mono?: boolean;
}

// a1 = Primärwerte, a2 = Sekundärdaten, a3 = Identität/GPU, hot = Warnung/Spitze
export const THEMES: Theme[] = [
  { id: 'rok1n', name: 'RØK1N', tagline: 'OLED-Schwarz, Cyan und Violett',
    c: { bg: '#000000', ink: '#D5E4F0', dim: '#6F8292', line: '#0E2230', a1: '#00E5FF', a2: '#2F6BFF', a3: '#8A5CFF', hot: '#FF2E88', ok: '#38F5B4' },
    gauge: 'arc', core: 'reactor', particles: 'sparks', grid: 'lines', corner: 'chamfer', glow: 1, scan: false },
  { id: 'oled', name: 'OLED BLACK', tagline: 'Absolutes Schwarz, Cyan-Lichtkanten, Titan',
    c: { bg: '#000000', ink: '#F1F5F8', dim: '#7E8A94', line: '#11171C', a1: '#1FE2FF', a2: '#B9C3CC', a3: '#8D63FF', hot: '#FF4F6D', ok: '#47F0B5' },
    gauge: 'hairline', core: 'reactor', particles: 'dust', grid: 'fine', corner: 'fine', glow: 0.7, scan: false },
  { id: 'cyberpunk', name: 'CYBERPUNK', tagline: 'Neon-Gelb, Cyan und Pink',
    c: { bg: '#000000', ink: '#F4F1C8', dim: '#868254', line: '#1C1B08', a1: '#FCEE0A', a2: '#00F0FF', a3: '#FF2A6D', hot: '#FF2A6D', ok: '#00F0FF' },
    gauge: 'segment', core: 'hex', particles: 'sparks', grid: 'diagonal', corner: 'notch', glow: 1.15, scan: true },
  { id: 'reactor', name: 'REACTOR', tagline: 'Rot, Orange und Schwarz',
    c: { bg: '#000000', ink: '#F2DCCF', dim: '#9B7869', line: '#220C05', a1: '#FF6A1A', a2: '#FFB020', a3: '#FF2D1F', hot: '#FFFFFF', ok: '#FFB020' },
    gauge: 'segment', core: 'reactor', particles: 'embers', grid: 'dots', corner: 'chamfer', glow: 1.25, scan: false },
  { id: 'nvidia', name: 'NVIDIA', tagline: 'Schwarz und Electric Green',
    c: { bg: '#000000', ink: '#DDEBCB', dim: '#778564', line: '#0F1A06', a1: '#76B900', a2: '#B6FF3B', a3: '#4FE06A', hot: '#FF4D4D', ok: '#B6FF3B' },
    gauge: 'hairline', core: 'hex', particles: 'sparks', grid: 'hex', corner: 'square', glow: 0.85, scan: false },
  { id: 'arctic', name: 'ARCTIC', tagline: 'Eisblau und Weiß',
    c: { bg: '#000000', ink: '#EEF8FF', dim: '#6C8390', line: '#0D1A22', a1: '#9FE8FF', a2: '#FFFFFF', a3: '#5CB8FF', hot: '#FF6B8B', ok: '#BFF5FF' },
    gauge: 'hairline', core: 'iris', particles: 'snow', grid: 'dots', corner: 'fine', glow: 0.8, scan: false },
  { id: 'matrix', name: 'MATRIX', tagline: 'Schwarz und Grün',
    c: { bg: '#000000', ink: '#B7FFC9', dim: '#4D8C5D', line: '#04170A', a1: '#00FF66', a2: '#7DFFA8', a3: '#00C24E', hot: '#E4FF3B', ok: '#7DFFA8' },
    gauge: 'segment', core: 'glyph', particles: 'rain', grid: 'none', corner: 'square', glow: 1, scan: true, mono: true },
  { id: 'gold', name: 'MIDNIGHT GOLD', tagline: 'Schwarz und luxuriöses Gold',
    c: { bg: '#000000', ink: '#F3E7CC', dim: '#8C7F65', line: '#191307', a1: '#D9B45A', a2: '#F3D99B', a3: '#A8823A', hot: '#FF5A4E', ok: '#F3D99B' },
    gauge: 'watch', core: 'iris', particles: 'dust', grid: 'none', corner: 'fine', glow: 0.55, scan: false },
  { id: 'stealth', name: 'STEALTH', tagline: 'Minimalistisch und monochrom',
    c: { bg: '#000000', ink: '#D6D6D6', dim: '#818181', line: '#161616', a1: '#EDEDED', a2: '#9A9A9A', a3: '#BDBDBD', hot: '#FF4040', ok: '#EDEDED' },
    gauge: 'hairline', core: 'monolith', particles: 'none', grid: 'none', corner: 'square', glow: 0, scan: false },
];

export const themeById = (id: string) => THEMES.find(t => t.id === id) ?? THEMES[0];

export function applyTheme(t: Theme, glowScale: number) {
  const r = document.documentElement.style;
  for (const [k, v] of Object.entries(t.c)) r.setProperty(`--${k}`, v);
  r.setProperty('--glow', String(t.glow * glowScale));
  document.documentElement.dataset.theme = t.id;
  document.documentElement.dataset.corner = t.corner;
  document.documentElement.dataset.grid = t.grid;
  document.documentElement.dataset.scan = String(t.scan);
  document.documentElement.dataset.mono = String(!!t.mono);
}

/** Hex → rgba mit Alpha (für Canvas). */
export function rgba(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Interpoliert zwei Hex-Farben. */
export function mix(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => [(s >> 16) & 255, (s >> 8) & 255, s & 255];
  const [r1, g1, b1] = ch(pa), [r2, g2, b2] = ch(pb);
  const k = Math.min(1, Math.max(0, t));
  const c = (x: number, y: number) => Math.round(x + (y - x) * k).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}
