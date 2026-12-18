const {test} = require('node:test');
const assert = require('node:assert/strict');
const {device,create} = require('../greaz-install.js');
test('device recommendations include desktop-style iPads and unknown platforms',()=>{
  for(const [userAgent,expected] of [['Android 15','android'],['iPad','iphone'],['iPhone','iphone'],['Windows NT','desktop'],['Macintosh','desktop'],['Linux x86_64','desktop'],['Unknown',null]]) assert.equal(device({userAgent}),expected);
  assert.equal(device({platform:'MacIntel',maxTouchPoints:5,userAgent:'Macintosh'}),'iphone');
});
test('installation is user initiated, single-use, platform-aware and standalone-safe',async()=>{
  const handlers = {}, guides = [], updates = [];
  const win = {navigator:{userAgent:'Android'},addEventListener:(k,v)=>handlers[k]=v};
  const app = create(win,(...args)=>updates.push(args),key=>guides.push(key));
  let calls=0;
  for(const outcome of ['dismissed','accepted']){
    handlers.beforeinstallprompt({preventDefault(){},prompt(){calls++;},userChoice:Promise.resolve({outcome})});
    await app.install('iphone');
    assert.equal(guides.at(-1),'iphone');
    await app.install();
    assert.match(updates.at(-1)[1],outcome==='accepted'?/demandée/:/reportée/);
    await app.install();
    assert.equal(guides.at(-1),'android');
  }
  assert.equal(calls,2);
  handlers.appinstalled();
  await app.install();
  assert.equal(app.installed,true);
  assert.equal(guides.length,4);
  assert.ok(create({...win,matchMedia:()=>({matches:true})}).installed);
});
