import type { LayoutProfile } from './layout';

// Standardlayouts. Das Raster füllt immer exakt den Bildschirm (Cockpit statt Scrollseite).
export const DEFAULT_PROFILES: LayoutProfile[] = [
  {
    id: 'ultrawide', name: 'Ultrawide 32:9 – Cockpit', cols: 64, rows: 18, builtin: true,
    widgets: [
      { i: 'cpu', type: 'cpu', x: 0, y: 0, w: 15, h: 11 },
      { i: 'g-cpu-load', type: 'gauge', x: 15, y: 0, w: 7, h: 5, config: { metric: 'cpu.load' } },
      { i: 'g-cpu-temp', type: 'gauge', x: 15, y: 5, w: 7, h: 6, config: { metric: 'cpu.temp' } },
      { i: 'core', type: 'core', x: 22, y: 0, w: 20, h: 11 },
      { i: 'g-gpu-load', type: 'gauge', x: 42, y: 0, w: 7, h: 5, config: { metric: 'gpu.load' } },
      { i: 'g-gpu-temp', type: 'gauge', x: 42, y: 5, w: 7, h: 6, config: { metric: 'gpu.temp' } },
      { i: 'gpu', type: 'gpu', x: 49, y: 0, w: 15, h: 11 },
      { i: 'ram', type: 'ram', x: 0, y: 11, w: 8, h: 7 },
      { i: 'storage', type: 'storage', x: 8, y: 11, w: 9, h: 7 },
      { i: 'chart', type: 'chart', x: 17, y: 11, w: 13, h: 7, config: { metrics: ['cpu.load', 'gpu.load'], window: 300 } },
      { i: 'fps', type: 'fps', x: 30, y: 11, w: 10, h: 7 },
      { i: 'net', type: 'network', x: 40, y: 11, w: 9, h: 7 },
      { i: 'fans', type: 'fans', x: 49, y: 11, w: 8, h: 7 },
      { i: 'power', type: 'power', x: 57, y: 11, w: 7, h: 7 },
    ],
  },
  {
    id: 'standard', name: 'Standard 16:9', cols: 32, rows: 18, builtin: true,
    widgets: [
      { i: 'cpu', type: 'cpu', x: 0, y: 0, w: 10, h: 10 },
      { i: 'core', type: 'core', x: 10, y: 0, w: 12, h: 10 },
      { i: 'gpu', type: 'gpu', x: 22, y: 0, w: 10, h: 10 },
      { i: 'ram', type: 'ram', x: 0, y: 10, w: 6, h: 8 },
      { i: 'storage', type: 'storage', x: 6, y: 10, w: 7, h: 8 },
      { i: 'fps', type: 'fps', x: 13, y: 10, w: 7, h: 8 },
      { i: 'net', type: 'network', x: 20, y: 10, w: 6, h: 8 },
      { i: 'power', type: 'power', x: 26, y: 10, w: 6, h: 8 },
    ],
  },
  {
    id: 'compact', name: 'Notebook kompakt', cols: 24, rows: 20, builtin: true,
    widgets: [
      { i: 'core', type: 'core', x: 0, y: 0, w: 11, h: 10 },
      { i: 'cpu', type: 'cpu', x: 11, y: 0, w: 13, h: 10 },
      { i: 'gpu', type: 'gpu', x: 0, y: 10, w: 12, h: 10 },
      { i: 'ram', type: 'ram', x: 12, y: 10, w: 6, h: 5 },
      { i: 'system', type: 'system', x: 18, y: 10, w: 6, h: 5 },
      { i: 'net', type: 'network', x: 12, y: 15, w: 6, h: 5 },
      { i: 'power', type: 'power', x: 18, y: 15, w: 6, h: 5 },
    ],
  },
  {
    id: 'diagnostics', name: 'Diagnose & Prozesse', cols: 32, rows: 18, builtin: true,
    widgets: [
      { i: 'health', type: 'health', x: 0, y: 0, w: 10, h: 10 },
      { i: 'alerts', type: 'alerts', x: 0, y: 10, w: 10, h: 8 },
      { i: 'proc', type: 'processes', x: 10, y: 0, w: 11, h: 18 },
      { i: 'c1', type: 'chart', x: 21, y: 0, w: 11, h: 6, config: { metrics: ['cpu.temp', 'gpu.temp', 'gpu.hotspot'], window: 600 } },
      { i: 'c2', type: 'chart', x: 21, y: 6, w: 11, h: 6, config: { metrics: ['power.est', 'cpu.power', 'gpu.power'], window: 600 } },
      { i: 'system', type: 'system', x: 21, y: 12, w: 11, h: 6 },
    ],
  },
];
