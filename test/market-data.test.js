'use strict';
const fs=require('fs'), path=require('path'), zlib=require('zlib');
const assert=require('assert');
const {makeSandbox,load,extract}=require('./helpers');
const Market=require('../js/market.js');
const canonical=(sym,expected)=>assert.equal(Market.canonicalKey(sym),expected);
canonical('BTCUSDT','btc'); canonical('EURUSD=X','eurusdx'); canonical('EURUSDT','eurusd');
canonical('GC=F','goldf'); canonical('XAUUSD','goldf'); canonical('^GSPC','spx');
assert.equal(Market.instrument('goldf').contractSize,100);
assert.equal(Market.instrument('eurusdx').contractSize,100000);
assert.equal(Market.instrument('dji').contractSize,null);
let report=Market.validateOHLC([[0,100,101,99,100,1],[0,100,101,99,100,1]]);
assert.equal(report.valid,false); assert.equal(report.duplicates,1);
report=Market.validateOHLC([[300000,100,101,99,100,1],[0,100,101,99,100,1]]);
assert.equal(report.valid,false); assert.equal(report.outOfOrder,1);
report=Market.validateOHLC([[0,100,99,101,100,1]]); assert.equal(report.valid,false);
report=Market.validateOHLC([[0,-1,0,-2,-1,1]]); assert.equal(report.valid,true); assert.ok(report.warnings.length);
report=Market.validateOHLC([[0,100,101,99,100,1],[600000,100,101,99,100,1]],{expectedMs:300000});
assert.equal(report.valid,true); assert.equal(report.gaps,1);
const agg=Market.aggregate([[0,100,103,99,102,2],[300000,102,104,101,103,3],[3600000,200,201,199,200,4]],3600000);
assert.deepEqual(agg,[[0,100,104,99,103,5],[3600000,200,201,199,200,4]]);
assert.throws(()=>Market.aggregate([[300000,100,101,99,100,1],[0,100,101,99,100,1]],3600000),/invalid OHLC/);
console.log('✅ canonical instruments, tick/contract metadata, OHLC rejection, gaps and UTC aggregation');

const manifest=JSON.parse(fs.readFileSync('data/manifest.json','utf8'));
const validation=JSON.parse(fs.readFileSync('data/validation-report.json','utf8'));
assert.equal(manifest.sample,false); assert.equal(validation.valid,true); assert.equal(validation.duplicateCount,0);
const gzipRows=tf=>JSON.parse(zlib.gunzipSync(fs.readFileSync(`data/btc-${tf}.json.gz`))).rows;
const m5=gzipRows('5m'), d1=gzipRows('1d');
assert.equal(m5.length,52992); assert.equal(d1.length,184);
assert.equal(m5[0][0],1777593600000); assert.equal(m5.at(-1)[0],1793490900000);
assert.equal(Market.validateOHLC(m5,{expectedMs:300000}).valid,true);
assert.equal(Market.validateOHLC(d1,{expectedMs:86400000}).valid,true);
for (const tf of ['5m','1d']) {
  const bytes=fs.readFileSync(`data/btc-${tf}.json.gz`);
  assert.equal(require('crypto').createHash('sha256').update(bytes).digest('hex'),manifest.symbols[0].files[tf==='5m'?'m5':'d1'].sha256);
}
console.log('✅ packaged dataset hashes, 52,992 real 5m candles and 184 derived UTC daily candles');

(async()=>{
  let stored=null;
  const sb=makeSandbox({
    Response, Blob, DecompressionStream, TextDecoder,
    fetch:async url=>{
      if (url==='data/manifest.json') return new Response(fs.readFileSync('data/manifest.json'));
      if (url.endsWith('.gz')) return new Response(fs.readFileSync(path.join(process.cwd(),url)));
      throw new Error('not found');
    },
    OfflineStore:{getDataset:async()=>stored,putDataset:async(_key,pack)=>{stored={m5:pack.m5,d1:pack.d1};}},
  });
  load(sb,'js/data.js');
  const {DataStore}=extract(sb,['DataStore']);
  await DataStore.init();
  assert.throws(()=>DataStore.validateManifest({symbols:[{short:'btc',sym:'ETHUSDT'}]}),/mismatch/);
  assert.throws(()=>DataStore.validateManifest({symbols:[{short:'../btc',sym:'BTCUSDT'}]}),/unsafe/);
  const pack=await DataStore.load('BTCUSDT');
  assert.equal(pack.m5.length,m5.length); assert.equal(pack.source,'network'); assert.ok(stored);
  assert.equal(await DataStore.load('btc'),pack,'canonical cache key');
  delete DataStore.cache.btc;
  sb.fetch=async()=>{throw new Error('offline');};
  const offline=await DataStore.load('btc');
  assert.equal(offline.source,'indexeddb'); assert.equal(offline.m5.length,m5.length);
  await assert.rejects(()=>DataStore.load('unknown'),/not in the manifest/);
  console.log('✅ manifest validation, gzip loading, canonical cache reuse and IndexedDB fallback');
})().catch(error=>{console.error(error);process.exit(1);});
