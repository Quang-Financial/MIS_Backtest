const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function setup() {
  const storage = {
    getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; },
    setItem(key, value) { this[key] = String(value); },
  };
  const ctx = vm.createContext({ localStorage: storage, structuredClone, crypto, CustomEvent,
    dispatchEvent() {} });
  vm.runInContext('window = globalThis; window.parent = window;', ctx);
  for (const name of ['ces_engine', 'ces_config', 'ces_dynamic', 'ces_shared', 'ces_auto_core', 'mis_strategy']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name + '.js'), 'utf8'), ctx);
  }
  return { storage, strategy: ctx.MISStrategy };
}

test('migration retains legacy scoring and deterministic enabled weights', () => {
  const { storage, strategy } = setup();
  const original = strategy.read('BTC');
  assert.equal(original.flex.dynamic[0].type, 'legacy');
  assert.ok(original.flex.dynamic[0].points.length > 1);
  const rows = original.flex.dynamic.slice(0, 3).map(row => ({ ...row, enabled: true, weight: 10 }));
  assert.deepEqual(Array.from(strategy.normalizedWeights(rows)), [33.34, 33.33, 33.33]);
  rows[1].enabled = false;
  assert.deepEqual(Array.from(strategy.normalizedWeights(rows)), [50, 0, 50]);
  assert.equal(rows[1].weight, 10);
  assert.throws(() => strategy.normalizedWeights(rows.map(row => ({ ...row, enabled: false }))));
  const saved = strategy.save('BTC', original);
  assert.equal(strategy.read('BTC').revision, saved.revision);
  assert.equal(strategy.read('ETH').revision, undefined);
  assert.equal(storage.getItem('mis-ces-dynamic-v150'), null);
});

test('buy residual and trailing allocation preserve engine rules', () => {
  const { strategy } = setup();
  const { rules, trailingAllocation } = strategy.rulesFor('B', {
    buy: [{ drop: 0, pct: 15 }, { drop: 10, pct: 25 }, { drop: 20, pct: 4 }],
    sell: [{ gain: 50, pct: 15 }, { gain: 100, pct: 25 }],
    trail: 12,
  });
  assert.equal(rules.buy[2].pct, 60);
  assert.equal(trailingAllocation, 60);
  assert.equal(rules.trail, 12);
  rules.sell[0].pct = 95;
  assert.throws(() => strategy.rulesFor('B', rules));
});

test('ranking is risk-filtered, capped, immutable and scoped to asset and run', () => {
  const { strategy } = setup();
  const { flex, rules } = strategy.read('BTC');
  const row = index => ({ roi: 50 - index, cagr: 5, mdd: -10, mae: -5, flex, rules: rules.A,
    status: 'pass', oosStatus: 'Đạt giới hạn', trades: [{ date: '2020-01-01', action: 'BUY', price: 3, qty: index }] });
  const results = Array.from({ length: 40 }, (_, i) => row(i));
  results[0].status = 'MAE';
  for (const candidate of results) candidate.oosStatus = 'Không đạt';
  const report = { coin: 'BTC', mode: 'A', results, provenance: { runId: 'run-1', snapshotId: 's' } };
  strategy.record(report);
  const candidates = strategy.candidates('BTC');
  assert.equal(candidates.length, 20);
  assert.equal(candidates[0].roi, 49);
  assert.equal(strategy.eligibleInSample(report).length, 39);
  report.results[1].roi = 999;
  strategy.record(report);
  assert.equal(strategy.candidates('BTC')[0].roi, 49);
  assert.equal(strategy.candidates('ETH').length, 0);
  strategy.record({ ...report, provenance: { ...report.provenance, runId: 'run-2' }, partial: true });
  assert.equal(strategy.candidates('BTC').length, 20);
});

test('missing, rejected and legacy runs leave distinct storage evidence', () => {
  const { storage, strategy } = setup();
  const root = 'mis-strategy-v181:run:';
  const btc = root + 'BTC:';
  const newBtc = 'mis-strategy-v190:run:BTC:';
  const { flex, rules } = strategy.read('BTC');
  const eligible = { flex, rules: rules.A, status: 'pass', oosStatus: 'Đạt giới hạn',
    trades: [{ date: '2020-01-01', action: 'BUY', price: 3, qty: 1 }] };
  const report = { coin: 'BTC', mode: 'A', results: [eligible], provenance: { runId: 'partial' } };

  strategy.record({ ...report, partial: true });
  strategy.record({ ...report, coin: 'ETH', partial: false });
  assert.equal(Object.keys(storage).filter(key => key.startsWith(btc)).length, 0);
  assert.equal(strategy.candidates('BTC').length, 0);
  assert.equal(strategy.candidates('ETH').length, 1);

  strategy.record({ ...report, provenance: { runId: 'rejected' },
    results: [{ ...eligible, status: 'MAE', oosStatus: 'Không đạt' }] });
  assert.equal(JSON.parse(storage.getItem(newBtc + 'A:rejected')).rows.length, 0);
  assert.equal(strategy.candidates('BTC').length, 0);

  storage.setItem(btc + 'A:legacy', JSON.stringify({ recordedAt: 0, rows: [{ id: 'legacy:0',
    runId: 'legacy', mode: 'A', rank: 1, flex, rules: rules.A }] }));
  const [legacy] = strategy.candidates('BTC');
  assert.equal(legacy.id, 'legacy:0');
  assert.equal(legacy.inSample, undefined);
});

test('view goal reranks full saved results, preserves IDs and excludes a missing metric', () => {
  const { strategy } = setup();
  const { flex, rules } = strategy.read('BTC');
  const results = Array.from({length: 33}, (_, index) => ({
    roi: 100-index, mdd: -(40-index), cagr: index || null, mae: -6,
    flex, rules:rules.A, status:'pass', candidateOrdinal: index, outOfSample:{roi:33-index}
  }));
  const report = { coin:'BTC', mode:'A', partial:false, results, searchGoal:'roi',
    provenance:{runId:'full',indicatorSchema:2} };
  assert.equal(strategy.ranked(report)[0],results[0]);
  strategy.setViewGoal(report,'mdd');
  assert.equal(strategy.ranked(report)[0],results[32]);
  assert.equal(strategy.observationRows(report)[0].id,'full:is:32');
  strategy.setViewGoal(report,'cagr');
  assert.equal(strategy.ranking(report).missing,1);
  assert.equal(strategy.candidateId(report,results[32]),'full:is:32');
  assert.equal(report.searchGoal,'roi');
  assert.equal(report.results[0],results[0]);
});

test('active copy excludes legacy daily RSI, upgrades Fear frame and rejects MFI above 15%', () => {
  const { strategy } = setup();
  const original = strategy.read('BTC');
  const copy = strategy.active('BTC');
  assert.ok(original.flex.dynamic.some(row => row.id==='daily'));
  assert.ok(!copy.flex.dynamic.some(row => row.id==='daily'));
  assert.equal(copy.flex.dynamic.find(row => row.id==='fear').tf,'1W');
  const other = { ...copy.flex.dynamic[0],weight:85 };
  const mfi = { type:'MFI',tf:'1W',p:14,q:20,s:9,window:1,limit:20,op:'le',weight:15,enabled:true };
  assert.deepEqual(Array.from(strategy.normalizedWeights([other,mfi])), [85,15]);
  assert.throws(() => strategy.normalizedWeights([other,{...mfi,weight:16}]), /15%/);
});


test('draft copy-on-write retains divergent V1.8.2 data and keeps modern selection tied to its revision', () => {
  const { storage, strategy } = setup();
  const legacy = strategy.read('BTC');
  const legacyRaw = JSON.stringify(legacy);
  storage.setItem('mis-strategy-v181:BTC', legacyRaw);
  storage.setItem('mis-v181-observation:BTC', 'legacy-choice');
  assert.equal(strategy.selection('BTC'), 'legacy-choice');
  assert.equal(storage.getItem('mis-strategy-v190:BTC'), null);
  const originalSet = storage.setItem;
  storage.setItem = () => { throw Error('Quota exceeded'); };
  assert.throws(() => strategy.save('BTC', strategy.active('BTC')), /Quota/);
  assert.equal(strategy.selection('BTC'), 'legacy-choice');
  assert.equal(storage.getItem('mis-strategy-v181:BTC'), legacyRaw);
  storage.setItem = originalSet;
  const modern = strategy.save('BTC', strategy.active('BTC'));
  assert.equal(strategy.selection('BTC'), '');
  strategy.select('BTC', 'v190-choice');
  assert.equal(strategy.selection('BTC'), 'v190-choice');
  const divergent = JSON.stringify({...legacy, revision:'legacy-rollback-edit'});
  storage.setItem('mis-strategy-v181:BTC', divergent);
  assert.equal(strategy.read('BTC').revision, modern.revision);
  assert.equal(storage.getItem('mis-v181-observation:BTC'), 'legacy-choice');
  assert.equal(storage.getItem('mis-strategy-v181:BTC'), divergent);
});
