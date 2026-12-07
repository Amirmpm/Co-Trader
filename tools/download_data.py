#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
دانلود داده‌های تاریخی «کوتریدر (CoTrader)»
- بایننس (آرشیو ماهانه + REST برای روزهای اخیر + API روزانه)
  * اول اتصال مستقیم امتحان می‌شود؛ اگر نشد پروکسی (اگر در تنظیمات ثبت باشد)
- یاهو فایننس (فیوچرز طلا/نقره/نفت، فارکس، شاخص‌ها) — مستقیم، در صورت خطا با پروکسی

آدرس پروکسی از سه جا خوانده می‌شود (ترتیب اولویت):
  1) فلگ خط فرمان  --proxy http://127.0.0.1:3067
  2) فایل تنظیمات  data/config.json  {"proxy": "http://127.0.0.1:3067"}
  3) متغیر محیطی   COTRADER_PROXY

خروجی: data/*.json.gz (فشرده، مرورگر با DecompressionStream بازش می‌کند)
"""
import csv
import gzip
import io
import json
import os
import re
import subprocess
import sys
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
CONFIG = os.path.join(DATA, 'config.json')
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/124.0 Safari/537.36')
LOG = os.path.join(DATA, '_download_log.txt')

# نماد ← (فایل، ارقام اعشار قیمت)
CRYPTO = {
    'BTCUSDT': ('btc', 1),
    'PAXGUSDT': ('paxg', 2),
    'ETHUSDT': ('eth', 2),
    'EURUSDT': ('eurusd', 5),
}
YAHOO = {
    'CL=F': ('oil', 2),     # نفت WTI
    'GC=F': ('goldf', 1),   # طلا فیوچرز کومکس ≈ XAUUSD
    'SI=F': ('xagusd', 3),  # نقره فیوچرز کومکس ≈ XAGUSD
}

# وضعیت پروکسی (در main() پر می‌شود)
PROXY_ADDR = None          # None یا آدرس پروکسی
_DIRECT_OK = None          # None = هنوز آزمایش نشده؛ True/False نتیجهٔ آخرین آزمایش


def load_proxy_config(cli_proxy=None):
    """پروکسی از CLI ← فایل config.json ← متغیر محیطی."""
    global PROXY_ADDR
    if cli_proxy:
        PROXY_ADDR = cli_proxy.strip().rstrip('/') or None
        return PROXY_ADDR
    try:
        with open(CONFIG, encoding='utf-8') as f:
            addr = (json.load(f).get('proxy') or '').strip()
        if addr:
            PROXY_ADDR = addr.rstrip('/')
    except Exception:
        pass
    if not PROXY_ADDR:
        env = (os.environ.get('COTRADER_PROXY') or '').strip()
        if env:
            PROXY_ADDR = env.rstrip('/')
    return PROXY_ADDR


def probe_direct(timeout=4):
    """آیا بایننس بدون پروکسی در دسترس است؟ (نتیجه کش می‌شود)"""
    global _DIRECT_OK
    if _DIRECT_OK is not None:
        return _DIRECT_OK
    try:
        r = subprocess.run(
            ['curl', '-sS', '-m', str(timeout), '-A', UA,
             'https://api.binance.com/api/v3/ping'],
            capture_output=True, text=True, timeout=timeout + 5)
        _DIRECT_OK = (r.returncode == 0 and '{}' in (r.stdout or ''))
    except Exception:
        _DIRECT_OK = False
    log(f'اتصال مستقیم به بایننس: {"برقرار" if _DIRECT_OK else "ناموفق"}'
        + (f' ← پروکسی {PROXY_ADDR}' if (not _DIRECT_OK and PROXY_ADDR) else ''))
    return _DIRECT_OK


def months_back(n=24):
    """n ماه کامل اخیر (ماه جاری هم شامل است؛ اگر آرشیو نداشته باشد رد می‌شود)."""
    today = datetime.now(timezone.utc)
    y, m = today.year, today.month
    out = []
    for _ in range(n):
        out.append(f'{y:04d}-{m:02d}')
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    return list(reversed(out))


MONTHS = months_back(24)


def resolve_short_to_sym(short):
    """کلید کوتاه مانیفست (مثل btc) را به نماد کامل (BTCUSDT) ترجمه کن."""
    for sym in {**CRYPTO, **YAHOO}:
        if get_short(sym) == short.lower():
            return sym
    # مانیفستِ ذخیره‌شده را هم بگرد
    p = os.path.join(DATA, 'manifest.json')
    try:
        with open(p, encoding='utf-8') as f:
            for s in json.load(f).get('symbols', []):
                if str(s.get('short') or '').lower() == short.lower():
                    return s['sym']
    except Exception:
        pass
    return None


def log(msg):
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    try:
        with open(LOG, 'a', encoding='utf-8') as f:
            f.write(line + '\n')
    except Exception:
        pass


def curl(url, out_path, use_proxy, retries=3, timeout=180):
    """دانلود با curl با fallback پروکسی.
    خروجی: کد HTTP ('200'، '404'، ...) به‌صورت رشته؛ '0' یعنی خطای شبکه.
    404 بدون تلاش مجدد برگردانده می‌شود (فایلِ واقعاً موجود نیست)."""
    def _run(px):
        cmd = ['curl', '-sS', '-L', '--max-time', str(timeout), '-A', UA,
               '-w', '%{http_code}', '-o', out_path, url]
        if px:
            cmd[1:1] = ['-x', px]
        r = subprocess.run(cmd, capture_output=True, text=True,
                           timeout=timeout + 30)
        return (r.stdout or '').strip()[-3:]

    def _proxy_on():
        return bool(use_proxy and PROXY_ADDR)

    # ترتیب تلاش: مستقیم اول (برای بایننس اگر تست شد و جواب داد)، بعد پروکسی
    direct_first = True
    if use_proxy and PROXY_ADDR and not probe_direct():
        direct_first = False          # مستقیم قطع است → پروکسی اول
    plans = []
    if direct_first:
        plans.append(None)
        if _proxy_on():
            plans.append(PROXY_ADDR)
    else:
        plans.append(PROXY_ADDR)
        plans.append(None)

    for attempt in range(1, retries + 1):
        for px in plans:
            if os.path.exists(out_path):
                os.remove(out_path)
            try:
                code = _run(px)
                if code == '200' and os.path.exists(out_path) \
                        and os.path.getsize(out_path) > 50:
                    return '200'
                if code == '404':
                    return '404'      # فایل نیست؛ تلاش مجدد بی‌فایده است
                log(f'  HTTP {code or "?"} ← {url[-70:]}'
                    + (f' (پروکسی)' if px else ' (مستقیم)') + f' تلاش {attempt}')
            except Exception as e:
                log(f'  خطا {e} ← {url[-70:]} تلاش {attempt}')
        time.sleep(min(2 * attempt, 6))
    return '0'


def parse_binance_csv(raw_bytes):
    """CSV بایننس → [[ts_ms,o,h,l,c,v],...] — هدر و میکروثانیه را هم هندل می‌کند."""
    text = raw_bytes.decode('utf-8', errors='replace')
    rows = []
    for row in csv.reader(io.StringIO(text)):
        if not row or len(row) < 6:
            continue
        if not row[0].strip().replace('.', '', 1).isdigit():
            continue  # ردیف هدر
        ts = float(row[0])
        if ts > 4e12:          # میکروثانیه (فایل‌های جدید بایننس)
            ts /= 1000.0
        o, h, l, c, v = (float(row[1]), float(row[2]), float(row[3]),
                         float(row[4]), float(row[5]))
        rows.append([int(ts // 60000) * 60000, o, h, l, c, v])
    rows.sort(key=lambda r: r[0])
    return rows


def dedupe(rows):
    seen, out = set(), []
    for r in rows:
        if r[0] in seen:
            continue
        seen.add(r[0])
        out.append(r)
    out.sort(key=lambda r: r[0])
    return out


def fetch_binance_monthly(sym, tf, ym):
    """یک ماه کندل از آرشیو بایننس؛ None یعنی فایل وجود ندارد."""
    fname = f'{sym}-{tf}-{ym}.zip'
    url = (f'https://data.binance.vision/data/spot/monthly/klines/'
           f'{sym}/{tf}/{fname}')
    tmp = os.path.join(DATA, f'_tmp_{threading.get_ident()}_{ym}.zip')
    try:
        if os.path.exists(tmp):
            os.remove(tmp)
        code = curl(url, tmp, use_proxy=True)
        if code != '200':
            return None
        try:
            with zipfile.ZipFile(tmp) as z:
                name = z.namelist()[0]
                rows = parse_binance_csv(z.read(name))
            return rows
        except Exception as e:
            log(f'  خرابی زیپ {fname}: {e}')
            return None
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def fetch_binance_rest(sym, interval, start_ms, end_ms=None):
    """کندل‌های اخیر از REST بایننس (برای پرکردن فاصلهٔ آرشیو تا الان)."""
    out = []
    end = end_ms or int(time.time() * 1000)
    start = start_ms
    while start < end:
        url = (f'https://api.binance.com/api/v3/klines?symbol={sym}'
               f'&interval={interval}&startTime={start}&limit=1000')
        tmp = os.path.join(DATA, f'_tmp_rest_{threading.get_ident()}.json')
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
            if curl(url, tmp, use_proxy=True, retries=2, timeout=60) != '200':
                break
            with open(tmp, encoding='utf-8') as f:
                batch = json.load(f)
        except Exception as e:
            log(f'  خرابی REST {sym} {interval}: {e}')
            break
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)
        if not isinstance(batch, list) or not batch:
            break
        for k in batch:
            out.append([int(k[0] // 60000) * 60000, float(k[1]), float(k[2]),
                        float(k[3]), float(k[4]), float(k[5])])
        last = int(batch[-1][0])
        if len(batch) < 1000:
            break
        start = last + (60000 if interval == '5m' else 86400000)
        time.sleep(0.25)
    return dedupe(out)


def fetch_binance_daily(sym):
    """تاریخچهٔ کامل روزانه با API بایننس (صفحه‌بندی ۱۰۰۰تایی)."""
    out = []
    start = 1502928000000  # 2017-08-17 (لیست‌شدن BTC)
    now_ms = int(time.time() * 1000)
    while True:
        url = (f'https://api.binance.com/api/v3/klines?symbol={sym}'
               f'&interval=1d&startTime={start}&limit=1000')
        tmp = os.path.join(DATA, f'_tmp_api_{threading.get_ident()}.json')
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
            if curl(url, tmp, use_proxy=True, retries=2, timeout=60) != '200':
                break
            with open(tmp, encoding='utf-8') as f:
                batch = json.load(f)
        except Exception as e:
            log(f'  خرابی JSON روزانه {sym}: {e}')
            break
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)
        if not isinstance(batch, list) or not batch:
            break
        for k in batch:
            out.append([int(k[0] // 60000) * 60000, float(k[1]), float(k[2]),
                        float(k[3]), float(k[4]), float(k[5])])
        last = int(batch[-1][0])
        if len(batch) < 1000 or last >= now_ms:
            break
        start = last + 86400000
        time.sleep(0.4)
    return dedupe(out)


def fetch_yahoo(sym, interval, rng):
    """range=max برای فیوچرز کوتاه است؛ period1=0 تاریخچهٔ کامل می‌دهد."""
    if rng == 'max':
        url = (f'https://query1.finance.yahoo.com/v8/finance/chart/{sym}'
               f'?interval={interval}&period1=0&period2={int(time.time())}'
               f'&includePrePost=false')
    else:
        url = (f'https://query1.finance.yahoo.com/v8/finance/chart/{sym}'
               f'?interval={interval}&range={rng}&includePrePost=false')
    tmp = os.path.join(DATA, f'_tmp_y_{threading.get_ident()}_{interval}.json')
    try:
        if os.path.exists(tmp):
            os.remove(tmp)
        code = curl(url, tmp, use_proxy=True, retries=4, timeout=60)
        if code != '200':
            log(f'  یاهو HTTP {code} برای {sym} {interval}')
            return None
        with open(tmp, encoding='utf-8') as f:
            j = json.load(f)
    except Exception as e:
        log(f'  خطای یاهو {sym}: {e}')
        return None
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    res = (j.get('chart') or {}).get('result')
    if not res:
        log(f'  یاهو جواب خالی داد برای {sym}')
        return None
    res = res[0]
    ts = res.get('timestamp') or []
    q = (res.get('indicators') or {}).get('quote') or [{}]
    q = q[0]
    rows = []
    for i, t in enumerate(ts):
        try:
            o, h, l, c, v = (q['open'][i], q['high'][i], q['low'][i],
                             q['close'][i], q['volume'][i])
        except (TypeError, IndexError, KeyError):
            continue
        if c is None or o is None or h is None or l is None:
            continue
        rows.append([int(t) * 1000, float(o), float(h), float(l),
                     float(c), float(v or 0)])
    rows.sort(key=lambda r: r[0])
    return rows


def write_gz(fname, obj):
    path = os.path.join(DATA, fname)
    blob = json.dumps(obj, separators=(',', ':'), ensure_ascii=False)
    with gzip.open(path, 'wb', compresslevel=6) as f:
        f.write(blob.encode('utf-8'))
    return os.path.getsize(path)


def collect_symbol(sym, short, prec):
    """۵مِ ۲۴ ماه + دنبالهٔ REST تا الان + روزانهٔ کامل → دو فایل gz."""
    log(f'== {sym}: شروع (۵مِ {len(MONTHS)} ماه + روزانه) ==')
    all5 = []
    with ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(fetch_binance_monthly, sym, '5m', ym): ym
                for ym in MONTHS}
        done_n = 0
        for fut in as_completed(futs):
            ym = futs[fut]
            rows = fut.result()
            if rows:
                all5.extend(rows)
                done_n += 1
                log(f'  {sym} 5m {ym}: {len(rows)} کندل ({done_n}/{len(MONTHS)} ماه)')
            else:
                log(f'  {sym} 5m {ym}: یافت نشد ({done_n}/{len(MONTHS)} ماه)')
    # دنبالهٔ اخیر: فاصلهٔ آخرین آرشیو تا الان از REST پر می‌شود
    all5 = dedupe(all5)
    if all5:
        gap_start = all5[-1][0] + 300000
        now_ms = int(time.time() * 1000)
        if now_ms - gap_start > 3600_000:
            tail = fetch_binance_rest(sym, '5m', gap_start)
            if tail:
                log(f'  {sym} 5m دنبالهٔ اخیر: {len(tail)} کندل از REST')
                all5 = dedupe(all5 + tail)
    if len(all5) < 1000:
        log(f'!! {sym}: دادهٔ ۵م بسیار کم ({len(all5)}) — ناتمام')
        return None
    n5 = write_gz(f'{short}-5m.json.gz', {
        'sym': sym, 'tf': '5m', 'prec': prec, 'rows': all5})
    log(f'  {sym} 5m کل: {len(all5)} کندل ← {n5/1e6:.1f}MB فشرده')

    daily = fetch_binance_daily(sym)
    nd = 0
    if len(daily) > 50:
        nd = write_gz(f'{short}-1d.json.gz', {
            'sym': sym, 'tf': '1d', 'prec': prec, 'rows': daily})
        log(f'  {sym} 1d کل: {len(daily)} کندل ← {nd/1e6:.2f}MB فشرده')
    return {'sym': sym, 'short': short, 'prec': prec,
            'm5': {'n': len(all5), 't0': all5[0][0], 't1': all5[-1][0]},
            'd1': {'n': len(daily), 't0': daily[0][0] if daily else None,
                   't1': daily[-1][0] if daily else None}}


def collect_yahoo(sym, short, prec):
    log(f'== {sym} (یاهو): ۵م/۶۰روز + روزانه/بیشینه ==')
    m5 = fetch_yahoo(sym, '5m', '60d')
    d1 = fetch_yahoo(sym, '1d', 'max')
    if not m5 or not d1:
        log(f'!! {sym}: دادهٔ یاهو ناقص (5m={bool(m5)}, 1d={bool(d1)})')
        return None
    n5 = write_gz(f'{short}-5m.json.gz', {
        'sym': sym, 'tf': '5m', 'prec': prec, 'rows': m5})
    nd = write_gz(f'{short}-1d.json.gz', {
        'sym': sym, 'tf': '1d', 'prec': prec, 'rows': d1})
    log(f'  {sym}: 5m={len(m5)} ({n5/1e6:.1f}MB) — 1d={len(d1)} ({nd/1e6:.2f}MB)')
    return {'sym': sym, 'short': short, 'prec': prec, 'source': 'yahoo',
            'm5': {'n': len(m5), 't0': m5[0][0], 't1': m5[-1][0]},
            'd1': {'n': len(d1), 't0': d1[0][0], 't1': d1[-1][0]}}


def sample_mode():
    """دادهٔ ساختگی کوچک برای تست اولیهٔ اپ (قبل از رسیدن دادهٔ واقعی)."""
    import math
    random_months = 8 * 30 * 24 * 12  # ۸ ماه ۵م
    log('== حالت نمونه: تولید دادهٔ ساختگی ==')
    manifest = []
    for sym, (short, prec) in {**CRYPTO, **YAHOO}.items():
        price = {'BTCUSDT': 65000, 'ETHUSDT': 3200, 'PAXGUSDT': 2400,
                 'EURUSDT': 1.08, 'CL=F': 78, 'GC=F': 2300}[sym]
        rows5, p = [], price
        t0 = int(time.time() * 1000) - random_months * 300000
        for i in range(random_months):
            drift = math.sin(i / 700) * price * 0.0004
            shock = (hash((sym, i)) % 1000 - 500) / 500 * price * 0.0018
            o = p
            c = max(p + drift + shock, price * 0.4)
            h = max(o, c) * (1 + abs(shock) / price * 0.5)
            l = min(o, c) * (1 - abs(shock) / price * 0.5)
            rows5.append([t0 + i * 300000, o, h, l, c,
                          50 + (hash((sym, i, 'v')) % 100)])
            p = c
        rows1d = rows5[::288]
        write_gz(f'{short}-5m.json.gz', {'sym': sym, 'tf': '5m',
                                         'prec': prec, 'rows': rows5})
        write_gz(f'{short}-1d.json.gz', {'sym': sym, 'tf': '1d',
                                         'prec': prec, 'rows': rows1d})
        manifest.append({'sym': sym, 'short': short, 'prec': prec,
                         'sample': True,
                         'm5': {'n': len(rows5), 't0': rows5[0][0],
                                't1': rows5[-1][0]},
                         'd1': {'n': len(rows1d), 't0': rows1d[0][0],
                                't1': rows1d[-1][0]}})
        log(f'  {sym}: {len(rows5)} کندل ساختگی')
    write_gz('manifest.json.gz', {'generated': time.time() * 1000,
                                  'sample': True, 'symbols': manifest})
    with open(os.path.join(DATA, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump({'generated': time.time() * 1000, 'sample': True,
                   'symbols': manifest}, f, ensure_ascii=False, indent=1)
    log('== دادهٔ نمونه آماده شد ==')


def get_prec(sym):
    """دقت قیمت برای نمادهای جدید — بر اساس نوع نماد."""
    if sym.endswith('=X'):
        return 5
    price_hint = {
        'SOLUSDT': 2, 'XRPUSDT': 4, 'DOGEUSDT': 5, 'ADAUSDT': 4,
        'BNBUSDT': 2, 'LINKUSDT': 3, 'LTCUSDT': 2, 'AVAXUSDT': 3,
    }
    return price_hint.get(sym, 2 if 'USDT' in sym else 3)


def get_short(sym):
    """نام کوتاه برای فایل‌ها — باید با کلیدهای SYMBOLS در js/data.js یکی باشد."""
    # نمادهایی که قاعدهٔ عمومی با data.js فرق می‌اندازند:
    # EURUSD=X باید eurusdx شود (eurusd با EURUSDT تصادم دارد)؛ بقیه بی‌پسوند
    overrides = {'GBPUSD=X': 'gbpusdx', 'USDJPY=X': 'usdjpyx',
                 'EURUSD=X': 'eurusdx', 'AUDUSD=X': 'audusd',
                 'USDCAD=X': 'usdcad', 'USDCHF=X': 'usdchf',
                 'BTC-USD': 'btcusd', 'ETH-USD': 'ethusd',
                 'GC=F': 'goldf', 'CL=F': 'oil', 'SI=F': 'xagusd',
                 'NG=F': 'ngf', 'BZ=F': 'bzf',
                 'EURUSDT': 'eurusd',   # قاعدهٔ عمومی «eur» می‌دهد — درستش eurusd است
                 '^DJI': 'dji', '^NDX': 'ndx', '^GSPC': 'spx', '^IXIC': 'ixic'}
    if sym.upper() in overrides:
        return overrides[sym.upper()]
    return sym.lower().replace('=x', '').replace('usdt', '') if sym.endswith('USDT') else \
           sym.lower().replace('=x', 'x').replace('^', 'idx').replace('=', '')


def write_manifest(manifest):
    with open(os.path.join(DATA, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    write_gz('manifest.json.gz', manifest)


def merge_manifest(new_infos):
    """مانیفست موجود را بخوان، نمادهای جدید را جایگزین/اضافه کن."""
    p = os.path.join(DATA, 'manifest.json')
    try:
        with open(p, encoding='utf-8') as f:
            man = json.load(f)
    except Exception:
        try:
            with gzip.open(os.path.join(DATA, 'manifest.json.gz'), 'rt', encoding='utf-8') as f:
                man = json.load(f)
        except Exception:
            man = {'generated': 0, 'sample': False, 'symbols': []}
    by_sym = {s['sym']: s for s in man.get('symbols', [])}
    for info in new_infos:
        by_sym[info['sym']] = info
    man['symbols'] = list(by_sym.values())
    man['generated'] = time.time() * 1000
    # اگر همهٔ ردیف‌های مانیفست نمونه‌اند «sample» می‌ماند؛ با رسیدن دادهٔ واقعی false می‌شود
    man['sample'] = bool(man['symbols']) and all(s.get('sample') for s in man['symbols'])
    write_manifest(man)


def main():
    os.makedirs(DATA, exist_ok=True)
    args = sys.argv[1:]

    # پروکسی: --proxy URL  |  data/config.json  |  COTRADER_PROXY
    cli_proxy = None
    if '--proxy' in args:
        i = args.index('--proxy')
        if i + 1 < len(args):
            cli_proxy = args[i + 1]
            args = args[:i] + args[i + 2:]
    load_proxy_config(cli_proxy)
    if '--no-proxy' in args:
        global PROXY_ADDR
        PROXY_ADDR = None
        args = [a for a in args if a != '--no-proxy']

    if '--sample' in args:
        sample_mode()
        return

    # حالت «فقط این نماد را به‌روز کن» — برای دکمهٔ پنل مدیریت
    # ورودی می‌تواند نماد کامل (BTCUSDT) یا کلید کوتاه مانیفست (btc) باشد
    only_idx = args.index('--only') if '--only' in args else -1
    if only_idx >= 0 and only_idx + 1 < len(args):
        tok = args[only_idx + 1].upper()
        if tok not in {**CRYPTO, **YAHOO}:
            tok = resolve_short_to_sym(tok) or tok
        targets = [tok]
    else:
        targets = args  # هر آرگومان دیگری هم نماد در نظر گرفته می‌شود

    # افزودن نماد جدید (از پنل مدیریت یا خط فرمان)
    add_idx = args.index('--add') if '--add' in args else -1
    if add_idx >= 0 and add_idx + 1 < len(args):
        sym = args[add_idx + 1].upper()
        src = 'binance'
        for a in args[add_idx + 2:]:
            if a.lower() == 'yahoo':
                src = 'yahoo'
                break
        info = collect_yahoo(sym, get_short(sym), get_prec(sym)) if src == 'yahoo' \
            else collect_symbol(sym, get_short(sym), get_prec(sym))
        if info:
            merge_manifest([info])
            log(f'== {sym} به مانیفست اضافه شد ==')
        else:
            log(f'!! {sym}: دانلود ناموفق — به مانیفست اضافه نشد')
        return

    # بازسازی مانیفست بدون دانلود (اگر فایل‌ها دستی اضافه شده‌اند)
    if '--rebuild-manifest' in args:
        infos = []
        for f in os.listdir(DATA):
            m = re.match(r'^(.+)-5m\.json\.gz$', f)
            if not m:
                continue
            short = m.group(1)
            try:
                with gzip.open(os.path.join(DATA, f), 'rt', encoding='utf-8') as fh:
                    j = json.load(fh)
                with gzip.open(os.path.join(DATA, f'{short}-1d.json.gz'), 'rt', encoding='utf-8') as fh:
                    jd = json.load(fh)
                infos.append({'sym': j.get('sym', short), 'short': short, 'prec': j.get('prec', 2),
                              'm5': {'n': len(j['rows']), 't0': j['rows'][0][0], 't1': j['rows'][-1][0]},
                              'd1': {'n': len(jd['rows']), 't0': jd['rows'][0][0], 't1': jd['rows'][-1][0]}})
            except Exception as e:
                log(f'!! {short}: {e}')
        write_manifest({'generated': time.time() * 1000, 'sample': False, 'symbols': infos})
        log(f'== مانیفست بازسازی شد: {len(infos)} نماد ==')
        return

    # انتخاب نمادها: کلیدهای شناخته‌شده + هر نماد اضافی از خط فرمان
    known = {**CRYPTO, **YAHOO}
    chosen = {}
    for t in targets:
        if t in known:
            chosen[t] = known[t]
        elif t.upper() in known:
            chosen[t.upper()] = known[t.upper()]
        else:
            # نماد ناشناخته: خودکار منبع تشخیص بده
            sym_u = t.upper()
            src_short = get_short(sym_u)
            chosen[sym_u] = (src_short, get_prec(sym_u))

    if not chosen:
        chosen = known   # پیش‌فرض: همه

    manifest = {'generated': time.time() * 1000, 'sample': False, 'symbols': []}
    for sym, (short, prec) in chosen.items():
        # منبع: فیوچرز/ارز یاهو، بقیه بایننس — مثل جدول‌های بالا
        if sym in YAHOO or sym.endswith('=X') or sym.startswith('^') or sym.endswith('=F'):
            info = collect_yahoo(sym, short, prec)
        else:
            info = collect_symbol(sym, short, prec)
        if info:
            manifest['symbols'].append(info)
    merge_manifest(manifest['symbols'])
    log(f'== تمام شد: {len(manifest["symbols"])} نماد پردازش شد ==')


if __name__ == '__main__':
    main()
