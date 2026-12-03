(function (root) {
  'use strict';
  const key = 'mis-strategy-v190';
  const legacyKey = 'mis-strategy-v181';
  const draftKey = asset => key + ':' + asset;
  const selectionKey = asset => 'mis-v190-observation:' + asset;

  function selection(asset) {
    const draft = localStorage.getItem(draftKey(asset));
    const revision = draft === null ? null : JSON.parse(draft).revision;
    const value = localStorage.getItem(selectionKey(asset));
    if (value !== null) {
      const saved = JSON.parse(value);
      return saved.revision === revision ? saved.id : '';
    }
    return draft === null ? localStorage.getItem('mis-v181-observation:' + asset) : '';
  }

  function select(asset, id) {
    const draft = localStorage.getItem(draftKey(asset));
    const revision = draft === null ? null : JSON.parse(draft).revision;
    localStorage.setItem(selectionKey(asset), JSON.stringify({ revision, id }));
  }
  const copy = value => structuredClone(value);

  function normalizedWeights(rows, v2 = false) {
    const total = root.CESDynamic.validate(rows, !v2);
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
    const stored = JSON.parse(localStorage.getItem(draftKey(asset)) ??
      localStorage.getItem(legacyKey + ':' + asset) ?? 'null');
    if (stored) return stored;
    const legacyRules = JSON.parse(localStorage.getItem('mis-ces-trading-rules-v139') || '{}') || {};
    return {
      schema: 1,
      flex: CESShared.load(),
      rules: Object.fromEntries(['A', 'B'].map(mode => [mode, rulesFor(mode, legacyRules[mode]).rules])),
    };
  }

  function activeFlex(flex) {
    const result = copy(flex);
    if (result.strategyVersion === 2) return result;
    result.indicatorSchema = 2;
    result.dynamic = result.dynamic.filter(row =>
      !(row.type === 'legacy' && row.id === 'daily') &&
      !(['RSI', 'RSI/SMA'].includes(row.type) && row.tf === '1D'))
      .map(row => row.type === 'legacy' && row.id === 'fear'
        ? { ...row, type: 'Fear', tf: '1W', p: 14, q: 20, s: 9, window: 1,
          op: 'le', limit: row.hardMax ?? row.points?.[0]?.[0] ?? 20 }
        : row.type === 'Fear' ? { ...row, tf: '1W' } : row);
    return result;
  }

  function draftV2(asset) {
    const saved = localStorage.getItem('mis-v200-draft:' + asset);
    if (saved) return JSON.parse(saved);
    return adaptV2(read(asset));
  }

  function adaptV2(state) {
    const flex = activeFlex(state.flex);
    if (flex.strategyVersion===2) return {...state,flex};
    const hardFilters = [
      {id:'btc-dd',type:'drawdown',limit:Math.max(40, flex.btcDrawdown),enabled:true},
      {id:'ema200',type:'ema',enabled:true},
      ...flex.dynamic.filter(row => row.hard).map(row =>
        ({id:'hard-'+row.id,type:'indicator',indicatorId:row.id,enabled:row.enabled})),
    ];
    return {...state,flex:{...flex,strategyVersion:2,hardFilters,
      dynamic:flex.dynamic.map(row=>({...row,hard:false}))}};
  }

  function saveV2(asset, state) {
    root.CESDynamic.validateV2(state.flex);
    const rules = Object.fromEntries(['A','B'].map(mode=>[mode,rulesFor(mode,state.rules[mode]).rules]));
    const draft = {flex:copy(state.flex),rules};
    if (['A','B'].includes(state.mode)) draft.mode = state.mode;
    if (state.provenance) draft.provenance = copy(state.provenance);
    localStorage.setItem('mis-v200-draft:' + asset, JSON.stringify(draft));
    return draft;
  }

  function active(asset, candidate) {
    const state = model(asset, candidate);
    return { ...state, flex: activeFlex(state.flex) };
  }

  function save(asset, draft) {
    if (draft.flex.strategyVersion === 2) {
      const provenance = draft.provenance && {...draft.provenance, edited:true};
      const saved = saveV2(asset, {...draft,provenance});
      root.MISV200?.notifyDraft({coin:asset, rulesChanged:true});
      return saved;
    }
    const flex = copy(draft.flex);
    for (const row of flex.dynamic) {
      root.CESDynamic.validate([{ ...row, enabled: true, weight: 1 }], false);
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
    // A single atomic write commits the draft. A selection from an older
    // revision becomes inactive without any write to a V1.8.2 key.
    localStorage.setItem(draftKey(asset), JSON.stringify(state));
    const host = window.parent;
    host.dispatchEvent(new host.CustomEvent('mis-strategy-change', { detail: { asset } }));
    return state;
  }

  const runPrefix = asset => key + ':run:' + asset + ':';

  function eligibleInSample(report) {
    return report.partial ? [] : report.results.filter(row => row.status === 'pass');
  }

  const viewGoals = ['roi', 'cagr', 'mdd', 'mae'];

  function candidateId(report, row) {
    return report.provenance.runId + ':is:' +
      (row.candidateOrdinal ?? eligibleInSample(report).indexOf(row));
  }

  const viewKey = report => (report.v200 ? 'mis-v200-view:' : 'mis-v190-view:') + report.provenance.runId;

  function viewGoal(report) {
    if (!report?.provenance?.runId) return 'roi';
    const value = localStorage.getItem(viewKey(report));
    return viewGoals.includes(value) ? value : 'roi';
  }

  function setViewGoal(report, goal) {
    if (!viewGoals.includes(goal)) throw Error('Mục tiêu xếp hạng không hợp lệ.');
    localStorage.setItem(viewKey(report), goal);
    const host = window.parent;
    host.dispatchEvent(new host.CustomEvent('mis-ranking-view', { detail: { asset: report.coin } }));
  }

  function ranking(report) {
    const goal = viewGoal(report);
    const rows = eligibleInSample(report);
    const metric = row => ['mdd', 'mae'].includes(goal) ? -Math.abs(row[goal]) : row[goal];
    const valid = rows.map((row, index) => ({ row, ordinal: row.candidateOrdinal ?? index }))
      .filter(({ row }) => Number.isFinite(row[goal]));
    valid.sort((a, b) => metric(b.row) - metric(a.row) || a.ordinal - b.ordinal);
    return { rows: valid.map(({ row }) => row), missing: rows.length - valid.length, goal };
  }

  function ranked(report) {
    return ranking(report).rows.slice(0, 20);
  }

  function observationRows(report, includeUnranked = false) {
    const { mode, provenance, from, to } = report;
    const inSample = report.audit?.periods?.inSample;
    const rankedRows = ranking(report).rows;
    const included = includeUnranked ? eligibleInSample(report) : rankedRows;
    const ranks = new Map(rankedRows.map((row, index) => [row, index + 1]));
    const ordinals = new Map(eligibleInSample(report).map((row, index) => [row, index]));
    return included.map(row => ({
      flex: row.flex, rules: row.rules, roi: row.roi, cagr: row.cagr, mdd: row.mdd, mae: row.mae,
      mode, inSample, from, to, single: report.v200 === 'single', v200: Boolean(report.v200), historical: !provenance.indicatorSchema,
      capital: report.capital, fee: report.fee, slippage: report.slippage,
      inputMode: provenance.inputMode, rank: ranks.get(row) ?? null,
      id: provenance.runId + ':is:' + (row.candidateOrdinal ?? ordinals.get(row)),
      runId: provenance.runId, snapshotId: provenance.snapshotId,
    }));
  }

  function record(report) {
    if (report.partial) return;
    const { coin, mode, provenance } = report;
    const id = runPrefix(coin) + mode + ':' + provenance.runId;
    if (localStorage.getItem(id) === null) {
      localStorage.setItem(id, JSON.stringify({ recordedAt: Date.now(), rows: observationRows(report, !provenance.indicatorSchema).slice(0, 20) }));
    }
    window.dispatchEvent(new CustomEvent('mis-strategy-change', { detail: { asset: coin, source: 'ranking' } }));
  }

  async function readResearchReports(coin, selectedRun = null) {
    return withResearchReports('readonly', async store => {
      const latestPromise = readResearchPointer(store, 'auto-asset:' + coin, 'auto-latest');
      const selectedPromise = selectedRun ? readResearchRecord(store, 'auto-run:' + selectedRun) : undefined;
      const [latest, selected, ...modeReports] = await Promise.all([
        latestPromise, selectedPromise,
        ...['A','B'].map(mode => readResearchPointer(store, 'auto-mode:' + coin + ':' + mode))
      ]);
      const compatible = report => report?.coin === coin && !report.partial && typeof report.provenance?.runId === 'string' &&
        Array.isArray(report.results) && ['A', 'B'].includes(report.mode);
      return {
        latest: compatible(latest) ? latest : undefined,
        selected: compatible(selected) ? selected : undefined,
        byMode: Object.fromEntries(modeReports.filter(compatible).map(report=>[report.mode,report])),
        unrecognized: Boolean(latest && !compatible(latest)),
      };
    });
  }

  function candidateInventory(asset) {
    const runIds = new Set();
    const keys = Object.keys(localStorage);
    const runs = [key, legacyKey].flatMap(prefix => {
      const assetPrefix = prefix + ':run:' + asset + ':';
      return keys.filter(id => id.startsWith(assetPrefix)).filter(id => {
        const suffix = id.slice(assetPrefix.length);
        if (runIds.has(suffix)) return false;
        runIds.add(suffix);
        return true;
      });
    }).map(id => {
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

  root.MISStrategy = { normalizedWeights, rulesFor, read, save, model, record, candidates, candidateInventory, ranked, eligibleInSample, selection, select, observationRows, readResearchReports, active, activeFlex, adaptV2, draftV2, saveV2, ranking, candidateId, viewGoal, setViewGoal, viewGoals };
})(globalThis);
