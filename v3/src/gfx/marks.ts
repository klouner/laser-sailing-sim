// Знаки дистанции из Blender (public/models/marks.glb). Интерфейс как у makeMark версии 2:
// { node, bob, flagG, beam, setEnabled }. Виды: 'cylinder' — оранжевый надувной цилиндр с вехой и флажком,
// 'tetra' — жёлтый надувной тетраэдр без вехи (flagG у него нет).
import * as B from './babylon.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import './gltf';
import { modelBytes } from './assets';
import type { WorldLike } from './committee';

export type MarkKind = 'cylinder' | 'tetra';
export interface Mark {
  node: B.TransformNode; bob: B.TransformNode; flagG: B.TransformNode | null; beam: B.Mesh;
  setEnabled(v: boolean): void; ready: Promise<void>;
}
/** Высота флажка на вехе над водой, м: совпадает с моделью. */
export const MARK_FLAG_Y = 3.18;
/** Радиус знака у воды, м: для подхода и навала. */
export const MARK_RADIUS: Record<MarkKind, number> = { cylinder: 0.52, tetra: 0.75 };

const libs = new WeakMap<B.Scene, Promise<AssetContainer>>();
function library(scene: B.Scene, src: string | ArrayBufferView | Promise<ArrayBufferView>): Promise<AssetContainer> {
  let p = libs.get(scene);
  if (!p) {
    p = Promise.resolve(src).then((s) => LoadAssetContainerAsync(s, scene, typeof s === 'string' ? undefined : { pluginExtension: '.glb' })).then((box) => {
      box.addAllToScene();
      for (const n of box.transformNodes) if (n.name === 'mark_cylinder' || n.name === 'mark_tetra') n.setEnabled(false);    // образцы: на воду идут их копии
      return box;
    });
    libs.set(scene, p);
  }
  return p;
}

export function makeMark(world: WorldLike, rgb: number[], kind: MarkKind = 'cylinder', src?: string | ArrayBufferView | Promise<ArrayBufferView>): Mark {
  const scene = world.scene, node = new B.TransformNode('mark', scene), bob = new B.TransformNode('bob', scene); bob.parent = node;
  let flagG: B.TransformNode | null = null;
  if (kind === 'cylinder') { flagG = new B.TransformNode('flag', scene); flagG.parent = bob; flagG.position.y = MARK_FLAG_Y; }
  // световой столб над знаком, к которому надо идти
  const beamMat = new B.StandardMaterial('beam', scene); beamMat.disableLighting = true; beamMat.emissiveColor = new B.Color3(rgb[0], rgb[1], rgb[2]); beamMat.alpha = 0.16; beamMat.backFaceCulling = false; beamMat.disableDepthWrite = true;
  const beam = B.CreateCylinder('beam', { diameterBottom: 2.4, diameterTop: 1.2, height: 14, tessellation: 24, cap: B.Mesh.NO_CAP }, scene);
  beam.material = beamMat; beam.parent = bob; beam.position.y = 7; beam.isPickable = false;

  const ready = library(scene, src ?? modelBytes('marks.glb', true)).then((box) => {
    const tpl = box.transformNodes.find((n) => n.name === 'mark_' + kind);
    if (!tpl) throw new Error(`В модели знаков нет узла «mark_${kind}»`);
    const inst = tpl.clone('mark_' + kind + '_copy', bob);
    if (!inst) throw new Error('Знак не скопировался');
    inst.setEnabled(true); inst.position.set(0, 0, 0);
    for (const m of inst.getChildMeshes(false)) {
      m.isPickable = false;
      if (m.getTotalVertices() > 0) world.addBoatMesh(m, { cast: false, receive: false, reflect: true, anchor: node });
      if (flagG && m.name.includes('mark_flag')) { flagG.position.copyFrom(m.position); m.parent = flagG; m.position.set(0, 0, 0); }
    }
  });
  return { node, bob, flagG, beam, setEnabled: (v) => node.setEnabled(v), ready };
}
