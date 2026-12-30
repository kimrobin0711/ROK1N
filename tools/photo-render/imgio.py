"""Bild-Ein-/Ausgabe für die Packskripte: mit Pillow, falls vorhanden – sonst über Blender (bpy), damit das lokale
Rendern in RØK1N nur Blender braucht (Blender bringt numpy mit, aber kein Pillow)."""
import numpy as np
try:
    from PIL import Image as _PIL
except Exception:
    _PIL = None

def _bpy_img(arr, path, fmt, quality=90):
    import bpy
    h, w = arr.shape[:2]; ch = arr.shape[2] if arr.ndim == 3 else 1
    a = np.ones((h, w, 4), np.float32)
    if ch == 1: a[..., :3] = arr[..., None] / 255.0
    else: a[..., :ch] = arr[..., :ch] / 255.0
    im = bpy.data.images.new('io', w, h, alpha=ch == 4); im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(a[::-1].ravel()); im.filepath_raw = path; im.file_format = fmt
    sc = bpy.context.scene; s = sc.render.image_settings; s.file_format = fmt; s.color_mode = 'RGBA' if ch == 4 else 'RGB'; s.quality = quality
    if fmt == 'PNG': s.color_depth = '8'; s.compression = 15
    im.save_render(path, scene=sc); bpy.data.images.remove(im)

def save(arr, path, quality=90, lossless=False):
    """arr: uint8 HxWx3/4 oder HxW. .webp verlustbehaftet (oder verlustfrei), .png verlustfrei."""
    if _PIL is not None:
        im = _PIL.fromarray(arr)
        if path.endswith('.webp'): im.save(path, quality=80 if lossless else quality, lossless=lossless, method=6)
        else: im.save(path)
        return
    _bpy_img(arr, path, 'WEBP' if path.endswith('.webp') else 'PNG', 100 if lossless else quality)

def load(path, mode='RGB'):
    if _PIL is not None: return np.array(_PIL.open(path).convert(mode))
    import bpy
    im = bpy.data.images.load(path); im.colorspace_settings.name = 'Non-Color'; w, h = im.size
    a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]; bpy.data.images.remove(im)
    a = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    return a[..., :4] if mode == 'RGBA' else a[..., :3]
