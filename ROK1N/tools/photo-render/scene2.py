"""
RØK1N Foto-Ansicht: baut den Arbeitsplatz des Nutzers als 3D-Szene (nach seinem Foto) und rendert die Lichtpässe.
Aufruf: bvenv/bin/python scene.py <pass> <out> [--w 2400 --h 1200 --spp 128]
Pässe: base, emit, id, uv, illum:<gruppe>
"""
import bpy, bmesh, math, json, sys, os
from mathutils import Vector, Matrix

ARGS = sys.argv[1:]
PASS = ARGS[0] if ARGS else 'base'
OUT = ARGS[1] if len(ARGS) > 1 else '/tmp/out.exr'
def arg(name, d):
    return type(d)(ARGS[ARGS.index(name) + 1]) if name in ARGS else d
W, H, SPP = arg('--w', 2400), arg('--h', 1200), arg('--spp', 128)
VAR = arg('--var', 'cinematic')
HERE = os.path.dirname(os.path.abspath(__file__))

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
col = sc.collection

# ---------------- Materialien ----------------
def mat(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, spec=0.5, alpha=1.0, transmission=0.0, coat=0.0, ior=1.45):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Specular IOR Level'].default_value = spec
    b.inputs['IOR'].default_value = ior
    b.inputs['Transmission Weight'].default_value = transmission
    b.inputs['Coat Weight'].default_value = coat
    if alpha < 1: b.inputs['Alpha'].default_value = alpha
    return m

def srgb(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

M = {
    'wall': mat('wall', srgb('#d9d6d1'), 0.9, spec=0.2),
    'floor': mat('floor', srgb('#3a3835'), 0.6),
    'desk': mat('desk', srgb('#141414'), 0.38, spec=0.5),
    'deskedge': mat('deskedge', srgb('#0d0d0d'), 0.5),
    'black': mat('black', srgb('#0e0f11'), 0.35, metal=0.4),
    'blackgloss': mat('blackgloss', srgb('#050505'), 0.12, spec=0.6),
    'screen': mat('screen', srgb('#020203'), 0.22, spec=0.5),
    'white': mat('white', srgb('#e8e8e6'), 0.35),
    'silver': mat('silver', srgb('#c4c7cb'), 0.4, metal=0.55),
    'alu': mat('alu', srgb('#24262a'), 0.28, metal=0.9),
    'cap': mat('cap', srgb('#17181b'), 0.42, spec=0.5, coat=0.1),
    'rest': mat('rest', srgb('#0a0a0b'), 0.42, spec=0.5, coat=0.15),
    'cloth': mat('cloth', srgb('#121214'), 0.92, spec=0.15),
    'rubber': mat('rubber', srgb('#55585c'), 0.6),
    'mouse': mat('mouse', srgb('#3b3d40'), 0.55),
    'glass': mat('glass', (0.92, 0.95, 1.0), 0.0, transmission=1.0, ior=1.5),
    'pcb': mat('pcb', srgb('#24282e'), 0.55),
    'caseinner': mat('caseinner', srgb('#1c1d21'), 0.6),
    'heatsink': mat('heatsink', srgb('#5a5f66'), 0.35, metal=0.8),
    'mesh': mat('mesh', srgb('#101012'), 0.7),
    'blade': mat('blade', srgb('#cfd6e0'), 0.35, transmission=0.6),
    'cable': mat('cable', srgb('#111111'), 0.5),
    'legendoff': mat('legendoff', srgb('#6b6e73'), 0.6),
    'ringoff': mat('ringoff', srgb('#c9ced6'), 0.3, transmission=0.4),
    'stripoff': mat('stripoff', srgb('#2a2a2c'), 0.5),
}

def emissive(name, color=(1, 1, 1), strength=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    o = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission')
    e.inputs['Color'].default_value = (*color, 1); e.inputs['Strength'].default_value = strength
    nt.links.new(e.outputs[0], o.inputs[0]); return m

# ---------------- Geometrie-Helfer ----------------
def obj(name, me):
    o = bpy.data.objects.new(name, me); col.objects.link(o); return o

def box(name, size, loc, m, bevel=0.0, seg=2, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5)
    bm.to_mesh(me); bm.free()
    o = obj(name, me); o.location = loc; o.rotation_euler = rot; o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = bevel > 0
    return o

def cyl(name, r, depth, loc, m, rot=(0, 0, 0), verts=48):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r, depth=depth)
    bm.to_mesh(me); bm.free(); o = obj(name, me); o.location = loc; o.rotation_euler = rot; o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    return o

def torus(name, R, r, loc, m, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    seg, ss = 96, 12
    rings = []
    for i in range(seg):
        a = i / seg * 2 * math.pi; ring = []
        for j in range(ss):
            b = j / ss * 2 * math.pi
            ring.append(bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b))))
        rings.append(ring)
    for i in range(seg):
        for j in range(ss):
            a, b = rings[i][j], rings[i][(j + 1) % ss]; c, d = rings[(i + 1) % seg][(j + 1) % ss], rings[(i + 1) % seg][j]
            bm.faces.new((a, b, c, d))
    bm.to_mesh(me); bm.free(); o = obj(name, me); o.location = loc; o.rotation_euler = rot; o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    return o

EMIT = []  # (Objekt, Gruppe, Param-Art, Param)
def emitter(o, group, kind, param=0, spill=None):
    o['grp'] = group; o['kind'] = kind; o['param'] = param; o['spill'] = spill or group; EMIT.append(o); return o

# ---------------- Bühne (kein Raum: freigestellte Hardware auf Schwarz) ----------------
DESK_Z = 0.0
def floor_mat():
    m = bpy.data.materials.new('floor_v'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    if VAR == 'cinematic':
        b.inputs['Base Color'].default_value = (0.0, 0.0, 0.0, 1); b.inputs['Roughness'].default_value = 0.06; b.inputs['Specular IOR Level'].default_value = 0.55
        # Spiegelung läuft nach hinten weich aus
        tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); mr = nt.nodes.new('ShaderNodeMapRange')
        nt.links.new(tc.outputs['Object'], sep.inputs[0]); mr.inputs['From Min'].default_value = 0.4; mr.inputs['From Max'].default_value = 2.5
        mr.inputs['To Min'].default_value = 0.05; mr.inputs['To Max'].default_value = 0.6; nt.links.new(sep.outputs['Y'], mr.inputs['Value']); nt.links.new(mr.outputs[0], b.inputs['Roughness'])
    elif VAR == 'iso':
        b.inputs['Base Color'].default_value = (0.004, 0.0045, 0.006, 1); b.inputs['Roughness'].default_value = 0.28; b.inputs['Specular IOR Level'].default_value = 0.45
    else:
        b.inputs['Base Color'].default_value = (0.0, 0.0, 0.0, 1); b.inputs['Roughness'].default_value = 0.2
        # holografisches Raster (statisch, keine Hardwarebeleuchtung)
        tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (12, 12, 12)
        nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
        br = nt.nodes.new('ShaderNodeTexBrick'); br.inputs['Color1'].default_value = (0, 0, 0, 1); br.inputs['Color2'].default_value = (0, 0, 0, 1)
        br.inputs['Mortar'].default_value = (1, 1, 1, 1); br.inputs['Mortar Size'].default_value = 0.012; br.offset = 0; br.squash = 1
        br.inputs['Brick Width'].default_value = 1; br.inputs['Row Height'].default_value = 1; nt.links.new(mp.outputs[0], br.inputs['Vector'])
        sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs[0])
        ln = nt.nodes.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'; nt.links.new(tc.outputs['Object'], ln.inputs[0])
        fade = nt.nodes.new('ShaderNodeMapRange'); fade.inputs['From Min'].default_value = 0.3; fade.inputs['From Max'].default_value = 1.8; fade.inputs['To Min'].default_value = 1.0; fade.inputs['To Max'].default_value = 0.0
        nt.links.new(ln.outputs['Value'], fade.inputs['Value'])
        mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; nt.links.new(br.outputs['Fac'], mul.inputs[0]); nt.links.new(fade.outputs[0], mul.inputs[1])
        mul2 = nt.nodes.new('ShaderNodeMath'); mul2.operation = 'MULTIPLY'; mul2.inputs[1].default_value = 1.6; nt.links.new(mul.outputs[0], mul2.inputs[0])
        b.inputs['Emission Color'].default_value = (0.0, 0.55, 0.75, 1); nt.links.new(mul2.outputs[0], b.inputs['Emission Strength'])
    return m
fl = box('floor', (12, 12, 0.02), (0, 0, -0.01), floor_mat()); fl['deco'] = 1
if VAR == 'iso':
    pod = cyl('podium', 1.25, 0.04, (0.12, 0.25, -0.02), mat('podium', srgb('#08090b'), 0.22, spec=0.5), verts=128); pod['deco'] = 1
    rim = torus('podium_rim', 1.25, 0.0025, (0.12, 0.25, 0.0), emissive('rim', (0.0, 0.6, 0.85), 3.0)); rim['deco'] = 1; rim['const_emit_keep'] = 1

# ---------------- Monitor: Samsung Odyssey OLED G9, 49″, 1000R ----------------
MON_CX, MON_Y = -0.05, 0.62
R_CURVE, PANEL_W, PANEL_H, BEZ = 1.0, 1.149, 0.345, 0.006
def curved_panel(name, width, height, depth_off, m, thickness=0.004, zc=0.0, uv=False):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); n = 64
    ang = width / R_CURVE; uvl = bm.loops.layers.uv.new('UVMap') if uv else None
    front, back = [], []
    for i in range(n + 1):
        a = -ang / 2 + ang * i / n
        x = math.sin(a) * (R_CURVE + depth_off); y = math.cos(a) * (R_CURVE + depth_off)
        xb = math.sin(a) * (R_CURVE + depth_off + thickness); yb = math.cos(a) * (R_CURVE + depth_off + thickness)
        front.append((bm.verts.new((x, y - R_CURVE, zc - height / 2)), bm.verts.new((x, y - R_CURVE, zc + height / 2))))
        back.append((bm.verts.new((xb, yb - R_CURVE, zc - height / 2)), bm.verts.new((xb, yb - R_CURVE, zc + height / 2))))
    for i in range(n):
        f = bm.faces.new((front[i][0], front[i + 1][0], front[i + 1][1], front[i][1]))
        if uv:
            for lp, (uu, vv) in zip(f.loops, ((i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1))): lp[uvl].uv = (uu, vv)
        bm.faces.new((back[i][1], back[i + 1][1], back[i + 1][0], back[i][0]))
        bm.faces.new((front[i][1], front[i + 1][1], back[i + 1][1], back[i][1]))
        bm.faces.new((back[i][0], back[i + 1][0], front[i + 1][0], front[i][0]))
    bm.faces.new((front[0][0], front[0][1], back[0][1], back[0][0]))
    bm.faces.new((back[n][0], back[n][1], front[n][1], front[n][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    return o

PANEL_Z = DESK_Z + 0.16 + PANEL_H / 2 + BEZ
bezel = curved_panel('mon_bezel', PANEL_W + 2 * BEZ, PANEL_H + 2 * BEZ + 0.004, 0.0, M['blackgloss'], thickness=0.008, zc=0)
bezel.location = (MON_CX, MON_Y, PANEL_Z)
shell = curved_panel('mon_back', PANEL_W - 0.02, PANEL_H - 0.02, 0.008, M['white'], thickness=0.03, zc=0)
shell.location = (MON_CX, MON_Y, PANEL_Z)
screen = curved_panel('mon_screen', PANEL_W, PANEL_H, -0.0008, M['screen'], thickness=0.0005, zc=0, uv=True)
screen.location = (MON_CX, MON_Y, PANEL_Z); screen['screen'] = 1
# Fuß: silberner Hals und flache V-Platte
box('mon_neck', (0.07, 0.03, 0.36), (MON_CX, MON_Y + 0.06, DESK_Z + 0.2), M['silver'], bevel=0.006)
box('mon_arm', (0.12, 0.05, 0.06), (MON_CX, MON_Y + 0.04, PANEL_Z - 0.03), M['white'], bevel=0.01)
me = bpy.data.meshes.new('mon_foot'); bm = bmesh.new()
pts = [(-0.21, -0.08), (0.21, -0.08), (0.07, 0.12), (-0.07, 0.12)]
vs = [bm.verts.new((x, y, 0)) for x, y in pts]; f = bm.faces.new(vs)
bmesh.ops.solidify(bm, geom=[f], thickness=0.012); bm.to_mesh(me); bm.free()
foot = obj('mon_foot', me); foot.location = (MON_CX, MON_Y - 0.02, DESK_Z + 0.001); foot.data.materials.append(M['silver'])
bev = foot.modifiers.new('bev', 'BEVEL'); bev.width = 0.004; bev.segments = 3
# Webcam
box('webcam', (0.095, 0.03, 0.03), (MON_CX + 0.0, MON_Y - 0.006, PANEL_Z + PANEL_H / 2 + 0.025), M['black'], bevel=0.012, seg=4)
cyl('webcam_lens', 0.009, 0.004, (MON_CX + 0.0, MON_Y - 0.022, PANEL_Z + PANEL_H / 2 + 0.025), M['blackgloss'], rot=(math.pi / 2, 0, 0))
# Lichtleiste hinter dem Monitor (für einen künftigen Desk-LED-Streifen; ohne Gerät bleibt sie dunkel)


# ---------------- Mauspad: Corsair MM700 (930 × 400 mm) ----------------
MAT_CX, MAT_CY = -0.02, 0.02
box('mat', (0.93, 0.40, 0.004), (MAT_CX, MAT_CY, DESK_Z + 0.002), M['cloth'], bevel=0.0015)
# umlaufender Lichtleiter (graue Gummikante)
ring_me = bpy.data.meshes.new('mat_edge'); bm = bmesh.new()
hw, hh, rr_, t = 0.465, 0.20, 0.02, 0.006
def rrpath(n=240):
    per = []
    L = 2 * (2 * hw - 2 * rr_) + 2 * (2 * hh - 2 * rr_) + 2 * math.pi * rr_
    for i in range(n):
        s = i / n * L; segs = [('l', 2 * hw - 2 * rr_, (-hw + rr_, -hh), (1, 0)), ('c', math.pi / 2 * rr_, (hw - rr_, -hh + rr_), -math.pi / 2),
                               ('l', 2 * hh - 2 * rr_, (hw, -hh + rr_), (0, 1)), ('c', math.pi / 2 * rr_, (hw - rr_, hh - rr_), 0),
                               ('l', 2 * hw - 2 * rr_, (hw - rr_, hh), (-1, 0)), ('c', math.pi / 2 * rr_, (-hw + rr_, hh - rr_), math.pi / 2),
                               ('l', 2 * hh - 2 * rr_, (-hw, hh - rr_), (0, -1)), ('c', math.pi / 2 * rr_, (-hw + rr_, -hh + rr_), math.pi)]
        for kind, ln, p0, d in segs:
            if s <= ln:
                if kind == 'l': per.append((p0[0] + d[0] * s, p0[1] + d[1] * s))
                else: a = d + s / rr_; per.append((p0[0] + math.cos(a) * rr_, p0[1] + math.sin(a) * rr_))
                break
            s -= ln
    return per
path = rrpath()
loops = []
for (x, y) in path:
    cx, cy = (x, y); l = math.hypot(cx, cy); nx, ny = (cx / l, cy / l)
    loops.append([bm.verts.new((x - nx * t * 0.5 * k1, y - ny * t * 0.5 * k1, z)) for k1, z in ((-1, 0.0005), (-1, 0.0045), (1, 0.0045), (1, 0.0005))])
for i in range(len(loops)):
    a, b = loops[i], loops[(i + 1) % len(loops)]
    for j in range(4): bm.faces.new((a[j], b[j], b[(j + 1) % 4], a[(j + 1) % 4]))
bm.to_mesh(ring_me); bm.free(); edge = obj('mat_edge', ring_me); edge.location = (MAT_CX, MAT_CY, DESK_Z); edge.data.materials.append(M['rubber'])
emitter(edge, 2, 'x', spill=2)
edge['xmin'], edge['xmax'] = -hw, hw
logo = box('mat_logo', (0.012, 0.012, 0.0008), (MAT_CX - hw + 0.03, MAT_CY - hh + 0.035, DESK_Z + 0.0045), M['stripoff'])
emitter(logo, 3, 'const', spill=2)

# ---------------- Tastatur: HyperX Alloy Origins (ISO-DE) + Handballenauflage ----------------
KB = json.load(open(os.path.join(HERE, 'hyperx.json')))
U = 0.01905; KW, KH = 22.5 * U, 6.0 * U
KB_CX, KB_CY, KB_Z = MAT_CX - 0.13, MAT_CY + 0.05, DESK_Z + 0.004
box('kb_body', (KW + 0.014, KH + 0.016, 0.022), (KB_CX, KB_CY, KB_Z + 0.011), M['alu'], bevel=0.003)
box('kb_plate', (KW + 0.004, KH + 0.004, 0.002), (KB_CX, KB_CY, KB_Z + 0.0225), M['black'])
box('kb_rest', (KW - 0.01, 0.08, 0.018), (KB_CX + 0.005, KB_CY - KH / 2 - 0.058, DESK_Z + 0.013), M['rest'], bevel=0.008, seg=4)
DE = {'Escape': 'Esc', 'Left Shift': '⇧', 'Right Shift': '⇧', 'Left Control': 'Strg', 'Right Control': 'Strg', 'Left Windows': 'Win', 'Left Alt': 'Alt', 'Right Alt': 'AltGr',
      'Right Fn': 'Fn', 'Menu': 'Menü', 'Caps Lock': '⇩', 'Tab': '↹', 'Backspace': '←', 'Enter': '↵', 'Space': '', 'Print Screen': 'Druck', 'Scroll Lock': 'Rollen',
      'Pause/Break': 'Pause', 'Insert': 'Einfg', 'Home': 'Pos1', 'Page Up': 'Bild↑', 'Delete': 'Entf', 'End': 'Ende', 'Page Down': 'Bild↓', 'Up Arrow': '↑', 'Down Arrow': '↓',
      'Left Arrow': '←', 'Right Arrow': '→', 'Num Lock': 'Num', 'Number Pad /': '/', 'Number Pad *': '*', 'Number Pad -': '-', 'Number Pad +': '+', 'Number Pad Enter': '↵',
      'Number Pad .': ',', '`': '^', '-': 'ß', '=': '´', '[': 'Ü', ']': '+', ';': 'Ö', "'": 'Ä', '#': '#', '\\ (ISO)': '<', '/': '-', 'Y': 'Z', 'Z': 'Y', ',': ',', '.': '.'}
def legend(name):
    k = name.replace('Key: ', '')
    if k in DE: return DE[k]
    if k.startswith('Number Pad '): return k[-1]
    return k
font = bpy.data.fonts.load(os.path.join(HERE, 'font.ttf')) if os.path.exists(os.path.join(HERE, 'font.ttf')) else None
for idx, k in enumerate(KB):
    if k['w'] <= 0: continue
    cw, ch = k['w'] * KW, k['h'] * (KH + 0.75 * U) * 1.0
    cx = KB_CX - KW / 2 + k['u'] * KW; cy = KB_CY + KH / 2 - (k['v'] * 7.5 - 0.5) * U
    w_, h_ = cw - 0.0022, (k['h'] * 7.5) * U - 0.0022
    is_enter = k['n'].endswith(': Enter') and k['h'] * 7.5 > 1.5
    cap = box(f'cap_{idx}', (w_, h_, 0.0085), (cx, cy, KB_Z + 0.023 + 0.0058), M['cap'], bevel=0.0018, seg=3)
    # Kappen leicht verjüngt
    for v in cap.data.vertices:
        if v.co.z > 0: v.co.x *= 0.86; v.co.y *= 0.84 if not is_enter else 0.92
    # Schalter-LED unter der Kappe (Licht zwischen den Tasten)
    led = box(f'led_{idx}', (min(w_, 0.012), 0.004, 0.0012), (cx, cy + 0.004, KB_Z + 0.0238), M['stripoff'])
    emitter(led, 1, 'key', idx, spill=11 if k['u'] < 0.33 else 12 if k['u'] < 0.64 else 13)
    lab = legend(k['n'])
    if lab:
        cu = bpy.data.curves.new(f'lg_{idx}', 'FONT'); cu.body = lab; cu.size = 0.0046 if len(lab) <= 2 else 0.0032; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
        if font: cu.font = font
        to = obj(f'lg_{idx}', cu); to.location = (cx - (w_ * 0.18 if len(lab) > 2 else 0), cy + (0.001 if len(lab) > 2 else 0), KB_Z + 0.023 + 0.0101)
        to.data.materials.append(M['legendoff'])
        emitter(to, 1, 'key', idx, spill=11 if k['u'] < 0.33 else 12 if k['u'] < 0.64 else 13)

# Maus (Logitech-artig, ohne RGB)
me = bpy.data.meshes.new('mouse'); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=1.0)
bmesh.ops.scale(bm, vec=Vector((0.043, 0.062, 0.028)), verts=bm.verts)
for v in bm.verts:
    if v.co.z < 0: v.co.z *= 0.15
bm.to_mesh(me); bm.free(); mo = obj('mouse', me); mo.location = (MAT_CX + 0.27, MAT_CY + 0.03, DESK_Z + 0.006); mo.rotation_euler = (0, 0, -0.12); mo.data.materials.append(M['mouse'])
for p in mo.data.polygons: p.use_smooth = True

# ---------------- PC-Gehäuse (Panorama-Glas, Front rechts) ----------------
CX0, CY0 = 0.66, 0.30   # linke vordere untere Ecke (Rückseite links, Front rechts)
CL, CD, CHh = 0.44, 0.26, 0.48   # Länge (x), Tiefe (y), Höhe
cz = DESK_Z
def C(x, y, z): return (CX0 + x, CY0 + y, cz + z)
box('case_back', (CL, 0.01, CHh), C(CL / 2, CD, CHh / 2), M['caseinner'])          # Mainboard-Wand
box('case_top', (CL, CD, 0.012), C(CL / 2, CD / 2, CHh - 0.006), M['black'], bevel=0.003)
box('case_bottom', (CL, CD, 0.03), C(CL / 2, CD / 2, 0.015), M['black'], bevel=0.003)
box('case_rear', (0.012, CD, CHh), C(0.006, CD / 2, CHh / 2), M['black'])
box('case_shroud', (CL - 0.02, CD - 0.02, 0.12), C(CL / 2, CD / 2 + 0.005, 0.09), M['mesh'], bevel=0.002)
for i in range(4):
    box(f'case_foot_{i}', (0.05, 0.03, 0.012), C(0.06 + (i % 2) * (CL - 0.12), 0.03 + (i // 2) * (CD - 0.06), -0.004), M['black'])
# Glas vorne-links (Seite) und rechts (Front), Rahmenkante
g1 = box('glass_side', (CL - 0.02, 0.004, CHh - 0.03), C(CL / 2 - 0.005, 0.002, CHh / 2 + 0.005), M['glass']); g1['glass'] = 1
g2 = box('glass_front', (0.004, CD - 0.01, CHh - 0.03), C(CL - 0.002, CD / 2, CHh / 2 + 0.005), M['glass']); g2['glass'] = 1
box('case_pillar', (0.01, 0.01, CHh), C(CL - 0.005, 0.005, CHh / 2), M['black'])
# Innenleben
box('mobo', (0.24, 0.004, 0.30), C(0.25, CD - 0.008, 0.31), M['pcb'])
box('vrm_top', (0.15, 0.02, 0.03), C(0.16, CD - 0.02, 0.44), M['heatsink'], bevel=0.002)
box('vrm_left', (0.03, 0.02, 0.10), C(0.055, CD - 0.02, 0.37), M['heatsink'], bevel=0.002)
box('chipset', (0.06, 0.012, 0.05), C(0.27, CD - 0.016, 0.20), M['heatsink'], bevel=0.002)
for i in range(2): box(f'ram_{i}', (0.008, 0.035, 0.135), C(0.29 + i * 0.016, CD - 0.03, 0.36), M['heatsink'], bevel=0.0015)
# AIO-Pumpe mit rundem Display
cyl('pump', 0.035, 0.03, C(0.18, CD - 0.03, 0.35), M['black'], rot=(math.pi / 2, 0, 0))
pump_disp = cyl('pump_disp', 0.029, 0.002, C(0.18, CD - 0.046, 0.35), M['blackgloss'], rot=(math.pi / 2, 0, 0)); pump_disp['const_emit'] = (0.05, 0.25, 0.6)
# Schläuche zum Radiator oben
for i, dx in enumerate((-0.012, 0.012)):
    cu = bpy.data.curves.new(f'tube_{i}', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.006; cu.bevel_resolution = 4
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(2)
    for bp, p in zip(sp.bezier_points, (C(0.18 + dx, CD - 0.05, 0.37), C(0.26 + dx, CD - 0.08, 0.43), C(0.33 + dx, CD - 0.10, CHh - 0.04))):
        bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
    to = obj(f'tube_{i}', cu); to.data.materials.append(M['cable'])
box('radiator', (0.28, 0.12, 0.028), C(0.24, CD / 2 + 0.03, CHh - 0.03), M['heatsink'], bevel=0.002)
# Grafikkarte RTX 4070 SUPER mit statischer Leuchtleiste (nicht steuerbar, immer an)
box('gpu', (0.27, 0.05, 0.11), C(0.165, CD - 0.045, 0.215), M['alu'], bevel=0.004)
box('gpu_shroud', (0.27, 0.006, 0.10), C(0.165, CD - 0.072, 0.215), M['black'], bevel=0.002)
gbar = box('gpu_bar', (0.07, 0.004, 0.012), C(0.09, CD - 0.076, 0.215), M['stripoff']); gbar['const_emit'] = (0.85, 0.9, 1.0)
# Kabel
for i, (a, b2) in enumerate(((C(0.34, CD - 0.01, 0.30), C(0.38, CD - 0.05, 0.16)), (C(0.20, CD - 0.07, 0.27), C(0.30, CD - 0.09, 0.30)))):
    cu = bpy.data.curves.new(f'cab_{i}', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.007
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(1)
    for bp, p in zip(sp.bezier_points, (a, b2)): bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
    co = obj(f'cab_{i}', cu); co.data.materials.append(M['cable'])

def fan(name, loc, rot, group, size=0.12):
    s_ = size / 0.12; R = __import__('mathutils').Euler(rot).to_matrix(); L = Vector(loc)
    def at(x, y, z): return tuple(L + R @ Vector((x, y, z)))
    # Rahmen als offener Ring aus vier Stegen, damit der Leuchtring sichtbar bleibt
    for k, (dx, dy, sx, sy) in enumerate(((0, 0.064, 0.136, 0.008), (0, -0.064, 0.136, 0.008), (0.064, 0, 0.008, 0.136), (-0.064, 0, 0.008, 0.136))):
        b = box(f'{name}_frame{k}', (sx * s_, sy * s_, 0.025), at(dx * s_, dy * s_, 0), M['black'], bevel=0.002); b.rotation_euler = rot
    hub = cyl(f'{name}_hub', 0.02 * s_, 0.027, at(0, 0, 0), M['black']); hub.rotation_euler = rot
    for k in range(9):
        a = k / 9 * 2 * math.pi
        b = box(f'{name}_blade{k}', (0.042 * s_, 0.016 * s_, 0.002), at(math.cos(a) * 0.035 * s_, math.sin(a) * 0.035 * s_, 0), M['blade'])
        b.rotation_euler = (R.to_4x4() @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(0.35, 4, 'X')).to_euler()
    ring = torus(f'{name}_ring', 0.054 * s_, 0.0055 * s_, at(0, 0, 0.0135), M['ringoff'], rot)
    emitter(ring, group, 'angle', spill=group)
    ring2 = torus(f'{name}_ring2', 0.024 * s_, 0.0025 * s_, at(0, 0, 0.0145), M['ringoff'], rot)
    emitter(ring2, group, 'angle', spill=group)
    return ring
# Lüfter blicken zur Kamera (wie auf dem Foto des Nutzers: rechts drei übereinander)
for i in range(3):
    fan(f'fan_front{i}', C(CL - 0.085, CD - 0.03, 0.17 + i * 0.125), (math.pi / 2, 0, 0), 30 + i)
# Heck (links oben): 1 Lüfter
fan('fan_rear', C(0.075, CD - 0.03, CHh - 0.13), (math.pi / 2, 0, 0), 33)
# Oben (Radiator): 2 Lüfter, von unten sichtbar
for i in range(2):
    fan(f'fan_top{i}', C(0.17 + i * 0.13, CD / 2 + 0.03, CHh - 0.06), (0, 0, 0), 34 + i)

# ---------------- Kamera ----------------
cam_d = bpy.data.cameras.new('cam'); cam_d.sensor_width = 36
cam = obj('cam', cam_d)
if VAR == 'cinematic':
    cam_d.lens = 36; cam.location = (-1.25, -2.05, 1.0); tgt = Vector((0.22, 0.3, 0.2))
    cam_d.dof.use_dof = True; cam_d.dof.focus_distance = 2.45; cam_d.dof.aperture_fstop = 8
else:
    cam_d.type = 'ORTHO'; cam_d.ortho_scale = 2.55; cam.location = (-1.35, -1.75, 1.75); tgt = Vector((0.2, 0.28, 0.12))
d = tgt - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
sc.camera = cam

# ---------------- Licht: Cinematic mit Cyan- und Violett-Akzenten ----------------
LIGHTS = []
def area(name, loc, size, energy, color=(1, 1, 1), look=None, shape='RECTANGLE', sy=None):
    l = bpy.data.lights.new(name, 'AREA'); l.size = size; l.energy = energy; l.color = color
    if sy: l.shape = shape; l.size_y = sy
    o = obj(name, l); o.location = loc
    if look is not None: dd = Vector(look) - Vector(loc); o.rotation_euler = dd.to_track_quat('-Z', 'Y').to_euler()
    LIGHTS.append(o); return o
CY_, VI_ = (0.0, 0.75, 1.0), (0.55, 0.3, 1.0)
k = 1.0 if VAR == 'cinematic' else 0.9 if VAR == 'iso' else 0.7
# Licht nur auf die Hardware (Light Linking), der schwarze Boden bleibt schwarz und spiegelt nur
hw = bpy.data.collections.new('hw')
for o in list(col.objects):
    if o.type in ('MESH', 'FONT', 'CURVE') and not o.get('deco'): hw.objects.link(o)
def linked(o): o.light_linking.receiver_collection = hw; return o
linked(area('top', (0.15, 0.3, 2.0), 1.6, 70 * k, (0.92, 0.95, 1.0), look=(0.15, 0.3, 0), shape='RECTANGLE', sy=0.6))
linked(area('strip_l', (-1.1, 0.0, 1.3), 0.15, 60 * k, (0.9, 0.95, 1.0), look=(0.0, 0.3, 0.2), shape='RECTANGLE', sy=2.0))
linked(area('rim_cyan', (-1.3, 1.6, 1.1), 1.2, 260 * k, CY_, look=(0.0, 0.3, 0.25)))
linked(area('rim_violet', (1.9, 1.5, 1.1), 1.2, 260 * k, VI_, look=(0.5, 0.3, 0.25)))
linked(area('front', (-0.4, -2.4, 0.9), 2.4, 14 * k, (0.85, 0.9, 1.0), look=(0.15, 0.25, 0.2)))
linked(area('kicker', (1.5, -1.2, 0.3), 0.9, 40 * k, VI_, look=(0.6, 0.25, 0.2)))
for l in LIGHTS: l.visible_glossy = True

# ---------------- Pass-Einstellungen ----------------
sc.render.engine = 'CYCLES'; cy = sc.cycles
cy.device = 'CPU'; cy.samples = SPP; cy.use_denoising = True; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.02
cy.max_bounces = 8; cy.transparent_max_bounces = 8; cy.transmission_bounces = 8; cy.caustics_reflective = False; cy.caustics_refractive = False
cy.sample_clamp_indirect = 8.0
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy'
world = bpy.data.worlds.new('w'); world.use_nodes = True; sc.world = world
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0, 0, 0, 1); world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0

def black_all(except_objs=()):
    blk = emissive('blk', (0, 0, 0), 0)
    for o in col.objects:
        if o.type in ('MESH', 'FONT', 'CURVE') and o not in except_objs:
            o.data.materials.clear(); o.data.materials.append(blk)

def hide_glass():
    for o in col.objects:
        if o.get('glass'): o.hide_render = True

def set_emit(o, m):
    o.data.materials.clear(); o.data.materials.append(m)

def id_material(o):
    """Farbe kodiert Gruppe (R) und Parameter (G/B) – exakt, ohne Farbverwaltung."""
    g = o['grp'] / 255.0; m = bpy.data.materials.new(f'id_{o.name}'); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); comb = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(comb.outputs[0], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs[0]); comb.inputs[0].default_value = g
    kind = o['kind']
    if kind == 'key':
        comb.inputs[1].default_value = (o['param'] + 0.5) / 255.0; comb.inputs[2].default_value = 0
    elif kind == 'const':
        comb.inputs[1].default_value = 0.5; comb.inputs[2].default_value = 0
    else:
        tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs[0])
        if kind == 'x':
            # Position entlang x (lokal) → 0..1
            xmin, xmax = o.get('xmin', -0.45), o.get('xmax', 0.45)
            mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = xmin; mr.inputs['From Max'].default_value = xmax
            nt.links.new(sep.outputs['X'], mr.inputs['Value']); nt.links.new(mr.outputs[0], comb.inputs[1])
        else:
            # Winkel um die Lüfterachse (lokale z), 0 = oben, im Uhrzeigersinn aus Kamerasicht
            at = nt.nodes.new('ShaderNodeMath'); at.operation = 'ARCTAN2'
            nt.links.new(sep.outputs['X'], at.inputs[0]); nt.links.new(sep.outputs['Y'], at.inputs[1])
            mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -math.pi; mr.inputs['From Max'].default_value = math.pi
            nt.links.new(at.outputs[0], mr.inputs['Value']); nt.links.new(mr.outputs[0], comb.inputs[1])
    return m

for o in col.objects:
    if o.get('const_emit') and PASS == 'base':
        c = o['const_emit']; set_emit(o, emissive(f'ce_{o.name}', tuple(c), 6.0))

def lerp(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))
if PASS == 'preview':
    for o in EMIT:
        g = o['grp']
        if g == 1: c = lerp((0.0, 0.85, 1.0), (0.55, 0.25, 1.0), KB[o['param']]['u']); st_ = 5.0
        elif g == 2: c = (0.0, 0.8, 1.0); st_ = 3.0
        elif g == 3: c = (0.6, 0.3, 1.0); st_ = 3.0
        else: c = (0.0, 0.8, 1.0) if g % 2 == 0 else (0.55, 0.28, 1.0); st_ = 6.0
        set_emit(o, emissive(f'pv_{o.name}', c, st_))
    for o in col.objects:
        if o.get('const_emit'): c = o['const_emit']; set_emit(o, emissive(f'ce_{o.name}', tuple(c), 6.0))
    set_emit(screen, emissive('scr_pv', (0.02, 0.06, 0.12), 1.0))
if PASS in ('base', 'preview'):
    sc.render.film_transparent = False
elif PASS == 'emit':
    for l in LIGHTS: l.hide_render = True
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
    hide_glass(); black_all(EMIT)
    em = emissive('em_white', (1, 1, 1), 8.0)
    for o in EMIT: set_emit(o, em)
    cy.max_bounces = 0
elif PASS.startswith('illum:'):
    grp = int(PASS.split(':')[1])
    for l in LIGHTS: l.hide_render = True
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
    em = emissive('em_white', (1, 1, 1), 10.0)
    for o in EMIT:
        if o['spill'] == grp:
            set_emit(o, em); o.visible_camera = False; o.visible_glossy = True
elif PASS == 'id':
    for l in LIGHTS: l.hide_render = True
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
    hide_glass(); black_all(EMIT)
    for o in EMIT: set_emit(o, id_material(o))
    cy.samples = 1; cy.use_denoising = False; cy.use_adaptive_sampling = False; cy.max_bounces = 0; cy.filter_width = 0.01
    sc.view_settings.view_transform = 'Raw'
elif PASS == 'uv':
    for l in LIGHTS: l.hide_render = True
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
    hide_glass(); black_all([screen])
    m = bpy.data.materials.new('uvm'); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); emn = nt.nodes.new('ShaderNodeEmission'); tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); comb = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(tc.outputs['UV'], sep.inputs[0]); nt.links.new(sep.outputs['X'], comb.inputs[0]); nt.links.new(sep.outputs['Y'], comb.inputs[1]); comb.inputs[2].default_value = 1.0
    nt.links.new(comb.outputs[0], emn.inputs['Color']); nt.links.new(emn.outputs[0], out.inputs[0]); set_emit(screen, m)
    cy.samples = 1; cy.use_denoising = False; cy.use_adaptive_sampling = False; cy.max_bounces = 0; cy.filter_width = 0.01
    sc.view_settings.view_transform = 'Raw'

if PASS in ('id',):
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'; sc.render.image_settings.color_depth = '8'
elif PASS == 'uv':
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'; sc.render.image_settings.color_depth = '16'
elif PASS == 'preview':
    sc.render.image_settings.file_format = 'PNG'
else:
    sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'; sc.render.image_settings.exr_codec = 'ZIP'
sc.render.dither_intensity = 0.0
sc.render.filepath = OUT
cy.threads = 2
bpy.ops.render.render(write_still=True)
print('OK', PASS, OUT)
