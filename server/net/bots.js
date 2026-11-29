// Лодки-боты для проверки общей акватории на своей машине: ходят кругами у стартовой линии.
//   node bots.js [сколько=6] [адрес=ws://localhost:8791]
// Только для разработки: источник страницы подставляется как localhost, боевой сервис таких не пускает.
import WebSocket from 'ws';
import { packState, PROTO } from './protocol.js';

const n = +(process.argv[2] || 6), url = process.argv[3] || 'ws://localhost:8791';
const NAMES = ['Аня', 'Боря', 'Вера', 'Гриша', 'Даша', 'Егор', 'Женя', 'Зоя', 'Илья', 'Катя', 'Лёва', 'Маша'];
for (let i = 0; i < n; i++) {
  const ws = new WebSocket(url, { origin: 'http://localhost:5173' });
  const R = 14 + (i % 5) * 9 + Math.floor(i / 5) * 40, w = (i % 2 ? 1 : -1) * 2.6 / R, ph = i * 1.3, cx = -6 + (i % 3 - 1) * 10, cz = 0;
  let timer = null; const t0 = Date.now();
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: PROTO, num: String(210000 + i * 137), name: NAMES[i % NAMES.length], room: process.argv[4] })));
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.t !== 'welcome') return;
    console.log(`бот ${i + 1}: на воде, номер ${m.num}`);
    timer = setInterval(() => {
      const t = (Date.now() - t0) / 1000, a = ph + w * t, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
      const heading = ((Math.atan2(-Math.sin(a) * w, -Math.cos(a) * w) * 180 / Math.PI) + 360) % 360;      // по касательной к кругу
      const rel = ((heading + 540) % 360) - 180, side = rel > 0 ? -1 : 1, boom = -side * Math.min(85, 15 + Math.abs(Math.abs(rel) - 40) * 0.6);
      ws.send(JSON.stringify(packState({ x, z, heading, heel: -side * 8, boom, rudder: w > 0 ? 4 : -4, crewY: side * 0.45, hike: 0.2, vf: 2.6, sheetNow: Math.abs(boom), board: 1, side, sailSide: side, time: t }, { t: t * 1000 })));
    }, 100);
  });
  ws.on('close', () => { clearInterval(timer); console.log(`бот ${i + 1}: соединение закрыто`); });
  ws.on('error', (e) => console.log(`бот ${i + 1}: ${e.message}`));
}
