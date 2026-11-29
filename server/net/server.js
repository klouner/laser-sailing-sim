// Сервер общей акватории «Лазер 3D». Слушает только 127.0.0.1: наружу его выставляет nginx (см. README.md).
// Настройки берутся из переменных окружения:
//   NET_PORT         порт, по умолчанию 8788
//   NET_HOST         адрес, по умолчанию 127.0.0.1
//   NET_ORIGINS      разрешённые источники страниц через запятую, по умолчанию https://klouner.github.io
//   NET_DEV=1        дополнительно разрешить страницы с localhost (разработка и проверки)
//   NET_MAX_PER_IP   подключений с одного адреса, по умолчанию 40
//   NET_TRUST_PROXY=1 верить заголовку X-Real-IP от любого соседа: для контейнера, чей порт виден только nginx
//   NET_STUN         адрес своего STUN, например stun:sh38.ru:3478
//   NET_TURN         адрес своего TURN, например turn:sh38.ru:3478
//   NET_TURN_SECRET  общий секрет coturn (static-auth-secret). В репозиторий не класть.
// Журнал: только запуск и остановка. Адреса посетителей не пишутся и не хранятся.
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { createHub } from './core.js';
import { LIMITS } from './protocol.js';

/** Временные учётные данные TURN по схеме coturn use-auth-secret: живут сутки, секрет страница не видит. */
export function iceServers(env = process.env, nowSec = Math.floor(Date.now() / 1000)) {
  const list = [];
  if (env.NET_STUN) list.push({ urls: env.NET_STUN.split(',').map((s) => s.trim()).filter(Boolean) });
  if (env.NET_TURN && env.NET_TURN_SECRET) {
    const username = String(nowSec + 24 * 3600);
    const credential = crypto.createHmac('sha1', env.NET_TURN_SECRET).update(username).digest('base64');
    list.push({ urls: env.NET_TURN.split(',').map((s) => s.trim()).filter(Boolean), username, credential });
  }
  return list;
}

export function originAllowed(origin, allowed, dev) {
  if (typeof origin !== 'string' || !origin) return false;
  if (allowed.includes(origin)) return true;
  return !!dev && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
}

export function startServer(opts = {}) {
  const env = opts.env || process.env;
  const port = opts.port ?? +(env.NET_PORT || 8788), host = opts.host || env.NET_HOST || '127.0.0.1';
  const allowed = (opts.origins || env.NET_ORIGINS || 'https://klouner.github.io').split(',').map((s) => s.trim()).filter(Boolean);
  const dev = opts.dev ?? env.NET_DEV === '1';
  const trustProxy = opts.trustProxy ?? env.NET_TRUST_PROXY === '1';
  const hub = createHub({ maxPerIp: +(env.NET_MAX_PER_IP || 40), ice: () => iceServers(env), ...(opts.hub || {}) });

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && /\/health$/.test((req.url || '').split('?')[0])) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(hub.stats())); return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found');
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.sigMax + 512, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    if (!originAllowed(req.headers.origin, allowed, dev)) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      // за nginx настоящий адрес приходит в X-Real-IP; заголовку верим, только если соединение пришло с этой же машины
      // в контейнере nginx виден не как 127.0.0.1, а как шлюз моста: NET_TRUST_PROXY=1 включают, только когда порт открыт одному nginx
      const peer = req.socket.remoteAddress || '', local = trustProxy || /^(127\.|::1$|::ffff:127\.)/.test(peer);
      const ip = (local && typeof req.headers['x-real-ip'] === 'string' && req.headers['x-real-ip']) || peer;
      const h = hub.connect({ send: (s) => { if (ws.readyState === 1 && ws.bufferedAmount < 262144) ws.send(s); }, close: (code, reason) => { try { ws.close(code, reason); } catch (e) { ws.terminate(); } } }, { ip });
      if (!h) return;
      ws.on('message', (data, isBinary) => { if (isBinary) { ws.close(1003, 'text only'); return; } h.message(data.toString('utf8')); });
      ws.on('close', h.close); ws.on('error', h.close);
    });
  });
  const timer = setInterval(() => hub.tick(), hub.options.tickMs);
  const ready = new Promise((resolve) => server.listen(port, host, () => resolve(server.address().port)));
  const close = () => new Promise((resolve) => { clearInterval(timer); hub.close(); for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(() => resolve()); });
  return { server, hub, ready, close, allowed, dev };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = startServer();
  s.ready.then((port) => console.log(`laser-net: порт ${port}, источники ${s.allowed.join(', ')}${s.dev ? ' и localhost' : ''}`));
  const stop = () => { console.log('laser-net: остановка'); s.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
