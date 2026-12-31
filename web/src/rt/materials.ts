// @ts-nocheck – TSL-Knotentypen sind für die verketteten Ausdrücke zu eng; Laufzeit prüft der Shader-Compiler
// PBR-Materialbibliothek der Echtzeit-Engine: aus den Beschreibungen der Blender-Materialien (Principled BSDF + prozedurale Art)
// werden Node-Materialien. Die prozeduralen Strukturen (gebürstet, Pulver, Lochblech, Platine, Geflecht) werden wie in Blender in
// Objektkoordinaten berechnet – ohne Bildtexturen, scharf bei jedem Abstand; feine Strukturen blenden mit dem Pixelabstand aus.
// Alle Darstellungen (Real, Thermal, Holographic, Blueprint, Scan) laufen über gemeinsame Uniforms derselben Materialien.
import * as THREE from 'three/webgpu';
import {
  cameraViewMatrix,  abs, atan, attribute, bumpMap, cameraPosition, clamp, color, cross, dot, exp, float, floor, fract, fwidth, int, length, max, min, mix, mod, mrt, mx_fractal_noise_float, mx_noise_float,
  normalLocal, normalView, normalWorld, normalize, positionLocal, reflect, positionViewDirection, positionWorld, pow, screenCoordinate, sin, smoothstep, step, texture, triplanarTexture,
  uniform, uniformArray, uv, vec2, vec3, vec4,
} from 'three/tsl';

export interface MatDesc {
  kind: 'plain' | 'brushed' | 'powder' | 'perforated' | 'pcb' | 'braid' | 'plaster' | 'emit';
  color: number[]; rough?: number; metal?: number; spec?: number; coat?: number; trans?: number; ior?: number; sss?: number; sheen?: number;
  emit?: number[]; emitStrength?: number; strength?: number;
  streak?: number[]; lo?: number; hi?: number; bump?: number; scale?: number; pitch?: number; hole?: number; see?: boolean;
}
/** Gemeinsame Uniforms aller Materialien */
export function makeGlobals() {
  return {
    modeT: uniform(0), modeH: uniform(0), modeB: uniform(0),             // Thermal, Holographic, Blueprint (0…1, weich überblendet)
    scanX: uniform(-10), scanOn: uniform(0), ledGain: uniform(1), room: uniform(1), bladeGlow: uniform(1.6), accent: uniform(new THREE.Color(0x00e5ff)),
    fanC: uniformArray(Array.from({ length: 8 }, () => new THREE.Vector3()), 'vec3'), fanU: uniformArray(Array.from({ length: 8 }, () => new THREE.Vector3(0, 0, 1)), 'vec3'), fanA: uniformArray(Array.from({ length: 8 }, () => new THREE.Vector3(0, 0, 1)), 'vec3'),
    spillOn: uniform(1), blur: uniformArray(new Array(8).fill(0), 'float'),   // Bewegungsunschärfe je Lüfter (0 scharf … 1 verwischt)
    irF: uniformArray(Array.from({ length: 6 }, () => new THREE.Vector3()), 'vec3'), irK: uniform(1),   // Farbe je Lüfter für das vorberechnete Lüfterlicht
  };
}
export type Globals = ReturnType<typeof makeGlobals>;
export interface MatCtx { pcb: THREE.Texture; led: THREE.DataTexture; g: Globals; /** Farben der sechs vorberechneten Lichter (Tisch: LED-Leisten) und Stärke des Raumlichts */ ir?: { col: THREE.UniformArrayNode; k: THREE.UniformNode; tint: THREE.UniformArrayNode} }
/** je Material: Auswahl, Wärmefarbe (nur mit Messwert), Status (1 gemessen, 0.5 ohne Sensor, 0 kein Bauteil), Abblenden */
export interface MatU { hi: { value: number }; heat: { value: THREE.Color }; meas: { value: number }; dim: { value: number } }

const lin = (c: number[]) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);
const fade = (p, freq: number) => float(1).sub(smoothstep(0.35, 0.9, length(fwidth(p)).mul(freq)));
const CY = vec3(0.16, 0.78, 1.0);

const BLACK = new THREE.Color(0, 0, 0);
/** Zustand je Bauteil (wird über Objekt-Uniforms in den gemeinsamen Shader gereicht) */
export function newMatState(): MatU { return { hi: { value: 0 }, heat: { value: new THREE.Color(0, 0, 0) }, meas: { value: 0 }, dim: { value: 1 } }; }
export function makeMaterial(name: string, d: MatDesc, kind: string, ctx: MatCtx): THREE.Material {
  const G = ctx.g; let rough = d.rough ?? 0.5; const metal = d.metal ?? 0;
  const nv = clamp(abs(dot(normalView, positionViewDirection.negate())), 0, 1); const fres = pow(float(1).sub(nv), 5);
  // Je Bauteil verschiedene Werte (Auswahl, Wärme, Messstatus, Abblenden) über Objekt-Uniforms: ein Material (= ein Shader) für alle Teile
  // gleicher Art statt eines eigenen Shaders je Bauteil – das verkürzt die Shader-Erzeugung beim Start erheblich.
  const st = (o: THREE.Object3D) => (o.userData as { u?: MatU }).u;
  const U = {
    hi: uniform(0).onObjectUpdate(({ object }) => st(object)?.hi.value ?? 0),
    heat: uniform(new THREE.Color(0, 0, 0)).onObjectUpdate(({ object }) => st(object)?.heat.value ?? BLACK),
    meas: uniform(0).onObjectUpdate(({ object }) => st(object)?.meas.value ?? 0),
    dim: uniform(1).onObjectUpdate(({ object }) => st(object)?.dim.value ?? 1),
  };
  const special = float(1).sub(clamp(G.modeH.add(G.modeB), 0, 1));        // 1 = reale Darstellung (auch Thermal)
  // Dünnes Glas: Spiegelung nach Fresnel, Hintergrund mit der Glasfarbe getönt (src·1 + dst·T). Kanten der Scheibe (streifender Blick)
  // spiegeln stärker; keine Bildschirm-Refraktion nötig – bei planem Glas fällt sie weg.
  if (name === 'glass' || name === 'mirror_top') {
    const mt = name === 'mirror_top';
    const m = new THREE.MeshPhysicalNodeMaterial({ color: mt ? lin(d.color.map(v => v * 0.12)) : 0x000000, roughness: mt ? 0.35 : Math.max(0.015, d.rough ?? 0.02), metalness: 0, ior: d.ior ?? 1.45 });
    m.specularIntensity = mt ? 0.1 : Math.min(1, (d.spec ?? 0.5) * 2);   // Nabenspiegel: keine weiße Raumspiegelung
    const F = float(0.04).add(float(0.96).mul(fres));
    const tint = d.color[0] * 0.2126 + d.color[1] * 0.7152 + d.color[2] * 0.0722;
    const T = mt ? float(0.5) : float(1).sub(F).mul(Math.min(1, tint)).mul(mix(float(1), float(0.94), G.modeB));
    m.transparent = true; m.depthWrite = false; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.SrcAlphaFactor; m.blendEquation = THREE.AddEquation;
    m.opacityNode = T.mul(U.dim).add(float(1).sub(U.dim)); m.side = THREE.DoubleSide;
    // Holographic/Blueprint: Scheibe nur als Kontur
    m.emissiveNode = CY.mul(fres).mul(0.25).mul(G.modeH).add(vec3(0.55, 0.75, 1).mul(fres).mul(0.18).mul(G.modeB));
    if (!mt) {
      // Spiegelung der beleuchteten Lüfter in den Scheiben (wie auf den Fotos): der reflektierte Blickstrahl wird mit der Lüfterebene
      // geschnitten – scharf abgebildete Scheibe mit dunkler Nabe statt eines weichen Flecks. Stärke nach Fresnel für beide Glasflächen.
      const v = normalize(positionWorld.sub(cameraPosition)); const nf = normalize(normalWorld).mul(dot(normalWorld, v).sign().negate());
      const r = reflect(v, nf); let acc = vec3(0);
      for (let f = 0; f < 6; f++) {
        const c = G.fanC.element(f), a = normalize(G.fanA.element(f)); const den = dot(r, a); const t = dot(c.add(a.mul(0.012)).sub(positionWorld), a).div(min(den, float(-0.02)));
        const q = positionWorld.add(r.mul(t)).sub(c); const rr = length(q.sub(a.mul(dot(q, a)))); const facing = step(den, -0.02).mul(step(0.005, t));
        const up = normalize(G.fanU.element(f)); const qu = abs(dot(q, up)), qr = abs(dot(q, cross(up, a))); const s = mix(qu, qr, step(0.5, abs(a.y))), s2 = max(qu, qr); const diag = qu.add(qr);
        const disc = smoothstep(0.0185, 0.021, rr).mul(float(1).sub(smoothstep(0.052, 0.0545, rr))).mul(mix(float(1.7), float(0.8), smoothstep(0.02, 0.036, rr)));
        const edge = smoothstep(0.0565, 0.0575, s).mul(float(1).sub(smoothstep(0.0595, 0.0605, s))).mul(float(1).sub(smoothstep(0.088, 0.09, diag))).add(smoothstep(0.0875, 0.0885, diag).mul(float(1).sub(smoothstep(0.0905, 0.0915, diag))).mul(float(1).sub(smoothstep(0.0595, 0.0605, s2))));
        acc = acc.add(vec3(G.irF.element(f)).mul(disc.add(edge.mul(1.6))).mul(facing));
      }
      const R2 = F.mul(2).div(F.add(1));
      m.emissiveNode = m.emissiveNode.add(acc.mul(R2).mul(G.ledGain).mul(special).mul(float(1).sub(G.modeT)));
    }
    return m;
  }
  if (d.kind === 'emit') {
    const m = new THREE.MeshStandardNodeMaterial({ color: 0x000000, roughness: 0.6 });
    if (name === 'gpu_led') { const c = vec3(0.22, 0.72, 1.25).mul(1.7).mul(special.mul(0.85).add(0.15)); m.emissiveNode = c; m.mrtNode = mrt({ led: vec4(c.mul(0.6), 1) }); return m; }   // Rahmen der Grafikkarte: eisblau (Foto)
    m.emissiveNode = color(lin(d.color)).mul(d.strength ?? 1).mul(special.mul(0.85).add(0.15));
    return m;
  }
  // Dunkle Metalle: eloxiertes Aluminium spiegelt wie eine dünne Schicht (mind. ~3,5 % Reflexion), etwas klarerer Glanz
  let col = d.color;
  if (metal > 0.5) { const l = col[0] * 0.2126 + col[1] * 0.7152 + col[2] * 0.0722; if (l < 0.035) { const k = 0.035 / Math.max(l, 1e-4); col = col.map(v => Math.min(1, v * k)); } rough *= 0.85; }
  const m = new THREE.MeshPhysicalNodeMaterial({ color: lin(col), roughness: rough, metalness: metal, ior: d.ior ?? 1.45 });
  m.specularIntensity = Math.min(1, (d.spec ?? 0.5) * 2);
  if (d.coat) { m.clearcoat = d.coat; m.clearcoatRoughness = 0.08; }
  if (d.sheen) { m.sheen = d.sheen; m.sheenRoughness = 0.5; }
  const p = positionLocal; let baseCol = color(lin(col)); let roughN = float(rough);
  let reliefN: any = null;   // eslint-disable-line @typescript-eslint/no-explicit-any
  let braidF: any = null;   // eslint-disable-line @typescript-eslint/no-explicit-any
  switch (d.kind) {
    case 'brushed': {
      const s = d.streak ?? [3, 420, 420]; const q = p.mul(vec3(s[0], s[1], s[2])).mul(6);
      const f = mx_fractal_noise_float(q, 4).mul(0.5).add(0.5); const fd = fade(q, 1);
      roughN = mix(float(rough), mix(float((d.lo ?? rough - 0.1) * (metal > 0.5 ? 0.85 : 1)), float((d.hi ?? rough + 0.1) * (metal > 0.5 ? 0.85 : 1)), f), fd);
      m.normalNode = bumpMap(f.mul(0.0002).mul(fd), float((d.bump ?? 0.04) * 6));
      break;
    }
    case 'powder': {
      const q = p.mul(d.scale ?? 1800); const f = mx_noise_float(q).mul(0.5).add(0.5); const fd = fade(q, 1);
      roughN = mix(float(rough), mix(float(d.lo ?? rough - 0.08), float(d.hi ?? rough + 0.08), f), fd);
      m.normalNode = bumpMap(f.mul(0.00015).mul(fd), float((d.bump ?? 0.06) * 6));
      break;
    }
    case 'perforated': {
      // echtes Wabenraster in der Ebene der Fläche (Achsen nach der Flächennormale), sechseckige Löcher
      const an = abs(normalLocal), nx = step(0.7, an.x), nz = step(0.7, an.z); const R3 = Math.sqrt(3);
      const q = vec2(mix(p.x, p.y, nx), mix(p.z, p.y, nz)).div(d.pitch ?? 0.004); const hex = (v) => { const a = abs(v); return max(a.x, a.x.mul(0.5).add(a.y.mul(R3 / 2))); };
      const per = vec2(1, R3), hp = vec2(0.5, R3 / 2); const dd = min(hex(mod(q, per).sub(hp)), hex(mod(q.sub(hp), per).sub(hp))); const h = d.hole ?? 0.34;
      const fd = fade(q, 1); const st = mix(float(0.62), smoothstep(h - 0.03, h + 0.03, dd), fd);
      baseCol = mix(color(0x000000), color(lin(col)), st); roughN = mix(float(1), float(rough), st);
      m.normalNode = bumpMap(st.mul(0.0006).mul(fd), float(0.25));
      if (d.see) { m.opacityNode = st; m.alphaTest = 0.5; }
      break;
    }
    case 'plaster': {   // Strukturputz: weiche Körner, vom Streiflicht der Deckenleuchte modelliert
      const n1 = mx_noise_float(p.mul(d.scale ?? 88)).mul(0.5).add(0.5), n2 = mx_noise_float(p.mul(26)).mul(0.5).add(0.5); const fd = fade(p.mul(d.scale ?? 88), 0.6);
      const f = smoothstep(0.38, 0.68, n1).add(n2.mul(0.25)); m.normalNode = bumpMap(f.mul(0.0022).mul(fd), float(1));
      const g1 = mx_noise_float(p.add(vec3(0.0016, 0, 0.0030)).mul(d.scale ?? 88)).mul(0.5).add(0.5); reliefN = float(1).add(smoothstep(0.38, 0.68, n1).sub(smoothstep(0.38, 0.68, g1)).mul(0.2).mul(fd));
      break;
    }
    case 'pcb': {
      const t = triplanarTexture(texture(ctx.pcb), null, null, float(d.scale ?? 3.2), p);
      baseCol = t.rgb; m.normalNode = bumpMap(dot(t.rgb, vec3(0.3, 0.59, 0.11)).mul(0.0002), float(1.5));
      break;
    }
    case 'braid': {
      // Köpergewebe entlang der Leitung: zwei Fadenscharen über Kreuz, abwechselnd oben (UV in Fäden, siehe updateCables)
      const t = uv(), pq = t.x.add(t.y), qq = t.x.sub(t.y); const par = mod(floor(pq).add(floor(qq)), float(2));
      const w = mix(abs(sin(qq.mul(Math.PI))), abs(sin(pq.mul(Math.PI))), par);
      const fd = float(1).sub(smoothstep(0.25, 0.8, max(fwidth(t.x), fwidth(t.y)))); const f = mix(float(0.45), pow(w, 0.7), fd);
      roughN = mix(float(d.lo ?? rough + 0.15), float(d.hi ?? rough - 0.15), f);
      m.normalNode = bumpMap(f.mul(0.0006).mul(fd), float((d.bump ?? 0.14) * 6));
      braidF = f;   // Gewebe auch in der Farbe: hellere Fadenkreuzungen, dunkle Zwischenräume (textile Ummantelung)
      break;
    }
  }
  const sp = clamp(G.modeH.add(G.modeB), 0, 1);
  const navy = vec3(0.006, 0.02, 0.05);
  if (braidF) baseCol = baseCol.mul(mix(float(0.55), float(2.4), braidF));
  m.colorNode = mix(mix(baseCol, baseCol.mul(0.12), G.modeT), mix(vec3(0), navy, G.modeB), sp).mul(U.dim);
  m.roughnessNode = mix(name.startsWith('mirror') ? float(0.55) : roughN, float(1), sp); m.metalnessNode = mix(float(name.startsWith('mirror') ? 0 : metal), float(0), sp);
  if (ctx.ir && (d.kind === 'plaster' || name === 'leg' || name === 'wood')) { m.colorNode = (m.colorNode as any).mul(0.06); m.specularIntensityNode = float(0); }   // eslint-disable-line @typescript-eslint/no-explicit-any -- Wand/Boden: nur vorberechnetes Licht (mit Schatten), kein pauschales Umgebungslicht
  // Vorberechnetes Innenlicht (diffus, mit Schatten und indirektem Licht aus Cycles): Albedo × Beleuchtung je Vertex
  // Platine (matter Lötstopplack) und RAM-Kühler: punktförmige Hilfslichter würden hier grelle weiße Flecken spiegeln
  if (d.kind === 'pcb') { m.roughnessNode = mix(float(0.78), float(1), sp); m.specularIntensityNode = float(0.25); m.clearcoat = 0; m.clearcoatNode = float(0); }
  if (name === 'ram' || name === 'heat_dark') { m.roughnessNode = mix(float(0.62), float(1), sp); m.metalnessNode = float(0); m.specularIntensityNode = float(0.3); }
  if (name === 'foot' || name === 'cabinet') { m.colorNode = (m.colorNode as any).mul(0.3); m.metalnessNode = float(0); m.specularIntensityNode = float(0.2); }   // eslint-disable-line @typescript-eslint/no-explicit-any -- Standfüße liegen im Schatten des Gehäuses
  // Gehäuse: Innenlicht in Farbe; Arbeitsplatz: je Kanal ein Lichtset (Natural/Cinematic/Immersive), gewichtet mit Farbe und Stärke
  const irr = attribute('_irr', 'vec3'); const tE = (k: number): any => ctx.ir!.tint.element(k);   // eslint-disable-line @typescript-eslint/no-explicit-any
  const stK = name === 'leg' || name === 'wood' ? 0.04 : 1;   // Boden und Tischbeine liegen beim Studiolicht im Dunkeln (wie im Foto)
  const roomL: any = ctx.ir ? tE(0).mul(irr.x).add(tE(1).mul(irr.y).mul(stK)).add(tE(2).mul(irr.z).mul(stK)) : irr.mul(G.room);   // eslint-disable-line @typescript-eslint/no-explicit-any
  let emis = kind === 'ring' ? vec3(0) : baseCol.rgb.mul(1 - metal).mul(roomL).mul(float(1).sub(G.modeT.mul(0.88))).mul(special);
  // Licht der einzelnen Lüfter (Tisch: der LED-Leisten) auf der Umgebung: je Vertex mit Schatten und Rückstrahlung vorberechnet, hier nur
  // noch mit der aktuellen LED-Farbe gewichtet – physikalisch plausible indirekte Beleuchtung ohne zusätzliche Echtzeit-Lichtquellen
  if (kind !== 'ring' && name !== 'blade') {
    const A = attribute('_ira', 'vec3'), B2 = attribute('_irb', 'vec3'), C = ctx.ir ? ctx.ir.col : G.irF; const e = (k: number) => C.element(k);
    const gi = e(0).mul(A.x).add(e(1).mul(A.y)).add(e(2).mul(A.z)).add(e(3).mul(B2.x)).add(e(4).mul(B2.y)).add(e(5).mul(B2.z));
    // Kabel/Schläuche bewegen sich mit den Bauteilen (nicht vorberechnet): Lüfterlicht nach Abstand
    let gc: any = gi;   // eslint-disable-line @typescript-eslint/no-explicit-any
    if (d.kind === 'braid' && !ctx.ir) { gc = vec3(0); for (let f = 0; f < 6; f++) { const w = G.fanC.element(f).sub(positionWorld); const dl = length(w); gc = gc.add(vec3(e(f)).mul(clamp(dot(normalWorld, w.div(dl)).mul(0.6).add(0.4), 0, 1)).mul(float(0.32).div(float(1).add(dl.div(0.11).pow(2))))); } }
    emis = emis.add(baseCol.rgb.mul(1 - metal * 0.6).mul(gc).mul(ctx.ir ? ctx.ir.k : G.irK).mul(float(1).sub(G.modeT.mul(0.88))).mul(special));
  }
  if (reliefN) emis = emis.mul(reliefN);
  // Die filmische Tonwertkurve bleicht helle Farben aus: LED-Flächen vorher satter, damit am Ende die echte LED-Farbe steht
  const vivid = (c: any) => max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.5), vec3(0));   // eslint-disable-line @typescript-eslint/no-explicit-any
  const fanIdx = attribute('_fan', 'float');
  // Lüfterringe und Leuchtleisten: Farbe je Segment live aus den LED-Daten (Index und Helligkeit als Vertex-Attribut)
  let led = null;
  if (kind === 'ring') {
    const li = attribute('_ledi', 'float'), gn = attribute('_gain', 'float');
    led = vivid(texture(ctx.led, vec2(li.add(0.5).div(256), 0.5)).rgb).mul(gn).mul(mix(float(1), float(0.62), step(0.5, attribute('_dep', 'float')))).mul(2.6).mul(G.ledGain).mul(mix(float(1), float(0.12), clamp(G.modeT.add(sp), 0, 1)));
  }
  if (kind === 'ring') m.colorNode = m.colorNode.mul(mix(float(0.5), float(0.06), smoothstep(0.004, 0.05, dot(led, vec3(1)))));   // leuchtende Linien zeigen nur LED-Farbe, kein weißes Raumlicht
  // Infinity-Spiegel: hinter dem halbdurchlässigen Deckglas wiederholt sich der innere Lichtring – je Spiegelung tiefer, kleiner
  // erscheinend und schwächer. Berechnet aus Blickrichtung und Lage der Nabe (Parallaxe), Farbe = Mittel des Lüfters.
  if (name === 'mirror') m.specularIntensity = 0.08;   // Spiegelglas der Nabe: keine helle Raumspiegelung (wirkte wie eine Kugel)
  if (name === 'mirror') {
    const fi = int(fanIdx.sub(0.5).max(0)); const c = G.fanC.element(fi), a = normalize(G.fanA.element(fi));
    const pw = positionWorld.sub(c); const hgt = dot(pw, a); const q = pw.sub(a.mul(hgt));
    const v = normalize(positionWorld.sub(cameraPosition)); const vd = min(dot(v, a), float(-0.05)); const vp = v.sub(a.mul(dot(v, a)));
    const fc = texture(ctx.led, vec2(float(200).add(fi).add(0.5).div(256), 0.5)).rgb;
    let acc = float(0);
    // Spiegelkanal: Ringe in wachsender Tiefe, je tiefer desto schwächer und schärfer zur Mitte verschoben (Mehrfachreflexion)
    for (let k = 1; k <= 11; k++) {
      const t = float(k * 0.0030).div(vd.negate()); const rk = length(q.add(vp.mul(t)));
      const w = 0.00045 + k * 0.00006; acc = acc.add(exp(abs(rk.sub(0.0160 - k * 0.00035)).div(w).pow(2).negate()).mul(Math.pow(0.66, k)));
    }
    const onFan = step(0.5, fanIdx);
    const tunnel = fc.mul(acc).mul(0.45).mul(G.ledGain).mul(onFan).mul(mix(float(1), float(0.12), clamp(G.modeT.add(sp), 0, 1)));
    led = led ? led.add(tunnel) : tunnel;
    m.colorNode = m.colorNode.mul(float(1).sub(onFan.mul(0.985))); emis = emis.mul(float(1).sub(onFan.mul(0.95)));     // Spiegel fast schwarz: keine glänzende Kugel, die Spiegeltiefe trägt
  }
  // Milchige Lüfterblätter: Streulicht der Nabenbeleuchtung in der mittleren Lüfterfarbe (nur Gehäuselüfter mit LED-Daten)
  if (name === 'blade') {
    const fi = int(fanIdx.sub(0.5).max(0)); const fc = texture(ctx.led, vec2(float(200).add(fi).add(0.5).div(256), 0.5)).rgb;
    const on = smoothstep(0.004, 0.06, dot(fc, vec3(0.2126, 0.7152, 0.0722))).mul(step(0.5, fanIdx));
    // Milchige Scheibe wie auf dem Foto: Naben-LEDs strahlen nach außen, Farbe läuft mit dem Winkel weich zwischen den Segmenten
    // (0 = oben, im Uhrzeigersinn von der Lichtseite), an der Nabe am hellsten. Ortsfest, auch wenn sich die Blätter drehen.
    const ax = normalize(G.fanA.element(fi)), up = normalize(G.fanU.element(fi)); const d0 = positionWorld.sub(G.fanC.element(fi)); const q = d0.sub(ax.mul(dot(d0, ax))); const rr = length(q);
    const sg = fract(atan(dot(q, cross(up, ax)), dot(q, up)).div(6.283185).add(1)).mul(24).sub(0.5); const s0 = floor(sg);
    const at = (k: any) => texture(ctx.led, vec2(float(fi.mul(24)).add(mod(k.add(24), float(24))).add(0.5).div(256), 0.5)).rgb;   // eslint-disable-line @typescript-eslint/no-explicit-any
    const seg = mix(mix(at(s0), at(s0.add(1)), sg.sub(s0)), fc, 0.15);
    const fall = mix(float(2.6), float(0.85), smoothstep(0.019, 0.034, rr));
    const glow = mix(vivid(seg), seg, 0.45).mul(G.bladeGlow).mul(1.0).mul(fall).mul(G.ledGain).mul(on).mul(mix(float(1), float(0.12), clamp(G.modeT.add(sp), 0, 1)));
    led = led ? led.add(glow) : glow;
    // Bei Beleuchtung trägt die LED-Farbe die Blätter (kein weißes Grundlicht), ohne Beleuchtung bleiben sie milchig grau sichtbar
    m.colorNode = m.colorNode.mul(mix(float(0.6), float(0.08), on)).mul(mix(float(0.35), float(1), G.room)); emis = emis.mul(mix(float(0.45), float(0.03), on));
  }
  if (name === 'win_glass') {   // Infinity-Fenster: zwischen den Konturen glimmt der Spiegel in der Lüfterfarbe
    const wc = texture(ctx.led, vec2(float(200).add(int(fanIdx.sub(0.5).max(0))).add(0.5).div(256), 0.5)).rgb; const wg = vivid(wc).mul(0.3).mul(G.ledGain).mul(step(0.5, fanIdx)).mul(mix(float(1), float(0.12), clamp(G.modeT.add(sp), 0, 1))); led = led ? led.add(wg) : wg;
  }
  if (name === 'blade') {   // schnelle Drehung: Blattkanten verwischen zur gleichmäßig leuchtenden Scheibe
    const bl = G.blur.element(int(fanIdx.sub(0.5).max(0))).mul(step(0.5, fanIdx)); m.normalNode = normalize(mix(normalView, cameraViewMatrix.mul(vec4(G.fanA.element(int(fanIdx.sub(0.5).max(0))), 0)).xyz, bl.mul(0.92)));
    m.opacityNode = mix(float(0.86), float(0.55), bl);
  }
  if (kind === 'ring') m.side = THREE.DoubleSide;
  if (kind === 'ring') {   // Infinity-Fenster: tiefere Spiegelkonturen wandern mit dem Blickwinkel (Parallaxe)
    const v = normalize(positionWorld.sub(cameraPosition)), n = normalize(normalWorld); const c = dot(v, n); const t = attribute('_dep', 'float').mul(0.00085).div(max(abs(c), 0.35));
    m.positionNode = positionLocal.add(v.sub(n.mul(c)).mul(t));
  }
  if (led) { emis = emis.add(led); m.mrtNode = mrt({ led: vec4(led, 1) }); }
  // Thermal: gemessene Bauteile in Wärmefarbe, ohne Sensor fein schraffiert; Holographic: Fresnel-Kontur (Messfarbe wenn gemessen);
  // Blueprint: flache Fläche, Kanten kommen aus der Nachbearbeitung
  const measured = step(0.75, U.meas), nosens = step(0.25, U.meas).mul(float(1).sub(measured));
  const hatch = step(0.5, fract(screenCoordinate.x.add(screenCoordinate.y).div(9)));
  const thermal = vec3(U.heat).mul(measured).mul(float(0.55).add(fres.mul(0.9))).add(vec3(0.018).mul(nosens).mul(hatch));
  const holoC = mix(CY, vec3(U.heat), measured.mul(0.85));
  const holo = holoC.mul(float(0.025).add(pow(float(1).sub(nv), 2).mul(0.55)));
  const bp = navy.mul(0.9).add(vec3(0.3, 0.5, 0.9).mul(pow(float(1).sub(nv), 3)).mul(0.08));
  emis = emis.add(thermal.mul(G.modeT).mul(float(1).sub(sp))).add(holo.mul(G.modeH)).add(bp.mul(G.modeB));
  // 3D-Scan: Ebene wandert durchs Gehäuse; Leuchtsaum, wo sie die Geometrie schneidet, erfasste Teile kurz aufgehellt
  const dx = positionWorld.x.sub(G.scanX);
  emis = emis.add(CY.mul(exp(abs(dx).div(0.0025).negate()).mul(1.6).add(exp(abs(dx).div(0.03).negate()).mul(0.05))).mul(G.scanOn));
  // Auswahl/Überfahren: dezenter Akzent
  emis = emis.mul(U.dim).add(vec3(G.accent).mul(U.hi).mul(float(0.02).add(pow(float(1).sub(nv), 3).mul(0.25))));
  m.emissiveNode = emis;
  if (name === 'blade' || name === 'blade_glow') { m.transparent = true; if (name !== 'blade') m.opacity = 0.75; m.depthWrite = true; }
  return m;
}
