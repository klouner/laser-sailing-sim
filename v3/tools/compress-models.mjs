// Сжатые копии моделей для сайта: public/models/*.glb → *.glb.gz.
// GitHub Pages сжимает на лету только текст, а .glb отдаёт как есть: модели весят две трети всей загрузки.
// Сжатие без потерь: в браузере файл разворачивается в те же самые байты (DecompressionStream), геометрия не меняется.
// Запуск: npm run models:pack. Его же вызывают скрипты сборки моделей из Blender. Тест tests/models.test.ts следит,
// что сжатые копии не отстали от исходных.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync, gunzipSync, constants } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models');
let before = 0, after = 0;
for (const name of readdirSync(dir).filter((f) => f.endsWith('.glb')).sort()) {
  const src = readFileSync(join(dir, name)), out = join(dir, name + '.gz');
  before += src.length;
  // если сжатая копия уже соответствует исходнику, файл не трогаем: в репозитории не будет пустых изменений
  if (existsSync(out)) { const old = readFileSync(out); let same = false; try { same = gunzipSync(old).equals(src); } catch { same = false; } if (same) { after += old.length; console.log(name.padEnd(16), 'без изменений', (old.length / 1024).toFixed(0).padStart(6), 'КБ'); continue; } }
  const gz = gzipSync(src, { level: constants.Z_BEST_COMPRESSION, memLevel: 9 });
  writeFileSync(out, gz); after += gz.length;
  console.log(name.padEnd(16), (src.length / 1024).toFixed(0).padStart(6), 'КБ →', (gz.length / 1024).toFixed(0).padStart(6), 'КБ');
}
console.log('всего'.padEnd(16), (before / 1024).toFixed(0).padStart(6), 'КБ →', (after / 1024).toFixed(0).padStart(6), 'КБ');
