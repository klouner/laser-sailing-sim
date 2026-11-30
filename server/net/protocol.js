// Протокол общей акватории «Лазер 3D». Один и тот же файл лежит в server/net/ и в v3/src/net/:
// сервер и страница должны понимать друг друга одинаково. Главная копия здесь, в server/net/;
// совпадение копий проверяет тест v3/tests/net.test.ts. Зависимостей нет.
//
// Управляющие сообщения — JSON-объекты с полем t. Состояние лодки — JSON-массив ['s', ...числа]
// в порядке полей F. Сервер раз в 50 мс рассылает сводку ['S', время, [id, время приёма, ...числа], ...].

export const PROTO = 1;

export const LIMITS = {
  room: 24,          // лодок в одной акватории
  name: 16,          // знаков в имени
  stateHz: 10,       // состояний в секунду от одной лодки
  msgMax: 600,       // байт в обычном сообщении
  sigMax: 12000,     // байт в сообщении сигнализации голоса (описание сеанса WebRTC длинное)
  hearFar: 220,      // м: дальше собеседника не слышно, соединение не держится
  hearNear: 15,      // м: ближе громкость полная
  voicePeers: 8,     // одновременных голосовых соединений
};

// Поля состояния: [нижняя граница, верхняя граница, знаков после запятой]
export const F = {
  x: [-6000, 6000, 3], z: [-6000, 6000, 3],
  heading: [0, 360, 1], heel: [-180, 180, 1], boom: [-110, 110, 1], rudder: [-45, 45, 1],
  crewY: [-2, 2, 2], hike: [0, 1, 2], vf: [-6, 16, 2], sheet: [0, 100, 1], board: [0, 1, 2],
  pitch: [-60, 60, 1], heave: [-4, 4, 2],     // дифферент и вертикальная качка: место под будущую физику
  flags: [0, 255, 0],
  t: [0, 65535, 0],                           // часы модели отправителя, мс по модулю 65536: по ним приёмник выравнивает снимки во времени
};
export const FIELDS = Object.keys(F);
export const NF = FIELDS.length;
export const FLAG = { side: 1, sailSide: 2, capsized: 4, righting: 8, talking: 16, swimBow: 32, capSide: 64 };

const r = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k; };
const clampN = (v, a, b) => Math.min(b, Math.max(a, v));

/** Состояние лодки из физики -> массив для отправки. o.talking — идёт передача голоса, o.swimBow — матрос в воде у носа, o.t — время модели, мс. */
export function packState(s, o = {}) {
  const flags = (s.side > 0 ? FLAG.side : 0) | (s.sailSide > 0 ? FLAG.sailSide : 0) | (s.capsized > 0 ? FLAG.capsized : 0)
    | (s.righting ? FLAG.righting : 0) | (o.talking ? FLAG.talking : 0) | (o.swimBow ? FLAG.swimBow : 0) | (s.capsizeSide > 0 ? FLAG.capSide : 0);
  const v = {
    x: s.x, z: s.z, heading: ((s.heading % 360) + 360) % 360, heel: s.heel, boom: s.boom, rudder: s.rudder, crewY: s.crewY, hike: s.hike || 0,
    vf: s.vf, sheet: s.sheetNow ?? 45, board: s.board ?? 1, pitch: s.pitch || 0, heave: s.heave || 0, flags, t: Math.floor((o.t || 0) % 65536),
  };
  /** @type {any[]} */
  const out = ['s'];
  for (const k of FIELDS) { const [a, b, d] = F[k]; const x = Number(v[k]); out.push(r(clampN(Number.isFinite(x) ? x : 0, a, b), d)); }
  return out;
}

/** Числа состояния (без метки 's') годятся: нужная длина, конечные, в границах. */
export function checkState(a, from = 0) {
  if (!Array.isArray(a) || a.length !== from + NF) return false;
  for (let i = 0; i < NF; i++) {
    const v = a[from + i], [lo, hi] = F[FIELDS[i]];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return false;
  }
  return true;
}

/** Массив чисел -> объект с именами полей. */
export function unpackState(a, from = 0, out = {}) {
  for (let i = 0; i < NF; i++) out[FIELDS[i]] = a[from + i];
  return out;
}

/** Имя посетителя: без разметки и управляющих знаков, не длиннее LIMITS.name. */
export function cleanName(v) {
  if (typeof v !== 'string') return '';
  const s = v.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff<>&"'`\\]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, LIMITS.name).join('').trim();
}
/** Номер на парусе: от одной до шести цифр, иначе null. */
export function cleanNum(v) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '';
  return /^\d{1,6}$/.test(s) ? s : null;
}
/** Цвет паруса: номер в палитре страницы, 0 — белый. Сервер палитру не знает, только границы. */
export function cleanSail(v) { return Number.isInteger(v) && v >= 0 && v <= 31 ? v : 0; }
/** Номер места акватории, которое посетитель только что нашёл; не номер — -1. */
export function cleanPlace(v) { return Number.isInteger(v) && v >= 0 && v <= 31 ? v : -1; }
export function randomNum(rand = Math.random) { return String(200000 + Math.floor(rand() * 20000)); }
/** Название закрытой акватории из ссылки: латиница, цифры, дефис. */
export function cleanRoom(v) {
  if (typeof v !== 'string') return '';
  return v.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24);
}

// Ветер акватории: медленно гуляет по направлению и силе. Считается из зерна и общего времени,
// поэтому у всех посетителей он одинаковый без пересылки.
const frac = (x) => x - Math.floor(x);
const hash = (seed, i) => frac(Math.sin((seed % 100000) * 12.9898 + i * 78.233) * 43758.5453);
export function windAt(seed, tSec) {
  const T = Math.PI * 2, p = (i) => hash(seed, i) * T;
  const from = 9 * Math.sin(T * tSec / 420 + p(1)) + 5 * Math.sin(T * tSec / 173 + p(2));
  const kn = 9 + 2.5 * Math.sin(T * tSec / 900 + p(3)) + 1.0 * Math.sin(T * tSec / 260 + p(4));
  return { from: ((from % 360) + 360) % 360, kn: Math.round(kn * 10) / 10 };
}

/** Громкость собеседника по расстоянию между лодками, 0..1. */
export function voiceGain(d) {
  if (!(d > LIMITS.hearNear)) return 1;
  if (d >= LIMITS.hearFar) return 0;
  const k = LIMITS.hearNear / d, edge = Math.min(1, (LIMITS.hearFar - d) / 40);
  return Math.max(0, Math.min(1, k)) ** 0.8 * edge;
}

/** Место на воде для вошедшего: сетка у стартовой линии, чтобы лодки не появлялись одна в другой. */
export function spawnPoint(slot) {
  // лодки стартуют курсом на восток, вдоль оси x: ставим их борт о борт через 6 м, а не в затылок друг другу
  const col = slot % 6, row = Math.floor(slot / 6);
  return { x: -6 - row * 9 - (col % 2) * 3, z: 24 + (col % 2 ? 1 : -1) * Math.ceil(col / 2) * 6 };
}
