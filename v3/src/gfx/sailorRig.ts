// Матрос из Blender (public/models/sailor.glb): загрузка и постановка позы.
// Позу задают точками в осях лодки (x вперёд, y вверх, z на правый борт, метры), сцена правая.
// Торс ставится по тазу и направлениям, руки и ноги решаются двухзвенной обратной кинематикой от настоящих
// суставов модели: кисть и стопа приходят в цель точно, даже если плечо модели не совпало с расчётным.
// Каждый кадр поза считается от позы покоя заново: ошибка не накапливается.
import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import './gltf';

export type P = { x: number; y: number; z: number };
/** Рука: плечо, локоть, кисть; grip — единичное направление предмета, зажатого в кулаке. */
export interface ArmLimb { shoulder: P; elbow: P; hand: P; grip: P }
/** Нога: тазобедренный сустав, колено, голеностоп; toe — точка носка на высоте голеностопа. */
export interface LegLimb { hip: P; knee: P; ankle: P; toe: P }
export type Limb = ArmLimb | LegLimb;
export interface SailorPose {
  hip: P;                 // центр таза: середина между тазобедренными суставами
  up: P;                  // единичный: от таза к основанию шеи
  front: P;               // единичный: куда смотрит грудь
  neck: P;                // единичный: направление шеи и головы
  headYaw: number; headTilt: number; headRoll: number;   // рад: поворот вокруг «вверх» (к левому плечу +), наклон (подбородок вверх +), крен (к правому плечу +)
  /** true — углы головы заданы в осях лодки, как в версии 2 (лицо к носу при нулях); иначе относительно груди и шеи. */
  headAbsolute?: boolean;
  arch: number;           // прогиб спины, м (0,015–0,08): поясница уходит назад, как при откренивании
  armL: ArmLimb; armR: ArmLimb;
  legL: LegLimb; legR: LegLimb;
}
export interface SailorLengths {
  thigh: number; shin: number; upperArm: number; foreArm: number; shoulderHalf: number; hipHalf: number; torso: number;
  /** от запястья до середины кулака и от шеи до глаз: пригодится расчёту поз */
  hand: number; neckToEye: number;
}
export interface SailorRig {
  root: TransformNode;
  meshes: AbstractMesh[];
  setPose(p: SailorPose): void;
  setFirstPerson(on: boolean): void;
  /** Глаза в осях parent. */
  eye(out: Vector3): Vector3;
  lengths: SailorLengths;
  /** Где сейчас сустав или точка модели в осях parent: для снастей и проверок. Имена: кости и grip_l, grip_r, eye. */
  point(name: string, out: Vector3): Vector3;
}

const BONES = ['Root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
  'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'] as const;
type BoneName = (typeof BONES)[number];
interface Bone { name: string; node: TransformNode; parent: Bone | null; p0: Vector3; r0: Quaternion; q: Quaternion; p: Vector3 }

// ---------- малая векторная математика на общих временных объектах ----------
const V = () => new Vector3();
const t1 = V(), t2 = V(), t3 = V(), tq1 = new Quaternion(), tq2 = new Quaternion();
const set = (o: Vector3, p: P) => o.set(p.x, p.y, p.z);
const addS = (o: Vector3, v: Vector3, k: number) => { o.x += v.x * k; o.y += v.y * k; o.z += v.z * k; return o; };
const rot = (q: Quaternion, v: Vector3, out: Vector3) => v.rotateByQuaternionToRef(q, out);
/** Убирает из v составляющую вдоль единичного n и нормирует; false, если ничего не осталось. */
function orth(v: Vector3, n: Vector3, out: Vector3): boolean {
  const d = Vector3.Dot(v, n); out.set(v.x - n.x * d, v.y - n.y * d, v.z - n.z * d);
  const l = out.length(); if (l < 1e-5) return false;
  out.scaleInPlace(1 / l); return true;
}
const bx = V(), by = V(), bz = V();
/** Поворот, который ставит ось X вдоль x, а ось Y как можно ближе к yHint. */
function basis(x: Vector3, yHint: Vector3, out: Quaternion): Quaternion {
  bx.copyFrom(x).normalize();
  if (!orth(yHint, bx, by)) { t3.set(bx.y, bx.z, bx.x); orth(t3, bx, by); }
  Vector3.CrossToRef(bx, by, bz);
  return Quaternion.RotationQuaternionFromAxisToRef(bx, by, bz, out);
}
/** Поворот из положения покоя (x0, y0) в нынешнее (x, y). */
function delta(x: Vector3, y: Vector3, x0: Vector3, y0: Vector3, out: Quaternion): Quaternion {
  basis(x0, y0, tq1); Quaternion.InverseToRef(tq1, tq1); basis(x, y, tq2);
  return tq2.multiplyToRef(tq1, out);
}
const arcA = V(), arcB = V();
function arc(from: Vector3, to: Vector3, out: Quaternion): Quaternion {
  arcA.copyFrom(from).normalize(); arcB.copyFrom(to).normalize();
  if (Vector3.Dot(arcA, arcB) < -0.9999) { t3.set(arcA.y, arcA.z, arcA.x); orth(t3, arcA, t3); return Quaternion.RotationAxisToRef(t3, Math.PI, out); }
  return Quaternion.FromUnitVectorsToRef(arcA, arcB, out);
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const WRIST_MAX = 1.45;

/** src — адрес файла или уже скачанные байты модели (так в игре: один файл на всех матросов). */
export async function loadSailor(scene: Scene, src: string | ArrayBufferView, parent: TransformNode | null): Promise<SailorRig> {
  const box = await LoadAssetContainerAsync(src, scene, typeof src === 'string' ? undefined : { pluginExtension: '.glb' });
  box.addAllToScene();
  const nodes = new Map<string, TransformNode>();
  for (const n of [...box.transformNodes, ...box.meshes]) nodes.set(n.name, n as TransformNode);
  const need = (name: string): TransformNode => { const n = nodes.get(name); if (!n) throw new Error(`В модели матроса нет узла «${name}»`); return n; };
  const top = box.rootNodes.filter((n) => !n.parent) as TransformNode[];

  // ---- поза покоя: мировые положения суставов, пока модель стоит в начале координат ----
  for (const n of top) n.computeWorldMatrix(true);
  const sc = V();
  const bones = new Map<string, Bone>();
  for (const name of BONES) {
    const node = need(name); node.computeWorldMatrix(true);
    const b: Bone = { name, node, parent: null, p0: V(), r0: new Quaternion(), q: Quaternion.Identity(), p: V() };
    node.getWorldMatrix().decompose(sc, b.r0, b.p0);
    if (Math.abs(sc.x - 1) + Math.abs(sc.y - 1) + Math.abs(sc.z - 1) > 1e-3) throw new Error(`Кость «${name}» с масштабом: модель матроса собрана неверно`);
    b.p.copyFrom(b.p0); bones.set(name, b);
  }
  for (const b of bones.values()) b.parent = bones.get((b.node.parent as TransformNode | null)?.name ?? '') ?? null;
  const B = (n: BoneName) => bones.get(n)!;
  // узел над корневой костью стоит на месте: его мировой поворот и положение постоянны
  const above = B('Root').node.parent as TransformNode | null;
  const aboveR = new Quaternion(), aboveP = V();
  if (above) above.getWorldMatrix().decompose(sc, aboveR, aboveP); else aboveR.copyFromFloats(0, 0, 0, 1);
  const mark = (name: string) => { const n = need(name); n.computeWorldMatrix(true); return n.getAbsolutePosition().clone(); };
  const eye0 = mark('eye');
  const side = (s: 'l' | 'r') => {
    const g = need('grip_' + s); g.computeWorldMatrix(true); const gq = new Quaternion(); const gp = V(); g.getWorldMatrix().decompose(sc, gq, gp);
    const axis = rot(gq, new Vector3(1, 0, 0), V());                       // ось предмета в кулаке
    const up = B(`upperarm_${s}`), lo = B(`lowerarm_${s}`), hand = B(`hand_${s}`), th = B(`thigh_${s}`), calf = B(`calf_${s}`), foot = B(`foot_${s}`);
    const dU = lo.p0.subtract(up.p0).normalize(), dL = hand.p0.subtract(lo.p0).normalize();
    const dT = calf.p0.subtract(th.p0).normalize(), dS = foot.p0.subtract(calf.p0).normalize();
    return {
      clav: B(`clavicle_${s}`), up, lo, hand, th, calf, foot, dU, dL, dT, dS,
      elbowAxis: Vector3.Cross(dU, dL).normalize(),                         // вокруг неё сгибается локоть: рука в покое уже согнута
      l1: Vector3.Distance(up.p0, lo.p0), l2: Vector3.Distance(lo.p0, hand.p0), t1: Vector3.Distance(th.p0, calf.p0), t2: Vector3.Distance(calf.p0, foot.p0),
      gripOff: gp.subtract(hand.p0), gripAxis: axis,
      qU: new Quaternion(), qL: new Quaternion(), qH: Quaternion.Identity(), flip: 1,
    };
  };
  const L = side('l'), R = side('r');
  // оси тела в покое: вверх от таза к шее, вправо по тазу, вперёд — их произведение
  const hipMid0 = L.th.p0.add(R.th.p0).scale(0.5);
  const up0 = B('neck_01').p0.subtract(hipMid0); const torso = up0.length(); up0.scaleInPlace(1 / torso);
  const right0 = V(); orth(R.th.p0.subtract(L.th.p0), up0, right0);
  const front0 = Vector3.Cross(up0, right0);
  const left0 = right0.scale(-1);                                           // вокруг неё сгибается колено
  const neckDir0 = B('head').p0.subtract(B('neck_01').p0).normalize();
  const spine: { b: Bone; k: number }[] = (['pelvis', 'spine_01', 'spine_02', 'spine_03'] as BoneName[]).map((n, i, a) => {
    const b = B(n), next = B(i + 1 < a.length ? a[i + 1] : 'neck_01');
    const mid = (Vector3.Dot(b.p0.subtract(hipMid0), up0) + Vector3.Dot(next.p0.subtract(hipMid0), up0)) / 2 / torso;
    return { b, k: 0.5 - clamp(mid, 0, 1) };                              // доля общего изгиба: низ спины откинут назад, верх наклонён вперёд
  });
  const lengths: SailorLengths = {
    thigh: L.t1, shin: L.t2, upperArm: L.l1, foreArm: L.l2, shoulderHalf: Vector3.Distance(L.up.p0, R.up.p0) / 2, hipHalf: Vector3.Distance(L.th.p0, R.th.p0) / 2,
    torso, hand: L.gripOff.length(), neckToEye: Vector3.Distance(B('neck_01').p0, eye0),
  };

  for (const n of top) n.parent = parent;
  const meshes = box.meshes.filter((m) => m.getTotalVertices() > 0);
  for (const m of meshes) { m.alwaysSelectAsActiveMesh = true; m.isPickable = false; }
  const headMesh = meshes.filter((m) => m.name.startsWith('sailor_head') || m.parent?.name === 'sailor_head');

  // ---------- постановка позы ----------
  const up = V(), front = V(), right = V(), neck = V(), v = V(), w = V(), a = V(), c = V(), hint = V(), axis = V(), pp = V(), ax = V(), mid = V(), end = V(), dir = V();
  const qBody = new Quaternion(), qFix = new Quaternion(), qT = new Quaternion(), qA = new Quaternion(), wr = new Quaternion(), pr = new Quaternion();
  const hip = V(), grip = V(), poleArm = V(), poleLeg = V();

  /** Положение дочерней кости: родитель повёрнут на q относительно покоя. */
  const place = (b: Bone) => { const p = b.parent!; rot(p.q, t1.copyFrom(b.p0).subtractInPlace(p.p0), t2); b.p.copyFrom(p.p).addInPlace(t2); };
  function torsoPass(arch: number, fix: Quaternion | null) {
    const bend = clamp(8 * arch / torso, 0, 1.3);
    for (const s of spine) {
      Quaternion.RotationAxisToRef(right, bend * s.k, qA); qA.multiplyToRef(qBody, s.b.q);
      if (fix) fix.multiplyToRef(s.b.q, s.b.q);
    }
    const pel = spine[0].b; rot(pel.q, t1.copyFrom(hipMid0).subtractInPlace(pel.p0), t2); pel.p.copyFrom(hip).subtractInPlace(t2);
    for (let i = 1; i < spine.length; i++) place(spine[i].b);
  }
  /** Двухзвенная кинематика: от корня a к цели c, средний сустав в сторону hint. Возвращает достигнутый конец в end. */
  function twoBone(l1: number, l2: number, pole: Vector3) {
    ax.copyFrom(c).subtractInPlace(a); const dist = ax.length();
    if (dist < 1e-5) ax.copyFrom(pole).scaleInPlace(-1); else ax.scaleInPlace(1 / dist);
    const D = clamp(dist, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4), x = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    if (!orth(t1.copyFrom(hint).subtractInPlace(a), ax, pp) && !orth(pole, ax, pp)) { t3.set(ax.y, ax.z, ax.x); orth(t3, ax, pp); }
    addS(addS(mid.copyFrom(a), ax, x), pp, h); addS(end.copyFrom(a), ax, D);
    Vector3.CrossToRef(pp, ax, axis);                                       // ось сгиба: от верхнего звена к нижнему
  }
  function arm(s: typeof L, t: ArmLimb, sideSign: number) {
    const chest = B('spine_03');
    s.clav.q.copyFrom(chest.q); place(s.clav); place(s.up);
    a.copyFrom(s.up.p); set(hint, t.elbow); set(grip, t.grip); grip.normalize();
    addS(addS(poleArm.copyFrom(up).scaleInPlace(-1), front, -0.5), right, 0.3 * sideSign);
    s.qH.copyFrom(s.lo.q);                                                  // начальное приближение: кисть как в прошлом кадре предплечья
    for (let it = 0; it < 10; it++) {
      // запястье ставится так, чтобы середина кулака пришла в цель; повторы идут, пока оно не перестанет сдвигаться
      rot(s.qH, s.gripOff, t2); set(w, t.hand).subtractInPlace(t2);
      if (it > 1 && Vector3.DistanceSquared(w, c) < 2.5e-7) break;
      c.copyFrom(w);
      twoBone(s.l1, s.l2, poleArm);
      dir.copyFrom(mid).subtractInPlace(a); delta(dir, axis, s.dU, s.elbowAxis, s.qU);
      dir.copyFrom(end).subtractInPlace(mid); delta(dir, axis, s.dL, s.elbowAxis, s.qL);
      // кисть идёт за предплечьем и доворачивается, чтобы предмет в кулаке лёг по grip (в любую из двух сторон)
      // Сторона выбирается один раз и держится с запасом: иначе у перпендикуляра кисть перекидывало бы из кадра в кадр.
      rot(s.qL, s.gripAxis, t2);
      if (it === 0 && Vector3.Dot(t2, grip) * s.flip < -0.25) s.flip = -s.flip;
      t2.scaleInPlace(s.flip); arc(t2, grip, wr);
      const turn = 2 * Math.acos(clamp(Math.abs(wr.w), 0, 1));              // запястье не выворачивается дальше, чем у человека
      if (turn > WRIST_MAX) Quaternion.SlerpToRef(Quaternion.Identity(), wr, WRIST_MAX / turn, wr);
      wr.multiplyToRef(s.qL, s.qH);
    }
    // последний проход: поворот кисти уже выбран, рука ещё раз доводит запястье, и кулак приходит в цель точно
    rot(s.qH, s.gripOff, t2); set(c, t.hand).subtractInPlace(t2); twoBone(s.l1, s.l2, poleArm);
    dir.copyFrom(mid).subtractInPlace(a); delta(dir, axis, s.dU, s.elbowAxis, s.qU);
    dir.copyFrom(end).subtractInPlace(mid); delta(dir, axis, s.dL, s.elbowAxis, s.qL);
    s.up.q.copyFrom(s.qU); s.lo.q.copyFrom(s.qL); s.lo.p.copyFrom(mid); s.hand.q.copyFrom(s.qH); s.hand.p.copyFrom(end);
  }
  function leg(s: typeof L, t: LegLimb) {
    place(s.th);
    a.copyFrom(s.th.p); set(c, t.ankle); set(hint, t.knee);
    poleLeg.copyFrom(up).addInPlace(front);
    twoBone(s.t1, s.t2, poleLeg);
    dir.copyFrom(mid).subtractInPlace(a); delta(dir, axis, s.dT, left0, s.th.q);
    dir.copyFrom(end).subtractInPlace(mid); delta(dir, axis, s.dS, left0, s.calf.q);
    s.calf.p.copyFrom(mid); s.foot.p.copyFrom(end);
    // стопа: носок по toe, подъём стопы в сторону голени
    set(v, t.toe).subtractInPlace(end); if (v.lengthSquared() < 1e-8) v.copyFrom(front);
    w.copyFrom(mid).subtractInPlace(end);
    delta(v, w, front0, up0, s.foot.q);
  }
  const AX = new Vector3(1, 0, 0), AY = new Vector3(0, 1, 0), AZ = new Vector3(0, 0, 1);
  const hB = V(), hU = V(), qRel = new Quaternion(), qBasis = new Quaternion(), qBasis0 = new Quaternion();
  { const q0 = basis(front0, up0, new Quaternion()); Quaternion.InverseToRef(q0, qBasis0); }
  function headPose(p: SailorPose) {
    const chest = B('spine_03'), nk = B('neck_01'), hd = B('head');
    place(nk); rot(chest.q, neckDir0, t1); arc(t1, neck, qT); qT.multiplyToRef(chest.q, nk.q); place(hd);
    // оси головы: вверх по шее, вперёд — куда смотрит грудь (или нос лодки)
    if (p.headAbsolute) { hB.set(1, 0, 0); hU.set(0, 1, 0); } else { hU.copyFrom(neck); rot(chest.q, front0, hB); }
    // тот же порядок, что в версии 2: крен вокруг «вперёд», затем поворот вокруг «вверх», затем наклон вокруг «вправо»
    Quaternion.RotationAxisToRef(AX, p.headRoll, qRel);
    Quaternion.RotationAxisToRef(AY, p.headYaw, qA); qRel.multiplyToRef(qA, qRel);
    Quaternion.RotationAxisToRef(AZ, p.headTilt, qA); qRel.multiplyToRef(qA, qRel);
    basis(hB, hU, qBasis);
    qBasis.multiplyToRef(qRel, qT); qT.multiplyToRef(qBasis0, hd.q);
  }
  /** Мировые повороты и положения → местные для узлов. */
  function flush() {
    for (const b of bones.values()) {
      if (b.name === 'Root') continue;
      const par = b.parent;
      if (par) { par.q.multiplyToRef(par.r0, pr); t1.copyFrom(b.p).subtractInPlace(par.p); } else { pr.copyFrom(aboveR); t1.copyFrom(b.p).subtractInPlace(aboveP); }
      Quaternion.InverseToRef(pr, pr);
      b.q.multiplyToRef(b.r0, wr);
      if (!b.node.rotationQuaternion) b.node.rotationQuaternion = new Quaternion();
      pr.multiplyToRef(wr, b.node.rotationQuaternion);
      rot(pr, t1, b.node.position);
    }
  }

  function setPose(p: SailorPose) {
    set(up, p.up).normalize(); set(v, p.front); if (!orth(v, up, front)) { t3.set(up.y, up.z, up.x); orth(t3, up, front); }
    Vector3.CrossToRef(front, up, right); set(neck, p.neck).normalize(); set(hip, p.hip);
    delta(front, up, front0, up0, qBody);
    // спина гнётся дугой; вторым проходом торс доворачивается, чтобы линия таз — шея легла точно по up
    torsoPass(p.arch, null); place(B('neck_01'));
    arc(t1.copyFrom(B('neck_01').p).subtractInPlace(hip), up, qFix);
    torsoPass(p.arch, qFix);
    headPose(p);
    arm(L, p.armL, -1); arm(R, p.armR, 1);
    leg(L, p.legL); leg(R, p.legR);
    flush();
  }
  const eyeOff = eye0.subtract(B('head').p0);
  const point = (name: string, out: Vector3): Vector3 => {
    if (name === 'eye') { const h = B('head'); rot(h.q, eyeOff, out); return out.addInPlace(h.p); }
    if (name === 'grip_l' || name === 'grip_r') { const s = name === 'grip_l' ? L : R; rot(s.hand.q, s.gripOff, out); return out.addInPlace(s.hand.p); }
    const b = bones.get(name); if (!b) throw new Error(`У матроса нет точки «${name}»`);
    return out.copyFrom(b.p);
  };
  return {
    root: top[0], meshes, lengths, setPose, point,
    setFirstPerson(on) { for (const m of headMesh) m.setEnabled(!on); },
    eye: (out) => point('eye', out),
  };
}
