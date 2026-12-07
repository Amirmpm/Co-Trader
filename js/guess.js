/* guess.js — حالت پیش‌بینی v5 (بدون دکمهٔ BUY/SELL)
   یک قطعهٔ رندوم و ناشناس از چارت → اسکرول تا نقطهٔ ورود → کلیک روی چارت = حد ضرر + ورود فوری
   (جهت از سمتِ حد ضرر: بالای قیمت = شورت، پایین = لانگ)
   بر اساس RR، کندل‌ها جلو می‌روند تا TP یا SL بخورد → نتیجه بر حسب R و دلار + فاش‌شدن هویت چارت */
'use strict';

const Guess = (() => {
  const ST = { IDLE: 'idle', ARMED: 'armed', RUNNING: 'running', DONE: 'done' };
  let state = ST.IDLE;
  let rows = [], pack = null, tf = '5m';
  let startIdx = 0, cur = 0;
  const ARM_BARS = 140;        // کندل‌های قابل اسکرول قبل از ورود
  const GUESS_OFFSET = 18;     // فاصلهٔ کندلِ جاری از لبهٔ راست در حالت حدس

  let dir = null, entry = 0, entryIdx = 0, sl = 0, tp = null, rr = 2, riskD = 0;
  let timer = null;
  let streak = 0, best = 0, sessionR = 0, rounds = 0, wins = 0;
  let slDistInput = 0;         // فاصلهٔ حد ضرر از ورودی کاربر (0 = خالی)
  let previewLine = null;      // قیمت خط پیش‌نمایش SL با کلیک روی چارت
  let userOffset = 15;         // offsetBars کاربر برای برگشت بعد از خروج

  const $ = id => document.getElementById(id);
  const pipOf = () => (typeof SYMBOLS !== 'undefined'
    ? SYMBOLS.find(s => s.key === pack?.key)?.pip ?? 0.0001 : 0.0001);

  function resolveRound(win, rMult) {
    if (typeof Guardrails !== 'undefined') Guardrails.onGuess(win);
    if (typeof Academy !== 'undefined') Academy.bump('guess');
    if (typeof Trade !== 'undefined')
      Trade.applyGuess(win, rMult, riskD, streak, best);
  }

  /* ---------- شروع راند: نماد/بازهٔ رندوم، ناشناس ---------- */
  async function newRound() {
    stopTimer();
    const man = DataStore.manifest;
    if (!man?.symbols?.length) return;
    /* انتخاب یکنواخت بین نمادهای فعال (نمادهای غیرفعال از تنظیمات حذف می‌شوند) */
    const pool = man.symbols.filter(s =>
      (typeof Settings === 'undefined') ? true : Settings.symbolEnabled(s.short));
    if (!pool.length) { toast(t('allSymOff')); return; }
    const info = pool[Math.floor(Math.random() * pool.length)];
    pack = await DataStore.load(info.short);
    tf = Math.random() < 0.6 ? '5m' : (Math.random() < 0.6 ? '15m' : '1h');
    rows = await Agg.get(pack, tf);

    const maxStart = rows.length - ARM_BARS - 60;
    startIdx = 200 + Math.floor(Math.random() * Math.max(1, maxStart - 200));
    cur = startIdx;                    // از ابتدای پنجره شروع کن؛ اسکرول = نزدیک‌شدن به ورود
    dir = null; entry = 0; sl = 0; tp = null;
    slDistInput = 0; previewLine = null;
    const gSL = $('gSL');
    if (gSL) { gSL.value = ''; gSL.placeholder = t('slPhShort'); }
    updateSLHint();
    state = ST.ARMED;
    show();
    render();
    pushChart(true);
    $('gMsg').textContent = t('gMsgScroll');
  }

  function pushChart(reset) {
    /* ناشناس تا پایان راند؛ بعد از نتیجه، هویت چارت فاش می‌شود */
    const anon = state !== ST.DONE;
    Chart.setData(rows, cur, {
      prec: pack.prec, tfMs: TF_MS[tf],
      name: anon ? '' : ((typeof I18n !== 'undefined' ? I18n.symName(pack.key, (typeof SYMBOLS !== 'undefined' ? SYMBOLS.find(s => s.key === pack.key)?.name : '') || pack.key) : ((typeof SYMBOLS !== 'undefined' ? SYMBOLS.find(s => s.key === pack.key)?.name : '') || pack.key))),
      icon: '', tfFa: (typeof I18n !== 'undefined' && I18n.lang === 'en') ? (TF_EN[tf] || tf) : (TF_FA[tf] || tf),
      anon,
    });
    Chart.setOffsetBars(GUESS_OFFSET);          /* کندل جاری همیشه جای ثابتی از صفحه */
    if (reset) Chart.resetView();
    /* در فاز ناشناس تاریخ نشان داده نمی‌شود */
    $('gDate').textContent = anon ? t('unknown') : faDateTime(rows[cur][0]);
    $('gPos').textContent = `${faNum(cur - startIdx + 1)} / ${faNum(ARM_BARS)}`;
  }

  /* اسکرول در فاز ARMED — بین ابتدا و انتهای پنجرهٔ تمرین */
  function scroll(n) {
    if (state !== ST.ARMED) return;
    cur = Math.min(startIdx + ARM_BARS - 1, Math.max(startIdx, cur + n));
    pushChart(false);
  }

  /* ---------- حد ضرر ---------- */
  /* فاصلهٔ SL: ورودی کاربر (پیپ یا ٪) — خالی → ATR×۲ پیش‌فرض */
  function slDist() {
    if (slDistInput > 0) return slDistInput;
    return atrDist();
  }

  function commitInput() {
    const el = $('gSL');
    if (!el) return;
    const raw = toEnDigits(el.value).trim().replace(/[٪\u066A]/g, '%');
    if (!raw) { slDistInput = 0; updateSLHint(); return; }
    const price = rows[cur][4];
    let d = 0;
    if (raw.endsWith('%')) {
      const p = parseFloat(raw);
      if (p > 0 && p < 50) d = price * p / 100;
    } else {
      const pips = parseFloat(raw);
      if (pips > 0) d = pips * pipOf();
    }
    if (d > 0) {
      slDistInput = d;
      $('gMsg').textContent = t('slSet');
    } else {
      slDistInput = 0;
      el.value = '';
      $('gMsg').textContent = t('slBadEx');
    }
    updateSLHint();
    Chart.dirty();
  }

  /* کلیک روی چارت = قیمتِ حد ضرر */
  function setChartSL(price) {
    if (state !== ST.ARMED || !rows.length) return;
    const cur_close = rows[cur][4];
    if (!(price > 0) || price === cur_close) return;
    previewLine = price;
    const gSL = $('gSL');
    if (gSL) gSL.placeholder = fmtPrice(price, pack.prec);
    updateSLHint();
    Chart.dirty();
  }

  /* فاصلهٔ مؤثر فعلی برای نمایش/ثبت (کلیک چارت > ورودی > ATR) */
  function effectiveDist() {
    if (previewLine != null) return Math.abs(rows[cur][4] - previewLine);
    if (slDistInput > 0) return slDistInput;
    return 0;
  }

  function updateSLHint() {
    const el = $('gSLHint');
    if (!el || !rows.length) return;
    const d = effectiveDist();
    if (!d) { el.textContent = t('autoAtrHint'); return; }
    const price = rows[cur][4];
    const risk = Trade.riskDollars();
    el.textContent = `${t('sizeLine')}: ${faNum((d / pipOf()).toFixed(0))} ${t('pipsW')} — ${t('riskW')}: ${fmtMoney(risk, 2)}$`;
  }

  /* ---------- ثبت حدس ---------- */
  function pick(d) {
    if (state !== ST.ARMED) return;
    dir = d;
    entry = rows[cur][4];
    entryIdx = cur;
    let dist = effectiveDist();
    let auto = false;
    if (!dist) { dist = atrDist(); auto = true; }
    sl = d === 'long' ? entry - dist : entry + dist;
    rr = +($('gRR')?.value || 2);
    tp = rr > 0 ? (d === 'long' ? entry + rr * dist : entry - rr * dist) : null;
    riskD = Trade.riskDollars();
    state = ST.RUNNING;
    previewLine = null;
    render();
    startTimer();
    $('gMsg').textContent = (auto ? t('autoSL') : '') +
      (dir === 'long' ? t('buyOn') : t('sellOn'));
  }

  function cancelChartSL() { previewLine = null; Chart.dirty(); }

  function atrDist() {
    const n = Math.min(14, cur - 1);
    let a = 0;
    for (let i = cur - n + 1; i <= cur; i++) a += rows[i][2] - rows[i][3];
    return (a / n) * 2;
  }

  /* ---------- پخش خودکار تا TP یا SL (#4) ---------- */
  function startTimer() {
    stopTimer();
    const cfgMs = (typeof Settings !== 'undefined') ? Settings.get('guess.speedMs') : null;
    const iv = +($('gSpeed')?.value || cfgMs || 700);
    timer = setInterval(step, iv);
  }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function step() {
    if (state !== ST.RUNNING) return;
    cur++;
    if (cur >= rows.length - 1) { finish(rows[cur][4], t('dataEnd')); return; }
    const [, o, h, l, c] = rows[cur];
    /* هم‌زمانی SL و TP در یک کندل → SL اول (محافظه‌کارانه) */
    if (dir === 'long') {
      if (l <= sl) return finish(sl, t('slHit'));
      if (tp != null && h >= tp) return finish(tp, t('tpHit'));
    } else {
      if (h >= sl) return finish(sl, t('slHit'));
      if (tp != null && l <= tp) return finish(tp, t('tpHit'));
    }
    pushChart(false);
  }

  /* ---------- جهت از سمتِ حد ضرر (خالص؛ تست‌پذیر) ----------
     SL بالای قیمت → شورت، پایین قیمت → لانگ. فاصلهٔ کمتر از یک پیپ ورود نمی‌دهد. */
  function dirFromSL(slPrice, price, minDist) {
    if (!isFinite(slPrice) || !isFinite(price) || slPrice <= 0 || price <= 0) return null;
    const min = minDist > 0 ? minDist * (1 - 1e-9) : 0;   /* تلورانسِ شناور: کلیکِ دقیقاً یک پیپ دور */
    if (Math.abs(slPrice - price) < min) return null;
    return slPrice > price ? 'short' : 'long';
  }

  /* ---------- نتیجهٔ عددی یک راند (خالص؛ تست‌پذیر) ----------
     سربه‌سر (خروج دقیقاً روی قیمت ورود ⇒ rMult ≈ 0) نه برد است نه باخت.
     قبلاً علامت rMult برای exitPrice === entry منفی می‌شد (شرط > نه >=)
     و راندِ سربه‌سر به‌اشتباه «باخت» حساب و رشتهٔ برد صفر می‌شد. */
  function outcome(exitPrice, entryP, dist, direction, tpP) {
    const rMult = tpP != null
      ? (Math.abs(exitPrice - entryP) / dist) * (exitPrice > entryP === (direction === 'long') ? 1 : -1)
      : ((direction === 'long' ? exitPrice - entryP : entryP - exitPrice) / dist);
    const EPS = 1e-9;
    const win = rMult > EPS;
    const loss = rMult < -EPS;
    return {rMult, win, loss, breakeven: !win && !loss};
  }

  function finish(exitPrice, msg) {
    stopTimer();
    state = ST.DONE;
    const dist = Math.abs(entry - sl);
    const {rMult, win: isWin, loss: isLoss} = outcome(exitPrice, entry, dist, dir, tp);
    rounds++;
    if (isWin) { streak++; wins++; best = Math.max(best, streak); }
    else if (isLoss) streak = 0;
    sessionR += rMult;
    if (isWin || isLoss) resolveRound(isWin, rMult);
    else if (typeof Academy !== 'undefined') Academy.bump('guess');   /* سربه‌سر: فقط راند تمرینی، بدون اثر مالی */
    render();
    pushChart(false);                 /* ← هویت چارت اینجا فاش می‌شود */
    const symName = (typeof I18n !== 'undefined'
      ? I18n.symName(pack.key, (typeof SYMBOLS !== 'undefined' ? SYMBOLS.find(s => s.key === pack.key)?.name : '') || pack.key)
      : (typeof SYMBOLS !== 'undefined' ? SYMBOLS.find(s => s.key === pack.key)?.name : '') || pack.key);
    $('gMsg').innerHTML =
      `${msg} — ${fmtPct(rMult * 100)}R · ${fmtMoney(riskD * rMult, 2)}$` +
      `<br><small>${t('chartIs')}${symName} · ${((typeof I18n !== 'undefined' && I18n.lang === 'en') ? (TF_EN[tf] || tf) : (TF_FA[tf] || tf))} · ${t('startW')}: ${faDateTime(rows[startIdx][0])} — ` +
      `${t('sessionAvg')} ${fmtPct(rounds ? sessionR / rounds * 100 : 0)}R در ${faNum(rounds)} ${t('roundsW')}` +
      ` · ${t('winsLbl')}: ${faNum(wins)}/${faNum(rounds)}</small>`;
    $('gAgain').hidden = false;
    /* نمره‌دهی اختیاری حدس با AI/محلی (اگر در تنظیمات روشن باشد) */
    if (typeof Mentor !== 'undefined' && typeof Settings !== 'undefined' && Settings.get('mentor.gradeGuess'))
      Mentor.gradeGuess({win, r: rMult, reason: ''});
  }

  /* ---------- UI ---------- */
  function show() { $('guessOverlay').hidden = false; }
  function hide() { $('guessOverlay').hidden = true; }

  function render() {
    $('gStreak').textContent = faNum(streak);
    $('gRRlbl').textContent = (typeof useFaDigits !== 'undefined' && useFaDigits() ? '۱:' : '1:') + faNum($('gRR')?.value || 2);
    $('gAgain').hidden = state !== ST.DONE;
  }

  function start() {
    streak = 0; best = 0; sessionR = 0; rounds = 0; wins = 0;
    try { userOffset = +$('rpOffset').value || 15; } catch (e) { userOffset = 15; }
    newRound();
  }
  function stop() {
    stopTimer();
    state = ST.IDLE;            /* هر حالتی (حتی DONE) → idle؛ خطوط راندِ قدیمی روی چارت واقعی نکشد */
    hide();
    /* برگشت تنظیمات چارت به حالت عادی — اپ خودش دادهٔ واقعی را دوباره لود می‌کند */
    Chart.setAnon(false);
    try { Chart.setOffsetBars(+$('rpOffset').value || userOffset); } catch (e) {}
  }

  /* خطوط ورودِ سبز / SL / TP روی چارت (#2) + پیش‌نمایش SL قبل از ورود */
  const handler = {
    draw(api) {
      if (state === ST.ARMED && previewLine != null && rows.length) {
        const y = Math.round(api.yOfPrice(previewLine)) + 0.5;
        if (y > api.plot.t && y < api.plot.b) {
          const ctx = api.ctx;
          ctx.save();
          ctx.strokeStyle = '#f6465d'; ctx.lineWidth = 1.3; ctx.setLineDash([6, 4]);
          ctx.beginPath(); ctx.moveTo(api.plot.l, y); ctx.lineTo(api.plot.r, y); ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '10px Vazirmatn, Tahoma, sans-serif';
          ctx.fillStyle = '#f6465d'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
          ctx.fillText(t('slPreview') + fmtPrice(previewLine, pack.prec) +
            ` (−${fmtMoney(Trade.riskDollars(), 2)}$)`, api.plot.l + 6, y - 3);
          ctx.restore();
        }
      }
      if (state !== ST.RUNNING && state !== ST.DONE) return;
      const ctx = api.ctx;
      const xE = api.xOfIndex(entryIdx);
      const line = (price, color, dash, label, lw = 1.5) => {
        const y = Math.round(api.yOfPrice(price)) + 0.5;
        if (y < api.plot.t || y > api.plot.b) return;
        ctx.save();
        ctx.strokeStyle = color; ctx.lineWidth = lw;
        if (dash) ctx.setLineDash(dash);
        ctx.beginPath(); ctx.moveTo(xE, y); ctx.lineTo(api.plot.r, y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '10px Vazirmatn, Tahoma, sans-serif';
        ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(label, xE + 4, y - 2);
        ctx.restore();
      };
      /* #2 — خط ورود سبزِ توپر برجسته */
      line(entry, '#2ebd85', null, `${dir === 'long' ? '▲ BUY' : '▼ SELL'} ${t('chart.entryW')} ${fmtPrice(entry, pack.prec)}`, 2.2);
      /* #1 — SL با مقدار دلاری ریسک (سبک MAP) */
      line(sl, '#ef5350', [5, 4], `SL (−${fmtMoney(riskD, 2)}$)`);
      if (tp != null) line(tp, '#26a69a', [2, 4], `TP (+${fmtMoney(riskD * rr, 2)}$)`);
    },
  };

  /* کلیک روی چارت در فاز ARMED = محل حد ضرر.
     down مصرف نمی‌شود تا درگِ اسکرول کار کند؛ در up اگر جابه‌جایی کم بود = کلیک. */
  let downPt = null;
  const entryHandler = {
    down(api, p) { downPt = p; return false; },
    up(api, p) {
      const wasDown = downPt; downPt = null;
      if (state !== ST.ARMED || !wasDown) return false;
      /* جابه‌جایی زیاد = درگِ اسکرول بود، نه کلیک */
      if (Math.abs(p.x - wasDown.x) > 5 || Math.abs(p.y - wasDown.y) > 5) return false;
      if (p.y < api.plot.t || p.y > api.plot.b || p.x < api.plot.l || p.x > api.plot.r) return false;
      const price = api.priceAtY(p.y);
      /* جهت از سمتِ حد ضرر می‌آید: SL بالای قیمت → شورت، پایین قیمت → لانگ.
         کلیک = ثبت همان SL و شروع فوری راند (تنها راه ورود در حالت حدس). */
      const dir = dirFromSL(price, rows[cur][4], pipOf());
      if (!dir) { toast(t('ocTooClose')); return true; }
      setChartSL(price);
      pick(dir);
      $('gMsg').textContent += ' — ' + t('ocFromClick');
      return true;
    },
    draw: handler.draw,
  };

  function init() {
    $('gAgain').addEventListener('click', newRound);
    $('gExit').addEventListener('click', () => {
      if (typeof App !== 'undefined' && App.exitGuess) App.exitGuess(); else stop();
    });
    $('gRR').addEventListener('input', render);
    $('gSpeed').addEventListener('change', () => { if (state === ST.RUNNING) startTimer(); });
  }

  return {
    init, start, stop, handler, entryHandler, scroll, setChartSL, cancelChartSL, outcome, dirFromSL,
    get state() { return state; },
  };
})();
