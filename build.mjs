// node build.mjs -> site/: index.html, game.js, fonts and assets.json (sizes of every resource file for the loading bar)
import { build } from 'esbuild'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import zlib from 'node:zlib';
const S = 'site', read = f => fs.readFileSync(f, 'utf8'), v = crypto.randomBytes(3).toString('hex'); fs.mkdirSync(S + '/font', { recursive: true });
await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', outfile: S + '/game.js', legalComments: 'none', logLevel: 'error' });
const F = [['Lilita One', 400, '@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2'], ['Nunito', 800, '@fontsource/nunito/files/nunito-latin-800-normal.woff2'], ...(fs.existsSync('fonts.json') ? JSON.parse(read('fonts.json')) : [])];
const css = F.map(([n, w, f]) => { const o = path.basename(f); fs.copyFileSync('node_modules/' + f, `${S}/font/${o}`); return `@font-face{font-family:'${n}';font-weight:${w};src:url(font/${o}) format('woff2');font-display:block}`; }).join('');
// the art pipeline drops <name>.bin into site/u; they are kept in models/ and shipped as text (zlib + base64 in JSON), because hosts hand out .bin only as downloads
fs.mkdirSync('models', { recursive: true }); for (const n of fs.readdirSync(S + '/u')) if (n.endsWith('.bin')) fs.renameSync(`${S}/u/${n}`, `models/${n}`);
for (const n of fs.readdirSync('models')) { const o = `${S}/u/${n.replace('.bin', '.json')}`; if (!fs.existsSync(o) || fs.statSync(o).mtimeMs < fs.statSync('models/' + n).mtimeMs) fs.writeFileSync(o, JSON.stringify({ z: zlib.deflateSync(fs.readFileSync('models/' + n), { level: 9 }).toString('base64') })); }
const cfg = JSON.parse(read('assets.config.json')), files = {}; const add = d => { for (const n of fs.readdirSync(`${S}/${d}`).sort()) if (/\.(webp|json|jpg|mp3)$/.test(n)) files[`${d}/${n}`] = fs.statSync(`${S}/${d}/${n}`).size; }; for (const d of ['arena', 'u', 's', 'cards', 'key', 'ui']) if (fs.existsSync(`${S}/${d}`)) add(d);
const models = Object.keys(files).filter(f => /^u\/.*\.json$/.test(f)).map(f => f.slice(2, -5)); fs.writeFileSync(S + '/assets.json', JSON.stringify({ v, files, models, ...cfg }));
// painted interface art replaces the drawn symbols of the same name
let html = read('src/ui/index.html'); const art = fs.existsSync('uiart.json') ? JSON.parse(read('uiart.json')) : {};
for (const [n, [w, h]] of Object.entries(art)) html = html.replace(new RegExp(`<symbol id="${n}"[\\s\\S]*?</symbol>`), `<symbol id="${n}" viewBox="0 0 ${w} ${h}"><image href="ui/${n}.webp" width="${w}" height="${h}"/></symbol>`);
html = html.replace('<html', `<html data-art="${Object.keys(art).join(' ')}"`);
fs.writeFileSync(S + '/index.html', html.replace('/*CSS*/', () => css + read('src/ui/style.css')).replace('<!--JS-->', `<script src="game.js?v=${v}" onerror="const s=document.createElement('script');s.src='game.js';document.body.append(s)"></script>`));
const tot = Object.values(files).reduce((a, b) => a + b, 0); console.log(`game.js ${(fs.statSync(S + '/game.js').size / 1024) | 0} KB, ${Object.keys(files).length} resource files ${(tot / 1048576).toFixed(1)} MB, models: ${models.join(' ')}`);
