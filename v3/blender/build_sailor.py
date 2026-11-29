"""Матрос для тренажёра: человек из MPFB (MakeHuman, CC0) в экипировке лазериста, со скелетом и весами.
Запуск: blender --background --python blender/build_sailor.py [-- --render ПАПКА] [--pose sit] [--stage N] [--ratio 0.74]
Без --factory-startup: расширение MPFB берётся из профиля пользователя. VIEWS=face,hand ограничивает снимки.
Нужно расширение MPFB: blender --online-mode --command extension install -e mpfb   (см. LICENSES.md)
"""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import bpy, bmesh, addon_utils
import numpy as np
from mathutils import Vector, Matrix, Quaternion
from mathutils.kdtree import KDTree
from common import *

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None): return ARGS[ARGS.index(name) + 1] if name in ARGS else default
STAGE = int(arg('--stage', 99)); HEIGHT = 1.78

reset()
addon_utils.enable('bl_ext.blender_org.mpfb', default_set=False)
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

# ================= тело и скелет =================
macro = dict(gender=.86, age=.5, muscle=.66, weight=.46, proportions=.62, height=.6, cupsize=.5, firmness=.5, race=dict(asian=.08, caucasian=.84, african=.08))
body = HumanService.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=.1, macro_detail_dict=macro)
TargetService.bake_targets(body)
rig = HumanService.add_builtin_rig(body, 'game_engine', import_weights=True)
body.name = 'sailor_body'; rig.name = 'sailor'
VG = lambda n: body.vertex_groups[n].index
def in_group(v, gi): return any(g.group == gi for g in v.groups)
def weight(v, gi):
    for g in v.groups:
        if g.group == gi: return g.weight
    return 0.0

# лишняя вспомогательная геометрия MakeHuman: остаются тело и глазные яблоки
bm = bmesh.new(); bm.from_mesh(body.data); dl = bm.verts.layers.deform.verify()
keep = {VG('body'), VG('helper-l-eye'), VG('helper-r-eye')}
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not (keep & set(v[dl].keys()))], context='VERTS')
bm.to_mesh(body.data); bm.free()
# рост
h0 = max((body.matrix_world @ v.co).z for v in body.data.vertices); k = HEIGHT / h0
rig.scale = (k, k, k); print('исходный рост', round(h0, 3), 'родитель тела:', body.parent and body.parent.name)
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); body.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
print('ЭТАП 1: вершин', len(body.data.vertices), 'граней', len(body.data.polygons), 'рост', round(max((body.matrix_world @ v.co).z for v in body.data.vertices), 3), 'масштабы', tuple(body.scale), tuple(rig.scale))

def render(out, views, res=(900, 1100), samples=40):
    sc = bpy.context.scene
    if not sc.world:
        w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.45, .55, .70, 1); bg.inputs[1].default_value = .7
        l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3.2; l.angle = .05; lo = bpy.data.objects.new('sun', l); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(55), math.radians(8), math.radians(-35))
        sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = True
        try:
            pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
            for d in pr.devices: d.use = True
            sc.cycles.device = 'GPU'
        except Exception as e: print('GPU нет:', e)
        sc.view_settings.view_transform = 'AgX'; cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
    co = sc.camera; only = os.environ.get('VIEWS', '').split(',') if os.environ.get('VIEWS') else None
    for n, (a, b, f) in views.items():
        if only and n not in only: continue
        co.location = a; co.rotation_euler = (Vector(b) - Vector(a)).to_track_quat('-Z', 'Y').to_euler(); co.data.lens = f
        sc.render.resolution_x, sc.render.resolution_y = res; sc.render.filepath = os.path.join(out, n + '.png'); bpy.ops.render.render(write_still=True)

VIEWS = {'front': ((0, -4.6, 1.0), (0, 0, .92), 50), 'side': ((4.6, -.3, 1.0), (0, 0, .92), 50), 'back': ((-1.6, 4.2, 1.3), (0, 0, .95), 50),
         'face': ((.28, -.85, 1.70), (0, -.05, 1.63), 70), 'hand': ((.75, -.75, 1.05), (.50, -.22, 1.02), 80)}
if STAGE <= 1:
    if arg('--render'): render(arg('--render'), VIEWS)
    sys.exit(0)

# ================= хват: пальцы сжаты вокруг шкота или удлинителя румпеля (20 мм) =================
def activate(o, mode='OBJECT'):
    if bpy.context.view_layer.objects.active and bpy.context.object and bpy.context.object.mode != 'OBJECT': bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    if mode != 'OBJECT': bpy.ops.object.mode_set(mode=mode)
def turn(name, axis, deg):
    """Поворот кости вокруг оси в осях скелета, через её начало."""
    pb = rig.pose.bones[name]; h = pb.head.copy()
    pb.matrix = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-h) @ pb.matrix; bpy.context.view_layer.update()
FINGERS = ('index', 'middle', 'ring', 'pinky'); GRIP = {}
CURL = dict(index=(58, 88, 48), middle=(64, 92, 50), ring=(68, 94, 52), pinky=(72, 94, 54))
activate(rig, 'POSE')
for s, sx in (('l', 1), ('r', -1)):
    P = rig.pose.bones; hb = lambda n: P[f'{n}_{s}']
    across = (hb('pinky_01').head - hb('index_01').head).normalized(); along = (hb('middle_01').head - hb('hand').head).normalized()
    n = across.cross(along).normalized()
    if n.dot(Vector((-sx, 0, -1))) < 0: n = -n                               # ладонь смотрит к бедру и вниз
    for f in FINGERS:
        d = (hb(f + '_01').tail - hb(f + '_01').head).normalized(); ax = d.cross(n).normalized()
        for seg, deg in zip(('01', '02', '03'), CURL[f]): turn(f'{f}_{seg}_{s}', ax, deg)
    pts = [hb(f + seg).head for f in FINGERS for seg in ('_01', '_02', '_03')] + [hb(f + '_03').tail for f in FINGERS]
    c = sum(pts, Vector()) / len(pts); GRIP[s] = (c.copy(), across.copy(), n.copy(), along.copy())
    # (центр и ось зажатого предмета — середина петли из пальцев — посчитаны выше)
    # большой палец обходит предмет с другой стороны и ложится поверх указательного и среднего
    def outside(p, d): r = (p - c) - across * (p - c).dot(across); return p + r.normalized() * d
    mid = lambda f: (hb(f + '_02').head + hb(f + '_02').tail) / 2
    aims = (('01', lambda: hb('index_01').head + n * .030 + along * .012 - across * .020), ('02', lambda: outside(mid('index'), .016) - across * .004), ('03', lambda: outside(mid('middle'), .014) - across * .006))
    for seg, aim in aims:
        pb = hb('thumb_' + seg); d = (pb.tail - pb.head).normalized(); q = d.rotation_difference((aim() - pb.head).normalized())
        turn(f'thumb_{seg}_{s}', Vector(q.axis), math.degrees(q.angle))
bpy.ops.object.mode_set(mode='OBJECT')
# поза становится позой покоя: сетка деформируется, скелет запоминает новое положение, веса остаются
activate(body)
for m in list(body.modifiers):
    if m.type == 'ARMATURE': bpy.ops.object.modifier_apply(modifier=m.name)
    else: body.modifiers.remove(m)
activate(rig, 'POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
mod = body.modifiers.new('Armature', 'ARMATURE'); mod.object = rig
print('ЭТАП 2: хват', {s: [round(x, 3) for x in g[0]] for s, g in GRIP.items()})
if STAGE <= 2:
    for s, (c, ax, n, al) in GRIP.items():                                   # контрольная трубка 20 мм в кулаке
        tube('probe_' + s, [c - ax * .09, c + ax * .09], .010, None, None, 16)
    VIEWS.update(handfar=((1.2, -2.2, 1.3), (.3, -.1, 1.1), 60), hand=((.80, -.75, 1.02), (.47, -.22, .98), 85), hand2=((.40, -.9, .80), (.47, -.22, .98), 85), hand3=((1.0, .1, 1.3), (.47, -.22, .98), 85))
    if arg('--render'): render(arg('--render'), VIEWS)
    sys.exit(0)

# ================= подготовка сетки: веса, лишние кости, упрощение =================
me = body.data; BN = rig.data.bones
bh = lambda n: BN[n].head_local.copy(); bt = lambda n: BN[n].tail_local.copy()
def gnames(): return {g.index: g.name for g in body.vertex_groups}
nm = gnames(); tips = body.vertex_groups.new(name='tips')                     # дальние фаланги: у перчаток пальцы открыты
for v in me.vertices:
    w = sum(g.weight for g in v.groups if nm[g.group][-5:-2] == '_03')
    if w > 0: tips.add([v.index], min(1, w), 'REPLACE')
def merge(src, dst):
    d = body.vertex_groups[dst]
    for s in src:
        g = body.vertex_groups.get(s)
        if not g: continue
        add = [(v.index, e.weight) for v in me.vertices for e in v.groups if e.group == g.index and e.weight > 0]
        for i, w in add: d.add([i], w, 'ADD')
        body.vertex_groups.remove(g)
drop = []
for s in 'lr':
    f = [f'{a}_{b}_{s}' for a in FINGERS + ('thumb',) for b in ('01', '02', '03')]; merge(f, 'hand_' + s); merge(['ball_' + s], 'foot_' + s); drop += f + ['ball_' + s]
activate(rig, 'EDIT')
for n in drop: rig.data.edit_bones.remove(rig.data.edit_bones[n])
bpy.ops.object.mode_set(mode='OBJECT'); BN = rig.data.bones
BONES = [b.name for b in BN]
for g in list(body.vertex_groups):
    if g.name not in BONES and g.name not in ('tips', 'lips', 'ears', 'scalp', 'helper-l-eye', 'helper-r-eye'): body.vertex_groups.remove(g)
VG = lambda n: body.vertex_groups[n].index
# веса ног запоминаются для ботинок до того, как стопы будут удалены
FOOTV = {s: [(v.co.copy(), weight(v, VG('calf_' + s)), weight(v, VG('foot_' + s))) for v in me.vertices if v.co.z < .30 and v.co.x * (1 if s == 'l' else -1) > 0] for s in 'lr'}
EYE = {s: sum((v.co for v in me.vertices if in_group(v, VG(f'helper-{s}-eye'))), Vector()) / 72 for s in 'lr'}
EZ = EYE['l'].z; print('глаза', [round(x, 3) for x in EYE['l']], 'шея', [round(x, 3) for x in bh('neck_01')], 'плечо', [round(x, 3) for x in bh('upperarm_l')], 'таз', [round(x, 3) for x in bh('thigh_l')], 'колено', [round(x, 3) for x in bh('calf_l')], 'голеностоп', [round(x, 3) for x in bh('foot_l')], 'запястье', [round(x, 3) for x in bh('hand_l')])
while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
# стопы уходят: вместо них ботинки; срез спрятан в голенище
BOOT_TOP = .175
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < BOOT_TOP - .045], context='VERTS'); bm.to_mesh(me); bm.free()
RATIO = float(arg('--ratio', .74))
if RATIO < 1:                                                                # чем больше вес, тем сильнее упрощение: лицо берегётся
    dg = body.vertex_groups.new(name='deci'); gi = {n: VG(n) for n in ('head', 'hand_l', 'hand_r', 'lips', 'ears', 'scalp')}
    for v in me.vertices:
        w = .62
        if weight(v, gi['hand_l']) + weight(v, gi['hand_r']) > .3: w = .5
        elif weight(v, gi['head']) > .5: w = .38 if in_group(v, gi['ears']) else .3 if (in_group(v, gi['scalp']) or v.co.y > -.02) else .2
        if in_group(v, gi['lips']) or (abs(v.co.z - EZ) < .03 and v.co.y < -.06 and weight(v, gi['head']) > .5): w = .1
        dg.add([v.index], w, 'REPLACE')
    activate(body); m = body.modifiers.new('deci', 'DECIMATE'); m.ratio = RATIO; m.vertex_group = 'deci'; m.vertex_group_factor = 1.0; m.use_symmetry = True; m.symmetry_axis = 'X'
    bpy.ops.object.modifier_apply(modifier='deci'); body.vertex_groups.remove(body.vertex_groups['deci'])
for p in me.polygons: p.use_smooth = True
print('ЭТАП 3: вершин', len(me.vertices), 'треугольников', sum(len(p.vertices) - 2 for p in me.polygons))
if STAGE <= 3:
    if arg('--render'): render(arg('--render'), VIEWS)
    sys.exit(0)

# ================= экипировка =================
# Одежда облегающая, поэтому это само тело, разрезанное по границам вещей и окрашенное по областям.
# Жилет и кепка — оболочки, выдавленные из тела; ботинки, козырёк и очки построены отдельно.
R_TOP, R_PANTS, R_GLOVE, R_SKIN, R_VEST, R_TRIM, R_CAP, R_BOOT, R_EYE, R_NECKCAP, R_PAD = range(11)
HEAD_REGIONS = (R_SKIN, R_CAP, R_EYE)
bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.verify(); REG = bm.faces.layers.int.new('region')
W = lambda v, n: v[dl].get(VG(n), 0.0)
def cut(f, eps=.0025):
    """Режет сетку по линии f(p) = 0: границы вещей идут ровно, а не по случайным рёбрам."""
    val = {v: f(v) for v in bm.verts}; new = []
    for v, x in val.items():
        if abs(x) < eps: val[v] = 0.0
    for e in list(bm.edges):
        a, b = e.verts; fa, fb = val[a], val[b]
        if fa * fb < 0: _, nv = bmesh.utils.edge_split(e, a, fa / (fa - fb)); val[nv] = 0.0; new.append(nv)
    zero = [v for v, x in val.items() if x == 0.0 and v.is_valid]             # и новые вершины, и те, что уже лежали на линии
    if zero: bmesh.ops.connect_verts(bm, verts=zero, check_degenerate=True)
class _Probe:
    """Точка в центре грани с усреднёнными весами: для неё работают те же функции границ, что и для вершин."""
    def __init__(s, co, face): s.co = co; s.face = face
    def __getitem__(s, layer):
        out = {}
        for v in s.face.verts:
            for k, w in v[layer].items(): out[k] = out.get(k, 0) + w / len(s.face.verts)
        return out

NECK = bh('neck_01'); SH = bh('upperarm_l'); HIPZ = bh('thigh_l').z
# воротник: кожа выше, сзади линия выше, чем спереди
f_collar = lambda v: (NECK.z + .016 + .35 * (v.co.y - NECK.y)) - v.co.z if (W(v, 'head') + W(v, 'neck_01') > .15 and abs(v.co.x) < .12) else 1.0
# манжеты и перчатки
def f_wrist(s):
    a, b = bh('lowerarm_' + s), bh('hand_' + s); d = (b - a).normalized(); p = a.lerp(b, .93)
    return lambda v: -(v.co - p).dot(d) if (W(v, 'lowerarm_' + s) + W(v, 'hand_' + s) > .5) else 1.0
# жилет: низ на рёбрах, круглые проймы вокруг плеч, вырез горловины
VB, VT, RN, RA = HIPZ + .165, NECK.z + .004, .084, .108
def f_vest(v):
    x, y, z = v.co
    return max(VB - z, z - VT, abs(x) - .215, min(RN - math.hypot(x, y + .026), z - (SH.z - .09)), RA - math.hypot(abs(x) - (SH.x + .026), z - (SH.z - .026)))
# кепка: край на лбу выше, на затылке ниже; уши снаружи
CAPF, CAPB = EZ + .052, EZ + .004
f_cap = lambda v: (CAPF - (CAPF - CAPB) * (v.co.y + .115) / .215) - v.co.z if W(v, 'head') > .5 else 1.0
# накладки хайкеров: задняя половина бедра, на них висят при откренивании
def f_pad(v):
    s = 'l' if v.co.x > 0 else 'r'
    if W(v, 'thigh_' + s) + W(v, 'pelvis') < .5: return 1.0
    a, b = bh('thigh_' + s), bh('calf_' + s); t = (v.co.z - a.z) / (b.z - a.z); ya = a.y + (b.y - a.y) * t
    return max((HIPZ - .40) - v.co.z, v.co.z - (HIPZ - .035), .012 - (v.co.y - ya), abs(abs(v.co.x) - abs(a.x) - (abs(b.x) - abs(a.x)) * t) - .085)
for f in (f_collar, f_wrist('l'), f_wrist('r'), f_vest, f_cap, f_pad): cut(f)
bm.faces.ensure_lookup_table()
eyes = {VG('helper-l-eye'), VG('helper-r-eye')}
for face in bm.faces:
    p = _Probe(face.calc_center_median(), face); z = p.co.z
    if all(eyes & set(v[dl].keys()) for v in face.verts): face[REG] = R_EYE
    elif f_collar(p) < 0: face[REG] = R_SKIN
    elif f_wrist('l')(p) < 0 or f_wrist('r')(p) < 0: face[REG] = R_GLOVE
    elif f_vest(p) < 0: face[REG] = R_VEST
    elif f_pad(p) < 0: face[REG] = R_PAD
    elif z < VB + .03 and W(p, 'hand_l') + W(p, 'hand_r') + W(p, 'lowerarm_l') + W(p, 'lowerarm_r') < .3: face[REG] = R_PANTS
    else: face[REG] = R_TOP
for v in bm.verts:
    if eyes & set(v[dl].keys()): v[dl].clear(); v[dl][VG('head')] = 1.0

def shell(faces, thick, rim, region, trim_region, fall=.05, shape=None):
    """Оболочка поверх тела: копия граней, выдавленная по нормалям, с бортиком по краю. Тело под ней удаляется."""
    fs = set(faces); edge = [e for f in fs for e in f.edges if sum(1 for lf in e.link_faces if lf in fs) == 1]
    bverts = {v for e in edge for v in e.verts}; kd = KDTree(len(bverts)); bl = list(bverts)
    for i, v in enumerate(bl): kd.insert(v.co, i)
    kd.balance(); normals = {v: v.normal.copy() for f in fs for v in f.verts}
    ret = bmesh.ops.duplicate(bm, geom=list(fs)); vmap = ret['vert_map']
    for v, n in normals.items():
        d = kd.find(v.co)[2]; t = rim + (thick - rim) * smooth(0, fall, d)
        if shape: t *= shape(v, n)
        vmap[v].co = v.co + n * t
    for f in fs: ret['face_map'][f][REG] = region
    for e in edge:
        f = next(lf for lf in e.link_faces if lf in fs); l = next(l for l in f.loops if l.edge == e); a, b = l.vert, l.link_loop_next.vert
        nf = bm.faces.new((a, b, vmap[b], vmap[a])); nf[REG] = trim_region; nf.smooth = True
    bmesh.ops.delete(bm, geom=list(fs), context='FACES')
    return [ret['face_map'][f] for f in fs], [vmap[v] for v in bl]
bm.normal_update()
vest_faces, _ = shell([f for f in bm.faces if f[REG] == R_VEST], .026, .011, R_VEST, R_TRIM, .045, lambda v, n: .62 + .38 * abs(n.y))
bm.normal_update()
capsrc = [f for f in bm.faces if f[REG] == R_SKIN and f_cap(_Probe(f.calc_center_median(), f)) < 0]
cap_faces, cap_rim = shell(capsrc, .0075, .0055, R_CAP, R_CAP, .03)
bmesh.ops.subdivide_edges(bm, edges=list({e for f in cap_faces for e in f.edges}), cuts=1, smooth=1.0, use_grid_fill=True)   # тулья круглая, без граней
print('ЭТАП 4: жилет граней', len(vest_faces), 'кепка', len(cap_faces))

# ---------- ботинки: оболочка вокруг стопы и голеностопа, подошва плоская ----------
def boot(s):
    pts = [p for p, wc, wf in FOOTV[s]]; A = bh('foot_' + s); K = bh('calf_' + s); kd = KDTree(len(pts))
    for i, p in enumerate(pts): kd.insert(p, i)
    kd.balance(); low = [p for p in pts if p.z < .06]; ytoe = min(p.y for p in low); tx = [p.x for p in low if p.y < ytoe + .04]; xtoe = sum(tx) / len(tx)
    shin = lambda z: A + (K - A) * ((z - A.z) / (K.z - A.z))
    sp = curve([(xtoe, ytoe - .006, .024), (xtoe, ytoe + .035, .028), ((xtoe + A.x) / 2, ytoe + .10, .036), (A.x, A.y - .050, .046), (A.x, A.y - .008, .078), tuple(shin(.122)), tuple(shin(BOOT_TOP))], 3)
    NS = 16; rings = []
    for i, O in enumerate(sp):
        T = (sp[min(i + 1, len(sp) - 1)] - sp[max(i - 1, 0)]).normalized(); U = Vector((1, 0, 0)); U = (U - T * U.dot(T)).normalized(); Wv = T.cross(U)
        slab = [p - O for p in pts if abs((p - O).dot(T)) < .018 and (p - O).length < .13]
        ext = [max([q.dot(d) for q in slab] + [.008]) + .0055 for d in (U, -U, Wv, -Wv)]            # габариты стопы в плоскости сечения
        rings.append([O, U, Wv] + ext)
    for k in range(3, 7):                                                    # габариты сглаживаются вдоль ботинка
        vals = [r[k] for r in rings]
        for i in range(1, len(rings) - 1): rings[i][k] = .25 * vals[i - 1] + .5 * vals[i] + .25 * vals[i + 1]
    def section(i):
        O, U, Wv, xp, xn, yp, yn = rings[i]; k = (.42, .8)[i] if i < 2 else 1; out = []
        for j in range(NS):
            a = 2 * math.pi * j / NS; c, sn = math.cos(a), math.sin(a); e = 2 / 2.9
            out.append(O + U * (math.copysign(abs(c) ** e, c) * (xp if c > 0 else xn) * k) + Wv * (math.copysign(abs(sn) ** e, sn) * (yp if sn > 0 else yn) * k))
        return out
    def vert(p):
        p = Vector(p); p.z = 0 if p.z < .016 else p.z; v = bm.verts.new(p); _, idx, _ = kd.find(p); _, wc, wf = FOOTV[s][idx]
        if p.z < .06 or wc + wf < 1e-4: wc, wf = 0, 1
        v[dl][VG('calf_' + s)] = wc / (wc + wf); v[dl][VG('foot_' + s)] = wf / (wc + wf); return v
    V = [[vert(p) for p in section(i)] for i in range(len(rings))]; O = rings[-1][0]
    V.append([vert(O + (p - O) * .86 - Vector((0, 0, .012))) for p in section(len(rings) - 1)])   # отворот голенища внутрь
    tip = vert(sp[0] + Vector((0, -.004, 0))); faces = []
    for i in range(len(V) - 1):
        for j in range(NS): faces.append(bm.faces.new((V[i][j], V[i][(j + 1) % NS], V[i + 1][(j + 1) % NS], V[i + 1][j])))
    for j in range(NS): faces.append(bm.faces.new((tip, V[0][(j + 1) % NS], V[0][j])))
    for f in faces: f[REG] = R_BOOT; f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    c = sum((f.calc_center_median() for f in faces), Vector()) / len(faces)                  # наружу: от оси ботинка
    if sum((f.calc_center_median() - c).dot(f.normal) for f in faces) < 0: bmesh.ops.reverse_faces(bm, faces=faces)
for s in 'lr': boot(s)

# ---------- цвета по областям: атрибут на углах граней даёт чёткие границы вещей ----------
C = dict(top=(.02, .065, .21), pants=(.045, .05, .06), pad=(.20, .21, .24), glove=(.04, .04, .047), palm=(.17, .18, .20), skin=(.66, .38, .24), lips=(.44, .17, .13),
         hair=(.05, .034, .024), cap=(.84, .84, .84), boot=(.02, .02, .023), sole=(.38, .38, .38), eye=(.78, .78, .76), iris=(.035, .02, .012), stubble=(.33, .2, .14), blush=(.63, .27, .19), white=(1, 1, 1))
mixc = lambda a, b, t: tuple(a[i] + (b[i] - a[i]) * clamp(t) for i in range(3))
COL = bm.loops.layers.color.new('Col'); UVL = bm.loops.layers.uv.new('UVMap')
def color_of(face, v):
    r = face[REG]; x, y, z = v.co
    if r == R_TOP or r == R_NECKCAP: return C['top']
    if r == R_PANTS: return C['pants']
    if r == R_PAD: return C['pad']
    if r == R_GLOVE:                                                          # манжета с липучкой светлее, кончики пальцев открыты
        cuff = max(-f_wrist('l')(v), -f_wrist('r')(v)) < .024
        return mixc(C['palm'] if cuff else C['glove'], C['skin'], (W(v, 'tips') - .45) * 12)
    if r == R_BOOT: return C['sole'] if z < .013 else C['boot']
    if r == R_CAP: return C['cap']
    if r == R_EYE: return C['iris'] if y < EYE['l'].y - .0095 else C['eye']
    if r == R_SKIN:
        c = C['skin']
        if VG('ears') in v[dl]: c = mixc(c, C['blush'], .5)
        c = mixc(c, C['blush'], .45 * math.exp(-((abs(x) - .045) ** 2 + (z - (EZ - .045)) ** 2) / .0006) * (y < -.07))        # щёки
        c = mixc(c, C['stubble'], .55 * smooth(EZ - .05, EZ - .085, z) * smooth(-.02, -.06, y) * (z > NECK.z + .02))      # щетина
        if VG('lips') in v[dl]: c = mixc(c, C['lips'], .8)
        brow = math.exp(-(((abs(x) - .033) / .024) ** 4 + ((z - (EZ + .021 - .10 * (abs(x) - .033))) / .0065) ** 2)) * (y < -.09)
        c = mixc(c, C['hair'], .92 * brow)
        if VG('scalp') in v[dl] or (y > -.02 and z > EZ - .035 and VG('ears') not in v[dl]): c = mixc(c, C['hair'], smooth(-.045, -.02, y) if z < EZ + .03 else 1)   # короткие волосы под кепкой
        return c
    return C['white']
zmin, zmax = VB, VT + .03
for face in bm.faces:
    r = face[REG]; vest = r in (R_VEST, R_TRIM); us = []
    for l in face.loops:
        l[COL] = (*(C['white'] if vest else color_of(face, l.vert)), 1.0)
        if r == R_VEST: x, y, z = l.vert.co; us.append(.5 + math.atan2(x, -y) / (2 * math.pi)); l[UVL].uv = (us[-1], .06 + .92 * clamp((z - zmin) / (zmax - zmin)))
        else: l[UVL].uv = (.02, .02)
    if r == R_VEST and max(us) - min(us) > .5:                                # грань на шве развёртки сзади
        for l in face.loops:
            if l[UVL].uv.x < .5: l[UVL].uv.x += 1
    face.material_index = 1 if vest else 0; face.smooth = True
bm.to_mesh(me); bm.free()

# ---------- материалы ----------
def vmat(name, rough, metal=0.0, tex=None, double=False, rgb=(1, 1, 1)):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Base Color'].default_value = (*rgb, 1)
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    if tex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = tex; mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1
        nt.links.new(t.outputs['Color'], mx.inputs[6]); nt.links.new(vc.outputs['Color'], mx.inputs[7]); nt.links.new(mx.outputs[2], b.inputs['Base Color'])
    elif rgb == (1, 1, 1): nt.links.new(vc.outputs['Color'], b.inputs['Base Color'])
    m.use_backface_culling = not double; return m
def vest_texture(n=512):
    v, u = np.mgrid[0:n, 0:n] / (n - 1); v = 1 - v; c = np.ones((n, n, 3)) * np.array([.86, .13, .012]); dark = np.array([.022, .022, .026])
    side = ((np.abs(u - .25) < .058) | (np.abs(u - .75) < .058)) & (v < .60); c[side] = dark                     # эластичные бока
    c[(np.abs(((v - .06) / .115) % 1 - .5) > .485) & ~side] *= .80                                                # строчки пенных секций
    band = (v > .40) & (v < .455) & ~side; c[band] = np.array([.62, .63, .65])                                     # светоотражающая полоса
    c[(np.abs(u - .5) < .007)] = dark; c[(np.abs(u - .5) < .016) & (v > .80) & (v < .86)] = np.array([.5, .5, .52])  # молния и замок
    c[v < .05] = dark; c[(v > .9)] *= .9
    return image('vest_c', np.clip(c, 0, 1), True)
M_SUIT = vmat('sailor_suit', .78); M_VEST = vmat('sailor_vest', .86, tex=vest_texture()); M_SKIN = vmat('sailor_skin', .62); M_GLASS = vmat('sailor_glass', .12, .55, rgb=(.012, .013, .016), double=True)
me.materials.append(M_SUIT); me.materials.append(M_VEST)

# ---------- голова отдельным узлом: её прячут при виде из глаз ----------
head = body.copy(); head.data = me.copy(); head.name = 'sailor_head'; bpy.context.collection.objects.link(head)
for o, keep_head in ((body, False), (head, True)):
    b2 = bmesh.new(); b2.from_mesh(o.data); rl = b2.faces.layers.int['region']
    bmesh.ops.delete(b2, geom=[f for f in b2.faces if (f[rl] in HEAD_REGIONS) != keep_head], context='FACES')
    bmesh.ops.delete(b2, geom=[v for v in b2.verts if not v.link_faces], context='VERTS')
    if not keep_head:                                                         # срез шеи закрыт: сверху в тело не заглянуть
        loop = [e for e in b2.edges if len(e.link_faces) == 1 and all(v.co.z > NECK.z - .06 and abs(v.co.x) < .12 for v in e.verts)]
        r = bmesh.ops.edgeloop_fill(b2, edges=loop); cl = b2.loops.layers.color['Col']
        for f in r['faces']:
            f[rl] = R_NECKCAP
            for l in f.loops: l[cl] = (*C['top'], 1)
    b2.to_mesh(o.data); b2.free()
head.data.materials.clear(); head.data.materials.append(M_SKIN)
for p in head.data.polygons: p.material_index = 0

# ---------- козырёк и очки ----------
hv = np.array([v.co for v in head.data.vertices]); gcap = [tuple(v.co) for v in head.data.vertices if v.co.z > CAPB - .01]
ears = [v.co for v in head.data.vertices if any(g.group == VG('ears') for g in v.groups)]
yc = (hv[:, 1].min() + hv[:, 1].max()) / 2
def col_obj(o, rgb, bone='head'):
    a = o.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    for d in a.data: d.color = (*rgb, 1)
    g = o.vertex_groups.new(name=bone); g.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE'); return o
# край кепки по углу вокруг головы
rim = sorted((math.atan2(x, -(y - yc)), math.hypot(x, y - yc), z) for x, y, z in (tuple(v.co) for v in head.data.vertices) if abs(z - (CAPF - (CAPF - CAPB) * (y + .115) / .215)) < .004 and z > EZ)
ra = np.array(rim); ra = ra[np.abs(ra[:, 0]) < 1.45]; fitR = np.polyfit(ra[:, 0], ra[:, 1], 4); fitZ = np.polyfit(ra[:, 0], ra[:, 2], 4); PM = math.radians(64); NPH, NSV = 16, 5; top = []; bot = []
for i in range(NPH + 1):
    ph = -PM + 2 * PM * i / NPH; R = float(np.polyval(fitR, ph)) + .004; zr = float(np.polyval(fitZ, ph)) + .002; k = ph / PM
    L = max(.003, .074 * (1 - k * k) ** .75); d = (Vector((0, -1, 0)) * .72 + Vector((math.sin(ph), -math.cos(ph), 0)) * .28).normalized()
    for j in range(NSV + 1):
        t = j / NSV; p = Vector((R * math.sin(ph), yc - R * math.cos(ph), zr)) + d * (t * L) - Vector((0, 0, .22 * t * L + .012 * t * k * k))
        top.append(p + Vector((0, 0, .0016))); bot.append(p - Vector((0, 0, .0022)))
w = NSV + 1; F = []
for i in range(NPH):
    for j in range(NSV): a = i * w + j; b = a + w; F.append((a, a + 1, b + 1, b)); n = len(top); F.append((n + a, n + b, n + b + 1, n + a + 1))
    a = i * w + NSV; b = a + w; F.append((a, len(top) + a, len(top) + b, b))
visor = recalc(obj('visor', top + bot, F, M_SKIN, None, sharp=50)); col_obj(visor, (.0, .07, .55))
ca = visor.data.color_attributes['Col']
for p in visor.data.polygons:
    if p.normal.z < -.3:
        for li in p.loop_indices: ca.data[li].color = (.03, .03, .035, 1)
# очки: щиток по эллипсу вокруг лица, перемычка, дужки к ушам
face = hv[(hv[:, 1] < -.02)]; ybrow = face[(np.abs(face[:, 0]) < .035) & (face[:, 2] > EZ - .002) & (face[:, 2] < EZ + .02)][:, 1].min()
xt = np.abs(face[(np.abs(face[:, 2] - EZ) < .012) & (face[:, 1] > -.10) & (face[:, 1] < -.05)][:, 0]).max(); etop = max(ears, key=lambda p: p.z)
GA, GB = xt + .004, .094; GY = ybrow - .010 + GB; GZ = EZ + .001
ell = lambda ph, sg, z: Vector((sg * GA * math.sin(ph), GY - GB * math.cos(ph), z))
parts = []
for sg in (1, -1):
    P0, P1 = math.radians(8.5), math.radians(62); NL, NVt = 10, 4; V = []; out = []
    hh = lambda u: .0225 * max(0, 1 - abs(u) ** 3.4) ** (1 / 3.4) * (1 - .16 * (u < 0) * abs(u))
    for i in range(NL + 1):
        ph = P0 + (P1 - P0) * i / NL; u = 2 * i / NL - 1
        for j in range(NVt + 1): t = 2 * j / NVt - 1; V.append(ell(ph, sg, GZ + t * hh(u * .97) * (.86 if t > 0 else 1.0) + .002 * (1 - u * u)))
    F = [(i * (NVt + 1) + j, i * (NVt + 1) + j + 1, (i + 1) * (NVt + 1) + j + 1, (i + 1) * (NVt + 1) + j) for i in range(NL) for j in range(NVt)]
    parts.append(col_obj(obj('lens', V, F, M_GLASS, None, sharp=0), (1, 1, 1)))
    for k in range(24):                                                       # оправа по контуру линзы
        a = 2 * math.pi * k / 24; u = math.cos(a); ph = (P0 + P1) / 2 + (P1 - P0) / 2 * u; t = math.sin(a)
        sq = lambda c: math.copysign(abs(c) ** (2 / 3.4), c); u = sq(math.cos(a)); t = sq(math.sin(a)); ph = (P0 + P1) / 2 + (P1 - P0) / 2 * u
        out.append(ell(ph, sg, GZ + t * .0225 * (1 - .16 * (u < 0) * abs(u)) * (.86 if t > 0 else 1.0) + .002 * (1 - u * u)) + Vector((0, -.0006, 0)))
    parts.append(col_obj(tube('frame', out, .0014, M_GLASS, None, 5, closed=True), (1, 1, 1)))
    tp = [ell(P1, sg, GZ + .006), ell(math.radians(80), sg, GZ + .007), ell(math.radians(93), sg, (GZ + etop.z) / 2 + .006), Vector((sg * (abs(etop.x) - .002), etop.y - .004, etop.z + .004)), Vector((sg * (abs(etop.x) - .008), etop.y + .022, etop.z - .008))]
    parts.append(col_obj(tube('temple', curve(tp, 3), .0019, M_GLASS, None, 5), (1, 1, 1)))
parts.append(col_obj(tube('bridge', curve([ell(math.radians(8.5), 1, GZ + .010), ell(0, 1, GZ + .012) + Vector((0, -.002, 0)), ell(math.radians(8.5), -1, GZ + .010)], 4), .0022, M_GLASS, None, 5), (1, 1, 1)))
for o in parts + [visor]:
    while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name='UVMap')
activate(head)
for o in parts + [visor]: o.select_set(True)
bpy.ops.object.join()
for o in (body, head):
    o.parent = rig
    for g in list(o.vertex_groups):
        if g.name not in BONES: o.vertex_groups.remove(g)
    o.data.set_sharp_from_angle(angle=math.radians(55))
    if 'region' in o.data.attributes: o.data.attributes.remove(o.data.attributes['region'])
    o.data.color_attributes.active_color = o.data.color_attributes['Col']; o.data.color_attributes.render_color_index = 0

# ---------- точки для тренажёра: хват кистей и глаза ----------
def bone_empty(name, bone, co, x=None, y=None):
    e = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(e); e.empty_display_size = .03; m = Matrix.Translation(co)
    if x is not None:
        x = x.normalized(); y = (y - x * y.dot(x)).normalized(); z = x.cross(y); r = Matrix((x, y, z)).transposed().to_4x4(); m = m @ r
    e.parent = rig; e.parent_type = 'BONE'; e.parent_bone = bone; bpy.context.view_layer.update(); e.matrix_world = m; return e
for s, (c, across, n, along) in GRIP.items(): bone_empty('grip_' + s, 'hand_' + s, c, across, n)      # X — ось предмета в кулаке, Y — из ладони
bone_empty('eye', 'head', (EYE['l'] + EYE['r']) / 2)
bone_empty('head_top', 'head', Vector((0, yc, max(v.co.z for v in head.data.vertices))))

tris = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
print('ИТОГО: тело', tris(body), 'голова', tris(head), 'всего', tris(body) + tris(head), 'костей', len(rig.data.bones))
for b in rig.data.bones: print('  кость', b.name, 'длина', round(b.length, 3), 'начало', [round(x, 3) for x in b.head_local])
OUT = os.path.join(HERE, '..', 'public', 'models'); path = os.path.join(OUT, 'sailor.glb')
if STAGE >= 5:
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_skins=True, export_animations=False, export_morph=False, export_vertex_color='MATERIAL', export_all_vertex_colors=False)
    print('glb, КБ:', os.path.getsize(path) // 1024)
if arg('--render'):
    if arg('--pose') == 'sit':                                                # проверка весов: сидя, колени под 90°, руки вперёд
        activate(rig, 'POSE')
        for s, sx in (('l', 1), ('r', -1)):
            turn('thigh_' + s, Vector((1, 0, 0)), -88); turn('calf_' + s, Vector((1, 0, 0)), 88)
            turn('upperarm_' + s, Vector((0, 1, 0)), sx * 42); turn('upperarm_' + s, Vector((1, 0, 0)), -62); turn('lowerarm_' + s, Vector((0, 0, 1)), sx * 55)
        turn('spine_02', Vector((1, 0, 0)), 18); turn('neck_01', Vector((1, 0, 0)), -12)
        bpy.ops.object.mode_set(mode='OBJECT')
        VIEWS = {'sit_front': ((1.8, -3.6, 1.6), (0, -.25, 1.05), 50), 'sit_side': ((4.2, -.6, 1.3), (0, -.25, 1.05), 50), 'sit_back': ((-2.2, 3.4, 1.9), (0, -.2, 1.05), 50), 'sit_knee': ((1.3, -1.7, 1.25), (.1, -.35, .9), 60)}
    else:
        VIEWS.update(face=((.30, -.80, 1.72), (0, -.06, 1.66), 75), faceside=((.85, -.25, 1.70), (0, -.04, 1.66), 75), hand=((.90, -.80, 1.22), (.52, -.26, 1.07), 85), torso=((.9, -1.9, 1.5), (0, 0, 1.30), 55), boots=((.9, -1.1, .45), (.15, -.08, .1), 60), backtop=((-.9, 1.7, 1.75), (0, 0, 1.45), 55))
    render(arg('--render'), VIEWS)
