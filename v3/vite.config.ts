import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';

// Номер сборки для подписи в настройках: дата и короткий номер коммита. На GitHub номер берётся из GITHUB_SHA.
function buildLabel(): string {
  const date = new Date().toISOString().slice(0, 10);
  let rev = (process.env.GITHUB_SHA || '').slice(0, 7);
  if (!rev) { try { rev = execSync('git rev-parse --short HEAD', { cwd: import.meta.dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { rev = ''; } }
  return rev ? `${date} · ${rev}` : date;
}

// Относительный базовый путь: сборка открывается из любой папки сайта. Три страницы: игра, просмотр лодки и проверка поз матроса.
export default defineConfig(({ command }) => ({
  base: './',
  define: { __BUILD__: JSON.stringify(command === 'build' ? buildLabel() : 'разработка') },
  build: { target: 'es2022', chunkSizeWarningLimit: 3000, rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), model: resolve(import.meta.dirname, 'model.html'), sailor: resolve(import.meta.dirname, 'sailor.html') } } },
}));
