const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const { chromium, webkit } = require('playwright');
const { aggregate, alignFear } = require('../mis_overview_chart_data');
const { calculateMFI, calculateRSI } = require('../mis_indicators');

const origin = process.env.MIS_TEST_ORIGIN || 'http://127.0.0.1:8765';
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
const dayMs = 86400000;
const fixtureVolume = time => 100 + (time / dayMs) % 71;
const date = time => new Date(time).toISOString().slice(0, 10);
const valueFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const legacyBTC = JSON.parse(readFileSync(path.join(__dirname, '..', 'btc_bitstamp_preokx.json'))).bars
  .filter(([time]) => time < market.BTC[0].t).map(([t, o, h, l, c]) => ({ t, o, h, l, c }));
const btcDays = legacyBTC.concat(market.BTC.map(bar => ({ ...bar, source: 'OKX BTC/USDT' })));
const btcVolumes = new Map(market.BTC.map(bar => [bar.t, fixtureVolume(bar.t)]));
const fearObservations = new Map(fear.data.map(row => [date(Number(row.timestamp) * 1000), Number(row.value)]));

async function setup(context, { runningClock = false } = {}) {
  await context.addInitScript(({ timestamp, running }) => {
    window.misFixtureClock = timestamp;
    const started = performance.now();
    Date.now = () => window.misFixtureClock + (running ? Math.floor(performance.now() - started) : 0);
  }, { timestamp: clock, running: runningClock });
  if (!runningClock) await context.routeWebSocket(/wss:\/\/[^/]+\/ws\/v5\/business/, () => {});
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
      bar.t, bar.o, bar.h, bar.l, bar.c, fixtureVolume(bar.t), 0, 0, 1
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
    assert.equal(await page.locator('#overview-identity').getAttribute('title'), null, 'SUI fixture has less than 200 closed weeks');
    assert.match(await page.locator('#overview-decision').textContent(), /^RISK ALERT/);
  } else {
    assert.match(await page.locator('#overview-identity').getAttribute('title'), /^[a-f0-9]{64} \/ [a-f0-9]{64}$/);
    assert.match(await page.locator('#overview-score').textContent(), /\d\s*\/\s*100/);
  }
}

async function seedPinnedResearch(page, coin) {
  return page.evaluate(async asset => {
    const assetBars = fullDaily(asset);
    const [a, b, fear] = await Promise.all([
      assetBars, asset === 'BTC' ? assetBars : fullDaily('BTC'), fearDaily(),
    ]);
    const snapshot = await researchSnapshot(asset, a, b, fear);
    await pinnedResearchSnapshot(asset, snapshot);
    return snapshot.snapshotId;
  }, coin);
}

async function verifyRefreshFeedback(page) {
  const note = page.locator('#overview-candidate-note');
  const refresh = page.locator('#overview-refresh');
  const feedback = page.locator('#overview-refresh-status');
  assert.match(await note.textContent(), /^Không có ứng viên hợp lệ.*Chưa có lượt/);
  assert.equal(await page.locator('#overview-research-link').getAttribute('href'), '#research');
  assert.match(await feedback.textContent(), /Đã tải dữ liệu thị trường lúc .* UTC/);

  await page.evaluate(() => localStorage.setItem('mis-strategy-v181:run:BTC:A:empty-fixture',
    JSON.stringify({ recordedAt: Date.now(), rows: [] })));
  const endpoint = 'https://www.okx.com/api/v5/market/history-candles?**';
  let finish;
  const reply = new Promise(resolve => { finish = resolve; });
  const fail = async route => {
    await reply;
    await route.fulfill({ status: 503, body: 'fixture outage' });
  };
  await page.route(endpoint, fail);
  try {
    await refresh.click();
    assert.equal(await feedback.getAttribute('data-state'), 'pending');
    assert.equal(await refresh.isDisabled(), true);
    await note.filter({ hasText: /^Không có ứng viên hợp lệ.*Có lượt đã lưu/ }).waitFor();
    finish();
    await page.locator('#overview-refresh-status[data-state="error"]').waitFor();
    assert.match(await feedback.textContent(), /dữ liệu thị trường.*503/);
    assert.match(await note.textContent(), /^Không có ứng viên hợp lệ/);
  } finally {
    finish();
    await page.unroute(endpoint, fail);
  }
  await refresh.click();
  await chartReady(page, 'BTC');
  assert.equal(await feedback.getAttribute('data-state'), 'success');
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

function expectedChart(frame) {
  const bars = aggregate(btcDays, btcVolumes, frame, clock);
  const candles = [];
  const closes = [];
  const indices = bars.map((bar, index) => {
    if (index && bars[index - 1].end !== bar.t) {
      candles.push(null);
      closes.push(null);
    }
    closes.push(bar.c);
    return candles.push({ high: bar.h, low: bar.l, close: bar.c, volume: bar.v }) - 1;
  });
  const mfi = calculateMFI(candles);
  const rsi = calculateRSI(closes);
  const fearValues = alignFear(bars, fearObservations);
  return bars.map((bar, index) => ({
    ...bar, mfi: mfi[indices[index]], rsi: rsi[indices[index]], fear: fearValues[index],
  })).slice(-180);
}

async function exerciseIndicatorUX(page, mobile) {
  const frame = page.locator('#overview-chart-frame');
  const prices = page.locator('#overview-chart');
  const mfi = page.locator('#overview-mfi-chart');
  const rsi = page.locator('#overview-rsi-chart');
  const point = page.locator('#overview-chart-point');
  const fearSummary = page.locator('#overview-fear-status');
  const mfiSummary = page.locator('#overview-mfi-status');
  const rsiSummary = page.locator('#overview-rsi-status');

  for (const period of ['D', 'W', 'M']) {
    await frame.selectOption(period);
    const latest = expectedChart(period).at(-1);
    assert.match(await fearSummary.textContent(), /^Fear & Greed:\s*\d/);
    assert.ok((await fearSummary.textContent()).includes(': ' + valueFormat.format(latest.fear)));
    assert.match(await mfiSummary.textContent(), /^MFI\s*\(14\)\s*\(20\s*\/\s*80\)\s*:\s*gần nhất/i);
    assert.match(await rsiSummary.textContent(), /^RSI\s*\(14\)\s*\(30\s*\/\s*70\)\s*:\s*gần nhất/i);
    assert.ok((await mfiSummary.textContent()).includes(valueFormat.format(latest.mfi)));
    assert.ok((await rsiSummary.textContent()).includes(valueFormat.format(latest.rsi)));
  }
  assert.ok((await mfiSummary.boundingBox()).y < (await mfi.boundingBox()).y);
  assert.ok((await rsiSummary.boundingBox()).y < (await rsi.boundingBox()).y);

  const notes = [
    ['#overview-fear-note', /quan sát|nguồn/i],
    ['#overview-mfi-note', /áp lực mua\/bán|áp lực mua và bán|áp lực mua hoặc bán/i],
  ];
  for (const [selector, expected] of notes) {
    const details = page.locator(selector);
    const toggle = details.locator('summary');
    assert.match(await toggle.textContent(), /\*/);
    assert.equal(await details.evaluate(node => node.open), false);
    await toggle[mobile ? 'tap' : 'click']();
    assert.equal(await details.evaluate(node => node.open), true);
    const explanation = await details.textContent();
    assert.match(explanation, expected);
    if (selector.includes('mfi')) {
      assert.match(explanation, /quá bán/i);
      assert.match(explanation, /quá mua/i);
      assert.match(explanation, /khối lượng|volume/i);
    }
    await toggle[mobile ? 'tap' : 'click']();
    assert.equal(await details.evaluate(node => node.open), false);
  }

  const month = expectedChart('M');
  const chartIds = ['#overview-chart', '#overview-mfi-chart', '#overview-rsi-chart'];
  async function clickBar(canvas, index) {
    const box = await canvas.boundingBox();
    const x = 36 + (box.width - 106) * (index + .5) / month.length;
    await canvas[mobile ? 'tap' : 'click']({ position: { x, y: box.height / 2 } });
    const bar = month[index];
    const output = await point.textContent();
    assert.ok(await point.isVisible());
    assert.ok(output.includes(date(bar.t)) && output.includes(date(bar.end - dayMs)), output);
    for (const [label, expected] of [['MFI', bar.mfi], ['RSI', bar.rsi], ['Fear & Greed', bar.fear]]) {
      assert.ok(output.includes(label + ': ' + valueFormat.format(expected)), output);
    }
    assert.ok(output.includes('Đóng') && output.includes(valueFormat.format(bar.c)), output);
  }
  assert.ok(await point.isHidden(), 'A new frame should clear point selection');
  const unselected = await Promise.all(chartIds.map(id => readCanvas(page, id)));
  await clickBar(prices, month.length - 6);
  const selected = await Promise.all(chartIds.map(id => readCanvas(page, id)));
  selected.forEach((canvas, index) => assert.notEqual(canvas, unselected[index], chartIds[index]));
  await clickBar(mfi, month.length - 5);
  await clickBar(rsi, month.length - 4);

  if (!mobile) {
    await rsi.press('End');
    assert.ok((await point.textContent()).includes(date(month.at(-1).t)));
    await rsi.press('ArrowLeft');
    assert.ok((await point.textContent()).includes(date(month.at(-2).t)));
    await rsi.press('Escape');
    assert.ok(await point.isHidden());
    await clickBar(prices, month.length - 4);
  }
}

async function exercise(page, device, mobile) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/index.html');
  await chartReady(page, 'BTC');
  await verifyRefreshFeedback(page);

  const action = await page.locator('.overview-action').boundingBox();
  const ces = await page.locator('.overview-signal').boundingBox();
  const observation = await page.locator('.overview-observation').boundingBox();
  const refresh = await page.locator('#overview-refresh').boundingBox();
  assert.ok(refresh.x >= observation.x && refresh.x + refresh.width <= observation.x + observation.width);
  if (mobile) {
    assert.ok(ces.y >= action.y + action.height);
    assert.ok(Math.abs(ces.x - action.x) < 1);
    assert.ok(observation.y >= ces.y + ces.height);
  } else {
    assert.ok(Math.abs(ces.y - action.y) < 1);
    assert.ok(ces.x >= action.x + action.width);
    assert.ok(observation.x >= ces.x + ces.width);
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

  await exerciseIndicatorUX(page, mobile);
  if (process.env.MIS_V180_SCREENSHOTS) {
    await page.screenshot({ path: process.env.MIS_V180_SCREENSHOTS + '-' + device + '.png',
      fullPage: true, scale: 'css' });
  }
  await frame.selectOption('D');
  assert.ok(await page.locator('#overview-chart-point').isHidden());
  const assetSelector = page.locator('#workspace-asset');
  assert.deepEqual(await assetSelector.locator('option').allTextContents(), assets);
  const chartByAsset = new Set();
  for (const coin of mobile ? ['ETH'] : assets) {
    await assetSelector.selectOption(coin);
    await chartReady(page, coin);
    chartByAsset.add(await readCanvas(page));
    if (coin !== 'BTC') assert.match(await page.locator('#overview-fear-note').textContent(), /BTC/);
  }
  assert.equal(chartByAsset.size, mobile ? 1 : assets.length);
  assert.deepEqual(errors, [], device + ' uncaught page errors');
  console.log(device + ': layout, chart D/W/M, synchronized point selection, indicator summaries, assets, settings, and storage isolation passed.');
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

if (require.main === module) main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

module.exports = { setup, chartReady, seedPinnedResearch, market, clock, dayMs, date, expectedChart };
