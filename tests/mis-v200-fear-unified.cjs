const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const binary = require('@sparticuz/chromium');
const { setup, clock, dayMs, market } = require('./v180-browser.cjs');
const data = require('../mis_v190_data.js');

const origin = 'http://127.0.0.1:8765';
const week = Date.UTC(2026, 10, 23);
const valid = new Map(Array.from({length:7}, (_,i)=>[data.date(week-(7-i)*dayMs),i*10]));
const day0 = data.date(week-7*dayMs);
const policies = [data.researchFearPolicy, data.researchFearMin6Policy, data.researchFearUnifiedPolicy];
const means = values => policies.map(policy=>data.researchRetroWeek(values,week,policy));
assert.deepEqual(means(valid),[30,30,30]);
assert.deepEqual(means(new Map([...valid].slice(1))),[null,35,35]);
assert.deepEqual(means(new Map([[day0,0],[data.date(week),99]])),[null,null,0]);
assert.deepEqual(means(new Map()),[null,null,null]);
assert.deepEqual(means(new Map(valid).set(day0,null)),[null,null,null]);
assert.deepEqual(means(new Map(valid).set(day0,101)),[null,null,null]);
const observed = [...valid].map(([date,value])=>({day:Date.parse(date),value,observedAt:week+1}));
assert.equal(data.weeklyFear(observed,week).value,null);
assert.equal(data.weeklyFear(observed.map(row=>({...row,observedAt:week})),week).value,30);
const liveRows = [{day:week,value:12,observedAt:clock},{day:week+3*dayMs,value:98,observedAt:clock}];
assert.deepEqual(data.weeklyFear(liveRows,clock,true),{count:1,expected:3,asOf:clock,value:null});
assert.equal(data.fearMean(new Map(liveRows.map(row=>[data.date(row.day),row.value])),week,3).value,12);
assert.equal(data.weeklyFear([{...observed[0],observedAt:week,value:30},{...observed[0],observedAt:week}],week).value,null);
console.log('PASS aggregations 7/7, 6/7, 1/7, zero, future, invalid, PIT cutoff and Live coverage');

const pricing = market.BTC.at(-1).c;
const provider = new Map([[week,14]]);
for (const [time,value] of valid) provider.set(Date.parse(time),value);
provider.set(week-7*dayMs,12);
provider.delete(week-5*dayMs);
for (let i=0;i<1799;i++) {
  const date=week-(i+8)*dayMs;
  provider.set(date,20);
}
provider.delete(Date.parse('2024-10-26'));
const providerRows = [...provider].map(([t,v])=>({timestamp:String(t/1000),value:String(v)}));
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.webmanifest':'application/manifest+json' };
async function context(browser, width) {
  const c = await browser.newContext({viewport:{width,height:900},hasTouch:width===390,serviceWorkers:'block'});
  await setup(c);
  await c.route(origin+'/**', async route => {
    const url = new URL(route.request().url());
    const file = path.join(__dirname,'..',url.pathname==='/'?'index.html':path.basename(url.pathname));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.abort();
    return route.fulfill({path:file,contentType:mime[path.extname(file)]});
  });
  await c.route('https://api.alternative.me/fng/**',route=>route.fulfill({json:{data:providerRows}}));
  await c.route('https://www.okx.com/api/v5/market/candles?*', route=>route.fulfill({
    json:{code:'0',data:[[week,pricing,pricing+10,pricing-10,pricing,850,0,0,0].map(String)]}
  }));
  return c;
}

async function archiveAndJournal(browser) {
  const c = await context(browser,1280);
  try {
    const p=await c.newPage();
    await p.goto(origin+'/#research');
    const archive=await p.evaluate(async ({policies,clock,week})=>{
      const end=Date.parse('2026-11-22');
      const snapshot=await buildResearchInput('BTC',end,{retrospective:true});
      const row={timestamp:String((week-7*86400000)/1000),value:'12'};
      const good=parseResearchFear([row,row],clock,true);
      const conflict=parseResearchFear([row,{...row,value:'13'}],clock,true);
      const invalid=parseResearchFear([row,{...row,value:''}],clock,true);
      const future=parseResearchFear([{...row,timestamp:String((week+3*86400000)/1000)}],clock,true);
      const archived=[];
      const draft=MISStrategy.draftV2('BTC');
      const flex={...draft.flex, dynamic:draft.flex.dynamic.map(row=>row.type==='Fear'?{...row,enabled:false}:row),
        hardFilters:draft.flex.hardFilters.filter(row=>row.indicatorId!=='fear')};
      const noFear=policies.map(policy=>JSON.stringify([...CESDynamic.signals(snapshot.a,snapshot.b,snapshot.fear,
        {flex,researchFearPolicy:policy}).signals].map(([time,signal])=>[time,signal.score,signal.valid,
        signal.details.filter(detail=>detail.enabled)])));
      for(const policy of policies){
        const evidence={fearRetro:{policy,provider:'Alternative.me',retrievedAt:clock,issues:[]}};
        const input=await researchSnapshot('BTC',snapshot.a,snapshot.b,snapshot.fear,end,clock,evidence);
        await pinnedResearchSnapshot('BTC',input);
        const replay=await restorePinnedResearch('BTC',end);
        archived.push([input.snapshotId===replay.snapshotId,replay.fearRetro.policy]);
      }
      return {policy:snapshot.fearRetro.policy, archived, noFear:noFear.every(x=>x===noFear[0]),
        valid:good.daily.size, issues:[conflict.issues[0][1],invalid.issues[0][1]], future:future.daily.size};
    },{policies,clock,week});
    assert.equal(archive.policy,policies[2]);
    assert.deepEqual(archive.archived,policies.map(policy=>[true,policy]));
    assert.deepEqual([archive.valid,archive.issues,archive.future,archive.noFear],[1,['conflict','invalid'],0,true]);
    const s=p.frameLocator('iframe[title="Single Test"]');
    const from='2022-01-01', to='2026-11-22';
    async function dates(frame) {
      await frame.locator('summary').filter({hasText:'Dữ liệu / Chi phí'}).click();
      await frame.locator('#from').fill(from);
      await frame.locator('#to').fill(to);
    }
    await dates(s);
    await s.locator('#run').click();
    await s.locator('#status').filter({hasText:'Hoàn tất 1 lần test'}).waitFor({timeout:20000});
    await s.locator('#save').click();
    await s.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    await s.getByRole('button',{name:'Theo dõi trên Overview'}).click();
    await s.getByText('Đã chọn cấu hình cho Tổng quan.').waitFor();
    await s.getByRole('button',{name:'Auto Backtest',exact:true}).click();
    const a=p.frameLocator('iframe[title="Auto Research"]');
    await dates(a);
    await a.locator('#split').fill('2025-01-01');
    await a.locator('#run').click();
    await a.locator('#status').filter({hasText:'Hoàn tất · Chưa lưu'}).waitFor({timeout:20000});
    await a.locator('#v200-save').click();
    await a.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    await p.reload();
    const journal=await p.evaluate(()=>MISV200Journal.read('BTC'));
    assert.deepEqual(journal.runs.map(x=>x.run.v200).sort(),['auto','single']);
    assert.ok(journal.selection.runId);
    assert.ok(journal.runs.every(({run})=>run.provenance.fearRetro.policy===policies[2] &&
      run.provenance.fearRetro.partialWeeks.some(week=>week.validDates.length===6 &&
        week.missingDates.includes('2024-10-26'))));
    console.log('PASS archive v1/v2/v3 replay, no-Fear parity and common v3 Single/Auto journal after reload');
  } finally { await c.close(); }
}

async function overview(browser) {
  const c=await context(browser,390);
  try {
    const p=await c.newPage();
    await p.goto(origin+'/#research');
    await p.evaluate(()=>{
      const draft=MISStrategy.draftV2('BTC');
      const row={enabled:true,p:14,q:20,s:9,window:1,tf:'1W',op:'le'};
      draft.flex.threshold=75;
      draft.flex.dynamic=[{...row,id:'rsi',type:'RSI',limit:100,weight:80},
        {...row,id:'fear',type:'Fear',limit:50,weight:20}];
      draft.flex.hardFilters=[];
      localStorage.setItem('mis-strategy-v190:BTC',JSON.stringify(draft));
    });
    await p.locator('#workspace-nav a[href="#overview"]').click();
    await p.locator('#overview-live-ces').filter({hasText:'100 / 100'}).waitFor({timeout:20000});
    assert.equal(await p.locator('#overview-score').textContent(),'100 / 100');
    assert.match(await p.locator('#overview-score + .overview-ces-partial').innerText(),/CES ước tính.*Fear hồi cứu.*6\/7/s);
    assert.match(await p.locator('#overview-live-ces + .overview-ces-partial').innerText(),/CES ước tính.*1\/3/s);
    const fear = p.locator('.overview-indicator-card').filter({hasText:'Fear'}).locator('dd');
    const mean = [...provider].filter(([t])=>t>=week-7*dayMs&&t<week);
    const expected = new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2})
      .format(mean.reduce((sum,[,v])=>sum+v,0)/mean.length);
    assert.deepEqual(await fear.allTextContents(),[expected,'14']);
    assert.match(await p.locator('#overview-gate-score').textContent(),/Chờ dữ liệu/);
    assert.doesNotMatch(await p.locator('#overview-decision').textContent(),/BUY/);
    assert.equal(await p.evaluate(()=>[...document.querySelectorAll('.overview-ces-pair .overview-score')]
      .every(card=>card.scrollWidth<=card.clientWidth+1)),true);
    console.log('PASS Overview 390px: closed Fear '+expected+' (6/7), Live 14 (1/3), both CES 100, PIT waiting, no BUY');
  } finally { await c.close(); }
}

(async()=>{
  const browser=await chromium.launch({executablePath:await binary.executablePath(),
    args:binary.args.filter(arg=>arg!=='--single-process')});
  try {
    await archiveAndJournal(browser);
    await overview(browser);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
