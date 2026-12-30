"""Erzeugt die Web-Assets der Foto-Ansicht aus den Cycles-Pässen. Aufruf: bvenv/bin/python pack.py <prefix> <zielordner>"""
import bpy, sys, json, os, numpy as np
from PIL import Image
P, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
def exr(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]
def srgb(a):
    a = np.clip(a, 0, 1); return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(a, 1 / 2.4) - 0.055)
q8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)

base = exr(f'{P}base.exr'); H, W = base.shape[:2]
Image.fromarray(q8(srgb(base))).save(f'{OUT}/base.webp', quality=92, method=6)
emit = exr(f'{P}emit.exr').max(axis=2)
es = float(np.percentile(emit[emit > 0], 99.7)) if (emit > 0).any() else 1.0
Image.fromarray(q8(np.sqrt(np.clip(emit / es, 0, 1)))).save(f'{OUT}/emit.webp', quality=95, method=6)
idm = np.array(Image.open(f'{P}id.png').convert('RGB'))
uv = np.array(Image.open(f'{P}uv.png')).astype(np.float64)
if uv.dtype != np.uint16 and uv.max() > 255: pass
uvmax = 65535.0 if uv.max() > 255 else 255.0
mask = uv[..., 2] / uvmax > 0.5
u = np.clip((uv[..., 0] / uvmax) * 4095, 0, 4095).astype(np.uint32); v = np.clip((uv[..., 1] / uvmax) * 4095, 0, 4095).astype(np.uint32)
enc = np.zeros((H, W, 3), np.uint8)
enc[..., 0] = (u >> 4); enc[..., 1] = ((u & 15) << 4) | (v >> 8); enc[..., 2] = v & 255
enc[~mask] = 0
idm[mask] = (40, 0, 0)
Image.fromarray(idm).save(f'{OUT}/id.png', optimize=True)
Image.fromarray(enc).save(f'{OUT}/uv.png', optimize=True)
# Beleuchtungspässe: je drei Gruppen in ein Bild (Graustufen, halbe Auflösung)
groups = [g for g in (11, 12, 13, 2, 20, 30, 31, 32, 33, 34, 35) if os.path.exists(f'{P}il{g}.exr')]
ill = []
for k in range(0, len(groups), 3):
    chans = []; ih = iw = None
    for j, g in enumerate(groups[k:k + 3]):
        a = exr(f'{P}il{g}.exr').mean(axis=2); ih, iw = a.shape
        sc = float(np.percentile(a, 99.9)) or 1.0
        chans.append(np.sqrt(np.clip(a / sc, 0, 1))); ill.append({'file': f'ill{k // 3}.webp', 'ch': j, 'group': g, 'scale': sc})
    while len(chans) < 3: chans.append(np.zeros((ih, iw)))
    Image.fromarray(q8(np.stack(chans, axis=2))).save(f'{OUT}/ill{k // 3}.webp', quality=88, method=6)
kb = json.load(open(os.path.join(os.path.dirname(__file__), 'hyperx.json')))
man = {'version': 1, 'w': W, 'h': H, 'emitScale': es, 'illum': ill, 'keys': [{'n': k['n'], 'u': k['u'], 'v': k['v']} for k in kb],
       'groups': {'keyboard': 1, 'matEdge': 2, 'matLogo': 3, 'deskStrip': 20, 'fans': {'front': [32, 31, 30], 'rear': [33], 'top': [34, 35]}, 'screen': 40},
       'spill': {'keyboard': [11, 12, 13], 'mat': 2, 'deskStrip': 20}}
json.dump(man, open(f'{OUT}/manifest.json', 'w'))
print('ok', W, H, es, [i['group'] for i in ill], sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024, 'KB')
