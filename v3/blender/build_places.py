"""Места акватории: маяк, причал, остров, скалы, шхуна, буй, форт, бухта и дома посёлка.

Каждое место — модуль в blender/places/ с функцией build(), которая возвращает
    { 'nodes': { имя узла: объект }, 'solids': { имя узла: [(x0, y0, x1, y1, r), ...] }, 'views': { имя узла: [(откуда, куда, объектив), ...] } }
Узел построен вокруг своего начала координат: x на восток, y на север, z вверх, z = 0 — вода. На воду его ставит игра
(src/model/bay.js, таблица LAYOUT). solids — что в узле твёрдое на уровне воды: отрезки с радиусом в тех же осях;
по ним лодка упирается в препятствие. Сборщик сверяет их с моделью и пишет в src/model/bayShapes.js.

Запуск из папки v3:
    BLENDER --background --factory-startup --python blender/build_places.py                         # public/models/places.glb
    BLENDER --background --factory-startup --python blender/build_places.py -- --only wreck --render /tmp/r   # одно место и снимки, файл модели не трогается
"""
import bpy, sys, os, json, struct, math, importlib, time
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import places_lib as L

MODULES = ['lighthouse', 'trees', 'island', 'rocks', 'wreck', 'buoy', 'fort', 'pier', 'cove', 'village']
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'public', 'models', 'places.glb')
SHAPES = os.path.join(ROOT, 'src', 'model', 'bayShapes.js')

def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    get = lambda k: a[a.index(k) + 1] if k in a and a.index(k) + 1 < len(a) else None
    return get('--only'), get('--render'), '--no-ao' in a

def check_solids(name, o, sol):
    """Всё, что у воды (от −0.5 до 2.2 м), должно лежать внутри заявленных отрезков: иначе лодка пройдёт сквозь модель."""
    worst = 0.0; n = 0
    for v in o.data.vertices:
        if not (-0.5 <= v.co.z <= 2.2): continue
        n += 1; best = 1e9
        for x0, y0, x1, y1, r in sol:
            ax, ay = x1 - x0, y1 - y0; l2 = ax * ax + ay * ay
            t = L.clamp(((v.co.x - x0) * ax + (v.co.y - y0) * ay) / l2) if l2 > 0 else 0.0
            best = min(best, math.hypot(v.co.x - x0 - ax * t, v.co.y - y0 - ay * t) - r)
        worst = max(worst, best)
    return worst, n

def quantize(path):
    """Округление чисел в готовом файле: координаты до 1/256 м, нормали до 1/127. Формат прежний, но сжимается он втрое лучше."""
    b = bytearray(open(path, 'rb').read()); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); bin0 = 20 + n + 8
    for m in j['meshes']:
        for p in m['primitives']:
            for kind, q in (('POSITION', 256.0), ('NORMAL', 127.0)):
                acc = j['accessors'][p['attributes'][kind]]; bv = j['bufferViews'][acc['bufferView']]
                if acc['componentType'] != 5126: continue
                off = bin0 + bv.get('byteOffset', 0) + acc.get('byteOffset', 0); cnt = acc['count'] * 3
                arr = np.frombuffer(bytes(b[off:off + cnt * 4]), np.float32).copy(); arr = np.round(arr * q) / q
                b[off:off + cnt * 4] = arr.astype(np.float32).tobytes()
                if kind == 'POSITION': a3 = arr.reshape(-1, 3); acc['min'] = [float(x) for x in a3.min(0)]; acc['max'] = [float(x) for x in a3.max(0)]
    # цвет вершин: по байту на составляющую вместо двух. Глазу это всё равно, а файл в сжатом виде легче на четверть.
    data = bytes(b[bin0:]); color = set(p['attributes']['COLOR_0'] for m in j['meshes'] for p in m['primitives'] if 'COLOR_0' in p['attributes'])
    cv = {}
    for a in color:
        acc = j['accessors'][a]
        if acc['componentType'] == 5123 and acc.get('normalized') and not acc.get('byteOffset'): cv[acc['bufferView']] = acc
    chunks = []; pos = 0
    for i, bv in enumerate(j['bufferViews']):
        raw = data[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        if i in cv and 'byteStride' not in bv:
            raw = np.round(np.frombuffer(raw, np.uint16).astype(np.float32) / 257.0).astype(np.uint8).tobytes(); cv[i]['componentType'] = 5121
        pad = (4 - pos % 4) % 4; chunks.append(b'\0' * pad); pos += pad
        bv['byteOffset'] = pos; bv['byteLength'] = len(raw); chunks.append(raw); pos += len(raw)
    binary = b''.join(chunks); binary += b'\0' * ((4 - len(binary) % 4) % 4); j['buffers'][0]['byteLength'] = len(binary)
    js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
    out = bytearray(b[:12]) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(binary)) + b'BIN\0' + binary
    out[8:12] = struct.pack('<I', len(out)); open(path, 'wb').write(out)

def render(out, nodes, views):
    os.makedirs(out, exist_ok=True); sc = bpy.context.scene
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.42, .56, .78, 1); bg.inputs[1].default_value = 0.75
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.2; sun.angle = 0.02; so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = (math.radians(52), math.radians(8), math.radians(-35))
    bpy.ops.mesh.primitive_plane_add(size=3000, location=(0, 0, 0)); sea = bpy.context.object; wm = bpy.data.materials.new('sea'); wm.use_nodes = True; bs = wm.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (.03, .1, .16, 1); bs.inputs['Roughness'].default_value = 0.25; sea.data.materials.append(wm)
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 20; sc.cycles.use_denoising = True
    try: sc.cycles.device = 'GPU'
    except Exception: pass
    sc.view_settings.view_transform = 'Standard'
    cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co; cam.clip_end = 5000
    for name, o in nodes.items():
        for q in nodes.values(): q.hide_render = q is not o
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]; lo = Vector((min(p.x for p in bb), min(p.y for p in bb), max(0, min(p.z for p in bb)))); hi = Vector((max(p.x for p in bb), max(p.y for p in bb), max(p.z for p in bb)))
        c = (lo + hi) / 2; R = max((hi - lo).length / 2, 1.0)
        vs = list(views.get(name, [])) or []
        vs = [((c.x - R * 1.5, c.y - R * 1.9, c.z + R * 0.55 + 2), tuple(c), 50), ((c.x + R * 1.3, c.y - R * 0.9, max(2.0, R * 0.14)), (c.x, c.y, c.z * 0.8), 40)] + vs
        for i, (frm, to, lens) in enumerate(vs):
            co.location = Vector(frm); d = Vector(to) - Vector(frm); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens
            sc.render.resolution_x, sc.render.resolution_y = 1100, 800; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 88
            sc.render.filepath = os.path.join(out, f'{name}_{i}.jpg'); bpy.ops.render.render(write_still=True)
    print('снимки:', out)

def main():
    only, rdir, no_ao = args(); t0 = time.time()
    L.reset(); L.NO_AO = no_ao
    nodes = {}; solids = {}; views = {}
    names = only.split(',') if only else MODULES
    for name in names:
        if not os.path.exists(os.path.join(HERE, 'places', name + '.py')): print('нет модуля', name); continue
        t1 = time.time(); res = importlib.import_module('places.' + name).build()
        for k, o in res['nodes'].items():
            o.name = k; o.data.name = k; nodes[k] = o
        solids.update(res.get('solids', {})); views.update(res.get('views', {}))
        print(f'{name}: {time.time() - t1:.1f} с')
    tv = tt = 0
    for k, o in nodes.items():
        v, t = L.stats(o); tv += v; tt += t; line = f'  {k:<16} вершин {v:>6}  треугольников {t:>6}'
        if k in solids:
            worst, n = check_solids(k, o, solids[k]); line += f'  у воды {n} вершин, вне препятствий до {max(0, worst):.2f} м' + ('  !!! ПРОВЕРИТЬ' if worst > 0.8 else '')
        print(line)
    print(f'  всего вершин {tv}, треугольников {tt}')
    if rdir: render(rdir, nodes, views)
    if only: print('выбраны отдельные места: файл модели не записан'); return
    for o in bpy.data.objects: o.select_set(o.name in nodes)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_materials='NONE',
                              export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True, export_all_vertex_colors=False,
                              export_texcoords=False, export_normals=True, export_animations=False, export_skins=False, export_morph=False, export_extras=False)
    quantize(OUT)
    with open(SHAPES, 'w', encoding='utf8') as f:
        f.write('// Что в моделях мест твёрдое на уровне воды: отрезки с радиусом [x0, y0, x1, y1, r] в осях узла,\n')
        f.write('// x на восток, y на север, метры. Создано blender/build_places.py вместе с places.glb: руками не править.\n')
        f.write('export const SHAPES = {\n')
        for k in sorted(solids): f.write(f"  {k}: [" + ', '.join('[' + ', '.join(f'{x:.1f}' for x in s) + ']' for s in solids[k]) + '],\n')
        f.write('};\n')
    print(f'{OUT}: {os.path.getsize(OUT) / 1024:.0f} КБ, {time.time() - t0:.0f} с')

main()
