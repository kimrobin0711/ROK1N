"""Interaktive Explosion: Bauteilebenen zu Atlanten packen.
Je Gruppe aus case.py (x:<g> im Verbund, xi:<g> freigestellt): Farbe im Verbund (RGBA), Farbe freigestellt, Tiefe + Normale,
Licht-ID (Lüfter/Segment) und Lüfterlicht je Lüfter (verlustfrei, 3 Lüfter je Bild). Dazu Kamera, Versatz, Montagepunkte, Kabel.
Aufruf: bvenv/bin/python pack_x.py <passordner> <ziel>"""
import bpy, sys, os, json, glob, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import imgio
_A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
P, OUT = _A[0].rstrip('/') + '/', _A[1]; os.makedirs(OUT, exist_ok=True)
info = json.load(open(f'{P}xinfo.json')); W, H = info['w'], info['h']

def exr(p, ch=3):
    im = bpy.data.images.load(p); w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h, w, 4)[::-1]; bpy.data.images.remove(im)
    return np.ascontiguousarray(a[..., :ch] if ch > 1 else a[..., 0])
def one(d, name):
    f = sorted(glob.glob(f'{d}/{name}[0-9]*.exr')); return f[0] if f else None
q8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)

# Kameradrehung (Welt → Kamera) für Normalen
mw = np.array(info['cam']['mw'], dtype=np.float64); Rw = mw[:3, :3]
G = []
for g in info['groups']:
    d = f"{P}x_{g['g']}"
    if not one(d, 'studio') or not os.path.exists(f"{P}xi_{g['g']}.exr"): print('fehlt', g['g']); continue
    a = exr(one(d, 'alpha'), 1); iso = exr(f"{P}xi_{g['g']}.exr", 4)
    al = np.maximum(a, iso[..., 3])
    if g['g'].startswith('glass'): al = np.maximum(al, (exr(one(d, 'depth'), 1) < 1e5).astype(np.float32))
    ys, xs = np.nonzero(al > 1 / 512)
    if not len(xs): continue
    x0, y0, x1, y1 = max(0, xs.min() - 3), max(0, ys.min() - 3), min(W, xs.max() + 4), min(H, ys.max() + 4)
    sl = (slice(y0, y1), slice(x0, x1))
    rec = {'meta': g, 'crop': [int(x0), int(y0), int(x1 - x0), int(y1 - y0)], 'alpha': a[sl], 'studio': exr(one(d, 'studio'))[sl], 'iso': iso[sl][..., :3],
           'depth': exr(one(d, 'depth'), 1)[sl], 'normal': exr(one(d, 'normal'))[sl], 'index': exr(one(d, 'index'), 1)[sl], 'fans': {}}
    for f in range(7):
        fp = one(d, f'fan{f}')
        if fp: rec['fans'][f] = exr(fp).max(axis=2)[sl]
    G.append(rec)
# gemeinsame Skalen
allc = np.concatenate([np.concatenate([r['studio'].max(axis=2)[r['alpha'] > 0.5], r['iso'].max(axis=2)[r['alpha'] > 0.5]]) for r in G])
bs = float(np.percentile(allc, 99.9)) or 1.0
for r in G:                                      # Randpixel mit Hintergrundtiefe (unendlich): nächste gültige Tiefe der Nachbarschaft übernehmen
    z_ = np.where(r['depth'] < 1e5, r['depth'], np.inf)
    for _ in range(3):
        nb = np.minimum.reduce([np.roll(np.roll(z_, a, 0), b, 1) for a in (-1, 0, 1) for b in (-1, 0, 1)]); z_ = np.where(np.isfinite(z_), z_, nb)
    r['depth0'] = r['depth']; r['depth'] = np.where(np.isfinite(z_), z_, 1e10).astype(np.float32)
dv = np.concatenate([r['depth'][(r['alpha'] > 0.02) & (r['depth'] < 1e5)] for r in G]); zmin, zmax = float(dv.min()) - 0.01, float(dv.max()) + 0.01
fanset = sorted({f for r in G for f in r['fans']}); fscale = {}
for f in fanset:
    v = np.concatenate([r['fans'][f][r['fans'][f] > 1e-5] for r in G if f in r['fans']])
    fscale[f] = float(np.percentile(v, 99.8)) if len(v) else 1.0
# Atlas: Regalpacken, Breite höchstens 4096
PAD = 2
order = sorted(range(len(G)), key=lambda i: -G[i]['crop'][3])
area = sum((r['crop'][2] + 2 * PAD) * (r['crop'][3] + 2 * PAD) for r in G)
AW = int(min(4096, max(max(r['crop'][2] for r in G) + 2 * PAD, np.ceil(np.sqrt(area * 1.15) / 4) * 4)))
x = y = sh = 0
for i in order:
    w, h = G[i]['crop'][2] + 2 * PAD, G[i]['crop'][3] + 2 * PAD
    if x + w > AW: x = 0; y += sh; sh = 0
    G[i]['at'] = [x + PAD, y + PAD]; x += w; sh = max(sh, h)
AH = int(np.ceil((y + sh) / 4) * 4)
ctx = np.zeros((AH, AW, 4), np.uint8); isoA = np.zeros((AH, AW, 3), np.uint8); geo = np.zeros((AH, AW, 4), np.uint8); lid = np.zeros((AH, AW, 3), np.uint8)
NL = (len(fanset) + 2) // 3; LA = [np.zeros((AH, AW, 3), np.uint8) for _ in range(NL)]
for r in G:
    ax, ay = r['at']; cw, ch_ = r['crop'][2], r['crop'][3]; S = (slice(ay, ay + ch_), slice(ax, ax + cw))
    al = r['alpha']
    ctx[S] = np.dstack([q8(np.sqrt(np.clip(r['studio'] / bs, 0, 1))), q8(al)])
    isoA[S] = q8(np.sqrt(np.clip(r['iso'] / bs, 0, 1)))
    z = np.where(al > 0.002, (np.clip(r['depth'], zmin, zmax) - zmin) / (zmax - zmin), 1.0)
    z16 = np.clip(z * 65535 + 0.5, 0, 65535).astype(np.uint32)
    n = r['normal'] @ Rw            # Welt → Kamera (Zeilenvektor × R = Rᵀ·n)
    nl = np.linalg.norm(n, axis=2, keepdims=True); n = np.where(nl > 1e-6, n / np.maximum(nl, 1e-6), 0)
    geo[S] = np.dstack([(z16 >> 8).astype(np.uint8), (z16 & 255).astype(np.uint8), q8(n[..., 0] * 0.5 + 0.5), q8(n[..., 1] * 0.5 + 0.5)])
    idx = np.rint(r['index']).astype(np.int32); fan = idx // 32 - 1; seg = idx % 32
    R_ = np.where((idx >= 32) & (al > 0.02), 10 + fan, np.where(al > 0.02, 1, 0)); G_ = np.where(idx >= 32, seg, 0)
    glassM = (r['depth0'] < 1e5) if r['meta']['g'].startswith('glass') else np.zeros_like(al, bool)   # Glasfläche (auch wo sie fast durchsichtig ist)
    if glassM.any(): z16 = np.where(glassM, np.clip((np.clip(r['depth'], zmin, zmax) - zmin) / (zmax - zmin) * 65535 + 0.5, 0, 65535), z16).astype(np.uint32); geo[S][..., 0] = (z16 >> 8).astype(np.uint8); geo[S][..., 1] = (z16 & 255).astype(np.uint8)
    lid[S] = np.dstack([R_, G_, np.where(glassM, 255, 0)]).astype(np.uint8)
    for k, f in enumerate(fanset):
        if f in r['fans']: LA[k // 3][S][..., k % 3] = q8(np.sqrt(np.clip(r['fans'][f] / fscale[f], 0, 1)))
imgio.save(ctx, f'{OUT}/x_ctx.webp', quality=92)
imgio.save(isoA, f'{OUT}/x_iso.webp', quality=92)
imgio.save(geo, f'{OUT}/x_geo.png'); imgio.save(lid, f'{OUT}/x_lid.png')
for k, a in enumerate(LA): imgio.save(a, f'{OUT}/x_L{k}.webp', lossless=True)
man = {'version': 1, 'w': W, 'h': H, 'aw': AW, 'ah': AH, 'baseScale': bs, 'zmin': zmin, 'zmax': zmax, 'cam': info['cam'], 'config': info['config'],
       'files': {'ctx': 'x_ctx.webp', 'iso': 'x_iso.webp', 'geo': 'x_geo.png', 'lid': 'x_lid.png', 'L': [f'x_L{k}.webp' for k in range(NL)]},
       'lights': [{'fan': f, 'tex': k // 3, 'ch': k % 3, 'scale': fscale[f]} for k, f in enumerate(fanset)],
       'groups': [{**{k: v for k, v in r['meta'].items() if k != 'check'}, 'crop': r['crop'], 'at': r['at'], 'check': r['meta']['check'],
                   'hasLight': sorted(r['fans'].keys())} for r in G],
       'cables': info['cables']}
json.dump(man, open(f'{OUT}/xmanifest.json', 'w'))
if not os.path.exists(f'{OUT}/manifest.json'):      # Kennung für die Prüfung des Rendersatzes (Explosion nur interaktiv)
    json.dump({'version': 4, 'kind': 'xonly', 'w': W, 'h': H, 'xmanifest': 'xmanifest.json'}, open(f'{OUT}/manifest.json', 'w'))
print('ok', W, H, AW, AH, len(G), 'Ebenen', sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.startswith('x')) // 1024, 'KB')
