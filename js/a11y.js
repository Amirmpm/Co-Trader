/* a11y.js — shared dialog focus management and keyboard containment. */
'use strict';

(() => {
  const DIALOGS=['#modal','.popoverlay','#commandPalette','#settingsPage','#btReport'];
  const previous=new WeakMap();
  let lastTop=null;
  const focusable=root => [...root.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.hidden && el.getClientRects().length);
  const openDialogs=() => DIALOGS.map(selector => document.querySelector(selector)).filter(el => el && !el.hidden)
    .sort((a,b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

  function sync() {
    const dialogs=openDialogs();
    const top=dialogs[dialogs.length-1];
    if (lastTop && lastTop !== top) {
      const target=previous.get(lastTop);
      previous.delete(lastTop);
      if (target && target.isConnected && !target.closest('[hidden]')) target.focus();
    }
    lastTop=top;
    for (const selector of ['#topbar','#layout','#replaybar']) {
      const el=document.querySelector(selector);
      if (el) el.inert=!!top;
    }
    if (!top) return;
    top.setAttribute('role','dialog'); top.setAttribute('aria-modal','true');
    const heading=top.querySelector('h1,h2,h3');
    if (heading) {
      if (!heading.id) heading.id=`dialog-title-${DIALOGS.indexOf('#'+top.id)>=0?top.id:'dynamic'}`;
      top.setAttribute('aria-labelledby',heading.id);
    }
    if (!previous.has(top)) {
      previous.set(top,document.activeElement);
      requestAnimationFrame(() => (focusable(top)[0] || top).focus());
    }
  }
  document.addEventListener('keydown',event => {
    if (event.key !== 'Tab') return;
    const dialogs=openDialogs();
    const top=dialogs[dialogs.length-1];
    if (!top) return;
    const items=focusable(top);
    if (!items.length) { event.preventDefault(); return; }
    const first=items[0], last=items[items.length-1];
    if (event.shiftKey && (document.activeElement === first || !top.contains(document.activeElement))) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !top.contains(document.activeElement))) {
      event.preventDefault(); first.focus();
    }
  },true);

  const observer=new MutationObserver(sync);
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
  document.addEventListener('DOMContentLoaded',sync);
})();
