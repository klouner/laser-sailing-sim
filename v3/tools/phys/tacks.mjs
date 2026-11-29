import { createState, defaultControls, step, settleRig, norm180 } from '../../src/physics/physics.ts';
const DEG = Math.PI / 180;
for (const w of [4, 10, 18, 22, 25]) { const s = createState(), c = defaultControls(); c.gusts = true; c.windSpeed = w; c.autoSheet = true; s.heading = 316; s.vf = 2; s.gust.seed = 5; settleRig(s, c); let tgt = 316, o, stuck = 0, tacks = 0, ok = 0, t0 = 0;
  for (let i = 0; i < 400 * 120; i++) { const t = i / 120; const want = Math.floor(t / 25) % 2 ? 44 : 316; if (want !== tgt) { tgt = want; tacks++; t0 = t; }
    const e = norm180(tgt - s.heading); c.rudder = Math.abs(e) > 18 ? Math.sign(e) * Math.min(38, Math.atan2(Math.abs(s.yawRate) * DEG * 2.15, Math.max(0.3, s.vf)) / DEG + 12) : Math.max(-26, Math.min(26, e * 1.3 - s.yawRate * 0.4));
    if (s.vf < -0.05) c.rudder = -Math.sign(e || 1) * 30;
    o = step(s, c, 1 / 120); if (o.speedKn < 0.3) stuck += 1 / 120; if (t0 && Math.abs(e) < 8 && o.speedKn > 2) { ok++; t0 = 0; } }
  console.log(`ветер ${w}: поворотов ${tacks}, удачных ${ok}, стоял ${stuck.toFixed(0)} с из 400, переворотов ${s.capsizes}`); }
