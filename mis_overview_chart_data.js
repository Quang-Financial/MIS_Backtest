(function (root) {
  'use strict';

  const DAY = 86400000;

  function calendarPeriod(time, frame) {
    const date = new Date(time);
    if (frame === 'W') {
      const start = time - (date.getUTCDay() + 6) % 7 * DAY;
      return { start, end: start + 7 * DAY };
    }
    if (frame === 'M') {
      const year = date.getUTCFullYear();
      const month = date.getUTCMonth();
      return { start: Date.UTC(year, month, 1), end: Date.UTC(year, month + 1, 1) };
    }
    return { start: time, end: time + DAY };
  }

  function aggregate(bars, volumeByTime, frame, now = Date.now()) {
    const daily = new Map();
    for (const bar of bars) {
      const { t, o, h, l, c } = bar;
      if (!Number.isInteger(t / DAY) || t + DAY > now || ![o, h, l, c].every(Number.isFinite) ||
          l <= 0 || h < Math.max(o, c) || l > Math.min(o, c)) continue;
      daily.set(t, bar);
    }
    const groups = [];
    for (const t of [...daily.keys()].sort((a, b) => a - b)) {
      const { o, h, l, c, source } = daily.get(t);
      const { start, end } = calendarPeriod(t, frame);
      if (end > now) continue;
      const observed = source?.startsWith('OKX ') ? volumeByTime.get(t) : null;
      const volume = Number.isFinite(observed) && observed >= 0 ? observed : null;
      let group = groups.at(-1);
      if (group?.t !== start) {
        group = { t: start, end, o, h, l, c, v: volume, count: 1 };
        groups.push(group);
        continue;
      }
      group.h = Math.max(group.h, h);
      group.l = Math.min(group.l, l);
      group.c = c;
      group.v = group.v === null || volume === null ? null : group.v + volume;
      group.count++;
    }
    return groups.filter(group => group.count === (group.end - group.t) / DAY);
  }

  function alignFear(bars, observations) {
    return bars.map(bar => {
      // Dates are UTC calendar labels. A value becomes eligible at the next midnight.
      // Select the last observed day inside the candle, with no carry across empty candles.
      for (let time = bar.end - DAY; time >= bar.t; time -= DAY) {
        const key = new Date(time).toISOString().slice(0, 10);
        const value = observations.get(key);
        if (Number.isInteger(value) && value >= 0 && value <= 100) return value;
      }
      return null;
    });
  }

  function alignWeeklyEMA(bars, weeks, ema) {
    let week = -1;
    return bars.map(bar => {
      while (week + 1 < weeks.length && weeks[week + 1].end <= bar.end) week++;
      return ema[week] ?? null;
    });
  }

  const api = { aggregate, alignFear, alignWeeklyEMA };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MISOverviewChartData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
