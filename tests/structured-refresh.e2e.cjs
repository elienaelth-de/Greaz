'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function run(){
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},locale:'fr-CA'});
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    let state = 'pending';
    const id = '7bf83352-e552-4c63-af30-466c9915a2d8';
    const summary = () => ({
      request_id:id, public_reference:'GZ-TEST', need:{category:'engine'}, state:'processing',
      created_at:'2026-12-17T12:00:00Z',appointment_state:state,
      appointment_details:{date:require('../greaz-civil-date.js').today(),garage:'Garage test direct',time:'10:00'}
    });
    await page.route('**/__test/requests/mine*',route=>route.fulfill({json:{requests:[summary()],next:null}}));
    await page.route('**/__test/requests/status/'+id,route=>route.fulfill({json:{request:summary()}}));
    await page.goto('http://localhost:'+(process.env.GREAZ_PORT || '8000')+'/#mon-espace');
    await page.fill('#au-email','demo.gasoline@greaz.example');
    await page.fill('#au-pass',process.env.GREAZ_DEMO_PASSWORD);
    await page.click('#auth-btn');
    const reminder = page.locator('#dashboard-next-booking');
    await reminder.getByText('Garage test direct').waitFor();
    assert.match(await reminder.innerText(),/attente/i);
    state = 'confirmed';
    // No navigation, reload, manual refresh or focus event.
    await reminder.getByText('Confirmé',{exact:true}).waitFor({timeout:40000});
    state = 'cancelled';
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await reminder.getByText('Garage test direct').waitFor({state:'hidden'});
    await page.locator('#acc-demandes a[href="#demande/'+id+'"]').first().click();
    const detail = page.locator('.request-detail-content .request-progress');
    await detail.waitFor();
    const before = await detail.innerText();
    state = 'confirmed';
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(text=>document.querySelector('.request-detail-content .request-progress')?.innerText !== text,before);
    assert.match(await detail.innerText(),/confirm/i);
    assert.deepEqual(errors,[]);
    console.log('Structured appointment reminder, cancellation and request detail refresh OK');
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
