"""Судейский катер и знаки дистанции. Запуск:
blender --background --factory-startup --python blender/build_committee.py              # public/models/committee.glb и marks.glb
... -- --render ПАПКА        контрольные снимки (render_committee.py); VIEWS=whole,stern ограничивает виды, ONLY=marks — что строить
... -- --check ПАПКА         изнанка граней красным: вывернутые грани движок в браузере не нарисует

Катер: рабочий катер с рубкой, корпус 7,2 м (с мотором 8 м), ширина 2,5 м, осадка 0,44 м, топ мачты 5,9 м над водой.
Оси Blender: x к носу, y на левый борт, z вверх, ватерлиния z = 0. В glTF: x к носу, y вверх, z на правый борт.

Узлы committee.glb (все под корнем `committee`):
  committee_static        всё неподвижное одной сеткой, по части на материал
  flag_cls, flag_P, flag_X   сигнальные флаги на рее: сетка 12 × 8, начало в середине шкаторины, полотнище по +x, развёртка 0..1
  flag_*_down             пустые узлы: где флаг, когда он спущен (флаг едет по фалу между этой точкой и своим местом)
  flag_line               оранжевый флаг линии на мачте, поднят всегда
  flag_rus                кормовой флаг
  anchor_line             мачта у оранжевого флага: от неё считается стартовая линия
  anchor_judge            место судьи на пайоле кокпита, ось +x узла смотрит на левый борт, к линии
  anchor_horn             где у судьи рожок
Узлы marks.glb:
  mark_cylinder           оранжевый надувной цилиндр, диаметр 1,04 м, 1,33 м над водой: mark_cylinder_body, mark_staff, mark_flag
  mark_tetra              жёлтый надувной тетраэдр, 1,25 м над водой (в файле стоит в x = 3 м): mark_tetra_body
"""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix
from common import *

OUT = os.path.join(HERE, '..', 'public', 'models'); os.makedirs(OUT, exist_ok=True)
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)

# ================= общие помощники этого файла =================
def orient(o, fn):
    """Разворачивает грани наружу: fn(центр грани) даёт направление «наружу»."""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update()
    for f in bm.faces:
        if f.normal.dot(Vector(fn(f.calc_center_median()))) < 0: f.normal_flip()
    bm.to_mesh(o.data); bm.free(); return o

def weld(o, dist=1e-4, sharp=35, fix=False):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=dist)
    if fix: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()
    for p in o.data.polygons: p.use_smooth = True
    o.data.set_sharp_from_angle(angle=math.radians(sharp)); return o

def sup(cx, lx, ly, z, n=3.0, k=20, cy=0.0):
    """Кольцо-суперэллипс в плане: скруглённый прямоугольник для обтекаемых кожухов."""
    out = []
    for i in range(k):
        a = 2 * math.pi * i / k; c, s = math.cos(a), math.sin(a)
        out.append((cx + lx * math.copysign(abs(c) ** (2 / n), c), cy + ly * math.copysign(abs(s) ** (2 / n), s), z))
    return out

def loft(name, rs, mat, parent, cap0=True, cap1=True, sharp=40):
    V, F = rings(rs); n = len(rs[0])
    if cap0: F.append(tuple(reversed(range(n))))
    if cap1: F.append(tuple((len(rs) - 1) * n + j for j in range(n)))
    return weld(obj(name, V, F, mat, parent, sharp=sharp), sharp=sharp, fix=True)

def ring_tube(name, R, r, mat, parent, loc, axis='Z', seg=24, sides=8):
    """Тор: спасательный круг, бухта каната, кольцо."""
    pts = []
    for i in range(seg):
        a = 2 * math.pi * i / seg; c, s = R * math.cos(a), R * math.sin(a)
        p = (c, s, 0) if axis == 'Z' else (c, 0, s) if axis == 'Y' else (0, c, s)
        pts.append(Vector(p) + Vector(loc))
    return tube(name, pts, r, mat, parent, sides, closed=True)

def rtetra(name, R, h, mat, parent, loc=(0, 0, 0), bev=.16, seg=4):
    """Надувной тетраэдр со скруглёнными рёбрами: основание радиуса R на z = 0, вершина на высоте h."""
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=3, radius1=R, radius2=0.0, depth=h)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, h / 2)); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=bev, segments=seg, profile=0.5, affect='EDGES')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(loc))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(60))
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.parent = parent; return o

def text_mesh(body, size, shear=0.0, bold=0.0):
    """Надпись шрифтом Blender (DejaVu Sans, кириллица есть): вершины (x, y) и грани."""
    cu = bpy.data.curves.new('txt', 'FONT'); cu.body = body; cu.size = size; cu.shear = shear; cu.offset = bold; cu.resolution_u = 2
    ob = bpy.data.objects.new('txt', cu); bpy.context.collection.objects.link(ob); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    V = [(v.co.x, v.co.y) for v in me.vertices]; F = [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); bpy.data.curves.remove(cu); return V, F

def grid_flag(name, w, h, mat, parent, loc, nx=12, ny=8, wave=0.0):
    """Флаг: сетка nx × ny, начало в середине шкаторины у фала, полотнище уходит по +x. Развёртка 0..1."""
    V = []; U = []
    for i in range(nx + 1):
        for j in range(ny + 1):
            u, v = i / nx, j / ny; V.append((w * u, wave * u * math.sin(u * 7 + v * 1.5), h * (v - .5))); U.append((u, v))
    F = [(i * (ny + 1) + j, (i + 1) * (ny + 1) + j, (i + 1) * (ny + 1) + j + 1, i * (ny + 1) + j + 1) for i in range(nx) for j in range(ny)]
    return obj(name, V, F, mat, parent, loc, U, sharp=0)

def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay; t = np.clip(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1); return np.hypot(px - ax - t * dx, py - ay - t * dy)

def flag_img(kind, w=192, h=128):
    """Рисунки сигнальных флагов: «П» (синий с белым прямоугольником), «X» (белый с синим крестом),
    оранжевый флаг линии, флаг класса (красная звезда-лучи на белом), государственный."""
    a = np.ones((h, w, 3)); yy, xx = np.mgrid[0:h, 0:w]; blue = (.04, .22, .66)
    if kind == 'P': a[:] = blue; a[h // 3:h - h // 3, w // 3:w - w // 3] = 1
    elif kind == 'X': a[:, int(w * .4):int(w * .6)] = blue; a[int(h * .35):int(h * .65), :] = blue
    elif kind == 'line': a[:] = (1.0, .35, 0.0)
    elif kind == 'rus': a[h // 3:2 * h // 3] = (0, .22, .65); a[2 * h // 3:] = (.84, .17, .12)
    else:
        for i in range(12):
            an = i / 12 * 2 * math.pi; r1 = 34 if i % 2 else 46
            d = seg_dist(xx, yy, w / 2 + math.cos(an) * 12, h / 2 + math.sin(an) * 12, w / 2 + math.cos(an) * r1, h / 2 + math.sin(an) * r1); a[d < 3.6] = (.82, .12, .12)
    return image('flag_' + kind, a, True)

# =====================================================================================================
#                                              КАТЕР
# =====================================================================================================
def build_committee(glue=True):
    reset()
    XS, XB = -3.45, 3.75; L = XB - XS; U = lambda x: clamp((x - XS) / L)
    hw_s = Spline([0, .15, .35, .55, .70, .82, .92, .98, 1], [1.10, 1.20, 1.26, 1.24, 1.10, .85, .50, .19, .0])
    sheer_s = Spline([0, .5, .8, 1], [.86, .90, 1.02, 1.16])
    cw_s = Spline([0, .35, .55, .70, .82, .92, 1], [.98, 1.04, .98, .80, .55, .26, .0])
    chz_s = Spline([0, .4, .6, .75, .88, 1], [-.06, -.04, .06, .24, .52, .92])
    keel_s = Spline([0, .5, .7, .82, .92, .97, 1], [-.42, -.44, -.38, -.22, .10, .45, .88])
    hw = lambda x: hw_s(U(x)); sheer = lambda x: sheer_s(U(x))
    def deck_z(x, y=0.0):
        h = max(hw(x), .05); return sheer(x) + .035 * max(0, 1 - (y / h) ** 2)
    def side_y(x, z):
        """Борт выше скулы: полуширина на высоте z."""
        u = U(x); cw, chz, h, sh = min(cw_s(u), hw_s(u)), chz_s(u), hw_s(u), sheer_s(u); t = clamp((z - chz) / (sh - chz)); return cw + (h - cw) * t ** .72
    SOLE = .42                                                   # пайол кокпита: выше ватерлинии, вода уходит сама

    # ----- материалы -----
    def ramp():                                                  # окраска корпуса по высоте: необрастайка, белая ватерлиния, синий борт
        n = 512; a = np.zeros((n, 8, 3))
        for r in range(n):
            z = 1.3 - 2.0 * (r + .5) / n; a[r] = (.50, .09, .07) if z < .05 else (.90, .90, .90) if z < .13 else (.075, .13, .27)
        return image('hull_ramp', a, True)
    def nonskid(n=128, cells=16):
        y, x = np.mgrid[0:n, 0:n] / n * cells; a = np.abs(((x + y) % 2) - 1); b = np.abs(((x - y) % 2) - 1); h = np.clip(np.minimum(a, b) * 2.2, 0, 1); return normal_map('rc_nonskid_n', h * h * (3 - 2 * h), 1.0)
    def board_img(w=256, h=192):                                 # доска со схемой дистанции
        a = np.ones((h, w, 3)) * (.93, .94, .92); yy, xx = np.mgrid[0:h, 0:w]; navy = (.10, .18, .52); red = (.75, .12, .12); org = (.90, .30, .05)
        a[(xx < 5) | (xx > w - 6) | (yy < 5) | (yy > h - 6)] = (.50, .52, .54)
        a[seg_dist(xx, yy, 30, 26, 30, 62) < 2.2] = navy
        for p, q in (((30, 66), (23, 52)), ((30, 66), (37, 52))): a[seg_dist(xx, yy, *p, *q) < 2.2] = navy            # стрелка ветра
        a[np.hypot(xx - 128, yy - 34) < 8] = org; a[np.hypot(xx - 76, yy - 158) < 7] = org; a[(abs(xx - 186) < 10) & (abs(yy - 158) < 6)] = navy
        for k in range(8): a[seg_dist(xx, yy, 88 + k * 11, 158, 94 + k * 11, 158) < 1.6] = navy                         # линия старта пунктиром
        path = [(126, 156), (166, 120), (100, 80), (146, 48), (128, 22), (112, 36), (120, 150)]
        for p, q in zip(path, path[1:]): a[seg_dist(xx, yy, *p, *q) < 1.5] = red
        return image('rc_board', a, True)
    M = dict(
        hull=material('rc_hull', (1, 1, 1), .28, coat=.5, tex=ramp()), white=material('rc_white', (.80, .81, .82), .32, coat=.3),
        deck=material('rc_deck', (.58, .60, .62), .78, nmap=nonskid(), nscale=.8, ntile=(6, 6)), glass=material('rc_glass', (.012, .022, .032), .07, .3),
        steel=material('rc_steel', (.76, .77, .79), .2, 1), alu=material('rc_alu', (.70, .72, .74), .36, 1), rubber=material('rc_rubber', (.022, .023, .025), .75),
        cowl=material('rc_cowl', (.015, .016, .018), .22, coat=.6), grey=material('rc_grey', (.26, .27, .29), .5), orange=material('rc_orange', (.90, .19, .01), .55),
        yellow=material('rc_yellow', (.85, .62, .02), .55), red=material('rc_red', (.55, .03, .025), .5), green=material('rc_green', (.02, .42, .08), .5),
        navy=material('rc_navy', (.02, .045, .115), .6), rope=material('rc_rope', (.70, .66, .54), .9), lamp=material('rc_lamp', (.9, .9, .85), .15),
        board=material('rc_board', (1, 1, 1), .7, tex=board_img()), decal=material('rc_decal', (.86, .87, .88), .45, double=True), decal2=material('rc_decal_blue', (.10, .36, 1.0), .45, double=True))
    root = empty('committee'); P = []
    add = lambda o: (P.extend(o) if isinstance(o, list) else P.append(o)) or o
    T = lambda name, pts, r, m, sides=8, closed=False: add(tube(name, pts, r, M[m], root, sides, closed))
    Bx = lambda name, size, m, loc, bevel=.006, rot=None, taper=None: add(rbox(name, size, M[m], root, loc, bevel, 2, rot, taper))
    Lt = lambda name, prof, m, loc=(0, 0, 0), rot=None, sides=16: add(lathe(name, prof, M[m], root, loc, rot, sides))

    # ----- корпус: киль, днище с двумя продольными реданами, скула с полкой, развал борта -----
    NS = 46; US = [1 - (1 - i / (NS - 1)) ** 1.25 for i in range(NS)]
    def half(u):
        cw, chz, h, sh, kz = cw_s(u), chz_s(u), hw_s(u), sheer_s(u), keel_s(u); cw = min(cw, h)
        fade = 1 - smooth(.5, .76, u); ci = max(1e-4, cw - .06 * fade); e = 1 + .3 * smooth(.5, 1, u)
        bz = lambda y: kz + (chz - kz) * min(1, y / ci) ** e
        pts = [(0, kz), (.18 * ci, bz(.18 * ci))]
        for q in (.36, .68):
            y = q * ci; ws = .05 * fade; pts += [(y, bz(y)), (y + ws, bz(y)), (y + ws, bz(y + ws)), ((q + .16) * ci, bz((q + .16) * ci))]
        pts += [(ci, chz), (cw, chz)]
        for t in (.1, .22, .36, .5, .65, .8, .92, 1): pts.append((cw + (h - cw) * t ** .72, chz + (sh - chz) * t))
        return pts, kz, sh
    V = []; UV = []; sheer_pts = []
    for u in US:
        pts, kz, sh = half(u); ring = [(-y, z) for y, z in reversed(pts[1:])] + pts
        for y, z in ring:
            x = XS + L * u - .08 * (1 - smooth(0, .30, u)) ** 2 * clamp((z - kz) / max(1e-6, sh - kz))             # транец завален назад
            V.append((x, y, z)); UV.append((u, (z + .7) / 2.0))
        sheer_pts.append(V[-1])
    n = 39; F = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(NS - 1) for j in range(n - 1)]
    c = len(V); V.append((XS - .04, 0, .25)); UV.append((0, (.25 + .7) / 2)); F += [(c, j + 1, j) for j in range(n - 1)] + [(c, 0, n - 1)]
    hull = weld(obj('hull', V, F, M['hull'], root, uvs=UV, sharp=28), sharp=28, fix=True)
    orient(hull, lambda c_: (-1, 0, 0) if c_.x < XS + .02 and abs(c_.y) < .9 * hw_s(0) else (0, math.copysign(1, c_.y) if abs(c_.y) > 1e-3 else 0, -1 if c_.z < chz_s(U(c_.x)) + .01 else 0)); add(hull)

    # ----- палуба, кокпит -----
    outer = [(x, -y) for x, y, z in sheer_pts[:-1]] + [(x, y) for x, y, z in reversed(sheer_pts)]
    xa, xb = XS + .16, -.58; wl = lambda x: hw(x) - .21
    well = [(x, -wl(x)) for x in np.linspace(xa, xb, 9)] + [(x, wl(x)) for x in np.linspace(xb, xa, 9)]
    well = resample(rounded_poly(well, [.14 if i in (0, 8, 9, 17) else 0 for i in range(18)], 5), .14)
    dz = lambda x, y: deck_z(x, y); dp = []
    Vd, Fd = fill(outer, [well], .15, dz); dp.append(obj('deck', Vd, Fd, M['deck'], root, uvs=[(v[0], v[1]) for v in Vd]))
    Vw, Fw = rings([[(x, y, dz(x, y)) for x, y in well], [(x, y, SOLE + .03) for x, y in well], [(x, y, SOLE) for x, y in offset_poly(well, .03)]]); dp.append(obj('well', Vw, Fw, M['white'], root))
    Vs, Fs = fill(offset_poly(well, .03), [], .3, lambda x, y: SOLE); dp.append(obj('sole', Vs, Fs, M['deck'], root, uvs=[(v[0], v[1]) for v in Vs]))
    add(weld(join(dp, 'deck', root), 2e-4, 40))
    # привальный брус по всему обводу и буртик кокпита
    rub = [(x, -y - .012, z - .02) for x, y, z in sheer_pts[:-1]] + [(XB + .03, 0, sheer_pts[-1][2] - .02)] + [(x, y + .012, z - .02) for x, y, z in reversed(sheer_pts[:-1])]
    T('rubrail', rub, .034, 'rubber', 8, True)
    T('coaming', [(x, y, dz(x, y) + .004) for x, y in well], .014, 'white', 6, True)

    # ----- рубка: стенки с завалом, лобовое стекло наклонено вперёд, как на рабочих катерах -----
    HX0, HT = -.55, 2.40
    hx1 = lambda z: 1.35 + .20 * (z - .9) / 1.5; hwid = lambda z: .80 - .05 * (z - .9) / 1.5
    hring = lambda z: [(x, y, z) for x, y in rounded_poly([(HX0, -hwid(z)), (hx1(z), -hwid(z)), (hx1(z), hwid(z)), (HX0, hwid(z))], .10, 5)]
    Vh, Fh = rings([hring(.84), hring(1.5), hring(HT)]); add(weld(obj('house', Vh, Fh, M['white'], root, sharp=50), sharp=50))
    RX0, RX1, RW = HX0 - .32, hx1(HT) + .26, hwid(HT) + .07; RZ = HT + .035
    roof = plate('roof', rounded_poly([(RX0, -RW), (RX1, -RW), (RX1, RW), (RX0, RW)], .14, 6), .07, M['white'], root, Matrix.Translation((0, 0, RZ)), .018)
    for v in roof.data.vertices: v.co.z += .03 * (1 - (v.co.y / RW) ** 2)
    add(roof); ROOF = RZ + .035 + .03                              # верх крыши по оси

    def panel(name, outline, mp, m, out, step=.22):
        Vp, Fp = fill(outline, [], step, lambda a, b: 0.0)
        return add(orient(obj(name, [mp(a, b) for a, b, _ in Vp], Fp, M[m], root, uvs=[(a, b) for a, b, _ in Vp], sharp=0), lambda c_: out))
    def gasket(name, outline, mp, r=.009): return T(name, [mp(a, b) for a, b in resample(outline, .09)], r, 'rubber', 5, True)
    def window(name, outline, mp, out):
        outline = rounded_poly(outline, .05, 4); panel(name, outline, mp, 'glass', out); gasket(name + '_g', outline, mp)
    Z0, Z1 = 1.53, 2.27
    for s in (1, -1):                                              # борта рубки: по два окна
        mp = lambda a, b, s=s: (a, s * (hwid(b) + .004), b)
        window('win_side_a', [(HX0 + .14, Z0), (.34, Z0), (.34, Z1), (HX0 + .14, Z1)], mp, (0, s, 0))
        window('win_side_b', [(.44, Z0), (hx1(Z0) - .14, Z0), (hx1(Z1) - .14, Z1), (.44, Z1)], mp, (0, s, 0))
        mf = lambda a, b: (hx1(b) + .004, a, b)                    # лобовое: два стекла
        window('win_front', [(s * .05, Z0), (s * (hwid(Z0) - .13), Z0), (s * (hwid(Z1) - .13), Z1), (s * .05, Z1)][::s], mf, (1, 0, 0))
        T('wiper', [(hx1(Z1) + .012, s * .42, Z1 + .02), (hx1(1.95) + .016, s * .42, 1.95), (hx1(1.68) + .016, s * .30, 1.68)], .006, 'rubber', 5)
    ma = lambda a, b: (HX0 - .004, a, b)
    window('win_aft', [(.14, Z0), (.64, Z0), (.64, Z1), (.14, Z1)], ma, (-1, 0, 0))
    panel('course_board', [(.12, .98), (.66, .98), (.66, 1.42), (.12, 1.42)], lambda a, b: (HX0 - .014, a, b), 'board', (-1, 0, 0), step=1.0)
    P[-1].data.uv_layers[0]; uvl = P[-1].data.uv_layers[0]
    for l in P[-1].data.loops: a, b = uvl.data[l.index].uv; uvl.data[l.index].uv = (1 - (a - .12) / .54, (b - .98) / .44)
    Bx('board_frame', (.012, .58, .48), 'grey', (HX0 - .007, .39, 1.20), .003)
    # дверь в кокпит, ручка, аптечка
    DX = HX0 - .045; Bx('door', (.03, .58, 1.74), 'white', (DX, -.36, 1.36), .008)
    window('win_door', [(-.57, 1.60), (-.15, 1.60), (-.15, 2.14), (-.57, 2.14)], lambda a, b: (DX - .019, a, b), (-1, 0, 0))
    T('door_handle', [(DX - .016, -.12, 1.30), (DX - .05, -.12, 1.30), (DX - .05, -.12, 1.44), (DX - .016, -.12, 1.44)], .008, 'steel', 6)
    Bx('firstaid', (.06, .30, .22), 'white', (HX0 - .03, .40, .70 + SOLE * 0 + .0), .008)
    Bx('cross_a', (.006, .15, .045), 'red', (HX0 - .061, .40, .70), .001); Bx('cross_b', (.006, .045, .15), 'red', (HX0 - .061, .40, .70), .001)
    # спасательные круги на бортах рубки
    for s in (1, -1):
        y = s * (hwid(1.2) + .055); add(ring_tube('lifering', .27, .055, M['orange'], root, (-.12, y, 1.20), 'Y', 28, 8))
        for k in range(4):
            a = k * math.pi / 2 + .78; add(ring_tube('lifering_band', .058, .012, M['white'], root, (-.12 + .27 * math.cos(a), y, 1.20 + .27 * math.sin(a)), 'Y', 8, 4))
            P[-1].data.transform(Matrix.Translation((-.12 + .27 * math.cos(a), y, 1.20 + .27 * math.sin(a))) @ Matrix.Rotation(-a, 4, 'Y') @ Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Translation((-(-.12 + .27 * math.cos(a)), -y, -(1.20 + .27 * math.sin(a)))))
        Bx('lifering_hook', (.05, .03, .03), 'steel', (-.12, s * (hwid(1.5) + .02), 1.47), .004)

    # ----- крыша: поручни, ходовые огни, прожектор, рожки, антенна -----
    for s in (1, -1):
        y = s * (RW - .12); z = RZ + .035 + .03 * (1 - (y / RW) ** 2)
        T('roof_rail', curve([(-.35, y, z - .005), (-.31, y, z + .06), (.35, y, z + .07), (1.05, y, z + .06), (1.09, y, z - .005)], 4), .011, 'steel', 8)
        T('roof_rail_post', [(.37, y, z - .005), (.37, y, z + .068)], .009, 'steel', 6)
        Bx('navlight', (.10, .05, .07), 'rubber', (1.30, s * (RW - .03), z + .03), .008); Bx('navlens', (.07, .02, .05), 'red' if s > 0 else 'green', (1.31, s * (RW - .001), z + .03), .006)
        Lt('horn', [(.012, 0), (.016, .10), (.03, .20), (.06, .27), (.065, .275)], 'steel', (1.20, s * .16, ROOF + .055), ('Y', math.pi / 2), 14); Bx('horn_base', (.07, .05, .035), 'grey', (1.24, s * .16, ROOF + .012), .006)
    Lt('searchlight', [(.0, -.07), (.055, -.06), (.075, 0), (.08, .06), (.075, .066), (0, .066)], 'steel', (.80, 0, ROOF + .14), ('Y', math.pi / 2 - .15), 18)
    Lt('searchlight_lens', [(.072, 0), (.072, .004), (0, .006)], 'lamp', (.868, 0, ROOF + .149), ('Y', math.pi / 2 - .15), 18); T('searchlight_post', [(.80, 0, ROOF - .01), (.80, 0, ROOF + .09)], .014, 'steel', 8)
    T('antenna', [(-.55, .52, ROOF - .03), (-.57, .52, ROOF + .25), (-.66, .52, ROOF + 1.9)], [.009, .006, .003], 'rubber', 6)
    Lt('radar', [(0, 0), (.20, 0), (.235, .03), (.235, .09), (.20, .13), (.08, .15), (0, .15)], 'white', (.25, 0, ROOF + .10), None, 24); T('radar_post', [(.25, 0, ROOF - .01), (.25, 0, ROOF + .10)], .035, 'white', 10)

    # ----- сигнальная мачта с реем: флаги поднимаются фалами с концов рея -----
    MX = -.30; MTOP = ROOF + 3.40; YARD = ROOF + 2.72
    T('mast', [(MX, 0, ROOF - .02), (MX, 0, ROOF + 1.6), (MX, 0, MTOP)], [.038, .034, .026], 'alu', 12)
    Lt('mast_base', [(.09, 0), (.09, .012), (.045, .02), (.045, .07), (.04, .07)], 'alu', (MX, 0, ROOF - .01), None, 16)
    T('yard', [(MX, -1.42, YARD), (MX, 1.42, YARD)], .019, 'alu', 10)
    Bx('yard_clamp', (.07, .10, .06), 'grey', (MX, 0, YARD), .008)
    for s in (1, -1):
        T('yard_lift', [(MX, 0, YARD + .55), (MX, s * 1.40, YARD + .02)], .0035, 'steel', 4)                          # топенант рея
        T('shroud', [(MX, 0, ROOF + 2.2), (MX - .05, s * (RW - .05), ROOF + .0)], .0035, 'steel', 4)                    # ванты к краям крыши
        T('stay', [(MX, 0, ROOF + 2.2), (MX + 1.25 * (1 if s > 0 else -.36), 0, ROOF + (.0 if s > 0 else .0))], .0035, 'steel', 4)
    Lt('toplight', [(.022, 0), (.03, .01), (.03, .07), (.02, .085), (0, .09)], 'lamp', (MX, 0, MTOP + .03), None, 12); Lt('toplight_base', [(.03, 0), (.03, .03), (.015, .03)], 'rubber', (MX, 0, MTOP), None, 12)
    # фалы: с рея к уткам на краю крыши; три сигнальных флага и оранжевый флаг линии на мачте
    FL = {}
    for key, y, w_, h_ in (('cls', 1.30, 1.05, .70), ('P', -1.30, 1.05, .70), ('X', -.60, 1.05, .70)):
        s = math.copysign(1, y); yb = s * (RW - .10) if abs(y) > 1 else y * .75; zb = ROOF + .05 * (1 if abs(y) > 1 else 1)
        up = Vector((MX, y, YARD - .42)); dn = Vector((MX, lerp(y, yb, .78), lerp(YARD, zb, .78)))
        Lt('halyard_block', [(0, -.02), (.016, -.016), (.02, 0), (.016, .016), (0, .02)], 'rubber', (MX, y, YARD - .035), None, 10)
        T('halyard_' + key, [(MX - .012, y, YARD - .03), (MX - .012, yb, zb), (MX + .012, yb, zb), (MX + .012, y, YARD - .03)], .0028, 'rope', 4)
        Bx('halyard_cleat', (.07, .02, .02), 'steel', (MX, yb, zb + .0), .004)
        FL[key] = (up, dn, w_, h_)
    FL['line'] = (Vector((MX - .03, 0, MTOP - .40)), None, .95, .65)
    # ----- кормовой флагшток с наклоном назад -----
    fa = Vector((XS + .12, -.82, deck_z(XS + .12, -.82))); fb = fa + Vector((-.50, 0, 1.75))
    T('flagstaff', [fa, fb], .011, 'steel', 8); Lt('flagstaff_knob', [(0, -.02), (.017, -.012), (.02, 0), (.017, .012), (0, .02)], 'steel', fb + Vector((0, 0, .015)), None, 10)
    Lt('flagstaff_socket', [(.022, 0), (.022, .06), (.014, .06)], 'steel', fa, None, 10)
    FL['rus'] = (fb + (fa - fb) * .24 + Vector((-.012, 0, 0)), None, 1.15, .77)

    # ----- леера: носовой релинг и поручни кокпита -----
    def rail(path, h, posts, name, mid=True, r=.0125):
        top = [Vector((x, y, dz(x, y) + h)) for x, y in path]
        T(name, curve(top, 4), r, 'steel', 8)
        if mid: T(name + '_mid', curve([Vector((x, y, dz(x, y) + h * .52)) for x, y in path], 3), r * .7, 'steel', 6)
        for x, y in posts: T(name + '_post', [(x, y, dz(x, y) - .005), (x, y, dz(x, y) + h)], r * .9, 'steel', 6); Lt(name + '_foot', [(.028, 0), (.028, .006), (.014, .012)], 'steel', (x, y, dz(x, y)), None, 10)
    pp = [(x, hw(x) - .09) for x in (1.62, 2.1, 2.6, 3.05, 3.38)]
    bow_path = [(x, -y) for x, y in pp] + [(3.60, 0)] + [(x, y) for x, y in reversed(pp)]
    rail(bow_path, .58, bow_path, 'bowrail')
    for s in (1, -1):                                            # концы релинга спускаются к палубе у рубки
        x, y = pp[0]; T('bowrail_end', curve([(x, s * y, dz(x, y) + .58), (x - .10, s * y, dz(x, y) + .50), (x - .16, s * y, dz(x, y) - .005)], 4), .0125, 'steel', 8)
    cp = [(-.82, wl(-.82) + .10)] + [(x, wl(x) + .10) for x in (-1.6, -2.4, -3.05)]
    cock = [(x, y) for x, y in cp] + [(XS + .07, wl(XS + .07) - .25), (XS + .07, -(wl(XS + .07) - .25))] + [(x, -y) for x, y in reversed(cp)]
    rail(cock, .40, cock, 'cockrail', mid=False)
    for s in (1, -1): x, y = cp[0]; T('cockrail_end', curve([(x, s * y, dz(x, y) + .40), (x + .09, s * y, dz(x, y) + .33), (x + .14, s * y, dz(x, y) - .005)], 4), .0125, 'steel', 8)
    # поручни на стенках рубки вдоль бортовых проходов
    for s in (1, -1): T('house_rail', curve([(-.30, s * (hwid(1.42) + .005), 1.42), (-.27, s * (hwid(1.42) + .045), 1.42), (1.05, s * (hwid(1.42) + .045), 1.42), (1.08, s * (hwid(1.42) + .005), 1.42)], 3), .010, 'steel', 6)

    # ----- утки, якорное устройство, люк -----
    def cleat(x, y, yaw=0.0):
        z = dz(x, y); m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, 'Z'); parts = []
        parts.append(rbox('cleat_base', (.13, .034, .010), M['steel'], root, (0, 0, .005), .003, 2))
        for d in (-.03, .03): parts.append(lathe('cleat_leg', [(.011, 0), (.008, .016), (.009, .034)], M['steel'], root, (d, 0, .008), None, 8))
        parts.append(tube('cleat_horn', [(-.095, 0, .047), (-.06, 0, .048), (0, 0, .050), (.06, 0, .048), (.095, 0, .047)], [.006, .009, .011, .009, .006], M['steel'], root, 8))
        for o in parts: o.data.transform(m)
        add(parts)
    for s in (1, -1): cleat(2.75, s * (hw(2.75) - .16), s * .25); cleat(.45, s * (hw(.45) - .10), 0); cleat(-2.9, s * (wl(-2.9) + .10), 0)
    cleat(3.05, 0, 0)
    BZ = deck_z(XB - .14)
    Bx('bow_roller', (.30, .09, .012), 'steel', (XB - .10, 0, BZ + .006), .003)
    for s in (1, -1): Bx('bow_roller_cheek', (.14, .008, .06), 'steel', (XB + .0, s * .035, BZ + .035), .002)
    Lt('bow_roller_wheel', [(.008, -.03), (.03, -.03), (.02, -.01), (.02, .01), (.03, .03), (.008, .03)], 'rubber', (XB + .03, 0, BZ + .04), ('X', math.pi / 2), 12)
    T('anchor_rode', [(3.05, 0, deck_z(3.05) + .05), (3.3, 0, deck_z(3.3) + .03), (XB + .03, 0, BZ + .068), (XB + .25, 0, BZ - .02), (XB + 4.4, 0, -1.25)], .011, 'rope', 6)
    T('bow_eye', curve([(XB - .30, -.022, .50), (XB - .215, -.02, .50), (XB - .19, 0, .50), (XB - .215, .02, .50), (XB - .30, .022, .50)], 3), .008, 'steel', 6)   # рым на форштевне
    Bx('hatch', (.48, .48, .045), 'white', (2.20, 0, deck_z(2.2) + .02), .012); Bx('hatch_hinge', (.03, .30, .012), 'steel', (2.45, 0, deck_z(2.45) + .042), .003)
    Bx('hatch_glass', (.34, .34, .01), 'glass', (2.20, 0, deck_z(2.2) + .044), .004)
    Bx('vent', (.12, .09, .05), 'white', (1.75, .35, deck_z(1.75, .35) + .02), .012, taper=(.6, .8))

    # ----- кранцы по бортам -----
    for x in (-2.85, 1.15, 2.2):
        for s in (1, -1):
            y = s * (hw(x) + .135); zc = .44
            Lt('fender', [(0, -.31), (.028, -.31), (.03, -.27), (.085, -.255), (.112, -.20), (.115, 0), (.112, .20), (.085, .255), (.03, .27), (.028, .31), (0, .31)], 'white', (x, y, zc), None, 14)
            for d in (-1, 1): Lt('fender_cap', [(.032, -.022), (.092, -.02), (.117, .0), (.117, .03)] if d < 0 else [(.117, -.03), (.117, 0), (.092, .02), (.032, .022)], 'navy', (x, y, zc + d * .235), None, 14)
            ty = s * (hw(x) - .09 if x > 0 else wl(x) + .10); tz = dz(x, ty) + (.58 if x > 0 else .40)
            T('fender_line', [(x, y, zc + .30), (x, y - s * .02, sheer(x) + .06), (x, ty, tz)], .006, 'rope', 5)

    # ----- подвесной мотор на выносном кронштейне -----
    TXa = XS - .05; PX = TXa - .42                                # зеркало кронштейна
    add(loft('motor_pod', [sup(TXa - .20, .23, .30, -.34, 4, 16), sup(TXa - .21, .23, .34, -.05, 4, 16), sup(TXa - .21, .23, .34, .22, 4, 16)], M['white'], root))
    mx = PX - .16                                                # ось ноги мотора
    add(loft('cowl', [sup(mx + .02, .25, .16, .36, 3, 28), sup(mx + .02, .30, .20, .44, 3, 28), sup(mx + .01, .31, .21, .56, 3, 28), sup(mx + .01, .31, .21, .68, 3, 28), sup(mx + .025, .295, .20, .80, 3, 28), sup(mx + .04, .26, .175, .89, 3, 28), sup(mx + .055, .19, .13, .94, 3, 28), sup(mx + .06, .08, .055, .958, 3, 28)], M['cowl'], root, sharp=70))
    add(loft('cowl_pan', [sup(mx + .02, .22, .14, .28, 3, 20), sup(mx + .02, .262, .172, .362, 3, 20), sup(mx + .02, .262, .172, .40, 3, 20)], M['grey'], root, cap1=False))
    add(loft('cowl_stripe', [sup(mx + .01, .313, .213, .60, 3, 28), sup(mx + .01, .313, .213, .64, 3, 28)], M['steel'], root, False, False)); orient(P[-1], lambda c_: (c_.x - mx, c_.y, 0))
    add(loft('leg', [sup(mx, .085, .05, -.42, 2.4, 14), sup(mx, .10, .06, -.1, 2.4, 14), sup(mx + .02, .13, .075, .30, 2.4, 14)], M['grey'], root))
    Bx('clamp', (.14, .30, .36), 'grey', (PX - .03, 0, .16), .02); Bx('tilt_tube', (.05, .40, .05), 'steel', (PX - .06, 0, .30), .02)
    add(plate('av_plate', rounded_poly([(mx - .30, -.02), (mx - .30, .02), (mx - .12, .13), (mx + .12, .13), (mx + .16, .03), (mx + .16, -.03), (mx + .12, -.13), (mx - .12, -.13)][::-1], .03, 4), .014, M['grey'], root, Matrix.Translation((0, 0, -.42)), .003))
    Lt('gearcase', [(0, -.30), (.03, -.285), (.052, -.22), (.058, -.05), (.05, .12), (.03, .19), (0, .21)], 'grey', (mx - .0, 0, -.585), ('Y', math.pi / 2), 14)
    add(loft('gear_strut', [sup(mx, .08, .028, -.57, 2.2, 12), sup(mx, .085, .045, -.42, 2.2, 12)], M['grey'], root))
    add(plate('skeg', [(mx + .14, -.63), (mx - .12, -.63), (mx - .16, -.80), (mx - .06, -.80)], .014, M['grey'], root, Matrix.Rotation(math.pi / 2, 4, 'X'), .003))
    Lt('prop_hub', [(.03, -.07), (.036, 0), (.028, .07), (0, .11)], 'steel', (mx - .29, 0, -.585), ('Y', -math.pi / 2), 12)
    blade = [(.075 * math.cos(a) * (1 if math.cos(a) > 0 else .75), .105 + .085 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 14, endpoint=False)]
    for k in range(3): add(plate('prop_blade', blade, .006, M['steel'], root, Matrix.Translation((mx - .32, 0, -.585)) @ Matrix.Rotation(k * 2 * math.pi / 3, 4, 'X') @ Matrix.Rotation(math.radians(58), 4, 'Y'), 0))
    T('fuel_hose', curve([(PX - .02, .16, .34), (TXa - .1, .22, .42), (TXa + .02, .28, sheer(XS) - .02), (XS + .12, .32, deck_z(XS + .1, .3) + .0)], 4), .009, 'rubber', 6)
    # трап на транце
    for s in (-.52, -.80): T('ladder_side', [(TXa - .02, s, .62), (TXa - .09, s, .60), (TXa - .10, s, .08)], .011, 'steel', 6)
    for z in (.14, .34, .54): T('ladder_step', [(TXa - .10, -.52, z), (TXa - .10, -.80, z)], .012, 'steel', 6)

    # ----- учебное хозяйство в кокпите -----
    S0 = SOLE
    Bx('locker', (1.25, .40, .40), 'white', (-2.45, .73, S0 + .20), .02); Bx('locker_cushion', (1.21, .37, .05), 'navy', (-2.45, .73, S0 + .425), .018)
    for k, (dx, m) in enumerate(((-.30, 'orange'), (-.28, 'yellow'), (-.31, 'orange'))): Bx('lifejacket', (.46, .32, .08), m, (-2.45 + dx, .73, S0 + .49 + k * .082), .03, rot=('Z', (.12, -.08, .05)[k]))
    Lt('airhorn', [(0, 0), (.032, 0), (.032, .13), (.012, .14), (.012, .16), (.05, .22), (.052, .225), (0, .225)], 'red', (-1.98, .76, S0 + .45), None, 12)
    Lt('megaphone', [(.03, 0), (.035, .10), (.06, .22), (.12, .34), (.125, .345)], 'white', (-1.96, .62, S0 + .51), ('Y', math.pi / 2), 16); P[-1].data.transform(Matrix.Translation((-1.96, .62, 0)) @ Matrix.Rotation(.5, 4, 'Z') @ Matrix.Translation((1.96, -.62, 0)))
    # запасные знаки: оранжевый цилиндр лежит вдоль борта, жёлтый тетраэдр стоит у транца
    Lt('spare_mark', [(0, -.60), (.14, -.59), (.23, -.54), (.27, -.45), (.27, .45), (.23, .54), (.14, .59), (0, .60)], 'orange', (-2.25, -.70, S0 + .27), ('Y', math.pi / 2), 18)
    for d in (-.3, .3): add(ring_tube('spare_mark_seam', .272, .006, M['rubber'], root, (-2.25 + d, -.70, S0 + .27), 'X', 18, 4))
    add(rtetra('spare_tetra', .40, .60, M['yellow'], root, (-3.02, -.38, S0), .07, 3))
    # канистра
    Bx('jerrycan', (.34, .17, .40), 'red', (-3.08, .55, S0 + .20), .03); Lt('jerrycan_cap', [(.028, 0), (.028, .03), (0, .03)], 'rubber', (-3.19, .55, S0 + .40), None, 10)
    T('jerrycan_handle', curve([(-3.12, .55, S0 + .40), (-3.10, .55, S0 + .45), (-3.0, .55, S0 + .45), (-2.98, .55, S0 + .40)], 3), .012, 'red', 6)
    # запасной якорь Данфорта с цепью и бухта каната
    AX, AY = -1.05, -.74
    Bx('anchor_shank', (.56, .022, .03), 'steel', (AX, AY, S0 + .06), .005, rot=('Y', -.12)); T('anchor_stock', [(AX - .26, AY - .22, S0 + .03), (AX - .26, AY + .22, S0 + .03)], .010, 'steel', 6)
    for s in (1, -1): add(plate('anchor_fluke', [(AX - .27, s * .03), (AX - .27, s * .17), (AX + .12, s * .035)][::s], .008, M['steel'], root, Matrix.Translation((0, AY, S0 + .028)), .002))
    for k in range(4): add(ring_tube('rope_coil', .17 - .012 * (k % 2), .014, M['rope'], root, (-1.42, -.72, S0 + .016 + k * .026), 'Z', 20, 6))
    T('anchor_chain', curve([(AX + .28, AY, S0 + .05), (AX + .34, AY + .08, S0 + .012), (AX + .15, AY + .22, S0 + .012), (-1.30, -.62, S0 + .014)], 4), .009, 'steel', 5)
    # стойка с запасными флагами у рубки
    Bx('flag_rack', (.12, .46, .34), 'grey', (-.72, .70, S0 + .17), .012)
    for k, m in enumerate(('navy', 'white', 'red', 'yellow')):
        y = .53 + k * .11; a = Vector((-.72, y, S0 + .05)); b = Vector((-.86, y + .02, S0 + 1.36)); T('spare_staff', [a, b], .010, 'rope', 6); T('spare_flag', [a.lerp(b, .52), a.lerp(b, .98)], .030, m, 8)
    # отпорный крюк на крыше
    T('boathook', [(-.30, -(RW - .26), ROOF + .02), (1.0, -(RW - .26), ROOF + .0)], .014, 'alu', 8); T('boathook_tip', curve([(1.0, -(RW - .26), ROOF + .0), (1.07, -(RW - .26), ROOF + .0), (1.09, -(RW - .22), ROOF + .0), (1.05, -(RW - .20), ROOF + .0)], 3), .008, 'rubber', 5)

    # ----- название школы на бортах -----
    TV, TF = text_mesh('СИЛА ВЕТРА', .25, .22, .006); tw = max(v[0] for v in TV)
    chev = [[(k * .16, 0), (k * .16 + .075, 0), (k * .16 + .19, .125), (k * .16 + .075, .25), (k * .16, .25), (k * .16 + .115, .125)] for k in range(3)]
    for s in (1, -1):                                            # с левого борта нос слева: строка идёт от носа к корме
        x0 = .95 if s > 0 else -1.70; mp = lambda a, b: (x0 - s * a, s * (side_y(x0 - s * a, .36 + b) + .007), .36 + b)
        add(orient(obj('name', [mp(a + .62, b) for a, b in TV], TF, M['decal'], root, sharp=0), lambda c_: (0, s, 0)))
        for ch in chev:
            Vc, Fc = fill(ch, [], 1.0, lambda a, b: 0.0); add(orient(obj('name_chev', [mp(a, b * .74 + .0) for a, b, _ in Vc], Fc, M['decal2'], root, sharp=0), lambda c_: (0, s, 0)))

    # ----- склейка неподвижного -----
    for o in P:                                                  # самопроверка: у замкнутых деталей объём должен быть положительным
        bm = bmesh.new(); bm.from_mesh(o.data); v = bm.calc_volume(signed=True); closed = all(e.is_manifold for e in bm.edges); bm.free()
        if closed and v < 0: print('ВЫВЕРНУТО', o.name, round(v, 6))
    static = join(P, 'committee_static', root) if glue else None
    for nm, (up, dn, w_, h_) in FL.items():
        f = grid_flag('flag_' + nm, w_, h_, material('flag_' + nm, (1, 1, 1), .9, tex=flag_img(nm), double=True), root, up); f.rotation_euler = (0, 0, math.pi)     # в покое полощут в корму
        if dn is not None: empty('flag_' + nm + '_down', dn, root)
    empty('anchor_line', (MX, 0, MTOP - .40), root)              # точка, от которой считается стартовая линия: мачта с оранжевым флагом
    j = empty('anchor_judge', (-1.72, .12, SOLE), root); j.rotation_euler = (0, 0, math.pi / 2)        # судья стоит лицом к левому борту, к линии
    empty('anchor_horn', (-1.72, .45, SOLE + 1.45), root)
    return dict(root=root, static=static, mast=(MX, MTOP, YARD, ROOF), size=(XS - .47 - .3, XB, 2 * 1.26))

# =====================================================================================================
#                                              ЗНАКИ
# =====================================================================================================
def build_marks():
    reset()
    M = dict(orange=material('mark_orange', (.95, .16, .0), .5), yellow=material('mark_yellow', (.92, .68, .0), .5), black=material('mark_black', (.02, .02, .022), .7),
             web=material('mark_web', (.03, .03, .035), .9), steel=material('mark_steel', (.76, .77, .79), .25, 1), rope=material('mark_rope', (.70, .66, .54), .9),
             staff=material('mark_staff', (.85, .85, .85), .5), flag=material('mark_flag', (1.0, .22, .0), .85, double=True))
    def rode(parent, x0=0.0):
        return [tube('rode', curve([(x0, 0, -.30), (x0 + .05, 0, -.9), (x0 + .5, 0, -2.4), (x0 + 1.6, 0, -4.6)], 4), .010, M['rope'], parent, 5),
                tube('rode_ring', curve([(x0 - .03, 0, -.25), (x0 - .035, 0, -.31), (x0, 0, -.335), (x0 + .035, 0, -.31), (x0 + .03, 0, -.25)], 3), .006, M['steel'], parent, 5)]
    def handle(parent, a, z, R, w=.20, r_out=.05):
        """Ручка из стропы: дуга на боку."""
        c, s = math.cos(a), math.sin(a); pts = [((R - .004) * c, (R - .004) * s, z - w / 2), ((R + r_out) * c, (R + r_out) * s, z - w / 4), ((R + r_out) * c, (R + r_out) * s, z + w / 4), ((R - .004) * c, (R - .004) * s, z + w / 2)]
        o = tube('handle', curve(pts, 4), .012, M['web'], parent, 5)
        return [o] + [rbox('handle_patch', (.012, .07, .07), M['web'], parent, (0, 0, 0), .004, 2) for _ in range(0)]
    # --- цилиндр: надувной знак диаметром 1,04 м, над водой 1,3 м ---
    cyl = empty('mark_cylinder'); R = .52; P = []
    prof = [(0, -.27), (.30, -.27), (.42, -.245), (.49, -.18), (.52, -.06), (.52, .50), (.52, 1.04), (.50, 1.15), (.44, 1.24), (.32, 1.30), (.16, 1.325), (0, 1.33)]
    P.append(lathe('cyl_body', prof, M['orange'], cyl, sides=28))
    P.append(lathe('cyl_base', [(0, -.275), (.305, -.275), (.425, -.25), (.495, -.183), (.525, -.06), (.525, .0)], M['black'], cyl, sides=28))     # чёрное днище с балластом
    for z in (.50, 1.04): P.append(ring_tube('cyl_seam', R + .001, .007, M['orange'], cyl, (0, 0, z), 'Z', 28, 4))
    for k in range(6):                                             # вертикальные сварные швы полотнищ
        a = k * math.pi / 3 + .3; P.append(tube('cyl_vseam', [((r + .001) * math.cos(a), (r + .001) * math.sin(a), z) for r, z in prof[4:-1]], .006, M['orange'], cyl, 3))
    for k in range(3): P += handle(cyl, k * 2 * math.pi / 3, .78, R)
    P.append(lathe('cyl_valve', [(.03, 0), (.03, .012), (.018, .02), (.018, .032), (0, .034)], M['black'], cyl, (.36, .10, 1.262), ('Y', .5), 10))
    P.append(tube('cyl_top_loop', curve([(-.07, 0, 1.325), (-.06, 0, 1.39), (0, 0, 1.42), (.06, 0, 1.39), (.07, 0, 1.325)], 4), .012, M['web'], cyl, 5))
    P.append(rbox('cyl_top_patch', (.24, .10, .008), M['web'], cyl, (0, 0, 1.33), .003, 2))
    P += rode(cyl); join(P, 'mark_cylinder_body', cyl)
    # веха с флажком: стоит в кармане на боку знака
    SX = 0.0; st = [tube('staff', [(SX, 0, 1.30), (SX, 0, 3.42)], .011, M['staff'], cyl, 8), lathe('staff_tip', [(0, -.012), (.016, -.008), (.018, 0), (.016, .008), (0, .012)], M['staff'], cyl, (SX, 0, 3.43), None, 8),
          lathe('staff_socket', [(.022, 0), (.022, .10), (.012, .10)], M['black'], cyl, (SX, 0, 1.31), None, 10)]
    join(st, 'mark_staff', cyl)
    grid_flag('mark_flag', .62, .42, M['flag'], cyl, (SX + .012, 0, 3.18), 8, 5, wave=.035)
    # --- тетраэдр: жёлтый надувной знак высотой 1,5 м ---
    tet = empty('mark_tetra', (3.0, 0, 0)); P = []
    P.append(rtetra('tet_body', 1.02, 1.62, M['yellow'], tet, (0, 0, -.20), .26, 6))
    for k in range(3):
        a = k * 2 * math.pi / 3 + math.pi / 3; rr = .30; P += handle(tet, a, .55, rr, .22, .06)        # ручки на гранях
    P.append(tube('tet_top_loop', curve([(-.06, 0, 1.02), (-.055, 0, 1.15), (0, 0, 1.20), (.055, 0, 1.15), (.06, 0, 1.02)], 4), .012, M['web'], tet, 5))
    P.append(lathe('tet_valve', [(.03, 0), (.03, .012), (.018, .02), (.018, .032), (0, .034)], M['black'], tet, (.0, .16, .86), ('X', -1.1), 10))
    P += rode(tet); join(P, 'mark_tetra_body', tet)
    return dict(cyl=cyl, tet=tet)

def export(name):
    for o in bpy.data.objects:
        if o.type == 'MESH' and not o.data.uv_layers: box_uv(o, 2)
    ms = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in sorted(ms, key=tri, reverse=True): print(f'  {tri(o):7d}  {o.name}')
    print(name, 'ИТОГО треугольников', sum(map(tri, ms)), 'сеток', len(ms))
    p = os.path.join(OUT, name); bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', export_yup=True, export_animations=False, export_morph=False)
    print(name, 'КБ:', os.path.getsize(p) // 1024)

if __name__ == '__main__':
    import render_committee as R
    mode = 'check' if '--check' in ARGS else 'render' if '--render' in ARGS else None; out = ARGS[ARGS.index('--' + mode) + 1] if mode else None
    only = os.environ.get('ONLY', 'committee,marks').split(',')
    if 'committee' in only:
        info = build_committee(mode != 'check')
        if mode != 'check': export('committee.glb')
        print('катер: длина с мотором', round(info['size'][1] - info['size'][0], 2), 'ширина', info['size'][2], 'мачта (x, топ, рей, крыша)', [round(v, 2) for v in info['mast']])
        if mode: R.run(out, 'committee', mode == 'check')
    if 'marks' in only:
        build_marks(); export('marks.glb')
        if mode: R.run(out, 'marks', mode == 'check')
