// Канат или трубка с постоянным числом вершин: точки меняются каждый кадр без пересоздания сетки.
// Нормали считаются сразу, развёртка идёт вдоль каната: плетение из карты нормалей не плывёт.
import * as B from './babylon.js';

export interface P3 { x: number; y: number; z: number }
const TILE = 18;                               // повторов узора на метр длины

export class Rope {
  readonly mesh: any;
  readonly pts: B.Vector3[] = [];
  private pos: Float32Array; private nrm: Float32Array; private uv: Float32Array;
  private n: number; private cs: number[] = []; private sn: number[] = [];
  private T = new B.Vector3(); private N = new B.Vector3(); private Bn = new B.Vector3();

  /** nCtrl опорных точек, seg отрезков на пролёт, sides граней по кругу */
  constructor(scene: any, name: string, private nCtrl: number, private seg: number, private sides: number, mat: any, parent: any) {
    const n = this.n = (nCtrl - 1) * seg + 1, w = sides + 1;
    for (let i = 0; i < n; i++) this.pts.push(new B.Vector3());
    this.pos = new Float32Array(n * w * 3); this.nrm = new Float32Array(n * w * 3); this.uv = new Float32Array(n * w * 2);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const a = i * w + j, b = a + 1, c = a + w, d = c + 1; idx.push(a, b, c, b, d, c); }
    for (let j = 0; j <= sides; j++) { const a = j / sides * Math.PI * 2; this.cs.push(Math.cos(a)); this.sn.push(Math.sin(a)); }
    const m = this.mesh = new B.Mesh(name, scene), vd = new B.VertexData();
    vd.positions = this.pos; vd.normals = this.nrm; vd.uvs = this.uv; vd.indices = idx; vd.applyToMesh(m, true);
    m.material = mat; m.parent = parent; m.isPickable = false; m.alwaysSelectAsActiveMesh = true;
  }

  /** ctrl — опорные точки, sags — стрела провиса каждого пролёта в метрах (вниз по y), radius — число или функция от номера кольца */
  set(ctrl: P3[], sags: number[] | null, radius: number | ((i: number) => number)): void {
    const { pts, seg, nCtrl } = this;
    for (let s = 0; s < nCtrl - 1; s++) {
      const a = ctrl[s], b = ctrl[s + 1], sag = sags ? sags[s] || 0 : 0;
      for (let k = 0; k < seg; k++) { const t = k / seg; pts[s * seg + k].set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t); }
    }
    const e = ctrl[nCtrl - 1]; pts[this.n - 1].set(e.x, e.y, e.z);
    this.upload(radius);
  }

  /** точки уже записаны в pts */
  upload(radius: number | ((i: number) => number)): void {
    const { pts, n, sides, pos, nrm, uv, T, N, Bn, cs, sn } = this, w = sides + 1;
    let len = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      T.copyFrom(b).subtractInPlace(a); if (T.lengthSquared() < 1e-12) T.set(1, 0, 0); T.normalize();
      if (i === 0) { N.set(0, 1, 0); if (Math.abs(T.y) > 0.9) N.set(1, 0, 0); }
      const d = B.Vector3.Dot(N, T); N.set(N.x - T.x * d, N.y - T.y * d, N.z - T.z * d);        // нормаль переносится с прошлого кольца: трубка не закручивается
      if (N.lengthSquared() < 1e-10) N.set(T.y, -T.x, 0); N.normalize();
      B.Vector3.CrossToRef(T, N, Bn);
      if (i) len += B.Vector3.Distance(pts[i], pts[i - 1]);
      const r = typeof radius === 'function' ? radius(i) : radius, p = pts[i];
      for (let j = 0, o = i * w * 3, q = i * w * 2; j <= sides; j++, o += 3, q += 2) {
        const nx = N.x * cs[j] + Bn.x * sn[j], ny = N.y * cs[j] + Bn.y * sn[j], nz = N.z * cs[j] + Bn.z * sn[j];
        nrm[o] = nx; nrm[o + 1] = ny; nrm[o + 2] = nz; pos[o] = p.x + nx * r; pos[o + 1] = p.y + ny * r; pos[o + 2] = p.z + nz * r;
        uv[q] = j / sides; uv[q + 1] = len * TILE;
      }
    }
    this.mesh.updateVerticesData(B.VertexBuffer.PositionKind, pos, false, false);
    this.mesh.updateVerticesData(B.VertexBuffer.NormalKind, nrm, false, false);
    this.mesh.updateVerticesData(B.VertexBuffer.UVKind, uv, false, false);
  }
}
