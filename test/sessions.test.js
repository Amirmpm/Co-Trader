/* Contract test for js/backtest-sessions.js — backtest session records & comparison.
   Run: node test/sessions.test.js
   Covers: pure range filtering, session stats derived from Journal.advancedStats,
   chart point math, storage lifecycle (start/finish/cancel/remove), CSV export
   and the render path (cards + compare) through the headless DOM stub. */
'use strict';
const { makeSandbox, load, extract, makeAssert } = require('./helpers');

const A = makeAssert();
const appState = {price: 100, sym: 'btc', candle: [0, 100, 101, 99, 100, 1]};
const App = {currentPrice: () => appState.price, currentSym: () => appState.sym,
             currentCandle: () => appState.candle};
const sb = makeSandbox({App});
load(sb, 'js/i18n.js');
load(sb, 'js/fa.js');
load(sb, 'js/data.js');
load(sb, 'js/agg.js');
load(sb, 'js/settings.js');
load(sb, 'js/journal.js');
load(sb, 'js/trade.js');
load(sb, 'js/backtest-sessions.js');
const { BacktestSessions: B, Journal, Trade: T } =
  extract(sb, ['BacktestSessions', 'Journal', 'Trade']);
if (!B || !Journal || !T) { console.error('FATAL: module missing'); process.exit(1); }

const DAY = 864e5, T0 = 1.7e12;
const rec = (over) => Object.assign({
  id: 'x', sym: 'btc', symName: 'بیت‌کوین', dir: 'long', entry: 100, exit: 101,
  pnl: 80, r: 1, prec: 1, ts: T0, reason: 'حد سود',
}, over);

/* ---------- 1. filterHistory: بازهٔ بستهٔ [from, to] ---------- */
const hist = [rec({id: 'a', ts: 100}), rec({id: 'b', ts: 200}), rec({id: 'c', ts: 300})];
A.eq('filter keeps both ends', B.filterHistory(hist, 100, 200).map(h => h.id).join(','), 'a,b');
A.eq('filter drops outside', B.filterHistory(hist, 150, 250).map(h => h.id).join(','), 'b');
A.eq('filter empty range', B.filterHistory(hist, 1000, 2000).length, 0);
A.eq('filter handles null history', B.filterHistory(null, 0, 1).length, 0);

/* ---------- 2. buildSession: آمار از Journal.advancedStats ---------- */
const sub = [
  rec({id: '1', ts: T0,            pnl: -100, r: -1}),
  rec({id: '2', ts: T0 + DAY,      pnl: 200,  r: 2, sym: 'eth'}),
  rec({id: '3', ts: T0 + 2 * DAY,  pnl: -50,  r: -0.5}),
];
const s1 = B.buildSession(sub, {from: T0, to: T0 + 2 * DAY, startEquity: 8000, label: '  تست  ', note: ' n '});
A.eq('session trade count', s1.tradeCount, 3);
A.ok('session win rate', Math.abs(s1.winRatePct - 100 / 3) < 1e-9);
A.ok('session profit factor', Math.abs(s1.profitFactor - 200 / 150) < 1e-9);
A.ok('session expectancy money', Math.abs(s1.expectancyMoney - 50 / 3) < 1e-9);
A.ok('session expectancy R', Math.abs(s1.expectancyR - 0.5 / 3) < 1e-9);
A.ok('session avg R == expectancy R', Math.abs(s1.avgR - s1.expectancyR) < 1e-12);
A.eq('session net pnl', s1.netPnl, 50);
A.ok('session max drawdown fraction', s1.maxDrawdown > 0 && s1.maxDrawdown < 0.05);
A.eq('session symbols unique', s1.symbols.join(','), 'btc,eth');
A.eq('session label trimmed', s1.label, 'تست');
A.eq('session note trimmed', s1.note, 'n');
A.eq('session range kept', s1.startTs === T0 && s1.endTs === T0 + 2 * DAY, true);

/* partial range picks a subset */
A.eq('session honours start bound', B.buildSession(sub, {from: T0 + DAY, to: T0 + 2 * DAY}).tradeCount, 2);

/* ---------- 3. buildSession: حالت‌های خالی ---------- */
A.eq('no trades in range → null', B.buildSession(sub, {from: T0 + 10 * DAY, to: T0 + 11 * DAY}), null);
A.eq('inverted range → null', B.buildSession(sub, {from: 500, to: 100}), null);
A.eq('empty history → null', B.buildSession([], {from: 0, to: 1}), null);

/* ---------- 4. ضریب سود بی‌نهایت (بدون ضرر) در JSON معنا ندارد ---------- */
const allWin = [rec({id: 'w1', ts: T0, pnl: 100, r: 1}), rec({id: 'w2', ts: T0 + 1, pnl: 50, r: 0.5})];
const s2 = B.buildSession(allWin, {from: T0, to: T0 + 1, startEquity: 8000});
A.eq('PF null when no losses', s2.profitFactor, null);
A.eq('PF raw metric is null', B.metricValue(s2, 'profitFactor'), null);
A.eq('PF chart value falls back to 0', B.metricChartValue(s2, 'profitFactor'), 0);
A.eq('chart value passes numbers through', B.metricChartValue(s2, 'tradeCount'), 2);

/* ---------- 5. chartPoints: هندسهٔ نمودار مقایسه ---------- */
const pts = B.chartPoints([0, 10, 5], 300, 90);
A.eq('chart point count', pts.length, 3);
A.eq('chart starts at x=0', pts[0][0], 0);
A.eq('chart ends at x=W', pts[2][0], 300);
A.ok('higher value → smaller y', pts[1][1] < pts[0][1] && pts[2][1] < pts[0][1]);
A.eq('flat series is finite', B.chartPoints([5, 5], 300, 90).every(p => isFinite(p[1])), true);
A.eq('empty series → []', B.chartPoints([], 300, 90).length, 0);

/* ---------- 6. چرخهٔ ذخیره: start → finish ---------- */
T.init(() => {});
T.setSettings({capital: 8000, riskPct: 1});
T.resetAll();
B._reset();
const act = B.start({now: T0});
A.ok('start returns active session', !!act && act.startTs === T0 && act.startEquity === 8000);
B.start({now: T0 + 5});
A.eq('double start ignored', B.active.startTs, T0);
T.wallet.history.unshift(rec({id: 'p1', ts: T0 + 10, pnl: 120, r: 1.5}));
const saved = B.finish({label: 'A', note: '', now: T0 + 20});
A.ok('finish builds session', !!saved && saved.tradeCount === 1 && saved.netPnl === 120);
A.eq('session stored', B.sessions.length, 1);
A.eq('active cleared after finish', B.active, null);
A.eq('sessions persisted', JSON.parse(sb.localStorage.getItem('tr-backtest-sessions')).length, 1);
A.eq('active key removed', sb.localStorage.getItem('tr-backtest-active'), null);
A.ok('cards rendered after finish', String(sb._els.btCards.innerHTML).includes('btitem'));
A.ok('card shows label', String(sb._els.btCards.innerHTML).includes('A'));

/* ---------- 7. finish بدون معامله: پیام + بدون ذخیره + سشن باز می‌ماند ---------- */
B._reset();
B.start({now: T0});
A.eq('empty finish → null', B.finish({now: T0 + 1}), null);
A.ok('active survives empty finish', !!B.active);
A.eq('nothing stored on empty finish', B.sessions.length, 0);
B.cancelActive();
A.eq('cancel clears active', B.active, null);
A.eq('cancel is idempotent', B.cancelActive(), false);

/* ---------- 8. حذف سشن ---------- */
B._reset();
B.start({now: T0});
T.wallet.history.unshift(rec({id: 'p2', ts: T0 + 1}));
const s3 = B.finish({now: T0 + 2});
A.eq('remove existing session', B.remove(s3.id), true);
A.eq('session gone', B.sessions.length, 0);
A.eq('remove unknown id', B.remove('nope'), false);

/* ---------- 9. خروجی CSV ---------- */
B._reset();
B.start({now: T0});
T.wallet.history.unshift(rec({id: 'p3', ts: T0 + 1}));
B.finish({now: T0 + 2, label: 'x'});
const csv = B.exportCSV();
A.ok('csv has BOM header', csv.indexOf('\ufeffid,label,runISO') === 0);
A.eq('csv has header + one row', csv.split('\n').length, 2);

/* ---------- 10. رندر مقایسه (دو سشن انتخاب‌شده) ---------- */
B._reset();
B.init();
B.start({now: T0});
T.wallet.history.unshift(rec({id: 'c1', ts: T0 + 1, pnl: 100, r: 1}));
const sA = B.finish({now: T0 + 2, label: 'A'});
B.start({now: T0 + 3});
T.wallet.history.unshift(rec({id: 'c2', ts: T0 + 4, pnl: -50, r: -0.5}));
const sB = B.finish({now: T0 + 5, label: 'B'});
A.eq('two sessions stored', B.sessions.length, 2);
sb._els.btCards.fire('change', {target: {dataset: {sel: sA.id}, checked: true}});
sb._els.btCards.fire('change', {target: {dataset: {sel: sB.id}, checked: true}});
A.eq('compare bar shown for 2+', sb._els.btCompareBar.hidden, false);
sb._els.btnBtCompare.fire('click');
A.ok('compare table rendered', String(sb._els.btCmpBody.innerHTML).includes('btcmp'));
A.ok('compare chart rendered', String(sb._els.btCmpBody.innerHTML).includes('<polyline'));

/* ---------- 11. متریک‌ها ---------- */
A.ok('default metric exists', !!B.METRICS[B.DEFAULT_METRIC]);
A.ok('metric labels are strings', Object.keys(B.METRICS).every(k => typeof B.metricLabel(k) === 'string' && B.metricLabel(k).length > 0));

process.exit(A.done('backtest sessions contract') ? 0 : 1);
