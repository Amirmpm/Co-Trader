import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import http from 'node:http';

async function boot(page,url='/') {
  await page.addInitScript(()=>{
    localStorage.setItem('cot.onboarding.v1','seen');
    localStorage.setItem('tr-lang','en');
    localStorage.setItem('tr-settings-v1',JSON.stringify({'ui.lang':'en'}));
  });
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  await expect(page.locator('#chartReadout')).toContainText('Bitcoin',{timeout:30000});
  await expect(page.locator('#chartMsg')).toBeHidden();
  return errors;
}

test('desktop boots real data and every workspace is functional',async({page})=>{
  const errors=await boot(page);
  await expect(page.locator('.sidetabs [role="tab"]')).toHaveCount(10);
  await page.getByRole('tab',{name:'Journal'}).click();
  await expect(page.locator('#tab-journal')).toHaveClass(/on/);
  await expect(page.locator('#jN')).not.toHaveText('—');
  await page.getByRole('tab',{name:'Analysis'}).click();
  await page.locator('#btnAIanalyze').click();
  await expect(page.locator('#aiOut')).not.toBeEmpty();
  await page.getByRole('tab',{name:'Learn'}).click();
  await expect(page.locator('#programBox')).toContainText('Today’s practice');
  await page.keyboard.press('Control+k');
  await expect(page.locator('#commandPalette')).toBeVisible();
  await page.locator('#commandSearch').fill('Learning layout');
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-workspace','learning');
  await expect(page.locator('#tab-academy')).toHaveClass(/on/);
  expect(errors).toEqual([]);
});

test('mobile layout has no horizontal overflow and settings remain usable',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const errors=await boot(page);
  const dimensions=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width+1);
  await page.getByRole('tab',{name:'Journal'}).click();
  await expect(page.locator('#tab-journal')).toBeVisible();
  await page.locator('#btnSettingsTab').click();
  await expect(page.locator('#settingsPage')).toBeVisible();
  await expect(page.locator('#storageUsage')).toContainText('KB');
  await page.locator('#btnSetExit').click();
  await expect(page.locator('#settingsPage')).toBeHidden();
  expect(errors).toEqual([]);
});

test('installed shell reloads the real dataset offline',async({page,context})=>{
  const errors=await boot(page);
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller),{timeout:20000}).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#chartReadout')).toContainText('Bitcoin',{timeout:30000});
  await expect(page.locator('#offlineChip')).toBeVisible();
  expect(errors).toEqual([]);
});

test('main workspace meets automated WCAG 2.2 AA checks',async({page})=>{
  await boot(page);
  const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
});

test('first-run onboarding is bilingual, dismissible and not repeated',async({page})=>{
  await page.goto('/');
  await expect(page.locator('#modal')).toBeVisible();
  await expect(page.locator('#tourStart')).toHaveText('شروع تمرین');
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal')).toBeHidden();
  await page.reload();
  await expect(page.locator('#chartReadout')).not.toBeEmpty({timeout:30000});
  await expect(page.locator('#modal')).toBeHidden();
});

test('dataset cache, help, and keyboard resizing work and persist',async({page})=>{
  const errors=await boot(page);
  await page.locator('#btnSettingsTab').click();
  await page.locator('#btnCacheData').click();
  await expect(page.locator('#btnCacheData')).toHaveText('Cached');
  await expect(page.locator('#storageUsage')).toContainText('1 cached datasets');
  await page.locator('#btnSetExit').click();
  await page.locator('#btnHelp').click();
  await expect(page.locator('#modal')).toBeVisible();
  await page.locator('#mOk').click();
  const resizer=page.locator('#panelResizer');
  await resizer.focus();
  const before=Number(await resizer.getAttribute('aria-valuenow'));
  await page.keyboard.press('ArrowLeft');
  const after=Number(await resizer.getAttribute('aria-valuenow'));
  expect(after).toBeLessThan(before);
  await page.reload();
  await expect(page.locator('#chartReadout')).not.toBeEmpty({timeout:30000});
  await expect(resizer).toHaveAttribute('aria-valuenow',String(after));
  expect(errors).toEqual([]);
});

test('chart drawings survive a reload',async({page})=>{
  const errors=await boot(page);
  await page.locator('[data-tool="hline"]').click();
  const chart=page.locator('#chart');
  const box=await chart.boundingBox();
  await page.mouse.click(box.x+box.width*0.55,box.y+box.height*0.4);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tr-drawings')||'[]').length)).toBe(1);
  await page.reload();
  await expect(page.locator('#chartReadout')).not.toBeEmpty({timeout:30000});
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('tr-drawings')||'[]')[0].kind)).toBe('hline');
  expect(errors).toEqual([]);
});

test('production CSP header policy does not block the app shell',async({page})=>{
  const fs=await import('node:fs/promises');
  const policy=(await fs.readFile('_headers','utf8')).match(/Content-Security-Policy: (.+)/)[1].trim();
  const violations=[];
  page.on('console',message=>{ if(message.type()==='error'&&/Content Security/i.test(message.text())) violations.push(message.text()); });
  await page.route('**/*',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,headers:{...response.headers(),'content-security-policy':policy}});
  });
  const errors=await boot(page);
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test('IndexedDB fallback loads the validated dataset without network or HTTP cache',async({page})=>{
  const errors=await boot(page);
  await expect.poll(()=>page.evaluate(async()=>!!(await OfflineStore.getDataset('btc')))).toBe(true);
  await page.evaluate(async()=>{
    for (const key of await caches.keys()) await caches.delete(key);
    await navigator.serviceWorker.getRegistrations().then(registrations=>Promise.all(registrations.map(registration=>registration.unregister())));
  });
  await page.addInitScript(()=>{
    const originalFetch=window.fetch.bind(window);
    window.fetch=(input,...args)=>String(input).endsWith('.json.gz')
      ? Promise.reject(new Error('Forced offline dataset request'))
      : originalFetch(input,...args);
  });
  await page.reload();
  await expect(page.locator('#chartReadout')).not.toBeEmpty({timeout:30000});
  const source=await page.evaluate(()=>App.state.pack.source);
  expect(source).toBe('indexeddb');
  expect(errors).toEqual([]);
});

test('install prompt wiring opens the browser prompt once',async({page})=>{
  const errors=await boot(page);
  await expect(page.locator('#btnInstall')).toBeHidden();
  await page.evaluate(()=>{
    window.__installPrompts=0;
    const event=new Event('beforeinstallprompt',{cancelable:true});
    event.prompt=async()=>{ window.__installPrompts++; };
    Object.defineProperty(event,'userChoice',{value:Promise.resolve({outcome:'accepted'})});
    window.dispatchEvent(event);
  });
  await expect(page.locator('#btnInstall')).toBeVisible();
  await page.locator('#btnInstall').click();
  await expect.poll(()=>page.evaluate(()=>window.__installPrompts)).toBe(1);
  await expect(page.locator('#btnInstall')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a waiting service-worker update requires explicit activation',async({page})=>{
  let version='co-trader-shell-v99';
  // Page routing does not intercept a service worker's own update request.
  // This loopback test proxy changes only the worker version between updates.
  const proxy=http.createServer((request,response)=>{
    const upstream=http.request({hostname:'127.0.0.1',port:4173,path:request.url,method:request.method,headers:request.headers},incoming=>{
      if(request.url==='/service-worker.js') {
        let body='';
        incoming.setEncoding('utf8');
        incoming.on('data',chunk=>{body+=chunk;});
        incoming.on('end',()=>{
          response.writeHead(incoming.statusCode,{...incoming.headers,'cache-control':'no-store'});
          response.end(body.replace(/co-trader-shell-v\d+/,version));
        });
      } else {
        response.writeHead(incoming.statusCode,incoming.headers);
        incoming.pipe(response);
      }
    });
    upstream.on('error',()=>{response.writeHead(502);response.end();});
    upstream.end();
  });
  await new Promise(resolve=>proxy.listen(4183,'127.0.0.1',resolve));
  try {
    const errors=await boot(page,'http://127.0.0.1:4183');
    await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller),{timeout:20000}).toBe(true);
    version='co-trader-shell-v100';
    await page.evaluate(()=>navigator.serviceWorker.getRegistration().then(registration=>registration.update()));
    await expect(page.locator('#updateBanner')).toBeVisible({timeout:30000});
    await expect(page.locator('#chartReadout')).not.toBeEmpty();
    await Promise.all([page.waitForNavigation(),page.locator('#btnUpdateApp').click()]);
    await expect(page.locator('#chartReadout')).not.toBeEmpty({timeout:30000});
    await expect(page.locator('#updateBanner')).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await new Promise(resolve=>proxy.close(resolve));
  }
});
