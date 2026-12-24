// On-screen units: pooled animated instances driven by the simulation, plus instanced health bars and ground rings.
import * as THREE from 'three'; import { UNITS } from '../sim/data.js'; import { TICK } from '../sim/sim.js'; import { groundY } from './ground.js'; import { ModelInstance } from './model.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const wrap = a => { a = (a + Math.PI) % (Math.PI * 2); return a < 0 ? a + Math.PI : a - Math.PI; };
/** size: world height. stride: tiles per run cycle. tip: where shots leave [held item, or bone + offset]. rec: how fast the swing recovers. */
export const META = {
  knight: { size: 2.55, stride: 2.1, dust: 1, rec: 1.25 }, archer: { size: 2.3, stride: 2.0, dust: 0.6, tip: 'bow', rec: 1.2 }, golem: { size: 3.7, stride: 2.5, dust: 2.4, rec: 1.1 }, rhino: { size: 2.5, stride: 3.4, dust: 1.7, rec: 1.2 }, drake: { size: 2.5, stride: 3, fly: 1.5, tip: 'mouth', rec: 1.2 },
  imp: { size: 1.8, stride: 1.9, dust: 0.4, rec: 1.5 }, bone: { size: 1.85, stride: 1.8, dust: 0.3, rec: 1.5 }, storm: { size: 2.6, stride: 1.9, tip: 'staff', rec: 1.1 }, gunner: { size: 2.3, stride: 1.9, dust: 0.7, tip: 'boomstick', rec: 1.2 }, cog: { size: 2.75, stride: 2.0, dust: 1.6, rec: 1.1 },
  bat: { size: 1.5, stride: 2, fly: 1.75, tip: 'mouth', rec: 1.4 }, whirl: { size: 2.75, stride: 2.1, dust: 1, rec: 1.25 }, cannon: { size: 2.35, stride: 1, turret: true, tip: 'barrel', rec: 1 }, king: { size: 2.7, stride: 1, tip: 'handcannon' }, guard: { size: 2.1, stride: 1, tip: 'crossbow' },
};

export class UnitFactory {
  constructor(scene) { this.scene = scene; this.assets = {}; this.pool = {}; }
  add(name, asset) { this.assets[name] = asset; }
  get(type, team) { const k = type + team, p = this.pool[k] || (this.pool[k] = []); const u = p.pop() || new ModelInstance(this.assets[type], team); u.k = k; u.mesh.visible = true; u.mesh.castShadow = true; const q = u.u; q.uFlash.value.set(1, 1, 1, 0); q.uFrost.value = q.uGhost.value = q.uDis.value = q.uDark.value = 0; u.mesh.scale.setScalar(1); u.mesh.rotation.set(0, 0, 0); this.scene.add(u.mesh); return u; }
  put(u) { this.scene.remove(u.mesh); this.pool[u.k].push(u); }
  /** Build instances ahead of time so the first deploy never hitches. */
  warm(type, team, n) { const a = []; for (let i = 0; i < n; i++) a.push(this.get(type, team)); for (const u of a) this.put(u); }
}

/** Chooses and mixes motion clips. Times are seconds; the strike lands exactly when the rules say so. */
export class Mover {
  constructor(u, meta, sd = 0) { this.u = u; this.m = meta; this.c = u.A.clips; this.t = sd * 7; this.run = sd; this.wk = 0; this.at = -1; this.wind = 0.4; this.n = sd > 0.5 ? 1 : 0; this.list = Object.keys(this.c).filter(k => k.startsWith('atk')); this.cur = this.list[0]; this.aw = 0; this.dead = 0; this.mood = null; this.mt = 0; this.mw = 0; this.mix = []; }
  attack(wind) { this.at = 0; this.wind = Math.max(0.1, wind); this.cur = this.list[this.n++ % this.list.length]; }
  /** Loop a gesture such as 'cheer' for a while. */
  gesture(name, sec) { if (this.c[name]) { this.mood = name; this.mt = sec; this.gt = 0; } }
  len(k) { const c = this.c[k]; return (c.n - 1) / c.fps; }
  update(dt, moving, dist) {
    const { c, mix, m } = this; this.t += dt; this.wk += ((moving ? 1 : 0) - this.wk) * Math.min(1, dt * 10); mix.length = 0;
    if (c.run) this.run = (this.run + dist / m.stride) % 1;
    let a = 0, at = 0; const k = this.cur, K = c[k];
    if (this.at >= 0 && K) { this.at += dt; const hit = K.hit ?? this.len(k) * 0.5, L = this.len(k), rec = m.rec || 1.2; if (this.at < this.wind) { const u = this.at / this.wind; at = hit * Math.pow(u, 0.9); a = Math.min(1, this.at / Math.min(0.09, this.wind * 0.45)); } else { at = hit + (this.at - this.wind) * rec; const left = (L - at) / rec; a = clamp(left / 0.2); if (moving) a = Math.min(a, clamp(1 - (this.at - this.wind) / 0.22)); if (a <= 0) this.at = -1; } }
    this.aw = a; if (this.mood) { this.mt -= dt; this.gt += dt; this.mw += ((this.mt > 0 ? 1 : 0) - this.mw) * Math.min(1, dt * 8); if (this.mt <= 0 && this.mw < 0.02) this.mood = null; } else this.mw = 0;
    const b = (1 - a) * (1 - this.mw); if (b > 0) { if (c.run && this.wk > 0.01) mix.push(['run', this.run * this.len('run'), b * this.wk]); if (!c.run || this.wk < 0.99) mix.push(['idle', this.t, b * (c.run ? 1 - this.wk : 1)]); }
    if (a > 0) mix.push([k, at, a]); if (this.mood && this.mw > 0) mix.push([this.mood, this.gt, this.mw * (1 - a)]);
    if (this.dead > 0 && c.die) { mix.length = 0; mix.push(['die', this.dead, 1]); }
    this.u.pose(mix);
  }
}

const tv = new THREE.Vector3();
/** World position of a named tip on a model (gun muzzle, staff crystal, mouth...). */
export function tipPos(u, meta, out) { const t = u.A.H.tips?.[meta.tip]; if (!t) return null; const b = u.B[t[0]]; if (!b) return null; b.updateWorldMatrix(true, false); return out.set(t[1][0], t[1][1], t[1][2]).applyMatrix4(b.matrixWorld); }

export class UnitView {
  constructor(factory, e) {
    this.f = factory; this.e = e; this.type = e.type; this.team = e.team; this.meta = { ...META[e.type], h: META[e.type].size }; this.st = UNITS[e.type]; this.u = factory.get(e.type, e.team); const sd = (e.id * 0.618) % 1; this.mv = new Mover(this.u, this.meta, sd); this.scale = 1; this.size = this.meta.size * (e.type === 'bone' || e.type === 'imp' ? 0.94 + sd * 0.12 : 1);
    this.px = this.x = e.x; this.pz = this.z = e.z; this.y = 0; this.yaw = e.dir; this.drop = -1; this.sq = 0; this.sv = 0; this.flash = 0; this.frost = 0; this.hurtAt = -9; this.lagHp = 1; this.dead = 0; this.air = 0; this.kx = 0; this.kz = 0; this.fly = this.meta.fly || 0; this.jy = 0; this.lean = 0; this.pitch = 0; this.kick = 0; this.u.mesh.visible = false; this.shown = false; this.sd = sd;
  }
  tick() { this.px = this.e.x; this.pz = this.e.z; } // before each sim step
  startDrop() { this.drop = 0; this.shown = true; this.u.mesh.visible = true; }
  attack(wind) { this.mv.attack(wind); }
  hurt(k = 1) { this.flash = Math.max(this.flash, 0.5 * k); this.sv -= 1.7 * k; this.hurtAt = 0; this.kick = Math.max(this.kick, 0.16 * k); }
  jolt(v) { this.sv += v * 0.7; }
  bonePos(name, out, fwd = 0.6, h = 1) { return tipPos(this.u, this.meta, out) || out.set(this.x + Math.sin(this.yaw) * fwd, this.y + h, this.z + Math.cos(this.yaw) * fwd); }
  update(dt, alpha, hooks) {
    const e = this.e, m = this.u.mesh, frozen = e.freeze > 0 && !this.dead; this.hurtAt += dt; if (!this.shown) return; this.frost += ((frozen ? 1 : 0) - this.frost) * Math.min(1, dt * (frozen ? 14 : 7)); const adt = frozen ? 0 : dt;
    const nx = lerp(this.px, e.x, alpha), nz = lerp(this.pz, e.z, alpha), moved = Math.min(Math.hypot(nx - this.x, nz - this.z), 0.5); this.x = nx; this.z = nz; const walking = e.moving && !frozen && this.st.speed > 0, ph0 = this.mv.run;
    // facing
    const turret = this.meta.turret, da = wrap(e.dir - this.yaw), dy = da * Math.min(1, dt * (this.mv.at >= 0 ? 16 : 10)) * (frozen ? 0 : 1); this.yaw = wrap(this.yaw + dy); this.lean += ((dt > 0 ? clamp(dy / dt * 0.05, -0.22, 0.22) : 0) - this.lean) * Math.min(1, dt * 8);
    if (this.dead > 0) this.mv.dead = this.dead; this.mv.update(adt, walking, frozen ? 0 : moved); if (this.meta.dust && this.mv.wk > 0.5 && this.air <= 0 && Math.floor(ph0 * 2) !== Math.floor(this.mv.run * 2)) hooks.step?.(this);
    if (turret && this.u.B.top) this.u.B.top.rotation.y = this.yaw; if (e.jump > 0) { this.air = 1; const u = 1 - (e.jump - alpha * TICK) / 0.62; this.jy = Math.sin(clamp(u) * Math.PI) * 1.75; this.pitch += ((0.5 - u) * 0.7 - this.pitch) * Math.min(1, dt * 12); } else { this.air = 0; this.jy = 0; this.pitch += -this.pitch * Math.min(1, dt * 10); }
    // drop from the sky
    let y = groundY(this.x, this.z) + this.fly + this.jy, sy = 1; const D = 0.24; if (this.fly) y += Math.sin(this.mv.t * 2.1 + this.sd * 6) * 0.09;
    if (this.drop >= 0) { this.drop += dt; const u = this.drop / D; if (u < 1) { y += (1 - u * u) * 7; sy = 1.2; } else { if (this.drop - dt < D) { this.sq = -0.26; this.sv = 0; hooks.land?.(this); } if (u > 3) this.drop = -1; } }
    // squash spring
    if (!frozen) { const k = 260, c = 16, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n; for (let i = 0; i < n; i++) { this.sv += (-k * this.sq - c * this.sv) * h; this.sq += this.sv * h; } this.sq = clamp(this.sq, -0.35, 0.25); }
    this.flash = Math.max(0, this.flash - dt * 5.5); this.kick = Math.max(0, this.kick - dt * 1.6); const uu = this.u.u; let sc = this.size;
    if (this.dead > 0) { this.dead += dt; const u = this.dead / 0.62; this.kx *= 1 - Math.min(1, dt * 4); this.kz *= 1 - Math.min(1, dt * 4); this.x += this.kx * dt; this.z += this.kz * dt; if (this.fly) y -= Math.min(this.fly, 6 * this.dead * this.dead); uu.uDis.value = clamp((u - 0.3) / 0.7) * 1.02; this.flash = Math.max(0, 0.8 - u * 2.4); if (u >= 1) return false; }
    this.y = y; const q = this.sq; m.position.set(this.x, y, this.z); m.rotation.set(this.pitch - this.kick, turret ? 0 : this.yaw, this.lean, 'YXZ'); m.scale.set(sc * (1 - q * 0.5) * (2 - sy), sc * (1 + q) * sy, sc * (1 - q * 0.5) * (2 - sy)); uu.uFlash.value.w = Math.min(0.85, this.flash); uu.uFrost.value = this.frost;
    const hp = clamp(e.hp / e.maxHp); this.lagHp += (hp - this.lagHp) * Math.min(1, dt * (this.hurtAt > 0.25 ? 6 : 1)); return true;
  }
  die(kx = 0, kz = 0) { this.dead = 0.0001; this.kx = kx; this.kz = kz; }
  dispose() { this.f.put(this.u); }
}

/** Translucent preview while the player is aiming a card. */
export class Ghost {
  constructor(f, unit, team, form) { this.f = f; this.meta = META[unit]; this.list = form.map((o, i) => { const u = f.get(unit, team); return { o, u, mv: new Mover(u, this.meta, i * 0.37 % 1) }; }); for (const g of this.list) { g.u.u.uGhost.value = 1; g.u.mesh.castShadow = false; } this.team = team; }
  update(dt, x, z, ok) { for (const g of this.list) { const gx = x + g.o[0], gz = z + g.o[1] * (this.team ? -1 : 1), u = g.u; g.mv.update(dt, false, 0); u.mesh.position.set(gx, groundY(gx, gz) + (this.meta.fly || 0) + 0.12 + Math.sin(g.mv.t * 4) * 0.05, gz); u.mesh.scale.setScalar(this.meta.size); u.mesh.rotation.y = this.meta.turret ? 0 : this.team ? 0 : Math.PI; u.u.uFlash.value.set(1, ok ? 1 : 0.1, ok ? 1 : 0.1, ok ? 0.1 : 0.55); } }
  dispose() { for (const g of this.list) this.f.put(g.u); }
}

// ---------- instanced overlays ----------
const quadGeo = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
export class Overlays {
  constructor(scene, max = 120) {
    this.max = max; const g = quadGeo(), iA = this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), iB = this.b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); iA.usage = iB.usage = THREE.DynamicDrawUsage; g.setAttribute('iA', iA); g.setAttribute('iB', iB);
    this.bars = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, vertexShader: `attribute vec4 iA,iB; varying vec2 v; varying vec4 d; varying float w; void main(){ v=position.xy+.5; d=iB; w=iA.w; vec4 p=viewMatrix*vec4(iA.xyz,1.); p.xy+=position.xy*vec2(iA.w,.27); gl_Position=projectionMatrix*p; }`,
      fragmentShader: `varying vec2 v; varying vec4 d; varying float w; float box(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;} void main(){ vec2 p=(v-.5)*vec2(w,.27); float a=box(p,vec2(w*.5-.004,.131),.075), aa=fwidth(a); vec3 c=vec3(.012,.012,.03); float al=(1.-smoothstep(-aa,aa,a))*.92; float i=box(p,vec2(w*.5-.042,.09),.045); float in_=1.-smoothstep(-aa,aa,i); float x=(p.x+w*.5-.042)/(w-.084);
        vec3 tc=d.z<.5?mix(vec3(.02,.22,.95),vec3(.12,.62,1.),v.y):mix(vec3(.75,.02,.02),vec3(1.,.22,.12),v.y); tc+=smoothstep(.5,.62,v.y)*.18; vec3 b=vec3(.05,.05,.09); b=mix(b,vec3(1.,.95,.8),step(x,d.y)); b=mix(b,tc,step(x,d.x)); c=mix(c,b,in_); gl_FragColor=vec4(c,al*d.w); }` })); this.bars.frustumCulled = false; this.bars.renderOrder = 50; scene.add(this.bars);
    const r = quadGeo(), rA = this.ra = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), rB = this.rb = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2); rA.usage = rB.usage = THREE.DynamicDrawUsage; r.setAttribute('iA', rA); r.setAttribute('iB', rB);
    this.rings = new THREE.Mesh(r, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexShader: `attribute vec4 iA; attribute vec2 iB; varying vec2 v; varying vec2 d; void main(){ v=position.xy*2.; d=iB; gl_Position=projectionMatrix*viewMatrix*vec4(iA.x+position.x*iA.w,iA.y+.03,iA.z-position.y*iA.w,1.); }`,
      fragmentShader: `varying vec2 v; varying vec2 d; void main(){ float r=length(v); float sh=1.-smoothstep(.15,.95,r); float ring=smoothstep(.1,.0,abs(r-.86)); vec3 c=d.x<.5?vec3(.05,.35,1.):vec3(1.,.07,.05); float a=sh*.42; vec3 col=mix(vec3(0.),c*1.3,ring); a=max(a,ring*.6); a*=d.y; gl_FragColor=vec4(col,a); }` })); this.rings.frustumCulled = false; this.rings.renderOrder = 2; scene.add(this.rings);
  }
  begin() { this.nb = 0; this.nr = 0; }
  bar(x, y, z, w, hp, lag, team, alpha) { if (this.nb >= this.max) return; const i = this.nb++; this.a.setXYZW(i, x, y, z, w); this.b.setXYZW(i, hp, lag, team, alpha); }
  ring(x, y, z, r, team, a) { if (this.nr >= this.max) return; const i = this.nr++; this.ra.setXYZW(i, x, y, z, r * 2); this.rb.setXY(i, team, a); }
  end() { this.bars.geometry.instanceCount = this.nb; this.rings.geometry.instanceCount = this.nr; this.bars.visible = this.nb > 0; this.rings.visible = this.nr > 0; this.a.needsUpdate = this.b.needsUpdate = this.ra.needsUpdate = this.rb.needsUpdate = true; }
}
