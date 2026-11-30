// Загрузка моделей: каждый файл скачивается один раз, по возможности сжатой копией, и в нужном порядке.
// На телефоне с медленной сетью загрузку определяет вес моделей, а не процессор. Поэтому:
//  - у каждой модели есть копия .glb.gz (tools/compress-models.mjs), браузер разворачивает её сам, без потерь;
//  - лодка ученика идёт первой и одна; всё остальное (матросы, соперники, катер, знаки) ждёт первого кадра
//    и качается по очереди, чтобы не отнимать у неё канал.
const BASE = `${import.meta.env.BASE_URL}models/`;
const cache = new Map<string, Promise<Uint8Array>>();
const CAN_UNZIP = typeof DecompressionStream === 'function' && typeof Blob === 'function' && typeof Response === 'function';

async function get(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
async function load(name: string): Promise<Uint8Array> {
  if (CAN_UNZIP) {
    try {
      const b = await get(BASE + name + '.gz');
      // сервер мог развернуть файл сам (Content-Encoding): тогда это уже готовая модель
      if (b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46) return b;
      if (b[0] === 0x1f && b[1] === 0x8b) return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    } catch (e) { /* сжатой копии нет или браузер не справился: берём обычный файл */ }
  }
  return get(BASE + name);
}

// ---- очередь фоновых загрузок ----
let held = false, open: (() => void) | null = null, gate: Promise<void> = Promise.resolve();
const slots: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()];       // не больше двух файлов сразу
let turn = 0;
/** Игра зовёт это при запуске: фоновые модели не начнут качаться, пока не показан первый кадр. */
export function holdBackground(): void { if (held) return; held = true; gate = new Promise<void>((r) => { open = r; }); }
/** Первый кадр показан: можно догружать остальное. */
export function releaseBackground(): void { if (open) { open(); open = null; } held = false; }

/**
 * Байты модели по имени файла, например 'boat.glb'. Повторный вызов отдаёт тот же результат без новой загрузки.
 * background — модель не нужна для первого кадра: встаёт в очередь за лодкой ученика.
 */
export function modelBytes(name: string, background = false): Promise<Uint8Array> {
  let p = cache.get(name);
  if (!p) {
    if (background) { const i = turn++ % slots.length, prev = slots[i]; p = gate.then(() => prev).then(() => load(name)); slots[i] = p.catch(() => undefined); }
    else p = load(name);
    p.catch(() => cache.delete(name));           // не удалось: следующая попытка скачает заново
    cache.set(name, p);
  }
  return p;
}
/**
 * Самая поздняя загрузка: файл начинает качаться, когда показан первый кадр и докачались матрос, катер, знаки и лодки
 * соперников. Так грузятся модели мест акватории: до них сотни метров, а матрос нужен на лодке сразу.
 */
export function modelBytesLast(name: string): Promise<Uint8Array> {
  let p = cache.get(name);
  if (!p) {
    // после первого кадра остальные модели ещё только встают в очередь: даём им на это секунду с небольшим
    p = gate.then(() => breathe(1300)).then(() => Promise.all(slots)).then(() => breathe(200)).then(() => Promise.all(slots)).then(() => load(name));
    p.catch(() => cache.delete(name)); cache.set(name, p);
  }
  return p;
}
/** Уступить кадру: тяжёлый разбор моделей идёт кусками между кадрами, а не одной долгой задачей. */
export const breathe = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
