"""Asset-Paket für Zonen-Geräte (Mauspad, Monitor) aus den Cycles-Pässen.
Aufruf: bvenv/bin/python pack_dev.py <passordner> <ziel> mm700|g9"""
import bpy, sys, os, json, numpy as np
from PIL import Image
P, OUT, KIND = sys.argv[1].rstrip('/') + '/', sys.argv[2], sys.argv[3]; os.makedirs(OUT, exist_ok=True)
def exr(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]
q8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
def gray(a, name, pct=99.8):
    v = a.max(axis=2); s = float(np.percentile(v[v > 1e-5], pct)) if (v > 1e-5).any() else 1.0
    Image.fromarray(q8(np.sqrt(np.clip(v / s, 0, 1)))).save(f'{OUT}/{name}', quality=92, method=6); return s
def dilate(lbl, R):
    cur = lbl.copy()
    for _ in range(R):
        m = cur == 0
        if not m.any(): break
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(np.roll(cur, dy, 0), dx, 1); f = m & (sh != 0); cur[f] = sh[f]; m = cur == 0
    return cur
base = exr(f'{P}base.exr'); H, W = base.shape[:2]
bs = float(np.percentile(base.max(axis=2), 99.95)) or 1.0
Image.fromarray(q8(np.sqrt(np.clip(base / bs, 0, 1)))).save(f'{OUT}/base.webp', quality=94, method=6)
zid = np.zeros((H, W, 3), np.uint8)
if KIND == 'mm700':
    idm = np.array(Image.open(f'{P}id.png').convert('RGB')).astype(np.int32)
    hw = idm[..., 2] > 127; zone = np.where(hw & (idm[..., 1] > 0) & (idm[..., 1] <= 3), idm[..., 1], 0)
    zid[..., 0] = dilate(zone, max(6, W // 90)); zid[..., 2] = np.where(hw, 255, 0)
    fitmask = (idm[..., 0] > 0) | (zone > 0)   # Matte und Zonen, ohne Kabel
    zones = [{'key': 'left', 'label': 'Links', 'file': 'z0.webp', 'match': ['^left$', 'links'], 'side': 'left'},
             {'key': 'right', 'label': 'Rechts', 'file': 'z1.webp', 'match': ['^right$', 'rechts'], 'side': 'right'},
             {'key': 'logo', 'label': 'Logo', 'file': 'z2.webp', 'match': ['logo'], 'side': None}]
    for i, z in enumerate(zones): z['scale'] = gray(exr(f'{P}z{i}.exr'), z['file']); z['gain'] = 1.0
    screen = None
else:
    im = bpy.data.images.load(f'{P}id.png'); im.colorspace_settings.name = 'Non-Color'; w0, h0 = im.size
    idf = np.array(im.pixels[:], dtype=np.float32).reshape(h0, w0, 4)[::-1, :, :3]
    scr = idf[..., 2] > 0.9; body = (idf[..., 2] > 0.4) & ~scr; ring = (idf[..., 2] > 0.15) & (idf[..., 2] < 0.35)
    u = np.clip(idf[..., 0] * 4095 + 0.5, 0, 4095).astype(np.uint32); v = np.clip(idf[..., 1] * 4095 + 0.5, 0, 4095).astype(np.uint32)
    enc = np.zeros((H, W, 3), np.uint8); enc[..., 0] = u >> 4; enc[..., 1] = ((u & 15) << 4) | (v >> 8); enc[..., 2] = v & 255; enc[~scr] = 0
    Image.fromarray(enc).save(f'{OUT}/uv.png')
    zid[..., 0] = dilate(np.where(ring, 1, 0).astype(np.int32), max(4, W // 150)); zid[..., 1] = np.where(scr, 255, 0); zid[..., 2] = np.where(scr | body | ring, 255, 0)
    zones = [{'key': 'rear', 'label': 'Rückleuchte (nicht steuerbar)', 'file': 'z0.webp', 'controllable': False}]
    zones[0]['scale'] = gray(exr(f'{P}rear.exr'), 'z0.webp'); zones[0]['gain'] = 1.0
    # LED-Leisten auf der Rückseite (Kolink, oben und unten), je Leiste drei Abschnitte – steuerbar über den ARGB-Anschluss des Mainboards
    SEG = [('top', 0, 1 / 3), ('top', 1 / 3, 2 / 3), ('top', 2 / 3, 1), ('bottom', 0, 1 / 3), ('bottom', 1 / 3, 2 / 3), ('bottom', 2 / 3, 1)]
    NAMES = ['oben links', 'oben Mitte', 'oben rechts', 'unten links', 'unten Mitte', 'unten rechts']
    for k, (e, a, b) in enumerate(SEG):
        if not os.path.exists(f'{P}s{k}.exr'): continue
        z = {'key': f's{k}', 'label': f'LED-Leiste {NAMES[k]}', 'file': f'z{k + 1}.webp', 'controllable': True, 'strip': {'edge': e, 'a': a, 'b': b}}
        z['scale'] = gray(exr(f'{P}s{k}.exr'), z['file']); z['gain'] = 0.55; zones.append(z)
    screen = {'uv': 'uv.png'}
    fitmask = scr | ring | (body & (idf[..., 2] < 0.6))
Image.fromarray(zid).save(f'{OUT}/zid.png')
ys, xs = np.nonzero(fitmask); bbox = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
man = {'version': 3, 'kind': KIND, 'w': W, 'h': H, 'baseScale': bs, 'bbox': bbox, 'zones': zones}
if screen: man['screen'] = screen
json.dump(man, open(f'{OUT}/manifest.json', 'w'))
print('ok', W, H, bbox, sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024, 'KB')
