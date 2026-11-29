'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { calculateMFI, calculateRSI } = require('../mis_indicators.js');

const candle = (close, volume = 1) => ({ high: close + 1, low: close - 1, close, volume });
const near = (actual, expected) => assert.ok(
  Number.isFinite(actual) && Math.abs(actual - expected) < 1e-10,
  `Expected ${expected}, got ${actual}`
);

test('MFI uses typical price, volume, and only the last period signed flows', () => {
  const rows = [
    candle(10), { high: 20, low: 8, close: 8, volume: 3 },
    candle(11, 2), candle(14, 4), candle(14, 10), candle(13, 1)
  ];
  const values = calculateMFI(rows, 2);
  assert.deepEqual(values.slice(0, 2), [null, null]);
  near(values[2], 100 * 36 / (36 + 22));
  near(values[3], 100 * 56 / (56 + 22));
  assert.equal(values[4], 100);
  assert.equal(values[5], 0);
});

test('MFI requires consecutive usable OHLCV and accepts observed zero volume', () => {
  const rows = [
    candle(5), candle(6), candle(7, null), candle(6), candle(7, 0), candle(8, 0),
    candle(7, 1), { ...candle(6), high: NaN }, candle(5)
  ];
  assert.deepEqual(calculateMFI(rows, 2), [null, null, null, null, null, 50, 0, null, null]);
  assert.deepEqual(calculateMFI([candle(5), candle(5)], 1), [null, 50]);
  assert.deepEqual(calculateMFI([candle(2), { high: 4, low: 1, close: 1, volume: 4 }], 1), [null, 50]);
  assert.deepEqual(calculateMFI([], 14), []);
});

test('RSI seeds from period price changes and applies Wilder smoothing', () => {
  const values = calculateRSI([10, 12, 11, 14, 13], 2);
  assert.deepEqual(values.slice(0, 2), [null, null]);
  near(values[2], 100 * 1 / 1.5);
  near(values[3], 100 * 2 / 2.25);
  near(values[4], 100 * 1 / 1.625);
});

test('RSI handles flat, rising, falling, missing and insufficient closes', () => {
  assert.deepEqual(calculateRSI([1, 1, 1, null, 2, 3, 4, NaN, 5, 4, 3], 2),
    [null, null, 50, null, null, null, 100, null, null, null, 0]);
  assert.deepEqual(calculateRSI([1, 2, 3]), [null, null, null]);
});

test('default period is 14 and both functions reject invalid periods', () => {
  const closes = Array.from({ length: 15 }, (_, index) => 2 + index);
  const rows = closes.map(value => candle(value));
  assert.deepEqual(calculateMFI(rows), calculateMFI(rows, 14));
  assert.deepEqual(calculateRSI(closes), calculateRSI(closes, 14));
  assert.equal(calculateMFI(rows)[14], 100);
  assert.equal(calculateRSI(closes)[14], 100);
  for (const invalid of [0, -1, 1.5, Infinity, null, '14']) {
    assert.throws(() => calculateMFI(rows, invalid), RangeError);
    assert.throws(() => calculateRSI(closes, invalid), RangeError);
  }
});
