// Матрос: расчёт поз; саму фигуру ставит скелет модели из Blender. Позы перенесены из первой версии тренажёра без изменений в логике:
// посадка по положению центра тяжести из физики, откренивание, пригибание под гиком, переход на другой борт,
// перехват рук после поворота. От графического движка модуль не зависит: наружу отдаются массивы вершин.
import { V3, clamp, smoothstep, DEG } from '../app/vec.js';
// Длины звеньев, на которые рассчитаны позы; фигуру ставит скелет модели (gfx/sailorRig), он доводит кисти и стопы до целей сам
export const THIGH = 0.44, SHIN = 0.43, ARM1 = 0.30, ARM2 = 0.28, NECK_T = 0.47;

// Кисть не дальше вытянутой руки: цель подтягивается к плечу
function clampReach(shoulder, hand, reach) {
  const dx = hand.x - shoulder.x, dy = hand.y - shoulder.y, dz = hand.z - shoulder.z, L = Math.hypot(dx, dy, dz);
  if (L > reach) { const k = reach / L; hand.set(shoulder.x + dx * k, shoulder.y + dy * k, shoulder.z + dz * k); }
}
// Двухзвенная конечность: по двум концам и длинам звеньев найти сустав, отогнутый в сторону pole
const _ax = new V3(), _pp = new V3();
function solveElbow(a, b, l1, l2, pole, out) {
  _ax.subVectors(b, a); const d = clamp(_ax.length(), 1e-4, l1 + l2 - 1e-4); _ax.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _pp.copy(pole).addScaledVector(_ax, -pole.dot(_ax)); if (_pp.lengthSq() < 1e-8) _pp.set(0, 1, 0); _pp.normalize();
  return out.copy(a).addScaledVector(_ax, x).addScaledVector(_pp, h);
}

// Ближайшие точки двух отрезков p→p+d·len и a→b; результат в o1, o2, возвращает расстояние
const _d2 = new V3(), _r = new V3();
function segSeg(p, d, len, a, b, o1, o2) {
  _d2.subVectors(b, a); _r.subVectors(p, a);
  const A = len * len, E = _d2.lengthSq(), F = _d2.dot(_r), C = d.dot(_r) * len, Bq = d.dot(_d2) * len, den = A * E - Bq * Bq;
  let sN = den > 1e-9 ? clamp((Bq * F - C * E) / den, 0, 1) : 0, tN = E > 1e-9 ? clamp((Bq * sN + F) / E, 0, 1) : 0;
  sN = clamp((Bq * tN - C) / A, 0, 1);
  o1.copy(p).addScaledVector(d, sN * len); o2.copy(a).addScaledVector(_d2, tN);
  return o1.distanceTo(o2);
}

// g — геометрия лодки: { deckAt, cockpitHalfWidth, cockpitSDF, COCKPIT, FLOOR_Y }
// body — приёмник позы: { begin(), torso(...), arm(...), leg(...) }; в версии 3 это запись суставов для скелета
export function createSailor(g, body) {
  const SS = { y: -0.5, x: -0.35, theta: 0.4, crouch: 0, sgn: 0, flip: 0, swap: 1, duck: 0, near: 0, low: 1, evade: 0, back: 0,
    capOn: false, capT: 0, cq: 0, wx: 0, ws: 0, tx: 1, ts: 0, go: 0, stroke: 0, fall: new V3() };
  const P = {
    hip: new V3(), ax: new V3(1, 0, 0), neck: new V3(0, 1, 0), aim: new V3(), shoulder: new V3(), headP: new V3(), knee: new V3(), tmp: new V3(),
    elbowA: new V3(), handA: new V3(), elbowB: new V3(), handB: new V3(),
  };
  const pool = []; let pi = 0;
  const tv = () => (pool[pi] || (pool[pi] = new V3()), pool[pi++]);
  const Yax = new V3(0, 1, 0);
  const legs = [{ a: new V3(), b: new V3(), c: new V3() }, { a: new V3(), b: new V3(), c: new V3() }];     // ноги этого кадра: их обходит удлинитель румпеля
  // результат кадра: куда поставить голову, куда смотрит удлинитель румпеля, где конец шкота в руке
  const res = { head: new V3(), headYaw: 0, headTilt: 0, headRoll: 0, extTip: new V3(), sheetEnd: new V3(), sheetSag: 0, inWater: false };
  let firstPerson = false;

  // c: { mastBase, goose, boomEnd, BOOM_L, boardUp, boardAft, pivotHull, blockTop, boomBlockMid, extLen, ease, slack, heel, lift, keelY, halfBeam, boardX, boardRake, boardTopY, rightClimb }
  // Оверкиль по-настоящему: матрос падает в воду у кокпита, обплывает корму, берётся за шверт, подтягивается на него,
  // встаёт, держась за борт, откидывается; лодка идёт вверх, он перешагивает через борт и садится. Чтобы развернуть лодку
  // носом к ветру, плывёт к носу и тянет его. Всё считается в осях лодки; верх и вода берутся по её настоящему положению.
  const ROUTE = [[-1.0, -0.78], [-2.05, -0.72], [-2.65, 0.0], [-1.95, 0.8], [-0.36, 1.02], [1.3, 0.98], [2.5, 0.55], [2.62, 0.0]], RLEN = [0];
  for (let i = 1; i < ROUTE.length; i++) RLEN.push(RLEN[i - 1] + Math.hypot(ROUTE[i][0] - ROUTE[i - 1][0], ROUTE[i][1] - ROUTE[i - 1][1]));
  const AT_BOARD = 4, AT_BOW = 7;
  const mkKey = () => ({ hip: new V3(), dir: new V3(), front: new V3(), hand: [new V3(), new V3()], foot: [new V3(), new V3()], knee: new V3(), elbow: new V3() });
  const K = { a: mkKey(), b: mkKey(), out: mkKey() };
  const mixKey = (o, a, b, t) => {
    o.hip.copy(a.hip).lerp(b.hip, t); o.dir.copy(a.dir).lerp(b.dir, t); o.front.copy(a.front).lerp(b.front, t); o.knee.copy(a.knee).lerp(b.knee, t); o.elbow.copy(a.elbow).lerp(b.elbow, t);
    for (let i = 0; i < 2; i++) { o.hand[i].copy(a.hand[i]).lerp(b.hand[i], t); o.foot[i].copy(a.foot[i]).lerp(b.foot[i], t); }
    return o;
  };
  const copyKey = (o, a) => mixKey(o, a, a, 0);
  const bez = (o, a, c1, b, u) => o.set((1 - u) * (1 - u) * a.x + 2 * u * (1 - u) * c1.x + u * u * b.x, (1 - u) * (1 - u) * a.y + 2 * u * (1 - u) * c1.y + u * u * b.y, (1 - u) * (1 - u) * a.z + 2 * u * (1 - u) * c1.z + u * u * b.z);
  function capsizePose(state, dt, c) {
    pi = 0;
    const h = (c.heel === undefined ? state.heel : c.heel) * DEG, cs = Math.sign(state.heel) || 1, lift = c.lift || 0, aDeg = Math.abs(h) / DEG;
    const up = tv().set(0, Math.cos(h), Math.sin(h));                          // мировой верх в осях лодки
    const bd = tv().set(0, -Math.sin(h), Math.cos(h)).multiplyScalar(cs);      // горизонталь от палубы к днищу и шверту
    const at = (o, x, sAway, hgt) => o.set(x, 0, 0).addScaledVector(bd, sAway).addScaledVector(up, hgt - lift);   // hgt — высота над водой
    const keelY = c.keelY === undefined ? -0.16 : c.keelY, rake = c.boardRake || 0.394, halfBeam = c.halfBeam || 0.69;
    const xk = (c.boardX ? (c.boardX[0] + c.boardX[1]) / 2 : 0.13) - rake * ((c.boardTopY || 0.4) - keelY) + rake * (c.boardUp || 0) * 0;
    // точка на верхней стороне шверта: sB — расстояние от диаметральной плоскости, dx — вдоль лодки
    const brd = (o, sB, dx) => o.set(xk - rake * (sB + keelY) + dx, -sB, cs * 0.02);
    const hBoard = lift + brd(tv(), 0.45, 0).dot(up);                           // высота шверта над водой
    if (!SS.capOn || state.capsized < SS.capT) { SS.capOn = true; SS.cq = 0; SS.stroke = 0; SS.go = 0; SS.fall.copy(P.hip); SS.wx = ROUTE[0][0]; SS.ws = ROUTE[0][1]; SS.tx = -1; SS.ts = 0; }
    SS.capT = state.capsized;
    const righting = state.righting > 0, climbT = Math.max(0.6, c.rightClimb || 0);
    const mount = righting ? clamp(state.righting / climbT, 0, 1) : 0;
    // ---- путь по воде ----
    const goal = c.swim && !righting ? RLEN[AT_BOW] : RLEN[AT_BOARD], vSwim = state.capsized < 0.6 ? 0 : righting ? 3.5 : 1.15;
    const dq = clamp(goal - SS.cq, -vSwim * dt, vSwim * dt); SS.cq += dq;
    const moving = Math.abs(goal - SS.cq) > 0.03 ? 1 : 0;
    let i = 0; while (i < ROUTE.length - 2 && RLEN[i + 1] < SS.cq) i++;
    const f = clamp((SS.cq - RLEN[i]) / (RLEN[i + 1] - RLEN[i]), 0, 1), A = ROUTE[i], Bn = ROUTE[i + 1];
    let tx = Bn[0] - A[0], ts = Bn[1] - A[1]; const tl = Math.hypot(tx, ts) || 1; tx /= tl; ts /= tl; if (goal < SS.cq) { tx = -tx; ts = -ts; }
    if (!moving) { if (SS.cq > RLEN[AT_BOARD] + 0.5) { tx = -1; ts = 0; } else { tx = 0; ts = -1; } }      // на месте: лицом к носу лодки или к днищу
    const kq = Math.min(1, dt * 5);
    SS.wx += (A[0] + (Bn[0] - A[0]) * f - SS.wx) * kq; SS.ws += (A[1] + (Bn[1] - A[1]) * f - SS.ws) * kq;
    SS.tx += (tx - SS.tx) * kq; SS.ts += (ts - SS.ts) * kq; SS.go += (moving - SS.go) * Math.min(1, dt * 4);
    if (moving) SS.stroke += dt * 5.4;
    const fwd = tv().set(SS.tx, 0, 0).addScaledVector(bd, SS.ts).normalize(), lat = tv().crossVectors(up, fwd).normalize();
    const atBow = SS.cq > RLEN[AT_BOARD] + 0.5;
    // ---- плывёт: брасс ----
    const swim = K.a, st = SS.stroke, pull = Math.max(0, Math.sin(st)), kick = Math.max(0, Math.sin(st + 2.2));
    at(swim.hip, SS.wx, SS.ws, -0.25 + 0.03 * Math.sin(st)); swim.dir.copy(fwd).multiplyScalar(0.9).addScaledVector(up, 0.44).normalize();
    swim.front.copy(up).multiplyScalar(-0.9).addScaledVector(fwd, 0.44); swim.knee.copy(up).multiplyScalar(-1).addScaledVector(fwd, 0.4); swim.elbow.copy(up).multiplyScalar(-1);
    for (let j = 0; j < 2; j++) {
      const sg = j ? 1 : -1;
      swim.hand[j].copy(swim.hip).addScaledVector(swim.dir, 0.46).addScaledVector(fwd, 0.14 + 0.36 * (0.5 + 0.5 * Math.cos(st))).addScaledVector(lat, sg * (0.10 + 0.27 * pull)).addScaledVector(up, -0.03 - 0.10 * pull);
      swim.foot[j].copy(swim.hip).addScaledVector(fwd, -(0.80 - 0.26 * kick)).addScaledVector(lat, sg * (0.10 + 0.20 * kick)).addScaledVector(up, -0.20);
    }
    // ---- держится на месте: за шверт или за нос ----
    const hold = K.b, bob = 0.03 * Math.sin(state.capsized * 2.3);
    at(hold.hip, SS.wx, SS.ws, -0.40 + bob); hold.dir.copy(up).multiplyScalar(0.96).addScaledVector(fwd, 0.26).normalize();
    hold.front.copy(fwd); hold.knee.copy(fwd).addScaledVector(up, -0.3); hold.elbow.copy(up).multiplyScalar(-1).addScaledVector(fwd, -0.3);
    for (let j = 0; j < 2; j++) {
      const sg = j ? 1 : -1;
      if (atBow) hold.hand[j].set(2.08, 0.40, 0).addScaledVector(up, 0.02).addScaledVector(bd, sg * 0.10); else brd(hold.hand[j], 0.56, sg * 0.12);
      hold.foot[j].copy(hold.hip).addScaledVector(up, -0.78).addScaledVector(lat, sg * 0.12).addScaledVector(fwd, 0.10 + 0.08 * Math.sin(state.capsized * 3 + j * 3));
    }
    const pose = mixKey(K.out, hold, swim, smoothstep(SS.go, 0.15, 0.85));
    // первые доли секунды: с борта в воду
    if (state.capsized < 0.9) { const u = smoothstep(state.capsized, 0.05, 0.9); pose.hip.lerp(SS.fall, 1 - u); }
    // ---- забирается на шверт ----
    const gunw = (o, dx) => o.set(xk - 0.10 + dx, 0.33, cs * (halfBeam - 0.03));
    if (mount > 0) {
      const k1 = K.a, k2 = K.b, xb = xk - rake * (0.5 + keelY);
      // грудью на шверте, ноги в воде
      at(k1.hip, xb - 0.05, 1.0, hBoard - 0.20); k1.dir.copy(bd).multiplyScalar(-0.8).addScaledVector(up, 0.6).normalize(); k1.front.copy(bd).multiplyScalar(-0.6).addScaledVector(up, -0.8);
      k1.knee.copy(bd).multiplyScalar(-1).addScaledVector(up, -0.4); k1.elbow.copy(up).multiplyScalar(-1).addScaledVector(bd, 0.5);
      for (let j = 0; j < 2; j++) { const sg = j ? 1 : -1; brd(k1.hand[j], 0.26, sg * 0.13); k1.foot[j].copy(k1.hip).addScaledVector(up, -0.72).addScaledVector(bd, 0.22).addScaledVector(fwd.set(1, 0, 0), sg * 0.12); }
      // на коленях на шверте, руки тянутся к борту
      at(k2.hip, xb, 0.64, hBoard + 0.30); k2.dir.copy(bd).multiplyScalar(-0.6).addScaledVector(up, 0.8).normalize(); k2.front.copy(bd).multiplyScalar(-0.8).addScaledVector(up, -0.6);
      k2.knee.copy(bd).multiplyScalar(-1).addScaledVector(up, 0.1); k2.elbow.copy(up).multiplyScalar(-1).addScaledVector(bd, 0.4);
      for (let j = 0; j < 2; j++) { const sg = j ? 1 : -1; gunw(k2.hand[j], sg * 0.2); brd(k2.foot[j], 0.80, sg * 0.09).addScaledVector(up, 0.06); }
      const u1 = smoothstep(mount, 0.0, 0.42), u2 = smoothstep(mount, 0.40, 0.72), u3 = smoothstep(mount, 0.68, 1.0);
      mixKey(pose, pose, k1, u1); mixKey(K.a, pose, k2, u2); copyKey(pose, K.a);
      // стоит на шверте, присев, держится за борт; затем откидывается назад
      const k3 = K.b, lean = righting ? smoothstep(state.righting, climbT, climbT + 0.9) : 0;
      at(k3.hip, xb + 0.02, 0.66 + 0.14 * lean, hBoard + 0.55 - 0.03 * lean); k3.dir.copy(bd).multiplyScalar(-0.78 - 0.06 * lean).addScaledVector(up, 0.62 - 0.08 * lean).normalize(); k3.front.copy(bd).multiplyScalar(-0.62).addScaledVector(up, -0.78);
      k3.knee.copy(bd).multiplyScalar(-1).addScaledVector(up, 0.5); k3.elbow.copy(up).multiplyScalar(-1);
      for (let j = 0; j < 2; j++) { const sg = j ? 1 : -1; gunw(k3.hand[j], sg * 0.2); brd(k3.foot[j], 0.36, sg * 0.11).addScaledVector(up, 0.075); }
      mixKey(K.a, pose, k3, u3); copyKey(pose, K.a);
      // лодка пошла вверх: через борт в кокпит и на место
      if (mount >= 1) {
        const k4 = K.a, k5 = K.b, uOver = smoothstep(aDeg, 76, 50), uSit = smoothstep(aDeg, 46, 14), zc = tv().set(0, 0, cs), sx = -0.34, dy = g.deckAt(sx), fy = g.FLOOR_Y + 0.075;
        // верхом на борту
        k4.hip.set(-0.30, 0.33 + 0.13, cs * 0.60); k4.dir.set(0.05, 0.62, -cs * 0.42).addScaledVector(up, 0.5).normalize(); k4.front.set(0.2, -0.3, -cs).addScaledVector(up, 0); k4.knee.set(0.3, 1, 0); k4.elbow.set(-0.2, -1, cs * 0.4);
        k4.hand[0].set(-0.42, 0.34, cs * 0.28); k4.hand[1].set(-0.08, 0.36, cs * 0.30);
        k4.foot[0].set(-0.48, fy, cs * 0.10); k4.foot[1].set(-0.16, 0.10, cs * 0.74);
        // сел на борт, ноги в кокпите
        k5.hip.set(sx, dy + 0.07, cs * 0.50); k5.dir.set(-0.05, 0.97, cs * 0.24).normalize(); k5.front.set(0, 0, -cs); k5.knee.set(0, 1, cs * 0.2); k5.elbow.set(-0.3, -1, 0);
        k5.hand[0].set(sx - 0.2, dy + 0.22, cs * 0.24); k5.hand[1].set(sx + 0.32, dy + 0.34, cs * 0.42);
        k5.foot[0].set(sx - 0.14, fy, -cs * 0.08); k5.foot[1].set(sx + 0.20, fy, -cs * 0.08);
        const from = copyKey(mkKeyTmp, pose);
        mixKey(pose, from, k4, uOver);
        // ноги и таз идут вокруг борта, а не сквозь корпус
        const ctl1 = tv().set(-0.3, 0.80, cs * 1.9);
        bez(pose.foot[0], from.foot[0], ctl1, k4.foot[0], smoothstep(aDeg, 74, 56)); bez(pose.foot[1], from.foot[1], ctl1, k4.foot[1], smoothstep(aDeg, 68, 48) * 0.999);
        pose.hip.addScaledVector(zc, 0.22 * Math.sin(Math.PI * uOver));
        if (uSit > 0) { const f2 = copyKey(mkKeyTmp2, pose); mixKey(pose, f2, k5, uSit); bez(pose.foot[1], f2.foot[1], tv().set(-0.1, 0.62, cs * 0.80), k5.foot[1], uSit); }
      }
    }
    // ---- постановка ----
    const hip = P.hip.copy(pose.hip), dir = P.tmp.copy(pose.dir).normalize();
    const front = tv().copy(pose.front); front.addScaledVector(dir, -front.dot(dir)).normalize();
    const ax = P.ax.crossVectors(dir, front).normalize();                         // линия плеч
    P.shoulder.copy(hip).addScaledVector(dir, 0.46);
    const neck = P.neck.copy(dir).lerp(up, 0.6 * (mount >= 1 ? smoothstep(aDeg, 30, 70) : 1)).normalize();
    body.begin(); body.torso(hip, dir, ax, false, neck, front, 0.02);
    res.head.copy(hip).addScaledVector(dir, NECK_T).addScaledVector(neck, 0.655 - NECK_T);
    res.headYaw = Math.atan2(-front.z, front.x); res.headTilt = 0.12; res.headRoll = 0; res.inWater = mount < 0.4;
    for (let j = 0; j < 2; j++) {
      const o = j ? 0.165 : -0.165, sh = tv().copy(P.shoulder).addScaledVector(ax, o), hj = tv().copy(hip).addScaledVector(ax, o * 0.6), hd = j ? P.handB : P.handA, ft = tv().copy(pose.foot[j]);
      hd.copy(pose.hand[j]); clampReach(sh, hd, ARM1 + ARM2 - 0.02); clampReach(hj, ft, THIGH + SHIN - 0.02);
      const el = solveElbow(sh, hd, ARM1, ARM2, pose.elbow, j ? P.elbowB : P.elbowA);
      body.arm(j, sh, el, hd, ax, false, ax);
      solveElbow(hj, ft, THIGH, SHIN, pose.knee, P.knee);
      body.leg(j, hj, P.knee, ft, tv().copy(ft).addScaledVector(front, 0.17).addScaledVector(dir, mount > 0.6 ? 0 : -0.08), pose.knee);
    }
    // после подъёма матрос сидит на том борту, через который влез
    SS.sgn = cs; SS.y = cs * 0.5; SS.x = -0.34; SS.crouch = 0; SS.swap = 1; SS.flip = 0; SS.duck = 0; SS.near = 0; SS.theta = 0.25;
    res.extTip.copy(c.pivotHull); res.extTip.x += c.extLen * 0.7; res.extTip.y += 0.05; res.sheetEnd.copy(c.blockTop);
    return res;
  }
  const mkKeyTmp = mkKey(), mkKeyTmp2 = mkKey();

  function update(state, dt, out, c) {
    if (state.capsized > 0 && Math.abs(state.heel) > 42) return capsizePose(state, dt, c);
    SS.capOn = false;
    res.headRoll = 0; res.inWater = false;
    pi = 0;
    const k = Math.min(1, dt * 3);
    const twa = out ? out.twaAbs : 90, spd = state.vf;
    const ay = Math.abs(state.crewY), hike = Math.min(1, Math.max(0, (ay - 0.45) / 0.5));
    const planing = Math.min(1, Math.max(0, (spd - 2.4) / 1.5));
    let tx = twa < 95 ? -0.2 - 0.25 * hike : twa < 150 ? -0.4 - 0.4 * planing : -0.3 - 0.3 * planing;   // на попутных и в глиссировании — в корму
    if (state.crewX !== undefined) tx = state.crewX;      // где сидеть вдоль лодки, решает физика: от посадки зависят дифферент и ход
    if (c.boardUp > 0.06) tx = Math.min(tx, -0.5);     // шверт приподнят: матрос сидит дальше от него
    // Матрос всегда сидит на борту: в слабый ветер на внутренней кромке, ноги в кокпите, корпус наклонён внутрь;
    // чем свежее, тем дальше наружу. По центру он оказывается только на миг, когда переходит на другой борт.
    const edge = g.cockpitHalfWidth(SS.x) + 0.03;
    const seat = Math.max(edge, 0.46 + 0.22 * hike);
    const ttheta = ay <= 0.45 ? -0.30 + 0.68 * (ay / 0.45) : 0.38 + 1.07 * hike;
    let wantSide = SS.sgn || state.side || 1;
    if (ay > 0.18) wantSide = Math.sign(state.crewY); else if (ay < 0.06) wantSide = state.side || wantSide;
    if (!SS.sgn) SS.sgn = wantSide;
    // гик летит на сторону матроса: он уходит под него на другой борт сразу, не дожидаясь, пока лодка накренится
    if (SS.evade > 0) { SS.evade -= dt; if (SS.evade > 0 && ay < 0.6) wantSide = SS.evadeSide; }
    if (wantSide !== SS.sgn) { SS.flip += dt; if (SS.flip > (SS.evade > 0 ? 0.02 : 0.3)) { SS.sgn = wantSide; SS.flip = 0; SS.swap = 0; } } else SS.flip = 0;
    SS.x += (tx - SS.x) * k; SS.theta += (ttheta - SS.theta) * Math.min(1, dt * 8);
    const dyS = (SS.sgn * seat - SS.y) * Math.min(1, dt * 14), maxS = 1.7 * dt;   // переход на другой борт занимает около полсекунды
    SS.y += Math.max(-maxS, Math.min(maxS, dyS));
    const sv = clamp(SS.y / (edge * 0.85), -1, 1);                  // на каком борту сидит; при переходе плавно проходит через ноль
    SS.crouch += ((1 - Math.abs(sv)) - SS.crouch) * Math.min(1, dt * 12);
    const crouch0 = SS.crouch;
    // переходит через кокпит перед румпелем: у самой кормы на пути стоит его конец с шарниром
    // Сидит не ближе ладони к шарниру румпеля и не вплотную к передней стенке кокпита: ногам нужно место.
    // Пригибаясь под гик и переходя на другой борт, сдвигается к середине кокпита: впереди шверт, блок шкота и сам шкот.
    const xF = g.COCKPIT.xFront, sx0 = clamp(SS.x, c.pivotHull.x + 0.22, xF - 0.30);
    SS.back += (Math.max(crouch0, SS.near) - SS.back) * Math.min(1, dt * 7);
    const sx = sx0 - SS.back * Math.max(0, sx0 - (xF - 0.72));
    const h = Math.min(1, Math.max(0, (SS.theta - 0.38) / 1.07));   // степень откренивания 0..1
    const dy = g.deckAt(sx), lateral = SS.y, crouch = SS.crouch, floorY = g.FLOOR_Y;
    // Переход на другой борт: матрос разворачивается лицом к носу, пригибается под гик и проходит через кокпит
    P.hip.set(sx, dy + 0.07 - (0.03 + 0.15 * SS.near) * crouch, lateral);       // под гиком в кокпите приседает ниже
    const theta = SS.theta * (1 - crouch) + 0.1 * crouch;
    const dir = P.tmp.set(-0.06 + 1.5 * crouch, Math.cos(theta), sv * Math.sin(theta)).normalize();
    // Гик проходит ниже головы сидящего матроса, выше гика парус. Под гик пригибаются грудью к коленям, лицом к носу.
    // Смотрим, где гик сейчас и где будет через 0,15–0,45 с, и где голова: сейчас и там, куда матрос пересаживается.
    {
      const G = c.goose, E = c.boomEnd, bx = E.x - G.x, bz = E.z - G.z, hl = Math.hypot(bx, bz) || 1, slope = (E.y - G.y) / hl;
      const xHead = P.hip.x + 0.1;
      // сидя рядом с гиком, матрос не лезет под него головой: корпус отклоняется от плоскости паруса
      if (Math.abs(sv) > 0.8) {
        const rx = xHead - G.x, rz = P.hip.z + dir.z * 0.6 - G.z, along = (rx * bx + rz * bz) / hl, lat = (-rx * bz + rz * bx) / hl;
        if (along > 0.05 && along < c.BOOM_L + 0.15 && Math.abs(lat) < 0.5 && Math.abs(state.boomRate) < 40) { dir.z += Math.sign(lat || sv) * Math.sign(bx || -1) * (0.5 - Math.abs(lat)) / 0.6; dir.normalize(); }
      }
      const zNow = P.hip.z + dir.z * 0.6, zGoal = SS.sgn * seat * 0.85;
      let near = 0, low = 9, side0 = 0, cross = 0;
      for (let i = 0; i < 4; i++) {
        const rate = Math.abs(state.boomRate) > 35 ? state.boomRate : 0;                // в слабый ветер гик покачивается: это не перелёт
        const a = clamp(rate * DEG * 0.15 * i, -2.6, 2.6), ca = Math.cos(a), sa = Math.sin(a);
        const dx = (bx * ca + bz * sa) / hl, dz = (-bx * sa + bz * ca) / hl;
        for (let j = 0; j < 4; j++) {
          const hz = j & 1 ? zGoal : zNow, hx = xHead + (j & 2 ? 0.45 : 0);
          const rx = hx - G.x, rz = hz - G.z, along = rx * dx + rz * dz, lat = -rx * dz + rz * dx;
          if (along < 0.05 || along > c.BOOM_L + 0.15) continue;
          if (i === 0 && j === 0) side0 = Math.sign(lat);
          const over = side0 !== 0 && Math.sign(lat) !== side0;
          const hit = over ? 1 : 1 - smoothstep(Math.abs(lat), 0.34, 0.62);
          if (over && j === 0) cross = 1;                              // гик сам перейдёт через голову
          if (hit > 0) { near = Math.max(near, hit); low = Math.min(low, G.y + slope * along); }
        }
      }
      if (cross && SS.evade <= 0 && Math.abs(sv) > 0.6 && ay < 0.6) { SS.evade = 1.6; SS.evadeSide = -SS.sgn; }
      SS.near += (near - SS.near) * Math.min(1, dt * (near > SS.near ? 20 : 3.5));
      if (near > 0.02 && low < 8) SS.low = near > 0.9 ? low : Math.min(SS.low, low); else if (SS.near < 0.03) SS.low = 9;
      SS.duck = SS.near;
      if (SS.near > 0.01 && SS.low < 8) {
        const yT = clamp((SS.low - 0.14 - 0.13 - P.hip.y) / 0.655, 0.16, 1);     // какая высота корпуса остаётся под гиком
        if (dir.y > yT) { const t = tv().set(Math.sqrt(1 - yT * yT), yT, 0); dir.lerp(t, smoothstep(SS.near, 0, 0.8)).normalize(); }
      }
    }
    // поднятый шверт стоит перед кокпитом: наклоняясь вперёд, матрос не достаёт до него головой
    if (c.boardUp > 0.06) {
      const maxX = (c.boardAft - 0.14 - P.hip.x) / 0.655;
      if (dir.x > maxX) { dir.x = Math.max(0, maxX); dir.normalize(); }
    }
    const duckK = smoothstep(SS.near, 0.05, 0.7);
    P.shoulder.copy(P.hip).addScaledVector(dir, 0.46);
    // Шея: когда корпус лежит за бортом или наклонён вперёд, голова поднята и смотрит вперёд
    const lift = Math.max(h * (1 - crouch), crouch) * (1 - duckK);
    const neck = P.neck.copy(dir); neck.x += (0.2 * h - 0.25 * crouch) * lift; neck.y += 0.85 * lift; neck.z -= sv * 0.3 * h * (1 - crouch); neck.normalize();
    P.headP.copy(P.hip).addScaledVector(dir, NECK_T).addScaledVector(neck, 0.655 - NECK_T); P.headP.x += 0.03; P.headP.z -= sv * 0.03 * (1 - h);
    // Линия плеч: сидя — вдоль лодки, при переходе — поперёк
    const before = SS.y * SS.sgn < 0, cAx = 1 - Math.abs(sv), face = Math.max(cAx, duckK);     // пригибаясь, разворачивается грудью к носу
    const ax = P.ax.set(1 - face, 0, (before ? -1 : 1) * face * SS.sgn).normalize();
    body.begin();
    // грудь смотрит внутрь лодки, при переходе — к носу
    const front = tv().set(face, 0, (before ? SS.sgn : -SS.sgn) * (1 - face) - 1e-4 * SS.sgn);
    body.torso(P.hip, dir, ax, firstPerson, neck, front, 0.018 + 0.045 * h * (1 - crouch) + 0.03 * crouch);
    res.head.copy(P.headP); res.headYaw = sv * 0.35 * (1 - h * 0.4); res.headTilt = 0.02 + 0.1 * h;
    const shA = tv().copy(P.shoulder).addScaledVector(ax, -0.165); shA.y -= 0.02; shA.z += sv * 0.02;      // заднее плечо
    const shB = tv().copy(P.shoulder).addScaledVector(ax, 0.165); shB.y -= 0.02; shB.z += sv * 0.02;       // переднее
    // ноги: стопы под ремнём откренивания, колено сгибается вверх; чем дальше матрос вывешивается, тем прямее ноги
    const toeA = 0.5 * (1 - crouch), toeS = sv >= 0 ? -1 : 1;
    const half = g.cockpitHalfWidth(sx) - 0.1;
    let li = 0;
    for (const off of [0.12, -0.12]) {
      const leg = Math.sign(off) * (before ? -1 : 1) * SS.sgn;
      const poleLeg = tv().set(0.6 * crouch, 1 - 0.45 * crouch, sv * 0.25 * (1 - crouch) + leg * 1.1 * crouch);
      const hipJ = tv().copy(P.hip).addScaledVector(ax, off * 0.85); hipJ.y -= 0.03; hipJ.z -= sv * 0.07;
      const ftZ = clamp(lateral - sv * 0.62, -0.13, 0.13) - sv * 0.02 * (1 - crouch);
      const ft = tv().set(sx + off * 1.25 * (1 - crouch) + 0.05 + 0.08 * crouch, floorY + 0.075, ftZ * (1 - crouch) + clamp(lateral + leg * 0.3, -half, half) * crouch);
      ft.x = clamp(ft.x, g.COCKPIT.xBack + 0.12, xF - 0.14);              // стопы внутри кокпита, а не в его стенке
      clampReach(hipJ, ft, THIGH + SHIN - 0.015);
      solveElbow(hipJ, ft, THIGH, SHIN, poleLeg, P.knee);
      // колено не ниже палубы: бедро лежит на борту
      const deckK = g.deckAt(P.knee.x) + (g.cockpitSDF(P.knee.x, P.knee.z) < 0 ? -g.COCKPIT.depth : 0) + 0.085;
      if (P.knee.y < deckK) P.knee.y = deckK;
      const toe = tv().set(ft.x + 0.19 * crouch, ft.y + Math.sin(toeA) * 0.19 * (1 - crouch), ft.z + toeS * Math.cos(toeA) * 0.19 * (1 - crouch));
      legs[li].a.copy(hipJ); legs[li].b.copy(P.knee); legs[li].c.copy(ft);
      body.leg(li++, hipJ, P.knee, ft, toe, poleLeg);
    }
    // руки
    const REACH = ARM1 + ARM2 - 0.02, run = twa >= 150, sm = (e0, e1, x) => smoothstep(x, e0, e1);
    const pivotHull = c.pivotHull, EXT_LEN = c.extLen;
    // Обычный хват: задняя рука держит удлинитель румпеля перед собой, у живота
    const fn = Math.sin(theta), fc = Math.cos(theta);
    // Удлинитель держат поперёк груди: кисть перед грудью, ближе к переднему плечу, конец удлинителя у этого плеча.
    // Куда смотрит грудь: внутрь лодки, а когда корпус лежит за бортом — вверх.
    const chestN = tv().copy(front).addScaledVector(dir, -front.dot(dir)), upP = tv().copy(Yax).addScaledVector(dir, -dir.y);
    chestN.addScaledVector(upP, Math.max(0, 1 - chestN.length())).normalize();
    // в виде из кокпита удлинитель держится ниже, у живота: иначе его конец стоит прямо перед глазами
    const fp = firstPerson ? 1 : 0;
    const frontT = tv().copy(P.hip).addScaledVector(dir, 0.36 - 0.14 * fp).addScaledVector(chestN, 0.25 + 0.03 * fp).addScaledVector(ax, 0.07);
    frontT.x = Math.max(frontT.x, pivotHull.x + 0.32);     // сидя у самой кормы, руку держит впереди шарнира: удлинитель смотрит вперёд, а не в бок матросу
    // передняя рука: шкот; на фордевинде — участок шкота от блока к гику
    const sheetN = tv();
    if (run) { const bm = tv().copy(c.boomBlockMid).rotY(c.boomRot).add(c.mastBase); sheetN.copy(c.blockTop).lerp(bm, 0.3); }
    else sheetN.set(sx + 0.35, dy + 0.36 - 0.1 * h, lateral - sv * 0.05 + sv * 0.1 * h);
    // При переходе: удлинитель за спиной, со стороны нового борта; шкот в другой руке впереди
    const crossT = tv().set(sx - 0.28, P.hip.y + 0.2, lateral + SS.sgn * 0.25);
    const crossS = tv().set(sx + 0.35, dy + 0.3, lateral - SS.sgn * 0.15);
    const behind = tv().set(sx + 0.02, P.hip.y + 0.15, lateral + sv * 0.25).lerp(crossT, cAx);
    const sheetA = tv().set(sx - 0.02, dy + 0.34, lateral - sv * 0.24).lerp(crossS, cAx);
    // Перехват: задняя рука со шкотом тянется за спину и берёт удлинитель, передняя отпускает его и забирает шкот,
    // затем задняя рука проносит удлинитель над плечом вперёд
    if (!before && SS.swap < 1 && cAx < 0.25) SS.swap = Math.min(1, SS.swap + dt / 1.25);
    const sw = before ? 1 : SS.swap;
    const aim = P.aim, sheetEnd = res.sheetEnd;
    let holdA = true, poleBack = 0;
    if (before) { aim.copy(frontT).lerp(crossT, cAx); P.handB.copy(sheetN).lerp(crossS, cAx); sheetEnd.copy(P.handB); }
    else if (sw < 1) {
      const over = tv().set(sx - 0.36, P.hip.y + 0.78, lateral + sv * 0.08);     // над задним плечом: удлинитель встаёт торчком
      const q = sm(0.45, 1, sw), q1 = 1 - q;
      if (sw < 0.45) aim.copy(behind);
      else aim.set(q1 * q1 * behind.x + 2 * q1 * q * over.x + q * q * frontT.x, q1 * q1 * behind.y + 2 * q1 * q * over.y + q * q * frontT.y, q1 * q1 * behind.z + 2 * q1 * q * over.z + q * q * frontT.z);
      holdA = sw >= 0.34;
      sheetEnd.copy(sheetA).lerp(sheetN, sm(0.08, 0.5, sw));
      poleBack = sm(0.05, 0.3, sw) * (1 - sm(0.7, 1, sw));
    } else { aim.copy(frontT); P.handB.copy(sheetN); sheetEnd.copy(sheetN); }
    const toWant = tv().copy(aim).sub(pivotHull); const distWant = toWant.length(); toWant.normalize();
    // удлинитель лежит низко, поперёк колен: конец не выше живота и не перед лицом
    { const maxUp = (P.hip.y + 0.52 - 0.16 * fp + 0.2 * h - pivotHull.y) / EXT_LEN; if (toWant.y > maxUp) { const hz = Math.hypot(toWant.x, toWant.z) || 1, k2 = Math.sqrt(Math.max(0, 1 - maxUp * maxUp)) / hz; toWant.set(toWant.x * k2, maxUp, toWant.z * k2); } }
    // Удлинитель не проходит сквозь корпус и голову: луч от шарнира отводится от тела, кисть остаётся на удлинителе
    {
      const c1 = tv(), c2 = tv(), away = tv();
      for (let it = 0; it < 4; it++) for (let part = 0; part < 6; part++) {
        // 0 — корпус, 1 — голова, 2–5 — бёдра и голени: над ногами удлинитель проходит сверху
        const leg = part > 1 ? legs[(part - 2) >> 1] : null;
        const a = leg ? ((part & 1) ? leg.b : leg.a) : part ? P.headP : P.hip, b = leg ? ((part & 1) ? leg.c : leg.b) : part ? P.headP : P.shoulder, R = leg ? 0.115 : part ? 0.25 : 0.215;
        const d = segSeg(pivotHull, toWant, EXT_LEN, a, b, c1, c2);
        if (d >= R) continue;
        if (leg) { away.set(0, 1, 0); if (d > 1e-3) { away.x += (c1.x - c2.x) / d * 0.3; away.z += (c1.z - c2.z) / d * 0.3; } away.normalize(); c1.addScaledVector(away, R - d + 0.015); toWant.subVectors(c1, pivotHull).normalize(); continue; }
        if (d > 1e-3) away.subVectors(c1, c2).multiplyScalar(1 / d); else away.set(0.3, 0.2, -sv || -1).normalize();
        // сидя — внутрь лодки, перед грудью, и не вверх; на откренке корпус лежит за бортом: удлинитель идёт перед грудью, ближе к носу
        away.z -= sv * 0.35 * (1 - cAx) * (1 - h); away.x += 0.6 * h; if (away.y > 0) away.y *= h; away.normalize();                 // при равных — внутрь лодки, перед грудью
        c1.addScaledVector(away, R - d + 0.015); toWant.subVectors(c1, pivotHull).normalize();
      }
    }
    // держит ближе к концу удлинителя, насколько удобно руке
    let gripD = clamp(distWant, 0.35, EXT_LEN - 0.03);
    {
      const tm = tv().subVectors(shA, pivotHull).dot(toWant), off2 = tv().copy(pivotHull).addScaledVector(toWant, tm).sub(shA).lengthSq(), RC = 0.52;
      // кисть там, где задумано; если до этого места рука не достаёт, берётся за ближайшее к плечу
      const want2 = tv().copy(pivotHull).addScaledVector(toWant, gripD).sub(shA).lengthSq();
      if (want2 > (REACH - 0.02) * (REACH - 0.02)) gripD = off2 < RC * RC ? clamp(tm + Math.sqrt(RC * RC - off2) * 0.6, 0.35, EXT_LEN - 0.03) : clamp(tm, 0.35, EXT_LEN - 0.03);
    }
    const grip = tv().copy(pivotHull).addScaledVector(toWant, gripD);
    if (before || sw >= 1) P.handA.copy(grip);
    else {
      const gripAft = tv().copy(pivotHull).addScaledVector(toWant, Math.max(0.3, gripD - 0.2));
      if (holdA) P.handA.copy(gripAft).lerp(grip, sm(0.34, 0.5, sw)); else P.handA.copy(sheetA).lerp(gripAft, sm(0.08, 0.34, sw));
      P.handB.copy(grip).lerp(sheetN, sm(0.34, 0.58, sw));
    }
    // под гиком руки тоже идут ниже него
    if (SS.near > 0.05 && SS.low < 8) { const top = SS.low - 0.17; if (P.handA.y > top) P.handA.y += (top - P.handA.y) * SS.near; if (P.handB.y > top) P.handB.y += (top - P.handB.y) * SS.near; }
    clampReach(shA, P.handA, REACH); clampReach(shB, P.handB, REACH);
    // Шкот всегда в руке: до перехвата его держит задняя рука, она же берёт удлинитель; затем шкот забирает передняя
    if (before || sw >= 1) sheetEnd.copy(P.handB); else sheetEnd.copy(P.handA).lerp(P.handB, sm(0.30, 0.40, sw));
    // локти: обычно вниз; у руки, заведённой за спину, — наружу
    const backB = before ? 0 : (sw < 1 ? 1 - sm(0.34, 0.6, sw) : 0), outS = cAx > 0.5 ? SS.sgn : sv;
    solveElbow(shA, P.handA, ARM1, ARM2, tv().set(-1 + 0.5 * poleBack, -0.6 + 0.3 * poleBack, -sv * 0.15 * (1 - cAx) + outS * (0.9 * poleBack + (before ? 0.8 * cAx : 0))), P.elbowA);
    solveElbow(shB, P.handB, ARM1, ARM2, tv().set(0.2 + 0.1 * backB, -1 + 0.6 * backB, sv * 0.3 + outS * 0.9 * backB), P.elbowB);
    // в кулаке задней руки удлинитель румпеля, в кулаке передней — шкот от блока
    const gripB = tv().subVectors(P.handB, c.blockTop).normalize();
    body.arm(0, shA, P.elbowA, P.handA, toWant, false, ax);
    body.arm(1, shB, P.elbowB, P.handB, gripB, false, ax);
    // удлинитель румпеля направлен на точку хвата, длина постоянная
    res.extTip.copy(pivotHull).addScaledVector(toWant, EXT_LEN);
    // шкот от блока в руку
    const midY = (c.blockTop.y + sheetEnd.y) / 2, wantSag = run ? 0.02 : 0.03 + 0.1 * c.ease + 0.12 * c.slack;
    res.sheetSag = Math.max(0, Math.min(wantSag, midY - (floorY + 0.05)));
    return res;
  }
  return { pose: SS, update, setFirstPerson(v) { firstPerson = v; } };
}
