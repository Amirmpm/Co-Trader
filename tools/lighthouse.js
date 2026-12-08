/* Run Lighthouse against an already-running local static preview. */
import chromiumModule from '@sparticuz/chromium';
import { inflate, setupLambdaEnvironment } from '@sparticuz/chromium';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import path from 'node:path';
import fs from 'node:fs/promises';

let chromePath;
if (process.platform==='linux' && process.arch==='x64' && process.env.COTRADER_SYSTEM_CHROMIUM!=='1') {
  await inflate(path.join(process.cwd(),'node_modules/@sparticuz/chromium/bin/al2023.tar.br'));
  setupLambdaEnvironment('/tmp/al2023/lib');
  chromePath=await chromiumModule.executablePath();
}
const url=process.argv[2] || 'http://127.0.0.1:4173';
const chrome=await launch({chromePath,chromeFlags:['--headless','--no-sandbox','--disable-dev-shm-usage','--no-first-run']});
try {
  const result=await lighthouse(url,{
    port:chrome.port,
    output:'html',
    onlyCategories:['performance','accessibility','best-practices','seo'],
    logLevel:'error',
  });
  await fs.writeFile('lighthouse-report.html',Array.isArray(result.report)?result.report[0]:result.report);
  const summary=Object.fromEntries(Object.entries(result.lhr.categories).map(([key,value])=>[key,value.score]));
  const metrics=Object.fromEntries(['first-contentful-paint','largest-contentful-paint','total-blocking-time','cumulative-layout-shift','speed-index'].map(key=>[key,result.lhr.audits[key]]));
  console.log(JSON.stringify({scores:summary,metrics,failedAudits:Object.values(result.lhr.audits).filter(audit=>audit.score===0).map(audit=>({id:audit.id,title:audit.title,displayValue:audit.displayValue}))},null,2));
} finally {
  await chrome.kill();
}
