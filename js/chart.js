/* chart.js — canvas candlestick chart engine: pan / zoom / crosshair / replay mode
   Also hosts the anonymous-mode flag used by the prediction game. */
'use strict';

const Chart = (() => {
  const S = {
    canvas: null, ctx: null, wrap: null,
    rows: [], endIndex: -1,
    prec: 2, tfMs: 3e5, name: '', icon: '',
    barW: 9, rightIndex: 0, follow: true, offsetBars: 15,
    W: 0, H: 0, dpr: 1,
    plotL: 8, plotR: 0, plotT: 8, plotB: 0,
    axisW: 66, axisH: 26, volH: 0,
    priceMin: 0, priceMax: 1, hasScale: false,
    hover: null, dragging: false,
    anon: false,           // حالت ناشناس (بازی حدس): بدون واترمارک/لیبل/قیمت
    handlers: [],          // (ev) => true اگر مصرف شد
    onDirty: null,
  };
  const UP = '#26a69a', DOWN = '#ef5350';
  let GRID = 'rgba(120,140,170,.06)', GRID_STRONG = 'rgba(120,140,170,.14)';
  let TXT = '#9598a1', TXT_DIM = '#787b86';
  const GOLD = '#d4a72c';
  const FONT = '11px Vazirmatn, Tahoma, sans-serif';
  const FONT_B = 'bold 11px Vazirmatn, Tahoma, sans-serif';
  let AXIS_BG = '#131722', PLOT_BG = '#131722';

  const BARW_MIN = 1.6, BARW_MAX = 120;   // زوم وسیع (#5)

  /* ---------- اندازه و چیدمان ---------- */
  function resize() {
    const r = S.wrap.getBoundingClientRect();
    S.dpr = Math.min(window.devicePixelRatio || 1, 2);
    S.W = Math.max(320, r.width); S.H = Math.max(240, r.height);
    S.canvas.width = Math.round(S.W * S.dpr);
    S.canvas.height = Math.round(S.H * S.dpr);
    S.canvas.style.width = S.W + 'px';
    S.canvas.style.height = S.H + 'px';
    layout();
    dirty();
  }
  function layout() {
    S.plotL = 8;
    S.plotR = S.W - S.axisW;
    S.plotT = 10;
    S.plotB = S.H - S.axisH;
    S.volH = Math.round((S.plotB - S.plotT) * 0.16);
  }

  /* ---------- مختصات ---------- */
  const plotW = () => S.plotR - S.plotL;
  const plotH = () => S.plotB - S.plotT;
  function xOfIndex(i) { return S.plotR - (S.rightIndex - i) * S.barW; }
  function indexAtX(x) { return S.rightIndex - (S.plotR - x) / S.barW; }
  function yOfPrice(p) {
    return S.plotT + (S.priceMax - p) / (S.priceMax - S.priceMin || 1) * plotH();
  }
  function priceAtY(y) {
    return S.priceMax - (y - S.plotT) / plotH() * (S.priceMax - S.priceMin || 1);
  }

  /* ---------- مقیاس ---------- */
  function autoScale() {
    const i0 = Math.max(0, Math.ceil(indexAtX(S.plotL)));
    const i1 = Math.min(S.endIndex, Math.floor(S.rightIndex));
    let h = -Infinity, l = Infinity, n = 0;
    for (let i = i0; i <= i1; i++) {
      const r = S.rows[i]; if (!r) continue;
      if (r[2] > h) h = r[2];
      if (r[3] < l) l = r[3];
      n++;
    }
    if (!n || h === -Infinity) return;
    const pad = (h - l) * 0.08 || Math.abs(h) * 0.002 || 1;
    S.priceMax = h + pad; S.priceMin = l - pad;
    S.hasScale = true;
  }

  function niceStep(range, target) {
    const raw = range / Math.max(1, target);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * mag) return m * mag;
    return 10 * mag;
  }
  function priceTicks() {
    const step = niceStep(S.priceMax - S.priceMin, Math.max(3, plotH() / 55));
    const out = [];
    for (let p = Math.ceil(S.priceMin / step) * step; p <= S.priceMax; p += step)
      out.push(p);
    return out;
  }

  const TIME_STEPS = [
    6e4, 2*6e4, 3e5, 6e5, 9e5, 18e5, 36e5, 2*36e5, 3*36e5, 6*36e5,
    12*36e5, 864e5, 2*864e5, 7*864e5, 14*864e5, 30.44*864e5, 91.3*864e5, 365.25*864e5];
  function timeTicks() {
    const out = [];
    if (!S.rows.length) return out;
    const pxPerMs = S.barW / S.tfMs;
    let step = TIME_STEPS[TIME_STEPS.length - 1];
    for (const st of TIME_STEPS) { if (st * pxPerMs >= 90) { step = st; break; } }
    const iL = Math.max(0, Math.floor(indexAtX(S.plotL)));
    const iR = Math.min(S.rows.length - 1, Math.ceil(S.rightIndex));
    if (iL > iR) return out;
    let t = S.rows[iL][0];
    const tEnd = S.rows[iR][0];
    if (step >= 30.44 * 864e5) {
      // قدم ماهانه/فصلی/سالانه — روی اول ماه (جلالی) می‌نشیند
      const months = step > 200 * 864e5 ? 12 : (step > 60 * 864e5 ? 3 : 1);
      let d = new Date(t); d.setDate(1); d.setHours(0, 0, 0, 0);
      while (d.getTime() <= tEnd + step) {
        const ms = d.getTime();
        if (ms >= t - step && Agg.findIndex(S.rows, ms) >= 0) out.push(ms);
        d.setMonth(d.getMonth() + months);
      }
      return out;
    }
    if (step >= 864e5) {
      // قدم روزانه/هفتگی — روز، هفته از شنبه
      let d = new Date(t); d.setHours(0, 0, 0, 0);
      if (step >= 7 * 864e5) d.setDate(d.getDate() - ((d.getDay() + 1) % 7)); // شنبه
      while (d.getTime() <= tEnd + step) {
        const ms = d.getTime();
        if (ms >= t - step && Agg.findIndex(S.rows, ms) >= 0) out.push(ms);
        d.setDate(d.getDate() + Math.round(step / 864e5));
      }
      return out;
    }
    // قدم درون‌روزی — هم‌راستا با نیمه‌شب محلی
    const base = new Date(t); base.setHours(0, 0, 0, 0);
    let ms = base.getTime() + Math.ceil((t - base.getTime()) / step) * step;
    for (; ms <= tEnd + step; ms += step) {
      if (Agg.findIndex(S.rows, ms) >= 0) out.push(ms);
    }
    return out;
  }

  /* محور تاریخ: fa = جلالی + نام ماه فارسی؛ en = میلادی + نام ماه انگلیسی */
  const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtAxisTime(ms) {
    const d = new Date(ms);
    const en = typeof I18n !== 'undefined' && I18n.lang === 'en';
    if (en) {
      const M = EN_MONTHS[d.getMonth()];
      if (S.tfMs >= 864e5) return `${d.getDate()} ${M}${(d.getDate() === 1 || S.tfMs >= 30 * 864e5) ? ' ' + d.getFullYear() : ''}`;
      return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    }
    const j = jDate(ms);
    if (S.tfMs >= 864e5) return `${faNum(j.d)} ${J_MONTHS[j.m - 1]}${(j.d === 1 || S.tfMs >= 30*864e5) ? ' ' + faNum(j.y) : ''}`;
    if (d.getHours() === 0 && d.getMinutes() === 0)
      return `${faNum(j.d)} ${J_MONTHS[j.m - 1]}`;
    return faNum(`${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
  }

  /* ---------- رسم ---------- */
  let raf = 0;
  function dirty() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; render(); });
  }

  function pill(ctx, x, y, text, bg, fg, alignRight) {
    ctx.font = FONT_B;
    const w = ctx.measureText(text).width + 12;
    const h = 18;
    const px = alignRight ? S.plotR + 2 : Math.min(S.W - w - 2, Math.max(2, x - w / 2));
    const py = Math.min(S.H - h - 2, Math.max(2, y - h / 2));
    ctx.fillStyle = bg;
    roundRect(ctx, px, py, w, h, 4); ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, px + w / 2, py + h / 2 + 0.5);
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function render() {
    const ctx = S.ctx;
    if (!ctx) return;
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);

    /* پس‌زمینهٔ پلات (سبک TV تیره) */
    ctx.fillStyle = PLOT_BG;
    ctx.fillRect(0, 0, S.W, S.H);

    /* واترمارک نماد — وسط چارت، خیلی کم‌رنگ مثل TV (در حالت ناشناس پنهان) */
    if (!S.anon && S.rows.length && S.name) {
      ctx.save();
      ctx.globalAlpha = 0.045;
      ctx.fillStyle = '#c8cfda';
      ctx.font = '700 52px Vazirmatn, Tahoma, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(S.icon + ' ' + S.name, (S.plotL + S.plotR) / 2, (S.plotT + S.plotB) / 2);
      ctx.restore();
    }

    if (S.endIndex >= 0 && S.rows.length) autoScale();
    const ticks = S.rows.length ? timeTicks() : [];
    const pticks = S.hasScale ? priceTicks() : [];

    /* شبکه */
    ctx.strokeStyle = GRID; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const p of pticks) {
      const y = Math.round(yOfPrice(p)) + 0.5;
      if (y >= S.plotT && y <= S.plotB) { ctx.moveTo(S.plotL, y); ctx.lineTo(S.plotR, y); }
    }
    for (const ms of ticks) {
      const gi = Agg.findIndex(S.rows, ms);
      if (gi < 0) continue;
      const x = Math.round(xOfIndex(gi)) + 0.5;
      if (x >= S.plotL && x <= S.plotR) { ctx.moveTo(x, S.plotT); ctx.lineTo(x, S.plotB); }
    }
    ctx.stroke();

    /* کندل‌ها — سبک TV: فتیلهٔ کامل، بدنهٔ صلب، در barW<=2 حالت خطی */
    const i0 = Math.max(0, Math.floor(indexAtX(S.plotL)) - 1);
    const i1 = Math.min(S.endIndex, Math.ceil(S.rightIndex) + 1);
    const bodyW = Math.max(1, Math.floor(S.barW * 0.78));
    const halfW = bodyW / 2;
    const volTop = S.plotB - S.volH;
    let volMax = 0;
    for (let i = i0; i <= i1; i++) {
      const r = S.rows[i]; if (!r) continue;
      if (r[5] > volMax) volMax = r[5];
    }
    if (S.rows.length && i1 >= i0) {
      for (let i = i0; i <= i1; i++) {
        const r = S.rows[i]; if (!r) continue;
        const [ts, o, h, l, c, v] = r;
        const x = Math.round(xOfIndex(i));
        if (x < S.plotL - bodyW || x > S.plotR + bodyW) continue;
        const up = c >= o;
        const col = up ? UP : DOWN;
        const yH = Math.round(yOfPrice(h)) + 0.5;
        const yL = Math.round(yOfPrice(l)) + 0.5;
        const yO = yOfPrice(o), yC = yOfPrice(c);
        ctx.strokeStyle = col; ctx.lineWidth = 1;
        /* فتیله از high تا low */
        ctx.beginPath();
        ctx.moveTo(x, yH); ctx.lineTo(x, Math.max(yL, yH + 1));
        ctx.stroke();
        /* بدنه — TV کل بدنه را رنگ می‌کند */
        const top = Math.min(yO, yC), bh = Math.max(1, Math.round(Math.abs(yO - yC)));
        ctx.fillStyle = col;
        if (bodyW <= 2) {
          ctx.fillRect(x, top, 1.5, bh);
        } else {
          ctx.fillRect(x - halfW, top, bodyW, bh);
        }
        /* حجم */
        if (volMax > 0 && v > 0) {
          const vh = (v / volMax) * (S.volH - 8);
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = col;
          ctx.fillRect(x - halfW, S.plotB - vh, bodyW, vh);
          ctx.globalAlpha = 1;
        }
      }
    }

    /* خط «اکنون» — مرز گذشته/آینده در ریپلی (در حالت ناشناس بدون برچسب) */
    if (S.endIndex >= 0 && S.rows.length) {
      const xNow = Math.round(xOfIndex(S.endIndex) + S.barW / 2) + 0.5;
      if (xNow >= S.plotL && xNow <= S.plotR) {
        ctx.save();
        ctx.strokeStyle = 'rgba(212,167,44,.35)';
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(xNow, S.plotT); ctx.lineTo(xNow, S.plotB); ctx.stroke();
        ctx.setLineDash([]);
        if (!S.anon) {
          ctx.fillStyle = 'rgba(212,167,44,.6)';
          ctx.font = '10px Vazirmatn, Tahoma, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'top';
          ctx.fillText(t('chart.now'), xNow, S.plotT + 2);
        }
        ctx.restore();
      }
    }

    /* خط قیمت لحظه‌ای + لیبل محور — در حالت ناشناس پنهان (قیمت لو نمی‌رود) */
    if (S.rows.length && S.endIndex >= 0 && !S.anon) {
      const last = S.rows[S.endIndex];
      const prev = S.rows[S.endIndex - 1] || last;
      const y = Math.round(yOfPrice(last[4])) + 0.5;
      if (y > S.plotT && y < S.plotB) {
        const col = last[4] >= prev[4] ? UP : DOWN;
        ctx.save();
        ctx.strokeStyle = col; ctx.globalAlpha = 0.6; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(S.plotL, y); ctx.lineTo(S.plotR, y); ctx.stroke();
        ctx.restore();
        pill(ctx, 0, y, fmtPrice(last[4], S.prec), col, '#fff', true);
      }
    }

    /* لایهٔ ابزارها و پوزیشن‌ها — در حالت ناشناس فقط لایه‌های بازیِ حدس */
    ctx.save();
    ctx.beginPath(); ctx.rect(S.plotL, S.plotT, plotW(), plotH()); ctx.clip();
    const api = makeApi(ctx);
    for (const fn of S.handlers) {
      if (S.anon && fn.gated) continue;      // رسم‌ها/پوزیشن‌ها → لودهندهٔ هویت
      if (fn.draw) fn.draw(api);
    }
    ctx.restore();

    /* کراس‌هیر */
    if (S.hover) {
      const {x, y} = S.hover;
      if (x >= S.plotL && x <= S.plotR && y >= S.plotT && y <= S.plotB) {
        ctx.save();
        ctx.strokeStyle = 'rgba(148,163,184,.45)'; ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(S.plotL, Math.round(y) + 0.5); ctx.lineTo(S.plotR, Math.round(y) + 0.5);
        ctx.moveTo(Math.round(x) + 0.5, S.plotT); ctx.lineTo(Math.round(x) + 0.5, S.plotB);
        ctx.stroke();
        ctx.restore();
        if (!S.anon && S.hasScale) pill(ctx, 0, y, fmtPrice(priceAtY(y), S.prec), '#2a3342', '#dbe3ee', true);
        if (!S.anon) {
          const idx = Math.round(indexAtX(x));
          if (S.rows.length && idx >= 0 && idx < S.rows.length) {
            pill(ctx, x, 0, fmtAxisTime(S.rows[idx][0]), '#2a3342', '#dbe3ee', false);
          }
        }
      }
    }

    /* محورها — پس‌زمینهٔ یکپارچهٔ TV */
    ctx.fillStyle = AXIS_BG;
    ctx.fillRect(S.plotR, 0, S.axisW, S.H);
    ctx.fillRect(0, S.plotB, S.W, S.axisH);
    ctx.strokeStyle = GRID_STRONG;
    ctx.beginPath();
    ctx.moveTo(S.plotR + 0.5, 0); ctx.lineTo(S.plotR + 0.5, S.H);
    ctx.moveTo(0, S.plotB + 0.5); ctx.lineTo(S.W, S.plotB + 0.5);
    ctx.stroke();

    ctx.fillStyle = TXT; ctx.font = FONT;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (const p of pticks) {
      const y = yOfPrice(p);
      if (y >= S.plotT + 8 && y <= S.plotB - 8) {
        /* ناشناس: فقط دندهٔ محور بدون عدد (طول کندل‌ها لو نمی‌رود) */
        ctx.strokeStyle = GRID_STRONG;
        ctx.beginPath();
        ctx.moveTo(S.plotR, Math.round(y) + 0.5); ctx.lineTo(S.plotR + 5, Math.round(y) + 0.5);
        ctx.stroke();
      }
    }
    if (!S.anon) for (const p of pticks) {
      const y = yOfPrice(p);
      if (y >= S.plotT + 8 && y <= S.plotB - 8)
        ctx.fillText(fmtPrice(p, S.prec), S.plotR + 8, y);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    if (!S.anon) for (const ms of ticks) {
      const gi = Agg.findIndex(S.rows, ms);
      if (gi < 0) continue;
      const x = xOfIndex(gi);
      if (x >= S.plotL + 20 && x <= S.plotR - 10)
        ctx.fillText(fmtAxisTime(ms), x, S.plotB + 7);
    }

    /* لجند — در حالت ناشناس صراحتاً پنهان می‌شود (نه فقط به‌روزنشده) */
    updateLegend();

    if (S.onDirty) S.onDirty();
  }

  function makeApi(ctx) {
    return {
      ctx, S,
      xOfIndex, yOfPrice, indexAtX, priceAtY,
      plot: {l: S.plotL, r: S.plotR, t: S.plotT, b: S.plotB, volTop: S.plotB - S.volH},
      endIndex: () => S.endIndex,
      rows: () => S.rows,
      lastTs: () => S.rows.length ? S.rows[S.endIndex][0] : 0,
      tfMs: () => S.tfMs,
      dirty,
    };
  }

  function updateLegend() {
    const el = document.getElementById('legend');
    if (!el) return;
    /* حالت ناشناس: لجند باید فوراً ناپدید شود تا هویت/قیمتِ راندِ قبلی لو نرود
       (قبلاً فقط update نمی‌شد و اطلاعات قدیمی روی صفحه می‌ماند) */
    if (S.anon) { el.hidden = true; el.innerHTML = ''; return; }
    if (!S.rows.length || S.endIndex < 0) { el.hidden = true; return; }
    el.hidden = false;
    let i = S.endIndex;
    if (S.hover) {
      const idx = Math.round(indexAtX(S.hover.x));
      if (idx >= 0 && idx <= S.endIndex) i = idx;
    }
    const r = S.rows[i], prev = S.rows[i - 1] || r;
    const chg = prev[4] ? (r[4] - prev[4]) / prev[4] * 100 : 0;
    const cls = chg >= 0 ? 'up' : 'down';
    el.innerHTML =
      `<b>${S.icon} ${S.name}</b><span class="dim">· ${TF_FA_EL || ''}</span>` +
      `<span class="${cls}">O <i>${fmtPrice(r[1], S.prec)}</i></span>` +
      `<span class="${cls}">H <i>${fmtPrice(r[2], S.prec)}</i></span>` +
      `<span class="${cls}">L <i>${fmtPrice(r[3], S.prec)}</i></span>` +
      `<span class="${cls}">C <i>${fmtPrice(r[4], S.prec)}</i></span>` +
      `<span class="${cls}"><i>${fmtPct(chg)}</i></span>` +
      `<span class="dim">>${faDateTime(r[0])}</span>`;
  }
  let TF_FA_EL = '';

  /* ---------- رویدادهای اشاره‌گر ---------- */
  function pointerPos(e) {
    const r = S.canvas.getBoundingClientRect();
    return {x: e.clientX - r.left, y: e.clientY - r.top};
  }

  function guessArmed() {
    try { return typeof Guess !== 'undefined' && Guess.state === 'armed'; }
    catch (e) { return false; }
  }
  function guessScroll(delta) {
    try {
      if (typeof Guess !== 'undefined' && Guess.state === 'armed') { Guess.scroll(delta); return true; }
    } catch (e) {}
    return false;
  }
  let panLast = null, pinch = null, guessDragAcc = 0;

  function onDown(e) {
    const p = pointerPos(e);
    S.hover = p; dirty();
    for (const h of S.handlers) {
      if (S.anon && h.gated) continue;     // ابزار رسم/پوزیشن در حالت ناشناس غیرفعال
      if (h.down && h.down(makeApi(S.ctx), p)) { panLast = null; return; }
    }
    panLast = p;
    S.canvas.setPointerCapture(e.pointerId);
  }
  /* اسکرول/درگ افقی در حالت حدس → Guess.scroll (چپ = جلو، مثل TV) */
  function onMove(e) {
    const p = pointerPos(e);
    if (panLast) {
      const dx = p.x - panLast.x;
      if (dx !== 0 && guessArmed()) {
        guessDragAcc += dx;
        const stepPx = Math.max(8, S.barW);
        let n = 0;
        while (guessDragAcc <= -stepPx) { n++; guessDragAcc += stepPx; }
        while (guessDragAcc >= stepPx) { n--; guessDragAcc -= stepPx; }
        if (n !== 0) Guess.scroll(n);
        panLast = p;
        S.hover = p; dirty();
        return;
      }
      S.rightIndex -= dx / S.barW;
      clampRight();
      panLast = p;
      S.hover = p; dirty();
      return;
    }
    S.hover = p;
    for (const h of S.handlers) {
      if (S.anon && h.gated) continue;
      if (h.move && h.move(makeApi(S.ctx), p)) { dirty(); return; }
    }
    dirty();
  }
  function onUp(e) {
    const p = pointerPos(e);
    for (const h of S.handlers) {
      if (S.anon && h.gated) continue;
      if (h.up && h.up(makeApi(S.ctx), p)) break;
    }
    panLast = null; pinch = null; guessDragAcc = 0;
    dirty();
  }
  function clampRight() {
    const maxR = S.endIndex + S.offsetBars + 12;
    const minR = Math.min(maxR, 8);
    if (S.rightIndex > maxR) S.rightIndex = maxR;
    if (S.rightIndex < minR) S.rightIndex = minR;
    S.follow = S.rightIndex >= S.endIndex + S.offsetBars - 0.6;
  }

  function onWheel(e) {
    e.preventDefault();
    /* اسکرول افقی (trackpad/ماوس با چرخ افقی) = پن */
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      S.rightIndex -= e.deltaX / S.barW;
      clampRight();
      dirty();
      return;
    }
    /* اسکرول عمودی = زوم — نقطهٔ زیر ماوس ثابت می‌ماند */
    const p = pointerPos(e);
    const idx = indexAtX(p.x);
    const f = e.deltaY < 0 ? 1.13 : 1 / 1.13;
    S.barW = Math.min(BARW_MAX, Math.max(BARW_MIN, S.barW * f));
    // نقطهٔ زیر ماوس ثابت بماند
    S.rightIndex = idx + (S.plotR - p.x) / S.barW;
    clampRight();
    dirty();
  }

  function onDblClick() {
    /* دابل‌کلیک = بازگشت به نمای پیش‌فرض (زوم و موقعیت) */
    S.barW = 9; S.follow = true;
    S.rightIndex = S.endIndex + S.offsetBars + 1;
    clampRight();
    dirty();
  }

  function onTouch(e) {
    if (e.touches.length === 2) {
      e.preventDefault();
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY);
      const mid = pointerPos({clientX: (e.touches[0].clientX + e.touches[1].clientX) / 2,
                              clientY: (e.touches[0].clientY + e.touches[1].clientY) / 2});
      if (pinch) {
        const f = d / pinch.d;
        const idx = indexAtX(mid.x);
        S.barW = Math.min(BARW_MAX, Math.max(BARW_MIN, S.barW * f));
        S.rightIndex = idx + (S.plotR - mid.x) / S.barW;
        clampRight();
        dirty();
      }
      pinch = {d};
      panLast = null;
    } else if (e.touches.length === 1 && pinch) {
      pinch = null;
    }
  }

  /* ---------- API عمومی ---------- */
  function setData(rows, endIndex, meta) {
    S.rows = rows || [];
    S.endIndex = endIndex != null ? endIndex : S.rows.length - 1;
    if (meta) {
      S.prec = meta.prec ?? 2; S.tfMs = meta.tfMs ?? 3e5;
      S.name = meta.name ?? ''; S.icon = meta.icon ?? '';
      S.anon = !!meta.anon;
      TF_FA_EL = meta.tfFa ?? '';
    }
    S.hasScale = false;
    S.follow = true;
    S.rightIndex = S.endIndex + S.offsetBars + 1;
    dirty();
  }
  function setAnon(on) {
    if (S.anon === !!on) return;
    S.anon = !!on;
    dirty();
  }
  function setEndIndex(i) {
    S.endIndex = i;
    if (S.follow) S.rightIndex = i + S.offsetBars + 1;
    clampRight();
    dirty();
  }
  function setOffsetBars(n) {
    S.offsetBars = n;
    if (S.follow) S.rightIndex = S.endIndex + n + 1;
    dirty();
  }
  function resetView(keepZoom) {
    if (!keepZoom) S.barW = 9;
    S.follow = true;
    S.rightIndex = S.endIndex + S.offsetBars + 1;
    clampRight();
    dirty();
  }

  function applyTheme() {
    if (typeof getComputedStyle !== 'function') return;
    const css=getComputedStyle(document.documentElement);
    AXIS_BG=css.getPropertyValue('--chart-axis').trim() || AXIS_BG;
    PLOT_BG=css.getPropertyValue('--chart-bg').trim() || PLOT_BG;
    GRID=css.getPropertyValue('--chart-grid').trim() || GRID;
    GRID_STRONG=css.getPropertyValue('--chart-grid-strong').trim() || GRID_STRONG;
    TXT=css.getPropertyValue('--chart-text').trim() || TXT;
    TXT_DIM=css.getPropertyValue('--chart-text-dim').trim() || TXT_DIM;
    dirty();
  }
  function init(canvas, wrap) {
    applyTheme();
    S.canvas = canvas; S.ctx = canvas.getContext('2d'); S.wrap = wrap;
    new ResizeObserver(resize).observe(wrap);
    resize();
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', () => { S.hover = null; dirty(); });
    canvas.addEventListener('wheel', onWheel, {passive: false});
    canvas.addEventListener('dblclick', onDblClick);
    canvas.addEventListener('touchstart', onTouch, {passive: false});
    canvas.addEventListener('touchmove', onTouch, {passive: false});
    canvas.addEventListener('touchend', () => { pinch = null; });
    document.fonts && document.fonts.ready.then(dirty);
  }

  return {
    init, setData, setEndIndex, setOffsetBars, resetView, setAnon, dirty, applyTheme,
    handlers: S.handlers,
    api: makeApi,
    get state() { return S; },
    setBarW(w) { S.barW = Math.min(BARW_MAX, Math.max(BARW_MIN, w)); clampRight(); dirty(); },
    get barW() { return S.barW; },
  };
})();
