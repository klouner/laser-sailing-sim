"""Контрольные снимки модели: по ним видно дефекты формы до того, как модель попадёт в тренажёр."""
import bpy, math, os
from mathutils import Vector
VIEWS = {
    'side': ((0, -14, 2.2), (0, 0, 2.2), 85), 'goose': ((.1, -1.0, 1.35), (.85, 0, .95), 50), 'clew': ((-2.6, -1.1, 1.5), (-1.75, 0, 1.0), 55), 'rudder': ((-3.1, -.9, .9), (-2.1, 0, .25), 60),
    'msblock': ((-.75, -.55, .75), (-.12, 0, .38), 45), 'head': ((.2, -2.2, 6.2), (.75, 0, 5.9), 70), 'front': ((9, 0, 1.2), (0, 0, 1.2), 85), 'trav': ((-2.9, -.7, 1.0), (-1.75, 0, .4), 50),                       # откуда, куда, объектив
    'bow': ((3.5, -1.3, 1.1), (1.75, 0, .35), 60), 'whole': ((5.6, -8.2, 2.6), (-.1, 0, 2.55), 38), 'hull': ((3.6, -3.6, 1.7), (0, 0, .2), 45), 'stern': ((-4.0, -2.2, 1.5), (-1.2, 0, .25), 50),
    'cockpit': ((-2.2, -1.2, 1.9), (-.45, 0, .2), 45), 'deckfit': ((-.25, -1.1, 1.25), (.62, 0, .45), 50), 'under': ((2.5, -3.6, -1.0), (-.3, 0, -.15), 42), 'top': ((-.0, -.02, 9), (0, 0, 0), 60),
}
def run(k, out, only=os.environ.get('VIEWS', '').split(',') if os.environ.get('VIEWS') else None):
    sc = bpy.context.scene; k['fill'].value = .9; k['twist'].value = .6; k['drop'].value = 0; 
    for b in k['bend']: b.value = .6
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.30, .45, .68, 1); bg.inputs[1].default_value = .55
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3.4; l.angle = .01; lo = bpy.data.objects.new('sun', l); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(48), math.radians(-12), math.radians(40))
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = True
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
        for d in pr.devices: d.use = True
        sc.cycles.device = 'GPU'
    except Exception as e: print('GPU нет:', e)
    sc.view_settings.view_transform = 'AgX'; cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    for n, (a, b, f) in VIEWS.items():
        if only and n not in only: continue
        co.location = a; co.rotation_euler = (Vector(b) - Vector(a)).to_track_quat('-Z', 'Y').to_euler(); cam.lens = f
        sc.render.resolution_x, sc.render.resolution_y = (900, 1100) if n == 'whole' else (1280, 800); sc.render.filepath = os.path.join(out, n + '.png'); bpy.ops.render.render(write_still=True)
