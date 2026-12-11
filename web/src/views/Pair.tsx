import { useState } from 'react';
import { api } from '../lib/api';
import { store } from '../lib/store';
import { navigate } from '../lib/router';
import { serverSettings } from '../lib/metrics';
import { ui } from '../lib/ui';
import { Logo } from '../components/Icons';

function guessName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android-Gerät';
  return 'Browser';
}

/** Kopplung per QR-Code: /pair#<code>. Der Code steht im Fragment und wird nie an einen Server-Log übertragen. */
export function PairView() {
  const code = location.hash.slice(1);
  const [name, setName] = useState(guessName());
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const pair = async () => {
    setState('busy');
    try {
      await api.post('/api/auth/pair', { code, deviceName: name });
      history.replaceState(null, '', '/');
      await serverSettings.load().then(s => ui.hydrate(s.ui as never)).catch(() => undefined);
      void store.connect();
      navigate('/', true);
    } catch (e) {
      setState('error');
      setMsg((e as { status?: number }).status === 401 ? 'Der Code ist ungültig oder abgelaufen. Erzeuge am PC einen neuen QR-Code.' : (e as { status?: number }).status === 429 ? 'Zu viele Versuche. Bitte 5 Minuten warten.' : 'Der PC ist nicht erreichbar.');
    }
  };
  return (
    <div className="gate">
      <Logo size={64} />
      <h1>Gerät koppeln</h1>
      {!code ? <p>Kein Pairing-Code gefunden. Scanne den QR-Code unter Optionen → Mobile & Netzwerk am PC.</p> : <>
        <p className="dim">Dieses Gerät erhält einen eigenen Zugangsschlüssel, den du am PC jederzeit widerrufen kannst.</p>
        <label className="field"><span>Gerätename</span><input className="input" value={name} onChange={e => setName(e.target.value)} maxLength={60} /></label>
        <button className="btn primary" disabled={state === 'busy'} onClick={pair}>{state === 'busy' ? 'Kopple …' : 'Jetzt koppeln'}</button>
        {state === 'error' && <p className="hot">{msg}</p>}
      </>}
    </div>
  );
}

export function Unpaired() {
  return (
    <div className="gate">
      <Logo size={64} />
      <h1>Nicht gekoppelt</h1>
      <p className="dim">Dieses Gerät hat keinen Zugang zu RØK1N. Am PC unter Optionen → Mobile & Netzwerk den LAN-Zugriff aktivieren und „Gerät koppeln“ wählen. Dann den QR-Code mit der Kamera scannen.</p>
      <p className="dim small">Am PC selbst öffnet die Desktop-App oder der Link aus dem Infobereich RØK1N mit gültigem Zugang.</p>
      <button className="btn" onClick={() => void store.connect()}>Erneut versuchen</button>
    </div>
  );
}
