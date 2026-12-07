/* scenarios.js — کتابخانهٔ سناریوهای تاریخی واقعی: انتخاب سناریو → ریپلی در همان نقطه
   (پیش‌فرض حالت ناشناسِ حدس)؛ «بعد چه شد؟» فقط بعد از پایان جلسه فاش می‌شود. */
'use strict';

const Scenarios = (() => {
  const $ = id => document.getElementById(id);
  let MAN = null;

  /* تاریخ‌های سناریو میلادی‌اند («2021-05-08») — نه جلالی */
  function parseGregInput(s) {
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(String(s || '').trim());
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  }

  function fmtRange(sc) {
    const a = faDateLong(parseGregInput(sc.from));
    const b = sc.to ? faDateLong(parseGregInput(sc.to)) : '';
    return b ? `${a} → ${b}` : a;
  }

  async function init() {
    const btn = $('btnScenario');
    if (!btn) return;
    try {
      const r = await fetch('data/scenarios.json');
      if (r.ok) MAN = await r.json();
    } catch (e) { MAN = null; }
    btn.hidden = !MAN || !(MAN.scenarios || []).length;
    if (!btn.hidden) {
      btn.addEventListener('click', showModal);
      refreshLabel();
    }
  }

  function refreshLabel() {
    const btn = $('btnScenario');
    if (btn && MAN) btn.textContent = '📜 ' + faNum((MAN.scenarios || []).length) + ' ' + t('scCount');
  }

  function showModal() {
    const m = $('modal'), box = $('modalBox');
    const known = JSON.parse(localStorage.getItem('tr-scenario-seen') || '[]');
    box.innerHTML = `
      <h3>${t('scTitle')}</h3>
      <p class="hint">${t('scIntro')}</p>
      <div class="scenlist">
        ${(MAN.scenarios || []).map((sc, i) => `
          <div class="brkrow scenrow">
            <div>
              <b>${sc.title}</b>
              <small class="hint" style="display:block">${I18n.symName(sc.sym, sc.symName)} · ${(typeof TF_EN !== 'undefined' && I18n.lang === 'en') ? (TF_EN[sc.tf] || sc.tf) : (TF_FA[sc.tf] || sc.tf)} · ${fmtRange(sc)}</small>
              ${known.includes(sc.id) ? `<small class="up">${t('scSeen')}</small>` : ''}
            </div>
            <button class="ghost" data-sc="${i}">${t('scPlay')}</button>
          </div>`).join('')}
      </div>
      <div class="mbtns"><button id="scClose" class="ghost">${t('close')}</button></div>`;
    box.querySelectorAll('[data-sc]').forEach(b => b.addEventListener('click', () => {
      m.hidden = true;
      start(MAN.scenarios[+b.dataset.sc]);
    }));
    $('scClose').onclick = () => { m.hidden = true; };
    m.hidden = false;
  }

  /* شروع سناریو: نماد/تایم‌فریم را لود کن، به تاریخ شروع برو، حالت ناشناس اختیاری */
  async function start(sc) {
    try {
      const pack = await DataStore.load(sc.sym);
      /* تایم‌فریم انتخابی و جابه‌جایی سلکت‌ها */
      document.getElementById('tfSel').value = sc.tf;
      App.setTFPublic(sc.tf);
      document.getElementById('symbolSel').value = sc.sym;
      const ms = parseGregInput(sc.from);
      const rows = await Agg.get(pack, sc.tf);
      const idx = Agg.findIndex(rows, ms);
      if (idx < 0) { toast(t('scStartMissing')); return; }
      App.startScenarioSession(sc, rows, idx);
      if (sc.reveal && !JSON.parse(localStorage.getItem('tr-scenario-seen') || '[]').includes(sc.id)) {
        const seen = JSON.parse(localStorage.getItem('tr-scenario-seen') || '[]');
        seen.push(sc.id);
        localStorage.setItem('tr-scenario-seen', JSON.stringify(seen));
      }
    } catch (e) {
      toast(t('scErrStart') + ' ' + e.message);
    }
  }

  function reveal(sc) {
    const m = $('modal'), box = $('modalBox');
    box.innerHTML = `
      <h3>📜 ${sc.title}${t('scWhatNext')}</h3>
      <p>${sc.after}</p>
      <div class="mbtns"><button id="scOk" class="bigbtn up">${t('ok')}</button></div>`;
    m.hidden = false;
    $('scOk').onclick = () => { m.hidden = true; };
  }

  return {init, start, reveal, showModal};
})();
