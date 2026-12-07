# Architecture and repository audit

## Findings from the checked-out branch

- The application is a plain HTML/CSS/vanilla-JavaScript SPA with ordered classic scripts, a canvas chart, localStorage persistence, and a local Python development/data-management server. No production build step, frontend package dependencies, Pages Function, or Worker source was tracked.
- The repository does **not** track a `data/` directory or market-data manifests/chunks. The README describes datasets and `data/scenarios.json`, but those deliverables are absent from this checkout (runtime-generated data is ignored). Consequently, no claim of real-data availability or offline market history can be validated from the branch alone.
- `js/data.js` rewrote gzip dataset requests to `/api/raw/...`, tying static-market-data loading to the local server. This is now a direct static-asset request followed by browser-side gzip decompression.
- The settings data downloader and usage/backup telemetry targeted `/api/*`. These are now restricted to localhost developer-server use; production mode does not invoke them. The AI module optionally calls a user-configured third-party endpoint only after user configuration; it is not an app-owned endpoint or telemetry.
- `admin.html` is a local-development tool backed by Python APIs, not a production capability. The existing Python scripts and local management workflow remain in place.
- Existing financial contract suites covered trade entry/exit, fees, multi-symbol isolation, stop/target collision policy, risk sizing, aggregation, journal metrics, and several platform modules. They do not establish the validity of absent deployed market data, tick/contract metadata across all listed instruments, or full WCAG conformance.

## Changes implemented

- Added an installable web manifest, SVG app icon, and service worker. The worker transactionally precaches the static application shell, deletes only its own prior shell versions after successful install, uses an offline navigation fallback, and bypasses `/api/` requests. Successful same-origin static assets (including historical-data files) are cached locally by the browser. It does not cache user-generated data or send telemetry.
- Added a keyboard-accessible command palette (Ctrl/Cmd+K), local saved Trading Focus/Analysis/Learning layout selection, and immediate Light/Dark/System color modes. Existing modules, trading calculations, and DOM IDs were not replaced.
- Switched market-data retrieval to deployable static `.gz` assets. Local-only data updates, proxy configuration, server-side backup, and usage counters remain development utilities and are not presented as production actions.
- Preserved `serve.py`, `run.bat`, Python download/preparation tools, and existing tests.

## Data publication and static deployment

1. In a trusted development environment, run the existing downloader/preparation workflow and inspect its generated manifest and files. The generated `data/` assets are not in this repository snapshot, so a deployment without them has no historical-market-data guarantee.
2. Publish static `data/manifest.json` (or `data/manifest.json.gz`) and the exact compressed files referenced by the manifest. Validate timestamps/OHLC and keep each output asset below Cloudflare Pages' 25 MiB per-file limit.
3. Deploy the repository root as the Pages build output; no build command or server-side runtime is needed. Do not configure Pages Functions or Workers for the application.
4. Confirm `/service-worker.js`, `/manifest.webmanifest`, and data assets are served as static files on the deployed origin. Test first install online, reload offline, and dataset access after a successful online fetch.

Cloudflare's published limits (checked 2026-12-07): maximum individual asset 25 MiB; up to 20,000 files on Free and 100,000 on paid plans (paid higher limit requires `PAGES_WRANGLER_MAJOR_VERSION=4`); build timeout 20 minutes; Free has one concurrent build and 500 builds/month. See https://developers.cloudflare.com/pages/platform/limits/.

## Remaining work / limitations

This is a bounded engineering pass, not a claim that every item in the broad redesign prompt is complete. No market datasets were available for integrity or high-volume rendering tests; no browser automation, mobile device, Lighthouse, axe, or deployment credentials/configuration are present in this repository. The existing application has significant in-script modules, and PWA install/offline operation needs real-browser validation. The layouts/theme controls persist locally, but panel resizing/drag docking and a complete redesign of every feature page have not been introduced. IndexedDB migration, comprehensive storage quota management, import preview/atomic rollback, full responsive device QA, and exhaustive financial instrument metadata validation remain outstanding.
