// Сверка физики с опубликованными данными по лазеру. Запуск: node tools/calibrate.ts
// Источники: Day & Nixon (2014), буксировочные испытания корпуса; Day (2017), расчёт скоростей для матроса 80 кг,
// сверенный с замерами Binns et al. (2002). Числа сняты с графиков статей, точность около 0,1 узла.
import { createState, defaultControls, step, settleRig, norm180, hullResistance, KN } from '../src/physics/physics.ts';   // расширение нужно Node: скрипт запускается без сборки

const DT = 1 / 120;
export function steady(w: number, twa: number): number {
  const s = createState(), c = defaultControls(); c.gusts = false; c.windSpeed = w; c.autoSheet = true; s.heading = twa; s.vf = 2; settleRig(s, c);
  let sum = 0, n = 0, o;
  for (let i = 0; i < 45 / DT; i++) {
    const e = norm180(twa - s.heading); c.rudder = Math.max(-25, Math.min(25, e * 1.3 - s.yawRate * 0.4));
    o = step(s, c, DT); if (s.capsized) return 0;
    if (i > 33 / DT) { sum += o.speedKn; n++; }
  }
  return sum / n;
}
const best = (w: number, angles: number[], f: (v: number, a: number) => number) => { let b = { vmg: 0, a: 0, v: 0 }; for (const a of angles) { const v = steady(w, a), m = f(v, a); if (m > b.vmg) b = { vmg: m, a, v }; } return b; };
const up = (w: number) => best(w, [36, 38, 40, 42, 44, 46, 48, 52], (v, a) => v * Math.cos(a * Math.PI / 180));
const down = (w: number) => best(w, [140, 150, 160, 170, 178], (v, a) => -v * Math.cos(a * Math.PI / 180));
const f = (x: number) => x.toFixed(2).padStart(6);
export const TARGET = {
  // сопротивление корпуса на ровном киле, матрос 80 кг: узлы хода -> площадь сопротивления, м² (R = ½ρV²A)
  dragArea: [[2, .0125], [3, .0132], [4, .0157], [5, .0207], [6, .0241], [6.5, .0245], [7, .0243], [8, .0221], [9, .0206]],
  up12: [[40, 4.9], [46.5, 5.45], [50, 5.65], [55, 6.0], [60, 6.3]],           // скорость против ветра при 12 узлах: замер и расчёт совпали
  vmgUp: [[5, 2.3], [6, 2.67], [8, 3.27], [10, 3.62], [12, 3.73], [14, 3.78], [16, 3.8]],
  vmgDown: [[6, 2.95], [8, 3.82], [10, 4.55], [12, 5.2], [14, 5.92], [16, 6.72]],  // расчёт; замер с попутной волной при 12 узлах выше: 6,7
  // Замер Binns при 12 узлах, оцифрован с рис. 3 статьи Day (2014). На том рисунке масштаб по горизонтали и вертикали разный
  // (44,6 и 52 точки на узел): без поправки галфвинд читается как 6,5 узла, с поправкой 7,36.
  reach12: [[70, 6.76], [80, 7.13], [90, 7.36]],
  // Полнее галфвинда замер шёл с попутной волной и серфингом, расчёт Day без волны даёт заметно меньше: только для справки
  surf12: [[100, 7.69], [120, 8.15], [150, 7.34], [180, 6.68]],
};
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('calibrate.ts')) {
  console.log('Корпус: ход, уз | замер, Н | модель, Н');
  for (const [kn, A] of TARGET.dragArea) { const v = kn * KN; console.log(f(kn), f(0.5 * 1025 * v * v * A), f(hullResistance(v))); }
  console.log('Против ветра, 12 уз: курс | данные | модель'); for (const [a, v] of TARGET.up12) console.log(f(a), f(v), f(steady(12, a)));
  console.log('Лавировка: ветер | VMG данные | модель (курс, ход)'); for (const [w, v] of TARGET.vmgUp) { const b = up(w); console.log(f(w), f(v), f(b.vmg), `(${b.a}°, ${b.v.toFixed(2)})`); }
  console.log('По ветру: ветер | VMG расчёт | модель (курс, ход)'); for (const [w, v] of TARGET.vmgDown) { const b = down(w); console.log(f(w), f(v), f(b.vmg), `(${b.a}°, ${b.v.toFixed(2)})`); }
  console.log('Галфвинд, 12 уз: курс | замер | модель'); for (const [a, v] of TARGET.reach12) console.log(f(a), f(v), f(steady(12, a)));
  console.log('Полные курсы, 12 уз, гладкая вода: курс | замер с серфингом | модель'); for (const [a, v] of TARGET.surf12) console.log(f(a), f(v), f(steady(12, a)));
  console.log('Сильный ветер: ветер | максимум хода (курс)'); for (const w of [16, 18, 20, 22, 25]) { const b = best(w, [90, 100, 110, 120, 130, 140, 150], (v) => v); console.log(f(w), f(b.vmg), `(${b.a}°)`); }
}
