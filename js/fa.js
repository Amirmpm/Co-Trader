/* fa.js — اعداد فارسی، تاریخ جلالی، فرمت‌ها */
'use strict';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
/* در رابط انگلیسی (I18n.lang==='en') ارقام لاتین می‌مانند؛ تست‌ها I18n ندارند → fa */
function useFaDigits() {
  return typeof I18n === 'undefined' || I18n.faDigits;
}
function faNum(n) {
  if (!useFaDigits()) return String(n).replace(/[۰-۹]/g, ch => '0123456789'[+'۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)]);
  return String(n).replace(/[0-9]/g, d => FA_DIGITS[+d]);
}
function toEnDigits(s) {
  return String(s)
    .replace(/[۰-۹]/g, ch => '0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)])
    .replace(/[٠-٩]/g, ch => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(ch)]);
}

/* ---- تبدیل میلادی → جلالی (الگوریتم استاندارد) ---- */
function div(a, b) { return ~~(a / b); }

function gregorian_to_jalali(gy, gm, gd) {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = (gy <= 1600) ? 0 : 979;
  gy -= (gy <= 1600) ? 621 : 1600;
  const gy2 = (gm > 2) ? (gy + 1) : gy;
  let days = (365 * gy) + div(gy2 + 3, 4) - div(gy2 + 99, 100)
           + div(gy2 + 399, 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * div(days, 12053);
  days %= 12053;
  jy += 4 * div(days, 1461);
  days %= 1461;
  if (days > 365) {
    jy += div(days - 1, 365);
    days = (days - 1) % 365;
  }
  const jm = (days < 186) ? 1 + div(days, 31) : 7 + div(days - 186, 30);
  const jd = 1 + ((days < 186) ? (days % 31) : ((days - 186) % 30));
  return [jy, jm, jd];
}

function jalali_to_gregorian(jy, jm, jd) {
  let gy = (jy <= 979) ? 621 : 1600;
  jy -= (jy <= 979) ? 0 : 979;
  let days = (365 * jy) + div(jy, 33) * 8 + div((jy % 33) + 3, 4)
           + 78 + jd + ((jm < 7) ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
  gy += 400 * div(days, 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * div(--days, 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * div(days, 1461);
  days %= 1461;
  if (days > 365) {
    gy += div(days - 1, 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const sal_a = [0, 31, ((gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0)) ? 29 : 28,
                 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm;
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];
  return [gy, gm, gd];
}

const J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
                  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];

function jDate(ms) {
  const d = new Date(ms);
  const [jy, jm, jd] = gregorian_to_jalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  return {y: jy, m: jm, d: jd, H: d.getHours(), M: d.getMinutes()};
}

function pad2(n) { return String(n).padStart(2, '0'); }

/* «۱۴۰۳/۰۵/۰۱ ۱۲:۳۰» در fa؛ «2025-09-16 12:30» در en (تقویم میلادی/لاتین) */
function faDateTime(ms) {
  const d = new Date(ms);
  if (typeof I18n !== 'undefined' && I18n.lang === 'en')
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const j = jDate(ms);
  return faNum(`${j.y}/${pad2(j.m)}/${pad2(j.d)} ${pad2(j.H)}:${pad2(j.M)}`);
}
/* «۱ مرداد ۱۴۰۳» در fa؛ «16 Sep 2025» در en */
function faDateLong(ms) {
  const d = new Date(ms);
  if (typeof I18n !== 'undefined' && I18n.lang === 'en') {
    const EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${d.getDate()} ${EN[d.getMonth()]} ${d.getFullYear()}`;
  }
  const j = jDate(ms);
  return `${faNum(j.d)} ${J_MONTHS[j.m - 1]} ${faNum(j.y)}`;
}
/* «۱۲:۳۰» */
function faTime(ms) {
  const d = new Date(ms);
  return faNum(`${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
}
/* پارس ورودی کاربر «1403/05/01» یا «۱۴۰۳/۰۵/۰۱» (+اختیاری « 12:30») → ms */
function parseJalaliInput(s) {
  s = toEnDigits(s).trim().replace(/[.\\-]/g, '/');
  const m = s.match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (!m) return null;
  let y = +m[1]; if (y < 200) y += 1300;
  const mo = +m[2], d = +m[3], H = m[4] ? +m[4] : 0, M = m[5] ? +m[5] : 0;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || H > 23 || M > 59) return null;
  const [gy, gmo, gd] = jalali_to_gregorian(y, mo, d);
  return new Date(gy, gmo - 1, gd, H, M, 0).getTime();
}

/* ---- قیمت و حجم ---- */
function fmtPrice(v, prec) {
  if (v == null || !isFinite(v)) return '—';
  if (prec == null) {
    prec = v >= 1000 ? 0 : v >= 10 ? 2 : v >= 1 ? 3 : v >= 0.01 ? 4 : 6;
  }
  const s = v.toLocaleString('en-US', {
    minimumFractionDigits: prec, maximumFractionDigits: prec});
  return faNum(s);
}
function fmtCompact(v) {
  if (v == null || !isFinite(v)) return '—';
  const tt = (typeof t !== 'undefined') ? t : k => k;
  const abs = Math.abs(v);
  if (abs >= 1e9)  return faNum((v / 1e9).toFixed(2)) + ' ' + tt('num.b');
  if (abs >= 1e6)  return faNum((v / 1e6).toFixed(2)) + ' ' + tt('num.m');
  if (abs >= 1e3)  return faNum((v / 1e3).toFixed(1)) + ' ' + tt('num.k');
  return faNum(v.toFixed(0));
}
function fmtMoney(v, prec = 0) {
  if (v == null || !isFinite(v)) return '—';
  const neg = v < 0;
  const s = Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: prec, maximumFractionDigits: prec});
  return (neg ? '−' : '') + faNum(s);
}
function fmtPct(v) {
  if (v == null || !isFinite(v)) return '—';
  const ps = (typeof pctSign !== 'undefined') ? pctSign() : '٪';
  return (v > 0 ? '+' : v < 0 ? '−' : '') + faNum(Math.abs(v).toFixed(2)) + ps;
}

/* صدازدن امن (برای اسکریپت‌های جدا) */
if (typeof window !== 'undefined') window.faFmt = {
  faNum, toEnDigits, faDateTime, faDateLong, faTime, parseJalaliInput,
  fmtPrice, fmtCompact, fmtMoney, fmtPct, jDate, gregorian_to_jalali,
  jalali_to_gregorian,
};
