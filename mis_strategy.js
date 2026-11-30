(function (root) {
  'use strict';
  const key = 'mis-strategy-v181';
  const copy = value => structuredClone(value);

  function normalizedWeights(rows) {
    const total = root.CESDynamic.validate(rows);
    const parts = rows.map((row, index) => {
      const share = row.enabled ? row.weight * 10000 / total : 0;
      return { index, units: Math.floor(share), fraction: share % 1 };
    });
    const remaining = 10000 - parts.reduce((sum, row) => sum + row.units, 0);
    const order = [...parts].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
    for (const row of order.slice(0, remaining)) row.units++;
    return parts.map(row => row.units / 100);
  }

  function rulesFor(mode, rules) {
    if (!rules) {
      rules = {
        buy: mode === 'A' ? [{ drop: 0, pct: 100 }]
          : [{ drop: 0, pct: 30 }, { drop: 10, pct: 30 }, { drop: 20, pct: 40 }],
        sell: [{ gain: 100, pct: 25 }, { gain: 200, pct: 40 }],
        trail: 15,
      };
    }
    const current = copy(rules);
    const final = current.buy.at(-1);
    if (final) final.pct = 100 - current.buy.slice(0, -1).reduce((sum, leg) => sum + leg.pct, 0);
    root.MISCES.validateRules(current);
    const trailingAllocation = 100 - current.sell.reduce((sum, leg) => sum + leg.pct, 0);
    if (trailingAllocation < 0) throw Error('Tổng tỷ lệ chốt lời vượt 100%.');
    return { rules: current, trailingAllocation };
  }

  function read(asset) {
    const stored = JSON.parse(localStorage.getItem(key + ':' + asset) || 'null');
    if (stored) return stored;
    const legacyRules = JSON.parse(localStorage.getItem('mis-ces-trading-rules-v139') || '{}') || {};
    return {
      schema: 1,
      flex: CESShared.load(),
      rules: Object.fromEntries(['A', 'B'].map(mode => [mode, rulesFor(mode, legacyRules[mode]).rules])),
    };
  }

  function save(asset, draft) {
    const flex = copy(draft.flex);
    for (const row of flex.dynamic) {
      root.CESDynamic.validate([{ ...row, enabled: true, weight: 1 }]);
      if (!Number.isFinite(row.weight) || row.weight < 0 || row.weight > 100) throw Error('Trọng số không hợp lệ.');
      if (row.points && (!Array.isArray(row.points) || row.points.length < 2 ||
        !row.points.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)))) {
        throw Error('Mốc tính điểm không hợp lệ.');
      }
    }
    normalizedWeights(flex.dynamic);
    if (![flex.threshold, flex.btcDrawdown].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) {
      throw Error('Ngưỡng CES hoặc drawdown không hợp lệ.');
    }
    const rules = Object.fromEntries(['A', 'B'].map(mode => [mode, rulesFor(mode, draft.rules[mode]).rules]));
    const state = { schema: 1, revision: crypto.randomUUID(), flex, rules };
    localStorage.setItem(key + ':' + asset, JSON.stringify(state));
    localStorage.setItem('mis-v181-observation:' + asset, '');
    const host = window.parent;
    host.dispatchEvent(new host.CustomEvent('mis-strategy-change', { detail: { asset } }));
    return state;
  }

  const runPrefix = asset => key + ':run:' + asset + ':';

  function eligibleInSample(report) {
    return report.partial ? [] : report.results.filter(row => row.status === 'pass');
  }

  function ranked(report) {
    return eligibleInSample(report).slice(0, 20);
  }

  function observationRows(report) {
    const { mode, provenance, from, to } = report;
    const inSample = report.audit?.periods?.inSample;
    return ranked(report).map(({ flex, rules, roi, cagr, mdd, mae }, index) => ({
      flex, rules, roi, cagr, mdd, mae, mode, inSample, from, to,
      capital: report.capital, fee: report.fee, slippage: report.slippage,
      inputMode: provenance.inputMode, rank: index + 1,
      id: provenance.runId + ':is:' + index, runId: provenance.runId, snapshotId: provenance.snapshotId,
    }));
  }

  function record(report) {
    if (report.partial) return;
    const { coin, mode, provenance } = report;
    const id = runPrefix(coin) + mode + ':' + provenance.runId;
    if (localStorage.getItem(id) === null) {
      localStorage.setItem(id, JSON.stringify({ recordedAt: Date.now(), rows: observationRows(report) }));
    }
    window.dispatchEvent(new CustomEvent('mis-strategy-change', { detail: { asset: coin, source: 'ranking' } }));
  }

  async function readResearchReports(coin, selectedRun = null) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('mis-reports-local-v1');
      let absent = false;
      request.onupgradeneeded = () => {
        absent = true;
        request.transaction.abort();
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => absent ? resolve(null) : reject(request.error);
    });
    if (!db) return {};
    try {
      if (!db.objectStoreNames.contains('reports')) throw Error('Kho báo cáo không được nhận diện.');
      const tx = db.transaction('reports', 'readonly');
      const store = tx.objectStore('reports');
      const read = key => new Promise((resolve, reject) => {
        const request = store.get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const latestPromise = read('auto-asset:' + coin).then(key => read(key ?? 'auto-latest'));
      const [latest, selected] = await Promise.all([
        latestPromise, selectedRun ? read('auto-run:' + selectedRun) : undefined,
      ]);
      const compatible = report => report?.coin === coin && !report.partial && typeof report.provenance?.runId === 'string' &&
        Array.isArray(report.results) && ['A', 'B'].includes(report.mode);
      return {
        latest: compatible(latest) ? latest : undefined,
        selected: compatible(selected) ? selected : undefined,
        unrecognized: Boolean(latest && !compatible(latest)),
      };
    } finally {
      db.close();
    }
  }

  function candidateInventory(asset) {
    const prefix = runPrefix(asset);
    const runs = Object.keys(localStorage).filter(id => id.startsWith(prefix)).map(id => {
      const run = JSON.parse(localStorage.getItem(id));
      if (!Array.isArray(run?.rows)) throw Error('Bản ghi xếp hạng chưa được nhận diện.');
      return run;
    });
    runs.sort((a, b) => b.recordedAt - a.recordedAt);
    return { runCount: runs.length, entries: runs.flatMap(run => run.rows) };
  }

  function candidates(asset) {
    return candidateInventory(asset).entries;
  }

  function model(asset, candidate) {
    const state = read(asset);
    if (!candidate) return state;
    return { ...state, flex: candidate.flex, rules: { ...state.rules, [candidate.mode]: candidate.rules } };
  }

  root.MISStrategy = { normalizedWeights, rulesFor, read, save, model, record, candidates, candidateInventory, ranked, eligibleInSample, observationRows, readResearchReports };
})(globalThis);
