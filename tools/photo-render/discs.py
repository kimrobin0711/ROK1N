"""Leuchtende Lüfterscheibe: Material für Lichtpässe und Winkel-ID (gemeinsam für Gehäuse- und Schreibtischszene)."""
from studio import *

def disc_emit(c, k, s_in=1.9, s_out=0.8, pal=None):
    """Milchige Lüfterscheibe: Licht der Naben-LEDs, zur Nabe hin heller (Objektkoordinaten = Lüftermitte)."""
    m = principled(f'de{k}', srgb('#8f949c'), 0.35, sss=0.6, trans=0.4); b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Emission Color'].default_value = (*c, 1); nt = m.node_tree; tc = nt.nodes.new('ShaderNodeTexCoord'); sx = nt.nodes.new('ShaderNodeSeparateXYZ'); cb = nt.nodes.new('ShaderNodeCombineXYZ')
    if pal:                                    # Farbverlauf nach Winkel (Fotovergleich): Segment 0 oben, im Uhrzeigersinn
        N = nt.nodes.new; at = N('ShaderNodeMath'); at.operation = 'ARCTAN2'; dv = N('ShaderNodeMath'); dv.operation = 'DIVIDE'; dv.inputs[1].default_value = 2 * math.pi; fr = N('ShaderNodeMath'); fr.operation = 'FLOORED_MODULO'; fr.inputs[1].default_value = 1.0
        nt.links.new(sx.outputs['X'], at.inputs[0]); nt.links.new(sx.outputs['Y'], at.inputs[1]); nt.links.new(at.outputs[0], dv.inputs[0]); nt.links.new(dv.outputs[0], fr.inputs[0])
        cr = N('ShaderNodeValToRGB'); el = cr.color_ramp.elements; m_ = len(pal)
        while len(el) < m_ + 1: el.new(len(el) / (m_ + 1))
        for i_, e_ in enumerate(el): e_.position = i_ / m_; e_.color = (*pal[i_ % m_], 1)
        nt.links.new(fr.outputs[0], cr.inputs[0]); nt.links.new(cr.outputs[0], b.inputs['Emission Color'])
    ln = nt.nodes.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'; mr = nt.nodes.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'
    mr.inputs['From Min'].default_value = 0.019; mr.inputs['From Max'].default_value = 0.034; mr.inputs['To Min'].default_value = s_in; mr.inputs['To Max'].default_value = s_out
    nt.links.new(tc.outputs['Object'], sx.inputs[0]); nt.links.new(sx.outputs['X'], cb.inputs['X']); nt.links.new(sx.outputs['Y'], cb.inputs['Y']); nt.links.new(cb.outputs[0], ln.inputs[0])
    nt.links.new(ln.outputs['Value'], mr.inputs['Value']); nt.links.new(mr.outputs[0], nt.nodes['Principled BSDF'].inputs['Emission Strength']); return m
def disc_id(o, f, b):
    """Licht-ID der Lüfterscheibe: G = 25 + Winkel in 192 Stufen (0 oben, im Uhrzeigersinn von der Lichtseite) → weicher Farbverlauf in der App."""
    m = bpy.data.materials.new(f'idd{f}'); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    N = lambda t: nt.nodes.new(t); tc = N('ShaderNodeTexCoord'); sx = N('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sx.inputs[0])
    def mt(op, a, b_=None):
        q = N('ShaderNodeMath'); q.operation = op
        for i, v in enumerate((a, b_)):
            if v is None: continue
            if isinstance(v, (int, float)): q.inputs[i].default_value = v
            else: nt.links.new(v, q.inputs[i])
        return q.outputs[0]
    t = mt('FRACT', mt('ADD', mt('DIVIDE', mt('ARCTAN2', sx.outputs['X'], sx.outputs['Y']), 2 * math.pi), 1.0))
    g = mt('DIVIDE', mt('ADD', mt('FLOOR', mt('MULTIPLY', t, 191.999)), 25.0), 255.0)
    cc = N('ShaderNodeCombineColor'); cc.inputs[0].default_value = (10 + f) / 255; cc.inputs[2].default_value = b / 255; nt.links.new(g, cc.inputs[1])
    em = N('ShaderNodeEmission'); ou = N('ShaderNodeOutputMaterial'); nt.links.new(cc.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], ou.inputs[0]); set_mat(o, m); o.hide_render = False

def fan_lights(f, colfn=None, power=1.0, group=None):
    """Lichtabstrahlung eines Lüfters: vier Viertelflächen vor der Scheibe (Farbe je Winkel) und das Seitenfenster. Unsichtbar für die
    Kamera und in Spiegelungen – sichtbar leuchten Scheibe und Ringe selbst; so stimmen Leuchtdichte im Bild und Licht auf der Umgebung getrennt."""
    root = bpy.data.objects.get(f'fan{f}')
    if root is None: return []
    out = []
    rc = bpy.data.collections.get('no_blades')
    if rc is None:                             # Blätter leuchten selbst: vom Licht der anderen Lüfter nicht zusätzlich aufgehellt
        rc = bpy.data.collections.new('no_blades')
        for o in col.objects:
            if o.type in ('MESH', 'CURVE') and '_bl' not in o.name: rc.objects.link(o)
    def add(nm, loc, rot, size, e, col_, sy=None):
        ld = bpy.data.lights.new(nm, 'AREA'); ld.energy = e * power; ld.color = col_; ld.size = size
        if sy: ld.shape = 'RECTANGLE'; ld.size_y = sy
        else: ld.shape = 'DISK'
        o = bpy.data.objects.new(nm, ld); col.objects.link(o); o.parent = root; o.location = loc; o.rotation_euler = rot; o.visible_camera = False; o.visible_glossy = False; o.visible_transmission = False
        o.light_linking.receiver_collection = rc
        if group: o.lightgroup = group
        out.append(o)
    cf = colfn or (lambda t: (1, 1, 1))
    for q in range(4):
        a = (q + 0.5) / 4 * 2 * math.pi; add(f'fl{f}_{q}', (math.sin(a) * 0.030, math.cos(a) * 0.030, 0.0150), (math.pi, 0, 0), 0.036, 0.25, cf((q + 0.5) / 4))
    add(f'fl{f}_b', (0, 0, -0.0150), (0, 0, 0), 0.09, 0.22, cf(0.1))
    face = root.get('winface')
    if face == 'x': add(f'fl{f}_w', (0.0625, 0, 0), (0, -math.pi / 2, 0), 0.016, 0.16, cf(0.25), 0.095)
    elif face in ('y', '-y'): sg = 1 if face == 'y' else -1; add(f'fl{f}_w', (0, sg * 0.0625, 0), (sg * math.pi / 2, 0, 0), 0.1, 0.16, cf(0.0 if sg > 0 else 0.5), 0.016)
    return out
