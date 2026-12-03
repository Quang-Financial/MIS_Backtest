'use strict';
const $=id=>document.getElementById(id),day=86400000,status=s=>$('status').textContent=s,clone=x=>JSON.parse(JSON.stringify(x));
const base=CES13.load(), names={weekly:'RSI14 tuần',daily:'RSI14 ngày',ema:'EMA20/50 tuần',fear:'Fear & Greed',base:'RSI14/SMA14 tuần'},keys=Object.keys(names), legacyJournalKey='mis-ces-lab-journal-v1',journalKey=researchStorageKey(legacyJournalKey);
const riskClass=v=>Math.abs(v)>40?'risk-dark':Math.abs(v)>=20?'risk-bright':Math.abs(v)>=10?'risk-orange':'negative';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const workspaceStore = window.parent !== window ? window.parent.MISStrategy : null;
const describeIndicator = row => workspaceStore
  ? window.parent.MISV200.describeIndicator(row)
  : { name: CESDynamic.name(row), condition: '' };
if (workspaceStore) document.body.classList.add('mis-compact-editor');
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
    const { name, condition } = describeIndicator(row);
    const toggle = `<input type="checkbox" aria-label="Bật ${esc(name)}" data-on="${i}" ${row.enabled ? 'checked' : ''}>`;
    const label = `<b>${esc(name)}</b>`;
    const edit = `<button type="button" data-edit="${i}" aria-label="Sửa chỉ báo" title="Sửa chỉ báo">✎</button>`;
    const remove = `<button type="button" data-remove="${i}" aria-label="Xóa chỉ báo" title="Xóa chỉ báo">×</button>`;
    const weight = `<span class="settings-weight" title="Trọng số hiệu lực">${fmtWeight(shares[i])}%</span>`;
    return workspaceStore
      ? `<div class="settings-row">${toggle}<div class="settings-description">${label}<small>${esc(condition)}</small></div>${weight}<div class="settings-actions">${edit}${remove}</div></div>`
      : `<div class="paramrow"><label>${toggle}<span>${label}</span></label>${edit}${remove}</div>`;
  }).join('');
  $('params').innerHTML = params;
  document.querySelectorAll('[data-on]').forEach(control => control.onchange = () => {
    const row = rows[+control.dataset.on];
    const previous = row.enabled;
    row.enabled = control.checked;
    try { persist(); } catch (error) {
      row.enabled = previous;
      control.checked = previous;
      status(error.message);
    }
  });
  document.querySelectorAll('[data-edit]').forEach(control => control.onclick = () => edit(+control.dataset.edit, control));
  document.querySelectorAll('[data-remove]').forEach(control => control.onclick = () => {
    if (!confirm('Xóa chỉ báo?')) return;
    const previous = rows;
    rows = rows.filter((_, index) => index !== +control.dataset.remove);
    try { persist(); } catch (error) { rows = previous; status(error.message); }
  });
  update();
}
const fmtWeight = value => Number.isFinite(value) ? value.toLocaleString('vi-VN',{maximumFractionDigits:2}) : '—';
function persist() {
  if (!workspaceStore) {
    saveStandaloneResearchDraft({...standaloneResearchDraft(),flex:config()});
    render();
    return;
  }
  const coin = $('coin').value;
  const draft = settings(coin);
  const mode = $('mode').value;
  const provenance = draft.provenance && {...draft.provenance, edited:true};
  const saved = workspaceStore.saveV2(coin,{...draft,flex:config(),mode,provenance});
  candidate = null;
  Object.assign(base,saved.flex);
  $('single-config').value = '';
  invalidateResult();
  render();
  renderFilters();
  window.parent.MISV200.notifyDraft({coin,source:window});
}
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
  const {flex,mode}=settings(coin);
  if (!candidate && mode) $('mode').value = mode;
  Object.assign(base,flex);
  $('threshold').value=flex.threshold;
  $('drawdown').value=flex.btcDrawdown;
  $('emaGate').value=flex.belowEMA200?'1':'0';
  rows=clone(flex.dynamic);
  render();
  renderFilters();
}
function config(){const c=clone(base);c.threshold=+$('threshold').value;c.btcDrawdown=+$('drawdown').value;c.belowEMA200=$('emaGate').value==='1';if(![c.threshold,c.btcDrawdown].every(x=>x>=0&&x<=100))throw Error('Ngưỡng chung không hợp lệ');c.dynamic=clone(rows);if(workspaceStore)CESDynamic.validateV2(c);else CESDynamic.validate(c.dynamic);return c}
function update(){try{$('count').textContent=rows.filter(r=>r.enabled).length+'/'+rows.length+' bật · '+(workspaceStore?'Tổng trọng số hiệu lực 100%':'Trọng số '+CESDynamic.validate(rows,true)+' → 100')}catch(e){$('count').textContent=e.message}}
function refreshIndicatorFields(){const t=$('ind_type').value,scalar=['RSI','ADX','Fear','MFI'].includes(t),cross=['up','down'].includes($('ind_op').value);const show=(k,on,label)=>{const e=$('ind_'+k),l=e.closest('label');l.hidden=!on;if(label)l.firstChild.textContent=label;};for(const o of $('ind_op').options)o.disabled=scalar&&['up','down'].includes(o.value);if(scalar&&cross)$('ind_op').value='le';const daily=$('ind_tf').querySelector('option[value="1D"]');
daily.disabled=Boolean(workspaceStore)&&t==='Fear';
show('tf',t!=='Fear');show('p',t!=='Fear',t==='RSI/SMA'?'Chu kỳ RSI':scalar||t==='BB'?'Chu kỳ':'Chu kỳ nhanh');show('q',['EMA','SMA','RSI/SMA','MACD','BB'].includes(t),t==='BB'?'Độ lệch chuẩn':t==='RSI/SMA'?'Chu kỳ SMA':'Chu kỳ chậm');show('s',t==='MACD','MACD Signal');show('band',t==='BB','Dải Bollinger');show('limit',scalar,'Ngưỡng '+(t==='Fear'?'Fear & Greed':t));show('window',!scalar&&['up','down'].includes($('ind_op').value));}
$('ind_type').onchange=()=>{const t=$('ind_type').value;const defaults={MFI:[14,20,9,20,0],RSI:[14,20,9,30,30],EMA:[20,50,9,30,25],SMA:[20,50,9,30,25],'RSI/SMA':[14,14,9,30,9],Fear:[14,20,9,10,15],MACD:[12,26,9,30,25],ADX:[14,20,9,25,25],BB:[20,2,9,30,25]}[t];if(t==='MFI'||t==='Fear')$('ind_tf').value=workspaceStore||t==='MFI'?'1W':'1D';['p','q','s','limit','weight'].forEach((k,i)=>$('ind_'+k).value=defaults[i]);$('ind_window').value=1;$('ind_op').value=['RSI','Fear','MFI'].includes(t)?'le':t==='ADX'?'ge':'up';refreshIndicatorFields()};$('ind_op').onchange=refreshIndicatorFields;
function openCompactEditor(dialog, opener, restoreSelector) {
  if (!workspaceStore) {
    dialog.showModal();
    return;
  }
  const lifecycle = new AbortController();
  const options = { signal: lifecycle.signal };
  const outside = event => {
    const bounds = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < bounds.left || event.clientX >= bounds.right ||
      event.clientY < bounds.top || event.clientY >= bounds.bottom);
  };
  let startedOutside = false;
  dialog.addEventListener('pointerdown', event => { startedOutside = outside(event); }, options);
  dialog.addEventListener('click', event => {
    if (startedOutside && outside(event)) dialog.close();
    startedOutside = false;
  }, options);
  const fit = () => {
    let frameWindow = window;
    let offset = 0;
    let height = document.documentElement.clientHeight;
    let from = 0;
    let through = height;
    while (frameWindow.frameElement) {
      const frame = frameWindow.frameElement.getBoundingClientRect();
      offset += frame.top;
      frameWindow = frameWindow.parent;
      const view = frameWindow.visualViewport;
      from = Math.max(from, (view?.offsetTop ?? 0) - offset);
      through = Math.min(through, (view?.offsetTop ?? 0) + (view?.height ?? frameWindow.innerHeight) - offset);
    }
    if (through <= from) return;
    dialog.style.setProperty('--compact-center', (from + through) / 2 + 'px');
    dialog.style.setProperty('--compact-height', Math.max(80, through - from - 22) + 'px');
  };
  for (let parent = window; ; parent = parent.parent) {
    parent.addEventListener('scroll', fit, { ...options, passive: true });
    parent.addEventListener('resize', fit, options);
    parent.visualViewport?.addEventListener('resize', fit, options);
    parent.visualViewport?.addEventListener('scroll', fit, options);
    if (parent !== window) parent.document.addEventListener('click', () => dialog.close(), options);
    if (!parent.frameElement) break;
  }
  dialog.addEventListener('close', () => {
    lifecycle.abort();
    (opener?.isConnected ? opener : document.querySelector(restoreSelector))?.focus({ preventScroll: true });
  }, { once: true });
  fit();
  dialog.showModal();
}

function edit(i, opener) {
  const old = rows[i];
  const legacy = old?.type === 'legacy';
  if (workspaceStore && legacy && describeIndicator(old).unmapped) {
    status('Không xác định được cơ chế của chỉ báo cũ theo ID. Cấu hình được giữ lại.');
    return;
  }
  const dialog = $('indDialog');
  const defaults = { type:'EMA', tf:'1W', p:14, q:20, s:9, window:1, limit:30, op:'up', weight:25, band:'lower' };
  const display = legacy ? {
    ...defaults, type: { weekly:'RSI', daily:'RSI', ema:'EMA', fear:'Fear', base:'RSI/SMA' }[old.id],
    limit: old.hardMax ?? 30, window: old.weeks ?? 1, weight: old.weight,
  } : { ...defaults, ...old };
  const textFields = ['type','tf','op','band'];
  const numberFields = ['p','q','s','window','limit','weight'];
  for (const key of [...textFields, ...numberFields]) $('ind_' + key).value = display[key];
  $('ind_hard').checked = Boolean(old?.hard);
  $('ind_note').value = old?.note ?? '';
  $('ind_type').disabled = legacy;
  $('ind_type').closest('label').hidden = legacy;
  $('indError').textContent = '';
  if (workspaceStore) {
    dialog.querySelector('h3').textContent = old ? 'Sửa chỉ báo CES' : 'Thêm chỉ báo CES';
    $('indSave').textContent = 'Áp dụng';
  }
  refreshIndicatorFields();
  if (legacy) {
    for (const field of ['type','tf','p','q','s','op','band']) $('ind_' + field).closest('label').hidden = true;
    $('ind_limit').closest('label').hidden = !old.points;
    $('ind_window').closest('label').hidden = Boolean(old.points);
    if (old.points) $('ind_limit').closest('label').firstChild.textContent = 'Ngưỡng đạt điều kiện';
  }
  const makeRow = validate => {
    const result = { ...old, id: old?.id, enabled: old?.enabled ?? true,
      hard: workspaceStore ? Boolean(old?.hard) : $('ind_hard').checked, note: $('ind_note').value };
    for (const field of numberFields) {
      const input = $('ind_' + field);
      if (input.closest('label').hidden) continue;
      if (validate && !Number.isFinite(input.valueAsNumber)) throw Error('Nhập đủ các tham số đang hiển thị.');
      result[field] = input.valueAsNumber;
    }
    if (legacy) {
      if (old.points) result.hardMax = result.limit;
      else result.weeks = result.window;
      // These are editor field names, not legacy engine settings.
      if (!Object.hasOwn(old, 'limit')) delete result.limit;
      if (!Object.hasOwn(old, 'window')) delete result.window;
      if (validate && old.points && Math.max(old.low, old.high, ...old.points.map(point => point[1])) > result.weight) {
        throw Error('Trọng số gốc phải đủ cho các mốc điểm đã lưu.');
      }
    } else {
      for (const field of textFields) result[field] = $('ind_' + field).value;
      for (const field of numberFields) result[field] ??= defaults[field];
    }
    return result;
  };
  const help = $('ind_legacy_help');
  help.hidden = !(workspaceStore || legacy);
  const preview = () => {
    if (!help.hidden) {
      const { name, condition } = describeIndicator(makeRow(false));
      help.textContent = name + ' · ' + condition;
    }
  };
  dialog.oninput = () => { $('indError').textContent = ''; preview(); };
  dialog.onchange = preview;
  preview();
  const editorCoin = $('coin').value;
  $('indSave').onclick = () => {
    try {
      if (workspaceStore && $('coin').value !== editorCoin) throw Error('Tài sản đã đổi. Mở lại chỉ báo.');
      const result = makeRow(true);
      result.id ??= crypto.randomUUID();
      const next = rows.slice();
      if (i < 0) next.push(result);
      else next[i] = result;
      if (!workspaceStore) CESDynamic.validate(next);
      const previous = rows;
      rows = next;
      try { persist(); } catch (error) { rows = previous; throw error; }
      dialog.close();
    } catch (error) {
      $('indError').textContent = error.message;
    }
  };
  openCompactEditor(dialog, opener, i < 0 ? '#addIndicator' : '[data-edit="' + i + '"]');
}
$('addIndicator').onclick=event=>edit(-1,event.currentTarget);$('resetIndicators').onclick=()=>{if(confirm('Khôi phục bộ chỉ báo mặc định?')){rows=workspaceStore?workspaceStore.draftV2($('coin').value).flex.dynamic:CESDynamic.legacy(base);persist()}};render();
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
  window.parent.MISV200.onDraft(event => {
    if (event.detail.source === window || event.detail.coin !== $('coin').value) return;
    if (event.detail.rulesChanged) candidate = null;
    const label = $('single-tested')?.querySelector('h3');
    if (event.detail.copied && label) {
      if (!label.textContent.startsWith('Kết quả đã lưu · ')) {
        label.textContent = 'Kết quả đã lưu · ' + label.textContent;
      }
      const draft = workspaceStore.draftV2($('coin').value);
      candidate = null;
      loadWorkspaceConfig();
      runGeneration++;
      last = null;
      pendingV2 = null;
      $('save').disabled = true;
      $('mode').value = draft.mode;
      status('Đã nạp bản nháp. Đang hiển thị kết quả lịch sử.');
    } else if (!candidate) {
      loadWorkspaceConfig();
      invalidateResult();
    }
  });
  window.addEventListener('mis-v200-rules', event=>{
    candidate=null;
    loadWorkspaceConfig();
    invalidateResult();
  });
  $('mode').addEventListener('change', () => {
    if (!candidate) {
      try { persist(); }
      catch (error) { loadWorkspaceConfig(); status(error.message); }
    }
  });
  for (const id of ['from','to','capital','fee','slip','usePinned']) {
    $(id).addEventListener('change', invalidateResult);
  }
}
let last=null,busy=false, pendingV2=null;const fmt=(x,d=2)=>Number.isFinite(x)?x.toLocaleString('vi-VN',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';const pct=x=>Number.isFinite(x)?x.toLocaleString('vi-VN',{maximumFractionDigits:8}):'—';const tradeLabel=(x,rules)=>{const b=/^BUY_(\d+)$/.exec(x.action),t=/^TP(\d+)$/.exec(x.action);return b?'Buy_'+b[1]+' ('+pct(rules.buy[+b[1]-1].pct)+'%)':t?'TP'+t[1]+' ('+pct(rules.sell[+t[1]-1].pct)+'%)':x.action==='TP_TRAIL'?'Trailing ('+pct(100-rules.sell.reduce((s,r)=>s+r.pct,0))+'%)':x.action};function summary(c){if(c.dynamic)return c.dynamic.map(r=>describeIndicator(r).name+ (r.enabled?"":" (tắt)")).join(" · ");return keys.map(k=>{const r=c.indicators[k];return names[k]+': '+(!r.enabled?'tắt':r.points?(r.hard?'≤ '+r.hardMax:'điểm tuyến tính') :r.weeks+' tuần')}).join(' · ')}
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
for(let i=0;i<c.dynamic.length;i++){const q=c.dynamic[i];h+=q.enabled?stats(describeIndicator(q).name+(q.hard?' (bắt buộc)':' (có điểm)'),eligible,v=>v.details[i]?.pass??null):`<tr><td>${esc(describeIndicator(q).name)}</td><td colspan="3">Tắt</td></tr>`}h+=stats('CES ≥ '+c.threshold,eligible,v=>v.score>=c.threshold)+stats('Đủ mọi điều kiện',eligible,v=>v.valid)+'</tbody></table></div><small>Không đạt chỉ báo tính điểm không nhất thiết chặn mua. Các bộ lọc chung tính trên toàn bộ tuần đủ dữ liệu.</small>';
h+='<h3 style="margin-top:16px">Lịch sử mua / bán</h3>';if(!r.trades.length)return h+'<p>Không có giao dịch.</p>';
h+='<small>Vuốt ngang để xem đầy đủ các cột.</small><div class="scroll"><table class="trade-table"><thead><tr><th>Ngày</th><th>Lệnh</th><th>Giá khớp</th><th>Giá vốn TB</th><th>SL coin</th><th>Tổng<br>(mua/bán)</th><th>Lãi/lỗ</th><th>Chu kỳ</th><th>*</th></tr></thead><tbody>';
for(const x of r.trades){const v=sig.get(MISCES.monday(Date.parse(x.date+'T00:00:00Z')));const buy=x.action.startsWith('BUY');const cross=(z)=>typeof z==='boolean'?(z?'Có':'Không'):'—';h+=`<tr><td>${esc(x.date)}</td><td style="color:${buy?'#087b56':'#a65314'};font-weight:600">${esc(tradeLabel(x,rules))}</td><td>${fmt(x.price)}</td><td>${fmt(x.avgAfter)}</td><td>${Number.isFinite(x.qty)?fmt(x.qty,8):'—'}</td><td>${fmt(x.qty*x.price)}</td><td>${buy?'—':fmt(x.pnl)}</td><td>${x.cycle}</td><td><button type="button" class="specbtn" aria-label="Xem chỉ báo" onclick="this.nextElementSibling.showModal()">*</button><dialog class="trade-detail"><h3>Chỉ báo · ${esc(tradeLabel(x,rules))} · ${esc(x.date)}</h3>${v?`<small>Ngày xác nhận UTC: ${esc(v.date)}</small><div class="scroll"><table><tbody>${[...v.details.map(d=>[esc(d.name),fmt(d.a)+(Number.isFinite(d.b)?' / '+fmt(d.b):'')+' · '+(!d.enabled?'Tắt':d.pass==null?'Thiếu':d.pass?'Đạt':'Không đạt')+' · '+fmt(d.points)+' điểm']),['CES',fmt(v.score)],['BTC ATH',fmt(v.ath)],['Ngày ATH',esc(v.athDate)],['BTC Close',fmt(v.btcClose)],['BTC giảm',fmt(v.btcDD)+'%'],['EMA200',fmt(v.ema200)]].map(([k,z])=>`<tr><td>${k}</td><td>${z}</td></tr>`).join('')}</tbody></table></div>`:'Chưa có dữ liệu tuần xác nhận.'}<form method="dialog"><button>Đóng</button></form></dialog></td></tr>`}return h+'</tbody></table></div><small>Giá, tổng mua/bán và lãi/lỗ tính bằng USDT. Tổng mua/bán = số lượng coin × giá khớp, chưa tính phí. Phí vẫn được tính vào kết quả. Trượt giá được tính riêng trong giá khớp.</small>';
}

function renderFilters() {
  if (!workspaceStore) return;
  const panel = $('v200-filters');
  const list = structuredClone(base.hardFilters);
  const title = document.createElement('legend');
  title.className = 'settings-heading';
  title.append('Hard Filter');
  const add = control('＋ Thêm', 'Thêm bộ lọc', event => editFilter(null, event.currentTarget));
  add.id = 'addHardFilter';
  title.append(add);
  panel.replaceChildren(title);

  function change(next) {
    const previous = base.hardFilters;
    base.hardFilters = next;
    try { persist(); } catch (error) { base.hardFilters = previous; throw error; }
  }

  function control(text, label, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.onclick = action;
    return button;
  }

  function describeFilter(filter) {
    if (filter.type === 'drawdown') return { name: 'Drawdown BTC · 1W',
      condition: 'Mức giảm BTC ≥ ' + (Number.isFinite(filter.limit) ? filter.limit : '—') + '%' };
    if (filter.type === 'ema') return { name: 'EMA 200 · 1W', condition: 'Giá đóng tuần < EMA 200 tuần' };
    return describeIndicator(rows.find(row => row.id === filter.indicatorId));
  }

  function editFilter(filter, opener) {
    const dialog = $('v200-filter-editor');
    const type = $('v200-filter-type');
    const indicator = $('v200-filter-indicator');
    const limit = $('v200-filter-limit');
    const error = $('v200-filter-error');
    const coin = $('coin').value;
    $('v200-filter-title').textContent = filter ? 'Sửa Hard Filter' : 'Thêm Hard Filter';
    error.textContent = '';
    indicator.replaceChildren(new Option('Chọn chỉ báo', ''), ...rows.map(row =>
      new Option(describeIndicator(row).name, row.id)));
    type.value = filter?.type ?? 'drawdown';
    limit.value = filter?.limit ?? 40;
    indicator.value = filter?.indicatorId ?? '';
    const read = () => ({
      type: type.value,
      ...(type.value === 'drawdown' ? { limit: limit.valueAsNumber } : {}),
      ...(type.value === 'indicator' ? { indicatorId: indicator.value } : {}),
    });
    function fields() {
      limit.closest('label').hidden = type.value !== 'drawdown';
      indicator.closest('label').hidden = type.value !== 'indicator';
      const { name, condition } = describeFilter(read());
      $('v200-filter-preview').textContent = name + ' · ' + condition;
    }
    dialog.oninput = () => { error.textContent = ''; fields(); };
    dialog.onchange = fields;
    fields();
    $('v200-filter-save').onclick = () => {
      try {
        if ($('coin').value !== coin) throw Error('Tài sản đã đổi. Mở lại bộ lọc.');
        const value = { ...read(), id: filter?.id ?? crypto.randomUUID(), enabled: filter?.enabled ?? true };
        if (value.type === 'drawdown' && !limit.checkValidity()) throw Error('Nhập ngưỡng giảm từ 0 đến 100%.');
        if (value.type === 'indicator' && !value.indicatorId) throw Error('Chọn chỉ báo cho bộ lọc.');
        change(filter ? list.map(row => row.id === filter.id ? value : row) : [...list, value]);
        dialog.close();
      } catch (failure) {
        error.textContent = failure.message;
      }
    };
    openCompactEditor(dialog, opener, filter ? '[data-filter-edit="' + CSS.escape(filter.id) + '"]' : '#addHardFilter');
  }

  for (const filter of list) {
    const { name, condition } = describeFilter(filter);
    const row = document.createElement('div');
    row.className = 'settings-row settings-filter';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = filter.enabled;
    check.setAttribute('aria-label', 'Bật bộ lọc ' + name);
    check.onchange = () => {
      try { change(list.map(item => item === filter ? { ...item, enabled: check.checked } : item)); }
      catch (error) { check.checked = filter.enabled; status(error.message); }
    };
    const body = document.createElement('div');
    body.className = 'settings-description';
    const heading = document.createElement('b');
    heading.textContent = name;
    const rule = document.createElement('small');
    rule.textContent = condition;
    body.append(heading, rule);
    const actions = document.createElement('div');
    actions.className = 'settings-actions';
    const edit = control('✎', 'Sửa bộ lọc', event => editFilter(filter, event.currentTarget));
    edit.dataset.filterEdit = filter.id;
    actions.append(edit, control('×', 'Xóa bộ lọc', () => {
      if (!confirm('Xóa bộ lọc?')) return;
      try { change(list.filter(item => item !== filter)); }
      catch (error) { status(error.message); }
    }));
    row.append(check, body, actions);
    panel.append(row);
  }
  if (!list.some(row => row.enabled)) {
    const warning = document.createElement('p');
    warning.textContent = 'Chưa bật Hard Filter.';
    panel.append(warning);
  }
}
if(workspaceStore){
  $('v200-filters').hidden=false;
  $('rulesOpen').hidden=true;
  for(const id of ['drawdown','emaGate','ind_hard']) $(id).closest('label').hidden=true;
  loadWorkspaceConfig();
}
