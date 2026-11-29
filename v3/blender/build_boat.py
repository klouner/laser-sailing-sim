"""Лодка ILCA 7 (Laser) для тренажёра. Запуск: blender --background --python blender/build_boat.py [-- --render]

Размеры с пометкой [П] взяты из чертежей правил класса 2020 года, остальные подобраны: см. blender/README.md.
Узлы модели описаны там же.
"""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix
from common import *

reset()
XS, XB, LOA = -2.10, 2.13, 4.23
X = lambda d: XS + d / 1000                    # расстояние от транца, мм -> x

# ================= обводы =================
D = [0, .048, .095, .143, .19, .238, .286, .333, .381, .429, .476, .524, .571, .619, .667, .714, .762, .81, .857, .905, .952, 1.0]
# полуширина палубы снята с чертежа класса и приведена к ширине 1,37 м
HW = [.508, .531, .566, .596, .622, .649, .669, .680, .685, .685, .670, .645, .616, .577, .536, .489, .435, .372, .294, .214, .126, .046]
hw_s = Spline([XS + LOA * d for d in D], HW)
xs = [-2.10, -1.80, -1.40, -0.90, -0.30, 0.30, 0.90, 1.40, 1.80, 2.05, 2.13]
sheer_s = Spline(xs, [.270, .278, .288, .300, .315, .335, .365, .405, .448, .485, .500])
keel_s = Spline(xs, [.060, -.045, -.120, -.150, -.160, -.152, -.122, -.062, .030, .185, .400])
flat_s = Spline(xs, [.66, .60, .55, .54, .56, .63, .82, 1.15, 1.55, 1.95, 2.2])
def hw(x):
    h = hw_s(x); r = .055; d = x - XS
    if d < r: h -= r - math.sqrt(max(0, r * r - (r - d) ** 2))          # скруглённые углы транца
    rb = .060; e = x - (XB - rb)
    if e > 0: h *= math.sqrt(max(0, 1 - (e / rb) ** 2))            # притуплённый форштевень
    return max(h, 0)
sheer, keel, flat = sheer_s, keel_s, flat_s

# ----- палуба -----
COCK = (-1.26, -0.12, 0.295)                   # кокпит: корма, нос, полуширина (с чертежа)
SLOT = (-0.055, 0.312, 0.0185)                 # щель шверта
MAST_X = 0.96                                  # мачта сразу перед пластиной каннингхэма [П: 2903–2947 от транца]
MAST_R, MAST_R2, BOOM_R = 0.0318, 0.0255, 0.0255
def crown(x, y):
    front = smooth(-.05, .06, x - (.30 - 1.38 * abs(y)))                # носовая палуба выше: V-образный уступ у шверта
    return lerp(.022, .030 + .03 * smooth(.3, 1.5, x), front) * min(1, hw(x) / .22)   # к форштевню погибь сходит на нет
def deck_z(x, y=0.0):
    h = max(hw(x), 1e-3); return sheer(x) + crown(x, y) * max(0, 1 - (y / h) ** 2)

# ================= материалы =================
rng = np.random.default_rng(7)
def tex_nonskid(n=256, cells=32):
    y, x = np.mgrid[0:n, 0:n] / n * cells
    a = np.abs(((x + y) % 2) - 1); b = np.abs(((x - y) % 2) - 1); h = np.clip(np.minimum(a, b) * 2.2, 0, 1); return normal_map('nonskid_n', h * h * (3 - 2 * h), 1.1)
def tex_cloth(n=256):
    y, x = np.mgrid[0:n, 0:n]; h = np.sin(x * math.pi / 2) * .5 * (np.sin(y * math.pi / 4) * .5 + .5) + np.sin(y * math.pi / 2) * .5
    return normal_map('cloth_n', h, .35)
def tex_rope(n=128):
    y, x = np.mgrid[0:n, 0:n] / n; a = np.abs(np.sin((x * 4 + y * 4) * math.pi)); b = np.abs(np.sin((x * 4 - y * 4) * math.pi)); return normal_map('rope_n', np.maximum(a, b) + .6 * np.minimum(a, b), 3.0)
NS, CL, RP = tex_nonskid(), tex_cloth(), tex_rope()
M = dict(
    hull=material('hull', (.80, .81, .82), .16, coat=.8), deck=material('deck', (.74, .75, .76), .34, coat=.3),
    nonskid=material('nonskid', (.56, .58, .60), .78, nmap=NS, nscale=.9), foil=material('foil', (.82, .83, .83), .2, coat=.7),
    alu=material('alu', (.70, .72, .74), .34, 1), steel=material('steel', (.78, .78, .78), .17, 1), black=material('black', (.018, .019, .021), .42),
    rubber=material('rubber', (.02, .021, .022), .82), carbon=material('carbon', (.012, .012, .013), .3, coat=.6),
    web=material('web', (.02, .02, .024), .92, nmap=CL, nscale=1), sheet=material('rope_sheet', (.80, .50, .03), .9, nmap=RP, nscale=1),
    white=material('rope_white', (.82, .83, .84), .9, nmap=RP, nscale=1), blue=material('rope_blue', (.03, .10, .50), .9, nmap=RP, nscale=1),
    red=material('rope_red', (.65, .04, .04), .9, nmap=RP, nscale=1), sleeve=material('sleeve', (.86, .865, .87), .85, nmap=CL, nscale=.6, double=True),
    sail=material('sail', (.90, .905, .91), .68, nmap=CL, nscale=.25, ntile=(40, 76), double=True))

# ================= корпус =================
root = empty('boat'); hull_n = empty('hull', parent=root)
def build_hull():
    xs_ = sorted(set(round(v, 6) for v in [XS + .055 * (1 - math.cos(k / 10 * math.pi / 2)) for k in range(11)] + [XS + .055 + (LOA - .115) * k / 90 for k in range(91)] + [XB - .06 + .06 * math.sin(k / 10 * math.pi / 2) for k in range(11)]))
    NT = 44; V = []; U = []
    for x in xs_:
        h, s, k = hw(x), sheer(x) - .034, keel(x)
        for j in range(NT + 1):
            th = (-1 + 2 * j / NT) * math.pi / 2;
            V.append((x, -h * math.sin(th), s - (s - min(k, s - .004)) * max(0, math.cos(th)) ** flat(x))); U.append((x, j / NT))
    F = []; w = NT + 1
    for i in range(len(xs_) - 1):
        for j in range(NT): a = i * w + j; F.append((a, a + 1, a + 1 + w, a + w))
    F.append(tuple(range(NT + 1)))                                       # транец
    o = obj('hull_shell', V, F, M['hull'], hull_n, uvs=U, sharp=38)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); o.data.set_sharp_from_angle(angle=math.radians(38)); return o

def deck_outline(step=.03):
    xs_ = sorted(set(round(v, 6) for v in [XS + .055 * (1 - math.cos(k / 10 * math.pi / 2)) for k in range(11)] + [XS + .055 + (LOA - .115) * k / 120 for k in range(121)] + [XB - .06 + .06 * math.sin(k / 10 * math.pi / 2) for k in range(11)]))
    right = [(x, -hw(x)) for x in xs_]; left = [(x, hw(x)) for x in reversed(xs_[:-1])]
    tr = [(XS, lerp(hw(XS), -hw(XS), k / 24)) for k in range(1, 24)]
    return right + left + tr

def build_deck():
    out = deck_outline(); rim = resample(rounded_poly([(COCK[0], -COCK[2]), (COCK[1], -COCK[2]), (COCK[1], COCK[2]), (COCK[0], COCK[2])], [.085, .07, .07, .085], 10), .03)
    hole = offset_poly(rim, -.022)
    slot = resample(rounded_poly([(SLOT[0], -SLOT[2]), (SLOT[1], -SLOT[2]), (SLOT[1], SLOT[2]), (SLOT[0], SLOT[2])], [.0184] * 4, 8), .03)
    mast = [(MAST_X + (MAST_R + .003) * math.cos(a), (MAST_R + .003) * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 32, endpoint=False)]
    def side(sg, x0, x1):
        a = [(x, sg * .345) for x in np.linspace(x0, x1, 24)]; b = [(x, sg * (hw(x) - .055)) for x in np.linspace(x1, x0, 24)]; p = a + b
        if sg < 0: p.reverse()
        return resample(rounded_poly(p, [.03 if i in (0, 23, 24, 47) else 0 for i in range(48)], 6), .03)
    patches = [side(s, a, b) for s in (1, -1) for a, b in ((-1.20, -.71), (-.67, -.18))]
    def ccw(p): return p if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1])) > 0 else p[::-1]
    patches = [ccw(p) for p in patches]
    V, F = fill(out, [hole, slot, mast] + patches, .045, deck_z); parts = [obj('d', V, F, M['deck'], hull_n)]
    for p in patches: V, F = fill(p, [], .045, deck_z); parts.append(obj('p', V, F, M['nonskid'], hull_n))
    # кромка: палуба заворачивается на борт отливом, под ним стык с корпусом
    prof = [(0, 0), (-.007, -.0015), (-.0125, -.006), (-.0150, -.013), (-.0145, -.021), (-.011, -.027), (-.005, -.030), (.004, -.033), (.010, -.036)]
    R = []                                                               # отлив повторяет погибь палубы, низ его идёт ровно по верху борта
    for k, (d, dz) in enumerate(prof):
        ring_o = offset_poly(out, d) if d else out
        R.append([(ring_o[i][0], ring_o[i][1], (deck_z(*out[i]) if k < 5 else sheer(out[i][0])) + dz) for i in range(len(out))])
    V, F = rings(R[::-1]); parts.append(obj('edge', V, F, M['deck'], hull_n))
    # кокпит: скруглённый край, стенка с уклоном, галтель, пол
    FZ = lambda x: .118 - .012 * (x - COCK[0]) / (COCK[1] - COCK[0]); R = []
    for k in range(7): a = k / 6 * math.pi / 2; off = -.022 + .022 * math.sin(a); R.append([(x, y, deck_z(*hole[i]) - .022 * (1 - math.cos(a))) for i, (x, y) in enumerate(offset_poly(rim, off) if abs(off) > 1e-9 else rim)])
    for t in (.33, .66, 1): R.append([(x, y, lerp(R[6][i][2], FZ(x) + .035, t)) for i, (x, y) in enumerate(offset_poly(rim, .016 * t))])
    for k in range(1, 7): a = k / 6 * math.pi / 2; R.append([(x, y, FZ(x) + .035 * (1 - math.sin(a))) for x, y in offset_poly(rim, .016 + .035 * (1 - math.cos(a)))])
    V, F = rings(R); w = obj('walls', V, F, M['deck'], hull_n); parts.append(w)
    floor = [(x, y) for x, y, _ in R[-1]]; fp = offset_poly(floor, .03)
    V, F = fill(floor, [fp], .04, lambda x, y: FZ(x)); parts.append(obj('floor', V, F, M['deck'], hull_n))
    V, F = fill(fp, [], .05, lambda x, y: FZ(x)); parts.append(obj('floor_ns', V, F, M['nonskid'], hull_n))
    # колодец шверта и стакан мачты
    for ring_, zt, zb in ((slot, None, lambda x: keel(x) + .01), (mast, None, lambda x: deck_z(MAST_X) - .37)):
        r0 = [(x, y, deck_z(x, y)) for x, y in ring_]; r1 = [(x, y, zb(x)) for x, y in ring_]; V, F = rings([r0, r1]); parts.append(obj('well', V, F, M['deck'], hull_n))
    o = join(parts, 'deck', hull_n)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4); bm.to_mesh(o.data); bm.free()
    for p in o.data.polygons: p.use_smooth = True
    o.data.set_sharp_from_angle(angle=math.radians(42)); box_uv(o, 8.0); return o, FZ

hull_o = build_hull(); deck_o, FZ = build_deck()

# ================= дельные вещи =================
def screw(x, y, z, r=.0035): return lathe('screw', [(r, 0), (r, .0008), (r * .6, .0016), (0, .0018)], M['steel'], hull_n, (x, y, z), sides=10)
def on_deck(x, y, dz=0): return (x, y, deck_z(x, y) + dz)
def block(name, c, r, parent, axis='Y', down=True, w=.020):
    """Блок: шкив, две щёки, ось, оковка."""
    P = []; rot = ('X', math.pi / 2) if axis == 'Y' else ('Y', math.pi / 2)
    P.append(lathe(name, [(0, -w * .32), (r, -w * .32), (r * .86, -w * .1), (r * .86, w * .1), (r, w * .32), (0, w * .32)], M['black'], parent, c, rot, 28))
    for s in (-1, 1):
        P.append(lathe(name, [(0, 0), (r * 1.10, 0), (r * 1.12, w * .1), (r * 1.0, w * .2), (r * .45, w * .26), (0, w * .26)], M['black'], parent, Vector(c), rot, 28) if s > 0 else lathe(name, [(0, 0), (r * 1.10, 0), (r * 1.12, -w * .1), (r * 1.0, -w * .2), (r * .45, -w * .26), (0, -w * .26)], M['black'], parent, Vector(c), rot, 28))
        off = Vector((0, s * w * .36, 0)) if axis == 'Y' else Vector((s * w * .36, 0, 0))
        for v in P[-1].data.vertices: v.co += off
        P.append(lathe(name, [(r * .3, -w * .05), (r * .3, w * .05), (0, w * .08)], M['steel'], parent, Vector(c) + off * 1.75, rot, 14))
    d = 1 if down else -1
    P.append(rbox(name, (.013, w * 1.25, .006), M['steel'], parent, (c[0], c[1], c[2] + d * r * 1.35), .0015))
    for s in (-1, 1):
        o = Vector((0, s * w * .58, 0)) if axis == 'Y' else Vector((s * w * .58, 0, 0)); P.append(rbox(name, (.013, .0022, r * 1.5), M['steel'], parent, Vector(c) + o + Vector((0, 0, d * r * .68)), .0008))
    return P
def eye_strap(x, y, z, rot=0, parent=None, L=.04, h=.014, mat='steel', normal='Z'):
    pts = [(-L / 2, 0, 0)] + [(L * .30 * math.cos(a) * -1, 0, h * math.sin(a)) for a in np.linspace(0, math.pi, 9)] + [(L / 2, 0, 0)]
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, 'Z')
    if normal == 'X': m = m @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    if normal == '-Z': m = m @ Matrix.Rotation(math.pi, 4, 'X')
    o = [tube('eye', [m @ Vector(p) for p in pts], .0024, M[mat], parent or hull_n, 8)]
    for s in (-1, 1): q = plate('eyeb', rounded_poly([(-.007, -.006), (.007, -.006), (.007, .006), (-.007, .006)], .004, 4), .002, M[mat], parent or hull_n, m @ Matrix.Translation((s * L / 2, 0, .001)), .0004); o.append(q)
    return o
def clam(x, y, z, rot=0, parent=None, L=.06):
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, 'Z'); o = []
    o.append(plate('clam', rounded_poly([(-L / 2, -.010), (L / 2, -.010), (L / 2, .010), (-L / 2, .010)], .006, 5), .005, M['black'], parent or hull_n, m @ Matrix.Translation((0, 0, .0025)), .001))
    for s in (-1, 1):
        for k in range(8): o.append(rbox('tooth', (L * .075, .004, .016), M['black'], parent or hull_n, m @ Vector((-L * .38 + k * L * .108, s * .0062, .012)), .001, 1, [('Z', rot + s * .5), ('X', 0)]))
    return o
def cam(x, y, z, parent=None):
    o = [rbox('cam', (.040, .034, .005), M['black'], parent or hull_n, (x, y, z + .0025), .0015)]
    for s in (-1, 1):
        out = [((.0085 + .0035 * (0.5 + .5 * math.cos(a - s * 2.2))) * math.cos(a), (.0085 + .0035 * (0.5 + .5 * math.cos(a - s * 2.2))) * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 22, endpoint=False)]
        o.append(plate('camj', out, .013, M['black'], parent or hull_n, Matrix.Translation((x, y + s * .0115, z + .0115)), .001)); o.append(lathe('camp', [(.003, 0), (.003, .002), (0, .003)], M['steel'], parent or hull_n, (x, y + s * .0115, z + .018), sides=10))
    o.append(tube('bridge', [(x + .017, y - .016, z + .004), (x + .017, y - .016, z + .024), (x + .017, y, z + .028), (x + .017, y + .016, z + .024), (x + .017, y + .016, z + .004)], .0018, M['steel'], parent or hull_n, 8)); return o

fit = []
# рым на носу [П: 3848–3961 от транца]
fit += eye_strap(*on_deck(X(3905), 0), 0, L=.055, h=.018)
# каннингхэм: пластина с двумя блоками [П: 2903–2947] и основание с двумя кулачковыми стопорами [П: 2426–2538]
px = X(2925); pz = deck_z(px)
fit.append(rbox('cunn_plate', (.040, .115, .004), M['steel'], hull_n, (px, 0, pz + .002), .0015))
CUNN_BLOCKS = []
for s in (-1, 1): c = (px, s * .032, pz + .030); CUNN_BLOCKS.append(Vector(c)); fit += block('deckblock', c, .0125, hull_n, 'Y', False, .013); fit.append(screw(px, s * .050, pz + .004))
cx = X(2482); cz = deck_z(cx); fit.append(rbox('cleat_base', (.062, .105, .010), M['black'], hull_n, (cx, 0, cz + .005), .004))
for s in (-1, 1): fit += cam(cx, s * .028, cz + .010)
# опора мачты
fit.append(lathe('mast_collar', [(MAST_R + .004, -.002), (MAST_R + .020, -.002), (MAST_R + .018, .004), (MAST_R + .008, .008), (MAST_R + .0035, .009), (MAST_R + .0035, 0)], M['deck'], hull_n, on_deck(MAST_X, 0), sides=40))
# тормоз шверта и ободок щели
fit.append(plate('board_brake', rounded_poly([(-.020, -.030), (.012, -.038), (.030, -.030), (.030, -.010), (.016, 0), (.030, .010), (.030, .030), (.012, .038), (-.020, .030)], .006, 4), .007, M['rubber'], hull_n, Matrix.Translation(on_deck(SLOT[0] - .012, 0, .0045)), .0015))
for s in (-1, 1): fit.append(screw(SLOT[0] - .020, s * .020, deck_z(SLOT[0], 0) + .008))
rim_ = rounded_poly([(SLOT[0], -SLOT[2]), (SLOT[1], -SLOT[2]), (SLOT[1], SLOT[2]), (SLOT[0], SLOT[2])], [.0184] * 4, 6)
fit.append(tube('slot_rim', [on_deck(x, y, .002) for x, y in resample(offset_poly(rim_, -.004), .03)], .0045, M['deck'], hull_n, 8, True))
# блок гика-шкота с храповиком на переднем краю кокпита
bx = COCK[1] + .012; bz = deck_z(bx); MSB = Vector((bx - .012, 0, bz + .072)); fit += eye_strap(bx, 0, bz, math.pi / 2, L=.045); fit += block('ratchet', MSB, .0285, hull_n, 'Y', False, .026)
fit.append(tube('spring', [(bx - .006 + .010 * math.cos(t), .010 * math.sin(t), bz + .004 + .022 * t / 30) for t in np.linspace(0, 30, 120)], .0012, M['steel'], hull_n, 6))
# шкотовые стопоры на бортах у переднего угла кокпита
for s in (-1, 1): fit += cam(COCK[1] - .04, s * (COCK[2] + .075), deck_z(COCK[1] - .04, COCK[2] + .075))
# поручни на баке
for s in (-1, 1):
    y = s * .36; xa, xb = .46, .82; rail = [(xa, y, deck_z(xa, y) - .002), (xa + .012, y, deck_z(xa, y) + .024)] + [(lerp(xa + .03, xb - .03, t), y, deck_z(lerp(xa, xb, t), y) + .034) for t in np.linspace(0, 1, 7)] + [(xb - .012, y, deck_z(xb, y) + .024), (xb, y, deck_z(xb, y) - .002)]
    fit.append(tube('grab', curve(rail, 4), .0095, M['black'], hull_n, 12))
    for x in (xa, xb): fit.append(rbox('grab_foot', (.045, .026, .006), M['black'], hull_n, on_deck(x, y, .003), .002)); fit.append(screw(x + .013, y, deck_z(x, y) + .006))
# погон: обушки [П: 235–290 от транца] и стопор [П: 684–796]
TX = X(262); TY = .500; tr_eyes = []
for s in (-1, 1): e = on_deck(TX, s * TY, 0); tr_eyes.append(Vector((e[0], e[1], e[2] + .013))); fit += eye_strap(*e, math.pi / 2, L=.045, h=.016)
kx = X(740); fit += clam(kx, 0, deck_z(kx), 0, L=.064)
# ремень откренивания: от тормоза к обушкам на задней стенке кокпита [П]
xa, xb = COCK[1] - .02, COCK[0] + .13; strap = []; N_ = 26
for i in range(N_ + 1): t = i / N_; x = lerp(xa, xb, t); strap.append((x, lerp(deck_z(xa) - .075, FZ(xb) + .060, smooth(0, .25, t)) - .012 * math.sin(math.pi * t)))
V = []; 
for x, z in strap: V += [(x, -.025, z), (x, .025, z), (x, .025, z + .003), (x, -.025, z + .003)]
F = [(i * 4 + a, i * 4 + (a + 1) % 4, i * 4 + 4 + (a + 1) % 4, i * 4 + 4 + a) for i in range(N_) for a in range(4)]
fit.append(recalc(obj('hiking_strap', V, F, M['web'], hull_n, sharp=30)))
zb = strap[-1][1]
for s in (-1, 1): fit += eye_strap(COCK[0] + .020, s * .022, FZ(COCK[0]) + .095, 0, L=.03, normal='X'); fit.append(tube('strap_line', [(xb, s * .012, zb + .001), (COCK[0] + .034, s * .022, FZ(COCK[0]) + .095)], .0028, M['white'], hull_n, 8, uv_len=18))
# самоотливной клапан и сливная пробка
fit.append(rbox('bailer', (.115, .07, .006), M['steel'], hull_n, (COCK[0] + .16, -.13, FZ(COCK[0] + .16) + .003), .002)); fit.append(rbox('bailer_lid', (.085, .05, .004), M['black'], hull_n, (COCK[0] + .16, -.13, FZ(COCK[0] + .16) + .007), .0015))
fit.append(lathe('drain', [(.011, 0), (.011, .004), (.007, .006), (.007, .002), (0, .002)], M['black'], hull_n, (XS + .0005, .20, .20), ('Y', -math.pi / 2), 24))
# петли руля на транце
GUD_X = XS - .022; GZ1, GZ2 = .115, .225
for z in (GZ1, GZ2):
    fit.append(plate('gudgeon', rounded_poly([(-.028, -.010), (.028, -.010), (.028, .010), (-.028, .010)], .006, 4), .003, M['steel'], hull_n, Matrix.Translation((XS - .0015, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Rotation(math.pi / 2, 4, 'Z'), .0006))
    for s in (-1, 1): fit.append(rbox('gud_arm', (.026, .003, .018), M['steel'], hull_n, (XS - .014, s * .009, z), .001))
    fit.append(lathe('gud_eye', [(.0062, -.009), (.0095, -.009), (.0095, .009), (.0062, .009)], M['steel'], hull_n, (GUD_X, 0, z), sides=18))
fit.append(rbox('rudder_clip', (.004, .012, .05), M['steel'], hull_n, (XS - .004, .030, .19), .0008))
fit_o = join(fit, 'fittings', hull_n)

# ================= шверт =================
def foil_mesh(name, poly_le_te, thick, parent, mat, n=28):
    """Перо по передней и задней кромкам: список (xle, xte, z) сверху вниз; профиль симметричный."""
    V = []; NP = 14; R = 2 * NP
    for xl, xt, z in poly_le_te:
        c = max(xl - xt, 1e-3)
        for k in range(R):
            a = (k if k < NP else R - k) / NP; s = 1 if k < NP else -1; xc = a * a
            yt = 5 * (thick / .34) * (.2969 * math.sqrt(xc) - .126 * xc - .3516 * xc**2 + .2843 * xc**3 - .1036 * xc**4)
            V.append((xl - c * xc, s * min(yt * c, thick / 2), z))
    F = [(i * R + k, i * R + (k + 1) % R, (i + 1) * R + (k + 1) % R, (i + 1) * R + k) for i in range(len(poly_le_te) - 1) for k in range(R)]
    F.append(tuple(reversed(range(R)))); F.append(tuple((len(poly_le_te) - 1) * R + k for k in range(R)))
    o = obj(name, V, F, mat, parent, sharp=45); recalc(o); o.data.set_sharp_from_angle(angle=math.radians(45)); return o
SW = math.tan(math.radians(21.5)); CH = .341 / math.cos(math.radians(21.5))   # хорда 341 мм поперёк кромок, скос 21,5° [П]
board_top = deck_z(.13) + .052; board_n = empty('board', (SLOT[1] - .003, 0, board_top), root)
def blade_rows(ch, sweep, z0, z1, rad, n=26):
    """Параллелограмм со скруглением переднего нижнего угла [П: R = 60]."""
    out = []
    for i in range(n + 1):
        z = lerp(z0, z1, i / n); xl = sweep * z; q = (z - z1)
        if q < rad: xl -= rad - math.sqrt(max(0, rad * rad - (rad - q) ** 2))
        out.append((xl, sweep * z - ch, z))
    ex = [(lambda z: (sweep * z - (rad - math.sqrt(max(0, rad * rad - (rad - (z - z1)) ** 2))), sweep * z - ch, z))(z1 + rad * (1 - math.sin(a))) for a in np.linspace(0.1, math.pi / 2, 9)]
    return sorted(set(out + ex), key=lambda r: -r[2])
BD = .052 + (deck_z(.13) - keel(.13)) + .633                              # 680 мм вдоль задней кромки ниже киля [П]
bp = [foil_mesh('board_blade', blade_rows(CH, SW, 0, -BD, .060), .033, board_n, M['foil'])]
bp.append(rbox('board_stop', (.40, .042, .020), M['foil'], board_n, (-CH / 2 + .003, 0, -.018), .006))
bp.append(tube('board_handle', curve([(-.10, 0, -.004), (-.11, 0, .045), (-.16, 0, .062), (-.21, 0, .045), (-.22, 0, -.004)], 6), .0065, M['rubber'], board_n, 12))
bp.append(lathe('board_hole', [(.004, -.019), (.008, -.019), (.008, .019), (.004, .019)], M['steel'], board_n, (-.035, 0, -.028), ('X', math.pi / 2), 16))
join(bp, 'board_mesh', board_n)

# ================= руль =================
rud = empty('rudder', (GUD_X, 0, 0), root); rp = []
HZ0, HZ1 = .055, .362                                                     # оковка руля: две щёки, штырь, болт
for s in (-1, 1):
    rp.append(plate('rhead', rounded_poly([(-.012, HZ0), (-.150, HZ0 - .004), (-.150, HZ0 + .085), (-.085, HZ1), (-.012, HZ1)], [.008, .03, .03, .02, .008], 6), .003, M['alu'], rud, Matrix.Translation((0, s * .0118, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), .0008))
    for q in ((-.095, .100), (-.030, .075), (-.030, .335)): rp.append(lathe('bolt', [(.0065, 0), (.0065, .003), (.004, .0045), (0, .0045)] if s > 0 else [(.0065, 0), (.0065, -.003), (.004, -.0045), (0, -.0045)], M['steel'], rud, (q[0], s * .0133, q[1]), ('X', -math.pi / 2), 14))
rp.append(rbox('rhead_front', (.004, .0266, HZ1 - HZ0), M['alu'], rud, (-.010, 0, (HZ0 + HZ1) / 2), .001))
for z in (GZ1, GZ2): rp.append(lathe('pintle', [(.0058, z - .030), (.0058, z + .022), (0, z + .024)], M['steel'], rud, sides=14)); rp.append(rbox('pintle_arm', (.016, .016, .012), M['steel'], rud, (-.006, 0, z + .018), .002))
blade = empty('rudder_blade', (-.095, 0, .100), rud); RC = .203 / math.cos(math.radians(21.5))     # хорда 203 мм [П]
rows = blade_rows(RC, SW, .055, -.585, .060); rows = [(xl + .085, xt + .085, z) for xl, xt, z in rows]
bm_ = [foil_mesh('rblade', rows, .0195, blade, M['foil'])]; join(bm_, 'rudder_blade_mesh', blade)
join(rp, 'rudder_head', rud)
TIL_Z = HZ1 - .018; til = empty('tiller', (-.02, 0, TIL_Z), rud); T_LEN = 1.08; tp = []
tp.append(tube('tiller_tube', curve([(-.09, 0, 0), (.30, 0, .006), (.75, 0, .022), (T_LEN, 0, .038)], 5), .0125, M['carbon'], til, 18))
tp.append(rbox('tiller_wear', (.10, .028, .004), M['black'], til, (.275, 0, .019), .0015)); tp.append(lathe('tiller_cap', [(0, -.004), (.0122, -.004), (.0122, .010), (.008, .014), (0, .014)], M['black'], til, (T_LEN, 0, .038), ('Y', math.pi / 2), 18))
tp.append(tube('rud_downhaul', [(.12, .012, -.004), (.02, .014, -.02), (-.075, .010, -.08)], .0025, M['white'], til, 8, uv_len=18)); tp.append(rbox('dh_cleat', (.045, .010, .012), M['black'], til, (.14, .016, -.004), .002))
join(tp, 'tiller_mesh', til)
ext = empty('tiller_ext', (T_LEN + .004, 0, .060), til); ep = [tube('ext_tube', [(0, 0, .010), (0, .06, .012), (0, 1.12, .012)], .0098, M['carbon'], ext, 16)]
ep.append(rbox('ext_joint', (.022, .030, .020), M['rubber'], ext, (0, .012, 0), .006)); ep.append(tube('ext_grip', [(0, .70, .012), (0, 1.125, .012)], .0118, M['rubber'], ext, 16)); ep.append(lathe('ext_ball', [(0, -.012), (.010, -.010), (.0155, 0), (.010, .010), (0, .012)], M['rubber'], ext, (0, 1.13, .012), ('X', math.pi / 2), 16))
join(ep, 'tiller_ext_mesh', ext)

# ================= рангоут =================
RAKE = math.radians(3.0); ROOT_Z = .37
step_n = empty('mast_step', on_deck(MAST_X, 0), root); step_n.rotation_euler = (0, -RAKE, 0)
rig = empty('rig', parent=step_n)                                         # вращается вместе с гиком вокруг оси мачты
LOW, TOP_, OVER = 2.865, 3.600, .305                                       # секции мачты [П]
MTOP = LOW + TOP_ - OVER - ROOT_Z; GOOSE = .945 - ROOT_Z; TANG = .445 - ROOT_Z + .03; mp = []
mp.append(tube('mast_low', [(0, 0, lerp(-ROOT_Z + .005, LOW - ROOT_Z, t / 16)) for t in range(17)], MAST_R, M['alu'], rig, 32)); mp.append(tube('mast_top', [(0, 0, lerp(LOW - ROOT_Z - .02, MTOP - .02, t / 24)) for t in range(25)], MAST_R2, M['alu'], rig, 28))
mp.append(lathe('mast_coll', [(MAST_R2, LOW - ROOT_Z - .004), (MAST_R + .0015, LOW - ROOT_Z - .004), (MAST_R + .0015, LOW - ROOT_Z + .022), (MAST_R2 + .001, LOW - ROOT_Z + .030)], M['black'], rig, sides=32)); mp.append(lathe('mast_cap', [(MAST_R2 + .001, MTOP - .03), (MAST_R2 + .001, MTOP - .004), (MAST_R2 - .006, MTOP), (0, MTOP)], M['black'], rig, sides=28))
mp.append(lathe('mast_base', [(0, -ROOT_Z), (MAST_R - .002, -ROOT_Z), (MAST_R + .0004, -ROOT_Z + .012), (MAST_R + .0004, -ROOT_Z + .03)], M['black'], rig, sides=32))
mp.append(rbox('goose_plate', (.006, .045, .075), M['steel'], rig, (-MAST_R - .001, 0, GOOSE), .0015)); mp.append(lathe('goose_pin', [(.0055, -.032), (.0055, .032), (.009, .032), (.009, .038), (0, .038)], M['steel'], rig, (-MAST_R - .022, 0, GOOSE), sides=14))
for z in (-.018, .018): mp.append(rbox('goose_lug', (.036, .026, .005), M['steel'], rig, (-MAST_R - .016, 0, GOOSE + z), .001))
mp.append(rbox('tang', (.050, .005, .032), M['steel'], rig, (-MAST_R - .020, 0, TANG), .0015, rot=('Y', .5)))
mast_o = join(mp, 'mast_mesh', rig)
# --- гик: угол к мачте такой, чтобы шкотовый угол лёг над гиком
FOOT, LUFF, LEECH = 2.750, 5.120, 5.555                                    # парус MKII [П]
cy = (FOOT**2 - LEECH**2 + LUFF**2) / (2 * LUFF); cxs = math.sqrt(FOOT**2 - cy**2); TACK_Z = GOOSE + .095
BL = 2.740; boom = empty('boom', (-MAST_R - .022, 0, GOOSE), rig); BA = math.atan2(TACK_Z + cy - .060 - GOOSE, cxs); boom.rotation_euler = (0, BA, 0); bp = []
bp.append(tube('boom_tube', [(-.030, 0, 0), (-BL, 0, 0)], BOOM_R, M['alu'], boom, 28)); bp.append(rbox('boom_fit', (.06, .034, .034), M['black'], boom, (-.026, 0, 0), .006)); bp.append(lathe('boom_cap', [(0, 0), (BOOM_R + .001, 0), (BOOM_R + .001, .018), (0, .018)], M['black'], boom, (-BL - .004, 0, 0), ('Y', math.pi / 2), 28))
b_at = lambda from_aft: -BL + from_aft                                      # положения от нока гика [П]
BB_AFT, BB_FWD, B_EYE, B_OUT, B_VANG = b_at(.071), b_at(1.653), b_at(1.047), b_at(1.186), -.455
for x in (BB_AFT, BB_FWD): bp += block('boom_block', (x, 0, -BOOM_R - .048), .0225, boom, 'Y', True, .020); bp.append(rbox('bb_strap', (.020, .010, .006), M['steel'], boom, (x, 0, -BOOM_R - .003), .001))
bp += eye_strap(B_EYE, 0, -BOOM_R + .001, 0, boom, L=.05, h=.022, normal='-Z'); bp += clam(B_OUT, 0, BOOM_R - .001, 0, boom, .055); bp += eye_strap(b_at(.016), 0, BOOM_R - .001, 0, boom, L=.03, h=.013)
bp.append(rbox('vang_key', (.085, .012, .026), M['steel'], boom, (B_VANG + .025, 0, -BOOM_R - .009), .003))
bp.append(rbox('clew_strap', (.030, .0545, .0545), M['web'], boom, ((MAST_R + .008 - cxs + MAST_R + .022) / math.cos(BA) + .012, 0, 0), .018)); join(bp, 'boom_mesh', boom)

# ================= парус =================
SUV = (0.0, 2.95, -.12, 5.40)                                             # рамка развёртки паруса: x0, ширина, y0, высота, м
NU, NV = 36, 56; LE = lambda s: (cxs * (1 - s), lerp(cy, LUFF, s))
roach = Spline([0, .25, .5, .75, 1], [0, .175, .245, .185, .0]); lcur = Spline([0, .25, .5, .75, 1], [0, .080, .105, .075, 0])   # горб задней шкаторины и серп передней
SLV_W = 2 * MAST_R + .012; SAIL_X0 = MAST_R + .008                         # ширина кармана и его передний край в осях мачты
hd = .115; ln = Vector((LUFF - cy, cxs)).normalized()
def flat_pt(u, v):
    lx, ly = SLV_W, v * LUFF                                                # размеры идут от переднего угла кармана [П], полотно начинается за карманом
    bx_, by_ = LE(v); extra = roach(v) + lcur(v); ex, ey = bx_ + ln.x * extra * .96 + hd * v**6, by_ + ln.y * extra * .35
    foot = -.085 * math.sin(math.pi * u) * max(0, 1 - v * 9) ** 2            # нижняя шкаторина выпуклая
    return lerp(lx, ex, u), lerp(ly, ey, u) + foot, ex - lx
V = []; U = []; meta = []
for i in range(NU + 1):
    for j in range(NV + 1):
        u, v = i / NU, (j / NV); x, y, ch = flat_pt(u, v); V.append((SAIL_X0 - x, 0, TACK_Z + y)); U.append((x / SUV[1], (y - SUV[2]) / SUV[3])); meta.append((u, v, ch))
F = [(i * (NV + 1) + j, i * (NV + 1) + j + 1, (i + 1) * (NV + 1) + j + 1, (i + 1) * (NV + 1) + j) for i in range(NU) for j in range(NV)]
sail = obj('sail', V, F, M['sail'], rig, uvs=U, sharp=0); sail.shape_key_add(name='Basis')
def key(name, fn):
    k = sail.shape_key_add(name=name)
    for n, (u, v, ch) in enumerate(meta): k.data[n].co = Vector(V[n]) + Vector(fn(u, v, ch))
    k.slider_min = -1; return k
shape = lambda u: math.sin(math.pi * u**.78)
k_f = key('fill', lambda u, v, ch: (0, -.105 * ch * shape(u) * (1 - .25 * v) * (.55 + .45 * smooth(0, .22, v)), 0))       # +1 пузо на правый борт
k_t = key('twist', lambda u, v, ch: ((1 - math.cos(math.radians(16) * v**1.2)) * u * ch, -math.sin(math.radians(16) * v**1.2) * u * ch, 0))
k_b = key('bend', lambda u, v, ch: (-.16 * v * v * max(0, 1 - u * ch / 2.7) ** 2, 0, 0))
wave = lambda ph: (lambda u, v, ch: (0, .11 * (.25 + .75 * u) * (.5 + .5 * (1 - v * .5)) * math.sin(u * 7 + v * 3 + ph) + .045 * (.25 + .75 * u) * math.sin(-u * 13 + v * 5.5 + 2 * ph), 0))
key('luffA', wave(0)); key('luffB', wave(math.pi / 2))                     # полоскание: две формы в квадратуре дают бегущую волну
k_d = key('drop', lambda u, v, ch: (0, 0, -math.sin(math.radians(7)) * (SLV_W + u * ch) * (1 - v) ** 1.6))               # гик вниз на 7°
# карман мачты, окантовка углов, карманы лат с концами
sp = [tube('sleeve', [(-.002, 0, TACK_Z - .004 + (LUFF + .004) * t) for t in np.linspace(0, 1, 40)], [lerp(MAST_R + .0085, MAST_R2 + .0065, t) for t in np.linspace(0, 1, 40)], M['sleeve'], rig, 24, caps=False, uv_len=6)]
sp.append(tube('head_cap', [(0, 0, TACK_Z + LUFF - .004), (0, 0, TACK_Z + LUFF + .012)], MAST_R2 + .007, M['sleeve'], rig, 24)); slv = join(sp, 'sleeve_mesh', rig)
keys_b = [k_b]
for o in (slv, mast_o):
    o.shape_key_add(name='Basis'); k = o.shape_key_add(name='bend'); k.slider_min = -1; keys_b.append(k)
    for n, vt in enumerate(o.data.vertices): v = max(0, (vt.co.z - TACK_Z) / LUFF); k.data[n].co = vt.co + Vector((-.16 * v * v, 0, 0))
for nm, (u, v) in (('tack', (.02, .022)), ('clew', (.985, .006))):
    x, y, _ = flat_pt(u, v); lathe('cringle_' + nm, [(.008, -.004), (.015, -.003), (.0165, 0), (.015, .003), (.008, .004)], M['steel'], rig, (SAIL_X0 - x, 0, TACK_Z + y), ('X', math.pi / 2), 24)

# ================= флюгарка и наклейки =================
WH = TACK_Z - .075; wp = [tube('windex_arm', curve([(MAST_R, 0, WH), (.16, 0, WH), (.30, 0, WH + .01), (.33, 0, WH + .05), (.33, 0, WH + .13)], 5), .003, M['steel'], rig, 8)]
wp.append(rbox('windex_clip', (.012, .075, .030), M['black'], rig, (MAST_R + .004, 0, WH), .004)); join(wp, 'windex_mount', rig)
windex = empty('windex', (.33, 0, WH + .135), rig); M['vane'] = material('vane', (.85, .05, .04), .5); vp = []
vp.append(tube('vane_rod', [(-.15, 0, 0), (.13, 0, 0)], .0016, M['black'], windex, 6)); vp.append(lathe('vane_tip', [(.011, 0), (0, .045)], M['vane'], windex, (.13, 0, 0), ('Y', math.pi / 2), 12))
vp.append(plate('vane_tail', [(-.15, -.004), (-.045, -.004), (-.075, .034), (-.17, .034)], .0012, M['vane'], windex, Matrix.Rotation(math.pi / 2, 4, 'X'), 0)); vp.append(lathe('vane_hub', [(.004, -.006), (.004, .006), (0, .008)], M['black'], windex, sides=10)); join(vp, 'windex_mesh', windex)
M['decal'] = material('decal', (1, 1, 1), .3, alpha=0.0)
for sg, nm in ((-1, 'decal_stbd'), (1, 'decal_port')):
    x0, x1, d0, d1, NX_, NY_ = .30, 1.50, .060, .215, 30, 4; V = []; U = []
    for i in range(NX_ + 1):
        x = lerp(x0, x1, i / NX_); s_, k_ = sheer(x) - .034, keel(x)
        for j in range(NY_ + 1):
            d = lerp(d0, d1, j / NY_); th = math.acos(min(1, (d / (s_ - k_)) ** (1 / flat(x)))); V.append((x, sg * (hw(x) * math.sin(th) + .0025), s_ - d)); U.append((i / NX_ if sg < 0 else 1 - i / NX_, 1 - j / NY_))
    F = [(i * (NY_ + 1) + j, (i + 1) * (NY_ + 1) + j, (i + 1) * (NY_ + 1) + j + 1, i * (NY_ + 1) + j + 1) for i in range(NX_) for j in range(NY_)]
    recalc(obj(nm, V, F, M['decal'], hull_n, uvs=U, sharp=0), flip=False)

# ================= снасти (в покое; в тренажёре их заменяют подвижные) =================
bpy.context.view_layer.update()
def world(o, p): return root.matrix_world.inverted() @ o.matrix_world @ Vector(p)
ropes = empty('ropes', parent=root)
aft, eye_, fwd = world(boom, (BB_AFT, 0, -BOOM_R - .048)), world(boom, (B_EYE, 0, -BOOM_R - .020)), world(boom, (BB_FWD, 0, -BOOM_R - .048))
tb = Vector((TX - .0, 0, deck_z(TX) + .105)); o_ = join(block('traveller_block', (0, 0, 0), .0205, root, 'Y', False, .018), 'traveller_block', root); o_.location = tb
rope('rope_mainsheet', [aft + Vector((0, 0, -.034)), tb + Vector((0, .018, .02)), tb + Vector((0, 0, -.018)), tb + Vector((0, -.018, .02)), aft + Vector((-.022, -.004, 0)), aft + Vector((0, 0, .024)), aft + Vector((.024, 0, .012)), eye_, fwd + Vector((-.02, 0, .014)), fwd + Vector((.004, 0, .022)), fwd + Vector((.022, 0, -.004)), MSB + Vector((.030, 0, .004)), MSB + Vector((.006, 0, -.030)), MSB + Vector((-.030, 0, .004)), (-.46, .10, FZ(-.5) + .10)], .0038, M['sheet'], ropes, [0, 0, 0, 0, 0, 0, .015, .03, 0, 0, 0, 0, 0, .03])
tube('rope_sheet_tail', curve([(-.46, .10, FZ(-.5) + .10), (-.54, .13, FZ(-.5) + .035), (-.66, .16, FZ(-.6) + .006), (-.82, .10, FZ(-.8) + .006), (-.86, -.03, FZ(-.8) + .006), (-.74, -.12, FZ(-.7) + .006), (-.60, -.06, FZ(-.6) + .006), (-.64, .06, FZ(-.6) + .012), (-.80, .16, FZ(-.8) + .006), (-.98, .17, FZ(-.9) + .006)], 8), .0038, M['sheet'], ropes, 8, uv_len=18)
rope('rope_traveller', [tr_eyes[0], (TX, -.02, deck_z(TX) + .082), (TX, .02, deck_z(TX) + .082), tr_eyes[1], (kx, 0, deck_z(kx) + .012), tr_eyes[0]][:5], .0032, M['blue'], ropes, 0)
rope('rope_traveller_b', [tr_eyes[0], (kx, -.004, deck_z(kx) + .012), (kx + .16, -.02, deck_z(kx + .16) + .004)], .0032, M['blue'], ropes, 0)
v0, v1 = Vector((-MAST_R - .045, 0, TANG + .006)), rig.matrix_world.inverted() @ boom.matrix_world @ Vector((B_VANG, 0, -BOOM_R - .028)); VL = (v1 - v0).length
vang = empty('vang', v0, rig); vang.rotation_euler = (0, math.atan2(v1.z - v0.z, -(v1.x - v0.x)), 0); vb = []
for t, rr in ((.16, .022), (.50, .015), (.80, .019)): vb += block('vang_block', (-VL * t, 0, 0), rr, vang, 'Y', True, .018)
vb.append(tube('vang_line', [(0, 0, 0), (-VL, 0, 0)], .0028, M['white'], vang, 8, uv_len=18)); vb.append(tube('vang_line2', [(-VL * .16, -.008, .004), (-VL * .5, -.008, .004)], .0025, M['white'], vang, 8, uv_len=18))
vb.append(tube('vang_line3', [(-VL * .16, .008, -.004), (-VL * .8, .008, -.004)], .0025, M['white'], vang, 8, uv_len=18)); join(vb, 'vang_mesh', vang); vang['length'] = VL
rope('rope_vang_tail', [world(rig, v0) + Vector((-.02, -.02, .0)), on_deck(.62, -.08, .04), on_deck(.45, -.10, .01)], .0025, M['white'], ropes, [.03, 0])
ck = world(rig, (-.10, 0, TACK_Z + .112)); rope('rope_cunningham', [world(rig, (-MAST_R - .02, .012, GOOSE - .04)), ck, CUNN_BLOCKS[1] + Vector((.008, 0, .010)), CUNN_BLOCKS[1] + Vector((-.012, 0, .004)), (cx, .028, cz + .020), (cx - .28, .10, deck_z(cx - .28, .10) + .005)], .0025, M['red'], ropes, 0)
cw = world(rig, (SAIL_X0 - cxs, 0, TACK_Z + cy)); rope('rope_outhaul', [cw, world(boom, (b_at(.016), 0, BOOM_R + .010)), world(boom, (b_at(.2), 0, BOOM_R + .006)), world(boom, (-.06, .012, BOOM_R + .006)), CUNN_BLOCKS[0] + Vector((.008, 0, .010)), CUNN_BLOCKS[0] + Vector((-.012, 0, .004)), (cx, -.028, cz + .020), (cx - .25, -.10, deck_z(cx - .25, -.10) + .005)], .0025, M['blue'], ropes, 0)
rope('rope_bungee', [(SLOT[1] - .03, 0, board_top - .02), on_deck(MAST_X - .5, .06, .03), on_deck(X(3905), 0, .014)], .0028, M['black'], ropes, 0)
for nm, p in (('anchor_cunn_block', CUNN_BLOCKS[1]), ('anchor_out_block', CUNN_BLOCKS[0]), ('anchor_cunn_cleat', (cx, .028, cz + .020)), ('anchor_out_cleat', (cx, -.028, cz + .020)), ('anchor_bungee_deck', on_deck(MAST_X - .5, .06, .03)), ('anchor_mainsheet', MSB), ('anchor_traveller_l', tr_eyes[1]), ('anchor_traveller_r', tr_eyes[0]), ('anchor_traveller_cleat', (kx, 0, deck_z(kx) + .012)), ('anchor_bow', on_deck(X(3905), 0, .012)), ('anchor_board_top', (SLOT[1] - .03, 0, board_top - .02)), ('anchor_floor', (-.6, 0, FZ(-.6)))): empty(nm, p, root)
for nm, p in (('anchor_boom_aft', (BB_AFT, 0, -BOOM_R - .048)), ('anchor_boom_eye', (B_EYE, 0, -BOOM_R - .020)), ('anchor_boom_fwd', (BB_FWD, 0, -BOOM_R - .048)), ('anchor_vang', (B_VANG, 0, -BOOM_R - .028)), ('anchor_outhaul', (b_at(.016), 0, BOOM_R + .01)), ('anchor_out_fwd', (-.06, .012, BOOM_R + .006))): empty(nm, p, boom)
for nm, p in (('anchor_tack', (SAIL_X0 - SLV_W - .03, 0, TACK_Z + .112)), ('anchor_cunn_base', (-MAST_R - .02, .012, GOOSE - .04)), ('anchor_mast_top', (0, 0, MTOP)), ('anchor_tang', (-MAST_R - .045, 0, TANG)), ('anchor_clew', (SAIL_X0 - cxs, 0, TACK_Z + cy)), ('anchor_gooseneck', (-MAST_R - .022, 0, GOOSE))): empty(nm, p, rig)
for o in bpy.data.objects:
    if o.type == 'MESH' and not o.data.uv_layers: box_uv(o, 4)

# ================= выгрузка =================
tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
ms = [o for o in bpy.data.objects if o.type == 'MESH']; total = sum(map(tri, ms))
for o in sorted(ms, key=tri, reverse=True): print(f'  {tri(o):7d}  {o.name}')
print('ИТОГО треугольников', total, 'сеток', len(ms)); print('размеры: шверт ниже киля', round(BD - .052 - (deck_z(.13) - keel(.13)), 3), 'топ мачты над палубой', round(MTOP, 3), 'гик над палубой', round(GOOSE, 3), 'угол гика', round(math.degrees(BA), 1))
k_f.value = 0
OUT = os.path.join(HERE, '..', 'public', 'models'); os.makedirs(OUT, exist_ok=True)
import json
def pt(p): return [round(float(c), 4) for c in p]
meta_json = dict(
    cockpit=dict(xBack=COCK[0], xFront=COCK[1], half=COCK[2], r=.08, depth=round(deck_z(-.7, COCK[2] + .05) - FZ(-.7), 4)),
    floor=[[x, round(FZ(x), 4)] for x in (COCK[0], COCK[1])],
    deck=[[round(x, 3), round(deck_z(x, 0), 4), round(deck_z(x, min(hw(x), COCK[2] + .12)), 4), round(hw(x), 4)] for x in np.arange(XS, XB + .001, .09)],   # x, высота по оси, высота бортовой палубы, полуширина
    sail=dict(uv=SUV, x0=SAIL_X0, tackZ=TACK_Z, sleeve=SLV_W, luff=LUFF, leech=[pt(flat_pt(1, v)[:2]) for v in np.linspace(0, 1, 25)], foot=[pt(flat_pt(u, 0)[:2]) for u in np.linspace(0, 1, 13)]),
    vangLength=round(VL, 4), boomAngle=round(BA, 4), mastTop=round(MTOP, 4), tillerLength=T_LEN, extLength=1.13, slot=SLOT, mastX=MAST_X, boardRake=21.5)
json.dump(meta_json, open(os.path.join(HERE, '..', 'public', 'models', 'boat.json'), 'w'))
def export(name):
    p = os.path.join(OUT, name); bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', export_yup=True, export_morph=True, export_morph_normal=True, export_animations=False); print(name, 'КБ:', os.path.getsize(p) // 1024)
export('boat.glb')
if '--render' in sys.argv:
    import render_boat; render_boat.run(dict(fill=k_f, twist=k_t, drop=k_d, bend=keys_b, sail=sail), sys.argv[sys.argv.index('--render') + 1])

# облегчённая модель для соперников и слабых телефонов: те же узлы и формы, меньше треугольников, без снастей в покое
for o in list(ropes.children): bpy.data.objects.remove(o, do_unlink=True)
RATIO = {'hull_shell': .30, 'deck': .22, 'fittings': .10, 'boom_mesh': .14, 'mast_mesh': .30, 'sleeve_mesh': .35, 'board_mesh': .25, 'rudder_head': .2, 'rudder_blade_mesh': .25, 'tiller_mesh': .25, 'tiller_ext_mesh': .4, 'windex_mount': .4, 'windex_mesh': .6, 'vang_mesh': .15, 'traveller_block': .15}
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    if o.name.startswith('cringle'): bpy.data.objects.remove(o, do_unlink=True); continue
    if o.name not in RATIO: continue
    keys = o.data.shape_keys
    if keys:                                   # упрощение ломает формы: у мачты и кармана их две, пересобирать не будем
        continue
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = RATIO[o.name]; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
print('облегчённая: треугольников', sum(tri(o) for o in bpy.data.objects if o.type == 'MESH')); export('boat_lod.glb')
