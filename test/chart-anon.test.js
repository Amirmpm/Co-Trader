/* Regression test for js/chart.js anonymous mode (#6.1 legend leak).
   When the chart turns anonymous (guess round start) the #legend element must be
   explicitly hidden — and cleared — instead of keeping the previous round's name/price.
   Run: node test/chart-anon.test.js */
'use strict';
const { makeSandbox, load, extract, makeAssert, mkEl, settle } = require('./helpers');

const A = makeAssert();

/* a no-op 2d context: every method swallows, measureText returns a width */
const fakeCtx = new Proxy({}, {
  get: (t, k) => (k === 'measureText' ? () => ({width: 10}) : (k in t ? t[k] : () => {})),
  set: (t, k, v) => { t[k] = v; return true; },
});
class RO { observe() {} disconnect() {} }

const sb = makeSandbox({ResizeObserver: RO, window: {devicePixelRatio: 1}});
const chartEl = mkEl('chart');
chartEl.getContext = () => fakeCtx;
chartEl.style = {};
sb._els.chart = chartEl;

load(sb, 'js/i18n.js');
load(sb, 'js/fa.js');
load(sb, 'js/agg.js');
load(sb, 'js/chart.js');
const { Chart } = extract(sb, ['Chart']);
const doc = sb.document;

(async () => {
  Chart.init(doc.getElementById('chart'), doc.getElementById('chartwrap'));

  const rows = [];
  for (let i = 0; i < 30; i++)
    rows.push([17e11 + i * 3e5, 100 + i, 101 + i, 99 + i, 100.5 + i, 10]);

  /* real chart: legend is visible and populated */
  Chart.setData(rows, 10, {prec: 1, tfMs: 3e5, name: 'بیت‌کوین', icon: '₿', tfFa: '۵ دقیقه', anon: false});
  await settle();
  const legend = sb._els.legend;
  A.eq('legend visible on real chart', legend.hidden, false);
  A.ok('legend populated with symbol', String(legend.innerHTML).includes('بیت‌کوین'));

  /* entering anonymous mode (guess round) must hide + clear it right away */
  Chart.setAnon(true);
  await settle();
  A.eq('legend hidden in anon mode', legend.hidden, true);
  A.eq('legend content cleared in anon mode', legend.innerHTML, '');

  /* leaving anonymous mode brings it back for the real chart */
  Chart.setAnon(false);
  await settle();
  A.eq('legend returns after anon off', legend.hidden, false);
  A.ok('legend repopulated after anon off', String(legend.innerHTML).includes('بیت‌کوین'));

  /* anon data set through setData({anon:true}) also hides it */
  Chart.setAnon(true);
  Chart.setData(rows, 10, {prec: 1, tfMs: 3e5, name: '', icon: '', tfFa: '۵ دقیقه', anon: true});
  await settle();
  A.eq('anon setData keeps legend hidden', legend.hidden, true);

  process.exit(A.done('chart anon contract') ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
