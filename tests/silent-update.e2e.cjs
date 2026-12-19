'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { chromium } = require('playwright');

async function run(){
  // Serve two releases of the real worker without changing the workspace or contacting Firebase.
  const source = readFileSync('sw.js','utf8');
  const files = new Set([...source.matchAll(/'\.\/([^?'\/]+)(?:\?[^']*)?'/g)].map(m=>m[1]));
  let version = 'first';
  const server = createServer((req,res)=>{
    const file = new URL(req.url,'http://localhost').pathname.slice(1);
    res.setHeader('Cache-Control','no-store');
    if(!file){
      res.setHeader('Content-Type','text/html');
      return res.end('<input id="draft"><script src="greaz-app-update.js?v=4"></script>');
    }
    if(file.endsWith('.js')) res.setHeader('Content-Type','application/javascript');
    if(file==='sw.js') return res.end(source.replace(/greaz-shell-v\d+/, 'greaz-shell-'+version));
    if(files.has(file)) return res.end(readFileSync(file));
    res.writeHead(404).end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+server.address().port+'/';
  let browser;
  try {
    browser = await chromium.launch({channel:'chrome'});
    const context = await browser.newContext();
    async function open(){
      const page = await context.newPage();
      await page.goto(url);
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
      return page;
    }
    const first = await open();
    const second = await open();
    await second.fill('#draft','Unsaved appointment');
    version = 'second';
    await second.evaluate(async()=>{
      const registration = await navigator.serviceWorker.ready;
      window.originalWorker = navigator.serviceWorker.controller;
      await registration.update();
    });
    await second.waitForFunction(async()=> (await navigator.serviceWorker.ready).waiting?.state === 'installed',null,{polling:100,timeout:15000});
    console.log('Worker waiting',await second.evaluate(async()=>[await caches.keys(),navigator.serviceWorker.controller===window.originalWorker]));
    await first.close();
    assert.equal(await second.evaluate(()=>navigator.serviceWorker.controller===window.originalWorker),true);
    assert.deepEqual(await second.evaluate(async()=>(await caches.keys()).sort()),['greaz-shell-first','greaz-shell-second']);
    assert.equal(await second.inputValue('#draft'),'Unsaved appointment');
    assert.equal(await second.locator('aside button').count(),0);
    assert.equal(await second.locator('aside').isVisible(),false);
    await second.close();
    const reopened = await open();
    await reopened.waitForFunction(async()=>!(await caches.keys()).includes('greaz-shell-first'),null,{polling:100,timeout:15000});
    assert.deepEqual(await reopened.evaluate(()=>caches.keys()),['greaz-shell-second']);
    console.log('Silent update waited for both tabs to close and activated on reopen.');
  } finally {
    await browser?.close();
    server.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
