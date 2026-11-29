// Просмотр модели: лодка из Blender, которую ведёт физика. Игра сюда ещё не перенесена.
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import '@babylonjs/core/Morph/morphTargetManager';
import '@babylonjs/core/Materials/Textures/baseTexture.polynomial';   // рассеянный свет от окружения: без этого тени чёрные
import '@babylonjs/loaders/glTF/2.0';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { BoatState } from './physics/physics';
import { PHYS_DT, createState, defaultControls, norm180, settleRig, step } from './physics/physics';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('c');
const engine = new Engine(canvas, true, { adaptToDeviceRatio: true, stencil: false });
const scene = new Scene(engine); scene.useRightHandedSystem = true; scene.clearColor = new Color4(0.5, 0.63, 0.76, 1);
scene.imageProcessingConfiguration.toneMappingEnabled = true;
scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
scene.imageProcessingConfiguration.exposure = 1.1;

/** Окружение для отражений: градиент неба сверху, вода снизу. Считается на месте, файлов не грузит. */
function skyCube(): RawCubeTexture {
  const S = 64, zen = [0.16, 0.33, 0.62], hor = [0.74, 0.84, 0.93], sea = [0.03, 0.10, 0.16];
  const dirs: ((u: number, v: number) => number[])[] = [(u, v) => [1, -v, -u], (u, v) => [-1, -v, u], (u, v) => [u, 1, v], (u, v) => [u, -1, -v], (u, v) => [u, -v, 1], (u, v) => [-u, -v, -1]];
  const faces = dirs.map((dir) => {
    const px = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const d = dir((x + 0.5) / S * 2 - 1, (y + 0.5) / S * 2 - 1), dy = d[1] / Math.hypot(d[0], d[1], d[2]), o = (y * S + x) * 4;
      const t = dy >= 0 ? Math.pow(1 - dy, 3) : Math.min(1, -dy * 4);
      for (let k = 0; k < 3; k++) px[o + k] = 255 * Math.pow(dy >= 0 ? zen[k] + (hor[k] - zen[k]) * t : hor[k] * 0.5 + (sea[k] - hor[k] * 0.5) * t, 1 / 2.2);
      px[o + 3] = 255;
    }
    return px;
  });
  const t = new RawCubeTexture(scene, faces, S, undefined, undefined, true); t.gammaSpace = true; return t;
}
scene.environmentTexture = skyCube(); scene.environmentIntensity = 0.9;

const cam = new ArcRotateCamera('cam', -2.2, 1.25, 7.5, new Vector3(-0.2, 1.2, 0), scene);
cam.attachControl(canvas, true); cam.lowerRadiusLimit = 0.8; cam.upperRadiusLimit = 20; cam.wheelDeltaPercentage = 0.02; cam.pinchDeltaPercentage = 0.01; cam.minZ = 0.02; cam.panningSensibility = 600; cam.upperBetaLimit = 2.4;
const sun = new DirectionalLight('sun', new Vector3(-0.45, -0.8, 0.4).normalize(), scene); sun.position = new Vector3(5, 9, -4.5); sun.intensity = 3.2; sun.diffuse = new Color3(1, 0.96, 0.9);
const shadows = new ShadowGenerator(2048, sun); shadows.usePercentageCloserFiltering = true; shadows.bias = 0.0006; shadows.normalBias = 0.008;
const sea = CreateGround('sea', { width: 60, height: 60 }, scene); const sm = new PBRMaterial('sea', scene); sm.albedoColor = new Color3(0.02, 0.09, 0.14); sm.roughness = 0.2; sm.metallic = 0; sm.alpha = 0.82; sea.material = sm; sea.receiveShadows = true;

const ctl = defaultControls(), state = createState();
ctl.gusts = false; ctl.autoSheet = true; ctl.windSpeed = 12; state.heading = -60 + 360; settleRig(state, ctl);
const wind = $<HTMLInputElement>('wind'), twa = $<HTMLInputElement>('twa'), run = $<HTMLInputElement>('run'), info = $('info');

// Просмотр без игры: узлы модели двигаются напрямую по состоянию физики
const box = await LoadAssetContainerAsync(`${import.meta.env.BASE_URL}models/boat.glb`, scene); box.addAllToScene();
const nodes = new Map<string, any>([...box.transformNodes, ...box.meshes].map((n) => [n.name, n]));
const need = (name: string) => { const n = nodes.get(name); if (n.rotationQuaternion) { n.rotation = n.rotationQuaternion.toEulerAngles(); n.rotationQuaternion = null; } return n; };
const DEG = Math.PI / 180, bRoot = need('boat'), bRig = need('rig'), bRudder = need('rudder'), bRopes = need('ropes');
const morph = (name: string, v: number) => { for (const m of box.meshes) { const g = m.morphTargetManager; if (g) for (let i = 0; i < g.numTargets; i++) if (g.getTarget(i).name === name) g.getTarget(i).influence = v; } };
const boat = { meshes: box.meshes, update(s: BoatState) {
  bRoot.rotation.x = -s.heel * DEG; bRig.rotation.y = s.boom * DEG; bRudder.rotation.y = s.rudder * DEG;
  morph('fill', -s.sailSide * (s.out.luffing ? 0.15 : 0.85)); morph('twist', -s.sailSide * Math.min(1, s.twist / 16)); morph('bend', 0.25 + 0.6 * s.trim.vang);
  bRopes.setEnabled(Math.abs(s.boom) < 3);
} };
for (const m of boat.meshes) { m.receiveShadows = true; if (m.name !== 'sea') shadows.addShadowCaster(m, false); }
const tris = boat.meshes.reduce((n, m) => n + m.getTotalIndices() / 3, 0);

let acc = 0, shown = 0;
engine.runRenderLoop(() => {
  const dt = Math.min(0.1, engine.getDeltaTime() / 1000);
  ctl.windSpeed = +wind.value; ctl.paused = !run.checked;
  const target = 360 - +twa.value;
  for (acc += dt; acc >= PHYS_DT; acc -= PHYS_DT) {
    ctl.rudder = Math.max(-25, Math.min(25, norm180(target - state.heading) * 1.3 - state.yawRate * 0.4));
    step(state, ctl, PHYS_DT);
  }
  boat.update(state);
  scene.render();
  if ((shown += dt) > 0.25) { shown = 0; info.textContent = `Ход ${state.out.speedKn.toFixed(1)} уз · крен ${state.heel.toFixed(0)}° · гик ${state.boom.toFixed(0)}°\n${Math.round(tris / 1000)} тыс. треугольников · ${engine.getFps().toFixed(0)} к/с`; }
});
addEventListener('resize', () => engine.resize());
Object.assign(window, { __v3: { scene, state, ctl, engine, cam, boat } });
