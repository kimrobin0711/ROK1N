"""3D-LUT der Blender-Bildaufbereitung (AgX, Look Punchy): Eingang = log2-Shaper über [-12.47, 4.03], Ausgabe = sRGB."""
import bpy, numpy as np, sys
from PIL import Image
N = 33; LO, HI = -12.47393, 4.026069
sc = bpy.context.scene; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_depth = '16'
t = np.linspace(0, 1, N); v = np.power(2.0, LO + t * (HI - LO)); v[0] = 0.0
# Bild: Breite N*N (r + N*g), Höhe N (b)
r, g, b = np.meshgrid(v, v, v, indexing='xy')
img = np.zeros((N, N * N, 4), np.float32)
for bi in range(N):
    for gi in range(N):
        img[bi, gi * N:(gi + 1) * N, 0] = v; img[bi, gi * N:(gi + 1) * N, 1] = v[gi]; img[bi, gi * N:(gi + 1) * N, 2] = v[bi]
img[..., 3] = 1
im = bpy.data.images.new('cube', N * N, N, float_buffer=True); im.pixels[:] = img[::-1].ravel()
im.save_render('/home/claude/render/lut16.png', scene=sc)
a = np.array(Image.open('/home/claude/render/lut16.png')).astype(np.float64)
a = a / (65535.0 if a.max() > 255 else 255.0)
Image.fromarray((np.clip(a[..., :3], 0, 1) * 255 + 0.5).astype(np.uint8)).save(sys.argv[1])
print('ok', a.shape)
