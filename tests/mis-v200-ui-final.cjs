const assert = require('node:assert/strict');
const {mkdir, readFile} = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const binary = require('@sparticuz/chromium');
const {setup} = require('./v180-browser.cjs');
const {seed} = require('./mis-v200-ui-delta.cjs');

const origin = process.env.MIS_TEST_ORIGIN || 'http://127.0.0.1:8765';
const html = process.env.MIS_REV2_HTML;
const evidence = process.env.MIS_UI_FINAL_CAPTURES;
const before = process.env.MIS_DELTA_BEFORE === '1';
const widths = (process.env.MIS_REV2_WIDTHS || '1536,390,320,414').split(',').map(Number);

async function run(browser, width) {
  const context = await browser.newContext({
    viewport:{width,height:width===1536?1000:844},
    hasTouch:width!==1536,serviceWorkers:'block',
  });
  const suffix = width===1536 ? 'PC' : width===390 ? 'iPhone' : '';
  const destination = evidence && suffix ? path.join(evidence,before?'before':'after') : null;
  const crop = async (locator, key) => {
    if (destination) await locator.screenshot({path:path.join(destination,key+'_'+suffix+'.png'),animations:'disabled'});
  };
  try {
    if (destination) await mkdir(destination,{recursive:true});
    await setup(context);
    await context.route(origin+'/__mis_rev2_reference.html',route=>route.fulfill({path:html,contentType:'text/html'}));
    const reference = await context.newPage();
    await reference.goto(origin+'/__mis_rev2_reference.html');
    const fixture = await reference.evaluate(() => ({config:draft(),samples:[getRun('AUTO-001'),getRun('SINGLE-002')]}));
    await reference.close();
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    const nav = name => page.locator('#workspace-nav a[href="#'+name+'"]').click();
    const readJournal = () => page.evaluate(()=>MISV200Journal.read('BTC'));
    const overflow = async (where, panel=page) => {
      assert.ok(await panel.locator('html').evaluate(node=>node.scrollWidth<=node.clientWidth), where+' overflow at '+width);
    };
    const selected = (runId,id=runId+':is:0') => page.waitForFunction(async ({runId,id})=>{
      const {selection} = await MISV200Journal.read('BTC');
      return selection?.runId===runId && selection.id===id;
    },{runId,id});
    const rules = async (label, expectedBuy) => {
      const panel = page.locator('#overview-rules');
      await panel.waitFor();
      const tables = panel.locator('table');
      assert.deepEqual(await tables.locator('caption').allTextContents(),['MUA · 100%','BÁN · 100%']);
      assert.deepEqual(await tables.first().locator('td').allTextContents(),expectedBuy);
      assert.deepEqual(await tables.last().locator('td').allTextContents(),['25%','40%','35%']);
      if (!before) {
        const [buy,sell] = await tables.evaluateAll(nodes=>nodes.map(node=>{
          const {x,y,width} = node.getBoundingClientRect();
          return {x,y,width};
        }));
        assert.ok(Math.abs(buy.y-sell.y)<=1 && sell.x>=buy.x+buy.width,label+' side by side');
        const cellsFit = await panel.locator(':is(th,td)').evaluateAll(nodes=>nodes.every(node=>node.scrollWidth<=node.clientWidth+1));
        assert.ok(cellsFit,label+' rule text fits');
      }
      await overflow(label);
      await crop(panel,'U01-'+label);
    };
    const singleTitle = async mode => {
      const title = 'Single Test · CES-'+mode;
      const right = page.locator('#overview-single-card button');
      await right.filter({hasText:title}).waitFor();
      assert.equal(await page.locator('#overview-ranking').isVisible(),false);
      for (const id of ['overview-selected-title','overview-observed']) {
        const node = page.locator('#'+id);
        if (!before) await node.filter({hasText:title}).waitFor();
        assert.equal(await node.textContent(),before?'Single Test':title);
        await crop(node,'U02-'+mode+'-'+id);
      }
    };
    await page.goto(origin+'/#overview');
    await seed(page,fixture);
    await selected('AUTO-001');
    await page.locator('#overview-run option[value="AUTO-001"]').waitFor({state:'attached'});
    await rules('Auto',['100%','—','—']);
    await page.locator('#overview-run-source').selectOption('single');
    await selected('SINGLE-002');
    await singleTitle('B');
    await rules('Single',['30%','30%','40%']);

    // Run the same read-only market fixtures used by the existing browser regression.
    // The chart and transactions below are the untouched outputs of the actual V2 evaluator.
    await page.evaluate(()=>{
      const draft = MISStrategy.draftV2('BTC');
      draft.flex.threshold=0;
      draft.flex.hardFilters=[];
      draft.flex.dynamic=[{id:'day-rsi',type:'RSI',tf:'1D',p:7,q:14,s:9,window:1,op:'ge',limit:0,weight:100,enabled:true}];
      MISStrategy.saveV2('BTC',draft);
    });
    await nav('research');
    const single = page.frameLocator('iframe[title="Single Test"]');
    const openData = async tool => {
      const summary = tool.locator('summary').filter({hasText:'Dữ liệu / Chi phí'});
      await summary.waitFor();
      if (!(await summary.evaluate(node=>node.parentElement.open))) await summary.press('Enter');
      await tool.locator('details[open] > summary').filter({hasText:'Dữ liệu / Chi phí'}).waitFor();
    };
    await openData(single);
    await single.locator('#from').fill('2022-06-01');
    await single.locator('#to').fill('2024-03-01');
    await single.locator('#run').click();
    await single.locator('#status').filter({hasText:'Hoàn tất 1 lần test.'}).waitFor();
    const testedSingle = single.locator('#single-tested');
    const equity = panel=>panel.locator('details[data-tested-detail="equity"]');
    const trades = panel=>panel.locator('details[data-tested-detail="trades"]');
    const follow = panel=>panel.getByRole('button',{name:'Theo dõi trên Overview'});
    if (!before) {
      assert.equal(await equity(testedSingle).count(),1);
      assert.equal(await trades(testedSingle).count(),1);
      assert.equal(await follow(testedSingle).isEnabled(),false);
      await trades(testedSingle).locator('summary').press('Enter');
      assert.ok(await trades(testedSingle).locator('.trade-table tbody > tr').count()>0);
      await trades(testedSingle).getByRole('button',{name:'Xem chỉ báo'}).first().click();
      const tradeDialog = page.locator('dialog.trade-detail[open]');
      await tradeDialog.getByRole('button',{name:'Đóng'}).click();
      await tradeDialog.waitFor({state:'detached'});
      await trades(testedSingle).locator('.specbtn:focus').waitFor();
    }
    await crop(testedSingle,'U03-Single');
    await single.locator('#save').click();
    await single.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    if (!before) {
      assert.equal(await trades(testedSingle).getAttribute('open'),'');
      assert.equal(await testedSingle.locator('canvas').count(),1);
    }
    const recordedSingle=(await readJournal()).runs.find(({run})=>run.v200==='single' && run.mode==='A').run;
    await follow(testedSingle).click();
    await selected(recordedSingle.provenance.runId);
    await nav('overview');
    await singleTitle('A');
    await page.locator('#overview-run').selectOption('SINGLE-002');
    await selected('SINGLE-002');
    await singleTitle('B');
    await page.locator('#overview-run').selectOption(recordedSingle.provenance.runId);
    await selected(recordedSingle.provenance.runId);
    await singleTitle('A');

    await nav('research');
    await single.getByRole('button',{name:'Auto Backtest',exact:true}).click();
    const auto = page.frameLocator('iframe[title="Auto Research"]');
    await openData(auto);
    await auto.locator('#from').fill('2022-06-01');
    await auto.locator('#to').fill('2024-03-01');
    await auto.locator('#split').fill('2022-10-01');
    await auto.locator('#v200-search-scope > summary').click();
    await auto.locator('#mdd').fill('100');
    await auto.locator('#mae').fill('100');
    await auto.locator('#run').click();
    await auto.locator('#status').filter({hasText:'Hoàn tất · Chưa lưu'}).waitFor();
    const testedAuto = auto.locator('#candidate-details');
    await follow(testedAuto).waitFor();
    assert.equal(await follow(testedAuto).isEnabled(),false);
    if (!before) {
      const order=await testedAuto.locator(':scope > div > :is(details,button)').evaluateAll(nodes=>nodes.map(node=>
        (node.matches('details')?node.querySelector('summary'):node).textContent));
      assert.deepEqual(order,['Đường vốn (Equity)','Danh sách giao dịch','Kết quả ngoài mẫu',
        'Theo dõi trên Overview','Dùng cấu hình để nghiên cứu','Xuất ứng viên','Mở trong Single Test','Dữ liệu ứng viên']);
    }
    await overflow('Research Auto',auto);
    await overflow('Research host');
    await crop(testedAuto,'U03-Auto');
    await auto.locator('#v200-save').click();
    await auto.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const archived = (await readJournal()).runs.find(({run})=>run.v200==='auto' && run.provenance.runId!=='AUTO-001').run;
    const row = archived.results[0];
    assert.ok(row.equity.length>1 && row.trades.length>0);
    const journal = auto.locator('#workspace-v200-journal');
    await journal.locator(':scope > summary').click();
    const savedRow = journal.locator('details[data-run="'+archived.provenance.runId+'"]');
    await savedRow.locator('summary').click();
    await savedRow.getByRole('button',{name:'Mở kết quả'}).click();
    await auto.locator('#status').filter({hasText:'Đang xem kết quả đã lưu'}).waitFor();
    if (!before) {
      await equity(testedAuto).locator('summary').press('Enter');
      await equity(testedAuto).getByRole('img').waitFor();
      assert.equal(await testedAuto.locator('canvas').count(),1);
      await crop(equity(testedAuto),'U03-Equity');
      await trades(testedAuto).locator('summary').press('Enter');
      const shown = JSON.parse(await trades(testedAuto).locator('pre').textContent());
      assert.deepEqual(shown,row.trades);
      await crop(trades(testedAuto),'U03-Trades');
      await overflow('Research Auto expanded',auto);
      await overflow('Research host expanded');
    }
    await testedAuto.locator('summary').filter({hasText:'Kết quả ngoài mẫu'}).click();
    const raw = testedAuto.locator('details').filter({hasText:'Dữ liệu ứng viên'});
    await testedAuto.getByText('Dữ liệu ứng viên',{exact:true}).click();
    assert.equal(await raw.getAttribute('open'),'');
    const downloadEvent = page.waitForEvent('download');
    await testedAuto.getByRole('button',{name:'Xuất ứng viên'}).click();
    const download = await downloadEvent;
    assert.equal(download.suggestedFilename(),'MIS_candidate.json');
    assert.deepEqual(JSON.parse(await readFile(await download.path(),'utf8')).flex,row.flex);

    await follow(testedAuto).click();
    await selected(archived.provenance.runId,await page.evaluate(run=>MISStrategy.candidateId(run,run.results[0]),archived));
    const originalDraft = await page.evaluate(()=>MISStrategy.draftV2('BTC'));
    const copy = testedAuto.getByRole('button',{name:'Dùng cấu hình để nghiên cứu'});
    const cancel = page.waitForEvent('dialog').then(dialog=>dialog.dismiss());
    await Promise.all([cancel,copy.click()]);
    assert.deepEqual(await page.evaluate(()=>MISStrategy.draftV2('BTC')),originalDraft);
    const accept = page.waitForEvent('dialog').then(dialog=>dialog.accept());
    await Promise.all([accept,copy.click()]);
    await testedAuto.getByRole('status').filter({hasText:'Đã nạp cấu hình'}).waitFor();
    assert.deepEqual((await readJournal()).runs.find(({run})=>run.provenance.runId===archived.provenance.runId).run,archived);
    await testedAuto.getByRole('button',{name:'Mở trong Single Test'}).click();
    await single.locator('#status').filter({hasText:'Lần chạy này dùng một cấu hình'}).waitFor();
    assert.equal(await single.locator('#save').isEnabled(),false);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,baseline:before,U01:'rules and widths',U02:'CES-B → CES-A → CES-B → CES-A',
      U03:'real Single/Auto results, archived Auto, exports, follow, copy, handoff',tradeCount:row.trades.length,equityPoints:row.equity.length}));
  } finally {
    await context.close();
  }
}

async function main() {
  assert.ok(html,'Set MIS_REV2_HTML to the approved reference HTML.');
  const browser = await chromium.launch({executablePath:await binary.executablePath(),
    args:binary.args.filter(arg=>arg!=='--single-process')});
  try {
    for (const width of widths) await run(browser,width);
  } finally {
    await browser.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
