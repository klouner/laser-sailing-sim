// Судейский катер из Blender (public/models/committee.glb). Интерфейс тот же, что у makeCommittee версии 2:
// { node, bob, setFlags, waveL, setEnabled }. Объект отдаётся сразу, сетки появляются, когда файл загрузится.
// Оси модели: x к носу, y вверх, z на правый борт; сцена правая, как в физике.
import * as B from './babylon.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import './gltf';
import { modelBytes } from './assets';

export interface WorldLike {
  scene: B.Scene;
  addBoatMesh(mesh: AbstractMesh, o?: { cast?: boolean; receive?: boolean; reflect?: boolean; anchor?: unknown }): void;
}
/** Сигналы стартовой процедуры: флаг класса, «П», «X». Оранжевый флаг линии и кормовой подняты всегда. */
export interface RaceFlags { cls?: boolean; P?: boolean; X?: boolean }
export const FLAG_KEYS = ['line', 'cls', 'P', 'X', 'rus'] as const;
export type FlagKey = typeof FLAG_KEYS[number];

interface Flag {
  mesh: B.Mesh; base: Float32Array; pos: Float32Array; nrm: Float32Array; idx: number[];
  w: number; up: B.Vector3; down: B.Vector3 | null; phase: number;
}
export interface Committee {
  node: B.TransformNode; bob: B.TransformNode; waveL: number;
  setFlags(fl: RaceFlags, t: number, windFrom: number, windKn?: number): void;
  setEnabled(v: boolean): void;
  /** Выполняется, когда модель загружена. */
  ready: Promise<void>;
  /** Узлы-якоря модели: anchor_line (мачта с оранжевым флагом), anchor_judge (место судьи), anchor_horn. Пусто до загрузки. */
  anchors: Record<string, B.TransformNode>;
}
/** Корпус катера для навала и для подписей, в осях катера: полудлина, полуширина, высота рубки. */
export const COMMITTEE_SIZE = { length: 7.2, bow: 3.75, stern: -4.25, halfBeam: 1.26, roof: 2.5, mastTop: 5.9 };

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function makeCommittee(world: WorldLike, src: string | ArrayBufferView | Promise<ArrayBufferView> = modelBytes('committee.glb', true)): Committee {
  const scene = world.scene, node = new B.TransformNode('rc', scene), bob = new B.TransformNode('rcBob', scene); bob.parent = node;
  const flags = new Map<FlagKey, Flag>(), anchors: Record<string, B.TransformNode> = {};
  const hoist: Record<FlagKey, number> = { line: 1, cls: 0, P: 0, X: 0, rus: 1 };       // 0 — флаг спущен, 1 — поднят до места

  const ready = Promise.resolve(src).then((s) => LoadAssetContainerAsync(s, scene, typeof s === 'string' ? undefined : { pluginExtension: '.glb' })).then((box) => {
    box.addAllToScene();
    for (const r of box.rootNodes) r.parent = bob;
    for (const m of box.meshes) {
      m.isPickable = false;
      if (m.getTotalVertices() === 0) continue;                 // пустой корень загрузчика
      const isFlag = m.name.startsWith('flag_');
      if (isFlag) m.alwaysSelectAsActiveMesh = true;            // полотнище качается: рамку отсечения не пересчитываем
      world.addBoatMesh(m, { cast: !isFlag, receive: !isFlag, reflect: true, anchor: node });
    }
    for (const k of FLAG_KEYS) {
      const mesh = box.meshes.find((m) => m.name === 'flag_' + k) as B.Mesh | undefined;
      if (!mesh) throw new Error(`В модели катера нет флага «flag_${k}»`);
      const base = Float32Array.from(mesh.getVerticesData(B.VertexBuffer.PositionKind) ?? []), idx = Array.from(mesh.getIndices() ?? []);
      const pos = base.slice(), nrm = new Float32Array(base.length);
      mesh.setVerticesData(B.VertexBuffer.PositionKind, pos, true); mesh.setVerticesData(B.VertexBuffer.NormalKind, nrm, true);
      mesh.rotationQuaternion = null;
      let w = 0; for (let i = 0; i < base.length; i += 3) w = Math.max(w, base[i]);
      const down = box.transformNodes.find((n) => n.name === `flag_${k}_down`);
      flags.set(k, { mesh, base, pos, nrm, idx, w, up: mesh.position.clone(), down: down ? down.position.clone() : null, phase: k.length * 1.7 });
    }
    for (const n of box.transformNodes) if (n.name.startsWith('anchor_')) anchors[n.name] = n;
  });

  // Флаги смотрят по ветру, поднимаются и спускаются по фалу, полощут; в слабый ветер обвисают.
  function setFlags(fl: RaceFlags, t: number, windFrom: number, windKn = 10) {
    const yawW = Math.PI / 2 - (windFrom + 180) * Math.PI / 180 - node.rotation.y;      // куда дует, в осях катера
    const droop = 1 - smooth(2, 7, windKn), live = 0.35 + 0.65 * smooth(1, 9, windKn), speed = 0.6 + 0.4 * smooth(3, 16, windKn);
    for (const k of FLAG_KEYS) {
      const always = k === 'line' || k === 'rus', want = always || fl[k as 'cls' | 'P' | 'X'] ? 1 : 0;
      hoist[k] += (want - hoist[k]) * 0.08;
      const f = flags.get(k); if (!f) continue;
      f.mesh.setEnabled(hoist[k] > 0.02);
      if (hoist[k] <= 0.02) continue;
      if (f.down) B.Vector3.LerpToRef(f.down, f.up, hoist[k], f.mesh.position);
      f.mesh.rotation.set(0, yawW, 0);
      const { base, pos, w } = f, tt = t * speed;
      for (let i = 0; i < base.length; i += 3) {
        const u = base[i] / w, y = base[i + 1];
        const z = w * live * u * (0.085 * Math.sin(tt * 9 - u * 7 + f.phase + y * 1.5) + 0.05 * Math.sin(tt * 5.3 + u * 4 - y * 2.5));
        pos[i] = base[i] * (1 - 0.3 * droop * u); pos[i + 1] = y - droop * 0.5 * w * u * u; pos[i + 2] = z;
      }
      B.VertexData.ComputeNormals(pos, f.idx, f.nrm);
      f.mesh.updateVerticesData(B.VertexBuffer.PositionKind, pos, false, false);
      f.mesh.updateVerticesData(B.VertexBuffer.NormalKind, f.nrm, false, false);
    }
  }
  return { node, bob, setFlags, waveL: 7, setEnabled: (v) => node.setEnabled(v), ready, anchors };
}
