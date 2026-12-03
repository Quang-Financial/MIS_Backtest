const assert = require('node:assert/strict');
const {mkdir} = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const binary = require('@sparticuz/chromium');
const {setup} = require('./v180-browser.cjs');

const origin = process.env.MIS_TEST_ORIGIN || 'http://127.0.0.1:8765';
const out = process.env.MIS_F007_CAPTURES;
const part = process.env.MIS_F007_PART;
const from = '2022-06-01';
const to = '2024-03-01';
const fearMessage = /Thiếu bằng chứng Fear & Greed tuần đúng thời điểm/;
const open = async summary => {
  if (!(await summary.evaluate(node=>node.parentElement.open))) await summary.press('Enter');
};
const shot = async (locator,name) => {
  if (out) await locator.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});
};
const drafts = page=>page.evaluate(()=>({btc:MISStrategy.draftV2('BTC'),eth:MISStrategy.draftV2('ETH')}));
const log = (item,data)=>console.log(JSON.stringify({item,...data}));

async function contextFor(browser,width) {
  const context=await browser.newContext({viewport:{width,height:width===390?844:1000},
    serviceWorkers:'block',hasTouch:width===390});
  await setup(context);
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(origin+'/#research');
  return {context,page};
}

const singleFor = page=>page.frameLocator('iframe[title="Single Test"]');
const autoFor = page=>page.frameLocator('iframe[title="Auto Research"]');

async function runSingle(tool,pinned=false) {
  await open(tool.locator('summary').filter({hasText:'Dữ liệu / Chi phí'}));
  await tool.locator('#from').fill(from);
  await tool.locator('#to').fill(to);
  if(pinned) await tool.locator('#usePinned').check();
  await tool.locator('#run').click();
  const status=tool.locator('#status').filter({hasText:/Hoàn tất 1 lần test|Lỗi:/});
  await status.waitFor();
  return status;
}

async function runAuto(tool,pinned=false) {
  await open(tool.locator('summary').filter({hasText:'Dữ liệu / Chi phí'}));
  await tool.locator('#from').fill(from);
  await tool.locator('#to').fill(to);
  await tool.locator('#split').fill('2023-01-02');
  if(pinned) await tool.locator('#usePinned').check();
  await open(tool.locator('#v200-search-scope > summary'));
  await tool.locator('#mdd').fill('100');
  await tool.locator('#mae').fill('100');
  await tool.locator('#run').click();
  const status=tool.locator('#status').filter({hasText:/Hoàn tất · Chưa lưu|Thiếu bằng chứng|Lỗi:/});
  await status.waitFor();
  return status;
}

async function seedFearCase(page,kind) {
  await page.evaluate(async ({kind,to})=>{
    const draft=MISStrategy.draftV2('BTC');
    const fear=draft.flex.dynamic.find(row=>row.type==='Fear');
    if(kind==='default'||kind==='zero-weight'){
      // F007 checks the original policy by replaying an original-policy pin.
      const snapshot=await buildResearchInput('BTC',Date.parse(to));
      await pinnedResearchSnapshot('BTC',snapshot);
    }
    if(kind==='zero-weight')fear.weight=0;
    if(kind==='fear-disabled'){
      fear.enabled=false;
      for(const gate of draft.flex.hardFilters)if(gate.indicatorId===fear.id)gate.enabled=false;
    }
    if(kind==='pinned'){
      // A simulated test collector supplies its own timestamp and value at each tick.
      // Do not attach historic timestamps to the real retrospective provider payload.
      const end=Date.parse(to);
      const source=await buildResearchInput('BTC',end);
      const day=86400000;
      const samples=[];
      for(let clock=Date.UTC(2022,4,23,12);clock<=end;clock+=day){
        const bucket=Math.floor(clock/day)*day;
        samples.push({day:bucket,observedAt:clock,value:12+samples.length%5});
      }
      const fixture=new Map(samples.map(row=>[MISCES.iso(row.day),row.value]));
      const snapshot=await researchSnapshot('BTC',source.a,source.b,fixture,end,Date.now(),{observedRows:samples});
      await pinnedResearchSnapshot('BTC',snapshot);
      window.functionDeltaPin=snapshot.snapshotId;
    }
    MISStrategy.saveV2('BTC',draft);
  },{kind,to});
  await page.reload();
}

async function checkFear(browser,kind) {
  const {context,page}=await contextFor(browser,390);
  try{
    if(kind==='default')assert.equal(await page.evaluate(()=>pinnedResearchSnapshot('BTC')),undefined);
    await seedFearCase(page,kind);
    const initial=await drafts(page);
    const blocked=kind==='default'||kind==='zero-weight';
    const pinned=blocked||kind==='pinned';
    const single=singleFor(page);
    const status=await runSingle(single,pinned);
    const singleStatus=await status.textContent();
    if(blocked){
      assert.match(singleStatus,fearMessage);
      assert.match(singleStatus,/2022-06-01 đến 2024-03-01.*0\/91 tuần.*637\/637 ngày/);
      assert.equal(await single.locator('#save').isEnabled(),false);
      assert.equal(initial.btc.flex.dynamic.find(row=>row.id==='fear').enabled,true);
      assert.equal(initial.btc.flex.hardFilters.find(row=>row.indicatorId==='fear').enabled,true);
      if(kind==='default')await shot(status,'F01-single-missing');
    } else {
      assert.match(singleStatus,/Hoàn tất 1 lần test/);
      await single.locator('#save').click();
      await single.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
      const {runs}=await page.evaluate(()=>MISV200Journal.read('BTC'));
      const saved=runs[0].run;
      assert.equal(saved.provenance.inputMode,kind==='pinned'?'pinned':'network');
      assert.equal(saved.results[0].flex.dynamic.find(row=>row.id==='fear').enabled,kind==='pinned');
      if(kind==='pinned'){
        const pin=await page.evaluate(()=>pinnedResearchSnapshot('BTC'));
        assert.equal(saved.provenance.snapshotId,pin.snapshotId);
        assert.equal(pin.schema,2);
      }
    }
    await single.getByRole('button',{name:'Auto Backtest',exact:true}).click();
    const auto=autoFor(page);
    const autoOutput=await runAuto(auto,pinned);
    const autoStatus=await autoOutput.textContent();
    if(blocked){
      assert.match(autoStatus,fearMessage);
      assert.match(autoStatus,/Trong mẫu.*2022-06-01 đến 2023-01-01.*0\/30 tuần/);
      assert.equal(await auto.locator('#v200-save').isEnabled(),false);
      assert.equal((await page.evaluate(()=>MISV200Journal.read('BTC'))).runs.length,0);
      if(kind==='default')await shot(autoOutput,'F01-auto-missing');
    }else{
      assert.match(autoStatus,/Hoàn tất · Chưa lưu/);
      assert.doesNotMatch(autoStatus,fearMessage);
      assert.match(await auto.locator('#summary').textContent(),/Thiếu dữ liệu 0/);
    }
    assert.deepEqual(await drafts(page),initial);
    log('F01',{kind,single:singleStatus,auto:autoStatus,draftPreserved:true});
  }finally{await context.close();}
}

async function checkRules(browser,width) {
  const {context,page}=await contextFor(browser,width);
  try{
    await page.evaluate(()=>{
      const draft=MISStrategy.draftV2('BTC');
      draft.flex.threshold=0;
      draft.flex.hardFilters=[];
      draft.flex.dynamic=[{id:'day-rsi',type:'RSI',tf:'1D',p:7,q:14,s:9,window:1,op:'ge',limit:0,weight:100,enabled:true}];
      MISStrategy.saveV2('BTC',{...draft,mode:'B'});
    });
    await page.reload();
    const single=singleFor(page);
    const openRules=async tool=>{
      const summary=tool.locator('details:has(> #rulesOpen) > summary');
      await open(summary);
      const button=tool.locator('#rulesOpen');
      assert.equal(await button.isVisible(),true);
      if(width===390)await button.tap();else await button.press('Enter');
      const dialog=tool.locator('#rulesDialog[open]');
      await dialog.waitFor();
      assert.match(await dialog.locator('#rulesTitle').textContent(),/CES-B/);
      assert.ok(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      return dialog;
    };
    const fill=async (dialog,selector,value)=>dialog.locator(selector).fill(String(value));
    const press=async (dialog,id)=>{
      const button=dialog.locator('#'+id);
      if(width===390)await button.tap();else await button.click();
    };
    const pct=kind=>'[data-k="'+kind+'"][data-i="0"][data-f="pct"]';
    const initial=await drafts(page);
    let dialog=await openRules(single);
    await fill(dialog,pct('buy'),95);
    await press(dialog,'rulesSave');
    await dialog.locator('#rulesError').filter({hasText:/./}).waitFor();
    assert.deepEqual(await drafts(page),initial);
    await fill(dialog,pct('buy'),35);
    await fill(dialog,pct('sell'),80);
    await press(dialog,'rulesSave');
    await dialog.locator('#rulesError').filter({hasText:/./}).waitFor();
    assert.deepEqual(await drafts(page),initial);
    await fill(dialog,pct('sell'),27);
    await fill(dialog,'#trail',101);
    await press(dialog,'rulesSave');
    await dialog.locator('#rulesError').filter({hasText:/./}).waitFor();
    assert.deepEqual(await drafts(page),initial);
    await fill(dialog,'#trail',17);
    assert.match(await dialog.locator('#trailingAllocation').textContent(),/33\.00%/);
    if(width===390)await shot(dialog,'F03-rules-single-390');
    await press(dialog,'rulesSave');
    await dialog.waitFor({state:'hidden'});
    const saved=await drafts(page);
    assert.deepEqual(saved.btc.rules.B.buy.map(row=>row.pct),[35,30,35]);
    assert.deepEqual(saved.btc.rules.B.sell.map(row=>row.pct),[27,40]);
    assert.equal(saved.btc.rules.B.trail,17);
    assert.deepEqual(saved.btc.rules.A,initial.btc.rules.A);
    assert.deepEqual(saved.eth,initial.eth);
    assert.equal(saved.btc.mode,'B');

    await page.reload();
    assert.deepEqual(await drafts(page),saved);
    await single.getByRole('button',{name:'Auto Backtest',exact:true}).click();
    const auto=autoFor(page);
    const editor=auto.frameLocator('iframe[data-research-editor]');
    dialog=await openRules(editor);
    assert.equal(await dialog.locator(pct('buy')).inputValue(),'35');
    assert.equal(await dialog.locator(pct('sell')).inputValue(),'27');
    assert.equal(await dialog.locator('#trail').inputValue(),'17');
    if(width===390)await shot(dialog,'F03-rules-auto-390');
    await fill(dialog,'#trail',20);
    await press(dialog,'rulesCancel');
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual(await drafts(page),saved);
    dialog=await openRules(editor);
    await fill(dialog,'#trail',18);
    await press(dialog,'rulesSave');
    await dialog.waitFor({state:'hidden'});
    const shared=await drafts(page);
    assert.deepEqual(shared,{...saved,btc:{...saved.btc,rules:{...saved.btc.rules,B:{...saved.btc.rules.B,trail:18}}}});

    await runAuto(auto);
    await auto.locator('#v200-save').click();
    await auto.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const history=()=>page.evaluate(()=>MISV200Journal.read('BTC'));
    const first=(await history()).runs.find(({run})=>run.v200==='auto').run;
    assert.equal(first.mode,'B');
    assert.deepEqual(first.results[0].rules,shared.btc.rules.B);
    await auto.getByRole('button',{name:'Single Test',exact:true}).click();
    await runSingle(single);
    await single.locator('#save').click();
    await single.locator('#status').filter({hasText:'Đã lưu vào nhật ký.'}).waitFor();
    const second=(await history()).runs.find(({run})=>run.v200==='single').run;
    assert.equal(second.mode,'B');
    assert.deepEqual(second.results[0].rules,first.results[0].rules);
    log('F03',{width,mode:'B',input:width===390?'touch':'keyboard',rules:shared.btc.rules.B,
      invalidBuySellAndTrailingRejected:true,savedReloadedAndShared:true,cancelPreserved:true});
  }finally{await context.close();}
}

async function main(){
  if(out)await mkdir(out,{recursive:true});
  const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(x=>x!=='--single-process')});
  try{
    if(part!=='F03')for(const kind of ['default','zero-weight','fear-disabled','pinned'])await checkFear(browser,kind);
    if(part!=='F01')for(const width of (process.env.MIS_F007_RULE_WIDTHS||'1536,390').split(',').map(Number))await checkRules(browser,width);
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
