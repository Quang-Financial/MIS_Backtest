'use strict';

const screens = {
  overview: { title: 'Tổng quan', description: 'Thị trường hiện tại, điều kiện vùng mua và tín hiệu theo nến đã đóng.',
    tools: {} },
  research: { title: 'Research', description: 'Đối chiếu kết quả lịch sử và các giai đoạn thị trường.',
    tools: { 'Single Test': 'ces_optimizer.html', 'Auto Research': 'ces_auto.html' } },
  data: { title: 'Data Hub', description: 'Kiểm tra chất lượng, cập nhật và nhập xuất dữ liệu lịch sử.',
    tools: { 'Data Hub': 'mis_datahub.html' } },
};
const routes = Object.entries(screens).flatMap(([screen, config]) =>
  Object.entries(config.tools).map(([label, file]) => ({ screen, label, file })));
const historical = { screen: 'research', label: 'Historical Research', file: 'ces_history.html' };
const screenId = id => ['indicators', 'backtest'].includes(id) ? 'research' : id;
const overview = document.querySelector('#workspace-overview');
const nav = document.querySelector('#workspace-nav');
const tools = document.querySelector('#workspace-tools');
const frames = document.querySelector('#workspace-frames');
const researchFrames = document.querySelector('#workspace-research-frames');
const configurationPanel = document.querySelector('#workspace-configuration');
const evidencePanel = document.querySelector('#workspace-research-evidence');
let singleHandoff;
const library = document.querySelector('#workspace-library');
const research = document.querySelector('#workspace-research');
const journalPanel = document.querySelector('#workspace-v200-journal');
const journalFilter = journalPanel.querySelector('#workspace-v200-filter');
let journalRequest = 0;
let autoHandoff;
let savedSingle;
function journalButton(label, action) {
  const button=document.createElement('button');
  button.type='button';
  button.textContent=label;
  button.onclick=action;
  return button;
}
function renderSavedSingle(frame) {
  if (!savedSingle || !frame.contentWindow.MISSingleTest) return;
  const run=savedSingle;
  savedSingle=null;
  frame.contentWindow.MISSingleTest.openSaved(run);
}
function renderSavedAuto(frame) {
  if (!autoHandoff || !frame.contentWindow.MISAutoV200) return;
  const run=autoHandoff;
  autoHandoff=null;
  frame.contentWindow.MISAutoV200.open(run);
}
async function renderJournal() {
  if (!journalPanel.open || activeScreen!=='research') return;
  const sequence=++journalRequest, coin=asset.value;
  const list=journalPanel.querySelector('#workspace-v200-runs');
  const feedback=journalPanel.querySelector('#workspace-v200-status');
  const expanded=new Set([...list.querySelectorAll('details[open]')].map(node=>node.dataset.run));
  try {
    const {runs,selection}=await MISV200Journal.read(coin);
    if(sequence!==journalRequest||coin!==asset.value||activeScreen!=='research')return;
    const filter = journalFilter.value;
    const visible = runs.filter(({run}) => filter === 'all' || run.v200 === filter);
    journalPanel.querySelector('#workspace-v200-count').textContent = '(' + runs.length + ')';
    list.replaceChildren();
    if (!visible.length) list.textContent = runs.length
      ? 'Chưa có lượt theo bộ lọc này.' : 'Chưa có lượt V2.0.0 đã lưu.';
    for (const {run,savedAt} of visible) {
      const id=run.provenance.runId;
      const rows=MISStrategy.eligibleInSample(run);
      const drawer=document.createElement('details');
      drawer.dataset.run=id;
      drawer.className='mis-journal-run';
      const summary=document.createElement('summary');
      const single = run.v200 === 'single';
      const mode = single ? 'Single Test' : 'Auto Backtest';
      const {rows:ranking,goal} = MISStrategy.ranking(run);
      const primary = single ? rows[0] : ranking[0];
      const title = document.createElement('strong');
      title.textContent = mode + ' · CES-' + run.mode;
      const meta = document.createElement('small');
      meta.textContent = new Date(savedAt).toLocaleString('vi-VN') + ' · ' + coin + ' · ' +
        rows.length + ' cấu hình hợp lệ';
      summary.append(title, meta);
      if (run.provenance.fearRetro) {
        const source = document.createElement('small');
        source.textContent = 'Fear & Greed hồi cứu · ' + run.provenance.fearRetro.provider;
        summary.append(source);
      }
      drawer.append(summary);
      if (selection?.runId === id) {
        const active = document.createElement('span');
        active.className = 'mis-journal-active';
        active.textContent = '● Đang theo dõi';
        summary.append(active);
      }
      drawer.addEventListener('toggle',()=>{
        if(!drawer.open||drawer.childElementCount>1)return;
        const info=document.createElement('p');
        info.textContent=run.from+' → '+run.to+' · '+rows.length+' ứng viên hợp lệ · '+id;
        const overview = document.createElement('p');
        overview.textContent = primary ? (single ? 'Single Test' :
          'Top 1 · Xếp hạng ' + goal.toUpperCase())
          : 'Chưa có ứng viên đủ điều kiện theo tiêu chí hiển thị.';
        if (single && primary?.buyCount === 0) overview.textContent += ' · Không có giao dịch.';
        const actions = document.createElement('div');
        actions.className = 'mis-journal-actions';
        drawer.append(info,overview);
        if (run.provenance.fearRetro) {
          drawer.append(researchFearNote(document,run.provenance.fearRetro));
        }
        if (primary) drawer.append(researchKpis(document, primary));
        actions.append(journalButton('Mở kết quả',()=>{
          if(run.v200==='single'){
            savedSingle=run;
            openScreen('research','ces_optimizer.html');
          }else{
            autoHandoff=run;
            openScreen('research','ces_auto.html');
          }
        }));
        if(rows.length){
          const select=document.createElement('select');
          select.setAttribute('aria-label','Ứng viên đã lưu');
          const ranked=new Map(ranking.map((row,index)=>[row,index+1]));
          select.replaceChildren(...[...ranking,...rows.filter(row=>!ranked.has(row))].map(row=>
            new Option(run.v200==='single'?'Single Test':ranked.has(row)?'Top '+ranked.get(row)+' · #'+(row.candidateOrdinal+1)
              :'Chưa xếp hạng · #'+(row.candidateOrdinal+1),MISStrategy.candidateId(run,row))));
          if (selection?.runId === id) select.value = selection.id;
          const label = document.createElement('label');
          label.append('Cấu hình', select);
          drawer.append(label);
          actions.append(journalButton('Chọn cho Tổng quan',async()=>{
            if (asset.value !== coin) return;
            try {
              await MISV200Journal.select(coin,select.value,id);
              feedback.textContent='Đã chọn cấu hình cho Tổng quan.';
            } catch(error){feedback.textContent=error.message;}
          }));
        }
        const remove=journalButton('Xóa lượt',async()=>{
          if (asset.value !== coin || !confirm('Xóa lượt đã lưu khỏi nhật ký trên thiết bị này?')) return;
          try{await MISV200Journal.remove(coin,id);feedback.textContent='Đã xóa lượt.';}
          catch(error){feedback.textContent=error.message;}
        });
        if(selection?.runId===id){remove.disabled=true;remove.title='Hãy chọn cấu hình khác trước khi xóa.';}
        actions.append(remove);
        drawer.append(actions);
      });
      drawer.open=expanded.has(id);
      list.append(drawer);
    }
  }catch(error){
    if(coin===asset.value&&sequence===journalRequest) feedback.textContent=error.message;
  }
}
journalPanel.addEventListener('toggle',renderJournal);
journalFilter.addEventListener('change',renderJournal);
window.addEventListener('mis-ranking-view', event => {
  if (event.detail.asset === asset.value) renderJournal();
});
function describeResearchIndicator(row) {
  if (!row) return { name: 'Chỉ báo tham chiếu không còn', condition: 'Chọn lại chỉ báo' };
  const display = value => Number.isFinite(value) ? String(value) : '—';
  if (row.type === 'legacy') {
    const names = {
      weekly: 'RSI 14 · 1W', daily: 'RSI 14 · 1D', ema: 'EMA 20/50 · 1W',
      fear: 'Fear & Greed · 1D', base: 'RSI 14 / SMA 14 · 1W',
    };
    const name = names[row.id];
    if (!name) return { name: 'Chỉ báo cũ · ' + (row.id || 'thiếu ID'),
      condition: 'Chưa xác định được cách tính từ ID', unmapped: true };
    if (row.points?.length) {
      const first = row.points[0][0], last = row.points.at(-1)[0];
      const knots = row.points.map(([value, points]) => display(value) + ': ' + display(points) + ' điểm').join(' · ');
      return { name, condition: 'Nội suy theo mốc ' + knots + '. Giá trị ≤ ' + display(first) +
        ' nhận ' + display(row.low) + ' điểm, > ' + display(last) + ' nhận ' + display(row.high) +
        ' điểm. Ngưỡng đạt điều kiện ≤ ' + display(row.hardMax) + '.' };
    }
    return { name, condition: 'Cắt lên trong ' + display(row.weeks) + ' tuần và vẫn ở trên tại kỳ chốt.' };
  }
  const scalar = ['RSI', 'MFI', 'ADX', 'Fear'].includes(row.type);
  const op = { le: '≤', ge: '≥', up: 'cắt lên', down: 'cắt xuống' }[row.op] ?? '—';
  const known = ['RSI', 'MFI', 'ADX', 'Fear', 'EMA', 'SMA', 'RSI/SMA', 'MACD', 'BB'];
  const name = row.type === 'Fear' ? 'Fear & Greed · ' + (row.tf === '1W' ? '1W' : '1D') :
    (known.includes(row.type) ? row.type : 'Chỉ báo') + ' ' + display(row.p) +
    (['EMA', 'SMA', 'RSI/SMA', 'MACD'].includes(row.type) ? '/' + display(row.q) : '') +
    ' · ' + (['1D', '1W', '1M'].includes(row.tf) ? row.tf : '—');
  if (scalar) return { name, condition: op + ' ' + display(row.limit) };
  const [left, right] = {
    EMA: ['EMA ' + display(row.p), 'EMA ' + display(row.q)], SMA: ['SMA ' + display(row.p), 'SMA ' + display(row.q)],
    'RSI/SMA': ['RSI ' + display(row.p), 'SMA ' + display(row.q) + ' của RSI'],
    MACD: ['MACD', 'Signal ' + display(row.s)],
    BB: ['Giá đóng cửa', 'dải ' + (row.band === 'upper' ? 'trên' : 'dưới') + ' (' + display(row.q) + ' độ lệch chuẩn)'],
  }[row.type] ?? ['Giá trị', 'đường so sánh'];
  return { name, condition: left + ' ' + op + ' ' + right + (['up', 'down'].includes(row.op)
    ? ' trong ' + display(row.window) + ' nến và vẫn nằm ' + (row.op === 'up' ? 'trên' : 'dưới') + ' tại kỳ chốt' : '') };
}

function renderDraftSource(section, coin) {
  const {provenance} = MISStrategy.draftV2(coin);
  const host = section.querySelector('.mis-draft-source');
  if (!host) return;
  const doc = section.ownerDocument;
  host.replaceChildren();
  const line = (tag, label) => {
    const element = doc.createElement(tag);
    element.textContent = label;
    host.append(element);
  };
  if (!provenance) {
    line('strong', 'Cấu hình tùy chỉnh');
    return;
  }
  const label = provenance.kind === 'single' ? 'Single Test' :
    Number.isInteger(provenance.rank) ? 'Top ' + provenance.rank : 'Ứng viên đã lưu';
  line('strong', label + ' · CES-' + provenance.mode);
  line('small', provenance.kind === 'single' ? 'Nguồn: Single Test' :
    'Nguồn: Auto Backtest · Xếp hạng ' + provenance.goal.toUpperCase());
  line('small', 'Đã lưu ' + new Date(provenance.savedAt).toLocaleString('vi-VN'));
  line('small', provenance.edited ? 'Đã chỉnh sửa' : 'Theo cấu hình đã lưu');
}

function mountDraftSource(section, doc) {
  const title = section.querySelector('h3');
  title.textContent = 'Cài đặt chiến lược chung';
  title.tabIndex = -1;
  const source = doc.createElement('p');
  source.className = 'mis-draft-source';
  source.setAttribute('aria-live', 'polite');
  title.after(source);
  const coin = doc.getElementById('coin');
  const update = () => renderDraftSource(section, coin.value);
  coin.addEventListener('change', update);
  window.addEventListener('mis-research-draft', event => {
    if (event.detail.coin === coin.value) update();
  });
  update();
}

async function copyTestedToDraft(run, row, feedback) {
  const coin = run.coin;
  if (activeScreen !== 'research' || asset.value !== coin) return;
  const runId = run.provenance.runId;
  const candidateId = MISStrategy.candidateId(run, row);
  const {runs} = await MISV200Journal.read(coin);
  if (activeScreen !== 'research' || asset.value !== coin) return;
  const entry = runs.find(item => item.run.provenance.runId === runId);
  const saved = entry?.run;
  const chosen = saved && MISStrategy.eligibleInSample(saved)
    .find(item => MISStrategy.candidateId(saved, item) === candidateId);
  if (!chosen) throw Error('Cấu hình đã lưu không còn khả dụng.');
  if (!confirm('Thay cấu hình đang soạn của ' + coin + ' bằng cấu hình đã lưu này?')) return;
  const draft = MISStrategy.draftV2(coin);
  const rank = saved.v200 === 'single' ? null : MISStrategy.ranking(saved).rows.indexOf(chosen) + 1;
  const provenance = {runId, candidateId, kind:saved.v200, mode:saved.mode, rank:rank || null,
    goal:MISStrategy.viewGoal(saved), savedAt:entry.savedAt, edited:false};
  MISStrategy.saveV2(coin, {...draft, flex:chosen.flex, mode:saved.mode,
    rules:{...draft.rules,[saved.mode]:chosen.rules}, provenance});
  window.MISV200.notifyDraft({coin, copied:true});
  feedback.textContent = 'Đã nạp cấu hình vào Cài đặt chiến lược chung.';
  const frame = [...views.values()].find(view => !view.hidden && view.contentDocument === feedback.ownerDocument);
  const title = frame?.contentDocument?.querySelector('.mis-research-settings h3');
  title?.focus({preventScroll:true});
  title?.scrollIntoView({block:'start'});
}

const researchPercent = value => Number.isFinite(value)
  ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value) + '%' : 'N/A';

function researchKpis(doc, row) {
  const metrics = doc.createElement('dl');
  metrics.className = 'mis-tested-kpis';
  for (const key of ['roi', 'cagr', 'mdd', 'mae']) {
    const item = doc.createElement('div');
    const label = doc.createElement('dt');
    const value = doc.createElement('dd');
    label.textContent = key.toUpperCase();
    value.textContent = researchPercent(row[key]);
    if (Number.isFinite(row[key])) value.dataset.sign = row[key] < 0 ? 'negative' : 'positive';
    item.append(label, value);
    metrics.append(item);
  }
  return metrics;
}

function researchEquity(doc, equity) {
  if (!Array.isArray(equity) || equity.length < 2) {
    const text = doc.createElement('p');
    text.textContent = 'Lượt này chưa có dữ liệu đường vốn.';
    return text;
  }
  const format = value => Number.isFinite(value) ? value.toLocaleString('vi-VN', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }) : '—';
  const canvas = doc.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Đường vốn từ ' + format(equity[0].value) + ' đến ' + format(equity.at(-1).value) + ' USDT');
  canvas.width = 800;
  canvas.height = 220;
  canvas.style.width = '100%';
  const ctx = canvas.getContext('2d');
  const values = equity.map(row => row.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  ctx.font = '14px system-ui';
  ctx.fillStyle = '#526b80';
  ctx.fillText(format(high), 5, 18);
  ctx.fillText(format(low), 5, 190);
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
  return canvas;
}

function researchDetail(doc, key, title, content) {
  const detail = doc.createElement('details');
  detail.dataset.testedDetail = key;
  const summary = doc.createElement('summary');
  summary.textContent = title;
  const body = doc.createElement('div');
  body.append(content);
  detail.append(summary, body);
  return detail;
}

function testedConfiguration(host, run, row, saved, panels = {}) {
  const doc = host.ownerDocument;
  const add = (tag, label) => {
    const node = doc.createElement(tag);
    node.textContent = label;
    return node;
  };
  const percent = researchPercent;
  const rank = run.v200 === 'auto' ? MISStrategy.ranking(run).rows.indexOf(row) + 1 : 0;
  const title = run.v200 === 'single' ? 'Single Test' : rank ? 'Top ' + rank : 'Cấu hình đã kiểm thử';
  const heading = add('h3', title + ' · CES-' + run.mode);
  heading.className = 'mis-tested-title';
  const metrics = researchKpis(doc, row);
  const flex = row.flex;
  const predicates = add('dl', '');
  predicates.className = 'mis-tested-indicators';
  const weights = MISStrategy.normalizedWeights(flex.dynamic, flex.strategyVersion === 2);
  flex.dynamic.forEach((indicator, i) => {
    if (!indicator.enabled) return;
    const { name, condition } = describeResearchIndicator(indicator);
    const item = add('div', '');
    item.append(add('dt', name + ' · ' + condition), add('dd', percent(weights[i])));
    predicates.append(item);
  });
  const filters = add('ul', '');
  for (const filter of flex.hardFilters ?? []) {
    const indicator = flex.dynamic.find(item => item.id === filter.indicatorId);
    const label = filter.type === 'ema' ? 'Đóng tuần dưới EMA200W' :
      filter.type === 'drawdown' ? 'Drawdown BTC ≥ ' + percent(filter.limit) :
      describeResearchIndicator(indicator).name;
    filters.append(add('li', label + ' · ' + (filter.enabled ? 'Bật' : 'Tắt')));
  }
  if (!filters.children.length) filters.append(add('li', 'Không có bộ lọc bổ sung'));
  const { rules, trailingAllocation } = MISStrategy.rulesFor(run.mode, row.rules);
  const trades = add('div', '');
  trades.className = 'mis-tested-rules';
  const buy = add('div', '');
  buy.append(add('strong','MUA · 100%'),...rules.buy.map((leg,i)=>add('p',
    'Buy ' + (i+1) + ' · ' + percent(leg.pct) + ' vốn · giảm ' + percent(leg.drop))));
  const sell = add('div', '');
  sell.append(add('strong','BÁN · 100%'),...rules.sell.map((leg,i)=>add('p',
    'TP ' + (i+1) + ' · ' + percent(leg.pct) + ' coin · tăng ' + percent(leg.gain))),
    add('p','Trailing ' + percent(rules.trail) + ' · ' + percent(trailingAllocation) + ' coin'));
  trades.append(buy,sell);
  const equityDetail = panels.equity ?? researchDetail(doc, 'equity', 'Đường vốn (Equity)', researchEquity(doc, row.equity));
  const tradeDetail = panels.trades ?? researchDetail(doc, 'trades', 'Danh sách giao dịch',
    row.trades?.length ? add('pre', JSON.stringify(row.trades, null, 2)) :
      add('p', Array.isArray(row.trades) ? 'Không có giao dịch.' : 'Lượt này chưa có dữ liệu giao dịch.'));
  const follow = add('button', 'Theo dõi trên Overview');
  follow.className = 'mis-tested-action';
  follow.type = 'button';
  follow.disabled = !saved;
  const feedback = add('p', saved ? '' : 'Lưu kết quả để chọn cho Tổng quan.');
  feedback.setAttribute('role', 'status');
  follow.addEventListener('click', async () => {
    try {
      await MISV200Journal.select(run.coin, MISStrategy.candidateId(run, row), run.provenance.runId);
      feedback.textContent = 'Đã chọn cấu hình cho Tổng quan.';
    } catch (error) {
      feedback.textContent = error.message;
    }
  });
  const use = add('button', 'Dùng cấu hình để nghiên cứu');
  use.className = 'mis-tested-action';
  use.type = 'button';
  use.disabled = !saved;
  use.addEventListener('click', async () => {
    try { await copyTestedToDraft(run, row, feedback); }
    catch (error) { feedback.textContent = error.message; }
  });
  const source = run.provenance.fearRetro ? [researchFearNote(doc,run.provenance.fearRetro)] : [];
  host.replaceChildren(heading, metrics, ...source, add('h4', 'Bộ chỉ báo'), predicates,
    add('h4', 'Hard Filter · CES ≥ ' + flex.threshold), filters,
    add('h4', 'Quy tắc mua / bán'), trades, equityDetail, tradeDetail,
    ...(panels.oos ? [panels.oos] : []), follow, use, feedback);
}

function researchFearNote(doc, source) {
  const details = doc.createElement('details');
  const title = doc.createElement('summary');
  title.textContent = 'Fear hồi cứu · ' + source.dailyCoverage.available + '/' + source.dailyCoverage.expected + ' ngày';
  details.append(title);
  markDisclosure(title, 'Nguồn và độ phủ Fear hồi cứu');
  const body = doc.createElement('p');
  body.textContent = researchFearLabel(source);
  details.append(body);
  for (const week of source.partialWeeks ?? []) {
    const item = doc.createElement('p');
    item.textContent = 'Tuần xác nhận ' + week.cutoff + ' · ' + week.validDates.length +
      '/7 · Thiếu ' + (week.missingDates ?? [week.missingDate]).join(', ') +
      ' · Ngày dùng: ' + week.validDates.join(', ');
    details.append(item);
  }
  return details;
}

function researchFearLabel(source) {
  const {dailyCoverage:{available,expected,from,to}} = source;
  const retrieved = source.retrievedAt == null ? 'không tải được' : new Date(source.retrievedAt).toISOString();
  return 'Fear & Greed hồi cứu · ' + source.provider + ' · ' + source.policy + ' · Tải ' + retrieved +
    ' · ' + available + '/' + expected + ' ngày hợp lệ' + (from ? ' (' + from + ' đến ' + to + ')' : '') +
    (source.partialWeekCount ? ' · ' + source.partialWeekCount + ' tuần dùng trung bình trên ngày đã có' : '') +
    '. ' + source.limitation;
}

function researchFearIssue(snapshot, signals, bars) {
  if (bars.length < 2) return '';
  const from = bars[0].t;
  const to = bars.at(-1).t;
  const dayMs = 86400000;
  let weeks = 0;
  let missing = 0;
  let rawDays = 0;
  let firstMissingDate;
  for (const [time, signal] of signals) {
    if (time < from || time > to) continue;
    const rows = signal.details.filter(row => row.enabled && row.type === 'Fear' && row.frame === '1W');
    if (!rows.length) continue;
    weeks++;
    const failed = rows.some(row => row.pass == null);
    if (failed) missing++;
    const week = MISV190Data.weekStart(time - 1);
    for (let day = week; day < week + 7 * dayMs; day += dayMs) {
      const date = MISCES.iso(day);
      if (Number.isInteger(snapshot.fear.get(date))) rawDays++;
      else if (failed) firstMissingDate ??= date;
    }
  }
  if (!missing) return '';
  if (snapshot.fearRetro) {
    const range = MISCES.iso(from) + ' đến ' + MISCES.iso(to);
    if (snapshot.fearRetro.error) return 'Fear & Greed hồi cứu (' + range + '): ' + snapshot.fearRetro.error;
    const issue = new Map(snapshot.fearRetro.issues).get(firstMissingDate);
    const reasons = {invalid:'giá trị không hợp lệ',duplicate:'trùng ngày',conflict:'giá trị mâu thuẫn'};
    return 'Thiếu dữ liệu Fear & Greed hồi cứu (' + range + '): ' + (weeks-missing) + '/' + weeks +
      ' tuần đủ, ' + rawDays + '/' + weeks*7 + ' ngày hợp lệ. ' + firstMissingDate +
      ': ' + (reasons[issue] ?? 'thiếu giá trị') + (snapshot.fearRetro.policy === MISV190Data.researchFearUnifiedPolicy
        ? '. Tuần UTC đã đóng cần ít nhất một ngày hợp lệ; tuần có dữ liệu sai hoặc mâu thuẫn bị từ chối.'
        : snapshot.fearRetro.policy === MISV190Data.researchFearMin6Policy
        ? '. Tuần UTC đã đóng cần ít nhất 6 ngày; dữ liệu sai, trùng hoặc mâu thuẫn bị từ chối.'
        : '. Mỗi tuần UTC đã đóng cần đủ 7 ngày hợp lệ.');
  }
  const coverage = rawDays ? 'Nguồn đã nạp ' + rawDays + '/' + weeks * 7 + ' ngày Fear & Greed; chỉ dữ liệu có bằng chứng đúng thời điểm mới dùng được.'
    : 'Nguồn đã nạp không có ngày Fear & Greed trong các tuần này; hãy kiểm tra kết nối hoặc nguồn snapshot.';
  return 'Thiếu bằng chứng Fear & Greed tuần đúng thời điểm (' + MISCES.iso(from) + ' đến ' +
    MISCES.iso(to) + '): ' + (weeks - missing) + '/' + weeks + ' tuần đã xác minh. ' + coverage +
    ' Chọn khoảng đã xác minh nếu có, dùng snapshot đã ghim có đủ bằng chứng, hoặc chủ động tắt Fear & Greed và Hard Filter liên quan trong cài đặt rồi chạy lại.';
}

window.MISV200={
  save: MISV200Journal.save,
  renderTested: testedConfiguration,
  describeIndicator: describeResearchIndicator,
  researchFearIssue,
  onDraft: listener => window.addEventListener('mis-research-draft', listener),
  notifyDraft: detail => window.dispatchEvent(new CustomEvent('mis-research-draft', { detail })),
  openSettings:()=>openScreen('research','ces_optimizer.html'),
};
document.getElementById('workspace-config-export').onclick = () => {
  const value = MISStrategy.active(asset.value);
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'MIS-' + asset.value + '-strategy.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const configFile = document.getElementById('workspace-config-import');
const configStatus = document.getElementById('workspace-config-status');
let configImportRevision = 0;
let configImportAsset;

function syncConfigImportAsset() {
  if (configImportAsset === asset.value) return;
  configImportAsset = asset.value;
  configImportRevision++;
  configFile.value = '';
  configStatus.textContent = '';
}

configFile.onchange = async () => {
  const ticket = ++configImportRevision;
  const file = configFile.files[0];
  const coin = asset.value;
  const current = () => ticket === configImportRevision && coin === asset.value;
  if (!file) return;
  configStatus.textContent = '';
  try {
    const text = await file.text();
    if (!current()) return;
    const value = JSON.parse(text);
    if (value.mode === 'A' || value.mode === 'B') {
      const { rules } = MISStrategy.read(coin);
      MISStrategy.saveV2(coin, MISStrategy.adaptV2({flex:value.flex,rules:{...rules,[value.mode]:value.rules}}));
    } else {
      MISStrategy.saveV2(coin, MISStrategy.adaptV2(value));
    }
    if (current()) configStatus.textContent = 'Đã nhập bản nghiên cứu ' + coin + '.';
  } catch (error) {
    if (current()) configStatus.textContent = error.message;
  } finally {
    if (current()) configFile.value = '';
  }
};
const historyPanel = document.querySelector('#workspace-history');
const data = document.querySelector('#workspace-data');
const asset = document.querySelector('#workspace-asset');
const views = new Map();
const chosenTool = new Map();
let activeScreen = 'overview';

function syncAsset(doc) {
  const select = doc?.getElementById('coin');
  if (!select || select.value === asset.value || !Array.from(select.options).some(option => option.value === asset.value)) return;
  select.value = asset.value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function markDisclosure(summary, caption) {
  summary.parentElement.classList.add('mis-disclosure');
  summary.setAttribute('aria-label', 'Xem giải thích/chi tiết: ' + caption);
  const mark = summary.ownerDocument.createElement('span');
  mark.setAttribute('aria-hidden', 'true');
  mark.className = 'disclosure-mark';
  mark.textContent = '*';
  summary.append(mark);
}

function renderLibrary() {
  const get = suffix => document.querySelector('#workspace-' + suffix);
  const config = get('config');
  const identity = get('config-id');
  const table = get('indicator-table').tBodies[0];
  const gates = get('config-gates');
  const weight = get('weight');
  const candidates = get('candidates');
  table.replaceChildren();
  gates.replaceChildren();
  identity.textContent = '';
  weight.textContent = '';
  try {
    const saved = MISStrategy.draftV2(asset.value).flex;
    const flex = CESAuto.lock(saved);
    config.textContent = 'Phiên bản ' + flex.version + ' · CES ≥ ' + flex.threshold +
      ' · Cấu hình nghiên cứu, chưa duyệt kích hoạt.';
    identity.textContent = 'Đang tính mã cấu hình nghiên cứu…';
    const tag = Symbol();
    identity.renderTag = tag;
    researchHash(flex)
      .then(digest => {
        if (identity.renderTag !== tag) return;
        identity.textContent = 'Mã cấu hình nghiên cứu: ' + digest.slice(0, 12);
        identity.title = digest;
      }).catch(() => { if (identity.renderTag === tag) identity.textContent = 'Chưa tạo được mã cấu hình.'; });
    for (const text of flex.hardFilters.filter(filter=>filter.enabled).map(filter=>filter.type==='drawdown'
      ?'Drawdown BTC ≥ '+filter.limit+'%':filter.type==='ema'?'Giá đóng tuần dưới EMA200W':
      describeResearchIndicator(flex.dynamic.find(row=>row.id===filter.indicatorId)).name)) {
      const item = document.createElement('li');
      item.textContent = text;
      gates.append(item);
    }
    const normalized = MISStrategy.normalizedWeights(flex.dynamic,true);
    const total = 100;
    weight.textContent = 'Tổng trọng số đang bật: ' + total + ' · điểm chuẩn hóa trên 100.';
    const legacyFrame = {weekly:'1W',daily:'1D',ema:'1W',fear:'1D',base:'1W'};
    for (const [index, row] of flex.dynamic.entries()) {
      const { name, condition: parameters } = describeResearchIndicator(row);
      const frame = row.tf ?? legacyFrame[row.id] ?? '—';
      const item = table.insertRow();
      for (const [index, value] of [name, frame, parameters || '—', String(row.weight),
        row.enabled ? row.hard ? 'Bật · bắt buộc' : 'Bật' : 'Tắt'].entries()) {
        const cell = item.insertCell();
        cell.dataset.label = ['Chỉ báo','Khung','Tham số','Trọng số','Trạng thái'][index];
        cell.textContent = value;
      }
      const extra = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Cách tính và nguồn';
      const details = document.createElement('dl');
      const share = normalized[index];
      const fields = [
        ['Khung thời gian', frame], ['Thông số thực thi', parameters || 'Chưa có'],
        ['Trọng số gốc', String(row.weight)],
        ['Tỷ phần chuẩn hóa', share.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + '%'],
        ['Bộ lọc chỉ báo', !row.enabled ? 'Tắt' : !row.hard ? 'Không bắt buộc'
          : row.hardMax == null ? 'Phải đạt điều kiện' : 'Giá trị ≤ ' + row.hardMax],
        ['Cách tính điểm', !row.enabled ? 'Không tham gia' : row.points
          ? 'Nội suy theo các mốc giá trị → điểm và chuẩn hóa theo tổng trọng số'
          : 'Đạt điều kiện: nhận tỷ phần chuẩn hóa; không đạt: 0 điểm'],
        ['Dữ liệu tại thời điểm đánh giá', row.enabled ? 'Chưa đối chiếu dữ liệu của snapshot' : 'Không áp dụng'],
        ['Nguồn và kiểm định', 'Cấu hình nghiên cứu hiện tại · Bằng chứng kiểm định chưa liên kết'],
      ];
      for (const [label, value] of fields) {
        const term = document.createElement('dt');
        const content = document.createElement('dd');
        term.textContent = label;
        content.textContent = value;
        details.append(term, content);
      }
      const raw = document.createElement('details');
      const rawTitle = document.createElement('summary');
      rawTitle.textContent = 'JSON kỹ thuật';
      const json = document.createElement('pre');
      json.textContent = JSON.stringify(row, null, 2);
      raw.append(rawTitle, json);
      extra.append(summary, details, raw);
      markDisclosure(summary, name);
      item.cells[2].append(extra);
    }
  } catch (error) {
    config.textContent = 'Không đọc được cấu hình: ' + error.message;
  }
  candidates.replaceChildren(...['RA01','RA02','RA03','SMA01'].map(id => {
    const candidate = CESLibrary[id];
    const item = document.createElement('li');
    const detail = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = id + ' · v' + candidate.flex.version + ' · ' + candidate.coin + ' CES-' + candidate.mode;
    const description = document.createElement('p');
    description.textContent = 'Đối chứng nghiên cứu · CES ≥ ' + candidate.flex.threshold +
      ' · BTC giảm ≥ ' + candidate.flex.btcDrawdown + '% · Chưa duyệt kích hoạt.';
    const evidence = document.createElement('p');
    evidence.textContent = 'Bằng chứng Research của ứng viên: chưa liên kết.';
    detail.append(summary, description, evidence);
    markDisclosure(summary, id);
    item.append(detail);
    return item;
  }));
}

function openScreen(id, file) {
  id = screenId(id);
  if (!Object.hasOwn(screens, id)) id = 'overview';
  if (file && id !== 'overview') chosenTool.set(id, file);
  if (activeScreen !== id || location.hash !== '#' + id) {
    history.pushState(null, '', '#' + id);
  }
  render(id);
}

function collapse(doc, title, nodes, anchor = nodes[0]) {
  const targets = nodes.filter(Boolean);
  if (!targets.length || !anchor) return;
  const details = doc.createElement('details');
  const heading = doc.createElement('summary');
  heading.textContent = title;
  details.append(heading);
  markDisclosure(heading, title);
  anchor.before(details);
  details.append(...targets);
  return details;
}

function mountInlineRules(doc, anchor) {
  const opener = doc.getElementById('rulesOpen');
  const panel = doc.getElementById('rulesDialog');
  if (!opener || !panel || !anchor) return;
  const details = collapse(doc, 'Mua / Bán', [panel], anchor);
  details.classList.add('mis-inline-rules');
  details.addEventListener('toggle', () => {
    if (details.open && !panel.open) opener.click();
    else if (!details.open && panel.open) panel.close();
  });
  panel.addEventListener('close', () => { if (!panel.open) details.open = false; });
}

function styleResearchGrid(doc) {
  const style = doc.createElement('style');
  style.textContent = `
    body:has(.mis-research-grid) { max-width:none; margin:0; padding:0; font-size:14px; }
    .mis-research-grid { display:grid; grid-template-columns:minmax(0,1.12fr) minmax(0,1fr) minmax(0,1fr); gap:6px; align-items:start; }
    .mis-research-grid > section { min-width:0; margin:0; padding:7px; border:1px solid #c2d2d8; }
    .mis-research-grid .scroll { overflow:auto; }
    .mis-research-grid .mis-research-data { margin:0; padding:0; border:0; }
    .mis-research-grid .mis-research-data details { margin:0; }
    .mis-research-grid :is(.mis-inline-rules,.mis-research-data) details>summary { margin:0; }
    @media(min-width:901px) {
      .mis-research-grid .mis-research-settings :is(.settings-heading button,.mis-research-actions button,.research-strategy-row input,.research-strategy-row select) { min-height:28px; height:30px; padding:2px 6px; }
      .mis-research-grid .mis-research-settings :is(#count,.mis-draft-source) { margin:2px 0; padding:3px; }
      .mis-research-grid .mis-research-settings fieldset { margin:2px 0; }
      .mis-research-grid .mis-research-actions { margin-top:3px; }
    }
    .mis-research-grid button { min-height:30px; }
    .mis-research-grid button:focus-visible { outline:3px solid #176450; outline-offset:2px; }
    .mis-research-grid h3 { margin:0 0 4px; font-size:16px; }
    .mis-research-grid h4 { margin:4px 0; }
    .mis-draft-source { margin:4px 0 8px; color:#475e68; }
    .mis-draft-source > * { display:block; }
    .mis-research-results #results :is(th,td) { padding:4px; white-space:nowrap; font-size:12px; }
    .mis-research-results #results td button { min-height:22px; padding:2px 0; color:#07563f; background:transparent; }
    .mis-research-results #results thead { background:#e8f1f4; }
    .mis-research-results tr[data-selected] { background:#dff2e7; }
    .mis-research-results:not(:has(#results table)) .mis-auto-results-title { display:none; }
    .mis-research-results :is(#rank-objective-note,#summary) { margin:5px 0; font-size:.78rem; }
    .mis-research-grid #status { margin:3px 0; padding:4px; background:#e6f3ec; border-radius:6px; font-size:.82rem; }
    .mis-research-grid #status:empty { display:none; }
    .mis-research-grid :is(#save,#v200-save) { width:100%; background:#176450; }
    .mis-tested-title { background:#b8e1f3; padding:.55rem; border-radius:.4rem; }
    .mis-tested-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:3px; margin:4px 0; text-align:center; }
    .mis-tested-kpis > div { background:#e4f0f5; border:1px solid #d1e3ea; padding:3px 2px; border-radius:5px; overflow-wrap:anywhere; min-height:36px; }
    .mis-tested-kpis dt { font-size:11px; font-weight:700; }
    .mis-tested-kpis dd { margin:3px 0 0; font-weight:700; }
    .mis-tested-kpis dd[data-sign=positive] { color:#176450; }
    .mis-tested-kpis dd[data-sign=negative] { color:#a33d20; }
    .mis-tested-indicators { margin:0; }
    .mis-tested-indicators > div { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px; padding:3px 0; }
    .mis-tested-indicators dd { margin:0; font-weight:700; }
    .mis-tested-rules { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; margin:8px 0; }
    .mis-tested-rules > div { padding:6px; border-radius:6px; background:#e2f6e6; color:#165d43; overflow-wrap:anywhere; }
    .mis-tested-rules > div + div { background:#fff4e9; color:#8b3c12; }
    .mis-tested-rules p { margin:4px 0; font-size:.78rem; border-top:1px solid #caddcf; }
    .mis-research-grid button.mis-tested-action { display:block; width:100%; margin:5px 0; color:#14394c; background:white; border:1px solid #c2d2d8; }
    .mis-research-grid details>summary { min-height:27px; padding:2px 4px; box-sizing:border-box; }
    .mis-research-grid details>summary .disclosure-mark { font-size:0; }
    .mis-research-grid details>summary .disclosure-mark::before { content:'▶'; font-size:12px; }
    .mis-research-grid details[open]>summary .disclosure-mark::before { content:'▼'; }
    .mis-research-grid .mis-disclosure>summary { justify-content:flex-start; }
    .mis-research-grid details>summary .disclosure-mark { order:-1; }
    .mis-research-selection summary { overflow-wrap:anywhere; }
    .mis-research-grid :is(.mis-research-selection,.mis-research-settings) ul { padding-left:1.2rem; }
    .mis-research-actions { display:flex; flex-wrap:wrap; margin-top:8px; gap:6px; }
    .mis-research-actions button { flex:1; }
    .mis-research-actions :is(#run,.mis-auto-entry) { background:#176450; }
    .mis-research-actions #stop:disabled { display:none; }
    #workspace-v200-journal { display:block; margin-top:.8rem; border:1px solid #c2d2d8; border-radius:7px; padding:4px 8px; }
    #workspace-v200-journal label { display:grid; gap:4px; }
    #workspace-v200-runs details { border:1px solid #d5e7ee; border-radius:6px; margin-top:6px; padding:4px; overflow-wrap:anywhere; }
    #workspace-v200-runs p { font-size:.8rem; margin:5px 0; }
    #workspace-v200-runs summary { padding:4px; }
    #workspace-v200-runs summary small { display:block; }
    #workspace-v200-runs .mis-journal-active { display:block; color:#176450; margin-top:4px; font-weight:700; }
    #workspace-v200-runs .mis-journal-actions { display:flex; gap:4px; flex-wrap:wrap; margin-top:5px; }
    #workspace-v200-runs button { margin:0; padding:5px 7px; background:white; color:#142d3b; border:1px solid #91aab1; font-size:.82rem; }
    #workspace-v200-runs button:nth-child(2):not(:last-child) { background:#176450; color:white; border-color:#176450; }
    [data-v200-search]:not(:has(input:checked)) .mis-scope-values { display:none; }
    .mis-scope-values > div { display:flex; gap:4px; align-items:center; margin:4px 0; }
    .mis-scope-values input { min-width:0; }
    .mis-research-settings fieldset { min-width:0; border:1px solid #d4e0e7; border-radius:6px; margin:.45rem 0; padding:.45rem; }
    .mis-research-settings input[type=checkbox] { width:auto; margin-right:.4rem; }
    .mis-research-grid #params table { min-width:0; width:100%; font-size:.85rem; }
    .mis-research-grid #params :is(th,td) { padding:.25rem; overflow-wrap:anywhere; }
    @media (max-width:900px) {
      .mis-research-grid { grid-template-columns:minmax(0,1fr); }
      .mis-research-grid details>summary { min-height:44px; }
      .mis-research-grid input:not([type=checkbox]), .mis-research-grid select,
      .mis-research-grid button:not(#results button) { min-height:44px; }
    }
    @media (max-width:345px) { .mis-tested-kpis { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  `;
  doc.head.append(style);
}

function layoutResearchStrategy(doc) {
  const mode = doc.getElementById('mode');
  const modeLabel = mode.closest('label');
  const threshold = doc.getElementById('threshold').closest('label');
  threshold.firstChild.textContent = 'Ngưỡng CES ≥';
  for (const option of mode.options) {
    const value = option.value;
    option.value = value;
    option.textContent = 'CES-' + value;
  }
  const row = doc.createElement('div');
  row.className = 'research-strategy-row';
  const common = threshold.closest('.common');
  const legacy = [...common.children].filter(field => field !== threshold);
  common.before(row);
  row.append(modeLabel, threshold);
  collapse(doc, 'Điều kiện kế thừa', legacy, common).hidden = true;
  common.remove();
}

function mountAutoStrategyEditor(doc) {
  const frame = doc.createElement('iframe');
  frame.title = 'Cấu hình chiến lược dùng chung';
  frame.className = 'mis-common-editor';
  // The embedded editor uses the same per-asset draft and transaction APIs as Single Test.
  doc.defaultView.MISStrategy = MISStrategy;
  doc.defaultView.MISV200 = window.MISV200;
  frame.dataset.researchEditor = '';
  frame.addEventListener('load', () => {
    const editor = frame.contentDocument;
    if (!editor?.body) return;
    const style = editor.createElement('style');
    style.textContent = 'html,body,main{margin:0!important;padding:0!important;background:transparent!important}' +
      'main>:not(.common-conditions):not(.common-indicators):not(dialog){display:none!important}' +
      '#run,#status{display:none!important}section{padding:0!important;margin:0!important;border:0!important}' +
      '#params table{width:100%;min-width:0!important;font-size:.82rem}#params :is(td,th){padding:3px!important}' +
      'dialog{max-width:95%;max-height:80vh;overflow:auto}';
    editor.head.append(style);
    const threshold = editor.getElementById('threshold');
    const conditions = threshold.closest('section');
    conditions.classList.add('common-conditions');
    conditions.querySelector('h3').hidden = true;
    layoutResearchStrategy(editor);
    const indicators = editor.getElementById('params')?.closest('section');
    indicators?.classList.add('common-indicators');
    if (indicators) {
      const anchor = editor.createElement('span');
      indicators.append(anchor);
      mountInlineRules(editor, anchor);
      anchor.remove();
    }
    const sync = () => {
      const coin = editor.getElementById('coin');
      if (coin && coin.value !== doc.getElementById('coin').value) {
        coin.value = doc.getElementById('coin').value;
        coin.dispatchEvent(new editor.defaultView.Event('change'));
      }
    };
    const resize = () => {
      const height = Math.ceil(editor.body.getBoundingClientRect().height);
      if (height > 0 && frame.height !== String(height)) frame.height = height;
    };
    // Draft writes are followed by refreshing the matching Auto scope options.
    const observer = new ResizeObserver(resize);
    observer.observe(editor.body);
    window.addEventListener('mis-research-draft', event => {
      if (event.detail.coin === doc.getElementById('coin').value) doc.defaultView.MISAutoV200?.refreshSearchScope();
    });
    doc.getElementById('coin').addEventListener('change', sync);
    sync();
    resize();
  }, { once: true });
  frame.style.cssText = 'width:100%;display:block;border:0';
  frame.src = 'ces_optimizer.html';
  doc.getElementById('mode').closest('label').after(frame);
}

function refineTool(doc, file) {
  const get = id => doc.getElementById(id);
  if (file === 'ces_auto.html') {
    const result = get('results').closest('section');
    const setup = get('run').closest('section');
    const details = doc.createElement('section');
    const title = doc.createElement('h3');
    title.textContent = 'Chi tiết cấu hình đã test';
    const candidateDetails = get('candidate-details');
    candidateDetails.textContent = 'Chọn một ứng viên để xem chi tiết.';
    details.append(title, candidateDetails);
    setup.classList.add('mis-research-settings');
    result.classList.add('mis-research-results');
    details.classList.add('mis-research-selection');
    const grid = doc.createElement('div');
    grid.className = 'mis-research-grid';
    setup.before(grid);
    grid.append(setup, result, details);
    styleResearchGrid(doc);
    collapse(doc, 'Phương pháp và kiểm toán', [result.querySelector('small'), get('researchAudit'),
      get('summary'), get('rank-objective-note')], get('results'));
    const thresholdFields = ['from','to','capital','fee','slip','usePinned','library','import','split']
      .map(id => get(id)?.closest('label'));
    const indicators = doc.querySelector('[data-type]')?.closest('.grid');
    collapse(doc, 'Dữ liệu / Chi phí', [...thresholdFields, get('importStatus')], get('v200-search-scope'));
    if (indicators) indicators.closest('details').hidden = true;
    result.querySelector('h3').textContent = 'Kết quả nghiên cứu';
    result.querySelector('small').textContent = 'Xếp hạng theo mục tiêu trong mẫu. Kết quả ngoài mẫu chỉ dùng để tham khảo.';
    doc.querySelector('h2').hidden = true;
    mountDraftSource(setup, doc);
    setup.querySelector(':scope > p:not(.mis-draft-source)').hidden = true;
    setup.querySelector(':scope > small').textContent = 'Bản nháp dùng chung cho Single Test và Auto Backtest.';
    get('run').textContent = 'Auto Backtest';
    const actionRow = doc.createElement('div');
    actionRow.className = 'mis-research-actions';
    get('run').before(actionRow);
    const single = get('v200-edit-settings');
    single.textContent = 'Single Test';
    actionRow.append(single,get('run'),get('stop'));
    const mode = get('mode').closest('label');
    mode.hidden = true;
    setup.querySelector('.mis-draft-source').after(mode);
    const scopeHeading = get('v200-search-scope').querySelector('summary');
    scopeHeading.textContent = 'Phạm vi tối ưu Auto';
    markDisclosure(scopeHeading, 'Phạm vi tối ưu Auto');
    const advanced = ['count','mdd','mae','goal'].map(id=>get(id).closest('label'));
    get('v200-search-scope').querySelector('summary').after(...advanced);
    const support = ['v200-restore','progress'].map(get);
    collapse(doc,'Báo cáo và tiến độ',support);
    result.querySelector('h3').after(get('status'));
    const resultHeading = doc.createElement('h4');
    resultHeading.className = 'mis-auto-results-title';
    resultHeading.textContent = 'Top 20 · IS';
    get('rank-objectives').before(resultHeading);
    const aiReport = [...doc.querySelectorAll('body > section')]
      .find(section => section.querySelector('h3')?.textContent.includes('GitHub Sync'));
    if (aiReport) collapse(doc, 'Xuất báo cáo và đồng bộ GitHub', [aiReport]);
    get('results').after(get('v200-save'));
    const exports = result.querySelector('[data-export]').parentElement;
    collapse(doc,'Xuất kết quả',[exports,get('exportSize')],exports);
    mountAutoStrategyEditor(doc);
  }
  if (file === 'ces_optimizer.html') {
    doc.querySelector('h2').hidden = true;
    get('run').textContent = 'Chạy Single Test';
    const run = get('run');
    const settings = run.closest('section');
    const data = get('from').closest('section');
    const common = get('threshold').closest('section');
    const result = get('results').closest('section');
    settings.classList.add('mis-research-settings');
    result.classList.add('mis-research-results');
    const detail = doc.createElement('section');
    detail.id = 'single-tested';
    detail.className = 'mis-research-selection';
    detail.textContent = 'Chạy Single Test hoặc mở một lượt đã lưu.';
    const grid = doc.createElement('div');
    grid.className = 'mis-research-grid';
    data.before(grid);
    grid.append(settings, result, detail);
    settings.prepend(doc.createElement('h3'), common);
    settings.append(data);
    data.classList.add('mis-research-data');
    const position = data.querySelector('details');
    mountInlineRules(doc, data);
    layoutResearchStrategy(doc);
    common.querySelector('h3').hidden = true;
    common.classList.add('common-conditions');
    collapse(doc, 'Dữ liệu / Chi phí', [data.querySelector('.fields'), position], data.firstElementChild);
    const actions = doc.createElement('div');
    actions.className = 'mis-research-actions';
    const auto = doc.createElement('button');
    auto.type = 'button';
    auto.className = 'mis-auto-entry';
    auto.textContent = 'Auto Backtest';
    auto.addEventListener('click', () => openScreen('research', 'ces_auto.html'));
    settings.append(actions);
    actions.append(run, auto);
    mountDraftSource(settings, doc);
    result.prepend(get('status'));
    get('journalPanel').closest('section').hidden = true;
    styleResearchGrid(doc);
  }
  if (file === 'ces_history.html') {
    collapse(doc, 'Phương pháp kiểm chứng', [get('run').closest('section').querySelector('h3 + p')]);
  }
  if (file === 'mis_datahub.html') {
    const inventory = get('inventory');
    const sources = inventory.closest('section');
    collapse(doc, 'Phương pháp dữ liệu và định dạng nhập', [...sources.querySelectorAll(':scope > p')]);
    let currentQuery = 0;
    async function syncSummary() {
      const query = ++currentQuery;
      const key = get('source').value;
      const hub = doc.defaultView.MISDataHub;
      if (!hub) return;
      const set = (name, value) => { document.querySelector('#data-' + name).textContent = value; };
      set('source', hub.sources[key] ?? key);
      for (const [name, text] of Object.entries({range:'Chưa có dữ liệu',last:'Chưa có dữ liệu',quality:'Chưa kiểm toán',warmup:'Chưa kiểm tra'})) set(name,text);
      try {
        const snapshot = await hub.store(key);
        if (query !== currentQuery || !snapshot?.bars?.length) return;
        const bars = snapshot.bars;
        const iso = t => new Date(t).toISOString().slice(0, 10);
        set('range', iso(bars[0].t) + ' → ' + iso(bars.at(-1).t) + ' · ' + bars.length + ' nến');
        set('last', iso(bars.at(-1).t));
        const auditResult = snapshot.audit;
        if (auditResult) set('quality', auditResult.gaps.length + ' khoảng trống · ' + auditResult.bad.length + ' nến lỗi');
        const weeks = MISCES.aggregate(bars,'week').filter(week => week.n===7).length;
        set('warmup', weeks + ' tuần đầy đủ / 200');
      } catch {
        if (query === currentQuery) set('quality', 'Chưa đọc được dữ liệu nguồn.');
      }
    }
    get('source').addEventListener('change', syncSummary);
    const update = new MutationObserver(syncSummary);
    update.observe(inventory,{childList:true,subtree:true});
    syncSummary();
  }
}

function placeResearchJournal(doc) {
  doc?.querySelector('.mis-research-results :is(#save,#v200-save)')?.after(journalPanel);
}

function frameFor(route, container = frames) {
  if (views.has(route.file)) return views.get(route.file);
  const frame = document.createElement('iframe');
  frame.title = route.label;
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    const embedStyle = doc.createElement('style');
    embedStyle.textContent = 'html,body { overflow-y:hidden !important; min-height:0 !important; }' +
      'nav, body > header, [hidden] { display:none !important; }' +
      'body {background:#edf3f5 !important;font-family:system-ui,sans-serif !important}' +
      'section, article {border-radius:12px !important;max-width:100%}' +
      'details>summary {cursor:pointer;font-weight:650;padding:8px}' +
      'pre {white-space:pre-wrap;overflow-wrap:anywhere}' +
      'label,input,select,button {max-width:100%}' +
      '.mis-disclosure>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;list-style:none}' +
      '.mis-disclosure>summary::-webkit-details-marker{display:none}.disclosure-mark{font-weight:750;font-size:1.2rem}' +
      '.mis-disclosure>summary:focus-visible{outline:3px solid #176450;outline-offset:2px}';
    if (route.file === 'ces_optimizer.html') {
      const editors = '#rulesDialog[open]';
      embedStyle.textContent += '@media(max-width:600px){:is(' + editors + '){' +
        'position:fixed;inset:var(--editor-center,50%) 0 auto;margin:0 auto;transform:translateY(-50%);' +
        'max-height:var(--editor-height,85vh)!important;overflow-y:auto}}';
      const fitEditors = () => {
        if (frame.hidden || frame.clientWidth > 600 || !doc.querySelector(editors)) return;
        const bounds = frame.getBoundingClientRect();
        const viewport = window.visualViewport;
        const viewportTop = viewport?.offsetTop ?? 0;
        const top = Math.max(0, viewportTop - bounds.top);
        const bottom = Math.min(frame.clientHeight, viewportTop + (viewport?.height ?? innerHeight) - bounds.top);
        if (bottom <= top + 24) return;
        doc.documentElement.style.setProperty('--editor-center', (top + bottom) / 2 + 'px');
        doc.documentElement.style.setProperty('--editor-height', (bottom - top - 24) + 'px');
      };
      const listeners = new AbortController();
      const options = { signal: listeners.signal, passive: true };
      window.addEventListener('scroll', fitEditors, options);
      window.addEventListener('resize', fitEditors, options);
      window.visualViewport?.addEventListener('scroll', fitEditors, options);
      window.visualViewport?.addEventListener('resize', fitEditors, options);
      doc.addEventListener('click', fitEditors, options);
      frame.addEventListener('load', () => listeners.abort(), { once: true });
    }
    doc.head.append(embedStyle);
    const coinControl = doc.getElementById('coin');
    const coinLabel = coinControl?.closest('label') ?? coinControl?.closest('.coin-picker') ?? coinControl;
    if (coinLabel) coinLabel.hidden = true;
    for (const link of doc.querySelectorAll('a[href]')) {
      const url = new URL(link.href);
      const file = url.pathname.split('/').at(-1);
      if (url.origin === location.origin && ['index.html','ces_monitor.html', ...routes.map(item => item.file)].includes(file)) {
        link.hidden = true;
      }
    }
    refineTool(doc, route.file);
    if (!frame.hidden) placeResearchJournal(doc);
    const resize = () => {
      if (!doc.body || frame.hidden || !frame.getClientRects().length) return;
      const body = doc.body;
      const bounds = body.getBoundingClientRect();
      const margin = parseFloat(doc.defaultView.getComputedStyle(body).marginBottom) || 0;
      const height = Math.ceil(Math.max(bounds.bottom, bounds.top + body.scrollHeight) + margin);
      if (height && frame.height !== String(height)) frame.height = height;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(doc.body);
    doc.addEventListener('toggle', resize, true);
    frame.addEventListener('load', () => {
      observer.disconnect();
      frame.removeEventListener('workspace-visible', resize);
    }, { once: true });
    resize();
    frame.addEventListener('workspace-visible', resize);
    doc.addEventListener('click', event => {
      const link = event.target.closest('a[href]');
      if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const url = new URL(link.href);
      if (url.origin !== location.origin) return;
      const file = url.pathname.split('/').at(-1);
      const next = [...routes, historical].find(item => item.file === file);
      if (next === historical) { event.preventDefault(); historyPanel.open = true; openScreen('research'); return; }
      if (file === 'ces_monitor.html') { event.preventDefault(); openScreen('overview'); return; }
      if (next || file === 'index.html') {
        event.preventDefault();
        openScreen(next?.screen ?? 'overview', next?.file);
      }
    });
    doc.addEventListener('change', event => {
      if (event.target.id === 'coin' && Array.from(asset.options).some(option => option.value === event.target.value)) {
        asset.value = event.target.value;
        syncConfigImportAsset();
      }
    });
    syncAsset(doc);
    if (route.file === 'ces_optimizer.html') {
      deliverSingleHandoff(frame);
      renderSavedSingle(frame);
    }
    if (route.file === 'ces_auto.html') renderSavedAuto(frame);
  });
  frame.src = route.file;
  views.set(route.file, frame);
  container.append(frame);
  return frame;
}

function deliverSingleHandoff(frame) {
  if (!singleHandoff || !frame.contentWindow.MISSingleTest) return;
  frame.contentWindow.MISSingleTest.open(singleHandoff);
  singleHandoff = null;
}

window.MISResearchNavigation = {
  openSingle(candidate) {
    singleHandoff = structuredClone(candidate);
    asset.value = candidate.coin;
    openScreen('research', 'ces_optimizer.html');
  },
};

function render(requested) {
  syncConfigImportAsset();
  requested = screenId(requested);
  activeScreen = Object.hasOwn(screens, requested) ? requested : 'overview';
  const screen = screens[activeScreen];
  const available = routes.filter(route => route.screen === activeScreen);
  const selected = available.find(route => route.file === chosenTool.get(activeScreen)) ?? available[0];
  document.querySelector('#workspace-title').textContent = screen.title + (activeScreen === 'overview' ? ' ' + asset.value : '');
  document.querySelector('#workspace-description').textContent = screen.description;
  for (const link of nav.querySelectorAll('a')) {
    if (link.hash === '#' + activeScreen) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  overview.hidden = activeScreen !== 'overview';
  if (!overview.hidden) MISOverview.select(asset.value);
  MISOverview.setActive(!overview.hidden);
  const researching = activeScreen === 'research';
  document.body.dataset.screen = activeScreen;
  document.getElementById('workspace-overview-actions').hidden = overview.hidden;
  journalPanel.hidden = !researching;
  configurationPanel.hidden = !researching;
  evidencePanel.hidden = !researching;
  library.hidden = !researching;
  research.hidden = activeScreen !== 'research';
  data.hidden = activeScreen !== 'data';
  document.querySelector('#data-asset').textContent = asset.value;
  if (!library.hidden) renderLibrary();
  tools.hidden = researching;
  tools.replaceChildren(...(activeScreen === 'research' ? available : []).map(route => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = route.label;
    button.setAttribute('aria-pressed', String(route === selected));
    button.onclick = () => openScreen(activeScreen, route.file);
    return button;
  }));
  const frame = selected ? frameFor(selected, researching ? researchFrames : frames) : null;
  const historyFrame = activeScreen === 'research' && evidencePanel.open && historyPanel.open ? frameFor(historical, historyPanel) : null;
  for (const view of views.values()) view.hidden = view !== frame && view !== historyFrame;
  if (historyFrame) {
    syncAsset(historyFrame.contentDocument);
    historyFrame.dispatchEvent(new Event('workspace-visible'));
  }
  if (frame) {
    syncAsset(frame.contentDocument);
    placeResearchJournal(frame.contentDocument);
    frame.dispatchEvent(new Event('workspace-visible'));
    if (selected.file === 'ces_optimizer.html') {
      deliverSingleHandoff(frame);
      renderSavedSingle(frame);
    }
    if (selected.file === 'ces_auto.html') renderSavedAuto(frame);
  }
  if(researching)renderJournal();
}

asset.addEventListener('change', () => {
  render(activeScreen);
  for (const frame of views.values()) if (!frame.hidden) syncAsset(frame.contentDocument);
});
window.addEventListener('mis-strategy-change', event => {
  if (event.detail.asset !== asset.value) return;
  if (!library.hidden) renderLibrary();
  renderJournal();
  if (event.detail.source !== 'ranking') {
    views.get('ces_optimizer.html')?.contentWindow.dispatchEvent(new Event('mis-strategy-change'));
  }
});
document.querySelectorAll('[data-research-panel]').forEach(link => link.addEventListener('click', () => {
  document.getElementById(link.dataset.researchPanel).open = true;
}));
evidencePanel.addEventListener('toggle', () => { if (activeScreen === 'research') render('research'); });
historyPanel.addEventListener('toggle', () => { if (activeScreen === 'research') render('research'); });
window.addEventListener('hashchange', () => render(location.hash.slice(1)));
window.addEventListener('popstate', () => render(location.hash.slice(1)));
for (const summary of document.querySelectorAll('details[data-explanation] > summary')) {
  markDisclosure(summary, summary.textContent);
}
const linkedAsset = new URLSearchParams(location.search).get('asset')?.trim().toUpperCase();
if (Array.from(asset.options).some(option => option.value === linkedAsset)) asset.value = linkedAsset;
render(location.hash.slice(1));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
