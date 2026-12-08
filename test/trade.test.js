/* Contract test for js/trade.js — MAP risk engine.
   open()      : validates, sizes = risk$ ÷ dist, records tf + fee estimate
   tick()      : settles only post-entry candles; cross-symbol isolation; SL-first on ambiguity
   close()     : net = gross − fees, R recorded
   form SL     : price / pips / % modes with bounds
   guess       : applyGuess moves balance by ±risk (× RR on win)
   persistence : localStorage round-trip + reset
   Also: agg binary search and Jalali date round-trips (chart axis deps). */
'use strict';
const { makeSandbox, load, tryLoad, extract, makeAssert } = require('./helpers');

const A = makeAssert();
const appState = { price: 100, sym: 'btc', candle: [0, 100, 101, 99, 100, 1] };
const App = { currentPrice: () => appState.price, currentSym: () => appState.sym, currentCandle: () => appState.candle };

const sb = makeSandbox({ App });
load(sb, 'js/i18n.js');
load(sb, 'js/fa.js');
load(sb, 'js/data.js');
load(sb, 'js/agg.js');
tryLoad(sb, 'js/chart.js');
tryLoad(sb, 'js/tools.js');
load(sb, 'js/trade.js');
const { Trade: T, Agg, DataStore, gregorian_to_jalali, jalali_to_gregorian, parseJalaliInput, toEnDigits } =
  extract(sb, ['Trade', 'Agg', 'DataStore', 'gregorian_to_jalali', 'jalali_to_gregorian', 'parseJalaliInput', 'toEnDigits']);
if (!T) { console.error('FATAL: Trade not defined'); process.exit(1); }

T.init(() => {}); T.setSettings({ capital: 8000, riskPct: 1 });
const pack = { key: 'btc', info: { name: 'بیت‌کوین' }, prec: 1 };
const feeOf = (qty, entry, exit) => qty * ((entry + exit) / 2) * 0.0002 * 2;   /* 0.02%/side round trip */

/* ---------- open(): validation + sizing ---------- */
const rejects = [
  ['missing price',        () => T.open('long', 99, 2, pack, 0, 1)],
  ['missing SL',           () => T.open('long', 0, 2, pack, 100, 1)],
  ['long SL above entry',  () => T.open('long', 101, 2, pack, 100, 1)],
  ['short SL below entry', () => T.open('short', 99, 2, pack, 100, 1)],
];
for (const [name, fn] of rejects) A.ok(`open() rejects ${name}`, fn() === null);
A.eq('rejected opens leave no positions', T.wallet.positions.length, 0);
A.eq('rejected opens leave balance untouched', T.wallet.bal, 8000);

const pos = T.open('long', 99, 2, pack, 100, 1000);
A.eq('qty = risk$ / dist', pos.qty, 80, 1e-9);
A.eq('TP = entry + RR·dist', pos.tp, 102, 1e-9);
A.eq('risk = 1% of 8000', pos.risk, 80, 1e-9);
A.ok('open() stores tf and fee estimate', T.open('long', 99, 2, pack, 100, 1000, '15m').feeEst === 80 * 100 * 0.0002 * 2);

/* ---------- tick(): settlement semantics ---------- */
T.resetAll();
const p1 = T.open('long', 99, 2, pack, 100, 1000);
T.tick([2000, 100.5, 100.9, 99.5, 100.7, 1]);
A.eq('candle inside SL/TP range stays open', T.wallet.positions.length, 1);
T.tick([3000, 102.4, 102.6, 101.9, 102.5, 1]);
A.eq('TP closes', T.wallet.positions.length, 0);
const h1 = T.wallet.history[0];
// A limit target is filled at the better gapped open, not artificially at its trigger.
A.eq('exit at TP price', h1.exit, 102.4, 1e-9);
A.eq('net = gross − fees', h1.pnl, 192 - feeOf(80, 100, 102.4), 1e-6);
A.eq('balance = 8000 + net', T.wallet.bal, 8000 + 192 - feeOf(80, 100, 102.4), 1e-6);

T.resetAll();
const s1 = T.open('short', 100.5, 2, pack, 100, 4000);
A.eq('short qty mirrors long', s1.qty, 160, 1e-9);
T.tick([5000, 100.4, 100.6, 100.2, 100.5, 1]);          /* high ≥ SL */
A.eq('short SL closes', T.wallet.positions.length, 0);
A.eq('short SL reason', T.wallet.history[0].reason, 'حد ضرر');
A.eq('short SL loss = risk + fees', T.wallet.history[0].pnl, -80 - feeOf(160, 100, 100.5), 1e-6);

T.resetAll();
T.open('long', 99, 2, pack, 100, 6000);
T.tick([7000, 100.5, 103, 98, 102, 1]);                 /* SL and TP both touched */
A.eq('same-candle ambiguity settles conservatively as SL', T.wallet.history[0].reason, 'حد ضرر');

T.resetAll();
const m = T.open('long', 95, 0, pack, 100, 8000);
A.ok('rr=0 → no TP', m.tp === null);
// Equity is liquidation equity: floating gross PnL less estimated exit costs.
A.eq('equity = balance + net unrealized', T.equity(101), 8000 + 16 - feeOf(16, 100, 101), 1e-6);
T.close(m.id, 101, 9000, 'دستی');
A.eq('manual close adds gross − fees', T.wallet.bal, 8000 + 16 - feeOf(16, 100, 101), 1e-6);

/* ---------- time-travel guard (regression: 🎲 random-session jumps cursor before entry) ---------- */
T.resetAll();
T.open('long', 99, 2, pack, 100, 1000);
T.tick([500, 100, 101, 5, 100, 1]);                     /* pre-entry candle whose low would hit SL */
A.eq('pre-entry candle never settles', T.wallet.positions.length, 1);
appState.candle = [2000, 100.5, 100.9, 99.5, 100.7, 1];
T.tick(appState.candle);
A.eq('post-entry candles settle normally', T.wallet.positions.length, 1);

/* ---------- cross-symbol isolation ---------- */
T.resetAll();
const ethPack = { key: 'eth', info: { name: 'اتریوم' }, prec: 2 };
DataStore.cache['eth'] = { m5: [
  [400000, 2000, 2010, 1990, 2005, 1],
  [1300000, 2025, 2040, 1800, 1810, 1],
] };
const ep = T.open('long', 1900, 2, ethPack, 2000, 400000);
appState.candle = [1450000, 100, 101, 5, 100, 1];       /* BTC crashes */
T.tick(appState.candle);
A.eq('eth position survives a crashing BTC candle', T.wallet.positions.length, 1);
T.tick([1600000, 100, 101, 99, 100, 1]);
A.eq('foreign SL settles from own-symbol candle', T.wallet.positions.length, 0);
A.eq('foreign SL exits at own SL price', T.wallet.history[0].exit, 1900, 1e-9);
T.resetAll();
T.open('long', 1950, 2, ethPack, 2000, 500000);         /* entry AFTER eth's 400000 candle */
appState.candle = [700000, 100.5, 100.9, 99.5, 100.7, 1];
T.tick(appState.candle);
A.eq('foreign pre-entry candle does not settle', T.wallet.positions.length, 1);
delete DataStore.cache['eth'];

/* ---------- form SL modes ---------- */
const slCases = [   /* [mode, input, dir, refPrice, expected] */
  ['price', '98',   'long',  100, 98],
  ['pct',   '1.5',  'long',  100, 98.5],
  ['pct',   '1.5',  'short', 100, 101.5],
];
for (const [mode, val, dir, ref, want] of slCases) {
  sb._els['slMode'].value = mode; sb._els['slValue'].value = val;
  A.eq(`form SL ${mode} ${dir} @${ref}`, T.resolveFormSL(dir, ref), want, 1e-9);
}
appState.sym = 'eurusd';                                /* pips are per-symbol */
sb._els['slMode'].value = 'pips'; sb._els['slValue'].value = '200';
A.eq('form SL pips long (eurusd pip=0.0001)', T.resolveFormSL('long', 1.2), 1.2 - 0.02, 1e-9);
appState.sym = 'btc';
sb._els['slMode'].value = 'pct'; sb._els['slValue'].value = '60';
A.ok('form SL % ≥ 50 rejected', T.resolveFormSL('long', 100) === null);
T.setFormSL(99.5); T.setFormSL(null);
A.ok('setFormSL(null) clears without crash (regression)', T.getFormSL() === null);

/* ---------- guess settlement on the wallet ---------- */
T.resetAll();
const bal0 = T.wallet.bal;
T.applyGuess(true, 2, 80, 1, 1);
A.eq('guess win credits risk × RR', T.wallet.bal, bal0 + 160, 1e-9);
T.applyGuess(false, 2, 80, 0, 1);
A.eq('guess loss debits exactly risk', T.wallet.bal, bal0 + 160 - 80, 1e-9);

/* ---------- persistence + reset ---------- */
T.resetAll();
const saved = JSON.parse(sb.localStorage._storage['tr-wallet-v2']);
A.eq('wallet persists to localStorage', saved.bal, T.wallet.bal, 1e-9);
T.wallet.bal = 123;
T.close('no-such-id', 1, 1, 'دستی');                    /* unknown id: must not throw */
T.resetAll();
A.eq('reset restores capital', T.wallet.bal, 8000);
A.eq('reset clears history', T.wallet.history.length, 0);

/* ---------- agg: aggregate + binary search boundaries ---------- */
const m5 = [];
for (let i = 0; i < 24; i++) m5.push([36e5 * Math.floor(i / 12) + (i % 12) * 3e5, 1 + i % 3, 4, 0, 2 + i % 2, i]);
const agg = Agg.aggregate(m5, 36e5);
A.eq('24×5m → 2×1h candles', agg.length, 2);
A.eq('bucket open/high/close/volume',
     `${agg[0][1]}|${agg[0][2]}|${agg[0][4]}|${agg[0][5]}`,
     `1|4|3|${m5.slice(0, 12).reduce((s, r) => s + r[5], 0)}`);
A.eq('findIndex: exact hit', Agg.findIndex(agg, agg[1][0]), 1);
A.eq('findIndex: inside bucket → previous', Agg.findIndex(agg, agg[0][0] + 1000), 0);
A.eq('findIndex: before all → -1', Agg.findIndex(agg, -1), -1);
A.eq('findIndex: after all → last', Agg.findIndex(agg, 9e15), agg.length - 1);

/* ---------- Jalali dates (chart axis) ---------- */
for (const [gy, gm, gd] of [[2024, 3, 20], [2025, 3, 21], [2026, 2, 28]]) {
  const j = gregorian_to_jalali(gy, gm, gd);
  A.eq(`jalali round-trip ${gy}-${gm}-${gd}`, jalali_to_gregorian(j[0], j[1], j[2]).join('/'), [gy, gm, gd].join('/'));
}
A.ok('parseJalaliInput accepts Persian digits, rejects month 13',
     parseJalaliInput('۱۴۰۴/۰۵/۰۱') === new Date(2025, 6, 23).getTime() && parseJalaliInput('1404/13/01') === null);
A.ok('toEnDigits converts Persian digits', toEnDigits('۱۲۳') === '123');

process.exit(A.done('trade.test') ? 0 : 1);
