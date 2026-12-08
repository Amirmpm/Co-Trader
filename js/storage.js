/* storage.js — versioned, atomic localStorage migration and backup primitives. */
'use strict';

const StorageManager = (() => {
  const SCHEMA_KEY = 'cot.storage.schema';
  const RECOVERY_KEY = 'cot.storage.recovery.v1';
  const VERSION = 1;
  const SENSITIVE = new Set(['tr-ai-settings']);
  const isSensitive = key => SENSITIVE.has(key) || /api[-_]?key|secret|token/i.test(key);

  function available() {
    try { const key='cot.storage.probe'; localStorage.setItem(key,'1'); localStorage.removeItem(key); return true; }
    catch (_) { return false; }
  }
  function userKeys() {
    const keys = [];
    try {
      for (let i=0; i<localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('tr-') || key.startsWith('cot.')) &&
            key !== SCHEMA_KEY && key !== RECOVERY_KEY && !key.startsWith('cot.debug')) keys.push(key);
      }
    } catch (_) {}
    return keys.sort();
  }
  function checksum(text) {
    let a=2166136261, b=2246822519;
    for (let i=0; i<text.length; i++) {
      a ^= text.charCodeAt(i); a=Math.imul(a,16777619);
      b ^= text.charCodeAt(i); b=Math.imul(b,3266489917);
    }
    return (a>>>0).toString(16).padStart(8,'0') + (b>>>0).toString(16).padStart(8,'0');
  }
  function migrate() {
    if (!available()) return {ok:false, reason:'unavailable'};
    try {
      const current = JSON.parse(localStorage.getItem(SCHEMA_KEY) || 'null');
      if (current && current.version >= VERSION) return {ok:true, already:true, invalidKeys:current.invalidKeys || []};
      const keys = userKeys(), stores={}, invalidKeys=[];
      for (const key of keys) {
        const raw=localStorage.getItem(key);
        if (raw == null) continue;
        if (/^tr-/.test(key) && !['tr-lang','tr-autobackup-day','tr-stats-scope','tr-plan-day'].includes(key)) {
          try { JSON.parse(raw); } catch (_) { invalidKeys.push(key); }
        }
        stores[key]=raw;
      }
      if (keys.length && !localStorage.getItem(RECOVERY_KEY)) {
        localStorage.setItem(RECOVERY_KEY, JSON.stringify({createdAt:new Date().toISOString(), stores}));
      }
      const schema={version:VERSION, migratedAt:new Date().toISOString(), legacyKeys:keys, invalidKeys};
      localStorage.setItem(SCHEMA_KEY, JSON.stringify(schema));
      return {ok:true, already:false, invalidKeys, migratedKeys:keys.length};
    } catch (error) { return {ok:false, reason:error.message}; }
  }
  function transaction(entries) {
    const list=Object.entries(entries || {}), previous=[];
    try {
      for (const [key,value] of list) previous.push([key,localStorage.getItem(key)]);
      for (const [key,value] of list) value == null ? localStorage.removeItem(key) : localStorage.setItem(key,String(value));
      return {ok:true};
    } catch (error) {
      try { for (const [key,value] of previous) value == null ? localStorage.removeItem(key) : localStorage.setItem(key,value); }
      catch (_) {}
      return {ok:false, error:error.message};
    }
  }
  function usage() {
    let bytes=0;
    try { for (const key of userKeys()) bytes += (key.length + (localStorage.getItem(key) || '').length) * 2; } catch (_) {}
    return {bytes, keys:userKeys().length, available:available()};
  }
  function createBackup(includeSensitive=false) {
    const stores={};
    for (const key of userKeys()) {
      if (isSensitive(key) && !includeSensitive) continue;
      const raw=localStorage.getItem(key);
      if (raw != null) stores[key]=raw;
    }
    const payload={format:'co-trader-backup', v:2, backupId:'bt-'+Date.now().toString(36),
      exportedAt:new Date().toISOString(), includesSensitive:!!includeSensitive, stores};
    payload.integrity=checksum(JSON.stringify(payload.stores));
    return JSON.stringify(payload,null,2);
  }
  function preview(text) {
    if (typeof text!=='string' || text.length>20*1024*1024) throw new Error('Backup is too large or invalid');
    let obj;
    try { obj=JSON.parse(text); } catch (_) { throw new Error('Invalid JSON'); }
    if (!obj || typeof obj !== 'object') throw new Error('Invalid backup structure');
    if (![1,2].includes(obj.v)) throw new Error('Unsupported backup version');
    if (obj.v === 2 && (!obj.stores || typeof obj.stores !== 'object')) throw new Error('Backup stores are missing');
    if (obj.v === 2 && (!obj.integrity || obj.integrity !== checksum(JSON.stringify(obj.stores))))
      throw new Error('Backup integrity check failed');
    const stores=obj.stores || {};
    if (obj.v === 1) {
      if (!obj.wallet || typeof obj.wallet.bal !== 'number') throw new Error('Backup wallet is invalid');
      stores['tr-wallet-v2']=JSON.stringify(obj.wallet);
      stores['tr-journal-notes']=JSON.stringify(obj.notes || {});
    }
    const categories={trades:0,journal:0,settings:0,drawings:0,progress:0,workspaces:0,sensitive:0};
    const entries={};
    for (const [key,raw] of Object.entries(stores)) {
      if (typeof raw !== 'string' || raw.length>10*1024*1024) throw new Error(`Invalid stored value: ${key}`);
      if (!/^(tr-|cot\.)/.test(key) || key.startsWith('cot.debug')) throw new Error(`Unsupported storage key: ${key}`);
      if (!['tr-lang','tr-autobackup-day','tr-stats-scope'].includes(key)) {
        let parsed;
        try { parsed=JSON.parse(raw); } catch (_) { throw new Error(`Stored JSON is invalid: ${key}`); }
        if (key==='tr-wallet-v2' && (!parsed || !Number.isFinite(parsed.bal) || parsed.bal<0 ||
            (parsed.positions!=null && !Array.isArray(parsed.positions)) || (parsed.history!=null && !Array.isArray(parsed.history))))
          throw new Error('Stored wallet is invalid');
      }
      if (key === RECOVERY_KEY || key === SCHEMA_KEY) continue;
      if (isSensitive(key)) categories.sensitive++;
      else if (/wallet|backtest|replay/.test(key)) categories.trades++;
      else if (/journal|mentor/.test(key)) categories.journal++;
      else if (/drawings/.test(key)) categories.drawings++;
      else if (/settings|risk|sidebar/.test(key)) categories.settings++;
      else if (/workspace/.test(key)) categories.workspaces++;
      else categories.progress++;
      entries[key]=raw;
    }
    return {obj, entries, categories, hasSensitive:categories.sensitive > 0};
  }
  function restore(text, options={}) {
    const previewData=preview(text);
    const entries={};
    for (const [key,raw] of Object.entries(previewData.entries)) {
      if (isSensitive(key) && !options.includeSensitive) continue;
      if (options.categories && !options.categories.includes(categoryOf(key))) continue;
      entries[key]=raw;
    }
    const result=transaction(entries);
    if (result.ok) migrate();
    return Object.assign(result,{preview:previewData});
  }
  function categoryOf(key) {
    if (/wallet|backtest|replay/.test(key)) return 'trades';
    if (/journal|mentor/.test(key)) return 'journal';
    if (/drawings/.test(key)) return 'drawings';
    if (/settings|risk|sidebar/.test(key)) return 'settings';
    if (/workspace/.test(key)) return 'workspaces';
    return 'progress';
  }
  function clearDatasetsNote() { return 'Market datasets are managed separately from personal localStorage.'; }

  return {VERSION, migrate, available, transaction, usage, createBackup, preview, restore,
          checksum, isSensitive, userKeys, categoryOf, clearDatasetsNote};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = StorageManager;
