"""Models, lights and photographs the instruments on the site.

    node art/faces.ts                                     prints the paper faces
    python art/instruments.py art/renders 576 64 [name]   takes the pictures (about 20 s each on four cores)
    python art/finish.py art/renders web/src/assets       cuts them out for the page

Needs `pip install bpy pillow scipy`, and for the reflections `art/studio.exr`, the `studio` picture
of the CC0 package @pmndrs/assets. The camera (TILT, VIEW and each `lift`) has to match
web/src/ui/Instrument.tsx, which draws the moving parts.
"""
import math, os, sys
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
TILT = math.radians(24)   # how far the camera leans towards the front edge
VIEW = 2.9                # units across the picture
INK = '#1b1720'
PAPER = 0.56
out, pixels, samples, names = os.path.abspath(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]


def linear(hex):
    c = [int(hex[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def plastic(color, rough=0.34, grain=0.05, coat=0.0, scale=60):
    """Moulded plastic: a fine grain keeps the highlights from looking like a gradient."""
    m = bpy.data.materials.new('plastic'); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Base Color'].default_value = linear(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.08
    b.inputs['Subsurface Weight'].default_value = 0.08
    b.inputs['Subsurface Radius'].default_value = (0.1, 0.05, 0.03)
    noise, bump, pos = n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump'), n.new('ShaderNodeTexCoord')
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = 4
    bump.inputs['Strength'].default_value = grain
    bump.inputs['Distance'].default_value = 0.02
    l.new(pos.outputs['Object'], noise.inputs['Vector']); l.new(noise.outputs['Fac'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def printed(name):
    m = bpy.data.materials.new('printed'); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    image, pos, fit = n.new('ShaderNodeTexImage'), n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping')
    image.image = bpy.data.images.load(f'{HERE}/faces/{name}.png')
    fit.inputs['Scale'].default_value = (1 / 2.4, 1 / 2.4, 1)
    fit.inputs['Location'].default_value = (0.5, 0.5, 0)
    l.new(pos.outputs['Object'], fit.inputs['Vector']); l.new(fit.outputs['Vector'], image.inputs['Vector'])
    # printed darker than it should look, because the lamp is set for the plastic
    dim = n.new('ShaderNodeHueSaturation'); dim.inputs['Value'].default_value = PAPER
    l.new(image.outputs['Color'], dim.inputs['Color']); l.new(dim.outputs['Color'], n['Principled BSDF'].inputs['Base Color'])
    n['Principled BSDF'].inputs['Roughness'].default_value = 0.8
    n['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0.1
    return m


def metal(color='#b9b4ad', rough=0.28):
    m = bpy.data.materials.new('metal'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = linear(color); b.inputs['Metallic'].default_value = 1; b.inputs['Roughness'].default_value = rough
    return m


def glass():
    """Only what it reflects. Nothing behind it needs bending at this size."""
    m = bpy.data.materials.new('glass'); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    clear, shine, mix, edge = n.new('ShaderNodeBsdfTransparent'), n.new('ShaderNodeBsdfGlossy'), n.new('ShaderNodeMixShader'), n.new('ShaderNodeFresnel')
    shine.inputs['Roughness'].default_value = 0.03; edge.inputs['IOR'].default_value = 1.5
    l.new(edge.outputs['Fac'], mix.inputs['Fac']); l.new(clear.outputs[0], mix.inputs[1]); l.new(shine.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def loft(rings, material, name='part', cap=True, angle=32):
    """Skins closed rings that all have the same number of points."""
    n = len(rings[0]); verts = [p for ring in rings for p in ring]
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(rings) - 1) for j in range(n)]
    if cap: faces.append(tuple((len(rings) - 1) * n + j for j in range(n)))
    mesh = bpy.data.meshes.new(name); mesh.from_pydata(verts, [], faces); mesh.update()
    o = bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(o); mesh.materials.append(material)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle)); o.select_set(False)
    return o


def box(w, h, r, z, x=0, y=0, n=40):
    """A rounded rectangle, lying flat. A circle is one whose corners meet."""
    ring = []
    for cx, cy, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(n):
            a = math.radians(start + 90 * i / n)
            ring.append((x + cx * (w / 2 - r) + r * math.cos(a), y + cy * (h / 2 - r) + r * math.sin(a), z))
    return ring


def round_edge(r, z, size, steps=10):
    """(inset, height) around an edge, from the wall to the top."""
    return [(size * (1 - math.cos(t)), z - size + size * math.sin(t)) for t in (math.pi / 2 * i / steps for i in range(steps + 1))]


def circle(r, z, n=64):
    return box(2 * r, 2 * r, r, z, n=n)


def meter():
    orange = plastic('#ff7414', 0.3, coat=0.25)
    w, h, r, top = 2.4, 2.02, 0.5, 0.54
    window = lambda inset, z: box(2.02 - 2 * inset, 1.14 - 2 * inset, 0.27 - inset, z, y=0.18)
    wall = [box(w - 0.1, h - 0.1, r - 0.05, 0)] + [box(w - 2 * i, h - 2 * i, r - i, z) for i, z in round_edge(0, top, 0.17)]
    lip = [window(0.05 * math.sin(t) - 0.05, top - 0.05 * (1 - math.cos(t))) for t in (math.pi / 2 * k / 6 for k in range(7))]
    loft(wall + lip + [window(0, 0.3)], orange, cap=False)
    loft([window(-0.01, 0.31)], printed('meter'))
    # the screw that sets the needle to zero
    steel = metal(); y = -0.7
    ring = lambda rad, z: [(px, py + y, pz) for px, py, pz in circle(rad, z, 16)]
    loft([ring(0.17, top + 0.001), ring(0.17, top + 0.012), ring(0.15, top + 0.03)], plastic('#d95a06', 0.4))
    loft([ring(0.115, top + 0.02), ring(0.115, top + 0.05), ring(0.1, top + 0.062)], steel)
    slot = box(0.2, 0.03, 0.004, 0, n=4); a = math.radians(28)
    turn = lambda z: [(px * math.cos(a) - py * math.sin(a), px * math.sin(a) + py * math.cos(a) + y, z) for px, py, _ in slot]
    loft([turn(top + 0.055), turn(top + 0.0635)], plastic('#2a2420', 0.7))
    return [loft([window(0.0, top - 0.06), window(0.06, top - 0.045), window(0.16, top - 0.03), window(0.26, top - 0.022)], glass(), 'glass')]


def timer(color, face):
    body = plastic(color, 0.3, coat=0.25); ink = plastic(INK, 0.4)
    top = 0.5
    wall = [circle(0.9, 0)] + [circle(1.0 - 0.1 * (1 - t) ** 2, 0.18 * t) for t in (0.3, 0.6, 1)] + [circle(1.0 - i, z) for i, z in round_edge(0, top, 0.13)]
    lip = [circle(0.865 - 0.04 * math.sin(t), top - 0.04 * (1 - math.cos(t))) for t in (math.pi / 2 * k / 6 for k in range(7))]
    loft(wall + lip + [circle(0.825, 0.3)], body, cap=False)
    loft([circle(0.84, 0.31)], printed(face))

    def button(angle, radius, length, start, material, teeth=0, neck=True):
        """A pusher that sticks out of the rim."""
        a = math.radians(angle); mid = 0.25
        def ring(r, d):
            pts = []
            for k in range(120):
                t = 2 * math.pi * k / 120
                rr = r * (1 - (0.06 if teeth and math.cos(teeth * t) < 0 else 0))
                u, v = rr * math.cos(t), rr * math.sin(t)
                pts.append((d * math.sin(a) + u * math.cos(a), d * math.cos(a) - u * math.sin(a), mid + v))
            return list(reversed(pts))
        if neck: loft([ring(radius * 0.6, 0.9), ring(radius * 0.6, start + 0.02)], metal())
        e = 0.035
        loft([ring(radius - e, start), ring(radius, start + e), ring(radius, start + length - e), ring(radius - e * 0.4, start + length - e * 0.4), ring(radius - e, start + length)], material)
    button(0, 0.2, 0.2, 1.06, ink, teeth=26)
    button(42, 0.115, 0.11, 1.03, ink)
    cap = [circle(0.845 * math.cos(t), 0.455 + 0.12 * math.sin(t)) for t in (math.pi / 2 * k / 12 for k in range(12))]
    return [loft(cap, glass(), 'glass')]


def knob(turn=0):
    rim = plastic(INK, 0.38)
    loft([circle(1.04, 0), circle(1.08, 0.04)] + [circle(1.08 - i, z) for i, z in round_edge(0, 0.2, 0.07)] + [circle(0.965, 0.2), circle(0.95, 0.185), circle(0.95, 0.12)], rim, cap=False)
    loft([circle(0.96, 0.13)], printed('plate'))
    flutes, n, high = 24, 24 * 14, 0.56

    def ring(r, z, depth):
        pts = []
        for k in range(n):
            a = 2 * math.pi * k / n; c = math.cos(flutes * (a + math.radians(turn)))
            pts.append(((r - depth * max(0, c) ** 0.7) * math.cos(a), (r - depth * max(0, c) ** 0.7) * math.sin(a), z))
        return pts
    body = plastic('#1d1a20', 0.42, 0.07, scale=90)
    side = [ring(0.66, 0.13, 0), ring(0.66, 0.155, 0), ring(0.645, 0.17, 0), ring(0.61, 0.175, 0), ring(0.6, 0.18, 0.045)]
    side += [ring(0.6 - 0.02 * t, 0.18 + (high - 0.25) * t, 0.045) for t in (0.5, 1)]
    side += [ring(0.58 - i, z, 0.045 * max(0, 1 - 1.6 * i / 0.07)) for i, z in round_edge(0, high, 0.07)]
    # a shallow dish in the top, where a finger would rest
    side += [ring(0.47, high, 0), ring(0.455, high - 0.006, 0)] + [ring(0.455 * f, high - 0.006 - 0.035 * (1 - f * f), 0) for f in (0.85, 0.7, 0.5, 0.3, 0.1)]
    loft(side, body, angle=28)
    return []


def studio():
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = samples; s.cycles.use_denoising = True
    s.render.film_transparent = True; s.render.resolution_x = s.render.resolution_y = pixels
    s.view_settings.view_transform = 'Standard'; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    world = bpy.data.worlds.new('studio'); s.world = world; world.use_nodes = True
    sky = world.node_tree.nodes.new('ShaderNodeTexEnvironment'); sky.image = bpy.data.images.load(f'{HERE}/studio.exr')
    grey = world.node_tree.nodes.new('ShaderNodeHueSaturation'); grey.inputs['Saturation'].default_value = 0.2
    world.node_tree.links.new(sky.outputs['Color'], grey.inputs['Color'])
    world.node_tree.links.new(grey.outputs['Color'], world.node_tree.nodes['Background'].inputs['Color'])
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.34
    for x, y, z, size, power in ((-2.6, 2.8, 4.2, 2.2, 92), (3.4, -1.5, 3.4, 2.6, 10)):
        light = bpy.data.lights.new('softbox', 'AREA'); light.size = size; light.energy = power; light.shape = 'SQUARE'
        o = bpy.data.objects.new('softbox', light); bpy.context.collection.objects.link(o); o.location = (x, y, z)
        o.rotation_euler = (-o.location).to_track_quat('-Z', 'Y').to_euler()
    lens = bpy.data.cameras.new('lens'); lens.type = 'ORTHO'; lens.ortho_scale = VIEW
    camera = bpy.data.objects.new('camera', lens); bpy.context.collection.objects.link(camera); s.camera = camera
    return camera


def shoot(name, build, lift=0.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    camera = studio()
    up = (0, math.cos(TILT), math.sin(TILT))
    camera.location = tuple(a + lift * b for a, b in zip((0, -10 * math.sin(TILT), 10 * math.cos(TILT)), up)); camera.rotation_euler = (TILT, 0, 0)
    panes = build()
    for layer in ('glass', 'base') if panes else ('base',):
        for pane in panes:
            pane.hide_render = layer == 'base'
            pane.visible_shadow = pane.visible_diffuse = False
        bpy.context.scene.render.filepath = f'{out}/{name}-{layer}.png'
        bpy.ops.render.render(write_still=True)


SHOTS = {
    'meter': lambda: shoot('meter', meter, 0.1),
    **{f'timer-{kind}-{face}': (lambda c=c, f=face, k=kind: shoot(f'timer-{k}-{f}', lambda: timer(c, f), 0.2)) for kind, c in (('tornado', '#e5204b'), ('tsunami', '#4330e0')) for face in ('minutes', 'hours')},
    **{f'knob-{i:02}': (lambda i=i: shoot(f'knob-{i:02}', lambda: knob(i), 0.06)) for i in range(15)},
}
for name in names or SHOTS: SHOTS[name]()
