// Чужие лодки общей акватории: буфер состояний, сглаживание между ними и отрисовка.
// Ближние лодки рисует та же модель, что у соперников (облегчённая лодка с матросом); дальние — простая
// фигура из корпуса и паруса: модель с матросом на каждую из двух десятков лодок телефон не потянет.
import * as B from '../gfx/babylon.js';
import { createBoat, preloadLod } from '../gfx/boat';
import { createState, defaultControls, step } from '../physics/physics';
import { FLAG, NF } from './protocol.js';
import { sailHex, sailRgb } from '../gfx/sailColors';
import { I, KEEP, RENDER_DELAY, sample, hullGap, type Snap } from './interp';

const DEG = Math.PI / 180;

export interface Remote {
  id: string; num: string; name: string; voice: boolean; talking: boolean; /** цвет паруса: номер в палитре */ sail: number;
  snaps: Snap[]; cur: Float64Array; has: boolean; dist: number; hit: boolean;
  /** часы отправителя: сколько раз счётчик прошёл через ноль, последнее значение, разница с часами сервера */
  wraps: number; lastT: number; off: number | null; offs: number[];
  state: any; ctl: any; gfx: any | null; proxy: Proxy | null; label: any; labelText: string; lag: number; touching: boolean;
}
interface Proxy { root: any; heel: any; rig: any; sail: any; setEnabled(v: boolean): void; dispose(): void }

export function createRemoteFleet(world: any, env: any, labels: any, opts: { budget: number; mastX: number; mastTop: number }) {
  const scene = world.scene, list = new Map<string, Remote>();
  const freeGfx: any[] = [], freeLabels: any[] = []; let made = 0, making = false, frame = 0, reassignAt = 0;
  const near = { x: 0, z: 0, fx: 0, fz: 1, speed: 0 };
  let proxyMat: any = null; const sailMats = new Map<number, any>();
  const colorOf = (i: number) => (i > 0 ? sailHex(i) : null);
  // парус дальней лодки: свой материал на каждый цвет палитры
  function proxySail(i: number) {
    let m = sailMats.get(i); if (m) return m;
    const c = i > 0 ? sailRgb(sailHex(i)) : { r: 0.93, g: 0.93, b: 0.91 };
    m = new B.StandardMaterial('netSail' + i, scene); m.diffuseColor = new B.Color3(c.r, c.g, c.b); m.specularColor = new B.Color3(0, 0, 0); m.emissiveColor = new B.Color3(c.r * 0.32, c.g * 0.32, c.b * 0.32); m.backFaceCulling = false;
    sailMats.set(i, m); return m;
  }

  // дальняя лодка: корпус и треугольник паруса
  function mkProxy(color: number): Proxy {
    if (!proxyMat) {
      proxyMat = new B.StandardMaterial('netHull', scene); proxyMat.diffuseColor = new B.Color3(0.86, 0.87, 0.88); proxyMat.specularColor = new B.Color3(0, 0, 0); proxyMat.emissiveColor = new B.Color3(0.22, 0.23, 0.24);
    }
    const root = new B.TransformNode('netBoat', scene), heel = new B.TransformNode('netHeel', scene); heel.parent = root;
    const hull = B.CreateSphere('netHullM', { diameterX: 4.2, diameterY: 0.62, diameterZ: 1.36, segments: 6 }, scene); hull.parent = heel; hull.position.y = 0.12; hull.material = proxyMat;
    const rig = new B.TransformNode('netRig', scene); rig.parent = heel; rig.position.set(opts.mastX, 0, 0);
    const sail = new B.Mesh('netSailM', scene), vd = new B.VertexData();
    vd.positions = [0, 1.25, 0, -2.75, 1.3, 0, -0.42, opts.mastTop, 0]; vd.indices = [0, 1, 2]; vd.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
    vd.applyToMesh(sail); sail.parent = rig; sail.material = proxySail(color);
    const mast = B.CreateCylinder('netMast', { height: opts.mastTop - 0.3, diameter: 0.06, tessellation: 5 }, scene); mast.parent = rig; mast.position.set(-0.02 - (opts.mastTop - 0.3) * 0.035, (opts.mastTop + 0.3) / 2, 0); mast.rotation.z = -0.07; mast.material = proxyMat;
    for (const m of [hull, sail, mast]) { m.isPickable = false; }
    return { root, heel, rig, sail, setEnabled: (v: boolean) => root.setEnabled(v), dispose: () => root.dispose(false, false) };
  }

  function add(p: { id: string; num: string; name: string; voice: boolean; sail?: number }) {
    if (list.has(p.id)) return;
    const state = createState(), ctl = defaultControls(); ctl.gusts = false;
    const label = freeLabels.pop() || labels.add('wl-net', ''); label.on = false;
    list.set(p.id, { ...p, sail: p.sail || 0, talking: false, snaps: [], cur: new Float64Array(NF), has: false, dist: 1e9, hit: false, wraps: 0, lastT: 0, off: null, offs: [], state, ctl, gfx: null, proxy: null, label, labelText: '', lag: 0, touching: false });
  }
  function release(r: Remote) { if (r.gfx) { r.gfx.root.setEnabled(false); freeGfx.push(r.gfx); r.gfx = null; } }
  function remove(id: string) {
    const r = list.get(id); if (!r) return;
    release(r); if (r.proxy) r.proxy.dispose(); r.label.on = false; r.label.el.classList.remove('talk'); freeLabels.push(r.label);
    list.delete(id);
  }
  function clear() { for (const id of [...list.keys()]) remove(id); }
  function push(id: string, ts: number, a: number[], from: number) {
    const r = list.get(id); if (!r) return;
    // Сервер помечает снимок временем приёма, а оно дрожит на несколько миллисекунд, и лодка на экране шла бы рывками.
    // Поэтому интервалы между снимками берутся по часам модели отправителя (state.time), а к времени сервера
    // они привязываются по самому быстрому из недавно принятых сообщений. Сброс лодки или долгая пауза у отправителя привязку обнуляют.
    const st = a[from + I.t];
    if (st < r.lastT) { if (r.lastT - st > 30000) r.wraps++; else r.off = null; }
    r.lastT = st;
    const sent = st + r.wraps * 65536, o = ts - sent, fresh = r.off === null || Math.abs(o - r.off) > 1500;
    if (fresh) r.offs.length = 0;
    r.offs.push(o); if (r.offs.length > 20) r.offs.shift();
    // Привязка — наименьшая разница за последние две секунды. Сдвигается она понемногу, не больше 3 мс вниз и 10 мс вверх за снимок:
    // у отправителя с просевшей частотой кадров время модели отстаёт от настоящего, и лодка не должна от этого прыгать.
    const lo = Math.min(...r.offs);
    r.off = fresh ? o : r.off! + Math.max(-3, Math.min(10, lo - r.off!));
    const when = sent + r.off;
    const last = r.snaps[r.snaps.length - 1];
    if (last && when <= last.ts) { if (fresh) r.snaps.length = 0; else return; }
    const v = r.snaps.length >= KEEP ? r.snaps.shift()!.v : new Float64Array(NF);
    for (let i = 0; i < NF; i++) v[i] = a[from + i];
    r.snaps.push({ ts: when, v });
  }

  // кому из чужих лодок достаётся подробная модель: ближайшим, пока хватает бюджета
  function assign(now: number) {
    if (now < reassignAt) return; reassignAt = now + 700;
    const order = [...list.values()].filter((r) => r.has).sort((a, b) => a.dist - b.dist);
    order.forEach((r, i) => { if (r.gfx && i >= opts.budget + 1) release(r); });
    for (let i = 0; i < Math.min(opts.budget, order.length); i++) {
      const r = order[i]; if (r.gfx) continue;
      if (freeGfx.length) { r.gfx = freeGfx.pop(); r.gfx.setSail({ num: r.num, bow: r.num.slice(-2), color: colorOf(r.sail) }); r.gfx.root.setEnabled(true); if (r.proxy) r.proxy.setEnabled(false); continue; }
      if (!making && made < opts.budget + 1) {
        making = true;
        preloadLod(scene, 1).then(() => { const g = createBoat(world, env, { player: false, num: '0', bow: '', res: 0.5 }); g.root.setEnabled(false); g.numShown = ''; freeGfx.push(g); made++; }).catch(() => { made = 99; }).finally(() => { making = false; reassignAt = 0; });
      }
      break;
    }
  }

  const api = {
    list, add, remove, clear, push, contact: null as string | null, wake: null as typeof near | null, economy: false,
    /** посетитель сменил цвет паруса */
    recolor(id: string, sail: number) { const r = list.get(id); if (!r || r.sail === sail) return; r.sail = sail; if (r.gfx) r.gfx.setSail({ color: colorOf(sail) }); if (r.proxy) r.proxy.sail.material = proxySail(sail); },
    rename(id: string, num: string, name: string) { const r = list.get(id); if (r) { r.name = name; if (num && num !== r.num) { r.num = num; if (r.gfx) r.gfx.setNumber(num, num.slice(-2)); } } },
    /** serverNow — оценка времени сервера, мс; player — состояние своей лодки (на касании её отодвигает) */
    update(dt: number, t: number, serverNow: number, player: any, windFrom: number, windKn: number, paused: boolean, showLabels: boolean) {
      api.contact = null; api.wake = null; frame++;
      const rt = serverNow - RENDER_DELAY; let nearD = 24, k = 0;
      for (const r of list.values()) {
        k++;
        r.has = sample(r.snaps, rt, r.cur);
        const fresh = r.has && rt - r.snaps[r.snaps.length - 1].ts < 6000;      // давно молчит: связь у посетителя пропала, лодку прячем
        if (!fresh) { r.has = false; if (r.gfx) release(r); if (r.proxy) r.proxy.setEnabled(false); r.label.on = false; continue; }
        const c = r.cur, s = r.state, f = c[I.flags];
        s.x = c[I.x]; s.z = c[I.z]; s.heading = c[I.heading]; s.heel = c[I.heel]; s.boom = c[I.boom]; s.rudder = c[I.rudder]; s.crewY = c[I.crewY];
        s.vf = c[I.vf]; s.sheetNow = c[I.sheet]; s.board = c[I.board]; s.pitch = c[I.pitch]; s.heave = c[I.heave];
        s.side = f & FLAG.side ? 1 : -1; s.sailSide = f & FLAG.sailSide ? 1 : -1; s.capsizeSide = f & FLAG.capSide ? 1 : -1;
        s.capsized = f & FLAG.capsized ? Math.max(2, s.capsized + dt) : 0; s.righting = f & FLAG.righting ? Math.max(0.3, s.righting + dt) : 0;
        r.talking = !!(f & FLAG.talking);
        r.ctl.windFrom = windFrom; r.ctl.windSpeed = windKn; r.ctl.sheet = c[I.sheet]; r.ctl.swimBow = !!(f & FLAG.swimBow); r.ctl.autoSheet = false;
        r.dist = Math.hypot(s.x - player.x, s.z - player.z);
        if (r.gfx) {
          const out = step(s, r.ctl, 0, null); s.hike = c[I.hike];
          const every = api.economy ? (r.dist < 30 ? 2 : 5) : (r.dist < 30 ? 1 : r.dist < 80 ? 2 : 4), full = (frame + k) % every === 0;
          r.gfx.update(s, out, r.ctl, paused ? 0 : dt + (full ? r.lag : 0), t, env, !full);
          r.lag = full ? 0 : r.lag + dt;
        } else {
          if (!r.proxy) r.proxy = mkProxy(r.sail);
          const p = r.proxy; p.setEnabled(true);
          p.root.position.set(s.x, env.heightAt(s.x, s.z, 3.2), s.z); p.root.rotation.y = Math.PI / 2 - s.heading * DEG;
          p.heel.rotation.x = -s.heel * DEG; p.rig.rotation.y = s.boom * DEG;
        }
        // корпуса не проходят друг сквозь друга: свою лодку отодвигает, чужую отодвинет её хозяин
        r.touching = false;
        if (!paused && r.dist < 8 && !s.capsized && !player.capsized) {
          const g = hullGap(player, s);
          if (g.d < 1.25) {
            const pushBy = (1.25 - g.d) * 0.5; player.x += g.nx * pushBy; player.z += g.nz * pushBy;
            if (!r.hit) { api.contact = r.num; r.hit = true; }
            r.touching = true;
          }
        }
        if (!r.touching && r.dist > 3) r.hit = false;
        if (r.dist < nearD && !s.capsized) { nearD = r.dist; near.x = s.x; near.z = s.z; near.fx = Math.sin(s.heading * DEG); near.fz = -Math.cos(s.heading * DEG); near.speed = s.vf; api.wake = near; }
        // подпись над лодкой: имя и номер; пока посетитель говорит, подпись подсвечена
        const text = (r.name || 'Лодка') + ' · ' + r.num;
        if (text !== r.labelText) { r.labelText = text; r.label.setText(text); }
        r.label.on = showLabels && r.dist < 260; r.label.set(s.x, 2.3 + (r.gfx ? r.gfx.sea.heave : 0), s.z);
        r.label.el.classList.toggle('talk', r.talking);
      }
      assign(t * 1000);
    },
    /** коробки корпусов для системы подписей: подписи прячутся за чужими лодками */
    occluders(occ: any[]) { for (const r of list.values()) if (r.has) occ.push({ x: r.state.x, z: r.state.z, heading: r.state.heading, hl: 2.2, hw: 0.75, y0: -1, y1: 1.1 }); },
    setVisible(v: boolean) { if (!v) for (const r of list.values()) { if (r.gfx) release(r); if (r.proxy) r.proxy.setEnabled(false); r.label.on = false; r.has = false; } },
  };
  return api;
}
