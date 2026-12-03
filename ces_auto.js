'use strict';const $=id=>document.getElementById(id),day=86400000,status=s=>$('status').textContent=s;let imported=null;for(const k of Object.keys(CESLibrary))$("library").add(new Option(k,k));$("library").onchange=()=>{imported=CESLibrary[$("library").value]||null;$("importStatus").textContent=imported?"Ứng viên đã chọn; Hard Filter sẽ được khóa khi chạy":"Optimizer hiện tại";if(imported){if(window.parent===window)$("coin").value=imported.coin;$("mode").value=imported.mode}};let stopped=false,busy=false,report=null;
const workspace = window.parent !== window ? window.parent.MISStrategy : null;
let assetRevision = 0;
let pendingSnapshot;
let selectedResearchCandidate;
let savedVisualRun;
const fmt=x=>Number.isFinite(x)?x.toLocaleString('vi-VN',{maximumFractionDigits:2}):'—';$('to').value=new Date(Date.now()-day).toISOString().slice(0,10);$('stop').onclick=()=>{stopped=true;status('Đang dừng sau cấu hình hiện tại…')};$('import').onchange=async()=>{try{const x=JSON.parse(await $('import').files[0].text());if(!x.flex||!x.rules)throw Error('Cần JSON ứng viên có flex và rules');CESDynamic.validate(x.flex.dynamic);MISCES.validateRules(x.rules);if(![x.flex.threshold,x.flex.btcDrawdown].every(v=>Number.isFinite(v)&&v>=0&&v<=100))throw Error('Ngưỡng không hợp lệ');imported=x;$('importStatus').textContent='Đã nhập ứng viên';}catch(e){imported=null;$('importStatus').textContent=e.message}};$('run').onclick=async()=>{if(busy)return;
const revision = assetRevision;
const isCurrentAsset = () => revision === assetRevision;
const runStatus = message => { if (isCurrentAsset()) status(message); };
busy=true;stopped=false;report=null;pendingSnapshot=null;savedVisualRun=null;
if(workspace) $('v200-save').disabled=true;
selectedResearchCandidate=undefined;$('run').disabled=true;$('stop').disabled=false;document.querySelectorAll('[data-export]').forEach(x=>x.disabled=true);$('researchAudit').replaceChildren();$('candidate-details').replaceChildren();$('exportSize').textContent='';$('results').textContent='';$('summary').textContent='';$('rank-objectives').hidden=true;$('progress').value=0;try{const coin=$('coin').value,shared=workspace?.draftV2(coin) ?? standaloneResearchDraft();
const mode=(workspace && shared.mode) || $('mode').value,from=$('from').value,to=$('to').value,f=Date.parse(from+'T00:00:00Z'),t=Date.parse(to+'T00:00:00Z'),capital=+$('capital').value,fee=+$('fee').value,slippage=+$('slip').value,mdd=+$('mdd').value,mae=+$('mae').value,goal=$('goal').value,n=+$('count').value;if(!(f<t&&capital>0&&fee>=0&&fee<100&&slippage>=0&&slippage<100&&mdd>=0&&mdd<=100&&mae>=0&&mae<=100))throw Error('Kiểm tra ngày, vốn, phí và giới hạn rủi ro');const research=workspace?"v200":$("research").value;if(research==='grid'&&mode!=='A')throw Error('RA01 Sensitivity chỉ hỗ trợ CES-A');const originalBase=workspace?shared.flex:research==='grid'?CESLibrary.RA01.flex:imported?.flex||shared?.flex||CESShared.load();const base=CESAuto.lock(workspace?workspace.activeFlex(originalBase):originalBase);let saved={};try{saved=JSON.parse(localStorage.getItem('mis-ces-trading-rules-v139')||'{}')}catch{}const rules=(workspace?shared.rules[mode]:research==='grid'?CESLibrary.RA01.rules:imported?.rules)||shared?.rules?.[mode]||saved[mode]||{buy:mode==='A'?[{drop:0,pct:100}]:[{drop:0,pct:30},{drop:10,pct:30},{drop:20,pct:40}],sell:[{gain:100,pct:25},{gain:200,pct:40}],trail:15};MISCES.validateRules(rules);const usePinned=$('usePinned').checked;
const splitInput = $('split').value;
const split = Date.parse(splitInput + 'T00:00:00Z');
if (!Number.isFinite(split) || split <= f + day || split >= t - day) throw Error('Mốc ngoài mẫu phải nằm trong khoảng test');
const types = [...document.querySelectorAll('[data-type]:checked')].map(input => input.value);
if (!types.length && ['buy', 'full'].includes(research)) throw Error('Chọn chỉ báo');
const snapshot=usePinned?await restorePinnedResearch(coin,t):workspace?await buildResearchInput(coin,t,{retrospective:true}):await (async()=>{
const assetBars=await fullDaily(coin);
const btcBars=coin==='BTC'?assetBars:await fullDaily('BTC');
return researchSnapshot(coin,assetBars,btcBars,await fearDaily(),t);
})();
if(stopped){runStatus('Đã dừng');return}
const {a,b,start,end,fear,snapshotId}=snapshot;
const researchFearPolicy=snapshot.fearRetro?.policy;
if(f<start||t>end)throw Error('Khoảng ngày ngoài dữ liệu: '+MISCES.iso(start)+' – '+MISCES.iso(end));const bars=a.filter(x=>x.t>=f&&x.t<split),holdout=a.filter(x=>x.t>=split&&x.t<=t),results=[],all=[];let onlyMDD=0,onlyMAE=0,both=0,missing=0,errors=0,noTrade=0,rejected=0,done=0;const seen=new Set();let inSampleFearIssue, outOfSampleFearIssue;
const needsWeeklyFear = flex => flex.dynamic.some(row => row.enabled && row.type==='Fear' && row.tf==='1W');
const explainFear = (flex, cfg, sample) => workspace && needsWeeklyFear(flex)
  ? window.parent.MISV200.researchFearIssue(snapshot,CESDynamic.signals(a,b,fear,cfg).signals,sample)
  : undefined;
const key=(flex,rules)=>JSON.stringify([flex,rules]);async function trial(flex,trialRules,phase){flex=CESAuto.lock(workspace?workspace.activeFlex(flex):flex);if(stopped||done>=n||seen.has(key(flex,trialRules)))return;seen.add(key(flex,trialRules));try{const cfg={flex,threshold:flex.threshold,capital,fee,slippage,rules:trialRules,researchFearPolicy};const r=CESAuto.evaluate(a,b,fear,bars,cfg,mode);if(!r){inSampleFearIssue ??= explainFear(flex,cfg,bars);missing++;all.push({flex,rules:trialRules,phase,status:'missing'})}else{const x=Math.abs(r.mdd)>mdd,y=Math.abs(r.mae)>mae,row={...r,candidateOrdinal:done,calmar:r.mdd?r.cagr/Math.abs(r.mdd):null,flex,rules:trialRules,phase,baseline:done===0,status:!r.buyCount?'noTrade':x&&y?'both':x?'MDD':y?'MAE':'pass'};all.push(row);if(!r.buyCount)noTrade++;else if(x||y){rejected++;if(x&&y)both++;else if(x)onlyMDD++;else onlyMAE++}else results.push(row)}}catch(e){errors++;all.push({flex,rules:trialRules,phase,status:'error',error:e.message})}done++;if(isCurrentAsset())$('progress').value=100*done/n;runStatus(`${phase} · ${done}/${n} · Đạt ${results.length}`);await new Promise(r=>setTimeout(r,0))}function leaders(){const counts=new Map();return [...(results.length?results:all.filter(r=>r.buyCount))].sort((x,y)=>CESAuto.rank(y,goal)-CESAuto.rank(x,goal)).filter((r,i,arr)=>arr.findIndex(z=>CESAuto.signature(z)===CESAuto.signature(r))===i).filter(r=>{const k=JSON.stringify(r.flex);const n=counts.get(k)||0;counts.set(k,n+1);return n<2}).slice(0,20)}if(workspace){
 const search=readSearchScope();
 for(const flex of CESAuto.variantsV2(base,n,163,search)) {
   if(stopped)break;
   await trial(flex,rules,'Phạm vi đã chọn');
 }
}else await trial(base,rules,'Gốc');if(research==='ablation')for(const flex of CESResearch.ablate(base)){if(stopped||done>=n)break;await trial(flex,rules,'Ablation')}if(research==='grid')for(const flex of CESRobust.grid(base,n)){if(stopped||done>=n)break;await trial(flex,rules,'Sensitivity RA01')}if(research==='buy'||research==='full'){const budget=research==='full'?Math.floor(n*.6):Math.floor(n*.85);for(const flex of CESAuto.variants(base,budget,163,{types})) {if(stopped)break;await trial(flex,rules,'BUY')}}if(research==='sell'||research==='full'){const parents=research==='sell'?[{flex:base,rules}]:leaders();const cap=research==='full'?Math.floor(n*.85):n;for(const parent of parents){for(let i=0;i<Math.max(1,Math.floor((cap-done)/Math.max(1,parents.length-parents.indexOf(parent))))&&done<cap&&!stopped;i++){const r=JSON.parse(JSON.stringify(parent.rules));r.sell=[{gain:[50,100,150][i%3],pct:[20,25,30][Math.floor(i/3)%3]},{gain:[200,250,300][Math.floor(i/9)%3],pct:[30,40,50][Math.floor(i/27)%3]}];r.trail=[10,15,20,25][Math.floor(i/81)%4];await trial(parent.flex,r,'SELL')}}}if(['buy','full','stable'].includes(research)){const parents=research==='stable'?[{flex:base,rules}]:leaders();for(const parent of parents)for(const flex of CESAuto.neighbors(parent.flex,n-done)){if(stopped)break;await trial(flex,parent.rules,'Độ nhạy')}}if(!stopped && inSampleFearIssue && all.every(row=>row.status==='missing' && needsWeeklyFear(row.flex))){
  throw Error('Trong mẫu · '+inSampleFearIssue);
}
const selected=leaders();const validation=[...new Set([...results,...selected])];let validated=0;for(const r of validation){if(stopped)break;try{
  const cfg={flex:r.flex,threshold:r.flex.threshold,capital,fee,slippage,rules:r.rules,researchFearPolicy};
  r.outOfSample=CESAuto.evaluate(a,b,fear,holdout,cfg,mode);
  if(!r.outOfSample)outOfSampleFearIssue ??= explainFear(r.flex,cfg,holdout);
}catch(e){r.outOfSampleError=e.message}validated++;runStatus(`OOS ${validated}/${validation.length}`);await new Promise(r=>setTimeout(r,0))}for(const r of validation){const o=r.outOfSample;r.oosStatus=!o?(stopped?"Chưa kiểm tra":"Thiếu dữ liệu"):!o.buyCount?"Chưa có giao dịch":Math.abs(o.mdd)>mdd||Math.abs(o.mae)>mae||o.roi<0?"Không đạt":"Đạt giới hạn";}const audit={dataAudit:CESRobust.coverage(a,bars),robustness:CESRobust.analyze(all,research==='grid'),benchmark:CESResearch.benchmark(bars,{capital,fee,slippage}),gateOnly:workspace?null:CESResearch.metrics(CESResearch.gates(a,b,fear,bars,{flex:base,capital,fee,slippage,rules},mode)),fixedCandidateWindows:[],prefixAudit:[],replay:null};if(!stopped&&selected.length){const r=selected[0],cfg={flex:r.flex,capital,fee,slippage,rules:r.rules,researchFearPolicy};const replay=CESAuto.evaluate(a,b,fear,bars,cfg,mode);audit.replay={sameEngine:true,match:CESAuto.signature(r)===CESAuto.signature(replay)&&r.final===replay.final};const dates=r.trades.filter(x=>x.action.startsWith('BUY')).map(x=>Date.parse(x.date+'T00:00:00Z'));audit.prefixAudit=CESResearch.audit(a,b,fear,cfg,dates);for(const [lo,hi] of [['2017-01-01','2021-12-31'],['2022-01-01','2024-12-31'],['2025-01-01',to]]){const w=a.filter(x=>x.t>=Date.parse(lo)&&x.t<=Date.parse(hi));if(w.length<2||w[0].t!==Date.parse(lo)){audit.fixedCandidateWindows.push({lo,hi,status:'Thiếu phạm vi dữ liệu'});continue}const z=CESAuto.evaluate(a,b,fear,w,cfg,mode);audit.fixedCandidateWindows.push({lo,hi,metrics:CESResearch.metrics(z),status:!z?'Thiếu dữ liệu':!z.buyCount?'Chưa giao dịch':'Có giao dịch'})}}const fullBars=a.filter(x=>x.t>=f&&x.t<=t);for(const r of validation){if(stopped)break;try{const z=CESAuto.evaluate(a,b,fear,fullBars,{flex:r.flex,capital,fee,slippage,rules:r.rules,researchFearPolicy},mode);if(z){CESRobust.annual(z,fullBars,capital);r.fullPeriod=CESResearch.metrics(z)}}catch(e){r.fullPeriodError=e.message}await new Promise(r=>setTimeout(r,0))}audit.periods={inSample:[from,MISCES.iso(bars.at(-1).t)],outOfSample:[MISCES.iso(holdout[0].t),to],full:[from,to]};CESRobust.annual(audit.benchmark,bars,capital);if(audit.gateOnly)CESRobust.annual(audit.gateOnly,bars,capital);const variants={length:done};results.sort((a,b)=>CESAuto.rank(b,goal)-CESAuto.rank(a,goal));const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),x=>x.toString(16).padStart(2,'0')).join('');const provenance={schema:3,indicatorSchema:workspace?2:undefined,runId:crypto.randomUUID(),base,types,snapshotId,inputMode:usePinned?"pinned":"network",closedThrough:MISCES.iso(end),effectiveStrategyId:await researchHash(base),originalBase,originalBaseHash:await digest(originalBase),effectiveBaseHash:await digest(base),configPolicy:workspace?'v200-fixed-predicate':'auto-lock-v1',configHash:await digest({base,rules,types,coin,mode,from,to,capital,fee,slippage,mdd,mae,goal,research,split,n,seed:163}),dataHash:await digest({a,b,fear:fear instanceof Map?[...fear.entries()]:fear})};
const fearRetro=researchFearProvenance(snapshot,f,t);
if(fearRetro)provenance.fearRetro=fearRetro;
const completedReport={...(workspace?{v200:'auto'}:{}),searchGoal:goal,version:workspace?'2.0.0':'1.6.6.3',provenance,partial:stopped,audit,locks:workspace?{strategicFilters:base.hardFilters}:{btcDrawdownMin:40,belowEMA200:true},research,split:splitInput,selected,coin,mode,from,to,capital,fee,slippage,rules,goal,mdd,mae,seed:163,requested:n,generated:variants.length,done,missing,errors,noTrade,rejected,onlyMDD,onlyMAE,both,results,all};
if (isCurrentAsset()) {
  report = completedReport;
  pendingSnapshot=workspace&&!stopped?snapshot:null;
  renderAuto();
  if(workspace) $('v200-save').disabled=!pendingSnapshot;
}
if(workspace){
  const notes = [inSampleFearIssue && 'Trong mẫu · '+inSampleFearIssue,
    outOfSampleFearIssue && 'Ngoài mẫu · '+outOfSampleFearIssue].filter(Boolean);
  runStatus(stopped?'Đã dừng · không lưu kết quả một phần':['Hoàn tất · Chưa lưu',...notes].join(' · '));
  return;
}
try {
  if (!completedReport.partial || !workspace && !(await autoStore())) await autoStore(completedReport);
  workspace?.record(completedReport);
  runStatus(stopped ? 'Đã dừng · giữ báo cáo trước đó nếu có' : 'Hoàn tất · đã lưu trên thiết bị');
} catch (error) {
  runStatus('Đã chạy xong; lỗi lưu: ' + error.message);
}
} catch (error) {
  runStatus('Lỗi: ' + error.message);
} finally {
  busy = false;
  $('run').disabled = false;
  $('stop').disabled = true;
}
};
document.querySelectorAll('[data-export]').forEach(btn=>btn.onclick=async()=>{const current = report;if(!current)return;const kind=btn.dataset.export;btn.disabled=true;try{const data=MISReport.bytes(kind==='compact'?MISReport.compact(current):kind==='summary'?MISReport.compact(current,true):current);const blob=kind==='gzip'?await MISReport.gzip(data):new Blob([data],{type:'application/json'});if(report!==current)return;const size=(blob.size/1024).toLocaleString('vi-VN',{maximumFractionDigits:1})+' KB';$('exportSize').textContent=kind+': '+size;if(confirm('Tải báo cáo '+kind+' ('+size+')?'))MISReport.download(blob,'MIS_'+current.coin+'_'+current.mode+'_'+kind+(kind==='gzip'?'.json.gz':'.json'));}catch(e){if(report===current)$('exportSize').textContent=e.message}finally{btn.disabled=!report}});
MISReportSync.mount(()=>report);

function renderAuto(){const {results,selected,done,noTrade,rejected,onlyMDD,onlyMAE,both,missing,errors,coin,mode,requested:n,audit}=report;MISReport.render(audit,$('researchAudit'));$('summary').textContent=`Đạt ${results.length} / ${done} · Không giao dịch ${noTrade} · Vượt rủi ro ${rejected} · Chỉ MDD ${onlyMDD} · Chỉ MAE ${onlyMAE} · Cả hai ${both} · Thiếu dữ liệu ${missing} · Lỗi ${errors}`;const display=workspace?workspace.ranked(report):selected;
  if (workspace) {
    const ranking = workspace.ranking(report);
    $('rank-objectives').hidden = false;
    $('rank-objective-note').textContent = (ranking.missing ? ranking.missing + ' ứng viên thiếu chỉ số. ' : '') +
      'Mục tiêu khi chạy: ' + String(report.searchGoal ?? report.goal ?? '—').toUpperCase() +
      '. Đổi mục tiêu hiển thị xếp lại kết quả đã lưu.';
    const objective = $('rank-objective');
    objective.value = ranking.goal;
    objective.onchange = () => { workspace.setViewGoal(report,objective.value); renderAuto(); };
  }if(workspace&&display.length)$('summary').textContent+=' · Hiển thị '+display.length+'/'+workspace.eligibleInSample(report).length+' ứng viên đạt trong mẫu';$('results').innerHTML='<table><thead><tr><th>Top</th><th>CES</th><th>ROI IS</th><th>CAGR IS</th><th>MDD</th><th>MAE</th><th>OOS (tham khảo)</th><th>MFI</th><th>Ghi chú</th></tr></thead><tbody>'+display.map((r,i)=>`<tr><td>${i+1}${r.baseline?' (gốc)':''}</td><td><button type="button" data-i="${i}" aria-label="Xem ứng viên hạng ${i+1}">CES-${mode}${String((r.candidateOrdinal??i)+1).padStart(2,"0")}</button></td><td class="${r.roi>=0?'positive':'negative'}">${fmt(r.roi)}%</td><td>${fmt(r.cagr)}%</td><td class="negative">${fmt(r.mdd)}%</td><td class="negative">${fmt(r.mae)}%</td><td>${!r.outOfSample || !Number.isFinite(r.outOfSample.roi)?'N/A · Thiếu dữ liệu':!r.outOfSample.buyCount?'Không giao dịch':fmt(r.outOfSample.roi)+'%'}</td><td>${workspace?fmt(workspace.normalizedWeights(r.flex.dynamic).reduce((sum,weight,i)=>sum+(r.flex.dynamic[i].type==='MFI'?weight:0),0))+'%':'—'}</td><td>${workspace&&!report.provenance.indicatorSchema?'Lịch sử':'—'}</td></tr>`).join('')+'</tbody></table>';if(workspace&&!display.length)$('results').textContent='Không có ứng viên hợp lệ.';
  if (workspace && display.length) {
    const table = $('results').querySelector('table');
    for (const tr of table.rows) {
      const cells = [...tr.cells];
      if (tr.parentElement.tagName === 'TBODY') {
        const button = cells[1].querySelector('button');
        button.textContent = 'Top ' + cells[0].textContent.trim().split(' ')[0];
        cells[0].replaceChildren(button);
      }
      for (const idx of [1, 6, 7, 8]) cells[idx].remove();
    }
  }
  const resultsPanel = $('results');
  const details = $('candidate-details');
  details.replaceChildren();
  if (workspace) details.textContent = 'Chọn một ứng viên để xem chi tiết.';

  function openSingle(row, index) {
    const { runId, inputMode, snapshotId } = report.provenance;
    window.parent.MISResearchNavigation.openSingle({
      coin, mode, flex: row.flex, rules: row.rules, runId, inputMode, snapshotId,
      id: workspace.candidateId(report, row), historical: !report.provenance.indicatorSchema, rank: index + 1, from: report.from, to: report.to,
      capital: report.capital, fee: report.fee, slippage: report.slippage,
    });
  }

  function showCandidate(row,index,button) {
    const panel = document.createElement(workspace ? 'div' : 'details');
      if (!workspace) panel.open = true;
      const title = document.createElement('summary');
      title.textContent = (index < 0 ? 'Cấu hình đã chọn · Ngoài Top 20' : 'Cấu hình #' + (index + 1)) + ' · ' + coin + ' CES-' + mode;
      if (workspace) selectedResearchCandidate = workspace.candidateId(report,row);
      for (const sibling of resultsPanel.querySelectorAll('[data-selected]')) sibling.removeAttribute('data-selected');
      button?.closest('tr').setAttribute('data-selected', '');
      if (workspace) {
        const oos = document.createElement('details');
        const label = document.createElement('summary');
        label.textContent = 'Kết quả ngoài mẫu';
        const value = document.createElement('p');
        value.textContent = row.outOfSample?.buyCount ? 'ROI ' + fmt(row.outOfSample.roi) + '%' :
          row.outOfSample ? 'Không giao dịch' : 'Thiếu dữ liệu';
        oos.append(label, value);
        window.parent.MISV200.renderTested(panel, report, row, report === savedVisualRun, {oos});
      }
      const pre = document.createElement('pre');
      pre.style.whiteSpace = 'pre-wrap';
      pre.textContent = JSON.stringify(row, null, 2);
      const save = document.createElement('button');
      save.textContent = 'Xuất ứng viên';
      save.onclick = () => MISReport.download(new Blob([
        JSON.stringify({ flex: row.flex, rules: row.rules, mode, coin }, null, 2),
      ], { type: 'application/json' }), 'MIS_candidate.json');
      const apply = document.createElement('button');
      apply.textContent = workspace ? 'Mở trong Single Test' : 'Áp dụng Optimizer';
      apply.onclick = () => {
        if (workspace) { openSingle(row, index); return; }
        if (!confirm('Cập nhật cấu hình dùng chung Optimizer và Live Monitor?')) return;
        const draft = standaloneResearchDraft();
        saveStandaloneResearchDraft({ ...draft, flex: row.flex, rules: { ...draft.rules, [mode]: row.rules } });
        location.href = 'ces_optimizer.html?v=1641';
      };
      if (workspace) {
        const raw = document.createElement('details');
        const label = document.createElement('summary');
        label.textContent = 'Dữ liệu ứng viên';
        raw.append(label, pre);
        panel.append(save, apply, raw);
      } else panel.append(title, save, apply, pre);
      details.replaceChildren(panel);
      if (workspace && selectedResearchCandidate === workspace.candidateId(report,row)) {
        panel.querySelector('summary')?.setAttribute('tabindex','0');
      } else title.focus();
  }

  resultsPanel.querySelectorAll('[data-i]').forEach(button => {
    const index = Number(button.dataset.i);
    button.onclick = () => showCandidate(display[index],index,button);
  });
if (workspace && !selectedResearchCandidate && display.length) selectedResearchCandidate = workspace.candidateId(report,display[0]);
if (workspace && selectedResearchCandidate) {
  const index = display.findIndex(row => workspace.candidateId(report,row) === selectedResearchCandidate);
  if (index >= 0) resultsPanel.querySelector('[data-i="' + index + '"]')?.click();
  else {
    const previous = workspace.eligibleInSample(report).find(row => workspace.candidateId(report,row) === selectedResearchCandidate);
    if (previous) showCandidate(previous,-1,null);
  }
}
document.querySelectorAll('[data-export]').forEach(x=>x.disabled=false);$('exportSize').textContent='Chọn loại báo cáo để xem dung lượng trước khi tải.';$('progress').value=report.partial?100*done/n:100;status(report.partial?'Đã dừng · kết quả một phần':'Hoàn tất nghiên cứu')}
async function autoStore(value) {
  const coin = value?.coin ?? $('coin').value;
  return withResearchReports(value === undefined ? 'readonly' : 'readwrite', async store => {
    if (value === undefined) {
      if (!workspace) return readResearchRecord(store, 'auto-latest');
      const saved = await readResearchPointer(store, 'auto-asset:' + coin, 'auto-latest');
      return saved?.coin === coin ? saved : undefined;
    }
    if (!workspace) {
      store.put(value, researchStorageKey('auto-latest'));
      return;
    }
    const version = researchStorageKey('auto-run:' + value.provenance.runId);
    // The report and both pointers commit together. Duplicate IDs abort all three.
    await storageRequest(store.add(value, version));
    store.put(version, researchStorageKey('auto-asset:' + coin));
    store.put(version, researchStorageKey('auto-mode:' + coin + ':' + value.mode));
  });
}

function clearDraftResults(message) {
  assetRevision++;
  stopped = true;
  report = null;
  savedVisualRun = null;
  pendingSnapshot = null;
  $('v200-save').disabled = true;
  for (const id of ['results','summary','researchAudit','exportSize','candidate-details']) $(id).replaceChildren();
  document.querySelectorAll('[data-export]').forEach(button => { button.disabled = true; });
  $('progress').value = 0;
  $('rank-objectives').hidden = true;
  selectedResearchCandidate = undefined;
  status(message);
}
function refreshDraft() {
  const {mode}=workspace.draftV2($('coin').value);
  if (mode) $('mode').value = mode;
  refreshSearchScope();
}
if (workspace) {
  $('coin').addEventListener('change', () => {
    clearDraftResults('Chọn phạm vi hoặc khôi phục báo cáo của tài sản này.');
    refreshDraft();
  });
  $('mode').addEventListener('change', () => {
    const coin = $('coin').value;
    const draft = workspace.draftV2(coin);
    const provenance = draft.provenance && {...draft.provenance, edited:true};
    workspace.saveV2(coin,{...draft,mode:$('mode').value,provenance});
    window.parent.MISV200.notifyDraft({coin,source:window});
  });
  window.parent.MISV200.onDraft(event => {
    if (event.detail.coin !== $('coin').value) return;
    if (report && report === savedVisualRun && !busy) {
      status('Đang xem kết quả đã lưu. Cài đặt mới sẽ dùng ở lần chạy sau.');
    } else {
      clearDraftResults('Cài đặt đã đổi. Chạy lại để cập nhật kết quả.');
    }
    refreshDraft();
  });
  window.addEventListener('workspace-visible', refreshDraft);
}
const restoreAuto = document.createElement('button');
restoreAuto.id = 'v200-restore';
restoreAuto.textContent = 'Khôi phục báo cáo gần nhất';
restoreAuto.onclick = async () => {
  if (busy) return;
  const revision = assetRevision;
  busy = true;
  $('run').disabled = true;
  restoreAuto.disabled = true;
  try {
    const saved = await autoStore();
    if (revision !== assetRevision) return;
    if (!saved || !Array.isArray(saved.selected) || !Array.isArray(saved.all)) {
      throw Error('Chưa có báo cáo Auto Backtest');
    }
    report = saved;
    pendingSnapshot=null;
    if(workspace) $('v200-save').disabled=true;
    for (const [id, key] of Object.entries({ coin: 'coin', mode: 'mode', from: 'from', to: 'to',
      capital: 'capital', fee: 'fee', slip: 'slippage', mdd: 'mdd', mae: 'mae', goal: 'goal',
      count: 'requested', split: 'split', research: 'research' })) {
      if (saved[key] != null) $(id).value = saved[key];
    }
    renderAuto();
    status('Đã khôi phục ' + saved.done + ' lượt · ' + saved.version);
  } catch (error) {
    if (revision === assetRevision) status(error.message);
  } finally {
    busy = false;
    $('run').disabled = false;
    restoreAuto.disabled = false;
  }
};
$('run').after(restoreAuto);

function typeSearchOptions() {
  const fields = [
    ['Ngưỡng chỉ báo', ['limit']],
    ['Chu kỳ và tham số', ['p', 'q', 's']],
    ['Khung thời gian', ['tf']],
    ['Trọng số', ['weight']],
    ['Tổ hợp và bộ lọc', ['combination', 'hardFilters']],
    ['Ngưỡng CES', ['threshold']],
  ];
  for (const [label, keys] of fields) {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = label;
    const rows = keys.map(key => document.querySelector('[data-v200-search="' + key + '"]'));
    rows[0].before(fieldset);
    fieldset.append(legend, ...rows);
  }
  for (const original of document.querySelectorAll('#v200-search-scope [data-values]')) {
    const group = original.closest('[data-v200-search]').dataset.v200Search;
    const label = original.getAttribute('aria-label');
    const values = original.value.split(',').map(value => value.trim());
    original.removeAttribute('data-values');
    const list = document.createElement('div');
    list.className = 'mis-scope-values';
    if (group === 'tf') {
      const select = document.createElement('select');
      select.multiple = true;
      select.size = 3;
      select.dataset.values = '';
      select.setAttribute('aria-label', label);
      for (const frame of ['1D', '1W', '1M']) select.add(new Option(frame, frame, false, values.includes(frame)));
      list.append(select);
    } else {
      const addValue = value => {
        const entry = document.createElement('div');
        const input = document.createElement('input');
        input.type = 'number';
        input.step = 'any';
        input.value = value;
        input.dataset.values = '';
        input.setAttribute('aria-label', label);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Xóa giá trị';
        remove.onclick = () => entry.remove();
        entry.append(input, remove);
        list.insertBefore(entry, add);
      };
      const add = document.createElement('button');
      add.type = 'button';
      add.textContent = 'Thêm giá trị';
      add.onclick = () => addValue('');
      list.append(add);
      values.forEach(addValue);
    }
    original.replaceWith(list);
  }
}

function readSearchScope(){
  return Object.fromEntries([...document.querySelectorAll('[data-v200-search]')].filter(row=>row.querySelector('input').checked).map(row=>{
    const group=row.dataset.v200Search;
    const select=row.querySelector('select:not([data-values])');
    const id=select?.value;
    if(group==='combination'){
      const ids=[...select.selectedOptions].map(option=>option.value);
      if(!ids.length||ids.length>8)throw Error('Chọn từ 1 đến 8 chỉ báo để thử tổ hợp.');
      return [group,{enabled:true,ids,values:Array.from({length:2**ids.length},(_,index)=>index)}];
    }
    const types = group === 'hardFilters';
    const inputs = [...row.querySelectorAll('[data-values]')];
    const values = types ? [false, true] : group === 'tf'
      ? [...inputs[0].selectedOptions].map(option => option.value)
      : inputs.map(input => input.valueAsNumber);
    if (!values.length || (!types && group !== 'tf' && values.some(value => !Number.isFinite(value)))) {
      throw Error('Nhập đầy đủ giá trị hợp lệ cho phạm vi tìm kiếm.');
    }
    if (select && !id) throw Error('Chưa chọn chỉ báo hoặc bộ lọc cần tối ưu.');
    return [group,{enabled:true,id,values}];
  }));
}
function refreshSearchScope(){
  if(!workspace)return;
  const {flex}=workspace.draftV2($('coin').value);
  for(const row of document.querySelectorAll('[data-v200-search]')){
    const select=row.querySelector('select:not([data-values])');
    if(!select)continue;
    const before=[...select.selectedOptions].map(option=>option.value);
    const group=row.dataset.v200Search;
    const eligible=group==='hardFilters'?flex.hardFilters:flex.dynamic.filter(item=>
      group==='limit'?['RSI','MFI','ADX','Fear'].includes(item.type):
      group==='p'?!['legacy','Fear'].includes(item.type):
      group==='q'?['EMA','SMA','RSI/SMA','MACD','BB'].includes(item.type):
      group==='s'?item.type==='MACD':
      group==='tf'?!['legacy','Fear'].includes(item.type):true);
    select.replaceChildren(...eligible.map(item=>new Option(
      group==='hardFilters'?item.type+' · '+item.id:window.parent.MISV200.describeIndicator(item).name,item.id)));
    if(eligible.some(item=>before.includes(item.id))){
      for(const option of select.options)option.selected=before.includes(option.value);
    }else {
      row.querySelector('input').checked=false;
      if(select.multiple)select.selectedIndex=-1;
    }
    row.querySelector('input').disabled=!eligible.length;
  }
}
if(workspace){
  $('count').replaceChildren(...[100,500,1000].map(count=>new Option(count,count)));
  typeSearchOptions();
  $('v200-search-scope').hidden=false;
  $('v200-save').hidden=false;
  for(const id of ['research','library','import']) $(id).closest('label').hidden=true;
  const typesControl=document.querySelector('[data-type]')?.closest('.grid');
  if(typesControl)typesControl.hidden=true;
  $('v200-edit-settings').onclick=()=>window.parent.MISV200.openSettings();
  $('v200-save').onclick=async()=>{
    const run=report,snapshot=pendingSnapshot;
    if(!run||!snapshot||run.partial)return;
    $('v200-save').disabled=true;
    try {
      await window.parent.MISV200.save(run,snapshot);
      if(report===run) { savedVisualRun = run; renderAuto(); status('Đã lưu vào nhật ký.'); }
    } catch(error){
      if(report===run){$('v200-save').disabled=false;status('Không lưu được: '+error.message);}
    }
  };
  window.addEventListener('workspace-visible',refreshSearchScope);
  window.MISAutoV200={open(saved){
    report=saved;
    savedVisualRun=saved;
    pendingSnapshot=null;
    $('v200-save').disabled=true;
    renderAuto();
    status('Đang xem kết quả đã lưu.');
  },refreshSearchScope};
  refreshDraft();
}
