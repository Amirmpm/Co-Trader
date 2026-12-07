/* tools.js — ابزارهای رسم روی چارت (trend/ray/hline/rect/ruler + ورود از چارت) */
'use strict';

const Tools = (() => {
  // هر شیء رسم: {id, kind, p1:{t,price}, p2, sym, tf, dir}
  // t = زمان (ms) تا رسم با تغییر زوم/پن ثابت بماند؛ price قیمت.
  let drawings = [];       // فقط رسم‌های دستی کاربر
  let current = null;      // شیء در حال کشیدن
  let activeTool = 'cursor';
  let hoverHandle = null;  // {obj, idx:1|2}
  let hoverObj = null;
  let symTf = {sym: '', tf: ''};
  let storeKey = 'tr-drawings';

  /* ---------- حالت «ورود با کلیک» (همیشه روشن) ----------
     کلیک روی چارت (با ابزار نشانگر) = حد ضرر همان‌جا + ورود فوری در همان لحظه؛ جهت از
     سمتِ حد ضرر می‌آید: حد ضرر بالای قیمت → شورت، پایین قیمت → لانگ. (مثل حالت حدس)
      فقط با ابزارِ نشانگر فعال است؛ ابزارهای رسم و درگِ چارت دست‌نخورده‌اند. */
  let oneClick = true;
  let ocHover = null;      // آخرین نقطهٔ هاور → خط پیش‌نمایش SL
  let ocDown = null;       // نقطهٔ down → تفکیک «کلیک» از «درگِ پن چارت»

  const HANDLE_R = 6;

  function save() {
    try {
      const d = JSON.stringify(drawings);
      // رسم‌ها به sym/tf وابسته‌اند؛ همه را در یک کلید نگه می‌داریم
      localStorage.setItem(storeKey, d);
    } catch (e) {}
  }
  function load() {
    try { drawings = JSON.parse(localStorage.getItem(storeKey) || '[]'); }
    catch (e) { drawings = []; }
  }

  function forCurrent() {
    return drawings.filter(d => d.sym === symTf.sym && d.tf === symTf.tf);
  }

  /* تبدیل مختصات دیتا ↔ صفحه — t = زمان واقعی کندل، با جست‌وجوی باینری به ایندکس تبدیل می‌شود */
  function toData(api, x, y) {
    const idx = Math.max(0, Math.round(api.indexAtX(x)));
    const rows = api.rows();
    const ts = rows.length ? rows[Math.min(idx, rows.length - 1)][0] : 0;
    return {t: ts, price: api.priceAtY(y)};
  }
  function tToIdx(api, t) {
    return Agg.findIndex(api.rows(), t);
  }

  /* ---------- رسم اشیاء ---------- */
  function drawObj(api, d, state) {
    const ctx = api.ctx;
    const x1 = api.xOfIndex(Math.max(0, tToIdx(api, d.p1.t)));
    const y1 = api.yOfPrice(d.p1.price);
    let x2 = null, y2 = null;
    if (d.p2) {
      x2 = api.xOfIndex(Math.max(0, tToIdx(api, d.p2.t)));
      y2 = api.yOfPrice(d.p2.price);
    }
    const active = state.active;
    const hover = state.hover;
    const col = d.dir === 'long' ? '#2ebd85' : d.dir === 'short' ? '#f6465d' : '#7aa2f7';
    ctx.lineWidth = hover ? 2.4 : 1.6;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;

    switch (d.kind) {
      case 'trend':
        if (x2 == null) break;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        drawHandle(ctx, x1, y1); drawHandle(ctx, x2, y2);
        break;
      case 'ray': {
        if (x2 == null) break;
        // از p1 تا p2 و ادامه تا لبهٔ راست چارت
        const dx = x2 - x1, dy = y2 - y1;
        let ex = x2, ey = y2;
        if (Math.abs(dx) > 0.001) {
          const slope = dy / dx;
          const xr = api.plot.r;
          ex = xr; ey = y2 + slope * (xr - x2);
          if (ey < api.plot.t) { ey = api.plot.t; ex = x2 + (ey - y2) / slope; }
          if (ey > api.plot.b) { ey = api.plot.b; ex = x2 + (ey - y2) / slope; }
        }
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(ex, ey); ctx.stroke();
        // نقطه‌چین ادامه
        ctx.save(); ctx.setLineDash([2, 4]);
        ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.restore();
        drawHandle(ctx, x1, y1); drawHandle(ctx, x2, y2);
        break;
      }
      case 'hline':
        ctx.beginPath(); ctx.moveTo(api.plot.l, y1); ctx.lineTo(api.plot.r, y1); ctx.stroke();
        ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
        ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(fmtPrice(d.p1.price, Chart.state.prec), api.plot.l + 4, y1 - 3);
        drawHandle(ctx, (x1 + (x2 ?? x1)) / 2 || (api.plot.l + api.plot.r) / 2, y1);
        break;
      case 'rect': {
        if (x2 == null) break;
        const x = Math.min(x1, x2), y = Math.min(y1, y2);
        const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
        ctx.globalAlpha = 0.12;
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
        ctx.strokeRect(x, y, w, h);
        break;
      }
      case 'ruler': {
        if (x2 == null) break;
        const up = d.p2.price >= d.p1.price;
        const c = up ? '#2ebd85' : '#f6465d';
        ctx.strokeStyle = c; ctx.fillStyle = c;
        ctx.globalAlpha = 0.1;
        const y = Math.min(y1, y2);
        ctx.fillRect(Math.min(x1, x2), y, Math.abs(x2 - x1), Math.abs(y2 - y1));
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y2); ctx.lineTo(x1, y2);
        ctx.closePath(); ctx.stroke();
        const dpr = d.p2.price - d.p1.price;
        const pct = d.p1.price ? (dpr / d.p1.price * 100) : 0;
        const label = `${dpr >= 0 ? '+' : '−'}${faNum(Math.abs(dpr).toPrecision(6))} (${fmtPct(pct)})`;
        const ts = d.p2.t - d.p1.t;
        const dur = ts >= 864e5 ? `${faNum(Math.round(ts / 864e5))} ${t('dur.day')}`
                  : ts >= 36e5 ? `${faNum(Math.round(ts / 36e5))} ${t('dur.hour')}`
                  : `${faNum(Math.round(ts / 6e4))} ${t('dur.min')}`;
        // برچسب وسط
        ctx.font = FONTB;
        const tw = ctx.measureText(label + '  ' + dur).width + 14;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        ctx.fillStyle = 'rgba(20,26,36,.92)';
        roundRectFill(ctx, mx - tw / 2, my - 24, tw, 20, 4);
        ctx.fillStyle = c;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label + '  ' + dur, mx, my - 14);
        break;
      }
      case 'pos':
        break;   /* پوزیشن‌ها را Trade.handler رسم می‌کند — در tools رسم نمی‌شوند */
    }
  }

  function drawHandle(ctx, x, y) {
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#5b8def';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, HANDLE_R / 2 + 1, 0, 7); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  const FONTB = 'bold 11px Vazirmatn, Tahoma, sans-serif';
  function roundRectFill(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath(); ctx.fill();
  }

  /* ---------- برخورد ---------- */
  function dist(x1, y1, x2, y2) { return Math.hypot(x2 - x1, y2 - y1); }

  function hitTest(api, x, y) {
    // برمی‌گرداند {obj, handle:1|2|null} یا null
    const list = forCurrent(api);
    for (let k = list.length - 1; k >= 0; k--) {
      const d = list[k];
      const x1 = api.xOfIndex(Math.max(0, tToIdx(api, d.p1.t)));
      const y1 = api.yOfPrice(d.p1.price);
      let x2 = null, y2 = null;
      if (d.p2) {
        x2 = api.xOfIndex(Math.max(0, tToIdx(api, d.p2.t)));
        y2 = api.yOfPrice(d.p2.price);
      }
      if (d.kind === 'hline') {
        if (Math.abs(y - y1) < 6) return {obj: d, handle: 2};
        continue;
      }
      if (d.kind === 'rect') {
        if (x2 == null) continue;
        if (dist(x, y, x1, y1) < 8) return {obj: d, handle: 1};
        if (dist(x, y, x2, y2) < 8) return {obj: d, handle: 2};
        if (x > Math.min(x1, x2) && x < Math.max(x1, x2) &&
            y > Math.min(y1, y2) && y < Math.max(y1, y2))
          return {obj: d, handle: null};
        continue;
      }
      // خطوط: فاصله تا پاره‌خط
      if (x2 != null) {
        const L2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
        const t = L2 ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / L2)) : 0;
        const px = x1 + t * (x2 - x1), py = y1 + t * (y2 - y1);
        if (dist(x, y, px, py) < 7 || dist(x, y, x1, y1) < 8) return {obj: d, handle: dist(x, y, x1, y1) < 9 ? 1 : (dist(x, y, x2, y2) < 9 ? 2 : null)};
      }
    }
    return null;
  }

  /* ---------- ورود با یک کلیک ---------- */
  function curPriceSafe() {
    try { return (typeof App !== 'undefined' && App.currentPrice) ? (App.currentPrice() || 0) : 0; }
    catch (e) { return 0; }
  }
  function pipOf(sym) {
    if (typeof SYMBOLS === 'undefined') return 0;
    const s = SYMBOLS.find(x => x.key === sym);
    return s && s.pip > 0 ? s.pip : 0;
  }
  function precOf(sym) {
    const pack = (typeof DataStore !== 'undefined' && DataStore.cache) ? DataStore.cache[sym] : null;
    if (pack && pack.prec != null) return pack.prec;
    if (typeof SYMBOLS !== 'undefined') {
      const s = SYMBOLS.find(x => x.key === sym);
      if (s && s.prec != null) return s.prec;
    }
    return 2;
  }
  /* جهت از سمتِ حد ضرر — خالص و تست‌پذیر. فاصلهٔ کمتر از یک پیپ ورود نمی‌دهد
     (تلورانسِ نسبی تا کلیکی که دقیقاً یک پیپ دور است با خطای شناور رد نشود) */
  function dirForSL(slPrice, price, minDist) {
    if (!isFinite(slPrice) || !isFinite(price) || slPrice <= 0 || price <= 0) return null;
    const min = minDist > 0 ? minDist * (1 - 1e-9) : 0;
    if (Math.abs(slPrice - price) < min) return null;
    return slPrice > price ? 'short' : 'long';
  }
  /* فقط در حالت معامله و وقتی ابزار رسم فعالی انتخاب نشده (در حالت حدس کلیک مالِ حدس است) */
  function oneClickAllowed() {
    try {
      if (document.body && document.body.classList && document.body.classList.contains('guessmode')) return false;
      if (typeof App !== 'undefined' && App.state && App.state.mode && App.state.mode !== 'trade') return false;
    } catch (e) { return false; }
    return true;
  }
  function syncOcUI() {
    const cb = document.getElementById('ocToggle');
    if (cb) cb.checked = oneClick;
    try { if (document.body && document.body.classList) document.body.classList.toggle('ocmode', oneClick); } catch (e) {}
  }
  /* روشن/خاموش‌کردن حالت — هم از دکمهٔ تب معامله و هم از انتخاب ابزار رسم صدا زده می‌شود */
  function setOneClick(v, opts) {
    const on = !!v, o = opts || {};
    oneClick = on;
    if (on) setActiveTool('cursor');   // با ابزارهای رسم قاطی نشود
    ocHover = null; ocDown = null;
    syncOcUI();
    Chart.dirty();
    if (!o.silent) toast(t(on ? 'ocOn' : (o.byTool ? 'ocToolOff' : 'ocOff')));
    return oneClick;
  }
  function oneClickEnter(api, p) {
    const price = api.priceAtY(p.y);
    const dir = dirForSL(price, curPriceSafe(), pipOf(symTf.sym));
    if (!dir) { toast(t('ocTooClose')); Chart.dirty(); return true; }
    if (typeof Trade === 'undefined' || !Trade.quickOpen) return false;
    Trade.quickOpen(dir, price, symTf.sym, symTf.tf);
    return true;
  }
  /* پیش‌نمایش زندهٔ حد ضرر: رنگ خط = جهتی که با کلیک باز می‌شود */
  function drawOcPreview(api) {
    const p = ocHover;
    if (!p || p.x < api.plot.l || p.x > api.plot.r || p.y < api.plot.t || p.y > api.plot.b) return;
    const price = api.priceAtY(p.y);
    const dir = dirForSL(price, curPriceSafe(), pipOf(symTf.sym));
    const ctx = api.ctx;
    const col = dir === 'short' ? '#f6465d' : '#2ebd85';
    const y = Math.round(api.yOfPrice(price)) + 0.5;
    const risk = (typeof Trade !== 'undefined' && Trade.riskDollars) ? Trade.riskDollars() : 0;
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(api.plot.l, y); ctx.lineTo(api.plot.r, y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '10px Vazirmatn, Tahoma, sans-serif';
    ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText(dir
      ? `${t(dir === 'long' ? 'longW' : 'shortW')} — ${t('sl')} ${fmtPrice(price, precOf(symTf.sym))} · ${t('ocRiskLine')} ${fmtMoney(risk, 2)}$`
      : t('ocTooClose'), api.plot.l + 6, y - 3);
    ctx.restore();
  }

  /* ---------- رویدادها ---------- */
  const H = {
    down(api, p) {
      const inPlot = p.x >= api.plot.l && p.x <= api.plot.r && p.y >= api.plot.t && p.y <= api.plot.b;
      if (!inPlot) return false;

      if (activeTool === 'cursor') {
        const hit = hitTest(api, p.x, p.y);
        if (hit) {
          hoverObj = hit.obj;
          drag = {obj: hit.obj, handle: hit.handle, startX: p.x, startY: p.y,
                  orig: JSON.parse(JSON.stringify(hit.obj))};
          if (hit.handle) return true;   // جابه‌جایی دستگیره
          return false;                   // اجازهٔ پن چارت با کلیک روی بدنه؟ نه — بکش شیء را
        }
        hoverObj = null;
        /* ورود با کلیکِ نشانگر: down فقط ثبت می‌شود؛ تصمیم در up
           (تا درگِ پن چارت و جابه‌جایی رسم‌ها از کار نیفتد) */
        if (oneClick && oneClickAllowed()) { ocDown = p; return false; }
        return false;
      }
      if (activeTool === 'erase') {
        const hit = hitTest(api, p.x, p.y);
        if (hit) {
          drawings = drawings.filter(d => d !== hit.obj);
          save();
          Chart.dirty();
          return true;
        }
        return false;
      }

      // ابزارهای کشیدنی
      const data = toData(api, p.x, p.y);
      if (activeTool === 'hline') {
        drawings.push({id: Date.now(), kind: 'hline', p1: {t: data.t, price: data.price},
                       sym: symTf.sym, tf: symTf.tf});
        save(); setActiveTool('cursor'); Chart.dirty();
        return true;
      }
      if (activeTool === 'long' || activeTool === 'short') {
        /* ورود ریسک‌محور: محل کلیک = حد ضرر، ورود = قیمت لحظه‌ای */
        if (typeof Trade !== 'undefined' && Trade.quickOpen) {
          const dir = activeTool === 'long' ? 'long' : 'short';
          Trade.quickOpen(dir, data.price, symTf.sym, symTf.tf);
        }
        setActiveTool('cursor');
        return true;
      }
      // trend / ray / rect / ruler: دوفازی — کلیک اول شروع، کلیک دوم پایان
      if (current) {
        current.p2 = data;
        drawings.push(current);
        save();
        current = null;
        Chart.dirty();
        return true;
      }
      current = {id: Date.now(), kind: activeTool, p1: data, p2: null,
                 sym: symTf.sym, tf: symTf.tf, dir: 'line'};
      return true;
    },

    move(api, p) {
      if (oneClick && oneClickAllowed() && activeTool === 'cursor') {
        ocHover = p;
        try { api.ctx.canvas.style.cursor = 'crosshair'; } catch (e) {}
        Chart.dirty();
        return true;
      }
      if (activeTool === 'cursor') {
        const hit = hitTest(api, p.x, p.y);
        const newHover = hit ? hit.obj : null;
        const changed = newHover !== hoverObj;
        hoverObj = newHover;
        api.ctx.canvas.style.cursor = hit ? 'grab' : 'crosshair';
        return changed;
      }
      api.ctx.canvas.style.cursor = 'crosshair';
      if (current) {
        current.p2 = toData(api, p.x, p.y);
        return true;
      }
      return false;
    },

    up(api, p) {
      /* اول پاک‌سازی درگِ جابه‌جایی رسم‌ها (حتی در حالت ورود با کلیک) */
      if (drag) {
        drag = null;
        save();
        return true;
      }
      if (oneClick && oneClickAllowed() && activeTool === 'cursor') {
        const wasDown = ocDown; ocDown = null;
        /* جابه‌جایی زیاد = درگِ پن چارت بود، نه کلیک */
        if (!wasDown || Math.abs(p.x - wasDown.x) > 5 || Math.abs(p.y - wasDown.y) > 5) return false;
        const inPlot = p.x >= api.plot.l && p.x <= api.plot.r && p.y >= api.plot.t && p.y <= api.plot.b;
        return inPlot ? oneClickEnter(api, p) : false;
      }
      ocDown = null;
      if (current) {
        // کشیدن با درگ: اگر p2 آمده و شکل اندازه دارد ثبت کن؛
        // کلیک بدون حرکت → current زنده بماند تا کلیک دوم کاملش کند
        if (current.p2 && (current.p2.t !== current.p1.t ||
            Math.abs(current.p2.price - current.p1.price) > 1e-12)) {
          drawings.push(current);
          save();
          current = null;
        }
        Chart.dirty();
        return true;
      }
      return false;
    },

    draw(api) {
      const list = forCurrent();
      // ابتدا در حال کشیدن
      const all = current ? list.concat([current]) : list;
      for (const d of all) {
        drawObj(api, d, {active: d === hoverObj || d === (drag && drag.obj), hover: d === hoverObj});
      }
      /* پیش‌نمایش SL در حالت ورود با کلیک (فقط ابزار نشانگر) */
      if (oneClick && oneClickAllowed() && activeTool === 'cursor' && ocHover) drawOcPreview(api);
    },
  };

  let drag = null;

  // جابه‌جایی رسم‌ها با drag
  const origMove = H.move;
  H.move = function (api, p) {
    if (drag) {
      const d = drag.obj;
      const data = toData(api, p.x, p.y);
      const dxT = data.t - (drag.lastT ?? data.t);
      const dPrice = data.price - (drag.lastP ?? data.price);
      if (drag.handle === 1) { d.p1.t += dxT; d.p1.price += dPrice; }
      else {                                  /* کل شیء یا دستگیرهٔ دوم */
        if (d.p2) { d.p2.t += dxT; d.p2.price += dPrice; }
        d.p1.t += dxT; d.p1.price += dPrice;
      }
      drag.lastT = data.t; drag.lastP = data.price;
      Chart.dirty();
      return true;
    }
    return origMove(api, p);
  };

  function setSymTf(sym, tf) {
    symTf = {sym, tf};
  }

  function setActiveTool(t) {
    activeTool = t;
    current = null;
    document.querySelectorAll('#toolcol .tool').forEach(b =>
      b.classList.toggle('on', b.dataset.tool === t));
  }

  function init() {
    load();
    const oc = document.getElementById('ocToggle');
    if (oc) {
      oc.checked = oneClick;
      oc.addEventListener('change', () => setOneClick(oc.checked));
    }
    document.querySelectorAll('#toolcol .tool[data-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.tool;
        setActiveTool(activeTool === t ? 'cursor' : t);
      });
    });
    const clr = document.getElementById('btnClearAll');
    if (clr) clr.addEventListener('click', () => {
      drawings = drawings.filter(d => d.sym !== symTf.sym || d.tf !== symTf.tf);
      save();
      Chart.dirty();
      toast(t('tools.cleared'));
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') { setActiveTool('cursor'); drag = null; current = null; Chart.dirty(); }
    });
  }

  return {
    init, handler: H, setActiveTool, setSymTf, setOneClick, dirForSL,
    get active() { return activeTool; },
    get oneClick() { return oneClick; },
  };
})();
