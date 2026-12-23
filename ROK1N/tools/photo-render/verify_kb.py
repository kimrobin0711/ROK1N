"""Vergleich: App-Verfahren (Grundbild + Tastenlicht × Tastenfarbe, AgX wie im Shader) gegen das direkt gerenderte Bild."""
import bpy, sys, json, colorsys, numpy as np
from PIL import Image
D = sys.argv[1]; out = sys.argv[2]
def exr(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]
base = exr(f'{D}/base.exr'); key = exr(f'{D}/keylight.exr').max(axis=2)
kid = np.array(Image.open(f'/home/claude/nexus/web/public/photo/keyboard-v2/{D.split("_")[1]}/kid.png').convert('RGB')).astype(int)
kb = json.load(open('hyperx.json'))
lut = np.zeros((256, 3), np.float32)
for i, k in enumerate(kb): lut[i] = colorsys.hsv_to_rgb((k['u'] * 0.85) % 1.0, 0.95, 1.0)
c = np.where((kid[..., 0] > 0)[..., None], lut[kid[..., 1]], 0)
col = c * key[..., None] + base
import os
if os.path.exists(f'{D}/legend.png'):
    lg = np.array(Image.open(f'{D}/legend.png').convert('L')).astype(np.float32) / 255
    lg = np.where(lg <= 0.04045, lg / 12.92, ((lg + 0.055) / 1.055) ** 2.4)
    col = col + c * (lg * 16.0 * (kid[..., 2] > 127))[..., None]
def agx(v):
    m = np.array([[0.842479062253094, 0.0423282422610123, 0.0423756549057051], [0.0784335999999992, 0.878468636469772, 0.0784336], [0.0792237451477643, 0.0791661274605434, 0.879142973793104]])
    mi = np.array([[1.19687900512017, -0.0528968517574562, -0.0529716355144438], [-0.0980208811401368, 1.15190312990417, -0.0980434501171241], [-0.0990297440797205, -0.0989611768448433, 1.15107367264116]])
    lo, hi = -12.47393, 4.026069
    v = np.maximum(v, 1e-10) @ m; v = np.clip(np.log2(v), lo, hi); v = (v - lo) / (hi - lo)
    x2 = v * v; x4 = x2 * x2; v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232
    l = (v * np.array([0.2126, 0.7152, 0.0722])).sum(-1, keepdims=True); v = np.power(np.maximum(v, 0), 1.35); v = l + 1.4 * (v - l)
    return np.power(np.maximum(v @ mi, 0), 1 / 2.2)
L = np.array(Image.open('agx_lut.png').convert('RGB')).astype(np.float32) / 255; N = 33
LO, HI = -12.47393, 4.026069
def lut3(v):
    t = (np.log2(np.maximum(v, 2.0 ** LO)) - LO) / (HI - LO); t = np.clip(t, 0, 1) * (N - 1)
    i0 = np.floor(t).astype(int); i1 = np.minimum(i0 + 1, N - 1); f = t - i0
    def at(r, g, b): return L[b, g * N + r]
    out = 0
    for dr in (0, 1):
        for dg in (0, 1):
            for db in (0, 1):
                w = (f[..., 0] if dr else 1 - f[..., 0]) * (f[..., 1] if dg else 1 - f[..., 1]) * (f[..., 2] if db else 1 - f[..., 2])
                out = out + w[..., None] * at((i1 if dr else i0)[..., 0], (i1 if dg else i0)[..., 1], (i1 if db else i0)[..., 2])
    return out
app = (np.clip(lut3(col), 0, 1) * 255 + 0.5).astype(np.uint8)
ref = np.array(Image.open(f'{D}/ref.png').convert('RGB'))
h, w = ref.shape[:2]; o = Image.new('RGB', (w, h * 2)); o.paste(Image.fromarray(ref), (0, 0)); o.paste(Image.fromarray(app), (0, h)); o.save(out)
print('ok', np.abs(app.astype(int) - ref.astype(int)).mean(), np.abs(app.astype(int) - ref.astype(int)).max())
