// Crown towers: a sculpted, painted keep with its defender on top. Recoils when hit, blackens as it breaks, collapses into rubble.
import * as THREE from 'three'; import { ModelInstance } from './model.js'; import { META, Mover, tipPos } from './units.js'; import { sharedTime } from './stage.js'; import { TEAM } from './look.js';
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), wrap = a => { a = (a + Math.PI) % (Math.PI * 2); return a < 0 ? a + Math.PI : a - Math.PI; }, E = new THREE.Euler(), Q = new THREE.Quaternion();
let ASSETS = {}; export const setTowerAssets = a => { ASSETS = a; };
/** size: world height of the keep. top: standing height as a fraction of it. */
export const KEEP = { guard: { model: 'guard_tower', rider: 'guard', size: 3.9, top: 0.8, wide: 1 }, king: { model: 'king_tower', rider: 'king', size: 4.7, top: 0.74, wide: 1 } };
const KEPT = {}, keep = (k, make) => KEPT[k] ||= make(); // shapes and materials every tower shares, made once
const flagMat = team => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uTime: sharedTime, c: { value: TEAM[team].clone() }, ph: { value: Math.random() * 6 } }, vertexShader: 'uniform float uTime,ph; varying vec2 v; varying float s; void main(){v=uv; vec3 p=position; float a=uv.x; float w=sin(a*6.-uTime*6.5+ph)*.16*a+sin(a*11.-uTime*9.+uv.y*2.+ph)*.05*a; p.z+=w; p.y-=a*a*.12; s=cos(a*6.-uTime*6.5+ph)*a; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}', fragmentShader: 'uniform vec3 c; varying vec2 v; varying float s; void main(){float cut=abs(v.y-.5)*2.; if(v.x>.72+cut*.28)discard; vec3 k=c*(.95+s*.4); float e=min(min(v.y,1.-v.y),min(v.x,.72+cut*.28-v.x)); k=mix(vec3(1.,.72,.22)*(1.+s*.3),k,smoothstep(.05,.075,e)); vec2 q=(v-vec2(.34,.5))*vec2(1.7,1.); float d=max(abs(q.x)*.9+abs(q.y)*.7-.16,0.); k=mix(vec3(1.,.86,.5),k,smoothstep(.0,.02,d)); gl_FragColor=vec4(k,1.);}' });
const poleMat = new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.8, roughness: 0.35 });

let plankT; const planks = () => { if (plankT) return plankT; const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); for (let i = 0; i < 8; i++) { const v = 0.82 + ((i * 37) % 10) / 40; g.fillStyle = `rgb(${150 * v | 0},${100 * v | 0},${62 * v | 0})`; g.fillRect(i * 32, 0, 32, 256); g.fillStyle = 'rgba(40,20,8,.55)'; g.fillRect(i * 32, 0, 3, 256); g.fillStyle = 'rgba(255,220,170,.16)'; g.fillRect(i * 32 + 3, 0, 2, 256); for (let k = 0; k < 5; k++) { g.fillStyle = 'rgba(60,32,14,.18)'; g.fillRect(i * 32 + 6 + (k * 53 + i * 17) % 22, (k * 71 + i * 29) % 256, 1.5, 60); } g.fillStyle = 'rgba(40,20,8,.6)'; g.fillRect(i * 32, (i * 97) % 256, 32, 3); } plankT = new THREE.CanvasTexture(c); plankT.colorSpace = THREE.SRGBColorSpace; plankT.anisotropy = 4; return plankT; };

class Tower {
  constructor(type, team) {
    this.type = type; this.team = team; const K = this.K = KEEP[type], g = this.group = new THREE.Group(); this.king = type === 'king'; this.face = team ? 0 : Math.PI;
    const b = this.body = new ModelInstance(ASSETS[K.model], team), H = ASSETS[K.model].H; this.top = (H.top ?? K.top) * K.size; b.mesh.scale.setScalar(K.size); this.bodyYaw = team ? 0 : Math.PI; b.mesh.rotation.y = K.front ? this.bodyYaw : 0; g.add(b.mesh); this.u = b.u;
    if (H.floor) { const [rad, y, sq] = H.floor, f = new THREE.Mesh(keep(`floor${sq ? 's' : ''}${rad}`, () => sq ? new THREE.PlaneGeometry(rad * 2, rad * 2) : new THREE.CircleGeometry(rad, 40)), keep('planks', () => new THREE.MeshStandardMaterial({ map: planks(), roughness: 0.85 }))); f.rotation.x = -Math.PI / 2; f.position.y = y; f.receiveShadow = true; b.mesh.add(f); }
    const r = this.rider = new ModelInstance(ASSETS[K.rider], team); this.m = META[K.rider]; this.mv = new Mover(r, this.m, Math.random()); r.mesh.scale.setScalar(this.m.size); g.add(r.mesh); r.mesh.position.y = this.top; this.yaw = this.face; r.mesh.rotation.y = this.yaw; this.yawT = this.face; this.aimAge = 9;
    if (ASSETS.rubble) { const q = this.rub = new ModelInstance(ASSETS.rubble, team); q.mesh.scale.setScalar(0.001); q.mesh.visible = false; q.mesh.rotation.y = Math.random() * 6; g.add(q.mesh); }
    this.flags = (H.flags || []).map(([x, y, z, s], i) => { const f = new THREE.Group(), p = new THREE.Mesh(keep('pole', () => new THREE.CylinderGeometry(0.035, 0.045, 1.5, 8)), poleMat), c = new THREE.Mesh(keep('cloth', () => new THREE.PlaneGeometry(1.15, 0.62, 16, 4).translate(0.575, 0, 0)), keep(`flag${team}${i}`, () => flagMat(team))); p.position.y = 0.75; c.position.y = 1.14; p.castShadow = c.castShadow = true; f.add(p, c); f.scale.setScalar(s); f.position.set(x * K.size, y * K.size, z * K.size); g.add(f); return f; });
    this.t = 0; this.flash = 0; this.hp = 1; this.dark = 0; this.sq = 0; this.sv = 0; this.lx = this.lz = this.vx = this.vz = 0; this.awake = !this.king; this.hop = 0; this.hv = 0; this.mood = null; this.moodT = 0; this.col = -1; this.collapsed = false; this.sad = 0;
  }
  aim(a) { this.yawT = a; this.aimAge = 0; }
  hit(s = 0.5) { this.flash = Math.max(this.flash, 0.22 + 0.4 * s); this.sv -= 0.9 + s; const a = this.t * 7.3; this.vx += Math.cos(a) * 0.5 * s; this.vz += Math.sin(a) * 0.5 * s; }
  setHealth(f) { this.hp = f; }
  windup(w) { this.mv.attack(w); }
  fire() { if (this.mv.at < 0) { this.mv.attack(0.1); this.mv.at = 0.1; } this.sv -= this.king ? 1.6 : 0.5; }
  wake() { if (this.awake) return; this.awake = true; this.hv = 5.2; this.mv.gesture('cheer', 1.1); }
  celebrate(sec = 4) { this.mv.gesture('cheer', sec); this.mood = 'joy'; this.moodT = sec; this.aimAge = 9; } sulk(sec = 4) { this.mood = 'sad'; this.moodT = sec; this.aimAge = 9; }
  muzzle(out = new THREE.Vector3()) { this.group.updateMatrixWorld(); return tipPos(this.rider, this.m, out) || out.set(this.group.position.x, this.top + 1, this.group.position.z); }
  collapse() { if (this.collapsed) return; this.collapsed = true; this.col = 0; this.hv = 6.5; this.dirX = (Math.random() - 0.5) * 0.35; this.dirZ = (Math.random() - 0.5) * 0.35; }
  update(dt, time) {
    this.t += dt; this.aimAge += dt; const b = this.body.mesh, r = this.rider.mesh, S = this.K.size;
    for (let h = dt; h > 0; h -= 0.012) { const q = Math.min(h, 0.012); this.sv += (-300 * this.sq - 15 * this.sv) * q; this.sq += this.sv * q; this.vx += (-240 * this.lx - 13 * this.vx) * q; this.lx += this.vx * q; this.vz += (-240 * this.lz - 13 * this.vz) * q; this.lz += this.vz * q; }
    this.sq = clamp(this.sq, -0.09, 0.09); this.flash = Math.max(0, this.flash - dt * 4.5); this.dark += (clamp(1.05 - this.hp * 1.25) - this.dark) * Math.min(1, dt * 3); this.u.uDark.value = this.dark; this.u.uFlash.value.w = Math.min(0.55, this.flash);
    if (this.hv || this.hop > 0) { this.hv -= 17 * dt; this.hop += this.hv * dt; if (this.hop <= 0 && !this.collapsed) { this.hop = 0; this.hv = 0; this.sv -= 1.2; } }
    if (this.moodT > 0) { this.moodT -= dt; if (this.moodT <= 0) this.mood = null; } this.sad += ((this.mood === 'sad' ? 1 : 0) - this.sad) * Math.min(1, dt * 4);
    const want = this.aimAge > 2.5 || !this.awake ? this.face : this.yawT; this.yaw = wrap(this.yaw + wrap(want - this.yaw) * Math.min(1, dt * 9)); this.mv.update(dt, false, 0); if (this.sad > 0.01) { const B = this.rider.B; B.spine && B.spine.rotateX(0.32 * this.sad); B.head && B.head.rotateX((0.4 + Math.sin(this.t * 2) * 0.05) * this.sad); }
    this.rider.u.uFrost.value = this.u.uFrost.value; this.rider.u.uFlash.value.w = this.flash * 0.6;
    if (this.col < 0) { b.scale.set(S * (1 - this.sq * 0.5), S * (1 + this.sq), S * (1 - this.sq * 0.5)); b.rotation.x = this.lx * 0.25; b.rotation.z = this.lz * 0.25; r.position.set(this.lz * -0.25 * this.top, this.top * (1 + this.sq) + this.hop, this.lx * 0.25 * this.top); r.rotation.y = this.yaw; return; }
    // collapse: shudder, sink and tilt into the dust, rubble settles
    const c = this.col += dt, u = clamp((c - 0.16) / 0.72), k = u * u; b.position.set(Math.sin(c * 70) * 0.07 * (1 - u), -S * 1.02 * k, Math.cos(c * 61) * 0.07 * (1 - u)); b.rotation.set(this.dirX * k * 1.3, b.rotation.y, this.dirZ * k * 1.3); b.visible = u < 1; r.position.y = this.top + this.hop - S * 0.2 * k; r.rotation.x = -c * 5; this.rider.u.uDis.value = clamp((c - 0.35) / 0.4) * 1.02; r.visible = c < 0.76; for (const f of this.flags) { f.position.y -= dt * 9 * u; f.rotation.z += dt * 2.5 * u; f.visible = u < 0.9; }
    if (this.rub) { const v = clamp((c - 0.42) / 0.42), q = 1 + 2.2 * (v - 1) ** 3 + 1.2 * (v - 1) ** 2, w = (this.king ? 4.3 : 3.1) * (ASSETS.rubble.H.k || 1); this.rub.mesh.visible = v > 0; this.rub.mesh.scale.set(w, w * Math.max(0.01, q), w); }
  }
  dispose() { this.body.dispose(); this.rider.dispose(); this.rub?.dispose(); this.group.removeFromParent(); }
}
export const createTower = (type, team) => new Tower(type, team);
