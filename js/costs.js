/* costs.js — deterministic spread, entry slippage, commission and funding costs.
 * Spread is paid once through the actual entry/exit fills; it is never also
 * subtracted as a separate cash charge. Slippage is market-entry-only by design.
 */
'use strict';

const Costs = (() => {
  const COMMISSION_RATE = 0.0002; // per side, 0.02%

  function rng(seed) {
    let t = (seed >>> 0) || 1;
    return () => {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function enabled() { return typeof Settings === 'undefined' ? true : !!Settings.get('costs.enabled'); }
  function spreadPrice(symKey, price) {
    if (!enabled() || !(price > 0)) return 0;
    const bps = typeof Settings !== 'undefined' && Settings.spreadBps ? Settings.spreadBps(symKey) : 2;
    return price * bps / 1e4;
  }
  function slippagePrice(symKey, price, seed) {
    if (!enabled() || !(price > 0)) return 0;
    const maxBps = typeof Settings !== 'undefined' ? (+Settings.get('costs.slippageBps') || 0) : 0;
    if (maxBps <= 0) return 0;
    return price * (maxBps * rng(seed)()) / 1e4;
  }
  function entryAdjust(dir, symKey, price, seed) {
    if (!enabled() || !(price > 0)) return price;
    const adverse = spreadPrice(symKey, price) / 2 + slippagePrice(symKey, price, seed);
    return dir === 'long' ? price + adverse : price - adverse;
  }
  function exitAdjust(dir, symKey, price) {
    if (!enabled() || !(price > 0)) return price;
    const halfSpread = spreadPrice(symKey, price) / 2;
    return dir === 'long' ? price - halfSpread : price + halfSpread;
  }
  function commission(qty, entry, exit, multiplier=1) {
    return Math.max(0, +qty || 0) * Math.max(1, +multiplier || 1) * ((+entry || 0) + (+exit || 0)) / 2 * COMMISSION_RATE;
  }
  function fundingCost(p, exitPrice, barsHeld, tfMs, multiplier=1) {
    if (!enabled() || !(barsHeld > 0) || !(p.qty > 0)) return 0;
    const bps = typeof Settings !== 'undefined' ? (+Settings.get('costs.fundBpsPerDay') || 0) : 0;
    if (!bps) return 0;
    const days = barsHeld * (tfMs || 3e5) / 864e5;
    const notional = p.qty * Math.max(1, +multiplier || 1) * (p.entry + (exitPrice || p.entry)) / 2;
    return notional * bps / 1e4 * days;
  }
  function seedFor(symKey, ts, dir, price) {
    const text = `${symKey}|${ts}|${dir}|${price}`;
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function seedNow() { return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0; }
  function estimate(symKey, price, qty) {
    return {
      spread:spreadPrice(symKey, price) * (qty || 0) * 2,
      slipMax:slippagePrice(symKey, price, 0xffffffff),
      halfSpread:spreadPrice(symKey, price) / 2,
    };
  }

  return {rng, enabled, spreadPrice, slippagePrice, entryAdjust, exitAdjust, commission,
          fundingCost, seedFor, seedNow, estimate, COMMISSION_RATE};
})();
