'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { gunzipSync } = require('node:zlib');
const { chromium } = require('playwright');
const binary = require('@sparticuz/chromium');
const { setup, dayMs } = require('./v180-browser.cjs');

const origin = 'http://127.0.0.1:8765';
const fixture = JSON.parse(gunzipSync(readFileSync(resolve(__dirname, 'fixtures/fear-alternative-me.json.gz'))));
const cutoff = Date.UTC(2026, 10, 23);
const sunday = cutoff - dayMs / 2;
const monday = cutoff + dayMs / 2;

async function main() {
  const browser = await chromium.launch({ executablePath: await binary.executablePath(),
    args: binary.args.filter(arg => arg !== '--single-process') });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await setup(context);
    let unavailable = false;
    let revise = false;
    const lastDay = String((cutoff - dayMs) / 1000);
    await context.route('https://api.alternative.me/fng/?**', route => unavailable
      ? route.abort() : route.fulfill({ json: { ...fixture, data: fixture.data.map(row =>
        revise && row.timestamp === lastDay ? { ...row, value: String(Number(row.value) + 1) } : row) } }));
    const read = (page, instant) => page.evaluate(async ({ instant, cutoff }) => {
      window.misFixtureClock = instant;
      const { fear, observedRows } = await fearWithEvidence();
      return { raw: fear.size, observations: observedRows.length,
        weekly: MISV190Data.weeklyFear(observedRows, cutoff) };
    }, { instant, cutoff });
    const page = await context.newPage();
    await page.goto(origin + '/#research');
    const lateOnly = await read(page, monday);
    assert.ok(lateOnly.raw > 7);
    assert.equal(lateOnly.weekly.count, 0);
    assert.equal(lateOnly.weekly.value, null);
    const timely = await read(page, sunday);
    assert.equal(timely.weekly.count, 7);
    assert.equal(timely.weekly.value, 78 / 7);
    await page.reload();
    unavailable = true;
    const recovered = await read(page, monday);
    assert.equal(recovered.raw, 0);
    assert.equal(recovered.weekly.value, timely.weekly.value);
    unavailable = false;
    const duplicate = await read(page, sunday + 5000);
    assert.equal(duplicate.observations, recovered.observations);
    revise = true;
    const conflict = await read(page, sunday + 10000);
    assert.equal(conflict.weekly.count, 7);
    assert.equal(conflict.weekly.value, null);
    console.log('PASS: no backfill, offline reload, stable deduplication, conflict remains fail-closed');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
