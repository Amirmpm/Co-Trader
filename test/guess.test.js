/* Contract test for js/guess.js — anonymous prediction rounds (click-to-enter, no BUY/SELL).
   start()   : random segment → ARMED at bar 1/140, chart anonymous, date masked
   scroll()  : clamped to [start, start+ARM_BARS)
   SL source : chart-click preview sets the stop + hint (distance / risk$)
   enter()   : a chart click (down+up, no drag) = stop at that price + instant round
               stop above price → short, stop below → long
   done      : wallet moves by ±risk (× RR on win), identity revealed, again shown
   stop()    : idle + anonymity cleared
   (app.js wiring — tab clicks, exit restore, keyboard — is verified in-browser.) */
'use strict';
const fs = require('fs'), path = require('path');
const { makeSandbox, load, tryLoad, extract, makeAssert, seededMath, settle } = require('./helpers');

const A = makeAssert();
const appState = { price: 100, sym: 'btc', candle: [0, 100, 101, 99, 100, 1] };
const App = { currentPrice: () => appState.price, currentSym: () => appState.sym, currentCandle: () => appState.candle };

(async () => {
  const sb = makeSandbox({ App, Math: seededMath(7) });
  load(sb, 'js/i18n.js');
  load(sb, 'js/fa.js');
  load(sb, 'js/data.js');
  load(sb, 'js/agg.js');
  load(sb, 'js/trade.js');
  if (!tryLoad(sb, 'js/chart.js')) throw new Error('chart.js failed to load headless');
  load(sb, 'js/guess.js');
  const { Trade, Guess, DataStore, Chart } = extract(sb, ['Trade', 'Guess', 'DataStore', 'Chart']);
  const els = sb._els;

  Trade.init(() => {});
  Trade.setSettings({ capital: 8000, riskPct: 1 });
  Guess.init();

  /* controlled sine wave: any SL resolves within ~80 bars → rounds finish deterministically */
  DataStore.manifest = { symbols: [{ sym: 'BTCUSDT', short: 'btc', prec: 1 }] };
  const rows = [];
  for (let i = 0; i < 5000; i++) {
    const t = 17e11 + i * 3e5;
    const o = 100 + Math.sin(i / 25) * 4, c = 100 + Math.sin((i + 1) / 25) * 4;
    rows.push([t, o, Math.max(o, c) + 0.5, Math.min(o, c) - 0.5, c, 10]);
  }
  DataStore.cache['btc'] = { info: { name: 'بیت‌کوین' }, key: 'btc', m5: rows, d1: rows, prec: 1 };

  const fa2en = s => s.replace(/[۰-۹]/g, ch => '0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)]);
  const cursorBar = () => parseInt(fa2en(els['gPos'].textContent).split('/')[0].trim(), 10);
  const pump = () => Object.values(sb._timers.intervalFns).forEach(fn => fn());
  const runRound = () => { for (let i = 0; i < 400 && Guess.state === 'running'; i++) pump(); };

  /* ورود فقط با کلیک روی چارت: down+up بدون جابه‌جایی = حد ضررِ همان‌جا + شروع راند */
  let clickPrice = 0;
  const gapi = { priceAtY: () => clickPrice, plot: { l: 0, r: 1000, t: 0, b: 1000 }, ctx: { canvas: { style: {} } } };
  const clickChart = () => { const p = { x: 500, y: 500 }; Guess.entryHandler.down(gapi, p); Guess.entryHandler.up(gapi, p); };
  const closeNow = () => Chart.state.rows[Chart.state.endIndex][4];

  /* ---------- 1. start() → ARMED, anonymous ---------- */
  await Guess.start(); await settle();
  A.eq('start() arms a new round', Guess.state, 'armed');
  A.ok('overlay shown', els['guessOverlay'].hidden === false);
  A.ok('armed: chart anonymous and nameless', Chart.state.anon === true && Chart.state.name === '');
  A.ok('armed: date masked', els['gDate'].textContent.includes('؟'));
  A.eq('armed: cursor starts at bar 1', cursorBar(), 1);

  /* ---------- 2. scroll() bounds ---------- */
  Guess.scroll(9999);
  A.eq('scroll forward clamps at ARM_BARS', cursorBar(), 140);
  Guess.scroll(-9999);
  A.eq('scroll back clamps at start', cursorBar(), 1);
  Guess.scroll(10);
  A.eq('scroll moves within window', cursorBar(), 11);

  /* ---------- 3. SL hint: auto → chart-click preview ---------- */
  A.ok('auto (ATR) hint before any pick', els['gSLHint'].textContent.includes('خالی'));
  Guess.setChartSL(rows[250][4]);
  A.ok('chart click SL hint shows distance + risk$',
    els['gSLHint'].textContent.includes('پیپ') && els['gSLHint'].textContent.includes('ریسک'));
  Guess.cancelChartSL();

  /* ---------- 4. click below price → long round ---------- */
  const balBefore = Trade.wallet.bal;
  clickPrice = closeNow() - 0.6;            /* حد ضرر زیر قیمت → لانگ */
  clickChart();
  A.eq('click below price → running', Guess.state, 'running');
  A.eq('guess opens no trade-engine positions', Trade.wallet.positions.length, 0);
  runRound();
  A.eq('round resolves to done', Guess.state, 'done');
  A.ok('wallet settled by ±risk', Trade.wallet.bal !== balBefore);
  A.ok('again button visible when done', els['gAgain'].hidden === false);
  A.eq('done: identity revealed', Chart.state.anon, false);
  A.ok('done: symbol name shown', Chart.state.name !== '');
  A.ok('done: date unmasked', !els['gDate'].textContent.includes('؟'));
  A.ok('done: reveal names the chart', els['gMsg'].innerHTML.includes('چارت:'));

  /* ---------- 5. click above price → short round ---------- */
  await els['gAgain'].click(); await settle();
  clickPrice = closeNow() + 0.6;            /* حد ضرر بالای قیمت → شورت */
  clickChart();
  A.eq('click above price → running', Guess.state, 'running');
  runRound();
  A.eq('short round resolves', Guess.state, 'done');

  /* ---------- 6. a wider clicked stop still resolves ---------- */
  await els['gAgain'].click(); await settle();
  clickPrice = closeNow() - 1.4;
  clickChart();
  A.eq('round runs with the clicked stop', Guess.state, 'running');
  runRound();
  A.eq('wider-stop round resolves', Guess.state, 'done');

  /* ---------- 7. stop() cleanup ---------- */
  Guess.stop();
  A.eq('stop() → idle', Guess.state, 'idle');
  A.eq('stop() clears anonymity for the real chart', Chart.state.anon, false);

  /* ---------- 8. direction rule + click edge cases ---------- */
  A.eq('stop above price → short', Guess.dirFromSL(200, 100, 0.1), 'short');
  A.eq('stop below price → long', Guess.dirFromSL(50, 100, 0.1), 'long');
  A.eq('stop at price → no direction', Guess.dirFromSL(100, 100, 0.1), null);
  A.eq('stop inside a pip → no direction', Guess.dirFromSL(100.05, 100, 0.1), null);

  await Guess.start(); await settle();
  A.eq('round armed before the click', Guess.state, 'armed');
  clickPrice = closeNow() + 0.6;
  clickChart();
  A.eq('chart click enters the round instantly', Guess.state, 'running');
  A.ok('message says the stop came from the click', els['gMsg'].textContent.includes('کلیک'));
  runRound();
  A.eq('click round resolves like any other', Guess.state, 'done');

  await els['gAgain'].click(); await settle();
  clickPrice = closeNow();                  /* کلیک دقیقاً روی قیمت → ورود نیست */
  clickChart();
  A.eq('click on the price itself stays armed', Guess.state, 'armed');
  Guess.stop();

  /* ---------- 9. breakeven is neither a win nor a loss ---------- */
  const beL = Guess.outcome(100, 100, 2, 'long', null);
  A.ok('long breakeven rMult ≈ 0 (not negative)', Math.abs(beL.rMult) < 1e-12);
  A.eq('long breakeven is not a win', beL.win, false);
  A.eq('long breakeven is not a loss', beL.loss, false);
  A.eq('long breakeven is flagged', beL.breakeven, true);
  A.eq('short breakeven is flagged', Guess.outcome(100, 100, 2, 'short', null).breakeven, true);
  A.ok('tp-path breakeven is flagged', Guess.outcome(100, 100, 2, 'long', 104).breakeven);
  A.ok('long win above entry', Guess.outcome(102, 100, 2, 'long', null).win);
  A.ok('long loss below entry', Guess.outcome(98, 100, 2, 'long', null).loss);
  A.ok('short win below entry', Guess.outcome(98, 100, 2, 'short', null).win);
  const tpWin = Guess.outcome(104, 100, 2, 'long', 104);
  A.ok('tp hit wins at +RR', tpWin.win && Math.abs(tpWin.rMult - 2) < 1e-9);

  /* ---------- 10. قرارداد رابط: بدون دکمهٔ BUY/SELL ---------- */
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  A.ok('no BUY buttons in the guess overlay', !/id="gBuy"/.test(html) && !/id="gSell"/.test(html));
  A.ok('no typed SL input in the guess overlay', !/id="gSL"/.test(html));
  A.ok('again button kept', /id="gAgain"/.test(html));

  process.exit(A.done('guess.test') ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
