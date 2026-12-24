// Models made by the art pipeline: one binary with mesh, skeleton and motion clips, plus colour / normal / surface textures beside it.
import * as THREE from 'three'; import { modelMaterial } from './look.js'; import { unzlibSync } from 'three/examples/jsm/libs/fflate.module.js';
const ATT = { position: [Float32Array, 3, false], normal: [Int8Array, 4, true], uv: [Float32Array, 2, false], skinIndex: [Uint8Array, 4, false], skinWeight: [Uint8Array, 4, true] };
/** Decode an image without touching its alpha or colour profile. */
export async function texture(blob, { srgb = false, aniso = 8, repeat = false, mip = true } = {}) {
  const bm = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), t = new THREE.Texture(bm); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.anisotropy = aniso; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
const unpack = ({ z }) => { const s = atob(z), a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); const o = unzlibSync(a); return o.byteOffset || o.buffer.byteLength !== o.length ? o.slice().buffer : o.buffer; };
export async function loadModel(name, get) {
  const [buf, c, n, m] = await Promise.all([get(`${name}.json`, 'json').then(unpack), ...['c', 'n', 'm'].map(k => get(`${name}_${k}.webp`, 'blob').then(b => texture(b, { srgb: k === 'c' })))]);
  const hl = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), at = (T, [o, l]) => new T(buf, 4 + hl + o, l / T.BYTES_PER_ELEMENT), g = new THREE.BufferGeometry();
  for (const k in ATT) if (H.buf[k]) { const [T, s, nn] = ATT[k]; g.setAttribute(k, new THREE.BufferAttribute(at(T, H.buf[k]), s, nn)); }
  g.setIndex(new THREE.BufferAttribute(at(Uint16Array, H.buf.index), 1)); g.computeBoundingSphere(); g.boundingSphere.radius *= 1.6;
  const clips = {}; for (const k in H.clips) { const q = H.clips[k]; clips[k] = { ...q, q: at(Int16Array, q.q), h: at(Float32Array, q.h) }; }
  return { name, H, geometry: g, tex: { color: c, normal: n, orm: m }, bones: H.bones, clips, h: H.h };
}
const nq = new THREE.Quaternion();
/** One animated character. pose() mixes any number of clips: [clip, seconds, weight]. */
export class ModelInstance {
  constructor(A, team) {
    this.A = A; const n = A.bones.length, list = this.bones = A.bones.map(b => { const o = new THREE.Bone(); o.name = b.n; return o; }); this.rest = []; const inv = []; this.B = {};
    A.bones.forEach((b, i) => { const p = b.p < 0 ? [0, 0, 0] : A.bones[b.p].pos, v = new THREE.Vector3(b.pos[0] - p[0], b.pos[1] - p[1], b.pos[2] - p[2]); this.rest.push(v); list[i].position.copy(v); if (b.p >= 0) list[b.p].add(list[i]); inv.push(new THREE.Matrix4().makeTranslation(-b.pos[0], -b.pos[1], -b.pos[2])); this.B[b.n] = list[i]; });
    this.mat = modelMaterial(A.tex, team, A.H); this.u = this.mat.userData.u; const m = this.mesh = new THREE.SkinnedMesh(A.geometry, this.mat); list.forEach((b, i) => A.bones[i].p < 0 && m.add(b)); m.bind(new THREE.Skeleton(list, inv), new THREE.Matrix4()); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.q = new Float32Array(n * 4); this.hip = [0, 0, 0]; this.team = team;
  }
  reset() { for (let i = 0; i < this.bones.length; i++) { const b = this.bones[i]; b.position.copy(this.rest[i]); b.quaternion.set(0, 0, 0, 1); b.scale.set(1, 1, 1); } }
  pose(mix) {
    const { q, hip, bones, A } = this, n = bones.length; q.fill(0); hip[0] = hip[1] = hip[2] = 0; let W = 0; for (const m of mix) W += m[2]; if (!(W > 0)) return;
    for (const [name, sec, w0] of mix) {
      const c = A.clips[name]; if (!c || w0 <= 0) continue; const w = w0 / W, F = c.n, t = Math.max(0, sec) * c.fps, u = c.loop ? t % (F - 1) : Math.min(t, F - 1), i = Math.min(Math.floor(u), F - 1), j = Math.min(i + 1, F - 1), k = u - i, Q = c.q, a = i * n * 4, b = j * n * 4, H = c.h;
      for (let x = 0; x < n * 4; x += 4) {
        const x0 = Q[a + x], y0 = Q[a + x + 1], z0 = Q[a + x + 2], w0_ = Q[a + x + 3]; let s = 1; if (x0 * Q[b + x] + y0 * Q[b + x + 1] + z0 * Q[b + x + 2] + w0_ * Q[b + x + 3] < 0) s = -1;
        const X = x0 + (Q[b + x] * s - x0) * k, Y = y0 + (Q[b + x + 1] * s - y0) * k, Z = z0 + (Q[b + x + 2] * s - z0) * k, S = w0_ + (Q[b + x + 3] * s - w0_) * k, g = (X * q[x] + Y * q[x + 1] + Z * q[x + 2] + S * q[x + 3] < 0 ? -w : w) / 32767; q[x] += X * g; q[x + 1] += Y * g; q[x + 2] += Z * g; q[x + 3] += S * g;
      }
      for (let x = 0; x < 3; x++) hip[x] += (H[i * 3 + x] + (H[j * 3 + x] - H[i * 3 + x]) * k) * w;
    }
    for (let i = 0; i < n; i++) { const b = bones[i], x = i * 4; nq.set(q[x], q[x + 1], q[x + 2], q[x + 3]).normalize(); b.quaternion.copy(nq); b.position.copy(this.rest[i]); } const r = bones[0]; r.position.x += hip[0]; r.position.y += hip[1]; r.position.z += hip[2];
  }
  dispose() { this.mesh.skeleton.dispose(); this.mat.dispose(); }
}
