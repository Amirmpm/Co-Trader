'use strict';
const assert=require('assert');
const {makeSandbox,load,extract}=require('./helpers');
const data={};
let failKey=null;
const localStorage={
  get length(){return Object.keys(data).length;},
  key(index){return Object.keys(data)[index] ?? null;},
  getItem(key){return key in data?data[key]:null;},
  setItem(key,value){if(key===failKey){failKey=null;throw new Error('QuotaExceededError');}data[key]=String(value);},
  removeItem(key){delete data[key];},
};
const sb=makeSandbox({localStorage});
load(sb,'js/storage.js');
const {StorageManager:S}=extract(sb,['StorageManager']);
assert.equal(S.available(),true);
localStorage.setItem('tr-wallet-v2',JSON.stringify({bal:8000,positions:[],history:[]}));
localStorage.setItem('tr-journal-notes',JSON.stringify({a:'note'}));
localStorage.setItem('tr-ai-settings',JSON.stringify({key:'secret'}));
localStorage.setItem('unrelated','keep');
const migration=S.migrate(); assert.equal(migration.ok,true); assert.equal(migration.already,false);
assert.ok(JSON.parse(data['cot.storage.recovery.v1']).stores['tr-wallet-v2']);
assert.equal(S.migrate().already,true);
const safeBackup=S.createBackup(false);
assert.ok(!safeBackup.includes('secret'));
assert.equal(S.preview(safeBackup).hasSensitive,false);
const sensitiveBackup=S.createBackup(true);
assert.equal(S.preview(sensitiveBackup).hasSensitive,true);
const tampered=JSON.parse(safeBackup); tampered.stores['tr-wallet-v2']=JSON.stringify({bal:9000});
assert.throws(()=>S.preview(JSON.stringify(tampered)),/integrity/);
assert.throws(()=>S.preview('{bad'),/Invalid JSON/);
assert.throws(()=>S.preview(JSON.stringify({v:99,stores:{}})),/Unsupported/);
const preview=S.preview(sensitiveBackup);
assert.ok(preview.categories.trades>=1 && preview.categories.journal>=1 && preview.categories.sensitive===1);
data['tr-ai-settings']=JSON.stringify({key:'current'});
const restored=S.restore(sensitiveBackup,{includeSensitive:false});
assert.equal(restored.ok,true);
assert.equal(JSON.parse(data['tr-ai-settings']).key,'current','AI key requires explicit consent');
assert.equal(data.unrelated,'keep','unrelated storage survives');
const v1=JSON.stringify({v:1,wallet:{bal:1234},notes:{x:'old'}});
assert.equal(S.preview(v1).entries['tr-wallet-v2'],JSON.stringify({bal:1234}));
const atomicStores={'tr-wallet-v2':JSON.stringify({bal:1}),'tr-journal-notes':JSON.stringify({x:'new'})};
const atomicBackup=JSON.stringify({v:2,stores:atomicStores,integrity:S.checksum(JSON.stringify(atomicStores))});
const missingIntegrity=JSON.parse(safeBackup); delete missingIntegrity.integrity;
assert.throws(()=>S.preview(JSON.stringify(missingIntegrity)),/integrity/);
const before=data['tr-wallet-v2'];
failKey='tr-journal-notes';
const failed=S.restore(atomicBackup);
assert.equal(failed.ok,false);
assert.equal(data['tr-wallet-v2'],before,'failed multi-key restore rolls back');
assert.ok(S.usage().bytes>0);
console.log('✅ migration recovery, integrity-checked preview, sensitive-key consent, v1 compatibility and atomic rollback');
