// Проверка сервера через настоящий WebSocket: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer, iceServers, originAllowed } from './server.js';
import { packState, PROTO } from './protocol.js';

const open = (port, origin = 'https://klouner.github.io') => new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/`, { origin }), box = { ws, got: [] };
  ws.on('message', (d) => box.got.push(JSON.parse(d.toString())));
  ws.on('open', () => resolve(box)); ws.on('error', reject); ws.on('unexpected-response', (_q, res) => reject(new Error('HTTP ' + res.statusCode)));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 2000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await wait(10); } throw new Error('не дождались'); };
const boat = (x) => ({ x, z: 24, heading: 90, heel: 5, boom: 30, rudder: 0, crewY: 0.3, hike: 0, vf: 2, sheetNow: 30, board: 1, side: 1, sailSide: 1 });

test('чужой источник не пускается, свой пускается', async () => {
  const s = startServer({ port: 0, env: {} }); const port = await s.ready;
  await assert.rejects(open(port, 'https://example.org'), /403/);
  await assert.rejects(open(port, 'http://localhost:5173'), /403/);
  const a = await open(port); a.ws.close();
  await s.close();
});

test('двое видят друг друга, состояние и сигнализация доходят, выход сообщается', async () => {
  const s = startServer({ port: 0, dev: true, env: {} }); const port = await s.ready;
  const a = await open(port, 'http://localhost:5173'), b = await open(port);
  a.ws.send(JSON.stringify({ t: 'hello', v: PROTO, num: '211111', name: 'Аня' }));
  const wa = await until(() => a.got.find((m) => m.t === 'welcome'));
  b.ws.send(JSON.stringify({ t: 'hello', v: PROTO, num: '211111', name: '<b>Боря</b>' }));
  const wb = await until(() => b.got.find((m) => m.t === 'welcome'));
  assert.equal(wa.num, '211111'); assert.notEqual(wb.num, '211111', 'одинаковый номер заменяется');
  assert.equal(wb.peers.length, 1); assert.equal(wb.peers[0].name, 'Аня'); assert.equal(wb.name, 'b Боря /b');
  await until(() => a.got.find((m) => m.t === 'join' && m.id === wb.id));
  a.ws.send(JSON.stringify(packState(boat(-6))));
  const batch = await until(() => b.got.find((m) => Array.isArray(m) && m[0] === 'S'));
  assert.equal(batch[2][0], wa.id); assert.equal(batch[2][2], -6);
  assert.ok(!a.got.some((m) => Array.isArray(m)), 'своё состояние назад не приходит');
  // сигнализация идёт только между теми, кто включил голос
  a.ws.send(JSON.stringify({ t: 'sig', to: wb.id, d: { k: 1 } })); await wait(150);
  assert.ok(!b.got.some((m) => m.t === 'sig'));
  a.ws.send(JSON.stringify({ t: 'voice', on: true })); b.ws.send(JSON.stringify({ t: 'voice', on: true }));
  await until(() => a.got.find((m) => m.t === 'voice' && m.id === wb.id));
  a.ws.send(JSON.stringify({ t: 'sig', to: wb.id, d: { k: 2 } }));
  const sig = await until(() => b.got.find((m) => m.t === 'sig'));
  assert.deepEqual(sig, { t: 'sig', from: wa.id, d: { k: 2 } });
  b.ws.close();
  await until(() => a.got.find((m) => m.t === 'leave' && m.id === wb.id));
  const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  assert.deepEqual(health, { ok: true, rooms: 1, boats: 1, conns: 1 });
  a.ws.close(); await s.close();
});

test('учётные данные TURN временные и считаются из секрета', () => {
  assert.deepEqual(iceServers({}), []);
  const l = iceServers({ NET_STUN: 'stun:example.test:3478', NET_TURN: 'turn:example.test:3478', NET_TURN_SECRET: 'x' }, 1000);
  assert.equal(l.length, 2); assert.equal(l[1].username, String(1000 + 86400)); assert.equal(typeof l[1].credential, 'string');
  assert.ok(originAllowed('http://localhost:5173', [], true)); assert.ok(!originAllowed('http://localhost.evil.test', [], true)); assert.ok(!originAllowed(undefined, [], true));
});
