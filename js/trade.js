/* trade.js — موتور معاملهٔ ریسک‌محور (سبک MAP-Manager)
   سایز پوزیشن = دلارِ ریسک ÷ فاصلهٔ ورود تا حد ضرر
   ریسک هر معامله = درصدی از موجودی (پیش‌فرض ۱٪ از ۸۰۰۰$ = ۸۰$) */
'use strict';

const Trade = (() => {
  const KEY = 'tr-wallet-v2';
  const SETKEY = 'tr-risk-set';
  const FEE = (typeof Costs !== 'undefined' && Costs.COMMISSION_RATE) || 0.0002; // per side

  let settings = {capital: 8000, riskPct: 1};
  let wallet = {bal: 8000, positions: [], history: [], score: 0,
                bestStreak: 0, guessStreak: 0, trades: 0, wins: 0,
                losses: 0, totalR: 0};
  let formSL = null;    // حد ضررِ انتخاب‌شده از چارت برای فرم
  let onDirtyUI = null;

  function save() { try { localStorage.setItem(KEY, JSON.stringify(wallet)); } catch (e) {} }
  function saveSet() { try { localStorage.setItem(SETKEY, JSON.stringify(settings)); } catch (e) {} }

  function load() {
    try {
      const w = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (w && Number.isFinite(w.bal) && w.bal >= 0) {
        wallet=Object.assign(wallet,w,{
          bal:w.bal,
          positions:Array.isArray(w.positions)?w.positions.filter(p=>p && typeof p.id==='string' && Number.isFinite(p.qty) && p.qty>0 && Number.isFinite(p.entry)):[],
          history:Array.isArray(w.history)?w.history.filter(h=>h && Number.isFinite(h.pnl)):[],
        });
        for (const field of ['score','bestStreak','guessStreak','trades','wins','losses','totalR'])
          if (!Number.isFinite(wallet[field])) wallet[field]=0;
      }
    } catch (e) {}
    try {
      const s = JSON.parse(localStorage.getItem(SETKEY) || 'null');
      if (s && Number.isFinite(s.capital) && s.capital > 0)
        settings=Object.assign(settings,s,{capital:s.capital,riskPct:Number.isFinite(s.riskPct)?Math.max(.1,Math.min(10,s.riskPct)):1});
    } catch (e) {}
  }

  /* ---------- محاسبات ---------- */
  function riskDollars() { return Math.max(0, wallet.bal * settings.riskPct / 100); }

  function tfMsOf(tf) { return TF_MS[tf] || 3e5; }

  function quoteToUsdRate(symKey) {
    const meta = (typeof Market !== 'undefined') ? Market.instrument(symKey) : null;
    if (!meta || meta.quote === 'USD' || meta.quote === 'USDT') return 1;
    if (!meta.conversionSymbol) return null;
    if (typeof App !== 'undefined' && App.currentSym() === meta.conversionSymbol) {
      const px = App.currentPrice();
      return px > 0 ? px : null;
    }
    const candle = foreignCandle(meta.conversionSymbol, nowTs());
    return candle && candle[4] > 0 ? candle[4] : null;
  }
  function contractMultiplier(symKey) {
    const meta = (typeof Market !== 'undefined') ? Market.instrument(symKey) : null;
    return meta?.contractSize || 1;
  }
  function unrealized(p, price) {
    if (!(price > 0)) return null;
    const quotePnl = (p.dir === 'long' ? price - p.entry : p.entry - price) * p.qty * contractMultiplier(p.sym);
    const rate = quoteToUsdRate(p.sym);
    return rate > 0 ? quotePnl / rate : null;
  }
  function unrealizedNet(p, price) {
    const raw = unrealized(p, price);
    if (raw == null) return null;
    if (typeof Costs === 'undefined') return raw - p.qty * (p.entry + price) / 2 * FEE * 2;
    const exit = Costs.exitAdjust(p.dir, p.sym, price);
    const rate=quoteToUsdRate(p.sym);
    return rate>0 ? unrealized(p, exit) - Costs.commission(p.qty, p.entry, exit, contractMultiplier(p.sym)) / rate : null;
  }
  function estimateFill(symKey, dir, price, sl, ts) {
    if (typeof Costs === 'undefined') return {fill:price, stopExit:sl, qtyPerRisk:1 / Math.abs(price - sl), slippage:0, spread:0};
    const seed = Costs.seedFor(symKey, ts, dir, price);
    const fill = Costs.entryAdjust(dir, symKey, price, seed);
    const stopExit = Costs.exitAdjust(dir, symKey, sl);
    const distance = Math.abs(fill - stopExit);
    const multiplier = contractMultiplier(symKey);
    const commissionPerUnit = Costs.commission(1, fill, stopExit, multiplier);
    const rate=quoteToUsdRate(symKey);
    return {fill, stopExit, distance, commissionPerUnit, fxRate:rate,
            qtyPerRisk:rate>0 && distance + commissionPerUnit > 0 ? rate / (distance + commissionPerUnit) : 0,
            slippage:Math.abs(fill - price) - Costs.spreadPrice(symKey, price) / 2,
            spread:Costs.spreadPrice(symKey, price) / 2};
  }
  /* قیمتِ لحظه‌ایِ هر پوزیشن: چارت جاری برای نماد جاری، آخرین کلوزِ داده برای بقیه */
  function curSymSafe() {
    return (typeof App !== 'undefined' && App.currentSym) ? App.currentSym() : null;
  }
  function nowTs() {
    const c = (typeof App !== 'undefined' && App.currentCandle) ? App.currentCandle() : null;
    return c ? c[0] : Date.now();
  }
  function posPrice(p) {
    if (p.sym === curSymSafe())
      return (typeof App !== 'undefined' && App.currentPrice) ? App.currentPrice() : null;
    const rows = (typeof DataStore !== 'undefined') && DataStore.cache[p.sym]?.m5;
    if (!rows || !rows.length) return null;
    const i = Agg.findIndex(rows, nowTs());
    return i >= 0 ? rows[i][4] : null;
  }
  function equity(price) {
    return wallet.bal + wallet.positions.reduce((s, p) => {
      const mp = (p.sym === curSymSafe()) ? price : posPrice(p);
      const value = mp != null ? unrealizedNet(p, mp) : null;
      return s + (value != null ? value : 0);
    }, 0);
  }

  /* ---------- باز/بستن ---------- */
  function open(dir, slPrice, rr, pack, price, ts, tf, tpPrice) {
    if (!price || price <= 0) { toast(t('priceNA')); return null; }
    if (!slPrice || slPrice <= 0) { toast(t('setSLpick')); return null; }
    if ((dir === 'long' && slPrice >= price) || (dir === 'short' && slPrice <= price)) {
      toast(t('slWrongSide')); return null;
    }
    /* حد سودِ دستی: باید سمتِ درستِ ورود باشد وگرنه نادیده گرفته می‌شود */
    if (tpPrice && ((dir === 'long' && tpPrice <= price) || (dir === 'short' && tpPrice >= price))) {
      toast(t('tpWrongSide'));
      tpPrice = null;
    }
    const risk = riskDollars();
    if (risk < 1) { toast(t('riskLt1')); return null; }
    if (risk > wallet.bal) { toast(t('riskGtBal')); return null; }
    /* درصد ریسک ثبت‌شده (برای مهارت‌ها/خطاها) */
    const riskPct = wallet.bal > 0 ? risk / wallet.bal * 100 : 0;
    /* فاصلهٔ استاپ بر حسب ATR برای سنجش تایمینگ ورود (مهارت صبر) */
    let atrDist = null;
    try {
      const rows = App.state ? App.state.rows : null;
      const i = App.state ? App.state.cur : -1;
      if (rows && i >= 14 && price > 0) {
        let a = 0;
        for (let k = i - 13; k <= i; k++) a += rows[k][2] - rows[k][3];
        atrDist = Math.abs(price - slPrice) / Math.max(1e-9, a / 14);
      }
    } catch (e) {}
    /* Actual adverse fill includes half-spread and deterministic entry slippage.
       Size includes round-trip commission so the planned stop risk is a net budget. */
    const estimate = estimateFill(pack.key, dir, price, slPrice, ts);
    const fill = estimate.fill;
    const slip = Math.max(0, estimate.slippage || 0);
    const dist = Math.abs(fill - slPrice);
    const qty = dist > 0 ? risk * estimate.qtyPerRisk : 0;
    if (!(qty > 0) || !isFinite(qty)) { toast(t('riskLt1')); return null; }
    /* حد سود: قیمتِ دستی اولویت دارد؛ وگرنه از RR (بر اساس fill واقعی پس از لغزش) */
    const tp = tpPrice != null && tpPrice > 0 ? tpPrice
      : (rr > 0 ? (dir === 'long' ? fill + rr * dist : fill - rr * dist) : null);
    const rrReal = dist > 0 ? Math.abs(tp - fill) / dist : (rr || 0);
    const pos = {
      id: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 99),
      dir, qty, entry: fill, sl: slPrice, slip,
      spread:estimate.spread || 0, stopExit:estimate.stopExit ?? slPrice,
      tp, risk, rr: Math.round(rrReal * 100) / 100 || (rr || 0),
      feeEst: typeof Costs !== 'undefined' ? Costs.commission(qty, fill, estimate.stopExit ?? slPrice, contractMultiplier(pack.key)) / (estimate.fxRate || 1) : qty * fill * contractMultiplier(pack.key) * FEE * 2 / (estimate.fxRate || 1),
      riskPct: Math.round(riskPct * 100) / 100, atrDist: atrDist != null ? Math.round(atrDist * 100) / 100 : null,
      note: '',
      sym: pack.key, symName: pack.info.name || pack.key, tf: tf || '', entryTs: ts, lastSettledTs:ts,
      prec: (typeof SYMBOLS !== 'undefined')
        ? (SYMBOLS.find(s => s.key === pack.key)?.prec ?? pack.prec) : pack.prec,
    };
    wallet.positions.push(pos);
    save(); renderOpen();
    return pos;
  }

  function currentRR() {
    const el = document.getElementById('ordRR');
    return el ? +el.value : 0;
  }

  /* حد سودِ دستی فرم — خالی/صفر = از RR محاسبه می‌شود */
  function currentTP() {
    const el = document.getElementById('tpValue');
    if (!el) return null;
    const v = parseFloat(toEnDigits(el.value));
    return v > 0 ? v : null;
  }

  /* ورود سریع از ابزار چارت: کلیک = محل حد ضرر، ورود = قیمت لحظه‌ای */
  function quickOpen(dir, slPrice, symKey, tf) {
    const pack = DataStore.cache[symKey];
    if (!pack) { toast(t('packNotReady')); return null; }
    const price = App.currentPrice();
    const ts = App.currentCandle() ? App.currentCandle()[0] : Date.now();
    const pos = open(dir, slPrice, currentRR(), pack, price, ts, tf);
    if (pos) {
      toast(`${dir === 'long' ? t('longW') : t('shortW')} ${fmtSize(symKey, pos.qty)} — ${t('riskW')} ${fmtMoney(pos.risk)}$ · ${t('feeW')} ~${fmtMoney(pos.feeEst)}$`);
    }
    return pos;
  }

  function close(posId, price, ts, reason, barsHeld, tfMs, alreadyAdjusted) {
    const i = wallet.positions.findIndex(p => p.id === posId);
    if (i < 0) return;
    const p = wallet.positions[i];
    const rawPrice = price;
    const exit = alreadyAdjusted || typeof Costs === 'undefined' ? price : Costs.exitAdjust(p.dir, p.sym, price);
    const gross = unrealized(p, exit);
    if (gross == null) { toast(t('priceNA')); return; }
    const fxRate=quoteToUsdRate(p.sym);
    if (!(fxRate>0)) { toast(t('priceNA')); return; }
    const fee = (typeof Costs !== 'undefined' ? Costs.commission(p.qty, p.entry, exit, contractMultiplier(p.sym)) : p.qty * contractMultiplier(p.sym) * ((p.entry + exit) / 2) * FEE * 2) / fxRate;
    /* Spread is already in entry/exit fills; only funding is a separate cash cost. */
    const fund = (typeof Costs !== 'undefined') ? Costs.fundingCost(p, exit, barsHeld || 0, tfMs, contractMultiplier(p.sym)) / fxRate : 0;
    const net = gross - fee - fund;
    wallet.bal += net;
    wallet.trades++;
    if (net >= 0) wallet.wins++; else wallet.losses++;
    const r = p.risk ? net / p.risk : 0;
    const rec = {
      id: p.id, sym: p.sym, symName: p.symName || SYMBOLS.find(s => s.key === p.sym)?.name || p.sym, dir: p.dir, qty: p.qty,
      entry: p.entry, exit, rawExit:rawPrice, pnl: net, r, prec: p.prec,
      entryTs:p.entryTs ?? ts ?? Date.now(), ts: ts || Date.now(), reason: reason || 'دستی',
      gross, fee, fund, slip: p.slip || 0, spread:p.spread || 0, bars: barsHeld || 0, tf: p.tf || '',
      riskPct: p.riskPct, atrDist: p.atrDist, tp: p.tp, note: p.note || '',
    };
    wallet.history.unshift(rec);
    wallet.positions.splice(i, 1);
    save(); renderOpen(); renderStats();
    /* قلاب‌های مربی/صیانت/برنامهٔ روزانه — همهٔ بستن‌ها از این نقطه رد می‌شوند */
    if (typeof Guardrails !== 'undefined') Guardrails.onTradeClosed(rec);
    if (typeof Coach !== 'undefined' && typeof Settings !== 'undefined' && Settings.get('coach.enabled'))
      Coach.reviewOnClose(rec);
    if (typeof Academy !== 'undefined') Academy.bump('trades');
    if (typeof Program !== 'undefined') Program.reasonPrompt(rec);
    if (typeof Prop !== 'undefined') Prop.onTradeClosed(rec);
  }

  /* برخورد SL/TP برای یک پوزیشن با یک کندل (هم‌زمانی هر دو → SL اول، محافظه‌کارانه)
     دلیل کلوز همیشه فارسیِ یکتا ذخیره می‌شود (سازگاری تست/بکاپ)؛ نمایش با reasonLabel */
  function hitCheck(p, candle) {
    const [ts, o, h, l] = candle;
    const bars = p.barsHeld || 0, tfMs = TF_MS[p.tf] || 3e5;
    if (p.dir === 'long') {
      // A stop is not guaranteed its trigger price when the market gaps through it.
      if (l <= p.sl) close(p.id, Math.min(o, p.sl), ts, 'حد ضرر', bars, tfMs);
      else if (p.tp && h >= p.tp) close(p.id, Math.max(o, p.tp), ts, 'حد سود', bars, tfMs);
    } else {
      if (h >= p.sl) close(p.id, Math.max(o, p.sl), ts, 'حد ضرر', bars, tfMs);
      else if (p.tp && l <= p.tp) close(p.id, Math.min(o, p.tp), ts, 'حد سود', bars, tfMs);
    }
  }

  /* آخرین کندلِ «کامل» نمادِ دیگر در زمان ts — بدون نگاه به آینده */
  function foreignCandle(sym, ts) {
    const rows = (typeof DataStore !== 'undefined') && DataStore.cache[sym]?.m5;
    if (!rows || !rows.length) return null;
    // Only a candle whose full interval has elapsed at ts is eligible. This
    // prevents using the rest of a same-boundary foreign candle (lookahead).
    const i = Agg.findIndex(rows, ts - 3e5);
    return i >= 0 ? rows[i] : null;
  }

  /* در هر کندل جدید: هر پوزیشن فقط با دادهٔ نمادِ خودش settle می‌شود */
  function tick(candle) {
    if (!candle || !wallet.positions.length) return;
    const curSym = curSymSafe();
    const ts = candle[0];
    for (const p of [...wallet.positions]) {
      /* پرش عقبِ ریپلی (جلسهٔ رندوم): کندلِ قبل از ورود هرگز پوزیشن را settle نمی‌کند */
      if (p.entryTs && ts < p.entryTs) continue;
      const fc = p.sym === curSym ? candle : foreignCandle(p.sym, ts);
      if (!fc || (p.lastSettledTs != null && fc[0] <= p.lastSettledTs)) continue;
      p.lastSettledTs = fc[0];
      p.barsHeld = (p.barsHeld || 0) + 1;
      hitCheck(p, fc);
    }
  }

  /* ---------- نتیجهٔ حالت حدس (روی بالانس هم اثر می‌گذارد) ---------- */
  function applyGuess(win, rMult, riskDollar, streakNow, bestNow) {
    const delta = win ? riskDollar * rMult : -riskDollar;
    wallet.bal += delta;
    wallet.totalR += rMult;
    wallet.score += Math.round(Math.max(0, rMult) * 10) + (win ? 5 : 0);
    wallet.guessStreak = streakNow;
    if (bestNow > wallet.bestStreak) wallet.bestStreak = bestNow;
    save(); renderStats();
  }

  /* ---------- فرم سفارش: منبع حد ضرر، اعتبارسنجی، پیش‌نمایش زنده ---------- */
  let curDir = 'long';   /* جهتی که پیش‌نمایش/اعتبارسنجی فرم برایش حساب می‌شود */

  function getDir() { return curDir; }
  function setDir(d) {
    curDir = (d === 'short') ? 'short' : 'long';
    syncOrderUI();
    return curDir;
  }
  function symMeta() {
    const key = (typeof App !== 'undefined' && App.currentSym) ? App.currentSym() : null;
    return (typeof SYMBOLS !== 'undefined' && key) ? (SYMBOLS.find(s => s.key === key) || null) : null;
  }
  function pipOf() { const m = symMeta(); return (m && m.pip) ? m.pip : 0.0001; }
  function currentPriceSafe() {
    return (typeof App !== 'undefined' && App.currentPrice) ? App.currentPrice() : null;
  }
  function slModeValue() {
    const el = document.getElementById('slMode');
    return (el && el.value) ? el.value : 'price';
  }
  function slRawValue() {
    const el = document.getElementById('slValue');
    if (!el) return NaN;
    const s = (typeof toEnDigits !== 'undefined') ? toEnDigits(el.value) : el.value;
    if (s == null || String(s).trim() === '') return NaN;
    return parseFloat(s);
  }

  /* چرا حد ضرر قابل قبول نیست؟ کد خطا یا null — تابع خالص (تست‌پذیر) */
  function slIssue(dir, price, mode, raw, pip) {
    if (!(price > 0)) return 'price';
    if (!isFinite(raw) || raw === 0) return 'empty';
    if (raw < 0) return 'negative';
    if (mode === 'pct') return raw >= 50 ? 'pctRange' : null;
    if (mode === 'pips') return (raw * (pip || 0.0001) >= price) ? 'tooFar' : null;
    if (dir === 'long' && raw >= price) return 'side';    /* استاپ لانگ باید زیر ورود باشد */
    if (dir === 'short' && raw <= price) return 'side';
    return null;
  }
  /* تبدیل ورودی خام فرم (قیمت/پیپ/درصد) به قیمت حد ضرر — خالص */
  function slRawToPrice(dir, price, mode, raw, pip) {
    const p = pip || 0.0001;
    if (mode === 'pips') return dir === 'long' ? price - raw * p : price + raw * p;
    if (mode === 'pct')  return dir === 'long' ? price - price * raw / 100 : price + price * raw / 100;
    return raw;
  }

  /* برنامهٔ کامل سفارش: منبع، خطا، فاصله، سایز، حد سود — یک منبع حقیقت برای فرم */
  function planOrder(dir, price) {
    const mode = slModeValue();
    const raw = slRawValue();
    const pip = pipOf();
    const manualEmpty = (!isFinite(raw) || raw <= 0);
    let sl = null, err = null, source = 'form';
    if (formSL != null && manualEmpty) {
      /* باگ قبلی: حد ضررِ برداشته‌شده از چارت وقتی فیلد دستی خالی بود نادیده گرفته می‌شد */
      source = 'chart';
      sl = formSL;
      if (dir === 'long' && !(sl < price)) err = 'side';
      else if (dir === 'short' && !(sl > price)) err = 'side';
    } else {
      err = slIssue(dir, price, mode, raw, pip);
      sl = err ? null : slRawToPrice(dir, price, mode, raw, pip);
    }
    const risk = riskDollars();
    const symKey = (typeof App !== 'undefined' && App.currentSym) ? App.currentSym() : null;
    const ts = nowTs();
    const estimate = sl != null && price > 0 ? estimateFill(symKey, dir, price, sl, ts) : null;
    const entry = estimate ? estimate.fill : price;
    const dist = (sl != null && entry > 0) ? Math.abs(entry - sl) : null;
    const qty = estimate && dist > 0 ? risk * estimate.qtyPerRisk : null;
    const rr = currentRR();
    const tpManual = currentTP();
    const tp = (tpManual != null && tpManual > 0) ? tpManual
      : ((sl != null && rr > 0 && dist) ? (dir === 'long' ? entry + rr * dist : entry - rr * dist) : null);
    return {dir, mode, raw, source, sl, err, entry, rawEntry:price, risk, dist, qty, tp, rr, pip,
            pips: (dist != null && pip) ? dist / pip : null,
            fee: (qty != null) ? (typeof Costs !== 'undefined'
              ? Costs.commission(qty, entry, estimate.stopExit ?? sl, contractMultiplier(symKey)) / (estimate.fxRate || 1) : qty * entry * contractMultiplier(symKey) * FEE * 2 / (estimate.fxRate || 1)) : null};
  }

  function slErrText(code) {
    if (code === 'empty')    return t('slErrEmpty');
    if (code === 'negative') return t('slErrNegative');
    if (code === 'pctRange') return t('slErrPctRange');
    if (code === 'tooFar')   return t('slErrTooFar');
    if (code === 'side')     return t('slErrSide');
    if (code === 'price')    return t('priceNA');
    return '';
  }

  function setFormSL(price) {
    formSL = price;                        // ← null یعنی پاک‌کردن؛ نه قیمت null!
    if (price == null) {
      const inp = document.getElementById('slValue');
      if (inp) inp.value = '';
      syncOrderUI();
      if (typeof Chart !== 'undefined' && Chart.dirty) Chart.dirty();
      return;
    }
    const inp = document.getElementById('slValue');
    const mode = document.getElementById('slMode');
    if (inp && mode) { mode.value = 'price'; inp.value = String(+price.toFixed(precDigits(price))); }
    syncOrderUI();
    if (typeof Chart !== 'undefined' && Chart.dirty) Chart.dirty();
  }
  /* پاک‌کردن منبع «چارت» بدون دست‌زدن به مقدار تایپ‌شدهٔ کاربر */
  function clearFormSL() {
    formSL = null;
    syncOrderUI();
    if (typeof Chart !== 'undefined' && Chart.dirty) Chart.dirty();
  }
  function precDigits(v) {
    return v >= 1000 ? 1 : v >= 10 ? 2 : v >= 1 ? 4 : v >= 0.01 ? 5 : 7;
  }
  function getFormSL() { return formSL; }

  /* SL نهایی فرم بر اساس مود (قیمت/پیپ/درصد) و قیمت لحظهای.
     اگر فیلد دستی خالی باشد، حد ضررِ برداشته‌شده از چارت (formSL) معتبر است. */
  function resolveFormSL(dir, price) {
    const modeEl = document.getElementById('slMode');
    const valEl = document.getElementById('slValue');
    if (!modeEl || !valEl) return formSL;
    const mode = modeEl.value || 'price';
    const v = parseFloat((typeof toEnDigits !== 'undefined' ? toEnDigits(valEl.value) : valEl.value));
    if (formSL != null && (!isFinite(v) || v <= 0)) return formSL;
    if (mode === 'price') return v > 0 ? v : null;
    if (mode === 'pips' && v > 0) return slRawToPrice(dir, price, 'pips', v, pipOf());
    if (mode === 'pct' && v > 0 && v < 50) return slRawToPrice(dir, price, 'pct', v, pipOf());
    return null;
  }

  /* همگام‌سازی UI فرم سفارش: حالت فعال، واحد ورودی، چیپ منبع چارت */
  function syncOrderUI() {
    const mode = slModeValue();
    document.querySelectorAll('#slMode button[data-mode]').forEach(b =>
      b.classList.toggle('on', b.dataset.mode === mode));
    document.querySelectorAll('#dirSeg button[data-dir]').forEach(b =>
      b.classList.toggle('on', b.dataset.dir === curDir));
    const unit = document.getElementById('slUnit');
    if (unit) unit.textContent = (mode === 'pips') ? t('slModePips') : (mode === 'pct') ? t('slModePct') : '$';
    const inp = document.getElementById('slValue');
    if (inp) inp.placeholder = (mode === 'pips') ? t('slPhPips') : (mode === 'pct') ? t('slPhPct') : t('slPhPrice');
    const chip = document.getElementById('slSrcChip');
    if (chip) chip.hidden = (formSL == null);
    const chipText = document.getElementById('slSrcText');
    if (chipText && formSL != null)
      chipText.textContent = `${t('slFromChart')} ${fmtPrice(formSL, precDigits(formSL))}`;
    updateFormPreview();
  }

  function setText(id, txt) { const el = document.getElementById(id); if (el) el.textContent = txt; }

  /* راهنمای واحدِ حالت فعال — کاربر باید بداند چه عددی وارد کند */
  function modeHint(mode, price) {
    const tf = (typeof tfmt === 'function') ? tfmt : (k => t(k));
    if (mode === 'pips') return tf('slHintPips', {p: faNum(200)});
    if (mode === 'pct')  return t('slHintPct');
    return tf('slHintPrice', {p: fmtPrice(price, precDigits(price))});
  }

  /* پیش‌نمایش زندهٔ سفارش + خطای درون‌خطی (جای توستِ گمراه‌کنندهٔ قبلی) */
  function updateFormPreview() {
    const capEl = document.getElementById('capLbl');
    const amtEl = document.getElementById('riskAmt');
    if (capEl) capEl.textContent = fmtMoney(settings.capital) + '$';
    if (amtEl) amtEl.textContent = fmtMoney(riskDollars(), 2) + '$';
    const price = currentPriceSafe();
    const symKey = (typeof App !== 'undefined' && App.currentSym) ? App.currentSym() : null;
    const hint = document.getElementById('slHint');
    if (!price || !symKey) { if (hint) hint.textContent = ''; return; }
    const p = planOrder(curDir, price);
    if (hint) hint.textContent = modeHint(p.mode, price);
    const errEl = document.getElementById('slErr');
    const msg = p.err ? slErrText(p.err) : '';
    if (errEl) { errEl.hidden = !msg; errEl.textContent = msg; }
    const inp = document.getElementById('slValue');
    if (inp && inp.classList) inp.classList.toggle('bad', !!p.err);
    setText('calcEntry', fmtPrice(price, precDigits(price)));
    setText('calcSL', p.sl != null ? fmtPrice(p.sl, precDigits(p.sl)) : '—');
    setText('calcDist', p.dist != null
      ? `${fmtPrice(p.dist, precDigits(p.dist))}${p.pips != null ? ` (${faNum(p.pips.toFixed(1))} ${t('pipsW')})` : ''}`
      : '—');
    setText('calcSize', (p.qty != null && symKey) ? fmtSize(symKey, p.qty) : '—');
    /* خلاصهٔ فشرده در آکاردئون «سرمایه و ریسک» (همان جای قبلی) */
    setText('sizePreview', (p.qty != null && symKey)
      ? `${t('sizeW')}: ${fmtSize(symKey, p.qty)} · ${t('feeW')} ~${fmtMoney(p.fee, 2)}$`
      : '');
    setText('calcRisk', fmtMoney(p.risk, 2) + '$');
    setText('calcTP', p.tp != null
      ? `${fmtPrice(p.tp, precDigits(p.tp))}${(p.dist && p.rr > 0) ? ` (${faNum(p.rr)}R)` : ''}` : '—');
  }

  /* پیش‌نمایش خطوط ورود/SL/TP روی چارت — حالا در همهٔ حالت‌ها (قیمت/پیپ/درصد) رسم می‌شود */
  function formPreviewLines() {
    const price = currentPriceSafe();
    if (!price) return null;
    const p = planOrder(curDir, price);
    if (p.err || p.sl == null) return null;
    return {entry: price, sl: p.sl, tp: p.tp, risk: p.risk, dir: curDir, dist: p.dist};
  }

  function setSettings(part) {
    part=part || {};
    if (Number.isFinite(+part.capital) && +part.capital>0) settings.capital=+part.capital;
    if (Number.isFinite(+part.riskPct) && +part.riskPct>0) settings.riskPct=Math.max(.1,Math.min(10,+part.riskPct));
    saveSet(); updateFormPreview();
  }
  function getSettings() { return settings; }

  /* تنظیم دستی موجودی (از تنظیمات) — پوزیشن‌ها و تاریخچه دست‌نخورده می‌مانند */
  function setBalance(v) {
    const n = +v;
    if (!isFinite(n) || n < 0) return false;
    wallet.bal = Math.round(n * 100) / 100;
    save(); renderStats(); updateFormPreview();
    if (onDirtyUI) onDirtyUI();
    return true;
  }

  /* پیش‌فرض‌های فرم معامله از تنظیمات (RR / حد ضرر پیپی / حد سود بر حسب R) */
  function applyFormDefaults() {
    if (typeof Settings === 'undefined') return;
    const rrEl = document.getElementById('ordRR');
    const dRR = +Settings.get('trade.defaultRR');
    if (rrEl && dRR > 0) rrEl.value = dRR;
    const slPips = +Settings.get('trade.defaultSLPips');
    if (slPips > 0) {
      const mode = document.getElementById('slMode');
      const val = document.getElementById('slValue');
      if (mode && val) { mode.value = 'pips'; val.value = String(slPips); }
    }
  }

  /* ---------- رندر ---------- */
  /* نام نمایشی نماد (ذخیره فارسی می‌ماند؛ نمایش حسب زبان) */
  function dispSymName(rec) {
    if (typeof I18n !== 'undefined' && I18n.lang === 'en' && typeof SYMBOLS !== 'undefined') {
      const meta = SYMBOLS.find(s => s.key === (rec && rec.sym) || s.name === (rec && rec.symName));
      if (meta) return I18n.symName(meta.key, rec.symName || meta.name);
    }
    return (rec && rec.symName) || '';
  }
  function fmtSize(symKey, qty) {
    const meta = (typeof SYMBOLS !== 'undefined') ? SYMBOLS.find(s => s.key === symKey) : null;
    const lot = meta?.lot || 1;
    if (lot > 1) return faNum((qty / lot).toFixed(2)) + ' ' + t('lotW');
    if (qty >= 1000) return fmtCompact(qty);
    return faNum(qty.toFixed(qty >= 100 ? 1 : 3));
  }

  function renderOpen() {
    const list = document.getElementById('posList');
    if (!list) return;
    list.innerHTML = '';
    document.getElementById('openCount').textContent =
      wallet.positions.length ? faNum(wallet.positions.length) : '';
    const price = App.currentPrice();
    for (const p of wallet.positions) {
      const mp = posPrice(p);
      const u = mp != null ? unrealizedNet(p, mp) : null;
      const rNow = p.risk && u != null ? u / p.risk : 0;
      const cls = p.dir === 'long' ? 'up' : 'down';
      const el = document.createElement('div');
      el.className = 'poscard';
      el.innerHTML = `
        <div class="posrow">
          <b class="${cls}">${p.dir === 'long' ? t('longW') : t('shortW')}</b>
          <span>${dispSymName(p) || SYMBOLS.find(s => s.key === p.sym)?.name || p.sym} · ${fmtSize(p.sym, p.qty)}</span>
          <span class="num ${u == null ? 'dim' : u >= 0 ? 'up' : 'down'}">${u == null ? t('priceNA') : `${fmtMoney(u, 2)}$ (${fmtPct(p.risk ? u / p.risk * 100 : 0)}R)`}</span>
        </div>
        <div class="posrow sub">
          <span>${t('entryW')} ${fmtPrice(p.entry, p.prec)}</span>
          <span class="dn">SL ${fmtPrice(p.sl, p.prec)}</span>
          ${p.tp ? `<span class="up">TP ${fmtPrice(p.tp, p.prec)}</span>` : ''}
          <span class="dim">${t('riskW')} ${fmtMoney(p.risk)}$</span>
          ${p.feeEst ? `<span class="dim">${t('feeW')} ~${fmtMoney(p.feeEst, 2)}$</span>` : ''}
          <button class="mini danger" data-close="${p.id}">${t('close')}</button>
        </div>`;
      list.appendChild(el);
    }
    list.querySelectorAll('[data-close]').forEach(b =>
      b.addEventListener('click', () => {
        const p = wallet.positions.find(x => x.id === b.dataset.close);
        const mp = p ? posPrice(p) : null;
        close(b.dataset.close, mp ?? App.currentPrice(), null, 'دستی', p.barsHeld || 0, tfMsOf(p.tf));
        updateWalletBox(App.currentPrice());
      }));
    if (onDirtyUI) onDirtyUI();
  }

  function renderStats() {
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    set('stTrades', faNum(wallet.trades));
    set('stWins', faNum(wallet.wins));
    set('stLoss', faNum(wallet.losses));
    const pnl = wallet.history.reduce((s, h) => s + h.pnl, 0);
    const pnlEl = document.getElementById('stPnl');
    if (pnlEl) { pnlEl.textContent = fmtMoney(pnl, 2) + '$'; pnlEl.className = 'num ' + (pnl >= 0 ? 'up' : 'down'); }
    set('stR', (wallet.totalR >= 0 ? '+' : '−') + faNum(Math.abs(wallet.totalR).toFixed(1)) + 'R');
    set('stScore', faNum(wallet.score));
    set('stStreak', faNum(wallet.bestStreak));
    const capInp = document.getElementById('setCapital');
    if (capInp && document.activeElement !== capInp) capInp.value = settings.capital;
    if (onDirtyUI) onDirtyUI();
  }

  function updateWalletBox(eqVal) {
    const bal = document.getElementById('walletBal');
    const eq = document.getElementById('walletEquity');
    if (bal) bal.textContent = fmtMoney(wallet.bal, 2) + '$';
    if (eq) {
      const diff = (eqVal ?? wallet.bal) - settings.capital;
      eq.textContent = eqVal != null ? '(' + fmtMoney(eqVal, 2) + '$)' : '';
      eq.className = 'num sub ' + (diff >= 0 ? 'up' : 'down');
    }
  }

  /* ---------- خطوط پوزیشن روی چارت (#2) ---------- */
  function drawLine(api, fromTs, price, color, dash, label, lw = 1.4) {
    const ctx = api.ctx;
    const rows = api.rows();
    const i0 = Agg.findIndex(rows, fromTs);
    if (i0 < 0) return;
    const x0 = api.xOfIndex(i0);
    const y = Math.round(api.yOfPrice(price)) + 0.5;
    if (y < api.plot.t - 2 || y > api.plot.b + 2) return;
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = lw;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(api.plot.r, y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '10px Vazirmatn, Tahoma, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillStyle = color;
    ctx.fillText(label, x0 + 4, y - 2);
    ctx.restore();
  }

  const handler = {
    draw(api) {
      const rows = api.rows();
      if (!rows.length) return;
      /* پیش‌نمایش کامل فرم (ورود + SL قرمز + TP) قبل از بازکردن معامله */
      const pv = formPreviewLines();
      if (pv) {
        const arrow = (pv.dir === 'short') ? '▼' : '▲';
        drawLine(api, rows[0][0], pv.entry, 'rgba(46,189,133,.55)', [6, 4],
                 `${arrow} ${t('chart.entryW')} ${fmtPrice(pv.entry, precDigits(pv.entry))}`);
        drawLine(api, rows[0][0], pv.sl, 'rgba(239,83,80,.8)', [4, 4],
                 `SL ${fmtPrice(pv.sl, precDigits(pv.sl))} (−${fmtMoney(pv.risk, 2)}$)`);
        if (pv.tp != null)
          drawLine(api, rows[0][0], pv.tp, 'rgba(38,166,154,.55)', [2, 4],
                   `TP ${fmtPrice(pv.tp, precDigits(pv.tp))} (+${fmtMoney(pv.risk * currentRR(), 2)}$)`);
      }
      const curSym = App.currentSym();
      for (const p of wallet.positions) {
        if (p.sym !== curSym) continue;
        /* #2 — خط ورودِ سبزِ توپر برجسته */
        drawLine(api, p.entryTs, p.entry, '#2ebd85', null,
                 `${p.dir === 'long' ? '▲' : '▼'} ${t('entryW')} ${fmtPrice(p.entry, p.prec)}`, 2.2);
        /* #1 — خط SL با مقدار دلاریِ ریسک (سبک MAP) */
        drawLine(api, p.entryTs, p.sl, '#ef5350', [5, 4],
                 `SL ${fmtPrice(p.sl, p.prec)} (−${fmtMoney(p.risk, 2)}$)`, 1.6);
        if (p.tp != null)
          drawLine(api, p.entryTs, p.tp, '#26a69a', [2, 4],
                   `TP ${fmtPrice(p.tp, p.prec)} (+${fmtMoney(Math.abs(p.tp - p.entry) * p.qty, 2)}$)`, 1.4);
      }
    },
  };

  function resetAll() {
    wallet = {bal: settings.capital, positions: [], history: [], score: 0,
              bestStreak: 0, guessStreak: 0, trades: 0, wins: 0, losses: 0,
              totalR: 0};
    save(); renderOpen(); renderStats();
  }

  /* تزریق وضعیت (برای بازیابی پشتیبان) — اعتبارسنجی حداقلی */
  function restore(obj) {
    if (!obj || !Number.isFinite(obj.bal) || obj.bal<0) return false;
    wallet = Object.assign({bal: 8000, positions: [], history: [], score: 0,
      bestStreak: 0, guessStreak: 0, trades: 0, wins: 0, losses: 0, totalR: 0}, obj,
      {positions:Array.isArray(obj.positions)?obj.positions:[],history:Array.isArray(obj.history)?obj.history:[]});
    save(); renderOpen(); renderStats();
    return true;
  }

  function init(dirtyUI) {
    onDirtyUI = dirtyUI;
    load(); renderOpen(); renderStats(); syncOrderUI();
  }

  /* جمع R حالت حدس برای مهارت الگوشناسی (wallet.totalR شامل حدس‌هاست) */
  function guessStats() {
    return {r: wallet.totalR, bestStreak: wallet.bestStreak};
  }

  return {
    init, open, quickOpen, close, tick, resetAll, restore,
    unrealized, equity, riskDollars, currentRR, currentTP, tfMsOf, guessStats,
    setBalance, applyFormDefaults,
    applyGuess, setFormSL, clearFormSL, getFormSL, resolveFormSL, updateFormPreview, formPreviewLines,
    setDir, getDir, planOrder, slIssue, slRawToPrice, slErrText, syncOrderUI,
    setSettings, getSettings,
    handler, updateWalletBox, renderOpen, renderStats, fmtSize,
    get wallet() { return wallet; },
    get settings() { return settings; },
  };
})();
