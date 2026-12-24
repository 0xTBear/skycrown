// Application shell: streaming the resource files, menus over living key art, matches, the main loop and automatic quality.
import { Stage, sharedTime } from './gfx/stage.js'; import { createArena, loadArena } from './gfx/arena.js'; import { FX } from './gfx/fx.js'; import { createAudio } from './audio/audio.js'; import { createUI } from './ui/ui.js'; import { loadModel } from './gfx/model.js'; import { setTowerAssets, createTower } from './gfx/towers.js'; import { KeyArt } from './gfx/keyart.js'; import { openFiles } from './load.js';
import { UnitFactory, Overlays } from './gfx/units.js'; import { Director } from './gfx/director.js'; import { Battle } from './game.js'; import { DECKS, UNITS, CARD_IDS } from './sim/data.js'; import { playCard } from './sim/sim.js';

const nap = () => new Promise(r => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); }), deckOf = d => (Array.isArray(d) ? d : d.cards || d.deck).slice(), presets = Object.values(DECKS).map(deckOf);
export async function start() {
  let game = null, last = 0, time = 0, busy = false, stage, arena, fx, director, factory, overlays, key, lastDeck = null, lastLevel = null, ready = false, live = false; const audio = createAudio(), q = new URLSearchParams(location.search), quality = q.get('q');
  const ui = createUI({
    battle: (level, deck) => begin(level, deck), rematch: () => begin(lastLevel, lastDeck), home: () => home(true), pause: p => { game?.pause(p); if (p) audio.suspend(); else audio.resume(); }, mute: m => audio.setMuted(m), uiSound: n => audio.sfx(n), emote: id => game?.emote(id),
    dragStart: i => game?.dragStart(i), dragMove: (i, x, y, over) => game?.dragMove(i, x, y, over), dragEnd: (i, x, y, over) => !!game?.dragEnd(i, x, y, over), dragCancel: i => game?.dragCancel(i), screen: s => { if (!key) return; if (s === 'home') key.look(0, 0); else if (s === 'deck') key.look(0.9, 0.42); },
  });
  if (!document.createElement('canvas').getContext('webgl2')) { ui.fatal(); return; }
  let first = true; const wake = () => { if (!game?.paused) audio.unlock(); if (first) { first = false; if (!game) audio.music('menu'); } }; for (const n of ['pointerdown', 'keydown']) addEventListener(n, wake, { capture: true, passive: true });
  ui.loading(0.01, 'Opening the sky gates'); const mobile = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 600; stage = new Stage(document.getElementById('gl'), { quality: quality || (mobile ? 'medium' : 'high') });
  const LABEL = [[0, 'Opening the sky gates'], [0.25, 'Waking the heroes'], [0.55, 'Raising the arena'], [0.8, 'Lighting the lanterns']]; const files = await openFiles(f => { if (ready) return; let l = ''; for (const [a, t] of LABEL) if (f >= a) l = t; ui.loading(0.02 + f * 0.86, l); }, mobile), cfg = files.list, get = files.get;
  factory = new UnitFactory(stage.scene); overlays = new Overlays(stage.scene); director = new Director(stage.camera); key = new KeyArt(stage, get, cfg.key || {});
  const resize = () => { const w = innerWidth, h = innerHeight, cap = stage.quality === 'high' ? 4.6e6 : 2.4e6, d = Math.min(devicePixelRatio || 1, 2, Math.sqrt(cap / (w * h))); stage.resize(w, h, d); director.fit(w, h, ui.safeRect()); key.resize(); }; addEventListener('resize', resize); resize(); requestAnimationFrame(t => { last = t; requestAnimationFrame(frame); });
  await key.show('title', { now: true }); document.documentElement.classList.add('art'); // the loading screen sits on the title painting from here on
  const M = {}, names = cfg.models, art = {}; const [kit] = await Promise.all([loadArena(get, cfg.arena), ...names.map(async n => { M[n] = await loadModel('u/' + n, get); }), ...CARD_IDS.map(async id => { art[id] = URL.createObjectURL(await get(`cards/${id}.webp`)); })]);
  for (const n of [...Object.keys(UNITS), 'king', 'guard', 'guard_tower', 'king_tower']) M[n] ||= M[cfg.stand] || (() => { throw new Error('missing model ' + n); })();
  for (const n in UNITS) factory.add(n, M[n]); factory.add('king', M.king); factory.add('guard', M.guard); setTowerAssets(M); ui.setArt(art); ui.loading(0.9, 'Lighting the lanterns'); await nap(); arena = createArena(stage, { kit }); fx = new FX(stage); await Promise.race([fx.ready, new Promise(r => setTimeout(r, 8000))]); fx.onShake = k => { if (game) director.shake(k); }; 
  ui.loading(0.94, 'Opening the gates'); await nap(); for (const t in UNITS) for (const team of [0, 1]) factory.warm(t, team, t === 'bone' ? 13 : t === 'imp' || t === 'bat' ? 3 : t === 'archer' ? 2 : 1); const ctx = { stage, arena, fx, audio, ui, director, factory, overlays, key };

  function swap(make) { game?.dispose(); game = make(); live = !!game; window.__game = game; }
  function home(show) { if (busy) return; const go = () => { swap(() => null); key.show('title', { now: true }); audio.music('menu'); if (show) ui.show('home'); }; if (!show) return go(); busy = true; ui.wipe(go).finally(() => { busy = false; }); }
  function begin(level, deck) { if (busy) return; busy = true; lastLevel = level; lastDeck = deck.slice(); audio.unlock(); const foe = deckOf(presets[Math.random() * presets.length | 0]); ui.wipe(() => { swap(() => new Battle(ctx, { decks: [deck.slice(), foe], level })); key.hide(true); ui.show('battle'); director.fit(innerWidth, innerHeight, ui.safeRect()); game.intro(); }).finally(() => { busy = false; }); }

  // ---------- loop
  let acc = 0, frames = 0, slowN = 0; const STEPS = [1, 0.85, 0.72, 0.6]; let stepI = 0;
  function frame(now) { requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; if (document.hidden || window.__hold) return; if (ready) tune(raw); tickAll(Math.min(raw, 0.05)); }
  function tickAll(dt) {
    if (live) { const paused = game.paused; time += paused ? 0 : dt; sharedTime.value = time; const sdt = paused ? 0 : game.update(dt) ?? 0; director.update(paused ? 0 : dt, time); if (!paused) game.hud(); arena.update(paused ? 0 : dt, time, stage.camera); fx.update(sdt, time, stage.camera); if (!key.solid) stage.render(); }
    key.render(dt);
  }
  function tune(raw) { if (quality || raw > 0.25) return; acc += raw; if (++frames < 50) return; const ms = acc / frames * 1000; acc = frames = 0; if (ms > 21) slowN++; else slowN = Math.max(0, slowN - 1); if (slowN >= 2) { slowN = 0; if (stepI < STEPS.length - 1) { stage.scale = STEPS[++stepI]; resize(); } else if (stage.quality !== 'low') { const n = stage.quality === 'high' ? 'medium' : 'low'; stage.setQuality(n); arena.setQuality(n); fx.setQuality?.(n); stepI = 0; stage.scale = 1; resize(); } } }
  addEventListener('visibilitychange', () => { if (document.hidden) { if (game && !game.done && !game.paused) ui.pause(true); audio.suspend(); } else if (!game?.paused) audio.resume(); });
  // compile every shader before the first battle: one unit of each kind, both keeps, all lights
  const tmp = []; for (const t of [...Object.keys(UNITS)]) { const u = factory.get(t, 0); u.mesh.position.set(0, -500, 0); tmp.push(u); } const tw = createTower('guard', 0); tw.group.position.y = -500; stage.scene.add(tw.group); try { await Promise.race([stage.renderer.compileAsync(stage.scene, stage.camera), new Promise(r => setTimeout(r, 8000))]); } catch { } director.cut(director.game); director.mode = 'game'; director.update(0, 0); arena.update(0, 0, stage.camera); stage.render(); for (const u of tmp) factory.put(u); stage.scene.remove(tw.group); tw.dispose();
  home(false); ready = true; ui.ready(); setTimeout(() => key.ahead('win', 'lose'), 2500); // the result paintings arrive while the player is still choosing a deck
  window.__sky = { play: playCard, ui, stage, arena, fx, director, factory, audio, overlays, key, M, get game() { return game; }, begin, home, hold(b) { window.__hold = b; }, tick: tickAll, run(sec, dt = 1 / 30) { window.__hold = true; for (let i = 0; i < Math.round(sec / dt); i++) { time += dt; sharedTime.value = time; if (!game) continue; const s = game.update(dt) ?? 0; director.update(dt, time); game.hud(); arena.update(dt, time, stage.camera); fx.update(s, time, stage.camera); } if (game) stage.render(); key.render(1 / 60); } }; window.__ready = true;
}
