/* ai.js — تحلیل چارت: تحلیلگر محلی (بدون اینترنت) + LLM سازگار با OpenAI */
'use strict';

const AI = (() => {
  const KEY = 'tr-ai-settings';
  let cfg = {url: '', key: '', model: ''};

  function load() {
    try { cfg = Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) {}
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  /* ---------- تحلیلگر محلی ---------- */
  function ema(vals, n) {
    const k = 2 / (n + 1);
    let e = vals[0];
    const out = [e];
    for (let i = 1; i < vals.length; i++) {
      e = vals[i] * k + e * (1 - k);
      out.push(e);
    }
    return out;
  }

  function rsi(vals, n = 14) {
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) {
      const d = vals[i] - vals[i - 1];
      if (d >= 0) g += d; else l -= d;
    }
    g /= n; l /= n;
    const out = [null];
    for (let i = n + 1; i < vals.length; i++) {
      const d = vals[i] - vals[i - 1];
      g = (g * (n - 1) + Math.max(d, 0)) / n;
      l = (l * (n - 1) + Math.max(-d, 0)) / n;
      out.push(l === 0 ? 100 : 100 - 100 / (1 + g / l));
    }
    return out;
  }

  function localAnalyst(ctx) {
    const {name, tfFa, closes, highs, lows, last, changePct, swingHi, swingLo, rsiV, trendUp, atrPct} = ctx;
    const L = [];
    const up = trendUp;
    const P = v => fmtPrice(v, precOf(v));
    L.push(tfmt('ai.l_title', {n: name, tf: tfFa}));
    L.push('');
    L.push(tfmt('ai.l_last', {p: P(last), c: fmtPct(changePct)}));
    L.push(tfmt('ai.l_rsi', {v: faNum(rsiV.toFixed(1))}) +
      (rsiV >= 70 ? t('ai.l_overb') : rsiV <= 30 ? t('ai.l_ovens') : t('ai.l_neutral')));
    L.push(tfmt('ai.l_trend', {d: up ? t('ai.l_up') : t('ai.l_dn'), r: up ? t('ai.l_above') : t('ai.l_below')}));
    L.push(tfmt('ai.l_atr', {v: faNum(atrPct.toFixed(2)) + pctSign()}));
    L.push(tfmt('ai.l_swing', {h: P(swingHi), l: P(swingLo)}));
    L.push('');
    // سناریوها
    const bull = up && rsiV < 70;
    const bear = !up || rsiV > 75;
    L.push(t('ai.l_scen'));
    if (bull && !bear) {
      L.push(tfmt('ai.l_bull', {l: P(swingLo), h: P(swingHi)}));
      L.push(tfmt('ai.l_bullInv', {l: P(swingLo * 0.997)}));
    } else if (bear && !bull) {
      L.push(tfmt('ai.l_bear', {h: P(swingHi), l: P(swingLo)}));
      L.push(tfmt('ai.l_bearInv', {h: P(swingHi * 1.003)}));
    } else {
      L.push(t('ai.l_rnge'));
    }
    L.push('');
    L.push(t('ai.l_disc'));
    return L.join('\n');
  }

  function precOf(v) {
    return v >= 1000 ? 0 : v >= 10 ? 2 : v >= 1 ? 3 : v >= 0.01 ? 4 : 6;
  }

  function buildContext(pack, rows, endIdx, tfFa) {
    const N = Math.min(rows.length, 300);
    const from = endIdx - N + 1;
    const win = rows.slice(Math.max(0, from), endIdx + 1);
    const closes = win.map(r => r[4]);
    const highs = win.map(r => r[2]);
    const lows = win.map(r => r[3]);
    const e20 = ema(closes, 20), e50 = ema(closes, 50);
    const r14 = rsi(closes);
    const last = closes[closes.length - 1];
    const prevC = closes[closes.length - 2] || last;
    const changePct = (last - prevC) / prevC * 100;
    // ATR تقریبی
    let atr = 0;
    const A = Math.min(14, win.length - 1);
    for (let i = win.length - A; i < win.length; i++) {
      atr += win[i][2] - win[i][3];
    }
    atr = A ? atr / A : 0;
    const swingHi = Math.max(...highs.slice(-60));
    const swingLo = Math.min(...lows.slice(-60));
    const meta = (typeof SYMBOLS !== 'undefined')
      ? SYMBOLS.find(s => s.key === pack.key) : null;
    return {
      name: (meta && meta.name) || pack.info?.name || pack.key,
      tfFa,
      closes, highs, lows,
      last, changePct,
      swingHi, swingLo,
      rsiV: r14[r14.length - 1] ?? 50,
      trendUp: e20[e20.length - 1] > e50[e50.length - 1],
      atrPct: atr / last * 100,
    };
  }

  /* ---------- LLM ---------- */
  function systemPrompt() {
    return `تو یک تحلیلگر فنی حرفه‌ای بازارهای مالی هستی. به فارسی روان و ساختارمند جواب بده.
داده‌های کندل اخیر یک دارایی را می‌گیری. تحلیل کن: روند، سطوح حمایت/مقاومت، مومنتوم (RSI)،
سناریوی صعودی/نزولی با سطوح مشخص، و در پایان یک جمع‌بندی یک‌خطی با جهت احتمالی.
محدود به ۲۵۰ کلمه. از جدول استفاده نکن. هیچ توصیهٔ سرمایه‌گذاری قطعی نده.`;
  }

  function candleText(rows, endIdx) {
    const N = 120;
    const win = rows.slice(Math.max(0, endIdx - N + 1), endIdx + 1);
    return win.map(r =>
      `${new Date(r[0]).toISOString().slice(0, 16).replace('T', ' ')} O:${r[1]} H:${r[2]} L:${r[3]} C:${r[4]}`).join('\n');
  }

  /* پاسخ ممکن است JSON معمولی یا SSE استریم باشد — هر دو هندل می‌شود */
  async function chatRequest(body) {
    const base = cfg.url.replace(/\/+$/, '');
    const resp = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key},
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      const t = await resp.text().catch(() => '');
      throw new Error(tfmt('ai.apiErr', {s: resp.status, m: t.slice(0, 160)}));
    }
    const ct = resp.headers.get('content-type') || '';
    if (ct.includes('text/event-stream') || ct.includes('stream')) {
      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = '', out = '';
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        buf += dec.decode(value, {stream: true});
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          const s = line.trim();
          if (!s.startsWith('data:')) continue;
          const data = s.slice(5).trim();
          if (data === '[DONE]') continue;
          try {
            const j = JSON.parse(data);
            const d = j.choices?.[0]?.delta?.content
                   ?? j.choices?.[0]?.message?.content ?? '';
            out += d;
          } catch (e) { /* قطعهٔ ناقص */ }
        }
      }
      if (out.trim()) return out;
      throw new Error(t('ai.emptyStream'));
    }
    const j = await resp.json();
    return j.choices?.[0]?.message?.content
        ?? j.choices?.[0]?.delta?.content
        ?? 'پاسخی دریافت نشد.';
  }

  async function callLLM(pack, rows, endIdx, tfFa) {
    const ctx = buildContext(pack, rows, endIdx, tfFa);
    const userMsg =
      `دارایی: ${ctx.name}\nتایم‌فریم: ${tfFa}\n` +
      `آخرین قیمت: ${ctx.last}\nRSI14: ${ctx.rsiV.toFixed(1)}\n` +
      `EMA20>${ctx.trendUp ? '>' : '<'}EMA50 → روند ${ctx.trendUp ? 'صعودی' : 'نزولی'}\n` +
      `سقف/کف ۶۰ کندل اخیر: ${ctx.swingHi} / ${ctx.swingLo}\n` +
      `ATR≈${ctx.atrPct.toFixed(2)}% از قیمت\n\n` +
      `۱۲۰ کندل اخیر:\n${candleText(rows, endIdx)}\n\nتحلیل کن.`;

    return chatRequest({
      model: cfg.model,
      messages: [
        {role: 'system', content: systemPrompt()},
        {role: 'user', content: userMsg},
      ],
      temperature: 0.4,
    });
  }

  /* ---------- UI ---------- */
  function setOut(html) {
    const el = document.getElementById('aiOut');
    el.innerHTML = html;
  }

  async function analyze() {
    const btn = document.getElementById('btnAIanalyze');
    btn.disabled = true;
    setOut(`<p class="hint">${t('ai.busy')}</p>`);
    try {
      const {pack, rows, endIdx, tfFa} = App.aiContext();
      let text = null, src = '';
      if (cfg.url && cfg.key && cfg.model) {
        try {
          text = await callLLM(pack, rows, endIdx, tfFa);
          src = t('ai.llm');
        } catch (e) {
          text = localAnalyst(buildContext(pack, rows, endIdx, tfFa));
          src = tfmt('ai.localErr', {e: e.message});
        }
      } else {
        text = localAnalyst(buildContext(pack, rows, endIdx, tfFa));
        src = t('ai.local');
      }
      setOut(`<div class="aisrc">${src}</div><div class="aitext">${text.replace(/\n/g, '<br>')}</div>`);
    } catch (e) {
      setOut(`<p class="hint">❌ ${e.message}</p>`);
    } finally {
      btn.disabled = false;
    }
  }

  function settingsModal() {
    const m = document.getElementById('modal');
    const box = document.getElementById('modalBox');
    box.innerHTML = `
      <h3>${t('ai.setT')}</h3>
      <p class="hint">${t('ai.setHint')}</p>
      <label class="mrow">${t('ai.baseUrl')}
        <input id="aiUrl" type="text" dir="ltr" placeholder="https://openrouter.ai/api/v1" value="${cfg.url}">
      </label>
      <label class="mrow">${t('ai.apiKey')}
        <input id="aiKey" type="password" dir="ltr" placeholder="sk-…" value="${cfg.key}">
      </label>
      <label class="mrow">${t('ai.modelName')}
        <input id="aiModel" type="text" dir="ltr" placeholder="openai/gpt-4o-mini" value="${cfg.model}">
      </label>
      <div id="aiTestOut" class="hint" style="margin: 8px 0"></div>
      <div class="mbtns">
        <button id="aiSave" class="bigbtn up">${t('ai.save')}</button>
        <button id="aiTest" class="ghost">${t('ai.testConn')}</button>
        <button id="aiCancel" class="ghost">${t('close')}</button>
      </div>`;
    m.hidden = false;
    document.getElementById('aiSave').onclick = () => {
      cfg.url = document.getElementById('aiUrl').value.trim();
      cfg.key = document.getElementById('aiKey').value.trim();
      cfg.model = document.getElementById('aiModel').value.trim();
      save();
      m.hidden = true;
      toast(cfg.url ? t('ai.savedOn') : t('ai.savedLocal'));
    };
    document.getElementById('aiCancel').onclick = () => { m.hidden = true; };
    document.getElementById('aiTest').onclick = async () => {
      // اول از فیلدها بخوان (تا قبل از ذخیره بشه تست کرد)
      cfg.url = document.getElementById('aiUrl').value.trim();
      cfg.key = document.getElementById('aiKey').value.trim();
      cfg.model = document.getElementById('aiModel').value.trim();
      const out = document.getElementById('aiTestOut');
      if (!cfg.url || !cfg.key || !cfg.model) {
        out.innerHTML = `<span style="color:var(--down)">${t('ai.fillAll')}</span>`;
        return;
      }
      out.textContent = t('ai.testing');
      const t0 = performance.now();
      try {
        const reply = await chatRequest({
          model: cfg.model, stream: true,
          messages: [{role: 'user', content: 'فقط بنویس: متصل'}],
        });
        const ms = Math.round(performance.now() - t0);
        out.innerHTML = `<span style="color:var(--up)">${tfmt('ai.connected', {n: faNum(ms)})}</span> — ${t('ai.modelReply')} «${reply.trim().slice(0, 40)}»`;
      } catch (e) {
        out.innerHTML = `<span style="color:var(--down)">${t('ai.connFail')}</span> ${e.message.slice(0, 120)}`;
      }
    };
  }

  /* ---------- چت با AI (دادهٔ چارت را می‌بیند) ---------- */
  const chatHist = [];   // {role, content}

  /* زمینهٔ «تریدر-یار»: برنامهٔ معاملاتی، آخرین مرور و وضعیت صیانت — برای چت */
  function companionContext() {
    const L = [];
    try {
      if (typeof Coach !== 'undefined') {
        const lines = Coach.planLines();
        if (lines.length) L.push('برنامهٔ معاملاتی کاربر: ' + lines.join(' | '));
        if (Coach.lastReview) {
          const rv = Coach.lastReview;
          L.push(`آخرین مرور معامله (${rv.rec.symName || rv.rec.sym}, ${fmtMoney(rv.rec.pnl, 0)}$): ` +
            (rv.rules.map(r => r.text).join(' / ') || 'بدون نکتهٔ خاص'));
        }
      }
      if (typeof Guardrails !== 'undefined' && Guardrails.dayStart != null && Guardrails.lastStatus) {
        const st = Guardrails.lastStatus;
        const lossPct = (typeof Settings !== 'undefined') ? Settings.get('guard.dailyLossPct') : '?';
        L.push(`وضعیت صیانت امروز: ${st.code} — سود/افت روز ${fmtMoney(st.dayPnl, 0)}$ (حد ضرر روزانه ${lossPct}${pctSign()})`);
      }
    } catch (e) {}
    return L.length ? '\n\nزمینهٔ مربی:\n' + L.join('\n') : '';
  }

  function chatSystemPrompt(ctx) {
    return `تو دستیار معامله‌گری هستی که در یک شبیه‌ساز ریپلی (Bar Replay) به کاربر فارسی‌زبان کمک می‌کنی.
دادهٔ زیر وضعیت واقعی چارتی است که کاربر همین حالا می‌بیند (کندل آخرِ نمایان). بر اساس همین داده جواب بده.

دارایی: ${ctx.name} | تایم‌فریم: ${ctx.tfFa}
آخرین قیمت: ${ctx.last} (${fmtPct(ctx.changePct)} نسبت به کندل قبل)
RSI14: ${ctx.rsiV.toFixed(1)} | روند EMA20/50: ${ctx.trendUp ? 'صعودی' : 'نزولی'}
سقف/کف ۶۰ کندل اخیر: ${ctx.swingHi} / ${ctx.swingLo} | ATR≈${ctx.atrPct.toFixed(2)}%

۱۲۰ کندل اخیر (زمان UTC، O/H/L/C):
${ctx.candles}

قواعد: فارسی روان، مفید و کوتاه (مگر کاربر تفصیل بخواهد). تحلیل تکنیکال، مدیریت ریسک و آموزش را توضیح بده.
سیگنال قطعی نده؛ این شبیه‌ساز تمرین است و پول واقعی در کار نیست. اعداد قیمت را دقیق از داده بیاور.` +
      companionContext();
  }

  async function sendChat(text) {
    if (!cfg.url || !cfg.key || !cfg.model) {
      addMsg('ai', t('ai.noKey'));
      return;
    }
    const {pack, rows, endIdx, tfFa} = App.aiContext();
    const ctx = buildContext(pack, rows, endIdx, tfFa);
    ctx.candles = candleText(rows, endIdx);

    chatHist.push({role: 'user', content: text});
    if (chatHist.length > 20) chatHist.splice(0, chatHist.length - 20);

    addMsg('user', text);
    const el = addMsg('ai', '⏳ …');
    try {
      const reply = await chatRequest({
        model: cfg.model,
        messages: [{role: 'system', content: chatSystemPrompt(ctx)}, ...chatHist],
        temperature: 0.5,
      });
      chatHist.push({role: 'assistant', content: reply});
      el.innerHTML = reply.replace(/\n/g, '<br>');
      el.scrollIntoView({block: 'end'});
    } catch (e) {
      el.innerHTML = `❌ ${e.message} — ${t('ai.checkKey')}`;
      chatHist.pop();
    }
  }

  function addMsg(role, text) {
    const wrap = document.getElementById('chatMsgs');
    const el = document.createElement('div');
    el.className = 'chatmsg ' + role;
    el.innerHTML = text.replace(/\n/g, '<br>');
    wrap.appendChild(el);
    wrap.scrollTop = wrap.scrollHeight;
    return el;
  }

  function initChat() {
    /* پنل چت در رابطٔ فعلی وجود ندارد؛ موتور AI فقط برای مربی/نمره‌دهی استفاده می‌شود.
       اگر روزی پنل برگشت، رویدادها خودکار وصل می‌شوند — بدون کرش در نبودِ عناصر. */
    const inp = document.getElementById('chatInput');
    const btn = document.getElementById('chatSend');
    if (!inp || !btn) return;
    btn.addEventListener('click', () => {
      const t = inp.value.trim();
      if (!t) return;
      inp.value = '';
      sendChat(t);
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); btn.click(); }
    });
  }

  function init() {
    load();
    /* عناصر پنل تحلیل AI ممکن است در HTML نباشند (رابطٔ ساده‌شده) — نقص نیست */
    const btnAn = document.getElementById('btnAIanalyze');
    if (btnAn) btnAn.addEventListener('click', analyze);
    const btnCfg = document.getElementById('btnAISettings');
    if (btnCfg) btnCfg.addEventListener('click', settingsModal);
    initChat();
  }

  /* ---------- API برای ماژول‌های دیگر (مربی و نمره‌دهی) ---------- */
  function hasKey() { return !!(cfg.url && cfg.key && cfg.model); }
  function model() { return cfg.model; }

  return {init, analyze, chatRequest, hasKey, model};
})();
