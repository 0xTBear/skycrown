// Fetches the game's resource files with byte-accurate progress. Every file is listed with its size in assets.json.
const BASE = new URL('.', document.baseURI).href;
/** small: phones take the lighter copies in folder s: s/<x> for u/<x>, s/<folder>_<x> for the paintings. */
export async function openFiles(onProgress, small = false) {
  const list = await (await fetch(BASE + 'assets.json')).json(), cache = new Map(); let got = 0; const pick = f => { const a = f.startsWith('u/') ? 's' + f.slice(1) : 's/' + f.replace('/', '_'); return small && list.files[a] ? a : f; }, later = /^(s\/|ui\/how|key\/(win|lose))/, total = Object.keys(list.files).reduce((a, f) => a + (later.test(f) ? 0 : list.files[pick(f)]), 0), wait = [], MAX = 8; let busy = 0;
  const slot = () => busy < MAX ? (busy++, Promise.resolve()) : new Promise(r => wait.push(r)), free = () => { const n = wait.shift(); if (n) n(); else busy--; };
  async function read(name) {
    for (let k = 0; ; k++) { let n = 0; try { const r = await fetch(BASE + name + (k ? '' : `?v=${list.v}`)); if (!r.ok) throw new Error(`${name}: ${r.status}`); if (!r.body) { const b = await r.blob(); got += b.size; onProgress(Math.min(1, got / total)); return b; } const rd = r.body.getReader(), parts = []; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; got += value.length; onProgress(Math.min(1, got / total)); } return new Blob(parts, { type: name.endsWith('.webp') ? 'image/webp' : name.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream' }); } catch (e) { got -= n; if (k >= 3) throw e; await new Promise(r => setTimeout(r, 500 * 2 ** k)); } }
  }
  return { list, async get(name, as = 'blob') { name = pick(name); let p = cache.get(name); if (!p) { p = slot().then(() => read(name)).finally(free); cache.set(name, p); } const b = await p; cache.delete(name); return as === 'blob' ? b : as === 'json' ? JSON.parse(await b.text()) : b.arrayBuffer(); } };
}
