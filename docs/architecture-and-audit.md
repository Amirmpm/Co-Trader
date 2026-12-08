# Architecture, audit and engineering report

Date: 2026-12-07

Scope: the current `arena/3695d42c-co-trader` checkout, branched from `d74ce3e874bce230a5c991b369645791bbed0a61`.

## Executive status

The application is now a coherent static/local-first SPA with packaged real BTCUSDT history, persistent workspaces, an offline PWA shell, safer storage/backup behavior, corrected financial calculations, and automated Node plus real-Chromium verification.

This is **not** a claim of universal completion. In particular:

- no Cloudflare deployment was performed or verified;
- only BTCUSDT has packaged history in this checkout;
- the third-party data mirror is validated but not independently certified as exchange-original;
- Lighthouse performance is still limited by startup work and an 11.4 s LCP in the local throttled run;
- physical-device, screen-reader, Safari/Firefox and installed-app QA remain manual follow-up work;
- no production backend, Pages Function, Worker, database or mandatory telemetry was introduced.

## 1. Baseline audit

The starting application was a vanilla HTML/CSS/JavaScript SPA with ordered classic scripts, a canvas chart, localStorage persistence, and an optional loopback Python development server. It had no production build step or runtime package dependencies.

Material problems found and addressed:

1. `js/data.js` rewrote gzip requests to `/api/raw/...`, making production data loading depend on the local Python server.
2. The README described a large multi-asset dataset and scenario library that were absent from the checkout.
3. Settings data-download controls, automatic server backups and usage counters implied production server capabilities that a static deployment could not provide.
4. `settings.js` briefly risked being replaced by supplemental settings UI during implementation; the original API was restored and the supplement moved to `settings-ui.js`.
5. `BacktestSessions` was exposed before its IIFE finished initializing, causing a temporal-dead-zone failure.
6. Chart colors were hard-coded and did not follow theme changes.
7. There was no installable PWA shell, versioned offline cache, update consent flow, IndexedDB dataset cache, storage migration/atomic restore, command palette, persistent workspace layout, onboarding tour or shared dialog focus manager.
8. Financial paths did not consistently account for quote-currency conversion, contract multipliers, half-spread costs, gap execution, commission currency, same-boundary foreign candles or deterministic funding.
9. Browser automation, axe and Lighthouse were not part of the repository verification workflow.

## 2. Production architecture

```text
Static files on Cloudflare Pages (no build command)
├── index.html + css/ + fonts/ + icons/
├── js/                     ordered deferred classic modules
├── data/manifest.json      registered instruments + integrity metadata
├── data/*.json.gz          validated static market data
├── manifest.webmanifest    install metadata
├── service-worker.js       versioned shell cache and update lifecycle
└── _headers                CSP, security and cache policy

Browser-local persistence
├── localStorage            wallet, journal, settings, drawings, progress
├── IndexedDB               large validated dataset cache
└── local error log         bounded cot.debug.errors; no telemetry upload

Optional development only
├── serve.py                loopback server and /admin API
├── admin.html              local data-management panel
└── tools/*.py              download/package/fix utilities
```

The static loader fetches `data/manifest.json` and manifest-referenced gzip assets directly. It never calls `/api/*`. The admin entry point is hidden outside localhost. AI requests are opt-in, use a user-configured provider URL, and are not application telemetry.

`_headers` supplies `nosniff`, frame denial, referrer/permissions policy, COOP, a self-only script CSP, and cache rules. CSP compatibility was exercised in Chromium by applying the exact policy to responses. Cloudflare's parsing/delivery of `_headers` still requires deployed verification.

## 3. Design system and workspaces

- Visual tokens and component styling remain in `css/style.css` and `css/redesign.css`; `css/terminal.css` contains workspace, responsive and accessibility primitives rather than an override stack keyed to individual feature IDs.
- Trading Focus, Analysis and Learning layouts persist locally. Custom named layouts are supported.
- Side-panel width and visibility persist. The separator is keyboard-resizable and exposes `aria-valuemin`, `aria-valuemax`, `aria-valuenow` and `aria-valuetext`.
- Light/dark/system themes, font scale, density and reduced motion are persisted. Chart colors read CSS custom properties and refresh on theme changes.
- The command palette supports symbols, sections, layouts, cache/help/tour actions, arrow navigation, Enter and Escape, with focus return.
- Side tabs implement arrow/Home/End keyboard navigation. Dialogs share focus containment, accessible naming and return focus.
- Workspace controls are present in the initial HTML. This reserves their space before first paint and removed the startup layout shift.
- The font is preloaded. The full hidden settings form is rendered lazily when Settings opens rather than blocking startup.
- Mobile checks at 390×844 found no horizontal document overflow and confirmed Settings, tabs and storage controls remain usable.

## 4. Market data and integrity

Packaged assets:

| Asset | Rows | Coverage |
|---|---:|---|
| BTCUSDT 5m | 52,992 | 2026-05-01 00:00 UTC – 2026-10-31 23:55 UTC |
| BTCUSDT daily | 184 | UTC aggregation of the same series |

Validation results:

- zero invalid OHLCV rows;
- zero duplicate timestamps;
- zero unexpected five-minute gaps;
- expected source hashes matched;
- deterministic gzip outputs total 972,493 bytes;
- output hashes and source hashes are recorded in `data/validation-report.json`.

Daily data is labelled as derived. Fifteen-minute, one-hour and four-hour views use shared UTC aggregation. The manifest rejects unsafe keys, unregistered instruments, source/key mismatches, duplicate mappings, invalid coverage and missing integrity metadata.

Provenance is the third-party `k31737946/crypto-market-data` mirror. Schema, continuity and checksums were verified locally; exchange authenticity was not independently certified. Other instruments remain in the shared registry for calculations/UI but are not presented as usable packaged datasets. No scenario asset is packaged.

`tools/package_static_data.py` is a deterministic build-time utility. It aborts on invalid/duplicate rows or unexpected gaps and never synthesizes or repairs candles.

## 5. Financial integrity

Implemented and regression-tested:

- commission-aware position sizing and net stop risk;
- half-spread entry and exit costs;
- deterministic market-entry slippage;
- worse stop execution through gaps and favorable target execution through gaps;
- conservative same-candle stop/target collision handling;
- FX conversion when instrument quote currency is not USD;
- contract multiplier and tick-value PnL for futures-style instruments;
- commission in the instrument's commission currency;
- time-based funding costs;
- foreign-symbol candles cannot settle an unrelated position;
- a foreign candle sharing the settlement boundary cannot look ahead into the future;
- replay deduplication and `entryTs` fallback;
- validated wallet/settings loading.

These are simulation calculations, not a certification of broker execution, tax, margin or live-market accounting.

## 6. Storage, backup and privacy

`js/storage.js` provides:

- schema versioning and migration;
- a recovery snapshot of legacy user keys;
- preservation of unrelated localStorage keys;
- usage reporting;
- v2 backups with a deterministic integrity checksum;
- rejection of missing/failed integrity metadata;
- a 20 MiB backup limit and per-value limits;
- key allowlisting and stored wallet/schema validation;
- category-aware preview;
- explicit consent for sensitive AI-key export and import;
- atomic multi-key restore with rollback on write failure;
- legacy v1 wallet/notes compatibility.

`js/offline-store.js` stores datasets separately in IndexedDB. A browser regression found that generic IndexedDB request objects were being returned instead of their `.result`; this was fixed and a forced-network-failure browser test now proves the validated IndexedDB fallback path.

Clearing the dataset cache does not delete personal records. Browser storage remains vulnerable to users clearing site data; documentation instructs users to export backups.

## 7. PWA and updates

- Valid SVG, 192×192 PNG and 512×512 PNG icons are present and checked by tests.
- The worker precaches 33 application scripts plus styles, font, icons, manifest, validation report and both datasets.
- Installation is transactional: any failed shell asset rejects activation.
- Each release uses an isolated cache name. Old caches are removed only after successful activation.
- Updates show a banner and wait for explicit activation. The action messages the waiting worker directly.
- Initial controller claim does not reload the page; only a user-approved update does.
- Offline navigation falls back to the cached shell; same-origin static responses are cached.
- `/api/*` is bypassed.
- Dataset cache controls, storage usage and install guidance were exercised in Chromium.
- The browser `beforeinstallprompt` handler was tested with a synthetic event. This proves UI wiring, not a native OS installation dialog.

**Release requirement:** bump `VERSION` in `service-worker.js` for every release that changes a precached asset.

## 8. Accessibility

Automated WCAG 2.2 A/AA-tagged axe scanning passes for the main workspace with zero violations. Lighthouse accessibility also scores 100 in the latest local run.

Issues found and fixed during browser testing:

- invalid `tablist` roles on button groups without tab panels;
- missing labels for replay speed and edge-offset controls;
- missing separator value attributes;
- unnamed dynamically opened dialogs;
- English mode exposing Persian chart accessibility text;
- focus/shortcut behavior around controls.

The chart now exposes a localized text readout and descriptive accessible name. Dialog focus is contained and returned. Onboarding is bilingual, dismissible with Escape, and available again from the command palette.

Automated tools do not establish full WCAG conformance. Manual screen-reader, focus-order, target-size, touch, zoom/reflow and cognitive-flow testing remain necessary.

## 9. Performance work and measured result

Latest local Lighthouse 13.7.0 run against the Python static preview, Chromium 158, desktop emulation:

| Category | Score |
|---|---:|
| Performance | 59 |
| Accessibility | 100 |
| Best practices | 100 |
| SEO | 100 |

| Metric | Result |
|---|---:|
| First Contentful Paint | 1.6 s |
| Largest Contentful Paint | 11.4 s |
| Total Blocking Time | 610 ms |
| Cumulative Layout Shift | 0 |
| Speed Index | 2.1 s |

Improvements made from measured findings:

- deferred all 33 classic scripts while preserving order;
- preloaded the variable font;
- reserved workspace controls in initial HTML;
- defined initial side-width/font-scale tokens;
- rendered the large hidden settings form lazily;
- opened first-run onboarding with the shell instead of after data processing;
- removed duplicate install prompting.

A data-only Web Worker was prototyped for gzip/JSON work. It did not produce a reliable Lighthouse improvement in repeated local runs, so it was removed rather than retained as unnecessary complexity.

Remaining performance limitations:

- LCP remains 11.4 s in this synthetic local run despite much faster FCP/Speed Index;
- main-thread work remains roughly 2.3 s;
- JavaScript/CSS are not minified or bundled;
- some CSS/JS is unused on the initial route;
- the simple Python preview does not apply `_headers`, so its cache audit is not representative of Cloudflare delivery;
- the service worker/dataset work and local CPU throttling affect results.

No frame-rate or latency gain is claimed without a corresponding benchmark.

## 10. Verification record

### Node and strict boot

- `npm test`: **14 suites passed**.
- `npm run test:boot`: **301 real elements**, no missing-element crash.
- `git diff --check`: passed.

Coverage includes existing trade/guess/order/companion/session/chart/data-management contracts plus new market-data, financial-integrity, storage and static-shell suites.

### Chromium / Playwright

`npm run test:browser` contains 11 tests covering:

1. desktop boot with real data, tabs, local analysis and command palette;
2. 390×844 responsive layout and Settings;
3. service-worker installation and offline reload;
4. axe WCAG 2.2 A/AA scan;
5. bilingual first-run onboarding and dismissal persistence;
6. dataset caching, help and keyboard resizer persistence;
7. drawing persistence across reload;
8. exact production CSP policy compatibility;
9. forced-network-failure IndexedDB dataset fallback;
10. install-prompt wiring with a synthetic browser event;
11. waiting service-worker update and explicit activation.

The complete suite passed after the final fixes. Individual targeted runs were also used while diagnosing failures. Browser artifacts are ignored and are not production assets.

### Lighthouse

Latest result is recorded above. `npm run test:lighthouse` writes an ignored `lighthouse-report.html` and requires a static preview on port 4173.

### Not verified

- Cloudflare Pages deployment, `_headers` parsing and production HTTPS behavior;
- native install on Android/iOS/desktop OSes;
- Safari, Firefox and physical mobile devices;
- manual screen-reader sessions;
- real provider API calls with user credentials;
- exchange authenticity beyond the recorded third-party source hashes;
- long-duration storage quota pressure on physical devices;
- production telemetry/network inspection (none is intended).

## 11. Deployment runbook

1. Ensure every precached asset exists and every gzip file is below 25 MiB.
2. Bump the service-worker `VERSION`.
3. Run `npm test`, `npm run test:boot` and `npm run test:browser`.
4. Run Lighthouse against an HTTPS production-like preview where possible.
5. Publish the repository root as the Pages output with no build command.
6. Do not add Pages Functions, Workers, a database or mandatory analytics.
7. Verify `/service-worker.js`, `/manifest.webmanifest`, `_headers`, `/data/manifest.json` and both gzip assets.
8. Test online first load, install, offline reload, update activation, backup/restore and mobile layouts on the deployed origin.

Cloudflare Pages limits checked 2026-12-07: 25 MiB per asset; 20,000 files on Free or 100,000 on paid plans with the documented paid-plan setting; 20-minute build timeout; Free one concurrent build and 500 builds/month. Reference: https://developers.cloudflare.com/pages/platform/limits/.

## 12. Honest completion statement

The repository now contains substantive implementation and verified local behavior across the requested static architecture, data, finance, storage, PWA, workspace, accessibility and test-workflow areas. It does not contain fabricated deployment success, fabricated broader datasets, or a claim that automated checks equal full device/accessibility certification. The remaining items above are the concrete follow-up work required before calling the system fully production-validated.
