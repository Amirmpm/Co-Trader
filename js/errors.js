/* errors.js — centralized, privacy-conscious error reporting. */
'use strict';

const Errors = (() => {
  const MAX_LOCAL_ERRORS=20;
  let initialized=false;
  function localLog(entry) {
    try {
      const list=JSON.parse(localStorage.getItem('cot.debug.errors') || '[]');
      list.push(entry);
      localStorage.setItem('cot.debug.errors',JSON.stringify(list.slice(-MAX_LOCAL_ERRORS)));
    } catch (_) {}
  }
  function report(error, context='app') {
    const entry={at:new Date().toISOString(), context, name:error?.name || 'Error', message:String(error?.message || error).slice(0,300)};
    localLog(entry);
    if (typeof console !== 'undefined') console.error(`[Co-Trader:${context}]`,error);
    return entry;
  }
  function guard(name,fn,fallback) {
    return function(...args) {
      try { return fn.apply(this,args); }
      catch (error) { report(error,name); return fallback; }
    };
  }
  async function guardAsync(name,fn,fallback) {
    try { return await fn(); }
    catch (error) { report(error,name); return fallback; }
  }
  function init() {
    if (initialized) return;
    initialized=true;
    window.addEventListener('error',event => {
      report(event.error || new Error(event.message),'window');
      if (typeof toast === 'function') toast('An unexpected error occurred. Your saved data has not been reset.',5000);
    });
    window.addEventListener('unhandledrejection',event => {
      report(event.reason || new Error('Unhandled rejection'),'promise');
    });
  }
  return {init, report, guard, guardAsync, get local() { try { return JSON.parse(localStorage.getItem('cot.debug.errors') || '[]'); } catch (_) { return []; } }};
})();
