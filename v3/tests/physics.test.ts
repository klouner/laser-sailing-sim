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
  it.each(TARGET.reach12)('галфвинд при 12 узлах, курс %f°: ход в пределах 3%% от замера %f уз', (a, v) => {
    expect(Math.abs(steady(12, a) - v) / v).toBeLessThan(0.03);
  });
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

// ---------- дифферент, вертикальная качка, посадка вдоль лодки ----------
const RAD = Math.PI / 180;
/** Ученик сам держит крен, сидя вдоль лодки там, где велено: так же, как это делает автоматический матрос. */
const hikeByHand = (s: P.BoatState) => Math.max(-1, Math.min(1, (s.heelMoment / 785 + 1.2 * s.heel * RAD + 0.4 * s.rollRate * RAD) / P.BOAT.crewYMax));
/** Правильная волна длиной L и высотой H, бегущая по ветру (ветер с севера, волна идёт на юг). */
function swell(L: number, H: number) {
  const k = 2 * Math.PI / L, om = Math.sqrt(9.81 * k), env = { gustSpeed: 0, gustDir: 0, t: 0, heightAt: (_x: number, z: number, minL = 0) => (L < minL ? 0 : H / 2 * Math.sin(k * z - om * env.t)) };
  return env;
}
/** Прогон на волне: fore — посадка по команде ученика (0 — матрос выбирает сам). */
function inSea(o: { wind: number; heading: number; sec: number; env: ReturnType<typeof swell> | null; fore?: number; skip?: number }) {
  const s = P.createState(), c = P.defaultControls(); Object.assign(c, { gusts: false, autoSheet: true, windSpeed: o.wind });
  s.heading = o.heading; s.vf = o.wind > 1 ? 2.5 : 0; P.settleRig(s, c);
  const r = { s, kn: 0, dive: 0, pMin: 99, pMax: -99, hMin: 99, hMax: -99, bad: false, drag: 0 }; let n = 0;
  for (let i = 0; i < o.sec / DT; i++) {
    if (o.env) o.env.t = i * DT;
    const e = P.norm180(o.heading - s.heading); c.rudder = Math.max(-25, Math.min(25, e * 1.3 - s.yawRate * 0.4));
    if (o.fore) { c.autoHike = false; c.crewFore = o.fore; c.crew = hikeByHand(s); }
    const out = P.step(s, c, DT, o.env);
    if (!Number.isFinite(s.pitch + s.heave + s.vf + s.heel)) r.bad = true;
    if (i * DT >= (o.skip ?? 10)) { n++; r.kn += out.speedKn; r.drag += out.trimDrag; if (out.nosedive > 0.3) r.dive += DT; r.pMin = Math.min(r.pMin, s.pitch); r.pMax = Math.max(r.pMax, s.pitch); r.hMin = Math.min(r.hMin, s.heave); r.hMax = Math.max(r.hMax, s.heave); }
  }
  r.kn /= n; r.drag /= n; return r;
}

describe('дифферент и вертикальная качка', () => {
  it('на стоянке с матросом посередине кокпита лодка сидит на своей ватерлинии', () => {
    const r = inSea({ wind: 0.01, heading: 0, sec: 8, env: null, fore: 1e-6, skip: 6 });
    expect(Math.abs(r.s.heave)).toBeLessThan(0.005); expect(Math.abs(r.s.pitch)).toBeLessThan(0.15);
  });
  it('матрос впереди опускает нос, в корме поднимает: около 1,6° на метр', () => {
    const f = inSea({ wind: 0.01, heading: 0, sec: 8, env: null, fore: 1, skip: 6 }).s, a = inSea({ wind: 0.01, heading: 0, sec: 8, env: null, fore: -1, skip: 6 }).s;
    expect(f.crewX).toBeCloseTo(P.BOAT.crewXFore, 2); expect(a.crewX).toBeCloseTo(P.BOAT.crewXAft, 2);
    expect(f.pitch).toBeLessThan(-0.6); expect(a.pitch).toBeGreaterThan(0.6);
    const perMetre = (a.pitch - f.pitch) / (f.crewX - a.crewX); expect(perMetre).toBeGreaterThan(1.2); expect(perMetre).toBeLessThan(2.1);
  });
  it('собственные периоды килевой и вертикальной качки около секунды, колебания затухают', () => {
    const period = (kick: (s: P.BoatState) => void, get: (s: P.BoatState) => number) => {
      const s = P.createState(), c = P.defaultControls(); Object.assign(c, { gusts: false, windSpeed: 0.01, autoHike: false, crewFore: 1e-6 }); s.vf = 0; P.settleRig(s, c);
      for (let i = 0; i < 6 / DT; i++) P.step(s, c, DT);
      const rest = get(s); kick(s); const start = Math.abs(get(s) - rest); const cross: number[] = []; let prev = get(s) - rest, late = 0;
      for (let i = 0; i < 4 / DT; i++) { P.step(s, c, DT); const v = get(s) - rest; if (prev > 0 && v <= 0) cross.push(i * DT); if (i * DT > 3) late = Math.max(late, Math.abs(v)); prev = v; }
      return { T: cross[1] - cross[0], decay: late / start };
    };
    const heave = period((s) => { s.heave += 0.08; }, (s) => s.heave), pitch = period((s) => { s.pitch += 3; }, (s) => s.pitch);
    for (const r of [heave, pitch]) { expect(r.T).toBeGreaterThan(0.6); expect(r.T).toBeLessThan(2.0); expect(r.decay).toBeLessThan(0.05); }
  });
  it('длинную волну лодка повторяет, короткую сглаживает', () => {
    const long = swell(30, 0.6), r = inSea({ wind: 0.01, heading: 0, sec: 40, env: long, skip: 10 });
    expect((r.hMax - r.hMin) / 0.6).toBeGreaterThan(0.85); expect((r.hMax - r.hMin) / 0.6).toBeLessThan(1.2);
    const slope = 0.3 * 2 * Math.PI / 30 / RAD; expect((r.pMax - r.pMin) / (2 * slope)).toBeGreaterThan(0.75); expect((r.pMax - r.pMin) / (2 * slope)).toBeLessThan(1.3);
    const chop = inSea({ wind: 0.01, heading: 0, sec: 30, env: swell(1.6, 0.1), skip: 10 });      // рябь короче корпуса: физика её не видит
    expect(chop.pMax - chop.pMin).toBeLessThan(0.5); expect(chop.hMax - chop.hMin).toBeLessThan(0.02);
  });
  it('на глиссировании нос поднимается и корпус всплывает, как в буксировочных испытаниях', () => {
    expect(P.dynamicTrim(2 * P.KN)).toBe(0); expect(P.dynamicTrim(9 * P.KN)).toBeCloseTo(3.2, 1); expect(P.dynamicRise(9 * P.KN)).toBeCloseTo(0.03, 2);
    const slow = inSea({ wind: 5, heading: 45, sec: 40, env: null, skip: 30 }), fast = inSea({ wind: 20, heading: 110, sec: 40, env: null, skip: 30 });
    expect(slow.s.pitch).toBeLessThan(0.2); expect(fast.kn).toBeGreaterThan(9); expect(fast.s.pitch).toBeGreaterThan(0.5); expect(fast.s.heave).toBeGreaterThan(0.02);
  });
  it('поправка сопротивления на дифферент сходится с испытаниями Day (2017)', () => {
    expect(P.trimDrag(2 * P.KN, -1)).toBeCloseTo(-0.022, 3);            // нос вниз на малом ходу выгоден
    expect(P.trimDrag(2.5 * P.KN, -1)).toBeCloseTo(0, 3);
    expect(P.trimDrag(4.5 * P.KN, 0.9)).toBeCloseTo(0.30, 2);           // транец в воде: +30%
    expect(P.trimDrag(8 * P.KN, 0.9)).toBeCloseTo(-0.03, 3);            // на глиссировании корма вниз выгодна
    expect(P.trimDrag(5 * P.KN, 0)).toBe(0);
  });
  it('матрос сам садится вперёд в слабый ветер и в корму на глиссировании и на фордевинде в свежий ветер', () => {
    const light = inSea({ wind: 3, heading: 45, sec: 40, env: null }).s, mid = inSea({ wind: 12, heading: 44, sec: 40, env: null }).s;
    const reach = inSea({ wind: 20, heading: 110, sec: 40, env: null }).s, run = inSea({ wind: 22, heading: 172, sec: 40, env: null }).s;
    expect(light.crewX).toBeGreaterThan(-0.2); expect(mid.crewX).toBeLessThan(-0.35); expect(mid.crewX).toBeGreaterThan(-0.6);
    expect(reach.crewX).toBeLessThan(-0.8); expect(run.crewX).toBeLessThan(-1.0);
  });
  it('неверная посадка тормозит: корма в воде на среднем ходу, нос прижат на глиссировании', () => {
    const auto8 = inSea({ wind: 6, heading: 50, sec: 50, env: null, skip: 35 }), aft8 = inSea({ wind: 6, heading: 50, sec: 50, env: null, fore: -1, skip: 35 });
    expect(aft8.drag).toBeGreaterThan(0.08); expect(aft8.kn).toBeLessThan(auto8.kn * 0.97);
    const auto20 = inSea({ wind: 20, heading: 110, sec: 50, env: null, skip: 35 }), fore20 = inSea({ wind: 20, heading: 110, sec: 50, env: null, fore: 1, skip: 35 });
    expect(fore20.kn).toBeLessThan(auto20.kn * 0.97); expect(auto20.s.capsizes + fore20.s.capsizes).toBe(0);
    expect(fore20.s.pitch).toBeLessThan(auto20.s.pitch - 1.5);          // нос заметно ниже
  });
  it('фордевинд в 24 узла на крутой попутной волне: с матросом впереди нос зарывается, с матросом в корме нет', () => {
    const sea = () => swell(7, 0.55);
    const auto = inSea({ wind: 24, heading: 180, sec: 120, env: sea() }), fore = inSea({ wind: 24, heading: 180, sec: 120, env: sea(), fore: 1 });
    expect(fore.dive).toBeGreaterThan(1); expect(auto.dive).toBeLessThan(fore.dive / 4); expect(fore.kn).toBeLessThan(auto.kn - 0.4);
    expect(auto.s.capsizes).toBe(0);
  });
  it.each([3, 10, 22, 25])('длинный прогон на волне при %i уз на всех курсах: качка остаётся в разумных пределах', (w) => {
    const H = 0.02 + 0.018 * w, L = 3 + 0.25 * w;                       // ветровая волна залива: от ряби до 0,5 м высотой и 9 м длиной
    for (const h of [45, 70, 90, 120, 150, 180, 210, 270, 315]) {
      const r = inSea({ wind: w, heading: h, sec: 90, env: swell(L, H), skip: 5 });
      expect(r.bad).toBe(false); expect(r.pMin).toBeGreaterThan(-16); expect(r.pMax).toBeLessThan(16); expect(r.hMin).toBeGreaterThan(-0.6); expect(r.hMax).toBeLessThan(0.6);
      if (w < 25) expect(r.s.capsizes).toBe(0);
    }
  });
  it.each([10, 18])('серия оверштагов и поворотов фордевинд на волне при %i уз', (w) => {
    const env = swell(3 + 0.25 * w, 0.02 + 0.018 * w), s = P.createState(), c = P.defaultControls(); Object.assign(c, { gusts: false, autoSheet: true, windSpeed: w });
    s.heading = 45; s.vf = 2.5; P.settleRig(s, c);
    const legs = [45, 315, 45, 315, 150, 210, 150, 210, 60]; let done = 0, bad = false;
    for (let i = 0; i < legs.length * 22 / DT; i++) {
      env.t = i * DT; const leg = Math.floor(i * DT / 22), tgt = legs[leg], e = P.norm180(tgt - s.heading);
      c.rudder = Math.abs(e) > 18 ? Math.sign(e) * Math.min(38, Math.atan2(Math.abs(s.yawRate) * RAD * 2.15, Math.max(0.3, s.vf)) / RAD + 12) : Math.max(-26, Math.min(26, e * 1.3 - s.yawRate * 0.4));
      if (s.vf < -0.05) c.rudder = -Math.sign(e || 1) * 30;
      P.step(s, c, DT, env); if (!Number.isFinite(s.pitch + s.heave) || Math.abs(s.pitch) > 20) bad = true;
      if ((i + 1) % Math.round(22 / DT) === 0 && Math.abs(e) < 10) done++;
    }
    expect(bad).toBe(false); expect(done).toBe(legs.length); expect(s.capsizes).toBe(0);
  });
  it('на волне против ветра лодка идёт медленнее, чем по гладкой воде, но не встаёт', () => {
    const flat = inSea({ wind: 16, heading: 45, sec: 60, env: null, skip: 30 }), chop = inSea({ wind: 16, heading: 45, sec: 60, env: swell(6, 0.3), skip: 30 });
    expect(chop.kn).toBeLessThan(flat.kn); expect(chop.kn).toBeGreaterThan(flat.kn * 0.8);
  });
  it('матрос висит не дальше 0,96 м от диаметральной плоскости, как в расчёте Day', () => {
    const r = sail(P, { wind: 18, heading: 50, sec: 30 }); expect(Math.abs(r.s.crewY)).toBeLessThanOrEqual(0.96 + 1e-9); expect(r.s.hike).toBeGreaterThan(0.95);
  });
});

describe('подъём после оверкиля', () => {
  const lay = (ctlX: Partial<P.Controls>, heading: number, side: number) => {
    const s = P.createState(), c = P.defaultControls(); Object.assign(c, { gusts: false, windSpeed: 14, windFrom: 0, sheet: 60 }, ctlX);
    s.heading = heading; s.vf = 0; P.settleRig(s, c); s.capsized = 0.01; s.capsizeSide = side; s.capsizes = 1; return { s, c };
  };
  it('матрос сам начинает подъём через RIGHT_AUTO секунд, подъём длится RIGHT_T', () => {
    const { s, c } = lay({ autoSheet: true }, 90, -1); let tStart = -1, tUp = -1, climbHeel = 0;      // мачта под ветром
    for (let i = 0; i < 20 / DT; i++) { P.step(s, c, DT); const t = (i + 1) * DT; if (tStart < 0 && s.righting > 0) tStart = t; if (s.righting > 0 && s.righting < P.RIGHT_CLIMB) climbHeel = Math.max(climbHeel, 86 - Math.abs(s.heel)); if (tUp < 0 && tStart > 0 && !s.capsized) tUp = t; }
    expect(tStart).toBeGreaterThan(P.RIGHT_AUTO - 0.05); expect(tStart).toBeLessThan(P.RIGHT_AUTO + 0.2);
    expect(tUp - tStart).toBeCloseTo(P.RIGHT_T, 1); expect(climbHeel).toBeLessThan(4.5);            // пока матрос забирается, лодка лежит
    expect(s.capsizes).toBe(1);
  });
  it('команду «встать на шверт» матрос запоминает и исполняет, когда доплывёт до шверта', () => {
    const { s, c } = lay({ autoRight: false }, 90, -1); let tStart = -1, pending = false;
    for (let i = 0; i < 12 / DT; i++) { if (i === Math.round(1 / DT)) c.rightBoat = true; const o = P.step(s, c, DT); const t = (i + 1) * DT; if (t > 2 && t < 4 && o.rightPending) pending = true; if (tStart < 0 && s.righting > 0) tStart = t; }
    expect(pending).toBe(true); expect(tStart).toBeGreaterThan(P.RIGHT_SWIM - 0.05); expect(tStart).toBeLessThan(P.RIGHT_SWIM + 0.2); expect(s.capsized).toBe(0);
  });
  it('без команды и без автоподъёма лодка лежит', () => {
    const { s, c } = lay({ autoRight: false }, 90, -1); for (let i = 0; i < 15 / DT; i++) P.step(s, c, DT);
    expect(s.capsized).toBeGreaterThan(14); expect(s.righting).toBe(0);
  });
  it('подъём с мачтой на ветер перебрасывает лодку на другой борт', () => {
    const { s, c } = lay({ autoRight: false }, 90, 1); c.rightBoat = true;
    for (let i = 0; i < (P.RIGHT_SWIM + P.RIGHT_T + 1) / DT; i++) P.step(s, c, DT);
    expect(s.capsizes).toBe(2); expect(s.capsizeSide).toBe(-1); expect(s.capsized).toBeGreaterThan(0);
  });
  it('урок «Подъём после переворота» проходится: нос к ветру, потравить шкот, встать на шверт, набрать 2 узла', () => {
    // постановка из src/app/lessons.js: ветер 14 узлов с севера, курс 90°, лодка лежит мачтой на ветер, автоподъём выключен
    const s = P.createState(), c = P.defaultControls(); Object.assign(c, { gusts: true, windFrom: 0, windSpeed: 14, sheet: 30, autoRight: false });
    s.heading = 90; s.vf = 0; s.side = -1; P.settleRig(s, c); s.capsized = 0.01; s.capsizeSide = 1; s.righting = 0; s.capsizes = 1; s.vf = 0; s.gust.seed = 2;
    let done = -1, up = false, asked = false;
    for (let i = 0; i < 90 / DT && done < 0; i++) {
      const o = P.step(s, c, DT), t = (i + 1) * DT;
      if (s.capsized && !s.righting) { if (o.mastUpwind) c.swimBow = true; else if (!asked) { c.sheet = 70; c.rightBoat = true; asked = true; } }
      if (!s.capsized) { up = true; c.sheet = 45; const e = P.norm180(60 * Math.sign(P.norm180(s.heading)) - s.heading); c.rudder = Math.max(-25, Math.min(25, e * 1.3 - s.yawRate * 0.4)); if (s.vf < -0.05) c.rudder = -c.rudder; }
      if (up && o.speedKn >= 2) done = t;
    }
    expect(s.capsizes).toBe(1); expect(done).toBeGreaterThan(P.RIGHT_T); expect(done).toBeLessThan(45);     // у урока предел 90 секунд
  });
});

describe('известные расхождения', () => {
  it.todo('оверштаг с перекатом даёт всего 0,1–0,7 м выигрыша за 10 секунд: мешает штраф за крен 1 + 0,6·(крен/30)², он подобран под установившийся ход');
  it.todo('после оверштага при 22–25 узлах лодка стоит до 3 секунд: парусность корпуса и матроса 1,4 м² завышена, её потребовала сверка лавировки');
  it.todo('лавировка при 14–16 узлах на 3–4% быстрее расчёта Day: сброс тяги травлением шкота слишком выгоден');
  it.todo('на полных курсах при 12 узлах модель медленнее замера Binns на 0,5–2 узла: замер шёл с попутной волной, а расчёт на гладкой воде');
  it.todo('выше 9 узлов хода замеров сопротивления, ходового дифферента и поправки на дифферент нет: кривые продолжены');
  it.todo('жёсткость и инерция килевой качки оценены по гидростатике и присоединённой массе, с замерами качки не сверялись');
  it.todo('соперники считаются без волны: step(…, null), дифферент у них только ходовой');
});
