const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');
const {chromium} = require('playwright');
const binary = require('@sparticuz/chromium');
const {setup} = require('./v180-browser.cjs');

const origin = process.env.MIS_TEST_ORIGIN || 'http://127.0.0.1:8765';
const captures = process.env.MIS_RETRO_CAPTURES;
const from = '2022-06-01', to = '2024-03-01', split = '2023-01-02';
const policy = 'alternative-me-closed-utc-week-v1';
const provider = JSON.parse(gunzipSync(fs.readFileSync(path.join(__dirname,'fixtures/fear-alternative-me.json.gz'))));
const log = (item,record)=>console.log(JSON.stringify({item,...record}));

async function contextFor(browser, changedProvider) {
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await setup(context);
  if (changedProvider) await context.route('https://api.alternative.me/fng/**',route=>route.fulfill({json:changedProvider}));
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(origin+'/#research');
  return {context,page};
}

const singleFor = page=>page.frameLocator('iframe[title="Single Test"]');
const autoFor = page=>page.frameLocator('iframe[title="Auto Research"]');
const journal = page=>page.evaluate(()=>MISV200Journal.read('BTC'));
async function open(summary) {
  if(!(await summary.evaluate(node=>node.parentElement.open)))await summary.press('Enter');
}

async function inputPeriod(tool,pinned=false) {
  await open(tool.locator('summary').filter({hasText:'Dữ liệu / Chi phí'}));
  await tool.locator('#from').fill(from);
  await tool.locator('#to').fill(to);
  if(pinned)await tool.locator('#usePinned').check();
}

async function runSingle(tool,pinned=false) {
  await inputPeriod(tool,pinned);
  await tool.locator('#run').click();
  const status=tool.locator('#status').filter({hasText:/Hoàn tất 1 lần test|Lỗi:/});
  await status.waitFor();
  return status;
}

async function runAuto(tool) {
  await inputPeriod(tool);
  await tool.locator('#split').fill(split);
  await open(tool.locator('#v200-search-scope > summary'));
  await tool.locator('#mdd').fill('100');
  await tool.locator('#mae').fill('100');
  await tool.locator('#run').click();
  const status=tool.locator('#status').filter({hasText:/Hoàn tất · Chưa lưu|Lỗi:/});
  await status.waitFor();
  return status;
}

async function inspectEngine(page) {
  return page.evaluate(async ({from,to,split,policy})=>{
    const D=86400000, coin='BTC', mode='A';
    const f=Date.parse(from), t=Date.parse(to), m=Date.parse(split), first=Date.parse('2022-06-06');
    const snapshot=await buildResearchInput(coin,t,{retrospective:true});
    const draft=MISStrategy.draftV2(coin);
    const cfg={flex:draft.flex,threshold:draft.flex.threshold,capital:10000,fee:0.1,slippage:0.05,
      rules:draft.rules.A,researchFearPolicy:policy};
    const signal = (fear,cfg=baseCfg)=>CESDynamic.signals(snapshot.a,snapshot.b,fear,cfg).signals;
    const fullBars=snapshot.a.filter(x=>x.t>=f&&x.t<=t);
    const inSample=fullBars.filter(x=>x.t<m);
    const baseCfg=cfg;
    const evaluate=(fear,bars=fullBars,config=cfg)=>CESAuto.evaluate(snapshot.a,snapshot.b,fear,bars,config,mode);
    const details=(signals,time)=>signals.get(time)?.details.find(row=>row.type==='Fear');
    const count=(signals,start,end)=>[...signals].filter(([time])=>time>=start&&time<=end);
    const normal=signal(snapshot.fear);
    const firstMean=details(normal,first).a;
    const literal=[10,16,17,13,10,14,10];
    const periodValues=literal.map((_,i)=>snapshot.fear.get(MISCES.iso(first-7*D+i*D)));
    const strict=signal(snapshot.fear,{...cfg,researchFearPolicy:undefined});
    const recent=normal.get(first);
    const missing=new Map(snapshot.fear);
    missing.delete('2022-05-31');
    const missingSignals=signal(missing);
    const zero={...cfg,flex:{...cfg.flex,dynamic:cfg.flex.dynamic.map(row=>row.type==='Fear'?{...row,weight:0}:row)}};
    const zeroSignal=signal(missing,zero).get(first);
    const shifted=new Map([...snapshot.fear].map(([date,value])=>[MISCES.iso(Date.parse(date)+D),value]));
    const disturbed=new Map([...snapshot.fear].map(([date,value])=>[date,Date.parse(date)>=m?100-value:value]));
    const stress={...cfg,threshold:0,flex:{...cfg.flex,threshold:0,
      dynamic:cfg.flex.dynamic.map(row=>row.type==='Fear'?{...row,limit:13}:row),
      hardFilters:cfg.flex.hardFilters.filter(row=>row.id==='hard-fear')}};
    const beforeChanges=count(signal(snapshot.fear,stress),f,m);
    const afterChanges=count(signal(disturbed,stress),f,m);
    const inSampleTrades=evaluate(snapshot.fear,inSample,stress)?.trades;
    const changedTrades=evaluate(disturbed,inSample,stress)?.trades;
    const measure=(fear,config=cfg)=>{
      const r=evaluate(fear,fullBars,config);
      return r ? {roi:r.roi,cagr:r.cagr,mdd:r.mdd,mae:r.mae,trades:r.trades.length,buy:r.buyCount} : null;
    };
    const original=MISV190Data.researchRetroWeek;
    const sensitivity = config => {
      const perturb=change=>{
        MISV190Data.researchRetroWeek=(map,asOf)=>{
          const value=original(map,asOf);
          return value===null ? null : Math.max(0,Math.min(100,value+change));
        };
        try{return measure(snapshot.fear,config);}finally{MISV190Data.researchRetroWeek=original;}
      };
      return {base:measure(snapshot.fear,config),lag:measure(shifted,config),plus:perturb(2),minus:perturb(-2)};
    };
    const metrics={default:sensitivity(cfg),stress:sensitivity(stress)};
    const provenance=researchFearProvenance(snapshot,f,t);
    const raw=[{timestamp:Date.parse('2022-05-30')/1000,value:'10'}];
    const duplicate=parseResearchFear([...raw,...raw],Date.now());
    const conflict=parseResearchFear([...raw,{...raw[0],value:'11'}],Date.now());
    const invalid=parseResearchFear([{...raw[0],value:'101'}],Date.now());
    const nextCutoff=Date.parse('2022-06-13');
    const boundary=new Map(snapshot.fear);
    boundary.set(MISCES.iso(first),100);
    return {snapshotId:snapshot.snapshotId,schema:snapshot.schema,provenance,
      firstMean,periodValues,expectedMean:literal.reduce((a,b)=>a+b,0)/7,
      boundaryMean:MISV190Data.researchRetroWeek(boundary,first),
      incompleteMean:MISV190Data.researchRetroWeek(boundary,nextCutoff-1),
      strictFirst:details(strict,first).a,hasObservedRows:Object.hasOwn(snapshot,'observedRows'),
      missingFirst:details(missingSignals,first).a,
      missingScore:missingSignals.get(first).score,zeroScore:zeroSignal.score,
      zeroMissingDenied:evaluate(missing,fullBars,zero)===null,
      zeroCompleteAccepted:evaluate(snapshot.fear,fullBars,zero)!==null,
      gateId:recent.filters.find(rule=>rule.indicatorId==='fear')?.id,
      zeroMissingGate:zeroSignal.filters.find(rule=>rule.indicatorId==='fear')?.pass,
      confirmedCutoffs:count(normal,f,t).length,
      finiteScores:count(normal,f,t).filter(([,x])=>Number.isFinite(x.score)).length,
      earlierSignalsSame:JSON.stringify(beforeChanges)===JSON.stringify(afterChanges),
      earlierTradesSame:Array.isArray(inSampleTrades)&&JSON.stringify(inSampleTrades)===JSON.stringify(changedTrades),
      earlierTrades:inSampleTrades?.length,
      issues:[duplicate,conflict,invalid].map(x=>({parsed:x.daily.size,issues:x.issues})),
      metrics};
  },{from,to,split,policy});
}

function checkEngine(result) {
  assert.equal(result.schema,3);
  assert.deepEqual(result.periodValues,[10,16,17,13,10,14,10]);
  assert.equal(result.firstMean,result.expectedMean);
  assert.equal(result.boundaryMean,result.expectedMean);
  assert.equal(result.incompleteMean,result.expectedMean);
  assert.equal(result.strictFirst,null);
  assert.equal(result.hasObservedRows,false);
  assert.equal(result.missingFirst,null);
  assert.equal(result.missingScore,null);
  assert.ok(Number.isFinite(result.zeroScore));
  assert.equal(result.zeroMissingDenied,true);
  assert.equal(result.zeroCompleteAccepted,true);
  assert.equal(result.gateId,'hard-fear');
  assert.equal(result.zeroMissingGate,null);
  assert.equal(result.confirmedCutoffs,91);
  assert.equal(result.finiteScores,91);
  assert.equal(result.earlierSignalsSame,true);
  assert.equal(result.earlierTradesSame,true);
  assert.deepEqual(result.issues.map(x=>[x.parsed,x.issues[0][1]]),[[0,'duplicate'],[0,'conflict'],[0,'invalid']]);
  assert.deepEqual(result.provenance.dailyCoverage,{from:'2022-05-30',to:'2024-02-25',available:637,expected:637});
  assert.equal(result.provenance.policy,policy);
  assert.ok(result.earlierTrades>0);
  assert.ok(result.metrics.stress.base.trades>0);
  const fields=['roi','cagr','mdd','mae'];
  const round=x=>Number(x.toFixed(6));
  const deltas=Object.fromEntries(Object.entries(result.metrics).map(([group,{base,...variants}])=>[
    group,Object.fromEntries(Object.entries(variants).map(([name,value])=>{
      assert.ok(value,name);
      const changes=Object.fromEntries(fields.map(field=>[field,round(value[field]-base[field])]));
      return [name,{...changes,trades:value.trades-base.trades,buy:value.buy-base.buy,
        over2pp:fields.filter(field=>Math.abs(value[field]-base[field])>2)}];
    })),
  ]));
  log('engine',{...result,sensitivityPp:deltas});
}

async function happyPath(browser) {
  const {context,page}=await contextFor(browser);
  try{
    const original=await page.evaluate(()=>MISStrategy.draftV2('BTC'));
    const originalStorage=await page.evaluate(()=>localStorage.getItem('mis-v200-draft:BTC'));
    const diagnostics=await inspectEngine(page);
    checkEngine(diagnostics);
    const single=singleFor(page);
    assert.match(await (await runSingle(single)).textContent(),/Hoàn tất 1 lần test/);
    const result=single.locator('#single-tested');
    assert.match(await result.textContent(),/Fear & Greed hồi cứu.*Alternative\.me.*637\/637 ngày hợp lệ/);
    if(captures)await result.screenshot({path:path.join(captures,'single-retro-390.png'),animations:'disabled'});
    await single.locator('#save').click();
    await single.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const saved=(await journal(page)).runs[0].run;
    assert.equal(saved.provenance.fearRetro.policy,policy);
    assert.equal(saved.provenance.snapshotId,diagnostics.snapshotId);
    await result.getByRole('button',{name:'Theo dõi trên Overview'}).click();
    await page.locator('#workspace-nav a[href="#overview"]').click();
    await page.locator('#overview-candidate-note').filter({hasText:'Fear & Greed hồi cứu'}).waitFor();
    assert.match(await page.locator('#overview-live-ces').textContent(),/N\/A/);
    assert.match(await page.locator('#overview-score').textContent(),/N\/A/);
    await page.locator('#workspace-nav a[href="#research"]').click();
    await single.getByRole('button',{name:'Auto Backtest',exact:true}).click();
    const auto=autoFor(page);
    assert.match(await (await runAuto(auto)).textContent(),/Hoàn tất · Chưa lưu/);
    assert.match(await auto.locator('#summary').textContent(),/Thiếu dữ liệu 0/);
    await auto.locator('#v200-save').click();
    await auto.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const defaultAuto=(await journal(page)).runs.find(({run})=>run.v200==='auto').run;
    assert.deepEqual(defaultAuto.provenance.fearRetro,saved.provenance.fearRetro);
    assert.equal(defaultAuto.provenance.snapshotId,saved.provenance.snapshotId);
    assert.equal(defaultAuto.all[0].status,'noTrade');
    assert.deepEqual(await page.evaluate(()=>MISStrategy.draftV2('BTC')),original);

    // The default policy completes with no eligible trades on this fixture. A
    // separate isolated strategy exercises actual auto candidates and holdout.
    await page.evaluate(()=>{
      const draft=MISStrategy.draftV2('BTC');
      draft.flex.threshold=0;
      draft.flex.dynamic.find(row=>row.type==='Fear').limit=13;
      draft.flex.hardFilters=draft.flex.hardFilters.filter(row=>row.id==='hard-fear');
      MISStrategy.saveV2('BTC',draft);
      MISV200.notifyDraft({coin:'BTC'});
    });
    assert.match(await (await runAuto(auto)).textContent(),/Hoàn tất · Chưa lưu/);
    await auto.locator('#v200-save').click();
    await auto.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const autoRun=(await journal(page)).runs.find(({run})=>run.v200==='auto' && run.results.length).run;
    assert.deepEqual(autoRun.provenance.fearRetro,saved.provenance.fearRetro);
    assert.equal(autoRun.provenance.snapshotId,saved.provenance.snapshotId);
    assert.deepEqual(autoRun.audit.periods.inSample,[from,'2023-01-01']);
    assert.deepEqual(autoRun.audit.periods.outOfSample,[split,to]);
    const autoCandidate=autoRun.results[0];
    assert.ok(autoCandidate?.outOfSample);
    assert.equal(autoCandidate.dataAudit.missingWeeks,0);
    assert.equal(autoCandidate.outOfSample.dataAudit.missingWeeks,0);
    assert.equal(autoRun.audit.replay.match,true);
    assert.ok(autoRun.audit.prefixAudit.every(row=>row.pass));
    await page.evaluate(value=>{
      const key='mis-v200-draft:BTC';
      if(value===null)localStorage.removeItem(key);
      else localStorage.setItem(key,value);
    },originalStorage);

    const replay=await page.evaluate(async ({id,to})=>{
      const snapshot=await MISV200Journal.snapshot(id);
      await pinnedResearchSnapshot('BTC',snapshot);
      const restored=await restorePinnedResearch('BTC',Date.parse(to));
      await pinnedResearchSnapshot('BTC',{...snapshot,fearRetro:{...snapshot.fearRetro,retrievedAt:snapshot.fearRetro.retrievedAt+1}});
      let rejected=false;
      try{await restorePinnedResearch('BTC',Date.parse(to));}catch(e){rejected=/Hash snapshot/.test(e.message);}
      await pinnedResearchSnapshot('BTC',snapshot);
      return {id:restored.snapshotId,schema:restored.schema,rejected,policy:restored.fearRetro.policy};
    },{id:saved.provenance.snapshotId,to});
    assert.deepEqual(replay,{id:saved.provenance.snapshotId,schema:3,rejected:true,policy});
    await auto.getByRole('button',{name:'Single Test',exact:true}).click();
    assert.match(await (await runSingle(single,true)).textContent(),/Hoàn tất 1 lần test/);
    await page.reload();
    assert.deepEqual((await journal(page)).runs.find(x=>x.run.provenance.runId===saved.provenance.runId).run,saved);
    assert.deepEqual(await page.evaluate(()=>MISStrategy.draftV2('BTC')),original);
    log('research',{singleBuy:saved.results[0].buyCount,autoIn: autoCandidate.buyCount,autoOut:autoCandidate.outOfSample.buyCount,
      periods:autoRun.audit.periods,pinReplay:replay,overviewLiveAndConfirmed:'N/A',draftUnchanged:true});
  }finally{await context.close();}
}

async function rejectCorruptWeeks(browser) {
  const date='2022-05-31';
  const data=provider.data.filter(row=>new Date(+row.timestamp*1000).toISOString().slice(0,10)!==date);
  const {context,page}=await contextFor(browser,{...provider,data});
  try{
    const single=singleFor(page);
    assert.match(await (await runSingle(single)).textContent(),/Fear & Greed hồi cứu.*90\/91 tuần.*2022-05-31: thiếu giá trị/);
    assert.equal(await single.locator('#save').isEnabled(),false);
    await single.getByRole('button',{name:'Auto Backtest',exact:true}).click();
    const auto=autoFor(page);
    assert.match(await (await runAuto(auto)).textContent(),/Trong mẫu.*Fear & Greed hồi cứu.*29\/30 tuần.*2022-05-31/);
    assert.equal(await auto.locator('#v200-save').isEnabled(),false);
    assert.equal((await journal(page)).runs.length,0);
    log('corruptWeek',{missingDate:date,blockedSingle:true,blockedAuto:true,eligibleSaved:0});
  }finally{await context.close();}
}

async function legacyPit(browser) {
  const {context,page}=await contextFor(browser);
  try{
    const hashes=await page.evaluate(async to=>{
      const end=Date.parse(to), coin='BTC';
      const stored=await buildResearchInput(coin,end);
      const earlier=await researchSnapshot(coin,stored.a,stored.b,stored.fear,end);
      for(const snapshot of [earlier,stored]){
        await pinnedResearchSnapshot(coin,snapshot);
        const restored=await restorePinnedResearch(coin,end);
        if(restored.snapshotId!==snapshot.snapshotId || restored.fearRetro) throw Error('Legacy pin changed');
      }
      const draft=MISStrategy.draftV2(coin);
      draft.flex.dynamic.find(row=>row.id==='fear').enabled=false;
      for(const rule of draft.flex.hardFilters)if(rule.indicatorId==='fear')rule.enabled=false;
      MISStrategy.saveV2(coin,draft);
      return [earlier.snapshotId,stored.snapshotId];
    },to);
    await page.reload();
    const single=singleFor(page);
    assert.match(await (await runSingle(single,true)).textContent(),/Hoàn tất 1 lần test/);
    await single.locator('#save').click();
    await single.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const before=(await journal(page)).runs[0].run;
    assert.equal(before.provenance.fearRetro,undefined);
    assert.equal(before.provenance.snapshotId,hashes[1]);
    await page.reload();
    assert.deepEqual((await journal(page)).runs[0].run,before);
    const journalPanel=single.locator('#workspace-v200-journal');
    await open(journalPanel.locator(':scope > summary'));
    await open(journalPanel.locator('details[data-run] > summary'));
    await journalPanel.getByRole('button',{name:'Mở kết quả'}).click();
    await single.locator('#status').filter({hasText:'Đang xem kết quả đã lưu.'}).waitFor();
    assert.doesNotMatch(await single.locator('#single-tested').textContent(),/Fear & Greed hồi cứu/);
    log('legacy',{schema1:hashes[0],schema2:hashes[1],journalUnchanged:true});
  }finally{await context.close();}
}

async function main(){
  if(captures)fs.mkdirSync(captures,{recursive:true});
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(x=>x!=='--single-process')});
  try{
    await happyPath(browser);
    await rejectCorruptWeeks(browser);
    await legacyPit(browser);
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
