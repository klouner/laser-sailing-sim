// Сглаживание чужих лодок: состояние между двумя принятыми снимками и расстояние между корпусами.
// Чистые расчёты без графики: проверяются тестами.
import { NF, FIELDS } from './protocol.js';

const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const I: Record<string, number> = Object.fromEntries(FIELDS.map((k: string, i: number) => [k, i]));
const wrap180 = (a: number) => ((a + 540) % 360) - 180;

export const RENDER_DELAY = 200;      // мс: на столько чужие лодки показываются в прошлом, чтобы между состояниями было что сглаживать
export const KEEP = 14;
const EXTRAPOLATE = 350;

export interface Snap { ts: number; v: Float64Array }
/** Состояние между двумя снимками на момент t (время сервера, мс). Возвращает false, если снимков нет. */
export function sample(snaps: Snap[], t: number, out: Float64Array): boolean {
  const n = snaps.length; if (!n) return false;
  let a = snaps[0], b = snaps[0], k = 0;
  if (t >= snaps[n - 1].ts) {
    a = snaps[Math.max(0, n - 2)]; b = snaps[n - 1];
    // новых данных ещё нет: недолго продолжаем движение по последнему курсу и ходу, потом лодка замирает
    const dt = Math.min(EXTRAPOLATE, t - b.ts) / 1000;
    out.set(b.v);
    const h = b.v[I.heading] * DEG, vf = b.v[I.vf];
    out[I.x] += Math.sin(h) * vf * dt; out[I.z] -= Math.cos(h) * vf * dt;
    return true;
  }
  for (let i = n - 1; i > 0; i--) if (snaps[i - 1].ts <= t) { a = snaps[i - 1]; b = snaps[i]; k = (t - a.ts) / Math.max(1, b.ts - a.ts); break; }
  for (let i = 0; i < NF; i++) out[i] = a.v[i] + (b.v[i] - a.v[i]) * k;
  out[I.heading] = (a.v[I.heading] + wrap180(b.v[I.heading] - a.v[I.heading]) * k + 360) % 360;
  out[I.flags] = (k < 0.5 ? a : b).v[I.flags];
  // телепорт (сброс лодки, оверкиль на другой борт): не тянем лодку через всю акваторию
  if (Math.hypot(b.v[I.x] - a.v[I.x], b.v[I.z] - a.v[I.z]) > 12 || Math.abs(b.v[I.heel] - a.v[I.heel]) > 100) out.set((k < 0.5 ? a : b).v);
  return true;
}

// Расстояние между осями двух корпусов и направление от второго к первому: как у соперников в fleet.js
const HL = 1.7, sep = { d: 99, nx: 0, nz: 1 };
export function hullGap(a: any, o: any) {
  const pa = a.heading * DEG, po = o.heading * DEG, ax = Math.sin(pa), az = -Math.cos(pa), ox = Math.sin(po), oz = -Math.cos(po);
  let best = 1e9, bx = 0, bz = 0;
  for (const [P, D, Q, E, sgn] of [[a, [ax, az], o, [ox, oz], 1], [o, [ox, oz], a, [ax, az], -1]] as any[]) for (const t of [-HL, 0, HL]) {
    const px = P.x + D[0] * t, pz = P.z + D[1] * t, u = clamp((px - Q.x) * E[0] + (pz - Q.z) * E[1], -HL, HL), dx = px - (Q.x + E[0] * u), dz = pz - (Q.z + E[1] * u), d = Math.hypot(dx, dz);
    if (d < best) { best = d; bx = dx * sgn; bz = dz * sgn; }
  }
  sep.d = best; const l = Math.hypot(bx, bz) || 1; sep.nx = bx / l; sep.nz = bz / l; return sep;
}
