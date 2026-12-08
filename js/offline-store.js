/* offline-store.js — IndexedDB cache for large structured market datasets. */
'use strict';

const OfflineStore = (() => {
  const DB_NAME='cotrader-local', DB_VERSION=1;
  let dbPromise=null;

  function open() {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB unavailable'));
    if (!dbPromise) dbPromise=new Promise((resolve,reject) => {
      const request=indexedDB.open(DB_NAME,DB_VERSION);
      request.onupgradeneeded=() => {
        const db=request.result;
        if (!db.objectStoreNames.contains('datasets')) db.createObjectStore('datasets',{keyPath:'id'});
        if (!db.objectStoreNames.contains('metadata')) db.createObjectStore('metadata',{keyPath:'key'});
      };
      request.onsuccess=() => resolve(request.result);
      request.onerror=() => reject(request.error || new Error('Could not open IndexedDB'));
      request.onblocked=() => reject(new Error('IndexedDB upgrade blocked'));
    }).catch(error => { dbPromise=null; throw error; });
    return dbPromise;
  }
  async function run(storeName, mode, action) {
    const db=await open();
    return new Promise((resolve,reject) => {
      const tx=db.transaction(storeName,mode);
      const store=tx.objectStore(storeName);
      let result;
      try { result=action(store); } catch (error) { reject(error); return; }
      tx.oncomplete=() => resolve(result && typeof result==='object' && 'result' in result ? result.result : result);
      tx.onerror=() => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort=() => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  }
  async function putDataset(key,pack) {
    const record={id:key, key, m5:pack.m5, d1:pack.d1, prec:pack.prec,
      savedAt:Date.now(), source:pack.info?.source || pack.source || 'static'};
    await run('datasets','readwrite',store => store.put(record));
    await run('metadata','readwrite',store => store.put({key, savedAt:record.savedAt,
      m5:pack.m5.length, d1:pack.d1.length, from:pack.m5[0]?.[0], to:pack.m5.at(-1)?.[0]}));
    return true;
  }
  async function getDataset(key) {
    const record=await run('datasets','readonly',store => store.get(key));
    return record || null;
  }
  async function deleteDataset(key) {
    await run('datasets','readwrite',store => store.delete(key));
    await run('metadata','readwrite',store => store.delete(key));
  }
  async function clearDatasets() {
    await run('datasets','readwrite',store => store.clear());
    await run('metadata','readwrite',store => store.clear());
  }
  async function list() { return run('metadata','readonly',store => store.getAll()); }
  async function storageInfo() {
    const datasets=await list().catch(() => []);
    let estimate={usage:0,quota:0};
    try { if (navigator.storage?.estimate) estimate=await navigator.storage.estimate(); } catch (_) {}
    return {datasets:datasets.length, usage:estimate.usage || 0, quota:estimate.quota || 0,
      ratio:estimate.quota ? (estimate.usage || 0) / estimate.quota : 0};
  }
  async function persist() {
    try { return navigator.storage?.persist ? await navigator.storage.persist() : false; }
    catch (_) { return false; }
  }

  return {open, putDataset, getDataset, deleteDataset, clearDatasets, list, storageInfo, persist};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = OfflineStore;
