import { describe, expect, it } from 'vitest';
import * as P from '../src/physics/physics';
import { TARGET, steady } from '../tools/calibrate';
import { targetSpeed } from '../src/physics/polar';

const DT = P.PHYS_DT;
type Mod = typeof P;

/** Прогон с рулевым, который держит курс tgt(t). */
function sail(m: Mod, o: { wind: number; heading: number; sec: number; tgt?: (t: number) => number; seed?: number; ctl?: Partial<P.Controls> }) {
  const s = m.createState(), c = m.defaultControls();
  Object.assign(c, { gusts: false, autoSheet: true, windSpeed: o.wind }, o.ctl);
  s.heading = o.heading; s.vf = 1.5; s.gust.seed = o.seed ?? 1; m.settleRig(s, c);
  const log: number[] = []; let out!: P.StepOut, maxHeel = 0;
  for (let i = 0; i < o.sec / DT; i++) {
    const e = m.norm180((o.tgt ? o.tgt(i * DT) : o.heading) - s.heading);
    c.rudder = Math.max(-25, Math.min(25, e * 1.3 - s.yawRate * 0.4));
    out = m.step(s, c, DT); maxHeel = Math.max(maxHeel, Math.abs(s.heel));
    if (i % 60 === 0) log.push(s.x, s.z, s.heading, s.vf, s.vs, s.heel, s.boom, s.crewY);
  }
  return { s, out, log, maxHeel };
}

// Опубликованные данные по лазеру: откуда они и как сняты, см. tools/calibrate.ts
describe('калибровка по опубликованным данным', () => {
  it('сопротивление корпуса совпадает с буксировочными испытаниями', () => {
    for (const [kn, A] of TARGET.dragArea) { const v = kn * P.KN; expect(P.hullResistance(v)).toBeCloseTo(0.5 * 1025 * v * v * A, 0); }
  });
  it.each(TARGET.up12)('против ветра при 12 узлах, курс %f°: ход в пределах 3%% от замера %f уз', (a, v) => {
    expect(Math.abs(steady(12, a) - v) / v).toBeLessThan(0.03);
  });
  it.each(TARGET.vmgUp)('лавировка при %f уз: VMG в пределах 5%% от %f уз, лучший курс 40–48°', (w, v) => {
    let best = 0, at = 0; for (const a of [36, 38, 40, 42, 44, 46, 48, 52]) { const m = steady(w, a) * Math.cos(a * Math.PI / 180); if (m > best) { best = m; at = a; } }
    expect(Math.abs(best - v) / v).toBeLessThan(0.05); expect(at).toBeGreaterThanOrEqual(40); expect(at).toBeLessThanOrEqual(48);
  });
  it.each(TARGET.vmgDown)('фордевинд при %f уз: ход в пределах 4%% от %f уз', (w, v) => { expect(Math.abs(steady(w, 178) - v) / v).toBeLessThan(0.04); });
  it('при 22 узлах ветра максимум хода 12–14,5 узла', () => {
    const top = Math.max(...[90, 100, 110, 120, 135].map((a) => steady(22, a))); expect(top).toBeGreaterThan(12); expect(top).toBeLessThan(14.5);
  });
  it('поляра в src/physics/polar.ts собрана по этой физике', () => {
    for (const [w, a] of [[8, 46], [12, 90], [16, 150]]) expect(targetSpeed(w, a)).toBeCloseTo(steady(w, a), 1);
  });
});

describe('свойства, которые нельзя сломать', () => {
  it.each([8, 12, 18])('оверштаг удаётся при %i уз', (w) => {
    const r = sail(P, { wind: w, heading: 45, sec: 40, tgt: (t) => (t < 20 ? 45 : 315) });
    expect(Math.abs(P.norm180(r.s.heading - 315))).toBeLessThan(8); expect(r.s.capsizes).toBe(0);
  });
  it.each([16, 20, 24])('полные курсы без переворота при %i уз', (w) => {
    for (const h of [135, 150, 165]) expect(sail(P, { wind: w, heading: h, sec: 60 }).s.capsizes).toBe(0);
  });
  it('ручная откренка: без откренки в свежий ветер лодка ложится, с откренкой идёт ровно', () => {
    const run = (crew: number) => sail(P, { wind: 14, heading: 60, sec: 25, ctl: { autoSheet: false, sheet: 16, autoHike: false, crew } });
    expect(run(0).s.capsizes).toBeGreaterThan(0);              // ветер с левого борта: матрос в центре не держит
    const hiked = run(-1); expect(hiked.s.capsizes).toBe(0); expect(hiked.maxHeel).toBeLessThan(30);
  });
  // рулевой перекладывает руль плавно, вслед за кормой, и знает про задний ход: так рулят автоповорот и соперники
  it.each([4, 10, 18, 22, 25])('серия оверштагов при %i уз: каждый доводится до нового галса', (w) => {
    const s = P.createState(), c = P.defaultControls(), DEG = Math.PI / 180; Object.assign(c, { gusts: true, autoSheet: true, windSpeed: w });
    s.heading = 316; s.vf = 2; s.gust.seed = 5; P.settleRig(s, c);
    let tgt = 316, tacks = 0, ok = 0, pending = false;
    for (let i = 0; i < 200 / DT; i++) {
      const want = Math.floor(i * DT / 25) % 2 ? 44 : 316; if (want !== tgt) { tgt = want; tacks++; pending = true; }
      const e = P.norm180(tgt - s.heading);
      c.rudder = Math.abs(e) > 18 ? Math.sign(e) * Math.min(38, Math.atan2(Math.abs(s.yawRate) * DEG * 2.15, Math.max(0.3, s.vf)) / DEG + 12) : Math.max(-26, Math.min(26, e * 1.3 - s.yawRate * 0.4));
      if (s.vf < -0.05) c.rudder = -Math.sign(e || 1) * 30;
      const o = P.step(s, c, DT); if (pending && Math.abs(e) < 8 && o.speedKn > 2) { ok++; pending = false; }
    }
    expect(tacks).toBe(7); expect(ok).toBe(7); expect(s.capsizes).toBe(0);
  });
  it('левый и правый галс симметричны', () => {
    const a = sail(P, { wind: 12, heading: 60, sec: 30 }), b = sail(P, { wind: 12, heading: 300, sec: 30 });
    expect(a.out.speedKn).toBeCloseTo(b.out.speedKn, 6); expect(a.s.heel).toBeCloseTo(-b.s.heel, 6);
  });
});

describe('известные расхождения', () => {
  it.todo('галфвинд при 12 узлах: модель 7,4 узла, замер Binns 6,5');
  it.todo('шверт и мачта в физике стоят по версии 2, а не по чертежу класса');
  it.todo('нет дифферента и вертикальной качки');
  it.todo('оверштаг с перекатом не даёт выигрыша при 8–12 узлах');
});
