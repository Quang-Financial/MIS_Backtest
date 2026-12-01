const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { setup, clock } = require('./v180-browser.cjs');
const origin = 'http://127.0.0.1:8765';

async function reproduce(browser, width) {
  const context = await browser.newContext({ viewport:{width,height:width>1000?1024:896},serviceWorkers:'block' });
  try {
    await setup(context);
    await context.route('https://www.okx.com/api/v5/market/candles?**',route => {
      const week = Date.UTC(2026,10,23);
      return route.fulfill({json:{code:'0',data:[[week,60100,62000,58000,59750,2300,0,0,0].map(String)]}});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/index.html#overview');
    await page.locator('#overview-refresh-status[data-state="success"]').waitFor();
    await page.locator('#overview-live-coverage').filter({hasText:/F&G/}).waitFor();
    assert.match(await page.locator('.version').textContent(),/V1.9.0/);
    assert.doesNotMatch(await page.locator('#overview-decision').innerText(),/BUY – ĐỀ XUẤT MUA/);
    const overview = page.locator('#workspace-overview');
    const panels = await Promise.all(['.overview-action','.overview-signal','.overview-observation']
      .map(selector=>overview.locator(selector).boundingBox()));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(width>1050) assert.ok(panels[0].x<panels[1].x&&panels[1].x<panels[2].x);
    else assert.ok(panels[0].y<panels[1].y&&panels[1].y<panels[2].y);
    assert.ok((await page.locator('#overview-chart').boundingBox()).y>panels[2].y);
    const frame = page.locator('#overview-chart-frame');
    await frame.selectOption('D');
    assert.ok(await page.locator('#overview-rsi-panel').isHidden());
    await frame.selectOption('W');
    assert.ok(await page.locator('#overview-rsi-panel').isVisible());
    await page.evaluate(() => {
      const state = MISStrategy.active('BTC');
      state.flex.dynamic = [{type:'RSI',tf:'1W',p:14,q:20,s:9,window:1,op:'le',
        limit:100,weight:100,enabled:true,hard:false}];
      state.flex.threshold = 0;
      MISStrategy.save('BTC',state);
    });
    try {
      await page.waitForFunction(() => document.querySelector('#overview-live-ces').textContent !== '— / 100', null, {timeout:6000});
    } catch(error) {
      console.error(await page.locator('#overview-live-coverage,#overview-status,#overview-live-status,#overview-price-time').allTextContents(),errors);
      throw error;
    }
    await page.evaluate(value=>{window.misFixtureClock=value},clock+301000);
    await page.selectOption('#overview-chart-frame','D');
    await page.selectOption('#overview-chart-frame','W');
    await page.locator('#overview-live-ces').filter({hasText:'— / 100'}).waitFor();
    assert.doesNotMatch(await page.locator('#overview-decision').innerText(),/BUY – ĐỀ XUẤT MUA/);
    await page.evaluate(value=>{window.misFixtureClock=value;scrollTo(0,0)},clock);
    if(process.env.MIS_V190_SCREENSHOTS)
      await page.screenshot({path:process.env.MIS_V190_SCREENSHOTS+'/overview-'+width+'.png',fullPage:true});

    await page.locator('#workspace-nav a[href="#research"]').click();
    const single=page.frameLocator('iframe[title="Single Test"]');
    await single.getByRole('button',{name:'Chạy một cấu hình'}).waitFor();
    assert.equal(await single.locator('#params').getByText('RSI14 ngày').count(),0);
    await single.locator('#addIndicator').click();
    await single.locator('#ind_type').selectOption('MFI');
    assert.equal(await single.locator('#ind_tf').inputValue(),'1W');
    assert.equal(await single.locator('#ind_weight').inputValue(),'0');
    await single.locator('#indDialog').press('Escape');
    await page.locator('#workspace-tools').getByRole('button',{name:'Auto Research'}).click();
    const auto=page.frameLocator('iframe[title="Auto Research"]');
    await auto.locator('#from').fill('2022-06-01');
    await auto.locator('#to').fill('2024-03-01');
    await auto.locator('#count').selectOption('100');
    await auto.locator('#mdd').fill('100');
    await auto.locator('#mae').fill('100');
    await auto.locator('summary').filter({hasText:'Nguồn cấu hình và dữ liệu'}).click();
    await auto.locator('#split').fill('2022-10-01');
    await auto.locator('[data-type][value="MFI"]').check();
    await auto.locator('#run').click();
    await auto.getByText('Hoàn tất · đã lưu trên thiết bị',{exact:true}).waitFor();
    await auto.getByRole('button',{name:'CAGR',exact:true}).click();
    assert.equal(await auto.getByRole('button',{name:'CAGR',exact:true}).getAttribute('aria-pressed'),'true');
    const rows = await auto.locator('#results tbody tr').count();
    assert.ok(rows>0&&rows<=20);
    const diagnostics = await auto.locator('body').evaluate(() =>
      [...new Set(report.all.filter(row=>row.status==='error').map(row=>row.error))]);
    assert.deepEqual(diagnostics,[]);
    assert.ok(await auto.locator('body').evaluate(() => report.all.some(row =>
      row.flex.dynamic?.some(indicator=>indicator.type==='MFI'&&indicator.weight>0) &&
      !['error','missing'].includes(row.status))));

    assert.equal(await auto.locator('.mis-research-grid').count(),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.MIS_V190_SCREENSHOTS){
      await auto.locator('body').evaluate(body=>body.ownerDocument.defaultView.scrollTo(0,0));
      await page.evaluate(()=>scrollTo(0,0));
      await page.screenshot({path:process.env.MIS_V190_SCREENSHOTS+'/research-'+width+'.png',fullPage:true});
    }
    assert.deepEqual(errors,[]);
    console.log(width+'px PASS — fixtures tổng hợp · Overview, Live fail-closed, RSI, MFI và Research');
  } finally {
    await context.close();
  }
}

(async()=>{
  const binary = process.env.MIS_PACKAGED_CHROMIUM ? require('@sparticuz/chromium') : null;
  const browser = await chromium.launch(binary ? {executablePath:await binary.executablePath(),
    args:binary.args.filter(arg=>arg!=='--single-process')} : {});
  try {
    for (const width of [1536,390,414]) await reproduce(browser,width);
  } finally { await browser.close(); }
})().catch(error=>{ console.error(error);process.exitCode=1; });
