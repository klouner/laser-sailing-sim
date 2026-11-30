// Соединение с сервером общей акватории: вход, часы, повторные попытки. О графике и звуке ничего не знает.
// Сервер недоступен — страница молча остаётся одиночной и время от времени пробует снова.
import { PROTO, NF, checkState, cleanSail, cleanPlace } from './protocol.js';

export interface PeerInfo { id: string; num: string; name: string; voice: boolean; sail: number }
export interface Welcome { id: string; num: string; name: string; /** сервер понимает цвет паруса и найденные места */ ext: boolean; slot: number; seed: number; t0: number; hz: number; peers: PeerInfo[]; ice: RTCIceServer[] }
export interface Hooks {
  welcome(w: Welcome): void; join(p: PeerInfo): void; leave(id: string): void; who(p: { id: string; num: string; name: string }): void;
  voice(id: string, on: boolean): void; sig(from: string, d: any): void;
  /** посетитель сменил цвет паруса; посетитель нашёл место акватории с номером i */
  look(id: string, sail: number): void; found(id: string, i: number): void;
  /** одна лодка из сводки: её номер, время приёма сервером (мс), массив и смещение чисел состояния */
  state(id: string, ts: number, a: number[], from: number): void;
  down(): void;
}
export type Socketish = { send(s: string): void; close(): void; readyState: number; onopen: any; onmessage: any; onclose: any; onerror: any };

const RETRY = [2000, 5000, 15000, 30000, 60000];

export class NetClient {
  status: 'off' | 'connecting' | 'online' = 'off';
  id = '';
  private ws: Socketish | null = null;
  private want = false; private tries = 0; private timer: any = 0; private pingT: any = 0; private openT: any = 0;
  private hello: object = {};
  /** оценка «время сервера − время страницы», мс: по ответу с наименьшей задержкой */
  private offset = 0; private bestRtt = Infinity; rtt = 0;
  constructor(private url: string, private hooks: Hooks, private mk: (url: string) => Socketish = (u) => new WebSocket(u) as unknown as Socketish, private clock: () => number = () => performance.now()) {}

  serverNow(): number { return this.clock() + this.offset; }
  open(hello: { num: string; name: string; sail?: number; room?: string }) { this.hello = { t: 'hello', v: PROTO, ...hello }; if (this.want) return; this.want = true; this.tries = 0; this.dial(); }
  close() { this.want = false; clearTimeout(this.timer); this.drop(); }
  send(o: object | any[]) { if (this.ws && this.ws.readyState === 1 && this.status === 'online') try { this.ws.send(JSON.stringify(o)); } catch (e) { /* закрыто */ } }

  private dial() {
    if (!this.want || this.ws) return;
    this.status = 'connecting';
    let ws: Socketish;
    try { ws = this.mk(this.url); } catch (e) { this.retry(); return; }
    this.ws = ws;
    this.openT = setTimeout(() => { if (this.ws === ws && this.status !== 'online') this.lost(ws); }, 8000);
    ws.onopen = () => { if (this.ws === ws) try { ws.send(JSON.stringify(this.hello)); } catch (e) { /* закрыто */ } };
    ws.onmessage = (e: { data: unknown }) => { if (this.ws === ws && typeof e.data === 'string') this.read(e.data); };
    ws.onclose = () => this.lost(ws); ws.onerror = () => this.lost(ws);
  }
  private lost(ws: Socketish) {
    if (this.ws !== ws) return;
    const was = this.status === 'online';
    this.drop();
    if (was) { this.tries = 0; this.hooks.down(); }
    if (this.want) this.retry();
  }
  private drop() {
    clearTimeout(this.openT); clearInterval(this.pingT);
    const ws = this.ws; this.ws = null; this.status = 'off'; this.bestRtt = Infinity;
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch (e) { /* закрыто */ } }
  }
  private retry() { clearTimeout(this.timer); this.timer = setTimeout(() => this.dial(), RETRY[Math.min(this.tries++, RETRY.length - 1)] * (0.8 + 0.4 * Math.random())); }
  private ping() { if (this.ws && this.ws.readyState === 1) try { this.ws.send(JSON.stringify({ t: 'ping', c: Math.round(this.clock()) })); } catch (e) { /* закрыто */ } }

  private read(raw: string) {
    let m: any; try { m = JSON.parse(raw); } catch (e) { return; }
    const h = this.hooks;
    if (Array.isArray(m)) {
      if (m[0] !== 'S' || this.status !== 'online') return;
      for (let i = 2; i < m.length; i++) { const e = m[i]; if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number' && e.length === 2 + NF && checkState(e, 2)) h.state(e[0], e[1], e, 2); }
      return;
    }
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'welcome':
        if (m.v !== PROTO || typeof m.id !== 'string') return;
        this.id = m.id; this.status = 'online'; this.tries = 0; clearTimeout(this.openT);
        this.offset = m.now - this.clock(); this.bestRtt = Infinity;
        clearInterval(this.pingT); this.ping(); this.pingT = setInterval(() => this.ping(), 5000);
        h.welcome({ id: m.id, num: String(m.num), name: String(m.name || ''), ext: m.ext === 1, slot: m.slot | 0, seed: +m.seed || 0, t0: +m.t0 || 0, hz: +m.hz || 10, peers: Array.isArray(m.peers) ? m.peers.map(peer).filter(Boolean) : [], ice: Array.isArray(m.ice) ? m.ice : [] });
        break;
      case 'pong': {
        const rtt = this.clock() - m.c; if (!(rtt >= 0) || rtt > 5000) break;
        this.rtt = rtt;
        // ответ с наименьшей задержкой точнее всего говорит о разнице часов; со временем оценка «стареет» и обновляется
        if (rtt <= this.bestRtt + 5) { this.bestRtt = rtt; this.offset = m.now + rtt / 2 - this.clock(); } else this.bestRtt += 2;
        break;
      }
      case 'join': { const p = peer(m); if (p && this.status === 'online') h.join(p); break; }
      case 'leave': if (typeof m.id === 'string') h.leave(m.id); break;
      case 'who': if (typeof m.id === 'string') h.who({ id: m.id, num: String(m.num || ''), name: String(m.name || '') }); break;
      case 'voice': if (typeof m.id === 'string') h.voice(m.id, m.on === true); break;
      case 'look': if (typeof m.id === 'string') h.look(m.id, cleanSail(m.sail)); break;
      case 'found': if (typeof m.id === 'string' && cleanPlace(m.i) >= 0) h.found(m.id, m.i); break;
      case 'sig': if (typeof m.from === 'string' && m.d && typeof m.d === 'object') h.sig(m.from, m.d); break;
      case 'bye': this.want = false; break;       // сервер другой версии: страница устарела, больше не пробуем
    }
  }
}
function peer(m: any): PeerInfo | null { return m && typeof m.id === 'string' ? { id: m.id, num: String(m.num || ''), name: String(m.name || ''), voice: m.voice === true, sail: cleanSail(m.sail) } : null; }
