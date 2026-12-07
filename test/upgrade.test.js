/* Contract tests for the upgrade modules (mistakes/skills/prop/program/journal-deep).
   Run: node test/upgrade.test.js */
'use strict';
const { makeSandbox, load, extract, makeAssert } = require('./helpers');

const A = makeAssert();
const appState = { price: 100, sym: 'btc', candle: [0, 100, 101, 99, 100, 1] };
const App = { currentPrice: () => appState.price, currentSym: () => appState.sym, currentCandle: () => appState.candle };

const sb = makeSandbox({ App });
load(sb, 'js/i18n.js');
load(sb, 'js/fa.js');
load(sb, 'js/data.js');
load(sb, 'js/agg.js');
load(sb, 'js/settings.js');
load(sb, 'js/journal.js');
load(sb, 'js/trade.js');
load(sb, 'js/mistakes.js');
load(sb, 'js/skills.js');
load(sb, 'js/prop.js');
load(sb, 'js/program.js');
const { Settings, Journal, Trade: T, Mistakes, Skills, Prop, Program } =
  extract(sb, ['Settings', 'Journal', 'Trade', 'Mistakes', 'Skills', 'Prop', 'Program']);
const { jDate } = extract(sb, ['jDate']);
if (!Mistakes || !Skills || !Prop || !Program) {
  console.error('FATAL: module missing'); process.exit(1);
}

const MIN = 6e4, HOUR = 36e5, DAY = 864e5;
const rec = (over) => Object.assign({
  id: 'x', sym: 'btc', symName: 'بیت‌کوین', dir: 'long', prec: 1,
  entry: 100, exit: 99, qty: 1, pnl: -80, r: -1, rr: 2, ts: 1.7e12,
  entryTs: 1.7e12, reason: 'حد ضرر', tp: 104,
}, over);

/* ---------- Mistakes: classify ---------- */
A.ok('SL hit at -1R = no stopMoved', !Mistakes.classifyTrade(rec({}), null, {}).includes('stopMoved'));
A.ok('loss beyond 1R = stopMoved', Mistakes.classifyTrade(rec({r: -1.4}), null, {}).includes('stopMoved'));
A.ok('manual loss = lateLoss + noReason', (() => {
  const t = Mistakes.classifyTrade(rec({reason: 'دستی', tp: null}), null, {});
  return t.includes('lateLoss') && t.includes('noReason');
})());
A.ok('early manual profit = earlyProfit', Mistakes.classifyTrade(rec({pnl: 60, r: 1.2, reason: 'دستی'}), null, {}).includes('earlyProfit'));
A.ok('revenge within 15min', Mistakes.classifyTrade(rec({entryTs: 1.7e12 + 10 * MIN}), 1.7e12, {}).includes('revenge'));
A.ok('no revenge after hours', !Mistakes.classifyTrade(rec({entryTs: 1.7e12 + 5 * HOUR}), 1.7e12, {}).includes('revenge'));
A.ok('oversize needs ctx', Mistakes.classifyTrade(rec({riskPct: 3}), null, {maxRiskPct: 2}).includes('oversize'));
A.ok('counterTrend short in uptrend', Mistakes.classifyTrade(rec({dir: 'short'}), null, {trendUp: true}).includes('counterTrend'));
A.ok('tight stop = earlyEntry', Mistakes.classifyTrade(rec({sl: 99.9}), null, {atr: 4}).includes('earlyEntry'));

/* classifyAll: chronology + prevLoss wiring */
const tagAll = Mistakes.classifyAll([
  rec({id: 'a', ts: 2 * DAY, pnl: -80, r: -1}),
  rec({id: 'b', ts: 2 * DAY + 5 * MIN, entryTs: 2 * DAY + 5 * MIN, pnl: -80, r: -1}),
  rec({id: 'c', ts: 3 * DAY, pnl: 160, r: 2, reason: 'حد سود'}),
]);
A.ok('revenge detected on b (loss 5min after loss a)', tagAll.find(x => x.id === 'b').tags.includes('revenge'));
A.ok('no revenge on later win', !tagAll.find(x => x.id === 'c').tags.includes('revenge'));

/* summary sorts worst-first, rCost only negative side */
const sum = Mistakes.mistakeSummary(tagAll);
const revenge = sum.find(s => s.id === 'revenge');
A.ok('summary has revenge with negative rCost', revenge && revenge.rCost <= 0);

/* repeated mistakes in window */
const reps = Mistakes.repeatedMistakes(tagAll.concat(tagAll), 2, 6);
A.ok('repeated mistakes finds revenge', reps.some(r => r.id === 'revenge'));

/* ---------- Skills: scoring ---------- */
const hist = [
  rec({id: 'g1', ts: 1e12, pnl: 160, r: 2, rr: 2, reason: 'حد سود', riskPct: 1, atrDist: 1.5}),
  rec({id: 'g2', ts: 2e12, pnl: -80, r: -1, reason: 'حد ضرر', riskPct: 1, atrDist: 1.2}),
  rec({id: 'g3', ts: 3e12, pnl: -80, r: -1, reason: 'دستی', riskPct: 1, atrDist: 0.3}),
];
const sc = Skills.scoreSkills({history: hist, plan: {maxRiskPct: 2, minRR: 1.5}});
A.ok('six axes scored', Object.keys(sc.axes).length === 6);
for (const [k, v] of Object.entries(sc.axes)) {
  A.ok(`axis ${k} in 0..100 with why`, v.score >= 0 && v.score <= 100 && v.why.length > 3);
}
A.ok('overall is mean', Math.abs(sc.overall - Math.round(
  Object.values(sc.axes).reduce((s, a) => s + a.score, 0) / 6)) <= 1);

/* graduation criteria structure */
const grad = Skills.graduation(hist, {pattern: {n: 0, ok: 0}}, null);
A.ok('toMid has 3 criteria', Object.keys(grad.toMid).length === 3);
A.ok('toPro has 4 criteria', Object.keys(grad.toPro).length === 4);
A.ok('toMid trades criterion honest', grad.toMid.trades.ok === false && grad.toMid.trades.cur === 3);

/* ---------- Prop: rules ---------- */
const st0 = {phase: 1, startBal: 10000, dayStart: 10000, days: [], dayPnls: {}};
let r1 = Prop.evalRules(st0, {equity: 9500, accountSize: 10000, maxTotalDDPct: 10, maxDailyLossPct: 5, target1Pct: 8, target2Pct: 5});
A.ok('9.5k equity fine', !r1.breach && !r1.targetHit);
r1 = Prop.evalRules(st0, {equity: 9200, accountSize: 10000, maxTotalDDPct: 10, maxDailyLossPct: 5, target1Pct: 8, target2Pct: 5});
A.ok('daily loss breach at -800 in one day', r1.dailyBreach === true && !!r1.breach);
r1 = Prop.evalRules(st0, {equity: 8950, accountSize: 10000, maxTotalDDPct: 10, maxDailyLossPct: 5, target1Pct: 8, target2Pct: 5});
A.ok('total DD breach below 9k', !!r1.breach);
r1 = Prop.evalRules(st0, {equity: 10850, accountSize: 10000, maxTotalDDPct: 10, maxDailyLossPct: 5, target1Pct: 8, target2Pct: 5});
A.ok('phase1 target hit at 8%', r1.targetHit === 8);

/* consistency: single day > 30% of profit fails */
A.ok('consistency ok spread (4 equal days = 25% each)', Prop.consistencyOk({d1: 200, d2: 200, d3: 200, d4: 200}, 30));
A.ok('consistency fails concentrated', !Prop.consistencyOk({d1: 900, d2: 50, d3: 50}, 30));

/* ---------- Journal deep: drawdown + monte carlo + heat ---------- */
const h2 = [[-300, -1.5], [800, 4], [100, 1], [-200, -1], [400, 2]].map(([pnl, r], i) => ({
  id: 'd' + i, sym: 'btc', symName: 'بیت‌کوین', dir: 'long', entry: 100, exit: 100 + pnl / 10,
  pnl, r, prec: 1, ts: 1.7e12 + i * DAY, reason: pnl >= 0 ? 'حد سود' : 'حد ضرر',
}));
const dd = Journal.drawdownStats(h2, 8000);
A.ok('drawdown depth > 0', dd.depth > 0 && dd.depth < 0.2);
A.ok('drawdown duration counted', dd.duration >= 1);

const adv = Journal.advancedStats(h2, 8000);
A.ok('advanced stats has recovery', 'recoveryFactor' in adv && 'sharpeR' in adv);
A.eq('advanced pnl matches', adv.netPnl, 800);

const mc = Journal.monteCarlo(h2, 8000, 200);
A.ok('monte carlo percentiles ordered', mc.p5 <= mc.p50 && mc.p50 <= mc.p95);
A.ok('monte carlo worstDD in [0,1]', mc.worstDD >= 0 && mc.worstDD <= 1);

const bh = Journal.buyAndHold([[1e12, 100], [1e12 + DAY, 110], [1e12 + 2 * DAY, 90], [1e12 + 3 * DAY, 120]],
  1e12, 1e12 + 3 * DAY, 8000);
A.eq('buy&hold return', bh.ret, 0.2, 1e-9);

const grid = Journal.heatGrid(h2);
A.eq('heat grid 7x24', grid.length === 7 && grid[0].length === 24, true);
A.eq('heat grid counts all trades', grid.flat().reduce((s, c) => s + c.n, 0), 5);

const byDur = Journal.heatByDuration(h2.map(h => ({...h, bars: 3})));
A.ok('duration buckets all in first', byDur[0].n === 5);

/* ---------- Program: build + streaks ---------- */
const prog = Program.buildProgram(['pattern', 'risk'], {drill: 10, replay: 30, review: 10});
A.eq('program has 3 blocks', prog.length, 3);
A.ok('program names weakest skill', prog[0].fa.includes('الگوشناسی'));

/* streak: forgiving vs strict */
const jNow = (() => { const j = jDate(Date.now()); return `${j.y}-${j.m}-${j.d}`; })();
function keyAt(daysAgo) {
  const j = jDate(Date.now() - daysAgo * DAY);
  return `${j.y}-${j.m}-${j.d}`;
}
/* روزها: امروز done، دیروز not done، پریروز done */
const days = new Map([
  [keyAt(0), {done: true, min: 30}],
  [keyAt(1), {done: false, min: 0}],
  [keyAt(2), {done: true, min: 40}],
]);
const forgiving = Program.calcStreak(days, false, jNow);
const strict = Program.calcStreak(days, true, jNow);
A.eq('forgiving streak counts through 1 day gap', forgiving.cur, 2);
A.eq('strict streak breaks at gap', strict.cur, 1);

/* ---------- Settings: new keys present ---------- */
A.ok('settings has prop keys', ['prop.enabled', 'prop.accountSize', 'prop.target1Pct'].every(k => k in Settings.DEFS));
A.ok('settings has symbol/form keys', ['symbols.disabled', 'trade.defaultRR', 'trade.defaultSLPips'].every(k => k in Settings.DEFS));
A.ok('settings has mentor keys', ['mentor.enabled', 'mentor.gradeGuess'].every(k => k in Settings.DEFS));
A.ok('settings has skills keys', 'skills.enabled' in Settings.DEFS);
A.ok('symbolEnabled toggle round-trip', (() => {
  Settings.setSymbolEnabled('btc', false);
  const off = Settings.symbolEnabled('btc') === false;
  Settings.setSymbolEnabled('btc', true);
  return off && Settings.symbolEnabled('btc') === true;
})());

/* ---------- Journal export v2 ---------- */
T.init(() => {}); T.resetAll();
const exp = JSON.parse(Journal.exportAll(false));
A.eq('export v2 version', exp.v, 2);
A.ok('export has stores', typeof exp.stores === 'object');
A.ok('import accepts v2', Journal.parseImport(JSON.stringify(exp)).v === 2);
A.ok('import accepts v1 (backward compat)', (() => {
  const v1 = {v: 1, wallet: {bal: 8000}, notes: {}};
  return Journal.parseImport(JSON.stringify(v1)).v === 1;
})());
A.ok('csv export has header + rows', (() => {
  T.wallet.history.unshift({id: 'c1', sym: 'btc', symName: 'بیت‌کوین', dir: 'long', entry: 1, exit: 2,
    pnl: 10, r: 1, ts: Date.now(), reason: 'حد سود', prec: 1});
  const csv = Journal.exportCSV(T.wallet.history);
  T.wallet.history.shift();
  return csv.includes('id,sym') && csv.split('\n').length >= 2;
})());

process.exit(A.done('upgrade contract') ? 0 : 1);
