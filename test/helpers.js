/* Shared headless harness: minimal DOM stubs + vm module loader */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');

const noop = () => {};
function mkEl(id) {
  const el = { id, style: {}, classList: { add: noop, remove: noop, toggle: noop },
    dataset: {}, innerHTML: '', textContent: '', value: '', placeholder: '', hidden: false,
    disabled: false, appendChild: noop, removeEventListener: noop,
    querySelectorAll: () => [], querySelector: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 600 }),
    focus: noop, blur: noop, remove: noop,
    addEventListener(type, fn) { (el._listeners ??= {})[type] ??= []; el._listeners[type].push(fn); },
    click() { el.fire('click'); },
    fire(type, ev = {}) { for (const fn of (el._listeners?.[type] || [])) fn(ev); } };
  return el;
}
function makeSandbox(overrides = {}) {
  const els = {};
  const storage = {};
  const document = {
    getElementById: id => (els[id] ??= mkEl(id)),
    createElement: tag => mkEl('dyn-' + tag),
    addEventListener: noop, hidden: false, activeElement: null,
    querySelectorAll: () => [], querySelector: () => null, body: { appendChild: noop },
  };
  const timers = { intervalFns: {}, nextId: 1 };
  const sandbox = {
    document,
    localStorage: {
      getItem: k => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: k => { delete storage[k]; },
      _storage: storage,
    },
    console, Math, Date, Number, String, Object, Array, JSON, Promise,
    isFinite, parseFloat, parseInt, Proxy, Symbol, Infinity, isNaN, RegExp,
    setInterval: (fn, iv) => { const id = timers.nextId++; timers.intervalFns[id] = fn; return id; },
    clearInterval: id => { delete timers.intervalFns[id]; },
    setTimeout: (fn, ms) => 0, clearTimeout: noop,
    requestAnimationFrame: fn => { setImmediate(fn); return 1; },
    performance: { now: () => Date.now() },
    window: {},
    toast: msg => { (sandbox.toasts ??= []).push(msg); },
    _timers: timers, _els: els,
    ...overrides,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  return sandbox;
}
function load(sandbox, file) {
  if (file === 'js/data.js' && !sandbox.Market) load(sandbox, 'js/market.js');
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file });
}
function tryLoad(sandbox, file) {
  try { load(sandbox, file); return true; } catch (e) { return false; }
}
function extract(sandbox, names) {
  const body = names.map(n => `${n}: ${n}`).join(', ');
  return vm.runInContext(`({ ${body} })`, sandbox);
}
/* deterministic LCG-based Math for reproducible "random" rounds */
function seededMath(seed = 42) {
  const M = Object.create(Math);
  let s = seed >>> 0;
  M.random = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  return M;
}
async function settle(times = 3) { for (let i = 0; i < times; i++) await new Promise(r => setImmediate(r)); }

/* tiny assertion collector */
function makeAssert() {
  const A = { pass: 0, fail: 0, failures: [] };
  A.eq = (name, got, want, tol = 0) => {
    const ok = tol ? Math.abs(got - want) <= tol : got === want;
    if (!ok) A.failures.push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
    ok ? A.pass++ : A.fail++;
  };
  A.ok = (name, cond) => {
    if (!cond) A.failures.push(name);
    console.log(`${cond ? '✅' : '❌'} ${name}`);
    cond ? A.pass++ : A.fail++;
  };
  A.done = (label) => {
    console.log(`\n=== ${label}: ${A.pass} passed, ${A.fail} failed ===`);
    if (A.fail) console.log(A.failures.map(f => '  • ' + f).join('\n'));
    return A.fail === 0;
  };
  return A;
}

module.exports = { ROOT, makeSandbox, load, tryLoad, extract, makeAssert, mkEl, seededMath, settle };
