// Лодка в сцене: модель из Blender (public/models/boat.glb), которую каждый кадр ставит физика.
// Узлы модели описаны в blender/README.md. Снасти, колдунчики и разметка паруса делаются здесь: они подвижные.
// Оси лодки: x вперёд, y вверх, z на правый борт; сцена правая, как в физике.
import * as B from './babylon.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import './gltf';
import { modelBytes, breathe } from './assets';
import * as PHYS from '../physics/physics.ts';
import { Rope } from './rope';
import { sailTexture, stickerTexture, type SailMeta } from './sailTexture';
import { sailRgb } from './sailColors';
import { createCrew, type Crew } from './crew';

const DEG = Math.PI / 180, LIE_HEEL = 8, LIE_LIFT = 0.42;       // лежащая лодка: добавка к крену и подъём над водой
const smoothstep = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface BoatMeta { boardRake?: number;
  cockpit: { xBack: number; xFront: number; half: number; r: number; depth: number };
  floor: number[][]; deck: number[][]; sail: SailMeta & { x0: number; tackZ: number };
  vangLength: number; boomAngle: number; mastTop: number; tillerLength: number; extLength: number; slot: number[]; mastX: number;
}
const URL_BASE = `${import.meta.env.BASE_URL}models/`;
const pool: { full: any[]; lod: any[]; meta: BoatMeta | null } = { full: [], lod: [], meta: null };

/** Загружает модели заранее: createBoat остаётся синхронным, как в версии 2. nLod — сколько лодок соперников понадобится. */
export async function preloadBoats(scene: any, nLod: number): Promise<void> {
  // лодка ученика нужна для первого кадра и качается одна; облегчённые лодки соперников — после неё (см. assets.ts)
  const [meta, full] = await Promise.all([fetch(URL_BASE + 'boat.json').then((r) => r.json()), modelBytes('boat.glb')]);
  pool.meta = meta;
  pool.full.push(await LoadAssetContainerAsync(full, scene, { pluginExtension: '.glb' }));
  if (nLod) await preloadLod(scene, nLod);
}

/** Ещё n облегчённых лодок в запас: в общей акватории число чужих лодок заранее неизвестно. */
export async function preloadLod(scene: any, n = 1): Promise<void> {
  const data = await modelBytes('boat_lod.glb', true);        // файл один на всех, скачивается один раз
  for (let i = 0; i < n; i++) { pool.lod.push(await LoadAssetContainerAsync(data, scene, { pluginExtension: '.glb' })); await breathe(); }
}

// ---------- подводная часть: всё, что ниже воды у лодки, уходит в цвет толщи ----------
class SinkPlugin extends B.MaterialPluginBase {
  env: any;
  constructor(material: any, env: any) { super(material, 'Sink', 210, { SINK: false }); this.env = env; this._enable(true); }
  prepareDefines(defines: any) { defines.SINK = true; }
  getClassName() { return 'SinkPlugin'; }
  getUniforms() { return { ubo: [{ name: 'uSinkA', size: 4, type: 'vec4' }, { name: 'uSinkB', size: 4, type: 'vec4' }], fragment: '#ifdef SINK\nuniform vec4 uSinkA; uniform vec4 uSinkB;\n#endif' }; }
  bindForSubMesh(ubo: any) { const b = this.env.boat; ubo.updateFloat4('uSinkA', b.heave, b.sf, b.ss, 0); ubo.updateFloat4('uSinkB', this.env.pivotX, this.env.pivotZ, b.fx, b.fz); }
  getCustomCode(type: string) {
    return type !== 'fragment' ? null : { CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
#ifdef SINK
      vec2 rS = vPositionW.xz - uSinkB.xy; float bfS = dot(rS, uSinkB.zw), bsS = dot(rS, vec2(-uSinkB.w, uSinkB.z));
      float depthS = uSinkA.x + uSinkA.y * bfS + uSinkA.z * bsS - vPositionW.y;
      float kS = 1.0 - exp(-max(depthS, 0.0) * 2.4);
      finalColor.rgb = mix(finalColor.rgb, vec3(0.012, 0.085, 0.15), kS * 0.9);
#endif` };
  }
}

/** Геометрия палубы и кокпита для расчёта поз: из boat.json */
export function hullShape(meta: BoatMeta) {
  const C = meta.cockpit, D = meta.deck;
  const col = (x: number, k: number) => { const t = clamp((x - D[0][0]) / (D[1][0] - D[0][0]), 0, D.length - 1.001), i = Math.floor(t), f = t - i; return D[i][k] + (D[i + 1][k] - D[i][k]) * f; };
  const floorAt = (x: number) => { const [a, b] = meta.floor; return a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1); };
  const cockpitHalfWidth = (_x: number) => C.half;
  return {
    COCKPIT: { xFront: C.xFront, xBack: C.xBack, depth: C.depth, wFront: C.half * 2, wBack: C.half * 2, r: C.r },
    FLOOR_Y: floorAt((C.xFront + C.xBack) / 2), floorAt,
    deckAt: (x: number) => col(x, 2),                    // высота бортовой палубы: на ней сидит матрос
    deckMid: (x: number) => col(x, 1), halfBeam: (x: number) => col(x, 3),
    cockpitHalfWidth,
    // расстояние до края кокпита: отрицательное внутри; углы скруглены
    cockpitSDF: (x: number, z: number) => {
      const cx = (C.xFront + C.xBack) / 2, hx = (C.xFront - C.xBack) / 2, qx = Math.abs(x - cx) - (hx - C.r), qz = Math.abs(z) - (C.half - C.r);
      return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - C.r;
    },
  };
}

// opts.player === false — лодка соперника: облегчённая модель, без отражения, теней и подводного оттенка;
// opts.num — номер на парусе, opts.bow — прокатный номер, opts.res — размер текстуры паруса относительно обычного,
// opts.color — цвет ткани паруса (#rrggbb), без него парус белый.
export function createBoat(world: any, env: any, opts: { player?: boolean; num?: string; bow?: string; res?: number; color?: string } = {}) {
  const scene = world.scene, player = opts.player !== false, meta = pool.meta!;
  const box = (player ? pool.full : pool.lod).pop();
  if (!box || !meta) throw new Error('Модель лодки не загружена: сначала preloadBoats');
  box.addAllToScene();
  const reg = player ? world.addBoatMesh : (m: any) => { m.isPickable = false; };
  // ---- узлы ----
  const root = new B.TransformNode('boat', scene);
  const heelG = new B.TransformNode('heel', scene); heelG.parent = root;       // крен и подъём на волне
  const hull = new B.TransformNode('trim', scene); hull.parent = heelG;         // дифферент; оси лодки
  const nodes = new Map<string, any>([...box.transformNodes, ...box.meshes].map((n: any) => [n.name, n]));
  const node = (name: string): any => {
    const n = nodes.get(name); if (!n) throw new Error(`В модели лодки нет узла «${name}»`);
    if (n.rotationQuaternion) { n.rotation = n.rotationQuaternion.toEulerAngles(); n.rotationQuaternion = null; }
    return n;
  };
  for (const r of box.rootNodes) r.parent = hull;
  const rig = node('rig'), boom = node('boom'), rudder = node('rudder'), board = node('board'), ext = node('tiller_ext'), vang = node('vang'), windex = node('windex'), travBlock = node('traveller_block');
  const mats = new Map<string, any>(box.materials.map((m: any) => [m.name, m]));
  // снасти в модели сняты в покое: в игре их заменяют подвижные
  for (const m of [...box.meshes]) if (m.parent && m.parent.name === 'ropes') m.dispose();
  for (const m of box.meshes) {
    if (m.isDisposed() || !m.getTotalVertices()) continue;
    m.isPickable = false; m.alwaysSelectAsActiveMesh = true;
    const small = /cringle|windex|decal/.test(m.name) || /decal/.test(m.parent?.name || '');
    reg(m, { cast: !small, receive: true, reflect: !small });
  }
  if (player) for (const n of ['hull', 'foil']) try { new SinkPlugin(mats.get(n), env); } catch (e) { console.warn('подводный оттенок отключён:', (e as Error).message); }
  // наклейки на бортах
  // развёртка у обоих бортов уже идёт слева направо, если смотреть на борт снаружи: зеркалить надпись не нужно
  for (const [name, mirror] of [['decal_stbd', false], ['decal_port', false]] as const) {
    const m = nodes.get(name); if (!m) continue;
    const mat = mats.get('decal').clone('decal' + name); mat.albedoTexture = stickerTexture(scene, mirror); mat.useAlphaFromAlbedoTexture = true; mat.alpha = 1;
    mat.transparencyMode = 2; mat.backFaceCulling = false; mat.zOffset = -2; m.material = mat;
    if (player) try { new SinkPlugin(mat, env); } catch (e) { /* без подводного оттенка */ }
  }

  // ---- парус: две стороны со своей разметкой, формы общие ----
  const sail = node('sail'), mgr = sail.morphTargetManager;
  const targets = new Map<string, any[]>();
  for (const m of box.meshes) { const g = m.morphTargetManager; if (g) for (let i = 0; i < g.numTargets; i++) { const t = g.getTarget(i); targets.set(t.name, [...(targets.get(t.name) || []), t]); } }
  const morph = (name: string, v: number) => { const l = targets.get(name); if (l) for (const t of l) t.influence = v; };
  const mkSail = (name: string, port: boolean) => {
    const m = mats.get('sail').clone(name); m.albedoTexture = sailTexture(scene, meta.sail, port, opts); m.albedoColor = new B.Color3(1, 1, 1);
    m.backFaceCulling = true; m.cullBackFaces = !port; m.twoSidedLighting = true;   // лицевая сторона сетки смотрит на левый борт
    // парус просвечивает: теневая сторона получает часть прошедшего сквозь ткань света
    m.subSurface.isTranslucencyEnabled = true; m.subSurface.translucencyIntensity = 0.55; m.subSurface.minimumThickness = 0.2; m.subSurface.maximumThickness = 0.2;
    m.subSurface.tintColor = new B.Color3(1, 0.98, 0.94);
    return m;
  };
  // свет, прошедший сквозь ткань, окрашен в её цвет: теневая сторона цветного паруса не должна светиться белым
  const tintSail = (m: any, hex?: string) => {
    if (!hex) { m.subSurface.tintColor.set(1, 0.98, 0.94); m.subSurface.translucencyIntensity = 0.55; return; }
    const c = sailRgb(hex), k = 0.9; m.subSurface.tintColor.set(1 + (c.r - 1) * k, 0.98 + (c.g - 0.98) * k, 0.94 + (c.b - 0.94) * k);
    m.subSurface.translucencyIntensity = 0.3 + 0.25 * Math.min(1, c.lum / 0.6);       // плотная тёмная ткань пропускает меньше света
  };
  sail.material = mkSail('sailPort', true); tintSail(sail.material, opts.color);
  const sailB = sail.clone('sailStbd'); sailB.morphTargetManager = mgr; sailB.material = mkSail('sailStbd', false); tintSail(sailB.material, opts.color); sailB.isPickable = false; sailB.alwaysSelectAsActiveMesh = true;
  reg(sailB, { cast: false, receive: true, reflect: false });
  // вершины паруса на процессоре: по ним ставятся колдунчики
  const sailPos = sail.getVerticesData(B.VertexBuffer.PositionKind) as Float32Array, sailUV = sail.getVerticesData(B.VertexBuffer.UVKind) as Float32Array;
  const sailAt = (i: number, out: any) => {
    let x = sailPos[i * 3], y = sailPos[i * 3 + 1], z = sailPos[i * 3 + 2];
    for (let k = 0; k < mgr.numTargets; k++) { const t = mgr.getTarget(k), w = t.influence; if (!w) continue; const p = t.getPositions(); x += (p[i * 3] - sailPos[i * 3]) * w; y += (p[i * 3 + 1] - sailPos[i * 3 + 1]) * w; z += (p[i * 3 + 2] - sailPos[i * 3 + 2]) * w; }
    return out.set(x, y, z);
  };
  const nearestUV = (fx: number, fy: number) => {          // точка развёртки в метрах -> номер вершины
    const [x0, w, y0, h] = meta.sail.uv, u = (fx - x0) / w, v = 1 - (fy - y0) / h; let best = 0, bd = 1e9;
    for (let i = 0; i < sailUV.length / 2; i++) { const d = (sailUV[i * 2] - u) ** 2 + (sailUV[i * 2 + 1] - v) ** 2; if (d < bd) { bd = d; best = i; } }
    return best;
  };
  const sailM = sail.computeWorldMatrix(true).clone();     // парус стоит в осях мачты без сдвига; на случай сдвига учитываем матрицу узла
  void sailM;

  // ---- подвижные снасти ----
  const ROPE_RGB: Record<string, number[]> = { rope_sheet: [0.80, 0.50, 0.03], rope_blue: [0.03, 0.10, 0.50], rope_red: [0.65, 0.04, 0.04], rope_white: [0.82, 0.83, 0.84], black: [0.018, 0.019, 0.021] };
  const matOf = (n: string) => {
    let m = mats.get(n);
    if (!m) { const c = ROPE_RGB[n] || [0.5, 0.5, 0.5]; m = new B.PBRMaterial(n, scene); m.albedoColor = new B.Color3(c[0], c[1], c[2]); m.roughness = 0.9; m.metallic = 0; mats.set(n, m); }   // в облегчённой модели материалов снастей нет
    m.backFaceCulling = false; return m;
  };
  const mk = (name: string, nCtrl: number, seg: number, sides: number, mat: string, parent: any = hull, o: object = { cast: false, reflect: false }) => { const r = new Rope(scene, name, nCtrl, seg, sides, matOf(mat), parent); reg(r.mesh, o); return r; };
  const V = () => new B.Vector3();
  const sheet = mk('sheet', 7, 6, 6, 'rope_sheet'), sheetPts = [V(), V(), V(), V(), V(), V(), V()], sheetSags = [0, 0, 0, 0, 0, 0];
  const hand = player ? mk('handSheet', 5, 6, 6, 'rope_sheet') : null, handPts = [V(), V(), V(), V(), V()], handSags = [0, 0, 0, 0];
  const trav = mk('trav', 6, 2, 5, 'rope_blue'), travPts = [V(), V(), V(), V(), V(), V()];
  const cunn = player ? mk('cunn', 6, 3, 5, 'rope_red') : null, cunnPts = [V(), V(), V(), V(), V(), V()];
  const outh = player ? mk('outhaul', 7, 3, 5, 'rope_blue') : null, outPts = [V(), V(), V(), V(), V(), V(), V()];
  const bungee = player ? mk('bungee', 3, 3, 5, 'black') : null, bungeePts = [V(), V(), V()];
  const telltales: { i: number; sgn: number; r: Rope; pts: any[]; phase: number }[] = [];
  if (player) {
    const tg = new B.PBRMaterial('ttG', scene), tr = new B.PBRMaterial('ttR', scene);
    tg.albedoColor = new B.Color3(0.03, 0.55, 0.14); tr.albedoColor = new B.Color3(0.85, 0.06, 0.06); tg.roughness = tr.roughness = 0.9; tg.metallic = tr.metallic = 0; tg.backFaceCulling = tr.backFaceCulling = false;
    mats.set('ttG', tg); mats.set('ttR', tr);
    for (const [fx, fy] of [[0.62, 1.45], [0.6, 2.55], [0.5, 3.6]]) for (const sgn of [-1, 1])
      telltales.push({ i: nearestUV(fx, fy), sgn, r: mk('tt', 3, 3, 4, sgn > 0 ? 'ttG' : 'ttR', rig, { cast: false, reflect: false }), pts: [V(), V(), V()], phase: Math.random() * 6 });
  }

  // ---- точки крепления: из осей своего узла в оси лодки ----
  const inv = new B.Matrix(), tmpM = new B.Matrix();
  const anchor = (name: string) => node(name);
  const A = {
    msb: anchor('anchor_mainsheet'), travL: anchor('anchor_traveller_l'), travR: anchor('anchor_traveller_r'), travCleat: anchor('anchor_traveller_cleat'), bow: anchor('anchor_bow'),
    boomAft: anchor('anchor_boom_aft'), boomEye: anchor('anchor_boom_eye'), boomFwd: anchor('anchor_boom_fwd'), vang: anchor('anchor_vang'), outhaul: anchor('anchor_outhaul'), outFwd: anchor('anchor_out_fwd'),
    clew: anchor('anchor_clew'), tack: anchor('anchor_tack'), cunnBase: anchor('anchor_cunn_base'), cunnBlock: anchor('anchor_cunn_block'), cunnCleat: anchor('anchor_cunn_cleat'),
    outBlock: anchor('anchor_out_block'), outCleat: anchor('anchor_out_cleat'), bungeeDeck: anchor('anchor_bungee_deck'), boardTop: anchor('anchor_board_top'), tang: anchor('anchor_tang'), mastTop: anchor('anchor_mast_top'),
  };
  let invReady = false;
  /** положение узла (или точки в его осях) в осях лодки */
  const toHull = (n: any, out: any, lx = 0, ly = 0, lz = 0) => {
    if (!invReady) { hull.computeWorldMatrix(true).invertToRef(inv); invReady = true; }
    n.computeWorldMatrix(true).multiplyToRef(inv, tmpM);
    return B.Vector3.TransformCoordinatesFromFloatsToRef(lx, ly, lz, tmpM, out);
  };
  // неподвижные точки считаются один раз
  const S = { msb: V(), travL: V(), travR: V(), travCleat: V(), bow: V(), cunnBlock: V(), cunnCleat: V(), outBlock: V(), outCleat: V(), bungeeDeck: V(), mastBase: V() };
  for (const k of ['msb', 'travL', 'travR', 'travCleat', 'bow', 'cunnBlock', 'cunnCleat', 'outBlock', 'outCleat', 'bungeeDeck'] as const) toHull(A[k], S[k]);
  toHull(node('mast_step'), S.mastBase);
  const travRest = travBlock.position.clone(), boardRest = board.position.clone(), boardRake = (meta.boardRake ?? 21.5) * DEG, boomRest = boom.rotation.z, vangRest = vang.position.clone();
  const shape = hullShape(meta), floorY = shape.FLOOR_Y;
  const GOOSE_H = toHull(node('anchor_gooseneck'), V()).y - S.mastBase.y;

  // ---- матрос ----
  const crew: Crew | null = createCrew(scene, hull, shape, { player, reg, env });

  // ---------- обновление ----------
  const sea = { heave: 0, sf: 0, ss: 0 };
  const sheetState = { slack: 0, ease: 0 };
  let flutter = 0, mastBend = 0.06, droop = 0, sailorOn = true, firstPerson = false, leeFlow = 1;
  const p0 = V(), p1 = V(), p2 = V(), tip = V(), pivotHull = V(), q = new B.Quaternion(), FROM = new B.Vector3(0, 0, -1), dirL = V();
  const ctx: any = { boomRot: 0, mastBase: S.mastBase, BOOM_H: GOOSE_H, BOOM_L: 2.74, boardUp: 0, boardAft: meta.slot[0], pivotHull, blockTop: S.msb, boomBlockMid: V(), extLen: meta.extLength, ease: 0, slack: 0, swim: false,
    goose: V(), boomEnd: V(), heel: 0, lift: 0, keelY: -0.16, halfBeam: 0.69, boardX: [meta.slot[0], meta.slot[1]], boardRake: Math.tan(boardRake), boardTopY: boardRest.y, rightClimb: (PHYS as any).RIGHT_CLIMB || 0 };
  const api: any = { holdPose: false, pose: crew ? crew.pose : {}, root, heelG, hull, rig, sea, MAST_H: meta.mastTop, BOOM_H: GOOSE_H, meta };

  function updateSail(out: any, dt: number, state: any) {
    const side = state.sailSide, aoa = out.aoa, tr = out.trim || state.trim;
    flutter += dt * (6 + out.AWS * 1.2);
    const power = Math.min(1, out.q / 60), wind = Math.min(1, out.AWS / 3), full = out.luffing ? 1 : 0;
    const camber = 0.03 + 0.09 * Math.min(1, aoa / 14) * (0.4 + 0.6 * power);
    // настройки: оттяжка шкотового угла убирает пузо, каннингхэм уплощает верх, оттяжка гика и шкот гнут мачту и тянут гик вниз
    const boomMag = Math.min(90, Math.abs(state.boom));
    const sheetPull = state.taut * clamp(1 - (boomMag - 8) / 25, 0, 1) * Math.min(1, out.Fmag / 150);
    const pull = Math.max(tr.vang, sheetPull), kk = Math.min(1, dt * 2);
    mastBend += ((0.04 + 0.16 * pull + 0.06 * tr.cunn) - mastBend) * kk;
    droop += (clamp(0.15 + 0.85 * pull, 0, 1) - droop) * kk;
    const depth = (0.55 + 0.9 * (1 - tr.out)) * (1 - 0.8 * mastBend) * (1 - 0.15 * tr.cunn);
    morph('fill', -side * camber / 0.105 * depth * (full ? 0.2 : 1));
    morph('twist', -side * Math.min(1.6, (out.twist || 0) * 1.1 / 16) * (0.35 + 0.65 * power));
    morph('bend', mastBend / 0.16); morph('drop', droop);
    morph('luffA', full * wind * Math.sin(flutter * 1.3)); morph('luffB', full * wind * Math.cos(flutter * 1.3));
    boom.rotation.z = boomRest + droop * 7 * DEG;
    // оттяжка гика тянется от мачты к гику
    toHull(A.vang, p0); toHull(vang, p1);
    A.vang.computeWorldMatrix(true); rig.computeWorldMatrix(true).invertToRef(tmpM);
    B.Vector3.TransformCoordinatesToRef(A.vang.getAbsolutePosition(), tmpM, p2);
    const dx = p2.x - vangRest.x, dy = p2.y - vangRest.y;
    vang.rotation.set(0, 0, Math.atan2(-dy, -dx)); vang.scaling.x = Math.hypot(dx, dy) / meta.vangLength;
    if (!telltales.length) return;
    // колдунчики: наветренный дёргается вверх при малом угле атаки, подветренный обвисает при срыве
    leeFlow += (((out.byLee || 0) > 5 ? -1 : 1) - leeFlow) * Math.min(1, dt * 4);
    for (const t of telltales) {
      const base = sailAt(t.i, t.pts[0]); base.z += t.sgn * 0.012;
      const windward = t.sgn === Math.sign(side || 1);
      const stream = windward ? (aoa >= 8 && !out.luffing ? 1 : 0) : (aoa <= 26 && !out.luffing ? 1 : 0);
      const wig = Math.sin(flutter * 2.2 + t.phase), len = 0.26, lx = len * leeFlow;
      const lift = windward ? (1 - stream) * (0.6 + 0.4 * wig) : 0, drp = !windward ? (1 - stream) * (0.5 + 0.3 * wig) : 0;
      t.pts[1].set(base.x - lx * 0.5, base.y + len * 0.5 * (lift - drp) + 0.02 * wig * stream, base.z + t.sgn * 0.02 * stream * wig);
      t.pts[2].set(base.x - lx * (0.3 + 0.7 * stream), base.y + len * (lift * 0.9 - drp * 0.9) + 0.03 * wig * stream, base.z + t.sgn * 0.04 * stream * Math.sin(flutter * 2.2 + t.phase + 1));
      t.r.set(t.pts, null, 0.0035);
    }
  }

  // lite — только положение корпуса и гика: так обновляются далёкие лодки соперников между полными кадрами
  function update(state: any, out: any, ctl: any, dt: number, _t: number, env: any, lite = false) {
    root.position.set(state.x, 0, state.z);
    root.rotation.y = Math.PI / 2 - state.heading * DEG;
    // Лодка идёт по волнам: высота и уклоны воды берутся из той же формулы, что рисует море
    const fx = out.fx, fz = out.fz, sx = out.sx, sz = out.sz, x = state.x, z = state.z, ML = 3.2;
    const hB = env.heightAt(x + fx * 1.7, z + fz * 1.7, ML), hS = env.heightAt(x - fx * 1.7, z - fz * 1.7, ML);
    const hR = env.heightAt(x + sx * 0.5, z + sz * 0.5, ML), hL = env.heightAt(x - sx * 0.5, z - sz * 0.5, ML), hC = env.heightAt(x, z, ML);
    const kk = Math.min(1, dt * 7);
    sea.heave += ((hB + hS + hR + hL + 2 * hC) / 6 - sea.heave) * kk;
    sea.sf += ((hB - hS) / 3.4 - sea.sf) * kk; sea.ss += ((hR - hL) / 1.0 - sea.ss) * kk;
    if (player) env.setBoatPlane(fx, fz, sea.heave, sea.sf, sea.ss, 1);
    if (player) env.setBoatWash(out.capsized ? 0 : clamp((Math.abs(state.vf) - 0.4) / 3.2, 0, 1));
    // Лодка на боку плавает высоко: корпус пустой, мачта лежит на воде, шверт торчит над водой
    const lie = state.capsized > 0 ? smoothstep(Math.abs(state.heel), 50, 84) : 0, heelVis = state.heel + Math.sign(state.heel) * LIE_HEEL * lie, lift = LIE_LIFT * lie;
    heelG.rotation.x = -heelVis * DEG - Math.atan(sea.ss) * 0.55 * (1 - lie);
    // Дифферент и высоту корпуса считает физика. Если она шла с волной (лодка игрока), волна уже внутри;
    // лодкам, которые считаются без волны (соперники), уклон и высота воды добавляются здесь.
    if (state.pitch !== undefined) {
      const own = player || !!state.waveIn;                     // waveIn ставит сетевой режим, если чужая лодка прислала высоту вместе с волной
      hull.rotation.z = (state.pitch * DEG + (own ? 0 : Math.atan(sea.sf))) * (1 - lie) + Math.atan(sea.sf) * lie;
      heelG.position.y = (state.heave + (own ? 0 : sea.heave)) * (1 - lie) + sea.heave * lie + lift;
    } else {
      hull.rotation.z = Math.atan(sea.sf) - Math.min(2.5, state.vf * 0.9) * DEG;
      heelG.position.y = sea.heave + lift;
    }

    const rot = state.boom * DEG;
    rig.rotation.y = rot;                                                              // гик на правом борту при положительном угле
    windex.rotation.y = -out.AWA * DEG - rot;
    rudder.rotation.y = state.rudder * DEG;
    if (lite) return;
    invReady = false;
    updateSail(out, dt, state);

    // гика-шкот по правилам класса: нок гика → блок погона → блок на ноке → обушок → передний блок гика → блок в кокпите
    const load = state.taut * clamp(out.Fmag / 90, 0, 1);
    sheetState.slack += ((1 - load) - sheetState.slack) * Math.min(1, dt * 3);
    sheetState.ease += (out.sheet / 90 - sheetState.ease) * Math.min(1, dt * 3);
    const sl = sheetState.slack;
    // каретка погона уходит под ветер вслед за гиком
    const tz = clamp(Math.sin(rot) * 1.3, -0.40, 0.40) * (0.4 + 0.6 * load), ty = travRest.y - 0.035 + 0.05 * load;
    travBlock.position.set(travRest.x, ty, tz);
    travPts[0].copyFrom(S.travCleat); travPts[1].copyFrom(S.travL); travPts[2].set(travRest.x, ty - 0.024, tz); travPts[3].copyFrom(S.travR); travPts[4].set(S.travCleat.x, S.travCleat.y, S.travCleat.z + 0.006); travPts[5].set(S.travCleat.x + 0.16, S.travCleat.y - 0.008, 0.02);
    trav.set(travPts, null, 0.0032);
    toHull(A.boomAft, p0); toHull(A.boomEye, p1); toHull(A.boomFwd, p2);
    sheetPts[0].set(p0.x, p0.y - 0.03, p0.z); sheetPts[1].set(travRest.x, ty + 0.022, tz + 0.012); sheetPts[2].set(p0.x - 0.02, p0.y, p0.z);
    sheetPts[3].set(p0.x + 0.03, p0.y + 0.015, p0.z); sheetPts[4].copyFrom(p1); sheetPts[5].copyFrom(p2); sheetPts[6].copyFrom(S.msb);
    sheetSags[0] = sheetSags[1] = 0.01 + 0.12 * sl; sheetSags[2] = 0; sheetSags[3] = 0.015 + 0.10 * sl; sheetSags[4] = 0.02 + 0.14 * sl; sheetSags[5] = 0.02 + 0.2 * sl;
    sheet.set(sheetPts, sheetSags, 0.0042);

    // шверт скошен назад, как и колодец: поднимается вдоль своей оси, вверх и вперёд, и в щели палубы не гуляет
    const boardUp = (1 - state.board) * 0.5;
    board.position.set(boardRest.x + boardUp * Math.sin(boardRake), boardRest.y + boardUp * Math.cos(boardRake), boardRest.z);
    if (bungee) { toHull(A.boardTop, bungeePts[0]); bungeePts[1].copyFrom(S.bungeeDeck); bungeePts[2].copyFrom(S.bow); bungee.set(bungeePts, null, 0.003); }
    if (cunn) {
      toHull(A.cunnBase, cunnPts[0]); toHull(A.tack, cunnPts[1]); cunnPts[2].copyFrom(S.cunnBlock); cunnPts[3].copyFrom(S.cunnCleat);
      cunnPts[4].set(S.cunnCleat.x - 0.14, shape.deckMid(S.cunnCleat.x - 0.14) + 0.006, S.cunnCleat.z + 0.03); cunnPts[5].set(S.cunnCleat.x - 0.3, shape.deckMid(S.cunnCleat.x - 0.3) + 0.004, S.cunnCleat.z + 0.07);
      cunn.set(cunnPts, null, 0.0026);
    }
    if (outh) {
      toHull(A.clew, outPts[0]); outPts[0].y -= droop * 0.2; toHull(A.outhaul, outPts[1]); toHull(A.outFwd, outPts[2]); outPts[3].copyFrom(S.outBlock); outPts[4].copyFrom(S.outCleat);
      outPts[5].set(S.outCleat.x - 0.14, shape.deckMid(S.outCleat.x - 0.14) + 0.006, S.outCleat.z - 0.03); outPts[6].set(S.outCleat.x - 0.28, shape.deckMid(S.outCleat.x - 0.28) + 0.004, S.outCleat.z - 0.08);
      outh.set(outPts, null, 0.0026);
    }

    // матрос и то, что у него в руках
    toHull(ext, pivotHull);
    tip.set(pivotHull.x + meta.extLength * 0.8, pivotHull.y + 0.03, pivotHull.z + 0.25 * Math.sign(state.crewY || 1));
    const lying = !!out.capsized && Math.abs(state.heel) > 42, show = sailorOn && !!crew && crew.ready;
    if (crew) crew.setVisible(show, firstPerson);
    if (hand) hand.mesh.setEnabled(show && !lying);
    if (show && crew) {
      ctx.heel = heelVis; ctx.lift = lift; ctx.goose.set(S.mastBase.x, S.mastBase.y + GOOSE_H, S.mastBase.z); toHull(A.boomAft, ctx.boomEnd);
      ctx.boomRot = rot; ctx.boardUp = boardUp; ctx.ease = sheetState.ease; ctx.slack = sheetState.slack; ctx.swim = !!ctl.swimBow && lying && !state.righting;
      rig.computeWorldMatrix(true); toHull(A.boomFwd, p2); ctx.boomBlockMid.set(p2.x - S.mastBase.x, p2.y - S.mastBase.y, p2.z - S.mastBase.z); ctx.boomRot = 0;      // точка уже в осях лодки: поворот учтён
      const r = crew.update(state, api.holdPose ? 0 : dt, out, ctx);
      tip.set(r.extTip.x, r.extTip.y, r.extTip.z);
      if (hand) {
        const he = r.sheetEnd, hw = shape.cockpitHalfWidth(he.x) - 0.08, fy = shape.floorAt(he.x) + 0.008;
        const tx = clamp(he.x - 0.12, meta.cockpit.xBack + 0.3, meta.cockpit.xFront - 0.25), tzz = clamp(he.z * 0.55, -hw, hw);
        handPts[0].copyFrom(S.msb); handPts[1].set(he.x, he.y, he.z);
        handPts[2].set(tx, fy, tzz); handPts[3].set(tx - 0.2, fy, tzz * 0.4 - 0.07); handPts[4].set(tx - 0.05, fy, tzz * 0.2 + 0.1);
        handSags[0] = r.sheetSag; handSags[1] = -0.05;
        hand.set(handPts, handSags, 0.0042);
      }
    }
    // удлинитель румпеля смотрит на руку: поворот считается в осях румпеля
    ext.parent.computeWorldMatrix(true).invertToRef(tmpM);
    hull.computeWorldMatrix(true);
    B.Vector3.TransformCoordinatesToRef(tip, hull.getWorldMatrix(), p0); B.Vector3.TransformCoordinatesToRef(p0, tmpM, p1);
    dirL.copyFrom(p1).subtractInPlace(ext.position).normalize();
    B.Quaternion.FromUnitVectorsToRef(FROM, dirL, q); ext.rotationQuaternion = ext.rotationQuaternion || new B.Quaternion(); ext.rotationQuaternion.copyFrom(q);
    void floorY;
  }

  const eyeTmp = new B.Vector3(-0.5, 1.0, 0.4);
  api.update = update;
  // сменить номер и цвет паруса: в общей акватории номер выдаёт сервер, цвет выбирает хозяин лодки
  const look = { num: opts.num, bow: opts.bow, color: opts.color };
  api.setSail = (o: { num?: string; bow?: string; color?: string | null }) => {
    const next = { num: o.num ?? look.num, bow: o.bow ?? look.bow, color: o.color === undefined ? look.color : o.color || undefined };
    if (next.num === look.num && next.bow === look.bow && next.color === look.color) return;
    Object.assign(look, next);
    for (const [m, port] of [[sail, true], [sailB, false]] as const) { const old = m.material.albedoTexture; m.material.albedoTexture = sailTexture(scene, meta.sail, port, { ...opts, ...look }); tintSail(m.material, look.color); if (old) old.dispose(); }
  };
  api.setNumber = (num: string, bow?: string) => api.setSail({ num, bow });
  api.setSailor = (v: boolean) => { sailorOn = v; };
  api.setHead = (v: boolean) => { firstPerson = !v; };
  // положение глаз матроса в осях лодки и перевод из осей лодки в мир
  api.eyeLocal = (v: any) => (crew && crew.ready ? crew.eye(v) : v.copyFrom(eyeTmp));
  api.toWorld = (v: any, out: any) => B.Vector3.TransformCoordinatesToRef(v, hull.computeWorldMatrix(true), out);
  api.deckY = () => S.mastBase.y;
  api.dbg = { ctx, tip, pivotHull, shape, board, get crew() { return crew; } };      // для проверок: суставы матроса и точки удлинителя в осях лодки
  return api;
}
