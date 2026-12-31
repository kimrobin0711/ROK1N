"""Asset-Paket (digitaler Zwilling, Mehrkanal): Grundbild, Lichtpässe verlustfrei zu je 3 Kanälen gepackt, Licht-ID (lid), Bildschirm-UV.
Aufruf: bvenv/bin/python pack_twin.py <passordner> <ziel> case|desk"""
import bpy, sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import imgio
_A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]   # auch: blender -b --python pack_twin.py -- …
P, OUT, KIND = _A[0].rstrip('/') + '/', _A[1], _A[2]; os.makedirs(OUT, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
def exr(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]
q8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
def dilate(lbl, R, into):
    cur = lbl.copy()
    for _ in range(R):
        m = (cur == 0) & into
        if not m.any(): break
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(np.roll(cur, dy, 0), dx, 1); f = m & (sh != 0); cur[f] = sh[f]; m = (cur == 0) & into
    return cur
_BN = 'base' if os.path.exists(f'{P}base.exr') else 'base_n'; base = exr(f'{P}{_BN}.exr'); H, W = base.shape[:2]
bs = float(np.percentile(base.max(axis=2), 99.95)) or 1.0
imgio.save(q8(np.sqrt(np.clip(base / bs, 0, 1))), f'{OUT}/base.webp', quality=94)
MAT_ZONES = [{'key': 'left', 'label': 'Links', 'match': ['^left$', 'links'], 'side': 'left'}, {'key': 'right', 'label': 'Rechts', 'match': ['^right$', 'rechts'], 'side': 'right'}, {'key': 'logo', 'label': 'Logo', 'match': ['logo'], 'side': None}]
if KIND == 'desk':
    LIGHTS = [('kb', {'kind': 'keys', 'gain': 0.8})] + [(f'mz{i}', {'kind': 'zone', 'gain': 0.5, 'device': 'Mousemat', 'zone': MAT_ZONES[i]}) for i in range(3)] + [(f'f{i}', {'kind': 'fan', 'fan': i}) for i in range(7)] \
        + [(f's{i}', {'kind': 'strip', 'edge': e, 'a': a, 'b': b}) for i, (e, a, b) in enumerate([('top', 0, 1 / 3), ('top', 1 / 3, 2 / 3), ('top', 2 / 3, 1), ('bottom', 0, 1 / 3), ('bottom', 1 / 3, 2 / 3), ('bottom', 2 / 3, 1)])]
else:
    LIGHTS = [(f'f{i}', {'kind': 'fan', 'fan': i}) for i in range(7)]
lights = []; chans = []
LIGHTS = [(n, m) for n, m in LIGHTS if os.path.exists(f'{P}{n}.exr')]   # nicht vorhandene Lüfter (z. B. f2) überspringen
for n, meta in LIGHTS:
    v = exr(f'{P}{n}.exr').max(axis=2); s = float(np.percentile(v[v > 1e-5], 99.8)) if (v > 1e-5).any() else 1.0
    chans.append(np.sqrt(np.clip(v / s, 0, 1))); lights.append({**meta, 'name': n, 'scale': s, 'gain': meta.get('gain', 1.0)})
files = []
for k in range(0, len(chans), 3):
    c = chans[k:k + 3]
    while len(c) < 3: c.append(np.zeros((H, W), np.float32))
    fn = f'L{k // 3}.webp'; imgio.save(q8(np.stack(c, axis=2)), f'{OUT}/{fn}', lossless=True); files.append(fn)
    for j in range(3):
        if k + j < len(lights): lights[k + j]['tex'] = k // 3; lights[k + j]['ch'] = j
idm = imgio.load(f'{P}id.png').astype(np.int32)
R, G, B = idm[..., 0], idm[..., 1], idm[..., 2]
# Rauschen im ID-Pass (Streupixel auf Boden/Reflexionen) entfernen: Gerätecode nur, wo die 5x5-Nachbarschaft überwiegend gleich ist
def clean(c):
    out = np.zeros_like(c)
    for v in np.unique(c):
        if v == 0: continue
        m = (c == v).astype(np.int32); p = np.pad(m, 2); cnt = sum(p[dy:dy + c.shape[0], dx:dx + c.shape[1]] for dy in range(5) for dx in range(5))
        out[(m > 0) & (cnt >= 15)] = v
    return out
B = clean(B)
try:
    from scipy import ndimage
except Exception:
    ndimage = None                      # ohne SciPy (z. B. in Blender) genügt die Mehrheitsfilterung oben
for v in (np.unique(B) if ndimage is not None else []):
    if v == 0: continue
    lab, n = ndimage.label(B == v); 
    if n > 1:
        sz = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1)); keep = [i + 1 for i, z in enumerate(sz) if z >= 0.05 * sz.max()]
        B[(B == v) & ~np.isin(lab, keep)] = 0
ring = np.where(R >= 10, R * 256 + G, 0); ring = dilate(ring, max(2, W // 400), np.ones_like(R, bool))
key = np.where(R == 1, G, 0)
key = dilate(key, max(4, W // 60), ring == 0)
lid = np.zeros((H, W, 3), np.uint8)
lid[..., 0] = np.where(ring > 0, ring // 256, np.where(key > 0, 1, 0)); lid[..., 1] = np.where(ring > 0, ring % 256, key); lid[..., 2] = B
imgio.save(lid, f'{OUT}/lid.png')
man = {'version': 4, 'kind': KIND, 'w': W, 'h': H, 'baseScale': bs * (1.1 if KIND == 'desk' else 1.0),
       'lights': lights, 'files': files, 'segments': 24}
_ON = 'open' if os.path.exists(f'{P}open.exr') else 'open_n'
# Drei Lichtinszenierungen (gleiche Kamera, gleiche LED-Pässe): eigenes Grundbild je Darstellungsmodus
looks = {}
for k_, nm in (('c', 'cinematic'), ('i', 'immersive')):
    if not os.path.exists(f'{P}base_{k_}.exr'): continue
    lb = exr(f'{P}base_{k_}.exr'); ls = float(np.percentile(lb.max(axis=2), 99.95)) or 1.0
    imgio.save(q8(np.sqrt(np.clip(lb / ls, 0, 1))), f'{OUT}/base_{nm}.webp', quality=94); looks[nm] = {'base': f'base_{nm}.webp', 'scale': ls * (1.3 if KIND == 'desk' and k_ == 'c' else 1.0)}
    if os.path.exists(f'{P}open_{k_}.exr'):
        imgio.save(q8(np.sqrt(np.clip(exr(f'{P}open_{k_}.exr') / ls, 0, 1))), f'{OUT}/open_{nm}.webp', quality=94); looks[nm]['open'] = f'open_{nm}.webp'
if looks: man['looks'] = looks
if os.path.exists(f'{P}{_ON}.exr'):   # Grundbild ohne Glas-Seitenwand (gleiche Skalierung wie base)
    imgio.save(q8(np.sqrt(np.clip(exr(f'{P}{_ON}.exr') / bs, 0, 1))), f'{OUT}/open.webp', quality=94); man['open'] = 'open.webp'
if os.path.exists(f'{P}uv.png'):
    im = bpy.data.images.load(f'{P}uv.png'); im.colorspace_settings.name = 'Non-Color'
    f = np.array(im.pixels[:], dtype=np.float32).reshape(H, W, 4)[::-1, :, :3]; scr = B == 5
    u = np.clip(f[..., 0] * 4095 + 0.5, 0, 4095).astype(np.uint32); v = np.clip(f[..., 1] * 4095 + 0.5, 0, 4095).astype(np.uint32)
    enc = np.zeros((H, W, 3), np.uint8); enc[..., 0] = u >> 4; enc[..., 1] = ((u & 15) << 4) | (v >> 8); enc[..., 2] = v & 255; enc[~scr] = 0
    imgio.save(enc, f'{OUT}/uv.png'); man['uv'] = 'uv.png'
hwm = B > 0; ys, xs = np.nonzero(hwm); man['bbox'] = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
boxes = {}
for code in range(1, 6):
    ys, xs = np.nonzero(B == code)
    if len(xs): boxes[str(code)] = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
man['boxes'] = boxes
if KIND == 'desk':
    kb = json.load(open(os.path.join(HERE, 'hyperx.json'))); man['keys'] = [{'n': k['n'], 'u': k['u'], 'v': k['v']} for k in kb]
if os.path.exists(f'{P}part.png'):
    pa = imgio.load(f'{P}part.png')[..., 0]
    imgio.save(np.stack([pa, np.zeros_like(pa), np.zeros_like(pa)], axis=2), f'{OUT}/pid.png'); man['pid'] = 'pid.png'
    parts = {}
    for c in range(1, 16):
        ys, xs = np.nonzero(pa == c)
        if len(xs) > 40: parts[str(c)] = {'cx': float(np.median(xs)), 'cy': float(np.median(ys)), 'bbox': [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())], 'px': int(len(xs))}
    man['parts'] = parts
fans = {}
for f in range(7):
    ys, xs = np.nonzero(lid[..., 0] == 10 + f)
    if len(xs) > 20: fans[str(f)] = {'cx': float(xs.mean()), 'cy': float(ys.mean()), 'r': float(np.sqrt(len(xs)) * 0.9)}
if os.path.exists(f'{P}fans.json'):      # Lage, Größe, Richtung, Typ aus der Konfiguration (info-Pass)
    for e in json.load(open(f'{P}fans.json')):
        if str(e['slot']) in fans: fans[str(e['slot'])].update({k: e[k] for k in ('pos', 'size', 'dir', 'type')})
man['fans'] = fans
if os.path.exists(f'{P}display.json'):   # Pumpendisplay: Lage im Bild (id-Pass) für die Live-Anzeige
    man['display'] = json.load(open(f'{P}display.json'))
if os.path.exists(f'{P}layers.json'):     # Explosionsansicht: Komponentenebenen (RGBA) mit Bildversatz zur geschlossenen Lage
    lay = json.load(open(f'{P}layers.json')); man['layers'] = []
    for g, d in sorted(lay.items(), key=lambda kv: -kv[1]['dist']):
        fp = f'{P}layer_{g}.png'
        if not os.path.exists(fp): continue
        im = imgio.load(fp, 'RGBA'); ys_, xs_ = np.nonzero(im[..., 3] > 2)
        if not len(xs_): continue
        bb = (int(xs_.min()), int(ys_.min()), int(xs_.max()) + 1, int(ys_.max()) + 1)
        imgio.save(np.ascontiguousarray(im[bb[1]:bb[3], bb[0]:bb[2]]), f'{OUT}/layer_{g}.webp', quality=90)
        man['layers'].append({'g': g, 'file': f'layer_{g}.webp', 'x': bb[0], 'y': bb[1], 'w': bb[2] - bb[0], 'h': bb[3] - bb[1], 'dx': round(d['dx'], 1), 'dy': round(d['dy'], 1)})
if KIND == 'desk': import nameplate; man['nameplate'] = nameplate.corners(W, H)
json.dump(man, open(f'{OUT}/manifest.json', 'w'))
print('ok', W, H, man['bbox'], sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024, 'KB')
