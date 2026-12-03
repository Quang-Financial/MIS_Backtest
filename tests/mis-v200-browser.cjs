const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const binary = require('@sparticuz/chromium');
const {setup} = require('./v180-browser.cjs');
const url=process.env.MIS_TEST_ORIGIN || 'http://127.0.0.1:8765';
async function run(browser,width){
  const height = width === 1536 ? 1000 : 844;
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  try {
    await setup(context);
    let block=true;
    await context.route('https://www.okx.com/api/v5/market/history-candles?**', route=>
      block&&!route.request().frame().parentFrame()?route.abort():route.fallback());
    const page=await context.newPage();
    page.setDefaultTimeout(13000);
    const errors=[];
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    const suffix = width === 1536 ? 'PC' : width === 390 ? 'iPhone' : null;
    const captures = process.env.MIS_REV2_SCREENSHOTS;
    const screenshot = async name => {
      if (!captures || !suffix) return;
      await fs.mkdir(captures,{recursive:true});
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:path.join(captures,name+'_'+suffix+'.png'),fullPage:true,animations:'disabled'});
    };
    const noOverflow = async (screen, iframe = null) => {
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,screen+' page width '+width);
      if (iframe) {
        assert.equal(await iframe.locator('html').evaluate(el=>el.scrollWidth<=el.ownerDocument.defaultView.innerWidth),
          true,screen+' panel width '+width);
      }
    };
    const nav=screen=>page.locator(`#workspace-nav a[href="#${screen}"]`).click();
    const tool = async name => {
      const selected = page.locator('iframe[title="' + name + '"]:visible');
      if (await selected.count()) return;
      const from = name === 'Auto Research' ? 'Single Test' : 'Auto Research';
      const label = name === 'Auto Research' ? 'Auto Backtest' : 'Single Test';
      await page.frameLocator('iframe[title="' + from + '"]')
        .getByRole('button',{name:label,exact:true}).click();
    };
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
    await auto.locator('summary').filter({hasText:'Dữ liệu / Chi phí'}).click();
    await auto.locator('#from').fill('2022-06-01');
    await auto.locator('#to').fill('2024-03-01');
    // Pre-existing source details wrap split date.
    const sources=auto.locator('summary').filter({hasText:'Nguồn cấu hình và dữ liệu'});
    if(await sources.count()&&!(await auto.locator('#split').isVisible()))await sources.click();
    await auto.locator('#split').fill('2022-10-01');
    await auto.locator('#v200-search-scope > summary').click();
    await auto.locator('#mdd').fill('100');
    await auto.locator('#mae').fill('100');
    await auto.locator('[data-v200-search="threshold"] input[type="checkbox"]').check();
    await auto.locator('[data-v200-search="threshold"]').evaluate(row => {
      const add = [...row.querySelectorAll('button')].find(button=>button.textContent==='Thêm giá trị');
      while (row.querySelectorAll('[data-values]').length < 25) add.click();
      row.querySelectorAll('[data-values]').forEach((input,index) => { input.value = String(index); });
    });
    await auto.locator('#run').click();
    await auto.locator('#status').filter({hasText:'Hoàn tất · Chưa lưu'}).waitFor();
    assert.equal(await page.evaluate(async()=> (await MISV200Journal.read('BTC')).runs.length),0);
    await auto.locator('#v200-save').click();
    await auto.locator('#status').filter({hasText:'Đã lưu vào nhật ký'}).waitFor();
    assert.equal(await page.evaluate(async()=> (await MISV200Journal.read('BTC')).runs.length),1);
    assert.equal(await page.evaluate(async()=> (await MISV200Journal.read('BTC')).selection),undefined);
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
    await page.locator('#overview-confirmed-label').filter({hasText:'CES_Top 1'}).waitFor();
    await page.locator('#overview-score').filter({hasText:'N/A / 100'}).waitFor();
    assert.equal(await page.locator('#overview-live-ces').textContent(),'N/A / 100');
    const comparison = page.locator('#overview-week-comparison');
    assert.deepEqual(await comparison.locator('dt').allTextContents(), ['Top 1', 'Live']);
    assert.deepEqual(await comparison.locator('dd').allTextContents(), ['N/A', 'N/A']);
    await page.locator('#overview-rows button').nth(1).click();
    await page.locator('#overview-confirmed-label').filter({hasText:'CES_Top 2'}).waitFor();
    const initialSelection = await page.evaluate(async()=> (await MISV200Journal.read('BTC')).selection);
    await page.locator('#overview-goal').selectOption('mdd');
    assert.deepEqual(await page.evaluate(async()=> (await MISV200Journal.read('BTC')).selection),initialSelection);
    assert.equal(await page.locator('#overview-rows button').count(),15);
    await page.locator('#overview-refresh').click();
    await page.locator('#overview-refresh-status[data-state="error"]').waitFor();
    assert.equal(await page.locator('#overview-score').textContent(),'N/A / 100');
    assert.equal(await page.locator('#overview-live-ces').textContent(),'N/A / 100');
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
    assert.equal(await single.locator('#workspace-v200-journal').getAttribute('open'),null);
    const journal = single.locator('#workspace-v200-journal');
    await journal.locator(':scope > summary').click();
    await journal.locator('#workspace-v200-runs summary').filter({hasText:'Single Test'}).click();
    const drawer=journal.locator('#workspace-v200-runs details').filter({hasText:'Single Test'});
    await drawer.getByRole('button',{name:'Chọn cho Tổng quan'}).click();
    await nav('overview');
    await page.locator('#overview-confirmed-label').filter({hasText:'CES_Single Test'}).waitFor();
    assert.equal(await page.locator('#overview-ranking').isVisible(),false);
    await page.locator('#overview-run-source').selectOption('auto');
    await page.waitForFunction(async id => (await MISV200Journal.read('BTC')).selection?.id===id,initialSelection.id);
    await page.locator('#overview-run-source').selectOption('single');
    await page.locator('#overview-confirmed-label').filter({hasText:'CES_Single Test'}).waitFor();
    await page.reload();
    await page.locator('#overview-confirmed-label').filter({hasText:'CES_Single Test'}).waitFor();
    block=false;
    await page.locator('#overview-refresh').click();
    await page.locator('#overview-refresh-status[data-state="success"]').waitFor();
    assert.ok((await page.locator('#overview-week-comparison .overview-indicator-card').first().textContent()).includes('RSI'));
    await page.locator('#overview-indicator-cutoff').filter({hasText:'2026-11-23'}).waitFor();
    await noOverflow('Overview Single');
    await screenshot('Overview_Single');
    await page.locator('#overview-run-source').selectOption('auto');
    await page.waitForFunction(async id => (await MISV200Journal.read('BTC')).selection?.id===id,initialSelection.id);
    await noOverflow('Overview Auto');
    await screenshot('Overview');

    await nav('research');
    await tool('Auto Research');
    const autoJournal=auto.locator('#workspace-v200-journal');
    const journalSummary=autoJournal.locator(':scope > summary');
    if (await autoJournal.getAttribute('open') === null) await journalSummary.click();
    await autoJournal.locator('#workspace-v200-filter').selectOption('auto');
    const archivedAuto=autoJournal.locator('#workspace-v200-runs details').filter({hasText:'Auto Backtest'});
    if (await archivedAuto.getAttribute('open') === null) await archivedAuto.locator('summary').click();
    await archivedAuto.getByRole('button',{name:'Mở kết quả'}).click();
    await auto.locator('#status').filter({hasText:'Đang xem kết quả đã lưu'}).waitFor();
    await autoJournal.locator('#workspace-v200-filter').selectOption('all');
    await noOverflow('Journal',auto);
    await screenshot('Journal');
    await journalSummary.click();

    const scope = auto.locator('#v200-search-scope');
    if (await scope.getAttribute('open') !== null) await scope.locator(':scope > summary').click();
    const advanced=auto.locator('summary').filter({hasText:'Dữ liệu / Chi phí'});
    if (await advanced.evaluate(el=>el.parentElement.open)) await advanced.click();
    const choice=auto.locator('#results [data-i="2"]');
    await choice.click();
    const beforeCopy = await page.evaluate(async ()=> (await MISV200Journal.read('BTC')).selection);
    const copyDialog = page.waitForEvent('dialog').then(dialog=>dialog.accept());
    await Promise.all([copyDialog,auto.getByRole('button',{name:'Dùng cấu hình để nghiên cứu'}).click()]);
    await auto.locator('.mis-draft-source').filter({hasText:'Top 3 · CES-A'}).waitFor();
    const copied = await page.evaluate(()=>MISStrategy.draftV2('BTC').provenance);
    assert.equal(copied.goal,'mdd');
    assert.equal(copied.rank,3);
    assert.deepEqual(await page.evaluate(async ()=> (await MISV200Journal.read('BTC')).selection),beforeCopy);
    await noOverflow('Research',auto);
    await screenshot('Research');

    const editor=auto.frameLocator('iframe[data-research-editor]');
    await editor.locator('[data-edit="0"]').click();
    const modal = page.locator('#indDialog[open]');
    await modal.waitFor();
    await noOverflow('Research modal',editor);
    await screenshot('Research_Modal');
    await modal.getByRole('button',{name:'Hủy'}).click();
    await modal.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>MISStrategy.draftV2('BTC').provenance),copied);
    await editor.locator('[data-edit="0"]').click();
    await modal.waitFor();
    await page.mouse.click(4,4);
    await modal.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>MISStrategy.draftV2('BTC').provenance),copied);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,save:'manual',asset:'BTC',autoRows:25,singleTrades:singleData.results[0].trades.length,offlineOverview:'PASS',deletionProtected:true,persistence:true}));
  }finally{await context.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(arg=>arg!=='--single-process')});
  const widths = (process.env.MIS_REV2_WIDTHS || '1536,390,320,414').split(',').map(Number);
  try {for(const size of widths)await run(browser,size);}
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
