/* pwa.js — install/update UX. The service worker owns all offline caching. */
'use strict';
(() => {
  let deferred=null, reloading=false, updatePending=false, registration=null;
  const $=id=>document.getElementById(id);
  const say=key=>typeof I18n!=='undefined'?I18n.t(key):key;
  async function install() {
    if (!deferred) { toast(say('pwa.installMenu'),5000); return; }
    deferred.prompt();
    await deferred.userChoice;
    deferred=null; syncInstall();
  }
  async function persist() {
    if (typeof OfflineStore!=='undefined') await OfflineStore.persist().catch(()=>false);
  }
  function syncInstall() {
    const button=$('btnInstall'); if (!button) return;
    const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
    button.hidden=standalone||deferred===null;
  }
  function init() {
    if (!('serviceWorker' in navigator)) return;
    $('btnInstall')?.addEventListener('click',install);
    $('btnInstallApp')?.addEventListener('click',install);
    window.addEventListener('beforeinstallprompt',event=>{ event.preventDefault(); deferred=event; syncInstall(); });
    window.addEventListener('appinstalled',()=>{ deferred=null; if ($('btnInstall')) $('btnInstall').hidden=true; persist(); toast(say('pwa.installed')); });
    const update=()=>{ updatePending=true; $('updateBanner').hidden=false; };
    navigator.serviceWorker.addEventListener('message',event=>{
      if (event.data?.type==='UPDATE_READY') update();
    });
    $('btnUpdateApp')?.addEventListener('click',()=>{
      const worker=registration?.waiting || navigator.serviceWorker.controller;
      if (!worker) { location.reload(); return; }
      worker.postMessage({type:'SKIP_WAITING'});
    });
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if (reloading) return;
      if (!updatePending) return; // first activation must not cause a reload loop
      reloading=true; location.reload();
    });
    navigator.serviceWorker.register('/service-worker.js',{scope:'/'}).then(reg=>{
      registration=reg;
      if (registration.waiting) update();
      registration.addEventListener('updatefound',()=>{
        const installing=registration.installing;
        installing?.addEventListener('statechange',()=>{
          if (installing.state==='installed' && navigator.serviceWorker.controller) update();
        });
      });
    }).catch(error=>console.warn('Offline shell unavailable:',error));
    const updateNetwork=()=>{ if (navigator.onLine) navigator.serviceWorker.getRegistration().then(reg=>reg?.update().catch(()=>{})); };
    window.addEventListener('online',()=>{ updateNetwork(); $('offlineChip').hidden=true; });
    window.addEventListener('offline',()=>{ const chip=$('offlineChip'); chip.hidden=false; chip.textContent=say('pwa.offline'); });
    if (!navigator.onLine) { const chip=$('offlineChip'); chip.hidden=false; chip.textContent=say('pwa.offline'); }
    syncInstall();
  }
  if (typeof document!=='undefined') document.addEventListener('DOMContentLoaded',init);
})();
