"""Cinematic Desk 2.0: Gesamtansicht aus den Einzelmodellen (G9, MM700, Alloy Origins, Gehäuse) auf schwarzer Bühne.
Pässe: preview, base, kb (Tasten-LEDs + Legenden weiß), mz0..mz2 (Mauspad-Zonen), f0..f5 (Gehäuselüfter), id, uv (Bildschirm, 16 Bit)."""
import math, colorsys
from studio import *

WALL_Y = 0.46          # Wand (m): Monitorrückseite Mitte ~10–16 cm davor (gekrümmt), Tisch steht an der Wand
DESK = (-0.84, 0.96, WALL_Y - 0.80, WALL_Y)   # 180 × 80 cm
PLACE = {   # Lage auf dem Tisch (m) nach Referenzfotos: Monitor hinten mittig-links, Mauspad vorne, Tastatur + Handballenauflage, Maus rechts, Gehäuse rechts
    'g9': ((-0.18, 0.28, 0.0), 0.0), 'mm': ((-0.10, -0.11, 0.0), 0.0), 'kb': ((-0.22, -0.065, 0.004), 0.0), 'case': ((0.68, 0.24, 0.0), -0.30)}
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
# Stoff des Mauspads in der Gesamtansicht dunkler und matter (wirkte unter dem großen Oberlicht grau)
for m in bpy.data.materials:
    if m.name.startswith('cloth'):
        b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*srgb('#050506'), 1); b.inputs['Sheen Weight'].default_value = 0.04
        b.inputs['Specular IOR Level'].default_value = 0.08
        for n in m.node_tree.nodes:
            if n.type == 'MAP_RANGE': n.inputs['To Min'].default_value = 0.95; n.inputs['To Max'].default_value = 1.0

def env(o): o['dev'] = 'env'; return o
def child(o, key): o['dev'] = key; o.parent = ROOT[key]; return o
# --- Schreibtisch: rechteckig, mattschwarz, 25 mm Platte, feine Struktur ---
m_desk = noise_rough(principled('desk', srgb('#070708'), 0.62, spec=0.32), 1400, 0.55, 0.75, bump=0.06, dist=0.0002)
env(box('desk', (DESK[1] - DESK[0], DESK[3] - DESK[2], 0.025), ((DESK[0] + DESK[1]) / 2, (DESK[2] + DESK[3]) / 2, -0.0125), m_desk, bevel=0.0015))
m_leg = principled('leg', srgb('#c9cbcd'), 0.4, metal=0.6)
for lx in (DESK[0] + 0.06, DESK[1] - 0.06):
    env(box(f'leg{lx:.2f}', (0.06, 0.06, 0.72), (lx, DESK[2] + 0.08, -0.385), m_leg, bevel=0.003))
# --- Boden weit unten (dunkel), damit unter der Tischkante kein Loch entsteht ---
env(box('floor_low', (8, 8, 0.01), (0, 0, -0.75), principled('floor_low', srgb('#060607'), 0.8)))
# --- G9: flache, leicht trapezförmige Bodenplatte aus Aluminium (Referenzfoto) ---
m_alu = principled('alu', srgb('#c3c7cc'), 0.30, metal=1.0, aniso=0.35)
plate_pts = [(-0.15, -0.13), (0.15, -0.13), (0.15, 0.03), (0.07, 0.12), (-0.07, 0.12), (-0.15, 0.03)]
me = bpy.data.meshes.new('plate'); bm = bmesh.new()
bot = [bm.verts.new((x, y, 0.0)) for x, y in plate_pts]; top = [bm.verts.new((x, y, 0.011)) for x, y in plate_pts]; n = len(plate_pts)
for i in range(n): bm.faces.new((bot[i], bot[(i + 1) % n], top[(i + 1) % n], top[i]))
bm.faces.new(list(reversed(bot))); bm.faces.new(top); bm.normal_update(); bm.to_mesh(me); bm.free()
plate = child(obj('plate', me), 'g9'); plate.data.materials.append(m_alu)
bv = plate.modifiers.new('bv', 'BEVEL'); bv.width = 0.004; bv.segments = 4; bv.limit_method = 'ANGLE'
for p in plate.data.polygons: p.use_smooth = True
# --- Webcam mittig auf der Oberkante ---
m_cam = noise_rough(principled('cam', srgb('#111214'), 0.45, spec=0.5), 600, 0.35, 0.55)
child(box('webcam', (0.094, 0.028, 0.030), (0.0, 0.006, 0.475 + 0.017), m_cam, bevel=0.008, seg=5), 'g9')
child(box('webcam_clip', (0.05, 0.05, 0.006), (0.0, 0.02, 0.477), m_cam, bevel=0.002), 'g9')
child(cyl('webcam_lens', 0.0085, 0.003, (0.0, -0.0085, 0.475 + 0.017), principled('lens', srgb('#050608'), 0.05, spec=1.0, coat=1.0), rot=(math.pi / 2, 0, 0), verts=32), 'g9')
# --- Handballenauflage (schwarz, Kunstleder) ---
m_rest = noise_rough(principled('rest', srgb('#0a0a0b'), 0.55, spec=0.35, sheen=0.1), 2200, 0.45, 0.65, bump=0.04, dist=0.0002)
rings = []
for k in range(9):
    t = k / 8; hz = 0.020 * math.sin(t * math.pi / 2) ** 0.6; sh = 1 - 0.18 * t ** 3
    rings.append((rrect_ring(0.44 * (1 - 0.02 * t ** 2), 0.085 * sh, 0.025), 0.004 + hz, -0.22, -0.18 + 0.004 * t))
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
    rings.append(([(x * (0.25 + 0.75 * f), y * (0.35 + 0.65 * f)) for x, y in mouse_ring(t)], z, 0.17 + 0.006 * t, -0.10 - 0.012 * t))
env(loft('mouse', rings, m_mouse))
env(cyl('mouse_wheel', 0.012, 0.007, (0.172, -0.072, 0.052), principled('wheel', srgb('#9aa0a6'), 0.28, metal=1.0), rot=(0, math.pi / 2, 0), verts=40))
env(cyl('mouse_thumbwheel', 0.009, 0.006, (0.127, -0.095, 0.032), principled('wheel2', srgb('#8a9096'), 0.3, metal=1.0), rot=(math.pi / 2, 0, 0.2), verts=32))

if SHOT == 'top':
    camera(30, (0.06, -0.10, 2.7), (0.06, 0.06, 0.0))
else:
    camera(27, (-0.30, -1.62, 0.74), (0.10, 0.14, 0.33), fstop=16, focus=(-0.1, -0.05, 0.10))
hw = hw_collection()
# --- Wand: dezente Raufaser, nicht im Studiolicht (sonst grau), nur ein schwacher Schimmer ---
m_wall = noise_rough(principled('wall', srgb('#7f8185'), 0.95, spec=0.2), 95, 0.9, 1.0, bump=0.55, dist=0.0015)
wall = env(box('wall', (6.0, 0.02, 3.2), (0.0, WALL_Y + 0.01, 0.6), m_wall))
wcol = bpy.data.collections.new('wallc'); wcol.objects.link(wall)
# Studiolicht: Key (groß, vorne links oben), Fill (rechts), Rim (hinten links/rechts), Kante oben, Innenlicht im Gehäuse
CX, CY = PLACE['case'][0][0], PLACE['case'][0][1]
bpy.context.view_layer.update()
def cw(x, y, z): return tuple(ROOT['case'].matrix_world @ Vector((x, y, z)))   # Gehäuse-Koordinaten → Welt
area('key', (-1.35, -1.3, 2.2), 2.4, 330, (1.0, 0.98, 0.96), (0.1, 0.1, 0.1), sy=1.6, link=hw)
area('fill', (1.75, -1.0, 1.35), 1.6, 75, (0.9, 0.94, 1.0), (0.3, 0.1, 0.15), sy=1.2, link=hw)
area('rim_l', (-1.5, 1.25, 0.8), 0.08, 120, (0.92, 0.96, 1.0), (0.0, 0.2, 0.2), sy=2.0, link=hw)
area('rim_r', (1.75, 1.35, 0.9), 0.08, 110, (0.92, 0.96, 1.0), (0.4, 0.2, 0.2), sy=2.0, link=hw)
area('kicker', (0.2, 0.95, 1.8), 0.08, 40, (0.95, 0.97, 1.0), (0.1, 0.3, 0.3), sy=1.6, link=hw, mirror=False)
area('case_key', (CX + 0.35, CY - 0.95, 1.55), 1.0, 70, (1.0, 0.98, 0.96), (CX, CY, 0.25), sy=0.8, link=hw)
area('case_in_top', cw(0.02, -0.085, 0.018 + 0.488 - 0.12), 0.26, 9.0, (0.95, 0.97, 1.0), cw(0.0, 0.11, 0.018 + 0.25), sy=0.05, link=hw, mirror=False)
area('case_in_low', cw(0.06, -0.10, 0.018 + 0.105 + 0.10), 0.30, 2.2, (0.95, 0.97, 1.0), cw(0.06, 0.11, 0.018 + 0.105 + 0.10), sy=0.04, link=hw, mirror=False)
area('wall_wash', (0.0, -0.6, 1.6), 3.0, 6, (0.92, 0.95, 1.0), (0.0, WALL_Y, 0.5), sy=1.0, link=wcol)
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
# Abschnitte der Streifen hinter dem Monitor (Kante, von, bis) – gleiche Reihenfolge wie im Manifest (s0 …)
STRIP_SEGS = [('top', 0, 1 / 3), ('top', 1 / 3, 2 / 3), ('top', 2 / 3, 1), ('bottom', 0, 1 / 3), ('bottom', 1 / 3, 2 / 3), ('bottom', 2 / 3, 1)]
if PASS not in ('preview', 'base', 'neutral'):          # feste GPU-Beleuchtung nur im Grundbild, nicht in den Lichtpässen
    _blk = principled('blk_fixed', (0, 0, 0), 1.0)
    for o in objs:
        if o.get('fixedled'): set_mat(o, _blk)
if PASS == 'preview':
    for o in KEYLED: k = o['key'] / 110; set_mat(o, emission(f'p{o.name}', colorsys.hsv_to_rgb(k * 0.85, 0.95, 1), 700.0))
    for o in LEG: k = o['key'] / 110; set_mat(o, em_mat(f'pl{o.name}', colorsys.hsv_to_rgb(k * 0.85, 0.95, 1), 9.0))
    for o in MZ: set_mat(o, em_mat(f'pm{o.name}', [(0, 0.9, 1), (0.55, 0.25, 1), (1, 0.25, 0.6)][o['zone']], 9.0))
    for o in RING: set_mat(o, em_mat(f'pr{o.name}', colorsys.hsv_to_rgb((o['fan'] / 6 + o['seg'] / 48) % 1, 0.9, 1), 12.0))
    for o in SCR: set_mat(o, emission('ps', srgb('#0a1a2a'), 1.0))
    save('PNG')
elif PASS in ('base', 'neutral'):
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
    save('OPEN_EXR')
elif PASS.startswith('s') and PASS[1:].isdigit():
    # LED-Leisten auf der Monitorrückseite (oben und unten, je 1 m): Abschnitt als Leuchtlinie; Wand, Tisch und Monitor werfen das Licht natürlich zurück
    lights_off(); k = int(PASS[1:]); edge, a, b = STRIP_SEGS[k]
    gm = ROOT['g9'].matrix_world
    def back_y(x): return 0.019 - 0.31 * x * x + 0.006          # gekrümmte Rückwand (1000R) + Abstand
    X0, X1 = -0.50, 0.50; Z = 0.447 if edge == 'top' else 0.152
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
