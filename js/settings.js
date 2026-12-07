/* settings.js — مخزن پیکربندی: هر قابلیتِ جدید از اینجا خوانده می‌شود
   ذخیره در localStorage با کلید tr-settings-v1، قالب namespace.feature.key
   قاعدهٔ طراحی: همه‌چیز از تنظیمات قابل‌تغییر، هیچ‌چیز مزاحم نیست (no nagging)
   هر کلید: مقدار پیش‌فرض + برچسب fa/en + گروه بخش (برای صفحهٔ تمام‌صفحهٔ تنظیمات) */
'use strict';

const Settings = (() => {
  const KEY = 'tr-settings-v1';

  const DEFS = {
    /* ---- coach ---- */
    'coach.enabled':            {v: true, grp: 'coach', fa: 'مرور خودکار معامله', en: 'Auto trade review'},
    'coach.plan.minRR':         {v: 1.5, grp: 'coach', fa: 'برنامه: حداقل RR', en: 'Plan: minimum RR'},
    'coach.plan.maxRiskPct':    {v: 2,   grp: 'coach', fa: 'برنامه: حداکثر ریسک ٪', en: 'Plan: max risk %'},
    'coach.plan.maxTradesDay':  {v: 3,   grp: 'coach', fa: 'برنامه: حداکثر معامله در روز', en: 'Plan: max trades per day'},
    'coach.plan.symbolWhitelist': {v: '', grp: 'coach', fa: 'برنامه: نمادهای مجاز (با کاما، خالی = همه)', en: 'Plan: allowed symbols (comma, empty = all)'},
    'coach.plan.notes':         {v: '',  grp: 'coach', fa: 'برنامه: یادداشت شخصی', en: 'Plan: personal note'},
    'coach.mistakeTags':        {v: true, grp: 'coach', fa: 'برچسب‌گذاری خودکار خطاهای معامله', en: 'Auto-tag trading mistakes'},
    'coach.mistakeN':           {v: 3, grp: 'coach', fa: 'درس شخصی: حداقل تکرار خطا', en: 'Personal lesson: min mistake repeats'},
    'coach.mistakeM':           {v: 15, grp: 'coach', fa: 'درس شخصی: در پنجرهٔ این تعداد معاملهٔ آخر', en: 'Personal lesson: within last N trades'},
    /* ---- guardrails ---- */
    'guard.mode':               {v: 'warn', grp: 'guard', fa: 'حالت محدودیت‌ها', en: 'Guard mode'},
    'guard.dailyLossPct':       {v: 3,  grp: 'guard', fa: 'حداکثر افت روزانه ٪', en: 'Max daily loss %'},
    'guard.dailyTargetPct':     {v: 2,  grp: 'guard', fa: 'هدف سود روزانه ٪ (پیشنهاد توقف)', en: 'Daily profit target % (suggest stop)'},
    'guard.tiltOn':             {v: true, grp: 'guard', fa: 'تشخیص تیلت (پیشروی سریع پس از ضرر)', en: 'Tilt detection (revenge trading after loss)'},
    /* ---- journal ---- */
    'journal.showEquityCurve':  {v: true, grp: 'journal', fa: 'نمایش نمودار ارزش حساب', en: 'Show equity curve'},
    'journal.showHeatmap':      {v: true, grp: 'journal', fa: 'دفترچه: نقشهٔ حرارتی ساعتها و نمادها', en: 'Journal: hour & symbol heatmap'},
    'journal.showMonteCarlo':   {v: true, grp: 'journal', fa: 'دفترچه: مونت‌کارلو و بنچمارک خرید-و-نگه‌داشتن', en: 'Journal: Monte-Carlo & buy-and-hold benchmark'},
    /* ---- academy ---- */
    'academy.tips':             {v: true, grp: 'academy', fa: 'نکته‌های کوتاه آموختی روی چارت', en: 'Short learn-as-you-go tips on chart'},
    'academy.tipsEvery':        {v: 8,  grp: 'academy', fa: 'هر چند کندل یک نکته (۰ = خاموش)', en: 'Tip every N candles (0 = off)'},
    'academy.dailyPlan':        {v: true, grp: 'academy', fa: 'برنامهٔ تمرین روزانه', en: 'Daily practice plan'},
    'academy.moodCheck':        {v: true, grp: 'academy', fa: 'ثبت حال قبل از شروع جلسه (اختیاری)', en: 'Mood check before session (optional)'},
    'academy.streakStrict':     {v: false, grp: 'academy', fa: 'تقویم تمرین: حالت سخت‌گیرانه (یک روز تعطیلی، رشته را صفر می‌کند)', en: 'Practice calendar: strict (one missed day resets streak)'},
    'academy.blocks':           {v: '10,30,10', grp: 'academy', fa: 'برنامهٔ تمرین: دقیقهٔ هر بلوک (دریل/ریپلی/مرور)', en: 'Practice plan: minutes per block (drill/replay/review)'},
    /* ---- drills ---- */
    'drills.levelTolAtr':       {v: 0.45, grp: 'drills', fa: 'دریل سطح: تلورانس کلیک بر حسب ATR', en: 'Level drill: click tolerance in ATR'},
    /* ---- guess ---- */
    'guess.speedMs':            {v: 700, grp: 'guess', fa: 'حدس: سرعت پیشروی (میلی‌ثانیه)', en: 'Guess: advance speed (ms)'},
    /* ---- هزینه‌های واقعی (costs) ---- */
    'costs.enabled':            {v: true, grp: 'costs', fa: 'هزینه‌های واقعی: اسپرد، لغزش و کارمزد نگهداری', en: 'Real costs: spread, slippage & funding'},
    'costs.slippageBps':        {v: 2,  grp: 'costs', fa: 'حداکثر لغزش ورود بازار (نقطهٔ اساس؛ ۱ نقطه = ۰.۰۱٪)', en: 'Max market-entry slippage (bps; 1bp = 0.01%)'},
    'costs.spreadTable':        {v: 'BTCUSDT:2, ETHUSDT:2.5, PAXGUSDT:0.8, EURUSDT:0.1, GC=F:1, CL=F:1.5',
                                 grp: 'costs', fa: 'اسپرد هر نماد (نقطهٔ اساس، با کاما: نماد:مقدار)', en: 'Spread per symbol (bps, comma list: SYM:value)'},
    'costs.fundBpsPerDay':      {v: 1,  grp: 'costs', fa: 'هزینهٔ نگهداری پوزیشن اهرمی (نقطهٔ اساس در روز)', en: 'Leveraged position funding (bps per day)'},
    /* ---- مهارت‌ها (skills) ---- */
    'skills.enabled':           {v: true, grp: 'skills', fa: 'سیستم مهارت: رادار، سطح‌بندی و ارزشیابی', en: 'Skill system: radar, tiers & assessment'},
    'skills.assessmentDone':    {v: false, grp: 'skills', fa: 'ارزشیابی اولیه انجام شد', en: 'Initial assessment done'},
    /* ---- چالش پراپ (prop) ---- */
    'prop.enabled':             {v: true, grp: 'prop', fa: 'چالش پراپ (شبیه‌سازی FTMO)', en: 'Prop challenge (FTMO simulation)'},
    'prop.accountSize':         {v: 10000, grp: 'prop', fa: 'چالش: حجم حساب (دلار)', en: 'Challenge: account size (USD)'},
    'prop.maxTotalDDPct':       {v: 10, grp: 'prop', fa: 'چالش: حداکثر افت کل ٪', en: 'Challenge: max total DD %'},
    'prop.maxDailyLossPct':     {v: 5, grp: 'prop', fa: 'چالش: حداکثر ضرر روزانه ٪', en: 'Challenge: max daily loss %'},
    'prop.target1Pct':          {v: 8, grp: 'prop', fa: 'چالش: هدف فاز ۱ ٪', en: 'Challenge: phase-1 target %'},
    'prop.target2Pct':          {v: 5, grp: 'prop', fa: 'چالش: هدف فاز ۲ ٪', en: 'Challenge: phase-2 target %'},
    'prop.minTradingDays':      {v: 5, grp: 'prop', fa: 'چالش: حداقل روزهای معاملاتی', en: 'Challenge: min trading days'},
    'prop.consistencyPct':      {v: 30, grp: 'prop', fa: 'چالش: قانون ثبات (سقف سهم یک روز از سود ٪)', en: 'Challenge: consistency rule (max day share of profit %)'},
    /* ---- نمادها و فرم معامله ---- */
    'symbols.disabled':         {v: '',  grp: 'symbols', fa: 'نمادهای غیرفعال (با کاما)', en: 'Disabled symbols (comma list)'},
    'trade.defaultRR':          {v: 2,   grp: 'trade', fa: 'فرم معامله: RR پیش‌فرض', en: 'Order form: default RR'},
    'trade.defaultSLPips':      {v: 0,   grp: 'trade', fa: 'فرم معامله: حد ضرر پیش‌فرض (پیپ؛ ۰ = خالی)', en: 'Order form: default SL (pips; 0 = blank)'},
    /* ---- بک‌تست ---- */
    'backtest.sessions':     {v: true,  grp: 'backtest', fa: 'کارت شروع و تاریخچهٔ ران‌های بک‌تست', en: 'Backtest start card & run history'},
    'backtest.autoFinish':   {v: true,  grp: 'backtest', fa: 'در پایان بازهٔ بک‌تست، فرم «ثبت نتیجه» باز شود', en: 'Open finish form when backtest window ends'},
    'backtest.softReminder': {v: true,  grp: 'backtest', fa: 'یادآوری نرمِ ثبت ران در بازهٔ آزاد (هر ۲۵۰ کندل)', en: 'Gentle save reminder in free window (every 250 bars)'},
    'backtest.restore':      {v: false, grp: 'backtest', fa: 'بازیابی موقعیت ریپلی هنگام باز شدن اپ', en: 'Restore replay position on launch'},
    /* ---- مربی AI ---- */
    'mentor.enabled':           {v: true, grp: 'mentor', fa: 'مربی گفتگویی هوش مصنوعی (نیازمند کلید AI)', en: 'AI conversational mentor (needs AI key)'},
    'mentor.gradeGuess':        {v: false, grp: 'mentor', fa: 'نمره‌دهی توضیحِ حدس‌ها با AI', en: 'Grade guess explanations with AI'},
    'mentor.gradeLevels':       {v: false, grp: 'mentor', fa: 'نمره‌دهی سطوحِ رسم‌شده با AI', en: 'Grade drawn levels with AI'},
    'mentor.autoLessons':       {v: true, grp: 'mentor', fa: 'درس شخصی خودکار برای خطاهای تکراری', en: 'Auto personal lessons for repeat mistakes'},
    /* ---- سرور/مدیریت ---- */
    'admin.autoBackup':         {v: true, grp: 'admin', fa: 'پشتیبان روزانهٔ خودکار روی سرور محلی (در اولین بازِ اپ)', en: 'Daily auto-backup on local server (first app open)'},
    /* ---- زبان رابط ---- */
    'ui.lang':                 {v: 'fa', grp: 'ui', fa: 'زبان رابط', en: 'Interface language'},
  };

  /* ترتیب نمایش گروه‌ها در صفحهٔ تنظیمات */
  const GROUPS = ['ui', 'coach', 'guard', 'trade', 'backtest', 'costs', 'journal',
                  'academy', 'drills', 'guess', 'skills', 'prop', 'mentor', 'symbols', 'admin'];

  const store = {};
  let dirtyUI = null;

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const obj = JSON.parse(raw);
        for (const k of Object.keys(obj)) if (k in DEFS) store[k] = obj[k];
      }
    } catch (e) {}
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {}
  }
  /* اسپرد نماد از جدول «نماد:مقدار، نماد:مقدار» — پیش‌فرض ۲ نقطهٔ اساس */
  function spreadBps(symKey) {
    const sym = (typeof SYMBOLS !== 'undefined' && SYMBOLS.find(s => s.key === symKey)?.sym) || symKey;
    const raw = String(get('costs.spreadTable') || '');
    for (const part of raw.split(/[,،]/)) {
      const [k, v] = part.split(':').map(x => x && x.trim());
      if (k && v && (k === symKey || k === sym)) { const n = parseFloat(v); if (isFinite(n) && n >= 0) return n; }
    }
    return 2;
  }

  function get(key) {
    return key in store ? store[key] : (DEFS[key] ? DEFS[key].v : undefined);
  }
  function set(key, val) {
    if (!(key in DEFS)) return undefined;
    store[key] = val;
    persist();
    if (dirtyUI) dirtyUI(key);
    return val;
  }

  /* فهرست کلیدها برای ساخت خودکار فرم تنظیمات */
  function entries() {
    return Object.keys(DEFS).map(k => [k, get(k), DEFS[k]]);
  }
  /* برچسب متناسب با زبان رابط (بدون I18n در تست‌ها → فارسی) */
  function label(key) {
    const d = DEFS[key];
    if (!d) return key;
    return (typeof I18n !== 'undefined' && I18n.lang === 'en' && d.en) ? d.en : d.fa;
  }
  /* گزینه‌های چندتایی چند کلید — برچسب‌های fa/en با کلید i18n یا متن مستقیم */
  const OPTIONS = {
    'guard.mode': [{v: 'warn', fa: 'هشدار', en: 'Warn'}, {v: 'block', fa: 'سخت‌گیرانه', en: 'Strict'}],
    'ui.lang':    [{v: 'fa', fa: 'فارسی', en: 'Persian'}, {v: 'en', fa: 'English', en: 'English'}],
  };
  function optionsOf(key) { return OPTIONS[key] || null; }
  function optionLabel(o) {
    return (typeof I18n !== 'undefined' && I18n.lang === 'en' && o.en) ? o.en : o.fa;
  }

  function init(ui) { load(); if (ui) dirtyUI = ui; }
  /* بارگذاری مجددِ ذخیره (برای خواندن ui.lang قبل از رندر اول) */
  function reload() { load(); }
  function _reset() { for (const k of Object.keys(store)) delete store[k]; }

  /* نماد فعال است؟ (پیش‌فرض همه فعال‌اند) */
  function symbolEnabled(symKey) {
    const dis = String(get('symbols.disabled') || '');
    return !dis.split(/[,،]/).map(s => s.trim()).filter(Boolean).includes(symKey);
  }
  function setSymbolEnabled(symKey, on) {
    const dis = String(get('symbols.disabled') || '').split(/[,،]/).map(s => s.trim()).filter(Boolean);
    const i = dis.indexOf(symKey);
    if (on && i >= 0) dis.splice(i, 1);
    if (!on && i < 0) dis.push(symKey);
    set('symbols.disabled', dis.join(','));
  }

  return {init, load: reload, get, set, entries, label, DEFS, GROUPS, OPTIONS, optionsOf, optionLabel,
          spreadBps, symbolEnabled, setSymbolEnabled, _reset};
})();
