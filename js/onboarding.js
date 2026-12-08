/* onboarding.js — one-time, dismissible, bilingual local product tour. */
'use strict';
(() => {
  const KEY='cot.onboarding.v1';
  function open() {
    const modal=document.getElementById('modal'), box=document.getElementById('modalBox');
    if (!modal || !box) return;
    const en=typeof I18n!=='undefined' && I18n.lang==='en';
    const copy=en ? {
      title:'Welcome to Co-Trader',
      steps:[
        ['1 · Replay real history','Use the transport controls to step through BTC/USDT candles. Space plays or pauses; the drawing toolbar supports trendlines, levels and position sizing.'],
        ['2 · Practice a defined risk','Choose Trading Focus, set a stop and risk percentage, then place a simulated trade. Spread, slippage, commission and funding are included in results.'],
        ['3 · Review and learn','Journal, Skills, Academy, Analysis and Coach are available in the section tabs. Your trades and notes stay in this browser; export a backup from Settings.'],
      ],
      note:'Educational simulation only — not financial advice or a live brokerage.',start:'Start practicing',later:'Dismiss',
    } : {
      title:'به کوتریدر خوش آمدید',
      steps:[
        ['۱ · بازپخش تاریخ واقعی','با کنترل‌های پخش، کندل‌های بیت‌کوین را گام‌به‌گام مرور کنید. کلید فاصله پخش را آغاز/متوقف می‌کند و نوار ابزار از خط روند، سطح و اندازه‌گیری پوزیشن پشتیبانی می‌کند.'],
        ['۲ · تمرین ریسک مشخص','فضای معاملاتی را انتخاب کنید، حد ضرر و درصد ریسک را تعیین کنید و معاملهٔ شبیه‌سازی‌شده ثبت کنید. اسپرد، لغزش، کارمزد و هزینهٔ نگهداری در نتیجه لحاظ می‌شوند.'],
        ['۳ · مرور و یادگیری','دفترچه، مهارت‌ها، آکادمی، تحلیل و مربی در تب‌های بخشی در دسترس‌اند. معاملات و یادداشت‌ها در همین مرورگر می‌مانند؛ از تنظیمات فایل پشتیبان بگیرید.'],
      ],
      note:'فقط شبیه‌سازی آموزشی؛ توصیهٔ مالی یا خدمات کارگزاری واقعی نیست.',start:'شروع تمرین',later:'بعداً',
    };
    box.innerHTML=`<h3>${copy.title}</h3>
      <div class="onboarding-steps">
        ${copy.steps.map(([title,text])=>`<section><b>${title}</b><p>${text}</p></section>`).join('')}
      </div>
      <p class="hint">${copy.note}</p>
      <div class="mbtns"><button id="tourStart" class="bigbtn up">${copy.start}</button><button id="tourLater" class="ghost">${copy.later}</button></div>`;
    modal.hidden=false;
    const close=()=>{
      modal.hidden=true;
      document.removeEventListener('keydown',onKey);
      try { localStorage.setItem(KEY,'seen'); } catch (_) {}
    };
    const onKey=event=>{ if(event.key==='Escape'){ event.preventDefault(); close(); } };
    document.getElementById('tourStart').onclick=close;
    document.getElementById('tourLater').onclick=close;
    document.addEventListener('keydown',onKey);
    requestAnimationFrame(()=>document.getElementById('tourStart')?.focus());
  }
  function init() {
    try {
      if (!localStorage.getItem(KEY) && !new URLSearchParams(location.search).has('tour')) open();
    } catch (_) {}
  }
  window.CoTraderOnboarding={open};
  // Deferred scripts run after HTML parsing but before DOMContentLoaded. Open
  // now so first-run help is painted with the shell, not after data processing.
  if (typeof document!=='undefined') {
    if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true});
    else init();
  }
})();
