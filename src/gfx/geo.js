// Sculpting toolkit: parts are added to a Model, merged into one geometry with vertex colours,
// per-vertex roughness/metal/glow, rigid or blended bone weights, and baked ambient occlusion.
import * as THREE from 'three';

export const TEAM = [
  { main: '#2f86ff', dark: '#1553c4', light: '#7cc0ff', glow: '#58b4ff' },
  { main: '#ff4438', dark: '#b81c26', light: '#ff9a86', glow: '#ff7a58' },
];
// Material spec: m(colour, rough, metal, glow). Colour 'T' 'Td' 'Tl' 'Tg' resolve to the team palette.
export const m = (c, rough = 0.75, metal = 0, glow = 0) => ({ c, rough, metal, glow });
export const M = {
  team: m('T', 0.7), teamD: m('Td', 0.75), teamL: m('Tl', 0.65), teamGlow: m('Tg', 0.4, 0, 2.2),
  steel: m('#c3d0e2', 0.3, 0.72), steelD: m('#7f8da6', 0.4, 0.7), iron: m('#4c5468', 0.42, 0.65), gold: m('#ffc02e', 0.28, 0.75), brass: m('#e09a3a', 0.32, 0.75),
  leather: m('#8f5631', 0.75), leatherD: m('#5c3520', 0.8), wood: m('#a9713f', 0.85), woodD: m('#74492a', 0.88), woodL: m('#d19a5c', 0.85),
  skin: m('#ffc39a', 0.6), skinD: m('#e89a6c', 0.62), white: m('#ffffff', 0.35), black: m('#1c1a28', 0.35), bone: m('#fbf1da', 0.6), cloth: m('#f3e6cf', 0.85),
  stone: m('#a9aebd', 0.9), stoneD: m('#7c8296', 0.92), stoneL: m('#cfd3dc', 0.88), moss: m('#6fbf3f', 0.95), leaf: m('#58b83a', 0.9),
};
const lin = h => new THREE.Color(h); // THREE converts sRGB hex to linear working space
const pal = (c, t) => lin(c === 'T' ? TEAM[t].main : c === 'Td' ? TEAM[t].dark : c === 'Tl' ? TEAM[t].light : c === 'Tg' ? TEAM[t].glow : c);

let K = 1; /** Global tessellation multiplier for the primitives below. */
export const setDetail = k => { K = k; };
const sg = (s, lo = 5) => K === 1 ? s : Math.max(Math.min(s, lo), Math.round(s * K));
// ---------- primitives (all return non-indexed-safe BufferGeometry, centred on the origin unless noted) ----------
export const sphere = (rx, ry = rx, rz = rx, s = 16) => new THREE.SphereGeometry(1, sg(s, 7), Math.max(5, Math.round(sg(s, 7) * 0.7))).scale(rx, ry, rz);
export const cone = (r, h, s = 14, r2 = 0) => new THREE.CylinderGeometry(r2, r, h, sg(s), 1);
export const cyl = (rt, rb, h, s = 18, bevel = 0.04) => { // bevelled cylinder
  const b = Math.min(bevel, h * 0.4, rt * 0.6 || 1, rb * 0.6 || 1);
  return lathe([[0, -h / 2], [rb - b, -h / 2], [rb - b * 0.3, -h / 2 + b * 0.3], [rb, -h / 2 + b], [rt, h / 2 - b], [rt - b * 0.3, h / 2 - b * 0.3], [rt - b, h / 2], [0, h / 2]], s);
};
export const lathe = (pts, s = 20) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(p[0], 0), p[1])), sg(s, 8));
export const torus = (R, r, s = 24, t = 8, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, sg(t), sg(s, 9), arc);
/** Rounded box. */
export function rbox(w, h, d, r = 0.05, seg = 2) {
  if (K < 1 && Math.max(w, h, d) < 0.3) seg = 1;
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4); const n = seg * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, n, n, n), p = g.attributes.position, N = g.attributes.normal;
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r, v = new THREE.Vector3(), c = new THREE.Vector3();
  const map = (u, half) => { const k = Math.round((u + 0.5) * n), s = k <= seg ? -1 : 1, a = k <= seg ? 1 - k / seg : (k - seg - 1) / seg; return [s * half, s * a]; };
  for (let i = 0; i < p.count; i++) { const X = map(p.getX(i), hx), Y = map(p.getY(i), hy), Z = map(p.getZ(i), hz); v.set(X[1], Y[1], Z[1]); v.set(Math.tan(X[1] * 0.7854), Math.tan(Y[1] * 0.7854), Math.tan(Z[1] * 0.7854)).normalize(); c.set(X[0], Y[0], Z[0]).addScaledVector(v, r); p.setXYZ(i, c.x, c.y, c.z); N.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
/** Capsule standing on y, total length len + 2r. */
export const capsule = (r, len, s = 12) => new THREE.CapsuleGeometry(r, len, K < 1 ? 3 : 5, sg(s, 6));
/** Tube through points with per-point radius. pts: [[x,y,z,r],...] */
export function tube(pts, seg = 14, rs = 8, smooth = true) {
  seg = sg(seg, 6); rs = sg(rs);
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])), false, 'catmullrom', smooth ? 0.5 : 0.01);
  const fr = curve.computeFrenetFrames(seg), pos = [], idx = [], P = new THREE.Vector3(), n = pts.length - 1;
  for (let i = 0; i <= seg; i++) { const t = i / seg; curve.getPoint(t, P); const f = t * n, k = Math.min(n - 1, Math.floor(f)), r = pts[k][3] + (pts[k + 1][3] - pts[k][3]) * (f - k); for (let j = 0; j < rs; j++) { const a = j / rs * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r, N = fr.normals[i], B = fr.binormals[i]; pos.push(P.x + N.x * c + B.x * s, P.y + N.y * c + B.y * s, P.z + N.z * c + B.z * s); } }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rs; j++) { const a = i * rs + j, b = i * rs + (j + 1) % rs; idx.push(a, b, a + rs, b, b + rs, a + rs); }
  for (const [e, flip] of [[0, true], [seg, false]]) { curve.getPoint(e / seg, P); const c = pos.length / 3; pos.push(P.x, P.y, P.z); for (let j = 0; j < rs; j++) { const a = e * rs + j, b = e * rs + (j + 1) % rs; flip ? idx.push(c, b, a) : idx.push(c, a, b); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Extruded 2D outline with bevel; pts in the XY plane, centred in depth. */
export function extrude(pts, depth = 0.1, bevel = 0.02, curve = 4) {
  const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))); const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: curve, steps: 1 }); g.translate(0, 0, -depth / 2); return g;
}
/** Chunky faceted rock. */
export function rock(rx, ry, rz, seed = 1, amt = 0.16, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position; const h = (x, y, z) => { const v = Math.sin(x * 12.98 + y * 78.23 + z * 37.72 + seed * 9.17) * 43758.5; return v - Math.floor(v); };
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 - amt + 2 * amt * h(+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)); p.setXYZ(i, x * k * rx, y * k * ry, z * k * rz); }
  g.computeVertexNormals(); return g; // non-indexed icosahedron: gives flat facets
}
/** Deform any geometry in place: f(v: Vector3) mutates. Recomputes normals. */
export function deform(g, f) { const p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); f(v); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; }
/** Place a geometry: position, euler rotation, scale. */
export function at(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz))); return g; }

export class Model {
  constructor() { this.bones = []; this.bi = {}; this.parts = []; this.bone('root', null, 0, 0, 0); }
  /** Bone position is given in model space (bind pose has no rotations). */
  bone(name, parent, x, y, z) { this.bi[name] = this.bones.length; this.bones.push({ name, parent: parent == null ? -1 : this.bi[parent], x, y, z }); return this; }
  /** Add geometry positioned relative to a bone. grad: [bottom, top] brightness. */
  add(bone, g, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, grad = null) {
    if (x || y || z || rx || ry || rz || s !== 1) at(g, x, y, z, rx, ry, rz, s);
    const b = this.bones[this.bi[bone]]; if (!b) throw new Error('no bone ' + bone); g.translate(b.x, b.y, b.z); this.parts.push({ g, mat, a: this.bi[bone], b: 0, w: null, grad }); return this;
  }
  /** Mirror helper: calls f(+1,'L') and f(-1,'R'). */
  pair(f) { f(1, 'L'); f(-1, 'R'); return this; }
  /** Smooth-skinned limb running from bone A through bone B to end point (model space offset from B). r: [start, joint, end] */
  limb(a, b, end, r, mat, rs = 10) {
    const A = this.bones[this.bi[a]], B = this.bones[this.bi[b]]; const P = [[A.x, A.y, A.z, r[0]], [(A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2, (r[0] + r[1]) / 2], [B.x, B.y, B.z, r[1]], [B.x + end[0] / 2, B.y + end[1] / 2, B.z + end[2] / 2, (r[1] + r[2]) / 2], [B.x + end[0], B.y + end[1], B.z + end[2], r[2]]];
    const g = tube(P, 12, rs), ax = new THREE.Vector3(B.x - A.x, B.y - A.y, B.z - A.z).add(new THREE.Vector3(...end)).normalize(), span = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z) * 0.45, v = new THREE.Vector3();
    const w = []; const p = g.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).sub(new THREE.Vector3(B.x, B.y, B.z)); w.push(THREE.MathUtils.smoothstep(v.dot(ax), -span, span)); }
    this.parts.push({ g, mat, a: this.bi[a], b: this.bi[b], w, grad: null }); this.add(a, sphere(r[0], r[0], r[0], 12), mat); this.parts.push({ g: at(sphere(r[2], r[2], r[2], 12), P[4][0], P[4][1], P[4][2]), mat, a: this.bi[b], b: 0, w: null, grad: null }); return this;
  }
  /** Merge. Returns {geos:[blue,red], bones}. ao: 0 disables baking. */
  build({ ao = 1, grad = [0.86, 1.05], ground = true, aoDist = 0.9 } = {}) {
    let nv = 0, ni = 0; for (const p of this.parts) { if (!p.g.attributes.normal) p.g.computeVertexNormals(); nv += p.g.attributes.position.count; ni += p.g.index ? p.g.index.count : p.g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), pbr = new Float32Array(nv * 3), si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), cols = [new Float32Array(nv * 3), new Float32Array(nv * 3)]; let o = 0, q = 0;
    for (const p of this.parts) {
      const P = p.g.attributes.position, N = p.g.attributes.normal, n = P.count, c0 = pal(p.mat.c, 0), c1 = pal(p.mat.c, 1); p.g.computeBoundingBox(); const y0 = p.g.boundingBox.min.y, yh = Math.max(1e-3, p.g.boundingBox.max.y - y0), gr = p.grad || grad;
      for (let i = 0; i < n; i++) {
        const k = o + i; pos[k * 3] = P.getX(i); pos[k * 3 + 1] = P.getY(i); pos[k * 3 + 2] = P.getZ(i); nor[k * 3] = N.getX(i); nor[k * 3 + 1] = N.getY(i); nor[k * 3 + 2] = N.getZ(i);
        const b = gr[0] + (gr[1] - gr[0]) * (P.getY(i) - y0) / yh; for (const [c, C] of [[c0, cols[0]], [c1, cols[1]]]) { C[k * 3] = c.r * b; C[k * 3 + 1] = c.g * b; C[k * 3 + 2] = c.b * b; }
        pbr[k * 3] = p.mat.rough; pbr[k * 3 + 1] = p.mat.metal; pbr[k * 3 + 2] = p.mat.glow; const w = p.w ? p.w[i] : 0; si[k * 4] = p.a; si[k * 4 + 1] = p.b; sw[k * 4] = 1 - w; sw[k * 4 + 1] = w;
      }
      if (p.g.index) for (let i = 0; i < p.g.index.count; i++) idx[q++] = p.g.index.getX(i) + o; else for (let i = 0; i < n; i++) idx[q++] = o + i; o += n; p.g.dispose();
    }
    if (ao) bakeAO(pos, nor, idx, cols, pbr, ao, ground, aoDist);
    const base = { position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nor, 3), aPbr: new THREE.BufferAttribute(pbr, 3), skinIndex: new THREE.BufferAttribute(si, 4), skinWeight: new THREE.BufferAttribute(sw, 4) }, ix = new THREE.BufferAttribute(idx, 1);
    const geos = cols.map(c => { const g = new THREE.BufferGeometry(); for (const k in base) g.setAttribute(k, base[k]); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setIndex(ix); g.computeBoundingSphere(); g.computeBoundingBox(); return g; }); this.parts = null; return { geos, bones: this.bones, bi: this.bi, tris: ni / 3 };
  }
}

function bakeAO(pos, nor, idx, cols, pbr, strength, ground, maxD) {
  const nt = idx.length / 3, stepT = Math.max(1, Math.floor(nt / 900)), S = []; // surfels
  for (let t = 0; t < nt; t += stepT) { const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3; const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2]; const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz); if (l < 1e-6) continue; S.push((pos[a] + pos[b] + pos[c]) / 3, (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3, nx / l, ny / l, nz / l, l * 0.5 * stepT); }
  const n = pos.length / 3, m2 = maxD * maxD, F = new Float32Array(S);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2]; let occ = 0;
    for (let s = 0; s < F.length; s += 7) { const dx = F[s] - x, dy = F[s + 1] - y, dz = F[s + 2] - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > m2 || d2 < 4e-4) continue; const id = 1 / Math.sqrt(d2), cr = (nx * dx + ny * dy + nz * dz) * id; if (cr <= 0.05) continue; const ce = Math.abs(F[s + 3] * dx + F[s + 4] * dy + F[s + 5] * dz) * id; const ar = Math.min(F[s + 6], 0.06); occ += ar * cr * (0.25 + 0.75 * ce) / (3.14 * d2 + ar) * (1 - d2 / m2); }
    if (ground) occ += Math.max(0, -ny) * 0.35 * Math.max(0, 1 - y / 1.2) + 0.12 * Math.max(0, 1 - y / 0.5);
    let a = Math.exp(-occ * 1.5 * strength); if (pbr[i * 3 + 2] > 0.5) a = 1; // glowing parts stay bright
    const r = 0.34 + 0.66 * a, g = 0.3 + 0.7 * a, b = 0.42 + 0.58 * a; for (const C of cols) { C[i * 3] *= r; C[i * 3 + 1] *= g; C[i * 3 + 2] *= b; }
  }
}
