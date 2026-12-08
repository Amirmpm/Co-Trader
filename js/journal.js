/* journal.js — دفترچهٔ معاملات: آمار، منحنی ارزش حساب، تفکیک‌ها، یادداشت، برون‌بری
   + تحلیل عمیق: نقشهٔ حرارتی، آمار پیشرفته، مونت‌کارلو، بنچمارک خرید-و-نگه‌داشتن، خطاها
   روزِ معاملاتی = از جلسهٔ ریپلی شروع می‌شود (ساعت واقعی؛ هر بار «جلسهٔ رندوم» یک روزِ تمرین است) */
'use strict';

const Journal = (() => {
  const NOTEKEY = 'tr-journal-notes';
  let notes = {};

  function loadNotes() {
    try { notes = JSON.parse(localStorage.getItem(NOTEKEY) || '{}') || {}; } catch (e) { notes = {}; }
  }
  function saveNotes() {
    try { localStorage.setItem(NOTEKEY, JSON.stringify(notes)); } catch (e) {}
  }

  /* ---------- محاسبات پایه ---------- */
  function stats(history) {
    const wins = history.filter(h => h.pnl >= 0);
    const losses = history.filter(h => h.pnl < 0);
    const pnl = history.reduce((s, h) => s + h.pnl, 0);
    const grossWin = wins.reduce((s, h) => s + h.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, h) => s + h.pnl, 0));
    const rs = history.map(h => h.r || 0);
    return {
      n: history.length,
      pnl,
      winRate: history.length ? wins.length / history.length : 0,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : 0),
      expectancy: history.length ? pnl / history.length : 0,
      expectancyR: history.length ? rs.reduce((a, b) => a + b, 0) / history.length : 0,
      bestR: rs.length ? Math.max(...rs) : 0,
      worstR: rs.length ? Math.min(...rs) : 0,
      maxWin: history.length ? Math.max(...history.map(h => h.pnl)) : 0,
      maxLoss: history.length ? Math.min(...history.map(h => h.pnl)) : 0,
    };
  }

  /* حداکثر افت سرمایه از بالاترین قله (بستگی به ترتیب معاملات دارد) */
  function maxDrawdown(history, startEquity) {
    let peak = startEquity, eq = startEquity, maxDD = 0;
    for (const h of [...history].reverse()) {   /* تاریخچه جدید→قدیم است */
      eq += h.pnl;
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? (peak - eq) / peak : 0;
      if (dd > maxDD) maxDD = dd;
    }
    return maxDD;
  }

  /* منحنی ارزش حساب: نقاط [i, equity] — از قدیم به جدید */
  function equityCurve(history, startEquity) {
    const pts = [[0, startEquity]];
    let eq = startEquity;
    for (const h of [...history].reverse()) {
      eq += h.pnl;
      pts.push([pts.length, eq]);
    }
    return pts;
  }

  /* تفکیک بر اساس کلید: بردها/ضررها/سود خالص/تعداد */
  function breakdown(history, keyFn) {
    const m = new Map();
    for (const h of history) {
      const k = keyFn(h) || '؟';
      const cur = m.get(k) || {key: k, n: 0, wins: 0, pnl: 0};
      cur.n++; if (h.pnl >= 0) cur.wins++; cur.pnl += h.pnl;
      m.set(k, cur);
    }
    return [...m.values()].sort((a, b) => b.pnl - a.pnl);
  }

  /* توزیع R: سطل‌های نیمه‌باز [−∞,−2) [−2,−1) [−1,0) [0,1) [1,2) [2,3) [3,+∞) */
  function rHistogram(history) {
    const edges = [-Infinity, -2, -1, 0, 1, 2, 3, Infinity];
    const counts = new Array(edges.length - 1).fill(0);
    for (const h of history) {
      const r = h.r || 0;
      let i = 0;
      while (i < edges.length - 2 && !(r >= edges[i] && r < edges[i + 1])) i++;
      counts[i]++;
    }
    return {edges, counts};
  }

  /* دنباله‌ها: طول هر رشتهٔ برد و باخت به ترتیب تاریخچه (قدیم → جدید)،
     به‌همراه بهترین رشتهٔ برد، بدترین رشتهٔ باخت و رشتهٔ فعلی */
  function streaks(history) {
    const seq = [...history].reverse();
    const winRuns = [], lossRuns = [];
    let curType = null, len = 0;
    for (const h of seq) {
      const t = h.pnl >= 0 ? 'w' : 'l';
      if (t === curType) len++;
      else {
        if (curType === 'w') winRuns.push(len);
        if (curType === 'l') lossRuns.push(len);
        curType = t; len = 1;
      }
    }
    if (curType === 'w') winRuns.push(len);
    if (curType === 'l') lossRuns.push(len);
    const best = winRuns.length ? Math.max(...winRuns) : 0;
    const worst = lossRuns.length ? Math.max(...lossRuns) : 0;
    const current = curType === 'w' ? len : -len;
    return {bestWin: best, worstLoss: worst, current, winRuns, lossRuns};
  }

  /* برچسب‌های تفکیک: fa ثابت می‌ماند (سازگاری)، نمایش با j.bd* + reasonLabel */
  const BREAKDOWNS = {
    sym:    {fa: 'نماد',    fn: h => h.symName},
    dir:    {fa: 'جهت',     fn: h => h.dir === 'long' ? 'لانگ' : 'شورت'},
    reason: {fa: 'نتیجه',   fn: h => h.reason},
  };
  function breakdownDispLabel(defKey, rawKey) {
    if (defKey === 'dir') return rawKey === 'لانگ' || rawKey === 'Long' ? t('j.longW')
      : rawKey === 'شورت' || rawKey === 'Short' ? t('j.shortW') : rawKey;
    if (defKey === 'reason') return reasonLabel(rawKey);
    if (defKey === 'sym' && typeof I18n !== 'undefined' && I18n.lang === 'en'
        && typeof SYMBOLS !== 'undefined') {
      /* rawKey ذخیره‌شده فارسی است → کلید نماد را پیدا و نام انگلیسی بده */
      const meta = SYMBOLS.find(s => s.name === rawKey || s.key === rawKey);
      if (meta) return I18n.symName(meta.key, rawKey);
    }
    return rawKey;
  }

  /* ---------- روزهای معاملاتی (برای دنبالهٔ بی‌ضرر و قوانین روزانه) ---------- */
  function byDay(history) {
    const m = new Map();
    for (const h of history) {
      const k = dayKey(h.ts);
      const cur = m.get(k) || {key: k, n: 0, pnl: 0, rs: 0};
      cur.n++; cur.pnl += h.pnl; cur.rs += (h.r || 0);
      m.set(k, cur);
    }
    return m;
  }
  function dayKey(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
  }

  /* ================= تحلیل عمیق (خالص و تست‌پذیر) ================= */

  /* حداکثر افت: عمق + مدت (تعداد معاملات زیر قله) — روی ترتیب قدیم→جدید */
  function drawdownStats(history, startEquity) {
    const seq = [...history].reverse();
    let peak = startEquity, eq = startEquity;
    let maxDepth = 0, maxDur = 0, curDur = 0, peakAt = 0;
    seq.forEach((h, i) => {
      eq += h.pnl;
      if (eq >= peak) { peak = eq; curDur = 0; peakAt = i; }
      else {
        curDur = i - peakAt;
        const dd = peak > 0 ? (peak - eq) / peak : 0;
        if (dd > maxDepth) maxDepth = dd;
        if (curDur > maxDur) maxDur = curDur;
      }
    });
    return {depth: maxDepth, duration: maxDur};
  }

  /* آمار پیشرفته: نرخ‌ها، بازیابی، سازگاری R (شبه‌شارپ) */
  function advancedStats(history, startEquity) {
    const st = stats(history);
    const dd = drawdownStats(history, startEquity);
    const rs = history.map(h => h.r || 0);
    const meanR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0;
    const sd = rs.length > 1
      ? Math.sqrt(rs.reduce((s, r) => s + (r - meanR) ** 2, 0) / (rs.length - 1)) : 0;
    const pnl = st.pnl;
    return {
      ...st,
      maxDD: dd.depth,
      maxDDBars: dd.duration,
      recoveryFactor: dd.depth > 0 ? (pnl / startEquity) / dd.depth : (pnl > 0 ? Infinity : 0),
      sharpeR: sd > 0 ? meanR / sd * Math.sqrt(Math.min(rs.length, 30)) : (meanR > 0 ? Infinity : 0),
      netPnl: pnl,
    };
  }

  /* مونت‌کارلو: بازچینی رشتهٔ معاملات کاربر — توزیع سود نهایی و بدترین افت */
  function monteCarlo(history, startEquity, runs = 1000) {
    if (!history.length) return {finals: [], dds: [], p5: 0, p50: 0, p95: 0, worstDD: 0};
    const pnls = history.map(h => h.pnl);
    const finals = [], dds = [];
    for (let k = 0; k < runs; k++) {
      /* Fisher-Yates با Math.random (توزیع مهم است نه ترتیب) */
      const arr = pnls.slice();
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      let eq = startEquity, peak = startEquity, dd = 0;
      for (const p of arr) {
        eq += p;
        if (eq > peak) peak = eq;
        const d = peak > 0 ? (peak - eq) / peak : 0;
        if (d > dd) dd = d;
      }
      finals.push(eq);
      dds.push(dd);
    }
    const pctile = (arr, p) => {
      const s = arr.slice().sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor(s.length * p))];
    };
    return {
      finals, dds,
      p5: pctile(finals, 0.05), p50: pctile(finals, 0.5), p95: pctile(finals, 0.95),
      worstDD: pctile(dds, 0.95),
    };
  }

  /* بنچمارک خرید-و-نگه‌داشتن: همان سرمایه، همان نماد(ها)، همان بازهٔ زمانی معاملات
     series: آرایهٔ [ts, close] از دادهٔ واقعی (قدیم→جدید)؛ می‌تواند یک نماد یا میانگین چند نماد باشد */
  function buyAndHold(series, tsFrom, tsTo, capital) {
    const inRange = series.filter(([t]) => t >= tsFrom && t <= tsTo);
    if (inRange.length < 2) return null;
    const p0 = inRange[0][1], p1 = inRange[inRange.length - 1][1];
    const ret = (p1 - p0) / p0;
    return {capital: capital * (1 + ret), ret};
  }

  /* ---------- نقشهٔ حرارتی (خالص) ---------- */
  /* گرید ساعت×روز: [day 0..6 (شنبه=0)][hour 0..23] → {n, pnl, wins} */
  function heatGrid(history) {
    const grid = Array.from({length: 7}, () => Array.from({length: 24}, () => ({n: 0, pnl: 0, wins: 0})));
    for (const h of history) {
      const d = new Date(h.ts || 0);
      const day = (d.getDay() + 1) % 7;   /* شنبه = 0 (تقویم ایرانی) */
      grid[day][d.getHours()].n++;
      grid[day][d.getHours()].pnl += h.pnl;
      if (h.pnl >= 0) grid[day][d.getHours()].wins++;
    }
    return grid;
  }
  function heatBySymbol(history) {
    /* key پایدار (کلید نماد) برای گروه‌بندی؛ disp نام نمایشی دوزبانه */
    const m = new Map();
    for (const h of history) {
      const kk = h.sym || h.symName || '؟';
      const cur = m.get(kk) || {key: kk, n: 0, pnl: 0, wins: 0};
      cur.n++; cur.pnl += h.pnl; if (h.pnl >= 0) cur.wins++;
      m.set(kk, cur);
    }
    return [...m.values()].map(r => Object.assign({}, r, {disp: heatSymDisp(r.key)}));
  }
  function heatSymDisp(key) {
    if (typeof I18n !== 'undefined' && I18n.lang === 'en' && typeof SYMBOLS !== 'undefined') {
      const meta = SYMBOLS.find(s => s.key === key || s.name === key);
      if (meta) return I18n.symName(meta.key, meta.name);
    }
    if (typeof SYMBOLS !== 'undefined') {
      const meta = SYMBOLS.find(s => s.key === key);
      if (meta) return meta.name;
    }
    return key;
  }
  /* سطل مدت معامله (بر حسب کندل) */
  function heatByDuration(history) {
    const buckets = [
      {key: '<۱۰', lo: 0, hi: 10},
      {key: '۱۰–۵۰', lo: 10, hi: 50},
      {key: '۵۰–۲۰۰', lo: 50, hi: 200},
      {key: '>۲۰۰', lo: 200, hi: Infinity},
    ];
    return buckets.map(b => {
      const sel = history.filter(h => (h.bars || 0) >= b.lo && (h.bars || 0) < b.hi);
      return {key: b.key, n: sel.length,
              pnl: sel.reduce((s, h) => s + h.pnl, 0),
              wins: sel.filter(h => h.pnl >= 0).length};
    });
  }

  /* ---------- یادداشت روی هر معامله ---------- */
  function noteOf(id) { return notes[id] || ''; }
  function setNote(id, text) {
    if (text) notes[id] = text; else delete notes[id];
    saveNotes();
  }

  /* ---------- برون‌بری / درون‌ریزی (v2: همه‌چیز + کلید AI اختیاری) ---------- */
  /* کلیدهای tr-* که همیشه برون‌بری می‌شوند (کلید AI فقط با opt-in) */
  const EXPORT_KEYS = [
    'tr-wallet-v2', 'tr-risk-set', 'tr-settings-v1', 'tr-journal-notes',
    'tr-drills-stats', 'tr-skills', 'tr-prop', 'tr-plan-day', 'tr-plan-progress',
    'tr-program', 'tr-mentor', 'tr-htf-align', 'tr-drawings', 'tr-scenario-seen',
    'tr-guard-day', 'tr-backtest-sessions', 'tr-backtest-active', 'tr-stats-scope',
    'tr-bt-lastcfg', 'tr-replay-state',
  ];

  function exportAll(includeAIKey) {
    if (typeof StorageManager !== 'undefined') {
      const obj=JSON.parse(StorageManager.createBackup(includeAIKey));
      obj.v=2;
      obj.wallet=(typeof Trade !== 'undefined') ? Trade.wallet : undefined;
      obj.notes=notes;
      obj.settings=(typeof Settings !== 'undefined') ? Settings.DEFS : undefined;
      return JSON.stringify(obj,null,2);
    }
    const obj = {
      v: 2, exportedAt: new Date().toISOString(),
      wallet: (typeof Trade !== 'undefined') ? Trade.wallet : undefined,
      notes,
      settings: (typeof Settings !== 'undefined') ? Settings.DEFS : undefined,
    };
    obj.stores = {};
    for (const k of EXPORT_KEYS) {
      if (k === 'tr-wallet-v2') continue;
      const raw = localStorage.getItem(k);
      if (raw != null) obj.stores[k] = raw;
    }
    if (includeAIKey && localStorage.getItem('tr-ai-settings') != null)
      obj.stores['tr-ai-settings']=localStorage.getItem('tr-ai-settings');
    return JSON.stringify(obj, null, 2);
  }

  function parseImport(text) {
    let obj;
    try { obj=JSON.parse(text); } catch (_) { throw new Error(t('j.badFile')); }
    if (!obj || !obj.wallet || !Number.isFinite(obj.wallet.bal) || obj.wallet.bal<0)
      throw new Error(t('j.badFile'));
    if (obj.v !== 1 && obj.v !== 2) throw new Error(t('j.badVer'));
    if (typeof StorageManager !== 'undefined') StorageManager.preview(text);
    else if (obj.v===2 && (!obj.stores || typeof obj.stores!=='object')) throw new Error(t('j.badFile'));
    return obj;
  }

  /* اعمال فایل v2 روی localStorage (بازگشت به همهٔ ماژول‌ها با رفرش صفحه) */
  function applyImport(obj, options={}) {
    if (typeof StorageManager !== 'undefined') {
      const result=StorageManager.restore(JSON.stringify(obj),options);
      if (!result.ok) throw new Error(result.error || t('j.importErr'));
      return result;
    }
    localStorage.setItem('tr-wallet-v2', JSON.stringify(obj.wallet));
    localStorage.setItem(NOTEKEY, JSON.stringify(obj.notes || {}));
    if (obj.v === 2 && obj.stores) {
      for (const [k, raw] of Object.entries(obj.stores)) {
        if (k === 'tr-ai-settings' && !options.includeSensitive) continue;
        try { localStorage.setItem(k, raw); } catch (e) {}
      }
    }
  }

  /* CSV خروجی دفترچه */
  function exportCSV(history) {
    const head = ['id', 'sym', 'symName', 'dir', 'qty', 'entry', 'exit', 'pnl', 'r',
                  'rr', 'reason', 'bars', 'tf', 'ts', 'iso', 'note'];
    const esc = v => {
      const s = v == null ? '' : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const rows = history.map(h => [
      h.id, h.sym, h.symName, h.dir, h.qty, h.entry, h.exit, h.pnl, h.r,
      h.rr, h.reason, h.bars, h.tf, h.ts, new Date(h.ts || 0).toISOString(), noteOf(h.id),
    ].map(esc).join(','));
    return '\ufeff' + head.join(',') + '\n' + rows.join('\n');
  }

  /* ---------- رندر تب دفترچه ---------- */
  const $ = id => document.getElementById(id);

  function renderCurve(pts) {
    const svg = $('eqCurve');
    if (!svg) return;
    const W = 300, H = 90;
    let min = Infinity, max = -Infinity;
    for (const [, v] of pts) { if (v < min) min = v; if (v > max) max = v; }
    if (!isFinite(min)) { min = 0; max = 1; }
    if (max - min < 1e-9) { min -= 1; max += 1; }
    const path = pts.map(([i, v]) => {
      const x = pts.length > 1 ? i / (pts.length - 1) * W : 0;
      const y = H - 6 - (v - min) / (max - min) * (H - 14);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    const lastUp = pts[pts.length - 1][1] >= pts[0][1];
    svg.innerHTML =
      `<polyline points="${path}" fill="none" stroke="${lastUp ? '#2ebd85' : '#f6465d'}" stroke-width="1.6"/>`;
  }

  /* ---------- دامنهٔ آمار: معاملات کدام بک‌تست وارد تحلیل شود؟ ----------
     اگر BacktestSessions در دسترس باشد دامنهٔ انتخاب‌شدهٔ کاربر («آخرین بک‌تست» /
     «کل تاریخچه» / یک ران خاص) اعمال می‌شود؛ در غیر این صورت کل تاریخچهٔ کیف. */
  function activeHistory() {
    if (typeof BacktestSessions !== 'undefined' && BacktestSessions.scopedHistory) {
      try {
        const h = BacktestSessions.scopedHistory();
        if (Array.isArray(h)) return h;
      } catch (e) {}
    }
    return (typeof Trade !== 'undefined') ? Trade.wallet.history : [];
  }

  function renderJournalRecords(hist) {
    const notes=$('journalNotes'), list=$('tradeList');
    if (!notes || !list) return;
    notes.innerHTML=hist.slice(0,40).map(h=>`
      <div class="journal-note">
        <label for="note-${esc(h.id)}">${esc(typeof I18n!=='undefined'?I18n.symName(h.sym,h.symName):(h.symName || h.sym))} · ${faDateTime(h.ts)} · ${fmtMoney(h.pnl,2)}$</label>
        <textarea id="note-${esc(h.id)}" data-note-id="${esc(h.id)}" maxlength="2000" placeholder="${t('coach.notePh')}">${esc(noteOf(h.id))}</textarea>
      </div>`).join('') || `<p class="hint">${t('j.noTrades')}</p>`;
    notes.querySelectorAll('[data-note-id]').forEach(input=>input.addEventListener('change',()=>setNote(input.dataset.noteId,input.value.slice(0,2000))));
    list.innerHTML=hist.slice(0,40).map(h=>`
      <div class="tradecard">
        <div class="posrow"><b class="${h.dir==='long'?'up':'down'}">${h.dir==='long'?'▲':'▼'} ${esc(typeof I18n!=='undefined'?I18n.symName(h.sym,h.symName):(h.symName || h.sym))}</b>
          <span class="num ${h.pnl>=0?'up':'down'}">${fmtMoney(h.pnl,2)}$ · ${(h.r>=0?'+':'−')+faNum(Math.abs(h.r||0).toFixed(2))}R</span></div>
        <div class="posrow sub"><span>${fmtPrice(h.entry,h.prec)} → ${fmtPrice(h.exit,h.prec)}</span><span>${reasonLabel(h.reason)} · ${faDateTime(h.ts)}</span></div>
      </div>`).join('') || `<p class="hint">${t('j.noTrades')}</p>`;
  }

  function renderAll() {
    const hist = activeHistory();
    renderJournalRecords(hist);
    const st = stats(hist);
    renderRDist(hist);
    renderStreaks(hist);
    const cap = (typeof Trade !== 'undefined') ? Trade.getSettings().capital : 8000;
    const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
    set('jN', faNum(st.n));
    set('jWin', fmtPct(st.winRate * 100));
    set('jPF', st.profitFactor === Infinity ? '∞' : faNum(st.profitFactor.toFixed(2)));
    set('jExp', fmtMoney(st.expectancy, 2) + '$');
    set('jExpR', (st.expectancyR >= 0 ? '+' : '−') + faNum(Math.abs(st.expectancyR).toFixed(2)) + 'R');
    set('jDD', faNum((maxDrawdown(hist, cap) * 100).toFixed(2)) + pctSign());
    const pnl = $('jPnl');
    if (pnl) { pnl.textContent = fmtMoney(st.pnl, 2) + '$'; pnl.className = 'num ' + (st.pnl >= 0 ? 'up' : 'down'); }
    if (Settings.get('journal.showEquityCurve')) renderCurve(equityCurve(hist, cap));
    renderBreakdown(hist);
    renderDeep(hist, cap);
    renderMistakes(hist);
  }

  function renderBreakdown(hist) {
    const box = $('brkBox');
    const sel = $('brkSel');
    if (!box || !sel) return;
    const def = BREAKDOWNS[sel.value] || BREAKDOWNS.sym;
    const rows = breakdown(hist, def.fn);
    box.innerHTML = rows.slice(0, 8).map(r =>
      `<div class="brkrow"><span>${breakdownDispLabel(sel.value, r.key)}</span>
        <span class="num">${faNum(r.n)} · ${fmtPct(r.n ? r.wins / r.n * 100 : 0)}</span>
        <b class="num ${r.pnl >= 0 ? 'up' : 'down'}">${fmtMoney(r.pnl, 0)}$</b></div>`
    ).join('') || `<p class="hint">${t('j.noTrades')}</p>`;
  }

  /* ---------- تحلیل عمیق: آمار پیشرفته + مونت‌کارلو + بنچمارک + حرارتی ---------- */
  function renderDeep(hist, cap) {
    const deep = $('deepBox');
    if (!deep) return;
    if (!hist.length) { deep.innerHTML = `<p class="hint">${t('j.noTradesDeep')}</p>`; return; }
    const adv = advancedStats(hist, cap);
    const html = [];
    if (Settings.get('journal.showMonteCarlo')) {
      const mc = monteCarlo(hist, cap, 800);
      html.push(`
        <h3>${t('j.mcTitle')}</h3>
        <div class="statgrid">
          <div><small>${t('j.mcWorst')}</small><b class="num down">${fmtMoney(mc.p5 - cap, 0)}$</b></div>
          <div><small>${t('j.mcMid')}</small><b class="num">${fmtMoney(mc.p50 - cap, 0)}$</b></div>
          <div><small>${t('j.mcBest')}</small><b class="num up">${fmtMoney(mc.p95 - cap, 0)}$</b></div>
          <div><small>${t('j.mcWorstDD')}</small><b class="num down">${fmtPct(mc.worstDD * 100)}</b></div>
        </div>
        <canvas id="mcHist" width="300" height="90" style="width:100%"></canvas>`);
    }
    /* بنچمارک خرید-و-نگه‌داشتن */
    if (Settings.get('journal.showMonteCarlo')) {
      const bench = calcBenchmark(hist, cap);
      if (bench) {
        html.push(`
          <h3>${t('j.cmpTitle')}</h3>
          <div class="critrow"><span>${t('j.strategy')}</span><b class="num ${adv.netPnl >= 0 ? 'up' : 'down'}">${fmtMoney(adv.netPnl, 0)}$</b></div>
          <div class="critrow"><span>${t('j.buyHold')} (${bench.symName})</span>
            <b class="num ${bench.ret >= 0 ? 'up' : 'down'}">${fmtMoney(bench.profit, 0)}$ (${fmtPct(bench.ret * 100)})</b></div>`);
      }
    }
    /* آمار پیشرفته */
    html.push(`
      <h3>${t('j.advTitle')}</h3>
      <div class="statgrid">
        <div><small>${t('j.advRecov')}</small><b class="num">${adv.recoveryFactor === Infinity ? '∞' : faNum(adv.recoveryFactor.toFixed(2))}</b></div>
        <div><small>${t('j.advSharpe')}</small><b class="num">${adv.sharpeR === Infinity ? '∞' : faNum((adv.sharpeR || 0).toFixed(2))}</b></div>
        <div><small>${t('j.advDD')}</small><b class="num down">${fmtPct(adv.maxDD * 100)}</b></div>
        <div><small>${t('j.advDDDur')}</small><b class="num">${faNum(adv.maxDDBars)} ${t('j.tradesU')}</b></div>
      </div>`);
    /* نقشهٔ حرارتی */
    if (Settings.get('journal.showHeatmap')) {
      html.push(`
        <h3>${t('j.heatTitle')}</h3>
        <canvas id="heatCv" width="300" height="120" style="width:100%;cursor:pointer"></canvas>
        <small class="hint">${t('j.heatHint')}</small>
        <h3>${t('j.heatSym')}</h3>
        <div id="heatSym"></div>
        <h3>${t('j.heatDur')}</h3>
        <div id="heatDur"></div>`);
    }
    deep.innerHTML = html.join('');
    const mcCv = $('mcHist');
    if (mcCv) drawMcHist(mcCv, monteCarlo(hist, cap, 800), cap);
    const heatCv = $('heatCv');
    if (heatCv) {
      drawHeat(heatCv, heatGrid(hist));
      heatCv.addEventListener('click', e => {
        const rect = heatCv.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        const y = (e.clientY - rect.top) / rect.height;
        const day = Math.min(6, Math.max(0, Math.floor(y * 7)));
        const hour = Math.min(23, Math.max(0, Math.floor(x * 24)));
        const sel = hist.filter(h => {
          const d = new Date(h.ts || 0);
          return (d.getDay() + 1) % 7 === day && d.getHours() === hour;
        });
        showFilteredTrades(sel, tfmt('j.hourRow', {h: faNum(hour), d: faNum(day + 1)}));
      });
    }
    const hs = $('heatSym');
    if (hs) {
      hs.innerHTML = heatBySymbol(hist).sort((a, b) => b.pnl - a.pnl).map(r =>
        `<div class="brkrow"><span>${r.disp || r.key}</span>
          <span class="num">${faNum(r.n)} · ${fmtPct(r.n ? r.wins / r.n * 100 : 0)}</span>
          <b class="num ${r.pnl >= 0 ? 'up' : 'down'}">${fmtMoney(r.pnl, 0)}$</b></div>`).join('');
    }
    const hd = $('heatDur');
    if (hd) {
      hd.innerHTML = heatByDuration(hist).map(r =>
        `<div class="brkrow"><span>${tfmt('j.candlesW', {n: r.key})}</span>
          <span class="num">${faNum(r.n)} · ${fmtPct(r.n ? r.wins / r.n * 100 : 0)}</span>
          <b class="num ${r.pnl >= 0 ? 'up' : 'down'}">${fmtMoney(r.pnl, 0)}$</b></div>`).join('');
    }
  }

  /* بنچمارک: بازهٔ ts اولین→آخرین معامله روی نمادِ پرتکرار کاربر */
  function calcBenchmark(hist, cap) {
    if (!hist.length) return null;
    const symCount = new Map();
    for (const h of hist) symCount.set(h.sym, (symCount.get(h.sym) || 0) + 1);
    const sym = [...symCount.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const pack = (typeof DataStore !== 'undefined') ? DataStore.cache[sym] : null;
    if (!pack || !pack.d1 || pack.d1.length < 2) return null;
    const tsFrom = Math.min(...hist.map(h => h.ts || Date.now()));
    const tsTo = Math.max(...hist.map(h => h.ts || 0));
    const bh = buyAndHold(pack.d1.map(r => [r[0], r[4]]), tsFrom, tsTo, cap);
    if (!bh) return null;
    const meta = (typeof SYMBOLS !== 'undefined') ? SYMBOLS.find(s => s.key === sym) : null;
    return {ret: bh.ret, profit: bh.capital - cap, sym,
            symName: (typeof I18n !== 'undefined' && I18n.lang === 'en')
              ? I18n.symName(sym, (meta && meta.name) || sym) : ((meta && meta.name) || sym)};
  }

  function drawMcHist(cv, mc, cap) {
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    if (!mc.finals.length) return;
    const bins = 18;
    const lo = Math.min(...mc.finals), hi = Math.max(...mc.finals);
    const bw = (hi - lo) / bins || 1;
    const counts = new Array(bins).fill(0);
    for (const f of mc.finals) counts[Math.min(bins - 1, Math.floor((f - lo) / bw))]++;
    const maxC = Math.max(...counts);
    counts.forEach((c, i) => {
      const x = i / bins * W;
      const h = c / maxC * (H - 16);
      const up = lo + (i + 0.5) * bw >= cap;
      ctx.fillStyle = up ? 'rgba(46,189,133,.7)' : 'rgba(246,70,93,.7)';
      ctx.fillRect(x + 1, H - 14 - h, W / bins - 2, h);
    });
    ctx.fillStyle = 'rgba(190,200,220,.8)';
    ctx.font = '9px Vazirmatn, Tahoma, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(fmtMoney(lo - cap, 0) + '$', 2, H - 2);
    ctx.textAlign = 'right';
    ctx.fillText(fmtMoney(hi - cap, 0) + '$', W - 2, H - 2);
  }

  /* نقشهٔ حرارتی canvas — پالت colorblind-safe (viridis-like) */
  function drawHeat(cv, grid) {
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    const L = 30, T = 2;
    const cw = (W - L - 2) / 24, ch = (H - T - 12) / 7;
    /* بیشینه بر حسب متریک (n یا pnl) */
    let maxAbs = 0;
    for (const row of grid) for (const c of row) maxAbs = Math.max(maxAbs, Math.abs(c.pnl), c.n);
    const DAYS = [t('dow.0'), t('dow.1'), t('dow.2'), t('dow.3'), t('dow.4'), t('dow.5'), t('dow.6')];
    ctx.font = '9px Vazirmatn, Tahoma, sans-serif';
    for (let d = 0; d < 7; d++) {
      ctx.fillStyle = 'rgba(190,200,220,.7)';
      ctx.textAlign = 'right';
      ctx.fillText(DAYS[d], L - 4, T + d * ch + ch / 2 + 3);
      for (let h = 0; h < 24; h++) {
        const c = grid[d][h];
        const x = L + h * cw, y = T + d * ch;
        if (!c.n) { ctx.fillStyle = 'rgba(120,140,170,.07)'; }
        else {
          /* آبی→خنثی→نارنجی: سود مثبت/منفی، شدت بر حسب بزرگی */
          const v = Math.max(Math.abs(c.pnl) / (maxAbs || 1), c.n / (maxAbs || 1));
          const pos = c.pnl >= 0;
          ctx.fillStyle = pos
            ? `rgba(${Math.round(60 - 30 * v)},${Math.round(160 + 40 * v)},${Math.round(200 - 40 * v)},${0.25 + 0.6 * v})`
            : `rgba(${Math.round(230 + 20 * v)},${Math.round(130 - 60 * v)},${Math.round(60 - 20 * v)},${0.3 + 0.6 * v})`;
        }
        ctx.fillRect(x, y, cw - 1, ch - 1);
      }
    }
    /* برچسب ساعت */
    ctx.fillStyle = 'rgba(190,200,220,.55)';
    ctx.textAlign = 'center';
    for (const h of [0, 6, 12, 18]) ctx.fillText(faNum(h), L + h * cw + cw / 2, H - 2);
  }

  function showFilteredTrades(sel, title) {
    const m = $('modal'), box = $('modalBox');
    box.innerHTML = `
      <h3>${title} — ${faNum(sel.length)} ${t('j.tradesU')}</h3>
      <div style="max-height:300px;overflow:auto">
        ${sel.map(h => `
          <div class="brkrow"><span>${h.symName || h.sym} ${h.dir === 'long' ? '▲' : '▼'}</span>
            <span class="num">${faDateTime(h.ts)}</span>
            <b class="num ${h.pnl >= 0 ? 'up' : 'down'}">${fmtMoney(h.pnl, 0)}$</b></div>`).join('')
          || `<p class="hint">${t('j.noCellTrades')}</p>`}
      </div>
      <div class="mbtns"><button id="ftOk" class="bigbtn up">${t('close')}</button></div>`;
    m.hidden = false;
    $('ftOk').onclick = () => { m.hidden = true; };
  }

  /* ---------- خطاها: برچسب + هزینهٔ R ---------- */
  function renderMistakes(hist) {
    const box = $('mistakesBox');
    if (!box || typeof Mistakes === 'undefined') return;
    if (!Settings.get('coach.mistakeTags')) { box.innerHTML = ''; return; }
    if (!hist.length) { box.innerHTML = `<p class="hint">${t('j.noMistakes')}</p>`; return; }
    const tagged = Mistakes.classifyAll(hist);
    const sum = Mistakes.mistakeSummary(tagged);
    const tl = Mistakes.mistakeTimeline(tagged);
    const enMode = typeof I18n !== 'undefined' && I18n.lang === 'en';
    const mistName = s => enMode ? (t('mistake.' + s.id) === ('mistake.' + s.id) ? (s.en || s.fa) : t('mistake.' + s.id)) : s.fa;
    box.innerHTML = `
      <h3>${t('j.mistTitle')}</h3>
      ${sum.length ? sum.map(s => `
        <div class="brkrow"><span>${mistName(s)}</span>
          <span class="num">${faNum(s.n)} ${t('j.timesLbl')}</span>
          <b class="num down">${fmtMoney(s.rCost, 1)}R</b></div>`).join('')
        : `<p class="up">${t('j.noPattern')}</p>`}
      ${tl.length > 1 ? `
        <h3>${t('j.mistTrend')}</h3>
        <canvas id="mistTrend" width="300" height="80" style="width:100%"></canvas>` : ''}`;
    const cv = $('mistTrend');
    if (cv && tl.length > 1) {
      const ctx = cv.getContext('2d');
      const W = cv.width, H = cv.height;
      ctx.clearRect(0, 0, W, H);
      const max = Math.max(...tl.map(t => t.total), 1);
      const bw = W / tl.length;
      tl.forEach((t, i) => {
        const h = t.total / max * (H - 18);
        ctx.fillStyle = i === tl.length - 1 ? '#4d8ef7' : 'rgba(120,140,190,.5)';
        ctx.fillRect(i * bw + 2, H - 14 - h, bw - 4, h);
        ctx.fillStyle = 'rgba(190,200,220,.7)';
        ctx.font = '8.5px Vazirmatn, Tahoma, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(t.label, i * bw + bw / 2, H - 2);
        if (t.total) {
          ctx.fillStyle = 'rgba(230,236,250,.9)';
          ctx.fillText(faNum(t.total), i * bw + bw / 2, H - 16 - h);
        }
      });
    }
  }

  function init() {
    loadNotes();
    const sel = $('brkSel');
    if (sel) sel.addEventListener('change', renderAll);
    const btnExp = $('btnJExport'), btnImp = $('btnJImport'), file = $('jImportFile');
    if (btnExp) btnExp.addEventListener('click', () => {
      const include=!!$('includeAIKey')?.checked;
      if (include && !confirm('Include the stored AI API key in this plaintext backup? Protect the downloaded file.')) return;
      download(exportAll(include), 'trader-replay-backup.json', 'application/json');
    });
    if (btnImp && file) btnImp.addEventListener('click', () => file.click());
    if (file) file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        if (f.size>20*1024*1024) throw new Error(t('j.badFile'));
        const text=await f.text();
        const obj=parseImport(text);
        const preview=typeof StorageManager!=='undefined'?StorageManager.preview(text):null;
        const summary=preview?Object.entries(preview.categories).filter(([,n])=>n).map(([k,n])=>`${k}: ${n}`).join(' · '):'v'+obj.v;
        if (!confirm(`Validated backup: ${summary}.\n\nMerge it into this browser? A recovery copy will be saved first.`)) return;
        let includeSensitive=false;
        if (preview?.hasSensitive) includeSensitive=confirm('This backup contains an AI API key. Restore that secret too? Cancel keeps your current key unchanged.');
        const result=applyImport(obj,{includeSensitive});
        if (result && result.ok===false) throw new Error(result.error);
        toast(t('j.restored'));
        setTimeout(() => location.reload(), 800);
      } catch (e) { toast(t('j.importErr') + e.message, 4000); }
      finally { file.value=''; }
    });
    const btnCsv = $('btnJCsv');
    if (btnCsv) btnCsv.addEventListener('click', () => {
      download(exportCSV(activeHistory()), 'trader-replay-journal.csv', 'text/csv');
    });
    renderAll();
  }

  function download(text, name, type) {
    const blob = new Blob([text], {type});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /* ---------- توزیع R (میله‌های SVG) ---------- */
  function renderRDist(hist=activeHistory()) {
    const svg = $('rDist');
    const lab = $('rDistLbl');
    if (!svg) return;
    const {edges, counts} = rHistogram(hist);
    if (lab) lab.textContent = hist.length ? '' : t('j.noTrades').replace(/\.$/, '');
    const W = 300, H = 74, padB = 14, n = counts.length;
    const maxC = Math.max(1, ...counts);
    const bw = W / n - 6;
    const LBL = ['<−2', '−2..−1', '−1..0', '0..1', '1..2', '2..3', '>3'];
    svg.innerHTML = counts.map((c, i) => {
      const x = i * (W / n) + 3;
      const h = c ? Math.max(3, c / maxC * (H - padB - 4)) : 0;
      const y = H - padB - h;
      const col = i < 3 ? '#f6465d' : '#2ebd85';
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${col}"></rect>` +
        `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 3}" font-size="8" fill="rgba(190,200,220,.7)" text-anchor="middle">${LBL[i]}</text>` +
        (c ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 2).toFixed(1)}" font-size="9" fill="rgba(230,236,250,.9)" text-anchor="middle">${faNum(c)}</text>` : '');
    }).join('');
  }

  /* ---------- رشته‌های برد/باخت ---------- */
  function renderStreaks(hist=activeHistory()) {
    const box = $('streakBox');
    if (!box) return;
    const s = streaks(hist);
    if (!s.bestWin && !s.worstLoss) { box.innerHTML = `<p class="hint">${t('j.noStreak')}</p>`; return; }
    const curTxt = s.current === 0 ? '—'
      : s.current > 0 ? `${faNum(s.current)}${t('j.winStreak')}` : `${faNum(-s.current)}${t('j.lossStreak')}`;
    box.innerHTML =
      `<div class="streakrow"><span>${t('j.bestWin')}</span><b class="num up">${faNum(s.bestWin)}</b></div>` +
      `<div class="streakrow"><span>${t('j.worstLoss')}</span><b class="num down">${faNum(s.worstLoss)}</b></div>` +
      `<div class="streakrow"><span>${t('j.curStreak')}</span><b>${curTxt}</b></div>`;
  }

  return {
    init, stats, maxDrawdown, equityCurve, breakdown, BREAKDOWNS, breakdownDispLabel,
    rHistogram, streaks, renderRDist, renderStreaks,
    byDay, dayKey, noteOf, setNote, exportAll, parseImport, applyImport, exportCSV, renderAll,
    advancedStats, drawdownStats, monteCarlo, buyAndHold,
    heatGrid, heatBySymbol, heatByDuration,
  };
})();
