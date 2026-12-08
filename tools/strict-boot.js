/* بوت سخت‌گیرانه: مثل مرورگر، فقط المان‌های موجود در index.html وجود دارند.
   همهٔ ماژول‌ها بارگذاری می‌شوند و توابع init/render صدا زده می‌شوند؛ هر
   «Cannot read properties of null» یعنی یک ارجاعِ شکسته در رابط جدید. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const { mkEl } = require('../test/helpers');

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const realIds = new Set([...html.matchAll(/id="([\w-]+)"/g)].map(m => m[1]));
/* المان‌هایی که خودِ JS هنگام اجرا می‌سازد (داخل innerHTML) مجازند */
for (const f of fs.readdirSync(path.join(ROOT, 'js'))) {
  if (!f.endsWith('.js')) continue;
  const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
  for (const m of src.matchAll(/id="([\w-]+)"/g)) realIds.add(m[1]);
}

const noop = () => {};
const ctxStub = new Proxy({}, {
  get: (o, k) => {
    if (k === 'canvas') return { width: 1200, height: 600, style: {} };
    if (k === 'measureText') return () => ({ width: 40 });
    if (k === 'createLinearGradient') return () => ({ addColorStop: noop });
    if (typeof k === 'string') return noop;
    return undefined;
  },
  set: () => true,
});
const known = {};
function elFor(id) {
  if (!realIds.has(id)) return null;
  if (!known[id]) {
    const e = mkEl(id);
    e.getContext = () => ctxStub;
    e.options = [];
    e.classList.contains = () => false;
    known[id] = e;
  }
  return known[id];
}
const storage = {};
const errs = [];
const sandbox = {
  console, Math, Date, Number, String, Object, Array, JSON, Promise, Set, Map,
  isFinite, parseFloat, parseInt, Proxy, Symbol, Infinity, isNaN, RegExp, Error, TypeError,
  document: {
    getElementById: elFor,
    createElement: tag => { const e = mkEl('dyn-' + tag); e.getContext = () => ctxStub; return e; },
    addEventListener: noop, hidden: false, activeElement: null,
    querySelectorAll: () => [], querySelector: () => null,
    body: { appendChild: noop, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } },
  },
  localStorage: { getItem: k => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); }, removeItem: k => { delete storage[k]; } },
  setInterval: () => 1, clearInterval: noop, setTimeout: () => 0, clearTimeout: noop,
  requestAnimationFrame: fn => 1, cancelAnimationFrame: noop,
  performance: { now: () => Date.now() },
  devicePixelRatio: 1, innerWidth: 1400, innerHeight: 800,
  addEventListener: noop, matchMedia: () => ({ matches: false, addEventListener: noop }),
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  fetch: () => Promise.reject(new Error('offline')),
  URL: { createObjectURL: () => '', revokeObjectURL: noop },
  ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
  Blob: class { constructor() {} }, FileReader: class { readText() {} },
  toast: noop, alert: noop, confirm: () => false, prompt: () => null,
  Intl, encodeURIComponent, decodeURIComponent, btoa: s => s, atob: s => s,
  location: {hostname:'localhost', search:'', reload: noop},
  Node: {DOCUMENT_POSITION_FOLLOWING:4},
  MutationObserver: class { observe() {} disconnect() {} },
};
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
vm.createContext(sandbox);

const order = ['i18n', 'fa', 'storage', 'offline-store', 'errors', 'a11y', 'market', 'data', 'agg', 'settings', 'journal', 'backtest-sessions', 'guardrails',
  'coach', 'academy', 'drills', 'chart', 'tools', 'costs', 'trade', 'guess', 'mistakes', 'skills',
  'prop', 'program', 'scenarios', 'ai', 'mentor', 'app'];
for (const m of order) {
  try {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', m + '.js'), 'utf8'), sandbox, { filename: 'js/' + m + '.js' });
  } catch (e) {
    errs.push(`LOAD js/${m}.js → ${e.message}`);
  }
}

/* شبیه‌سازی بوت: init ها + رندر همهٔ پنل‌ها + یک معاملهٔ کامل */
function call(label, fn) {
  try { fn(); }
  catch (e) { errs.push(`${label} → ${e.constructor && e.constructor.name}: ${e.message}`); }
}
const get = n => { try { return vm.runInContext(n, sandbox); } catch (e) { return null; } };
const apiNames = ['Trade', 'Tools', 'Guess', 'Journal', 'Coach', 'Academy', 'Program', 'Prop', 'Mentor',
  'Drills', 'Scenarios', 'Skills', 'Mistakes', 'Guardrails', 'BacktestSessions', 'Settings', 'AI',
  'Chart', 'Costs', 'App'];
for (const n of apiNames) {
  const mod = get(n);
  if (!mod || typeof mod !== 'object') { errs.push(`MODULE ${n} missing`); continue; }
  for (const k of Object.keys(mod)) {
    if (typeof mod[k] !== 'function') continue;
    if (!/^(init|render|update|apply|refresh|draw|sync)/.test(k)) continue;
    /* توابعی که آرگومان اجباری دارند با نمونهٔ معتبر صدا زده می‌شوند تا خطای
       «بدون آرگومان» به‌عنوان ارجاع شکسته گزارش نشود */
    if (n === 'Journal' && k === 'applyImport') {
      call('Journal.applyImport(v2 backup)', () => mod[k]({v:2,wallet:{bal:8000,history:[]},stores:{},integrity:'5465b8254c48b05d'}));
      continue;
    }
    if (n === 'Journal' && k === 'drawdownStats') {
      call('Journal.drawdownStats([])', () => mod[k]([], 8000));
      continue;
    }
    if (n === 'Chart' && k === 'init') {
      call('Chart.init(canvas, wrap)', () => mod[k](elFor('chart'), elFor('chartwrap')));
      continue;
    }
    call(`${n}.${k}()`, () => mod[k]());
  }
}
/* مسیر یک معاملهٔ کامل (رندرهای بعد از هر کلیک) */
call('Trade.open', () => get('Trade').open({ sym: 'btc', tf: '5m', dir: 'long', entry: 100, sl: 98, qty: 4, ts: Date.now() }));
call('Trade.renderAll', () => { const T = get('Trade'); ['render', 'renderUI', 'updateUI', 'renderOpen', 'renderStats', 'renderForm', 'syncOrderUI'].forEach(f => typeof T[f] === 'function' && T[f]()); });
call('Journal.renderAll', () => { const J = get('Journal'); ['render', 'renderCurve', 'renderBreakdown', 'renderDeep', 'renderStreaks', 'renderTrades'].forEach(f => typeof J[f] === 'function' && J[f]()); });
call('App.syncBtToggle', () => get('App').syncBtToggle && get('App').syncBtToggle());

console.log(`المان‌های واقعی در صفحه: ${realIds.size}`);
if (!errs.length) console.log('✅ هیچ کرشِ المانِ مفقود یافت نشد');
else { console.log(`❌ ${errs.length} خطا:`); for (const e of errs) console.log('  •', e); }
process.exit(errs.length ? 1 : 0);