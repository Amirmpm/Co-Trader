/* settings-ui.js — supplement the existing settings page with local-first data tools. */
'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const say=key=>typeof I18n!=='undefined'?I18n.t(key):key;
  function renderUsage() {
    if (typeof StorageManager==='undefined') return;
    const local=StorageManager.usage();
    if ($('storageUsage')) $('storageUsage').textContent=
      `${(local.bytes/1024).toFixed(1)} KB ${say('storage.usage')} · ${local.keys} ${say('storage.keys')}${local.available?'':' (storage unavailable)'}.`;
    if (typeof OfflineStore!=='undefined') OfflineStore.storageInfo().then(info=>{
      if ($('storageUsage')) $('storageUsage').textContent+=` · ${info.datasets} ${say('storage.datasets')} · ${(info.usage/1048576).toFixed(1)} MB origin storage${info.quota?' / '+(info.quota/1048576).toFixed(0)+' MB quota':''}.`;
    }).catch(()=>{});
  }
  function init() {
    $('btnCacheData')?.addEventListener('click',async()=>{
      const button=$('btnCacheData');
      try {
        if (typeof App==='undefined' || !App.state?.pack) throw new Error(say('storage.loadFirst'));
        await OfflineStore.putDataset(App.state.pack.key,App.state.pack);
        toast(say('storage.cached')); button.textContent=say('storage.cachedShort');
      } catch(error) { toast(`${say('storage.cacheError')}: ${error.message}`,5000); }
      renderUsage();
    });
    $('btnClearDataCache')?.addEventListener('click',async()=>{
      if (!confirm(say('storage.clearConfirm'))) return;
      try {
        await OfflineStore.clearDatasets();
        for (const key of Object.keys(DataStore.cache || {})) delete DataStore.cache[key];
        toast(say('storage.cleared'));
        if ($('btnCacheData')) $('btnCacheData').textContent=say('cacheData');
      } catch(error) { toast(`${say('storage.clearError')}: ${error.message}`,5000); }
      renderUsage();
    });
    if ($('settingsPage')) new MutationObserver(renderUsage).observe($('settingsPage'),{attributes:true,attributeFilter:['hidden']});
    renderUsage();
  }
  if (typeof document!=='undefined') document.addEventListener('DOMContentLoaded',init);
})();
