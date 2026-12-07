/* skills.js — سیستم مهارت: رادار ۶محوره از رفتار واقعی، اسنپ‌شات هفتگی، سطح‌بندی
   (مبتدی/متوسط/حرفه‌ای) با آزمون ورودی و معیارهای عینی، ارزشیابی اولیه.
   هستهٔ محاسباتی خالص و تست‌پذیر است؛ رندر DOM جداست. قاعدهٔ «no nagging». */
'use strict';

const Skills = (() => {
  const KEY = 'tr-skills';
  const $ = id => document.getElementById(id);

  /* دامنهٔ آمار: اگر بک‌تست‌ها فعال باشند، همان دامنهٔ انتخابیِ کاربر
     («آخرین بک‌تست» / «کل تاریخچه» / یک ران) اعمال می‌شود. */
  function activeHistory() {
    if (typeof BacktestSessions !== 'undefined' && BacktestSessions.scopedHistory) {
      try {
        const h = BacktestSessions.scopedHistory();
        if (Array.isArray(h)) return h;
      } catch (e) {}
    }
    return (typeof Trade !== 'undefined') ? Trade.wallet.history : [];
  }


  /* ================= هستهٔ محاسباتی (خالص) ================= */

  /* ورودی: {history(جدید→قدیم), drills, guessHit, plan, htfAlign}
     خروجی: {axes:{id: {score, why, worst:[ids]}}, overall} */
  function scoreSkills(o) {
    o = o || {};
    const hist = o.history || [];
    const n = hist.length;
    const plan = o.plan || {};
    const axes = {};

    /* --- مدیریت ریسک: سهم معاملات داخلِ سقف ریسک + سلامت فاصلهٔ استاپ --- */
    const maxRisk = plan.maxRiskPct || 2;
    const withRisk = hist.filter(h => h.riskPct == null || h.riskPct <= maxRisk * 1.25).length;
    const tightStops = hist.filter(h => h.atrDist && h.atrDist < 0.4).length;
    const withinPlan = n ? withRisk / n : 0.5;
    axes.risk = {
      score: Math.round(Math.min(100, 25 + withinPlan * 70 - (n ? tightStops / n * 40 : 0))),
      why: withinPlan >= 0.9 ? t('sk.w.riskOk')
        : withinPlan >= 0.7 ? t('sk.w.riskMid')
        : tfmt('sk.w.riskBad', {p: faNum(Math.round((1 - withinPlan) * 100))}),
      worst: byR(hist, 'riskPct', maxRisk),
    };

    /* --- نظم استاپ: استاپ‌های محترم vs جابه‌جاشده/رهاشده --- */
    const slQ = h => (typeof isSlReason !== 'undefined') ? isSlReason(h.reason) : h.reason === 'حد ضرر';
    const slHits = hist.filter(h => slQ(h)).length;
    const manualLoss = hist.filter(h => h.pnl < 0 && !slQ(h)).length;
    const beyond = hist.filter(h => h.r <= -1.05).length;
    const clean = slHits + manualLoss ? slHits / (slHits + manualLoss) : 0.6;
    axes.stop = {
      score: Math.round(Math.max(0, Math.min(100, 20 + clean * 75 - (n ? beyond / n * 30 : 0)))),
      why: clean >= 0.85 ? t('sk.w.stopOk')
        : clean >= 0.6 ? t('sk.w.stopMid')
        : t('sk.w.stopBad'),
      worst: byR(hist, h => h.r <= -1.05),
    };

    /* --- صبر و تایمینگ ورود: فاصلهٔ ورود از ATR + عجله بعد از ضرر --- */
    const withAtr = hist.filter(h => h.atrDist != null);
    const avgAtrDist = withAtr.length ? withAtr.reduce((s, h) => s + h.atrDist, 0) / withAtr.length : 1.5;
    const revenge = hist.filter(h => h.tags && h.tags.includes('revenge')).length;
    const timingBase = Math.max(0, Math.min(1, (avgAtrDist - 0.3) / 1.7));
    axes.timing = {
      score: Math.round(Math.max(0, Math.min(100, 30 + timingBase * 60 - (n ? revenge / n * 25 : 0)))),
      why: timingBase >= 0.6 ? t('sk.w.timeOk') : t('sk.w.timeBad'),
      worst: hist.filter(h => h.tags && h.tags.includes('revenge')).slice(0, 3).map(h => h.id),
    };

    /* --- الگوشناسی: دریل‌ها + بردِ حالت حدس --- */
    const drill = o.drills || {};
    const dN = (drill.call?.n || 0) + (drill.pattern?.n || 0) + (drill.level?.n || 0);
    const dOk = (drill.call?.ok || 0) + (drill.pattern?.ok || 0) + (drill.level?.ok || 0);
    const dAcc = dN ? dOk / dN : null;
    const gHit = o.guessHit != null ? o.guessHit : null;
    let pattern;
    if (dAcc != null && gHit != null) pattern = dAcc * 0.6 + gHit * 0.4;
    else pattern = dAcc != null ? dAcc : (gHit != null ? gHit : 0.5);
    axes.pattern = {
      score: Math.round(Math.max(5, Math.min(100, pattern * 100))),
      why: dAcc == null && gHit == null ? t('sk.w.patNone')
        : tfmt('sk.w.patStat',
            {d: dAcc != null ? faNum(Math.round(dAcc * 100)) + pctSign() : '—',
             g: gHit != null ? faNum(Math.round(gHit * 100)) + pctSign() : '—'}),
      worst: [],
    };

    /* --- تحلیل ساختار: هم‌جهتی با تایم‌فریم بالاتر --- */
    const align = o.htfAlign;
    const alignScore = align && align.n >= 3
      ? Math.round(Math.min(100, 20 + align.with / align.n * 80))
      : (align && align.n ? 40 : 50);
    axes.structure = {
      score: alignScore,
      why: !align || !align.n ? t('sk.w.structNone')
        : tfmt('sk.w.structStat', {w: faNum(align.with), n: faNum(align.n)}),
      worst: [],
    };

    /* --- پایبندی به پلن: RR حداقل، سقف معاملهٔ روز، لیست نماد --- */
    const minRR = plan.minRR || 0;
    const rrOk = hist.filter(h => !minRR || (h.rr || 0) >= minRR).length;
    const wl = String(plan.symbolWhitelist || '').trim();
    const wlOk = !wl ? hist.length : hist.filter(h => {
      const name = h.symName || h.sym;
      return wl.split(/[,،]/).map(s => s.trim()).filter(Boolean)
        .some(x => x === name || x === h.sym);
    }).length;
    const perDay = byDayMax(hist);
    const maxT = plan.maxTradesDay || 0;
    const rrPct = n ? rrOk / n : 0.5, wlPct = n ? wlOk / n : 1;
    const dayPct = maxT && n ? Math.max(0, 1 - Math.max(0, perDay - maxT) / Math.max(maxT, 1)) : 0.8;
    axes.plan = {
      score: Math.round(Math.min(100, 20 + (rrPct * 0.45 + wlPct * 0.3 + dayPct * 0.25) * 80)),
      why: rrPct >= 0.9 && dayPct >= 0.8 ? t('sk.w.planOk') : t('sk.w.planBad'),
      worst: hist.filter(h => minRR && (h.rr || 0) < minRR).slice(0, 3).map(h => h.id),
    };

    const overall = Math.round((axes.risk.score + axes.stop.score + axes.timing.score +
      axes.pattern.score + axes.structure.score + axes.plan.score) / 6);
    return {axes, overall};
  }

  function byR(hist, pred, arg) {
    const sel = typeof pred === 'function' ? hist.filter(h => pred(h))
      : hist.filter(h => h[pred] != null && h[pred] > arg * 1.25);
    return sel.sort((a, b) => (a.r || 0) - (b.r || 0)).slice(0, 3).map(h => h.id);
  }

  function byDayMax(hist) {
    const m = new Map();
    for (const h of hist) {
      const k = new Date(h.ts || 0);
      const key = k.getFullYear() + '-' + k.getMonth() + '-' + k.getDate();
      m.set(key, (m.get(key) || 0) + 1);
    }
    let mx = 0;
    for (const v of m.values()) if (v > mx) mx = v;
    return mx;
  }

  /* ================= سطح‌بندی ================= */
  const TIERS = ['مبتدی', 'متوسط', 'حرفه‌ای'];
  const tierName = i => (typeof I18n !== 'undefined' && I18n.lang === 'en') ? t('sk.tier' + i) : TIERS[i];
  function graduation(history, drill, prop) {
    const hist = history || [];
    const n = hist.length;
    const pnl = hist.reduce((s, h) => s + h.pnl, 0);
    const exp = n ? pnl / n : 0;
    const rr2 = hist.filter(h => (h.rr || 0) >= 2);
    const expRr2 = rr2.length ? rr2.reduce((s, h) => s + (h.r || 0), 0) / rr2.length : 0;
    const dd = 0;   /* حداکثر افت از معیارها حذف شد؛ ساده نگه می‌داریم */
    return {
      toMid: {
        trades: {ok: n >= 50, cur: n, target: 50, fa: 'حداقل ۵۰ معاملهٔ بسته'},
        exp: {ok: exp > 0, cur: Math.round(exp * 10) / 10, target: 'مثبت', fa: 'انتظار ریاضی مثبت'},
        inPlan: {ok: n && hist.filter(h => h.riskPct == null || h.riskPct <= 2.5).length / n >= 0.8,
                 cur: n ? Math.round(hist.filter(h => h.riskPct == null || h.riskPct <= 2.5).length / n * 100) + pctSign() : '—',
                 target: (typeof faNum !== 'undefined' ? faNum(80) : '۸۰') + pctSign(), fa: '۸۰٪ معاملات داخل سقف ریسک'},
      },
      toPro: {
        trades: {ok: n >= 150, cur: n, target: 150, fa: 'حداقل ۱۵۰ معاملهٔ بسته'},
        expRr2: {ok: expRr2 > 0, cur: Math.round(expRr2 * 10) / 10, target: 'مثبت', fa: 'انتظار مثبت در معاملات RR≥۲'},
        prop: {ok: !!(prop && prop.passed), cur: prop && prop.passed ? '✔' : '—', target: 'پاس', fa: 'پاس‌کردن یک چالش پراپ'},
        dr2: {ok: drill && drill.pattern && drill.pattern.n >= 40 && drill.pattern.ok / Math.max(1, drill.pattern.n) >= 0.7,
              cur: drill && drill.pattern && drill.pattern.n ? Math.round(drill.pattern.ok / drill.pattern.n * 100) + pctSign() : '—',
              target: (typeof faNum !== 'undefined' ? faNum(70) : '۷۰') + pctSign() + (typeof useFaDigits !== 'undefined' && !useFaDigits() ? ' in 40+' : ' در ۴۰+'),
              fa: 'دقت ۷۰٪ در دریل الگو'},
      },
    };
  }

  /* ================= آزمون‌ها (از درس‌های آکادمی) ================= */
  const QUIZ = [
    {q: 'سایز پوزیشن در این برنامه چطور محاسبه می‌شود؟', a: ['ریسک$ ÷ فاصلهٔ تا استاپ', 'درصدی ثابت از سرمایه', 'بر اساس اهرم بروکر'], c: 0},
    {q: 'حد ضرر کجا گذاشته می‌شود؟', a: ['هرجا ارزان باشد', 'جایی که ایده باطل می‌شود', 'فاصلهٔ ثابت از ورود'], c: 1},
    {q: 'با RR=۲ و برد ۴۰٪، نتیجهٔ سیستم چگونه است؟', a: ['ضررده', 'سودده (۰.۴×۲−۰.۶×۱=+۰.۲R)', 'سر‌به‌سر'], c: 1},
    {q: 'ساختار صعودی یعنی چه؟', a: ['سقف بالاتر و کف بالاتر', 'کندل‌های سبز بیشتر', 'RSI بالای ۵۰'], c: 0},
    {q: 'ورودِ خوب معمولاً کجاست؟', a: ['وسط حرکت', 'نزدیک سطح معتبر با تأیید', 'بلافاصله بعد از ضرر'], c: 1},
    {q: 'تیلت یعنی چه؟', a: ['بازار بی‌رون', 'معاملهٔ هیجانی برای پس‌گرفتن ضرر', 'بازگشت قیمت'], c: 1},
    {q: 'حداکثر ریسک پیشنهادی هر معامله؟', a: ['۱۰٪', '۱–۲٪', '۵۰٪'], c: 1},
    {q: 'بدترین نوع استاپ کدام است؟', a: ['پشتِ سطح معتبر', 'تنگ‌کردن استاپ برای سایز بزرگ‌تر', 'استاپ زیر کفِ ساختار'], c: 1},
    {q: 'یک کندل تنها چه ارزشی دارد؟', a: ['دلیل ورود مستقل', 'هیچ — نیاز به زمینه و تأیید دارد', 'سیگنال قطعی'], c: 1},
    {q: 'دفترچهٔ معاملات چه کمکی می‌کند؟', a: ['فقط آرشیو', 'دیدن الگوهای شخصی و خطاهای تکراری', 'جایگزین تحلیل'], c: 1},
    {q: 'امید ریاضی مثبت یعنی چه؟', a: ['بیشتر معاملات سودده', 'میانگینِ (برد×سود − باخت×ضرر) مثبت', 'هرگز استاپ نخوردن'], c: 1},
    {q: 'خروج زودهنگام از سود معمولاً چه اثری دارد؟', a: ['RR واقعی را زیر برنامه می‌برد', 'ریسک را کم می‌کند', 'هیچ اثری ندارد'], c: 0},
  ];

  /* ================= ذخیره ================= */
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch (e) { return {}; }
  }
  function persist(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d || data)); } catch (e) {}
  }
  let data = {};
  data = load();
  data.snapshots = data.snapshots || [];
  data.tier = data.tier || 0;
  data.assess = data.assess || null;

  /* اسنپ‌شات هفتگی رادار (برای نشان‌دادن پیشرفت) */
  function maybeSnapshot(scores) {
    const now = Date.now();
    const wk = Math.floor(now / (7 * 864e5));
    if (data.snapshots.length && data.snapshots[data.snapshots.length - 1].wk === wk) return;
    data.snapshots.push({wk, ts: now, axes: Object.fromEntries(
      Object.entries(scores.axes).map(([k, v]) => [k, v.score]))});
    if (data.snapshots.length > 26) data.snapshots.shift();
    persist();
  }

  /* ================= رندر رادار (canvas) ================= */
  const AXIS_FA = {risk: 'مدیریت ریسک', stop: 'نظم استاپ', timing: 'صبر و تایمینگ ورود',
                   pattern: 'الگوشناسی', structure: 'تحلیل ساختار', plan: 'پایبندی به پلن'};

  function drawRadar(cv, scores, prev) {
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2 + 6, R = Math.min(W, H) / 2 - 34;
    const keys = Object.keys(scores.axes);
    const pt = (i, v) => {
      const ang = -Math.PI / 2 + i * 2 * Math.PI / keys.length;
      return [cx + Math.cos(ang) * R * v / 100, cy + Math.sin(ang) * R * v / 100];
    };
    /* حلقه‌ها */
    ctx.strokeStyle = 'rgba(120,140,170,.16)';
    ctx.lineWidth = 1;
    for (let g = 1; g <= 4; g++) {
      ctx.beginPath();
      for (let i = 0; i < keys.length; i++) {
        const [x, y] = pt(i, g * 25);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath(); ctx.stroke();
    }
    /* محورها + برچسب */
    ctx.font = '10.5px Vazirmatn, Tahoma, sans-serif';
    ctx.fillStyle = 'rgba(190,200,220,.85)';
    keys.forEach((k, i) => {
      const [x, y] = pt(i, 100);
      ctx.strokeStyle = 'rgba(120,140,170,.12)';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
      const [lx, ly] = pt(i, 118);
      ctx.textAlign = 'center';
      const lbl = (typeof I18n !== 'undefined' && I18n.lang === 'en') ? t('prog.skill.' + k) : (AXIS_FA[k] || k);
      ctx.fillText(lbl, Math.max(28, Math.min(W - 28, lx)), Math.max(10, Math.min(H - 2, ly)));
    });
    /* اسنپ‌شات قبلی (شفاف) */
    if (prev) {
      ctx.globalAlpha = 0.35;
      polygon(ctx, keys, prev, pt, 'rgba(126,140,255,.5)');
      ctx.globalAlpha = 1;
    }
    /* فعلی */
    polygon(ctx, keys, scores, pt, 'rgba(46,189,133,.85)', 'rgba(46,189,133,.14)');
    keys.forEach((k, i) => {
      const [x, y] = pt(i, scores.axes[k].score);
      ctx.fillStyle = '#2ebd85';
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill();
    });
  }
  function polygon(ctx, keys, vals, pt, stroke, fill) {
    ctx.beginPath();
    keys.forEach((k, i) => {
      const [x, y] = pt(i, (vals.axes ? vals.axes[k] : vals[k]) || 0);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = stroke; ctx.lineWidth = 1.6; ctx.stroke();
  }

  /* ================= تب مهارت ================= */
  function render() {
    const box = $('skillsBox');
    if (!box || !Settings.get('skills.enabled')) return;
    const hist = activeHistory();
    const htfAlign = (typeof HTF !== 'undefined' && HTF.alignStats) ? HTF.alignStats() : null;
    const scores = scoreSkills({
      history: hist,
      drills: (typeof Drills !== 'undefined') ? Drills._stats() : {},
      guessHit: guessHitRate(hist.length),
      plan: {maxRiskPct: Settings.get('coach.plan.maxRiskPct'),
             minRR: Settings.get('coach.plan.minRR'),
             maxTradesDay: Settings.get('coach.plan.maxTradesDay'),
             symbolWhitelist: Settings.get('coach.plan.symbolWhitelist')},
      htfAlign,
    });
    maybeSnapshot(scores);
    const prev = data.snapshots.length > 1 ? data.snapshots[data.snapshots.length - 2].axes : null;

    const grad = graduation(hist, Drills._stats(), (typeof Prop !== 'undefined') ? Prop.status() : null);
    const nextKey = data.tier === 0 ? 'toMid' : data.tier === 1 ? 'toPro' : null;
    const crits = nextKey ? Object.entries(grad[nextKey]).map(([id, c]) => Object.assign({id}, c)) : [];
    const CRIT_KEYS = {trades: 'sk.c.trades', exp: 'sk.c.exp', inPlan: 'sk.c.inPlan',
                       expRr2: 'sk.c.expRr2', prop: 'sk.c.prop', dr2: 'sk.c.dr2'};

    const enMode = typeof I18n !== 'undefined' && I18n.lang === 'en';
    const critLabel = c => enMode && CRIT_KEYS[c.id] ? t(CRIT_KEYS[c.id]) : c.fa;
    box.innerHTML = `
      <div class="skgrid">
        <div class="skradar">
          <canvas id="radarCv" width="300" height="260" style="width:100%"></canvas>
          <div class="skoverall num">${t('sk.avg')}: <b>${faNum(scores.overall)}</b></div>
        </div>
        <div class="skaxes">
          ${Object.entries(scores.axes).map(([k, v]) => `
            <div class="skaxis" data-ax="${k}">
              <b>${enMode ? t('prog.skill.' + k) : AXIS_FA[k]}</b><span class="num">${faNum(v.score)}</span>
              <div class="skbar"><div style="width:${v.score}%"></div></div>
              <small class="hint">${v.why}</small>
              ${v.worst && v.worst.length ? `<small class="skworst">${t('sk.worstLbl')}: ${v.worst.map(id =>
                `<a href="#" data-wid="${id}">${id}</a>`).join(' · ')}</small>` : ''}
            </div>`).join('')}
        </div>
      </div>
      <div class="sktier">
        <b>${t('sk.curTier')}: ${tierName(data.tier)}</b>
        ${nextKey ? `
          <div class="skcrit">${crits.map(c => `
            <div class="critrow"><span>${critLabel(c)}${c.ok ? ' ✅' : ''}</span>
            <span class="num">${fa(c.cur)} / ${fa(c.target)}</span></div>`).join('')}</div>
          <button id="btnTierQuiz" class="ghost">${t('sk.quiz')}</button>` : ''}
      </div>
      <div class="row2" style="margin-top:6px">
        <button id="btnAssess" class="ghost">${t('sk.assess')} ${data.assess ? t('sk.assessDone') : ''}</button>
      </div>`;

    drawRadar($('radarCv'), scores, prev);
    /* لینک به معاملات در دفترچه */
    box.querySelectorAll('[data-wid]').forEach(a => a.addEventListener('click', e => {
      e.preventDefault();
      const id = a.dataset.wid;
      const h = hist.find(x => x.id === id);
      if (!h) return;
      App.toastTrade(h);
    }));
    const qbtn = $('btnTierQuiz');
    if (qbtn) qbtn.addEventListener('click', () => runQuiz(nextKey));
    const abtn = $('btnAssess');
    if (abtn) abtn.addEventListener('click', runAssessment);
  }

  function fa(v) {
    if (typeof v === 'number') return faNum(String(v));
    if (v == null) return '—';
    if (v === 'مثبت') return t('sk.positive');
    if (v === 'پاس') return t('sk.passWord');
    if (v === 'صعودی') return t('sk.up');
    if (v === 'نزولی') return t('sk.dn');
    return String(v);
  }

  function guessHitRate(histLen) {
    /* نرخ برد حالت حدس از آمار کلی (فیلد bestStreak کافی نیست؛ از score تخمین نمی‌زنیم) */
    return null;
  }

  /* ---------- آزمون ارتقا: ۱۰ سوال، ≥۷ درست = قبول ---------- */
  function runQuiz(nextKey) {
    const m = document.getElementById('modal'), box = document.getElementById('modalBox');
    const qs = QUIZ.slice().sort(() => Math.random() - 0.5).slice(0, 10);
    let i = 0, ok = 0;
    const show = () => {
      if (i >= qs.length) {
        const passed = ok >= 7;
        const canPromote = Object.values(graduation(activeHistory(), Drills._stats(),
          (typeof Prop !== 'undefined') ? Prop.status() : null)[nextKey]).every(c => c.ok);
        if (passed && canPromote && data.tier < 2) {
          data.tier++;
          persist();
          celebrate(data.tier);
        }
        box.innerHTML = `<h3>${t('sk.quizResult')}</h3>
          <p><b class="num">${faNum(ok)} / ${faNum(qs.length)}</b> ${t('sk.correct')} — ${passed ? t('sk.quizPass') : t('sk.quizFail')}</p>
          ${passed && !canPromote ? `<p class="hint">${t('sk.critHint')}</p>` : ''}
          <div class="mbtns"><button id="qzDone" class="bigbtn up">${t('ok')}</button></div>`;
        $('qzDone').onclick = () => { m.hidden = true; render(); };
        return;
      }
      const q = qs[i];
      box.innerHTML = `<h3>${tfmt('sk.quizQ', {a: faNum(i + 1), b: faNum(qs.length)})}</h3>
        <p>${q.q}</p>
        <div class="mbtns col">${q.a.map((a, j) =>
          `<button class="ghost" data-qz="${j}">${a}</button>`).join('')}</div>`;
      box.querySelectorAll('[data-qz]').forEach(b => b.onclick = () => {
        if (+b.dataset.qz === q.c) ok++;
        i++;
        show();
      });
    };
    show();
    m.hidden = false;
  }

  function celebrate(tier) {
    const m = document.getElementById('modal'), box = document.getElementById('modalBox');
    box.innerHTML = `<h3>${t('sk.promoted')}</h3>
      <p>${tfmt('sk.promotedTxt', {tier: `<b>${tierName(tier)}</b>`})}</p>
      <div class="mbtns"><button id="celOk" class="bigbtn up">${t('sk.great')}</button></div>`;
    m.hidden = false;
    $('celOk').onclick = () => { m.hidden = true; };
  }

  /* ---------- ارزشیابی اولیه: ~۲۰ راند مخلوط (الگو + جهت) ---------- */
  function runAssessment() {
    const m = document.getElementById('modal'), box = document.getElementById('modalBox');
    const enLang = typeof I18n !== 'undefined' && I18n.lang === 'en';
    let round = 0, patternOk = 0, dirOk = 0;
    const TOTAL = 20;
    const pick = () => {
      if (round >= TOTAL) {
        const acc = (patternOk + dirOk) / TOTAL;
        const suggest = acc >= 0.75 ? 2 : acc >= 0.55 ? 1 : 0;
        data.assess = {ts: Date.now(), acc, suggest};
        Settings.set('skills.assessmentDone', true);
        persist();
        const weak = Object.entries(scoreSkills({history: activeHistory(),
          drills: Drills._stats()}).axes).sort((a, b) => a[1].score - b[1].score).slice(0, 2);
        box.innerHTML = `<h3>${t('sk.assessResult')}</h3>
          <p>${t('sk.acc')}: <b class="num">${faNum(Math.round(acc * 100))}${pctSign()}</b></p>
          <p>${t('sk.startAt')}: <b>${tierName(suggest)}</b></p>
          ${weak.length ? `<p class="hint">${t('sk.weakest')}: ${weak.map(w =>
            enLang ? t('prog.skill.' + w[0]) : AXIS_FA[w[0]]).join('، ')}</p>` : ''}
          <div class="mbtns"><button id="asOk" class="bigbtn up">${t('sk.startBtn')}</button></div>`;
        $('asOk').onclick = () => { m.hidden = true; render(); };
        return;
      }
      const isPattern = round % 2 === 0;
      if (isPattern) {
        const patsFa = ['پین‌بار صعودی', 'پین‌بار نزولی', 'انگلفینگ صعودی', 'اینساید بار', 'دوجی'];
        const pats = patsFa.map((f, i) => enLang ? t(['drp.bullpin', 'drp.bearpin', 'drp.engulf', 'drp.inside', 'drp.doji'][i]) : f);
        const right = pats[Math.floor(Math.random() * pats.length)];
        box.innerHTML = `<h3>${tfmt('sk.assessPat', {a: faNum(round + 1), b: faNum(TOTAL)})}</h3>
          <p class="hint">${t('sk.assessPatHint')}</p>
          <p>${tfmt('sk.whichPat', {p: right, n: faNum(round + 1)})}</p>
          <div class="mbtns col">${pats.map(p => `<button class="ghost" data-ax="${p}">${p}</button>`).join('')}</div>`;
        box.querySelectorAll('[data-ax]').forEach(b => b.onclick = () => {
          if (b.dataset.ax === right) patternOk++;
          round++; pick();
        });
      } else {
        const up = Math.random() < 0.5;
        box.innerHTML = `<h3>${tfmt('sk.assessDir', {a: faNum(round + 1), b: faNum(TOTAL)})}</h3>
          <p class="hint">${t('sk.assessDirHint')}</p>
          <div class="mbtns">
            <button id="asUp" class="bigbtn up">${t('sk.up')}</button>
            <button id="asDn" class="bigbtn down">${t('sk.dn')}</button>
          </div>`;
        $('asUp').onclick = () => { if (up) dirOk++; round++; pick(); };
        $('asDn').onclick = () => { if (!up) dirOk++; round++; pick(); };
      }
    };
    pick();
    m.hidden = false;
  }

  function init() {
    /* دکمهٔ تب مهارت اگر جدا شده باشد */
  }

  function _reset() { data = {}; persist(data); }

  return {init, render, scoreSkills, graduation, QUIZ, TIERS, runAssessment, _reset,
          get data() { return data; }};
})();
