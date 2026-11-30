// Матрос на лодке: позы считает прежний расчёт (model/sailor.js), фигуру ставит скелет модели из Blender (sailorRig).
// Расчёт отдаёт суставы в осях лодки; здесь они записываются и раскладываются на левую и правую стороны тела.
import * as B from './babylon.js';
import { createSailor } from '../model/sailor.js';
import { loadSailor, type SailorPose } from './sailorRig';
import { modelBytes } from './assets';
import type { P3 } from './rope';

export interface CrewResult { extTip: P3; sheetEnd: P3; sheetSag: number }
export interface Crew {
  ready: boolean; pose: object; joints: object;
  update(state: any, dt: number, out: any, ctx: any): CrewResult;
  setVisible(on: boolean, firstPerson: boolean): void;
  eye(out: any): any;
}
const V = () => ({ x: 0, y: 0, z: 0 });
const set = (a: P3, b: P3) => { a.x = b.x; a.y = b.y; a.z = b.z; };
const limb = () => ({ a: V(), b: V(), c: V(), d: V() });

export function createCrew(scene: any, hull: any, shape: any, o: { player: boolean; reg: (m: any, o?: object) => void; env: any }): Crew | null {
  // приёмник позы: тот же интерфейс, что был у манекена версии 2, но вместо вершин запоминает суставы
  const R = { hip: V(), up: V(), axis: V(), neck: V(), front: V(), arch: 0.015, arms: [limb(), limb()], legs: [limb(), limb()] };
  const recorder = {
    begin() {},
    torso(hip: P3, dir: P3, ax: P3, _hide: boolean, neck: P3, front: P3, arch = 0.015) { set(R.hip, hip); set(R.up, dir); set(R.axis, ax); set(R.neck, neck); set(R.front, front); R.arch = arch; },
    arm(i: number, sh: P3, el: P3, hd: P3, grip: P3) { const l = R.arms[i]; set(l.a, sh); set(l.b, el); set(l.c, hd); set(l.d, grip); },
    leg(i: number, hj: P3, kn: P3, an: P3, toe: P3) { const l = R.legs[i]; set(l.a, hj); set(l.b, kn); set(l.c, an); set(l.d, toe); },
  };
  const solver = createSailor(shape, recorder);
  const holder = new B.TransformNode('sailor', scene); holder.parent = hull;
  const mk = (grip: boolean) => (grip ? { shoulder: V(), elbow: V(), hand: V(), grip: V() } : { hip: V(), knee: V(), ankle: V(), toe: V() });
  const pose = { hip: V(), up: V(), front: V(), neck: V(), headYaw: 0, headTilt: 0, headRoll: 0, arch: 0.015, armL: mk(true), armR: mk(true), legL: mk(false), legR: mk(false) } as unknown as SailorPose;
  let rig: Awaited<ReturnType<typeof loadSailor>> | null = null, visible = true, first = false;
  const crew: Crew = {
    ready: false, pose: solver.pose, joints: R,
    update(state, dt, out, ctx) {
      const r = solver.update(state, dt, out, ctx);
      if (!rig) return r;
      // правая сторона тела: грудь × верх (оси правые: вперёд × вверх = вправо)
      const f = R.front, u = R.up, rx = f.y * u.z - f.z * u.y, ry = f.z * u.x - f.x * u.z, rz = f.x * u.y - f.y * u.x;
      const sideOf = (p: P3) => (p.x - R.hip.x) * rx + (p.y - R.hip.y) * ry + (p.z - R.hip.z) * rz;
      const aR = sideOf(R.arms[0].a) > sideOf(R.arms[1].a) ? 0 : 1, lR = sideOf(R.legs[0].a) > sideOf(R.legs[1].a) ? 0 : 1;
      const P = pose as any;
      set(P.hip, R.hip); set(P.up, R.up); set(P.front, R.front); set(P.neck, R.neck); P.arch = R.arch;
      for (const [dst, src] of [[P.armR, R.arms[aR]], [P.armL, R.arms[1 - aR]]]) { set(dst.shoulder, src.a); set(dst.elbow, src.b); set(dst.hand, src.c); set(dst.grip, src.d); }
      for (const [dst, src] of [[P.legR, R.legs[lR]], [P.legL, R.legs[1 - lR]]]) { set(dst.hip, src.a); set(dst.knee, src.b); set(dst.ankle, src.c); set(dst.toe, src.d); }
      // голова: расчёт даёт углы в осях лодки (лицо к носу при нулях), скелет принимает их как есть
      P.headAbsolute = true; P.headYaw = r.headYaw; P.headTilt = r.headTilt; P.headRoll = r.headRoll;
      rig.setPose(pose);
      return r;
    },
    setVisible(on, firstPerson) {
      if (!rig) return;
      if (on !== visible) { visible = on; holder.setEnabled(on); }
      if (firstPerson !== first) { first = firstPerson; rig.setFirstPerson(firstPerson); solver.setFirstPerson(firstPerson); }
    },
    eye(out) { return rig ? rig.eye(out) : out.set(-0.5, 1.0, 0.4); },
  };
  // модель матроса одна на все лодки: скачивается один раз, после лодки ученика
  modelBytes('sailor.glb', true).then((bytes) => loadSailor(scene, bytes, holder)).then((r) => {
    rig = r; crew.ready = true;
    for (const m of r.meshes) { m.isPickable = false; m.alwaysSelectAsActiveMesh = true; o.reg(m, { cast: true, receive: true, reflect: true }); }
  }).catch((e) => console.warn('матрос не загрузился:', e.message));
  return crew;
}
