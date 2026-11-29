// ---------- Свой сервер: статистика посещений и общая таблица рекордов ----------
// Сервис на VDS, контракт описан в server/STATS_SERVER.md.
//   base   — адрес без слэша в конце
//   event  — POST: событие статистики
//   top    — GET ?ver=N: десять лучших результатов гонки
//   submit — POST: записать результат
//   ver    — версия физики лодки (у третьей версии тренажёра своя таблица, номера от 300): после изменения модели старые результаты несравнимы и в таблицу не попадают
// При разработке на своей машине сервер не используется: ничего не пишется, рекорды хранятся в браузере.
// Параметр ?api=1 в адресе включает сервер и там.
const LOCAL = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|)$/.test(location.hostname) && !/[?&]api=1/.test(location.search);
export const API = LOCAL ? null : { base: 'https://sh38.ru/laser-api', event: '/event', top: '/top', submit: '/submit', ver: 301 };

// ---------- Запасные варианты таблицы рекордов (используются, только если API = null) ----------
// Google Форма + Таблица: { action, nameEntry, timeEntry, csv }
export const GFORM = null;
// Публичный блоб jsonblob.com (https://jsonblob.com/api/jsonBlob/<id>) или сервер с путями /top и /submit
export const LEADERBOARD_URL = '';

// ---------- Общая акватория: чужие лодки и голосовая связь ----------
// Сервис на том же VDS, код и установка описаны в server/net/README.md.
//   NET_LIVE — включить общую акваторию для всех посетителей. Ставится в true после того, как сервис
//              установлен на VDS и отвечает; до этого страница к нему не обращается и работает одиночной.
//   ?net=1                   — попробовать боевой сервис, пока NET_LIVE = false (проверка после установки)
//   ?net=0                   — не подключаться
//   ?net=ws://localhost:8788 — свой сервер на машине разработчика
//   ?room=название           — закрытая акватория, например для группы учеников
// Проверки не должны выглядеть посетителями: с localhost, при utm_source=selftest и в браузере под управлением
// автоматики (navigator.webdriver) к боевому сервису страница не подключается никогда.
export const NET_LIVE = false;
const NET_URL = 'wss://sh38.ru/laser-net';
/** Куда подключаться: адрес сервиса или null. Отдельной функцией, чтобы правила проверялись тестом. */
export function netAddress(search, hostname, webdriver, live = NET_LIVE) {
  let p = (/[?&]net=([^&]+)/.exec(search) || [])[1] || '';
  try { p = decodeURIComponent(p); } catch (e) { p = ''; }
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[\w\-/]*)?$/.test(p)) return p;
  const selftest = /[?&]utm_source=selftest/.test(search) || webdriver === true || /^(localhost|127\.0\.0\.1|)$/.test(hostname);
  return selftest || p === '0' || !(live || p === '1') ? null : NET_URL;
}
const netUrl = typeof location !== 'undefined' ? netAddress(location.search, location.hostname, typeof navigator !== 'undefined' && navigator.webdriver) : null;
export const NET = netUrl ? { url: netUrl } : null;
