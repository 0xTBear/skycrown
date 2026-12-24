// Skycrown UI: every screen, the battle HUD and card input. DOM only; the 3D scene lives underneath.
// createUI(handlers) returns the API described in CONTRACT.md. Extras are marked (extra) below.
import { CARDS, CARD_IDS, UNITS, SPELLS, DECKS, DEFAULT_DECK, SPELL_TOWER } from '../sim/data.js';
import { LEVELS } from '../sim/ai.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (cls, html = '', tag = 'div') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; if (tag === 'button') e.type = 'button'; return e; };
const use = (id, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wait = ms => new Promise(r => setTimeout(r, ms));
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('skycrown.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('skycrown.' + k, JSON.stringify(v)); } catch { /* sandboxed */ } } };
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const SPRING = 'cubic-bezier(.34,1.62,.6,1)', OUT = 'cubic-bezier(.16,.9,.3,1)';
/** One-shot animation. Uses the individual translate/scale/rotate properties so it never fights CSS transforms. */
const go = (e, kf, ms = 400, o = {}) => e.animate(kf, { duration: calm() ? Math.min(ms, 120) : ms, easing: OUT, fill: 'backwards', ...o, delay: calm() ? 0 : o.delay || 0 });
const popIn = (e, delay = 0, y = 26) => go(e, { opacity: [0, 1, 1], translate: [`0 ${y}px`, '0 0', '0 0'], scale: ['.7', '1.04', '1'] }, 460, { delay, easing: SPRING });

// ---------- lettering: layered, beveled SVG words ----------
const ADV = { 0: 69, 1: 42, 2: 66, 3: 60, 4: 64, 5: 59, 6: 67, 7: 57, 8: 64, 9: 67, ' ': 30, '!': 29, "'": 22, ',': 26, '-': 38, '.': 25, ':': 25, '?': 49, A: 72, B: 73, C: 79, D: 84, E: 67, F: 63, G: 86, H: 89, I: 42, J: 42, K: 82, L: 65, M: 97, N: 88, O: 90, P: 71, Q: 91, R: 79, S: 64, T: 70, U: 84, V: 72, W: 96, X: 77, Y: 73, Z: 67 };
/** Carved letters like the logo: ink outline, bronze depth, gold rim, bright face. The word moves as one piece. */
export function lettering(text, fill = 'gSun', arc = 0) {
  let x = 0; const L = [...text.toUpperCase()].map(c => { const w = ADV[c] ?? 70, m = x + w / 2; x += w + 3; return { c, m }; }), W = x - 3;
  for (const l of L) { l.m -= W / 2; const t = l.m / (W / 2 || 1); l.a = `translate(${l.m.toFixed(1)} ${(-arc * (1 - t * t)).toFixed(1)}) rotate(${(t * arc * .22).toFixed(2)})`; }
  const row = (attr, dy = 0) => `<g transform="translate(0 ${dy})" ${attr}>` + L.filter(l => l.c !== ' ').map(l => `<text transform="${l.a}" text-anchor="middle">${esc(l.c)}</text>`).join('') + '</g>', ink = (c, w) => `fill="${c}" stroke="${c}" stroke-width="${w}"`;
  return `<svg viewBox="${(-W / 2 - 18).toFixed(0)} ${-94 - arc} ${(W + 36).toFixed(0)} ${(130 + arc).toFixed(0)}" role="img" aria-label="${esc(text)}"><g font-family="Cinzel,Georgia,serif" font-weight="900" font-size="100" stroke-linejoin="round">`
    + row(ink('#0a1130', 21), 8) + row(ink('#0a1130', 21)) + row(ink('#6a3a0c', 10), 6) + row(ink('#8e5615', 10), 3) + row('fill="url(#gEdge)" stroke="url(#gEdge)" stroke-width="10"') + row('fill="#4a2405" stroke="#4a2405" stroke-width="3.2"') + row('fill="#fff"', -1.6) + row(`fill="url(#${fill})"`, .6) + '</g></svg>';
}

// ---------- cards ----------
const RAR = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };
const SHY = /(Iron|Grumble|Storm|Cog|Gloom)(heart|stone|caller|breaker|wings)/; // soft hyphens for narrow cards
let ART = {};
const img = id => `<img alt="" draggable="false" data-art="${id}"${ART[id] ? ` src="${ART[id]}"` : ' style="visibility:hidden"'}>`;
const cardHTML = (id, o = {}) => { const c = CARDS[id]; return `<div class="card r-${c.rarity}${o.name ? ' named' : ''}"><div class="rim"></div><div class="pic"><div class="sh"></div>${img(id)}${o.shade ? `<div class="shade"><div>${img(id)}</div></div>` : ''}<div class="gloss"></div>${o.name ? `<div class="name">${esc(c.name).replace(SHY, '$1\u00ad$2')}</div>` : ''}</div><div class="gem"></div><div class="cost"><svg><use href="#drop"/></svg><b>${c.cost}</b></div>${o.shade ? '<div class="flash"></div>' : ''}</div>`; };
const avgOf = d => (d.reduce((s, c) => s + CARDS[c].cost, 0) / d.length).toFixed(1);
const okDeck = d => Array.isArray(d) && d.length === 8 && new Set(d).size === 8 && d.every(c => CARDS[c]);
const U = c => c.unit && UNITS[c.unit];
export function deckHints(d) {
  const cs = d.map(c => CARDS[c]), us = cs.map(U).filter(Boolean), out = [], avg = +avgOf(d);
  const air = us.some(u => u.hits === 'all'), airSpell = d.includes('arrows') || d.includes('meteor');
  if (!air) out.push(airSpell ? 'Weak against air' : 'Nothing can hit air');
  if (!cs.some(c => c.kind === 'spell')) out.push('No spells');
  if (!us.some(u => u.hits === 'buildings')) out.push('No tower breaker');
  if (!us.some(u => u.splash || u.chain || u.spin) && !airSpell) out.push('Weak to swarms');
  if (avg > 4.1) out.push('Heavy deck');
  if (cs.filter(c => c.kind === 'spell').length === 3) out.push('Few troops');
  return out;
}
const TIPS = ['Break the enemy king tower to win at once.', 'Swarms fall to splash. Brutes fall to swarms.', 'Tower breakers ignore troops, so distract them with a Cannon Nest.', 'Elixir flows twice as fast in the last minute.', 'Freeze a tower while your troops hammer it.', 'Drop a tank in front and shooters behind it.', 'A full elixir bar is wasted elixir.', 'After a guard tower falls you can deploy deeper on that side.'];

const PIC = (document.documentElement.dataset.art || '').split(' ');
const EMO = { laugh: 'Laugh', angry: 'Angry', cry: 'Cry', thumbs: 'Thumbs up' };
const LVC = { rookie: ['rgba(120,220,110,.5)', '#5fae4a', '#2c6e35'], challenger: ['rgba(90,170,255,.5)', '#3f7fd8', '#214a9c'], champion: ['rgba(190,120,255,.5)', '#8c55cf', '#4c2a90'], legend: ['rgba(255,130,70,.55)', '#d9573f', '#8e2136'] };

export function createUI(h = {}) {
  const root = $('#ui'), S = n => h.uiSound?.(n), H = document.documentElement;
  const scr = { home: $('#home'), deck: $('#deck'), battle: $('#battle'), result: $('#result') };
  let screen = 'loading', deck = store.get('deck'), level = store.get('level', 'rookie'), muted = !!store.get('mute', false), names = ['You', 'Rookie'], paused = false, locked = false, shownAt = 0;
  if (!okDeck(deck)) deck = DEFAULT_DECK.slice(); if (!LEVELS[level]) level = 'rookie';

  // ---------- layout ----------
  let VW = 0, VH = 0, wide = false, cols = false; const memo = new Map();
  function resize() { VW = innerWidth; VH = innerHeight; wide = VW / VH > 1.2; H.classList.toggle('wide', wide); H.classList.toggle('short', wide && VH < 520); cols = VW / VH >= 1.42; H.classList.toggle('cols', cols); memo.clear(); }
  /** Layout box in viewport pixels, ignoring transforms and running animations. */
  function box(e) { let b = memo.get(e); if (b) return b; let x = 0, y = 0; for (let n = e; n && n !== root; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } b = { x, y, w: e.offsetWidth, h: e.offsetHeight }; if (b.w) memo.set(e, b); return b; }
  resize(); addEventListener('resize', () => { resize(); closePop(); }); addEventListener('orientationchange', () => setTimeout(resize, 250));

  // ---------- page guards ----------
  for (const t of ['contextmenu', 'gesturestart', 'dragstart', 'selectstart']) document.addEventListener(t, e => e.preventDefault());
  document.addEventListener('touchstart', () => {}, { passive: true }); // enables :active on iOS

  // ---------- screens ----------
  function show(name) {
    if (!scr[name]) return; const prev = screen; screen = name; shownAt = performance.now(); root.dataset.screen = name; memo.clear(); closePop(); closeModal(true);
    for (const k in scr) scr[k].classList.toggle('on', k === name);
    if (name !== 'battle') { cancelAll(); toggleEmotes(false); }
    if (prev === name) return;
    if (name === 'home') { drawMini(); drawLevels(); enterHome(); }
    if (name === 'deck') { drawDeck(); enterDeck(); }
    if (name === 'battle') enterBattle();
  }
  function enterHome() { popIn($('#home .logo'), 60, -60); $$('#home .tools .btn').forEach((b, i) => popIn(b, 160 + i * 60, -40)); $$('.lv').forEach((b, i) => popIn(b, 200 + i * 60, 40)); popIn($('#bBattle'), 420, 50); popIn($('.h-deck'), 300, 90); $$('#mini .card').forEach((c, i) => popIn(c, 420 + i * 35, 20)); }
  function enterDeck() { popIn($('.d-top'), 40, -50); popIn($('.d-mine'), 60, 40); popIn($('.d-coll'), 140, 60); $$('.d-bar .btn').forEach((b, i) => popIn(b, 260 + i * 60, 30)); $$('.cell .card').forEach((c, i) => popIn(c, 140 + i * 22, 18)); }
  function enterBattle() { go($('#score'), { translate: ['0 -140%', '0 8%', '0 0'] }, 620, { delay: 120 }); popIn($('#bPause'), 320, -40); popIn($('#bEmote'), 400, 40); go($('#hand'), { translate: ['0 130%', '0 -4%', '0 0'] }, 620, { delay: 60 }); }

  // ---------- home ----------
  const levels = $('#levels'); levels.innerHTML = Object.entries(LEVELS).map(([id, l]) => `<button type="button" class="lv" role="radio" data-lv="${id}" style="--lc:${LVC[id][0]};--la:${LVC[id][1]};--lb:${LVC[id][2]}"><svg aria-hidden="true"><use href="#lv-${id}"/></svg><span>${esc(l.name)}</span><small>${esc(l.note)}</small></button>`).join('') + '<div id="lvNote"></div>';
  function drawLevels(pop) { for (const b of $$('.lv')) { const on = b.dataset.lv === level; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; if (on && pop) go($('svg', b), { rotate: ['0deg', '-10deg', '8deg', '-3deg', '0deg'] }, 520); } const n = $('#lvNote'); n.textContent = LEVELS[level].note; if (pop) go(n, { opacity: [0, 1], translate: ['0 8px', '0 0'] }, 260); }
  function setLevel(id, focus) { if (level !== id) { level = id; store.set('level', id); S('cardPick'); h.levelChanged?.(id); } drawLevels(true); if (focus) $(`[data-lv=${id}]`).focus(); }
  levels.addEventListener('click', e => { const b = e.target.closest('.lv'); if (b) setLevel(b.dataset.lv); });
  levels.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d) { const k = Object.keys(LEVELS); setLevel(k[(k.indexOf(level) + d + k.length) % k.length], true); e.preventDefault(); } });
  function drawMini() { $('#mini').innerHTML = deck.map(id => cardHTML(id)).join(''); drawAvg(); }
  function drawAvg() { for (const b of $$('[data-avg]')) { const v = avgOf(deck); if (b.textContent !== v) { b.textContent = v; go(b.parentNode, { scale: ['1.4', '1'] }, 420, { easing: SPRING }); } } }

  // ---------- deck builder ----------
  let coll = [], sel = null, swapMode = false; const gDeck = $('#gDeck'), gColl = $('#gColl'), pop = $('#pop'), tip = $('#dTip'), hints = $('#hints');
  const byCost = (a, b) => CARDS[a].cost - CARDS[b].cost || CARD_IDS.indexOf(a) - CARD_IDS.indexOf(b);
  const cellHTML = id => `<div class="halo"></div><div class="mv">${cardHTML(id, { name: 1 })}</div>`;
  function fill(g, ids) { if (g.children.length !== 8) { g.innerHTML = ''; for (let i = 0; i < 8; i++) g.append(el('cell', '', 'button')); } ids.forEach((id, i) => setCell(g.children[i], id)); }
  function setCell(c, id) { if (c.dataset.id === id && c.firstChild) return; c.dataset.id = id; c.innerHTML = cellHTML(id); c.setAttribute('aria-label', `${CARDS[id].name}, ${CARDS[id].cost} elixir, ${RAR[CARDS[id].rarity]}`); }
  function drawDeck() { coll = CARD_IDS.filter(c => !deck.includes(c)).sort(byCost); fill(gDeck, deck); fill(gColl, coll); drawHints(); drawAvg(); }
  function drawHints() { const hs = deckHints(deck).slice(0, 2), html = hs.length ? hs.map(t => `<span class="hint">${use('i-warn')}${t}</span>`).join('') : `<span class="hint ok">${use('i-check')}Balanced deck</span>`; if (hints.dataset.v !== html) { hints.dataset.v = html; hints.innerHTML = html; $$('.hint').forEach((n, i) => popIn(n, i * 70, 0)); } }
  function saveDeck() { store.set('deck', deck); drawHints(); drawAvg(); h.deckChanged?.(deck.slice()); }
  const where = c => c.parentNode === gDeck ? 'deck' : 'coll', idx = c => [...c.parentNode.children].indexOf(c);
  function select(c) { closePop(); if (!c) return; sel = c; c.classList.add('sel'); $('.card', c).classList.add('glint'); setTimeout(() => $('.card', c)?.classList.remove('glint'), 750); pop.hidden = false; placePop(); popIn(pop, 0, 14); tip.textContent = where(c) === 'deck' ? 'Swap it for a collection card' : 'Swap it into your deck'; }
  function placePop() { const b = box(sel), m = VW < 700 ? 8 : 14, w = pop.offsetWidth, hh = pop.offsetHeight; let y = b.y + b.h + m; if (y + hh > VH - 8) y = b.y - hh - m; pop.style.transform = `translate(${Math.round(clamp(b.x + b.w / 2 - w / 2, 8, VW - w - 8))}px,${Math.round(y)}px)`; }
  function closePop() { if (sel) sel.classList.remove('sel'); sel = null; swapMode = false; pop.hidden = true; scr.deck.classList.remove('swap'); $$('.want').forEach(e => e.classList.remove('want')); tip.textContent = 'Tap a card, or drag it'; }
  function startSwap() { swapMode = true; pop.hidden = true; scr.deck.classList.add('swap'); (where(sel) === 'deck' ? $('.d-coll') : $('.d-mine')).classList.add('want'); tip.textContent = where(sel) === 'deck' ? 'Choose the new card' : 'Choose the card to replace'; }
  /** Exchange two cells; both cards fly to their new place. */
  function swapCells(a, b, fromA) {
    const A = box(a), B = box(b), ia = idx(a), ib = idx(b), wa = where(a), wb = where(b), ida = a.dataset.id, idb = b.dataset.id;
    (wa === 'deck' ? deck : coll)[ia] = idb; (wb === 'deck' ? deck : coll)[ib] = ida; setCell(a, idb); setCell(b, ida);
    const fly = (c, dx, dy, d, z) => { c.style.zIndex = z; go(c, { translate: [`${dx}px ${dy}px`, '0 0'], scale: ['1.12', '1.12', '1'] }, d, { easing: 'cubic-bezier(.3,1.25,.5,1)' }).onfinish = () => { c.style.zIndex = ''; }; const g = $('.card', c); g.classList.add('glint'); setTimeout(() => g.classList.remove('glint'), 800); };
    fly(b, (fromA ? fromA.x : A.x) - B.x, (fromA ? fromA.y : A.y) - B.y, 380, 12); fly(a, B.x - A.x, B.y - A.y, 460, 11);
    S('cardDrop'); saveDeck();
  }
  function setDeck(d) { const old = deck; deck = d.slice(); closePop(); drawDeck(); saveDeck(); $$('.cell .card').forEach((c, i) => { if (i > 7 || deck[i] !== old[i]) go(c, { scale: ['.3 1', '1.08 1', '1 1'], opacity: [0, 1, 1] }, 360, { delay: i * 26 }); }); S('whoosh'); }
  function randomDeck() { let d, n = 0; do { d = CARD_IDS.slice().sort(() => Math.random() - .5).slice(0, 8); } while (n++ < 400 && deckHints(d).length); return d.sort(byCost); }

  // pointer handling for deck cells: tap to select, drag to exchange
  let dd = null;
  const cellAt = (x, y, not) => { for (const c of [...gDeck.children, ...gColl.children]) { if (c === not) continue; const b = box(c); if (x > b.x - 6 && x < b.x + b.w + 6 && y > b.y - 6 && y < b.y + b.h + 6) return c; } return null; };
  function tapCell(c) { if (swapMode && sel && where(c) !== where(sel)) { const a = sel; closePop(); swapCells(a, c); } else if (sel === c) { closePop(); S('click'); } else { select(c); S('cardPick'); } }
  for (const g of [gDeck, gColl]) {
    g.addEventListener('pointerdown', e => { const c = e.target.closest('.cell'); if (!c || dd || e.button > 0) return; try { c.setPointerCapture(e.pointerId); } catch { /* synthetic */ } dd = { c, pid: e.pointerId, sx: e.clientX, sy: e.clientY, x: 0, y: 0, on: false, over: null, rot: 0 }; });
    g.addEventListener('pointermove', e => { if (!dd || e.pointerId !== dd.pid) return; dd.x = e.clientX - dd.sx; dd.y = e.clientY - dd.sy; if (!dd.on && Math.hypot(dd.x, dd.y) > 9) { dd.on = true; closePop(); dd.c.classList.add('lift'); S('cardPick'); requestAnimationFrame(dragCell); } if (dd.on) { let o = cellAt(e.clientX, e.clientY, dd.c); if (o && where(o) === 'coll' && where(dd.c) === 'coll') o = null; if (o !== dd.over) { dd.over?.classList.remove('over'); o?.classList.add('over'); dd.over = o; } } });
    const up = e => { if (!dd || e.pointerId !== dd.pid) return; const d = dd; dd = null; if (!d.on) { if (e.type === 'pointerup') tapCell(d.c); return; } const mv = $('.mv', d.c), b = box(d.c); d.c.classList.remove('lift'); d.over?.classList.remove('over'); mv.style.transform = ''; if (e.type === 'pointerup' && d.over) swapCells(d.c, d.over, { x: b.x + d.x, y: b.y + d.y }); else go(d.c, { translate: [`${d.x}px ${d.y}px`, '0 0'] }, 340, { easing: SPRING }); };
    g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    g.addEventListener('click', e => { const c = e.target.closest('.cell'); if (c && e.detail === 0) tapCell(c); });
  }
  let lx = 0; function dragCell() { if (!dd?.on) return; const v = dd.x - lx; lx = dd.x; dd.rot += (clamp(v * 1.6, -16, 16) - dd.rot) * .22; $('.mv', dd.c).style.transform = `translate3d(${dd.x}px,${dd.y - 6}px,0) rotate(${dd.rot.toFixed(2)}deg) scale(1.14)`; requestAnimationFrame(dragCell); }
  $('#deck').addEventListener('pointerdown', e => { if (sel && !e.target.closest('.cell,#pop,.btn')) closePop(); });

  // ---------- modal sheets ----------
  const modal = $('#modal'); let onClose = null;
  function openModal(html, cls, title, close) { modal.innerHTML = `<div class="sheet panel ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">${html}</div>`; modal.hidden = false; onClose = close; go(modal, { opacity: [0, 1] }, 180); const s = modal.firstChild; go(s, { scale: ['.6', '1.04', '1'], translate: ['0 60px', '0 -6px', '0 0'], opacity: [0, 1, 1] }, 440, { easing: SPRING }); ($('.btn.gold,.btn.green', s) || $('.btn', s))?.focus({ preventScroll: true }); return s; }
  function closeModal(quiet) { if (modal.hidden) return; modal.hidden = true; modal.innerHTML = ''; const f = onClose; onClose = null; if (!quiet) { S('click'); f?.(); } }
  modal.addEventListener('pointerdown', e => { if (e.target === modal) modal._bg = true; }); modal.addEventListener('click', e => { if (e.target === modal && modal._bg) closeModal(); modal._bg = false; });
  const xBtn = '<button type="button" class="btn round coral x" data-act="close" aria-label="Close">' + use('i-close') + '</button>', rib = t => `<h2 class="ribbon">${t}</h2>`;

  function openPresets() { openModal(rib('Preset decks') + xBtn + '<div class="pre">' + Object.entries({ 'First Flight': DEFAULT_DECK, ...DECKS }).map(([n, d]) => `<button type="button" class="pr cream" data-pre="${esc(n)}"><span>${esc(n)}</span><em>${avgOf(d)} elixir</em><span class="row">${d.map(c => cardHTML(c)).join('')}</span></button>`).join('') + `<button type="button" class="pr sur cream" data-act="surprise">${use('i-dice')}<span>Surprise me</span></button></div>`, 'pres', 'Preset decks'); $$('.pr').forEach((b, i) => popIn(b, 90 + i * 55, 30)); }

  const max = f => Math.max(...CARD_IDS.map(c => U(CARDS[c])).filter(Boolean).map(f)), MX = { hp: max(u => u.hp), dmg: max(u => u.dmg), dps: max(u => u.dmg / u.rate), range: 6.5 };
  const speedName = v => v === 0 ? 'Fixed' : v < 1 ? 'Slow' : v < 1.4 ? 'Medium' : v < 2 ? 'Fast' : 'Very fast', num = n => Math.round(n).toLocaleString('en-US');
  function statRows(id) {
    const c = CARDS[id], u = U(c), r = [], q = f => Math.sqrt(clamp(f, 0, 1)); // square root keeps small values readable
    if (u) {
      r.push(['i-heart', 'Health', q(u.hp / MX.hp), num(u.hp)], ['i-sword', 'Damage', q(u.dmg / MX.dmg), num(u.dmg)], ['i-dps', 'Per second', q(u.dmg / u.rate / MX.dps), num(u.dmg / u.rate)], ['i-range', 'Range', u.range / MX.range, u.range < 1 ? 'Melee' : u.range.toFixed(1)]);
      if (u.building) r.push(['i-clock', 'Lifetime', 1, u.life + ' s']); else r.push(['i-speed', 'Speed', u.speed / 2.2, speedName(u.speed)]);
    } else {
      const s = SPELLS[c.spell], n = s.waves || 1;
      r.push(['i-dps', 'Damage', q(s.dmg * n / 560), n > 1 ? `${n} x ${s.dmg}` : num(s.dmg)], ['i-tower', 'To towers', q(s.dmg * n * SPELL_TOWER / 560), num(s.dmg * n * SPELL_TOWER)], ['i-splash', 'Radius', s.radius / 4, s.radius.toFixed(1)]);
      if (s.freeze) r.push(['i-snow', 'Freeze', 1, s.freeze + ' s']); r.push(['i-clock', 'Lands in', s.delay / 1.4, s.delay.toFixed(1) + ' s']);
    }
    return r.map(([i, n, f, v]) => `<div class="stt">${use(i)}<span>${n}</span><i style="--f:${(clamp(f, .04, 1) * 100).toFixed(0)}%"></i><b>${v}</b></div>`).join('');
  }
  function tags(id) {
    const c = CARDS[id], u = U(c), t = [];
    if (!u) return [['i-range', 'Anywhere']];
    if (c.form.length > 1) t.push(['i-count', `x${c.form.length}`]);
    t.push(u.hits === 'all' ? ['i-air', 'Air and ground'] : u.hits === 'buildings' ? ['i-tower', 'Buildings only'] : ['i-ground', 'Ground only']);
    if (u.fly) t.push(['i-air', 'Flies']); if (u.jumper) t.push(['i-speed', 'Jumps the river']);
    if (u.splash || u.spin) t.push(['i-splash', 'Splash']); if (u.chain) t.push(['i-dps', `Chains to ${u.chain}`]); if (u.deathSplash) t.push(['i-splash', 'Death blast']);
    return t;
  }
  function openInfo(id) {
    const c = CARDS[id], mine = deck.includes(id);
    const s = openModal(`${xBtn}<div class="top r-${c.rarity}">${cardHTML(id)}<div class="ttl"><h2>${esc(c.name)}</h2><span class="tag rar">${RAR[c.rarity]}</span><span class="tag">${esc(c.role)}</span><br>${tags(id).map(([i, n]) => `<span class="tag">${use(i)}${n}</span>`).join('')}</div></div><blockquote>${esc(c.blurb)}</blockquote><div class="stats cream">${statRows(id)}</div><div class="foot"><button type="button" class="btn round vio prev" data-nav="-1" aria-label="Previous card">${use('i-back')}</button><button type="button" class="btn green act" data-act="swapinfo">${use('i-swap')}<span>${mine ? 'Swap out' : 'Use card'}</span></button><button type="button" class="btn round vio nxt" data-nav="1" aria-label="Next card">${use('i-back')}</button></div>`, 'cd', c.name);
    s.dataset.id = id; const k = $('.card', s); go(k, { rotate: ['-14deg', '4deg', '0deg'], scale: ['.6', '1.08', '1'] }, 620, { easing: SPRING }); k.classList.add('glint');
  }

  const IL = {
    drag: `<svg viewBox="0 0 150 120"><path d="M0 58H150V120H0Z" fill="#7fd04a"/><path d="M0 58H150V66H0Z" fill="#b6ec76"/><ellipse cx="104" cy="60" rx="33" ry="16" fill="#3f8cff" opacity=".45"/><ellipse cx="104" cy="60" rx="33" ry="16" fill="none" stroke="#fff" stroke-width="4.500" stroke-dasharray="11 7"/><path d="M52 82Q58 44 92 52" fill="none" stroke="#1c1145" stroke-width="13" stroke-linecap="round"/><path d="M84 36 110 58 80 70Z" fill="#fff" stroke="#1c1145" stroke-width="8" stroke-linejoin="round" paint-order="stroke"/><path d="M52 82Q58 44 88 51" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><g transform="translate(18 62) rotate(-9)"><rect width="38" height="48" rx="7" fill="#ffc72e" stroke="#1c1145" stroke-width="4.500"/><rect x="5" y="5" width="28" height="38" rx="3.500" fill="#54adff"/><use href="#i-sword" x="4" y="9" width="30" height="30" class="ic"/></g><g transform="translate(46 84) rotate(-16) scale(.95)" stroke="#1c1145" stroke-width="4.500" stroke-linejoin="round" fill="#ffe2c4"><path d="M8 4Q12 0 15 5L17 20H33Q39 22 37 31L34 48H14L3 32Q0 26 7 25L10 27Z"/></g></svg>`,
    elixir: `<svg viewBox="0 0 150 120"><rect width="150" height="120" fill="#3b2c96"/><path d="M75 60 0-20H40ZM75 60 60-40H100ZM75 60 130-20 180 20ZM75 60 190 50V90ZM75 60-40 50V100ZM75 60 20 150H70ZM75 60 100 150H150Z" fill="#fff" opacity=".08"/><use href="#drop" x="44" y="4" width="62" height="70"/><text x="75" y="55" text-anchor="middle" font-family="'Lilita One'" font-size="30" fill="#fff" stroke="#1c1145" stroke-width="7" stroke-linejoin="round" paint-order="stroke">10</text><rect x="12" y="84" width="126" height="19" rx="9.500" fill="#150b3d" stroke="#1c1145" stroke-width="7"/><rect x="12" y="84" width="126" height="19" rx="9.500" fill="none" stroke="#8f8bff" stroke-width="2.500"/><rect x="15" y="87" width="88" height="13" rx="6" fill="#d33dff"/><rect x="18" y="88.500" width="80" height="4" rx="2" fill="#ffc4fb"/><path d="M27.500 86V101M40 86V101M52.500 86V101M65 86V101M77.500 86V101M90 86V101" stroke="#1c1145" stroke-width="2.200"/></svg>`,
    tower: `<svg viewBox="0 0 150 120"><path d="M0 84H150V120H0Z" fill="#7fd04a"/><path d="M0 84H150V91H0Z" fill="#b6ec76"/><g stroke="#1c1145" stroke-width="5" stroke-linejoin="round"><path d="M45 104 50 62H100L105 104Z" fill="#d3d9e8"/><path d="M78 64H100L105 104H84Z" fill="#a4acc6"/><path d="M40 40H52V47H62V40H72L70 52 80 47 84 40H98V47L110 40V62L104 68H46L40 62Z" fill="#ff6156"/><path d="M68 104V90Q75 80 82 90V104Z" fill="#2c1c66"/></g><path d="M74 66 66 76 74 82 67 92M92 70 98 80" fill="none" stroke="#1c1145" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/><g fill="#d3d9e8" stroke="#1c1145" stroke-width="4" stroke-linejoin="round"><path d="M22 60 34 56 36 68 26 72Z"/><path d="M118 58 130 62 126 74 114 70Z"/><path d="M14 90 24 88 25 97 16 99Z"/></g><use href="#crown" x="45" y="-3" width="60" height="55"/></svg>`,
    counter: `<svg viewBox="0 0 150 120"><rect width="150" height="120" fill="#6ec6ff"/><path d="M0 76Q40 62 75 76T150 72V120H0Z" fill="#7fd04a"/><g transform="translate(96 34)" stroke="#1c1145" stroke-width="4.500" stroke-linejoin="round"><path d="M-8 4Q-26-24-46-8-34-8-34 4-24 0-20 10Z" fill="#8f5be0"/><path d="M8 4Q26-24 46-8 34-8 34 4 24 0 20 10Z" fill="#8f5be0"/><path d="M-14-6-10-20-3-13H3L10-20 14-6Q17 16 0 17-17 16-14-6Z" fill="#b07bff"/><circle cx="-5.500" cy="0" r="3" fill="#fff" stroke-width="3"/><circle cx="5.500" cy="0" r="3" fill="#fff" stroke-width="3"/><path d="M-4 9H4" stroke-width="3.500"/></g><path d="M36 92 72 56" stroke="#1c1145" stroke-width="10" stroke-linecap="round"/><path d="M36 92 72 56" stroke="#ffe08a" stroke-width="4.500" stroke-linecap="round"/><path d="M82 46 62 53 75 66Z" fill="#eaf4ff" stroke="#1c1145" stroke-width="4" stroke-linejoin="round"/><path d="M34 82 26 84 20 92 30 92ZM46 94 44 102 36 108 36 98Z" fill="#ff6156" stroke="#1c1145" stroke-width="3.500" stroke-linejoin="round"/><use href="#i-check" x="104" y="70" width="42" height="42" class="ic"/></svg>`,
  };
  function openHelp() { const t = [['drag', 'Deploy', 'Drag a card to your half, or tap it and then tap the field.'], ['elixir', 'Spend elixir', 'Cards cost elixir. It refills by itself, faster near the end.'], ['tower', 'Take crowns', 'Each broken tower is a crown. The king tower wins the match.'], ['counter', 'Counter', 'Archers beat flyers, splash beats swarms, swarms beat brutes.']]; openModal(rib('How to play') + xBtn + `<div class="tiles">${t.map(([k, a, b], n) => `<div class="tile cream"><div class="il">${PIC.includes('how1') ? `<img src="ui/how${n + 1}.webp" alt="">` : IL[k]}</div><h3>${a}</h3><p>${b}</p></div>`).join('')}</div><button type="button" class="btn gold big" data-act="close"><span>Got it</span></button>`, 'how', 'How to play'); $$('.tile').forEach((b, i) => popIn(b, 100 + i * 70, 30)); }

  // ---------- pause ----------
  function openPause() { if (screen !== 'battle' || paused) return; cancelAll(); toggleEmotes(false); paused = true; h.pause?.(true); const s = openModal(rib('Paused') + `<button type="button" class="btn green big" data-act="close">${use('i-play')}<span>Resume</span></button><button type="button" class="btn sky big" data-act="mute">${use(muted ? 'i-mute' : 'i-sound')}<span>${muted ? 'Sound off' : 'Sound on'}</span></button><button type="button" class="btn coral big" data-act="giveup">${use('i-flag')}<span>Give up</span></button>`, 'pz', 'Paused', () => { paused = false; h.pause?.(false); }); $$('.btn', s).forEach((b, i) => popIn(b, 80 + i * 60, 26)); }
  function giveUp(b) { if (!b.dataset.sure) { b.dataset.sure = 1; $('span', b).textContent = 'Really give up?'; go(b, { rotate: ['0deg', '-3deg', '3deg', '-2deg', '0deg'] }, 340); return; } paused = false; closeModal(true); h.pause?.(false); (h.giveUp || h.home)?.(); }

  // ---------- toggles ----------
  function setMute(v, tell = true) { muted = v; store.set('mute', v); for (const b of $$('[data-act=mute]')) { $('use', b).setAttribute('href', v ? '#i-mute' : '#i-sound'); b.setAttribute('aria-pressed', v); const s = $('span', b); if (s) s.textContent = v ? 'Sound off' : 'Sound on'; } if (tell) h.mute?.(v); }
  setMute(muted, false);
  const fsOn = () => document.fullscreenElement || document.webkitFullscreenElement, canFs = document.fullscreenEnabled || document.webkitFullscreenEnabled; if (!canFs) $('[data-act=full]').hidden = true;
  function toggleFull() { try { const p = fsOn() ? (document.exitFullscreen || document.webkitExitFullscreen).call(document) : (H.requestFullscreen || H.webkitRequestFullscreen).call(H); p?.catch?.(() => {}); } catch { /* not allowed here */ } }

  // a double tap must not start two matches, and a stray tap at the final blow must not skip the result
  let last = '', lastAt = -1e9; const once = (k, f) => { const t = performance.now(); if (k === last && t - lastAt < 900) return; last = k; lastAt = t; f(); }, settled = () => performance.now() - shownAt > (calm() ? 300 : 900);
  const ACT = {
    help: openHelp, mute: () => setMute(!muted), full: toggleFull, battle: () => once('battle', () => h.battle?.(level, deck.slice())),
    deck: () => { show('deck'); h.screen?.('deck'); }, back: () => { show('home'); h.screen?.('home'); }, done: () => { show('home'); h.screen?.('home'); },
    presets: () => { closePop(); openPresets(); }, random: () => { const d = $('[data-act=random] .ic'); go(d, { rotate: ['0deg', '360deg'] }, 420); setDeck(randomDeck()); },
    surprise: () => { closeModal(true); setDeck(randomDeck()); }, swap: startSwap, info: () => { const id = sel.dataset.id; closePop(); openInfo(id); }, close: () => closeModal(),
    swapinfo: () => { const id = modal.firstChild.dataset.id; closeModal(true); if (screen !== 'deck') return; const c = $$('.cell').find(n => n.dataset.id === id); select(c); startSwap(); },
    giveup: (e, b) => giveUp(b), rhome: () => settled() && once('home', () => h.home?.()), again: () => settled() && once('again', () => h.rematch?.()),
  };
  root.addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]'); if (nav) { const a = [...deck, ...coll.filter(c => !deck.includes(c))], i = a.indexOf(modal.firstChild.dataset.id); S('cardPick'); openInfo(a[(i + +nav.dataset.nav + a.length) % a.length]); return; }
    const pre = e.target.closest('[data-pre]'); if (pre) { closeModal(true); setDeck(pre.dataset.pre === 'First Flight' ? DEFAULT_DECK : DECKS[pre.dataset.pre]); return; }
    const b = e.target.closest('[data-act]'); if (b) { if (b.dataset.act !== 'close') S('click'); ACT[b.dataset.act]?.(e, b); }
  });
  $('#bPause').addEventListener('click', () => { S('click'); openPause(); });

  // ---------- battle: hand ----------
  const hand = $('#hand'), slotsEl = $('#slots'), nslot = $('.nslot'), efill = $('.efill'), eNum = $('#eNum'), eflash = $('.eflash'), elixirEl = $('#elixir'), field = $('#field');
  const slots = [0, 1, 2, 3].map(i => { const b = el('slot', '<div class="mover"><div class="lift"><div class="halo"></div><div class="body"></div></div></div>', 'button'); b.append(el('key', i + 1)); slotsEl.append(b); return { i, b, id: null, mover: $('.mover', b), body: $('.body', b), poor: null, f: -1, at: 0, gone: false, goneAt: 0 }; });
  const E = { q: -1, n: -1, next: null, mult: 0, cur: 0 };
  function setSlot(s, id, order) {
    s.id = id; s.at = performance.now(); s.gone = false; s.poor = null; s.f = -1; s.b.classList.remove('gone', 'poor', 'ready'); s.mover.style.cssText = ''; s.mover.getAnimations().forEach(a => a.cancel());
    if (!id) { s.body.innerHTML = ''; return; }
    s.body.innerHTML = cardHTML(id, { shade: 1 }); s.card = $('.card', s.body); s.shade = $('.shade', s.body); s.shIn = s.shade.firstChild; s.b.setAttribute('aria-label', `${CARDS[id].name}, ${CARDS[id].cost} elixir`);
    const a = box(s.b), n = box(nslot), dx = n.x + n.w / 2 - a.x - a.w / 2, dy = n.y + n.h / 2 - a.y - a.h / 2, k = (n.w / a.w || .6).toFixed(3);
    go(s.mover, { translate: [`${dx}px ${dy}px`, `${dx * .35}px ${dy - a.h * .34}px`, '0 0'], scale: [k, '1.06', '1'], rotate: ['-6deg', '5deg', '0deg'] }, 430, { delay: order * 90, easing: 'cubic-bezier(.35,.8,.35,1)' });
    s.card.classList.add('glint');
  }
  function setNext(id, first) { E.next = id; nslot.innerHTML = id ? cardHTML(id) : ''; if (id) go(nslot.firstChild, { scale: ['0', '1.12', '1'], rotate: ['-25deg', '4deg', '0deg'] }, 380, { delay: first ? 380 : 150 }); }
  function handUpdate(o) {
    let k = 0; for (const s of slots) if (o.cards[s.i] !== s.id) { if (arm.i === s.i) disarm(true); setSlot(s, o.cards[s.i], k++); E.q = -1; } else if (s.gone && performance.now() - s.goneAt > 700) { s.gone = false; s.b.classList.remove('gone'); }
    if (o.next !== E.next) setNext(o.next, k > 1);
    const e = clamp(o.elixir, 0, 10), q = Math.round(e * 60); E.cur = e;
    if (q !== E.q) {
      E.q = q; efill.style.transform = `translateX(${(e * 10 - 100).toFixed(2)}%)`;
      const n = Math.floor(e + 1e-3);
      if (n !== E.n) { if (n > E.n && E.n >= 0) { eflash.style.left = (n - 1) * 10 + '%'; go(eflash, { opacity: [.95, 0] }, 420); go(eNum, { scale: ['1.45', '1'] }, 320, { easing: SPRING }); } E.n = n; eNum.textContent = n; const full = n >= 10; if (full !== hand.classList.contains('full')) { hand.classList.toggle('full', full); if (full) S('elixirFull'); } }
      for (const s of slots) if (s.id) {
        const c = CARDS[s.id].cost, poor = e < c - 1e-3, f = poor ? Math.round(e / c * 50) / 50 : 1;
        if (poor !== s.poor) { s.b.classList.toggle('poor', poor); if (s.poor === true && !poor) { s.b.classList.remove('ready'); void s.b.offsetWidth; s.b.classList.add('ready'); } s.poor = poor; }
        if (poor && f !== s.f) { s.f = f; s.shade.style.transform = `translateY(${-f * 100}%)`; s.shIn.style.transform = `translateY(${f * 100}%)`; }
      }
    }
    if (o.mult !== E.mult) { E.mult = o.mult; hand.classList.toggle('m2', o.mult === 2); hand.classList.toggle('m3', o.mult >= 3); $('#eMult').textContent = 'x' + o.mult; }
  }
  function vanish(s) { if (s.gone) return; s.gone = true; s.goneAt = performance.now(); s.b.classList.remove('ready'); s.b.classList.add('gone'); }
  function refuse(i) { S('cardBad'); const s = slots[i]; go(s.mover, { translate: ['0 0', '-7px 0', '7px 0', '-5px 0', '4px 0', '0 0'] }, 330); if (s.poor) { toast('Not enough elixir'); elixirEl.classList.remove('no'); void elixirEl.offsetWidth; elixirEl.classList.add('no'); } }

  // ---------- battle: card input ----------
  // `arm` is the card currently announced to the game with dragStart; `dr` is a finger or mouse button on a hand card; `fd` a press on the field.
  const arm = { i: -1 }, mouse = { x: -1, y: -1 }; let dr = null, fd = null, raf = 0;
  // in the wide layout everything right of the hand's left edge belongs to the hand, so dragging back there cancels
  const trayTop = () => box(hand).y, overField = (x, y) => (cols ? x < box(hand).x - 2 && y <= VH : y < trayTop() - 2 && x <= VW) && y >= 0 && x >= 0, live = () => screen === 'battle' && !paused && !locked;
  function armCard(i) { if (arm.i === i) return; disarm(); arm.i = i; slots[i].b.classList.add('sel'); slots[i].b.setAttribute('aria-pressed', true); h.dragStart?.(i); }
  function disarm(quiet) { if (arm.i < 0) return; const i = arm.i; arm.i = -1; slots[i].b.classList.remove('sel'); slots[i].b.setAttribute('aria-pressed', false); if (!quiet) h.dragCancel?.(i); }
  function cancelAll() { if (dr) { const d = dr; dr = null; home(d); } fd = null; disarm(); }
  function selectKey(i) { if (!slots[i].id || slots[i].gone || dr) return; if (arm.i === i) { disarm(); S('click'); return; } armCard(i); S('cardPick'); if (mouse.x >= 0 && overField(mouse.x, mouse.y)) h.dragMove?.(i, mouse.x, mouse.y, true); }
  /** Try to play the armed card at a field point. Returns true when the game accepted it. */
  function commit(i, x, y, keep) { const ok = h.dragEnd?.(i, x, y, true) === true; if (ok) { disarm(true); vanish(slots[i]); return true; } refuse(i); if (keep && arm.i === i) h.dragStart?.(i); else disarm(true); return false; }
  /** Let a dragged card spring back into its slot. */
  function home(d) { const m = slots[d.i].mover; slots[d.i].b.classList.remove('drag'); const tr = m.style.transform; m.style.transform = ''; const op = +m.style.opacity || (m.style.opacity === '0' ? 0 : 1); m.style.opacity = ''; if (d.moved && !slots[d.i].gone) m.animate({ transform: [tr || 'none', 'none'], opacity: [op, 1, 1] }, { duration: calm() ? 90 : 360, easing: 'cubic-bezier(.3,1.35,.5,1)' }); }
  slots.forEach(s => {
    const b = s.b;
    b.addEventListener('pointerdown', e => { if (!live() || dr || !s.id || s.gone || e.button > 0) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } s.mover.getAnimations().forEach(a => a.cancel()); dr = { i: s.i, pid: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, cx: 0, cy: 0, rx: 0, ry: 0, k: 0, moved: false, over: false, was: arm.i === s.i, touch: e.pointerType !== 'mouse', t: performance.now() }; });
    b.addEventListener('pointermove', e => { const d = dr; if (!d || e.pointerId !== d.pid) return; d.x = e.clientX; d.y = e.clientY; if (!d.moved && Math.hypot(d.x - d.sx, d.y - d.sy) > (d.touch ? 9 : 5)) { d.moved = true; b.classList.add('drag'); armCard(d.i); S('cardPick'); d.t = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(follow); } if (d.moved) { d.over = overField(d.x, d.y); h.dragMove?.(d.i, d.x, d.y, d.over); } });
    const up = e => {
      const d = dr; if (!d || e.pointerId !== d.pid) return; dr = null; const cancelled = e.type !== 'pointerup';
      if (!d.moved) { if (cancelled) return; if (d.was) { disarm(); S('click'); } else { armCard(d.i); S('cardPick'); } return; }
      if (cancelled || !overField(e.clientX, e.clientY)) { home(d); disarm(); if (!cancelled) S('click'); return; }
      const ok = commit(d.i, e.clientX, e.clientY, false); home(d); if (ok) slots[d.i].mover.style.opacity = '';
    };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', e => { if (dr && dr.pid === e.pointerId && dr.i === s.i) up({ type: 'pointercancel', pointerId: e.pointerId }); });
    b.addEventListener('click', e => { if (e.detail === 0 && live()) selectKey(s.i); });
    b.addEventListener('animationend', e => { if (e.animationName === 'ready') b.classList.remove('ready'); if (e.animationName === 'glint') s.card?.classList.remove('glint'); });
  });
  // the card trails the pointer a little, leans into its motion and shrinks away over the field
  function follow(t) {
    const d = dr; if (!d || !d.moved) return; const dt = Math.min(.05, Math.max(.001, (t - d.t) / 1000)); d.t = t;
    const tx = d.x - d.sx, ty = d.y - d.sy - (d.touch ? 16 : 4), a = 1 - Math.exp(-dt * 26), px = d.cx, py = d.cy; d.cx += (tx - d.cx) * a; d.cy += (ty - d.cy) * a;
    const vx = (d.cx - px) / dt, vy = (d.cy - py) / dt, b = 1 - Math.exp(-dt * 13); d.rx += (clamp(vx * .022, -20, 20) - d.rx) * b; d.ry += (clamp(-vy * .028, -26, 26) - d.ry) * b; d.k += ((d.over ? 1 : 0) - d.k) * (1 - Math.exp(-dt * 17));
    const m = slots[d.i].mover, k = d.k; m.style.transform = `translate3d(${d.cx.toFixed(1)}px,${d.cy.toFixed(1)}px,0) perspective(500px) rotateX(${d.ry.toFixed(1)}deg) rotateY(${(d.rx * .8).toFixed(1)}deg) rotate(${(d.rx * .55).toFixed(1)}deg) scale(${(1.12 - k * .82).toFixed(3)})`; m.style.opacity = (1 - k * k * 1.05).toFixed(2); raf = requestAnimationFrame(follow);
  }
  field.addEventListener('pointerdown', e => { if (!live()) return; toggleEmotes(false); if (arm.i < 0 || dr || fd || e.button > 0) return; try { field.setPointerCapture(e.pointerId); } catch { /* synthetic */ } fd = { pid: e.pointerId, i: arm.i }; h.dragMove?.(arm.i, e.clientX, e.clientY, true); });
  field.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; } if (!live() || arm.i < 0 || dr || (fd ? e.pointerId !== fd.pid : e.pointerType !== 'mouse')) return; h.dragMove?.(arm.i, e.clientX, e.clientY, overField(e.clientX, e.clientY)); });
  field.addEventListener('pointerleave', () => { mouse.x = -1; });
  const fup = e => { if (!fd || e.pointerId !== fd.pid) return; const i = fd.i; fd = null; if (arm.i !== i) return; if (e.type !== 'pointerup' || !overField(e.clientX, e.clientY)) { if (e.type === 'pointerup') disarm(); return; } const s = slots[i], b = box(s.b); if (commit(i, e.clientX, e.clientY, true) && !calm()) { const g = s.mover.cloneNode(true); g.style.cssText = `inset:auto;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:8`; g.className = 'mover ghost slot'; scr.battle.append(g); go(g, { translate: ['0 0', `${(e.clientX - b.x - b.w / 2) * .8}px ${(e.clientY - b.y - b.h / 2) * .8}px`], scale: ['1.05', '.15'], opacity: [1, 0] }, 230, { easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'both' }).onfinish = () => g.remove(); } };
  field.addEventListener('pointerup', fup); field.addEventListener('pointercancel', fup);
  addEventListener('blur', () => { if (dr) { const d = dr; dr = null; home(d); disarm(); } });
  addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (!modal.hidden) closeModal(); else if (screen === 'battle') { if (arm.i >= 0 || dr) { cancelAll(); S('click'); } else openPause(); } else if (screen === 'deck') { if (sel) closePop(); else ACT.back(); } return; }
    if (live()) { const n = +e.key; if (n >= 1 && n <= 4) selectKey(n - 1); }
  });

  // ---------- battle: scoreboard, plates, messages ----------
  const tNum = $('#tNum'), tLabel = $('#tLabel'), tEl = $('#timer'), T = { s: -1, k: '' };
  function timer(sec, phase = 'regular', mult = 1) {
    const s = Math.max(0, Math.ceil(sec - 1e-3)), k = phase + mult; if (s === T.s && k === T.k) return;
    if (k !== T.k) { T.k = k; tLabel.textContent = phase === 'overtime' ? 'Overtime' : 'Time left'; tEl.classList.toggle('ot', phase === 'overtime'); }
    if (s !== T.s) { T.s = s; tNum.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; const hot = s <= 10; tEl.classList.toggle('hot', hot); if (hot && s > 0) { tEl.classList.remove('beat'); void tEl.offsetWidth; tEl.classList.add('beat'); S('tick'); } else tEl.classList.remove('beat'); }
  }
  const pips = [0, 1].map(t => { const p = $('#pips' + t); p.innerHTML = '<span class="pip"><i class="bst"></i><svg class="off" style="--c:#1c1145;--cd:#1c1145;--cl:#3a2a80;--g:#3a2a80"><use href="#crown"/></svg><svg class="on"><use href="#crown"/></svg></span>'.repeat(3); return $$('.pip', p); }), CR = [0, 0];
  /** from = {x,y} (extra): a crown flies from that screen point into the counter. */
  function crowns(team, n, from) {
    n = clamp(n | 0, 0, 3); if (CR[team] === n) return; const was = CR[team]; CR[team] = n;
    pips[team].forEach((p, i) => { if (i >= n) { p.classList.remove('got'); return; } if (i < was) return; const land = () => { if (CR[team] > i) p.classList.add('got'); go($(team ? '.foe' : '.me'), { scale: ['1.14', '1'] }, 420, { easing: SPRING }); };
      if (from && !calm()) { const g = el('fly', '<svg style="width:100%;height:100%;overflow:visible"><use href="#crown"/></svg>'), b = p.getBoundingClientRect(), z = b.width * 3; g.style.cssText = `position:absolute;left:0;top:0;width:${z}px;height:${z * .92}px;z-index:9`; scr.battle.append(g); const X = from.x - z / 2, Y = from.y - z / 2, x2 = b.x + b.width / 2 - z / 2, y2 = b.y + b.height / 2 - z / 2; go(g, [{ translate: `${X}px ${Y}px`, scale: 0 }, { translate: `${X}px ${Y - z * .7}px`, scale: 1.25, offset: .32, easing: 'cubic-bezier(.6,0,.8,.5)' }, { translate: `${x2}px ${y2}px`, scale: .34 }], 900, { delay: (i - was) * 160, fill: 'both' }).onfinish = () => { g.remove(); land(); }; } else setTimeout(land, (i - was) * 180);
    });
  }
  const plates = $('#plates'), P = new Map();
  function towerHp(list) {
    const top = trayTopMemo();
    for (const t of list) {
      let p = P.get(t.key);
      if (!p) { const n = el(`tp t${t.team}${t.king ? ' king' : ''}`, `<div><b></b><i><s></s><u></u></i>${t.king ? '<svg><use href="#crown"/></svg>' : ''}</div>`); plates.append(n); p = { n, d: n.firstChild, b: $('b', n), s: $('s', n), u: $('u', n), x: -1e4, y: -1e4, f: -1, hp: -1, v: false }; P.set(t.key, p); }
      if (t.visible !== p.v) { p.v = t.visible; p.n.classList.toggle('on', !!t.visible); if (t.visible) go(p.d, { scale: ['.3', '1'] }, 320, { easing: SPRING }); }
      const hw = p.hw || (p.hw = p.n.offsetWidth / 2), x = Math.round(clamp(t.x, hw + 6, VW - hw - 6) * 2) / 2, y = Math.round(clamp(t.y, top.lo, top.hi) * 2) / 2;
      if (x !== p.x || y !== p.y) { p.x = x; p.y = y; p.n.style.transform = `translate3d(${x}px,${y}px,0)`; }
      const hp = Math.max(0, Math.ceil(t.hp)); if (hp !== p.hp) { const hit = p.hp > hp; p.hp = hp; p.b.textContent = hp; if (hit && (!p.a || p.a.playState !== 'running')) p.a = go(p.d, { scale: ['1.18', '1'], rotate: ['-3deg', '2deg', '0deg'] }, 220); }
      const f = clamp(t.frac, 0, 1); if (f !== p.f) { if (f > p.f) p.s.style.transition = 'none'; else p.s.style.transition = ''; p.f = f; const c = `scaleX(${f.toFixed(4)})`; p.u.style.transform = c; p.s.style.transform = c; p.n.classList.toggle('low', f < .3 && f > 0); }
    }
  }
  let tm = null; function trayTopMemo() { if (!tm || tm.w !== VW || tm.h !== VH) { const s = box($('#score')), u = s.h / 56, I = cols && insets(); tm = cols ? { w: VW, h: VH, lo: I.t + VH / 800 * 40, hi: VH - I.b - 6 } : { w: VW, h: VH, lo: s.y + s.h + 42 * u, hi: trayTop() - 4 }; for (const p of P.values()) p.hw = 0; } return tm; }

  const emotes = $('#emotes'), bE = $('#bEmote'); emotes.innerHTML = Object.entries(EMO).map(([id, n]) => `<button type="button" role="menuitem" data-emo="${id}" aria-label="${n}"><svg aria-hidden="true"><use href="#em-${id}"/></svg></button>`).join('');
  function toggleEmotes(v = emotes.hidden) { if (emotes.hidden === !v) return; emotes.hidden = !v; bE.setAttribute('aria-expanded', v); if (v) { go(emotes, { scale: ['.2', '1.06', '1'], opacity: [0, 1, 1] }, 320, { easing: SPRING }); $$('button', emotes).forEach((b, i) => popIn(b, 50 + i * 45, 20)); } }
  bE.addEventListener('click', () => { S('click'); toggleEmotes(); });
  emotes.addEventListener('click', e => { const b = e.target.closest('[data-emo]'); if (!b) return; toggleEmotes(false); emote(0, b.dataset.emo); h.emote?.(b.dataset.emo); bE.disabled = true; go(bE, { opacity: [.35, .35, 1] }, 2200); setTimeout(() => { bE.disabled = false; }, 2200); });
  const bubT = [0, 0], bubA = [null, null], bubL = [0, 0];
  function emote(team, id) { if (!EMO[id]) id = 'laugh'; const b = $('#bub' + team), now = performance.now(); if (b.dataset.id === id && now - bubL[team] < 350) return; bubL[team] = now; b.dataset.id = id; b.innerHTML = `<svg role="img" aria-label="${EMO[id]}"><use href="#em-${id}"/></svg>`; bubA[team]?.cancel(); b.style.visibility = 'visible'; b.style.opacity = 1; go(b, { scale: ['0', '1.18', '.94', '1'], rotate: [team ? '14deg' : '-14deg', '4deg', '-2deg', '0deg'] }, 520); S('squeak'); clearTimeout(bubT[team]); bubT[team] = setTimeout(() => { bubA[team] = go(b, { scale: ['1', '1.08', '0'], opacity: [1, 1, 0] }, 240, { easing: 'ease-in', fill: 'forwards' }); bubA[team].onfinish = () => { b.style.visibility = 'hidden'; bubA[team]?.cancel(); }; }, 2300); }

  const toastEl = $('#toast'); let toT = 0, toL = '', toW = 0;
  function toast(text) { const now = performance.now(); if (text === toL && now - toW < 900) return; toL = text; toW = now; toastEl.textContent = text; toastEl.style.visibility = 'visible'; toastEl.style.opacity = 1; go(toastEl, { scale: ['.5', '1.08', '1'], translate: ['0 24px', '0 -4px', '0 0'], opacity: [0, 1, 1] }, 300); clearTimeout(toT); toT = setTimeout(() => { toastEl.style.opacity = 0; toastEl.style.visibility = 'hidden'; go(toastEl, { opacity: [1, 0], translate: ['0 0', '0 -16px'], visibility: ['visible', 'visible'] }, 200); }, 1500); }

  // kind: count | go | elixir | overtime | sudden | crown | lost | info. Guessed from the text when missing.
  const BK = { count: ['gSun', '#b86a10', '#ffcf5a', '#ffe7a6', 760], go: ['gSun', '#14307f', '#3472e8', '#ffd98a', 1250], elixir: ['gVio', '#43108c', '#9433e8', '#ffb8f4', 1900], overtime: ['gSun', '#7c150c', '#d9531a', '#ffd98a', 2000], sudden: ['gRose', '#570b2a', '#b81f3e', '#ffb9a6', 2000], crown: ['gSun', '#14307f', '#3472e8', '#ffd98a', 1700], lost: ['gRose', '#570b2a', '#b81f3e', '#ffb9a6', 1700], info: ['gPlain', '#14307f', '#3a62c4', '#ffd98a', 1500] };
  const bn = $('#banner'); let bnT = 0;
  function banner(text, sub = '', kind) {
    text = String(text); if (!BK[kind]) kind = /^\d$/.test(text) ? 'count' : /battle|fight|^go/i.test(text) ? 'go' : /elixir/i.test(text) ? 'elixir' : /overtime/i.test(text) ? 'overtime' : /sudden|last|warning/i.test(text) ? 'sudden' : /crown/i.test(text) ? 'crown' : 'info';
    const [fillId, k1, k2, k3, life] = BK[kind], big = kind === 'count', q = calm();
    clearTimeout(bnT); bn.innerHTML = ''; const n = el(`bn ${kind}`); n.style.cssText = `--k1:${k1};--k2:${k2};--k3:${k3}`;
    n.innerHTML = `<div class="rays"></div>${big ? '<div class="ring"></div>' : '<div class="band"></div>'}<div class="word">${lettering(text, fillId, text.length > 5 ? 8 : 0)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}${'<i class="sp"></i>'.repeat(q ? 0 : big ? 8 : 12)}`; bn.append(n);
    const w = $('.word', n), end = { duration: 230, delay: life - 230, fill: 'forwards', easing: 'cubic-bezier(.6,0,.9,.4)' };
    go($('.rays', n), { scale: ['.2', '1', '1.08'], rotate: ['-30deg', '6deg', '24deg'], opacity: [0, .8, .55] }, life, { easing: 'ease-out' });
    if (big) { go(w, { scale: ['3.2', '.86', '1.08', '1'], opacity: [0, 1, 1, 1], rotate: ['-14deg', '3deg', '-1deg', '0deg'] }, 420); go($('.ring', n), { scale: ['.3', '2.1'], opacity: [.95, 0] }, 520, { delay: 90, fill: 'both' }); w.animate({ scale: ['1', '.5'], opacity: [1, 0] }, end); }
    else { go($('.band', n), { scale: ['0 1', '1.05 1', '1 1'], translate: ['-60% 0', '0 0', '0 0'] }, 360); go(w, { scale: ['1.9', '.94', '1'], opacity: [0, 1, 1] }, 340, { delay: 60 }); w.classList.add('go'); $('.band', n).animate({ scale: ['1 1', '1 0'], opacity: [1, 0] }, end); w.animate({ translate: ['0 0', '34% 0'], scale: ['1', '1.25 .7'], opacity: [1, 0] }, end); }
    const sb = $('.sub', n); if (sb) { popIn(sb, 300, 18); sb.animate({ opacity: [1, 0] }, end); }
    $('.rays', n).animate({ opacity: [.55, 0] }, end);
    $$('.sp', n).forEach((s, i, a) => { const an = i / a.length * 6.283 + .3, r = (big ? 130 : 170) * (VH / 800) * (.75 + (i % 3) * .22), xx = Math.cos(an) * r * (big ? 1 : 1.05), yy = Math.sin(an) * r * (big ? 1 : .55); go(s, { translate: ['0 0', `${xx}px ${yy}px`], scale: ['0', '1.5', '0'], rotate: ['0deg', '160deg'] }, 700 + (i % 4) * 90, { delay: 90, fill: 'both' }); });
    bnT = setTimeout(() => n.remove(), life + 30);
  }

  /** (extra) lock(true) once the match is decided: the hand slides away and ignores input. battleStart unlocks. */
  function lock(v) { if (v) { cancelAll(); toggleEmotes(false); } locked = v; hand.classList.toggle('away', v); }

  function battleStart({ level: lv = level, names: nn } = {}) {
    names = nn?.length === 2 ? nn : ['You', LEVELS[lv]?.name || 'Rival']; $('#nmMe').textContent = names[0]; $('#nmFoe').textContent = names[1]; closeModal(true); paused = false; cancelAll(); lock(false);
    CR[0] = CR[1] = 0; pips.flat().forEach(p => p.classList.remove('got')); for (const s of slots) setSlot(s, null); E.q = E.n = -1; E.next = null; E.mult = 0; nslot.innerHTML = ''; hand.classList.remove('full', 'm2', 'm3'); efill.style.transform = 'translateX(-100%)'; T.s = -1; T.k = ''; tEl.classList.remove('hot', 'beat', 'ot'); for (const p of P.values()) p.n.remove(); P.clear(); tm = null; bn.innerHTML = ''; toggleEmotes(false); for (const t of [0, 1]) { clearTimeout(bubT[t]); $('#bub' + t).style.visibility = 'hidden'; } if (screen !== 'battle') show('battle');
  }

  // ---------- result ----------
  const RIB = { win: ['#ffe98a', '#ffc42e', '#ff9d18', '#c9560c', '#8f3708'], lose: ['#b9a4e8', '#8b6fd0', '#6d4fb8', '#4a2f8c', '#2f1a66'], tie: ['#a8f5e4', '#4fd6c4', '#25b0ac', '#157a86', '#0d5264'] };
  const ribbon = ([a, b, c, d, e]) => `<svg class="bg" viewBox="0 0 392 118" aria-hidden="true"><g stroke="#1c1145" stroke-width="6" stroke-linejoin="round"><path d="M4 32H74V112H4L26 72Z" fill="${d}"/><path d="M388 32H318V112H388L366 72Z" fill="${d}"/><path d="M46 92 74 112V84ZM346 92 318 112V84Z" fill="${e}"/><path d="M40 10Q196-6 352 10L346 94Q196 78 46 94Z" fill="${c}"/></g><path d="M43 13Q196-3 349 13L347 48Q196 32 45 48Z" fill="${b}"/><path d="M45 15.500Q196 0 347 15.500L346.700 21Q196 5 45.300 21Z" fill="${a}"/><path d="M48 83Q196 68 344 83" fill="none" stroke="${d}" stroke-width="3" stroke-dasharray="9 6" opacity=".8"/></svg>`;
  // light rays are drawn once on a small canvas: the browser then only has to spin one cheap texture
  function rays([r, g, b, a]) {
    const c = $('#rRays'), x = c.getContext('2d'), R = 400, f = x.createRadialGradient(R, R, 0, R, R, R), k = v => `rgba(${r},${g},${b},${v})`; x.clearRect(0, 0, 800, 800); f.addColorStop(0, k(a / 4)); f.addColorStop(.5, k(a / 5)); f.addColorStop(1, k(0)); x.fillStyle = f;
    for (let i = 0; i < 18; i++) for (let j = 0; j < 4; j++) { const t = i * Math.PI / 9, w = (i % 2 ? .05 : .1) + j * .007; x.beginPath(); x.moveTo(R, R); x.lineTo(R + Math.cos(t - w) * 420, R + Math.sin(t - w) * 420); x.lineTo(R + Math.cos(t + w) * 420, R + Math.sin(t + w) * 420); x.fill(); }
  }
  function result({ winner, crowns: cr = [0, 0], reason = '', level: lv = level, stats = {} }) {
    show('result'); const r = scr.result, k = winner === 0 ? 'win' : winner === 1 ? 'lose' : 'tie'; r.classList.remove('win', 'lose', 'tie'); r.classList.add(k);
    const foe = names[1] || LEVELS[lv]?.name, why = { king: [`You toppled the enemy king tower.`, 'Your king tower fell.'], sudden: ['You took the deciding tower.', `${foe} took the deciding tower.`], time: ['Time is up. You hold more crowns.', `Time is up. ${foe} holds more crowns.`], tiebreak: ['Tiebreak. Their weakest tower was weaker.', 'Tiebreak. Your weakest tower was weaker.'], surrender: ['', 'You gave up this one.'] }[reason];
    const word = { win: 'victory', lose: 'defeat', tie: 'draw' }[k]; if (PIC.includes(word)) $('#rTitle').innerHTML = `<div class="rb pic"><img class="tt" src="ui/${word}.webp" alt="${{ win: 'Victory!', lose: 'Defeat', tie: 'Draw' }[k]}"></div>`;
    else $('#rTitle').innerHTML = `<div class="rb">${ribbon(RIB[k])}<div class="tt">${lettering({ win: 'Victory!', lose: 'Defeat', tie: 'Draw' }[k], k === 'lose' ? 'gRose' : 'gPlain', 9)}</div></div>`;
    $('#rWhy').textContent = k === 'tie' ? 'Dead even. Nobody blinked.' : why?.[winner] || (k === 'win' ? 'The sky is yours.' : 'Shake it off and try again.');
    $('#rCrowns').innerHTML = '<div class="rc"><svg class="off"><use href="#crown"/></svg><i class="pop"></i><svg class="on"><use href="#crown"/></svg></div>'.repeat(3);
    $('#rScore').innerHTML = `<div class="rs m"><span>${esc(names[0])}</span><b>${cr[0]}</b></div><em>${use('i-sword')}</em><div class="rs f"><span>${esc(names[1])}</span><b>${cr[1]}</b></div>`;
    const t = Math.max(0, Math.round(stats.time || 0)), st = [['i-clock', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, 'Time'], ['i-card', num(stats.cards || 0), 'Cards'], ['drop', num(stats.elixir || 0), 'Elixir'], ['i-sword', num(stats.damage || 0), 'Damage']];
    $('#rStats').innerHTML = st.map(([i, v, n]) => `<div class="rst cream">${i === 'drop' ? '<svg class="dr"><use href="#drop"/></svg>' : use(i)}<b>${v}</b><span>${n}</span></div>`).join('');
    const fx = $('#rFx'), C = ['#ffd23f', '#ff6156', '#4fa6ff', '#7be04a', '#d64bff', '#ffffff']; fx.innerHTML = '';
    if (!calm() && k !== 'tie') for (let i = 0; i < (k === 'win' ? 46 : 16); i++) { const p = el(k === 'win' ? '' : 'rain', '', 'i'), R = Math.random; p.style.cssText = `--x:${(R() * 104 - 2).toFixed(1)}%;--z:${(8 + R() * 9).toFixed(0)};--k:${C[i % 6]};--t:${(k === 'win' ? 3.2 + R() * 3 : 1.4 + R()).toFixed(2)}s;--dl:${(.5 + R() * 4).toFixed(2)}s;--dx:${(R() * 120 - 60).toFixed(0)}px;--ro:${(R() * 1600 + 500).toFixed(0)}deg`; fx.append(p); }
    if (k === 'win' && !calm()) for (let i = 0; i < 28; i++) { const p = el('cf'), an = -Math.PI * (.08 + .84 * Math.random()), v = (150 + Math.random() * 190) * VH / 800, dx = Math.cos(an) * v * 1.1, dy = Math.sin(an) * v; p.style.setProperty('--k', C[i % 6]); fx.append(p); go(p, [{ translate: '0 0', rotate: '0deg', scale: .4, opacity: 1 }, { translate: `${dx * .8}px ${dy}px`, rotate: `${dx * 2}deg`, scale: 1.2, opacity: 1, offset: .35, easing: 'cubic-bezier(.4,0,.8,.7)' }, { translate: `${dx * 1.25}px ${VH * .75}px`, rotate: `${dx * 7}deg`, scale: .9, opacity: 1 }], 1700 + Math.random() * 700, { delay: 330, fill: 'both' }).onfinish = () => p.remove(); }
    rays(k === 'win' ? [255, 246, 190, .55] : k === 'lose' ? [255, 160, 190, .2] : [255, 255, 255, .34]);
    // sequence
    go($('.r-bg'), { opacity: [0, 1] }, 320); go($('.r-rays'), { opacity: [0, 1], scale: ['.3', '1'] }, 900); go($('.rb'), { scale: ['0 .4', '1.12 .94', '.97 1.04', '1 1'], opacity: [0, 1, 1, 1] }, 620, { delay: 140 }); $('.tt').classList.add('go');
    const main = $('.r-main'); $$('.rc').forEach((c, i) => { popIn(c, 260 + i * 70, 20); if (i >= cr[0]) return; const d = calm() ? 0 : 760 + i * 380, on = $('.on', c); setTimeout(() => { if (screen !== 'result' || !on.isConnected) return; on.style.opacity = 1; go(on, { scale: ['3.4', '.82', '1.12', '1'], rotate: ['-50deg', '6deg', '-3deg', '0deg'], opacity: [0, 1, 1, 1] }, 440); go($('.pop', c), { scale: ['.3', '1.5'], opacity: [1, 0] }, 560, { delay: 150 }); go(main, { translate: ['0 0', '0 7px', '0 -4px', '0 0'] }, 240, { delay: 150 }); S('star'); }, d); });
    const t0 = 700 + cr[0] * 330; popIn($('#rWhy'), 520, 16); popIn($('#rScore'), 620, 24); $$('.rst').forEach((b, i) => popIn(b, t0 + i * 80, 36)); $$('.r-btns .btn').forEach((b, i) => popIn(b, t0 + 340 + i * 100, 40));
  }

  // ---------- loading, art, fatal, wipe ----------
  const lFill = $('#lFill'), lPct = $('#lPct'), loadEl = $('#loading'); let tipN = Math.floor(Math.random() * TIPS.length); $('#lTip').textContent = TIPS[tipN];
  const tipTimer = setInterval(() => { if (!loadEl.classList.contains('on')) return clearInterval(tipTimer); const n = $('#lTip'); n.textContent = TIPS[tipN = (tipN + 1) % TIPS.length]; go(n, { opacity: [0, 1] }, 400); }, 4500);
  function loading(f, label) { f = clamp(f, 0, 1); loadEl.classList.add('on'); lFill.style.transform = `translateX(${(f * 100 - 100).toFixed(1)}%)`; lPct.textContent = Math.round(f * 100) + '%'; $('.lbar').setAttribute('aria-valuenow', Math.round(f * 100)); if (label) $('#lLabel').textContent = label; }
  function ready() { loading(1, 'Ready'); h.mute?.(muted); if (screen === 'loading') show('home'); setTimeout(() => loadEl.classList.remove('on'), 220); }
  function setArt(map) { ART = { ...ART, ...map }; for (const i of $$('img[data-art]')) { const s = map[i.dataset.art]; if (s) { i.src = s; i.style.visibility = ''; } } }
  function fatal(text) { const f = $('#fatal'); f.hidden = false; loadEl.classList.remove('on'); f.innerHTML = `<svg aria-hidden="true"><use href="#em-cry"/></svg><h2>Skycrown cannot start</h2><p>${esc(text || 'This browser has no WebGL 2, which the 3D arena needs. Try the newest Chrome, Edge, Firefox or Safari, and check that hardware acceleration is on.')}</p>`; }
  /** (extra) Clouds close over the screen, `mid` runs while everything is hidden, then they part. */
  async function wipe(mid) { const w = $('#wipe'), a = $('.t', w), b = $('.b', w), m = $('svg', w), o = { duration: calm() ? 80 : 420, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }; w.style.visibility = 'visible'; S('whoosh'); m.style.visibility = 'visible'; go(m, { scale: ['.6', '1.06', '1'], opacity: [0, 1, 1] }, 460, { delay: 170, easing: SPRING }); a.animate({ transform: ['translateY(-106%)', 'none'] }, o); await b.animate({ transform: ['translateY(106%)', 'none'] }, o).finished.catch(() => {}); try { await mid?.(); } finally { await wait(120); const q = { ...o, duration: calm() ? 80 : 560 }; go(m, { scale: ['1', '1.05', '1.25'], opacity: [1, 1, 0] }, 260, { easing: 'ease-in' }).onfinish = () => { m.style.visibility = 'hidden'; }; a.animate({ transform: ['none', 'translateY(-106%)'] }, q); await b.animate({ transform: ['none', 'translateY(106%)'] }, q).finished.catch(() => {}); w.style.visibility = 'hidden'; } }

  const insets = () => { const c = getComputedStyle(H), f = k => parseFloat(c.getPropertyValue(k)) || 0; return { t: f('--st'), b: f('--sb') }; };
  function safeRect() {
    const r = { top: 0, bottom: 0, left: 0, right: 0 }, bot = e => { const b = box(e); return b.y + b.h; };
    if (cols && (screen === 'battle' || screen === 'result')) { // full height between the columns, centred on the window when both columns fit beside it
      const I = insets(), b = box(hand), R = b.x - b.w * .05; r.top = Math.round(I.t + 14); r.bottom = Math.round(I.b + 14); const F = (VH - r.top - r.bottom) * .744, cx = Math.min(VW / 2, R - F / 2); r.right = Math.round(VW - R); r.left = Math.max(0, Math.round(2 * cx - R));
    } else if (screen === 'battle' || screen === 'result') { r.top = Math.round(bot($('#score')) + 6); r.bottom = Math.round(VH - trayTop()); }
    else if (screen === 'home') { const l = box($('#home .logo')), p = box($('.h-play')), d = box($('.h-deck')); if (wide) { r.left = Math.round(Math.max(l.x + l.w, p.x + p.w)); r.right = Math.round(VW - d.x); } else { r.top = Math.round(l.y + l.h); r.bottom = Math.round(VH - p.y); } }
    else if (screen === 'deck') { r.top = Math.round(bot($('.d-top'))); r.bottom = 0; }
    return r;
  }
  drawLevels(); drawMini(); drawDeck();
  if (typeof WebGL2RenderingContext === 'undefined') setTimeout(() => fatal(), 0);

  return {
    loading, ready, setArt, show, battleStart, hand: handUpdate, timer, crowns, banner, towerHp, emote, toast, result, safeRect, fatal, wipe, lock,
    played(i) { const s = slots[i]; if (performance.now() - s.at > 250) vanish(s); if (arm.i === i) disarm(true); },
    handRect: i => ({ ...box(slots[i].b) }),
    pause: v => v === false ? (paused && closeModal()) : openPause(), // (extra)
    get screen() { return screen; }, get deck() { return deck.slice(); }, get level() { return level; }, get muted() { return muted; }, get paused() { return paused; },
  };
}
