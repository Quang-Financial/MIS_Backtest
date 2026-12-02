'use strict';
const $=id=>document.getElementById(id),day=86400000,status=s=>$('status').textContent=s,clone=x=>JSON.parse(JSON.stringify(x));
const base=CES13.load(), names={weekly:'RSI14 tuần',daily:'RSI14 ngày',ema:'EMA20/50 tuần',fear:'Fear & Greed',base:'RSI14/SMA14 tuần'},keys=Object.keys(names), legacyJournalKey='mis-ces-lab-journal-v1',journalKey=researchStorageKey(legacyJournalKey);
const riskClass=v=>Math.abs(v)>40?'risk-dark':Math.abs(v)>=20?'risk-bright':Math.abs(v)>=10?'risk-orange':'negative';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const workspaceStore = window.parent !== window ? window.parent.MISStrategy : null;
$('single-pinned').hidden = !workspaceStore;
$('single-source').hidden = !workspaceStore;
let candidate = null;
let runGeneration = 0;
const standalone = workspaceStore ? {} : standaloneResearchDraft();
Object.assign(base,CESShared.common(),standalone.flex);$('threshold').value=base.threshold;$('drawdown').value=base.btcDrawdown;$('emaGate').value=base.belowEMA200?'1':'0';
let rows=CESDynamic.legacy(base);try{const x=JSON.parse(localStorage.getItem('mis-ces-dynamic-v150'));if(Array.isArray(x))rows=x}catch{};
if (standalone.flex?.dynamic) rows=clone(standalone.flex.dynamic);
function render() {
  const shares = workspaceStore ? workspaceStore.normalizedWeights(rows, true) : [];
  const params = rows.map((row, i) => {
    const toggle = `<input type="checkbox" aria-label="Bật ${esc(CESDynamic.name(row))}" data-on="${i}" ${row.enabled ? 'checked' : ''}>`;
    const name = `<b>${esc(CESDynamic.name(row))}</b>`;
    const edit = `<button data-edit="${i}" aria-label="Sửa chỉ báo">✎</button>`;
    const remove = `<button data-remove="${i}" aria-label="Xóa chỉ báo" class="specbtn">×</button>`;
    return workspaceStore
      ? `<tr><td>${toggle}</td><th scope="row">${name}<br><small>${esc(predicate(row))}</small></th><td>${fmtWeight(shares[i])}%</td><td>${edit}</td><td>${remove}</td></tr>`
      : `<div class="paramrow"><label>${toggle}<span>${name}</span></label>${edit}${remove}</div>`;
  }).join('');
  $('params').innerHTML = workspaceStore
    ? '<table><thead><tr><th>Bật</th><th>Chỉ báo / Điều kiện</th><th>W</th><th>Sửa</th><th>Xóa</th></tr></thead><tbody>' + params + '</tbody></table>'
    : params;
  document.querySelectorAll('[data-on]').forEach(e=>e.onchange=()=>{rows[+e.dataset.on].enabled=e.checked;try{persist()}catch(error){loadWorkspaceConfig();status(error.message)}});document.querySelectorAll('[data-edit]').forEach(e=>e.onclick=()=>edit(+e.dataset.edit));document.querySelectorAll('[data-remove]').forEach(e=>e.onclick=()=>{if(confirm('Xóa chỉ báo?')){rows.splice(+e.dataset.remove,1);try{persist()}catch(error){loadWorkspaceConfig();status(error.message)}}});update()}
function predicate(row) {
  const op = {le:'≤',ge:'≥',up:'Cắt lên',down:'Cắt xuống'}[row.op];
  if (row.type==='legacy') return row.points ? row.points.map(([x,y])=>x+'→'+y).join(', ') : row.weeks+' tuần';
  if (['RSI','MFI','Fear','ADX'].includes(row.type)) return op+' '+row.limit;
  return op + (['up','down'].includes(row.op) ? ' · '+row.window+' nến' : '') +
    (row.type==='MACD' ? ' · Signal '+row.s : row.type==='BB' ? ' · '+row.band : '');
}
const fmtWeight = value => Number.isFinite(value) ? value.toLocaleString('vi-VN',{maximumFractionDigits:2}) : '—';
function persist(){if(workspaceStore){const coin=$('coin').value;const state=settings(coin);const saved=workspaceStore.saveV2(coin,{...state,flex:config()});candidate=null;Object.assign(base,saved.flex);$('single-config').value='';invalidateResult();render();renderFilters();return}saveStandaloneResearchDraft({...standaloneResearchDraft(),flex:config()});render()}
for(const id of ['threshold','drawdown','emaGate'])$(id).addEventListener('change',()=>{try{persist()}catch(e){loadWorkspaceConfig();status(e.message)}});
function settings(coin) {
  const draft = workspaceStore.draftV2(coin);
  if (candidate?.coin === coin && candidate.flex?.strategyVersion === 2) {
    return {...draft,flex:candidate.flex,rules:{...draft.rules,[candidate.mode ?? $('mode').value]:candidate.rules}};
  }
  if (candidate?.coin === coin && candidate.flex) {
    const legacy = workspaceStore.active(coin,candidate);
    return workspaceStore.adaptV2(legacy);
  }
  return draft;
}
function loadWorkspaceConfig(){
  if(!workspaceStore)return;
  const coin = $('coin').value;
  if (candidate?.coin !== coin) candidate = null;
  const options = workspaceStore.candidates(coin);
  if (candidate && !options.some(row => row.id === candidate.id)) options.unshift(candidate);
  $('single-config').replaceChildren(new Option('Bản đang soạn', ''), ...options.map(row =>
    new Option('CES-' + row.mode + (row.rank ? ' · #' + row.rank : ' · Đã lưu') + ' · ' + row.runId.slice(0, 8), row.id)));
  $('single-config').value = candidate?.id ?? '';
  const {flex}=settings(coin);
  Object.assign(base,flex);
  $('threshold').value=flex.threshold;
  $('drawdown').value=flex.btcDrawdown;
  $('emaGate').value=flex.belowEMA200?'1':'0';
  rows=clone(flex.dynamic);
  render();
  renderFilters();
}
function config(){const c=clone(base);c.threshold=+$('threshold').value;c.btcDrawdown=+$('drawdown').value;c.belowEMA200=$('emaGate').value==='1';if(![c.threshold,c.btcDrawdown].every(x=>x>=0&&x<=100))throw Error('Ngưỡng chung không hợp lệ');c.dynamic=clone(rows);if(workspaceStore)CESDynamic.validateV2(c);else CESDynamic.validate(c.dynamic);return c}
function update(){try{$('count').textContent=rows.filter(r=>r.enabled).length+'/'+rows.length+' bật · Trọng số '+CESDynamic.validate(rows,!workspaceStore)+' → 100'}catch(e){$('count').textContent=e.message}}
function refreshIndicatorFields(){const t=$('ind_type').value,scalar=['RSI','ADX','Fear','MFI'].includes(t),cross=['up','down'].includes($('ind_op').value);const show=(k,on,label)=>{const e=$('ind_'+k),l=e.closest('label');l.hidden=!on;if(label)l.firstChild.textContent=label;};for(const o of $('ind_op').options)o.disabled=scalar&&['up','down'].includes(o.value);if(scalar&&cross)$('ind_op').value='le';const daily=$('ind_tf').querySelector('option[value="1D"]');
daily.disabled=Boolean(workspaceStore)&&t==='Fear';
if(t==='Fear')$('ind_tf').value=workspaceStore?'1W':'1D';
if(daily.disabled&&$('ind_tf').value==='1D')$('ind_tf').value='1W';show('tf',t!=='Fear');show('p',t!=='Fear',t==='RSI/SMA'?'Chu kỳ RSI':scalar||t==='BB'?'Chu kỳ':'Chu kỳ nhanh');show('q',['EMA','SMA','RSI/SMA','MACD','BB'].includes(t),t==='BB'?'Độ lệch chuẩn':t==='RSI/SMA'?'Chu kỳ SMA':'Chu kỳ chậm');show('s',t==='MACD','MACD Signal');show('band',t==='BB','Dải Bollinger');show('limit',scalar,'Ngưỡng '+(t==='Fear'?'Fear & Greed':t));show('window',!scalar&&['up','down'].includes($('ind_op').value));}
$('ind_type').onchange=()=>{const t=$('ind_type').value;const defaults={MFI:[14,20,9,20,0],RSI:[14,20,9,30,30],EMA:[20,50,9,30,25],SMA:[20,50,9,30,25],'RSI/SMA':[14,14,9,30,9],Fear:[14,20,9,10,15],MACD:[12,26,9,30,25],ADX:[14,20,9,25,25],BB:[20,2,9,30,25]}[t];if(t==='MFI')$('ind_tf').value='1W';['p','q','s','limit','weight'].forEach((k,i)=>$('ind_'+k).value=defaults[i]);$('ind_window').value=1;$('ind_op').value=['RSI','Fear','MFI'].includes(t)?'le':t==='ADX'?'ge':'up';refreshIndicatorFields()};$('ind_op').onchange=refreshIndicatorFields;
function edit(i){const old=rows[i],r=old?.type==='legacy'?{type:({weekly:'RSI',daily:'RSI',ema:'EMA',fear:'Fear',base:'RSI/SMA'})[old.id],tf:old.id==='daily'||old.id==='fear'?'1D':'1W',p:old.id==='ema'?20:14,q:old.id==='ema'?50:14,s:9,window:old.weeks||1,limit:old.hardMax??old.points?.[0]?.[0]??30,op:old.points?'le':'up',weight:old.weight,hard:old.hard,enabled:old.enabled}:old||{type:'EMA',tf:'1W',p:14,q:20,s:9,window:1,limit:30,op:'up',weight:25,hard:false,enabled:true};for(const k of ['type','tf','p','q','s','window','limit','op','weight','band'])$('ind_'+k).value=r[k]??'lower';$('ind_hard').checked=!!r.hard;$('ind_note').value=old?.note||'';$('ind_type').disabled=old?.type==='legacy';$('indError').textContent='';refreshIndicatorFields();const legacy=old?.type==='legacy';const help=$('ind_legacy_help');help.hidden=!legacy;if(legacy){for(const field of ['tf','p','q','s','op','band'])$('ind_'+field).closest('label').hidden=true;$('ind_limit').closest('label').hidden=!old.points;$('ind_window').closest('label').hidden=Boolean(old.points);if(old.points)$('ind_limit').closest('label').firstChild.textContent='Giới hạn bộ lọc cứng';help.textContent=old.points?'Điểm tuyến tính theo các mốc: '+old.points.map(([x,y])=>x+' → '+y).join(', '):'Điểm theo giao cắt trong số tuần đã chọn.';}const editorCoin=$('coin').value;$('indDialog').showModal();$('indSave').onclick=()=>{try{if(workspaceStore&&$('coin').value!==editorCoin)throw Error('Tài sản đã đổi. Mở lại chỉ báo.');const n={id:old?.id||crypto.randomUUID(),enabled:r.enabled,hard:!workspaceStore&&$('ind_hard').checked};for(const k of ['type','tf','op','band'])n[k]=$('ind_'+k).value;for(const k of ['p','q','s','window','limit','weight'])n[k]=Number($('ind_'+k).value);for(const [k,v] of Object.entries({p:14,q:20,s:9,window:1,limit:30}))if($('ind_'+k).closest('label').hidden)n[k]=v;if(old?.type==='legacy'){n.type='legacy';n.points=old.points;n.weeks=old.points?old.weeks:n.window;n.hardMax=old.points?n.limit:old.hardMax;}n.note=$('ind_note').value;const next=rows.slice();if(i<0)next.push(n);else next[i]=n;if(!workspaceStore)CESDynamic.validate(next);const previous=rows;rows=next;try{persist()}catch(error){rows=previous;throw error}$('indDialog').close()}catch(e){$('indError').textContent=e.message}}}
$('addIndicator').onclick=()=>edit(-1);$('resetIndicators').onclick=()=>{if(confirm('Khôi phục bộ chỉ báo mặc định?')){rows=workspaceStore?workspaceStore.draftV2($('coin').value).flex.dynamic:CESDynamic.legacy(base);persist()}};render();
function invalidateResult() {
  if ($('single-tested')) $('single-tested').textContent = 'Chạy Single Test hoặc mở một lượt đã lưu.';
  runGeneration++;
  last = null;
  pendingV2 = null;
  $('save').disabled = true;
  $('results').replaceChildren();
  status('Cấu hình hoặc dữ liệu đã đổi. Chạy lại để xem kết quả.');
}

$('coin').addEventListener('change', () => { if (workspaceStore) { loadWorkspaceConfig(); invalidateResult(); } });
window.addEventListener('mis-strategy-change', () => { candidate = null; loadWorkspaceConfig(); invalidateResult(); });
$('single-config').onchange = event => {
  const coin = $('coin').value;
  const selected = workspaceStore.candidates(coin).find(row => row.id === event.target.value)
    ?? (candidate?.id === event.target.value ? candidate : null);
  if (selected) window.MISSingleTest.open({ ...selected, coin });
  else { candidate = null; loadWorkspaceConfig(); invalidateResult(); }
};
if (workspaceStore) {
  window.MISSingleTest = {
    open(value) {
      candidate = clone(value);
      for (const [field, key] of Object.entries({ coin: 'coin', mode: 'mode', from: 'from', to: 'to',
        capital: 'capital', fee: 'fee', slip: 'slippage' })) {
        if (value[key] !== undefined) $(field).value = value[key];
      }
      $('usePinned').checked = value.inputMode === 'pinned';
      loadWorkspaceConfig();
      invalidateResult();
      status(candidate.historical
        ? 'Đã sao chép cấu hình lịch sử. Hãy chạy lại để có kết quả V1.9.0.'
        : 'Đã mở cấu hình ứng viên. Lần chạy này dùng một cấu hình.');
    },
    openSaved(run) {
      const result=run.results[0];
      this.open({...result,coin:run.coin,mode:run.mode,inputMode:run.provenance.inputMode,
        snapshotId:run.provenance.snapshotId,runId:run.provenance.runId,
        id:workspaceStore.candidateId(run,result)});
      for(const [key,value] of [['ROI',result.roi],['CAGR',result.cagr],['MDD',result.mdd],['MAE',result.mae],['Lệnh mua',result.buyCount]]){
        const row=document.createElement('p');
        row.textContent=key+': '+fmt(value)+(key==='Lệnh mua'?'':'%');
        $('results').append(row);
      }
      showTested(run, true);
      if(result.equity?.length)renderEquity(result.equity);
      if(result.trades?.length){
        const trades=document.createElement('details'), title=document.createElement('summary'), content=document.createElement('pre');
        title.textContent='Giao dịch đã lưu';
        content.textContent=JSON.stringify(result.trades,null,2);
        trades.append(title,content);
        trades.dataset.testedEvidence = '';
        ($('single-tested') ?? $('results')).append(trades);
      }
      status('Đang xem kết quả đã lưu.');
    },
    rules(mode) {
      return settings($('coin').value).rules[mode];
    },
    state() {
      return settings($('coin').value);
    },
  };
  window.addEventListener('mis-v200-rules', event=>{
    candidate=null;
    loadWorkspaceConfig();
    invalidateResult();
  });
  for (const id of ['mode','from','to','capital','fee','slip','usePinned']) {
    $(id).addEventListener('change', invalidateResult);
  }
}
let last=null,busy=false, pendingV2=null;const fmt=(x,d=2)=>Number.isFinite(x)?x.toLocaleString('vi-VN',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';const pct=x=>Number.isFinite(x)?x.toLocaleString('vi-VN',{maximumFractionDigits:8}):'—';const tradeLabel=(x,rules)=>{const b=/^BUY_(\d+)$/.exec(x.action),t=/^TP(\d+)$/.exec(x.action);return b?'Buy_'+b[1]+' ('+pct(rules.buy[+b[1]-1].pct)+'%)':t?'TP'+t[1]+' ('+pct(rules.sell[+t[1]-1].pct)+'%)':x.action==='TP_TRAIL'?'Trailing ('+pct(100-rules.sell.reduce((s,r)=>s+r.pct,0))+'%)':x.action};function summary(c){if(c.dynamic)return c.dynamic.map(r=>CESDynamic.name(r)+ (r.enabled?"":" (tắt)")).join(" · ");return keys.map(k=>{const r=c.indicators[k];return names[k]+': '+(!r.enabled?'tắt':r.points?(r.hard?'≤ '+r.hardMax:'điểm tuyến tính') :r.weeks+' tuần')}).join(' · ')}
function readJournal(key) {
  const value = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (!Array.isArray(value)) throw Error('Nhật ký không hợp lệ.');
  return value;
}
function visibleJournal() {
  try {
    return [...readJournal(journalKey).map((entry,index)=>({entry,index})),
      ...readJournal(legacyJournalKey).map(entry=>({entry,index:null}))];
  } catch (error) {
    status(error.message);
    return [];
  }
}function journal(){const rows=visibleJournal();$('journal').innerHTML=rows.length?rows.map(({entry:r,index})=>`<article><b>${esc(r.coin)} · CES-${esc(r.mode)} · ROI ${fmt(r.roi)}%</b><p>${esc(r.from)} → ${esc(r.to)} · MDD ${fmt(r.mdd)}% · Mua ${r.buyCount}</p><small>${esc(summary(r.flex))}</small><br><small>CES ≥ ${r.flex.threshold}; BTC DD ≥ ${r.flex.btcDrawdown}%</small><br><small>${r.rules?esc(CESRules.summary(r.rules)):"Quy tắc mặc định cũ"}</small>${index===null?'':`<p><button data-del="${index}">Xóa</button></p>`}</article>`).join(''):'Chưa có lần chạy được lưu.';document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{if(confirm('Xóa lần chạy này?')){const a=readJournal(journalKey);a.splice(+b.dataset.del,1);localStorage.setItem(journalKey,JSON.stringify(a));journal()}})}journal();
function showTested(run, saved) {
  const host = $('single-tested');
  if (host) {
    const evidence = [...host.querySelectorAll(':scope > [data-tested-evidence]')];
    window.parent.MISV200.renderTested(host, run, run.results[0], saved);
    host.append(...evidence);
  }
}
$('save').onclick=async()=>{if(!last)return;
if(workspaceStore){
  const pending=pendingV2;
  if(!pending)return;
  $('save').disabled=true;
  try {
    await window.parent.MISV200.save(pending.run,pending.snapshot);
    if(pending===pendingV2) { showTested(pending.run, true); status('Đã lưu vào nhật ký.'); }
  } catch(error) {
    if(pending===pendingV2){$('save').disabled=false;status('Không lưu được: '+error.message);}
  }
  return;
}
try{const a=readJournal();a.unshift(last);localStorage.setItem(journalKey,JSON.stringify(a));$('save').disabled=true;journal();status('Đã lưu vào nhật ký.')}catch(e){status('Không lưu được: '+e.message)}};
$('run').onclick=async()=>{if(busy)return;const generation=++runGeneration;busy=true;last=null;pendingV2=null;if($('single-tested')) $('single-tested').textContent='Đang chạy Single Test…';$('save').disabled=true;$('run').disabled=true;$('results').textContent='';try{const flex=workspaceStore?window.parent.CESAuto.lock(config()):config(),coin=$('coin').value,mode=$('mode').value,capital=+$('capital').value,fee=+$('fee').value,slippage=+$('slip').value,from=$('from').value,to=$('to').value,f=Date.parse(from+'T00:00:00Z'),t=Date.parse(to+'T00:00:00Z');if(!(f<t&&capital>0&&fee>=0&&fee<100&&slippage>=0&&slippage<100))throw Error('Ngày/vốn/phí không hợp lệ');const rules=CESRules.get(mode);
const usesPinned = workspaceStore && $('usePinned').checked;
const inputMode = usesPinned ? 'pinned' : 'network';
const expectedSnapshot = !candidate?.historical && candidate?.to === to && candidate.inputMode === inputMode
  ? candidate.snapshotId : null;
const snapshot=usesPinned?await restorePinnedResearch(coin,t):workspaceStore?await buildResearchInput(coin,t):await (async()=>{const cb=await fullDaily(coin),bb=coin==='BTC'?cb:await fullDaily('BTC'),fear=await fearDaily();return workspaceStore?researchSnapshot(coin,cb,bb,fear,t):{...alignSignalData(coin,cb,bb),fear}})();if(generation!==runGeneration)return;
if (expectedSnapshot && snapshot.snapshotId !== expectedSnapshot) {
  throw Error('Snapshot hiện tại không khớp snapshot của ứng viên. Chọn bản đang soạn hoặc đổi nguồn dữ liệu để chạy thử.');
}
const {a,b,start,end}=snapshot;if(f<start||t>end)throw Error('Khoảng ngày ngoài dữ liệu');const bars=a.filter(x=>x.t>=f&&x.t<=t),cfg={flex,threshold:flex.threshold,capital,fee,slippage,rules:rules},sig=CESDynamic.signals(a,b,snapshot.fear,cfg).signals;if(bars.length<2||![...sig].some(([d,v])=>d>=f&&d<=t&&Number.isFinite(v.score)))throw Error('Thiếu dữ liệu chỉ báo trong khoảng test');const r=workspaceStore?window.parent.CESAuto.evaluate(a,b,snapshot.fear,bars,cfg,mode):MISCES.simulateCustom(bars,sig,cfg,mode);
if(!r)throw Error('Thiếu dữ liệu có thể kiểm chứng trong khoảng test.');
const cagr=r.cagr??100*(Math.pow(r.final/capital,365.25*day/(bars.at(-1).t-bars[0].t))-1),weeks=[...sig].filter(([d,v])=>d>=f&&d<=t&&v.valid).length;last={coin,mode,from,to,capital,fee,slippage,flex,rules:cfg.rules,snapshotId:snapshot.snapshotId,roi:r.roi,mdd:r.mdd,mae:r.mae,cagr,buyCount:r.buyCount,cycles:r.cycles,final:r.final,weeks,savedAt:new Date().toISOString()};$('results').innerHTML='<div class="metrics">'+[['ROI',(r.roi>0?'+':'')+fmt(r.roi)+'%'],['MDD',fmt(r.mdd)+'%'],['CAGR',fmt(cagr)+'%'],['MAE',fmt(r.mae)+'%'],['Lệnh mua',r.buyCount],['Tuần đạt',weeks],['Chu kỳ',r.cycles],['Vốn đầu',fmt(capital)+' USDT'],['Vốn cuối',fmt(r.final)+' USDT']].map(([k,v])=>`<div>${k}<strong class="${k==='ROI'?(r.roi>0?'positive':r.roi<0?'negative':''):k==='MDD'?riskClass(r.mdd):k==='MAE'?riskClass(r.mae):''}">${v}</strong></div>`).join('')+'</div>';if(workspaceStore){
  const result={...last,status:'pass',candidateOrdinal:0,equity:r.equity,trades:r.trades};
  pendingV2={snapshot,run:{...last,v200:'single',version:'2.0.0',selected:[result],results:[result],all:[result],requested:1,done:1,partial:false,
    audit:{periods:{inSample:[from,to]}},provenance:{runId:crypto.randomUUID(),snapshotId:snapshot.snapshotId,indicatorSchema:2,inputMode}}};
  showTested(pendingV2.run, false);
  renderEquity(r.equity);
}renderAnalytics(r,sig,flex,f,t,cfg.rules);$('save').disabled=false;status('Hoàn tất 1 lần test.')}catch(e){if(generation===runGeneration)status('Lỗi: '+e.message)}finally{busy=false;$('run').disabled=false}};

function renderAnalytics(result, signals, flex, from, to, rules) {
  const html = analytics(result, signals, flex, from, to, rules);
  const host = $('single-tested');
  if (!host) {
    $('results').insertAdjacentHTML('beforeend', html);
    return;
  }
  const detail = document.createElement('details');
  detail.dataset.testedEvidence = '';
  const summary = document.createElement('summary');
  summary.textContent = 'Kiểm toán điều kiện và giao dịch';
  detail.append(summary);
  detail.insertAdjacentHTML('beforeend', html);
  host.append(detail);
}

function renderEquity(equity) {
  if (equity.length < 2) return;
  const heading = document.createElement('h3');
  heading.textContent = 'Đường vốn (USDT)';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Đường vốn từ ' + fmt(equity[0].value) + ' đến ' + fmt(equity.at(-1).value) + ' USDT');
  canvas.width = 800;
  canvas.height = 220;
  canvas.style.width = '100%';
  const ctx = canvas.getContext('2d');
  const values = equity.map(row => row.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  ctx.font = '14px system-ui';
  ctx.fillStyle = '#526b80';
  ctx.fillText(fmt(high), 5, 18);
  ctx.fillText(fmt(low), 5, 190);
  ctx.fillText(equity[0].date, 105, 213);
  ctx.fillText(equity.at(-1).date, 708, 213);
  ctx.strokeStyle = '#087b56';
  ctx.lineWidth = 3;
  ctx.beginPath();
  values.forEach((value, i) => {
    const x = 105 + i * 680 / (values.length - 1);
    const y = high === low ? 105 : 185 - (value - low) * 167 / (high - low);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  const host = $('single-tested');
  if (!host) {
    $('results').append(heading, canvas);
    return;
  }
  const detail = document.createElement('details');
  detail.dataset.testedEvidence = '';
  const summary = document.createElement('summary');
  summary.textContent = heading.textContent;
  detail.append(summary, canvas);
  host.append(detail);
}

function analytics(r,sig,c,f,t,rules){
const all=[...sig].filter(([d])=>d>=f&&d<=t+day),complete=all.filter(([,v])=>Number.isFinite(v.score)),eligible=complete.filter(([,v])=>v.btcDD<=-c.btcDrawdown&&(!c.belowEMA200||v.close<v.ema200));
const val=(v,k)=>({weekly:v.rsiWeekly,daily:v.rsiDaily,fear:v.fear,ema:v.emaCross,base:v.rsiCross})[k];
const pass=(v,k)=>{const q=c.indicators[k],x=val(v,k);return q.points?(Number.isFinite(x)?(q.hard?x<=q.hardMax:v.parts[k]>0):null):typeof x==='boolean'?x:null};
const stats=(label,arr,fn)=>{let yes=0,no=0,missing=0;for(const [,v] of arr){const x=fn(v);if(x===true)yes++;else if(x===false)no++;else missing++}return `<tr><td>${esc(label)}</td><td>${yes}</td><td>${no}</td><td>${missing}</td></tr>`};
let h=`<h3 style="margin-top:16px">Kiểm toán điều kiện</h3><small>${all.length} tuần xác nhận; ${complete.length} đủ dữ liệu; ${eligible.length} đạt bộ lọc chung. Chỉ báo tính trên ${eligible.length} tuần này.</small><div class="scroll"><table><thead><tr><th>Điều kiện</th><th>Đạt</th><th>Không</th><th>Thiếu</th></tr></thead><tbody>`;
h+=stats('BTC giảm',complete,v=>v.btcDD<=-c.btcDrawdown);h+=c.belowEMA200?stats('Dưới EMA200',complete,v=>v.close<v.ema200):'<tr><td>EMA200</td><td colspan="3">Tắt</td></tr>';
for(let i=0;i<c.dynamic.length;i++){const q=c.dynamic[i];h+=q.enabled?stats(CESDynamic.name(q)+(q.hard?' (bắt buộc)':' (có điểm)'),eligible,v=>v.details[i]?.pass??null):`<tr><td>${esc(CESDynamic.name(q))}</td><td colspan="3">Tắt</td></tr>`}h+=stats('CES ≥ '+c.threshold,eligible,v=>v.score>=c.threshold)+stats('Đủ mọi điều kiện',eligible,v=>v.valid)+'</tbody></table></div><small>Không đạt chỉ báo tính điểm không nhất thiết chặn mua. Các bộ lọc chung tính trên toàn bộ tuần đủ dữ liệu.</small>';
h+='<h3 style="margin-top:16px">Lịch sử mua / bán</h3>';if(!r.trades.length)return h+'<p>Không có giao dịch.</p>';
h+='<small>Vuốt ngang để xem đầy đủ các cột.</small><div class="scroll"><table class="trade-table"><thead><tr><th>Ngày</th><th>Lệnh</th><th>Giá khớp</th><th>Giá vốn TB</th><th>SL coin</th><th>Tổng<br>(mua/bán)</th><th>Lãi/lỗ</th><th>Chu kỳ</th><th>*</th></tr></thead><tbody>';
for(const x of r.trades){const v=sig.get(MISCES.monday(Date.parse(x.date+'T00:00:00Z')));const buy=x.action.startsWith('BUY');const cross=(z)=>typeof z==='boolean'?(z?'Có':'Không'):'—';h+=`<tr><td>${esc(x.date)}</td><td style="color:${buy?'#087b56':'#a65314'};font-weight:600">${esc(tradeLabel(x,rules))}</td><td>${fmt(x.price)}</td><td>${fmt(x.avgAfter)}</td><td>${Number.isFinite(x.qty)?fmt(x.qty,8):'—'}</td><td>${fmt(x.qty*x.price)}</td><td>${buy?'—':fmt(x.pnl)}</td><td>${x.cycle}</td><td><button type="button" class="specbtn" aria-label="Xem chỉ báo" onclick="this.nextElementSibling.showModal()">*</button><dialog class="trade-detail"><h3>Chỉ báo · ${esc(tradeLabel(x,rules))} · ${esc(x.date)}</h3>${v?`<small>Ngày xác nhận UTC: ${esc(v.date)}</small><div class="scroll"><table><tbody>${[...v.details.map(d=>[esc(d.name),fmt(d.a)+(Number.isFinite(d.b)?' / '+fmt(d.b):'')+' · '+(!d.enabled?'Tắt':d.pass==null?'Thiếu':d.pass?'Đạt':'Không đạt')+' · '+fmt(d.points)+' điểm']),['CES',fmt(v.score)],['BTC ATH',fmt(v.ath)],['Ngày ATH',esc(v.athDate)],['BTC Close',fmt(v.btcClose)],['BTC giảm',fmt(v.btcDD)+'%'],['EMA200',fmt(v.ema200)]].map(([k,z])=>`<tr><td>${k}</td><td>${z}</td></tr>`).join('')}</tbody></table></div>`:'Chưa có dữ liệu tuần xác nhận.'}<form method="dialog"><button>Đóng</button></form></dialog></td></tr>`}return h+'</tbody></table></div><small>Giá, tổng mua/bán và lãi/lỗ tính bằng USDT. Tổng mua/bán = số lượng coin × giá khớp, chưa tính phí. Phí vẫn được tính vào kết quả. Trượt giá được tính riêng trong giá khớp.</small>';
}

function renderFilters() {
  if (!workspaceStore) return;
  const panel=$('v200-filters');
  panel.replaceChildren();
  const list=structuredClone(base.hardFilters);
  const title=document.createElement('legend');
  title.textContent='Bộ lọc chiến lược';
  panel.append(title);
  function change(next) {
    const old=base.hardFilters;
    base.hardFilters=next;
    try {persist();} catch(error) {base.hardFilters=old;status(error.message);}
  }
  const button=(label,action)=>{
    const control=document.createElement('button');
    control.type='button';
    control.textContent=label;
    control.onclick=action;
    return control;
  };
  function editFilter(filter) {
    const dialog=$('v200-filter-editor');
    const type=$('v200-filter-type');
    const indicator=$('v200-filter-indicator');
    const limit=$('v200-filter-limit');
    indicator.replaceChildren(...rows.map(row=>new Option(CESDynamic.name(row)+' · '+row.id.slice(0,8),row.id)));
    type.value=filter?.type??'drawdown';
    limit.value=filter?.limit??40;
    if(filter?.indicatorId) indicator.value=filter.indicatorId;
    function fields(){
      limit.closest('label').hidden=type.value!=='drawdown';
      indicator.closest('label').hidden=type.value!=='indicator';
    }
    type.onchange=fields;
    fields();
    $('v200-filter-save').onclick=()=>{
      const value={id:filter?.id??crypto.randomUUID(),type:type.value,enabled:filter?.enabled??true};
      if(value.type==='drawdown') value.limit=Number(limit.value);
      if(value.type==='indicator') value.indicatorId=indicator.value;
      change(filter?list.map(row=>row.id===filter.id?value:row):[...list,value]);
      dialog.close();
    };
    dialog.showModal();
  }
  for(const filter of list) {
    const row=document.createElement('div');
    const label=document.createElement('label');
    const check=document.createElement('input');
    check.type='checkbox';
    check.checked=filter.enabled;
    const name=filter.type==='drawdown'?'Drawdown BTC ≥ '+filter.limit+'%':filter.type==='ema'
      ?'Đóng tuần dưới EMA200':CESDynamic.name(rows.find(row=>row.id===filter.indicatorId));
    check.onchange=()=>{change(list.map(item=>item===filter?{...item,enabled:check.checked}:item));renderFilters();};
    label.append(check,name);
    row.append(label,button('Sửa',()=>editFilter(filter)),button('Xóa',()=>{
      if(confirm('Xóa bộ lọc?')) change(list.filter(item=>item!==filter));
    }));
    panel.append(row);
  }
  if(!list.some(row=>row.enabled)) {
    const warning=document.createElement('p');
    warning.textContent='Không bật bộ lọc chiến lược. Các kiểm tra an toàn dữ liệu vẫn áp dụng.';
    panel.append(warning);
  }
  panel.append(button('Thêm bộ lọc',()=>editFilter()));
}
if(workspaceStore){
  $('v200-filters').hidden=false;
  $('rulesOpen').hidden=true;
  for(const id of ['drawdown','emaGate','ind_hard']) $(id).closest('label').hidden=true;
  loadWorkspaceConfig();
}
