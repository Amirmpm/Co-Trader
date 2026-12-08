#!/usr/bin/env python3
"""Package verified Binance kline CSV snapshots into deterministic static assets.

This is a local build-time utility. Production browsers never execute it and
never contact an API. No candles are synthesized, filled, or repaired: invalid
or duplicate rows abort the build. Daily candles are UTC aggregations of the
verified five-minute series and are labelled as derived in the manifest.

Example:
  python tools/package_static_data.py --input-dir ./downloads --output data \
    --symbol BTCUSDT --short btc --source-name "Binance Spot CSV mirror" \
    --source-url https://github.com/k31737946/crypto-market-data \
    --expected-sha256 BTCUSDT-5m-2026-05.csv=780e4e...
"""
from __future__ import annotations
import argparse
import csv
import gzip
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

BAR_MS = 300_000
DAY_MS = 86_400_000


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_and_validate(paths: list[Path]):
    rows = {}
    for path in paths:
        with path.open(newline='', encoding='utf-8-sig') as handle:
            reader = csv.DictReader(handle)
            required = {'open_time', 'open', 'high', 'low', 'close', 'volume'}
            if not required.issubset(reader.fieldnames or []):
                raise ValueError(f'{path}: missing columns {required - set(reader.fieldnames or [])}')
            for line, row in enumerate(reader, 2):
                try:
                    ts = int(row['open_time'])
                    values = [float(row[key]) for key in ('open', 'high', 'low', 'close', 'volume')]
                except (TypeError, ValueError) as exc:
                    raise ValueError(f'{path}:{line}: non-numeric OHLCV') from exc
                o, h, low, c, volume = values
                if ts < 0 or ts % BAR_MS:
                    raise ValueError(f'{path}:{line}: timestamp is not UTC-aligned')
                if not all(value == value and abs(value) != float('inf') for value in values):
                    raise ValueError(f'{path}:{line}: non-finite OHLCV')
                if h < max(o, c) or low > min(o, c) or h < low or volume < 0:
                    raise ValueError(f'{path}:{line}: inconsistent OHLCV')
                if ts in rows:
                    raise ValueError(f'{path}:{line}: duplicate timestamp {ts}')
                rows[ts] = [ts, o, h, low, c, volume]
    ordered = [rows[ts] for ts in sorted(rows)]
    gaps = [b[0] - a[0] for a, b in zip(ordered, ordered[1:]) if b[0] - a[0] > BAR_MS]
    return ordered, gaps


def aggregate_daily(rows):
    buckets = {}
    for ts, o, h, low, c, volume in rows:
        start = ts // DAY_MS * DAY_MS
        if start not in buckets:
            buckets[start] = [start, o, h, low, c, volume]
        else:
            bucket = buckets[start]
            bucket[2] = max(bucket[2], h)
            bucket[3] = min(bucket[3], low)
            bucket[4] = c
            bucket[5] += volume
    return [buckets[key] for key in sorted(buckets)]


def write_gz(path: Path, value):
    raw = json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    path.write_bytes(gzip.compress(raw, compresslevel=9, mtime=0))
    return {'bytes': path.stat().st_size, 'sha256': sha256(path.read_bytes())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input-dir', type=Path, required=True)
    parser.add_argument('--output', type=Path, default=Path('data'))
    parser.add_argument('--symbol', required=True)
    parser.add_argument('--short', required=True)
    parser.add_argument('--precision', type=int, default=1)
    parser.add_argument('--source-url', required=True)
    parser.add_argument('--source-name', default='Binance Spot public market data (CSV mirror)')
    parser.add_argument('--expected-sha256', action='append', default=[])
    parser.add_argument('--allow-gaps', action='store_true')
    args = parser.parse_args()
    if not args.short.replace('-', '').replace('_', '').isalnum() or '/' in args.short:
        parser.error('--short must be a safe filename key')

    expected = dict(item.split('=', 1) for item in args.expected_sha256)
    paths = []
    sources = []
    for path in sorted(args.input_dir.glob(f'{args.symbol}-5m-*.csv')):
        digest = sha256(path.read_bytes())
        if path.name in expected and digest != expected[path.name]:
            parser.error(f'{path.name}: SHA-256 mismatch')
        paths.append(path)
        sources.append({'file': path.name, 'bytes': path.stat().st_size, 'sha256': digest})
    if not paths:
        parser.error(f'No {args.symbol}-5m-*.csv files in {args.input_dir}')
    if set(expected) - {path.name for path in paths}:
        parser.error('An expected source file is missing')

    rows, gaps = read_and_validate(paths)
    if gaps and not args.allow_gaps:
        parser.error(f'Data contains {len(gaps)} gaps; preserve them explicitly with --allow-gaps')
    daily = aggregate_daily(rows)
    complete_through = rows[-1][0] + BAR_MS
    args.output.mkdir(parents=True, exist_ok=True)
    pack5 = {'sym': args.symbol, 'tf': '5m', 'prec': args.precision, 'rows': rows}
    pack1 = {'sym': args.symbol, 'tf': '1d', 'prec': args.precision, 'rows': daily, 'derivedFrom': '5m'}
    m5_file = write_gz(args.output / f'{args.short}-5m.json.gz', pack5)
    d1_file = write_gz(args.output / f'{args.short}-1d.json.gz', pack1)
    entry = {
        'sym': args.symbol, 'short': args.short, 'prec': args.precision,
        'source': 'binance', 'sourceName': args.source_name, 'sourceUrl': args.source_url,
        'm5': {'n': len(rows), 't0': rows[0][0], 't1': rows[-1][0]},
        'd1': {'n': len(daily), 't0': daily[0][0], 't1': daily[-1][0]},
        'completeThrough': complete_through,
        'files': {'m5': m5_file, 'd1': d1_file}, 'sources': sources,
    }
    report = {
        'generatedAt': datetime.now(timezone.utc).isoformat(),
        'valid': True, 'symbol': args.symbol, 'm5Count': len(rows), 'd1Count': len(daily),
        'firstOpen': rows[0][0], 'lastOpen': rows[-1][0], 'completeThrough': complete_through,
        'gapCount': len(gaps), 'maxGapMs': max(gaps, default=BAR_MS),
        'duplicateCount': 0, 'invalidCount': 0, 'files': {'m5': m5_file, 'd1': d1_file},
        'sources': sources,
    }
    manifest_path = args.output / 'manifest.json'
    manifest = {'schemaVersion': 1, 'generated': report['generatedAt'], 'sample': False, 'symbols': [entry]}
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    (args.output / 'validation-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'Validated {len(rows):,} real 5m candles; {len(daily)} derived daily candles; {len(gaps)} gaps.')
    print(f'Wrote {manifest_path} and {m5_file["bytes"] + d1_file["bytes"]:,} bytes of gzip assets.')


if __name__ == '__main__':
    main()
