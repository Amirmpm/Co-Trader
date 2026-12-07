/* data.js — لودر دادهٔ فشرده و مدیریت نمادها */
'use strict';

const SYMBOLS = [
  {key: 'btc',    sym: 'BTCUSDT',  name: 'بیت‌کوین',     icon: '₿',  prec: 1, pip: 0.1,    lot: 1,      qtyName: '', },
  {key: 'paxg',   sym: 'PAXGUSDT', name: 'طلا (PAXG)',   icon: 'Au', prec: 2, pip: 0.01,   lot: 1,      qtyName: 'اونس'},
  {key: 'eth',    sym: 'ETHUSDT',  name: 'اتریوم',       icon: 'Ξ',  prec: 2, pip: 0.01,   lot: 1,      qtyName: 'اتریوم'},
  {key: 'eurusd', sym: 'EURUSDT',  name: 'یورو/دلار',    icon: '€',  prec: 5, pip: 0.0001, lot: 100000, qtyName: 'لات'},
  {key: 'goldf',  sym: 'GC=F',     name: 'طلا فیوچرز',   icon: 'G',  prec: 1, pip: 0.1,    lot: 100,    qtyName: 'لات'},
  {key: 'oil',    sym: 'CL=F',     name: 'نفت WTI',      icon: '🛢',  prec: 2, pip: 0.01,   lot: 100,    qtyName: 'لات'},
  {key: 'sol',    sym: 'SOLUSDT',  name: 'سولانا',       icon: '◎',  prec: 2, pip: 0.01,   lot: 1,      qtyName: ''},
  {key: 'xrp',    sym: 'XRPUSDT',  name: 'ریپل',         icon: '✕',  prec: 4, pip: 0.0001, lot: 1,      qtyName: ''},
  {key: 'doge',   sym: 'DOGEUSDT', name: 'دوج‌کوین',     icon: 'Ð',  prec: 5, pip: 0.00001,lot: 1,      qtyName: ''},
  {key: 'ada',    sym: 'ADAUSDT',  name: 'کاردانو',      icon: '₳',  prec: 4, pip: 0.0001, lot: 1,      qtyName: ''},
  {key: 'eurusdx',sym: 'EURUSD=X', name: 'یورو/دلار (فارکس)', icon: '€', prec: 5, pip: 0.0001, lot: 100000, qtyName: 'لات'},
  {key: 'gbpusd', sym: 'GBPUSD=X', name: 'پوند/دلار',    icon: '£',  prec: 5, pip: 0.0001, lot: 100000, qtyName: 'لات'},
  {key: 'usdjpy', sym: 'USDJPY=X', name: 'دلار/ین',      icon: '¥',  prec: 3, pip: 0.001,  lot: 100000, qtyName: 'لات'},
  {key: 'dji',    sym: '^DJI',     name: 'داو جونز',     icon: '🏭', prec: 2, pip: 1,      lot: 1,      qtyName: ''},
  {key: 'ndx',    sym: '^NDX',     name: 'نزدک ۱۰۰',     icon: '💻', prec: 2, pip: 1,      lot: 1,      qtyName: ''},
  // --- جدید: فارکس طلا/نقره و جفت‌ارزهای ماژور ---
  {key: 'xauusd', sym: 'GC=F',     name: 'طلا فارکس (XAUUSD)',  icon: '🥇', prec: 1, pip: 0.1,    lot: 100,    qtyName: 'اونس'},
  {key: 'xagusd', sym: 'SI=F',     name: 'نقره فارکس (XAGUSD)', icon: '🥈', prec: 3, pip: 0.001,  lot: 5000,   qtyName: 'اونس'},
  {key: 'btcusd', sym: 'BTC-USD',  name: 'بیت‌کوین USD',       icon: '₿',  prec: 3, pip: 1,      lot: 1,      qtyName: ''},
  {key: 'ethusd', sym: 'ETH-USD',  name: 'اتریوم USD',        icon: 'Ξ',  prec: 3, pip: 0.1,    lot: 1,      qtyName: ''},
  {key: 'gbpusdx',sym: 'GBPUSD=X', name: 'پوند/دلار (فارکس)',  icon: '£',  prec: 5, pip: 0.0001, lot: 100000, qtyName: 'لات'},
  {key: 'usdjpyx',sym: 'USDJPY=X', name: 'دلار/ین (فارکس)',    icon: '¥',  prec: 5, pip: 0.001,  lot: 100000, qtyName: 'لات'},
  {key: 'audusd', sym: 'AUDUSD=X', name: 'دلار استرالیا/دلار', icon: '🇦🇺', prec: 5, pip: 0.0001, lot: 100000, qtyName: 'لات'},
  {key: 'usdchf', sym: 'USDCHF=X', name: 'دلار/فرانک سوئیس',   icon: '🇨🇭', prec: 5, pip: 0.0001, lot: 100000, qtyName: 'لات'},
  {key: 'usdcad', sym: 'USDCAD=X', name: 'دلار/دلار کانادا',   icon: '🇨🇦', prec: 5, pip: 0.0001, lot: 100000, qtyName: 'لات'},
  // --- قابل دریافت از بخش «مدیریت داده» در تنظیمات ---
  {key: 'bnb',    sym: 'BNBUSDT',  name: 'بایننس کوین',   icon: '🔶', prec: 2, pip: 0.01,    lot: 1,      qtyName: ''},
  {key: 'link',   sym: 'LINKUSDT', name: 'چین‌لینک',      icon: '🔗', prec: 3, pip: 0.001,   lot: 1,      qtyName: ''},
  {key: 'ltc',    sym: 'LTCUSDT',  name: 'لایت‌کوین',     icon: 'Ł',  prec: 2, pip: 0.01,    lot: 1,      qtyName: ''},
  {key: 'avax',   sym: 'AVAXUSDT', name: 'آوالانچ',       icon: '🔺', prec: 3, pip: 0.001,   lot: 1,      qtyName: ''},
  {key: 'ngf',    sym: 'NG=F',     name: 'گاز طبیعی',     icon: '🔥', prec: 3, pip: 0.001,   lot: 10000,  qtyName: 'لات'},
  {key: 'bzf',    sym: 'BZ=F',     name: 'نفت برنت',      icon: '🛢', prec: 2, pip: 0.01,    lot: 100,    qtyName: 'لات'},
  {key: 'spx',    sym: '^GSPC',    name: 'اس‌اندپی ۵۰۰',  icon: '📊', prec: 2, pip: 1,       lot: 1,      qtyName: ''},
  {key: 'ixic',   sym: '^IXIC',    name: 'نزدک ترکیبی',   icon: '💻', prec: 2, pip: 1,       lot: 1,      qtyName: ''},
];

const DataStore = {
  manifest: null,
  cache: {},   // key -> {m5: rows, d1: rows, info}
  loading: {}, // key -> Promise

  async init() {
    // مانیفست ساده (json) را اول امتحان کن؛ اگر نبود gz را باز کن
    try {
      const r = await fetch('data/manifest.json');
      if (r.ok) { this.manifest = await r.json(); return this.manifest; }
    } catch (e) { /* فایل ساده نیست */ }
    const m = await this.fetchGz('data/manifest.json.gz');
    this.manifest = m;
    return m;
  },

  async fetchGz(url) {
    // اگر مسیر .gz بود، از روت /api/raw می‌خوانیم (URL بی‌پسوند):
    // مدیریت‌های دانلود (IDM) درخواست‌های مستقیم *.gz مرورگر را می‌ربایند و بدنهٔ خالی برمی‌گردد
    let fetchUrl = url, isGz = url.endsWith('.gz');
    if (isGz) {
      const base = url.split('/').pop().replace(/\.json\.gz$/, '');
      fetchUrl = '/api/raw/' + base;
    }
    const resp = await fetch(fetchUrl);
    if (!resp.ok) throw new Error('HTTP ' + resp.status + ' ← ' + fetchUrl);
    const buf = await resp.arrayBuffer();
    let text;
    if (isGz) {
      if (typeof DecompressionStream === 'undefined')
        throw new Error('مرورگر DecompressionStream ندارد');
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([buf]).stream().pipeThrough(ds);
      text = await new Response(stream).text();
    } else {
      text = new TextDecoder().decode(buf);
    }
    return JSON.parse(text);
  },

  async load(key) {
    if (this.cache[key]) return this.cache[key];
    if (this.loading[key]) return this.loading[key];
    this.loading[key] = (async () => {
      const info = (this.manifest.symbols || []).find(s => s.short === key);
      if (!info) throw new Error('نماد در مانیفست نیست: ' + key);
      const [m5, d1] = await Promise.all([
        this.fetchGz(`data/${key}-5m.json.gz`),
        this.fetchGz(`data/${key}-1d.json.gz`),
      ]);
      const meta = (typeof SYMBOLS !== 'undefined') ? SYMBOLS.find(s => s.key === key) : null;
      const pack = {
        info: meta ? Object.assign({}, info,
          {name: info.name ?? meta.name, icon: info.icon ?? meta.icon}) : info,
        key,
        m5: m5.rows, d1: d1.rows,
        prec: m5.prec != null ? m5.prec : (info.prec != null ? info.prec : 2),
      };
      this.cache[key] = pack;
      delete this.loading[key];
      return pack;
    })();
    return this.loading[key];
  },

  /* کندل آخر (برای ادامهٔ ریپلی تا الان) */
  lastTs(pack, tf) {
    if (tf === '5m') return pack.m5.length ? pack.m5[pack.m5.length - 1][0] : 0;
    if (tf === '1d') return pack.d1.length ? pack.d1[pack.d1.length - 1][0] : 0;
    return 0;
  },
};
