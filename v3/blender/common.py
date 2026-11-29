"""Общие инструменты сборки моделей: материалы, сетки, трубки, тела вращения, заливка контуров.

Оси Blender: x вперёд к носу, y на левый борт, z вверх; ноль по высоте — ватерлиния.
При выгрузке в glTF это превращается в оси тренажёра: x вперёд, y вверх, z на правый борт.
"""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.geometry import delaunay_2d_cdt

# ---------- математика ----------
def lerp(a, b, t): return a + (b - a) * t
def clamp(v, a=0.0, b=1.0): return max(a, min(b, v))
def smooth(a, b, x):
    t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)

class Spline:
    """Монотонный кубический сплайн (PCHIP): не даёт волн между точками, как обвод по рейке."""
    def __init__(self, xs, ys):
        self.x, self.y = np.array(xs, float), np.array(ys, float)
        h = np.diff(self.x); d = np.diff(self.y) / h; m = np.zeros(len(xs))
        for i in range(1, len(xs) - 1):
            if d[i - 1] * d[i] > 0:
                w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
                m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
        m[0], m[-1] = d[0], d[-1]
        self.m = m
    def __call__(self, v):
        x = self.x; i = int(np.clip(np.searchsorted(x, v) - 1, 0, len(x) - 2)); h = x[i + 1] - x[i]; t = min(1, max(0, (v - x[i]) / h))
        return ((2*t**3 - 3*t**2 + 1) * self.y[i] + (t**3 - 2*t**2 + t) * h * self.m[i] + (-2*t**3 + 3*t**2) * self.y[i+1] + (t**3 - t**2) * h * self.m[i+1])

# ---------- сцена ----------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'

def empty(name, loc=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(o)
    o.parent = parent; o.location = loc; o.empty_display_size = 0.1
    return o

def obj(name, verts, faces, mat, parent=None, loc=(0, 0, 0), uvs=None, sharp=35, smooth_shade=True):
    """Сетка из списков. uvs — функция (индекс вершины) -> (u, v) или список по вершинам."""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    if uvs is not None:
        lay = me.uv_layers.new(name='UVMap'); get = uvs if callable(uvs) else (lambda i: uvs[i])
        for l in me.loops: lay.data[l.index].uv = get(l.vertex_index)
    if mat: me.materials.append(mat)
    for p in me.polygons: p.use_smooth = smooth_shade
    if smooth_shade and sharp: me.set_sharp_from_angle(angle=math.radians(sharp))
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.parent = parent; o.location = loc
    return o

def recalc(o, flip=False):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if flip: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free(); return o

def box_uv(o, scale=1.0):
    """Развёртка «кубом»: плотность узора одинакова на всех деталях, scale — повторов на метр."""
    me = o.data
    lay = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        ax = max(range(3), key=lambda k: abs(p.normal[k]))
        i, j = ((1, 2), (0, 2), (0, 1))[ax]
        for li in p.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co; lay.data[li].uv = (v[i] * scale, v[j] * scale)
    return o

# ---------- формы ----------
def curve(pts, seg=6):
    """Плавная кривая Катмулла — Рома через точки."""
    P = [Vector(p) for p in pts]; P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]; out = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for k in range(seg): t = k / seg; out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    out.append(P[-2]); return out

def tube(name, pts, r, mat, parent=None, sides=10, closed=False, caps=True, uv_len=None, loc=(0, 0, 0)):
    """Трубка или канат по точкам; r — число или список радиусов."""
    P = [Vector(p) for p in pts]; n = len(P); V = []; U = []; s = 0.0; N = None
    for i in range(n):
        a = P[(i - 1) % n] if closed else P[max(0, i - 1)]; b = P[(i + 1) % n] if closed else P[min(n - 1, i + 1)]
        T = (b - a).normalized()
        if N is None: N = T.orthogonal().normalized()
        N = (N - T * N.dot(T)).normalized(); B = T.cross(N); ri = r[i] if hasattr(r, '__len__') else r
        if i: s += (P[i] - P[i - 1]).length
        for j in range(sides + 1):
            a_ = 2 * math.pi * j / sides; V.append(P[i] + (N * math.cos(a_) + B * math.sin(a_)) * ri); U.append((j / sides, s * (uv_len or 1)))
    F = []; w = sides + 1; rings = n if closed else n - 1
    for i in range(rings):
        for j in range(sides):
            a = i * w + j; b = ((i + 1) % n) * w + j; F.append((a, a + 1, b + 1, b))
    if caps and not closed:
        F.append(tuple(reversed(range(sides)))); F.append(tuple((n - 1) * w + j for j in range(sides)))
    o = obj(name, V, F, mat, parent, loc, U, sharp=50)
    bm = bmesh.new(); bm.from_mesh(o.data)      # шов развёртки остаётся, а вершины на шве сливаются: нормали без полосы
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    for p in o.data.polygons: p.use_smooth = True
    o.data.set_sharp_from_angle(angle=math.radians(50))
    return o

def rope(name, ctrl, r, mat, parent=None, sag=0.0, sides=8, seg=10):
    """Канат через опорные точки с провисом на каждом пролёте."""
    pts = []
    for k in range(len(ctrl) - 1):
        a, b = Vector(ctrl[k]), Vector(ctrl[k + 1]); sg = sag[k] if hasattr(sag, '__len__') else sag
        m = seg if sg else 2
        for i in range(m):
            t = i / m; p = a.lerp(b, t); p.z -= sg * 4 * t * (1 - t); pts.append(p)
    pts.append(Vector(ctrl[-1])); return tube(name, pts, r, mat, parent, sides, uv_len=18)

def lathe(name, prof, mat, parent=None, loc=(0, 0, 0), rot=None, sides=24):
    """Тело вращения вокруг z по профилю [(радиус, высота)]."""
    V = []; F = []; n = len(prof)
    for r, z in prof:
        for j in range(sides): a = 2 * math.pi * j / sides; V.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(n - 1):
        for j in range(sides): a = i * sides + j; b = i * sides + (j + 1) % sides; F.append((a, b, b + sides, a + sides))
    if prof[0][0] > 1e-5: F.append(tuple(reversed(range(sides))))
    if prof[-1][0] > 1e-5: F.append(tuple((n - 1) * sides + j for j in range(sides)))
    if rot: V = [Matrix.Rotation(rot[1], 3, rot[0]) @ Vector(v) for v in V]
    V = [Vector(v) + Vector(loc) for v in V]
    return recalc(obj(name, V, F, mat, parent, sharp=40))

def rbox(name, size, mat, parent=None, loc=(0, 0, 0), bevel=0.003, seg=3, rot=None, taper=None):
    """Брусок со скруглёнными рёбрами; taper=(kx, ky) сужает верх."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        k = taper if (taper and v.co.z > 0) else (1, 1)
        v.co = Vector((v.co.x * size[0] * k[0], v.co.y * size[1] * k[1], v.co.z * size[2]))
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=seg, profile=0.5, affect='EDGES')
    if rot:
        for ax, an in (rot if isinstance(rot, list) else [rot]): bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(an, 3, ax))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(loc))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(50))
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.parent = parent; return o

def plate(name, outline, thick, mat, parent=None, mtx=None, bevel=0.0015):
    """Пластина по плоскому контуру (x, y), толщина по z; mtx ставит её на место."""
    bm = bmesh.new(); vs = [bm.verts.new((x, y, -thick / 2)) for x, y in outline]; f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, thick))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        e = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-9]
        bmesh.ops.bevel(bm, geom=e, offset=bevel, segments=2, profile=0.5, affect='EDGES')
    if mtx: bmesh.ops.transform(bm, matrix=mtx, verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(40))
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.parent = parent; return o

def rounded_poly(pts, r, seg=8):
    """Скругляет углы многоугольника; r — число или список по углам."""
    out = []; n = len(pts)
    for i in range(n):
        p = Vector(pts[i]); a = (Vector(pts[i - 1]) - p); b = (Vector(pts[(i + 1) % n]) - p); ri = r[i] if hasattr(r, '__len__') else r
        if ri < 1e-6: out.append(tuple(p)); continue
        an = a.angle(b); d = min(ri / math.tan(an / 2), a.length * 0.49, b.length * 0.49); ri = d * math.tan(an / 2)
        a.normalize(); b.normalize(); c = p + (a + b).normalized() * (ri / math.sin(an / 2)); s = p + a * d - c; e = p + b * d - c
        t0 = math.atan2(s.y, s.x); t1 = math.atan2(e.y, e.x); dt = (t1 - t0 + math.pi) % (2 * math.pi) - math.pi
        for k in range(seg + 1): t = t0 + dt * k / seg; out.append((c.x + ri * math.cos(t), c.y + ri * math.sin(t)))
    return out

def resample(pts, step, closed=True):
    P = [Vector(p) for p in pts]; P = P + [P[0]] if closed else P; out = []
    for a, b in zip(P, P[1:]):
        m = max(1, int(math.ceil((b - a).length / step)))
        for k in range(m): out.append(tuple(a.lerp(b, k / m)))
    if not closed: out.append(tuple(P[-1]))
    return out

def offset_poly(pts, d):
    """Сдвигает контур внутрь на d (контур против часовой стрелки)."""
    out = []; n = len(pts)
    for i in range(n):
        a = Vector(pts[i - 1]); p = Vector(pts[i]); b = Vector(pts[(i + 1) % n]); e1 = (p - a).normalized(); e2 = (b - p).normalized()
        nrm = Vector((-e1.y, e1.x)) + Vector((-e2.y, e2.x)); nrm.normalize(); k = max(0.5, nrm.dot(Vector((-e1.y, e1.x))))
        out.append((p.x + nrm.x * d / k, p.y + nrm.y * d / k))
    return out

def inside(p, poly):
    c = False; n = len(poly); x, y = p
    for i in range(n):
        x1, y1 = poly[i]; x2, y2 = poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c

def poly_dist(p, poly):
    q = Vector(p); best = 1e9
    for i in range(len(poly)):
        a, b = Vector(poly[i - 1]), Vector(poly[i]); ab = b - a; t = clamp((q - a).dot(ab) / max(1e-12, ab.length_squared)); best = min(best, (a + ab * t - q).length)
    return best

def fill(outer, holes, step, height):
    """Плоская заливка контура с отверстиями, высота по функции. Сетка ровная, края точно по контурам."""
    pts = []; edges = []
    def ring(r):
        s = len(pts); pts.extend(r); edges.extend((s + i, s + (i + 1) % len(r)) for i in range(len(r)))
    ring(outer)
    for h in holes: ring(h)
    xs = [p[0] for p in outer]; ys = [p[1] for p in outer]; x = min(xs) + step * 0.5; row = 0
    while x < max(xs):
        y = min(ys) + (step * 0.5 if row % 2 else 0)
        while y < max(ys):
            p = (x, y)
            if inside(p, outer) and not any(inside(p, h) for h in holes) and poly_dist(p, outer) > step * 0.5 and all(poly_dist(p, h) > step * 0.5 for h in holes): pts.append(p)
            y += step
        x += step * 0.866; row += 1
    co, _, faces, *_ = delaunay_2d_cdt([Vector(p) for p in pts], edges, [], 0, 1e-6)
    out = []
    for f in faces:
        c = sum((co[i] for i in f), Vector((0, 0))) / len(f)
        if inside(c, outer) and not any(inside(c, h) for h in holes):
            f = list(f)
            if (co[f[1]] - co[f[0]]).cross(co[f[2]] - co[f[0]]) < 0: f.reverse()
            out.append(tuple(f))
    return [(c.x, c.y, height(c.x, c.y)) for c in co], out

def rings(profiles, closed_bottom=False):
    """Сшивает вложенные кольца одинаковой длины в поверхность (стенки кокпита, колодец)."""
    V = []; F = []; n = len(profiles[0])
    for r in profiles: V.extend(r)
    for i in range(len(profiles) - 1):
        for j in range(n): a = i * n + j; b = i * n + (j + 1) % n; F.append((a, b, b + n, a + n))
    return V, F

# ---------- текстуры и материалы ----------
def image(name, arr, color=False):
    """Картинка из массива [h, w, 3|4] 0..1, первая строка — верх."""
    h, w = arr.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=arr.shape[2] == 4)
    im.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
    px = np.ones((h, w, 4), np.float32); px[..., :arr.shape[2]] = arr; im.pixels.foreach_set(px[::-1].ravel()); im.pack(); return im

def normal_map(name, height, strength):
    """Карта нормалей из карты высот (бесшовной)."""
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength; gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.stack([-gx, gy, np.ones_like(height)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); return image(name, n * 0.5 + 0.5)

def material(name, rgb, rough, metal=0.0, coat=0.0, nmap=None, nscale=1.0, tex=None, alpha=1.0, double=False, ntile=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if coat: b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.08
    if tex: t = nt.nodes.new('ShaderNodeTexImage'); t.image = tex; nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if tex and alpha == 'tex': nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    if nmap:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = nmap; k = nt.nodes.new('ShaderNodeNormalMap'); k.inputs['Strength'].default_value = nscale
        if ntile:                                  # повтор узора: уходит в glTF как KHR_texture_transform
            q = nt.nodes.new('ShaderNodeMapping'); q.inputs['Scale'].default_value = (*ntile, 1); uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'UVMap'
            nt.links.new(uvn.outputs['UV'], q.inputs['Vector']); nt.links.new(q.outputs['Vector'], t.inputs['Vector'])
        nt.links.new(t.outputs['Color'], k.inputs['Color']); nt.links.new(k.outputs['Normal'], b.inputs['Normal'])
    if isinstance(alpha, float) and alpha < 1: b.inputs['Alpha'].default_value = alpha
    m.use_backface_culling = not double
    return m

def join(objs, name, parent=None):
    """Склеивает детали одного узла: меньше вызовов отрисовки."""
    objs = [o for o in objs if o]; bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        if not o.data.uv_layers: box_uv(o)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name; o.parent = parent; return o
