/* market.js — shared instrument metadata and OHLC integrity rules.
 * Pure module: usable by the browser and by Node contract tests.
 * Metadata describes the simulator's units. Broker-specific tick values are
 * deliberately null when they cannot be established from the data source.
 */
'use strict';

const Market = (() => {
  const SOURCE = {
    binance: 'Binance Spot public API',
    yahoo: 'Yahoo Finance chart API',
  };

  const INSTRUMENTS = [
    {key:'btc', sym:'BTCUSDT', name:'بیت‌کوین', nameEn:'Bitcoin', icon:'₿', source:'binance', marketType:'crypto', base:'BTC', quote:'USDT', pnlCurrency:'USD', prec:1, pip:0.1, point:0.1, tickSize:null, tickValue:null, contractSize:1, positionUnit:'BTC', specStatus:'linear-spot'},
    {key:'paxg', sym:'PAXGUSDT', name:'طلا (PAXG)', nameEn:'Gold (PAXG)', icon:'Au', source:'binance', marketType:'crypto', base:'PAXG', quote:'USDT', pnlCurrency:'USD', prec:2, pip:0.01, point:0.01, tickSize:null, tickValue:null, contractSize:1, positionUnit:'PAXG', specStatus:'linear-spot'},
    {key:'eth', sym:'ETHUSDT', name:'اتریوم', nameEn:'Ethereum', icon:'Ξ', source:'binance', marketType:'crypto', base:'ETH', quote:'USDT', pnlCurrency:'USD', prec:2, pip:0.01, point:0.01, tickSize:null, tickValue:null, contractSize:1, positionUnit:'ETH', specStatus:'linear-spot'},
    {key:'eurusd', sym:'EURUSDT', name:'یورو/دلار (کریپتو)', nameEn:'EUR/USD (crypto)', icon:'€', source:'binance', marketType:'crypto', base:'EUR', quote:'USDT', pnlCurrency:'USD', prec:5, pip:0.0001, point:0.00001, tickSize:null, tickValue:null, contractSize:1, positionUnit:'EUR', specStatus:'linear-spot'},
    {key:'goldf', sym:'GC=F', name:'طلا فیوچرز (GC)', nameEn:'Gold futures (GC)', icon:'G', source:'yahoo', marketType:'futures', base:'XAU', quote:'USD', pnlCurrency:'USD', prec:1, pip:0.1, point:0.1, tickSize:0.1, tickValue:10, contractSize:100, positionUnit:'contracts', specStatus:'exchange-standard', aliases:['xauusd']},
    {key:'oil', sym:'CL=F', name:'نفت WTI (CL)', nameEn:'WTI oil (CL)', icon:'🛢', source:'yahoo', marketType:'futures', base:'CL', quote:'USD', pnlCurrency:'USD', prec:2, pip:0.01, point:0.01, tickSize:0.01, tickValue:1, contractSize:100, positionUnit:'contracts', specStatus:'exchange-standard'},
    {key:'sol', sym:'SOLUSDT', name:'سولانا', nameEn:'Solana', icon:'◎', source:'binance', marketType:'crypto', base:'SOL', quote:'USDT', pnlCurrency:'USD', prec:2, pip:0.01, point:0.01, tickSize:null, tickValue:null, contractSize:1, positionUnit:'SOL', specStatus:'linear-spot'},
    {key:'xrp', sym:'XRPUSDT', name:'ریپل', nameEn:'XRP', icon:'✕', source:'binance', marketType:'crypto', base:'XRP', quote:'USDT', pnlCurrency:'USD', prec:4, pip:0.0001, point:0.0001, tickSize:null, tickValue:null, contractSize:1, positionUnit:'XRP', specStatus:'linear-spot'},
    {key:'doge', sym:'DOGEUSDT', name:'دوج‌کوین', nameEn:'Dogecoin', icon:'Ð', source:'binance', marketType:'crypto', base:'DOGE', quote:'USDT', pnlCurrency:'USD', prec:5, pip:0.00001, point:0.00001, tickSize:null, tickValue:null, contractSize:1, positionUnit:'DOGE', specStatus:'linear-spot'},
    {key:'ada', sym:'ADAUSDT', name:'کاردانو', nameEn:'Cardano', icon:'₳', source:'binance', marketType:'crypto', base:'ADA', quote:'USDT', pnlCurrency:'USD', prec:4, pip:0.0001, point:0.0001, tickSize:null, tickValue:null, contractSize:1, positionUnit:'ADA', specStatus:'linear-spot'},
    {key:'eurusdx', sym:'EURUSD=X', name:'یورو/دلار (فارکس)', nameEn:'EUR/USD (FX)', icon:'€', source:'yahoo', marketType:'forex', base:'EUR', quote:'USD', pnlCurrency:'USD', prec:5, pip:0.0001, point:0.00001, tickSize:0.00001, tickValue:1, contractSize:100000, positionUnit:'EUR', specStatus:'standard-lot-convention', aliases:['eurusd-fx']},
    {key:'gbpusdx', sym:'GBPUSD=X', name:'پوند/دلار (فارکس)', nameEn:'GBP/USD (FX)', icon:'£', source:'yahoo', marketType:'forex', base:'GBP', quote:'USD', pnlCurrency:'USD', prec:5, pip:0.0001, point:0.00001, tickSize:0.00001, tickValue:1, contractSize:100000, positionUnit:'GBP', specStatus:'standard-lot-convention', aliases:['gbpusd']},
    {key:'usdjpyx', sym:'USDJPY=X', name:'دلار/ین (فارکس)', nameEn:'USD/JPY (FX)', icon:'¥', source:'yahoo', marketType:'forex', base:'USD', quote:'JPY', pnlCurrency:'USD', prec:3, pip:0.01, point:0.001, tickSize:0.001, tickValue:0.1, contractSize:100000, positionUnit:'USD', specStatus:'standard-lot-convention', aliases:['usdjpy'], conversionSymbol:'usdjpyx'},
    {key:'dji', sym:'^DJI', name:'داو جونز', nameEn:'Dow Jones', icon:'🏭', source:'yahoo', marketType:'index', base:'DJI', quote:'USD', pnlCurrency:'USD', prec:2, pip:1, point:1, tickSize:null, tickValue:null, contractSize:null, positionUnit:'index units', specStatus:'simulation-linear'},
    {key:'ndx', sym:'^NDX', name:'نزدک ۱۰۰', nameEn:'Nasdaq 100', icon:'💻', source:'yahoo', marketType:'index', base:'NDX', quote:'USD', pnlCurrency:'USD', prec:2, pip:1, point:1, tickSize:null, tickValue:null, contractSize:null, positionUnit:'index units', specStatus:'simulation-linear'},
    {key:'xagusd', sym:'SI=F', name:'نقره فیوچرز (SI)', nameEn:'Silver futures (SI)', icon:'🥈', source:'yahoo', marketType:'futures', base:'XAG', quote:'USD', pnlCurrency:'USD', prec:3, pip:0.001, point:0.001, tickSize:0.001, tickValue:5, contractSize:5000, positionUnit:'contracts', specStatus:'exchange-standard'},
    {key:'btcusd', sym:'BTC-USD', name:'بیت‌کوین USD', nameEn:'Bitcoin USD', icon:'₿', source:'yahoo', marketType:'crypto', base:'BTC', quote:'USD', pnlCurrency:'USD', prec:3, pip:1, point:0.01, tickSize:null, tickValue:null, contractSize:1, positionUnit:'BTC', specStatus:'linear-spot'},
    {key:'ethusd', sym:'ETH-USD', name:'اتریوم USD', nameEn:'Ethereum USD', icon:'Ξ', source:'yahoo', marketType:'crypto', base:'ETH', quote:'USD', pnlCurrency:'USD', prec:3, pip:0.1, point:0.01, tickSize:null, tickValue:null, contractSize:1, positionUnit:'ETH', specStatus:'linear-spot'},
    {key:'audusd', sym:'AUDUSD=X', name:'دلار استرالیا/دلار', nameEn:'AUD/USD (FX)', icon:'🇦🇺', source:'yahoo', marketType:'forex', base:'AUD', quote:'USD', pnlCurrency:'USD', prec:5, pip:0.0001, point:0.00001, tickSize:0.00001, tickValue:1, contractSize:100000, positionUnit:'AUD', specStatus:'standard-lot-convention'},
    {key:'usdchf', sym:'USDCHF=X', name:'دلار/فرانک سوئیس', nameEn:'USD/CHF (FX)', icon:'🇨🇭', source:'yahoo', marketType:'forex', base:'USD', quote:'CHF', pnlCurrency:'USD', prec:5, pip:0.0001, point:0.00001, tickSize:0.00001, tickValue:1, contractSize:100000, positionUnit:'USD', specStatus:'standard-lot-convention', conversionSymbol:'usdchf'},
    {key:'usdcad', sym:'USDCAD=X', name:'دلار/دلار کانادا', nameEn:'USD/CAD (FX)', icon:'🇨🇦', source:'yahoo', marketType:'forex', base:'USD', quote:'CAD', pnlCurrency:'USD', prec:5, pip:0.0001, point:0.00001, tickSize:0.00001, tickValue:1, contractSize:100000, positionUnit:'USD', specStatus:'standard-lot-convention', conversionSymbol:'usdcad'},
    {key:'bnb', sym:'BNBUSDT', name:'بایننس کوین', nameEn:'BNB', icon:'🔶', source:'binance', marketType:'crypto', base:'BNB', quote:'USDT', pnlCurrency:'USD', prec:2, pip:0.01, point:0.01, tickSize:null, tickValue:null, contractSize:1, positionUnit:'BNB', specStatus:'linear-spot'},
    {key:'link', sym:'LINKUSDT', name:'چین‌لینک', nameEn:'Chainlink', icon:'🔗', source:'binance', marketType:'crypto', base:'LINK', quote:'USDT', pnlCurrency:'USD', prec:3, pip:0.001, point:0.001, tickSize:null, tickValue:null, contractSize:1, positionUnit:'LINK', specStatus:'linear-spot'},
    {key:'ltc', sym:'LTCUSDT', name:'لایت‌کوین', nameEn:'Litecoin', icon:'Ł', source:'binance', marketType:'crypto', base:'LTC', quote:'USDT', pnlCurrency:'USD', prec:2, pip:0.01, point:0.01, tickSize:null, tickValue:null, contractSize:1, positionUnit:'LTC', specStatus:'linear-spot'},
    {key:'avax', sym:'AVAXUSDT', name:'آوالانچ', nameEn:'Avalanche', icon:'🔺', source:'binance', marketType:'crypto', base:'AVAX', quote:'USDT', pnlCurrency:'USD', prec:3, pip:0.001, point:0.001, tickSize:null, tickValue:null, contractSize:1, positionUnit:'AVAX', specStatus:'linear-spot'},
    {key:'ngf', sym:'NG=F', name:'گاز طبیعی (NG)', nameEn:'Natural gas (NG)', icon:'🔥', source:'yahoo', marketType:'futures', base:'NG', quote:'USD', pnlCurrency:'USD', prec:3, pip:0.001, point:0.001, tickSize:0.001, tickValue:10, contractSize:10000, positionUnit:'contracts', specStatus:'exchange-standard'},
    {key:'bzf', sym:'BZ=F', name:'نفت برنت (BZ)', nameEn:'Brent oil (BZ)', icon:'🛢', source:'yahoo', marketType:'futures', base:'BZ', quote:'USD', pnlCurrency:'USD', prec:2, pip:0.01, point:0.01, tickSize:0.01, tickValue:1, contractSize:100, positionUnit:'contracts', specStatus:'exchange-standard'},
    {key:'spx', sym:'^GSPC', name:'اس‌اندپی ۵۰۰', nameEn:'S&P 500', icon:'📊', source:'yahoo', marketType:'index', base:'SPX', quote:'USD', pnlCurrency:'USD', prec:2, pip:1, point:1, tickSize:null, tickValue:null, contractSize:null, positionUnit:'index units', specStatus:'simulation-linear'},
    {key:'ixic', sym:'^IXIC', name:'نزدک ترکیبی', nameEn:'Nasdaq Composite', icon:'💻', source:'yahoo', marketType:'index', base:'IXIC', quote:'USD', pnlCurrency:'USD', prec:2, pip:1, point:1, tickSize:null, tickValue:null, contractSize:null, positionUnit:'index units', specStatus:'simulation-linear'},
  ];

  const byKey = new Map(INSTRUMENTS.map(item => [item.key, item]));
  const bySymbol = new Map(INSTRUMENTS.map(item => [item.sym, item]));
  const aliasMap = new Map();
  for (const item of INSTRUMENTS) {
    for (const alias of item.aliases || []) aliasMap.set(alias.toLowerCase(), item.key);
    aliasMap.set(item.key.toLowerCase(), item.key);
    aliasMap.set(item.sym.toLowerCase(), item.key);
  }

  function canonicalKey(key) { const text=String(key ?? '').trim(); return aliasMap.get(text.toLowerCase()) || text; }
  function instrument(key) {
    const canonical = canonicalKey(key);
    const item = byKey.get(canonical);
    return item ? Object.assign({}, item, {key:item.key, canonicalKey:canonical}) : null;
  }
  function symbol(key) { return bySymbol.get(key) || null; }

  function validateOHLC(rows, options = {}) {
    const expectedMs = options.expectedMs || null;
    const completedThrough = options.completedThrough == null ? Infinity : +options.completedThrough;
    const maxErrors = options.maxErrors || 100;
    const errors = [], warnings = [];
    let duplicates = 0, outOfOrder = 0, gaps = 0, maxGapMs = 0, previousTs = null;
    if (!Array.isArray(rows)) return {valid:false, errors:['rows must be an array'], warnings, duplicates:0, outOfOrder:0, gaps:0, maxGapMs:0, count:0};
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || row.length < 6) {
        errors.push(`row ${i}: expected [timestamp, open, high, low, close, volume]`);
      } else {
        const [ts, o, h, l, c, v] = row;
        if (!Number.isFinite(ts) || ts < 0) errors.push(`row ${i}: invalid timestamp`);
        for (const [name, value] of [['open',o],['high',h],['low',l],['close',c],['volume',v]]) {
          if (!Number.isFinite(value)) errors.push(`row ${i}: ${name} is not finite`);
        }
        if (Number.isFinite(o) && Number.isFinite(h) && Number.isFinite(l) && Number.isFinite(c)) {
          // Zero/negative prices are historically possible (for example WTI in
          // April 2020). Preserve them as data; trading entry validation still
          // requires a positive usable price.
          if (o <= 0 || h <= 0 || l <= 0 || c <= 0) warnings.push(`row ${i}: non-positive historical price`);
          if (h < o || h < c) errors.push(`row ${i}: high is below open or close`);
          if (l > o || l > c) errors.push(`row ${i}: low is above open or close`);
          if (h < l) errors.push(`row ${i}: high is below low`);
        }
        if (Number.isFinite(v) && v < 0) errors.push(`row ${i}: volume is negative`);
        if (expectedMs && Number.isFinite(ts) && ts % expectedMs !== 0)
          warnings.push(`row ${i}: timestamp is not aligned to ${expectedMs}ms`);
        if (Number.isFinite(ts) && ts + (expectedMs || 0) > completedThrough)
          warnings.push(`row ${i}: candle may be incomplete`);
        if (previousTs != null && Number.isFinite(ts)) {
          if (ts === previousTs) { duplicates++; errors.push(`row ${i}: duplicate timestamp`); }
          else if (ts < previousTs) { outOfOrder++; errors.push(`row ${i}: timestamp is out of order`); }
          else if (expectedMs) {
            const gap = ts - previousTs;
            maxGapMs = Math.max(maxGapMs, gap);
            if (gap > expectedMs) { gaps++; warnings.push(`row ${i}: missing interval(s), gap ${gap}ms`); }
          }
        }
        if (Number.isFinite(ts)) previousTs = ts;
      }
      if (errors.length >= maxErrors) { warnings.push('error limit reached; validation stopped early'); break; }
    }
    return {valid:errors.length === 0, errors, warnings, duplicates, outOfOrder, gaps, maxGapMs, count:rows.length};
  }

  function aggregate(m5, tfMs) {
    if (![9e5,36e5,144e5,864e5].includes(tfMs)) throw new TypeError('Unsupported timeframe: ' + tfMs);
    const report = validateOHLC(m5, {expectedMs:3e5, maxErrors:20});
    if (!report.valid) throw new TypeError('Cannot aggregate invalid OHLC data: ' + report.errors[0]);
    const out = [];
    let bucketStart = -1, o = 0, h = -Infinity, l = Infinity, c = 0, v = 0, n = 0;
    for (const r of m5) {
      const b = Math.floor(r[0] / tfMs) * tfMs;
      if (b !== bucketStart) {
        if (n > 0) out.push([bucketStart,o,h,l,c,v]);
        bucketStart=b; o=r[1]; h=r[2]; l=r[3]; c=r[4]; v=r[5]; n=1;
      } else {
        if (r[2] > h) h=r[2];
        if (r[3] < l) l=r[3];
        c=r[4]; v+=r[5]; n++;
      }
    }
    if (n > 0) out.push([bucketStart,o,h,l,c,v]);
    return out;
  }

  return {INSTRUMENTS, SOURCE, canonicalKey, instrument, symbol, validateOHLC, aggregate};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Market;
