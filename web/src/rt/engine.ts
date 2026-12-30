// RØK1N Echtzeit-3D-Engine (WebGPU, sonst WebGL 2): dieselben Blender-Modelle als glTF, PBR-Materialien, Studio-HDRI,
// weiche Schatten, Umgebungsverdeckung (GTAO), dezentes Bloom, zeitliche Kantenglättung und dieselbe Filmkurve wie die Fotoansicht
// (AgX „Punchy“ als 3D-LUT). Eine Szene für alle Darstellungen: Real, Thermal, Holographic, Blueprint, Explosion, Scan, Luftstrom.
import * as THREE from 'three/webgpu';
import {
  builtinAOContext, clamp, float, Fn, log2, max, mix, mrt, normalView, output, pass, positionWorldDirection, pow, screenUV, screenSize,
  smoothstep, uniform, uniformArray, texture, texture3D, vec3, vec4, velocity, reflector, abs, dot, length, positionWorld, vec2, directionToColor, colorToDirection, fract, step, min,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { hashBlur } from 'three/addons/tsl/display/hashBlur.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { makeGlobals, makeMaterial, newMatState, type MatDesc, type MatU } from './materials';
import { drawPumpDisplay, type PumpDisplayValues } from './pumpDisplay';

(THREE.BufferGeometry.prototype as unknown as { computeBoundsTree: unknown }).computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast as never;

const FIT = new Set(['cinematic', 'editor', 'sc_hero', 'explode']);
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Mode = 'real' | 'thermal' | 'holo' | 'blueprint';
export const QUALITY_LABEL: Record<Quality, string> = { low: 'Niedrig', medium: 'Mittel', high: 'Hoch', ultra: 'Ultra' };
const Q: Record<Quality, { pr: number; ao: number; aa: 'none' | 'smaa' | 'traa'; shadow: number; refl: number }> = {
  low: { pr: 0.75, ao: 0, aa: 'none', shadow: 1024, refl: 0.25 },
  medium: { pr: 1, ao: 0.5, aa: 'smaa', shadow: 2048, refl: 0.35 },
  high: { pr: 1.5, ao: 1, aa: 'traa', shadow: 2048, refl: 0.5 },
  ultra: { pr: 2, ao: 1, aa: 'traa', shadow: 4096, refl: 0.75 },
};
export const DISASSEMBLY = ['glass_side', 'glass_front', 'intake', 'rear', 'radfans', 'radiator', 'gpu', 'ram', 'cpu', 'board', 'psu'];
type V3 = [number, number, number];
export interface RtInfo {
  model: { style: string; aio: boolean };
  materials: Record<string, MatDesc>;
  lights: { n: string; p: number[]; dir: number[]; x: number[]; y: number[]; size: number; sizeY: number; energy: number; color: number[]; link: string | null }[];
  shots: Record<string, { lens: number; pos: number[]; target: number[] }>;
  rotors: Record<string, { c: number[]; axis: number[]; up?: number[]; slot: number | null; dir?: string; pos?: string; gpu: boolean }>;
  groups: Record<string, { label: string; lo: number[]; hi: number[]; parent: string | null; d: V3; mount: V3[] }>;
  cables: { n: string; a: string; b: string; r: number; mat: string; pts: V3[]; s: number[] }[];
  render: { w: number; h: number; cam: { mw: number[][]; lens: number; sensor: number } };
}
export interface RtStats { fps: number; cpuMs: number; gpuMs: number | null; backend: string; calls: number; triangles: number; pr: number; w: number; h: number }

export type RtProfile = 'natural' | 'cinematic' | 'immersive';
const RT_ORDER: RtProfile[] = ['natural', 'cinematic', 'immersive'];
interface RtLook { env: number; envDim: number; key: number; keyDim: number; keyPos: [number, number, number]; keyCol: [number, number, number]; room: number; roomDim: number; irK: number; bloom: number; wsEnv: number; wsKey: number; wsRoom: number; wsIn: number; wsIr: number }
const RT_LOOKS: Record<RtProfile, RtLook> = {
  natural: { env: 0.85, envDim: 0.15, key: 11, keyDim: 2, keyPos: [-0.3, -0.95, 1.65], keyCol: [1, 0.94, 0.86], room: 0.95, roomDim: 0.25, irK: 0.85, bloom: 0.16, wsEnv: 0.5, wsKey: 1.2, wsRoom: 0.8, wsIn: 0.3, wsIr: 1.5 },
  cinematic: { env: 0.8, envDim: 0.15, key: 6, keyDim: 1.5, keyPos: [-0.95, -0.95, 0.95], keyCol: [1, 0.975, 0.94], room: 0.55, roomDim: 0.25, irK: 1.0, bloom: 0.22, wsEnv: 0.34, wsKey: 0.9, wsRoom: 0.7, wsIn: 0.35, wsIr: 1.4 },
  immersive: { env: 0.6, envDim: 0.1, key: 0.5, keyDim: 0.2, keyPos: [-0.95, -0.95, 0.95], keyCol: [0.72, 0.8, 1], room: 0.10, roomDim: 0.06, irK: 1.35, bloom: 0.3, wsEnv: 0.3, wsKey: 0.05, wsRoom: 0.6, wsIn: 0.05, wsIr: 2.4 },
};

export class RtEngine {
  renderer!: THREE.WebGPURenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(40, 1, 0.02, 30);
  controls!: OrbitControls; info!: RtInfo; pipeline!: THREE.RenderPipeline; G = makeGlobals();
  private canvas: HTMLCanvasElement; private quality: Quality = 'high'; private fpsLimit = 60; private running = false; private raf = 0; private last = 0;
  private meshes: THREE.Mesh[] = []; private rotors: { obj: THREE.Object3D; axis: THREE.Vector3; key: string; angle: number; xg: string; c: THREE.Vector3 }[] = [];
  private groupObjs = new Map<string, THREE.Object3D[]>(); private cableMeshes: { mesh: THREE.Mesh; c: RtInfo['cables'][0] }[] = [];
  private led = new THREE.DataTexture(new Float32Array(256 * 4), 256, 1, THREE.RGBAFormat, THREE.FloatType); ledLock = false;
  private key!: THREE.DirectionalLight; private keyPos0 = new THREE.Vector3(); private refl: ReturnType<typeof reflector> | null = null; private spills: { light: THREE.PointLight; fan: number; d: number; w: number }[] = []; private halos: { s: THREE.Sprite; fan: number }[] = []; private haloTex: THREE.CanvasTexture | null = null; private look: 'ambient' | 'studio' = 'ambient'; private keyBase = 1; private bloomN: ReturnType<typeof bloom> | null = null;
  private tween: { from: [THREE.Vector3, THREE.Vector3, number]; to: [THREE.Vector3, THREE.Vector3, number]; t0: number; dur: number; arc?: boolean } | null = null;
  private dirty = true; private frames = 0; private tStat = 0; private cpuAcc = 0;
  private stats: RtStats = { fps: 0, cpuMs: 0, gpuMs: null, backend: '', calls: 0, triangles: 0, pr: 1, w: 0, h: 0 };
  private timer: THREE.GPUTimer | null = null; private measureGpu = false; private gpuAcc: number[] = [];
  private lut!: THREE.Data3DTexture; private cur = 'cinematic'; private moved = false; private busy = false; private settle = 0;
  // Darstellung
  mode: Mode = 'real'; private modeV = { T: 0, H: 0, B: 0 };
  explode: Record<string, number> = {}; private eCur: Record<string, number> = {};
  private play: { t0: number; dur: number; kind: 'disassemble' | 'assemble' } | null = null; onPlayEnd?: (kind: string) => void;
  private scanT0 = -1; private scanPlane!: THREE.Mesh; airflow = false; private air: { pts: THREE.InstancedMesh; seeds: { path: THREE.Vector3[]; t: number; sp: number }[] } | null = null;
  rpm: Record<string, number | undefined> = {}; spin = 0.1; hovered: string | null = null; selected: string | null = null;
  heat: Record<number, { color: [number, number, number] | null; status: number }> = {};
  onFrame?: () => void;

  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; }

  async init(base: string) {
    const r = new THREE.WebGPURenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
    await r.init(); this.renderer = r;
    r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap;
    this.stats.backend = (r.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
    this.camera.up.set(0, 0, 1); this.camera.filmGauge = 36;
    const [gltf, info, hdr, pcb, lutImg] = await Promise.all([
      new GLTFLoader().loadAsync(base + 'case.glb'), fetch(base + 'case.json', { cache: 'no-cache' }).then(x => x.json()) as Promise<RtInfo>,
      new HDRLoader().loadAsync(base + 'studio.hdr'), new THREE.TextureLoader().loadAsync(base + 'pcb.png'), loadImage('./photo/agx-lut.png'),
    ]);
    this.info = info;
    hdr.mapping = THREE.EquirectangularReflectionMapping; this.scene.environment = hdr; this.envs.natural = hdr; this.base0 = base; void new HDRLoader().loadAsync(base + 'studio_cinematic.hdr').then(h => { h.mapping = THREE.EquirectangularReflectionMapping; this.envs.cinematic = h; this.applyLook(); this.dirty = true; }).catch(() => { /* eigenes Modell ohne zusätzliche Umgebungen */ }); this.scene.background = new THREE.Color(0x000000);
    pcb.colorSpace = THREE.SRGBColorSpace; pcb.wrapS = pcb.wrapT = THREE.RepeatWrapping; pcb.anisotropy = 8;
    this.led.colorSpace = THREE.LinearSRGBColorSpace; this.led.needsUpdate = true;
    for (const [k, rt] of Object.entries(info.rotors)) { const m = k.match(/^fan(\d)$/); if (m) { (this.G.fanC.array![+m[1]] as THREE.Vector3).set(rt.c[0], rt.c[1], rt.c[2]); (this.G.fanA.array![+m[1]] as THREE.Vector3).set(rt.axis[0], rt.axis[1], rt.axis[2]); if (rt.up) (this.G.fanU.array![+m[1]] as THREE.Vector3).set(rt.up[0], rt.up[1], rt.up[2]); } }
    const ctx = { pcb, led: this.led, g: this.G }; this.matCtx = ctx;
    const matCache = new Map<string, THREE.Material>();
    gltf.scene.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const u = m.userData as { xg?: string; mat?: string; kind?: string; rotor?: string; part?: number };
      const d = info.materials[u.mat ?? ''] ?? { kind: 'plain', color: [0.5, 0.5, 0.5] };
      const mk = `${u.mat ?? ''}|${u.kind ?? 'static'}`; let mat = matCache.get(mk);
      if (!mat) { mat = makeMaterial(u.mat ?? '', d, u.kind ?? 'static', ctx); matCache.set(mk, mat); }
      m.material = mat; (m.userData as { u?: MatU }).u = newMatState();
      const tr = (m.material as THREE.Material).transparent; m.castShadow = !tr; m.receiveShadow = true;
      if (u.mat === 'glass') m.renderOrder = 10;
      this.meshes.push(m);
    });
    this.scene.add(gltf.scene);
    for (const [k, rt] of Object.entries(info.rotors)) {
      const parts = this.meshes.filter(m => (m.userData as { rotor?: string }).rotor === k); if (!parts.length) continue;
      const pivot = new THREE.Group(); pivot.position.set(rt.c[0], rt.c[1], rt.c[2]); this.scene.add(pivot);
      for (const m of parts) { m.geometry.translate(-rt.c[0], -rt.c[1], -rt.c[2]); pivot.add(m); }
      this.rotors.push({ obj: pivot, axis: new THREE.Vector3(...rt.axis).normalize(), key: k, angle: Math.random() * 6, xg: (parts[0].userData as { xg: string }).xg, c: new THREE.Vector3(...rt.c) });
    }
    for (const m of this.meshes) if (m.parent === gltf.scene || !(m.userData as { rotor?: string }).rotor) this.addToGroup((m.userData as { xg: string }).xg, m);
    for (const r0 of this.rotors) this.addToGroup(r0.xg, r0.obj);
    this.initPumpDisplay();
    // Kabel und Schläuche: echte Rohre entlang der Kurven, beide Enden folgen ihren Anschlüssen
    for (const c of info.cables ?? []) {
      const mk = `${c.mat}|static`; let mat = matCache.get(mk);
      if (!mat) { mat = makeMaterial(c.mat, info.materials[c.mat] ?? { kind: 'braid', color: [0.006, 0.006, 0.008], rough: 0.6 }, 'static', ctx); matCache.set(mk, mat); }
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData = { xg: c.a, mat: c.mat, u: newMatState() };
      this.scene.add(mesh); this.cableMeshes.push({ mesh, c });
    }
    this.updateCables({});
    // Licht: Hauptlicht mit weichen Schatten, Innenlicht vorberechnet (_IRR), Rest als Studio-HDRI; RGB-Lichtschein je Lüfter dynamisch
    for (const l of info.lights) {
      if (l.n !== 'key') continue;   // Innenlichter wirken in Cycles nur diffus → vorberechnet, keine Echtzeit-Lichtquelle (keine Doppelbelichtung)
      const p = new THREE.Vector3(...l.p), dir = new THREE.Vector3(...l.dir); const col = new THREE.Color().setRGB(l.color[0], l.color[1], l.color[2], THREE.LinearSRGBColorSpace);
      const tgt = p.clone().add(dir.clone().multiplyScalar(1.6)); const d2 = p.distanceToSquared(tgt);
      const k = new THREE.DirectionalLight(col, l.energy / (Math.PI * d2)); k.position.copy(p); k.target.position.copy(tgt);
      k.castShadow = true; const sc = k.shadow.camera as THREE.OrthographicCamera; sc.left = -0.5; sc.right = 0.5; sc.top = 0.5; sc.bottom = -0.5; sc.near = 0.5; sc.far = 3.8;
      k.shadow.radius = 10; k.shadow.blurSamples = 16; k.shadow.bias = -0.0004; k.shadow.normalBias = 0.002;
      this.scene.add(k, k.target); this.key = k; this.keyBase = k.intensity; this.keyPos0.copy(p);
    }
    for (const [k, rt] of Object.entries(info.rotors)) {
      const m = k.match(/^fan(\d)$/); if (!m) continue;
      for (const [dd, w] of [[0.016, 1], [0.09, 0.55]] as [number, number][]) {
        const pl = new THREE.PointLight(0x000000, 0, 0.9, 2); const a = new THREE.Vector3(...rt.axis); pl.position.set(rt.c[0], rt.c[1], rt.c[2]).addScaledVector(a, dd);
        this.scene.add(pl); this.spills.push({ light: pl, fan: +m[1], d: dd, w });
      }
      // Lichtstreuung im Gehäuse: weicher Lichthof vor jedem Lüfter in seiner Farbe (dezent, nur reale Darstellung)
      if (!this.haloTex) { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d')!; const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
        gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.09)'); gr.addColorStop(1, 'rgba(255,255,255,0)');   // flacher Verlauf: Lichthof, kein leuchtender Ball x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
        this.haloTex = new THREE.CanvasTexture(cv); }
      const hm = new THREE.SpriteNodeMaterial({ map: this.haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      const sp = new THREE.Sprite(hm); sp.scale.setScalar(0.3); sp.position.set(rt.c[0], rt.c[1], rt.c[2]).addScaledVector(new THREE.Vector3(...rt.axis), 0.06); sp.renderOrder = 12;
      this.scene.add(sp); this.halos.push({ s: sp, fan: +m[1] });
    }
    // Boden: dunkel, gedämpft spiegelnd, weicher Kontaktschatten unter dem Gehäuse
    const g = info.groups.shell; const cx = (g.lo[0] + g.hi[0]) / 2, cy = (g.lo[1] + g.hi[1]) / 2, hx = (g.hi[0] - g.lo[0]) / 2, hy = (g.hi[1] - g.lo[1]) / 2;
    const refl = reflector({ resolutionScale: Q[this.quality].refl }); this.refl = refl;
    const fm = new THREE.MeshBasicNodeMaterial();
    const cosv = abs(positionWorldDirection.z); const fres = float(0.02).add(float(0.45).mul(pow(float(1).sub(cosv), 5)));
    const dq = max(abs(positionWorld.xy.sub(vec2(cx, cy))).sub(vec2(hx, hy)), vec2(0)); const contact = smoothstep(0.0, 0.1, length(dq));
    const special = clamp(this.G.modeH.add(this.G.modeB), 0, 1);
    fm.colorNode = hashBlur(refl, float(0.008), { repeats: float(24) }).rgb.mul(fres).mul(0.14).mul(mix(float(0.2), float(1), contact)).mul(float(1).sub(special)).add(vec3(0.0005, 0.0005, 0.0006));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), fm); floor.add(refl.target); floor.renderOrder = -1; this.scene.add(floor); this.floor = floor;
    // 3D-Scan-Ebene (echte Fläche, wandert durch das Gehäuse)
    const sm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const gp = positionWorld.yz.mul(40); const gl = fract(gp); const line = max(step(0.94, gl.x), step(0.94, gl.y));
    sm.colorNode = vec3(0.16, 0.78, 1.0).mul(float(0.05).add(line.mul(0.12))); this.scanPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sm);
    this.scanPlane.rotation.y = Math.PI / 2; this.scanPlane.scale.set(g.hi[2] - g.lo[2] + 0.04, g.hi[1] - g.lo[1] + 0.04, 1); this.scanPlane.visible = false; this.scene.add(this.scanPlane);
    // Kamera, Steuerung
    this.controls = new OrbitControls(this.camera, this.canvas); this.controls.enableDamping = true; this.controls.dampingFactor = 0.08;
    this.controls.zoomToCursor = true; this.controls.minDistance = 0.22; this.controls.maxDistance = 3.4; this.controls.maxPolarAngle = Math.PI * 0.53;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    this.controls.addEventListener('start', () => { this.tween = null; this.moved = true; });
    this.shot('cinematic', true);
    this.lut = makeLut(lutImg);
    this.buildPipeline();
  }
  /** Pumpendisplay: Kreisfläche mit Canvas-Textur direkt vor der Displayscheibe, bewegt sich mit der CPU-Gruppe */
  private pumpDisp: { mesh: THREE.Mesh; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; key: string } | null = null;
  private initPumpDisplay() {
    const src = this.meshes.find(m => (m.userData as { mat?: string }).mat === 'display'); if (!src) return;
    const g = src.geometry as THREE.BufferGeometry; g.computeBoundingBox(); const bb = g.boundingBox!; const c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    const r = Math.max(sz.x, sz.z) / 2; if (!(r > 0.005 && r < 0.08)) return;
    const cv = document.createElement('canvas'); cv.width = cv.height = 512; const ctx = cv.getContext('2d'); if (!ctx) return;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.MeshBasicNodeMaterial(); const t = texture(tex);
    mat.colorNode = vec4(t.rgb.mul(1.35), 1); mat.mrtNode = mrt({ led: vec4(t.rgb.mul(0.35), 1) }); mat.toneMapped = false;
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(r * 0.985, 96), mat); mesh.rotation.x = Math.PI / 2;   // Normale zur Glasseite (−y), Bild-oben = +z
    mesh.position.set(c.x, bb.min.y - 0.00025, c.z); mesh.renderOrder = 2; this.scene.add(mesh);
    this.addToGroup((src.userData as { xg: string }).xg, mesh);
    this.pumpDisp = { mesh, ctx, tex, key: '' }; this.setPumpDisplay({});
  }
  /** Echte Messwerte auf dem Pumpendisplay (fehlende Werte: Segmente dunkel, „--“) */
  setPumpDisplay(v: PumpDisplayValues) {
    const p = this.pumpDisp; if (!p) return; const key = `${Math.round(v.temp ?? -1)}|${Math.round(v.fan ?? -1)}|${Math.round(v.pump ?? -1)}`; if (key === p.key) return;
    p.key = key; drawPumpDisplay(p.ctx, v); p.tex.needsUpdate = true; this.dirty = true;
  }
  private addToGroup(g: string, o: THREE.Object3D) { const a = this.groupObjs.get(g) ?? []; a.push(o); this.groupObjs.set(g, a); (o.userData as { base?: THREE.Vector3 }).base = o.position.clone(); }

  private passes: unknown[] = [];
  /** Shader und Render-Pipelines aller Materialien vorab asynchron erzeugen (sonst blockiert das erste Bild sehr lange) */
  async warm() {
    const r = this.renderer as unknown as { getRenderTarget(): unknown; setRenderTarget(t: unknown): void; getMRT(): unknown; setMRT(m: unknown): void; contextNode: unknown; transparent: boolean; compileAsync(s: THREE.Scene, c: THREE.Camera): Promise<void> };
    for (const p0 of this.passes) {
      const p = p0 as { renderTarget: unknown; _mrt: unknown; transparent: boolean; contextNode: unknown; _getContextNode?(r: unknown): unknown };
      const rt0 = r.getRenderTarget(), m0 = r.getMRT(), c0 = r.contextNode, tr0 = r.transparent;
      try {
        r.setRenderTarget(p.renderTarget); r.setMRT(p._mrt); r.transparent = p.transparent; if (p.contextNode && p._getContextNode) r.contextNode = p._getContextNode(r);
        await r.compileAsync(this.scene, this.camera);
      } catch { /* dann eben beim ersten Bild */ } finally { r.setRenderTarget(rt0); r.setMRT(m0); r.contextNode = c0; r.transparent = tr0; }
    }
  }
  /** wird nach dem ersten fertig gezeichneten Bild aufgerufen */
  onFirstFrame?: () => void; private firstDone = false;
  private buildPipeline() {
    // Arbeitsplatz: „Niedrig“ ohne Umgebungsverdeckung lieferte im WebGL2-Pfad ein schwarzes Bild → dort mindestens die mittlere Kette, geringere Auflösung bleibt
    const q = this.wsOn && this.quality === 'low' ? { ...Q.medium, pr: Q.low.pr, ao: 0.35 } : Q[this.quality]; const r = this.renderer; const cam = this.camera;
    if (this.key) { this.key.shadow.mapSize.set(q.shadow, q.shadow); this.key.shadow.map?.dispose(); (this.key.shadow as unknown as { map: null }).map = null; }
    if (this.refl) (this.refl as unknown as { resolutionScale: number }).resolutionScale = q.refl;
    const rp = new THREE.RenderPipeline(r); rp.outputColorTransform = false;
    const scenePass = pass(this.scene, cam); this.passes = [scenePass];
    scenePass.setMRT(mrt({ output, led: vec4(0, 0, 0, 1), velocity, nrm: directionToColor(normalView) }));   // led: nur LED-Licht (Bloom, Farbtreue)
    if (q.ao > 0) {
      const pre = pass(this.scene, cam); pre.transparent = false; pre.setMRT(mrt({ output: normalView })); this.passes.unshift(pre);
      const aoPass = ao(pre.getTextureNode('depth'), pre.getTextureNode(), cam); aoPass.resolutionScale = q.ao; aoPass.distanceExponent.value = 1.4; aoPass.radius.value = 0.14; aoPass.thickness.value = 0.8;
      scenePass.contextNode = builtinAOContext(aoPass.getTextureNode().sample(screenUV).r);
    }
    const col = scenePass.getTextureNode('output'), emi = scenePass.getTextureNode('led'), nrm = scenePass.getTextureNode('nrm'), dep = scenePass.getTextureNode('depth');
    const G = this.G; const lut = this.lut;
    // Kanten aus Normalen und Tiefe (räumliche Konturen für Holographic und Blueprint), Raster im Blueprint-Hintergrund
    const edges = Fn((): any => {   // eslint-disable-line @typescript-eslint/no-explicit-any
      const px = vec2(1).div(screenSize); const n0 = colorToDirection(nrm.sample(screenUV).rgb); const d0 = dep.sample(screenUV).r;
      let e: any = float(0);   // eslint-disable-line @typescript-eslint/no-explicit-any
      for (const o of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const uv2 = screenUV.add(px.mul(vec2(o[0], o[1]).mul(1.2)));
        const n1 = colorToDirection(nrm.sample(uv2).rgb); const d1 = dep.sample(uv2).r;
        e = max(e, smoothstep(0.25, 0.6, float(1).sub(dot(n0, n1)))); e = max(e, smoothstep(0.00004, 0.0003, abs(d1.sub(d0))));
      }
      return e;
    })();
    const bg = step(0.99999, dep.sample(screenUV).r);
    const bloomN = bloom(vec4(emi.rgb.mul(0.35), 1), 0.1, 0.22, 0.9); this.bloomN = bloomN; this.applyLook();
    const grade = Fn((): any => {   // eslint-disable-line @typescript-eslint/no-explicit-any
      let hdr: any = col.rgb.add(bloomN.rgb);   // eslint-disable-line @typescript-eslint/no-explicit-any
      // Holographic/Blueprint: Konturen
      hdr = hdr.add(vec3(0.16, 0.78, 1.0).mul(edges).mul(0.55).mul(G.modeH));
      const gpx = screenUV.mul(screenSize).div(28); const gr = fract(gpx); const gl = max(step(0.965, gr.x), step(0.965, gr.y));
      hdr = mix(hdr, vec3(0.006, 0.02, 0.05).add(vec3(0.03, 0.07, 0.14).mul(gl)), bg.mul(G.modeB));
      hdr = hdr.add(vec3(0.55, 0.75, 1.0).mul(edges).mul(0.9).mul(G.modeB));
      const c: any = max(hdr, vec3(0));   // eslint-disable-line @typescript-eslint/no-explicit-any
      const t = clamp(log2(max(c, vec3(Math.pow(2, -12.47393)))).add(12.47393).div(16.499999), 0, 1);
      const o = texture3D(lut, t.mul(32).add(0.5).div(33)).rgb;
      const lum = (v: any) => dot(v, vec3(0.2126, 0.7152, 0.0722));   // eslint-disable-line @typescript-eslint/no-explicit-any
      const e = emi.rgb; const f = clamp(lum(e).div(max(lum(c), 1e-5)), 0, 1);
      const mx = max(max(c.r, c.g), max(c.b, 1e-6)); const hue = pow(c.div(mx), vec3(1 / 2.2));
      const lo = lum(o); const v0 = hue.mul(lo.div(max(lum(hue), 1e-4))); const v1 = v0.div(max(float(1), max(v0.r, max(v0.g, v0.b))));
      const v = mix(v1, o, smoothstep(0.8, 1.0, lo));
      return vec4(mix(o, v, f.mul(0.6)), 1);
    })();
    let out = grade;
    if (q.aa === 'traa') out = traa(grade, dep, scenePass.getTextureNode('velocity'), cam) as never;
    else if (q.aa === 'smaa') out = smaa(grade) as never;
    rp.outputNode = out; this.pipeline?.dispose(); this.pipeline = rp; this.dirty = true;
    void min;
  }

  /** Lichtstimmung: „ambient“ = Raum gedimmt, LED-Licht trägt die Szene (wie im abgedunkelten Zimmer); „studio“ = helles Studiolicht */
  setLook(l: 'ambient' | 'studio') { this.look = l; this.applyLook(); const d = this.led.image.data as Float32Array; for (const s of this.spills) { const o = (200 + s.fan) * 4; s.light.color.setRGB(d[o], d[o + 1], d[o + 2], THREE.LinearSRGBColorSpace); s.light.intensity = 0.11 * s.w * (l === 'ambient' && this.mode === 'real' ? 0.7 : 0.35); } this.dirty = true; }
  private ledLevel = 0;
  /**
   * Darstellungsmodus (Natural/Cinematic/Immersive) – dieselben drei Lichtinszenierungen wie in den Fotoansichten:
   * eigene Studio-Umgebung (Reflexe), eigenes Hauptlicht (Richtung, Farbe) und eigenes Raumlicht für Tisch und Wand.
   */
  private profile: RtProfile = 'natural'; private envs: Partial<Record<RtProfile, THREE.Texture>> = {}; private base0 = '';
  setProfile(p: RtProfile) {
    if (p === this.profile && this.envs[p]) return; this.profile = p; this.applyLook(); this.dirty = true;
    if (this.envs[p] || !this.base0) return;
    void new HDRLoader().loadAsync(`${this.base0}studio_${p}.hdr`).then(h => { h.mapping = THREE.EquirectangularReflectionMapping; this.envs[p] = h; this.applyLook(); this.dirty = true; }).catch(() => { this.envs[p] = this.envs.natural; });
  }
  /** Lichtfarbe je Lichtset aus der Vorberechnung des Arbeitsplatzes */
  roomTint: number[][] = [[1.04, 1, 0.86], [0.98, 1, 1.06], [0.75, 1, 1.5]];
  private applyLook() {
    const dimd = this.ledLevel; const P = RT_LOOKS[this.profile];
    const a = this.look === 'ambient' && this.mode === 'real';   // Diagnose-Darstellungen behalten ihr eigenes Licht
    const real = this.mode === 'real' && (this.wsOn || a);
    const env = real ? this.envs[this.profile] ?? this.envs.natural : this.envs.cinematic ?? this.envs.natural; if (env && this.scene.environment !== env) this.scene.environment = env;
    this.scene.environmentIntensity = this.wsOn ? P.wsEnv : a ? P.env - P.envDim * dimd : 1;
    if (this.key) {
      this.key.intensity = this.wsOn ? P.wsKey : a ? P.key - P.keyDim * dimd : this.keyBase;
      const kp = real ? P.keyPos : null, t = this.key.target.position; const p0 = kp ? new THREE.Vector3(...kp) : this.keyPos0; if (!this.wsOn) this.key.position.copy(p0); void t;
      this.key.color.setRGB(...(real ? P.keyCol : [1, 0.97, 0.93] as [number, number, number]), THREE.LinearSRGBColorSpace);
    }
    this.deskIr.tint.array!.forEach((v, i) => (v as THREE.Vector3).fromArray(this.roomTint[i]).multiplyScalar(i === RT_ORDER.indexOf(this.profile) ? P.wsRoom : 0)); this.deskIr.k.value = P.wsIr;
    this.G.room.value = this.wsOn ? P.wsIn : a ? P.room - P.roomDim * dimd : 1; this.G.irK.value = a ? P.irK : 0.7; this.G.bladeGlow.value = a ? 2.4 : 1.4;
    if (this.bloomN) { this.bloomN.strength.value = a ? P.bloom : 0.1; this.bloomN.radius.value = a ? 0.45 : 0.22; }
  }
  setQuality(q: Quality) { if (q === this.quality && this.pipeline) return; this.quality = q; this.resize(); this.buildPipeline(); }
  getQuality() { return this.quality; }
  setFps(f: number) { this.fpsLimit = f; }
  setMeasure(on: boolean) { this.measureGpu = on; if (on && !this.timer) { try { this.timer = new THREE.GPUTimer(this.renderer); } catch { this.timer = null; } } }
  getStats() { return this.stats; }
  setAccent(c: [number, number, number]) { (this.G.accent.value as THREE.Color).setRGB(c[0], c[1], c[2]); }
  setMode(m: Mode) { this.mode = m; this.applyLook(); this.dirty = true; }
  /** LED-Farben je Lüfter/Segment (sRGB-Bytes) – Index Lüfter·24+Segment, Mittelwert bei 200+Lüfter */
  setLed(bytes: Uint8Array, force = false) {
    if (this.ledLock && !force) return;
    const d = this.led.image.data as Float32Array; let ch = false;
    for (let i = 0; i < 256 * 4; i++) { const v = srgbToLin(bytes[i] / 255); if (d[i] !== v) { d[i] = v; ch = true; } }
    if (!ch) return;
    this.led.needsUpdate = true; this.dirty = true;
    for (let f = 0; f < 6; f++) { const o = (200 + f) * 4; (this.G.irF.array![f] as THREE.Vector3).set(d[o], d[o + 1], d[o + 2]); }
    if (!this.info.rotors.fan2) (this.G.irF.array![2] as THREE.Vector3).set(0.05, 0.21, 0.5);   // Platz 2 unbelegt: Schein des fest leuchtenden Grafikkarten-Rahmens
    // Belichtung wie Auge und Kamera: je mehr LED-Licht, desto weiter tritt das Raumlicht zurück; ohne RGB bleibt die Hardware erkennbar
    let lv = 0; for (let f = 0; f < 6; f++) { const o = (200 + f) * 4; if (this.info.rotors[`fan${f}`]) lv = Math.max(lv, d[o] * 0.2126 + d[o + 1] * 0.7152 + d[o + 2] * 0.0722, Math.max(d[o], d[o + 1], d[o + 2]) * 0.5); }
    const lvl = Math.min(1, lv / 0.25); if (Math.abs(lvl - this.ledLevel) > 0.02) { this.ledLevel = lvl; this.applyLook(); }
    // Lichtschein der Lüfter auf die Umgebung (Farbe = Mittel des Lüfters, Stärke aus der Leuchtfläche der Ringe)
    for (const h of this.halos) { const o = (200 + h.fan) * 4; const mm = h.s.material as THREE.SpriteMaterial; mm.color.setRGB(d[o], d[o + 1], d[o + 2], THREE.LinearSRGBColorSpace); mm.opacity = this.mode === 'real' ? (this.look === 'ambient' ? 0.22 : 0.1) : 0; }
    for (const s of this.spills) { const o = (200 + s.fan) * 4; s.light.color.setRGB(d[o], d[o + 1], d[o + 2], THREE.LinearSRGBColorSpace); s.light.intensity = 0.11 * s.w * (this.look === 'ambient' && this.mode === 'real' ? 0.7 : 0.35); }   // ≈ π·L·A der Ringe (12 × ~0,004 m²) plus leuchtende Blätter (≈ +22 %), als Punktlicht verteilt
  }
  /** Wärmefarbe je Bauteil-Code (nur gemessene Werte), Status 1 gemessen, 0.5 ohne Sensor */
  setHeat(h: Record<number, { color: [number, number, number] | null; status: number }>) {
    this.heat = h;
    for (const m of [...this.meshes, ...this.cableMeshes.map(x => x.mesh)]) {
      const u = (m.userData as { u?: MatU }).u; const pc = (m.userData as { part?: number }).part ?? 0; if (!u) continue;
      const e = h[pc]; u.meas.value = e ? e.status : 0; if (e?.color) u.heat.value.setRGB(e.color[0], e.color[1], e.color[2], THREE.LinearSRGBColorSpace);
    }
    this.dirty = true;
  }
  resize() {
    const w = Math.max(2, this.canvas.clientWidth), h = Math.max(2, this.canvas.clientHeight);
    const pr = Math.min(devicePixelRatio || 1, Q[this.quality].pr); this.stats.pr = pr; this.stats.w = Math.round(w * pr); this.stats.h = Math.round(h * pr);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dirty = true;
    if (!this.moved && !this.tween && this.info) this.shot(this.cur, true);
  }
  shot(name: string, instant = false) {
    const s = this.info.shots[name]; if (!s) return; this.cur = name; if (!instant) this.moved = false;
    const to: [THREE.Vector3, THREE.Vector3, number] = [new THREE.Vector3(...s.pos), new THREE.Vector3(...s.target), s.lens];
    if (FIT.has(name)) to[0] = this.fit(to[0], to[1], to[2], this.allBox());
    this.go(to, instant);
  }
  /** Arbeitsplatz (Tisch, Monitor, Peripherie) um das Gehäuse: Gruppe in Tisch-Koordinaten, Gehäuse an seiner echten Lage */
  addWorkspace(group: THREE.Group, pose: { x: number; y: number; rz: number }, shots: Record<string, { lens: number; pos: number[]; target: number[] }>) {
    const P = new THREE.Matrix4().makeRotationZ(pose.rz).premultiply(new THREE.Matrix4().makeTranslation(pose.x, pose.y, 0)); const inv = P.clone().invert();
    group.matrixAutoUpdate = false; group.matrix.copy(inv); this.scene.add(group); if (this.floor) this.floor.visible = false; this.wsOn = true; this.applyLook();
    for (const [k, s] of Object.entries(shots)) { const a = new THREE.Vector3(...s.pos).applyMatrix4(inv), b = new THREE.Vector3(...s.target).applyMatrix4(inv); this.info.shots[k] = { lens: s.lens, pos: a.toArray(), target: b.toArray() }; }
    this.controls.maxDistance = 4.5; this.controls.maxPolarAngle = Math.PI * 0.62; this.dirty = true;
    if (this.quality === 'low' && this.pipeline) this.buildPipeline();
  }
  removeWorkspace(group: THREE.Group) { this.scene.remove(group); this.wsOn = false; this.applyLook(); if (this.floor) this.floor.visible = true; this.controls.maxDistance = 3.4; this.controls.maxPolarAngle = Math.PI * 0.53; this.dirty = true; }
  markDirty() { this.dirty = true; }
  private matCtx: { pcb: THREE.Texture; led: THREE.DataTexture; g: ReturnType<typeof makeGlobals> } | null = null; private deskMats = new Map<string, THREE.Material>();
  get globals() { return this.G; }
  /** Arbeitsplatz: Farben der sechs LED-Leisten-Abschnitte (oben/unten × links/Mitte/rechts), Stärke und Raumlicht */
  readonly deskIr = { col: uniformArray(Array.from({ length: 6 }, () => new THREE.Vector3()), 'vec3'), k: uniform(1.7), tint: uniformArray(Array.from({ length: 3 }, () => new THREE.Vector3()), 'vec3') };
  /** Arbeitsplatz-Modell (dieselben Geräte-Modelle wie die Fotoansichten) laden; Materialien über denselben Baukasten wie das Gehäuse */
  async loadDesk(url: string): Promise<{ scene: THREE.Group; place: Record<string, [number[], number]> } | null> {
    try {
      const [g, info] = await Promise.all([new GLTFLoader().loadAsync(url + 'desk.glb'), fetch(url + 'desk.json', { cache: 'no-cache' }).then(r => r.json())]);
      if (Array.isArray(info.roomTint)) { this.roomTint = info.roomTint; this.applyLook(); }
      g.scene.traverse(o => {
        const m = o as THREE.Mesh; if (!m.isMesh) return; const u = m.userData as { mat?: string; kind?: string; dev?: string };
        // Entartete Flächen (z. B. Beschriftungen) liefern Normalen der Länge 0 → NaN im Licht, das Glühen verteilt NaN über das ganze Bild
        const na = m.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined; const pa = m.geometry.getAttribute('position') as THREE.BufferAttribute;
        if (na) { const a = na.array as Float32Array; for (let i = 0; i < a.length; i += 3) { const l = Math.hypot(a[i], a[i + 1], a[i + 2]); if (!(l > 1e-6)) { a[i] = 0; a[i + 1] = 0; a[i + 2] = 1; } else if (Math.abs(l - 1) > 1e-3) { a[i] /= l; a[i + 1] /= l; a[i + 2] /= l; } } na.needsUpdate = true; }
        { const a = pa.array as Float32Array; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) a[i] = 0; }
        if (u.kind === 'static') {
          const d = info.materials[u.mat ?? ''] ?? { kind: 'plain', color: [0.3, 0.3, 0.3], rough: 0.6 }; let mat = this.deskMats.get(u.mat ?? '');
          if (!mat && this.matCtx) { mat = makeMaterial(u.mat ?? '', d, 'static', { ...this.matCtx, ir: this.deskIr as never }); this.deskMats.set(u.mat ?? '', mat); }
          if (mat) m.material = mat; (m.userData as { u?: MatU }).u = newMatState();
        }
        m.castShadow = false; m.receiveShadow = true;
      });
      return { scene: g.scene, place: info.place ?? {} };
    } catch { return null; }
  }
  /** Langsames Kreisen (rad/s) für den Showcase; 0 = aus */
  drift = 0;
  /** Echte 3D-Kamerafahrt zu einer Perspektive (Bogen um das Ziel) */
  flyTo(name: string, dur = 3200) {
    const s = this.info.shots[name]; if (!s) return; this.cur = name; this.moved = false;
    const to: [THREE.Vector3, THREE.Vector3, number] = [new THREE.Vector3(...s.pos), new THREE.Vector3(...s.target), s.lens];
    if (FIT.has(name)) to[0] = this.fit(to[0], to[1], to[2], this.allBox());
    this.tween = { from: [this.camera.position.clone(), this.controls.target.clone(), this.camera.getFocalLength()], to, t0: performance.now(), dur, arc: true };
  }
  private go(to: [THREE.Vector3, THREE.Vector3, number], instant: boolean) {
    if (instant) { this.camera.position.copy(to[0]); this.controls.target.copy(to[1]); this.camera.setFocalLength(to[2]); this.controls.update(); this.dirty = true; return; }
    this.tween = { from: [this.camera.position.clone(), this.controls.target.clone(), this.camera.getFocalLength()], to, t0: performance.now(), dur: 1400 };
  }
  /** Kamera sanft zu einer Bauteilgruppe (aktuelle Lage, auch ausgebaut) */
  focusGroup(g: string) {
    const b = this.groupBox(g); if (!b) return; const c = b.getCenter(new THREE.Vector3());
    const dir = this.camera.position.clone().sub(this.controls.target).normalize(); const lens = 50;
    const pos = this.fit(c.clone().addScaledVector(dir, 0.6), c, lens, b, 0.55);
    this.moved = true; this.go([pos, c, lens], false);
  }
  private allBox() { const b = new THREE.Box3(); for (const g of Object.keys(this.info.groups)) { const x = this.groupBox(g); if (x) b.union(x); } return b; }
  groupBox(g: string) {
    const q = this.info.groups[g]; if (!q) return null; const o = this.offsetOf(g);
    return new THREE.Box3(new THREE.Vector3(...q.lo).add(o), new THREE.Vector3(...q.hi).add(o));
  }
  private fit(pos: THREE.Vector3, tgt: THREE.Vector3, lens: number, box: THREE.Box3, fill = 0.78) {
    const c = this.camera.clone(); c.setFocalLength(lens); c.aspect = this.camera.aspect; c.updateProjectionMatrix();
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z + 0.02 : Math.max(0, box.min.z)));
    let p = pos.clone();
    for (let it = 0; it < 5; it++) {
      c.position.copy(p); c.up.set(0, 0, 1); c.lookAt(tgt); c.updateMatrixWorld();
      let mx = 0, my = 0; for (const k of corners) { const v = k.clone().project(c); mx = Math.max(mx, Math.abs(v.x)); my = Math.max(my, Math.abs(v.y)); }
      const ext = Math.max(mx / fill, my / (fill - 0.04)); p = tgt.clone().add(p.clone().sub(tgt).multiplyScalar(ext));
    }
    return p;
  }
  /** Gesamtversatz einer Gruppe (Montagekette: Grafikkarte fährt mit dem Mainboard) */
  /** Kamera passt den Ausschnitt an die Ziel-Lage aller Bauteile an (Blickrichtung bleibt) */
  private wsOn = false;
  reframe() {
    if (this.wsOn && !Object.values(this.explode).some(v => v > 0.01)) { this.shot(this.cur); return; }   // Arbeitsplatz: Perspektive behalten
    const b = new THREE.Box3();
    for (const [g, q] of Object.entries(this.info.groups)) { const o = this.offsetOf(g, this.explode); b.union(new THREE.Box3(new THREE.Vector3(...q.lo).add(o), new THREE.Vector3(...q.hi).add(o))); }
    const c = b.getCenter(new THREE.Vector3()); const dir = this.camera.position.clone().sub(this.controls.target).normalize(); const lens = this.camera.getFocalLength();
    this.go([this.fit(c.clone().addScaledVector(dir, 1), c, lens, b), c, lens], false);
  }
  offsetOf(g: string, e: Record<string, number> = this.eCur): THREE.Vector3 {
    const v = new THREE.Vector3(); let q: string | null = g;
    while (q) { const d: RtInfo['groups'][string] | undefined = this.info.groups[q]; if (!d) break; v.addScaledVector(new THREE.Vector3(...d.d), q === 'shell' ? 0 : e[q] ?? 0); q = d.parent; }
    return v;
  }
  playAssembly(kind: 'disassemble' | 'assemble', dur = 4800) {
    this.play = { t0: performance.now(), dur, kind }; this.dirty = true;
    const all: Record<string, number> = {}; for (const g of Object.keys(this.info.groups)) all[g] = 1; const keep = this.explode; this.explode = all; this.reframe(); this.explode = keep;   // Ausschnitt für den ganzen Ablauf
  }
  scan(dur = 3600) { this.scanT0 = performance.now(); this.scanDur = dur; this.dirty = true; }
  private scanDur = 3600;
  private bvh = false;
  pick(x: number, y: number): string | null {
    if (!this.bvh) { this.bvh = true; for (const m of this.meshes) (m.geometry as THREE.BufferGeometry & { computeBoundsTree: () => void }).computeBoundsTree(); }   // erst bei Bedarf (schnellerer Start)
    const ray = new THREE.Raycaster(); const v = new THREE.Vector2(x / this.canvas.clientWidth * 2 - 1, -(y / this.canvas.clientHeight) * 2 + 1);
    ray.setFromCamera(v, this.camera); (ray as unknown as { firstHitOnly: boolean }).firstHitOnly = true;
    const hit = ray.intersectObjects(this.meshes.filter(m => (m.userData as { mat?: string }).mat !== 'glass'), false)[0];
    return hit ? ((hit.object.userData as { xg?: string }).xg ?? null) : null;
  }
  /** Sichtbarkeit eines Bauteils aus der aktuellen Kamera (0…1): Strahlen von der Kamera zu Punkten im Bauteil; ein Treffer
   *  eines anderen, undurchsichtigen Bauteils davor = verdeckt. Glas zählt nicht als Verdeckung. */
  visibility(g: string): number {
    const b = this.groupBox(g); if (!b) return 0;
    if (!this.bvh) { this.bvh = true; for (const m of this.meshes) (m.geometry as THREE.BufferGeometry & { computeBoundsTree: () => void }).computeBoundsTree(); }
    const c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()).multiplyScalar(0.3);
    const pts = [c, c.clone().add(new THREE.Vector3(sz.x, 0, sz.z)), c.clone().add(new THREE.Vector3(-sz.x, sz.y, 0)), c.clone().add(new THREE.Vector3(0, -sz.y, -sz.z)), new THREE.Vector3(c.x, c.y, b.max.z - 0.002)];
    const ray = new THREE.Raycaster(); (ray as unknown as { firstHitOnly: boolean }).firstHitOnly = true;
    const opaque = this.meshes.filter(m => (m.userData as { mat?: string }).mat !== 'glass' && m.visible);
    let vis = 0; const cam = this.camera.position;
    for (const p of pts) {
      const d = p.clone().sub(cam); const len = d.length(); ray.set(cam, d.divideScalar(len)); ray.far = len + 0.01;
      const hit = ray.intersectObjects(opaque, false)[0];
      if (!hit || (hit.object.userData as { xg?: string }).xg === g || hit.distance > len - 0.012) vis++;
    }
    return vis / pts.length;
  }
  /** Klick auf ein Gerät des Arbeitsplatzes (Tastatur, Mauspad, Monitor) – Treffer gegen das Gerätemodell; Gehäuse über pick() */
  pickDesk(x: number, y: number, group: THREE.Object3D): string | null {
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(x / this.canvas.clientWidth * 2 - 1, -(y / this.canvas.clientHeight) * 2 + 1), this.camera);
    const cands: THREE.Object3D[] = []; group.traverse(o => { const d = (o.userData as { dev?: string }).dev; if ((o as THREE.Mesh).isMesh && d && d !== 'env') cands.push(o); });
    const hd = ray.intersectObjects(cands, false)[0]; const hc = ray.intersectObjects(this.meshes.filter(m => (m.userData as { mat?: string }).mat !== 'glass'), false)[0];
    if (hc && (!hd || hc.distance < hd.distance)) return 'case';
    return hd ? (hd.object.userData as { dev: string }).dev : null;
  }
  camDistance() { return this.camera.position.distanceTo(this.controls.target); }
  highlight() {
    for (const m of [...this.meshes, ...this.cableMeshes.map(x => x.mesh)]) {
      const g = (m.userData as { xg?: string }).xg; const u = (m.userData as { u?: MatU }).u; if (!u) continue;
      u.hi.value = g && g === this.selected ? 1 : g && g === this.hovered && g !== 'shell' ? 0.45 : 0;
      u.dim.value = this.selected && this.mode !== 'real' && g !== this.selected ? 0.35 : 1;
    }
    this.dirty = true;
  }
  /** Bildschirmlage eines Weltpunkts (CSS-Pixel) – für räumlich verankerte Werte */
  toScreen(p: THREE.Vector3): [number, number, boolean] {
    const v = p.clone().project(this.camera); return [(v.x * 0.5 + 0.5) * this.canvas.clientWidth, (-v.y * 0.5 + 0.5) * this.canvas.clientHeight, v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1];
  }
  anchor(g: string): THREE.Vector3 | null { const b = this.groupBox(g); if (!b) return null; const c = b.getCenter(new THREE.Vector3()); c.z = b.max.z; return c; }
  start() { if (this.running) return; this.running = true; this.last = performance.now(); const loop = () => { if (!this.running) return; this.raf = requestAnimationFrame(loop); void this.frame(); }; this.raf = requestAnimationFrame(loop); }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  private updateCables(off: Record<string, THREE.Vector3>) {
    for (const { mesh, c } of this.cableMeshes) {
      const A = off[c.a] ?? new THREE.Vector3(), B = off[c.b] ?? new THREE.Vector3();
      const pts = c.pts.map((p, i) => { const s = c.s[i]; const w = s * s * (3 - 2 * s); return new THREE.Vector3(p[0] + A.x * (1 - w) + B.x * w, p[1] + A.y * (1 - w) + B.y * w, p[2] + A.z * (1 - w) + B.z * w); });
      const curve = new THREE.CatmullRomCurve3(pts); mesh.geometry.dispose(); mesh.geometry = new THREE.TubeGeometry(curve, Math.max(24, pts.length * 2), c.r, 14, false);
      { const uv = mesh.geometry.getAttribute('uv'), nv = Math.max(5, Math.round(2 * Math.PI * c.r / 0.0026)), nu = curve.getLength() / (2 * Math.PI * c.r / nv) * 0.8; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * nu, uv.getY(i) * nv); }   // Fadenteilung des Gewebes
    }
  }
  private buildAir() {
    // Schematischer Luftstrom: von den Ansauglüftern durchs Gehäuse zu den Abluftlüftern (Richtung aus der Konfiguration)
    const R = this.info.rotors; const ins = Object.values(R).filter(r => !r.gpu && r.dir === 'in'), outs = Object.values(R).filter(r => !r.gpu && r.dir === 'out');
    if (!ins.length || !outs.length) return;
    // Strömungsrichtung unabhängig davon, zu welcher Seite der Lüfter leuchtet: Ansaugen zur Gehäusemitte, Abluft von ihr weg
    const sh = this.info.groups.shell; const mid = new THREE.Vector3(...sh.lo).add(new THREE.Vector3(...sh.hi)).multiplyScalar(0.5);
    const flow = (r: { c: number[]; axis: number[] }, s: 1 | -1) => { const v = new THREE.Vector3(...r.axis).normalize(); return v.multiplyScalar(Math.sign(v.dot(mid.clone().sub(new THREE.Vector3(...r.c)))) * s || 1); };
    const N = 900; const seeds: { path: THREE.Vector3[]; t: number; sp: number }[] = [];
    for (let i = 0; i < N; i++) {
      const a = ins[i % ins.length], b = outs[Math.floor(Math.random() * outs.length)];
      const ax = flow(a, 1), bx = flow(b, -1); const rnd = () => { const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5); return v.multiplyScalar(0.09); };
      const p0 = new THREE.Vector3(...a.c).add(rnd().projectOnPlane(ax)).addScaledVector(ax, -0.04);
      const p3 = new THREE.Vector3(...b.c).add(rnd().projectOnPlane(bx).multiplyScalar(0.8)).addScaledVector(bx, 0.07);
      const p1 = p0.clone().addScaledVector(ax, 0.16 + Math.random() * 0.06), p2 = new THREE.Vector3(...b.c).addScaledVector(bx, -0.1).add(rnd());
      seeds.push({ path: [p0, p1, p2, p3], t: Math.random(), sp: 0.7 + Math.random() * 0.6 });
    }
    // Kurze, in Strömungsrichtung gestreckte Leuchtpartikel (WebGPU zeichnet Punkte nur 1 Pixel groß → Instanzen statt Points);
    // Farbe von Blau (Ansaugen) nach Orange (Abluft) wie in der Fotoansicht
    const geo = new THREE.SphereGeometry(0.001, 5, 3);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.38 });
    const pts = new THREE.InstancedMesh(geo, mat, N); pts.frustumCulled = false; pts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < N; i++) pts.setColorAt(i, new THREE.Color(0.3, 0.7, 1));
    this.scene.add(pts); this.air = { pts, seeds };
  }

  private async frame() {
    const now = performance.now(); if (this.busy || now - this.last < 1000 / this.fpsLimit - 1) return;
    if (now - this.lastEnd < this.lastDur) return;   // langsame Grafik: nie mehr als die Hälfte der Zeit rendern (Bedienung bleibt flüssig)
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now; let anim = false;
    if (this.tween) {
      const k = Math.min(1, (now - this.tween.t0) / this.tween.dur); const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      this.controls.target.lerpVectors(this.tween.from[1], this.tween.to[1], e);
      if (this.tween.arc) {   // Kamerafahrt auf einem Bogen um das Gehäuse (keine Fahrt durch die Hardware)
        const a = this.tween.from[0].clone().sub(this.tween.from[1]), b = this.tween.to[0].clone().sub(this.tween.to[1]);
        const ra = a.length(), rb = b.length(); const q = new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
        const qe = new THREE.Quaternion().slerp(q, e); const r = ra + (rb - ra) * e + Math.sin(e * Math.PI) * 0.12 * Math.max(ra, rb);
        this.camera.position.copy(this.controls.target).add(a.normalize().applyQuaternion(qe).multiplyScalar(r));
      } else this.camera.position.lerpVectors(this.tween.from[0], this.tween.to[0], e);
      this.camera.setFocalLength(this.tween.from[2] + (this.tween.to[2] - this.tween.from[2]) * e); this.dirty = true; if (k >= 1) this.tween = null;
    } else if (this.drift && !this.moved) {   // Showcase: langsames Kreisen um das Ziel
      const off = this.camera.position.clone().sub(this.controls.target); off.applyAxisAngle(new THREE.Vector3(0, 0, 1), this.drift * dt);
      this.camera.position.copy(this.controls.target).add(off); anim = true;
    }
    this.controls.update();
    // Darstellung weich überblenden
    const tgt = { T: this.mode === 'thermal' ? 1 : 0, H: this.mode === 'holo' ? 1 : 0, B: this.mode === 'blueprint' ? 1 : 0 }; const a = 1 - Math.exp(-dt * 6);
    for (const k of ['T', 'H', 'B'] as const) { const d = tgt[k] - this.modeV[k]; if (Math.abs(d) > 0.001) { this.modeV[k] += d * a; anim = true; } else this.modeV[k] = tgt[k]; }
    this.G.modeT.value = this.modeV.T; this.G.modeH.value = this.modeV.H; this.G.modeB.value = this.modeV.B;
    this.floor.visible = !this.wsOn && this.modeV.H + this.modeV.B < 0.5;   // Holographic/Blueprint  ohne Studioboden; am Arbeitsplatz ist die Tischplatte der Boden (sonst Streifen durch zwei gleich hohe Flächen)
    if (this.pumpDisp) this.pumpDisp.mesh.visible = this.modeV.H + this.modeV.B < 0.5;
    this.scene.background = this.modeV.B > 0.5 ? new THREE.Color().setRGB(0.006, 0.02, 0.05, THREE.LinearSRGBColorSpace) : new THREE.Color(0x000000);
    // Explosion: Ablauf (Demontage/Zusammenbau, gestaffelt) oder Zielwerte je Gruppe, weich angefahren
    let eT: Record<string, number> = this.explode;
    if (this.play) {
      const T = Math.min(1, (now - this.play.t0) / this.play.dur); const k = this.play.kind === 'disassemble' ? T : 1 - T; eT = seqE(Object.keys(this.info.groups), k);
      for (const g of Object.keys(this.info.groups)) this.eCur[g] = eT[g] ?? 0;
      if (T >= 1) { const kind = this.play.kind; this.play = null; this.onPlayEnd?.(kind); }
      anim = true;
    } else {
      const b = 1 - Math.exp(-dt * 5);
      for (const g of Object.keys(this.info.groups)) { const c = this.eCur[g] ?? 0, t = g === 'shell' ? 0 : eT[g] ?? 0; if (Math.abs(t - c) > 0.0005) { this.eCur[g] = c + (t - c) * b; anim = true; } else this.eCur[g] = t; }
    }
    if (anim || this.offDirty) {
      const off: Record<string, THREE.Vector3> = {};
      for (const g of Object.keys(this.info.groups)) { off[g] = this.offsetOf(g); for (const o of this.groupObjs.get(g) ?? []) o.position.copy((o.userData as { base: THREE.Vector3 }).base).add(off[g]); }
      off.cable = new THREE.Vector3(); this.updateCables(off); this.offDirty = anim; this.dirty = true;
      for (const rt of this.rotors) { const m = rt.key.match(/^fan(\d)$/); if (m) (this.G.fanC.array![+m[1]] as THREE.Vector3).copy(rt.c).add(off[rt.xg] ?? off.cable); }
      for (const s of this.spills) { const r = this.info.rotors[`fan${s.fan}`]; const g = this.rotors.find(x => x.key === `fan${s.fan}`)?.xg; if (r && g) s.light.position.set(r.c[0], r.c[1], r.c[2]).addScaledVector(new THREE.Vector3(...r.axis), s.d).add(off[g]); }
      for (const h of this.halos) { const r = this.info.rotors[`fan${h.fan}`]; const g = this.rotors.find(x => x.key === `fan${h.fan}`)?.xg; if (r && g) h.s.position.set(r.c[0], r.c[1], r.c[2]).addScaledVector(new THREE.Vector3(...r.axis), 0.06).add(off[g]); }
    }
    // Scan
    if (this.scanT0 >= 0) {
      const k = (now - this.scanT0) / this.scanDur; const b = this.info.groups.shell;
      if (k >= 1) { this.scanT0 = -1; this.G.scanOn.value = 0; this.scanPlane.visible = false; }
      else { const x = b.hi[0] + 0.02 - (b.hi[0] - b.lo[0] + 0.04) * (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2); this.G.scanX.value = x; this.G.scanOn.value = Math.min(1, Math.min(k, 1 - k) * 8);
        this.scanPlane.visible = true; this.scanPlane.position.set(x, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2 + 0.01); }
      anim = true; this.dirty = true;
    }
    // Lüfter: Drehzahl aus den Messwerten, im Verhältnis verlangsamt (sonst Stroboskop-Effekt bei 60 Bildern/s)
    let spinning = false;
    for (const rt of this.rotors) {
      const rpm = this.rpm[rt.key]; if (!rpm || this.spin <= 0) continue; spinning = true;
      rt.angle += rpm / 60 * Math.PI * 2 * this.spin * dt * (this.info.rotors[rt.key].dir === 'out' ? -1 : 1);
      rt.obj.quaternion.setFromAxisAngle(rt.axis, rt.angle);
      const fm = rt.key.match(/^fan(\d)$/); if (fm) (this.G.blur.array as number[])[+fm[1]] = Math.max(0, Math.min(1, (rpm / 60 * this.spin * 9 / 60 - 0.12) / 0.5));   // Blattwechsel je Bild → Verwischung
    }
    // Luftstrom
    if (this.airflow && !this.air) this.buildAir();
    if (this.air) {
      this.air.pts.visible = this.airflow;
      if (this.airflow) {
        const rp = Object.values(this.rpm).filter((v): v is number => !!v); const sp = rp.length ? rp.reduce((x, y) => x + y, 0) / rp.length / 1000 : 0.6;
        const im = this.air.pts; const tmp = new THREE.Vector3(), nx = new THREE.Vector3(), go = this.offsetOf('shell');
        const q = new THREE.Quaternion(), sc = new THREE.Vector3(), mtx = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
        const cIn = new THREE.Color(0.25, 0.62, 1), cOut = new THREE.Color(1, 0.55, 0.22);
        this.air.seeds.forEach((s, i) => {
          s.t = (s.t + dt * 0.35 * s.sp * Math.max(0.25, sp)) % 1; bez(s.path, s.t, tmp); bez(s.path, Math.min(1, s.t + 0.01), nx);
          const d = nx.sub(tmp); const len = d.length(); if (len > 1e-6) q.setFromUnitVectors(up, d.divideScalar(len));
          const fade = Math.min(1, s.t * 6, (1 - s.t) * 6); const sz = 0.7 + (i % 7) * 0.08; sc.set(fade * sz, fade * 9 * sz, fade * sz);
          mtx.compose(tmp.add(go), q, sc); im.setMatrixAt(i, mtx); im.setColorAt(i, col.copy(cIn).lerp(cOut, s.t));
        });
        im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; spinning = true;
      }
    }
    if (this.dirty) { this.settle = Q[this.quality].aa === 'traa' ? 24 : 1; this.dirty = false; }
    if (this.settle <= 0 && !spinning && !anim) return;
    this.settle--;
    this.busy = true; const t0 = performance.now();
    try {
      let timed = false;
      if (this.measureGpu && this.timer) { try { this.timer.begin(); timed = true; } catch { this.timer = null; } }
      this.pipeline.render();
      if (!this.firstDone) { this.firstDone = true; const f = this.onFirstFrame; if (f) requestAnimationFrame(() => f()); }
      if (timed && this.timer) { try { void this.timer.end().then(m => { if (m) this.gpuAcc.push(m.delta); }).catch(() => { this.timer = null; }); } catch { this.timer = null; } }
    } finally { this.busy = false; }
    const t1 = performance.now(); this.lastDur = t1 - t0 > 12 ? t1 - t0 : 0; this.lastEnd = t1;
    this.cpuAcc += t1 - t0; this.frames++;
    if (now - this.tStat > 1000) {
      const s = (now - this.tStat) / 1000; this.stats.fps = this.frames / s; this.stats.cpuMs = this.frames ? this.cpuAcc / this.frames : 0;
      this.stats.gpuMs = this.gpuAcc.length ? this.gpuAcc.reduce((x, y) => x + y, 0) / this.gpuAcc.length : null; this.gpuAcc = [];
      const inf = this.renderer.info.render; this.stats.calls = inf.drawCalls ?? 0; this.stats.triangles = inf.triangles ?? 0;
      this.frames = 0; this.cpuAcc = 0; this.tStat = now;
    }
    this.onFrame?.();
  }
  private offDirty = true; private floor!: THREE.Mesh; private lastEnd = 0; private lastDur = 0;
  /** Vergleichsbild: exakt die Blender-Kamera (Lage, Brennweite, Seitenverhältnis), Auflösung wie das Cycles-Rendering */
  /** Messbild direkt vom Grafikpfad (WebGPU wie WebGL2): Pipeline in ein Renderziel zeichnen und die Pixel zurücklesen */
  async readPipeline(w: number, h: number, frames = 4): Promise<Uint8Array> {
    const rt = new THREE.RenderTarget(w, h); const r = this.renderer; r.setRenderTarget(rt); for (let i = 0; i < frames; i++) { this.pipeline.render(); await new Promise(q => setTimeout(q, 60)); }
    r.setRenderTarget(null); const px = await r.readRenderTargetPixelsAsync(rt, 0, 0, w, h) as Uint8Array; rt.dispose(); return px;
  }
  async renderReference(w: number, h: number, frames = 32): Promise<string> {
    this.stop(); const r = this.info.render.cam; const m = new THREE.Matrix4().set(...(r.mw.flat() as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number]));
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); this.camera.aspect = w / h;
    this.tween = null; this.controls.enabled = false;
    const pos = new THREE.Vector3().setFromMatrixPosition(m), fwd = new THREE.Vector3(-m.elements[8], -m.elements[9], -m.elements[10]);
    this.camera.position.copy(pos); this.controls.target.copy(pos.clone().add(fwd)); this.camera.up.set(0, 0, 1); this.camera.lookAt(this.controls.target);
    this.camera.setFocalLength(r.lens); this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld(true);
    for (let i = 0; i < frames; i++) this.pipeline.render();
    return this.canvas.toDataURL('image/png');
  }
  dispose() { this.stop(); this.controls?.dispose(); this.pipeline?.dispose(); this.renderer?.dispose(); }
}

function bez(p: THREE.Vector3[], t: number, out: THREE.Vector3) {
  const u = 1 - t; return out.set(0, 0, 0).addScaledVector(p[0], u * u * u).addScaledVector(p[1], 3 * u * u * t).addScaledVector(p[2], 3 * u * t * t).addScaledVector(p[3], t * t * t);
}
function seqE(groups: string[], T: number): Record<string, number> {
  const seq = DISASSEMBLY.filter(g => groups.includes(g)); const n = seq.length; const dur = 0.28; const st = n > 1 ? (1 - dur) / (n - 1) : 0; const e: Record<string, number> = { shell: 0 };
  seq.forEach((g, i) => { const k = Math.max(0, Math.min(1, (T - i * st) / dur)); e[g] = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; });
  return e;
}
function srgbToLin(c: number) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
async function loadImage(url: string) { const r = await fetch(url, { cache: 'no-cache' }); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }
function makeLut(img: ImageBitmap) {
  const c = new OffscreenCanvas(33 * 33, 33).getContext('2d')!; c.drawImage(img, 0, 0); const px = c.getImageData(0, 0, 33 * 33, 33).data;
  const d = new Uint8Array(px.buffer.slice(0));   // derselbe Streifen wie in der Fotoansicht, direkt als 33³-Würfel gelesen
  const t = new THREE.Data3DTexture(d, 33, 33, 33); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t;
}
