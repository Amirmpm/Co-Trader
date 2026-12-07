/* prop.js — چالش پراپ (شبیه‌سازی FTMO): دو فاز، قوانین قابل‌تنظیم، گواهی/ریپیل.
   بر روی حساب مجازی فعلی می‌نشیند؛ حالت چالش، بنرهای هم‌پوشان صیانت را می‌خواباند.
   هستهٔ قواعد خالص و تست‌پذیر است. */
'use strict';

const Prop = (() => {
  const KEY = 'tr-prop';
  const $ = id => document.getElementById(id);

  /* ---------- هستهٔ قواعد (خالص) ----------
     state: {phase:1|2, startBal, dayStart, passed, failedRule, days:Set, dayPnls:Map}
     ctx: {equity, accountSize, maxTotalDDPct, maxDailyLossPct, target1Pct, target2Pct} */
  function evalRules(state, ctx) {
    const out = {breach: null, targetHit: null, dailyBreach: false};
    const size = ctx.accountSize || 10000;
    const totalDDLimit = size * ctx.maxTotalDDPct / 100;
    const eqFloor = state.startBal - totalDDLimit;
    if (ctx.equity < eqFloor) out.breach = tfmt('propBreachDD', {l: fmtMoney(totalDDLimit, 0)});
    const dayFloor = state.dayStart - size * ctx.maxDailyLossPct / 100;
    if (ctx.equity < dayFloor) { out.dailyBreach = true; out.breach = t('propBreachDay'); }
    const target = state.phase === 1 ? ctx.target1Pct : ctx.target2Pct;
    if (ctx.equity >= state.startBal + size * target / 100)
      out.targetHit = target;
    return out;
  }

  function newChallenge(settings, startBal) {
    return {
      phase: 1, startBal, dayStart: startBal,
      days: [], dayPnls: {}, failedRule: null, passed: false,
      startedAt: Date.now(), endedAt: null,
      size: settings.accountSize,
      maxTotalDDPct: settings.maxTotalDDPct,
      maxDailyLossPct: settings.maxDailyLossPct,
      target1Pct: settings.target1Pct,
      target2Pct: settings.target2Pct,
      minDays: settings.minTradingDays,
      consistencyPct: settings.consistencyPct,
    };
  }

  /* ثبات: هیچ روزی نباید بیش از X٪ از کل سود باشد */
  function consistencyOk(dayPnls, consistencyPct) {
    const wins = Object.values(dayPnls).filter(v => v > 0);
    if (!wins.length) return true;
    const total = wins.reduce((s, v) => s + v, 0);
    if (total <= 0) return true;
    return Math.max(...wins) <= total * consistencyPct / 100;
  }

  /* ---------- وضعیت زنده ---------- */
  let cur = null;
  let dayStartBal = null;

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d) { cur = d.cur || null; history = d.history || []; }
    } catch (e) {}
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({cur, history})); } catch (e) {}
  }
  let history = [];

  function enabled() { return typeof Settings !== 'undefined' && !!Settings.get('prop.enabled'); }

  function start() {
    const startBal = (typeof Trade !== 'undefined') ? Trade.wallet.bal : 10000;
    cur = newChallenge({
      accountSize: +Settings.get('prop.accountSize') || 10000,
      maxTotalDDPct: +Settings.get('prop.maxTotalDDPct') || 10,
      maxDailyLossPct: +Settings.get('prop.maxDailyLossPct') || 5,
      target1Pct: +Settings.get('prop.target1Pct') || 8,
      target2Pct: +Settings.get('prop.target2Pct') || 5,
      minTradingDays: +Settings.get('prop.minTradingDays') || 5,
      consistencyPct: +Settings.get('prop.consistencyPct') || 30,
    }, startBal);
    dayStartBal = startBal;
    save();
    toast(t('propStarted'));
    renderChip();
  }

  function stop(saveHist) {
    if (cur && saveHist) {
      history.unshift(cur);
      if (history.length > 12) history.pop();
    }
    cur = null;
    save();
    renderChip();
  }

  function active() { return !!cur && enabled(); }

  /* ---------- هوک‌ها ---------- */
  function markDayStart() {
    if (!active()) return;
    dayStartBal = (typeof Trade !== 'undefined') ? Trade.wallet.bal : null;
    if (cur) cur.dayStart = dayStartBal;
    save();
  }

  function onTradeClosed(rec) {
    if (!active()) return;
    const price = null;
    const eq = (typeof Trade !== 'undefined') ? Trade.wallet.bal : cur.startBal;
    const dayKey = Journal.dayKey(rec.ts || Date.now());
    if (!cur.days.includes(dayKey)) cur.days.push(dayKey);
    cur.dayPnls[dayKey] = (cur.dayPnls[dayKey] || 0) + rec.pnl;

    const rules = evalRules(cur, {
      equity: eq,
      accountSize: cur.size,
      maxTotalDDPct: cur.maxTotalDDPct,
      maxDailyLossPct: cur.maxDailyLossPct,
      target1Pct: cur.target1Pct,
      target2Pct: cur.target2Pct,
    });
    if (rules.breach) {
      cur.failedRule = rules.breach;
      cur.endedAt = Date.now();
      const done = cur;          /* stop() مقدار cur را null می‌کند؛ نسخهٔ بسته‌شده را نگه دار */
      stop(true);
      showFail(done);
      return;
    }
    if (rules.targetHit && cur.phase === 1) {
      cur.phase = 2;
      cur.startBal = eq;    /* هدف فاز ۲ از بالانسِ جدید */
      save();
      toast(tfmt('propPhase2', {p: faNum(cur.target2Pct)}));
    } else if (rules.targetHit && cur.phase === 2) {
      /* بررسی حداقل روز + ثبات */
      if (cur.days.length >= cur.minDays && consistencyOk(cur.dayPnls, cur.consistencyPct)) {
        cur.passed = true;
        cur.endedAt = Date.now();
        const done = cur;        /* stop() مقدار cur را null می‌کند */
        stop(true);
        showPass(done);
      } else {
        save();
        toast(cur.days.length < cur.minDays
          ? tfmt('propWaitDays', {n: faNum(cur.minDays)})
          : t('propConsFail'));
      }
    } else {
      save();
    }
    renderChip();
  }

  function onGuess() { /* حدس‌ها در چالش حساب نمی‌شوند */ }

  /* ---------- چیپ نوار بالا ---------- */
  function renderChip() {
    const chip = $('propChip');
    if (!chip) return;
    if (!active()) { chip.style.display = 'none'; return; }
    chip.style.display = '';
    const eq = (typeof Trade !== 'undefined') ? Trade.wallet.bal : cur.startBal;
    const prog = Math.max(0, (eq - cur.startBal) / (cur.startBal * (cur.phase === 1 ? cur.target1Pct : cur.target2Pct) / 100));
    const dd = Math.max(0, (cur.startBal - eq) / (cur.startBal * cur.maxTotalDDPct / 100));
    chip.innerHTML = `<b>🏆 ${t('phase')} ${faNum(cur.phase)}</b> ` +
      `<span class="num">${faNum(Math.min(100, Math.round(prog * 100)))}${pctSign()}</span>` +
      `<span class="num sub">DD ${faNum(Math.round(dd * 100))}${pctSign()}</span>`;
  }

  /* ---------- کارت گواهی ---------- */
  function showPass(ch) {
    const m = $('modal'), box = $('modalBox');
    const pnl = Object.values(ch.dayPnls).reduce((s, v) => s + v, 0);
    box.innerHTML = `
      <h3>${t('certTitle')}</h3>
      <div class="cert">
        <p>${t('certSize')}: <b class="num">${fmtMoney(ch.size, 0)}$</b></p>
        <p>${t('certResult')}: <b class="up">${t('certPassedText')}</b></p>
        <p>${t('certPnl')}: <b class="num up">${fmtMoney(pnl, 0)}$</b> · ${t('tradingDays')}: <b class="num">${faNum(ch.days.length)}</b></p>
        <p class="hint">${faDateLong(Date.now())}</p>
      </div>
      <div class="mbtns">
        <button id="prPrint" class="ghost">${t('propPrint')}</button>
        <button id="prOk" class="bigbtn up">${t('ok')}</button>
      </div>`;
    m.hidden = false;
    $('prOk').onclick = () => { m.hidden = true; };
    $('prPrint').onclick = () => window.print();
  }

  function showFail(ch) {
    const m = $('modal'), box = $('modalBox');
    box.innerHTML = `
      <h3>${t('failTitle')}</h3>
      <p>${t('failRule')}: <b class="down">${ch.failedRule}</b></p>
      <p class="hint">${t('failHint')}</p>
      <div class="mbtns"><button id="prOk2" class="bigbtn down">${t('ok')}</button></div>`;
    m.hidden = false;
    $('prOk2').onclick = () => { m.hidden = true; };
  }

  /* ---------- UI مدیریت چالش ---------- */
  function panelHtml() {
    return `
      <h3>${t('propTitle')}</h3>
      <div id="propPanelBody"></div>`;
  }

  function renderPanel() {
    const body = $('propPanelBody');
    if (!body) return;
    if (!active()) {
      const last = history[0];
      body.innerHTML = `
        <p class="hint">${t('propHint')}</p>
        <button id="propStart" class="bigbtn gold">${t('propStart')}</button>
        ${last ? `<div class="critrow"><span>${t('propLast')}</span><b>${last.passed ? t('passed') : t('failedWord')}</b></div>` : ''}
        <div class="skcrit">${history.slice(0, 4).map(h => `
          <div class="critrow"><span>${t('phase')} ${faNum(h.phase)} · ${faDateLong(h.endedAt || h.startedAt)}</span>
          <b>${h.passed ? '✅' : '❌'}</b></div>`).join('')}</div>`;
      const b = $('propStart');
      if (b) b.addEventListener('click', start);
      return;
    }
    const eq = Trade.wallet.bal;
    const target = cur.phase === 1 ? cur.target1Pct : cur.target2Pct;
    const gainPct = (eq - cur.startBal) / cur.startBal * 100;
    const totalDD = (cur.startBal - eq) / cur.startBal * 100;
    body.innerHTML = `
      <div class="critrow"><span>${t('phase')}</span><b>${faNum(cur.phase)}</b></div>
      <div class="critrow"><span>${t('targetLbl')} (${faNum(target)}${pctSign()})</span><b class="num ${gainPct >= 0 ? 'up' : 'down'}">${fmtPct(gainPct)}</b></div>
      <div class="critrow"><span>${t('totalDD')} ${faNum(cur.maxTotalDDPct)}${pctSign()})</span><b class="num ${totalDD > cur.maxTotalDDPct * 0.8 ? 'down' : ''}">${fmtPct(totalDD)}</b></div>
      <div class="critrow"><span>${t('tradingDays')}</span><b class="num">${faNum(cur.days.length)} / ${faNum(cur.minDays)}</b></div>
      <button id="propAbandon" class="ghost danger-ghost">${t('propAbandon')}</button>`;
    $('propAbandon').onclick = () => {
      stop(false);
      toast(t('propCancelled'));
      renderPanel();
    };
  }

  function init() {
    load();
    const host = document.getElementById('propPanel');
    if (host) {
      host.innerHTML = panelHtml();
      renderPanel();
    }
    renderChip();
  }

  function _reset() { cur = null; history = []; save(); }

  return {init, start, stop, active, onTradeClosed, onGuess, markDayStart,
          evalRules, consistencyOk, renderPanel, renderChip,
          status: () => cur ? {passed: !!cur.passed, phase: cur.phase} : null,
          get state() { return cur; },
          _reset};
})();
