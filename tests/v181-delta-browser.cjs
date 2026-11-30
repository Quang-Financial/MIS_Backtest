const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright');
const { setup, chartReady } = require('./v180-browser.cjs');

async function verify(browser, options, device) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
  try {
    await setup(context);
    const page = await context.newPage();
    page.on('dialog', dialog => dialog.accept());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:8765/index.html');
    await chartReady(page, 'BTC');
    const asset = page.locator('#workspace-asset');
    await page.locator('#workspace-nav a[href="#research"]').click();
    await page.locator('#workspace-tools').getByRole('button', { name: 'Auto Research' }).click();
    const auto = page.frameLocator('iframe[title="Auto Research"]');
    const body = auto.locator('body');
    await auto.locator('#run').waitFor();
    const restore = auto.getByRole('button', { name: 'Khôi phục báo cáo gần nhất' });
    await auto.locator('#research').selectOption('full');
    await auto.locator('#count').selectOption('100');
    await auto.locator('#from').fill('2022-06-01');
    await auto.locator('#to').fill('2024-03-01');
    await auto.locator('#mdd').fill('100');
    await auto.locator('#mae').fill('100');
    await auto.locator('summary').filter({ hasText: 'Nguồn cấu hình và dữ liệu' }).click();
    await auto.locator('#split').fill('2022-10-01');
    await body.evaluate(() => {
      const load = fullDaily;
      fullDaily = (...args) => new Promise(resolve => {
        window.continueMarket = () => resolve(load(...args));
      });
    });
    await auto.locator('#run').click();
    await auto.locator('#split').fill('2022-11-01');
    await body.evaluate(() => window.continueMarket());
    await auto.getByText('Hoàn tất · đã lưu trên thiết bị', { exact: true }).waitFor();

    const saved = await body.evaluate(() => ({ split: report.split, coin: report.coin, goal: report.goal,
      snapshotId: report.provenance.snapshotId, ranks: window.parent.MISStrategy.ranked(report).length }));
    assert.equal(saved.coin, 'BTC');
    assert.ok(saved.ranks > 0 && saved.ranks <= 20);
    const checks = [];
    const check = async (name, verify) => {
      try { await verify(); console.log(device + ' PASS ' + name); }
      catch (error) { checks.push(name + ': ' + error.message); console.error(device + ' FAIL ' + checks.at(-1)); }
    };
    await check('Auto uses the split captured on Run', () => assert.equal(saved.split, '2022-10-01'));
    await asset.selectOption('ETH');
    await check('changing asset clears Auto report for export and sync', async () => {
      assert.equal(await body.evaluate(() => report?.coin ?? null), null);
      assert.equal(await auto.locator('#results').textContent(), '');
      assert.equal(await auto.locator('[data-export]:enabled').count(), 0);
    });
    await asset.selectOption('BTC');
    await body.evaluate(() => {
      const store = autoStore;
      autoStore = async value => {
        const saved = await store(value);
        return new Promise(resolve => { window.continueRestore = () => resolve(saved); });
      };
    });
    await restore.click();
    await asset.selectOption('ETH');
    await body.evaluate(async () => {
      while (!window.continueRestore) await new Promise(resolve => setTimeout(resolve, 10));
      window.continueRestore();
    });
    await auto.locator('#run:enabled').waitFor();
    await check('delayed BTC restore cannot render or select BTC on ETH', async () => {
      assert.equal(await auto.locator('#coin').inputValue(), 'ETH');
      assert.equal(await auto.locator('#results').textContent(), '');
      assert.equal(await body.evaluate(() => report?.coin ?? null), null);
    });

    await page.locator('#workspace-tools').getByRole('button', { name: 'Single Test' }).click();
    await asset.selectOption('BTC');
    const single = page.frameLocator('iframe[title="Single Test"]');
    await single.locator('#run').waitFor();
    await single.locator('body').evaluate(() => {
      const strategy = window.parent.MISStrategy;
      const row = strategy.candidates('BTC')[0];
      window.MISSingleTest.open({ ...row, coin: 'BTC', snapshotId: 'different-snapshot' });
    });
    await single.locator('#run').click();
    await single.locator('#run:enabled').waitFor();
    await check('Single Test refuses a different snapshot during exact candidate replay', async () => {
      assert.match(await single.locator('#status').textContent(), /Snapshot hiện tại không khớp/);
      assert.equal(await single.locator('#results').textContent(), '');
    });
    await check('mobile strategy dialogs keep Save reachable', async () => {
      await single.locator('#addIndicator').click();
      await single.locator('#ind_type').selectOption('RSI');
      await single.locator('#ind_note').fill('MIS editor regression');
      await single.locator('#indSave').click({ timeout: 5000 });
      assert.equal(await single.locator('#indDialog').evaluate(dialog => dialog.open), false);
      await single.locator('#mode').selectOption('B');
      await single.locator('#rulesOpen').click();
      await single.locator('#buyRows [data-i="0"][data-f="pct"]').fill('25');
      await single.locator('#rulesSave').click({ timeout: 5000 });
      assert.equal(await single.locator('#rulesDialog').evaluate(dialog => dialog.open), false);
      assert.equal(await page.evaluate(() => MISStrategy.read('BTC').rules.B.buy[0].pct), 25);
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(checks, []);
  } finally {
    await context.close();
  }
}

(async () => {
  const executablePath = process.env.MIS_CHROMIUM_BIN;
  for (const [device, engine, options] of [
    ['desktop', chromium, { viewport: { width: 1440, height: 1000 } }],
    ['mobile', executablePath ? chromium : webkit, devices['iPhone 11 Pro Max']],
  ]) {
    const browser = await engine.launch(executablePath ? { executablePath } : {});
    try { await verify(browser, options, device); }
    finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
