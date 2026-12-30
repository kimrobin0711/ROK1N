import json
"""Premium-Bausteine für den digitalen Zwilling: Materialien (gebürstetes Aluminium, Lochblech, Geflecht, Leiterplatte),
geschwungene Lüfterblätter, achteckige Lüfterrahmen, Kurven mit Geflecht. Alles prozedural, keine fremden Assets, keine Herstellerlogos."""
from studio import *
import math, random, os
from mathutils import Vector

# Mitgelieferte Texturen (schreibgeschützt im Programmordner möglich); sonst in einen beschreibbaren Temp-Ordner erzeugen
TEX = os.path.join(HERE, 'tex')
if not os.path.exists(os.path.join(TEX, 'pcb.png')):
    import tempfile
    try: os.makedirs(TEX, exist_ok=True); open(os.path.join(TEX, '.w'), 'w').close()
    except OSError: TEX = os.path.join(tempfile.gettempdir(), 'rok1n-tex'); os.makedirs(TEX, exist_ok=True)

def _coord(nt, kind='Object', scale=(1, 1, 1)):
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = scale
    nt.links.new(tc.outputs[kind], mp.inputs['Vector']); return mp.outputs['Vector']

def brushed(name, color, rough=0.3, aniso=0.55, streak=(3, 420, 420), metal=1.0, coat=0.0):
    """Gebürstete/eloxierte Oberfläche: Rauheit in feinen Riefen entlang einer Achse."""
    m = principled(name, srgb(color), rough, metal=metal, aniso=aniso, coat=coat); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    v = _coord(nt, 'Object', streak)
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 6; nz.inputs['Detail'].default_value = 10; nt.links.new(v, nz.inputs['Vector'])
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = max(0.05, rough - 0.1); mr.inputs['To Max'].default_value = rough + 0.1
    nt.links.new(nz.outputs['Fac'], mr.inputs['Value']); nt.links.new(mr.outputs[0], b.inputs['Roughness'])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.04; bp.inputs['Distance'].default_value = 0.0002
    nt.links.new(nz.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
    m['rk'] = json.dumps({'kind': 'brushed', 'streak': list(streak), 'lo': max(0.05, rough - 0.1), 'hi': rough + 0.1, 'bump': 0.04})   # Beschreibung für die Echtzeit-Engine
    return m

def powder(name, color, rough=0.55, scale=1800, metal=0.0):
    """Pulverbeschichtung: feine Struktur in Rauheit und Relief."""
    m = noise_rough(principled(name, srgb(color), rough, metal=metal), scale, rough - 0.08, rough + 0.08, bump=0.06, dist=0.00015)
    m['rk'] = json.dumps({'kind': 'powder', 'scale': scale, 'lo': rough - 0.08, 'hi': rough + 0.08, 'bump': 0.06}); return m

def perforated(name, color, pitch=0.004, hole=0.34, rough=0.5, metal=0.3, hexa=True, see=False):
    """Lochblech als Material (Löcher dunkel und vertieft) – Raster in Metern (Objektkoordinaten)."""
    m = principled(name, srgb(color), rough, metal=metal); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    N = nt.nodes.new
    def mt(op, a, b_=None):
        q = N('ShaderNodeMath'); q.operation = op
        for k_, v_ in enumerate((a, b_)):
            if v_ is None: continue
            if isinstance(v_, (int, float)): q.inputs[k_].default_value = v_
            else: nt.links.new(v_, q.inputs[k_])
        return q.outputs[0]
    # echtes Wabenraster in der Ebene der Fläche (Achsen nach der Flächennormale gewählt)
    tc = N('ShaderNodeTexCoord'); P_ = N('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], P_.inputs[0]); Nn = N('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Normal'], Nn.inputs[0])
    nx = mt('GREATER_THAN', mt('ABSOLUTE', Nn.outputs['X']), 0.7); nz = mt('GREATER_THAN', mt('ABSOLUTE', Nn.outputs['Z']), 0.7)
    def sel(f, a, b_): return mt('ADD', mt('MULTIPLY', f, a), mt('MULTIPLY', mt('SUBTRACT', 1.0, f), b_))
    u = mt('DIVIDE', sel(nx, P_.outputs['Y'], P_.outputs['X']), pitch); v = mt('DIVIDE', sel(nz, P_.outputs['Y'], P_.outputs['Z']), pitch); R3 = math.sqrt(3)
    ax, ay = mt('SUBTRACT', mt('FLOORED_MODULO', u, 1.0), 0.5), mt('SUBTRACT', mt('FLOORED_MODULO', v, R3), R3 / 2)
    bx, by = mt('SUBTRACT', mt('FLOORED_MODULO', mt('SUBTRACT', u, 0.5), 1.0), 0.5), mt('SUBTRACT', mt('FLOORED_MODULO', mt('SUBTRACT', v, R3 / 2), R3), R3 / 2)
    def hd(x_, y_): x_, y_ = mt('ABSOLUTE', x_), mt('ABSOLUTE', y_); return mt('MAXIMUM', x_, mt('ADD', mt('MULTIPLY', x_, 0.5), mt('MULTIPLY', y_, R3 / 2)))
    dist = mt('MINIMUM', hd(ax, ay), hd(bx, by))
    st = N('ShaderNodeMapRange'); st.inputs['From Min'].default_value = hole - 0.03; st.inputs['From Max'].default_value = hole + 0.03
    nt.links.new(dist, st.inputs['Value'])           # 0 im Loch, 1 auf dem Blech
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (0.0, 0.0, 0.0, 1); mx.inputs[7].default_value = (*srgb(color), 1)
    nt.links.new(st.outputs[0], mx.inputs[0]); nt.links.new(mx.outputs[2], b.inputs['Base Color'])
    rr = nt.nodes.new('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = 1.0; rr.inputs['To Max'].default_value = rough
    nt.links.new(st.outputs[0], rr.inputs['Value']); nt.links.new(rr.outputs[0], b.inputs['Roughness'])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.6; bp.inputs['Distance'].default_value = 0.0006
    nt.links.new(st.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
    m['rk'] = json.dumps({'kind': 'perforated', 'pitch': pitch, 'hole': hole, 'see': bool(see), 'bump': 0.6})
    if see:                                    # durchsichtige Löcher (Mesh-Front): Lüfter und ihr Licht scheinen durch
        out = nt.nodes['Material Output']; tr = nt.nodes.new('ShaderNodeBsdfTransparent'); ms = nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(st.outputs[0], ms.inputs[0]); nt.links.new(tr.outputs[0], ms.inputs[1]); nt.links.new(b.outputs[0], ms.inputs[2])
        nt.links.new(ms.outputs[0], out.inputs['Surface'])
    return m

def braid(name, color='#141418', rough=0.5, scale=900):
    """Geflochtene Ummantelung: über Kreuz laufende Fäden als Köpergewebe entlang der Leitung (UV der Kurve; Länge/Fadenzahl je Objekt)."""
    m = principled(name, srgb(color), rough, spec=0.35, sheen=0.12); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    N = nt.nodes.new
    def mt(op, a, b_=None, c=None):
        q = N('ShaderNodeMath'); q.operation = op
        for i, v in enumerate((a, b_, c)):
            if v is None: continue
            if isinstance(v, (int, float)): q.inputs[i].default_value = v
            else: nt.links.new(v, q.inputs[i])
        return q.outputs[0]
    def at(n): q = N('ShaderNodeAttribute'); q.attribute_type = 'OBJECT'; q.attribute_name = n; return q.outputs['Fac']
    sp = N('ShaderNodeSeparateXYZ'); nt.links.new(N('ShaderNodeTexCoord').outputs['UV'], sp.inputs[0])
    u = mt('MULTIPLY', sp.outputs['X'], at('br_u')); v = mt('MULTIPLY', sp.outputs['Y'], at('br_v'))
    p_, q_ = mt('ADD', u, v), mt('SUBTRACT', u, v)
    par = mt('PINGPONG', mt('ADD', mt('FLOOR', p_), mt('FLOOR', q_)), 1.0)                 # welcher Faden liegt oben
    s1 = mt('ABSOLUTE', mt('SINE', mt('MULTIPLY', p_, math.pi))); s2 = mt('ABSOLUTE', mt('SINE', mt('MULTIPLY', q_, math.pi)))
    f = mt('POWER', mt('ADD', mt('MULTIPLY', s1, par), mt('MULTIPLY', s2, mt('SUBTRACT', 1.0, par))), 0.7)
    bp = N('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.55; bp.inputs['Distance'].default_value = 0.0005
    nt.links.new(f, bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
    mr = N('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = min(1, rough + 0.2); mr.inputs['To Max'].default_value = rough - 0.18
    nt.links.new(f, mr.inputs['Value']); nt.links.new(mr.outputs[0], b.inputs['Roughness'])
    mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'; c0 = srgb(color); mx.inputs[6].default_value = (*[x * 0.25 for x in c0[:3]], 1); mx.inputs[7].default_value = (*[min(1, x * 1.7) for x in c0[:3]], 1)
    nt.links.new(f, mx.inputs[0]); nt.links.new(mx.outputs[2], b.inputs['Base Color'])
    m['rk'] = json.dumps({'kind': 'braid', 'scale': scale, 'lo': rough - 0.15, 'hi': rough + 0.15, 'bump': 0.5}); return m

def pcb_texture(path, size=2048, seed=7):
    """Leiterbahnen, Durchkontaktierungen und Bestückungsdruck (selbst erzeugt)."""
    if os.path.exists(path): return path
    from PIL import Image, ImageDraw
    rnd = random.Random(seed); im = Image.new('RGB', (size, size), (13, 14, 17)); d = ImageDraw.Draw(im)
    for _ in range(900):          # Leiterbahnen: waagrecht/senkrecht mit 45°-Knicken
        x, y = rnd.randrange(size), rnd.randrange(size); c = (22 + rnd.randrange(6), 24 + rnd.randrange(6), 29 + rnd.randrange(6)); w = rnd.choice((2, 2, 3, 4))
        pts = [(x, y)]
        for _ in range(rnd.randrange(2, 5)):
            dx, dy = rnd.choice(((1, 0), (0, 1), (1, 1), (1, -1), (-1, 0), (0, -1))); L = rnd.randrange(30, 260)
            x += dx * L; y += dy * L; pts.append((x, y))
        d.line(pts, fill=c, width=w)
    for _ in range(1600):          # Durchkontaktierungen
        x, y = rnd.randrange(size), rnd.randrange(size); r = rnd.choice((2, 3)); d.ellipse((x - r, y - r, x + r, y + r), fill=(40, 41, 44))
    for _ in range(140):           # Bestückungsdruck: feine Rahmen
        x, y = rnd.randrange(size), rnd.randrange(size); w, h = rnd.randrange(16, 70), rnd.randrange(8, 40)
        d.rectangle((x, y, x + w, y + h), outline=(50, 52, 56), width=1)
    im.save(path); return path

def pcb_mat(name='pcb_m'):
    m = principled(name, srgb('#16181c'), 0.42, coat=0.35); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    img = bpy.data.images.load(pcb_texture(os.path.join(TEX, 'pcb.png')))
    tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = img; tx.projection = 'BOX'; tx.projection_blend = 0.2
    nt.links.new(_coord(nt, 'Object', (3.2, 3.2, 3.2)), tx.inputs['Vector']); nt.links.new(tx.outputs['Color'], b.inputs['Base Color'])
    bw = nt.nodes.new('ShaderNodeRGBToBW'); nt.links.new(tx.outputs['Color'], bw.inputs[0])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.25; bp.inputs['Distance'].default_value = 0.0002
    nt.links.new(bw.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
    m['rk'] = json.dumps({'kind': 'pcb', 'scale': 3.2, 'bump': 0.25}); return m

def poly_prism(name, pts, z0, z1, mat, bevel=0.0):
    """Prisma aus einem Umriss in der lokalen XY-Ebene, Höhe z0..z1 (lokal)."""
    o = loft(name, [(pts, z0, 0, 0), (pts, z1, 0, 0)], mat, smooth=False)
    if bevel:
        bv = o.modifiers.new('bv', 'BEVEL'); bv.width = bevel; bv.segments = 2; bv.limit_method = 'ANGLE'; bv.harden_normals = True
    return o

def octagon(w, c):
    h = w / 2; return [(h, -h + c), (h, h - c), (h - c, h), (-h + c, h), (-h, h - c), (-h, -h + c), (-h + c, -h), (h - c, -h)]

def blade(name, r_in, r_out, a0, span, pitch, camber, thick, mat, sweep=0.35, nr=9, nt_=11):
    """Geschwungenes, verdrehtes Lüfterblatt: Anstellwinkel nimmt nach außen ab, Vorderkante nach hinten gepfeilt, Wölbung."""
    me = bpy.data.meshes.new(name); bm = bmesh.new(); grid = []
    for i in range(nr + 1):
        u = i / nr; r = r_in + (r_out - r_in) * u; sp = span * (0.8 + 0.45 * u); sk = sweep * u * u; row = []
        for j in range(nt_ + 1):
            v = j / nt_; a = a0 + sk + v * sp
            z = (v - 0.5) * pitch * (1.0 - 0.4 * u) + camber * math.sin(v * math.pi) * (0.6 + 0.4 * u)
            row.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
        grid.append(row)
    for i in range(nr):
        for j in range(nt_): bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
    bm.normal_update(); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    so = o.modifiers.new('so', 'SOLIDIFY'); so.thickness = thick; so.offset = 0
    sub = o.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 1
    for p in o.data.polygons: p.use_smooth = True
    return o

def curve(name, pts, r, mat, res=6, uv=True):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = res
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts): bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
    o = obj(name, cu); o.data.materials.append(mat)
    ln = sum(math.dist(a, b) for a, b in zip(pts, pts[1:])); nv = max(5, round(2 * math.pi * r / 0.0026)); o['br_v'] = float(nv); o['br_u'] = ln / (2 * math.pi * r / nv) * 0.8   # Fadenteilung des Gewebes
    return o

def screw(name, loc, rot, mat, r=0.0028, h=0.002, slot_mat=None):
    s = cyl(name, r, h, loc, mat, rot=rot, verts=24)
    return s

def prism_w(name, pts, t0, t1, origin, ex, ey, ez, mat, bevel=0.0, smooth=False):
    """Prisma aus Umriss pts (Koordinaten entlang ex/ey) von t0..t1 entlang ez, direkt in Weltkoordinaten."""
    O, X, Y, Z = Vector(origin), Vector(ex), Vector(ey), Vector(ez)
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    rows = [[bm.verts.new(O + X * px + Y * py + Z * t) for px, py in pts] for t in (t0, t1)]
    n = len(pts)
    for i in range(n): bm.faces.new((rows[0][i], rows[0][(i + 1) % n], rows[1][(i + 1) % n], rows[1][i]))
    bm.faces.new(list(reversed(rows[0]))); bm.faces.new(rows[1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    if bevel:
        bv = o.modifiers.new('bv', 'BEVEL'); bv.width = bevel; bv.segments = 2; bv.limit_method = 'ANGLE'; bv.harden_normals = True
        for p in o.data.polygons: p.use_smooth = True
    elif smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o
