// Camera direction: frames the arena inside the free part of the screen, cinematic moves, shake, picking.
import * as THREE from 'three';
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, out = t => 1 - (1 - t) ** 3, V = (x, y, z) => new THREE.Vector3(x, y, z);
const FIT = [V(-9.3, 0, 16.2), V(9.3, 0, 16.2), V(-9.3, 0, -16.4), V(9.3, 0, -16.4), V(0, 6.4, -13.4), V(-5.5, 5.4, -9.8), V(5.5, 5.4, -9.8)];
export class Director {
  constructor(camera) { this.cam = camera; this.game = this.pose(V(0, 40, 30), V(0, 0, 0), 26); this.cur = this.pose(V(0, 40, 30), V(0, 0, 0), 24); this.mode = 'game'; this.t = 0; this.trauma = 0; this.off = [0, 0]; this.move = null; this.punch = 0; this.reduced = matchMedia?.('(prefers-reduced-motion: reduce)').matches; }
  pose(p, t, fov, sx = 0, sy = 0) { return { p: p.clone(), t: t.clone(), fov, sx, sy }; }
  /** Solve distance and lens shift so the whole field fits in the safe rectangle (CSS px insets). */
  fit(w, h, safe) {
    const asp = w / h, pitch = asp > 1.05 ? 0.93 : 0.98, fov = 24, c = new THREE.PerspectiveCamera(fov, asp, 1, 400), dir = V(0, Math.sin(pitch), Math.cos(pitch)), look = V(0, 0, 0.4), p = V(); let d = 70, b;
    const x0 = safe.left / w * 2 - 1, x1 = 1 - safe.right / w * 2, y0 = safe.bottom / h * 2 - 1, y1 = 1 - safe.top / h * 2;
    for (let i = 0; i < 12; i++) { c.position.copy(look).addScaledVector(dir, d); c.lookAt(look); c.updateMatrixWorld(); c.updateProjectionMatrix(); b = [9, -9, 9, -9]; for (const q of FIT) { p.copy(q).project(c); b[0] = Math.min(b[0], p.x); b[1] = Math.max(b[1], p.x); b[2] = Math.min(b[2], p.y); b[3] = Math.max(b[3], p.y); } d *= Math.max((b[1] - b[0]) / (x1 - x0), (b[3] - b[2]) / (y1 - y0)); }
    this.game = this.pose(look.clone().addScaledVector(dir, d), look, fov, (x0 + x1 - b[0] - b[1]) / 2, (y0 + y1 - b[2] - b[3]) / 2);
  }
  /** Same viewing direction as the battle camera, closer in on (x, z). k: 1 = battle distance. */
  near(x, z, k, y = 1, sx = 0, sy = 0) { const g = this.game, d = g.p.clone().sub(g.t), t = V(x, y, z); return this.pose(t.clone().addScaledVector(d, k), t, g.fov, sx, sy); }
  go(to, dur, fn = ease, done) { this.move = { a: this.pose(this.cur.p, this.cur.t, this.cur.fov, this.cur.sx, this.cur.sy), b: to, t: 0, dur, fn, done }; this.mode = 'move'; }
  toGame(dur = 2.6, done) { this.go(this.game, dur, ease, () => { this.mode = 'game'; done?.(); }); }
  cut(p) { this.cur = this.pose(p.p, p.t, p.fov, p.sx, p.sy); this.move = null; }
  shake(k) { this.trauma = Math.min(1.2, this.trauma + k * 0.75); }
  update(dt, time) {
    this.t += dt; const c = this.cur;
    if (this.move) { const m = this.move; m.t += dt; const u = Math.min(1, m.t / m.dur), k = m.fn(u); c.p.lerpVectors(m.a.p, m.b.p, k); c.t.lerpVectors(m.a.t, m.b.t, k); c.fov = m.a.fov + (m.b.fov - m.a.fov) * k; c.sx = m.a.sx + (m.b.sx - m.a.sx) * k; c.sy = m.a.sy + (m.b.sy - m.a.sy) * k; if (u >= 1) { this.move = null; m.done?.(); } }
    else if (this.mode === 'game') { const g = this.game, k = Math.min(1, dt * 6); c.p.lerp(g.p, k); c.t.lerp(g.t, k); c.fov += (g.fov - c.fov) * k; c.sx += (g.sx - c.sx) * k; c.sy += (g.sy - c.sy) * k; }
    const cam = this.cam; cam.position.copy(c.p); cam.fov = c.fov; cam.up.set(0, 1, 0); cam.lookAt(c.t); this.trauma = Math.max(0, this.trauma - dt * 1.5);
    const s = this.trauma ** 2 * (this.reduced ? 0.25 : 1), n = (f, o) => Math.sin(time * f + o) * 0.6 + Math.sin(time * f * 1.73 + o * 2.1) * 0.4, dist = c.p.distanceTo(c.t); cam.translateX(n(41, 0) * s * dist * 0.0085); cam.translateY(n(47, 2) * s * dist * 0.0085); cam.rotateZ(n(37, 4) * s * 0.012);
    cam.updateProjectionMatrix(); cam.projectionMatrix.elements[8] -= c.sx; cam.projectionMatrix.elements[9] -= c.sy; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateMatrixWorld();
  }
  ground(nx, ny, out = V()) { const a = V(nx, ny, -1).unproject(this.cam), b = V(nx, ny, 1).unproject(this.cam).sub(a), k = -a.y / b.y; return out.copy(a).addScaledVector(b, k); }
  screen(x, y, z, w, h, out) { const p = V(x, y, z).project(this.cam); out.x = (p.x * 0.5 + 0.5) * w; out.y = (0.5 - p.y * 0.5) * h; return out; }
}
export { out as easeOut, ease as easeInOut };
