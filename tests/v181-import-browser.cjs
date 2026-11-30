const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright');
const { setup } = require('./v180-browser.cjs');

async function delaySelectedFiles(page) {
  await page.evaluate(() => {
    const read = File.prototype.text;
    const pending = new Map();
    File.prototype.text = function () {
      if (!this.name.startsWith('slow-')) return read.call(this);
      return new Promise((resolve, reject) => {
        pending.set(this.name, async fail => {
          if (fail) reject(Error('Lỗi đọc tệp cũ'));
          else resolve(await read.call(this));
        });
      });
    };
    window.hasDelayedImport = name => pending.has(name);
    window.finishDelayedImport = async (name, fail) => {
      await pending.get(name)(fail);
      pending.delete(name);
    };
  });
}

async function run(browser, profile, device) {
  const context = await browser.newContext({ ...profile, serviceWorkers: 'block' });
  const failures = [];
  const check = async (name, verify) => {
    try { await verify(); console.log(device + ' PASS ' + name); }
    catch (error) { failures.push(device + ' FAIL ' + name + ': ' + error.message); }
  };
  try {
    await setup(context);
    const page = await context.newPage();
    const open = async () => {
      await page.goto('http://127.0.0.1:8765/index.html#research');
      await page.locator('#workspace-configuration > summary').click();
      await delaySelectedFiles(page);
    };
    await open();
    const input = page.locator('#workspace-config-import');
    const asset = page.locator('#workspace-asset');
    const status = page.locator('#workspace-config-status');
    const draft = await page.evaluate(() => MISStrategy.read('BTC'));
    const selectFile = (name, threshold) => input.setInputFiles({
      name, mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...draft, flex: { ...draft.flex, threshold } })),
    });
    const selectSlow = async (name, threshold) => {
      await selectFile(name, threshold);
      await page.waitForFunction(name => window.hasDelayedImport(name), name);
    };
    const finish = (name, fail = false) => page.evaluate(
      ({ name, fail }) => window.finishDelayedImport(name, fail), { name, fail });
    const read = coin => page.evaluate(coin => MISStrategy.read(coin).flex.threshold, coin);

    await check('last selected BTC file survives delayed older import and reload', async () => {
      await selectSlow('slow-older.json', 45);
      await selectFile('newer.json', 61);
      await page.waitForFunction(() => MISStrategy.read('BTC').flex.threshold === 61);
      await finish('slow-older.json');
      await page.reload();
      assert.equal(await read('BTC'), 61);
    });

    await open();
    await check('stale read errors do not change status or clear the current file', async () => {
      await selectSlow('slow-error.json', 41);
      await selectSlow('slow-latest.json', 62);
      const currentStatus = await status.textContent();
      await finish('slow-error.json', true);
      const observed = [await status.textContent(), await input.evaluate(input => input.files[0]?.name)];
      await finish('slow-latest.json');
      assert.deepEqual(observed, [currentStatus, 'slow-latest.json']);
      assert.equal(await read('BTC'), 62);
    });

    await check('switching asset and back invalidates pending BTC imports', async () => {
      const btc = await read('BTC');
      const eth = await read('ETH');
      await selectSlow('slow-previous-context.json', 48);
      await asset.selectOption('ETH');
      await asset.selectOption('BTC');
      const currentStatus = await status.textContent();
      await finish('slow-previous-context.json');
      assert.equal(await read('BTC'), btc);
      assert.equal(await read('ETH'), eth);
      assert.equal(await status.textContent(), currentStatus);
    });

    await check('single-file ETH import still saves and clears its input', async () => {
      const btc = await read('BTC');
      await asset.selectOption('ETH');
      await selectFile('eth.json', 64);
      await page.getByText('Đã nhập bản nghiên cứu ETH.', { exact: true }).waitFor();
      assert.equal(await read('ETH'), 64);
      assert.equal(await read('BTC'), btc);
      assert.equal(await input.inputValue(), '');
    });
  } finally {
    await context.close();
  }
  return failures;
}

(async () => {
  const executablePath = process.env.MIS_CHROMIUM_BIN;
  const failures = [];
  for (const [device, engine, profile] of [
    ['desktop', chromium, { viewport: { width: 1440, height: 1000 } }],
    ['mobile', executablePath ? chromium : webkit, devices['iPhone 11 Pro Max']],
  ]) {
    const browser = await engine.launch(executablePath ? { executablePath } : {});
    try { failures.push(...await run(browser, profile, device)); }
    finally { await browser.close(); }
  }
  for (const failure of failures) console.error(failure);
  assert.equal(failures.length, 0, 'import regressions');
})().catch(error => { console.error(error); process.exitCode = 1; });
