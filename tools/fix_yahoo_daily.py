#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""تکمیل تاریخچهٔ روزانهٔ فیوچرزهای یاهو با period1=0"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')

from download_data import fetch_yahoo, write_gz, log  # noqa: E402

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data'))

manifest = json.load(open('manifest.json', encoding='utf-8'))
for entry in manifest['symbols']:
    if entry.get('source') != 'yahoo':
        continue
    short, sym, prec = entry['short'], entry['sym'], entry['prec']
    log(f'== {sym}: دریافت مجدد روزانه با period1=0 ==')
    d1 = fetch_yahoo(sym, '1d', 'max')
    if d1 and len(d1) > entry['d1']['n']:
        old = entry['d1']['n']
        write_gz(f'{short}-1d.json.gz', {'sym': sym, 'tf': '1d', 'prec': prec, 'rows': d1})
        entry['d1'] = {'n': len(d1), 't0': d1[0][0], 't1': d1[-1][0]}
        log(f'  {sym} 1d: {len(d1)} کندل (قبلاً {old})')
    else:
        log(f'  {sym} 1d: بهبود نیافت ({len(d1) if d1 else 0})')

json.dump(manifest, open('manifest.json', 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
log('== مانیفست به‌روز شد ==')
