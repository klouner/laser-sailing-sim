"""Маяк: скалистый островок, башня с красными и белыми поясами, галерея с фонарём, дом смотрителя, причальная стенка.

Начало координат — середина островка. Островок вытянут с юго-запада на северо-восток, второй камень лежит к востоку.
Высота башни от воды около 34 м: её видно со всей акватории.
"""
import math, random
import numpy as np
from mathutils import Vector
import places_lib as L
from places_lib import C

AX = 0.6                                 # поворот большой оси островка от востока к северу, радианы

def build():
    rnd = random.Random(7); parts = []
    ca, sa = math.cos(AX), math.sin(AX)
    def at(u, v, z=0.0): return (u * ca - v * sa, u * sa + v * ca, z)          # оси островка -> оси узла

    # ---- островок: плато с травой, обрыв к воде, камни вокруг ----
    def R(a):
        b = a - AX; return 33.0 * 22.5 / math.hypot(22.5 * math.cos(b), 33.0 * math.sin(b))
    isl = L.islet('islet', R, 4.6, seed=3, rings=20, sides=72, plateau=0.5, cliff=0.55, rough=0.14, top_noise=0.4, terrace=0.6, crag=0.7, rgb_rock=C['stone'], rgb_top=C['grass'])
    ground = L.Ground(isl, 0.0)
    # тропинка от причальной стенки к дому и башне: песок по траве
    path = [Vector(at(17, -15)), Vector(at(9, -8)), Vector(at(2, -3)), Vector(at(-9, -2))]
    arr = L._colors(isl); sand = np.array(L.shade(C['sand'], 0.85), np.float32)
    for i, v in enumerate(isl.data.vertices):
        d = min(_seg(v.co, a, b) for a, b in zip(path, path[1:]))
        t = (1 - L.smooth(0.7, 1.9, d)) * L.clamp(v.normal.z * 1.4 - 0.5)
        if t > 0: arr[i, :3] = arr[i, :3] * (1 - t) + sand * t
    L._set_colors(isl, arr)
    parts.append(isl)
    for k, (dx, dy, sx, sy, sz, zz) in enumerate([(0, 0, 11, 8, 4.2, -0.9), (-7, 3, 8, 6.5, 3.0, -0.9), (7, -3, 7.5, 6, 3.4, -1.0), (2, 5, 6, 5, 2.4, -0.9), (-3, -5, 6.5, 4.5, 2.2, -0.8)]):
        parts.append(L.rock('rock2', (sx, sy, sz), (30 + dx, -10 + dy, zz), seed=5 + k, sub=3, flat=0.3, rough=0.34, chunky=0.5, rz=0.3 + k))                # второй камень: гряда из нескольких глыб
    for k in range(9):                                                     # выходы скалы на обрыве островка
        a = 0.4 + k * 0.7 + rnd.random() * 0.3; q = 0.68 + rnd.random() * 0.2; s = 2.2 + rnd.random() * 2.2; x = R(a) * q * math.cos(a); y = R(a) * q * math.sin(a)
        parts.append(L.rock('crag', (s, s * 0.8, s * 0.75), (x, y, ground(x, y) - s * 0.15), seed=40 + k, sub=2, flat=0.2, rough=0.34, chunky=0.55, rz=a))
    for i in range(16):                                                     # валуны у кромки воды
        a = rnd.random() * 6.283; k = 0.96 + rnd.random() * 0.12; s = 0.9 + rnd.random() * 1.9
        parts.append(L.rock('boulder', (s, s * (0.7 + rnd.random() * 0.4), s * 0.7), (R(a) * k * math.cos(a), R(a) * k * math.sin(a), -0.25 + rnd.random() * 0.3), seed=20 + i, sub=2, flat=0.25, rough=0.3, rgb=L.shade(C['stone'], 0.8 + rnd.random() * 0.3)))
    for i in range(5):
        a = rnd.random() * 6.283; r = 12 + rnd.random() * 4
        parts.append(L.rock('boulder', (1.6, 1.3, 1.1), (30 + r * math.cos(a), -10 + r * 0.7 * math.sin(a), -0.3), seed=60 + i, sub=2, flat=0.25, rgb=L.shade(C['stone'], 0.85)))

    # ---- башня ----
    tx, ty, _ = at(6, 1); g = ground(tx, ty); z0 = g - 0.3
    def T(x, y, z): return (tx + x, ty + y, z0 + z)
    oct8 = [(4.5 * math.cos(math.pi / 8 + k * math.pi / 4), 4.5 * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)]
    parts.append(L.tint(L.prism('plinth', oct8, -2.2, 1.3, C['stone_light'], loc=(tx, ty, z0)), 0.1, 0.8))
    parts.append(L.prism('plinth_top', [(x * 0.94, y * 0.94) for x, y in oct8], 1.3, 1.5, C['white'], loc=(tx, ty, z0)))
    H = 21.0; zb = 1.5
    rad = lambda z: 2.45 + 1.2 * (1 - L.clamp((z - zb) / H)) ** 1.6
    nb = 5
    for k in range(nb):                                                     # пояса: каждый своей деталью, чтобы граница цвета была резкой
        za = zb + H * k / nb; zc = zb + H * (k + 1) / nb
        prof = [(rad(za + (zc - za) * i / 4), za + (zc - za) * i / 4) for i in range(5)]
        parts.append(L.tint(L.lathe('shaft', prof, (tx, ty, z0), C['red'] if k % 2 == 0 else C['white'], sides=24, sharp=60), 0.05, 0.9, seed=k))
    zt = zb + H
    parts.append(L.lathe('corbel', [(2.45, zt - 0.5), (2.62, zt - 0.2), (3.25, zt + 0.35), (3.5, zt + 0.45), (3.5, zt + 0.63), (0, zt + 0.63)], (tx, ty, z0), C['white'], sides=24))
    zg = zt + 0.63
    ring = [T(3.3 * math.cos(k * math.pi / 8), 3.3 * math.sin(k * math.pi / 8), zg) for k in range(17)]
    parts.append(L.railing('gallery_rail', ring, h=1.05, post=0.035, rail=0.028, rgb=C['iron'], rails=3, step=1.4))
    parts.append(L.lathe('drum', [(1.95, zg), (1.95, zg + 0.85), (2.05, zg + 0.9), (2.05, zg + 1.0)], (tx, ty, z0), C['white'], sides=16))
    zl = zg + 1.0
    parts.append(L.cyl('lamp', 1.8, 1.8, 2.5, T(0, 0, zl), C['glass'], L.GLOW_LAMP, sides=16, caps=False))        # стекло фонаря: вспыхивает раз в пять секунд
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8; parts.append(L.tube('mullion', [T(1.84 * math.cos(a), 1.84 * math.sin(a), zl), T(1.84 * math.cos(a), 1.84 * math.sin(a), zl + 2.5)], 0.055, C['black'], sides=4))
    parts.append(L.tube('lamp_ring', [T(1.84 * math.cos(k * math.pi / 8), 1.84 * math.sin(k * math.pi / 8), zl + 1.25) for k in range(17)], 0.04, C['black'], sides=4, caps=False))
    zr = zl + 2.5
    parts.append(L.lathe('roof', [(2.2, zr), (2.2, zr + 0.14), (2.0, zr + 0.3), (1.45, zr + 1.2), (0.7, zr + 1.95), (0.26, zr + 2.3), (0.26, zr + 2.6), (0, zr + 2.6)], (tx, ty, z0), C['red'], sides=16))
    parts.append(L.sphere('ball', 0.3, T(0, 0, zr + 2.8), C['brass'], sub=1)); parts.append(L.tube('rod', [T(0, 0, zr + 3.0), T(0, 0, zr + 4.3)], 0.03, C['iron'], sides=4))
    # дверь к дому, окна по винтовой лестнице
    da = AX + math.pi
    parts.append(L.door('door', 1.15, 2.1, T((rad(zb) + 0.06) * math.cos(da), (rad(zb) + 0.06) * math.sin(da), zb), rz=da + math.pi / 2, frame=C['stone_light']))
    for k in range(3): parts.append(L.box('step', (1.9 + 0.5 * k, 0.5, 0.25), T((4.25 + 0.42 * k) * math.cos(da), (4.25 + 0.42 * k) * math.sin(da), 1.5 - 0.25 * (k + 1) + 0.12), C['stone_light'], rz=da + math.pi / 2))
    for k, (zw, aw) in enumerate([(6.5, da + 1.9), (11.5, da - 1.3), (16.5, da + 0.5), (19.5, da + 2.9)]):
        r = rad(zw) + 0.03; parts.append(L.window('win', 0.55, 0.95, T(r * math.cos(aw), r * math.sin(aw), zw), rz=aw + math.pi / 2, frame=C['stone_light'], bars=False, depth=0.16))

    # ---- дом смотрителя: белёные стены, черепичная крыша, труба, пристройка ----
    hx, hy, _ = at(-9, 3.5); hg = min(ground(hx + dx, hy + dy) for dx in (-5, 0, 5) for dy in (-3.5, 0, 3.5)); hz = hg + 0.25
    hp = []
    hp.append(L.tint(L.box('found', (9.6, 6.6, 1.8), (0, 0, -1.3), C['stone_light']), 0.1, 0.9))
    hp.append(L.tint(L.box('walls', (9.0, 6.0, 3.1), (0, 0, 0), C['white'], base=True), 0.05, 0.6))
    hp.append(L.tint(L.gable('roof', 9.0, 6.0, 2.3, (0, 0, 3.1), C['roof'], over=0.45, wall_rgb=C['white']), 0.12, 1.4, seed=2))
    hp.append(L.box('ridge', (9.9, 0.3, 0.16), (0, 0, 5.55), L.shade(C['roof'], 0.75)))
    hp.append(L.box('chimney', (0.8, 0.8, 2.3), (2.6, 0.7, 3.9), C['stone_light'], base=True)); hp.append(L.box('chimney_cap', (1.0, 1.0, 0.14), (2.6, 0.7, 6.25), C['stone_dark']))
    hp.append(L.door('hdoor', 1.0, 2.05, (1.2, -3.02, 0.05), rgb=C['green']))
    hp.append(L.box('hstep', (1.8, 0.9, 0.2), (1.2, -3.5, 0.0), C['stone_light']))
    hp.append(L.gable('porch', 1.9, 1.3, 0.5, (1.2, -3.55, 2.3), L.shade(C['roof'], 0.9), rz=math.pi / 2, over=0.12, thick=0.08))
    for x in (-1.6, 1.6): hp.append(L.tube('porch_post', [(1.2 + x * 0.5, -4.1, 0.1), (1.2 + x * 0.5, -4.1, 2.25)], 0.05, C['white'], sides=4))
    for x in (-2.8, -0.9, 3.2): hp.append(L.window('hwin', 0.95, 1.15, (x, -3.02, 1.65)))
    for x in (-2.6, 0.4, 3.0): hp.append(L.window('hwin', 0.95, 1.15, (x, 3.02, 1.65), rz=math.pi))
    hp.append(L.window('hwin', 0.8, 0.9, (-4.52, 0, 3.75), rz=-math.pi / 2)); hp.append(L.window('hwin', 0.8, 0.9, (4.52, 0, 3.75), rz=math.pi / 2))
    hp.append(L.tint(L.box('shed', (3.6, 2.6, 2.3), (-2.4, 4.2, 0), C['wood'], base=True), 0.12, 1.5)); hp.append(L.box('shed_roof', (4.0, 3.1, 0.14), (-2.4, 4.35, 2.35), C['roof_dark'], rot=[('X', -0.2)]))
    hp.append(L.door('shed_door', 0.9, 1.8, (-2.4, 5.52, 0.05), rz=math.pi, rgb=C['wood_dark'], frame=C['wood_dark']))
    parts.append(L.move(L.group(hp, 'house'), (hx, hy, hz), AX))
    # двор: каменная ограда с проходом, флагшток, бочка для воды, поленница
    wall = []
    for (u0, v0), (u1, v1) in [((-16, -4), (-16, 9.5)), ((-16, 9.5), (-1, 9.5)), ((-16, -4), (-4, -4))]:
        n = int(math.hypot(u1 - u0, v1 - v0) / 1.3)
        for i in range(n):
            t = (i + 0.5) / n; u = u0 + (u1 - u0) * t; v = v0 + (v1 - v0) * t; x, y, _ = at(u, v); zz = ground(x, y)
            wall.append(L.box('fence', (1.34, 0.5, 1.5 + rnd.random() * 0.14), (x, y, zz - 0.6), L.shade(C['stone_light'], 0.8 + rnd.random() * 0.25), rz=AX + math.atan2(v1 - v0, u1 - u0), base=True))
    parts.append(L.group(wall, 'fence'))
    fx, fy, _ = at(-1.5, -6.5); fz = ground(fx, fy)
    parts.append(L.tube('flagpole', [(fx, fy, fz - 0.3), (fx, fy, fz + 9)], [0.09, 0.05], C['white'], sides=6)); parts.append(L.sphere('flag_ball', 0.12, (fx, fy, fz + 9.1), C['brass'], sub=1))
    flag = L.mesh('flag', [(fx, fy, fz + 8.8), (fx, fy, fz + 7.5), (fx + 1.0, fy + 0.1, fz + 7.45), (fx + 1.9, fy - 0.12, fz + 7.6), (fx + 1.9, fy - 0.12, fz + 8.85), (fx + 1.0, fy + 0.1, fz + 8.75)], [(0, 1, 2, 5), (5, 2, 3, 4)], C['red'], fix_normals=False)
    parts.append(flag)
    bx, by, _ = at(-14, 7); parts.append(L.cyl('barrel', 0.55, 0.55, 1.2, (bx, by, ground(bx, by) - 0.1), C['wood_dark'], sides=10))
    for i in range(6):
        wx, wy, _ = at(-11.5 + i * 0.36, 8.6); parts.append(L.cyl('log', 0.16, 0.16, 1.1, (wx, wy, ground(wx, wy) + 0.16 + (i % 2) * 0.3), L.shade(C['wood_light'], 0.8 + 0.3 * rnd.random()), sides=6, rot=[('X', math.pi / 2)], rz=AX, base=False))

    # ---- причальная стенка на юго-восточной стороне, ступени к тропинке, лодка ----
    jx, jy, _ = at(20.5, -19.5); jr = AX - 0.75
    jp = [L.tint(L.box('quay', (13.0, 3.4, 4.0), (0, 0, -2.6), C['concrete']), 0.1, 0.7)]
    for i in range(4): jp.append(L.box('qstep', (2.2, 1.1, 0.4), (-6.3 - i * 0.9, 0.4, 1.4 + i * 0.42 - 0.2), C['concrete']))
    for x in (-3.5, 0.5, 4.5): jp.append(L.cyl('bollard', 0.16, 0.2, 0.5, (x, -1.2, 1.4), C['iron'], sides=8)); jp.append(L.cyl('bollard_cap', 0.26, 0.26, 0.08, (x, -1.2, 1.9), C['iron'], sides=8))
    jp.append(L.tube('ladder', [(5.9, -1.75, -1.2), (5.9, -1.75, 1.55)], 0.03, C['rust'], sides=4)); jp.append(L.tube('ladder', [(5.4, -1.75, -1.2), (5.4, -1.75, 1.55)], 0.03, C['rust'], sides=4))
    for k in range(6): jp.append(L.tube('rung', [(5.4, -1.75, -0.9 + k * 0.42), (5.9, -1.75, -0.9 + k * 0.42)], 0.02, C['rust'], sides=4))
    boat = L.hull('dinghy', 4.2, 1.6, 0.75, C['white'], (1.5, -3.0, 0.0), draft=0.22, inner=C['wood_light'], bottom=C['blue'], stations=9, ribs=5)
    jp.append(boat)
    for x in (0.6, 1.9): jp.append(L.box('thwart', (0.28, 1.36, 0.04), (x, -3.0, 0.38), C['wood']))
    jp.append(L.tube('painter', [(3.55, -3.0, 0.62), (4.1, -2.2, 0.9), (4.5, -1.3, 1.75)], 0.02, C['rope'], sides=4))
    parts.append(L.move(L.group(jp, 'quay'), (jx, jy, 0.0), jr))

    node = L.group(parts, 'lighthouse')
    L.finish(node, ao_radius=5.0)
    # что твёрдое у воды: островок вдоль большой оси, второй камень, причальная стенка
    a0 = at(-13, 0); a1 = at(13, 0); q0 = at(15.5, -15.5); q1 = at(27, -23)
    solids = [(a0[0], a0[1], a1[0], a1[1], 25.5), (30, -10, 30, -10, 17.5), (q0[0], q0[1], q1[0], q1[1], 5.5)]
    views = [((tx - 26, ty - 34, 9), (tx - 3, ty, 7), 45), ((tx + 9, ty - 10, 24), (tx, ty, 26), 35), ((jx + 16, jy - 14, 3.0), (jx - 6, jy + 6, 3.5), 40)]
    return {'nodes': {'lighthouse': node}, 'solids': {'lighthouse': solids}, 'views': {'lighthouse': views}}

def _seg(p, a, b):
    ab = (b - a).to_2d(); ap = (p - a).to_2d(); t = L.clamp(ap.dot(ab) / max(1e-9, ab.length_squared)); return (ap - ab * t).length
