import { useEffect, useRef, useState } from 'react';
import { useUi } from '../lib/ui';
import { store } from '../lib/store';
import { SystemCore } from './SystemCore';

/**
 * OLED-Schutz (reduziert das Burn-in-Risiko, garantiert aber keinen vollständigen Schutz):
 *  • Pixel Shift: gesamte Oberfläche wandert alle N Minuten um wenige Pixel (unmerklich, 2-s-Übergang)
 *  • Automatisches Dimmen nach Inaktivität
 *  • Statische Elemente (Navigation, Leisten) ausblenden nach Inaktivität
 *  • OLED-Screensaver: Schwarzbild mit langsam wanderndem Mini-Core; jede Eingabe beendet ihn
 * Während einer Gaming-Session wird kein Screensaver gestartet (Dimmen bleibt aktiv).
 */
export function OledGuard() {
  const u = useUi();
  const last = useRef(Date.now());
  const [idleMin, setIdleMin] = useState(0);
  const [saver, setSaver] = useState(false);
  const [pos, setPos] = useState({ x: 40, y: 40 });

  useEffect(() => {
    const wake = () => { last.current = Date.now(); setIdleMin(0); setSaver(false); };
    const evs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'];
    evs.forEach(e => addEventListener(e, wake, { passive: true }));
    const t = setInterval(() => setIdleMin((Date.now() - last.current) / 60000), 5000);
    return () => { evs.forEach(e => removeEventListener(e, wake)); clearInterval(t); };
  }, []);

  // Pixel Shift
  useEffect(() => {
    const r = document.documentElement.style;
    if (!u.oled.pixelShift) { r.setProperty('--shift-x', '0px'); r.setProperty('--shift-y', '0px'); return; }
    const pts = [[0, 0], [2, 1], [3, -1], [1, -2], [-1, -2], [-2, 0], [-2, 2], [0, 2]];
    let i = 0;
    const t = setInterval(() => { i = (i + 1) % pts.length; r.setProperty('--shift-x', `${pts[i][0]}px`); r.setProperty('--shift-y', `${pts[i][1]}px`); }, Math.max(1, u.oled.shiftMinutes) * 60000);
    return () => clearInterval(t);
  }, [u.oled.pixelShift, u.oled.shiftMinutes]);

  const gaming = !!store.snapshot?.activeSession;
  useEffect(() => {
    const dim = u.oled.dimAfterMin > 0 && idleMin >= u.oled.dimAfterMin ? 1 - u.oled.dimLevel : 0;
    document.documentElement.style.setProperty('--dimmer', String(dim));
    document.body.classList.toggle('hide-static', u.oled.hideStaticAfterMin > 0 && idleMin >= u.oled.hideStaticAfterMin);
    if (u.oled.screensaverAfterMin > 0 && idleMin >= u.oled.screensaverAfterMin && !gaming) setSaver(true);
  }, [idleMin, u.oled, gaming]);

  useEffect(() => {
    if (!saver) return;
    const t = setInterval(() => setPos({ x: 10 + Math.random() * 70, y: 10 + Math.random() * 60 }), 20000);
    return () => clearInterval(t);
  }, [saver]);

  return (
    <>
      <div className="dimmer" />
      {saver && (
        <div className="saver" onPointerDown={() => setSaver(false)}>
          <div className="saver-core" style={{ left: `${pos.x}%`, top: `${pos.y}%` }}><SystemCore compact /></div>
        </div>
      )}
    </>
  );
}
