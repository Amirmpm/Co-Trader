/* app.js — هماهنگ‌کنندهٔ کل اپ: ریپلی، UI، حالت‌ها */
'use strict';

const App = (() => {
  const BT_CFG_KEY = 'tr-bt-lastcfg';     /* آخرین تنظیمات کارت بک‌تست */
  const REPLAY_KEY = 'tr-replay-state';   /* موقعیت ریپلی برای بازیابی بعد از رفرش */

  const S = {
    pack: null,
    tf: '5m',
    rows: [],
    sessionStart: 0,
    cur: 0,
    playing: false,
    timer: null,
    mode: 'trade',
    loaded: false,
    btEnd: null,          /* انتهای بازهٔ بک‌تست (اندیس کندل) — null = آزاد */
    btCfg: null,          /* پیکربندی ران جاری (برای «ادامه» و نمایش) */
    lastFooter: 0,        /* throttle برای به‌روزرسانی چیپ سشن */
  };

  /* ---------- بارگذاری نماد/تایم‌فریم ---------- */
  async function loadSymbol(key, keepSession) {
    showMsg(t('loadData'));
    try {
      const pack = await DataStore.load(key);
      S.pack = pack;
      /* سلکتور دارایی باید همان چیزی را نشان بدهد که چارت لود می‌کند (مثلاً نماد شروع،
         یا نمادِ بارگیری‌شده بعد از غیرفعال‌شدن نمادِ قبلی) */
      const sel = document.getElementById('symbolSel');
      if (sel && sel.querySelector(`option[value="${key}"]`)) sel.value = key;
      await setTF(S.tf, keepSession);
      hideMsg();
    } catch (e) {
      hideMsg();
      showMsg(t('loadErr') + ' ' + e.message, true);
    }
  }

  async function setTF(tf, keepSession) {
    S.tf = tf;
    showMsg(t('aggregate'));
    S.rows = await Agg.get(S.pack, tf);
    hideMsg();
    Tools.setSymTf(S.pack.key, tf);
    if (!keepSession) startRandomSession();
    else { S.cur = Math.min(S.cur, S.rows.length - 1); pushChart(); }
  }

  function showMsg(text, isErr) {
    const m = document.getElementById('chartMsg');
    document.getElementById('chartMsgText').textContent = text;
    m.hidden = false;
    m.classList.toggle('err', !!isErr);
  }
  function hideMsg() { document.getElementById('chartMsg').hidden = true; }

  /* ---------- جلسهٔ ریپلی ---------- */
  function sessionBounds() {
    const n = S.rows.length;
    return [200, Math.max(210, n - 5)];
  }

  function markDayStart() {
    if (typeof Guardrails !== 'undefined') Guardrails.markDayStart();
    if (typeof Prop !== 'undefined') Prop.markDayStart();
  }

  function startRandomSession() {
    const [lo, hi] = sessionBounds();
    S.cur = lo + Math.floor(Math.random() * (hi - lo));
    S.sessionStart = S.cur;
    S.btEnd = null;              /* جلسهٔ رندوم = بدون پنجرهٔ بک‌تست */
    S.playing = false;
    stopTimer();
    markDayStart();
    pushChart(true);
    toast(`${t('newSession')} — ${faDateTime(S.rows[S.cur][0])}`);
  }

  /* جلسهٔ سناریو: شروع از تاریخ مشخص؛ در دسترس برای reveal پایان جلسه */
  let activeScenario = null;
  function startScenarioSession(sc, rows, idx) {
    S.tf = sc.tf || S.tf;
    S.rows = rows;
    S.pack = DataStore.cache[sc.sym] || S.pack;
    S.cur = Math.min(idx, rows.length - 1);
    S.sessionStart = S.cur;
    S.btEnd = null;
    S.playing = false;
    stopTimer();
    Tools.setSymTf(sc.sym, S.tf);
    activeScenario = sc;
    markDayStart();
    pushChart(true);
    toast(`${t('scToast')} ${sc.title} ${t('scToast2')}`);
  }

  function maybeRevealScenario() {
    if (!activeScenario) return;
    const sc = activeScenario;
    activeScenario = null;
    if (typeof Scenarios !== 'undefined') Scenarios.reveal(sc);
  }

  function jumpToJalali(input) {
    const ms = parseJalaliInput(input);
    if (!ms) { toast(t('badDate')); return; }
    const idx = Agg.findIndex(S.rows, ms);
    const [lo] = sessionBounds();
    if (idx < lo) { toast(t('noEnoughData')); return; }
    S.cur = Math.min(idx, sessionBounds()[1]);
    S.sessionStart = S.cur;
    S.btEnd = null;
    stopTimer(); S.playing = false;
    if (typeof Guardrails !== 'undefined') Guardrails.markDayStart();
    pushChart(true);
    toast(`${t('jumped')} ${faDateTime(S.rows[S.cur][0])}`);
  }

  function step(n = 1) {
    S.cur = Math.min(S.rows.length - 1, S.cur + n);
    pushChart();
    /* بک‌تست با «طول بازه»: با رسیدن به انتهای پنجره، ریپلی خودکار می‌ایستد و
       فرم ثبت سشن باز می‌شود (پایانِ راحت) */
    if (S.btEnd != null && S.cur >= S.btEnd) {
      S.btEnd = null;
      setPlaying(false);
      toast(t('btsWindowEnd'), 4200);
      if (typeof BacktestSessions !== 'undefined') {
        BacktestSessions.render();
        if (BacktestSessions.active && Settings.get('backtest.autoFinish'))
          BacktestSessions.openFinishForm();
      }
      return;
    }
    if (S.cur >= S.rows.length - 1) {
      setPlaying(false);
      maybeRevealScenario();
      toast(t('todayReached'));
      return;
    }
    /* بازهٔ آزاد: یادآوری نرم (بدون مزاحمت) که وقت بستن ران است */
    if (S.btEnd == null && typeof BacktestSessions !== 'undefined' && BacktestSessions.active &&
        Settings.get('backtest.softReminder')) {
      const stepped = S.cur - S.sessionStart;
      if (stepped > 0 && stepped % 250 === 0) {
        const n2 = (BacktestSessions.liveStats() || {}).tradeCount || 0;
        toast(tfmt('btSoftReminder', {n: faNum(stepped), k: faNum(n2)}), 3000);
      }
    }
  }

  function setPlaying(on) {
    if (on && S.cur >= S.rows.length - 1) return;
    S.playing = on;
    document.getElementById('rpPlay').textContent = on ? '⏸' : '▶';
    if (on) startTimer(); else stopTimer();
  }

  function startTimer() {
    stopTimer();
    const iv = +document.getElementById('rpSpeed').value;
    S.timer = setInterval(() => {
      if (S.cur >= S.rows.length - 1) { setPlaying(false); return; }
      step(1);
    }, iv);
  }
  function stopTimer() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }

  /* ---------- بروزرسانی چارت و UI ---------- */
  function pushChart(resetView) {
    Chart.setData(S.rows, S.cur, {
      prec: S.pack.prec,
      tfMs: TF_MS[S.tf],
      name: S.pack.info.name,
      icon: S.pack.info.icon || '',
      tfFa: (typeof I18n !== 'undefined' && I18n.lang === 'en') ? (TF_EN[S.tf] || S.tf) : (TF_FA[S.tf] || S.tf),
    });
    if (resetView) Chart.resetView();
    updateQuote();
    updateProgress();
    if (S.mode === 'trade') Trade.tick(S.rows[S.cur]);
    updateWallet();
    updateClock();
    Trade.updateFormPreview();
    if (typeof Prop !== 'undefined') Prop.renderChip();
    syncChartActions();
    saveReplayState();
    refreshSessionUI();
    syncBtToggle();
  }

  /* چیپ سشن و آمار زندهٔ پنل با فاصلهٔ زمانی به‌روز می‌شود (سبک، حتی در سرعت ۵۰×) */
  function refreshSessionUI() {
    if (typeof BacktestSessions === 'undefined') return;
    const now = Date.now();
    if (now - S.lastFooter < 400) return;
    S.lastFooter = now;
    try {
      BacktestSessions.renderFooter();
      BacktestSessions.renderLive();
    } catch (e) {}
  }

  /* ---------- ذخیره/بازیابی موقعیت ریپلی (بقا بعد از رفرش) ---------- */
  function saveReplayState(force) {
    if (!S.pack || !S.rows.length) return;
    const now = Date.now();
    if (!force && now - (saveReplayState._t || 0) < 1200) return;
    saveReplayState._t = now;
    try {
      const si = Math.max(0, Math.min(S.sessionStart, S.rows.length - 1));
      localStorage.setItem(REPLAY_KEY, JSON.stringify({
        sym: S.pack.key, tf: S.tf, ts: S.rows[S.cur][0], startTs: S.rows[si][0],
        btEnd: S.btEnd, mode: S.mode, at: now,
      }));
    } catch (e) {}
  }
  function readReplayState() {
    try {
      const s = JSON.parse(localStorage.getItem(REPLAY_KEY) || 'null');
      return (s && s.sym && isFinite(+s.ts)) ? s : null;
    } catch (e) { return null; }
  }

  /* دکمه‌های شناور چارت: فقط در حالت معامله و وقتی داده لود شده */
  function syncChartActions() {
    const ca = document.getElementById('chartActions');
    if (!ca) return;
    ca.hidden = (S.mode !== 'trade') || !S.pack || !S.rows.length;
  }

  function currentPrice() {
    return S.rows.length && S.cur >= 0 ? S.rows[S.cur][4] : null;
  }
  function currentCandle() {
    return S.rows.length && S.cur >= 0 ? S.rows[S.cur] : null;
  }
  function currentSym() { return S.pack ? S.pack.key : null; }

  function updateQuote() {
    const c = currentCandle();
    if (!c) return;
    const prev = S.rows[S.cur - 1] || c;
    const pct = (c[4] - prev[4]) / prev[4] * 100;
    const el = document.getElementById('bigPrice');
    el.textContent = fmtPrice(c[4], S.pack.prec);
    const ch = document.getElementById('bigChange');
    ch.textContent = fmtPct(pct);
    ch.className = 'num ' + (pct >= 0 ? 'up' : 'down');
    const ca = document.getElementById('chartActions');
    if (ca) {
      const px = fmtPrice(c[4], S.pack.prec);
      const by = document.getElementById('chartBuyPrice');
      const sl = document.getElementById('chartSellPrice');
      if (by) by.textContent = px;
      if (sl) sl.textContent = px;
    }
  }

  function updateProgress() {
    const [lo, hi] = sessionBounds();
    let p, txt;
    if (S.btEnd != null) {
      /* داخل یک بک‌تست با طول مشخص: پیشرفت نسبت به همان بازه */
      const from = (S.sessionStart != null) ? S.sessionStart : S.cur;
      const total = Math.max(1, S.btEnd - from);
      p = Math.min(1, Math.max(0, (S.cur - from) / total));
      txt = `${faNum(S.cur - from + 1)} / ${faNum(total + 1)}`;
    } else {
      p = Math.min(1, Math.max(0, (S.cur - lo) / (hi - lo)));
      txt = `${faNum(S.cur - lo + 1)} / ${faNum(hi - lo + 1)}`;
    }
    document.getElementById('progFill').style.width = (p * 100) + '%';
    document.getElementById('progText').textContent = txt;
    const badge = document.getElementById('rpSession');
    if (badge) {
      badge.hidden = S.btEnd == null;
      if (S.btEnd != null) badge.textContent = t('btsBadge');
    }
  }

  function updateWallet() {
    const px = currentPrice();
    Trade.updateWalletBox(px != null ? Trade.equity(px) : null);
  }

  function updateClock() {
    const c = currentCandle();
    if (c) document.getElementById('clockJalali').textContent = faDateTime(c[0]);
  }

  /* ---------- حالت‌ها ---------- */
  function setMode(m) {
    if (m === 'guess' && S.mode === 'guess') return;   /* کلیک مجدد روی تبِ فعال، راندِ در جریان را دور نمی‌ریزد */
    const wasGuess = S.mode === 'guess';
    S.mode = m;
    document.getElementById('modeTrade').classList.toggle('on', m === 'trade');
    document.getElementById('modeGuess').classList.toggle('on', m === 'guess');
    document.querySelector('[data-tab="trade"]').style.display = m === 'trade' ? '' : 'none';
    document.body.classList.toggle('guessmode', m === 'guess');
    const ca = document.getElementById('chartActions');
    if (ca) ca.hidden = (m !== 'trade');
    if (m === 'guess') {
      setPlaying(false);
      Guess.start();
    } else {
      Guess.stop();
      if (wasGuess) {
        /* باگ: بعد از خروج از حدس، چارت واقعی نماد بازیابی نمی‌شد */
        Chart.setAnon(false);
        pushChart(true);
        toast(t('backToTrade'));
      } else {
        toast(t('tradeModeHint'));
      }
    }
  }

  function exitGuess() { if (S.mode === 'guess') setMode('trade'); }

  /* ---------- آزمایشگاه بک‌تست (P1): شروع/ادامهٔ سشن روی پنجرهٔ مشخص ---------- */
  function setTab(name) {
    const btn = document.querySelector(`.sidetabs button[data-tab="${name}"]`);
    if (btn) btn.click();
  }

  /* ---------- دکمهٔ اصلی بک‌تست نوار بالا (شروع/پایان) ---------- */
  function openStartPop() {
    const p = document.getElementById('btStartPop');
    if (!p) return;
    /* سشن فعال → همان دکمه فرم «پایان و ثبت» را باز می‌کند */
    if (typeof BacktestSessions !== 'undefined' && BacktestSessions.active) {
      BacktestSessions.openFinishForm();
      return;
    }
    syncBacktestCard();
    p.hidden = false;
  }
  function closeStartPop() {
    const p = document.getElementById('btStartPop');
    if (p) p.hidden = true;
  }
  function toggleBacktest() {
    if (typeof BacktestSessions !== 'undefined' && BacktestSessions.active)
      BacktestSessions.openFinishForm();
    else openStartPop();
  }
  /* ظاهر دکمه: شروع (طلایی) ↔ پایان سشن (قرمز) */
  function syncBtToggle() {
    const b = document.getElementById('btnBtToggle');
    if (!b) return;
    const on = typeof BacktestSessions !== 'undefined' && !!BacktestSessions.active;
    b.classList.toggle('on', on);
    b.innerHTML = on ? '⏹ ' + t('btFinishShort') : '▶ ' + t('btsStart');
  }

  /* گزینه‌های «نماد» کارت بک‌تست، هم‌ترتیب با سلکتور اصلی */
  function fillBacktestSyms() {
    const sel = document.getElementById('btsSym');
    if (!sel || !DataStore.manifest) return;
    const rows = (DataStore.manifest.symbols || []).slice()
      .sort(symListSort)
      .filter(s => Settings.symbolEnabled(s.short));
    sel.innerHTML = rows.map(s => {
      const meta = SYMBOLS.find(x => x.key === s.short) || {};
      const nm = (typeof I18n !== 'undefined' && I18n.symName)
        ? I18n.symName(s.short, meta.name || s.sym) : (meta.name || s.sym);
      return `<option value="${s.short}">${meta.icon ? meta.icon + ' ' : ''}${nm}</option>`;
    }).join('');
  }

  /* کارت را با وضعیت جاری چارت/تنظیمات هم‌گام کن */
  function syncBacktestCard() {
    const symSel = document.getElementById('btsSym');
    if (symSel && S.pack && symSel.querySelector(`option[value="${S.pack.key}"]`)) symSel.value = S.pack.key;
    const tfSel = document.getElementById('btsTF');
    if (tfSel && TF_MS[S.tf]) tfSel.value = S.tf;
    const bal = document.getElementById('btsBal');
    if (bal) bal.value = Trade.getSettings().capital;
    const rk = document.getElementById('btsRisk');
    if (rk) rk.value = Trade.getSettings().riskPct;
  }

  /* کارت شروع/تاریخچهٔ بک‌تست فعال است؟ (تنظیم backtest.sessions — تعریف قبلاً
     هنگام بازسازی گم شده بود و باعث ReferenceError در شروع بک‌تست می‌شد) */
  function btsCardEnabled() {
    try { return typeof Settings !== 'undefined' && !!Settings.get('backtest.sessions'); }
    catch (e) { return true; }
  }

  /* شروع بک‌تست: اگر سشنی در جریان باشد، اول تعیین تکلیف می‌شود (ذخیره/لغو/انصراف) —
     قبلاً سشن قبلی بی‌صدا لغو می‌شد. */
  async function startBacktest(cfg) {
    cfg = cfg || {};
    if (!DataStore.manifest) return null;
    if (btsCardEnabled() && typeof BacktestSessions !== 'undefined' &&
        BacktestSessions.active && !cfg.__force) {
      confirmReplaceSession(cfg);
      return null;
    }
    return runBacktest(cfg);
  }

  function confirmReplaceSession(cfg) {
    const n = (BacktestSessions.liveStats() || {}).tradeCount || 0;
    modal(`<h3>${t('btStartNewQ')}</h3>
      <p class="hint">${t('btStartNewHint')} · ${tfmt('btFootTrades', {n: faNum(n)})}</p>
      <div class="mbtns col">
        <button id="btNewSave" class="bigbtn up">${t('btSaveAndStart')}</button>
        <button id="btNewDiscard" class="bigbtn down">${t('btDiscardAndStart')}</button>
        <button id="btNewCancel" class="ghost">${t('btCancelStart')}</button>
      </div>`);
    const mo = document.getElementById('modal');
    document.getElementById('btNewSave').onclick = () => {
      /* ذخیره با نام جاری سشن (بعداً با ✎ قابل ویرایش است) سپس شروع ران تازه */
      BacktestSessions.finish({
        label: (BacktestSessions.active && BacktestSessions.active.name) || '',
        marketTo: (S.rows[S.cur] ? S.rows[S.cur][0] : null),
        allowEmpty: true,
      });
      mo.hidden = true;
      cfg.__force = true;
      startBacktest(cfg);
    };
    document.getElementById('btNewDiscard').onclick = () => {
      BacktestSessions.cancelActive(false);
      mo.hidden = true;
      cfg.__force = true;
      startBacktest(cfg);
    };
    document.getElementById('btNewCancel').onclick = () => { mo.hidden = true; };
  }

  async function runBacktest(cfg) {
    const sym = cfg.sym || currentSym();
    if (!sym) { toast(t('loadErr'), 3000); return null; }
    const tf = TF_MS[cfg.tf] ? cfg.tf : S.tf;
    /* شناسهٔ سشن = تعداد رکوردهای تاریخچهٔ کیف در لحظهٔ شروع (رفع باگ ساعت دیواری) */
    const startN = (typeof Trade !== 'undefined' && Trade.wallet)
      ? Trade.wallet.history.length : 0;
    showMsg(t('loadData'));
    try {
      const pack = await DataStore.load(sym);
      S.pack = pack;
      S.tf = tf;
      S.rows = await Agg.get(pack, tf);
      const sel = document.getElementById('symbolSel');
      if (sel && sel.querySelector(`option[value="${sym}"]`)) sel.value = sym;
      const tfs = document.getElementById('tfSel');
      if (tfs) tfs.value = tf;
      Tools.setSymTf(sym, tf);
      /* بالانس و ریسک همین سشن */
      const bal = +cfg.balance, rp = +cfg.riskPct;
      if (isFinite(bal) && bal > 0) { Trade.setSettings({capital: bal}); Trade.setBalance(bal); }
      if (isFinite(rp) && rp > 0) Trade.setSettings({riskPct: rp});
      const capEl = document.getElementById('setCapital');
      if (capEl) capEl.value = Trade.getSettings().capital;
      const rkEl = document.getElementById('setRisk');
      if (rkEl) rkEl.value = Trade.getSettings().riskPct;
      /* نقطهٔ شروع: تاریخ داده‌شده یا نقطهٔ رندوم */
      const [lo, hi] = sessionBounds();
      let idx = null;
      if (cfg.from) {
        const i = Agg.findIndex(S.rows, +cfg.from);
        if (i >= lo) idx = i;
        else { hideMsg(); toast(t('noEnoughData')); return null; }
      }
      if (idx == null) idx = lo + Math.floor(Math.random() * Math.max(1, hi - lo));
      S.cur = Math.min(idx, hi);
      S.sessionStart = S.cur;
      S.playing = false;
      stopTimer();
      const bars = Math.round(+cfg.bars || 0);
      S.btEnd = bars > 0 ? Math.min(S.rows.length - 1, S.cur + bars) : null;
      S.btCfg = Object.assign({}, cfg);
      markDayStart();
      hideMsg();
      pushChart(true);
      if (btsCardEnabled() && typeof BacktestSessions !== 'undefined') {
        BacktestSessions.start({
          cfg: {sym, tf, from: S.rows[S.cur][0], bars: bars > 0 ? bars : 0,
                balance: Trade.getSettings().capital, riskPct: Trade.getSettings().riskPct},
          startN, marketFrom: S.rows[S.cur][0],
          name: cfg.name || '', tags: cfg.tags || '', fromId: cfg.fromId || null,
        });
      }
      /* آخرین تنظیمات کارت حفظ می‌شود تا شروع بعدی یک‌کلیکی باشد */
      try {
        localStorage.setItem(BT_CFG_KEY, JSON.stringify({
          sym, tf, bars: bars > 0 ? bars : 0,
          balance: Trade.getSettings().capital, riskPct: Trade.getSettings().riskPct,
          name: cfg.name || '',
        }));
      } catch (e) {}
      setMode('trade');
      toast(`${t('btsStarted')} ${faDateTime(S.rows[S.cur][0])}`, 3200);
      return {sym, tf, idx: S.cur};
    } catch (e) {
      hideMsg();
      toast(t('loadErr') + ' ' + e.message, 4000);
      return null;
    }
  }

  /* «ادامهٔ ران»: requestResume پیکربندی همان سشن را می‌دهد (نماد/تایم‌فریم/پنجرهٔ
     بازار/بالانس/ریسک) و نام را با پیشوند ↻ ساخته است؛ از اینجا ران تازه شروع می‌شود. */
  function resumeSession(cfg) {
    if (!cfg || !cfg.sym || !DataStore.manifest) return false;
    startBacktest({
      __force: true,
      sym: cfg.sym, tf: cfg.tf, from: cfg.from,
      bars: cfg.bars || 0, balance: cfg.balance || 0, riskPct: cfg.riskPct || 0,
      name: cfg.name || '', tags: cfg.tags || '', fromId: cfg.fromId || null,
    });
    return true;
  }

  function readLastBtCfg() {
    try {
      const c = JSON.parse(localStorage.getItem(BT_CFG_KEY) || 'null');
      return (c && c.sym) ? c : null;
    } catch (e) { return null; }
  }


  /* ---------- دسترسی برای ماژول‌های دیگر ---------- */
  function toastPublic(msg, ms) { toast(msg, ms); }
  function setTFPublic(tf) { if (tf && TF_MS[tf]) { S.tf = tf; } }
  function toastTrade(h) {
    modal(`<h3>${t('tradeOf')} ${typeof I18n !== 'undefined' ? I18n.symName(h.sym, h.symName || h.sym) : (h.symName || h.sym)}</h3>
      <p>${h.dir === 'long' ? t('longW') : t('shortW')} — ${fmtMoney(h.pnl, 2)}$ (${(h.r >= 0 ? '+' : '−') + faNum(Math.abs(h.r).toFixed(2))}R)</p>
      <p class="hint">${t('entryW')} ${fmtPrice(h.entry, h.prec)} → ${t('exitW')} ${fmtPrice(h.exit, h.prec)} · ${(typeof reasonLabel !== 'undefined' ? reasonLabel(h.reason) : h.reason)} · ${faDateTime(h.ts)}</p>
      ${h.note ? `<p class="hint">${t('noteW')}: ${h.note}</p>` : ''}
      <div class="mbtns"><button id="mTj" class="ghost">${t('close')}</button></div>`);
    document.getElementById('mTj').onclick = () =>
      document.getElementById('modal').hidden = true;
  }

  function aiContext() {
    return {pack: S.pack, rows: S.rows, endIdx: S.cur,
            tfFa: (typeof I18n !== 'undefined' && I18n.lang === 'en') ? (TF_EN[S.tf] || S.tf) : (TF_FA[S.tf] || S.tf)};
  }

  /* ---------- «حد ضرر از چارت»: کلیک بعدی روی چارت = قیمت حد ضرر فرم ---------- */
  let pickSLArmed = false, pickSLDown = null;
  function setPickSL(on) {
    pickSLArmed = !!on;
    const btn = document.getElementById('btnPickSL');
    if (btn && btn.classList) btn.classList.toggle('on', pickSLArmed);
    if (document.body && document.body.classList) document.body.classList.toggle('pickmode', pickSLArmed);
    toast(pickSLArmed ? t('slPickOn') : t('slPickOff'), 2400);
    Chart.dirty();
  }
  const pickSLHandler = {
    down(api, p) { pickSLDown = p; return false; },   /* درگِ جابه‌جایی چارت دست‌نخورده می‌ماند */
    up(api, p) {
      if (!pickSLArmed) { pickSLDown = null; return false; }
      const was = pickSLDown; pickSLDown = null;
      if (!was || Math.abs(p.x - was.x) > 5 || Math.abs(p.y - was.y) > 5) return false;
      if (p.y < api.plot.t || p.y > api.plot.b) return false;
      const price = api.priceAtY(p.y);
      Trade.setFormSL(price);
      setPickSL(false);
      toast(`${t('slFromChart')} ${fmtPrice(price, 4)}`, 2600);
      return true;                                    /* کلیک مصرف شد: ابزار رسم دیگری دست به کار نشود */
    },
  };

  /* پیام خطای درون‌خطی حد ضرر — جای توستِ گمراه‌کنندهٔ قبلی */
  function showSlErr(code) {
    const msg = (typeof Trade.slErrText === 'function') ? Trade.slErrText(code) : '';
    const errEl = document.getElementById('slErr');
    if (errEl) { errEl.hidden = !msg; errEl.textContent = msg; }
    const inp = document.getElementById('slValue');
    if (inp) {
      if (inp.classList) inp.classList.toggle('bad', !!msg);
      if (msg && inp.focus) inp.focus();
    }
    if (msg) toast('⚠️ ' + msg, 3400);
    return msg;
  }

  /* ---------- فرم معامله ریسک‌محور ---------- */
  function submitOrder(dir) {
    if (!S.pack) return;
    const price = currentPrice();
    const plan = Trade.planOrder(dir, price);
    if (plan.err) { Trade.setDir(dir); showSlErr(plan.err); return; }
    Trade.setDir(dir);
    const rr = +document.getElementById('ordRR').value || 0;
    const tp = Trade.currentTP();
    const ts = currentCandle() ? currentCandle()[0] : Date.now();
    if (!Guardrails.canOpen()) {
      toast(Guardrails.bannerText(Guardrails.lastStatus) || t('guardActive'), 3600);
      return;
    }
    const viols = Coach.planViolations();
    if (viols.length) toast('📋 ' + viols[0], 3000);
    const pos = Trade.open(dir, plan.sl, rr, S.pack, price, ts, S.tf, tp);
    if (pos) {
      Trade.renderOpen();
      updateWallet();
      toast(`${dir === 'long' ? t('longW') : t('shortW')} — ${t('closedWord')} ${Trade.fmtSize(S.pack.key, pos.qty)} · ${t('riskW')} ${fmtMoney(pos.risk, 2)}$ · ${t('feeW')} ~${fmtMoney(pos.feeEst)}$`);
      Trade.setFormSL(null); // خط پیش‌نمایش پاک شود
      const inp = document.getElementById('slValue');
      if (inp) inp.value = '';
      const tpInp = document.getElementById('tpValue');
      if (tpInp) tpInp.value = '';
      Trade.updateFormPreview();
    }
  }

  /* ---------- راهنما ---------- */
  function showHelp() {
    modal(`<h3>${t('helpTitle')}</h3>
      <div class="helpgrid">
        <div><b>${t('h.riskT')}</b><span>${t('h.risk')}</span></div>
        <div><b>${t('h.chartT')}</b><span>${t('h.chart')}</span></div>
        <div><b>${t('h.slT')}</b><span>${t('h.sl')}</span></div>
        <div><b>${t('h.rrT')}</b><span>${t('h.rr')}</span></div>
        <div><b>${t('h.guessT')}</b><span>${t('h.guess')}</span></div>
        <div><b>${t('h.zoomT')}</b><span>${t('h.zoom')}</span></div>
        <div><b>${t('h.keysT')}</b><span>${t('h.keys')}</span></div>
      </div>
      <div class="mbtns"><button id="mOk" class="bigbtn up">${t('gotIt')}</button></div>`);
    document.getElementById('mOk').onclick = () =>
      document.getElementById('modal').hidden = true;
  }

  /* ---------- شروع ---------- */
  /* ترتیب نمایش نمادها: طلا اول (درخواست کاربر)، بعد نقره/PAXG، کریپتوی اصلی،
     فارکس، انرژی و در آخر نمادهای ناشناخته در مانیفست */
  const SYM_ORDER = ['goldf', 'xagusd', 'paxg', 'btc', 'eth', 'eurusd', 'oil', 'sol',
    'xrp', 'doge', 'ada', 'bnb', 'link', 'ltc', 'avax', 'bzf', 'ngf',
    'btcusd', 'ethusd', 'eurusdx', 'gbpusdx', 'usdjpyx', 'audusd', 'usdchf', 'usdcad',
    'dji', 'ndx', 'spx', 'ixic'];
  function symListSort(a, b) {
    const ia = SYM_ORDER.indexOf(a.short), ib = SYM_ORDER.indexOf(b.short);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  }
  function fillSymbolSelect() {
    const sel = document.getElementById('symbolSel');
    sel.innerHTML = (DataStore.manifest.symbols || [])
      .slice().sort(symListSort)
      .filter(s => Settings.symbolEnabled(s.short))
      .map(s => {
        const meta = SYMBOLS.find(x => x.key === s.short) || {};
        const nm = (typeof I18n !== 'undefined') ? I18n.symName(s.short, meta.name || s.sym) : (meta.name || s.sym);
        return `<option value="${s.short}">${meta.icon || ''} ${nm}</option>`;
      }).join('') || '<option value="">—</option>';
    /* بازسازیِ لیست نباید انتخابِ کاربر را پاک کند: نمادِ لودشده را نگه دار،
       و اگر دیگر در لیست نیست (غیرفعال شده) سراغ اولین نماد فعال برو */
    const want = (S.pack && S.pack.key) || '';
    const first = sel.querySelector('option[value]:not([value=""])');
    const stillThere = want && !!sel.querySelector(`option[value="${want}"]`);
    sel.value = stillThere ? want : (first ? first.value : '');
  }

  function updateRiskLabels() {
    const st = Trade.getSettings();
    document.getElementById('setCapital').value = st.capital;
    document.getElementById('setRisk').value = st.riskPct;
    Trade.updateFormPreview();
  }

  /* ---------- فرم تنظیمات تمام‌صفحه: گروه‌بندی‌شده + بخش‌های ویژه (B9) ---------- */
  function renderSettings() {
    const list = document.getElementById('settingsList');
    if (!list) return;
    list.innerHTML = '';
    /* گروه‌بندی کلیدها بر اساس Settings.DEFS.grp */
    const byGrp = {};
    for (const [key, val, def] of Settings.entries()) {
      if (key === 'symbols.disabled') continue;   /* جای این کلید، بخش «نمادهای فعال» پایین‌تر رندر می‌شود */
      const g = def.grp || 'misc';
      (byGrp[g] ??= []).push([key, val, def]);
    }
    const order = (Settings.GROUPS || []).concat(Object.keys(byGrp).filter(g => !(Settings.GROUPS || []).includes(g)));
    /* بخش مدیریت داده اول می‌آید: هم برای راه‌اندازی اولیه (بدون داده) و هم
       برای به‌روزرسانی روزمره — درخواست اصلی کاربر از اینجا پاس داده می‌شود */
    list.appendChild(buildDataManagement());
    list.appendChild(buildSymbolSettings());
    list.appendChild(buildBalanceSettings());
    /* گروه‌های تنظیمات متنی بعد از بخش‌های ویژه می‌آیند تا صفحهٔ تنظیمات
       با چیزهایی که بیشتر به کار می‌آیند شروع شود */
    for (const g of order) {
      const rows = byGrp[g];
      if (!rows || !rows.length) continue;
      const grp = document.createElement('div');
      grp.className = 'setgroup';
      grp.innerHTML = `<h3>${I18n.t('grp.' + g) === ('grp.' + g) ? g : I18n.t('grp.' + g)}</h3>`;
      for (const [key, val, def] of rows) grp.appendChild(buildSetRow(key, val, def));
      list.appendChild(grp);
    }
  }

  /* یک سطر تنظیمات؛ اگر کلید زبان بود، جابه‌جایی فوری رابط */
  function buildSetRow(key, val, def) {
    const row = document.createElement('label');
    row.className = 'setrow';
    const opts = Settings.optionsOf ? Settings.optionsOf(key) : (Settings.OPTIONS || {})[key];
    const optLbl = o => (Settings.optionLabel ? Settings.optionLabel(o) : o.fa);
    if (opts) {
      row.innerHTML = `<span>${Settings.label(key)}</span><select data-skey="${key}">` +
        opts.map(o => `<option value="${o.v}" ${val === o.v ? 'selected' : ''}>${optLbl(o)}</option>`).join('') + '</select>';
      row.querySelector('select').addEventListener('change', e => {
        Settings.set(key, isNaN(+e.target.value) ? e.target.value : +e.target.value);
        if (key === 'ui.lang') applyLanguage(Settings.get('ui.lang'));
      });
    } else if (typeof val === 'boolean') {
      row.innerHTML = `<span>${Settings.label(key)}</span><input type="checkbox" data-skey="${key}" ${val ? 'checked' : ''}>`;
      row.querySelector('input').addEventListener('change', e =>
        Settings.set(key, e.target.checked));
    } else if (typeof val === 'number') {
      row.innerHTML = `<span>${Settings.label(key)}</span><input type="number" step="any" data-skey="${key}" value="${val}">`;
      row.querySelector('input').addEventListener('change', e =>
        Settings.set(key, +e.target.value || 0));
    } else {
      row.innerHTML = `<span>${Settings.label(key)}</span><input type="text" data-skey="${key}" value="${String(val).replace(/"/g, '&quot;')}">`;
      row.querySelector('input').addEventListener('change', e =>
        Settings.set(key, e.target.value));
    }
    return row;
  }

  /* جابه‌جایی زبان رابط: I18n + dir صفحه + رندر مجدد فرم‌ها */
  function applyLanguage(l) {
    if (typeof I18n === 'undefined') return;
    I18n.set(l);
    I18n.apply(document);
    fillSymbolSelect();
    renderSettings();
    updateRiskLabels();
    if (typeof Prop !== 'undefined' && Prop.active && Prop.active()) Prop.renderChip();
    if (typeof Guardrails !== 'undefined') Guardrails.refresh();
    /* بازنویسی پنل‌های محتوایی با زبان جدید (در صورت وجود، بدون خطا) */
    try { if (typeof Journal !== 'undefined' && Journal.renderAll) Journal.renderAll(); } catch (e) {}
    try { if (typeof BacktestSessions !== 'undefined' && BacktestSessions.render) BacktestSessions.render(); } catch (e) {}
    try { if (typeof Skills !== 'undefined' && Skills.render) Skills.render(); } catch (e) {}
    try { if (typeof Program !== 'undefined' && Program.render) Program.render(); } catch (e) {}
    try { if (typeof Coach !== 'undefined' && Coach.renderCard && Coach.lastReview) Coach.renderCard(Coach.lastReview); } catch (e) {}
    localizeNumericSelects();
    if (typeof pushChart === 'function') { try { pushChart(); } catch (e) {} }
  }

  /* گزینه‌های عددی سلکت‌ها (سرعت ریپلی/حدس، RR) — ارقام فارسی/لاتین حسب زبان */
  function localizeNumericSelects() {
    const rp = document.getElementById('rpSpeed');
    if (rp) rp.querySelectorAll('option[data-x]').forEach(o => {
      o.textContent = faNum(o.getAttribute('data-x')) + '×';
    });
    const gr = document.getElementById('gRR');
    if (gr) gr.querySelectorAll('option[value]').forEach(o => {
      const v = o.getAttribute('value');
      o.textContent = faNum(v) + ':' + faNum(v);
    });
  }

  /* --- بخش ویژه: فعال/غیرفعال کردن تک‌تک نمادها --- */
  function buildSymbolSettings() {
    const wrap = document.createElement('div');
    wrap.className = 'setgroup';
    const manifestSyms = ((DataStore.manifest && DataStore.manifest.symbols) || []).map(s => s.short);
    const known = SYMBOLS.filter(s => manifestSyms.includes(s.key));
    const rows = known.map(meta => {
      const on = Settings.symbolEnabled(meta.key);
      const nm = (typeof I18n !== 'undefined') ? I18n.symName(meta.key, meta.name) : meta.name;
      return `<label class="setrow"><span>${meta.icon || ''} ${nm}</span>
        <input type="checkbox" data-sym="${meta.key}" ${on ? 'checked' : ''}></label>`;
    }).join('');
    wrap.innerHTML = `<h3>${t('activeSymbols')}</h3>${rows || `<p class="hint">${t('noManifestSym')}</p>`}
      <p class="hint">${t('symbolsHint')}</p>`;
    wrap.querySelectorAll('[data-sym]').forEach(cb => cb.addEventListener('change', () => {
      Settings.setSymbolEnabled(cb.dataset.sym, cb.checked);
      /* اگر نمادِ جاری غیرفعال شد، به اولین نمادِ فعالِ باقی‌مانده برو تا سلکتور و
         چارت یک نماد را نشان بدهند (قبلاً پنل، نماد غیرفعال را دوباره لود می‌کرد) */
      const curDisabled = !Settings.symbolEnabled(App.currentSym());
      fillSymbolSelect();
      if (curDisabled) {
        const sel = document.getElementById('symbolSel');
        if (sel && sel.value) loadSymbol(sel.value, false);
      }
      toast(t('symbolsUpdated'));
    }));
    return wrap;
  }

  /* --- بخش ویژه: تنظیم بالانس فعلی --- */
  function buildBalanceSettings() {
    const wrap = document.createElement('div');
    wrap.className = 'setgroup';
    wrap.innerHTML = `<h3>${t('balTitle')}</h3>
      <label class="setrow"><span>${t('balLabel')}</span>
        <input type="number" id="setBalInput" step="any" min="0" value="${Trade.wallet.bal}"></label>
      <p class="hint">${t('balHint')}</p>`;
    wrap.querySelector('#setBalInput').addEventListener('change', e => {
      if (Trade.setBalance(e.target.value)) {
        toast(t('balSet'));
        updateWallet();
      } else {
        toast(t('balBad'));
        e.target.value = Trade.wallet.bal;
      }
    });
    /* صفرکردن حساب و آمار — از تب تاریخچه به اینجا منتقل شد (خلوت‌کردن رابط) */
    const rst = document.createElement('button');
    rst.className = 'ghost danger-ghost';
    rst.style.width = '100%';
    rst.style.marginTop = '8px';
    rst.textContent = t('resetWallet');
    rst.addEventListener('click', () => {
      modal(`<h3>${t('walletResetQ')}</h3>
        <p class="hint">${t('walletResetHint')} ${fmtMoney(Trade.getSettings().capital)}$.</p>
        <div class="mbtns"><button id="mYes" class="bigbtn down">${t('walletResetConfirm')}</button>
        <button id="mNo" class="ghost">${t('walletResetCancel')}</button></div>`);
      document.getElementById('mYes').onclick = () => {
        Trade.resetAll(); updateWallet();
        document.getElementById('modal').hidden = true;
        toast(t('walletZeroed'));
      };
      document.getElementById('mNo').onclick = () =>
        document.getElementById('modal').hidden = true;
    });
    wrap.appendChild(rst);
    return wrap;
  }

  /* --- بخش ویژه: مدیریت داده و چارت‌ها (تنظیمات) ---
     جدول نمادهای نصب‌شده + به‌روزرسانی تکی/همه + کاتالوگ دریافت چارت جدید
     + پروکسی اختیاری — همه‌چیز بدون خروج از اپ. پنل مدیریت برای کارهای پیشرفته
     سر جایش است (لینک پایین همین بخش). */
  const DATA_CATALOG = [
    {cat: 'metals', items: [
      {sym: 'GC=F',     src: 'yahoo',  fa: '🥇 طلا (XAUUSD)',   en: 'Gold (XAUUSD)'},
      {sym: 'SI=F',     src: 'yahoo',  fa: '🥈 نقره (XAGUSD)',  en: 'Silver (XAGUSD)'},
    ]},
    {cat: 'crypto', items: [
      {sym: 'BTCUSDT',  src: 'binance', fa: '₿ بیت‌کوین',        en: 'Bitcoin'},
      {sym: 'ETHUSDT',  src: 'binance', fa: 'Ξ اتریوم',         en: 'Ethereum'},
      {sym: 'PAXGUSDT', src: 'binance', fa: '🥇 طلا (PAXG)',     en: 'Gold (PAXG)'},
      {sym: 'EURUSDT',  src: 'binance', fa: '€ یورو/دلار',      en: 'EUR/USD (crypto)'},
      {sym: 'SOLUSDT',  src: 'binance', fa: '◎ سولانا',         en: 'Solana'},
      {sym: 'XRPUSDT',  src: 'binance', fa: '✕ ریپل',           en: 'XRP'},
      {sym: 'DOGEUSDT', src: 'binance', fa: 'Ð دوج‌کوین',       en: 'Dogecoin'},
      {sym: 'ADAUSDT',  src: 'binance', fa: '₳ کاردانو',        en: 'Cardano'},
      {sym: 'BNBUSDT',  src: 'binance', fa: '🔶 بایننس کوین',   en: 'BNB'},
      {sym: 'LINKUSDT', src: 'binance', fa: '🔗 چین‌لینک',       en: 'Chainlink'},
      {sym: 'LTCUSDT',  src: 'binance', fa: 'Ł لایت‌کوین',      en: 'Litecoin'},
      {sym: 'AVAXUSDT', src: 'binance', fa: '🔺 آوالانچ',       en: 'Avalanche'},
    ]},
    {cat: 'forex', items: [
      {sym: 'EURUSD=X', src: 'yahoo', fa: '€ یورو/دلار',        en: 'EUR/USD'},
      {sym: 'GBPUSD=X', src: 'yahoo', fa: '£ پوند/دلار',        en: 'GBP/USD'},
      {sym: 'USDJPY=X', src: 'yahoo', fa: '¥ دلار/ین',          en: 'USD/JPY'},
      {sym: 'AUDUSD=X', src: 'yahoo', fa: '🇦🇺 دلار استرالیا',   en: 'AUD/USD'},
      {sym: 'USDCHF=X', src: 'yahoo', fa: '🇨🇭 دلار/فرانک',      en: 'USD/CHF'},
      {sym: 'USDCAD=X', src: 'yahoo', fa: '🇨🇦 دلار/کانادا',     en: 'USD/CAD'},
    ]},
    {cat: 'energy', items: [
      {sym: 'CL=F',     src: 'yahoo', fa: '🛢 نفت WTI',        en: 'WTI Oil'},
      {sym: 'BZ=F',     src: 'yahoo', fa: '🛢 نفت برنت',       en: 'Brent Oil'},
      {sym: 'NG=F',     src: 'yahoo', fa: '🔥 گاز طبیعی',      en: 'Natural Gas'},
    ]},
    {cat: 'index', items: [
      {sym: '^DJI',     src: 'yahoo', fa: '🏭 داو جونز',       en: 'Dow Jones'},
      {sym: '^NDX',     src: 'yahoo', fa: '💻 نزدک ۱۰۰',       en: 'Nasdaq 100'},
      {sym: '^GSPC',    src: 'yahoo', fa: '📊 اس‌اندپی ۵۰۰',   en: 'S&P 500'},
      {sym: '^IXIC',    src: 'yahoo', fa: '💻 نزدک ترکیبی',    en: 'Nasdaq Composite'},
    ]},
  ];
  /* کلید کوتاه هر نماد — آینهٔ get_short در tools/download_data.py */
  function dmShort(sym) {
    const o = {'GBPUSD=X': 'gbpusdx', 'USDJPY=X': 'usdjpyx', 'EURUSD=X': 'eurusdx',
               'AUDUSD=X': 'audusd', 'USDCAD=X': 'usdcad', 'USDCHF=X': 'usdchf',
               'BTC-USD': 'btcusd', 'ETH-USD': 'ethusd',
               'GC=F': 'goldf', 'CL=F': 'oil', 'SI=F': 'xagusd', 'NG=F': 'ngf',
               'BZ=F': 'bzf', '^DJI': 'dji', '^NDX': 'ndx', '^GSPC': 'spx', '^IXIC': 'ixic',
               'EURUSDT': 'eurusd'};   /* قاعدهٔ عمومی برای EURUSDT «eur» می‌دهد — اشتباه */
    const s = sym.toUpperCase();
    if (o[s]) return o[s];
    if (s.endsWith('USDT')) return s.toLowerCase().replace('usdt', '');
    return s.toLowerCase().replace('=x', 'x').replace('^', 'idx').replace('=', '');
  }
  function dmSymLabel(short, sym) {
    const meta = SYMBOLS.find(x => x.key === short) || {};
    return (typeof I18n !== 'undefined') ? I18n.symName(short, meta.name || sym) : (meta.name || sym);
  }

  function buildDataManagement() {
    const wrap = document.createElement('div');
    wrap.className = 'setgroup dmgroup';
    wrap.innerHTML = `<h3>${t('dmTitle')}</h3><p class="hint">${t('dmHint')}</p>`;
    const syms = ((DataStore.manifest && DataStore.manifest.symbols) || []);
    const installed = new Set(syms.map(s => s.short));

    /* --- ردیف سلامت --- */
    const health = document.createElement('div');
    health.className = 'dmhealth';
    health.innerHTML = `<span id="dmHealthChips">${t('loading')}</span>`;
    wrap.appendChild(health);

    /* --- جدول نمادهای نصب‌شده --- */
    const tbl = document.createElement('div');
    tbl.className = 'dmsymtbl';
    if (syms.length) {
      tbl.innerHTML = `
        <div class="dmsymrow dmhead">
          <span>${t('dmTableSym')}</span><span>${t('dmTableBars')}</span>
          <span>${t('dmTableLast')}</span><span></span>
        </div>` +
        syms.slice().sort((a, b) => {
          const ord = ['goldf', 'xagusd', 'paxg', 'btc', 'eth', 'eurusd', 'oil'];
          const ia = ord.indexOf(a.short), ib = ord.indexOf(b.short);
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        }).map(s => {
          const t1 = (s.m5 && s.m5.t1) || (s.d1 && s.d1.t1);
          const age = t1 ? Math.floor((Date.now() - t1) / 864e5) : null;
          const stale = age != null && age > 7;
          const n5 = (s.m5 && s.m5.n) || 0, nd = (s.d1 && s.d1.n) || 0;
          return `<div class="dmsymrow">
            <span>${dmSymLabel(s.short, s.sym)}</span>
            <span class="num">${faNum(n5)} + ${faNum(nd)}</span>
            <span class="num">${t1 ? faDateLong(t1) : '—'}
              ${stale ? `<small class="dmstale">${t('dmStale')}</small>` : ''}</span>
            <span><button class="mini" data-updsym="${s.sym}" data-short="${s.short}">⬇</button></span>
          </div>`;
        }).join('');
    } else {
      tbl.innerHTML = `<p class="hint">${t('manifestMissing')} — ${t('dmNewHint')}</p>`;
    }
    wrap.appendChild(tbl);

    const btnRow = document.createElement('div');
    btnRow.className = 'dmbtnrow';
    btnRow.innerHTML = `
      <button class="mini gold" id="dmUpdAll" ${syms.length ? '' : 'disabled'}>${t('dmUpdateAll')}</button>
      <button class="mini" id="dmReload">${t('dmReloadList')}</button>
      <a class="mini ghost" href="/admin" target="_blank" style="text-decoration:none;text-align:center">${t('adminLink')}</a>`;
    wrap.appendChild(btnRow);

    /* --- کاتالوگ دریافت چارت جدید --- */
    const cat = document.createElement('div');
    cat.className = 'dmcatalog';
    cat.innerHTML = `<h4>${t('dmNewCharts')}</h4><p class="hint">${t('dmNewHint')}</p>`;
    for (const grp of DATA_CATALOG) {
      const catName = t('dmCat' + grp.cat.charAt(0).toUpperCase() + grp.cat.slice(1));
      const chips = grp.items.map(it => {
        const short = dmShort(it.sym);
        const has = installed.has(short);
        const lbl = (typeof I18n !== 'undefined' && I18n.lang === 'en') ? it.en : it.fa;
        return `<label class="dmchip ${has ? 'dmhave' : ''}" title="${has ? t('dmInstalled') : ''}">
          <input type="checkbox" data-catsym="${it.sym}" data-catsrc="${it.src}" ${has ? 'disabled' : ''}>
          <span>${lbl}</span>${has ? `<small>${t('dmInstalled')}</small>` : ''}
        </label>`;
      }).join('');
      cat.insertAdjacentHTML('beforeend',
        `<div class="dmcatchip"><b>${catName}</b><div class="dmchips">${chips}</div></div>`);
    }
    cat.insertAdjacentHTML('beforeend',
      `<button class="mini gold" id="dmDlSel" style="width:100%;margin-top:10px">${t('dmDownloadSel')}</button>`);
    wrap.appendChild(cat);

    /* --- پروکسی اختیاری --- */
    const px = document.createElement('div');
    px.className = 'dmproxy';
    px.innerHTML = `<h4>${t('dmProxyTitle')}</h4>
      <p class="hint">${t('dmProxyHint')}</p>
      <div class="dmpxrow">
        <input type="text" id="dmProxyInput" placeholder="${t('dmProxyPh')}" dir="ltr">
        <button class="mini" id="dmProxySave">${t('dmProxySave')}</button>
      </div>`;
    wrap.appendChild(px);

    /* --- ناحیهٔ وضعیت زنده --- */
    const st = document.createElement('div');
    st.id = 'dmStatus';
    st.className = 'hint dmstatus';
    wrap.appendChild(st);

    const setSt = txt => { st.textContent = txt; };
    const localDeveloperHost = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
    if (!localDeveloperHost) {
      // Market-data management is a local Python developer utility, never a production API feature.
      health.textContent = DataStore.manifest ? t('dmManifestOk') : t('manifestMissing');
      cat.hidden = true;
      px.hidden = true;
      btnRow.querySelector('#dmUpdAll').disabled = true;
      btnRow.querySelector('#dmReload').hidden = true;
      btnRow.querySelector('a').hidden = true;
      tbl.querySelectorAll('[data-updsym]').forEach(button => { button.disabled = true; button.title = 'Update datasets with the local Python developer tool.'; });
      st.textContent = 'Production is static-only. Update datasets locally with tools/download_data.py and publish the generated data assets.';
      return wrap;
    }

    /* سلامت سرور + وضعیت پروکسی فعلی */
    (async () => {
      try {
        const j = await (await fetch('/api/config')).json();
        px.querySelector('#dmProxyInput').value = j.proxy || '';
        const chips = [];
        chips.push(DataStore.manifest ? t('dmManifestOk') : t('dmManifestBad'));
        try {
          const h = await (await fetch('/api/health')).json();
          chips.push(`${t('dmDisk')}: ${faNum(h.diskFreeMB)}MB`);
          chips.push(h.direct ? t('dmSrcDirect') : (h.proxy ? t('dmSrcProxy') : t('dmSrcNone')));
        } catch (e) {}
        health.querySelector('#dmHealthChips').innerHTML =
          chips.map(c => `<span class="dmchipstat">${c}</span>`).join('');
      } catch (e) {
        health.querySelector('#dmHealthChips').textContent = t('updNoServer');
      }
    })();

    /* به‌روزرسانی یک نماد + نظرسنجی وضعیت */
    function startUpdate(sym, short, btn) {
      if (btn) btn.disabled = true;
      return fetch('/api/update/' + encodeURIComponent(sym), {method: 'POST'})
        .then(r => r.json().catch(() => ({})))
        .then(j => {
          if (!j.ok) { setSt(t('errWord') + (j.error || t('updErr'))); if (btn) btn.disabled = false; return false; }
          return pollJob(short, btn);
        })
        .catch(() => { setSt(t('updNoServer')); if (btn) btn.disabled = false; return false; });
    }
    function pollJob(jobKey, btn) {
      return new Promise(resolve => {
        const timer = setInterval(async () => {
          try {
            const s = await (await fetch('/api/update-status/' + encodeURIComponent(jobKey))).json();
            if (s.state === 'running') { setSt(t('updRun')); return; }
            clearInterval(timer);
            if (btn) btn.disabled = false;
            resolve(s.state === 'done');
          } catch (e) { clearInterval(timer); setSt(t('updNoConn')); if (btn) btn.disabled = false; resolve(false); }
        }, 1500);
      });
    }
    async function refreshData() {
      try { await DataStore.init(); } catch (e) {}
      for (const k of Object.keys(DataStore.cache || {})) delete DataStore.cache[k];
      fillSymbolSelect();
      if (typeof fillBacktestSyms === 'function') fillBacktestSyms();
      renderSettings();
      /* اگر اپ در حالت «بدون داده» بوت شده بود و حالا داده رسید، یک رفرشِ کامل
         بوت را کامل می‌کند (لایسنرها و چارت) */
      if (!S.loaded && DataStore.manifest && (DataStore.manifest.symbols || []).length) {
        toast(t('dmUpdDone'), 1800);
        setTimeout(() => location.reload(), 1100);
      }
    }

    wrap.querySelectorAll('[data-updsym]').forEach(b =>
      b.addEventListener('click', async () => {
        const ok = await startUpdate(b.dataset.updsym, b.dataset.short, b);
        if (ok) {
          await refreshData();
          toast(t('dmUpdDone'));
          setSt(t('dmUpdDone'));
        }
      }));

    btnRow.querySelector('#dmUpdAll').addEventListener('click', async () => {
      const btn = btnRow.querySelector('#dmUpdAll');
      const list = ((DataStore.manifest && DataStore.manifest.symbols) || []).slice();
      btn.disabled = true;
      const failed = [];
      for (const s of list) {
        setSt(`${t('dmAdding')} ${dmSymLabel(s.short, s.sym)}…`);
        const ok = await startUpdate(s.sym, s.short, null);
        if (!ok) failed.push(s.sym);
      }
      btn.disabled = false;
      const msg = failed.length ? `${t('dmUpdFailSym')} ${failed.join(', ')}` : t('dmUpdDone');
      await refreshData();
      toast(msg, 3500);
      setSt(msg);
    });

    btnRow.querySelector('#dmReload').addEventListener('click', async () => {
      await refreshData();
      setSt(t('symbolsUpdated'));
    });

    cat.querySelector('#dmDlSel').addEventListener('click', async () => {
      const sel = [...cat.querySelectorAll('input[data-catsym]:checked')];
      if (!sel.length) { setSt(t('dmSelNone')); return; }
      const btn = cat.querySelector('#dmDlSel');
      btn.disabled = true;
      const added = [], failed = [];
      for (const cb of sel) {
        const sym = cb.dataset.catsym, src = cb.dataset.catsrc;
        setSt(`${t('dmAdding')} ${sym}…`);
        try {
          const r = await fetch('/api/symbols/add', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({sym, source: src})});
          const j = await r.json().catch(() => ({}));
          if (!j.ok) { failed.push(sym); continue; }
          const ok = await pollJob(j.job || ('_' + sym), null);
          (ok ? added : failed).push(sym);
        } catch (e) { failed.push(sym); }
      }
      btn.disabled = false;
      const msg = (added.length ? `${t('dmAdded')} ${added.join('، ')}  ` : '') +
                  (failed.length ? `${t('dmAddFail')} ${failed.join('، ')}` : '');
      await refreshData();
      toast(msg || t('dmSelNone'), 4000);
      setSt(msg);
    });

    px.querySelector('#dmProxySave').addEventListener('click', async () => {
      const inp = px.querySelector('#dmProxyInput');
      const addr = inp.value.trim();
      if (addr && !/^https?:\/\/[\w.\-:]+$/.test(addr)) { setSt(t('dmProxyBad')); return; }
      try {
        const r = await fetch('/api/config', {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({proxy: addr})});
        const j = await r.json().catch(() => ({}));
        if (j.ok) { setSt(addr ? t('dmProxySaved') : t('dmProxyCleared')); renderSettings(); }
        else setSt(t('errWord') + (j.error || ''));
      } catch (e) { setSt(t('updNoServer')); }
    });

    return wrap;
  }

  async function init() {
    /* زبانِ ذخیره‌شدهٔ رابط را قبل از هر رندری اعمال کن */
    try {
      if (typeof I18n !== 'undefined') {
        let l = 'fa';
        try { l = localStorage.getItem('tr-lang') === 'en' ? 'en' : 'fa'; } catch (e) {}
        I18n.set(l);
        I18n.apply(document);
      }
    } catch (e) {}
    Chart.init(document.getElementById('chart'), document.getElementById('chartwrap'));
    Chart.handlers.unshift(pickSLHandler);   /* اولویت اول: «حد ضرر از چارت» */
    Chart.handlers.push(Tools.handler);
    Chart.handlers.push(Trade.handler);
    Chart.handlers.push(Guess.handler);
    Chart.handlers.push(Coach.handler);
    Chart.handlers.push(Academy.handler);
    Chart.handlers.unshift(Guess.entryHandler);   /* اولویت: SL در حالت حدس */
    /* در حالت ناشناسِ حدس، رسم‌ها و پوزیشن‌ها هویت لو می‌دهند → gated = رد شدن */
    Tools.handler.gated = true;
    Trade.handler.gated = true;
    Tools.init();
    Settings.init(renderSettings);
    /* زبان ذخیره‌شده در تنظیمات (ui.lang) بر localStorage ارجح است */
    try {
      Settings.load && Settings.load();
      const sl = Settings.get('ui.lang');
      if (sl && typeof I18n !== 'undefined' && sl !== I18n.lang) {
        I18n.set(sl);
        I18n.apply(document);
      }
    } catch (e) {}
    Trade.applyFormDefaults();
    Journal.init();
    if (typeof BacktestSessions !== 'undefined') BacktestSessions.init();
    Guardrails.init();
    Coach.init();
    Academy.init();
    Drills.init();
    Trade.init(() => { updateWallet(); Guardrails.refresh(); });
    Guess.init();
    AI.init();
    if (typeof Mistakes !== 'undefined') Mistakes.init && Mistakes.init();
    if (typeof Skills !== 'undefined') Skills.init();
    if (typeof Prop !== 'undefined') Prop.init();
    if (typeof Program !== 'undefined') Program.init();
    if (typeof Mentor !== 'undefined') Mentor.init();
    if (typeof Scenarios !== 'undefined') Scenarios.init();
    renderSettings();
    autoBackup();

    /* دکمهٔ تنظیمات حتی در حالت «بدون داده» باید باز شود — راهِ کاربر برای
       رفتن به بخش «مدیریت داده و چارت‌ها» و دانلود دادهٔ اولیه همین است.
       (اتصال تکراری همان تابع، رخداد دوباره اضافه نمی‌کند.) */
    document.getElementById('btnSettingsTab').addEventListener('click', openSettingsPage);
    document.getElementById('btnSetExit').addEventListener('click', closeSettingsPage);

    const man = await DataStore.init();
    if (!man || !(man.symbols || []).length) {
      showMsg(t('noData'), true);
      return;
    }
    fillSymbolSelect();
    localizeNumericSelects();
    updateRiskLabels();

    document.getElementById('symbolSel').addEventListener('change', e =>
      loadSymbol(e.target.value, false));
    document.getElementById('tfSel').addEventListener('change', e =>
      setTF(e.target.value, false));

    /* ریپلی */
    document.getElementById('rpPlay').addEventListener('click', () => setPlaying(!S.playing));
    document.getElementById('rpStep').addEventListener('click', () => step(1));
    document.getElementById('rpFwd10').addEventListener('click', () => step(10));
    document.getElementById('rpBack10').addEventListener('click', () => {
      S.cur = Math.max(S.sessionStart, S.cur - 10); pushChart();
    });
    document.getElementById('rpStart').addEventListener('click', () => {
      S.cur = S.sessionStart; setPlaying(false); pushChart();
    });
    document.getElementById('rpSpeed').addEventListener('change', () => {
      if (S.playing) startTimer();
    });
    document.getElementById('rpOffset').addEventListener('input', e =>
      Chart.setOffsetBars(+e.target.value));
    document.getElementById('btnRandom').addEventListener('click', startRandomSession);
    document.getElementById('btnJump').addEventListener('click', () =>
      jumpToJalali(document.getElementById('jumpDate').value));
    document.getElementById('jumpDate').addEventListener('keydown', e => {
      if (e.key === 'Enter') jumpToJalali(e.target.value);
    });

    /* دکمهٔ تنظیمات نوار بالا → صفحهٔ تمام‌صفحه (B9) */
    document.getElementById('btnSettingsTab').addEventListener('click', openSettingsPage);
    document.getElementById('btnSetExit').addEventListener('click', closeSettingsPage);

    /* دکمهٔ اصلی بک‌تست (نوار بالا): شروع = پاپ‌آپ تنظیمات، سشن فعال = فرم پایان */
    const btTgl = document.getElementById('btnBtToggle');
    if (btTgl) btTgl.addEventListener('click', toggleBacktest);
    const startPop = document.getElementById('btStartPop');
    if (startPop) startPop.addEventListener('click', e => {
      if (e.target === startPop) startPop.hidden = true;   /* کلیک بیرون کارت = بستن */
    });
    syncBtToggle();

    /* زوم */
    const zoom = f => Chart.setBarW(Chart.barW * f);
    document.getElementById('btnZoomIn').addEventListener('click', () => zoom(1.3));
    document.getElementById('btnZoomOut').addEventListener('click', () => zoom(1 / 1.3));

    /* حالت */
    document.getElementById('modeTrade').addEventListener('click', () => setMode('trade'));
    document.getElementById('modeGuess').addEventListener('click', () => setMode('guess'));

    /* فرم ریسک */
    document.getElementById('setCapital').addEventListener('change', e => {
      Trade.setSettings({capital: Math.max(100, +e.target.value || 8000)});
      e.target.value = Trade.getSettings().capital;   /* مقدار واقعیِ اعمال‌شده را نشان بده */
      updateWallet();
    });
    document.getElementById('setRisk').addEventListener('change', e => {
      Trade.setSettings({riskPct: Math.max(0.1, +e.target.value || 1)});
      e.target.value = Trade.getSettings().riskPct;   /* مثلا 0 یا abc → 1 با بازخورد بصری */
      updateWallet();
    });
    document.getElementById('slMode').addEventListener('change', Trade.updateFormPreview);
    document.getElementById('slValue').addEventListener('input', () => {
      const price = currentPrice();
      const v = parseFloat(toEnDigits(document.getElementById('slValue').value));
      if (v > 0 && document.getElementById('slMode').value === 'price')
        Trade.setFormSL(v);
      Trade.updateFormPreview();
      Chart.dirty();
    });
    document.getElementById('ordRR').addEventListener('input', Trade.updateFormPreview);
    document.getElementById('tpValue').addEventListener('input', Trade.updateFormPreview);
    /* ---------- فرم سفارش: جهت، حالت حد ضرر، پیش‌نمایش زنده ---------- */
    (function initOrderForm() {
      const dirSeg = document.getElementById('dirSeg');
      if (dirSeg) dirSeg.addEventListener('click', ev => {
        const b = (ev.target && ev.target.closest) ? ev.target.closest('button[data-dir]') : null;
        if (!b) return;
        Trade.setDir(b.dataset.dir);
        Chart.dirty();
      });
      const slSeg = document.getElementById('slMode');
      if (slSeg) slSeg.addEventListener('click', ev => {
        const b = (ev.target && ev.target.closest) ? ev.target.closest('button[data-mode]') : null;
        if (!b) return;
        /* حد ضررِ برداشته‌شده از چارت به واحد «قیمت» تعلق دارد؛ با تغییر واحد پاک می‌شود */
        if (Trade.getFormSL() != null) Trade.setFormSL(null);
        slSeg.value = b.dataset.mode;
        Trade.syncOrderUI();
        Chart.dirty();
      });
      ['slValue', 'ordRR', 'tpValue'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', () => {
          /* ویرایش دستی مقدار ⇒ منبع «از چارت» دیگر معتبر نیست (بدون پاک‌کردن تایپ کاربر) */
          if (id === 'slValue' && Trade.getFormSL() != null) Trade.clearFormSL();
          Trade.updateFormPreview();
          Chart.dirty();
        });
      });
      const clear = document.getElementById('slSrcClear');
      if (clear) clear.addEventListener('click', () => { Trade.setFormSL(null); Chart.dirty(); });
      const pick = document.getElementById('btnPickSL');
      if (pick) pick.addEventListener('click', () => setPickSL(!pickSLArmed));
    })();

    /* ---------- تب بک‌تست: کارت شروع + هوک «ادامهٔ سشن» ---------- */
    (function initBacktestLab() {
      fillBacktestSyms();
      syncBacktestCard();
      const first = id => document.getElementById(id);
      const val = id => { const el = first(id); return el ? el.value : ''; };
      /* آخرین تنظیمات کارت برمی‌گردد تا شروع بعدی یک‌کلیکی باشد */
      const last = readLastBtCfg();
      if (last) {
        const symEl = first('btsSym');
        if (symEl && last.sym && symEl.querySelector(`option[value="${last.sym}"]`)) symEl.value = last.sym;
        if (last.tf && first('btsTF') && TF_MS[last.tf]) first('btsTF').value = last.tf;
        if (last.bars && first('btsBars')) first('btsBars').value = last.bars;
        if (last.name && first('btsTag')) first('btsTag').value = last.name;
      }
      /* پیش‌نمایش پنجرهٔ بازار: بازهٔ دادهٔ نماد + نقطهٔ شروع و طول انتخابی */
      const preview = () => {
        const el = first('btsWinPrev');
        if (!el) return;
        const rec = (DataStore.manifest && DataStore.manifest.symbols || [])
          .find(s => s.short === val('btsSym'));
        if (!rec) { el.textContent = ''; return; }
        let txt = `📅 ${faDateLong(rec.from)} ← ${faDateLong(rec.to)}`;
        const fromTxt = val('btsFrom');
        const ms = fromTxt ? parseJalaliInput(fromTxt) : null;
        if (ms != null) txt += ` · ← ${faDateLong(ms)}`;
        const bars = +val('btsBars') || 0;
        if (bars > 0) txt += ` · ${faNum(bars)} 🕯`;
        el.textContent = txt;
      };
      ['btsSym', 'btsTF', 'btsFrom', 'btsBars'].forEach(id => {
        const el = first(id);
        if (el) el.addEventListener('input', preview);
      });
      preview();
      /* دکمه‌های پیش‌فرض طول بازه (۱۰۰/۳۰۰/۵۰۰/۱۰۰۰/آزاد=۰) */
      document.querySelectorAll('.btpresets button[data-bars]').forEach(b =>
        b.addEventListener('click', () => {
          const inp = first('btsBars');
          if (!inp) return;
          inp.value = b.dataset.bars;
          preview();
        }));
      /* پیشنهاد برچسب از ران‌های قبلی */
      const tagList = first('btsTagList');
      if (tagList && typeof BacktestSessions !== 'undefined') {
        const seen = [];
        for (const s of BacktestSessions.sessions) for (const tg of (s.tags || []))
          if (tg && seen.indexOf(tg) < 0) seen.push(tg);
        tagList.innerHTML = seen.slice(0, 20)
          .map(tg => `<option value="${String(tg).replace(/"/g, '&quot;')}"></option>`).join('');
      }
      /* بازخوانی فهرست نمادها (بعد از به‌روزرسانی دیتاست) */
      const bReload = first('btsReloadSyms');
      if (bReload) bReload.addEventListener('click', async () => {
        try { await DataStore.init(); } catch (e) {}
        fillSymbolSelect();
        fillBacktestSyms();
        const last2 = readLastBtCfg();
        const symEl = first('btsSym');
        if (last2 && symEl && symEl.querySelector(`option[value="${last2.sym}"]`)) symEl.value = last2.sym;
        syncBacktestCard();
        preview();
        toast(t('btSymsReloaded'));
      });
      const go = randomDate => {
        const fromTxt = randomDate ? '' : val('btsFrom');
        const ms = fromTxt ? parseJalaliInput(fromTxt) : null;
        if (fromTxt && ms == null) { toast(t('badDate')); return; }
        const f = first('btsFrom');
        if (randomDate && f) f.value = '';
        closeStartPop();          /* تأیید کاربر → پاپ‌آپ بسته می‌شود */
        startBacktest({
          sym: val('btsSym'), tf: val('btsTF'), from: ms,
          bars: +val('btsBars') || 0,
          balance: +val('btsBal') || 0,
          riskPct: +val('btsRisk') || 0,
          name: val('btsTag'), tags: val('btsTag'),
        });
      };
      const bStart = first('btsStart');
      if (bStart) bStart.addEventListener('click', () => go(false));
      const bRand = first('btsRand');
      if (bRand) bRand.addEventListener('click', () => go(true));
      const bFrom = first('btsFrom');
      if (bFrom) bFrom.addEventListener('keydown', e => { if (e.key === 'Enter') go(false); });
    })();
    if (typeof BacktestSessions !== 'undefined' && BacktestSessions.setResumeHandler) {
      BacktestSessions.setResumeHandler(cfg => resumeSession(cfg));
    }

    document.getElementById('btnLong').addEventListener('click', () => submitOrder('long'));
    document.getElementById('btnShort').addEventListener('click', () => submitOrder('short'));
    const chartLong = document.getElementById('chartBtnLong');
    const chartShort = document.getElementById('chartBtnShort');
    if (chartLong) chartLong.addEventListener('click', ev => { ev.stopPropagation(); submitOrder('long'); });
    if (chartShort) chartShort.addEventListener('click', ev => { ev.stopPropagation(); submitOrder('short'); });
    const rwBtn = document.getElementById('btnResetWallet');
    if (rwBtn) rwBtn.addEventListener('click', () => {
      modal(`<h3>${t('walletResetQ')}</h3>
        <p class="hint">${t('walletResetHint')} ${fmtMoney(Trade.getSettings().capital)}$.</p>
        <div class="mbtns"><button id="mYes" class="bigbtn down">${t('walletResetConfirm')}</button>
        <button id="mNo" class="ghost">${t('walletResetCancel')}</button></div>`);
      document.getElementById('mYes').onclick = () => {
        Trade.resetAll(); updateWallet();
        document.getElementById('modal').hidden = true;
        toast(t('walletZeroed'));
      };
      document.getElementById('mNo').onclick = () =>
        document.getElementById('modal').hidden = true;
    });

    /* تب‌ها (settings دیگر تب نیست؛ فقط از صفحهٔ تمام‌صفحه باز می‌شود) */
    document.querySelectorAll('.sidetabs button').forEach(b =>
      b.addEventListener('click', () => {
        if (b.dataset.tab === 'settings') { openSettingsPage(); return; }
        document.querySelectorAll('.sidetabs button').forEach(x =>
          x.classList.toggle('on', x === b));
        document.querySelectorAll('.sidepane').forEach(p =>
          p.classList.toggle('on', p.id === 'tab-' + b.dataset.tab));
        if (b.dataset.tab === 'journal' && typeof Academy !== 'undefined') Academy.bump('journal');
        if (b.dataset.tab === 'journal' && typeof BacktestSessions !== 'undefined') {
          BacktestSessions.render();
          BacktestSessions.renderScope();   /* آکاردئون «دامنهٔ آمار» هم‌گام شود */
        }
        if (b.dataset.tab === 'backtest') { syncBacktestCard(); if (typeof BacktestSessions !== 'undefined') BacktestSessions.render(); }
        if (b.dataset.tab === 'skills' && typeof Skills !== 'undefined') Skills.render();
        if (b.dataset.tab === 'academy' && typeof Program !== 'undefined') Program.render();
        if (b.dataset.tab === 'coach' && typeof Prop !== 'undefined') Prop.renderPanel();
      }));

    /* سایدبار */
    document.getElementById('btnSide').addEventListener('click', () => {
      document.getElementById('layout').classList.toggle('side-hidden');
      Chart.dirty();
    });

    /* موبایل (<=900px): کشوی سایدبار پیش‌فرض بسته باشد تا روی چارت و دکمه‌های
       BUY/SELL حالت حدس نیفتد؛ با ▦ باز می‌شود. با رد شدن از بریک‌پوینت هم همگام می‌شود. */
    (function initSideDrawer() {
      const layout = document.getElementById('layout');
      let wasMobile = window.innerWidth <= 900;
      if (wasMobile) layout.classList.add('side-hidden');
      window.addEventListener('resize', () => {
        const mobile = window.innerWidth <= 900;
        if (mobile === wasMobile) return;
        wasMobile = mobile;
        layout.classList.toggle('side-hidden', mobile);
        Chart.dirty();
      });
    })();

    /* آکاردئون سایدبار: وضعیت باز/بسته در حافظهٔ محلی می‌ماند.
       کلید v2: یک بار چیدمانِ پیش‌فرضِ تمیزتر اعمال شود (مربی/مهارت/آموزش/تحلیل از تب‌ها
       رفتند و آکاردئون‌های کم‌کاربرد بسته شدند)؛ از این پس انتخاب کاربر مثل قبل حفظ می‌شود. */
    (function initAccordion() {
      const AKEY = 'tr-sidebar-groups-v2';
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem(AKEY) || '{}'); } catch (e) { saved = {}; }
      document.querySelectorAll('details.acc[data-acc]').forEach(d => {
        const k = d.dataset.acc;
        /* باگ قبلی: کلاسِ «open» در HTML هیچ‌وقت خوانده نمی‌شد، پس کاربرِ تازه همهٔ
           آکاردئون‌ها را بسته می‌دید. اکنون کلاس = پیش‌فرضِ باز، و انتخابِ ذخیره‌شدهٔ
           کاربر (اگر باشد) اولویت دارد. */
        const def = (k in saved) ? !!saved[k] : d.classList.contains('open');
        let shown = def;
        d.open = def;
        d.addEventListener('toggle', () => {
          if (d.open === shown) return;    /* تغییرِ خودِ برنامه (پیش‌فرض) ذخیره نمی‌شود */
          shown = d.open;
          let cur = {};
          try { cur = JSON.parse(localStorage.getItem(AKEY) || '{}'); } catch (e) { cur = {}; }
          cur[k] = d.open;
          try { localStorage.setItem(AKEY, JSON.stringify(cur)); } catch (e) {}
        });
      });
    })();
    const helpBtn = document.getElementById('btnHelp');
    if (helpBtn) helpBtn.addEventListener('click', showHelp);

    /* کیبورد */
    window.addEventListener('keydown', e => {
      if (e.target && typeof e.target.matches === 'function' && e.target.matches('input, select, textarea')) return;
      if (e.key === 'Escape') {
        /* صفحهٔ تنظیمات باز است → Esc هم آن را می‌بندد */
        const sp = document.getElementById('settingsPage');
        if (sp && !sp.hidden) { closeSettingsPage(); return; }
        /* پاپ‌آپ‌های بک‌تست با Esc بسته می‌شوند */
        const startPop = document.getElementById('btStartPop');
        if (startPop && !startPop.hidden) { startPop.hidden = true; return; }
        const finForm = document.getElementById('btFinishForm');
        if (finForm && !finForm.hidden && typeof BacktestSessions !== 'undefined') {
          BacktestSessions.closeFinishForm(); return;
        }
        /* پاپ‌آپ گزارش ران با Esc بسته می‌شود */
        if (typeof BacktestSessions !== 'undefined' && BacktestSessions.reportOpen &&
            BacktestSessions.reportOpen()) { BacktestSessions.closeReport(); return; }
        /* حالت «حد ضرر از چارت» با Esc لغو می‌شود */
        if (pickSLArmed) { setPickSL(false); return; }
        /* در حالت حدس: اول پاک‌کردن خط SL، بار دوم خروج از حالت حدس */
        if (S.mode === 'guess') {
          if (Guess.state === 'armed') { Guess.cancelChartSL(); Chart.dirty(); }
          else exitGuess();
        }
        return;
      }
      if (e.code === 'Space') { e.preventDefault(); if (S.mode === 'guess') { Guess.scroll(1); } else setPlaying(!S.playing); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); if (S.mode === 'guess') Guess.scroll(e.shiftKey ? 10 : 1); else step(e.shiftKey ? 10 : 1); }
      else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (S.mode === 'guess') Guess.scroll(-(e.shiftKey ? 10 : 1));
        else { S.cur = Math.max(S.sessionStart, S.cur - (e.shiftKey ? 10 : 1)); pushChart(); }
      }
      else if (e.key === 'r' || e.key === 'ر') { if (S.mode !== 'guess') startRandomSession(); }
      /* B = بک‌تست: سشن فعال → فرم «پایان و ثبت»؛ در غیر این صورت → تب بک‌تست */
      else if (e.key === 'b' || e.key === 'ذ') {
        if (typeof BacktestSessions !== 'undefined' && BacktestSessions.active)
          BacktestSessions.openFinishForm();
        else { setTab('backtest'); openStartPop(); }
      }
      else if (e.key === '+' || e.key === '=') zoom(1.3);
      else if (e.key === '-' || e.key === '_') zoom(1 / 1.3);
    });

    /* شروع: بیت‌کوین پیش‌فرض است؛ اگر کاربر غیرفعالش کرده باشد، نمادِ فعالِ سلکتور
       (به‌جای بیت‌کوینِ غیرفعال) لود می‌شود تا سلکتور و چارت یکی باشند.
       اگر کاربر «بازیابی موقعیت ریپلی» را روشن کرده باشد، همان نماد/تایم‌فریم/کندل
       برمی‌گردد تا ادامهٔ تمرین یک‌بارِ کلیک نخواهد. */
    const symSel = document.getElementById('symbolSel');
    const savedRp = (typeof Settings !== 'undefined' && Settings.get('backtest.restore'))
      ? readReplayState() : null;
    const validRp = savedRp && symSel.querySelector(`option[value="${savedRp.sym}"]`);
    const startSym = validRp ? savedRp.sym
      : (symSel.querySelector('option[value="btc"]') ? 'btc' : (symSel.value || 'btc'));
    await loadSymbol(startSym, !!validRp);
    if (validRp) {
      let restored = false;
      if (savedRp.tf && savedRp.tf !== S.tf && TF_MS[savedRp.tf]) await setTF(savedRp.tf, true);
      const idx = Agg.findIndex(S.rows, +savedRp.ts);
      if (idx >= 0) {
        S.cur = idx;
        const si = savedRp.startTs ? Agg.findIndex(S.rows, +savedRp.startTs) : -1;
        S.sessionStart = Math.max(0, Math.min(si >= 0 ? si : idx, idx));
        S.btEnd = (savedRp.btEnd != null && savedRp.btEnd > S.cur &&
                   savedRp.btEnd <= S.rows.length - 1) ? savedRp.btEnd : null;
        markDayStart();
        pushChart(true);
        restored = true;
        toast(t('btRestored'), 2600);
      }
      if (!restored) startRandomSession();   /* دادهٔ قدیمی/ناسازگار → رفتار قبلی */
    }
    Chart.setOffsetBars(+document.getElementById('rpOffset').value);
    S.loaded = true;
  }

  /* ---------- پشتیبان روزانهٔ خودکار + شمارندهٔ استفاده روی سرور محلی ---------- */
  function usageCounters() {
    const c = {trades: (typeof Trade !== 'undefined') ? Trade.wallet.trades : 0};
    try {
      const d = JSON.parse(localStorage.getItem('tr-drills-stats') || '{}');
      c.drills = (d.call?.n || 0) + (d.pattern?.n || 0) + (d.level?.n || 0);
    } catch (e) { c.drills = 0; }
    try {
      const p = JSON.parse(localStorage.getItem('tr-prop') || '{}');
      c.propAttempts = (p.history || []).length;
    } catch (e) { c.propAttempts = 0; }
    c.guessBest = (typeof Trade !== 'undefined') ? Trade.wallet.bestStreak : 0;
    return c;
  }

  async function autoBackup() {
    // Server-side usage counters/backups are restricted to the local developer server.
    if (!['localhost', '127.0.0.1', '::1'].includes(location.hostname)) return;
    try {
      /* شمارنده‌ها هر بار بازِ اپ به‌روز می‌شوند (سبک، بی‌خطر) */
      await fetch('/api/stats', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({counters: usageCounters()})});
    } catch (e) { /* سرور در دسترس نیست — بی‌سروصدا */ }
    if (!Settings.get('admin.autoBackup')) return;
    try {
      const flag = localStorage.getItem('tr-autobackup-day');
      const today = Journal.dayKey(Date.now());
      if (flag === today) return;
      localStorage.setItem('tr-autobackup-day', today);
      const body = Journal.exportAll(false);
      await fetch('/api/backups', {method: 'POST', headers: {'Content-Type': 'application/json'}, body});
    } catch (e) { /* سرور یا پنل در دسترس نیست — بی‌سروصدا */ }
  }

  function modal(html) {
    const m = document.getElementById('modal');
    document.getElementById('modalBox').innerHTML = html;
    m.hidden = false;
    m.onclick = e => { if (e.target === m) m.hidden = true; };
  }

  /* ---------- صفحهٔ تمام‌صفحهٔ تنظیمات (B9) ---------- */
  let settingsReturnTab = 'trade';
  function openSettingsPage() {
    const page = document.getElementById('settingsPage');
    if (!page) return;
    const onPane = document.querySelector('.sidepane.on');
    /* باگ قبلی: آرگومان دوم replace رشتهٔ *جانشین* است نه fallback؛ '/^tab-/' با 'trade'
       جایگزین می‌شد و 'tab-journal' → 'tradejournal' می‌داد، پس بعد از بستن تنظیمات
       همیشه به تبِ معامله برمی‌گشتیم. پیشوند حالا فقط حذف می‌شود. */
    if (onPane && onPane.id) settingsReturnTab = onPane.id.replace(/^tab-/, '') || 'trade';
    if (settingsReturnTab === 'settings') settingsReturnTab = 'trade';
    renderSettings();
    if (typeof I18n !== 'undefined') I18n.apply(page);
    page.hidden = false;
    App.state._settingsOpen = true;
  }
  function closeSettingsPage() {
    const page = document.getElementById('settingsPage');
    if (page) page.hidden = true;
    App.state._settingsOpen = false;
    /* برگرد به تبِ قبلیِ سایدبار */
    const btn = document.querySelector(`.sidetabs button[data-tab="${settingsReturnTab}"]`) ||
                document.querySelector('.sidetabs button[data-tab="trade"]');
    if (btn) btn.click();
  }

  return {
    init, aiContext, currentPrice, currentCandle, currentSym, exitGuess,
    toastTrade, toastPublic, setTFPublic, startScenarioSession,
    startBacktest, resumeSession, setTab, syncBacktestCard, fillBacktestSyms,
    openStartPop, toggleBacktest, syncBtToggle,
    get state() { return S; },
  };
})();

function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

window.addEventListener('DOMContentLoaded', () => App.init());
