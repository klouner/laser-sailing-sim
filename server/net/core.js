// Ядро сервера общей акватории: комнаты, проверка сообщений, пересылка. От сети не зависит:
// соединение — любой объект с send(строка) и close(код, причина). Так ядро проверяется тестами в памяти,
// а server.js только подключает к нему WebSocket.
//
// Сервер ничего не хранит и не пишет в журнал: адрес посетителя нужен только как ключ счётчика
// одновременных подключений и забывается, когда соединение закрыто.
import { PROTO, LIMITS, NF, checkState, cleanName, cleanNum, cleanRoom, cleanSail, cleanPlace, randomNum } from './protocol.js';

const DEFAULTS = {
  roomSize: LIMITS.room,
  maxConns: 600,          // всего подключений
  maxPerIp: 40,           // с одного адреса: за одним адресом может сидеть целый класс
  helloMs: 6000,          // сколько ждать приветствия
  idleMs: 25000,          // молчащее соединение закрывается
  rate: 40, burst: 80,    // сообщений в секунду и запас
  sigRate: 30, sigBurst: 120,
  tickMs: 50,           // сводка состояний рассылается не реже, чем раз в 50 мс
  ice: () => [],          // список ICE-серверов для голоса: функция, чтобы выдавать временные учётные данные
  now: () => Date.now(),
  rand: Math.random,
};

export function createHub(options = {}) {
  const o = { ...DEFAULTS, ...options };
  const rooms = new Map();        // имя -> { name, pub, seed, t0, members: Map<id, client>, slots: [] }
  const perIp = new Map(), all = new Set();
  let conns = 0, nextId = 1, closed = false;

  const send = (c, obj) => { if (!c.dead) try { c.conn.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); } catch (e) { /* соединение уже закрыто */ } };
  const others = (c, obj) => { const s = JSON.stringify(obj); for (const m of c.room.members.values()) if (m !== c) send(m, s); };

  function pickRoom(code) {
    const mk = (name, pub) => { const r = { name, pub, seed: Math.floor(o.rand() * 1e9), t0: o.now(), members: new Map() }; rooms.set(name, r); return r; };
    if (code) {
      for (let i = 1; ; i++) { const name = `r:${code}${i > 1 ? '#' + i : ''}`, r = rooms.get(name) || mk(name, false); if (r.members.size < o.roomSize) return r; }
    }
    // общая акватория: туда, где уже больше всего народу, пока есть место
    let best = null;
    for (const r of rooms.values()) if (r.pub && r.members.size < o.roomSize && (!best || r.members.size > best.members.size)) best = r;
    if (best) return best;
    for (let i = 1; ; i++) if (!rooms.has(`pub-${i}`)) return mk(`pub-${i}`, true);
  }
  const takenNum = (room, num) => { for (const m of room.members.values()) if (m.num === num) return true; return false; };
  const freeSlot = (room) => { const used = new Set([...room.members.values()].map((m) => m.slot)); for (let i = 0; ; i++) if (!used.has(i)) return i; };

  function drop(c, code = 1000, reason = '') {
    if (c.dead) return;
    c.dead = true; conns--; all.delete(c);
    const n = (perIp.get(c.ip) || 1) - 1; if (n > 0) perIp.set(c.ip, n); else perIp.delete(c.ip);
    if (c.room) {
      c.room.members.delete(c.id);
      const s = JSON.stringify({ t: 'leave', id: c.id });
      for (const m of c.room.members.values()) send(m, s);
      if (!c.room.members.size) rooms.delete(c.room.name);
      c.room = null;
    }
    try { c.conn.close(code, reason); } catch (e) { /* уже закрыто */ }
  }

  function hello(c, m) {
    if (c.room) return bad(c);
    if (m.v !== PROTO) { send(c, { t: 'bye', why: 'version', v: PROTO }); return drop(c, 4002, 'version'); }
    const room = pickRoom(cleanRoom(m.room));
    let num = cleanNum(m.num) || randomNum(o.rand);
    for (let i = 0; i < 50 && takenNum(room, num); i++) num = randomNum(o.rand);
    c.num = num; c.name = cleanName(m.name); c.sail = cleanSail(m.sail); c.voice = false; c.slot = freeSlot(room);
    c.id = (nextId++).toString(36);
    const peers = [...room.members.values()].map((p) => ({ id: p.id, num: p.num, name: p.name, voice: p.voice, sail: p.sail }));
    c.room = room; room.members.set(c.id, c);
    send(c, { t: 'welcome', v: PROTO, ext: 1, id: c.id, num, name: c.name, sail: c.sail, slot: c.slot, now: o.now(), t0: room.t0, seed: room.seed, hz: LIMITS.stateHz, peers, ice: o.ice(c.id) });
    others(c, { t: 'join', id: c.id, num, name: c.name, voice: false, sail: c.sail });
  }
  const bad = (c) => { if (++c.strikes > 20) drop(c, 1008, 'bad messages'); };

  function onMessage(c, raw) {
    if (c.dead) return;
    const t = o.now();
    // ведро с жетонами: частые сообщения сначала отбрасываются, затем соединение закрывается
    c.tokens = Math.min(o.burst, c.tokens + (t - c.last) * o.rate / 1000); c.last = t; c.seen = t;
    if (c.tokens < 1) { if (++c.flood > 200) drop(c, 1008, 'flood'); return; }
    c.tokens -= 1;
    if (typeof raw !== 'string' || raw.length > LIMITS.sigMax) return bad(c);
    let m; try { m = JSON.parse(raw); } catch (e) { return bad(c); }
    if (Array.isArray(m)) {
      if (m[0] !== 's' || !c.room || raw.length > LIMITS.msgMax || !checkState(m, 1)) return bad(c);
      c.state = m; c.ts = t; return;
    }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return bad(c);
    if (m.t === 'sig') {
      c.sigTokens = Math.min(o.sigBurst, c.sigTokens + (t - c.sigLast) * o.sigRate / 1000); c.sigLast = t;
      if (c.sigTokens < 1) return; c.sigTokens -= 1;
      const to = c.room && typeof m.to === 'string' ? c.room.members.get(m.to) : null;
      if (!to || to === c || !c.voice || !to.voice || !m.d || typeof m.d !== 'object') return;
      return send(to, { t: 'sig', from: c.id, d: m.d });
    }
    if (raw.length > LIMITS.msgMax) return bad(c);
    if (m.t === 'hello') return hello(c, m);
    if (m.t === 'ping') return send(c, { t: 'pong', c: typeof m.c === 'number' && Number.isFinite(m.c) ? m.c : 0, now: t });
    if (!c.room) return bad(c);
    if (m.t === 'voice') { const on = m.on === true; if (on !== c.voice) { c.voice = on; others(c, { t: 'voice', id: c.id, on }); } return; }
    if (m.t === 'name') {
      if (t - c.renamed < 2000) return; c.renamed = t;
      c.name = cleanName(m.name); others(c, { t: 'who', id: c.id, num: c.num, name: c.name }); return send(c, { t: 'who', id: c.id, num: c.num, name: c.name });
    }
    // цвет паруса и найденное место акватории: пересылаются остальным, сервер их не хранит дольше соединения
    if (m.t === 'look') { if (t - c.looked < 1000) return; c.looked = t; const sail = cleanSail(m.sail); if (sail !== c.sail) { c.sail = sail; others(c, { t: 'look', id: c.id, sail }); } return; }
    if (m.t === 'found') { const i = cleanPlace(m.i); if (i < 0) return bad(c); if (t - c.foundAt < 1500) return; c.foundAt = t; return others(c, { t: 'found', id: c.id, i }); }
    bad(c);
  }

  /** Новое соединение. Возвращает обработчики или null, если мест нет. */
  function connect(conn, info = {}) {
    const ip = String(info.ip || '');
    if (closed || conns >= o.maxConns || (perIp.get(ip) || 0) >= o.maxPerIp) { try { conn.close(1013, 'busy'); } catch (e) { /* закрыто */ } return null; }
    const t = o.now();
    const c = { conn, ip, id: null, room: null, num: '', name: '', sail: 0, looked: 0, foundAt: 0, voice: false, slot: 0, state: null, ts: 0, sent: 0, dead: false, born: t, seen: t,
      tokens: o.burst, last: t, sigTokens: o.sigBurst, sigLast: t, strikes: 0, flood: 0, renamed: 0 };
    conns++; perIp.set(ip, (perIp.get(ip) || 0) + 1); all.add(c);
    return { message: (raw) => onMessage(c, raw), close: () => { all.delete(c); drop(c); }, client: c };
  }

  /** Раз в tickMs: сводка состояний каждой акватории и закрытие молчащих соединений. */
  function tick() {
    const t = o.now();
    for (const c of [...all]) {
      if (c.dead) { all.delete(c); continue; }
      if ((!c.room && t - c.born > o.helloMs) || t - c.seen > o.idleMs) { all.delete(c); drop(c, 1001, 'idle'); }
    }
    for (const room of rooms.values()) {
      const fresh = [];
      for (const m of room.members.values()) if (m.state && m.ts > m.sent) { fresh.push(m); }
      if (!fresh.length) continue;
      const parts = fresh.map((m) => `["${m.id}",${m.ts}${m.state.length > 1 ? ',' + m.state.slice(1, 1 + NF).join(',') : ''}]`);
      for (const m of room.members.values()) {
        let body = '';
        for (let i = 0; i < fresh.length; i++) if (fresh[i] !== m) body += ',' + parts[i];
        if (body) send(m, `["S",${t}${body}]`);
      }
      for (const m of fresh) m.sent = m.ts;
    }
  }
  function stats() { let boats = 0; for (const r of rooms.values()) boats += r.members.size; return { ok: true, rooms: rooms.size, boats, conns }; }
  function close() { closed = true; for (const c of [...all]) drop(c, 1001, 'shutdown'); all.clear(); }
  return { connect, tick, stats, close, rooms, options: o };
}
