/* backtest-sessions.js — تاریخچهٔ بک‌تست‌ها: ثبت هر ران، نمایش کارتی و مقایسهٔ ران‌ها
 *
 * ⚠ قاعدهٔ بنیادی شمارش (باگ v3 → v4): رکوردهای دفترچه زمان *کندلِ بازار* را در
 * `h.ts` دارند (app.js آن را از currentCandle()[0] می‌دهد)، در حالی که سشن با
 * ساعت *دیواری* شروع/تمام می‌شود. پس هرگز نمی‌شود معاملات یک ران را با مقایسهٔ
 * «الان» با «تاریخ کندل» پیدا کرد. سشن را با شمارش رکوردهای تاریخچه در لحظهٔ
 * شروع می‌شناسیم: معاملات این ران = جدیدترین `history.length - startN` رکورد.
 * ساعت دیواری فقط برای نمایشِ «کِی اجرا شد» و پنجرهٔ بازار (تاریخ اولین/آخرین
 * کندلِ همان ران) فقط برای نمایش و «ادامه» استفاده می‌شود.
 *
 * آمار از توابع آماری موجود journal.js (advancedStats) می‌آید؛ هیچ منطق محاسباتی
 * دوباره نوشته نشده است. ذخیره: localStorage کلید tr-backtest-sessions (v4).
 */
'use strict';

const BacktestSessions = (() => {
  const KEY = 'tr-backtest-sessions';
  const ACTIVE_KEY = 'tr-backtest-active';
  const MAX_TRADES = 400;          /* سقف رکورد ذخیره‌شده در هر سشن (حجم localStorage) */
  const STORE_SOFT_LIMIT = 3.4e6;  /* اگر رشتهٔ JSON از این بیشتر شد، جزئیات ران‌های قدیمی حذف می‌شود */

  let sessions = [];        // جدیدترین اول
  let active = null;        // {startN, startTs, startEquity, name, tags, cfg, marketFrom}
  const selIds = new Set(); // انتخاب‌های مقایسه (پایدار بین رندرها)
  let pendingFinish = false; // فرم پایان سشن باز است؟
  let compareOpen = false;   // خروجی مقایسه باز است؟

  const $ = id => (typeof document !== 'undefined' && document.getElementById) ? document.getElementById(id) : null;
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  /* ---------- متریک‌ها (برچسب دوزبانه + قالب نمایش) ---------- */
  /* betterHigh: مقدار بیشتر بهتر است؟ (برای رنگ نمودار مقایسه) */
  const METRICS = {
    winRatePct:   {fa: 'نرخ برد',     en: 'Win rate',       betterHigh: true},
    expectancyR:  {fa: 'انتظار (R)',  en: 'Expectancy (R)', betterHigh: true},
    avgR:         {fa: 'میانگین R',   en: 'Avg R',          betterHigh: true},
    profitFactor: {fa: 'ضریب سود',    en: 'Profit factor',  betterHigh: true},
    netPnl:       {fa: 'سود خالص',    en: 'Net P&L',        betterHigh: true},
    maxDrawdown:  {fa: 'حداکثر افت',  en: 'Max drawdown',   betterHigh: false},
    tradeCount:   {fa: 'تعداد معامله', en: 'Trades',         betterHigh: true},
  };
  const DEFAULT_METRIC = 'winRatePct';
  const PALETTE = ['#3d7dff', '#e0b23c', '#2ebd85', '#f0616d', '#a78bfa',
                   '#22d3ee', '#fb923c', '#f472b6', '#84cc16', '#60a5fa'];

  function metricLabel(key) {
    const m = METRICS[key];
    if (!m) return key;
    const en = typeof I18n !== 'undefined' && I18n.lang === 'en';
    return en ? m.en : m.fa;
  }
  /* مقدار خام متریک (ممکن است null باشد: PF بی‌نهایت) */
  function metricValue(s, key) {
    return s ? (s[key] == null ? null : s[key]) : null;
  }
  /* مقدار برای نمودار (null → 0 تا خط نشکند) */
  function metricChartValue(s, key) {
    const v = metricValue(s, key);
    return (v == null || !isFinite(v)) ? 0 : +v;
  }

  /* ---------- برچسب‌ها و پیکربندی سشن (برای «ادامه») ---------- */
  function normTags(t) {
    if (Array.isArray(t)) return t.map(x => String(x || '').trim()).filter(Boolean).slice(0, 8);
    return String(t || '').split(/[,،]/).map(x => x.trim()).filter(Boolean).slice(0, 8);
  }
  function normCfg(c) {
    c = c || {};
    const bars = +c.bars;
    const bal = +c.balance, rp = +c.riskPct;
    return {
      sym: c.sym || null,
      tf: c.tf || null,
      from: (c.from == null ? null : +c.from),
      bars: (isFinite(bars) && bars > 0) ? Math.round(bars) : 0,
      balance: isFinite(bal) && bal > 0 ? bal : null,
      riskPct: isFinite(rp) && rp > 0 ? rp : null,
    };
  }

  /* ---------- هستهٔ خالص (تست‌پذیر) ---------- */
  /* فیلتر معاملات در بازهٔ بستهٔ [from, to] بر اساس زمان کلوزِ معامله.
     (برای سشن‌های جدید استفاده نمی‌شود؛ برای سازگاری و پنجرهٔ سشن‌های قدیمی می‌ماند.) */
  function filterHistory(history, from, to) {
    return (history || []).filter(h => {
      const ts = +h.ts;
      return isFinite(ts) && ts >= from && ts <= to;
    });
  }

  /* معاملاتِ یک سشنِ در جریان: جدیدترین رکوردها از لحظهٔ شروع (بدون نگاه به ساعت دیواری) */
  function subsetFor(act, history) {
    const h = history || [];
    if (!act) return [];
    if (isFinite(+act.startN)) {
      const n = Math.max(0, Math.min(h.length, h.length - (+act.startN)));
      return n > 0 ? h.slice(0, n) : [];
    }
    /* سشن‌های قدیمی (بدون startN) → همان منطق قبلی: پنجرهٔ زمانی */
    const to = (act.endTs != null) ? +act.endTs : Date.now();
    return filterHistory(h, +act.startTs, to);
  }

  function uniq(arr) {
    const out = [];
    for (const v of arr) if (v && out.indexOf(v) < 0) out.push(v);
    return out;
  }

  function genId() {
    return 'bt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function r2(v) { return Math.round((+v || 0) * 100) / 100; }

  /* رکورد فشردهٔ یک معامله: [ts, sym, dir, entry, exit, pnl, r, tf, reason, riskPct] */
  function compactTrade(h) {
    return [
      +h.ts || 0, String(h.sym || ''), h.dir === 'short' ? 's' : 'l',
      +h.entry || 0, +h.exit || 0, r2(h.pnl), r2(h.r), String(h.tf || ''),
      String(h.reason || ''), (h.riskPct == null ? null : r2(h.riskPct)),
    ];
  }
  function expandTrade(a) {
    if (!Array.isArray(a)) return null;
    return {
      ts: +a[0] || 0, sym: a[1] || '', dir: a[2] === 's' ? 'short' : 'long',
      entry: +a[3] || 0, exit: +a[4] || 0, pnl: +a[5] || 0, r: +a[6] || 0,
      tf: a[7] || '', reason: a[8] || '', riskPct: (a[9] == null ? null : +a[9]),
    };
  }
  /* منحنی سود انباشته از ترتیب قدیم→جدید (نقطهٔ صفر = شروع ران) */
  function curveOf(chrono) {
    const c = [0], cr = [0];
    let acc = 0, accR = 0;
    for (const h of chrono) {
      acc += (+h.pnl || 0); accR += (+h.r || 0);
      c.push(r2(acc)); cr.push(r2(accR));
    }
    return {curve: c, curveR: cr};
  }

  /* ساخت رکورد سشن از معاملات یک ران — آمار از journal.js می‌آید */
  function buildSession(history, opts) {
    opts = opts || {};
    if (typeof Journal === 'undefined' || !Journal.advancedStats) return null;
    const from = +opts.from, to = +opts.to;
    let subset;
    if (Array.isArray(opts.records)) subset = opts.records.slice();
    else if (isFinite(from) && isFinite(to)) {
      if (to < from) return null;
      subset = filterHistory(history, from, to);              /* سازگاری با فیلتر پنجرهٔ زمانی */
    } else subset = (history || []).slice();                   /* بدون پنجره: همهٔ رکوردهای داده‌شده */
    if (!subset.length) return null;
    let startEquity = +opts.startEquity;
    if (!isFinite(startEquity) || startEquity <= 0) startEquity = +opts.capital;
    if (!isFinite(startEquity) || startEquity <= 0) startEquity = 8000;
    const adv = Journal.advancedStats(subset, startEquity);
    const rs = subset.map(h => h.r || 0);
    const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0;
    const pf = adv.profitFactor;
    const chrono = subset.slice().reverse();
    const cc = curveOf(chrono);
    const startTs = opts.startTs != null ? +opts.startTs : from;
    const endTs = opts.endTs != null ? +opts.endTs : to;
    const first = chrono[0] || {}, last = chrono[chrono.length - 1] || {};
    const mFrom = (opts.marketFrom != null && isFinite(+opts.marketFrom)) ? +opts.marketFrom
      : (isFinite(+first.ts) ? +first.ts : null);
    const mTo = (opts.marketTo != null && isFinite(+opts.marketTo)) ? +opts.marketTo
      : (isFinite(+last.ts) ? +last.ts : null);
    const kept = chrono.slice(-MAX_TRADES);
    return {
      v: 4,
      id: opts.id || genId(),
      label: String(opts.label || '').trim(),
      startTs: isFinite(startTs) ? startTs : Date.now(),
      endTs: isFinite(endTs) ? endTs : Date.now(),
      marketFrom: mFrom,
      marketTo: mTo,
      tradeCount: adv.n,
      winCount: (adv.wins != null) ? adv.wins : subset.filter(h => (+h.pnl || 0) >= 0).length,
      winRatePct: adv.winRate * 100,
      profitFactor: isFinite(pf) ? pf : null,     /* بی‌نهایت در JSON معنا ندارد */
      expectancyR: adv.expectancyR,
      expectancyMoney: adv.expectancy,
      netPnl: adv.netPnl,
      maxDrawdown: adv.maxDD,
      avgR,
      sumR: r2(avgR * subset.length),
      bestR: rs.length ? Math.max.apply(null, rs) : 0,
      worstR: rs.length ? Math.min.apply(null, rs) : 0,
      symbols: uniq(subset.map(h => h.sym || h.symName || '')),
      curve: cc.curve,
      curveR: cc.curveR,
      trades: kept.map(compactTrade),
      tradesOmitted: Math.max(0, chrono.length - kept.length),
      tags: normTags(opts.tags),
      cfg: normCfg(opts.cfg),
      note: String(opts.note || '').trim(),
      fromId: opts.fromId || null,
      createdAt: opts.createdAt != null ? opts.createdAt : Date.now(),
    };
  }

  /* معاملات بازکردنیِ یک سشن (برای صفحهٔ جزئیات و CSV) */
  function sessionTrades(s) {
    return ((s && s.trades) || []).map(expandTrade).filter(Boolean);
  }

  /* نقاط نمودار خطی برای مقایسه (به ترتیب زمانیِ آرایهٔ ورودی) */
  function chartPoints(values, W, H) {
    const n = values.length;
    if (!n) return [];
    let min = Infinity, max = -Infinity;
    for (const v of values) { if (v < min) min = v; if (v > max) max = v; }
    if (!isFinite(min)) { min = 0; max = 1; }
    if (max - min < 1e-9) { min -= 1; max += 1; }
    const padT = 8, padB = 10;
    return values.map((v, i) => {
      const x = n > 1 ? i / (n - 1) * W : W / 2;
      const y = H - padB - (v - min) / (max - min) * (H - padT - padB);
      return [+x.toFixed(1), +y.toFixed(1)];
    });
  }

  /* نقاط یک منحنی سود با مقیاس مشترک (برای اورلی مقایسه) */
  function curveToPoints(curve, n, W, H, scale) {
    const arr = curve || [];
    if (!arr.length || !n) return [];
    const min = scale ? scale.min : Math.min(0, Math.min.apply(null, arr));
    const max = scale ? scale.max : Math.max(0, Math.max.apply(null, arr));
    const span = (max - min) < 1e-9 ? 1 : (max - min);
    const padT = 8, padB = 10;
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const x = n > 1 ? i / (n - 1) * W : W / 2;
      const y = H - padB - (arr[i] - min) / span * (H - padT - padB);
      out.push([+x.toFixed(1), +y.toFixed(1)]);
    }
    return out;
  }
  function scaleOf(curves) {
    let min = 0, max = 0;
    for (const c of (curves || [])) for (const v of (c || [])) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (max - min < 1e-9) { min = -1; max = 1; }
    return {min: min, max: max};
  }


  /* ---------- ذخیره / بازیابی ---------- */
  function loadSessions() {
    try {
      const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
      sessions = Array.isArray(arr) ? arr.filter(s => s && s.id) : [];
    } catch (e) { sessions = []; }
  }
  /* نوشتن با سقف نرم: اگر حجم زیاد شد، جزئیات معاملات ران‌های قدیمی‌تر حذف می‌شود
     (آمار و منحنی می‌ماند) تا localStorage پر نشود و هیچ‌وقت خطا نخوریم. */
  function saveSessions() {
    let raw = '';
    try {
      raw = JSON.stringify(sessions);
      if (raw.length > STORE_SOFT_LIMIT) {
        const oldest = sessions.slice().sort((a, b) => (+a.createdAt || 0) - (+b.createdAt || 0));
        for (const s of oldest) {
          if (raw.length <= STORE_SOFT_LIMIT) break;
          if (s.trades && s.trades.length) {
            s.tradesOmitted = (s.tradesOmitted || 0) + s.trades.length;
            s.trades = [];
            raw = JSON.stringify(sessions);
          }
        }
      }
      localStorage.setItem(KEY, raw);
    } catch (e) {
      /* حافظه پر است: به‌جای شکست، فقط آمار (بدون معاملات) را ذخیره کن */
      try {
        for (const s of sessions) {
          if (s.trades && s.trades.length) {
            s.tradesOmitted = (s.tradesOmitted || 0) + s.trades.length;
            s.trades = [];
          }
        }
        localStorage.setItem(KEY, JSON.stringify(sessions));
      } catch (e2) {}
    }
  }
  function loadActive() {
    try {
      const a = JSON.parse(localStorage.getItem(ACTIVE_KEY) || 'null');
      active = (a && isFinite(+a.startTs))
        ? {startN: (a.startN == null ? null : +a.startN),
           startTs: +a.startTs,
           startEquity: +a.startEquity || 0,
           marketFrom: (a.marketFrom == null ? null : +a.marketFrom),
           name: String(a.name || ''), tags: normTags(a.tags), cfg: normCfg(a.cfg),
           fromId: a.fromId || null}
        : null;
    } catch (e) { active = null; }
  }
  function saveActive() {
    try {
      if (active) localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
      else localStorage.removeItem(ACTIVE_KEY);
    } catch (e) {}
  }

  /* ---------- دسترسی به منابع دو ماژول دیگر ---------- */
  function walletHistory() {
    return (typeof Trade !== 'undefined' && Trade.wallet && Array.isArray(Trade.wallet.history))
      ? Trade.wallet.history : [];
  }
  function capitalNow() {
    if (typeof Trade !== 'undefined') {
      if (Trade.wallet && isFinite(+Trade.wallet.bal) && +Trade.wallet.bal > 0) return +Trade.wallet.bal;
      try { const c = +Trade.getSettings().capital; if (isFinite(c) && c > 0) return c; } catch (e) {}
    }
    return 8000;
  }
  function dispSymbols(keys) {
    return (keys || []).map(k => {
      if (typeof SYMBOLS === 'undefined') return k;
      const meta = SYMBOLS.find(s => s.key === k || s.name === k);
      if (!meta) return k;
      return (typeof I18n !== 'undefined' && I18n.symName) ? I18n.symName(meta.key, meta.name) : meta.name;
    });
  }



  /* ---------- کنش‌ها ---------- */
  function start(opts) {
    opts = opts || {};
    if (active) { toast(t('btAlreadyActive')); return null; }
    const now = opts.now != null ? +opts.now : Date.now();
    const hist = walletHistory();
    const cfg = normCfg(opts.cfg);
    active = {
      startN: (opts.startN != null && isFinite(+opts.startN)) ? +opts.startN : hist.length,
      startTs: now,
      startEquity: capitalNow(),
      marketFrom: (opts.marketFrom != null && isFinite(+opts.marketFrom)) ? +opts.marketFrom : cfg.from,
      name: String(opts.name || '').trim(),
      tags: normTags(opts.tags),
      cfg: cfg,
      fromId: opts.fromId || null,
    };
    saveActive();
    toast(t('btStarted'));
    render();
    return active;
  }

  /* رانِ بدون معامله هم ارزش ثبت دارد («۵۰۰ کندل جلو رفتم و دست نگه داشتم») */
  function buildEmptySession(opts) {
    opts = opts || {};
    const now = Date.now();
    return {
      v: 4, id: opts.id || genId(),
      label: String(opts.label || '').trim(),
      startTs: +opts.startTs || now, endTs: +opts.endTs || now,
      marketFrom: (opts.marketFrom == null ? null : +opts.marketFrom),
      marketTo: (opts.marketTo == null ? null : +opts.marketTo),
      tradeCount: 0, winCount: 0, winRatePct: 0, profitFactor: null,
      expectancyR: 0, expectancyMoney: 0, netPnl: 0, maxDrawdown: 0, avgR: 0, sumR: 0,
      bestR: 0, worstR: 0, symbols: [],
      curve: [0], curveR: [0], trades: [], tradesOmitted: 0, empty: true,
      tags: normTags(opts.tags), cfg: normCfg(opts.cfg),
      note: String(opts.note || '').trim(),
      fromId: opts.fromId || null,
      createdAt: opts.createdAt != null ? +opts.createdAt : now,
    };
  }

  function finish(opts) {
    opts = opts || {};
    if (!active) { toast(t('btNoActive')); return null; }
    const now = opts.now != null ? +opts.now : Date.now();
    const subset = subsetFor(active, walletHistory());
    const shared = {
      startTs: active.startTs, endTs: now,
      label: (opts.label != null) ? opts.label : active.name,
      note: opts.note,
      tags: (opts.tags != null) ? opts.tags : active.tags,
      cfg: opts.cfg || active.cfg,
      startEquity: active.startEquity, capital: capitalNow(),
      marketFrom: active.marketFrom, marketTo: opts.marketTo,
      fromId: opts.fromId || active.fromId,
      id: opts.id,
    };
    const s = subset.length
      ? buildSession(null, Object.assign({records: subset}, shared))
      : (opts.allowEmpty ? buildEmptySession(Object.assign({createdAt: now}, shared)) : null);
    if (!s) { toast(t('btNoTrades')); return null; }   /* سشن باز می‌ماند و چیزی ذخیره نمی‌شود */
    sessions.unshift(s);
    saveSessions();
    active = null; saveActive();
    pendingFinish = false;
    toast(t('btSaved'));
    render();
    return s;
  }

  function cancelActive() {
    if (!active) return false;
    active = null; saveActive();
    pendingFinish = false;
    toast(t('btCanceled'));
    render();
    return true;
  }

  /* باز/بسته‌کردن فرم پایان — از دکمه‌های نوار پایین و پنل صدا زده می‌شود */
  function openFinishForm() {
    if (!active) { toast(t('btNoActive')); return false; }
    pendingFinish = true;
    render();
    const l = $('btLabel');
    if (l && l.focus) l.focus();
    return true;
  }
  function closeFinishForm() { pendingFinish = false; render(); }

  function remove(id) {
    const i = sessions.findIndex(s => s.id === id);
    if (i < 0) return false;
    sessions.splice(i, 1);
    selIds.delete(id);
    saveSessions();
    if (selected().length < 2) compareOpen = false;
    toast(t('btDeleted'));
    render();
    return true;
  }

  /* تأیید دوگانه (مطابق الگوی مودالِ پروژه) قبل از حذف */
  function confirmRemove(id) {
    const s = sessionById(id);
    if (!s) return;
    const m = $('modal'), box = $('modalBox');
    if (!m || !box) { remove(id); return; }
    box.innerHTML = `
      <h3>${t('btDeleteQ')}</h3>
      <p class="hint">${t('btDeleteHint')}</p>
      <div class="brkrow"><span>${esc(sessionTitle(s))}</span>
        <b class="num">${faDateTime(s.startTs)}</b></div>
      <div class="mbtns"><button id="btDelYes" class="bigbtn down">${t('btDelete')}</button>
        <button id="btDelNo" class="ghost">${t('btDiscard')}</button></div>`;
    m.hidden = false;
    $('btDelYes').onclick = () => { m.hidden = true; remove(id); };
    $('btDelNo').onclick = () => { m.hidden = true; };
  }

  /* ---------- ویرایش، فیلتر، آمار زنده، ادامهٔ سشن ---------- */
  /* ویرایش نام/برچسب/یادداشت یک سشن (بدون دست‌زدن به آمار) */
  function update(id, patch) {
    const s = sessionById(id);
    if (!s || !patch) return null;
    if ('label' in patch) s.label = String(patch.label || '').trim();
    if ('note'  in patch) s.note  = String(patch.note  || '').trim();
    if ('tags'  in patch) s.tags  = normTags(patch.tags);
    s.updatedAt = Date.now();
    saveSessions();
    render();
    return s;
  }

  /* مودال ویرایش نام/برچسب/یادداشت یک ران */
  function editModal(id) {
    const s = sessionById(id);
    if (!s) return false;
    const m = $('modal'), box = $('modalBox');
    if (!m || !box) return false;
    box.innerHTML = `
      <h3>${t('btsEdit')}</h3>
      <label class="btfield"><span>${t('btLabel')}</span>
        <input type="text" id="btEditLabel" value="${esc(s.label || '')}"></label>
      <label class="btfield"><span>${t('btsTags')}</span>
        <input type="text" id="btEditTags" value="${esc((s.tags || []).join('، '))}"
          placeholder="${esc(t('btsTagsPh'))}"></label>
      <label class="btfield"><span>${t('btNote')}</span>
        <textarea id="btEditNote" rows="2">${esc(s.note || '')}</textarea></label>
      <div class="mbtns">
        <button id="btEditSave" class="bigbtn up">${t('btSave')}</button>
        <button id="btEditCancel" class="ghost">${t('btDiscard')}</button>
      </div>`;
    m.hidden = false;
    const el = i => $(i);
    el('btEditSave').onclick = () => {
      update(id, {
        label: el('btEditLabel').value, tags: el('btEditTags').value, note: el('btEditNote').value,
      });
      m.hidden = true;
      toast(t('btsSaved'));
    };
    el('btEditCancel').onclick = () => { m.hidden = true; };
    return true;
  }

  /* فیلتر + مرتب‌سازی خالص روی لیست سشن‌ها (تست‌پذیر، بدون DOM) */
  function filterSessions(list, q, sym, sort, tag) {
    const term = String(q || '').trim().toLowerCase();
    const out = (list || []).filter(s => {
      if (!s) return false;
      if (sym && (s.symbols || []).indexOf(sym) < 0) return false;
      if (tag && (s.tags || []).indexOf(tag) < 0) return false;
      if (!term) return true;
      const hay = [s.label, s.note, (s.tags || []).join(' '), (s.symbols || []).join(' ')]
        .join(' ').toLowerCase();
      return hay.indexOf(term) >= 0;
    });
    const by = sort || 'date';
    return out.slice().sort((a, b) => {
      if (by === 'pnl')    return (+b.netPnl || 0) - (+a.netPnl || 0);
      if (by === 'pnlAsc') return (+a.netPnl || 0) - (+b.netPnl || 0);
      if (by === 'win')    return (+b.winRatePct || 0) - (+a.winRatePct || 0);
      if (by === 'trades') return (+b.tradeCount || 0) - (+a.tradeCount || 0);
      if (by === 'exp')    return (+b.expectancyR || 0) - (+a.expectancyR || 0);
      if (by === 'dd')     return (+a.maxDrawdown || 0) - (+b.maxDrawdown || 0);
      if (by === 'market') return (+b.marketFrom || +b.startTs || 0) - (+a.marketFrom || +a.startTs || 0);
      return (+b.startTs || 0) - (+a.startTs || 0);   /* پیش‌فرض: جدیدترین اول */
    });
  }

  /* آمار سشن در جریان (بدون ذخیره) — پایهٔ نوار زنده و چیپ نوار پایین */
  function liveStats(now, marketTs) {
    if (!active) return null;
    const to = now != null ? +now : Date.now();
    const zero = {tradeCount: 0, winRatePct: 0, netPnl: 0, sumR: 0, avgR: 0, expectancyR: 0,
                  expectancyMoney: 0, maxDrawdown: 0, profitFactor: 0, symbols: [], curve: [0]};
    const subset = subsetFor(active, walletHistory());
    if (!subset.length) return zero;
    const s = buildSession(null, {
      records: subset, startTs: active.startTs, endTs: to,
      startEquity: active.startEquity, capital: capitalNow(),
      marketFrom: active.marketFrom, marketTo: marketTs,
    });
    return s || zero;
  }

  function sessionById(id) {
    return sessions.find(s => s.id === id) || null;
  }

  /* بایگانی یک سشن به‌صورت JSON (بازگردانی دستی با import پشتیبان) */
  function exportSession(id) {
    const s = sessionById(id);
    return s ? JSON.stringify(s, null, 1) : null;
  }

  /* CSV معاملات یک سشن */
  function exportSessionCSV(id) {
    const s = sessionById(id);
    if (!s) return null;
    const csvEsc = v => {
      const x = (v == null) ? '' : String(v);
      return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x;
    };
    const head = ['ts', 'iso', 'sym', 'dir', 'entry', 'exit', 'pnl', 'r', 'tf', 'reason', 'riskPct'];
    const rows = sessionTrades(s).map(t => [
      t.ts, new Date(t.ts || 0).toISOString(), t.sym, t.dir, t.entry, t.exit,
      t.pnl, t.r, t.tf, t.reason, t.riskPct,
    ].map(csvEsc).join(','));
    return '\ufeff' + head.join(',') + '\n' + rows.join('\n');
  }

  /* پیکربندی «ادامه»: پنجرهٔ همان سشن تا دوباره قابل بازکردن باشد */
  function resume(id) {
    const s = sessionById(id);
    if (!s || !s.cfg || !s.cfg.sym) return null;
    return s.cfg;
  }
  /* هوک تزریقی: app چارت را روی همان پنجره برمی‌گرداند */
  let onResume = null;
  function setResumeHandler(fn) { onResume = fn; }
  function requestResume(id) {
    const s = sessionById(id);
    const cfg = resume(id);
    if (!cfg) { toast(t('btsNoCfg')); return false; }
    const next = Object.assign({}, cfg, {
      name: s.label ? s.label + ' ↻' : '',
      tags: (s.tags || []).join('، '),
      fromId: id,
    });
    if (onResume) { onResume(next, id); return true; }
    toast(t('btsNoCfg'));
    return false;
  }


  /* ---------- دامنهٔ آمار: کدام معاملات وارد دفترچه/مهارت شوند؟ ---------- */
  const SCOPE_KEY = 'tr-stats-scope';
  function getScope() {
    try { return localStorage.getItem(SCOPE_KEY) || 'all'; } catch (e) { return 'all'; }
  }
  function setScope(v) {
    try { localStorage.setItem(SCOPE_KEY, String(v || 'all')); } catch (e) {}
    renderScope();
    if (typeof Journal !== 'undefined' && Journal.renderAll) { try { Journal.renderAll(); } catch (e) {} }
    if (typeof Skills !== 'undefined' && Skills.render) { try { Skills.render(); } catch (e) {} }
  }
  /* معاملات یک سشن: اول رکوردهای ذخیره‌شده؛ سشن‌های قدیمی → پنجرهٔ بازار */
  function historyFor(scope) {
    const all = walletHistory();
    if (!scope || scope === 'all') return all;
    const s = (scope === 'last') ? sessions[0] : sessionById(scope);
    if (!s) return [];
    const tr = sessionTrades(s);
    if (tr.length) return tr;
    if (isFinite(+s.marketFrom) && isFinite(+s.marketTo))
      return filterHistory(all, +s.marketFrom, +s.marketTo);
    return [];
  }
  /* API عمومی برای دفترچه/مهارت‌ها */
  function scopedHistory() { return historyFor(getScope()); }

  /* ---------- انتخاب برای مقایسه ---------- */
  function selected() {
    return sessions.filter(s => selIds.has(s.id));
  }
  function selectedChrono() {
    return selected().slice().sort((a, b) => a.startTs - b.startTs);
  }
  function selectAll(vis) {
    const list = (vis && vis.length) ? vis : sessions;
    for (const s of list) selIds.add(s.id);
    render();
  }
  function clearSelection() { selIds.clear(); compareOpen = false; render(); }

  /* ---------- قالب‌بندی ---------- */
  function signedR(v) {
    const n = +v || 0;
    return (n >= 0 ? '+' : '−') + faNum(Math.abs(n).toFixed(2)) + 'R';
  }
  function sessionTitle(s) {
    return (s && s.label) ? s.label : t('btNoLabel');
  }
  function fmtMetric(s, key) {
    const v = metricValue(s, key);
    if (key === 'winRatePct') return fmtPct(+v || 0);
    if (key === 'profitFactor') return v == null ? '∞' : faNum((+v).toFixed(2));
    if (key === 'expectancyR' || key === 'avgR') return signedR(v);
    if (key === 'netPnl' || key === 'expectancyMoney') return fmtMoney(+v || 0, 0) + '$';
    if (key === 'maxDrawdown') return faNum(((+v || 0) * 100).toFixed(2)) + pctSign();
    if (key === 'tradeCount') return faNum(+v || 0);
    return v == null ? '—' : faNum(+v);
  }
  function moneyCls(v) { return (+v || 0) >= 0 ? 'up' : 'down'; }
  function tfLabel(tf) {
    if (!tf) return '';
    const en = (typeof I18n !== 'undefined' && I18n.lang === 'en');
    const map = en ? (typeof TF_EN !== 'undefined' ? TF_EN : {}) : (typeof TF_FA !== 'undefined' ? TF_FA : {});
    return map[tf] || tf;
  }
  /* پنجرهٔ بازار: «۱۴۰۳/۰۵/۰۱ → ۱۴۰۳/۰۶/۱۲» */
  function windowLabel(s) {
    const a = +s.marketFrom, b = +s.marketTo;
    if (!isFinite(a) && !isFinite(b)) return '';
    if (isFinite(a) && isFinite(b)) return faDateTime(a) + ' → ' + faDateTime(b);
    return faDateTime(isFinite(a) ? a : b);
  }
  /* مدت ران: «۱۲ دقیقه» */
  function durationLabel(s) {
    const ms = (+s.endTs || 0) - (+s.startTs || 0);
    if (!isFinite(ms) || ms <= 0) return '';
    const min = Math.round(ms / 60000);
    if (min < 60) return tfmt('btMinutes', {n: faNum(min)});
    const h = Math.floor(min / 60), m = min % 60;
    return tfmt('btHours', {n: faNum(h), m: faNum(m)});
  }

  /* ---------- نمودارهای SVG کوچک ---------- */
  /* اسپارک‌لاین منحنی سود یک سشن */
  function sparkSVG(curve, W, H) {
    const arr = (curve && curve.length > 1) ? curve : null;
    if (!arr) return `<div class="bti-nocurve">${esc(t('btNoCurve'))}</div>`;
    const pts = chartPoints(arr, W, H);
    const last = arr[arr.length - 1];
    const col = last >= 0 ? '#2ebd85' : '#f0616d';
    const zero = chartPoints([0, 0], W, H)[0][1];
    return `<svg class="bti-sparksvg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="${zero}" x2="${W}" y2="${zero}" stroke="rgba(255,255,255,.16)" stroke-width="1" stroke-dasharray="3 3"/>
      <polyline points="${pts.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="${col}" stroke-width="1.6"/>
    </svg>`;
  }


  /* ---------- تاریخچهٔ بک‌تست‌ها: کارت‌ها ---------- */
  function statCell(label, value, cls) {
    return `<div class="bti-cell"><small>${esc(label)}</small><b class="num ${cls || ''}">${value}</b></div>`;
  }

  function cardHTML(s) {
    const syms = dispSymbols(s.symbols).join(' · ') || '—';
    const tfs = uniq((s.trades || []).map(t => t[7]).filter(Boolean));
    const tfTxt = (s.cfg && s.cfg.tf) ? tfLabel(s.cfg.tf) : tfs.map(tfLabel).join('/');
    const win = windowLabel(s);
    const dur = durationLabel(s);
    const tags = (s.tags || []).map(x => `<span class="bti-tag">${esc(x)}</span>`).join('');
    const cfgBars = (s.cfg && s.cfg.bars) ? tfmt('btBarsChip', {n: faNum(s.cfg.bars)}) : t('btBarsFreeChip');
    const tradeNote = (s.tradesOmitted > 0)
      ? `<span class="bti-warn" title="${esc(t('btTradesTrim'))}">${tfmt('btTradesMore', {n: faNum(s.tradesOmitted)})}</span>` : '';
    return `
    <article class="btitem${selIds.has(s.id) ? ' sel' : ''}${s.empty ? ' empty' : ''}" data-card="${esc(s.id)}">
      <div class="bti-head">
        <label class="bti-pick" title="${esc(t('btPickTip'))}">
          <input type="checkbox" data-sel="${esc(s.id)}" ${selIds.has(s.id) ? 'checked' : ''}
            aria-label="${esc(t('btCompare'))}">
        </label>
        <div class="bti-title">
          <b>${esc(sessionTitle(s))}</b>
          <small class="dim">${esc(syms)}${tfTxt ? ' · ' + esc(tfTxt) : ''} · ${esc(cfgBars)}</small>
        </div>
        <div class="bti-actions">
          <button class="mini" data-resume="${esc(s.id)}" title="${esc(t('btsResume'))}">↺</button>
          <button class="mini" data-edit="${esc(s.id)}" title="${esc(t('btsEdit'))}">✎</button>
          <button class="mini" data-detail="${esc(s.id)}" title="${esc(t('btOpenDetail'))}">📄</button>
          <button class="mini" data-export="${esc(s.id)}" title="${esc(t('btExportOne'))}">⬇</button>
          <button class="mini danger" data-del="${esc(s.id)}" title="${esc(t('btDelete'))}">🗑</button>
        </div>
      </div>
      <div class="bti-meta">
        <span title="${esc(t('btRanAt'))}">🗓 ${esc(faDateTime(s.startTs))}</span>
        ${win ? `<span title="${esc(t('btMarketWin'))}">📈 ${esc(win)}</span>` : ''}
        ${dur ? `<span>⏱ ${esc(dur)}</span>` : ''}
        ${s.fromId ? `<span class="bti-cont" title="${esc(t('btFromRunTip'))}">↻ ${esc(t('btFromRun'))}</span>` : ''}
      </div>
      <div class="bti-stats">
        ${statCell(t('j.trades'), fmtMetric(s, 'tradeCount'))}
        ${statCell(t('j.win'), fmtMetric(s, 'winRatePct'))}
        ${statCell(t('j.expR'), fmtMetric(s, 'expectancyR'), moneyCls(s.expectancyR))}
        ${statCell(t('j.pf'), fmtMetric(s, 'profitFactor'))}
        ${statCell(t('j.pnl'), fmtMoney(s.netPnl || 0, 0) + '$', moneyCls(s.netPnl))}
        ${statCell(t('j.dd'), fmtMetric(s, 'maxDrawdown'), 'down')}
      </div>
      <div class="bti-spark">${sparkSVG(s.curve, 300, 40)}</div>
      ${(tags || tradeNote) ? `<div class="bti-foot">${tags}${tradeNote}</div>` : ''}
      ${s.note ? `<p class="bti-note">${esc(s.note)}</p>` : ''}
    </article>`;
  }

  /* گزینه‌های فیلتر از خودِ سشن‌ها ساخته می‌شود (نماد و برچسب) */
  function fillSelect(sel, items, allLabel, cur, labelOf) {
    sel.innerHTML = `<option value="">${esc(allLabel)}</option>` +
      items.map(k => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(labelOf ? labelOf(k) : k)}</option>`).join('');
  }
  function renderFilterSyms() {
    const sel = $('btFilterSym');
    if (!sel) return;
    const cur = sel.value || '';
    const syms = [];
    for (const s of sessions) for (const k of (s.symbols || [])) if (syms.indexOf(k) < 0) syms.push(k);
    fillSelect(sel, syms, t('btsAllSyms'), cur, k => dispSymbols([k])[0]);
  }
  function renderFilterTags() {
    const sel = $('btFilterTag');
    if (!sel) return;
    const cur = sel.value || '';
    const tags = [];
    for (const s of sessions) for (const k of (s.tags || [])) if (tags.indexOf(k) < 0) tags.push(k);
    fillSelect(sel, tags.slice(0, 40), t('btAllTags'), cur);
  }

  function currentFilters() {
    const q = $('btFilterQ'), sym = $('btFilterSym'), sort = $('btSort'), tag = $('btFilterTag');
    return {q: q ? q.value : '', sym: sym ? sym.value : '',
            sort: sort ? sort.value : 'date', tag: tag ? tag.value : ''};
  }
  function visibleSessions() {
    const f = currentFilters();
    return filterSessions(sessions, f.q, f.sym, f.sort, f.tag);
  }

  /* رندر کارت‌های تاریخچه (جانشین جدول قبلی — باگ نسخهٔ تکراری همین‌جا رفع شد) */
  function renderCards() {
    const wrap = $('btCards');
    const cnt = $('btCount');
    if (cnt) cnt.textContent = sessions.length ? faNum(sessions.length) : '';
    renderCompareBar();               /* نوار مقایسه همیشه هم‌گام شود، حتی با صفر سشن */
    if (!wrap) return;
    if (!sessions.length) {
      wrap.innerHTML = `<p class="hint btempty">${esc(t('btNoSessions'))}</p>`;
      return;
    }
    const vis = visibleSessions();
    if (!vis.length) {
      wrap.innerHTML = `<p class="hint btempty">${esc(t('btsNoMatch'))}</p>`;
      return;
    }
    wrap.innerHTML = vis.map(cardHTML).join('');
    const selBtn = $('btnBtSelAll'), clrBtn = $('btnBtSelNone');
    const nSel = selected().length;
    if (selBtn) selBtn.disabled = (nSel >= vis.length);
    if (clrBtn) clrBtn.disabled = !nSel;
    const visInfo = $('btVisCount');
    if (visInfo) visInfo.textContent = (vis.length !== sessions.length) ? tfmt('btShown', {n: faNum(vis.length)}) : '';
  }
  /* نام قدیمی: هر جای دیگر اپ (تب‌ها/زبان) این را صدا می‌زند */
  function renderTable() { renderCards(); }



  /* ---------- مقایسهٔ ران‌ها ---------- */
  function renderCompareBar() {
    const bar = $('btCompareBar');
    if (!bar) return;
    const n = selected().length;
    bar.hidden = n < 1;
    if (n < 2) { compareOpen = false; return; }
    const c = $('btSelCount');
    if (c) c.textContent = tfmt('btSelCount', {n: faNum(n)});
  }

  /* عنوان ستون سشن در جدول مقایسه (نام + نماد + تاریخ) */
  function cmpHead(s, i) {
    const col = PALETTE[i % PALETTE.length];
    return `<th class="num"><span class="bti-dot" style="background:${col}"></span>
      ${esc(sessionTitle(s))}<br><small class="dim">${esc(dispSymbols(s.symbols).join(' · '))}
      · ${esc(faDateTime(s.marketFrom || s.startTs))}</small></th>`;
  }

  /* اورلی منحنی سود همهٔ سشن‌های انتخابی روی یک مقیاس مشترک */
  function overlaySVG(list, W, H) {
    const curves = list.map(s => (s.curve && s.curve.length ? s.curve : [0]));
    const scale = scaleOf(curves);
    const body = list.map((s, i) => {
      const col = PALETTE[i % PALETTE.length];
      const pts = curveToPoints(curves[i], curves[i].length, W, H, scale);
      return `<polyline points="${pts.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none"
        stroke="${col}" stroke-width="1.7" stroke-linejoin="round"/>`;
    }).join('');
    const zeroY = curveToPoints([0], 1, W, H, scale)[0][1];
    return `<svg class="btcmp-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <line x1="0" y1="${zeroY}" x2="${W}" y2="${zeroY}" stroke="rgba(255,255,255,.18)" stroke-width="1" stroke-dasharray="4 4"/>
      ${body}
    </svg>
    <div class="btchart-legend">${list.map((s, i) =>
      `<span class="btchart-lbl"><span class="bti-dot" style="background:${PALETTE[i % PALETTE.length]}"></span>
        <b>${esc(sessionTitle(s))}</b> ${fmtMoney(s.netPnl || 0, 0)}$ · ${signedR(s.sumR != null ? s.sumR : (s.avgR || 0) * s.tradeCount)}</span>`).join('')}</div>`;
  }

  /* میله‌های افقی یک متریک (مقایسهٔ سریع کیفیت ران‌ها) */
  function metricBars(list, key) {
    const vals = list.map(s => metricChartValue(s, key));
    const maxAbs = Math.max.apply(null, vals.map(v => Math.abs(v)).concat([1e-9]));
    const betterHigh = (METRICS[key] || {}).betterHigh !== false;
    const best = betterHigh ? Math.max.apply(null, vals) : Math.min.apply(null, vals);
    return `<div class="btbars">${list.map((s, i) => {
      const v = vals[i];
      const w = Math.max(2, Math.round(Math.abs(v) / maxAbs * 100));
      const good = betterHigh ? (v >= 0) : (v <= best);
      return `<div class="btbar-row">
        <span class="btbar-lbl">${esc(sessionTitle(s))}</span>
        <span class="btbar-track"><i style="width:${w}%;background:${good ? 'var(--up)' : 'var(--down)'}"></i></span>
        <b class="num">${fmtMetric(s, key)}${v === best ? ' ★' : ''}</b>
      </div>`;
    }).join('')}</div>`;
  }

  const CMP_ROWS = ['tradeCount', 'winRatePct', 'profitFactor', 'expectancyR', 'avgR',
                    'maxDrawdown', 'netPnl'];
  function compareTable(list) {
    const head = `<tr><th>${t('btMetric')}</th>` + list.map(cmpHead).join('') + '</tr>';
    const rows = CMP_ROWS.map(k => {
      const betterHigh = (METRICS[k] || {}).betterHigh !== false;
      const vals = list.map(s => metricChartValue(s, k));
      const best = betterHigh ? Math.max.apply(null, vals) : Math.min.apply(null, vals);
      return `<tr><td>${esc(metricLabel(k))}</td>` + list.map((s, i) => {
        const isBest = vals[i] === best && list.length > 1;
        const cls = (k === 'netPnl' || k === 'expectancyR' || k === 'avgR') ? moneyCls(metricValue(s, k)) : '';
        return `<td class="num ${cls}${isBest ? ' btbest' : ''}">${fmtMetric(s, k)}${isBest ? ' ★' : ''}</td>`;
      }).join('') + '</tr>';
    }).join('');
    return `<div class="tblwrap"><table class="btbl btcmp"><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
  }

  /* بدنهٔ مقایسه: فقط این بخش با تغییر متریک بازسازی می‌شود (فوکوس سلکت نمی‌پرد) */
  function renderCompareBody() {
    const body = $('btCmpBody');
    if (!body) return;
    const list = selectedChrono();
    if (list.length < 2) { body.innerHTML = ''; return; }
    const sel = $('btMetricSel');
    const key = (sel && METRICS[sel.value]) ? sel.value : DEFAULT_METRIC;
    body.innerHTML = `
      <h3 class="btcmp-h">${t('btEqCompare')}</h3>
      <div class="eqbox btcmp-eq">${overlaySVG(list, 300, 110)}</div>
      <h3 class="btcmp-h">${esc(metricLabel(key))}</h3>
      ${metricBars(list, key)}
      ${compareTable(list)}`;
  }

  function renderCompare() {
    const box = $('btCompare');
    if (!box) return;
    const list = selectedChrono();
    if (!compareOpen || list.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
    const keep = $('btMetricSel');
    const cur = (keep && METRICS[keep.value]) ? keep.value : DEFAULT_METRIC;
    if (!box.innerHTML.trim()) {
      const opts = Object.keys(METRICS)
        .map(k => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(metricLabel(k))}</option>`).join('');
      box.innerHTML = `<div class="brkhead">
          <h3 style="margin:0">${t('btCompareTitle')}</h3>
          <select id="btMetricSel" aria-label="${esc(t('btMetric'))}">${opts}</select>
        </div>
        <div id="btCmpBody"></div>
        <div class="row2">
          <button id="btnBtCsvSel" class="ghost">${t('btCsvSel')}</button>
          <button id="btnBtCloseCmp" class="ghost">${t('btCloseCmp')}</button>
        </div>`;
    }
    box.hidden = false;
    renderCompareBody();
    const csv = $('btnBtCsvSel');
    if (csv) csv.onclick = () => download(exportCSV(selectedChrono()), 'cotrader-backtest-compare.csv', 'text/csv');
    const close = $('btnBtCloseCmp');
    if (close) close.onclick = () => { compareOpen = false; render(); };
  }

  /* ---------- وضعیت سشن (پنل + نوار پایین) ---------- */
  function renderStatus() {
    const startBtn = $('btnBtStart');           /* دکمهٔ قدیمی — اگر جایی مانده باشد */
    const labStart = $('btsStart');             /* کارت شروع (پاپ‌آپ) */
    const labRand  = $('btsRand');
    const finBtn = $('btnBtFinish');
    const canBtn = $('btnBtCancel');
    const form = $('btFinishForm');
    const st = $('btStatus');
    /* سشن فعال → پاپ‌آپ شروع بسته می‌شود (دکمهٔ نوار بالا به «پایان» می‌چرخد) */
    const pop = $('btStartPop');
    if (pop && active) pop.hidden = true;
    if (startBtn) startBtn.hidden = !!active;
    if (labStart) labStart.hidden = !!active;
    if (labRand)  labRand.hidden  = !!active;
    if (finBtn) finBtn.hidden = !active;
    if (canBtn) canBtn.hidden = !active;
    if (form) {
      form.hidden = !(active && pendingFinish);
      /* فرم ثبت با نام/برچسب خودِ سشن پیش‌پر می‌شود */
      if (active && pendingFinish) {
        const l = $('btLabel'), g = $('btTags');
        if (l && !l.value) l.value = active.name || '';
        if (g && !g.value) g.value = (active.tags || []).join('، ');
      }
    }
    /* رانِ بدون معامله: دکمهٔ «ثبت بدون معامله» فقط وقتی معامله‌ای نیست */
    const emptyBtn = $('btnBtSaveEmpty');
    if (emptyBtn) emptyBtn.hidden = !(active && pendingFinish && (liveStats().tradeCount || 0) === 0);
    if (!st) return;
    if (active) {
      const n = (liveStats().tradeCount || 0);
      st.innerHTML = `🟡 ${tfmt('btActive', {t: esc(faDateTime(active.startTs))})} — ` +
        `${tfmt('btTradesSoFar', {n: faNum(n)})}`;
    } else {
      st.textContent = sessions.length ? '' : t('btNoSessions');
    }
  }

  /* نوار زندهٔ سشن در جریان — «همین حالا کجای بک‌تستم؟» */
  function renderLive() {
    const box = $('btLive');
    if (!box) return;
    if (!active) { box.hidden = true; box.innerHTML = ''; return; }
    const cfg = active.cfg || {};
    const st = liveStats() || {};
    const n = st.tradeCount || 0;
    const sumR = (st.sumR != null) ? st.sumR : (+st.avgR || 0) * n;
    const win = cfg.sym ? (dispSymbols([cfg.sym])[0] || cfg.sym) : '—';
    box.hidden = false;
    box.innerHTML = `
      <div class="btlive-head"><span class="live-dot"></span>${esc(active.name || t('btsActive'))}</div>
      <div class="btlive-grid">
        <div><small>${t('btsWindow')}</small><b>${esc(win)}${cfg.tf ? ' · ' + esc(tfLabel(cfg.tf)) : ''}</b></div>
        <div><small>${t('btsStarted')}</small><b class="num">${esc(faDateTime(active.startTs))}</b></div>
        <div><small>${t('j.trades')}</small><b class="num">${faNum(n)}</b></div>
        <div><small>${t('j.win')}</small><b class="num">${faNum((+st.winRatePct || 0).toFixed(1))}${pctSign()}</b></div>
        <div><small>${t('btsSumR')}</small><b class="num">${signedR(sumR)}</b></div>
        <div><small>${t('j.pnl')}</small><b class="num ${moneyCls(st.netPnl)}">${fmtMoney(st.netPnl || 0, 0)}$</b></div>
      </div>`;
  }

  /* چیپ سشن در نوار پایین (کنار دکمه‌های ریپلی): «شروع و پایان راحت» */
  function renderFooter() {
    const wrap = $('rpSess');
    if (!wrap) return;
    const info = $('rpSessInfo');
    if (!active) { wrap.hidden = true; if (info) info.textContent = ''; return; }
    const st = liveStats() || {};
    const cfg = active.cfg || {};
    const n = st.tradeCount || 0;
    const sumR = (st.sumR != null) ? st.sumR : (+st.avgR || 0) * n;
    wrap.hidden = false;
    if (info) {
      info.textContent = [
        cfg.sym ? dispSymbols([cfg.sym])[0] : null,
        tfmt('btFootTrades', {n: faNum(n)}),
        ((+st.netPnl || 0) >= 0 ? '+' : '−') + fmtMoney(Math.abs(+st.netPnl || 0), 0) + '$',
        signedR(sumR),
      ].filter(Boolean).join(' · ');
    }
  }

  /* ---------- دامنهٔ آمار (انتخابگر در دفترچه) ---------- */
  function renderScope() {
    const box = $('btScope');
    if (!box) return;
    const cur = getScope();
    const opts = [`<option value="all"${cur === 'all' ? ' selected' : ''}>${t('btScopeAll')}</option>`,
                  `<option value="last"${cur === 'last' ? ' selected' : ''}>${t('btScopeLast')}</option>`]
      .concat(sessions.slice(0, 30).map(s =>
        `<option value="${esc(s.id)}"${cur === s.id ? ' selected' : ''}>${esc(sessionTitle(s))} · ${esc(faDateTime(s.marketFrom || s.startTs))}</option>`));
    box.innerHTML = `<label class="btfield"><span>${t('btScope')}</span>
      <select id="btScopeSel">${opts.join('')}</select></label>
      <p class="hint">${t('btScopeHint')}</p>`;
    const sel = $('btScopeSel');
    if (sel) sel.addEventListener('change', () => setScope(sel.value));
  }


  /* ---------- صفحهٔ جزئیات یک ران ---------- */
  function rBuckets(trades) {
    const edges = [-Infinity, -1, -0.5, 0, 0.5, 1, 2, Infinity];
    const names = ['<−1R', '−1…−0.5R', '−0.5…0R', '0…0.5R', '0.5…1R', '1…2R', '≥2R'];
    const counts = names.map(() => 0);
    for (const t of trades) {
      const r = +t.r || 0;
      for (let i = 0; i < names.length; i++) {
        if (r >= edges[i] && r < edges[i + 1]) { counts[i]++; break; }
      }
    }
    const maxC = Math.max.apply(null, counts.concat([1]));
    return `<div class="btrd">${names.map((nm, i) => `
      <div class="btrd-row"><span>${esc(nm)}</span>
        <span class="btrd-track"><i style="width:${Math.round(counts[i] / maxC * 100)}%;background:${edges[i] >= 0 ? 'var(--up)' : 'var(--down)'}"></i></span>
        <b class="num">${faNum(counts[i])}</b></div>`).join('')}</div>`;
  }

  function tradesTable(trades) {
    if (!trades.length) return `<p class="hint">${t('btNoTradesRun')}</p>`;
    const rows = trades.map(t => `<tr>
      <td class="num">${esc(faDateTime(t.ts))}</td>
      <td>${esc(dispSymbols([t.sym])[0] || t.sym)}</td>
      <td class="${t.dir === 'long' ? 'up' : 'down'}">${t.dir === 'long' ? t('j.longW') : t('j.shortW')}</td>
      <td class="num">${faNum(t.entry)}</td>
      <td class="num">${faNum(t.exit)}</td>
      <td class="num ${moneyCls(t.pnl)}">${fmtMoney(t.pnl, 2)}$</td>
      <td class="num ${moneyCls(t.r)}">${signedR(t.r)}</td>
      <td>${esc(t.reason)}</td>
    </tr>`).join('');
    return `<div class="tblwrap"><table class="btbl"><thead><tr>
      <th>${t('btDate')}</th><th>${t('btsSym')}</th><th>${t('j.bdDir')}</th>
      <th class="num">${t('calcEntry')}</th><th class="num">${t('calcExit')}</th>
      <th class="num">${t('j.pnl')}</th><th class="num">R</th><th>${t('j.bdReason')}</th>
    </tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function openReport(id) {
    const s = sessionById(id);
    const page = $('btReport'), body = $('btReportBody');
    if (!s || !page || !body) return false;
    const trades = sessionTrades(s);
    const bal = (+((s.cfg || {}).balance) || 0);
    const cells = [
      [t('j.trades'), faNum(s.tradeCount)],
      [t('j.win'), fmtMetric(s, 'winRatePct')],
      [t('j.expR'), fmtMetric(s, 'expectancyR')],
      [t('j.pf'), fmtMetric(s, 'profitFactor')],
      [t('j.pnl'), fmtMoney(s.netPnl || 0, 2) + '$'],
      [t('j.dd'), fmtMetric(s, 'maxDrawdown')],
      [t('btsSumR'), signedR(s.sumR != null ? s.sumR : 0)],
      [t('btBestTrade'), signedR(s.bestR != null ? s.bestR : 0)],
      [t('btWorstTrade'), signedR(s.worstR != null ? s.worstR : 0)],
      [t('btBalanceEnd'), bal > 0 ? fmtMoney(bal + (+s.netPnl || 0), 0) + '$' : '—'],
    ];
    body.innerHTML = `
      <div class="btcard btreport-head">
        <h3>${esc(sessionTitle(s))}</h3>
        <div class="bti-meta">
          <span>${esc(dispSymbols(s.symbols).join(' · ') || '—')}${s.cfg && s.cfg.tf ? ' · ' + esc(tfLabel(s.cfg.tf)) : ''}</span>
          ${windowLabel(s) ? `<span>📈 ${esc(windowLabel(s))}</span>` : ''}
          <span>🗓 ${esc(faDateTime(s.startTs))}</span>
          ${durationLabel(s) ? `<span>⏱ ${esc(durationLabel(s))}</span>` : ''}
          ${(s.tags || []).length ? `<span>${(s.tags || []).map(x => '#' + esc(x)).join(' ')}</span>` : ''}
        </div>
      </div>
      <div class="btgrid-stats">${cells.map(c => `<div><small>${esc(c[0])}</small><b class="num">${c[1]}</b></div>`).join('')}</div>
      <div class="eqbox btcmp-eq">${overlaySVG([s], 300, 120)}</div>
      <h3 class="btcmp-h">${t('btRDist')}</h3>
      ${rBuckets(trades)}
      <h3 class="btcmp-h">${t('btTradesList')}</h3>
      ${s.tradesOmitted > 0 ? `<p class="hint">${tfmt('btTradesMore', {n: faNum(s.tradesOmitted)})}</p>` : ''}
      ${tradesTable(trades)}
      ${s.note ? `<p class="bti-note">${esc(s.note)}</p>` : ''}
      <div class="row2">
        <button id="repResume" class="ghost">${t('btsResume')}</button>
        <button id="repJson" class="ghost">${t('btExportOne')}</button>
      </div>
      <div class="row2">
        <button id="repCsv" class="ghost">${t('btExportOneCsv')}</button>
        <button id="repClose" class="bigbtn gold">${t('btCloseReport')}</button>
      </div>`;
    const on = (elId, fn) => { const el = $(elId); if (el) el.onclick = fn; };
    on('repResume', () => { page.hidden = true; requestResume(s.id); });
    on('repJson', () => download(exportSession(s.id), 'cotrader-run-' + s.id + '.json', 'application/json'));
    on('repCsv', () => download(exportSessionCSV(s.id) || '', 'cotrader-run-' + s.id + '.csv', 'text/csv'));
    on('repClose', () => { page.hidden = true; });
    page.hidden = false;
    return true;
  }
  function closeReport() { const p = $('btReport'); if (p) p.hidden = true; }


  /* ---------- خروجی‌ها ---------- */
  function csvEsc(v) {
    const x = (v == null) ? '' : String(v);
    return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x;
  }
  /* CSV همهٔ ران‌های تاریخچه (یا زیرمجموعهٔ داده‌شده) */
  function exportCSV(list) {
    const rows = (list && list.length ? list : sessions);
    const head = ['id', 'label', 'runISO', 'durationMin', 'symbols', 'tags',
                  'marketFromISO', 'marketToISO',
                  'tradeCount', 'winRatePct', 'profitFactor', 'expectancyR', 'expectancyMoney',
                  'netPnl', 'sumR', 'maxDrawdown', 'avgR', 'bestR', 'worstR', 'note'];
    const iso = v => v ? new Date(+v).toISOString() : '';
    const body = rows.map(s => [
      s.id, s.label, iso(s.startTs), Math.round(((+s.endTs || 0) - (+s.startTs || 0)) / 60000),
      (s.symbols || []).join(' '), (s.tags || []).join(' '),
      iso(s.marketFrom), iso(s.marketTo),
      s.tradeCount, s.winRatePct, s.profitFactor, s.expectancyR, s.expectancyMoney,
      s.netPnl, s.sumR, s.maxDrawdown, s.avgR, s.bestR, s.worstR, s.note,
    ].map(csvEsc).join(','));
    return '\ufeff' + head.join(',') + '\n' + body.join('\n');
  }

  function download(text, name, type) {
    try {
      const blob = new Blob([text], {type: type || 'text/plain'});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
      return true;
    } catch (e) { toast(t('btExportFail')); return false; }
  }
  function exportSessionFile(id) {
    const txt = exportSession(id);
    if (!txt) return false;
    return download(txt, 'cotrader-run-' + id + '.json', 'application/json');
  }

  /* ---------- رندر کامل ---------- */
  function render() {
    renderStatus();
    renderLive();
    renderFooter();
    renderFilterSyms();
    renderFilterTags();
    renderCards();
    renderCompare();
    renderScope();
    /* دکمهٔ اصلی بک‌تست نوار بالا (شروع ↔ پایان) همیشه با وضعیت همگام است */
    if (typeof App !== 'undefined' && App.syncBtToggle) App.syncBtToggle();
  }


  /* ---------- راه‌اندازی ---------- */
  function init() {
    loadSessions();
    loadActive();
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    const marketNow = () => (typeof App !== 'undefined' && App.currentCandle && App.currentCandle())
      ? App.currentCandle()[0] : null;
    const readForm = () => {
      const l = $('btLabel'), n = $('btNote'), g = $('btTags');
      return {label: l ? l.value : '', note: n ? n.value : '', tags: g ? g.value : '', marketTo: marketNow()};
    };
    const clearForm = () => {
      const l = $('btLabel'), n = $('btNote'), g = $('btTags');
      if (l) l.value = ''; if (n) n.value = ''; if (g) g.value = '';
    };
    on('btnBtStart', 'click', () => start());
    on('btnBtFinish', 'click', () => openFinishForm());
    on('btnBtCancel', 'click', () => cancelActive());
    on('btnBtDiscard', 'click', () => closeFinishForm());
    on('btnBtSave', 'click', () => { if (finish(readForm())) clearForm(); });
    on('btnBtSaveEmpty', 'click', () => {
      if (finish(Object.assign(readForm(), {allowEmpty: true}))) clearForm();
    });
    on('btnBtCompare', 'click', () => { compareOpen = true; render(); });
    on('btnBtCsv', 'click', () => download(exportCSV(), 'cotrader-backtest-history.csv', 'text/csv'));
    on('btnBtSelAll', 'click', () => selectAll(visibleSessions()));
    on('btnBtSelNone', 'click', () => clearSelection());
    /* چیپ سشن در نوار پایین = «پایان و ثبت» */
    const foot = $('rpSess');
    if (foot) foot.addEventListener('click', ev => {
      if (ev.target && ev.target.id === 'rpSessFinish') return;   /* دکمهٔ خودش */
      openFinishForm();
    });
    on('rpSessFinish', 'click', ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); openFinishForm(); });

    const wrap = $('btCards');
    if (wrap) {
      wrap.addEventListener('change', e => {
        const tgt = e.target;
        if (tgt && tgt.dataset && tgt.dataset.sel) {
          if (tgt.checked) selIds.add(tgt.dataset.sel); else selIds.delete(tgt.dataset.sel);
          render();
        }
      });
      wrap.addEventListener('click', e => {
        const tgt = (e.target && e.target.closest)
          ? e.target.closest('[data-resume],[data-edit],[data-detail],[data-export],[data-del]') : null;
        if (!tgt) return;
        const d = tgt.dataset;
        if (d.resume) { requestResume(d.resume); return; }
        if (d.edit) { editModal(d.edit); return; }
        if (d.detail) { openReport(d.detail); return; }
        if (d.export) { exportSessionFile(d.export); return; }
        if (d.del) confirmRemove(d.del);
      });
    }
    /* تغییر متریک فقط بدنهٔ مقایسه را بازسازی می‌کند (فوکوس/اسکرول نمی‌پرد) */
    const cmp = $('btCompare');
    if (cmp) cmp.addEventListener('change', e => {
      if (e.target && e.target.id === 'btMetricSel') renderCompareBody();
    });
    /* فیلتر/مرتب‌سازی کارت‌ها */
    ['btFilterQ', 'btFilterSym', 'btFilterTag', 'btSort'].forEach(id => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', () => renderCards());
      el.addEventListener('change', () => renderCards());
    });
    const rep = $('btReport');
    if (rep) rep.addEventListener('click', e => { if (e.target === rep) closeReport(); });
    on('btReportExit', 'click', () => closeReport());
    /* کلیک بیرون کارت در پاپ‌آپ‌ها = بستن */
    const pop = $('btStartPop');
    if (pop) pop.addEventListener('click', e => { if (e.target === pop) pop.hidden = true; });
    const fin = $('btFinishForm');
    if (fin) fin.addEventListener('click', e => { if (e.target === fin) closeFinishForm(); });
    render();
  }

  function _reset() {
    sessions = []; active = null; selIds.clear(); pendingFinish = false; compareOpen = false;
    try {
      localStorage.removeItem(KEY); localStorage.removeItem(ACTIVE_KEY); localStorage.removeItem(SCOPE_KEY);
    } catch (e) {}
  }

  function reportOpen() { const p = $('btReport'); return !!(p && !p.hidden); }

  return {
    init, start, finish, cancelActive, remove, confirmRemove, render,
    exportCSV, filterHistory, buildSession, metricValue, metricChartValue, metricLabel,
    chartPoints, METRICS, DEFAULT_METRIC, _reset,
    /* v3 — مدیریت سشن‌های بک‌تست */
    update, editModal, filterSessions, liveStats, exportSession, resume, requestResume,
    setResumeHandler, normTags, normCfg,
    /* v4 — ران‌های واقعی، کارت‌ها، مقایسه و جزئیات */
    subsetFor, curveOf, curveToPoints, scaleOf, sessionTrades, sessionById, renderCards,
    renderTable, renderCompareBody, renderScope, fillSelect, windowLabel, durationLabel, tfLabel,
    openFinishForm, closeFinishForm, openReport, closeReport, reportOpen,
    exportSessionCSV, exportSessionFile, download, selectAll, clearSelection,
    historyFor, scopedHistory, getScope, setScope, buildEmptySession, sparkSVG, overlaySVG,
    get sessions() { return sessions; },
    get active() { return active; },
  };
})();
if (typeof window !== 'undefined') window.BacktestSessions = BacktestSessions;
