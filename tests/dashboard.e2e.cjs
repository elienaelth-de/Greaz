'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
async function run(){
  const browser = await chromium.launch({ channel:'chrome',headless:true });
  try {
    fs.mkdirSync('output/dashboard',{recursive:true});
    for(const type of ['gasoline','electric']){
      const electric = type === 'electric';
      const page = await browser.newPage({ viewport:{width:1440,height:1000},locale:'fr-CA' });
      page.setDefaultTimeout(12000);
      const errors = [];
      page.on('dialog',d => d.accept());
      page.on('pageerror',e => { console.error(e.message); errors.push(e.message); });
      page.on('requestfailed',r => { if(r.resourceType() === 'script') console.error(r.url(),r.failure()); });
      await page.goto((process.env.GREAZ_PORT === '8000' ? 'http://localhost:8000' : 'http://127.0.0.1:4173')+'/#mon-espace',{waitUntil:'domcontentloaded'});
      await page.fill('#au-email','demo.'+type+'@greaz.example');
      await page.fill('#au-pass',process.env.GREAZ_DEMO_PASSWORD);
      await page.click('#auth-btn');
      await page.waitForSelector('#space-expenses strong');
      await page.waitForSelector('#space-maintenance strong');
      const text = async id => (await page.innerText('#space-'+id)).replace(/\s/g,' ');
      assert.match(await text('car'),electric ? /Mustang Mach-E/ : /RAV4/);
      assert.match(await text('energy'),electric ? /0,42 \$\/kWh/ : /1,56 \$\/L/);
      assert.match(await text('maintenance'),electric ? /3 587/ : /5 750/);
      assert.equal(/huile/i.test(await text('maintenance')),!electric);
      assert.match(await text('value'),electric ? /24 585/ : /26 800/);
      assert.match(await text('expenses'),electric ? /180 \$/ : /785 \$/);
      assert.equal(await page.innerText('#dashboard-points'),'20');
      await page.click('#space-energy [aria-label="Pause"]');
      for(const width of [1672,1440,1920,2560,1280,1024,768,430,390,360]){
        await page.setViewportSize({width,height:width<500?844:width===1672?941:1000});
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth-innerWidth);
        assert.equal(overflow,0,type+' overflow at '+width);
        const maintenance = page.locator('#space-maintenance');
        assert.ok(await maintenance.getByRole('progressbar').isVisible(), 'maintenance progress at '+width);
        const labels = maintenance.locator('.space-row b');
        for(const label of [labels.first(),labels.last()]) assert.ok(await label.isVisible());
        assert.deepEqual((await labels.allTextContents()).map(s=>s.replace(/\s/g,'')),
          electric ? ['126413km','130000km'] : ['84250km','90000km']);
        if(width <= 430){
          const reminder = page.locator('#dashboard-next-booking');
          await reminder.waitFor({state:'visible'});
          const box = await reminder.boundingBox();
          const car = await page.locator('#space-car').boundingBox();
          assert.ok(car.width > width*0.85);
          assert.ok(box.y + box.height <= car.y && box.y < 200);
          assert.match(await reminder.innerText(),/Prochain rendez-vous/);
          assert.equal(await reminder.getAttribute('href'),'#mes-rendez-vous');
          assert.ok(await reminder.locator('time').isVisible());
          assert.ok(await reminder.locator('.dashboard-next-garage').isVisible());
          assert.ok(await reminder.locator('.dashboard-next-state').isVisible());
          const energy = page.locator('#space-energy');
          assert.ok(await energy.locator('.energy-art').first().isVisible());
          assert.ok(await energy.locator('small').first().isVisible());
          assert.ok(await energy.evaluate(el => getComputedStyle(el).backgroundImage.includes('greaz-motors.jpg')));
          assert.ok((await page.locator('#space-maintenance').boundingBox()).y < 620);
        }
        if(width >= 1280){
          const rail = await page.locator('#account-page-links').boundingBox();
          const main = await page.locator('#account-page').boundingBox();
          assert.ok(rail.x > 0 && main.x + main.width - rail.x <= 1441, 'bounded desktop layout');
          assert.ok(Math.abs(rail.x - (width - main.x - main.width)) < 1, 'equal outer margins');
          assert.ok(Math.abs(main.x - rail.x - rail.width) < 1, 'aligned sidebar');
        }
        if(width === 1672){
          assert.equal(await page.locator('.space-side').isVisible(),true);
          assert.ok((await page.locator('#space-breakdown .donut').boundingBox()).width > 100);
        }
        if([1672,1440,390,1024,768].includes(width)) await page.screenshot({path:'output/dashboard/'+type+'-'+width+'.png',fullPage:false});
        console.log(type,width,'OK');
      }
      await page.locator('#dashboard-next-booking').evaluate(link => {
        const copy = link.cloneNode(true);
        link.replaceWith(copy);
        try {
          updateDashboardNextBooking(copy, null);
          if(copy.getClientRects().length) throw Error('Empty appointment reminder is visible');
        } finally { copy.replaceWith(link); }
      });
      // Intercept the new tab so tests never send a location to Google.
      await page.context().route('https://www.google.com/maps/**', route => route.fulfill({body:'Maps'}));
      for(const [kind,query] of [['charge',/borne de recharge/],['petrol',/station-service/]]){
        const price = page.locator('#space-energy a.'+kind+' strong');
        const [popup] = await Promise.all([page.waitForEvent('popup'),price.click()]);
        const url = new URL(popup.url());
        assert.equal(url.origin+url.pathname,'https://www.google.com/maps/search/');
        assert.match(url.searchParams.get('query'),query);
        assert.equal(new URL(page.url()).hash,'#mon-espace');
        await popup.close();
        await page.bringToFront();
        await page.setViewportSize({width:1440,height:1000});
      }
      await page.setViewportSize({width:360,height:844});
      await page.click('#space-tools a[aria-haspopup=dialog]');
      await page.waitForSelector('#space-alerts[open] a[href="#messages"]');
      await page.keyboard.press('Escape');
      await page.click('#space-tabs button');
      await page.waitForSelector('#space-sheet[open]');
      await page.waitForTimeout(260);
      await page.screenshot({path:'output/dashboard/'+type+'-menu.png'});
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#space-sheet').evaluate(el=>el.open),false);
      await page.click('#space-car button[aria-label="Ajouter une auto"]');
      await page.waitForSelector('#space-limit[open]');
      await page.keyboard.press('Escape');
      await page.setViewportSize({width:1440,height:1000});
      await page.selectOption('#space-value select','3');
      assert.match(await text('value'),electric ? /485/ : /600/);
      await page.selectOption('#space-expenses select','2025');
      assert.match(await text('expenses'),electric ? /145/ : /340/);
      await page.selectOption('#space-expenses select','2026');
      await page.click('#space-collapse');
      assert.equal(await page.getAttribute('#space-collapse','aria-expanded'),'false');
      await page.click('#space-collapse');
      await page.click('#space-energy [aria-label="Lire"]');
      await page.click('#space-energy [aria-label="Suivant"]');
      await page.click('#space-energy .space-controls button:last-child');
      const slide = () => page.innerText('#space-energy .space-slide');
      const price = await slide();
      await page.mouse.move(0,0);
      await page.click('.space-greeting');
      await page.waitForTimeout(6200);
      assert.equal(await slide(),price);
      await page.click('#space-energy .space-controls button:last-child');
      await page.click('.space-greeting');
      const resumed = await slide();
      await page.waitForTimeout(6200);
      assert.notEqual(await slide(),resumed);
      await page.emulateMedia({reducedMotion:'reduce'});
      const stopped = await slide();
      await page.waitForTimeout(6200);
      assert.equal(await slide(),stopped);
      // A separate browser context must receive the reading without navigation.
      const observer = await browser.newPage({locale:'fr-CA'});
      observer.setDefaultTimeout(12000);
      observer.on('pageerror',e=>errors.push(e.message));
      await observer.goto(new URL('/#mon-espace',page.url()).href);
      await observer.fill('#au-email','demo.'+type+'@greaz.example');
      await observer.fill('#au-pass',process.env.GREAZ_DEMO_PASSWORD);
      await observer.click('#auth-btn');
      await observer.waitForSelector('#space-km');
      await observer.selectOption('#space-value select','3');
      await page.click('#space-km');
      await page.waitForSelector('.vehicle-mileage[open] input[name=km]');
      const mileage = page.locator('.vehicle-mileage[open] input[name=km]');
      const initial = await mileage.inputValue();
      for(const km of [String(Number(initial)+1),initial]){
        await mileage.fill(km);
        await page.fill('.vehicle-mileage[open] input[name=date]','2026-12-12');
        await page.click('.vehicle-mileage[open] button[type=submit]');
        await page.waitForSelector('.vehicle-mileage[open]',{state:'hidden'});
        if(km !== initial) await page.click('.vehicle-mileage summary');
        await observer.waitForFunction(expected =>
          document.querySelector('#space-km')?.textContent.replace(/\D/g,'') === expected,km);
        assert.equal(await observer.inputValue('#space-value select'),'3');
      }
      await observer.close();
      console.log(type,'live mileage across sessions OK');
      await page.click('#account-link-mon-espace');
      await page.click('#space-recent button');
      const pdf = Buffer.from('%PDF-1.4\n% Greaz attachment test\n%%EOF');
      await page.setInputFiles('#receipt-capture-file',{name:'essai.pdf',mimeType:'application/pdf',buffer:pdf});
      await page.waitForSelector('#receipt-file-status:text("Pièce jointe prête")');
      await page.selectOption('#receipt-category','inspection');
      await page.selectOption('#receipt-vehicle','demo-'+type);
      await page.fill('#receipt-date','2024-07-12');
      await page.fill('#receipt-total','50.35');
      await page.fill('#receipt-merchant','Test fichier '+type);
      await page.click('#receipt-save');
      await page.locator('.exp-card').filter({hasText:'Test fichier '+type}).first().click();
      const download = page.waitForEvent('download');
      await page.click('.expense-receipt-link');
      assert.deepEqual(fs.readFileSync(await (await download).path()),pdf);
      await page.click('#exp-detail-delete');
      if(await page.evaluate(() => Boolean(window.Swal))) await page.click('.swal2-confirm');
      await page.waitForSelector('#exp-list');
      console.log(type,'mileage and attachment OK');
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally { await browser.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
