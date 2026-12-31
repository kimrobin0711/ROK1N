"""Namensschild (Etikett 54 × 25 mm) vorne rechts auf der Fußplatte des Monitors: Ecken im Kamerabild der Schreibtischansicht.
Die App legt das Schild darüber (ein-/ausblendbar) – es ist nicht Teil der Renderings."""
import math
G9 = ((0.045, 0.285), math.radians(-1.8)); C = (0.1240, -0.0795, 0.0113); W, H = 0.054, 0.025      # Lage auf der Platte nach Foto
def world(x, y): c, s = math.cos(G9[1]), math.sin(G9[1]); return (G9[0][0] + c * x - s * y, G9[0][1] + s * x + c * y, C[2])
def corners(w, h, cam=(0.30, -1.60, 0.44), tgt=(0.165, 0.10, 0.225), lens=31.0, sensor=36.0):
    """[px, py, Tiefe] für links oben, rechts oben, rechts unten, links unten (vom Benutzer aus gelesen)"""
    sub = lambda a, b: [p - q for p, q in zip(a, b)]; dot = lambda a, b: sum(p * q for p, q in zip(a, b)); n = lambda a: [p / math.sqrt(dot(a, a)) for p in a]
    cr = lambda a, b: [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    z = n(sub(cam, tgt)); x = n(cr((0, 0, 1), z)); y = cr(z, x); f = lens / sensor * w; out = []
    for sx, sy in ((-1, 1), (1, 1), (1, -1), (-1, -1)):
        d = sub(world(C[0] + sx * W / 2, C[1] + sy * H / 2), cam); t = -dot(d, z); out.append([round(w / 2 + dot(d, x) / t * f, 2), round(h / 2 - dot(d, y) / t * f, 2), round(t, 4)])
    return out
if __name__ == '__main__':
    import json, sys
    m = json.load(open(sys.argv[1])); m['nameplate'] = corners(m['w'], m['h']); json.dump(m, open(sys.argv[1], 'w')); print(m['nameplate'])
