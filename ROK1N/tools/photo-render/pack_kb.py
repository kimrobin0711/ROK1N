"""Web-Assets für die Tastatur-Ansicht: base.webp, key.webp (Tastenlicht, weiß), kid.png (Tasten-ID, auf die Umgebung ausgedehnt), manifest.json
Aufruf: bvenv/bin/python pack_kb.py <prefix> <ziel>"""
import bpy, sys, os, json, numpy as np
from PIL import Image
P, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
def exr(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]
def srgb(a):
    a = np.clip(a, 0, 1); return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(a, 1 / 2.4) - 0.055)
q8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
base = exr(f'{P}base.exr'); H, W = base.shape[:2]
bl = base.max(axis=2); bs = float(np.percentile(bl, 99.95)) or 1.0
Image.fromarray(q8(np.sqrt(np.clip(base / bs, 0, 1)))).save(f'{OUT}/base.webp', quality=94, method=6)
key = exr(f'{P}keylight.exr').max(axis=2)
ks = float(np.percentile(key[key > 1e-4], 99.8))
Image.fromarray(q8(np.sqrt(np.clip(key / ks, 0, 1)))).save(f'{OUT}/key.webp', quality=94, method=6)
has_leg = os.path.exists(f'{P}legend.png')
if has_leg:
    lg = np.array(Image.open(f'{P}legend.png').convert('L')); Image.fromarray(lg).save(f'{OUT}/legend.webp', quality=92, method=6)
idm = np.array(Image.open(f'{P}id.png').convert('RGB')).astype(np.int32)
has = (idm[..., 0] == 1) & (idm[..., 1] % 2 == 1) & (idm[..., 2] == 0); kid = np.where(has, (idm[..., 1] - 1) // 2, 255).astype(np.int32)
# ID auf Nachbarpixel ausdehnen (Licht zwischen den Tasten gehört zur nächsten Taste), bis ~2 % der Bildbreite
R = max(4, W // 60)
cur = kid.copy()
for _ in range(R):
    m = cur == 255
    if not m.any(): break
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        sh = np.roll(np.roll(cur, dy, 0), dx, 1); fill = m & (sh != 255); cur[fill] = sh[fill]; m = cur == 255
out = np.zeros((H, W, 3), np.uint8); out[..., 0] = np.where(cur != 255, 1, 0); out[..., 1] = np.where(cur != 255, cur, 0); out[..., 2] = np.where(has, 255, 0)
Image.fromarray(out).save(f'{OUT}/kid.png', optimize=True)
kb = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hyperx.json')))
json.dump({'version': 2, 'w': W, 'h': H, 'keyScale': ks, 'baseScale': bs, 'legend': has_leg, 'legendGain': 9.0, 'keyGain': 0.7, 'keys': [{'n': k['n'], 'u': k['u'], 'v': k['v']} for k in kb]}, open(f'{OUT}/manifest.json', 'w'))
print('ok', W, H, ks, sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024, 'KB')
