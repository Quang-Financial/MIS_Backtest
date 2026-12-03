const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {createServer} = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright');
const binary = require('@sparticuz/chromium');
const {setup} = require('./v180-browser.cjs');
const [baseline,candidate]=process.argv.slice(2).map(value=>path.resolve(value));
const url='http://127.0.0.1:8765';
const cacheName = async dir => {
  const script = await fs.readFile(path.join(dir,'sw.js'),'utf8');
  const name = script.match(/const CACHE=['"]([^'"]+)['"]/)?.[1];
  assert.ok(name,'Service worker cache name is present');
  return name;
};
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
let root=baseline;
const server=createServer(async(req,res)=>{
  try{
    const name=new URL(req.url,url).pathname;
    const file=path.resolve(root,'.'+(name==='/'?'/index.html':name));
    assert.ok(file.startsWith(root+path.sep));
    const body=await fs.readFile(file);
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]??'application/octet-stream','Cache-Control':'no-store'});
    res.end(body);
  }catch {res.writeHead(404).end();}
});
async function exercise(page,dir,tag,previous){
  root=dir;
  await page.goto(url+'/?fixture='+tag+'#research');
  await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.active));
  await page.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});
  const v2=dir===candidate;
  const cache=await cacheName(dir);
  await page.waitForFunction(async cache=>{
    const reg=await navigator.serviceWorker.getRegistration();
    return Boolean(reg?.waiting)||(await caches.keys()).includes(cache)&&reg.active===navigator.serviceWorker.controller;
  },cache);
  await page.evaluate(async()=>{(await navigator.serviceWorker.getRegistration()).waiting?.postMessage('MIS_ACTIVATE');});
  await page.waitForFunction(async ({cache,previous})=>{
    const reg=await navigator.serviceWorker.getRegistration(),keys=await caches.keys();
    return keys.includes(cache)&&!keys.includes(previous)&&reg.active===navigator.serviceWorker.controller;
  },{cache,previous});
  await page.reload();
  assert.equal(await page.locator('.version').textContent(),v2?'V2.0.0':'V1.9.1');
  return cache;
}
async function main(){
  await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(8765,'127.0.0.1',resolve);});
  let browser;
  try{
    browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(a=>a!=='--single-process')});
    const context=await browser.newContext();
    await setup(context);
    const page=await context.newPage();
    const first=await exercise(page,baseline,'a');
    await page.evaluate(async()=>{
      const draft=MISStrategy.read('BTC');
      MISStrategy.save('BTC',draft);
      MISStrategy.select('BTC','legacy-fixture');
      await withResearchReports('readwrite',store=>storageRequest(store.add({marker:'legacy-report'},'v190:auto-latest')));
    });
    const old=()=>page.evaluate(async()=>[
      localStorage.getItem('mis-strategy-v190:BTC'),
      localStorage.getItem('mis-v190-observation:BTC'),
      await withResearchReports('readonly',store=>storageRequest(store.get('v190:auto-latest'))),
    ]);
    const original=await old();
    const updated=await exercise(page,candidate,'b',first);
    assert.deepEqual(await old(),original);
    await page.evaluate(async()=>{
      const {flex,rules}=MISStrategy.draftV2('BTC');
      MISStrategy.saveV2('BTC',{flex,rules});
      const row={flex,rules:rules.A,status:'pass',candidateOrdinal:0,roi:1,cagr:2,mdd:-3,mae:-4};
      const run={coin:'BTC',mode:'A',v200:'single',results:[row],partial:false,
        provenance:{runId:'v2fixture',snapshotId:'v2snapshot'}};
      await MISV200Journal.save(run,{snapshotId:'v2snapshot'});
      await MISV200Journal.select('BTC','v2fixture:is:0','v2fixture');
    });
    assert.deepEqual(await old(),original);
    const rollback=await exercise(page,baseline,'c',updated);
    assert.deepEqual(await old(),original);
    const legacyLatest=await page.evaluate(()=>withResearchReports('readonly',store=>readResearchRecord(store,'auto-latest')));
    assert.deepEqual(legacyLatest,{marker:'legacy-report'});
    await exercise(page,candidate,'d',rollback);
    assert.deepEqual(await old(),original);
    const state=await page.evaluate(()=>MISV200Journal.read('BTC'));
    assert.equal(state.runs[0].run.provenance.runId,'v2fixture');
    assert.equal(state.selection.id,'v2fixture:is:0');
    console.log('PASS V1.9.1 → V2.0.0 → V1.9.1 → V2.0.0; same origin/profile, old keys unchanged, V2 run and selection restored');
  }finally{if(browser)await browser.close();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
