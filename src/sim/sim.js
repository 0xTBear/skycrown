// Deterministic battle simulation. No rendering, no DOM: it also runs headless and inside the AI's look-ahead.
import { W, H, RIVER, BRIDGE_X, BRIDGE_HW, MATCH_TIME, DOUBLE_AT, OVERTIME, TRIPLE_AT, ELIXIR_MAX, ELIXIR_START, ELIXIR_RATE, SPELL_TOWER, TOWERS, UNITS, SPELLS, CARDS } from './data.js';

export const TICK = 1 / 30;
const BANK = RIVER + 0.25;

export function rand(s) { // mulberry32 on state.seed
  let t = (s.seed = (s.seed + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle(s, a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(s) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export function createGame({ seed = 1, decks, rates = [1, 1] }) {
  const s = { seed, time: 0, phase: 'regular', left: MATCH_TIME, over: false, winner: null, reason: '', nextId: 1, ents: [], projs: [], areas: [], events: [], quiet: false, crowns: [0, 0], byId: new Map(), players: [] };
  for (let t = 0; t < 2; t++) {
    const d = shuffle(s, decks[t]);
    // never open with a hand full of spells
    const cheap = d.findIndex(c => CARDS[c].kind === 'troop' && CARDS[c].cost <= 4); if (cheap > 3) [d[0], d[cheap]] = [d[cheap], d[0]];
    s.players.push({ elixir: ELIXIR_START, hand: d.slice(0, 4), queue: d.slice(4), rate: rates[t], spent: 0, played: 0 });
    const sg = t === 0 ? 1 : -1;
    addTower(s, 'guard', t, -5.5, 9.5 * sg, 'L'); addTower(s, 'guard', t, 5.5, 9.5 * sg, 'R'); addTower(s, 'king', t, 0, 13 * sg, 'K');
  }
  index(s);
  return s;
}
function addTower(s, type, team, x, z, slot) {
  const d = TOWERS[type];
  s.ents.push({ id: s.nextId++, kind: 'tower', type, slot, team, x, z, hp: d.hp, maxHp: d.hp, r: d.r, mass: 1e6, dir: team === 0 ? Math.PI : 0, target: 0, cd: 0, atk: -1, locked: false, awake: type === 'guard', wake: 0, freeze: 0, deploy: 0, delay: 0, fly: false, dead: false, vx: 0, vz: 0, jump: 0, life: 0, card: null, moving: false });
}
const index = s => { s.byId.clear(); for (const e of s.ents) s.byId.set(e.id, e); };

export function cloneGame(s) {
  const c = { ...s, quiet: true, events: [], crowns: s.crowns.slice(), byId: new Map() };
  c.ents = s.ents.map(e => ({ ...e })); c.projs = s.projs.map(p => ({ ...p })); c.areas = s.areas.map(a => ({ ...a }));
  c.players = s.players.map(p => ({ ...p, hand: p.hand.slice(), queue: p.queue.slice() }));
  index(c); return c;
}
const emit = (s, e) => { if (!s.quiet) s.events.push(e); };
export const statOf = e => e.kind === 'tower' ? TOWERS[e.type] : UNITS[e.type];
export const towerOf = (s, team, slot) => s.ents.find(e => e.kind === 'tower' && e.team === team && e.slot === slot && !e.dead);

export function elixirMult(s) { return s.phase === 'overtime' ? (s.left <= TRIPLE_AT ? 3 : 2) : (s.left <= DOUBLE_AT ? 2 : 1); }

// ---------- deployment rules ----------
export function inZone(s, team, x, z) {
  const sg = team === 0 ? 1 : -1, lz = z * sg;
  if (Math.abs(x) > W - 0.2 || Math.abs(z) > H - 0.2) return false;
  if (lz >= RIVER + 0.2) return true;
  // pocket opens on the side whose enemy guard tower has fallen
  if (lz <= -RIVER - 0.2 && lz >= -5.6) { const slot = x < 0 ? 'L' : 'R'; return !towerOf(s, 1 - team, slot); }
  return false;
}
export function blocked(s, card, x, z) {
  const c = CARDS[card]; const pad = c.kind === 'building' ? UNITS[c.unit].r : 0.15;
  for (const e of s.ents) if (!e.dead && (e.kind === 'tower' || e.kind === 'building')) if (Math.hypot(e.x - x, e.z - z) < e.r + pad) return true;
  if (c.kind === 'building' && (Math.abs(x) > W - 0.9 || Math.abs(z) > H - 0.9 || Math.abs(z) < RIVER + 0.9)) return true;
  return false;
}
export function canPlace(s, team, card, x, z) {
  if (CARDS[card].kind === 'spell') return Math.abs(x) <= W && Math.abs(z) <= H;
  return inZone(s, team, x, z) && !blocked(s, card, x, z);
}
/** Nearest legal spot to (x,z), or null when nothing is close. */
export function snapPlace(s, team, card, x, z, maxD = 40) {
  const cl = (v, m) => Math.max(-m, Math.min(m, v));
  if (CARDS[card].kind === 'spell') return { x: cl(x, W - 0.2), z: cl(z, H - 0.2) };
  const gx = Math.floor(cl(x, W - 0.01)) + 0.5, gz = Math.floor(cl(z, H - 0.01)) + 0.5;
  if (canPlace(s, team, card, gx, gz)) return { x: gx, z: gz };
  let best = null, bd = maxD;
  for (let tx = -W + 0.5; tx < W; tx++) for (let tz = -H + 0.5; tz < H; tz++) {
    const d = Math.hypot(tx - x, tz - z); if (d < bd && canPlace(s, team, card, tx, tz)) { bd = d; best = { x: tx, z: tz }; }
  }
  return best;
}
export function playCard(s, team, handIdx, x, z) {
  const p = s.players[team], id = p.hand[handIdx]; if (!id || s.over) return false;
  const c = CARDS[id]; if (p.elixir < c.cost || !canPlace(s, team, id, x, z)) return false;
  p.elixir -= c.cost; p.spent += c.cost; p.played++;
  p.hand[handIdx] = p.queue.shift(); p.queue.push(id);
  spawnCard(s, team, id, x, z);
  emit(s, { t: 'play', team, card: id, x, z, handIdx });
  return true;
}
export function spawnCard(s, team, id, x, z) {
  const c = CARDS[id];
  if (c.kind === 'spell') {
    const d = SPELLS[c.spell];
    s.areas.push({ id: s.nextId++, type: c.spell, team, x, z, t: d.delay, waves: d.waves || 1 });
    emit(s, { t: 'cast', type: c.spell, team, x, z, delay: d.delay }); return;
  }
  const d = UNITS[c.unit], sg = team === 0 ? 1 : -1;
  c.form.forEach((f, i) => {
    let ux = Math.max(-W + d.r, Math.min(W - d.r, x + f[0])), uz = Math.max(-H + d.r, Math.min(H - d.r, z + f[1] * sg));
    if (!d.fly && Math.abs(uz) < BANK) uz = BANK * (uz * 1e3 + z > 0 ? 1 : -1) * (Math.sign(z) === Math.sign(uz) || uz === 0 ? 1 : 1);
    if (!d.fly && Math.sign(uz) !== Math.sign(z)) uz = BANK * Math.sign(z);
    const e = { id: s.nextId++, kind: d.building ? 'building' : 'troop', type: c.unit, slot: '', team, x: ux, z: uz, hp: d.hp, maxHp: d.hp, r: d.r, mass: d.mass, dir: team === 0 ? Math.PI : 0, target: 0, cd: 0, atk: -1, locked: false, awake: true, wake: 0, freeze: 0, deploy: 1, delay: c.form.length > 4 ? i * 0.045 : i * 0.08, fly: !!d.fly, dead: false, vx: 0, vz: 0, jump: 0, life: d.life || 0, card: id, moving: false };
    s.ents.push(e); s.byId.set(e.id, e);
    emit(s, { t: 'spawn', id: e.id, type: e.type, team, x: ux, z: uz, delay: e.delay });
  });
}

// ---------- combat ----------
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const reach = (a, b) => dist(a, b) - a.r - b.r;
const targetable = e => !e.dead && e.delay <= 0;
function canHit(st, e, o) {
  if (o.team === e.team || !targetable(o)) return false;
  if (st.hits === 'buildings') return o.kind !== 'troop';
  if (st.hits === 'ground' || e.type === 'cannon') return !o.fly;
  return true;
}
function hurt(s, o, dmg, by, kind) {
  if (o.dead) return;
  o.hp -= dmg;
  if (o.kind === 'tower' && o.type === 'king' && !o.awake) wakeKing(s, o);
  emit(s, { t: 'hurt', id: o.id, dmg, kind, by });
  if (o.hp <= 0) kill(s, o, by, kind);
}
function wakeKing(s, k) { k.awake = true; k.wake = 1.2; emit(s, { t: 'wake', id: k.id, team: k.team }); }
function kill(s, o, by, kind) {
  o.dead = true; o.hp = 0;
  emit(s, { t: 'die', id: o.id, kind: o.kind, type: o.type, slot: o.slot, team: o.team, x: o.x, z: o.z, fly: o.fly, by, cause: kind });
  if (o.kind === 'tower') {
    const foe = 1 - o.team;
    if (o.type === 'king') { s.crowns[foe] = 3; for (const e of s.ents) if (e.kind === 'tower' && e.team === o.team && !e.dead && e !== o) { e.dead = true; e.hp = 0; emit(s, { t: 'die', id: e.id, kind: 'tower', type: e.type, slot: e.slot, team: e.team, x: e.x, z: e.z, by, cause: 'chain' }); } }
    else { s.crowns[foe] = Math.min(3, s.crowns[foe] + 1); const k = towerOf(s, o.team, 'K'); if (k && !k.awake) wakeKing(s, k); }
    emit(s, { t: 'crown', team: foe, x: o.x, z: o.z, king: o.type === 'king' });
    if (o.type === 'king' || s.phase === 'overtime') finish(s, foe, o.type === 'king' ? 'king' : 'sudden');
  }
  const d = UNITS[o.type];
  if (d && d.deathSplash) splash(s, o.team, o.x, o.z, d.deathR, d.deathSplash, 'burst', true);
}
function splash(s, team, x, z, r, dmg, kind, groundOnly) {
  for (const o of s.ents) if (o.team !== team && targetable(o) && !(groundOnly && o.fly) && Math.hypot(o.x - x, o.z - z) - o.r <= r) hurt(s, o, dmg, team, kind);
}
function finish(s, winner, reason) { if (s.over) return; s.over = true; s.winner = winner; s.reason = reason; emit(s, { t: 'over', winner, reason }); }

function pathDist(e, o) {
  if (e.fly || UNITS[e.type]?.jumper || (e.z > 0) === (o.z > 0)) return dist(e, o);
  let b = 1e9; for (const bx of [-BRIDGE_X, BRIDGE_X]) { const sg = Math.sign(e.z) || 1; b = Math.min(b, Math.hypot(e.x - bx, e.z - sg * BANK) + 2 * BANK + Math.hypot(o.x - bx, o.z + sg * BANK)); } return b;
}
function acquire(s, e, st) {
  const cur = e.target ? s.byId.get(e.target) : null;
  if (cur && canHit(st, e, cur)) { if (e.atk >= 0) return cur; if (e.locked && reach(e, cur) <= st.range + 0.35) return cur; }
  e.locked = false;
  const sight = e.kind === 'tower' || e.kind === 'building' ? st.range : st.sight;
  let best = null, bd = 1e9;
  for (const o of s.ents) {
    if (!canHit(st, e, o)) continue;
    const r = reach(e, o); if (r > sight) continue;
    // crossing the river costs extra for walkers so they do not stare across the water
    const d = (e.kind === 'troop' && r > st.range) ? Math.min(r + 4, pathDist(e, o) - o.r - e.r) : r;
    if (d < bd) { bd = d; best = o; }
  }
  if (!best && e.kind === 'troop') for (const o of s.ents) if (o.team !== e.team && !o.dead && o.delay <= 0 && o.kind === 'tower') { const d = pathDist(e, o); if (d < bd) { bd = d; best = o; } }
  e.target = best ? best.id : 0;
  return best;
}
function strike(s, e, st, o) {
  if (st.proj) {
    const h = e.kind === 'tower' ? st.h : e.fly ? 2.4 : e.type === 'cannon' ? 0.95 : 0.9;
    const p = { id: s.nextId++, type: st.proj, team: e.team, from: e.id, target: o.id, x: e.x, z: e.z, h, d0: Math.max(0.5, dist(e, o)), tx: o.x, tz: o.z, spd: st.pspd, dmg: st.dmg, splash: st.splash || 0 };
    s.projs.push(p); emit(s, { t: 'shoot', id: e.id, pid: p.id, type: p.type, team: e.team, target: o.id }); return;
  }
  if (st.chain) {
    const hit = [o]; let last = o, dmg = st.dmg; const pts = [e.id, o.id]; hurt(s, o, dmg, e.team, 'zap');
    while (hit.length < st.chain) {
      let nb = null, nd = st.chainR; for (const q of s.ents) if (q.team !== e.team && targetable(q) && !hit.includes(q)) { const d = reach(last, q); if (d < nd) { nd = d; nb = q; } }
      if (!nb) break; dmg *= st.chainFall; hit.push(nb); pts.push(nb.id); last = nb; hurt(s, nb, dmg, e.team, 'zap');
    }
    emit(s, { t: 'chain', id: e.id, team: e.team, pts, at: hit.map(h => [h.x, h.z, h.fly, h.kind === 'tower']) }); return;
  }
  if (st.spin) { emit(s, { t: 'spin', id: e.id, x: e.x, z: e.z, r: st.spin }); splash(s, e.team, e.x, e.z, st.spin + e.r, st.dmg, 'slash', true); return; }
  emit(s, { t: 'melee', id: e.id, target: o.id, type: e.type });
  hurt(s, o, st.dmg, e.team, e.type === 'cog' || e.type === 'golem' || e.type === 'rhino' ? 'smash' : 'slash');
}

function steer(s, e, tx, tz, goal) {
  let dx = tx - e.x, dz = tz - e.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  if (e.fly) return [dx, dz];
  for (const o of s.ents) {
    if (o === goal || o.dead || o.kind === 'troop' || o.delay > 0) continue;
    const ox = o.x - e.x, oz = o.z - e.z, along = ox * dx + oz * dz, R = o.r + e.r + 0.12;
    if (along <= 0 || along > Math.min(L, 3.2) + R * 0.5) continue;
    const side = ox * dz - oz * dx, off = Math.abs(side); if (off >= R) continue;
    const sgn = side === 0 ? (e.id & 1 ? 1 : -1) : Math.sign(side), d = Math.hypot(ox, oz) || 1, nx = ox / d, nz = oz / d;
    const k = Math.max(0, 1 - Math.max(0, d - R) / 3);
    const ax = -nz * sgn, az = nx * sgn; // tangent
    const flip = ax * dx + az * dz < -0.2 ? -1 : 1;
    dx = dx * (1 - k) + ax * flip * k; dz = dz * (1 - k) + az * flip * k; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  }
  return [dx, dz];
}
function walk(s, e, st, o, dt) {
  let tx = o.x, tz = o.z;
  if (!e.fly) {
    const sg = Math.sign(e.z) || 1, other = Math.sign(o.z) !== sg && Math.abs(o.z) > RIVER * 0.5;
    if (st.jumper) {
      if (other && Math.abs(e.z) < BANK + 0.3 && e.jump <= 0) { e.jump = 0.62; e.jz = e.z; e.jx = e.x; emit(s, { t: 'jump', id: e.id }); }
    } else if (Math.abs(e.z) < BANK - 0.02) { // on a bridge: keep crossing toward the goal
      const bx = e.x < 0 ? -BRIDGE_X : BRIDGE_X, to = Math.sign(o.z) || sg; tx = Math.abs(o.x - bx) < 1 && Math.abs(o.z) < BANK ? o.x : bx; tz = to * (BANK + 0.4);
    } else if (other) {
      let b = 1e9; for (const bx of [-BRIDGE_X, BRIDGE_X]) { const d = Math.hypot(e.x - bx, e.z - sg * BANK) + Math.hypot(o.x - bx, o.z + sg * BANK); if (d < b) { b = d; tx = bx + Math.max(-0.6, Math.min(0.6, (e.x - bx) * 0.5)); } }
      tz = Math.abs(e.x - tx) < 0.7 && Math.abs(e.z) < BANK + 0.5 ? -sg * (BANK + 0.3) : sg * (BANK - 0.1);
    }
  }
  const [dx, dz] = steer(s, e, tx, tz, o); const v = st.speed * dt;
  e.x += dx * v; e.z += dz * v; e.dir = Math.atan2(dx, dz); e.moving = true;
}

function stepEnt(s, e, dt) {
  if (e.delay > 0) { e.delay -= dt; if (e.delay <= 0) emit(s, { t: 'drop', id: e.id }); return; }
  if (e.deploy > 0) { e.deploy -= dt; if (e.deploy <= 0) { e.deploy = 0; emit(s, { t: 'ready', id: e.id }); } return; }
  if (e.life > 0) { const d = UNITS[e.type]; e.life -= dt; e.hp -= d.hp / d.life * dt; if (e.life <= 0 || e.hp <= 0) { kill(s, e, -1, 'time'); return; } }
  if (e.vx || e.vz) { e.x += e.vx * dt; e.z += e.vz * dt; const k = Math.exp(-7 * dt); e.vx *= k; e.vz *= k; if (Math.abs(e.vx) + Math.abs(e.vz) < 0.05) e.vx = e.vz = 0; }
  if (e.freeze > 0) { e.freeze -= dt; if (e.freeze <= 0) { e.freeze = 0; emit(s, { t: 'thaw', id: e.id }); } return; }
  if (e.wake > 0) { e.wake -= dt; return; }
  if (!e.awake) return;
  if (e.cd > 0) e.cd -= dt;
  const st = statOf(e); e.moving = false;
  if (e.jump > 0) {
    e.jump -= dt; e.moving = true; const o = s.byId.get(e.target), sg = Math.sign(e.jz) || 1; e.z += -sg * (2 * BANK + 0.5) / 0.62 * dt;
    if (o) e.x += Math.max(-1, Math.min(1, o.x - e.x)) * dt * 0.6; e.dir = Math.atan2(0, -sg);
    if (e.jump <= 0) { e.jump = 0; emit(s, { t: 'land', id: e.id }); } return;
  }
  const o = acquire(s, e, st);
  if (e.atk >= 0) {
    if (!o) { e.atk = -1; e.cd = Math.min(e.cd, 0.2); return; }
    e.atk += dt; e.dir = Math.atan2(o.x - e.x, o.z - e.z);
    if (e.atk >= st.wind) { e.atk = -1; if (reach(e, o) <= st.range + 1.2) strike(s, e, st, o); }
    return;
  }
  if (!o) return;
  if (reach(e, o) <= st.range) {
    e.dir = Math.atan2(o.x - e.x, o.z - e.z); e.locked = true;
    if (e.cd <= 0) { e.atk = 0; e.cd = st.rate; emit(s, { t: 'atk', id: e.id, target: o.id, wind: st.wind }); }
  } else if (st.speed) walk(s, e, st, o, dt);
}

function separate(s) {
  const n = s.ents.length;
  for (let i = 0; i < n; i++) {
    const a = s.ents[i]; if (a.dead || a.delay > 0) continue;
    for (let j = i + 1; j < n; j++) {
      const b = s.ents[j]; if (b.dead || b.delay > 0 || a.fly !== b.fly) continue; if (a.kind !== 'troop' && b.kind !== 'troop') continue;
      if (a.jump > 0 || b.jump > 0) continue;
      let dx = b.x - a.x, dz = b.z - a.z; const R = (a.r + b.r) * (a.kind === 'troop' && b.kind === 'troop' ? 0.92 : 1), d2 = dx * dx + dz * dz; if (d2 >= R * R) continue;
      let d = Math.sqrt(d2); if (d < 1e-4) { dx = 0.01 * ((a.id % 3) - 1 || 1); dz = 0.01; d = 0.0141; }
      const ov = (R - d) * 0.5, nx = dx / d, nz = dz / d;
      const ma = a.kind !== 'troop' ? 1e9 : a.mass * (a.atk >= 0 ? 2 : 1), mb = b.kind !== 'troop' ? 1e9 : b.mass * (b.atk >= 0 ? 2 : 1), wa = mb / (ma + mb), wb = ma / (ma + mb);
      // slide sideways a little so crowds flow round each other
      const sl = 0.35 * ov, tx = -nz, tz = nx;
      if (a.kind === 'troop') { a.x -= nx * ov * 2 * wa * 0.8; a.z -= nz * ov * 2 * wa * 0.8; if (a.moving) { a.x += tx * sl * wa; a.z += tz * sl * wa; } }
      if (b.kind === 'troop') { b.x += nx * ov * 2 * wb * 0.8; b.z += nz * ov * 2 * wb * 0.8; if (b.moving) { b.x -= tx * sl * wb; b.z -= tz * sl * wb; } }
    }
  }
  for (const e of s.ents) if (e.kind === 'troop' && !e.dead) {
    e.x = Math.max(-W + e.r * 0.6, Math.min(W - e.r * 0.6, e.x)); e.z = Math.max(-H + e.r * 0.6, Math.min(H - e.r * 0.6, e.z));
    if (e.fly || e.jump > 0) continue;
    if (Math.abs(e.z) < BANK) {
      const bx = e.x < 0 ? -BRIDGE_X : BRIDGE_X, off = Math.abs(e.x - bx), lim = Math.max(0.35, BRIDGE_HW - e.r * 0.5);
      if (off > lim) { if (off < lim + 0.45 || Math.abs(e.z) < RIVER * 0.55) e.x = bx + Math.sign(e.x - bx) * lim; else e.z = (Math.sign(e.z) || 1) * BANK; }
    }
  }
}

function stepProj(s, p, dt) {
  const o = s.byId.get(p.target); if (o && !o.dead) { p.tx = o.x; p.tz = o.z; } else p.target = 0;
  const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz), v = p.spd * dt;
  if (d > v) { p.x += dx / d * v; p.z += dz / d * v; return true; }
  p.x = p.tx; p.z = p.tz;
  if (p.splash) splash(s, p.team, p.x, p.z, p.splash, p.dmg, p.type); else if (o && !o.dead) hurt(s, o, p.dmg, p.team, p.type);
  emit(s, { t: 'impact', pid: p.id, type: p.type, team: p.team, x: p.x, z: p.z, target: p.target, splash: p.splash });
  return false;
}
function stepArea(s, a, dt) {
  a.t -= dt; if (a.t > 0) return true;
  const d = SPELLS[a.type]; emit(s, { t: 'blast', type: a.type, team: a.team, x: a.x, z: a.z, wave: a.waves });
  for (const o of s.ents) {
    if (o.team === a.team || !targetable(o)) continue;
    const dd = Math.hypot(o.x - a.x, o.z - a.z); if (dd - o.r > d.radius) continue;
    if (d.freeze) { o.freeze = Math.max(o.freeze, d.freeze); o.atk = -1; emit(s, { t: 'frozen', id: o.id, dur: d.freeze }); }
    if (d.knock && o.kind === 'troop' && o.mass < 8 && o.jump <= 0) { const k = d.knock * Math.min(1.4, 4 / (o.mass + 1)); const l = dd || 1; o.vx += (o.x - a.x) / l * k; o.vz += (o.z - a.z) / l * k; o.atk = -1; }
    hurt(s, o, d.dmg * (o.kind === 'tower' ? SPELL_TOWER : 1), a.team, a.type);
  }
  if (--a.waves > 0) { a.t = d.gap; return true; }
  return false;
}

export function step(s, dt = TICK) {
  if (s.over) { s.time += dt; s.projs = s.projs.filter(p => stepProj(s, p, dt)); return; }
  s.time += dt; const m = elixirMult(s);
  for (const p of s.players) p.elixir = Math.min(ELIXIR_MAX, p.elixir + ELIXIR_RATE * m * p.rate * dt);
  const n = s.ents.length; for (let i = 0; i < n; i++) if (!s.ents[i].dead) stepEnt(s, s.ents[i], dt);
  separate(s);
  s.projs = s.projs.filter(p => stepProj(s, p, dt)); s.areas = s.areas.filter(a => stepArea(s, a, dt));
  if (s.ents.some(e => e.dead)) { s.ents = s.ents.filter(e => !e.dead); index(s); }
  if (s.over) return;
  const before = s.left; s.left -= dt;
  if (s.phase === 'regular' && before > DOUBLE_AT && s.left <= DOUBLE_AT) emit(s, { t: 'double' });
  if (s.phase === 'overtime' && before > TRIPLE_AT && s.left <= TRIPLE_AT) emit(s, { t: 'triple' });
  if (s.left <= 0) {
    if (s.phase === 'regular') {
      if (s.crowns[0] !== s.crowns[1]) finish(s, s.crowns[0] > s.crowns[1] ? 0 : 1, 'time');
      else { s.phase = 'overtime'; s.left = OVERTIME; emit(s, { t: 'overtime' }); }
    } else {
      const low = t => Math.min(...s.ents.filter(e => e.kind === 'tower' && e.team === t).map(e => e.hp)); const a = Math.round(low(0)), b = Math.round(low(1));
      s.left = 0; finish(s, a === b ? -1 : a > b ? 0 : 1, 'tiebreak');
    }
  }
}
