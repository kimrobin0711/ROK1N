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
L, Wd, Hh = {'panorama': (0.448, 0.215, 0.488), 'tower': (0.46, 0.22, 0.49), 'compact': (0.40, 0.21, 0.43)}[STYLE]   # Tiefe (x, vorne = +x), Breite (y, Glasseite = −y), Höhe
M = {
    'frame': brushed('frame', CASE_COL, 0.3, 0.6, (3, 420, 420), metal=0.2 if LIGHT_CASE else 1.0),
    'frame_v': brushed('frame_v', CASE_COL, 0.3, 0.6, (420, 420, 3), metal=0.2 if LIGHT_CASE else 1.0),
    'panel': powder('panel', CASE_COL if LIGHT_CASE else '#0f1013', 0.55),
    'glass': principled('glass', GLASS_COL, 0.02, trans=1.0, ior=1.4, spec=0.22),   # Tönung aus der Konfiguration
    'frit': principled('frit', srgb('#050506'), 0.3, coat=0.8),
    'mesh_hex': perforated('mesh_hex', '#141518', 0.0042, 0.36, 0.5, 0.4),
    'mesh_front': perforated('mesh_front', CFG['case'].get('color', '#121317'), 0.0042, 0.46, 0.5, 0.4, see=True),
    'mesh_top': perforated('mesh_top', '#121316', 0.003, 0.33, 0.55, 0.2),
    'pcb': pcb_mat('pcb'),
    'heatsink': brushed('heatsink', '#25272c', 0.34, 0.45, (420, 3, 420)),
    'heat_dark': brushed('heat_dark', '#16171b', 0.36, 0.4, (420, 3, 420)),
    'heat_hi': brushed('heat_hi', '#8d939b', 0.24, 0.6, (3, 420, 420)),
    'fin': principled('fin', srgb('#9aa0a7'), 0.3, metal=1.0),
    'nickel': principled('nickel', srgb('#c7ccd2'), 0.16, metal=1.0),
    'slot': principled('slot', srgb('#0b0b0d'), 0.45),
    'slot_steel': brushed('slot_steel', '#9097a0', 0.25, 0.5, (3, 420, 420)),
    'choke': powder('choke', '#2a2c30', 0.5, 2400, 0.4),
    'cap': principled('cap', srgb('#3a3d42'), 0.3, metal=0.8),
    'gold': principled('gold', srgb('#c9a24a'), 0.25, metal=1.0),
    'ram': powder('ram', '#17181b', 0.4, 2600, 0.35),
    'gpu': powder('gpu', '#1b1c20', 0.42, 2000, 0.35),
    'gpu_dark': powder('gpu_dark', '#111215', 0.5, 2000, 0.2),
    'gpu_acc': brushed('gpu_acc', '#8b9098', 0.25, 0.55, (3, 420, 420)),
    'gpu_bp': brushed('gpu_bp', '#17181c', 0.3, 0.55, (3, 420, 420)),
    'gpu_bar': principled('gpu_bar', srgb('#1c1f24'), 0.35, trans=0.3, sss=0.3),
    'gpu_led': emission('gpu_led', srgb('#e4fbf4'), 7.0),
    'pump': brushed('pump', '#141519', 0.28, 0.5, (420, 420, 3), coat=0.3),
    'display': principled('display', srgb('#030304'), 0.05, spec=0.7, coat=0.8),
    'braid': braid('braid', '#0e0e11', 0.62, 700),
    'braid_s': braid('braid_s', '#101013', 0.6, 1100),
    'rad': powder('rad', '#121316', 0.5, 2000, 0.3),
    'plastic': principled('plastic', srgb('#121214'), 0.45),
    'fan_frame': powder('fan_frame', '#141519', 0.42, 2600, 0.1),
    'blade': principled('blade', srgb('#2a2d33'), 0.3, trans=0.5, sss=0.2),      # mattierte, rauchgraue Blätter
    'mirror_top': principled('mirror_top', srgb('#2a2e36'), 0.03, metal=0.25, trans=0.82, spec=0.9),
    'mirror': principled('mirror', srgb('#c8ccd2'), 0.04, metal=1.0),   # halbdurchlässiger Spiegel der Nabe
    'gpu_blade': principled('gpu_blade', srgb('#121316'), 0.42),
    'blade_glow': principled('blade_glow', srgb('#d9dde3'), 0.45, trans=0.85, sss=0.8),   # milchige Blätter (Blade Glow)
    'blade_black': principled('blade_black', srgb('#0d0e10'), 0.4),
    'hub_cap': brushed('hub_cap', '#9aa1a9', 0.22, 0.7, (1, 1, 1)),
    'ring': principled('ring', srgb('#cfd4dc'), 0.3, sss=0.6, trans=0.4),
    'rubber': principled('rubber', srgb('#0a0a0b'), 0.8),
    'psu': powder('psu', '#111214', 0.5),
    'foot': brushed('foot', '#1a1b1f', 0.3, 0.6, (1, 1, 1)),
}
Z0 = 0.022                                   # Füße
def P(x, y, z): return (x, y, Z0 + z)
RX = (math.pi / 2, 0, 0); RY = (0, math.pi / 2, 0)
# ================= Gehäuse =================
for k, (sx, sy) in enumerate(((1, 1), (1, -1), (-1, 1), (-1, -1))):
    fx, fy = sx * (L / 2 - 0.045), sy * (Wd / 2 - 0.03)
    cyl(f'foot{k}', 0.017, Z0 - 0.004, (fx, fy, 0.004 + (Z0 - 0.004) / 2), M['foot'], verts=48, r2=0.014)
    cyl(f'foot_pad{k}', 0.0145, 0.004, (fx, fy, 0.002), M['rubber'], verts=48)
box('bottom', (L, Wd, 0.012), P(0, 0, 0.006), M['panel'], 0.003)
box('top', (L, Wd, 0.012), P(0, 0, Hh - 0.006), M['frame'], 0.004)
box('top_mesh', (L - 0.15, Wd - 0.05, 0.0012), P(-0.04, 0, Hh + 0.0004), M['mesh_top'], 0.0005)
box('backpanel', (L - 0.02, 0.008, Hh - 0.02), P(-0.02, Wd / 2 - 0.004, Hh / 2), M['panel'], 0.002)
if STYLE == 'panorama': box('side_mesh', (0.16, 0.006, Hh - 0.15), P(L / 2 - 0.09, Wd / 2 - 0.004, Hh / 2 + 0.04), M['mesh_hex'], 0.002)   # Lochblech vor den seitlichen Lüftern
box('rear', (0.012, Wd, Hh), P(-L / 2 + 0.006, 0, Hh / 2), M['panel'], 0.002)
box('rear_grille', (0.002, 0.11, 0.11), P(-L / 2 - 0.0005, 0.0, Hh - 0.105), M['mesh_hex'])
for k in range(7):                           # Slotblenden hinten mit Schrauben
    box(f'rear_slot{k}', (0.002, 0.016, 0.1), P(-L / 2 - 0.0008, -0.015 + 0.0, 0.135 + k * 0.0205), M['mesh_top'], 0.0005, rot=(math.pi / 2, 0, 0))
    cyl(f'rear_slot_screw{k}', 0.0028, 0.003, P(-L / 2 - 0.002, 0.045, 0.135 + k * 0.0205), M['heat_hi'], rot=RY, verts=20)
box('rear_io', (0.002, 0.045, 0.16), P(-L / 2 - 0.0006, 0.06, Hh - 0.18), M['heat_dark'], 0.0005)
for k in range(8): box(f'rear_port{k}', (0.004, 0.014, 0.008), P(-L / 2 - 0.0015, 0.05 + (k % 2) * 0.018, Hh - 0.24 + (k // 2) * 0.03), M['slot'], 0.0008)
for k, z in enumerate((Hh - 0.04, 0.05)): cyl(f'thumb{k}', 0.0055, 0.006, P(-L / 2 - 0.004, -Wd / 2 + 0.012, z), M['heat_hi'], rot=RY, verts=32)
box('pillar_rf', (0.012, 0.012, Hh), P(L / 2 - 0.006, Wd / 2 - 0.006, Hh / 2), M['frame_v'], 0.002)
box('rail_side_top', (L - 0.012, 0.008, 0.008), P(0.0, -Wd / 2 + 0.004, Hh - 0.016), M['frame'], 0.0015)
# Glas: Seite (−y) und Front (+x) mit schwarzem Siebdruckrand, randlos verklebt
GF0 = 0.125
box('glass_side', (L - 0.012, 0.004, Hh - 0.026), P(0.004, -Wd / 2 + 0.002, Hh / 2), M['glass'], 0.0015)
if STYLE == 'panorama':
    box('glass_front', (0.004, Wd - 0.012, Hh - 0.013 - GF0), P(L / 2 - 0.002, -0.004, GF0 + (Hh - 0.013 - GF0) / 2), M['glass'], 0.0015)
else:   # klassischer/kompakter Tower: Lochblech-Front über die ganze Höhe mit Rahmen, Säule vorne links
    box('front_mesh', (0.006, Wd - 0.03, Hh - 0.04), P(L / 2 - 0.003, 0, Hh / 2), M['mesh_front'], 0.002)
    for k, (zz, hh) in enumerate(((Hh - 0.01, 0.02), (0.01, 0.02))): box(f'front_rail{k}', (0.012, Wd, hh), P(L / 2 - 0.006, 0, zz), M['frame'], 0.003)
    for k, yy in enumerate((-Wd / 2 + 0.0075, Wd / 2 - 0.0075)): box(f'front_post{k}', (0.012, 0.015, Hh), P(L / 2 - 0.006, yy, Hh / 2), M['frame_v'], 0.003)
for nm, sz, lc in (('glass_side_frit_t', (L - 0.012, 0.0008, 0.012), P(0.004, -Wd / 2 + 0.0045, Hh - 0.019)), ('glass_side_frit_b', (L - 0.012, 0.0008, 0.016), P(0.004, -Wd / 2 + 0.0045, 0.021)),
                   ('glass_side_frit_r', (0.01, 0.0008, Hh - 0.026), P(-L / 2 + 0.015, -Wd / 2 + 0.0045, Hh / 2))):
    box(nm, sz, lc, M['frit'])
if STYLE == 'panorama':
    box('front_band', (0.008, Wd, 0.014), P(L / 2 - 0.004, 0, GF0 - 0.007), M['frame'], 0.002)
    box('front_low', (0.006, Wd - 0.01, GF0 - 0.026), P(L / 2 - 0.003, 0, 0.012 + (GF0 - 0.026) / 2), M['mesh_hex'], 0.002)
# I/O-Leiste oben vorne: Ein-Taste, RGB-Taste (Gehäusebeleuchtung per Knopf), USB, USB-C, Audio
IOX = L / 2 - 0.035
cyl('io_power', 0.0075, 0.003, P(IOX, -0.045, Hh + 0.0015), M['heat_hi'], verts=48)
cyl('io_power_ring', 0.0086, 0.0012, P(IOX, -0.045, Hh + 0.0006), M['slot'], verts=48)
box('io_rgb', (0.01, 0.006, 0.0025), P(IOX, -0.02, Hh + 0.0012), M['heat_hi'], 0.001)
for k, y in enumerate((0.005, 0.022)): box(f'io_usb{k}', (0.006, 0.013, 0.0012), P(IOX, y, Hh + 0.0004), M['slot'], 0.0006)
box('io_usbc', (0.004, 0.009, 0.0012), P(IOX, 0.04, Hh + 0.0004), M['slot'], 0.0008)
cyl('io_audio', 0.0026, 0.0012, P(IOX, 0.058, Hh + 0.0004), M['slot'], verts=16)
# ================= Netzteilkammer =================
SH = 0.105
box('shroud', (L - 0.02, Wd - 0.02, 0.003), P(0, 0, SH), M['mesh_hex'], 0.001)
box('shroud_face', (L - 0.02, 0.003, SH - 0.012), P(0, -Wd / 2 + 0.03, SH / 2 + 0.006), M['frame'], 0.001)
box('psu', (0.16, 0.15, 0.086), P(-L / 2 + 0.1, 0.01, 0.055), M['psu'], 0.004)
box('psu_grille', (0.12, 0.12, 0.001), P(-L / 2 + 0.1, 0.01, 0.0985), M['mesh_hex'])
for k in range(3): box(f'grommet{k}', (0.02, 0.006, 0.07), P(-L / 2 + 0.035 + 0.244 + 0.016, Wd / 2 - 0.03, SH + 0.07 + k * 0.095), M['rubber'], 0.003)
# ================= Mainboard (ATX 305 × 244 mm) =================
MBY = Wd / 2 - 0.03
BX0, BZ0 = -L / 2 + 0.035, SH + 0.03
BW, BH = 0.244, (0.244 if STYLE == 'compact' else 0.305)   # ATX bzw. Micro-ATX im kompakten Gehäuse
def B(u, v, d=0.0): return (BX0 + u, MBY - d, Z0 + BZ0 + v)
BO = Vector(B(0, 0)); EU, EV, ED = (1, 0, 0), (0, 0, 1), (0, -1, 0)     # Platinenebene: u nach vorne, v nach oben, d zur Glasseite
def BP(name, pts, d0, d1, mat, bevel=0.0): return prism_w(name, pts, d0, d1, BO, EU, EV, ED, mat, bevel)
box('pcb', (BW, 0.0016, BH), B(BW / 2, BH / 2), M['pcb'], 0.0006)
for k, (u, v) in enumerate(((0.006, 0.006), (0.006, BH - 0.006), (0.13, 0.006), (0.13, BH - 0.006), (BW - 0.006, 0.006), (BW - 0.006, BH - 0.006), (0.13, BH / 2), (BW - 0.006, BH / 2), (0.006, BH / 2))):
    cyl(f'pcb_screw{k}', 0.0028, 0.002, B(u, v, 0.0015), M['heat_hi'], rot=RX, verts=24)
# I/O-Abdeckung: kantige Abdeckung mit Lichtkante (nur Material) und zwei Akzentlinien
BP('io_cover', [(0.004, BH - 0.145), (0.03, BH - 0.12), (0.036, BH - 0.06), (0.036, BH - 0.004), (0.004, BH - 0.004)], 0.002, 0.034, M['heat_dark'], 0.0015)
for k in range(2): BP(f'io_cover_line{k}', [(0.006 + k * 0.006, BH - 0.135 + k * 0.006), (0.009 + k * 0.006, BH - 0.135 + k * 0.006), (0.009 + k * 0.006, BH - 0.01), (0.006 + k * 0.006, BH - 0.01)], 0.034, 0.0348, M['heat_hi'])
# Spannungswandler-Kühlkörper oben und links mit gefrästen Rippen und abgeschrägter Kappe
BP('vrm_top', [(0.044, BH - 0.042), (0.152, BH - 0.042), (0.158, BH - 0.032), (0.158, BH - 0.012), (0.044, BH - 0.012)], 0.004, 0.02, M['heatsink'], 0.001)
for k in range(12): BP(f'vrm_fin{k}', [(0.048 + k * 0.0088, BH - 0.04), (0.0515 + k * 0.0088, BH - 0.04), (0.0515 + k * 0.0088, BH - 0.014), (0.048 + k * 0.0088, BH - 0.014)], 0.02, 0.031, M['heatsink'])
BP('vrm_cap', [(0.044, BH - 0.016), (0.158, BH - 0.016), (0.158, BH - 0.011), (0.044, BH - 0.011)], 0.02, 0.033, M['heat_hi'], 0.0005)
BP('vrm_left', [(0.038, BH - 0.155), (0.062, BH - 0.142), (0.062, BH - 0.05), (0.038, BH - 0.05)], 0.004, 0.024, M['heatsink'], 0.001)
for k in range(8): BP(f'vrm_lfin{k}', [(0.038, BH - 0.14 + k * 0.0105), (0.062, BH - 0.14 + k * 0.0105), (0.062, BH - 0.137 + k * 0.0105), (0.038, BH - 0.137 + k * 0.0105)], 0.024, 0.032, M['heatsink'])
# Bestückung: Spulen, Kondensatoren, Header, SATA, Batterie, 8-Pin-CPU, 24-Pin
for k in range(10): box(f'pcb_choke_t{k}', (0.0085, 0.006, 0.0085), B(0.05 + k * 0.0105, BH - 0.052, 0.004), M['choke'], 0.001)
for k in range(7): box(f'pcb_choke_l{k}', (0.0085, 0.006, 0.0085), B(0.07, BH - 0.07 - k * 0.0105, 0.004), M['choke'], 0.001)
for k in range(12): cyl(f'pcb_cap{k}', 0.0028, 0.008, B(0.05 + (k % 6) * 0.0115, 0.105 + (k // 6) * 0.012, 0.004), M['cap'], rot=RX, verts=20)
for k in range(4): box(f'pcb_sata{k}', (0.012, 0.007, 0.006), B(BW - 0.008, 0.03 + k * 0.009, 0.005), M['slot'], 0.0006)
for k in range(6): box(f'pcb_hdr{k}', (0.012, 0.006, 0.005), B(0.03 + k * 0.035, 0.008, 0.004), M['slot'], 0.0005)
for k in range(2): box(f'pcb_argb{k}', (0.008, 0.006, 0.004), B(0.205 + k * 0.012, BH - 0.03, 0.004), M['slot'], 0.0005)
cyl('pcb_cmos', 0.01, 0.003, B(0.215, 0.11, 0.004), M['heat_hi'], rot=RX, verts=32)
box('pcb_eps', (0.018, 0.012, 0.009), B(0.03, BH - 0.007, 0.008), M['slot'], 0.001)
box('atx24', (0.012, 0.014, 0.052), B(BW - 0.012, BH - 0.12, 0.008), M['slot'], 0.001)
for k in range(12): box(f'atx24_pin{k}', (0.0035, 0.002, 0.0035), B(BW - 0.0145 + (k % 2) * 0.0055, BH - 0.142 + (k // 2) * 0.0085, 0.0155), M['gold'])
# DIMM-Slots mit Riegeln; PCIe-Slots (oberer mit Stahlverstärkung)
for k in range(4):
    box(f'dimm{k}', (0.0068, 0.008, 0.136), B(0.168 + k * 0.0095, BH - 0.11, 0.004), M['slot'], 0.0008)
    box(f'dimm_latch{k}', (0.0068, 0.011, 0.007), B(0.168 + k * 0.0095, BH - 0.039, 0.007), M['slot'], 0.0008)
box('pcie1', (0.09, 0.009, 0.0075), B(0.085, BH - 0.2, 0.0045), M['slot'], 0.0008)
box('pcie1_armor', (0.091, 0.0095, 0.0085), B(0.085, BH - 0.2, 0.0055), M['slot_steel'], 0.0006)
for k, v in enumerate((0.115, 0.07)): box(f'pcie{k + 2}', (0.09 if k else 0.025, 0.008, 0.006), B(0.085 if k else 0.058, v, 0.004), M['slot'], 0.0008)
# M.2- und Chipsatz-Kühlkörper: Platten mit diagonalen Fräsungen
BP('m2_1', [(0.06, BH - 0.178), (0.158, BH - 0.178), (0.165, BH - 0.17), (0.165, BH - 0.152), (0.06, BH - 0.152)], 0.003, 0.009, M['heatsink'], 0.001)
for k in range(9): BP(f'm2_1_line{k}', [(0.07 + k * 0.01, BH - 0.175), (0.0735 + k * 0.01, BH - 0.175), (0.0805 + k * 0.01, BH - 0.155), (0.077 + k * 0.01, BH - 0.155)], 0.009, 0.0096, M['heat_hi'])
BP('m2_2', [(0.07, 0.022), (0.175, 0.022), (0.182, 0.03), (0.182, 0.05), (0.07, 0.05)], 0.003, 0.009, M['heatsink'], 0.001)
for k in range(10): BP(f'm2_2_line{k}', [(0.08 + k * 0.009, 0.025), (0.0835 + k * 0.009, 0.025), (0.0905 + k * 0.009, 0.047), (0.087 + k * 0.009, 0.047)], 0.009, 0.0096, M['heat_hi'])
BP('chipset', [(0.165, 0.035), (0.215, 0.035), (0.222, 0.045), (0.222, 0.085), (0.165, 0.085)], 0.003, 0.014, M['heatsink'], 0.0012)
for k in range(4): BP(f'chipset_line{k}', [(0.17, 0.042 + k * 0.01), (0.215, 0.042 + k * 0.01), (0.215, 0.0445 + k * 0.01), (0.17, 0.0445 + k * 0.01)], 0.014, 0.0146, M['heat_hi'])
# ================= Arbeitsspeicher: 2 × DDR5 (A2/B2), Kühlkörper mit kantiger Oberkante =================
RL = 0.133
prof = [(0.0, -RL / 2), (0.03, -RL / 2), (0.034, -RL / 2 + 0.01), (0.034, -0.03), (0.031, -0.022), (0.031, 0.024), (0.034, 0.032), (0.034, RL / 2 - 0.006), (0.031, RL / 2), (0.0, RL / 2)]
RAMS = (0, 1, 2, 3) if int(CFG['ram'].get('count', 2)) >= 4 else (1, 3)
for k in RAMS:
    u = 0.168 + k * 0.0095; o0 = Vector(B(u, BH - 0.11, 0.008))
    box(f'ram{k}', (0.0018, 0.03, RL - 0.004), B(u, BH - 0.11, 0.022), M['pcb'], 0.0004)
    for s in (-1, 1):
        prism_w(f'ram{k}_side{"lr"[s > 0]}', prof, s * 0.0012, s * 0.0028, o0, (0, -1, 0), (0, 0, 1), (1, 0, 0), M['ram'], 0.0006)
        inset = [(0.006, -0.05), (0.024, -0.05), (0.028, -0.042), (0.028, 0.02), (0.022, 0.026), (0.006, 0.026)]
        prism_w(f'ram{k}_panel{"lr"[s > 0]}', inset, s * 0.0028, s * 0.0034, o0, (0, -1, 0), (0, 0, 1), (1, 0, 0), M['heat_dark'], 0.0004)
        prism_w(f'ram{k}_acc{"lr"[s > 0]}', [(0.008, 0.032), (0.0095, 0.032), (0.026, 0.05), (0.0245, 0.05)], s * 0.0028, s * 0.0033, o0, (0, -1, 0), (0, 0, 1), (1, 0, 0), M['heat_hi'])
        for q in range(5):                         # feine Kühlrippen in der oberen Kante
            prism_w(f'ram{k}_rib{"lr"[s > 0]}{q}', [(0.0315, -0.018 + q * 0.0085), (0.0335, -0.018 + q * 0.0085), (0.0335, -0.0145 + q * 0.0085), (0.0315, -0.0145 + q * 0.0085)], s * 0.0028, s * 0.0031, o0, (0, -1, 0), (0, 0, 1), (1, 0, 0), M['heat_hi'])
    box(f'ram{k}_top', (0.0062, 0.0035, RL - 0.03), B(u, BH - 0.11 + 0.003, 0.0405), M['heat_dark'], 0.0008)
    box(f'ram{k}_line', (0.0064, 0.0006, 0.045), B(u, BH - 0.11 + 0.012, 0.0425), M['heat_hi'])
    box(f'ram{k}_gold', (0.0019, 0.0035, RL - 0.012), B(u, BH - 0.11, 0.0055), M['gold'])
PX, PZ = 0.115, BH - 0.1
RADLEN = RADN * (RADFAN / 1000 + 0.005) + 0.03
if AIO:
    # ================= AIO: Pumpe mit rundem Display, Drehanschlüsse, geflochtene Schläuche, Radiator =================
    prism_w('pump_base', octagon(0.072, 0.016), 0.004, 0.016, B(PX, PZ, 0), EU, EV, ED, M['pump'], 0.002)
    cyl('pump', 0.035, 0.022, B(PX, PZ, 0.026), M['pump'], rot=RX, verts=96)
    cyl('pump_rim', 0.0365, 0.004, B(PX, PZ, 0.038), M['heat_hi'], rot=RX, verts=96, r2=0.0345)
    cyl('pump_rim2', 0.0352, 0.0012, B(PX, PZ, 0.0158), M['heat_hi'], rot=RX, verts=96)
    for k in range(4): cyl(f'pump_screw{k}', 0.0022, 0.002, B(PX + (k % 2 * 2 - 1) * 0.026, PZ + (k // 2 * 2 - 1) * 0.026, 0.0168), M['heat_hi'], rot=RX, verts=20)
    disp = cyl('pump_display', 0.0315, 0.0012, B(PX, PZ, 0.0402), M['display'], rot=RX, verts=96); disp['display'] = 1
    for i, dv in enumerate((0.012, -0.012)):
        cyl(f'pump_fit{i}', 0.0068, 0.016, B(PX + 0.042, PZ + dv, 0.022), M['nickel'], rot=RY, verts=32)
        cyl(f'pump_fitr{i}', 0.0075, 0.004, B(PX + 0.036, PZ + dv, 0.022), M['nickel'], rot=RY, verts=32)
        for g in range(3): cyl(f'pump_fitg{i}{g}', 0.0072, 0.0008, B(PX + 0.044 + g * 0.003, PZ + dv, 0.022), M['slot'], rot=RY, verts=32)   # Rändelung
    if RADPOS == 'front':
        RX0 = L / 2 - 0.045; RCZ = (SH + Hh) / 2 + 0.01
        box('radiator', (0.024, 0.12, RADLEN - 0.035), P(RX0, -0.005, RCZ), M['rad'], 0.002)
        for k in range(2): box(f'radiator_tank{k}', (0.03, 0.124, 0.018), P(RX0, -0.005, RCZ + (k * 2 - 1) * (RADLEN / 2 - 0.009)), M['plastic'], 0.003)
        nf = int((RADLEN - 0.05) / 0.003)
        for k in range(nf): box(f'rad_fin{k}', (0.0225, 0.116, 0.0005), P(RX0 + 0.0012, -0.005, RCZ - (RADLEN - 0.05) / 2 + k * 0.003), M['fin'])
        ports = [P(RX0 - 0.019, -0.035 + k * 0.024, RCZ - RADLEN / 2 + 0.009) for k in range(2)]; prot = RY
    else:
        RADZ = Hh - 0.04; RX0 = 0.02 + (0.0 if RADN == 2 else -0.04)
        box('radiator', (RADLEN - 0.035, 0.12, 0.024), P(RX0, -0.005, RADZ), M['rad'], 0.002)
        for k in range(2): box(f'radiator_tank{k}', (0.018, 0.124, 0.03), P(RX0 + (k * 2 - 1) * (RADLEN / 2 - 0.009), -0.005, RADZ), M['plastic'], 0.003)
        nf = int((RADLEN - 0.05) / 0.003)
        for k in range(nf): box(f'rad_fin{k}', (0.0005, 0.116, 0.0225), P(RX0 - (RADLEN - 0.05) / 2 + k * 0.003, -0.005, RADZ - 0.0012), M['fin'])
        ports = [P(RX0 + RADLEN / 2 - 0.009, -0.035 + k * 0.024, RADZ - 0.019) for k in range(2)]; prot = (0, 0, 0)
    for k, pp in enumerate(ports): cyl(f'radiator_port{k}', 0.006, 0.012, pp, M['nickel'], rot=prot, verts=32)
    for i, dv in enumerate((0.012, -0.012)):
        x0, y0, z0 = B(PX + 0.05, PZ + dv, 0.022); xe, ye, ze = ports[i]
        if RADPOS == 'front': xe -= 0.008; mid = ((x0 + xe) / 2, y0 - 0.025, z0 - 0.02 - i * 0.01)
        else: ze -= 0.007; mid = (x0 + 0.03, y0 - 0.02, z0 + 0.02 + i * 0.01)
        curve(f'tube{i}', [(x0, y0, z0), mid, (xe - 0.02, ye - 0.01, ze - (0.06 if RADPOS != 'front' else -0.04)), (xe, ye, ze)], 0.0066, M['braid'])
        cyl(f'tube_ferr{i}', 0.0074, 0.012, (xe, ye, ze + (0.002 if RADPOS != 'front' else 0)), M['nickel'], verts=32, rot=prot)
        cyl(f'tube_ferrp{i}', 0.0074, 0.01, (x0 - 0.002, y0, z0), M['nickel'], rot=RY, verts=32)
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
# ================= Grafikkarte (generisch, passend zur RTX 4070 SUPER: 267 mm, 2,5 Slots, zwei Lüfter) =================
GZ = BH - 0.2 - 0.03
GL, GD, GT = 0.267, 0.112, 0.05
gx0 = -L / 2 + 0.012 + GL / 2 + 0.002; gy0 = MBY - 0.0095 - GD / 2; gz0 = Z0 + BZ0 + GZ
def G(x, y, z): return (gx0 + x, gy0 + y, gz0 + z)
GO = Vector(G(0, 0, 0)); EX, EYv, EZ = (1, 0, 0), (0, 1, 0), (0, 0, 1)
ys = -GD / 2                                      # Kante zur Glasseite
outline = [(-GL / 2, -GD / 2 + 0.004), (GL / 2 - 0.02, -GD / 2 + 0.004), (GL / 2, -GD / 2 + 0.024), (GL / 2, GD / 2 - 0.006), (-GL / 2, GD / 2 - 0.006)]
prism_w('gpu_backplate', outline, GT / 2 - 0.003, GT / 2, GO, EX, EYv, EZ, M['gpu_bp'], 0.0012)
for k in range(6): box(f'gpu_bp_vent{k}', (0.006, 0.06, 0.0006), G(GL / 2 - 0.03 - k * 0.009, 0.005, GT / 2 + 0.0002), M['slot'])
for k, (x, y) in enumerate(((-0.11, 0.04), (-0.11, -0.04), (0.08, 0.04), (0.08, -0.04), (-0.015, 0.0))): cyl(f'gpu_bp_screw{k}', 0.0022, 0.001, G(x, y, GT / 2 + 0.0004), M['heat_hi'], verts=20)
box('gpu_pcb', (GL - 0.01, GD - 0.01, 0.0016), G(-0.005, 0.0, GT / 2 - 0.0045), M['pcb'])
for k in range(108): box(f'gpu_fin{k}', (0.00045, GD - 0.016, 0.026), G(-GL / 2 + 0.012 + k * 0.0022, 0.002, 0.004), M['fin'])
WX0, WX1 = 0.048, GL / 2 - 0.014                # Lüftungsfenster vorne: dort sind Finnen und Heatpipe-Bögen sichtbar
for k in range(3):
    xa = WX0 + 0.012 + k * 0.025; xb = xa + 0.014; zc = 0.002 + (k % 2) * 0.008
    curve(f'gpu_pipe{k}', [G(xa, ys + 0.03, zc), G(xa, ys + 0.004, zc), G((xa + xb) / 2, ys - 0.0005, zc), G(xb, ys + 0.004, zc), G(xb, ys + 0.03, zc)], 0.0028, M['nickel'], res=4)
shroud = [(-GL / 2, -GD / 2), (GL / 2 - 0.022, -GD / 2), (GL / 2, -GD / 2 + 0.022), (GL / 2, GD / 2 - 0.012), (GL / 2 - 0.012, GD / 2), (-GL / 2, GD / 2)]
sh = prism_w('gpu_shroud', shroud, -GT / 2, -GT / 2 + 0.013, GO, EX, EYv, EZ, M['gpu'], 0.0016)
for k, fx in enumerate((-0.062, 0.06)):
    cut = cyl(f'gpu_cut{k}', 0.047, 0.05, G(fx, 0.002, -GT / 2), M['gpu']); cut.hide_render = True; cut['deco'] = 1
    mo = sh.modifiers.new(f'c{k}', 'BOOLEAN'); mo.object = cut; mo.operation = 'DIFFERENCE'; sh.modifiers.move(len(sh.modifiers) - 1, 0)
    root = bpy.data.objects.new(f'gpu_fanroot{k}', None); col.objects.link(root); root.location = G(fx, 0.002, -GT / 2 + 0.006); root.rotation_euler = (math.pi, 0, 0)
    for b in range(11):
        bl = blade(f'gpu_fan{k}_bl{b}', 0.016, 0.044, b / 11 * 2 * math.pi, 0.42, 0.007, 0.0016, 0.0011, M['gpu_blade'], sweep=0.45); bl.parent = root
    hb = cyl(f'gpu_fan{k}_hub', 0.0165, 0.008, (0, 0, 0.001), M['gpu_dark'], verts=48); hb.parent = root
    hc = cyl(f'gpu_fan{k}_cap', 0.012, 0.002, (0, 0, 0.0055), M['hub_cap'], verts=48); hc.parent = root
    rr = cyl(f'gpu_fan{k}_ring', 0.0475, 0.0016, (0, 0, -0.0045), M['gpu_acc'], verts=96, r2=0.0485); rr.parent = root
# Kante zur Glasseite (nach Foto): dunkle, zweistufige Blende mit Fase, Lüftungsfenster vorne mit schrägen Lamellen,
# angewinkeltes Leuchtelement am Slotende – leuchtet fest weiß (nicht steuerbar, in RØK1N so gekennzeichnet)
EXd = (1, 0, 0); EZd = (0, 0, 1); EY_ = (0, 1, 0)
low = [(-GL / 2, -GT / 2), (WX0, -GT / 2), (WX0, -0.006), (-GL / 2, -0.006)]
prism_w('gpu_edge_low', low, -0.0035, 0.0, G(0, ys, 0), EXd, EZd, EY_, M['gpu_dark'], 0.0012)
up = [(-GL / 2, -0.006), (WX0 - 0.006, -0.006), (WX0, 0.0), (WX0, GT / 2 - 0.004), (-GL / 2, GT / 2 - 0.004)]
prism_w('gpu_edge_up', up, -0.002, 0.0015, G(0, ys, 0), EXd, EZd, EY_, M['gpu'], 0.001)          # obere Stufe 1,5 mm zurückgesetzt
win = [(WX0, -GT / 2), (WX1 - 0.012, -GT / 2), (WX1, -GT / 2 + 0.012), (WX1, GT / 2 - 0.004), (WX0, GT / 2 - 0.004)]
frame = prism_w('gpu_window', win, -0.0035, 0.0, G(0, ys, 0), EXd, EZd, EY_, M['gpu_dark'], 0.001)
hole = prism_w('gpu_window_cut', [(WX0 + 0.004, -GT / 2 + 0.005), (WX1 - 0.014, -GT / 2 + 0.005), (WX1 - 0.004, -GT / 2 + 0.014), (WX1 - 0.004, GT / 2 - 0.009), (WX0 + 0.004, GT / 2 - 0.009)], -0.01, 0.01, G(0, ys, 0), EXd, EZd, EY_, M['gpu_dark'])
hole.hide_render = True; hole['deco'] = 1; mo = frame.modifiers.new('win', 'BOOLEAN'); mo.object = hole; mo.operation = 'DIFFERENCE'; frame.modifiers.move(len(frame.modifiers) - 1, 0)
for k in range(16):                               # schräge Lamellen im Fenster
    x = WX0 + 0.008 + k * 0.0047
    o = box(f'gpu_slat{k}', (0.0022, 0.0028, GT - 0.016), G(x, ys - 0.0012, -0.002), M['gpu_dark'], 0.0003); o.rotation_euler = (0, 0.5, 0)
box('gpu_chamfer', (WX0 + GL / 2 - 0.004, 0.0018, 0.0016), G((WX0 - GL / 2) / 2, ys - 0.0028, GT / 2 - 0.0055), M['gpu_acc'], 0.0004)    # Fase oben mit Lichtkante
box('gpu_line', (GL / 2 + WX0 - 0.03, 0.0008, 0.0012), G((WX0 - GL / 2) / 2 + 0.012, ys - 0.0038, -GT / 2 + 0.0055), M['gpu_acc'])
# Leuchtelement: gestrecktes Sechseck mit Spitze, innen ein matter Diffusor
EL0, EL1, EZc, EH = -0.112, -0.022, 0.006, 0.0105
box('gpu_bar', (EL1 - EL0 - 0.012, 0.0012, EH - 0.004), G((EL0 + EL1) / 2, ys - 0.0036, EZc), M['gpu_bar'], 0.0005)
for nm, (xa, za), (xb, zb) in (('t', (EL0 + 0.008, EZc + EH / 2), (EL1 - 0.008, EZc + EH / 2)), ('b', (EL0 + 0.008, EZc - EH / 2), (EL1 - 0.008, EZc - EH / 2)),
                               ('lt', (EL0, EZc), (EL0 + 0.008, EZc + EH / 2)), ('lb', (EL0, EZc), (EL0 + 0.008, EZc - EH / 2)),
                               ('rt', (EL1 - 0.008, EZc + EH / 2), (EL1, EZc)), ('rb', (EL1 - 0.008, EZc - EH / 2), (EL1, EZc)),
                               ('c', (EL1 - 0.03, EZc), (EL1 - 0.014, EZc))):
    ln = math.hypot(xb - xa, zb - za); o = box(f'gpu_led_{nm}', (ln + 0.0012, 0.0014, 0.0013), G((xa + xb) / 2, ys - 0.0042, (za + zb) / 2), M['gpu_led'], 0.0003)
    o.rotation_euler = (0, -math.atan2(zb - za, xb - xa), 0); o['fixedled'] = 1
box('gpu_bracket', (0.0018, GD + 0.008, 0.06), G(-GL / 2 - 0.0012, 0.004, 0.0), M['slot_steel'], 0.0005)
box('gpu_power', (0.022, 0.009, 0.01), G(0.075, ys + 0.002, GT / 2 + 0.005), M['slot'], 0.001)
for k in range(3): box(f'gpu_port{k}', (0.0025, 0.016, 0.008), G(-GL / 2 - 0.0028, -0.03 + k * 0.022, -0.012), M['slot'], 0.0006)   # DisplayPort/HDMI in der Slotblende
for k in range(4): box(f'gpu_pin{k}', (0.003, 0.004, 0.003), G(0.0675 + k * 0.005, ys + 0.002, GT / 2 + 0.0105), M['gold'])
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
gx, gy, gz = (bpy.data.objects['gpu_power'].matrix_world @ Vector((0, 0, 0.005)))
# Geflochtene Kabel: 12V-2×6 zur Karte, 24-Pin-Bündel, 8-Pin-CPU
for s in range(4): curve(f'pcie_cable{s}', [(gx - 0.007 + s * 0.0047, gy, gz), (gx - 0.007 + s * 0.0047, gy - 0.004, gz + 0.03), (gx + 0.04 + s * 0.004, MBY - 0.02, gz + 0.05), (BX0 + BW + 0.02, MBY + 0.004, gz + 0.03)], 0.0022, M['braid_s'], res=3)
x, y, z = B(BW - 0.012, BH - 0.12, 0.016)
for s in range(6): curve(f'atx_cable{s}', [(x, y, z - 0.022 + s * 0.0088), (x + 0.018, y - 0.004, z - 0.022 + s * 0.0088), (x + 0.03, MBY + 0.006, z - 0.02 + s * 0.0078)], 0.0032, M['braid_s'], res=3)
x, y, z = B(0.03, BH - 0.007, 0.014)
for s in range(2): curve(f'eps_cable{s}', [(x - 0.004 + s * 0.008, y, z), (x - 0.006 + s * 0.008, y - 0.006, z + 0.02), (x - 0.03 + s * 0.008, MBY + 0.004, z + 0.03)], 0.003, M['braid_s'], res=3)
# ================= Lüfter: achteckiger Rahmen mit Lichtkanten, geschwungene Blätter, Infinity-Nabe =================
NSEG = 24; FANS = []
def fan(name, idx, loc, rot, style='infinity', size=120):
    root = bpy.data.objects.new(name, None); col.objects.link(root); root.location = loc; root.rotation_euler = rot
    root.scale = (size / 120,) * 3; root['fanslot'] = idx; root['fantype'] = style
    def add(o): o.parent = root; return o
    C = 0.024; h = 0.06
    fr = add(prism_w(f'{name}_frame', octagon(0.12, C), -0.0125, 0.0125, (0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1), M['fan_frame'], 0.0016))
    cut = cyl(f'{name}_cut', 0.0585, 0.04, (0, 0, 0), M['fan_frame']); cut.hide_render = True; cut.hide_viewport = True; cut['deco'] = 1; cut.parent = root
    mo = fr.modifiers.new('bore', 'BOOLEAN'); mo.object = cut; mo.operation = 'DIFFERENCE'; fr.modifiers.move(len(fr.modifiers) - 1, 0)
    # Lichtkanten an den vier Schrägen (Rahmenbeleuchtung) – leuchten in der mittleren Lüfterfarbe
    rc = (h - C / 2) * math.sqrt(2)
    LIT = style != 'minimal'
    for c4 in range(4 if LIT else 0):
        a = math.pi / 4 + c4 * math.pi / 2
        for zz in (0.0105, -0.0105):                # je eine feine Lichtlinie an Vorder- und Hinterkante der Schräge
            o = add(box(f'{name}_edge{c4}{"fb"[zz < 0]}', (C * math.sqrt(2) - 0.008, 0.0014, 0.0022), (math.cos(a) * (rc + 0.0003), math.sin(a) * (rc + 0.0003), zz), M['ring'], 0.0003)); o.rotation_euler = (0, 0, a + math.pi / 2); o['fan'] = idx; o['seg'] = -1
    bm_ = M['blade_glow'] if style == 'bladeglow' else M['blade_black'] if style == 'minimal' else M['blade']
    for b in range(9):
        add(blade(f'{name}_bl{b}', 0.031, 0.0555, b / 9 * 2 * math.pi, 0.5, 0.012, 0.0022, 0.0013, bm_, sweep=0.4))
    for k in range(4):                         # Stator-Streben hinten
        a = k * math.pi / 2 + 0.3; o = add(box(f'{name}_strut{k}', (0.03, 0.004, 0.003), (math.cos(a) * 0.044, math.sin(a) * 0.044, -0.0105), M['fan_frame'])); o.rotation_euler = (0, 0, a)
    # Nabe je Typ: Infinity (Spiegel + gestaffelte Ringe), LCD (rundes Display), sonst geschlossene Kappe
    if style == 'infinity':
        add(cyl(f'{name}_hub', 0.031, 0.002, (0, 0, -0.008), M['mirror'], verts=64))
        add(annulus(f'{name}_hubwall', 0.0322, 0.0296, 0, 2 * math.pi, 0.02, M['fan_frame'], n=64))
        add(cyl(f'{name}_hubtop', 0.0296, 0.0008, (0, 0, 0.0105), M['mirror_top'], verts=64))
    elif style == 'lcd':
        add(cyl(f'{name}_hub', 0.031, 0.02, (0, 0, 0.0), M['fan_frame'], verts=64))
        d = add(cyl(f'{name}_lcd', 0.027, 0.001, (0, 0, 0.0104), M['display'], verts=64)); d['display'] = 1
    else:
        add(cyl(f'{name}_hub', 0.0305, 0.02, (0, 0, 0.0), M['blade_black'] if style == 'minimal' else M['fan_frame'], verts=64))
        add(cyl(f'{name}_hubcap', 0.024, 0.0012, (0, 0, 0.0104), M['hub_cap'] if style != 'minimal' else M['fan_frame'], verts=64))
    RINGSPEC = {'infinity': (('ro', 0.0605, 0.0567, 0.0118, 1.0), ('ri', 0.0294, 0.0279, 0.0098, 1.0), ('rj', 0.0274, 0.0262, 0.006, 0.62),
                             ('rk', 0.0253, 0.0243, 0.0025, 0.4), ('rl', 0.0233, 0.0225, -0.001, 0.24), ('rm', 0.0214, 0.0208, -0.0045, 0.13)),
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
SFX, SFY = L / 2 - 0.09, Wd / 2 - 0.022
def ftype(f): return f.get('type') if f.get('type') in ('infinity', 'classic', 'dual', 'bladeglow', 'minimal', 'lcd') else FT
for k, f in enumerate(intake[:3]):
    sz = int(f.get('size', 120)); step = sz / 1000 + 0.008
    if STYLE == 'panorama':                       # seitlich an der rechten Wand, Licht zur Glasseite
        z = Hh - 0.186 - k * step if len(intake) > 2 else (0.302, 0.174)[k] if k < 2 else 0.05
        FANLIST.append((k, 'side', sz, f.get('dir', 'in'), ftype(f), P(SFX, SFY, z), (math.pi / 2, 0, 0)))
    else:                                         # vorne hinter dem Lochblech (bzw. am Frontradiator), Licht nach innen
        x = L / 2 - (0.07 if (AIO and RADPOS == 'front') else 0.028)
        z = Hh - 0.04 - sz / 2000 - 0.02 - k * step
        FANLIST.append((k, 'front', sz, f.get('dir', 'in'), ftype(f), P(x, -0.005, z), (0, -math.pi / 2, 0)))
for f in rear:
    FANLIST.append((3, 'rear', int(f.get('size', 120)), f.get('dir', 'out'), ftype(f), P(-L / 2 + 0.026, 0.0, Hh - 0.105), (0, -math.pi / 2, 0)))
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
for slot, pos, sz, dr, ty_, loc, rot in FANLIST:
    fan(f'fan{slot}', slot, loc, rot, ty_, sz); bpy.data.objects[f'fan{slot}']['dir'] = dr; bpy.data.objects[f'fan{slot}']['pos'] = pos
    if pos == 'side' and CFG.get('ledbars', True) and ty_ != 'minimal':
        # Leuchtleiste neben dem Lüfter: längliches Sechseck als Lichtkontur, innen eine zweite Linie (wie auf den Fotos)
        z = loc[2] - Z0; BXc, BY = SFX + 0.073, SFY + 0.004; k = slot
        box(f'ledbar_frame{k}', (0.02, 0.003, 0.114), P(BXc, BY + 0.003, z), M['fan_frame'], 0.003)
        segs = [((-0.0075, 0.0), (0.0015, 0.074)), ((0.0075, 0.0), (0.0015, 0.074))]
        for sgn in (1, -1):
            for side in (1, -1): segs.append(((side * 0.0045, sgn * 0.043), (0.0015, 0.012), side * sgn * 0.6))
            segs.append(((0.0, sgn * 0.0505), (0.0015, 0.008)))
        segs.append(((0.0, 0.0), (0.0012, 0.06)))
        for q, sg in enumerate(segs):
            (dx, dz), (w, hh) = sg[0], sg[1]
            o = box(f'ledbar{k}_{q}', (w, 0.003, hh), P(BXc + dx, BY, z + dz), M['ring'], 0.0005, rot=(0, sg[2] if len(sg) > 2 else 0, 0)); o['fan'] = k; o['seg'] = -1
save_model()
if PASS == 'info':
    print('FANS ' + json.dumps([{'slot': e[0], 'pos': e[1], 'size': e[2], 'dir': e[3], 'type': e[4], 'lit': e[4] != 'minimal'} for e in FANLIST]), flush=True); raise SystemExit(0)

# ================= Explosionsansicht: Komponentengruppen räumlich auseinandergezogen (gleiche Modelle, gleiche Materialien) =================
def group_of(o):
    r = o
    while r.parent: r = r.parent
    n = r.name
    if n.startswith(('glass_',)): return 'glass'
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
if SHOT == 'explode':
    for o in col.objects:
        if o.parent is None and group_of(o) in EXPLODE:
            d = EXPLODE[group_of(o)]; o.location = (o.location[0] + d[0], o.location[1] + d[1], o.location[2] + d[2])
        if group_of(o) == 'glass': o.hide_render = True          # Glas in der Explosionsansicht ausgeblendet
    bpy.context.view_layer.update()
floor('#040405', 0.16)
SHOTS = {   # Kamera: Linse, Position, Ziel, Blende, Fokus
    'editor': (42, (0.0, -1.16, Z0 + Hh / 2 + 0.03), (0.0, 0.0, Z0 + Hh / 2), 0, None),
    'cinematic': (40, (0.86, -0.95, 0.62), (0.0, 0.0, 0.245), 14, (0.1, -0.1, 0.27)),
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
    'sc_fan_macro': (85, tuple(Vector(F0) + Vector((-0.15, -0.37, 0.07))), tuple(Vector(F0) + Vector((-0.07, 0, 0.0))), 2.8, tuple(Vector(F0) + Vector((-0.05, -0.012, 0.04)))),
    'sc_fans': (42, tuple(Vector(FM) + Vector((-0.17, -0.45, 0.03))), tuple(Vector(FM) + Vector((-0.07, 0, 0))), 4.5, FM),
    'sc_gpu': (45, (gx0 + 0.14, gy0 - 0.33, gz0 - 0.05), (gx0 + 0.015, gy0 + 0.01, gz0 + 0.005), 3.5, (gx0 + 0.06, gy0 - GD / 2, gz0)),
    'sc_board': (40, (BX0 + 0.33, MBY - 0.19, Z0 + BZ0 + BH - 0.06), (BX0 + 0.15, MBY - 0.01, Z0 + BZ0 + BH - 0.12), 5.0, (BX0 + 0.185, MBY - 0.035, Z0 + BZ0 + BH - 0.11)),
    'sc_aio': (60, B(PX - 0.17, PZ + 0.10, 0.33), B(PX + 0.03, PZ - 0.01, 0.03), 4.0, B(PX, PZ, 0.04)),
    'sc_rad': (30, (0.04, -0.05, Z0 + Hh - 0.20), (0.03, 0.03, Z0 + Hh - 0.02), 4.0, (0.03, 0.03, Z0 + Hh - 0.04)),
    'sc_hero': (24, (0.80, -0.68, 0.17), (0.0, 0.02, 0.26), 6.0, (0.15, -0.1, 0.25)),
})
ln, cl, ct, fs, ff = SHOTS.get(SHOT, SHOTS['cinematic'])
camera(ln, cl, ct, fstop=fs, focus=ff)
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
area('key', (-0.25, -0.75, 1.55) if ED_ else (-0.55, -1.15, 1.15), 1.9, 150 if ED_ else 115, (1.0, 0.98, 0.96), (0.0, 0.0, Z0 + 0.22), sy=1.3, link=hw)
area('fill', (1.15, -0.6, 0.4), 1.6, 34, (0.9, 0.94, 1.0), (0.1, 0.0, Z0 + 0.22), sy=1.2, link=hw)
area('rim_l', (-0.8, 0.65, 0.5), 0.05, 46, (0.92, 0.96, 1.0), (0.0, 0.0, Z0 + 0.22), sy=1.1, link=hw)
area('rim_r', (0.55, 1.05, 0.65), 0.05, 46, (0.92, 0.96, 1.0), (0.0, 0.0, Z0 + 0.22), sy=1.1, link=hw)
area('kicker', (0.05, 0.35, 1.25), 0.06, 18, (0.95, 0.97, 1.0), (0.0, 0.0, Z0 + Hh), sy=0.9, link=hw, mirror=False)
area('soft_top', (0.0, -0.2, 1.4), 1.2, 8, (0.95, 0.97, 1.0), (0.0, 0.0, Z0 + Hh), sy=0.6, link=hw)       # breite Softbox: Reflexe auf Glas und Metall
area('in_top', (0.0, -0.094, Z0 + Hh - 0.17), 0.34, 10.0, (0.95, 0.97, 1.0), (0.0, 0.11, Z0 + Hh - 0.22), sy=0.2, link=hw_in, mirror=False)   # weiche Fläche hinter dem Glas, flach aufs Mainboard
area('in_low', (0.06, -0.10, Z0 + SH + 0.10), 0.32, 6.0, (0.95, 0.97, 1.0), (0.06, 0.11, Z0 + SH + 0.10), sy=0.05, link=hw_in, mirror=False)
area('in_front', (L / 2 - 0.03, -0.06, Z0 + 0.3), 0.22, 3.0, (0.95, 0.97, 1.0), (-0.1, 0.09, Z0 + 0.26), sy=0.3, link=hw_in, mirror=False)   # Streiflicht von vorne auf Mainboard und Grafikkarte
if CLOSE: area('cu_key', tuple(Vector(cl) + Vector((-0.12, 0.05, 0.25))), 0.5, 9, (1.0, 0.98, 0.96), ct, sy=0.4, link=hw)
if SHOT == 'sc_hero':                          # Untersicht ohne Seitenglas: sonst spiegelt es die Studioflächen großflächig
    for o in col.objects:
        if o.name.startswith('glass_side'): o.hide_render = True
if SHOT.startswith('sc_'):                      # Showcase: Leuchtflächen nicht direkt im Bild
    for o in bpy.data.objects:
        if o.type == 'LIGHT': o.visible_camera = False
        if SHOT == 'sc_hero' and o.name in ('soft_top', 'in_top', 'kicker'): o.visible_glossy = False   # Untersicht: keine Leuchtflächen im Glas
for _hp in [x for x in arg('--hide', '').split(',') if x]:
    for o in bpy.data.objects:
        if o.name.startswith(_hp): o.hide_render = True
cy = setup_render()
RINGS = [o for o in col.objects if o.get('fan') is not None]
def ring_emit(c, k, strength=12.0):
    m = principled(f're{k}', srgb('#cfd4dc'), 0.3, sss=0.6, trans=0.4); b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = strength; return m
import colorsys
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
if PASS == 'preview':
    cache = {}
    for o in RINGS:
        h = (o['fan'] / 6 + o['seg'] / NSEG * 0.3) % 1; c = colorsys.hsv_to_rgb(h, 0.9, 1.0); k = (o['fan'], o['seg'])
        set_mat(o, ring_emit(c, f'{k}{o.get("gain", 1.0)}', 12.0 * o.get('gain', 1.0)))
    save('PNG')
elif PASS in ('base', 'neutral'):
    save('PNG' if PASS == 'neutral' else 'OPEN_EXR')
elif PASS == 'open':
    # Grundbild ohne Glas-Seitenwand (für die animierte Öffnung); Lichtsetzung identisch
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
    save('PNG')
