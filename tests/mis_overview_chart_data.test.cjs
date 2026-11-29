'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { aggregate, alignFear, alignWeeklyEMA } = require('../mis_overview_chart_data');
const loaderSource = readFileSync(require.resolve('../ces_optimizer_data'), 'utf8');
const DAY = 86400000;
const day = (year, month, date) => Date.UTC(year, month - 1, date);

function history(first, count) {
  const volume = new Map();
  const bars = Array.from({ length: count }, (_, index) => {
    const t = first + index * DAY;
    volume.set(t, index + 1);
    return { t, o: 10 + index, h: 15 + index, l: 8 + index, c: 14 + index, source: 'OKX BTC/USDT' };
  });
  return { bars, volume };
}

test('D accepts only confirmed, valid UTC candles and never fabricates missing days', () => {
  const first = day(2024, 2, 1);
  const { bars, volume } = history(first, 5);
  bars[2].h = 1;
  const daily = aggregate(bars, volume, 'D', first + 4.5 * DAY);
  assert.deepEqual(daily.map(row => [row.t, row.v]), [[first, 1], [first + DAY, 2], [first + 3 * DAY, 4]]);
});

test('W composes Monday–Sunday UTC OHLCV, excluding incomplete and unclosed weeks', () => {
  const monday = day(2024, 2, 5);
  const { bars, volume } = history(monday, 14);
  const weeks = aggregate(bars, volume, 'W', monday + 14 * DAY - 1);
  assert.deepEqual(weeks, [{ t: monday, end: monday + 7 * DAY, o: 10, h: 21, l: 8, c: 20, v: 28, count: 7 }]);
  assert.equal(aggregate(bars.slice(1), volume, 'W', monday + 14 * DAY).length, 1);
  bars[0].source = 'Bitstamp BTC/USD';
  assert.equal(aggregate(bars, volume, 'W', monday + 7 * DAY)[0].v, null);
});

test('M respects leap year boundaries and reports missing volume without discarding price', () => {
  const first = day(2024, 2, 1);
  const { bars, volume } = history(first, 31);
  volume.delete(first + DAY);
  const march = day(2024, 3, 1);
  assert.deepEqual(aggregate(bars, volume, 'M', march), [
    { t: first, end: march, o: 10, h: 43, l: 8, c: 42, v: null, count: 29 }
  ]);
  assert.deepEqual(aggregate(bars, volume, 'M', march - 1), []);
});

test('Fear matches eligible observed days inside D/W/M only; no carry, interpolation or look-ahead', () => {
  const first = day(2024, 2, 1);
  const { bars, volume } = history(first, 38);
  const fear = new Map([['2024-01-31', 51], ['2024-02-01', 0], ['2024-02-07', 20],
    ['2024-02-11', 85], ['2024-02-12', 101], ['2024-02-28', 45], ['2024-03-01', 80]]);
  const daily = aggregate(bars, volume, 'D', first + 4 * DAY);
  assert.deepEqual(alignFear(daily, fear), [0, null, null, null]);
  const weeks = aggregate(bars, volume, 'W', day(2024, 2, 19));
  assert.deepEqual(alignFear(weeks, fear), [85, null]);
  const months = aggregate(bars, volume, 'M', day(2024, 3, 1));
  assert.deepEqual(alignFear(months, fear), [45]);
});

test('EMA uses only weekly values already closed at each candle boundary', () => {
  const monday = day(2024, 2, 5);
  const { bars, volume } = history(monday, 14);
  const now = monday + 14 * DAY;
  const weeks = aggregate(bars, volume, 'W', now);
  const days = aggregate(bars, volume, 'D', now);
  assert.deepEqual(alignWeeklyEMA(days, weeks, [100, 200]),
    [null, null, null, null, null, null, 100, 100, 100, 100, 100, 100, 100, 200]);
});

async function loadOKX({ sidecar = false, failHistory = false }) {
  const coin = 'ETH';
  const priceKey = 'mis-ces-daily-' + coin;
  const volumeKey = 'mis-overview-okx-base-volume-v1-' + coin;
  const first = day(2023, 1, 1);
  const { bars } = history(first, 103);
  const saved = new Map([[priceKey, JSON.stringify(bars.map(bar => ({ ...bar, source: 'OKX ETH/USDT' })))]]);
  const volumes = new Map();
  const rows = [...bars].reverse().map(bar => [
    String(bar.t), String(bar.o), String(bar.h), String(bar.l), String(bar.c), '2.5', '0', '0', '1'
  ]);
  let calls = 0;
  const context = vm.createContext({
    URLSearchParams, AbortController, setTimeout, clearTimeout, status() {}, volumes,
    localStorage: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    async fetch() {
      calls++;
      if (calls === 2 && failHistory) throw Error('volume source unavailable');
      return { ok: true, json: async () => ({ code: '0', data: calls === 1 ? rows.slice(0, 100) : rows.slice(100) }) };
    }
  });
  vm.runInContext(loaderSource, context);
  const candles = await vm.runInContext(sidecar ? "fullDaily('ETH', volumes)" : "fullDaily('ETH')", context);
  return { candles: JSON.stringify(candles), prices: saved.get(priceKey), savedVolumes: saved.get(volumeKey), volumes, calls };
}

test('OKX base-volume opt-in backfills a separate cache and preserves legacy price snapshots', async () => {
  const legacy = await loadOKX({});
  const optIn = await loadOKX({ sidecar: true });
  assert.equal(legacy.calls, 1);
  assert.equal(legacy.savedVolumes, undefined);
  assert.equal(optIn.calls, 2);
  assert.equal(optIn.volumes.size, 103);
  assert.deepEqual(new Set(optIn.volumes.values()), new Set([2.5]));
  assert.equal(optIn.candles, legacy.candles);
  assert.equal(optIn.prices, legacy.prices);
});

test('volume-only backfill failure leaves price history and available volumes usable', async () => {
  const legacy = await loadOKX({});
  const partial = await loadOKX({ sidecar: true, failHistory: true });
  assert.equal(partial.calls, 2);
  assert.equal(partial.volumes.size, 100);
  assert.equal(partial.candles, legacy.candles);
  assert.equal(partial.prices, legacy.prices);
});

test('Fear overlay rejects missing or malformed scores while preserving CES input', async () => {
  const scores = ['0', null, '', ' ', '101', '-1', '81', true, '40.5'];
  const timestamp = day(2024, 2, 1) / 1000;
  const rows = scores.map((value, index) => ({ timestamp: String(timestamp + index * 86400), value }));
  const observed = new Map();
  const context = vm.createContext({
    AbortController, setTimeout, clearTimeout, status() {}, observed,
    MISCES: { iso: time => new Date(time).toISOString().slice(0, 10) },
    fetch: async () => ({ ok: true, json: async () => ({ data: rows }) }),
  });
  vm.runInContext(loaderSource, context);
  const legacy = await vm.runInContext('fearDaily()', context);
  const withOverlay = await vm.runInContext('fearDaily(observed)', context);
  assert.deepEqual([...withOverlay], [...legacy]);
  assert.deepEqual([...observed], [['2024-02-01', 0], ['2024-02-07', 81]]);
});
