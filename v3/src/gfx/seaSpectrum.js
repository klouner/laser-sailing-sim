// Рябь: живой спектр коротких волн. Крупные волны считает физика (physics/env.js), лодка на них качается.
// Всё, что короче, лодке безразлично, но именно оно делает воду водой: по мелкой волне видно ветер,
// на ней дробятся отражения и рассыпается солнечная дорожка.
//
// Каждый кадр видеокарта рисует в небольшую текстуру сумму нескольких десятков бегущих синусоид. Волновые числа целые,
// поэтому текстура стыкуется сама с собой; частота каждой волны взята из дисперсионного соотношения для воды,
// ω² = g·k + (σ/ρ)·k³, поэтому длинные волны обгоняют короткие, как в жизни, и узор не выглядит едущей картинкой.
// Волны идут вдоль оси u с разбросом направлений: текстура в шейдере океана повёрнута по ветру.
// В каналах RG лежит уклон набора A (волны 0,23–2,3 м при плитке 7 м), в BA — набора B (6–43 см при плитке 1,3 м).

const TAU = Math.PI * 2, G = 9.81, CAPILLARY = 7.4e-5;
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// Плитки (м) и диапазоны волновых чисел. Плитка C — те же волны набора A, растянутые и повёрнутые:
// средние волны между рябью и волнами физики, только для освещения.
export const RIP = { TA: 7.0, TB: 1.3, TC: 19.0, KA: [3, 30], KB: [3, 22], N: 20, ROT: 20 * Math.PI / 180, SIZE: 256 };

function makeSet(seed, tile, [m0, m1], n) {
  const rnd = rng(seed), out = [], seen = new Set();
  let guard = 0;
  while (out.length < n && guard++ < 4000) {
    const j = out.length, m = m0 * Math.pow(m1 / m0, (j + rnd()) / n);
    const th = (rnd() + rnd() - 1) * 62 * Math.PI / 180;               // разброс направлений: чаще по ветру, реже вкось
    const kx = Math.round(m * Math.cos(th)), ky = Math.round(m * Math.sin(th)), key = kx + ':' + ky;
    if (kx < 1 || seen.has(key)) continue;
    seen.add(key);
    const mag = Math.hypot(kx, ky), kp = TAU * mag / tile;
    out.push({ kx, ky, mag, s: 0.75 + 0.5 * rnd(), omega: Math.sqrt(G * kp + CAPILLARY * kp * kp * kp), phase: rnd() * TAU });
  }
  // уклоны нормированы: средний квадрат уклона набора равен единице, силу задаёт шейдер океана по ветру
  const norm = Math.sqrt(2 / out.reduce((a, w) => a + w.s * w.s, 0));
  for (const w of out) w.s *= norm;
  return out;
}

export function makeRipple() {
  const A = makeSet(7, RIP.TA, RIP.KA, RIP.N), Bs = makeSet(31, RIP.TB, RIP.KB, RIP.N), all = [...A, ...Bs];
  const f = (v) => { const s = v.toFixed(5); return s.includes('.') ? s : s + '.0'; };
  const term = (w, i, acc) => `  ${acc} += vec2(${f(w.s * w.kx / w.mag)}, ${f(w.s * w.ky / w.mag)}) * cos(dot(p, vec2(${f(w.kx)}, ${f(w.ky)})) + uPh[${i}]);`;
  const frag = /* glsl */`
precision highp float;
varying vec2 vUV;
uniform float uPh[${all.length}];
void main() {
  vec2 p = vUV * 6.2831853, a = vec2(0.0), b = vec2(0.0);
${A.map((w, i) => term(w, i, 'a')).join('\n')}
${Bs.map((w, i) => term(w, i + A.length, 'b')).join('\n')}
  gl_FragColor = vec4(a, b) * 0.125 + 0.5;
}
`;
  const phases = all.map((w) => w.phase);
  // шаг по времени: фазы бегут каждая со своей частотой
  const step = (dt) => { for (let i = 0; i < all.length; i++) { let p = phases[i] - all[i].omega * dt; phases[i] = p - TAU * Math.floor(p / TAU); } return phases; };
  return { frag, phases, step, count: all.length };
}
