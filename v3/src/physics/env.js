// Среда: волны и порывы ветра. Одни и те же формулы считаются здесь (физика, качка лодки, буи)
// и в шейдере океана (gfx/shaders.js), поэтому видимое совпадает с действующим.
// Волны трохоидальные (волны Герстнера): частица воды ходит по кругу, гребень от этого острый, ложбина плоская.
//
// Волнение ветровое, для закрытой акватории: зыби нет, высота и длина волны ограничены разгоном.
// Значительная высота и период пика взяты по формулам для ограниченного разгона (Shore Protection Manual, 1984):
//   g·Hs/U² = 0,0016·(g·F/U²)^½,   g·Tp/U = 0,286·(g·F/U²)^⅓,   длина на глубокой воде L = g·Tp²/2π.
// При разгоне 4 км это даёт: 3 узла — 5 см и 2 м, 10 узлов — 17 см и 4,6 м, 22 узла — 37 см и 7,7 м.
// Крутизна такой волны около 1/25: короткая и резкая, как на озере или в заливе, а не пологая океанская.

import { windAt } from '../net/protocol.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180, G = 9.81;
const wrap = (a) => a - TAU * Math.floor(a / TAU);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const NW = 8;
export const FETCH = 4000;          // разгон волны, м
// Сетка воды (её строит gfx/world.js): у лодки ячейки ровные, дальше растут в геометрической прогрессии.
// Здесь она нужна, чтобы гасить волну там, где сетка уже не может её показать: высота под лодкой и на экране одна и та же.
export const GRID = { cell: 0.16, flat: 26, grow: 1.034, half: 112, far: 5200, rings: 12 };
// расстояние, на котором в длину волны укладывается n ячеек
const reachOf = (L, n) => Math.max(0, (L / n - GRID.cell) / (GRID.grow - 1)) + GRID.cell * GRID.flat;

// Составляющие: длина в долях длины пика, доля амплитуды, отклонение от направления ветра (град).
// Короче пика спектр спадает; направления разбросаны на ±50°, как у настоящей ветровой волны: гребни короткие.
const WAVES = [
  { l: 1.36, a: 0.55, off: -7 }, { l: 1.0, a: 1.0, off: 6 }, { l: 0.78, a: 0.86, off: -19 }, { l: 0.6, a: 0.64, off: 17 },
  { l: 0.46, a: 0.46, off: -31 }, { l: 0.34, a: 0.33, off: 33 }, { l: 0.25, a: 0.23, off: 47 }, { l: 0.18, a: 0.16, off: -52 },
];
const A_NORM = Math.hypot(...WAVES.map((w) => w.a));
// Порывы: крупные пятна, которые несёт ветром. Заходы: ещё крупнее.
const GUSTS = [{ L: 95, dir: 20, a: 0.5 }, { L: 57, dir: 115, a: 0.3 }, { L: 150, dir: 70, a: 0.2 }];
const SHIFTS = [{ L: 210, dir: 50, a: 0.6 }, { L: 130, dir: 150, a: 0.4 }];

// Состояние моря при установившемся ветре U (м/с): значительная высота и длина волны пика
export function seaState(U) {
  const u = Math.max(0.6, U);
  const hs = 0.0016 * u * Math.sqrt(FETCH / G), tp = 0.286 * Math.cbrt(u * FETCH) / Math.pow(G, 2 / 3);
  return { hs, tp, L: G * tp * tp / TAU };
}

export function createEnvironment() {
  const waves = WAVES.map((w) => ({ ...w, L0: 1, k: TAU, omega: 0, phase: Math.random() * TAU, dx: 0, dz: -1, amp: 0, hor: 0, f0: 10, f1: 20 }));
  const mkCell = (c) => ({ qx: Math.sin(c.dir * DEG) * TAU / c.L, qz: -Math.cos(c.dir * DEG) * TAU / c.L, a: c.a, phase: Math.random() * TAU });
  const gusts = GUSTS.map(mkCell), shifts = SHIFTS.map(mkCell);
  const env = {
    pivotX: 0, pivotZ: 0, ampTotal: 0.04, sea: 0.3, sharp: 0.6, waveAngle: null, whitecap: 0, gustOn: 0,
    windS: null,                    // ветер, под который успело развиться волнение, м/с
    hs: 0.1, peakL: 4, slopeVar: 0.01, foamJ: 0,   // значительная высота, длина пика, дисперсия уклона крупных волн, порог пены
    gustSpeed: 0, gustDir: 0,       // порыв и заход ветра в точке лодки, −1..1
    boat: { fx: 0, fz: -1, heave: 0, sf: 0, ss: 0, mask: 1, wash: 0 },
    // массивы для шейдера: обновляются на месте
    u: {
      dir: new Array(NW * 2).fill(0), p: new Array(NW * 4).fill(0), fade: new Array(NW * 2).fill(0),
      gustQ: gusts.flatMap((g) => [g.qx, g.qz]), gustP: new Array(3 * 2).fill(0),
    },
  };

  // Высота воды в мировой точке. minL — учитывать только волны не короче minL (качке лодки рябь не нужна).
  // Гребни смещены по горизонтали, поэтому сначала ищется исходная точка поверхности: двух шагов хватает.
  env.heightAt = (x, z, minL = 0) => {
    let px = x - env.pivotX, pz = z - env.pivotZ;
    const tx = px, tz = pz;
    let h = 0;
    for (let it = 0; it < 3; it++) {
      const d = Math.hypot(px, pz);
      let ox = 0, oz = 0; h = 0;
      for (const w of waves) {
        if (w.L0 < minL) continue;
        const f = 1 - smooth(w.f0, w.f1, d); if (f <= 0) continue;
        const th = w.k * (w.dx * px + w.dz * pz) + w.phase, c = Math.cos(th);
        ox += w.dx * w.hor * f * c; oz += w.dz * w.hor * f * c; h += w.amp * f * Math.sin(th);
      }
      if (it < 2) { px = tx - ox; pz = tz - oz; }
    }
    return h;
  };
  // ---- общая акватория: порывы одни на всех ----
  // В одиночном режиме фазы пятен случайные и копятся по кадрам. В сетевом их каждый кадр ставит syncShared:
  // начальные фазы берутся из зерна, а снос пятен ветром — интеграл 0,7·ветер по общему времени от нуля.
  // Интеграл считается по общей для всех сетке с шагом 2 с, поэтому два браузера с одним зерном и одним временем
  // получают одни и те же пятна в одних и тех же местах, когда бы каждый ни вошёл.
  // windFn(seed, tSec) → { from (град), kn }: общий ветер акватории; по умолчанию windAt из net/protocol.js.
  const shared = { seed: null, t: 0, ax: 0, az: 0, fresh: 0, fn: null }, STEP = 2;
  const hash01 = (seed, i) => { const v = Math.sin((seed % 100000) * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };
  const driftOf = (fn, seed, t, h) => { const w = fn(seed, t), a = (w.from + 180) * DEG, v = 0.7 * w.kn * 0.5144 * h; return [Math.sin(a) * v, -Math.cos(a) * v]; };
  env.syncShared = (seed, tSec, windFn = windAt) => {
    if (!Number.isFinite(tSec) || tSec < 0) return;
    if (shared.seed !== seed || shared.fn !== windFn || tSec < shared.t) {
      shared.seed = seed; shared.fn = windFn; shared.t = 0; shared.ax = 0; shared.az = 0;
      gusts.forEach((c, i) => { c.phase0 = hash01(seed, 31 + i) * TAU; });
      shifts.forEach((c, i) => { c.phase0 = hash01(seed, 41 + i) * TAU; });
    }
    while (shared.t + STEP <= tSec) { const d = driftOf(windFn, seed, shared.t + STEP / 2, STEP); shared.ax += d[0]; shared.az += d[1]; shared.t += STEP; }
    const rest = tSec - shared.t, d = driftOf(windFn, seed, shared.t + rest / 2, rest);
    const ox = env.pivotX - (shared.ax + d[0]), oz = env.pivotZ - (shared.az + d[1]);
    for (const c of gusts) c.phase = wrap(c.phase0 + c.qx * ox + c.qz * oz);
    for (const c of shifts) c.phase = wrap(c.phase0 + c.qx * ox + c.qz * oz);
    gusts.forEach((c, i) => { env.u.gustP[i * 2 + 1] = c.phase; });
    env.gustSpeed = cellSum(gusts, 0, 0); env.gustDir = cellSum(shifts, 0, 0);
    shared.fresh = 2;
  };
  const cellSum = (cells, rx, rz) => { let g = 0; for (const c of cells) g += c.a * Math.sin(c.qx * rx + c.qz * rz + c.phase); return g; };
  env.gustAt = (x, z) => cellSum(gusts, x - env.pivotX, z - env.pivotZ);

  env.update = (dt, bx, bz, windFromDeg, windKn, gustsOn, paused) => {
    // опорная точка переезжает в лодку: фазы пересчитываются так, чтобы поле не изменилось
    const sx = bx - env.pivotX, sz = bz - env.pivotZ;
    for (const w of waves) w.phase += w.k * (w.dx * sx + w.dz * sz);
    for (const c of gusts) c.phase += c.qx * sx + c.qz * sz;
    for (const c of shifts) c.phase += c.qx * sx + c.qz * sz;
    env.pivotX = bx; env.pivotZ = bz;
    // волны идут по ветру; при смене ветра разворачиваются постепенно
    const to = (windFromDeg + 180) * DEG;
    if (env.waveAngle === null) env.waveAngle = to;
    let da = to - env.waveAngle; da = Math.atan2(Math.sin(da), Math.cos(da));
    env.waveAngle += da * Math.min(1, dt * 0.35);
    // волнение отстаёт от ветра: развивается и стихает за несколько секунд (в жизни дольше, здесь важна отзывчивость)
    const k = Math.min(1, dt * 0.25), ws = windKn * 0.5144;
    if (env.windS === null) env.windS = ws;
    env.windS += (ws - env.windS) * k;
    const knS = env.windS / 0.5144, st = seaState(env.windS);
    env.sea = Math.min(1, Math.max(0, (knS - 2) / 21));
    env.hs = st.hs; env.peakL = st.L;
    env.ampTotal = 0.012 + st.hs / 2;                                   // характерная амплитуда: по ней шейдер меряет высоту гребня
    // заострение гребней: в слабый ветер волна круглая, в свежий гребни острые и начинают рушиться
    env.sharp = 0.7 + 1.75 * smooth(5, 18, knS);
    const step = paused ? 0 : dt;
    const wx = Math.sin(to), wz = -Math.cos(to);
    const U = env.u, amp0 = st.hs / Math.sqrt(8) / A_NORM;
    let sv = 0, jv = 0;
    waves.forEach((w, i) => {
      const a = env.waveAngle + w.off * DEG;
      w.dx = Math.sin(a); w.dz = -Math.cos(a);
      w.L0 = st.L * w.l; w.k = TAU / w.L0; w.omega = Math.sqrt(G * w.k);
      w.amp = amp0 * w.a; w.hor = w.amp * env.sharp;
      // дальше этого расстояния сетка воды не может показать волну такой длины: она плавно гаснет
      // Волну короче пяти ячеек сетка не покажет и у самой лодки: такая остаётся только в освещении (шейдер), высоты у неё нет.
      const geo = smooth(4, 7, w.L0 / GRID.cell);
      w.f0 = reachOf(w.L0, 7) * geo; w.f1 = Math.max(reachOf(w.L0, 3.5) * geo, w.f0 + 0.01);
      w.phase = wrap(w.phase - w.omega * step);
      U.dir[i * 2] = w.dx; U.dir[i * 2 + 1] = w.dz;
      U.p[i * 4] = w.k; U.p[i * 4 + 1] = w.amp; U.p[i * 4 + 2] = w.hor; U.p[i * 4 + 3] = w.phase;
      U.fade[i * 2] = w.f0; U.fade[i * 2 + 1] = w.f1;
      sv += 0.5 * (w.k * w.amp) ** 2; jv += 0.5 * (w.k * w.hor) ** 2;
    });
    env.slopeVar = sv;
    // Барашки: гребень рушится там, где поверхность сжата сильнее порога. Порог подобран под долю покрытия пеной
    // по Монахану и О'Мюрхертаю (1980), W = 3,84·10⁻⁶·U^3,41: при 10 узлах единичные барашки, при 22 около 2 % площади.
    env.whitecap = smooth(8, 20, knS);
    const z = 3.2 - 1.75 * smooth(8, 24, knS);                          // на сколько σ сжатие должно превысить среднее
    env.foamJ = 1 - z * Math.sqrt(jv);
    // пятна порывов несёт ветром (чуть медленнее самого ветра); в общей акватории их положение уже поставил syncShared
    const adv = shared.fresh > 0 ? 0 : 0.7 * ws * step;
    if (shared.fresh > 0) shared.fresh--;
    gusts.forEach((c, i) => { c.phase = wrap(c.phase - (c.qx * wx + c.qz * wz) * adv); U.gustP[i * 2] = c.a; U.gustP[i * 2 + 1] = c.phase; });
    for (const c of shifts) c.phase = wrap(c.phase - (c.qx * wx + c.qz * wz) * adv);
    env.gustOn += ((gustsOn ? 1 : 0) - env.gustOn) * Math.min(1, dt * 1.5);
    env.gustSpeed = cellSum(gusts, 0, 0); env.gustDir = cellSum(shifts, 0, 0);
  };
  // Плоскость лодки: вода под корпусом прижимается к ней, чтобы гребни не проходили сквозь кокпит
  env.setBoatPlane = (fx, fz, heave, slopeFwd, slopeStbd, mask = 1) => { const b = env.boat; b.fx = fx; b.fz = fz; b.heave = heave; b.sf = slopeFwd; b.ss = slopeStbd; b.mask = mask; };
  env.setBoatWash = (v) => { env.boat.wash = v; };
  env.update(0, 0, 0, 0, 10, false, true);
  return env;
}
