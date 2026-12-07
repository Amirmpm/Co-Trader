/* costs.js — هزینه‌های واقعی معامله: اسپرد نماد، لغزشِ ورودِ بازار (بذردار و تکرارپذیر)،
   هزینهٔ نگهداری پوزیشن (فاندینگ) بر اساس زمانِ نگه‌داشت.
   همهٔ محاسبات خالص و تست‌پذیرند؛ PnL نهایی همیشه «خالص از هزینه» است. */
'use strict';

const Costs = (() => {

  /* ---------- بذر تصادفی (mulberry32): جلسه‌ها تکرارپذیر می‌مانند ---------- */
  function rng(seed) {
    let t = (seed >>> 0) || 1;
    return () => {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function enabled() {
    return (typeof Settings !== 'undefined') ? !!Settings.get('costs.enabled') : true;
  }

  /* ---------- اسپرد: نقطهٔ اساس نماد از تنظیمات ---------- */
  function spreadPrice(symKey, price) {
    if (!enabled() || !(price > 0)) return 0;
    const bps = (typeof Settings !== 'undefined' && Settings.spreadBps)
      ? Settings.spreadBps(symKey) : 2;
    return price * bps / 1e4;
  }

  /* ---------- لغزش ورود بازار: تصادفی در بازهٔ [0, slippageBps] با بذر ---------- */
  function slippagePrice(symKey, price, seed) {
    if (!enabled() || !(price > 0)) return 0;
    const maxBps = (typeof Settings !== 'undefined') ? (+Settings.get('costs.slippageBps') || 0) : 0;
    if (maxBps <= 0) return 0;
    const r = rng(seed)();
    return price * (maxBps * r) / 1e4;
  }

  /* قیمت ورود واقعی پس از لغزش (همیشه به ضررِ معامله‌گر) */
  function entryAdjust(dir, symKey, price, seed) {
    const s = slippagePrice(symKey, price, seed);
    return dir === 'long' ? price + s : price - s;
  }

  /* ---------- فاندینگ: هزینهٔ نگهداری بر حسب کندل‌های سپری‌شده ----------
     notional میانگین (ورود/خروج) × bps روزانه × روز */
  function fundingCost(p, exitPrice, barsHeld, tfMs) {
    if (!enabled() || !(barsHeld > 0)) return 0;
    const bps = (typeof Settings !== 'undefined') ? (+Settings.get('costs.fundBpsPerDay') || 0) : 0;
    if (!bps || !(p.qty > 0)) return 0;
    const days = barsHeld * (tfMs || 3e5) / 864e5;
    const notional = p.qty * (p.entry + (exitPrice || p.entry)) / 2;
    return notional * bps / 1e4 * days;
  }

  function seedNow() {
    return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  }

  /* ---------- رندر خلاصهٔ هزینه برای پیش‌نمایش/کارت ---------- */
  function estimate(symKey, price, qty) {
    return {
      spread: spreadPrice(symKey, price) * (qty || 0) * 2,   /* رفت‌وبرگشت */
      slipMax: slippagePrice(symKey, price, 0xffffffff),
    };
  }

  return { rng, enabled, spreadPrice, slippagePrice, entryAdjust, fundingCost, seedNow, estimate };
})();
