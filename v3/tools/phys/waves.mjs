// Лодка на волне: килевая качка, запас у бака, зарывание носа. Запуск: node tools/phys/waves.mjs
import { createState, defaultControls, step, settleRig, norm180 } from '../../src/physics/physics.ts';
import { createEnvironment } from '../../src/physics/env.js';
const DT = 1 / 120;
export function sea(w, twa, sec, fore = 0, seed = 3) {
  const s = createState(), c = defaultControls(); Object.assign(c, { gusts: false, windSpeed: w, autoSheet: true }); s.heading = twa; s.vf = 3; s.gust.seed = seed; settleRig(s, c);
  const env = createEnvironment(); for (let i = 0; i < 2400; i++) env.update(1 / 20, 0, 0, 0, w, false, false);
  let o, n = 0, sv = 0, pMin = 9, pMax = -9, dive = 0, relMax = 0, hMax = 0, marginMin = 9, drag = 0;
  for (let i = 0; i < sec / DT; i++) {
    env.update(DT, s.x, s.z, 0, w, false, false);
    const e = norm180(twa - s.heading); c.rudder = Math.max(-25, Math.min(25, e * 1.3 - s.yawRate * 0.4));
    if (fore) { c.autoHike = false; c.crewFore = fore; c.crew = Math.max(-1, Math.min(1, (s.heelMoment / 785 + 1.2 * s.heel * Math.PI / 180 + 0.4 * s.rollRate * Math.PI / 180) / 1.05)); }   // ученик сам держит крен, сидя там, где велено
    o = step(s, c, DT, env);
    if (i > 10 / DT) { n++; sv += o.speedKn; pMin = Math.min(pMin, s.pitch); pMax = Math.max(pMax, s.pitch); dive += o.nosedive > 0.5 ? DT : 0; marginMin = Math.min(marginMin, -o.bowSub); hMax = Math.max(hMax, Math.abs(s.heave)); drag += o.trimDrag; }
  }
  return { w, twa, fore, kn: +(sv / n).toFixed(2), pitch: [+pMin.toFixed(1), +pMax.toFixed(1)], heaveMax: +hMax.toFixed(2), bowMin: +marginMin.toFixed(2), diveSec: +dive.toFixed(1), drag: +(drag / n * 100).toFixed(1), seat: +s.crewX.toFixed(2), caps: s.capsizes };
}
if (process.argv[1].endsWith('waves.mjs')) {
  for (const [w, a] of [[8, 45], [14, 45], [22, 46], [12, 170], [16, 170], [20, 170], [22, 170], [25, 170], [22, 140], [25, 150]]) console.log(JSON.stringify(sea(w, a, 90)));
  console.log('ученик сидит впереди:'); for (const [w, a] of [[18, 170], [22, 170], [25, 170]]) console.log(JSON.stringify(sea(w, a, 90, 1)));
  console.log('ученик сидит в корме:'); for (const [w, a] of [[6, 45], [22, 170], [25, 170]]) console.log(JSON.stringify(sea(w, a, 90, -1)));
}
