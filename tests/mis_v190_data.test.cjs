const assert = require('node:assert/strict');
const { test } = require('node:test');
const data = require('../mis_v190_data.js');
const { calculateMFI } = require('../mis_indicators.js');
const DAY = 86400000;
const monday = Date.UTC(2026, 10, 23);

test('weekly fear uses distinct observations actually available at the cutoff', () => {
  const rows = Array.from({ length: 7 }, (_, index) => ({
    day: monday + index * DAY, observedAt: monday + index * DAY + 60000, value: 10 + index
  }));
  assert.equal(data.weeklyFear(rows, monday + 7 * DAY).value, 13);
  assert.equal(data.weeklyFear(rows, monday + DAY + 60000, true).value, 10.5);
  assert.equal(data.weeklyFear(rows, monday + DAY + 59999, true).value, null);
  assert.equal(data.weeklyFear([...rows,{...rows[0],value:99}], monday + 7 * DAY).value, null);
  assert.equal(data.weeklyFear(rows.map(row => ({ ...row, observedAt: undefined })),monday + 7 * DAY).value,null);
  assert.equal(data.weeklyFear(rows.map(row => ({ ...row, observedAt: monday + 8 * DAY })),monday + 7 * DAY).value,null);
});

test('MFI preserves real zero volume and resets warm-up across a gap or venue change', () => {
  const bars = [1,2,3,4,5,6,7].map((close,index) => ({ t:monday+index*DAY,h:close,l:close,c:close,
    v:index === 1 ? 0 : 1, volumeSource:index<4?'OKX BTC/USDT':'new' }));
  assert.deepEqual(data.mfiSeries(bars,'1D',2,calculateMFI),[null,null,100,100,null,null,100]);
  bars[2].v = null;
  assert.deepEqual(data.mfiSeries(bars,'1D',2,calculateMFI),[null,null,null,null,null,null,100]);
  assert.equal(data.withVolume([{ t:monday,n:7 }],bars,'1W')[0].v,null);
});

test('provisional BUY is conditional for unknown position and withdraws on stale, future, or failed input', () => {
  const market = {consistent:true,complete:true,quoteAt:monday,candleAt:monday,price:90};
  const base = { signal:{score:80,valid:true}, market, now:monday,
    rules:{buy:[{pct:30},{pct:70,drop:10}]} };
  assert.deepEqual(data.liveDecision(base),{state:'conditional',leg:1,pct:30});
  assert.equal(data.liveDecision({...base,now:monday+300001}).state,'missing');
  assert.equal(data.liveDecision({...base,now:monday-1}).state,'missing');
  assert.equal(data.liveDecision({...base,signal:{score:71,valid:false}}).state,'wait');
  assert.deepEqual(data.liveDecision({...base,position:{filled:1,entry:100,asOf:monday}}),
    {state:'buy',leg:2,pct:70});
  assert.equal(data.liveDecision({...base,position:{filled:1,asOf:monday}}).state,'wait');
});
