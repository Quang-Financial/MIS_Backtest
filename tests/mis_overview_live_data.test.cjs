'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { accept, merge, parse, periodAt } = require('../mis_overview_live_data');

const utc = value => Date.parse(value + 'Z');
const monday = utc('2024-02-26T00:00:00');
const sample = (time = monday, fields = {}) => {
  const { o = 10, h = 12, l = 9, c = 11, v = 15, confirmed = false } = fields;
  return [time, o, h, l, c, v, 0, 0, Number(confirmed)];
};

test('UTC boundaries cover D, Monday-based W, leap month and year rollover', () => {
  const now = utc('2024-02-29T23:59:59');
  assert.deepEqual(periodAt(now, 'D'), { start: utc('2024-02-29T00:00:00'), end: utc('2024-03-01T00:00:00') });
  assert.deepEqual(periodAt(now, 'W'), { start: monday, end: utc('2024-03-04T00:00:00') });
  assert.deepEqual(periodAt(now, 'M'), { start: utc('2024-02-01T00:00:00'), end: utc('2024-03-01T00:00:00') });
  assert.deepEqual(periodAt(utc('2024-12-31T23:59:59'), 'M'), {
    start: utc('2024-12-01T00:00:00'), end: utc('2025-01-01T00:00:00')
  });
});

test('parser validates OKX OHLC/confirm and keeps missing volume distinct from zero', () => {
  const valid = sample().map(String);
  assert.equal(parse(valid, 'W').v, 15);
  assert.equal(parse(sample(monday, { v: 0 }), 'D').v, 0);
  assert.equal(parse(sample(monday, { v: null }), 'D').v, null);
  assert.equal(parse(sample(monday, { v: '' }), 'D').v, null);
  assert.equal(parse(sample(monday, { v: -1 }), 'D').v, null);
  assert.equal(parse(sample(monday, { confirmed: true }), 'W').confirmed, true);
  assert.equal(parse(sample(monday + 1), 'W'), null);
  assert.equal(parse(sample(monday), 'M'), null);
  assert.equal(parse(sample(monday, { h: 10 }), 'W'), null);
  assert.equal(parse([...valid.slice(0, 8), '2'], 'W'), null);
  assert.equal(parse(valid, '10m'), null);
});

test('accept deduplicates repetitions and rejects older cumulative snapshots', () => {
  const now = utc('2024-02-26T02:00:00');
  const first = parse(sample(), 'D');
  const advanced = parse(sample(monday, { h: 13, l: 8, c: 8, v: 20 }), 'D');
  assert.strictEqual(accept(null, first, now), first);
  assert.strictEqual(accept(first, parse(sample(), 'D'), now), first);
  assert.strictEqual(accept(first, advanced, now), advanced);
  assert.strictEqual(accept(advanced, first, now), advanced);
  assert.strictEqual(accept(advanced, { ...advanced, c: 10, v: 19 }, now), advanced);
  assert.strictEqual(accept(advanced, { ...advanced, v: null }, now), advanced);
});

test('rollover removes expired periods and keeps completed or future messages out of live state', () => {
  const now = utc('2024-03-04T00:00:00');
  const first = parse(sample(), 'W');
  const second = parse(sample(now), 'W');
  assert.equal(accept(first, null, now), null);
  assert.equal(accept(first, { ...first, confirmed: true }, now), null);
  assert.strictEqual(accept(first, second, now), second);
  assert.strictEqual(accept(second, first, now), second);
  assert.equal(accept(null, second, now - 1), null);
  assert.strictEqual(accept(second, { ...second, confirmed: true }, now), second);
});

test('display composition appends an isolated provisional row without mutating official history', () => {
  const now = utc('2024-02-26T02:00:00');
  const prior = Object.freeze({ t: monday - 86400000, c: 8 });
  const confirmed = Object.freeze([prior]);
  const live = Object.freeze(parse(sample(monday), 'D'));
  const bars = merge(confirmed, live, 'D', now);
  assert.equal(bars.length, 2);
  assert.strictEqual(bars[0], prior);
  assert.notStrictEqual(bars[1], live);
  assert.deepEqual(bars[1], { ...live, provisional: true });
  assert.equal(confirmed.length, 1);
  assert.equal(live.provisional, undefined);
  assert.strictEqual(merge(confirmed, live, 'D', now - 86400000), confirmed);
  assert.strictEqual(merge(confirmed, live, 'W', now), confirmed);
  const official = [prior, { t: monday, c: 12 }];
  assert.strictEqual(merge(official, live, 'D', now), official);
});
