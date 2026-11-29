"""Контрольные снимки катера и знаков. check=True красит изнанку граней красным: так видны вывернутые грани,
которые движок в браузере не нарисует. Виды можно ограничить: VIEWS=whole,stern."""
import bpy, math, os
import numpy as np
from mathutils import Vector

VIEWS = {
    'committee': {                      # откуда, куда, объектив, кадр
        'whole': ((9.5, -8.5, 3.6), (0, 0, 1.9), 50, (1280, 1000)), 'port': ((-1.0, 13, 2.6), (0, 0, 2.2), 50, (1280, 1000)),
        'stern': ((-7.2, -3.4, 2.3), (-2.6, 0, .6), 50, (1280, 800)), 'house': ((3.4, -4.0, 2.6), (.5, 0, 1.6), 50, (1280, 800)),
        'mast': ((4.5, -5.5, 4.6), (-.4, 0, 4.4), 50, (1000, 1000)), 'cockpit': ((-3.6, 1.2, 4.6), (-1.9, 0, .5), 40, (1280, 800)),
        'bow': ((6.4, -2.4, 2.4), (2.6, 0, .9), 50, (1280, 800)), 'under': ((4.0, -6.5, -1.6), (-.6, 0, .0), 40, (1280, 800)), 'top': ((0, -.01, 15), (0, 0, 0), 50, (1280, 800)), 'flagz': ((3.0, 4.0, 4.9), (-.9, 1.3, 4.75), 80, (1000, 800)), 'motor': ((-6.2, 2.2, 1.3), (-3.9, 0, .45), 60, (1100, 900)),
    },
    'marks': {'marks': ((6.5, -8.0, 2.6), (1.5, 0, 1.3), 50, (1280, 900)), 'cyl': ((2.2, -2.6, 1.7), (0, 0, .7), 50, (1000, 1000)), 'tetra': ((5.6, -2.8, 1.6), (3, 0, .6), 50, (1000, 1000)), 'marks_under': ((5, -7, -2.2), (1.5, 0, -.5), 40, (1280, 800))},
}

def debug_material():
    m = bpy.data.materials.new('dbg'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); mix = nt.nodes.new('ShaderNodeMixShader'); geo = nt.nodes.new('ShaderNodeNewGeometry')
    a = nt.nodes.new('ShaderNodeBsdfDiffuse'); a.inputs[0].default_value = (.6, .6, .6, 1); b = nt.nodes.new('ShaderNodeEmission'); b.inputs[0].default_value = (1, 0, 0, 1); b.inputs[1].default_value = 3
    nt.links.new(geo.outputs['Backfacing'], mix.inputs[0]); nt.links.new(a.outputs[0], mix.inputs[1]); nt.links.new(b.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], out.inputs[0]); return m

def run(out, what, check=False):
    os.makedirs(out, exist_ok=True); sc = bpy.context.scene
    only = os.environ.get('VIEWS', '').split(',') if os.environ.get('VIEWS') else None
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.30, .45, .68, 1); bg.inputs[1].default_value = .6
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3.4; l.angle = .01; lo = bpy.data.objects.new('sun', l); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(48), math.radians(-12), math.radians(40))
    if check:
        dbg = debug_material(); doubles = set()
        for o in bpy.data.objects:
            if o.type != 'MESH': continue
            for i, s in enumerate(o.material_slots):
                if s.material and s.material.use_backface_culling: s.material = dbg
                else: doubles.add(s.material.name if s.material else '?')
        print('двусторонние материалы (не проверяются):', sorted(doubles))
    else:                               # вода: по ней видно, как катер сидит на ватерлинии
        bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0)); wm = bpy.data.materials.new('water'); wm.use_nodes = True; b = wm.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (.01, .05, .09, 1); b.inputs['Roughness'].default_value = .12; b.inputs['Alpha'].default_value = .82; bpy.context.object.data.materials.append(wm); bpy.context.object.name = '__water'
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 12 if check else 48; sc.cycles.use_denoising = not check
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
        for d in pr.devices: d.use = True
        sc.cycles.device = 'GPU'
    except Exception as e: print('GPU нет:', e)
    sc.view_settings.view_transform = 'Standard' if check else 'AgX'; cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    for n, (a, b, f, res) in VIEWS[what].items():
        if only and n not in only: continue
        if check and n in ('under', 'marks_under'): pass
        co.location = a; co.rotation_euler = (Vector(b) - Vector(a)).to_track_quat('-Z', 'Y').to_euler(); cam.lens = f
        sc.render.resolution_x, sc.render.resolution_y = (res[0] // 2, res[1] // 2) if check else res
        p = os.path.join(out, ('check_' if check else '') + n + '.png'); sc.render.filepath = p; bpy.ops.render.render(write_still=True)
        if check:
            im = bpy.data.images.load(p); px = np.array(im.pixels[:]).reshape(-1, 4); red = ((px[:, 0] > .8) & (px[:, 1] < .25) & (px[:, 2] < .25)).mean()
            print(f'ИЗНАНКА {n}: {red * 100:.2f}% кадра')
            # чьи это грани: луч из камеры через красные точки кадра
            W, H = im.size; mask = ((px[:, 0] > .8) & (px[:, 1] < .25) & (px[:, 2] < .25)).reshape(H, W); ys, xs = np.nonzero(mask); names = {}
            fr = [co.matrix_world @ v for v in cam.view_frame(scene=sc)]; tr, br, bl, tl = fr; dg = bpy.context.evaluated_depsgraph_get()
            for k in range(0, len(xs), max(1, len(xs) // 60)):
                u, v = (xs[k] + .5) / W, (ys[k] + .5) / H; tgt = bl + (br - bl) * u + (tl - bl) * v; d = (tgt - co.location).normalized()
                hit, loc, nrm, idx, ob, _ = sc.ray_cast(dg, co.location, d)
                if hit and nrm.dot(d) > 0: names[ob.name] = names.get(ob.name, 0) + 1
            if names: print('   изнанкой к камере:', names)
            bpy.data.images.remove(im)
