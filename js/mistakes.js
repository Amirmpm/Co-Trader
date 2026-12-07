/* mistakes.js — طبقه‌بند خودکار خطاهای معامله (خالص و تست‌پذیر، بدون DOM)
   هر معاملهٔ بسته‌شده صفر یا چند برچسب فارسی می‌گیرد؛ برچسب‌ها از دادهٔ واقعی محاسبه می‌شوند.
   «کدام خطا چقدر برایت آب خورد» = جمع R هر خطا + روند فرکانس در زمان. */
'use strict';

const Mistakes = (() => {

  /* ---------- تعریف برچسب‌ها ---------- */
  const TAGS = {
    earlyEntry:  'ورود زود',
    counterTrend:'ورود معکوس روند',
    stopMoved:   'استاپ جابه‌جا شد',
    earlyProfit: 'خروج زودهنگام از سود',
    lateLoss:    'خروج دیرهنگام از ضرر',
    oversize:    'سایز بیش از پلن',
    revenge:     'انتقام‌گیری',
    noReason:    'بدون دلیل ثبت‌شده',
  };

  /* ---------- طبقه‌بندی یک معامله ----------
     rec: رکورد history (جدید→قدیم ذخیره می‌شود؛ اینجا مستقل از ترتیب کار می‌کند)
     prevLossTs: زمانِ آخرین معاملهٔ ضرردهٔ قبل از این معامله (ms) یا null
     ctx (اختیاری): {trendUp, atr, maxRiskPct} برای برچسب‌های نیازمند زمینهٔ بازار
     نتیجه: آرایهٔ شناسهٔ برچسب‌ها */
  function classifyTrade(rec, prevLossTs, ctx) {
    ctx = ctx || {};
    const tags = [];
    const isWin = rec.pnl >= 0;
    const r = rec.r || 0;

    /* استاپ جابه‌جا شد: ضرر فراتر از ۱R رفت (جابه‌جایی استاپ یا لغزشِ بزرگ) */
    if (!isWin && r <= -1.02) tags.push('stopMoved');

    /* خروج دیرهنگام از ضرر: بستن دستیِ معاملهٔ ضررده (استاپ خورده نبود، صبرِ بیهوده) */
    const manual = (typeof isManualReason !== 'undefined') ? isManualReason(rec.reason) : rec.reason === 'دستی';
    if (!isWin && manual) tags.push('lateLoss');

    /* خروج زودهنگام از سود: سودِ دستیِ پیش از حد سودِ تعیین‌شده */
    if (isWin && rec.tp != null && manual && rec.rr && r < rec.rr * 0.9)
      tags.push('earlyProfit');

    /* بدون دلیل ثبت‌شده: کلوز دستی بدون یادداشت/دلیل */
    if (manual && !rec.note) tags.push('noReason');

    /* انتقام‌گیری: ورودِ سریعِ بعد از یک ضرر (پیش‌فرض ۱۵ دقیقه) */
    if (prevLossTs && rec.entryTs && rec.entryTs - prevLossTs >= 0 &&
        rec.entryTs - prevLossTs <= (ctx.revengeMin || 15) * 6e4)
      tags.push('revenge');

    /* سایز بیش از پلن: درصد ریسکِ ثبت‌شده از سقفِ برنامه بیشتر است */
    if (ctx.maxRiskPct && rec.riskPct && rec.riskPct > ctx.maxRiskPct)
      tags.push('oversize');

    /* ورود معکوس روند: خلاف جهتِ روندِ تایم‌فریم بالاتر (زمینهٔ اختیاری از HTF) */
    if (ctx.trendUp != null && rec.dir && ((rec.dir === 'long') !== ctx.trendUp))
      tags.push('counterTrend');

    /* ورود زود: فاصلهٔ استاپ زیر نصف ATR — ورود وسطِ نوسان، نه از سطح */
    if (ctx.atr > 0 && rec.entry > 0 && rec.sl > 0) {
      const dist = Math.abs(rec.entry - rec.sl);
      if (dist < ctx.atr * 0.5) tags.push('earlyEntry');
    }
    return tags;
  }

  /* ---------- کل تاریخچه (قدیم→جدید می‌پیماییم تا انتقام‌گیری درست محاسبه شود) ---------- */
  function classifyAll(history, opts) {
    opts = opts || {};
    const ctxOf = opts.ctxOf || (() => ({}));
    const out = [];
    let prevLossTs = null;
    const old = [...history].sort((a, b) => (a.ts || 0) - (b.ts || 0));
    for (const rec of old) {
      const base = rec.entryTs || rec.ts;
      const ctx = Object.assign({revengeMin: opts.revengeMin}, ctxOf(rec));
      const tags = classifyTrade(rec, prevLossTs, ctx);
      out.push({id: rec.id, ts: rec.ts, r: rec.r || 0, pnl: rec.pnl, tags});
      /* زمانِ آخرین ضرر: از کلوزِ معامله محاسبه می‌شود (بازار بعد از بستن دیده می‌شود) */
      if (rec.pnl < 0 && (rec.ts || base)) prevLossTs = rec.ts || base;
    }
    return out;
  }

  /* ---------- خلاصه: هر خطا چند بار، چه جمع R (آبِ کدام خطا خورده شده) ---------- */
  function mistakeSummary(tagged) {
    const m = new Map();
    for (const t of tagged) {
      for (const tag of t.tags) {
        const cur = m.get(tag) || {id: tag, fa: TAGS[tag] || tag, n: 0, rCost: 0, pnl: 0};
        cur.n++;
        cur.rCost += Math.min(0, t.r);       /* فقط بخشِ ضررِ خطا شمرده می‌شود */
        cur.pnl += t.pnl;
        m.set(tag, cur);
      }
    }
    return [...m.values()].sort((a, b) => a.rCost - b.rCost);   /* پرهزینه‌ترین اول */
  }

  /* ---------- روند زمانی: تعداد خطاها در سطل‌های ماهانه (آیا کم می‌شوند؟) ----------
     خروجی: [{bucketKey, buckets:{tagId: count}, total}] — قدیم→جدید */
  function mistakeTimeline(tagged, nowMs) {
    const BUCKET_MS = 30 * 864e5;
    const m = new Map();
    for (const t of tagged) {
      const ts = t.ts || 0;
      const idx = Math.floor(ts / BUCKET_MS);
      const cur = m.get(idx) || {idx, buckets: {}, total: 0};
      for (const tag of t.tags) cur.buckets[tag] = (cur.buckets[tag] || 0) + 1;
      cur.total += t.tags.length;
      m.set(idx, cur);
    }
    if (!m.size) return [];
    const nowIdx = Math.floor((nowMs || Date.now()) / BUCKET_MS);
    const keys = [...m.keys()].sort((a, b) => a - b);
    const lo = Math.max(0, keys[0]), hi = nowIdx;
    const out = [];
    for (let i = lo; i <= hi; i++) {
      const cur = m.get(i);
      const startMs = i * BUCKET_MS;
      out.push({
        label: faDateLong(startMs).split(' ').slice(1).join(' '),  /* «مرداد ۱۴۰۳» */
        buckets: cur ? cur.buckets : {},
        total: cur ? cur.total : 0,
      });
    }
    return out.slice(-6);   /* حداکثر ۶ ماهِ اخیر */
  }

  /* ---------- خطای تکرارشونده برای پیشنهاد درس شخصی ----------
     خطایی که در پنجرهٔ M معاملهٔ اخیر ≥N بار رخ داده */
  function repeatedMistakes(tagged, nMin, mWindow) {
    const win = tagged.slice(-mWindow);
    const cnt = new Map();
    for (const t of win) for (const tag of t.tags) cnt.set(tag, (cnt.get(tag) || 0) + 1);
    return [...cnt.entries()].filter(([, n]) => n >= nMin).map(([id, n]) => ({id, fa: TAGS[id] || id, n}));
  }

  return {TAGS, classifyTrade, classifyAll, mistakeSummary, mistakeTimeline, repeatedMistakes};
})();
