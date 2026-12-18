'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  const base='http://localhost:'+(process.env.GREAZ_PORT||'8000')+'/';
  try{
    for(const [ua,touch,expected] of [['Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1',5,'iphone'],['Mozilla/5.0 (Linux; Android 14)',1,'android'],['Unidentified',0,null]]){
      const page=await browser.newPage({viewport:{width:390,height:844}});
      await page.addInitScript(({ua,touch})=>{
        Object.defineProperty(navigator,'userAgent',{value:ua});
        Object.defineProperty(navigator,'platform',{value:''});
        Object.defineProperty(navigator,'maxTouchPoints',{value:touch});
      },{ua,touch});
      await page.goto(base,{waitUntil:'domcontentloaded'});
      await page.waitForSelector('#dl-app');
      assert.equal(await page.evaluate(()=>document.querySelector('.dl-card.recommended')?.dataset.device||null),expected);
      if(expected==='android'){
        await page.evaluate(()=>{
          const e=new Event('beforeinstallprompt',{cancelable:true});
          e.prompt=()=>{window.testPrompted=true;};
          e.userChoice=Promise.resolve({outcome:'dismissed'});
          window.dispatchEvent(e);
        });
        await page.click('#dl-card-android');
        assert.ok(await page.evaluate(()=>window.testPrompted));
        assert.match(await page.innerText('#install-state'),/reportée/);
        await page.click('#dl-card-android');
        await page.waitForSelector('#overlay-install.open');
        await page.keyboard.press('Escape');
        await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
        assert.equal(await page.locator('.dl-grid').isVisible(),false);
        assert.match(await page.innerText('#install-state'),/Greaz est installé/);
      }
      console.log('Detection OK',expected);
      await page.close();
    }
    const p=await browser.newPage();
    await p.goto(base+'?pwa-test=1',{waitUntil:'domcontentloaded'});
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:18000});
    const keys=await p.evaluate(async()=> (await Promise.all((await caches.keys()).map(async k=>(await (await caches.open(k)).keys()).map(r=>r.url)))).flat());
    assert.ok(keys.some(key=>key.includes('greaz-install.js')));
    assert.ok(!keys.some(key=>/__test|__live|firestore|index.html/.test(key)));
    await p.goto(base+'?pwa-test=offline',{waitUntil:'domcontentloaded'});
    assert.match(await p.innerText('body'),/hors connexion/);
    console.log('Service worker control, public cache and offline page OK');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
