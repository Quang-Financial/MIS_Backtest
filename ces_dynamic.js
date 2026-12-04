(function(root){'use strict';const M=root.MISCES,D=86400000;
const labels={weekly:'RSI14 tuần',daily:'RSI14 ngày',ema:'EMA20/50 tuần',fear:'Fear & Greed',base:'RSI14/SMA14 tuần'};
function legacy(c){return Object.entries(c.indicators).map(([id,r])=>({id,type:'legacy',name:labels[id],...r,hard:r.points?true:!!r.hard,hardMax:r.points?(r.hardMax??r.points[0][0]):undefined}));}
function name(r){return r.type==='legacy'?r.name:`${r.type} ${r.type==='Fear'?'':r.p+( ['EMA','SMA','RSI/SMA','MACD','BB'].includes(r.type)?'/'+r.q:'')} ${r.tf}`;}
function validate(rows, enforceLimit=true){let sum=0;for(const r of rows){if(!r.enabled)continue;if(!Number.isFinite(r.weight)||r.weight<0||r.weight>100)throw Error('Trọng số không hợp lệ');sum+=r.weight;if(r.type==='legacy'){if(r.points?!(r.hardMax>=0&&r.hardMax<=100):!(Number.isInteger(r.weeks)&&r.weeks>=1&&r.weeks<=52))throw Error('Ngưỡng cũ không hợp lệ');continue}if(!['RSI','EMA','SMA','RSI/SMA','Fear','MACD','ADX','BB','MFI'].includes(r.type)||!['1D','1W','1M'].includes(r.tf)||![r.p,r.q,r.s,r.window].every(x=>Number.isInteger(x)&&x>=1&&x<=500)||!Number.isFinite(r.limit)||!['le','ge','up','down'].includes(r.op))throw Error('Tham số chỉ báo không hợp lệ');if(['EMA','SMA','MACD'].includes(r.type)&&r.p>=r.q)throw Error('Chu kỳ nhanh phải nhỏ hơn chậm');if(['RSI','Fear','ADX','MFI'].includes(r.type)&&['up','down'].includes(r.op))throw Error('Chỉ báo này dùng ngưỡng ≤ hoặc ≥');}if(sum<=0)throw Error('Cần trọng số dương');
const mfi=rows.reduce((total,row)=>total+(row.enabled&&row.type==='MFI'?row.weight:0),0);
if(enforceLimit&&mfi*100>sum*15+1e-9)throw Error('Tổng trọng số hiệu lực MFI tối đa 15%.');
return sum;}
function validateV2(flex) {
  const {dynamic, hardFilters} = flex;
  if (!Array.isArray(dynamic) || !Array.isArray(hardFilters)) throw Error('Cấu hình V2 thiếu danh sách.');
  const ids = new Set();
  for (const row of [...dynamic, ...hardFilters]) {
    if (typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw Error('ID chỉ báo hoặc bộ lọc trùng/thiếu.');
    if (typeof row.enabled !== 'boolean') throw Error('Trạng thái bật/tắt không hợp lệ.');
    ids.add(row.id);
  }
  for (const row of dynamic) {
    if (!Number.isFinite(row.weight) || row.weight < 0 || row.weight > 100) throw Error('Trọng số không hợp lệ');
    validate([{...row, enabled:true, weight:1}], false);
    if (['RSI','Fear','ADX','MFI'].includes(row.type) && (row.limit < 0 || row.limit > 100)) {
      throw Error('Chỉ báo có ngưỡng ngoài 0–100.');
    }
  }
  for (const filter of hardFilters) {
    if (filter.type === 'indicator' && dynamic.some(row => row.id === filter.indicatorId && (row.enabled || !filter.enabled))) continue;
    if (filter.type === 'ema') continue;
    if (filter.type === 'drawdown' && Number.isFinite(filter.limit) && filter.limit >= 0 && filter.limit <= 100) continue;
    throw Error('Bộ lọc tham chiếu không hợp lệ.');
  }
  if (!Number.isFinite(flex.threshold) || flex.threshold < 0 || flex.threshold > 100) throw Error('Ngưỡng CES không hợp lệ.');
  return validate(dynamic, false);
}
function strategicFilters(flex, signal) {
  const indicators = new Map(signal.details.map(row => [row.id, row.pass]));
  return flex.hardFilters.filter(filter => filter.enabled).map(filter => {
    const pass = filter.type === 'drawdown'
      ? Number.isFinite(signal.btcDD) ? signal.btcDD <= -filter.limit : null
      : filter.type === 'ema'
        ? [signal.close,signal.ema200].every(Number.isFinite) ? signal.close < signal.ema200 : null
        : indicators.get(filter.indicatorId) ?? null;
    return {...filter,pass};
  });
}
function adx(b,n){const tr=[],up=[],dn=[];for(let i=1;i<b.length;i++){const a=b[i],z=b[i-1],u=a.h-z.h,d=z.l-a.l;tr.push(Math.max(a.h-a.l,Math.abs(a.h-z.c),Math.abs(a.l-z.c)));up.push(u>d&&u>0?u:0);dn.push(d>u&&d>0?d:0)}function wild(a){let s=0;return a.map((x,i)=>{s=i<n?s+x:s-s/n+x;return i>=n-1?s:null})}const t=wild(tr),p=wild(up),m=wild(dn),dx=t.map((x,i)=>x===null?null:p[i]+m[i]===0?0:100*Math.abs(p[i]-m[i])/(p[i]+m[i]));const out=Array(b.length).fill(null);let a=0,k=0;for(let i=0;i<dx.length;i++)if(dx[i]!==null){a=k<n?a+dx[i]:a*(n-1)/n+dx[i];k++;if(k>=n)out[i+1]=a/n}return out}
function series(r,b){const c=b.map(x=>x.c),p=r.p,q=r.q;let a,z;if(r.type==='MFI'){a=root.MISV190Data.mfiSeries(b,r.tf,r.p,MISIndicators.calculateMFI);z=a.map(()=>r.limit)}else if(r.type==='EMA'||r.type==='SMA'){const fn=r.type==='EMA'?M.ema:M.sma;a=fn(c,p);z=fn(c,q)}else if(r.type==='RSI/SMA'){a=M.rsi(c,p);z=M.sma(a,q)}else if(r.type==='MACD'){const x=M.ema(c,p),y=M.ema(c,q);a=x.map((v,i)=>Number.isFinite(v)&&Number.isFinite(y[i])?v-y[i]:null);const j=a.findIndex(Number.isFinite);z=j<0?a.map(()=>null):Array(j).fill(null).concat(M.ema(a.slice(j),r.s))}else if(r.type==='BB'){const mid=M.sma(c,p);a=c;z=mid.map((v,i)=>v===null?null:v+(r.band==='upper'?1:-1)*q*Math.sqrt(c.slice(i-p+1,i+1).reduce((s,x)=>s+(x-v)**2,0)/p))}else{a=r.type==='ADX'?adx(b,p):M.rsi(c,p);z=a.map(()=>r.limit)}return {a,z};}
function fearPass(row, value) {
  return Number.isFinite(value) ? (row.op === 'le' ? value <= row.limit : value >= row.limit) : null;
}

function displayFearSignal(signal, rows, mean, den, v2) {
  const details = signal.details.map((detail, index) => {
    const row = rows[index];
    if (!row.enabled || row.type !== 'Fear' || row.tf !== '1W') return detail;
    const pass = fearPass(row, mean.value);
    return { ...detail, type: 'Fear', a: mean.value, pass, points: pass ? row.weight * 100 / den : 0 };
  });
  if (details.every((detail, index) => detail === signal.details[index])) return;
  const missing = details.some(detail => detail.enabled && detail.pass == null && (!v2 || detail.weight > 0));
  signal.fearDisplay = { ...mean, details,
    score: missing ? null : details.reduce((points, detail) => points + detail.points, 0),
    estimated: mean.count !== mean.expected || details.some((detail, index) => !Object.is(detail.a, signal.details[index].a)) };
}
function signals(daily,btc,fear,cfg){const v2=cfg.flex.strategyVersion===2, rows=v2?cfg.flex.dynamic:cfg.flex.dynamic.filter(row=>row.type!=='MFI'||row.weight>0),den=v2?validateV2(cfg.flex):validate(rows),old=JSON.parse(JSON.stringify(cfg.flex));delete old.dynamic;for(const [k,r] of Object.entries(old.indicators)){const x=rows.find(v=>v.type==='legacy'&&v.id===k);r.enabled=!!x?.enabled;if(x)Object.assign(r,x)}const hasOld=Object.values(old.indicators).some(r=>r.enabled&&r.weight>0);if(!hasOld){old.indicators.weekly.enabled=true;old.indicators.weekly.hard=false;old.indicators.weekly.weight=30}const orig=cfg.provisional?{signals:new Map()}:M.signals(daily,btc,fear,{...cfg,flex:old});const frames={'1D':daily,'1W':M.aggregate(daily,'week').filter(b=>b.n===7),'1M':M.aggregate(daily,'month').filter(b=>b.n===new Date(Date.UTC(new Date(b.t).getUTCFullYear(),new Date(b.t).getUTCMonth()+1,0)).getUTCDate())};if(rows.some(row=>row.type==='MFI')){
  frames['1W']=root.MISV190Data.withVolume(frames['1W'],daily,'1W');
  frames['1M']=root.MISV190Data.withVolume(frames['1M'],daily,'1M');
}
const provisional=cfg.provisional;
const retrospective=!provisional&&root.MISV190Data?.isResearchFearPolicy(cfg.researchFearPolicy);
if(retrospective&&rows.some(row=>row.enabled&&(row.type==='legacy'&&row.id==='fear'||row.type==='Fear'&&row.tf!=='1W'))){
  throw Error('Fear & Greed hồi cứu trong Research chỉ hỗ trợ khung tuần.');
}
if(provisional){
  const {asset,btc:btcBar,asOf}=provisional;
  if(asset.t!==btcBar.t||asset.t!==root.MISV190Data.weekStart(asOf))return orig;
  const prior=frames['1W'].filter(bar=>bar.t<asset.t);
  frames['1W']=[...prior,{...asset,availableAt:asOf}];
  const closes=frames['1W'].map(bar=>bar.c),rw=M.rsi(closes);
  const e20=M.ema(closes,20),e50=M.ema(closes,50),rsiBase=M.sma(rw,14);
  const idx=closes.length-1;
  const crossed=(a,b,n)=>a[idx]>b[idx]&&a.slice(Math.max(1,idx-n+1)).some((_,index)=>{
    const j=Math.max(1,idx-n+1)+index;
    return [a[j],b[j],a[j-1],b[j-1]].every(Number.isFinite)&&a[j]>b[j]&&a[j-1]<=b[j-1];
  });
  const btcPeak=btc.reduce((max,bar)=>bar.t<asOf?Math.max(max,bar.h):max,btcBar.h);
  const rsiWeekly=rw[idx],emaCross=crossed(e20,e50,old.indicators.ema.weeks),
    rsiCross=crossed(rw,rsiBase,old.indicators.base.weeks);
  const parts=M.scoreFlex({rw:rsiWeekly,rd:0,fear:0,emaCross,rsiCross},old).parts;
  orig.signals=new Map([[asOf,{close:asset.c,ema200:M.ema(closes,200)[idx],btcDD:100*(btcBar.c/btcPeak-1),
    rsiWeekly,ema20:e20[idx],ema50:e50[idx],rsiSma:rsiBase[idx],emaCross,rsiCross,parts,btcPeak}]]);
}
const end=(b,tf)=>b.availableAt??(tf==='1D'?b.t+D:tf==='1W'?b.t+7*D:Date.UTC(new Date(b.t).getUTCFullYear(),new Date(b.t).getUTCMonth()+1,1));const prepared=rows.map(r=>r.type==='legacy'||r.type==='Fear'?null:series(r,frames[r.tf]));let peak=0,peakDate=null,j=0;for(const [t,v] of orig.signals){while(j<btc.length&&btc[j].t<t){if(btc[j].h>peak){peak=btc[j].h;peakDate=M.iso(btc[j].t)}j++}v.ath=provisional?v.btcPeak:peak;v.athDate=peakDate;v.btcClose=provisional?provisional.btc.c:btc[j-1]?.c;v.details=[];let score=0,missing=false,blocked=false;for(let k=0;k<rows.length;k++){const r=rows[k];let a,b,pass,close,raw=0;if(r.type==='legacy'){a=({weekly:v.rsiWeekly,daily:v.rsiDaily,fear:v.fear,ema:v.ema20,base:v.rsiWeekly})[r.id];b=({ema:v.ema50,base:v.rsiSma})[r.id];if(r.points){pass=Number.isFinite(a)?a<=r.hardMax:null;raw=(v.parts?.[r.id]??0)*M.validateFlex(old)/100}else{pass=r.id==='ema'?v.emaCross:v.rsiCross;raw=pass?r.weight:0}}else if(r.type==='Fear'){a=r.tf==='1W'?(retrospective?root.MISV190Data.researchRetroWeek(fear,t,cfg.researchFearPolicy):root.MISV190Data.weeklyFear(fear.observedRows??[],t,Boolean(provisional)).value)
  :fear.get(M.iso(t-D));b=r.limit;pass=fearPass(r,a);raw=pass?r.weight:0}else{const f=frames[r.tf],s=prepared[k];let i=f.length-1;while(i>=0&&end(f[i],r.tf)>t)i--;a=s.a[i];b=s.z[i];close=f[i]?.c;pass=null;if(Number.isFinite(a)&&Number.isFinite(b)){if(r.op==='le'||r.op==='ge')pass=r.op==='le'?a<=b:a>=b;else if(i>0&&Number.isFinite(s.a[i-1])&&Number.isFinite(s.z[i-1])){pass=false;for(let h=i;h>=Math.max(1,i-r.window+1);h--){const x=s.a[h],y=s.z[h],u=s.a[h-1],w=s.z[h-1];if([x,y,u,w].every(Number.isFinite)&&(r.op==='up'?x>y&&u<=w:x<y&&u>=w))pass=true}pass=pass&&(r.op==='up'?a>b:a<b)}}raw=pass?r.weight:0}if(r.enabled){if(pass==null&&(!v2||r.weight>0))missing=true;if(!v2&&r.hard&&!pass)blocked=true;score+=raw*100/den}v.details.push({name:name(r),...(v2?{id:r.id,op:r.op,close}:{}),...(cfg.flex.indicatorSchema?{type:r.type,frame:r.tf}:{}),weight:r.weight,enabled:r.enabled,a,b,pass,points:r.enabled?raw*100/den:0,hard:r.hard})}v.score=missing?null:score;
if (cfg.fearDisplay?.time === t) displayFearSignal(v, rows, cfg.fearDisplay, den, v2);
if(v2){
  v.filters=strategicFilters(cfg.flex,v);
  const known=!missing&&Number.isFinite(v.btcDD)&&Number.isFinite(v.ema200)&&v.filters.every(filter=>typeof filter.pass==='boolean');
  v.valid=known&&v.filters.every(filter=>filter.pass)&&score>=cfg.flex.threshold;
  v.reason=v.valid?'Đủ điều kiện':!known?'Thiếu dữ liệu':v.filters.some(filter=>!filter.pass)?'Hard Filter không đạt':'CES dưới ngưỡng';
  continue;
}
v.valid=!missing&&!blocked&&Number.isFinite(v.btcDD)&&v.btcDD<=-cfg.flex.btcDrawdown&&Number.isFinite(v.ema200)&&(!cfg.flex.belowEMA200||v.close<v.ema200)&&score>=cfg.flex.threshold;v.reason=v.valid?"Đủ điều kiện":missing||!Number.isFinite(v.btcDD)||!Number.isFinite(v.ema200)?"Thiếu dữ liệu":v.btcDD>-cfg.flex.btcDrawdown?"BTC chưa giảm đủ":cfg.flex.belowEMA200&&v.close>=v.ema200?"Giá chưa dưới EMA200":blocked?"Hard Filter không đạt":"CES dưới ngưỡng";}return orig}
root.CESDynamic={legacy,name,validate,validateV2,signals,series};})(typeof window==='undefined'?globalThis:window);
