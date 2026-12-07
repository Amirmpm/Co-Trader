/* program.js — برنامهٔ تمرین روزانه + تقویم جلالی + روان (حال/دلیل معامله).
   برنامه از ضعیف‌ترین مهارت‌ها ساخته می‌شود (خالص و تست‌پذیر)؛ تقویم با jDate کار می‌کند. */
'use strict';

const Program = (() => {
  const KEY = 'tr-program';
  const $ = id => document.getElementById(id);

  /* ================= هستهٔ خالص ================= */

  /* بلوک‌های تمرین: از مهارت‌های ضعیف پر می‌شوند. blockDefs ثابت است.
     fa ثابت می‌ماند (سازگاری تست buildProgram: نام ضعیف‌ترین مهارت)؛ نمایش با i18n. */
  const BLOCK_DEFS = [
    {id: 'drill', fa: 'دریل', base: 'دریل الگو/سطح (تب آموزش)', icon: '🎯'},
    {id: 'replay', fa: 'ریپلی با هدف', base: 'ریپلی با هدف مشخص', icon: '🕯️'},
    {id: 'review', fa: 'مرور', base: 'مرور دفترچه و خطاها', icon: '🧭'},
  ];

  /* نام مهارت برای نمایش (fa ثابت برای تست؛ en ترجمه) */
  const skillDisp = id => (typeof I18n !== 'undefined' && I18n.lang === 'en')
    ? t('prog.skill.' + id) : ({pattern: 'الگوشناسی', timing: 'صبر و تایمینگ ورود', risk: 'مدیریت ریسک',
        stop: 'نظم استاپ', structure: 'تحلیل ساختار', plan: 'پایبندی به پلن'}[id] || id);
  /* لیبل بلوک برای نمایش */
  function blockLabel(b) {
    if (b.id === 'drill') return tfmt('prog.minDrill', {s: skillDisp(b.weak || 'pattern')}).replace('{min}', faNum(b.min));
    if (b.id === 'replay') return tfmt('prog.minReplay', {s: skillDisp(b.weak || 'risk')});
    return tfmt('prog.minReview', {s: ''});
  }

  function buildProgram(weakSkills, mins) {
    mins = mins || {};
    const d = mins.drill || 10, r = mins.replay || 30, v = mins.review || 10;
    const w0 = weakSkills[0] || 'pattern';
    const w1 = weakSkills[1] || 'risk';
    const FA = {pattern: 'الگوشناسی', timing: 'صبر و تایمینگ ورود', risk: 'مدیریت ریسک',
                stop: 'نظم استاپ', structure: 'تحلیل ساختار', plan: 'پایبندی به پلن'};
    return [
      {id: 'drill', icon: '🎯', fa: `${faNum(d)} دقیقه دریل ${FA[w0] || w0}`, min: d, weak: w0,
       disp: () => tfmt('prog.minDrill', {s: skillDisp(w0)}),
       hint: 'prog.hintDrill'},
      {id: 'replay', icon: '🕯️', fa: `${faNum(r)} دقیقه ریپلی — تمرکز روی ${FA[w1] || w1}`, min: r, weak: w1,
       disp: () => tfmt('prog.minReplay', {s: skillDisp(w1)}),
       hint: 'prog.hintReplay'},
      {id: 'review', icon: '🧭', fa: `${faNum(v)} دقیقه مرور خطاها`, min: v,
       disp: () => tfmt('prog.minReview', {s: ''}),
       hint: 'prog.hintReview'},
    ];
  }

  /* رشتهٔ روزهای تمرین — بخشنده مگر حالت سخت‌گیر */
  function calcStreak(days, strict, todayKey) {
    /* days: Map key->{done} با کلید جلالی 'y-m-d'؛ جدید→قدیم مرتب می‌کنیم */
    if (!days.size) return {cur: 0, best: 0, weeklyMin: 0};
    const keys = [...days.keys()].sort((a, b) => cmpJ(b, a));   /* جدیدتر اول */
    const strictMode = !!strict;
    /* بهترین رشتهٔ کل تاریخچه */
    let best = 0, cur = 0;
    for (const k of keys) {
      if (days.get(k).done) { cur++; best = Math.max(best, cur); }
      else cur = 0;
    }
    /* دقیقهٔ هفتهٔ جاری (۷ روز اخیر) */
    let weeklyMin = 0;
    for (const [k, d] of days) if (dayDiff(todayKey, k) <= 7) weeklyMin += d.min || 0;
    /* رشتهٔ فعلی */
    cur = 0;
    let misses = 0;
    for (const k of keys) {
      if (days.get(k).done) { cur++; misses = 0; }
      else {
        misses++;
        if (strictMode || misses > 1) break;
      }
    }
    return {cur, best, weeklyMin};
  }

  /* فاصلهٔ دو کلید جلالی 'y-m-d' به روز — تقریبی با تبدیل به شمارهٔ روز */
  function dayDiff(a, b) {
    const [y1, m1, d1] = a.split('-').map(Number);
    const [y2, m2, d2] = b.split('-').map(Number);
    const ordinal = (y, m, d) => y * 366 + m * 31 + d;
    return Math.abs(ordinal(y1, m1, d1) - ordinal(y2, m2, d2));
  }
  function cmpJ(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  /* ================= ذخیره ================= */
  let db = {days: {}, mood: {}, reasons: {}};
  function load() {
    try { db = Object.assign(db, JSON.parse(localStorage.getItem(KEY) || 'null') || {}); } catch (e) {}
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} }

  function todayKey() {
    const j = jDate(Date.now());
    return `${j.y}-${j.m}-${j.d}`;
  }
  function ensureDay() {
    const k = todayKey();
    if (!db.days[k]) db.days[k] = {done: false, min: 0, blocks: {}};
    return k;
  }

  /* ================= حال و دلیل (روان‌شناسی) ================= */
  const MOODS = ['😞', '😐', '🙂', '😊', '🤩'];
  const REASONS = [
    {id: 'plan', fa: 'طبق پلن'},
    {id: 'guess', fa: 'حدس'},
    {id: 'fear', fa: 'ترس'},
    {id: 'revenge', fa: 'انتقام'},
  ];

  function setMood(m) {
    ensureDay();
    db.days[todayKey()].mood = m;
    save();
  }
  function setReason(id, tradeId) {
    ensureDay();
    const k = todayKey();
    db.reasons[k] = db.reasons[k] || {};
    if (tradeId) db.reasons[k][tradeId] = id;
    else db.days[k].lastReason = id;
    save();
  }
  function reasonStats(history) {
    /* میانگین R هر دلیل — «وقتی از سرِ انتقام وارد می‌شوی…» */
    const out = {};
    for (const [day, rs] of Object.entries(db.reasons)) {
      for (const [tid, rid] of Object.entries(rs)) {
        const h = history.find(x => x.id === tid);
        if (!h) continue;
        out[rid] = out[rid] || {n: 0, rSum: 0, pnlSum: 0};
        out[rid].n++;
        out[rid].rSum += (h.r || 0);
        out[rid].pnlSum += h.pnl;
      }
    }
    return out;
  }

  /* ================= رندر ================= */
  function render() {
    const box = $('programBox');
    if (!box) return;
    const k = ensureDay();
    const today = db.days[k];

    /* برنامه از مهارت‌های ضعیف */
    const weak = weakSkillsNow();
    const mins = String(Settings.get('academy.blocks') || '10,30,10').split(',')
      .map(x => +x || 0);
    const prog = buildProgram(weak, {drill: mins[0], replay: mins[1], review: mins[2]});
    const allDone = prog.every(p => today.blocks[p.id]);

    box.innerHTML = `
      <h3>${t('prog.todayTrain')}</h3>
      <div class="skcrit">
        ${prog.map(p => `
          <div class="critrow">
            <label style="display:flex;gap:6px;align-items:center;flex:1">
              <input type="checkbox" data-block="${p.id}" ${today.blocks[p.id] ? 'checked' : ''}>
              <span>${p.icon} ${p.disp ? p.disp() : p.fa}</span>
            </label>
          </div>`).join('')}
      </div>
      ${allDone ? `<p class="up">${t('prog.doneAll')}</p>` : ''}
      <div class="row2" style="margin-top:6px">
        <button id="btnCalendar" class="ghost">${t('prog.calendar')}</button>
        <button id="btnMoodNow" class="ghost">${t('prog.moodNow')}</button>
      </div>`;

    box.querySelectorAll('[data-block]').forEach(cb => cb.addEventListener('change', () => {
      today.blocks[cb.dataset.block] = cb.checked;
      today.done = prog.every(p => today.blocks[p.id]);
      today.min = prog.reduce((s, p) => s + (today.blocks[p.id] ? p.min : 0), 0);
      save();
      render();
    }));
    $('btnCalendar').addEventListener('click', showCalendar);
    $('btnMoodNow').addEventListener('click', showMood);
  }

  function weakSkillsNow() {
    try {
      const sc = Skills.scoreSkills({
        history: (typeof Trade !== 'undefined') ? Trade.wallet.history : [],
        drills: (typeof Drills !== 'undefined') ? Drills._stats() : {},
        plan: {maxRiskPct: Settings.get('coach.plan.maxRiskPct')},
      });
      return Object.entries(sc.axes).sort((a, b) => a[1].score - b[1].score).map(e => e[0]);
    } catch (e) { return ['pattern', 'risk']; }
  }

  /* ---------- تقویم جلالی ---------- */
  function showCalendar() {
    const m = document.getElementById('modal'), box = document.getElementById('modalBox');
    const j = jDate(Date.now());
    let y = j.y, mo = j.m;
    const draw = () => {
      const first = jalali_to_gregorian(y, mo, 1);
      const firstDow = new Date(first[0], first[1] - 1, first[2]).getDay(); /* 0=یکشنبه */
      const offset = (firstDow + 1) % 7;    /* شنبه = ستون اول */
      const len = mo <= 6 ? 31 : mo <= 11 ? 30 : (isJalaliLeap(y) ? 30 : 29);
      const st = calcStreak(new Map(Object.entries(db.days).map(([k, v]) => [k, v])), 
        Settings.get('academy.streakStrict'), todayKey());
      const DOW = [t('dow.0'), t('dow.1'), t('dow.2'), t('dow.3'), t('dow.4'), t('dow.5'), t('dow.6')];
      let cells = '';
      for (let i = 0; i < offset; i++) cells += '<span></span>';
      for (let d = 1; d <= len; d++) {
        const key = `${y}-${mo}-${d}`;
        const day = db.days[key];
        cells += `<span class="calcell ${key === todayKey() ? 'today' : ''} ${day && day.done ? 'done' : ''}">${faNum(d)}</span>`;
      }
      box.innerHTML = `
        <h3>${t('prog.calendar')}</h3>
        <div class="calhead">
          <button id="calPrev" class="mini">‹</button>
          <b>${(typeof I18n !== 'undefined' && I18n.lang === 'en') ? faNum(y) + '/' + faNum(mo) : faNum(J_MONTHS[mo - 1]) + ' ' + faNum(y)}</b>
          <button id="calNext" class="mini">›</button>
        </div>
        <div class="calgrid">${DOW.map(d => `<b>${d}</b>`).join('')}${cells}</div>
        <div class="streakrow"><span>${t('prog.curStreak')}</span><b class="num">${faNum(st.cur)} ${t('prog.dayUnit')}</b></div>
        <div class="streakrow"><span>${t('prog.bestStreak')}</span><b class="num">${faNum(st.best)} ${t('prog.dayUnit')}</b></div>
        <div class="streakrow"><span>${t('prog.weekMin')}</span><b class="num">${faNum(st.weeklyMin)}</b></div>
        <p class="hint">${Settings.get('academy.streakStrict') ? t('prog.strictOn') : t('prog.forgiving')}</p>
        <div class="mbtns"><button id="calOk" class="bigbtn up">${t('ok')}</button></div>`;
      $('calOk').onclick = () => { m.hidden = true; };
      $('calPrev').onclick = () => { mo--; if (mo < 1) { mo = 12; y--; } draw(); };
      $('calNext').onclick = () => { mo++; if (mo > 12) { mo = 1; y++; } draw(); };
    };
    draw();
    m.hidden = false;
  }
  function isJalaliLeap(y) {
    const mod = y % 33;
    return [1, 5, 9, 13, 17, 22, 26, 30].includes(mod);
  }

  /* ---------- حال قبل از جلسه ---------- */
  function showMood() {
    const m = document.getElementById('modal'), box = document.getElementById('modalBox');
    const j = jDate(Date.now());
    const curMood = db.days[j.y + '-' + j.m + '-' + j.d]?.mood;
    box.innerHTML = `
      <h3>${t('prog.moodQ')}</h3>
      <p class="hint">${t('prog.moodHint')}</p>
      <div class="moodrow">
        ${MOODS.map((emo, i) => `
          <button class="moodbtn ${curMood === i + 1 ? 'on' : ''}" data-mood="${i + 1}">${emo}</button>`).join('')}
      </div>
      <div class="mbtns"><button id="moodSkip" class="ghost">${t('prog.skip')}</button></div>`;
    box.querySelectorAll('[data-mood]').forEach(b => b.addEventListener('click', () => {
      setMood(+b.dataset.mood);
      m.hidden = true;
      toast(t('prog.moodSaved'));
    }));
    $('moodSkip').onclick = () => { m.hidden = true; };
    m.hidden = false;
  }

  /* ---------- دکمه‌های دلیل (بعد از کلوز معامله) ---------- */
  function reasonPrompt(rec) {
    if (!Settings.get('academy.moodCheck')) return;
    const bar = document.createElement('div');
    bar.className = 'reasonbar';
    const rName = r => (typeof I18n !== 'undefined' && I18n.lang === 'en')
      ? t('prog.rs' + r.id[0].toUpperCase() + r.id.slice(1)) : r.fa;
    bar.innerHTML = `<span class="hint">${t('prog.reasonQ')}</span>` +
      REASONS.map(r => `<button class="mini" data-rr="${r.id}">${rName(r)}</button>`).join('');
    bar.querySelectorAll('[data-rr]').forEach(b => b.addEventListener('click', () => {
      setReason(b.dataset.rr, rec.id);
      bar.remove();
      toast(t('prog.reasonSaved'));
    }));
    const host = document.getElementById('coachCard');
    if (host) host.appendChild(bar);
    setTimeout(() => { if (bar.parentNode) bar.remove(); }, 30000);
  }

  function init() {
    load();
    ensureDay();
    const host = document.getElementById('programBox');
    if (host) render();
  }

  function _reset() { db = {days: {}, mood: {}, reasons: {}}; save(); }

  return {init, render, buildProgram, calcStreak, showMood, showCalendar, reasonPrompt, setReason,
          reasonStats, BLOCK_DEFS, REASONS, todayKey,
          get db() { return db; }, _reset};
})();
