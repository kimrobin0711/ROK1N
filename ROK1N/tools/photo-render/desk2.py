"""Cinematic Desk 2.0: Gesamtansicht aus den Einzelmodellen (G9, MM700, Alloy Origins, Gehäuse) auf schwarzer Bühne.
Pässe: preview, base, kb (Tasten-LEDs + Legenden weiß), mz0..mz2 (Mauspad-Zonen), f0..f5 (Gehäuselüfter), id, uv (Bildschirm, 16 Bit)."""
import math, colorsys
from studio import *

PLACE = {   # Lage auf dem Tisch (m): Monitor hinten, Mauspad vorne, Tastatur auf dem Mauspad, Gehäuse rechts (Glas zum Betrachter, Front rechts)
    'g9': ((-0.12, 0.34, 0.0), 0.0), 'mm': ((-0.12, -0.10, 0.0), 0.0), 'kb': ((-0.29, -0.12, 0.004), 0.0), 'case': ((0.84, 0.22, 0.0), -0.52)}
DEVCODE = {'kb': 1, 'mm': 2, 'case': 3, 'g9': 4}
ROOT = {}
for key, (loc, rz) in PLACE.items():
    p = arg('--caseblend', '') if key == 'case' and arg('--caseblend', '') else os.path.join(HERE, 'blend', f'{key}.blend')   # eigenes Gehäusemodell (lokales Rendern)
    with bpy.data.libraries.load(p, link=False) as (src, dst): dst.objects = list(src.objects)
    root = bpy.data.objects.new(f'root_{key}', None); col.objects.link(root); root.location = loc; root.rotation_euler = (0, 0, rz); ROOT[key] = root
    for o in dst.objects:
        if o is None: continue
        col.objects.link(o); o['dev'] = key
        if o.parent is None: o.parent = root
floor('#040405', 0.3)
# Stoff des Mauspads in der Gesamtansicht dunkler und matter (wirkte unter dem großen Oberlicht grau)
for m in bpy.data.materials:
    if m.name.startswith('cloth'):
        b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*srgb('#050506'), 1); b.inputs['Sheen Weight'].default_value = 0.04
        b.inputs['Specular IOR Level'].default_value = 0.08
        for n in m.node_tree.nodes:
            if n.type == 'MAP_RANGE': n.inputs['To Min'].default_value = 0.95; n.inputs['To Max'].default_value = 1.0
if SHOT == 'top':
    camera(30, (0.18, -0.25, 2.6), (0.18, 0.05, 0.0))
else:
    camera(34, (-0.46, -1.86, 0.86), (0.18, 0.10, 0.16), fstop=16, focus=(-0.1, -0.1, 0.05))
hw = hw_collection()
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
STRIP_SEGS = [('left', 0, 1), ('top', 0, 1 / 3), ('top', 1 / 3, 2 / 3), ('top', 2 / 3, 1), ('right', 0, 1), ('bottom', 0, 1)]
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
    # LED-Streifen hinter dem Monitor: Abschnitt als Leuchtlinie auf der Rückseite + Wand dahinter (nur in diesen Pässen,
    # im Grundbild bleibt der Hintergrund schwarz – das Licht addiert sich als Schein an Wand und Tisch)
    lights_off(); k = int(PASS[1:]); edge, a, b = STRIP_SEGS[k]
    gm = ROOT['g9'].matrix_world
    def back_y(x): return 0.019 - 0.31 * x * x + 0.008          # gekrümmte Rückwand (1000R) + Abstand
    X0, X1, ZT, ZB = -0.555, 0.555, 0.44, 0.165
    def pt(e, u):                                                 # u entlang der Kante: oben/unten links→rechts, seitlich oben→unten
        if e == 'top': x, z = X0 + (X1 - X0) * u, ZT
        elif e == 'bottom': x, z = X0 + (X1 - X0) * u, ZB
        elif e == 'left': x, z = X0, ZT + (ZB - ZT) * u
        else: x, z = X1, ZT + (ZB - ZT) * u
        return gm @ Vector((x, back_y(x), z))
    cu = bpy.data.curves.new('strip', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0045; cu.bevel_resolution = 2
    sp = cu.splines.new('POLY'); N = 24; sp.points.add(N - 1)
    for i in range(N):
        p = pt(edge, a + (b - a) * i / (N - 1)); sp.points[i].co = (p.x, p.y, p.z, 1)
    so = bpy.data.objects.new('strip', cu); col.objects.link(so); so.data.materials.append(emission('stripw', W1, 60.0))
    bpy.ops.mesh.primitive_plane_add(size=1); wall = bpy.context.active_object; wall.name = 'wall'
    if wall.users_collection and col not in wall.users_collection:
        for c0 in list(wall.users_collection): c0.objects.unlink(wall)
        col.objects.link(wall)
    wall.scale = (3.4, 1.6, 1); wall.rotation_euler = (math.pi / 2, 0, 0); wall.location = gm @ Vector((0, 0.30, 0.8))
    set_mat(wall, principled('wallm', srgb('#7a7c80'), 0.95))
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
