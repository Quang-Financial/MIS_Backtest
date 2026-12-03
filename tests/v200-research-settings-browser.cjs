'use strict';

const assert = require('node:assert/strict');
const { join } = require('node:path');
const { chromium, devices } = require('playwright');
const binary = require('@sparticuz/chromium');

const origin = 'http://127.0.0.1:8772';
async function verify(browser, device, options) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/#research');
    const single = page.frameLocator('iframe[title="Single Test"]');
    await single.locator('#addIndicator').waitFor();
    const current = () => page.evaluate(() => MISStrategy.draftV2('BTC').flex);
    const capture = async (locator, label) => {
      if (process.env.MIS_SETTINGS_EVIDENCE) {
        await locator.screenshot({ path: join(process.env.MIS_SETTINGS_EVIDENCE, 'after-' + label + device + '.png') });
      }
    };
    await page.evaluate(() => {
      const draft = MISStrategy.draftV2('BTC');
      delete draft.flex.dynamic.find(row => row.id === 'weekly').name;
      MISStrategy.saveV2('BTC', draft);
    });
    await page.reload();
    await single.locator('#params').getByText('RSI 14 · 1W', { exact: true }).waitFor();
    const indicatorText = await single.locator('#params').textContent();
    assert.doesNotMatch(indicatorText, /undefined/);
    assert.match(indicatorText, /Nội suy theo mốc.*điểm/);
    assert.match(indicatorText, /Fear & Greed · 1W.*≤/);
    const settings = single.locator('.mis-research-settings');
    assert.equal(await settings.locator('details[open]').count(), 0);

    async function outside(dialog) {
      const bounds = await dialog.boundingBox();
      assert.ok(bounds && bounds.x > 0);
      const x = bounds.x - 4;
      const y = bounds.y + Math.min(24, bounds.height / 2);
      const viewportBefore = await page.evaluate(() => scrollY);
      if (device === 'mobile') await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => scrollY), viewportBefore);
    }

    const before = await current();
    const originalLegacy = before.dynamic.find(row => row.id === 'weekly');
    const legacyEdit = single.locator('.settings-row').filter({ hasText: 'RSI 14 · 1W' })
      .getByRole('button', { name: 'Sửa chỉ báo' });
    await legacyEdit.click();
    const indicator = single.locator('#indDialog');
    await indicator.locator('#ind_note').fill('Bản nháp chưa áp dụng');
    await outside(indicator);
    assert.deepEqual(await current(), before);
    assert.equal(await legacyEdit.evaluate(node => node === node.ownerDocument.activeElement), true);
    await legacyEdit.click();
    assert.equal(await indicator.locator('#ind_note').inputValue(), originalLegacy.note ?? '');
    await indicator.locator('#ind_note').fill('Bản nháp hủy bằng nút đóng');
    await indicator.getByRole('button', { name: 'Đóng cài đặt chỉ báo' }).click();
    assert.deepEqual(await current(), before);
    await legacyEdit.click();
    await indicator.locator('#ind_note').fill('Ghi chú kiểm thử');
    await indicator.getByRole('button', { name: 'Áp dụng' }).click();
    await indicator.waitFor({ state: 'hidden' });
    const editedLegacy = (await current()).dynamic.find(row => row.id === 'weekly');
    assert.deepEqual(editedLegacy, { ...originalLegacy, note: 'Ghi chú kiểm thử' });

    await single.locator('#addIndicator').click();
    await indicator.locator('#ind_type').selectOption('MFI');
    await indicator.locator('#ind_weight').fill('25');
    await indicator.locator('#ind_limit').fill('150');
    await indicator.getByRole('button', { name: 'Áp dụng' }).click();
    assert.equal(await indicator.isVisible(), true);
    assert.match(await indicator.locator('#indError').textContent(), /ngưỡng/);
    assert.equal((await current()).dynamic.some(row => row.type === 'MFI'), false);
    await indicator.locator('#ind_limit').fill('20');
    await capture(indicator, 'popup-');
    await indicator.getByRole('button', { name: 'Áp dụng' }).click();
    const mfi = (await current()).dynamic.find(row => row.type === 'MFI');
    assert.equal(mfi.tf, '1W');
    assert.equal(mfi.limit, 20);
    assert.match(await single.locator('#params').textContent(), /MFI 14 · 1W.*≤ 20/);
    const mfiRow = single.locator('.settings-row').filter({ hasText: 'MFI 14 · 1W' });
    await mfiRow.getByRole('checkbox').uncheck();
    assert.equal(await mfiRow.locator('.settings-weight').textContent(), '0%');
    assert.equal((await current()).dynamic.find(row => row.id === mfi.id).weight, 25);

    const filterCount = (await current()).hardFilters.length;
    const filter = single.locator('#v200-filter-editor');
    await single.locator('#addHardFilter').click();
    await filter.locator('#v200-filter-limit').fill('150');
    await filter.getByRole('button', { name: 'Áp dụng' }).click();
    assert.equal(await filter.isVisible(), true);
    assert.match(await filter.locator('#v200-filter-error').textContent(), /0 đến 100/);
    await outside(filter);
    assert.equal((await current()).hardFilters.length, filterCount);
    await single.locator('#addHardFilter').click();
    await filter.getByRole('button', { name: 'Hủy' }).click();
    assert.equal((await current()).hardFilters.length, filterCount);
    await single.locator('#addHardFilter').click();
    await filter.locator('#v200-filter-limit').fill('45');
    await capture(filter, 'filter-popup-');
    await filter.getByRole('button', { name: 'Áp dụng' }).click();
    assert.equal((await current()).hardFilters.at(-1).limit, 45);
    assert.equal((await current()).dynamic.find(row => row.id === mfi.id).weight, 25);
    assert.doesNotMatch(await single.locator('#v200-filters').textContent(), /undefined|trọng số/i);
    await capture(settings, '');
    assert.equal(await settings.evaluate(node => node.ownerDocument.documentElement.scrollWidth
      <= node.ownerDocument.documentElement.clientWidth), true);

    await page.locator('#workspace-tools').getByRole('button', { name: 'Auto Research' }).click();
    const auto = page.frameLocator('iframe[title="Auto Research"]');
    const editor = auto.frameLocator('iframe[title="Cấu hình chiến lược dùng chung"]');
    await editor.locator('#v200-filters').getByText(/45%/).waitFor();
    assert.match(await editor.locator('#params').textContent(), /MFI 14 · 1W/);
    assert.equal(await auto.locator('#v200-search-scope').getAttribute('open'), null);
    assert.equal(await auto.locator('#from').isVisible(), false);
    assert.equal(await editor.locator('#rulesOpen').isVisible(), false);
    const sharedRow = editor.locator('.settings-row').filter({ hasText: 'MFI 14 · 1W' });
    await sharedRow.getByRole('checkbox').check();
    assert.equal((await current()).dynamic.find(row => row.id === mfi.id).enabled, true);
    await sharedRow.getByRole('button', { name: 'Sửa chỉ báo' }).click();
    await editor.locator('#ind_weight').fill('80');
    const outsideEmbedded = page.locator('#workspace-nav a[href="#research"]');
    if (device === 'mobile') await outsideEmbedded.tap();
    else await outsideEmbedded.click();
    await editor.locator('#indDialog').waitFor({ state: 'hidden' });
    assert.equal((await current()).dynamic.find(row => row.id === mfi.id).weight, 25);
    await page.locator('#workspace-tools').getByRole('button', { name: 'Single Test' }).click();
    assert.equal(await mfiRow.getByRole('checkbox').isChecked(), true);
    assert.equal(await page.evaluate(async () => (await MISV200Journal.read('BTC')).runs.length), 0);
    assert.deepEqual(errors, []);
    console.log('PASS ' + device + ' | legacy, typed MFI, weights, isolated Hard Filter, cancel/outside, shared draft');
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: await binary.executablePath(),
    args: binary.args.filter(arg => arg !== '--single-process') });
  try {
    await verify(browser, 'desktop', { viewport: { width:1536,height:960 } });
    await verify(browser, 'mobile', devices['iPhone 13']);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
