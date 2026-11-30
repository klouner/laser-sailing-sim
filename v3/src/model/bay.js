// Акватория: форма берега, острова и места, которые можно найти. Движка здесь нет: только числа.
// Отсюда берут геометрию и картинка (gfx/scenery.js), и карта в меню, и проверка «лодка упёрлась в берег».
// Оси мира: x — на восток, z — на юг. Пеленг th — в градусах от севера по часовой стрелке, r — от центра дистанции.

import { SHAPES } from './bayShapes.js';

const DEG = Math.PI / 180;
// плавный шум: одна и две координаты
export const hash = (x, y = 0) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const sm = (t) => t * t * (3 - 2 * t);
export function noise1(x) { const i = Math.floor(x), f = sm(x - i); return hash(i) * (1 - f) + hash(i + 1) * f; }
export function noise2(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = sm(x - i), fy = sm(y - j);
  return (hash(i, j) * (1 - fx) + hash(i + 1, j) * fx) * (1 - fy) + (hash(i, j + 1) * (1 - fx) + hash(i + 1, j + 1) * fx) * fy;
}
export const fbm2 = (x, y) => noise2(x, y) * 0.55 + noise2(x * 2.1 + 5.2, y * 2.1 + 1.3) * 0.3 + noise2(x * 4.3 + 9.1, y * 4.3 + 7.7) * 0.15;
export const step01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Берег: дуга от запада через север к юго-востоку. У посёлка мыс, на западе бухта.
export const TH0 = -100, TH1 = 128, DEPTH = 2100, COVE_TH = -72;
export const shoreR = (th) => 720 + 260 * noise1(th * 0.045 + 3.1) + 120 * noise1(th * 0.13 + 8.0)
  - 150 * Math.exp(-Math.pow((th - 62) / 9, 2)) + 170 * Math.exp(-Math.pow((th - COVE_TH) / 7, 2));
/** к краям дуги берег сходит в воду: 1 — берег в полную высоту, 0 — воды */
export const shoreEdge = (th) => step01(TH0, TH0 + 14, th) * step01(TH1, TH1 - 14, th);
export function landH(th, r) {
  const t = (r - shoreR(th)) / DEPTH; if (t <= 0) return -2.5;
  const edge = shoreEdge(th);
  const ridge = 0.35 + 0.65 * noise1(th * 0.035 + 1.7), bumps = fbm2(th * 0.09, t * 6);
  const plain = 5.5 * step01(0, 0.035, t), hills = (50 + 190 * ridge) * step01(0.05, 0.75, t) * (0.45 + 0.75 * bumps);
  return (plain + hills) * edge - 2.5 * (1 - edge);
}
export const polar = (th, r) => [r * Math.sin(th * DEG), -r * Math.cos(th * DEG)];
const P = (th, r) => { const [x, z] = polar(th, r); return { x, z }; };

// ---- что стоит на воде ----
export const PIER_TH = 60;
export const SPOT = {
  lighthouse: P(-26, 520),              // островок с маяком
  island: { ...P(22, 560), rot: 0.35, a: 48, b: 33 },   // остров с соснами: полуоси холма и поворот
  rocks: P(100, 520),                   // три скалы
  wreck: { ...P(214, 470), rot: 0.9 },  // затонувшая шхуна, rot — куда смотрит нос
  bell: P(176, 560),                    // буй с колоколом
  fort: P(141, 790),                    // форт на камне
  pierEnd: P(PIER_TH, shoreR(PIER_TH) - 122), pierRoot: P(PIER_TH, shoreR(PIER_TH) + 12),
  cove: P(COVE_TH, shoreR(COVE_TH) - 70), coveYacht: P(COVE_TH - 2.5, shoreR(COVE_TH - 2.5) - 95),
};
// поворот вокруг вертикали, как его делает движок: местные оси предмета -> мир
export const turn = (o, lx, lz) => { const c = Math.cos(o.rot || 0), s = Math.sin(o.rot || 0); return { x: o.x + lx * c + lz * s, z: o.z - lx * s + lz * c }; };

// ---- куда ставятся модели мест (public/models/places.glb, узлы собирает blender/build_places.py) ----
// Узел стоит в точке x, z мира на высоте y и повёрнут вокруг вертикали на rot (как у движка: местная ось x узла
// смотрит в мире по (cos rot, −sin rot)). group — какую простую фигуру берега модель заменяет, когда загрузится.
// live — узел не вклеивается в общую сетку: игра двигает его сама (буй и яхта на якоре качаются).
const L = SPOT.lighthouse, I = SPOT.island, W = SPOT.wreck, R = SPOT.rocks;
export const ROCKS = [{ dx: 0, dz: 0, h: 16, d: 10 }, { dx: 15, dz: 7, h: 11, d: 8 }, { dx: -9, dz: 14, h: 7.5, d: 7 }];
const seaward = (th) => Math.atan2(-Math.cos(th * DEG), -Math.sin(th * DEG));       // поворот, при котором ось x узла смотрит от берега к центру акватории
const put = (group, node, x, z, rot = 0, y = 0, o = {}) => ({ group, node, x, y, z, rot, scale: 1, ...o });
const onLand = (group, node, th, r, rot, o) => { const [x, z] = polar(th, r); return put(group, node, x, z, rot, landH(th, r) - 0.25, o); };
export function layout() {
  const out = [
    put('lighthouse', 'lighthouse', L.x, L.z), put('island', 'island', I.x, I.z), put('rocks', 'rocks', R.x, R.z), put('fort', 'fort', SPOT.fort.x, SPOT.fort.z),
    put('wreck', 'wreck', W.x, W.z, W.rot), put('buoy', 'buoy', SPOT.bell.x, SPOT.bell.z, 0, 0, { live: true }),
    put('pier', 'pier', ...polar(PIER_TH, shoreR(PIER_TH)), seaward(PIER_TH)),
    put('cove', 'cove_boathouse', ...polar(COVE_TH + 1.3, shoreR(COVE_TH + 1.3) + 1), seaward(COVE_TH + 1.3)),
    put('cove', 'cove_jetty', ...polar(COVE_TH - 1.7, shoreR(COVE_TH - 1.7) + 2), seaward(COVE_TH - 1.7)),
    put('cove', 'cove_yacht', SPOT.coveYacht.x, SPOT.coveYacht.z, 0.5, 0, { live: true }),
    onLand('cove', 'rowboat', COVE_TH + 3.4, shoreR(COVE_TH + 3.4) + 3.5, 1.1), onLand('cove', 'rowboat', COVE_TH + 3.9, shoreR(COVE_TH + 3.9) + 5, 0.7),
  ];
  // у бухты: сосны и кусты вокруг сарая, домик выше по склону
  { let seed = 300; const rnd = () => hash(seed++, 2.9);
    for (let i = 0; i < 26; i++) { const th = COVE_TH - 7 + rnd() * 14, r = shoreR(th) + 14 + rnd() * 90, k = rnd(); if (Math.abs(th - COVE_TH - 1.3) < 1.1 && r < shoreR(th) + 45) continue;
      out.push(onLand('cove', k < 0.25 ? 'bush' : ['pine_a', 'pine_b', 'pine_c'][i % 3], th, r, rnd() * 6.28, { scale: 0.8 + rnd() * 0.5 })); }
    out.push(onLand('cove', 'house_b', COVE_TH + 3.2, shoreR(COVE_TH + 3.2) + 58, seaward(COVE_TH + 3.2) + Math.PI / 2)); }
  // посёлок на мысу: дома коньком вдоль берега, колокольня-ориентир
  { let seed = 1; const rnd = () => hash(seed++, 7.3);
    for (let i = 0; i < 34; i++) {
      const th = 50 + rnd() * 26, r = shoreR(th) + 35 + rnd() * 260;
      out.push(onLand('village', 'house_' + 'abcd'[Math.floor(rnd() * 4) % 4], th, r, seaward(th) + Math.PI / 2 + (rnd() - 0.5) * 0.9 + (rnd() < 0.5 ? Math.PI : 0), { scale: 0.9 + rnd() * 0.25 }));
    }
    out.push(onLand('village', 'church', 66, shoreR(66) + 150, seaward(66) + 0.4)); }
  // лес на склонах: дальние деревья упрощённые, стоят там, где берег покрашен тёмной зеленью
  { let seed = 900; const rnd = () => hash(seed++, 4.1);
    for (let i = 0; i < 2600 && out.length < 760; i++) {
      const th = TH0 + 9 + rnd() * (TH1 - TH0 - 18), t = 0.012 + rnd() * 0.2, r = shoreR(th) - 12 + t * DEPTH, k = rnd();
      if (fbm2(th * 0.3 + 4, t * 14 + 2) < 0.5 || (th > 47 && th < 79 && r < shoreR(th) + 330)) continue;
      const h = landH(th, r); if (h < 4 || h > 170) continue;
      out.push(onLand('forest', 'pine_low', th, r, k * 6.28, { scale: 0.9 + rnd() * 0.9, sector: Math.floor((th - TH0) / 46) }));
    } }
  return out;
}

// Твёрдое на воде: отрезки с радиусом (точка — отрезок нулевой длины). Берег проверяется отдельно, по shoreR.
// Формы берутся из моделей (bayShapes.js пишет сборщик Blender); пока модели места нет, действует простая форма.
const dot = (p, r) => ({ x0: p.x, z0: p.z, x1: p.x, z1: p.z, r });
const bar = (a, b, r) => ({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, r });
const LA = { ...L, rot: 0.6 };
const SIMPLE = {
  lighthouse: [bar(turn(LA, -15, 0), turn(LA, 15, 0), 22), dot({ x: L.x + 30, z: L.z + 10 }, 15)],
  island: [bar(turn(I, -26, 0), turn(I, 26, 0), 37)],
  rocks: ROCKS.map((k) => dot({ x: R.x + k.dx, z: R.z + k.dz }, k.d * 0.8)),
  wreck: [bar(turn(W, -11, 0), turn(W, 11, 0), 4.5)], buoy: [dot(SPOT.bell, 1.5)], fort: [dot(SPOT.fort, 29)],
  pier: [bar(SPOT.pierEnd, SPOT.pierRoot, 12)], cove_yacht: [dot(SPOT.coveYacht, 6.5)],
};
export const SOLIDS = [];
{ const done = new Set();
  for (const e of layout()) {
    const sh = SHAPES[e.node]; if (!sh || e.live) continue;        // буй и яхта на якоре качаются и разворачиваются: у них простой круг
    done.add(e.node);
    // оси узла: x на восток, y на север; в мире север — это −z
    for (const [x0, y0, x1, y1, r] of sh) SOLIDS.push(bar(turn(e, x0 * e.scale, -y0 * e.scale), turn(e, x1 * e.scale, -y1 * e.scale), r * e.scale));
  }
  for (const k in SIMPLE) if (!done.has(k)) SOLIDS.push(...SIMPLE[k]); }

/**
 * Упёрлась ли точка в берег или в предмет на воде. pad — запас вокруг точки, м.
 * Возвращает null или { nx, nz, pen }: куда отодвигать и на сколько.
 */
export function landHit(x, z, pad = 1.6, out = { nx: 0, nz: 0, pen: 0 }) {
  let pen = 0, nx = 0, nz = 0;
  const r = Math.hypot(x, z);
  if (r > 560) {                               // ближе берега нет нигде: дальше считать незачем
    const th = Math.atan2(x, -z) / DEG;
    if (th > TH0 && th < TH1 && shoreEdge(th) > 0.34) { const p = r + pad - (shoreR(th) - 3); if (p > 0) { pen = p; nx = -x / r; nz = -z / r; } }
  }
  for (const s of SOLIDS) {
    const ax = s.x1 - s.x0, az = s.z1 - s.z0, l2 = ax * ax + az * az;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - s.x0) * ax + (z - s.z0) * az) / l2)) : 0;
    const dx = x - s.x0 - ax * t, dz = z - s.z0 - az * t, d = Math.hypot(dx, dz), p = s.r + pad - d;
    if (p > pen) { pen = p; if (d > 1e-6) { nx = dx / d; nz = dz / d; } else { nx = 1; nz = 0; } }
  }
  if (pen <= 0) return null;
  out.nx = nx; out.nz = nz; out.pen = pen; return out;
}

// Места, которые можно найти. Порядок менять нельзя: номер места хранится у посетителя и уходит в общую акваторию.
// x, z и r — круг, в который надо зайти; at — где стоит подпись.
const place = (id, name, p, r, text, h = 14) => ({ id, name, x: p.x, z: p.z, r, text, h });
export const PLACES = [
  place('lighthouse', 'Маяк', L, 85, 'Островок с маяком. Проблеск раз в пять секунд виден со всей акватории.', 36),
  place('pier', 'Причал', P(PIER_TH, shoreR(PIER_TH) - 150), 55, 'Посёлок на мысу. У причала стоят яхты, над крышами колокольня.', 12),
  place('island', 'Сосновый остров', I, 100, 'Остров с соснами и песчаной отмелью. Его можно обойти кругом.', 20),
  place('rocks', 'Три брата', { x: R.x + 2, z: R.z + 7 }, 50, 'Три скалы у восточного берега. Между ними есть проход.', 20),
  place('wreck', 'Затонувшая шхуна', W, 50, 'Над водой остались мачты и нос. Корпус лежит под самой поверхностью.', 20),
  place('bell', 'Колокольный буй', SPOT.bell, 32, 'Буй с колоколом в открытой воде. В тишине его слышно издалека.', 7),
  place('fort', 'Старый форт', SPOT.fort, 80, 'Каменная башня на скале у юго-восточного края берега.', 24),
  place('cove', 'Тихая бухта', SPOT.cove, 75, 'Бухта на западе с лодочным сараем. На якоре стоит яхта.', 12),
];
export const ALL_PLACES = (1 << PLACES.length) - 1;
/** номер места, в круге которого стоит точка, иначе -1 */
export function placeAt(x, z) { for (let i = 0; i < PLACES.length; i++) { const p = PLACES[i]; if (Math.hypot(x - p.x, z - p.z) < p.r) return i; } return -1; }
const WIND8 = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
/** «420 м на СЗ»: расстояние и сторона света от точки до места */
export function placeWay(p, x, z) {
  const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), b = (Math.atan2(dx, -dz) / DEG + 360) % 360;
  return { dist: d, bearing: b, text: (d < 995 ? Math.round(d / 10) * 10 + ' м' : (d / 1000).toFixed(1).replace('.', ',') + ' км') + ' на ' + WIND8[Math.round(b / 45) % 8] };
}
