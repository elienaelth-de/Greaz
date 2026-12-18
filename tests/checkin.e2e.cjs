'use strict';
const {chromium} = require('playwright');
const {randomUUID} = require('node:crypto');
const assert = require('node:assert/strict');
const {createLocalStore} = require('../server/local-store.cjs');
const {fixture} = require('../scripts/seed-dashboard.cjs');

async function run(){
  const store = createLocalStore();
  const {auth,db} = store;
  const email = randomUUID()+'@greaz.example', password = randomUUID();
  const {uid} = await auth.createUser({email,password,emailVerified:true});
  const ref = db.doc('clients/'+uid);
  let browser;
  try {
    const {profile} = fixture(true);
    await ref.set({...profile,email,checkin_enabled:true});
    browser = await chromium.launch({channel:'chrome'});
    const page = await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(12000);
    page.on('pageerror',e => console.error(e.message));
    await page.goto(process.env.GREAZ_PORT === '8000' ? 'http://localhost:8000/#mon-espace' : 'http://127.0.0.1:4173/#mon-espace',{waitUntil:'domcontentloaded'});
    await page.fill('#au-email',email);
    await page.fill('#au-pass',password);
    await page.click('#auth-btn');
    const modal = page.locator('#checkin-dialog[open]');
    await modal.waitFor();
    assert.equal(await page.inputValue('#chk-km'),profile.vehicles[0].km);
    assert.equal(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    require('node:fs').mkdirSync('output/dashboard',{recursive:true});
    await page.screenshot({path:'output/dashboard/checkin-mobile.png'});
    await page.keyboard.press('Escape');
    await page.evaluate(()=>navigateGreaz('mes-vehicules'));
    await page.locator('.dashboard-garage #chk-card').waitFor();
    await page.setViewportSize({width:1440,height:960});
    await page.evaluate(()=>navigateGreaz('mon-espace'));
    await modal.waitFor();
    await modal.screenshot({path:'output/dashboard/checkin-desktop.png'});
    await page.click('.chk-later');
    await modal.waitFor({state:'hidden'});
    const week = 7*86400000;
    assert.ok(Math.abs((await ref.get()).data().checkin_snooze_until-Date.now()-week)<60000);
    async function reload(){
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForSelector('#space-maintenance strong');
    }
    await reload();
    assert.equal(await modal.count(),0);
    await ref.update({checkin_snooze_until:Date.now()-1});
    await reload();
    await modal.waitFor();
    await page.click('#chk-btn');
    await modal.waitFor({state:'hidden'});
    assert.ok((await ref.get()).data().checkin_last_answered);
    await reload();
    assert.equal(await modal.count(),0);
    await ref.update({checkin_last_answered:null,checkin_enabled:false});
    await reload();
    assert.equal(await modal.count(),0);
    await ref.update({checkin_enabled:true,vehicles:[...profile.vehicles,fixture(false).profile.vehicles[0]]});
    await reload();
    await modal.waitFor();
    await page.selectOption('#chk-vehicle','demo-gasoline');
    assert.equal(await page.inputValue('#chk-km'),fixture(false).profile.vehicles[0].km);
    console.log('Vehicle survey, navigation, snooze, submission, opt-out and vehicle selection OK');
  } finally {
    await browser?.close();
    const leads = await db.collection('leads').where('client_uid','==',uid).get();
    await Promise.all(leads.docs.map(doc=>doc.ref.delete()));
    await ref.delete();
    await auth.deleteUser(uid);
    await store.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
