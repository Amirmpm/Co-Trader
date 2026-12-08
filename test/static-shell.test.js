'use strict';
const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('service-worker.js', 'utf8');
const app = fs.readFileSync('js/app.js', 'utf8');
const data = fs.readFileSync('js/data.js', 'utf8');
const workspace = fs.readFileSync('js/workspace.js', 'utf8');
assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
assert.match(sw, /self\.addEventListener\('install'/);
assert.match(sw, /self\.addEventListener\('activate'/);
assert.match(sw, /self\.addEventListener\('fetch'/);
assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)/);
assert.match(sw, /Response\.error\(\)/);
assert.ok(!/fetch\('\/api\//.test(data), 'data loader must not depend on API endpoints');
assert.match(data, /fetch\(url\)/, 'compressed market data must load from static URL');
const scripts=[...html.matchAll(/<script defer src="([^"]+)"/g)].map(match=>match[1]);
assert.equal([...html.matchAll(/<script\b/g)].length,scripts.length,'all classic scripts must defer in document order');
for (const script of scripts) {
  assert.ok(fs.existsSync(script), `missing script ${script}`);
  assert.ok(sw.includes(`'/${script}'`), `service worker must precache ${script}`);
}
for (const panel of ['backtest','trade','btview','journal','skills','academy','ai','coach','mentor','prop'])
  assert.match(html,new RegExp(`id="tab-${panel}"`),`missing workspace panel ${panel}`);
assert.match(workspace, /event\.ctrlKey\s*\|\|\s*event\.metaKey/);
assert.match(workspace, /Trading Focus/);
assert.match(workspace, /localStorage\.setItem/);
assert.ok(!/fetch\(['"`]\/api\//.test(app), 'production app must not call an application API');
assert.ok(!/fetch\(['"`]\/api\//.test(fs.readFileSync('js/ai.js','utf8')));
for (const file of ['js/storage.js','js/offline-store.js','js/market.js','js/errors.js','js/a11y.js','css/terminal.css'])
  assert.ok(fs.existsSync(file),`missing local-first module ${file}`);
const headers=fs.readFileSync('_headers','utf8');
assert.match(headers,/Content-Security-Policy: .*script-src 'self'/);
assert.match(headers,/X-Content-Type-Options: nosniff/);
const pwa=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8'));
for (const size of [192,512]) {
  const icon=`icons/icon-${size}.png`, png=fs.readFileSync(icon);
  assert.equal(png.readUInt32BE(16),size); assert.equal(png.readUInt32BE(20),size);
  assert.ok(pwa.icons.some(item=>item.sizes===`${size}x${size}` && item.type==='image/png'));
}
const manifest=JSON.parse(fs.readFileSync('data/manifest.json','utf8'));
assert.equal(manifest.sample,false);
assert.ok(manifest.symbols.length>0);
for (const symbol of manifest.symbols) for (const tf of ['m5','d1']) {
  const file=`data/${symbol.short}-${tf==='m5'?'5m':'1d'}.json.gz`;
  assert.ok(fs.statSync(file).size<25*1024*1024,'Pages per-asset limit');
}
console.log(`✅ static PWA shell, ${scripts.length} scripts, ${manifest.symbols.length} real dataset(s), workspaces, panels and no production API dependency`);
