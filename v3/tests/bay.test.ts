// Акватория: берег, места, которые можно найти, и упор лодки в берег и камни.
import { describe, it, expect } from 'vitest';
// @ts-ignore: модуль на чистом JS
import { PLACES, ALL_PLACES, SOLIDS, SPOT, TH0, TH1, shoreR, shoreEdge, landH, landHit, placeAt, placeWay, polar } from '../src/model/bay.js';
import { SAIL_COLORS, sailIndex, sailRgb } from '../src/gfx/sailColors';

const START = { x: -6, z: 24 };

describe('места акватории', () => {
  it('их восемь, названия и номера разные, отметка «найдено всё» им соответствует', () => {
    expect(PLACES.length).toBe(8); expect(ALL_PLACES).toBe(255);
    expect(new Set(PLACES.map((p: any) => p.id)).size).toBe(8); expect(new Set(PLACES.map((p: any) => p.name)).size).toBe(8);
    for (const p of PLACES) { expect(p.text.length).toBeGreaterThan(20); expect(p.text.length).toBeLessThan(90); }
  });
  it('до каждого можно дойти: в круге места есть свободная вода, и от старта туда ведёт путь по воде', () => {
    // поиск пути по сетке 20 м: лодка занимает круг в 4 м
    const N = 130, C = 20, free = (i: number, j: number) => !landHit((i - N / 2) * C, (j - N / 2) * C, 4);
    const seen = new Uint8Array(N * N), q = [[Math.round(START.x / C + N / 2), Math.round(START.z / C + N / 2)]]; seen[q[0][0] * N + q[0][1]] = 1;
    while (q.length) { const [i, j] = q.pop()!; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= N || y >= N || seen[x * N + y] || !free(x, y)) continue; seen[x * N + y] = 1; q.push([x, y]); } }
    for (const p of PLACES) {
      let ok = false;
      for (let i = 0; i < N && !ok; i++) for (let j = 0; j < N && !ok; j++) if (seen[i * N + j] && Math.hypot((i - N / 2) * C - p.x, (j - N / 2) * C - p.z) < p.r - 6) ok = true;
      expect(ok, p.name).toBe(true);
    }
  });
  it('места не накладываются друг на друга и лежат не ближе 400 м от старта и не дальше километра', () => {
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i], d0 = Math.hypot(p.x - START.x, p.z - START.z);
      expect(d0, p.name).toBeGreaterThan(400); expect(d0, p.name).toBeLessThan(1000);
      expect(placeAt(p.x, p.z)).toBe(i);
      for (let j = i + 1; j < PLACES.length; j++) expect(Math.hypot(p.x - PLACES[j].x, p.z - PLACES[j].z)).toBeGreaterThan(p.r + PLACES[j].r + 50);
    }
    expect(placeAt(START.x, START.z)).toBe(-1); expect(placeAt(0, -110)).toBe(-1);
  });
  it('расстояние и сторона света до места читаются по-человечески', () => {
    expect(placeWay({ x: 0, z: -420 }, 0, 0).text).toBe('420 м на С');
    expect(placeWay({ x: 300, z: 300 }, 0, 0).text).toBe('420 м на ЮВ');
    expect(placeWay({ x: -1500, z: 0 }, 0, 0).text).toBe('1,5 км на З');
  });
});

describe('берег и камни', () => {
  it('дистанция и старт свободны, упора там нет', () => {
    for (const [x, z] of [[START.x, START.z], [0, -110], [-16, 0], [16, 0], [0, 0], [130, 130], [-200, 60]]) expect(landHit(x, z)).toBeNull();
  });
  it('в берег лодка упирается и отодвигается к воде', () => {
    for (const th of [-80, -40, 0, 40, 90, 110]) {
      const r = shoreR(th), [x, z] = polar(th, r + 6), h = landHit(x, z)!;
      expect(h, 'пеленг ' + th).not.toBeNull();
      const [wx, wz] = [x + h.nx * h.pen, z + h.nz * h.pen];
      expect(Math.hypot(wx, wz)).toBeLessThan(r); expect(landH(th, Math.hypot(wx, wz))).toBeLessThan(0);
      expect(landHit(...polar(th, r - 12) as [number, number])).toBeNull();
    }
  });
  it('там, где берег сошёл в воду, упора нет: сухого там нет', () => {
    for (const th of [TH0 + 1, TH1 - 1]) { expect(shoreEdge(th)).toBeLessThan(0.34); expect(landH(th, shoreR(th) + 200)).toBeLessThan(0.3); expect(landHit(...polar(th, shoreR(th) + 200) as [number, number])).toBeNull(); }
  });
  it('в остров, маяк, форт и причал лодка упирается, нормаль ведёт наружу', () => {
    for (const s of SOLIDS) {
      const h = landHit((s.x0 + s.x1) / 2 + 0.3, (s.z0 + s.z1) / 2)!;
      expect(h).not.toBeNull(); expect(h.pen).toBeGreaterThan(1); expect(Math.hypot(h.nx, h.nz)).toBeCloseTo(1, 5);
    }
    const L = SPOT.lighthouse; expect(landHit(L.x, L.z + 80)).toBeNull();
  });
  it('в бухту можно войти: берег там отступает', () => {
    expect(shoreR(-72)).toBeGreaterThan(shoreR(-60) + 120);
    expect(landHit(SPOT.cove.x, SPOT.cove.z)).toBeNull();
  });
});

describe('цвета паруса', () => {
  it('белый первый, бургунди секретный и стоит вторым, названия ссылки понимаются', () => {
    expect(SAIL_COLORS[1]).toMatchObject({ id: 'burgundy', name: 'Бургунди', secret: true }); expect(SAIL_COLORS.filter((c) => c.secret).length).toBe(1);
    expect(SAIL_COLORS[0].id).toBe('white'); expect(sailIndex('burgundy')).toBe(1); expect(sailIndex('BURGUNDY')).toBe(1); expect(sailIndex(3)).toBe(3); expect(sailIndex('3')).toBe(3);
    for (const bad of ['нет', -1, 99, 1.5, null, undefined, {}]) expect(sailIndex(bad)).toBe(0);
    expect(SAIL_COLORS.length).toBeLessThanOrEqual(32);                 // сервер пропускает номера 0..31
  });
  it('номер читается на любой ткани: на тёмной знаки светлые, на светлой тёмные', () => {
    const lum = (hex: string) => sailRgb(hex).lum, contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    for (const c of SAIL_COLORS) { const l = lum(c.hex), ink = l < 0.32 ? lum('#f4f4ef') : lum('#14213f'); expect(contrast(l, ink), c.name).toBeGreaterThan(3); }
  });
});
