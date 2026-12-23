import type { Series } from './types';

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    let msg = `${r.status}`;
    try { const j = await r.json(); msg = j.error ?? msg; } catch { /* kein JSON */ }
    throw new ApiError(r.status, msg);
  }
  const ct = r.headers.get('content-type') ?? '';
  return (ct.includes('json') ? r.json() : (undefined as T));
}

export const api = {
  get: <T>(url: string) => req<T>('GET', url),
  put: <T>(url: string, body: unknown) => req<T>('PUT', url, body),
  post: <T>(url: string, body?: unknown) => req<T>('POST', url, body ?? {}),
  del: <T>(url: string) => req<T>('DELETE', url),
  history: (metrics: string[], from: number, to: number, points = 600, systemId?: string) =>
    req<Series[]>('GET', `${systemId ? `/api/systems/${systemId}/proxy/` : '/api/'}history?metric=${metrics.join(',')}&from=${Math.floor(from)}&to=${Math.floor(to)}&points=${points}`),
};

/** Lädt eine Datei vom Server und speichert sie – ohne das App-Fenster wegzunavigieren. */
export async function download(url: string) {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new ApiError(r.status, `${r.status}`);
  const cd = r.headers.get('content-disposition') ?? '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  const ct = r.headers.get('content-type') ?? '';
  const name = m ? decodeURIComponent(m[1]) : `ROK1N-${(url.split('?')[0].split('/').pop() || 'export')}-${new Date().toISOString().slice(0, 10)}.${ct.includes('csv') ? 'csv' : ct.includes('json') ? 'json' : 'txt'}`;
  const blobUrl = URL.createObjectURL(await r.blob());
  const a = document.createElement('a'); a.href = blobUrl; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
}

export function downloadText(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
