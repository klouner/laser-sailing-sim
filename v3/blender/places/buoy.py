"""Колокольный буй: красный поплавок, решётчатая надстройка, колокол с билами, отражатель и фонарь наверху.

Начало координат — центр буя на ватерлинии. Игра качает и наклоняет узел целиком, поэтому поплавок уходит под воду до −1.5 м.
Фонарь помечен альфой 0: вспыхивает вместе с маяком.
"""
import math, random
from mathutils import Vector
import places_lib as L
from places_lib import C


def ring(name, r, z, rad, rgb, n=14, sides=5):
    """Замкнутое кольцо из трубы в горизонтальной плоскости."""
    return L.tube(name, [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z) for k in range(n + 1)], rad, rgb, sides=sides, caps=False)


def build():
    rnd = random.Random(11); parts = []
    red = C['red']; red2 = L.shade(C['red'], 0.82)
    # ---- поплавок: нижний конус-балласт, широкий корпус, скошенная палуба ----
    hullp = L.lathe('float', [(0, -1.95), (0.55, -1.9), (0.95, -1.55), (1.3, -0.95), (1.33, 0.18), (1.25, 0.34), (1.12, 0.42)], (0, 0, 0), red, sides=18, sharp=40)
    parts.append(L.tint(hullp, 0.07, 1.4, seed=1))
    parts.append(L.lathe('belt', [(1.345, -0.02), (1.37, 0.02), (1.37, 0.16), (1.345, 0.2)], (0, 0, 0), C['white'], sides=18))                # белый пояс
    parts.append(L.lathe('deck', [(1.12, 0.42), (0.5, 0.56), (0, 0.58)], (0, 0, 0), red2, sides=18, sharp=60))
    parts.append(ring('rub', 1.36, 0.3, 0.05, C['black'], n=18, sides=4))                                                                       # привальный брус
    for k in range(4):                                                                                                                             # рымы для швартовки и подъёма
        a = k * math.pi / 2 + math.pi / 4; x, y = 1.0 * math.cos(a), 1.0 * math.sin(a); tx, ty = -math.sin(a), math.cos(a)
        parts.append(L.tube('eye', [(x - tx * 0.12, y - ty * 0.12, 0.44), (x - tx * 0.1, y - ty * 0.1, 0.62), (x + tx * 0.1, y + ty * 0.1, 0.62), (x + tx * 0.12, y + ty * 0.12, 0.44)], 0.025, C['iron'], sides=4))

    # ---- надстройка: четыре стойки сходятся кверху, два пояса, раскосы ----
    z0, z1 = 0.46, 3.72; r0, r1 = 0.92, 0.38
    def leg(k, z):
        a = k * math.pi / 2; t = (z - z0) / (z1 - z0); r = r0 + (r1 - r0) * t
        return Vector((r * math.cos(a), r * math.sin(a), z))
    for k in range(4): parts.append(L.tube('leg', [leg(k, z0), leg(k, z1)], 0.055, red, sides=5))
    for zb in (1.55, 2.75, z1):
        parts.append(L.tube('girt', [leg(k % 4, zb) for k in range(5)], 0.038, red, sides=4, caps=False))
    for k in range(4):                                                                                                                             # раскосы крест-накрест в нижнем ярусе, одиночные выше
        parts.append(L.tube('brace', [leg(k, z0 + 0.05), leg((k + 1) % 4, 1.55)], 0.026, red2, sides=4))
        parts.append(L.tube('brace', [leg((k + 1) % 4, z0 + 0.05), leg(k, 1.55)], 0.026, red2, sides=4))
        parts.append(L.tube('brace', [leg(k, 2.75), leg((k + 1) % 4, z1)], 0.018, red2, sides=4))
    # ---- колокол: висит в середине на перекладинах, снаружи четыре била на шарнирах ----
    zc = 2.75
    for k in range(2): parts.append(L.tube('yoke', [leg(k, zc), leg(k + 2, zc)], 0.03, C['iron'], sides=4))
    parts.append(L.tube('hanger', [(0, 0, zc), (0, 0, zc - 0.22)], 0.035, C['iron'], sides=4))
    bell = L.lathe('bell', [(0.0, zc - 0.2), (0.1, zc - 0.22), (0.17, zc - 0.32), (0.21, zc - 0.55), (0.25, zc - 0.82), (0.36, zc - 1.0), (0.42, zc - 1.06), (0.42, zc - 1.1), (0.36, zc - 1.09), (0.3, zc - 1.0)], (0, 0, 0), C['brass'], sides=14, sharp=45)
    parts.append(L.tint(bell, 0.25, 3.0, seed=4, rgb=(0.2, 0.3, 0.22)))                                                                           # патина
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4; c, s = math.cos(a), math.sin(a); top = Vector((0.5 * c, 0.5 * s, zc)); sw = (rnd.random() - 0.5) * 0.12
        end = Vector(((0.52 + sw) * c, (0.52 + sw) * s, zc - 1.0))
        parts.append(L.tube('clapper_arm', [top, end], 0.016, C['iron'], sides=4)); parts.append(L.sphere('clapper', 0.075, end, C['iron'], sub=1))
    # ---- площадка, отражатель, фонарь ----
    parts.append(L.cyl('top_plate', 0.46, 0.46, 0.05, (0, 0, z1), red2, sides=10))
    parts.append(L.tube('stem', [(0, 0, z1), (0, 0, z1 + 1.05)], 0.035, C['iron'], sides=5))
    zr = z1 + 0.5; q = 0.3                                                                                                                         # отражатель: три взаимно перпендикулярные пластины
    refl = [L.mesh('refl', [(-q, 0, zr), (0, -q, zr), (q, 0, zr), (0, q, zr)], [(0, 1, 2, 3)], C['steel'], fix_normals=False),
            L.mesh('refl', [(-q, 0, zr), (0, 0, zr - q), (q, 0, zr), (0, 0, zr + q)], [(0, 1, 2, 3)], C['steel'], fix_normals=False),
            L.mesh('refl', [(0, -q, zr), (0, 0, zr - q), (0, q, zr), (0, 0, zr + q)], [(0, 1, 2, 3)], C['steel'], fix_normals=False)]
    parts += refl
    zl = z1 + 1.05
    parts.append(L.cyl('lamp_base', 0.16, 0.14, 0.12, (0, 0, zl), C['black'], sides=8))
    parts.append(L.cyl('lamp', 0.13, 0.13, 0.3, (0, 0, zl + 0.12), C['glass'], L.GLOW_LAMP, sides=8, caps=False))
    parts.append(L.lathe('lamp_cap', [(0.17, zl + 0.42), (0.15, zl + 0.46), (0.05, zl + 0.56), (0, zl + 0.58)], (0, 0, 0), red, sides=8))
    for k in range(3):
        a = k * 2.094 + 0.5; parts.append(L.tube('lamp_guard', [(0.15 * math.cos(a), 0.15 * math.sin(a), zl + 0.1), (0.15 * math.cos(a), 0.15 * math.sin(a), zl + 0.44)], 0.012, C['black'], sides=3))

    node = L.group(parts, 'buoy')
    L.move(node, (0, 0, 0.4))                                                        # буй сидит высоко: красный борт поплавка над водой
    L.weather(node, -0.6, 0.12, streak=0.0)                                         # зелень только у самой воды: поплавок остаётся красным
    # потёки ржавчины вниз от пояса и от стыков надстройки
    arr = L._colors(node); rust = C['rust']
    for i, v in enumerate(node.data.vertices):
        if arr[i, 3] < 0.99 or v.co.z > 4.3: continue
        n = L.fbm(Vector((v.co.x * 3.1, v.co.y * 3.1, v.co.z * 0.5)), 2)
        t = L.clamp(n * 2.2 - 0.05) * (0.7 if v.co.z < 1.0 else 0.4)
        if arr[i, 0] > 0.55 and arr[i, 1] > 0.55: t *= 0.5                           # белое ржавеет слабее на вид
        for c in range(3): arr[i, c] = arr[i, c] * (1 - t) + rust[c] * t
    L._set_colors(node, arr)
    L.finish(node, wet=False, ao_radius=1.6)
    views = [((7.5, -10.5, 3.4), (0, 0, 2.4), 50), ((3.4, -4.2, 4.6), (0, 0, 3.0), 50)]
    return {'nodes': {'buoy': node}, 'solids': {'buoy': [(0, 0, 0, 0, 1.6)]}, 'views': {'buoy': views}}
