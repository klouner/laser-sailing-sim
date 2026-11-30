// Акватория вокруг дистанции: берег с холмами, посёлок с причалом и яхтами, маяк на островке, чайки.
// Всё строится из формул при загрузке, файлов моделей нет. Берег стоит на месте: лодка ходит в бухте перед ним.
import * as B from './babylon.js';
import { SKY_GLSL, SKY_UNIFORMS } from './shaders.js';
import { hash, noise2, fbm2, step01, TH0, TH1, DEPTH, COVE_TH, PIER_TH, shoreR, landH, polar, SPOT, ROCKS, turn, layout } from '../model/bay.js';
import { loadPlaces } from './places3d.ts';

const DEG = Math.PI / 180;
const VERT = /* glsl */`
precision highp float;
attribute vec3 position; attribute vec3 normal; attribute vec4 color;
uniform mat4 world; uniform mat4 viewProjection;
varying vec3 vW; varying vec3 vN; varying vec4 vC;
void main() { vec4 w = world * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(world) * normal); vC = color; gl_Position = viewProjection * w; }
`;
// Цвет вершины — цвет поверхности; альфа меньше единицы помечает то, что светится само: окна (0.5) и лампу маяка (0).
const FRAG = /* glsl */`
precision highp float;
varying vec3 vW; varying vec3 vN; varying vec4 vC;
uniform vec3 uCam; uniform vec2 uGlow;          // x — проблеск маяка 0..1, y — сумерки 0..1
${SKY_GLSL}
void main() {
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
  float d = max(dot(n, uSunDir), 0.0), up = n.y * 0.5 + 0.5;
  vec3 col = vC.rgb * (uSunCol * 0.42 * d + uHorizon * (0.2 + 0.3 * up) + uZenith * 0.2 * up);
  float e = 1.0 - vC.a;
  col += e > 0.75 ? vec3(1.0, 0.86, 0.55) * (0.6 + 14.0 * uGlow.x) : vC.rgb * e * (0.4 + 7.0 * uGlow.y);
  // под водой всё уходит в цвет глубины: иначе подводная часть скал видна сквозь воду тёмным блином
  col = mix(col, uZenith * 0.16 + vec3(0.0, 0.012, 0.02), (1.0 - smoothstep(-1.3, -0.05, vW.y)) * 0.9);
  vec3 toP = vW - uCam; float dist = length(toP);
  // та же дымка, что на воде: вдали всё уходит в цвет неба над горизонтом
  float fog = 1.0 - exp(-pow(dist / 2700.0, 1.5));
  col = mix(col, skyColor(normalize(vec3(toP.x, 0.012 * dist, toP.z)), 0.0, 0.0), fog * (e > 0.75 ? 0.5 : 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createScenery(world) {
  const scene = world.scene;
  B.Effect.ShadersStore.scenery2VertexShader = VERT; B.Effect.ShadersStore.scenery2FragmentShader = FRAG;
  const mat = new B.ShaderMaterial('scenery', scene, { vertex: 'scenery2', fragment: 'scenery2' }, { attributes: ['position', 'normal', 'color'], uniforms: ['world', 'viewProjection', 'uCam', 'uGlow', ...SKY_UNIFORMS], samplers: ['uNoise'] });
  mat.backFaceCulling = false; mat.setTexture('uNoise', world.noiseTex);
  world.skyMats.push(mat);

  // ---- рельеф ----
  { const NA = 230, NR = 28, pos = [], col = [], idx = [], row = NR + 1;
    const SAND = [0.50, 0.44, 0.32], GRASS = [0.17, 0.25, 0.09], WOOD = [0.055, 0.115, 0.05], ROCK = [0.27, 0.25, 0.23], FIELD = [0.33, 0.31, 0.13];
    for (let i = 0; i <= NA; i++) {
      const th = TH0 + (TH1 - TH0) * i / NA, r0 = shoreR(th);
      for (let k = 0; k <= NR; k++) {
        const t = Math.pow(k / NR, 1.5), r = r0 - 12 + t * DEPTH, h = k === 0 ? -3 : landH(th, r), [x, z] = polar(th, r);
        pos.push(x, h, z);
        const wood = step01(0.42, 0.6, fbm2(th * 0.3 + 4, t * 14 + 2)), field = step01(0.62, 0.7, noise2(th * 0.2 + 9, t * 9));
        let c = GRASS.map((g, q) => g + (WOOD[q] - g) * wood); c = c.map((g, q) => g + (FIELD[q] - g) * field * (1 - wood));
        const rock = step01(170, 250, h), sand = 1 - step01(1.2, 4.5, h);
        c = c.map((g, q) => (g + (ROCK[q] - g) * rock) * (1 - sand) + SAND[q] * sand);
        col.push(c[0], c[1], c[2], 1);
      }
    }
    for (let i = 0; i < NA; i++) for (let k = 0; k < NR; k++) { const a = i * row + k, b = a + 1, c = a + row, d = c + 1; idx.push(a, b, c, b, d, c); }
    const m = new B.Mesh('land', scene), vd = new B.VertexData(); vd.positions = pos; vd.indices = idx; vd.colors = col; vd.normals = [];
    B.VertexData.ComputeNormals(pos, idx, vd.normals);
    for (let i = 1; i < vd.normals.length; i += 3) if (vd.normals[i] < 0) { vd.normals[i - 1] *= -1; vd.normals[i] *= -1; vd.normals[i + 1] *= -1; }
    vd.applyToMesh(m); m.material = mat; m.isPickable = false; m.alwaysSelectAsActiveMesh = true; }

  // ---- постройки, причал, яхты, маяк: примитивы, покрашенные по вершинам и склеенные в одну сетку ----
  // Это простые фигуры: они стоят с первого кадра, а когда в фоне загрузятся модели из Blender (places3d.ts),
  // фигура каждого места уступает своей модели. tag — к какому месту относится деталь.
  const parts = []; let tag = 'village';
  const paint = (m, rgb, a = 1) => { m._tag = tag; const n = m.getTotalVertices(), c = new Float32Array(n * 4); for (let i = 0; i < n; i++) { c[i * 4] = rgb[0]; c[i * 4 + 1] = rgb[1]; c[i * 4 + 2] = rgb[2]; c[i * 4 + 3] = a; } m.setVerticesData(B.VertexBuffer.ColorKind, c); parts.push(m); return m; };
  const box = (w, h, d, x, y, z, rot, rgb, a) => { const m = B.CreateBox('b', { width: w, height: h, depth: d }, scene); m.position.set(x, y, z); m.rotation.y = rot; return paint(m, rgb, a); };
  const cyl = (d0, d1, h, x, y, z, rgb, a, seg = 14) => { const m = B.CreateCylinder('c', { diameterBottom: d0, diameterTop: d1, height: h, tessellation: seg }, scene); m.position.set(x, y, z); return paint(m, rgb, a); };
  const WHITE = [0.72, 0.71, 0.67], RED = [0.5, 0.06, 0.04], ROOF = [0.36, 0.11, 0.06], DARK = [0.05, 0.055, 0.06], WOODC = [0.25, 0.19, 0.13], GLASS = [0.9, 0.75, 0.4];
  // посёлок на мысу
  { let seed = 1; const rnd = () => hash(seed++, 7.3);
    for (let i = 0; i < 34; i++) {
      const th = 50 + rnd() * 26, r = shoreR(th) + 35 + rnd() * 260, [x, z] = polar(th, r), y = landH(th, r);
      const w = 8 + rnd() * 9, d = 7 + rnd() * 5, h = 4.5 + rnd() * 5, rot = rnd() * Math.PI, wall = rnd() < 0.3 ? [0.6, 0.5, 0.36] : WHITE;
      box(w, h, d, x, y + h / 2 - 0.5, z, rot, wall);
      box(w * 0.5, h * 0.22, d * 1.01, x, y + h * 0.5, z, rot, GLASS, 0.5);                     // полоса окон
      const roof = B.CreateCylinder('r', { diameter: d * 1.25, height: w * 1.06, tessellation: 3 }, scene);
      roof.rotation.set(0, rot, Math.PI / 2); roof.position.set(x, y + h - 0.5 + d * 0.16, z); roof.scaling.x = 0.55; paint(roof, rnd() < 0.5 ? ROOF : [0.2, 0.2, 0.22]);
    }
    // церковь с колокольней: ориентир на берегу
    const [cx, cz] = polar(66, shoreR(66) + 150), cy = landH(66, shoreR(66) + 150);
    box(11, 9, 20, cx, cy + 4, cz, 0.4, WHITE); cyl(5, 5, 20, cx + 8, cy + 9.5, cz - 6, WHITE); cyl(5.6, 0.2, 9, cx + 8, cy + 24, cz - 6, [0.16, 0.24, 0.2], 1, 8);
    // причал и яхты у него
    tag = 'pier';
    const thP = PIER_TH, rP = shoreR(thP), [px, pz] = polar(thP, rP - 55), ang = Math.PI / 2 - (thP + 180) * DEG;
    box(130, 0.5, 5, px, 1.5, pz, ang, WOODC);
    for (let i = 0; i < 9; i++) { const [qx, qz] = polar(thP, rP - 115 + i * 14); cyl(0.5, 0.5, 4, qx + 2.4 * Math.cos(thP * DEG), 0.2, qz + 2.4 * Math.sin(thP * DEG), DARK, 1, 6); }
    for (let i = 0; i < 9; i++) {
      const s = i % 2 ? 1 : -1, [qx, qz] = polar(thP, rP - 110 + Math.floor(i / 2) * 20 + rnd() * 5);
      const ox = s * (8 + rnd() * 2) * Math.cos(thP * DEG), oz = s * (8 + rnd() * 2) * Math.sin(thP * DEG), L = 8 + rnd() * 5;
      box(L, 1.5, 2.8, qx + ox, 0.5, qz + oz, ang + 0.05 * s, rnd() < 0.3 ? [0.04, 0.07, 0.2] : WHITE); box(L * 0.4, 0.9, 2.0, qx + ox, 1.6, qz + oz, ang, WHITE);
      cyl(0.16, 0.1, L * 1.25, qx + ox, 1.2 + L * 0.62, qz + oz, [0.6, 0.6, 0.6], 1, 6);
    } }
  // маяк на островке к северо-западу
  tag = 'lighthouse';
  const LH = [SPOT.lighthouse.x, SPOT.lighthouse.z];
  { const [x, z] = LH;
    const rock = B.CreateSphere('rock', { diameter: 70, segments: 10 }, scene); rock.scaling.set(1, 0.11, 0.7); rock.position.set(x, -0.6, z); rock.rotation.y = 0.6; paint(rock, [0.2, 0.19, 0.18]);
    const rock2 = B.CreateSphere('rock2', { diameter: 34, segments: 8 }, scene); rock2.scaling.set(1, 0.16, 0.8); rock2.position.set(x + 30, -0.8, z + 10); paint(rock2, [0.17, 0.16, 0.15]);
    cyl(7.4, 6.6, 6, x, 5.5, z, RED); cyl(6.6, 5.9, 6, x, 11.5, z, WHITE); cyl(5.9, 5.2, 6, x, 17.5, z, RED); cyl(5.2, 4.6, 6, x, 23.5, z, WHITE);
    cyl(6.6, 6.6, 0.5, x, 26.7, z, DARK); cyl(3.4, 3.4, 3.4, x, 28.6, z, GLASS, 0, 10); cyl(4.2, 0.3, 2.6, x, 31.6, z, RED, 1, 10);
    box(9, 4.5, 6.5, x - 9, 4.2, z + 3, 0.3, WHITE); box(9.6, 0.5, 7, x - 9, 6.7, z + 3, 0.3, ROOF); }

  // ---- места, которые можно найти: остров, скалы, шхуна, форт, бухта. Размеры и положение в model/bay.js ----
  const blob = (d, sx, sy, sz, x, y, z, rot, rgb, seg = 10) => { const m = B.CreateSphere('blob', { diameter: d, segments: seg }, scene); m.scaling.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.y = rot; return paint(m, rgb); };
  const STONE = [0.3, 0.27, 0.24], SANDC = [0.56, 0.5, 0.36], PINE = [0.055, 0.13, 0.065], TRUNK = [0.2, 0.13, 0.08];
  // остров с соснами: песчаная отмель, холм и деревья по нему
  tag = 'island';
  { const I = SPOT.island, top = 6.4;
    blob(2, I.a * 1.24, 1.9, I.b * 1.3, I.x, -0.55, I.z, I.rot, SANDC, 14);
    blob(2, I.a, top + 1, I.b, I.x, -1, I.z, I.rot, [0.19, 0.26, 0.1], 14);
    let seed = 40; const rnd = () => hash(seed++, 3.7);
    for (let i = 0; i < 13; i++) {
      const a = rnd() * 6.283, q = 0.15 + 0.6 * Math.sqrt(rnd()), lx = Math.cos(a) * q * I.a, lz = Math.sin(a) * q * I.b, w = turn(I, lx, lz);
      const y = -1 + (top + 1) * Math.sqrt(Math.max(0, 1 - q * q)) - 0.3, hgt = 7 + rnd() * 5;
      cyl(0.55, 0.4, hgt * 0.45, w.x, y + hgt * 0.22, w.z, TRUNK, 1, 6);
      cyl(hgt * 0.5, 0.3, hgt * 0.55, w.x, y + hgt * 0.62, w.z, PINE, 1, 7); cyl(hgt * 0.34, 0.1, hgt * 0.42, w.x, y + hgt * 0.95, w.z, PINE, 1, 7);
    }
    const hut = turn(I, -I.a * 0.72, I.b * 0.25); box(4.5, 2.6, 3.4, hut.x, 2.6, hut.z, I.rot + 0.3, WOODC); box(5, 0.35, 3.9, hut.x, 4.05, hut.z, I.rot + 0.3, DARK); }
  tag = 'rocks';
  // три скалы: каждая сложена из гранёных глыб, сдвинутых и повёрнутых друг относительно друга
  { const R = SPOT.rocks; let seed = 90; const rnd = () => hash(seed++, 5.1);
    const chunk = (d0, d1, h, x, y, z, rgb, seg) => { const m = B.CreateCylinder('rk', { diameterBottom: d0, diameterTop: d1, height: h, tessellation: seg }, scene); m.position.set(x, y, z); m.rotation.set((rnd() - 0.5) * 0.22, rnd() * 6.28, (rnd() - 0.5) * 0.22); m.convertToFlatShadedMesh(); return paint(m, rgb); };
    ROCKS.forEach((k, i) => {
      const x = R.x + k.dx, z = R.z + k.dz, c = STONE.map((v) => v * (0.92 + 0.1 * i));
      chunk(k.d * 1.9, k.d * 1.25, 2.4, x + (rnd() - 0.5) * 2, 0.1, z + (rnd() - 0.5) * 2, c.map((v) => v * 0.78), 7);        // подошва, её лижет волна
      let y = 0.8, d = k.d, ox = 0, oz = 0;
      for (let j = 0; j < 4; j++) {
        const h = k.h * [0.36, 0.3, 0.24, 0.16][j], d1 = d * (0.78 - 0.05 * j) * (0.9 + 0.2 * rnd());
        chunk(d, d1, h * 1.12, x + ox, y + h / 2, z + oz, c.map((v) => v * (0.92 + 0.16 * rnd())), 5 + (j + i) % 3);
        y += h; d = d1 * 1.04; ox += (rnd() - 0.5) * d * 0.28; oz += (rnd() - 0.5) * d * 0.28;
      }
      for (let j = 0; j < 3; j++) { const a = rnd() * 6.28, q = k.d * (0.7 + 0.5 * rnd()), sd = 1.6 + rnd() * 2.2; chunk(sd, sd * 0.5, sd * 0.8, x + Math.cos(a) * q, 0.1, z + Math.sin(a) * q, c.map((v) => v * 0.7), 5); }   // обломки у воды
    }); }
  tag = 'wreck';
  // затонувшая шхуна: корпус лежит на борту под самой водой, над водой нос, две мачты и рей
  { const W = SPOT.wreck, root = new B.TransformNode('wreck', scene); root.position.set(W.x, -0.9, W.z); root.rotation.set(0.5, W.rot, 0.2);
    const part = (m) => { m.parent = root; return m; }, RUST = [0.3, 0.17, 0.1], OLD = [0.27, 0.2, 0.13];
    const hull = part(B.CreateSphere('wh', { diameter: 2, segments: 12 }, scene)); hull.scaling.set(13, 2.6, 3.3); paint(hull, RUST);
    const deck = part(B.CreateBox('wd', { width: 19, height: 0.3, depth: 4.6 }, scene)); deck.position.y = 1.5; paint(deck, OLD);
    const cabin = part(B.CreateBox('wc', { width: 4.5, height: 1.8, depth: 3 }, scene)); cabin.position.set(-5, 2.4, 0); paint(cabin, OLD);
    for (const [x, h] of [[4.5, 17], [-3.5, 14]]) { const m = part(B.CreateCylinder('wm', { diameterBottom: 0.6, diameterTop: 0.32, height: h, tessellation: 7 }, scene)); m.position.set(x, 1.5 + h / 2, 0); paint(m, OLD); }
    for (let i = 0; i < 7; i++) { const rib = part(B.CreateBox('wr', { width: 0.3, height: 0.35, depth: 6.4 }, scene)); rib.position.set(-9 + i * 3, 1.72, 0); paint(rib, RUST.map((v) => v * 0.75)); }   // бимсы палубы
    const rail = part(B.CreateBox('wl', { width: 21, height: 0.7, depth: 0.25 }, scene)); rail.position.set(0, 1.9, -2.4); paint(rail, OLD);
    const yard = part(B.CreateCylinder('wy', { diameter: 0.28, height: 8, tessellation: 6 }, scene)); yard.rotation.x = Math.PI / 2; yard.position.set(4.5, 13.5, 0); paint(yard, OLD);
    const sprit = part(B.CreateCylinder('ws', { diameterBottom: 0.4, diameterTop: 0.2, height: 8, tessellation: 6 }, scene)); sprit.rotation.z = -Math.PI / 2 + 0.25; sprit.position.set(15.5, 2.6, 0); paint(sprit, OLD); }
  tag = 'fort';
  // старый форт: круглая башня с зубцами на скале, рядом обломок стены и флагшток
  { const F = SPOT.fort, WALL = [0.4, 0.37, 0.32];
    blob(64, 1, 0.17, 0.86, F.x, -1.2, F.z, 0.4, STONE.map((v) => v * 0.85), 12);
    cyl(17, 15, 13, F.x, 9.6, F.z, WALL, 1, 18); cyl(13.4, 13.4, 0.4, F.x, 15.9, F.z, DARK, 1, 18);
    for (let i = 0; i < 12; i++) { if (i === 3 || i === 4 || i === 8) continue; const a = i / 12 * 6.283; box(2.3, 1.7, 1.5, F.x + Math.cos(a) * 7.0, 16.9, F.z + Math.sin(a) * 7.0, -a + Math.PI / 2, WALL); }
    box(2.2, 3.6, 0.6, F.x - 8.1, 5.6, F.z, Math.PI / 2, DARK);                                  // ворота
    for (let i = 0; i < 5; i++) { const a = 2.2 + i * 0.22; box(4.4, 5.5 - i * 0.9, 1.6, F.x + Math.cos(a) * 17, 5.2 - i * 0.45, F.z + Math.sin(a) * 15, -a + Math.PI / 2, WALL.map((v) => v * 0.93)); }
    cyl(0.22, 0.16, 8, F.x + 3, 20, F.z + 2, DARK, 1, 6); box(2.6, 1.5, 0.08, F.x + 4.4, 23, F.z + 2, 0, RED); }
  tag = 'cove';
  // тихая бухта: лодочный сарай, слип, мостки и яхта на якоре
  { const th = COVE_TH, r0 = shoreR(th), ang = Math.PI / 2 - (th + 180) * DEG;
    const [hx, hz] = polar(th + 1.2, shoreR(th + 1.2) + 26), hy = landH(th + 1.2, shoreR(th + 1.2) + 26);
    box(11, 4.2, 7, hx, hy + 1.6, hz, ang, WOODC); const roof = B.CreateCylinder('r', { diameter: 9, height: 12, tessellation: 3 }, scene); roof.rotation.set(0, ang, Math.PI / 2); roof.position.set(hx, hy + 4.4, hz); roof.scaling.x = 0.5; paint(roof, ROOF);
    box(2.6, 2.8, 0.3, hx - 5.6 * Math.sin(th * DEG), hy + 1.0, hz + 5.6 * Math.cos(th * DEG), ang + Math.PI / 2, DARK);
    const [jx, jz] = polar(th - 1.6, shoreR(th - 1.6) - 14); box(36, 0.4, 2.6, jx, 1.0, jz, ang, WOODC);
    for (let i = 0; i < 4; i++) { const [qx, qz] = polar(th - 1.6, shoreR(th - 1.6) - 30 + i * 9); cyl(0.4, 0.4, 3.4, qx + 1.3 * Math.cos(th * DEG), 0, qz + 1.3 * Math.sin(th * DEG), DARK, 1, 6); }
    const Y = SPOT.coveYacht; box(11, 1.6, 3.2, Y.x, 0.45, Y.z, 0.5, [0.05, 0.09, 0.22]); box(4.2, 0.9, 2.2, Y.x - 0.6, 1.65, Y.z + 0.3, 0.5, WHITE); cyl(0.18, 0.11, 14, Y.x + 0.8, 8.2, Y.z - 0.45, [0.62, 0.62, 0.62], 1, 6);
    const [bx, bz] = polar(th + 3.5, shoreR(th + 3.5) + 4); box(4.2, 0.7, 1.5, bx, landH(th + 3.5, shoreR(th + 3.5) + 4) + 0.5, bz, 1.1, [0.5, 0.08, 0.05]); void r0; }
  for (const m of parts) m.computeWorldMatrix(true);
  const simple = new Map();          // место -> его простая фигура
  for (const t of new Set(parts.map((m) => m._tag))) { const m = B.Mesh.MergeMeshes(parts.filter((q) => q._tag === t), true, true); m.material = mat; m.isPickable = false; simple.set(t, m); }

  // ---- буй с колоколом: стоит на якоре в открытой воде, качается на волне; огонь мигает вместе с маяком ----
  const buoy = new B.TransformNode('bellBuoy', scene); buoy.position.set(SPOT.bell.x, 0, SPOT.bell.z);
  { const bp = [], put = (m, rgb, a = 1) => { const n = m.getTotalVertices(), c = new Float32Array(n * 4); for (let i = 0; i < n; i++) { c[i * 4] = rgb[0]; c[i * 4 + 1] = rgb[1]; c[i * 4 + 2] = rgb[2]; c[i * 4 + 3] = a; } m.setVerticesData(B.VertexBuffer.ColorKind, c); bp.push(m); return m; };
    const c2 = (d0, d1, h, x, y, z, rgb, a, seg = 12) => { const m = B.CreateCylinder('c', { diameterBottom: d0, diameterTop: d1, height: h, tessellation: seg }, scene); m.position.set(x, y, z); return put(m, rgb, a); };
    c2(2.3, 2.7, 1.5, 0, 0.1, 0, RED, 1); c2(2.7, 2.2, 0.5, 0, 1.1, 0, RED, 1); c2(2.24, 2.24, 0.22, 0, 0.55, 0, WHITE, 1);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4, m = c2(0.13, 0.13, 3.3, Math.cos(a) * 0.68, 2.9, Math.sin(a) * 0.68, DARK, 1, 5); m.rotation.set(Math.sin(a) * 0.17, 0, -Math.cos(a) * 0.17); }
    c2(1.0, 1.0, 0.14, 0, 4.5, 0, DARK, 1, 10); c2(0.8, 0.36, 0.7, 0, 3.3, 0, [0.62, 0.46, 0.14], 1, 10); c2(0.12, 0.12, 0.6, 0, 3.95, 0, DARK, 1, 5);
    c2(0.42, 0.42, 0.55, 0, 4.85, 0, GLASS, 0, 8); c2(0.5, 0.05, 0.4, 0, 5.3, 0, RED, 1, 8);
    for (const m of bp) m.computeWorldMatrix(true);
    const mesh = B.Mesh.MergeMeshes(bp, true, true); mesh.material = mat; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.parent = buoy; simple.set('buoy', mesh); }

  // ---- модели из Blender: приходят в фоне и заменяют простые фигуры ----
  const yacht = { node: null, x: 0, z: 0, yaw: 0 };
  // адрес с ?places=simple оставляет простые фигуры: для сравнения нагрузки и на случай беды с моделями
  const models = /[?&]places=simple/.test(location.search) ? Promise.resolve() : loadPlaces(scene, mat, layout(), (g) => {
    const old = simple.get(g.name); if (old) { old.dispose(); simple.delete(g.name); }
    const b = g.live.get('buoy'); if (b) { b.position.set(0, 0, 0); b.rotation.set(0, 0, 0); b.parent = buoy; }
    const y = g.live.get('cove_yacht'); if (y) { yacht.node = y; yacht.x = y.position.x; yacht.z = y.position.z; yacht.yaw = y.rotation.y; }
  }).catch((e) => console.warn('модели мест не загрузились, остаются простые фигуры:', e && e.message));

  // ---- чайки: кружат у маяка, у причала и неподалёку от лодки ----
  const gullMat = new B.StandardMaterial('gull', scene); gullMat.disableLighting = true; gullMat.emissiveColor = new B.Color3(0.82, 0.84, 0.86); gullMat.backFaceCulling = false;
  const wing = (s) => { const m = new B.Mesh('wing', scene), vd = new B.VertexData(); vd.positions = [0, 0, 0, 0.16, 0, s * 0.02, -0.02, 0.03, s * 0.42, -0.12, 0, s * 0.62, -0.14, 0, s * 0.02]; vd.indices = [0, 1, 2, 0, 2, 4, 2, 3, 4]; vd.applyToMesh(m); m.material = gullMat; m.isPickable = false; m.setEnabled(false); return m; };
  const wingL = wing(-1), wingR = wing(1), gulls = [];
  const homes = [{ x: LH[0], z: LH[1], y: 30, r: 45 }, { x: polar(60, shoreR(60) - 60)[0], z: polar(60, shoreR(60) - 60)[1], y: 16, r: 40 }, { boat: true, y: 13, r: 22 }, { boat: true, y: 20, r: 38 }, { x: SPOT.island.x, z: SPOT.island.z, y: 24, r: 50 }, { x: SPOT.wreck.x, z: SPOT.wreck.z, y: 20, r: 26 }];
  for (let i = 0; i < 12; i++) {
    const n = new B.TransformNode('gull', scene), a = wingL.clone('gl'), b = wingR.clone('gr'); a.parent = b.parent = n; a.setEnabled(true); b.setEnabled(true); n.scaling.setAll(1.7);
    gulls.push({ n, a, b, home: homes[i % homes.length], ph: hash(i, 3) * 6.28, sp: 0.16 + 0.1 * hash(i, 5), rk: 0.7 + 0.6 * hash(i, 9), fl: 3 + 2 * hash(i, 11), cx: 0, cz: 0 });
  }

  const glow = new B.Vector2();
  // t — время, с; bx, bz — лодка; env — волны (для буя и яхты); windFrom — откуда ветер, градусы
  function update(t, dt, bx, bz, env, windFrom = 0) {
    if (env && yacht.node) {
      // яхта на якоре стоит носом к ветру и рыскает на цепи; волна её качает
      const want = Math.PI / 2 - windFrom * DEG + 0.16 * Math.sin(t * 0.11) + 0.06 * Math.sin(t * 0.31 + 1), d = Math.atan2(Math.sin(want - yacht.yaw), Math.cos(want - yacht.yaw));
      yacht.yaw += d * Math.min(1, dt * 0.25);
      yacht.node.position.y = env.heightAt(yacht.x, yacht.z, 9) * 0.8; yacht.node.rotation.set(0.035 * Math.sin(t * 0.9), yacht.yaw, 0.02 * Math.sin(t * 0.7 + 1));
    }
    if (env) { const h = env.heightAt(SPOT.bell.x, SPOT.bell.z, 3); buoy.position.y = h * 0.9; buoy.rotation.x = 0.1 * Math.sin(t * 1.3) + 0.05 * Math.sin(t * 2.9 + 1); buoy.rotation.z = 0.09 * Math.sin(t * 1.05 + 2) + 0.04 * Math.sin(t * 3.3); }
    mat.setVector3('uCam', world.camera.position);
    const sky = world.state.sky, night = sky ? Math.min(1, Math.max(0, (14 - sky.elev) / 8)) + (sky.cloud > 0.8 ? 0.35 : 0) : 0;
    const ph = (t % 5) / 5, flash = Math.pow(Math.max(0, 1 - Math.abs(ph - 0.5) * 9), 2);      // проблеск раз в пять секунд
    glow.set(flash * (0.25 + 0.75 * night), night); mat.setVector2('uGlow', glow);
    for (const g of gulls) {
      const h = g.home, k = Math.min(1, dt * 0.5);
      g.cx += ((h.boat ? bx : h.x) - g.cx) * (h.boat ? k : 1); g.cz += ((h.boat ? bz : h.z) - g.cz) * (h.boat ? k : 1);
      const a = g.ph + t * g.sp, r = h.r * g.rk * (1 + 0.25 * Math.sin(t * 0.13 + g.ph));
      g.n.position.set(g.cx + Math.cos(a) * r, h.y + 3 * Math.sin(t * 0.21 + g.ph * 2), g.cz + Math.sin(a) * r);
      g.n.rotation.y = -a - Math.PI / 2; g.n.rotation.x = 0.35;                                 // летит по касательной, чуть накренившись в круг
      // машет несколько раз и планирует
      const cyc = (t * 0.22 + g.ph) % 1, flap = cyc < 0.45 ? Math.sin(t * g.fl * 2.2 + g.ph) * 0.55 : 0.12;
      g.a.rotation.x = flap; g.b.rotation.x = -flap;
    }
  }
  return { update, lighthouse: { x: LH[0], z: LH[1] }, models };
}
