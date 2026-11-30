"""Старый форт: скалистый островок, круглая башня-бастион с зубцами, ворота, разрушенная стена, батарея с пушкой, пристань.

Начало координат — середина скалы. Ворота и пристань смотрят на северо-запад, к середине акватории: оттуда приходят лодки.
Верх башни примерно на 18 м над водой.
"""
import math, random
import numpy as np
from mathutils import Vector
import places_lib as L
from places_lib import C

GA = math.radians(135)                    # куда смотрят ворота и пристань

def _blocks(name, verts_cols):
    """Сетка из отдельных четырёхугольников-камней: у каждого свои вершины, поэтому цвет камня не расплывается на соседей."""
    V = []; F = []; cols = []
    for quad, col in verts_cols:
        i = len(V); V += quad; F.append((i, i + 1, i + 2, i + 3)); cols += [col] * 4
    o = L.mesh(name, V, F, fix_normals=False, sharp=20)
    arr = np.ones((len(cols), 4), np.float32); arr[:, :3] = np.array(cols, np.float32); L._set_colors(o, arr)
    return o

def block_ring(name, rad, z0, z1, courses, blocks, rgb, rnd, cx=0.0, cy=0.0, jitter=0.16, skip=None):
    """Круглая стена из камней вперевязку. rad(z) — радиус, skip(угол, высота) — где камня нет."""
    out = []; h = (z1 - z0) / courses
    for c in range(courses):
        za = z0 + c * h; zb = za + h; off = (c % 2) * 0.5; ra, rb = rad(za), rad(zb)
        for b in range(blocks):
            a0 = 2 * math.pi * (b + off) / blocks; a1 = 2 * math.pi * (b + 1 + off) / blocks
            if skip and skip(0.5 * (a0 + a1), 0.5 * (za + zb)): continue
            k = 1 + jitter * (rnd.random() * 2 - 1) - 0.05 * (c % 2); q = rnd.random(); col = L.mix(L.shade(rgb, k), C['cream'] if q < 0.14 else C['stone_dark'] if q < 0.3 else C['stone_light'], 0.3 * rnd.random())
            out.append(([(cx + ra * math.cos(a0), cy + ra * math.sin(a0), za), (cx + ra * math.cos(a1), cy + ra * math.sin(a1), za),
                         (cx + rb * math.cos(a1), cy + rb * math.sin(a1), zb), (cx + rb * math.cos(a0), cy + rb * math.sin(a0), zb)], col))
    return _blocks(name, out)

def build():
    rnd = random.Random(11); parts = []
    WALL = L.mix(C['wall'], C['cream'], 0.3)                               # тёплый известняк

    # ---- скала ----
    def R(a): return 25.0 * (1 + 0.09 * math.cos(2 * (a - 0.7)) + 0.05 * math.cos(3 * a + 1.0))
    isl = L.islet('rock', R, 5.6, seed=8, rings=20, sides=60, plateau=0.6, cliff=0.78, rough=0.11, top_noise=0.3, terrace=0.75, crag=0.9,
                  rgb_rock=L.mix(C['stone'], C['stone_dark'], 0.35), rgb_top=C['grass_dry'])
    ground = L.Ground(isl, 0.0); parts.append(isl)
    for i in range(12):                                                     # валуны у воды
        a = rnd.random() * 6.283; k = 0.97 + rnd.random() * 0.1; s = 1.0 + rnd.random() * 1.8
        if abs((a - GA + math.pi) % (2 * math.pi) - math.pi) < 0.35: continue        # не на пристани
        parts.append(L.rock('boulder', (s, s * 0.8, s * 0.7), (R(a) * k * math.cos(a), R(a) * k * math.sin(a), -0.2 + rnd.random() * 0.25), seed=30 + i, sub=2, flat=0.25, rough=0.32, chunky=0.5,
                            rgb=L.shade(C['stone'], 0.75 + rnd.random() * 0.3)))
    for i in range(11):                                                     # выходы скалы на склоне и глыбы у воды
        a = 0.3 + i * 0.58 + rnd.random() * 0.2; q = 0.74 + rnd.random() * 0.2; s = 2.4 + rnd.random() * 2.6; x = R(a) * q * math.cos(a); y = R(a) * q * math.sin(a)
        if abs((a - GA + math.pi) % (2 * math.pi) - math.pi) < 0.4: continue
        parts.append(L.rock('crag', (s, s * 0.8, s * 0.8), (x, y, ground(x, y) - s * 0.2), seed=50 + i, sub=2, flat=0.2, rough=0.34, chunky=0.55, rz=a, rgb=L.shade(C['stone'], 0.85)))

    # ---- башня: наклонный цоколь, кладка вперевязку, пояс, парапет с зубцами ----
    tx, ty = 2.5, -1.5; g = ground(tx, ty); z0 = g - 2.2; H = 12.6; zt = g + H; RW = 8.4
    rad = lambda z: RW + 1.5 * (1 - L.clamp((z - z0) / 5.6)) ** 1.4
    slits = [(GA + 0.75 + k * 1.05, g + 5.0) for k in range(6)] + [(GA + 0.2 + k * 1.05, g + 9.2) for k in range(6)]
    wall = block_ring('tower', rad, z0, zt, 18, 30, WALL, rnd, tx, ty)
    L.weather(wall, z0=g - 1.0, z1=g + 2.0, dark=0.8, rgb=C['moss'], streak=0.22, top=None)
    parts.append(wall)
    parts.append(L.tint(L.lathe('belt', [(RW + 0.02, zt - 0.75), (RW + 0.2, zt - 0.6), (RW + 0.62, zt - 0.05), (RW + 0.7, zt + 0.02), (RW + 0.7, zt + 0.3), (RW - 0.6, zt + 0.3)], (tx, ty, 0), C['stone_light'], sides=30, sharp=50), 0.1, 0.9))
    parts.append(L.tint(L.lathe('platform', [(0, zt + 0.42), (3.0, zt + 0.4), (6.0, zt + 0.38), (RW - 0.25, zt + 0.36), (RW - 0.25, zt - 0.2)], (tx, ty, 0), C['stone'], sides=30), 0.12, 0.6))
    par = []; n = 30
    for k in range(n):                                                      # парапет: зубец, просвет, зубец...
        a = 2 * math.pi * (k + 0.5) / n; r = RW + 0.32; hh = 1.9 if k % 2 == 0 else 0.85; w = 2 * math.pi * r / n
        if abs((a - GA + math.pi) % (2 * math.pi) - math.pi) > 2.75: hh = 0.35 if k % 2 else 0.6          # с тыла зубцы обвалились
        par.append(L.box('merlon', (0.72, w * 1.02, hh), (tx + r * math.cos(a), ty + r * math.sin(a), zt + 0.3), L.shade(WALL, 0.85 + 0.3 * rnd.random()), rz=a, base=True))
    parts.append(L.group(par, 'parapet'))
    for a, zz in slits:                                                     # бойницы: тёмная щель в светлой раме
        r = rad(zz) + 0.03
        parts.append(L.box('slit', (0.1, 0.26, 1.6), (tx + r * math.cos(a), ty + r * math.sin(a), zz), C['black'], rz=a))
        parts.append(L.box('slit_sill', (0.22, 0.8, 0.16), (tx + r * math.cos(a), ty + r * math.sin(a), zz - 0.9), C['stone_light'], rz=a))
        parts.append(L.box('slit_head', (0.22, 0.8, 0.16), (tx + r * math.cos(a), ty + r * math.sin(a), zz + 0.9), C['stone_light'], rz=a))

    # ---- ворота: каменный портал с аркой, створки, фонарь ----
    gp = []; PW, PH, PD = 4.6, 5.6, 2.4                                     # портал в своих осях: x наружу, y вдоль стены
    gp.append(L.tint(L.box('portal', (PD, PW, PH + 2.5), (-PD / 2 + 0.3, 0, -2.5), WALL, base=True), 0.14, 1.1, seed=3))
    for s_ in (-1, 1):                                                      # угловые камни портала
        for k in range(9): gp.append(L.box('quoin', (0.5 if k % 2 else 0.36, 0.36 if k % 2 else 0.6, 0.6), (0.33 - (0.25 if k % 2 else 0.18) + 0.06, s_ * (PW / 2 - (0.18 if k % 2 else 0.3) + 0.06), 0.05 + k * 0.62), L.shade(C['stone_light'], 0.85 + 0.2 * rnd.random()), base=True))
    gp.append(L.box('cornice', (PD + 0.3, PW + 0.3, 0.28), (-PD / 2 + 0.3, 0, PH - 0.28), C['stone_light'], base=True))
    for y in (-1.6, 0, 1.6): gp.append(L.box('portal_merlon', (0.6, 1.0, 0.8), (0.0, y, PH), L.shade(WALL, 0.95), base=True))
    arch = [(-1.3, 0.0), (1.3, 0.0), (1.3, 2.5)] + [(1.3 * math.cos(t), 2.5 + 1.3 * math.sin(t)) for t in [k * math.pi / 8 for k in range(1, 8)]] + [(-1.3, 2.5)]
    gp.append(L.prism('arch_dark', arch, 0.0, 0.18, C['black'], loc=(0.22, 0, 0.05), rot=[('X', math.pi / 2), ('Z', math.pi / 2)]))
    for k in range(9):                                                      # клинчатые камни арки
        t = math.pi * k / 8; gp.append(L.box('voussoir', (0.3, 0.42, 0.62), (0.34, 1.62 * math.cos(t), 2.55 + 1.62 * math.sin(t)), L.shade(C['stone_light'], 0.85 + 0.25 * rnd.random()), rot=[('X', t - math.pi / 2)]))
    for s in (-1, 1): gp.append(L.box('jamb', (0.3, 0.42, 2.5), (0.34, s * 1.62, 0.05), C['stone_light'], base=True))
    gp.append(L.tint(L.box('leaf_shut', (0.12, 1.3, 3.3), (0.47, -0.66, 0.08), C['wood'], base=True), 0.15, 2.0))
    gp.append(L.tint(L.box('leaf_open', (0.12, 1.3, 3.3), (0.95, 1.52, 0.08), C['wood'], base=True, rz=1.15), 0.15, 2.0))
    for z in (0.8, 2.4): gp.append(L.box('strap', (0.14, 1.2, 0.1), (0.48, -0.66, z), C['iron']))
    gp.append(L.box('lantern', (0.22, 0.22, 0.34), (0.75, -2.0, 3.3), C['glass'], L.GLOW_WINDOW)); gp.append(L.tube('lantern_arm', [(0.3, -2.0, 3.75), (0.75, -2.0, 3.75), (0.75, -2.0, 3.5)], 0.03, C['iron'], sides=4))
    for k in range(5): gp.append(L.box('gate_step', (0.6, 3.6 + 0.3 * k, 0.24), (0.75 + 0.55 * k, 0, -0.24 * (k + 1) + 0.1), L.shade(C['stone_light'], 0.9), base=True))
    px, py = tx + (rad(g) + PD - 0.75) * math.cos(GA), ty + (rad(g) + PD - 0.75) * math.sin(GA)
    parts.append(L.move(L.group(gp, 'gate'), (px, py, g + 0.1), GA))

    # ---- разрушенная стена: от башни на восток, к концу осыпается ----
    wa = math.radians(-12); wd = Vector((math.cos(wa), math.sin(wa))); wn = Vector((-wd.y, wd.x)); ws = Vector((tx, ty)) + wd * (RW + 0.6)
    ruin = []; BL, BH, TH = 1.35, 0.62, 1.25
    for i in range(11):
        top = max(1, int(round((7.6 - i * 0.62 + rnd.random() * 1.2) / BH)))
        for c in range(top):
            if i > 3 and c == top - 1 and rnd.random() < 0.35: continue
            p = ws + wd * (BL * (i + 0.5 + (c % 2) * 0.5)); zz = ground(p.x, p.y)
            if zz < 1.2: continue
            ruin.append(L.box('ruin', (BL - 0.03, TH + (rnd.random() - 0.5) * 0.12, BH - 0.02), (p.x, p.y, g - 2.2 + c * BH if zz > g - 0.5 else zz - 1.4 + c * BH), L.shade(WALL, 0.78 + 0.34 * rnd.random()), rz=wa, base=True))
    parts.append(L.weather(L.group(ruin, 'ruin'), z0=g - 1.0, z1=g + 1.5, dark=0.85, rgb=C['moss'], streak=0.15))
    for i in range(14):                                                     # осыпь: выпавшие камни
        p = ws + wd * (7 + rnd.random() * 9) + wn * (rnd.random() * 2 - 1) * 3.2; zz = ground(p.x, p.y)
        if zz < 0.8: continue
        parts.append(L.box('rubble', (0.5 + rnd.random() * 0.7, 0.5 + rnd.random() * 0.5, 0.35 + rnd.random() * 0.3), (p.x, p.y, zz + 0.12), L.shade(WALL, 0.75 + 0.3 * rnd.random()), rz=rnd.random() * 3, rot=[('X', rnd.random() * 0.5), ('Y', rnd.random() * 0.5)]))

    # ---- батарея: низкая стенка с амбразурами и пушка на лафете, смотрит на запад ----
    ba = math.radians(205); bc = Vector((tx, ty)) + Vector((math.cos(ba), math.sin(ba))) * 14.5; bg = ground(bc.x, bc.y)
    bat = [L.tint(L.cyl('battery_floor', 4.4, 4.4, 1.6, (0, 0, -1.3), C['stone_dark'], sides=14), 0.1, 1.0)]
    for k in range(-4, 5):
        if k in (-1, 1): continue                                           # амбразура
        a = k * 0.3; bat.append(L.box('battery_wall', (0.7, 1.3, 1.25 if k % 2 == 0 else 1.0), (4.1 * math.cos(a), 4.1 * math.sin(a), 0.3), L.shade(WALL, 0.8 + 0.3 * rnd.random()), rz=a, base=True))
    gun = [L.lathe('barrel', [(0.0, -0.25), (0.2, -0.2), (0.3, 0.0), (0.31, 0.5), (0.27, 0.6), (0.25, 1.9), (0.3, 1.95), (0.3, 2.1), (0.2, 2.1), (0.2, 2.9), (0.25, 2.92), (0.25, 3.0), (0.14, 3.0)], (0, 0, 0), C['iron'], sides=10, rot=[('Y', math.radians(84))])]
    for s in (-1, 1):
        gun.append(L.box('cheek', (1.9, 0.14, 0.5), (0.7, s * 0.38, -0.32), C['wood_dark'], rot=[('Y', 0.1)]))
        for x in (0.2, 1.3): gun.append(L.cyl('wheel', 0.3, 0.3, 0.12, (x, s * 0.52, -0.52), C['wood'], sides=10, rot=[('X', math.pi / 2)], base=False))
    bat.append(L.move(L.group(gun, 'gun'), (0.9, 0, 1.15)))
    for k in range(5): bat.append(L.sphere('ball', 0.14, (-0.6 + 0.3 * (k % 3), -1.6 + 0.3 * (k // 3), 0.44), C['iron'], sub=1))
    parts.append(L.move(L.group(bat, 'battery'), (bc.x, bc.y, bg + 0.1), ba))

    # ---- флагшток на башне ----
    fx, fy = tx - 2.0, ty + 1.0
    parts.append(L.tube('flagpole', [(fx, fy, zt + 0.2), (fx, fy, zt + 8.2)], [0.11, 0.06], C['wood_light'], sides=6)); parts.append(L.sphere('flag_ball', 0.14, (fx, fy, zt + 8.3), C['brass'], sub=1))
    fl = []
    for i in range(4):                                                      # полотнище в три складки
        x0 = i * 0.85; x1 = x0 + 0.85; w0 = 0.22 * math.sin(i * 1.3); w1 = 0.22 * math.sin((i + 1) * 1.3)
        fl.append(([(fx + x0, fy + w0, zt + 6.3), (fx + x1, fy + w1, zt + 6.3 - 0.05 * (i + 1)), (fx + x1, fy + w1, zt + 8.0 - 0.05 * (i + 1)), (fx + x0, fy + w0, zt + 8.0)], C['red'] if i % 2 == 0 else C['white']))
    parts.append(_blocks('flag', fl))

    # ---- пристань и тропа к воротам ----
    qr = R(GA); qd = Vector((math.cos(GA), math.sin(GA)))
    qp = [L.tint(L.box('quay', (12.5, 3.6, 4.2), (0, 0, -2.9), C['stone'], base=True), 0.14, 0.9, seed=5)]
    for k in range(9): qp.append(L.box('quay_edge', (1.36, 3.8, 0.22), (-5.56 + k * 1.39, 0, 1.3), L.shade(C['stone_light'], 0.82 + 0.25 * rnd.random()), base=True))
    for x in (-1.5, 3.8): qp.append(L.cyl('bollard', 0.2, 0.26, 0.55, (x, 1.3, 1.5), C['iron'], sides=8)); qp.append(L.cyl('bollard_cap', 0.32, 0.32, 0.1, (x, 1.3, 2.05), C['iron'], sides=8))
    for k in range(4): qp.append(L.box('quay_step', (0.5, 1.5, 0.3), (5.0 + 0.5 * k, -1.05, 1.2 - 0.3 * (k + 1)), C['stone_light'], base=True))
    qc = qd * (qr + 2.0); parts.append(L.move(L.group(qp, 'quay'), (qc.x, qc.y, 0.0), GA))
    path = []
    a = qd * (qr - 3.5); b = Vector((px, py)) + qd * 3.2
    for k in range(13):
        t = k / 12; p = a.lerp(b, t) + Vector((-qd.y, qd.x)) * 0.9 * math.sin(t * math.pi); zz = ground(p.x, p.y)
        path.append(L.box('path', (1.25, 2.0, 0.3), (p.x, p.y, zz - 0.2), L.shade(C['stone_light'], 0.75 + 0.2 * rnd.random()), rz=GA + 0.25 * math.cos(t * math.pi), base=True))
    parts.append(L.group(path, 'path'))
    for i in range(9):                                                      # кусты у стен
        a = rnd.random() * 6.283; r = 11 + rnd.random() * 4.5; x = tx + r * math.cos(a); y = ty + r * math.sin(a); zz = ground(x, y)
        if zz < 2.5 or abs((a - GA + math.pi) % (2 * math.pi) - math.pi) < 0.5: continue
        s = 0.8 + rnd.random() * 0.9; parts.append(L.rock('bush', (s * 1.3, s * 1.1, s * 0.8), (x, y, zz + s * 0.3), seed=80 + i, sub=2, rough=0.4, chunky=0.15, strata=0.0, flat=0.2, rgb=C['leaf'] if i % 2 else C['moss'], sharp=60))

    node = L.group(parts, 'fort')
    L.finish(node, ao_radius=5.0)
    q0 = qd * (qr - 2.0); q1 = qd * (qr + 8.0)
    solids = [(0, 0, 0, 0, 31.0), (q0.x, q0.y, q1.x, q1.y, 4.2)]
    views = [((px - 24, py + 30, 7), (tx - 2, ty + 2, 9), 40), ((px - 9, py + 11, g + 3.5), (px + 2, py - 2, g + 3), 35), ((tx + 34, ty - 30, 20), (tx, ty, 9), 45), ((bc.x - 13, bc.y - 9, bg + 4), (bc.x, bc.y, bg + 1.5), 40), ((tx - 10, ty - 16, zt + 16), (tx, ty, zt), 35)]
    return {'nodes': {'fort': node}, 'solids': {'fort': solids}, 'views': {'fort': views}}
