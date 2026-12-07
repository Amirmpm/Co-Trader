/* Contract test for the v3 order ticket (form layer of js/trade.js):
   slIssue()      : هر حالت خطای حد ضرر کد درست می‌دهد (پیام فارسی از i18n)
   slRawToPrice() : تبدیل خالص قیمت/پیپ/درصد → قیمت حد ضرر
   planOrder()    : منبع، فاصله، سایز، حد سود و خطای درون‌خطی
   resolveFormSL(): بازگشت به حد ضرر چارت وقتی فیلد دستی خالی است (رفع باگ قبلی)
   setDir/getDir  : جهت فعالِ فرم */
'use strict';
const { makeSandbox, load, tryLoad, extract, makeAssert } = require('./helpers');

const A = makeAssert();
const appState = {price: 100, sym: 'btc', candle: [0, 100, 101, 99, 100, 1]};
const App = {
  currentPrice: () => appState.price,
  currentSym: () => appState.sym,
  currentCandle: () => appState.candle,
};
const sb = makeSandbox({App});
load(sb, 'js/i18n.js');
load(sb, 'js/fa.js');
load(sb, 'js/data.js');
load(sb, 'js/agg.js');
tryLoad(sb, 'js/chart.js');
load(sb, 'js/trade.js');
const {Trade: T} = extract(sb, ['Trade']);
if (!T) { console.error('FATAL: Trade not defined'); process.exit(1); }

T.init(() => {});
T.setSettings({capital: 8000, riskPct: 1});

const setSL = (mode, val) => { sb._els['slMode'].value = mode; sb._els['slValue'].value = String(val); };
const setRR = v => { sb._els['ordRR'].value = String(v); };

/* ---------- slIssue: کد خطای دقیق برای هر حالت ---------- */
const issueCases = [
  ['long stop below entry ok',   ['long', 100, 'price', 90, 0.1], null],
  ['long stop above entry',      ['long', 100, 'price', 110, 0.1], 'side'],
  ['short stop below entry',     ['short', 100, 'price', 90, 0.1], 'side'],
  ['short stop above entry ok',  ['short', 100, 'price', 110, 0.1], null],
  ['empty value',                ['long', 100, 'price', NaN, 0.1], 'empty'],
  ['zero value',                 ['long', 100, 'pct', 0, 0.1], 'empty'],
  ['negative value',             ['long', 100, 'pct', -2, 0.1], 'negative'],
  ['pct 1.5 ok',                 ['long', 100, 'pct', 1.5, 0.1], null],
  ['pct 60 out of range',        ['long', 100, 'pct', 60, 0.1], 'pctRange'],
  ['pips farther than price',    ['long', 100, 'pips', 2000, 0.1], 'tooFar'],
  ['pips 200 ok',                ['long', 100, 'pips', 200, 0.1], null],
  ['no price',                   ['long', 0, 'price', 90, 0.1], 'price'],
];
for (const [name, args, want] of issueCases) A.eq(`slIssue ${name}`, T.slIssue(...args), want);

/* ---------- slRawToPrice ---------- */
A.eq('pips→price long', T.slRawToPrice('long', 1.2, 'pips', 200, 0.0001), 1.2 - 0.02, 1e-12);
A.eq('pips→price short', T.slRawToPrice('short', 1.2, 'pips', 200, 0.0001), 1.2 + 0.02, 1e-12);
A.eq('pct→price long', T.slRawToPrice('long', 100, 'pct', 1.5, 0.1), 98.5, 1e-12);
A.eq('pct→price short', T.slRawToPrice('short', 100, 'pct', 1.5, 0.1), 101.5, 1e-12);
A.eq('price passthrough', T.slRawToPrice('long', 100, 'price', 97, 0.1), 97, 1e-12);

/* ---------- planOrder: یک منبع حقیقت برای فرم ---------- */
setRR(2); setSL('price', 98);
const p1 = T.planOrder('long', 100);
A.eq('plan sl', p1.sl, 98, 1e-9);
A.eq('plan dist', p1.dist, 2, 1e-9);
A.eq('plan risk = 1% × 8000', p1.risk, 80, 1e-9);
A.eq('plan qty = risk ÷ dist', p1.qty, 40, 1e-9);
A.eq('plan tp from RR', p1.tp, 104, 1e-9);
A.eq('plan source = form', p1.source, 'form');
A.ok('plan pips uses the symbol pip (btc=0.1)', Math.abs(p1.pips - 20) < 1e-6);
A.ok('plan fee estimate is positive', p1.fee > 0);

setSL('price', 105);
const p2 = T.planOrder('long', 100);
A.eq('wrong-side stop is reported', p2.err, 'side');
A.eq('wrong-side stop yields no SL', p2.sl, null);
A.eq('wrong-side stop yields no size', p2.qty, null);

setSL('pips', 200);
const p3 = T.planOrder('long', 100);
A.eq('pips plan sl', p3.sl, 80, 1e-9);
A.eq('pips plan tp', p3.tp, 140, 1e-9);

setSL('pct', 1.5);
const p4 = T.planOrder('short', 100);
A.eq('pct short sl', p4.sl, 101.5, 1e-9);
A.eq('pct short tp', p4.tp, 97, 1e-9);

/* حد سود دستی بر RR اولویت دارد */
setSL('price', 98);
sb._els['tpValue'].value = '103';
A.eq('manual TP wins over RR', T.planOrder('long', 100).tp, 103, 1e-9);
sb._els['tpValue'].value = '';

/* ---------- منبع چارت + بازگشت به آن با فیلد خالی (رجز باگ) ---------- */
T.setFormSL(97);
A.eq('chart pick fills the field', sb._els['slValue'].value, '97');
A.eq('chart pick selects price mode', sb._els['slMode'].value, 'price');
A.eq('chart pick resolves to itself', T.planOrder('long', 100).sl, 97, 1e-9);
A.eq('chart pick keeps the side valid for long', T.planOrder('long', 100).err, null);
A.eq('resolveFormSL falls back to the chart stop when the field is empty',
     (sb._els['slValue'].value = '', T.resolveFormSL('long', 100)), 97);
A.eq('resolveFormSL still resolves manual input',
     (sb._els['slValue'].value = '95', T.resolveFormSL('long', 100)), 95);
T.clearFormSL();
A.eq('clearFormSL keeps the typed value', sb._els['slValue'].value, '95');
A.eq('clearFormSL drops the chart source', T.getFormSL(), null);
T.setFormSL(null);
A.eq('setFormSL(null) clears the field', sb._els['slValue'].value, '');

/* ---------- جهت فعال ---------- */
A.eq('default direction is long', T.getDir(), 'long');
T.setDir('short');
A.eq('setDir switches direction', T.getDir(), 'short');
T.setDir('nonsense');
A.eq('setDir falls back to long', T.getDir(), 'long');

process.exit(A.done('order-form contract') ? 0 : 1);
