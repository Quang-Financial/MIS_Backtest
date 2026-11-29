const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const { chromium, webkit } = require('playwright');

const origin = 'http://127.0.0.1:8765';
const assets = ['BTC', 'ETH', 'BNB', 'SOL', 'LINK', 'AVAX', 'SUI', 'OKB'];
const fixture = name => JSON.parse(gunzipSync(readFileSync(path.join(__dirname, 'fixtures', name))));
const market = Object.fromEntries(assets.map(coin => [
  coin, coin === 'BTC'
    ? fixture('btcusd-bitstamp.json.gz').bars.filter(bar => bar.t >= Date.UTC(2018, 0, 11))
    : fixture(coin.toLowerCase() + '-okx-2026-11-24.json.gz').bars
]));
const fear = fixture('fear-alternative-me.json.gz');
const clock = Date.UTC(2026, 10, 25, 12);
const settingsKey = 'mis.overview.indicatorSettings.v1';

async function setup(context) {
  await context.addInitScript(fixed => { Date.now = () => fixed; }, clock);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.hostname === 'api.alternative.me') return route.fulfill({ json: fear });
    const coin = url.searchParams.get('instId')?.split('-')[0];
    const bars = market[coin];
    if (url.hostname !== 'www.okx.com' || !bars) return route.abort();
    if (url.pathname.endsWith('/ticker')) {
      return route.fulfill({ json: { code: '0', data: [{ last: bars.at(-1).c, ts: clock - 1000 }] } });
    }
    if (!url.pathname.endsWith('/history-candles')) return route.abort();
    const after = Number(url.searchParams.get('after')) || Infinity;
    const data = bars.filter(bar => bar.t < after).slice(-100).reverse().map(bar => [
      bar.t, bar.o, bar.h, bar.l, bar.c, 100 + (bar.t / 86400000) % 71, 0, 0, 1
    ].map(String));
    // Repo OHLC fixtures omit volume. Supply deterministic test volume in the OKX slot.
    return route.fulfill({ json: { code: '0', data } });
  });
}

async function chartReady(page, asset) {
  await page.waitForFunction(coin =>
    document.querySelector('#workspace-title').textContent.endsWith(coin) &&
    !document.querySelector('#overview-refresh').disabled &&
    document.querySelector('#overview-chart-empty').hidden, asset);
  if (asset === 'SUI') {
    assert.ok(await page.locator('#overview-pin').isDisabled(), 'SUI fixture has less than 200 closed weeks');
    assert.match(await page.locator('#overview-decision').textContent(), /^RISK ALERT/);
  } else {
    assert.ok(await page.locator('#overview-pin').isEnabled());
    assert.match(await page.locator('#overview-score').textContent(), /\d\s*\/\s*100/);
  }
}

async function readCanvas(page, id = '#overview-chart') {
  return page.locator(id).evaluate(canvas => canvas.toDataURL());
}

async function fearColorsPresent(page) {
  const palette = ['b22128', 'c05515', 'a37c00', '4c9a42', '17633a'].map(color => parseInt(color, 16));
  return page.locator('#overview-chart').evaluate((canvas, colors) => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const missing = new Set(colors);
    for (let index = 0; index < pixels.length && missing.size; index += 4) {
      if (pixels[index + 3] === 255) {
        missing.delete(pixels[index] * 65536 + pixels[index + 1] * 256 + pixels[index + 2]);
      }
    }
    return colors.length - missing.size;
  }, palette);
}

async function visible(page, id, expected) {
  await page.locator(id).waitFor({ state: expected ? 'visible' : 'hidden' });
}

async function exercise(page, device, mobile) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/index.html');
  await chartReady(page, 'BTC');

  const action = await page.locator('.overview-action').boundingBox();
  const ces = await page.locator('.overview-signal').boundingBox();
  const refresh = await page.locator('#overview-refresh').boundingBox();
  assert.ok(refresh.x >= action.x && refresh.x + refresh.width <= action.x + action.width);
  if (mobile) {
    assert.ok(ces.y >= action.y + action.height);
    assert.ok(Math.abs(ces.x - action.x) < 1);
  } else {
    assert.ok(Math.abs(ces.y - action.y) < 1);
    assert.ok(ces.x >= action.x + action.width);
  }
  const noHorizontalOverflow = () => page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth);
  assert.ok(await noHorizontalOverflow());
  await visible(page, '#overview-mfi-panel', true);
  await visible(page, '#overview-rsi-panel', true);
  await visible(page, '#overview-fear-status', false);
  const mfi = await page.locator('#overview-mfi-panel').boundingBox();
  const rsi = await page.locator('#overview-rsi-panel').boundingBox();
  const price = await page.locator('#overview-chart').boundingBox();
  assert.ok(mfi.y >= price.y + price.height && rsi.y >= mfi.y + mfi.height);
  assert.ok(Math.abs(mfi.width - rsi.width) < 1);
  for (const indicator of ['#overview-mfi-chart', '#overview-rsi-chart']) {
    const panel = await page.locator(indicator).boundingBox();
    assert.ok(Math.abs(panel.x - price.x) < 1 && Math.abs(panel.width - price.width) < 1);
  }

  const frame = page.locator('#overview-chart-frame');
  const chartByFrame = new Set();
  const expectedEnds = { D: '2026-11-24', W: '2026-11-22', M: '2026-10-31' };
  for (const value of ['D', 'W', 'M']) {
    await frame.selectOption(value);
    await page.waitForFunction(() => document.querySelector('#overview-chart-range').textContent.includes('UTC'));
    assert.ok((await page.locator('#overview-chart-range').textContent()).includes(expectedEnds[value]),
      value + ' must exclude its unfinished candle');
    chartByFrame.add(await readCanvas(page));
    await visible(page, '#overview-mfi-panel', true);
    await visible(page, '#overview-rsi-panel', true);
  }
  assert.equal(chartByFrame.size, 3, 'D/W/M should render distinct price canvases');
  await frame.selectOption('D');

  const stableStorage = await page.evaluate(() => {
    localStorage.setItem('mis-v180-browser-storage-fixture', '{"records":[1,2]}');
    return Object.fromEntries(Object.entries(localStorage));
  });
  const identity = await page.locator('#overview-identity').getAttribute('title');
  const options = page.locator('#overview-indicator-settings');
  const form = page.locator('#overview-indicator-form');
  const field = key => form.locator('[name="' + key + '"]');
  const submit = form.locator('button[type=submit]');
  await options.click();
  assert.ok(await noHorizontalOverflow());
  const priceBefore = await readCanvas(page);
  const mfiBefore = await readCanvas(page, '#overview-mfi-chart');
  const rsiBefore = await readCanvas(page, '#overview-rsi-chart');
  await field('mfiLow').fill('95');
  await submit.click();
  assert.match(await page.locator('#overview-indicator-message').textContent(), /0.100/);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), settingsKey), null);
  await field('mfiLow').fill('15');
  await field('mfiPeriod').fill('9');
  await field('rsiHigh').fill('75');
  await field('rsiPeriod').fill('11');
  await field('fear').check();
  await submit.click();
  await visible(page, '#overview-fear-status', true);
  assert.notEqual(await readCanvas(page), priceBefore, 'Fear overlay should change the price canvas');
  assert.equal(await fearColorsPresent(page), 5, 'Fixture spans all five Fear bands');
  assert.notEqual(await readCanvas(page, '#overview-mfi-chart'), mfiBefore);
  assert.notEqual(await readCanvas(page, '#overview-rsi-chart'), rsiBefore);
  assert.equal(await page.locator('#overview-fear-status').evaluate(node =>
    node.closest('section').getAttribute('aria-labelledby')), 'chart-title');
  assert.equal(await page.locator('#overview-identity').getAttribute('title'), identity);
  assert.deepEqual(await page.evaluate(key =>
    Object.fromEntries(Object.entries(localStorage).filter(([entry]) => entry !== key)), settingsKey), stableStorage);

  await field('ema').uncheck();
  await field('fear').uncheck();
  await field('mfi').uncheck();
  await field('rsi').uncheck();
  await submit.click();
  await visible(page, '#overview-fear-status', false);
  await visible(page, '#overview-mfi-panel', false);
  await visible(page, '#overview-rsi-panel', false);
  assert.notEqual(await readCanvas(page), priceBefore, 'EMA toggle should change the price canvas independently');
  await field('ema').check();
  await submit.click();
  assert.equal(await readCanvas(page), priceBefore, 'Disabling Fear should remove its axis and every trace');
  assert.equal(await fearColorsPresent(page), 0);

  await page.reload();
  await chartReady(page, 'BTC');
  await visible(page, '#overview-mfi-panel', false);
  await options.click();
  assert.equal(await field('mfiPeriod').inputValue(), '9');
  assert.equal(await field('rsiPeriod').inputValue(), '11');
  await page.locator('#overview-indicator-reset').click();
  assert.equal(await field('mfiPeriod').inputValue(), '14');
  assert.equal(await field('mfiLow').inputValue(), '20');
  assert.equal(await field('rsiHigh').inputValue(), '70');
  await field('fear').check();
  await submit.click();
  await options.click();
  await visible(page, '#overview-mfi-panel', true);
  await visible(page, '#overview-rsi-panel', true);
  await visible(page, '#overview-fear-status', true);

  if (process.env.MIS_V180_SCREENSHOTS) {
    await page.screenshot({ path: process.env.MIS_V180_SCREENSHOTS + '-' + device + '.png',
      fullPage: true, scale: 'css' });
  }
  const assetSelector = page.locator('#workspace-asset');
  assert.deepEqual(await assetSelector.locator('option').allTextContents(), assets);
  const chartByAsset = new Set();
  for (const coin of mobile ? ['ETH'] : assets) {
    await assetSelector.selectOption(coin);
    await chartReady(page, coin);
    chartByAsset.add(await readCanvas(page));
    if (coin !== 'BTC') assert.match(await page.locator('#overview-fear-status').textContent(), /BTC/);
  }
  assert.equal(chartByAsset.size, mobile ? 1 : assets.length);
  assert.deepEqual(errors, [], device + ' uncaught page errors');
  console.log(device + ': layout, chart D/W/M, asset changes, indicator settings, and storage isolation passed.');
}

async function main() {
  const local = process.env.MIS_V180_SYSTEM_CHROME === '1';
  const modes = [
    ['desktop', chromium, { viewport: { width: 1440, height: 1000 } }, local ? 'chrome' : undefined],
    ['mobile', webkit, {
      viewport: { width: 414, height: 896 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2
    }]
  ];
  for (const [device, engine, contextOptions, channel] of modes) {
    const browser = await engine.launch({ channel });
    try {
      const context = await browser.newContext({ ...contextOptions, serviceWorkers: 'block' });
      await setup(context);
      const page = await context.newPage();
      try {
        await exercise(page, device, device === 'mobile');
      } catch (error) {
        console.error(device, await page.locator('#workspace-title, #overview-status, #overview-chart-range').allTextContents());
        throw error;
      }
    } finally {
      await browser.close();
    }
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
