/* Contract test for the v3 backtest lab layer (js/backtest-sessions.js):
   normTags/normCfg   : پاک‌سازی برچسب‌ها و پیکربندی پنجره
   filterSessions()   : جست‌وجو + فیلتر نماد + مرتب‌سازی (خالص)
   update()           : ویرایش نام/برچسب/یادداشت + ماندگاری
   liveStats()        : آمار سشن در جریان (بدون ذخیره)
   resume()/cfg       : پنجرهٔ سشن برای «ادامه» ذخیره و برگردانده می‌شود
   exportSession()    : بایگانی JSON یک سشن */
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
const {BacktestSessions: B, Trade: T} = extract(sb, ['BacktestSessions', 'Trade']);
if (!B || !T) { console.error('FATAL: module missing'); process.exit(1); }

const DAY = 864e5, T0 = 1.7e12;
const rec = over => Object.assign({
  id: 'x', sym: 'btc', symName: 'بیتکوین', dir: 'long', entry: 100, exit: 101,
  pnl: 80, r: 1, prec: 1, ts: T0, reason: 'حد سود',
}, over);

/* ---------- normTags ---------- */
A.eq('tags from array', B.normTags([' a ', '', 'b']).join(','), 'a,b');
A.eq('tags from comma string', B.normTags('a، b ,c').join(','), 'a,b,c');
A.eq('tags from empty', B.normTags(null).length, 0);
A.eq('tags capped at 8', B.normTags('1,2,3,4,5,6,7,8,9,10').length, 8);

/* ---------- normCfg ---------- */
const c0 = B.normCfg(null);
A.eq('cfg default sym', c0.sym, null);
A.eq('cfg default bars', c0.bars, 0);
A.eq('cfg keeps sym/tf', B.normCfg({sym: 'eth', tf: '1h'}).sym, 'eth');
A.eq('cfg rounds bars', B.normCfg({bars: 120.6}).bars, 121);
A.eq('cfg drops bad balance', B.normCfg({balance: -5}).balance, null);
A.eq('cfg keeps balance', B.normCfg({balance: 5000}).balance, 5000);
A.eq('cfg keeps from timestamp', B.normCfg({from: T0}).from, T0);

/* ---------- filterSessions (خالص) ---------- */
const L = [
  {id: 'a', label: 'بریک‌اوت طلا', tags: ['breakout'], symbols: ['xauusd'], note: '', startTs: 100, netPnl: 50, winRatePct: 60, tradeCount: 10},
  {id: 'b', label: 'ریورسال بیت‌کوین', tags: ['reversal'], symbols: ['btc'], note: 'لندن', startTs: 300, netPnl: -120, winRatePct: 30, tradeCount: 25},
  {id: 'c', label: 'روند اتر', tags: [], symbols: ['eth'], note: '', startTs: 200, netPnl: 200, winRatePct: 45, tradeCount: 5},
];
A.eq('no filter → all, newest first', B.filterSessions(L, '', '', 'date').map(s => s.id).join(','), 'b,c,a');
A.eq('search by label', B.filterSessions(L, 'طلا').map(s => s.id).join(','), 'a');
A.eq('search by tag', B.filterSessions(L, 'breakout').map(s => s.id).join(','), 'a');
A.eq('search by symbol', B.filterSessions(L, 'eth').map(s => s.id).join(','), 'c');
A.eq('search by note', B.filterSessions(L, 'لندن').map(s => s.id).join(','), 'b');
A.eq('search is case-insensitive', B.filterSessions(L, 'REVERSAL').map(s => s.id).join(','), 'b');
A.eq('no match → empty', B.filterSessions(L, 'zzz').length, 0);
A.eq('symbol filter', B.filterSessions(L, '', 'btc').map(s => s.id).join(','), 'b');
A.eq('symbol filter + text', B.filterSessions(L, 'روند', 'eth').map(s => s.id).join(','), 'c');
A.eq('sort by pnl desc', B.filterSessions(L, '', '', 'pnl').map(s => s.id).join(','), 'c,a,b');
A.eq('sort by pnl asc', B.filterSessions(L, '', '', 'pnlAsc').map(s => s.id).join(','), 'b,a,c');
A.eq('sort by win rate', B.filterSessions(L, '', '', 'win').map(s => s.id).join(','), 'a,c,b');
A.eq('sort by trade count', B.filterSessions(L, '', '', 'trades').map(s => s.id).join(','), 'b,a,c');
/* ---------- چرخهٔ start/finish با پیکربندی پنجره ---------- */
T.init(() => {});
T.setSettings({capital: 8000, riskPct: 1});
T.resetAll();
B._reset();
const act = B.start({
  now: T0, name: '  سشن طلا  ', tags: 'breakout, london',
  cfg: {sym: 'xauusd', tf: '1h', from: T0 - 5 * DAY, bars: 300, balance: 5000, riskPct: 0.5},
});
A.eq('active name trimmed', act.name, 'سشن طلا');
A.eq('active tags parsed', act.tags.join('+'), 'breakout+london');
A.eq('active cfg sym', act.cfg.sym, 'xauusd');
A.eq('active cfg bars', act.cfg.bars, 300);
A.ok('active persisted with cfg',
     JSON.parse(sb.localStorage.getItem('tr-backtest-active')).cfg.tf === '1h');

A.eq('live stats zeroed with no trades', B.liveStats(T0 + 1).tradeCount, 0);
T.wallet.history.unshift(rec({id: 'b1', ts: T0 + 10, pnl: 120, r: 1.5, sym: 'xauusd'}));
A.eq('live stats counts trades in window', B.liveStats(T0 + 20).tradeCount, 1);
A.eq('live stats net pnl', B.liveStats(T0 + 20).netPnl, 120);

const saved = B.finish({now: T0 + 30});
A.eq('finish keeps session name as label', saved.label, 'سشن طلا');
A.eq('finish stores tags', saved.tags.join('+'), 'breakout+london');
A.eq('finish stores window cfg', saved.cfg.sym, 'xauusd');
A.eq('finish stores cfg from timestamp', saved.cfg.from, T0 - 5 * DAY);
A.eq('session persisted to storage',
     JSON.parse(sb.localStorage.getItem('tr-backtest-sessions'))[0].cfg.tf, '1h');

/* ---------- resume / export / update ---------- */
A.eq('resume returns the saved window', B.resume(saved.id).sym, 'xauusd');
A.eq('resume unknown id → null', B.resume('nope'), null);
A.ok('exportSession returns JSON', JSON.parse(B.exportSession(saved.id)).id === saved.id);
A.eq('exportSession unknown id → null', B.exportSession('nope'), null);

const up = B.update(saved.id, {label: '  نسخهٔ دوم ', tags: 'a, b', note: ' یادداشت '});
A.eq('update label trimmed', up.label, 'نسخهٔ دوم');
A.eq('update tags parsed', up.tags.join('+'), 'a+b');
A.eq('update note trimmed', up.note, 'یادداشت');
A.ok('update stamps updatedAt', up.updatedAt >= saved.createdAt);
A.eq('update unknown id → null', B.update('nope', {label: 'x'}), null);
A.ok('update persisted',
     JSON.parse(sb.localStorage.getItem('tr-backtest-sessions'))[0].label === 'نسخهٔ دوم');

/* سشن بدون cfg قابل «ادامه» نیست */
B._reset();
B.start({now: T0});
T.wallet.history.unshift(rec({id: 'b2', ts: T0 + 1}));
const s2 = B.finish({now: T0 + 2, label: 'بی‌پنجره'});
A.eq('session without sym cfg → resume null', B.resume(s2.id), null);
A.eq('requestResume without cfg → false', B.requestResume(s2.id), false);
A.eq('resume unknown id → false', B.requestResume('nope'), false);

process.exit(A.done('backtest lab contract') ? 0 : 1);
A.eq('undefined list is safe', B.filterSessions(undefined, 'x').length, 0);
A.eq('input list is not mutated', (B.filterSessions(L, '', '', 'pnl'), L.map(s => s.id).join(',')), 'a,b,c');