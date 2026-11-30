// Договор между моделями из Blender и кодом: нужные узлы на месте, загрузка и кадр проходят без ошибок.
// Движок здесь без графики (NullEngine), поэтому картинка не проверяется.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
// Расширение указано явно: рядом пока лежит committee.js из версии 2, и сборщик без расширения берёт его.
// @ts-ignore
import { FLAG_KEYS, makeCommittee } from '../src/gfx/committee.ts';
import { makeMark } from '../src/gfx/marks';
import { loadPlaces, type PlaceGroup } from '../src/gfx/places3d';
// @ts-ignore: модуль на чистом JS
import { layout, SOLIDS, PLACES, placeAt, landHit } from '../src/model/bay.js';
// @ts-ignore
import { SHAPES } from '../src/model/bayShapes.js';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../public/models/${name}`, import.meta.url)));
function world() {
  const scene = new Scene(new NullEngine()); scene.useRightHandedSystem = true;
  const added: AbstractMesh[] = [];
  return { scene, added, addBoatMesh: (m: AbstractMesh) => { added.push(m); } };
}
const tris = (ms: AbstractMesh[]) => ms.reduce((n, m) => n + m.getTotalIndices() / 3, 0);

describe('судейский катер', () => {
  it('загружается, флаги поднимаются и полощут', async () => {
    const w = world(), rc = makeCommittee(w, file('committee.glb'));
    rc.node.rotation.y = Math.PI / 2;
    rc.setFlags({ cls: true }, 0, 0);                              // до загрузки не падает
    await rc.ready;
    for (const a of ['anchor_line', 'anchor_judge', 'anchor_horn']) expect(rc.anchors[a], a).toBeTruthy();
    const flag = (k: string) => w.scene.getMeshByName('flag_' + k)!;
    for (const k of FLAG_KEYS) expect(flag(k), k).toBeTruthy();
    for (let i = 0; i < 200; i++) rc.setFlags({ cls: true, P: false, X: false }, i / 60, 0);
    expect(flag('cls').isEnabled()).toBe(true); expect(flag('P').isEnabled()).toBe(false); expect(flag('line').isEnabled()).toBe(true);
    // ветер с севера, катер носом на север: полотнище уходит в корму
    expect(flag('cls').rotation.y).toBeCloseTo(-Math.PI, 6);
    const p = flag('cls').getVerticesData('position')!;
    expect(p.every(Number.isFinite)).toBe(true); expect(Math.max(...p.filter((_, i) => i % 3 === 2).map(Math.abs))).toBeGreaterThan(0.01);
    const up = flag('P').position.y; for (let i = 0; i < 200; i++) rc.setFlags({ P: true }, 4 + i / 60, 0);
    expect(flag('P').isEnabled()).toBe(true); expect(flag('P').position.y).toBeCloseTo(up, 3);
    expect(rc.anchors.anchor_line.position.y).toBeGreaterThan(5);
    expect(tris(w.added)).toBeLessThan(40000);
    rc.setEnabled(false); expect(flag('line').isEnabled()).toBe(false);
  });
});

describe('знаки', () => {
  it('цилиндр с вехой и тетраэдр берутся из одного файла', async () => {
    const w = world(), a = makeMark(w, [1, 0.1, 0], 'cylinder', file('marks.glb')), b = makeMark(w, [1, 0.1, 0], 'cylinder', file('marks.glb')), c = makeMark(w, [1, 0.8, 0], 'tetra', file('marks.glb'));
    await Promise.all([a.ready, b.ready, c.ready]);
    expect(a.flagG).toBeTruthy(); expect(c.flagG).toBeNull();
    expect(a.flagG!.getChildMeshes().length).toBe(1); expect(b.flagG!.getChildMeshes().length).toBe(1);
    expect(a.flagG!.position.y).toBeGreaterThan(2.5);
    for (const m of [a, b, c]) { expect(m.bob.getChildMeshes().filter((x) => x.getTotalVertices() > 0 && x.name !== 'beam').length).toBeGreaterThan(1); expect(m.bob.getChildMeshes().every((x) => x.isEnabled())).toBe(true); }
    expect(tris(a.bob.getChildMeshes().filter((x) => x.name !== 'beam'))).toBeLessThan(3000);
    expect(tris(c.bob.getChildMeshes().filter((x) => x.name !== 'beam'))).toBeLessThan(3000);
    a.setEnabled(false); expect(a.bob.getChildMeshes().every((x) => !x.isEnabled())).toBe(true);
  });
});

// Сайт отдаёт сжатые копии моделей (*.glb.gz): они должны разворачиваться ровно в исходные файлы.
// Упал этот тест — после пересборки модели не запущен npm run models:pack.
describe('сжатые копии моделей', () => {
  it('есть у каждой модели и совпадают с ней байт в байт', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { gunzipSync } = await import('node:zlib');
    const dir = new URL('../public/models/', import.meta.url);
    const names = readdirSync(dir).filter((f) => f.endsWith('.glb'));
    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const name of names) {
      const src = readFileSync(new URL(name, dir)), gz = readFileSync(new URL(name + '.gz', dir));
      expect(gunzipSync(gz).equals(src), name).toBe(true);
      expect(gz.length, name).toBeLessThan(src.length * 0.6);
    }
  });
});


describe('места акватории из Blender', () => {
  it('в файле есть все узлы расстановки: каждая группа собирается, буй и яхта остаются подвижными', async () => {
    const w = world(), got: PlaceGroup[] = [];
    await loadPlaces(w.scene, null, layout(), (g) => got.push(g), file('places.glb'));
    const want = [...new Set(layout().map((e: any) => e.group))].sort();
    expect(got.map((g) => g.name).sort()).toEqual(want);
    const live = got.flatMap((g) => [...g.live.keys()]).sort(); expect(live).toEqual(['buoy', 'cove_yacht']);
    const all = got.flatMap((g) => [...g.meshes, ...g.live.values()]);
    for (const m of all) { expect(m.getTotalVertices(), m.name).toBeGreaterThan(10); expect(m.hasVertexAlpha, m.name).toBe(false); expect(m.getVerticesData('color'), m.name).toBeTruthy(); }
    // нагрузка: всего на воде и берегу не больше трети миллиона треугольников, лес разбит на части берега
    expect(tris(all)).toBeLessThan(330000);
    expect(got.find((g) => g.name === 'forest')!.meshes.length).toBeGreaterThan(2);
    // маяк стоит там, где его ищет игра: вершина башни над местом «Маяк»
    const lh = got.find((g) => g.name === 'lighthouse')!.meshes[0]; lh.computeWorldMatrix(true); lh.refreshBoundingInfo();
    const bb = lh.getBoundingInfo().boundingBox, P0 = PLACES[0];
    expect(bb.maximumWorld.y).toBeGreaterThan(28); expect(Math.hypot(bb.centerWorld.x - P0.x, bb.centerWorld.z - P0.z)).toBeLessThan(25);
  });
  it('формы препятствий записаны для каждого места на воде, и до каждого места по-прежнему можно дойти', () => {
    for (const k of ['lighthouse', 'island', 'rocks', 'wreck', 'buoy', 'fort', 'pier', 'cove_jetty', 'cove_yacht']) expect((SHAPES as Record<string, number[][]>)[k], k).toBeTruthy();
    expect(SOLIDS.length).toBeGreaterThan(15);
    for (const p of PLACES) {
      // в круге места есть свободная вода
      let free = 0; for (let a = 0; a < 6.28; a += 0.2) for (const k of [0.3, 0.6, 0.9]) if (!landHit(p.x + Math.cos(a) * p.r * k, p.z + Math.sin(a) * p.r * k, 4)) free++;
      expect(free, p.name).toBeGreaterThan(8);
    }
    expect(placeAt(-6, 24)).toBe(-1);
  });
});
