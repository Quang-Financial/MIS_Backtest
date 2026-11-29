const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');
const { setup, chartReady, market, clock, dayMs, date } = require('./v180-browser.cjs');

const origin = 'http://127.0.0.1:8765';
const channels = { D: 'candle1Dutc', W: 'candle1Wutc', M: 'candle1Mutc' };
const starts = { D: Date.UTC(2026, 10, 25), W: Date.UTC(2026, 10, 23), M: Date.UTC(2026, 10, 1) };
const price = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 8 });

function candle(start, close, options = {}) {
  return [start, options.open ?? close - 3, options.high ?? close + 5, options.low ?? close - 10,
    close, options.volume ?? 47, 0, 0, options.confirm ?? 0].map(String);
}

async function setupLive(page) {
  const subscriptions = [];
  const requests = [];
  let response = [];
  await page.routeWebSocket(/wss:\/\/[^/]+\/ws\/v5\/business/, socket => {
    socket.onMessage(message => {
      if (message === 'ping') {
        socket.send('pong');
        return;
      }
      const payload = JSON.parse(message);
      if (payload.op !== 'subscribe') return;
      const [arg] = payload.args;
      const record = {
        arg,
        closed: false,
        publish: row => socket.send(JSON.stringify({ arg, data: [row] })),
        close: () => socket.close({ code: 1011, reason: 'Fixture disconnect' }),
      };
      subscriptions.push(record);
      socket.onClose(() => { record.closed = true; });
      socket.send(JSON.stringify({ event: 'subscribe', arg }));
    });
  });
  await page.route('https://www.okx.com/api/v5/market/candles?*', async route => {
    requests.push(new URL(route.request().url()).searchParams);
    await new Promise(resolve => setTimeout(resolve, 250));
    return route.fulfill({ json: { code: '0', data: response } });
  });
  return {
    subscriptions, requests,
    setResponse: data => { response = data; },
  };
}

async function eventually(predicate, message) {
  const cutoff = Date.now() + 6500;
  while (!predicate()) {
    assert.ok(Date.now() < cutoff, message);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
}

async function status(page, name) {
  await page.waitForFunction(state => document.querySelector('#overview-live-status')?.dataset.state === state,
    name, { timeout: 12000 });
}

async function selectNewest(page, canvas, mobile) {
  const locator = page.locator(canvas);
  if (!mobile) {
    await locator.press('End');
    return;
  }
  const box = await locator.boundingBox();
  // Charts share fixed left/right canvas gutters and display at most 180 columns.
  await locator.tap({ position: { x: box.width - 70.4, y: box.height / 2 } });
}

async function assertPoint(page, { start, close, pattern }) {
  const point = page.locator('#overview-chart-point');
  await point.waitFor({ state: 'visible' });
  const text = await point.textContent();
  assert.ok(text.includes(date(start)), text);
  assert.ok(text.includes('Đóng ' + price.format(close)), text);
  assert.match(text, pattern ?? /chưa đóng/i);
  return text;
}

async function run(page, mobile) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const source = await setupLive(page);
  await page.goto(origin + '/index.html');
  try {
    await chartReady(page, 'BTC');
  } catch (error) {
    console.error('Initial overview', await page.locator('#workspace-title, #overview-status, #overview-live-status').allTextContents(), errors);
    throw error;
  }
  const asset = page.locator('#workspace-asset');
  const frame = page.locator('#overview-chart-frame');
  const selection = page.locator('#overview-chart-point');
  const appStatus = page.locator('#overview-live-status');
  const chart = page.locator('#overview-chart');
  const liveUpdated = page.locator('#overview-live-updated');
  const ces = await page.locator('#overview-score').textContent();
  const identity = await page.locator('#overview-identity').getAttribute('title');
  const saved = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));

  async function current(coin, period) {
    await eventually(() => {
      const active = source.subscriptions.at(-1);
      return active && active.arg.instId === coin + '-USDT' && active.arg.channel === channels[period];
    }, 'missing subscription ' + coin + ' ' + period);
    return source.subscriptions.at(-1);
  }

  const assets = mobile ? ['BTC', 'ETH'] : Object.keys(market);
  for (const coin of assets) {
    await asset.selectOption(coin);
    await chartReady(page, coin);
    for (const period of Object.keys(channels)) {
      const previous = source.subscriptions.at(-1);
      await frame.selectOption(period);
      const live = await current(coin, period);
      if (previous && previous !== live) await eventually(() => previous.closed, 'Previous stream still open');
      const close = Math.round(market[coin].at(-1).c) + 25;
      live.publish(candle(starts[period], close));
      await status(page, 'live');
      assert.match(await appStatus.textContent(), /LIVE/);
      assert.match(await liveUpdated.textContent(), /UTC/);
      await selectNewest(page, '#overview-rsi-chart', mobile);
      await assertPoint(page, { start: starts[period], close });
    }
    if (coin === 'BTC') {
      assert.equal(await page.locator('#overview-score').textContent(), ces);
      assert.equal(await page.locator('#overview-identity').getAttribute('title'), identity);
      assert.deepEqual(await page.evaluate(() => Object.fromEntries(Object.entries(localStorage))), saved,
        'Provisional updates must not write local confirmed history or configuration');
    }
  }
  if (process.env.MIS_V180_SCREENSHOTS) {
    await page.screenshot({ path: process.env.MIS_V180_SCREENSHOTS + '-' + (mobile ? 'mobile' : 'desktop') + '.png',
      fullPage: true, scale: 'css' });
  }

  await asset.selectOption('BTC');
  await chartReady(page, 'BTC');
  await frame.selectOption('D');
  let live = await current('BTC', 'D');
  live.publish(candle(starts.D, 60421, { volume: '' }));
  await status(page, 'live');
  await selectNewest(page, '#overview-mfi-chart', mobile);
  assert.match(await assertPoint(page, { start: starts.D, close: 60421 }), /MFI: Chưa có dữ liệu/i);
  const pixels = await chart.evaluate(canvas => canvas.toDataURL());
  live.publish(candle(starts.D - dayMs, 76543));
  await page.waitForTimeout(100);
  assert.equal(await chart.evaluate(canvas => canvas.toDataURL()), pixels, 'out-of-order candle changed chart');
  await assertPoint(page, { start: starts.D, close: 60421 });

  await page.evaluate(next => { window.misFixtureClock = next; }, clock + dayMs);
  live.publish(candle(starts.D, 60455, { confirm: 1 }));
  await status(page, 'closed');
  assert.doesNotMatch(await selection.textContent(), /60\.455/);
  await selectNewest(page, '#overview-chart', mobile);
  assert.doesNotMatch(await selection.textContent(), /chưa đóng/i);
  assert.match(await selection.textContent(), /2026-11-24/);

  const range = { open: 60477, high: 60550, low: 60460 };
  live.publish(candle(starts.D + dayMs, 60480, range));
  await status(page, 'live');
  await selectNewest(page, '#overview-chart', mobile);
  await assertPoint(page, { start: starts.D + dayMs, close: 60480 });

  // A disconnected stream is stale while the REST fallback is in flight.
  const beforeFallback = source.requests.length;
  source.setResponse([candle(starts.D + dayMs, 60485, range)]);
  live.close();
  await status(page, 'stale');
  await eventually(() => source.requests.length > beforeFallback, 'REST fallback was not requested');
  await status(page, 'fallback');
  assert.equal(source.requests.at(-1).get('instId'), 'BTC-USDT');
  assert.equal(source.requests.at(-1).get('bar'), '1Dutc');
  await selectNewest(page, '#overview-chart', mobile);
  await assertPoint(page, { start: starts.D + dayMs, close: 60485 });

  const previous = live;
  await eventually(() => source.subscriptions.at(-1) !== previous, 'WebSocket did not reconnect');
  live = await current('BTC', 'D');
  live.publish(candle(starts.D + dayMs, 60490, range));
  await status(page, 'live');
  await selectNewest(page, '#overview-chart', mobile);
  await assertPoint(page, { start: starts.D + dayMs, close: 60490 });
  const count = source.subscriptions.length;
  await page.getByRole('navigation').getByText('Bộ chỉ báo', { exact: true }).click();
  await eventually(() => live.closed, 'Subscription stayed open outside Overview');
  await status(page, 'inactive');
  assert.equal(source.subscriptions.length, count);
  await page.getByRole('navigation').getByText('Tổng quan', { exact: true }).click();
  await eventually(() => source.subscriptions.length > count, 'Overview did not reopen its subscription');
  assert.deepEqual(errors, []);
}

async function main() {
  const local = process.env.MIS_V180_SYSTEM_CHROME === '1';
  for (const [engine, mobile] of [[chromium, false], [webkit, true]]) {
    const browser = await engine.launch({ channel: local && !mobile ? 'chrome' : undefined });
    try {
      const context = await browser.newContext({
        viewport: mobile ? { width: 414, height: 896 } : { width: 1440, height: 1000 },
        hasTouch: mobile, isMobile: mobile, deviceScaleFactor: mobile ? 2 : 1, serviceWorkers: 'block',
      });
      await setup(context, { runningClock: true });
      const page = await context.newPage();
      await run(page, mobile);
      console.log((mobile ? 'WebKit mobile' : 'Chromium desktop') +
        ': live candle subscription, updates, closed-only CES, rollover, stale, REST fallback, reconnect and lifecycle PASS');
    } finally {
      await browser.close();
    }
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
