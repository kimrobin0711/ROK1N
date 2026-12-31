"""Logitech MX Master 3S (124,9 × 84,3 × 51 mm) als Freiform nach Foto: Querschnitte von vorne (+y) nach hinten,
je Schnitt von der rechten Unterkante über den Rücken und die Daumenkante bis zur Daumenauflage (x < 0). Ohne Schriftzug."""
import math, bpy, bmesh, numpy as np
from studio import *
from premium_lib import curve as _curve
MM = 0.001
#        y    xR   zT  xK(First) xE  zE(Daumenkante) xC zC(Mulde) xW  zW(Auflage außen)
ST = [( 62.0, 17,  9,  -4, -19,  7.5, -19.5,  5.5, -20,  4.0),
      ( 59.0, 23, 15,  -4, -25, 12.0, -25.5,  7.0, -26,  4.5),
      ( 50.0, 27.5, 24, -4, -29, 20.0, -28.5, 9.0, -29.5, 5.0),
      ( 32.0, 30.5, 36.5, -5, -30.5, 30.5, -26.0, 13.5, -29,  5.5),
      ( 14.0, 32.5, 46, -6, -30, 37.5, -23.5, 15.5, -34.5,  6.5),
      ( -6.0, 33.0, 50.8, -7, -27.5, 38.0, -26.0, 18.0, -49,  8.5),
      (-26.0, 32.0, 48.0, -7, -26.0, 34.0, -35.0, 21.0, -51.5, 10.0),
      (-43.0, 28.5, 38.5, -6, -23.0, 27.0, -34.0, 19.0, -45, 11.0),
      (-55.0, 21.5, 25.5, -5, -18.0, 19.5, -26.0, 15.0, -33, 10.5),
      (-61.0, 13.5, 15.0, -4, -12.0, 13.0, -17.0, 11.0, -21,  8.5),
      (-63.4,  7.0,  6.6, -3,  -7.0,  6.3, -9.5,  6.0, -11,  5.6)]
_A = np.array(ST, float); _T = np.concatenate([[0], np.cumsum(np.hypot(np.diff(_A[:, 0]), np.diff(_A[:, 2]) * 0.7))]); _T /= _T[-1]
def _pchip(x, y, q):
    h = np.diff(x); d = np.diff(y) / h; m = np.zeros(len(x)); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x) - 1): m[i] = 0 if d[i - 1] * d[i] <= 0 else (3 * (h[i - 1] + h[i])) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i])
    i = np.clip(np.searchsorted(x, q) - 1, 0, len(h) - 1); t = (q - x[i]) / h[i]
    return (2*t**3-3*t**2+1)*y[i] + (t**3-2*t**2+t)*h[i]*m[i] + (-2*t**3+3*t**2)*y[i+1] + (t**3-t**2)*h[i]*m[i+1]
NS, SUB = 150, 14
def _cat(P, sub):
    P = np.array(P, float); Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []
    for i in range(1, len(Q) - 2):
        p0, p1, p2, p3 = Q[i - 1:i + 3]; t0 = 0.0; t1 = t0 + max(1e-4, np.linalg.norm(p1 - p0)) ** 0.5; t2 = t1 + max(1e-4, np.linalg.norm(p2 - p1)) ** 0.5; t3 = t2 + max(1e-4, np.linalg.norm(p3 - p2)) ** 0.5
        for k in range(sub):                       # zentripetal: keine Schleifen an der Daumenkante
            t = t1 + (t2 - t1) * k / sub
            A1 = (t1-t)/(t1-t0)*p0 + (t-t0)/(t1-t0)*p1; A2 = (t2-t)/(t2-t1)*p1 + (t-t1)/(t2-t1)*p2; A3 = (t3-t)/(t3-t2)*p2 + (t-t2)/(t3-t2)*p3
            B1 = (t2-t)/(t2-t0)*A1 + (t-t0)/(t2-t0)*A2; B2 = (t3-t)/(t3-t1)*A2 + (t-t1)/(t3-t1)*A3; out.append((t2-t)/(t2-t1)*B1 + (t-t1)/(t2-t1)*B2)
    out.append(P[-1]); return np.array(out)
_ss = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
def _section(q):
    y, xR, zT, xK, xE, zE, xC, zC, xW, zW = [_pchip(_T, _A[:, k], q) for k in range(10)]
    P = [(xR - 1.6, 1.4), (xR - 0.2, 0.16 * zT + 2), (xR, 0.36 * zT + 1), (xR * 0.90, 0.68 * zT), (xR * 0.58, 0.92 * zT), (xK + 2, zT), ((xK + xE) / 2 - 1, zT - (zT - zE) * 0.28),
         (xE + 1.6, zE + 1.3), (xE, zE - 0.6), (xE * 0.5 + xC * 0.5 + 0.6, (zE + zC) / 2), (xC, zC), ((xC + xW) / 2, (zC + zW) / 2 + 0.6), (xW + 1.2, zW), (xW, zW - 1.8), (xW + 1.4, 1.4)]
    return y, _cat(P, SUB)
SEC = [_section(q) for q in np.linspace(0, 1, NS)]; G = np.array([[(x, y, z) for x, z in s] for y, s in SEC])   # [Schnitt, u, xyz] in mm
NU = G.shape[1]
_du = np.gradient(G, axis=1); _ds = np.gradient(G, axis=0); N_ = np.cross(_du, _ds); N_ /= np.maximum(np.linalg.norm(N_, axis=2, keepdims=True), 1e-9)
if N_[NS // 2, 5 * SUB, 2] < 0: N_ = -N_
# Griffrippen: flache Schuppen vom Rücken bis zur Daumenauflage, laufen nach vorne aus
_X, _Y, _Z = G[:, :, 0], G[:, :, 1], G[:, :, 2]; _u = np.arange(NU) / SUB
_ph = (-_X * 0.52 + (50 - _Z) * 0.80 + 0.10 * _Y) / 3.9          # Rippen folgen der Form und laufen um das Heck
_saw = np.mod(_ph, 1.0); _pr = np.where(_saw < 0.80, _saw / 0.80, (1 - _saw) / 0.20)
_mask = _ss(3.4, 4.6, _ph) * _ss(4, 16, -4 + 8 * np.clip(_ph - 4, 0, 1.6) - _Y + 2) * (1 - _ss(10, 26, _X)) * (1 - _ss(11.8, 12.5, _u))[None, :] * _ss(5, 11, _Z)
S = G + N_ * (_pr * _mask * 0.62)[..., None]
def top(x, y, lift=0.0):
    """Punkt auf der Oberseite (mm) bei x, y"""
    ys = -G[:, 0, 1]; i = int(np.clip(np.searchsorted(ys, -y) - 1, 0, NS - 2)); f = (-y - ys[i]) / (ys[i + 1] - ys[i]); j0, j1 = 2 * SUB, 8 * SUB; P, Q = [], []
    for k in (i, i + 1):
        xs = -G[k, j0:j1, 0]; h = float(np.interp(-x, xs, np.arange(j1 - j0))) + j0; a = int(h); g = h - a; P.append(S[k, a] * (1 - g) + S[k, a + 1] * g); Q.append(N_[k, a] * (1 - g) + N_[k, a + 1] * g)
    p = P[0] * (1 - f) + P[1] * f; n = Q[0] * (1 - f) + Q[1] * f; return (x + n[0] * lift, y + n[1] * lift, p[2] + n[2] * lift)
def build(loc, rz, env):
    root = bpy.data.objects.new('mouse_root', None); col.objects.link(root); root.location = loc; root.rotation_euler = (0, 0, rz); root['dev'] = 'env'
    def add(o): o.parent = root; return env(o)
    m_shell = noise_rough(principled('mouse', srgb('#36383c'), 0.60, spec=0.35), 2600, 0.52, 0.68, bump=0.05, dist=0.00015)
    m_band = noise_rough(principled('mouse_band', srgb('#b0b3b8'), 0.36, metal=0.9), 2200, 0.36, 0.48, bump=0.03, dist=0.0001)
    m_dark = principled('mouse_dark', srgb('#0a0b0c'), 0.7, spec=0.25); m_steel = principled('mouse_steel', srgb('#c9ccd0'), 0.24, metal=1.0); m_btn = noise_rough(principled('mouse_btn', srgb('#232529'), 0.5, spec=0.4), 2400, 0.42, 0.56, bump=0.03, dist=0.0001)
    def mesh(name, faces, V, mat, smooth=True):
        used = sorted({i for f in faces for i in f}); mp = {v: k for k, v in enumerate(used)}; me = bpy.data.meshes.new(name); me.from_pydata([tuple(c * MM for c in V[i]) for i in used], [], [[mp[i] for i in f] for f in faces]); me.update()
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        o = add(obj(name, me)); o.data.materials.append(mat)
        for p in me.polygons: p.use_smooth = smooth
        return o
    V = S.reshape(-1, 3); a, b = [], []
    for i in range(NS - 1):
        for j in range(NU - 1):
            f = (i * NU + j, i * NU + j + 1, (i + 1) * NU + j + 1, (i + 1) * NU + j); c = V[list(f)].mean(axis=0)
            lim = 1.0 + 6.0 * float(_ss(-4, 36, -c[1]))   # Metallband: hinten breit, läuft nach vorne aus
            (b if c[2] < lim and (j < 3 * SUB or j > 11.6 * SUB) else a).append(f)
    a.append(tuple(range(NU))); b.append(tuple((NS - 1) * NU + j for j in range(NU)))
    mesh('mouse_shell', a, V, m_shell); mesh('mouse_bandm', b, V, m_band)
    base = [G[i, 0] for i in range(0, NS, 3)] + [G[i, -1] for i in range(NS - 1, -1, -3)]
    me = bpy.data.meshes.new('mouse_base'); bm = bmesh.new(); lo = [bm.verts.new((p[0] * 0.97 * MM, p[1] * 0.98 * MM, 0.0004)) for p in base]; hi = [bm.verts.new((p[0] * MM, p[1] * MM, 0.0015)) for p in base]; n = len(base)
    for k in range(n): bm.faces.new((lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k]))
    bm.faces.new(lo); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); add(obj('mouse_base', me)).data.materials.append(m_dark)
    def patch(name, cx, cy, w, l, r, lift, mat):       # flächenbündiges Feld mit runden Ecken auf der Oberseite
        ring = rrect_ring(w, l, r, 8); R = [(1.0, lift - 0.5), (1.0, lift - 0.12), (0.97, lift), (0.66, lift), (0.33, lift)]; Vs, F = [], []; m = len(ring)
        for k, lf in R: Vs += [top(cx + x * k, cy + y * k, lf) for x, y in ring]
        Vs.append(top(cx, cy, lift))
        for q in range(len(R) - 1): F += [(q * m + k, q * m + (k + 1) % m, (q + 1) * m + (k + 1) % m, (q + 1) * m + k) for k in range(m)]
        F += [((len(R) - 1) * m + k, (len(R) - 1) * m + (k + 1) % m, len(R) * m) for k in range(m)]; return mesh(name, F, Vs, mat)
    WX, WY = -3.0, 36.0
    patch('mouse_slot', WX, WY, 11.5, 27, 5.4, 0.22, m_dark); patch('mouse_slotrim', WX, WY, 0.01, 0.01, 0.001, -2, m_dark)
    def gear(name, r, w, n, dep, mat, c, rot, mid=True):
        me = bpy.data.meshes.new(name); bm = bmesh.new(); prof = [(-w / 2, r * 0.90), (-w / 2 + 0.5, r), (-w * 0.09, r), (-w * 0.07, r * 0.955), (w * 0.07, r * 0.955), (w * 0.09, r), (w / 2 - 0.5, r), (w / 2, r * 0.90)]; rows = []
        for x, rr in prof:
            rows.append([bm.verts.new((x * MM, math.cos(k / (2 * n) * 2 * math.pi) * (rr - (dep if k % 2 and rr >= r else 0)) * MM, math.sin(k / (2 * n) * 2 * math.pi) * (rr - (dep if k % 2 and rr >= r else 0)) * MM)) for k in range(2 * n)])
        for A, B in zip(rows, rows[1:]):
            for k in range(2 * n): bm.faces.new((A[k], A[(k + 1) % (2 * n)], B[(k + 1) % (2 * n)], B[k]))
        bm.faces.new(rows[0]); bm.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); o = add(obj(name, me)); o.data.materials.append(mat); o.location = [v * MM for v in c]; o.rotation_euler = rot; return o
    tz = top(WX, WY)[2]; gear('mouse_wheel', 12.0, 8.4, 60, 0.42, m_steel, (WX, WY, tz - 7.6), (0, 0, 0))
    patch('mouse_mode', WX - 0.3, 14.5, 5.6, 10.5, 1.8, 0.55, m_btn); patch('mouse_mode_gap', WX - 0.3, 14.5, 6.6, 11.5, 2.2, 0.20, m_dark)
    def seam(name, pts): add(_curve(name, [tuple(c * MM for c in top(x, y, -0.02)) for x, y in pts], 0.00026, m_dark, res=3))
    lin = lambda p, q, n=14: [(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n) for k in range(n + 1)]
    seam('mouse_seam_f', lin((WX, 60.5), (WX, WY + 13.6), 8)); seam('mouse_seam_l', lin((WX - 5.8, 27), (WX - 7.5, 9), 8) + lin((WX - 7.5, 9), (-28.5, 13), 12)[1:]); seam('mouse_seam_r', lin((WX + 5.8, 27), (WX + 7.5, 9), 8) + lin((WX + 7.5, 9), (29.5, 16), 14)[1:])
    # Daumenrad: liegt in einer Aussparung unter der Kante, Achse längs, feine Ringe
    wy, wx, wz = 13.0, -27.2, 27.0; prof = []; nR = 26
    for k in range(nR * 2 + 1): z = -7.2 + 14.4 * k / (nR * 2); prof.append((z, 6.1 if abs(z) < 0.9 else 6.5 - (0.30 if k % 2 else 0)))
    rows = [[(wx + math.cos(t / 48 * 2 * math.pi) * r, wy + z, wz + math.sin(t / 48 * 2 * math.pi) * r) for t in range(48)] for z, r in prof]; VV = [p for q in rows for p in q]; F = [(i * 48 + k, i * 48 + (k + 1) % 48, (i + 1) * 48 + (k + 1) % 48, (i + 1) * 48 + k) for i in range(len(rows) - 1) for k in range(48)]
    F += [tuple(range(48)), tuple((len(rows) - 1) * 48 + k for k in range(48))]; mesh('mouse_thumbwheel', F, VV, m_steel, smooth=False)
    for k, s in enumerate((-1, 1)): o = add(cyl(f'mouse_tw_cap{k}', 0.0062, 0.0016, (wx * MM, (wy + s * 8.0) * MM, wz * MM), m_dark, rot=(math.pi / 2, 0, 0), verts=40))
    # zwei schmale Seitentasten unter dem Daumenrad (auf der Muldenfläche)
    for k, (y0, y1) in enumerate(((3.0, 11.6), (12.4, 21.5))):
        Vs, F = [], []; nn = 12; js = range(int(10.15 * SUB), int(10.85 * SUB) + 1); m = len(js)
        for t in range(nn + 1):
            y = y0 + (y1 - y0) * t / nn; i = int(np.argmin(np.abs(G[:, 0, 1] - y))); sh = 1 - 0.75 * abs(2 * t / nn - 1) ** 5
            for q, j in enumerate(js): jj = int(round(10.50 * SUB + (j - 10.50 * SUB) * sh)); e = 1 - abs(2 * q / (m - 1) - 1) ** 4; Vs.append(S[i, jj] + N_[i, jj] * (0.25 + 1.5 * e * min(1, 4 * sh - 0.9)))
        F = [(t * m + q, t * m + q + 1, (t + 1) * m + q + 1, (t + 1) * m + q) for t in range(nn) for q in range(m - 1)]; mesh(f'mouse_side{k}', F, Vs, m_btn)
    i = int(np.argmin(np.abs(G[:, 0, 1] + 14))); j = int(11.5 * SUB); p = S[i, j]; add(box('mouse_gest', (0.0012, 0.006, 0.0006), tuple(c * MM for c in p + N_[i, j] * 0.1), m_dark, bevel=0.0003))
    return root
