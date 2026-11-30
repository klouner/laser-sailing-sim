"""Затонувшая шхуна: деревянный двухмачтовый корпус лежит на правом борту с дифферентом на корму.

Над водой нос, левый борт и наклонённая палуба у носа; корма и середина под самой поверхностью. Мачты целы и торчат
под углом: грот-мачта поднимается над водой метров на семнадцать. Фок-стеньга сломана и висит на снастях, гафель упал.

Начало координат — середина корпуса на воде, нос смотрит по +x. Палуба наклонена в сторону −y.
Судно сначала собирается на ровном киле в своих осях (x к носу, y на левый борт, z вверх, z = 0 — прежняя ватерлиния),
потом вся сборка кренится, получает дифферент и притапливается.
"""
import math, random
import numpy as np
from mathutils import Vector
import places_lib as L
from places_lib import C

LEN, BEAM, DEPTH, DRAFT, SHEER, STERN, BOW = 26.0, 6.2, 3.7, 2.3, 1.0, 0.5, 0.8
HEEL, TRIM, SINK = math.radians(28), math.radians(6.5), 1.75
BULWARK = 0.78

# те же формулы обводов, что у L.hull: по ним ставится всё, что стоит на палубе и висит на борту
def U(x): return L.clamp((x + LEN / 2) / LEN)
def half(u):
    um = 0.45
    if u >= um: return BEAM / 2 * max(0.012, 1 - ((u - um) / (1 - um)) ** (1.5 + BOW))
    return BEAM / 2 * (STERN + (1 - STERN) * (1 - ((um - u) / um) ** 2))
def keel(u): return -DRAFT * (1 - 0.9 * L.smooth(0.72, 1.0, u)) * (1 - 0.35 * L.smooth(0.25, 0.0, u))
def gun(u): return DEPTH - DRAFT + SHEER * (max(0, u - 0.4) / 0.6) ** 2 + SHEER * 0.3 * (max(0, 0.4 - u) / 0.4) ** 2
def side(x, s, sgn=1, out=0.0):
    """Точка на обшивке: s = 0 киль .. 1 планширь, sgn = +1 левый борт. out — отступ наружу."""
    u = U(x); hb = max(0.01, half(u)); zk = keel(u); zg = gun(u); ph = s * math.pi / 2
    return Vector((x, sgn * (hb * math.sin(ph) ** 0.75 + out), zk + (zg - zk) * (1 - math.cos(ph) ** 1.6)))
def deck(x, y=0.0):
    """Высота палубы в точке: у бортов по планширю, к середине выгнута."""
    u = U(x); hb = max(0.05, half(u)); return gun(u) + 0.08 * hb * (1 - min(1.0, abs(y) / hb))

def spar(name, a, b, r0, r1, rgb, sides=7, n=4):
    """Рангоутное дерево: труба от a к b, сужается от r0 к r1."""
    a, b = Vector(a), Vector(b); return L.tube(name, [a.lerp(b, k / n) for k in range(n + 1)], [L.lerp(r0, r1, k / n) for k in range(n + 1)], rgb, sides=sides)

def line(name, a, b, r=0.028, rgb=C['rope'], sag=0.0, n=1, drop=None):
    """Снасть от a к b; sag — провис в метрах; drop — конец оборван: снасть идёт от a и свисает вниз на drop метров."""
    a, b = Vector(a), Vector(b)
    if drop is not None:
        mid = a.lerp(b, 0.25); pts = [a, mid + Vector((0, 0, -drop * 0.35)), Vector((mid.x, mid.y, a.z - drop))]
        return L.tube(name, pts, r, rgb, sides=3)
    if sag: n = max(n, 4)
    return L.tube(name, [a.lerp(b, k / n) + Vector((0, 0, -sag * 4 * (k / n) * (1 - k / n))) for k in range(n + 1)], r, rgb, sides=3)

def build():
    rnd = random.Random(5); parts = []
    tar = L.mix(C['wood_dark'], C['wood_old'], 0.3); paint = L.mix(C['green'], C['wood_old'], 0.55); anti = L.shade(L.mix(C['rust'], C['red'], 0.35), 0.7)
    old = C['wood_old']; grey = L.mix(C['wood_old'], C['stone_light'], 0.45)

    # ---- корпус с палубой ----
    hull = L.hull('hull', LEN, BEAM, DEPTH, tar, draft=DRAFT, stations=27, ribs=10, bow=BOW, stern=STERN, sheer=SHEER, deck=grey, bottom=anti, waterline=0.12)
    arr = L._colors(hull); pc = np.array(paint, np.float32)
    for i, v in enumerate(hull.data.vertices):                       # крашеный верхний пояс обшивки и разнотон досок
        u = U(v.co.x); top = gun(u)
        if abs(abs(v.co.y) - half(u)) < 0.4 and top - 0.75 < v.co.z < top + 0.01 and abs(v.co.y) > 0.3: arr[i, :3] = pc
    L._set_colors(hull, arr); L.tint(hull, 0.14, 0.7, seed=2)
    parts.append(hull)
    # привальный брус по обоим бортам
    for sgn in (1, -1):
        parts.append(L.tube('wale', [side(-12.9 + 25.6 * k / 24, 0.86, sgn, 0.05) for k in range(25)], 0.07, L.shade(tar, 1.5), sides=4))
        for s_ in (0.5, 0.62, 0.74):                                 # пазы обшивки: тонкие валики вдоль поясьев
            parts.append(L.tube('strake', [side(-12.8 + 25.5 * k / 26, s_, sgn, 0.02) for k in range(27)], 0.035, L.shade(tar, 0.7 if s_ > 0.55 else 1.3), sides=3))
    # настил палубы: доски вдоль судна, каждая своего тона
    NS, NX = 14, 30; V = []; F = []; cols = []
    for j in range(NS):
        k = 0.78 + 0.34 * rnd.random(); c = L.shade(L.mix(grey, old, rnd.random() * 0.6), k); base = len(V)
        for i in range(NX + 1):
            x = -12.75 + 25.4 * i / NX; hb = half(U(x)) * 0.96
            for f in (-1 + 2 * j / NS, -1 + 2 * (j + 1) / NS): y = f * hb; V.append((x, y, deck(x, y) + 0.035)); cols.append(c)
        for i in range(NX): a = base + 2 * i; F.append((a, a + 2, a + 3, a + 1))
    dk = L.mesh('deck_planks', V, F, fix_normals=False, sharp=80); a3 = np.ones((len(V), 4), np.float32); a3[:, :3] = np.array(cols, np.float32); L._set_colors(dk, a3)
    parts.append(L.tint(dk, 0.1, 0.9, seed=9))

    # ---- фальшборт: звенья с проломами, обломанный верх у проломов ----
    N = 44; gaps = {(-1, k) for k in range(15, 21)} | {(1, k) for k in range(5, 8)} | {(1, k) for k in range(30, 32)}
    def bw(sgn, k): return (sgn, k) not in gaps
    for sgn in (1, -1):
        for k in range(N):
            if not bw(sgn, k): continue
            x0 = -12.6 + 25.2 * k / N; x1 = -12.6 + 25.2 * (k + 1) / N
            h0 = BULWARK * (1.0 if bw(sgn, k - 1) or k == 0 else 0.35 + 0.3 * rnd.random()); h1 = BULWARK * (1.0 if bw(sgn, k + 1) or k == N - 1 else 0.3 + 0.35 * rnd.random())
            V = []
            for x, h in ((x0, h0), (x1, h1)):
                p = side(x, 1.0, sgn); q = side(x, 1.0, sgn, -0.11)
                V += [p, q, q + Vector((0, 0, h)), p + Vector((0, 0, h))]
            F = [(0, 4, 7, 3), (1, 2, 6, 5), (3, 7, 6, 2), (0, 1, 5, 4), (0, 3, 2, 1), (4, 5, 6, 7)]
            seg = L.mesh('bulwark', V, F, paint, sharp=50); a2 = L._colors(seg); k2 = 0.8 + 0.35 * rnd.random()
            for i in range(8): a2[i, :3] = np.array(L.shade(old if i % 4 >= 2 and rnd.random() < 0.5 else paint, k2), np.float32)
            L._set_colors(seg, a2); parts.append(seg)
        # планширь поверх целых участков
        run = []
        for k in range(N + 1):
            ok = bw(sgn, k if k < N else N - 1) and bw(sgn, max(0, k - 1))
            if ok: run.append(side(-12.6 + 25.2 * k / N, 1.0, sgn, -0.05) + Vector((0, 0, BULWARK + 0.03)))
            if (not ok or k == N) and len(run) > 1: parts.append(L.tube('caprail', run, [0.09] * len(run), L.shade(old, 0.95), sides=4)); run = []
            elif not ok: run = []
    # обломки стоек в проломах
    for sgn, k in sorted(gaps):
        if rnd.random() < 0.6:
            x = -12.6 + 25.2 * (k + 0.5) / N; p = side(x, 1.0, sgn, -0.06); parts.append(L.box('stanchion', (0.12, 0.12, 0.25 + 0.5 * rnd.random()), p, old, base=True, rz=rnd.random()))

    # ---- палуба: рубка, люки, брашпиль, штурвал ----
    hx = -7.2; hz = deck(hx)
    hp = [L.tint(L.box('house', (4.4, 2.9, 1.75), (0, 0, -0.1), L.mix(C['white'], old, 0.45), base=True), 0.16, 1.2, seed=3),
          L.tint(L.box('house_roof', (4.9, 3.4, 0.14), (0, 0, 1.72), grey), 0.1, 1.5),
          L.box('house_door', (0.08, 0.8, 1.45), (2.22, 0.5, 0.75), C['wood_dark']), L.box('skylight', (1.3, 0.9, 0.3), (-0.6, 0, 1.92), old)]
    for sgn in (1, -1):
        for xx in (-1.2, 0.2, 1.4): hp.append(L.cyl('port', 0.19, 0.19, 0.06, (xx, sgn * 1.46, 1.05), C['black'], sides=8, rot=[('X', math.pi / 2)], base=False))
    parts.append(L.move(L.group(hp, 'house'), (hx, 0, hz)))
    # грузовой люк открыт: комингс и чёрный провал, крышка съехала к борту
    mx = 1.4; mz = deck(mx)
    for (dx, dy, sx, sy) in ((0, 1.05, 2.9, 0.16), (0, -1.05, 2.9, 0.16), (1.37, 0, 0.16, 2.1), (-1.37, 0, 0.16, 2.1)): parts.append(L.box('coaming', (sx, sy, 0.5), (mx + dx, dy, mz - 0.06), old, base=True))
    parts.append(L.box('hold', (2.6, 1.95, 0.06), (mx, 0, mz + 0.12), C['black']))
    parts.append(L.planks('hatch_cover', 2.7, 2.0, (mx - 0.9, -2.0, mz + 0.42), rz=0.35, plank=0.34, rgb=old, seed=4, across=True))
    fx = 9.0; fz = deck(fx)
    parts.append(L.box('fore_hatch', (1.5, 1.4, 0.4), (fx, 0, fz - 0.05), old, base=True)); parts.append(L.planks('fore_cover', 1.6, 1.5, (fx, 0, fz + 0.4), plank=0.3, rgb=L.shade(old, 1.1), seed=7))
    wx = 10.9; wz = deck(wx)
    parts.append(L.cyl('windlass', 0.28, 0.28, 1.5, (wx, 0, wz + 0.5), C['rust'], sides=8, rot=[('X', math.pi / 2)], base=False))
    for sy in (-0.85, 0.85): parts.append(L.box('windlass_bitt', (0.25, 0.22, 0.95), (wx, sy, wz - 0.05), old, base=True))
    sx_ = -11.2; sz_ = deck(sx_)
    parts.append(L.box('binnacle', (0.4, 0.4, 1.0), (sx_ + 1.0, 0, sz_ - 0.05), old, base=True)); parts.append(L.box('wheel_box', (0.5, 1.1, 0.7), (sx_, 0, sz_ - 0.05), old, base=True))
    wheel = [L.tube('wheel', [(sx_ + 0.42, 0.5 * math.cos(k * math.pi / 5), sz_ + 0.9 + 0.5 * math.sin(k * math.pi / 5)) for k in range(11)], 0.035, C['wood_dark'], sides=4, caps=False)]
    for k in range(4): a = k * math.pi / 4; wheel.append(L.tube('spoke', [(sx_ + 0.42, -0.62 * math.cos(a), sz_ + 0.9 - 0.62 * math.sin(a)), (sx_ + 0.42, 0.62 * math.cos(a), sz_ + 0.9 + 0.62 * math.sin(a))], 0.022, C['wood_dark'], sides=3))
    parts += wheel

    # перевёрнутая шлюпка на палубе у левого борта, на кильблоках
    bz = deck(0.6, 2.0)
    parts.append(L.tint(L.hull('lifeboat', 4.6, 1.55, 0.72, L.mix(C['white'], old, 0.4), (0.6, 2.05, bz + 0.86), draft=0.0, stations=9, ribs=5, bottom=None, heel=math.pi), 0.15, 1.5, seed=6))
    for dx in (-1.2, 1.2): parts.append(L.box('chock', (0.18, 1.5, 0.16), (0.6 + dx, 2.05, bz + 0.02), old, base=True))
    parts.append(line('lashing', (0.0, 1.2, bz + 0.1), (0.0, 2.9, bz + 0.1), 0.02, sag=-0.22)); parts.append(line('lashing', (1.3, 1.2, bz + 0.1), (1.3, 2.9, bz + 0.1), 0.02, sag=-0.22))
    # шлюпбалки на левой раковине: над водой торчат их изогнутые верхушки с талями
    for dx in (-10.9, -8.9):
        b = side(dx, 1.0, 1, -0.25) + Vector((0, 0, BULWARK * 0.3)); pts = [b, b + Vector((0, 0.05, 1.6)), b + Vector((0, 0.35, 2.25)), b + Vector((0, 0.95, 2.5)), b + Vector((0, 1.3, 2.4))]
        parts.append(L.tube('davit', pts, 0.06, C['iron'], sides=5)); parts.append(line('fall', pts[-1], pts[-1] + Vector((0.05, 0.1, -2.6)), 0.018))
    # концы и обрывок сети свисают с высокого борта
    for dx in (3.2, 8.3, -5.6): parts.append(line('hanging', side(dx, 1.0, 1, 0.03) + Vector((0, 0, BULWARK)), side(dx + 0.4, 0.55, 1, 0.12), 0.022, sag=0.15))
    # ---- рангоут ----
    wood = L.mix(C['wood_light'], old, 0.6)
    fm = Vector((5.4, 0, 0)); mm = Vector((-2.4, 0, 0)); rake = -0.035                       # мачты чуть завалены к корме
    def up(base, h, dy=0.0): return Vector((base.x + rake * h, dy, deck(base.x) + h))
    FH, MH = 13.2, 14.6                                                                      # высота топов нижних мачт над палубой
    parts.append(spar('foremast', up(fm, -0.3), up(fm, FH + 0.8), 0.27, 0.19, wood, n=5))
    parts.append(spar('mainmast', up(mm, -0.3), up(mm, MH + 0.8), 0.28, 0.2, wood, n=5))
    for base in (fm, mm):                                                                    # кофель-планки у мачт и бугели на самих мачтах
        z = deck(base.x)
        for dx, dy in ((-0.75, -0.7), (-0.75, 0.7), (0.5, -0.7), (0.5, 0.7)): parts.append(L.box('fife_post', (0.13, 0.13, 0.95), (base.x + dx, dy, z - 0.05), old, base=True))
        for dx in (-0.75, 0.5): parts.append(L.box('fife_rail', (0.16, 1.7, 0.1), (base.x + dx, 0, z + 0.88), old))
        for dy in (-0.7, 0.7): parts.append(L.box('fife_rail', (1.4, 0.14, 0.1), (base.x - 0.12, dy, z + 0.88), old))
        for hh in (2.2, 4.4, 6.6, 8.8):
            c = up(base, hh); parts.append(L.tube('hoop', [c + Vector((0.28 * math.cos(k * math.pi / 4), 0.28 * math.sin(k * math.pi / 4), 0)) for k in range(9)], 0.03, C['iron'], sides=3, caps=False))
    for base, h in ((fm, FH), (mm, MH)):                                                     # марсы: краспицы и лонга-салинги
        c = up(base, h)
        for dx in (-0.28, 0.28): parts.append(L.box('crosstree', (0.14, 2.3, 0.12), c + Vector((dx, 0, 0)), wood))
        for dy in (-0.45, 0.45): parts.append(L.box('trestle', (1.1, 0.13, 0.16), c + Vector((0, dy, -0.13)), wood))
        parts.append(L.cyl('mast_cap', 0.3, 0.3, 0.22, up(base, h + 0.75), C['iron'], sides=7))
    # грот-стеньга цела, флагшток наверху
    parts.append(spar('main_topmast', up(mm, MH - 0.4) + Vector((0.32, 0, 0)), up(mm, MH + 7.2) + Vector((0.32, 0, 0)), 0.15, 0.07, wood, sides=6))
    parts.append(L.sphere('truck', 0.12, up(mm, MH + 7.3) + Vector((0.32, 0, 0)), C['wood_dark'], sub=1))
    # фок-стеньга сломана: пенёк над марсом, сама стеньга висит на снастях вершиной вниз
    parts.append(spar('fore_stub', up(fm, FH - 0.4) + Vector((0.32, 0, 0)), up(fm, FH + 1.5) + Vector((0.38, -0.1, 0)), 0.15, 0.13, wood, sides=6, n=2))
    t0 = up(fm, FH + 0.4) + Vector((0.5, -0.7, 0)); t1 = up(fm, 6.4) + Vector((2.3, -2.2, 0))
    parts.append(spar('fore_topmast', t0, t1, 0.13, 0.07, wood, sides=6)); parts.append(line('tangle', up(fm, FH + 1.2) + Vector((0.35, 0, 0)), t0.lerp(t1, 0.3), 0.03, sag=0.5))
    parts.append(line('tangle', up(fm, FH), t1, 0.025, sag=1.1))
    # гафель грота упал пяткой по мачте, нок свесился к корме; гик лежит на рубке
    g0 = up(mm, 9.2) + Vector((-0.4, 0, 0)); g1 = Vector((-9.4, -1.5, deck(-9.4) + 4.6))
    parts.append(spar('gaff', g0, g1, 0.13, 0.08, wood, sides=6)); parts.append(line('peak_halyard', up(mm, MH), g0.lerp(g1, 0.55), 0.028, sag=0.5))
    b0 = up(mm, 1.5) + Vector((-0.45, -0.1, 0)); b1 = Vector((-12.9, -1.9, deck(-12.0) + 1.5))
    parts.append(spar('main_boom', b0, b1, 0.15, 0.11, wood, sides=6))
    # лохмотья паруса на гафеле
    canvas = L.shade(C['canvas'], 0.8)
    for k in range(5):
        t = 0.12 + 0.18 * k; top = g0.lerp(g1, t); top2 = g0.lerp(g1, t + 0.13); ln = 1.2 + rnd.random() * 2.6
        V = [top, top2, top2 + Vector((0.15, -0.2 - 0.3 * rnd.random(), -ln * (0.5 + 0.4 * rnd.random()))), top.lerp(top2, 0.5) + Vector((0.1, -0.45, -ln)), top + Vector((-0.1, -0.15, -ln * 0.6))]
        rag = L.mesh('rag', V, [(0, 1, 2, 3, 4)], canvas, fix_normals=False, sharp=80); parts.append(L.tint(rag, 0.25, 1.1, seed=k))
    # фока-гик съехал за борт через пролом: комель на палубе, нок в воде
    parts.append(spar('fore_boom', up(fm, 0.9) + Vector((-0.4, -0.4, 0)), Vector((-0.6, -5.6, deck(0) - 1.9)), 0.13, 0.09, wood, sides=6))
    # бушприт с утлегарем, мартин-гик, ватерштаг
    stem = Vector((LEN / 2 - 0.15, 0, gun(1.0) + 0.25)); tip = stem + Vector((7.2, 0, 1.75))
    parts.append(spar('bowsprit', stem + Vector((-2.6, 0, -0.45)), tip, 0.2, 0.09, wood, n=5))
    parts.append(L.cyl('sprit_cap', 0.22, 0.2, 0.3, stem + Vector((3.6, 0, 0.72)), C['iron'], sides=7, rot=[('Y', math.pi / 2 - 0.24)], base=False))
    dol = stem + Vector((3.6, 0, 0.75)); dole = dol + Vector((0.15, 0, -2.0))
    parts.append(spar('dolphin_striker', dol, dole, 0.07, 0.05, C['iron'], sides=4, n=1))
    cut = side(LEN / 2 - 0.4, 0.45, 1); cut.y = 0
    parts.append(line('bobstay', dole, cut, 0.03, C['iron'])); parts.append(line('martingale', dole, tip, 0.025, C['iron']))

    # ---- стоячий такелаж: ванты с выбленками на высоком борту целы, на низком оборваны ----
    def shrouds(base, h, sgn, broken=(), ratlines=True):
        hound = up(base, h - 0.15, sgn * 0.3); feet = []
        for j, dx in enumerate((-1.5, -0.75, 0.0)):
            foot = side(base.x + dx, 1.0, sgn, 0.05) + Vector((0, 0, BULWARK * 0.2))
            if j in broken: parts.append(line('shroud', hound, foot, 0.028, C['tar'], drop=4.5 + 2.5 * rnd.random())); feet.append(None)
            else: parts.append(line('shroud', foot, hound, 0.028, C['tar'])); feet.append(foot)
        if ratlines and feet[0] is not None and feet[2] is not None:
            for k in range(2, 22):
                if rnd.random() < 0.15: continue                                              # часть выбленок оборвана
                t = k / 24; parts.append(line('ratline', feet[0].lerp(hound, t), feet[2].lerp(hound, t), 0.016, C['rope']))
    shrouds(fm, FH, 1); shrouds(mm, MH, 1); shrouds(fm, FH, -1, broken=(0, 2), ratlines=False); shrouds(mm, MH, -1, broken=(1,), ratlines=False)
    parts.append(line('forestay', up(fm, FH + 0.6), tip.lerp(stem, 0.35), 0.03, C['tar'])); parts.append(line('jibstay', up(fm, FH - 1.5), tip, 0.028, C['tar'], sag=0.35))
    parts.append(line('triatic', up(mm, MH + 0.6), up(fm, FH + 0.6), 0.026, C['tar'], sag=0.9))
    parts.append(line('topmast_stay', up(mm, MH + 7.0) + Vector((0.32, 0, 0)), up(fm, FH + 0.8), 0.022, C['tar'], drop=6.0))
    parts.append(line('backstay', up(mm, MH + 0.3), side(-11.6, 1.0, 1, 0.0) + Vector((0, 0, BULWARK)), 0.026, C['tar']))

    # ---- якорь на левой скуле: кат-балка, цепь, якорь лапами вниз ----
    cat0 = side(10.6, 1.0, 1, -0.5) + Vector((0, 0, BULWARK + 0.05)); cat1 = cat0 + Vector((0.5, 1.55, 0.25))
    parts.append(spar('cathead', cat0, cat1, 0.13, 0.12, old, sides=4, n=1))
    top = cat1 + Vector((0, -0.12, -0.35)); crown = top + Vector((0.1, 0.05, -2.3)); ir = C['rust']
    parts.append(line('anchor_chain', cat1, top, 0.04, C['iron'])); parts.append(spar('shank', top, crown, 0.065, 0.085, ir, sides=5, n=1))
    parts.append(L.tube('anchor_ring', [top + Vector((0.16 * math.cos(k * math.pi / 4), 0, 0.14 + 0.16 * math.sin(k * math.pi / 4))) for k in range(9)], 0.025, ir, sides=3, caps=False))
    parts.append(spar('stock', top + Vector((0, -0.95, -0.28)), top + Vector((0, 0.95, -0.28)), 0.07, 0.07, C['wood_dark'], sides=5, n=1))
    arc = [crown + Vector((0.95 * math.sin(a), 0, 0.95 * (1 - math.cos(a)) * 0.9)) for a in [(-1.15 + 2.3 * k / 8) for k in range(9)]]
    parts.append(L.tube('arms', arc, 0.065, ir, sides=5))
    for end, tang in ((arc[0], arc[0] - arc[1]), (arc[-1], arc[-1] - arc[-2])):
        tg = tang.normalized(); nrm = Vector((0, 1, 0))
        parts.append(L.mesh('fluke', [end + tg * 0.12, end - tg * 0.38 + nrm * 0.27, end - tg * 0.38 - nrm * 0.27], [(0, 1, 2)], ir, fix_normals=False))

    # ---- пробоина в левом борту у носа: чёрный провал, шпангоуты и обломки досок ----
    hole = []; cx, cs = 6.6, 0.74
    rim = [side(cx + 1.7 * math.cos(a) * (1 + 0.25 * math.sin(3 * a + 1)), cs + 0.15 * math.sin(a) * (1 + 0.3 * math.cos(2 * a)), 1, 0.035) for a in [k * 2 * math.pi / 14 for k in range(14)]]
    hole.append(L.mesh('hole', [side(cx, cs, 1, 0.035)] + rim, [(0, 1 + k, 1 + (k + 1) % 14) for k in range(14)], C['black'], fix_normals=False, sharp=80))
    for k in range(4):
        x = cx - 1.1 + 0.72 * k; hole.append(L.tube('rib', [side(x, cs - 0.14, 1, 0.07), side(x, cs, 1, 0.09), side(x, cs + 0.13, 1, 0.07)], 0.07, L.shade(C['wood_light'], 0.8), sides=4))
    for k in range(7):
        a = k * 0.9 + 0.3; p = side(cx + 1.75 * math.cos(a), cs + 0.15 * math.sin(a), 1, 0.06); d = Vector((math.cos(a) * 0.9, 0.25 + 0.3 * rnd.random(), math.sin(a) * 0.3))
        hole.append(spar('splinter', p, p - d * (0.5 + 0.5 * rnd.random()), 0.07, 0.03, L.shade(C['wood_light'], 0.7 + 0.3 * rnd.random()), sides=3, n=1))
    parts += hole

    # ---- ставим на место: крен, дифферент, притапливаем ----
    node = L.group(parts, 'wreck')
    L.move(node, (0, 0, -SINK), rot=[('X', HEEL), ('Y', -TRIM)])
    # корпус после крена уходит вбок: возвращаем на ось то, что у воды, по нему же считаются препятствия
    near = [v.co for v in node.data.vertices if -0.5 <= v.co.z <= 2.2]
    yc = (min(p.y for p in near) + max(p.y for p in near)) / 2; L.move(node, (0, -yc, 0))
    near = [v.co for v in node.data.vertices if -0.5 <= v.co.z <= 2.2]
    ry = max(abs(p.y) for p in near) + 0.35; x0 = min(p.x for p in near); x1 = max(p.x for p in near)
    solids = [(x0 + ry - 0.3, 0, x1 - ry + 0.3, 0, ry)]
    # обрастание: зелень и водоросли у воды, ракушки светлыми крапинами, выше дерево выгорело
    arr = L._colors(node); weed = np.array(C['weed'], np.float32); moss = np.array(C['moss'], np.float32); shell = np.array(C['stone_light'], np.float32)
    for i, v in enumerate(node.data.vertices):
        z = v.co.z; n = L.fbm(v.co * 0.55, 3); n2 = L.fbm(v.co * 2.3 + Vector((5, 1, 2)), 2)
        g = (1 - L.smooth(0.1, 1.15, z + 0.5 * n)) * 0.6
        if g > 0: arr[i, :3] = arr[i, :3] * (1 - g) + (weed if z < 0.4 else moss) * g
        b = L.clamp(n2 * 2.4 - 0.55) * (1 - L.smooth(0.5, 1.6, z)) * 0.6
        if b > 0: arr[i, :3] = arr[i, :3] * (1 - b) + shell * b
    L._set_colors(node, arr)
    L.finish(node, ao_radius=4.0, wet_z=(-0.5, 0.7))
    views = [((16, -30, 9), (0, -3, 5), 42), ((24, 12, 4), (6, 0, 3), 40), ((-22, -16, 6), (-2, -3, 4), 40), ((13, -9, 3.2), (7, 0, 2.2), 35)]
    return {'nodes': {'wreck': node}, 'solids': {'wreck': solids}, 'views': {'wreck': views}}
