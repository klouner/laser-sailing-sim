// Сцена: движок, небо, океан, свет, тени, отражение лодки, пена, постобработка.
// Лодку и всё остальное сюда добавляет main.js; этот модуль про мир вокруг.
import * as B from './babylon.js';
import { GRID } from '../physics/env.js';
import { makeRipple, RIP } from './seaSpectrum.js';
import { SKY_VERT, SKY_FRAG, SKY_UNIFORMS, OCEAN_VERT, OCEAN_FRAG, OCEAN_UNIFORMS, OCEAN_SAMPLERS, FOAM_FRAG } from './shaders.js';

const DEG = Math.PI / 180;
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// Время суток: высота солнца и цвета неба. Цвета линейные.
export const SKIES = {
  day: { name: 'День', elev: 46, zenith: [0.075, 0.24, 0.66], horizon: [0.46, 0.66, 0.90], haze: [0.72, 0.82, 0.92], sun: [3.3, 3.1, 2.75], cloud: 0.4, deep: [0.012, 0.085, 0.16], scatter: [0.03, 0.34, 0.38], ambient: 0.9 },
  morning: { name: 'Утро', elev: 17, zenith: [0.10, 0.25, 0.60], horizon: [0.66, 0.68, 0.72], haze: [0.86, 0.80, 0.74], sun: [3.2, 2.5, 1.75], cloud: 0.34, deep: [0.012, 0.075, 0.14], scatter: [0.05, 0.30, 0.32], ambient: 0.75 },
  sunset: { name: 'Закат', elev: 6, zenith: [0.07, 0.13, 0.36], horizon: [0.86, 0.42, 0.22], haze: [0.95, 0.52, 0.30], sun: [3.4, 1.7, 0.7], cloud: 0.42, deep: [0.014, 0.05, 0.10], scatter: [0.10, 0.20, 0.20], ambient: 0.55 },
  overcast: { name: 'Пасмурно', elev: 38, zenith: [0.30, 0.34, 0.40], horizon: [0.52, 0.56, 0.60], haze: [0.60, 0.64, 0.68], sun: [0.9, 0.9, 0.9], cloud: 0.95, deep: [0.02, 0.06, 0.09], scatter: [0.04, 0.16, 0.17], ambient: 1.15 },
};
const SUN_AZIMUTH = 35;           // откуда светит солнце, компасный пеленг

// ---------- процедурные текстуры ----------
// Плавный шум, который стыкуется сам с собой: три независимых слоя в каналах R, G, B
function makeNoiseTexture(scene) {
  const N = 256, G = 32, data = new Uint8Array(N * N * 4);
  for (let ch = 0; ch < 3; ch++) {
    const rnd = rng(11 + ch * 97), lat = new Float32Array(G * G);
    for (let i = 0; i < G * G; i++) lat[i] = rnd();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / N * G, fy = y / N * G, x0 = Math.floor(fx), y0 = Math.floor(fy);
      let tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const a = lat[y0 % G * G + x0 % G], b = lat[y0 % G * G + (x0 + 1) % G], c = lat[(y0 + 1) % G * G + x0 % G], d = lat[(y0 + 1) % G * G + (x0 + 1) % G];
      data[(y * N + x) * 4 + ch] = Math.round(255 * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty));
    }
  }
  for (let i = 0; i < N * N; i++) data[i * 4 + 3] = 255;
  const t = B.RawTexture.CreateRGBATexture(data, N, N, scene, true, false, B.Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE; t.anisotropicFilteringLevel = 4;
  return t;
}
// Окружение для отражений на лодке: небольшой куб с градиентом неба и цветом воды снизу
function makeEnvCube(scene, sky) {
  const S = 32, faces = [];
  const dirs = [(u, v) => [1, -v, -u], (u, v) => [-1, -v, u], (u, v) => [u, 1, v], (u, v) => [u, -1, -v], (u, v) => [u, -v, 1], (u, v) => [-u, -v, -1]];
  const enc = (c) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, c)), 1 / 2.2));
  for (let f = 0; f < 6; f++) {
    const data = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const d = dirs[f]((x + 0.5) / S * 2 - 1, (y + 0.5) / S * 2 - 1), L = Math.hypot(d[0], d[1], d[2]), dy = d[1] / L, k = (y * S + x) * 4;
      for (let c = 0; c < 3; c++) {
        let v;
        if (dy >= 0) { const t = Math.pow(1 - dy, 3.2); v = sky.zenith[c] + (sky.horizon[c] - sky.zenith[c]) * t; v += (sky.haze[c] - v) * Math.pow(1 - dy, 12) * 0.85; }
        else { const t = Math.min(1, -dy * 4); v = sky.haze[c] * 0.55 + (sky.deep[c] * 2.2 - sky.haze[c] * 0.55) * t; }
        data[k + c] = enc(v * 0.85);
      }
      data[k + 3] = 255;
    }
    faces.push(data);
  }
  const t = new B.RawCubeTexture(scene, faces, S, B.Constants.TEXTUREFORMAT_RGBA, B.Constants.TEXTURETYPE_UNSIGNED_BYTE, true, false, B.Texture.TRILINEAR_SAMPLINGMODE);
  t.gammaSpace = true;
  return t;
}

// Сетка воды. У лодки ячейки ровные (GRID.cell): сетка переезжает на целое их число, и волны попадают в те же вершины.
// Дальше ячейка растёт в геометрической прогрессии: на любом расстоянии в длину волны, которая там ещё не погашена,
// укладывается не меньше нескольких ячеек (см. reachOf в physics/env.js). Внешние кольца плоские и уходят к горизонту.
function buildOceanGrid(scene) {
  const { cell, flat, grow, half, far, rings } = GRID, tot = half + rings, n1 = 2 * tot + 1, coord = new Float32Array(n1);
  const edge = cell * flat + cell * grow * (Math.pow(grow, half - flat) - 1) / (grow - 1);
  for (let i = 0; i < n1; i++) {
    const k = Math.abs(i - tot);
    let x = k <= flat ? k * cell : cell * flat + cell * grow * (Math.pow(grow, k - flat) - 1) / (grow - 1);
    if (k > half) x = edge * Math.pow(far / edge, (k - half) / rings);
    coord[i] = i < tot ? -x : x;
  }
  const pos = new Float32Array(n1 * n1 * 3), idx = new Uint32Array((n1 - 1) * (n1 - 1) * 6);
  for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) { const k = (j * n1 + i) * 3; pos[k] = coord[i]; pos[k + 2] = coord[j]; }
  let o = 0;
  for (let j = 0; j < n1 - 1; j++) for (let i = 0; i < n1 - 1; i++) { const p = j * n1 + i, q = p + 1, r = p + n1, s = r + 1; idx[o++] = p; idx[o++] = r; idx[o++] = q; idx[o++] = q; idx[o++] = r; idx[o++] = s; }
  const mesh = new B.Mesh('ocean', scene), vd = new B.VertexData();
  vd.positions = pos; vd.indices = idx; vd.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true; mesh.isPickable = false;
  return mesh;
}

export function createWorld(canvas, { antialias = true } = {}) {
  const engine = new B.Engine(canvas, antialias, { preserveDrawingBuffer: false, stencil: false, powerPreference: 'high-performance', alpha: false }, false);
  const scene = new B.Scene(engine);
  scene.useRightHandedSystem = true;              // те же оси, что в физике: x на восток, y вверх, z на юг
  scene.clearColor = new B.Color4(0.5, 0.7, 0.9, 1);
  scene.skipPointerMovePicking = true; scene.autoClearDepthAndStencil = true;

  const camera = new B.TargetCamera('cam', new B.Vector3(-8, 4.5, 6), scene);
  camera.minZ = 0.1; camera.maxZ = 14000; camera.fov = 50 * DEG;
  scene.activeCamera = camera;

  // ---- свет ----
  const sunDir = new B.Vector3(0, 1, 0);
  const sun = new B.DirectionalLight('sun', new B.Vector3(0, -1, 0), scene);
  const hemi = new B.HemisphericLight('sky', new B.Vector3(0, 1, 0), scene);
  hemi.specular = new B.Color3(0, 0, 0);
  const shadowGen = new B.ShadowGenerator(2048, sun);
  shadowGen.usePercentageCloserFiltering = true; shadowGen.filteringQuality = B.ShadowGenerator.QUALITY_MEDIUM;
  shadowGen.bias = 0.003; shadowGen.normalBias = 0.035; shadowGen.darkness = 0.12;
  sun.autoUpdateExtends = true; sun.autoCalcShadowZBounds = true; sun.shadowOrthoScale = 0.08;

  // ---- небо ----
  const noiseTex = makeNoiseTexture(scene);
  B.Effect.ShadersStore.sky2VertexShader = SKY_VERT; B.Effect.ShadersStore.sky2FragmentShader = SKY_FRAG;
  const skyMat = new B.ShaderMaterial('sky', scene, { vertex: 'sky2', fragment: 'sky2' }, { attributes: ['position'], uniforms: ['world', 'viewProjection', 'uDeepFar', ...SKY_UNIFORMS], samplers: ['uNoise'] });
  skyMat.backFaceCulling = false; skyMat.disableDepthWrite = true;
  skyMat.setTexture('uNoise', noiseTex);
  const skyDome = B.CreateSphere('sky', { diameter: 12000, segments: 24 }, scene);
  skyDome.material = skyMat; skyDome.isPickable = false; skyDome.alwaysSelectAsActiveMesh = true;

  // ---- вода ----
  B.Effect.ShadersStore.ocean3VertexShader = OCEAN_VERT; B.Effect.ShadersStore.ocean3FragmentShader = OCEAN_FRAG;
  const halfFloat = engine.getCaps().textureHalfFloatRender && engine.getCaps().textureHalfFloatLinearFiltering;
  // рябь: спектр мелких волн, который видеокарта пересчитывает каждый кадр (gfx/seaSpectrum.js)
  const ripple = makeRipple();
  const rippleTex = new B.ProceduralTexture('ripple', RIP.SIZE, { fragmentSource: ripple.frag }, scene, null, true, false, halfFloat ? B.Constants.TEXTURETYPE_HALF_FLOAT : B.Constants.TEXTURETYPE_UNSIGNED_BYTE);
  rippleTex.wrapU = rippleTex.wrapV = B.Texture.WRAP_ADDRESSMODE; rippleTex.anisotropicFilteringLevel = 4; rippleTex.refreshRate = 1;
  rippleTex.setFloats('uPh', ripple.phases);
  // Три варианта шейдера воды: дешёвый, средний и полный. Собирается только тот, что нужен; сетка и текстуры общие.
  const ocean = buildOceanGrid(scene);
  ocean.alphaIndex = 0;
  const oceanMats = [null, null, null], oceanTex = {};
  const oceanFor = (q) => {
    if (oceanMats[q]) return oceanMats[q];
    const m = new B.ShaderMaterial('ocean' + q, scene, { vertex: 'ocean3', fragment: 'ocean3' }, { attributes: ['position'], uniforms: OCEAN_UNIFORMS, samplers: OCEAN_SAMPLERS, needAlphaBlending: true, defines: ['#define WQ ' + q] });
    m.backFaceCulling = false;
    m.setTexture('uNoise', noiseTex); m.setTexture('uRipTex', rippleTex);
    for (const k in oceanTex) m.setTexture(k, oceanTex[k]);
    oceanMats[q] = m; applySky(m);
    return m;
  };
  const oceanTexture = (name, t) => { oceanTex[name] = t; for (const m of oceanMats) if (m) m.setTexture(name, t); };
  let oceanMat = null;

  // ---- пена от лодки: две текстуры по очереди читают друг друга ----
  const FOAM_SIZE = 48, FOAM_RES = 512;
  const mkFoam = (name) => {
    const t = new B.ProceduralTexture(name, FOAM_RES, { fragmentSource: FOAM_FRAG }, scene, null, false, false, halfFloat ? B.Constants.TEXTURETYPE_HALF_FLOAT : B.Constants.TEXTURETYPE_UNSIGNED_BYTE);
    t.refreshRate = 1; t.wrapU = t.wrapV = B.Texture.CLAMP_ADDRESSMODE; return t;
  };
  const foamA = mkFoam('foamA'), foamB = mkFoam('foamB');
  foamA.setTexture('uPrev', foamB); foamB.setTexture('uPrev', foamA);
  oceanTexture('uFoamTex', foamB);
  const foam = { cx: 0, cz: 0, texel: FOAM_SIZE / FOAM_RES, shift: new B.Vector2(), zero: new B.Vector2(0, 0), step: new B.Color4(), boat: new B.Color4(), boatP: new B.Color4(), boat2: new B.Color4(9, 9, 1, 0), boatP2: new B.Color4(0.04, 0.015, 0, 0), wave: new B.Color4(), push: new B.Color4(), on: true };

  // ---- тень лодки на воде: силуэт, снятый из положения солнца ----
  const sunCam = new B.FreeCamera('sunCam', new B.Vector3(0, 40, 0), scene, false);
  sunCam.mode = B.Camera.ORTHOGRAPHIC_CAMERA; sunCam.minZ = 1; sunCam.maxZ = 120;
  const SH = 11; sunCam.orthoLeft = -SH; sunCam.orthoRight = SH; sunCam.orthoTop = SH; sunCam.orthoBottom = -SH;
  const shadowMask = new B.RenderTargetTexture('shadowMask', 512, scene, { generateMipMaps: false, generateDepthBuffer: true });
  shadowMask.activeCamera = sunCam; shadowMask.clearColor = new B.Color4(0, 0, 0, 0); shadowMask.renderList = []; shadowMask.ignoreCameraViewport = true;
  shadowMask.wrapU = shadowMask.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  scene.customRenderTargets.push(shadowMask);
  oceanTexture('uShadowMask', shadowMask);
  const shadowM = new B.Matrix();

  // ---- отражение лодки ----
  const mirror = new B.MirrorTexture('mirror', { ratio: 0.5 }, scene, false);
  mirror.mirrorPlane = new B.Plane(0, -1, 0, 0); mirror.clearColor = new B.Color4(0, 0, 0, 0); mirror.renderList = [];
  mirror.activeCamera = camera;        // иначе отражение снимется камерой предыдущего прохода, то есть «из солнца»
  scene.customRenderTargets.push(mirror);
  oceanTexture('uMirror', mirror);

  // ---- постобработка ----
  const pipeline = new B.DefaultRenderingPipeline('main', true, scene, [camera]);
  pipeline.imageProcessingEnabled = true;
  const ip = pipeline.imageProcessing;
  ip.toneMappingEnabled = true; ip.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES; ip.exposure = 1.25; ip.contrast = 1.1;
  ip.vignetteEnabled = true; ip.vignetteWeight = 0.9; ip.vignetteStretch = 0.2; ip.vignetteColor = new B.Color4(0, 0, 0, 0);
  pipeline.bloomEnabled = true; pipeline.bloomThreshold = 1.7; pipeline.bloomWeight = 0.28; pipeline.bloomKernel = 56; pipeline.bloomScale = 0.5;
  pipeline.fxaaEnabled = true;

  // ---- время суток ----
  const state = { shift: 0, sky: null, skyKey: '', cloudX: 0, cloudZ: 0, flipMirror: 0, flipShadow: 0, fx: { shadow: true, mirror: true, foam: true, bloom: true, wave: true }, waterQuality: 2 };
  const v3 = (a) => new B.Vector3(a[0], a[1], a[2]);
  let envCube = null;
  const skyMats = [skyMat];                     // материалы, которым нужны цвета неба; берег добавляет сюда свой
  function applySky(m) {
    const s = state.sky; if (!s) return;
    m.setVector3('uSunDir', sunDir); m.setVector3('uSunCol', v3(s.sun)); m.setVector3('uZenith', v3(s.zenith)); m.setVector3('uHorizon', v3(s.horizon)); m.setVector3('uHaze', v3(s.haze));
    if (oceanMats.includes(m)) { m.setVector3('uDeep', v3(s.deep)); m.setVector3('uScatter', v3(s.scatter)); }
  }
  function setSky(key) {
    const s = SKIES[key] || SKIES.day; state.sky = s; state.skyKey = key;
    const az = SUN_AZIMUTH * DEG, el = s.elev * DEG;
    sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    sun.direction.copyFrom(sunDir).scaleInPlace(-1);
    const lum = Math.max(s.sun[0], s.sun[1], s.sun[2]);
    sun.diffuse = new B.Color3(s.sun[0] / lum, s.sun[1] / lum, s.sun[2] / lum); sun.specular = sun.diffuse; sun.intensity = lum * 0.50;
    const amb = (c) => 0.55 * (s.horizon[c] * 0.75 + s.zenith[c] * 0.25) + 0.45 * (s.horizon[0] + s.horizon[1] + s.horizon[2]) / 3;
    hemi.diffuse = new B.Color3(amb(0), amb(1), amb(2));
    hemi.groundColor = new B.Color3(s.deep[0] * 2 + 0.03, s.deep[1] * 2 + 0.03, s.deep[2] * 2 + 0.03); hemi.intensity = 0.42 * s.ambient;
    for (const m of skyMats) applySky(m);
    for (const m of oceanMats) if (m) applySky(m);
    skyMat.setVector3('uDeepFar', new B.Vector3(s.deep[0] * 1.4 + s.haze[0] * 0.12, s.deep[1] * 1.4 + s.haze[1] * 0.12, s.deep[2] * 1.4 + s.haze[2] * 0.12));
    if (envCube) envCube.dispose();
    envCube = makeEnvCube(scene, s); scene.environmentTexture = envCube; scene.environmentIntensity = 0.40 * s.ambient;
  }
  setSky('day');
  oceanMat = oceanFor(2); ocean.material = oceanMat;

  // ---- регистрация мешей лодки: кто отбрасывает тень и кто отражается ----
  // Лодка рисуется четыре раза за кадр: сама, в карту теней, в тень на воде и в отражение. Поэтому в три последних
  // прохода идёт только то, что в них можно разглядеть:
  //  - мелочь (блоки, утки, люверсы — меньше 300 треугольников) не отбрасывает тень и не отражается;
  //  - у чужого предмета (катер, знаки) указан anchor — узел, по которому меряется расстояние до лодки ученика:
  //    дальше GATE_FAR метров он из этих проходов убирается. Списки проходов движок рисует целиком, не глядя, видно ли.
  const GATE_FAR = 70, gates = new Map();
  const lists = () => [shadowGen.getShadowMap().renderList, shadowMask.renderList, mirror.renderList];
  function addBoatMesh(mesh, { cast = true, receive = true, reflect = true, anchor = null } = {}) {
    if (mesh.getTotalIndices() < 900) { cast = false; reflect = false; }
    if (receive) mesh.receiveShadows = true;
    if (!cast && !reflect) return;
    if (anchor) { let g = gates.get(anchor); if (!g) { g = { on: true, items: [] }; gates.set(anchor, g); } g.items.push({ mesh, cast, reflect }); }
    if (cast) { shadowGen.addShadowCaster(mesh, false); shadowMask.renderList.push(mesh); }
    if (reflect) mirror.renderList.push(mesh);
  }
  let gateTick = 0;
  function updateGates(x, z) {
    if (++gateTick % 20) return;
    for (const [anchor, g] of gates) {
      const p = anchor.getAbsolutePosition(), want = anchor.isEnabled() && Math.hypot(p.x - x, p.z - z) < (g.on ? GATE_FAR + 10 : GATE_FAR);
      if (want === g.on) continue;
      g.on = want; const [a, b, c] = lists();
      for (const it of g.items) for (const [l, use] of [[a, it.cast], [b, it.cast], [c, it.reflect]]) { if (!use) continue; const i = l.indexOf(it.mesh); if (want && i < 0) l.push(it.mesh); else if (!want && i >= 0) l.splice(i, 1); }
    }
  }
  // На телефоне отражение и тень на воде обновляются через кадр, по очереди: рябь скрывает задержку в один кадр.
  // Карта теней самой лодки считается каждый кадр: тень на палубе не должна дрожать.
  let lite = false, stagger = 0;
  function setLite(v) { lite = !!v; applyRates(); }
  function applyRates() {
    const r = lite ? 2 : 1;
    mirror.refreshRate = state.fx.mirror ? r : 0; shadowMask.refreshRate = state.fx.shadow ? 1 : 0;
    stagger = lite && state.fx.shadow && state.fx.mirror ? 2 : 0;       // тень на воде переводится на свой такт кадром позже отражения
    if (lite && state.fx.shadow && !state.fx.mirror) shadowMask.refreshRate = 2;
  }

  // ---- кадр ----
  const U = { compass: new B.Vector4(0, 0, 3.6, 1), windMark: new B.Vector4(0, -1, 1, 1), ripOff: new B.Vector4(), ripOff2: new B.Vector4(), ripAmp: new B.Vector4(), sea2: new B.Vector4(), wind: new B.Vector2(0, -1), ripB: new B.Vector4(), ripC: new B.Vector4(), line: new B.Vector4(), foamWin: new B.Vector4(), sea: new B.Vector4(), fx: new B.Vector4(1, 1, 0, 0), screen: new B.Vector2(1, 1), cloud: new B.Vector3(), pivot: new B.Vector2(), fwd: new B.Vector2(), plane: new B.Vector3() };
  const marks = new Array(16).fill(0), markCol = new Array(16).fill(0);
  let ripT = 0;
  const rip = { a: [0, 0], b: [0, 0], c: [0, 0], px: null, pz: null };
  const frac = (v) => v - Math.floor(v);
  // f: { dt, paused, x, z, fx, fz, speed, capsized, windFrom (град), windKn, compass 0..1, noGo, arrow, marks: [{x,z,r,a,color:[r,g,b]}] }
  function update(env, f) {
    updateGates(f.x, f.z);
    if (stagger && --stagger === 0) { shadowMask.refreshRate = 2; shadowMask.resetRefreshCounter(); }
    const dt = f.paused ? 0 : f.dt, s = state.sky;
    const wa = (f.windFrom + 180) * DEG, wx = Math.sin(wa), wz = -Math.cos(wa);
    // небо и вода стоят вокруг камеры; сетка воды переезжает целыми метрами, волны при этом считаются в мировых координатах
    skyDome.position.copyFrom(camera.position); skyDome.position.y = 0;
    // сетка переезжает на целое число своих ближних ячеек: волны у лодки каждый раз попадают в те же вершины и не «дышат»
    ocean.position.set(Math.round(f.x / GRID.cell) * GRID.cell, 0, Math.round(f.z / GRID.cell) * GRID.cell);
    state.cloudX += wx * dt * 0.0016; state.cloudZ += wz * dt * 0.0016;
    U.cloud.set(state.cloudX % 1, state.cloudZ % 1, s.cloud);
    skyMat.setVector3('uCloudP', U.cloud); oceanMat.setVector3('uCloudP', U.cloud);
    // волны
    U.pivot.set(env.pivotX, env.pivotZ); U.fwd.set(env.boat.fx, env.boat.fz); U.plane.set(env.boat.heave, env.boat.sf, env.boat.ss);
    oceanMat.setArray2('uWaveDir', env.u.dir); oceanMat.setArray4('uWaveP', env.u.p); oceanMat.setArray2('uWaveFade', env.u.fade);
    oceanMat.setArray2('uGustQ', env.u.gustQ); oceanMat.setArray2('uGustP', env.u.gustP);
    oceanMat.setVector2('uPivot', U.pivot); oceanMat.setVector2('uBoatFwd', U.fwd); oceanMat.setVector3('uBoatPlane', U.plane); oceanMat.setFloat('uBoatMask', env.boat.mask);
    // Всё, что лежит на поверхности (рябь, шумы пены, полосы), сносится под ветер с одной скоростью, 0,3 м/с:
    // у воды одна система отсчёта, слои не ползут навстречу друг другу. Волны внутри ряби бегут по ветру сами, каждая со своей скоростью.
    ripT += dt;
    const DRIFT = 0.3, px = env.pivotX, pz = env.pivotZ, D = ripT * DRIFT, rx = wx * 0.8 - wz * 0.6, rz = wx * 0.6 + wz * 0.8;
    // Рябь повёрнута по ходу волн и привязана к воде: когда опорная точка (лодка) переезжает, сдвиг выборки это возмещает.
    const dwx = Math.sin(env.waveAngle), dwz = -Math.cos(env.waveAngle);
    if (rip.px === null) { rip.px = px; rip.pz = pz; }
    const mx = px - rip.px, mz = pz - rip.pz; rip.px = px; rip.pz = pz;
    const along = mx * dwx + mz * dwz - DRIFT * dt, across = -mx * dwz + mz * dwx;
    const rc = Math.cos(RIP.ROT), rs = Math.sin(RIP.ROT);
    rip.a[0] = frac(rip.a[0] + along / RIP.TA); rip.a[1] = frac(rip.a[1] + across / RIP.TA);
    rip.b[0] = frac(rip.b[0] + along / RIP.TB); rip.b[1] = frac(rip.b[1] + across / RIP.TB);
    rip.c[0] = frac(rip.c[0] + (along * rc - across * rs) / RIP.TC); rip.c[1] = frac(rip.c[1] + (along * rs + across * rc) / RIP.TC);
    U.wind.set(dwx, dwz); U.ripOff.set(rip.a[0], rip.a[1], rip.b[0], rip.b[1]); U.ripOff2.set(rip.c[0], rip.c[1], 0, 0);
    oceanMat.setVector2('uWindDir', U.wind); oceanMat.setVector4('uRipOff', U.ripOff); oceanMat.setVector4('uRipOff2', U.ripOff2);
    rippleTex.setFloats('uPh', ripple.step(dt));
    // Сила ряби по ветру. Средний квадрат уклона морской поверхности по Коксу и Манку (1954): 0,003 + 0,00512·U.
    // Часть его уже дают крупные волны, остальное делится между средними волнами, двумя наборами ряби и тем, что мельче текстуры.
    const ws = env.windS || 0, rest = Math.max(0.0015, (0.003 + 0.00512 * ws - env.slopeVar) * Math.min(1, Math.max(0.12, (ws - 0.4) / 2.2)));
    U.ripAmp.set(Math.sqrt(0.13 * rest), Math.sqrt(0.26 * rest), Math.sqrt(0.33 * rest), 0.28 * rest); oceanMat.setVector4('uRipAmp', U.ripAmp);
    U.ripB.set(0, 0, frac(px * 0.31 - wx * 0.31 * D), frac(pz * 0.31 - wz * 0.31 * D));
    U.ripC.set(frac((px * 0.8 - pz * 0.6) * 0.9 - rx * 0.9 * D), frac((px * 0.6 + pz * 0.8) * 0.9 - rz * 0.9 * D), frac(px * 1.7 - wx * 1.7 * D), frac(pz * 1.7 - wz * 1.7 * D));
    oceanMat.setVector4('uRipB', U.ripB); oceanMat.setVector4('uRipC', U.ripC); oceanMat.setFloat('uDriftT', D);
    // сколько воды проходит мимо камеры за кадр: по этому мелкий узор сглаживается на ходу
    const stepM = state.shiftForce !== undefined ? state.shiftForce : Math.abs(f.speed || 0) * Math.min(dt, 0.05);
    state.shift += (stepM - state.shift) * (state.shiftForce !== undefined ? 1 : 0.15);
    oceanMat.setFloat('uShift', state.shift);
    U.sea.set(env.whitecap, env.gustOn, f.windKn, env.ampTotal); oceanMat.setVector4('uSea', U.sea);
    // доля площади под барашками по Монахану и О'Мюрхертаю (1980): по ней ставится порог для далёких белых точек
    const cover = 3.84e-6 * Math.pow(Math.max(ws, 0.1), 3.41), waveOn = state.fx.wave && halfFloat;
    U.sea2.set(env.foamJ, env.peakL, waveOn ? 1 : 0, Math.max(0.8, 0.97 - 10 * cover)); oceanMat.setVector4('uSea2', U.sea2);
    oceanMat.setVector3('uCam', camera.position);
    U.screen.set(engine.getRenderWidth(), engine.getRenderHeight()); oceanMat.setVector2('uScreen', U.screen);
    // разметка
    U.compass.set(f.x, f.z, 3.6, f.compass); oceanMat.setVector4('uCompass', U.compass);
    const wf = f.windFrom * DEG; U.windMark.set(Math.sin(wf), -Math.cos(wf), f.noGo ? 1 : 0, f.arrow ? 1 : 0); oceanMat.setVector4('uWindMark', U.windMark);
    for (let i = 0; i < 4; i++) {
      const m = f.marks && f.marks[i];
      marks[i * 4] = m ? m.x : 0; marks[i * 4 + 1] = m ? m.z : 0; marks[i * 4 + 2] = m ? m.r : 1; marks[i * 4 + 3] = m ? m.a : 0;
      markCol[i * 4] = m ? m.color[0] : 0; markCol[i * 4 + 1] = m ? m.color[1] : 0; markCol[i * 4 + 2] = m ? m.color[2] : 0; markCol[i * 4 + 3] = 1;
    }
    oceanMat.setArray4('uMarks', marks); oceanMat.setArray4('uMarkCol', markCol);
    const ln = f.line; U.line.set(ln ? ln.x0 : 0, ln ? ln.z0 : 0, ln ? ln.x1 : 1, ln ? ln.z1 : 0); oceanMat.setVector4('uLine', U.line); oceanMat.setFloat('uLineA', ln ? ln.a : 0);

    // пена: окно едет за лодкой целыми текселями
    const tx = foam.texel, cx = Math.round(f.x / tx) * tx, cz = Math.round(f.z / tx) * tx;
    let sx = (cx - foam.cx) / FOAM_SIZE, sz = (cz - foam.cz) / FOAM_SIZE;
    if (Math.abs(sx) > 0.5 || Math.abs(sz) > 0.5) { sx = 2; sz = 2; }        // лодку переставили: след стирается
    foam.cx = cx; foam.cz = cz; foam.shift.set(sx, sz);
    // два шага симуляции за кадр: затухание и размытие поделены пополам
    // пена живёт около шести секунд; затухание и расплывание считаются от времени, а не от числа кадров
    const life = 6, decay = dt > 0 ? Math.exp(-dt / life / 2) : 1;
    foam.step.set(decay, dt * 0.012, Math.min(0.2, dt * 2.5), 1 / FOAM_RES);
    const sp = f.capsized ? 0 : Math.abs(f.speed);
    foam.boat.set((f.x - cx) / FOAM_SIZE + 0.5, (f.z - cz) / FOAM_SIZE + 0.5, f.fx, f.fz);
    // чем быстрее лодка, тем больше пены у носа и за кормой: на малом ходу следа почти нет, на глиссировании он длинный
    const bowK = (v) => Math.min(1, Math.max(0, (v - 0.8) / 3.0)), sternK = (v) => 0.75 * Math.min(1, Math.max(0, (v - 0.5) / 5.5)) + 0.25 * Math.min(1, Math.max(0, (v - 0.4) / 1.2));
    foam.boatP.set(2.12 / FOAM_SIZE, 0.7 / FOAM_SIZE, dt > 0 ? bowK(sp) : 0, dt > 0 ? sternK(sp) : 0);
    // след ближайшего соперника, если он в окне пены
    const w2 = f.wake2, sp2 = w2 ? Math.abs(w2.speed) : 0;
    if (w2) foam.boat2.set((w2.x - cx) / FOAM_SIZE + 0.5, (w2.z - cz) / FOAM_SIZE + 0.5, w2.fx, w2.fz); else foam.boat2.set(9, 9, 1, 0);
    foam.boatP2.set(2.12 / FOAM_SIZE, 0.7 / FOAM_SIZE, w2 && dt > 0 ? bowK(sp2) : 0, w2 && dt > 0 ? sternK(sp2) : 0);
    // кильватерная волна: шаг волнового уравнения. Скорость волны 1,1 м/с: клин за лодкой сужается с ходом
    const dts = dt / 2, cw = 1.1 * dts / foam.texel;
    foam.wave.set(Math.min(0.45, cw * cw), Math.exp(-dts * 0.5), Math.exp(-dts * 0.12), waveOn && dt > 0 ? 1 : 0);
    const pushK = (v) => 0.22 * Math.min(1, Math.max(0, (v - 0.3) / 3.2));
    foam.push.set(pushK(sp), w2 ? pushK(sp2) : 0, 0, 0);
    for (const t of [foamA, foamB]) { t.setColor4('uStep', foam.step); t.setColor4('uBoat', foam.boat); t.setColor4('uBoatP', foam.boatP); t.setColor4('uBoat2', foam.boat2); t.setColor4('uBoatP2', foam.boatP2); t.setColor4('uWave', foam.wave); t.setColor4('uPush', foam.push); }
    foamA.setVector2('uShift', foam.shift); foamB.setVector2('uShift', foam.zero);
    U.foamWin.set(cx, cz, FOAM_SIZE, state.fx.foam ? 1 : 0); oceanMat.setVector4('uFoamWin', U.foamWin);

    // свет и тени стоят вокруг лодки
    sun.position.set(f.x + sunDir.x * 40, sunDir.y * 40 + 1, f.z + sunDir.z * 40);
    sunCam.position.set(f.x + sunDir.x * 50, sunDir.y * 50 + 0.5, f.z + sunDir.z * 50);
    sunCam.setTarget(new B.Vector3(f.x, 0.5, f.z));
    sunCam.getViewMatrix().multiplyToRef(sunCam.getProjectionMatrix(), shadowM);
    oceanMat.setMatrix('uShadowM', shadowM);
    mirror.mirrorPlane.d = env.boat.heave;
    U.fx.set(state.fx.shadow ? 1 : 0, state.fx.mirror ? 1 : 0, state.flipMirror, state.flipShadow); oceanMat.setVector4('uFx', U.fx);
  }

  // Уровень эффектов: 0 — дешёвый шейдер воды, без свечения и тени на воде; 1 — средние волны, облака в отражении,
  // свечение, тень на воде; 2 — ещё кильватерная волна, след пены за гребнями и отражение лодки
  function setEffects(level, shadowSize) {
    const q = level >= 2 ? 2 : level >= 1 ? 1 : 0;
    oceanMat = oceanFor(q); ocean.material = oceanMat; state.fx.wave = q >= 2; state.waterQuality = q;
    state.fx.mirror = level >= 2; state.fx.foam = true; state.fx.shadow = level >= 1; state.fx.bloom = level >= 1;      // след на воде нужен на любом качестве: он недорог
    pipeline.bloomEnabled = state.fx.bloom;
    applyRates();
    foamA.refreshRate = foamB.refreshRate = state.fx.foam ? 1 : 0;
    if (shadowSize && shadowGen.mapSize !== shadowSize) shadowGen.mapSize = shadowSize;
  }

  // Картинка рисуется мельче экрана и растягивается: сглаживание краёв тогда только мылит. Вместо него — лёгкая резкость.
  function setUpscaled(v) {
    if (state.upscaled === v) return; state.upscaled = v;
    pipeline.fxaaEnabled = !v;
    try { pipeline.sharpenEnabled = v; if (v) { pipeline.sharpen.edgeAmount = 0.22; pipeline.sharpen.colorAmount = 1; } } catch (e) { pipeline.fxaaEnabled = true; }
  }
  return { B, engine, scene, camera, skyMats, setUpscaled, sun, sunDir, shadowGen, pipeline, ocean, get oceanMat() { return oceanMat; }, rippleTex, skyDome, mirror, shadowMask, noiseTex, state, setSky, addBoatMesh, update, setEffects, setLite, render: () => scene.render() };
}
