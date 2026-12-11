import { useSyncExternalStore } from 'react';

// Minimaler History-Router (Server liefert für alle Pfade index.html aus).
const ls = new Set<() => void>();
export function navigate(path: string, replace = false) {
  if (path === location.pathname + location.search) return;
  if (replace) history.replaceState(null, '', path); else history.pushState(null, '', path);
  ls.forEach(l => l());
}
if (typeof window !== 'undefined') window.addEventListener('popstate', () => ls.forEach(l => l()));
export function usePath() {
  return useSyncExternalStore(l => { ls.add(l); return () => { ls.delete(l); }; }, () => location.pathname);
}
