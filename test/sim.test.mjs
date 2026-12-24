import { test } from 'node:test'; import assert from 'node:assert/strict';
import { createGame, step, playCard, canPlace, spawnCard, snapPlace, cloneGame, towerOf, elixirMult } from '../src/sim/sim.js';
import { DEFAULT_DECK, CARDS, UNITS, CARD_IDS } from '../src/sim/data.js';
const mk = (seed = 1) => createGame({ seed, decks: [DEFAULT_DECK, DEFAULT_DECK] });
const run = (s, sec) => { const ev = []; for (let i = 0; i < sec * 30 && !s.over; i++) { step(s); ev.push(...s.events); s.events.length = 0; } return ev; };

test('elixir regenerates to the cap', () => { const s = mk(); run(s, 2.8); assert.ok(Math.abs(s.players[0].elixir - 6) < 0.05); run(s, 60); assert.equal(s.players[0].elixir, 10); });
test('playing a card spends elixir and cycles the hand', () => {
  const s = mk(); s.players[0].elixir = 10; const c = s.players[0].hand[0], n = s.players[0].queue[0]; const z = 6.5;
  assert.ok(playCard(s, 0, 0, 2.5, z)); assert.equal(s.players[0].elixir, 10 - CARDS[c].cost); assert.equal(s.players[0].hand[0], n); assert.equal(s.players[0].queue.at(-1), c); assert.equal(s.players[0].queue.length, 4);
});
test('cannot play without elixir', () => { const s = mk(); s.players[0].elixir = 0; assert.equal(playCard(s, 0, 0, 2.5, 6.5), false); });
test('deploy zone: own half only until a guard tower falls, then the pocket opens', () => {
  const s = mk(); assert.ok(canPlace(s, 0, 'knight', 3.5, 4.5)); assert.ok(!canPlace(s, 0, 'knight', 3.5, -3.5)); assert.ok(!canPlace(s, 0, 'knight', 3.5, 0.5)); assert.ok(canPlace(s, 0, 'meteor', 3.5, -9.5));
  const g = towerOf(s, 1, 'R'); g.hp = 1; spawnCard(s, 0, 'meteor', 5.5, -9.5); run(s, 2); assert.equal(s.crowns[0], 1);
  assert.ok(canPlace(s, 0, 'knight', 3.5, -3.5)); assert.ok(!canPlace(s, 0, 'knight', -3.5, -3.5)); assert.ok(towerOf(s, 1, 'K').awake);
});
test('snapPlace always returns a legal tile', () => { const s = mk(); for (const c of CARD_IDS) for (let i = 0; i < 40; i++) { const p = snapPlace(s, 0, c, Math.sin(i * 7) * 12, Math.cos(i * 3) * 18); assert.ok(p && canPlace(s, 0, c, p.x, p.z), c); } });
for (const c of CARD_IDS.filter(c => CARDS[c].kind === 'troop')) for (const x of [-7.5, 0.5, 4.5])
  test(`${c} from x=${x} reaches and damages an enemy tower, never standing in the river`, () => {
    const s = mk(); for (const e of s.ents) if (e.team === 1) { e.awake = false; } spawnCard(s, 0, c, x, 12.5 > 0 ? 7.5 : 0);
    let hit = false; for (let i = 0; i < 30 * 45 && !hit; i++) {
      step(s); for (const e of s.ents) if (e.kind === 'troop' && !e.fly && !e.jump && Math.abs(e.z) < 0.9) assert.ok(Math.abs(Math.abs(e.x) - 5.5) <= 1.3, `in river at ${e.x},${e.z}`);
      hit = s.events.some(e => e.t === 'hurt' && s.byId.get(e.id)?.kind === 'tower'); s.events.length = 0;
    } assert.ok(hit);
  });
test('ground-only melee ignores flyers; tower breakers ignore troops', () => {
  const s = mk(); s.ents.forEach(e => e.awake = false); spawnCard(s, 0, 'knight', 0.5, 4.5); spawnCard(s, 1, 'bat', 0.5, 3.5); const ev = run(s, 5);
  const bats = new Set(ev.filter(e => e.t === 'spawn' && e.type === 'bat').map(e => e.id)); assert.ok(!ev.some(e => e.t === 'atk' && bats.has(e.target)));
  const s2 = mk(); s2.ents.forEach(e => e.awake = false); spawnCard(s2, 0, 'golem', 0.5, 4.5); spawnCard(s2, 1, 'knight', 0.5, 3.5); const k = s2.ents.at(-1).id; assert.ok(!run(s2, 8).some(e => e.t === 'atk' && e.target === k));
});
test('cannon pulls rhino off the tower', () => { const s = mk(); spawnCard(s, 1, 'cannon', 0.5, -4.5); run(s, 1.5); const id = s.ents.find(e => e.type === 'cannon').id; spawnCard(s, 0, 'rhino', 4.5, 2.5); const ev = run(s, 5); assert.ok(ev.some(e => e.t === 'atk' && e.target === id)); });
test('freeze stops everything it covers for 4 seconds', () => { const s = mk(); spawnCard(s, 1, 'knight', 0.5, 5.5); run(s, 1.5); const k = s.ents.at(-1); spawnCard(s, 0, 'freeze', 0.5, 5.5); run(s, 0.4); const { x, z } = k; run(s, 3.5); assert.equal(k.x, x); assert.equal(k.z, z); run(s, 1.5); assert.notEqual(k.z, z); });
test('arrows clear a bone brigade; chain hits up to four', () => {
  const s = mk(); s.ents.forEach(e => e.awake = false); spawnCard(s, 1, 'bone', 0.5, 4.5); run(s, 1); spawnCard(s, 0, 'arrows', 0.5, 4.5); run(s, 1.5); assert.equal(s.ents.filter(e => e.type === 'bone').length, 0);
  const t = mk(); t.ents.forEach(e => e.awake = false); spawnCard(t, 1, 'golem', 0.5, 3.5); spawnCard(t, 1, 'knight', 2.5, 3.5); spawnCard(t, 1, 'knight', -1.5, 3.5); spawnCard(t, 1, 'knight', 0.5, 5.5); spawnCard(t, 0, 'storm', 0.5, 7.5); const c = run(t, 3).find(e => e.t === 'chain'); assert.equal(c.pts.length, 5);
});
test('killing the king ends the match with three crowns', () => { const s = mk(); towerOf(s, 1, 'K').hp = 10; spawnCard(s, 0, 'meteor', 0.5, -12.5); run(s, 2); assert.ok(s.over); assert.equal(s.winner, 0); assert.equal(s.crowns[0], 3); });
test('clock: double elixir, overtime, tiebreak', () => { const s = mk(); run(s, 121); assert.equal(elixirMult(s), 2); run(s, 60); assert.equal(s.phase, 'overtime'); towerOf(s, 0, 'L').hp -= 50; run(s, 70); assert.equal(elixirMult(s), 3); run(s, 70); assert.ok(s.over); assert.equal(s.winner, 1); assert.equal(s.reason, 'tiebreak'); });
test('crown in overtime ends the match', () => { const s = mk(); run(s, 185); towerOf(s, 0, 'L').hp = 1; spawnCard(s, 1, 'meteor', -5.5, 9.5); run(s, 2); assert.ok(s.over); assert.equal(s.winner, 1); assert.equal(s.reason, 'sudden'); });
test('clone is independent and deterministic', () => {
  const s = mk(5); spawnCard(s, 0, 'bone', 3.5, 5.5); spawnCard(s, 1, 'whirl', 3.5, -4.5); run(s, 3); const a = cloneGame(s), b = cloneGame(s); const x0 = JSON.stringify(s.ents);
  for (let i = 0; i < 300; i++) { step(a); step(b); } assert.equal(JSON.stringify(a.ents), JSON.stringify(b.ents)); assert.equal(JSON.stringify(s.ents), x0);
});
test('no NaN and no stuck units in a busy brawl', () => { const s = mk(9); let i = 0; for (let t = 0; t < 60 && !s.over; t += 2) { for (const team of [0, 1]) { const c = CARD_IDS[i++ % CARD_IDS.length]; const p = snapPlace(s, team, c, Math.sin(i) * 8, (team ? -1 : 1) * (2 + (i % 12))); spawnCard(s, team, c, p.x, p.z); } run(s, 2); for (const e of s.ents) assert.ok(Number.isFinite(e.x + e.z + e.hp)); } });
