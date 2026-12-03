const assert = require('node:assert/strict');
const {mkdir} = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const binary = require('@sparticuz/chromium');
const {setup} = require('./v180-browser.cjs');

const origin = process.env.MIS_TEST_ORIGIN || 'http://127.0.0.1:8765';
const html = process.env.MIS_REV2_HTML;
const captures = process.env.MIS_REV2_SCREENSHOTS;
const before = process.env.MIS_DELTA_BEFORE === '1';
const viewports = [1536, 390, 320, 414];

async function seed(page, fixture) {
  await page.evaluate(async ({config, samples}) => {
    const asset = 'BTC';
    const draft = MISStrategy.draftV2(asset);
    const toFlex = (base, prefix) => ({
      ...draft.flex, threshold: base.threshold, btcDrawdown: base.dd, belowEMA200: base.ema,
      dynamic: base.ind.map(([type, p, tf, op, limit, weight, enabled],index) => ({
        id: prefix + '-' + index, type: type === 'Fear & Greed' ? 'Fear' : type,
        p: p ?? 14, tf, op:op === '≤' ? 'le' : 'ge', limit, weight, enabled,
        q: 20, s: 9, window: 1,
      })),
      hardFilters: [
        {id:'drawdown',type:'drawdown',limit:base.dd,enabled:true},
        {id:'weekly-ema',type:'ema',enabled:base.ema},
      ],
    });
    MISStrategy.saveV2(asset,{...draft,mode:'A',flex:toFlex(config,'base')});
    const bars = await fullDaily(asset);
    const snapshot = await researchSnapshot(asset, bars, bars, await fearDaily());
    for (const sample of samples) {
      const mode = sample.mode.slice(-1);
      const results = sample.candidates.map((item, index) => ({
        candidateOrdinal:index, status:'pass', buyCount:item.trade, trades:[],
        roi:item.ROI, cagr:item.CAGR, mdd:item.MDD, mae:item.MAE,
        flex:toFlex(item.conf,'base'), rules:draft.rules[mode],
      }));
      const run = {
        v200:sample.type, coin:asset, mode, version:'2.0.0',
        provenance:{runId:sample.id, snapshotId:snapshot.snapshotId, indicatorSchema:2, inputMode:'fixture'},
        from:'2021-01-01', to:'2026-11-29', goal:'roi', searchGoal:'roi', requested:results.length,
        capital:10000, fee:0.1, slippage:0.05, partial:false, done:results.length, noTrade:0, rejected:0,
        onlyMDD:0, onlyMAE:0, both:0, missing:0, errors:0, results, selected:results, all:results,
        audit:{fixedCandidateWindows:[], prefixAudit:[]},
      };
      window.misFixtureClock++;
      await MISV200Journal.save(run,snapshot);
    }
    await MISV200Journal.select(asset,'AUTO-001:is:0','AUTO-001');
  }, fixture);
}

async function run(browser, width) {
  const suffix = width === 1536 ? 'PC' : width === 390 ? 'iPhone' : '';
  const context = await browser.newContext({viewport:{width,height:width === 1536 ? 1000 : 844},
    serviceWorkers:'block', hasTouch:width !== 1536});
  try {
    await setup(context);
    await context.route(origin + '/__mis_rev2_reference.html', route => route.fulfill({path: html, contentType:'text/html'}));
    // Use the actual REV2 example configurations and KPIs for both browser runs.
    const reference = await context.newPage();
    await reference.goto(origin + '/__mis_rev2_reference.html');
    const fixture = await reference.evaluate(() => ({config:draft(),samples:[getRun('AUTO-001'),getRun('SINGLE-002')]}));
    const shot = async (page, key, prefix) => {
      if (captures && suffix) await page.screenshot({path:path.join(captures,prefix,key+'_'+suffix+'.png'),
        fullPage:true,animations:'disabled'});
    };
    if (captures && suffix && !before) {
      for (const [name, hash] of Object.entries({Overview:'',Overview_Single:'#single',Research:'#research',
        Research_Modal:'#modal',Journal:'#journal'})) {
        await reference.goto(origin + '/__mis_rev2_reference.html' + hash);
        await reference.reload();
        // Match the replay's unavailable scores. The owner ZIP is kept as issued.
        if (name.startsWith('Overview')) await reference.evaluate(() => {
          for (const run of journal) for (const candidate of run.candidates) candidate.live=null;
          renderOverview();
          const confirmed = document.querySelector('#signal-card .score');
          confirmed.classList.add('missing');
          confirmed.querySelector('strong').className='na';
          confirmed.querySelector('strong').textContent='N/A / 100';
          const readiness = document.querySelector('#signal-card .ready');
          readiness.querySelector('b:last-child').textContent='N/A';
          readiness.querySelector('.track').hidden=true;
          for (const cell of document.querySelectorAll('#signal-card .cells div:last-child b')) cell.textContent='N/A';
        });
        await shot(reference,name,'equivalent-rev2');
      }
    }
    await reference.close();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const snap = async name => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,name);
      await page.evaluate(() => scrollTo(0,0));
      await shot(page,name,before ? 'before' : 'after');
    };
    const crop = async (name, locator) => {
      if (!captures || !suffix) return;
      const folder = path.join(captures,before ? 'before-crops' : 'after-crops');
      await mkdir(folder,{recursive:true});
      await locator.screenshot({path:path.join(folder,name+'_'+suffix+'.png'),animations:'disabled'});
    };
    await page.goto(origin+'/#overview');
    await seed(page,fixture);
    await page.locator('#overview-run').locator('option[value="AUTO-001"]').waitFor({state:'attached'});
    await page.waitForFunction(() => document.querySelector('#overview-refresh-status').dataset.state === 'success');
    const score = page.locator('#overview-live-ces');
    assert.match(await score.textContent(),/N\/A/);
    assert.match(await page.locator('#overview-score').textContent(),/N\/A/);
    assert.equal(await page.locator('#overview-rows button').count(),15);
    if (!before) {
      assert.deepEqual(await page.locator('.overview-ranked thead th').allTextContents(),
        ['Chọn','Top','ROI','CAGR','MDD','MAE']);
      assert.equal(await page.locator('#overview-rows button[aria-pressed=true]').count(),1);
      assert.equal(await page.locator('#overview-ranking-coverage').textContent(),'15/25 hợp lệ');
      assert.match(await page.locator('#overview-active-selection').textContent(),/Top 1.*CES-A.*AUTO-001/);
      assert.equal(await score.locator('..').getAttribute('data-missing'),'');
      assert.equal(await page.locator('.overview-indicator-card').count(),4);
      const tiles = await page.locator('.overview-ces-pair > div').evaluateAll(list => list.map(el=>el.offsetWidth));
      assert.ok(Math.abs(tiles[0]-tiles[1]) <= 1);
      if (width < 901) {
        const panel = page.locator('#overview-ranking');
        assert.ok(await panel.evaluate(el => el.clientHeight <= 255 && el.scrollHeight > el.clientHeight));
        assert.equal(await panel.locator('thead').evaluate(el=>getComputedStyle(el).position),'sticky');
        assert.ok((await page.locator('.overview-observation').boundingBox()).y <
          (await page.locator('.overview-action').boundingBox()).y);
      }
    }
    await snap('Overview');
    await crop('D03',page.locator('.overview-observation'));
    await page.locator('#overview-run-source').selectOption('single');
    await page.locator('#overview-single-card button').filter({hasText:'CES-B'}).waitFor();
    await page.locator('#overview-ranking').waitFor({state:'hidden'});
    if (!before) {
      assert.match(await page.locator('#overview-active-selection').textContent(),/Single Test.*CES-B.*SINGLE-002/);
      assert.equal(await page.locator('#overview-single-card .overview-kpis > div').count(),4);
      assert.equal(await page.locator('#overview-goal').isVisible(),false);
      const columns = await page.locator('#overview-single-card .overview-kpis')
        .evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
      assert.equal(columns,width <= 345 ? 2 : 4);
    }
    await snap('Overview_Single');
    await crop('D04',page.locator('.overview-observation'));
    await page.locator('#overview-run-source').selectOption('auto');
    await page.locator('#overview-ranking').waitFor();
    await page.locator('#workspace-nav a[href="#research"]').click();
    await page.frameLocator('iframe[title="Single Test"]').getByRole('button',{name:'Auto Backtest',exact:true}).click();
    const auto = page.frameLocator('iframe[title="Auto Research"]');
    const editor = auto.frameLocator('iframe[data-research-editor]');
    const journal = auto.locator('#workspace-v200-journal');
    assert.equal(await journal.getAttribute('open'),null);
    await journal.locator(':scope > summary').click();
    await journal.locator('details[data-run="AUTO-001"]').waitFor();
    const ordered = await journal.locator('details[data-run]').evaluateAll(list=>list.map(el=>el.dataset.run));
    assert.deepEqual(ordered,['SINGLE-002','AUTO-001']);
    await journal.locator('[data-run="AUTO-001"] > summary').click();
    await journal.locator('[data-run="AUTO-001"]').getByRole('button',{name:'Mở kết quả'}).click();
    await auto.locator('#candidate-details button.mis-tested-action').first().waitFor();
    await journal.locator('[data-run="AUTO-001"] > summary').click();
    await journal.locator('[data-run="SINGLE-002"] > summary').click();
    if (!before) {
      await journal.locator('[data-run="SINGLE-002"] .mis-tested-kpis').waitFor();
      assert.equal(await journal.locator('[data-run="SINGLE-002"] .mis-tested-kpis > div').count(),4);
      assert.deepEqual(await journal.locator('[data-run="SINGLE-002"] .mis-journal-actions button').allTextContents(),
        ['Mở kết quả','Chọn cho Tổng quan','Xóa lượt']);
      assert.match(await journal.locator('[data-run="AUTO-001"] summary').textContent(),/Đang theo dõi/);
      assert.equal(await journal.locator('[data-run="SINGLE-002"] .mis-journal-actions button').last().isEnabled(),true);
    }
    await snap('Journal');
    await crop('D05',journal);
    await journal.locator(':scope > summary').click();
    assert.equal(await editor.locator('#params [data-edit]').count(),4);
    assert.equal(await editor.locator('#v200-filters .settings-filter').count(),2);
    assert.equal(await auto.locator('html').evaluate(el=>el.scrollWidth<=el.ownerDocument.defaultView.innerWidth),true);
    assert.equal(await editor.locator('html').evaluate(el=>el.scrollWidth<=el.ownerDocument.defaultView.innerWidth),true);
    assert.equal(await auto.locator('#rank-objective').inputValue(),'roi');
    if (!before) {
      const row = editor.locator('.research-strategy-row');
      const mode = await row.locator('#mode').boundingBox();
      const threshold = await row.locator('#threshold').boundingBox();
      assert.ok(Math.abs(mode.y - threshold.y) <= 2 && mode.x < threshold.x);
      assert.equal(await row.locator('#mode').inputValue(),'A');
      assert.equal(await row.locator('#threshold').inputValue(),'65');
      assert.match(await auto.locator('#candidate-details .mis-tested-title').textContent(),/^Top 1 · CES-A$/);
      assert.equal(await auto.locator('#candidate-details .mis-tested-kpis > div').count(),4);
      assert.equal(await auto.getByRole('button',{name:'Dùng cấu hình để nghiên cứu'}).isVisible(),true);
    }
    await snap('Research');
    await crop('D01',auto.locator('.mis-research-settings'));
    await crop('D01-result',auto.locator('.mis-research-selection'));
    const opener = editor.locator('#params [data-edit="0"]');
    await opener.click();
    const modal = page.locator('#indDialog[open]');
    await modal.waitFor();
    if (!before) {
      assert.deepEqual(await modal.locator('.fields label:not([hidden]) :is(input,select)').evaluateAll(list=>list.map(el=>el.id)),
        ['ind_type','ind_tf','ind_p','ind_op','ind_limit','ind_weight']);
      const box = await modal.boundingBox();
      assert.ok(box.width <= 420 && Math.abs(box.x + box.width/2 - width/2) <= 2);
      if (width !== 1536) assert.ok((await modal.locator('#ind_tf').boundingBox()).height >= 44);
    }
    await snap('Research_Modal');
    await crop('D02',modal);
    await page.keyboard.press('Escape');
    await modal.waitFor({state:'detached'});
    await editor.locator('#params [data-edit="0"]:focus').waitFor();
    if (!before && suffix) {
      await auto.locator('#results [data-i="2"]').click();
      const decision = page.waitForEvent('dialog').then(dialog=>dialog.accept());
      await Promise.all([decision,auto.getByRole('button',{name:'Dùng cấu hình để nghiên cứu'}).click()]);
      await auto.locator('.mis-draft-source').filter({hasText:'Top 3 · CES-A'}).waitFor();
      await snap('Research_A01');
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width, baseline:before, cases:['D01','D02','D03','D04','D05'], overflow:false}));
  } finally {
    await context.close();
  }
}

async function main() {
  assert.ok(html,'Set MIS_REV2_HTML to the approved reference HTML.');
  if (captures) for (const folder of ['equivalent-rev2','before','after']) await mkdir(path.join(captures,folder),{recursive:true});
  const browser = await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(arg=>arg!=='--single-process')});
  try {
    for (const width of (process.env.MIS_REV2_WIDTHS ? process.env.MIS_REV2_WIDTHS.split(',').map(Number) : viewports)) {
      await run(browser,width);
    }
  } finally {
    await browser.close();
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode=1; });
module.exports = {seed};
