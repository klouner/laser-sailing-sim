import { defineConfig } from 'vite';
import { resolve } from 'node:path';
// Относительный базовый путь: сборка открывается из любой папки сайта. Три страницы: игра, просмотр лодки и проверка поз матроса.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 3000, rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), model: resolve(import.meta.dirname, 'model.html'), sailor: resolve(import.meta.dirname, 'sailor.html') } } },
});
