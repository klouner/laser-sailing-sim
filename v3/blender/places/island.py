"""Сосновый остров: пологий холм с соснами, пляж кругом, песчаная коса на западном конце, мостки с лодкой, хижина, костровище.

Начало координат — середина острова. Большая ось повёрнута на +0,35 рад от востока к северу. Холм 48×34 м высотой около 7 м,
вместе с пляжем остров 60×43 м. Мостки смотрят на юго-запад: с той стороны к острову подходят от старта.
Остров можно обойти кругом: всё твёрдое лежит внутри заявленных отрезков.
"""
import math, random
import numpy as np
from mathutils import Vector
import places_lib as L
from places_lib import C
from places import trees

AX = 0.35
A, B = 60.0, 43.0                        # полуоси острова вместе с пляжем
BEACH = 0.2                              # доля радиуса под пляжем

def build():
    rnd = random.Random(5); parts = []
    ca, sa = math.cos(AX), math.sin(AX)
    def at(u, v, z=0.0): return (u * ca - v * sa, u * sa + v * ca, z)          # оси острова -> оси узла
    def R(a):
        b = a - AX; return A * B / math.hypot(B * math.cos(b), A * math.sin(b))

    # ---- земля: холм, пояс сухой травы, пляж; на западе песчаная коса ----
    belt = L.mix(C['grass_dry'], C['sand'], 0.3)
    isl = L.islet('ground', R, 7.2, seed=11, rings=22, sides=88, plateau=0.2, cliff=0.1, rough=0.06, top_noise=0.55, terrace=0.1, crag=0.12,
                  beach=BEACH, rgb_rock=belt, rgb_top=C['grass'], rgb_beach=C['sand'])
    sx, sy, _ = at(-57, -4)
    def RS(a):
        b = a - AX - 0.12; return 19.0 * 6.5 / math.hypot(6.5 * math.cos(b), 19.0 * math.sin(b))
    spit = L.islet('spit', RS, 0.7, loc=(sx, sy, 0), seed=4, rings=8, sides=40, plateau=0.35, cliff=0.0, rough=0.1, top_noise=0.12, terrace=0.0, crag=0.0,
                   rgb_rock=C['sand'], rgb_top=C['sand'], rgb_beach=C['sand'])
    g_isl, g_spit = L.Ground(isl, -9.0), L.Ground(spit, -9.0)
    def ground(x, y): return max(g_isl(x, y), g_spit(x, y), 0.0)

    # направление на подход от старта (юго-запад) и поперёк него, в осях острова
    du, dv = -0.667, -0.745; pu, pv = -dv, du
    def along(r, side=0.0, z=0.0): return at(du * r + pu * side, dv * r + pv * side, z)
    hut_xy = along(27.0, 10.0); fire_xy = along(40.5, -8.5); jet0 = along(42.5); jet1 = along(58.0)
    out_a = AX + math.atan2(dv, du)                                           # куда смотрят мостки и дверь хижины
    path = [Vector(along(43.5)), Vector(along(36.0)), Vector(along(27.0, 2.5)), Vector(along(15.0, 1.0)), Vector(at(-3, -1))]
    path_hut = [Vector(along(34.0)), Vector(along(31.5, 5.0)), Vector(along(30.0, 9.5))]
    path_fire = [Vector(along(39.0)), Vector(along(40.5, -6.0))]

    # ---- деревья: сначала места, чтобы под ними покрасить подстилку ----
    spots = []; tries = 0
    while len(spots) < 27 and tries < 900:
        tries += 1; a = rnd.random() * 6.283; q = 0.06 + 0.8 * math.sqrt(rnd.random()); u = 46 * q * math.cos(a); v = 32 * q * math.sin(a); x, y, _ = at(u, v)
        if math.hypot(x - hut_xy[0], y - hut_xy[1]) < 7 or min(_seg(Vector((x, y, 0)), p, r) for l in (path, path_hut) for p, r in zip(l, l[1:])) < 3.2: continue
        if any(math.hypot(x - s[0], y - s[1]) < 5.0 for s in spots): continue
        z = ground(x, y)
        if z < 1.9: continue
        kind = 'c' if (q > 0.62 and rnd.random() < 0.7) else ('a' if rnd.random() < 0.55 else 'b')
        spots.append((x, y, z, kind, 0.85 + rnd.random() * 0.42, rnd.random() * 6.283))
    bushes = []; tries = 0
    while len(bushes) < 11 and tries < 400:
        tries += 1; a = rnd.random() * 6.283; q = 0.55 + 0.36 * rnd.random(); x, y, _ = at(46 * q * math.cos(a), 32 * q * math.sin(a)); z = ground(x, y)
        if z < 1.3 or math.hypot(x - hut_xy[0], y - hut_xy[1]) < 5 or min(_seg(Vector((x, y, 0)), p, r) for l in (path, path_hut) for p, r in zip(l, l[1:])) < 2.5: continue
        if any(math.hypot(x - s[0], y - s[1]) < 2.6 for s in spots + bushes): continue
        bushes.append((x, y, z, 0.75 + rnd.random() * 0.55, rnd.random() * 6.283))

    # ---- краска земли: тропинки песком, хвоя под соснами, мокрый песок у воды ----
    arr = L._colors(isl); sand = np.array(L.shade(C['sand'], 0.88), np.float32); litter = np.array(L.mix(C['trunk'], C['grass_dry'], 0.45), np.float32)
    for i, v in enumerate(isl.data.vertices):
        co = v.co
        if co.z > 1.0:
            d = min(math.hypot(co.x - s[0], co.y - s[1]) / s[4] for s in spots)
            t = (1 - L.smooth(1.2, 4.2, d)) * 0.7
            if t > 0: arr[i, :3] = arr[i, :3] * (1 - t) + litter * t
        d = min(_seg(co, p, r) for l in (path, path_hut, path_fire) for p, r in zip(l, l[1:]))
        t = (1 - L.smooth(0.6, 1.8, d)) * 0.85
        if t > 0: arr[i, :3] = arr[i, :3] * (1 - t) + sand * t
        d = math.hypot(co.x - fire_xy[0], co.y - fire_xy[1]); t = (1 - L.smooth(0.5, 1.6, d)) * 0.8            # кострище: зола
        if t > 0: arr[i, :3] = arr[i, :3] * (1 - t) + np.array(C['stone_dark'], np.float32) * t
    L._set_colors(isl, arr)
    dry = L._colors(isl).copy(); L.weather(isl, -0.5, 0.42, dark=0.85, rgb=C['sand_wet']); arr = L._colors(isl)
    for i, v in enumerate(isl.data.vertices):                                  # под косой песок острова сухой: воды там нет
        t = L.smooth(-0.3, 0.2, g_spit(v.co.x, v.co.y) - max(v.co.z, 0.0))
        if t > 0: arr[i, :3] = arr[i, :3] * (1 - t) + dry[i, :3] * t
    L._set_colors(isl, arr)
    # коса: мокрый песок только там, где она сама выходит к воде; где она лежит на пляже острова, песок сухой
    dry = L._colors(spit).copy(); L.weather(spit, -0.5, 0.42, dark=0.85, rgb=C['sand_wet']); arr = L._colors(spit)
    for i, v in enumerate(spit.data.vertices):
        t = L.smooth(-0.6, 0.25, g_isl(v.co.x, v.co.y))
        if t > 0: arr[i, :3] = arr[i, :3] * (1 - t) + dry[i, :3] * t
    L._set_colors(spit, arr)
    parts += [isl, spit]

    for i, (x, y, z, kind, sc, rz) in enumerate(spots): parts.append(trees.pine(kind, (x, y, z - 0.15), sc, rz, seed=100 + i))
    for i, (x, y, z, sc, rz) in enumerate(bushes): parts.append(trees.bush((x, y, z - 0.15), sc, rz, seed=i))
    # пучки сухой травы по верхней кромке пляжа
    for i in range(16):
        a = rnd.random() * 6.283; q = 0.8 + 0.09 * rnd.random(); x = R(a) * q * math.cos(a); y = R(a) * q * math.sin(a)
        if math.hypot(x - jet0[0], y - jet0[1]) < 6 or math.hypot(x - fire_xy[0], y - fire_xy[1]) < 4: continue
        s_ = 0.45 + 0.4 * rnd.random(); parts.append(trees._blob('tuft', (s_ * 1.3, s_ * 1.1, s_ * 0.9), (x, y, ground(x, y) + s_ * 0.15), 200 + i, top=L.mix(C['grass_dry'], C['sand'], 0.25), low=C['grass'], sub=1, rough=0.22))

    # ---- камни: северный берег каменистый, несколько глыб на пляже и на склоне ----
    stones = []
    for i in range(20):
        a = AX + 0.5 + rnd.random() * 2.6 if i < 14 else rnd.random() * 6.283; k = 0.9 + rnd.random() * 0.1; s = 0.7 + rnd.random() * 1.7
        x = R(a) * k * math.cos(a); y = R(a) * k * math.sin(a)
        if math.hypot(x - jet0[0], y - jet0[1]) < 9: continue
        stones.append(L.rock('stone', (s, s * (0.7 + 0.4 * rnd.random()), s * 0.7), (x, y, ground(x, y) - s * 0.15), seed=30 + i, sub=2, flat=0.25, rough=0.3, chunky=0.45, rgb=L.shade(C['stone'], 0.85 + 0.3 * rnd.random()), rz=rnd.random() * 3))
    for i, (u, v, s) in enumerate([(24, 14, 2.6), (-30, 9, 2.0), (8, -19, 1.7), (36, -6, 2.2)]):                   # валуны на склоне
        x, y, _ = at(u, v); stones.append(L.rock('boulder', (s, s * 0.8, s * 0.75), (x, y, ground(x, y) - s * 0.25), seed=70 + i, sub=3, flat=0.2, rough=0.3, chunky=0.5, rz=i * 1.3))
    for o in stones: L.weather(o, top=(1.4, C['moss'], 0.35))
    parts += stones

    # ---- хижина: бревенчатые стены, тёмная крыша, крыльцо, труба, поленница ----
    hz = min(ground(hut_xy[0] + dx, hut_xy[1] + dy) for dx in (-2.8, 0, 2.8) for dy in (-2.4, 0, 2.4)) + 0.3
    hp = [L.tint(L.box('found', (5.5, 4.5, 2.0), (0, 0, -1.7), C['stone']), 0.12, 1.2)]
    for k in range(8):                                                          # венцы сруба: каждый чуть иного тона
        hp.append(L.box('logs', (5.05 + 0.3 * (k % 2), 4.05 + 0.3 * ((k + 1) % 2), 0.31), (0, 0, 0.3 + 0.3 * k + 0.15), L.shade(C['wood'], 0.82 + 0.3 * rnd.random())))
    hp.append(L.tint(L.gable('roof', 5.0, 4.0, 1.7, (0, 0, 2.7), C['roof_dark'], over=0.55, wall_rgb=L.shade(C['wood'], 0.9)), 0.15, 1.6, seed=3))
    hp.append(L.box('ridge', (6.1, 0.24, 0.12), (0, 0, 4.5), L.shade(C['roof_dark'], 0.7)))
    hp.append(L.box('chimney', (0.55, 0.55, 1.9), (1.3, 0.7, 3.0), C['stone_light'], base=True)); hp.append(L.box('chimney_cap', (0.72, 0.72, 0.1), (1.3, 0.7, 4.95), C['stone_dark']))
    hp.append(L.door('door', 0.9, 1.9, (-1.0, -2.2, 0.32), rgb=C['wood_dark'], frame=C['wood_light']))
    hp.append(L.window('win', 0.85, 0.8, (1.2, -2.2, 1.65), frame=C['wood_light']))
    hp.append(L.window('win', 0.8, 0.8, (2.7, 0.2, 1.65), rz=math.pi / 2, frame=C['wood_light']))
    hp.append(L.window('win', 0.8, 0.8, (-2.7, -0.2, 1.65), rz=-math.pi / 2, frame=C['wood_light']))
    hp.append(L.planks('porch', 3.4, 1.3, (-0.4, -2.85, 0.3), plank=0.2, rgb=C['wood_light'], seed=2))
    for x in (-1.9, 1.1): hp.append(L.tube('porch_post', [(x, -3.4, -0.9), (x, -3.4, 2.45)], 0.06, C['wood'], sides=4))
    hp.append(L.box('porch_roof', (3.7, 1.6, 0.08), (-0.4, -2.9, 2.5), L.shade(C['roof_dark'], 0.9), rot=[('X', 0.2)]))
    hp.append(L.box('step', (1.2, 0.4, 0.2), (-1.0, -3.7, 0.1), C['wood']))
    for i in range(7): hp.append(L.cyl('firewood', 0.11, 0.11, 0.9, (3.05, -1.4 + 0.24 * (i % 4) + 0.12 * (i // 4), 0.42 + 0.21 * (i // 4)), L.shade(C['wood_light'], 0.8 + 0.3 * rnd.random()), sides=5, rot=[('Y', math.pi / 2)], base=False))
    hp.append(L.cyl('barrel', 0.36, 0.36, 0.85, (-3.1, -1.5, 0.3), C['wood_dark'], sides=8))
    parts.append(L.move(L.group(hp, 'hut'), (hut_xy[0], hut_xy[1], hz), out_a + math.pi / 2))

    # ---- костровище на пляже: камни кругом, обгорелые поленья, два бревна-скамьи ----
    fx, fy, _ = fire_xy; fz = ground(fx, fy)
    for k in range(9):
        a = k * 0.698; parts.append(L.rock('fire_stone', (0.24, 0.2, 0.17), (fx + 0.8 * math.cos(a), fy + 0.8 * math.sin(a), fz + 0.05), seed=90 + k, sub=1, rough=0.25, rgb=L.shade(C['stone'], 0.75 + 0.3 * rnd.random())))
    for k in range(3):
        a = k * 2.1 + 0.4; parts.append(L.cyl('char', 0.07, 0.06, 1.0, (fx, fy, fz + 0.2), C['tar'], sides=5, rot=[('Y', 1.15), ('Z', a)], base=False))
    for s in (-1, 1):
        b0 = (fx + 2.1 * math.cos(out_a + s * 1.2) - 1.0 * math.sin(out_a + s * 1.2), fy + 2.1 * math.sin(out_a + s * 1.2) + 1.0 * math.cos(out_a + s * 1.2))
        b1 = (fx + 2.1 * math.cos(out_a + s * 1.2) + 1.0 * math.sin(out_a + s * 1.2), fy + 2.1 * math.sin(out_a + s * 1.2) - 1.0 * math.cos(out_a + s * 1.2))
        parts.append(L.tint(L.tube('bench', [(b0[0], b0[1], ground(*b0) + 0.2), (b1[0], b1[1], ground(*b1) + 0.2)], 0.2, C['wood_old'], sides=7), 0.15, 2.0))
    # плавник на пляже
    for i, (r, side, rz, ln) in enumerate([(44.5, 15.0, 0.3, 3.2), (45.0, -17.0, 1.9, 2.4)]):
        x, y, _ = along(r, side); c = math.cos(rz) * ln / 2; s_ = math.sin(rz) * ln / 2
        parts.append(L.tube('drift', [(x - c, y - s_, ground(x - c, y - s_) + 0.1), (x + c, y + s_, ground(x + c, y + s_) + 0.14)], [0.13, 0.08], C['canvas'], sides=5))

    # ---- мостки на сваях, лодка у мостков и лодка на песке ----
    jl = 16.0; jp = [L.planks('deck', jl, 1.8, (jl / 2, 0, 1.05), plank=0.24, rgb=C['wood_old'], seed=6)]
    for y in (-0.72, 0.72): jp.append(L.box('stringer', (jl, 0.14, 0.2), (jl / 2, y, 0.89), C['wood_dark']))
    for k in range(6):
        x = 1.2 + k * 2.85; tall = k in (3, 5)
        for y in (-0.86, 0.86):
            jp.append(L.tint(L.cyl('pile', 0.12, 0.11, 4.3 + (0.75 if tall else 0.0), (x, y, -2.9), C['wood_dark'], sides=6), 0.15, 1.5, seed=k))
        jp.append(L.box('cross', (0.12, 1.75, 0.16), (x, 0, 0.72), C['wood_dark']))
        if k >= 2: jp.append(L.box('brace', (0.07, 2.0, 0.1), (x + 0.1, 0, 0.1), C['wood_dark'], rot=[('X', 0.72)]))
    jp.append(L.tube('coil', [(14.6 + 0.3 * math.cos(a * 0.9), 0.45 + 0.3 * math.sin(a * 0.9), 1.09 + 0.012 * a) for a in range(15)], 0.035, C['rope'], sides=4))
    jp.append(L.box('crate', (0.7, 0.55, 0.45), (11.2, -0.5, 1.28), C['wood_light'], rz=0.3))
    boat = L.hull('boat', 3.9, 1.45, 0.62, C['green'], (12.6, -1.75, 0.0), draft=0.2, inner=C['wood_light'], bottom=C['tar'], stations=9, ribs=5)
    jp.append(boat)
    for x in (11.9, 13.1): jp.append(L.box('thwart', (0.26, 1.2, 0.04), (x, -1.75, 0.3), C['wood']))
    for y in (-2.05, -1.5): jp.append(L.tube('oar', [(11.2, y, 0.34), (13.9, y + 0.1, 0.4)], [0.035, 0.025], C['wood_light'], sides=4))
    jp.append(L.tube('painter', [(14.4, -1.75, 0.4), (14.9, -1.3, 0.75), (15.45, -0.86, 1.5)], 0.02, C['rope'], sides=3))
    parts.append(L.weather(L.move(L.group(jp, 'jetty'), (jet0[0], jet0[1], 0.0), out_a), -0.4, 0.9))
    bx, by, _ = along(43.2, -13.5); bz = ground(bx, by)
    b2 = [L.hull('boat2', 3.6, 1.4, 0.6, C['red'], (0, 0, 0.2), draft=0.2, inner=C['wood_light'], bottom=C['white'], stations=9, ribs=5, heel=0.3)]
    b2.append(L.box('thwart', (0.26, 1.1, 0.04), (0.3, 0, 0.5), C['wood'], rot=[('X', 0.3)]))
    parts.append(L.move(L.group(b2, 'boat2'), (bx, by, bz), out_a + 0.5))

    node = L.group(parts, 'island')
    L.finish(node, wet=False, ao_radius=5.0)
    m0 = at(-17, 0); m1 = at(17, 0); s0 = at(-56, -4); s1 = at(-70, -6.5); j0 = along(44.0); j1 = along(57.5, -0.6)
    solids = [(m0[0], m0[1], m1[0], m1[1], 45.5), (s0[0], s0[1], s1[0], s1[1], 8.0), (j0[0], j0[1], j1[0], j1[1], 4.0)]
    fj = along(72.0, -14.0, 2.6); views = [((fj[0], fj[1], 2.6), (jet0[0], jet0[1], 3.0), 35), ((hut_xy[0] + 16 * math.cos(out_a) + 9, hut_xy[1] + 16 * math.sin(out_a) - 6, 4.0), (hut_xy[0], hut_xy[1], hz + 1.5), 32),
                                              ((0, -150, 7), (0, 0, 5), 50), ((10, 5, 140), (0, 0, 0), 50)]
    return {'nodes': {'island': node}, 'solids': {'island': solids}, 'views': {'island': views}}

def _seg(p, a, b):
    ab = (b - a).to_2d(); ap = (p - a).to_2d(); t = L.clamp(ap.dot(ab) / max(1e-9, ab.length_squared)); return (ap - ab * t).length
