// Модели мест акватории из Blender (public/models/places.glb): маяк, остров, скалы, шхуна, буй, форт, причал,
// бухта, дома посёлка, деревья. Файл качается в фоне после первого кадра; до этого на воде стоят простые фигуры
// из gfx/scenery.js. Текстур у моделей нет: цвет лежит в вершинах, рисует их тот же шейдер, что и берег.
// Куда ставить каждый узел, знает model/bay.js (layout): по той же таблице считаются препятствия для лодки.
import * as B from './babylon.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import './gltf';
import { modelBytesLast, breathe } from './assets';

export interface Placed { group: string; node: string; x: number; y: number; z: number; rot: number; scale: number; live?: boolean; sector?: number }
export interface PlaceGroup { name: string; meshes: any[]; live: Map<string, any> }

/**
 * Загружает модели и расставляет их по таблице. Узлы одной группы склеиваются в одну сетку (лес — по секторам берега,
 * чтобы невидимая часть не рисовалась). Группа готова — зовётся ready: берег убирает простую фигуру этой группы.
 * Группа, которой в файле не хватает хотя бы одного узла, пропускается: её простая фигура остаётся на месте.
 */
export async function loadPlaces(scene: any, mat: any, layout: Placed[], ready: (g: PlaceGroup) => void, src?: ArrayBufferView): Promise<void> {
  const bytes = src ?? await modelBytesLast('places.glb');       // src — готовые байты файла: так модель проверяют тесты
  const box = await LoadAssetContainerAsync(bytes as any, scene, { pluginExtension: '.glb' });
  const tpl = new Map<string, any>();
  // Альфа в цвете вершин у нас помечает светящееся, а не прозрачность. Загрузчик же, увидев её, считает сетку прозрачной:
  // такая сетка рисуется после воды и без записи глубины, и подводная часть скал встаёт поверх моря.
  for (const m of box.meshes) if (m.getTotalVertices() > 0) { tpl.set(m.name, m); m.parent = null; m.hasVertexAlpha = false; }
  const groups = new Map<string, Placed[]>();
  for (const e of layout) { const l = groups.get(e.group) || []; l.push(e); groups.set(e.group, l); }
  for (const [name, items] of groups) {
    const missing = [...new Set(items.filter((e) => !tpl.has(e.node)).map((e) => e.node))];
    if (missing.length) { if (missing.length < new Set(items.map((e) => e.node)).size) console.warn(`места: в группе «${name}» нет узлов ${missing.join(', ')}`); continue; }
    const out: PlaceGroup = { name, meshes: [], live: new Map() }, buckets = new Map<number, any[]>();
    for (const e of items) {
      const m = tpl.get(e.node).clone(e.node + '_at', null); m.makeGeometryUnique();
      m.setEnabled(true); m.position.set(e.x, e.y, e.z); m.rotationQuaternion = null; m.rotation.set(0, e.rot, 0); m.scaling.setAll(e.scale);
      m.hasVertexAlpha = false;
      if (e.live) { m.material = mat; m.isPickable = false; out.live.set(e.node, m); continue; }
      m.computeWorldMatrix(true);
      const k = e.sector ?? 0, l = buckets.get(k) || []; l.push(m); buckets.set(k, l);
    }
    for (const l of buckets.values()) {
      const one = l.length === 1 ? l[0] : B.Mesh.MergeMeshes(l, true, true);
      one.material = mat; one.isPickable = false; one.hasVertexAlpha = false; one.freezeWorldMatrix(); one.doNotSyncBoundingInfo = true;
      out.meshes.push(one);
      await breathe();                      // склейка сотен деревьев не должна стать одной долгой задачей
    }
    ready(out);
  }
  // Образцы больше не нужны. Сам набор не удаляем целиком: он унёс бы геометрию, которую делят с образцами копии.
  for (const m of tpl.values()) m.dispose();
}
