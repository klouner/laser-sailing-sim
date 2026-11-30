"""Три брата: три морские скалы-столба у восточного берега.

Начало координат — старший брат. Скалы стоят в точках (0, 0), (15, −7) и (−9, −14), высоты около 16, 11 и 7,5 м,
у воды они шириной около 10, 8 и 7 м. Между старшим и каждым из младших оставлен проход для лодки:
обломки у воды лежат только с тех сторон, которые в проход не смотрят.
"""
import math, random
import numpy as np
from mathutils import Vector, noise
import places_lib as L
from places_lib import C
from places import trees

STACKS = [dict(x=0.0, y=0.0, h=16.0, r=5.0, lean=(0.9, 0.5), seed=1), dict(x=15.0, y=-7.0, h=11.0, r=4.0, lean=(-0.7, 0.4), seed=2), dict(x=-9.0, y=-14.0, h=7.5, r=3.5, lean=(0.3, -0.5), seed=3)]
SOLID_K, SOLID_PAD = 1.14, 0.45          # радиус препятствия: радиус скалы у воды × SOLID_K + SOLID_PAD
WARM = L.mix(C['stone'], C['rust'], 0.28)
TONES = [C['stone'], C['stone_light'], WARM, C['stone_dark'], L.mix(C['stone_light'], C['sand'], 0.4)]

def column(name, h, r0, loc, seed, lean=(0.0, 0.0), sides=44, rings=30, guano=1.0):
    """Скала-столб: кольца по высоте. В плане она не круглая, а гранёная с рёбрами и расщелинами; по высоте идут слои породы,
    два уступа-плеча и подмытая волной ниша у воды. Вершина сужена и сдвинута на lean."""
    off = Vector((seed * 7.13 + 1.3, seed * 3.71 + 5.2, seed * 11.9 + 0.4)); rnd = random.Random(seed)
    sh = 0.95 + 0.3 * rnd.random()                                       # толщина слоя породы
    zs = [-2.7, -1.3, -0.35, 0.25] + [h * i / rings for i in range(2, rings + 1)]
    p3, p5 = rnd.random() * 6.283, rnd.random() * 6.283
    cracks = [(rnd.random() * 6.283, 0.09 + 0.05 * rnd.random(), 0.16 + 0.12 * rnd.random(), rnd.random() * 0.5) for _ in range(5)]      # угол, ширина, глубина, с какой высоты
    t1, t2 = 0.3 + 0.08 * rnd.random(), 0.6 + 0.08 * rnd.random()        # высоты уступов
    def prof(t):
        k = L.lerp(1.0, 0.86, L.smooth(0.0, 0.14, t)) * L.lerp(1.0, 0.9, L.smooth(t1 - 0.015, t1 + 0.015, t)) * L.lerp(1.0, 0.86, L.smooth(t2 - 0.015, t2 + 0.015, t))
        return k * L.lerp(1.0, 0.8, L.smooth(0.45, 1.0, t)) * L.lerp(1.0, 0.8, L.smooth(0.9, 1.0, t))
    def ledge(z, d):
        band = math.floor(z / sh + 0.7 * L.fbm(d * 0.8 + off, 2)); return ((band * 7919 + seed * 31) % 5) / 4.0 - 0.5, band
    V = []; F = []
    for z in zs:
        t = L.clamp(z / h)
        for j in range(sides):
            a = 2 * math.pi * j / sides; d = Vector((math.cos(a), math.sin(a), 0))
            n = L.fbm(d * 1.3 + Vector((0, 0, z * 0.11)) + off, 3)
            cell = noise.voronoi(Vector((d.x * 2.0, d.y * 2.0, z * 0.33)) + off)[0]; ridge = cell[1] - cell[0]
            lg, _ = ledge(z, d)
            plan = 1 + 0.1 * math.cos(3 * a + p3 + t * 1.2) + 0.06 * math.cos(5 * a + p5 - t * 2.0)             # гранёный план, грани чуть закручены по высоте
            if z < 0: r = r0 * plan * (1 + 0.05 * n) * (1.02 if z > -1 else 0.95)
            else:
                r = r0 * prof(t) * plan * (1 + 0.1 * n + 0.15 * (ridge - 0.3) * L.smooth(0.0, 0.08, t) + 0.11 * lg * L.smooth(0.05, 0.14, t))
                r *= 1 - 0.07 * L.smooth(0.0, 0.03, t) * (1 - L.smooth(0.07, 0.13, t))                              # ниша, подмытая волной
                for ca, cw, cd, c0 in cracks:
                    da = (a - ca + math.pi) % (2 * math.pi) - math.pi
                    r *= 1 - cd * math.exp(-(da / cw) ** 2) * L.smooth(c0, c0 + 0.12, t) * (1 - 0.6 * L.smooth(0.85, 1.0, t))
            V.append((loc[0] + lean[0] * t ** 1.5 + r * d.x, loc[1] + lean[1] * t ** 1.5 + r * d.y, z))
    nr = len(zs)
    for i in range(nr - 1):
        for j in range(sides):
            a = i * sides + j; b = i * sides + (j + 1) % sides; F.append((a, b, b + sides, a + sides))
    # вершина: внутреннее кольцо повыше и середина
    base = (nr - 1) * sides; cx = loc[0] + lean[0]; cy = loc[1] + lean[1]
    for j in range(sides):
        x, y, z = V[base + j]; k = 0.55 + 0.15 * L.fbm(Vector((x * 0.6, y * 0.6, 3)) + off, 2)
        V.append((cx + (x - cx) * k, cy + (y - cy) * k, h + 0.3 + 0.35 * L.fbm(Vector((x * 0.5, y * 0.5, 7)) + off, 2)))
    V.append((cx, cy, h + 0.5)); top = len(V) - 1
    for j in range(sides):
        a = base + j; b = base + (j + 1) % sides; F.append((a, b, b + sides, a + sides)); F.append((a + sides, b + sides, top))
    o = L.mesh(name, V, F, sharp=29)
    def f(co, nrm):
        z = co.z; d = Vector((co.x - loc[0], co.y - loc[1], 0)); d = d.normalized() if d.length > 1e-6 else Vector((1, 0, 0))
        _, band = ledge(z, d)
        c = TONES[(band * 13 + seed) % len(TONES)]; c2 = TONES[((band + 1) * 13 + seed) % len(TONES)]
        c = L.mix(c, c2, 0.1 + 0.2 * L.fbm(co * 0.5 + off, 2))
        up = L.clamp(nrm.z)
        k = 0.86 + 0.2 * L.fbm(co * 0.8 + off, 3) + 0.2 * up                           # нависающее темнее, полки светлее
        k *= 1 - 0.22 * L.clamp(L.fbm(Vector((d.x * 6.0, d.y * 6.0, z * 0.05)) + off + Vector((3, 0, 0)), 2) * 2.0)   # тёмные потёки сверху вниз
        c = L.shade(c, k)
        # птичий помёт: шапка наверху, редкие потёки под ней, пятна на полках
        cap = L.smooth(h - 1.9, h - 0.2, z + 0.7 * L.fbm(d * 2.5 + off, 2)) * (0.25 + 0.75 * up)
        streak = L.clamp(L.fbm(Vector((d.x * 5.0, d.y * 5.0, z * 0.07)) + off, 2) * 2.6 - 0.45) * L.smooth(h * 0.55, h - 0.8, z) * 0.45
        shelf = L.smooth(0.6, 0.92, up) * L.smooth(2.5, 4.5, z) * L.clamp(L.fbm(co * 0.6 + off, 2) * 1.8) * 0.55
        c = L.mix(c, C['guano'], L.clamp(max(cap, streak, shelf) * guano))
        # трава и мох: на макушке и на широких полках
        m = L.smooth(0.7, 0.95, up) * max(L.smooth(h - 0.4, h + 0.25, z), 0.6 * L.smooth(3.0, 5.0, z) * L.clamp(L.fbm(co * 0.5 + off + Vector((0, 9, 0)), 2) * 2.0 + 0.1))
        return L.mix(c, L.mix(C['grass'], C['moss'], 0.4), L.clamp(m) * 0.9)
    L.paint_fn(o, f)
    return o

def build():
    rnd = random.Random(21); parts = []
    for i, s in enumerate(STACKS):
        loc = (s['x'], s['y'], 0.0); h = s['h']; r0 = s['r']
        parts.append(column('stack', h, r0, loc, s['seed'], s['lean'], sides=[44, 38, 34][i], rings=[30, 24, 18][i]))
        # куда смотрят проходы: туда обломки и выступы не кладём
        gaps = [math.atan2(q['y'] - s['y'], q['x'] - s['x']) for k, q in enumerate(STACKS) if k != i and math.hypot(q['x'] - s['x'], q['y'] - s['y']) < 20]
        def free(a): return all(abs((a - g + math.pi) % (2 * math.pi) - math.pi) > 0.95 for g in gaps)
        rmax = r0 * SOLID_K + SOLID_PAD
        # глыбы, отвалившиеся от стены: лежат у подножия, крупные ближе к скале
        n = 0; tries = 0
        while n < 4 and tries < 60:
            tries += 1; a = rnd.random() * 6.283
            if not free(a): continue
            sz = r0 * (0.22 + 0.12 * rnd.random()); rr = min(r0 * 0.98, rmax - sz * 1.05)
            parts.append(L.rock('block', (sz, sz * (0.75 + 0.3 * rnd.random()), sz * (0.8 + 0.4 * rnd.random())), (s['x'] + rr * math.cos(a), s['y'] + rr * math.sin(a), sz * 0.25), seed=40 + i * 10 + n, sub=3, flat=0.18, rough=0.22, chunky=0.3,
                                rgb=TONES[(n + i) % 3], rz=a + rnd.random(), strata=0.2))
            n += 1
        n = 0; tries = 0
        while n < 8 and tries < 80:
            tries += 1; a = rnd.random() * 6.283
            if not free(a): continue
            sz = 0.45 + rnd.random() * 0.7; rr = min(r0 * (1.02 + 0.2 * rnd.random()), rmax - sz * 1.1)
            parts.append(L.rock('debris', (sz, sz * (0.7 + 0.4 * rnd.random()), sz * 0.75), (s['x'] + rr * math.cos(a), s['y'] + rr * math.sin(a), -0.15 + rnd.random() * 0.25), seed=100 + i * 10 + n, sub=2, flat=0.25, rough=0.26, chunky=0.35,
                                rgb=L.shade(C['stone'], 0.8 + 0.3 * rnd.random()), rz=rnd.random() * 3))
            n += 1
        # пучки травы на макушке
        for k in range(3 if i < 2 else 2):
            a = k * 2.2 + i; rr = r0 * 0.14; sz = 0.4 + 0.25 * rnd.random()
            parts.append(trees._blob('tuft', (sz * 1.3, sz * 1.1, sz * 0.8), (s['x'] + s['lean'][0] + rr * math.cos(a), s['y'] + s['lean'][1] + rr * math.sin(a), h + 0.45 + sz * 0.25), 300 + i * 5 + k,
                                     top=L.mix(C['grass'], C['grass_dry'], 0.4), low=C['moss'], sub=1, rough=0.22))
    # младший, четвёртый камень: обломок рядом со старшим, со стороны, свободной от проходов
    s = STACKS[0]; a = 1.75; rr = s['r'] * 0.86
    parts.append(column('spire', 6.2, 1.7, (s['x'] + rr * math.cos(a), s['y'] + rr * math.sin(a), 0.0), 9, (0.3, 0.5), sides=18, rings=12, guano=0.7))

    node = L.group(parts, 'rocks')
    L.finish(node, ao_radius=6.0)
    solids = [(s['x'], s['y'], s['x'], s['y'], round(s['r'] * SOLID_K + SOLID_PAD, 2)) for s in STACKS]
    views = [((-34, -44, 3.0), (2, -6, 6.5), 40), ((6, -11, 2.2), (2, 2, 8.5), 22), ((40, 14, 14), (3, -6, 5), 40), ((3, -7, 120), (3, -7, 0), 60)]
    return {'nodes': {'rocks': node}, 'solids': {'rocks': solids}, 'views': {'rocks': views}}
