"""Gemeinsame Bausteine für die Produkt-Renderings (Cinematic Black): Materialien, Geometrie, Licht, Render-Einstellungen."""
import bpy, bmesh, math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # Blender ergänzt den Skriptordner nicht selbst
from mathutils import Vector

A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]   # auch: blender -b --python x.py -- <Pass> <Ziel> …
def arg(n, d): return type(d)(A[A.index(n) + 1]) if n in A else d
PASS = A[0] if A else 'preview'; OUT = A[1] if len(A) > 1 else '/tmp/x.png'
W, H, SPP, SHOT = arg('--w', 1600), arg('--h', 800), arg('--spp', 64), arg('--shot', 'cinematic')
HERE = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; col = sc.collection

def srgb(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

def principled(name, color, rough=0.5, metal=0.0, spec=0.5, coat=0.0, trans=0.0, ior=1.45, sss=0.0, sheen=0.0, aniso=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Specular IOR Level'].default_value = spec; b.inputs['Coat Weight'].default_value = coat; b.inputs['Transmission Weight'].default_value = trans
    b.inputs['IOR'].default_value = ior; b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Sheen Weight'].default_value = sheen; b.inputs['Anisotropic'].default_value = aniso
    if sss: b.inputs['Subsurface Radius'].default_value = (0.002, 0.002, 0.002)
    return m

def noise_rough(m, scale, lo, hi, bump=0.0, dist=0.0001):
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 6
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = lo; mr.inputs['To Max'].default_value = hi
    nt.links.new(nz.outputs['Fac'], mr.inputs['Value']); nt.links.new(mr.outputs[0], b.inputs['Roughness'])
    m['rk'] = '{"kind": "powder", "scale": %g, "lo": %g, "hi": %g, "bump": %g}' % (scale, lo, hi, bump)
    if bump:
        bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = dist
        nt.links.new(nz.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
    return m

def emission(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    o = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*color, 1); e.inputs['Strength'].default_value = strength
    nt.links.new(e.outputs[0], o.inputs[0]); return m

def obj(name, data): o = bpy.data.objects.new(name, data); col.objects.link(o); return o
def set_mat(o, m): o.data.materials.clear(); o.data.materials.append(m)

def rrect_ring(w, d, r, n_corner=6):
    r = min(r, w / 2 - 1e-5, d / 2 - 1e-5); pts = []
    for cx, cy, a0 in ((w / 2 - r, -d / 2 + r, -math.pi / 2), (w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, math.pi / 2), (-w / 2 + r, -d / 2 + r, math.pi)):
        for k in range(n_corner + 1):
            a = a0 + k / n_corner * math.pi / 2; pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts

def loft(name, rings, mat, cap_top=True, cap_bottom=True, smooth=True):
    """rings: Liste von (punkte[(x,y)], z, dx, dy); gleich viele Punkte je Ring."""
    me = bpy.data.meshes.new(name); bm = bmesh.new(); vs = []
    for pts, z, dx, dy in rings: vs.append([bm.verts.new((x + dx, y + dy, z)) for x, y in pts])
    n = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if cap_bottom: bm.faces.new(list(reversed(vs[0])))
    if cap_top: bm.faces.new(vs[-1])
    bm.normal_update(); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = smooth
    return o

def floor(color='#000000', rough=0.07):
    m = principled('floor', srgb(color), rough, spec=0.55)
    f = loft('floor', [(rrect_ring(12, 12, 0.1), -0.001, 0, 0), (rrect_ring(12, 12, 0.1), 0.0, 0, 0)], m); f['deco'] = 1; return f

def camera(lens, loc, tgt, fstop=0.0, focus=None):
    cd = bpy.data.cameras.new('cam'); cam = obj('cam', cd); sc.camera = cam; cd.lens = lens; cam.location = loc
    d = Vector(tgt) - Vector(loc); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    if fstop: cd.dof.use_dof = True; cd.dof.focus_distance = ((Vector(focus or tgt)) - Vector(loc)).length; cd.dof.aperture_fstop = fstop
    cd.clip_start = 0.01; cd.clip_end = 50
    return cam, cd

LIGHTS = []
def hw_collection():
    hw = bpy.data.collections.new('hw')
    for o in list(col.objects):
        if o.type in ('MESH', 'FONT', 'CURVE') and not o.get('deco'): hw.objects.link(o)
    return hw
def area(name, loc, size, energy, color=(1, 1, 1), look=(0, 0, 0), sy=None, link=None, mirror=True):
    """Studiolicht: nie direkt im Bild sichtbar; mirror=False → auch nicht als Spiegelung (z. B. Innenlichter hinter Glas)."""
    l = bpy.data.lights.new(name, 'AREA'); l.size = size; l.energy = energy; l.color = color
    if sy: l.shape = 'RECTANGLE'; l.size_y = sy
    o = obj(name, l); o.location = loc; dd = Vector(look) - Vector(loc); o.rotation_euler = dd.to_track_quat('-Z', 'Y').to_euler()
    if link: o.light_linking.receiver_collection = link
    o.visible_camera = False
    if not mirror: o.visible_glossy = False
    LIGHTS.append(o); return o

def setup_render(spp=None):
    cy = sc.cycles; sc.render.engine = 'CYCLES'; cy.device = 'CPU'; cy.threads = int(arg('--threads', 2))
    dev = str(arg('--device', 'CPU')).upper()
    if dev in ('AUTO', 'OPTIX', 'CUDA', 'HIP'):        # GPU: OptiX bevorzugt (RTX), sonst CUDA/HIP, sonst CPU
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ([dev] if dev != 'AUTO' else ['OPTIX', 'CUDA', 'HIP']):
            try:
                prefs.compute_device_type = kind; prefs.get_devices()
                gpus = [d for d in prefs.devices if d.type == kind]
                if gpus:
                    for d in prefs.devices: d.use = d.type == kind
                    cy.device = 'GPU'; print(f'DEVICE {kind} ' + ', '.join(d.name for d in gpus), flush=True); break
            except Exception as e: print('DEVICE-FEHLER', kind, e, flush=True)
        if cy.device != 'GPU': cy.threads = 0; print('DEVICE CPU', flush=True)
    cy.samples = spp or SPP; cy.use_denoising = True; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.015
    cy.max_bounces = 8; cy.transmission_bounces = 8; cy.transparent_max_bounces = 8; cy.sample_clamp_indirect = 10
    sc.render.resolution_x, sc.render.resolution_y = W, H; sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy'
    world = bpy.data.worlds.new('w'); world.use_nodes = True; sc.world = world
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0
    return cy

def raw_pass(cy):
    """ID-/UV-Pässe: 1 Abtastung, keine Filterung, keine Bildaufbereitung, kein Dithering."""
    for l in LIGHTS: l.hide_render = True
    cy.samples = 1; cy.use_denoising = False; cy.use_adaptive_sampling = False; cy.max_bounces = 0; cy.filter_width = 0.01
    sc.view_settings.view_transform = 'Raw'; sc.view_settings.look = 'None'
    if sc.camera.data.dof.use_dof: sc.camera.data.dof.use_dof = False

def lights_off():
    for l in LIGHTS: l.hide_render = True

def save(fmt):
    if fmt == 'PNG16': sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_depth = '16'
    else: sc.render.image_settings.file_format = fmt
    if fmt == 'OPEN_EXR': sc.render.image_settings.color_depth = '16'
    sc.render.dither_intensity = 0.0; sc.render.filepath = OUT
    bpy.ops.render.render(write_still=True); print('OK', PASS, OUT)

def box(name, size, loc, mat, bevel=0.0, seg=3, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    bm.to_mesh(me); bm.free(); o = obj(name, me); o.location = loc; o.rotation_euler = rot; o.data.materials.append(mat)
    if bevel:
        b = o.modifiers.new('bv', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.harden_normals = True   # große Flächen bleiben eben (sonst wirken Glasscheiben wie Linsen)
        for p in o.data.polygons: p.use_smooth = True
    return o

def cyl(name, r, depth, loc, mat, rot=(0, 0, 0), verts=64, r2=None):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r, radius2=r2 if r2 is not None else r, depth=depth)
    bm.to_mesh(me); bm.free(); o = obj(name, me); o.location = loc; o.rotation_euler = rot; o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = abs(p.normal.z) < 0.5          # Mantel weich, Deckflächen eben (sonst wirken Zylinder kugelig)
    return o

def annulus(name, r_out, r_in, a0, a1, depth, mat, n=12):
    """Ringsektor (Winkel a0..a1, Bogenmaß) in der XY-Ebene, Dicke depth in Z, Mitte 0."""
    me = bpy.data.meshes.new(name); bm = bmesh.new(); rows = []
    for z in (-depth / 2, depth / 2):
        rows.append([(bm.verts.new((math.cos(a0 + (a1 - a0) * i / n) * r_out, math.sin(a0 + (a1 - a0) * i / n) * r_out, z)),
                      bm.verts.new((math.cos(a0 + (a1 - a0) * i / n) * r_in, math.sin(a0 + (a1 - a0) * i / n) * r_in, z))) for i in range(n + 1)])
    B, T = rows
    for i in range(n):
        bm.faces.new((T[i][1], T[i][0], T[i + 1][0], T[i + 1][1])); bm.faces.new((B[i][0], B[i][1], B[i + 1][1], B[i + 1][0]))
        bm.faces.new((B[i][0], B[i + 1][0], T[i + 1][0], T[i][0])); bm.faces.new((B[i + 1][1], B[i][1], T[i][1], T[i + 1][1]))
    for i in (0, n):
        q = (B[i][0], T[i][0], T[i][1], B[i][1]); bm.faces.new(q if i == n else tuple(reversed(q)))
    bm.normal_update(); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = True
    return o

SAVE = arg('--blend', '')
def save_model():
    """Nur die Modell-Objekte als .blend sichern (für die Gesamtansicht)."""
    if not SAVE: return
    for o in list(col.objects):
        if o.type in ('CAMERA', 'LIGHT') or o.get('deco'): bpy.data.objects.remove(o)
    bpy.ops.wm.save_as_mainfile(filepath=SAVE); print('OK blend', SAVE); sys.exit(0)
