const assert = require('node:assert/strict');
const {join} = require('node:path');
const {chromium} = require('playwright');
const binary = require('@sparticuz/chromium');
const {setup} = require('./v180-browser.cjs');
const url='http://127.0.0.1:8765';
async function run(browser,width){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block'});
  try {
    await setup(context);
    let block=true;
    await context.route('https://www.okx.com/api/v5/market/history-candles?**', route=>
      block&&!route.request().frame().parentFrame()?route.abort():route.fallback());
    const page=await context.newPage();
    page.setDefaultTimeout(13000);
    const errors=[];
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    async function capture(index, locator) {
      const folder = process.env.MIS_VISUAL_EVIDENCE;
      if (!folder) return;
      const path = join(folder, 'VIS-' + String(index).padStart(2, '0') + '-' + width + '.png');
      if (locator) await locator.screenshot({path});
      else {
        for (const frame of page.frames()) await frame.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({path, fullPage: true});
      }
    }
    const nav=screen=>page.locator(`#workspace-nav a[href="#${screen}"]`).click();
    const tool=name=>page.locator('#workspace-tools').getByRole('button',{name,exact:true}).click();
    await page.goto(url+'/#overview');
    await page.locator('#overview-refresh-status[data-state="error"]').waitFor();
    await page.evaluate(()=>{
      const draft=MISStrategy.draftV2('BTC');
      draft.flex.threshold=0;
      draft.flex.hardFilters=[];
      draft.flex.dynamic=[{id:'day-rsi',type:'RSI',tf:'1D',p:7,q:14,s:9,window:1,op:'ge',limit:0,weight:100,enabled:true}];
      MISStrategy.saveV2('BTC',draft);
    });
    await nav('research');
    await tool('Auto Research');
    const auto=page.frameLocator('iframe[title="Auto Research"]');
    await auto.locator('#from').fill('2022-06-01');
    await auto.locator('#to').fill('2024-03-01');
    // Pre-existing source details wrap split date.
    const sources=auto.locator('summary').filter({hasText:'Nguồn cấu hình và dữ liệu'});
    if(await sources.count()&&!(await auto.locator('#split').isVisible()))await sources.click();
    await auto.locator('#split').fill('2022-10-01');
    await auto.locator('#mdd').fill('100');
    await auto.locator('#mae').fill('100');
    await auto.locator('#v200-search-scope > summary').click();
    await auto.locator('[data-v200-search="threshold"] input[type="checkbox"]').check();
    const thresholds = auto.locator('[data-v200-search="threshold"]');
    for (let i = 0; i < 25; i++) {
      if (i >= 3) await thresholds.getByRole('button', { name: 'Thêm giá trị' }).click();
      await thresholds.locator('[data-values]').nth(i).fill(String(i));
    }
    await auto.locator('#run').click();
    await auto.locator('#status').filter({hasText:'Hoàn tất · Chưa lưu'}).waitFor();
    assert.equal(await page.evaluate(async()=> (await MISV200Journal.read('BTC')).runs.length),0);
    await auto.locator('#v200-search-scope > summary').click();
    await capture(4);
    await capture(6, auto.locator('.mis-research-results'));
    assert.equal(await auto.getByRole('button',{name:'Chọn cho Tổng quan', exact:true}).isEnabled(), false);
    await auto.locator('#v200-save').click();
    await auto.locator('#status').filter({hasText:'Đã lưu vào nhật ký'}).waitFor();
    assert.equal(await page.evaluate(async()=> (await MISV200Journal.read('BTC')).runs.length),1);
    assert.equal(await page.evaluate(async()=> (await MISV200Journal.read('BTC')).selection),undefined);
    assert.equal(await auto.getByRole('button',{name:'Chọn cho Tổng quan', exact:true}).isEnabled(), true);
    const autoData=await page.evaluate(async()=> (await MISV200Journal.read('BTC')).runs[0].run);
    assert.equal(autoData.done,25);
    assert.equal(autoData.results.length,25);
    await nav('overview');
    await page.locator('#overview-rows button').nth(14).waitFor();
    assert.equal(await page.locator('#overview-rows button').count(),15);
    // Durable save is idempotent; altered content under the same ID is rejected.
    const journalState=await page.evaluate(async run=>{
      const snapshot=await MISV200Journal.snapshot(run.provenance.snapshotId);
      await MISV200Journal.save(run,snapshot);
      let rejected=false;
      try {await MISV200Journal.save({...run,requested:7},snapshot);}
      catch(error){rejected=error.message.includes('Xung đột');}
      return {count:(await MISV200Journal.read('BTC')).runs.length,rejected};
    },autoData);
    assert.deepEqual(journalState,{count:1,rejected:true});
    assert.equal(await page.locator('#overview-readiness').textContent(),'N/A');
    await page.locator('#overview-rows button').first().click();
    await page.locator('#overview-ces-title').filter({hasText:'Top 1'}).waitFor();
    assert.equal(await page.locator('#overview-week-comparison li:first-child dd').count(),2);
    await page.locator('#overview-rows button').nth(1).click();
    await page.locator('#overview-ces-title').filter({hasText:'CES_Top 2'}).waitFor();
    await capture(10, page.locator('.overview-action-grid'));
    const protectedRun=autoData.provenance.runId;
    await assert.rejects(page.evaluate(runId=>MISV200Journal.remove('BTC',runId),protectedRun),/chọn cấu hình khác/i);
    await nav('research');
    await tool('Single Test');
    const single=page.frameLocator('iframe[title="Single Test"]');
    await single.locator('summary').filter({hasText:'Dữ liệu / Chi phí'}).click();
    await single.locator('#from').fill('2022-06-01');
    await single.locator('#to').fill('2024-03-01');
    await single.locator('#run').click();
    await single.locator('#status').filter({hasText:'Hoàn tất 1 lần test.'}).waitFor();
    await single.locator('#save').click();
    await single.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const singleData=await page.evaluate(async()=> (await MISV200Journal.read('BTC')).runs.find(entry=>entry.run.v200==='single').run);
    assert.ok(singleData.results[0].trades.length);
    await capture(5, single.locator('.mis-research-results'));
    await capture(7, single.locator('#workspace-v200-journal'));
    assert.equal(await single.locator('#workspace-v200-journal').getAttribute('open'),null);
    await single.locator('#workspace-v200-journal > summary').click();
    await single.locator('#workspace-v200-runs summary').filter({hasText:'Single Test'}).click();
    const drawer=single.locator('#workspace-v200-runs details').filter({hasText:'Single Test'});
    await capture(8, single.locator('#workspace-v200-journal'));
    await drawer.getByRole('button',{name:'Mở kết quả'}).click();
    await single.locator('#status').filter({hasText:'Đang xem kết quả đã lưu.'}).waitFor();
    await capture(9, single.locator('#single-tested'));
    await drawer.getByRole('button',{name:'Chọn cho Tổng quan'}).click();
    await nav('overview');
    await page.locator('#overview-ces-title').filter({hasText:'Single Test'}).waitFor();
    await page.reload();
    await page.locator('#overview-ces-title').filter({hasText:'Single Test'}).waitFor();
    block=false;
    await page.locator('#overview-refresh').click();
    await page.locator('#overview-refresh-status[data-state="success"]').waitFor();
    assert.ok((await page.locator('.overview-indicator-cards li').first().textContent()).includes('RSI'));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await capture(1);
    await capture(2, page.locator('.overview-signal'));
    await capture(3, page.locator('.overview-indicator-cards'));
    await capture(11, page.locator('.overview-chart-card'));
    await capture(12, page.locator('.overview-action-grid'));
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,save:'manual',asset:'BTC',autoRows:25,singleTrades:singleData.results[0].trades.length,offlineOverview:'PASS',deletionProtected:true,persistence:true}));
  }finally{await context.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(arg=>arg!=='--single-process')});
  try {for(const size of [1536,390])await run(browser,size);}
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
