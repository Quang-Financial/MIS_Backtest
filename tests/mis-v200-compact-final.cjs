const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const binary = require('@sparticuz/chromium');
const { setup } = require('./v180-browser.cjs');
const source = JSON.parse(fs.readFileSync(process.env.MIS_FEAR_CAPTURE));
const origin = process.env.MIS_TEST_ORIGIN;
const baseline = process.env.MIS_BASELINE_ORIGIN;
const out = process.env.MIS_COMPACT_EVIDENCE;
const v1 = 'alternative-me-closed-utc-week-v1';
const v2 = 'alternative-me-closed-utc-week-min6-v2';
const runEnd = '2026-11-22';
const single = p => p.frameLocator('iframe[title="Single Test"]');
const auto = p => p.frameLocator('iframe[title="Auto Research"]');
const log = (test,data) => console.log(JSON.stringify({test,...data}));
async function context(browser, width) {
  const c = await browser.newContext({viewport:{width,height:900},hasTouch:width===390,serviceWorkers:'block'});
  await setup(c);
  await c.route('https://api.alternative.me/fng/**', r => r.fulfill({json:source}));
  return c;
}
const open = async (frame, text) => frame.locator('summary').filter({hasText:text}).click();
async function dates(frame) {
  await open(frame,'Dữ liệu / Chi phí');
  await frame.locator('#from').fill('2022-01-01');
  await frame.locator('#to').fill(runEnd);
}
async function metrics(frame) {
  return frame.locator('.mis-research-grid').evaluate(grid => {
    const h = el => Math.round(el.getBoundingClientRect().height);
    return {height:h(grid),panels:[...grid.children].map(h),
      rows:[...grid.querySelectorAll('.settings-row')].filter(el=>el.offsetHeight).map(h),
      overflow: grid.ownerDocument.documentElement.scrollWidth > grid.ownerDocument.documentElement.clientWidth};
  });
}
async function main(){
  const browser = await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(x=>x!=='--single-process')});
  try {
    const ref=await context(browser,1536);
    // Reuse the fixture router on a separate origin for the baseline shell.
    await ref.route(url=>url.origin===baseline,r=>r.continue());
    const old=await ref.newPage(); await old.goto(baseline+'/#research');
    await single(old).locator('.mis-research-grid').waitFor();
    const before=await metrics(single(old));
    await ref.close();
    for(const width of [1536,390]){
      const c=await context(browser,width);
      const p=await c.newPage(); await p.goto(origin+'/#research');
      const s=single(p); await s.locator('.mis-research-grid').waitFor();
      const after=await metrics(s);
      assert.equal(after.overflow,false);
      log('layout',{width,before:width===1536?before:null,after});
      await s.locator('.mis-research-grid').screenshot({path:out+'/compact-'+width+'.png'});
      const details=s.locator('.mis-inline-rules');
      assert.equal(await details.locator('#rulesDialog').isVisible(),false);
      await details.locator('summary').click();
      await details.locator('#trail').fill('101');
      await details.locator('#rulesSave').click();
      assert.match(await details.locator('#rulesError').textContent(),/./);
      await details.locator('#trail').fill('19');
      await details.locator('#rulesSave').click();
      await details.locator('#rulesDialog').waitFor({state:'hidden'});
      await s.getByRole('button',{name:'Auto Backtest',exact:true}).click();
      const embedded=auto(p).frameLocator('iframe[data-research-editor]');
      await open(embedded,'Mua / Bán');
      await embedded.locator('#rulesDialog[open]').waitFor();
      assert.equal(await embedded.locator('#trail').inputValue(),'19');
      await embedded.locator('#trail').fill('21');
      await embedded.locator('#rulesCancel').click();
      await embedded.locator('#rulesDialog').waitFor({state:'hidden'});
      log('rules',{width,saved:19,cancelled:21});
      if(width===390){await c.close();continue;}
      await auto(p).getByRole('button',{name:'Single Test',exact:true}).click();
      const data=await p.evaluate(async ({v1,v2})=>{
        const end=Date.parse('2026-11-22'), from=Date.parse('2022-01-01'), cutoff=Date.parse('2024-10-28');
        const snap=await buildResearchInput('BTC',end,{retrospective:true});
        const keep = await researchSnapshot('BTC',snap.a,snap.b,new Map(snap.fear),end,Date.now(),
          {fearRetro:{policy:v1,provider:'Alternative.me',retrievedAt:snap.fearRetro.retrievedAt,issues:snap.fearRetro.issues}});
        await pinnedResearchSnapshot('BTC',keep);
        const previous=await restorePinnedResearch('BTC',end);
        const affected=MISV190Data.researchRetroWeek(snap.fear,cutoff,v2);
        const strict=MISV190Data.researchRetroWeek(previous.fear,cutoff,v1);
        await pinnedResearchSnapshot('BTC',snap);
        const current=await restorePinnedResearch('BTC',end);
        const five = new Map(snap.fear);
        five.delete('2024-10-25');
        const invalid = new Map(snap.fear).set('2024-10-26',null);
        const future = new Map(snap.fear).set('2024-10-28',100);
        const whole = new Map(snap.fear).set('2024-10-26',50);
        const draft=MISStrategy.draftV2('BTC');
        const cfg={flex:draft.flex,threshold:draft.flex.threshold,rules:draft.rules.A,capital:10000,fee:.1,slippage:.05,researchFearPolicy:v2};
        const rows=map=>CESDynamic.signals(snap.a,snap.b,map,cfg).signals;
        const actualRows=rows(snap.fear), parRows=rows(whole);
        const changed=[...actualRows].filter(([date,signal])=>date>=from&&date<=end&&JSON.stringify(signal.details)!==JSON.stringify(parRows.get(date).details)).map(([date])=>MISCES.iso(date));
        const bars=snap.a.filter(x=>x.t>=from&&x.t<=end);
        const summaries=[snap.fear,whole].map(map=>{
          const r=CESAuto.evaluate(snap.a,snap.b,map,bars,cfg,'A');
          return r&&{trades:r.trades.length,roi:r.roi,cagr:r.cagr,mdd:r.mdd,mae:r.mae};
        });
        const damaged = {timestamp:String(Date.parse('2024-10-26')/1000),value:'50'};
        const rejected = [[damaged,damaged],[damaged,{...damaged,value:'51'}],[{...damaged,value:'101'}]]
          .map(raw=>parseResearchFear(raw,Date.now()).issues[0][1]);
        const noFear = {...cfg,flex:{...cfg.flex,dynamic:cfg.flex.dynamic.map(row=>row.type==='Fear'?{...row,enabled:false}:row),
          hardFilters:cfg.flex.hardFilters.filter(row=>row.indicatorId!=='fear')}};
        const evaluate = policy => CESAuto.evaluate(snap.a,snap.b,snap.fear,bars,{...noFear,researchFearPolicy:policy},'A');
        return {rejected,noFearParity:JSON.stringify(evaluate(v1))===JSON.stringify(evaluate(v2)),affected,strict,partial:researchFearProvenance(snap,from,end),beforeHash:keep.snapshotId,afterHash:snap.snapshotId,
          restored:current.snapshotId,five:MISV190Data.researchRetroWeek(five,cutoff,v2),invalid:MISV190Data.researchRetroWeek(invalid,cutoff,v2),
          future:MISV190Data.researchRetroWeek(future,cutoff,v2),whole:[v1,v2].map(policy=>MISV190Data.researchRetroWeek(whole,cutoff,policy)),
          changes:changed,summaries,usable:[...actualRows].filter(([date,signal])=>date>=from&&date<=end&&signal.details.find(x=>x.type==='Fear')?.pass!=null).length};
      },{v1,v2});
      assert.deepEqual(data.rejected,['duplicate','conflict','invalid']);assert.equal(data.noFearParity,true);
      assert.equal(data.affected,428/6);
      assert.equal(data.strict,null);assert.equal(data.invalid,null);assert.equal(data.five,null);
      assert.equal(data.future,data.affected);assert.equal(data.whole[0],data.whole[1]);
      assert.equal(data.restored,data.afterHash);assert.notEqual(data.beforeHash,data.afterHash);
      assert.equal(data.partial.partialWeekCount,1);assert.equal(data.usable,255);
      assert.deepEqual(data.changes,['2024-10-28']);
      log('fear',data);
      await dates(s);
      await s.locator('#run').click();
      await s.locator('#status').filter({hasText:'Hoàn tất 1 lần test'}).waitFor({timeout:20000});
      await s.locator('#save').click();
      await s.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
      await s.getByRole('button',{name:'Theo dõi trên Overview'}).click();
      await s.getByText('Đã chọn cấu hình cho Tổng quan.').waitFor();
      await s.getByRole('button',{name:'Auto Backtest',exact:true}).click();
      const a=auto(p);await dates(a);await a.locator('#split').fill('2025-01-01');await a.locator('#run').click();
      await a.locator('#status').filter({hasText:'Hoàn tất · Chưa lưu'}).waitFor({timeout:20000});
      await a.locator('#v200-save').click();
      await a.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
      const saved=await p.evaluate(()=>MISV200Journal.read('BTC'));
      assert.equal(saved.runs.length,2);assert.ok(saved.selection.runId);
      assert.ok(saved.runs.every(x=>x.run.provenance.fearRetro.policy===v2&&x.run.provenance.fearRetro.partialWeekCount===1));
      log('journal',{runs:saved.runs.map(x=>x.run.v200),selection:saved.selection});
      await c.close();
    }
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
