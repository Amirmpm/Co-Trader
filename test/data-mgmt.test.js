/* Contract test for the Settings → «مدیریت داده و چارت‌ها» section.
   Checks the client mirror of download_data.get_short (dmShort) against the
   known manifest shorts, and catalog/manifest consistency rules.
   Run: node test/data-mgmt.test.js */
'use strict';
const fs = require('fs'), path = require('path');
const { makeSandbox, load, extract, makeAssert } = require('./helpers');

const A = makeAssert();
const sb = makeSandbox();

load(sb, 'js/i18n.js');
load(sb, 'js/fa.js');
load(sb, 'js/data.js');
load(sb, 'js/settings.js');
load(sb, 'js/agg.js');

const appSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

(async () => {
  const { SYMBOLS, Settings } = extract(sb, ['SYMBOLS', 'Settings']);
  if (typeof Settings !== 'undefined' && Settings.init) Settings.init(null);

  /* 1) dmShort mirror of get_short — special overrides must match manifest keys */
  const m = appSrc.match(/function dmShort\(sym\) \{[\s\S]*?\n  \}/);
  A.ok('dmShort exists in app.js', !!m);
  if (m) {
    const dmShort = new Function('return (' +
      m[0].replace('function dmShort(sym) {', 'function (sym) {') + ')')();
    /* same expectations as tools/download_data.py get_short overrides */
    A.eq('EURUSDT → eurusd', dmShort('EURUSDT'), 'eurusd');
    A.eq('EURUSD=X → eurusdx', dmShort('EURUSD=X'), 'eurusdx');
    A.eq('GBPUSD=X → gbpusdx', dmShort('GBPUSD=X'), 'gbpusdx');
    A.eq('USDJPY=X → usdjpyx', dmShort('USDJPY=X'), 'usdjpyx');
    A.eq('GC=F → goldf', dmShort('GC=F'), 'goldf');
    A.eq('CL=F → oil', dmShort('CL=F'), 'oil');
    A.eq('SI=F → xagusd', dmShort('SI=F'), 'xagusd');
    A.eq('NG=F → ngf', dmShort('NG=F'), 'ngf');
    A.eq('BZ=F → bzf', dmShort('BZ=F'), 'bzf');
    A.eq('^GSPC → spx', dmShort('^GSPC'), 'spx');
    A.eq('^IXIC → ixic', dmShort('^IXIC'), 'ixic');
    A.eq('SOLUSDT → sol', dmShort('SOLUSDT'), 'sol');
    A.eq('BNBUSDT → bnb', dmShort('BNBUSDT'), 'bnb');
    A.eq('BTCUSDT → btc', dmShort('BTCUSDT'), 'btc');

    /* 2) catalog: every catalog symbol must map to a SYMBOLS meta key */
    const catMatch = appSrc.match(/const DATA_CATALOG = \[[\s\S]*?\n  \];/);
    A.ok('DATA_CATALOG exists', !!catMatch);
    if (catMatch) {
      const catSyms = [...catMatch[0].matchAll(/sym:\s*'([^']+)'/g)].map(x => x[1]);
      A.ok('catalog has full asset list (' + catSyms.length + ')', catSyms.length >= 25);
      A.ok('catalog includes gold (GC=F)', catSyms.includes('GC=F'));
      A.ok('catalog includes silver (SI=F)', catSyms.includes('SI=F'));
      const keys = new Set(SYMBOLS.map(s => s.key));
      const noMeta = catSyms.filter(s => !keys.has(dmShort(s)));
      A.ok('every catalog symbol has a SYMBOLS meta (missing: ' + noMeta.join(',') + ')',
           noMeta.length === 0);
    }
  }

  /* 3) btsCardEnabled helper exists (was a ReferenceError before the fix) */
  A.ok('btsCardEnabled is defined', /function btsCardEnabled\(\)/.test(appSrc));

  /* 4) old updater replaced by the data-management section */
  A.ok('old buildUpdateSettings removed', !/function buildUpdateSettings\(/.test(appSrc));
  A.ok('buildDataManagement defined', /function buildDataManagement\(/.test(appSrc));
  A.ok('buildDataManagement wired in renderSettings', /buildDataManagement\(\)/.test(appSrc));

  /* 5) settings store: backtest.sessions default on (drives btsCardEnabled) */
  A.eq('backtest.sessions defaults on', Settings.get('backtest.sessions'), true);

  A.done('data mgmt contract');
  process.exit(A.fail ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(1); });
