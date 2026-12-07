/* drills.js — دریل‌های تمرینی: حدس کندل‌به‌کندل، الگوشناسی، علامت‌گذاری سطح
   هر دریل در مودال با مینی-چارت اجرا می‌شود؛ با چارت اصلی کاری ندارد */
'use strict';

const Drills = (() => {
  const KEY = 'tr-drills-stats';
  let stats = {call: {n: 0, ok: 0, best: 0}, pattern: {n: 0, ok: 0}, level: {n: 0, ok: 0}};
  let game = null;   /* وضعیت دریل جاری */

  function load() {
    try { stats = Object.assign(stats, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(stats)); } catch (e) {} }

  const $ = id => document.getElementById(id);
  function openModal(html) {
    const m = $('modal'), box = $('modalBox');
    box.innerHTML = html;
    m.hidden = false;
    m.onclick = e => { if (e.target === m) { game = null; m.hidden = true; } };
    return box;
  }

  /* ---------- مینی-چارت: کندل‌ها + برچسب‌ها ---------- */
  function drawMini(cv, candles, opts) {
    opts = opts || {};
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height, padL = 8, padR = 46, padT = 10, padB = 18;
    ctx.clearRect(0, 0, W, H);
    const view = candles.slice(-opts.maxBars || candles.length ? -(opts.maxBars || candles.length) : 0);
    const bars = view.length ? view : candles;
    let hi = -Infinity, lo = Infinity;
    for (const c of bars) { hi = Math.max(hi, c[2]); lo = Math.min(lo, c[3]); }
    const pad = (hi - lo) * 0.06 || 1; hi += pad; lo -= pad;
    const y = p => padT + (hi - p) / (hi - lo) * (H - padT - padB);
    const bw = Math.max(2.5, Math.min(9, (W - padL - padR) / bars.length - 1.5));
    const step = (W - padL - padR) / bars.length;
    ctx.font = '10px Vazirmatn, Tahoma, sans-serif';
    bars.forEach((c, i) => {
      const x = padL + i * step + step / 2;
      const up = c[4] >= c[1];
      ctx.strokeStyle = ctx.fillStyle = up ? '#2ebd85' : '#f6465d';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y(c[2])); ctx.lineTo(x, y(c[3])); ctx.stroke();
      const t = Math.min(y(c[1]), y(c[4])), b = Math.max(y(c[1]), y(c[4]));
      ctx.fillRect(x - bw / 2, t, bw, Math.max(1, b - t));
    });
    if (opts.line != null) {
      ctx.strokeStyle = opts.lineColor || '#4d8ef7';
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(padL, y(opts.line)); ctx.lineTo(W - padR, y(opts.line)); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (opts.dot) {
      ctx.fillStyle = '#f6c343';
      ctx.beginPath(); ctx.arc(padL + opts.dot.i * step + step / 2, y(opts.dot.p), 3.5, 0, 7); ctx.fill();
    }
    ctx.fillStyle = 'rgba(200,210,230,.8)'; ctx.textAlign = 'left';
    ctx.fillText(fmtPrice(hi - pad, 2), W - padR + 4, padT + 8);
    ctx.fillText(fmtPrice(lo + pad, 2), W - padR + 4, H - padB);
  }

  /* ---------- دیتای رندوم ---------- */
  async function randomWindow(nBars) {
    const man = DataStore.manifest;
    const pool = man.symbols.filter(s =>
      (typeof Settings === 'undefined') ? true : Settings.symbolEnabled(s.short));
    if (!pool.length) { toast(t('dr.noSym')); return null; }
    const info = pool[Math.floor(Math.random() * pool.length)];
    const pack = await DataStore.load(info.short);
    const tf = Math.random() < 0.6 ? '5m' : (Math.random() < 0.5 ? '15m' : '1h');
    const rows = await Agg.get(pack, tf);
    const start = 220 + Math.floor(Math.random() * Math.max(1, rows.length - nBars - 300));
    return rows.slice(start, start + nBars);
  }
  function atrOf(rows, i, n = 14) {
    let a = 0; const c = Math.min(n, i);
    for (let k = i - c + 1; k <= i; k++) a += rows[k][2] - rows[k][3];
    return a / c;
  }

  /* ---------- دریل ۱: حدس کندل بعدی ---------- */
  async function startCall() {
    const rows = await randomWindow(70);
    if (!rows || !rows.length) return;   /* همهٔ نمادها غیرفعال‌اند */
    let i = 40, ok = 0, asked = 0, streak = 0;
    game = {kind: 'call'};
    const box = openModal(`
      <h3>${t('dr.callT')}</h3>
      <p class="hint">${t('dr.callHint')}</p>
      <canvas id="dCall" width="560" height="230" style="width:100%"></canvas>
      <p id="dCallMsg" class="hint"></p>
      <div class="mbtns">
        <button id="dUp" class="bigbtn up">${t('dr.upBtn')}</button>
        <button id="dDn" class="bigbtn down">${t('dr.dnBtn')}</button>
        <button id="dCallX" class="ghost">${t('dr.end')}</button>
      </div>`);
    const cv = box.querySelector('#dCall'), msg = box.querySelector('#dCallMsg');
    const render = () => drawMini(cv, rows.slice(0, i + 1), {maxBars: 60});
    const done = () => {
      const acc = asked ? Math.round(ok / asked * 100) : 0;
      if (asked) { stats.call.n += asked; stats.call.ok += ok; stats.call.best = Math.max(stats.call.best, streak); save(); }
      msg.innerHTML = `${t('dr.result')} <b>${faNum(ok)}/${faNum(asked)}</b> (${faNum(acc)}${pctSign()}) · ${t('dr.bestRow')} ${faNum(stats.call.best)}`;
      box.querySelector('#dUp').hidden = box.querySelector('#dDn').hidden = true;
    };
    const guess = dirUp => {
      if (asked >= 10 || i >= rows.length - 1) return;
      const realUp = rows[i + 1][4] >= rows[i][4];
      asked++;
      if ((dirUp && realUp) || (!dirUp && !realUp)) { ok++; streak++; }
      else streak = 0;
      msg.textContent = (realUp === dirUp ? t('dr.right') : t('dr.wrong')) + ` — ${t('dr.rowW')} ${faNum(streak)}`;
      i++;
      render();
      if (asked >= 10 || i >= rows.length - 1) done();
    };
    box.querySelector('#dUp').onclick = () => guess(true);
    box.querySelector('#dDn').onclick = () => guess(false);
    box.querySelector('#dCallX').onclick = () => { $('modal').hidden = true; game = null; };
    render();
  }

  /* ---------- دریل ۲: الگوشناسی (نمونه‌های مصنوعی) ---------- */
  /* patName: نمایش فارسی در fa، انگلیسی در en (fa ثابت می‌ماند) */
  const patName = p => (typeof I18n !== 'undefined' && I18n.lang === 'en')
    ? t('drp.' + p.id) : p.fa;
  const PATTERNS = [
    {id: 'bullpin', fa: 'پین‌بار صعودی', make: s => { const o = 100 + s.n() * 2, c = o - 0.4 + s.n();
      return [[0, o, o + 1, c - 5 - s.n() * 3, c], [1, c, c + 0.6, o - 0.2, o]]; }},
    {id: 'bearpin', fa: 'پین‌بار نزولی', make: s => { const o = 100 + s.n() * 2, c = o + 0.4 + s.n();
      return [[0, o, c + 5 + s.n() * 3, o - 1, c], [1, c, o + 0.2, c - 0.6, o]]; }},
    {id: 'engulf', fa: 'انگلفینگ صعودی', make: s => {
      return [[0, 101.5, 102, 100.2, 100.6], [1, 100.3, 102.4, 100, 102.2]]; }},
    {id: 'inside', fa: 'اینساید بار', make: s => {
      return [[0, 100, 103, 98.5, 102.5], [1, 102, 102.6, 100.8, 101.2]]; }},
    {id: 'doji', fa: 'دوجی', make: s => { const o = 100 + s.n();
      return [[0, o, o + 3 + s.n(), o - 3 - s.n(), o + 0.1]]; }},
    {id: 'three', fa: 'سه کندل صعودی', make: s => {
      return [[0, 100, 101, 99.7, 100.8], [1, 100.9, 102, 100.5, 101.8], [2, 101.9, 103.2, 101.6, 103]]; }},
  ];
  function synthContext() {
    /* پیش‌زمینهٔ رندوم: ۸ کندل نرمال قبل از الگو */
    const r = () => 98 + Math.random() * 6;
    const pre = [];
    let base = 100;
    for (let i = 0; i < 8; i++) {
      const o = base, c = o + (Math.random() - 0.5) * 2;
      pre.push([0, o, Math.max(o, c) + Math.random(), Math.min(o, c) - Math.random(), c]);
      base = c;
    }
    return pre;
  }
  function startPattern() {
    const TOTAL = 8;
    let q = 0, ok = 0;
    game = {kind: 'pattern'};
    const box = openModal(`
      <h3>${t('dr.patT')}</h3>
      <p class="hint">${tfmt('dr.patHint', {n: faNum(TOTAL)})}</p>
      <canvas id="dPat" width="560" height="200" style="width:100%"></canvas>
      <div id="dPatBtns" class="mbtns wrap"></div>
      <p id="dPatMsg" class="hint"></p>
      <div class="mbtns"><button id="dPatX" class="ghost">${t('dr.end')}</button></div>`);
    const cv = box.querySelector('#dPat'), msg = box.querySelector('#dPatMsg');
    const btns = box.querySelector('#dPatBtns');
    let curPat = null, candles = [];
    const next = () => {
      if (q >= TOTAL) {
        stats.pattern.n += TOTAL; stats.pattern.ok += ok; save();
        msg.innerHTML = `${t('dr.result')} <b>${faNum(ok)}/${faNum(TOTAL)}</b>`;
        btns.innerHTML = '';
        return;
      }
      curPat = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
      candles = synthContext().concat(curPat.make({n: () => Math.random() * 0.6}));
      drawMini(cv, candles, {maxBars: 11});
      msg.textContent = tfmt('dr.patQ', {a: faNum(q + 1), b: faNum(TOTAL)});
      btns.innerHTML = PATTERNS.map(p =>
        `<button class="ghost" data-pat="${p.id}">${patName(p)}</button>`).join('');
      btns.querySelectorAll('[data-pat]').forEach(b => b.onclick = () => answer(b.dataset.pat));
    };
    const answer = id => {
      const right = id === curPat.id;
      if (right) ok++;
      stats.pattern.n++; if (right) stats.pattern.ok++;
      msg.textContent = (right ? t('dr.right') + ' — ' : t('dr.wrong') + ' — ') + patName(curPat);
      save(); q++;
      setTimeout(next, 650);
    };
    box.querySelector('#dPatX').onclick = () => { $('modal').hidden = true; game = null; };
    next();
  }

  /* ---------- دریل ۳: علامت‌گذاری حمایت/مقاومت ---------- */
  async function startLevel() {
    const TOTAL = 5;
    const rows = await randomWindow(90);
    if (!rows || !rows.length) return;   /* همهٔ نمادها غیرفعال‌اند */
    let q = 0, okR = 0, okS = 0;
    game = {kind: 'level'};
    const box = openModal(`
      <h3>${t('dr.levT')}</h3>
      <p class="hint">${tfmt('dr.levHint', {n: faNum(TOTAL)})}</p>
      <canvas id="dLev" width="560" height="240" style="width:100%;cursor:crosshair"></canvas>
      <p id="dLevMsg" class="hint"></p>
      <div class="mbtns"><button id="dLevX" class="ghost">${t('dr.end')}</button></div>`);
    const cv = box.querySelector('#dLev'), msg = box.querySelector('#dLevMsg');
    const win = rows.slice(0, 60);
    const nextQ = () => {
      if (q >= TOTAL) {
        stats.level.n += TOTAL * 2; stats.level.ok += okR + okS; save();
        msg.innerHTML = `${t('dr.result')} ${tfmt('dr.resistLbl', {a: faNum(okR), b: faNum(TOTAL)})} · ${tfmt('dr.supLbl', {a: faNum(okS), b: faNum(TOTAL)})}`;
        cv.onclick = null;
        return;
      }
      const base = 40 + q * 4;
      const seg = win.slice(base, base + 50);
      const hiIdx = seg.reduce((b, c, i) => c[2] > seg[b][2] ? i : b, 0);
      const loIdx = seg.reduce((b, c, i) => c[3] < seg[b][3] ? i : b, 0);
      const tol = atrOf(seg, seg.length - 1) * 0.45;
      let phase = 'R';
      const draw = mark => drawMini(cv, seg, {maxBars: 50, dot: mark,
        line: phase === 'R' ? null : null});
      const onclick = e => {
        const rect = cv.getBoundingClientRect();
        const yy = (e.clientY - rect.top) * (cv.height / rect.height);
        /* معکوس‌سازی مقیاس y همان drawMini */
        let hi = -Infinity, lo = Infinity;
        for (const c of seg) { hi = Math.max(hi, c[2]); lo = Math.min(lo, c[3]); }
        const pad = (hi - lo) * 0.06 || 1; hi += pad; lo -= pad;
        const padT = 10, padB = 18, H = cv.height;
        const price = hi - (yy - padT) / (H - padT - padB) * (hi - lo);
        const target = phase === 'R' ? seg[hiIdx][2] : seg[loIdx][3];
        const good = Math.abs(price - target) <= tol;
        if (phase === 'R') { if (good) okR++; msg.textContent = (good ? t('dr.resistOk') : t('dr.resistFar') + ' ' + fmtPrice(target, 2)); phase = 'S'; draw({i: hiIdx, p: target}); }
        else { if (good) okS++; msg.textContent += (good ? ' · ' + t('dr.supOk') : ' · ' + t('dr.supFar') + ' ' + fmtPrice(target, 2)); q++; setTimeout(nextQ, 900); }
      };
      draw();
      cv.onclick = onclick;
      msg.textContent = tfmt('dr.qResist', {n: faNum(q + 1)});
    };
    box.querySelector('#dLevX').onclick = () => { $('modal').hidden = true; game = null; };
    nextQ();
  }

  /* ---------- آمار ---------- */
  function statsHtml() {
    const c = stats.call, p = stats.pattern, l = stats.level;
    const pct = (a, b) => b ? faNum(Math.round(a / b * 100)) + pctSign() : '—';
    return `${t('dr.callT')}: ${faNum(c.ok)}/${faNum(c.n)} (${pct(c.ok, c.n)}) · ${t('dr.bestRow')} ${faNum(c.best)}
${t('drl.pattern')}: ${faNum(p.ok)}/${faNum(p.n)} (${pct(p.ok, p.n)}) · ${t('drl.level')}: ${faNum(l.ok)}/${faNum(l.n)} (${pct(l.ok, l.n)})`;
  }

  function init() {
    load();
    const b1 = $('btnDrillCall'), b2 = $('btnDrillPattern'), b3 = $('btnDrillLevel');
    if (b1) b1.addEventListener('click', startCall);
    if (b2) b2.addEventListener('click', startPattern);
    if (b3) b3.addEventListener('click', startLevel);
    const out = $('drillStats');
    if (out) out.textContent = statsHtml();
    const gr = $('btnGradeLevels');
    if (gr) gr.addEventListener('click', () => Mentor.gradeLevels());
  }

  return {init, startCall, startPattern, startLevel, statsHtml, _stats: () => stats};
})();
