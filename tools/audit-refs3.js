#!/usr/bin/env node
/* audit-refs3.js — find getElementById targets missing from index.html
   (dynamic ids excluded: built via innerHTML at runtime or in other JS files) */
const fs = require('fs'), path = require('path');
const ROOT = '/home/z/my-project/work';
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const adminHtml = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
const adminIds = new Set([...adminHtml.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
// ids created dynamically inside JS strings
let jsIds = new Set();
for (const f of fs.readdirSync(path.join(ROOT, 'js'))) {
  const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
  for (const m of src.matchAll(/id=\\?[ "']([\w-]+)[ "']/g)) jsIds.add(m[1]);
  for (const m of src.matchAll(/id="([^"]+)"/g)) jsIds.add(m[1]);
}
// collect requested ids
const requested = new Map(); // id -> [files]
for (const f of fs.readdirSync(path.join(ROOT, 'js'))) {
  const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
  for (const m of src.matchAll(/getElementById\(\s*['"]([\w-]+)['"]\s*\)/g)) {
    if (!requested.has(m[1])) requested.set(m[1], []);
    requested.get(m[1]).push(f);
  }
}
const missing = [];
for (const [id, files] of [...requested].sort()) {
  if (htmlIds.has(id) || adminIds.has(id) || jsIds.has(id)) continue;
  missing.push({id, files: [...new Set(files)]});
}
console.log('MISSING (not in index.html, admin.html, or any JS-built markup):');
for (const m of missing) console.log(' ', m.id, '←', m.files.join(','));
console.log('total missing:', missing.length);
