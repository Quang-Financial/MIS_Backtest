const assert = require('node:assert/strict');
const { createHash, webcrypto } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { gunzipSync } = require('node:zlib');
const vm = require('node:vm');

const candidate = resolve(__dirname, '..');
const baseline = process.argv[2];
assert.ok(baseline, 'Pass the pinned V1.7.0 baseline checkout');
const files = [
  'ces_engine.js', 'ces_dynamic.js', 'ces_auto_core.js', 'ces_library.js',
  'ces_research164.js', 'ces_robust165.js', 'ces_history166.js', 'ces_optimizer_data.js',
];
const load = root => {
  const runtime = vm.createContext({ setTimeout, TextEncoder, crypto: webcrypto });
  runtime.window = runtime;
  for (const file of files) {
    vm.runInContext(readFileSync(join(root, file), 'utf8'), runtime, { filename: file });
  }
  return runtime;
};
const fixture = file => JSON.parse(gunzipSync(readFileSync(join(__dirname, 'fixtures', file))));
const btc = fixture('btcusd-bitstamp.json.gz').bars;
const fear = new Map(fixture('fear-alternative-me.json.gz').data.map(row => [
  new Date(Number(row.timestamp) * 1000).toISOString().slice(0, 10), Number(row.value),
]));
const options = { to: '2026-11-24', capital: 10000, fee: .1, slippage: .05, mdd: 30, mae: 25 };
const end = Date.parse(options.to);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function evaluate(runtime, asset, bars) {
  let aligned;
  try {
    aligned = runtime.alignSignalData(asset, bars, btc);
  } catch (error) {
    if (asset !== 'SUI') throw error;
    return { snapshotError: error.message };
  }
  const { signals } = runtime.CESDynamic.signals(aligned.a, aligned.b, fear, {
    flex: runtime.CESLibrary.RA01.flex,
  });
  const result = { weeks: signals.size, signalHash: hash([...signals]) };
  let snapshot;
  try {
    snapshot = await runtime.researchSnapshot(asset, bars, btc, fear, end);
  } catch (error) {
    return { ...result, snapshotError: error.message };
  }
  const report = await runtime.CESHistory.run(snapshot.a, options, undefined, undefined, snapshot.b);
  return { ...result, snapshotId: snapshot.snapshotId, rows: report.rows.length, reportHash: hash(report.rows) };
}

(async () => {
  const before = load(baseline);
  const after = load(candidate);
  for (const asset of ['BTC', 'ETH', 'SOL', 'AVAX', 'LINK', 'BNB', 'OKB', 'SUI']) {
    const bars = asset === 'BTC' ? btc : fixture(asset.toLowerCase() + '-okx-2026-11-24.json.gz').bars;
    const prior = await evaluate(before, asset, bars);
    const current = await evaluate(after, asset, bars);
    assert.deepEqual(current, prior, asset);
    if (asset === 'SUI') assert.match(current.snapshotError, /185.*200/);
    else {
      assert.ok(current.weeks > 0, asset);
      assert.equal(current.rows, 20, asset);
    }
    console.log(JSON.stringify({ asset, identical: true, ...current }));
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
