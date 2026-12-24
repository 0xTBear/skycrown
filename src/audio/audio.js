// Skycrown audio: everything is synthesised. Notes and effects are rendered once to small buffers by makeDSP()
// (in a worker when possible, otherwise in short main-thread slices) and then only played back, so it stays cheap on phones.

// ---------------------------------------------------------------------------------------------------------------
// 1. DSP. Self-contained on purpose: its source text is also handed to a Worker, so it must not touch outer names.
// ---------------------------------------------------------------------------------------------------------------
export function makeDSP() {
  const { sin, exp, pow, tan, abs, min, max, floor, ceil, round, sqrt, tanh, imul, PI } = Math, TAU = PI * 2;
  let sr = 44100, sd = 1;
  const rnd = () => { sd = sd + 0x6D2B79F5 | 0; let t = imul(sd ^ sd >>> 15, 1 | sd); t = t + imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rr = (a, b) => a + (b - a) * rnd(), pick = a => a[floor(rnd() * a.length)], hz = m => 440 * pow(2, (m - 69) / 12);
  const buf = s => new Float32Array(ceil(s * sr));
  const kp = p => t => { let i = 1; while (i < p.length && t > p[i][0]) i++; if (i >= p.length) return p[p.length - 1][1]; const a = p[i - 1], b = p[i]; return t <= a[0] ? a[1] : a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]); };
  const val = (f, t) => typeof f === 'function' ? f(t) : f;

  // state variable filter, in place; fc may be a function of time. 'peak' adds gain*band.
  const filt = (x, type, fc, q = .707, gain = 1) => {
    const k = 1 / q, dyn = typeof fc === 'function', lp = type === 'lp', hp = type === 'hp', pk = type === 'peak'; let s1 = 0, s2 = 0, a1, a2, a3;
    const set = f => { const g = tan(PI * min(max(f, 10), sr * .45) / sr); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }; set(val(fc, 0));
    for (let i = 0; i < x.length; i++) {
      if (dyn && !(i & 15)) set(fc(i / sr)); const v0 = x[i], v3 = v0 - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
      x[i] = lp ? v2 : hp ? v0 - k * v1 - v2 : pk ? v0 + gain * k * v1 : k * v1;
    } return x;
  };
  const drive = (x, d) => { const n = 1 / tanh(d); for (let i = 0; i < x.length; i++) x[i] = tanh(x[i] * d) * n; return x; };
  const mix = (o, x, t0 = 0, a = 1) => { const s = round(t0 * sr), n = min(x.length, o.length - s); for (let i = 0; i < n; i++) o[s + i] += x[i] * a; };
  const envmul = (x, e) => { let v = e(0), nx; for (let i = 0; i < x.length; i += 16) { nx = e((i + 16) / sr); const d = (nx - v) / 16; for (let j = i; j < i + 16 && j < x.length; j++) { x[j] *= v; v += d; } v = nx; } return x; };

  // sine body whose pitch glides f0 -> f1; h adds harmonics for weight on small speakers
  const thump = (o, t0, f0, f1, pt, dec, a, { h = 0, att = .0012, k = 0 } = {}) => {
    if (k) thump(o, t0, f0 * 3.1, f1 * 3.7, pt * .6, dec * .42 + .006, a * k, { h: .3, att });
    const s = round(t0 * sr), n = min(ceil((att + dec * 7) * sr), o.length - s), kd = exp(-1 / (dec * sr)), kf = exp(-1 / (pt * sr)); let p = 0, e = 1, g = 1; const na = att * sr;
    for (let i = 0; i < n; i++) { p += TAU * (f1 + (f0 - f1) * g) / sr; g *= kf; if (i > na) e *= kd; const w = i < na ? i / na : e; o[s + i] += a * w * (sin(p) + (h ? h * sin(2 * p + .4) + h * .5 * sin(3 * p) : 0)); }
  };
  const noise = (o, t0, a, { type = 'bp', f = 1000, q = .8, att = .002, dec = .05, env, dur = att + dec * 6.5, am = 0 } = {}) => {
    const s = round(t0 * sr), n = min(ceil(dur * sr), o.length - s); if (n < 2) return; const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = rnd() * 2 - 1;
    filt(x, type, f, q); if (type === 'bp') { const w = val(f, dur * .3), g = sqrt(sr / 2 / max(w, 60) * q) * .62; for (let i = 0; i < n; i++) x[i] *= g; }
    let m = 1, mt = 1; const e = env || (t => t < att ? sin(t / att * PI / 2) ** 2 : exp(-(t - att) / dec));
    envmul(x, am ? t => { if (rnd() < am * 16 / sr) mt = rr(.25, 1.3); m += (mt - m) * .12; return e(t) * m; } : e);
    const fo = min(n, 64); for (let i = 0; i < fo; i++) x[n - 1 - i] *= i / fo; for (let i = 0; i < n; i++) o[s + i] += x[i] * a;
  };
  // ringing modes [[freq, amp, decay]...]: bells, wood, stone, metal
  const modes = (o, t0, list, a = 1, soft = 0) => {
    const s = round(t0 * sr); for (const [f, g, d] of list) {
      if (f > sr * .45) continue; const n = min(ceil(d * 7 * sr), o.length - s), r = exp(-1 / (d * sr)), w = TAU * f / sr, b1 = 2 * r * Math.cos(w), b2 = -r * r, na = soft * sr; let y1 = 0, y2 = 0, y = a * g * r * sin(w);
      for (let i = 1; i < n; i++) { y2 = y1; y1 = y; o[s + i] += i < na ? y * i / na : y; y = b1 * y1 + b2 * y2; }
    }
  };
  const bell = (o, t, f, a, d = .5) => modes(o, t, [[f, 1, d], [f * 1.0015, .35, d * 1.15], [f * 2.756, .32, d * .45], [f * 5.404, .12, d * .2]], a, .0008);
  const glass = (o, t, f, a, d = .12) => modes(o, t, [[f, 1, d], [f * 1.51, .5, d * .7], [f * 2.32, .3, d * .5]], a);
  const wood = (o, t, f, a, d = .03) => { modes(o, t, [[f, 1, d], [f * 2.42, .5, d * .6], [f * 4.1, .22, d * .4]], a); noise(o, t, a * .25, { f: f * 2, dec: .003 }); };
  const rock = (o, t, size, a) => { const f = rr(700, 1500) / size; modes(o, t, [[f, 1, .013 * size], [f * rr(1.4, 1.7), .7, .01 * size], [f * rr(2.2, 2.8), .45, .007 * size]], a); noise(o, t, a * .5, { f: f * 1.6, q: .6, dec: .006 * size }); if (size > 1.6) thump(o, t, 260 / size, 130 / size, .02, .03 * size, a * .8); };
  const bubble = (o, t, f, a, up = 1.8, d = .03) => thump(o, t, f, f * up, .03, d, a, { att: .004 });

  // band-limited saw with vibrato, scoop and slow drift
  const saw = (o, t0, dur, a, f, { det = 0, vib = 0, vr = 5.3, vd = .25, scoop = 0, drift = 4 } = {}) => {
    const s = round(t0 * sr), n = min(ceil(dur * sr), o.length - s), vp = rnd() * TAU, dp = rnd() * TAU, dr = rr(.4, 1.1); let p = rnd(), dt = 0;
    for (let i = 0; i < n; i++) {
      if (!(i & 31)) { const t = i / sr; dt = val(f, t) * pow(2, (det + vib * min(1, max(0, t - vd) * 4) * sin(TAU * vr * t + vp) + drift * sin(dr * TAU * t + dp) + scoop * exp(-t / .035)) / 1200) / sr; }
      p += dt; if (p >= 1) p -= 1; let v = 2 * p - 1; if (p < dt) { const x = p / dt; v -= x + x - x * x - 1; } else if (p > 1 - dt) { const x = (p - 1) / dt; v -= x * x + x + x + 1; } o[s + i] += a * v;
    }
  };
  // plucked string (Karplus-Strong, all-pass tuned)
  const ks = (o, t0, f, a, { t60 = 1.5, damp = .35, pos = .14, soft = .5 } = {}) => {
    const P = sr / f, g = pow(10, -3 / (f * t60)), D = P - damp, N = max(2, floor(D - .3)), d = D - N, c = (1 - d) / (1 + d), L = ceil(P), ex = new Float32Array(L), dl = new Float32Array(N); let z = 0, mean = 0;
    for (let k = 0; k < 2; k++) for (let i = 0; i < L; i++) { z += (rnd() * 2 - 1 - z) * (1 - soft); if (k) { ex[i] = z; mean += z / L; } }
    let e = 0; for (let i = 0; i < L; i++) { ex[i] -= mean; e += ex[i] * ex[i]; } e = .35 / sqrt(e / L); const cb = round(pos * P), s = round(t0 * sr), n = min(ceil(t60 * 1.1 * sr), o.length - s); let w = 0, y1 = 0, ap = 0, l1 = 0;
    for (let i = 0; i < n; i++) { const y = dl[w], na = c * y + y1 - c * ap; y1 = y; ap = na; const v = g * ((1 - damp) * na + damp * l1); l1 = na; const u = (i < L ? ex[i] * e : 0) - (i >= cb && i < L + cb ? ex[i - cb] * e * .8 : 0) + v; dl[w] = u; if (++w >= N) w = 0; o[s + i] += a * u; }
  };
  // formant voice. f: pitch keypoints, v: vowel keypoints [[t,'a']...], fs: formant scale (small creature > 1)
  const V = { a: [760, 1180, 2550], e: [520, 1780, 2500], i: [300, 2250, 3000], o: [520, 860, 2450], u: [330, 760, 2300], m: [250, 600, 2100] };
  const voice = function* (o, t0, dur, a, { f, v, fs = 1, breath = .06, rough = 0, vib = 25, vr = 5.6, env, tilt = 1500, det = 0, drift = 14 }) {
    const x = new Float32Array(ceil(dur * sr)); saw(x, 0, dur, 1, kp(f), { vib, vr, vd: .08, det, drift }); filt(x, 'lp', tilt * fs, .6);
    if (rough) { let p = 0, j = 1; const fk = kp(f); for (let i = 0; i < x.length; i++) { p += fk(i / sr) * .5 * j / sr; if (p > 1) { p -= 1; j = rr(.8, 1.25); } x[i] *= 1 - rough * (p > .5 ? .85 : 0) * (.6 + .4 * j); } }
    for (let i = 0; i < x.length; i++) x[i] += (rnd() * 2 - 1) * breath; const sum = new Float32Array(x.length), G = [1, .62, .3], BW = [90, 120, 190];
    for (let k = 0; k < 3; k++) { const y = x.slice(), c = kp(v.map(([t, n]) => [t, V[n][k] * fs])); filt(y, 'bp', c, V[v[0][1]][k] / BW[k] / 1.3); for (let i = 0; i < y.length; i++) sum[i] += y[i] * G[k]; yield; }
    envmul(sum, env || (t => min(1, t / .025) * min(1, max(0, dur - t) / .08))); mix(o, sum, t0, a);
  };
  const reson = (o, f, q, g) => filt(o, 'peak', f, q, g);

  // K-weighted loudness of the loudest 60 ms, used to level every buffer. finish: trim, fade, level (mids: average with the part a phone speaker reproduces), soft limit
  const loud = x => { const y = x.slice(); filt(y, 'hp', 45, .5); const h = y.slice(); filt(h, 'hp', 1500, .7); const w = max(1, round(.06 * sr)); let s = 0, m = 0; for (let i = 0; i < y.length; i++) { const v = y[i] + .58 * h[i]; y[i] = v * v; s += y[i]; if (i >= w) s -= y[i - w]; if (s > m) m = s; } return sqrt(m / w) + 1e-9; };
  const finish = function* (x, db, { hp = 35, tail = 60, pk = .92, mids } = {}) {
    filt(x, 'hp', hp, .7); yield; let m = 0; for (let i = 0; i < x.length; i++) m = max(m, abs(x[i])); let e = x.length, th = m * pow(10, -tail / 20); while (e > 64 && abs(x[e - 1]) < th) e--;
    e = min(x.length, e + 200); const y = x.slice(0, e), fo = min(e >> 2, round(.07 * sr)); for (let i = 0; i < fo; i++) y[e - 1 - i] *= i / fo;
    yield; let l = loud(y); if (mids) { yield; l = sqrt(l * loud(filt(filt(y.slice(), 'hp', 450), 'hp', 450))); } const g = pow(10, db / 20) / l; yield; let p = 0; for (let i = 0; i < e; i++) { y[i] *= g; p = max(p, abs(y[i])); }
    if (p > pk) for (let i = 0; i < e; i++) { const v = abs(y[i]) / pk; if (v > .6) y[i] = Math.sign(y[i]) * pk * (.6 + .4 * tanh((v - .6) / .4)); } return y;
  };

  // ---- instruments: (o, freq, duration) -------------------------------------------------------------------
  const brass = function* (o, f, d, { n = 3, base, k, att, fall = .68, form, fg, nz = .02 }) {
    for (let i = 0; i < n; i++) { saw(o, i * .004, d, 1 / n, f, { det: (i - (n - 1) / 2) * 9, vib: 9, vr: rr(4.9, 5.6), vd: .3, scoop: -45, drift: 3 }); yield; }
    for (let i = 0; i < o.length; i++) o[i] += (rnd() * 2 - 1) * nz; const e = t => t < att ? (t / att) ** 1.3 : fall + (1 - fall) * exp(-(t - att) / .16) + .06 * min(1, t);
    filt(o, 'lp', t => base * .5 + (base * .5 + f * k) * e(t), .75); yield; filt(o, 'lp', t => base + f * k * 1.25 * e(t), .6); reson(o, form, 1.6, fg); envmul(o, t => min(1, t / (att * .7)) * (.8 + .2 * e(t))); drive(o, .9);
  };
  const bows = function* (o, f, d, { n = 6, att = .14, lp = 3000, sp = 13, nz = .03 }) {
    for (let i = 0; i < n; i++) { saw(o, i ? rr(0, .025) : 0, d, 1 / n, f, { det: ((i + .5) / n - .5) * 2 * sp, vib: rr(7, 13), vr: rr(4.8, 6.3), vd: .1, drift: 5 }); if (i & 1) yield; }
    for (let i = 0; i < o.length; i++) o[i] += (rnd() * 2 - 1) * nz * (1 + 3 * exp(-i / sr / .03)); yield; filt(o, 'lp', lp, .6); filt(o, 'lp', lp * 1.5, .6); yield; reson(o, 290, 1.5, .5); reson(o, 560, 2, .35); filt(o, 'hp', min(f * .75, 200), .7); envmul(o, t => sin(min(1, t / att) * PI / 2) ** 2);
  };
  const INST = {
    *lute(o, f) { const t = min(2.6, 1.9 * sqrt(260 / f)); ks(o, 0, f, .6, { t60: t, damp: .22, pos: .13, soft: .34 }); yield; ks(o, .006, f * 1.0018, .42, { t60: t * .9, damp: .27, pos: .2, soft: .42 }); noise(o, 0, .06, { f: 2600, dec: .006 }); yield; reson(o, 210, 2, .7); reson(o, 480, 2.2, .5); reson(o, 1500, 1, .25); filt(o, 'lp', 9000, .6); },
    *pizz(o, f) { const t = min(.75, .55 * pow(300 / f, .4)); for (let i = 0; i < 3; i++) { ks(o, i ? rr(.002, .014) : 0, f * (1 + (i - 1) * .0022), .5, { t60: t, damp: .4, pos: .22, soft: .5 }); } noise(o, 0, .06, { type: 'lp', f: 900, dec: .008 }); yield; reson(o, 270, 2, .9); reson(o, 620, 2, .5); filt(o, 'lp', 6000, .6); },
    *bass(o, f) { ks(o, 0, f, .8, { t60: 1.5, damp: .34, pos: .2, soft: .55 }); thump(o, 0, f * 1.05, f, .02, .22, .25); noise(o, 0, .08, { type: 'lp', f: 700, dec: .01 }); reson(o, 110, 1.5, .5); reson(o, 330, 1.5, .8); filt(o, 'lp', 4000, .6); yield; },
    *horn(o, f, d) { yield* brass(o, f, d, { base: 560, k: 3.4, att: .05, form: 680, fg: .8, nz: .012 }); },
    *trumpet(o, f, d) { yield* brass(o, f, d, { base: 1400, k: 5.2, att: .032, form: 1400, fg: 1.4, nz: .02 }); filt(o, 'lp', 9000, .6); },
    *tuba(o, f, d) { yield* brass(o, f, d, { n: 2, base: 420, k: 7, att: .04, fall: .55, form: 420, fg: .8, nz: .01 }); },
    *wah(o, f, d) { for (let i = 0; i < 2; i++) saw(o, 0, d, .5, f, { det: i * 8, vib: 32, vr: 6, vd: .12, scoop: -90 }); yield; const s = o.slice(), w = t => 380 + 1000 * sin(min(1, t / .16) * PI / 2) - 380 * min(1, max(0, t - .2) * 2.2); filt(o, 'bp', w, 2.2); filt(s, 'lp', t => w(t) * .8, .8); for (let i = 0; i < o.length; i++) o[i] = o[i] * .8 + s[i] * .5; envmul(o, t => min(1, t / .03)); },
    *strings(o, f, d) { yield* bows(o, f, d, { lp: 5400, att: .1 }); },
    *pad(o, f, d) { yield* bows(o, f, d, { n: 5, lp: 2400, att: .3, sp: 11, nz: .008 }); },
    *spicc(o, f) { yield* bows(o, f, .34, { n: 4, lp: 5600, att: .01, nz: .07 }); reson(o, 900, 1.2, .5); envmul(o, t => exp(-max(0, t - .05) / .055)); },
    *choir(o, f, d) { for (let i = 0; i < 5; i++) { yield* voice(o, i ? rr(0, .03) : 0, d - .04, .3, { f: [[0, f * .985], [.12, f]], v: [[0, 'u'], [.22, 'a']], fs: f > 330 ? 1.14 : .98, breath: .05, vib: 13, vr: rr(4.8, 6), det: (i - 2) * 5, drift: 4, tilt: 1700, env: t => min(1, t / .13) }); yield; } filt(o, 'lp', 5200, .6); },
    *flute(o, f, d) {
      let p = 0, z = rnd() * TAU; const n = o.length; for (let i = 0; i < n; i++) { const t = i / sr, vb = min(1, max(0, t - .18) * 4) * sin(TAU * 5.1 * t + z), e = min(1, t / .045) * (1 + .1 * vb); p += TAU * f * (1 + .0045 * vb - .013 * exp(-t / .03)) / sr; o[i] = e * (sin(p) + (.34 + .06 * vb) * sin(2 * p + .3) + .15 * sin(3 * p + 1) + .05 * sin(4 * p)) * .5; } yield;
      const e = t => min(1, t / .02) * (.55 + 1.1 * exp(-t / .04)); noise(o, 0, .045, { f, q: 5, dur: d, env: e }); yield; noise(o, 0, .03, { f: f * 2.01, q: 3, dur: d, env: e }); noise(o, 0, .012, { f: 3800, q: .7, dur: d, env: e });
    },
    *marimba(o, f) { const d = .32 * pow(300 / f, .6); modes(o, 0, [[f, 1, d], [f * 1.003, .3, d * 1.2], [f * 3.95, .3, d * .28], [f * 9.3, .08, d * .1]], .7, .0015); noise(o, 0, .14, { type: 'lp', f: 1500, dec: .006 }); yield; },
    *glock(o, f) { bell(o, 0, f, .6, .55 * pow(1000 / f, .5)); noise(o, 0, .04, { f: 5200, dec: .003 }); filt(o, 'lp', 9000, .6); yield; },
    *timp(o, f) { const g = x => f * x; thump(o, 0, g(1.07), g(1), .05, .42, .9, { att: .002 }); modes(o, 0, [[g(1.504), .6, .3], [g(1.99), .42, .24], [g(2.44), .32, .18], [g(2.9), .26, .14], [g(3.9), .2, .1], [g(5.1), .12, .07]], 1, .002); noise(o, 0, .7, { type: 'lp', f: 900, dec: .025 }); noise(o, 0, .35, { f: 1600, dec: .008 }); drive(o, 1.2); yield; },
    *taiko(o, f) { const k = f / 146.8; thump(o, 0, 140 * k, 70 * k, .035, .135, .9, { h: .2, att: .0015, k: .7 }); modes(o, 0, [[112 * k, .35, .12], [171 * k, .22, .07], [246 * k, .3, .05], [388 * k, .2, .035]], .8); noise(o, 0, 1, { type: 'lp', f: 1700, dec: .018 }); noise(o, 0, .55, { f: 2600, dec: .009 }); drive(o, 1.7); yield; },
    *snare(o, f) { const k = f / 146.8 * rr(.985, 1.015); modes(o, 0, [[212 * k, .55, .03], [348 * k, .42, .026], [524 * k, .25, .018]], .5); noise(o, 0, .55, { type: 'hp', f: 1900, q: .6, dec: .05 }); noise(o, .001, .42, { f: 3400, q: .6, dec: .075 }); noise(o, 0, .5, { f: 1300, dec: .009 }); filt(o, 'lp', 8800, .6); yield; },
    *shaker(o) { noise(o, 0, .3, { f: rr(6200, 7000), q: 1.3, att: .018, dec: .018 }); filt(o, 'lp', 9500, .6); yield; },
    *tamb(o) { noise(o, 0, .12, { f: 1900, dec: .01 }); for (let j = 0; j < 4; j++) modes(o, j * rr(.004, .012), [[rr(5200, 6200), 1, .05], [rr(6500, 7700), .8, .045], [rr(8000, 9500), .5, .04]], .16); noise(o, 0, .2, { f: 7600, q: 1.1, dec: .05 }); filt(o, 'lp', 10000, .6); yield; },
    *clap(o) { for (let p = 0; p < 7; p++) { const t = p ? rr(0, .026) : 0, f = rr(850, 1500); noise(o, t, .26, { f, q: 1.7, dec: rr(.012, .022) }); noise(o, t, .1, { f: f * 2.4, q: 1, dec: .008 }); } noise(o, .015, .08, { f: 1200, q: .8, dec: .06 }); yield; },
    *crash(o) { noise(o, 0, .26, { type: 'hp', f: 3200, q: .6, att: .003, dec: .5, dur: 2.2 }); yield; noise(o, 0, .3, { f: 5200, q: .8, dec: .16 }); const l = []; for (let i = 0; i < 12; i++) l.push([rr(1800, 8200), rr(.2, .8), rr(.25, .8)]); modes(o, 0, l, .05); yield; filt(o, 'lp', t => 9500 - 4200 * min(1, t), .6); },
    *block(o, f) { wood(o, 0, f * 5, .6, .028); yield; },
  };

  // ---- sound effects ----------------------------------------------------------------------------------------
  const D5 = 587.33, A5 = 880, D6 = 1174.66, E6 = 1318.5, A6 = 1760, D7 = 2349.3; // neutral in D major and D minor
  const chordstab = function* (o, t, dur, fs, a, lo, k, dec) { yield; const x = buf(dur); for (const f of fs) { for (let i = 0; i < 2; i++) saw(x, 0, dur, .3 / sqrt(fs.length), f, { det: i ? 7 : -7, scoop: -60, vib: 8 }); yield; } filt(x, 'lp', t => lo + k * min(1, t / .03) * exp(-t / dec), .8); yield; filt(x, 'lp', t => 2 * lo + 1.4 * k * exp(-t / dec), .6); yield; envmul(x, t => min(1, t / .012) * exp(-t / dec) * min(1, max(0, dur - t) / .05)); mix(o, x, t, a); };
  const crackle = (o, t0, dur, a, r0, r1, f, q = .7) => { const x = buf(dur); for (let i = 0; i < x.length; i++) { const u = i / x.length; if (rnd() < (r0 + (r1 - r0) * u) / sr) { const g = rr(.3, 1) * (rnd() < .5 ? -1 : 1) * (1 - u); x[i] += g; if (i + 2 < x.length) x[i + 2] -= g * .6; } } filt(x, 'bp', f, q); mix(o, x, t0, a * 12); };
  const bolt = (o, t, dur, a, f) => { noise(o, t, a * .8, { type: 'hp', f: 1200, dec: .005 }); crackle(o, t, dur, a, 1500, 160, k => f * (1 - .45 * k / dur), .8); const x = buf(dur); saw(x, 0, dur, 1, u => 118 + 60 * exp(-u * 14), { det: 0, drift: 90 }); let g = 1, c = 0; for (let i = 0; i < x.length; i++) { if (--c <= 0) { c = rr(.004, .022) * sr; g = rnd() < .62 ? rr(.4, 1) : 0; } x[i] *= g; } filt(x, 'bp', k => f * .75 * (1 - .4 * k / dur), .9); envmul(x, u => exp(-u / dur * 3.6)); mix(o, x, t, a * 2.4); };
  const whisk = (o, t, dur, a, f0, f1, q = 1.6) => noise(o, t, a, { f: u => f0 * pow(f1 / f0, u / dur), q, dur, env: u => sin(PI * min(1, u / dur)) ** 2 });
  const crowd = function* (o, n, fn) { for (let i = 0; i < n; i++) { yield* fn(i, i % 2 ? rr(220, 360) : rr(125, 190), i % 2 ? rr(1.12, 1.3) : rr(.92, 1.05)); } };
  const S = {
    *click(o) { thump(o, 0, 980, 560, .007, .016, .5); thump(o, 0, 1900, 1500, .006, .009, .16); noise(o, 0, .1, { f: 3400, dec: .0025 }); },
    *cardPick(o) { whisk(o, 0, .1, .2, 1700, 5200, 1); thump(o, .035, 480, 900, .016, .03, .42, { att: .004 }); noise(o, .03, .14, { f: 3000, dec: .003 }); },
    *cardDrop(o) { thump(o, 0, 310, 135, .018, .045, .7, { h: .25, k: .6 }); noise(o, 0, .8, { type: 'lp', f: 3000, dec: .013 }); noise(o, 0, .5, { f: 900, dec: .016 }); noise(o, .002, .1, { f: 4300, dec: .025 }); bell(o, .02, D6, .05, .12); },
    *cardBad(o) { for (const [t, f] of [[0, 185], [.115, 138.6]]) { const x = buf(.17); saw(x, 0, .17, .6, f, { drift: 6 }); saw(x, 0, .17, .4, f * 1.5, {}); filt(x, 'lp', 950, 1.1); envmul(x, u => min(1, u / .006) * exp(-u / .055) * min(1, (.17 - u) / .04)); mix(o, x, t); thump(o, t, f * 1.4, f, .012, .05, .4); noise(o, t, .12, { f: 1200, dec: .006 }); } },
    *elixirFull(o) { for (let i = 0; i < 6; i++) bubble(o, i * .042, 380 * pow(1.19, i), .3 + i * .04, 1.7, .026); bell(o, .24, A5, .22, .25); bell(o, .31, D6, .3, .4); bell(o, .33, D7, .06, .3); noise(o, .2, .025, { type: 'hp', f: 5200, att: .06, dec: .12 }); },
    *deploy(o, v) { thump(o, 0, 175, 56, .04, .11, 1, { h: .22, k: .75 }); noise(o, 0, 1, { type: 'lp', f: 1900, dec: .014 }); noise(o, .012, .4, { f: t => 900 - 500 * min(1, t / .2), q: .6, att: .02, dec: .075 }); rock(o, rr(.05, .09), .9, .1); drive(o, 1.3); const l = v % 2 ? [D6, A6, D7, A6] : [A5, E6, A6, D7]; l.forEach((f, i) => bell(o, .055 + i * .048 + rr(0, .012), f, .13 - i * .02, .16)); },
    *deployHeavy(o) { thump(o, 0, 135, 40, .06, .24, 1, { h: .3, k: .8 }); thump(o, .012, 78, 44, .05, .16, .5); noise(o, 0, .9, { type: 'lp', f: t => 2600 * exp(-t / .05) + 180, dec: .06 }); yield; noise(o, .02, .32, { f: 420, q: .5, att: .03, dec: .16 }); yield; for (let i = 0; i < 9; i++) rock(o, .06 + rnd() ** 1.6 * .5, rr(.8, 1.9), rr(.16, .34)); drive(o, 1.7); [D5, A5, D6].forEach((f, i) => bell(o, .08 + i * .06, f, .08, .22)); },
    *step(o) { thump(o, 0, rr(125, 145), 68, .012, .022, .5, { att: .003 }); noise(o, 0, .5, { f: rr(420, 640), q: .7, att: .003, dec: .016 }); noise(o, .018, .1, { f: 1500, att: .006, dec: .012 }); },
    *sword(o) { const k = rr(.93, 1.08); whisk(o, 0, .06, .12, 1400, 3200); modes(o, .028, [[1870 * k, .7, .045], [2760 * k, .8, .055], [3910 * k, .5, .04], [5230 * k, .28, .03]], .3, .001); noise(o, .028, .3, { f: 2900, q: .7, dec: .008 }); thump(o, .028, 300, 150, .012, .022, .5); filt(o, 'lp', 5600, .6); },
    *smash(o) { thump(o, 0, 185, 60, .03, .08, 1, { h: .28, k: .8 }); modes(o, 0, [[320, .5, .035], [540, .35, .025], [905, .3, .02]], 1.1); noise(o, 0, 1.1, { type: 'lp', f: 2900, dec: .018 }); noise(o, 0, 2, { f: 950, q: .6, dec: .034 }); modes(o, .003, [[1240, .3, .06], [2210, .16, .04]], .3); drive(o, 1.6); },
    *bow(o) { ks(o, 0, rr(165, 185), .7, { t60: .16, damp: .4, pos: .3, soft: .5 }); noise(o, 0, .12, { f: 1700, dec: .005 }); whisk(o, .012, .12, .2, 2100, 3900, 1.4); filt(o, 'lp', 5200, .6); },
    *cannon(o) { thump(o, 0, 210, 56, .035, .11, 1, { h: .3, k: .8 }); noise(o, 0, 1.4, { type: 'lp', f: t => 4600 * exp(-t / .05) + 500, dec: .055 }); noise(o, 0, 2, { f: 900, q: .5, dec: .06 }); noise(o, .02, .16, { f: 520, q: .5, att: .02, dec: .1 }); modes(o, 0, [[440, .3, .05], [690, .2, .04]], .4); drive(o, 1.8); },
    *bigcannon(o) { thump(o, 0, 165, 40, .05, .22, 1.1, { h: .34, k: .8 }); noise(o, 0, 1.7, { type: 'lp', f: t => 6000 * exp(-t / .08) + 300, dec: .1 }); noise(o, 0, 1.5, { f: 820, q: .5, dec: .09 }); yield; noise(o, .03, .32, { type: 'lp', f: 300, att: .03, dec: .3 }); modes(o, .002, [[310, .4, .12], [497, .3, .09], [820, .2, .06]], .5); drive(o, 2.2); noise(o, .06, .05, { f: 1500, q: .5, att: .05, dec: .2 }); },
    *slug(o) { thump(o, 0, 360, 90, .026, .07, 1, { h: .25, k: .5 }); modes(o, .002, [[172, .5, .06], [344, .35, .045], [860, .16, .03]], .7); noise(o, 0, .9, { type: 'lp', f: t => 4000 * exp(-t / .03) + 500, dec: .035 }); noise(o, 0, 1.7, { f: 940, q: .9, dec: .035 }); modes(o, .004, [[1660, .18, .05], [2480, .1, .035]], .4); drive(o, 1.5); },
    *flame(o) { thump(o, 0, 150, 66, .05, .11, .6, { att: .01, h: .2 }); noise(o, 0, .75, { f: t => 380 + 900 * exp(-((t - .09) ** 2) / .006), q: .6, att: .035, dec: .12, dur: .6, am: 90 }); noise(o, 0, .3, { type: 'lp', f: 240, att: .02, dec: .16, am: 60 }); crackle(o, .06, .4, .05, 90, 30, 2600); filt(o, 'lp', 5200, .6); },
    *spit(o) { thump(o, 0, 620, 210, .02, .035, .5, { att: .003 }); bubble(o, .022, rr(240, 320), .4, 2.4, .03); noise(o, 0, .22, { f: 2300, q: 1, att: .004, dec: .014 }); noise(o, .02, .1, { f: 900, q: 1.4, att: .02, dec: .05 }); filt(o, 'lp', 4600, .6); },
    *zap(o) { bolt(o, 0, .36, .5, rr(2500, 3100)); thump(o, 0, 420, 90, .015, .05, .5); filt(o, 'lp', 6800, .6); },
    *chain(o) { [0, .075, .15, .215].forEach((t, i) => bolt(o, t, .34 - i * .04, .5 * pow(.8, i), 3000 - i * 330)); yield; thump(o, 0, 480, 80, .018, .08, .6); noise(o, .05, .05, { f: 3500, q: .6, att: .05, dec: .14, am: 200 }); filt(o, 'lp', 6500, .6); },
    *spin(o) { for (let i = 0; i < 3; i++) { whisk(o, i * .125, .2, .5 - i * .06, 480 + i * 60, 1500 - i * 120, 1.3); whisk(o, i * .125 + .02, .15, .12, 2600, 3900, 1.2); } modes(o, .06, [[1450, .3, .1], [2330, .2, .08]], .08, .02); },
    *hit(o) { thump(o, 0, rr(230, 280), 105, .014, .028, .8, { h: .2, k: .8 }); noise(o, 0, .9, { type: 'lp', f: rr(1700, 2300), dec: .011 }); noise(o, 0, 1.1, { f: 1050, q: .7, dec: .018 }); },
    *hitStone(o) { for (let i = 0; i < 2; i++) rock(o, i * rr(.012, .03), rr(.9, 1.5), .5 - i * .25); thump(o, 0, 210, 105, .012, .035, .6); for (let i = 0; i < 3; i++) rock(o, rr(.05, .16), rr(.5, .8), .07); filt(o, 'lp', 5000, .6); },
    *arrowsFly(o) { for (let i = 0; i < 13; i++) { const t = pow(i / 13, .8) * .55; whisk(o, t, rr(.16, .28), .16 + .02 * i, rr(3000, 4300), rr(1100, 1700), 2.4); if (i % 5 === 4) yield; } for (let i = 0; i < 4; i++) ks(o, i * .03, rr(170, 230), .18, { t60: .12, damp: .45, soft: .5 }); filt(o, 'lp', 5800, .6); },
    *arrowsHit(o) { for (let i = 0; i < 9; i++) { const t = i ? rr(.01, .17) : 0, g = i ? rr(.35, .8) : .8, f = rr(380, 640); thump(o, t, 330, 150, .012, .02, g * .8); modes(o, t, [[f, .5, .035], [f * 1.9, .3, .022]], g * .6); noise(o, t, g * .7, { f: rr(1500, 2800), dec: .006 }); } drive(o, 1.2); filt(o, 'lp', 6500, .6); },
    *meteorFall(o) { const T = 1.06, e = t => pow(min(1, t / T), 1.7) * min(1, (T + .02 - t) / .03); noise(o, 0, .8, { f: t => 2700 * exp(-t * 1.75), q: 1.5, dur: T + .02, env: e, am: 70 }); noise(o, 0, .8, { type: 'lp', f: 190, dur: T + .02, env: t => e(t) * min(1, t / T), am: 40 }); yield; let p = 0; for (let i = 0; i < T * sr; i++) { const t = i / sr; p += TAU * (1750 * exp(-t * 1.25) * (1 + .012 * sin(TAU * 7 * t))) / sr; o[i] += .11 * e(t) * (sin(p) + .3 * sin(2 * p)); } crackle(o, .2, .86, .05, 40, 160, 2300); filt(o, 'lp', 6000, .6); },
    *meteorHit(o) {
      thump(o, 0, 150, 34, .07, .45, 1.1, { h: .4, att: .001, k: .9 }); thump(o, .03, 70, 40, .1, .4, .6); noise(o, 0, 2.4, { type: 'lp', f: t => 8000 * exp(-t / .16) + 260, dec: .22, dur: 1.5 }); yield; noise(o, .04, .8, { type: 'lp', f: 170, att: .05, dec: .5, dur: 1.9, am: 30 }); yield; drive(o, 2.4); yield;
      for (let i = 0; i < 30; i++) { const u = rnd() ** 1.5; rock(o, .12 + u * 1.35, rr(.7, 2.4), rr(.25, .62) * (1 - u * .72)); } noise(o, .05, .16, { f: 1900, q: .45, att: .08, dec: .4, dur: 1.7, am: 120 }); crackle(o, .25, 1.3, .06, 130, 20, 2800); filt(o, 'lp', 7500, .6);
    },
    *freeze(o) { noise(o, 0, .55, { type: 'hp', f: 1800, dec: .006 }); thump(o, 0, 260, 90, .03, .09, .5); crackle(o, 0, .5, .25, 420, 60, 3600, .8); noise(o, 0, .22, { f: t => 5200 - 2600 * min(1, t / .7), q: .8, att: .06, dec: .24, dur: 1.2 }); yield; for (let i = 0; i < 26; i++) { const u = rnd() ** 1.3; glass(o, u * .75, pick([D6, E6, A6, D7, D6 * 1.5, 2637, 3520]) * rr(.995, 1.01), .13 * (1 - u * .6), rr(.09, .24)); } noise(o, .05, .18, { type: 'lp', f: 300, att: .1, dec: .2 }); filt(o, 'lp', 7800, .6); },
    *thaw(o) { crackle(o, 0, .28, .3, 380, 60, 3000, .8); for (let i = 0; i < 10; i++) glass(o, rnd() ** 1.4 * .3, rr(1700, 4200), rr(.06, .16), rr(.02, .05)); for (let i = 0; i < 4; i++) bubble(o, .14 + i * .075 + rr(0, .02), rr(620, 1150), .14, 1.5, .022); filt(o, 'lp', 6500, .6); },
    *bones(o) { let t = 0, g = .055; for (let i = 0; i < 7; i++) { wood(o, t, (1500 - i * 95) * rr(.88, 1.12), .5 * pow(.86, i), rr(.018, .03)); if (rnd() < .5) wood(o, t + .012, rr(900, 1900), .16, .015); t += g * rr(.7, 1.3); } thump(o, 0, 240, 140, .015, .03, .25); filt(o, 'lp', 5200, .6); },
    *rockCrumble(o) { thump(o, 0, 150, 54, .04, .13, .8, { h: .25, k: .6 }); noise(o, 0, .8, { type: 'lp', f: t => 2600 * exp(-t / .1) + 300, dec: .13, dur: .9, am: 45 }); for (let i = 0; i < 26; i++) { const u = rnd() ** 1.5; rock(o, u * .75, rr(.7, 2.2), rr(.15, .45) * (1 - u * .7)); if (i % 9 === 8) yield; } drive(o, 1.4); filt(o, 'lp', 6000, .6); },
    *gears(o) {
      for (let i = 0; i < 4; i++) { const f = rr(520, 1150), t = i * .07 + rr(0, .03); modes(o, t, [[f, .6, .06], [f * 1.73, .5, .05], [f * 2.61, .35, .04], [f * 3.9, .18, .03]], .34 * pow(.8, i)); noise(o, t, .2, { f: 2200, dec: .006 }); }
      let p = 0; for (let i = 0; i < .55 * sr; i++) { const t = i / sr; p += TAU * 235 * (1 + .55 * exp(-t * 4) * sin(TAU * (19 + 10 * t) * t)) / sr; const w = min(1, t / .006) * exp(-t / .16); o[i + round(.05 * sr)] += .3 * w * (sin(p) + .4 * sin(2 * p) + .25 * sin(3 * p)); } for (let i = 0; i < 6; i++) wood(o, .2 + i * .032 * (1 + i * .13), 2100, .12, .008); thump(o, 0, 200, 90, .02, .05, .5); filt(o, 'lp', 6000, .6);
    },
    *poof(o) { noise(o, 0, .7, { type: 'lp', f: t => 380 + 1500 * exp(-((t - .035) ** 2) / .0012), att: .02, dec: .06 }); noise(o, .01, .14, { f: 2600, q: .6, att: .03, dec: .04 }); thump(o, 0, 240, 105, .025, .045, .4, { att: .005 }); bubble(o, .06, 520, .1, 1.6, .02); },
    *squeak(o, v) { const b = [760, 880, 690, 980][v % 4], d = rr(.13, .19); yield* voice(o, 0, d, .8, { f: [[0, b * .8], [d * .35, b * 1.3], [d, b * .85]], v: [[0, 'i'], [d * .5, 'e'], [d, 'u']], fs: 1.7, breath: .08, vib: 30, vr: 13, tilt: 1200, env: t => sin(PI * min(1, t / d)) ** .8 }); filt(o, 'lp', 5000, .6); },
    *roar(o, v) { const b = v ? 175 : 150; for (const k of [1, 1.013]) yield* voice(o, 0, .62, .6, { f: [[0, b * .8], [.1, b * 1.9], [.28, b * 1.5], [.62, b * .7]].map(([t, f]) => [t, f * k]), v: [[0, 'u'], [.12, 'a'], [.35, 'a'], [.6, 'o']], fs: 1.18, breath: .2, rough: .55, vib: 40, vr: 9, env: t => min(1, t / .04) * pow(max(0, 1 - t / .62), .8) }); yield; noise(o, .02, .16, { f: 900, q: .5, att: .05, dec: .14, am: 60 }); drive(o, 1.6); filt(o, 'lp', 4800, .6); },
    *towerHit(o) { thump(o, 0, 175, 64, .028, .08, .9, { h: .28, k: .6 }); noise(o, 0, .9, { type: 'lp', f: 2600, dec: .018 }); for (let i = 0; i < 4; i++) rock(o, i * .012, rr(.9, 1.5), 1); for (let i = 0; i < 6; i++) rock(o, rr(.07, .3), rr(.6, 1.1), .2); drive(o, 1.4); filt(o, 'lp', 5600, .6); },
    *towerFall(o) {
      noise(o, 0, .9, { f: 1500, q: .5, dec: .025 }); for (let i = 0; i < 5; i++) rock(o, i * .022, rr(1.2, 2.4), .5); thump(o, 0, 170, 44, .05, .2, .9, { h: .3, k: .7 }); yield;
      noise(o, .1, .8, { type: 'lp', f: t => 300 + 200 * sin(t * 2.4), dur: 3.1, env: kp([[0, 0], [.35, .7], [1, 1], [1.7, .7], [3, 0]]), am: 55 }); yield; noise(o, .15, .3, { f: 1100, q: .4, dur: 3, env: kp([[0, 0], [.5, .8], [1.2, 1], [3, 0]]), am: 90 }); yield;
      for (const [t, a] of [[.42, .5], [.78, .6]]) { yield; thump(o, t, 130, 50, .04, .14, a, { h: .3, k: .8 }); noise(o, t, a * 1.2, { type: 'lp', f: 2200, dec: .045 }); } thump(o, 1.12, 140, 33, .07, .45, 1.2, { h: .4, k: .9 }); noise(o, 1.12, 2.2, { type: 'lp', f: t => 6500 * exp(-t / .16) + 260, dec: .24, dur: 1.5 }); yield; drive(o, 1.9); yield;
      for (let i = 0; i < 74; i++) { const u = i < 50 ? rr(.12, 1.5) : 1.5 + rnd() ** 1.6 * 1.75; rock(o, u, rr(.7, 2.8) * (u > 2.2 ? .5 : 1), rr(.28, .75) * (u > 1.6 ? pow(max(0, 1 - (u - 1.6) / 1.9), 1.2) * .7 : 1)); if (i % 12 === 11) yield; } filt(o, 'lp', 7000, .6);
    },
    *kingWake(o) {
      yield* voice(o, 0, .17, .7, { f: [[0, 105], [.17, 122]], v: [[0, 'm'], [.17, 'u']], fs: .86, breath: .05, tilt: 900 }); yield* voice(o, .24, .5, 1.15, { f: [[0, 128], [.09, 205], [.25, 168], [.5, 96]], v: [[0, 'u'], [.07, 'a'], [.32, 'a'], [.5, 'o']], fs: .88, breath: .16, rough: .4, vib: 45, vr: 7, env: t => min(1, t / .02) * pow(max(0, 1 - t / .5), .55) }); yield;
      noise(o, .22, .16, { f: 1100, q: .7, att: .015, dec: .03 }); drive(o, 1.4); for (let i = 0; i < 4; i++) { modes(o, .6 + i * .055, [[1500, .4, .015], [2700, .25, .01]], .3); } const t = .84; modes(o, t, [[196, .7, .2], [331, .55, .24], [523, .5, .2], [872, .4, .15], [1410, .24, .1], [2290, .12, .06]], .5); thump(o, t, 160, 62, .03, .1, .8, { h: .2 }); noise(o, t, .5, { type: 'lp', f: 2600, dec: .012 }); filt(o, 'lp', 6500, .6);
    },
    *crown(o) {
      noise(o, 0, .1, { f: t => 2000 + 5200 * t, q: .7, att: .17, dec: .1 }); [D5, A5, D6, E6, A6].forEach((f, i) => bell(o, i * .055, f, .26 + i * .02, .5)); yield* chordstab(o, .22, 1.15, [146.83, 293.66, 440, 587.33, 880], .75, 500, 3000, .36); yield; thump(o, .22, 150, 73.4, .03, .18, .6, { h: .2 }); noise(o, .22, .13, { type: 'hp', f: 4200, dec: .28 }); yield;
      for (let i = 0; i < 12; i++) bell(o, .32 + i * .062 + rr(0, .02), pick([D6, E6, A6, D7, 2637]), .1 * (1 - i / 14), .2); filt(o, 'lp', 8500, .6);
    },
    *count(o) { thump(o, 0, 160, 73.4, .03, .12, .6, { h: .2, k: .5 }); modes(o, 0, [[440, .8, .13], [880, .5, .1], [1760, .2, .05]], .9, .002); yield* chordstab(o, 0, .34, [220, 440], .8, 450, 2600, .1); noise(o, 0, .25, { f: 1900, dec: .005 }); },
    *go(o) { thump(o, 0, 170, 55, .04, .16, .7, { h: .25, k: .6 }); yield* chordstab(o, 0, 1, [146.83, 293.66, 440, 587.33, 880], 1.9, 800, 5200, .3); yield; noise(o, 0, .3, { type: 'hp', f: 3600, dec: .3 }); noise(o, 0, .5, { type: 'lp', f: 2400, dec: .025 }); bell(o, 0, D6, .2, .4); bell(o, .05, A6, .1, .3); filt(o, 'lp', 8500, .6); },
    *overtime(o) { const f = 146.83; modes(o, 0, [[f, .6, .9], [f * 2, .7, .8], [f * 2.4, .4, .55], [f * 3, .3, .45], [f * 4, .3, .35], [f * 5.4, .16, .22], [f * 8.1, .07, .12]], .6, .002); noise(o, 0, .3, { type: 'lp', f: 3000, dec: .02 }); yield; yield* chordstab(o, .02, 1.9, [73.42, 146.83, 220, 293.66], 2, 380, 4200, .62); thump(o, 0, 130, 36.7, .06, .4, .8, { h: .3, k: .6 }); yield; for (let i = 0; i < 12; i++) thump(o, .9 + i * .06, 100, 73.4, .02, .08, .1 + .025 * i, { h: .2 }); yield; thump(o, 1.62, 140, 36.7, .05, .3, .8, { h: .3 }); yield; drive(o, 1.3); },
    *doubleElixir(o) { for (let i = 0; i < 9; i++) bubble(o, i * .036, 300 * pow(1.17, i), .28 + i * .02, 1.6, .028); whisk(o, 0, .42, .3, 500, 4200, .9); yield; for (const [t, f] of [[.36, A5], [.5, D6]]) { bell(o, t, f, .4, .42); bell(o, t, f * 2, .12, .3); yield* chordstab(o, t, .55, [f / 4, f / 2, f], .5, 500, 2600, .16); thump(o, t, 170, 73, .03, .1, .6); } for (let i = 0; i < 6; i++) bubble(o, .62 + i * .07, rr(700, 1500), .07, 1.5, .02); filt(o, 'lp', 8500, .6); },
    *cheer(o) {
      yield* crowd(o, 16, function* (i, f, s) { const t = rr(0, .22), d = rr(1.2, 1.85), h = rnd() < .5; yield* voice(o, t, d, .2, { f: [[0, f * .85], [.16, f * 1.32], [d * .55, f * rr(1.15, 1.3)], [d, f * .8]], v: h ? [[0, 'i'], [.12, 'e'], [.3, 'a'], [d, 'a']] : [[0, 'u'], [.25, 'o'], [d, 'e']], fs: s, breath: .16, rough: .12, vib: 35, vr: rr(4, 7), env: u => min(1, u / .07) * pow(max(0, 1 - u / d), .6) }); });
      noise(o, 0, .3, { f: 1300, q: .4, dur: 2.2, env: kp([[0, 0], [.2, 1], [1, .7], [2.15, 0]]), am: 80 }); yield; for (let i = 0; i < 34; i++) { const t = .15 + rnd() * 1.75; noise(o, t, .16 * (1 - t / 2.6), { f: rr(900, 1700), q: 1.6, dec: rr(.01, .02) }); } yield; let p = 0; const w = kp([[0, 1750], [.12, 2450], [.3, 2300], [.42, 1700]]); for (let i = 0; i < .42 * sr; i++) { const t = i / sr; p += TAU * w(t) / sr; o[i + round(.5 * sr)] += .045 * sin(p) * sin(PI * t / .42); } filt(o, 'lp', 5600, .6);
    },
    *gasp(o) { noise(o, 0, .35, { f: t => 900 + 3200 * t, q: .8, att: .1, dec: .05, dur: .3 }); yield* crowd(o, 12, function* (i, f, s) { const t = .1 + rr(0, .07), d = rr(.6, .9); yield* voice(o, t, d, .24, { f: [[0, f * .95], [.12, f * 1.35], [d, f * .82]], v: [[0, 'u'], [.1, 'o'], [d * .7, 'o'], [d, 'u']], fs: s, breath: .16, vib: 20, env: u => min(1, u / .06) * pow(max(0, 1 - u / d), .7) }); }); filt(o, 'lp', 4600, .6); },
    *whoosh(o) { noise(o, 0, .6, { f: kp([[0, 420], [.16, 2300], [.38, 620]]), q: 1, dur: .4, env: t => sin(PI * min(1, pow(t / .4, .75))) ** 2 }); noise(o, .05, .08, { f: 4600, q: .8, dur: .26, env: t => sin(PI * min(1, t / .26)) ** 2 }); },
    *coin(o) { for (const [t, f, a] of [[0, A6, .3], [.065, D7, .4]]) modes(o, t, [[f, 1, .13], [f * 1.004, .4, .16], [f * 2.41, .3, .06], [f * 3.87, .12, .03]], a, .0006); noise(o, 0, .14, { f: 5000, dec: .003 }); noise(o, .065, .14, { f: 5600, dec: .003 }); filt(o, 'lp', 9000, .6); },
    *tick(o, v) { const f = v ? 780 : 1040; wood(o, 0, f, .6, .026); thump(o, 0, f * .3, f * .2, .01, .03, .4); bell(o, 0, v ? A5 : D6, .06, .08); },
    *star(o) { bubble(o, 0, 420, .2, 2, .03); [D6, A6, D7].forEach((f, i) => bell(o, i * .06, f, .3 - i * .04, .4)); noise(o, .06, .07, { type: 'hp', f: 5000, att: .02, dec: .16 }); yield; for (let i = 0; i < 9; i++) bell(o, .2 + i * .055 + rr(0, .02), pick([A6, D7, 2637, 3520]), .07 * (1 - i / 10), .14); thump(o, 0, 240, 120, .02, .06, .4); filt(o, 'lp', 9000, .6); },
  };
  const LEN = { click: .12, cardPick: .3, cardDrop: .5, cardBad: .4, elixirFull: 1.3, deploy: .95, deployHeavy: 1.5, step: .2, sword: .4, smash: .6, bow: .3, cannon: .8, bigcannon: 1.6, slug: .5, flame: .8, spit: .35, zap: .5, chain: .9, spin: .6, hit: .3, hitStone: .35, arrowsFly: .95, arrowsHit: .45, meteorFall: 1.08, meteorHit: 2.6, freeze: 1.5, thaw: .7, bones: .65, rockCrumble: 1.2, gears: 1, poof: .4, squeak: .25, roar: .75, towerHit: .6, towerFall: 3.6, kingWake: 2, crown: 2.2, count: .8, go: 1.8, overtime: 2.9, doubleElixir: 1.5, cheer: 2.3, gasp: 1.1, whoosh: .45, coin: .8, tick: .3, star: 1.4 };

  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = imul(h ^ s.charCodeAt(i), 16777619); return h | 0; };
  // job: 'i|inst|midi|variant|dur|sr' or 's|name|variant|db'. Generator returning {x, sr}
  function* render(key) {
    const p = key.split('|'); sd = hash(key.slice(0, key.lastIndexOf('|'))) ^ 0x5bd1e995; for (let i = 0; i < 4; i++) rnd();
    if (p[0] === 'i') { sr = +p[5]; const o = buf(+p[4]); yield* INST[p[1]](o, hz(+p[2]), +p[4]); yield; const low = p[1] === 'timp' || p[1] === 'taiko' || p[1] === 'tuba' || p[1] === 'bass'; return { x: yield* finish(o, -20, { hp: low ? 30 : 60, tail: 56 }), sr }; }
    sr = 44100; const o = buf(LEN[p[1]]); yield* S[p[1]](o, +p[2]); yield; return { x: yield* finish(o, +p[3], { hp: p[1].startsWith('meteorH') || p[1] === 'towerFall' || p[1] === 'overtime' ? 28 : 40, mids: true }), sr };
  }
  return { render, names: Object.keys(S), insts: Object.keys(INST), LEN, kp, filt };
}

// ---------------------------------------------------------------------------------------------------------------
// 2. The score. Melodies are scale degrees (1 = D5), so the same theme works in D major and D minor.
//    '5,:3' = degree 5 an octave down for three 16ths, 'r' = rest, t = flat 7, L = leading tone, s = flat 6, m/M = minor/major 3rd.
// ---------------------------------------------------------------------------------------------------------------
const SCALE = { M: [0, 2, 4, 5, 7, 9, 11], m: [0, 2, 3, 5, 7, 8, 10] }, FIX = { t: 10, L: 11, s: 8, m: 3, M: 4 }, TONIC = 74;
const degree = (tok, mode) => { const [, a, d, o] = /^([b#]?)([1-7tLsmM])([',]*)$/.exec(tok); let n = d in FIX ? FIX[d] : SCALE[mode][d - 1]; n += a === 'b' ? -1 : a ? 1 : 0; for (const c of o) n += c === "'" ? 12 : -12; return n; };
const parseMel = (s, mode) => { let p = 0; const r = []; for (const w of s.split(/[\s|]+/)) { if (!w) continue; const [a, l] = w.split(':'); if (a !== 'r') r.push({ p, l: +l, n: TONIC + degree(a, mode) }); p += +l; } return r; };
const parseChord = (tok, mode) => {
  const [a, b] = tok.split('/'), sus = a.endsWith('~'), d = sus ? a.slice(0, -1) : a, S = SCALE[mode]; let c = d === 't' ? [10, 2, 5] : d === 's' ? [8, 0, 3] : [0, 2, 4].map(k => S[(d - 1 + k) % 7]); if (d === '5') c[1] = 11; if (sus) c[1] = (c[0] + 5) % 12;
  return { tok, pc: c.map(x => (x + 2) % 12), bass: ((b === '3' ? c[1] : b === '5' ? c[2] : c[0]) + 2) % 12 }; // pitch classes, D = 2
};
const T = {
  A: { ch: '1 1|4 4|1/3 6|2 5|1 1|t t|4 5|1 1',
    mel: '1:4 5,:3 1:1 3:6 2:2|1:4 6,:3 1:1 4:8|5:6 4:2 3:4 1:4|2:4 3:3 1:1 2:8|1:4 5,:3 1:1 3:6 2:2|2:4 t,:3 2:1 4:8|6:6 5:2 4:4 2:4|1:3 1:1 1:4 1:8',
    open: '1:4 5,:3 1:1 3:6 2:2|1:4 6,:3 1:1 4:8|5:6 4:2 3:4 1:4|2:4 3:3 1:1 2:8|1:4 5,:3 1:1 3:6 2:2|2:4 t,:3 2:1 4:8|6:6 5:2 4:4 2:4|1:3 1:1 1:4 3:4 5:4',
    ctr: '3,:8 5,:8|6,:6 5,:2 4,:8|5,:8 6,:8|6,:8 L,:8|3,:12 5,:4|4,:8 t,:8|1:8 L,:8|3,:16',
    fill: 'r:16|r:8 5:2 6:2 7:2 1\':2|r:16|r:8 5:2 6:2 L:2 2\':2|r:16|r:8 t:2 1\':2 2\':2 4\':2|r:16|r:8 5:1 6:1 L:1 1\':1 2\':2 1\':2' },
  B: { ch: '4 4|1/3 1/3|2 2|6 6|4 4|1/3 1/3|2 2|5~ 5',
    mel: '6:8 5:4 4:4|5:12 3:4|4:8 3:4 2:4|3:12 1:4|6,:4 1:4 4:6 5:2|3:6 2:2 1:8|2:4 3:3 4:1 5:8|5:6 4:2 2:8',
    ctr: '1:8 6,:8|5,:16|6,:8 5,:8|6,:8 1:8|4,:8 1:8|1:8 5,:8|6,:8 4,:8|2,:8 L,:8',
    echo: 'r:16|r:4 1:4 5,:3 1:1 3:4|r:16|r:4 6,:4 3,:3 6,:1 1:4|r:16|r:8 1:3 3:1 5:4|r:16|r:8 2:2 4:2 5:2 L:2' },
  C: { ch: '6 6|3 3|4 4|1/3 1/3|2 2|1/3 1/3|4 4|5 5', // menu: a light dance
    mel: '3:2 2:2 1:2 3:2 6:6 5:2|5:4 3:2 5:2 3:8|1:2 7,:2 6,:2 1:2 4:6 3:2|3:6 2:2 1:8|2:2 3:2 4:2 2:2 6:6 5:2|5:4 3:2 5:2 1\':8|6:4 1\':4 6:4 4:4|5:6 4:2 2:4 L,:4' },
  D: { ch: '6 6|6 6|4 4|5 5|6 6|4 4|t t|5 5', // battle: the head motif, brooding
    mel: '6,:4 3,:3 6,:1 1:6 7,:2|6,:4 3,:3 6,:1 3:8|4:6 3:2 1:4 6,:4|L,:4 1:3 L,:1 2:8|6,:4 3,:3 6,:1 1:6 2:2|1:4 6,:3 1:1 4:8|2:4 t,:3 2:1 4:6 5:2|2:6 3:2 5:4 L:4' },
  E: { ch: '1 1|t t|4 4|1 5~', mel: '1:4 5,:3 1:1 3:8|2:4 t,:3 2:1 4:8|4:4 1:3 4:1 6:8|5:16' }, // menu vamp
  F: { ch: '1 1|1 1|s s|t t|1 1|1/3 1/3|4 4|5 5', // overtime ostinato
    mel: '1:4 5,:3 1:1 3:8|r:12 5:4|6:4 5:3 4:1 3:8|2:4 3:3 4:1 5:8|1:4 5,:3 1:1 3:8|3:4 1:3 3:1 5:8|6:6 5:2 4:4 3:4|2:8 L,:8' },
};

class Arr {
  constructor(bpm, mode) { this.bpm = bpm; this.mode = mode; this.ev = []; this.bar = 0; this.n = 0; }
  get beats() { return this.bar * 4; }
  sec(ch, n) { this.bar += this.n; this.ch = ch.split(/[\s|]+/).map(c => parseChord(c, this.mode)); this.n = n || this.ch.length / 2; return this; }
  end() { this.bar += this.n; this.n = 0; this.ev.sort((a, b) => a.b - b.b); return this; }
  put(i, p, n, l, v, x) { if (p < this.n * 16) this.ev.push({ b: this.bar * 4 + p / 4, i, n, d: l / 4, v, ...x }); return this; }
  at(p) { return this.ch[Math.min(this.ch.length - 1, p >> 3)]; }
  // melody; from/to in bars; harm = add a chord-tone line below; sparse = only notes on strong beats
  mel(i, s, { o = 0, v = .8, art = .96, from = 0, to = 99, harm = 0, sparse = 0, x } = {}) {
    for (const e of parseMel(s, this.mode)) {
      if (e.p < from * 16 || e.p >= to * 16 || (sparse && (e.p % 8 || e.l < 3))) continue; let n = e.n; const acc = e.p % 16 === 0 ? 1.08 : e.p % 8 === 0 ? 1.02 : e.p % 4 ? .88 : .96;
      if (harm) { const c = this.at(e.p).pc; let h = n - 3; while (n - h < 9 && !c.includes(h % 12)) h--; if (!c.includes(h % 12)) h = n - 5; n = h; }
      this.put(i, e.p, n + o * 12, e.l * art, v * acc, x);
    } return this;
  }
  // chord voicing with the least movement from the previous one, lowest note within lo..hi
  voicing(c, prev, lo, hi) { let best, bc = 1e9; for (let m = lo; m <= hi; m++) { if (!c.pc.includes(m % 12)) continue; const v = [m]; for (let k = m + 1; v.length < 3; k++) if (c.pc.includes(k % 12)) v.push(k); const cost = prev ? v.reduce((s, x, j) => s + Math.abs(x - prev[j]), 0) + Math.abs(m - (lo + hi) / 2) * .15 : Math.abs(m - (lo + hi) / 2); if (cost < bc) { bc = cost; best = v; } } return best; }
  voices(lo, hi) { let p; return this.ch.map(c => p = this.voicing(c, p, lo, hi)); }
  hold(i, { lo, hi, v = .6, from = 0, to = 99, notes = 3 } = {}) { const vs = this.voices(lo, hi); for (let h = from * 2; h < Math.min(to * 2, this.ch.length); h++) { const two = h % 2 === 0 && this.ch[h + 1].tok === this.ch[h].tok; for (const n of vs[h].slice(-notes)) this.put(i, h * 8, n, two ? 15.8 : 7.8, v); if (two) h++; } return this; }
  // grid: one char per 16th, digits = velocity, cycles
  comp(i, grid, { lo, hi, v = .7, l = 2, strum = 0, notes = 3, from = 0, to = 99 }) { const g = grid.replace(/ /g, ''), vs = this.voices(lo, hi); for (let p = from * 16; p < Math.min(to, this.n) * 16; p++) { const k = +g[p % g.length]; if (k) { const c = vs[p >> 3].slice(-notes); c.forEach((n, j) => this.put(i, p, n, l, v * k / 9, { off: strum * (p % 8 ? c.length - 1 - j : j) })); } } return this; }
  arp(i, seq, { lo, hi, v = .6, st = 2, l = 2, from = 0, to = 99 }) { const q = seq.split(' '), vs = this.voices(lo, hi); for (let p = from * 16, k = 0; p < Math.min(to, this.n) * 16; p += st, k++) { const w = q[k % q.length]; if (w === '-') continue; const c = vs[p >> 3], j = +w, n = w === 'b' ? this.low(this.at(p), lo - 12) : c[j % 3] + 12 * (j / 3 | 0); this.put(i, p, n, l, v * (p % 8 ? p % 4 ? .8 : .92 : 1)); } return this; }
  low(c, lo) { let m = lo; while (m % 12 !== c.bass) m++; return m; }
  // bass pattern tokens 'pos kind len': r root, f fifth, o octave, a approach note into the next chord
  bass(i, pat, { lo = 33, v = .8, from = 0, to = 99, art = .9 } = {}) {
    const q = pat.split('|').map(b => b.trim().split(/\s+/).map(w => /(\d+)([rfoa]):(\d+)/.exec(w)).filter(Boolean));
    for (let b = from; b < Math.min(to, this.n); b++) for (const [, ps, k, l] of q[b % q.length]) { const p = b * 16 + +ps, c = this.at(p), r = this.low(c, lo); let n = r; if (k === 'o') n = r + 12; if (k === 'f') { n = lo; while (n % 12 !== c.pc[2]) n++; if (c.bass !== c.pc[0]) n = r; } if (k === 'a') { const nx = this.low(this.ch[((p >> 3) + 1) % this.ch.length], lo), S = SCALE[this.mode].map(x => (x + 2) % 12); n = nx + (nx > r ? -1 : 1); while (!S.includes(n % 12)) n += nx > r ? -1 : 1; if (nx === r) n = r; } this.put(i, p, n, +l * art, v * (+ps % 8 ? .85 : 1)); }
    return this;
  }
  perc(i, grid, { v = .8, n = 50, from = 0, to = 99 } = {}) { const g = grid.replace(/[ |]/g, ''); for (let p = from * 16; p < Math.min(to, this.n) * 16; p++) { const k = +g[(p - from * 16) % g.length]; if (k) this.put(i, p, n, 1, v * k / 9); } return this; }
  run(i, fn, a, b, n, v0, v1, note) { for (let k = 0; k < n; k++) this.put(i, a + (b - a) * k / n, note ? note(k) : 50, 1, v0 + (v1 - v0) * k / (n - 1)); return this; }
}
const STAMP = '7..57...8.......', ROLL = (a, i = 'snare', v0 = .2, v1 = .75) => a.run(i, 0, (a.n - 1) * 16 + 12, a.n * 16, 8, v0, v1);

function menuScore() {
  const a = new Arr(96, 'M'), LUTE = 'b 2 1 0 b 1 2 1 b 2 1 0 3 2 1 0', L = { lo: 57, hi: 64 }, P = { lo: 57, hi: 66 }, BS = '0r:7 8r:6|0r:7 8f:4 14a:2';
  a.sec(T.E.ch).arp('lute', LUTE, { ...L, v: .72 }).mel('glock', T.E.mel, { v: .55, o: 1 }).hold('pad', { ...P, v: .42 }).bass('bass', '0r:12', { v: .7 }).perc('shaker', '3.1.4.1.3.1.4.2.', { v: .42 }).comp('pizz', '........ ........ ....5... 6...4...', { lo: 62, hi: 69, v: .5 });
  a.sec(T.A.ch).mel('flute', T.A.mel, { v: .82 }).arp('lute', LUTE, { ...L, v: .66 }).bass('bass', BS, { v: .76 }).hold('pad', { ...P, v: .42, from: 4 }).perc('shaker', '4.2.5.2.4.2.5.3.', { v: .46 }).perc('tamb', '........7.......', { v: .3, from: 4 }).perc('block', '......4...5.....', { v: .3, n: 57, from: 2, to: 7 }).perc('clap', STAMP, { v: .5, from: 7 });
  a.sec(T.A.ch).mel('horn', T.A.open, { o: -1, v: .86 }).mel('glock', T.A.mel, { v: .3, sparse: 1, o: 1, to: 7 }).mel('flute', T.A.fill, { v: .6 }).hold('strings', { ...P, v: .4 }).comp('pizz', '....7...7...7...', { lo: 62, hi: 69, v: .56 }).arp('lute', LUTE, { ...L, v: .42 }).bass('bass', BS, { v: .8 }).perc('shaker', '4.2.5.2.4.2.5.3.', { v: .5 }).perc('tamb', '....6.......7...', { v: .42 }).perc('taiko', '7.........4.....', { v: .36, n: 45 }).perc('clap', STAMP, { v: .55, from: 7 });
  a.sec(T.B.ch).mel('strings', T.B.mel, { v: .82, art: 1.02 }).mel('flute', T.B.mel, { v: .46, o: 0, harm: 1, from: 4 }).mel('horn', T.B.ctr, { v: .42 }).mel('glock', T.B.echo, { v: .42, o: 1 }).arp('marimba', '0 2 1 2 3 2 1 2', { lo: 62, hi: 69, v: .5 }).hold('pad', { ...P, v: .44 }).bass('bass', '0r:8 8f:6|0r:8 8r:4 14a:2', { v: .74 }).perc('shaker', '3...4...3...4.2.', { v: .42 }).perc('tamb', '............6...', { v: .3 });
  a.sec(T.A.ch).mel('flute', T.A.mel, { v: .7, o: 0 }).mel('horn', T.A.mel, { v: .8, o: -1 }).mel('strings', T.A.ctr, { v: .54 }).comp('lute', '7...5...6...5.4.', { lo: 60, hi: 67, v: .62, strum: .014 }).comp('pizz', '..6...6...6...6.', { lo: 62, hi: 69, v: .4, notes: 2 }).bass('bass', BS, { v: .82 }).hold('choir', { ...P, v: .34, from: 4 }).perc('shaker', '4.2.5.2.4.2.5.3.', { v: .5 }).perc('tamb', '....6.......7...', { v: .46 }).perc('taiko', '8.....4.7.......', { v: .42, n: 45 }).perc('clap', STAMP, { v: .6, from: 7 });
  a.sec(T.C.ch).mel('marimba', T.C.mel, { v: .9 }).mel('flute', T.C.mel, { v: .5, o: 0, from: 4, harm: 1 }).comp('lute', '7..46.4.7..46.44', { lo: 60, hi: 67, v: .56, strum: .012 }).bass('bass', '0r:3 6f:2 8r:3 12f:3|0r:3 6f:2 8r:4 14a:2', { v: .78 }).comp('pizz', '....6.......6...', { lo: 62, hi: 69, v: .5 }).perc('tamb', '3.2.6.2.3.2.6.3.', { v: .46 }).perc('block', '6..5..4.....5.4.', { v: .32, n: 57 }).perc('taiko', '7.....5.7.......', { v: .34, n: 45 }).hold('pad', { ...P, v: .36, from: 4 });
  a.sec(T.A.ch).mel('strings', T.A.mel, { v: .72, art: 1 }).mel('horn', T.A.mel, { v: .84, o: -1 }).mel('trumpet', T.A.ctr, { v: .34 }).mel('flute', T.A.fill, { v: .6 }).mel('glock', T.A.mel, { v: .34, sparse: 1, o: 1 }).comp('lute', '7...5.4.6...5.4.', { lo: 60, hi: 67, v: .56, strum: .014 }).hold('choir', { ...P, v: .4 }).bass('bass', BS, { v: .82 }).bass('tuba', '0r:6 8f:6', { lo: 38, v: .5 }).perc('snare', '3..2 5.2. 3..2 5.23', { v: .3 }).perc('shaker', '4.2.5.2.4.2.5.3.', { v: .48 }).perc('tamb', '....6.......7...', { v: .48 }).perc('taiko', '8.....4.7.......', { v: .46, n: 45 }).perc('clap', STAMP, { v: .62, from: 7 });
  return a.end();
}

function battleScore(k) {
  const a = new Arr([126, 133, 142][k], k === 2 ? 'm' : 'M'), P = { lo: 57, hi: 66 }, hot = k > 0;
  const march = hot ? '7.35 6.35 7.35 6.56' : '6..3 6.3. 6..3 6.34', taiko = hot ? '9..5 ..7. 8..5 ..75' : '9..... 4. 7.....5.', spic = '0 0 2 0 1 0 2 1 0 0 2 0 3 2 1 2';
  const groove = (s, v = 1) => s.perc('snare', march, { v: (hot ? .56 : .46) * v, to: 7 }).perc('snare', '7..5 7... 8... ....', { v: .6 * v, from: 7 }).perc('taiko', taiko, { v: (hot ? .74 : .62) * v, n: 45 }).perc('shaker', hot ? '4262426242624263' : '4.2.5.2.4.2.5.2.', { v: .4 * v }).perc('timp', '8...............|8.......6.......', { n: 38, v: .56 * v });
  if (k < 2) {
    const BS = hot ? '0r:2 2r:2 4r:2 6f:2 8r:2 10r:2 12r:2 14a:2' : '0r:3 4f:3 8r:3 12f:2 14a:2';
    // theme, brass
    groove(a.sec(T.A.ch)).mel(hot ? 'trumpet' : 'horn', T.A.mel, { v: .9, art: .86 }).mel('horn', T.A.mel, { v: .7, o: -1, art: .86 }).arp('spicc', hot ? spic : '0 2 1 2 0 2 1 2', { lo: 57, hi: 64, v: hot ? .5 : .46, st: hot ? 1 : 2 }).bass('tuba', BS, { lo: 33, v: .72 }).bass('bass', BS, { v: .6 }).mel('flute', T.A.fill, { v: .5, o: hot ? 0 : 0 }).perc('clap', STAMP, { v: .55, from: 7 }).perc('crash', '7'.padEnd(128, '.'), { v: .55 }).perc('tamb', hot ? '3.4.7.4.3.4.7.4.' : '............6...', { v: .42 }); ROLL(a);
    // theme again, bigger
    groove(a.sec(T.A.ch)).mel('trumpet', T.A.open, { v: .84, art: .86 }).mel('trumpet', T.A.open, { v: .52, harm: 1, art: .86 }).mel('horn', T.A.ctr, { v: .62 }).mel(hot ? 'flute' : 'strings', T.A.open, { v: .5, o: hot ? 1 : 0 }).arp('spicc', hot ? spic : '0 0 2 0 1 0 2 0', { lo: 57, hi: 64, v: .5, st: hot ? 1 : 2 }).comp('pizz', '....6.......6...', { lo: 62, hi: 69, v: .5 }).bass('tuba', BS, { lo: 33, v: .76 }).bass('bass', BS, { v: .62 }).perc('clap', '....7.......7...', { v: hot ? .56 : .42, to: 7 }).perc('clap', STAMP, { v: .62, from: 7 }).perc('tamb', '3.4.7.4.3.4.7.4.', { v: .44 }); if (hot) a.perc('crash', '7'.padEnd(128, '.'), { v: .5 }); ROLL(a);
    // brooding motif in low strings and horns
    a.sec(T.D.ch).mel('horn', T.D.mel, { v: .84, art: .82 }).mel('strings', T.D.mel, { v: .56, o: -1, art: .9 }).mel('marimba', T.D.mel, { v: .5, o: 0, from: 4 }).arp('spicc', hot ? spic : '0 0 1 0 2 0 1 0', { lo: 55, hi: 62, v: .5, st: hot ? 1 : 2 }).comp('trumpet', '........ ........ ........ 7..7....', { lo: 62, hi: 69, v: .5, l: 1.4 }).bass('tuba', hot ? BS : '0r:3 6r:2 8r:3 14a:2', { lo: 33, v: .74 }).bass('bass', '0r:3 6r:2 8r:3 14a:2', { v: .6 }).perc('taiko', '9..5..7...5.7...', { v: hot ? .78 : .66, n: 45 }).perc('taiko', '....5.....5.....', { v: .5, n: 55 }).perc('snare', hot ? '3.33 7.33 3.33 7.35' : '..3. 6..3 ..3. 6.3.', { v: .46, to: 7 }).perc('timp', '8...............', { n: 47, v: .5, to: 2 }).perc('shaker', '4.2.5.2.4.2.5.2.', { v: .4 }); if (hot) a.perc('clap', '....7.......7...', { v: .5, to: 7 }).perc('crash', '7'.padEnd(128, '.'), { v: .45 }); a.run('snare', 0, 7 * 16, 8 * 16, 16, .12, .72);
    // B, soaring
    a.sec(T.B.ch).mel('strings', T.B.mel, { v: .86, art: 1.02 }).mel(hot ? 'trumpet' : 'flute', T.B.mel, { v: hot ? .66 : .6 }).mel('horn', T.B.ctr, { v: .6 }).mel('glock', T.B.echo, { v: .44, o: 1 }).mel('trumpet', T.B.echo, { v: .42, art: .7 }).arp('spicc', hot ? spic : '0 2 1 2 3 2 1 2', { lo: 57, hi: 64, v: .44, st: hot ? 1 : 2 }).bass('tuba', '0r:6 8f:4 14a:2', { lo: 33, v: .7 }).bass('bass', BS, { v: .56 }).perc('taiko', taiko, { v: hot ? .66 : .52, n: 45 }).perc('snare', hot ? march : '....5.......5.3.', { v: hot ? .46 : .5, to: 7 }).perc('tamb', '..4...5...4...5.', { v: .46 }).perc('shaker', '4.2.5.2.4.2.5.2.', { v: .4 }).perc('crash', '7'.padEnd(128, '.'), { v: .5 }).perc('timp', '8...............', { n: 43, v: .5, to: 1 }).run('timp', 0, 7 * 16 + 8, 8 * 16, 8, .16, .6, () => 45); ROLL(a, 'snare', .25, .8); if (hot) a.hold('choir', { ...P, v: .4 });
    // full statement
    groove(a.sec(T.A.ch), 1.06).mel('trumpet', T.A.mel, { v: .9, art: .88 }).mel('trumpet', T.A.mel, { v: .56, harm: 1, art: .88 }).mel('horn', T.A.mel, { v: .7, o: -1, art: .88 }).mel('strings', T.A.ctr, { v: .5 }).mel('flute', T.A.fill, { v: .56 }).mel('glock', T.A.mel, { v: .34, sparse: 1, o: 1 }).arp('spicc', hot ? spic : '0 0 2 0 1 0 2 0', { lo: 57, hi: 64, v: .46, st: hot ? 1 : 2 }).bass('tuba', BS, { lo: 33, v: .76 }).bass('bass', BS, { v: .62 }).perc('clap', '....7.......7...', { v: .5, to: 7 }).perc('clap', STAMP, { v: .62, from: 7 }).perc('tamb', '3.4.7.4.3.4.7.4.', { v: .44 }).perc('crash', '8'.padEnd(128, '.'), { v: .6 }); if (hot) a.hold('choir', { ...P, v: .36 }); a.run('snare', 0, 7 * 16 + 8, 8 * 16, 16, .1, .8).run('timp', 0, 7 * 16 + 8, 8 * 16, 8, .16, .6, () => 45);
    return a.end();
  }
  // overtime: D minor, driving ostinato, big drums
  const BIG = '9.55 7.55 9.55 7.77', BS = '0r:1 1r:1 2r:1 4r:1 5r:1 6o:1 8r:1 9r:1 10r:1 12r:1 13r:1 14a:2', O = '0 0 2 0 1 0 2 0 3 0 2 0 1 0 2 1';
  const over = (s, v = 1) => s.perc('taiko', BIG, { v: .78 * v, n: 45 }).perc('taiko', '....7.......7..5', { v: .56 * v, n: 54 }).perc('snare', '..2. 7..3 ..3. 7.33', { v: .58 * v, to: 7 }).perc('shaker', '5262526252625263', { v: .36 }).perc('timp', '9.......7.....5.', { n: 38, v: .62 * v }).perc('clap', '....7.......7...', { v: .46, to: 7 }).bass('tuba', '0r:3 6r:2 8r:3 14a:2', { lo: 33, v: .8 }).bass('bass', BS, { v: .62, art: 1.4 }).arp('spicc', O, { lo: 57, hi: 64, v: .58, st: 1 }).arp('spicc', O, { lo: 45, hi: 52, v: .42, st: 1 }).perc('crash', '8'.padEnd(64, '.'), { v: .56 });
  over(a.sec(T.F.ch)).mel('horn', T.F.mel, { v: .9, o: -1, art: .84 }).mel('trumpet', T.F.mel, { v: .56, o: 0, from: 4, art: .84 }).comp('trumpet', '........ ........ ........ 8..8..8.', { lo: 60, hi: 67, v: .5, l: 1.3, to: 4 }).hold('choir', { ...P, v: .44 }).run('snare', 0, 7 * 16, 8 * 16, 32, .08, .74);
  over(a.sec(T.A.ch)).mel('trumpet', T.A.mel, { v: .92, art: .86 }).mel('trumpet', T.A.mel, { v: .5, harm: 1, art: .86 }).mel('horn', T.A.mel, { v: .78, o: -1, art: .86 }).mel('strings', T.A.ctr, { v: .56 }).hold('choir', { ...P, v: .4 }).perc('clap', STAMP, { v: .7, from: 7 }); ROLL(a, 'snare', .25, .85);
  a.sec('s s|1/3 1/3|t t|s s|4 4|1/3 1/3|2 2|5~ 5').mel('strings', T.B.mel, { v: .94, art: 1.02 }).mel('trumpet', T.B.mel, { v: .66, art: .96 }).mel('horn', T.B.ctr, { v: .56, from: 4 }).hold('choir', { ...P, v: .5 }).arp('spicc', O, { lo: 57, hi: 64, v: .52, st: 1 }).bass('tuba', '0r:7 8r:7', { lo: 33, v: .8 }).bass('bass', BS, { v: .56, art: 1.4 }).perc('taiko', '9.....7. 9..5..7.', { v: .8, n: 45 }).perc('snare', '........7.......', { v: .66, to: 7 }).perc('tamb', '4.4.7.4.4.4.7.4.', { v: .42 }).perc('timp', '9.......6.......', { n: 38, v: .56, to: 7 }).perc('crash', '8'.padEnd(64, '.'), { v: .56 }).run('timp', 0, 7 * 16, 8 * 16, 16, .14, .66, () => 45).run('snare', 0, 7 * 16 + 8, 8 * 16, 16, .1, .85);
  over(a.sec(T.D.ch)).mel('horn', T.D.mel, { v: .92, art: .82 }).mel('strings', T.D.mel, { v: .7, o: 0 }).mel('trumpet', T.D.mel, { v: .5, o: 0, harm: 1, art: .82 }).hold('choir', { ...P, v: .4 }).run('snare', 0, 7 * 16, 8 * 16, 32, .08, .8);
  return a.end();
}

function stinger(name) {
  if (name === 'victory') {
    const a = new Arr(142, 'M'); a.sec('1 1|s t|1 1|1 1', 4);
    const m = "1:4 5,:3 1:1 3:4 5:4|m:3 m:1 m:4 4:3 4:1 4:4|5:4 6:2 L:2 1':14";
    a.mel('trumpet', m, { v: .95, art: .84 }).mel('trumpet', m, { v: .66, harm: 1, art: .84 }).mel('horn', m, { v: .8, o: -1, art: .84 }).mel('strings', m, { v: .5 }).bass('tuba', '0r:3 4r:3 8r:3 12r:3', { lo: 33, v: .8, to: 2 }).put('tuba', 32, 45, 6, .8).put('tuba', 40, 38, 14, .9).hold('choir', { lo: 57, hi: 66, v: .46, from: 1, to: 2 })
      .perc('taiko', '9..57...7...7...|9..57...9..57...|7...5.7.9.......', { v: .8, n: 45, to: 3 }).perc('snare', '6..36...6.3.6.3.|7..56...7..56...', { v: .5, to: 2 }).run('snare', 0, 32, 40, 12, .2, .8).run('timp', 0, 32, 40, 8, .2, .7, () => 45).perc('timp', '9...', { n: 38, v: .7, to: 1 }).put('crash', 16, 50, 1, .5).put('crash', 40, 50, 1, .75).put('timp', 40, 38, 1, .85).perc('clap', '7..57...7...7...', { v: .5, to: 2 }).put('clap', 40, 50, 1, .6);
    for (const n of [62, 66, 69]) a.put('choir', 40, n, 14, .6); [74, 78, 81, 86].forEach((n, j) => a.put('lute', 40, n - 12, 8, .8, { off: j * .02 }));
    "1 2 3 5 6 1' 2' 3' 5' 1''".split(' ').forEach((t, j) => a.put('glock', 41 + j * .95, TONIC + degree(t, 'M'), 2, .5 + j * .02)); a.put('glock', 52, 98, 4, .5);
    a.end(); return a;
  }
  if (name === 'defeat') {
    const a = new Arr(100, 'm'); a.sec('1 1|2 1', 2).mel('wah', '1:4 5,:3 1:1 m:4 2:4|b2:3', { o: -1, v: .95, art: .9 }).put('wah', 19.5, 62, 7, 1, { g: -3 }).mel('flute', '1:4 5,:3 1:1 m:4 2:4', { v: .34 })
      .comp('pizz', '7...7...7...7...', { lo: 57, hi: 64, v: .6, to: 1 }).put('tuba', 0, 38, 3, .7).put('tuba', 8, 41, 3, .7).put('tuba', 12, 40, 3, .7).put('tuba', 16, 39, 3, .7).put('tuba', 19.5, 38, 6, .8).hold('pad', { lo: 57, hi: 64, v: .5, to: 1 }).perc('snare', '..............33', { v: .3, to: 1 });
    a.put('pizz', 28, 69, 1, .7).put('pizz', 28, 57, 1, .6).put('pizz', 31, 62, 1, .8).put('pizz', 31, 50, 1, .8).put('timp', 31, 38, 1, .55).put('block', 31, 57, 1, .4); a.end(); return a;
  }
  const a = new Arr(112, 'M'); a.sec('1 1|4 5~', 2).mel('horn', '1:4 5,:3 1:1 3:4 5:4|4:6 3:2 2:12', { o: -1, v: .84, art: .9 }).mel('flute', '1:4 5,:3 1:1 3:4 5:4|4:6 3:2 2:12', { v: .56 }).hold('strings', { lo: 57, hi: 66, v: .5 }).bass('tuba', '0r:3 8r:6', { lo: 33, v: .7 }).perc('taiko', '8..5..5.7.......', { v: .6, n: 45 }).perc('snare', '5..25.2.5..2....', { v: .4, to: 1 }).perc('timp', '........8.......', { n: 45, v: .5, from: 1 });
  a.put('pizz', 28, 69, 1, .6).put('pizz', 30, 74, 1, .6).put('pizz', 31.5, 76, 1, .7).put('glock', 31.5, 88, 1, .4); a.end(); return a;
}

// Channel strips. sr: sample rate, zone: semitones per sample, sus: note is held for its length, rel: release seconds,
// db: level, pan, rev: reverb send, chk: plucked but choked at its length, var: round-robin variants (drums), jit: timing jitter ms
const CH = {
  lute: { sr: 32000, zone: 3, len: 1.4, db: -11, pan: -.32, rev: .28, jit: 7 }, pizz: { sr: 32000, zone: 3, len: .75, db: -7.5, pan: .3, rev: .34, jit: 7 }, bass: { sr: 22050, zone: 3, len: 1.1, chk: .07, db: -10, pan: 0, rev: .06, jit: 5 },
  horn: { sr: 32000, zone: 3, sus: 1, rel: .07, db: -11, pan: -.24, rev: .36, jit: 7 }, trumpet: { sr: 32000, zone: 3, sus: 1, rel: .05, db: -13, pan: .2, rev: .34, jit: 7 }, tuba: { sr: 22050, zone: 3, sus: 1, rel: .06, db: -13, pan: .06, rev: .14, jit: 6 }, wah: { sr: 32000, zone: 1, sus: 1, rel: .05, db: -7, pan: 0, rev: .25, jit: 4 },
  strings: { sr: 32000, zone: 3, sus: 1, rel: .12, db: -12.5, pan: -.12, rev: .42, jit: 10 }, pad: { sr: 22050, zone: 4, sus: 1, rel: .22, db: -15, pan: .1, rev: .5, jit: 12 }, spicc: { sr: 32000, zone: 4, len: .34, db: -9.5, pan: -.38, rev: .28, jit: 5 }, choir: { sr: 32000, zone: 4, sus: 1, rel: .18, db: -12, pan: .14, rev: .55, jit: 12 },
  flute: { sr: 32000, zone: 3, sus: 1, rel: .06, db: -12, pan: .34, rev: .42, jit: 9 }, marimba: { sr: 32000, zone: 4, len: 1, db: -9.5, pan: .4, rev: .3, jit: 7 }, glock: { sr: 32000, zone: 4, len: 1.6, db: -12.5, pan: -.42, rev: .4, jit: 7 },
  timp: { sr: 22050, zone: 4, len: 1.5, db: -11, pan: -.1, rev: .3, jit: 4 }, taiko: { sr: 32000, zone: 12, len: 1, db: -10, pan: .08, rev: .24, jit: 4, var: 2 }, snare: { sr: 44100, zone: 99, len: .5, db: -4.5, pan: .12, rev: .22, jit: 3, var: 3 },
  shaker: { sr: 32000, zone: 99, len: .16, db: -7.5, pan: .46, rev: .1, jit: 4, var: 3 }, tamb: { sr: 44100, zone: 99, len: .4, db: -5.5, pan: -.46, rev: .2, jit: 5, var: 2 }, clap: { sr: 32000, zone: 99, len: .45, db: -3, pan: 0, rev: .36, jit: 5, var: 2 }, crash: { sr: 32000, zone: 99, len: 2.2, db: -3.5, pan: -.2, rev: .24, jit: 3 }, block: { sr: 32000, zone: 99, len: .25, db: -8, pan: .3, rev: .3, jit: 5 },
};

// Sound effects: [variants, loudness dB, reverb bus 0 dry 1 room 2 hall, pitch jitter, max overlap, music duck 0..1, steal oldest]
const FX = {
  click: [2, -14, 0, .03, 3], cardPick: [2, -18.3, 0, .04, 3], cardDrop: [2, -12.5, 0, .04, 3], cardBad: [1, -18, 0, .01, 2], elixirFull: [1, -18.7, 1, 0, 1], deploy: [3, -13.5, 1, .06, 4], deployHeavy: [2, -13.5, 1, .04, 3, .3, 1],
  step: [4, -29.5, 0, .1, 4], sword: [4, -23, 1, .07, 4], smash: [3, -17, 1, .06, 4], bow: [3, -22.5, 0, .08, 4], cannon: [2, -18.5, 1, .06, 4], bigcannon: [2, -14.5, 1, .04, 3, .25, 1], slug: [2, -18.5, 1, .06, 4], flame: [2, -19.5, 1, .06, 4], spit: [3, -23.7, 0, .09, 4],
  zap: [3, -18, 1, .07, 4], chain: [2, -16.5, 1, .05, 3, .15], spin: [2, -22, 0, .05, 3], hit: [4, -20.2, 0, .1, 4], hitStone: [3, -23, 1, .1, 4], arrowsFly: [2, -23, 0, .04, 2], arrowsHit: [3, -21, 1, .05, 4], meteorFall: [1, -19, 1, .01, 2, .3, 1], meteorHit: [1, -9, 2, .03, 2, .65, 1],
  freeze: [1, -15.5, 2, .02, 2, .4, 1], thaw: [2, -22, 1, .05, 3], bones: [4, -23.5, 1, .07, 4], rockCrumble: [2, -17.5, 1, .05, 3], gears: [2, -21.5, 1, .04, 3], poof: [3, -22, 0, .08, 4], squeak: [4, -27, 0, .07, 3], roar: [2, -21, 1, .06, 3], towerHit: [3, -18.5, 1, .07, 4], towerFall: [1, -10, 2, .02, 2, .65, 1],
  kingWake: [1, -15, 1, .01, 1, .45, 1], crown: [1, -14.8, 2, 0, 2, .45, 1], count: [1, -14.7, 1, 0, 2, .2], go: [1, -12.5, 2, 0, 1, .4, 1], overtime: [1, -13, 2, 0, 1, .55, 1], doubleElixir: [1, -15.8, 1, 0, 1, .45, 1], cheer: [2, -20.2, 2, .03, 2], gasp: [2, -21, 1, .03, 2, .2], whoosh: [2, -23, 0, .05, 3], coin: [2, -19.8, 0, .03, 4], tick: [2, -11.5, 0, 0, 2], star: [1, -16, 1, 0, 3],
};
const UI_FX = ['click', 'cardPick', 'cardDrop', 'cardBad', 'whoosh', 'count', 'go', 'deploy', 'star', 'coin'];

// ---------------------------------------------------------------------------------------------------------------
// 3. Sample bank: renders buffers in a Worker, or in ~6 ms slices on the main thread if workers are not available
// ---------------------------------------------------------------------------------------------------------------
const zoneOf = (i, n) => { const c = CH[i]; return c.zone === 99 ? 50 : c.zone === 1 ? n : Math.round((n - 38) / c.zone) * c.zone + 38; };
function makeBank(useWorker, onStat) {
  const store = new Map(), queue = [], waiting = new Set(); let worker = null, flying = 0, local = null, gen = null, timer = 0, idle = 0, waiters = [], got = false; const inflight = new Set();
  const done = (key, x, sr) => { inflight.delete(key); if (store.has(key)) return; store.set(key, { x, sr, buf: null }); waiting.delete(key); waiters = waiters.filter(w => { if (w.keys.every(k => store.has(k))) { w.ok(); return false; } return true; }); };
  const goLocal = () => { if (worker) { try { worker.terminate(); } catch { } worker = null; } useWorker = false; flying = 0; for (const k of inflight) queue.unshift(k); inflight.clear(); pump(); };
  const slice = () => { timer = 0; const t0 = performance.now(); while (performance.now() - t0 < 6) { if (!gen) { const key = queue.shift(); if (!key) break; if (store.has(key)) continue; inflight.add(key); gen = local.render(key); gen.key = key; } const a = performance.now(), r = gen.next(); const ms = performance.now() - a; onStat.n++; onStat.max = Math.max(onStat.max, ms); if (ms > 50) onStat.over++; if (r.done) { done(gen.key, r.value.x, r.value.sr); gen = null; } } if (gen || queue.length) timer = setTimeout(slice, 10); };
  const pump = () => {
    if (!queue.length) { if (worker && !flying && !idle) idle = setTimeout(() => { idle = 0; if (worker && !flying && !queue.length) { worker.terminate(); worker = null; } }, 4000); return; }
    if (useWorker && !worker) try {
      worker = new Worker(URL.createObjectURL(new Blob([`const D=(${makeDSP})();onmessage=e=>{const g=D.render(e.data);let r;while(!(r=g.next()).done);postMessage({key:e.data,x:r.value.x,sr:r.value.sr},[r.value.x.buffer])}`], { type: 'text/javascript' })));
      worker.onmessage = ({ data }) => { got = true; flying--; done(data.key, data.x, data.sr); pump(); }; worker.onerror = e => { e.preventDefault && e.preventDefault(); goLocal(); }; const w = worker; setTimeout(() => { if (!got && worker === w) goLocal(); }, 6000);
    } catch { useWorker = false; }
    if (useWorker) { while (flying < 3 && queue.length) { const k = queue.shift(); if (store.has(k)) continue; flying++; inflight.add(k); worker.postMessage(k); } return; }
    local = local || makeDSP(); if (!timer) timer = setTimeout(slice, 0);
  };
  return {
    want(keys, front) { const add = keys.filter(k => !store.has(k) && !inflight.has(k)); if (front) { const s = new Set(add); for (let i = queue.length; i--;) if (s.has(queue[i])) queue.splice(i, 1); queue.unshift(...add); add.forEach(k => waiting.add(k)); } else for (const k of add) if (!waiting.has(k)) { waiting.add(k); queue.push(k); } pump(); },
    has: k => store.has(k), ready(keys) { this.want(keys, true); return keys.every(k => store.has(k)) ? Promise.resolve() : new Promise(ok => waiters.push({ keys, ok })); },
    get(k) { const e = store.get(k); if (!e) return null; if (!e.buf) { e.buf = new AudioBuffer({ length: e.x.length, sampleRate: e.sr, numberOfChannels: 1 }); e.buf.copyToChannel(e.x, 0); e.x = null; } return e.buf; },
    stats() { let bytes = 0, n = 0; for (const e of store.values()) { bytes += (e.buf ? e.buf.length : e.x.length) * 4; n++; } return { n, bytes, queued: queue.length + inflight.size, worker: useWorker }; },
  };
}
const fxKey = (n, v) => `s|${n}|${v}|${FX[n][1]}`, fxKeys = n => Array.from({ length: FX[n][0] }, (_, v) => fxKey(n, v));

// All arrangements, plus the longest duration each sampled zone is needed for
function* makeScores() {
  const list = { menu: [menuScore()], battle: [] }, len = {}, ks = {}; yield; for (let k = 0; k < 3; k++) { list.battle.push(battleScore(k)); yield; } for (const n of ['victory', 'defeat', 'draw']) list[n] = [stinger(n)]; yield;
  for (const arrs of Object.values(list)) for (const a of arrs) for (const e of a.ev) { const c = CH[e.i], z = zoneOf(e.i, e.n), k = e.i + z; e.z = z; e.k = k; len[k] = Math.max(len[k] || 0, c.sus ? e.d * 60 / a.bpm + c.rel * 4 + .05 : c.len); }
  const key = (e, v) => `i|${e.i}|${e.z}|${v}|${(Math.ceil(len[e.k] * 10) / 10).toFixed(1)}|${CH[e.i].sr}`;
  for (const arrs of Object.values(list)) for (const a of arrs) { const s = new Set(); for (const e of a.ev) { e.keys = ks[e.k] || (ks[e.k] = Array.from({ length: CH[e.i].var || 1 }, (_, v) => key(e, v))); s.add(e.keys); } a.keys = [...s].flat(); a.first = [...new Set(a.ev.filter(e => e.b < 32).map(e => e.keys))].flat(); }
  return list;
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Engine
// ---------------------------------------------------------------------------------------------------------------
const db = x => Math.pow(10, x / 20), MUSIC_DB = -1.8, SFX_DB = -2;
function makeGraph(ctx) {
  const g = (v, to) => { const n = ctx.createGain(); n.gain.value = v; if (to) n.connect(to); return n; }, filt = (type, f, gain = 0, q = .7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.gain.value = gain; n.Q.value = q; return n; };
  // master: rumble filter, soft top, limiter, make-up trim, soft clip that can never exceed 0.97
  const sum = g(1), hp = filt('highpass', 28), sh = filt('highshelf', 8000, -1.5), lim = ctx.createDynamicsCompressor(), trim = g(.8), clip = ctx.createWaveShaper(), out = g(1);
  lim.threshold.value = -9; lim.knee.value = 8; lim.ratio.value = 9; lim.attack.value = .003; lim.release.value = .16;
  const N = 2049, cv = new Float32Array(N); for (let i = 0; i < N; i++) { const x = (i / (N - 1) * 2 - 1) * 1.5, a = Math.abs(x); cv[i] = Math.sign(x) * (a < .72 ? a : .72 + .25 * Math.tanh((a - .72) / .25)); } clip.curve = cv; clip.oversample = 'none';
  sum.connect(hp).connect(sh).connect(lim).connect(trim).connect(clip).connect(out).connect(ctx.destination);
  // reverb: generated hall impulse, darkening as it decays
  const len = Math.floor(1.7 * ctx.sampleRate), ir = ctx.createBuffer(2, len, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let z = 0, s = c ? 77 : 13; for (let i = Math.floor(.014 * ctx.sampleRate); i < len; i++) { const t = i / ctx.sampleRate; s = Math.imul(s, 1664525) + 1013904223 | 0; const w = s / 2147483648, k = .62 * Math.exp(-t * 2.4) + .05; z += (w - z) * k; d[i] = z * Math.exp(-t * 3.9) * Math.min(1, (t - .014) / .012) / Math.sqrt(k); } for (let e = 0; e < 7; e++) d[Math.floor((.013 + .0107 * e * (1 + .13 * c) + .003 * c) * ctx.sampleRate)] += (e % 2 ? -1 : 1) * 1.6 * Math.exp(-e * .35); }
  const conv = ctx.createConvolver(); conv.buffer = ir; const cut = filt('highpass', 170); cut.connect(conv).connect(g(.62, sum));
  const duck = g(1, sum), music = g(1, duck), musicRev = g(1, cut), sfx = g(db(SFX_DB), sum), sfxRev = g(db(SFX_DB), cut);
  const bus = [0, .16, .42].map(s => { const b = g(1, sfx); if (s) b.connect(g(s, sfxRev)); return b; });
  return { ctx, out, sum, music, musicRev, sfx, sfxRev, duck, bus, g };
}
const panner = (ctx, p) => { if (ctx.createStereoPanner) { const n = ctx.createStereoPanner(); n.pan.value = p; return n; } return ctx.createGain(); };

// A playing piece of music. pump() schedules every note that starts before `horizon`; late notes are skipped, never bunched up.
class Track {
  constructor(G, bank, name, arrs, k, loop) { Object.assign(this, { G, bank, name, arrs, loop, k, want: k, idx: 0, t0: 0, sw: Infinity, live: 0, strips: {}, over: false, until: 0, seed: 7 }); this.a = arrs[k] || arrs[0]; this.out = G.g(1, G.music); this.rev = G.g(1, G.musicRev); this.src = new Set(); }
  rnd() { this.seed = Math.imul(this.seed, 1664525) + 1013904223 | 0; return this.seed / 2147483648; }
  strip(i) { let s = this.strips[i]; if (!s) { const c = CH[i], p = panner(this.G.ctx, c.pan), n = this.G.g(db(c.db + 20 + MUSIC_DB - 11)); n.connect(p); p.connect(this.out); const r = this.G.g(c.rev, this.rev); n.connect(r); s = this.strips[i] = n; } return s; }
  start(t, fade = 0) { this.t0 = t; for (const n of [this.out, this.rev]) { n.gain.setValueAtTime(fade ? .0001 : 1, t); if (fade) n.gain.linearRampToValueAtTime(1, t + fade); } }
  note(e, t, spb, mute) {
    if (mute || this.live > 64 || (this.live > 48 && (e.i === 'shaker' || e.i === 'tamb'))) return; const c = CH[e.i], b = this.bank.get(e.keys[e.keys.length > 1 ? (this.rr = (this.rr | 0) + 1) % e.keys.length : 0]) || this.bank.get(e.keys[0]); if (!b) return;
    const ctx = this.G.ctx, s = ctx.createBufferSource(), g = ctx.createGain(), at = Math.max(ctx.currentTime, t + (e.off || 0) + this.rnd() * c.jit / 1000); s.buffer = b; const r = Math.pow(2, ((c.zone === 99 ? 0 : e.n - e.z) + this.rnd() * (c.zone === 99 ? .25 : .035)) / 12); s.playbackRate.value = r;
    const v = Math.pow(Math.min(1.1, e.v * (1 + .07 * this.rnd())), 1.15); g.gain.value = v; let end = at + b.duration / r;
    const rel = c.rel || c.chk; if (rel) { const off = at + e.d * spb; g.gain.setValueAtTime(v, off); g.gain.setTargetAtTime(0, off, rel); end = Math.min(end, off + rel * 5.5); if (e.g) { s.playbackRate.setValueAtTime(r, at + e.d * spb * .3); s.playbackRate.linearRampToValueAtTime(r * Math.pow(2, e.g / 12), off); } }
    s.connect(g).connect(this.strip(e.i)); s.start(at); s.stop(end); this.live++; this.src.add(s); s.onended = () => { this.live--; this.src.delete(s); s.disconnect(); g.disconnect(); }; this.until = Math.max(this.until, end);
  }
  pump(now, horizon, mute) {
    if (this.over) return;
    if (this.want !== this.k && this.sw === Infinity && this.arrs[this.want]) { // change arrangement at the next bar line, with a short drum fill leading in
      const a = this.arrs[this.want]; if (!a.first.every(k => this.bank.has(k))) this.bank.want(a.first, true); else {
        const bar = 240 / this.a.bpm, from = Math.max(horizon, now + .05); this.sw = this.t0 + Math.ceil((from - this.t0) / bar) * bar; const room = this.sw - from, st = 60 / this.a.bpm / 4, n = Math.min(8, Math.floor(room / st)); const mk = (i, p) => { const c = CH[i], z = zoneOf(i, p), m = a.ev.find(e => e.i === i && e.z === z) || a.ev.find(e => e.i === i); return m && { ...m, n: p }; };
        const sn = mk('snare', 50), tp = mk('timp', 38), cr = mk('crash', 50); for (let j = n; j > 0; j--) { if (sn) this.note({ ...sn, v: .75 - j * .06 }, this.sw - j * st, st * 4, mute); if (tp && j % 2 === 0) this.note({ ...tp, v: .6 - j * .04 }, this.sw - j * st, st * 4, mute); } if (cr) this.note({ ...cr, v: .8 }, this.sw, st * 4, mute);
      }
    }
    for (let guard = 0; guard < 20000; guard++) {
      const spb = 60 / this.a.bpm, len = this.a.beats * spb;
      if (this.idx >= this.a.ev.length) { if (!this.loop) { if (this.sw === Infinity) { this.over = true; this.endAt = Math.max(this.until, this.t0) + 1.2; } return; } this.idx = 0; this.t0 += len; if (now > this.t0 + len) this.t0 += Math.floor((now - this.t0) / len) * len; continue; }
      const e = this.a.ev[this.idx], t = this.t0 + e.b * spb;
      if (t >= this.sw - .001) { if (this.sw > horizon) return; this.k = this.want; this.a = this.arrs[this.k]; this.t0 = this.sw; this.idx = 0; this.sw = Infinity; continue; }
      if (t > horizon) return; this.idx++; if (t >= now - .03) this.note(e, t, spb, mute);
    }
  }
  stop(t, fade) { this.over = true; this.endAt = t + fade * 1.05 + .1; for (const n of [this.out, this.rev]) { n.gain.cancelScheduledValues(t); n.gain.setTargetAtTime(0, t, fade / 4); } for (const s of this.src) try { s.stop(this.endAt); } catch { } }
  free() { for (const s of this.src) try { s.stop(); } catch { } this.out.disconnect(); this.rev.disconnect(); for (const s of Object.values(this.strips)) s.disconnect(); }
}

export function createAudio({ worker = true, warm = true } = {}) {
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext), stat = { max: 0, over: 0, n: 0 }; let ctx = null, G = null, dead = !AC, muted = false, mv = 1, sv = 1, name = null, pend = false, inten = 0, susp = false, timer = 0, cur = null, old = [], scores = null, prep = null, bank = null, act = 0;
  const last = {}, live = {}, lastV = {}, S = () => { while (!scores) scoreStep(); return scores; }, scoreStep = () => { prep = prep || makeScores(); const r = prep.next(); if (r.done) scores = r.value; }, B = () => bank || (bank = makeBank(worker && typeof Worker !== 'undefined', stat));
  const safe = f => (...a) => { try { return f(...a); } catch (e) { if (typeof window !== 'undefined' && window.__audioDebug) throw e; } };
  // everything is queued in the order it will be needed, starting shortly after load
  const warmUp = () => { const s = S(), b = B(); b.want(UI_FX.flatMap(fxKeys)); b.want(s.menu[0].first); b.want(s.menu[0].keys); b.want(s.battle[0].first); b.want(Object.keys(FX).flatMap(fxKeys)); for (const a of [...s.battle, ...s.victory, ...s.defeat, ...s.draw]) b.want(a.keys); };
  const warmStep = () => { if (scores) return warmUp(); scoreStep(); setTimeout(safe(warmStep), 0); };
  if (!dead && warm && typeof Worker !== 'undefined' && worker) setTimeout(safe(warmStep), 250);
  const vol = () => { if (!G) return; const t = ctx.currentTime; for (const [n, v] of [[G.music, mv * mv], [G.musicRev, mv * mv], [G.sfx, sv * sv * db(SFX_DB)], [G.sfxRev, sv * sv * db(SFX_DB)], [G.out, muted ? 0 : 1]]) n.gain.setTargetAtTime(v, t, .03); };
  const look = () => typeof document !== 'undefined' && document.hidden ? 1.3 : .32;
  const tick = safe(() => {
    if (!ctx || ctx.state !== 'running') return; const now = ctx.currentTime;
    if (pend) { const arrs = name && S()[name]; if (!arrs) { pend = false; } else { const loop = name === 'menu' || name === 'battle', k = loop ? Math.min(inten, arrs.length - 1) : 0, a = arrs[k]; if (a.first.every(x => B().has(x))) { pend = false; const had = cur && !cur.over; cur = new Track(G, B(), name, arrs, k, loop); cur.start(now + .06, name === 'menu' && had ? .5 : 0); } } }
    if (cur) { cur.pump(now, now + look(), muted); if (cur.over && now > cur.endAt) { cur.free(); cur = null; } }
    old = old.filter(t => now < t.endAt || (t.free(), false)); if (!cur && !old.length && !pend) { clearInterval(timer); timer = 0; }
  });
  const run = () => { if (ctx && !susp && !timer && (cur || pend || old.length)) timer = setInterval(tick, 50); };
  const unlock = safe(() => {
    if (dead) return; if (!ctx) { try { ctx = new AC({ latencyHint: 'interactive' }); } catch { dead = true; ctx = null; return; } G = makeGraph(ctx); if (muted) G.out.gain.value = 0; vol(); const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(); pend = !!name; warmUp(); }
    susp = false; if (ctx.state !== 'running' && ctx.state !== 'closed') { const p = ctx.resume(); if (p && p.catch) p.then(run, () => { }); } run();
  });
  const music = safe(n => {
    n = n || null; if (dead || (n && !(n in S())) || (n === name && (cur && (!cur.over || ctx.currentTime < cur.endAt) || pend || !ctx))) return; name = n; if (n !== 'battle') inten = 0; if (!ctx) return;
    if (cur) { const t = ctx.currentTime; if (!cur.over || t < cur.endAt) { cur.stop(t, n === null ? 1 : n === 'menu' ? 1.2 : n === 'battle' ? .8 : .35); old.push(cur); } else cur.free(); cur = null; }
    pend = !!n; if (n) { const a = S()[n]; B().want(a[Math.min(n === 'battle' ? inten : 0, a.length - 1)].keys, true); B().want(a[0].first, true); } run();
  });
  const playFx = (n, v, x, vv, rate) => {
    const f = FX[n], b = B().get(fxKey(n, v)); if (!b) return; const t = ctx.currentTime, s = ctx.createBufferSource(), g = ctx.createGain(), p = panner(ctx, Math.max(-1, Math.min(1, x)) * .7), L = live[n] || (live[n] = []); s.buffer = b; s.playbackRate.value = Math.max(.25, Math.min(4, rate * (1 + (Math.random() * 2 - 1) * f[3])));
    g.gain.value = vv * Math.pow(.84, L.length); s.connect(g).connect(p).connect(G.bus[f[2]]); const h = { s, g }; L.push(h); act++; s.onended = () => { act--; const i = L.indexOf(h); if (i >= 0) L.splice(i, 1); s.disconnect(); g.disconnect(); p.disconnect(); }; s.start();
    if (f[5]) { const d = G.duck.gain, q = 1 - f[5] * Math.min(1, vv); d.cancelScheduledValues(t); d.setTargetAtTime(q, t, .025); d.setTargetAtTime(1, t + Math.min(1.1, b.duration * .45), .4); }
  };
  const sfx = safe((n, { x = 0, vol = 1, rate = 1 } = {}) => {
    const f = FX[n]; if (dead || !f || !ctx || muted || ctx.state !== 'running' || !(vol > 0)) return; const now = performance.now(); if (now - (last[n] || -1e9) < 35) return;
    const L = live[n] || []; if (L.length >= f[4]) { if (!f[6]) return; const h = L.shift(); h.g.gain.setTargetAtTime(0, ctx.currentTime, .02); try { h.s.stop(ctx.currentTime + .12); } catch { } } if (act >= 26 && !f[6]) return; last[n] = now;
    const c = f[0], v = lastV[n] = c > 1 ? ((lastV[n] === undefined ? Math.random() * c | 0 : lastV[n]) + 1 + (Math.random() * (c - 1) | 0)) % c : 0, key = fxKey(n, v); vol = Math.min(1.6, vol);
    if (B().has(key)) playFx(n, v, x, vol, rate); else B().ready([key]).then(safe(() => { if (performance.now() - now < 140 && ctx.state === 'running') playFx(n, v, x, vol, rate); }));
  });
  // offline render for tests: music track (opts.plan = [[seconds, intensity]...], opts.fx = [[seconds, name, vol]...] on top) or a single effect; opts.stereo returns [L, R]
  const renderTest = async (n, seconds, { plan = [], intensity: k0 = 0, variant = 0, stereo = false, solo, fx = [], quiet = false } = {}) => {
    const sr = 44100, oc = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr), g = makeGraph(oc), arrs = S()[n]; if (quiet) g.music.gain.value = g.musicRev.gain.value = 0;
    await B().ready([...new Set(fx.flatMap(f => fxKeys(f[1])))]); fx.forEach(([t, f, v = 1], i) => { const s = oc.createBufferSource(), a = g.g(v, g.bus[FX[f][2]]); s.buffer = B().get(fxKey(f, i % FX[f][0])); s.playbackRate.value = 1 + FX[f][3] * Math.sin(i * 7); s.connect(a); s.start(t); if (FX[f][5]) { g.duck.gain.setTargetAtTime(1 - FX[f][5], t, .025); g.duck.gain.setTargetAtTime(1, t + Math.min(1.1, s.buffer.duration * .45), .4); } });
    if (arrs) {
      await B().ready([...new Set(arrs.flatMap(a => a.keys))]); const tr = new Track(g, B(), n, arrs, Math.min(k0, arrs.length - 1), n === 'menu' || n === 'battle'); if (solo) { const f = tr.note; tr.note = function (e, ...r) { if (solo.includes(e.i)) f.call(this, e, ...r); }; } tr.start(.02); const step = t => { for (const [pt, k] of plan) if (t >= pt) tr.want = k; tr.pump(t, t + .32); };
      step(0); for (let t = .25; t < seconds; t += .25) oc.suspend(t).then(() => { step(oc.currentTime); oc.resume(); });
    } else { if (!FX[n]) throw new Error('unknown sound ' + n); await B().ready([fxKey(n, variant)]); const s = oc.createBufferSource(); s.buffer = B().get(fxKey(n, variant)); s.connect(g.bus[FX[n][2]]); s.start(); }
    const r = await oc.startRendering(), L = r.getChannelData(0), R = r.getChannelData(1); if (stereo) return [L, R]; const m = new Float32Array(L.length); for (let i = 0; i < m.length; i++) m[i] = (L[i] + R[i]) / 2; return m;
  };
  return {
    unlock, get muted() { return muted; }, setMuted: safe(b => { muted = !!b; vol(); }), setMusicVolume: safe(v => { mv = Math.max(0, Math.min(1, +v || 0)); vol(); }), setSfxVolume: safe(v => { sv = Math.max(0, Math.min(1, +v || 0)); vol(); }),
    music, intensity: safe(k => { inten = Math.max(0, Math.min(2, k | 0)); if (name === 'battle' && !dead) { B().want(S().battle[inten].keys, true); if (cur && !cur.over && cur.name === 'battle' && cur.sw === Infinity) cur.want = inten; else if (cur) cur.want = inten; } }), sfx,
    suspend: safe(() => { susp = true; clearInterval(timer); timer = 0; if (ctx && ctx.state === 'running') { const p = ctx.suspend(); if (p && p.catch) p.catch(() => { }); } }), resume: safe(() => { if (ctx) unlock(); }),
    renderTest, _: { FX, CH, scores: S, bank: B, stat, get graph() { return G; }, get state() { return { ctx: ctx && ctx.state, name, act, live: cur && cur.live, k: cur && cur.k, t0: cur && cur.t0, now: ctx && ctx.currentTime, old: old.length, timer: !!timer }; } },
  };
}
