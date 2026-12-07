/* ممیزی موقت: المان‌هایی که از index.html حذف شده‌اند و هنوز در js/*.js به آن‌ها ارجاع داده می‌شود */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const ROOT = path.join(__dirname, '..');

const old = cp.execSync('git show HEAD:index.html', { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
const now = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ids = s => new Set([...s.matchAll(/id="?([\w-]+)"?/g)].map(m => m[1]));
const oldIds = ids(old), newIds = ids(now);

/* المان‌هایی که JS (در هر فایلی) آن‌ها را می‌سازد — مثلاً داخل innerHTML */
const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
let jsAll = '';
for (const f of jsFiles) jsAll += fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
const jsIds = ids(jsAll);

const removed = [...oldIds].filter(i => !newIds.has(i));
const referenced = [];
for (const id of removed) {
  const re = new RegExp(`[$(]\\(?['"]#${id}['"]|getElementById\\(['"]${id}['"]\\)|\\['${id}'\\]`);
  const hits = jsFiles.filter(f => re.test(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')));
  if (hits.length) referenced.push([id, hits.join(', ')]);
}
console.log('حذف‌شده از HTML:', removed.length);
console.log('همچنان از JS ارجاع می‌شوند:', referenced.length);
for (const [id, hits] of referenced) console.log('  •', id, '→', hits);

/* ارجاع‌های JS به المانی که نه در HTML هست و نه در JS ساخته می‌شود (بدون گارد = کرش) */
const dangling = new Set();
for (const f of jsFiles) {
  const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
  for (const m of src.matchAll(/getElementById\(['"]([\w-]+)['"]\)|\$\(['"]#?([\w-]+)['"]\)/g)) {
    const id = m[1] || m[2];
    if (!newIds.has(id) && !jsIds.has(id) && !/^(https?|http)$/.test(id)) dangling.add(f + ' → #' + id);
  }
}
console.log('\nارجاع‌های آویزان (احتمالی):', dangling.size);
for (const d of dangling) console.log('  •', d);

/* کلیدهای i18n که در HTML با data-i18n استفاده شده‌اند و در i18n.js وجود ندارند */
const i18n = fs.readFileSync(path.join(ROOT, 'js', 'i18n.js'), 'utf8');
const defined = new Set([...i18n.matchAll(/'([\w.]+)':\s*\[/g)].map(m => m[1]));
const used = new Set([...now.matchAll(/data-i18n(?:-(?:title|ph))?="([\w.]+)"/g)].map(m => m[1]));
const missing = [...used].filter(k => !defined.has(k));
console.log('\nکلیدهای i18nِ مفقود در HTML:', missing.length, missing.join(', '));

/* برچسب‌های خالیِ data-i18n در HTML (متن فارسی از i18n جایگزین می‌شود — فقط هشدار) */
const empty = [...now.matchAll(/data-i18n="([\w.]+)"[^>]*>\s*</g)].map(m => m[1]);
console.log('data-i18n با محتوای خالی:', empty.length, empty.join(', '));