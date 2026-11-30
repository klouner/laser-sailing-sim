// Места акватории, которые можно найти в свободном плавании: список и карта в меню, подписи на воде,
// отметка «найдено». Сама акватория описана в model/bay.js; здесь только игра вокруг неё.
import { PLACES, ALL_PLACES, SOLIDS, TH0, TH1, shoreR, shoreEdge, polar, placeAt, placeWay } from '../model/bay.js';
import { sailHex } from '../gfx/sailColors';

const KEY = 'laser3d3.places';
const DEG = Math.PI / 180;

/**
 * d: { labels, toast(text, big, ms), audio, track(type, data), net, marks: () => [{x, z}], onAll() }
 */
export function createPlaces(d) {
  const $ = (id) => document.getElementById(id);
  const save = { found: 0, hinted: false };
  try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* хранилище недоступно */ }
  save.found = (save.found | 0) & ALL_PLACES;
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* хранилище недоступно */ } };
  const has = (i) => !!(save.found & (1 << i));
  const count = () => { let n = 0; for (let i = 0; i < PLACES.length; i++) if (has(i)) n++; return n; };
  const marks = PLACES.map(() => d.labels.add('wl-place', '?'));
  let target = -1, listAcc = 9, mapAcc = 9, freeT = 0, bellT = 2, queue = [], queueT = 0, mapSeen = false;
  const pos = { x: 0, z: 0, heading: 0, windFrom: 0 };

  // ---------- список ----------
  const listEl = $('places-list'), nEl = $('places-n'), canvas = $('bay-map'), rows = [];
  if (listEl) PLACES.forEach((p, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'place';
    b.innerHTML = '<span class="place-dot"></span><span class="place-name"></span><span class="place-way"></span>';
    b.addEventListener('click', () => setTarget(target === i ? -1 : i, true));
    listEl.appendChild(b); rows.push({ b, name: b.children[1], way: b.children[2], text: '', wayText: '' });
  });
  function drawList() {
    if (nEl) nEl.textContent = `найдено ${count()} из ${PLACES.length}`;
    rows.forEach((r, i) => {
      const p = PLACES[i], f = has(i), name = f ? p.name : 'Неизвестное место', way = placeWay(p, pos.x, pos.z).text;
      if (name !== r.text) { r.text = name; r.name.textContent = name; r.b.title = f ? p.text : 'Зайдите туда, чтобы узнать, что там'; }
      if (way !== r.wayText) { r.wayText = way; r.way.textContent = way; }
      r.b.classList.toggle('found', f); r.b.classList.toggle('active', target === i);
    });
  }
  function setTarget(i, say) {
    target = i; listAcc = 9; mapAcc = 9;
    if (say && i >= 0) d.toast((has(i) ? `Курс на «${PLACES[i].name}»: ` : 'Курс на неизвестное место: ') + placeWay(PLACES[i], pos.x, pos.z).text, false, 3200);
  }

  // ---------- карта: север вверху ----------
  const M = { cx: 0, cz: -140, span: 2150 };            // что видно на карте: центр и сторона квадрата, м
  const g = canvas ? canvas.getContext('2d') : null;
  const shore = [];
  { let a = TH0, b = TH1; while (a < b && shoreEdge(a) < 0.34) a += 0.5; while (b > a && shoreEdge(b) < 0.34) b -= 0.5;
    for (let th = a; th <= b + 0.01; th += 1.5) shore.push(polar(th, shoreR(th) - 2));
    for (let th = b; th >= a - 0.01; th -= 6) shore.push(polar(th, 2600)); }
  // карта и список перерисовываются, только пока карточка на экране
  const card = $('card-places');
  if (card && 'IntersectionObserver' in window) new IntersectionObserver((es) => { mapSeen = es[0].isIntersecting; mapAcc = 9; listAcc = 9; }).observe(card); else mapSeen = true;
  function drawMap() {
    if (!g) return;
    const S = canvas.width, k = S / M.span, X = (x) => (x - M.cx) * k + S / 2, Y = (z) => (z - M.cz) * k + S / 2, u = S / 300;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0c2a40'; g.fillRect(0, 0, S, S);
    // берег и всё твёрдое на воде
    g.fillStyle = '#2b3a2a'; g.strokeStyle = '#8a9a78'; g.lineWidth = 1 * u; g.beginPath();
    shore.forEach(([x, z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z)))); g.closePath(); g.fill(); g.stroke();
    g.lineCap = 'round'; g.strokeStyle = '#4b5a44';
    for (const s of SOLIDS) { g.lineWidth = Math.max(2.2 * u, s.r * 2 * k); g.beginPath(); g.moveTo(X(s.x0), Y(s.z0)); g.lineTo(X(s.x1) + 0.01, Y(s.z1)); g.stroke(); }
    // дистанция
    g.fillStyle = '#ff5700'; for (const m of d.marks()) { g.beginPath(); g.arc(X(m.x), Y(m.z), 1.6 * u, 0, 7); g.fill(); }
    // места
    g.textAlign = 'center'; g.textBaseline = 'middle';
    PLACES.forEach((p, i) => {
      const x = X(p.x), y = Y(p.z), f = has(i);
      if (i === target) { g.strokeStyle = '#ffffff'; g.lineWidth = 1.4 * u; g.setLineDash([3 * u, 3 * u]); g.beginPath(); g.moveTo(X(pos.x), Y(pos.z)); g.lineTo(x, y); g.stroke(); g.setLineDash([]); }
      g.beginPath(); g.arc(x, y, 6.5 * u, 0, 7); g.fillStyle = f ? '#ffffff' : 'rgba(12,42,64,.85)'; g.fill(); g.lineWidth = (i === target ? 2.4 : 1.2) * u; g.strokeStyle = i === target ? '#ff5700' : '#ffffff'; g.stroke();
      g.font = `700 ${8.5 * u}px Inter, Arial, sans-serif`; g.fillStyle = f ? '#111' : '#fff'; g.fillText(f ? '✓' : '?', x, y + 0.5 * u);
      if (f) { g.font = `600 ${8 * u}px Inter, Arial, sans-serif`; const below = y < S - 30 * u; g.lineWidth = 3 * u; g.strokeStyle = 'rgba(8,24,38,.9)'; g.strokeText(p.name, x, y + (below ? 13.5 : -13.5) * u); g.fillStyle = '#fff'; g.fillText(p.name, x, y + (below ? 13.5 : -13.5) * u); }
    });
    // другие лодки общей акватории: точка цвета паруса
    if (d.net && d.net.online) for (const r of d.net.remote.list.values()) { if (!r.has) continue; g.beginPath(); g.arc(X(r.state.x), Y(r.state.z), 3 * u, 0, 7); g.fillStyle = sailHex(r.sail); g.fill(); g.lineWidth = 1 * u; g.strokeStyle = '#0b0b0b'; g.stroke(); }
    // своя лодка: стрелка по курсу
    g.save(); g.translate(X(pos.x), Y(pos.z)); g.rotate(pos.heading * DEG);
    g.beginPath(); g.moveTo(0, -8 * u); g.lineTo(5 * u, 6 * u); g.lineTo(0, 3 * u); g.lineTo(-5 * u, 6 * u); g.closePath(); g.fillStyle = '#ff5700'; g.fill(); g.lineWidth = 1.2 * u; g.strokeStyle = '#fff'; g.stroke(); g.restore();
    // ветер и масштаб
    g.save(); g.translate(26 * u, 28 * u); g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.arc(0, 0, 19 * u, 0, 7); g.fill();
    g.rotate(pos.windFrom * DEG); g.strokeStyle = '#8db0ff'; g.fillStyle = '#8db0ff'; g.lineWidth = 2.4 * u;
    g.beginPath(); g.moveTo(0, -13 * u); g.lineTo(0, 9 * u); g.stroke(); g.beginPath(); g.moveTo(0, 14 * u); g.lineTo(5 * u, 5 * u); g.lineTo(-5 * u, 5 * u); g.closePath(); g.fill(); g.restore();
    g.font = `600 ${7.5 * u}px Inter, Arial, sans-serif`; g.fillStyle = '#cfe0ff'; g.fillText('ветер', 26 * u, 54 * u);
    const bar = 500 * k; g.strokeStyle = '#fff'; g.lineWidth = 1.5 * u; g.beginPath(); g.moveTo(S - 14 * u - bar, S - 12 * u); g.lineTo(S - 14 * u, S - 12 * u); g.stroke();
    g.fillStyle = '#fff'; g.fillText('500 м', S - 14 * u - bar / 2, S - 20 * u); g.fillText('С', S - 16 * u, 14 * u);
  }
  if (canvas) canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect(), k = M.span / r.width, x = (e.clientX - r.left - r.width / 2) * k + M.cx, z = (e.clientY - r.top - r.height / 2) * k + M.cz;
    let best = -1, bd = 95; PLACES.forEach((p, i) => { const q = Math.hypot(p.x - x, p.z - z); if (q < bd) { bd = q; best = i; } });
    if (best >= 0) setTarget(target === best ? -1 : best, true);
  });

  function find(i) {
    save.found |= 1 << i; store();
    const n = count(), p = PLACES[i];
    d.audio.chime(); d.toast(`${p.name.toUpperCase()} · ${n} из ${PLACES.length}`, true, 3000);
    queue.push([p.text, 5200]);
    if (save.found === ALL_PLACES) { queue.push(['Вся акватория исследована. Открыт золотой парус: выберите его в меню «Лодка»', 6500]); d.onAll(); }
    queueT = 3.2;
    if (target === i) target = -1;
    d.track('place', { id: p.id, n });
    if (d.net) d.net.sendFound(i);
    listAcc = 9; mapAcc = 9;
  }

  const api = {
    get found() { return save.found; }, get all() { return save.found === ALL_PLACES; }, get target() { return target; },
    count, has,
    /** цель для радара в приборах: место, к которому идём */
    radar() { return target >= 0 ? { x: PLACES[target].x, z: PLACES[target].z, color: '#ffffff', active: true } : null; },
    /** другой посетитель нашёл место */
    friend(who, i) { const p = PLACES[i]; if (p) d.toast(has(i) ? `${who}: найдено место «${p.name}»` : `${who}: найдено место, где вы ещё не были`, false, 3800); },
    /** Каждый кадр. free — свободное плавание; s — состояние лодки; paused — пауза. */
    update(dt, s, free, paused, windFrom) {
      pos.x = s.x; pos.z = s.z; pos.heading = s.heading; pos.windFrom = windFrom;
      if (free && !paused) {
        const i = placeAt(s.x, s.z);
        if (i >= 0 && !has(i)) find(i);
        freeT += dt;
        if (!save.hinted && freeT > 50 && count() < 2) { save.hinted = true; store(); d.toast('На воде есть места, которые можно найти: маяк, остров, затонувшая шхуна. Карта в меню', false, 6000); }
        // колокол буя: чем ближе, тем громче
        const bell = PLACES[5], bd = Math.hypot(s.x - bell.x, s.z - bell.z);
        bellT -= dt;
        if (bd < 280 && bellT <= 0) { bellT = 2.2 + Math.random() * 2.6; d.audio.bell(Math.pow(1 - bd / 280, 1.6)); }
      }
      if (queue.length) { queueT -= dt; if (queueT <= 0) { const [text, ms] = queue.shift(); d.toast(text, false, ms); queueT = ms / 1000 + 0.3; } }
      // подписи над местами: рядом и над целью
      for (let i = 0; i < PLACES.length; i++) {
        const p = PLACES[i], m = marks[i], dist = Math.hypot(s.x - p.x, s.z - p.z), f = has(i), tg = i === target;
        m.on = free && (tg || dist < (f ? 380 : 520)) && dist > p.r * 0.55;
        if (m.on) { m.setText((f ? p.name : '?') + (tg ? ' · ' + Math.round(dist / 10) * 10 + ' м' : '')); m.set(p.x, p.h, p.z); m.el.classList.toggle('goal', tg); m.el.classList.toggle('new', !f); }
      }
      listAcc += dt; mapAcc += dt;
      if (mapSeen && listAcc > 1) { listAcc = 0; drawList(); }
      if (mapSeen && mapAcc > 0.5) { mapAcc = 0; drawMap(); }
    },
  };
  drawList();
  return api;
}
