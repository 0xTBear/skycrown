// The computer opponent. It sees only what a human sees (units on the field, its own hand)
// and picks plays by simulating each option a few seconds ahead with the real battle engine.
import { W, RIVER, UNITS, SPELLS, CARDS, SPELL_TOWER } from './data.js';
import { cloneGame, step, playCard, canPlace, snapPlace, elixirMult, spawnCard } from './sim.js';

export const LEVELS = {
  rookie: { name: 'Rookie', every: [2.6, 4.2], noise: 4.2, horizon: 6, cand: 7, margin: 1.2, rate: 0.85, floor: 7.5, note: 'Relaxed and forgetful. Learn the cards here.' },
  challenger: { name: 'Challenger', every: [1.4, 2.6], noise: 3, horizon: 7, cand: 14, margin: 0.8, rate: 1, floor: 6, note: 'Defends properly and builds real pushes.' },
  champion: { name: 'Champion', every: [0.8, 1.6], noise: 1.1, horizon: 9, cand: 22, margin: 0.8, rate: 1, floor: 5, respond: true, note: 'Counters fast and punishes mistakes.' },
  legend: { name: 'Legend', every: [0.35, 0.8], noise: 0.1, horizon: 12, cand: 38, margin: 1.8, rate: 1, floor: 6, respond: true, note: 'Thinks ahead before every card. No cheating, no mercy.' },
};

const share = {}; for (const c of Object.values(CARDS)) if (c.unit) share[c.unit] = c.cost / c.form.length;

export function evaluate(s, me) {
  let v = 0; const now = s.phase === 'overtime' ? 1.6 : s.left < 60 ? 1.25 : 1;
  for (const e of s.ents) {
    const mine = e.team === me ? 1 : -1, f = Math.max(0, e.hp / e.maxHp);
    if (e.kind === 'tower') { v += mine * (e.type === 'king' ? 60 + 16 * f : 7 + 13 * f + (f < 0.35 ? -2.5 * (1 - f / 0.35) : 0)) * (mine > 0 ? 1.08 : 1) * now; continue; }
    const base = share[e.type]; let k = 0.35 + 0.65 * f;
    if (e.kind === 'building') k *= Math.max(0.1, e.life / 30);
    else { const adv = (e.team === 0 ? -e.z : e.z) / 16; k *= 1 + (adv > 0 ? 0.55 * adv : 0.1 * adv) * (UNITS[e.type].hits === 'buildings' ? 1.3 : 1); }
    v += mine * base * k * 0.92;
  }
  v += (s.players[me].elixir - s.players[1 - me].elixir) * 0.88;
  if (s.over) v += s.winner === me ? 80 : s.winner === 1 - me ? -80 : 0;
  return v;
}

const jitter = (n = 1) => (Math.random() - 0.5) * 2 * n;

function candidates(s, me) {
  const p = s.players[me], sg = me === 0 ? 1 : -1, out = [], foes = s.ents.filter(e => e.team !== me && e.kind !== 'tower' && !e.dead), mates = s.ents.filter(e => e.team === me && e.kind === 'troop');
  const threats = foes.filter(e => e.kind === 'troop' && e.z * sg > -5).sort((a, b) => b.z * sg - a.z * sg);
  p.hand.forEach((id, i) => {
    const c = CARDS[id]; if (c.cost > p.elixir + 0.01) return;
    const add = (x, z, w = 1) => { const q = snapPlace(s, me, id, x, z, 5); if (q && !out.some(o => o.i === i && Math.abs(o.x - q.x) < 0.6 && Math.abs(o.z - q.z) < 0.6)) out.push({ i, id, x: q.x, z: q.z, w: w + jitter(0.3) }); };
    if (c.kind === 'spell') {
      const d = SPELLS[c.spell], tgts = foes.filter(e => e.delay <= 0);
      for (const e of tgts) { // aim at clusters, leading moving targets
        const st = UNITS[e.type], lead = e.moving ? st.speed * d.delay : 0; let cx = 0, cz = 0, n = 0, val = 0;
        for (const o of tgts) if (Math.hypot(o.x - e.x, o.z - e.z) < d.radius * 0.95) { const w = share[o.type]; cx += (o.x + Math.sin(o.dir) * lead) * w; cz += (o.z + Math.cos(o.dir) * lead) * w; n += w; val += w * Math.min(1, d.dmg * (d.waves || 1) / o.hp); }
        if (val > 1.2 || c.spell === 'freeze') out.push({ i, id, x: cx / n, z: cz / n, w: 1 + val * 0.6 });
      }
      for (const t of s.ents) if (t.kind === 'tower' && t.team !== me) { const dmg = d.dmg * (d.waves || 1) * SPELL_TOWER; if (t.hp < dmg * 1.02) out.push({ i, id, x: t.x, z: t.z, w: 9 }); else if (c.spell !== 'freeze' && p.elixir > 8.5) out.push({ i, id, x: t.x, z: t.z, w: 0.2 }); else if (c.spell === 'freeze' && mates.some(m => Math.hypot(m.x - t.x, m.z - t.z) < 5)) out.push({ i, id, x: t.x, z: t.z + sg * 0.8, w: 1.6 }); }
      return;
    }
    const st = UNITS[c.unit], ranged = !!st.proj || !!st.chain, breaker = st.hits === 'buildings';
    if (c.kind === 'building') { const t = threats[0]; const lane = t ? Math.sign(t.x || 1) : (Math.random() < 0.5 ? 1 : -1); add(lane * 1.5, 5.5 * sg, t ? 2 : 0.3); add(lane * 2.5, 4.5 * sg, t ? 1.4 : 0.2); add(lane * 0.5, 6.5 * sg, t ? 1.2 : 0.1); return; }
    for (const t of threats.slice(0, 4)) {
      const lead = t.moving ? UNITS[t.type].speed * 1.0 : 0, tz = t.z + Math.cos(t.dir) * lead, tx = t.x + Math.sin(t.dir) * lead;
      if (breaker) continue;
      if (ranged) { add(tx * 0.35, tz + sg * 4.2, 2.2); add(tx * 0.8, tz + sg * 5, 1.8); add(-Math.sign(tx || 1) * 1.5, 8.5 * sg, 1.2); }
      else { add(tx, tz + sg * 0.6, 2.4); add(tx * 0.6, tz + sg * 1.6, 2); add(tx, tz - sg * 1.2, 1.3); }
    }
    for (const lane of [-1, 1]) {
      const front = mates.filter(m => Math.sign(m.x || 1) === lane && (UNITS[m.type].hits === 'buildings' || m.maxHp > 900)).sort((a, b) => a.z * sg - b.z * sg)[0];
      if (front) { add(front.x + jitter(0.8), front.z + sg * (ranged ? 3 : 1.4), 1.7); }
      add(lane * 5.5, 2.5 * sg, breaker ? 1.5 : 0.8); add(lane * (st.jumper ? 7.5 : 3.5), 2.5 * sg, st.jumper ? 1.3 : 0.4);
      if (st.speed < 1.3 && p.elixir > 6) add(lane * 2.5, 14.5 * sg, breaker || st.hp > 1000 ? 1.2 : 0.6);
      if (canPlace(s, me, id, lane * 3.5, -3.5 * sg)) add(lane * 3.5, -3.5 * sg, 1.4);
    }
  });
  return out.sort((a, b) => b.w - a.w);
}

// During look-ahead both sides answer an attack with a stock defender once they can afford one,
// so plays are judged against an opponent who fights back.
function answer(g, side) {
  const p = g.players[side], sg = side === 0 ? 1 : -1; if (p.elixir < 3.5) return;
  let t = null, m = 0, held = 0;
  for (const e of g.ents) { if (e.kind !== 'troop' || e.dead) continue; const lz = e.z * sg; if (e.team !== side && lz > 0.5) { m += share[e.type]; if (!t || lz > t.z * sg) t = e; } else if (e.team === side && lz > 0) held += share[e.type]; }
  if (!t || held > m * 0.9) return;
  const q = snapPlace(g, side, t.fly ? 'archer' : 'knight', t.x * 0.8, t.z + sg * (t.fly ? 3 : 1), 4); if (!q) return;
  p.elixir -= 3; spawnCard(g, side, t.fly ? 'archer' : 'knight', q.x, q.z);
}
function rollout(root, me, c, cfg) {
  const g = cloneGame(root); if (c && !playCard(g, me, c.i, c.x, c.z)) return -1e9;
  const n = Math.round(cfg.horizon / 0.1);
  for (let k = 0; k < n && !g.over; k++) { step(g, 0.1); if (cfg.respond && k >= 12 && k % 10 === 2) { answer(g, 1 - me); answer(g, me); } }
  return evaluate(g, me);
}

export class Bot {
  constructor(team, level, opts = {}) { this.team = team; this.cfg = { ...LEVELS[level], ...opts }; this.level = level; this.wait = 1.6 + Math.random() * 1.5; this.job = null; }
  *plan(s) {
    const cfg = this.cfg, me = this.team, root = cloneGame(s), p = root.players[me];
    let list = candidates(root, me); if (!list.length) return null;
    // keep a spread of cards rather than many spots for one card
    const per = {}, cap = Math.max(2, Math.ceil(cfg.cand / 4)); list = list.filter(c => (per[c.i] = (per[c.i] || 0) + 1) <= cap).slice(0, cfg.cand);
    const base = rollout(root, me, null, cfg); yield;
    let best = null, bv = -1e9;
    for (const c of list) { const v = rollout(root, me, c, cfg) + jitter(cfg.noise); if (v > bv) { bv = v; best = c; } yield; }
    const threat = root.ents.some(e => e.team !== me && e.kind === 'troop' && e.z * (me === 0 ? 1 : -1) > -1);
    const e = p.elixir; let margin = cfg.margin;
    if (e > 9.3) margin = -2.2; else if (e > cfg.floor + 2) margin *= 0.2; else if (e < cfg.floor && !threat) margin += 1.6;
    if (elixirMult(root) > 1) margin *= 0.6;
    return bv - base > margin ? best : null;
  }
  /** Call every tick. Spends at most `budget` ms (Infinity when headless). Returns true when it played a card. */
  update(s, dt, budget = 3) {
    if (s.over) return false;
    this.wait -= dt;
    if (!this.job) { if (this.wait > 0) return false; this.job = this.plan(s); }
    const t0 = performance.now();
    for (;;) {
      const r = this.job.next();
      if (r.done) {
        this.job = null; const [a, b] = this.cfg.every; this.wait = a + Math.random() * (b - a); const c = r.value;
        if (c && s.players[this.team].hand[c.i] === c.id) { const q = canPlace(s, this.team, c.id, c.x, c.z) ? c : snapPlace(s, this.team, c.id, c.x, c.z, 3); if (q && playCard(s, this.team, c.i, q.x, q.z)) { this.wait += 0.25; return true; } }
        return false;
      }
      if (performance.now() - t0 > budget) return false;
    }
  }
}
