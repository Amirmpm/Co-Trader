# 🕯️ کوتریدر (Co-Trader)

Local-first, bilingual (فارسی/English) market-replay and trading-practice simulator. The production application is a static HTML/CSS/vanilla-JavaScript SPA with an offline-installable PWA shell. It is educational software, not a brokerage or financial-advice service.

## Run locally

For a production-like static preview (no application API):

```bash
python -m http.server 8619 --bind 127.0.0.1
# open http://localhost:8619
```

For the retained Windows/local-development workflow, run `run.bat` or `python serve.py`. That optional Python server adds the `/admin` data-management panel and local `/api/*` utilities. It binds to loopback and is **not** part of the production deployment. The application hides its admin entry point outside localhost and the static data loader never calls `/api/*`.

A service worker requires a secure context: `localhost` works for development; deployed PWA use requires HTTPS.

## Packaged market data

This checkout ships one validated dataset, not the much larger historical catalog described in older versions of the README.

| Instrument | 5-minute candles | Daily candles | Coverage (UTC) |
|---|---:|---:|---|
| BTCUSDT Spot (`btc`) | 52,992 | 184 derived | 2026-05-01 00:00 through 2026-10-31 23:55 |

- Source snapshots: the third-party [Binance CSV mirror](https://github.com/k31737946/crypto-market-data), retrieved and validated on 2026-12-07.
- Verified locally: expected five-minute spacing, zero gaps, zero duplicates, valid OHLCV, source SHA-256 hashes, and deterministic gzip output.
- Not independently certified: exchange authenticity of the third-party mirror. The manifest records provenance and exact hashes rather than claiming direct exchange certification.
- Daily candles are UTC aggregations of the packaged five-minute series; they are not a separately downloaded daily feed.
- 15m, 1h and 4h views are aggregated in the browser from the five-minute data.
- Other registered instruments remain supported by the calculation/UI code, but have **no packaged history in this checkout**. They must be packaged and added to the manifest before they appear as usable datasets. The historical scenario module remains in the code, but no `data/scenarios.json` is packaged, so older out-of-range scenario presets must not be treated as available data.

Exact counts, ranges, source hashes and output hashes are in [`data/manifest.json`](data/manifest.json) and [`data/validation-report.json`](data/validation-report.json).

### Rebuild static data (development only)

```bash
python tools/package_static_data.py --help
python tools/package_static_data.py \
  --input-dir ./downloads --output data \
  --symbol BTCUSDT --short btc --precision 1 \
  --source-name "Binance Spot public market data (CSV mirror)" \
  --source-url https://github.com/k31737946/crypto-market-data
```

Inputs are monthly `BTCUSDT-5m-YYYY-MM.csv` snapshots. The packager aborts on invalid/duplicate rows or unexpected gaps; it never synthesizes, forward-fills or repairs candles. `--expected-sha256 file=hash` can pin trusted inputs, and `--allow-gaps` is available only when a known exchange closure must be represented explicitly. The retained `tools/download_data.py`, `fix_yahoo_daily.py`, `serve.py` and `admin.html` remain local development utilities. Production browsers do not run them.

## Features

- **Replay and charting:** random/date-selected sessions, Jalali date entry, 0.5×–50× playback, single/ten-bar stepping, edge offset, pan/zoom/crosshair, canvas drawing tools (trend, ray, horizontal level, rectangle, ruler), and persistent per-symbol drawings.
- **Trading Focus:** long/short simulated positions, stop by price/pips/percent, reward-risk and manual targets, automatic position sizing, live position lines, wallet/equity/history, FX quote conversion and contract multipliers. Costs include half-spread entry/exit, market slippage, commission and funding.
- **Prediction mode:** anonymous replay with click-selected stops and RR-based resolution; identity is revealed only after the round completes.
- **Analysis:** local EMA/RSI/ATR analysis without a key. Optional user-configured OpenAI-compatible analysis/chat is a direct browser-to-provider request, not app telemetry.
- **Learning:** Academy, daily practice, drills, six-axis Skills radar, prop-challenge simulation, Coach/Mentor, mistake tagging and personal lessons.
- **Journal:** notes, CSV export, equity/R statistics, drawdown/recovery, heatmaps, Monte Carlo, buy-and-hold comparison and validated backup/restore.
- **Workspaces:** Trading Focus, Analysis and Learning layouts; saved custom layouts; persistent side-panel width/visibility; light/dark/system theme; font size, density and reduced-motion controls.
- **Accessibility:** keyboard command palette (`Ctrl/Cmd+K`), side-tab arrow navigation, labeled controls, visible focus, dialog focus containment/return, replay keyboard shortcuts, chart text readout, skip link and responsive mobile layouts.

Older feature claims about automatic server backups, usage counters, in-app production downloads, 24-month multi-asset history and a packaged scenario library are intentionally not carried forward.

## Storage, backup and privacy

- Preferences, wallet/trades, notes, drawings, sessions and learning progress are local-first in versioned `localStorage` keys. Migration creates a recovery snapshot and preserves unrelated keys.
- Large market datasets are cached separately in IndexedDB. Clearing that cache does not delete trades or notes.
- Backups are size-limited, schema-checked and integrity-checked before import. Restore is atomic with rollback on write failure. Legacy v1 wallet/notes backups remain supported.
- AI credentials are sensitive. They are excluded from backups unless the user explicitly opts in during export, and excluded from restore unless the user explicitly consents during import.
- `cot.debug.errors` contains a bounded local error log; no telemetry endpoint is required or contacted by the application.
- Users should export backups before clearing site data. Browser storage is not a substitute for an external backup.

## PWA and safe updates

`manifest.webmanifest`, `service-worker.js`, `icons/icon-192.png` and `icons/icon-512.png` provide the install shell. The worker:

1. precaches the complete shell and packaged datasets transactionally;
2. refuses to activate a partial install;
3. keeps the previous cache usable until an update is explicitly activated;
4. shows an update banner instead of forcing an immediate reload;
5. serves a cached navigation fallback and same-origin static assets offline;
6. never caches `/api/*` responses or sends telemetry.

**Release requirement:** bump `VERSION` in `service-worker.js` whenever any precached file changes. Each release must use a new isolated cache name. `_headers` supplies CSP and cache policy on Cloudflare Pages; the simple Python preview does not parse `_headers`.

## Static deployment (Cloudflare Pages)

- Build command: **none**.
- Build output directory: repository root (or publish the same static subset, including `data/`, `fonts/`, `icons/` and `_headers`).
- Do not configure Pages Functions, Workers, a server database or mandatory analytics.
- Keep every asset below Cloudflare's 25 MiB per-file limit. The packaged gzip files are approximately 0.97 MB combined.
- Serve over HTTPS. Verify `/manifest.webmanifest`, `/service-worker.js`, `/data/manifest.json` and both gzip files return successfully.
- After deployment, test first install, offline reload, update activation, backup/restore and the installed-app UI on target browsers. Deployment itself has **not** been performed by this repository work.

Cloudflare Pages limits checked 2026-12-07: 25 MiB per asset; 20,000 files on Free or 100,000 on paid plans (the paid increase requires the documented `PAGES_WRANGLER_MAJOR_VERSION=4` setting); 20-minute build timeout. See [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/).

## Tests and verification

```bash
npm install
npm test                 # 14 Node unit/contract/data suites
npm run test:boot        # strict DOM boot: 301 real elements, no missing-element crash
npm run test:browser     # 11 Chromium integration/accessibility/offline tests
npm run test:a11y        # axe WCAG 2.2 A/AA subset
# In another terminal:
python -m http.server 4173 --bind 127.0.0.1
npm run test:lighthouse  # writes ignored lighthouse-report.html
```

Browser tests use Playwright, axe-core and Lighthouse as development-only dependencies. On Linux x64, the test configuration uses the npm-distributed `@sparticuz/chromium` binary so the sandbox does not need an external browser download. On other platforms, install Playwright Chromium with `npx playwright install chromium` and set `COTRADER_SYSTEM_CHROMIUM=1` to use the local browser.

Automated checks cover financial sizing/PnL/costs/aggregation, manifest and OHLC validation, static data hashes/loading/offline fallback, storage migration/backup/rollback, static-only architecture, real browser startup, responsive overflow, command navigation, onboarding/help, dataset caching, drawing/resizer persistence, service-worker offline reload/update, CSP compatibility and axe rules. They do not replace manual screen-reader, physical-device, cross-browser or deployed-PWA testing.

Latest local Lighthouse result: **Performance 59, Accessibility 100, Best Practices 100, SEO 100**, with FCP 1.6 s, LCP 11.4 s, TBT 610 ms and CLS 0. The LCP/main-thread cost remains a known limitation; see the engineering report rather than treating the accessibility scores as full WCAG certification.

See [`docs/architecture-and-audit.md`](docs/architecture-and-audit.md) for the engineering report, measured results and remaining limitations.

## Repository map

```text
index.html                 SPA shell and controls
manifest.webmanifest       PWA metadata
service-worker.js          versioned offline shell/update lifecycle
_headers                   Cloudflare security/cache headers
css/style.css              base styles and font
css/redesign.css           design tokens and visual system
css/terminal.css           workspace/responsive/accessibility primitives
js/market.js               shared instrument registry and OHLC validation
js/data.js                 static gzip loader and IndexedDB fallback
js/storage.js              migration, validated backup and atomic restore
js/offline-store.js        IndexedDB dataset cache
js/workspace.js            layouts, theme, resizer and command palette
js/a11y.js                 dialog focus management
js/onboarding.js           bilingual local product tour
js/pwa.js                  install/update/offline UX
js/trade.js                simulated positions, risk, FX and contract calculations
js/costs.js                spread/slippage/commission/funding helpers
js/chart.js                canvas chart engine
js/tools.js                drawing tools
js/journal.js              journal, metrics and backup UI
data/                      packaged BTCUSDT assets and provenance
icons/                     SVG and 192/512 PNG app icons
tools/                     local data packaging, strict boot and Lighthouse utilities
test/                      Node suites and Playwright browser tests
serve.py, admin.html       optional loopback-only development utilities
```
