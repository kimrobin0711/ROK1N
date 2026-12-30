// Eigene, schmale Liniensymbole (keine Icon-Bibliothek nötig).
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'square' as const, strokeLinejoin: 'miter' as const };

export const Icon = {
  core: () => <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="3" /><path d="M12 3a9 9 0 0 1 9 9M12 21a9 9 0 0 1-9-9" /><path d="M16.5 4.2 18 2M5.5 19.8 4 22" /></svg>,
  gaming: () => <svg viewBox="0 0 24 24" {...P}><path d="M3 8h18l-2 9h-4l-2-3h-2l-2 3H5z" /><path d="M7 11v3M5.5 12.5h3M16 11.5h.01M18 13.5h.01" /></svg>,
  lab: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 4h16v16H4z" /><path d="M8 8h3v3H8zM13 8h3M13 11h3M8 14h8M8 17h5" /></svg>,
  ambient: () => <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="3.2" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></svg>,
  twin: () => <svg viewBox="0 0 24 24" {...P}><rect x="6" y="3" width="12" height="18" rx="1.5" /><circle cx="14.5" cy="8" r="2.2" /><circle cx="14.5" cy="14.5" r="2.2" /><path d="M8.5 7v10" /></svg>,
  thermal: () => <svg viewBox="0 0 24 24" {...P}><path d="M10 4h4v10a4 4 0 1 1-4 0z" /><path d="M12 9v7" /><path d="M17 6h3M17 10h3" /></svg>,
  energy: () => <svg viewBox="0 0 24 24" {...P}><path d="M13 2 5 13h6l-1 9 8-11h-6z" /></svg>,
  history: () => <svg viewBox="0 0 24 24" {...P}><path d="M3 20h18" /><path d="M5 16l4-5 4 3 6-8" /></svg>,
  systems: () => <svg viewBox="0 0 24 24" {...P}><path d="M3 5h8v6H3zM13 5h8v6h-8zM8 15h8v6H8z" /><path d="M7 11v2h10v-2M12 13v2" /></svg>,
  alerts: () => <svg viewBox="0 0 24 24" {...P}><path d="M12 3 2 20h20z" /><path d="M12 10v5M12 17.5v.5" /></svg>,
  settings: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><path d="M14 5h4v4h-4zM8 15h4v4H8z" /></svg>,
  cinema: () => <svg viewBox="0 0 24 24" {...P}><path d="M2 7h20v10H2z" /><path d="M6 3l2 4M14 3l2 4" /></svg>,
  stealth: () => <svg viewBox="0 0 24 24" {...P}><path d="M15 3h6v18h-6z" /><path d="M3 8h8M3 12h8M3 16h5" /></svg>,
  overlay: () => <svg viewBox="0 0 24 24" {...P}><path d="M3 4h18v16H3z" /><path d="M5 6h6v4H5z" /></svg>,
  edit: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>,
  close: () => <svg viewBox="0 0 24 24" {...P}><path d="M6 6l12 12M18 6 6 18" /></svg>,
  plus: () => <svg viewBox="0 0 24 24" {...P}><path d="M12 5v14M5 12h14" /></svg>,
  fullscreen: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>,
  more: () => <svg viewBox="0 0 24 24" {...P}><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" /></svg>,
};

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-label="RØK1N">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--a1)" /><stop offset="1" stopColor="var(--a3)" /></linearGradient>
      </defs>
      <path d="M20 2 36 11v18L20 38 4 29V11z" fill="none" stroke="url(#lg)" strokeWidth="1.6" />
      <circle cx="20" cy="20" r="8.5" fill="none" stroke="var(--ink)" strokeWidth="2.6" />
      <path d="M13.5 28.5 26.5 11.5" stroke="var(--a1)" strokeWidth="2.6" />
    </svg>
  );
}
