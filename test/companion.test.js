/* Contract tests for the trader-companion modules (settings/journal/guardrails/coach).
   App-shell wiring (tabs, banners on screen, modal flows, drill canvases) is browser-verified.
   Run: node test/companion.test.js */
'use strict';
const { makeSandbox, load, extract, makeAssert, settle } = require('./helpers');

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
load(sb, 'js/guardrails.js');
load(sb, 'js/trade.js');
load(sb, 'js/coach.js');
const { Settings, Journal, Guardrails, Trade: T, Coach } =
  extract(sb, ['Settings', 'Journal', 'Guardrails', 'Trade', 'Coach']);
if (!Settings || !Journal || !Guardrails || !T || !Coach) {
  console.error('FATAL: module missing'); process.exit(1);
}

const hist = (arr) => arr.map(([pnl, r], i) => ({
  id: 'h' + i, sym: 'btc', symName: 'بیت‌کوین', dir: 'long',
  entry: 100, exit: 100 + pnl, pnl, r, prec: 1, ts: 1.7e12 + i * 864e5, reason: pnl >= 0 ? 'حد سود' : 'حد ضرر',
}));

/* ---------- Settings: defaults, persistence, unknown keys ---------- */
A.eq('settings default', Settings.get('guard.dailyLossPct'), 3);
A.ok('settings set+persist', (() => {
  Settings.set('guard.dailyLossPct', 5);    const saved = JSON.parse(sb.localStorage.getItem('tr-settings-v1'));
    return Settings.get('guard.dailyLossPct') === 5 && saved['guard.dailyLossPct'] === 5;
})());
A.ok('settings unknown key rejected', Settings.set('nope.x', 1) === undefined && Settings.get('nope.x') === undefined);
A.ok('settings entries complete', Settings.entries().every(([k, v, def]) => k in Settings.DEFS && def && 'fa' in def));
Settings._reset();

/* ---------- Journal: stats, drawdown, curve, breakdown ---------- */
const h = hist([[-80, -1], [160, 2], [-80, -1], [160, 2], [240, 3]]);
const st = Journal.stats(h);
A.eq('journal winRate', st.winRate, 0.6);
A.eq('journal pnl', st.pnl, 400);
A.eq('journal expectancyR', st.expectancyR, 1, 1e-9);
A.ok('journal profitFactor', Math.abs(st.profitFactor - (560 / 160)) < 1e-9);
A.eq('journal empty history safe', Journal.stats([]).winRate, 0);
A.eq('journal maxDrawdown', Journal.maxDrawdown(h, 8000), 80 / 8400, 1e-9);
A.ok('journal equityCurve endpoints', (() => {
  const pts = Journal.equityCurve(h, 8000);
  return pts.length === 6 && pts[0][1] === 8000 && pts[5][1] === 8400;
})());
A.ok('journal breakdown keys+totals', (() => {
  const b = Journal.breakdown(h, x => x.dir);
  const total = b.reduce((s, r) => s + r.n, 0);
  return b.length === 1 && total === 5 && b[0].pnl === 400;
})());
A.ok('journal byDay buckets', Journal.byDay(h).size === 5);
A.ok('journal notes set/clear', (() => {
  Journal.setNote('h1', 'ورود زود بود');
  const ok1 = Journal.noteOf('h1') === 'ورود زود بود';
  Journal.setNote('h1', '');
  return ok1 && Journal.noteOf('h1') === '';
})());
A.ok('journal export/import round-trip', (() => {
  T.init(() => {}); T.resetAll();
  Journal.setNote('h2', 'یادداشت تست');
  const obj = Journal.parseImport(Journal.exportAll(false));
  return obj.v === 2 && obj.wallet.bal === 8000 && obj.notes.h2 === 'یادداشت تست';
})());

/* ---------- Guardrails: state machine over the day bucket ---------- */
function gEval(start, eq, mode) {
  return Guardrails.evalState({
    startEquity: start, equity: eq, mode,
    lossPct: Settings.get('guard.dailyLossPct'),       /* 3 */
    targetPct: Settings.get('guard.dailyTargetPct'),   /* 2 */
  });
}
/* جدول مرزی: [کاهش equity از 10000, وضعیت مورد انتظار در warn] */
const lossTable = [
  [0, 'OK'], [100, 'OK'], [241, 'SOFT'], [300, 'WARN'], [-210, 'TARGET'],
];
for (const [delta, code] of lossTable)
  A.eq(`guard loss ${delta} → ${code}`, gEval(10000, 10000 - delta, 'warn').code, code);
A.eq('guard block mode halts', gEval(10000, 9699, 'block').code, 'HALT');
A.eq('guard warn mode warns (no block)', gEval(10000, 9699, 'warn').code, 'WARN');
A.ok('guard empty state → OK', Guardrails.evalState({startEquity: 0, equity: 0, mode: 'warn', lossPct: 3, targetPct: 2}).code === 'OK');
A.ok('guard banner texts non-empty', ['SOFT', 'WARN', 'HALT', 'TARGET', 'TILT'].every(c => Guardrails.bannerText({code: c, lossPctOfBal: 2.5, gainPct: 2}).length > 0));

/* hooks: streak bookkeeping */
Guardrails.onGuess(false); Guardrails.onGuess(false);
A.eq('guard tilt streak after 2 losses', Guardrails.lossStreak, 2);
Guardrails.onGuess(true);
A.eq('guard streak resets on win', Guardrails.lossStreak, 0);

/* ---------- Coach: review rules + plan violations (pure, no DOM) ---------- */
const rv = (rec, ctx) => Coach.reviewRules(Object.assign({
  id: 'x', sym: 'btc', symName: 'بیت‌کوین', dir: 'long', prec: 1,
  entry: 100, exit: 99, qty: 1, pnl: -80, r: -1, rr: 2, ts: 1, reason: 'حد ضرر',
}, rec), ctx || {});
A.ok('review SL-hit is neutral-ish (no false bad)', !rv({reason: 'حد ضرر', r: -1}).some(r => r.tone === 'bad'));
A.ok('review manual loss flagged', rv({reason: 'دستی', pnl: -80, r: -1}).some(r => r.tone === 'bad'));
A.ok('review big loss flagged', rv({r: -1.8}).some(r => r.tone === 'bad'));
A.ok('review full-TP praised', rv({pnl: 160, r: 2, exit: 102, reason: 'حد سود'}).some(r => r.tone === 'good'));
A.ok('review RR below plan warned', rv({pnl: 80, r: 1, exit: 101, rr: 1.5, reason: 'حد سود'}, {planMinRR: 2}).some(r => r.tone === 'warn'));

A.ok('verdict bad > good', (() => {
  const bad = Coach.verdict([{tone: 'bad'}]), good = Coach.verdict([{tone: 'good'}]);
  return bad.cls === 'down' && good.cls === 'up';
})());

/* plan violations against live App/Trade state */
T.init(() => {}); T.resetAll(); T.setSettings({capital: 8000, riskPct: 1});
appState.sym = 'btc';
Settings.set('coach.plan.minRR', 2);
A.ok('plan: no violations on clean state', Coach.planViolations().length === 0);
sb._els.ordRR = Object.assign(sb._els.ordRR || {}, {value: '1'});
A.ok('plan: RR violation detected', Coach.planViolations().some(v => v.includes('RR')));
sb._els.ordRR.value = '0';
Settings.set('coach.plan.maxRiskPct', 0.5);
A.ok('plan: risk violation detected', Coach.planViolations().some(v => v.includes('ریسک')));
Settings.set('coach.plan.maxRiskPct', 2);
Settings.set('coach.plan.symbolWhitelist', 'طلا, EUR/USD');
A.ok('plan: symbol whitelist violation', Coach.planViolations().some(v => v.includes('مجاز')));
Settings.set('coach.plan.symbolWhitelist', '');
A.ok('plan: maxTrades uses today bucket', (() => {
  Settings.set('coach.plan.maxTradesDay', 1);
  T.wallet.history.unshift({id: 't1', sym: 'btc', pnl: 10, r: 1, ts: Date.now(), dir: 'long', entry: 1, exit: 1, prec: 1, reason: 'دستی'});
  const v = Coach.planViolations().some(x => x.includes('سقف'));
  T.wallet.history.shift();
  Settings.set('coach.plan.maxTradesDay', 3);
  return v;
})());

/* ---------- guess integration: Guardrails.onGuess fires on round finish ---------- */
A.ok('guard onGuess hook exists for guess.js', typeof Guardrails.onGuess === 'function');

/* ---------- Journal: R histogram buckets (half-open [lo, hi)) ---------- */
const hR = hist([[-160, -2], [-80, -1], [-10, -0.5], [40, 0.5], [160, 2], [240, 2.5], [350, 3.5]]);
const rh = Journal.rHistogram(hR);
A.ok('rHistogram bucket edges', JSON.stringify(rh.counts) === JSON.stringify([0, 1, 2, 1, 0, 2, 1]));
A.eq('rHistogram boundary r=-1 lands in [-2,-1)', Journal.rHistogram(hist([[-80, -1]])).counts[2], 1);
A.eq('rHistogram boundary r=0 lands in [0,1)', Journal.rHistogram([[0, 0]]).counts[3], 1);

/* ---------- Journal: streaks (history is newest-first) ---------- */
const sk = Journal.streaks(hist([[-80, -1], [160, 2], [-80, -1], [160, 2], [240, 3]]));
A.eq('streaks bestWin', sk.bestWin, 2);
A.eq('streaks worstLoss', sk.worstLoss, 1);
A.eq('streaks current run (ends with loss)', sk.current, -1);
A.eq('streaks empty', Journal.streaks([]).current, 0);

/* ---------- Guardrails: top-bar chip renders with day start ---------- */
Guardrails._reset(); T.resetAll(); T.setSettings({capital: 8000, riskPct: 1});
Guardrails.init();
Guardrails.render();
const chipPnl = sb._els.guardChipPnl, chip = sb._els.guardChip;
A.ok('guard chip shows day pnl', typeof chipPnl.textContent === 'string' && chipPnl.textContent.includes('$'));
A.eq('guard chip status code', chip.dataset.code, 'OK');
A.ok('guard chip budget label', sb._els.guardChipBudget.textContent.length > 0);

/* ---------- Academy: daily plan auto-checks ---------- */
load(sb, 'js/academy.js');
const { Academy } = extract(sb, ['Academy']);
Academy._testReset(); Academy.loadProgress();
A.eq('plan starts at 0%', Academy.planPct(), 0);
Academy.bump('guess'); Academy.bump('guess');
Academy.bump('trades'); Academy.bump('trades');
Academy.bump('note');
let plan = Academy.todayPlan();
A.ok('plan guess/trades/note done', plan.find(p => p.id === 'guess').ok &&
  plan.find(p => p.id === 'trades').ok && plan.find(p => p.id === 'note').ok);
A.ok('plan journal still open', !plan.find(p => p.id === 'journal').ok);
A.ok('plan pct 3/4', Math.abs(Academy.planPct() - 0.75) < 1e-9);
Academy.bump('journal');
A.eq('plan pct complete', Academy.planPct(), 1);
A.ok('plan text has checkmarks', Academy.planText().includes('✅'));

process.exit(A.done('companion contract') ? 0 : 1);
