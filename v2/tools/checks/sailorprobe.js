// Измеритель: матрос против гика, паруса и удлинителя румпеля. Запуск: node probe.js [ветра через запятую]
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: [] }); const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.route(/sh38\.ru/, (r) => r.abort());
  const errors = []; page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
  await page.goto((process.env.BASE || 'http://localhost:5173/') + '?nointro', { waitUntil: 'load' }); await page.waitForFunction(() => window.__sim && window.__sim.boat && window.__sim.boat.dbg && window.__sim.boat.dbg.crew && window.__sim.boat.dbg.crew.ready, null, { timeout: 30000 }); await page.waitForTimeout(1500);
  const winds = (process.argv[2] || '5,10,18').split(',').map(Number);
  const res = await page.evaluate((winds) => {
    const s = __sim, bt = s.boat, V3 = bt.root.position.constructor, d = bt.dbg;
    const boom = bt.rig.getChildTransformNodes(false).find(n => n.name === 'boom');
    const segDist = (p, a, b) => { const ab = b.subtract(a), t = Math.max(0, Math.min(1, V3.Dot(p.subtract(a), ab) / ab.lengthSquared())); return p.subtract(a.add(ab.scale(t))).length(); };
    const segSeg = (a, b, c, e) => { let m = 1e9; for (let i = 0; i <= 16; i++) { const p = V3.Lerp(a, b, i / 16); m = Math.min(m, segDist(p, c, e)); } return m; };
    const P = (o) => new V3(o.x, o.y, o.z);
    const probe = () => {
      bt.hull.computeWorldMatrix(true); boom.computeWorldMatrix(true);
      const inv = boom.getWorldMatrix().clone().invert(), hw = bt.hull.getWorldMatrix();
      const R = d.crew.joints, hip = P(R.hip), up = P(R.up), neck = P(R.neck);
      const chest = hip.add(up.scale(0.47)), head = chest.add(neck.scale(0.20));
      const toBoom = (p) => V3.TransformCoordinates(V3.TransformCoordinates(p, hw), inv);
      const hb = toBoom(head), cb = toBoom(chest);
      const piv = P(d.pivotHull), tip = P(d.tip);
      const out = { head: [hb.x, hb.y, hb.z], chest: [cb.x, cb.y, cb.z], extTorso: segSeg(piv, tip, hip, chest), extHead: segDist(head, piv, tip) };
      // кисть на удлинителе: насколько конец торчит за кистью
      let hand = 1e9, past = 0; for (const a of R.arms) { const h = P(a.c), dd = segDist(h, piv, tip); if (dd < hand) { hand = dd; past = tip.subtract(h).length(); } }
      out.handOff = hand; out.past = past; return out;
    };
    const report = [];
    const run = (name, sec, onStart) => {
      onStart && onStart();
      const r = { name, headHit: 0, sailCross: 0, minHeadBoom: 9, extTorsoMin: 9, extHeadMin: 9, handOffMax: 0, pastMax: 0, cap: 0, worst: null };
      let prev = null;
      for (let i = 0; i < sec * 60; i++) {
        s.warp(1 / 60); if (s.state.capsized) { r.cap++; continue; }
        const m = probe(), [x, y, z] = m.head;
        const inSpan = x < 0.15 && x > -2.85;                                   // вдоль гика (он уходит от мачты в −x)
        if (inSpan) { const dist = Math.hypot(Math.max(0, y), z) * (y > 0 ? 1 : 1); const tube = Math.hypot(y, z); r.minHeadBoom = Math.min(r.minHeadBoom, tube); if (tube < 0.15) { r.headHit++; r.worst = r.worst || { i, head: m.head.map(v => +v.toFixed(2)), boom: +s.state.boom.toFixed(0) }; } }
        // голова прошла сквозь плоскость паруса выше гика
        if (prev && inSpan && Math.sign(prev[2]) !== Math.sign(z) && Math.abs(z - prev[2]) < 0.5 && (y + prev[1]) / 2 > -0.10) { r.sailCross++; r.cross = r.cross || { i, y: +((y + prev[1]) / 2).toFixed(2), x: +x.toFixed(2) }; }
        prev = m.head;
        if (m.extTorso < r.extTorsoMin) { const p = d.crew.pose; r.we = { i, sw: +p.swap.toFixed(2), y: +p.y.toFixed(2), x: +p.x.toFixed(2), sgn: p.sgn, cy: +s.state.crewY.toFixed(2), near: +p.near.toFixed(2), boom: +s.state.boom.toFixed(0) }; } r.extTorsoMin = Math.min(r.extTorsoMin, m.extTorso); r.extHeadMin = Math.min(r.extHeadMin, m.extHead); r.handOffMax = Math.max(r.handOffMax, m.handOff); r.pastMax = Math.max(r.pastMax, m.past);
      }
      for (const k of ['minHeadBoom', 'extTorsoMin', 'extHeadMin', 'handOffMax', 'pastMax']) r[k] = +r[k].toFixed(3);
      report.push(r);
    };
    const c = s.ctl, st = s.state, click = () => document.getElementById('btn-tack').click();
    const course = (twa) => { const el = document.getElementById('heading'); el.value = Math.round((c.windFrom + twa + 360) % 360); el.dispatchEvent(new Event('input')); };
    c.gusts = false; c.autoSheet = true;
    for (const w of winds) {
      c.windSpeed = w;
      run(`${w} бейдевинд`, 12, () => course(50));
      run(`${w} оверштаг 1`, 9, click); run(`${w} оверштаг 2`, 9, click);
      run(`${w} галфвинд`, 8, () => course(-90));
      run(`${w} бакштаг`, 10, () => course(-150));
      run(`${w} фордевинд 1`, 9, click); run(`${w} фордевинд 2`, 9, click);
      run(`${w} чистый фордевинд`, 8, () => course(178));
    }
    return report;
  }, winds);
  for (const r of res) console.log(r.name.padEnd(22), 'голова в гик:', String(r.headHit).padStart(3), ' сквозь парус:', r.sailCross, ' до гика мин', r.minHeadBoom, '| удлинитель: до корпуса', r.extTorsoMin, 'до головы', r.extHeadMin, 'кисть мимо', r.handOffMax, 'торчит', r.pastMax, r.cap ? 'ОВЕРКИЛЬ ' + r.cap : '', r.worst ? JSON.stringify(r.worst) : '', r.extTorsoMin < 0.15 ? 'EXT ' + JSON.stringify(r.we) : '', r.cross ? 'cross ' + JSON.stringify(r.cross) : '');
  if (errors.length) console.log('ОШИБКИ', errors.join('\n'));
  await browser.close();
})();
