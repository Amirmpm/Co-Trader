/* guardrails.js — صیانت از سرمایه: حد ضرر/هدف روزانه، تیلت، حالت هشدار/سخت‌گیرانه
   قاعدهٔ «no nagging»: بنرها بسته می‌شوند؛ در حالت warn فقط هشدار، در block جلوی ورود جدید */
'use strict';

const Guardrails = (() => {
  let dayStart = null;          /* ارزش حساب در شروع «روزِ تمرین» */
  let lastStatus = null;
  let lossStreak = 0;           /* برای تشخیص تیلت */
  let dismissed = {};           /* کدهایی که کاربر امروز بسته (تا وضعیت عوض نشود برنمی‌گردند) */

  const $ = id => document.getElementById(id);

  /* ---------- هستهٔ محاسباتی (تست‌پذیر، بدون DOM) ---------- */
  function evalState(o) {
    const startEquity = o.startEquity, equity = o.equity;
    const dayPnl = equity - startEquity;
    const lossPctOfBal = startEquity > 0 ? Math.max(0, -dayPnl / startEquity * 100) : 0;
    const gainPct = startEquity > 0 ? Math.max(0, dayPnl / startEquity * 100) : 0;
    const lossPct = o.lossPct, targetPct = o.targetPct, mode = o.mode;
    if (lossPctOfBal >= lossPct)
      return {code: mode === 'block' ? 'HALT' : 'WARN', dayPnl, lossPctOfBal, gainPct};
    if (gainPct >= targetPct)
      return {code: 'TARGET', dayPnl, lossPctOfBal, gainPct};
    if (lossPctOfBal >= lossPct * 0.8)
      return {code: 'SOFT', dayPnl, lossPctOfBal, gainPct};
    return {code: 'OK', dayPnl, lossPctOfBal, gainPct};
  }

  const pct = v => faNum((+v).toFixed(2)) + ((typeof I18n !== 'undefined' && I18n && I18n.lang === 'en') ? '%' : '٪');

  function bannerText(st) {
    if (!st || st.code === 'OK') return '';
    if (st.code === 'TILT') return t('guard.tiltMsg');
    const p = Object.assign({limitPct: Settings.get('guard.dailyLossPct'),
                             targetPct: Settings.get('guard.dailyTargetPct')}, st);
    if (st.code === 'SOFT') return tfmt('guard.soft', {p: pct(p.lossPctOfBal), l: pct(p.limitPct)});
    if (st.code === 'WARN') return tfmt('guard.warnFull', {p: pct(p.lossPctOfBal), l: pct(p.limitPct)});
    if (st.code === 'HALT') return tfmt('guard.halt', {l: pct(p.limitPct)});
    if (st.code === 'TARGET') return tfmt('guard.targetHit', {p: pct(p.gainPct), l: pct(p.targetPct)});
    return '';
  }

  /* ---------- وضعیت فعلی از موتور معامله ---------- */
  function refresh() {
    if (dayStart == null) { renderChip(); return lastStatus; }
    const price = (typeof App !== 'undefined' && App.currentPrice) ? App.currentPrice() : null;
    const eq = (typeof Trade !== 'undefined') ? Trade.equity(price) : Trade.wallet.bal;
    lastStatus = evalState({
      startEquity: dayStart,
      equity: eq,
      mode: Settings.get('guard.mode'),
      lossPct: Settings.get('guard.dailyLossPct'),
      targetPct: Settings.get('guard.dailyTargetPct'),
    });
    render();
    return lastStatus;
  }

  /* آیا ورود جدید مجاز است؟ فقط HALT جلوی ورود را می‌گیرد */
  function canOpen() {
    const st = refresh();
    return !st || st.code !== 'HALT';
  }

  /* ---------- قلاب‌های موتور ---------- */
  function markDayStart() {
    const price = (typeof App !== 'undefined' && App.currentPrice) ? App.currentPrice() : null;
    dayStart = (typeof Trade !== 'undefined') ? Trade.equity(price) : null;
    dismissed = {};
    render();
  }

  function onTradeClosed(rec) {
    if (rec && rec.pnl < 0) lossStreak++; else if (rec) lossStreak = 0;
    dismissed = {};          /* وضعیت عوض شد → بنر (در صورت وجود) دوباره دیده شود */
    refresh();
  }
  function onGuess(win) {
    if (!win) lossStreak++; else lossStreak = 0;
    dismissed = {};
    refresh();
  }

  function dismiss(code) {
    dismissed[code] = true;
    render();
  }

  /* ---------- چیپ نوار بالا: سود/افت روز + بودجهٔ ریسک باقیمانده ---------- */
  function renderChip() {
    const chip = $('guardChip');
    if (!chip) return;
    if (propActive()) { chip.style.display = 'none'; return; }   /* چیپ پراپ جایگزین است */
    const pnlEl = $('guardChipPnl'), budEl = $('guardChipBudget');
    if (!pnlEl || !budEl) return;
    if (dayStart == null) { chip.style.display = 'none'; return; }
    chip.style.display = '';
    const eq = (typeof Trade !== 'undefined') ? Trade.equity(
      (typeof App !== 'undefined' && App.currentPrice) ? App.currentPrice() : null) : Trade.wallet.bal;
    const dayPnl = eq - dayStart;
    const bal = (typeof Trade !== 'undefined') ? Trade.wallet.bal : 0;
    const lossPct = Settings.get('guard.dailyLossPct');
    const budget = Math.max(0, bal * lossPct / 100 + Math.min(0, dayPnl));
    pnlEl.textContent = (dayPnl >= 0 ? '+' : '−') + faNum(Math.abs(dayPnl).toFixed(0)) + '$';
    pnlEl.className = 'num ' + (dayPnl >= 0 ? 'up' : 'down');
    budEl.textContent = t('budget') + ' ' + faNum(Math.round(budget)) + '$';
    chip.dataset.code = lastStatus ? lastStatus.code : 'OK';
  }

  /* ---------- رندر بنر (فقط یک خط بالای چارت؛ مزاحم نیست) ----------
     وقتی چالش پراپ فعال است، بنرهای هم‌پوشانِ صیانت خوابیده می‌شوند تا دوبل هشدار ندهیم */
  function propActive() {
    try { return typeof Prop !== 'undefined' && Prop.active && Prop.active(); }
    catch (e) { return false; }
  }
  function render() {
    renderChip();
    const bar = $('guardbar');
    if (!bar) return;
    if (propActive()) { bar.hidden = true; return; }   /* چالش پراپ خودش هشدار می‌دهد */
    const st = lastStatus;
    let code = st ? st.code : 'OK';
    if (code === 'OK' && Settings.get('guard.tiltOn') && lossStreak >= 2) code = 'TILT';
    if (dismissed[code]) { bar.hidden = true; return; }
    if (code === 'OK') { bar.hidden = true; return; }
    bar.hidden = false;
    bar.dataset.code = code;
    bar.innerHTML = `<span>${bannerText(st) || t('guard.tiltMsg')}</span>` +
      (code === 'HALT' || code === 'WARN'
        ? `<button class="mini" data-gdismiss>${t('guard.keepGoing')}</button>` : '');
    const btn = bar.querySelector('[data-gdismiss]');
    if (btn) btn.onclick = () => dismiss(code);
  }

  function init() {
    markDayStart();
  }

  function _reset() {
    dayStart = null; lastStatus = null; lossStreak = 0; dismissed = {};
  }

  return {
    init, refresh, canOpen, markDayStart, onTradeClosed, onGuess, dismiss, render,
    evalState, bannerText,
    get dayStart() { return dayStart; },
    get lastStatus() { return lastStatus; },
    get lossStreak() { return lossStreak; },
    _reset,
  };
})();
