(function (root) {
  'use strict';
  const day = 86400000;
  const week = 7 * day;
  const weekStart = time => Math.floor(time / day) * day -
    ((new Date(time).getUTCDay() + 6) % 7) * day;
  const date = time => new Date(time).toISOString().slice(0, 10);

  function sentiment(rows, from, until, asOf, expected) {
    const values = new Map();
    const conflicts = new Set();
    for (const row of rows) {
      if (!Number.isFinite(row.day) || row.day % day || row.day < from || row.day >= until ||
          !Number.isFinite(row.observedAt) || row.observedAt < row.day || row.observedAt > asOf ||
          !Number.isInteger(row.value) || row.value < 0 || row.value > 100) continue;
      if (values.has(row.day) && values.get(row.day) !== row.value) conflicts.add(row.day);
      else values.set(row.day, row.value);
    }
    const count = values.size;
    return { count, expected, asOf, value: count === expected && expected && !conflicts.size
      ? [...values.values()].reduce((sum, value) => sum + value, 0) / count : null };
  }

  function weeklyFear(rows, asOf, live = false) {
    const start = weekStart(live ? asOf : asOf - 1);
    const expected = live ? Math.floor((asOf - start) / day) + 1 : 7;
    return sentiment(rows, start, start + expected * day, asOf, expected);
  }

  const researchFearPolicy = 'alternative-me-closed-utc-week-v1';

  const researchFearMin6Policy = 'alternative-me-closed-utc-week-min6-v2';
  const isResearchFearPolicy = policy => policy === researchFearPolicy || policy === researchFearMin6Policy;

  function researchRetroWeek(daily, asOf, policy = researchFearPolicy) {
    if (!Number.isFinite(asOf) || !isResearchFearPolicy(policy)) return null;
    const closedAt = weekStart(asOf);
    let sum = 0, count = 0;
    for (let time = closedAt - week; time < closedAt; time += day) {
      const key = date(time);
      if (!daily.has(key) && policy === researchFearMin6Policy) continue;
      const value = daily.get(key);
      if (!Number.isInteger(value) || value < 0 || value > 100) return null;
      sum += value;
      count++;
    }
    return count >= 6 ? sum / count : null;
  }

  function mfiSeries(bars, frame, period, calculate) {
    const input = [];
    const positions = [];
    let previous;
    for (const bar of bars) {
      const end = previous && (frame === '1W' ? previous.t + week : frame === '1M'
        ? Date.UTC(new Date(previous.t).getUTCFullYear(), new Date(previous.t).getUTCMonth() + 1, 1)
        : previous.t + day);
      if (previous && (end !== bar.t || previous.volumeSource !== bar.volumeSource)) input.push(null);
      positions.push(input.length);
      input.push(Number.isFinite(bar.v) && bar.v >= 0 && bar.volumeSource
        ? { high: bar.h, low: bar.l, close: bar.c, volume: bar.v } : null);
      previous = bar;
    }
    const result = calculate(input, period);
    return positions.map(index => result[index]);
  }

  function withVolume(bars, volume, frame) {
    if (frame === '1D') return bars;
    const groups = new Map();
    for (const row of volume) {
      const t = frame === '1W' ? weekStart(row.t)
        : Date.UTC(new Date(row.t).getUTCFullYear(), new Date(row.t).getUTCMonth(), 1);
      const group = groups.get(t) ?? { v: 0, n: 0, source: row.volumeSource };
      group.n++;
      group.v = Number.isFinite(group.v) && Number.isFinite(row.v) && row.v >= 0 &&
        group.source && group.source === row.volumeSource ? group.v + row.v : null;
      groups.set(t, group);
    }
    return bars.map(bar => {
      const coverage = groups.get(bar.t);
      return { ...bar, v: coverage?.n === bar.n ? coverage.v : null, volumeSource: coverage?.source };
    });
  }

  function liveDecision({ signal, market, now, position, rules }) {
    const fresh = value => Number.isFinite(value) && value <= now && now - value <= 300000;
    if (!market?.consistent || !fresh(market.quoteAt) || !fresh(market.candleAt) || !signal ||
        !Number.isFinite(signal.score) || !market.complete) return { state: 'missing' };
    if (!signal.valid) return { state: 'wait' };
    if (!position) return { state: 'conditional', pct: rules.buy[0].pct, leg: 1 };
    if (!fresh(position.asOf) || !Number.isInteger(position.filled) || position.filled < 0) return { state: 'missing' };
    const next = rules.buy[position.filled];
    if (!next) return { state: 'wait' };
    if (position.filled && !(Number.isFinite(position.entry) && position.entry > 0 &&
        Number.isFinite(market.price) && market.price <= position.entry * (1 - next.drop / 100))) {
      return { state: 'wait' };
    }
    return { state: 'buy', leg: position.filled + 1, pct: next.pct };
  }

  const api = { weekStart, weeklyFear, researchFearPolicy, researchFearMin6Policy, isResearchFearPolicy, researchRetroWeek, mfiSeries, withVolume, liveDecision, date };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MISV190Data = api;
})(globalThis);
