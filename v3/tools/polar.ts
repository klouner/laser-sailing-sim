// Строит поляру лодки по физике версии 3. Запуск: node tools/polar.ts > src/physics/polar.ts
import { steady } from './calibrate.ts';
const TWS = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22], TWA = [38, 42, 46, 52, 60, 70, 80, 90, 100, 110, 120, 135, 150, 165, 178];
const rows = TWS.map((w) => {
  const row = TWA.map((a) => Math.max(0, Math.round(steady(w, a) * 100) / 100));   // острее мёртвой зоны лодка встаёт: ноль, значение возьмётся по соседним курсам
  // где автоматический матрос не удержал лодку, значение берётся по соседним курсам
  for (let j = 0; j < row.length; j++) if (!row[j]) { let l = j - 1, r = j + 1; while (r < row.length && !row[r]) r++; const b0 = r < row.length ? row[r] : row[l], a = l >= 0 ? row[l] : b0 * 0.92, b = r < row.length ? row[r] : a; row[j] = Math.round((a + (b - a) * (j - l) / (r - l)) * 100) / 100; }
  return row;
});
console.log(`// Поляра лодки: целевая скорость в узлах по силе ветра и курсу к истинному ветру.
// Файл создан скриптом tools/polar.ts по физике из physics.ts; после изменения физики его надо пересобрать.
export const POLAR = { tws: ${JSON.stringify(TWS)}, twa: ${JSON.stringify(TWA)}, kn: [\n${rows.map((r) => '  ' + JSON.stringify(r)).join(',\n')},\n] };
// Целевая скорость для ветра windKn и курса twaAbs (градусы к истинному ветру): линейная интерполяция по таблице
export function targetSpeed(windKn: number, twaAbs: number): number {
  const P = POLAR, cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const find = (arr: number[], v: number) => { let i = 0; while (i < arr.length - 2 && v > arr[i + 1]) i++; return [i, cl((v - arr[i]) / (arr[i + 1] - arr[i]), 0, 1)]; };
  const [i, u] = find(P.tws, cl(windKn, P.tws[0], P.tws[P.tws.length - 1])), [j, v] = find(P.twa, cl(twaAbs, P.twa[0], P.twa[P.twa.length - 1]));
  const a = P.kn[i][j], b = P.kn[i][j + 1], c = P.kn[i + 1][j], d = P.kn[i + 1][j + 1];
  return (a + (b - a) * v) * (1 - u) + (c + (d - c) * v) * u;
}`);
