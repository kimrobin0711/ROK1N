"""
Prototyp: HyperX Alloy Origins (ISO-DE) als detailliertes Produktmodell.
Aufruf: bvenv/bin/python kb_proto.py <pass> <out> [--w --h --spp --shot hero|top|macro]
Pässe: preview (LEDs in Beispielfarben), base (LEDs aus), keylight (alle LEDs weiß, Materialien normal), id (Tasten-ID je Pixel)
"""
import bpy, bmesh, math, json, sys, os, colorsys
from mathutils import Vector, Matrix, Euler

A = sys.argv[1:]; PASS = A[0] if A else 'preview'; OUT = A[1] if len(A) > 1 else '/tmp/kb.png'
def arg(n, d): return type(d)(A[A.index(n) + 1]) if n in A else d
W, H, SPP, SHOT = arg('--w', 1600), arg('--h', 900), arg('--spp', 64), arg('--shot', 'hero')
HERE = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; col = sc.collection

def srgb(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

def principled(name, color, rough=0.5, metal=0.0, spec=0.5, coat=0.0, trans=0.0, ior=1.45, sss=0.0, aniso=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Specular IOR Level'].default_value = spec; b.inputs['Coat Weight'].default_value = coat; b.inputs['Transmission Weight'].default_value = trans
    b.inputs['IOR'].default_value = ior; b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Anisotropic'].default_value = aniso
    if sss: b.inputs['Subsurface Radius'].default_value = (0.002, 0.002, 0.002)
    return m

def noisy_metal(name, color, rough=0.32):
    """Sandgestrahltes, eloxiertes Aluminium: feines Rauschen in der Rauheit."""
    m = principled(name, color, rough, metal=1.0); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 900; nz.inputs['Detail'].default_value = 6
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = rough - 0.07; mr.inputs['To Max'].default_value = rough + 0.07
    nt.links.new(nz.outputs['Fac'], mr.inputs['Value']); nt.links.new(mr.outputs[0], b.inputs['Roughness'])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.04; nt.links.new(nz.outputs['Fac'], bump.inputs['Height']); nt.links.new(bump.outputs[0], b.inputs['Normal'])
    return m

M = {
    'alu': noisy_metal('alu', srgb('#24262b'), 0.27),
    'alu_edge': principled('alu_edge', srgb('#5a5e66'), 0.22, metal=1.0),
    'plate': noisy_metal('plate', srgb('#202227'), 0.26),
    'legend': principled('legend', srgb('#aeb3ba'), 0.45, sss=0.5, trans=0.2),
    'housing': principled('housing', (0.9, 0.92, 0.95), 0.16, trans=0.92, ior=1.49),
    'housing_bot': principled('housing_bot', srgb('#0b0b0c'), 0.4),
    'stem': principled('stem', srgb('#c8141c'), 0.35, spec=0.5),
    'floor': principled('floor', (0, 0, 0), 0.07, spec=0.55),
    'rubber': principled('rubber', srgb('#0a0a0a'), 0.75),
    'cable': principled('cable', srgb('#060607'), 0.8, spec=0.2),
    'indic': principled('indic', srgb('#2a2c30'), 0.25, trans=0.6),
}
def pbt(name, color):
    m = principled(name, color, 0.58, spec=0.42); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2600; nz.inputs['Detail'].default_value = 4
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 0.5; mr.inputs['To Max'].default_value = 0.66
    nt.links.new(nz.outputs['Fac'], mr.inputs['Value']); nt.links.new(mr.outputs[0], b.inputs['Roughness'])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.06; bump.inputs['Distance'].default_value = 0.00004
    nt.links.new(nz.outputs['Fac'], bump.inputs['Height']); nt.links.new(bump.outputs[0], b.inputs['Normal'])
    # Kanten fangen das Licht etwas stärker (abgenutzter Glanz)
    lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.25
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'FLOAT'; nt.links.new(lw.outputs['Facing'], mix.inputs['Factor']); nt.links.new(mr.outputs[0], mix.inputs['A']); mix.inputs['B'].default_value = 0.42
    nt.links.new(mix.outputs['Result'], b.inputs['Roughness'])
    return m

def emission(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    o = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*color, 1); e.inputs['Strength'].default_value = strength
    nt.links.new(e.outputs[0], o.inputs[0]); return m

def obj(name, data): o = bpy.data.objects.new(name, data); col.objects.link(o); return o

# ---------- Geometrie-Bausteine ----------
def rrect_ring(w, d, r, n_corner=6):
    """Punkte eines abgerundeten Rechtecks (gegen den Uhrzeigersinn), Mittelpunkt 0."""
    r = min(r, w / 2 - 1e-5, d / 2 - 1e-5); pts = []
    for cx, cy, a0 in ((w / 2 - r, -d / 2 + r, -math.pi / 2), (w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, math.pi / 2), (-w / 2 + r, -d / 2 + r, math.pi)):
        for k in range(n_corner + 1):
            a = a0 + k / n_corner * math.pi / 2; pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts

def poly_ring(vs, r, n=6):
    """Polygon (gegen den Uhrzeigersinn) mit verrundeten Ecken; konvexe und konkave Ecken, gleiche Punktzahl je Ecke."""
    out = []; N = len(vs)
    for i in range(N):
        p = Vector((*vs[i], 0)); a = Vector((*vs[i - 1], 0)); b = Vector((*vs[(i + 1) % N], 0))
        din = (p - a).normalized(); dout = (b - p).normalized(); rr = min(r, (p - a).length / 2 - 1e-6, (b - p).length / 2 - 1e-6)
        p0 = p - din * rr; p2 = p + dout * rr
        for k in range(n + 1):
            t = k / n; q = p0 * (1 - t) ** 2 + p * 2 * t * (1 - t) + p2 * t * t; out.append((q.x, q.y))
    return out

def iso_enter_ring(R, wt, wb, D, dt, s, r):
    """L-förmiger ISO-Enter, s = Einzug. R = rechte Kante (lokal), D = Gesamthöhe, dt = Höhe des oberen (breiteren) Teils."""
    L = R - wt; top, bot = D / 2, -D / 2; cx = R - wb; cyy = D / 2 - dt
    return poly_ring([(cx + s, bot + s), (R - s, bot + s), (R - s, top - s), (L + s, top - s), (L + s, cyy + s), (cx + s, cyy + s)], r)

def loft(name, rings, mat, cap_top=None, cap_bottom=True, smooth=True):
    """rings: Liste von (punkte[(x,y)], z, dx, dy); gleich viele Punkte je Ring."""
    me = bpy.data.meshes.new(name); bm = bmesh.new(); vs = []
    for pts, z, dx, dy in rings: vs.append([bm.verts.new((x + dx, y + dy, z)) for x, y in pts])
    n = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if cap_bottom: bm.faces.new(list(reversed(vs[0])))
    if cap_top is None: bm.faces.new(vs[-1])
    else: cap_top(bm, vs[-1])
    bm.normal_update(); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = smooth
    return o

def dished_top(depth, ring_center, rings=5):
    """Konkave (sphärisch-zylindrische) Tastenoberseite: konzentrische Ringe zur Mitte."""
    def fn(bm, outer):
        cx, cy, z0 = ring_center
        prev = outer; n = len(outer)
        for k in range(1, rings + 1):
            t = k / (rings + 1); cur = []
            for v in outer:
                x = cx + (v.co.x - cx) * (1 - t); y = cy + (v.co.y - cy) * (1 - t)
                cur.append(bm.verts.new((x, y, z0 - depth * (1 - (1 - t) ** 2))))
            for i in range(n): bm.faces.new((prev[i], prev[(i + 1) % n], cur[(i + 1) % n], cur[i]))
            prev = cur
        c = bm.verts.new((cx, cy, z0 - depth))
        for i in range(n): bm.faces.new((prev[i], prev[(i + 1) % n], c))
    return fn

# ---------- Tastatur ----------
KB = json.load(open(os.path.join(HERE, 'hyperx.json')))
U = 0.01905
KW = 22.5 * U; KH = 6.0 * U
BODY_W, BODY_D, BODY_H = 0.4425, 0.1325, 0.0215      # Gehäuse (ohne Füße)
OX, OY = 0.0, 0.0                                    # Mitte der Tastatur
PLATE_Z = BODY_H
# Aluminiumgehäuse: Unterschale + dünne Deckplatte mit gefaster Kante
body = loft('body', [(rrect_ring(BODY_W, BODY_D, 0.004), 0.0015, OX, OY), (rrect_ring(BODY_W, BODY_D, 0.004), BODY_H - 0.0016, OX, OY),
                     (rrect_ring(BODY_W - 0.0016, BODY_D - 0.0016, 0.0034), BODY_H, OX, OY)], M['alu'])
edge = loft('body_chamfer', [(rrect_ring(BODY_W + 0.0001, BODY_D + 0.0001, 0.004), BODY_H - 0.0016, OX, OY), (rrect_ring(BODY_W - 0.0015, BODY_D - 0.0015, 0.0034), BODY_H + 0.00005, OX, OY)], M['alu_edge'], cap_bottom=False, cap_top=lambda bm, v: None)
base = loft('body_base', [(rrect_ring(BODY_W - 0.004, BODY_D - 0.004, 0.003), 0.0, OX, OY), (rrect_ring(BODY_W - 0.001, BODY_D - 0.001, 0.0038), 0.0016, OX, OY)], M['rubber'])
# Füße hinten (leicht angestellt) – nur sichtbar als Schatten
# Kabel: geflochtenes USB-C nach hinten
cu = bpy.data.curves.new('cable', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0018; cu.bevel_resolution = 6
sp = cu.splines.new('BEZIER'); sp.bezier_points.add(2)
for bp, p in zip(sp.bezier_points, ((OX - 0.155, OY + BODY_D / 2 + 0.001, 0.010), (OX - 0.157, OY + BODY_D / 2 + 0.035, 0.0035), (OX - 0.165, OY + BODY_D / 2 + 0.11, 0.0019))):
    bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
obj('cable', cu).data.materials.append(M['cable'])
# Statusanzeigen oben rechts
for i in range(3):
    ind = loft(f'ind{i}', [(rrect_ring(0.006, 0.0022, 0.001), PLATE_Z - 0.0003, OX + KW / 2 - 0.045 + i * 0.012, OY + KH / 2 + 0.0055), (rrect_ring(0.006, 0.0022, 0.001), PLATE_Z + 0.0002, OX + KW / 2 - 0.045 + i * 0.012, OY + KH / 2 + 0.0055)], M['indic'])

# OEM-Profil: Höhe und Neigung je Reihe (Reihe 0 = F-Tasten)
ROW_H = [0.0112, 0.0115, 0.0105, 0.0098, 0.0101, 0.0101]
ROW_TILT = [-7.0, -6.0, -2.0, 1.0, 5.0, 5.0]   # Grad, um x (positiv = Vorderkante tiefer)
DE = {'Escape': 'Esc', 'Left Shift': '⇧', 'Right Shift': '⇧', 'Left Control': 'Strg', 'Right Control': 'Strg', 'Left Windows': '⊞', 'Left Alt': 'Alt', 'Right Alt': 'Alt Gr',
      'Right Fn': 'Fn', 'Menu': '≣', 'Caps Lock': '⇩', 'Tab': '↹', 'Backspace': '⟵', 'Enter': '↵', 'Space': '', 'Print Screen': 'Druck', 'Scroll Lock': 'Rollen',
      'Pause/Break': 'Pause', 'Insert': 'Einfg', 'Home': 'Pos1', 'Page Up': 'Bild↑', 'Delete': 'Entf', 'End': 'Ende', 'Page Down': 'Bild↓', 'Up Arrow': '↑', 'Down Arrow': '↓',
      'Left Arrow': '←', 'Right Arrow': '→', 'Num Lock': 'Num', 'Number Pad /': '/', 'Number Pad *': '*', 'Number Pad -': '−', 'Number Pad +': '+', 'Number Pad Enter': '↵',
      'Number Pad .': ',', '`': '^', '-': 'ß', '=': '´', '[': 'Ü', ']': '+', ';': 'Ö', "'": 'Ä', '#': '#', '\\ (ISO)': '<', '/': '-', 'Y': 'Z', 'Z': 'Y'}
DE2 = {'`': ('^', '°', None), '1': ('1', '!', None), '2': ('2', '"', '²'), '3': ('3', '§', '³'), '4': ('4', '$', None), '5': ('5', '%', None), '6': ('6', '&', None),
       '7': ('7', '/', '{'), '8': ('8', '(', '['), '9': ('9', ')', ']'), '0': ('0', '=', '}'), '-': ('ß', '?', '\\'), '=': ('´', '`', None), ']': ('+', '*', '~'),
       '#': ('#', "'", None), ',': (',', ';', None), '.': ('.', ':', None), '/': ('-', '_', None), '\\ (ISO)': ('<', '>', '|'),
       'Q': ('Q', None, '@'), 'E': ('E', None, '€'), 'M': ('M', None, 'µ')}
def legend(n):
    k = n.replace('Key: ', '')
    if k in DE: return DE[k]
    if k.startswith('Number Pad '): return k[-1]
    return k
def legend3(n):
    k = n.replace('Key: ', '')
    if k in DE2: return DE2[k]
    return legend(n), None, None
font = bpy.data.fonts.load(os.path.join(HERE, 'font.ttf'))
CAPMAT = pbt('cap', srgb('#16171a'))
EMIT = []

def key_geometry(i, k):
    w = k['w'] * KW; d = k['h'] * 7.5 * U
    cx = OX - KW / 2 + k['u'] * KW; cy = OY + 6.5 * U / 2 - k['v'] * 7.5 * U
    row = min(5, max(0, int(round(k['v'] * 7.5 - 0.5))))
    return w, d, cx, cy, row

for i, k in enumerate(KB):
    if k['w'] <= 0: continue
    w, d, cx, cy, row = key_geometry(i, k)
    iso_enter = k['n'].endswith(': Enter') and k['h'] * 7.5 > 1.5
    bw, bd = w - 0.0009 * 2 - 0.0005, d - 0.0009 * 2 - 0.0005
    # Schalter: klares Gehäuse mit roter Achse, LED im Gehäuse (sichtbar durch die schwebende Bauweise)
    sw_z = PLATE_Z
    hous = loft(f'sw_{i}', [(rrect_ring(0.0139, 0.0139, 0.0012), sw_z, cx, cy), (rrect_ring(0.0139, 0.0139, 0.0012), sw_z + 0.0028, cx, cy), (rrect_ring(0.0118, 0.0112, 0.0012), sw_z + 0.0052, cx, cy + 0.0005)], M['housing'])
    stem = loft(f'st_{i}', [(rrect_ring(0.0052, 0.0052, 0.0008), sw_z + 0.005, cx, cy + 0.0005), (rrect_ring(0.0052, 0.0052, 0.0008), sw_z + 0.0072, cx, cy + 0.0005)], M['stem'])
    led = loft(f'led_{i}', [(rrect_ring(0.0050, 0.0026, 0.0008), sw_z + 0.0003, cx, cy + 0.0045), (rrect_ring(0.0050, 0.0026, 0.0008), sw_z + 0.0015, cx, cy + 0.0045)], emission('ledoff', (0.02, 0.02, 0.02), 0.0))
    led['key'] = i; led['emit'] = 1; EMIT.append(led)
    # Kappe: verjüngt, mit Mulde, je Reihe geneigt
    hgt = ROW_H[row]; z0 = sw_z + 0.0058
    s0 = 0.00115
    if iso_enter:
        # physischer ISO-Enter: oben 1,5 u, unten 1,25 u breit (L-Form), rechte Kante bündig
        R0, wt, wb, D, dt = w / 2, w * 1.2, w, d, d / 2
        ring = lambda s, r: iso_enter_ring(R0, wt, wb, D, dt, s, r)
        top_w, top_d = wt - 2 * (s0 + 0.0026), D - 2 * (s0 + 0.0029)
        lx0 = R0 - wt + s0 + 0.0026 + 0.0015
    else:
        top_w, top_d = bw - 0.0052, bd - 0.0058
        ring = None; lx0 = -top_w / 2 + 0.0015
    if ring:
        rings = [(ring(s0, 0.0011), 0.0, 0, 0), (ring(s0 + 0.0003, 0.0013), 0.0012, 0, 0), (ring(s0 + 0.002, 0.0024), hgt - 0.0012, 0, 0.0009), (ring(s0 + 0.0026, 0.0026), hgt, 0, 0.0010)]
    else:
        rings = [(rrect_ring(bw, bd, 0.0011), 0.0, 0, 0), (rrect_ring(bw - 0.0006, bd - 0.0006, 0.0013), 0.0012, 0, 0),
                 (rrect_ring(top_w + 0.0012, top_d + 0.0012, 0.0024), hgt - 0.0012, 0, 0.0009), (rrect_ring(top_w, top_d, 0.0026), hgt, 0, 0.0010)]
    dish = 0.0006 if w < 0.05 else 0.0003
    cap = loft(f'cap_{i}', rings, CAPMAT, cap_top=dished_top(dish, (0, 0.0010, hgt), rings=4))
    cap.location = (cx, cy, z0); cap.rotation_euler = (math.radians(ROW_TILT[row]), 0, 0)
    sub = cap.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 2
    cap['key'] = i
    main, shift, alt = legend3(k['n'])
    ly0 = top_d / 2 + 0.0010 - 0.0013
    def put(txt, size, x, y, al='LEFT', ay='TOP'):
        cuF = bpy.data.curves.new(f'lg_{i}_{len(EMIT)}', 'FONT'); cuF.body = txt; cuF.font = font
        cuF.size = size; cuF.align_x = al; cuF.align_y = ay; cuF.extrude = 0.00002; cuF.resolution_u = 24
        lg = obj(cuF.name, cuF); lg.data.materials.append(M['legend']); lg.parent = cap; lg.location = (x, y, hgt + 0.00012)
        lg['key'] = i; lg['legend'] = 1; EMIT.append(lg)
    if main:
        fkey = main.startswith('F') and main[1:].isdigit()
        word = len(main) > 1 and not fkey
        fkey = main.startswith('F') and main[1:].isdigit()
        if shift:
            put(shift, 0.0050, lx0, ly0); put(main, 0.0050, lx0, ly0 - 0.0060)
        else:
            put(main, 0.0042 if word else (0.0052 if fkey else 0.0068), lx0, ly0)
        if alt: put(alt, 0.0040, top_w / 2 - 0.0016, -top_d / 2 + 0.0024 + 0.0010, 'RIGHT', 'BOTTOM')

if '--blend' in A:
    bpy.ops.wm.save_as_mainfile(filepath=A[A.index('--blend') + 1]); print('OK blend'); sys.exit(0)
# ---------- Bühne: Cinematic Black ----------
fl = loft('floor', [(rrect_ring(8, 8, 0.1), -0.001, 0, 0), (rrect_ring(8, 8, 0.1), 0.0, 0, 0)], M['floor'])
fl['deco'] = 1

cam_d = bpy.data.cameras.new('cam'); cam = obj('cam', cam_d); sc.camera = cam
if SHOT in ('app', 'cinematic'):
    cam_d.lens = 62; cam.location = (-0.262, -0.615, 0.395); tgt = Vector((-0.012, 0.012, 0.0))
    cam_d.dof.use_dof = True; cam_d.dof.focus_distance = (Vector((-0.04, -0.02, 0.02)) - cam.location).length; cam_d.dof.aperture_fstop = 14
elif SHOT == 'editor':
    cam_d.lens = 62; cam.location = (0.0, -0.16, 0.80); tgt = Vector((0.0, 0.004, 0.0))
elif SHOT == 'hero':
    cam_d.lens = 62; cam.location = (-0.30, -0.70, 0.46); tgt = Vector((-0.005, 0.01, 0.0))
    cam_d.dof.use_dof = True; cam_d.dof.focus_object = None; cam_d.dof.focus_distance = (tgt - cam.location).length; cam_d.dof.aperture_fstop = 11.0
elif SHOT == 'macro':
    cam_d.lens = 90; cam.location = (-0.30, -0.36, 0.20); tgt = Vector((-0.10, -0.005, 0.03))
    cam_d.dof.use_dof = True; cam_d.dof.focus_distance = (tgt - cam.location).length; cam_d.dof.aperture_fstop = 9
else:
    cam_d.lens = 70; cam.location = (0.0, -0.38, 0.62); tgt = Vector((0.0, 0.0, 0.0))
d = tgt - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

hw = bpy.data.collections.new('hw')
for o in list(col.objects):
    if o.type in ('MESH', 'FONT', 'CURVE') and not o.get('deco'): hw.objects.link(o)
LIGHTS = []
def area(name, loc, size, energy, color=(1, 1, 1), look=(0, 0, 0), sy=None, link=True):
    l = bpy.data.lights.new(name, 'AREA'); l.size = size; l.energy = energy; l.color = color
    if sy: l.shape = 'RECTANGLE'; l.size_y = sy
    o = obj(name, l); o.location = loc; dd = Vector(look) - Vector(loc); o.rotation_euler = dd.to_track_quat('-Z', 'Y').to_euler()
    if link: o.light_linking.receiver_collection = hw
    LIGHTS.append(o); return o
CY, VI = (0.0, 0.75, 1.0), (0.55, 0.3, 1.0)
area('top', (0.05, 0.16, 0.55), 0.9, 7.5, (0.93, 0.96, 1.0), (0, 0, 0), sy=0.22)
area('strip', (-0.55, -0.25, 0.22), 0.03, 16, (0.95, 0.97, 1.0), (0, 0, 0.01), sy=0.9)        # Kantenlicht vorne links
area('rim_cyan', (-0.55, 0.45, 0.16), 0.35, 6, (0.55, 0.85, 1.0), (0, 0, 0.01))
area('rim_violet', (0.6, 0.45, 0.16), 0.35, 6, (0.75, 0.65, 1.0), (0, 0, 0.01))
area('front', (0.1, -0.8, 0.25), 0.8, 0.6, (0.85, 0.9, 1.0), (0, 0, 0.01))

world = bpy.data.worlds.new('w'); world.use_nodes = True; sc.world = world
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0

# ---------- Pässe ----------
def set_mat(o, m): o.data.materials.clear(); o.data.materials.append(m)
PAL = arg('--pal', 'rainbow')
def key_color(k):
    t = k['u']
    if PAL == 'rainbow': r, g, b = colorsys.hsv_to_rgb((t * 0.85) % 1.0, 0.95, 1.0)
    else: r, g, b = colorsys.hsv_to_rgb((0.52 + 0.24 * t) % 1.0, 0.85, 1.0)
    return (r, g, b)
cy = sc.cycles; sc.render.engine = 'CYCLES'; cy.device = 'CPU'; cy.threads = 2
cy.samples = SPP; cy.use_denoising = True; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.015
cy.max_bounces = 10; cy.transmission_bounces = 10; cy.transparent_max_bounces = 10; cy.sample_clamp_indirect = 10
sc.render.resolution_x, sc.render.resolution_y = W, H; sc.render.resolution_percentage = 100
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy'

LED_W = 700.0
def leg_emit(name, c, strength, dark=False):
    m = principled(name, (0, 0, 0), 0.45) if dark else principled(name, srgb('#aeb3ba'), 0.45, sss=0.5, trans=0.2)
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = strength; return m
if PASS == 'preview':
    for o in EMIT:
        c = key_color(KB[o['key']])
        if o.get('legend'): set_mat(o, leg_emit(f'lgc_{o.name}', c, 16.0))
        else: set_mat(o, emission(f'lc_{o.name}', c, LED_W))
elif PASS == 'base':
    pass
elif PASS == 'keylight':
    for l in LIGHTS: l.hide_render = True
    for o in EMIT:
        if not o.get('legend'): set_mat(o, emission('lw', (1, 1, 1), LED_W))
elif PASS == 'legend':
    # nur die durchleuchteten Beschriftungen (weiß, selbstleuchtend), alles andere schwarz – Maske für die Legenden-Helligkeit
    for l in LIGHTS: l.hide_render = True
    for o in EMIT:
        if o.get('legend'): set_mat(o, leg_emit('lgw', (1, 1, 1), 1.0, dark=True))
    cy.samples = min(SPP, 32); cy.use_denoising = False; sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
elif PASS == 'id':
    for l in LIGHTS: l.hide_render = True
    blk = emission('blk', (0, 0, 0), 0.0)
    for o in col.objects:
        if o.type in ('MESH', 'FONT', 'CURVE'):
            kid = o.get('key')
            if kid is None and o.parent is not None: kid = o.parent.get('key')
            set_mat(o, emission(f'id_{o.name}', (1 / 255, (kid * 2 + 1) / 255, 0), 1.0) if kid is not None and not o.name.startswith('sw_') else blk)
    cy.samples = 1; cy.use_denoising = False; cy.use_adaptive_sampling = False; cy.max_bounces = 0; cy.filter_width = 0.01
    sc.view_settings.view_transform = 'Raw'; sc.view_settings.look = 'None'
    for o in col.objects:
        if o.name.startswith('sw_') or o.name.startswith('st_'): o.hide_render = True
    if cam_d.dof.use_dof: cam_d.dof.use_dof = False

fmt = 'PNG' if PASS in ('preview', 'id', 'legend') else 'OPEN_EXR'
sc.render.image_settings.file_format = fmt
if fmt == 'OPEN_EXR': sc.render.image_settings.color_depth = '16'
sc.render.dither_intensity = 0.0
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True); print('OK', PASS, OUT)
