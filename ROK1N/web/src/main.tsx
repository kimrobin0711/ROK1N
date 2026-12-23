import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/chakra-petch/latin-400.css';
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/saira-semi-condensed/latin-400.css';
import '@fontsource/saira-semi-condensed/latin-500.css';
import '@fontsource/saira-semi-condensed/latin-600.css';
import './styles/base.css';
import './styles/components.css';
import './styles/views.css';
import { App } from './App';
import { store } from './lib/store';
import { ui } from './lib/ui';
import { serverSettings } from './lib/metrics';
import { cockpit } from './lib/cockpit';

ui.hydrate(undefined);
// Dynamic Cockpit: Zustand bei jedem Snapshot fortschreiben (Hysterese/Mindestdauer in lib/cockpit)
cockpit.configure(() => ui.get().cockpit);
store.subscribe(() => cockpit.update(store.snapshot));
// Serverseitige Einstellungen laden (Grenzwerte, UI-Profile). Bei fehlender Kopplung übernimmt App den Pairing-Bildschirm.
serverSettings.load().then(s => ui.hydrate(s.ui as never)).catch(() => undefined);
void store.connect();

// Service Worker nur im sicheren Kontext (localhost/HTTPS). Im LAN über HTTP erlaubt iOS keinen Service Worker;
// die Homescreen-Installation funktioniert trotzdem (Manifest + apple-mobile-web-app-Tags).
if ('serviceWorker' in navigator && window.isSecureContext && !import.meta.env.DEV) {
  navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
