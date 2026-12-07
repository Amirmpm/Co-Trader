/* agg.js — تجمیع کندل‌های ۵م به تایم‌فریم‌های بالاتر */
'use strict';

const TF_MS = {'5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5};
const TF_FA = {'5m': '۵ دقیقه', '15m': '۱۵ دقیقه', '1h': '۱ ساعته', '4h': '۴ ساعته', '1d': 'روزانه'};
const TF_EN = {'5m': '5 min', '15m': '15 min', '1h': '1 hour', '4h': '4 hours', '1d': 'Daily'};

const Agg = {
  cache: {},

  key(k, tf) { return k + '|' + tf; },

  /* ردیف‌های تایم‌فریم درخواستی برای یک نماد.
     5m و 1d مستقیم از داده؛ بقیه از تجمیع 5m. */
  async get(pack, tf, onProgress) {
    const ck = this.key(pack.key, tf);
    if (this.cache[ck]) return this.cache[ck];
    let rows;
    if (tf === '5m') rows = pack.m5;
    else if (tf === '1d') rows = pack.d1;
    else {
      rows = this.aggregate(pack.m5, TF_MS[tf]);
      if (onProgress) onProgress(rows.length);
    }
    this.cache[ck] = rows;
    return rows;
  },

  aggregate(m5, tfMs) {
    const out = [];
    let bucketStart = -1, o = 0, h = -Infinity, l = Infinity, c = 0, v = 0, n = 0;
    for (let i = 0; i < m5.length; i++) {
      const r = m5[i];
      const b = Math.floor(r[0] / tfMs) * tfMs;
      if (b !== bucketStart) {
        if (n > 0) out.push([bucketStart, o, h, l, c, v]);
        bucketStart = b; o = r[1]; h = r[2]; l = r[3]; c = r[4]; v = r[5]; n = 1;
      } else {
        if (r[2] > h) h = r[2];
        if (r[3] < l) l = r[3];
        c = r[4]; v += r[5]; n++;
      }
    }
    if (n > 0) out.push([bucketStart, o, h, l, c, v]);
    return out;
  },

  /* ایندکس کندل جاری باینری: آخرین کندلی که openTime <= ts */
  findIndex(rows, ts) {
    let lo = 0, hi = rows.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid][0] <= ts) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans;
  },
};
