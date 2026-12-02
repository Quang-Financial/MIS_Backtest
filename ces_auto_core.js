(function(g){'use strict';const copy=x=>JSON.parse(JSON.stringify(x));const types=['RSI','EMA','SMA','Fear','RSI/SMA','MACD','ADX','BB'];function lock(c){c=copy(c);if(c.strategyVersion===2)return c;c.btcDrawdown=Math.max(40,Number(c.btcDrawdown)||40);c.belowEMA200=true;return c}function variants(base,n,seed=161,opts={}){let state=seed>>>0;const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296),pick=a=>a[Math.floor(rand()*a.length)];const out=[],seen=new Set(),pool=opts.types||types;function add(c){c=lock(c);try{CESDynamic.validate(c.dynamic);const key=JSON.stringify(c);if(!seen.has(key)){seen.add(key);out.push(c)}}catch{}}add(copy(base));for(let k=0;out.length<n&&k<n*20&&pool.length;k++){const c=copy(base);const mask=1+(k%((1<<pool.length)-1));const selected=pool.filter((_,i)=>mask&(1<<i));c.threshold=pick([40,50,60,65,70,80]);c.btcDrawdown=pick([30,40,45,50,55]);c.belowEMA200=pick([true,true,false]);c.dynamic=selected.map((type,i)=>{let p=pick([7,14,21]),q=pick([20,50,100]),op='le',limit=30;if(['EMA','SMA'].includes(type)){p=pick([10,14,20]);q=pick([50,100,200]);op=pick(['up','le','ge']);}if(type==='RSI/SMA'){q=pick([7,14,21]);op='up'}if(type==='MACD'){p=pick([8,12]);q=pick([21,26]);op='up'}if(type==='BB'){p=pick([14,20]);q=pick([2,3]);op='le'}if(type==='ADX')limit=pick([15,20,25,30]);if(type==='RSI')limit=pick([20,25,30,35,40,45]);if(type==='Fear')limit=pick([10,15,20,25,30]);if(type==='MFI'){p=pick([7,14,21]);limit=pick([20,30]);op='le';}return {id:'research-'+i,type,enabled:true,tf:type==='Fear'?(base.indicatorSchema?'1W':'1D'):type==='MFI'?pick(['1W','1D','1M']):base.indicatorSchema&&['RSI','RSI/SMA'].includes(type)?pick(['1W','1M']):pick(['1D','1W','1M']),p,q,s:pick([5,9]),window:pick([1,2,3,4]),op,limit,band:'lower',weight:type==='MFI'?pick([0,5,10]):pick([10,20,30,40,50]),hard:pick([false,false,true])}});const sum=c.dynamic.reduce((s,r)=>s+r.weight,0);let rem=100;c.dynamic.forEach((r,i)=>{r.weight=i===c.dynamic.length-1?rem:Math.round(r.weight*100/sum);rem-=r.weight});const moneyFlow=c.dynamic.find(row=>row.type==='MFI');
if(moneyFlow?.weight>15){const recipient=c.dynamic.find(row=>row.type!=='MFI');if(!recipient)continue;
recipient.weight+=moneyFlow.weight-15;moneyFlow.weight=15}add(c)}return out}function rulesVariant(base,mode,i){const r=copy(base);if(!i)return r;const a=[[30,30,40],[20,30,50],[50,30,20]][i%3];if(mode==='B')r.buy=a.map((pct,j)=>({pct,drop:j*(5+5*(i%4))}));r.sell=[{gain:[50,100,150][i%3],pct:[20,25,30][i%3]},{gain:[200,250,300][i%3],pct:[30,40,50][i%3]}];r.trail=[10,15,20,25][i%4];return r}function evaluate(a,b,fear,bars,cfg,mode){
if(cfg.flex.strategyVersion===2){
  if(bars.length<2)return null;
  const signals=CESDynamic.signals(a,b,fear,cfg).signals;
  const from=bars[0].t,to=bars.at(-1).t;
  const relevant=[...signals].filter(([time])=>time>=from&&time<=to);
  if(!relevant.some(([,signal])=>Number.isFinite(signal.score)))return null;
  if(relevant.some(([,signal])=>signal.details.some(row=>row.enabled&&row.type==='Fear'&&row.frame==='1W'&&row.pass==null)))return null;
  const result=MISCES.simulateCustom(bars,signals,cfg,mode);
  return {...result,cagr:100*((result.final/cfg.capital)**(365.25*86400000/(to-from))-1),
    dataAudit:{weeks:relevant.length,missingWeeks:relevant.filter(([,signal])=>!Number.isFinite(signal.score)).length}};
}
cfg={...cfg,flex:lock(cfg.flex)};const sig=CESDynamic.signals(a,b,fear,cfg).signals;const f=bars[0].t,t=bars.at(-1).t;
if(cfg.flex.indicatorSchema&&[...sig].some(([date,signal])=>date>=f&&date<=t&&
  signal.details.some(row=>row.enabled&&row.type==='Fear'&&row.frame==='1W'&&row.pass==null)))return null;
if(![...sig].some(([d,v])=>d>=f&&d<=t&&Number.isFinite(v.score)))return null;const r=MISCES.simulateCustom(bars,sig,cfg,mode);return {roi:r.roi,mdd:r.mdd,mae:r.mae,cagr:100*(Math.pow(r.final/cfg.capital,365.25*86400000/(t-f))-1),buyCount:r.buyCount,cycles:r.cycles,final:r.final,trades:r.trades.map(x=>x.action.startsWith("BUY")?{...x,signalAudit:sig.get(Date.parse(x.date+"T00:00:00Z"))}:x),dataAudit:{weeks:[...sig].filter(([d])=>d>=f&&d<=t).length,missingWeeks:[...sig].filter(([d,v])=>d>=f&&d<=t&&!Number.isFinite(v.score)).length}}}function rank(r,goal){return goal==='roi'?r.roi:goal==='cagr'?r.cagr:goal==='risk'?-Math.abs(r.mdd):goal==='mae'?-Math.abs(r.mae):r.cagr/(1+Math.abs(r.mdd))}function neighbors(c,n){const out=[];for(const delta of [-10,-5,5,10]){const x=copy(c);x.threshold=Math.max(0,Math.min(100,x.threshold+delta));out.push(x);const y=copy(c);y.btcDrawdown=Math.max(0,Math.min(100,y.btcDrawdown+delta));out.push(y)}for(let i=0;i<c.dynamic.length;i++){const r=c.dynamic[i];if(!r.enabled||r.type==='legacy')continue;for(const d of [-1,1]){const x=copy(c),z=x.dynamic[i];if(['RSI','Fear','ADX','MFI'].includes(z.type))z.limit=Math.max(0,Math.min(100,z.limit+5*d));else z.window=Math.max(1,Math.min(52,z.window+d));out.push(x);const y=copy(c);y.dynamic[i].weight=Math.max(1,Math.min(100,r.weight+10*d));out.push(y)}}return out.map(lock).slice(0,n)}function signature(r){return JSON.stringify(r.trades.map(t=>[t.date,t.action,t.price,t.qty]))}function variantsV2(base, limit, seed, settings) {
  const choices = [];
  for (const key of ['limit','p','q','s','tf','weight','combination','threshold','hardFilters']) {
    const group = settings[key];
    if (group?.enabled) {
      if (!Array.isArray(group.values) || !group.values.length) throw Error('Thiếu phạm vi tìm kiếm ' + key);
      choices.push([key, group.values]);
    }
  }
  CESDynamic.validateV2(base);
  const output = [copy(base)];
  const seen = new Set([JSON.stringify(base)]);
  const budget = Math.max(1, Math.min(limit, 1000));
  function add(indices) {
    const candidate = copy(base);
    choices.forEach(([key, values], index) => {
      const value = values[indices[index]];
      if (key === 'threshold') candidate.threshold = value;
      else if (key === 'hardFilters') candidate.hardFilters.find(row => row.id === settings[key].id).enabled = value;
      else if (key === 'combination' && settings[key].ids) {
        settings[key].ids.forEach((id,index)=>{
          candidate.dynamic.find(row=>row.id===id).enabled=Boolean(value & (1 << index));
        });
      }else {
        const row = candidate.dynamic.find(item => item.id === settings[key].id) ?? candidate.dynamic[0];
        if (key === 'combination') row.enabled = value;
        else row[key] = value;
      }
    });
    const signature = JSON.stringify(candidate);
    if (seen.has(signature)) return;
    seen.add(signature);
    try { CESDynamic.validateV2(candidate); } catch { return; }
    output.push(candidate);
  }
  if (!choices.length) return output;
  let state = seed >>> 0;
  const initial = choices.map(() => 0);
  const indices = initial.slice();
  const combinations = choices.reduce((count, [, values]) => count * values.length, 1);
  for (let attempt=0; attempt<Math.min(combinations,budget*10) && output.length<budget; attempt++) {
    if (combinations>budget*10) {
      choices.forEach(([,values],index)=>{
        state=(Math.imul(state,1664525)+1013904223)>>>0;
        indices[index]=Math.floor(state/4294967296*values.length);
      });
    }
    add(indices);
    if (combinations<=budget*10) for (let i=indices.length-1;i>=0;i--) {
      if (++indices[i]<choices[i][1].length) break;
      indices[i]=0;
    }
  }
  return output;
}
g.CESAuto={lock,variantsV2,neighbors,signature,variants,evaluate,rank,rulesVariant,types};})(globalThis);
