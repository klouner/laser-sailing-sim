// Проверка пересечений матроса с лодкой: шверт, палуба и пол кокпита, гик, удлинитель румпеля.
// node audit.js [ветра через запятую]   BASE=http://localhost:5173/
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: [] }); const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.route(/sh38\.ru/, (r) => r.abort()); const errors = []; page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
  await page.goto((process.env.BASE || 'http://localhost:5173/') + '?nointro', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sim && window.__sim.boat && window.__sim.boat.dbg && window.__sim.boat.dbg.crew && window.__sim.boat.dbg.crew.ready, null, { timeout: 30000 }); await page.waitForTimeout(1500);
  const winds = (process.argv[2] || '4,9,16').split(',').map(Number);
  const res = await page.evaluate((winds) => {
    const s = __sim, bt = s.boat, V3 = bt.root.position.constructor, d = bt.dbg, g = d.shape, c = s.ctl, st = s.state;
    const boom = bt.rig.getChildTransformNodes(false).find(n => n.name === 'boom');
    const P = (o) => new V3(o.x, o.y, o.z);
    const segPt = (p, a, b) => { const ab = b.subtract(a), t = Math.max(0, Math.min(1, V3.Dot(p.subtract(a), ab) / (ab.lengthSquared() || 1))); return p.subtract(a.add(ab.scale(t))).length(); };
    const segSeg = (a, b, e, f) => { let m = 1e9; for (let i = 0; i <= 12; i++) { m = Math.min(m, segPt(V3.Lerp(a, b, i / 12), e, f), segPt(V3.Lerp(e, f, i / 12), a, b)); } return m; };
    const probe = () => {
      bt.hull.computeWorldMatrix(true); boom.computeWorldMatrix(true); d.board.computeWorldMatrix(true);
      const hw = bt.hull.getWorldMatrix(), ihw = hw.clone().invert(), toHull = (n, x, y, z) => V3.TransformCoordinates(V3.TransformCoordinates(new V3(x, y, z), n.getWorldMatrix()), ihw);
      const R = d.crew.joints, hip = P(R.hip), up = P(R.up), neck = P(R.neck), chest = hip.add(up.scale(0.47)), head = chest.add(neck.scale(0.20));
      const pts = { голова: [head, 0.11], грудь: [chest, 0.15], таз: [hip, 0.07] };
      R.arms.forEach((a, i) => { pts['локоть' + i] = [P(a.b), 0.045]; pts['кисть' + i] = [P(a.c), 0.045]; });
      R.legs.forEach((l, i) => { pts['колено' + i] = [P(l.b), 0.06]; pts['стопа' + i] = [P(l.c), 0.045]; });
      const out = {};
      // палуба и пол кокпита
      let deck = 0, deckWho = '';
      for (const k in pts) { const [p, r] = pts[k]; if (Math.abs(p.z) > 0.72 || p.x < -2.0 || p.x > 2.0) continue; const inC = g.cockpitSDF(p.x, p.z) < 0, lvl = inC ? g.floorAt(p.x) : g.deckAt(p.x); const pen = lvl + r - p.y; if (pen > deck) { deck = pen; deckWho = k + (inC ? ' в пол' : ' в палубу'); } }
      out.deck = deck; out.deckWho = deckWho;
      // шверт: пластина от кромки до кромки, над палубой торчит верх с ручкой
      const bTop = toHull(d.board, -0.18, 0.06, 0), bLow = toHull(d.board, -0.18 - 0.394 * 0.75, -0.75, 0), bF = toHull(d.board, 0, 0, 0), bA = toHull(d.board, -0.37, 0, 0);
      let brd = 9, brdWho = '';
      for (const k in pts) { const [p, r] = pts[k]; if (p.y < g.deckAt(p.x) - 0.02 && g.cockpitSDF(p.x, p.z) > 0) continue; const along = Math.max(segPt(p, bF.add(new V3(0, 0.06, 0)), bA.add(new V3(0, 0.06, 0))) , 0); const dz = Math.abs(p.z), inX = p.x > bA.x - 0.02 && p.x < bF.x + 0.02, topY = bF.y + 0.07; let dist; if (p.y < topY && p.y > g.deckAt(p.x) - 0.05) dist = inX ? dz : Math.hypot(dz, Math.min(Math.abs(p.x - bA.x), Math.abs(p.x - bF.x))); else dist = along; dist -= r + 0.02; if (dist < brd) { brd = dist; brdWho = k; } }
      out.board = brd; out.boardWho = brdWho;
      // гик против спины и рук
      const g0 = toHull(boom, 0, 0, 0), g1 = toHull(boom, -2.74, 0, 0);
      out.boomTorso = segSeg(g0, g1, hip, chest) - 0.17 - 0.03; let ba = 9; R.arms.forEach((a) => { ba = Math.min(ba, segSeg(g0, g1, P(a.a), P(a.b)), segSeg(g0, g1, P(a.b), P(a.c))); }); out.boomArm = ba - 0.05 - 0.03;
      // удлинитель против ног и предплечья другой руки
      const piv = P(d.pivotHull), tip = P(d.tip); let el = 9; R.legs.forEach((l) => { el = Math.min(el, segSeg(piv, tip, P(l.a), P(l.b)), segSeg(piv, tip, P(l.b), P(l.c))); }); out.extLeg = el - 0.075 - 0.013;
      out.extTorso = segSeg(piv, tip, hip, chest) - 0.17 - 0.013;
      return out;
    };
    const report = [];
    const run = (name, sec, onStart) => {
      onStart && onStart();
      const r = { name, deck: 0, board: 9, boomTorso: 9, boomArm: 9, extLeg: 9, extTorso: 9, n: 0 };
      for (let i = 0; i < sec * 60; i++) {
        s.warp(1 / 60); if (st.capsized) { r.cap = 1; continue; } if (i % 2) continue;
        const m = probe(); r.n++;
        if (m.deck > r.deck) { r.deck = m.deck; r.deckWho = m.deckWho; }
        if (m.board < r.board) { r.board = m.board; r.boardWho = m.boardWho; }
        for (const k of ['boomTorso', 'boomArm', 'extLeg', 'extTorso']) if (m[k] < r[k]) { r[k] = m[k]; if (k === 'extLeg' || k === 'boomTorso') r[k + 'At'] = { boom: Math.round(st.boom), cy: +st.crewY.toFixed(2), cx: +st.crewX.toFixed(2), near: +d.crew.pose.near.toFixed(2), sgn: d.crew.pose.sgn }; }
      }
      report.push(r);
    };
    const el = document.getElementById('heading'), click = () => document.getElementById('btn-tack').click();
    const course = (twa) => { el.value = Math.round((c.windFrom + twa + 360) % 360); el.dispatchEvent(new Event('input')); };
    c.gusts = false;
    for (const w of winds) {
      c.windSpeed = w; c.autoSheet = true;
      for (const twa of [45, 87, 130, 175]) run(`${w} уз курс ${twa} автошкот`, 8, () => course(twa));
      run(`${w} уз оверштаги`, 16, () => { course(50); s.warp(6); click(); setTimeout(() => {}, 0); });
      run(`${w} уз оверштаг обратно`, 9, click);
      run(`${w} уз фордевинды`, 9, () => { course(-150); s.warp(7); click(); }); run(`${w} уз фордевинд обратно`, 9, click);
      c.autoSheet = false;
      for (const sh of [90, 55, 25, 11]) { run(`${w} уз курс 87 шкот ${sh}`, 8, () => { c.sheet = sh; course(-87); }); }
      for (const sh of [90, 30]) { run(`${w} уз курс 150 шкот ${sh}`, 7, () => { c.sheet = sh; course(150); }); }
      c.autoSheet = true; c.autoHike = false;
      for (const cr of [-1, -0.4, 0, 0.4, 1]) run(`${w} уз курс 60 матрос ${cr}`, 6, () => { c.crew = cr; course(60); });
      c.crew = 0; c.autoHike = true;
    }
    return report;
  }, winds);
  const f = (v) => (v >= 0 ? ' ' : '') + v.toFixed(2);
  for (const r of res) { const bad = r.deck > 0.03 || r.board < -0.01 || r.boomTorso < -0.02 || r.boomArm < -0.02 || r.extLeg < -0.01 || r.extTorso < -0.02;
    console.log((bad ? '!! ' : '   ') + r.name.padEnd(30), 'палуба', f(-r.deck), (r.deck > 0.03 ? r.deckWho : '').padEnd(18), '| шверт', f(r.board), (r.board < -0.01 ? r.boardWho : '').padEnd(8), '| гик: спина', f(r.boomTorso), 'руки', f(r.boomArm), '| удл.: ноги', f(r.extLeg), 'корпус', f(r.extTorso), r.cap ? 'ОВЕРКИЛЬ' : '', r.extLeg < -0.01 ? JSON.stringify(r.extLegAt) : '', r.boomTorso < -0.02 ? 'гик ' + JSON.stringify(r.boomTorsoAt) : ''); }
  if (errors.length) console.log('ОШИБКИ', errors.join('\n'));
  await browser.close();
})().catch(e => { console.log('ОШИБКА', e.message.slice(0, 400)); process.exit(1); });
