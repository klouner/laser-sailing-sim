"""Инструменты для мест акватории: маяк, остров, скалы, шхуна, буй, форт, причал, бухта.

Места рисует шейдер берега (src/gfx/scenery.js), а не материалы PBR: текстур нет, весь цвет лежит в вершинах.
Поэтому здесь свои примитивы: каждый сразу красит вершины, а не назначает материал.

Оси: x на восток, y на север, z вверх, метры. z = 0 — спокойная вода; волна ходит на ±0,3 м, поэтому всё, что стоит
в воде, уходит вниз минимум до z = −2. В игре это оси x, −z, y.

Цвет вершины — цвет поверхности в числах шейдера (не sRGB): те же числа, что в палитре C ниже.
Альфа вершины помечает светящееся: 1 — обычная поверхность, 0.5 — окно (светится в сумерках), 0 — лампа (вспышка маяка).

Порядок работы над узлом: собрать детали примитивами → group([...], 'имя') → finish(узел).
finish темнит кромку у воды, запекает затенение в углах (AO) и расставляет сглаживание.
"""
import bpy, bmesh, math, random
import numpy as np
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

COL = 'Col'
NO_AO = False        # сборщик ставит True для быстрых прикидок: затенение не запекается

# ---------- палитра: числа шейдера берега ----------
C = dict(
    white=(0.72, 0.71, 0.67), cream=(0.66, 0.6, 0.47), red=(0.5, 0.06, 0.04), blue=(0.05, 0.09, 0.22), green=(0.07, 0.2, 0.1), yellow=(0.62, 0.46, 0.08),
    black=(0.05, 0.055, 0.06), iron=(0.11, 0.11, 0.115), rust=(0.3, 0.17, 0.1), brass=(0.62, 0.46, 0.14), steel=(0.55, 0.56, 0.58),
    stone=(0.36, 0.33, 0.29), stone_dark=(0.23, 0.215, 0.2), stone_light=(0.48, 0.45, 0.39), wall=(0.4, 0.37, 0.32), concrete=(0.45, 0.44, 0.41),
    sand=(0.56, 0.5, 0.36), sand_wet=(0.4, 0.35, 0.25), grass=(0.19, 0.26, 0.1), grass_dry=(0.33, 0.31, 0.13), moss=(0.13, 0.18, 0.07), weed=(0.08, 0.1, 0.05),
    pine=(0.075, 0.165, 0.085), pine_light=(0.12, 0.23, 0.1), leaf=(0.13, 0.22, 0.07), trunk=(0.2, 0.13, 0.08),
    wood=(0.25, 0.19, 0.13), wood_old=(0.27, 0.2, 0.13), wood_dark=(0.13, 0.09, 0.06), wood_light=(0.42, 0.33, 0.22), tar=(0.07, 0.06, 0.055),
    roof=(0.36, 0.11, 0.06), roof_dark=(0.2, 0.2, 0.22), canvas=(0.6, 0.57, 0.48), rope=(0.38, 0.32, 0.22), guano=(0.62, 0.61, 0.57),
    glass=(0.9, 0.75, 0.4),            # с альфой 0.5 — окно, с альфой 0 — лампа
)
GLOW_WINDOW, GLOW_LAMP = 0.5, 0.0

def lerp(a, b, t): return a + (b - a) * t
def clamp(v, a=0.0, b=1.0): return max(a, min(b, v))
def smooth(a, b, x):
    t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)
def mix(a, b, t): return tuple(lerp(a[i], b[i], t) for i in range(3))
def shade(rgb, k): return tuple(c * k for c in rgb)
def fbm(p, octaves=4, lac=2.0, gain=0.5):
    """Плавный шум −1..1 в точке (Vector или тройка)."""
    p = Vector(p); s = 0.0; a = 1.0; tot = 0.0
    for _ in range(octaves): s += a * noise.noise(p); tot += a; p = p * lac; a *= gain
    return s / tot

# ---------- сцена и материал для контрольных снимков ----------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'

_mat = None
def preview_material():
    """Материал только для снимков в Blender: цвет из вершин, светящееся по альфе. В игру не выгружается."""
    global _mat
    if _mat and _mat.name in bpy.data.materials: return _mat
    m = bpy.data.materials.new('places'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = COL
    g = nt.nodes.new('ShaderNodeGamma'); g.inputs['Gamma'].default_value = 1.0
    nt.links.new(a.outputs['Color'], g.inputs['Color']); nt.links.new(g.outputs['Color'], b.inputs['Base Color'])
    inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0; nt.links.new(a.outputs['Alpha'], inv.inputs[1])
    nt.links.new(g.outputs['Color'], b.inputs['Emission Color']); nt.links.new(inv.outputs[0], b.inputs['Emission Strength'])
    b.inputs['Roughness'].default_value = 0.85; m.use_backface_culling = False
    _mat = m; return m

# ---------- сетка ----------
def _new(name, bm, sharp=40.0):
    """bmesh -> объект без сдвигов и поворотов: координаты вершин уже окончательные."""
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(preview_material())
    a = me.color_attributes.new(COL, 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = a
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    o['sharp'] = sharp
    return o

def mesh(name, verts, faces, rgb=None, a=1.0, sharp=40.0, fix_normals=True):
    """Сетка из списков вершин и граней."""
    bm = bmesh.new(); vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        try: bm.faces.new([vs[i] for i in f])
        except ValueError: pass                    # повтор грани
    if fix_normals: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = _new(name, bm, sharp)
    if rgb is not None: paint(o, rgb, a)
    return o

def _xf(bm, loc=(0, 0, 0), rz=0.0, rot=None):
    """rot — список (ось 'X'|'Y'|'Z', угол в радианах), применяется по порядку до поворота rz и сдвига."""
    for ax, an in (rot or []): bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(an, 3, ax))
    if rz: bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rz, 3, 'Z'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(loc))

def box(name, size, loc=(0, 0, 0), rgb=C['white'], a=1.0, rz=0.0, rot=None, bevel=0.0, taper=None, base=False):
    """Брусок size=(x, y, z) с центром в loc. base=True — loc задаёт центр нижней грани. taper=(kx, ky) сужает верх."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        k = taper if (taper and v.co.z > 0) else (1, 1)
        v.co = Vector((v.co.x * size[0] * k[0], v.co.y * size[1] * k[1], (v.co.z + (0.5 if base else 0)) * size[2]))
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=1, profile=0.5, affect='EDGES')
    _xf(bm, loc, rz, rot)
    o = _new(name, bm, 50); paint(o, rgb, a); return o

def cyl(name, r0, r1, h, loc=(0, 0, 0), rgb=C['white'], a=1.0, sides=16, rot=None, rz=0.0, caps=True, base=True):
    """Цилиндр или конус вдоль z: радиус r0 внизу, r1 вверху. base=True — loc задаёт центр низа."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=sides, radius1=max(r0, 1e-4), radius2=max(r1, 1e-4), depth=h)
    if base: bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, h / 2))
    _xf(bm, loc, rz, rot)
    o = _new(name, bm, 40); paint(o, rgb, a); return o

def lathe(name, prof, loc=(0, 0, 0), rgb=C['white'], a=1.0, sides=24, rz=0.0, rot=None, sharp=35.0):
    """Тело вращения вокруг z по профилю [(радиус, высота), ...] снизу вверх. Нулевой радиус на концах закрывает форму."""
    bm = bmesh.new(); rings = []
    for r, z in prof:
        if r < 1e-5: rings.append([bm.verts.new((0, 0, z))])
        else: rings.append([bm.verts.new((r * math.cos(2 * math.pi * j / sides), r * math.sin(2 * math.pi * j / sides), z)) for j in range(sides)])
    for a_, b_ in zip(rings, rings[1:]):
        for j in range(sides):
            k = (j + 1) % sides
            if len(a_) == 1 and len(b_) == 1: continue
            if len(a_) == 1: bm.faces.new((a_[0], b_[j], b_[k]))
            elif len(b_) == 1: bm.faces.new((a_[j], a_[k], b_[0]))
            else: bm.faces.new((a_[j], a_[k], b_[k], b_[j]))
    if len(rings[0]) > 1: bm.faces.new(list(reversed(rings[0])))
    if len(rings[-1]) > 1: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _xf(bm, loc, rz, rot)
    o = _new(name, bm, sharp); paint(o, rgb, a); return o

def tube(name, pts, r, rgb=C['iron'], a=1.0, sides=6, caps=True):
    """Труба, брус или канат по точкам; r — число или список радиусов по точкам."""
    P = [Vector(p) for p in pts]; n = len(P); bm = bmesh.new(); rings = []; N = None
    for i in range(n):
        T = (P[min(n - 1, i + 1)] - P[max(0, i - 1)]).normalized()
        if N is None: N = T.orthogonal().normalized()
        N = (N - T * N.dot(T)).normalized(); B = T.cross(N); ri = r[i] if hasattr(r, '__len__') else r
        rings.append([bm.verts.new(P[i] + (N * math.cos(2 * math.pi * j / sides) + B * math.sin(2 * math.pi * j / sides)) * ri) for j in range(sides)])
    for a_, b_ in zip(rings, rings[1:]):
        for j in range(sides): bm.faces.new((a_[j], a_[(j + 1) % sides], b_[(j + 1) % sides], b_[j]))
    if caps: bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = _new(name, bm, 50); paint(o, rgb, a); return o

def prism(name, outline, z0, z1, rgb=C['white'], a=1.0, loc=(0, 0, 0), rz=0.0, rot=None):
    """Призма: плоский контур [(x, y), ...] вытянут от z0 до z1."""
    bm = bmesh.new(); lo = [bm.verts.new((x, y, z0)) for x, y in outline]; hi = [bm.verts.new((x, y, z1)) for x, y in outline]; n = len(lo)
    for i in range(n): bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
    bm.faces.new(list(reversed(lo))); bm.faces.new(hi)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _xf(bm, loc, rz, rot)
    o = _new(name, bm, 50); paint(o, rgb, a); return o

def gable(name, w, d, h, loc=(0, 0, 0), rgb=C['roof'], rz=0.0, over=0.4, thick=0.18, wall_rgb=None):
    """Двускатная крыша: конёк вдоль x, ширина w по x, пролёт d по y, высота конька h. loc — центр низа крыши.
    over — свес. wall_rgb — если задан, под крышей появляются два фронтона этого цвета."""
    W = w / 2 + over; D = d / 2 + over; k = h / (d / 2); z0 = -over * k
    V = [(-W, -D, z0), (W, -D, z0), (W, 0, h), (-W, 0, h), (-W, D, z0), (W, D, z0),
         (-W, -D, z0 + thick), (W, -D, z0 + thick), (W, 0, h + thick), (-W, 0, h + thick), (-W, D, z0 + thick), (W, D, z0 + thick)]
    F = [(0, 1, 2, 3), (3, 2, 5, 4), (6, 9, 8, 7), (9, 10, 11, 8), (0, 6, 7, 1), (4, 5, 11, 10), (0, 3, 9, 6), (3, 4, 10, 9), (1, 7, 8, 2), (2, 8, 11, 5)]
    bm = bmesh.new(); vs = [bm.verts.new(v) for v in V]
    for f in F: bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _xf(bm, loc, rz)
    o = _new(name, bm, 50); paint(o, rgb)
    if wall_rgb is None: return o
    g = []
    for s in (-1, 1):
        g.append(mesh(name + '_g', [Vector((s * w / 2, -d / 2, 0)), Vector((s * w / 2, d / 2, 0)), Vector((s * w / 2, 0, h))], [(0, 1, 2)], wall_rgb, fix_normals=False))
    for q in g: move(q, loc, rz)
    return group([o] + g, name)

def sphere(name, r, loc=(0, 0, 0), rgb=C['white'], a=1.0, sub=2, scale=(1, 1, 1)):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for v in bm.verts: v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
    _xf(bm, loc)
    o = _new(name, bm, 60); paint(o, rgb, a); return o

def rock(name, size, loc=(0, 0, 0), seed=0, sub=3, rough=0.3, rgb=C['stone'], flat=0.0, rz=0.0, strata=0.12, sharp=32.0, chunky=0.35):
    """Камень или скала: шар, смятый шумом. size — полуоси (x, y, z). flat — насколько срезан низ (0..1 от высоты).
    chunky — доля «рубленых» граней (ячеистый шум), rough — общая неровность. strata — сила слоёв по высоте в цвете."""
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    off = Vector((seed * 13.71 + 3.1, seed * 7.31 + 1.7, seed * 3.17 + 9.2))
    for v in bm.verts:
        d = v.co.normalized()
        n = fbm(d * 1.25 + off, 3)                                   # крупная форма
        cell = noise.voronoi(d * 2.2 + off, distance_metric='DISTANCE', exponent=2.5)[0]
        ridge = (cell[1] - cell[0])                                 # гребни между ячейками: гранёность
        fine = fbm(d * 5.0 + off * 2, 2)
        r = 1.0 + rough * n * 1.2 + chunky * (ridge - 0.35) + rough * 0.22 * fine
        v.co = d * max(0.35, r)
    for v in bm.verts:
        z = v.co.z
        if flat and z < -1 + 2 * flat: z = -1 + 2 * flat            # срез снизу: камень стоит, а не катится
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], z * size[2]))
    _xf(bm, loc, rz)
    o = _new(name, bm, sharp)
    zc = loc[2]
    def f(co, nrm):
        k = 1.0 + strata * math.sin((co.z - zc) * 1.7 + fbm(co * 0.25 + off, 2) * 3.0) + 0.1 * fbm(co * 0.9 + off, 3)
        k *= 0.82 + 0.18 * clamp(nrm.z * 0.5 + 0.7)                  # нависающее темнее
        return shade(rgb, k)
    paint_fn(o, f); return o

def islet(name, radius, height, loc=(0, 0, 0), seed=0, rings=18, sides=64, rgb_rock=C['stone'], rgb_top=C['grass'], rgb_beach=None,
          plateau=0.55, cliff=0.75, rough=0.18, bottom=-2.6, top_noise=0.5, beach=0.0, terrace=0.5, crag=0.5):
    """Островок: вид сверху — контур radius(угол) -> метры (число, пара полуосей или функция), по высоте — берег, обрыв и плато.
    plateau — доля радиуса, занятая ровным верхом; cliff — крутизна обрыва 0..1; beach — ширина пологого пляжа, доля радиуса.
    terrace — уступы на обрыве 0..1, crag — изрезанность обрыва 0..1, rough — неровность контура, top_noise — бугры плато, м.
    Высоту поверхности в точке даёт Ground(объект)(x, y)."""
    off = Vector((seed * 5.13 + 0.7, seed * 2.71 + 4.2, seed * 9.17))
    def R(a):
        base = radius(a) if callable(radius) else (radius[0] * radius[1] / math.hypot(radius[1] * math.cos(a), radius[0] * math.sin(a)) if hasattr(radius, '__len__') else radius)
        d = Vector((math.cos(a), math.sin(a), 0))
        return base * (1 + rough * fbm(d * 1.6 + off, 3) + rough * 0.5 * fbm(d * 5 + off + Vector((0, 0, 1)), 2) + rough * 0.3 * crag * (noise.voronoi(d * 7 + off)[0][0] - 0.3))
    edge = 1 - beach if beach else 1.0
    def prof(t):                                                       # t: 0 центр .. 1 кромка воды .. >1 под водой
        if t >= 1: return lerp(0.0, bottom, smooth(1.0, 1.07, t))             # под водой берег уходит вниз круто: сквозь воду его видно
        if beach and t > edge: return lerp(0.9, 0.0, (t - edge) / beach)
        s = smooth(plateau, edge, t); base = 0.9 if beach else 0.0
        return lerp(height, base, s ** lerp(1.0, 3.2, cliff))                 # крутой обрыв держит высоту почти до самой воды
    k = max(3, rings // 4); ts = [plateau * j / k for j in range(1, k + 1)] + [plateau + (edge - plateau) * j / (rings - k) for j in range(1, rings - k + 1)]
    if beach: ts += [edge + beach * j / 3 for j in range(1, 4)]
    ts += [1.035, 1.08]
    V = [(0.0, 0.0, 0)]; F = []
    for t in ts:
        for j in range(sides):
            a = 2 * math.pi * j / sides; r = R(a) * t
            if plateau < t < edge:                                     # обрыв изрезан: кольца ходят внутрь и наружу
                w = math.sin(math.pi * (t - plateau) / (edge - plateau)); r *= 1 + 0.07 * crag * w * fbm(Vector((math.cos(a) * 9, math.sin(a) * 9, t * 6)) + off, 2)
            V.append((r * math.cos(a), r * math.sin(a), t))
    n = len(ts)
    for j in range(sides): F.append((0, 1 + j, 1 + (j + 1) % sides))
    for i in range(n - 1):
        for j in range(sides):
            a = 1 + i * sides + j; b = 1 + i * sides + (j + 1) % sides; F.append((a, a + sides, b + sides, b))
    VV = []; step = max(0.6, height / 5)
    for x, y, t in V:
        z = prof(t)
        if 0 < t < 1:
            cz = smooth(plateau * 0.85, plateau + (edge - plateau) * 0.35, t) * (1 - smooth(edge - 0.02, edge + 0.0001, t) if beach else 1)
            n1 = fbm(Vector((x * 0.09, y * 0.09, 0)) + off, 3); n2 = fbm(Vector((x * 0.33, y * 0.33, 2)) + off, 3)
            z += top_noise * n1 * (1 - 0.6 * cz) + crag * 0.22 * height * n2 * cz * smooth(0.0, 0.25, z / max(height, 0.1))
            if terrace and cz > 0:
                zt = (math.floor(z / step + 0.5 * n1) + 0.5 * smooth(0.25, 0.75, (z / step + 0.5 * n1) % 1.0) + 0.25) * step
                z = lerp(z, zt, terrace * cz * 0.8)
            if t <= edge: z = max(z, (0.95 if beach else 0.12) if t < edge * 0.985 else -0.25)
        VV.append((x + loc[0], y + loc[1], z + loc[2]))
    o = mesh(name, VV, F, sharp=30)
    beach_rgb = rgb_beach or C['sand']
    def f(co, nrm):
        z = co.z - loc[2]; slope = clamp(nrm.z)
        g = smooth(0.74, 0.94, slope) * smooth(height * 0.3, height * 0.62, z + 0.4 * fbm(co * 0.3 + off, 2))        # трава на ровном и высоком
        rockc = shade(rgb_rock, 0.86 + 0.22 * fbm(co * 0.35 + off, 3) + 0.1 * math.sin(z * 2.6 + 2 * fbm(co * 0.15 + off, 2)) + 0.12 * (slope - 0.5))
        lich = clamp(fbm(co * 0.7 + off + Vector((7, 0, 0)), 2) * 2.2 - 0.25) * smooth(1.2, 2.5, z) * 0.35                # лишайник: светлые пятна выше прибоя
        rockc = mix(rockc, C['stone_light'], lich)
        c = mix(rockc, shade(rgb_top, 0.82 + 0.35 * fbm(co * 0.2 + off, 2)), g)
        if beach or rgb_beach: c = mix(shade(beach_rgb, 0.92 + 0.12 * fbm(co * 0.5, 2)), c, smooth(0.55, 1.7, z + 0.3 * fbm(co * 0.25 + off, 2)) if beach else smooth(-0.2, 0.5, z))
        return c
    paint_fn(o, f)
    return o

def height_at(o, x, y, z_from=200.0):
    """Высота поверхности объекта под точкой (x, y): луч сверху вниз. Нет поверхности — None."""
    me = o.data; bvh = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
    hit = bvh.ray_cast(Vector((x, y, z_from)), Vector((0, 0, -1)))
    return hit[0].z if hit[0] is not None else None

class Ground:
    """Быстрый запрос высоты по одному объекту: Ground(o)(x, y) -> z или запасное значение."""
    def __init__(self, o, default=0.0):
        me = o.data; self.bvh = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons]); self.default = default
    def __call__(self, x, y):
        hit = self.bvh.ray_cast(Vector((x, y, 500.0)), Vector((0, 0, -1)))
        return hit[0].z if hit[0] is not None else self.default

# ---------- цвет ----------
def _colors(o):
    me = o.data; a = me.color_attributes[COL]; n = len(me.vertices); buf = np.empty(n * 4, np.float32); a.data.foreach_get('color', buf); return buf.reshape(n, 4)
def _set_colors(o, arr):
    o.data.color_attributes[COL].data.foreach_set('color', np.asarray(arr, np.float32).ravel()); o.data.update()

def paint(o, rgb, a=1.0):
    n = len(o.data.vertices); arr = np.empty((n, 4), np.float32); arr[:, 0], arr[:, 1], arr[:, 2], arr[:, 3] = rgb[0], rgb[1], rgb[2], a; _set_colors(o, arr); return o

def paint_fn(o, fn):
    """fn(координата, нормаль) -> (r, g, b) или (r, g, b, альфа) для каждой вершины."""
    me = o.data; arr = _colors(o)
    for i, v in enumerate(me.vertices):
        c = fn(v.co, v.normal); arr[i, 0], arr[i, 1], arr[i, 2] = c[0], c[1], c[2]
        if len(c) > 3: arr[i, 3] = c[3]
    _set_colors(o, arr); return o

def tint(o, amount=0.08, scale=0.5, seed=0, rgb=None, octaves=3):
    """Разнотон: яркость гуляет на ±amount по плавному шуму с шагом около 1/scale метров. rgb — подмешать этот цвет в пятнах."""
    me = o.data; arr = _colors(o); off = Vector((seed * 3.3, seed * 1.7, seed * 5.9))
    for i, v in enumerate(me.vertices):
        n = fbm(v.co * scale + off, octaves)
        if rgb is None: arr[i, :3] *= 1 + amount * n * 1.6
        else:
            t = clamp(amount * (0.5 + n * 1.4)); arr[i, :3] = arr[i, :3] * (1 - t) + np.array(rgb, np.float32) * t
    _set_colors(o, np.clip(arr, 0, 1)); return o

def bands(o, z0, z1, colors, soft=0.0):
    """Горизонтальные полосы по высоте от z0 до z1: список цветов снизу вверх (маячная башня, труба)."""
    me = o.data; arr = _colors(o); n = len(colors)
    for i, v in enumerate(me.vertices):
        t = clamp((v.co.z - z0) / (z1 - z0), 0, 0.9999) * n; k = int(t); c = colors[k]
        if soft and k + 1 < n: c = mix(c, colors[k + 1], smooth(1 - soft, 1, t - k))
        arr[i, :3] = c
    _set_colors(o, arr); return o

def weather(o, z0=-0.4, z1=0.9, dark=0.72, rgb=C['weed'], streak=0.0, top=None):
    """Кромка у воды: ниже z1 поверхность темнеет и зеленеет к z0 (мокрый камень, водоросли).
    streak — потёки сверху вниз (ржавчина, грязь): доля затемнения. top=(z, rgb, сила) — налёт сверху (птичий помёт, мох)."""
    me = o.data; arr = _colors(o)
    for i, v in enumerate(me.vertices):
        if arr[i, 3] < 0.99: continue                                # светящееся не трогаем
        z = v.co.z; w = 1 - smooth(z0, z1, z + 0.25 * fbm(v.co * 0.6, 2))
        if w > 0: arr[i, :3] = arr[i, :3] * (1 - w) + (arr[i, :3] * dark * 0.8 + np.array(rgb, np.float32) * 0.2) * w
        if streak: arr[i, :3] *= 1 - streak * clamp(0.5 + fbm(Vector((v.co.x * 2.2, v.co.y * 2.2, v.co.z * 0.15)), 2) * 1.5) * clamp(1 - v.normal.z)
        if top and v.normal.z > 0.3:
            t = smooth(top[0] - 1.5, top[0], z) * top[2] * clamp(0.4 + fbm(v.co * 0.8, 2) * 1.2) * v.normal.z
            arr[i, :3] = arr[i, :3] * (1 - t) + np.array(top[1], np.float32) * t
    _set_colors(o, np.clip(arr, 0, 1)); return o

# ---------- сборка ----------
def move(o, loc=(0, 0, 0), rz=0.0, rot=None, scale=None):
    """Сдвинуть и повернуть уже готовую деталь: меняются сами вершины, объект остаётся без преобразований."""
    me = o.data; M = Matrix.Identity(4)
    if scale is not None: M = Matrix.Diagonal((*((scale,) * 3 if not hasattr(scale, '__len__') else scale), 1)) @ M
    for ax, an in (rot or []): M = Matrix.Rotation(an, 4, ax) @ M
    if rz: M = Matrix.Rotation(rz, 4, 'Z') @ M
    M = Matrix.Translation(Vector(loc)) @ M
    me.transform(M); me.update(); return o

def copy(o, name=None):
    q = o.copy(); q.data = o.data.copy(); q.name = name or o.name; bpy.context.scene.collection.objects.link(q); return q

def group(objs, name):
    """Склеить детали в один объект. Цвета вершин сохраняются."""
    objs = [o for o in objs if o is not None]
    if len(objs) == 1: objs[0].name = name; objs[0].data.name = name; return objs[0]
    sharp = [o.get('sharp', 40.0) for o in objs]
    for o, s in zip(objs, sharp): _apply_sharp(o, s)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active
    o.name = name; o.data.name = name; o['sharp'] = -1.0                 # сглаживание уже расставлено по деталям
    return o

def _apply_sharp(o, angle):
    if angle is None or angle < 0: return
    me = o.data
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(angle)); o['sharp'] = -1.0

def ao_bake(o, radius=6.0, rays=18, floor=0.5, power=0.8, seed=1):
    """Затенение в углах: из каждой вершины лучи в полусферу, чем больше перекрыто, тем темнее. Умножается на цвет вершины."""
    me = o.data; n = len(me.vertices)
    if not n: return o
    bvh = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
    rnd = random.Random(seed); dirs = []
    while len(dirs) < rays * 2:
        d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1)))
        if d.length > 1e-3: dirs.append(d.normalized())
    arr = _colors(o)
    for i, v in enumerate(me.vertices):
        if arr[i, 3] < 0.99: continue
        nrm = v.normal; p = v.co + nrm * 0.04; tot = 0.0; occ = 0.0
        for d in dirs:
            w = d.dot(nrm)
            if w < 0.12: continue
            tot += w
            hit = bvh.ray_cast(p, d, radius)
            if hit[0] is not None: occ += w * (1 - 0.6 * hit[3] / radius)      # дальнее перекрытие слабее
        ao = 1 - occ / tot if tot else 1.0
        arr[i, :3] *= floor + (1 - floor) * ao ** power
    _set_colors(o, arr); return o

def finish(o, wet=True, ao=True, ao_radius=6.0, wet_z=(-0.4, 0.9)):
    """Последний шаг для узла: сглаживание, кромка у воды, запечённое затенение."""
    _apply_sharp(o, o.get('sharp', 40.0))
    if wet: weather(o, wet_z[0], wet_z[1])
    if ao and not NO_AO: ao_bake(o, radius=ao_radius)
    return o

def stats(o):
    me = o.data; me.calc_loop_triangles(); return len(me.vertices), len(me.loop_triangles)

# ---------- готовые мелочи, которые нужны нескольким местам ----------
def planks(name, length, width, loc=(0, 0, 0), rz=0.0, plank=0.22, gap=0.02, thick=0.06, rgb=C['wood'], seed=0, across=True):
    """Настил из отдельных досок: length по x, width по y, верх настила на высоте loc.z. across — доски поперёк длины."""
    rnd = random.Random(seed); parts = []; n = max(1, int((length if across else width) / plank))
    step = (length if across else width) / n
    for i in range(n):
        c = shade(rgb, 0.82 + 0.3 * rnd.random()); p = -((length if across else width) / 2) + step * (i + 0.5); dz = -rnd.random() * 0.012
        if across: parts.append(box(name, (step - gap, width + (rnd.random() - 0.5) * 0.1, thick), (p, 0, -thick / 2 + dz), c))
        else: parts.append(box(name, (length + (rnd.random() - 0.5) * 0.1, step - gap, thick), (0, p, -thick / 2 + dz), c))
    return move(group(parts, name), loc, rz)

def railing(name, pts, h=1.0, post=0.04, rail=0.03, rgb=C['iron'], rails=2, step=1.5, sides=5):
    """Ограждение вдоль ломаной pts (по настилу): стойки через step и горизонтальные прутья."""
    P = [Vector(p) for p in pts]; parts = []; dense = []
    for a, b in zip(P, P[1:]):
        m = max(1, int(round((b - a).length / step)))
        for k in range(m): dense.append(a.lerp(b, k / m))
    dense.append(P[-1])
    for p in dense: parts.append(tube(name, [p, p + Vector((0, 0, h))], post, rgb, sides=sides))
    for k in range(rails): z = h * (k + 1) / rails; parts.append(tube(name, [p + Vector((0, 0, z)) for p in dense], rail, rgb, sides=sides))
    return group(parts, name)

def window(name, w, h, loc, rz=0.0, frame=C['white'], depth=0.12, lit=True, bars=True):
    """Окно на стене: плоскость смотрит по −y до поворота rz (нормаль наружу), loc — центр. lit — стекло светится в сумерках."""
    parts = [box(name, (w, depth * 0.5, h), (0, 0, 0), C['glass'] if lit else C['black'], GLOW_WINDOW if lit else 1.0)]
    t = 0.07
    for sx in (-1, 1): parts.append(box(name, (t, depth, h + t), (sx * w / 2, -depth * 0.2, 0), frame))
    for sz in (-1, 1): parts.append(box(name, (w + t, depth, t), (0, -depth * 0.2, sz * h / 2), frame))
    if bars: parts.append(box(name, (t * 0.6, depth * 0.7, h), (0, -depth * 0.25, 0), frame)); parts.append(box(name, (w, depth * 0.7, t * 0.6), (0, -depth * 0.25, 0), frame))
    return move(group(parts, name), loc, rz)

def door(name, w, h, loc, rz=0.0, rgb=C['wood_dark'], frame=C['white'], depth=0.14):
    """Дверь на стене: смотрит по −y до поворота rz, loc — центр низа."""
    parts = [box(name, (w, depth * 0.5, h), (0, 0, h / 2), rgb)]
    for sx in (-1, 1): parts.append(box(name, (0.09, depth, h + 0.09), (sx * w / 2, -depth * 0.2, h / 2), frame))
    parts.append(box(name, (w + 0.18, depth, 0.09), (0, -depth * 0.2, h), frame)); parts.append(box(name, (0.05, 0.05, 0.05), (w * 0.32, -depth * 0.45, h * 0.47), C['brass']))
    return move(group(parts, name), loc, rz)

def hull(name, length, beam, depth, rgb=C['white'], loc=(0, 0, 0), rz=0.0, draft=0.3, stations=11, ribs=7, bow=0.9, stern=0.55, sheer=0.2,
         deck=None, inner=None, bottom=None, waterline=0.05, heel=0.0, trim=0.0):
    """Корпус лодки, нос по +x, середина длины в loc, вода на z = loc.z.
    length, beam — габариты; depth — высота борта от киля до планширя на миделе; draft — осадка.
    bow — заострение носа 0..1; stern — ширина транца в долях ширины; sheer — подъём борта к носу, м.
    deck — цвет палубы (корпус закрыт сверху) или None; inner — цвет внутренней обшивки открытой лодки или None.
    bottom — цвет днища ниже высоты waterline над водой. heel и trim — крен и дифферент в радианах (лодка лежит на берегу, тонет).
    Возвращает объект; борт на миделе на высоте depth − draft."""
    def half(u):
        um = 0.45
        if u >= um: return beam / 2 * max(0.012, 1 - ((u - um) / (1 - um)) ** (1.5 + bow))
        return beam / 2 * (stern + (1 - stern) * (1 - ((um - u) / um) ** 2))
    def keel(u): return -draft * (1 - 0.9 * smooth(0.72, 1.0, u)) * (1 - 0.35 * smooth(0.25, 0.0, u))
    def gun(u): return depth - draft + sheer * (max(0, u - 0.4) / 0.6) ** 2 + sheer * 0.3 * (max(0, 0.4 - u) / 0.4) ** 2
    def section(u, inset=0.0):
        hb = max(0.01, half(u) - inset); zk = keel(u) + inset; zg = gun(u) - (0.0 if not inset else 0.02); out = []
        for k in range(ribs + 1):
            ph = k / ribs * math.pi / 2
            out.append((hb * math.sin(ph) ** 0.75, zk + (zg - zk) * (1 - math.cos(ph) ** 1.6)))
        return out
    bm = bmesh.new(); xs = [(-0.5 + i / (stations - 1)) * length for i in range(stations)]
    def skin(inset, flip):
        rows = []
        for i, x in enumerate(xs):
            u = i / (stations - 1); sec = section(u, inset); xx = x * (1 - 2 * inset / length) if inset else x
            row = [bm.verts.new((xx, -y, z)) for y, z in reversed(sec[1:])] + [bm.verts.new((xx, 0, sec[0][1]))] + [bm.verts.new((xx, y, z)) for y, z in sec[1:]]
            rows.append(row)
        for a_, b_ in zip(rows, rows[1:]):
            for j in range(len(a_) - 1):
                f = (a_[j], a_[j + 1], b_[j + 1], b_[j]); bm.faces.new(f if not flip else tuple(reversed(f)))
        return rows
    outer = skin(0.0, False)
    bm.faces.new(outer[0])                                              # транец
    n_out = len(bm.verts); inner_rows = None
    if inner is not None:
        inner_rows = skin(0.045, True)
        for (a_, b_), (c_, d_) in zip(zip(outer, outer[1:]), zip(inner_rows, inner_rows[1:])):       # планширь
            for j in (0, len(a_) - 1): bm.faces.new((a_[j], b_[j], d_[j], c_[j]))
        bm.faces.new(list(reversed(inner_rows[0])))
    n_in = len(bm.verts)
    if deck is not None:
        for a_, b_ in zip(outer, outer[1:]):
            m = len(a_) - 1; mid_a = bm.verts.new(((a_[0].co + a_[m].co) / 2) + Vector((0, 0, 0.04 * beam * (a_[m].co.y - a_[0].co.y) / beam)))
            mid_b = bm.verts.new(((b_[0].co + b_[m].co) / 2) + Vector((0, 0, 0.04 * beam * (b_[m].co.y - b_[0].co.y) / beam)))
            bm.faces.new((a_[0], mid_a, mid_b, b_[0])); bm.faces.new((mid_a, a_[m], b_[m], mid_b))
    bm.verts.ensure_lookup_table()
    cols = []
    for i, v in enumerate(bm.verts):
        if i < n_out: cols.append(bottom if (bottom is not None and v.co.z < waterline) else rgb)
        elif i < n_in: cols.append(inner)
        else: cols.append(deck)
    _xf(bm, (0, 0, 0), 0.0, ([('X', heel)] if heel else []) + ([('Y', -trim)] if trim else [])); _xf(bm, loc, rz)
    o = _new(name, bm, 45)
    arr = np.ones((len(cols), 4), np.float32); arr[:, :3] = np.array(cols, np.float32); _set_colors(o, arr)
    return o
