"""Samsung Odyssey OLED G9 (G93SD, 49″, 32:9, 1800R) als Produktmodell (Cinematic Black).
Pässe: preview, base, rear (nur rückseitige Beleuchtung, weiß), id (16 Bit: Bildschirm-UV + Masken). Ansichten: cinematic, back."""
import math
from studio import *

R = 1.8; SW, SH = 1.196, 0.337; BZ = 0.0065; Z0 = 0.125
M = {
    'screen': principled('screen', srgb('#020203'), 0.12, spec=0.35, coat=0.3),
    'bezel': principled('bezel', srgb('#060607'), 0.35, spec=0.4),
    'silver': noise_rough(principled('silver', srgb('#b8bcc2'), 0.3, metal=0.9), 1400, 0.26, 0.36, bump=0.02),
    'silver_dark': noise_rough(principled('silver_dark', srgb('#8e9297'), 0.34, metal=0.9), 1400, 0.3, 0.4),
    'vent': principled('vent', srgb('#0c0c0e'), 0.6),
    'ring': principled('ring', srgb('#c9ced6'), 0.3, sss=0.5, trans=0.4),
    'cable': principled('cable', srgb('#060607'), 0.8, spec=0.2),
}
def curved(name, w, h, d0, d1, zc, mat, nu=96, uv=False):
    """Gekrümmte Platte: Bogen um (0,-R); d0/d1 = Abstand hinter der Bildschirmfläche (vorne/hinten)."""
    me = bpy.data.meshes.new(name); bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap') if uv else None
    def P(s, z, d): a = s / R; return ((R + d) * math.sin(a), (R + d) * math.cos(a) - R, z)
    rows = []
    for d in (d0, d1):
        ring = []
        for i in range(nu + 1):
            s = (i / nu - 0.5) * w; ring.append((bm.verts.new(P(s, zc - h / 2, d)), bm.verts.new(P(s, zc + h / 2, d))))
        rows.append(ring)
    F, B = rows
    for i in range(nu):
        f = bm.faces.new((F[i][0], F[i + 1][0], F[i + 1][1], F[i][1]))   # Vorderseite (zum Betrachter)
        if uv:
            for lp, (u, v) in zip(f.loops, ((i / nu, 0), ((i + 1) / nu, 0), ((i + 1) / nu, 1), (i / nu, 1))): lp[uvl].uv = (u, v)
        if d1 != d0:
            bm.faces.new((B[i][1], B[i + 1][1], B[i + 1][0], B[i][0]))
            bm.faces.new((F[i][1], F[i + 1][1], B[i + 1][1], B[i][1])); bm.faces.new((B[i][0], B[i + 1][0], F[i + 1][0], F[i][0]))
    if d1 != d0:
        for i in (0, nu):
            q = (F[i][0], F[i][1], B[i][1], B[i][0]); bm.faces.new(q if i == 0 else tuple(reversed(q)))
    bm.normal_update(); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = True
    if d1 != d0:
        bv = o.modifiers.new('bevel', 'BEVEL'); bv.width = 0.0015; bv.segments = 3; bv.limit_method = 'ANGLE'
    return o
ZC = Z0 + SH / 2 + BZ
scr = curved('screen', SW, SH, -0.0004, -0.0004, ZC, M['screen'], uv=True); scr['screen'] = 1
curved('bezel', SW + 2 * BZ, SH + 2 * BZ + 0.003, 0.0, 0.0085, ZC - 0.0015, M['bezel'])
curved('back', SW - 0.012, SH - 0.010, 0.0085, 0.019, ZC, M['silver'])
# Rückseite wie beim G93SD (Produktfotos): flache, trapezförmige Erhebung im unteren Teil, folgt der Krümmung
def P3(s_, z, d): a = s_ / R; return ((R + d) * math.sin(a), (R + d) * math.cos(a) - R, z)
def trap_curved(name, wb, wt, z0, z1, d0, d1, mat, nu=64):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); grid = {}
    for j, (z, w) in enumerate(((z0, wb), (z1, wt))):
        for i in range(nu + 1):
            sx = (i / nu - 0.5) * w
            grid[(j, i, 0)] = bm.verts.new(P3(sx, z, d0)); grid[(j, i, 1)] = bm.verts.new(P3(sx, z, d1 if j == 1 or True else d1))
    for i in range(nu):
        bm.faces.new((grid[(0, i, 1)], grid[(0, i + 1, 1)], grid[(1, i + 1, 1)], grid[(1, i, 1)]))     # Rückfläche
        bm.faces.new((grid[(0, i, 0)], grid[(0, i + 1, 0)], grid[(0, i + 1, 1)], grid[(0, i, 1)]))     # unten
        bm.faces.new((grid[(1, i, 1)], grid[(1, i + 1, 1)], grid[(1, i + 1, 0)], grid[(1, i, 0)]))     # oben
    for i in (0, nu):
        q = (grid[(0, i, 0)], grid[(0, i, 1)], grid[(1, i, 1)], grid[(1, i, 0)]); bm.faces.new(q if i == nu else tuple(reversed(q)))
    bm.normal_update(); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = True
    bv = o.modifiers.new('bevel', 'BEVEL'); bv.width = 0.006; bv.segments = 4; bv.limit_method = 'ANGLE'
    return o
trap_curved('rear_panel', 1.0, 0.80, ZC - (SH - 0.010) / 2 + 0.004, ZC + 0.035, 0.0185, 0.034, M['silver'])
HB = loft('housing', [(rrect_ring(0.20, 0.030, 0.02), ZC - 0.09, 0, 0.040), (rrect_ring(0.20, 0.030, 0.02), ZC + 0.09, 0, 0.040)], M['silver'])   # Halterung hinter der Mitte
# runde Leuchtfläche auf der Rückseite (Blick von hinten), Ring um die Standfuß-Aufnahme
def ring_y(name, r_out, r_in, y, cx, cz, mat, n=96, w=0.0):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    a = [bm.verts.new((cx + math.cos(t) * r_out, y, cz + math.sin(t) * r_out)) for t in (2 * math.pi * i / n for i in range(n))]
    b = [bm.verts.new((cx + math.cos(t) * r_in, y, cz + math.sin(t) * r_in)) for t in (2 * math.pi * i / n for i in range(n))]
    for i in range(n): bm.faces.new((b[i], b[(i + 1) % n], a[(i + 1) % n], a[i]))
    bm.normal_update(); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = True
    return o
M['mount'] = noise_rough(principled('mount', srgb('#141518'), 0.42, spec=0.45), 900, 0.36, 0.5)
RING = ring_y('rear_ring', 0.132, 0.124, 0.0556, 0, ZC + 0.01, M['ring']); RING['rear'] = 1          # Core Lighting+ Ring
ring_y('mount', 0.124, 0.0, 0.0555, 0, ZC + 0.01, M['mount'])                                         # große dunkle Scheibe der Halterung
# zwei lange Lüftungsschlitze oben auf der Rückseite, Anschlussleisten unten links/rechts
def back_curve(name, s0, s1, z, d, bev, mat, n=24):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = bev; cu.bevel_resolution = 3
    sp = cu.splines.new('POLY'); sp.points.add(n - 1)
    for i in range(n): p = P3(s0 + (s1 - s0) * i / (n - 1), z, d); sp.points[i].co = (p[0], p[1], p[2], 1)
    o = obj(name, cu); o.data.materials.append(mat); return o
for k, (a0, a1) in enumerate(((-0.40, -0.12), (0.12, 0.40))): back_curve(f'slot{k}', a0, a1, ZC + 0.135, 0.0192, 0.0022, M['vent'])
for k, sx in enumerate((-0.23, 0.23)):
    x, y, z = P3(sx, ZC - 0.115, 0.034)
    loft(f'io{k}', [(rrect_ring(0.15, 0.012, 0.006), z - 0.012, x, y + 0.004), (rrect_ring(0.15, 0.012, 0.006), z + 0.012, x, y + 0.004)], M['silver_dark'])
# Kolink-LED-Leisten (je 1 m, oben und unten auf der Rückseite)
M['strip'] = principled('strip', srgb('#0b0b0c'), 0.5, spec=0.3)
STRIP = {'top': (ZC + 0.150, 0.0215), 'bottom': (ZC - 0.135, 0.0362)}
for e, (z, d) in STRIP.items(): back_curve(f'strip_{e}', -0.5, 0.5, z, d, 0.0045, M['strip'])
# Standfuß: Hals mit Gelenk, flache V-Platte
loft('neck', [(rrect_ring(0.165, 0.05, 0.01), 0.010, 0, 0.098), (rrect_ring(0.118, 0.042, 0.01), ZC + 0.04, 0, 0.088)], M['silver'])
M['neck_front'] = noise_rough(principled('neck_front', srgb('#16171a'), 0.4, spec=0.45), 900, 0.34, 0.48)
loft('neck_front', [(rrect_ring(0.155, 0.004, 0.0015), 0.012, 0, 0.0715), (rrect_ring(0.110, 0.004, 0.0015), ZC - 0.02, 0, 0.0655)], M['neck_front'])   # dunkle Vorderseite der Säule
loft('neck_hole', [(rrect_ring(0.05, 0.004, 0.0018), ZC - 0.17, 0, 0.1235), (rrect_ring(0.05, 0.004, 0.0018), ZC - 0.155, 0, 0.1235)], M['vent'])            # Kabeldurchführung

# Standfuß wie beim echten G93SD (Referenzfoto): flache, leicht trapezförmige Aluminium-Bodenplatte statt V-Beinen
plate_pts = [(-0.15, -0.13), (0.15, -0.13), (0.15, 0.03), (0.07, 0.12), (-0.07, 0.12), (-0.15, 0.03)]
me = bpy.data.meshes.new('plate'); bm = bmesh.new()
bot = [bm.verts.new((x, y, 0.0)) for x, y in plate_pts]; top = [bm.verts.new((x, y, 0.011)) for x, y in plate_pts]; n = len(plate_pts)
for i in range(n): bm.faces.new((bot[i], bot[(i + 1) % n], top[(i + 1) % n], top[i]))
bm.faces.new(list(reversed(bot))); bm.faces.new(top); bm.normal_update(); bm.to_mesh(me); bm.free()
plate = obj('foot_plate', me); plate.data.materials.append(M['silver'])
bv = plate.modifiers.new('bv', 'BEVEL'); bv.width = 0.004; bv.segments = 4; bv.limit_method = 'ANGLE'
for p in plate.data.polygons: p.use_smooth = True
# Webcam mittig auf der Oberkante (wie am Arbeitsplatz)
m_cam = noise_rough(principled('cam', srgb('#111214'), 0.45, spec=0.5), 600, 0.35, 0.55)
box('webcam', (0.094, 0.028, 0.030), (0.0, 0.006, 0.475 + 0.017), m_cam, bevel=0.008, seg=5)
box('webcam_clip', (0.05, 0.05, 0.006), (0.0, 0.02, 0.477), m_cam, bevel=0.002)
cyl('webcam_lens', 0.0085, 0.003, (0.0, -0.0085, 0.475 + 0.017), principled('lens', srgb('#050608'), 0.05, spec=1.0, coat=1.0), rot=(math.pi / 2, 0, 0), verts=32)
cu = bpy.data.curves.new('cable', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0028; cu.bevel_resolution = 5
sp = cu.splines.new('BEZIER'); sp.bezier_points.add(2)
for bp, p in zip(sp.bezier_points, ((0.12, 0.066, ZC - 0.08), (0.14, 0.12, 0.03), (0.2, 0.45, 0.003))):
    bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
obj('cable', cu).data.materials.append(M['cable'])

save_model()
floor('#040405', 0.16)
if SHOT == 'back':
    camera(38, (1.05, 1.55, 0.78), (0.0, 0.03, 0.27), fstop=13)
else:
    camera(38, (-0.95, -1.62, 0.62), (0.03, 0.0, 0.28), fstop=13, focus=(-0.3, -0.1, 0.28))
hw = hw_collection()
area('top', (0.0, 0.1, 1.6), 2.0, 26, (0.93, 0.96, 1.0), (0, 0, 0.3), sy=0.5, link=hw)
area('strip_l', (-1.5, -0.4, 0.6), 0.05, 40, (0.95, 0.97, 1.0), (0, 0, 0.28), sy=1.4, link=hw)
area('strip_r', (1.5, 0.6, 0.6), 0.05, 34, (0.95, 0.97, 1.0), (0, 0, 0.28), sy=1.4, link=hw)
area('rim_cyan', (-1.3, 1.2, 0.5), 0.8, 16, (0.55, 0.85, 1.0), (0, 0, 0.28), link=hw)
area('rim_violet', (1.3, -1.0, 0.5), 0.8, 10, (0.75, 0.65, 1.0), (0, 0, 0.28), link=hw)
area('front', (0.1, -2.0, 0.5), 1.2, 3.0, (0.85, 0.9, 1.0), (0, 0, 0.28), link=hw)
# Form des schwarzen Bildschirms: weiche Spiegelung eines großen Lichtfelds, Kantenlicht am Rahmen
area('screen_soft', (0.9, -1.25, 1.25), 2.2, 55, (0.92, 0.95, 1.0), (0.0, 0.0, 0.3), sy=1.0, link=hw)
area('bezel_rim', (-1.3, -0.2, 0.75), 0.05, 40, (0.92, 0.96, 1.0), (0.0, 0.0, 0.3), sy=1.2, link=hw)
cy = setup_render()
def ring_emit(c, k):
    m = principled(f're{k}', srgb('#c9ced6'), 0.3, sss=0.5, trans=0.4); b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = 8.0; return m
if PASS == 'preview':
    set_mat(RING, ring_emit((0.2, 0.8, 1.0), 'p'))
    m = emission('scrp', srgb('#0a1a2a'), 1.0); set_mat(scr, m)
    save('PNG')
elif PASS in ('base', 'neutral'):
    save('PNG' if PASS == 'neutral' else 'OPEN_EXR')
elif PASS == 'rear':
    lights_off(); set_mat(RING, ring_emit((1, 1, 1), 'w')); save('OPEN_EXR')
elif PASS.startswith('s') and PASS[1:].isdigit():
    # Leistenabschnitt als Leuchtlinie (oben/unten je drittel, wie am Arbeitsplatz)
    lights_off(); k = int(PASS[1:]); edge, a, b = [('top', 0, 1 / 3), ('top', 1 / 3, 2 / 3), ('top', 2 / 3, 1), ('bottom', 0, 1 / 3), ('bottom', 1 / 3, 2 / 3), ('bottom', 2 / 3, 1)][k]
    z, d = STRIP[edge]; back_curve('strip_emit', -0.5 + a, -0.5 + b, z, d + 0.0012, 0.0046, emission('stripw', (1, 1, 1), 60.0))
    save('OPEN_EXR')
elif PASS == 'id':
    raw_pass(cy)
    for o in col.objects:
        if o.type not in ('MESH', 'CURVE') or o.get('deco'): continue
        if o.get('screen'):
            m = bpy.data.materials.new('uvm'); m.use_nodes = True; nt = m.node_tree
            for n in list(nt.nodes): nt.nodes.remove(n)
            out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); tc = nt.nodes.new('ShaderNodeTexCoord')
            sep = nt.nodes.new('ShaderNodeSeparateXYZ'); cmb = nt.nodes.new('ShaderNodeCombineXYZ'); cmb.inputs['Z'].default_value = 1.0
            nt.links.new(tc.outputs['UV'], sep.inputs[0]); nt.links.new(sep.outputs['X'], cmb.inputs['X']); nt.links.new(sep.outputs['Y'], cmb.inputs['Y'])
            nt.links.new(cmb.outputs[0], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs[0]); set_mat(o, m)
        else:
            set_mat(o, emission(f'id_{o.name}', (0, 0, 0.25 if o.get('rear') else 0.5), 1.0))
    save('PNG16')
