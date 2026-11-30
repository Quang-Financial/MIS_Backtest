const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const { setup } = require('./v180-browser.cjs');

async function capture(page, label, device) {
  if (process.env.MIS_V181_SCREENSHOTS) {
    await page.screenshot({ path: path.join(process.env.MIS_V181_SCREENSHOTS, label + '-' + device + '.png') });
  }
}

async function run(browser, device, viewport) {
  const context = await browser.newContext({ viewport, hasTouch: device === 'mobile', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    if (process.env.MIS_V180_REFERENCE_URL) {
      await page.goto(process.env.MIS_V180_REFERENCE_URL + '/index.html#backtest');
      const optimizer = page.frameLocator('iframe[title="Optimizer"]');
      await optimizer.locator('#run').waitFor();
      await capture(page, 'release-v180-optimizer', device);
      await page.getByRole('button', { name: 'Auto Backtest', exact: true }).click();
      await page.frameLocator('iframe[title="Auto Backtest"]').locator('#run').waitFor();
      await capture(page, 'release-v180-auto', device);
    }

    await setup(context);
    await page.goto('http://127.0.0.1:8765/index.html#research');
    const nav = page.locator('#workspace-tools');
    const single = page.frameLocator('iframe[title="Single Test"]');
    const auto = page.frameLocator('iframe[title="Auto Research"]');
    await single.getByRole('button', { name: 'Chạy một cấu hình' }).waitFor();
    await single.locator('#threshold').fill('0');
    await single.locator('#threshold').press('Tab');
    await single.locator('#from').fill('2022-06-01');
    await single.locator('#to').fill('2024-03-01');
    await single.locator('#run').click();
    await single.getByText('Hoàn tất 1 lần test.', { exact: true }).waitFor();
    await single.getByRole('img', { name: /Đường vốn/ }).waitFor();
    assert.match(await single.locator('#results').textContent(), /ROI.*MDD.*CAGR.*MAE/);
    await page.evaluate(() => scrollTo(0, 0));
    await capture(page, 'v181-single-test', device);
    await single.getByRole('img', { name: /Đường vốn/ }).scrollIntoViewIfNeeded();
    await capture(page, 'v181-single-results', device);
    await single.locator('#threshold').fill('1');
    await single.locator('#threshold').press('Tab');
    assert.equal(await single.locator('#results').textContent(), '');
    await single.locator('#threshold').fill('0');
    await single.locator('#threshold').press('Tab');

    await nav.getByRole('button', { name: 'Auto Research' }).click();
    assert.equal(await page.locator('iframe:visible').count(), 1);
    await auto.getByText('Không gian tìm kiếm', { exact: true }).waitFor();
    await auto.locator('#research').selectOption('full');
    await auto.locator('#count').selectOption('100');
    await auto.locator('#from').fill('2022-06-01');
    await auto.locator('#to').fill('2024-03-01');
    await auto.locator('#mdd').fill('100');
    await auto.locator('#mae').fill('100');
    await auto.locator('summary').filter({ hasText: 'Nguồn cấu hình và dữ liệu' }).click();
    await auto.locator('#split').fill('2022-10-01');
    await auto.locator('#run').click();
    await auto.getByText('Hoàn tất · đã lưu trên thiết bị', { exact: true }).waitFor();
    const output = await auto.locator('body').evaluate(() => ({
      done: report.done,
      candidates: window.parent.MISStrategy.ranked(report).map(row => ({ rules: row.rules, flex: row.flex })),
    }));
    assert.ok(output.done > 1);
    assert.ok(output.candidates.length > 0 && output.candidates.length <= 20);
    assert.equal(await auto.locator('#results tbody tr').count(), output.candidates.length);
    await page.evaluate(() => scrollTo(0, 0));
    await capture(page, 'v181-auto-research', device);
    await auto.getByText('Top 20 qua bộ lọc rủi ro', { exact: true }).scrollIntoViewIfNeeded();
    await capture(page, 'v181-auto-results', device);
    const metrics = await auto.locator('body').evaluate(() => {
      const first = window.parent.MISStrategy.ranked(report)[0];
      return { inSample: report.audit.periods.inSample, full: report.audit.periods.full,
        roi: first.roi, firstInSample: report.results.find(row => row.status === 'pass').roi };
    });
    assert.deepEqual(metrics.inSample, ['2022-06-01', '2022-09-30']);
    assert.deepEqual(metrics.full, ['2022-06-01', '2024-03-01']);
    assert.equal(metrics.roi, metrics.firstInSample);
    await page.locator('#workspace-nav a[href="#overview"]').click();
    const candidate = page.locator('#overview-rows button').first();
    await candidate.click();
    assert.equal(await candidate.getAttribute('aria-pressed'), 'true');
    const selectedId = await page.evaluate(() => localStorage.getItem('mis-v181-observation:BTC'));
    await page.locator('#overview-refresh').click();
    await page.locator('#overview-refresh-status[data-state="success"]').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('mis-v181-observation:BTC')), selectedId);
    assert.match(await page.locator('#overview-candidate-note').textContent(), /^\d+\/\d+ ứng viên hợp lệ đang hiển thị/);
    assert.equal(await page.locator('#overview-research-link').isHidden(), true);
    assert.equal(await page.locator('#overview-rules table').count(), 2);
    assert.equal(await page.locator('#overview-weights li').count() > 0, true);
    assert.equal(await page.locator('.overview-action #overview-refresh').count(), 0);
    assert.equal(await page.locator('.overview-observation #overview-refresh').count(), 1);
    const summary = page.locator('#overview-config-summary');
    await page.waitForFunction(() => document.querySelector('#overview-config-summary').textContent.includes('Run'));
    const observed = await summary.textContent();
    await summary.scrollIntoViewIfNeeded();
    await capture(page, 'v181-overview-in-sample', device);
    console.log(device + ' Overview candidate metrics: ' + observed.split(' | ').at(-1));
    assert.match(observed, /Trong mẫu · 2022-06-01–2022-09-30 · Backtest 2022-06-01–2024-03-01/);
    const roi = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(metrics.roi);
    assert.equal(await page.locator('#overview-kpis dd').first().textContent(), roi + '%');
    await page.locator('#workspace-nav a[href="#research"]').click();

    const prior = await page.evaluate(() => MISStrategy.read('BTC'));
    await auto.locator('#results button').first().click();
    await auto.getByRole('button', { name: 'Mở trong Single Test' }).last().click();
    await single.getByText(/Đã mở cấu hình ứng viên/).waitFor();
    await single.locator('#run').click();
    await single.getByText('Hoàn tất 1 lần test.', { exact: true }).waitFor();
    const replay = await single.locator('body').evaluate(() => last);
    assert.deepEqual(replay.flex, output.candidates[0].flex);
    assert.deepEqual(replay.rules, output.candidates[0].rules);
    assert.deepEqual([replay.from, replay.to], metrics.full);
    assert.deepEqual(await page.evaluate(() => MISStrategy.read('BTC')), prior);
    const oldRunId = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(key => key.startsWith('mis-strategy-v181:run:BTC:'));
      const original = JSON.parse(localStorage.getItem(key));
      const older = original.rows.map(row => {
        const { inSample, ...legacy } = row;
        return { ...legacy, id: 'legacy:' + row.rank, runId: 'legacy' };
      });
      localStorage.setItem(key + ':legacy', JSON.stringify({ recordedAt: 0, rows: older }));
      return older[0].id;
    });
    await page.locator('#workspace-nav a[href="#overview"]').click();
    await page.reload();
    await page.evaluate(id => localStorage.setItem('mis-v181-observation:BTC', id), oldRunId);
    await page.locator('#overview-refresh').click();
    await page.getByRole('button', { name: 'Cấu hình đã lưu' }).waitFor();
    assert.equal(await page.getByRole('button', { name: /đã lưu/ }).getAttribute('aria-pressed'), 'true');
    await page.getByText(/Trong mẫu · Chưa lưu ngày trong mẫu · Backtest/).waitFor();
    assert.equal(await page.locator('#overview-archived button').count(), 1);
    assert.doesNotMatch(await page.locator('#overview-selected-title').textContent(), /Top/);
    // A V10 report may have no persisted ranking rows after its outside-sample filter.
    await page.evaluate(id => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('mis-strategy-v181:run:BTC:')) localStorage.removeItem(key);
      }
      localStorage.setItem('mis-v181-observation:BTC', id);
    }, selectedId);
    await page.reload();
    await page.locator('#overview-rows [aria-pressed="true"]').waitFor();
    assert.equal(await page.locator('#overview-rows tr').count(), Math.min(15, output.candidates.length));
    assert.equal(await page.locator('#overview-pin').textContent(), 'Lưu dữ liệu cho Auto Backtest');
    assert.equal(await page.evaluate(() => Object.keys(localStorage)
      .filter(key => key.startsWith('mis-strategy-v181:run:BTC:')).length), 0);
    assert.ok(output.candidates.length > 15);
    const outsideId = await page.evaluate(async () => {
      const { latest } = await MISStrategy.readResearchReports('BTC');
      const row = MISStrategy.observationRows(latest)[15];
      localStorage.setItem('mis-v181-observation:BTC', row.id);
      return row.id;
    });
    await page.locator('#overview-refresh').click();
    await page.locator('#overview-archived [aria-pressed="true"]').waitFor();
    assert.equal(await page.locator('#overview-rows tr').count(), 15);
    assert.equal(await page.evaluate(() => localStorage.getItem('mis-v181-observation:BTC')), outsideId);
    assert.deepEqual(errors, []);
    console.log(device + ': Single Test, ' + output.done + ' Auto trials, ' +
      output.candidates.length + ' eligible candidates and exact handoff PASS');
  } finally {
    await context.close();
  }
}

(async () => {
  const local = process.env.MIS_V180_SYSTEM_CHROME === '1';
  for (const [device, engine, viewport] of [
    ['desktop', chromium, { width: 1440, height: 1000 }],
    ['mobile', webkit, { width: 414, height: 896 }],
  ]) {
    const browser = await engine.launch(local && engine === chromium ? { channel: 'chrome' } : {});
    try { await run(browser, device, viewport); } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
