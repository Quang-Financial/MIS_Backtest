const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const binary = require('@sparticuz/chromium');
const {setup} = require('./v180-browser.cjs');
const origin = process.env.MIS_TEST_ORIGIN || 'http://127.0.0.1:8765';

async function verify(browser, width) {
  const context = await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  try {
    await setup(context);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/#research');
    const single = page.frameLocator('iframe[title="Single Test"]');
    await single.locator('.mis-draft-source').filter({hasText:'Cấu hình tùy chỉnh'}).waitFor();
    await page.evaluate(() => {
      const draft = MISStrategy.draftV2('BTC');
      draft.flex.threshold = 0;
      draft.flex.hardFilters = [];
      draft.flex.dynamic = [{id:'rsi-fixture',type:'RSI',tf:'1D',p:7,q:14,s:9,window:1,
        op:'ge',limit:0,weight:73,enabled:true}];
      MISStrategy.saveV2('BTC', {...draft,mode:'B'});
      MISV200.notifyDraft({coin:'BTC'});
    });
    await single.locator('summary').filter({hasText:'Dữ liệu / Chi phí'}).click();
    await single.locator('#from').fill('2022-06-01');
    await single.locator('#to').fill('2024-03-01');
    await single.locator('#run').click();
    await single.locator('#status').filter({hasText:'Hoàn tất 1 lần test.'}).waitFor();
    await single.locator('#save').click();
    const copy = single.getByRole('button',{name:'Dùng cấu hình để nghiên cứu'});
    await copy.waitFor();
    await single.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const before = await page.evaluate(async () => ({
      journal:await MISV200Journal.read('BTC'), draft:MISStrategy.draftV2('BTC')
    }));
    const dismissed = page.waitForEvent('dialog').then(dialog => dialog.dismiss());
    await Promise.all([dismissed,copy.click()]);
    assert.deepEqual(await page.evaluate(() => MISStrategy.draftV2('BTC')), before.draft);
    const accepted = page.waitForEvent('dialog').then(dialog => dialog.accept());
    await Promise.all([accepted,copy.click()]);
    await single.locator('.mis-draft-source').filter({hasText:'Single Test · CES-B'}).waitFor();
    const after = await page.evaluate(async () => ({
      journal:await MISV200Journal.read('BTC'), draft:MISStrategy.draftV2('BTC')
    }));
    const {run,savedAt} = before.journal.runs[0];
    assert.deepEqual(after.journal, before.journal);
    assert.equal(after.draft.mode,'B');
    assert.equal(after.draft.provenance.savedAt,savedAt);
    assert.equal(after.draft.provenance.runId,run.provenance.runId);
    assert.equal(after.draft.provenance.candidateId,run.provenance.runId + ':is:0');
    assert.equal(after.draft.provenance.edited,false);
    assert.deepEqual(after.draft.flex,run.results[0].flex);
    assert.deepEqual(after.draft.rules.A,before.draft.rules.A);
    assert.deepEqual(after.draft.rules.B,run.results[0].rules);
    assert.equal(await single.locator('#save').isDisabled(),true);
    const threshold = single.locator('#threshold');
    await threshold.fill('2');
    await threshold.press('Tab');
    await single.locator('.mis-draft-source').filter({hasText:'Đã chỉnh sửa'}).waitFor();
    await page.reload();
    await single.locator('.mis-draft-source').filter({hasText:'Đã chỉnh sửa'}).waitFor();
    assert.equal(await threshold.inputValue(),'2');
    assert.equal(await single.locator('#mode').inputValue(),'B');
    await page.evaluate(async () => {
      const {runs} = await MISV200Journal.read('BTC');
      const {run} = runs[0];
      const snapshot = await MISV200Journal.snapshot(run.provenance.snapshotId);
      await MISV200Journal.save(run,snapshot);
      await MISV200Journal.save({...run,v200:'auto',results:[],
        provenance:{...run.provenance,runId:'empty-auto'}},snapshot);
      await MISV200Journal.select('BTC',null,run.provenance.runId);
      let guarded = false;
      try { await MISV200Journal.remove('BTC',run.provenance.runId); }
      catch (error) { guarded = error.message.includes('đang dùng'); }
      if (!guarded) throw Error('Active run was not protected');
    });
    const journal = single.locator('#workspace-v200-journal');
    assert.equal(await journal.getAttribute('open'),null);
    await journal.locator(':scope > summary').click();
    const filter = journal.locator('#workspace-v200-filter');
    await filter.selectOption('auto');
    const autoCard = journal.locator('#workspace-v200-runs summary').filter({hasText:'Auto Backtest'});
    await autoCard.click();
    await journal.getByText('Chưa có ứng viên đủ điều kiện theo tiêu chí hiển thị.').waitFor();
    assert.equal(await journal.getByRole('button',{name:'Chọn cho Tổng quan'}).count(),0);
    await filter.selectOption('single');
    await journal.locator('#workspace-v200-runs summary').filter({hasText:'Single Test'}).click();
    assert.equal(await journal.getByRole('button',{name:'Xóa lượt'}).isDisabled(),true);
    assert.equal(await page.evaluate(async () => (await MISV200Journal.read('BTC')).runs.length),2);

    const currentDraft = await page.evaluate(() => MISStrategy.draftV2('BTC'));
    await single.locator('#addIndicator').click();
    const editor = page.locator('#indDialog[open]');
    const type = editor.locator('#ind_type');
    for (const [kind, fields] of [
      ['RSI',['p','tf','limit']],['MFI',['p','tf','limit']],['Fear',['limit']],
      ['ADX',['p','tf','limit']],['EMA',['p','q','window']],['SMA',['p','q','window']],
      ['RSI/SMA',['p','q','window']],['MACD',['p','q','s','window']],['BB',['p','q','band','window']],
    ]) {
      await type.selectOption(kind);
      for (const field of fields) assert.equal(await editor.locator('#ind_'+field).isVisible(),true,kind+' '+field);
      if (kind === 'Fear') assert.equal(await editor.locator('#ind_tf').isVisible(),false);
    }
    await editor.getByRole('button',{name:'Hủy'}).click();
    assert.deepEqual(await page.evaluate(() => MISStrategy.draftV2('BTC')),currentDraft);
    await page.evaluate(() => {
      const draft = MISStrategy.draftV2('BTC');
      const legacy = CESDynamic.legacy(MISStrategy.read('BTC').flex).find(row=>row.id==='weekly');
      draft.flex.dynamic = [{...legacy,enabled:true,hard:false}];
      MISStrategy.saveV2('BTC',draft);
      MISV200.notifyDraft({coin:'BTC'});
    });
    await single.locator('[data-edit="0"]').click();
    await editor.locator('#ind_legacy_help').filter({hasText:'Nội suy'}).waitFor();
    assert.equal(await editor.locator('#ind_type').isVisible(),false);
    await editor.getByRole('button',{name:'Hủy'}).click();
    assert.deepEqual(errors, []);
    console.log('A01 confirmed/cancel, immutable journal, draft provenance and reload:',width);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath:process.env.MIS_CHROMIUM_PATH || await binary.executablePath(),
    args:binary.args.filter(arg => arg !== '--single-process')
  });
  try {
    for (const width of [1536,390]) await verify(browser,width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
