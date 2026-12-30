"""Corsair MM700 RGB Extended als Produktmodell (Cinematic Black). Aufruf wie kb_proto.py.
Pässe: preview, base (Zonen aus), z0/z1/z2 (nur Zone Links/Rechts/Logo leuchtet weiß), id (Zonen-/Gerätemaske)
Die Logo-Zone ist als abstraktes Leuchtemblem dargestellt (kein Herstellerlogo)."""
import math
from studio import *

MW, MD, MH = 0.930, 0.400, 0.004
M = {
    'cloth': noise_rough(principled('cloth', srgb('#0a0b0c'), 0.9, spec=0.2, sheen=0.22), 1800, 0.84, 0.97, bump=0.25, dist=0.00015),
    'rubber': principled('rubber', srgb('#08080a'), 0.7),
    'rim': principled('rim', srgb('#b9bec6'), 0.35, sss=0.6, trans=0.35),
    'hub': noise_rough(principled('hub', srgb('#141518'), 0.45, spec=0.5, coat=0.2), 1200, 0.38, 0.5),
    'port': principled('port', srgb('#020203'), 0.6),
    'tongue': principled('tongue', srgb('#1f3b8a'), 0.5),
    'cable': principled('cable', srgb('#060607'), 0.8, spec=0.2),
    'emblem': principled('emblem', srgb('#9aa0a8'), 0.3, sss=0.5, trans=0.3),
}
# Unterseite + Stoffoberfläche
loft('mat_base', [(rrect_ring(MW, MD, 0.012), 0.0, 0, 0), (rrect_ring(MW, MD, 0.012), 0.0022, 0, 0)], M['rubber'])
top = loft('mat_top', [(rrect_ring(MW - 0.006, MD - 0.006, 0.009), 0.0021, 0, 0), (rrect_ring(MW - 0.0075, MD - 0.0075, 0.0085), MH - 0.0003, 0, 0), (rrect_ring(MW - 0.0085, MD - 0.0085, 0.008), MH, 0, 0)], M['cloth'])
top['body'] = 1
# Lichtleiter am Rand: zwei Hälften (Zone Links / Zone Rechts), weich gerundet
per = rrect_ring(MW - 0.0035, MD - 0.0035, 0.0105, 10)
def rim(name, pts, zone):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0021; cu.bevel_resolution = 6; cu.use_fill_caps = True
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for p, (x, y) in zip(sp.points, pts): p.co = (x, y, 0.0024, 1)
    o = obj(name, cu); o.data.materials.append(M['rim']); o['zone'] = zone; return o
# Umlauf ab der Mitte vorne: rechte Hälfte = x ≥ 0
idx = sorted(range(len(per)), key=lambda i: math.atan2(per[i][1], per[i][0]))
right = [p for p in per if p[0] >= 0]; left = [p for p in per if p[0] < 0]
def order(pts, clockwise):
    pts = sorted(pts, key=lambda p: math.atan2(p[1], p[0]) % (2 * math.pi)); 
    return pts
ang = lambda p: math.atan2(p[1], p[0])
r_pts = sorted(right, key=lambda p: ang(p)); l_pts = sorted(left, key=lambda p: ang(p) % (2 * math.pi))
gap = 0.004
r_pts = [(0.0 + gap, -(MD - 0.0035) / 2)] + r_pts + [(0.0 + gap, (MD - 0.0035) / 2)]
l_pts = [(0.0 - gap, (MD - 0.0035) / 2)] + l_pts + [(0.0 - gap, -(MD - 0.0035) / 2)]
RIMS = [rim('rim_l', l_pts, 0), rim('rim_r', r_pts, 1)]
# Hub hinten rechts: abgerundetes Modul mit zwei USB-A-Buchsen nach hinten, Leuchtemblem (Zone Logo)
HX, HY = MW / 2 - 0.075, MD / 2 - 0.006
hub = loft('hub', [(rrect_ring(0.112, 0.036, 0.008), 0.0, HX, HY), (rrect_ring(0.112, 0.036, 0.008), 0.0085, HX, HY), (rrect_ring(0.106, 0.031, 0.0065), 0.0106, HX, HY + 0.0005)], M['hub'])
hub['body'] = 1
for k in range(2):
    px = HX - 0.012 + k * 0.024
    loft(f'port{k}', [(rrect_ring(0.0135, 0.006, 0.0006), 0.0022, px, HY + 0.0178), (rrect_ring(0.0135, 0.006, 0.0006), 0.0082, px, HY + 0.0178)], M['port'])
    loft(f'tongue{k}', [(rrect_ring(0.011, 0.0018, 0.0003), 0.0045, px, HY + 0.0182), (rrect_ring(0.011, 0.0018, 0.0003), 0.0056, px, HY + 0.0182)], M['tongue'])
# Emblem: schmaler Leuchtring mit Mittelpunkt (abstrakt)
def ring(name, r_out, r_in, z, cx, cy, mat, n=64):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    a = [bm.verts.new((cx + math.cos(t) * r_out, cy + math.sin(t) * r_out, z)) for t in (2 * math.pi * i / n for i in range(n))]
    b = [bm.verts.new((cx + math.cos(t) * r_in, cy + math.sin(t) * r_in, z)) for t in (2 * math.pi * i / n for i in range(n))]
    for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat); return o
EM = [ring('emb_ring', 0.0072, 0.0058, 0.01065, HX + 0.036, HY + 0.0005, M['emblem']), ring('emb_dot', 0.0022, 0.0, 0.01065, HX + 0.036, HY + 0.0005, M['emblem'])]
for e in EM: e['zone'] = 2
# Kabel vom Hub nach hinten (kurz, verschwindet im Dunkel)
cu = bpy.data.curves.new('cable', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0019; cu.bevel_resolution = 5
sp = cu.splines.new('BEZIER'); sp.bezier_points.add(2)
for bp, p in zip(sp.bezier_points, ((HX + 0.045, HY + 0.018, 0.005), (HX + 0.05, HY + 0.07, 0.0022), (HX + 0.07, HY + 0.24, 0.0019))):
    bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
obj('cable', cu).data.materials.append(M['cable'])

save_model()
floor('#040405', 0.16)
if SHOT == 'cinematic':
    camera(40, (-0.70, -1.22, 0.70), (0.03, 0.03, 0.0), fstop=11, focus=(-0.08, -0.06, 0.0))
else:
    camera(50, (0.0, -0.02, 1.40), (0.0, 0.0, 0.0))
hw = hw_collection()
area('top', (0.05, 0.25, 1.1), 1.6, 9, (0.93, 0.96, 1.0), (0, 0, 0), sy=0.4, link=hw)
area('strip', (-0.95, -0.45, 0.35), 0.04, 30, (0.95, 0.97, 1.0), (0, 0, 0.01), sy=1.4, link=hw)
area('rim_cyan', (-1.0, 0.8, 0.3), 0.6, 14, (0.55, 0.85, 1.0), (0, 0, 0.01), link=hw)
area('rim_violet', (1.0, 0.8, 0.3), 0.6, 14, (0.75, 0.65, 1.0), (0, 0, 0.01), link=hw)
area('front', (0.1, -1.4, 0.4), 1.0, 2.0, (0.85, 0.9, 1.0), (0, 0, 0.01), link=hw)
cy = setup_render()

ZONES = [RIMS[0], RIMS[1]] + EM
ZSTR = {0: 9.0, 1: 9.0, 2: 7.0}
def zone_mat(z, c, k):
    m = principled(f'z{z}_{k}', srgb('#b9bec6'), 0.35, sss=0.6, trans=0.35); b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = ZSTR[z]; return m
PAL = {0: (0.0, 0.9, 1.0), 1: (0.55, 0.25, 1.0), 2: (1.0, 0.25, 0.6)}
if PASS == 'preview':
    for o in ZONES: set_mat(o, zone_mat(o['zone'], PAL[o['zone']], o.name))
    save('PNG')
elif PASS == 'base':
    save('OPEN_EXR')
elif PASS in ('z0', 'z1', 'z2'):
    zi = int(PASS[1]); lights_off()
    for o in ZONES:
        if o['zone'] == zi: set_mat(o, zone_mat(zi, (1, 1, 1), o.name))
    save('OPEN_EXR')
elif PASS == 'id':
    raw_pass(cy); blk = emission('blk', (0, 0, 0), 0.0)
    for o in col.objects:
        if o.type not in ('MESH', 'CURVE') or o.get('deco'): continue
        z = o.get('zone'); body = o.get('body')
        set_mat(o, emission(f'id_{o.name}', ((1 if body else 0) / 255, (z + 1 if z is not None else 0) / 255, 1.0), 1.0))
    save('PNG')
