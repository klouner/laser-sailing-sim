// Шейдеры: небо, волны, океан, симуляция пены и кильватерной волны. Общие куски (небо и волны) подставляются в несколько программ:
// океан отражает ровно то небо, которое нарисовано, и качает лодку на тех же волнах.
import { NW } from '../physics/env.js';
import { RIP } from './seaSpectrum.js';

// ---------- небо ----------
// Цвет неба в направлении d. Рассчитан в линейном пространстве, яркость солнца выше единицы:
// дальше кадр проходит тональную компрессию и свечение.
export const SKY_GLSL = /* glsl */`
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uHaze;
uniform vec3 uCloudP;                 // сдвиг облаков по xz и покрытие 0..1
uniform sampler2D uNoise;
float cloudAt(vec3 d) {
  if (d.y < 0.03 || uCloudP.z <= 0.0) return 0.0;
  vec2 p = d.xz / (d.y + 0.22) * 0.16 + uCloudP.xy;
  float n = texture2D(uNoise, p).r * 0.56 + texture2D(uNoise, p * 2.3 + 0.37).g * 0.28 + texture2D(uNoise, p * 5.3 + 0.11).b * 0.16;
  float lo = 1.0 - uCloudP.z;
  return smoothstep(lo, lo + 0.2, n) * smoothstep(0.03, 0.16, d.y);
}
vec3 skyColor(vec3 d, float sunDisc, float cloudK) {
  float h = max(d.y, 0.0), mu = dot(d, uSunDir), mp = max(mu, 0.0);
  vec3 c = mix(uZenith, uHorizon, pow(1.0 - h, 3.2));
  c *= 0.9 + 0.12 * mu * mu;                                       // под 90° к солнцу небо глубже
  c += uSunCol * (0.03 * pow(mp, 6.0) + 0.09 * pow(mp, 40.0));     // ореол вокруг солнца
  c = mix(c, uHaze, pow(1.0 - h, 12.0) * 0.85);                    // дымка у горизонта
  float cl = cloudK > 0.0 ? cloudAt(d) : 0.0;
  if (cl > 0.0) {
    vec3 cc = (uHorizon * 0.55 + uSunCol * 0.22 + 0.2) * (0.85 + 0.6 * pow(mp, 3.0));
    c = mix(c, cc, cl * 0.92 * cloudK);
  }
  c += uSunCol * 16.0 * smoothstep(0.99955, 0.99985, mu) * sunDisc * (1.0 - cl);
  return c;
}
`;
export const SKY_UNIFORMS = ['uSunDir', 'uSunCol', 'uZenith', 'uHorizon', 'uHaze', 'uCloudP'];

export const SKY_VERT = /* glsl */`
precision highp float;
attribute vec3 position;
uniform mat4 world; uniform mat4 viewProjection;
varying vec3 vDir;
void main() { vDir = position; gl_Position = viewProjection * world * vec4(position, 1.0); }
`;
export const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uDeepFar;
${SKY_GLSL}
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d, 1.0, 1.0);
  // ниже горизонта: цвет дальней воды, чтобы за краем сетки океана не было шва
  c = mix(c, mix(uHaze, uDeepFar, smoothstep(0.0, -0.3, d.y)), smoothstep(0.0, -0.004, d.y));
  gl_FragColor = vec4(c, 1.0);
}
`;

// ---------- волны ----------
// Крупные волны: те же, что считает физика (physics/env.js). Вершины сдвигаются по ним, пока сетка способна их показать
// (uWaveFade); освещение считается по ним же в каждой точке экрана и гаснет только там, где волна мельче пикселя.
export const WAVE_GLSL = /* glsl */`
#define NW ${NW}
uniform vec2 uWaveDir[NW];
uniform vec4 uWaveP[NW];              // волновое число, амплитуда, горизонтальная амплитуда, фаза
uniform vec2 uWaveFade[NW];
uniform vec2 uPivot;
uniform vec2 uBoatFwd; uniform vec3 uBoatPlane; uniform float uBoatMask;
// Под корпусом вода прижата к плоскости лодки: m — насколько, hp — высота плоскости. Пятно чуть шире самого корпуса:
// плоскость подогнана к волне под лодкой, и чем дальше от корпуса, тем сильнее она расходится с короткой волной.
float boatMask(vec2 r, out float hp) {
  float bf = dot(r, uBoatFwd), bs = dot(r, vec2(-uBoatFwd.y, uBoatFwd.x));
  float e = length(vec2(bf / 2.45, bs / 0.95));
  hp = uBoatPlane.x + uBoatPlane.y * bf + uBoatPlane.z * bs;
  return uBoatMask * (1.0 - smoothstep(0.8, 1.06, e));
}
// смещение точки поверхности (для вершин)
vec3 waveDisp(vec2 p) {
  vec2 r = p - uPivot; float d = length(r); vec3 o = vec3(0.0);
  for (int i = 0; i < NW; i++) {
    float f = 1.0 - smoothstep(uWaveFade[i].x, uWaveFade[i].y, d);
    float th = uWaveP[i].x * dot(uWaveDir[i], r) + uWaveP[i].w;
    o.xz += uWaveDir[i] * (uWaveP[i].z * f * cos(th));
    o.y += uWaveP[i].y * f * sin(th);
  }
  float hp; float m = boatMask(r, hp);
  o.xz *= 1.0 - m; o.y = mix(o.y, hp, m);
  return o;
}
uniform vec2 uGustQ[3]; uniform vec2 uGustP[3];
float gustV(vec2 p) { vec2 r = p - uPivot; float g = 0.0; for (int i = 0; i < 3; i++) g += uGustP[i].x * sin(dot(uGustQ[i], r) + uGustP[i].y); return g; }
`;
// Для точки экрана. px, py — на сколько метров воды сдвигается точка на соседний пиксель по горизонтали и вертикали.
// Волна, у которой на период приходится меньше дюжины пикселей, в уклон не идёт: её вклад уходит в шероховатость (lost).
// Запас выше предела Найквиста нужен потому, что сумма нескольких синусоид вдали складывается в заметную глазу решётку.
// Наружу: уклон поверхности, якобиан (меньше единицы там, где поверхность сжата: на гребнях), потерянная дисперсия уклона,
// высота над средним уровнем и уклон без заострения гребней (по нему ищется сама линия гребня).
const WAVE_FRAG_GLSL = /* glsl */`
// NWF — сколько волн идёт в освещение: на дешёвом и среднем уровнях две самые короткие уходят в шероховатость целиком.
#if WQ <= 1
#define NWF (NW - 2)
#else
#define NWF NW
#endif
void waveFull(vec2 p, vec2 px, vec2 py, out vec2 slope, out float jac, out float lost, out float crest, out vec2 grad) {
  vec2 r = p - uPivot;
  float y = 0.0; vec2 gy = vec2(0.0); float jxx = 0.0, jzz = 0.0, jxz = 0.0; lost = 0.0;
  for (int i = 0; i < NWF; i++) {
    vec2 dir = uWaveDir[i]; float k = uWaveP[i].x;
    float dth = k * max(abs(dot(dir, px)), abs(dot(dir, py)));
    float fs = clamp(1.7 - dth * 3.4, 0.0, 1.0);
    float th = k * dot(dir, r) + uWaveP[i].w;
    float s = sin(th), c = cos(th), ka = k * uWaveP[i].y, kh = k * uWaveP[i].z * fs;
    y += uWaveP[i].y * fs * s;
    gy += dir * (ka * fs * c);
    jxx += kh * dir.x * dir.x * s; jzz += kh * dir.y * dir.y * s; jxz += kh * dir.x * dir.y * s;
    lost += 0.5 * ka * ka * (1.0 - fs * fs);
  }
#if WQ <= 1
  for (int i = NWF; i < NW; i++) { float ka = uWaveP[i].x * uWaveP[i].y; lost += 0.5 * ka * ka; }
#endif
  jac = (1.0 - jxx) * (1.0 - jzz) - jxz * jxz;
  slope = vec2((1.0 - jzz) * gy.x + jxz * gy.y, (1.0 - jxx) * gy.y + jxz * gy.x) / max(jac, 0.3);
  float hp; float m = boatMask(r, hp);
  vec2 ps = uBoatPlane.y * uBoatFwd + uBoatPlane.z * vec2(-uBoatFwd.y, uBoatFwd.x);
  slope = mix(slope, ps, m); jac = mix(jac, 1.0, m); crest = y * (1.0 - m); grad = gy;
}
// сжатие поверхности tau секунд назад в той же точке воды: там, где гребень обрушился, пена ещё лежит
float waveJacAgo(vec2 p, vec2 px, vec2 py, float tau) {
  vec2 r = p - uPivot; float jxx = 0.0, jzz = 0.0, jxz = 0.0;
  for (int i = 0; i < NW; i++) {
    vec2 dir = uWaveDir[i]; float k = uWaveP[i].x;
    float dth = k * max(abs(dot(dir, px)), abs(dot(dir, py)));
    float kh = k * uWaveP[i].z * clamp(1.7 - dth * 3.4, 0.0, 1.0);
    float s = sin(k * dot(dir, r) + uWaveP[i].w + sqrt(9.81 * k) * tau);
    jxx += kh * dir.x * dir.x * s; jzz += kh * dir.y * dir.y * s; jxz += kh * dir.x * dir.y * s;
  }
  return (1.0 - jxx) * (1.0 - jzz) - jxz * jxz;
}
`;
export const WAVE_UNIFORMS = ['uWaveDir', 'uWaveP', 'uWaveFade', 'uPivot', 'uBoatFwd', 'uBoatPlane', 'uBoatMask', 'uGustQ', 'uGustP'];

// ---------- океан ----------
export const OCEAN_VERT = /* glsl */`
precision highp float;
attribute vec3 position;
uniform mat4 world; uniform mat4 viewProjection;
varying vec2 vP0; varying vec3 vW;
${WAVE_GLSL}
void main() {
  vec4 w = world * vec4(position, 1.0);
  vP0 = w.xz;
  vec3 d = waveDisp(vP0);
  vW = vec3(vP0.x + d.x, d.y, vP0.y + d.z);
  gl_Position = viewProjection * vec4(vW, 1.0);
}
`;
// Освещение воды. Уклон поверхности складывается из крупных волн (формулы), ряби трёх масштабов (текстура спектра)
// и кильватерной волны (текстура следа). Всё, что мельче пикселя, в уклон не попадает, а копится в шероховатость sigma2:
// по ней размывается отражение неба, слабеет зеркальность у горизонта и расплывается солнечная дорожка.
// Так вода вдали не превращается ни в зеркало, ни в рябящий узор (приём из Bruneton, Neyret, Holzschuch, 2010).
// WQ — уровень качества: 0 — две выборки ряби, без облаков в отражении; 1 — средние волны, облака в отражении, кружево пены;
// 2 — все восемь волн в освещении, кильватерная волна, след пены за обрушившимся гребнем, отражение лодки.
export const OCEAN_FRAG = /* glsl */`
precision highp float;
varying vec2 vP0; varying vec3 vW;
uniform vec3 uCam; uniform vec2 uScreen;
uniform sampler2D uRipTex; uniform sampler2D uFoamTex; uniform sampler2D uMirror; uniform sampler2D uShadowMask;
uniform vec2 uWindDir;                // куда идут волны (единичный xz)
uniform vec4 uRipOff; uniform vec4 uRipOff2;  // сдвиги выборок ряби: наборы A и B, средние волны
uniform vec4 uRipAmp;                 // среднеквадратичный уклон: средние волны, набор A, набор B, в w шероховатость мельчайшей ряби
uniform vec4 uRipB; uniform vec4 uRipC;       // сдвиги шумов пены: все узоры стоят на воде, а не едут с лодкой
uniform float uDriftT;                // на сколько метров ветер снёс то, что плавает на поверхности
uniform float uShift;                 // сколько метров вода проходит мимо камеры за один кадр
uniform vec4 uFoamWin;                // центр окна следа, размер, включено
uniform mat4 uShadowM; uniform vec4 uFx;      // тень на воде, отражение лодки, переворот отражения, переворот тени
uniform vec4 uSea;                    // барашки, порывы включены, ветер в узлах, характерная амплитуда волны
uniform vec4 uSea2;                   // порог сжатия для пены, длина волны пика, кильватерная волна включена, порог далёких барашков
uniform vec3 uDeep; uniform vec3 uScatter;
uniform vec4 uCompass;                // лодка xz, радиус кольца, непрозрачность
uniform vec4 uWindMark;               // откуда ветер (единичный xz), мёртвая зона видна, стрелка видна
uniform vec4 uMarks[4]; uniform vec4 uMarkCol[4];
uniform vec4 uLine; uniform float uLineA;       // финишная линия: два конца и непрозрачность
${SKY_GLSL}
${WAVE_GLSL}
${WAVE_FRAG_GLSL}
#define TA ${RIP.TA.toFixed(3)}
#define TB ${RIP.TB.toFixed(3)}
#define TC ${RIP.TC.toFixed(3)}
#define RC ${Math.cos(RIP.ROT).toFixed(5)}
#define RS ${Math.sin(RIP.ROT).toFixed(5)}
#define TEXN ${RIP.SIZE.toFixed(1)}
#define KA0 ${RIP.KA[0].toFixed(1)}
#define KA1 ${RIP.KA[1].toFixed(1)}
#define KB0 ${RIP.KB[0].toFixed(1)}
#define KB1 ${RIP.KB[1].toFixed(1)}
// Узор, который за кадр сдвигается больше чем на свой шаг, глаз видит стоящим или бегущим назад (как колесо в кино).
// Поэтому на ходу рябь берётся из более грубых уровней текстуры: остаются волны длиннее полутора сдвигов за кадр
// длиннее двух с половиной сдвигов за кадр (предел Найквиста — два; волне нужно около четырёх текселей, отсюда 0,6).
float mipBias(float fp, float tile) { return log2(max(1.0, uShift * 0.6 / max(fp, tile / TEXN))); }
// то же для шума пены: у него на плитку 32 ячейки, деталь не мельче 1,25 сдвига
float mipFor(float scale) { return clamp(log2(max(1.0, uShift * scale * 40.0)), 0.0, 7.0); }
// какая доля дисперсии уклона набора с длинами волн lMin..lMax осталась в выборке при следе пикселя fp
float kept(float fp, float lMax, float lMin) { return clamp(log2(lMax / (2.5 * fp)) / log2(lMax / lMin), 0.0, 1.0); }
// вдали от набора остаются две-три самые длинные волны, и они складываются в решётку: там набор гасится целиком
float farFade(float fp, float lMax) { return 1.0 - smoothstep(lMax / 16.0, lMax / 6.0, fp); }
void main() {
  vec3 toCam = uCam - vW; float dist = length(toCam); vec3 V = toCam / dist;
  vec2 r = vW.xz - uPivot;
  // след пикселя на воде: большая и малая оси. Текстуры берутся с анизотропной фильтрацией 4×
  vec2 px = dFdx(vP0), py = dFdy(vP0);
  float lx = length(px), ly = length(py), fpHW = max(max(lx, ly) / 4.0, min(lx, ly)), fp = max(fpHW, uShift);

  vec2 S; float jac; float sigma2; float crestH; vec2 G0;
  waveFull(vP0, px, py, S, jac, sigma2, crestH, G0);

  // порывы: в пятне порыва рябь круче, в затишье вода глаже
  float gv = gustV(vW.xz);
  float gP = smoothstep(0.12, 0.55, gv) * uSea.y, gL = smoothstep(0.15, 0.6, -gv) * uSea.y;

  // след лодки: пена, гладкая полоса за кормой и расходящаяся кильватерная волна
  float wake = 0.0; vec2 wakeS = vec2(0.0);
  if (uFoamWin.w > 0.5) {
    vec2 fw = (vW.xz - uFoamWin.xy) / uFoamWin.z + 0.5;
    if (fw.x > 0.004 && fw.x < 0.996 && fw.y > 0.004 && fw.y < 0.996) {
      vec4 f0 = texture2D(uFoamTex, fw);
      wake = f0.r;
#if WQ >= 2
      if (uSea2.z > 0.5) {
        float e = 1.0 / 512.0;
        wakeS = vec2(texture2D(uFoamTex, fw + vec2(e, 0.0)).g - texture2D(uFoamTex, fw - vec2(e, 0.0)).g, texture2D(uFoamTex, fw + vec2(0.0, e)).g - texture2D(uFoamTex, fw - vec2(0.0, e)).g) / (2.0 * e * uFoamWin.z);
        wakeS *= 4.0 * (1.0 - smoothstep(0.06, 0.22, fp));
      }
#endif
    }
  }
  float trail = smoothstep(0.03, 0.3, wake);                      // взбаламученная вода за кормой: гладкая и светлая

  // рябь: живой спектр, повёрнутый по ветру. rw — координаты вдоль и поперёк ветра
  vec2 Dw = uWindDir, Pw = vec2(-Dw.y, Dw.x);
  vec2 rw = vec2(dot(r, Dw), dot(r, Pw));
  float rip = (1.0 + 0.75 * gP - 0.5 * gL) * (1.0 - 0.75 * trail);
  vec2 sA = (texture2D(uRipTex, rw / TA + uRipOff.xy, mipBias(fpHW, TA)).rg - 0.5) * 8.0;
  vec2 sB = (texture2D(uRipTex, rw / TB + uRipOff.zw, mipBias(fpHW, TB)).ba - 0.5) * 8.0;
  float aA = uRipAmp.y * rip, aB = uRipAmp.z * rip;
  float wA = farFade(fp, TA / KA0), wB = farFade(fp, TB / KB0);
  vec2 sr = sA * (aA * wA) + sB * (aB * wB);
  sigma2 += aA * aA * (1.0 - wA * wA * kept(fp, TA / KA0, TA / KA1)) + aB * aB * (1.0 - wB * wB * kept(fp, TB / KB0, TB / KB1));
#if WQ >= 1
  vec2 rc = vec2(rw.x * RC - rw.y * RS, rw.x * RS + rw.y * RC);
  vec2 sC0 = (texture2D(uRipTex, rc / TC + uRipOff2.xy, mipBias(fpHW, TC)).rg - 0.5) * 8.0;
  float aC = uRipAmp.x * (1.0 - 0.6 * trail), wC = farFade(fp, TC / KA0);
  sr += vec2(sC0.x * RC + sC0.y * RS, -sC0.x * RS + sC0.y * RC) * (aC * wC);
  sigma2 += aC * aC * (1.0 - wC * wC * kept(fp, TC / KA0, TC / KA1));
#else
  sigma2 += uRipAmp.x * uRipAmp.x;
#endif
  S += Dw * sr.x + Pw * sr.y + wakeS;
  sigma2 += uRipAmp.w * rip * rip;
  vec3 n = normalize(vec3(-S.x, 1.0, -S.y));
  float sig = sqrt(sigma2);

  // зеркальность по Френелю; шероховатая вода у горизонта отражает слабее зеркала
  float ndv = max(dot(n, V), 0.02);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0 * exp(-2.69 * sig)) / (1.0 + 22.7 * pow(sig, 1.5));

  // тень лодки и паруса на воде: маска, снятая из положения солнца
  float shade = 0.0;
  if (uFx.x > 0.5) {
    vec4 sp = uShadowM * vec4(vW, 1.0); vec2 su = sp.xy / sp.w * 0.5 + 0.5; su.y = mix(su.y, 1.0 - su.y, uFx.w);
    if (su.x > 0.0 && su.x < 1.0 && su.y > 0.0 && su.y < 1.0) {
      float e = 1.6 / 512.0;
      shade = 0.25 * (texture2D(uShadowMask, su + vec2(e, e)).a + texture2D(uShadowMask, su + vec2(-e, e)).a + texture2D(uShadowMask, su + vec2(e, -e)).a + texture2D(uShadowMask, su + vec2(-e, -e)).a);
      shade *= smoothstep(0.0, 0.06, su.x) * smoothstep(1.0, 0.94, su.x) * smoothstep(0.0, 0.06, su.y) * smoothstep(1.0, 0.94, su.y);
    }
  }
  float lit = 1.0 - shade;

  // отражение неба. Невидимая мелкая рябь в среднем наклонена к наблюдателю: луч уходит выше над горизонтом, чем от зеркала
  vec3 R = reflect(-V, n); R.y = abs(R.y) * 0.94 + 0.012 + 0.55 * sig; R = normalize(R);
#if WQ >= 1
  vec3 refl = skyColor(R, 0.0, 0.4 * (1.0 - smoothstep(0.05, 0.22, sig)));
#else
  vec3 refl = skyColor(R, 0.0, 0.0);
#endif
  float chop = smoothstep(0.03, 0.22, uSea.w);
#if WQ >= 2
  if (uFx.y > 0.5) {
    // отражение лодки: зеркальный кадр, смещённый рябью; на волнении оно рвётся и слабеет
    vec2 mu = gl_FragCoord.xy / uScreen; mu.y = mix(mu.y, 1.0 - mu.y, uFx.z); mu += n.xz * (0.03 + 0.07 * chop);
    vec4 mc = texture2D(uMirror, mu);
    refl = mix(refl, mc.rgb, mc.a * (1.0 - 0.6 * chop));
  }
#endif

  // солнечная дорожка: зеркальные блики на гранях; ширину задаёт шероховатость
  vec3 H = normalize(V + uSunDir);
  float nh = max(dot(n, H), 0.001), a2 = max(2.0 * sigma2, 0.0016);
  float nh2 = nh * nh, tn2 = (1.0 - nh2) / nh2;
  float Dm = exp(-tn2 / a2) / (3.14159 * a2 * nh2 * nh2);
  float fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  vec3 sun = uSunCol * min(fh * Dm / (4.0 * max(ndv, 0.1)) * 0.55, 8.0) * lit * smoothstep(0.0, 0.08, uSunDir.y);

  // толща воды: отвесно тёмная синева; гребни просвечивают бирюзой, сильнее против солнца
  float sunUp = clamp(uSunDir.y * 2.0, 0.15, 1.0);
  float crest = clamp(crestH / max(uSea.w, 0.03) * 0.5 + 0.5, 0.0, 1.0);
  float back = pow(max(dot(V, -normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 2.0);
  float face = clamp(dot(S, V.xz) * 2.5 + 0.35, 0.0, 1.0);        // склон волны, обращённый к наблюдателю: сквозь него видно толщу
  vec3 body = uDeep * (0.55 + 0.45 * sunUp) + uScatter * (0.035 + (0.34 * crest * crest * (0.3 + 0.7 * back) + 0.10 * face * crest) * chop) * sunUp * (0.55 + 0.45 * lit);
  body *= (1.0 - 0.22 * gP) * (1.0 + 0.10 * gL);
  body += uScatter * (0.07 * trail) * sunUp;                        // в следу вода с пузырьками: светлее и зеленее

  vec3 col = mix(body, refl * (1.0 - 0.18 * gP), fres) + sun;

  // ---- пена ----
  // шумы: крупный рвёт край, мелкие дают ячейки. Все лежат на воде и сносятся под ветер.
  float foam = 0.0, nz2 = 0.5, nf = 0.5;
  if (uSea.x > 0.001 || wake > 0.0) {
  vec2 q2 = vec2(r.x * 0.8 - r.y * 0.6, r.x * 0.6 + r.y * 0.8);
  float nz = texture2D(uNoise, r * 0.31 + uRipB.zw, mipFor(0.31)).r;
  float nm = texture2D(uNoise, q2 * 0.155 + uRipC.xy * 0.172222, mipFor(0.155)).b;
#if WQ >= 1
  nz2 = texture2D(uNoise, q2 * 0.9 + uRipC.xy, mipFor(0.9)).g; nf = texture2D(uNoise, r * 1.7 + uRipC.zw, mipFor(1.7)).b;
  float lace = (nm - 0.5) * 0.7 + (nz - 0.5) * 0.5 + (nz2 - 0.5) * 0.4 + (nf - 0.5) * 0.3;
  // ячейки пены: белая сетка вдоль линий, где шум проходит через середину, между ними просветы воды
  float web = max(1.0 - smoothstep(0.015, 0.11, abs(nz2 - 0.5)), 0.8 * (1.0 - smoothstep(0.01, 0.07, abs(nz - 0.5))));
#else
  float lace = (nm - 0.5) * 0.8 + (nz - 0.5) * 0.7;
  float web = max(1.0 - smoothstep(0.01, 0.07, abs(nz - 0.5)), 0.7 * (1.0 - smoothstep(0.01, 0.06, abs(nm - 0.5))));
#endif
  // Барашки. Гребень рушится там, где поверхность сжата сильнее порога (brk). Сама пена — не всё это пятно, а узкая
  // полоса вдоль линии гребня: там уклон вдоль ветра проходит через ноль. Полоса чуть сдвинута на передний склон,
  // её длину задаёт ширина обрушения поперёк ветра (1–3 м), толщину — крутизна (0,2–0,5 м).
  // За гребнем, на заднем склоне, остаётся полупрозрачный ячеистый хвост.
  if (uSea.x > 0.001) {
    float jt = uSea2.x, top = smoothstep(0.2, 0.8, crest);
    float sw = dot(G0, uWindDir);
    float brk = clamp((jt - jac) / 0.14, 0.0, 1.0) * top;
    float thin = fp * 0.5;                                               // издали полоса шире и бледнее, чтобы не рябила
    float front = (1.0 - smoothstep(0.02 + thin, 0.1 + 2.0 * thin, abs(sw + 0.045) + lace * 0.06)) * (0.1 / (0.1 + 2.0 * thin));
    float cap = smoothstep(0.25, 0.65, brk * 1.5 + lace * 0.5) * front;
    float soft = clamp((jt + 0.02 - jac) / 0.16, 0.0, 1.0) * top;
    float tail = smoothstep(0.15, 0.6, soft + lace * 0.6) * smoothstep(-0.03, 0.05, sw) * (1.0 - smoothstep(0.08, 0.4, sw)) * (0.25 + 0.75 * web) * 0.42;
    cap = max(cap, tail);
#if WQ >= 2
    // Дальний хвост: там, где гребень обрушился полсекунды и секунду с небольшим назад, пена ещё лежит и тает
    float j1 = waveJacAgo(vP0, px, py, 0.55), j2 = waveJacAgo(vP0, px, py, 1.25);
    float old1 = clamp((jt - 0.05 - j1) / 0.14, 0.0, 1.0), old2 = clamp((jt - 0.07 - j2) / 0.14, 0.0, 1.0);
    cap = max(cap, max(smoothstep(0.25, 0.75, old1 + lace * 0.7) * 0.24, smoothstep(0.3, 0.8, old2 + lace * 0.7) * 0.11) * (0.15 + 0.85 * web));
#endif
    // Вдали отдельный гребень мельче пикселя: барашки остаются короткими белыми штрихами поперёк ветра, их доля площади та же.
    // Шум взят в осях средних волн (они привязаны к воде) и растянут поперёк ветра втрое.
    float farK = smoothstep(0.25, 0.9, fp * 6.2832 / max(uSea2.y, 1.0));
    vec2 rf = vec2(rw.x * RC - rw.y * RS, rw.x * RS + rw.y * RC) / TC + uRipOff2.xy;
    float spot = texture2D(uNoise, vec2(rf.x * 3.0, rf.y)).g;
    float capFar = smoothstep(0.5 * uSea2.w + 0.47, 0.5 * uSea2.w + 0.53, spot) * 0.5;
    foam = uSea.x * mix(cap, capFar, farK);
  }
  // пена от лодки: у форштевня и за транцем гуще, дальше ячеистая и полупрозрачная
  if (wake > 0.0) foam = max(foam, smoothstep(0.4, 0.9, wake * (0.45 + 0.5 * nz) + wake * wake * 0.3 + lace * 0.9) * (0.35 + 0.5 * web + 0.3 * wake * wake));
  }
  vec3 foamCol = (uSunCol * 0.36 * max(uSunDir.y, 0.1) * (0.35 + 0.65 * lit) * (0.7 + 0.5 * clamp(dot(n, uSunDir), 0.0, 1.0)) + uHorizon * 0.45) * (0.8 + 0.4 * (nz2 - 0.5) + 0.3 * (nf - 0.5));
  col = mix(col, foamCol, foam);
  col *= 1.0 - 0.28 * shade * (1.0 - foam * 0.5);

  float alphaAdd = 0.0;
  // разметка на воде: компасное кольцо, мёртвая зона, стрелка ветра, кольца у знаков
  if (uCompass.w > 0.0) {
    vec2 q = vW.xz - uCompass.xy; float rq = length(q), R0 = uCompass.z;
    float aa = max(fwidth(rq), 0.004);
    float ring = smoothstep(R0 - 0.11 - aa, R0 - 0.11, rq) * (1.0 - smoothstep(R0, R0 + aa, rq));
    float bear = atan(q.x, -q.y);                               // компасный пеленг точки от лодки
    float st = 0.17453293, bt = abs(fract(bear / st + 0.5) - 0.5) * st * rq;
    float k10 = fract(bear / st + 0.5) - 0.5, idx = floor(bear / st + 0.5);
    float len = mod(idx, 9.0) == 0.0 ? 0.46 : (mod(idx, 3.0) == 0.0 ? 0.3 : 0.16);
    float tick = (1.0 - smoothstep(0.011, 0.011 + aa, bt)) * smoothstep(R0 - 0.11 - len - aa, R0 - 0.11 - len, rq) * (1.0 - smoothstep(R0 - 0.11, R0 - 0.11 + aa, rq));
    float white = max(ring, tick) * 0.62 * uCompass.w;
    col = mix(col, vec3(1.25), white); alphaAdd += white;
    vec2 wd = uWindMark.xy;                                     // единичный вектор «откуда ветер»
    float along = dot(q, wd), lat = dot(q, vec2(-wd.y, wd.x));
    if (uWindMark.z > 0.5) {
      float ang = acos(clamp(along / max(rq, 1e-4), -1.0, 1.0));
      float wedge = (1.0 - smoothstep(0.733 - aa / max(rq, 0.3), 0.733, ang)) * smoothstep(0.15, 0.2, rq) * (1.0 - smoothstep(R0 - 0.17, R0 - 0.15, rq));
      col = mix(col, vec3(1.0, 0.16, 0.12), wedge * 0.26 * uCompass.w); alphaAdd += wedge * 0.2;
    }
    if (uWindMark.w > 0.5) {
      float a0 = along - R0;                                    // стрелка снаружи кольца, остриём к лодке
      float head = step(0.25, a0) * step(a0, 1.15) * step(abs(lat), (a0 - 0.25) / 0.9 * 0.5);
      float shaft = step(1.15, a0) * step(a0, 2.65) * step(abs(lat), 0.18);
      float arrow = max(head, shaft) * uCompass.w;
      col = mix(col, vec3(0.0, 0.2, 1.3), arrow * 0.92); alphaAdd += arrow;
    }
  }
  for (int i = 0; i < 4; i++) {
    if (uMarks[i].w > 0.0) {
      float rq = length(vW.xz - uMarks[i].xy), aa = max(fwidth(rq), 0.004);
      float ring = smoothstep(uMarks[i].z - 0.25 - aa, uMarks[i].z - 0.25, rq) * (1.0 - smoothstep(uMarks[i].z, uMarks[i].z + aa, rq));
      col = mix(col, uMarkCol[i].rgb, ring * uMarks[i].w); alphaAdd += ring * uMarks[i].w;
    }
  }

  if (uLineA > 0.0) {
    vec2 pa = vW.xz - uLine.xy, ba = uLine.zw - uLine.xy;
    float dl = length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)), aa = max(fwidth(dl), 0.004);
    float ln = (1.0 - smoothstep(0.17, 0.17 + aa, dl)) * uLineA;
    col = mix(col, vec3(1.25), ln); alphaAdd += ln;
  }

  // дымка: вдали вода уходит в цвет неба у горизонта
  float fog = 1.0 - exp(-pow(dist / 1500.0, 1.35));
  col = mix(col, skyColor(normalize(vec3(-V.x, 0.012, -V.z)), 0.0, 0.0), fog);
  // вблизи при отвесном взгляде вода прозрачна: видно подводную часть лодки
  float alpha = clamp(mix(0.72, 1.0, clamp(fres * 3.0 + dist * 0.02, 0.0, 1.0)) + foam + alphaAdd + shade * 0.1, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
}
`;
export const OCEAN_UNIFORMS = ['world', 'viewProjection', 'uCam', 'uScreen', 'uWindDir', 'uRipOff', 'uRipOff2', 'uRipAmp', 'uRipB', 'uRipC', 'uDriftT', 'uShift', 'uFoamWin', 'uShadowM', 'uFx', 'uSea', 'uSea2', 'uDeep', 'uScatter',
  'uCompass', 'uWindMark', 'uMarks', 'uMarkCol', 'uLine', 'uLineA', ...SKY_UNIFORMS, ...WAVE_UNIFORMS];
export const OCEAN_SAMPLERS = ['uNoise', 'uRipTex', 'uFoamTex', 'uMirror', 'uShadowMask'];

// ---------- след лодки ----------
// Текстура-окно вокруг лодки, привязанная к воде. В канале R пена: каждый кадр прошлое состояние слегка расплывается
// и гаснет, а лодка добавляет пену у бортов и за кормой. В каналах G и B — высота кильватерной волны сейчас и шаг назад:
// корпус вытесняет воду у носа и отпускает за кормой, дальше возмущение расходится по волновому уравнению.
// Волна бежит медленнее лодки, поэтому за ней сам собой встаёт клин, и чем быстрее лодка, тем он уже.
export const FOAM_FRAG = /* glsl */`
precision highp float;
varying vec2 vUV;
uniform sampler2D uPrev;
uniform vec2 uShift;                  // на сколько сдвинулось окно с прошлого кадра, в долях текстуры
uniform vec4 uStep;                   // затухание, вычитание, размытие, размер текселя
uniform vec4 uWave;                   // (c·dt/dx)², затухание скорости, затухание высоты, волна считается
uniform vec4 uBoat;                   // положение лодки в текстуре, направление носа
uniform vec4 uBoatP;                  // полудлина и полуширина в долях текстуры, сила пены у носа и за кормой
uniform vec4 uBoat2; uniform vec4 uBoatP2;    // вторая лодка: ближайший соперник
uniform vec4 uPush;                   // высота вытеснения у первой и второй лодки, м
// x — пена, y — насколько точка под корпусом, z — куда корпус давит воду (нос +1, корма −1)
vec3 hull(vec4 boat, vec4 bp) {
  vec2 r = vUV - boat.xy;
  float bf = dot(r, boat.zw) / bp.x, bs = dot(r, vec2(-boat.w, boat.z)) / bp.y;
  // обвод корпуса: острый нос, полная середина, чуть зауженная корма
  float hw = bf > -0.25 ? sqrt(max(0.0, 1.0 - pow(clamp((bf + 0.25) / 1.25, 0.0, 1.0), 2.2))) : 1.0 - 0.22 * pow((-0.25 - bf) / 0.75, 2.0);
  float inHull = step(-1.0, bf) * step(bf, 1.0);
  float dH = abs(bs) - hw;
  float bow = bp.z * inHull * (1.0 - smoothstep(0.0, 0.3, abs(dH - 0.06))) * smoothstep(0.1, 0.95, bf);
  float st = bp.w * (1.0 - smoothstep(0.0, 1.0, length(vec2((bf + 1.1) * 2.6, bs * 1.25))));
  float under = inHull * (1.0 - smoothstep(-0.25, 0.1, dH));
  return vec3(max(bow, st), under, smoothstep(0.15, 0.95, bf) - 0.7 * (1.0 - smoothstep(-1.0, -0.45, bf)));
}
void main() {
  vec2 uv = vUV + uShift;
  float f = 0.0, h = 0.0, hp = 0.0;
  if (uv.x > 0.002 && uv.x < 0.998 && uv.y > 0.002 && uv.y < 0.998) {
    vec4 c = texture2D(uPrev, uv); float t = uStep.w;
    vec4 nb = texture2D(uPrev, uv + vec2(t, 0.0)) + texture2D(uPrev, uv - vec2(t, 0.0)) + texture2D(uPrev, uv + vec2(0.0, t)) + texture2D(uPrev, uv - vec2(0.0, t));
    f = max(0.0, mix(c.r, nb.r * 0.25, uStep.z) * uStep.x - uStep.y);
    if (uWave.w > 0.5) {
      h = (c.g + (c.g - c.b) * uWave.y + uWave.x * (nb.g - 4.0 * c.g)) * uWave.z; hp = c.g;
      // у края окна волна гаснет, а не отражается
      h *= smoothstep(0.0, 0.05, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
    } else { h = c.g; hp = c.b; }
  }
  vec3 a = hull(uBoat, uBoatP), b = hull(uBoat2, uBoatP2);
  f = max(f, max(a.x, b.x));
  if (uWave.w > 0.5) { h = mix(h, a.z * uPush.x, a.y * 0.35); h = mix(h, b.z * uPush.y, b.y * 0.35); }
  gl_FragColor = vec4(f, h, hp, 1.0);
}
`;
