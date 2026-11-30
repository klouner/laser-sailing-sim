// Общая акватория: свободное плавание идёт на одной воде с другими посетителями.
// Этот модуль связывает соединение (client), чужие лодки (remote), голос (voice) и кнопки страницы.
// Сервер недоступен или выключен в настройках — игра работает как одиночная, без сообщений об ошибках.
import { NetClient, type Welcome } from './client';
import { createRemoteFleet } from './remote';
import { createVoice, type VoiceTarget } from './voice';
import { packState, windAt, spawnPoint, cleanName, cleanNum, cleanRoom, cleanSail, randomNum, LIMITS } from './protocol.js';

const DEG = Math.PI / 180;
const KEY = 'laser3d3.net';
export const TALK_KEY = 'KeyF';

export interface NetDeps {
  url: string | null; world: any; env: any; labels: any; boat: any; isTouch: boolean;
  toast(text: string, big?: boolean, ms?: number): void;
  /** сеть подключилась или отключилась: главному модулю пора спрятать или вернуть автоматических соперников */
  changed(): void;
  /** цвет своего паруса: номер в палитре */
  sail?(): number;
  /** другой посетитель нашёл место акватории: кто (имя или номер) и номер места */
  found?(who: string, place: number): void;
}

export function createNet(d: NetDeps) {
  const $ = (id: string) => document.getElementById(id) as any;
  const prefs = { num: '', name: '', on: true, inviteNo: 0, voiceVol: 100 };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* хранилище недоступно */ }
  prefs.num = cleanNum(prefs.num) || randomNum(); prefs.name = cleanName(prefs.name); prefs.on = prefs.on !== false;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* хранилище недоступно */ } };
  save();
  const room = cleanRoom((/[?&]room=([^&]+)/.exec(location.search) || [])[1] || '');

  const remote = createRemoteFleet(d.world, d.env, d.labels, { budget: d.isTouch ? 4 : 8, mastX: d.boat.meta.mastX, mastTop: d.boat.meta.mastTop });
  let ext = false, sentSail = 0;                 // сервер понимает цвет паруса и найденные места; какой цвет он уже знает
  const mySail = () => cleanSail(d.sail ? d.sail() : 0);
  let seed = 0, t0 = 0, ice: RTCIceServer[] = [], hz = LIMITS.stateHz, lastSend = 0, voiceAcc = 0, uiDirty = true, hinted = false, lastWind = '';
  const voiceOn = new Set<string>();           // кто из посетителей включил голос
  let lookAt = 0;

  const client = d.url ? new NetClient(d.url, {
    welcome(w: Welcome) {
      seed = w.seed; t0 = w.t0; ice = w.ice; hz = w.hz; ext = w.ext; sentSail = helloSail;
      remote.clear(); voiceOn.clear();
      for (const p of w.peers) { remote.add(p); if (p.voice) voiceOn.add(p.id); }
      if (w.num !== shownNum) { shownNum = w.num; try { d.boat.setNumber(w.num); } catch (e) { /* номер останется прежним */ } }
      prefs.num = w.num; save();
      pendingSlot = w.slot;
      if (voice.enabled) client!.send({ t: 'voice', on: true });
      uiDirty = true; d.changed();
    },
    join(p) { remote.add(p); if (p.voice) voiceOn.add(p.id); uiDirty = true; },
    leave(id) { remote.remove(id); voiceOn.delete(id); voice.gone(id); uiDirty = true; },
    who(p) { if (p.id !== client!.id) remote.rename(p.id, p.num, p.name); },
    look(id, sail) { remote.recolor(id, sail); },
    found(id, i) { const r = remote.list.get(id); if (r && d.found) d.found(r.name || 'Лодка ' + r.num, i); },
    voice(id, on) { if (on) voiceOn.add(id); else { voiceOn.delete(id); voice.gone(id); } },
    sig(from, data) { const r = remote.list.get(from); voice.signal(from, data, voiceOn.has(from) && !!r && r.has && r.dist < LIMITS.hearFar * 1.2); },
    state(id, ts, a, from) { remote.push(id, ts, a, from); },
    down() { remote.clear(); voiceOn.clear(); for (const id of [...voice.links.keys()]) voice.gone(id); uiDirty = true; d.changed(); },
  }) : null;
  let shownNum = '', pendingSlot = -1, helloSail = 0;

  const voice = createVoice({
    myId: () => (client ? client.id : ''), ice: () => ice,
    send: (to, data) => { if (client) client.send({ t: 'sig', to, d: data }); },
    changed: () => { uiDirty = true; },
  });

  // ---------- кнопки и настройки ----------
  const chip = $('net-chip'), chipN = $('net-n'), talkB = $('net-talk'), muteB = $('net-mute'), card = $('card-net');
  const nameI = $('net-name'), onC = $('net-on'), voiceC = $('net-voice'), numEl = $('net-num'), stateEl = $('net-state');
  if (card) card.hidden = !client;
  if (nameI) {
    nameI.value = prefs.name;
    nameI.addEventListener('change', () => { prefs.name = cleanName(nameI.value); nameI.value = prefs.name; save(); if (client) client.send({ t: 'name', name: prefs.name }); });
  }
  if (onC) { onC.checked = prefs.on; onC.addEventListener('change', () => { prefs.on = onC.checked; save(); uiDirty = true; }); }
  function setVoice(on: boolean) {
    if (on === voice.enabled) return;
    if (on) { if (!voice.enable()) { d.toast('Голосовая связь в этом браузере недоступна'); return; } } else voice.disable();
    if (client) client.send({ t: 'voice', on: voice.enabled });
    uiDirty = true;
  }
  if (voiceC) voiceC.addEventListener('change', () => setVoice(voiceC.checked));
  if (muteB) muteB.addEventListener('click', () => voice.setMuted(!voice.muted));
  // громкость собеседников: своя, от галки «Звук» и громкости игры не зависит
  const volI = $('net-vol'), volV = $('v-net-vol');
  const showVol = () => { const v = Math.max(0, Math.min(150, +prefs.voiceVol || 0)); prefs.voiceVol = v; voice.setVolume(v / 100); if (volI) volI.value = String(v); if (volV) volV.textContent = v + '%'; };
  if (volI) volI.addEventListener('input', () => { prefs.voiceVol = +volI.value; showVol(); save(); });
  showVol();
  if (chip) chip.addEventListener('click', () => { const p = $('panel'); if (p && card) { p.classList.add('open'); card.scrollIntoView({ block: 'start' }); } });
  // «Говорить»: первое нажатие включает голосовую связь и спрашивает микрофон
  function talk(on: boolean) {
    if (on) {
      if (!api.online) return;
      if (!voice.enabled) { setVoice(true); if (voice.enabled) d.toast(d.isTouch ? 'Голосовая связь включена. Держите кнопку, чтобы говорить' : 'Голосовая связь включена. Держите F, чтобы говорить', false, 3200); }
    }
    voice.setTalking(on);
  }
  if (talkB) {
    talkB.addEventListener('pointerdown', (e: PointerEvent) => { e.preventDefault(); try { talkB.setPointerCapture(e.pointerId); } catch (er) { /* не обязательно */ } talk(true); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) talkB.addEventListener(ev, () => talk(false));
    talkB.addEventListener('contextmenu', (e: Event) => e.preventDefault());
  }
  window.addEventListener('keydown', (e) => { if (e.code === TALK_KEY && !e.repeat && !(e.target as HTMLElement).matches?.('input, textarea')) talk(true); });
  window.addEventListener('keyup', (e) => { if (e.code === TALK_KEY) talk(false); });
  window.addEventListener('blur', () => talk(false));
  document.addEventListener('visibilitychange', () => { if (document.hidden) talk(false); });

  // ---------- приглашение к голосовой связи: когда на воде есть другие лодки, а голос ещё не включён ----------
  const inv = $('net-invite'), invName = $('net-invite-name'), invTitle = $('net-invite-title'), invHow = $('net-invite-how');
  const INVITE_REST = 7 * 24 * 3600e3;                 // отказался — неделю не спрашиваем; кнопка и настройки остаются
  let invOpen = false, invDone = false, invAt = 0;
  function closeInvite(yes: boolean) {
    if (!inv || !invOpen) return;
    invOpen = false; invDone = true; inv.hidden = true;
    const nm = cleanName(invName ? invName.value : prefs.name);
    if (nm !== prefs.name) { prefs.name = nm; if (nameI) nameI.value = nm; if (client) client.send({ t: 'name', name: nm }); }
    if (yes) { setVoice(true); if (voice.enabled) d.toast(d.isTouch ? 'Голос включён. Держите кнопку с микрофоном, чтобы говорить' : 'Голос включён. Держите F, чтобы говорить', false, 3600); }
    else prefs.inviteNo = Date.now();
    save(); if (invName) invName.blur();
  }
  if (inv) {
    $('net-invite-yes')?.addEventListener('click', () => closeInvite(true));
    $('net-invite-no')?.addEventListener('click', () => closeInvite(false));
    $('net-invite-x')?.addEventListener('click', () => closeInvite(false));
    invName?.addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'Enter') closeInvite(true); else if (e.key === 'Escape') closeInvite(false); });
    if (invHow) invHow.textContent = d.isTouch ? 'Чтобы говорить, держите кнопку с микрофоном.' : 'Чтобы говорить, держите клавишу F.';
  }
  function drawInvite(on: boolean) {
    if (!inv || invDone) return;
    const n = remote.list.size, typing = document.activeElement === invName;
    if (voice.enabled) { invOpen = false; invDone = true; inv.hidden = true; return; }       // включил сам, кнопкой или клавишей
    const want = on && n > 0 && voice.supported && !(prefs.inviteNo && Date.now() - prefs.inviteNo < INVITE_REST);
    if (!want) { if (invOpen && !typing) { invOpen = false; inv.hidden = true; } invAt = 0; return; }
    if (!invOpen) {
      // не выскакивать в первую же секунду: дать посетителю увидеть воду
      if (!invAt) { invAt = performance.now() + 2500; setTimeout(() => { uiDirty = true; }, 2600); return; }
      if (performance.now() < invAt) return;
      invOpen = true; if (invName) invName.value = prefs.name;
      const touch = $('touch'); if (touch && getComputedStyle(touch).display !== 'none') inv.style.bottom = touch.offsetHeight + 10 + 'px';
      inv.hidden = false;
    }
    if (invTitle) invTitle.textContent = n === 1 ? 'На воде ещё одна лодка' : `На воде ещё ${n} ${n < 5 ? 'лодки' : 'лодок'}`;
  }

  const windEls = ['windFrom', 'windSpeed', 't-windL', 't-windR', 't-compass', 'compassWind'].map($).filter(Boolean);
  function drawUI() {
    uiDirty = false;
    const on = api.online, n = remote.list.size + 1;
    if (chip) { chip.hidden = !on; if (chipN) chipN.textContent = String(n); }
    const others = on && remote.list.size > 0;
    if (talkB) {
      talkB.hidden = !(others && voice.supported);
      talkB.classList.toggle('on', voice.talking); talkB.classList.toggle('wait', voice.mic === 'asking'); talkB.classList.toggle('denied', voice.mic === 'denied');
      talkB.title = voice.mic === 'denied' ? 'Браузер не дал доступ к микрофону' : 'Говорить: держать ' + (d.isTouch ? 'кнопку' : 'клавишу F');
    }
    if (muteB) { muteB.hidden = !(others && voice.enabled); muteB.classList.toggle('on', voice.muted); muteB.title = voice.muted ? 'Звук собеседников выключен' : 'Заглушить всех'; }
    if (voiceC) { voiceC.checked = voice.enabled; voiceC.disabled = !voice.supported; }
    if (numEl) numEl.textContent = prefs.num;
    if (stateEl) stateEl.textContent = !client ? '' : !prefs.on ? 'выключена' : on ? `на воде ${n} ${n === 1 ? 'лодка' : n < 5 ? 'лодки' : 'лодок'}` : api.away ? 'на время урока и гонки вы одни' : 'нет связи с сервером, вы одни';
    for (const el of windEls) el.disabled = on;
    document.body.classList.toggle('net-online', on);
    document.body.classList.toggle('net-has', !!client && prefs.on);       // общая акватория включена: ветер по компасу телефона не нужен
    drawInvite(on);
  }

  const api = {
    client, remote, voice, prefs,
    online: false, away: false,
    /** касание с чужой лодкой в этом кадре: номер на её парусе */
    contact: null as string | null, wake: null as any,
    get count() { return api.online ? remote.list.size + 1 : 0; },
    get talking() { return voice.talking; },
    /** Вызывается каждый кадр. free — идёт свободное плавание (не урок и не гонка). */
    update(dt: number, t: number, free: boolean, state: any, ctl: any, showLabels: boolean) {
      api.contact = null; api.wake = null;
      if (!client) return;
      const want = prefs.on && free;
      api.away = prefs.on && !free;
      if (want && client.status === 'off') { helloSail = mySail(); client.open({ num: prefs.num, name: prefs.name, sail: helloSail, ...(room ? { room } : {}) }); }
      if (!want && client.status !== 'off') { client.close(); remote.clear(); voiceOn.clear(); if (voice.enabled) { voice.disable(); } uiDirty = true; if (api.online) { api.online = false; d.changed(); } }
      const on = client.status === 'online';
      if (on !== api.online) { api.online = on; uiDirty = true; d.changed(); }
      if (on) {
        // место у стартовой линии: лодка, которая ещё не ушла со старта, встаёт в свою клетку
        if (pendingSlot >= 0) { if (Math.hypot(state.x + 6, state.z - 24) < 4) { const p = spawnPoint(pendingSlot); state.x = p.x; state.z = p.z; } pendingSlot = -1; }
        const now = client.serverNow();
        // цвет паруса сменили на ходу: старый сервер такого сообщения не знает, ему цвет уйдёт при следующем входе
        if (ext && mySail() !== sentSail && performance.now() - lookAt > 1100) { lookAt = performance.now(); sentSail = mySail(); client.send({ t: 'look', sail: sentSail }); }
        // ветер у всех один: считается из общего времени
        const w = windAt(seed, (now - t0) / 1000);
        ctl.windFrom = w.from; ctl.windSpeed = w.kn;
        const key = Math.round(w.from) + ':' + Math.round(w.kn);
        if (key !== lastWind) { lastWind = key; const a = $('windFrom'), b = $('windSpeed'); if (a) a.value = Math.round(w.from); if (b) b.value = w.kn; }
        if (typeof d.env.syncShared === 'function') d.env.syncShared(seed, (now - t0) / 1000);      // общие порывы: появятся, когда среда научится считать их от времени
        const ms = performance.now();
        if (ms - lastSend >= 1000 / hz - 4) { lastSend = ms; client.send(packState(state, { talking: voice.talking, swimBow: !!ctl.swimBow, t: (state.time || 0) * 1000 })); }
        remote.update(dt, t, now, state, w.from, w.kn, !!ctl.paused, showLabels);
        api.contact = remote.contact; api.wake = remote.wake;
        voiceAcc += dt;
        if (voiceAcc > 0.35) {
          voiceAcc = 0;
          let talkingNear = false;
          const targets: VoiceTarget[] = [];
          for (const r of remote.list.values()) {
            if (!r.has) continue;
            if (r.talking && r.dist < LIMITS.hearFar) talkingNear = true;
            if (!voiceOn.has(r.id)) continue;
            // слева или справа от своей лодки слышен собеседник
            const b = Math.atan2(r.state.x - state.x, -(r.state.z - state.z)) - state.heading * DEG;
            targets.push({ id: r.id, dist: r.dist, pan: Math.sin(b) * Math.min(1, r.dist / 20) });
          }
          if (voice.enabled) voice.setTargets(targets);
          else if (talkingNear && !hinted && voice.supported) { hinted = true; d.toast(d.isTouch ? 'Рядом говорят. Нажмите кнопку с микрофоном, чтобы слышать' : 'Рядом говорят. Нажмите F, чтобы включить голосовую связь', false, 4200); }
        }
      }
      if (uiDirty) drawUI();
    },
    /** своя лодка нашла место акватории: сказать остальным */
    sendFound(i: number) { if (client && api.online && ext) client.send({ t: 'found', i }); },
    /** коробки чужих корпусов для подписей */
    occluders(occ: any[]) { if (api.online) remote.occluders(occ); },
  };
  drawUI();
  (window as any).__net = api;
  return api;
}
