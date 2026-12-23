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
# Mittelgehäuse (Elektronik, Halterung) mit rückseitigem Leuchtring
HB = loft('housing', [(rrect_ring(0.46, 0.05, 0.02), ZC - 0.115, 0, 0.040), (rrect_ring(0.46, 0.05, 0.02), ZC + 0.105, 0, 0.040)], M['silver'])
HB.rotation_euler = (0, 0, 0)
# runde Leuchtfläche auf der Rückseite (Blick von hinten), Ring um die Standfuß-Aufnahme
def ring_y(name, r_out, r_in, y, cx, cz, mat, n=96, w=0.0):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    a = [bm.verts.new((cx + math.cos(t) * r_out, y, cz + math.sin(t) * r_out)) for t in (2 * math.pi * i / n for i in range(n))]
    b = [bm.verts.new((cx + math.cos(t) * r_in, y, cz + math.sin(t) * r_in)) for t in (2 * math.pi * i / n for i in range(n))]
    for i in range(n): bm.faces.new((b[i], b[(i + 1) % n], a[(i + 1) % n], a[i]))
    bm.normal_update(); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = True
    return o
RING = ring_y('rear_ring', 0.105, 0.094, 0.0656, 0, ZC + 0.005, M['ring']); RING['rear'] = 1
ring_y('mount', 0.094, 0.0, 0.0655, 0, ZC + 0.005, M['silver_dark'])
# Lüftungsschlitze oben am Gehäuse
for k in range(18):
    loft(f'vent{k}', [(rrect_ring(0.012, 0.022, 0.003), ZC + 0.1049, -0.15 + k * 0.0176, 0.040), (rrect_ring(0.012, 0.022, 0.003), ZC + 0.1053, -0.15 + k * 0.0176, 0.040)], M['vent'])
# Standfuß: Hals mit Gelenk, flache V-Platte
loft('neck', [(rrect_ring(0.075, 0.032, 0.012), 0.012, 0, 0.105), (rrect_ring(0.07, 0.03, 0.011), ZC + 0.02, 0, 0.098)], M['silver'])
loft('hinge', [(rrect_ring(0.12, 0.04, 0.015), ZC - 0.03, 0, 0.078), (rrect_ring(0.12, 0.04, 0.015), ZC + 0.05, 0, 0.078)], M['silver_dark'])
def plate(name, side):
    # Bein der V-Platte: zeigt schräg nach vorne (zum Betrachter)
    o = loft(name, [(rrect_ring(0.075, 0.30, 0.03), 0.0, 0, 0), (rrect_ring(0.075, 0.30, 0.03), 0.010, 0, 0), (rrect_ring(0.071, 0.296, 0.028), 0.0115, 0, 0)], M['silver'])
    a = math.radians(32 * side); o.location = (-math.sin(a) * 0.12 * -1, 0.09 - math.cos(a) * 0.12, 0); o.rotation_euler = (0, 0, a); return o
plate('foot_l', 1); plate('foot_r', -1)
loft('foot_c', [(rrect_ring(0.12, 0.12, 0.04), 0.0, 0, 0.09), (rrect_ring(0.12, 0.12, 0.04), 0.0125, 0, 0.09)], M['silver'])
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
