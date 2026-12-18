'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base='http://localhost:'+(process.env.GREAZ_PORT || '4173')+'/';
async function run(){
  const browser=await chromium.launch({channel:'chrome'});
  const dir='output/home';
  fs.mkdirSync(dir,{recursive:true});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'fr-CA',reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.setDefaultTimeout(12000);
    await page.addInitScript(()=>{
      window.vitals={cls:0};
      new PerformanceObserver(l=>{for(const e of l.getEntries()) if(!e.hadRecentInput) window.vitals.cls+=e.value;}).observe({type:'layout-shift',buffered:true});
      new PerformanceObserver(l=>{window.vitals.lcp=l.getEntries().at(-1).startTime;}).observe({type:'largest-contentful-paint',buffered:true});
    });
    await page.goto(base,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#gp-rates strong');
    await page.evaluate(()=>document.fonts.ready);
    const prices=page.locator('#gp-rates');
    const initial=await prices.innerText();
    assert.match(initial,/Démo/);
    assert.match(initial,/kWh/);
    assert.match(initial,/1,56/);
    assert.equal(await page.locator('.dl-card.recommended').getAttribute('data-device'),'desktop');
    await page.waitForTimeout(800);
    console.log('local Chrome',await page.evaluate(()=>({...window.vitals,resources:performance.getEntriesByType('resource').length,bytes:performance.getEntriesByType('resource').reduce((n,r)=>n+r.transferSize,0)})));
    for(const width of [1440,390,360,430,768,1024,1280,1920,2560]){
      await page.setViewportSize({width,height:width<=430?844:1000});
      await page.evaluate(()=>Promise.all([...document.querySelectorAll('.gp-home img')].map(i=>i.decode())));
      const issues=await page.evaluate(()=>{
        const bad=[...document.querySelectorAll('.gp-nav,.gp-home,.gp-footer,.gp-shortcuts a,.gp-actions button,.dl-card,.gp-copy h1,.gp-links,.gp-tools>section')].filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1).map(e=>e.className);
        const photo=document.querySelector('.gp-hero img').getBoundingClientRect();
        if(photo.left>1 || photo.right<document.documentElement.clientWidth-1) bad.push('hero coverage');
        if(document.documentElement.scrollWidth>innerWidth) bad.push('page');
        return bad;
      });
      assert.deepEqual(issues,[],width+' overflow '+issues);
      await page.screenshot({path:dir+'/guest-'+width+'.png',fullPage:true});
      if([390,1440,768,1920,2560].includes(width)) await page.screenshot({path:dir+'/top-'+width+'.png'});
      console.log(width,'OK');
    }
    assert.equal(await prices.innerText(),initial);
    await page.click('#gp-controls [aria-label="Prix suivants"]');
    assert.match(await prices.innerText(),/Super/);
    await page.click('#gp-controls [aria-label="Prix précédents"]');
    assert.equal(await prices.innerText(),initial);
    await page.click('#gp-controls [aria-label="Prix 3 sur 3"]');
    assert.match(await prices.innerText(),/Diesel/);
    await page.evaluate(()=>{
      const el=document.getElementById('gp-energy');
      for(const [type,clientX] of [['touchstart',160],['touchend',60]]){
        const touch=new Touch({identifier:0,target:el,clientX,clientY:50});
        el.dispatchEvent(new TouchEvent(type,{touches:[touch],changedTouches:[touch]}));
      }
    });
    assert.equal(await prices.innerText(),initial);
    await page.click('#gp-controls [aria-label="Lire"]');
    await page.click('.gp-kicker');
    await page.waitForTimeout(6300);
    assert.notEqual(await prices.innerText(),initial);
    await page.click('#gp-controls [aria-label="Pause"]');
    const paused=await prices.innerText();
    await page.click('.gp-kicker');
    await page.waitForTimeout(6300);
    assert.equal(await prices.innerText(),paused);
    await page.click('.gp-nav [data-jump="dl-app"]');
    await page.click('#dl-card-iphone');
    await page.waitForSelector('#overlay-install.open');
    assert.match(await page.innerText('#install-body'),/Safari/);
    await page.keyboard.press('Escape');
    await page.click('.gp-nav [data-jump="abonnements"]');
    await page.click('#abonnements button');
    await page.waitForSelector('#terms-overlay.open');
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:390,height:844});
    await page.click('#gp-toggle');
    await page.waitForSelector('#gp-menu[open]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#gp-menu').isVisible(),false);
    await page.click('#gp-toggle');
    await page.click('#gp-menu [data-jump="dl-app"]');
    assert.equal(await page.locator('#gp-menu').isVisible(),false);
    await page.evaluate(()=>Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:(yes,no)=>no()}}));
    await page.click('#gp-gps');
    assert.match(await page.innerText('#gp-location-status'),/ville/);
    await page.route('**/__test/services/nearby-**',route=>route.fulfill({json:{ok:true,stations:[{name:'Borne test',lat:45.61,lng:-73.7,max_power_kw:50}]}}));
    await page.click('.gp-map [data-kind="ev"]');
    await page.fill('#gp-location input','Laval');
    await page.click('#gp-location .gp-primary');
    await page.waitForURL('**/#carte');
    await page.waitForSelector('#addr-active.show');
    await page.waitForSelector('#gp-stations a');
    assert.match(await page.innerText('#gp-stations'),/50 kW/);
    await page.waitForSelector('.gp-marker');
    console.log('Leaflet station marker OK');
    await page.click('nav .logo');
    await page.click('#gp-rates a');
    await page.waitForURL('**/#carte');
    await page.click('nav .logo');
    await page.click('.gp-footer [href="#carte"]');
    await page.waitForURL('**/#carte');
    await page.click('nav .logo');
    await page.waitForSelector('#annuaire',{state:'hidden'});
    await page.click('.gp-copy [data-signup]');
    await page.waitForSelector('#s-short-form');
    await page.click('nav .logo');
    await page.click('#gp-toggle');
    await page.click('#gp-menu [href="#mon-espace"]');
    await page.waitForSelector('#auth-login-form');
    assert.deepEqual(errors,[]);
    console.log('Guest navigation, map, signup, login, install guide, plans and carousel OK');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
