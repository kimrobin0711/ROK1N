import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { sfx } from '../lib/sound';

/**
 * Startanimation „Reaktor-Zündung“: Sechseck und Ringe zünden nacheinander, das Ø entsteht,
 * der Schriftzug fährt zusammen. Darunter steht der echte Verbindungsfortschritt (keine gespielte Wartezeit).
 * Ein Klick überspringt die Animation.
 */
export function Boot({ onSkip }: { onSkip?: () => void }) {
  const st = useStore();
  const [t0] = useState(Date.now());
  const [, force] = useState(0);
  useEffect(() => { sfx.boot(); const i = setInterval(() => force(x => x + 1), 250); return () => clearInterval(i); }, []);
  // Solange keine Messung da ist: Status jede Sekunde neu abfragen (zeigt Initialisierungsschritt und Fehler)
  useEffect(() => { const i = setInterval(() => { if (!st.snapshot) void st.refreshStatus(); }, 1000); return () => clearInterval(i); }, [st]);
  const eng = st.status?.engine;
  const waited = (Date.now() - t0) / 1000;
  const steps: [string, boolean][] = [
    ['Oberfläche geladen', true],
    ['Lokaler Dienst erreichbar', !!st.status],
    ['Echtzeitkanal geöffnet', st.conn === 'online'],
    ['Erste Messung empfangen', !!st.snapshot],
  ];
  const offline = st.conn === 'offline' && Date.now() - t0 > 3000;
  const run = steps.findIndex(s => !s[1]);
  return (
    <div className="boot" onClick={onSkip} role="presentation">
      <svg className="boot-mark" viewBox="-80 -80 160 160" aria-label="RØK1N">
        <path className="b-draw" pathLength={1} style={{ ['--t' as string]: '0s', ['--d' as string]: '.9s' }} d="M0-70 61-35v70L0 70-61 35v-70z" fill="none" stroke="var(--a3)" strokeWidth="1.6" />
        <circle className="b-draw" pathLength={1} style={{ ['--t' as string]: '.35s', ['--d' as string]: '.9s' }} r="56" fill="none" stroke="var(--a1)" strokeWidth="1.4" transform="rotate(-90)" />
        <g className="b-spin" style={{ ['--t' as string]: '.55s' }}><circle r="47" fill="none" stroke="var(--a2)" strokeWidth="3" strokeDasharray="22 10" /></g>
        <circle className="b-draw" pathLength={1} style={{ ['--t' as string]: '.9s', ['--d' as string]: '.8s' }} r="28" fill="none" stroke="var(--ink)" strokeWidth="6" transform="rotate(-90)" />
        <path className="b-draw" pathLength={1} style={{ ['--t' as string]: '1.55s', ['--d' as string]: '.3s' }} d="M-23 32 23-32" stroke="var(--a1)" strokeWidth="6" />
        <circle className="b-flash" style={{ ['--t' as string]: '1.7s' }} r="56" fill="var(--a1)" />
      </svg>
      <div className="boot-title"><b>RØK1N</b><span>SYSTEM CONTROL</span></div>
      <ol className="boot-steps">
        {steps.map(([l, ok], i) => <li key={l} className={ok ? 'ok' : i === run ? 'run' : ''}><i />{l}</li>)}
      </ol>
      {!st.snapshot && eng && waited > 2 && (
        <div className="boot-diag">
          <span>{eng.stage} · {Math.round(waited)} s</span>
          {eng.lastError && <span className="hot">Letzter Fehler: {eng.lastError}{eng.consecutiveErrors > 1 ? ` (${eng.consecutiveErrors}×)` : ''}</span>}
          {waited > 20 && <span className="dim">Der erste Start mit allen Sensoren kann bis zu 30 s dauern. Details stehen im Protokoll{st.status?.logFile ? `: ${st.status.logFile}` : '.'}</span>}
        </div>
      )}
      {offline && <p className="boot-hint">Der RØK1N-Dienst antwortet nicht. Läuft die Desktop-App bzw. der Agent? Neuer Versuch läuft automatisch.</p>}
    </div>
  );
}
