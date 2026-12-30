"""Cinematic Desk 2.0: Gesamtansicht aus den Einzelmodellen (G9, MM700, Alloy Origins, Gehäuse) auf schwarzer Bühne.
Pässe: preview, base, kb (Tasten-LEDs + Legenden weiß), mz0..mz2 (Mauspad-Zonen), f0..f5 (Gehäuselüfter), id, uv (Bildschirm, 16 Bit)."""
import math, colorsys
from studio import *
import re
from discs import disc_emit, disc_id, fan_lights

WALL_Y = 0.46          # Wand (m): Monitorrückseite Mitte ~10–16 cm davor (gekrümmt), Tisch steht an der Wand
# Aus zwei Schreibtischfotos vermessen (gemeinsame Kameralösung mit den Innenraumfotos, beide Fotos auf ca. 5 mm gleich):
# Tisch 160 × 72 cm, Monitor 1800R leicht zum Benutzer gedreht, Mauspad 93 × 40 cm, PC rechts mit 13 cm Achsabstand zur Tischkante
DESK = (-0.64, 0.96, WALL_Y - 0.72, WALL_Y)
CASE_L, CASE_W = 0.438, 0.215
PLACE = {
    'g9': ((0.045, 0.285, 0.0), math.radians(-1.8)), 'mm': ((0.136, -0.023, 0.0), math.radians(-1.0)), 'kb': ((0.060, -0.061, 0.004), math.radians(0.7)),
    'case': ((0.830, 0.095, 0.0), -math.pi / 2)}
LIFT = 0.037                          # Bildschirmhöhe laut Foto (Unterkante 15,5 cm, Oberkante 51,5 cm)
KB_X, KB_Y = PLACE['kb'][0][0], PLACE['kb'][0][1]
MOUSE_DX, MOUSE_DY = 0.264, 0.005       # Maus rechts neben der Tastatur (Foto)
DEVCODE = {'kb': 1, 'mm': 2, 'case': 3, 'g9': 4, 'env': 0}
ROOT = {}
for key, (loc, rz) in PLACE.items():
    p = arg('--caseblend', '') if key == 'case' and arg('--caseblend', '') else os.path.join(HERE, 'blend', f'{key}.blend')   # eigenes Gehäusemodell (lokales Rendern)
    with bpy.data.libraries.load(p, link=False) as (src, dst): dst.objects = list(src.objects)
    root = bpy.data.objects.new(f'root_{key}', None); col.objects.link(root); root.location = loc; root.rotation_euler = (0, 0, rz); ROOT[key] = root
    for o in dst.objects:
        if o is None: continue
        if key == 'g9' and o.name.startswith('foot_'): bpy.data.objects.remove(o); continue   # V-Fuß ersetzt durch die flache Bodenplatte
        col.objects.link(o); o['dev'] = key
        if o.parent is None: o.parent = root
        if key == 'g9' and not o.name.startswith(('neck', 'cable')): o.location.z += LIFT
        if key == 'g9' and o.name.startswith('neck'): o.scale.z *= 1.12
for o in col.objects:                                  # Lichtleiter des Mauspads: feine, durchgehende Linie statt dickem Leuchtstreifen (Foto)
    if o.type == 'CURVE' and o.name.startswith('rim_') and o.get('zone') is not None: o.data.bevel_depth = 0.0013
# Stoff des Mauspads in der Gesamtansicht dunkler und matter (wirkte unter dem großen Oberlicht grau)
for m in bpy.data.materials:
    if m.name.startswith('cloth'):
        b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*srgb('#1d1e20'), 1); b.inputs['Sheen Weight'].default_value = 0.10
        b.inputs['Specular IOR Level'].default_value = 0.08
        for n in m.node_tree.nodes:
            if n.type == 'MAP_RANGE': n.inputs['To Min'].default_value = 0.95; n.inputs['To Max'].default_value = 1.0

def env(o): o['dev'] = 'env'; return o
def child(o, key): o['dev'] = key; o.parent = ROOT[key]; return o
# --- Schreibtisch: rechteckig, mattschwarz, 25 mm Platte, feine Struktur ---
m_desk = noise_rough(principled('desk', srgb('#070708'), 0.62, spec=0.32), 1400, 0.55, 0.75, bump=0.06, dist=0.0002)
env(box('desk', (DESK[1] - DESK[0], DESK[3] - DESK[2], 0.025), ((DESK[0] + DESK[1]) / 2, (DESK[2] + DESK[3]) / 2, -0.0125), m_desk, bevel=0.0015))
m_leg = principled('leg', srgb('#d9dadb'), 0.42)
for k, lx in enumerate((DESK[0] + 0.33, DESK[1] - 0.33)):
    for q, (w_, sh_) in enumerate(((0.075, -0.035), (0.075, 0.035))): env(box(f'leg{k}{q}', (w_, 0.045, 0.70), (lx + sh_, DESK[2] + 0.30 + q * 0.06, -0.375), m_leg, bevel=0.004))
    env(box(f'legfoot{k}', (0.08, 0.62, 0.03), (lx, DESK[2] + 0.36, -0.715), m_leg, bevel=0.006))
m_cab = noise_rough(principled('cabinet', srgb('#232428'), 0.42, metal=0.2, spec=0.5), 900, 0.36, 0.5, bump=0.05, dist=0.0002)
env(box('cabinet', (0.40, 0.55, 0.56), (0.60, DESK[2] + 0.30, -0.36), m_cab, bevel=0.012, seg=4))
for k in range(3): env(box(f'cabinet_gap{k}', (0.394, 0.004, 0.006), (0.60, DESK[2] + 0.0235, -0.215 - k * 0.145), principled('gap', (0, 0, 0), 1.0)))
env(cyl('cabinet_lock', 0.009, 0.004, (0.765, DESK[2] + 0.0225, -0.115), m_leg, rot=(math.pi / 2, 0, 0), verts=32))
m_wood = principled('wood', srgb('#6b4529'), 0.38, spec=0.45); _nt = m_wood.node_tree; _b = _nt.nodes['Principled BSDF']; _tc = _nt.nodes.new('ShaderNodeTexCoord'); _mp = _nt.nodes.new('ShaderNodeMapping'); _mp.inputs['Scale'].default_value = (1.4, 22, 1); _nz = _nt.nodes.new('ShaderNodeTexNoise'); _nz.inputs['Scale'].default_value = 3; _nz.inputs['Detail'].default_value = 8; _cr = _nt.nodes.new('ShaderNodeValToRGB')
_cr.color_ramp.elements[0].color = (*srgb('#3d2413'), 1); _cr.color_ramp.elements[1].color = (*srgb('#8d6240'), 1); _cr.color_ramp.elements[0].position = 0.3; _cr.color_ramp.elements[1].position = 0.75
_nt.links.new(_tc.outputs['Object'], _mp.inputs[0]); _nt.links.new(_mp.outputs[0], _nz.inputs['Vector']); _nt.links.new(_nz.outputs['Fac'], _cr.inputs[0]); _nt.links.new(_cr.outputs[0], _b.inputs['Base Color'])
env(box('floor_low', (6, 6, 0.01), (0, 0, -0.735), m_wood))
# --- G9: flache, leicht trapezförmige Bodenplatte aus Aluminium (Referenzfoto) ---
m_alu = principled('alu', srgb('#c3c7cc'), 0.30, metal=1.0, aniso=0.35)
plate_pts = [(-0.162, -0.100), (0.162, -0.100), (0.158, 0.030), (0.085, 0.135), (-0.085, 0.135), (-0.158, 0.030)]
me = bpy.data.meshes.new('plate'); bm = bmesh.new()
bot = [bm.verts.new((x, y, 0.0)) for x, y in plate_pts]; top = [bm.verts.new((x, y, 0.011)) for x, y in plate_pts]; n = len(plate_pts)
for i in range(n): bm.faces.new((bot[i], bot[(i + 1) % n], top[(i + 1) % n], top[i]))
bm.faces.new(list(reversed(bot))); bm.faces.new(top); bm.normal_update(); bm.to_mesh(me); bm.free()
plate = child(obj('plate', me), 'g9'); plate.data.materials.append(m_alu)
bv = plate.modifiers.new('bv', 'BEVEL'); bv.width = 0.004; bv.segments = 4; bv.limit_method = 'ANGLE'
for p in plate.data.polygons: p.use_smooth = True
# feiner silberner Rahmen um das Display (Foto)
for o in list(col.objects):
    if o.get('dev') == 'g9' and o.name.startswith('bezel'):
        r_ = o.copy(); r_.data = o.data.copy(); r_.name = 'bezel_rim'; col.objects.link(r_); r_.scale = (1.0042, 1.0, 1.0); r_.location.y += 0.0022; r_.data.materials.clear(); r_.data.materials.append(m_alu)
        me_ = r_.data; zc_ = sum(v.co.z for v in me_.vertices) / len(me_.vertices)
        for v in me_.vertices: v.co.z = zc_ + (v.co.z - zc_) * 1.0145
# --- Webcam mittig auf der Oberkante ---
m_cam = noise_rough(principled('cam', srgb('#111214'), 0.45, spec=0.5), 600, 0.35, 0.55)
child(box('webcam', (0.094, 0.028, 0.030), (0.0, 0.006, 0.475 + 0.017 + LIFT), m_cam, bevel=0.008, seg=5), 'g9')
child(box('webcam_clip', (0.05, 0.05, 0.006), (0.0, 0.02, 0.477 + LIFT), m_cam, bevel=0.002), 'g9')
child(cyl('webcam_lens', 0.0085, 0.003, (0.0, -0.0085, 0.475 + 0.017 + LIFT), principled('lens', srgb('#050608'), 0.05, spec=1.0, coat=1.0), rot=(math.pi / 2, 0, 0), verts=32), 'g9')
# --- Handballenauflage (schwarz, Kunstleder) ---
m_rest = noise_rough(principled('rest', srgb('#0a0a0b'), 0.55, spec=0.35, sheen=0.1), 2200, 0.45, 0.65, bump=0.04, dist=0.0002)
rings = []
for k in range(9):
    t = k / 8; hz = 0.020 * math.sin(t * math.pi / 2) ** 0.6; sh = 1 - 0.18 * t ** 3
    rings.append((rrect_ring(0.44 * (1 - 0.02 * t ** 2), 0.085 * sh, 0.025), 0.004 + hz, KB_X, KB_Y - 0.115 + 0.004 * t))
env(loft('palmrest', rings, m_rest))
# --- Maus: Logitech MX Master 3S (124,9 × 84,3 × 51 mm), graphit, ohne RGB ---
m_mouse = noise_rough(principled('mouse', srgb('#2a2c30'), 0.55, spec=0.4), 1800, 0.45, 0.62, bump=0.03, dist=0.0002)
def mouse_ring(t):
    pts = []; n = 48
    for i in range(n):
        a = i / n * math.pi * 2; c, s_ = math.cos(a), math.sin(a)
        rx = (0.046 if c < 0 else 0.038) * (1 - 0.15 * t); ry = (0.066 if s_ > 0 else 0.059) * (1 - 0.1 * t)
        ex = 2.6; px = math.copysign(abs(c) ** (2 / ex), c) * rx; py = math.copysign(abs(s_) ** (2 / ex), s_) * ry
        if c < 0 and t < 0.35: px -= 0.006 * (1 - t / 0.35) * max(0, -s_ + 0.3)   # Daumenablage unten links
        pts.append((px, py))
    return pts
rings = []
for k in range(14):
    t = k / 13; f = math.sqrt(max(0.0, 1 - t ** 2)); z = 0.004 + 0.051 * t
    rings.append(([(x * (0.25 + 0.75 * f), y * (0.35 + 0.65 * f)) for x, y in mouse_ring(t)], z, 0.17 + MOUSE_DX + 0.006 * t, -0.10 + MOUSE_DY - 0.012 * t))
env(loft('mouse', rings, m_mouse))
env(cyl('mouse_wheel', 0.012, 0.007, (0.172 + MOUSE_DX, -0.072 + MOUSE_DY, 0.0445), principled('wheel', srgb('#9aa0a6'), 0.28, metal=1.0), rot=(0, math.pi / 2, 0), verts=40))
env(cyl('mouse_thumbwheel', 0.009, 0.006, (0.127 + MOUSE_DX, -0.095 + MOUSE_DY, 0.032), principled('wheel2', srgb('#8a9096'), 0.3, metal=1.0), rot=(math.pi / 2, 0, 0.2), verts=32))

# --- Tastaturkabel: vom Gerät in weitem Bogen hinter den Monitorfuß (Foto)
from premium_lib import curve as _curve
env(_curve('kb_cable', [(0.196, 0.006, 0.020), (0.200, 0.040, 0.0075), (0.214, 0.100, 0.0032), (0.262, 0.175, 0.0032), (0.340, 0.290, 0.0032), (0.352, 0.350, 0.0032), (0.325, 0.440, 0.0032)], 0.0026, m_cam, res=4))

# --- Lautsprecher Bose Companion 3 Series II (Maße laut Handbuch: mit Ständer 15 × 8,6 × 8,2 cm, Kopf 7,1 × 6,3 × 6,3 cm, Regler Ø 6,3 × 2,8 cm); Lage aus zwei Fotos ---
from premium_lib import perforated as _perf, powder as _powder
m_bk = _powder('bose_black', '#121314', 0.46, 1500); m_bs = noise_rough(principled('bose_silver', srgb('#c0c3c7'), 0.40, metal=0.85), 1800, 0.34, 0.46, bump=0.03, dist=0.0001)
m_bg = _perf('bose_grille', '#c2c5c9', pitch=0.00185, hole=0.30, rough=0.40, metal=0.85); m_bt = principled('bose_top', srgb('#2b2e2f'), 0.62, spec=0.3)
def head_ring(w, d, bulge, back=0.86, n=18):
    """Grundriss: Front leicht gewölbt, Seiten nach hinten zulaufend, Ecken gerundet"""
    f = [(-w / 2 + w * i / n, -d / 2 - bulge * (1 - (2 * i / n - 1) ** 2)) for i in range(n + 1)]
    r = 0.004; b = w / 2 * back
    return f + [(w / 2, -d / 2 + r), (b, d / 2 - r), (b - r * 0.3, d / 2 - r * 0.3), (b - r, d / 2), (-b + r, d / 2), (-b + r * 0.3, d / 2 - r * 0.3), (-b, d / 2 - r), (-w / 2, -d / 2 + r)]
def speaker(n, x, y, rz):
    root = bpy.data.objects.new(f'bose_{n}', None); col.objects.link(root); root.location = (x, y, 0); root.rotation_euler = (0, 0, rz); root['dev'] = 'env'
    H0, HH = 0.087, 0.063
    def add(o): o.parent = root; return env(o)
    add(loft(f'bose_{n}_low', [(head_ring(0.0715, 0.058, 0.0045), H0 - 0.0002, 0, -0.004), (head_ring(0.0715, 0.058, 0.0045), H0 + 0.0022, 0, -0.004)], m_bk, smooth=False))
    add(loft(f'bose_{n}_band', [(head_ring(0.0695, 0.056, 0.0043), H0 + 0.0030, 0, -0.004), (head_ring(0.0695, 0.056, 0.0043), H0 + 0.0100, 0, -0.004)], m_bs, smooth=False))
    add(loft(f'bose_{n}_grille', [(head_ring(0.0693, 0.0558, 0.0043), H0 + 0.0100, 0, -0.004), (head_ring(0.0693, 0.0558, 0.0043), H0 + HH - 0.0030, 0, -0.004)], m_bg, smooth=False))
    add(loft(f'bose_{n}_cap', [(head_ring(0.0712, 0.058, 0.0045), H0 + HH - 0.0030, 0, -0.004), (head_ring(0.0712, 0.058, 0.0045), H0 + HH - 0.0008, 0, -0.004), (head_ring(0.0695, 0.0565, 0.0042), H0 + HH, 0, -0.004)], m_bk, smooth=False))
    # Säule: hinten auf der Platte, im oberen Drittel nach vorn geschwungen; vorne gerundeter Stab, dahinter flache Kabelführung
    pth = [(0.022, 0.006), (0.0215, 0.020), (0.0195, 0.040), (0.0150, 0.058), (0.0080, 0.074), (0.0040, 0.088)]
    rod = add(_curve(f'bose_{n}_rod', [(0.002, a - 0.004, z) for a, z in pth], 0.0052, m_bk, res=5)); add(loft(f'bose_{n}_col', [(rrect_ring(0.0125, 0.013, 0.003), z, -0.001, a + 0.004) for a, z in pth], m_bk))
    fp = [(-0.034, 0.041), (0.034, 0.041), (0.043, -0.034), (0.030, -0.0385), (0.0, -0.041), (-0.030, -0.0385), (-0.043, -0.034)]
    me = bpy.data.meshes.new(f'bose_{n}_foot'); bm = bmesh.new(); b_ = [bm.verts.new((a, c, 0.0008)) for a, c in reversed(fp)]; f_ = bm.faces.new(b_); ex = bmesh.ops.extrude_face_region(bm, geom=[f_])
    bmesh.ops.translate(bm, verts=[v for v in ex['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, 0.0052)); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ft = add(obj(f'bose_{n}_foot', me)); ft.data.materials.append(m_bk); bv_ = ft.modifiers.new('bv', 'BEVEL'); bv_.width = 0.0016; bv_.segments = 3; bv_.limit_method = 'ANGLE'
speaker('l', -0.145, 0.388, 0.0); speaker('r', 0.520, 0.388, 0.0)
env(_curve('bose_cable_l', [(-0.110, 0.412, 0.110), (-0.085, 0.430, 0.106), (-0.055, 0.444, 0.080), (-0.040, 0.450, 0.030), (-0.030, 0.446, 0.0025), (0.030, 0.440, 0.0022)], 0.0017, m_cam, res=5))
env(_curve('bose_cable_r', [(0.520, 0.418, 0.110), (0.522, 0.436, 0.095), (0.528, 0.448, 0.045), (0.540, 0.449, 0.004), (0.575, 0.446, 0.0022), (0.640, 0.446, 0.0022)], 0.0017, m_cam, res=5))
# Regler: silberner Sockel mit zwei Buchsen, schwarzer Drehring, dunkle Berührfläche mit kleiner Status-LED
_px, _py = 0.596, 0.338
env(loft('bose_pod_base', [([(math.cos(a / 72 * 2 * math.pi) * r_, math.sin(a / 72 * 2 * math.pi) * r_) for a in range(72)], z_, _px, _py) for r_, z_ in ((0.0300, 0.0006), (0.0312, 0.0016), (0.0312, 0.0125), (0.0306, 0.0132))], m_bs))
env(loft('bose_pod_ring', [([(math.cos(a / 72 * 2 * math.pi) * r_, math.sin(a / 72 * 2 * math.pi) * r_) for a in range(72)], z_, _px, _py) for r_, z_ in ((0.0306, 0.0138), (0.0315, 0.0144), (0.0315, 0.0262), (0.0302, 0.0278), (0.0268, 0.0280), (0.0258, 0.0270))], m_bk))
env(cyl('bose_pod_top', 0.0256, 0.0012, (_px, _py, 0.0270), m_bt, verts=72)); env(cyl('bose_pod_led', 0.0007, 0.0004, (_px + 0.006, _py + 0.016, 0.0278), emission('bose_led', (0.25, 1.0, 0.15), 1.2), verts=12))
for k_, a_ in enumerate((-2.05, -1.62)):
    q_ = (_px + math.cos(a_) * 0.0311, _py + math.sin(a_) * 0.0311, 0.0070); rot_ = (math.pi / 2, 0, a_ + math.pi / 2)
    env(cyl(f'bose_jack{k_}', 0.0031, 0.0012, q_, principled('bose_jackm', srgb('#d9dadd'), 0.2, metal=1.0), rot=rot_, verts=28)); env(cyl(f'bose_jackh{k_}', 0.0018, 0.0016, q_, principled('bose_hole', (0, 0, 0), 1.0), rot=rot_, verts=20))
env(_curve('bose_cable_p', [(_px + 0.020, _py + 0.024, 0.006), (_px + 0.030, _py + 0.045, 0.014), (_px + 0.036, _py + 0.072, 0.008), (_px + 0.050, _py + 0.095, 0.0024), (_px + 0.080, _py + 0.108, 0.0024)], 0.0021, m_cam, res=5))
if SHOT == 'spk_r':
    camera(38, (0.44, -0.02, 0.17), (0.545, 0.38, 0.065))
elif SHOT == 'spk_l':
    camera(38, (-0.10, 0.0, 0.17), (-0.09, 0.40, 0.075))
elif SHOT == 'top':
    camera(30, (0.10, -0.10, 2.5), (0.14, 0.09, 0.0))
elif SHOT == 'photo':                          # Fotovergleich: zurückgerechnete Kamera des Schreibtischfotos (Gehäusesystem → Tisch)
    from mathutils import Quaternion
    _c, _rv = (1.1363 + 0.00225, -0.5895, 0.9088), Vector((0.8479, 0.8263, 1.3818)); camera(0.7402 * 36, (PLACE['case'][0][0] + _c[1], PLACE['case'][0][1] - _c[0], _c[2]), (0, 0, 0))
    sc.camera.rotation_mode = 'QUATERNION'; sc.camera.rotation_quaternion = Quaternion((0, 0, 1), -math.pi / 2) @ Quaternion(_rv.normalized(), _rv.length)
else:                                          # Blickwinkel wie auf den Fotos, im Breitformat der App
    camera(float(arg('--lens', 31)), tuple(float(v) for v in str(arg('--cam', '0.30,-1.60,0.44')).split(',')), tuple(float(v) for v in str(arg('--tgt', '0.165,0.10,0.225')).split(',')), fstop=11, focus=(0.35, 0.05, 0.25))
hw = hw_collection()
# --- Wand: heller, cremeweißer Strukturputz (Foto): weiche, 6–12 mm große Körner, im Streiflicht der Deckenleuchte sichtbar
m_wall = principled('wall', srgb('#b8b1a6'), 0.92, spec=0.25); _nt = m_wall.node_tree; _b = _nt.nodes['Principled BSDF']; _tc = _nt.nodes.new('ShaderNodeTexCoord')
_n1 = _nt.nodes.new('ShaderNodeTexNoise'); _n1.inputs['Scale'].default_value = 88; _n1.inputs['Detail'].default_value = 3; _n1.inputs['Roughness'].default_value = 0.45; _n1.inputs['Distortion'].default_value = 0.35
_n2 = _nt.nodes.new('ShaderNodeTexNoise'); _n2.inputs['Scale'].default_value = 26; _n2.inputs['Detail'].default_value = 2; _mr = _nt.nodes.new('ShaderNodeMapRange'); _mr.interpolation_type = 'SMOOTHSTEP'; _mr.inputs['From Min'].default_value = 0.40; _mr.inputs['From Max'].default_value = 0.66
_ad = _nt.nodes.new('ShaderNodeMath'); _ad.operation = 'MULTIPLY_ADD'; _ad.inputs[1].default_value = 0.25; _bp = _nt.nodes.new('ShaderNodeBump'); _bp.inputs['Strength'].default_value = 0.7; _bp.inputs['Distance'].default_value = 0.0009
for n_ in (_n1, _n2): _nt.links.new(_tc.outputs['Object'], n_.inputs['Vector'])
_nt.links.new(_n1.outputs['Fac'], _mr.inputs['Value']); _nt.links.new(_n2.outputs['Fac'], _ad.inputs[0]); _nt.links.new(_mr.outputs[0], _ad.inputs[2]); _nt.links.new(_ad.outputs[0], _bp.inputs['Height']); _nt.links.new(_bp.outputs[0], _b.inputs['Normal'])
m_wall['rk'] = '{"kind": "plaster", "scale": 105, "lo": 0.88, "hi": 0.96, "bump": 0.09}'
wall = env(box('wall', (6.0, 0.02, 3.2), (0.0, WALL_Y + 0.01, 0.6), m_wall))
wcol = bpy.data.collections.new('wallc'); wcol.objects.link(wall)
CX, CY = PLACE['case'][0][0], PLACE['case'][0][1]
bpy.context.view_layer.update()
def cw(x, y, z): return tuple(ROOT['case'].matrix_world @ Vector((x, y, z)))   # Gehäuse-Koordinaten → Welt
# Drei fotografische Inszenierungen bei gleicher Kamera (n = Natural, c = Cinematic, i = Immersive); die LED-Pässe sind für alle gleich
LOOK = str(arg('--look', 'n'))
if PASS.startswith('base_'): LOOK = PASS[-1]
nowall = bpy.data.collections.new('nowall')
for o in col.objects:
    if o.type in ('MESH', 'CURVE', 'FONT') and o is not wall and not o.name.startswith(('floor_low', 'leg', 'cabinet_lock')): nowall.objects.link(o)   # Boden und Tischbeine bleiben bei Studiolicht dunkel
noscr = bpy.data.collections.new('noscr'); nowallscr = bpy.data.collections.new('nowallscr')   # große Flächenlichter sollen sich nicht als Rechteck im Bildschirm spiegeln
for o in col.objects:
    if o.type in ('MESH', 'CURVE', 'FONT') and not o.get('screen') and not o.name.startswith('bezel'):
        noscr.objects.link(o)
        if o.name in nowall.objects: nowallscr.objects.link(o)
def look_lights(L_):
    k0 = len(LIGHTS)
    if L_ == 'n':        # echter Raum am Abend: warme Deckenleuchten, weiches Fülllicht, die Wand bleibt ruhig im Hintergrund
        area('ceil', (-0.35, -0.55, 1.95), 1.5, 30, (1.0, 0.92, 0.81), (0.0, 0.1, 0.0), sy=0.35)
        area('ceil2', (0.9, -1.4, 1.95), 1.5, 24, (1.0, 0.93, 0.83), (0.5, -0.2, 0.0), sy=0.35)
        area('room', (0.1, -2.6, 1.0), 3.2, 20, (0.97, 0.95, 0.92), (0.1, 0.2, 0.2), sy=1.6, link=noscr)
    elif L_ == 'c':      # Produktfotografie: große Softbox von links, Lichtband von oben hinten (Kantenverlauf), schmale Streifen rechts für die Glaskanten, Verlauf auf der Wand
        area('ceil', (-1.55, -1.05, 1.25), 1.1, 66, (1.0, 0.955, 0.89), (0.05, 0.05, 0.12), sy=0.8, link=nowall, mirror=False)
        area('ceil2', (0.15, 0.36, 1.45), 2.3, 20, (0.88, 0.95, 1.0), (0.15, -0.05, 0.1), sy=0.10, link=nowall)
        area('strip_r', (1.75, -0.55, 0.62), 0.07, 46, (0.90, 0.96, 1.0), (0.85, 0.05, 0.28), sy=1.3, link=nowall)
        area('strip_l', (-1.30, 0.28, 0.55), 0.06, 30, (0.90, 0.96, 1.0), (-0.3, 0.15, 0.3), sy=0.9, link=nowall)
        area('low', (0.35, -1.9, 0.32), 1.6, 10, (1.0, 0.98, 0.95), (0.2, 0.1, 0.18), sy=0.25, link=nowallscr)
        area('room', (0.05, -0.10, 1.35), 0.30, 5.5, (0.80, 0.88, 1.0), (0.05, WALL_Y, 0.62), sy=0.2, link=wcol, mirror=False)
    else:                  # dunkler Raum: nur ein Hauch Kantenlicht, damit die Formen lesbar bleiben – alles andere macht das RGB
        area('ceil', (0.15, 0.36, 1.45), 2.3, 13, (0.62, 0.74, 1.0), (0.15, -0.05, 0.1), sy=0.10, link=nowall)
        area('ceil2', (1.75, -0.45, 0.62), 0.07, 26, (0.62, 0.74, 1.0), (0.85, 0.05, 0.28), sy=1.3, link=nowall)
        area('room', (-1.55, -1.05, 1.25), 1.1, 4, (0.72, 0.80, 1.0), (0.05, 0.05, 0.12), sy=0.8, link=nowall, mirror=False)
    area('case_in_low', cw(0.06, -0.10, 0.223), 0.30, {'n': 0.8, 'c': 1.3, 'i': 0.3}[L_], (0.95, 0.97, 1.0), cw(0.06, 0.11, 0.223), sy=0.04, link=hw, mirror=False)
    return LIGHTS[k0:]
look_lights(LOOK)
cy = setup_render()
objs = [o for o in col.objects if o.type in ('MESH', 'CURVE', 'FONT') and not o.get('deco')]
KEYLED = [o for o in objs if o['dev'] == 'kb' and o.name.startswith('led_')]
LEG = [o for o in objs if o['dev'] == 'kb' and o.get('legend')]
MZ = [o for o in objs if o['dev'] == 'mm' and o.get('zone') is not None]
RING = [o for o in objs if o['dev'] == 'case' and o.get('fan') is not None]
SCR = [o for o in objs if o['dev'] == 'g9' and o.get('screen')]
def em_mat(name, c, s, base=(0.3, 0.32, 0.34)):
    m = principled(name, base, 0.4, sss=0.4, trans=0.3); b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = s; return m
W1 = (1, 1, 1)
if PASS == 'photo':                            # Fotovergleich: Raumlicht an, Lüfter magenta, Tasten blau, Mauspad cyanblau, Rahmenlicht hinter dem Monitor violett–blau
    MG = (1.0, 0.015, 0.62)
    for o in RING: set_mat(o, em_mat(f"pr{o.get('gain', 1.0)}", MG, 9.0 * o.get('gain', 1.0)))
    _d = disc_emit(MG, 'pm', 4.5, 1.5)
    for o in objs:
        if re.match(r'fan\d_bl\d', o.name): set_mat(o, _d)
    for f in range(7): fan_lights(f, lambda t: MG, 3.0)
    for o in KEYLED: set_mat(o, emission('pk', (0.05, 0.12, 1.0), 500.0))
    for o in LEG: set_mat(o, em_mat('pl', (0.12, 0.25, 1.0), 5.0))
    for o in MZ: set_mat(o, em_mat('pz', (0.02, 0.35, 1.0), 4.0))
    for o in SCR: set_mat(o, emission('ps', srgb('#0a1a4a'), 0.8))
    gm = ROOT['g9'].matrix_world
    for k_, c_ in enumerate(((0.45, 0.1, 1.0), (0.25, 0.35, 1.0), (0.2, 0.5, 1.0))):
        ld = bpy.data.lights.new(f'ps{k_}', 'AREA'); ld.shape = 'RECTANGLE'; ld.size = 0.33; ld.size_y = 0.01; ld.energy = 2.2; ld.color = c_; lo = bpy.data.objects.new(f'ps{k_}', ld); col.objects.link(lo); lo.matrix_world = gm @ __import__('mathutils').Matrix.Translation((-0.33 + 0.33 * k_, 0.03, 0.45 + LIFT)) @ __import__('mathutils').Euler((math.pi / 2, 0, 0)).to_matrix().to_4x4(); lo.visible_camera = False
    sc.view_settings.look = 'None'; sc.view_settings.exposure = float(arg('--ev', 0.0)); save('PNG'); raise SystemExit(0)
# Abschnitte der Streifen hinter dem Monitor (Kante, von, bis) – gleiche Reihenfolge wie im Manifest (s0 …)
STRIP_SEGS = [('top', 0, 1 / 3), ('top', 1 / 3, 2 / 3), ('top', 2 / 3, 1), ('bottom', 0, 1 / 3), ('bottom', 1 / 3, 2 / 3), ('bottom', 2 / 3, 1)]
if PASS not in ('preview', 'base', 'neutral', 'base_n', 'base_c', 'base_i'):          # feste GPU-Beleuchtung nur im Grundbild, nicht in den Lichtpässen
    _blk = principled('blk_fixed', (0, 0, 0), 1.0)
    for o in objs:
        if o.get('fixedled'): set_mat(o, _blk)
if PASS == 'preview':
    for f in range(7): fan_lights(f, lambda t: colorsys.hsv_to_rgb((f / 6) % 1, 0.92, 1), 2.2)
    for o in KEYLED: k = o['key'] / 110; set_mat(o, emission(f'p{o.name}', colorsys.hsv_to_rgb(k * 0.85, 0.95, 1), 700.0))
    for o in LEG: k = o['key'] / 110; set_mat(o, em_mat(f'pl{o.name}', colorsys.hsv_to_rgb(k * 0.85, 0.95, 1), 9.0))
    for o in MZ: set_mat(o, em_mat(f'pm{o.name}', [(0, 0.9, 1), (0.55, 0.25, 1), (1, 0.25, 0.6)][o['zone']], 9.0))
    for o in RING: set_mat(o, em_mat(f'pr{o.name}', colorsys.hsv_to_rgb((o['fan'] / 6 + o['seg'] / 48) % 1, 0.9, 1), 12.0))
    for o in objs:
        m_ = re.match(r'fan(\d)_bl\d', o.name)
        if m_: set_mat(o, disc_emit(colorsys.hsv_to_rgb((int(m_.group(1)) / 6) % 1, 0.92, 1), f'pb{m_.group(1)}'))
    for o in SCR: set_mat(o, emission('ps', srgb('#0a1a2a'), 1.0))
    save('PNG')
elif PASS in ('base', 'neutral', 'base_n', 'base_c', 'base_i'):
    save('PNG' if PASS == 'neutral' else 'OPEN_EXR')
elif PASS == 'kb':
    lights_off()
    for o in KEYLED: set_mat(o, emission('kw', W1, 700.0))
    for o in LEG: set_mat(o, em_mat('lw', W1, 9.0))
    save('OPEN_EXR')
elif PASS in ('mz0', 'mz1', 'mz2'):
    lights_off(); z = int(PASS[2])
    for o in MZ:
        if o['zone'] == z: set_mat(o, em_mat('mw', W1, 9.0 if z < 2 else 7.0))
    save('OPEN_EXR')
elif PASS.startswith('f') and PASS[1:].isdigit():
    lights_off(); f = int(PASS[1:]); mm = {}
    for o in RING:
        if o['fan'] == f: g = o.get('gain', 1.0); set_mat(o, mm.setdefault(g, em_mat(f'fw{g}', W1, 12.0 * g)))
    fan_lights(f, None, 2.4)
    _bl = disc_emit(W1, 'wbl')                     # Lüfterblätter leuchten wie in der Gehäuseansicht mit
    for o in objs:
        if o.name.startswith(f'fan{f}_bl'): set_mat(o, _bl)
    save('OPEN_EXR')
elif PASS.startswith('s') and PASS[1:].isdigit():
    # LED-Leisten auf der Monitorrückseite (oben und unten, je 1 m): Abschnitt als Leuchtlinie; Wand, Tisch und Monitor werfen das Licht natürlich zurück
    lights_off(); k = int(PASS[1:]); edge, a, b = STRIP_SEGS[k]
    gm = ROOT['g9'].matrix_world
    def back_y(x): return 0.019 - 0.31 * x * x + 0.006          # gekrümmte Rückwand (1000R) + Abstand
    X0, X1 = -0.50, 0.50; Z = (0.447 if edge == 'top' else 0.152) + LIFT
    cu = bpy.data.curves.new('strip', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.004; cu.bevel_resolution = 2
    sp = cu.splines.new('POLY'); N = 24; sp.points.add(N - 1)
    for i in range(N):
        x = X0 + (X1 - X0) * (a + (b - a) * i / (N - 1)); p = gm @ Vector((x, back_y(x), Z)); sp.points[i].co = (p.x, p.y, p.z, 1)
    so = bpy.data.objects.new('strip', cu); col.objects.link(so); so.data.materials.append(emission('stripw', W1, 60.0))
    save('OPEN_EXR')
elif PASS == 'id':
    # R/G: Lichtidentität (1/2k+1 Taste, 10+f/Segment+1 Lüfterring); B: Gerät (1 Tastatur, 2 Mauspad, 3 Gehäuse, 4 Monitor, 5 Bildschirm)
    raw_pass(cy)
    for o in objs:
        dev = o['dev']; kid = o.get('key')
        if kid is None and o.parent is not None and dev == 'kb': kid = o.parent.get('key')
        r = g = 0
        if dev == 'kb' and kid is not None and not o.name.startswith('sw_'): r, g = 1, kid * 2 + 1
        if dev == 'case' and o.get('fan') is not None: r, g = 10 + o['fan'], o['seg'] + 1
        b = 5 if o.get('screen') else DEVCODE[dev]
        set_mat(o, emission(f'id{o.name}', (r / 255, g / 255, b / 255), 1.0))
    for o in objs:
        if o.name.startswith(('glass_side', 'glass_front')) or o.name.startswith(('sw_', 'st_')): o.hide_render = True
    for o in list(col.objects):                    # Lüfterscheibe mit Winkel-ID (weicher Farbverlauf)
        if o.get('iddisc') is not None: disc_id(o, int(o['iddisc']), DEVCODE['case'])
        elif re.match(r'fan\d_bl\d', o.name): o.hide_render = True
    # Pumpendisplay im Gesamtbild (für die Live-Anzeige der echten Werte), Achsen im gedrehten Gehäuse
    _pd = bpy.data.objects.get('pump_display')
    if _pd is not None:
        import json
        from bpy_extras.object_utils import world_to_camera_view
        bpy.context.view_layer.update(); _sc = bpy.context.scene; _cam = _sc.camera; _W, _H = _sc.render.resolution_x, _sc.render.resolution_y
        _m = _pd.matrix_world.to_3x3().normalized(); _c = _pd.matrix_world.translation + ROOT['case'].matrix_world.to_3x3() @ Vector((0, -0.0007, 0)); _r = 0.0286
        _ux = ROOT['case'].matrix_world.to_3x3() @ Vector((_r, 0, 0)); _vz = Vector((0, 0, _r))
        def _px(v): q = world_to_camera_view(_sc, _cam, v); return [round(q.x * _W, 2), round((1 - q.y) * _H, 2)]
        json.dump({'c': _px(_c), 'u': _px(_c + _ux), 'v': _px(_c + _vz)}, open(os.path.join(os.path.dirname(os.path.abspath(OUT)), 'display.json'), 'w'))
    save('PNG')
elif PASS == 'uv':
    raw_pass(cy); blk = emission('blk', (0, 0, 0), 0.0)
    for o in objs:
        if o.get('screen'):
            m = bpy.data.materials.new('uvm'); m.use_nodes = True; nt = m.node_tree
            for n in list(nt.nodes): nt.nodes.remove(n)
            out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); tc = nt.nodes.new('ShaderNodeTexCoord')
            sep = nt.nodes.new('ShaderNodeSeparateXYZ'); cmb = nt.nodes.new('ShaderNodeCombineXYZ'); cmb.inputs['Z'].default_value = 1.0
            nt.links.new(tc.outputs['UV'], sep.inputs[0]); nt.links.new(sep.outputs['X'], cmb.inputs['X']); nt.links.new(sep.outputs['Y'], cmb.inputs['Y'])
            nt.links.new(cmb.outputs[0], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs[0]); set_mat(o, m)
        else: set_mat(o, blk)
    save('PNG16')
elif PASS == 'gltf':
    # Echtzeit-Modell des Arbeitsplatzes (ohne Gehäuse – das kommt als eigenes, identisches Modell): dieselben Geräte-Modelle
    # wie in den Foto-Ansichten (G9, MM700, Tastatur, Tisch, Wand), zusammengefasst je Material; Tasten-LEDs mit _KEY (Index+1),
    # Mauspad-Zonen mit _MZ (Zone+1), Bildschirm mit UV. Materialbeschreibung wie beim Gehäuse (desk.json).
    import json, bmesh as _bm
    def mat_desc(m):
        if not m or not m.use_nodes: return {'kind': 'plain', 'color': [0.5, 0.5, 0.5], 'rough': 0.5, 'metal': 0.0}
        nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
        if b is None:
            e = next((n for n in nt.nodes if n.type == 'EMISSION'), None)
            return {'kind': 'emit', 'color': list(e.inputs['Color'].default_value)[:3], 'strength': e.inputs['Strength'].default_value} if e else {'kind': 'plain', 'color': [0, 0, 0], 'rough': 1, 'metal': 0}
        g = lambda k: b.inputs[k].default_value
        col_ = list(g('Base Color'))[:3]
        mx = next((n for n in nt.nodes if n.type == 'MIX' and getattr(n, 'data_type', '') == 'RGBA'), None)
        if mx is not None: col_ = list(mx.inputs[7].default_value)[:3]
        d = {'kind': 'plain', 'color': col_, 'rough': g('Roughness'), 'metal': g('Metallic'), 'spec': g('Specular IOR Level'), 'coat': g('Coat Weight'), 'trans': g('Transmission Weight'),
             'ior': g('IOR'), 'sss': g('Subsurface Weight'), 'sheen': g('Sheen Weight'), 'aniso': g('Anisotropic'), 'emit': list(g('Emission Color'))[:3], 'emitStrength': g('Emission Strength')}
        if m.get('rk'): d.update(json.loads(m['rk']))
        return d
    dg = bpy.context.evaluated_depsgraph_get(); buckets = {}; mats = {}
    keyset = {o.name for o in KEYLED} | {o.name for o in LEG}; mzset = {o.name for o in MZ}; scrset = {o.name for o in SCR}
    for o in list(col.objects):
        if o.type not in ('MESH', 'CURVE', 'FONT') or o.get('deco') or o.hide_render or o.get('dev') == 'case': continue
        if o.name.startswith(('sw_', 'st_', 'glass_side', 'glass_front')): continue
        ev = o.evaluated_get(dg)
        try: me = bpy.data.meshes.new_from_object(ev, depsgraph=dg)
        except Exception: continue
        if not len(me.vertices): continue
        me.transform(o.matrix_world)
        m0 = o.active_material
        if o.name in keyset: kind, mn = 'key', 'kb_led'; val = (o.get('key') if o.get('key') is not None else (o.parent.get('key') if o.parent else 0)) + 1
        elif o.name in mzset: kind, mn = 'mz', 'mz_led'; val = o['zone'] + 1
        elif o.name in scrset: kind, mn = 'screen', 'screen'; val = 0
        else: kind, mn = 'static', (m0.name if m0 else 'none'); val = 0
        if kind == 'static' and m0: mats[mn] = mat_desc(m0)
        if kind in ('key', 'mz'):
            a = me.attributes.new('_LED', 'FLOAT', 'POINT'); a.data.foreach_set('value', [float(val)] * len(me.vertices))
        buckets.setdefault((mn, kind, o.get('dev') or 'desk', 'pad' if o.name.startswith(('mouse', 'rest', 'palm')) else ''), []).append(me)
    out = []
    for i, ((mn, kind, dv, grp), mes) in enumerate(buckets.items()):
        bm = _bm.new()
        for me in mes: bm.from_mesh(me)
        nm = bpy.data.meshes.new(f'd{i}'); bm.to_mesh(nm); bm.free()
        ob = bpy.data.objects.new(f'{dv}.{mn}.{kind}.{i}', nm); col.objects.link(ob); ob['mat'] = mn; ob['kind'] = kind; ob['dev'] = dv; ob['grp'] = grp; out.append(ob)
    # Raumlicht und Schein der LED-Leisten vorberechnen (Schatten, Rückstrahlung): _IRR = Raum, _IRA/_IRB = sechs Leistenabschnitte
    import numpy as np
    for o in col.objects:
        if o not in out and o.type in ('MESH', 'CURVE', 'FONT') and (o.get('dev') != 'case' or o.name.startswith(('glass_', 'side_mesh', 'mesh'))): o.hide_render = True
    for o in out:
        if o['kind'] != 'static' or o['mat'] not in ('wall', 'desk', 'alu', 'cloth'): continue
        bm = _bm.new(); bm.from_mesh(o.data)
        if o['mat'] == 'wall':
            _bm.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y > -0.9], context='FACES')
        lim = 0.035
        for _ in range(9):
            long_ = [e for e in bm.edges if e.calc_length() > lim]
            if not long_: break
            _bm.ops.subdivide_edges(bm, edges=long_, cuts=1, use_grid_fill=True)
        bm.to_mesh(o.data); bm.free()
    white = principled('bake_white', (0.8, 0.8, 0.8), 1.0); sc.cycles.samples = 72; sc.cycles.use_denoising = False
    rb = sc.render.bake; rb.use_pass_direct = True; rb.use_pass_indirect = True; rb.use_pass_color = False; rb.target = 'VERTEX_COLORS'
    gm = ROOT['g9'].matrix_world; ST = []
    for k_ in range(6):
        ld = bpy.data.lights.new(f'st{k_}', 'AREA'); ld.shape = 'RECTANGLE'; ld.size = 0.33; ld.size_y = 0.012; ld.energy = 1.0; lo = bpy.data.objects.new(f'st{k_}', ld); col.objects.link(lo); ST.append(lo); x_ = -0.333 + 0.333 * (k_ % 3)
        lo.matrix_world = gm @ __import__('mathutils').Matrix.Translation((x_, 0.031 - 0.31 * x_ * x_, (0.447 if k_ < 3 else 0.152) + LIFT)) @ __import__('mathutils').Euler((math.pi / 2, 0, 0)).to_matrix().to_4x4()
    for o in out:                                 # Rückstrahlung mit der echten Helligkeit des Materials (weiß würde Wand und Raum zu stark aufhellen)
        c_ = mats.get(o['mat'], {}).get('color') or [0.3] * 3; a_ = min(0.6, max(0.03, 0.2126 * c_[0] + 0.7152 * c_[1] + 0.0722 * c_[2]))
        o.data.materials.clear(); o.data.materials.append(principled(f"bake_{o['mat']}", (a_, a_, a_), 1.0))
    def bake(on):
        for l in LIGHTS: l.hide_render = l not in on
        for l in ST: l.hide_render = l not in on
        for o in out: ca = o.data.color_attributes.new('bake', 'FLOAT_COLOR', 'POINT'); o.data.color_attributes.active_color = ca
        bpy.ops.object.select_all(action='DESELECT')
        for o in out: o.select_set(True)
        bpy.context.view_layer.objects.active = out[0]; bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='VERTEX_COLORS'); res = []
        for o in out:
            ca = o.data.color_attributes['bake']; v = np.zeros(len(ca.data) * 4, np.float32); ca.data.foreach_get('color', v); res.append(v.reshape(-1, 4)[:, :3]); o.data.color_attributes.remove(ca)
        return res
    for o in out:
        if o['mat'] in ('leg', 'wood'): noscr.objects.link(o); continue
        (wcol if o['mat'] == 'wall' else nowall).objects.link(o); noscr.objects.link(o); (nowallscr.objects.link(o) if o['mat'] != 'wall' else None)
    lum_ = np.array([0.2126, 0.7152, 0.0722], np.float32); rl_ = []; LTINT = []
    for L_ in 'nci':                              # je Lichtset die Helligkeit (r = Natural, g = Cinematic, b = Immersive); die Lichtfarbe kommt als Mittelwert dazu
        ls_ = [l for l in LIGHTS] if L_ == LOOK else look_lights(L_)
        ls_ = [l for l in ls_ if not l.name.startswith('case_in_low')]
        res_ = bake(ls_); rl_.append([v @ lum_ for v in res_]); m_ = np.concatenate(res_).mean(axis=0); LTINT.append([float(x) for x in m_ / max(1e-6, float(m_ @ lum_))])
    room_ = [np.stack([rl_[q][n_] for q in range(3)], axis=1) for n_ in range(len(out))]
    from mathutils.kdtree import KDTree
    def smooth_(o, arrs, k=14):                   # Abtastrauschen auf den großen Flächen glätten
        co = np.zeros(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', co); co = co.reshape(-1, 3); kd = KDTree(len(co))
        for i, c in enumerate(co): kd.insert(c, i)
        kd.balance(); idx = np.array([[q[1] for q in kd.find_n(c, k)] for c in co]); return [a[idx].mean(axis=1) for a in arrs]
    st_ = [bake([l]) for l in ST]
    for n_, o in enumerate(out):
        if o['mat'] in ('wall', 'desk'):
            res_ = smooth_(o, [room_[n_]] + [s_[n_] for s_ in st_]); room_[n_] = res_[0]
            for q_ in range(6): st_[q_][n_] = res_[1 + q_]
    for n_, o in enumerate(out):
        o.data.materials.clear()
        if o['kind'] != 'static': continue
        for name, a in (('_IRR', room_[n_]), ('_IRA', np.stack([st_[q][n_].mean(axis=1) for q in range(3)], axis=1)), ('_IRB', np.stack([st_[q][n_].mean(axis=1) for q in range(3, 6)], axis=1))):
            at_ = o.data.attributes.new(name, 'FLOAT_VECTOR', 'POINT'); at_.data.foreach_set('vector', np.asarray(a, np.float32).ravel())
    print('BAKE ok', {o['mat']: float(room_[n_].mean()) for n_, o in enumerate(out) if o['mat'] in ('wall', 'desk')}, flush=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in out: o.select_set(True)
    bpy.context.view_layer.objects.active = out[0]
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_extras=True, export_apply=False, export_materials='NONE',
                              export_attributes=True, export_normals=True, export_texcoords=True, export_cameras=False, export_lights=False, export_yup=False)
    json.dump({'materials': mats, 'model': 'desk-1.46', 'roomTint': LTINT, 'lift': LIFT, 'place': {k: [list(v[0]), v[1]] for k, v in PLACE.items()}}, open(OUT.replace('.glb', '.json'), 'w'))
    print('OK gltf', OUT, len(out), 'Teile', sum(len(o.data.vertices) for o in out), 'Vertices', flush=True)
