const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const binary = require('@sparticuz/chromium');
const { setup, clock, dayMs, market } = require('./v180-browser.cjs');

const origin = process.env.MIS_TEST_ORIGIN || 'http://127.0.0.1:8765';
const output = process.env.MIS_CES_DISPLAY_EVIDENCE;
const before = process.env.MIS_CES_DISPLAY_BASELINE === '1';
const week = Date.UTC(2026, 10, 23);
const price = market.BTC.at(-1).c;

const cases = [
  { name:'confirmed-known', confirmed:12, live:null, score:[100,80] },
  { name:'live-known', confirmed:null, live:12, score:[80,100] },
  { name:'both-missing', confirmed:null, live:null, score:[80,80] },
  { name:'restored', confirmed:12, live:12, score:[100,100] },
  { name:'fear-fails', confirmed:60, live:60, score:[80,80] },
  { name:'zero-weight-with-filter', weight:0, filter:true, score:[100,100] },
  { name:'zero-weight-without-filter', weight:0, score:[100,100] },
  { name:'disabled-fear', disabled:true, score:[100,100] },
  { name:'other-indicator-missing', otherMissing:true, score:[null,null] },
  { name:'only-fear-weighted', onlyFear:true, score:[null,null] },
  { name:'stale-live', staleLive:true, score:[80,null] },
  { name:'stale-confirmed', staleConfirmed:true, score:[null,80] },
  { name:'positive-coverage-zero-points', rsiFails:true, score:[0,0] },
  { name:'original-relative-weights', narrowWeights:true, score:[80,80] },
  { name:'missing-with-filter', filter:true, score:[80,80] },
  { name:'unverified-fear', confirmed:12, live:12, unverified:true, score:[80,80] },
];

async function loadMarket(page, sample) {
  await page.route('https://www.okx.com/api/v5/market/candles?*', route => route.fulfill({
    json:{code:'0',data:[[week,price-4,price+10,price-10,price,850,0,0,0].map(String)]}
  }));
  if (sample.staleLive) {
    await page.route('https://www.okx.com/api/v5/market/ticker?*', route => route.fulfill({
      json:{code:'0',data:[{last:String(price),ts:String(clock-300001)}]}
    }));
  }
  if (sample.staleConfirmed) {
    // The test sends a contiguous but stale historical data series.
    await page.route('https://www.okx.com/api/v5/market/history-candles?*', route => {
      const after = +new URL(route.request().url()).searchParams.get('after') || Infinity;
      const bars = market.BTC.filter(row=>row.t<after && row.t<week-2*dayMs).slice(-100).reverse();
      return route.fulfill({json:{code:'0',data:bars.map(row=>
        [row.t,row.o,row.h,row.l,row.c,100,0,0,1].map(String))}});
    });
  }
}

async function seed(page, sample) {
  return page.evaluate(({sample, week, dayMs}) => {
    const coin='BTC';
    const draft=MISStrategy.draftV2(coin);
    const row={enabled:true,p:14,q:20,s:9,window:1};
    draft.flex.threshold=75;
    draft.flex.dynamic=[
      {...row,id:'rsi-test',type:'RSI',tf:'1W',op:sample.rsiFails?'ge':'le',limit:100,
        weight:sample.narrowWeights?40:sample.onlyFear?0:sample.otherMissing?70:80},
      {...row,id:'fear',type:'Fear',tf:'1W',op:'le',limit:25,weight:sample.narrowWeights?10:(sample.weight??20),
        enabled:!sample.disabled},
      ...(sample.otherMissing?[{...row,id:'missing-mfi',type:'MFI',tf:'1M',op:'le',limit:100,p:500,weight:10}]:[]),
    ];
    draft.flex.hardFilters=sample.filter ? [{id:'fear-gate',type:'indicator',indicatorId:'fear',enabled:true}] : [];
    // Seed an isolated Overview configuration. App signals and decisions use their normal entry points.
    const key='mis-strategy-v190:'+coin;
    const initial=JSON.stringify(draft);
    localStorage.setItem(key,initial);
    const originalFear=fearDaily;
    window.fearDaily=async (observed,announce,capture)=>{
      const values=await originalFear(observed,announce,capture);
      const observations=[];
      const source=window.misDisplayFearFixture;
      for (const [offset,value,days] of [[-7,source.confirmed,7],[0,source.live,3]]) {
        if (!Number.isFinite(value)) continue;
        for (let index=0;index<days;index++) {
          const day=week+(offset+index)*dayMs;
          // Explicit simulated observation chronology, confined to this browser test.
          observations.push({day,value,observedAt:source.unverified?Date.now()+1:day+3600000});
        }
      }
      if (capture) capture.splice(0,capture.length,...observations);
      return values;
    };
    window.misDisplayFearFixture=sample;
    const originalSignals=CESDynamic.signals;
    window.misDisplaySignals={};
    CESDynamic.signals=(asset,btc,fear,cfg)=>{
      const data=originalSignals(asset,btc,fear,cfg);
      const signal=[...data.signals.values()].at(-1);
      if (signal) window.misDisplaySignals[cfg.provisional?'live':'confirmed']={
        score:signal.score,valid:signal.valid,details:signal.details,filters:signal.filters,reason:signal.reason
      };
      return data;
    };
    return {key,initial};
  },{sample,week,dayMs});
}

const isPartial = signal => signal?.score == null &&
  signal?.details.some(row=>row.type==='Fear' && row.enabled && row.weight>0 && row.pass==null);

async function run(browser, sample, width) {
  const mobile=width===390;
  const context=await browser.newContext({ viewport:{width,height:mobile?844:1000},
    isMobile:mobile,hasTouch:mobile,serviceWorkers:'block' });
  try {
    await setup(context);
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await loadMarket(page,sample);
    await page.goto(origin+'/#research');
    const {key,initial}=await seed(page,sample);
    await page.locator('#workspace-nav a[href="#overview"]').click();
    await page.waitForFunction(()=>Boolean(document.querySelector('#overview-identity')?.title) &&
      !document.querySelector('#overview-refresh').disabled);
    if (!sample.staleLive) await page.waitForFunction(()=>Boolean(window.misDisplaySignals.live));
    const row=await page.evaluate(async key=>{
      const get=id=>document.querySelector('#overview-'+id);
      const cards=['score','live-ces'].map(id=>{
        const node=get(id);
        const card=node.parentElement;
        const note=card.querySelector('.overview-ces-partial');
        return {value:node.textContent,partial:card.hasAttribute('data-partial'),
          note:note && !note.hidden?note.textContent:null};
      });
      const world={};
      for(const id of ['decision','gate-score','hard-gates','readiness','hypothesis-result','gap','missing','next','allocation']) {
        world[id]=get(id).textContent;
      }
      return {cards,world,signals:window.misDisplaySignals,
        stored:localStorage.getItem(key),journal:await MISV200Journal.read('BTC'),
        fits:document.documentElement.scrollWidth<=innerWidth &&
          [...document.querySelectorAll('.overview-ces-pair .overview-score')].every(
            card=>card.scrollWidth<=card.clientWidth+1)};
    },key);
    const actualSamples=[row.signals.confirmed,row.signals.live];
    const desired=sample.score.map((score,index)=>before ?
      (actualSamples[index]?.score ?? null) : score);
    assert.deepEqual(row.cards.map(card=>card.value),
      desired.map(score=>(score===null?'N/A':String(score))+' / 100'),sample.name);
    row.cards.forEach((card,index)=>{
      const partial=!before && sample.score[index]!=null && isPartial(actualSamples[index]);
      assert.equal(card.partial,partial,sample.name);
      if(partial) {
        assert.match(card.note,/Thiếu Fear · CES tạm tính/);
        assert.match(card.note,/Độ phủ 80% · Fear N\/A · Đóng góp 0 điểm/);
        assert.equal(actualSamples[index].valid,false);
        assert.equal(actualSamples[index].score,null);
      } else {
        assert.equal(card.note,null);
      }
    });
    if (sample.filter && sample.confirmed==null) assert.match(row.world['hard-gates'],/Fear.*Chờ dữ liệu/);
    if (sample.name==='both-missing' || sample.name==='missing-with-filter') {
      assert.doesNotMatch(row.world.decision,/BUY/);
      assert.match(row.world['gate-score'],/Chờ dữ liệu/);
      assert.equal(row.world.readiness,'N/A');
      assert.equal(row.world.gap,'Còn thiếu điểm: —');
    }
    if (sample.name==='fear-fails') {
      assert.ok(actualSamples.every(signal=>signal.details.find(detail=>detail.type==='Fear').pass===false));
      assert.ok(actualSamples.every(signal=>signal.details.find(detail=>detail.type==='Fear').points===0));
    }
    assert.equal(row.stored,initial);
    assert.equal(row.journal.runs.length,0);
    assert.equal(row.fits,true,sample.name);
    assert.deepEqual(errors,[]);
    if (output && (!before && (sample.name==='both-missing' || sample.name==='restored'))){
      await page.locator('.overview-action-grid').screenshot({
        path:path.join(output,sample.name+'-'+width+'.png'),animations:'disabled'
      });
    }
    let recovery;
    if(sample.name==='both-missing'){
      await page.evaluate(()=>{window.misDisplayFearFixture={confirmed:12,live:12};});
      await page.locator('#overview-refresh').click();
      await page.waitForFunction(()=>['overview-score','overview-live-ces'].every(id=>{
        const node=document.getElementById(id);
        return node.textContent==='100 / 100' && !node.parentElement.hasAttribute('data-partial');
      }));
      recovery=await page.locator('#overview-score, #overview-live-ces').allTextContents();
      assert.equal(await page.locator('.overview-ces-partial:visible').count(),0);
    }
    console.log(JSON.stringify({case:sample.name,width,cards:row.cards,signals:row.signals,world:row.world,
      recovery,fit:row.fits,storageUnchanged:true}));
  } finally {
    await context.close();
  }
}

(async()=>{
  if (output) await fs.mkdir(output,{recursive:true});
  const browser=await chromium.launch({args:binary.args.filter(arg=>arg!=="--single-process"),executablePath:await binary.executablePath()});
  try {
    for (const sample of cases) await run(browser,sample,1536);
    for (const sample of cases.slice(0,4)) await run(browser,sample,390);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
