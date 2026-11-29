// Подбор коэффициентов паруса и парусности корпуса под опубликованные данные. Запуск: node tools/fit.ts
import { BOAT } from '../src/physics/physics.ts';
import { steady, TARGET } from './calibrate.ts';
const cosd = (a: number) => Math.cos(a * Math.PI / 180);
function err(): { e: number; parts: number[] } {
  let eUp = 0, eVu = 0, eVd = 0;
  for (const [a, v] of TARGET.up12) eUp += ((steady(12, a) - v) / v) ** 2;
  for (const [w, v] of TARGET.vmgUp) { let m = 0; for (const a of [40, 43, 46]) m = Math.max(m, steady(w, a) * cosd(a)); eVu += ((m - v) / v) ** 2; }
  for (const [w, v] of TARGET.vmgDown) eVd += ((steady(w, 178) - v) / v) ** 2;
  let eR = 0; for (const [a, v] of TARGET.reach12) eR += ((steady(12, a) - v) / v) ** 2;
  const parts = [Math.sqrt(eUp / 5), Math.sqrt(eVu / 7), Math.sqrt(eVd / 6), Math.sqrt(eR / 3)];
  return { e: parts[0] + parts[1] + parts[2] + parts[3], parts };
}
const S = BOAT.sail as Record<string, number>, B = BOAT as unknown as Record<string, number>;
const grid: [object, string, number[]][] = [[S, 'cd0', [0.05, 0.058, 0.065]], [S, 'k', [10.5, 13, 16]], [S, 'aoa', [16]], [B, 'windageF', [0.35, 0.5]], [B, 'windageHike', [0.3, 0.6, 0.9]], [S, 'plate', [1.7]]];
let bestE = 1e9, bestP: number[] = [];
const rec = (i: number, cur: number[]) => {
  if (i === grid.length) { const r = err(); if (r.e < bestE) { bestE = r.e; bestP = [...cur]; console.log(r.e.toFixed(4), r.parts.map((p) => (p * 100).toFixed(1) + '%').join(' '), JSON.stringify(cur)); } return; }
  for (const v of grid[i][2]) { (grid[i][0] as Record<string, number>)[grid[i][1]] = v; rec(i + 1, [...cur, v]); }
};
rec(0, []);
console.log('лучшее', grid.map((g, i) => g[1] + '=' + bestP[i]).join(' '));
