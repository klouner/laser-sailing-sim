// Голосовая связь общей акватории. Звук идёт напрямую между браузерами (WebRTC), сервер только передаёт
// служебные сообщения для установки соединения. Говорят по удержанию клавиши или кнопки.
// Микрофон запрашивается при первом нажатии, а не при загрузке страницы; через полминуты молчания он отпускается.
// Соединения держатся только с теми, кто сам включил голос и находится в пределах слышимости.
import { LIMITS, voiceGain } from './protocol.js';

export interface VoiceTarget { id: string; dist: number; pan: number }
interface Link {
  pc: RTCPeerConnection; gain: GainNode | null; pan: StereoPannerNode | null; meter: AnalyserNode | null; el: HTMLAudioElement | null;
  queue: RTCIceCandidateInit[]; ready: boolean; born: number; level: Float32Array<ArrayBuffer> | null;
}
export interface VoiceDeps {
  myId(): string; ice(): RTCIceServer[]; send(to: string, d: object): void;
  /** состояние изменилось: перерисовать кнопки */
  changed(): void;
}

export function createVoice(deps: VoiceDeps) {
  const links = new Map<string, Link>();
  let ctx: AudioContext | null = null, master: GainNode | null = null;
  let mic: MediaStream | null = null, micTimer: any = 0, asking = false;
  const api = {
    enabled: false, talking: false, muted: false, volume: 1, mic: 'none' as 'none' | 'asking' | 'ok' | 'denied',
    supported: typeof RTCPeerConnection !== 'undefined' && !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
    links,
    /** Включить приём: вызывать из обработчика нажатия, иначе браузер не даст играть звук. */
    enable() {
      if (api.enabled || !api.supported) return api.enabled;
      const AC = window.AudioContext || (window as any).webkitAudioContext; if (!AC) return false;
      try { ctx = ctx || new AC(); } catch (e) { return false; }
      if (ctx!.state === 'suspended') ctx!.resume().catch(() => {});
      if (!master) { master = ctx!.createGain(); master.connect(ctx!.destination); }
      master.gain.value = api.muted ? 0 : api.volume;
      api.enabled = true; deps.changed(); return true;
    },
    disable() {
      if (!api.enabled) return;
      api.enabled = false; api.setTalking(false); for (const id of [...links.keys()]) hangup(id, true);
      dropMic(); deps.changed();
    },
    setMuted(v: boolean) { api.muted = v; if (master && ctx) master.gain.setTargetAtTime(v ? 0 : api.volume, ctx.currentTime, 0.03); deps.changed(); },
    /** Громкость собеседников: 1 — как есть, до 1.5 — громче. От звуков игры не зависит. */
    setVolume(v: number) { api.volume = Math.max(0, Math.min(1.5, v)); if (master && ctx && !api.muted) master.gain.setTargetAtTime(api.volume, ctx.currentTime, 0.03); },
    /** Нажали или отпустили «говорить». */
    setTalking(on: boolean) {
      if (on && !api.enabled) return;
      if (on && !mic) { want = true; askMic(); return; }
      want = on; apply();
    },
    /** Раз в несколько кадров: с кем из включивших голос держать связь и с какой громкостью. */
    setTargets(list: VoiceTarget[]) {
      if (!api.enabled) return;
      const me = deps.myId(), keep = new Set<string>();
      list.sort((a, b) => a.dist - b.dist);
      let n = 0;
      for (const t of list) {
        const l = links.get(t.id);
        if (t.dist > LIMITS.hearFar * (l ? 1.12 : 1) || n >= LIMITS.voicePeers) continue;
        n++; keep.add(t.id);
        if (!l) {
          const now = performance.now(); if ((asked.get(t.id) || 0) > now) continue;
          asked.set(t.id, now + 6000);                           // не чаще раза в несколько секунд: соединение могло не удаться
          if (me < t.id) call(t.id); else deps.send(t.id, { k: 'hi' });
          continue;
        }
        if (l.gain && ctx) { l.gain.gain.setTargetAtTime(voiceGain(t.dist), ctx.currentTime, 0.12); if (l.pan) l.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, t.pan)) * 0.7, ctx.currentTime, 0.12); }
      }
      for (const id of [...links.keys()]) if (!keep.has(id)) hangup(id, true);
      for (const id of [...asked.keys()]) if (!keep.has(id)) asked.delete(id);
    },
    /** Служебное сообщение от другого посетителя. allowed — можно ли сейчас держать с ним связь. */
    async signal(from: string, d: any, allowed: boolean) {
      if (!api.enabled || !d || typeof d.k !== 'string') return;
      try {
        if (d.k === 'bye') { hangup(from, false); return; }
        if (!allowed) return;
        if (d.k === 'hi') { if (deps.myId() < from && !links.has(from) && links.size < LIMITS.voicePeers + 4) call(from); return; }
        if (d.k === 'offer' && typeof d.sdp === 'string') {
          if (deps.myId() < from) return;                       // вызывает всегда тот, чей номер меньше: встречных вызовов не бывает
          hangup(from, false);
          if (links.size >= LIMITS.voicePeers + 4) return;
          const l = link(from);
          await l.pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
          for (const tr of l.pc.getTransceivers()) { tr.direction = 'sendrecv'; if (mic) await tr.sender.replaceTrack(mic.getAudioTracks()[0]); }
          await l.pc.setLocalDescription(await l.pc.createAnswer());
          l.ready = true; flush(l);
          deps.send(from, { k: 'answer', sdp: l.pc.localDescription!.sdp });
          return;
        }
        const l = links.get(from); if (!l) return;
        if (d.k === 'answer' && typeof d.sdp === 'string' && l.pc.signalingState === 'have-local-offer') { await l.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }); l.ready = true; flush(l); }
        else if (d.k === 'ice' && d.c && typeof d.c === 'object') { if (l.ready) await l.pc.addIceCandidate(d.c).catch(() => {}); else if (l.queue.length < 40) l.queue.push(d.c); }
      } catch (e) { hangup(from, true); }
    },
    gone(id: string) { hangup(id, false); asked.delete(id); },
    /** Уровень принимаемого звука от собеседника, 0..1: для индикатора и проверок. */
    level(id: string): number {
      const l = links.get(id); if (!l || !l.meter) return 0;
      if (!l.level) l.level = new Float32Array(new ArrayBuffer(l.meter.fftSize * 4));
      l.meter.getFloatTimeDomainData(l.level); let s = 0; for (let i = 0; i < l.level.length; i++) s += l.level[i] * l.level[i];
      return Math.sqrt(s / l.level.length);
    },
    connected(): number { let n = 0; for (const l of links.values()) if (l.pc.connectionState === 'connected') n++; return n; },
  };
  let want = false;
  const asked = new Map<string, number>();

  function apply() {
    const on = want && !!mic && api.enabled;
    if (mic) for (const t of mic.getAudioTracks()) t.enabled = on;
    clearTimeout(micTimer);
    if (!on && mic) micTimer = setTimeout(dropMic, 30000);
    if (on !== api.talking) { api.talking = on; deps.changed(); }
  }
  async function askMic() {
    if (asking) return; asking = true; api.mic = 'asking'; deps.changed();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      if (!api.enabled) { for (const t of s.getTracks()) t.stop(); api.mic = 'none'; return; }
      mic = s; api.mic = 'ok';
      const track = s.getAudioTracks()[0]; track.enabled = false;
      for (const l of links.values()) for (const tr of l.pc.getTransceivers()) await tr.sender.replaceTrack(track).catch(() => {});
    } catch (e) { api.mic = 'denied'; want = false; }
    finally { asking = false; apply(); deps.changed(); }
  }
  function dropMic() {
    clearTimeout(micTimer);
    if (!mic) return;
    for (const l of links.values()) for (const tr of l.pc.getTransceivers()) tr.sender.replaceTrack(null).catch(() => {});
    for (const t of mic.getTracks()) t.stop();
    mic = null; if (api.mic === 'ok') api.mic = 'none'; want = false;
    if (api.talking) { api.talking = false; deps.changed(); }
  }
  function link(id: string): Link {
    const pc = new RTCPeerConnection({ iceServers: deps.ice() });
    const l: Link = { pc, gain: null, pan: null, meter: null, el: null, queue: [], ready: false, born: performance.now(), level: null };
    links.set(id, l);
    pc.onicecandidate = (e) => { if (e.candidate) deps.send(id, { k: 'ice', c: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { if (links.get(id) === l) hangup(id, true); } deps.changed(); };
    pc.ontrack = (e) => {
      if (!ctx || !master || l.gain) return;
      const stream = e.streams[0] || new MediaStream([e.track]);
      // Chrome не отдаёт звук WebRTC в граф WebAudio, пока поток не подключён к элементу audio; сам элемент молчит
      const el = new Audio(); el.muted = true; el.srcObject = stream; el.play().catch(() => {}); l.el = el;
      const src = ctx.createMediaStreamSource(stream);
      l.gain = ctx.createGain(); l.gain.gain.value = 0; l.meter = ctx.createAnalyser(); l.meter.fftSize = 512;
      src.connect(l.meter); src.connect(l.gain);
      if (ctx.createStereoPanner) { l.pan = ctx.createStereoPanner(); l.gain.connect(l.pan); l.pan.connect(master); } else l.gain.connect(master);
    };
    return l;
  }
  async function call(id: string) {
    if (links.has(id)) return;
    const l = link(id);
    try {
      const tr = l.pc.addTransceiver('audio', { direction: 'sendrecv' });
      if (mic) await tr.sender.replaceTrack(mic.getAudioTracks()[0]);
      await l.pc.setLocalDescription(await l.pc.createOffer());
      deps.send(id, { k: 'offer', sdp: l.pc.localDescription!.sdp });
    } catch (e) { hangup(id, false); }
  }
  function flush(l: Link) { for (const c of l.queue.splice(0)) l.pc.addIceCandidate(c).catch(() => {}); }
  function hangup(id: string, tell: boolean) {
    const l = links.get(id); if (!l) return;
    links.delete(id);
    if (tell) deps.send(id, { k: 'bye' });
    try { l.gain && l.gain.disconnect(); l.pan && l.pan.disconnect(); l.meter && l.meter.disconnect(); } catch (e) { /* уже отключено */ }
    if (l.el) { l.el.srcObject = null; }
    l.pc.onicecandidate = l.pc.ontrack = l.pc.onconnectionstatechange = null; try { l.pc.close(); } catch (e) { /* закрыто */ }
    deps.changed();
  }
  return api;
}
