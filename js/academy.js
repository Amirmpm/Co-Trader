/* academy.js — آموزش: درس‌نامهٔ ساخت‌یافته + نکتهٔ کوتاهِ در-چارت + برنامهٔ تمرین روزانه
   قاعدهٔ «no nagging»: نکته‌ها محو می‌شوند و با تغییر تم عوض می‌شوند؛ هرگز مسیر را نمی‌بندند */
'use strict';

const Academy = (() => {
  const $ = id => document.getElementById(id);

  /* ---------- درس‌نامه (به ترتیب مسیر یادگیری) ---------- */
  const LESSONS = [
    {id: 'risk', t: '۱. ریسک قبل از ورود', body:
      'قانون اول: مقدار پولی که در خطر است را قبل از ورود انتخاب کن، نه سایز لات را. این برنامه ریسک٪ را از موجودی می‌گیرد و سایز = ریسک$ ÷ فاصلهٔ تا استاپ. یعنی با هر فاصلهٔ استاپی، ضررت همیشه همان درصدِ تعیین‌شده است. تمرین: ۵ معاملهٔ پشت‌هم با ۱٪ ریسک — چقدر موجودی تغییر کرد؟'},
    {id: 'sl', t: '۲. حد ضرر در جای درست', body:
      'استاپ جایی است که «ایده باطل می‌شود»، نه جایی که فقط ارزان‌تر است. ابزار ▲/▼ روی چارت را امتحان کن: کلیک = محل باطل‌شدن ایده. اگر استاپت مدام خورده می‌شود، مشکل ورود است نه استاپ — دیر یا در نقطهٔ شلوغ وارد می‌شوی.'},
    {id: 'rr', t: '۳. نسبت ریسک به ریوارد (RR)', body:
      'RR = فاصلهٔ هدف ÷ فاصلهٔ استاپ. با RR ثابت ۲، حتی با ۴۰٪ برد هم سودآوری. آمار «جمع R» در تب تاریخچه را ببین: معاملهٔ خوب یعنی جمعِ R مثبت، نه تعداد برد بیشتر. تمرین: در حالت حدس ۱۰ راند با RR=۲ بزن و میانگین R را ببین.'},
    {id: 'trend', t: '۴. روند و ساختار', body:
      'ساختار = توالی سقف‌ها و کف‌ها. سقفِ بالاتر + کفِ بالاتر = صعودی. ساده نگه‌دار: با جهتِ EMA20/50 (در تب تحلیل محلی هست) معامله کن و خلافش فقط برای بازگشتِ تأییدشده. خط روند با ابزار «خط نیمه‌محدود» بکش؛ شکستِ بسته‌شده معتبرتر از تلنگر است.'},
    {id: 'levels', t: '۵. حمایت و مقاومت', body:
      'سطح جایی است که قیمت قبلاً واکنش نشان داده. با ابزار «خط افقی» سقف‌ها/کف‌های برگشتی را علامت بزن. هرچه دست‌خوردگی بیشتر، سطح معتبرتر. ورودِ خوب = نزدیک سطح، استاپ = پشتِ سطح، هدف = سطح بعدی.'},
    {id: 'candles', t: '۶. کندل‌شناسی کاربردی', body:
      'کندل‌ها برخورد خریدار/فروشنده‌اند. کلوزِ قوی نزدیک سقف = کنترل خریدار؛ دمِ بلند پایین = ردشدنِ قیمت پایین. یک کندل هیچ‌وقت دلیل ورود نیست — تماس با سطح + کندل تأیید = ورود. در دریل «الگو» این‌ها را تمرین می‌کنی.'},
    {id: 'position', t: '۷. سایز و اهرم واقعی', body:
      'در فارکس، «لات» واحد استاندارد است. برنامه سایز را خودکار می‌دهد؛ اگر ریسک ثابت بماند، سایز با فاصلهٔ استاپ رابطهٔ عکس دارد: استاپ تنگ → سایز بزرگ. هرگز برای «سایز بزرگ‌تر» استاپ را تنگ نکن — به جایش RR یا کیفیت ورود را بالا ببر.'},
    {id: 'journal', t: '۸. دفترچه، آینهٔ تو', body:
      'در تب «دفترچه» منحنی ارزش حساب و تفکیک بر اساس نماد/جهت/نتیجه را ببین. اغلب یک نماد یا یک ساعتِ مشخص، کل ضررها را می‌سازد. روی هر معاملهٔ بسته‌شده یادداشت بنویس؛ بعد از ۲۰ معامله الگوهای خودت را خواهی دید.'},
    {id: 'discipline', t: '۹. نظم و تیلت', body:
      'تیلت = ادامه دادن برای «پس گرفتن پول». نشانه‌ها: بزرگ‌کردن ریسک بعد از ضرر، معاملهٔ خارج از برنامه، حذف استاپ. محدودیت‌های روزانه (حد ضرر/هدف) را فعال نگه دار. بعد از ۲ ضرر پیاپی، فاصله بینداز — برنامه خودش هشدار می‌دهد.'},
    {id: 'system', t: '۱۰. سیستم و بک‌تست', body:
      'سیستم = شرایط ورود + محل استاپ + هدف + قوانین مدیریت. با «جلسهٔ رندوم» صد معاملهٔ تمرینی اجرا کن و آمار R را ببین؛ بدون آمار، قضاوت دربارهٔ سیستم تصادفی است. برنامهٔ معاملاتی را در تب مربی بنویس و به آن پایبند بمان.'},
    {id: 'prob', t: '۱۱. پنج حقیقت بازار', body:
      'برگرفته از «معامله‌گری در منطقه» (مارک داگلاس، فصل ۷): ۱) هر چیزی ممکن است رخ دهد. ۲) برای سود کردن لازم نیست بدانی بعد چه می‌شود. ۳) برد و باختِ هر لبه، توزیعِ تصادفی دارد — از ۲۰ معاملهٔ بعدی می‌دانی چندتا برد است، ولی ترتیبشان را نه. ۴) لبه یعنی فقط «احتمال بالاتر»، نه قطعیت. ۵) هر لحظهٔ بازار یکتاست. تمرین: با همین باور، ۱۰ معامله با ریسک ثابت ۱٪ بزن و بدون قضاوتِ تک‌تک، فقط جمع R را ببین.'},
    {id: 'edge', t: '۱۲. معامله‌گری، بازی اعداد است', body:
      'برگرفته از «معامله‌گری در منطقه» (فصل‌های ۷ و ۸): وقتی باور کنی معامله فقط بازیِ احتمال است، «درست/غلط بودن» معنایش را از دست می‌دهد و انتظاراتت با واقعیت بازار هماهنگ می‌شود. هر ضرر تو را یک قدم به برد بعدی نزدیک‌تر می‌کند — اگر لبه‌ات امید ریاضی مثبت داشته باشد. مسئولیت نتیجه ۱۰۰٪ با توست: بازار نه دشمن است نه دوست؛ فقط فرصت می‌دهد. تمرین: سه برد/باخت پیاپی را بدون تغییر ریسک تحمل کن و حس‌وحالت را در دفترچه بنویس.'},
    {id: 'cycle', t: '۱۳. چرخهٔ بازار و اردرگذاری', body:
      'برگرفته از جزوهٔ پرایس‌اکشن پورصمدی: بازار چرخه دارد — انباشت (رنجِ کم‌نوسان)، راند (حرکتِ جهت‌دار)، توزیع، تخلیه. بیشترِ پول در «راند» ساخته می‌شود؛ در انباشت، شکست‌های جعلی زیاد است. اردرها: بازار (اجرای فوری)، محدود (ورود در قیمت بهتر، مثل ورود از سطح)، استاپ (فعال‌شدن بعد از شکست). تمرین: در ریپلی فقط فاز راند را معامله کن — انباشت را فقط تماشا کن و با خط افقی مرزش را علامت بزن.'},
    {id: 'pa', t: '۱۴. پرایس‌اکشن: تایم‌فریم و الگو', body:
      'برگرفته از جزوهٔ پرایس‌اکشن پورصمدی: جهت را از تایم‌فریم بالاتر بگیر، ورود را در تایم‌فریم پایین‌تر. الگوها (دوقلو، مثلث، گوه، پرچم) «مکث» بازارند نه سیگنال ورود — ورود با شکستِ تثبیت‌شده + برگشتِ تأییدی (پولبک) است. در روندهای خیلی تند، خلاف جهت وارد نشو و روی اسپایک (هیجان) کانال نکش. تمرین: در حالت حدس، قبل از کلیک، جهت تایم‌فریم بالاتر را حدس بزن و بعد نتیجه را با واقعیت مقایسه کن.'},
  ];

  /* ---------- نکته‌های در-چارت (تم‌محور، محو می‌شوند) ---------- */
  const TIPS = {
    trend:   ['ساختار را با سقف/کف‌ها بخوان، نه با رنگ کندل‌ها', 'خلاف روند؟ فقط با تأیید شکست و تثبیت'],
    levels:  ['نزدیک سطح معتبر وارد شو، پشتِ آن استاپ بگذار', 'هر تماسِ بیشتر با سطح، آن را معتبرتر می‌کند'],
    candles: ['کلوز نزدیک سقف/کف = کنترل آن سمت', 'کندلِ تنها دلیل ورود نیست؛ تماس با سطح + تأیید'],
    volatility: ['نوسان بالا → فاصلهٔ استاپ بزرگ‌تر، سایز خودکار کوچک‌تر', 'بعد از انفجار نوسان، تعقیبِ حرکت معمولاً دیر است'],
    speed:   ['کندل‌های سریع‌پشت‌هم = هیجانی؛ صبر برای تنفس بازار', 'ورود در وسط حرکت بزرگ = بدترین RR'],
  };

  let cur = 0, lastCandle = 0, curTheme = null, tipHide = null;

  function pickTheme(rows, idx) {
    const look = Math.min(30, idx);
    let range = 0, body = 0;
    for (let i = idx - look + 1; i <= idx; i++) {
      if (i < 1) continue;
      range += rows[i][2] - rows[i][3];
      body += Math.abs(rows[i][4] - rows[i][1]);
    }
    const bodyRatio = range > 0 ? body / range : 0.5;
    if (bodyRatio < 0.35) return 'candles';
    if (range / look / rows[idx][4] > 0.012) return 'volatility';
    if (look >= 3) {
      const [, , h1, , c1] = rows[idx - 2], [, , h2, , c2] = rows[idx - 1], [, , h3, , c3] = rows[idx];
      if (c1 > c2 && c2 > c3 && h1 < h2 && h2 < h3) return 'speed';
      if (c1 < c2 && c2 < c3 && h1 > h2 && h2 > h3) return 'speed';
    }
    return Math.random() < 0.5 ? 'trend' : 'levels';
  }

  /* هر «tipsEvery» کندل، یک نکتهٔ کوتاه پایین چارت — بعد محو */
  const handler = {
    draw(api) {
      if (!Settings.get('academy.tips')) return;
      const every = +Settings.get('academy.tipsEvery') || 0;
      if (!every) return;
      const rows = api.rows();
      if (!rows.length) return;
      if (api.endIndex() !== lastCandle) {
        lastCandle = api.endIndex();
        cur++;
        if (cur % every === 0 || !curTheme) {
          curTheme = pickTheme(rows, api.endIndex());
          const list = TIPS[curTheme] || TIPS.trend;
          curTip = list[Math.floor(Math.random() * list.length)];
          tipHide = null;
          if (typeof Chart !== 'undefined') Chart.dirty();
        }
      }
      if (!curTip) return;
      const ctx = api.ctx;
      ctx.save();
      ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      const w = ctx.measureText(curTip).width + 26;
      const x = (api.plot.l + api.plot.r) / 2, y = api.plot.b - 8;
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = 'rgba(16,24,34,.85)';
      ctx.strokeStyle = 'rgba(255,255,255,.14)';
      ctx.beginPath(); ctx.roundRect(x - w / 2, y - 22, w, 24, 12); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(190,200,220,.95)';
      ctx.fillText('🎓 ' + curTip, x, y - 5);
      ctx.restore();
    },
  };

  let curTip = null;

  /* ---------- برنامهٔ تمرین روزانه (خودش پیشرفت را چک می‌کند) ---------- */
  const PLAN = [
    {id: 'journal', fa: 'دفترچهٔ امروز را باز کن', target: 1,
     hint: 'یک نگاه به منحنی و تفکیک‌ها'},
    {id: 'guess', fa: '۲ راند حدس با RR ثابت', target: 2,
     hint: 'حالت حدس — تمرینِ بدون ترس'},
    {id: 'trades', fa: '۲ معاملهٔ ریپلی فقط با الگوی خودت', target: 2,
     hint: 'مثلاً برگشتی از سطح، با استاپ پشتِ آن'},
    {id: 'note', fa: 'روی هر معامله یک خط یادداشت بنویس', target: 1,
     hint: 'دفترچهٔ متنی، آینهٔ تو است'},
  ];
  let dayKeySeen = null;
  let progress = {};      /* {journal: n, guess: n, trades: n, note: n} */

  function ensureDay() {
    const k = Journal.dayKey(Date.now());
    if (dayKeySeen !== k) { dayKeySeen = k; progress = {}; try { localStorage.setItem('tr-plan-day', k); } catch (e) {} }
  }
  function bump(what, n = 1) {
    ensureDay();
    progress[what] = (progress[what] || 0) + n;
    try { localStorage.setItem('tr-plan-progress', JSON.stringify(progress)); } catch (e) {}
  }
  function loadProgress() {
    ensureDay();
    try {
      if (localStorage.getItem('tr-plan-day') === dayKeySeen)
        progress = JSON.parse(localStorage.getItem('tr-plan-progress') || '{}') || {};
    } catch (e) { progress = {}; }
  }

  /* نمایش زبانی: fa بدون تغییر می‌ماند (سازگاری تست)؛ en از دیکشنری رابط */
  const PLAN_KEYS = {
    journal: ['aca.plan.journal', 'aca.plan.journalH'],
    guess: ['aca.plan.guess', 'aca.plan.guessH'],
    trades: ['aca.plan.trades', 'aca.plan.tradesH'],
    note: ['aca.plan.note', 'aca.plan.noteH'],
  };
  const planDisp = p => (typeof I18n !== 'undefined' && I18n.lang === 'en' && PLAN_KEYS[p.id])
    ? t(PLAN_KEYS[p.id][0]) : p.fa;
  const planHint = p => (typeof I18n !== 'undefined' && I18n.lang === 'en' && PLAN_KEYS[p.id])
    ? t(PLAN_KEYS[p.id][1]) : p.hint;
  function todayPlan() {
    ensureDay();
    return PLAN.map(p => {
      const n = Math.min(progress[p.id] || 0, p.target);
      return {id: p.id, fa: p.fa, hint: p.hint, target: p.target, done: n, ok: n >= p.target,
        disp: planDisp(p), dispHint: planHint(p)};
    });
  }
  function planText() {
    return todayPlan().map(p => {
      const lbl = (typeof I18n !== 'undefined' && I18n.lang === 'en' && PLAN_KEYS[p.id]) ? p.disp : p.fa;
      const h = (typeof I18n !== 'undefined' && I18n.lang === 'en' && PLAN_KEYS[p.id]) ? p.dispHint : p.hint;
      return `${p.ok ? '✅' : '⬜'} ${lbl} (${faNum(p.done)}/${faNum(p.target)}) — ${h}`;
    }).join('\n');
  }
  function planPct() {
    const items = todayPlan();
    return items.length ? items.filter(p => p.ok).length / items.length : 0;
  }

  function showPlanModal() {
    const m = $('modal'), box = $('modalBox');
    const pct = planPct();
    box.innerHTML = `
      <h3>${t('aca.dayPlanT')}</h3>
      <div class="planprog"><div style="width:${Math.round(pct * 100)}%"></div></div>
      <pre class="planpre">${planText()}</pre>
      <p class="hint">${t('aca.dayPlanHint')}</p>
      <div class="mbtns"><button id="plDayOk" class="bigbtn up">${t('ok')}</button></div>`;
    m.hidden = false;
    $('plDayOk').onclick = () => { m.hidden = true; };
  }

  /* ---------- رندر درس‌نامه ---------- */
  function renderLessons() {
    const el = $('lessonList');
    if (!el) return;
    el.innerHTML = LESSONS.map((l, i) => `
      <details class="lesson"${i === 0 ? ' open' : ''}>
        <summary>${l.t}</summary>
        <div class="lessonbody">${l.body}</div>
      </details>`).join('');
  }

  function init() {
    renderLessons();
    loadProgress();
    const btn = $('btnDayPlan');
    if (btn) {
      btn.hidden = !Settings.get('academy.dailyPlan');
      btn.addEventListener('click', showPlanModal);
    }
  }

  function _testReset() {
    cur = 0; lastCandle = 0; curTheme = null; curTip = null;
    dayKeySeen = null; progress = {};
  }

  return {init, LESSONS, TIPS, handler, bump, todayPlan, planText, planPct, loadProgress, _testReset};
})();
