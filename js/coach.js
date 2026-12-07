/* coach.js — مربی: مرور خودکار هر معاملهٔ بسته‌شده + برنامهٔ معاملاتی شخصی
   قاعدهٔ «no nagging»: مرور یک کارتِ جمع‌شونده است؛ برنامه فقط قانونِ نقض‌شده را نشان می‌دهد */
'use strict';

const Coach = (() => {
  const $ = id => document.getElementById(id);

  /* ---------- قواعد مرور (خالص و تست‌پذیر) ----------
     rec = رکورد history؛ ctx = {atrPct, planMinRR} اختیاری */
  /* مقایسهٔ دلیل: her دو زبان پذیرفته می‌شود (ذخیره‌ها همیشه فارسی‌اند اما
     ممکن است ریکوردی با لیبل انگلیسی بیاید) — کو پاس نمی‌شکند */
  function reviewRules(rec, ctx) {
    ctx = ctx || {};
    const out = [];
    const isSl = (typeof isSlReason !== 'undefined') ? isSlReason(rec.reason) : rec.reason === 'حد ضرر';
    const isManual = (typeof isManualReason !== 'undefined') ? isManualReason(rec.reason) : rec.reason === 'دستی';
    const tt = (typeof t !== 'undefined') ? t : k => k;
    const tf = (typeof tfmt !== 'undefined') ? tfmt : (k, m) => k;
    if (isSl && rec.r <= -1) {
      out.push({tone: 'neutral', text: tt('coach.slNatural')});
    }
    if (rec.pnl < 0 && !isSl) {
      out.push({tone: 'bad', text: tt('coach.noSlLoss')});
    }
    if (rec.r <= -1.5) {
      out.push({tone: 'bad', text: tt('coach.bigLoss')});
    }
    if (rec.pnl > 0 && isManual) {
      out.push({tone: 'neutral', text: tt('coach.manualWin')});
    }
    if (rec.rr && rec.r >= rec.rr * 0.95) {
      out.push({tone: 'good', text: tt('coach.tpFull')});
    }
    if (rec.rr && ctx.planMinRR && rec.rr < ctx.planMinRR) {
      out.push({tone: 'warn', text: tf('coach.rrLow', {r: rec.rr, m: ctx.planMinRR})});
    }
    if (ctx.atrPct && rec.entry) {
      const distPct = Math.abs(rec.entry - rec.exit) / rec.entry * 100;
      if (distPct > ctx.atrPct * 6) {
        out.push({tone: 'neutral', text: tt('coach.bigMove')});
      }
    }
    return out;
  }

  function verdict(rules) {
    const tt = (typeof t !== 'undefined') ? t : k => k;
    if (rules.some(r => r.tone === 'bad')) return {cls: 'down', fa: tt('coach.vBad')};
    if (rules.some(r => r.tone === 'good')) return {cls: 'up', fa: tt('coach.vGood')};
    return {cls: '', fa: tt('coach.vOk')};
  }

  /* ---------- مرور خودکار پس از بستن معامله ---------- */
  let lastReview = null;
  function reviewOnClose(rec) {
    let ctx = {};
    try {
      if (typeof AI !== 'undefined' && AI.buildContext && typeof App !== 'undefined') {
        const c = App.aiContext();
        if (c.pack && c.pack.key === rec.sym) ctx.atrPct = AI.buildContext(c.pack, c.rows, c.endIdx, c.tfFa).atrPct;
      }
    } catch (e) {}
    ctx.planMinRR = Settings.get('coach.plan.minRR');
    const rules = reviewRules(rec, ctx);
    lastReview = {rec, rules, verdict: verdict(rules), ts: Date.now()};
    renderCard(lastReview);
    return lastReview;
  }

  function renderCard(rv) {
    const box = $('coachCard');
    if (!box) return;
    const v = rv.verdict;
    box.hidden = false;
    box.innerHTML = `
      <div class="coachhead" data-cocotoggle>
        <b>${t('coach.reviewT')}</b>
        <span class="num ${v.cls}">${v.fa}</span>
        <button class="mini" data-coclose>✕</button>
      </div>
      <ul class="coachrules">${rv.rules.map(r =>
        `<li class="t-${r.tone}">${r.text}</li>`).join('') || `<li>${t('coach.noNotes')}</li>`}</ul>
      <div class="coachnote"><input type="text" id="coachNoteInp"
        placeholder="${t('coach.notePh')}" value="${Journal.noteOf(rv.rec.id).replace(/"/g, '&quot;')}"></div>`;
    const mirror = $('lastReviewBox');
    if (mirror) mirror.innerHTML =
      `<div class="reviewmini"><b class="num ${v.cls}">${v.fa}</b><ul class="coachrules">` +
      rv.rules.map(r => `<li class="t-${r.tone}">${r.text}</li>`).join('') + '</ul></div>';
    const closeBtn = box.querySelector('[data-coclose]');
    if (closeBtn) closeBtn.onclick = () => { box.hidden = true; };
    const noteInp = $('coachNoteInp');
    if (noteInp) noteInp.addEventListener('change', e => {
      const txt = e.target.value.trim();
      Journal.setNote(rv.rec.id, txt);
      if (txt && typeof Academy !== 'undefined') Academy.bump('note');
      toast(t('coach.noteSaved'));
    });
  }

  /* ---------- برنامهٔ معاملاتی ---------- */
  function planLines() {
    const p = {
      minRR: Settings.get('coach.plan.minRR'),
      maxRiskPct: Settings.get('coach.plan.maxRiskPct'),
      maxTrades: Settings.get('coach.plan.maxTradesDay'),
      whitelist: String(Settings.get('coach.plan.symbolWhitelist') || '').trim(),
      notes: String(Settings.get('coach.plan.notes') || '').trim(),
    };
    const lines = [];
    if (p.minRR) lines.push(tfmt('coach.sMinRR', {v: faNum(p.minRR)}));
    if (p.maxRiskPct) lines.push(tfmt('coach.sMaxRisk', {v: faNum(p.maxRiskPct)}));
    if (p.maxTrades) lines.push(tfmt('coach.sMaxTrades', {v: faNum(p.maxTrades)}));
    if (p.whitelist) lines.push(tfmt('coach.sAllow', {v: p.whitelist}));
    if (p.notes) lines.push(p.notes);
    return lines;
  }

  /* قوانینِ نقض‌شدهٔ الان — برای نوار در-چارت (فقط نقض‌ها نشان داده می‌شوند) */
  function planViolations() {
    const out = [];
    const price = App.currentPrice();
    const rr = (typeof Trade !== 'undefined') ? Trade.currentRR() : 0;
    const minRR = Settings.get('coach.plan.minRR');
    if (rr > 0 && minRR && rr < minRR)
      out.push(tfmt('coach.vRR', {r: faNum(rr), m: faNum(minRR)}));
    const riskPct = Trade.getSettings().riskPct;
    const maxRisk = Settings.get('coach.plan.maxRiskPct');
    if (riskPct > maxRisk)
      out.push(tfmt('coach.vRisk', {r: faNum(riskPct), m: faNum(maxRisk)}));
    const wl = String(Settings.get('coach.plan.symbolWhitelist') || '').trim();
    if (wl) {
      const allowed = wl.split(/[,،]/).map(s => s.trim()).filter(Boolean);
      const name = (typeof SYMBOLS !== 'undefined'
        ? (SYMBOLS.find(s => s.key === App.currentSym()) || {}).name : '') || App.currentSym();
      if (price && App.currentSym() && !allowed.includes(name) && !allowed.includes(App.currentSym()))
        out.push(tfmt('coach.vSym', {n: name}));
    }
    const maxT = Settings.get('coach.plan.maxTradesDay');
    if (maxT && typeof Journal !== 'undefined') {
      const today = Journal.byDay((typeof Trade !== 'undefined' ? Trade.wallet.history : []))
        .get(Journal.dayKey(Date.now()));
      if (today && today.n >= maxT)
        out.push(tfmt('coach.vCap', {m: faNum(maxT), n: faNum(today.n)}));
    }
    return out;
  }

  /* نوار گوشهٔ چارت: فقط وقتی قانونی نقض شود دیده می‌شود */
  const handler = {
    draw(api) {
      let viols;
      try { viols = planViolations(); } catch (e) { return; }
      const notes = String(Settings.get('coach.plan.notes') || '').trim();
      if (!viols.length && !notes) return;
      const ctx = api.ctx;
      const lines = viols.length ? viols : [notes];
      ctx.save();
      ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
      ctx.textAlign = 'right'; ctx.textBaseline = 'top';
      const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + 18;
      const h = lines.length * 16 + 10;
      const x = api.plot.r - 8, y = api.plot.t + 6;
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = viols.length ? 'rgba(66,32,18,.92)' : 'rgba(20,28,38,.85)';
      ctx.strokeStyle = viols.length ? '#f6465d' : 'rgba(255,255,255,.25)';
      ctx.beginPath(); ctx.roundRect(x - w, y, w, h, 6); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = viols.length ? '#ffb4a2' : 'rgba(235,240,255,.75)';
      lines.forEach((l, i) => ctx.fillText('📋 ' + l, x - 8, y + 6 + i * 16));
      ctx.restore();
    },
  };

  function planModal() {
    const m = $('modal'), box = $('modalBox');
    const num = (id, label, key, step) =>
      `<label class="mrow">${label}<input id="${id}" type="number" step="${step}"
        value="${Settings.get(key)}"></label>`;
    box.innerHTML = `
      <h3>${t('coach.planTitle')}</h3>
      <p class="hint">${t('coach.planHint2')}</p>
      ${num('plMinRR', t('coach.minRR'), 'coach.plan.minRR', 0.1)}
      ${num('plMaxRisk', t('coach.maxRisk'), 'coach.plan.maxRiskPct', 0.1)}
      ${num('plMaxTrades', t('coach.maxTrades'), 'coach.plan.maxTradesDay', 1)}
      <label class="mrow">${t('coach.allowSym')}
        <input id="plWhitelist" type="text" value="${Settings.get('coach.plan.symbolWhitelist')}"></label>
      <label class="mrow">${t('coach.planNote')}
        <input id="plNotes" type="text" value="${String(Settings.get('coach.plan.notes')).replace(/"/g, '&quot;')}"></label>
      <div class="mbtns">
        <button id="plSave" class="bigbtn up">${t('coach.save')}</button>
        <button id="plCancel" class="ghost">${t('close')}</button>
      </div>`;
    m.hidden = false;
    $('plSave').onclick = () => {
      Settings.set('coach.plan.minRR', +$('plMinRR').value || 0);
      Settings.set('coach.plan.maxRiskPct', +$('plMaxRisk').value || 0);
      Settings.set('coach.plan.maxTradesDay', Math.max(1, +$('plMaxTrades').value || 1));
      Settings.set('coach.plan.symbolWhitelist', $('plWhitelist').value.trim());
      Settings.set('coach.plan.notes', $('plNotes').value.trim());
      m.hidden = true;
      toast(t('coach.planSaved'));
    };
    $('plCancel').onclick = () => { m.hidden = true; };
  }

  function init() {
    const btn = $('btnPlan');
    if (btn) btn.addEventListener('click', planModal);
  }

  return {
    init, reviewOnClose, reviewRules, verdict, planLines, planViolations,
    handler, planModal,
    get lastReview() { return lastReview; },
  };
})();
