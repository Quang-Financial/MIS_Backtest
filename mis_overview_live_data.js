(function (root) {
  'use strict';

  const DAY = 86400000;

  function periodAt(time, frame) {
    if (!Number.isSafeInteger(time) || time < 0 || time > 8.64e15) return null;
    const date = new Date(time);
    const midnight = Math.floor(time / DAY) * DAY;
    if (frame === 'D') return { start: midnight, end: midnight + DAY };
    if (frame === 'W') {
      const monday = midnight - (date.getUTCDay() + 6) % 7 * DAY;
      return { start: monday, end: monday + 7 * DAY };
    }
    if (frame === 'M') {
      const year = date.getUTCFullYear();
      const month = date.getUTCMonth();
      return { start: Date.UTC(year, month, 1), end: Date.UTC(year, month + 1, 1) };
    }
    return null;
  }

  const numeric = value => typeof value === 'number' ||
    (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN;

  function parse(row, frame) {
    if (!Array.isArray(row) || (String(row[8]) !== '0' && String(row[8]) !== '1')) return null;
    const [t, o, h, l, c, volume] = row.slice(0, 6).map(numeric);
    const period = periodAt(t, frame);
    if (!period || period.start !== t ||
        ![o, h, l, c].every(value => Number.isFinite(value) && value > 0) ||
        h < Math.max(o, c) || l > Math.min(o, c)) return null;
    return {
      t, end: period.end, o, h, l, c, frame,
      v: Number.isFinite(volume) && volume >= 0 ? volume : null,
      confirmed: String(row[8]) === '1'
    };
  }

  function isCurrent(row, frame, now) {
    if (!row || row.frame !== frame || row.confirmed !== false) return false;
    const period = periodAt(now, frame);
    return Boolean(period && row.t === period.start && row.end === period.end);
  }

  function accept(previous, next, now = Date.now()) {
    const current = isCurrent(previous, previous?.frame, now) ? previous : null;
    if (!isCurrent(next, next?.frame, now)) return current;
    if (!current || current.frame !== next.frame) return next;
    // Candlestick pushes have no separate event timestamp. The same period
    // keeps its open, cumulative high/low range and nondecreasing base volume.
    if (next.o !== current.o || next.h < current.h || next.l > current.l ||
        (next.v !== null && current.v !== null && next.v < current.v)) return current;
    // A missing volume should not erase an already observed cumulative figure on an exact price replay.
    if (next.h === current.h && next.l === current.l && next.c === current.c &&
        (next.v === current.v || next.v === null)) return current;
    return next;
  }

  function merge(confirmedBars, live, frame, now = Date.now()) {
    if (!isCurrent(live, frame, now) || (confirmedBars.at(-1)?.t ?? -Infinity) >= live.t) {
      return confirmedBars;
    }
    return [...confirmedBars, { ...live, provisional: true }];
  }

  const api = { periodAt, parse, accept, merge, isCurrent };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MISOverviewLiveData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
