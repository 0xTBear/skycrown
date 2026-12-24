// A battle on screen: runs the simulation and turns its events into animation, effects, sound, camera work and HUD updates.
import * as THREE from 'three';
import { UNITS, TOWERS, CARDS, SPELLS, W } from './sim/data.js'; import { createGame, step, playCard, snapPlace, canPlace, elixirMult, towerOf, TICK } from './sim/sim.js'; import { Bot, LEVELS } from './sim/ai.js';
import { UnitView, Ghost } from './gfx/units.js'; import { createTower } from './gfx/towers.js'; import { groundY } from './gfx/ground.js'; import { easeOut } from './gfx/director.js';

const V3 = THREE.Vector3, v = new V3(), v2 = new V3(), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), pan = x => clamp(x / W * 0.6, -0.6, 0.6), pick = l => l[Math.random() * l.length | 0];
const HEAVY = { golem: 1, cog: 1, rhino: 1, cannon: 1 }, ATK_SFX = { knight: 'whoosh', whirl: 'whoosh', cog: 'whoosh', golem: 'whoosh', imp: 'whoosh', bone: 'whoosh', rhino: 'whoosh' }, HIT_SFX = { knight: 'sword', imp: 'sword', bone: 'sword', whirl: 'sword', golem: 'smash', cog: 'smash', rhino: 'smash' };
const SHOT_SFX = { arrow: 'bow', leafarrow: 'bow', ball: 'cannon', slug: 'slug', flame: 'flame', spit: 'spit' }, DIE_SFX = { bone: 'bones', golem: 'rockCrumble', cog: 'gears', cannon: 'rockCrumble', bat: 'squeak', imp: 'squeak', drake: 'roar', rhino: 'roar' };
const FOES = { rookie: 'Rookie', challenger: 'Challenger', champion: 'Champion', legend: 'Legend' };
const TRAUMA = { golem: 0.32, cog: 0.4, rhino: 0.24, knight: 0.06, whirl: 0.12 };

export class Battle {
  constructor(ctx, { decks, level = 'challenger', level0 = null, demo = false, seed = (Math.random() * 1e9) | 0 }) {
    Object.assign(this, ctx); this.demo = demo; this.level = level; this.decks = decks; const rate = LEVELS[level].rate ?? 1; this.s = createGame({ seed, decks, rates: [1, demo ? 1 : rate] });
    this.bots = [new Bot(1, level)]; if (demo || level0) this.bots.push(new Bot(0, level0 || level)); this.views = new Map(); this.dying = []; this.proj = new Map(); this.towers = {}; this.acc = 0; this.time = 0; this.scale = 1; this.slow = 0; this.run = demo; this.paused = false; this.done = false; this.dmg = [0, 0]; this.aim = null; this.count = null; this.lastTick = 0; this.sorted = []; this.hpOut = []; this.hintAt = 0; this.emoteAt = 20;
    for (const e of this.s.ents) if (e.kind === 'tower') { const t = createTower(e.type, e.team); t.group.position.set(e.x, 0, e.z); this.stage.scene.add(t.group); this.towers[e.id] = { t, e, frost: 0, key: e.slot + e.team, seen: 0 }; }
  }
  sfx(n, x = 0, vol = 1, rate = 1) { if (!this.demo) this.audio.sfx(n, { x: pan(x), vol, rate }); }

  // ---------- flow
  intro() {
    const { ui, director, audio } = this; ui.lock?.(false); ui.battleStart({ level: this.level, names: ['You', FOES[this.level]] }); audio.music('battle'); audio.intensity(0); this.hud(true);
director.cut(director.near(0, -11.5, 0.5, 1.6)); director.go(director.near(0, -8.5, 0.56, 1.2), 1.5, t => t * t * (3 - 2 * t), () => director.toGame(1.9));
    for (const k in this.towers) { const { t, e } = this.towers[k]; if (e.team === 1) setTimeout(() => t.celebrate(1.6), 250); } this.arena.cheer(0, 1); this.arena.cheer(1, 1); this.sfx('cheer'); this.count = { t: 0, n: 0 };
  }
  countdown(dt) {
    const c = this.count; c.t += dt; const at = [1.5, 2.2, 2.9, 3.6]; while (c.n < 4 && c.t >= at[c.n]) { const n = c.n++; if (n < 3) { this.ui.banner(String(3 - n), '', 'count'); this.sfx('count'); } else { this.ui.banner('Battle!', '', 'go'); this.sfx('go'); this.run = true; this.count = null; this.arena.cheer(0, 0.7); this.arena.cheer(1, 0.7); break; } }
  }
  pause(p) { this.paused = p; }

  // ---------- player input
  dragStart(i) { if (this.done) return; const id = this.s.players[0].hand[i]; if (!id) return; this.clearAim(); this.aim = { i, id, ghost: null, at: null }; this.sfx('cardPick'); if (CARDS[id].kind !== 'spell') this.fx.showZone({ team: 0, pocketL: !towerOf(this.s, 1, 'L'), pocketR: !towerOf(this.s, 1, 'R') }); }
  spot(px, py) { const p = this.director.ground(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2, v); return snapPlace(this.s, 0, this.aim.id, p.x, p.z, 60); }
  dragMove(i, px, py, over) {
    const a = this.aim; if (!a || a.i !== i || this.done) return; const id = this.s.players[0].hand[i]; if (id !== a.id) return this.clearAim(); const q = over ? this.spot(px, py) : null; a.at = q; if (!q) { this.fx.showTarget(null); a.ghost?.dispose(); a.ghost = null; return; }
    const c = CARDS[id], ok = this.s.players[0].elixir >= c.cost; a.ok = ok; if (c.kind === 'spell') this.fx.showTarget({ x: q.x, z: q.z, r: SPELLS[c.spell].radius, ok, spell: true, team: 0 }); else { a.ghost ||= new Ghost(this.factory, c.unit, 0, c.form); const u = UNITS[c.unit]; this.fx.showTarget({ x: q.x, z: q.z, r: c.kind === 'building' ? u.range + u.r : Math.max(0.75, ...c.form.map(f => Math.hypot(...f) + u.r)), ok, spell: false, team: 0 }); }
  }
  dragEnd(i, px, py, over) {
    const a = this.aim; if (!a || a.i !== i || this.done || !over) { this.clearAim(); return false; } const q = this.spot(px, py), c = CARDS[a.id], s = this.s; this.clearAim(); if (!this.run) { this.ui.toast('Wait for the horn'); return false; }
    if (s.players[0].elixir < c.cost) { this.ui.toast('Not enough elixir'); this.sfx('cardBad'); return false; } if (!q || !playCard(s, 0, i, q.x, q.z)) { this.sfx('cardBad'); return false; } this.sfx('cardDrop'); this.ui.played(i); this.flush(); return true;
  }
  dragCancel() { this.clearAim(); }
  clearAim() { this.aim?.ghost?.dispose(); this.aim = null; this.fx.showZone(null); this.fx.showTarget(null); }
  emote(id) { this.ui.emote(0, id); this.sfx('click'); if (Math.random() < 0.6 && !this.done) setTimeout(() => !this.gone && this.foeEmote(id === 'cry' ? 'laugh' : pick(['laugh', 'angry', 'thumbs'])), 900 + Math.random() * 1200); }
  foeEmote(id) { if (this.time - (this.lastFoe ?? -9) < 6) return; this.lastFoe = this.time; this.ui.emote(1, id); }

  // ---------- helpers
  anchor(id, out, h = 0.62) { const w = this.views.get(id); if (w) return out.set(w.x, w.y + (w.meta.fly ? 0 : (w.meta.h || 1.8) * h * 0.8), w.z); const t = this.towers[id]; if (t) return out.set(t.e.x, 2.3, t.e.z); return null; }
  muzzle(id, out) { const t = this.towers[id]; if (t) return t.t.muzzle ? t.t.muzzle(out) : out.set(t.e.x, TOWERS[t.e.type].h, t.e.z); const w = this.views.get(id); if (!w) return null; w.bonePos('tip', out, 0.5, 1.1); return out; }
  shake(k) { if (!this.demo) this.director.shake(k); }

  // ---------- simulation events
  flush() { const ev = this.s.events; for (let i = 0; i < ev.length; i++) this.on(ev[i]); ev.length = 0; }
  on(e) {
    const { fx, views, ui, arena, s } = this;
    switch (e.t) {
      case 'play': { const c = CARDS[e.card]; if (c.kind !== 'spell') { const u = UNITS[c.unit]; fx.deployClock('c' + (this.cid = (this.cid || 0) + 1), e.x, e.z, Math.max(0.8, ...c.form.map(f => Math.hypot(...f) + u.r)), e.team, 1); } break; }
      case 'spawn': { const o = s.byId.get(e.id); if (!o) break; const w = new UnitView(this.factory, o); views.set(e.id, w); if (!(o.delay > 0)) w.startDrop(); break; }
      case 'drop': views.get(e.id)?.startDrop(); break;
      case 'ready': views.get(e.id)?.jolt(1.6); break;
      case 'atk': { this.towers[e.id]?.t.windup(e.wind); const w = views.get(e.id); if (w) { w.attack(e.wind); if (ATK_SFX[w.type]) this.sfx(ATK_SFX[w.type], w.x, 0.35, 1.1); } break; }
      case 'shoot': {
        const a = this.muzzle(e.id, new V3()), p = s.projs.find(q => q.id === e.pid); if (!a || !p) break; const b = this.anchor(e.target, new V3()) || new V3(p.tx, 0.8, p.tz), dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; const t = this.towers[e.id]; if (t) t.t.fire();
        const arc = { arrow: 0.05, leafarrow: 0.07, ball: 0.12, flame: 0.04, slug: 0, spit: 0.05 }[e.type] * l; this.proj.set(e.pid, { p, a, b: b.clone(), arc, ox: a.x - p.x, oz: a.z - p.z, target: e.target, px: p.x, pz: p.z }); fx.projStart(e.pid, e.type, e.team, a.x, a.y, a.z); fx.muzzle(e.type, a.x, a.y, a.z, dx / l, dz / l, e.team); this.sfx(t?.e.type === 'king' ? 'bigcannon' : SHOT_SFX[e.type], a.x, t ? 0.45 : 0.6); break;
      }
      case 'impact': { const q = this.proj.get(e.pid); this.proj.delete(e.pid); fx.projEnd(e.pid); const y = this.anchor(e.target, v)?.y ?? groundY(e.x, e.z) + 0.4; fx.impact(e.type, e.x, e.splash ? Math.max(0.4, y - 0.4) : y, e.z, e.team, e.splash); if (e.splash) this.sfx('smash', e.x, 0.3, 1.4); break; }
      case 'melee': { const w = views.get(e.id), h = this.anchor(e.target, v); if (!w) break; const smash = HIT_SFX[w.type] === 'smash', dx = Math.sin(w.e.dir), dz = Math.cos(w.e.dir); if (h) { const r = this.towers[e.target] ? 1.3 : 0.25; fx.melee(smash ? 'smash' : 'slash', h.x - dx * r, clamp(h.y, 0.5, 1.6), h.z - dz * r, w.team, dx, dz); } if (!smash) fx.swoosh(w.x, w.y + (w.meta.h || 1.8) * 0.45, w.z, w.e.dir, { knight: 1.35, imp: 0.85, bone: 0.8 }[w.type] || 1, 2.1, w.team, 'slash'); else if (w.type === 'cog') fx.swoosh(w.x, w.y + 1.2, w.z, w.e.dir, 1.7, 2.4, w.team, 'smash'); if (TRAUMA[w.type]) this.shake(TRAUMA[w.type]); this.sfx(HIT_SFX[w.type] || 'hit', w.x, smash ? 0.9 : 0.5); break; }
      case 'spin': fx.spin(e.x, e.z, e.r, views.get(e.id)?.team || 0); this.shake(0.12); this.sfx('spin', e.x, 0.7); break;
      case 'chain': { const o = this.muzzle(e.id, new V3()); const pts = o ? [{ x: o.x, y: o.y, z: o.z }] : []; for (const [x, z, fly, tower] of e.at) pts.push({ x, y: tower ? 2.6 : fly ? 2.3 : 0.95, z }); if (pts.length > 1) fx.chain(pts, e.team); this.shake(0.1); this.sfx('chain', e.at[0]?.[0] || 0, 0.8); break; }
      case 'cast': fx.cast(e.type, e.team, e.x, e.z, e.delay); if (e.type === 'meteor') this.sfx('meteorFall', e.x); else if (e.type === 'arrows') this.sfx('arrowsFly', e.x); break;
      case 'blast': fx.blast(e.type, e.team, e.x, e.z, e.wave); if (e.type === 'meteor') { this.shake(0.95); this.sfx('meteorHit', e.x); if (!this.demo) this.hitstop(0.06); } else if (e.type === 'arrows') { this.shake(0.16); this.sfx('arrowsHit', e.x, 0.8); } else { this.shake(0.3); this.sfx('freeze', e.x); } break;
      case 'thaw': { const w = views.get(e.id); if (w) { w.jolt(3); this.sfx('thaw', w.x, 0.5); } break; }
      case 'hurt': {
        const w = views.get(e.id), k = clamp(e.dmg / 260, 0.25, 1); if (typeof e.by === 'number' && e.kind !== 'decay') { const tm = w ? w.team : this.towers[e.id]?.e.team; if (tm !== undefined) this.dmg[1 - tm] += e.dmg; } if (w) { if (e.kind !== 'decay') { w.hurt(k); if (w.team === 0 || Math.random() < 0.5) this.sfx('hit', w.x, 0.22 + k * 0.3); } }
        else { const t = this.towers[e.id]; if (t) { t.t.hit(k); t.t.setHealth(clamp(t.e.hp / t.e.maxHp)); t.seen = this.time; this.sfx('towerHit', t.e.x, 0.3 + k * 0.35); if (t.e.team === 0 && this.time - this.hintAt > 9 && t.e.hp / t.e.maxHp < 0.4) { this.hintAt = this.time; arena.cheer(1, 0.4); this.sfx('gasp', 0, 0.6); } } } break;
      }
      case 'die': {
        if (e.kind === 'tower') { this.fall(e); break; } const w = views.get(e.id); if (!w) break; views.delete(e.id); w.e = { ...w.e, x: w.e.x, z: w.e.z, moving: false, freeze: 0 }; const kx = (Math.random() - 0.5) * 1.5, back = w.team ? -1.6 : 1.6; w.die(kx, back); this.dying.push(w); if (!w.shown) break;
        fx.death(e.type, w.x, w.y + (w.meta.h || 1.5) * 0.4, w.z, e.team, { golem: 1.8, rhino: 1.4, drake: 1.2, cannon: 1.3, cog: 1.2, bone: 0.6, imp: 0.7, bat: 0.8 }[e.type] || 1); this.sfx(DIE_SFX[e.type] || 'poof', w.x, HEAVY[e.type] ? 0.9 : 0.45); if (e.type === 'golem') this.shake(0.5); break;
      }
      case 'crown': if (!this.demo) { ui.crowns(e.team, s.crowns[e.team]); if (!e.king) ui.banner(e.team ? 'Tower lost' : 'Tower down!', '', e.team ? 'lost' : 'crown'); setTimeout(() => !this.gone && this.sfx('crown'), 450); } arena.cheer(e.team, 1); fx.crown(e.x, 3.2, e.z, e.team); break;
      case 'wake': { const t = this.towers[e.id]; if (t) { t.t.wake(); t.seen = this.time; this.sfx('kingWake', 0, 0.9); this.shake(0.2); } break; }
      case 'jump': { const w = views.get(e.id); w?.jolt(2.5); this.sfx('whoosh', w?.x, 0.6, 0.8); break; }
      case 'land': { const w = views.get(e.id); if (w) { w.sq = -0.3; fx.dust(w.x, w.z, 1.4); this.shake(0.2); this.sfx('deployHeavy', w.x, 0.5); } break; }
      case 'double': if (!this.demo) { ui.banner('Double elixir', 'One minute left', 'elixir'); this.sfx('doubleElixir'); this.audio.intensity(1); arena.cheer(0, 0.6); arena.cheer(1, 0.6); } break;
      case 'triple': if (!this.demo) { ui.banner('Triple elixir', 'Final minute', 'elixir'); this.sfx('doubleElixir', 0, 1, 1.12); } break;
      case 'overtime': if (!this.demo) { ui.banner('Overtime', 'Next tower wins', 'overtime'); this.sfx('overtime'); this.audio.intensity(2); } arena.setMood('overtime'); arena.cheer(0, 1); arena.cheer(1, 1); break;
      case 'over': this.finish(e); break;
    }
  }
  hitstop(t) { this.stop = Math.max(this.stop || 0, t); }
  fall(e) {
    const k = this.towers[e.id]; if (!k || k.t.collapsed) return; k.t.setHealth(0); k.t.collapse(); this.fx.rubble(e.x, e.z, e.type, e.team); this.shake(e.type === 'king' ? 1.2 : 0.9); this.sfx('towerFall', e.x); this.sfx('gasp', 0, 0.7); if (this.demo) return; this.slow = e.type === 'king' ? 1.7 : 0.85; this.slowK = e.type === 'king' ? 0.22 : 0.32;
    if (e.type === 'king') this.director.go(this.director.near(0, e.z * 0.86, 0.5, 1.4), 0.8, easeOut);
    for (const j in this.towers) { const o = this.towers[j]; if (o === k || o.e.dead) continue; if (o.e.team === e.team) o.t.sulk(2); else o.t.celebrate(2.6); }
  }
  finish(e) {
    const took = Math.round(this.s.time); this.done = true; this.clearAim(); this.ui.lock?.(!this.demo); const { director, ui, audio, arena } = this, win = e.winner; if (this.demo) return; audio.music(null); if (e.reason === 'time' || e.reason === 'tiebreak' || win < 0) ui.banner(win < 0 ? 'Draw' : 'Time!', '', 'over');
    for (const k in this.towers) { const o = this.towers[k]; if (o.e.dead) continue; if (o.e.team === win) o.t.celebrate(9); else o.t.sulk(9); } if (win >= 0) { arena.cheer(win, 1.2); }
    if (win >= 0 && e.reason !== 'king') setTimeout(() => !this.gone && director.go(director.near(0, win ? -11 : 11, 0.55, 1.4), 2.2), 700);
    setTimeout(() => { if (this.gone) return; audio.music(win === 0 ? 'victory' : win === 1 ? 'defeat' : 'draw'); this.key.show(win === 0 ? 'win' : win === 1 ? 'lose' : 'title', { blur: win < 0 ? 0.5 : 0, dim: 0.12 }); }, 2700);
    if (win === 0) for (let i = 0; i < 5; i++) setTimeout(() => { if (this.gone) return; this.fx.confetti((Math.random() - 0.5) * 9, 6 + Math.random() * 2, 11 + Math.random() * 3, 0); this.arena.cheer(0, 1.2); }, 500 + i * 450);
    setTimeout(() => { if (this.gone) return; const s = this.s, r = { winner: win, crowns: s.crowns.slice(), reason: e.reason, level: this.level, stats: { time: took, cards: s.players[0].played, elixir: s.players[0].spent, damage: Math.round(this.dmg[0]) } }; ui.show('result'); ui.result(r); this.onResult?.(r); }, 3400);
  }

  // ---------- frame
  update(rdt) {
    if (this.paused) return; const s = this.s; if (this.count) this.countdown(rdt); let k = 1; if (this.slow > 0) { this.slow -= rdt; k = this.slow > 0.25 ? this.slowK : this.slowK + (1 - this.slowK) * (1 - this.slow / 0.25); } if (this.stop > 0) { this.stop -= rdt; k = 0.02; } this.scale = clamp(k, 0.02, 1); const dt = rdt * this.scale; this.time += dt;
    if (this.run) { this.acc += dt; let n = 0; while (this.acc >= TICK && n++ < 6) { this.acc -= TICK; for (const w of this.views.values()) w.tick(); for (const q of this.proj.values()) { q.px = q.p.x; q.pz = q.p.z; } step(s); if (!s.over) for (const b of this.bots) b.update(s, TICK, this.demo ? 1.2 : 2.5); this.flush(); } if (n >= 6) this.acc = 0; }
    const al = this.run ? clamp(this.acc / TICK) : 1; this.frame(dt, al); return dt;
  }
  frame(dt, al) {
    const { fx, overlays: O } = this; O.begin(); const hooks = this.hooks ||= { step: w => { fx.dust(w.x, w.z, w.meta.dust); if (HEAVY[w.type]) { this.sfx('step', w.x, 0.5); if (w.type === 'golem') this.shake(0.12); } }, land: w => { const h = HEAVY[w.type]; fx.deployDrop(w.x, groundY(w.x, w.z), w.z, w.e.r * (h ? 1.9 : 1.6), w.team); this.sfx(h ? 'deployHeavy' : 'deploy', w.x, h ? 1 : 0.55); if (h) this.shake(0.35); } };
    for (const w of this.views.values()) {
      w.update(dt, al, hooks); if (!w.shown) continue; const e = w.e, r = e.r, a = w.drop >= 0 && w.drop < 0.24 ? w.drop / 0.24 : 1; O.ring(w.x, groundY(w.x, w.z), w.z, r * (w.meta.fly ? 1.15 : 1.35), w.team, a * (w.meta.fly ? 0.7 : 1));
      const hp = e.hp / e.maxHp, big = e.maxHp > 900 || e.kind === 'building', y = w.y + (w.meta.h || 1.8) * w.scale + (w.meta.fly ? 0.15 : 0.32) - (w.meta.fly || 0) * 0; if (e.hp > 0 && (hp < 0.999 || (big && e.deploy > 0))) O.bar(w.x, y, w.z, big ? 1.6 : 1.15, clamp(hp), w.lagHp, w.team, a);
    }
    for (let i = this.dying.length; i--;) if (this.dying[i].update(dt, 1, hooks) === false) { this.dying[i].dispose(); this.dying.splice(i, 1); }
    for (const [pid, q] of this.proj) { const p = q.p, x = q.px + (p.x - q.px) * al, z = q.pz + (p.z - q.pz) * al, d = Math.hypot(p.tx - x, p.tz - z), u = clamp(1 - d / p.d0); this.anchor(q.target, q.b); fx.projMove(pid, x + q.ox * (1 - u), q.a.y + (q.b.y - q.a.y) * u + Math.sin(u * Math.PI) * q.arc, z + q.oz * (1 - u)); }
    for (const k in this.towers) { const o = this.towers[k], e = o.e; if (!e.dead && e.target) { const t = this.s.byId.get(e.target); if (t && !t.dead) o.t.aim(Math.atan2(t.x - e.x, t.z - e.z)); } o.frost += ((e.freeze > 0 && !e.dead ? 1 : 0) - o.frost) * Math.min(1, dt * 9); if (o.t.u?.uFrost) o.t.u.uFrost.value = o.frost < 0.01 ? 0 : o.frost; if (!e.dead && !(e.freeze > 0)) { const f = e.hp / e.maxHp; if (f < 0.55) { o.smoke = (o.smoke || 0) - dt; if (o.smoke <= 0) { o.smoke = 0.16 + f * 0.5; const a = Math.random() * 6.28, r = e.type === 'king' ? 1.3 : 0.9; fx.smoulder(e.x + Math.cos(a) * r, (e.type === 'king' ? 3 : 2.6) + Math.random(), e.z + Math.sin(a) * r * 0.6, 1 - f / 0.55); } } } o.t.update(e.freeze > 0 && !e.dead ? dt * 0.02 : dt, this.time); }
    if (this.aim?.ghost && this.aim.at) this.aim.ghost.update(dt, this.aim.at.x, this.aim.at.z, this.aim.ok); O.end();
  }
  hud(first) {
    const { ui, s } = this, p = s.players[0]; ui.hand({ cards: p.hand, next: p.queue[0], elixir: p.elixir, mult: elixirMult(s) }); ui.timer(Math.max(0, s.left), s.phase, elixirMult(s)); if (p.elixir >= 9.99) { if (!this.full) this.sfx('elixirFull', 0, 0.5); this.full = true; } else this.full = false;
    if (this.run && !this.hinted && s.time > 6) { this.hinted = true; if (!p.played) ui.toast('Drag a card onto your half of the arena'); }
    if (this.run && !s.over && s.left < 10.05) { const n = Math.ceil(s.left); if (n !== this.lastTick && n > 0) { this.lastTick = n; this.sfx('tick', 0, 0.8); if (n <= 5) ui.banner(String(n), '', 'tick'); } }
    if (this.aim) { const c = CARDS[this.aim.id]; if (this.aim.at) this.aim.ok = p.elixir >= c.cost; } const L = this.hpOut; let i = 0;
    for (const k in this.towers) { const o = this.towers[k], e = o.e, h = L[i++] ||= {}; h.key = o.key; h.team = e.team; h.king = e.type === 'king'; h.hp = Math.max(0, Math.ceil(e.hp)); h.frac = clamp(e.hp / e.maxHp); h.visible = !e.dead && e.hp > 0 && !this.done && (!h.king || e.awake || h.frac < 1); this.director.screen(e.x, h.king ? 6.6 : 5.9, e.z, innerWidth, innerHeight, h); } ui.towerHp(L);
  }
  dispose() { this.gone = true; this.clearAim(); for (const w of this.views.values()) w.dispose(); for (const w of this.dying) w.dispose(); for (const k in this.towers) { const g = this.towers[k].t; this.stage.scene.remove(g.group); g.dispose?.(); } this.fx.clear(); this.overlays.begin(); this.overlays.end(); this.arena.setMood('day'); this.views.clear(); }
}
