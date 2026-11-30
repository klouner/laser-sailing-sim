// Общая акватория: протокол, сервер в памяти (ядро без сети), клиент и сглаживание чужих лодок.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as P from '../src/net/protocol.js';
import { NetClient, type Hooks, type Socketish } from '../src/net/client';
import { sample, hullGap, I, type Snap } from '../src/net/interp';
import { netAddress } from '../src/app/config.js';
// @ts-ignore: серверный код лежит вне проекта версии 3 и написан на чистом JS
import { createHub } from '../../server/net/core.js';

const root = join(import.meta.dirname, '..', '..');
const boat = (o: object = {}) => ({ x: -6, z: 24, heading: 90, heel: 5, boom: 30, rudder: -2, crewY: 0.3, hike: 0.2, vf: 2.5, sheetNow: 30, board: 1, side: 1, sailSide: 1, capsized: 0, righting: 0, capsizeSide: 1, ...o });

// соединение в памяти: то, что сервер отправил, складывается в список
function fake(hub: any, ip = '10.0.0.1') {
  const box: any = { got: [] as any[], closed: null as null | number };
  box.h = hub.connect({ send: (s: string) => box.got.push(JSON.parse(s)), close: (code: number) => { if (box.closed === null) box.closed = code; } }, { ip });
  box.say = (m: unknown) => box.h.message(typeof m === 'string' ? m : JSON.stringify(m));
  box.find = (t: string) => box.got.find((m: any) => m.t === t);
  box.hello = (o: object = {}) => { box.say({ t: 'hello', v: P.PROTO, ...o }); return box.find('welcome'); };
  return box;
}
function mkHub(o: object = {}) { const clock = { t: 1_000_000 }; const hub = createHub({ now: () => clock.t, ...o }); return { hub, clock }; }

describe('протокол', () => {
  it('копии файла протокола у сервера и у страницы совпадают', () => {
    expect(readFileSync(join(root, 'v3/src/net/protocol.js'), 'utf8')).toBe(readFileSync(join(root, 'server/net/protocol.js'), 'utf8'));
  });
  it('состояние лодки упаковывается, проверяется и читается обратно', () => {
    const a = P.packState(boat({ heading: 725.26, capsized: 2 }), { talking: true });
    expect(a[0]).toBe('s'); expect(a.length).toBe(1 + P.NF); expect(P.checkState(a, 1)).toBe(true);
    const s: any = P.unpackState(a, 1);
    expect(s.heading).toBeCloseTo(5.3, 5); expect(s.x).toBe(-6); expect(s.sheet).toBe(30);
    expect(s.flags & P.FLAG.talking).toBeTruthy(); expect(s.flags & P.FLAG.capsized).toBeTruthy(); expect(s.flags & P.FLAG.side).toBeTruthy(); expect(s.flags & P.FLAG.righting).toBeFalsy();
    expect(JSON.stringify(a).length).toBeLessThan(140);
  });
  it('неверные числа не проходят', () => {
    const ok = P.packState(boat()).slice(1) as number[];
    expect(P.checkState(ok)).toBe(true);
    expect(P.checkState([...ok, 1])).toBe(false); expect(P.checkState(ok.slice(1))).toBe(false);
    for (const badV of [NaN, Infinity, 1e9, '5', null]) { const b: any[] = [...ok]; b[0] = badV; expect(P.checkState(b)).toBe(false); }
    expect(P.packState(boat({ x: NaN, vf: 1e6 })).slice(1).every(Number.isFinite)).toBe(true);     // упаковка сама приводит числа к границам
  });
  it('имя чистится от разметки и обрезается, номер только из цифр', () => {
    expect(P.cleanName('  <img src=x onerror=1>Вася  ')).toBe('img src=x onerro');
    expect(P.cleanName('Оля\u0000\u202e\n&"\'`<>')).toBe('Оля');
    expect(Array.from(P.cleanName('я'.repeat(40))).length).toBe(16);
    expect(P.cleanName(5 as any)).toBe('');
    expect(P.cleanNum('214538')).toBe('214538'); expect(P.cleanNum('12a')).toBeNull(); expect(P.cleanNum('1234567')).toBeNull(); expect(P.cleanNum(undefined)).toBeNull();
    expect(P.randomNum(() => 0.5)).toMatch(/^2\d{5}$/);
    expect(P.cleanRoom('Школа-7 <b>')).toBe('-7b'); expect(P.cleanRoom('Sila-Vetra_1!')).toBe('sila-vetra1');
  });
  it('ветер у всех одинаковый: зависит только от зерна и времени, гуляет в разумных пределах', () => {
    expect(P.windAt(42, 100)).toEqual(P.windAt(42, 100));
    expect(P.windAt(42, 100)).not.toEqual(P.windAt(43, 100));
    for (let t = 0; t < 7200; t += 37) { const w = P.windAt(7, t), off = ((w.from + 180) % 360) - 180; expect(Math.abs(off)).toBeLessThanOrEqual(14.01); expect(w.kn).toBeGreaterThanOrEqual(5.5); expect(w.kn).toBeLessThanOrEqual(12.5); }
    // за секунду ветер почти не меняется: лодку не дёргает
    for (let t = 0; t < 600; t += 13) expect(Math.abs(P.windAt(7, t + 1).kn - P.windAt(7, t).kn)).toBeLessThan(0.11);
  });
  it('громкость падает с расстоянием, места на старте не совпадают', () => {
    expect(P.voiceGain(0)).toBe(1); expect(P.voiceGain(P.LIMITS.hearNear)).toBe(1); expect(P.voiceGain(P.LIMITS.hearFar)).toBe(0); expect(P.voiceGain(5000)).toBe(0);
    let prev = 1; for (let d = 16; d < 220; d += 4) { const g = P.voiceGain(d); expect(g).toBeLessThanOrEqual(prev); prev = g; }
    const pts = Array.from({ length: P.LIMITS.room }, (_, i) => P.spawnPoint(i));
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z)).toBeGreaterThan(5);
  });
});

describe('куда подключается страница', () => {
  const site = 'klouner.github.io';
  it('пока сервис не включён для всех, страница к нему не обращается', () => {
    expect(netAddress('', site, false, false)).toBeNull();
    expect(netAddress('?net=1', site, false, false)).toBe('wss://sh38.ru/laser-net');
    expect(netAddress('', site, false, true)).toBe('wss://sh38.ru/laser-net');
    expect(netAddress('?net=0', site, false, true)).toBeNull();
  });
  it('проверки и разработка не ходят на боевой сервис', () => {
    expect(netAddress('?utm_source=selftest', site, false, true)).toBeNull();
    expect(netAddress('?utm_source=selftest&net=1', site, false, true)).toBeNull();
    expect(netAddress('', site, true, true)).toBeNull();
    expect(netAddress('?net=1', 'localhost', false, true)).toBeNull();
    expect(netAddress('', '127.0.0.1', false, true)).toBeNull();
  });
  it('свой сервер задаётся только адресом на этой же машине', () => {
    expect(netAddress('?nointro&net=ws%3A%2F%2Flocalhost%3A8791', 'localhost', true, false)).toBe('ws://localhost:8791');
    expect(netAddress('?net=ws://127.0.0.1:9/x', site, false, false)).toBe('ws://127.0.0.1:9/x');
    expect(netAddress('?net=wss://evil.example/x', site, false, true)).toBe('wss://sh38.ru/laser-net');
    expect(netAddress('?net=ws://localhost.evil.example', site, false, false)).toBeNull();
    expect(netAddress('?net=%E0%A4%A', site, false, false)).toBeNull();
  });
});

describe('сервер в памяти', () => {
  it('двое входят: видят друг друга, одинаковый номер заменяется, имя чистится', () => {
    const { hub } = mkHub();
    const a = fake(hub), b = fake(hub, '10.0.0.2');
    const wa = a.hello({ num: '211111', name: 'Аня' }), wb = b.hello({ num: '211111', name: '<i>Боря' });
    expect(wa.num).toBe('211111'); expect(wb.num).not.toBe('211111'); expect(wb.num).toMatch(/^\d{6}$/);
    expect(wa.peers).toEqual([]); expect(wb.peers).toEqual([{ id: wa.id, num: '211111', name: 'Аня', voice: false, sail: 0 }]);
    expect(wb.name).toBe('i Боря'); expect(wa.slot).toBe(0); expect(wb.slot).toBe(1); expect(wa.seed).toBe(wb.seed);
    expect(a.find('join')).toMatchObject({ id: wb.id, num: wb.num, name: 'i Боря' });
    expect(hub.stats()).toEqual({ ok: true, rooms: 1, boats: 2, conns: 2 });
  });
  it('сводка состояний приходит остальным и не приходит обратно отправителю', () => {
    const { hub, clock } = mkHub();
    const a = fake(hub), b = fake(hub), c = fake(hub);
    const wa = a.hello(), wb = b.hello(); c.hello();
    a.say(P.packState(boat({ x: 10 }))); clock.t += 30; b.say(P.packState(boat({ x: 20 })));
    clock.t += 20; hub.tick();
    const sa = a.got.find(Array.isArray), sb = b.got.find(Array.isArray), sc = c.got.find(Array.isArray);
    expect(sa[0]).toBe('S'); expect(sa.length).toBe(3); expect(sa[2][0]).toBe(wb.id); expect(sa[2][2]).toBe(20);
    expect(sb[2][0]).toBe(wa.id); expect(sb[2][1]).toBe(1_000_000); expect(sb[2].length).toBe(2 + P.NF);
    expect(sc.length).toBe(4);
    // без новых состояний сводка не рассылается
    const n = c.got.length; clock.t += 100; hub.tick(); expect(c.got.length).toBe(n);
  });
  it('выход сообщается остальным, пустая акватория исчезает', () => {
    const { hub } = mkHub();
    const a = fake(hub), b = fake(hub); const wa = a.hello(); b.hello();
    a.h.close();
    expect(b.find('leave')).toEqual({ t: 'leave', id: wa.id });
    b.h.close(); expect(hub.stats()).toEqual({ ok: true, rooms: 0, boats: 0, conns: 0 });
  });
  it('в акватории не больше 24 лодок: двадцать пятая попадает в новую; закрытая акватория отдельная', () => {
    const { hub } = mkHub({ maxPerIp: 100 });
    const all = Array.from({ length: 25 }, () => fake(hub)); const w = all.map((c) => c.hello());
    expect(w[23].peers.length).toBe(23); expect(w[24].peers.length).toBe(0);
    expect(new Set(w.slice(0, 24).map((x) => x.slot)).size).toBe(24);
    const p = fake(hub), q = fake(hub); expect(p.hello({ room: 'Klass-1' }).peers.length).toBe(0); expect(q.hello({ room: 'klass-1' }).peers.length).toBe(1);
    expect(hub.stats().rooms).toBe(3);
    // место ушедшего занимает следующий вошедший
    all[3].h.close(); const n = fake(hub); expect(n.hello().slot).toBe(w[3].slot);
  });
  it('с одного адреса не больше разрешённого числа подключений', () => {
    const { hub } = mkHub({ maxPerIp: 2 });
    const a = fake(hub, '1.1.1.1'), b = fake(hub, '1.1.1.1'), c = fake(hub, '1.1.1.1'), d = fake(hub, '2.2.2.2');
    expect(a.h && b.h && d.h).toBeTruthy(); expect(c.h).toBeNull(); expect(c.closed).toBe(1013);
    a.h.close(); expect(fake(hub, '1.1.1.1').h).toBeTruthy();
  });
  it('мусор и чужая версия: соединение закрывается', () => {
    const { hub } = mkHub();
    const a = fake(hub); a.hello();
    for (let i = 0; i < 25; i++) a.say('{не json');
    expect(a.closed).toBe(1008);
    const b = fake(hub); b.say({ t: 'hello', v: 999 }); expect(b.closed).toBe(4002); expect(b.find('bye')).toBeTruthy();
    const c = fake(hub); c.hello();
    const bad = P.packState(boat()); bad[1] = 1e9; for (let i = 0; i < 25; i++) c.say(bad);
    expect(c.closed).toBe(1008);
    const d = fake(hub); d.hello(); for (let i = 0; i < 25; i++) d.say(JSON.stringify(P.packState(boat())) + ' '.repeat(700)); expect(d.closed).toBe(1008);
    expect(hub.stats().conns).toBe(0);
  });
  it('слишком частые сообщения отбрасываются, поток закрывает соединение', () => {
    const { hub, clock } = mkHub();
    const a = fake(hub), b = fake(hub); a.hello(); b.hello();
    for (let i = 0; i < 120; i++) a.say({ t: 'ping', c: i });
    expect(a.got.filter((m: any) => m.t === 'pong').length).toBeLessThanOrEqual(80);
    expect(a.closed).toBeNull();
    clock.t += 1000; a.say({ t: 'ping', c: 1 }); expect(a.got.filter((m: any) => m.t === 'pong').length).toBeGreaterThan(79);
    for (let i = 0; i < 400; i++) b.say({ t: 'ping', c: i });
    expect(b.closed).toBe(1008);
  });
  it('сигнализация голоса идёт только между включившими голос в одной акватории', () => {
    const { hub } = mkHub();
    const a = fake(hub), b = fake(hub), c = fake(hub);
    const wa = a.hello(), wb = b.hello(), wc = c.hello({ room: 'other' });
    a.say({ t: 'sig', to: wb.id, d: { k: 'hi' } }); expect(b.find('sig')).toBeUndefined();
    a.say({ t: 'voice', on: true }); expect(b.find('voice')).toEqual({ t: 'voice', id: wa.id, on: true });
    a.say({ t: 'sig', to: wb.id, d: { k: 'hi' } }); expect(b.find('sig')).toBeUndefined();
    b.say({ t: 'voice', on: true });
    a.say({ t: 'sig', to: wb.id, d: { k: 'offer', sdp: 'v=0' + 'x'.repeat(5000) } }); expect(b.find('sig')).toMatchObject({ from: wa.id, d: { k: 'offer' } });
    c.say({ t: 'voice', on: true }); a.say({ t: 'sig', to: wc.id, d: { k: 'hi' } }); expect(c.find('sig')).toBeUndefined();
    a.say({ t: 'sig', to: wa.id, d: { k: 'hi' } }); expect(a.find('sig')).toBeUndefined();
    // вошедший позже узнаёт, у кого голос включён
    const d = fake(hub); expect(d.hello().peers.find((p: any) => p.id === wa.id).voice).toBe(true);
  });
  it('молчащее соединение и соединение без приветствия закрываются; имя можно сменить', () => {
    const { hub, clock } = mkHub();
    const a = fake(hub), b = fake(hub), c = fake(hub); a.hello({ name: 'Аня' }); b.hello();
    clock.t += 7000; hub.tick(); expect(c.closed).toBe(1001); expect(a.closed).toBeNull();
    a.say({ t: 'name', name: 'Анна <b>' }); expect(b.find('who')).toMatchObject({ name: 'Анна b' });
    clock.t += 20000; b.say({ t: 'ping', c: 1 }); clock.t += 10000; hub.tick();
    expect(a.closed).toBe(1001); expect(b.closed).toBeNull(); expect(b.find('leave')).toBeTruthy();
  });
  it('цвет паруса: приходит с приветствием, виден вошедшим позже, меняется на ходу; мусор становится белым', () => {
    const { hub, clock } = mkHub(); const a = fake(hub), b = fake(hub);
    const wa = a.hello({ num: '1', sail: 3 });
    expect(wa.sail).toBe(3); expect(wa.ext).toBe(1);
    const wb = b.hello({ num: '2', sail: 'бордовый' });
    expect(wb.sail).toBe(0); expect(wb.peers[0].sail).toBe(3); expect(a.find('join').sail).toBe(0);
    clock.t += 2000; b.say({ t: 'look', sail: 7 });
    expect(a.got.filter((m: any) => m.t === 'look')).toEqual([{ t: 'look', id: wb.id, sail: 7 }]);
    b.say({ t: 'look', sail: 5 });                                   // чаще раза в секунду не меняется
    clock.t += 2000; b.say({ t: 'look', sail: 99 });                 // вне палитры: белый
    expect(a.got.filter((m: any) => m.t === 'look').map((m: any) => m.sail)).toEqual([7, 0]);
    const c = fake(hub); expect(c.hello({ num: '3' }).peers.map((p: any) => p.sail)).toEqual([3, 0]);
    expect(b.closed).toBeNull();
  });
  it('найденное место сообщается остальным, не чаще раза в полторы секунды', () => {
    const { hub, clock } = mkHub(); const a = fake(hub), b = fake(hub);
    const wa = a.hello({ num: '1' }); b.hello({ num: '2' });
    clock.t += 3000; a.say({ t: 'found', i: 4 }); a.say({ t: 'found', i: 5 }); a.say({ t: 'found', i: 'маяк' }); a.say({ t: 'found', i: 99 });
    expect(b.got.filter((m: any) => m.t === 'found')).toEqual([{ t: 'found', id: wa.id, i: 4 }]);
    expect(a.got.some((m: any) => m.t === 'found')).toBe(false);
  });
  it('сервер не хранит адреса после закрытия соединения', () => {
    const { hub } = mkHub();
    const a = fake(hub, '9.9.9.9'); a.hello(); a.h.close();
    expect(JSON.stringify([...hub.rooms.values()])).not.toContain('9.9.9.9'); expect(hub.stats().conns).toBe(0);
  });
});

describe('клиент', () => {
  // пара «сокет страницы — соединение сервера» в памяти
  function wire(hub: any) {
    const made: any[] = [];
    const mk = (_url: string): Socketish => {
      const ws: any = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, sent: 0 };
      const h = hub ? hub.connect({ send: (s: string) => queueMicrotask(() => ws.onmessage && ws.onmessage({ data: s })), close: () => { if (ws.readyState !== 3) { ws.readyState = 3; ws.onclose && ws.onclose(); } } }, { ip: 'x' }) : null;
      ws.send = (s: string) => { ws.sent++; h && h.message(s); };
      ws.close = () => { if (ws.readyState === 3) return; ws.readyState = 3; h && h.close(); };
      ws.kill = () => { ws.readyState = 3; h && h.close(); ws.onclose && ws.onclose(); };
      queueMicrotask(() => { if (!h) { ws.readyState = 3; ws.onerror && ws.onerror(); return; } ws.readyState = 1; ws.onopen && ws.onopen(); });
      made.push(ws); return ws;
    };
    return { mk, made };
  }
  const hooks = (log: any[]): Hooks => ({
    welcome: (w) => log.push(['welcome', w]), join: (p) => log.push(['join', p]), leave: (id) => log.push(['leave', id]), who: (p) => log.push(['who', p]),
    voice: (id, on) => log.push(['voice', id, on]), sig: (from, d) => log.push(['sig', from, d]), state: (id, ts, a, from) => log.push(['state', id, ts, a[from]]), down: () => log.push(['down']),
    look: (id, sail) => log.push(['look', id, sail]), found: (id, i) => log.push(['found', id, i]),
  });
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

  it('входит, получает чужие состояния, после обрыва подключается снова', async () => {
    vi.useFakeTimers();
    try {
      const { hub } = mkHub({ now: () => Date.now() });
      const wa = wire(hub), wb = wire(hub), la: any[] = [], lb: any[] = [];
      const a = new NetClient('ws://x', hooks(la), wa.mk), b = new NetClient('ws://x', hooks(lb), wb.mk);
      a.open({ num: '200001', name: 'А' }); await flush();
      expect(a.status).toBe('online'); expect(la[0][0]).toBe('welcome'); expect(la[0][1].num).toBe('200001');
      b.open({ num: '200002', name: 'Б' }); await flush();
      expect(lb[0][1].peers.length).toBe(1); expect(la.find((e) => e[0] === 'join')[1].num).toBe('200002');
      a.send(P.packState(boat({ x: 33 }))); hub.tick(); await flush();
      expect(lb.find((e) => e[0] === 'state')).toEqual(['state', a.id, expect.any(Number), 33]);
      expect(Number.isFinite(a.serverNow())).toBe(true);
      // обрыв: клиент сообщает об этом и через паузу входит заново
      wa.made[0].kill(); await flush();
      expect(a.status).toBe('off'); expect(la.some((e) => e[0] === 'down')).toBe(true); expect(lb.some((e) => e[0] === 'leave')).toBe(true);
      await vi.advanceTimersByTimeAsync(3000); await flush();
      expect(a.status).toBe('online'); expect(wa.made.length).toBe(2);
      // закрытие по своей воле: повторов нет
      a.close(); await vi.advanceTimersByTimeAsync(120000); expect(wa.made.length).toBe(2); expect(a.status).toBe('off');
      b.close();
    } finally { vi.useRealTimers(); }
  });
  it('сервер недоступен: тихо пробует всё реже и не падает', async () => {
    vi.useFakeTimers();
    try {
      const w = wire(null), log: any[] = [];
      const c = new NetClient('ws://x', hooks(log), w.mk);
      c.open({ num: '1', name: '' }); await flush();
      expect(c.status).toBe('off'); expect(log).toEqual([]);
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(w.made.length).toBeGreaterThan(5); expect(w.made.length).toBeLessThan(20); expect(log).toEqual([]);
      c.send(P.packState(boat()));                       // отправка без связи ничего не делает
      c.close();
    } finally { vi.useRealTimers(); }
  });
});

describe('сглаживание чужих лодок', () => {
  const snap = (ts: number, o: object): Snap => ({ ts, v: Float64Array.from(P.packState(boat(o)).slice(1) as number[]) });
  it('между снимками положение и углы меняются плавно, курс идёт короткой дорогой через север', () => {
    const snaps = [snap(1000, { x: 0, z: 0, heading: 350, heel: 0 }), snap(1100, { x: 2, z: -4, heading: 10, heel: 10 })], out = new Float64Array(P.NF);
    expect(sample(snaps, 1050, out)).toBe(true);
    expect(out[I.x]).toBeCloseTo(1); expect(out[I.z]).toBeCloseTo(-2); expect(out[I.heel]).toBeCloseTo(5); expect(out[I.heading]).toBeCloseTo(0, 5);
    sample(snaps, 900, out); expect(out[I.x]).toBe(0);
    expect(sample([], 1, out)).toBe(false);
  });
  it('без свежих данных лодка недолго продолжает идти своим курсом, потом стоит', () => {
    const snaps = [snap(1000, { x: 0, z: 0, heading: 90, vf: 4 }), snap(1100, { x: 0.4, z: 0, heading: 90, vf: 4 })], out = new Float64Array(P.NF);
    sample(snaps, 1200, out); expect(out[I.x]).toBeCloseTo(0.8, 2); expect(out[I.z]).toBeCloseTo(0, 5);
    sample(snaps, 9000, out); expect(out[I.x]).toBeCloseTo(0.4 + 4 * 0.35, 2);
  });
  it('сброс лодки в другое место не протягивает её через акваторию', () => {
    const snaps = [snap(1000, { x: 0, z: 0 }), snap(1100, { x: 80, z: 0 })], out = new Float64Array(P.NF);
    sample(snaps, 1040, out); expect(out[I.x]).toBe(0); sample(snaps, 1060, out); expect(out[I.x]).toBe(80);
  });
  it('расстояние между корпусами: борт о борт и нос в борт', () => {
    expect(hullGap({ x: 0, z: 0, heading: 0 }, { x: 1, z: 0, heading: 0 }).d).toBeCloseTo(1);
    const g = hullGap({ x: 0, z: 0, heading: 0 }, { x: 2.2, z: 0, heading: 90 });
    expect(g.d).toBeCloseTo(0.5); expect(g.nx).toBeCloseTo(-1);
    expect(hullGap({ x: 0, z: 0, heading: 0 }, { x: 0, z: 10, heading: 0 }).d).toBeCloseTo(10 - 3.4);
  });
});
