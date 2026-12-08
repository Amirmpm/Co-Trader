import { defineConfig } from '@playwright/test';
import chromiumModule from '@sparticuz/chromium';
import { inflate, setupLambdaEnvironment } from '@sparticuz/chromium';
import path from 'node:path';

// Linux x64 uses the npm-distributed binary for a reproducible sandbox with no
// external browser download. Other platforms use the locally installed
// Playwright Chromium (npx playwright install chromium).
const bundled=process.platform==='linux' && process.arch==='x64' && process.env.COTRADER_SYSTEM_CHROMIUM!=='1';
let launchOptions={};
if (bundled) {
  await inflate(path.join(process.cwd(),'node_modules/@sparticuz/chromium/bin/al2023.tar.br'));
  setupLambdaEnvironment('/tmp/al2023/lib');
  launchOptions={executablePath:await chromiumModule.executablePath(),args:chromiumModule.args};
}

export default defineConfig({
  testDir:'./test/browser',
  timeout:90000,
  expect:{timeout:15000},
  fullyParallel:false,
  workers:1,
  reporter:'list',
  use:{
    baseURL:'http://127.0.0.1:4173',
    viewport:{width:1440,height:900},
    trace:'retain-on-failure',
    screenshot:'only-on-failure',
    launchOptions,
  },
  webServer:{
    command:'python3 -m http.server 4173 --bind 127.0.0.1',
    url:'http://127.0.0.1:4173',
    reuseExistingServer:false,
    timeout:30000,
  },
});
