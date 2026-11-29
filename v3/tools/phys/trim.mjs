// Посадка и дифферент на установившемся ходу: ветер, курс -> ход, посадка матроса, дифферент, прибавка сопротивления.
// Запуск: node tools/phys/trim.mjs
import { createState, defaultControls, step, settleRig, norm180 } from '../../src/physics/physics.ts';
const DT = 1 / 120;
export function run(w, twa, sec = 40, ctlX = {}) {
  const s = createState(), c = defaultControls(); Object.assign(c, { gusts: false, windSpeed: w, autoSheet: true }, ctlX); s.heading = twa; s.vf = 2; settleRig(s, c);
  let o;
  for (let i = 0; i < sec / DT; i++) { const e = norm180(twa - s.heading); c.rudder = Math.max(-25, Math.min(25, e * 1.3 - s.yawRate * 0.4)); o = step(s, c, DT); }
  return { s, o };
}
if (process.argv[1].endsWith('trim.mjs')) {
  console.log('ветер курс | ход уз | посадка м | стат. диф ° | дифферент ° | всплытие см | сопр. % | руль °');
  for (const [w, a] of [[3, 45], [5, 45], [8, 44], [12, 42], [16, 44], [22, 46], [8, 90], [12, 90], [16, 100], [22, 110], [6, 178], [12, 178], [16, 178], [22, 170], [25, 170]]) {
    const { s, o } = run(w, a);
    console.log(String(w).padStart(4), String(a).padStart(4), '|', o.speedKn.toFixed(2), '|', s.crewX.toFixed(2), '|', s.trimS.toFixed(2), '|', s.pitch.toFixed(2), '|', (s.heave * 100).toFixed(1), '|', (o.trimDrag * 100).toFixed(1), '|', s.rudder.toFixed(1), s.capsizes ? 'ОВЕРКИЛЬ' : '');
  }
}
