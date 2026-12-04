'use strict';

// Existing OHLC and Fear loaders report progress through this callback.
function status(message) {
  const output = document.getElementById('overview-status');
  output.textContent = message;
  output.classList.toggle('overview-status-confirmed', message === 'Đã cập nhật dữ liệu xác nhận.');
}

const MISOverview = (() => {
  const at = id => document.getElementById('overview-' + id);
  const dayMs = 86400000;
  const format = value => Number.isFinite(value)
    ? value.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : '—';
  const date = value => Number.isFinite(value) ? new Date(value).toISOString().slice(0, 10) : '—';
  const utc = value => Number.isFinite(value) ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—';
  let asset;
  let request = 0;
  let signalRequest = 0;
  let dailyBars = [];
  let volumeByTime = new Map();
  let observations = new Map();
  let chart;
  let zoneIndex = null;
  let zoneBand = null;
  let currentSnapshot = null;
  let overviewActive = false;
  let liveSample = null;
  let fearTimer = null;
  const liveLabels = {
    connecting: 'Đang kết nối nến Live',
    live: 'LIVE · WebSocket',
    fallback: 'LIVE · REST dự phòng',
    stale: 'Live gián đoạn · Dữ liệu có thể đã cũ',
    closed: 'Đang chờ nến Live mới',
    inactive: 'Live tạm dừng',
  };

  const frameNames = { D: 'ngày', W: 'tuần', M: 'tháng' };
  const fearColors = [
    [25, '#b22128'], [45, '#c05515'], [56, '#a37c00'], [76, '#4c9a42'], [101, '#17633a']
  ];
  const fearColor = value => fearColors.find(([limit]) => value < limit)[1];
  const priceLabel = value => value.toLocaleString('vi-VN', {
    maximumSignificantDigits: 6
  });

  function splitInput(bars, getValue) {
    const input = [];
    const positions = [];
    for (const [index, bar] of bars.entries()) {
      if (index && bars[index - 1].end !== bar.t) input.push(null);
      positions.push(input.length);
      input.push(getValue(bar));
    }
    return { input, positions };
  }

  function indicatorValues(bars, getValue, calculate, period) {
    const { input, positions } = splitInput(bars, getValue);
    const values = calculate(input, period);
    return positions.map(position => values[position]);
  }

  function updateChart() {
    const timeframe = at('chart-frame').value;
    const settings = MISIndicatorSettings.get();
    const now = Date.now();
    const confirmed = MISOverviewChartData.aggregate(dailyBars, volumeByTime, timeframe, now);
    const provisional = liveSample && liveSample.asset === asset && liveSample.frame === timeframe ? liveSample.bar : null;
    const bars = MISOverviewLiveData.merge(confirmed, provisional, timeframe, now);
    const size = 180;
    const visible = bars.slice(-size);
    const weeks = settings.ema ?
      (timeframe === 'W' ? confirmed : MISOverviewChartData.aggregate(dailyBars, volumeByTime, 'W', now)) : [];
    const weeklyCloses = weeks.map(bar => bar.c);
    const ema = MISCES.ema(weeklyCloses, 200);
    const displayEMA = MISOverviewChartData.alignWeeklyEMA(visible, weeks, ema);
    const hasLive = Boolean(visible.at(-1)?.provisional);
    if (settings.ema && hasLive) {
      const weekStart = MISOverviewLiveData.periodAt(now, 'W').start;
      displayEMA[displayEMA.length - 1] = weeks.at(-1)?.end === weekStart ?
        MISCES.ema([...weeklyCloses, visible.at(-1).c], 200).at(-1) : null;
    }
    const displayFear = settings.fear ? MISOverviewChartData.alignFear(visible.filter(bar => !bar.provisional), observations) : [];
    const lastFear = displayFear.at(-1);
    if (settings.fear && hasLive) displayFear.push(null);
    settings.rsi = settings.rsi && timeframe !== 'D';
    chart = { bars: visible, settings, timeframe,
      ema: displayEMA,
      fear: displayFear,
      mfi: settings.mfi ? indicatorValues(bars, bar => ({
        high: bar.h, low: bar.l, close: bar.c, volume: bar.v
      }), MISIndicators.calculateMFI, settings.mfiPeriod).slice(-size) : [],
      rsi: settings.rsi ? indicatorValues(bars, bar => bar.c,
        MISIndicators.calculateRSI, settings.rsiPeriod).slice(-size) : [] };
    at('chart-caption').textContent = 'Nến ' + frameNames[timeframe] +
      (hasLive ? ' đã đóng + nến đang hình thành' : ' đã đóng') + ' · UTC';
    at('chart').setAttribute('aria-label', 'Biểu đồ nến ' + frameNames[timeframe] + ' ' + (asset || ''));
    at('chart-empty').hidden = visible.length > 0;
    at('chart-empty').textContent = 'Chưa có nến ' + frameNames[timeframe] + ' đầy đủ đã đóng.';
    at('chart-range').textContent = visible.length ? date(visible[0].t) + ' → ' +
      date(hasLive ? now : visible.at(-1).end - dayMs) + ' · UTC · ' +
      (hasLive ? 'Giá nến đang hình thành ' : 'Giá đóng ') + priceLabel(visible.at(-1).c) : '-';
    at('fear-info').hidden = !settings.fear;
    at('fear-status').hidden = !settings.fear;
    if (!settings.fear) at('fear-note').open = false;
    at('fear-status').textContent = settings.fear ?
      'Fear & Greed: ' + (Number.isFinite(lastFear) ? format(lastFear) : '—') +
      ' · Khung ' + frameNames[timeframe] + (asset && asset !== 'BTC' ? ' · Tham chiếu BTC' : '') : '';
    for (const name of ['mfi', 'rsi']) {
      at(name + '-panel').hidden = !settings[name];
      if (!settings[name]) continue;
      const last = chart[name].at(-1);
      at(name + '-status').textContent = name.toUpperCase() + ' (' + settings[name + 'Period'] + ') (' +
        settings[name + 'Low'] + '/' + settings[name + 'High'] + '): gần nhất ' +
        (Number.isFinite(last) ? format(last) : '—') + (hasLive ? ' (chưa đóng)' : '');
    }
    chartInspector.update(asset, chart);
    draw();
  }

  let liveBasis;
  let marketQuote;
  let weeklyMarket;
  let liveExpiry;
  let confirmedEntry;
  let marketEntry;

  async function fetchCurrentWeek(coin, ticket) {
    const query = new URLSearchParams({ instId: coin + '-USDT', bar: '1Wutc', limit: '2' });
    const response = await fetch('https://www.okx.com/api/v5/market/candles?' + query,
      { signal:AbortSignal.timeout(10000),cache:'no-store' });
    if (!response.ok || ticket !== request) return null;
    const body = await response.json();
    if (body.code !== '0' || !Array.isArray(body.data)) return null;
    const asOf = Date.now();
    const bar = body.data?.map(row => MISOverviewLiveData.parse(row,'W'))
      .find(row => MISOverviewLiveData.isCurrent(row,'W',asOf));
    return bar && { bar: { ...bar, volumeSource: 'OKX ' + coin + '/USDT' }, asOf };
  }

  let observedFlex;
  let observedId;
  let observedLive;
  let observedLabel;
  let observerSelection;
  let latestMarketSnapshot;

  function indicatorIdentity(row, index) {
    return row.id ?? index;
  }

  function fearDisplayFor(snapshot, time, live = false) {
    const source = snapshot?.fearDisplay;
    if (!source || !Number.isFinite(time)) return;
    const period = MISV190Data.weekStart(live ? time : time - 1);
    const expected = live ? Math.floor((time - period) / dayMs) + 1 : 7;
    const mean = MISV190Data.fearMean(source.daily ?? new Map(), period, expected);
    return { ...mean, time, live, retrievedAt: source.retrievedAt, error: source.error };
  }

  function renderWeekComparison(confirmed, current) {
    observedLive=current;
    const showConfirmed = Boolean(confirmed && !stalePrice(confirmed.time, confirmed.end));
    paintScore('score', confirmed?.signal, showConfirmed);
    const comparison=at('week-comparison');
    const before=new Map(((showConfirmed && confirmed.signal.fearDisplay?.details) ||
      confirmed?.signal.details || []).map((row,i)=>[indicatorIdentity(row,i),row]));
    const live=new Map((current?.fearDisplay?.details ?? current?.details ?? []).map((row,i)=>[indicatorIdentity(row,i),row]));
    const rows=(observedFlex?.dynamic ?? []).filter(row=>observedFlex.strategyVersion===2||row.type!=='MFI'||row.weight>0);
    const displayed = rows.flatMap((indicator, i) => {
      if (!indicator.enabled) return [];
      const id = observedFlex.strategyVersion === 2 ? indicator.id : i;
      const card = element('div');
      card.className = 'overview-indicator-card';
      card.append(element('strong', CESDynamic.name(indicator)));
      const values = element('dl');
      for (const [label, detail] of [[observedLabel,before.get(id)],['Live',live.get(id)]]) {
        const cell = element('div');
        cell.append(element('dt',label),element('dd',Number.isFinite(detail?.a) ? format(detail.a) : 'N/A'));
        values.append(cell);
      }
      card.append(values);
      return [card];
    });
    comparison.replaceChildren(...displayed);
    at('indicator-cutoff').textContent=confirmed?' · Xác nhận '+utc(confirmed.time):' · Chờ mốc xác nhận';
    const points=readiness(observedFlex,current?.fearDisplay ?? current);
    at('readiness').textContent=Number.isFinite(points)?format(points)+' / 100':'N/A';
    const bar = at('readiness-bar');
    bar.hidden = !Number.isFinite(points);
    if (Number.isFinite(points)) bar.value = points;
    renderHypothesis();
  }

  function readiness(flex, signal) {
    if(!flex||!signal||flex.strategyVersion!==2)return null;
    const weights=flex.dynamic.filter(row=>row.enabled&&row.weight>0);
    const total=weights.reduce((sum,row)=>sum+row.weight,0);
    if(!total)return null;
    const details=new Map(signal.details.map(row=>[row.id,row]));
    let score=0;
    for(const row of weights){
      const detail=details.get(row.id);
      if(typeof detail?.pass!=='boolean'||!Number.isFinite(detail.a))return null;
      if(row.type==='legacy'){
        if(!Number.isFinite(detail.points))return null;
        score+=detail.points;
        continue;
      }
      if(['up','down'].includes(row.op)){
        if(detail.pass)score+=100*row.weight/total;
        continue;
      }
      const {a,b,close}=detail;
      if(!Number.isFinite(b))return null;
      let scale=1,width=10;
      if(['EMA','SMA','BB'].includes(row.type)){scale=b/100;width=5;}
      if(row.type==='MACD'){scale=close/100;width=1;}
      if(!Number.isFinite(scale)||scale<=0)return null;
      const le=row.op==='le';
      if(['RSI','MFI','Fear','ADX'].includes(row.type))width=Math.min(width,le?100-b:b);
      const degree=width>0?Math.max(0,1-Math.max(0,(le?a-b:b-a)/scale)/width):Number(detail.pass);
      score+=100*row.weight/total*degree;
    }
    return score;
  }

  function renderHypothesis() {
    const fresh=observedLive&&Number.isFinite(observedLive.score);
    const enabled=at('hypothesis').checked;
    at('hypothesis-result').textContent=enabled
      ? !fresh?'Giả định: chưa đủ dữ liệu Live.'
        : 'Giả định: '+(observedLive.score>=observedFlex.threshold?'đạt':'chưa đạt')+' ngưỡng điểm CES.'
      :'';
  }
  at('hypothesis').addEventListener('change',renderHypothesis);

  function updateProvisional() {
    clearTimeout(liveExpiry);
    const basis = liveBasis;
    const market = weeklyMarket;
    const now = Date.now();
    const fresh = value => Number.isFinite(value) && value <= now && now - value <= 300000;
    const streamed = liveSample?.asset === asset && liveSample.frame === 'W' &&
      ['live','fallback'].includes(liveSample.state) && liveSample.bar
      ? { bar: { ...liveSample.bar, volumeSource: 'OKX ' + asset + '/USDT' }, asOf: liveSample.updatedAt } : null;
    const disabledStream = liveSample?.frame === 'W' && ['closed','stale'].includes(liveSample.state);
    const liveAsset = streamed ?? (disabledStream ? null : market?.asset);
    const liveBtc = asset === 'BTC' ? liveAsset : market?.btc;
    const fearDisplay = fearDisplayFor(basis?.snapshot, now, true);
    const sentiment = fearDisplay ?? MISV190Data.weeklyFear(basis?.snapshot.observedRows ?? [], now, true);
    let signal;
    let decision = { state: 'missing' };
    if (basis && overviewActive && navigator.onLine &&
        liveAsset && liveBtc && fresh(liveAsset.asOf) && fresh(liveBtc.asOf) &&
        fresh(marketQuote?.asOf) && liveAsset.bar.t === MISV190Data.weekStart(now) &&
        liveBtc.bar.t === liveAsset.bar.t) {
      const { a, b, fear } = basis.snapshot;
      try {
        const provisional = { asset: liveAsset.bar, btc: liveBtc.bar, asOf: now };
        const evaluate = (flex, fearDisplay) => CESDynamic.signals(a, b, fear, {
          flex, threshold: flex.threshold, provisional, fearDisplay,
        }).signals.get(now);
        signal = evaluate(basis.liveFlex, fearDisplay);
        if (!basis.historical) decision = MISV190Data.liveDecision({
          signal: basis.liveFlex === basis.flex ? signal : evaluate(basis.flex), now, rules:basis.rules,
          market:{consistent:marketQuote.price>=liveAsset.bar.l&&marketQuote.price<=liveAsset.bar.h,quoteAt:marketQuote.asOf,candleAt:Math.min(liveAsset.asOf,liveBtc.asOf),
            price:marketQuote.price,complete:true}});
      } catch {
        decision = { state: 'missing' };
      }
      liveExpiry = setTimeout(updateProvisional, Math.max(1,
        Math.min(marketQuote.asOf,liveAsset.asOf,liveBtc.asOf)+300001-now));
    }
    // A Live signal exists only after the current candle and quote freshness checks.
    paintScore('live-ces', signal, true);
    const coverage = 'F&G ' + sentiment.count + '/' + sentiment.expected + ' ngày' +
      ' · Nến ' + (liveAsset ? utc(liveAsset.asOf) : '—') + ' · Giá ' +
      (marketQuote ? utc(marketQuote.asOf) : '—');
    at('live-coverage').textContent = coverage +
      (!Number.isFinite(signal?.score) ? ' · Chưa đủ dữ liệu Live đã xác minh.' : '');
    renderWeekComparison(confirmedEntry,signal);
    if (decision.state === 'conditional') {
      showDecision('BUY – ĐỀ XUẤT MUA · Live – nến tuần chưa đóng. Chỉ khi chưa có vị thế.');
      at('next').textContent = 'Buy 1 có điều kiện';
      at('allocation').textContent = metric(decision.pct);
    } else if (basis && marketEntry) {
      renderSignal(marketEntry.time, marketEntry.signal, basis.flex, basis.snapshot.end, basis.adjusted);
      at('next').textContent = '—';
      at('allocation').textContent = '—';
    } else if (at('decision').dataset.state === 'buy – đề xuất mua') {
      showDecision('WAIT · Thiếu dữ liệu Live đã xác minh.');
    }
  }

  function onLive(sample) {
    const redraw = !liveSample || liveSample.bar !== sample.bar;
    liveSample = sample;
    const state = at('live-status');
    state.dataset.state = sample.state;
    const label = liveLabels[sample.state];
    if (state.textContent !== label) state.textContent = label;
    at('live-updated').textContent = sample.updatedAt ?
      'Cập nhật ' + new Date(sample.updatedAt).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : '';
    if (redraw) updateChart();
    updateProvisional();
  }

  function syncLive() {
    const active = overviewActive && document.visibilityState === 'visible';
    if (active && navigator.onLine && asset) live.start(asset, at('chart-frame').value);
    else {
      const last = liveSample;
      live.stop();
      if (active && !navigator.onLine) onLive({ ...last, bar: null, state: 'stale' });
    }
    if (active && fearTimer === null) {
      fearTimer = setInterval(async () => {
        if (!navigator.onLine) return;
        const observed = new Map();
        try {
          await fearDaily(observed, false);
          if (overviewActive && document.visibilityState === 'visible') {
            observations = observed;
            updateChart();
          }
        } catch {
          // Preserve the last observations if Alternative.me is unavailable.
        }
      }, 15 * 60 * 1000);
    } else if (!active && fearTimer !== null) {
      clearInterval(fearTimer);
      fearTimer = null;
    }
  }

  function setActive(value) {
    overviewActive = value;
    syncLive();
  }

  function surface(canvas, bars) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return null;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.font = '11px system-ui';
    const left = 36;
    const right = width - 70;
    const top = 14;
    const bottom = height - 23;
    const step = (right - left) / Math.max(1, bars.length);
    const x = index => left + step * (index + .5);
    return { ctx, width, left, right, top, bottom, step, x };
  }

  function yScale(surface, low, high) {
    const { top, bottom } = surface;
    return value => bottom - (value - low) * (bottom - top) / (high - low);
  }

  function stroke(ctx, x1, y1, x2, y2, color, width = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function grid(view, ticks, y, formatTick, side = 'right') {
    const { ctx, left, right } = view;
    for (const value of ticks) {
      const height = y(value);
      stroke(ctx, left, height, right, height, '#dfe8ea');
      ctx.fillStyle = '#475e68';
      ctx.textAlign = side === 'right' ? 'left' : 'right';
      ctx.fillText(formatTick(value), side === 'right' ? right + 4 : left - 4, height + 4);
    }
    ctx.textAlign = 'left';
  }

  function timeLabels(view, bars) {
    const { ctx, left, right, width, bottom, x } = view;
    const steps = width < 450 ? 2 : 4;
    const indices = new Set(Array.from({ length: steps + 1 }, (_, index) =>
      Math.round(index * (bars.length - 1) / steps)));
    ctx.fillStyle = '#475e68';
    for (const index of indices) {
      const label = date(bars[index].t);
      const halfText = ctx.measureText(label).width / 2;
      ctx.textAlign = 'center';
      ctx.fillText(label, Math.min(right - halfText, Math.max(left + halfText, x(index))), bottom + 16);
    }
    ctx.textAlign = 'left';
  }

  function drawSeries(view, bars, values, y, color, pointRadius = 0) {
    const { ctx, x } = view;
    values.forEach((value, index) => {
      if (!Number.isFinite(value)) return;
      const previous = values[index - 1];
      const shade = color(value);
      if (Number.isFinite(previous) && bars[index - 1].end === bars[index].t) {
        stroke(ctx, x(index - 1), y(previous), x(index), y(value), shade, 1.6);
      }
      if (pointRadius) {
        ctx.fillStyle = shade;
        ctx.beginPath();
        ctx.arc(x(index), y(value), pointRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  function drawPrice() {
    const { bars, settings, ema, fear } = chart;
    const view = surface(at('chart'), bars);
    if (!view || !bars.length) return;
    const { ctx, left, right, top, bottom, step, x } = view;
    const low = Math.min(...bars.map(bar => bar.l), ...ema.filter(Number.isFinite));
    const high = Math.max(...bars.map(bar => bar.h), ...ema.filter(Number.isFinite));
    const margin = (high - low || high) * .04;
    const y = yScale(view, low - margin, high + margin);
    if (zoneBand) {
      const upper = Math.max(top, y(zoneBand.high));
      const lower = Math.min(bottom, y(zoneBand.low));
      if (lower > upper) {
        ctx.fillStyle = '#e3f1ed';
        ctx.fillRect(left, upper, right - left, lower - upper);
      }
    }
    grid(view, [low, (low + high) / 2, high], y, priceLabel);
    const bodyWidth = Math.max(1, Math.min(step * .68, 14));
    bars.forEach((bar, index) => {
      const position = x(index);
      const color = bar.c >= bar.o ? '#11705b' : '#b1393f';
      stroke(ctx, position, y(bar.h), position, y(bar.l), color);
      ctx.fillStyle = color;
      ctx.fillRect(position - bodyWidth / 2, y(Math.max(bar.o, bar.c)),
        bodyWidth, Math.max(1, Math.abs(y(bar.o) - y(bar.c))));
      if (bar.provisional) {
        ctx.fillStyle = 'rgba(36,86,106,.09)';
        ctx.fillRect(position - step / 2, top, step, bottom - top);
        ctx.fillStyle = '#24566a';
        ctx.textAlign = 'right';
        ctx.fillText('LIVE', Math.min(right, position + 14), top + 12);
        ctx.textAlign = 'left';
      }
    });
    if (settings.ema && ema.some(Number.isFinite)) {
      ctx.setLineDash([5, 4]);
      drawSeries(view, bars, ema, y, () => '#996016');
      ctx.setLineDash([]);
      ctx.fillStyle = '#75470d';
      ctx.fillText('EMA200W', left + 4, top + 12);
    }
    const fearY = settings.fear ? yScale(view, 0, 100) : null;
    if (fearY) {
      const observed = [0, 25, 50, 75, 100];
      ctx.textAlign = 'right';
      ctx.fillStyle = '#475e68';
      observed.forEach(value => ctx.fillText(value, left - 4, fearY(value) + 4));
      ctx.textAlign = 'left';
      drawSeries(view, bars, fear, fearY, fearColor, Math.min(2.6, Math.max(1.5, step / 3)));
    }
    timeLabels(view, bars);
    chartInspector.overlay('price', view, y, fearY);
  }

  function drawOscillator(name, color) {
    const { bars, settings } = chart;
    const view = surface(at(name + '-chart'), bars);
    if (!view || !bars.length) return;
    const { ctx, left, right } = view;
    const y = yScale(view, 0, 100);
    grid(view, [0, 50, 100], y, String);
    ctx.setLineDash([4, 4]);
    for (const threshold of [settings[name + 'Low'], settings[name + 'High']]) {
      stroke(ctx, left, y(threshold), right, y(threshold), '#8d6334');
      ctx.fillStyle = '#75470d';
      ctx.fillText(threshold, right + 26, y(threshold) + 4);
    }
    ctx.setLineDash([]);
    drawSeries(view, bars, chart[name], y, () => color, 1.4);
    timeLabels(view, bars);
    chartInspector.overlay(name, view, y);
  }

  function draw() {
    if (!chart) return;
    drawPrice();
    if (chart.settings.mfi) drawOscillator('mfi', '#7253a4');
    if (chart.settings.rsi) drawOscillator('rsi', '#1d609d');
  }

  function zoneFor(bars) {
    const peak = bars.reduce((max, row) => Math.max(max, row.h), 0);
    if (!peak || !bars.length) return;
    const { drawdown: dd, index } = MISResearchWorkspace.zone(peak, bars.at(-1).c);
    zoneIndex = index;
    zoneBand = { low: peak * .45, high: peak * .50 };
    draw();
    document.querySelectorAll('.overview-zones li').forEach((item, i) => {
      if (i === index) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    });
    at('zone').textContent = asset + ' giảm ' + format(dd) + '% · Z' + index +
      ' · Giá đóng ngày ' + date(bars.at(-1).t) + ' so với đỉnh giá cao trong chuỗi tài sản; khác BTC gate theo tuần.';
  }

  function element(tag, label) {
    const node = document.createElement(tag);
    if (label !== undefined) node.textContent = label;
    return node;
  }

  function candidateTitle(candidate) {
    if (candidate?.single) return 'Single Test · CES-' + candidate.mode;
    return candidate ? (candidate.rank ? 'Top ' + candidate.rank + ' – ' : '') + 'CES-' + candidate.mode + (candidate.historical ? ' · Lịch sử' : '') : 'Cấu hình đang soạn';
  }

  function metric(value) {
    return Number.isFinite(value) ? format(value) + '%' : '—';
  }

  let observationMode;
  let observationReports = {};
  let reportReadFailed = false;
  let reportRequest = 0;

  function selectedReportRun(coin) {
    return MISStrategy.selection(coin)?.match(/^(.+):is:[0-9]+$/)?.[1];
  }

  async function syncObservation(coin, { recalculateMarket = false } = {}) {
    const ticket = request;
    const sequence = ++reportRequest;
    try {
      const runId = selectedReportRun(coin);
      const [legacy,journal] = await Promise.all([
        MISStrategy.readResearchReports(coin, runId).catch(() => null),
        MISV200Journal.read(coin).catch(() => null),
      ]);
      if (coin !== asset || ticket !== request || sequence !== reportRequest) return;
      if (runId !== selectedReportRun(coin)) return syncObservation(coin, { recalculateMarket });

      observerSelection=journal?.selection?.id ?? MISStrategy.selection(coin);
      const rankedRuns=(journal?.runs ?? []).map(entry=>entry.run)
        .filter(report=>MISStrategy.eligibleInSample(report).length);
      const selected=rankedRuns.find(report=>report.provenance.runId===journal?.selection?.runId);
      const latest=selected??rankedRuns[0]??legacy?.latest;
      const byMode={...legacy?.byMode};
      for(const report of rankedRuns.slice().reverse())byMode[report.mode]=report;
      observationReports={...legacy,latest,selected:selected??legacy?.selected,byMode,journal,rankedRuns};
      reportReadFailed=!journal&&!legacy||legacy?.unrecognized===true;
      // Resolve the mode at render time. The user can switch it during the read.
      await recalculate(recalculateMarket ? currentSnapshot : null);
    } catch (error) {
      if (coin === asset && ticket === request && sequence === reportRequest) {
        status('Không thể đọc cấu hình: ' + error.message);
      }
    }
  }

  function observationRow(row, candidate, coin, historical = false) {
    const tr = element('tr');
    const choice = element('td');
    const rank = element('th', historical ? 'Đã chọn' : row.single ? 'Single Test' : String(row.rank ?? '—'));
    rank.scope = 'row';
    const button = element('button');
    const selected = row.id === candidate?.id;
    const marker = element('span', selected ? '✓' : '○');
    marker.setAttribute('aria-hidden','true');
    button.append(marker);
    button.type = 'button';
    button.setAttribute('aria-pressed',String(selected));
    button.setAttribute('aria-label','Chọn ' + candidateTitle(row));
    button.title = candidateTitle(row) + ' · Run ' + row.runId;
    tr.addEventListener('click', () => {
      if (asset === coin) selectJournalRun(row.v200 ? row.runId : null,row.id);
    });
    choice.append(button);
    tr.append(choice,rank,...['roi','cagr','mdd','mae'].map(key=>element('td',metric(row[key]))));
    return tr;
  }

  function visibleJournalReport() {
    const {journal,rankedRuns = []} = observationReports;
    return rankedRuns.find(run => run.provenance.runId === journal?.selection?.runId) ?? rankedRuns[0];
  }

  function renderJournalCandidates(report) {
    const {journal,rankedRuns} = observationReports;
    const source = at('run-source');
    for (const option of source.options) option.disabled = !rankedRuns.some(run=>run.v200===option.value);
    source.value = report.v200;
    const run = at('run');
    const selectedRun = report.provenance.runId;
    run.replaceChildren(...journal.runs.filter(({run})=>run.v200===report.v200 &&
      MISStrategy.eligibleInSample(run).length).map(({run,savedAt})=>new Option(
      'CES-' + run.mode + ' · ' + new Date(savedAt).toLocaleString('vi-VN') + ' · ' +
      run.provenance.runId.slice(0,8) + (run.provenance.fearRetro ? ' · Fear hồi cứu' : ''),run.provenance.runId)));
    run.value = selectedRun;
    const single = report.v200 === 'single';
    const ranking = single ? null : MISStrategy.ranking(report);
    const visible = single ? [] : MISStrategy.observationRows(report).slice(0,15);
    const rows = MISStrategy.observationRows(report,true);
    const candidate = rows.find(row=>row.id===journal.selection?.id);
    const archived = !single && candidate && !visible.some(row=>row.id===candidate.id);
    at('sources').hidden = false;
    at('mode-control').hidden = true;
    at('goal-control').hidden = single;
    if (ranking) at('goal').value = ranking.goal;
    at('ranking').hidden = single;
    at('ranking-head').hidden = single;
    at('ranking-label').textContent = 'Top 15 · IS';
    at('ranking-coverage').textContent = single ? '' : visible.length + '/' + rows.length + ' hợp lệ';
    at('rows').replaceChildren(...visible.map(row=>observationRow(row,candidate,asset)));
    at('archived').replaceChildren(...(archived ? [observationRow(candidate,candidate,asset,true)] : []));
    at('archived').hidden = !archived;
    const card = at('single-card');
    card.hidden = !single;
    card.replaceChildren();
    if (single && rows[0]) {
      const row = rows[0];
      const action = element('button',(candidate ? '✓ ' : '') + 'Single Test · CES-' + row.mode);
      action.type = 'button';
      action.setAttribute('aria-pressed',String(Boolean(candidate)));
      action.addEventListener('click',()=>selectJournalRun(selectedRun,row.id));
      const metrics = element('dl');
      metrics.className = 'overview-kpis';
      for (const key of ['roi','cagr','mdd','mae']) {
        const cell = element('div');
        cell.append(element('dt',key.toUpperCase()),element('dd',metric(row[key])));
        metrics.append(cell);
      }
      card.append(action,metrics);
      if (report.results[0].buyCount===0) card.append(element('p','Không có giao dịch.'));
    }
    at('observation-config').hidden = true;
    const active = at('active-selection');
    active.hidden = !candidate;
    active.textContent = candidate ? '✓ ' + candidateTitle(candidate) + ' · ' + selectedRun : '';
    at('save-note').hidden = false;
    at('research-link').hidden = false;
    at('candidate-note').textContent = [
      archived ? 'Giữ cấu hình đã chọn ngoài Top 15.' : ranking?.missing ? ranking.missing + ' ứng viên thiếu chỉ số.' : '',
      report.provenance.fearRetro ? 'Nguồn kết quả Research đã lưu: Fear & Greed hồi cứu · ' + report.provenance.fearRetro.provider + '.' : ''
    ].filter(Boolean).join(' ');
    return candidate;
  }

  async function selectJournalRun(runId,id = null) {
    const coin = asset;
    try { await MISV200Journal.select(coin,id,runId); }
    catch (error) {
      if (asset !== coin) return;
      renderCandidates();
      status(error.message);
    }
  }

  function renderCandidates() {
    const coin = asset;
    const reportV2 = visibleJournalReport();
    if (reportV2) return renderJournalCandidates(reportV2);
    at('sources').hidden = true;
    at('single-card').hidden = true;
    at('observation-config').hidden = false;
    at('active-selection').hidden = true;
    at('save-note').hidden = true;
    at('ranking').hidden = false;
    at('ranking-head').hidden = false;
    let inventory;
    try {
      inventory = MISStrategy.candidateInventory(coin);
    } catch {
      at('rows').replaceChildren();
      at('archived').replaceChildren();
      at('archived').hidden = true;
      at('mode-control').hidden = true;
      at('observation-config').textContent = 'Bản soạn';
      at('candidate-note').textContent = 'Chưa xác định được số ứng viên. Không đọc được bảng xếp hạng đã lưu.';
      at('research-link').hidden = false;
      return undefined;
    }
    const { entries, runCount } = inventory;
    const { latest, selected } = observationReports;
    const { byMode = {} } = observationReports;
    const sourceReports = [...new Set([latest,selected,...Object.values(byMode)].filter(Boolean))];
    const allSavedRows = sourceReports.flatMap(report => MISStrategy.observationRows(report, true));
    const savedId = observerSelection;
    const saved = [...allSavedRows, ...entries].find(row => row.id === savedId);
    const modes = [...new Set([...(latest ? [latest.mode] : []), ...entries.map(row => row.mode),
      ...Object.keys(byMode), ...(saved ? [saved.mode] : [])])];
    const mode = observationMode ?? saved?.mode ?? modes[0];
    const first = entries.find(row => row.mode === mode);
    const report = latest?.mode === mode ? latest : byMode[mode] ?? (selected?.mode === mode ? selected : undefined);
    const modeRows = report ? MISStrategy.observationRows(report) : first
      ? entries.filter(row => row.mode === mode && row.runId === first.runId) : [];
    const visible = modeRows.slice(0, 15);
    const ranked = report ? MISStrategy.ranking(report) : null;
    at('ranking-label').textContent = 'Top 15' + (ranked ? ' · Theo ' + ranked.goal.toUpperCase() : '');
    at('ranking-coverage').textContent = ranked?.missing ? ranked.missing + ' ứng viên thiếu chỉ số.' : '';
    const candidate = saved?.mode === mode ? saved : visible[0];
    const archived = candidate && !visible.some(row => row.id === candidate.id);
    const modeSelect = at('mode');
    modeSelect.replaceChildren(...modes.map(value => new Option('CES-' + value, value)));
    modeSelect.value = mode ?? '';
    at('mode-control').hidden = modes.length < 2;
    at('observation-config').textContent = candidate ? candidateTitle(candidate) : mode ? 'CES-' + mode : 'Bản soạn';
    at('rows').replaceChildren(...visible.map(row => observationRow(row,candidate,coin)));
    at('archived').replaceChildren(...(archived ? [observationRow(candidate,candidate,coin,true)] : []));
    at('archived').hidden = !archived;
    const missingSelection = savedId && !saved ? ' Cấu hình đã chọn không còn khả dụng.' : '';
    at('research-link').hidden = visible.length > 0;
    const count = report ? visible.length + '/' + MISStrategy.eligibleInSample(report).length
      : String(visible.length);
    at('candidate-note').textContent = visible.length
      ? count + ' ứng viên hợp lệ đang hiển thị.' + missingSelection +
        (archived ? ' Giữ cấu hình đã chọn từ lượt trước.' :
          !candidate ? ' Chọn một hàng để xem cấu hình.' : '')
      : reportReadFailed ? 'Chưa xác định được số ứng viên. Không đọc được báo cáo đã lưu.'
      : 'Không có ứng viên hợp lệ.' + missingSelection + (runCount || latest
        ? ' Có lượt đã lưu, nhưng không có ứng viên đủ điều kiện để hiển thị.'
        : ' Chưa có lượt trong bảng xếp hạng đã lưu của trình duyệt này.');
    return candidate;
  }

  function ruleTable(title, rows) {
    const table = element('table');
    table.append(element('caption', title));
    const body = table.createTBody();
    for (const [label, value, detail] of rows) {
      const row = body.insertRow();
      const name = element('th', label);
      name.scope = 'row';
      name.title = detail;
      name.setAttribute('aria-label', label + '. ' + detail);
      row.append(name, element('td', value));
    }
    return table;
  }

  function renderConfiguration(candidate) {
    const historical = Boolean(candidate && (candidate.historical ?? !candidate.flex?.indicatorSchema));
    const state = historical ? MISStrategy.model(asset,candidate) : MISStrategy.active(asset,candidate);
    const title = candidate && !at('archived').hidden
      ? 'Cấu hình đã lưu – CES-' + candidate.mode : candidateTitle(candidate);
    at('selected-title').textContent = title;
    at('observed').textContent = title;
    if (candidate) at('observation-config').textContent = title;
    at('kpis').replaceChildren();
    at('kpis').hidden = !candidate;
    const id=candidate?.id??null;
    if(id!==observedId){
      at('hypothesis').checked=false;
      observedId=id;
      confirmedEntry=null;
    }
    observedFlex = candidate?.flex ?? state.flex;
    observedLabel = candidate?.single ? 'Single Test' :
      candidate?.rank ? 'Top ' + candidate.rank : candidate ? 'Cấu hình đã chọn' : 'Bản soạn';
    at('confirmed-label').textContent = 'CES_' + observedLabel;
    at('hypothesis-control').hidden=!state.flex.hardFilters?.some(filter=>filter.enabled);
    renderConfirmed(confirmedEntry, observedFlex);
    at('rules').replaceChildren();
    at('rules').hidden = !candidate;
    at('next').textContent = '—';
    at('allocation').textContent = '—';
    if (!candidate) {
      at('config-summary').textContent = 'Chưa có kết quả kiểm thử cho bản đang soạn.';
      return state;
    }
    const keys = ['ROI', 'CAGR', 'MDD', 'MAE'];
    at('kpis').replaceChildren(...keys.map(key => {
      const box = element('div');
      box.append(element('dt', key), element('dd', metric(candidate[key.toLowerCase()])));
      return box;
    }));
    const period = candidate.inSample?.length === 2 ? candidate.inSample.join('–') : 'Chưa lưu ngày trong mẫu';
    const full = candidate.from && candidate.to ? candidate.from + '–' + candidate.to : null;
    at('config-summary').textContent = (historical ? 'Lịch sử · Kết quả gốc, cần chạy lại cho V1.9.0. ' : '') + 'Trong mẫu · ' + period + (full && full !== period ? ' · Backtest ' + full : '') + ' · Run ' + candidate.runId.slice(0, 8);
    const { rules, trailingAllocation } = MISStrategy.rulesFor(candidate.mode, state.rules[candidate.mode]);
    const buy = rules.buy.map((leg, i) => [
      'Buy ' + (i + 1) + (i === 0 ? ' (Đủ điều kiện)' : ' (−' + metric(leg.drop) + ')'), metric(leg.pct),
      i === 0 ? 'Đủ điều kiện CES · mở cửa thứ Hai'
        : 'Đủ CES; đóng tuần giảm ≥ ' + metric(leg.drop) + ' so với giá khớp Buy1 · mở cửa thứ Hai',
    ]);
    for (let i = buy.length; i < 3; i++) buy.push(['Buy ' + (i + 1), '—', 'Không áp dụng cho cấu hình này']);
    const sell = rules.sell.map((leg, i) => ['TP' + (i + 1) + ' (+' + metric(leg.gain) + ')', metric(leg.pct), 'Đỉnh ngày ≥ giá vốn bình quân + ' + metric(leg.gain)]);
    sell.push(['Trailing (−' + metric(rules.trail) + ')', metric(trailingAllocation), 'Từ nến sau TP cuối; giá giảm ' + metric(rules.trail) + ' từ đỉnh theo dõi']);
    at('rules').append(ruleTable('MUA · 100%', buy), ruleTable('BÁN · 100%', sell));
    at('next').textContent = 'Buy 1';
    at('allocation').textContent = metric(rules.buy[0].pct);
    return state;
  }

  function showDecision(message) {
    const [state, detail] = message.split(' · ');
    const label = state === 'WAIT' ? 'WAIT – CHỜ MUA' : state;
    at('decision').dataset.state = state.toLowerCase();
    at('decision').replaceChildren(element('strong', label), element('span', detail));
  }

  function hardFilters(flex, signal) {
    if (flex.strategyVersion !== 2) {
      return signal?.details.filter(item => item.enabled && item.hard) ??
        flex.dynamic.filter(row => row.enabled && row.hard).map(row => ({ name: CESDynamic.name(row) }));
    }
    return (signal?.filters ?? flex.hardFilters.filter(filter => filter.enabled)).map(filter => {
      const indicator = flex.dynamic.find(row => row.id === filter.indicatorId);
      const name = filter.type === 'ema' ? 'Đóng tuần dưới EMA200W' :
        filter.type === 'drawdown' ? 'Drawdown BTC ≥ ' + filter.limit + '%' :
        indicator ? CESDynamic.name(indicator) : 'Điều kiện bắt buộc';
      return { ...filter, name };
    });
  }

  function fearPartialScore(signal) {
    let totalWeight = 0;
    let knownWeight = 0;
    let points = 0;
    let missingFear = false;
    for (const detail of signal?.details ?? []) {
      if (!detail.enabled || detail.weight <= 0) continue;
      totalWeight += detail.weight;
      if (typeof detail.pass === 'boolean' && Number.isFinite(detail.a) && Number.isFinite(detail.points)) {
        knownWeight += detail.weight;
        points += detail.points;
      } else if (detail.type === 'Fear' && detail.pass == null) {
        missingFear = true;
      } else {
        return null;
      }
    }
    // The engine already computed each contribution on the full denominator.
    return missingFear && knownWeight > 0 ? { points, coverage: 100 * knownWeight / totalWeight } : null;
  }

  function paintScore(id, signal, allowPartial = false) {
    const node = at(id);
    const display = allowPartial ? signal?.fearDisplay : null;
    const visible = display ?? signal;
    const partial = allowPartial && !Number.isFinite(visible?.score) ? fearPartialScore(visible) : null;
    const value = partial?.points ?? visible?.score;
    const available = Number.isFinite(value);
    const card = node.parentElement;
    const note = card.querySelector('.overview-ces-partial');
    node.textContent = (available ? format(value) : 'N/A') + ' / 100';
    card.toggleAttribute('data-missing', !available);
    card.toggleAttribute('data-partial', Boolean(partial || display?.estimated));
    note.hidden = !partial && !display;
    note.firstElementChild.textContent = '* ' + (partial ? 'Thiếu Fear · CES tạm tính' :
      display?.estimated && available ? 'CES ước tính' : 'Fear & Greed');
    if (display) {
      const retrieval = Number.isFinite(display.retrievedAt) ? ' · Tải ' + utc(display.retrievedAt) : '';
      const issue = display.rejected ? ' · Dữ liệu sai hoặc mâu thuẫn' : display.error ? ' · Dữ liệu không khả dụng' : '';
      note.lastElementChild.textContent = (display.live ? 'Fear tuần hiện tại' : 'Fear hồi cứu') +
        ' · ' + display.count + '/' + display.expected + ' ngày' +
        ' (' + MISV190Data.date(display.from) + '–' + MISV190Data.date(display.until - dayMs) + ')' +
        (display.count < display.expected ? ' · Chưa đủ ngày' : '') + issue + retrieval;
    } else {
      note.lastElementChild.textContent = partial ?
        'Độ phủ ' + format(partial.coverage) + '% · Fear N/A · Đóng góp 0 điểm' : '';
    }
  }

  const stalePrice = (time, end) => Date.now() - end > 3 * dayMs || Date.now() - time > 8 * dayMs;

  function renderConfirmed(entry, flex) {
    const score = entry?.signal.score;
    at('gap').textContent = 'Còn thiếu điểm: ' +
      (Number.isFinite(score) ? format(Math.max(0, flex.threshold - score)) : '—');
    const signal = entry?.signal;
    const v2 = flex.strategyVersion === 2;
    const gate = (known, passes) => known ? (passes ? 'Đạt' : 'Chưa đạt') : 'Chờ dữ liệu';
    const dd = signal?.btcDD;
    const ema = signal?.ema200;
    const close = signal?.close;
    at('gate-dd').closest('li').hidden = v2;
    at('gate-ema').closest('li').hidden = v2;
    at('gate-dd').textContent = gate(Number.isFinite(dd), dd <= -flex.btcDrawdown) + ' · ≥ ' + flex.btcDrawdown + '%';
    at('gate-ema').textContent = flex.belowEMA200
      ? gate(Number.isFinite(ema) && Number.isFinite(close), close < ema) : 'Bộ lọc tắt';
    at('gate-score').textContent = gate(Number.isFinite(score), score >= flex.threshold) + ' · ≥ ' + flex.threshold;
    const filters = hardFilters(flex, entry?.signal);
    at('hard-gates').hidden = !filters.length;
    at('hard-gates').replaceChildren(element('strong', 'Hard Filter'), ...filters.map(item => {
      const status = typeof item.pass !== 'boolean' ? 'Chờ dữ liệu' : item.pass ? 'Đạt' : 'Chưa đạt';
      return element('div', item.name + ' · ' + status);
    }));
    renderWeekComparison(entry, null);
  }

  function renderSignal(time, signal, flex, end, adjusted) {
    const dd = Number.isFinite(signal.btcDD);
    const ema = Number.isFinite(signal.ema200) && signal.ema200 > 0 && Number.isFinite(signal.close);
    const score = Number.isFinite(signal.score);
    const stale = stalePrice(time, end);
    at('asof').textContent = 'As-of dữ liệu: ' + utc(end + dayMs) + ' · Nến tuần xác nhận: ' + utc(time);
    at('approval').textContent = 'Chiến lược: Chưa có hồ sơ kích hoạt được phê duyệt' +
      (adjusted ? ' · Cấu hình lưu khác khóa nghiên cứu Auto.' : '');
    at('cycle').textContent = stale || !ema ? 'Chờ dữ liệu mới' :
      signal.close < signal.ema200 ? 'Dưới EMA200W' : 'Từ EMA200W trở lên';
    at('dd').textContent = dd ? format(signal.btcDD) + '%' : '—';
    at('ema').textContent = ema ? format(100 * (signal.close / signal.ema200 - 1)) + '%' : '—';
    const v2 = flex.strategyVersion === 2;
    const additional = hardFilters(flex, signal);
    const conditions = [
      ...(!v2 ? [['Drawdown BTC', dd, signal.btcDD <= -flex.btcDrawdown]] : []),
      ...(!v2 && flex.belowEMA200 ? [['Giá dưới EMA200W', ema, signal.close < signal.ema200]] : []),
      ['Ngưỡng CES', score, signal.score >= flex.threshold],
      ...additional.map(item => [item.name, typeof item.pass === 'boolean', item.pass]),
    ];
    const passed = conditions.filter(([, known, passes]) => known && passes && !stale).length;
    at('count').textContent = stale ? '—' : passed + '/' + conditions.length;
    at('progress').max = conditions.length;
    if (stale) at('progress').removeAttribute('value');
    else at('progress').value = passed;
    at('condition-list').replaceChildren(...conditions.map(([label, known, passes]) => {
      const result = stale || !known ? 'Chờ dữ liệu' : passes ? 'Đạt' : 'Chưa đạt';
      const row = element('li');
      row.dataset.result = result;
      const icon = element('span', stale || !known ? '–' : passes ? '✓' : '×');
      icon.setAttribute('aria-hidden', 'true');
      row.append(icon, (label || 'Điều kiện bắt buộc') + ' · ' + result);
      return row;
    }));
    at('required').textContent = format(flex.threshold) + ' / 100';
    at('missing').textContent = !stale && score ? format(Math.max(0, flex.threshold - signal.score)) : '—';
    status(stale ? 'Dữ liệu nến đã cũ.' : score ? 'Đã cập nhật dữ liệu xác nhận.' : 'Thiếu dữ liệu chỉ báo.');
    const hardPass = v2 ? additional.every(item=>item.pass===true) : signal.btcDD <= -flex.btcDrawdown && signal.close < signal.ema200 &&
      signal.details.every(item => !item.enabled || !item.hard || item.pass);
    at('eligibility').textContent = stale || !score || !dd || !ema ? 'Chưa đủ dữ liệu mới'
      : signal.valid ? 'Điều kiện nghiên cứu đạt' : 'Điều kiện nghiên cứu chưa đạt';
    showDecision(stale ? 'RISK ALERT · Dữ liệu nến đã cũ.'
      : !score || !dd || !ema ? 'RISK ALERT · Thiếu dữ liệu xác nhận.'
      : signal.valid ? 'WATCH · Điều kiện nghiên cứu đạt, chờ cấu hình được phê duyệt.'
      : hardPass && zoneIndex >= 1 ? 'WATCH · Vùng giả thuyết, điểm CES chưa đạt.'
      : 'WAIT · Chưa đạt điều kiện giải ngân.');
  }

  async function loadPrice(coin, ticket) {
    try {
      const query = new URLSearchParams({ instId: coin + '-USDT' });
      const response = await fetch('https://www.okx.com/api/v5/market/ticker?' + query,
        { signal: AbortSignal.timeout(10000), cache: 'no-store' });
      if (!response.ok) return;
      const payload = await response.json();
      if (payload.code !== '0') return;
      const row = payload.data?.[0];
      const price = Number(row?.last);
      const time = Number(row?.ts);
      if (ticket === request && price > 0 && Number.isFinite(time) && time > 0 && time <= Date.now() &&
          Date.now() - time <= 15 * 60000) {
        marketQuote = {price,asOf:time};
        updateProvisional();
        at('price').textContent = format(price) + ' USDT';
        at('price-time').textContent = 'OKX · ' + utc(time);
      }
    } catch {}
  }

  async function refresh() {
    const coin = asset;
    if (!coin) return;
    const ticket = ++request;
    at('refresh').disabled = true;
    at('refresh-status').dataset.state = 'pending';
    at('refresh-status').textContent = 'Đang cập nhật dữ liệu thị trường…';
    currentSnapshot = liveBasis = weeklyMarket = marketQuote = null;
    updateProvisional();
    status('Đang kiểm tra dữ liệu.');
    at('candidate-note').textContent = 'Đang đọc ứng viên đã lưu…';
    at('research-link').hidden = true;
    const research = syncObservation(coin);
    await Promise.allSettled([research, loadPrice(coin, ticket), Promise.all([
      fetchCurrentWeek(coin,ticket), coin === 'BTC' ? null : fetchCurrentWeek('BTC',ticket)
    ]).then(([sample,btcSample]) => {
      if (ticket !== request) return;
      weeklyMarket = { asset: sample, btc: btcSample };
      updateProvisional();
    }), (async () => {
      try {
        const volumes = new Map();
        const bars = await fullDaily(coin, volumes);
        if (ticket !== request) return;
        dailyBars = bars;
        volumeByTime = volumes;
        updateChart();
        zoneFor(bars);
        const observedFear = new Map(), observedRows = [], fearDisplay = {};
        const fearPromise = fearDaily(observedFear, true, observedRows, fearDisplay).catch(error => {
          fearDisplay.error = error.message;
          return new Map();
        }).then(values => {
          if (ticket === request) {
            observations = observedFear;
            updateChart();
          }
          return values;
        });
        const [btc, fearObservations] = await Promise.all([
          coin === 'BTC' ? bars : fullDaily('BTC'), fearPromise
        ]);
        if (ticket !== request) return;
        const withVolumes = volumeBars(bars,volumes);
        const snapshot = await researchSnapshot(coin,withVolumes,coin === 'BTC' ? withVolumes : btc,
          fearObservations,Infinity,Date.now(),{observedRows});
        if (ticket !== request) return;
        snapshot.fearDisplay = fearDisplay;
        currentSnapshot = latestMarketSnapshot = snapshot;
        await research;
        if (ticket !== request) return;
        at('refresh-status').dataset.state = 'success';
        at('refresh-status').textContent = 'Đã tải dữ liệu thị trường lúc ' + new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC.';
        await recalculate(snapshot);
      } catch (error) {
        if (ticket === request) {
          at('refresh-status').dataset.state = 'error';
          at('refresh-status').textContent = 'Không cập nhật được dữ liệu thị trường: ' + error.message;
          status('Không thể xác nhận CES: ' + error.message);
          showDecision('RISK ALERT · Chờ dữ liệu hoặc cấu hình hợp lệ.');
        }
      }
    })()]);
    if (ticket === request) at('refresh').disabled = false;
  }

  function evaluateConfirmed(snapshot, flex) {
    if (!snapshot?.a || !snapshot.b || !(snapshot.fear instanceof Map)) return null;
    const { a, b, end, observedRows } = snapshot;
    const fear = new Map(snapshot.fear);
    // IndexedDB preserves Map entries, but drops properties added to the Map.
    fear.observedRows = observedRows ?? snapshot.fear.observedRows ?? [];
    const cutoff = MISV190Data.weekStart(Math.min(end + dayMs, Date.now()));
    const fearDisplay = fearDisplayFor(snapshot, cutoff);
    const signals = CESDynamic.signals(a, b, fear, { flex, threshold: flex.threshold, fearDisplay }).signals;
    const entry = [...signals].filter(([time]) => time <= end + dayMs && time <= Date.now()).at(-1);
    return entry ? { time: entry[0], signal: entry[1], end } : null;
  }

  async function recalculate(snapshot) {
    const ticket = ++signalRequest;
    liveBasis = marketEntry = null;
    const candidate = renderCandidates();
    const state = renderConfiguration(candidate);
    updateProvisional();
    if (candidate?.v200) {
      try {
        // The archived candidate provides its rules, while the cutoff follows the last closed market week.
        const basis = snapshot ?? latestMarketSnapshot ?? await MISV200Journal.snapshot(candidate.snapshotId);
        if (ticket !== signalRequest) return;
        const entry = basis ? evaluateConfirmed(basis,candidate.flex) : null;
        confirmedEntry = entry?.time === MISV190Data.weekStart(Date.now()) ? entry : null;
      } catch {
        if (ticket !== signalRequest) return;
        confirmedEntry = null;
      }
      renderConfirmed(confirmedEntry,observedFlex);
      if (!snapshot) {
        if (confirmedEntry && latestMarketSnapshot) {
          renderSignal(confirmedEntry.time,confirmedEntry.signal,candidate.flex,latestMarketSnapshot.end,false);
        } else {
          showDecision('RISK ALERT · Chưa có dữ liệu kỳ xác nhận mới nhất.');
        }
      }
    } else if (candidate && !confirmedEntry) {
      try {
        const saved = await pinnedResearchSnapshot(asset);
        if (ticket !== signalRequest) return;
        if (saved?.snapshotId === candidate.snapshotId) {
          confirmedEntry = evaluateConfirmed(saved,candidate.flex);
          renderConfirmed(confirmedEntry,observedFlex);
        }
      } catch {
        // The confirmed period stays pending when the saved data cannot be read.
      }
    }
    if (!snapshot || ticket !== signalRequest) return;
    try {
      const historical = Boolean(candidate && (candidate.historical ?? !candidate.flex?.indicatorSchema));
      const saved = historical ? MISStrategy.active(asset).flex : state.flex;
      const flex = CESAuto.lock(saved);
      const adjusted = saved.btcDrawdown !== flex.btcDrawdown || saved.belowEMA200 !== flex.belowEMA200;
      const entry = evaluateConfirmed(snapshot, flex);
      const strategyId = await researchHash(flex);
      if (ticket !== signalRequest || currentSnapshot !== snapshot) return;
      if (!candidate) {
        confirmedEntry = entry;
        renderConfirmed(confirmedEntry, flex);
      }
      zoneFor(snapshot.a);
      if (!entry) throw Error('Chưa có tuần xác nhận');
      const liveFlex = candidate && candidate.flex.strategyVersion !== 2 ? candidate.flex : flex;
      liveBasis = { snapshot, flex, liveFlex, historical, adjusted, rules: MISStrategy.rulesFor(
        candidate?.mode ?? observationMode ?? 'A', state.rules[candidate?.mode ?? observationMode ?? 'A']).rules };
      marketEntry = entry;
      renderSignal(entry.time, entry.signal, flex, snapshot.end, adjusted);
      updateProvisional();
      at('identity').textContent = 'Cấu hình ' + strategyId.slice(0, 12) + ' · Snapshot ' + snapshot.snapshotId.slice(0, 12);
      at('identity').title = strategyId + ' / ' + snapshot.snapshotId;
    } catch (error) {
      if (ticket !== signalRequest || currentSnapshot !== snapshot) return;
      status('Không thể xác nhận CES: ' + error.message);
      showDecision('RISK ALERT · Chờ dữ liệu hoặc cấu hình hợp lệ.');
    }
  }

  function reset() {
    ++signalRequest;
    observedFlex=observedId=observedLive=observerSelection=null;
    at('hypothesis').checked=false;
    at('hypothesis-control').hidden=true;
    at('hypothesis-result').textContent='';
    at('readiness').textContent='N/A';
    for (const field of ['config-summary', 'next', 'allocation']) at(field).textContent = '—';
    at('rows').replaceChildren();
    at('archived').hidden = true;
    at('rules').hidden = true;
    at('condition-list').replaceChildren();
    at('hard-gates').hidden = true;
    at('kpis').hidden = true;
    at('progress').removeAttribute('value');
    for (const field of ['count', 'required', 'missing']) at(field).textContent = '—';
    currentSnapshot = null;
    liveBasis = confirmedEntry = marketEntry = weeklyMarket = marketQuote = null;
    clearTimeout(liveExpiry);
    paintScore('live-ces');
    at('live-coverage').textContent = 'Chờ dữ liệu có thời điểm xác minh.';
    at('week-comparison').replaceChildren();
    at('identity').textContent = 'Cấu hình và snapshot: chờ dữ liệu';
    at('identity').removeAttribute('title');
    zoneIndex = null;
    zoneBand = null;
    at('approval').textContent = 'Chiến lược: Chưa có hồ sơ kích hoạt được phê duyệt';
    at('ema-label').textContent = 'Khoảng cách ' + asset + ' / EMA200W';
    for (const field of ['dd', 'ema']) at(field).textContent = '—';
    for (const field of ['gate-dd', 'gate-ema', 'gate-score']) at(field).textContent = 'Chờ dữ liệu';
    at('cycle').textContent = 'Chờ dữ liệu';
    at('price').textContent = 'Chưa có dữ liệu';
    at('price-time').textContent = '—';
    paintScore('score');
    at('gap').textContent = 'Còn thiếu điểm: —';
    at('asof').textContent = 'As-of: — · Nến xác nhận: —';
    at('zone').textContent = 'Chưa có drawdown của tài sản.';
    document.querySelectorAll('.overview-zones li').forEach(item => item.removeAttribute('aria-current'));
    at('eligibility').textContent = 'Chờ dữ liệu';
    showDecision('WAIT · Chờ dữ liệu đã xác nhận.');
    dailyBars = [];
    volumeByTime = new Map();
    observations = new Map();
    updateChart();
  }

  function select(coin) {
    if (asset === coin) {
      draw();
      syncObservation(coin, { recalculateMarket: true });
      return;
    }
    asset = coin;
    observationMode = undefined;
    observationReports = {};
    latestMarketSnapshot = null;
    reportReadFailed = false;
    reset();
    refresh();
  }

  at('run-source').addEventListener('change', () => {
    const report = observationReports.rankedRuns?.find(run=>run.v200===at('run-source').value);
    if (report) selectJournalRun(report.provenance.runId);
  });
  at('run').addEventListener('change', () => selectJournalRun(at('run').value));
  at('goal').addEventListener('change', () => {
    const report = visibleJournalReport();
    if (report?.v200 === 'auto') MISStrategy.setViewGoal(report,at('goal').value);
  });
  at('mode').addEventListener('change', () => {
    observationMode = at('mode').value;
    recalculate(currentSnapshot);
    at('mode').focus();
  });
  window.addEventListener('mis-strategy-change', event => {
    if (event.detail.asset === asset) syncObservation(asset, { recalculateMarket: true });
  });
  const chartInspector = MISOverviewInteraction.create({
    canvases: { price: at('chart'), mfi: at('mfi-chart'), rsi: at('rsi-chart') },
    output: at('chart-point'),
    redraw: draw,
  });
  const live = MISOverviewLive.create(onLive);
  const resize = new ResizeObserver(draw);
  for (const id of ['chart', 'mfi-chart', 'rsi-chart']) resize.observe(at(id));
  at('chart-frame').addEventListener('change', () => {
    updateChart();
    syncLive();
    updateProvisional();
  });
  window.addEventListener('mis-indicator-settings', updateChart);
  at('refresh').addEventListener('click', () => {
    refresh();
    live.refresh();
  });
  document.addEventListener('visibilitychange', syncLive);
  window.addEventListener('online', syncLive);
  window.addEventListener('offline', syncLive);
  window.addEventListener('mis-ranking-view', event => {
    if (event.detail?.asset !== asset) return;
    recalculate(currentSnapshot);
  });
  window.addEventListener('pagehide', () => { live.stop(); clearTimeout(liveExpiry); clearInterval(fearTimer); fearTimer = null; });
  window.addEventListener('pageshow', syncLive);
  return { select, setActive };
})();
