const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const binary = require('@sparticuz/chromium');
const { setup, clock, dayMs, market } = require('./v180-browser.cjs');

const origin = 'http://127.0.0.1:8765';
const week = Date.UTC(2026, 10, 23);
const quote = market.BTC.at(-1).c;
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json' };
const texts = (page, ids) => Promise.all(ids.map(id=>page.locator('#overview-'+id).textContent()));

async function open(browser, sample, width) {
  const context = await browser.newContext({viewport:{width,height:850},hasTouch:width===390,serviceWorkers:'block'});
  await setup(context);
  await context.route(origin+'/**', route => {
    const pathname = new URL(route.request().url()).pathname;
    const file = path.join(__dirname,'..',pathname==='/'?'index.html':path.basename(pathname));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.abort();
    return route.fulfill({path:file,contentType:mime[path.extname(file)]});
  });
  const provider = [];
  for(let i=0;i<(sample.official?7:sample.empty?0:6);i++){
    provider.push({timestamp:String((week-(7-i)*dayMs)/1000),value:'35'});
  }
  if(sample.conflict)provider.push({...provider[0],value:'36'});
  for(let i=0;i<(sample.official?3:1);i++){
    provider.push({timestamp:String((week+i*dayMs)/1000),value:'14'});
  }
  await context.route('https://api.alternative.me/fng/**',r=>r.fulfill({json:{data:provider}}));
  await context.route('https://www.okx.com/api/v5/market/candles?*',r=>r.fulfill({
    json:{code:'0',data:[[week,quote,quote+10,quote-10,quote,850,0,0,0].map(String)]}
  }));
  if (sample.stale) await context.route('https://www.okx.com/api/v5/market/history-candles?*', r=>{
    const after=+new URL(r.request().url()).searchParams.get('after')||Infinity;
    const data=market.BTC.filter(row=>row.t<after&&row.t<week-8*dayMs).slice(-100).reverse()
      .map(row=>[row.t,row.o,row.h,row.l,row.c,100,0,0,1].map(String));
    return r.fulfill({json:{code:'0',data}});
  });
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/#research');
  await page.evaluate(async ({sample,week})=>{
    const draft=MISStrategy.draftV2('BTC');
    const row={enabled:true,p:14,q:20,s:9,window:1,tf:'1W',op:'le'};
    draft.flex.threshold=60;
    draft.flex.dynamic=[
      {...row,id:'rsi',type:'RSI',limit:100,weight:35.59},
      {...row,id:'mfi',type:'MFI',limit:100,weight:13,tf:sample.missingMfi?'1M':'1W',p:sample.missingMfi?500:14},
      {...row,id:'fear',type:'Fear',limit:sample.fearPass?40:20,weight:51.41,enabled:!sample.noFear},
    ];
    draft.flex.hardFilters=[
      {id:'dd',type:'drawdown',limit:45,enabled:true},
      {id:'ema',type:'ema',enabled:true},
      {id:'mfi-gate',type:'indicator',indicatorId:'mfi',enabled:true},
      ...(!sample.noFear?[{id:'fear-gate',type:'indicator',indicatorId:'fear',enabled:true}]:[]),
    ];
    localStorage.setItem('mis-strategy-v190:BTC',JSON.stringify(draft));
    if(sample.official){
      const originalFear=fearDaily;
      window.fearDaily=async (observed,announce,capture,display)=>{
        const result=await originalFear(observed,announce,capture,display);
        for(const row of capture??[]) if(row.day<week)row.observedAt=week;
        return result;
      };
    }
    const original=CESDynamic.signals;
    window.official=[];
    CESDynamic.signals=(series,btc,fear,cfg)=>{
      const result=original(series,btc,fear,cfg);
      const signal=[...result.signals.values()].at(-1);
      if(signal){
        // Fix the two market conditions while retaining the real CES and Fear evaluation.
        signal.btcDD=-48;
        signal.ema200=signal.close*1.1;
        for(const gate of signal.filters)if(['drawdown','ema'].includes(gate.type))gate.pass=true;
        signal.valid=Number.isFinite(signal.score)&&signal.score>=cfg.flex.threshold&&signal.filters.every(row=>row.pass===true);
        window.official.push({live:!!cfg.provisional,score:signal.score,valid:signal.valid});
      }
      return result;
    };
    if(sample.switch){
      const single={status:'pass',roi:25,cagr:5,mdd:-12,mae:-18,flex:draft.flex,rules:draft.rules.A};
      const top={...single,roi:30,flex:{...draft.flex,dynamic:draft.flex.dynamic.map(row=>
        row.id==='fear'?{...row,limit:40}:row)}};
      const snapshot={snapshotId:'fixture-overview-sync'};
      const report=(v200,results)=>({coin:'BTC',mode:'A',v200,partial:false,results,
        provenance:{snapshotId:snapshot.snapshotId,runId:'fixture-'+v200,indicatorSchema:2}});
      await MISV200Journal.save(report('single',[single]),snapshot);
      await MISV200Journal.save(report('auto',[top,single]),snapshot);
      await MISV200Journal.select('BTC',null,'fixture-single');
    }
  },{sample,week});
  await page.locator('#workspace-nav a[href="#overview"]').click();
  await page.locator('#overview-identity[title]').waitFor({state:'attached',timeout:20000});
  if(!sample.stale&&!sample.missingMfi)await page.locator('#overview-live-ces').filter({hasText:'100 / 100'}).waitFor({timeout:20000});
  return {context,page,errors};
}

async function test(browser, sample, width) {
  const {context,page,errors}=await open(browser,sample,width);
  try {
    const [score,live,gap,missing,count,decision,gate,filters,official,next,amount] = await texts(page,
      ['score','live-ces','gap','missing','count','decision','gate-score','hard-gates','official','next','allocation']);
    const rowText = await page.locator('#overview-condition-list li').allTextContents();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('.overview-ces-pair .overview-score')].every(card=>card.scrollWidth<=card.clientWidth+1)),true);
    assert.deepEqual(errors,[]);
    if(sample.switch){
      assert.equal(score,'48,59 / 100');
      assert.equal(live,'100 / 100');
      assert.equal(gap,'Còn thiếu điểm: 11,41');
      assert.equal(missing,'11,41');
      assert.equal(count,'3/5');
      assert.match(decision,/WAIT.*Chưa đạt điều kiện quan sát/);
      assert.match(gate,/Chưa đạt/);
      assert.match(filters,/Fear\s+1W · Chưa đạt/);
      assert.ok(rowText.some(row=>/Fear\s+1W · Chưa đạt/.test(row)));
      const fear=page.locator('.overview-indicator-card').filter({hasText:'Fear'}).locator('dd');
      assert.deepEqual(await fear.allTextContents(),['35','14']);
      assert.match(await page.locator('#overview-score + .overview-ces-partial').innerText(),/Fear hồi cứu.*6\/7/);
      assert.match(official,/Chờ xác nhận chính thức/);
      assert.equal(next,'—');
      assert.equal(amount,'—');
      await page.locator('#overview-run-source').selectOption('auto');
      await page.locator('#overview-confirmed-label').filter({hasText:'CES_Top 1'}).waitFor();
      await page.locator('#overview-score').filter({hasText:'100 / 100'}).waitFor();
      assert.match(await page.locator('#overview-decision').textContent(),/WATCH.*Giao dịch chờ xác nhận chính thức/);
      assert.deepEqual(await texts(page,['count','missing','next','allocation']),['5/5','0','—','—']);
      assert.equal(await page.locator('#overview-trade-signal').isVisible(),false);
      await page.locator('#overview-rows button').nth(1).click();
      await page.locator('#overview-confirmed-label').filter({hasText:'CES_Top 2'}).waitFor();
      await page.locator('#overview-score').filter({hasText:'48,59 / 100'}).waitFor();
      assert.deepEqual(await texts(page,['gap','count']),['Còn thiếu điểm: 11,41','3/5']);
      assert.match(await page.locator('#overview-decision').textContent(),/WAIT/);
    }else if(sample.official||sample.noFear){
      assert.equal(score,'100 / 100');
      assert.equal(missing,'0');
      assert.equal(count,sample.noFear?'4/4':'5/5');
      assert.match(official,/Đủ điều kiện theo dữ liệu xác nhận/);
      assert.match(await page.locator('#overview-trade-signal:visible').textContent(),/BUY – ĐỀ XUẤT MUA/);
      assert.equal(next,'Buy 1 có điều kiện');
      assert.notEqual(amount,'—');
    }else{
      assert.match(decision,sample.stale?/RISK ALERT.*cũ/:/RISK ALERT.*Thiếu dữ liệu quan sát/);
      assert.equal(missing,'—');
      assert.match(gate,/Chờ dữ liệu/);
      assert.equal(await page.locator('#overview-trade-signal').isVisible(),false);
      if(sample.conflict)assert.match(await page.locator('#overview-score + .overview-ces-partial').innerText(),/mâu thuẫn/);
      if(sample.empty)assert.match(await page.locator('#overview-score + .overview-ces-partial').innerText(),/0\/7/);
    }
    console.log(JSON.stringify({case:sample.name,width,score,live,gap,count,decision,official,next}));
  } finally { await context.close(); }
}

(async()=>{
  const browser=await chromium.launch({executablePath:await binary.executablePath(),
    args:binary.args.filter(arg=>arg!=='--single-process')});
  try{
    for(const width of [1280,390])await test(browser,{name:'single/top 1/top 2',switch:true},width);
    for(const sample of [
      {name:'confirmed official and Live',official:true,fearPass:true},
      {name:'zero actual days',empty:true},
      {name:'conflicting daily values',conflict:true},
      {name:'required MFI missing',missingMfi:true},
      {name:'stale closed-week inputs',stale:true},
      {name:'no-Fear parity',noFear:true},
    ])await test(browser,sample,1280);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
