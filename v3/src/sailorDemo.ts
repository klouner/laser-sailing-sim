// Проверка матроса без лодки: несколько поз с целями, заданными руками. Оси как у лодки: x вперёд, y вверх, z на правый борт.
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { loadSailor, type P, type SailorPose } from './gfx/sailorRig';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('c');
const SHOT = /[?&]a=/.test(location.search);            // режим контрольного кадра: шейдеры собираются сразу, кадр остаётся в буфере
const engine = new Engine(canvas, true, { adaptToDeviceRatio: true, preserveDrawingBuffer: SHOT });
if (SHOT) engine.getCaps().parallelShaderCompile = undefined;
const scene = new Scene(engine); scene.useRightHandedSystem = true; scene.clearColor = new Color4(0.5, 0.62, 0.74, 1);
const cam = new ArcRotateCamera('cam', -1.0, 1.25, 3.2, new Vector3(0, 0.75, 0.4), scene);
cam.attachControl(canvas, true); cam.minZ = 0.02; cam.wheelDeltaPercentage = 0.02; cam.lowerRadiusLimit = 0.4; cam.upperRadiusLimit = 12;
const hemi = new HemisphericLight('sky', new Vector3(0, 1, 0), scene); hemi.intensity = 0.75; hemi.groundColor = new Color3(0.25, 0.3, 0.36);
const sun = new DirectionalLight('sun', new Vector3(-0.4, -0.85, 0.35).normalize(), scene); sun.position = new Vector3(3, 6, -3); sun.intensity = 2.4;
const shadows = new ShadowGenerator(1024, sun); shadows.usePercentageCloserFiltering = true; shadows.bias = 0.001; shadows.normalBias = 0.01;
const ground = CreateGround('g', { width: 8, height: 8 }, scene); const gm = new StandardMaterial('g', scene); gm.diffuseColor = new Color3(0.42, 0.5, 0.58); gm.specularColor = Color3.Black(); ground.material = gm; ground.receiveShadows = true; ground.position.y = -1.5;

const v = (x: number, y: number, z: number): P => ({ x, y, z });
const add = (a: P, b: P): P => v(a.x + b.x, a.y + b.y, a.z + b.z);
const norm = (a: P): P => { const l = Math.hypot(a.x, a.y, a.z) || 1; return v(a.x / l, a.y / l, a.z / l); };

// Позы: матрос на правом борту, грудью внутрь лодки (−z). Правая рука тогда ближе к носу: в ней шкот, в левой удлинитель румпеля.
const POSES: Record<string, () => SailorPose> = {
  'На борту': () => {
    const hip = v(0, 0.40, 0.55);
    return {
      hip, up: norm(v(0.03, 1, 0.14)), front: v(0, 0, -1), neck: norm(v(0.05, 1, -0.08)), headYaw: -0.35, headTilt: 0.02, headRoll: 0, arch: 0.02,
      armL: { shoulder: add(hip, v(-0.17, 0.5, 0)), elbow: add(hip, v(-0.3, 0.22, -0.05)), hand: add(hip, v(-0.16, 0.24, -0.30)), grip: norm(v(-0.9, -0.15, 0.4)) },
      armR: { shoulder: add(hip, v(0.17, 0.5, 0)), elbow: add(hip, v(0.25, 0.2, -0.1)), hand: add(hip, v(0.33, 0.33, -0.33)), grip: norm(v(0.25, 0.9, -0.35)) },
      legL: { hip: add(hip, v(-0.1, 0, 0)), knee: v(-0.12, 0.55, 0.18), ankle: v(-0.10, 0.13, 0.02), toe: v(-0.10, 0.20, -0.15) },
      legR: { hip: add(hip, v(0.1, 0, 0)), knee: v(0.12, 0.55, 0.18), ankle: v(0.14, 0.13, 0.02), toe: v(0.14, 0.20, -0.15) },
    };
  },
  'Откренивание': () => {
    const hip = v(0, 0.40, 0.74);
    return {
      hip, up: norm(v(0, 0.42, 0.9)), front: norm(v(0, 0.9, -0.42)), neck: norm(v(0, 0.86, 0.5)), headYaw: -0.25, headTilt: 0.12, headRoll: 0, arch: 0.06,
      armL: { shoulder: add(hip, v(-0.17, 0.2, 0.45)), elbow: add(hip, v(-0.3, 0.1, 0.25)), hand: add(hip, v(-0.16, 0.34, 0.20)), grip: norm(v(-0.9, -0.2, -0.3)) },
      armR: { shoulder: add(hip, v(0.17, 0.2, 0.45)), elbow: add(hip, v(0.3, 0.1, 0.25)), hand: add(hip, v(0.22, 0.36, 0.16)), grip: norm(v(0.3, 0.6, -0.7)) },
      legL: { hip: add(hip, v(-0.1, 0, 0)), knee: v(-0.11, 0.42, 0.34), ankle: v(-0.10, 0.14, 0.0), toe: v(-0.10, 0.31, -0.08) },
      legR: { hip: add(hip, v(0.1, 0, 0)), knee: v(0.11, 0.42, 0.34), ankle: v(0.12, 0.14, 0.0), toe: v(0.12, 0.31, -0.08) },
    };
  },
  'Под гиком': () => {
    const hip = v(-0.1, 0.28, 0.0);
    return {
      hip, up: norm(v(0.75, 0.66, 0)), front: norm(v(0.66, -0.75, 0)), neck: norm(v(0.9, 0.45, 0)), headYaw: 0, headTilt: 0.5, headRoll: 0, arch: 0.05,
      armL: { shoulder: add(hip, v(0.4, 0.3, -0.17)), elbow: add(hip, v(0.2, 0.1, -0.3)), hand: add(hip, v(-0.05, 0.25, -0.26)), grip: norm(v(-0.9, 0.2, -0.3)) },
      armR: { shoulder: add(hip, v(0.4, 0.3, 0.17)), elbow: add(hip, v(0.45, 0.05, 0.25)), hand: add(hip, v(0.55, 0.12, 0.15)), grip: norm(v(0.2, 0.9, 0.1)) },
      legL: { hip: add(hip, v(0, 0, -0.1)), knee: v(0.28, 0.42, -0.16), ankle: v(0.12, 0.085, -0.13), toe: v(0.31, 0.085, -0.13) },
      legR: { hip: add(hip, v(0, 0, 0.1)), knee: v(0.28, 0.42, 0.16), ankle: v(0.12, 0.085, 0.13), toe: v(0.31, 0.085, 0.13) },
    };
  },
  'Плывёт': () => {
    const hip = v(0.25, -0.56, -0.75);
    return {
      hip, up: norm(v(0, 1, 0.25)), front: v(0, 0, 1), neck: norm(v(0, 1, 0.1)), headYaw: 0, headTilt: 0.25, headRoll: 0, arch: 0.015,
      armL: { shoulder: add(hip, v(0.17, 0.5, 0)), elbow: add(hip, v(0.25, 0.45, 0.3)), hand: v(0.59, 0.0, -0.28), grip: v(1, 0, 0) },
      armR: { shoulder: add(hip, v(-0.17, 0.5, 0)), elbow: add(hip, v(-0.25, 0.45, 0.3)), hand: v(0.31, 0.0, -0.28), grip: v(1, 0, 0) },
      legL: { hip: add(hip, v(0.1, 0, 0)), knee: add(hip, v(0.14, -0.4, 0.12)), ankle: add(hip, v(0.16, -0.8, -0.05)), toe: add(hip, v(0.16, -0.95, 0.03)) },
      legR: { hip: add(hip, v(-0.1, 0, 0)), knee: add(hip, v(-0.14, -0.38, 0.2)), ankle: add(hip, v(-0.16, -0.8, 0.1)), toe: add(hip, v(-0.16, -0.95, 0.18)) },
    };
  },
};

const hull = new TransformNode('hull', scene);
const rig = await loadSailor(scene, `${import.meta.env.BASE_URL}models/sailor.glb`, hull);
for (const m of rig.meshes) { shadows.addShadowCaster(m); m.receiveShadows = true; }
// цели: трубки 20 мм в кулаках и шарики на голеностопах
const red = new StandardMaterial('r', scene); red.diffuseColor = new Color3(0.9, 0.75, 0.1); red.specularColor = Color3.Black();
const marks = new TransformNode('marks', scene);
const tubes = [0, 1].map(() => { const t = CreateCylinder('t', { height: 0.5, diameter: 0.02 }, scene); t.material = red; t.parent = marks; t.rotationQuaternion = new Quaternion(); return t; });
const balls = [0, 1, 2].map(() => { const b = CreateSphere('b', { diameter: 0.03 }, scene); b.material = red; b.parent = marks; return b; });
const Y = new Vector3(0, 1, 0), tmp = new Vector3(), tmp2 = new Vector3();
let current = '';
function show(name: string) {
  current = name; const p = POSES[name](); rig.setPose(p);
  [p.armL, p.armR].forEach((a, i) => { tubes[i].position.set(a.hand.x, a.hand.y, a.hand.z); Quaternion.FromUnitVectorsToRef(Y, tmp.set(a.grip.x, a.grip.y, a.grip.z).normalize(), tubes[i].rotationQuaternion!); });
  [p.legL.ankle, p.legR.ankle, p.hip].forEach((q, i) => balls[i].position.set(q.x, q.y, q.z));
  for (const b of $('poses').children) b.classList.toggle('on', b.textContent === name);
  // насколько кулаки и стопы пришли в цели: сверка расчёта с тем, что получилось в сцене
  scene.render();
  const err = (bone: string, target: P) => (rig.point(bone, tmp), Math.hypot(tmp.x - target.x, tmp.y - target.y, tmp.z - target.z) * 1000);
  const real = (bone: string) => { const n = scene.getTransformNodeByName(bone)!; n.computeWorldMatrix(true); rig.point(bone, tmp2); return Vector3.Distance(n.getAbsolutePosition(), tmp2) * 1000; };
  const L = rig.lengths;
  $('info').textContent = `до цели, мм: кулак Л ${err('grip_l', p.armL.hand).toFixed(0)}, П ${err('grip_r', p.armR.hand).toFixed(0)}, стопа Л ${err('foot_l', p.legL.ankle).toFixed(0)}, П ${err('foot_r', p.legR.ankle).toFixed(0)}\n`
    + `расчёт против сцены, мм: кисть ${real('hand_l').toFixed(1)}, стопа ${real('foot_r').toFixed(1)}, голова ${real('head').toFixed(1)}\n`
    + `бедро ${L.thigh.toFixed(3)}, голень ${L.shin.toFixed(3)}, плечо ${L.upperArm.toFixed(3)}, предплечье ${L.foreArm.toFixed(3)}, торс ${L.torso.toFixed(3)}`;
}
for (const name of Object.keys(POSES)) { const b = document.createElement('button'); b.textContent = name; b.onclick = () => show(name); $('poses').append(b); }
// адрес может задать позу и камеру: ?pose=1&a=-2.3&b=1.3&r=2.4&t=0,0.7,0.4 — так снимаются контрольные кадры
const q = new URLSearchParams(location.search);
show(Object.keys(POSES)[+(q.get('pose') ?? 0)] ?? 'На борту');
if (q.has('a')) { $<HTMLInputElement>('spin').checked = false; cam.alpha = +q.get('a')!; cam.beta = +(q.get('b') ?? 1.3); cam.radius = +(q.get('r') ?? 3); const t = (q.get('t') ?? '0,0.75,0.4').split(',').map(Number); cam.target.set(t[0], t[1], t[2]); $('panel').style.fontSize = '11px'; }
if (q.has('fp')) { $<HTMLInputElement>('fp').checked = true; rig.setFirstPerson(true); }
$<HTMLInputElement>('fp').onchange = (e) => rig.setFirstPerson((e.target as HTMLInputElement).checked);
$<HTMLInputElement>('marks').onchange = (e) => marks.setEnabled((e.target as HTMLInputElement).checked);
engine.runRenderLoop(() => { if ($<HTMLInputElement>('spin').checked) cam.alpha += engine.getDeltaTime() * 0.0003; scene.render(); });
addEventListener('resize', () => engine.resize());
Object.assign(window, { __sailor: { scene, rig, cam, show, POSES, get current() { return current; } } });
