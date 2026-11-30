// Разметка паруса и наклейка на борт: рисуются на холсте, потому что номер у каждой лодки свой.
// Парус MKII: полотнища расходятся лучами от шкотового и фалового углов, три латы, окно у мачты.
// По правилам класса на правой стороне номер и буквы стоят выше, чем на левой; последние четыре цифры
// одного цвета, первые другого. Знаки обратной стороны видны сквозь ткань бледными и зеркальными.
import * as B from './babylon.js';
import { sailRgb } from './sailColors';

export interface SailMeta { uv: number[]; sleeve: number; luff: number; leech: number[][]; foot: number[][] }
export interface SailOpts { num?: string; bow?: string; res?: number; country?: string; /** цвет ткани, #rrggbb; без него парус белый */ color?: string }

const FONT = 'Inter, Arial, sans-serif';

/** port — текстура левой стороны: развёртка читается с левого борта, поэтому для правого всё рисуется зеркально */
export function sailTexture(scene: any, S: SailMeta, port: boolean, o: SailOpts = {}): any {
  const res = o.res || 1, num = o.num || '214538', W = Math.round(1024 * res), H = Math.round(2048 * res);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const [x0, w, y0, h] = S.uv, px = W / w, py = H / h;
  const X = (x: number) => (x - x0) * px, Y = (y: number) => (1 - (y - y0) / h) * H;
  const leechAt = (v: number) => { const t = Math.min(0.9999, Math.max(0, v)) * (S.leech.length - 1), i = Math.floor(t), f = t - i, a = S.leech[i], b = S.leech[i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  const clew = S.leech[0], head = S.leech[S.leech.length - 1];
  // Цветная ткань: швы, усиления и знаки остаются на своих местах, меняется только краска.
  // На тёмной ткани швы и знаки светлые, на светлой тёмные: иначе номер не прочитать.
  const BASE = '#eeeeea', cloth = o.color && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : BASE, plain = cloth.toLowerCase() === BASE, tone = sailRgb(cloth), deep = tone.lum < 0.32;
  const ink = (a: number) => (deep ? `rgba(255,255,255,${(a * 0.62).toFixed(3)})` : `rgba(60,66,74,${a})`);
  const shade = (a: number) => (deep ? `rgba(255,255,255,${(a * 0.9).toFixed(3)})` : `rgba(40,48,60,${a})`);
  g.fillStyle = cloth; g.fillRect(0, 0, W, H);
  // вдоль лат: перпендикуляр к прямой от шкотового угла к фаловому, вперёд и чуть вниз
  const lx = head[0] - clew[0], ly = head[1] - clew[1], ll = Math.hypot(lx, ly), sx = -ly / ll, sy = lx / ll;       // единичный: от задней шкаторины к мачте
  const along = (v: number, d: number) => { const p = leechAt(v); return [p[0] + sx * d, p[1] + sy * d]; };
  const line = (a: number[], b: number[]) => { g.beginPath(); g.moveTo(X(a[0]), Y(a[1])); g.lineTo(X(b[0]), Y(b[1])); g.stroke(); };
  g.save(); g.beginPath();
  g.moveTo(X(S.sleeve - 0.01), Y(S.foot[0][1] - 0.02)); g.lineTo(X(S.sleeve - 0.01), Y(S.luff + 0.02));
  for (let i = S.leech.length - 1; i >= 0; i--) g.lineTo(X(S.leech[i][0] + 0.01), Y(S.leech[i][1]));
  for (let i = S.foot.length - 1; i >= 0; i--) g.lineTo(X(S.foot[i][0]), Y(S.foot[i][1] - 0.01));
  g.closePath(); g.clip();
  // полотнища: через одно чуть темнее, как ткань с разным направлением нити
  const mid = 0.5, pm = leechAt(mid), pl = [pm[0] + sx * 4, pm[1] + sy * 4], pr = [pm[0] - sx * 2, pm[1] - sy * 2];   // шов вдоль средней латы
  const fan = (cx: number, cy: number, a0: number, a1: number, n: number, upper: boolean) => {
    const far = upper ? 20 : -20;
    g.save(); g.beginPath(); g.moveTo(X(pl[0]), Y(pl[1])); g.lineTo(X(pr[0]), Y(pr[1])); g.lineTo(X(pr[0]), Y(pr[1] + far)); g.lineTo(X(pl[0]), Y(pl[1] + far)); g.closePath(); g.clip();
    for (let k = 0; k < n; k++) {
      const a = a0 + (a1 - a0) * k / n, b = a0 + (a1 - a0) * (k + 1) / n, R = 9;
      if (k % 2 === 0) { g.fillStyle = shade(0.035); g.beginPath(); g.moveTo(X(cx), Y(cy)); g.lineTo(X(cx + Math.cos(a) * R), Y(cy + Math.sin(a) * R)); g.lineTo(X(cx + Math.cos(b) * R), Y(cy + Math.sin(b) * R)); g.closePath(); g.fill(); }
      g.strokeStyle = ink(0.34); g.lineWidth = 2.2 * res; line([cx, cy], [cx + Math.cos(a) * R, cy + Math.sin(a) * R]);
    }
    g.restore();
  };
  fan(clew[0], clew[1], Math.PI * 0.52, Math.PI * 1.0, 6, false);       // от шкотового угла к мачте, ниже средней латы
  fan(head[0] - 0.05, head[1] + 0.05, -Math.PI * 0.52, -Math.PI * 0.33, 4, true);   // от фалового угла вниз
  g.strokeStyle = ink(0.4); g.lineWidth = 2.6 * res; line(pl, pm);
  // усиления углов: слои ткани дугами
  for (const [cx, cy, R] of [[S.sleeve, 0, 0.30], [clew[0], clew[1], 0.40], [head[0] - 0.1, head[1], 0.42]]) for (let k = 2; k <= 3; k++) {
    g.fillStyle = shade(0.045); g.beginPath(); g.ellipse(X(cx), Y(cy), R * k / 3 * px, R * k / 3 * py, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = ink(0.22); g.lineWidth = 2 * res; g.beginPath(); g.ellipse(X(cx), Y(cy), R * k / 3 * px, R * k / 3 * py, 0, 0, Math.PI * 2); g.stroke();
  }
  // три латы в карманах: 600, 750 и 400 мм; карман на цветном парусе чуть светлее ткани
  const mixW = (c: number, k: number) => Math.round((c + (1 - c) * k) * 255), pocket = `rgb(${mixW(tone.r, 0.2)},${mixW(tone.g, 0.2)},${mixW(tone.b, 0.2)})`;
  for (const [v, len] of [[0.25, 0.60], [0.5, 0.75], [0.75, 0.40]]) {
    const a = along(v, -0.02), b = along(v, len);
    g.lineCap = 'butt'; g.strokeStyle = deep ? 'rgba(0,0,0,0.35)' : 'rgba(40,44,50,0.45)'; g.lineWidth = 0.05 * px; line(a, b);
    g.strokeStyle = plain ? 'rgba(226,228,231,0.95)' : pocket; g.lineWidth = 0.034 * px; line(a, b);
  }
  // окно у мачты
  // вдоль нижней шкаторины: точка на расстоянии a от галсового угла и на высоте b над шкаториной
  const tack = S.foot[0], fx = clew[0] - tack[0], fy = clew[1] - tack[1], fl = Math.hypot(fx, fy), tx = fx / fl, ty = fy / fl;
  const footY = (x: number) => { let i = 0; while (i < S.foot.length - 2 && S.foot[i + 1][0] < x) i++; const a = S.foot[i], b = S.foot[i + 1]; return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0]))); };
  const onFoot = (a: number, b: number) => { const x = tack[0] + tx * a; return [x - ty * b, footY(x) + tx * b]; };
  { g.fillStyle = 'rgba(112,150,186,0.86)'; g.strokeStyle = 'rgba(50,60,72,0.65)'; g.lineWidth = 3 * res; g.beginPath();
    [[0.40, 0.34], [1.14, 0.34], [1.14, 0.58], [0.40, 0.82]].forEach(([a, b], i) => { const p = onFoot(a, b); if (i) g.lineTo(X(p[0]), Y(p[1])); else g.moveTo(X(p[0]), Y(p[1])); });
    g.closePath(); g.fill(); g.stroke(); }
  // задняя и нижняя шкаторины подшиты
  g.strokeStyle = ink(0.35); g.lineWidth = 0.022 * px; g.beginPath();
  for (let i = 0; i < S.leech.length; i++) g.lineTo(X(S.leech[i][0] - 0.012), Y(S.leech[i][1])); g.stroke();
  // строка знаков: центр в точке (x, y) развёртки, высота знака hgt в метрах
  const ang = Math.atan2(sy * py, -sx * px);                                                    // наклон строки на холсте: читается от мачты к задней шкаторине
  const row = (x: number, y: number, hgt: number, parts: [string, string][], q: { rot?: number; flip?: boolean; alpha?: number; font?: string; squeeze?: number } = {}) => {
    g.save(); g.translate(X(x), Y(y)); g.scale(px / 100, py / 100); g.rotate(q.rot || 0); if (q.flip) g.scale(-1, 1); g.scale(q.squeeze ?? 0.82, 1);
    g.globalAlpha = q.alpha ?? 1; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.font = `${q.font || '700'} ${Math.round(hgt / 0.716 * 100)}px ${FONT}`;
    let tw = 0; for (const [str] of parts) tw += g.measureText(str).width;
    let tx = -tw / 2;
    for (const [str, color] of parts) { g.fillStyle = color; g.fillText(str, tx, hgt * 50); tx += g.measureText(str).width; }
    g.restore();
  };
  const DARK = deep ? '#f4f4ef' : '#14213f', RED = plain ? '#cf1b1b' : DARK, cut = Math.max(0, num.length - 4);
  const digits: [string, string][] = [[num.slice(0, cut), RED], [num.slice(cut), DARK]], letters: [string, string][] = [[o.country || 'RUS', DARK]];
  // строки идут вдоль лат, вперёд от задней шкаторины; d — расстояние центра строки от шкаторины
  const rows: { side: 'S' | 'P'; v: number; d: number; parts: [string, string][] }[] = [
    { side: 'S', v: 0.425, d: 0.78, parts: digits }, { side: 'P', v: 0.345, d: 0.80, parts: digits },
    { side: 'S', v: 0.195, d: 0.52, parts: letters }, { side: 'P', v: 0.115, d: 0.54, parts: letters },
  ];
  for (const r of rows) {
    const own = (r.side === 'P') === port, p = along(r.v, r.d);
    row(p[0], p[1], 0.30, r.parts, { rot: ang, flip: r.side === 'S', alpha: own ? 1 : 0.08, squeeze: 0.74 });
  }
  // школа вдоль нижней шкаторины и прокатный номер у топа
  { const p = onFoot(1.22, 0.15); row(p[0], p[1], 0.125, [['>>> ', deep ? '#b9ccff' : plain ? '#0047ff' : '#0b2a8a'], ['СИЛА ВЕТРА', deep ? '#f4f4ef' : '#101214']], { rot: Math.atan2(-ty * py, tx * px), flip: !port, font: 'italic 700', squeeze: 0.95 }); }
  { const p = [S.sleeve + 0.22, S.luff - 0.62]; g.strokeStyle = DARK; g.lineWidth = 6 * res; g.beginPath(); g.ellipse(X(p[0]), Y(p[1]), 0.13 * px, 0.13 * py, 0, 0, Math.PI * 2); g.stroke();
    row(p[0], p[1], 0.14, [[o.bow || '5', DARK]], { flip: !port, font: '600', squeeze: 1 }); }
  g.restore();
  const t = new B.DynamicTexture(port ? 'sailPort' : 'sailStbd', c, scene, true, B.Texture.TRILINEAR_SAMPLINGMODE, undefined, false);
  t.update(false); t.anisotropicFilteringLevel = 8; t.hasAlpha = false;
  return t;
}

/** Наклейка школы на борту: прозрачная полоса с надписью */
export function stickerTexture(scene: any, mirror: boolean): any {
  const W = 1024, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  if (mirror) { g.translate(W, 0); g.scale(-1, 1); }
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.font = `800 84px ${FONT}`; const w1 = g.measureText('>>>').width;
  g.font = `italic 700 78px ${FONT}`; const w2 = g.measureText('СИЛА ВЕТРА').width;
  let x = (W - w1 - 36 - w2) / 2;
  g.font = `800 84px ${FONT}`; g.fillStyle = '#0047ff'; g.fillText('>>>', x, H / 2 + 2); x += w1 + 36;
  g.font = `italic 700 78px ${FONT}`; g.fillStyle = '#101214'; g.fillText('СИЛА ВЕТРА', x, H / 2 + 4);
  const t = new B.DynamicTexture('sticker', c, scene, true, B.Texture.TRILINEAR_SAMPLINGMODE, undefined, false);
  t.update(false); t.anisotropicFilteringLevel = 8; t.hasAlpha = true;
  return t;
}
