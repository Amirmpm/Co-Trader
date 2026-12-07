/* mentor.js — مربی گفتگویی (سقراطی): بعد از جلسه، دربارهٔ یک معاملهٔ واقعی سوال می‌پرسد،
   منتظر جواب می‌ماند، بازخورد کوتاه می‌دهد؛ پایان جلسه = کارت جمع‌بندی ذخیره‌شده در دفترچه.
   + درس شخصی برای خطاهای تکراری (با AI یا کتابخانهٔ قالب محلی)
   + نمره‌دهی تمرین‌ها (سطوح رسم‌شده / حدس‌ها).
   بدون کلید AI همهٔ قابلیت‌ها نسخهٔ محلی دارند. کلید هرگز از localStorage بیرون نمی‌رود. */
'use strict';

const Mentor = (() => {
  const KEY = 'tr-mentor';
  const $ = id => document.getElementById(id);
  let sess = null;         /* جلسهٔ سقراطی جاری */
  let sessions = [];       /* خلاصه‌های جلسات قبلی */

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null') || {};
      sess = d.sess || null;
      sessions = d.sessions || [];
    } catch (e) {}
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({sess, sessions})); } catch (e) {}
  }

  function hasKey() {
    return typeof AI !== 'undefined' && AI.hasKey && AI.hasKey();
  }

  /* ================= هستهٔ خالص: انتخاب معامله و ساخت سوال ================= */

  /* معاملهٔ جالبِ جلسهٔ اخیر: بدترین R یا قابل‌توجه‌ترین */
  function pickTrade(history, sinceTs) {
    const pool = history.filter(h => !sinceTs || h.ts >= sinceTs);
    if (!pool.length) return null;
    return [...pool].sort((a, b) => (a.r || 0) - (b.r || 0))[0];
  }

  function tradeFacts(rec) {
    const f = [];
    f.push(tfmt('men.fSym', {v: rec.symName || rec.sym}));
    f.push(tfmt('men.fDir', {v: rec.dir === 'long' ? t('j.longW') : t('j.shortW')}));
    f.push(tfmt('men.fEntry', {a: fmtPrice(rec.entry, rec.prec), b: fmtPrice(rec.exit, rec.prec)}));
    f.push(tfmt('men.fResult', {v: `${fmtMoney(rec.pnl, 2)}$ (${(rec.r >= 0 ? '+' : '−') + faNum(Math.abs(rec.r || 0).toFixed(2))}R)`}));
    f.push(tfmt('men.fReason', {v: reasonLabel(rec.reason)}));
    if (rec.rr) f.push(tfmt('men.fRR', {v: faNum(rec.rr)}));
    return f.join(' | ');
  }

  function questionFor(rec, turn) {
    if (!rec) return null;
    const dirW = rec.dir === 'long' ? t('j.longW') : t('j.shortW');
    const base = [
      tfmt('men.q1', {d: dirW, s: rec.symName || rec.sym, p: fmtMoney(rec.pnl, 0) + '$',
                      r: faNum(Math.abs(rec.r || 0).toFixed(1))}),
      tfmt('men.q2', {a: rec.pnl < 0 ? t('men.q2L') : t('men.q2W')}),
      rec.pnl < 0 ? t('men.q3L') : t('men.q3W'),
      t('men.q4'),
    ];
    return base[Math.min(turn, base.length - 1)];
  }

  function localFeedback(rec, turn, answer) {
    /* بازخورد محلی: قاعده‌محور و کوتاه — جایگزین AI */
    const tags = rec.tags || [];
    const L = [];
    if (tags.includes('revenge')) L.push(t('men.fbRevenge'));
    else if (tags.includes('stopMoved')) L.push(t('men.fbStop'));
    else if (tags.includes('earlyProfit')) L.push(t('men.fbEarly'));
    else L.push(t('men.fbNote'));
    L.push(turn >= 3 ? t('men.fbWrap') : t('men.fbNext'));
    return L.join(' ');
  }

  /* ================= جلسهٔ سقراطی ================= */
  function startSession() {
    const hist = (typeof Trade !== 'undefined') ? Trade.wallet.history : [];
    const since = Date.now() - 12 * 36e5;
    const rec = pickTrade(hist, since) || pickTrade(hist);
    if (!rec) { toast(t('men.needTrade')); return; }
    sess = {tradeId: rec.id, turn: 0, answers: [], rec: tradeFacts(rec), recId: rec.id,
            startedAt: Date.now(), summary: null};
    save();
    renderMentorCard(questionFor(rec, 0));
  }

  function answer(text) {
    if (!sess) return;
    const hist = (typeof Trade !== 'undefined') ? Trade.wallet.history : [];
    const rec = hist.find(h => h.id === sess.tradeId);
    sess.answers.push(text);
    sess.turn++;
    save();
    if (!rec) { finishSession(); return; }
    if (sess.turn >= 4) { finishSession(); return; }
    /* بازخورد کوتاه + سوال بعدی */
    const feedback = hasKey() ? null : localFeedback(rec, sess.turn - 1, text);
    renderMentorCard(questionFor(rec, sess.turn), feedback);
    if (hasKey()) aiTurn(rec, text);
  }

  async function aiTurn(rec, lastAnswer) {
    const body = {
      model: (typeof AI !== 'undefined') ? AI.model() : '',
      messages: [
        {role: 'system', content: 'تو مربی معامله‌گری هستی که روش سقراطی دارد: کوتاه، پرسشگر، هرگز اول درس نمی‌دهی. فارسی جواب بده. حداکثر ۴۰ کلمه. اول یک جمله بازخورد کوتاه روی جواب کاربر بده، بعد سوال بعدی را بپرس. هرگز سوال را خودت جواب نده.'},
        {role: 'user', content: `دادهٔ معامله: ${sess.rec}\nگفت‌وگوی تاکنون:\n${sess.answers.map((a, i) => `سوال ${i + 1} جواب کاربر: ${a}`).join('\n')}\n\nاول بازخورد کوتاه، بعد سوال بعدی (${sess.turn + 1} از ۴).`},
      ],
      temperature: 0.5,
    };
    try {
      const reply = await AI.chatRequest(body);
      renderMentorCard(null, null, reply);
    } catch (e) {
      renderMentorCard(null, t('men.aiFallback') + localFeedback(rec, sess.turn - 1, lastAnswer));
    }
  }

  async function finishSession() {
    if (!sess) return;
    const rec = (typeof Trade !== 'undefined') ? Trade.wallet.history.find(h => h.id === sess.tradeId) : null;
    let summary;
    if (hasKey()) {
      try {
        summary = await AI.chatRequest({
          model: AI.model(),
          messages: [
            {role: 'system', content: 'جمع‌بندی جلسهٔ مربی‌گری را به فارسی بنویس: ۳ خط — چه مرور شد، مهم‌ترین بینش، یک اقدام مشخص برای جلسهٔ بعد. بدون مقدمه.'},
            {role: 'user', content: `معامله: ${sess.rec}\nپاسخ‌های کاربر:\n${sess.answers.map((a, i) => `${i + 1}. ${a}`).join('\n')}`},
          ],
          temperature: 0.4,
        });
      } catch (e) { summary = null; }
    }
    if (!summary) {
      const act = rec && rec.r < 0 ? t('men.actLoss') : t('men.actWin');
      summary = tfmt('men.sumLocal', {rec: sess.rec, act});
    }
    sess.summary = summary;
    sessions.unshift({ts: Date.now(), rec: sess.rec, summary, answers: sess.answers.length});
    if (sessions.length > 12) sessions.pop();
    const recId = sess.tradeId;
    sess = null;
    save();
    if (recId && typeof Journal !== 'undefined') {
      try { Journal.setNote(recId, '🧭 ' + summary.slice(0, 300)); } catch (e) {}
    }
    renderSummaryCard(summary);
  }

  /* ---------- رندر کارت مربی (dismissible) ---------- */
  function renderMentorCard(question, localMsg, aiMsg) {
    const box = $('mentorCard');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = `
      <div class="coachhead">
        <b>${t('men.title')}</b>
        <button class="mini" id="menClose">✕</button>
      </div>
      ${localMsg ? `<p class="hint">${localMsg}</p>` : ''}
      ${aiMsg ? `<p>${aiMsg.replace(/\n/g, '<br>')}</p>` : ''}
      ${question ? `<p>${question}</p>` : ''}
      ${sess ? `
        <div class="chatrow">
          <input id="menInput" type="text" placeholder="${t('men.answerPh')}">
          <button id="menSend" class="rp">➤</button>
        </div>` : ''}`;
    $('menClose').onclick = () => { box.hidden = true; };
    if (sess) {
      const send = () => {
        const inp = $('menInput');
        const t = inp.value.trim();
        if (!t) return;
        inp.value = '';
        answer(t);
      };
      $('menSend').onclick = send;
      $('menInput').addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
      $('menInput').focus();
    }
  }

  function renderSummaryCard(summary) {
    const box = $('mentorCard');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = `
      <div class="coachhead"><b>${t('men.reviewDone')}</b><button class="mini" id="menClose2">✕</button></div>
      <div class="aitext">${summary.replace(/\n/g, '<br>')}</div>
      <p class="hint">${t('men.savedHint')}</p>`;
    $('menClose2').onclick = () => { box.hidden = true; };
  }

  /* ================= درس شخصی (خطای تکراری) ================= */
  const LESSON_TEMPLATES = {
    revenge: {t: 'درس: انتقام‌گیری', body: 'ورودِ فوری بعد از ضرر یعنی تصمیم از سیستم نیامده. قاعدهٔ پیشنهادی: بعد از هر استاپ، حداقل ۳ کندل صبر کن و فقط با الگوی خودت وارد شو. تمرین: دو جلسه، بعد از هر ضرر یک توقفِ اجباری بزن و فقط زمانی معامله کن که الگو کامل شده باشد.'},
    stopMoved: {t: 'درس: احترام به استاپ', body: 'ضررِ بیش از ۱R یعنی استاپ جابه‌جا شده یا کلوز دیر بوده. استاپ خطِ باطل‌شدن ایده است؛ بزرگ‌تر کردنش فقط سایزِ ضرر را بزرگ می‌کند. تمرین: سه معاملهٔ بعدی را با «استاپِ قفل‌شده» انجام بده — بعد از ورود جابه‌جا نکن.'},
    earlyProfit: {t: 'درس: خروج زودهنگام', body: 'بستن سود قبل از TP باعث می‌شود RR واقعی زیر برنامه برود؛ حتی با بردهای زیاد، امید ریاضی می‌شکند. تمرین: در دو معاملهٔ بعدی، بعد از ورود دست از چارت بردار تا TP یا SL بخورد.'},
    lateLoss: {t: 'درس: خروج دیرهنگام از ضرر', body: 'بستن دستیِ ضرر بدون استاپ یعنی امیدِ برگشت جای سیستم نشسته. تمرین: استاپ را همیشه از قبل ثبت کن و اجازه بده کارش را بکند.'},
    oversize: {t: 'درس: سایز', body: 'چند معامله خارج از سقف ریسک پلن بودند. سایز بزرگ‌تر حس بهتری می‌دهد اما کشش افت را چند برابر می‌کند. تمرین: یک هفته کامل فقط با سقف پلن معامله کن.'},
    earlyEntry: {t: 'درس: ورود زود', body: 'استاپ‌های خیلی تنگ نشانهٔ ورود وسطِ نوسان است. صبر کن قیمت به سطح برسد؛ ورود از سطح، استاپ پهن‌تر و سایز منطقی‌تر می‌دهد.'},
    counterTrend: {t: 'درس: ورود خلاف روند', body: 'خلاف روندِ تایم‌فریم بالاتر معامله کردن مجاز است اما فقط با تأییدِ بازگشت. آمار تو نشان می‌دهد بیشترِ این ورودها نتیجهٔ خوبی نداشته‌اند.'},
    noReason: {t: 'درس: ثبت دلیل', body: 'چند معامله بدون دلیلِ ثبت‌شده بودند. دفترچه وقتی آینه است که دلیل هر ورود یک‌خطی نوشته شده باشد. تمرین: از معاملهٔ بعد، قبل از کلیکِ ورود دلیل را بنویس.'},
  };

  function checkLessonOffer() {
    if (!Settings.get('mentor.autoLessons') && !Settings.get('coach.mistakeTags')) return;
    const hist = (typeof Trade !== 'undefined') ? Trade.wallet.history : [];
    if (hist.length < (Settings.get('coach.mistakeM') || 15)) return;
    const tagged = (typeof Mistakes !== 'undefined') ? Mistakes.classifyAll(hist, {revengeMin: 15}) : [];
    const reps = (typeof Mistakes !== 'undefined') ? Mistakes.repeatedMistakes(tagged, Settings.get('coach.mistakeN') || 3, Settings.get('coach.mistakeM') || 15) : [];
    if (!reps.length) return;
    const top = reps[0];
    const chip = $('lessonChip');
    if (!chip) return;
    chip.hidden = false;
    const topName = (typeof I18n !== 'undefined' && I18n.lang === 'en') ? t('mistake.' + top.id) : (top.fa || top.id);
    chip.innerHTML = `${tfmt('men.lessonFor', {n: topName, c: faNum(top.n)})} <button class="mini" id="lcOpen">${t('propView')}</button><button class="mini" id="lcClose">✕</button>`;
    $('lcClose').onclick = () => { chip.hidden = true; };
    $('lcOpen').onclick = async () => {
      let les = LESSON_TEMPLATES[top.id];
      if (hasKey()) {
        try {
          les = {t: tfmt('men.personalLesson', {n: topName}), body: await AI.chatRequest({
            model: AI.model(),
            messages: [
              {role: 'system', content: 'یک درس کوتاه و عملی معامله‌گری به فارسی بنویس: ۵–۷ جمله، با یک تمرین مشخص. بدون مقدمه و تعارف.'},
              {role: 'user', content: `خطای تکرارشونده کاربر: ${top.fa} — ${faNum(top.n)} بار در ${faNum(Settings.get('coach.mistakeM') || 15)} معاملهٔ اخیر. نمونه‌های واقعی (بدون هویت): ${tagged.filter(x => x.tags.includes(top.id)).slice(0, 3).map(x => `R=${(x.r || 0).toFixed(1)}`).join('، ')}`},
            ],
            temperature: 0.5,
          })};
        } catch (e) { /* قالب محلی */ }
      }
      const m = $('modal'), box = $('modalBox');
      box.innerHTML = `<h3>${les.t}</h3><div class="lessonbody">${les.body.replace(/\n/g, '<br>')}</div>
        <div class="mbtns"><button id="lesOk" class="bigbtn up">${t('gotIt')}</button></div>`;
      m.hidden = false;
      $('lesOk').onclick = () => { m.hidden = true; };
    };
  }

  /* ================= نمره‌دهی تمرین‌ها ================= */

  /* سطوح رسم‌شده: مختصات + دادهٔ نزدیک می‌رود؛ اسکرین‌شات نمی‌رویم */
  async function gradeLevels() {
    if (!Settings.get('mentor.gradeLevels')) { toast(t('men.gradeOff')); return; }
    const drawings = JSON.parse(localStorage.getItem('tr-drawings') || '[]')
      .filter(d => d.sym === (typeof App !== 'undefined' ? App.currentSym() : ''));
    if (!drawings.length) { toast(t('men.drawFirst')); return; }
    let out;
    if (hasKey()) {
      try {
        out = await AI.chatRequest({
          model: AI.model(),
          messages: [
            {role: 'system', content: 'تو مدرس تکنیکال هستی. سطوحی که کاربر رسم کرده را از نظر منطقِ «تماس قبلی/واکنش» نمرهٔ ۰ تا ۱۰ بده. پاسخ: نمره، یک دلیل، یک بهبود — سه خط فارسی.'},
            {role: 'user', content: `سطوح رسم‌شده (قیمت): ${drawings.map(d => fmtPrice(d.p1.price, 2)).join('، ')}\nقیمت جاری: ${fmtPrice(typeof App !== 'undefined' ? App.currentPrice() : 0, 2)}`},
          ],
          temperature: 0.3,
        });
      } catch (e) { out = null; }
    }
    if (!out) {
      const n = drawings.length;
      out = `${tfmt('men.localGrade', {n: faNum(Math.min(10, 4 + n))})}\n${tfmt('men.gReason', {v: faNum(n)})}\n${t('men.gImprove')}`;
    }
    showGrade(t('men.gradeLevelsT'), out);
  }

  async function gradeGuess(guessInfo) {
    if (!Settings.get('mentor.gradeGuess')) return null;
    let out;
    if (hasKey()) {
      try {
        out = await AI.chatRequest({
          model: AI.model(),
          messages: [
            {role: 'system', content: 'مدرس معامله‌گری هستی. توضیحِ کاربر برای یک پیش‌بینی را نمرهٔ ۰ تا ۱۰ بده: آیا دلیل ساختاری دارد یا احساسی است؟ پاسخ: نمره، یک دلیل، یک بهبود — سه خط فارسی.'},
            {role: 'user', content: `نتیجه: ${guessInfo.win ? t('men.winW') : t('men.lossW')} (${faNum((guessInfo.r || 0).toFixed(1))}R)\nتوضیح کاربر: ${guessInfo.reason || t('men.noReason')}`},
          ],
          temperature: 0.3,
        });
      } catch (e) { out = null; }
    }
    if (!out) {
      const r = guessInfo.r || 0;
      out = `${tfmt('men.localGrade', {n: faNum(r > 0 ? 6 : 4)})}\n${tfmt('men.ggReason', {v: r > 0 ? t('men.ggWhyWin') : t('men.ggWhyLoss')})}\n${tfmt('men.ggImprove', {v: guessInfo.reason ? t('men.ggImproveA') : t('men.ggImproveB')})}`;
    }
    showGrade(t('men.gradeGuessT'), out);
    return out;
  }

  function showGrade(title, text) {
    const m = $('modal'), box = $('modalBox');
    box.innerHTML = `<h3>${title}</h3><div class="aitext">${text.replace(/\n/g, '<br>')}</div>
      <div class="mbtns"><button id="grOk" class="bigbtn up">${t('ok')}</button></div>`;
    m.hidden = false;
    $('grOk').onclick = () => { m.hidden = true; };
  }

  function init() {
    load();
    const btn = $('btnMentor');
    if (btn) btn.addEventListener('click', startSession);
    checkLessonOffer();
  }

  return {init, startSession, answer, pickTrade, questionFor, localFeedback,
          checkLessonOffer, gradeLevels, gradeGuess,
          get sess() { return sess; }, get sessions() { return sessions; }};
})();
