'use strict';

// This module has no dependency on charting, browser state, or a strategy engine.
const MISIndicators = (() => {
  function validatePeriod(period) {
    if (!Number.isSafeInteger(period) || period < 1) {
      throw new RangeError('Indicator period must be a positive integer.');
    }
  }

  function moneyFlowSample(candle) {
    if (candle == null) return null;
    const { high, low, close, volume } = candle;
    if (![high, low, close, volume].every(value => Number.isFinite(value) && value >= 0)
        || high < low) return null;

    const typical = (high + low + close) / 3;
    const flow = typical * volume;
    return Number.isFinite(flow) ? { typical, flow } : null;
  }

  // Both functions align results to chronological input. A null denotes an
  // unavailable value and recalculation after a gap needs a fresh warmup.
  // MFI takes { high, low, close, volume } and uses period price changes.
  function calculateMFI(candles, period = 14) {
    validatePeriod(period);
    const result = Array(candles.length).fill(null);
    if (candles.length <= period) return result;

    const window = Array(period);
    let previous = null;
    let changes = 0;
    for (let index = 0; index < candles.length; index++) {
      const sample = moneyFlowSample(candles[index]);
      if (!sample || !previous) {
        changes = 0;
        previous = sample;
        continue;
      }

      const direction = Math.sign(sample.typical - previous.typical);
      window[changes % period] = direction * sample.flow;
      previous = sample;
      changes++;
      if (changes < period) continue;

      let positive = 0;
      let negative = 0;
      for (const flow of window) {
        positive += Math.max(0, flow);
        negative += Math.max(0, -flow);
      }
      if (!Number.isFinite(positive) || !Number.isFinite(negative)) continue;
      result[index] = positive === 0 && negative === 0
        ? 50 : 100 - 100 / (1 + positive / negative);
    }
    return result;
  }

  // RSI follows the MIS convention of 50 for an entirely flat series.
  function calculateRSI(closes, period = 14) {
    validatePeriod(period);
    const result = Array(closes.length).fill(null);
    let previous = null;
    let changes = 0;
    let averageGain = 0;
    let averageLoss = 0;
    for (let index = 0; index < closes.length; index++) {
      const close = closes[index];
      const change = close - previous;
      if (!Number.isFinite(close) || previous === null || !Number.isFinite(change)) {
        previous = Number.isFinite(close) ? close : null;
        changes = 0;
        averageGain = 0;
        averageLoss = 0;
        continue;
      }

      previous = close;
      const gain = Math.max(0, change);
      const loss = Math.max(0, -change);
      if (changes < period) {
        averageGain += gain / period;
        averageLoss += loss / period;
        changes++;
        if (changes < period) continue;
      } else {
        const weight = (period - 1) / period;
        averageGain = averageGain * weight + gain / period;
        averageLoss = averageLoss * weight + loss / period;
      }
      result[index] = averageLoss === 0
        ? (averageGain === 0 ? 50 : 100)
        : 100 - 100 / (1 + averageGain / averageLoss);
    }
    return result;
  }

  return Object.freeze({ calculateMFI, calculateRSI });
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = MISIndicators;
}
