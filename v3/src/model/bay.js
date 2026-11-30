// Акватория: форма берега, острова и места, которые можно найти. Движка здесь нет: только числа.
// Отсюда берут геометрию и картинка (gfx/scenery.js), и карта в меню, и проверка «лодка упёрлась в берег».
// Оси мира: x — на восток, z — на юг. Пеленг th — в градусах от севера по часовой стрелке, r — от центра дистанции.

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

// Твёрдое на воде: отрезки с радиусом (точка — отрезок нулевой длины). Берег проверяется отдельно, по shoreR.
const dot = (p, r) => ({ x0: p.x, z0: p.z, x1: p.x, z1: p.z, r });
const bar = (a, b, r) => ({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, r });
const L = SPOT.lighthouse, LA = { ...L, rot: 0.6 }, I = SPOT.island, W = SPOT.wreck, R = SPOT.rocks;
export const ROCKS = [{ dx: 0, dz: 0, h: 16, d: 10 }, { dx: 15, dz: 7, h: 11, d: 8 }, { dx: -9, dz: 14, h: 7.5, d: 7 }];
export const SOLIDS = [
  bar(turn(LA, -15, 0), turn(LA, 15, 0), 22), dot({ x: L.x + 30, z: L.z + 10 }, 15),
  bar(turn(I, -26, 0), turn(I, 26, 0), 37),
  ...ROCKS.map((k) => dot({ x: R.x + k.dx, z: R.z + k.dz }, k.d * 0.8)),
  bar(turn(W, -11, 0), turn(W, 11, 0), 4.5),
  dot(SPOT.bell, 1.5), dot(SPOT.fort, 29),
  bar(SPOT.pierEnd, SPOT.pierRoot, 12), dot(SPOT.coveYacht, 6.5),
];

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
