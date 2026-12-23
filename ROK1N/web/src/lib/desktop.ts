import { useSyncExternalStore } from 'react';

// Brücke zur Desktop-Shell (WebView2). Im Browser/auf dem Smartphone ist sie nicht vorhanden.
interface WebView { postMessage(m: unknown): void; addEventListener(t: 'message', f: (e: { data: unknown }) => void): void }
const wv: WebView | undefined = (globalThis as unknown as { chrome?: { webview?: WebView } }).chrome?.webview;

export interface DesktopState {
  autostart: boolean; startMinimized: boolean; alwaysOnTop: boolean; overlayVisible: boolean; overlayClickThrough: boolean;
  stealthVisible: boolean; elevated: boolean; autostartMode?: 'off' | 'normal' | 'admin'; portable: boolean; notifications: boolean;
  hotkeys: { overlay: string; main: string; stealth: string; cinema: string };
  screens: { index: number; name: string; width: number; height: number; primary: boolean }[];
  cinemaScreen: number; version: string; immersiveOnStart?: boolean; panelScreen?: number; panelVisible?: boolean;
}

let state: DesktopState | undefined;
let ver = 0;
const ls = new Set<() => void>();

if (wv) {
  wv.addEventListener('message', e => {
    const m = e.data as { type?: string; state?: DesktopState };
    if (m?.type === 'state' && m.state) { state = m.state; ver++; ls.forEach(l => l()); }
  });
  wv.postMessage({ cmd: 'getState' });
}

export const desktop = {
  available: !!wv,
  send(cmd: string, value?: unknown) { wv?.postMessage({ cmd, value }); },
};

export function useDesktop() {
  useSyncExternalStore(l => { ls.add(l); return () => { ls.delete(l); }; }, () => ver);
  return state;
}
