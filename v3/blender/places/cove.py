"""Тихая бухта: лодочный сарай со слипом, мостки, яхта на якоре и вёсельная лодка на берегу.

Четыре узла, каждый вокруг своего начала координат:
  cove_boathouse — начало на урезе воды, +x в море; берег плоский, поэтому сарай стоит на каменном цоколе и сваях;
  cove_jetty     — начало на урезе воды, +x в море, настил на высоте 1.1 м;
  cove_yacht     — начало на миделе на ватерлинии, нос по +x; узел качает игра;
  rowboat        — начало в середине, низ киля на z = 0, нос по +x; лежит на берегу с креном.
"""
import math, random
import numpy as np
from mathutils import Vector
import places_lib as L
from places_lib import C

def _lift(o, z=0.0):
    """Поставить объект низом на высоту z."""
    lo = min(v.co.z for v in o.data.vertices); return L.move(o, (0, 0, z - lo))

def _net(name, p0, p1, drop, rgb, n=7, sag=0.25):
    """Сеть, развешанная между двумя точками: полотнище с провисом, цвет рябит."""
    a = Vector(p0); b = Vector(p1); V = []; F = []
    for i in range(n + 1):
        t = i / n; top = a.lerp(b, t); top.z -= sag * 4 * t * (1 - t)
        for k in range(3): V.append((top.x, top.y + 0.05 * math.sin(i * 2.1 + k), top.z - drop * k / 2 * (0.85 + 0.15 * math.sin(i * 1.7))))
    for i in range(n):
        for k in range(2): F.append((i * 3 + k, i * 3 + k + 1, (i + 1) * 3 + k + 1, (i + 1) * 3 + k))
    o = L.mesh(name, V, F, rgb, fix_normals=False, sharp=60)
    return L.tint(o, 0.35, 3.0)

# ------------------------------------------------------------------ лодочный сарай
def boathouse():
    rnd = random.Random(21); p = []
    X0, X1, W, FZ, WH = -12.0, 3.0, 7.4, 1.15, 3.1                          # задняя и передняя стены, ширина, пол, высота стен
    LEN = X1 - X0; xc = (X0 + X1) / 2
    # цоколь из камня под береговой частью, сваи под морской
    p.append(L.tint(L.box('plinth', (9.6, W + 0.5, FZ + 2.3), (X0 + 4.8, 0, -2.3), L.mix(C['stone'], C['stone_light'], 0.4), base=True), 0.16, 0.9, seed=1))
    for x in (-1.7, 0.6, 2.8):
        for y in (-W / 2 + 0.2, 0, W / 2 - 0.2): p.append(L.cyl('pile', 0.19, 0.17, FZ + 2.5, (x, y, -2.5), L.shade(C['wood_dark'], 0.9 + 0.3 * rnd.random()), sides=7))
    for y in (-W / 2 + 0.2, W / 2 - 0.2): p.append(L.box('beam', (6.0, 0.24, 0.26), (0.3, y, FZ - 0.4), C['wood_dark']))
    for x in (-1.7, 0.6, 2.8): p.append(L.tube('brace', [(x, -W / 2 + 0.2, FZ - 0.5), (x, W / 2 - 0.2, -0.3)], 0.07, C['wood_dark'], sides=4))
    p.append(L.planks('floor', LEN + 0.4, W + 0.3, (xc, 0, FZ), plank=0.42, rgb=C['wood_old'], seed=2))
    # стены: доска с нащельником, цвет выгоревшего дерева
    WALL = L.mix(C['wood'], C['red'], 0.42)                                 # сурик по дереву
    def wall(x0, y0, x1, y1, z0, z1, seed):
        dx, dy = x1 - x0, y1 - y0; ln = math.hypot(dx, dy); rz = math.atan2(dy, dx); out = []
        out.append(L.tint(L.box('wall', (ln, 0.14, z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2, z0), WALL, rz=rz, base=True), 0.16, 1.3, seed=seed))
        n = max(2, int(ln / 0.62))
        for i in range(n + 1):
            t = i / n; out.append(L.box('batten', (0.07, 0.2, z1 - z0), (x0 + dx * t, y0 + dy * t, z0), L.shade(WALL, 0.72 + 0.22 * rnd.random()), rz=rz, base=True))
        return out
    zt = FZ + WH
    p += wall(X0, -W / 2, X1, -W / 2, FZ, zt, 3); p += wall(X0, W / 2, X1, W / 2, FZ, zt, 4); p += wall(X0, -W / 2, X0, W / 2, FZ, zt, 5)
    DW = 4.4                                                               # проём ворот к воде
    p += wall(X1, -W / 2, X1, -DW / 2, FZ, zt, 6); p += wall(X1, DW / 2, X1, W / 2, FZ, zt, 7)
    # нутро сарая тёмное: глухая задняя часть, потолок и обшивка стен изнутри; лодка у ворот остаётся на виду
    p.append(L.box('dark', (6.6, W - 0.3, WH - 0.05), (X0 + 3.45, 0, FZ + 0.03), C['black'], base=True))
    p.append(L.box('dark_ceil', (LEN - 0.3, W - 0.3, 0.06), (xc, 0, zt - 0.08), C['black']))
    for s_ in (-1, 1): p.append(L.box('dark_side', (LEN - 0.3, 0.05, WH - 0.1), (xc, s_ * (W / 2 - 0.12), FZ + 0.03), L.shade(C['wood_dark'], 0.55), base=True))
    for s in (-1, 1):                                                       # створки распахнуты наружу
        leaf = [L.tint(L.box('leaf', (DW / 2, 0.1, WH - 0.15), (DW / 4, 0, 0), WALL, base=True), 0.15, 1.5, seed=8)]
        for z in (0.5, WH - 0.7): leaf.append(L.box('leaf_bar', (DW / 2, 0.14, 0.14), (DW / 4, 0, z), C['wood_dark']))
        leaf.append(L.tube('leaf_diag', [(0.05, 0.06, 0.5), (DW / 2 - 0.05, 0.06, WH - 0.7)], 0.05, C['wood_dark'], sides=4))
        p.append(L.move(L.group(leaf, 'leaf'), (X1 + 0.06, s * DW / 2, FZ + 0.02), s * math.radians(72)))
    p.append(L.box('lintel', (0.3, DW + 0.5, 0.3), (X1, 0, zt - 0.3), C['wood_dark'], base=True))
    # крыша: дранка, конёк, фронтоны
    p.append(L.tint(L.gable('roof', LEN + 0.2, W, 2.5, (xc, 0, zt), C['roof_dark'], over=0.55, wall_rgb=WALL), 0.2, 1.6, seed=9))
    p.append(L.box('ridge', (LEN + 1.4, 0.28, 0.14), (xc, 0, zt + 2.66), L.shade(C['roof_dark'], 0.7)))
    for i in range(7):                                                      # заплаты на крыше
        x = X0 + 1 + rnd.random() * (LEN - 2); s = rnd.choice((-1, 1)); y = s * (0.6 + rnd.random() * 2.6); zz = zt + 2.5 * (1 - abs(y) / (W / 2)) + 0.2
        p.append(L.box('patch', (0.9 + rnd.random(), 0.7 + rnd.random() * 0.5, 0.05), (x, y, zz), L.shade(C['roof_dark'], 0.78 + 0.3 * rnd.random()), rot=[('X', -s * math.atan2(2.5, W / 2))]))
    p.append(L.cyl('stovepipe', 0.14, 0.14, 1.5, (X0 + 2.5, 1.6, zt + 1.3), C['iron'], sides=7)); p.append(L.cyl('stovecap', 0.26, 0.05, 0.18, (X0 + 2.5, 1.6, zt + 2.8), C['iron'], sides=7))
    p.append(L.box('gable_hatch', (0.1, 1.0, 1.0), (X1 + 0.04, 0, zt + 0.5), C['wood_dark'], base=True))
    p.append(L.tube('hoist', [(X1 - 0.2, 0, zt + 2.0), (X1 + 1.5, 0, zt + 2.0)], 0.07, C['wood_dark'], sides=4)); p.append(L.tube('hoist_rope', [(X1 + 1.4, 0, zt + 1.95), (X1 + 1.4, 0, zt + 0.4)], 0.02, C['rope'], sides=4))
    # окна и дверь на южной стене, фонарь у ворот
    for x in (-9.0, -5.5): p.append(L.window('win', 0.9, 0.9, (x, -W / 2 - 0.08, FZ + 1.7), frame=C['white'], depth=0.1))
    p.append(L.window('win', 0.9, 0.9, (-7.0, W / 2 + 0.08, FZ + 1.7), rz=math.pi, frame=C['white'], depth=0.1))
    p.append(L.door('side_door', 0.95, 2.0, (-2.6, -W / 2 - 0.08, FZ + 0.02), rgb=C['wood_dark'], frame=C['white']))
    p.append(L.box('lamp', (0.2, 0.2, 0.3), (X1 + 0.25, -DW / 2 - 0.5, zt - 0.5), C['glass'], L.GLOW_WINDOW)); p.append(L.box('lamp_cap', (0.3, 0.3, 0.06), (X1 + 0.25, -DW / 2 - 0.5, zt - 0.32), C['iron']))
    # боковой настил вдоль южной стены, лестница с берега
    p.append(L.planks('side_deck', LEN + 1.0, 1.5, (xc + 0.5, -W / 2 - 0.85, FZ), plank=0.5, rgb=C['wood_old'], seed=10))
    for x in (X0 + 0.4, -7, -3.5, 0.2, 3.4): p.append(L.cyl('deck_post', 0.1, 0.1, FZ + 2.3 + 0.95, (x, -W / 2 - 1.55, -2.3), C['wood_dark'], sides=6))
    p.append(L.tube('deck_rail', [(X0 + 0.4, -W / 2 - 1.55, FZ + 0.9), (3.4, -W / 2 - 1.55, FZ + 0.9)], 0.05, C['wood'], sides=4))
    for k in range(4): p.append(L.box('stair', (0.34, 1.4, 0.1), (X0 - 0.3 - 0.34 * k, -W / 2 - 0.85, FZ - 0.26 * (k + 1)), C['wood_old']))
    p.append(_net('net', (-6.6, -W / 2 - 1.6, FZ + 0.95), (-0.2, -W / 2 - 1.6, FZ + 0.95), 1.0, L.mix(C['rope'], C['green'], 0.35)))
    # лодка внутри на тележке, слип с рельсами в воду
    boat = L.hull('boat_in', 5.2, 1.8, 0.85, C['white'], (-1.6, 0, FZ + 0.55), draft=0.3, inner=C['wood_light'], bottom=C['red'], stations=9, ribs=5)
    p.append(boat)
    for x in (-3.0, -0.4): p.append(L.box('cradle', (0.18, 1.5, 0.3), (x, 0, FZ + 0.18), C['wood_dark']))
    x_a, z_a, x_b, z_b = 2.6, FZ, 8.6, -1.9; sl = math.hypot(x_b - x_a, z_b - z_a); an = math.atan2(z_a - z_b, x_b - x_a)
    for s in (-0.8, 0.8): p.append(L.tube('rail', [(x_a, s, z_a + 0.06), (x_b, s, z_b + 0.06)], 0.07, C['rust'], sides=4))
    for k in range(9):
        t = k / 8; x = L.lerp(x_a, x_b, t); z = L.lerp(z_a, z_b, t); p.append(L.box('sleeper', (0.22, 2.3, 0.14), (x, 0, z - 0.06), L.shade(C['wood_dark'], 0.9 + 0.3 * rnd.random()), rot=[('Y', an)]))
    for k in (2, 4, 6):
        t = k / 8; x = L.lerp(x_a, x_b, t); z = L.lerp(z_a, z_b, t)
        for s in (-1.0, 1.0): p.append(L.cyl('slip_pile', 0.13, 0.12, z + 2.6, (x, s, -2.6), C['wood_dark'], sides=6))
    # утварь на берегу у северной стены: бочки, ящики, вешала с сетью, якорь
    for i, (x, y) in enumerate([(-10.6, W / 2 + 1.1), (-9.7, W / 2 + 1.5), (-10.2, W / 2 + 2.2)]):
        p.append(L.tint(L.cyl('barrel', 0.36, 0.36, 0.95, (x, y, 0.25), C['wood'], sides=9), 0.15, 3.0, seed=i)); p.append(L.cyl('hoop', 0.375, 0.375, 0.06, (x, y, 0.5), C['iron'], sides=9, caps=False)); p.append(L.cyl('hoop', 0.375, 0.375, 0.06, (x, y, 0.95), C['iron'], sides=9, caps=False))
    for i, (x, y, s) in enumerate([(-7.6, W / 2 + 1.0, 0.8), (-6.7, W / 2 + 1.2, 0.6), (-7.3, W / 2 + 1.05, 0.5)]):
        p.append(L.box('crate', (s, s, s * 0.7), (x, y, 0.3 + (0.56 if i == 2 else 0)), L.shade(C['wood_light'], 0.8 + 0.2 * i), rz=0.3 * i, base=True))
    for x in (-5.0, -1.4): p.append(L.tube('rack_post', [(x, W / 2 + 2.6, -0.5), (x, W / 2 + 2.6, 2.4)], 0.07, C['wood'], sides=5))
    p.append(L.tube('rack_pole', [(-5.3, W / 2 + 2.6, 2.3), (-1.1, W / 2 + 2.6, 2.3)], 0.05, C['wood_light'], sides=5))
    p.append(_net('net2', (-5.0, W / 2 + 2.6, 2.28), (-1.4, W / 2 + 2.6, 2.28), 1.5, L.mix(C['rope'], C['blue'], 0.3), sag=0.08))
    for k in range(5): p.append(L.sphere('float', 0.12, (-4.6 + k * 0.75, W / 2 + 2.62, 1.0 + 0.1 * math.sin(k * 2.0)), C['red'] if k % 2 else C['yellow'], sub=1))
    p.append(L.tube('anchor_shank', [(-3.6, W / 2 + 0.25, 0.3), (-3.75, W / 2 + 0.12, 1.75)], 0.045, C['rust'], sides=4))
    p.append(L.tube('anchor_arms', [(-4.15, W / 2 + 0.4, 0.75), (-3.6, W / 2 + 0.25, 0.3), (-3.05, W / 2 + 0.4, 0.75)], 0.05, C['rust'], sides=4))
    p.append(L.tube('anchor_stock', [(-4.15, W / 2 + 0.12, 1.6), (-3.35, W / 2 + 0.12, 1.6)], 0.035, C['rust'], sides=4))
    node = L.group(p, 'cove_boathouse'); L.finish(node, ao_radius=4.0)
    solids = [(-10.8, 0, 0.6, 0, 5.9), (0.6, 0, 8.8, 0, 2.6)]
    views = [((17, -15, 4.5), (-3, 0, 2.5), 35), ((13, 3, 2.0), (0, 0, 2.2), 30), ((-6, 20, 7), (-5, 2, 2), 40)]
    return node, solids, views

# ------------------------------------------------------------------ мостки
def jetty():
    rnd = random.Random(31); p = []; X0, X1, W, Z = -4.0, 32.0, 2.4, 1.1
    p.append(L.planks('deck', X1 - X0, W, ((X0 + X1) / 2, 0, Z), plank=0.5, gap=0.03, thick=0.07, rgb=C['wood_old'], seed=3))
    for y in (-W / 2 + 0.25, W / 2 - 0.25): p.append(L.box('stringer', (X1 - X0 - 0.2, 0.16, 0.22), ((X0 + X1) / 2, y, Z - 0.19), C['wood_dark']))
    xs = [0.5 + 3.9 * k for k in range(9)]
    for i, x in enumerate(xs):
        for s in (-1, 1):
            top = Z + (0.75 if (i % 3 == 2 or i == len(xs) - 1) else 0.12)
            p.append(L.cyl('pile', 0.16, 0.14, top + 2.6, (x, s * (W / 2 + 0.02), -2.6), L.shade(C['wood_dark'], 0.85 + 0.35 * rnd.random()), sides=7, rot=[('X', s * 0.03 * rnd.random())]))
            if top > Z + 0.5: p.append(L.cyl('pile_cap', 0.2, 0.2, 0.06, (x, s * (W / 2 + 0.02), top), C['iron'], sides=7))
        p.append(L.box('cross', (0.16, W + 0.2, 0.18), (x, 0, Z - 0.39), C['wood_dark']))
        if i % 2 == 0: p.append(L.tube('brace', [(x, -W / 2, Z - 0.4), (x, W / 2, -0.7)], 0.05, C['wood_dark'], sides=4))
    for x in (X0 + 0.3, -1.5): p.append(L.box('land_post', (0.2, 0.2, 1.4), (x, W / 2 - 0.1, -0.2), C['wood_dark'], base=True)); p.append(L.box('land_post', (0.2, 0.2, 1.4), (x, -W / 2 + 0.1, -0.2), C['wood_dark'], base=True))
    for x in (12.0, 27.5): p.append(L.cyl('bollard', 0.1, 0.12, 0.42, (x, -W / 2 + 0.35, Z), C['iron'], sides=7)); p.append(L.cyl('bollard_cap', 0.17, 0.17, 0.06, (x, -W / 2 + 0.35, Z + 0.42), C['iron'], sides=7))
    for s in (-0.25, 0.25): p.append(L.tube('ladder', [(31.2 + s, W / 2 + 0.12, -1.0), (31.2 + s, W / 2 + 0.12, Z + 0.9)], 0.028, C['rust'], sides=4))
    for k in range(6): p.append(L.tube('rung', [(30.95, W / 2 + 0.12, -0.7 + k * 0.38), (31.45, W / 2 + 0.12, -0.7 + k * 0.38)], 0.02, C['rust'], sides=4))
    p.append(L.tube('lamp_post', [(31.6, -W / 2 + 0.2, Z), (31.6, -W / 2 + 0.2, Z + 2.6)], 0.045, C['iron'], sides=5)); p.append(L.box('lamp', (0.22, 0.22, 0.3), (31.6, -W / 2 + 0.2, Z + 2.75), C['glass'], L.GLOW_WINDOW)); p.append(L.box('lamp_cap', (0.34, 0.34, 0.06), (31.6, -W / 2 + 0.2, Z + 2.93), C['iron']))
    p.append(L.cyl('coil', 0.34, 0.34, 0.12, (20.5, 0.5, Z), C['rope'], sides=9)); p.append(L.cyl('coil2', 0.22, 0.22, 0.1, (20.5, 0.5, Z + 0.12), C['rope'], sides=9))
    p.append(L.box('crate', (0.7, 0.5, 0.4), (8.0, 0.7, Z), C['wood_light'], rz=0.2, base=True)); p.append(L.cyl('bucket', 0.14, 0.17, 0.3, (24.2, -0.6, Z), C['steel'], sides=7))
    # ялик у мостков на привязи
    p.append(L.hull('skiff', 3.4, 1.35, 0.6, C['green'], (15.5, W / 2 + 0.95, 0.0), draft=0.18, inner=C['wood_light'], bottom=C['tar'], stations=8, ribs=4, rz=0.08))
    for x in (15.0, 16.1): p.append(L.box('thwart', (0.24, 1.1, 0.04), (x, W / 2 + 0.95, 0.3), C['wood'], rz=0.08))
    p.append(L.tube('painter', [(17.1, W / 2 + 1.05, 0.45), (16.6, W / 2 + 0.4, 0.75), (16.1, W / 2 + 0.05, Z + 0.4)], 0.018, C['rope'], sides=4))
    node = L.group(p, 'cove_jetty'); L.finish(node, ao_radius=3.0)
    solids = [(-3.5, 0, 32.0, 0, 2.6), (14.2, 2.1, 16.8, 2.2, 1.3)]
    views = [((40, -14, 5), (16, 0, 1), 35), ((20, 8, 2.2), (14, 0, 1.0), 30)]
    return node, solids, views

# ------------------------------------------------------------------ яхта на якоре
def yacht():
    p = []; LEN, BEAM, DEPTH, DRAFT, SHEER = 10.5, 3.3, 1.6, 0.55, 0.28
    HULL = C['blue']
    def u_of(x): return x / LEN + 0.5
    def deck_z(x):
        u = u_of(x); return DEPTH - DRAFT + SHEER * (max(0, u - 0.4) / 0.6) ** 2 + SHEER * 0.3 * (max(0, 0.4 - u) / 0.4) ** 2
    def half(x):
        u = u_of(x); um = 0.45
        return BEAM / 2 * (max(0.012, 1 - ((u - um) / (1 - um)) ** 2.4) if u >= um else 0.6 + 0.4 * (1 - ((um - u) / um) ** 2))
    p.append(L.hull('hull', LEN, BEAM, DEPTH, HULL, draft=DRAFT, stations=13, ribs=8, bow=0.9, stern=0.6, sheer=SHEER, deck=C['white'], bottom=C['red'], waterline=-0.02))
    # ватерлиния: белая полоса по борту
    stripe = []
    for s in (-1, 1): stripe.append(L.tube('toerail', [(x, s * (half(x) - 0.02), deck_z(x) + 0.03) for x in [-5.2 + 0.8 * k for k in range(14)]], 0.035, C['wood_light'], sides=4))
    p += stripe
    # киль и руль
    p.append(L.box('keel', (2.3, 0.2, 1.25), (0.2, 0, -1.72), C['red'], taper=(1.35, 1.0), base=True)); p.append(L.box('bulb', (1.9, 0.42, 0.22), (0.25, 0, -1.72), C['iron']))
    p.append(L.box('rudder', (0.55, 0.07, 1.15), (-4.35, 0, -1.25), C['red'], base=True, taper=(1.3, 1.0)))
    # рубка с иллюминаторами, люк, кокпит
    cz = deck_z(1.0)
    p.append(L.box('cabin', (4.3, 2.05, 0.5), (0.95, 0, cz - 0.02), C['white'], taper=(0.9, 0.86), bevel=0.05, base=True))
    for s in (-1, 1):
        for x in (-0.3, 0.7, 1.7): p.append(L.box('port', (0.62, 0.05, 0.18), (x, s * 0.975, cz + 0.27), C['glass'], L.GLOW_WINDOW, rot=[('X', -s * 0.14)]))
    p.append(L.box('hatch', (0.7, 0.7, 0.07), (2.2, 0, cz + 0.5), L.shade(C['steel'], 0.7))); p.append(L.box('slide', (0.8, 0.75, 0.08), (-0.75, 0, cz + 0.5), C['wood_light']))
    for s in (-1, 1): p.append(L.tube('handrail', [(-0.8, s * 0.7, cz + 0.56), (2.6, s * 0.62, cz + 0.56)], 0.022, C['wood_light'], sides=4))
    kz = deck_z(-3.0)
    p.append(L.box('cockpit', (2.7, 1.5, 0.06), (-3.0, 0, kz + 0.01), C['wood_light'], base=True))            # тиковая решётка кокпита
    for s in (-1, 1): p.append(L.box('coaming', (2.9, 0.12, 0.3), (-3.0, s * 0.85, kz), C['white'], base=True))
    p.append(L.box('coaming_f', (0.12, 1.8, 0.3), (-1.5, 0, kz), C['white'], base=True))
    p.append(L.tube('tiller', [(-4.5, 0, kz + 0.25), (-3.3, 0.1, kz + 0.62)], 0.03, C['wood_light'], sides=4))
    for s in (-1, 1): p.append(L.cyl('winch', 0.09, 0.07, 0.16, (-2.2, s * 0.86, kz + 0.3), C['steel'], sides=7))
    # рангоут и стоячий такелаж
    mx = 1.15; mz = cz + 0.5; MH = 13.6; top = (mx - 0.05, 0, mz + MH)
    p.append(L.tube('mast', [(mx, 0, mz - 0.5), (mx - 0.02, 0, mz + MH * 0.6), top], [0.085, 0.08, 0.055], C['steel'], sides=7))
    for hz, w in ((5.0, 1.05), (9.3, 0.8)): p.append(L.tube('spreader', [(mx - 0.12, -w, mz + hz), (mx - 0.02, 0, mz + hz + 0.05), (mx - 0.12, w, mz + hz)], 0.025, C['steel'], sides=4))
    bow = (LEN / 2 - 0.1, 0, deck_z(LEN / 2 - 0.1) + 0.05); stern = (-LEN / 2 + 0.05, 0, deck_z(-LEN / 2) + 0.05)
    for s in (-1, 1):
        ch = (mx - 0.25, s * (half(mx) - 0.08), deck_z(mx) + 0.04)
        p.append(L.tube('shroud', [ch, (mx - 0.12, s * 1.05, mz + 5.0), (mx - 0.12, s * 0.8, mz + 9.3), top], 0.012, C['steel'], sides=3, caps=False))
        p.append(L.tube('lower', [(mx + 0.25, s * (half(mx) - 0.1), deck_z(mx) + 0.04), (mx - 0.02, s * 0.05, mz + 4.9)], 0.011, C['steel'], sides=3, caps=False))
    p.append(L.tube('backstay', [stern, top], 0.012, C['steel'], sides=3, caps=False))
    fs = [bow, (bow[0] + (top[0] - bow[0]) * 0.93, 0, bow[2] + (top[2] - bow[2]) * 0.93)]
    p.append(L.tube('furled_jib', fs, [0.075, 0.03], C['canvas'], sides=6)); p.append(L.tube('jib_uv', [fs[0], (fs[0][0] + (fs[1][0] - fs[0][0]) * 0.3, 0, fs[0][2] + (fs[1][2] - fs[0][2]) * 0.3)], 0.082, C['blue'], sides=6))
    bz = mz + 1.15
    p.append(L.tube('boom', [(mx - 0.12, 0, bz), (mx - 4.45, 0, bz + 0.12)], 0.06, C['steel'], sides=6))
    p.append(L.tint(L.tube('sail_cover', [(mx - 0.25, 0, bz + 0.2), (mx - 1.5, 0, bz + 0.3), (mx - 3.2, 0, bz + 0.28), (mx - 4.3, 0, bz + 0.26)], [0.2, 0.2, 0.17, 0.1], L.mix(C['blue'], C['steel'], 0.25), sides=7), 0.12, 2.0))
    p.append(L.tube('topping', [(mx - 4.4, 0, bz + 0.18), top], 0.008, C['rope'], sides=3, caps=False))
    p.append(L.tube('mainsheet', [(mx - 3.6, 0, bz - 0.05), (-3.6, 0, kz + 0.32)], 0.018, C['rope'], sides=3, caps=False))
    # релинги: носовой, кормовой, леера по бортам
    for s in (-1, 1):
        pts = [(x, s * (half(x) - 0.07), deck_z(x) + 0.03) for x in (-4.6, -3.2, -1.6, 0.2, 2.0, 3.6, 4.6)]
        p.append(L.railing('lifeline', pts, h=0.62, post=0.018, rail=0.008, rgb=C['steel'], rails=2, step=9.0, sides=4))
    pb = [(4.3, -half(4.3) + 0.06, deck_z(4.3) + 0.03), (5.0, -0.25, deck_z(5.0) + 0.03), (5.2, 0, deck_z(5.2) + 0.05), (5.0, 0.25, deck_z(5.0) + 0.03), (4.3, half(4.3) - 0.06, deck_z(4.3) + 0.03)]
    p.append(L.railing('pulpit', pb, h=0.68, post=0.022, rail=0.022, rgb=C['steel'], rails=1, step=9.0, sides=4))
    ps = [(-4.4, -half(-4.4) + 0.08, deck_z(-4.4) + 0.03), (-5.15, -0.8, deck_z(-5.15) + 0.03), (-5.15, 0.8, deck_z(-5.15) + 0.03), (-4.4, half(-4.4) - 0.08, deck_z(-4.4) + 0.03)]
    p.append(L.railing('pushpit', ps, h=0.68, post=0.022, rail=0.022, rgb=C['steel'], rails=2, step=9.0, sides=4))
    # якорная цепь с носа вперёд и вниз, кранцы, флаг на корме, тузик на палубе
    p.append(L.tube('chain', [(bow[0] - 0.05, 0, bow[2] - 0.05), (bow[0] + 0.5, 0, 0.2), (bow[0] + 2.4, 0, -2.2)], 0.028, C['iron'], sides=4, caps=False))
    p.append(L.box('bow_roller', (0.4, 0.16, 0.08), (bow[0] + 0.05, 0, bow[2] - 0.02), C['steel']))
    for x, s in ((-1.2, -1), (1.6, -1), (0.2, 1)):
        y = s * (half(x) + 0.1); p.append(L.lathe('fender', [(0.0, 0), (0.1, 0.05), (0.12, 0.3), (0.1, 0.55), (0.0, 0.6)], (x, y, 0.25), C['white'], sides=7)); p.append(L.tube('fender_line', [(x, y, 0.85), (x, s * (half(x) - 0.07), deck_z(x) + 0.6)], 0.008, C['rope'], sides=3, caps=False))
    p.append(L.tube('ensign_staff', [(-5.2, 0.5, deck_z(-5.2) + 0.03), (-5.5, 0.5, deck_z(-5.2) + 1.35)], 0.014, C['wood_light'], sides=4))
    fz = deck_z(-5.2) + 1.3
    p.append(L.mesh('ensign', [(-5.49, 0.5, fz), (-5.38, 0.5, fz - 0.45), (-5.85, 0.56, fz - 0.6), (-6.25, 0.46, fz - 0.7), (-6.3, 0.46, fz - 0.28), (-5.92, 0.56, fz - 0.14)], [(0, 1, 2, 5), (5, 2, 3, 4)], C['red'], fix_normals=False))
    p.append(L.box('solar', (0.9, 0.6, 0.03), (-0.2, 0, cz + 0.55), C['black'], rot=[('Y', 0.03)]))
    node = L.group(p, 'cove_yacht'); L.finish(node, ao_radius=2.5, wet_z=(-0.35, 0.12))
    solids = [(-4.0, 0, 4.2, 0, 2.8)]
    views = [((11, -13, 4.5), (0, 0, 3.5), 35), ((7.5, -6, 2.2), (0.5, 0, 1.6), 30), ((-9, 6, 3), (0, 0, 2), 30)]
    return node, solids, views

# ------------------------------------------------------------------ вёсельная лодка на берегу
def rowboat():
    p = []; HULL = L.mix(C['red'], C['rust'], 0.3)
    p.append(L.hull('hull', 4.0, 1.45, 0.58, HULL, draft=0.0, inner=C['wood_light'], bottom=C['tar'], waterline=0.16, stations=9, ribs=5, bow=0.8, stern=0.62, sheer=0.16))
    for x, w in ((-1.15, 1.02), (0.1, 1.08), (1.2, 0.6)): p.append(L.box('thwart', (0.26, w, 0.035), (x, 0, 0.36), C['wood']))
    p.append(L.box('stern_seat', (0.5, 0.72, 0.035), (-1.72, 0, 0.36), C['wood']))
    for s in (-1, 1):
        p.append(L.tube('gunwale', [(-2.0, s * 0.45, 0.6), (-1.0, s * 0.69, 0.585), (0.2, s * 0.715, 0.59), (1.2, s * 0.52, 0.65), (1.95, s * 0.06, 0.74)], 0.03, C['wood_dark'], sides=4))
        p.append(L.box('rowlock', (0.05, 0.04, 0.09), (0.25, s * 0.71, 0.65), C['iron']))
    for s, a in ((-1, 0.06), (1, -0.04)):                                   # вёсла лежат вдоль банок
        oar = [L.tube('loom', [(-1.5, 0, 0), (0.9, 0, 0)], [0.028, 0.022], C['wood_light'], sides=5), L.box('blade', (0.7, 0.13, 0.02), (1.2, 0, 0), C['wood_light'])]
        p.append(L.move(L.group(oar, 'oar'), (-0.35, s * 0.2, 0.41), a))
    p.append(L.tube('painter', [(1.95, 0, 0.72), (2.3, 0.2, 0.3), (2.9, 0.5, 0.04), (3.6, 0.3, 0.04)], 0.016, C['rope'], sides=4))
    node = L.group(p, 'rowboat')
    L.move(node, rot=[('X', 0.24)]); _lift(node, 0.0)
    L.finish(node, wet=False, ao_radius=1.5)
    views = [((5, -5, 2.2), (0, 0, 0.3), 35)]
    return node, views

def build():
    bh, s1, v1 = boathouse(); jt, s2, v2 = jetty(); ya, s3, v3 = yacht(); rb, v4 = rowboat()
    return {'nodes': {'cove_boathouse': bh, 'cove_jetty': jt, 'cove_yacht': ya, 'rowboat': rb},
            'solids': {'cove_boathouse': s1, 'cove_jetty': s2, 'cove_yacht': s3},
            'views': {'cove_boathouse': v1, 'cove_jetty': v2, 'cove_yacht': v3, 'rowboat': v4}}
