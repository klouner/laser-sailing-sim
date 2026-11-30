"""Причал посёлка: деревянный настил на сваях уходит в море на 120 м и кончается Т-образной головкой.

Начало координат — урез воды, ось +x смотрит в море. Настил от x = −10 (на берегу, к нему ведёт сходня) до x = 121,
ширина 5 м, верх настила на z = 1.6. Вдоль причала стоят яхты и рыбацкие баркасы, у трапа привязаны лодки.
Фонари помечены альфой 0.5: светятся в сумерках.
"""
import math, random
import numpy as np
from mathutils import Vector, Matrix
import places_lib as L
from places_lib import C

DECK_Z, HALF_W, X0, X1, HEAD_X, HEAD_HALF = 1.6, 2.5, -10.0, 114.0, 121.0, 8.0


class Lines:
    """Обводы корпуса теми же формулами, что у L.hull: по ним ставится всё, что стоит на палубе и на бортах."""
    def __init__(s, length, beam, depth, draft, bow=0.9, stern=0.55, sheer=0.2):
        s.length, s.beam, s.depth, s.draft, s.bow, s.stern, s.sheer = length, beam, depth, draft, bow, stern, sheer
    def u(s, x): return L.clamp((x + s.length / 2) / s.length)
    def half(s, x):
        u = s.u(x); um = 0.45
        if u >= um: return s.beam / 2 * max(0.012, 1 - ((u - um) / (1 - um)) ** (1.5 + s.bow))
        return s.beam / 2 * (s.stern + (1 - s.stern) * (1 - ((um - u) / um) ** 2))
    def gun(s, x):
        u = s.u(x); return s.depth - s.draft + s.sheer * (max(0, u - 0.4) / 0.6) ** 2 + s.sheer * 0.3 * (max(0, 0.4 - u) / 0.4) ** 2
    def edge(s, x, sgn=1, inset=0.0, dz=0.0): return Vector((x, sgn * max(0.0, s.half(x) - inset), s.gun(x) + dz))
    def deck(s, x, y=0.0):
        hb = max(0.05, s.half(x)); return s.gun(x) + 0.08 * hb * (1 - min(1.0, abs(y) / hb))
    def hull(s, name, rgb, **kw): return L.hull(name, s.length, s.beam, s.depth, rgb, draft=s.draft, bow=s.bow, stern=s.stern, sheer=s.sheer, **kw)


def place(p, loc, rz):
    """Точка из осей лодки в оси причала."""
    c, s = math.cos(rz), math.sin(rz); return Vector((loc[0] + p[0] * c - p[1] * s, loc[1] + p[0] * s + p[1] * c, loc[2] + p[2]))

def line(name, a, b, r=0.02, rgb=C['rope'], sag=0.0, sides=3):
    a, b = Vector(a), Vector(b); n = 4 if sag else 1
    return L.tube(name, [a.lerp(b, k / n) + Vector((0, 0, -sag * 4 * (k / n) * (1 - k / n))) for k in range(n + 1)], r, rgb, sides=sides)

def loop(name, c, r, rad, rgb, n=10, sides=4, axis='Z'):
    """Кольцо из трубы вокруг точки c: axis — ось, вокруг которой оно свёрнуто."""
    pts = []
    for k in range(n + 1):
        a = 2 * math.pi * k / n; d = {'Z': (math.cos(a), math.sin(a), 0), 'X': (0, math.cos(a), math.sin(a)), 'Y': (math.cos(a), 0, math.sin(a))}[axis]
        pts.append(Vector(c) + Vector(d) * r)
    return L.tube(name, pts, rad, rgb, sides=sides, caps=False)

def decking(name, x0, x1, y0, y1, z, rnd, plank=0.32, rgb=C['wood']):
    """Настил: каждая доска — своя грань со своим тоном и чуть разной длиной; торцы досок закрыты."""
    n = max(1, int(round((x1 - x0) / plank))); w = (x1 - x0) / n; V = []; F = []; cols = []
    for i in range(n):
        xa = x0 + w * i + 0.012; xb = x0 + w * (i + 1) - 0.012; ya = y0 - rnd.random() * 0.09; yb = y1 + rnd.random() * 0.09; zz = z - rnd.random() * 0.014
        k = 0.74 + 0.4 * rnd.random(); c = L.shade(L.mix(rgb, C['wood_old'], rnd.random() * 0.7), k); b = len(V)
        V += [(xa, ya, zz), (xb, ya, zz), (xb, yb, zz), (xa, yb, zz), (xa, ya, zz - 0.07), (xb, ya, zz - 0.07), (xb, yb, zz - 0.07), (xa, yb, zz - 0.07)]
        F += [(b, b + 1, b + 2, b + 3), (b, b + 4, b + 5, b + 1), (b + 2, b + 6, b + 7, b + 3)]
        cols += [c] * 4 + [L.shade(c, 0.6)] * 4
    o = L.mesh(name, V, F, fix_normals=False, sharp=60); a = np.ones((len(V), 4), np.float32); a[:, :3] = np.array(cols, np.float32); L._set_colors(o, a)
    return o


# ---------- лодки ----------
def yacht(name, length, beam, hull_rgb, bottom_rgb, cover_rgb, rnd, lit=False, wheel=False):
    """Парусная яхта у причала: паруса убраны, грот лежит на гике под чехлом. Нос по +x, вода на z = 0."""
    Q = Lines(length, beam, 0.62 + 0.085 * length, 0.42, bow=0.95, stern=0.5, sheer=0.28); P = []
    deck_rgb = L.mix(C['white'], C['cream'], 0.5)
    P.append(Q.hull('hull', hull_rgb, stations=13, ribs=6, deck=deck_rgb, bottom=bottom_rgb, waterline=0.07))
    for sgn in (1, -1):                                                                           # буртик и привальный брус
        P.append(L.tube('toe', [Q.edge(-length / 2 + length * k / 12, sgn, 0.02, 0.03) for k in range(13)], 0.035, C['wood'], sides=3))
    # рубка с окнами, сдвижной люк, комингсы кокпита
    cl, cw, ch = 0.36 * length, 0.56 * beam, 0.5; cx = 0.07 * length; cz = Q.deck(cx) - 0.03
    P.append(L.box('cabin', (cl, cw, ch), (cx, 0, cz), C['white'], base=True, taper=(0.88, 0.82), bevel=0.05))
    P.append(L.box('cabin_top', (cl * 0.8, cw * 0.72, 0.05), (cx, 0, cz + ch + 0.015), L.shade(deck_rgb, 0.9)))
    P.append(L.box('hatch', (0.7, 0.62, 0.08), (cx - cl * 0.3, 0, cz + ch + 0.05), C['wood']))
    for sgn in (1, -1):
        for k in range(3 if length > 9 else 2):
            xw = cx - cl * 0.28 + k * cl * 0.26; P.append(L.box('port', (cl * 0.17, 0.05, 0.17), (xw, sgn * cw * 0.455, cz + ch * 0.58), C['glass'] if lit else C['black'], L.GLOW_WINDOW if lit else 1.0, rot=[('X', -sgn * 0.3)]))
    kx = -0.27 * length; kl = 0.24 * length; kw = 0.5 * beam; kz = Q.deck(kx)
    P.append(L.box('cockpit', (kl, kw, 0.04), (kx, 0, kz + 0.03), L.shade(C['wood'], 0.8)))
    for sgn in (1, -1): P.append(L.box('coaming', (kl + 0.2, 0.07, 0.24), (kx, sgn * kw / 2, kz), C['wood'], base=True))
    P.append(L.box('coaming', (0.07, kw, 0.24), (kx + kl / 2 + 0.1, 0, kz), C['wood'], base=True))
    if wheel:
        P.append(L.box('pedestal', (0.16, 0.16, 0.8), (kx - kl * 0.2, 0, kz), C['white'], base=True)); P.append(loop('wheel', (kx - kl * 0.2 - 0.1, 0, kz + 0.85), 0.36, 0.022, C['steel'], n=10, sides=3, axis='X'))
    else: P.append(L.tube('tiller', [(-length / 2 + 0.25, 0, kz + 0.3), (kx - 0.1, 0.08, kz + 0.62)], [0.035, 0.022], C['wood_light'], sides=4))
    # мачта, краспицы, гик с убранным гротом под чехлом
    mx = 0.13 * length; mh = 1.22 * length; mz = Q.deck(mx); top = Vector((mx - 0.012 * mh, 0, mz + mh))
    P.append(L.tube('mast', [(mx, 0, mz - 0.05), top], [0.075, 0.05], C['steel'], sides=6))
    sp = Vector((mx - 0.006 * mh, 0, mz + mh * 0.5)); sw = beam * 0.34
    for sgn in (1, -1): P.append(L.tube('spreader', [sp, sp + Vector((-0.12, sgn * sw, 0.03))], 0.022, C['steel'], sides=3))
    bz = cz + ch + 0.42; b0 = Vector((mx - 0.1, 0, bz)); b1 = Vector((mx - 0.44 * length, 0, bz + 0.05))
    P.append(L.tube('boom', [b0, b1], 0.05, C['steel'], sides=5))
    cov = [b0.lerp(b1, t) + Vector((0, 0, 0.12)) for t in (0.0, 0.1, 0.5, 0.92, 1.0)]
    P.append(L.tube('sail_cover', cov, [0.19, 0.17, 0.14, 0.11, 0.07], cover_rgb, sides=6))
    P.append(line('topping', top, b1 + Vector((0, 0, 0.1)), 0.012, C['rope'])); P.append(line('mainsheet', b1.lerp(b0, 0.15), (kx - kl * 0.35, 0, kz + 0.25), 0.014, C['rope']))
    # стоячий такелаж: штаг, ахтерштаг, ванты через краспицы
    bow = Q.edge(length / 2 - 0.05, 1, 0, 0.05); bow.y = 0; stern = Vector((-length / 2 + 0.05, 0, Q.gun(-length / 2) + 0.05))
    P.append(line('forestay', top, bow, 0.013, C['steel'])); P.append(line('backstay', top, stern, 0.013, C['steel']))
    for sgn in (1, -1):
        tip = sp + Vector((-0.12, sgn * sw, 0.03)); foot = Q.edge(mx - 0.25, sgn, 0.1, 0.03)
        P.append(line('shroud', top + Vector((0, 0, -0.4)), tip, 0.012, C['steel'])); P.append(line('shroud', tip, foot, 0.012, C['steel'])); P.append(line('lower', sp + Vector((0, 0, -0.15)), Q.edge(mx + 0.15, sgn, 0.1, 0.03), 0.012, C['steel']))
    # закрученный стаксель на штаге, носовой и кормовой релинги, леера
    f0 = bow.lerp(top, 0.06); f1 = bow.lerp(top, 0.86); P.append(L.tube('furled_jib', [f0, f0.lerp(f1, 0.5), f1], [0.05, 0.045, 0.022], L.shade(C['canvas'], 1.05), sides=5))
    def rail(xa, xb, n, h, close_front):
        for sgn in (1, -1):
            pts = [Q.edge(xa + (xb - xa) * k / n, sgn, 0.09, 0.0) for k in range(n + 1)]
            for p in pts: P.append(L.tube('stanchion', [p, p + Vector((0, 0, h))], 0.014, C['steel'], sides=3))
            P.append(L.tube('lifeline', [p + Vector((0, 0, h)) for p in pts], 0.012, C['steel'], sides=3))
        if close_front is not None:
            a = Q.edge(close_front, 1, 0.09, h); b = Q.edge(close_front, -1, 0.09, h); m = (a + b) / 2 + Vector((0.3 if close_front > 0 else -0.25, 0, 0)); P.append(L.tube('pulpit', [a, m, b], 0.016, C['steel'], sides=3))
    rail(length * 0.3, length / 2 - 0.25, 2, 0.6, length / 2 - 0.25); rail(-length / 2 + 0.2, -length * 0.3, 2, 0.6, -length / 2 + 0.2); rail(-length * 0.3, length * 0.3, 3, 0.58, None)
    for sgn in (1, -1):                                                                           # утки
        for xx in (length * 0.4, -length * 0.42): P.append(L.box('cleat', (0.22, 0.05, 0.05), Q.edge(xx, sgn, 0.2, 0.04), C['steel']))
    o = L.group(P, name); o['lines'] = [length, beam, Q.depth, Q.draft, Q.bow, Q.stern, Q.sheer]
    return o, Q


def fishboat(name, length, hull_rgb, trim_rgb, rnd, house_aft=True, lit=False):
    """Рыбацкий баркас: высокий нос, фальшборт, рубка, мачта со стрелой, сетная вьюшка и ящики на палубе."""
    beam = 0.36 * length; Q = Lines(length, beam, 1.25 + 0.05 * length, 0.62, bow=0.55, stern=0.72, sheer=0.75); P = []
    deck_rgb = L.shade(C['wood_old'], 0.95)
    P.append(L.tint(Q.hull('hull', hull_rgb, stations=13, ribs=6, deck=deck_rgb, bottom=L.shade(C['rust'], 0.8), waterline=0.1), 0.08, 1.2, seed=int(length * 10)))
    n = 18
    for sgn in (1, -1):                                                                           # фальшборт звеньями и планширь
        for k in range(n):
            xa = -length / 2 + 0.05 + (length - 0.1) * k / n; xb = -length / 2 + 0.05 + (length - 0.1) * (k + 1) / n; V = []
            for x in (xa, xb):
                p = Q.edge(x, sgn); q = Q.edge(x, sgn, 0.07); V += [p, q, q + Vector((0, 0, 0.42)), p + Vector((0, 0, 0.42))]
            P.append(L.mesh('bulwark', V, [(0, 4, 7, 3), (1, 2, 6, 5), (3, 7, 6, 2)], hull_rgb, sharp=50))
        P.append(L.tube('caprail', [Q.edge(-length / 2 + 0.05 + (length - 0.1) * k / n, sgn, 0.035, 0.44) for k in range(n + 1)], 0.05, trim_rgb, sides=4))
        P.append(L.tube('rubrail', [Q.edge(-length / 2 + 0.05 + (length - 0.1) * k / 12, sgn, -0.03, -0.18) for k in range(13)], 0.045, C['black'], sides=3))
    # рубка
    hx = (-0.24 if house_aft else 0.1) * length; hl, hh = 0.26 * length, 1.95
    hw = min(0.6 * beam, 2 * Q.half(hx + hl / 2) - 0.55, 2 * Q.half(hx - hl / 2) - 0.55); hz = Q.deck(hx) - 0.03          # рубка не шире палубы под ней
    P.append(L.tint(L.box('house', (hl, hw, hh), (hx, 0, hz), C['white'], base=True), 0.08, 1.4))
    P.append(L.box('house_roof', (hl + 0.5, hw + 0.4, 0.09), (hx + 0.1, 0, hz + hh + 0.04), trim_rgb))
    g, a = (C['glass'], L.GLOW_WINDOW) if lit else (L.shade(C['blue'], 0.7), 1.0)
    P.append(L.box('win_front', (0.05, hw * 0.8, 0.5), (hx + hl / 2 + 0.01, 0, hz + hh * 0.7), g, a))
    for sgn in (1, -1): P.append(L.box('win_side', (hl * 0.55, 0.05, 0.48), (hx + hl * 0.1, sgn * (hw / 2 + 0.01), hz + hh * 0.7), g, a))
    P.append(L.box('house_door', (0.05, 0.6, 1.5), (hx - hl / 2 - 0.01, 0.15, hz + 0.8), C['wood_dark']))
    P.append(L.tube('exhaust', [(hx - hl * 0.3, hw * 0.3, hz + hh), (hx - hl * 0.3, hw * 0.3, hz + hh + 0.9)], 0.06, C['black'], sides=5))
    P.append(L.tube('antenna', [(hx + hl * 0.3, -hw * 0.3, hz + hh), (hx + hl * 0.3, -hw * 0.3, hz + hh + 1.5)], 0.012, C['steel'], sides=3))
    P.append(L.box('nav_light', (0.12, 0.12, 0.14), (hx + hl * 0.2, 0, hz + hh + 0.16), C['glass'], L.GLOW_WINDOW if lit else 1.0))
    # мачта со стрелой и вантами, вьюшка, ящики, буйки
    mx = hx + (hl / 2 + 0.5) * (1 if house_aft else -1); mz = Q.deck(mx); mh = 0.55 * length; top = Vector((mx, 0, mz + mh))
    P.append(L.tube('mast', [(mx, 0, mz), top], [0.08, 0.055], L.shade(C['wood_light'], 0.9), sides=5))
    d = 1 if house_aft else -1; be = Vector((mx + d * 0.33 * length, 0.2, mz + 1.5))
    P.append(L.tube('derrick', [(mx, 0, mz + 0.9), be], [0.055, 0.04], L.shade(C['wood_light'], 0.9), sides=5)); P.append(line('topping', top, be, 0.012)); P.append(line('whip', be, be + Vector((0, 0, -1.0)), 0.012))
    for sgn in (1, -1): P.append(line('shroud', top + Vector((0, 0, -0.2)), Q.edge(mx - 0.3 * d, sgn, 0.05, 0.42), 0.014, C['tar']))
    P.append(line('stay', top, Q.edge(d * (length / 2 - 0.15), 1, 0, 0.42) * Vector((1, 0, 1)), 0.014, C['tar']))
    wx = mx + d * 0.14 * length; wz = Q.deck(wx)
    P.append(L.cyl('drum', 0.3, 0.3, 1.0, (wx, 0, wz + 0.5), L.shade(C['green'], 0.9), sides=8, rot=[('X', math.pi / 2)], base=False))
    for sy in (-0.56, 0.56): P.append(L.cyl('drum_cheek', 0.42, 0.42, 0.06, (wx, sy, wz + 0.5), C['iron'], sides=8, rot=[('X', math.pi / 2)], base=False))
    for sy in (-0.6, 0.6): P.append(L.box('drum_leg', (0.1, 0.08, 0.5), (wx, sy, wz), C['iron'], base=True))
    cols = [C['blue'], C['yellow'], C['red'], C['green'], C['white']]
    for k in range(4):
        cx = mx + d * (0.24 + 0.085 * (k // 2)) * length; cy = (-0.3 if k % 2 else 0.3) * beam * 0.55; P.append(L.box('fishbox', (0.62, 0.42, 0.3), (cx, cy, Q.deck(cx, cy)), cols[int(rnd.random() * 5)], base=True, rz=rnd.random() * 0.4))
    for k in range(3):
        bx = hx + (rnd.random() - 0.5) * hl; sgn = 1 if k % 2 else -1; P.append(L.sphere('float', 0.17, Q.edge(bx, sgn, 0.25, 0.25), (0.75, 0.3, 0.05), sub=1))
    o = L.group(P, name)
    return o, Q


def rowboat(name, rgb, rnd, length=3.7):
    Q = Lines(length, 1.45, 0.62, 0.16, bow=0.8, stern=0.6, sheer=0.16); P = [Q.hull('hull', rgb, stations=9, ribs=5, inner=C['wood_light'], bottom=None)]
    for x in (-0.9, 0.25, 1.15): P.append(L.box('thwart', (0.24, Q.half(x) * 1.86, 0.035), (x, 0, Q.gun(x) - 0.2), C['wood']))
    P.append(L.tube('oar', [(-1.3, 0.25, Q.gun(0) - 0.14), (1.5, 0.35, Q.gun(0) - 0.12)], [0.05, 0.02], C['wood_light'], sides=4)); P.append(L.tube('oar', [(-1.3, -0.3, Q.gun(0) - 0.14), (1.5, -0.25, Q.gun(0) - 0.12)], [0.05, 0.02], C['wood_light'], sides=4))
    return L.group(P, name), Q


def build():
    rnd = random.Random(21); parts = []; solids = []
    wood, dark = C['wood'], C['wood_dark']

    # ---- настил: ножка и головка ----
    parts.append(decking('deck', X0, X1 + 0.3, -HALF_W, HALF_W, DECK_Z, rnd))
    parts.append(decking('deck_head', X1 + 0.3, HEAD_X, -HEAD_HALF, HEAD_HALF, DECK_Z, rnd))
    zs = DECK_Z - 0.07
    for y in (-2.05, 0.0, 2.05): parts.append(L.tint(L.box('stringer', (X1 - X0, 0.22, 0.3), ((X0 + X1) / 2, y, zs - 0.15), dark), 0.15, 0.4, seed=int(y * 7 + 20)))
    for x in (X1 + 0.6, (X1 + HEAD_X) / 2, HEAD_X - 0.4): parts.append(L.box('head_beam', (0.24, HEAD_HALF * 2 - 0.3, 0.3), (x, 0, zs - 0.15), dark))
    for sgn in (1, -1):                                                                           # отбойный брус по бортам ножки и колесоотбой на настиле
        parts.append(L.tint(L.box('fender', (X1 + 1.0, 0.16, 0.24), ((X1 - 1.0) / 2, sgn * (HALF_W + 0.12), 1.12), dark), 0.2, 0.5, seed=3))
        parts.append(L.box('kerb', (X1 - X0, 0.14, 0.12), ((X0 + X1) / 2, sgn * (HALF_W - 0.09), DECK_Z + 0.06), L.shade(wood, 0.8)))
    for sgn in (1, -1): parts.append(L.box('kerb', (HEAD_X - X1 - 0.3, 0.14, 0.12), ((X1 + HEAD_X) / 2 + 0.15, sgn * (HEAD_HALF - 0.09), DECK_Z + 0.06), L.shade(wood, 0.8)))
    parts.append(L.box('kerb', (0.14, HEAD_HALF * 2, 0.12), (HEAD_X - 0.09, 0, DECK_Z + 0.06), L.shade(wood, 0.8)))

    # ---- сваи: парами через шесть метров, насадка, раскосы крест-накрест ----
    def pile(x, y, top, r=0.17, bottom=-2.6, cap=False):
        c = L.shade(dark, 0.85 + 0.4 * rnd.random()); q = [L.cyl('pile', r * 1.08, r, top - bottom, (x, y, bottom), c, sides=7, rz=rnd.random())]
        if cap: q.append(L.cyl('pile_cap', r * 1.25, r * 0.5, 0.2, (x, y, top), C['white'], sides=7)); q.append(L.cyl('pile_band', r * 1.03, r * 1.03, 0.32, (x, y, top - 0.36), C['white'], sides=7, caps=False))
        return q
    bents = [(-8.0, HALF_W - 0.3), (-3.0, HALF_W - 0.3)] + [(x, HALF_W - 0.3) for x in range(0, int(X1) + 1, 6)] + [(X1 + 0.6, HEAD_HALF - 0.3), (HEAD_X - 0.4, HEAD_HALF - 0.3)]
    for x, hw in bents:
        ys = [-hw, hw] if hw < 4 else [-hw, -hw / 3, hw / 3, hw]
        for y in ys: parts += pile(x, y, zs - 0.28, bottom=-2.6 if x >= 0 else -2.0)
        parts.append(L.box('cap_beam', (0.3, 2 * hw + 0.6, 0.28), (x, 0, zs - 0.44), L.shade(dark, 1.1)))
        if x >= 0:
            for (ya, yb) in zip(ys, ys[1:]):
                parts.append(L.tube('brace', [(x, ya, 0.1), (x, yb, 1.0)], 0.06, dark, sides=4)); parts.append(L.tube('brace', [(x, yb, 0.1), (x, ya, 1.0)], 0.06, dark, sides=4))
    # отбойные сваи выше настила, с белыми макушками: к ним швартуются
    posts = [(x, sgn * (HALF_W + 0.3)) for x in range(9, int(X1) - 3, 12) for sgn in (1, -1)] + [(HEAD_X + 0.3, y) for y in (-6.0, 0.0, 6.0)] + [(X1 + 3.6, sgn * (HEAD_HALF + 0.3)) for sgn in (1, -1)]
    for x, y in posts: parts += pile(x, y, 2.55, r=0.15, cap=True)

    # ---- кнехты, фонари, трапы, ограждение у берега ----
    for x in range(3, int(X1), 12):
        for sgn in (1, -1):
            c = Vector((x, sgn * (HALF_W - 0.45), DECK_Z)); parts.append(L.box('cleat_base', (0.3, 0.16, 0.05), c + Vector((0, 0, 0.025)), C['iron'])); parts.append(L.box('cleat', (0.5, 0.07, 0.07), c + Vector((0, 0, 0.13)), C['iron']))
            for dx in (-0.09, 0.09): parts.append(L.box('cleat_leg', (0.06, 0.07, 0.1), c + Vector((dx, 0, 0.07)), C['iron']))
    for x in (4.0, 31.0, 58.0, 85.0, 111.0):
        y = HALF_W - 0.25; pts = [(x, y, DECK_Z), (x, y, DECK_Z + 3.0), (x, y - 0.15, DECK_Z + 3.3), (x, y - 0.6, DECK_Z + 3.4)]
        parts.append(L.tube('lamp_post', pts, [0.06, 0.045, 0.04, 0.035], C['iron'], sides=5))
        parts.append(L.box('lamp', (0.26, 0.26, 0.3), (x, y - 0.6, DECK_Z + 3.2), C['glass'], L.GLOW_WINDOW)); parts.append(L.cyl('lamp_hat', 0.26, 0.05, 0.14, (x, y - 0.6, DECK_Z + 3.35), C['iron'], sides=6))
    def ladder(x, y, face):
        for d in (-0.22, 0.22): parts.append(L.tube('ladder', [(x + d, y, -1.3), (x + d, y, DECK_Z + 0.95), (x + d, y - face * 0.35, DECK_Z + 0.95), (x + d, y - face * 0.35, DECK_Z)], 0.025, C['rust'], sides=4))
        for k in range(7): parts.append(L.tube('rung', [(x - 0.22, y, -1.0 + k * 0.4), (x + 0.22, y, -1.0 + k * 0.4)], 0.018, C['rust'], sides=3))
    ladder(44.5, -(HALF_W + 0.22), -1); ladder(69.0, HALF_W + 0.22, 1); ladder(X1 + 3.0, -(HEAD_HALF + 0.22), -1)
    parts.append(L.railing('rail', [(X0, HALF_W - 0.12, DECK_Z), (2.0, HALF_W - 0.12, DECK_Z)], h=1.0, post=0.04, rail=0.03, rgb=L.shade(wood, 0.9), rails=2, step=2.0, sides=4))
    parts.append(L.railing('rail', [(X0, -HALF_W + 0.12, DECK_Z), (2.0, -HALF_W + 0.12, DECK_Z)], h=1.0, post=0.04, rail=0.03, rgb=L.shade(wood, 0.9), rails=2, step=2.0, sides=4))
    # сходня с берега на настил
    parts.append(L.move(decking('ramp', 0.0, 6.6, -1.6, 1.6, 0.0, rnd), (X0 - 6.4, 0, DECK_Z - 1.42), rot=[('Y', -math.atan2(1.42, 6.4))]))
    for sgn in (1, -1): parts.append(L.box('ramp_beam', (6.7, 0.16, 0.22), (X0 - 3.2, sgn * 1.4, DECK_Z - 0.85), dark, rot=[('Y', -math.atan2(1.42, 6.4))]))

    # ---- на настиле: ящики, бочки, сети с поплавками, верши, бухты каната, скамья, будка на головке ----
    cz = DECK_Z
    for (dx, dy, dz, s, c) in ((18.0, -1.5, 0, 0.9, wood), (18.95, -1.45, 0, 0.8, L.shade(wood, 1.2)), (18.4, -1.5, 0.9, 0.7, L.shade(wood, 0.8)), (19.3, 1.6, 0, 0.75, C['wood_light'])):
        parts.append(L.tint(L.box('crate', (s, s, s), (dx, dy, cz + dz), c, base=True, rz=rnd.random() * 0.5), 0.2, 2.0, seed=int(dx * 10)))
    for (dx, dy) in ((46.0, 1.5), (46.9, 1.75), (46.5, 0.85)):
        parts.append(L.lathe('barrel', [(0.26, 0), (0.33, 0.3), (0.34, 0.5), (0.33, 0.7), (0.26, 1.0), (0, 1.0)], (dx, dy, cz), L.shade(dark, 1.2 + 0.4 * rnd.random()), sides=9))
        for zb in (0.18, 0.82): parts.append(loop('hoop', (dx, dy, cz + zb), 0.305, 0.018, C['iron'], n=9, sides=3))
    net = L.sphere('net', 1.0, (63.5, -1.3, cz + 0.12), L.shade(C['rope'], 0.8), sub=2, scale=(1.5, 1.0, 0.42)); parts.append(L.tint(net, 0.35, 2.5, seed=8, rgb=C['green']))
    for k in range(9):
        a = rnd.random() * 6.283; r = rnd.random(); parts.append(L.sphere('net_float', 0.11, (63.5 + 1.3 * r * math.cos(a), -1.3 + 0.85 * r * math.sin(a), cz + 0.42 - 0.25 * r), (0.75, 0.3, 0.05) if k % 3 else C['white'], sub=1))
    for k in range(5):
        px = 93.0 + (k % 3) * 0.95; py = 1.35 + (k // 3) * 0.75; pz = cz + (0.42 if k == 4 else 0)
        if k == 4: px, py = 93.5, 1.55
        parts.append(L.box('pot', (0.8, 0.55, 0.4), (px, py, pz), L.mix(C['wood_old'], C['green'], 0.3), base=True, rz=0.1 * (k - 2), bevel=0.06))
    for (dx, dy) in ((30.0, -1.7), (77.0, 1.8), (104.0, -1.6)):
        parts.append(L.lathe('coil', [(0.2, 0.0), (0.46, 0.0), (0.5, 0.07), (0.46, 0.15), (0.2, 0.15), (0.16, 0.07)], (dx, dy, cz), L.shade(C['rope'], 0.9 + 0.3 * rnd.random()), sides=10))
    # будка смотрителя причала на головке: стены из доски, двускатная крыша, окно светится
    kx, ky = X1 + 3.4, 4.6; hut = [L.tint(L.box('hut', (2.8, 2.4, 2.2), (0, 0, 0), L.mix(C['blue'], C['white'], 0.35), base=True), 0.12, 1.6, seed=5),
                                   L.gable('hut_roof', 2.8, 2.4, 0.8, (0, 0, 2.2), C['roof_dark'], over=0.28, thick=0.1, wall_rgb=L.mix(C['blue'], C['white'], 0.35)),
                                   L.door('hut_door', 0.8, 1.85, (0.3, -1.21, 0.02), rgb=dark), L.window('hut_win', 0.7, 0.7, (-0.75, -1.21, 1.35)), L.window('hut_win', 0.7, 0.7, (1.41, 0, 1.35), rz=math.pi / 2)]
    parts.append(L.move(L.group(hut, 'hut'), (kx, ky, cz)))
    # спасательный круг на стене будки, скамья, флагшток на углу головки
    lr = Vector((kx - 1.43, ky - 0.2, cz + 1.3))
    for k in range(4):
        a0 = k * math.pi / 2; parts.append(L.tube('lifering', [lr + Vector((0, 0.34 * math.cos(a0 + j * math.pi / 8), 0.34 * math.sin(a0 + j * math.pi / 8))) for j in range(5)], 0.07, C['red'] if k % 2 else C['white'], sides=4))
    bx, by = X1 + 3.5, -5.6
    parts.append(L.box('bench_seat', (1.9, 0.45, 0.06), (bx, by, cz + 0.45), wood)); parts.append(L.box('bench_back', (1.9, 0.06, 0.4), (bx, by - 0.22, cz + 0.75), wood))
    for dx in (-0.8, 0.8): parts.append(L.box('bench_leg', (0.07, 0.42, 0.45), (bx + dx, by, cz), dark, base=True))
    fpx, fpy = HEAD_X - 0.5, HEAD_HALF - 0.5
    parts.append(L.tube('flagpole', [(fpx, fpy, cz), (fpx, fpy, cz + 6.5)], [0.07, 0.04], C['white'], sides=5))
    parts.append(L.mesh('flag', [(fpx, fpy, cz + 6.4), (fpx, fpy, cz + 5.5), (fpx - 0.8, fpy - 0.12, cz + 5.45), (fpx - 1.5, fpy + 0.1, cz + 5.6), (fpx - 1.5, fpy + 0.1, cz + 6.45), (fpx - 0.8, fpy - 0.12, cz + 6.35)], [(0, 1, 2, 5), (5, 2, 3, 4)], C['blue'], fix_normals=False))

    # ---- лодки у причала ----
    def moor(o, Q, loc, rz, pier_side, fenders=True):
        """Поставить лодку на место, завести швартовы на причал, вывесить кранцы; записать её препятствие."""
        L.move(o, loc, rz); parts.append(o)
        ln = Q.length; r = Q.beam / 2 + 0.55; a = place((-(ln / 2 - r + 0.3), 0, 0), loc, rz); b = place((ln / 2 - r + 0.3, 0, 0), loc, rz); solids.append((a.x, a.y, b.x, b.y, r))
        s = -1 if (loc[1] > 0) == (math.cos(rz) > 0) else 1                                      # каким бортом лодка стоит к причалу
        for xx in (ln * 0.4, -ln * 0.42):
            p = place(Q.edge(xx, s, 0.2, 0.06), loc, rz); q = Vector((p.x + (2.2 if xx * math.cos(rz) > 0 else -2.2), pier_side * (HALF_W - 0.45), DECK_Z + 0.14))
            parts.append(line('mooring', p, q, 0.022, C['rope'], sag=0.18))
        if fenders:
            for xx in (-ln * 0.22, ln * 0.02, ln * 0.24):
                p = place(Q.edge(xx, s, -0.1, 0.0), loc, rz); parts.append(L.cyl('fender', 0.11, 0.11, 0.5, (p.x, p.y, p.z - 0.62), C['white'], sides=6)); parts.append(line('fender_line', p + Vector((0, 0, 0.1)), p + Vector((0, 0, -0.12)), 0.012))
    gap = HALF_W + 0.55
    o, Q = yacht('yacht1', 10.4, 3.1, C['white'], C['blue'], C['blue'], rnd, wheel=True); moor(o, Q, (33.0, -(gap + 1.55), 0), 0.0, -1)
    o, Q = yacht('yacht2', 8.3, 2.7, L.mix(C['cream'], C['white'], 0.4), C['red'], L.shade(C['red'], 0.9), rnd, lit=True); moor(o, Q, (57.5, gap + 1.35, 0), math.pi, 1)
    o, Q = yacht('yacht3', 12.0, 3.5, L.shade(C['blue'], 1.25), L.shade(C['rust'], 0.8), C['cream'], rnd, wheel=True); moor(o, Q, (88.0, -(gap + 1.75), 0), 0.03, -1)
    o, Q = yacht('yacht4', 7.2, 2.45, C['white'], C['green'], C['green'], rnd); moor(o, Q, (102.0, gap + 1.23, 0), 0.0, 1)
    o, Q = fishboat('fish1', 9.2, L.shade(C['blue'], 1.5), C['white'], rnd, house_aft=True, lit=True); moor(o, Q, (19.5, gap + Q.beam / 2, 0), math.pi, 1)
    o, Q = fishboat('fish2', 8.0, C['green'], C['yellow'], rnd, house_aft=False); moor(o, Q, (66.0, -(gap + Q.beam / 2), 0), 0.0, -1)
    o, Q = fishboat('fish3', 7.6, L.shade(C['red'], 0.95), C['white'], rnd, house_aft=True); L.move(o, (HEAD_X + 0.55 + Q.beam / 2, 0.5, 0), math.pi / 2); parts.append(o)
    r = Q.beam / 2 + 0.55; solids.append((HEAD_X + 0.55 + Q.beam / 2, 0.5 - (Q.length / 2 - r + 0.3), HEAD_X + 0.55 + Q.beam / 2, 0.5 + (Q.length / 2 - r + 0.3), r))
    for yy in (-2.6, 3.4): parts.append(line('mooring', (HEAD_X + 0.75, yy, 1.35), (HEAD_X + 0.3, yy + (0.4 if yy > 0 else -0.6), 2.3), 0.022, C['rope'], sag=0.1))
    o, Q = rowboat('row1', L.shade(C['red'], 1.1), rnd); L.move(o, (48.2, -(HALF_W + 1.25), 0), 0.12); parts.append(o); solids.append((47.2, -(HALF_W + 1.25), 49.2, -(HALF_W + 1.1), 1.3))
    parts.append(line('painter', (49.95, -(HALF_W + 1.0), 0.5), (48.0, -(HALF_W - 0.4), DECK_Z + 0.1), 0.018, sag=0.25))
    o, Q = rowboat('row2', L.mix(C['white'], C['green'], 0.4), rnd, 3.3); L.move(o, (8.5, -(HALF_W + 1.15), 0), math.pi - 0.1); parts.append(o); solids.append((7.6, -(HALF_W + 1.15), 9.4, -(HALF_W + 1.2), 1.3))
    parts.append(line('painter', (6.95, -(HALF_W + 1.0), 0.45), (9.0, -(HALF_W + 0.3), 2.2), 0.018, sag=0.2))

    node = L.group(parts, 'pier')
    L.finish(node, ao_radius=3.0, wet_z=(-0.5, 0.75))
    # препятствия: ножка причала со сходней, головка, каждая лодка своим отрезком
    solids = [(X0 - 6.5, 0, X1 + 1.0, 0, HALF_W + 0.95), (X1 + 3.5, -(HEAD_HALF - 3.6), X1 + 3.5, HEAD_HALF - 3.6, 5.0)] + solids
    views = [((60, -70, 26), (55, 0, 2), 32), ((124, -34, 9), (96, 0, 3), 38), ((-22, -14, 6), (25, 2, 2.5), 40), ((45, -17, 4.2), (32, -3, 2.2), 40), ((14, 19, 5.5), (22, 6, 2), 40), ((134, 8, 5), (116, 0, 2.5), 40), ((76, -15, 3.5), (66, -5, 2), 42)]
    return {'nodes': {'pier': node}, 'solids': {'pier': solids}, 'views': {'pier': views}}
