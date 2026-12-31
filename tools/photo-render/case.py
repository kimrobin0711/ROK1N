import re
"""Digitaler Zwilling „Premium“ – konfigurierbar. Standard (ohne --config): Systemtreff AirForce GT1 (schwarz) mit dem echten Innenleben des Benutzers:
Glas an Seite und Front, 2 Lüfter seitlich mit Leuchtleisten, 1 hinten, 240er-AIO oben mit 2 Lüftern, MSI B650 GAMING PLUS WIFI,
Ryzen 7 7800X3D, RTX 4070 SUPER (generisch), 2 × DDR5, geflochtene Kabel. Keine Herstellerlogos, keine fremden Assets.
--config datei.json: Gehäuseform (panorama|tower|compact), Farbe, Glastönung, GPU-Montage (horizontal|vertical), Kühlung (aio|air),
Radiator (240|280|360, top|front), Lüfter (Position side|front|rear|top, Größe 120|140, Richtung in|out, Typ infinity|classic|dual|bladeglow|minimal|lcd).
Lüfter-Slots (LED-Zuordnung): 0–2 Ansaugen (seitlich/vorne), 3 hinten, 4–6 oben/Radiator bzw. CPU-Kühler.
Pässe: preview, base, open, f0..f6, part, id, info (Lüfterliste als JSON), layer:<gruppe> (Explosionsansicht)."""
import math, json
from studio import *
from premium_lib import *

DEFAULT = {
    'case': {'style': 'panorama', 'color': '#121317', 'glass': 0.15},
    'gpu': {'mount': 'horizontal'},
    'cooling': {'type': 'aio', 'radiator': 240, 'radPos': 'top'},
    'fanType': 'infinity',
    'fans': [{'pos': 'side', 'size': 120, 'dir': 'in'}, {'pos': 'side', 'size': 120, 'dir': 'in'},
             {'pos': 'rear', 'size': 120, 'dir': 'out'}, {'pos': 'top', 'size': 120, 'dir': 'out'}, {'pos': 'top', 'size': 120, 'dir': 'out'}],
    'ram': {'count': 2},
    'ledbars': True,
}
CFG = json.loads(json.dumps(DEFAULT))
_cp = arg('--config', '')
if _cp:
    with open(_cp, encoding='utf-8') as fh: user = json.load(fh)
    for k, v in user.items():
        if isinstance(v, dict) and isinstance(CFG.get(k), dict): CFG[k].update(v)
        else: CFG[k] = v
STYLE = CFG['case']['style'] if CFG['case']['style'] in ('panorama', 'tower', 'compact') else 'panorama'
AIO = CFG['cooling']['type'] != 'air'
RADN = {240: 2, 280: 2, 360: 3}.get(int(CFG['cooling'].get('radiator', 240)), 2) if AIO else 0
RADFAN = 140 if int(CFG['cooling'].get('radiator', 240)) == 280 else 120
RADPOS = CFG['cooling'].get('radPos', 'top') if STYLE != 'panorama' else 'top'
def _mix(a, b, t):
    ca, cb = srgb(a), srgb(b); return tuple(x + (y - x) * t for x, y in zip(ca, cb))
CASE_COL = CFG['case'].get('color', '#121317')
LIGHT_CASE = sum(srgb(CASE_COL)) / 3 > 0.35          # helles (weißes) Gehäuse
GLASS_COL = _mix('#eef1f4', '#5a5f66', max(0.0, min(1.0, float(CFG['case'].get('glass', 0.15)))))
L, Wd, Hh = {'panorama': (0.438, 0.215, 0.468), 'tower': (0.46, 0.22, 0.49), 'compact': (0.40, 0.21, 0.43)}[STYLE]   # Tiefe (x, vorne = +x), Breite (y, Glasseite = −y), Höhe
def shadow_clear(m, t=0.82):
    """Dünnes Glas: Licht fällt gerade hindurch (Schattenstrahl transparent) – sonst bliebe alles hinter der Scheibe ohne Lüfterlicht."""
    nt = m.node_tree; out = nt.nodes['Material Output']; b = nt.nodes['Principled BSDF']; lp = nt.nodes.new('ShaderNodeLightPath'); tr = nt.nodes.new('ShaderNodeBsdfTransparent'); tr.inputs[0].default_value = (t, t, t, 1); mx = nt.nodes.new('ShaderNodeMixShader')
    mxf = nt.nodes.new('ShaderNodeMath'); mxf.operation = 'MAXIMUM'; nt.links.new(lp.outputs['Is Shadow Ray'], mxf.inputs[0]); nt.links.new(lp.outputs['Is Diffuse Ray'], mxf.inputs[1])
    nt.links.new(mxf.outputs[0], mx.inputs[0]); nt.links.new(b.outputs[0], mx.inputs[1]); nt.links.new(tr.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs['Surface']); return m
M = {
    # Rahmen: beim schwarzen GT1 wie alle Flächen matt pulverbeschichtet (Foto: oben, hinten und seitlich durchgehend glatt, ohne Glanzkanten)
    'frame': brushed('frame', CASE_COL, 0.3, 0.6, (3, 420, 420), metal=0.2) if LIGHT_CASE else powder('frame', '#1a1a1c', 0.55),
    'frame_v': brushed('frame_v', CASE_COL, 0.3, 0.6, (420, 420, 3), metal=0.2) if LIGHT_CASE else powder('frame_v', '#1a1a1c', 0.55),
    'panel': powder('panel', CASE_COL if LIGHT_CASE else '#17171a', 0.55),
    'glass': shadow_clear(principled('glass', GLASS_COL, 0.02, trans=1.0, ior=1.4, spec=0.22)),   # Tönung aus der Konfiguration
    'frit': principled('frit', srgb('#050506'), 0.3, coat=0.8),
    'mesh_hex': perforated('mesh_hex', '#141518', 0.0042, 0.36, 0.5, 0.4),
    'mesh_low': perforated('mesh_low', '#1a1a1c', 0.0024, 0.34, 0.5, 0.4),      # feines Lochblech der Netzteilkammer (Foto)
    'mesh_floor': perforated('mesh_floor', '#101114', 0.0062, 0.40, 0.45, 0.5),   # große Waben im Boden über dem Netzteil (Foto)
    'mesh_side': perforated('mesh_side', '#121316', 0.0088, 0.43, 0.5, 0.4, see=True),   # Seitenteil vor den Lüftern: große Waben, Licht scheint durch (Foto)
    'mesh_front': perforated('mesh_front', CFG['case'].get('color', '#121317'), 0.0042, 0.46, 0.5, 0.4, see=True),
    'mesh_top': perforated('mesh_top', '#1a1a1c', 0.003, 0.33, 0.55, 0.2),
    'pcb': pcb_mat('pcb'),
    'heatsink': brushed('heatsink', '#25272c', 0.34, 0.45, (420, 3, 420)),
    'heat_dark': brushed('heat_dark', '#16171b', 0.36, 0.4, (420, 3, 420)),
    'heat_hi': brushed('heat_hi', '#8d939b', 0.24, 0.6, (3, 420, 420)),
    'fin': principled('fin', srgb('#9aa0a7'), 0.3, metal=1.0),
    'nickel': principled('nickel', srgb('#c7ccd2'), 0.16, metal=1.0),
    'slot': principled('slot', srgb('#0b0b0d'), 0.45),
    'slot_steel': brushed('slot_steel', '#9097a0', 0.25, 0.5, (3, 420, 420)),
    'armor': powder('armor', '#2a2c30', 0.40),                          # Kühlkörper des Boards: gunmetal-grau (Foto)
    'choke': powder('choke', '#2a2c30', 0.5, 2400, 0.4),
    'cap': principled('cap', srgb('#3a3d42'), 0.3, metal=0.8),
    'cap_top': principled('cap_top', srgb('#c9ccd0'), 0.28, metal=0.85), 'ic': powder('ic', '#0c0c0e', 0.42, 5200, 0.12), 'ic_mark': principled('ic_mark', srgb('#5d6066'), 0.6), 'ceramic': principled('ceramic', srgb('#8a6b4c'), 0.55), 'solder': principled('solder', srgb('#b9bdc2'), 0.24, metal=1.0),
    'bronze': brushed('bronze', '#6d655b', 0.26, 0.42, (3, 420, 420)), 'copper': principled('copper', srgb('#b9826a'), 0.3, metal=1.0),
    'gold': principled('gold', srgb('#c9a24a'), 0.25, metal=1.0),
    'ram': powder('ram', '#17181b', 0.4, 2600, 0.35),
    'gpu': powder('gpu', '#1b1c20', 0.42, 2000, 0.35),
    'gpu_dark': powder('gpu_dark', '#111215', 0.5, 2000, 0.2),
    'gpu_acc': brushed('gpu_acc', '#8b9098', 0.25, 0.55, (3, 420, 420)),
    'gpu_bp': brushed('gpu_bp', '#101114', 0.3, 0.55, (3, 420, 420)),
    'gpu_bar': principled('gpu_bar', srgb('#06080b'), 0.28, spec=0.4),
    'gpu_led': emission('gpu_led', srgb('#bfe6ff'), 9.0),
    'pump': brushed('pump', '#141519', 0.28, 0.5, (420, 420, 3), coat=0.3),
    'display': principled('display', srgb('#030304'), 0.05, spec=0.7, coat=0.8),
    'braid': braid('braid', '#09090b', 0.60, 700),
    'braid_s': braid('braid_s', '#101013', 0.6, 1100),
    'rad': powder('rad', '#121316', 0.5, 2000, 0.3),
    'plastic': principled('plastic', srgb('#121214'), 0.45),
    'fan_frame': powder('fan_frame', '#141519', 0.42, 2600, 0.1),
    'blade': principled('blade', srgb('#9ba0a8'), 0.4, trans=0.8, sss=0.7),      # milchig durchscheinende Blätter (leuchten in der Lüfterfarbe)
    'mirror_top': principled('mirror_top', srgb('#2a2e36'), 0.03, metal=0.25, trans=0.82, spec=0.9),
    'mirror': principled('mirror', srgb('#c8ccd2'), 0.04, metal=1.0),   # halbdurchlässiger Spiegel der Nabe
    'gpu_blade': principled('gpu_blade', srgb('#121316'), 0.42),
    'blade_glow': principled('blade_glow', srgb('#d9dde3'), 0.45, trans=0.85, sss=0.8),   # milchige Blätter (Blade Glow)
    'blade_black': principled('blade_black', srgb('#0d0e10'), 0.4),
    'hub_cap': brushed('hub_cap', '#9aa1a9', 0.22, 0.7, (1, 1, 1)),
    'win_glass': principled('win_glass', srgb('#050508'), 0.06, spec=0.5, coat=0.6),
    'ring': principled('ring', srgb('#cfd4dc'), 0.3, sss=0.6, trans=0.4),
    'rubber': principled('rubber', srgb('#0a0a0b'), 0.8),
    'psu': powder('psu', '#111214', 0.5),
    'foot': brushed('foot', '#1a1b1f', 0.3, 0.6, (1, 1, 1)),
    'label': principled('label', srgb('#8e939a'), 0.5),                 # dezenter Aufdruck (Platine, Kühlkörper, RAM)
    'label_gpu': principled('label_gpu', srgb('#33414f'), 0.34, metal=0.3),   # Schriftzug im Leuchtrahmen: graublau, vom Rahmen angestrahlt (Foto)
    'label_hi': principled('label_hi', srgb('#b9bec5'), 0.28, metal=0.8), # silberner Schriftzug im Leuchtrahmen der Grafikkarte
}
_FONT = None
def fillet(P_, R_, n=7):
    """Polylinie mit gerundeten Ecken (Radius je Ecke): realistische Biegeradien für Schläuche und Kabel, keine Überschwinger."""
    P_ = [Vector(p) for p in P_]; out = [P_[0]]
    for i in range(1, len(P_) - 1):
        a, p, c = P_[i - 1], P_[i], P_[i + 1]; d1 = (p - a).normalized(); d2 = (c - p).normalized()
        th = math.acos(max(-1.0, min(1.0, d1.dot(d2))))
        if th < 1e-3: out.append(p); continue
        t = min(R_[i - 1] * math.tan(th / 2), (p - a).length * 0.49, (c - p).length * 0.49)
        s0, s1 = p - d1 * t, p + d2 * t
        for k in range(n + 1):
            u = k / n; out.append(s0 * (1 - u) ** 2 + p * 2 * u * (1 - u) + s1 * u * u)
    out.append(P_[-1]); return [tuple(v) for v in out]
def label(name, text, loc, rot, size, mat, depth=0.00015):
    """Flacher Schriftzug als Netz (kein Textobjekt, damit glTF-Export und Explosion ihn wie jedes Bauteil behandeln)."""
    global _FONT
    if _FONT is None:
        fp = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'font.ttf'); _FONT = bpy.data.fonts.load(fp) if os.path.exists(fp) else False
    cu = bpy.data.curves.new(name + '_c', 'FONT'); cu.body = text; cu.size = size; cu.extrude = 0.0; cu.resolution_u = 2; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    if _FONT: cu.font = _FONT
    t = bpy.data.objects.new(name + '_t', cu); col.objects.link(t); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(t); bpy.data.curves.remove(cu)
    o = obj(name, me); o.location = loc; o.rotation_euler = rot; o.data.materials.clear(); o.data.materials.append(mat); return o
SFX, SFY = (0.126, Wd / 2 - 0.0326) if STYLE == 'panorama' else (L / 2 - 0.106, Wd / 2 - 0.022)     # Mitte der Seitenlüfter (gemessen)
PANO = STYLE == 'panorama'
Z0 = 0.024                                   # Füße
def P(x, y, z): return (x, y, Z0 + z)
RX = (math.pi / 2, 0, 0); RY = (0, math.pi / 2, 0)
# ================= Gehäuse =================
def frustum(name, bot, top, h, loc, mat, bevel=0.0008):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    vs = [bm.verts.new((sx * w[0] / 2, sy * w[1] / 2, z)) for z, w in ((-h / 2, bot), (h / 2, top)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for i in range(4): bm.faces.new((vs[i], vs[(i + 1) % 4], vs[4 + (i + 1) % 4], vs[4 + i]))
    bm.faces.new(vs[3::-1]); bm.faces.new(vs[4:]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); o = obj(name, me); o.location = loc; o.data.materials.append(mat)
    if bevel:
        b = o.modifiers.new('bv', 'BEVEL'); b.width = bevel; b.segments = 2; b.limit_method = 'ANGLE'; b.harden_normals = True
        for q in o.data.polygons: q.use_smooth = True
    return o
for k, (sx, sy) in enumerate(((1, 1), (1, -1), (-1, 1), (-1, -1))):
    fx, fy = sx * (L / 2 - 0.05), sy * (Wd / 2 - 0.028)
    frustum(f'foot{k}', (0.04, 0.026), (0.056, 0.036), Z0 - 0.003, (fx, fy, 0.003 + (Z0 - 0.003) / 2), M['foot'])
    box(f'foot_pad{k}', (0.036, 0.022, 0.003), (fx, fy, 0.0015), M['rubber'], 0.0008)
box('bottom', (L, Wd, 0.012), P(0, 0, 0.006), M['panel'], 0.003)
box('top', (L, Wd, 0.004), P(0, 0, Hh - 0.002), M['frame'], 0.0018)
box('top_mesh', (L - 0.03, Wd - 0.05, 0.0012), P(-0.004, -0.011, Hh + 0.0004), M['mesh_top'], 0.0005)
_bp = box('backpanel', (L - 0.024, 0.008, Hh - 0.02), P(0.0, Wd / 2 - 0.004, Hh / 2), M['panel'], 0.002)   # Seitenteil (Lochblechseite) lückenlos von der Rückwand bis zur vorderen Säule (Foto)
if STYLE == 'panorama':                        # Öffnung für das Lochblech vor den seitlichen Lüftern
    _sc = box('side_mesh_cut', (0.124, 0.03, 0.385), P(SFX, Wd / 2 - 0.004, 0.2475), M['panel']); _sc.hide_render = True; _sc.hide_viewport = True; _sc['deco'] = 1
    _mo = _bp.modifiers.new('mesh', 'BOOLEAN'); _mo.object = _sc; _mo.operation = 'DIFFERENCE'; _bp.modifiers.move(len(_bp.modifiers) - 1, 0)
if STYLE == 'panorama': box('side_mesh', (0.124, 0.006, 0.385), P(SFX, Wd / 2 - 0.004, 0.2475), M['mesh_side'], 0.002)   # Lochblech vor den seitlichen Lüftern
RGY, RG_Z = (-0.0385, 0.345) if PANO else (-0.004, Hh - 0.105)      # hinterer Lüfter: zur Glasseite versetzt (gemessen)
_rr = box('rear', (0.005, Wd, Hh), P(-L / 2 + 0.0025, 0, Hh / 2), M['panel'], 0.002)
_rc = box('rear_psu_cut', (0.03, 0.15, 0.086), P(-L / 2 + 0.006, 0.01, 0.055), M['panel']); _rc.hide_render = True; _rc.hide_viewport = True; _rc['deco'] = 1
_mo = _rr.modifiers.new('psu', 'BOOLEAN'); _mo.object = _rc; _mo.operation = 'DIFFERENCE'; _rr.modifiers.move(len(_rr.modifiers) - 1, 0)
_fc = box('rear_fan_cut', (0.03, 0.108, 0.114), P(-L / 2 + 0.006, RGY, RG_Z), M['panel']); _fc.hide_render = True; _fc.hide_viewport = True; _fc['deco'] = 1
_mo = _rr.modifiers.new('fan', 'BOOLEAN'); _mo.object = _fc; _mo.operation = 'DIFFERENCE'; _rr.modifiers.move(len(_rr.modifiers) - 1, 0)   # Lüfteröffnung: Licht des Lüfters scheint durch die Waben
# Rückseite nach Foto: Lüftergitter mit großen Waben (durchsichtig) in erhabenem Rahmen, seitliche Langlöcher zur Höhenverstellung
# des Lüfters mit Schrauben, Prägung „MADE IN CHINA“, Slotblenden mit Lüftungslöchern und Halteleiste, zwei senkrechte Slotblenden
# (Vertikal-Halterung), Netzteil-Rahmen mit Schrauben, Rändelschrauben der Seitenteile, WLAN-Antenne an der I/O-Blende
RF = -L / 2 - 0.0005; RTX = (math.pi / 2, 0, -math.pi / 2)
box('rear_grille', (0.002, 0.112, 0.118), P(RF, RGY, RG_Z), M['mesh_side'])
for k, (dy, dz, w, h) in enumerate(((0, 0.064, 0.13, 0.008), (0, -0.064, 0.13, 0.008), (0.059, 0, 0.004, 0.136), (-0.059, 0, 0.004, 0.136))):
    box(f'rear_grille_frame{k}', (0.003, w, h), P(RF - 0.0005, RGY + dy, RG_Z + dz), M['panel'], 0.0012)
for k, yy in enumerate((RGY + 0.0655, RGY - 0.0645)):        # Langlöcher links/rechts mit je zwei Schrauben (Lüfterhöhe verstellbar)
    box(f'rear_fanslot{k}', (0.0012, 0.006, 0.034), P(RF - 0.0012, yy, RG_Z + 0.042), M['slot'], 0.0028)
    box(f'rear_fanslot{k}b', (0.0012, 0.006, 0.034), P(RF - 0.0012, yy, RG_Z - 0.048), M['slot'], 0.0028)
    for zz in (RG_Z + 0.052, RG_Z - 0.058): cyl(f'rear_fanscrew{k}{zz:.3f}', 0.0032, 0.0022, P(RF - 0.0022, yy, zz), M['heat_dark'], rot=RY, verts=20)
label('rear_made', 'MADE IN CHINA', P(RF - 0.0008, RGY + 0.02, RG_Z - 0.077), RTX, 0.0062, M['frame'])
box('rear_slotbar', (0.0025, 0.012, 0.155), P(RF - 0.0008, 0.045, 0.19 - (0.012 if PANO else 0)), M['panel'], 0.001)      # Halteleiste der Slotblenden
for k in range(2):                                  # senkrechte Slotblenden (Vertikal-Halterung) rechts
    box(f'rear_vslot{k}', (0.002, 0.016, 0.115), P(RF - 0.0006, -0.052 - k * 0.022, 0.19), M['mesh_top'], 0.0005)
    box(f'rear_vslot_tab{k}', (0.003, 0.016, 0.007), P(RF - 0.0012, -0.052 - k * 0.022, 0.133), M['panel'], 0.0008)
box('rear_vbracket', (0.003, 0.05, 0.009), P(RF - 0.0012, -0.063, 0.253), M['panel'], 0.001)
cyl('rear_vbracket_screw', 0.0035, 0.004, P(RF - 0.003, -0.063, 0.261), M['heat_dark'], rot=RY, verts=20)
for k, (yy, zz) in enumerate(((0.07, 0.022), (-0.06, 0.022), (0.07, 0.094), (-0.06, 0.094))):   # Netzteilschrauben
    cyl(f'rear_psu_screw{k}', 0.0025, 0.002, P(RF - 0.0006, yy, zz), M['heat_dark'], rot=RY, verts=16)
box('rear_psu_frame_t', (0.0025, 0.15, 0.004), P(RF - 0.0004, 0.01, 0.1), M['panel'], 0.001)
_ant = curve('rear_antenna', [P(_iox0 := -L / 2 - 0.005, 0.072, 0.3035 if PANO else Hh - 0.2), P(-L / 2 - 0.011, 0.074, 0.38 if PANO else Hh - 0.12), P(-L / 2 - 0.016, 0.076, Hh + 0.01)], 0.0042, M['rubber'], res=3)   # WLAN-Antenne (Foto)
for k in range(7):                           # Slotblenden hinten mit Schrauben
    box(f'rear_slot{k}', (0.002, 0.016, 0.1), P(-L / 2 - 0.0008, -0.015 + 0.0, (0.1207 if PANO else 0.135) + k * 0.0204), M['mesh_top'], 0.0005, rot=(math.pi / 2, 0, 0))
    cyl(f'rear_slot_screw{k}', 0.0028, 0.003, P(-L / 2 - 0.002, 0.045, (0.1207 if PANO else 0.135) + k * 0.0204), M['heat_hi'], rot=RY, verts=20)
IOZ = 0.5035 if PANO else Hh
box('rear_io', (0.002, 0.045, 0.16), P(-L / 2 - 0.0006, 0.06, IOZ - 0.18), M['slot_steel'], 0.0005)   # I/O-Blende Edelstahl (Foto)
_IOC = {c: principled('jack_' + c, srgb(h), 0.45) for c, h in (('pink', '#d77a9c'), ('green', '#8cc06a'), ('blue', '#5a9ed6'), ('gray', '#a3a6ab'), ('orange', '#e0884a'), ('black', '#1b1c1f'), ('red', '#c8323a'), ('usb3', '#2f6fd0'))}
_iox = -L / 2 - 0.0015
def _port(n, y, z, w, h, mat): box(f'rear_port_{n}', (0.004, w, h), P(_iox, y, z), mat, 0.0006)
cyl('rear_port_flash', 0.0034, 0.003, P(_iox, 0.072, IOZ - 0.108), M['slot'], rot=RY, verts=24)
_port('hdmi', 0.071, IOZ - 0.127, 0.015, 0.0058, M['slot']); _port('dp', 0.052, IOZ - 0.127, 0.016, 0.0062, M['slot'])
_port('usb0', 0.073, IOZ - 0.148, 0.0135, 0.0058, M['slot']); _port('usb1', 0.058, IOZ - 0.148, 0.0135, 0.0058, _IOC['red']); _port('lan', 0.043, IOZ - 0.146, 0.0155, 0.0135, M['slot'])
_port('usbc', 0.073, IOZ - 0.166, 0.0088, 0.0034, M['slot']); _port('usb2', 0.057, IOZ - 0.166, 0.0135, 0.0058, _IOC['red'])
_port('usb3a', 0.073, IOZ - 0.183, 0.0135, 0.0058, _IOC['usb3']); _port('usb3b', 0.057, IOZ - 0.181, 0.0135, 0.0058, _IOC['usb3']); _port('usb3c', 0.042, IOZ - 0.181, 0.0135, 0.0058, _IOC['usb3'])
for k, y in enumerate((0.072, 0.05)): cyl(f'rear_port_ant{k}', 0.0032, 0.007, P(_iox - 0.002, y, IOZ - 0.2), M['brass'] if 'brass' in M else M['nickel'], rot=RY, verts=20)
for k, c in enumerate(('pink', 'green', 'blue', 'gray', 'orange', 'black')):
    cyl(f'rear_port_jack{k}', 0.0034, 0.003, P(_iox, 0.073 - (k % 3) * 0.0145, IOZ - 0.219 - (k // 3) * 0.013), _IOC[c], rot=RY, verts=24)
for k, z in enumerate((Hh - 0.04, 0.05)): cyl(f'thumb{k}', 0.0055, 0.006, P(-L / 2 - 0.004, -Wd / 2 + 0.012, z), M['heat_hi'], rot=RY, verts=32)
box('pillar_rf', (0.012, 0.012, Hh), P(L / 2 - 0.006, Wd / 2 - 0.006, Hh / 2), M['frame_v'], 0.002)
box('rail_side_top', (L - 0.012, 0.008, 0.008), P(0.0, -Wd / 2 + 0.004, Hh - 0.016), M['frame'], 0.0015)
# Glas: Seite (−y) und Front (+x) mit schwarzem Siebdruckrand, randlos verklebt
GF0 = 0.1015 if PANO else 0.125
GS0 = GF0 if STYLE == 'panorama' else 0.013
box('glass_side', (L - 0.012, 0.004, Hh - 0.013 - GS0), P(0.004, -Wd / 2 + 0.002, GS0 + (Hh - 0.013 - GS0) / 2), M['glass'], 0.0015)
if STYLE == 'panorama':
    box('glass_front', (0.004, Wd - 0.012, Hh - 0.013 - GF0), P(L / 2 - 0.002, -0.004, GF0 + (Hh - 0.013 - GF0) / 2), M['glass'], 0.0015)
else:   # klassischer/kompakter Tower: Lochblech-Front über die ganze Höhe mit Rahmen, Säule vorne links
    box('front_mesh', (0.006, Wd - 0.03, Hh - 0.04), P(L / 2 - 0.003, 0, Hh / 2), M['mesh_front'], 0.002)
    for k, (zz, hh) in enumerate(((Hh - 0.01, 0.02), (0.01, 0.02))): box(f'front_rail{k}', (0.012, Wd, hh), P(L / 2 - 0.006, 0, zz), M['frame'], 0.003)
    for k, yy in enumerate((-Wd / 2 + 0.0075, Wd / 2 - 0.0075)): box(f'front_post{k}', (0.012, 0.015, Hh), P(L / 2 - 0.006, yy, Hh / 2), M['frame_v'], 0.003)
_fb = 0.022 if PANO else 0.012                  # schwarzer Siebdruckrand (Foto: unten breit, vorne rechts 34 mm)
for nm, sz, lc in (('glass_side_frit_t', (L - 0.012, 0.0008, 0.010), P(0.004, -Wd / 2 + 0.0045, Hh - 0.018)), ('glass_side_frit_b', (L - 0.012, 0.0008, _fb), P(0.004, -Wd / 2 + 0.0045, GS0 + _fb / 2)),
                   ('glass_side_frit_r', (0.01, 0.0008, Hh - 0.013 - GS0), P(-L / 2 + 0.015, -Wd / 2 + 0.0045, GS0 + (Hh - 0.013 - GS0) / 2))):
    box(nm, sz, lc, M['frit'])
if PANO:
    _zt, _zb, _yr, _xf = 0.444, 0.1245, 0.0735, L / 2 - 0.0046
    for nm, sy_, sz_, cy_, cz_ in (('t', Wd - 0.012, Hh - 0.013 - _zt, -0.004, (Hh - 0.013 + _zt) / 2), ('b', Wd - 0.012, _zb - GF0, -0.004, (_zb + GF0) / 2), ('r', Wd / 2 - 0.008 - _yr, _zt - _zb, (_yr + Wd / 2 - 0.008) / 2, (_zt + _zb) / 2)):
        box(f'glass_front_frit_{nm}', (0.0008, sy_, sz_), P(_xf, cy_, cz_), M['frit'])
    for q, (cy_, cz_, a0_) in enumerate(((_yr, _zt, 0), (_yr, _zb, 1))):      # gerundete Fensterecken
        sg_ = 1 if q == 0 else -1; pts_ = [(cy_, cz_)] + [(cy_ - 0.008 + 0.008 * math.sin(t_ * math.pi / 16), cz_ - sg_ * 0.008 + sg_ * 0.008 * math.cos(t_ * math.pi / 16)) for t_ in range(9)]
        prism_w(f'glass_front_fritc{q}', pts_ if q == 0 else pts_[::-1], 0, 0.0008, P(_xf - 0.0004, 0, 0), (0, 1, 0), (0, 0, 1), (1, 0, 0), M['frit'])
if STYLE == 'panorama':
    box('front_band', (0.008, Wd, 0.014), P(L / 2 - 0.004, 0, GF0 - 0.007), M['frame'], 0.002)
    box('front_low', (0.006, Wd - 0.01, GF0 - 0.026), P(L / 2 - 0.003, 0, 0.012 + (GF0 - 0.026) / 2), M['mesh_low'], 0.002)
    box('side_band', (L, 0.008, 0.014), P(0, -Wd / 2 + 0.004, GF0 - 0.007), M['frame'], 0.002)
    box('side_low', (L - 0.01, 0.006, GF0 - 0.026), P(0, -Wd / 2 + 0.003, 0.012 + (GF0 - 0.026) / 2), M['mesh_low'], 0.002)
# I/O-Leiste oben vorne: Ein-Taste, RGB-Taste (Gehäusebeleuchtung per Knopf), USB, USB-C, Audio
IOY = Wd / 2 - 0.018
# Front-I/O nach Foto, von vorne: Ein-Taste, LED-Taste (Gehäusebeleuchtung) mit 2 Status-LEDs, USB 3.0, Mikrofon, Kopfhörer, USB 3.0, USB-C
FX = lambda d: L / 2 - d
_btn = principled('button', srgb('#16171a'), 0.38)
cyl('io_power', 0.0078, 0.003, P(FX(0.043), IOY, Hh + 0.0015), _btn, verts=48)
label('io_power_sym', 'O', P(FX(0.043), IOY, Hh + 0.0031), (0, 0, 0), 0.006, M['label'])
cyl('io_power_ring', 0.0092, 0.0012, P(FX(0.043), IOY, Hh + 0.0006), M['frame'], verts=48)
cyl('io_led', 0.0042, 0.0025, P(FX(0.074), IOY, Hh + 0.0013), _btn, verts=32)
for k, dy in enumerate((-0.006, 0.006)): cyl(f'io_ind{k}', 0.0009, 0.0006, P(FX(0.058), IOY + dy, Hh + 0.0003), M['slot'], verts=12)
box('io_usb0', (0.0128, 0.0052, 0.0012), P(FX(0.103), IOY, Hh + 0.0004), M['slot'], 0.0006)
for k, d in enumerate((0.123, 0.14)): cyl(f'io_audio{k}', 0.0026, 0.0012, P(FX(d), IOY, Hh + 0.0004), M['slot'], verts=20)
box('io_usb1', (0.0128, 0.0052, 0.0012), P(FX(0.16), IOY, Hh + 0.0004), M['slot'], 0.0006)
box('io_usbc', (0.0092, 0.0034, 0.0012), P(FX(0.196), IOY, Hh + 0.0004), M['slot'], 0.0008)
for n, d, t in (('usb0', 0.103, 'USB3.0'), ('usb1', 0.16, 'USB3.0'), ('usbc', 0.196, 'TYPE-C'), ('led', 0.074, 'LED')):
    label(f'io_txt_{n}', t, P(FX(d), IOY - 0.0085, Hh + 0.0002), (0, 0, math.pi), 0.0024, M['label'])
# ================= Netzteilkammer =================
SH = 0.0995 if PANO else 0.105
_sh = box('shroud', (L - 0.012, Wd - 0.012, 0.003), P(0, 0, SH), M['panel'], 0.001)
_hc = box('shroud_cut', (0.085, 0.03, 0.02), P(0.0, -Wd / 2 + 0.046, SH), M['panel']); _hc.hide_render = True; _hc.hide_viewport = True; _hc['deco'] = 1
_mo = _sh.modifiers.new('cut', 'BOOLEAN'); _mo.object = _hc; _mo.operation = 'DIFFERENCE'; _sh.modifiers.move(len(_sh.modifiers) - 1, 0)
_hc2 = box('shroud_cut2', (0.048, 0.02, 0.02), P(0.061, 0.052, SH), M['panel']); _hc2.hide_render = True; _hc2.hide_viewport = True; _hc2['deco'] = 1
_mo = _sh.modifiers.new('cut2', 'BOOLEAN'); _mo.object = _hc2; _mo.operation = 'DIFFERENCE'; _sh.modifiers.move(len(_sh.modifiers) - 1, 0)
_sm = box('shroud_mesh', (0.385, 0.105, 0.0006), P(0.0, -0.012, SH + 0.0016), M['mesh_floor'])      # gelochter Bereich
_mo = _sm.modifiers.new('cut', 'BOOLEAN'); _mo.object = _hc; _mo.operation = 'DIFFERENCE'
if PANO:                                           # Rückwand der Kammer hinter Board und Lüftern: Blech mit Prägung, Kabelschlitzen und Schrauben (Foto)
    _ty = 0.0885
    for nm, x0_, x1_, z0_, z1_ in (('l', -0.213, SFX - 0.0605, SH, 0.462), ('t', SFX - 0.0605, 0.213, 0.383, 0.462), ('b', SFX - 0.0605, 0.213, SH, 0.1365), ('r', SFX + 0.0605, 0.213, 0.1365, 0.383)):
        box(f'tray_{nm}', (x1_ - x0_, 0.0014, z1_ - z0_), P((x0_ + x1_) / 2, _ty, (z0_ + z1_) / 2), M['panel'])
    for q, (a_, b_) in enumerate((((0.0555, 0.130), (0.0555, 0.3885)), ((0.0585, 0.3915), (0.207, 0.3915)))):      # geprägte Sicke um das Lüfterfeld
        curve(f'tray_ridge{q}', [P(a_[0], _ty - 0.0008, a_[1]), P((a_[0] + b_[0]) / 2, _ty - 0.0008, (a_[1] + b_[1]) / 2), P(b_[0], _ty - 0.0008, b_[1])], 0.0011, M['panel'], res=3)
    for q, (x_, z_, w_, h_) in enumerate(((0.066, 0.409, 0.017, 0.0035), (0.0485, 0.367, 0.0035, 0.019), (0.0475, 0.243, 0.0035, 0.019), (0.150, 0.409, 0.017, 0.0035), (0.045, 0.31, 0.012, 0.045))):
        box(f'tray_slot{q}', (w_, 0.0006, h_), P(x_, _ty - 0.0008, z_), M['slot'], 0.0014); box(f'tray_sloti{q}', (max(0.0006, w_ - 0.0022), 0.0008, max(0.0006, h_ - 0.0022)), P(x_, _ty - 0.0009, z_), M['slot'])
    for q, (x_, z_) in enumerate(((0.107, 0.4005), (0.043, 0.421), (0.043, 0.262))): cyl(f'tray_screw{q}', 0.0028, 0.0016, P(x_, _ty - 0.0012, z_), M['heat_dark'], rot=RX, verts=20); cyl(f'tray_screwh{q}', 0.0014, 0.0004, P(x_, _ty - 0.0021, z_), M['slot'], rot=RX, verts=6)
box('shroud_face', (L - 0.02, 0.003, SH - 0.012), P(0, -Wd / 2 + 0.03, SH / 2 + 0.006), M['frame'], 0.001)
# Netzteil MSI MAG A750GL PCIE5: 140 × 150 × 86 mm, vollmodular; Rückseite durch die Gehäuseöffnung sichtbar (Wabengitter, Kaltgerätebuchse, Schalter)
PSX = -L / 2 + 0.012 + 0.07; PSZ = 0.055
box('psu', (0.14, 0.15, 0.086), P(PSX, 0.01, PSZ), M['psu'], 0.004)
box('psu_grille', (0.12, 0.12, 0.001), P(PSX, 0.01, PSZ + 0.0435), M['mesh_hex'])
box('psu_back', (0.0012, 0.142, 0.08), P(-L / 2 + 0.0113, 0.01, PSZ), M['psu'], 0.0004)
box('psu_back_grille', (0.0012, 0.092, 0.07), P(-L / 2 + 0.0104, -0.017, PSZ), M['mesh_hex'])
box('psu_iec', (0.003, 0.028, 0.022), P(-L / 2 + 0.0102, 0.06, PSZ + 0.012), M['slot'], 0.001)
for k in range(3): box(f'psu_iec_pin{k}', (0.004, 0.0016, 0.0045), P(-L / 2 + 0.0098, 0.053 + k * 0.007, PSZ + 0.012 + (0.004 if k == 1 else -0.002)), M['nickel'])
box('psu_switch', (0.004, 0.012, 0.018), P(-L / 2 + 0.0098, 0.033, PSZ + 0.012), M['slot'], 0.0012)
for k, (yy, zz) in enumerate(((-0.06, PSZ - 0.036), (-0.06, PSZ + 0.036), (0.08, PSZ - 0.036), (0.08, PSZ + 0.036))):
    cyl(f'psu_screw{k}', 0.003, 0.003, P(-L / 2 - 0.0012, yy, zz), M['heat_hi'], rot=RY, verts=20)
# ================= Mainboard (ATX 305 × 244 mm) =================
MBY = Wd / 2 - 0.03
BW, BH = 0.244, (0.244 if STYLE == 'compact' else 0.305)   # ATX bzw. Micro-ATX im kompakten Gehäuse
BX0, BZ0 = (0.0255 - BW, 0.409 - BH) if PANO else (-L / 2 + 0.035, SH + 0.03)
def B(u, v, d=0.0): return (BX0 + u, MBY - d, Z0 + BZ0 + v)
BO = Vector(B(0, 0)); EU, EV, ED = (1, 0, 0), (0, 0, 1), (0, -1, 0)     # Platinenebene: u nach vorne, v nach oben, d zur Glasseite
def BP(name, pts, d0, d1, mat, bevel=0.0): return prism_w(name, pts, d0, d1, BO, EU, EV, ED, mat, bevel)
box('pcb', (BW - 0.007, 0.0016, BH), B(BW / 2 + 0.0035, BH / 2), M['pcb'], 0.0006)
for k, (u, v) in enumerate(((0.011, 0.006), (0.011, BH - 0.006), (0.13, 0.006), (0.13, BH - 0.006), (BW - 0.006, 0.006), (BW - 0.006, BH - 0.006), (0.13, BH / 2), (BW - 0.006, BH / 2), (0.006, BH / 2))):
    cyl(f'pcb_screw{k}', 0.0028, 0.002, B(u, v, 0.0015), M['heat_hi'], rot=RX, verts=24)
# Bestückung nach Foto, Lage über die zurückgerechnete Kamera ausgemessen: CP(x, y) = Pixel im Board-Ausschnitt → Platinenkoordinaten
def CP(cx, cy): return (BW - (760 - cx) * 0.0002417, BH - (0.0027 + (cy - 46) * 0.000239))
def boxes(name, items, mat):
    """Viele kleine Quader (Größe, Mitte in Platinenkoordinaten u, v, d) als ein Netz."""
    me = bpy.data.meshes.new(name); V, F = [], []
    for (w, h, t), (u, v, d) in items:
        c = Vector(B(u, v, d)); i = len(V)
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1): V.append((c.x + sx * w / 2, c.y + sy * t / 2, c.z + sz * h / 2))
        F += [(i, i + 1, i + 3, i + 2), (i + 4, i + 6, i + 7, i + 5), (i, i + 4, i + 5, i + 1), (i + 2, i + 3, i + 7, i + 6), (i, i + 2, i + 6, i + 4), (i + 1, i + 5, i + 7, i + 3)]
    me.from_pydata(V, [], F); me.update(); o = obj(name, me); o.data.materials.append(mat); return o
def slabs(name, items, mat):
    """Viele kleine Quader (Größe, Mitte in Gehäusekoordinaten) als ein Netz – z. B. Kühlrippen."""
    me = bpy.data.meshes.new(name); V, F = [], []
    for (w, d, h), c in items:
        i = len(V)
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1): V.append((c[0] + sx * w / 2, c[1] + sy * d / 2, c[2] + sz * h / 2))
        F += [(i, i + 1, i + 3, i + 2), (i + 4, i + 6, i + 7, i + 5), (i, i + 4, i + 5, i + 1), (i + 2, i + 3, i + 7, i + 6), (i, i + 2, i + 6, i + 4), (i + 1, i + 5, i + 7, i + 3)]
    me.from_pydata(V, [], F); me.update(); o = obj(name, me); o.data.materials.append(mat); return o
def txt(n, t, u, v, d, size, mat='label', rot=0.0): return label(n, t, B(u, v, d), (math.pi / 2, rot, 0), size, M[mat])
def slash(n, cu, cv, ln, w, d, mat, a=0.86, t=0.0002):
    """Schräger Streifen (Mitte, Länge, Breite, Winkel) auf einer Fläche in Tiefe d."""
    c_, s_ = math.cos(a), math.sin(a); q = [(-ln / 2, -w / 2), (ln / 2, -w / 2), (ln / 2, w / 2), (-ln / 2, w / 2)]
    return BP(n, [(cu + x * c_ - y * s_, cv + x * s_ + y * c_) for x, y in q], d, d + t, M[mat])
def dots(n, cu, cv, nx, ny, pu, pv, d, r=0.0011, mat='label'):
    for k in range(nx * ny):
        o = box(f'{n}{k}', (r, 0.0002, r), B(cu + (k % nx - (nx - 1) / 2) * pu + (k // nx % 2) * pu / 2, cv - (k // nx - (ny - 1) / 2) * pv, d), M[mat]); o.rotation_euler = (0, 0.785, 0)
# I/O-Abdeckung mit schrägem msi-Schriftzug, Streifen und Punkten; daneben der linke Spannungswandler-Kühlkörper
BP('io_cover', [(0.009, BH - 0.128), (0.034, BH - 0.128), (0.050, BH - 0.112), (0.050, BH - 0.012), (0.044, BH - 0.004), (0.009, BH - 0.004)], 0.002, 0.034, M['armor'], 0.0016)
for k in range(3): slash(f'io_cover_line{k}', 0.0215 + k * 0.004, BH - 0.048 + k * -0.0035, 0.030, 0.0017, 0.0341, 'label'); slash(f'io_cover_linb{k}', 0.030 + k * 0.004, BH - 0.099 - k * 0.0035, 0.030 - k * 0.004, 0.0017, 0.0341, 'label')
txt('io_cover_txt', 'msi', 0.027, BH - 0.076, 0.0343, 0.0225, 'label_hi', -0.86)
dots('io_cover_dot', 0.040, BH - 0.066, 3, 4, 0.0035, 0.0045, 0.0342); dots('io_cover_dob', 0.0165, BH - 0.088, 3, 4, 0.0035, 0.0045, 0.0342)
BP('vrm_left', [(0.054, BH - 0.142), (0.066, BH - 0.142), (0.077, BH - 0.130), (0.077, BH - 0.036), (0.054, BH - 0.036)], 0.004, 0.026, M['armor'], 0.0014)
for k, u in enumerate((0.0585, 0.0635, 0.0685, 0.0735)): BP(f'vrm_lfin{k}', [(u - 0.0008, BH - 0.128), (u + 0.0008, BH - 0.128), (u + 0.0008, BH - 0.040), (u - 0.0008, BH - 0.040)], 0.0259, 0.0262, M['slot'])
# Oberer Kühlkörper: Block mit abgeschrägter Ecke, darunter zwei zurückgesetzte Stufen
_vt = [(0.080, BH - 0.0375), (0.149, BH - 0.0375), (0.157, BH - 0.029), (0.157, BH - 0.005), (0.080, BH - 0.005)]
for k, (d0, d1, ins, mt_) in enumerate(((0.004, 0.009, 0.0, 'armor'), (0.009, 0.0105, 0.0016, 'slot'), (0.0105, 0.016, 0.0014, 'armor'), (0.016, 0.0175, 0.0032, 'slot'), (0.0175, 0.0225, 0.0042, 'armor'), (0.0225, 0.0238, 0.0062, 'slot'))):
    BP(f'vrm_top_l{k}', [(u, v + (ins if v < BH - 0.02 else 0)) for u, v in _vt], d0, d1, M[mt_], 0.0004)
BP('vrm_top', [(0.0775, BH - 0.024), (0.0805, BH - 0.0275), (0.146, BH - 0.0275), (0.1575, BH - 0.0165), (0.1575, BH - 0.0045), (0.152, BH - 0.002), (0.0775, BH - 0.002)], 0.0238, 0.0345, M['armor'], 0.0018)
for k in range(4): slash(f'vrm_groove{k}', 0.0865 + k * 0.0052, BH - 0.0150, 0.028, 0.0021, 0.0344, 'slot')
slash('vrm_stripe0', 0.1395, BH - 0.0150, 0.028, 0.0032, 0.0344, 'label'); dots('vrm_dot', 0.1235, BH - 0.0135, 4, 4, 0.0048, 0.0045, 0.0346, 0.0012)
# Polymer-Kondensatoren „560 / 6,3 V“ mit schwarzer Marke, Sockelplatte und Lötpunkten
_caps = [(0.0935 + k * 0.00778, BH - 0.0405) for k in range(8)] + [(0.0835, BH - 0.058 - k * 0.0094) for k in range(4)] + [CP(*q) for q in ((655, 102), (655, 135), (660, 198), (660, 250), (413, 177), (372, 55), (712, 627), (742, 627))]
for k, (u, v) in enumerate(_caps):
    box(f'pcb_capb{k}', (0.0072, 0.0008, 0.0072), B(u, v, 0.0012), M['slot'], 0.0008)
    cyl(f'pcb_cap{k}', 0.0033, 0.0072, B(u, v, 0.0050), M['cap'], rot=RX, verts=28); cyl(f'pcb_capr{k}', 0.00335, 0.0008, B(u, v, 0.0082), M['nickel'], rot=RX, verts=28, r2=0.0029)
    cyl(f'pcb_capt{k}', 0.0030, 0.0003, B(u, v, 0.0087), M['cap_top'], rot=RX, verts=28)
    BP(f'pcb_capm{k}', [(u + math.cos(math.pi * q / 8) * 0.00285, v + 0.0010 + math.sin(math.pi * q / 8) * 0.0018) for q in range(9)], 0.0088, 0.0089, M['slot'])
    txt(f'pcb_capx{k}', '560', u, v - 0.0003, 0.0089, 0.0021, 'slot'); txt(f'pcb_capy{k}', '6.3V', u, v - 0.0020, 0.0089, 0.0011, 'slot')
# Lüfter-/RGB-Header: weißer Aufdruckrahmen, schwarzer Sockel mit Führungsnase, vier vergoldete Stifte
def outline(n, u, v, w, h):
    boxes(f'pcb_ol{n}', [((w, 0.00028, 0.0001), (u, v + h / 2, 0.00086)), ((w, 0.00028, 0.0001), (u, v - h / 2, 0.00086)), ((0.00028, h, 0.0001), (u + w / 2, v, 0.00086)), ((0.00028, h, 0.0001), (u - w / 2, v, 0.00086))], M['label'])
def header(n, u, v, vert=False, pins=4):
    ln = pins * 0.00254; sw = (lambda a, b_: (b_, a)) if vert else (lambda a, b_: (a, b_))
    w, h = sw(ln + 0.0004, 0.0032); boxes(f'pcb_hdr_{n}', [((w, h, 0.0032), (u, v, 0.0024))] + [((*sw(ln * 0.55, 0.0009), 0.0085), (u + sw(0, 0.0021)[0], v + sw(0, 0.0021)[1], 0.0050))], M['slot'])
    boxes(f'pcb_hdrp_{n}', [((0.0006, 0.0006, 0.0085), (u + sw((q - (pins - 1) / 2) * 0.00254, 0)[0], v + sw((q - (pins - 1) / 2) * 0.00254, 0)[1], 0.0060)) for q in range(pins)], M['gold']); outline(f'h{n}', u, v, w + 0.0016, h + 0.0022)
for n, c_, vt in (('cpufan', (500, 62), 0), ('pumpfan', (545, 62), 0), ('sysfan1', (594, 72), 0), ('jrgb2', (682, 72), 0), ('jsmb1', (428, 118), 0), ('sysfan2', (727, 335), 1), ('jargb', (752, 190), 1)): header(n, *CP(*c_), bool(vt), 3 if n == 'jsmb1' else 4)
for t, c_, sz in (('CPU_FAN1', (500, 46), 0.0019), ('SYS_FAN1', (593, 51), 0.0020), ('JRGB2', (680, 51), 0.0020), ('JSMB1', (424, 148), 0.0020), ('SYS_FAN2', (724, 364), 0.0021), ('DIP', (686, 150), 0.0018), ('HDMI', (178, 700), 0.0052)): txt('pcb_txt_' + t.lower(), t, *CP(*c_), 0.0009, sz, rot=(-math.pi / 2 if t == 'DIP' else 0.0))
txt('pcb_txt_cb', 'CORE BOOST', 0.1650, BH - 0.058, 0.0009, 0.0064, rot=-math.pi / 2); txt('pcb_txt_mb', 'MEMORY BOOST', 0.1715, BH - 0.058, 0.0009, 0.0064, rot=-math.pi / 2)
txt('pcb_txt_model', 'B650 GAMING PLUS WIFI', 0.118, BH - 0.2115, 0.0009, 0.0030)
# Bausteine: MOSFETs/Controller mit Anschlussbeinen und Lötstellen, Pin-1-Punkt, Laseraufdruck, weißer Bestückungsrahmen
def chip(n, u, v, w=0.005, h=0.005, legs=4, ol=True, quad=False, mark=None):
    box(f'pcb_ic{n}', (w, 0.0012, h), B(u, v, 0.0015), M['ic'], 0.0002); cyl(f'pcb_icp{n}', 0.0003, 0.0002, B(u - w * 0.35, v + h * 0.35, 0.0022), M['label'], rot=RX, verts=8)
    L_, S_ = [], []
    for q in range(legs):
        for sd in (1, -1):
            uu = u + (q - (legs - 1) / 2) * w * 0.86 / max(1, legs - 1) if legs > 1 else u
            L_.append(((0.00042, 0.0010, 0.0005), (uu, v + sd * (h / 2 + 0.0004), 0.00125))); S_.append(((0.0006, 0.0008, 0.00016), (uu, v + sd * (h / 2 + 0.0009), 0.0009)))
            if quad: vv = v + (q - (legs - 1) / 2) * h * 0.86 / max(1, legs - 1); L_.append(((0.0010, 0.00042, 0.0005), (u + sd * (w / 2 + 0.0004), vv, 0.00125))); S_.append(((0.0008, 0.0006, 0.00016), (u + sd * (w / 2 + 0.0009), vv, 0.0009)))
    boxes(f'pcb_icl{n}', L_, M['nickel']); boxes(f'pcb_ics{n}', S_, M['solder'])
    if mark: txt(f'pcb_icm{n}', mark, u, v - 0.0004, 0.0022, min(0.0013, w * 0.24), 'ic_mark')
    if ol: outline(n, u, v, w + (0.0034 if quad else 0.0016), h + 0.0036)
def coil(n, u, v, w=0.0062, t='R47'):
    boxes(f'pcb_coilp{n}', [((w * 0.34, w + 0.0016, 0.0003), (u - w * 0.28, v, 0.0010)), ((w * 0.34, w + 0.0016, 0.0003), (u + w * 0.28, v, 0.0010))], M['solder'])
    box(f'pcb_coil{n}', (w, 0.0030, w), B(u, v, 0.0025), M['choke'], 0.0007); txt(f'pcb_coilt{n}', t, u, v + 0.0002, 0.0042, w * 0.32, 'ic_mark'); outline(f'c{n}', u, v, w + 0.0014, w + 0.0026)
for k, (c_, w, h, lg, qd, mk) in enumerate((((478, 107), 0.0052, 0.0050, 4, 0, '4C029'), ((536, 107), 0.0052, 0.0050, 4, 0, '4C029'), ((600, 108), 0.0060, 0.0050, 4, 0, '4C029'), ((710, 168), 0.0052, 0.0066, 4, 0, '4C10B'), ((706, 216), 0.0052, 0.0062, 4, 0, '4C06B'), ((686, 341), 0.0050, 0.0064, 5, 0, 'MP28'), ((668, 725), 0.0050, 0.0050, 6, 1, 'NUC'), ((718, 830), 0.0050, 0.0062, 4, 0, '4C029'), ((703, 886), 0.0040, 0.0040, 4, 1, 'RT'),
        ((103, 688), 0.0050, 0.0062, 4, 0, '25Q'), ((222, 236), 0.0038, 0.0030, 3, 0, None), ((292, 708), 0.0044, 0.0040, 4, 1, 'ASM'), ((575, 830), 0.0046, 0.0052, 4, 0, '4C10'), ((620, 760), 0.0036, 0.0036, 4, 1, None), ((468, 885), 0.0040, 0.0036, 4, 0, None), ((668, 580), 0.0036, 0.0050, 5, 0, None))): chip(k, *CP(*c_), w, h, lg, True, bool(qd), mk)
for k, (c_, w, t) in enumerate((((668, 168), 0.0072, '1R0'), ((452, 778), 0.0062, 'R47'), ((508, 797), 0.0062, 'R47'), ((547, 828), 0.0062, '2R2'))): coil(k, *CP(*c_), w, t)
# Spulen und MOSFET-Reihe des Spannungswandlers, in der Lücke zwischen Kühlkörpern und Sockel sichtbar
for k in range(7): coil(f'v{k}', 0.0965 + k * 0.0082, BH - 0.0325, 0.0070, 'R22')
# SMD-Bauteile (Widerstände, Keramikkondensatoren) mit Metallkappen und Lötkehlen, reihenweise an den im Foto bestückten Feldern
import random as _rnd
_rg = _rnd.Random(650); _bd, _bc, _rs, _cap, _sol, _via = [], [], [], [], [], []
def smd(u, v, r, big):
    w, h = (0.0021, 0.0012) if big else (0.0012, 0.0006) if _rg.random() < 0.6 else (0.0016, 0.0008)
    t_ = 0.0010 if big else 0.0006; cap_ = _rg.random() < 0.55; e_ = w * 0.22
    def q(a, b_, t, du, dv, d, lst): lst.append(((b_, a, t) if r else (a, b_, t), (u + (dv if r else du), v + (du if r else dv), d)))
    q(w - 2 * e_, h, t_, 0, 0, 0.0009 + t_ / 2, _bc if cap_ else _rs)
    for sd in (1, -1): q(e_, h + 0.00004, t_ + 0.00004, sd * (w / 2 - e_ / 2), 0, 0.0009 + t_ / 2, _cap); q(e_ * 1.6, h * 1.25, 0.00012, sd * (w / 2 + e_ * 0.3), 0, 0.00086, _sol)
for (x0, x1, y0, y1, rows, cols, fill) in ((455, 640, 128, 150, 2, 17, 0.75), (690, 750, 90, 130, 3, 6, 0.6), (690, 752, 240, 290, 4, 6, 0.65), (655, 715, 285, 325, 4, 5, 0.6), (655, 700, 370, 400, 3, 4, 0.7), (655, 700, 555, 645, 8, 4, 0.7), (640, 750, 655, 715, 5, 9, 0.6), (640, 750, 735, 815, 7, 9, 0.5), (430, 640, 745, 770, 2, 16, 0.6), (420, 645, 800, 895, 8, 17, 0.55), (560, 650, 700, 760, 5, 8, 0.55), (660, 750, 850, 900, 4, 7, 0.6),
        (225, 330, 685, 730, 4, 9, 0.6), (120, 170, 660, 735, 5, 4, 0.5), (200, 245, 220, 250, 3, 5, 0.8), (380, 430, 60, 110, 4, 4, 0.5), (360, 420, 690, 740, 4, 5, 0.6)):
    for iy in range(rows):
        rot_ = _rg.random() < 0.4
        for ix in range(cols):
            if _rg.random() > fill: continue
            u, v = CP(x0 + (ix + 0.5) * (x1 - x0) / cols, y0 + (iy + 0.5) * (y1 - y0) / rows)
            if any(abs(u - a) < 0.0052 and abs(v - b_) < 0.0052 for a, b_ in _caps) : continue
            smd(u, v, rot_, _rg.random() < 0.15)
            if _rg.random() < 0.7: _via.append(((0.0005, 0.0005, 0.00008), (u + 0.0016, v - 0.0011, 0.00084)))
boxes('pcb_smc', _bc, M['ceramic']); boxes('pcb_smr', _rs, M['ic']); boxes('pcb_sme', _cap, M['nickel']); boxes('pcb_smsol', _sol, M['solder']); boxes('pcb_via', _via, M['solder'])
# Lötstellen der DIMM-Reihen und der durchgesteckten Bauteile (glänzende Punktreihen neben den Slots)
boxes('pcb_dimmsol', [((0.0004, 0.0009, 0.0002), (0.1830 + k * 0.0095, BH - 0.032 - q * 0.0017, 0.0009)) for k in (0, 1, 2, 3) for q in range(76)], M['solder'])
for k in range(4): box(f'pcb_sata{k}', (0.012, 0.007, 0.006), B(BW - 0.008, 0.03 + k * 0.009, 0.005), M['slot'], 0.0006)
for k in range(6): header(f'b{k}', 0.03 + k * 0.035, 0.008, False, 5)
cyl('pcb_cmos', 0.01, 0.0032, B(0.150, 0.060, 0.0026), M['nickel'], rot=RX, verts=40)
for e_, ue in enumerate((0.052, 0.074)):
    box('pcb_eps' + ('2' if e_ else ''), (0.018, 0.012, 0.009), B(ue, BH - 0.007, 0.008), M['slot'], 0.001)
for k in range(4): u, v = CP(752, 250 + k * 14); box(f'pcb_ezled{k}', (0.0016, 0.0008, 0.0010), B(u, v, 0.0013), M['ceramic'], 0.0002)
txt('pcb_txt_ez', 'EZ Debug LED', *CP(757, 275), 0.0009, 0.0021, rot=-math.pi / 2)
# 24-Pin-Buchse: Gehäuse mit Kammern und Rastnase, vergoldete Kontakte
box('atx24', (0.0105, 0.013, 0.052), B(BW - 0.0075, BH - 0.118, 0.008), M['slot'], 0.0008); box('atx24_latch', (0.0025, 0.009, 0.006), B(BW - 0.0008, BH - 0.118, 0.011), M['slot'], 0.0005)
boxes('atx24_pin', [((0.0030, 0.0032, 0.0002), (BW - 0.0100 + (k % 2) * 0.0048, BH - 0.1410 + (k // 2) * 0.0042, 0.0146)) for k in range(24)], M['ic'])
boxes('atx24_pinc', [((0.0010, 0.0010, 0.0003), (BW - 0.0100 + (k % 2) * 0.0048, BH - 0.1410 + (k // 2) * 0.0042, 0.0147)) for k in range(24)], M['gold'])
# DIMM-Slots mit Riegeln und Kontaktreihen; PCIe-Slots (oberer mit Stahlverstärkung)
for k in range(4):
    box(f'dimm{k}', (0.0068, 0.008, 0.142), B(0.179 + k * 0.0095, BH - 0.0965, 0.004), M['slot'], 0.0008)
    box(f'dimm_slit{k}', (0.0016, 0.0004, 0.133), B(0.179 + k * 0.0095, BH - 0.0965, 0.0081), M['ic'])
    box(f'dimm_latch{k}', (0.0066, 0.013, 0.008), B(0.179 + k * 0.0095, BH - 0.0245, 0.0085), M['slot'], 0.0012); box(f'dimm_latchg{k}', (0.0042, 0.0006, 0.0012), B(0.179 + k * 0.0095, BH - 0.0235, 0.0152), M['ic'])
box('pcie1', (0.09, 0.009, 0.0075), B(0.097, BH - 0.2015, 0.0045), M['slot'], 0.0008)
box('pcie1_armor', (0.091, 0.0095, 0.0085), B(0.097, BH - 0.2015, 0.0055), M['slot_steel'], 0.0006)
for k, v in enumerate((0.075, 0.035)): box(f'pcie{k + 2}', (0.09 if k else 0.025, 0.008, 0.006), B(0.097 if k else 0.065, v, 0.004), M['slot'], 0.0008)
# M.2- und Chipsatz-Kühlkörper: Platten mit diagonalen Fräsungen
BP('m2_1', [(0.060, BH - 0.2025), (0.1515, BH - 0.2025), (0.1560, BH - 0.196), (0.1560, BH - 0.1705), (0.060, BH - 0.1705)], 0.003, 0.0095, M['armor'], 0.001)
for k in range(2):                                  # Blitz-Symbol
    u = 0.066 + k * 0.0055; BP(f'm2_1_z{k}', [(u, BH - 0.1865), (u + 0.0024, BH - 0.1865), (u + 0.0100, BH - 0.1790), (u + 0.0076, BH - 0.1790)], 0.0095, 0.0097, M['label']); BP(f'm2_1_y{k}', [(u + 0.0045, BH - 0.1795), (u + 0.0105, BH - 0.1795), (u + 0.0175, BH - 0.1720), (u + 0.0151, BH - 0.1720), (u + 0.0090, BH - 0.1775), (u + 0.0062, BH - 0.1775)], 0.0095, 0.0097, M['label'])
dots('m2_1_dot', 0.1135, BH - 0.1775, 6, 3, 0.0048, 0.0045, 0.0097, 0.0010)
for k in range(4): slash(f'm2_1_h{k}', 0.1335 + k * 0.0052, BH - 0.1800, 0.0225, 0.0019 if k else 0.0032, 0.0095, 'slot' if k else 'label')
txt('m2_1_txt', 'LIGHTNING GEN 4', 0.0870, BH - 0.1905, 0.0098, 0.0044); txt('m2_1_txt2', 'msi', 0.1080, BH - 0.1975, 0.0098, 0.0088, 'label_hi')
for k, (u, v) in enumerate(((0.0635, BH - 0.1735), (0.0635, BH - 0.1995))): cyl(f'm2_1_scr{k}', 0.0022, 0.0006, B(u, v, 0.0097), M['heat_hi'], rot=RX, verts=20)
BP('m2_2', [(0.066, 0.012), (0.150, 0.012), (0.156, 0.018), (0.156, 0.028), (0.066, 0.028)], 0.003, 0.009, M['armor'], 0.001)
for k in range(4): slash(f'm2_2_g{k}', 0.10 + k * 0.006, 0.020, 0.018, 0.0022, 0.009, 'slot')
BP('chipset', [(0.168, 0.030), (0.215, 0.030), (0.222, 0.038), (0.222, 0.092), (0.214, 0.104), (0.168, 0.104), (0.163, 0.098), (0.163, 0.036)], 0.003, 0.014, M['armor'], 0.0014)
for k in range(5): slash(f'chipset_line{k}', 0.176 + k * 0.0062, 0.090, 0.028, 0.0022 if k != 2 else 0.0034, 0.0139, 'slot' if k != 2 else 'label')
dots('chipset_dot', 0.194, 0.066, 5, 3, 0.0048, 0.0045, 0.0141); txt('chipset_txt', 'GAMING PLUS', 0.192, 0.046, 0.0142, 0.0046)
# ================= Arbeitsspeicher: 2 × DDR5 (A2/B2), Kühlkörper mit kantiger Oberkante =================
RL = 0.133
prof = [(0.0, -RL / 2), (0.03, -RL / 2), (0.034, -RL / 2 + 0.01), (0.034, -0.03), (0.031, -0.022), (0.031, 0.024), (0.034, 0.032), (0.034, RL / 2 - 0.006), (0.031, RL / 2), (0.0, RL / 2)]
RAMS = (0, 1, 2, 3) if int(CFG['ram'].get('count', 2)) >= 4 else (1, 3)
for k in RAMS:
    u = 0.179 + k * 0.0095; o0 = Vector(B(u, BH - 0.0965, 0.008))
    box(f'ram{k}', (0.0018, 0.03, RL - 0.004), B(u, BH - 0.0965, 0.022), M['pcb'], 0.0004)
    for s in (-1, 1):
        prism_w(f'ram{k}_side{"lr"[s > 0]}', prof, s * 0.0012, s * 0.0028, o0, (0, -1, 0), (0, 0, 1), (1, 0, 0), M['ram'], 0.0006)
        inset = [(0.006, -0.05), (0.024, -0.05), (0.028, -0.042), (0.028, 0.02), (0.022, 0.026), (0.006, 0.026)]
        prism_w(f'ram{k}_panel{"lr"[s > 0]}', inset, s * 0.0028, s * 0.0034, o0, (0, -1, 0), (0, 0, 1), (1, 0, 0), M['heat_dark'], 0.0004)
        prism_w(f'ram{k}_acc{"lr"[s > 0]}', [(0.008, 0.032), (0.0095, 0.032), (0.026, 0.05), (0.0245, 0.05)], s * 0.0028, s * 0.0033, o0, (0, -1, 0), (0, 0, 1), (1, 0, 0), M['heat_hi'])
        for q in range(5):                         # feine Kühlrippen in der oberen Kante
            prism_w(f'ram{k}_rib{"lr"[s > 0]}{q}', [(0.0315, -0.018 + q * 0.0085), (0.0335, -0.018 + q * 0.0085), (0.0335, -0.0145 + q * 0.0085), (0.0315, -0.0145 + q * 0.0085)], s * 0.0028, s * 0.0031, o0, (0, -1, 0), (0, 0, 1), (1, 0, 0), M['heat_hi'])
    box(f'ram{k}_top', (0.0062, 0.0035, RL - 0.012), B(u, BH - 0.0965 + 0.003, 0.0405), M['heat_dark'], 0.0008)
    box(f'ram{k}_line', (0.0008, 0.0004, RL - 0.02), B(u - 0.0027, BH - 0.0965, 0.0424), M['heat_hi'])
    label(f'ram{k}_txt', 'FURY  BEAST', B(u + 0.00345, BH - 0.1145, 0.03), (0, math.pi / 2, 0), 0.0048, M['label'])   # Kingston FURY Beast
    label(f'ram{k}_txt5', 'DDR5', B(u + 0.00345, BH - 0.0615, 0.03), (0, math.pi / 2, 0), 0.0048, M['label'])
    label(f'ram{k}_edge', 'FURY', B(u, BH - 0.121, 0.0424), (math.pi / 2, -math.pi / 2, 0), 0.0050, M['label_hi']); label(f'ram{k}_edge5', 'DDR5', B(u, BH - 0.052, 0.0424), (math.pi / 2, -math.pi / 2, 0), 0.0046, M['label_hi'])
    box(f'ram{k}_gold', (0.0019, 0.0035, RL - 0.012), B(u, BH - 0.0965, 0.0055), M['gold'])
PX, PZ = 0.121, BH - 0.0997
RADLEN = RADN * (RADFAN / 1000 + 0.005) + 0.03
if AIO:
    # ================= AIO: Pumpe mit rundem Display, Drehanschlüsse, geflochtene Schläuche, Radiator =================
    prism_w('pump_base', octagon(0.078, 0.012), 0.004, 0.015, B(PX, PZ, 0), EU, EV, ED, M['pump'], 0.002)
    cyl('pump', 0.0372, 0.022, B(PX, PZ, 0.026), M['pump'], rot=RX, verts=96)
    cyl('pump_rim', 0.0375, 0.0052, B(PX, PZ, 0.0394), M['bronze'], rot=RX, verts=128, r2=0.0292)
    cyl('pump_rimb', 0.0375, 0.0008, B(PX, PZ, 0.0366), M['heat_hi'], rot=RX, verts=128)
    cyl('pump_rim2', 0.0352, 0.0012, B(PX, PZ, 0.0158), M['heat_hi'], rot=RX, verts=96)
    for j, sv_ in enumerate((1, -1)):
        box(f'pump_bar{j}', (0.1, 0.006, 0.011), B(PX, PZ + sv_ * 0.0425, 0.012), M['pump'], 0.002)
        for k, du in enumerate((-0.043, 0.043)):
            cyl(f'pump_screw{j}{k}', 0.0050, 0.010, B(PX + du, PZ + sv_ * 0.0425, 0.017), M['slot'], rot=RX, verts=28)
            cyl(f'pump_screwc{j}{k}', 0.0049, 0.0016, B(PX + du, PZ + sv_ * 0.0425, 0.0226), M['copper'], rot=RX, verts=36, r2=0.0043)
            for q_ in (0.785, -0.785): box(f'pump_screwx{j}{k}{q_ > 0}', (0.0048, 0.0004, 0.0011), B(PX + du, PZ + sv_ * 0.0425, 0.0235), M['slot'], rot=(0, q_, 0))
        for k, du in enumerate((-0.021, 0.021)): cyl(f'pump_bscrew{j}{k}', 0.0026, 0.0012, B(PX + du, PZ + sv_ * 0.0425, 0.0181), M['heat_hi'], rot=RX, verts=20)
    box('pump_fitblock', (0.014, 0.022, 0.05), B(PX + 0.034, PZ, 0.027), M['pump'], 0.003)
    disp = cyl('pump_display', 0.0286, 0.0012, B(PX, PZ, 0.0418), M['display'], rot=RX, verts=96); disp['display'] = 1
    for i, dv in enumerate((0.012, -0.012)):
        cyl(f'pump_fit{i}', 0.0062, 0.012, B(PX + 0.0415, PZ + dv, 0.028), M['pump'], rot=RY, verts=32)
        cyl(f'pump_fith{i}', 0.0082, 0.003, B(PX + 0.0365, PZ + dv, 0.028), M['pump'], rot=RY, verts=6)   # Sechskant am Pumpengehäuse
        # Winkelanschluss (Fotos): kurzer Stutzen zur Seite, 90°-Bogen nach vorne, schwarze Hülse; der Schlauch läuft VOR dem RAM vorbei
        _bx, _by, _bz = B(PX + 0.048, PZ + dv, 0.028)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=20, radius=0.0070, location=(_bx, _by, _bz)); _sp = bpy.context.object; _sp.name = f'pump_fite{i}'
        for _c in list(_sp.users_collection): _c.objects.unlink(_sp)
        col.objects.link(_sp); _sp.data.materials.append(M['pump'])
        for _pl in _sp.data.polygons: _pl.use_smooth = True
        cyl(f'pump_fitl{i}', 0.0070, 0.010, (_bx, _by - 0.005, _bz), M['pump'], rot=RX, verts=40)
        cyl(f'pump_fitk{i}', 0.0078, 0.0016, (_bx, _by - 0.0088, _bz), M['slot'], rot=RX, verts=40)
        cyl(f'pump_fits{i}', 0.0074, 0.0085, (_bx, _by - 0.0135, _bz), M['slot'], rot=RX, verts=40)
    if RADPOS == 'front':
        RX0 = L / 2 - 0.045; RCZ = (SH + Hh) / 2 + 0.01
        box('radiator', (0.024, 0.12, RADLEN - 0.035), P(RX0, -0.005, RCZ), M['rad'], 0.002)
        for k in range(2): box(f'radiator_tank{k}', (0.03, 0.124, 0.018), P(RX0, -0.005, RCZ + (k * 2 - 1) * (RADLEN / 2 - 0.009)), M['plastic'], 0.003)
        nf = int((RADLEN - 0.05) / 0.0015)
        slabs('rad_fin0', [((0.0225, 0.116, 0.0003), P(RX0 + 0.0012, -0.005, RCZ - (RADLEN - 0.05) / 2 + k * 0.0015)) for k in range(nf)], M['fin'])
        slabs('rad_fin_ch', [((0.0232, 0.0018, RADLEN - 0.045), P(RX0 + 0.0013, -0.005 - 0.0525 + k * 0.0105, RCZ)) for k in range(11)], M['rad'])   # flache Wasserkanäle zwischen den Lamellen
        ports = [P(RX0 - 0.019, -0.035 + k * 0.024, RCZ - RADLEN / 2 + 0.009) for k in range(2)]; prot = RY
    else:
        RADZ = Hh - (0.019 if PANO else 0.04); RX0 = (0.003 if PANO else 0.042) + (0.0 if RADN == 2 else -0.04)   # Foto: Radiator vorne bündig, CPU-Stromstecker hinten frei
        box('radiator', (RADLEN - 0.035, 0.12, 0.024), P(RX0, -0.005, RADZ), M['rad'], 0.002)
        for k in range(2): box(f'radiator_tank{k}', (0.018, 0.124, 0.03), P(RX0 + (k * 2 - 1) * (RADLEN / 2 - 0.009), -0.005, RADZ), M['plastic'], 0.003)
        nf = int((RADLEN - 0.05) / 0.0015)
        slabs('rad_fin0', [((0.0003, 0.116, 0.0225), P(RX0 - (RADLEN - 0.05) / 2 + k * 0.0015, -0.005, RADZ - 0.0012)) for k in range(nf)], M['fin'])
        slabs('rad_fin_ch', [((RADLEN - 0.045, 0.0018, 0.0232), P(RX0, -0.005 - 0.0525 + k * 0.0105, RADZ - 0.0013)) for k in range(11)], M['rad'])   # flache Wasserkanäle zwischen den Lamellen
        ports = [P(RX0 + RADLEN / 2 - 0.009, (0.022, -0.036)[k] if PANO else -0.035 + k * 0.024, RADZ - 0.019) for k in range(2)]; prot = (0, 0, 0)
    for k, pp in enumerate(ports):
        cyl(f'radiator_port{k}', 0.006, 0.012, pp, M['nickel'], rot=prot, verts=32)
        cyl(f'radiator_porth{k}', 0.0074, 0.003, pp, M['nickel'], rot=prot, verts=6)   # Sechskant der Anschlussverschraubung
    for i, dv in enumerate((0.012, -0.012)):
        x0, y0, z0 = B(PX + 0.05, PZ + dv, 0.028); xe, ye, ze = ports[i]
        if RADPOS == 'front':
            xe -= 0.008; mid = ((x0 + xe) / 2, y0 - 0.025, z0 - 0.02 - i * 0.01)
            pts = [(x0, y0, z0), mid, (xe - 0.02, ye - 0.01, ze + 0.04), (xe, ye, ze)]
        else:
            ze -= 0.007; yh = MBY - 0.058                                   # über dem RAM (Oberkante d ≈ 42 mm)
            pts = fillet([(x0, y0, z0), (x0 + 0.012, y0, z0), (x0 + 0.034, yh, z0), (BX0 + BW, yh, z0), (xe - 0.055, ye, z0), (xe, ye, z0), (xe, ye, ze)],
                         [0.018, 0.018, 0.03, 0.03, 0.045])
        if PANO and RADPOS == 'top':                    # natürlicher Verlauf nach Foto: hängt leicht durch, große Radien, vorne nach oben zum Radiator
            xb, yb = x0 - 0.002, y0                          # Bogenmitte des Winkelanschlusses
            st = lambda dz: [(xb, yb - 0.0125, z0), (xb, yb - 0.0185, z0), (xb + 0.0022, yb - 0.0255, z0 - dz * 0.2), (xb + 0.0085, yb - 0.0312, z0 - dz * 0.5), (xb + 0.0175, yb - 0.0335, z0 - dz)]
            pts = (st(0.0008) + [(-0.010, 0.0155, 0.3440), (0.014, 0.0160, 0.3415), (0.048, 0.0170, 0.3335), (0.088, 0.016, 0.3275), (0.119, 0.018, 0.3445), (0.1335, 0.021, 0.382), (xe, ye, ze - 0.018), (xe, ye, ze)] if i == 0 else
                   st(0.0006) + [(-0.010, 0.0150, 0.3200), (0.014, 0.0125, 0.3195), (0.044, 0.0060, 0.3180), (0.088, -0.010, 0.3150), (0.127, -0.027, 0.3340), (0.1445, -0.035, 0.376), (xe + 0.001, ye, ze - 0.02), (xe, ye, ze)])
        _t = curve(f'tube{i}', pts, 0.0060, M['braid'], res=8)
        if len(pts) > 9: _t.data.resolution_u = 2
        cyl(f'tube_ferr{i}', 0.0074, 0.012, (xe, ye, ze + (0.002 if RADPOS != 'front' else 0)), M['nickel'], verts=32, rot=prot)
        if not (PANO and RADPOS == 'top'): cyl(f'tube_ferrp{i}', 0.0074, 0.01, (x0 - 0.002, y0, z0), M['nickel'], rot=RY, verts=32)
        if RADPOS != 'front':
            for q in range(3): cyl(f'tube_ferrg{i}{q}', 0.0076, 0.0006, (xe, ye, ze - 0.0015 + q * 0.0028), M['slot'], verts=32, rot=prot)   # Pressrillen der Hülse
else:
    # ================= Luftkühler: Lamellenturm mit Heatpipes, Deckel und Lüfter (Slot 6) =================
    CX0, CY0, CZ0 = B(PX, PZ, 0.0)
    prism_w('cooler_base', octagon(0.04, 0.008), 0.003, 0.012, B(PX, PZ, 0), EU, EV, ED, M['nickel'], 0.001)
    TW, TD, TH = 0.125, 0.06, 0.15                    # Breite (x), Tiefe zur Glasseite (y), Höhe (z)
    ty = MBY - 0.02 - TD / 2
    for k in range(46): box(f'cooler_fin{k}', (TW, TD, 0.0004), (CX0, ty, CZ0 - TH / 2 + 0.004 + k * 0.0032), M['fin'])
    box('cooler_cap', (TW + 0.002, TD + 0.002, 0.008), (CX0, ty, CZ0 + TH / 2 + 0.006), M['heat_dark'], 0.002)
    box('cooler_cap_line', (TW - 0.02, 0.0012, 0.002), (CX0, ty - TD / 2 - 0.0012, CZ0 + TH / 2 + 0.006), M['heat_hi'])
    for k in range(4):
        xa = CX0 - 0.03 + k * 0.02
        curve(f'cooler_pipe{k}', [(xa, MBY - 0.012, CZ0 - 0.005), (xa, ty - 0.01, CZ0 - TH / 2 - 0.006), (xa, ty - 0.012, CZ0 + TH / 2 - 0.004)], 0.003, M['nickel'], res=4)
# ================= Grafikkarte: Gainward RTX 4070 SUPER Ghost (269,1 × 131,8 × 40,1 mm, exakt 2 Slots, zwei Lüfter, 4 Heatpipes,
# Kunststoff-Backplate mit Luftausschnitt, 3× DP 1.4a + 1× HDMI 2.1a, 16-Pin 12VHPWR). Kante zur Glasseite nach Foto des Benutzers:
# oben offene Kühlrippen, unten Blende mit weiß leuchtendem Sechseckrahmen „GEFORCE RTX“ (fest, nicht steuerbar), Stromstecker links davon.
GL, GD, GT = 0.269, 0.130, 0.040
GZ = BH - 0.2015 - 0.0155                             # Platine der Karte auf Höhe des Slots
gx0 = (0.056 - GL / 2) if PANO else -L / 2 + 0.012 + GL / 2 + 0.002; gy0 = MBY - 0.0095 - GD / 2; gz0 = Z0 + BZ0 + GZ
def G(x, y, z): return (gx0 + x, gy0 + y, gz0 + z)
GO = Vector(G(0, 0, 0)); EX, EYv, EZ = (1, 0, 0), (0, 1, 0), (0, 0, 1)
ys = -GD / 2                                      # Kante zur Glasseite
outline = [(-GL / 2, -GD / 2 + 0.004), (GL / 2 - 0.02, -GD / 2 + 0.004), (GL / 2, -GD / 2 + 0.024), (GL / 2, GD / 2 - 0.006), (-GL / 2, GD / 2 - 0.006)]
bpl = prism_w('gpu_backplate', outline, GT / 2 - 0.0025, GT / 2, GO, EX, EYv, EZ, M['gpu_bp'], 0.0012)
_bc = prism_w('gpu_bp_cut', [(GL / 2 - 0.075, -0.035), (GL / 2 - 0.022, -0.035), (GL / 2 - 0.014, -0.02), (GL / 2 - 0.014, 0.045), (GL / 2 - 0.075, 0.045)], GT / 2 - 0.01, GT / 2 + 0.01, GO, EX, EYv, EZ, M['gpu_bp'])
_bc.hide_render = True; _bc.hide_viewport = True; _bc['deco'] = 1                 # Luftausschnitt über dem Kühlkörperende
_mo = bpl.modifiers.new('cut', 'BOOLEAN'); _mo.object = _bc; _mo.operation = 'DIFFERENCE'; bpl.modifiers.move(len(bpl.modifiers) - 1, 0)
_nc = box('gpu_bp_notch', (0.03, 0.016, 0.02), G(-GL / 2 + 0.49 * GL, -GD / 2 + 0.004, GT / 2), M['gpu_bp']); _nc.hide_render = True; _nc.hide_viewport = True; _nc['deco'] = 1
_mo = bpl.modifiers.new('notch', 'BOOLEAN'); _mo.object = _nc; _mo.operation = 'DIFFERENCE'; bpl.modifiers.move(len(bpl.modifiers) - 1, 0)
for k in range(6):                                # schräge Stege über dem Kühlkörperende, versetzt geknickt (Foto)
    for q_, (dx_, dy_, ln_) in enumerate(((0.012, 0.0, 0.034), (-0.018, -0.006, 0.030))):
        o = box(f'gpu_bp_rib{k}{q_}', (ln_, 0.0032, 0.0024), G(GL / 2 - 0.045 + dx_, -0.030 + k * 0.0145 + dy_, GT / 2 - 0.0012), M['gpu_bp'], 0.0005); o.rotation_euler = (0, 0, 0.42)
    box(f'gpu_bp_link{k}', (0.010, 0.0032, 0.0024), G(GL / 2 - 0.0485, -0.0335 + k * 0.0145, GT / 2 - 0.0012), M['gpu_bp'], 0.0005)
for k in range(7):                                # flache Zierkanten auf der Backplate
    o = box(f'gpu_bp_line{k}', (0.030 - (k % 3) * 0.006, 0.0009, 0.0004), G(-0.020 + k * 0.011, -0.036 + (k % 4) * 0.020, GT / 2 + 0.0001), M['gpu_dark'], 0.0001); o.rotation_euler = (0, 0, 0.42)
label('gpu_bp_txt', 'GEFORCE RTX', G(-GL / 2 + 0.030, -0.006, GT / 2 + 0.0002), (0, 0, math.pi / 2), 0.0125, M['label'])
box('gpu_bp_sticker', (0.034, 0.014, 0.0003), G(-GL / 2 + 0.060, 0.034, GT / 2 + 0.0002), M['label'])
for k, (x, y) in enumerate(((-0.11, 0.04), (-0.11, -0.04), (0.06, 0.05), (0.06, -0.045), (-0.03, 0.0), (-0.03, 0.03), (-0.03, -0.03))): cyl(f'gpu_bp_screw{k}', 0.0021, 0.001, G(x, y, GT / 2 + 0.0004), M['heat_hi'], verts=20)
box('gpu_pcb', (GL - 0.085, GD - 0.01, 0.0016), G(-0.0425, 0.0, GT / 2 - 0.0045), M['pcb'])
for k in range(110): box(f'gpu_fin{k}', (0.00045, GD - 0.014, 0.02), G(-GL / 2 + 0.012 + k * 0.0022, 0.003, 0.003), M['fin'])
PXC = -GL / 2 + 0.492 * GL                         # 16-Pin-Stecker (Foto: direkt links vom Leuchtrahmen, in einer Aussparung der Backplate)
for k in range(4):                                # vier Heatpipes längs durch den Kühlkörper (Foto: unter dem Backplate-Ausschnitt sichtbar)
    yk = -0.033 + k * 0.022
    curve(f'gpu_pipe{k}', [G(-0.09, yk, 0.004), G(0.02, yk, 0.004), G(GL / 2 - 0.016, yk, 0.004)], 0.003, M['nickel'], res=2)
shroud = [(-GL / 2, -GD / 2), (GL / 2 - 0.022, -GD / 2), (GL / 2, -GD / 2 + 0.022), (GL / 2, GD / 2 - 0.012), (GL / 2 - 0.012, GD / 2), (-GL / 2, GD / 2)]
sh = prism_w('gpu_shroud', shroud, -GT / 2, -GT / 2 + 0.012, GO, EX, EYv, EZ, M['gpu'], 0.0032)   # gerundete Kanten (Foto)
for k, fx in enumerate((-0.062, 0.06)):
    cut = cyl(f'gpu_cut{k}', 0.047, 0.05, G(fx, 0.002, -GT / 2), M['gpu']); cut.hide_render = True; cut['deco'] = 1
    mo = sh.modifiers.new(f'c{k}', 'BOOLEAN'); mo.object = cut; mo.operation = 'DIFFERENCE'; sh.modifiers.move(len(sh.modifiers) - 1, 0)
    root = bpy.data.objects.new(f'gpu_fanroot{k}', None); col.objects.link(root); root.location = G(fx, 0.002, -GT / 2 + 0.006); root.rotation_euler = (math.pi, 0, 0)
    for b in range(11):
        bl = blade(f'gpu_fan{k}_bl{b}', 0.016, 0.044, b / 11 * 2 * math.pi, 0.42, 0.007, 0.0016, 0.0011, M['gpu_blade'], sweep=0.45); bl.parent = root
    hb = cyl(f'gpu_fan{k}_hub', 0.0165, 0.008, (0, 0, 0.001), M['gpu_dark'], verts=48); hb.parent = root
    hc = cyl(f'gpu_fan{k}_cap', 0.012, 0.002, (0, 0, 0.0055), M['hub_cap'], verts=48); hc.parent = root
    rr = cyl(f'gpu_fan{k}_ring', 0.0475, 0.0016, (0, 0, -0.0045), M['gpu_acc'], verts=96, r2=0.0485); rr.parent = root
EXd = (1, 0, 0); EZd = (0, 0, 1); EY_ = (0, 1, 0)
WX0 = GL / 2 - 0.022                              # vorderes Endstück mit Querrillen
low = [(-GL / 2, -GT / 2), (WX0, -GT / 2), (WX0, 0.002), (-GL / 2, 0.002)]
prism_w('gpu_edge_low', low, -0.0035, 0.0, G(0, ys, 0), EXd, EZd, EY_, M['gpu_dark'], 0.0012)
prism_w('gpu_edge_rail', [(-GL / 2, GT / 2 - 0.0045), (WX0, GT / 2 - 0.0045), (WX0, GT / 2 - 0.0025), (-GL / 2, GT / 2 - 0.0025)], -0.002, 0.0, G(0, ys, 0), EXd, EZd, EY_, M['gpu_dark'], 0.0004)
prism_w('gpu_window', [(WX0, -GT / 2), (GL / 2 - 0.01, -GT / 2), (GL / 2, -GT / 2 + 0.01), (GL / 2, GT / 2 - 0.0025), (WX0, GT / 2 - 0.0025)], -0.0045, 0.0, G(0, ys, 0), EXd, EZd, EY_, M['gpu'], 0.001)
for k in range(6): box(f'gpu_slat{k}', (0.017, 0.0016, 0.0018), G(WX0 + 0.0095, ys - 0.0052, -GT / 2 + 0.006 + k * 0.0055), M['gpu_dark'], 0.0004)
for k in range(26):
    o = box(f'gpu_eslot{k}', (0.0016, 0.0012, 0.008), G(-GL / 2 + 0.022 + k * 0.0042, ys - 0.0036, -0.009), M['slot'], 0.0002); o.rotation_euler = (0, 0.55, 0)
box('gpu_line', (WX0 + GL / 2 - 0.01, 0.0008, 0.0012), G((WX0 - GL / 2) / 2, ys - 0.0038, -GT / 2 + 0.003), M['gpu_acc'])
# Leuchtrahmen: gestrecktes Sechseck, innen dunkler Diffusor mit silbernem Schriftzug (leuchtet nicht, nur der Rahmen)
# Maße aus drei Fotos: 97 × 18,5 mm, links Spitze, rechts schräg nach innen; Schriftzug 75 mm breit, Buchstaben 10,5 mm hoch
EL0, EL1, EZc, EH = 0.0060, 0.1065, -0.0065, 0.0185
_ef = [(EL0, EZc), (EL0 + 0.0088, EZc + EH / 2), (EL1, EZc + EH / 2), (EL1 - 0.0165, EZc - EH / 2), (EL0 + 0.0070, EZc - EH / 2)]
prism_w('gpu_bar', [((x - 0.055) * 0.985 + 0.055, (z - EZc) * 0.93 + EZc) for x, z in _ef][::-1], -0.0042, -0.0032, G(0, ys, 0), EXd, EZd, EY_, M['gpu_bar'], 0.0002)
prism_w('gpu_bezel', [((x - 0.055) * 1.035 + 0.055, (z - EZc) * 1.16 + EZc) for x, z in _ef][::-1], -0.0036, -0.0030, G(0, ys, 0), EXd, EZd, EY_, M['gpu_dark'], 0.0004)
for q in range(5):
    (xa, za), (xb, zb) = _ef[q], _ef[(q + 1) % 5]; ln = math.hypot(xb - xa, zb - za)
    o = box(f'gpu_led_{q}', (ln + 0.0014, 0.0018, 0.0019), G((xa + xb) / 2, ys - 0.0046, (za + zb) / 2), M['gpu_led'], 0.0005); o.rotation_euler = (0, -math.atan2(zb - za, xb - xa), 0); o['fixedled'] = 1
label('gpu_txt', 'GEFORCE RTX', G((EL0 + EL1) / 2 - 0.0035, ys - 0.0045, EZc), (math.pi / 2, 0, 0), 0.0152, M['label_gpu'])
# Slotblende (2 Slots): unten 3× DisplayPort + 1× HDMI, oben Lüftungsschlitze
box('gpu_bracket', (0.0018, GD + 0.008, 0.042), G(-GL / 2 - 0.0012, 0.004, 0.0), M['slot_steel'], 0.0005)
for k, (y, w, hh) in enumerate(((-0.036, 0.0165, 0.0065), (-0.014, 0.0165, 0.0065), (0.008, 0.0165, 0.0065), (0.03, 0.015, 0.0055))):   # 3× DP, HDMI
    box(f'gpu_port{k}', (0.0025, w, hh), G(-GL / 2 - 0.0028, y, 0.009), M['slot'], 0.0006)
for k in range(9): cyl(f'gpu_bvent{k}', 0.0042, 0.0026, G(-GL / 2 - 0.0026, -0.044 + k * 0.0105, -0.009), M['slot'], rot=RY, verts=6)
# 16-Pin-Buchse (12VHPWR) an der Glasseite, Stecker zeigt zur Scheibe
box('gpu_power', (0.0195, 0.008, 0.0092), G(PXC, ys - 0.004, 0.0085), M['slot'], 0.0008)
box('gpu_plug', (0.0215, 0.012, 0.0108), G(PXC, ys - 0.014, 0.0085), M['plastic'], 0.0012)
for q in range(6): box(f'gpu_plug_rib{q}', (0.0005, 0.0085, 0.0003), G(PXC - 0.0082 + q * 0.0033, ys - 0.0145, 0.0085 + 0.0055), M['slot'])   # Kammerteilung des Steckers
box('gpu_plug_latch', (0.006, 0.006, 0.002), G(PXC, ys - 0.012, 0.0085 + 0.0062), M['plastic'], 0.0005)
if CFG['gpu'].get('mount') == 'vertical':
    # Vertikale Montage: Karte um 90° gedreht, Lüfter zur Glasseite, auf einer Halterung parallel zur Seitenwand
    groot = bpy.data.objects.new('gpu_root', None); col.objects.link(groot); groot.location = GO
    for o in list(col.objects):
        if o.name.startswith('gpu') and o is not groot and o.parent is None:
            mw = o.matrix_world.copy(); o.parent = groot; o.matrix_parent_inverse = groot.matrix_world.inverted(); o.matrix_world = mw
    groot.rotation_euler = (-math.pi / 2, 0, 0); groot.location = (gx0 + 0.02, -Wd / 2 + 0.06, Z0 + SH + 0.03 + GD / 2 + 0.01)
    bpy.context.view_layer.update()
    box('gpu_vbracket', (GL - 0.02, 0.004, 0.012), (gx0 + 0.02, -Wd / 2 + 0.06 + GT / 2 + 0.01, Z0 + SH + 0.024), M['slot_steel'], 0.001)
    curve('gpu_riser', [B(0.085, BH - 0.2, 0.006), B(0.085, BH - 0.24, 0.03), (gx0 + 0.02 - GL / 2 + 0.06, -Wd / 2 + 0.06 + GT / 2, Z0 + SH + 0.04)], 0.0035, M['slot'], res=2)
bpy.context.view_layer.update()
def _gw(o):
    return tuple(bpy.data.objects['gpu_plug'].matrix_world @ Vector(o)) if CFG['gpu'].get('mount') == 'vertical' else None
if CFG['gpu'].get('mount') == 'vertical':
    pl = bpy.data.objects['gpu_plug'].matrix_world
    for s_ in range(2):
        dx = (s_ - 0.5) * 0.0088
        curve(f'pcie_cable{s_}', [tuple(pl @ Vector((dx, -0.006, 0))), tuple(pl @ Vector((dx, -0.03, -0.01))), (BX0 + BW + 0.02, MBY - 0.01, Z0 + SH + 0.03), (BX0 + BW + 0.03, MBY + 0.004, Z0 + SH + 0.02)], 0.0042, M['braid_s'], res=4)
else:
    for s_ in range(16):
        dx = (s_ % 8 - 3.5) * 0.0022; dz = (s_ // 8 - 0.5) * 0.0030; kx = s_ % 8 - 3.5
        curve(f'pcie_cable{s_}', [G(PXC + dx, ys - 0.012, 0.0085 + dz), G(PXC + dx * 1.05 - 0.003, ys - 0.021, 0.0080 + dz), G(PXC - 0.019 + kx * 0.0012, ys - 0.0275 + dz, 0.0030 + kx * 0.0020), G(PXC - 0.030 + kx * 0.0019, ys - 0.026 + dz, -0.014 + kx * 0.0010),
                                  G(PXC - 0.027 + kx * 0.0019, ys - 0.020 + dz, -0.034 + kx * 0.0006), G(PXC - 0.010 + kx * 0.0008, ys - 0.008 + dz, -0.046 - kx * 0.0016), G(PXC + 0.020, ys + 0.010 + dz, -0.052 - kx * 0.0017),
                                  P(0.012 + kx * 0.0014, -Wd / 2 + 0.046 + dz * 1.4, SH + 0.018), P(0.012 + kx * 0.0014, -Wd / 2 + 0.046 + dz * 1.4, SH - 0.03)], 0.00105, M['braid_s'], res=3)
    for q_ in range(2): box(f'gpu_comb{q_}', (0.0205, 0.0062, 0.0026), G(PXC - 0.0285 + q_ * 0.0045, ys - 0.026 + q_ * 0.006, -0.012 - q_ * 0.022), M['plastic'], 0.0008)
# Dünne Leitungen (Foto): Pumpenkabel nach hinten, Lüfter-/RGB-Leitungen rechts neben dem Board nach unten
if PANO:
    _pu = B(PX, PZ, 0.02)
    curve('atx_cable90', [(_pu[0] - 0.036, _pu[1] - 0.004, _pu[2] - 0.017), (_pu[0] - 0.058, _pu[1] - 0.012, _pu[2] - 0.0225), (_pu[0] - 0.090, _pu[1] - 0.010, _pu[2] - 0.0235), (-0.205, 0.052, _pu[2] - 0.022)], 0.0013, M['slot'], res=3)
    _h1, _h2 = B(*CP(727, 335), 0.012), B(*CP(500, 62), 0.012)
    curve('atx_cable91', [_h1, (_h1[0] + 0.004, _h1[1] - 0.006, _h1[2] + 0.02), (0.021, 0.064, 0.408), (0.026, 0.074, 0.375), (0.031, 0.080, 0.33), (0.033, 0.082, 0.25), (0.030, 0.082, 0.17), (0.034, 0.083, 0.128)], 0.0011, M['slot'], res=3)
    curve('atx_cable92', [_h2, (_h2[0] - 0.004, _h2[1] - 0.012, _h2[2] - 0.004), (_h2[0] - 0.018, _h2[1] - 0.010, _h2[2] - 0.012), (_h2[0] - 0.030, _h2[1] + 0.004, _h2[2] - 0.006), (_h2[0] - 0.034, 0.070, 0.436)], 0.0012, M['slot'], res=3)
x, y, z = B(BW - 0.0075, BH - 0.118, 0.016)
for s in range(6): curve(f'atx_cable{s}', [(x, y, z - 0.022 + s * 0.0088), (x + 0.018, y - 0.004, z - 0.022 + s * 0.0088), (x + 0.03, MBY + 0.007, z - 0.02 + s * 0.0078)], 0.0032, M['braid_s'], res=3)
for e_, ue in enumerate((0.052, 0.074)):
    box(f'eps_plug{e_}', (0.019, 0.013, 0.011), B(ue, BH - 0.005, 0.0185), M['plastic'], 0.001)
    x, y, z = B(ue, BH - 0.007, 0.014)
    for s in range(8):
        dx_ = (s % 4 - 1.5) * 0.0042; dd = (s // 4 - 0.5) * 0.0042
        curve(f'eps_cable{e_ * 8 + s}', [(x + dx_, y + dd, z + 0.009), (x + dx_, y + dd - 0.003, z + 0.0145), (x + dx_ * 1.1 - 0.006, y + dd + 0.006, z + 0.0175), (x + dx_ - 0.02, MBY + 0.008 + dd, z + 0.015)], 0.0012, M['braid_s'], res=3)
# ================= Lüfter: achteckiger Rahmen mit Lichtkanten, geschwungene Blätter, Infinity-Nabe =================
NSEG = 24; FANS = []
DAGGER = lambda A, W: [(A, 0), (A - 0.008, W), (A - 0.013, W * 0.62), (-A + 0.013, W * 0.62), (-A + 0.008, W), (-A, 0), (-A + 0.008, -W), (-A + 0.013, -W * 0.62), (A - 0.013, -W * 0.62), (A - 0.008, -W)]
RECTW = lambda A, W: [(A, W - 0.002), (A - 0.002, W), (-A + 0.002, W), (-A, W - 0.002), (-A, -W + 0.002), (-A + 0.002, -W), (A - 0.002, -W), (A, -W + 0.002)]
def ribbon(name, pts, lw, X, Y, O, mat):
    """Schmale Lichtlinie entlang eines geschlossenen Umrisses (Ebene aus X/Y um O)."""
    A = max(abs(u) for u, _ in pts); W = max(abs(v) for _, v in pts)
    inn = [(u * (A - lw) / A, v * (W - lw) / W) for u, v in pts]
    me = bpy.data.meshes.new(name); bm = bmesh.new(); Ov, Xv, Yv = Vector(O), Vector(X), Vector(Y)
    a = [bm.verts.new(Ov + Xv * u + Yv * v) for u, v in pts]; b = [bm.verts.new(Ov + Xv * u + Yv * v) for u, v in inn]; n = len(pts)
    for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); o = obj(name, me); o.data.materials.append(mat); return o
def frame_sq(name, h, r, z0, z1, mat, n=128, rc=0.004):
    """Quadratischer Lüfterrahmen mit runder Bohrung, direkt als sauberes Viereckgitter (kein Boolean)."""
    me = bpy.data.meshes.new(name); V, F = [], []; b = 0.0010
    def sq(a, hh):
        c, s_ = math.sin(a), math.cos(a); k = hh / max(abs(c), abs(s_)); x, y = c * k, s_ * k; q = hh - rc
        if abs(x) > q and abs(y) > q:                # runde Ecke
            cx, cy = math.copysign(q, x), math.copysign(q, y); lo, hi = 0.0, k
            for _ in range(30):
                m = (lo + hi) / 2
                px, py = c * m, s_ * m
                if abs(px) > q and abs(py) > q and math.hypot(px - cx, py - cy) > rc or max(abs(px), abs(py)) > hh: hi = m
                else: lo = m
            x, y = c * lo, s_ * lo
        return x, y
    prof = [('c', r, z0 + b), ('c', r + b, z0), ('q', h - b, z0), ('q', h, z0 + b), ('q', h, z1 - b), ('q', h - b, z1), ('c', r + b, z1), ('c', r, z1 - b)]
    for i in range(n):
        a = i / n * 2 * math.pi
        for t, v, z in prof: x, y = (math.sin(a) * v, math.cos(a) * v) if t == 'c' else sq(a, v); V.append((x, y, z))
    m = len(prof)
    for i in range(n):
        j = (i + 1) % n
        for k in range(m): F.append((i * m + k, j * m + k, j * m + (k + 1) % m, i * m + (k + 1) % m))
    me.from_pydata(V, [], F); me.update(); o = bpy.data.objects.new(name, me); col.objects.link(o); o.data.materials.append(mat)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); return o
def fan(name, idx, loc, rot, style='infinity', size=120, win=None, brk='x'):
    root = bpy.data.objects.new(name, None); col.objects.link(root); root.location = loc; root.rotation_euler = rot
    root.scale = (size / 120,) * 3; root['fanslot'] = idx; root['fantype'] = style
    def add(o): o.parent = root; return o
    INF = style == 'infinity'
    C = 0.028 if INF else 0.024; h = 0.06
    # Infinity (Foto): quadratischer Rahmen mit Gummiecken; die Leuchtlinie bildet zwei Klammern (Schräge – Seite – Schräge)
    if INF: add(frame_sq(f'{name}_frame', 0.06, 0.0546, -0.0125, 0.0125, M['fan_frame']))
    else:
        fr = add(prism_w(f'{name}_frame', octagon(0.12, C), -0.0125, 0.0125, (0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1), M['fan_frame'], 0.0016))
        cut = cyl(f'{name}_cut', 0.0585, 0.04, (0, 0, 0), M['fan_frame']); cut.hide_render = True; cut.hide_viewport = True; cut['deco'] = 1; cut.parent = root
        mo = fr.modifiers.new('bore', 'BOOLEAN'); mo.object = cut; mo.operation = 'DIFFERENCE'; fr.modifiers.move(len(fr.modifiers) - 1, 0)
    # Lichtkanten an den vier Schrägen (Rahmenbeleuchtung) – leuchten in der mittleren Lüfterfarbe
    rc = (h - C / 2) * math.sqrt(2)
    LIT = style != 'minimal'
    if INF:
        _by = brk == 'y'                            # Klammern links/rechts (x) oder oben/unten (y) im Lüfterkoordinatensystem
        def _seg(x, y): return int((math.atan2(x, y) / (2 * math.pi)) % 1 * NSEG) % NSEG
        hi = h - 0.0016
        for sg in (1, -1):
            pl = [(sg * (hi - C), hi), (sg * hi, hi - C)] + [(sg * hi, (hi - C) * (1 - 2 * t / 6)) for t in range(1, 7)] + [(sg * (hi - C), -hi)]
            for q in range(len(pl) - 1):
                (x0, y0), (x1, y1) = pl[q], pl[q + 1]
                nsub = 3 if q in (0, len(pl) - 2) else 1
                for u_ in range(nsub):
                    ax, ay = x0 + (x1 - x0) * u_ / nsub, y0 + (y1 - y0) * u_ / nsub; bx, by_ = x0 + (x1 - x0) * (u_ + 1) / nsub, y0 + (y1 - y0) * (u_ + 1) / nsub
                    if _by: ax, ay, bx, by_ = ay, ax, by_, bx
                    ln = math.hypot(bx - ax, by_ - ay); mx_, my_ = (ax + bx) / 2, (ay + by_) / 2
                    o = add(box(f'{name}_edge{sg}{q}{u_}', (ln + 0.0004, 0.0013, 0.0014), (mx_, my_, 0.0127), M['ring'])); o.rotation_euler = (0, 0, math.atan2(by_ - ay, bx - ax))
                    o['fan'] = idx; o['seg'] = _seg(mx_, my_); o['gain'] = 0.7
        for c4 in range(4):                         # Gummiecken mit Schraube
            sx, sy = ((1, 1), (-1, 1), (-1, -1), (1, -1))[c4]
            tri = [(sx * (h - 0.0035), sy * (h - 0.0035)), (sx * (h - C + 0.003), sy * (h - 0.0035)), (sx * (h - 0.0035), sy * (h - C + 0.003))]
            if sx * sy < 0: tri.reverse()
            add(prism_w(f'{name}_pad{c4}', tri, 0.0124, 0.0132, (0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1), M['rubber'], 0.0008))
            add(cyl(f'{name}_padh{c4}', 0.0032, 0.0006, (sx * 0.0525, sy * 0.0525, 0.0134), M['slot'], verts=24)); add(cyl(f'{name}_pads{c4}', 0.0021, 0.0006, (sx * 0.0525, sy * 0.0525, 0.0137), M['heat_hi'], verts=20))
    for c4 in range(4 if LIT and not INF else 0):
        a = math.pi / 4 + c4 * math.pi / 2
        for zz in (0.0105, -0.0105):                # je eine feine Lichtlinie an Vorder- und Hinterkante der Schräge
            o = add(box(f'{name}_edge{c4}{"fb"[zz < 0]}', (C * math.sqrt(2) - 0.008, 0.0014, 0.0022), (math.cos(a) * (rc + 0.0003), math.sin(a) * (rc + 0.0003), zz), M['ring'], 0.0003)); o.rotation_euler = (0, 0, a + math.pi / 2); o['fan'] = idx; o['seg'] = -1
    # Infinity-Fenster an einer Rahmenseite (nach Fotos): Gehäuselüfter seitlich mit spitz zulaufendem Fenster an der Vorderseite,
    # Radiatorlüfter mit rechteckigem Fenster zur Glasseite. Verschachtelte Lichtkonturen = Spiegeltiefe, je tiefer desto schwächer.
    if win and LIT:
        face, shape = win
        ex, n_ = ((0, 1, 0), (1, 0, 0)) if face == 'x' else ((1, 0, 0), (0, -1, 0)) if face == '-y' else ((1, 0, 0), (0, 1, 0))
        root['winface'] = face
        O = Vector(n_) * (h + 0.0004); dag = shape == 'dagger'
        # Umriss nach Foto: Dolch mit gefüllten Spitzen und Stufen (Gehäuselüfter) bzw. hohes Rechteck (Radiatorlüfter); innen neun
        # Spiegelkonturen, je tiefer desto enger, schwächer und dichter – die optische Tiefe des Infinity-Spiegels
        def contour(k):
            e = 0.0012 * k * (1 - 0.018 * k)
            if not dag: return [(0.0565 - e * 1.9, 0.0104 - e), (-0.0565 + e * 1.9, 0.0104 - e), (-0.0565 + e * 1.9, -0.0104 + e), (0.0565 - e * 1.9, -0.0104 + e)]
            nt = 0.0024 if k else 0.0
            up = [(0.0500 - e, 0.0), (0.0500 - e, 0.0054 - e * 0.62), (0.0452 - e * 0.4, 0.0054 - e * 0.62), (0.0405 - e * 0.4, 0.0092 - e)]
            lo_ = [(-0.0405 + e * 0.4, 0.0092 - e), (-0.0452 + e * 0.4, 0.0054 - e * 0.62), (-0.0500 + e, 0.0054 - e * 0.62), (-0.0500 + e, 0.0)]
            a_ = up[1:] + lo_[:3]; b_ = [(-0.0500 + e, -0.0054 + e * 0.62), (-0.0452 + e * 0.4, -0.0054 + e * 0.62), (-0.0405 + e * 0.4, -0.0092 + e + nt), (-0.0235, -0.0092 + e + nt), (-0.0205, -0.0092 + e), (0.0405 - e * 0.4, -0.0092 + e), (0.0452 - e * 0.4, -0.0054 + e * 0.62), (0.0500 - e, -0.0054 + e * 0.62)]
            return a_ + b_
        add(prism_w(f'{name}_winback', [(u * 1.03, v * 1.06) for u, v in contour(0)], -0.0002, 0.0003, tuple(Vector(n_) * h), ex, (0, 0, 1), n_, M['win_glass']))
        def lseg(u):                                # Segment aus der Lage am Rahmen: Farbverlauf läuft in den Klammern weiter
            px, py = (Vector(ex) * u + Vector(n_) * h).x, (Vector(ex) * u + Vector(n_) * h).y; return int((math.atan2(px, py) / (2 * math.pi)) % 1 * NSEG) % NSEG
        def strip_mesh(nm, quads, k_, seg_, g_):
            me = bpy.data.meshes.new(nm); me.from_pydata([tuple(O + Vector(ex) * u + Vector((0, 0, 1)) * v + Vector(n_) * 0.00008 * k_) for q in quads for u, v in q], [], [tuple(range(4 * i, 4 * i + 4)) for i in range(len(quads))]); me.update()
            o = add(obj(nm, me)); o.data.materials.append(M['ring']); o['fan'] = idx; o['seg'] = seg_; o['gain'] = g_
        for k in range(9):
            pts = contour(k); lw = 0.0013 if k == 0 else 0.00062; g = (1.0, 0.42, 0.34, 0.27, 0.215, 0.17, 0.135, 0.105, 0.08)[k]; by = {}
            for q in range(len(pts)):
                (u0, v0), (u1, v1) = pts[q], pts[(q + 1) % len(pts)]; ln = math.hypot(u1 - u0, v1 - v0); m_ = max(1, int(ln / 0.0135))
                if ln < 1e-6: continue
                nu, nv = -(v1 - v0) / ln * lw / 2, (u1 - u0) / ln * lw / 2; eu, ev = (u1 - u0) / ln * lw * 0.4, (v1 - v0) / ln * lw * 0.4
                for r_ in range(m_):
                    a0, a1 = r_ / m_, (r_ + 1) / m_; ua, va, ub, vb = u0 + (u1 - u0) * a0, v0 + (v1 - v0) * a0, u0 + (u1 - u0) * a1, v0 + (v1 - v0) * a1
                    if r_ == 0: ua -= eu; va -= ev
                    if r_ == m_ - 1: ub += eu; vb += ev
                    by.setdefault(lseg((ua + ub) / 2), []).append(((ua - nu, va - nv), (ub - nu, vb - nv), (ub + nu, vb + nv), (ua + nu, va + nv)))
            for sg_, qd in by.items(): strip_mesh(f'{name}_win{k}_{sg_}', qd, k, sg_, g)
        if dag:                                     # gefüllte, voll leuchtende Spitzen
            for q, sg in enumerate((1, -1)): strip_mesh(f'{name}_wint{q}', [((sg * 0.0508, -0.0052), (sg * 0.0508, 0.0052), (sg * 0.0585, 0.0004), (sg * 0.0585, -0.0004))], 0, lseg(sg * 0.054), 0.8)
    bm_ = M['blade_glow'] if style == 'bladeglow' else M['blade_black'] if style == 'minimal' else M['blade']
    if INF:                                    # breite, milchige Blätter mit umlaufendem Rotorring: im Betrieb eine leuchtende Scheibe (Foto)
        for b in range(9): add(blade(f'{name}_bl{b}', 0.0192, 0.0526, b / 9 * 2 * math.pi, 0.80, 0.010, 0.0018, 0.0012, bm_, sweep=0.35))
        add(annulus(f'{name}_bl9', 0.0536, 0.0522, 0, 2 * math.pi, 0.016, bm_, n=96))
        add(annulus(f'{name}_bl9s', 0.0300, 0.0189, 0, 2 * math.pi, 0.004, bm_, n=96)).location = (0, 0, 0.0055)      # milchiger Nabenkranz unter den Blättern
        add(annulus(f'{name}_bl9b', 0.0530, 0.0189, 0, 2 * math.pi, 0.0008, bm_, n=96)).location = (0, 0, -0.0050)     # schließt die Lücken zwischen den Blättern (Drehung verwischt sie)
        dk = add(annulus(f'{name}_iddisc', 0.0536, 0.0192, 0, 2 * math.pi, 0.0004, bm_, n=96)); dk.location = (0, 0, 0.0095); dk.hide_render = True; dk.hide_viewport = True; dk['deco'] = 1; dk['iddisc'] = idx
    else:
        for b in range(9): add(blade(f'{name}_bl{b}', 0.031, 0.0555, b / 9 * 2 * math.pi, 0.5, 0.012, 0.0022, 0.0013, bm_, sweep=0.4))
    for k in range(4):                         # Stator-Streben hinten
        a = k * math.pi / 2 + 0.3; o = add(box(f'{name}_strut{k}', (0.03, 0.004, 0.003), (math.cos(a) * 0.044, math.sin(a) * 0.044, -0.0105), M['fan_frame'])); o.rotation_euler = (0, 0, a)
    # Nabe je Typ: Infinity (Spiegel + gestaffelte Ringe), LCD (rundes Display), sonst geschlossene Kappe
    if style == 'infinity':
        add(cyl(f'{name}_hub', 0.0186, 0.002, (0, 0, -0.008), M['mirror'], verts=64))
        add(annulus(f'{name}_hubwall', 0.0188, 0.0166, 0, 2 * math.pi, 0.022, M['fan_frame'], n=64))     # schwarzer Ring um den Spiegel
        add(cyl(f'{name}_hubtop', 0.0166, 0.0008, (0, 0, 0.0100), M['mirror_top'], verts=64))
    elif style == 'lcd':
        add(cyl(f'{name}_hub', 0.031, 0.02, (0, 0, 0.0), M['fan_frame'], verts=64))
        d = add(cyl(f'{name}_lcd', 0.027, 0.001, (0, 0, 0.0104), M['display'], verts=64)); d['display'] = 1
    else:
        add(cyl(f'{name}_hub', 0.0305, 0.02, (0, 0, 0.0), M['blade_black'] if style == 'minimal' else M['fan_frame'], verts=64))
        add(cyl(f'{name}_hubcap', 0.024, 0.0012, (0, 0, 0.0104), M['hub_cap'] if style != 'minimal' else M['fan_frame'], verts=64))
    # Infinity: heller Kranz direkt um den schwarzen Nabenring (dort sitzen die LEDs), im Spiegel gestaffelte, schwächer werdende Ringe
    RINGSPEC = {'infinity': (('ro', 0.0207, 0.0189, 0.0088, 0.42), ('ri', 0.0165, 0.0156, 0.0092, 0.46), ('rj', 0.0156, 0.0150, 0.006, 0.36),
                             ('rk', 0.0149, 0.0144, 0.0025, 0.29), ('rl', 0.0142, 0.0138, -0.001, 0.22), ('rm', 0.0135, 0.01315, -0.0045, 0.16), ('rn', 0.0128, 0.01255, -0.0062, 0.10)),
                'classic': (('ro', 0.0605, 0.0567, 0.0118, 1.0), ('ri', 0.0298, 0.0284, 0.0112, 0.8)),
                'dual': (('ro', 0.0605, 0.0567, 0.0118, 1.0), ('rb', 0.0605, 0.0567, -0.0118, 1.0)),
                'bladeglow': (('ri', 0.0312, 0.0300, 0.0, 1.6), ('ro', 0.0605, 0.0585, 0.0118, 0.35)),
                'lcd': (('ro', 0.0605, 0.0567, 0.0118, 1.0),),
                'minimal': ()}[style]
    for s in range(NSEG if RINGSPEC else 0):
        # Segment 0 oben, im Uhrzeigersinn von der Lichtseite (+z) gesehen
        a0 = math.pi / 2 - (s + 1) / NSEG * 2 * math.pi; a1 = math.pi / 2 - s / NSEG * 2 * math.pi
        for nm, ro_, ri_, z, g in RINGSPEC:
            o = add(annulus(f'{name}_{nm}{s}', ro_, ri_, a0 + 0.006, a1 - 0.006, 0.0018, M['ring'], n=3)); o.location = (0, 0, z); o['fan'] = idx; o['seg'] = s; o['gain'] = g
    FANS.append(root); return root
# ================= Lüfter nach Konfiguration =================
FT = CFG.get('fanType', 'infinity') if CFG.get('fanType') in ('infinity', 'classic', 'dual', 'bladeglow', 'minimal', 'lcd') else 'infinity'
FANLIST = []                                       # (slot, Position, Größe, Richtung, Typ, Ort, Rotation)
intake = [f for f in CFG['fans'] if f.get('pos') in ('side', 'front')]
rear = [f for f in CFG['fans'] if f.get('pos') == 'rear'][:1]
top = [f for f in CFG['fans'] if f.get('pos') == 'top'][:3]
def ftype(f): return f.get('type') if f.get('type') in ('infinity', 'classic', 'dual', 'bladeglow', 'minimal', 'lcd') else FT
for k, f in enumerate(intake[:3]):
    sz = int(f.get('size', 120)); step = sz / 1000 + 0.008
    if STYLE == 'panorama':                       # seitlich an der rechten Wand, Licht zur Glasseite
        z = Hh - 0.186 - k * step if len(intake) > 2 else (0.320, 0.1985)[k] if k < 2 else 0.05
        FANLIST.append((k, 'side', sz, f.get('dir', 'in'), ftype(f), P(SFX, SFY, z), (math.pi / 2, 0, 0)))
    else:                                         # vorne hinter dem Lochblech (bzw. am Frontradiator), Licht nach innen
        x = L / 2 - (0.07 if (AIO and RADPOS == 'front') else 0.028)
        z = Hh - 0.04 - sz / 2000 - 0.02 - k * step
        FANLIST.append((k, 'front', sz, f.get('dir', 'in'), ftype(f), P(x, -0.005, z), (0, -math.pi / 2, 0)))
for f in rear:
    FANLIST.append((3, 'rear', int(f.get('size', 120)), f.get('dir', 'out'), ftype(f), P((-0.2010 if PANO else -L / 2 + 0.026), RGY, RG_Z), (0, math.pi / 2, 0)))   # Lichtseite zeigt ins Gehäuse (Foto), Streben nach außen
if AIO and RADPOS == 'top':
    for k in range(RADN):                         # unter dem Radiator, Licht nach unten
        tf = top[k] if k < len(top) else {}
        FANLIST.append((4 + k, 'top', RADFAN, tf.get('dir', 'out'), ftype(tf), P(RX0 - RADLEN / 2 + 0.015 + (k + 0.5) * (RADFAN / 1000 + 0.005), -0.005, RADZ - 0.0275), (math.pi, 0, 0)))
else:
    for k, f in enumerate(top[:3]):               # oben unter dem Deckel
        sz = int(f.get('size', 120)); FANLIST.append((4 + k, 'top', sz, f.get('dir', 'out'), ftype(f), P(0.06 - k * (sz / 1000 + 0.008), -0.005, Hh - 0.028), (math.pi, 0, 0)))
if not AIO:                                       # Lüfter des Luftkühlers auf der Vorderseite des Lamellenturms (Slot 6)
    FANLIST.append((6, 'cooler', 120, 'in', FT, (CX0 + TW / 2 + 0.014, ty, CZ0), (0, math.pi / 2, 0)))
if AIO and RADPOS == 'front':
    for k in range(RADN):
        FANLIST = [e for e in FANLIST if e[0] != k]
        FANLIST.append((k, 'front', RADFAN, 'in', FT, P(RX0 - 0.028, -0.005, RCZ + RADLEN / 2 - 0.015 - (k + 0.5) * (RADFAN / 1000 + 0.005)), (0, -math.pi / 2, 0)))
WIN = {'side': ('x', 'dagger'), 'top': ('y', 'rect'), 'rear': ('-y', 'dagger')} if CFG.get('fanWindows', True) else {}   # auch der hintere Lüfter hat das Fenster zur Glasseite (Schreibtischfotos)
for slot, pos, sz, dr, ty_, loc, rot in FANLIST:
    fan(f'fan{slot}', slot, loc, rot, ty_, sz, WIN.get(pos) if ty_ == 'infinity' else None, 'x' if pos == 'side' else 'y'); bpy.data.objects[f'fan{slot}']['dir'] = dr; bpy.data.objects[f'fan{slot}']['pos'] = pos
save_model()
if PASS == 'info':
    print('FANS ' + json.dumps([{'slot': e[0], 'pos': e[1], 'size': e[2], 'dir': e[3], 'type': e[4], 'lit': e[4] != 'minimal'} for e in FANLIST]), flush=True); raise SystemExit(0)

# ================= Explosionsansicht: Komponentengruppen räumlich auseinandergezogen (gleiche Modelle, gleiche Materialien) =================
def group_of(o):
    r = o
    while r.parent: r = r.parent
    n = r.name
    if n.startswith(('glass_',)): return 'glass'
    if n.startswith('tube_ferrp'): return 'cpu'
    if n.startswith('tube_ferr'): return 'radiator'
    if n.startswith(('gpu', 'pcie_cable')): return 'gpu'
    if n.startswith('ram'): return 'ram'
    if n.startswith(('pump', 'tube', 'cooler')) or n == 'fan6': return 'cpu'
    if n.startswith(('radiator', 'rad_fin')) or n in ('fan4', 'fan5'): return 'radiator'
    if n in ('fan0', 'fan1', 'fan2') or n.startswith(('ledbar',)): return 'intake'
    if n == 'fan3': return 'rear'
    if n.startswith('psu'): return 'psu'
    if n.startswith(('pcb', 'vrm', 'io_cover', 'm2_', 'chipset', 'dimm', 'pcie', 'atx', 'eps_cable')): return 'board'
    return 'shell'
EXPLODE = {'gpu': (0.0, -0.2, -0.03), 'ram': (0.0, -0.13, 0.05), 'cpu': (0.0, -0.17, 0.04), 'radiator': (0.0, -0.04, 0.17),
           'intake': (0.17, 0.0, 0.0), 'rear': (-0.15, 0.0, 0.0), 'psu': (0.0, -0.17, -0.07), 'board': (0.0, -0.06, 0.0), 'shell': (0.0, 0.0, 0.0), 'glass': (0.0, -0.3, 0.0)}
GROUPS = {}
for o in col.objects:
    if o.type in ('MESH', 'CURVE', 'EMPTY'): GROUPS.setdefault(group_of(o), []).append(o)
_CE = {'tube': ('cpu', 'radiator'), 'pcie_cable': ('gpu', 'shell'), 'atx_cable': ('board', 'shell'), 'eps_cable': ('board', 'shell')}
if SHOT == 'explode':
    for o in col.objects:
        ck = next((c for c in _CE if o.name.startswith(c) and not o.name.startswith('tube_ferr')), None)
        if ck and o.type == 'CURVE':      # Kabel/Schläuche bleiben an beiden Enden angeschlossen: Versatz entlang der Kurve überblenden
            a_, b_ = (Vector(EXPLODE[g]) for g in _CE[ck]); bps = o.data.splines[0].bezier_points; n_ = len(bps)
            for i_, bp in enumerate(bps):
                t_ = i_ / max(1, n_ - 1); t_ = t_ * t_ * (3 - 2 * t_); d_ = a_ * (1 - t_) + b_ * t_
                bp.co += d_; bp.handle_left += d_; bp.handle_right += d_
            continue
        if o.parent is None and group_of(o) in EXPLODE:
            d = EXPLODE[group_of(o)]; o.location = (o.location[0] + d[0], o.location[1] + d[1], o.location[2] + d[2])
        if group_of(o) == 'glass': o.hide_render = True          # Glas in der Explosionsansicht ausgeblendet
    bpy.context.view_layer.update()

# ================= Interaktive Explosion (xplode): jede Bauteilgruppe einzeln, Kabel/Schläuche getrennt als Kurven =================
# Gruppen nach Bauteilen; Kabel und Schläuche werden nicht in Ebenen gebacken, sondern als 3D-Kurven ausgegeben und in RØK1N
# zwischen ihren Anschlüssen gezeichnet (kein abgerissenes Kabelstück, wenn Bauteile auseinanderfahren).
CABLE_ENDS = {'tube': ('cpu', 'radiator'), 'pcie_cable': ('gpu', 'shell'), 'atx_cable': ('board', 'shell'), 'eps_cable': ('board', 'shell'), 'gpu_riser': ('board', 'gpu')}
def xgroup(o):
    r = o
    while r.parent: r = r.parent
    n = r.name
    if n.startswith('tube_ferrp'): return 'cpu'
    if n.startswith('tube_ferr'): return 'radiator'
    for c in CABLE_ENDS:
        if n.startswith(c): return 'cable'
    if n.startswith('glass_side'): return 'glass_side'
    if n.startswith('glass_front'): return 'glass_front'
    if n == 'gpu_vbracket': return 'shell'
    if n.startswith('gpu'): return 'gpu'
    if n.startswith('ram'): return 'ram'
    if n.startswith(('pump', 'cooler')) or n == 'fan6': return 'cpu'
    if n.startswith(('radiator', 'rad_fin')): return 'radiator'
    if n in ('fan4', 'fan5', 'fan6') and AIO: return 'radfans'
    if n in ('fan0', 'fan1', 'fan2') or n.startswith('ledbar'): return 'intake'
    if n == 'fan3': return 'rear'
    if n.startswith('psu'): return 'psu'
    if n.startswith(('pcb', 'vrm', 'io_cover', 'm2_', 'chipset', 'dimm', 'pcie', 'atx24')): return 'board'
    return 'shell'
TOPRAD = AIO and RADPOS == 'top'
XDEF = {   # Bezeichnung, übergeordnete Gruppe (Montage), Versatz bei 100 % relativ zur übergeordneten Gruppe (m)
    'shell': ('Gehäuse', None, (0.0, 0.0, 0.0)),
    'glass_side': ('Seitenscheibe (Glas)', 'shell', (0.0, -0.36, 0.02)),
    'glass_front': ('Frontscheibe (Glas)', 'shell', (0.34, -0.03, 0.0)),
    'board': ('Mainboard', 'shell', (0.0, -0.13, 0.0)),
    'gpu': ('Grafikkarte', 'board', (0.0, -0.17, -0.07)),
    'ram': ('Arbeitsspeicher', 'board', (0.0, -0.07, 0.13)),
    'cpu': ('AIO-Pumpe' if AIO else 'CPU-Kühler', 'board', (0.0, -0.16, 0.02)),
    'radiator': ('Radiator', 'shell', (0.0, -0.02, 0.25) if TOPRAD else (0.26, 0.0, 0.0)),
    'radfans': ('Radiatorlüfter', 'radiator', (0.0, -0.03, -0.12)),
    'intake': ('Ansauglüfter' if STYLE == 'panorama' else 'Frontlüfter', 'shell', (0.21, 0.0, 0.0) if not (AIO and RADPOS == 'front') else (0.13, 0.0, 0.0)),
    'rear': ('Abluftlüfter hinten', 'shell', (-0.18, 0.0, 0.0)),
    'psu': ('Netzteil', 'shell', (-0.07, -0.15, -0.06)),
}
XOBJ = {}
for o in col.objects:
    if o.type in ('MESH', 'CURVE') and not o.get('deco'): XOBJ.setdefault(xgroup(o), []).append(o)
XG = [g for g in XDEF if XOBJ.get(g)]
def xtotal(g):
    v = Vector((0, 0, 0)); q = g
    while q: v += Vector(XDEF[q][2]); q = XDEF[q][1]
    return v
def xbbox(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    return Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))), Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
bpy.context.view_layer.update()
XBB = {g: xbbox(XOBJ[g]) for g in XG}
def wloc(n, off=(0, 0, 0)):
    o = bpy.data.objects.get(n); return list(o.matrix_world @ Vector(off)) if o else None
def xmounts(g):
    lo, hi = XBB[g]; c = (lo + hi) / 2
    if g == 'gpu': return [wloc('pcie1')]
    if g == 'ram': return [wloc(f'dimm{k}') for k in RAMS]
    if g == 'cpu': return [list(B(PX, PZ, 0.0))]
    if g == 'radfans': return [wloc(f'fan{k}') for k in (4, 5, 6) if bpy.data.objects.get(f'fan{k}') and xgroup(bpy.data.objects[f'fan{k}']) == 'radfans']
    if g == 'intake': return [wloc(f'fan{k}') for k in (0, 1, 2) if bpy.data.objects.get(f'fan{k}') and xgroup(bpy.data.objects[f'fan{k}']) == 'intake']
    if g == 'rear': return [wloc('fan3')]
    return [list(c)]
def xneighbors(g, m=0.012):
    lo, hi = XBB[g]; out = []
    for h in XG:
        if h == g: continue
        a, b = XBB[h]
        if all(lo[i] - m <= b[i] and a[i] <= hi[i] + m for i in range(3)): out.append(h)
    return out
def cable_samples(o, n=28):
    from mathutils.geometry import interpolate_bezier
    sp = o.data.splines[0]; bps = sp.bezier_points; mw = o.matrix_world; pts = []
    for i in range(len(bps) - 1):
        seg = interpolate_bezier(bps[i].co, bps[i].handle_right, bps[i + 1].handle_left, bps[i + 1].co, n // (len(bps) - 1) + 2)
        pts += [mw @ p for p in (seg if i == 0 else seg[1:])]
    L = [0.0]
    for a, b in zip(pts, pts[1:]): L.append(L[-1] + (b - a).length)
    return [[round(v, 5) for v in p] for p in pts], [round(x / max(L[-1], 1e-6), 4) for x in L]
floor('#040405', 0.16)
SHOTS = {   # Kamera: Linse, Position, Ziel, Blende, Fokus
    'editor': (42, (0.0, -1.16, Z0 + Hh / 2 + 0.03), (0.0, 0.0, Z0 + Hh / 2), 0, None),
    'cinematic': (42, (0.90, -1.06, 0.335), (0.0, 0.0, 0.252), 14, (0.1, -0.1, 0.27)),
    'qa_top': (40, (L / 2 + 0.12, 0.42, Z0 + Hh + 0.4), (0.12, 0.05, Z0 + Hh), 0, None),
    'qa_bp': (40, (gx0 + 0.02, -0.3, gz0 + 0.3), (gx0 + 0.03, gy0 - 0.01, gz0), 0, None),
    'qa_rear2': (40, (-1.15, 0.12, 0.30), (-L / 2, 0.0, 0.26), 0, None),
    'qa_rear': (32, (-1.05, 0.55, 0.52), (-L / 2, 0.0, 0.25), 0, None),
    'qa_feet': (34, (0.72, -0.62, 0.07), (0.0, 0.0, 0.13), 0, None),
    'qa_cable': (40, (gx0 + 0.12, -0.5, Z0 + SH + 0.17), (gx0 + 0.07, -0.03, Z0 + SH + 0.08), 0, None),
    'qa_rad': (40, (0.3, -0.36, Z0 + Hh - 0.12), (0.17, -0.01, Z0 + Hh - 0.06), 0, None),
    'qa_photo': (24, (0.10, -0.47, Z0 + 0.33), (0.035, 0.07, Z0 + 0.30), 0, None),
    'qa_hose': (38, (0.07, -0.40, 0.37), (-0.045, 0.045, 0.335), 0, None),
    'qa_mb': (42, (0.0, -0.42, Z0 + 0.38), (-0.045, 0.1, Z0 + 0.335), 0, None),
    'ph_int': (0.7493 * 36, (0.0721 + 0.00225, -0.3804, 0.3388), (1.4578, 0.0615, 0.0858), 0, None),
    'ph_desk1': (0.7402 * 36, (1.1363 + 0.00225, -0.5895, 0.9088), (0.8479, 0.8263, 1.3818), 0, None),
    'qa_win': (34, (0.78, -0.16, Z0 + 0.30), (0.06, 0.07, Z0 + 0.25), 0, None),
    'qa_side': (30, (0.35, 1.05, 0.3), (0.03, 0.0, 0.23), 0, None),
    'qa_gpu': (42, (gx0 + 0.04, -0.4, gz0 + 0.03), (gx0 + 0.04, gy0 - 0.06, gz0 - 0.01), 0, None),
    'qa_eps': (34, (-0.04, -0.14, 0.415), (-0.137, 0.06, 0.462), 0, None),
    'qa_tubes': (36, (0.3, -0.62, Z0 + Hh - 0.02), (0.06, 0.0, Z0 + BZ0 + PZ + 0.03), 0, None),
    'hero': (40, (0.86, -0.95, 0.62), (0.0, 0.0, 0.245), 14, (0.1, -0.1, 0.27)),
    'explode': (45, (1.12, -1.36, 0.78), (0.02, -0.08, 0.27), 16, (0.05, -0.12, 0.28)),
    'cu_fans': (55, (SFX - 0.02, -0.42, Z0 + 0.25), (SFX, SFY, Z0 + 0.24), 4.5, (SFX, SFY - 0.012, Z0 + 0.24)),
    'cu_gpu': (50, (gx0 + 0.11, gy0 - 0.33, gz0 + 0.17), (gx0 + 0.01, gy0 - 0.02, gz0), 5, (gx0 + 0.05, gy0 - GD / 2, gz0)),
    'cu_board': (42, (BX0 + 0.06, -0.45, Z0 + BZ0 + 0.26), (BX0 + 0.12, MBY, Z0 + BZ0 + 0.17), 6, (BX0 + 0.12, MBY - 0.02, Z0 + BZ0 + 0.17)),
    'cu_aio': (50, (0.05, -0.38, Z0 + Hh - 0.03), (B(PX, PZ)[0] + 0.03, MBY - 0.03, Z0 + BZ0 + PZ + 0.02), 5, (B(PX, PZ)[0], MBY - 0.04, Z0 + BZ0 + PZ)),
    'cu_ram': (46, (BX0 + 0.28, MBY - 0.13, Z0 + BZ0 + BH - 0.08), (BX0 + 0.18, MBY - 0.02, Z0 + BZ0 + BH - 0.1), 5, (BX0 + 0.185, MBY - 0.035, Z0 + BZ0 + BH - 0.11)),
    'cu_mat': (60, (0.46, -0.34, 0.66), (L / 2 - 0.04, -Wd / 2 + 0.03, Z0 + Hh - 0.03), 5, (L / 2 - 0.01, -Wd / 2 + 0.01, Z0 + Hh)),
}
# Showcase-Perspektiven (32:9): Nahaufnahmen, Makro der Lüfter, dramatische Untersicht – gleiches Modell, nur neue Kameras
bpy.context.view_layer.update()
def _w(n, d=(0, 0, 0)):
    o = bpy.data.objects.get(n); return tuple(o.matrix_world.translation + Vector(d)) if o else (0.0, 0.0, Z0 + 0.25)
F0, F1 = _w('fan0'), _w('fan1'); FM = tuple((Vector(F0) + Vector(F1)) / 2)
SHOTS.update({
    'sc_fan_macro': (85, tuple(Vector(F0) + Vector((-0.15, -0.37, 0.07))), tuple(Vector(F0) + Vector((-0.045, 0, 0.0))), 2.8, tuple(Vector(F0) + Vector((-0.05, -0.012, 0.04)))),
    'sc_fans': (42, tuple(Vector(FM) + Vector((-0.17, -0.45, 0.03))), tuple(Vector(FM) + Vector((-0.07, 0, 0))), 4.5, FM),
    'sc_gpu': (45, (gx0 + 0.14, gy0 - 0.33, gz0 - 0.05), (gx0 + 0.015, gy0 + 0.01, gz0 + 0.005), 3.5, (gx0 + 0.06, gy0 - GD / 2, gz0)),
    'sc_board': (34, (BX0 + 0.30, MBY - 0.27, Z0 + BZ0 + BH - 0.045), (BX0 + 0.155, MBY - 0.01, Z0 + BZ0 + BH - 0.088), 5.0, (BX0 + 0.185, MBY - 0.035, Z0 + BZ0 + BH - 0.09)),
    'sc_aio': (46, B(PX + 0.075, PZ + 0.045, 0.27), B(PX + 0.022, PZ + 0.002, 0.03), 4.0, B(PX, PZ, 0.042)),
    'sc_rad': (34, (0.09, -0.36, Z0 + Hh - 0.115), (0.015, 0.0, Z0 + Hh - 0.052), 5.6, (0.03, -0.065, Z0 + Hh - 0.04)),
    'sc_hero': (24, (0.80, -0.68, 0.17), (0.0, 0.02, 0.26), 6.0, (0.15, -0.1, 0.25)),
    'xplode': (45, (1.12, -1.36, 0.78), (0.02, -0.08, 0.27), 0, None),
})
ln, cl, ct, fs, ff = SHOTS.get(SHOT, SHOTS['cinematic'])
camera(ln, cl, ct, fstop=fs, focus=ff)
if SHOT.startswith('ph_'):                      # Fotovergleich: exakte Kameradrehung (Achse · Winkel)
    _rv = Vector(ct); sc.camera.rotation_mode = 'QUATERNION'; from mathutils import Quaternion; sc.camera.rotation_quaternion = Quaternion(_rv.normalized(), _rv.length)
if SHOT in ('explode', 'sc_hero'):            # Explosion/Untersicht: Kamera so nachführen, dass alle auseinandergezogenen Bauteile im Bild sind
    from bpy_extras.object_utils import world_to_camera_view
    cam = sc.camera; sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100; bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in col.objects if o.type in ('MESH', 'CURVE') and not o.hide_render and not o.get('deco') and not o.name.startswith('floor') for c in o.bound_box]
    for _ in range(4):
        bpy.context.view_layer.update()
        pr = [world_to_camera_view(sc, cam, p) for p in pts]; x0, x1 = min(p.x for p in pr), max(p.x for p in pr); y0, y1 = min(p.y for p in pr), max(p.y for p in pr)
        k = max((x1 - x0) / 0.86, (y1 - y0) / 0.84)
        fwd = (Vector(ct) - cam.location).normalized(); dist = (Vector(ct) - cam.location).length
        right = fwd.cross(Vector((0, 0, 1))).normalized(); up = right.cross(fwd).normalized()
        w = 2 * dist * math.tan(sc.camera.data.angle_x / 2); h = w * H / W
        shift = right * ((x0 + x1) / 2 - 0.5) * w + up * ((y0 + y1) / 2 - 0.5) * h
        ct = tuple(Vector(ct) + shift); cam.location = Vector(ct) - fwd * dist * max(k, 0.82)
        cam.rotation_euler = (Vector(ct) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        if abs(k - 1) < 0.03 and abs((x0 + x1) / 2 - 0.5) < 0.01 and abs((y0 + y1) / 2 - 0.5) < 0.01: break
    if sc.camera.data.dof.use_dof: sc.camera.data.dof.focus_distance = (Vector(ff or ct) - cam.location).length
    print('FIT', round(k, 3), tuple(round(v, 3) for v in cam.location), flush=True)

if SHOT == 'xplode':                          # Kamera so einpassen, dass geschlossene UND voll auseinandergezogene Lage ins Bild passen
    from bpy_extras.object_utils import world_to_camera_view
    cam = sc.camera; sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100; bpy.context.view_layer.update()
    pts = []
    for g in XG:
        lo, hi = XBB[g]; d = xtotal(g)
        for c in [Vector((x, y, z)) for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]: pts += [c, c + d]
    for _ in range(6):
        bpy.context.view_layer.update()
        pr = [world_to_camera_view(sc, cam, p) for p in pts]; x0, x1 = min(p.x for p in pr), max(p.x for p in pr); y0, y1 = min(p.y for p in pr), max(p.y for p in pr)
        k = max((x1 - x0) / 0.90, (y1 - y0) / 0.88)
        fwd = (Vector(ct) - cam.location).normalized(); dist = (Vector(ct) - cam.location).length
        right = fwd.cross(Vector((0, 0, 1))).normalized(); up = right.cross(fwd).normalized()
        w = 2 * dist * math.tan(sc.camera.data.angle_x / 2); h = w * H / W
        shift = right * ((x0 + x1) / 2 - 0.5) * w + up * ((y0 + y1) / 2 - 0.5) * h
        ct = tuple(Vector(ct) + shift); cam.location = Vector(ct) - fwd * dist * k
        cam.rotation_euler = (Vector(ct) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        if abs(k - 1) < 0.02 and abs((x0 + x1) / 2 - 0.5) < 0.01 and abs((y0 + y1) / 2 - 0.5) < 0.01: break
    print('XFIT', round(k, 3), tuple(round(v, 3) for v in cam.location), flush=True)
CLOSE = (SHOT.startswith('cu_') and SHOT != 'cu_mat') or (SHOT.startswith('sc_') and SHOT != 'sc_hero')
if CLOSE:                                      # Nahaufnahmen des Innenlebens mit abgenommener Seitenwand
    for o in col.objects:
        if o.name.startswith('glass_side') or (SHOT.startswith('sc_') and o.name.startswith('glass_front')): o.hide_render = True
        if SHOT == 'sc_board' and o.name.startswith(('tube', 'eps', 'pump_fit')): o.hide_render = True
        if SHOT == 'cu_ram' and o.name.startswith(('tube', 'pump_fit')): o.hide_render = True   # Nahaufnahme RAM: Schläuche ausgeblendet
hw = hw_collection()
hw_in = bpy.data.collections.new('hw_in')        # Innenlichter: Kabel und Schläuche ausgenommen (liegen zu nah an den Lichtern)
for o in hw.objects:
    if not o.name.startswith(('tube', 'pcie_cable', 'atx_cable', 'eps_cable', 'glass')): hw_in.objects.link(o)
# Studiolicht (Key/Fill/Rim): schwarze Hardware bleibt vor schwarzem Grund erkennbar, ohne die Szene pauschal aufzuhellen
ED_ = SHOT == 'editor'
hw_ng = bpy.data.collections.new('hw_ng')         # Führungslicht ohne Glas: sonst liegt seine Fläche als grauer Schleier auf der Seitenscheibe
for o in hw.objects:
    if not o.name.startswith('glass'): hw_ng.objects.link(o)
# Drei fotografische Inszenierungen bei gleicher Kamera: n = Natural (Raumlicht), c = Cinematic (Produktfotografie), i = Immersive (dunkler Raum, RGB trägt das Bild)
LOOK = PASS[-1] if PASS.startswith(('base_', 'open_')) else str(arg('--look', 'n' if SHOT in ('cinematic', 'editor') else 'c'))
CT_ = (0.0, 0.0, Z0 + 0.22)
if LOOK == 'n':        # weiche, warme Deckenleuchte und Raumlicht – keine Studiokanten
    area('key', (-0.30, -0.95, 1.65), 1.7, 125, (1.0, 0.94, 0.86), CT_, sy=0.8, link=hw)
    area('fill', (1.7, -1.0, 0.75), 2.0, 48, (0.97, 0.96, 0.95), CT_, sy=1.4, link=hw)
    area('rim_l', (-0.7, 0.65, 1.2), 0.5, 10, (1.0, 0.95, 0.88), CT_, sy=0.5, link=hw)
    _in = (5.0, 2.8, 1.6)
elif LOOK == 'c':      # Führungslicht seitlich, zwei schmale Lichtbänder zeichnen die Kanten, Kopflicht mit Verlauf auf Glas und Deckel
    area('key', (-0.95, -0.95, 0.95), 0.9, 95, (1.0, 0.975, 0.94), CT_, sy=0.9, link=hw_ng, mirror=False)
    area('rim_l', (-0.8, 0.65, 0.5), 0.05, 62, (0.90, 0.95, 1.0), CT_, sy=1.2, link=hw)
    area('rim_r', (0.62, 1.0, 0.6), 0.05, 72, (0.90, 0.95, 1.0), CT_, sy=1.2, link=hw)
    area('strip_f', (1.35, -0.25, 0.42), 0.05, 26, (0.93, 0.96, 1.0), (L / 2, 0.0, Z0 + 0.24), sy=1.1, link=hw)      # Streiflicht auf Glasfront und Vorderkante
    area('kicker', (0.05, 0.35, 1.25), 0.07, 34, (0.95, 0.97, 1.0), (0.0, 0.0, Z0 + Hh), sy=0.9, link=hw, mirror=False)
    _in = (5.5, 3.0, 2.8)
else:                  # nur kühle Lichtkanten, damit die Form im Dunkeln lesbar bleibt
    area('rim_l', (-0.8, 0.65, 0.5), 0.05, 15, (0.62, 0.74, 1.0), CT_, sy=1.2, link=hw)
    area('rim_r', (0.62, 1.0, 0.6), 0.05, 17, (0.62, 0.74, 1.0), CT_, sy=1.2, link=hw)
    area('key', (-0.95, -0.95, 0.95), 0.9, 5, (0.72, 0.80, 1.0), CT_, sy=0.9, link=hw_ng, mirror=False)
    _in = (0.6, 0.35, 0.3)
area('in_top', (0.0, -0.094, Z0 + Hh - 0.17), 0.34, _in[0], (0.95, 0.97, 1.0), (0.0, 0.11, Z0 + Hh - 0.22), sy=0.2, link=hw_in, mirror=False)   # weiche Fläche hinter dem Glas, flach aufs Mainboard
area('in_low', (0.06, -0.10, Z0 + SH + 0.10), 0.32, _in[1], (0.95, 0.97, 1.0), (0.06, 0.11, Z0 + SH + 0.10), sy=0.05, link=hw_in, mirror=False)
area('in_front', (L / 2 - 0.03, -0.06, Z0 + 0.3), 0.22, _in[2], (0.95, 0.97, 1.0), (-0.1, 0.09, Z0 + 0.26), sy=0.3, link=hw_in, mirror=False)   # Streiflicht von vorne auf Mainboard und Grafikkarte
if CLOSE: area('cu_key', tuple(Vector(cl) + Vector((-0.12, 0.05, 0.25))), 0.5, 3.5, (1.0, 0.98, 0.96), ct, sy=0.4, link=hw)
if SHOT == 'sc_hero':                          # Untersicht ohne Seitenglas: sonst spiegelt es die Studioflächen großflächig
    for o in col.objects:
        if o.name.startswith('glass_side'): o.hide_render = True
if SHOT.startswith(('sc_', 'qa_', 'ph_')):              # Showcase/QA: Leuchtflächen nicht direkt im Bild
    for o in bpy.data.objects:
        if o.type == 'LIGHT': o.visible_camera = False
        if SHOT == 'sc_hero' and o.name in ('in_top', 'kicker'): o.visible_glossy = False   # Untersicht: keine Leuchtflächen im Glas
for _hp in [x for x in arg('--hide', '').split(',') if x]:
    for o in bpy.data.objects:
        if o.name.startswith(_hp): o.hide_render = True
cy = setup_render()
RINGS = [o for o in col.objects if o.get('fan') is not None]
def ring_emit(c, k, strength=12.0):
    m = principled(f're{k}', srgb('#8f949c'), 0.3, sss=0.6, trans=0.4); b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = strength; return m
import colorsys


def partcode(n):   # Bauteil-Codes wie im part-Pass (Thermal/Load Vision)
    if n.startswith(('chipset',)): return 10
    if n.startswith(('pcb', 'pcie', 'dimm', 'atx24')): return 1
    if n.startswith(('io_cover', 'vrm')): return 2
    if n.startswith(('pump_display', 'tube')): return 12
    if n.startswith(('pump', 'cooler_base')): return 3
    if n.startswith('cooler'): return 12
    if n.startswith(('radiator', 'rad_fin')): return 4
    if n.startswith('ram1'): return 5
    if n.startswith('ram3'): return 6
    if n.startswith('gpu'): return 7
    if n.startswith('m2_1'): return 8
    if n.startswith('m2_2'): return 9
    if n.startswith('psu'): return 11
    return 0
def mat_desc(m):
    """Materialbeschreibung für die Echtzeit-Engine (PBR-Werte des Principled BSDF + prozedurale Art)."""
    if not m or not m.use_nodes: return {'kind': 'plain', 'color': [0.5, 0.5, 0.5], 'rough': 0.5, 'metal': 0.0}
    nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
    if b is None:
        e = next((n for n in nt.nodes if n.type == 'EMISSION'), None)
        return {'kind': 'emit', 'color': list(e.inputs['Color'].default_value)[:3], 'strength': e.inputs['Strength'].default_value} if e else {'kind': 'plain', 'color': [0, 0, 0], 'rough': 1, 'metal': 0}
    g = lambda k: b.inputs[k].default_value
    col = list(g('Base Color'))[:3]
    mx = next((n for n in nt.nodes if n.type == 'MIX' and getattr(n, 'data_type', '') == 'RGBA'), None)   # Lochblech: Blechfarbe
    if mx is not None: col = list(mx.inputs[7].default_value)[:3]
    d = {'kind': 'plain', 'color': col, 'rough': g('Roughness'), 'metal': g('Metallic'), 'spec': g('Specular IOR Level'), 'coat': g('Coat Weight'), 'trans': g('Transmission Weight'),
         'ior': g('IOR'), 'sss': g('Subsurface Weight'), 'sheen': g('Sheen Weight'), 'aniso': g('Anisotropic'), 'emit': list(g('Emission Color'))[:3], 'emitStrength': g('Emission Strength')}
    if m.get('rk'): d.update(json.loads(m['rk']))
    return d
from discs import disc_emit, disc_id, fan_lights
def gpu_glow(e=1.0):
    """Schein des fest leuchtenden Grafikkarten-Rahmens auf Kabel, Kühlkörper und Boden (nicht steuerbar, daher nur im Grundbild)."""
    if CFG['gpu'].get('mount') == 'vertical': return
    for nm, loc, rot, sx_, sy_, en in (('gg0', G(0.055, ys - 0.007, EZc), (math.pi / 2, 0, 0), 0.09, 0.016, 0.10), ('gg1', G(0.055, ys - 0.010, EZc - 0.012), (0.5, 0, 0), 0.09, 0.02, 0.12), ('gg2', G(0.004, ys - 0.012, EZc), (0, -1.3, 0), 0.016, 0.016, 0.05)):
        ld = bpy.data.lights.new(nm, 'AREA'); ld.shape = 'RECTANGLE'; ld.size = sx_; ld.size_y = sy_; ld.energy = en * e; ld.color = (0.36, 0.66, 1.0)
        o = bpy.data.objects.new(nm, ld); col.objects.link(o); o.location = loc; o.rotation_euler = rot; o.visible_camera = False; o.visible_glossy = False; o.visible_transmission = False
if PASS not in ('gltf', 'xinfo', 'info'):          # Gewebe gleichmäßig: ummantelte Leitungen in gleich langen Schritten abtasten (UV läuft je Stützpunkt)
    from mathutils.geometry import interpolate_bezier as _ib
    for o in [q for q in col.objects if q.type == 'CURVE' and q.get('br_u') and q.active_material and q.active_material.name.startswith('braid') and len(q.data.splines) == 1 and q.data.splines[0].type == 'BEZIER']:
        bps = o.data.splines[0].bezier_points; pts = []
        for i in range(len(bps) - 1):
            sg_ = _ib(bps[i].co, bps[i].handle_right, bps[i + 1].handle_left, bps[i + 1].co, 60); pts += sg_ if i == 0 else sg_[1:]
        L_ = [0.0]
        for a_, b_ in zip(pts, pts[1:]): L_.append(L_[-1] + (b_ - a_).length)
        if L_[-1] < 0.004: continue
        n_ = max(8, int(L_[-1] / max(0.0015, o.data.bevel_depth * 0.5))); cu = o.data.copy(); cu.splines.clear(); sp_ = cu.splines.new('POLY'); sp_.points.add(n_); j_ = 0
        for i in range(n_ + 1):
            t_ = L_[-1] * i / n_
            while j_ < len(L_) - 2 and L_[j_ + 1] < t_: j_ += 1
            q_ = pts[j_].lerp(pts[j_ + 1], (t_ - L_[j_]) / max(1e-9, L_[j_ + 1] - L_[j_])); sp_.points[i].co = (*q_, 1)
        sp_.use_smooth = True; o['br_u'] = o['br_u'] * L_[-1] / max(1e-6, sum((bps[i + 1].co - bps[i].co).length for i in range(len(bps) - 1))); o.data = cu
if PASS == 'gltf':
    # Echtzeit-Modell: dieselbe Geometrie (Modifikatoren angewendet) in Weltkoordinaten, zusammengefasst je Bauteilgruppe/Material,
    # Lüfterringe mit Segment-Attributen (_LEDI, _GAIN), Rotoren je Lüfter getrennt. Dazu Materialien, Lichter, Kameras, Lüfter als JSON.
    dg = bpy.context.evaluated_depsgraph_get(); tmp = bpy.data.collections.new('rt'); sc.collection.children.link(tmp)
    buckets = {}; mats = {}; fans_rt = {}
    hidden = {o.name for o in bpy.data.objects if o.hide_render}
    for o in list(col.objects):
        if o.type not in ('MESH', 'CURVE') or o.get('deco') or o.name in hidden or o.name.startswith('floor'): continue
        r = o
        while r.parent: r = r.parent
        if r.name in hidden: continue
        m = o.active_material; mn = m.name if m else 'none'
        # Echtzeit-3D: kleine Farbdetails auf vorhandene Materialien legen (weniger Shader, schnellerer Start)
        _rm = 'slot' if mn.startswith('jack_') or mn in ('button', 'jack') else 'label' if mn == 'label_hi' else None
        if _rm and _rm in bpy.data.materials: mn = _rm; m = bpy.data.materials[_rm]
        if mn not in mats: mats[mn] = mat_desc(m)
        xg = xgroup(o); fan = o.get('fan'); rotor = None
        if xg == 'cable' and o.type == 'CURVE': continue   # Kabel/Schläuche: als Kurven in der JSON (folgen ihren Anschlüssen)
        if r.name.startswith('fan') and r.name[3:].isdigit() and '_bl' in o.name: rotor = f'fan{r.name[3:]}'
        if r.name.startswith('gpu_fanroot') and ('_bl' in o.name or o.name.endswith(('_hub', '_cap'))): rotor = r.name
        if rotor and rotor not in fans_rt:
            mw = r.matrix_world; fans_rt[rotor] = {'c': list(mw.translation), 'axis': list((mw.to_3x3() @ Vector((0, 0, 1))).normalized()), 'up': list((mw.to_3x3() @ Vector((0, 1, 0))).normalized()), 'slot': int(r['fanslot']) if r.get('fanslot') is not None else None,
                                                   'type': r.get('fantype'), 'dir': r.get('dir'), 'pos': r.get('pos'), 'gpu': r.name.startswith('gpu')}
        kind = 'ring' if fan is not None else 'rotor' if rotor else 'static'
        key = (xg, mn, kind, rotor or '', partcode(r.name if kind != 'static' else o.name))
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=False, depsgraph=dg)
        me.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0: me.flip_normals()
        if r.name.startswith('fan') and r.name[3:].isdigit():   # Teil eines Gehäuselüfters: Lüfterindex für Infinity-Spiegel (Lage/Achse)
            fa = me.attributes.new('_FAN', 'FLOAT', 'POINT'); fv = float(int(r.name[3:]) + 1)
            for a in fa.data: a.value = fv
        if kind == 'ring':
            seg = int(o.get('seg', -1)); f_ = int(fan)
            li = me.attributes.new('_LEDI', 'FLOAT', 'POINT'); gn = me.attributes.new('_GAIN', 'FLOAT', 'POINT')
            v = float(f_ * 24 + seg) if seg >= 0 else float(200 + f_)
            for a in li.data: a.value = v
            for a in gn.data: a.value = float(o.get('gain', 1.0))
            dp = me.attributes.new('_DEP', 'FLOAT', 'POINT'); m_ = re.search(r'_win(\d)_', o.name)
            for a in dp.data: a.value = float(m_.group(1)) if m_ else 0.0      # Spiegeltiefe der Fensterkonturen
        no = bpy.data.objects.new(o.name + '_rt', me); tmp.objects.link(no); buckets.setdefault(key, []).append(no)
    out = []
    for i, (key, objs) in enumerate(buckets.items()):
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1: bpy.ops.object.join()
        j = bpy.context.view_layer.objects.active; xg, mn, kind, rotor, pc = key
        j.name = f'{xg}.{mn}.{kind}.{i}'; j.data.materials.clear()
        j['xg'] = xg; j['mat'] = mn; j['kind'] = kind; j['rotor'] = rotor; j['part'] = pc
        out.append(j)
    # Innenlicht vorberechnen: die Innenlichter (in_*) wirken in Cycles nur diffus (nicht in Spiegelungen) – ihr Licht inkl. Schatten
    # und indirektem Licht wird je Vertex gebacken (_IRR = Beleuchtung ohne Farbe); große Flächen werden dafür feiner unterteilt.
    import bmesh as _bm
    for o in col.objects: o.hide_render = True
    for o in out:
        if o['kind'] == 'ring': continue
        bm = _bm.new(); bm.from_mesh(o.data)
        for _ in range(4):
            long_ = [e for e in bm.edges if e.calc_length() > 0.022]
            if not long_: break
            _bm.ops.subdivide_edges(bm, edges=long_, cuts=1, use_grid_fill=True)
        bm.to_mesh(o.data); bm.free()
    white = principled('bake_white', (0.8, 0.8, 0.8), 1.0)
    gpu_glow(1.0); FL_ = {f_: fan_lights(f_) for f_ in range(6)}
    for o in out: o.data.materials.clear(); o.data.materials.append(white)
    sc.cycles.samples = 48; sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = False; sc.render.bake.target = 'VERTEX_COLORS'
    sc.cycles.use_denoising = False
    def bake(on):
        for l in LIGHTS: l.hide_render = l.name not in on; l.light_linking.receiver_collection = None
        for l in [q for q in col.objects if q.type == 'LIGHT' and q.name.startswith(('gg', 'fl'))]: l.hide_render = l.name not in on; l.light_linking.receiver_collection = None
        for o in out: ca = o.data.color_attributes.new('bake', 'FLOAT_COLOR', 'POINT'); o.data.color_attributes.active_color = ca
        bpy.ops.object.select_all(action='DESELECT')
        for o in out: o.select_set(True)
        bpy.context.view_layer.objects.active = out[0]
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='VERTEX_COLORS'); res = []
        for o in out:
            ca = o.data.color_attributes['bake']; v = np.zeros(len(ca.data) * 4, np.float32); ca.data.foreach_get('color', v); res.append(v.reshape(-1, 4)[:, :3]); o.data.color_attributes.remove(ca)
        return res
    import numpy as np
    base_ = bake({l.name for l in LIGHTS if l.name.startswith('in_')} | (set() if not FL_[2] else {'gg0', 'gg1', 'gg2'}))
    fan_ = [bake({l.name for l in FL_[f_]}) if FL_[f_] else bake({'gg0', 'gg1', 'gg2'}) if f_ == 2 else None for f_ in range(6)]        # Licht je Lüfter mit Schatten und Rückstrahlung
    for n_, o in enumerate(out):
        skip = o['mat'] in ('glass',) or o['kind'] == 'ring'; nv_ = len(o.data.vertices)
        def put(name, a): at_ = o.data.attributes.new(name, 'FLOAT_VECTOR', 'POINT'); at_.data.foreach_set('vector', (np.zeros((nv_, 3), np.float32) if skip else np.asarray(a, np.float32)).ravel())
        put('_IRR', np.zeros((nv_, 3)) if o['mat'] in ('braid', 'braid_s') else base_[n_])
        fl_ = [f[n_].mean(axis=1) if f is not None else np.zeros(nv_) for f in fan_]
        put('_IRA', np.stack(fl_[:3], axis=1)); put('_IRB', np.stack(fl_[3:], axis=1)); o.data.materials.clear()
        if o['kind'] == 'ring':
            pass
    print('BAKE ok', sum(len(o.data.vertices) for o in out), 'Vertices', flush=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in out: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_extras=True, export_apply=False, export_materials='NONE',
                              export_attributes=True, export_normals=True, export_texcoords=False, export_cameras=False, export_lights=False, export_yup=False)
    for o in XOBJ.get('cable', []):
        if o.active_material and o.active_material.name not in mats: mats[o.active_material.name] = mat_desc(o.active_material)
    lights = []
    for l in LIGHTS:
        mw = l.matrix_world; rc = l.light_linking.receiver_collection
        lights.append({'n': l.name, 'p': list(mw.translation), 'dir': list((mw.to_3x3() @ Vector((0, 0, -1))).normalized()), 'x': list((mw.to_3x3() @ Vector((1, 0, 0))).normalized()),
                       'y': list((mw.to_3x3() @ Vector((0, 1, 0))).normalized()), 'size': l.data.size, 'sizeY': l.data.size_y if l.data.shape == 'RECTANGLE' else l.data.size,
                       'energy': l.data.energy, 'color': list(l.data.color), 'glossy': l.visible_glossy, 'link': rc.name if rc else None})
    shots = {k: {'lens': v[0], 'pos': list(v[1]), 'target': list(v[2])} for k, v in SHOTS.items()}
    cam = sc.camera
    info = {'model': {'style': STYLE, 'aio': AIO, 'radPos': RADPOS}, 'materials': mats, 'lights': lights, 'shots': shots, 'rotors': fans_rt,
            'groups': {g: {'label': XDEF[g][0], 'lo': list(XBB[g][0]), 'hi': list(XBB[g][1]), 'parent': XDEF[g][1], 'd': list(XDEF[g][2]), 'mount': [m for m in xmounts(g) if m]} for g in XG},
            'cables': [dict(zip(('n', 'a', 'b', 'r', 'mat'), (o.name, *CABLE_ENDS[next(k for k in CABLE_ENDS if o.name.startswith(k))], o.data.bevel_depth, o.active_material.name if o.active_material else 'braid'))) | dict(zip(('pts', 's'), cable_samples(o, 40)))
                       for o in XOBJ.get('cable', []) if o.type == 'CURVE'],
            'render': {'w': W, 'h': H, 'shot': SHOT, 'cam': {'mw': [list(r) for r in cam.matrix_world], 'lens': cam.data.lens, 'sensor': cam.data.sensor_width}}}
    with open(OUT.replace('.glb', '.json'), 'w') as fh: json.dump(info, fh)
    print('OK gltf', OUT, len(out), 'Teile', flush=True); sys.stdout.flush(); os._exit(0)   # ohne Blender-Teardown (stürzt nach dem Export teils ab)
if PASS == 'hdri':
    # Studio-Umgebung für die Echtzeit-Engine: dieselben Leuchtflächen (ohne Hauptlicht und Innenlichter) als Panorama um das Gehäuse
    for o in col.objects:
        if o.type in ('MESH', 'CURVE'): o.hide_render = True
    for o in bpy.data.objects:
        if o.name.startswith('floor'): o.hide_render = True
    bpy.context.view_layer.update()
    for l in LIGHTS:
        if l.name == 'key' or l.name.startswith('in_') or l.name == 'cu_key': continue
        sx, sy = l.data.size, (l.data.size_y if l.data.shape == 'RECTANGLE' else l.data.size)
        me = bpy.data.meshes.new(l.name + '_e'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
        for v in bm.verts: v.co.x *= sx; v.co.y *= sy
        bm.to_mesh(me); bm.free(); p = obj(l.name + '_e', me); p.matrix_world = l.matrix_world
        p.data.materials.append(emission(l.name + '_em', tuple(l.data.color), l.data.energy / (math.pi * sx * sy)))
        print('HDRI-FLAECHE', l.name, [round(v, 3) for v in p.matrix_world.translation], round(sx, 3), round(sy, 3), [round(min(v.co[i] for v in me.vertices), 3) for i in range(2)], flush=True)
    for l in LIGHTS: l.hide_render = True
    cam = sc.camera; cam.location = (0.0, 0.0, Z0 + Hh / 2); cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
    cam.data.type = 'PANO'; cam.data.panorama_type = 'EQUIRECTANGULAR'; cam.data.dof.use_dof = False
    sc.render.resolution_x, sc.render.resolution_y = W, H; cy.use_denoising = False; cy.samples = 16
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'HDR'; sc.render.filepath = OUT; bpy.ops.render.render(write_still=True); print('OK hdri', OUT, flush=True); raise SystemExit(0)
if PASS == 'xinfo':
    # Kamera, Gruppen (Lage, Versatz, Montagepunkte, Nachbarn) und Kabelkurven für die interaktive Explosion
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update(); cam = sc.camera; cd = cam.data
    info = {'w': W, 'h': H, 'cam': {'mw': [list(r) for r in cam.matrix_world], 'lens': cd.lens, 'sensor': cd.sensor_width, 'fit': cd.sensor_fit, 'shift': [cd.shift_x, cd.shift_y]},
            'config': {'style': STYLE, 'aio': AIO, 'radPos': RADPOS, 'radiator': int(CFG['cooling'].get('radiator', 240)), 'ram': len(RAMS), 'gpuMount': CFG['gpu'].get('mount', 'horizontal')}, 'groups': [], 'cables': []}
    for g in XG:
        lo, hi = XBB[g]; c = (lo + hi) / 2; pc = world_to_camera_view(sc, cam, c)
        fans_ = sorted({int(o['fan']) for o in XOBJ[g] if o.get('fan') is not None})
        info['groups'].append({'g': g, 'label': XDEF[g][0], 'parent': XDEF[g][1], 'd': [round(v, 4) for v in XDEF[g][2]], 'c': [round(v, 5) for v in c],
                               'lo': [round(v, 5) for v in lo], 'hi': [round(v, 5) for v in hi], 'mount': [[round(v, 5) for v in m] for m in xmounts(g) if m],
                               'near': xneighbors(g), 'fans': fans_, 'check': [round(pc.x * W, 2), round((1 - pc.y) * H, 2), round(pc.z, 4)]})
    for o in XOBJ.get('cable', []):
        if o.type != 'CURVE': continue
        key = next(k for k in CABLE_ENDS if o.name.startswith(k)); pts, sv = cable_samples(o)
        info['cables'].append({'n': o.name, 'a': CABLE_ENDS[key][0], 'b': CABLE_ENDS[key][1], 'r': round(o.data.bevel_depth, 5), 'mat': 'braid' if key in ('tube', 'pcie_cable', 'atx_cable', 'eps_cable') else 'ribbon', 'pts': pts, 's': sv})
    with open(OUT, 'w') as fh: json.dump(info, fh)
    print('OK xinfo', OUT, len(info['groups']), 'Gruppen', len(info['cables']), 'Kabel', flush=True); raise SystemExit(0)
if PASS.startswith(('x:', 'xi:')):
    # x:<g>  Lage im Verbund: andere Bauteile unsichtbar für die Kamera, werfen aber Schatten/Reflexe; Lüfter als Lichtgruppen
    # xi:<g> freigestellt: nur die Gruppe selbst (Licht, wenn das Bauteil weit von allen anderen entfernt ist)
    iso = PASS.startswith('xi:'); g = PASS.split(':', 1)[1]
    sc.render.film_transparent = True; sc.cycles.film_transparent_glass = True
    for o in bpy.data.objects:
        if o.name.startswith('floor'): o.hide_render = True
    for o in col.objects:
        if o.type not in ('MESH', 'CURVE') or o.get('deco'): continue
        if xgroup(o) == g: continue
        if iso: o.hide_render = True
        else: o.visible_camera = False; o.visible_transmission = False
    for l in LIGHTS: l.visible_transmission = False   # Leuchtflächen hinter dem Gehäuse nicht durch freigestelltes Glas sehen
    if g.startswith('glass'):                  # Studiolichter nicht als harte Streifen im Glas spiegeln (wirkt sonst wie ein Bauteil),
        for l in LIGHTS: l.visible_glossy = False    # (die Scheibenfläche markiert RØK1N über die Tiefe der Glasoberfläche)
    vl = sc.view_layers[0]
    if iso:
        sc.render.image_settings.color_mode = 'RGBA'; save('OPEN_EXR'); raise SystemExit(0)
    vl.use_pass_z = True; vl.use_pass_normal = True; vl.use_pass_object_index = True; vl.cycles.denoising_store_passes = True
    for nm in ['studio'] + [f'fan{k}' for k in range(7)]: vl.lightgroups.add(name=nm)
    for l in LIGHTS: l.lightgroup = 'studio'
    sc.world.lightgroup = 'studio'
    for o in col.objects:
        if o.get('fixedled'): o.lightgroup = 'studio'
    used = set()
    for o in RINGS:
        f = int(o['fan']); gn = o.get('gain', 1.0); set_mat(o, ring_emit((1, 1, 1), f'xw{gn}', 12.0 * gn)); o.lightgroup = f'fan{f}'; used.add(f)
    _xb = disc_emit((1, 1, 1), 'xbl')
    for f_ in sorted(used): fan_lights(f_, None, 3.0, f'fan{f_}')
    for o in col.objects:                          # Blätter leuchten in der mittleren Lüfterfarbe
        m_ = re.match(r'fan(\d)_bl\d', o.name)
        if m_ and int(m_.group(1)) in used: set_mat(o, _xb); o.lightgroup = f'fan{m_.group(1)}'
    for o in col.objects:   # Index: (Lüfter + 1) * 32 + Segment + 1 an den Ringen, 1 sonst (nur eigene Gruppe sichtbar)
        if o.type in ('MESH', 'CURVE'): o.pass_index = ((int(o['fan']) + 1) * 32 + (int(o['seg']) + 1 if o.get('seg', -1) >= 0 else 0)) if o.get('fan') is not None else 1
        _mb = re.match(r'fan(\d)_bl\d', o.name)     # leuchtende Lüfterscheibe: Segmentcode 31 (mittlere Lüfterfarbe)
        if _mb: o.pass_index = (int(_mb.group(1)) + 1) * 32 + 31
    sc.use_nodes = True; nt = sc.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    rl = nt.nodes.new('CompositorNodeRLayers'); fo = nt.nodes.new('CompositorNodeOutputFile'); fo.base_path = OUT
    fo.format.file_format = 'OPEN_EXR'; fo.format.color_depth = '32'; fo.format.exr_codec = 'ZIP'; fo.file_slots.clear()
    def outp(name, sock, den=False):
        fo.file_slots.new(name); src = rl.outputs[sock]
        if den:
            dn = nt.nodes.new('CompositorNodeDenoise'); dn.prefilter = 'ACCURATE'
            nt.links.new(src, dn.inputs['Image']); nt.links.new(rl.outputs['Denoising Normal'], dn.inputs['Normal']); nt.links.new(rl.outputs['Denoising Albedo'], dn.inputs['Albedo']); src = dn.outputs['Image']
        nt.links.new(src, fo.inputs[name])
    outp('image', 'Image'); outp('alpha', 'Alpha'); outp('studio', 'Combined_studio', True); outp('depth', 'Depth'); outp('normal', 'Normal'); outp('index', 'IndexOB')
    for f in sorted(used): outp(f'fan{f}', f'Combined_fan{f}', True)
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    bpy.ops.render.render(write_still=False); print('OK', PASS, OUT, flush=True); raise SystemExit(0)
if PASS == 'layers':
    # Projektionen der Gruppenschwerpunkte geschlossen/explodiert → Bildversatz je Ebene, Reihenfolge nach Kameraabstand
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update(); cam = sc.camera; res = {}
    for g, objs in GROUPS.items():
        if g == 'glass': continue
        pts = [o.matrix_world.translation for o in objs if o.type != 'EMPTY'] or [o.matrix_world.translation for o in objs]
        c = sum(pts, Vector()) / len(pts); d = Vector(EXPLODE.get(g, (0, 0, 0)))
        p1 = world_to_camera_view(sc, cam, c); p0 = world_to_camera_view(sc, cam, c - d)
        res[g] = {'dx': (p0.x - p1.x) * W, 'dy': (p1.y - p0.y) * H, 'dist': (cam.matrix_world.translation - c).length}
    if OUT.endswith('.json'):
        with open(OUT, 'w') as fh: json.dump(res, fh)
    print('LAYERS ' + json.dumps(res), flush=True); raise SystemExit(0)
if PASS.startswith('layer:'):
    g = PASS.split(':', 1)[1]; sc.render.film_transparent = True
    for o in col.objects:
        if o.type in ('MESH', 'CURVE') and (group_of(o) != g or o.get('deco')): o.hide_render = True
    sc.render.image_settings.color_mode = 'RGBA'; save('PNG'); raise SystemExit(0)
PAL = [tuple(c / 255 for c in q) for q in ((255, 150, 30), (255, 105, 28), (255, 60, 26), (255, 45, 60), (255, 45, 180), (190, 45, 255), (200, 255, 60), (222, 235, 50))]
PAL = [tuple(v ** 2.2 for v in q) for q in PAL]
if SHOT == 'ph_desk1': PAL = [(0.95, 0.03, 0.75)] * 8
def pal_at(t): x_ = (t % 1) * 8; i_ = int(x_); f_ = x_ - i_; return tuple(a * (1 - f_) + b_ * f_ for a, b_ in zip(PAL[i_ % 8], PAL[(i_ + 1) % 8]))
if PASS == 'photo':                            # dunkler Raum, nur die Lüfter leuchten; schwaches Restlicht, heller Durchgang hinter der Frontscheibe
    lights_off(); bg = sc.world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.55, 0.45, 0.75, 1); bg.inputs['Strength'].default_value = float(arg('--amb', 0.012))
    for o in RINGS:
        c = pal_at((o['seg'] + 0.5) / NSEG if o['seg'] >= 0 else 0.1); set_mat(o, ring_emit(c, f"{o['fan']}{o['seg']}{o.get('gain', 1.0)}", 3.2 * o.get('gain', 1.0)))
    DPAL = PAL if SHOT == 'ph_desk1' else [tuple((c / 255) ** 2.2 for c in q) for q in ((250, 190, 60), (250, 130, 50), (245, 110, 50), (245, 125, 50), (245, 165, 55), (235, 200, 55), (215, 215, 50), (240, 210, 55))]
    def dpal_at(t): x_ = (t % 1) * 8; i_ = int(x_); f_ = x_ - i_; return tuple(a * (1 - f_) + b_ * f_ for a, b_ in zip(DPAL[i_ % 8], DPAL[(i_ + 1) % 8]))
    for f_ in range(7): fan_lights(f_, dpal_at, float(arg('--pow', 1.0)))
    _pd = disc_emit((1, 1, 1), 'ph', 1.7, 0.75, DPAL)
    for o in col.objects:
        if re.match(r'fan\d_bl\d', o.name): set_mat(o, _pd)
        if o.get('fixedled'): set_mat(o, emission('ph_led', srgb('#a9dcff'), 7.0))
    if SHOT == 'ph_int': box('floor_door', (0.01, 0.5, 2.0), (1.45, 0.62, 0.4), emission('ph_door', (0.55, 0.62, 0.68), 0.16))
    gpu_glow(1.0)
    sc.view_settings.exposure = float(arg('--ev', 0.0)); save('PNG')
elif PASS == 'preview':
    cache = {}
    for o in RINGS:
        h = (o['fan'] / 6 + o['seg'] / NSEG * 0.3) % 1; c = colorsys.hsv_to_rgb(h, 0.9, 1.0); k = (o['fan'], o['seg'])
        set_mat(o, ring_emit(c, f'{k}{o.get("gain", 1.0)}', 12.0 * o.get('gain', 1.0)))
    for o in col.objects:                          # milchige Blätter leuchten in der Lüfterfarbe (Foto)
        m_ = re.match(r'fan(\d)_bl\d', o.name)
        if m_: set_mat(o, disc_emit(colorsys.hsv_to_rgb((int(m_.group(1)) / 6) % 1, 0.92, 1.0), f'bl{m_.group(1)}'))
    save('PNG')
elif PASS in ('base', 'neutral', 'base_n', 'base_c', 'base_i'):
    gpu_glow(1.0)
    save('PNG' if PASS == 'neutral' else 'OPEN_EXR')
elif PASS in ('open', 'open_n', 'open_c', 'open_i'):
    # Grundbild ohne Glas-Seitenwand (für die animierte Öffnung); Lichtsetzung identisch
    gpu_glow(1.0)
    for o in col.objects:
        if o.name.startswith('glass_side'): o.hide_render = True
    save('OPEN_EXR')
elif PASS.startswith('f') and PASS[1:].isdigit():
    fi = int(PASS[1:]); lights_off(); mm = {}
    blk = principled('blk', (0, 0, 0), 1.0)
    for o in col.objects:
        if o.get('fixedled'): set_mat(o, blk)          # feste GPU-Beleuchtung gehört nur ins Grundbild
    for o in RINGS:
        if o['fan'] == fi: g = o.get('gain', 1.0); set_mat(o, mm.setdefault(g, ring_emit((1, 1, 1), f'w{g}', 12.0 * g)))
    for o in col.objects:                          # Blätter dieses Lüfters: Streulicht der Nabe in der Lüfterfarbe
        if o.name.startswith(f'fan{fi}_bl'): set_mat(o, mm.get('bl') or mm.setdefault('bl', disc_emit((1, 1, 1), 'wbl')))
    fan_lights(fi, None, 3.0)                  # Licht dieses Lüfters auf seine Umgebung
    save('OPEN_EXR')
elif PASS == 'part':
    # Bauteil-Masken für Thermal/Load Vision (R = Code): 1 Platine, 2 Spannungswandler/IO, 3 CPU (Pumpe), 4 Radiator, 5/6 RAM,
    # 7 Grafikkarte, 8/9 M.2, 10 Chipsatz, 11 Netzteil, 12 Pumpendisplay+Schläuche
    raw_pass(cy)
    def code(n):
        if n.startswith(('chipset',)): return 10
        if n.startswith(('pcb', 'pcie', 'dimm', 'atx24')): return 1
        if n.startswith(('io_cover', 'vrm')): return 2
        if n.startswith(('pump_display', 'tube')): return 12
        if n.startswith(('pump', 'cooler_base')): return 3
        if n.startswith('cooler'): return 12
        if n.startswith(('radiator', 'rad_fin')): return 4
        if n.startswith('ram1'): return 5
        if n.startswith('ram3'): return 6
        if n.startswith('gpu'): return 7
        if n.startswith('m2_1'): return 8
        if n.startswith('m2_2'): return 9
        if n.startswith('psu'): return 11
        return 0
    for o in col.objects:
        if o.type not in ('MESH', 'CURVE') or o.get('deco'): continue
        set_mat(o, emission(f'pt_{o.name}', (code(o.name) / 255, 0, 0), 1.0))
    for o in col.objects:
        if o.name.startswith(('glass_', 'front_mesh')): o.hide_render = True    # Mesh-Front: Lüfter dahinter bleiben zuordenbar
    save('PNG')
elif PASS == 'id':
    # R = 10 + Lüfter, G = Segment + 1 (Ringe); B = 3 für alle Gehäuse-Pixel (Auswahl)
    raw_pass(cy)
    for o in col.objects:
        if o.type not in ('MESH', 'CURVE') or o.get('deco'): continue
        f = o.get('fan')
        set_mat(o, emission(f'id_{o.name}', (((10 + f) if f is not None else 0) / 255, ((o['seg'] + 1) if f is not None else 0) / 255, 3 / 255), 1.0))
    for o in col.objects:
        if o.name.startswith(('glass_', 'front_mesh')): o.hide_render = True
    for o in col.objects:                          # Lüfterscheibe mit Winkel-ID statt einzelner Blätter
        if o.get('iddisc') is not None: disc_id(o, int(o['iddisc']), 3)
        elif re.match(r'fan\d_bl\d', o.name) and bpy.data.objects.get(o.name.split('_')[0] + '_iddisc'): o.hide_render = True
    # Lage des Pumpendisplays im Bild (Mitte, Achsenendpunkte) für die Live-Anzeige der echten Messwerte in der Fotoansicht
    _pd = bpy.data.objects.get('pump_display')
    if _pd is not None:
        from bpy_extras.object_utils import world_to_camera_view
        bpy.context.view_layer.update(); _sc = bpy.context.scene; _cam = _sc.camera; _W, _H = _sc.render.resolution_x, _sc.render.resolution_y
        _c = _pd.matrix_world.translation.copy(); _c.y -= 0.0007; _r = 0.0286
        def _px(v): q = world_to_camera_view(_sc, _cam, v); return [round(q.x * _W, 2), round((1 - q.y) * _H, 2)]
        json.dump({'c': _px(_c), 'u': _px(_c + Vector((_r, 0, 0))), 'v': _px(_c + Vector((0, 0, _r)))}, open(os.path.join(os.path.dirname(os.path.abspath(OUT)), 'display.json'), 'w'))
    save('PNG')
