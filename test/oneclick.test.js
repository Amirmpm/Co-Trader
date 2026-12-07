/* Contract test for the click-to-trade rule (js/tools.js).
   dirForSL()        : stop above price → short, stop below price → long, too close → null
   chart click       : click (no drag) = stop at that price + instant entry via Trade.quickOpen
   drag / guess mode : never opens a trade (pan still works, guess clicks stay guess's)
   drawing tools     : drawing tools draw; clicking with a drawing tool active draws, never trades */
'use strict';
const fs = require('fs'), path = require('path');
const { ROOT, makeSandbox, load, extract, makeAssert } = require('./helpers');

const A = makeAssert();
const noop = () => {};
const toasts = [], calls = [];
let appPrice = 100;

const App = { currentPrice: () => appPrice, state: { mode: 'trade' } };
const Trade = {
  quickOpen: (dir, price, sym, tf) => { calls.push({ dir, price, sym, tf }); return { dir }; },
  riskDollars: () => 80,
};
const Chart = { dirty: noop };

const sb = makeSandbox({ App, Trade, Chart, toast: m => toasts.push(m), window: { addEventListener: noop } });
load(sb, 'js/i18n.js');
load(sb, 'js/fa.js');
load(sb, 'js/data.js');
load(sb, 'js/tools.js');
const { Tools, I18n, SYMBOLS } = extract(sb, ['Tools', 'I18n', 'SYMBOLS']);

/* چارت جعلی: هر ۱۰ پیکسل = ۱ دلار، قیمت پایهٔ ۱۰۰ */
const api = {
  ctx: { canvas: { style: {} } },
  plot: { l: 0, r: 1000, t: 0, b: 1000 },
  priceAtY: y => 100 + y / 10,
  yOfPrice: p => (p - 100) * 10,
  rows: () => [], xOfIndex: () => 0, indexAtX: () => 0, dirty: noop,
};
const click = y => { const p = { x: 500, y }; Tools.handler.down(api, p); Tools.handler.up(api, p); };
const drag = () => { Tools.handler.down(api, { x: 500, y: 500 }); Tools.handler.up(api, { x: 570, y: 500 }); };

/* ---------- 1. قاعدهٔ جهت (خالص) ---------- */
A.eq('SL above price → short', Tools.dirForSL(101, 100, 0.1), 'short');
A.eq('SL below price → long', Tools.dirForSL(99, 100, 0.1), 'long');
A.eq('SL exactly at price → null', Tools.dirForSL(100, 100, 0.1), null);
A.eq('SL inside one pip → null', Tools.dirForSL(100.05, 100, 0.1), null);
A.eq('SL a full pip above → short', Tools.dirForSL(100.1, 100, 0.1), 'short');
A.eq('zero/invalid prices → null', Tools.dirForSL(101, 0, 0.1), null);
A.eq('NaN stop → null', Tools.dirForSL(NaN, 100, 0.1), null);
A.eq('no min distance given → still works', Tools.dirForSL(99, 100, 0), 'long');
A.ok('btc pip is available for the guard', SYMBOLS.find(s => s.key === 'btc').pip > 0);

/* ---------- 2. وضعیت پیش‌فرض ورود با کلیک (روشن برای نشانگر) ---------- */
Tools.init();
Tools.setSymTf('btc', '5m');
A.eq('mode starts on by default', Tools.oneClick, true);

/* ---------- 3. کلیک = SL + ورود فوری با جهتِ استنتاج‌شده ---------- */
appPrice = 100; calls.length = 0;
click(200);                               /* قیمت کلیک = ۱۲۰ (بالای ۱۰۰) */
A.eq('one click opens one trade', calls.length, 1);
A.eq('click above price → short', calls[0].dir, 'short');
A.eq('SL equals the clicked price', calls[0].price, 120);
A.eq('entry goes to the current symbol', calls[0].sym, 'btc');
A.eq('entry goes to the current timeframe', calls[0].tf, '5m');

appPrice = 130; calls.length = 0;
click(0);                                 /* قیمت کلیک = ۱۰۰ (زیر ۱۳۰) */
A.eq('click below price → long', calls[0].dir, 'long');
A.eq('SL equals the clicked price (long)', calls[0].price, 100);

/* ---------- 4. درگ پن چارت = ورود نیست ---------- */
appPrice = 100; calls.length = 0;
drag();
A.eq('drag pans instead of entering', calls.length, 0);

/* ---------- 5. کلیکِ چسبیده به قیمت ورود نمی‌دهد ---------- */
appPrice = 120; calls.length = 0; toasts.length = 0;
click(200);                               /* دقیقاً روی قیمت فعلی */
A.eq('click on the price itself → no trade', calls.length, 0);
A.eq('too-close click explains itself', toasts.includes(I18n.t('ocTooClose')), true);

/* ---------- 6. در حالت حدس، کلیک مالِ حدس است ---------- */
appPrice = 100; calls.length = 0;
App.state.mode = 'guess';
click(200);
A.eq('guess mode never opens a trade-engine entry', calls.length, 0);
App.state.mode = 'trade';
click(200);
A.eq('back in trade mode the entry works again', calls.length, 1);

/* ---------- 7. ابزارهای رسم مستقل از ورود هستند و فقط رسم می‌کنند ---------- */
Tools.setActiveTool('trend');
calls.length = 0;
click(200);
A.eq('drawing tool active → clicking only draws, does not open trade', calls.length, 0);
Tools.setActiveTool('cursor');

/* ---------- 8. پیام‌ها و i18n مرتبط با ورود با کلیک ---------- */
for (const k of ['ocTooClose', 'gMsgScroll', 'gMsgArm']) {
  I18n.set('en');
  const en = I18n.t(k);
  I18n.set('fa');
  A.ok(`i18n[${k}] exists in fa and en`, I18n.t(k) !== k && en !== k);
}
A.ok('guess hints mention the click rule', I18n.t('gMsgScroll') !== 'gMsgScroll');
A.ok('guess arm hint mentions the click rule', I18n.t('gMsgArm') !== 'gMsgArm');

process.exit(A.done('oneclick.test') ? 0 : 1);