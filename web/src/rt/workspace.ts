// @ts-nocheck – TSL-Knotentypen sind für die verketteten Ausdrücke zu eng
// Echtzeit-3D-Arbeitsplatz: Schreibtisch, Odyssey G9 (1000R), Tastatur mit echten LED-Farben je Taste, MM700 (3 Zonen),
// MX Master 3S (ohne RGB), LED-Streifen hinter dem Monitor mit Lichtschein an der Wand. Maße und Lagen aus zwei Schreibtischfotos vermessen (Tisch 160 × 72 cm)
// und Fotos; Lage identisch zur Gesamtansicht (desk2.py). Alle Farben ausschließlich aus den von der Licht-Engine berechneten LED-Daten.
import * as THREE from 'three/webgpu';
import { attribute, float, instanceIndex, mrt, texture, vec2, vec4, uniform } from 'three/tsl';
import { drawNameplate, NAMEPLATE } from '../lib/nameplate';
import type { AmbientState, Device } from '../lib/ambient';
import { stripPoints, type StripPt } from '../lib/strips';
import { zoneColors } from '../lib/twin';

export const WALL_Y = 0.46;
const DESK = { x0: -0.64, x1: 0.96, y0: WALL_Y - 0.72, y1: WALL_Y };
const CASE_L = 0.438, CASE_W = 0.215;
/** Aufstellung (Konfigurator): Lage in cm von der linken Tischkante; Standard nach Fotos des Benutzers */
export interface WsConfig { monitor: number; pad: number; caseSide: 'right' | 'left'; caseWall: number; monitorRot: number; padRot: number; caseRot: number }
export const WS_DEFAULT: WsConfig = { monitor: 68, pad: 78, caseSide: 'right', caseWall: 15, monitorRot: 0, padRot: 0, caseRot: 0 };
export function loadWsConfig(): WsConfig { try { return { ...WS_DEFAULT, ...JSON.parse(localStorage.getItem('rok1n.ws2') ?? '{}') }; } catch { return WS_DEFAULT; } }
export function saveWsConfig(c: WsConfig) { try { localStorage.setItem('rok1n.ws2', JSON.stringify(c)); } catch { /* egal */ } }
/** Lage des Gehäuses auf dem Tisch (Tisch-Koordinaten): bündig an der gewählten Seite, Front zum Benutzer */
export function casePose(c: WsConfig = WS_DEFAULT) {
  return { x: c.caseSide === 'right' ? DESK.x1 - CASE_W / 2 - 0.0225 : DESK.x0 + CASE_W / 2 + 0.0225, y: WALL_Y - c.caseWall / 100 - CASE_L / 2, rz: -Math.PI / 2 + c.caseRot * Math.PI / 180 };
}
export const CASE_POSE = casePose();
let MON_RZ = 0;
let MON = { x: 0.06, y: 0.28, w: 1.19, h: 0.335, z0: 0.13, R: 1.0 };
let PAD = { x: 0.10, y: -0.03, w: 0.93, d: 0.40 };
let KB = { x: 0.05, y: -0.035, w: 0.442, d: 0.132 };
let MOUSE = { x: 0.39, y: -0.05 };
function applyConfig(c: WsConfig) {
  const px = DESK.x0 + c.pad / 100;
  MON = { ...MON, x: DESK.x0 + c.monitor / 100 }; PAD = { ...PAD, x: px }; KB = { ...KB, x: px - 0.05 }; MOUSE = { ...MOUSE, x: px + 0.29 };
}
const MAT_ZONES = [{ match: ['^left$', 'links'], side: 'left' as const }, { match: ['^right$', 'rechts'], side: 'right' as const }, { match: ['logo'], side: null }];

const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
function std(hex: string, rough: number, metal = 0) { return new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(hex), roughness: rough, metalness: metal }); }
/** Leuchtmaterial mit Farbe je Instanz aus einer Datentextur (Index = Instanz) – schreibt zusätzlich in den LED-Kanal (Glühen) */
function ledMat(tex: THREE.DataTexture, n: number, gain: THREE.UniformNode, base = '#0b0c0e') {
  const m = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(base), roughness: 0.5 });
  const c = texture(tex, vec2(float(instanceIndex).add(0.5).div(n), 0.5)).rgb.mul(gain);
  m.emissiveNode = c; m.mrtNode = mrt({ led: vec4(c, 1) }); return m;
}
function colorTex(n: number) { const t = new THREE.DataTexture(new Float32Array(n * 4), n, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; }

export class Workspace {
  group = new THREE.Group(); wall: THREE.Mesh; nameplate = new THREE.Group();
  private kb?: { mesh: THREE.InstancedMesh; tex: THREE.DataTexture; leds: number[]; dev: string };
  private strip?: { mesh: THREE.InstancedMesh; tex: THREE.DataTexture; pts: { dev: string; idx: number; wash: number }[] };
  private pad: { mats: THREE.MeshStandardNodeMaterial[]; dev?: string };
  private wash: THREE.PointLight[] = [];
  /** vorberechnetes Licht der Leisten auf Wand und Tisch (Farben je Abschnitt) */
  ir?: { col: THREE.UniformArrayNode };
  private screenTex: THREE.CanvasTexture; private gain = uniform(5);
  private model: { scene: THREE.Group; place: Record<string, [number[], number]> } | null;
  private keyMap: number[] = []; private keyDev?: string; private keyTex?: THREE.DataTexture; private mzTex?: THREE.DataTexture;
  constructor(st: AmbientState, screen: HTMLCanvasElement, cfg: WsConfig = WS_DEFAULT, model: { scene: THREE.Group; place: Record<string, [number[], number]> } | null = null) {
    applyConfig(cfg); const g = this.group; const add = (o: THREE.Object3D) => { g.add(o); return o; }; this.model = model;
    this.screenTex = new THREE.CanvasTexture(screen); this.screenTex.colorSpace = THREE.SRGBColorSpace;
    if (model) { this.useModel(st, model, cfg); this.addStrips(st); this.pad = { mats: [], dev: st.devices.find(d => d.type === 'Mousemat')?.id }; this.wall = this.wall ?? new THREE.Mesh(); return; }
    // Tisch: mattschwarze Platte, weiße Beine, Rollcontainer rechts darunter (Foto)
    const top = add(new THREE.Mesh(new THREE.BoxGeometry(DESK.x1 - DESK.x0, DESK.y1 - DESK.y0, 0.025), std('#0a0a0b', 0.62)));
    top.position.set((DESK.x0 + DESK.x1) / 2, (DESK.y0 + DESK.y1) / 2, -0.0125); top.receiveShadow = true;
    for (const lx of [DESK.x0 + 0.08, DESK.x1 - 0.08]) {
      const leg = add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.70), std('#e9eaeb', 0.45))); leg.position.set(lx, (DESK.y0 + DESK.y1) / 2, -0.375);
      const foot = add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.62, 0.03), std('#e9eaeb', 0.45))); foot.position.set(lx, (DESK.y0 + DESK.y1) / 2, -0.725);
    }
    const cab = add(new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.55, 0.60), std('#2b2d31', 0.5, 0.3))); cab.position.set(0.55, 0.10, -0.33);
    // Wand (ausblendbar) – heller Putz wie im Foto, fängt den Lichtschein der Streifen
    this.wall = add(new THREE.Mesh(new THREE.PlaneGeometry(4.5, 2.6), std('#8f8b85', 0.95))) as THREE.Mesh;
    this.wall.position.set(0.05, WALL_Y + 0.002, 0.45); this.wall.rotation.x = Math.PI / 2; this.wall.receiveShadow = true;
    // Odyssey G9: 1000R-Krümmung, Bild 119 × 33,5 cm, mittiger Standfuß mit Aluplatte
    const seg = 64, span = MON.w / MON.R; const cy = MON.y - MON.R;
    const arc = (r: number, z0: number, z1: number, flip: boolean) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let i = 0; i <= seg; i++) { const a = (i / seg - 0.5) * span; const x = MON.x + Math.sin(a) * r, y = cy + Math.cos(a) * r; pos.push(x, y, z0, x, y, z1); uv.push(i / seg, 0, i / seg, 1); }
      for (let i = 0; i < seg; i++) { const a = i * 2; flip ? idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) : idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
    };
    const scr = new THREE.MeshBasicNodeMaterial({ map: this.screenTex }); scr.mrtNode = mrt({ led: vec4(0, 0, 0, 1) });
    add(new THREE.Mesh(arc(MON.R, MON.z0, MON.z0 + MON.h, true), scr));
    add(new THREE.Mesh(arc(MON.R + 0.004, MON.z0 - 0.006, MON.z0 + MON.h + 0.006, true), std('#1a1b1e', 0.5)));
    add(new THREE.Mesh(arc(MON.R + 0.004, MON.z0 - 0.006, MON.z0 + MON.h + 0.006, false), std('#1a1b1e', 0.5)));
    add(new THREE.Mesh(arc(MON.R + 0.03, MON.z0 + 0.02, MON.z0 + MON.h - 0.02, false), std('#e6e7e8', 0.4)));   // weiße Rückseite (Foto)
    const neck = add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.26), std('#c3c7cc', 0.3, 1))); neck.position.set(MON.x, MON.y + 0.07, 0.13);
    const plate = add(new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.25, 0.011), std('#c3c7cc', 0.3, 1))); plate.position.set(MON.x, MON.y + 0.02, 0.0055);
    const cam = add(new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.028, 0.03), std('#111214', 0.45))); cam.position.set(MON.x, MON.y + 0.012, MON.z0 + MON.h + 0.022);
    // Mauspad MM700: Stoff, leuchtender Rand in zwei Zonen (links/rechts), Logo am USB-Hub hinten rechts
    const pad = add(new THREE.Mesh(new THREE.BoxGeometry(PAD.w, PAD.d, 0.004), std('#060607', 0.95))); pad.position.set(PAD.x, PAD.y, 0.002); pad.receiveShadow = true;
    const pm = [0, 1, 2].map(() => { const m = new THREE.MeshStandardNodeMaterial({ color: 0x0b0b0c, roughness: 0.5 }); return m; });
    const rim = (w: number, d: number, x: number, y: number, m: THREE.Material) => { const o = add(new THREE.Mesh(new THREE.BoxGeometry(w, d, 0.0042), m)); o.position.set(x, y, 0.0021); };
    const hw = PAD.w / 2, hd = PAD.d / 2, e = 0.003;
    rim(hw, e, PAD.x - hw / 2, PAD.y - hd, pm[0]); rim(hw, e, PAD.x - hw / 2, PAD.y + hd, pm[0]); rim(e, PAD.d, PAD.x - hw, PAD.y, pm[0]);
    rim(hw, e, PAD.x + hw / 2, PAD.y - hd, pm[1]); rim(hw, e, PAD.x + hw / 2, PAD.y + hd, pm[1]); rim(e, PAD.d, PAD.x + hw, PAD.y, pm[1]);
    const hub = add(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.03, 0.012), std('#141416', 0.5))); hub.position.set(PAD.x + hw - 0.07, PAD.y + hd - 0.002, 0.008);
    rim(0.012, 0.012, PAD.x + hw - 0.07, PAD.y + hd - 0.016, pm[2]);
    this.pad = { mats: pm, dev: st.devices.find(d => d.type === 'Mousemat')?.id };
    // Tastatur: Gehäuse, Handballenauflage, Tastenkappen an den echten LED-Positionen des Geräts
    const body = add(new THREE.Mesh(new THREE.BoxGeometry(KB.w, KB.d, 0.025), std('#121315', 0.45, 0.6))); body.position.set(KB.x, KB.y, 0.0165);
    const rest = add(new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.085, 0.018), std('#0a0a0b', 0.6))); rest.position.set(KB.x, KB.y - 0.115, 0.009);
    const kd = st.devices.find(d => d.type === 'Keyboard');
    const keys = (kd?.leds ?? []).filter(l => (l[7] as number) > 0);
    if (kd && keys.length) {
      const n = keys.length; const tex = colorTex(n); const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), ledMat(tex, n, uniform(1.4)), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
      const unit = 0.019;
      keys.forEach((l, i) => {
        const w = (l[7] as number) > 0.2 ? (l[7] as number) * unit : (l[7] as number) * KB.w, h = (l[8] as number) > 0.2 ? (l[8] as number) * unit : (l[8] as number) * KB.d;
        p.set(KB.x + ((l[3] as number) - 0.5) * (KB.w - 0.02), KB.y + (0.5 - (l[4] as number)) * (KB.d - 0.02), 0.035); sc.set(Math.max(0.008, w - 0.003), Math.max(0.008, h - 0.003), 0.008);
        mesh.setMatrixAt(i, m4.compose(p, q, sc));
      });
      add(mesh); this.kb = { mesh, tex, leds: keys.map(l => l[0] as number), dev: kd.id };
    }
    // Maus (MX Master 3S, kein RGB)
    const mouse = add(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), std('#2a2c30', 0.55))); mouse.scale.set(0.042, 0.062, 0.026); mouse.position.set(MOUSE.x, MOUSE.y, 0.008);
    this.addStrips(st);
    g.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = false; });
  }
  private addStrips(st: AmbientState) {
    // LED-Streifen auf der Monitorrückseite (Lage jeder LED wie in der Streifen-Einrichtung) und Lichtschein an der Wand
    const spts: { dev: string; idx: number; pt: StripPt }[] = [];
    for (const c of st.settings.strips ?? []) { const d = st.devices.find(x => x.id === c.deviceId); const z = d?.zones.find(q => q.name === c.zone); if (!d || !z) continue; stripPoints(c, z.count).forEach(({ k, pt }) => spts.push({ dev: d.id, idx: z.start + k, pt })); }
    if (spts.length) {
      const n = spts.length; const tex = colorTex(n); const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.006, 0.004, 0.004), ledMat(tex, n, uniform(6)), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1);
      spts.forEach((s, i) => { mesh.setMatrixAt(i, m4.compose(this.backPoint(s.pt), q, s1)); }); this.group.add(mesh);
      for (let k = 0; k < 6; k++) { const pl = new THREE.PointLight(0x000000, 0, 1.4, 2); pl.position.copy(this.backPoint({ edge: k < 3 ? 'top' : 'bottom', mx: (k % 3 + 0.5) / 3, my: k < 3 ? 0 : 1 })).add(new THREE.Vector3(0, 0.08, 0)); if (!this.model) this.group.add(pl); this.wash.push(pl); }
      // Lichtschein je Abschnitt (oben/unten × links/Mitte/rechts) aus dem Mittel der LEDs dort
      const near = (p: THREE.Vector3) => { let best = 0, bd = 1e9; this.wash.forEach((w, j) => { const dd = w.position.distanceToSquared(p); if (dd < bd) { bd = dd; best = j; } }); return best; };
      this.strip = { mesh, tex, pts: spts.map(s => ({ dev: s.dev, idx: s.idx, wash: near(this.backPoint(s.pt)) })) };
    }
  }
  /** Gemeinsames Geräte-Modell (desk.glb): Tasten-LEDs je Taste, Mauspad-Zonen, Bildschirm, Wand; Konfigurator verschiebt Geräte */
  private useModel(st: AmbientState, model: { scene: THREE.Group; place: Record<string, [number[], number]> }, cfg: WsConfig) {
    const pl = model.place; const dMon = pl.g9 ? DESK.x0 + cfg.monitor / 100 - pl.g9[0][0] : 0; const dPad = pl.mm ? DESK.x0 + cfg.pad / 100 - pl.mm[0][0] : 0;
    if (pl.g9) MON = { ...MON, x: pl.g9[0][0] + dMon, y: pl.g9[0][1] };
    MON_RZ = (pl.g9?.[1] ?? 0) + cfg.monitorRot * Math.PI / 180;
    // Geräte als Ganzes setzen: Verschieben und Drehen um die Gerätemitte; Tastatur, Handballenauflage und Maus liegen auf dem Pad und gehen mit
    const pose = (m: THREE.Mesh, c: number[], dx: number, rz: number) => { const p = new THREE.Vector3(c[0], c[1], 0); m.position.sub(p).applyAxisAngle(new THREE.Vector3(0, 0, 1), rz).add(p); m.position.x += dx; m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rz)); };
    const kd = st.devices.find(d => d.type === 'Keyboard'); this.keyDev = kd?.id;
    this.keyTex = colorTex(128); this.mzTex = colorTex(4); const kg = uniform(5), mg = uniform(1.7);
    const keyMat = new THREE.MeshStandardNodeMaterial({ color: 0x111111, roughness: 0.5 });
    const kc = texture(this.keyTex, vec2(attribute('_led', 'float').sub(0.5).div(128), 0.5)).rgb.mul(kg); keyMat.emissiveNode = kc; keyMat.mrtNode = mrt({ led: vec4(kc, 1) });
    const mzMat = new THREE.MeshStandardNodeMaterial({ color: 0x0b0b0c, roughness: 0.5 });
    const mc = texture(this.mzTex, vec2(attribute('_led', 'float').sub(0.5).div(4), 0.5)).rgb.mul(mg); mzMat.emissiveNode = mc; mzMat.mrtNode = mrt({ led: vec4(mc.mul(0.2), 1) });
    const scr = new THREE.MeshBasicNodeMaterial({ map: this.screenTex });
    model.scene.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return; const u = m.userData as { kind?: string; dev?: string; mat?: string; grp?: string };
      if (u.kind === 'key') m.material = keyMat; else if (u.kind === 'mz') m.material = mzMat; else if (u.kind === 'screen') m.material = scr;
      if (u.mat === 'wall') this.wall = m;
      if (u.dev === 'g9' && pl.g9) pose(m, pl.g9[0], dMon, cfg.monitorRot * Math.PI / 180); else if ((u.dev === 'mm' || u.dev === 'kb' || u.grp === 'pad') && pl.mm) pose(m, pl.mm[0], dPad, cfg.padRot * Math.PI / 180);
    });
    this.group.add(model.scene);
    // Namensschild vorne rechts auf der Fußplatte, geht mit dem Monitor mit
    { const t = new THREE.CanvasTexture(drawNameplate()); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; const N = NAMEPLATE;
      const m = new THREE.MeshStandardNodeMaterial({ map: t, transparent: true, roughness: 0.65 }); const q = new THREE.Mesh(new THREE.PlaneGeometry(N.w, N.h), m); q.receiveShadow = true;
      const p = new THREE.Vector3(N.x, N.y, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), MON_RZ); q.position.set(MON.x + p.x, MON.y + p.y, N.z + 0.0004); q.rotation.z = MON_RZ; this.nameplate.add(q); this.group.add(this.nameplate); }
    // Tastennamen (Reihenfolge = Tasten des Modells) → LED-Index des Geräts über den Namen
    // Tasten des Modells (Reihenfolge wie im Bildpaket) → nächstgelegene LED des Geräts über die Lage (u, v) – wie in der Fotoansicht
    void fetch('./photo/desk-v2/cinematic/manifest.json').then(r => r.json()).then((man: { keys?: { n: string; u: number; v: number }[] }) => {
      this.keyMap = (man.keys ?? []).map(key => { if (!kd) return -1; let best = -1, bd = 1e9;
        for (const l of kd.leds) { if (((l[7] as number) ?? 0) < 0) continue; const dd = ((l[3] as number) - key.u) ** 2 + (((l[4] as number) - key.v) * 2.5) ** 2; if (dd < bd) { bd = dd; best = l[0] as number; } }
        return bd < 0.004 ? best : -1; });
    }).catch(() => { /* ohne Tastenzuordnung bleiben die Tasten dunkel */ });
  }
  private backPoint(pt: StripPt) {
    if (this.model) {   // wie in der Gesamtansicht: gekrümmte Rückwand des G9 (1000R), Leisten oben/unten
      const bx = (x: number) => 0.019 - 0.31 * x * x + 0.006; const x = pt.edge === 'left' ? -0.5 : pt.edge === 'right' ? 0.5 : (pt.mx - 0.5);
      const z = 0.037 + (pt.edge === 'top' ? 0.447 : pt.edge === 'bottom' ? 0.152 : 0.152 + (1 - pt.my) * 0.295);
      const c = Math.cos(MON_RZ), s = Math.sin(MON_RZ), y = bx(x); return new THREE.Vector3(MON.x + x * c - y * s, MON.y + x * s + y * c, z);
    }
    const a = (pt.mx - 0.5) * (MON.w / MON.R); const r = MON.R + 0.035; const cy = MON.y - MON.R;
    const z = pt.edge === 'top' ? MON.z0 + MON.h - 0.03 : pt.edge === 'bottom' ? MON.z0 + 0.03 : MON.z0 + 0.03 + (1 - pt.my) * (MON.h - 0.06);
    const mx = pt.edge === 'left' ? 0.02 : pt.edge === 'right' ? 0.98 : pt.mx; const aa = pt.edge === 'left' || pt.edge === 'right' ? (mx - 0.5) * (MON.w / MON.R) : a;
    return new THREE.Vector3(MON.x + Math.sin(aa) * r, cy + Math.cos(aa) * r, z);
  }
  /** Bildschirminhalt neu hochladen (Command Center oder OLED-Schwarz) */
  screenChanged() { this.screenTex.needsUpdate = true; }
  showWall(v: boolean) { this.wall.visible = v; }
  /** Farben aus dem aktuellen Bild der Licht-Engine (sRGB-Bytes je Gerät) */
  update(st: AmbientState, frame: Record<string, Uint8Array> | undefined) {
    const get = (dev: string, i: number) => { const c = frame?.[dev]; return c && c.length >= i * 3 + 3 ? [lin(c[i * 3]), lin(c[i * 3 + 1]), lin(c[i * 3 + 2])] : [0, 0, 0]; };
    if (this.kb) { const d = this.kb.tex.image.data as Float32Array; this.kb.leds.forEach((li, k) => { const c = get(this.kb!.dev, li); d.set([c[0], c[1], c[2], 1], k * 4); }); this.kb.tex.needsUpdate = true; }
    if (this.strip) {
      const d = this.strip.tex.image.data as Float32Array; const cols = this.wash.map(() => [0, 0, 0, 0]);
      this.strip.pts.forEach((s, k) => { const c = get(s.dev, s.idx); d.set([c[0], c[1], c[2], 1], k * 4); const w = cols[s.wash]; w[0] += c[0]; w[1] += c[1]; w[2] += c[2]; w[3]++; });
      this.strip.tex.needsUpdate = true;
      this.wash.forEach((w, j) => { const n = Math.max(1, cols[j][3]); w.color.setRGB(cols[j][0] / n, cols[j][1] / n, cols[j][2] / n, THREE.LinearSRGBColorSpace); w.intensity = cols[j][3] ? 0.35 : 0; if (this.model) (this.ir?.col.array?.[j] as THREE.Vector3 | undefined)?.set(cols[j][0] / n, cols[j][1] / n, cols[j][2] / n); });
    }
    if (this.model) {
      if (this.keyTex && this.keyDev) { const d = this.keyTex.image.data as Float32Array; d.fill(0); this.keyMap.forEach((li, k) => { if (li < 0 || k >= 127) return; const c = get(this.keyDev!, li); d.set([c[0], c[1], c[2], 1], (k + 1) * 4 - 4 + 4 * 0); }); this.keyTex.needsUpdate = true; }
      if (this.mzTex && this.pad.dev) { const dev = st.devices.find(x => x.id === this.pad.dev); const zc = zoneColors(dev as never, frame?.[this.pad.dev], MAT_ZONES); const d = this.mzTex.image.data as Float32Array;
        zc.forEach((c, i) => { d.set(c ? [lin(c[0]), lin(c[1]), lin(c[2]), 1] : [0, 0, 0, 1], i * 4); }); this.mzTex.needsUpdate = true; }
      return;
    }
    if (this.pad.dev) {
      const dev = st.devices.find(x => x.id === this.pad.dev) as unknown as Device | undefined;
      const zc = zoneColors(dev as never, frame?.[this.pad.dev], MAT_ZONES);
      this.pad.mats.forEach((m, i) => { const c = zc[i]; const v = c ? [lin(c[0]), lin(c[1]), lin(c[2])] : [0, 0, 0]; const col = new THREE.Color().setRGB(v[0] * 5, v[1] * 5, v[2] * 5, THREE.LinearSRGBColorSpace);
        m.emissive = col; m.emissiveIntensity = 1; });
    }
  }
  dispose() { this.group.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); this.screenTex.dispose(); }
}
