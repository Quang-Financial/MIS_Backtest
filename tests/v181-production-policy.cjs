const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright');

const origin = 'http://127.0.0.1:8765';
const reports = 'https://api.github.com/repos/Quang-Financial/MIS_Reports';
const reportContent = reports + '/contents/reports/synthetic.json';
const unrelated = 'https://api.github.com/repos/Quang-Financial/MIS_Backtest';

async function verify(browser, profile, device) {
  const context = await browser.newContext({ ...profile, serviceWorkers: 'block' });
  try {
    const requests = [];
    await context.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === origin) return route.continue();
      requests.push(req.url());
      if ([reports, reportContent, unrelated].includes(req.url())) {
        if (req.method() === 'OPTIONS') {
          return route.fulfill({ headers: {
            'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization',
          } });
        }
        return route.fulfill({
          headers: { 'access-control-allow-origin': origin },
          json: { private: true, fixture: true },
        });
      }
      return route.abort();
    });
    const page = await context.newPage();
    for (const path of ['ces_auto.html','ces_history.html']) {
      await page.goto(origin + '/' + path);
      await page.getByPlaceholder('Dán Token tại đây').fill('synthetic-fixture');
      await page.getByRole('button', { name: 'Kiểm tra Token', exact: true }).click();
      await page.getByText(/Token đọc được MIS_Reports Private/).waitFor();
      const result = await page.evaluate(async ({ reportContent, unrelated }) => {
        const query = async url => {
          try { return (await (await fetch(url)).json()).fixture === true; } catch { return false; }
        };
        return { content: await query(reportContent), otherRepo: await query(unrelated) };
      }, { reportContent, unrelated });
      assert.deepEqual(result, { content: true, otherRepo: false });
    }
    await page.goto(origin + '/index.html');
    await page.getByText('V1.8.1 · CES Spot', { exact: true }).waitFor();
    assert.equal(await page.evaluate(async url => {
      try { return (await (await fetch(url)).json()).fixture === true; } catch { return false; }
    }, reports), false);
    assert.ok(requests.includes(reports));
    assert.ok(requests.includes(reportContent));
    assert.ok(!requests.includes(unrelated));
    console.log(device + ' PASS GitHub Reports mock allowed only in Auto/Historical, other repo and Overview blocked');
  } finally { await context.close(); }
}

(async () => {
  const executablePath = process.env.MIS_CHROMIUM_BIN;
  for (const [device, engine, profile] of [
    ['desktop', chromium, { viewport: { width: 1440, height: 1000 } }],
    ['mobile', executablePath ? chromium : webkit, devices['iPhone 11 Pro Max']],
  ]) {
    const browser = await engine.launch(executablePath ? { executablePath } : {});
    try { await verify(browser, profile, device); } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
