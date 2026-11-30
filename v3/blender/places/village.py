"""Посёлок: четыре дома и церковь с колокольней. Каждый дом — отдельный узел, игра расставляет их копии по склону.

Начало координат узла — середина пятна застройки на уровне земли, конёк вдоль x. Дома стоят на склоне, поэтому
каменный фундамент уходит вниз до z = −2.5. Окна светятся в сумерках (альфа 0.5), часть окон тёмная.
Дома лёгкие, до 1300 треугольников: в посёлке их три с половиной десятка.
"""
import math, random
import places_lib as L
from places_lib import C

OCHRE = L.shade(L.mix(C['cream'], C['yellow'], 0.4), 1.12)
PINK = L.shade(L.mix(C['cream'], C['roof'], 0.2), 1.15)
CREAM = L.shade(L.mix(C['cream'], C['white'], 0.25), 1.1)

def win(w, h, loc, rz=0.0, frame=C['white'], shutters=None, lit=True, sill=True):
    """Лёгкое окно: рама-подложка и стекло. Смотрит по −y до поворота rz, loc — центр."""
    p = [L.box('win_frame', (w + 0.18, 0.06, h + 0.18), (0, 0, 0), frame), L.box('win_glass', (w, 0.1, h), (0, -0.02, 0), C['glass'] if lit else L.shade(C['blue'], 0.6), L.GLOW_WINDOW if lit else 1.0)]
    if sill: p.append(L.box('win_sill', (w + 0.3, 0.16, 0.07), (0, -0.06, -h / 2 - 0.1), frame))
    if shutters is not None:
        for s in (-1, 1): p.append(L.box('shutter', (w * 0.46, 0.05, h + 0.06), (s * w * 0.78, -0.03, 0), shutters))
    return L.move(L.group(p, 'win'), loc, rz)

def door(w, h, loc, rz=0.0, rgb=C['wood_dark'], frame=C['white']):
    p = [L.box('door_frame', (w + 0.22, 0.07, h + 0.12), (0, 0, h / 2 + 0.05), frame), L.box('door', (w, 0.1, h), (0, -0.03, h / 2), rgb), L.box('door_step', (w + 0.7, 0.6, 0.18), (0, -0.36, -0.06), C['stone_light'])]
    return L.move(L.group(p, 'door'), loc, rz)

def chimney(x, y, z0, z1, rgb=C['stone_light'], w=0.7):
    return [L.tint(L.box('chimney', (w, w, z1 - z0), (x, y, z0), rgb, base=True), 0.12, 1.5), L.box('chimney_cap', (w + 0.2, w + 0.2, 0.12), (x, y, z1 + 0.06), C['stone_dark']),
            L.box('chimney_pot', (0.26, 0.26, 0.32), (x, y, z1 + 0.28), L.shade(C['roof'], 0.9))]

def dormer(x, y, z, wall, roof, rz=0.0, frame=C['white'], lit=True):
    """Слуховое окно на скате: домик с окном, смотрит по −y до поворота rz. (x, y, z) — середина его низа у переднего края."""
    p = [L.box('dormer', (1.5, 1.7, 1.25), (0, 0.85, 0), wall, base=True), L.gable('dormer_roof', 1.75, 1.5, 0.6, (0, 0.85, 1.25), roof, rz=math.pi / 2, over=0.14, thick=0.08, wall_rgb=wall),
         win(0.8, 0.85, (0, -0.04, 0.65), frame=frame, lit=lit, sill=False)]
    return L.move(L.group(p, 'dormer'), (x, y, z), rz)

def shell(w, d, wall_h, roof_h, wall, roof, seed, base=C['stone'], plinth=None, over=0.45):
    """Коробка дома: фундамент, стены, крыша с фронтонами и коньком. Возвращает детали и высоту карниза."""
    z0 = 0.35; zt = z0 + wall_h; p = []
    p.append(L.tint(L.box('found', (w + 0.3, d + 0.3, 2.85), (0, 0, -2.5), base, base=True), 0.14, 0.9, seed=seed))
    p.append(L.tint(L.box('walls', (w, d, wall_h), (0, 0, z0), wall, base=True), 0.07, 0.5, seed=seed + 1))
    if plinth is not None: p.append(L.tint(L.box('plinth', (w + 0.1, d + 0.1, 1.0), (0, 0, z0), plinth, base=True), 0.12, 1.2, seed=seed + 2))
    p.append(L.tint(L.gable('roof', w, d, roof_h, (0, 0, zt), roof, over=over, wall_rgb=wall), 0.16, 1.3, seed=seed + 3))
    p.append(L.box('ridge', (w + 2 * over + 0.1, 0.3, 0.14), (0, 0, zt + roof_h + 0.2), L.shade(roof, 0.72)))
    for s in (-1, 1): p.append(L.box('eave', (w + 2 * over, 0.12, 0.16), (0, s * (d / 2 + over - 0.02), zt - over * roof_h / (d / 2) + 0.02), C['white']))
    return p, z0, zt

def house_a():
    """Полтора этажа, белёные стены, черепица, два слуховых окна, зелёные ставни."""
    W, D, WH, RH = 9.0, 7.0, 3.3, 3.2; rnd = random.Random(1)
    p, z0, zt = shell(W, D, WH, RH, C['white'], C['roof'], 10)
    for x in (-3.0, 3.0): p.append(win(1.0, 1.25, (x, -D / 2 - 0.03, z0 + 1.75), shutters=C['green'], lit=x < 0))
    p.append(door(1.0, 2.05, (0.2, -D / 2 - 0.03, z0), rgb=C['green']))
    for x in (-3.0, 0.0, 3.0): p.append(win(1.0, 1.25, (x, D / 2 + 0.03, z0 + 1.75), rz=math.pi, shutters=C['green'], lit=x > 0))
    for s in (-1, 1):
        p.append(win(0.9, 1.1, (s * (W / 2 + 0.03), 0, z0 + 1.75), rz=s * math.pi / 2, lit=s > 0)); p.append(win(0.8, 1.0, (s * (W / 2 + 0.03), 0, zt + 1.3), rz=s * math.pi / 2, lit=s < 0, sill=False))
    for x in (-2.2, 2.2): p.append(dormer(x, -D / 2 + 1.0, zt + RH * 0.32, C['white'], C['roof'], lit=x > 0))
    p += chimney(-2.6, 0.9, zt + RH * 0.55, zt + RH + 1.0)
    p.append(L.box('bench', (1.6, 0.4, 0.08), (2.9, -D / 2 - 0.45, z0 + 0.45), C['wood']));
    for x in (2.25, 3.55): p.append(L.box('bench_leg', (0.08, 0.36, 0.45), (x, -D / 2 - 0.45, z0), C['wood_dark'], base=True))
    return p

def house_b():
    """Два этажа, кремовые стены, шифер, балкон, лавка внизу."""
    W, D, WH, RH = 12.0, 8.0, 5.9, 2.7
    p, z0, zt = shell(W, D, WH, RH, CREAM, C['roof_dark'], 20, plinth=L.mix(C['stone_light'], C['cream'], 0.4))
    p.append(L.box('belt', (W + 0.16, D + 0.16, 0.16), (0, 0, z0 + 2.95), C['white']))
    for f, zz in ((0, z0 + 1.75), (1, z0 + 4.55)):
        for i, x in enumerate((-4.4, -1.5, 1.5, 4.4)):
            if f == 0 and i in (1, 2): continue
            if f == 1 and i in (1, 2): p.append(win(1.0, 1.9, (x, -D / 2 - 0.03, zz - 0.25), lit=i == 1, sill=False)); continue        # балконные двери
            p.append(win(1.05, 1.4, (x, -D / 2 - 0.03, zz), shutters=C['blue'], lit=(i + f) % 2 == 0))
        for i, x in enumerate((-4.4, -1.5, 1.5, 4.4)): p.append(win(1.05, 1.4, (x, D / 2 + 0.03, zz), rz=math.pi, lit=(i + f) % 3 == 0))
        for s in (-1, 1): p.append(win(0.95, 1.3, (s * (W / 2 + 0.03), 1.2, zz), rz=s * math.pi / 2, lit=(f == 1) == (s > 0)))
    p.append(win(3.4, 1.7, (0, -D / 2 - 0.03, z0 + 1.65), frame=C['wood_dark'], lit=True, sill=False))           # витрина лавки
    p.append(door(1.0, 2.1, (2.9, -D / 2 - 0.03, z0), rgb=C['wood_dark'], frame=C['wood_dark']))
    p.append(L.box('awning', (4.2, 1.2, 0.07), (0, -D / 2 - 0.6, z0 + 2.75), C['red'], rot=[('X', -0.3)]))
    p.append(L.box('balcony', (4.6, 1.1, 0.14), (0, -D / 2 - 0.55, z0 + 3.1), C['stone_light']))
    bz = z0 + 3.17; pts = [(-2.25, -D / 2 - 0.06, bz), (-2.25, -D / 2 - 1.05, bz), (2.25, -D / 2 - 1.05, bz), (2.25, -D / 2 - 0.06, bz)]
    p.append(L.railing('balcony_rail', pts, h=0.95, post=0.03, rail=0.025, rgb=C['iron'], rails=2, step=1.15, sides=4))
    p += chimney(-3.6, 0.0, zt + RH * 0.6, zt + RH + 1.1); p += chimney(3.9, -1.0, zt + RH * 0.45, zt + RH + 0.9)
    return p

def house_c():
    """Домик с крыльцом: охристые стены, черепица, навес на столбах, поленница."""
    W, D, WH, RH = 8.0, 6.5, 2.9, 2.5
    p, z0, zt = shell(W, D, WH, RH, OCHRE, L.shade(C['roof'], 0.85), 30)
    p.append(door(0.95, 2.0, (-1.4, -D / 2 - 0.03, z0), rgb=C['blue']))
    for x in (1.6,): p.append(win(1.3, 1.2, (x, -D / 2 - 0.03, z0 + 1.6), shutters=C['white'], lit=True))
    for x in (-2.2, 2.2): p.append(win(1.0, 1.2, (x, D / 2 + 0.03, z0 + 1.6), rz=math.pi, lit=x < 0))
    for s in (-1, 1): p.append(win(0.9, 1.1, (s * (W / 2 + 0.03), -0.3, z0 + 1.6), rz=s * math.pi / 2, lit=s < 0))
    p.append(win(0.7, 0.7, (W / 2 + 0.03, 0, zt + 1.0), rz=math.pi / 2, lit=False, sill=False))
    # крыльцо: помост, навес, столбы, перила
    px = -1.4; p.append(L.planks('porch', 3.6, 1.7, (px, -D / 2 - 0.88, z0 + 0.02), plank=0.45, rgb=C['wood_old'], seed=3))
    p.append(L.box('porch_roof', (4.0, 2.2, 0.1), (px, -D / 2 - 0.95, zt - 0.32), L.shade(C['roof'], 0.8), rot=[('X', 0.24)]))
    for x in (px - 1.7, px + 1.7): p.append(L.box('porch_post', (0.12, 0.12, WH - 0.55), (x, -D / 2 - 1.62, z0), C['white'], base=True))
    p.append(L.box('porch_rail', (1.5, 0.07, 0.07), (px + 0.95, -D / 2 - 1.62, z0 + 0.9), C['white'])); p.append(L.box('porch_base', (3.7, 1.8, 0.5), (px, -D / 2 - 0.88, z0 - 0.5), C['stone'], base=True))
    for k in range(2): p.append(L.box('porch_step', (1.3, 0.35, 0.18), (px - 0.9, -D / 2 - 1.95 - 0.35 * k, z0 - 0.2 - 0.18 * k), C['stone_light']))
    p += chimney(2.3, 0.6, zt + RH * 0.5, zt + RH + 0.9, rgb=L.shade(C['roof'], 1.1))
    p.append(L.tint(L.box('woodpile', (2.4, 0.6, 1.1), (W / 2 - 1.5, D / 2 + 0.4, z0 - 0.05), C['wood_light'], base=True), 0.3, 4.0)); p.append(L.box('woodpile_roof', (2.7, 0.9, 0.06), (W / 2 - 1.5, D / 2 + 0.45, z0 + 1.15), C['roof_dark'], rot=[('X', -0.2)]))
    return p

def house_d():
    """Большой дом углом: два крыла под своими крышами, слуховые окна, ворота сарая, розоватая штукатурка."""
    W, D, WH, RH = 14.0, 6.2, 3.5, 2.6
    p, z0, zt = shell(W, D, WH, RH, PINK, C['roof'], 40, plinth=C['stone'])
    for q in p: L.move(q, (0, 0.9, 0))                                       # главное крыло сдвинуто к северу, поперечное выходит вперёд
    y0 = 0.9 - D / 2; y1 = 0.9 + D / 2
    # поперечное крыло у восточного конца: конёк вдоль y
    cw, cd = 6.0, 8.0; cx = W / 2 - cw / 2; cy = y1 - cd / 2
    p.append(L.tint(L.box('wing_found', (cw + 0.3, cd + 0.3, 2.85), (cx, cy, -2.5), C['stone'], base=True), 0.14, 0.9, seed=41))
    p.append(L.tint(L.box('wing', (cw, cd, WH), (cx, cy, z0), PINK, base=True), 0.07, 0.5, seed=42))
    p.append(L.tint(L.box('wing_plinth', (cw + 0.1, cd + 0.1, 1.0), (cx, cy, z0), C['stone'], base=True), 0.12, 1.2, seed=43))
    p.append(L.tint(L.gable('wing_roof', cd, cw, RH + 0.15, (cx, cy, zt), C['roof'], rz=math.pi / 2, over=0.45, wall_rgb=PINK), 0.16, 1.3, seed=44))
    p.append(L.box('wing_ridge', (0.3, cd + 1.0, 0.14), (cx, cy, zt + RH + 0.35), L.shade(C['roof'], 0.72)))
    yf = cy - cd / 2
    p.append(win(1.2, 1.4, (cx, yf - 0.03, z0 + 1.8), shutters=C['wood_dark'], lit=True)); p.append(win(0.8, 0.9, (cx, yf - 0.03, zt + 1.05), lit=False, sill=False))
    p.append(win(1.0, 1.3, (W / 2 + 0.03, cy - 1.8, z0 + 1.8), rz=math.pi / 2, lit=False)); p.append(win(1.0, 1.3, (W / 2 + 0.03, cy + 1.8, z0 + 1.8), rz=math.pi / 2, lit=True))
    # главное крыло: окна, дверь, ворота сарая в западном конце
    for i, x in enumerate((-2.2, 0.6)): p.append(win(1.0, 1.3, (x, y0 - 0.03, z0 + 1.8), shutters=C['wood_dark'], lit=i == 0))
    p.append(door(1.0, 2.05, (2.6, y0 - 0.03, z0), rgb=C['wood_dark']))
    p.append(L.tint(L.box('barn_door', (2.6, 0.1, 2.6), (-5.2, y0 - 0.04, z0 + 1.3), C['wood'], rot=None), 0.15, 2.0)); p.append(L.box('barn_lintel', (3.0, 0.14, 0.22), (-5.2, y0 - 0.05, z0 + 2.72), C['wood_dark']))
    p.append(L.tube('barn_x', [(-6.4, y0 - 0.1, z0 + 0.1), (-4.0, y0 - 0.1, z0 + 2.5)], 0.045, C['wood_dark'], sides=4)); p.append(L.tube('barn_x', [(-6.4, y0 - 0.1, z0 + 2.5), (-4.0, y0 - 0.1, z0 + 0.1)], 0.045, C['wood_dark'], sides=4))
    for i, x in enumerate((-5.0, -2.0, 1.0, 4.6)): p.append(win(1.0, 1.3, (x, y1 + 0.03, z0 + 1.8), rz=math.pi, lit=i % 2 == 1))
    p.append(win(0.9, 1.2, (-W / 2 - 0.03, 0.9, z0 + 1.8), rz=-math.pi / 2, lit=False)); p.append(win(0.8, 0.9, (-W / 2 - 0.03, 0.9, zt + 1.05), rz=-math.pi / 2, lit=True, sill=False))
    for x in (-4.2, -0.8): p.append(dormer(x, y0 + 0.9, zt + RH * 0.3, PINK, C['roof'], lit=x < -2))
    p += chimney(-1.6, 1.6, zt + RH * 0.6, zt + RH + 1.0); p += chimney(cx + 1.2, cy + 1.0, zt + RH * 0.5, zt + RH + 1.1)
    return p

def church():
    """Церковь: неф вдоль x, колокольня со шпилем на западном конце, полукруглая апсида на восточном."""
    p = []; WALL = C['white']; z0 = 0.4; NL, NW, NH, RH = 18.0, 10.0, 8.0, 5.0; nx = 0.5; zt = z0 + NH
    p.append(L.tint(L.box('found', (NL + 6.5, NW + 0.6, 3.0), (nx - 2.2, 0, -2.5), C['stone'], base=True), 0.14, 0.8, seed=1))
    p.append(L.tint(L.box('nave', (NL, NW, NH), (nx, 0, z0), WALL, base=True), 0.06, 0.4, seed=2)); p.append(L.tint(L.box('nave_plinth', (NL + 0.2, NW + 0.2, 1.1), (nx, 0, z0), C['stone_light'], base=True), 0.12, 1.0, seed=3))
    p.append(L.tint(L.gable('nave_roof', NL, NW, RH, (nx, 0, zt), C['roof_dark'], over=0.4, wall_rgb=WALL), 0.14, 1.0, seed=4)); p.append(L.box('nave_ridge', (NL + 0.9, 0.3, 0.16), (nx, 0, zt + RH + 0.2), L.shade(C['roof_dark'], 0.7)))
    xs = [nx - NL / 2 + 1.8 + 3.6 * k for k in range(5)]
    for s in (-1, 1):
        for k in range(6):                                                  # контрфорсы
            x = nx - NL / 2 + 3.6 * k; p.append(L.box('buttress', (0.75, 1.1, 5.6), (x, s * (NW / 2 + 0.5), z0), C['stone_light'], base=True, taper=(1.0, 0.45)))
        for i, x in enumerate(xs):                                          # стрельчатые окна: прямоугольник и остриё
            lit = (i + (s > 0)) % 2 == 0; col = C['glass'] if lit else L.shade(C['blue'], 0.6); al = L.GLOW_WINDOW if lit else 1.0
            p.append(L.box('lancet_frame', (1.2, 0.08, 3.5), (x, s * (NW / 2 + 0.03), z0 + 4.1), C['stone_light']))
            p.append(L.box('lancet', (0.9, 0.12, 3.2), (x, s * (NW / 2 + 0.04), z0 + 4.1), col, al))
            p.append(L.box('lancet_tip', (0.66, 0.12, 0.66), (x, s * (NW / 2 + 0.04), z0 + 5.72), col, al, rot=[('Y', math.pi / 4)]))
    ax = nx + NL / 2                                                        # апсида
    p.append(L.tint(L.cyl('apse', 4.2, 4.2, NH - 1.2, (ax, 0, z0), WALL, sides=14), 0.06, 0.4)); p.append(L.cyl('apse_roof', 4.6, 0.05, 3.6, (ax, 0, z0 + NH - 1.2), C['roof_dark'], sides=14))
    for k in (-1, 0, 1):
        a = k * 0.75; p.append(L.box('apse_win', (0.12, 0.8, 2.6), (ax + 4.2 * math.cos(a), 4.2 * math.sin(a), z0 + 3.6), C['glass'], L.GLOW_WINDOW, rz=a))
    # колокольня: три яруса с поясками, проёмы звонницы, часы, шпиль с крестом
    tx = nx - NL / 2 - 1.2; TH = 21.6; T = 5.2
    p.append(L.tint(L.box('tower', (T, T, TH), (tx, 0, z0), WALL, base=True, taper=(0.93, 0.93)), 0.06, 0.4, seed=5)); p.append(L.tint(L.box('tower_plinth', (T + 0.3, T + 0.3, 1.4), (tx, 0, z0), C['stone_light'], base=True), 0.12, 1.0))
    for zz, k in ((z0 + 8.0, 0.975), (z0 + 15.0, 0.95), (z0 + TH - 0.2, 0.94)): p.append(L.box('string', (T * k + 0.3, T * k + 0.3, 0.3), (tx, 0, zz), C['stone_light']))
    hw = lambda z: T / 2 * (1 - 0.07 * (z - z0) / TH)                       # полуширина сужающейся башни на высоте z
    for sx in (-1, 1):
        for sy in (-1, 1): p.append(L.box('quoin', (0.5, 0.5, TH - 0.4), (tx + sx * (T / 2 - 0.12), sy * (T / 2 - 0.12), z0), C['stone_light'], base=True, taper=(1.0, 1.0), rot=None))
    for i in range(4):
        a = i * math.pi / 2; r = hw(z0 + 18.5) - 0.03; cxp, cyp = tx + r * math.cos(a), r * math.sin(a)
        p.append(L.box('belfry', (0.14, 1.5, 3.2), (cxp, cyp, z0 + 18.2), C['black'], rz=a)); p.append(L.box('belfry_top', (0.14, 1.06, 1.06), (cxp, cyp, z0 + 19.8), C['black'], rz=a, rot=[('X', math.pi / 4)]))
        for k in range(4): p.append(L.box('louvre', (0.24, 1.5, 0.08), (cxp, cyp, z0 + 17.1 + 0.7 * k), C['stone_light'], rz=a))
        if i != 0: p.append(L.cyl('clock', 0.95, 0.95, 0.1, (tx + (hw(z0 + 12.3) + 0.02) * math.cos(a), (hw(z0 + 12.3) + 0.02) * math.sin(a), z0 + 12.3), C['brass'], sides=12, rot=[('Y', math.pi / 2)], rz=a, base=False))
        p.append(win(0.8, 1.6, (tx + T * 0.495 * math.cos(a), T * 0.495 * math.sin(a), z0 + 5.4), rz=a + math.pi / 2, frame=C['stone_light'], lit=i % 2 == 0, sill=False))
    wx = tx - T / 2                                                         # западный вход: арка, дверь, круглое окно над ней
    p.append(L.box('portal', (0.3, 2.6, 3.6), (wx - 0.1, 0, z0), C['stone_light'], base=True)); p.append(L.box('portal_tip', (0.3, 1.84, 1.84), (wx - 0.1, 0, z0 + 3.6), C['stone_light'], rot=[('X', math.pi / 4)]))
    p.append(L.box('west_door', (0.16, 1.8, 3.0), (wx - 0.22, 0, z0), C['wood_dark'], base=True)); p.append(L.box('west_door_tip', (0.16, 1.27, 1.27), (wx - 0.22, 0, z0 + 3.0), C['wood_dark'], rot=[('X', math.pi / 4)]))
    p.append(L.cyl('rose_frame', 1.25, 1.25, 0.14, (wx - 0.04, 0, z0 + 7.2), C['stone_light'], sides=14, rot=[('Y', math.pi / 2)], base=False)); p.append(L.cyl('rose', 1.0, 1.0, 0.2, (wx - 0.06, 0, z0 + 7.2), C['glass'], L.GLOW_WINDOW, sides=14, rot=[('Y', math.pi / 2)], base=False))
    for k in range(3): p.append(L.box('west_step', (0.5, 3.4 + 0.6 * k, 0.2), (wx - 0.5 - 0.5 * k, 0, z0 - 0.2 * (k + 1)), C['stone_light'], base=True))
    SPIRE = L.mix(C['green'], C['steel'], 0.3); zs = z0 + TH
    p.append(L.tint(L.cyl('spire', T * 0.93 * 0.72, 0.06, 10.6, (tx, 0, zs), SPIRE, sides=4, rz=math.pi / 4), 0.1, 0.8))
    for sx in (-1, 1):
        for sy in (-1, 1): p.append(L.cyl('pinnacle', 0.36, 0.02, 2.0, (tx + sx * T * 0.42, sy * T * 0.42, zs), SPIRE, sides=4, rz=math.pi / 4))
    p.append(L.sphere('orb', 0.26, (tx, 0, zs + 10.75), C['brass'], sub=1)); p.append(L.box('cross_v', (0.1, 0.1, 1.5), (tx, 0, zs + 10.9), C['brass'], base=True)); p.append(L.box('cross_h', (0.1, 0.85, 0.1), (tx, 0, zs + 11.95), C['brass']))
    return p

def build():
    nodes = {}; views = {}
    for name, fn, r in (('house_a', house_a, 4.0), ('house_b', house_b, 4.0), ('house_c', house_c, 3.5), ('house_d', house_d, 4.0), ('church', church, 6.0)):
        o = L.group(fn(), name); L.finish(o, wet=False, ao_radius=r); nodes[name] = o
        views[name] = [((-13, -17, 9), (0, 0, 3.5), 35)] if name != 'church' else [((-34, -30, 14), (-2, 0, 13), 35), ((24, -30, 10), (2, 0, 8), 35)]
    return {'nodes': nodes, 'solids': {}, 'views': views}
