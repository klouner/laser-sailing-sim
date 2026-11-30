"""Деревья: три сосны с разными силуэтами, упрощённая сосна для дальнего леса и куст.

Начало координат каждого узла — основание ствола на уровне земли; ствол уходит на 0,6 м ниже нуля, чтобы дерево
не висело над склоном. Узлы ставит игра (src/model/bay.js, layout): у бухты, в посёлке, лесом по склонам.
Остров строит свои деревья сам через pine() и bush(): они запекаются вместе с островом.

  pine_a — мачтовая сосна: высокий голый ствол, крона шапками наверху, около 12,5 м
  pine_b — ель: правильный конус из ярусов с провисшими лапами, около 11 м
  pine_c — приземистая сосна, согнутая ветром, крона сбита на одну сторону, около 9 м
  pine_low — дальнее дерево: три гранёных конуса на трёхгранном стволе, около 10 м
  bush — куст около 2 м
"""
import math, random
import numpy as np
from mathutils import Vector
import bmesh
import places_lib as L
from places_lib import C

BARK = C['trunk']
BARK_HI = L.mix(C['trunk'], C['rust'], 0.55)          # кора сосны выше середины рыжеет

def _tier(name, r, h, z, n, rnd, droop=0.25, cx=0.0, cy=0.0, top=C['pine_light'], low=C['pine'], lop=0.0, lop_a=0.0):
    """Ярус хвои: звезда из 2n лучей, вершина на высоте z + h, концы лап провисают на droop. lop сдвигает ярус в сторону lop_a."""
    m = 2 * n; ph = rnd.random() * 6.283
    V = [(cx, cy, z + h)]; col = [L.shade(top, 1.05)]
    for j in range(m):                                           # среднее кольцо: перелом ската
        a = ph + 2 * math.pi * j / m; rr = r * 0.5 * (1.1 if j % 2 == 0 else 0.86)
        V.append((cx + rr * math.cos(a) + lop * 0.4 * math.cos(lop_a), cy + rr * math.sin(a) + lop * 0.4 * math.sin(lop_a), z + h * 0.44)); col.append(L.mix(low, top, 0.55 + 0.25 * rnd.random()))
    for j in range(m):                                           # концы лап: через одну длинная
        a = ph + 2 * math.pi * j / m + (rnd.random() - 0.5) * 0.25; long = j % 2 == 0
        rr = r * (1.0 if long else 0.66) * (0.86 + 0.28 * rnd.random()) * (1 + 0.5 * lop * math.cos(a - lop_a) / max(r, 0.1))
        V.append((cx + rr * math.cos(a) + lop * math.cos(lop_a), cy + rr * math.sin(a) + lop * math.sin(lop_a), z - (droop * (0.7 + 0.6 * rnd.random()) if long else droop * 0.2)))
        col.append(L.mix(low, top, (0.75 if long else 0.3) + 0.2 * rnd.random()))
    V.append((cx + lop * 0.6 * math.cos(lop_a), cy + lop * 0.6 * math.sin(lop_a), z + h * 0.2)); col.append(L.shade(low, 0.45))   # изнанка: тёмная середина
    F = []
    for j in range(m):
        k = (j + 1) % m
        F.append((0, 1 + j, 1 + k)); F.append((1 + j, 1 + m + j, 1 + m + k, 1 + k)); F.append((1 + m + k, 1 + m + j, 1 + 2 * m))
    o = L.mesh(name, V, F, sharp=38, fix_normals=False)
    arr = np.ones((len(V), 4), np.float32); arr[:, :3] = np.array(col, np.float32); L._set_colors(o, arr)
    return o

def _blob(name, size, loc, seed, top=C['pine_light'], low=C['pine'], sub=2, rough=0.34):
    """Шапка хвои: смятый шар, снизу приплюснут и тёмен."""
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    off = Vector((seed * 3.7 + 1.1, seed * 5.3 + 0.4, seed * 1.9))
    for v in bm.verts:
        d = v.co.normalized(); r = 1 + rough * L.fbm(d * 1.7 + off, 2) * 1.6
        z = d.z * r; z = z * 0.6 if z < 0 else z                 # низ площе верха
        v.co = Vector((d.x * r * size[0] + loc[0], d.y * r * size[1] + loc[1], z * size[2] + loc[2]))
    o = L._new(name, bm, 42)
    def f(co, nrm):
        t = L.clamp((co.z - loc[2]) / size[2] * 0.5 + 0.55) * (0.75 + 0.5 * L.fbm(co * 0.9 + off, 2) + 0.25)
        return L.mix(L.shade(low, 0.62), top, L.clamp(t))
    L.paint_fn(o, f); return o

def _trunk(name, pts, radii, sides=5, hi_from=None):
    """Ствол по точкам; выше hi_from кора рыжая."""
    o = L.tube(name, pts, radii, BARK, sides=sides)
    if hi_from is not None:
        z0, z1 = hi_from
        L.paint_fn(o, lambda co, nrm: L.mix(BARK, BARK_HI, L.smooth(z0, z1, co.z)))
    return L.tint(o, 0.12, 1.5)

def pine(kind='a', loc=(0, 0, 0), scale=1.0, rz=0.0, seed=None):
    """Дерево вида 'a', 'b', 'c' или 'low' в точке loc (основание ствола). Объект не запечён: это делает finish узла."""
    rnd = random.Random(seed if seed is not None else {'a': 11, 'b': 23, 'c': 37, 'low': 5}[kind]); parts = []
    if kind == 'a':                                              # мачтовая сосна
        H = 12.5; lean = 0.5
        pts = [(0, 0, -0.6), (0.05, 0, 2.0), (lean * 0.3, 0.1, 5.5), (lean * 0.7, 0.05, 8.6), (lean, 0, 11.0)]
        parts.append(_trunk('trunk', pts, [0.3, 0.25, 0.2, 0.15, 0.07], hi_from=(2.5, 6.5)))
        for (bx, by, bz, ex, ey, ez) in [(lean * 0.45, 0.05, 6.6, -1.9, 0.6, 7.7), (lean * 0.7, 0.05, 8.3, 2.4, -0.9, 9.4), (lean * 0.6, 0.05, 7.4, 1.0, 2.0, 8.6)]:
            parts.append(L.tube('branch', [(bx, by, bz), ((bx + ex) / 2, (by + ey) / 2, (bz + ez) / 2 + 0.15), (ex, ey, ez)], [0.09, 0.06, 0.03], BARK_HI, sides=3, caps=False))
        for i, (x, y, z, sx, sy, sz) in enumerate([(lean, 0, 11.0, 2.1, 1.9, 1.7), (-1.8, 0.7, 8.0, 1.6, 1.4, 1.15), (2.3, -0.9, 9.6, 1.8, 1.6, 1.35), (1.0, 1.9, 9.0, 1.6, 1.5, 1.2), (lean - 0.9, -1.2, 10.0, 1.7, 1.5, 1.3)]):
            parts.append(_blob('crown', (sx, sy, sz), (x, y, z), 3 + i))
    elif kind == 'b':                                            # ель
        H = 11.0
        parts.append(_trunk('trunk', [(0, 0, -0.6), (0, 0, 3.0), (0.05, 0.03, 7.0), (0.06, 0.04, 10.2)], [0.26, 0.2, 0.12, 0.04], sides=5))
        n_t = 7
        for i in range(n_t):
            t = i / (n_t - 1); z = 1.5 + (H - 2.9) * t ** 0.92; r = 2.75 * (1 - t) ** 0.8 + 0.42; h = 2.5 - 1.0 * t
            parts.append(_tier('tier', r, h, z, 6 if i < 5 else 5, rnd, droop=0.5 * (1 - t) + 0.12))
    elif kind == 'c':                                            # согнутая ветром
        H = 9.0; wa = 0.6
        pts = [(0, 0, -0.6), (0.15, 0.05, 1.6), (0.7, 0.35, 3.6), (1.6, 0.9, 5.4), (2.4, 1.4, 6.6)]
        parts.append(_trunk('trunk', pts, [0.34, 0.28, 0.2, 0.13, 0.06], hi_from=(1.5, 4.0)))
        parts.append(L.tube('branch', [(0.5, 0.25, 3.0), (-0.6, -0.5, 3.9), (-1.5, -0.9, 4.2)], [0.1, 0.06, 0.03], BARK_HI, sides=3, caps=False))
        parts.append(L.tube('snag', [(1.0, 0.55, 4.3), (0.6, 1.5, 5.0), (0.5, 2.1, 5.2)], [0.07, 0.04, 0.02], BARK, sides=3, caps=False))
        for i, (x, y, z, sx, sy, sz) in enumerate([(2.7, 1.6, 6.9, 2.4, 2.0, 1.45), (4.2, 2.4, 6.2, 1.9, 1.5, 1.1), (1.2, 0.8, 6.3, 1.7, 1.5, 1.15), (-1.6, -1.0, 4.4, 1.4, 1.2, 0.9), (3.3, 0.4, 5.6, 1.5, 1.3, 1.0)]):
            parts.append(_blob('crown', (sx, sy, sz), (x, y, z), 9 + i))
    else:                                                        # дальнее дерево: чем проще, тем лучше
        parts.append(L.tube('trunk', [(0, 0, -0.6), (0, 0, 3.4)], [0.24, 0.16], BARK, sides=3, caps=False))
        for i, (z, r, h) in enumerate([(1.9, 2.5, 3.4), (4.2, 1.9, 3.1), (6.5, 1.25, 3.5)]):
            V = [(0, 0, z + h)] + [(r * math.cos(i * 0.6 + 2 * math.pi * j / 5), r * math.sin(i * 0.6 + 2 * math.pi * j / 5), z) for j in range(5)]
            o = L.mesh('cone', V, [(0, 1 + j, 1 + (j + 1) % 5) for j in range(5)], sharp=70, fix_normals=False)
            arr = np.ones((6, 4), np.float32); arr[0, :3] = C['pine_light']; arr[1:, :3] = L.shade(C['pine'], 0.8 + 0.1 * i); L._set_colors(o, arr); parts.append(o)
    o = L.group(parts, 'pine_' + kind)
    return L.move(o, loc, rz, scale=scale)

def bush(loc=(0, 0, 0), scale=1.0, rz=0.0, seed=1):
    parts = [_blob('bush', (1.1, 0.95, 1.05), (0, 0, 0.8), seed, top=L.mix(C['leaf'], C['pine_light'], 0.3), low=C['moss'], rough=0.4),
             _blob('bush2', (0.8, 0.75, 0.7), (0.95, 0.4, 0.5), seed + 7, top=C['leaf'], low=C['moss'], sub=1, rough=0.2),
             _blob('bush3', (0.65, 0.7, 0.55), (-0.75, -0.6, 0.4), seed + 13, top=L.mix(C['leaf'], C['grass'], 0.5), low=C['moss'], sub=1, rough=0.2)]
    return L.move(L.group(parts, 'bush'), loc, rz, scale=scale)

def build():
    nodes = {}
    for k in ('a', 'b', 'c', 'low'):
        o = pine(k); L.finish(o, wet=False, ao_radius=3.0); nodes['pine_' + k] = o
    b = bush(); L.finish(b, wet=False, ao_radius=1.5); nodes['bush'] = b
    views = {}
    for k, h in (('pine_a', 12.5), ('pine_b', 11), ('pine_c', 9)): views[k] = [((14, -17, 6), (0.5, 0, h * 0.52), 50)]
    return {'nodes': nodes, 'solids': {}, 'views': views}
