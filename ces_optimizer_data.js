const BTC_HISTORY_URL='./btc_bitstamp_preokx.json';
let dataState=null;
async function bitstampBTC(){const r=await fetch(BTC_HISTORY_URL,{cache:'no-cache'});if(!r.ok)throw Error('Không tải được lịch sử BTC 2015: HTTP '+r.status);const j=await r.json();if(!Array.isArray(j.bars))throw Error('Lịch sử BTC bổ sung không hợp lệ');return j.bars.map(x=>({t:x[0],o:x[1],h:x[2],l:x[3],c:x[4],source:'Bitstamp BTC/USD'}));}
async function okxDaily(coin, force = false, volumeByTime = null) {
  const key = 'mis-ces-daily-' + coin;
  // Base volume is display-only. The legacy OHLC cache and research snapshots keep their row shape.
  const volumeKey = 'mis-overview-okx-base-volume-v1-' + coin;
  let old = [];
  try { old = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
  if (volumeByTime) {
    try {
      for (const [time, volume] of JSON.parse(localStorage.getItem(volumeKey) || '[]')) {
        if (Number.isFinite(time) && (volume === null || (Number.isFinite(volume) && volume >= 0))) {
          volumeByTime.set(time, volume);
        }
      }
    } catch {}
  }
  const map = new Map(old.map(bar => [bar.t, bar]));
  const missingVolumes = new Set(volumeByTime ? old.filter(bar => !volumeByTime.has(bar.t)).map(bar => bar.t) : []);
  const latest = old.length ? Math.max(...old.map(bar => bar.t)) : 0;
  let after = null;
  let loadPrices = true;
  for (let page = 0; page < 110; page++) {
    status(`Cập nhật ${coin} từ OKX: trang ${page + 1}...`);
    const query = new URLSearchParams({ instId: coin + '-USDT', bar: '1Dutc', limit: '100' });
    if (after !== null) query.set('after', after);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let data;
    try {
      const response = await fetch('https://www.okx.com/api/v5/market/history-candles?' + query,
        { signal: controller.signal, cache: 'no-store' });
      if (!response.ok) throw Error('OKX HTTP ' + response.status);
      const payload = await response.json();
      if (payload.code !== '0' || !Array.isArray(payload.data)) {
        throw Error('OKX: ' + (payload.msg || 'phản hồi sai'));
      }
      data = payload.data;
    } catch (error) {
      // Once the normal OHLC refresh is complete, a sidecar outage must not block CES.
      if (loadPrices) throw error;
      break;
    } finally {
      clearTimeout(timer);
    }
    for (const row of data) {
      const bar = { t: +row[0], o: +row[1], h: +row[2], l: +row[3], c: +row[4], source: 'OKX ' + coin + '/USDT' };
      if (String(row[8]) !== '1' || ![bar.t, bar.o, bar.h, bar.l, bar.c].every(Number.isFinite) ||
          bar.o <= 0 || bar.l <= 0 || bar.h < Math.max(bar.o, bar.c, bar.l) ||
          bar.l > Math.min(bar.o, bar.c)) continue;
      // Backfill pages exist for volume coverage only. Preserve the OHLC cache past the legacy stop point.
      if (loadPrices) map.set(bar.t, bar);
      if (volumeByTime) {
        const raw = row[5];
        const volume = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
        volumeByTime.set(bar.t, Number.isFinite(volume) && volume >= 0 ? volume : null);
        missingVolumes.delete(bar.t);
      }
    }
    if (data.length < 100) {
      for (const time of missingVolumes) volumeByTime.set(time, null);
      break;
    }
    const oldest = Math.min(...data.map(row => +row[0]));
    if (!Number.isFinite(oldest) || oldest === after) break;
    after = oldest;
    if (old.length && oldest <= latest - 86400000 * 2) {
      loadPrices = false;
      if (!missingVolumes.size) break;
    }
  }
  const bars = [...map.values()].sort((a, b) => a.t - b.t);
  try { localStorage.setItem(key, JSON.stringify(bars)); } catch {}
  if (volumeByTime) {
    try { localStorage.setItem(volumeKey, JSON.stringify([...volumeByTime])); } catch {}
  }
  return bars;
}
async function fullDaily(coin, volumeByTime = null) {
  const okx = await okxDaily(coin, false, volumeByTime);
  if (coin !== 'BTC') return okx;
  const legacy = await bitstampBTC();
  const earliest = okx[0]?.t ?? Infinity;
  return [...legacy.filter(row => row.t < earliest), ...okx];
}
async function fetchFearHistory(announce) {
  if (announce) status('Đang tải Fear & Greed lịch sử...');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch('https://api.alternative.me/fng/?limit=0&format=json', { signal: controller.signal });
    if (!response.ok) throw Error('Fear Index HTTP ' + response.status);
    const payload = await response.json();
    if (!Array.isArray(payload.data)) throw Error('Fear Index: phản hồi không hợp lệ');
    return { rows: payload.data, retrievedAt: Date.now() };
  } catch (error) {
    throw Error('Không tải được Fear & Greed: ' + (error.name === 'AbortError' ? 'quá 20 giây' : error.message));
  } finally {
    clearTimeout(timer);
  }
}
const fearProviderInteger = raw => typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw.trim()))
  ? Number(raw) : NaN;

async function fearDaily(observedByDate = null, announce = true, capture = null, display = null) {
  const { rows, retrievedAt: observedAt } = await fetchFearHistory(announce);
  try {
    if (observedByDate || capture) {
      // Alternative.me provides strings. A blank or null score must never appear as an observed zero.
      for (const row of rows) {
        const timestamp = fearProviderInteger(row?.timestamp);
        const value = fearProviderInteger(row?.value);
        if (Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp <= 8640000000000 &&
            Number.isInteger(value) && value >= 0 && value <= 100) {
          observedByDate?.set(MISCES.iso(timestamp * 1000), value);
          const day = Math.floor(timestamp * 1000 / 86400000) * 86400000;
          if (day <= observedAt && timestamp * 1000 <= observedAt) capture?.push({ day, value, observedAt });
        }
      }
    }
    if (display) {
      display.retrievedAt = observedAt;
      try {
        const {daily,issues} = parseResearchFear(rows, observedAt, true);
        display.daily = daily;
        for (const [date] of issues) daily.set(date, null);
      } catch (error) {
        display.error = error.message;
      }
    }
    // Preserve the established CES input contract.
    return new Map(rows.map(row => [MISCES.iso(Number(row.timestamp) * 1000), Number(row.value)])
      .filter(row => Number.isFinite(row[1])));
  } catch (error) {
    throw Error('Không tải được Fear & Greed: ' + error.message);
  }
}

function parseResearchFear(rows, retrievedAt, unique = false) {
  const daily = new Map();
  const issues = new Map();
  for (const row of rows) {
    const timestamp = fearProviderInteger(row?.timestamp);
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > 8640000000000) {
      throw Error('Alternative.me trả ngày Fear & Greed không hợp lệ.');
    }
    if (timestamp * 1000 > retrievedAt) continue;
    const date = MISCES.iso(timestamp * 1000);
    const value = fearProviderInteger(row?.value);
    if (issues.has(date)) continue;
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      issues.set(date, 'invalid');
    } else if (daily.has(date)) {
      if (unique && daily.get(date) === value) continue;
      issues.set(date, daily.get(date) === value ? 'duplicate' : 'conflict');
    } else {
      daily.set(date, value);
      continue;
    }
    daily.delete(date);
  }
  return { daily, issues: [...issues].sort(([a],[b])=>a.localeCompare(b)) };
}

async function fetchResearchRetroFear() {
  let retrievedAt = null;
  const source = { policy:MISV190Data.researchFearUnifiedPolicy, provider:'Alternative.me' };
  try {
    const history = await fetchFearHistory(true);
    retrievedAt = history.retrievedAt;
    const {daily,issues} = parseResearchFear(history.rows,retrievedAt,true);
    return { fear:daily, evidence:{fearRetro:{...source,retrievedAt,issues}} };
  } catch (error) {
    return { fear:new Map(), evidence:{fearRetro:{...source,retrievedAt,issues:[],error:error.message}} };
  }
}

function validate(bars, name) {
  if (bars.length) MISCES.validateDailyDates(bars, name);
  const fullWeeks = MISCES.aggregate(bars, 'week').filter(bar => bar.n === 7).length;
  if (fullWeeks < 200) {
    throw Error(name + ' chỉ có ' + fullWeeks + ' tuần đầy đủ; cần 200 tuần để khởi tạo EMA200 tuần.');
  }
}

// Bound evaluation by common closed dates while preserving the earlier BTC peak history.
function alignSignalData(coin, assetBars, btcBars) {
  const start = Math.max(assetBars[0]?.t ?? Infinity, btcBars[0]?.t ?? Infinity);
  const end = Math.min(assetBars.at(-1)?.t ?? -Infinity, btcBars.at(-1)?.t ?? -Infinity);
  const inRange = bar => bar.t >= start && bar.t <= end;
  const a = assetBars.filter(inRange);
  const b = btcBars.filter(bar => bar.t <= end);
  validate(a, coin);
  validate(b, 'BTC');
  return { start, end, a, b };
}

function canonicalResearchValue(value) {
  if (Array.isArray(value)) return value.map(canonicalResearchValue);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalResearchValue(value[key])]));
}

async function researchHash(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(canonicalResearchValue(value)));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function researchSnapshot(coin, assetBars, btcBars, fear, requestedEnd = Infinity, now = Date.now(), evidence = null) {
  const day = 86400000;
  const cutoff = Math.min(requestedEnd, Math.floor(now / day) * day - day);
  const closed = bars => bars.filter(row => row.t <= cutoff);
  const aligned = alignSignalData(coin, closed(assetBars), closed(btcBars));
  const sentiment = new Map([...fear].filter(([date]) => date <= MISCES.iso(aligned.end)).sort(([a], [b]) => a.localeCompare(b)));
  const retro = evidence?.fearRetro;
  const schema = retro ? 3 : evidence ? 2 : 1;
  const dayLimit = MISCES.iso(aligned.end);
  const data = retro ? { fearRetro:{...retro,issues:retro.issues.filter(([date])=>date<=dayLimit)} }
    : evidence ? { observedRows: evidence.observedRows.filter(row => row.observedAt <= now)
    .sort((a,b) => a.day-b.day || a.observedAt-b.observedAt || a.value-b.value) } : {};
  const hasCoverage = retro && retro.policy !== MISV190Data.researchFearPolicy;
  if (hasCoverage) {
    // Keep rejected records distinct from genuinely absent days, including in IndexedDB.
    for (const [date] of data.fearRetro.issues) sentiment.set(date, null);
    data.fearRetro.coverage = [...sentiment].sort(([a],[b]) => a.localeCompare(b))
      .reduce((result,[date,value]) => {
        const start = MISCES.iso(MISV190Data.weekStart(Date.parse(date)));
        const entry = result[start] ??= { valid: [], rejected: [] };
        entry[Number.isInteger(value) ? 'valid' : 'rejected'].push(date);
        return result;
      }, {});
  }
  if (data.observedRows) sentiment.observedRows = data.observedRows;
  const snapshotId = await researchHash({ schema, coin, cutoff: aligned.end,
    asset: aligned.a, btc: aligned.b, fear: hasCoverage ? [...sentiment].sort(([a],[b])=>a.localeCompare(b)) : [...sentiment], ...data });
  return { ...aligned, fear: sentiment, snapshotId, ...(evidence ? { schema, ...data } : {}) };
}

async function buildResearchInput(coin, requestedEnd = Infinity, { retrospective = false } = {}) {
  const volume = new Map(), observedRows = [];
  const sentiment = retrospective ? fetchResearchRetroFear() :
    fearDaily(null, true, observedRows).catch(() => new Map()).then(fear=>({fear,evidence:{observedRows}}));
  const [prices, {fear,evidence}, reference] = await Promise.all([
    fullDaily(coin, volume), sentiment,
    coin === 'BTC' ? null : fullDaily('BTC')
  ]);
  const bars = volumeBars(prices, volume);
  return researchSnapshot(coin, bars, reference ?? bars, fear, requestedEnd, Date.now(), evidence);
}

function researchFearProvenance(snapshot, from, to) {
  const source = snapshot.fearRetro;
  if (!source) return null;
  const dayMs = 86400000;
  const firstCutoff = MISV190Data.weekStart(Math.max(snapshot.start,from) + 6 * dayMs);
  const lastCutoff = MISV190Data.weekStart(Math.min(snapshot.end,to));
  const start = firstCutoff - 7 * dayMs;
  const expected = firstCutoff <= lastCutoff ? (lastCutoff - start) / dayMs : 0;
  let available = 0;
  for (let i=0;i<expected;i++) {
    if (Number.isInteger(snapshot.fear.get(MISCES.iso(start + i * dayMs)))) available++;
  }
  const partialWeeks = [];
  if (source.coverage) {
    for (let cutoff = firstCutoff; cutoff <= lastCutoff; cutoff += 7 * dayMs) {
      const week = source.coverage[MISCES.iso(cutoff - 7 * dayMs)];
      const unified = source.policy === MISV190Data.researchFearUnifiedPolicy;
      if (!week || week.rejected.length || !week.valid.length || week.valid.length === 7 ||
          (!unified && week.valid.length !== 6)) continue;
      const missingDates = Array.from({length:7}, (_,i)=>MISCES.iso(cutoff - (7-i)*dayMs))
        .filter(date=>!week.valid.includes(date));
      partialWeeks.push({ cutoff: MISCES.iso(cutoff), validDates: week.valid,
        ...(unified ? { missingDates } : { missingDate: missingDates[0] }) });
    }
  }
  return { policy:source.policy, provider:source.provider, retrievedAt:source.retrievedAt,
    ...(source.coverage ? {partialWeeks, partialWeekCount:partialWeeks.length} : {}),
    dailyCoverage:{ from:expected ? MISCES.iso(start) : null, to:expected ? MISCES.iso(lastCutoff-dayMs) : null, available, expected },
    limitation:'Chuỗi ngày hồi cứu của nhà cung cấp có thể được hiệu chỉnh sau ngày đánh giá.' };
}

function volumeBars(bars, volume) {
  return bars.map(bar => {
    const value = volume.get(bar.t);
    return { ...bar, v: bar.source?.startsWith('OKX ') && Number.isFinite(value) ? value : null,
      volumeSource: bar.source?.startsWith('OKX ') ? bar.source : null };
  });
}

// Keep V1.9.0 records in a disjoint key space. V1.8.2 only reads
// unprefixed records and can keep writing them during a rollback.
function researchStorageKey(key) {
  return 'v190:' + key;
}

function standaloneResearchDraft() {
  return JSON.parse(localStorage.getItem(researchStorageKey('standalone-draft')) ?? '{}');
}

function saveStandaloneResearchDraft(draft) {
  localStorage.setItem(researchStorageKey('standalone-draft'), JSON.stringify(draft));
}

function storageRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withResearchStore(database, name, mode, operation) {
  const request = indexedDB.open(database, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(name);
  const db = await storageRequest(request);
  try {
    const transaction = db.transaction(name, mode);
    const completion = new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort =
        () => reject(transaction.error ?? Error('Không thể lưu dữ liệu Research.'));
    });
    const result = (async () => {
      try {
        return await operation(transaction.objectStore(name));
      } catch (error) {
        try { transaction.abort(); } catch {}
        throw error;
      }
    })();
    const [value] = await Promise.all([result, completion]);
    return value;
  } finally {
    db.close();
  }
}

function withResearchReports(mode, operation) {
  return withResearchStore('mis-reports-local-v1', 'reports', mode, operation);
}

async function readResearchRecord(store, key) {
  const current = await storageRequest(store.get(researchStorageKey(key)));
  return current === undefined ? storageRequest(store.get(key)) : current;
}

async function readResearchPointer(store, key, fallback) {
  const current = await storageRequest(store.get(researchStorageKey(key)));
  const pointer = current === undefined ? await storageRequest(store.get(key)) : current;
  if (pointer === undefined) return fallback ? readResearchRecord(store, fallback) : undefined;
  if (typeof pointer !== 'string' || !/^(v190:)?auto-run:.+/.test(pointer)) {
    throw Error('Con trỏ báo cáo Research không hợp lệ.');
  }
  const report = await storageRequest(store.get(pointer));
  if (report === undefined) throw Error('Không tìm thấy báo cáo Research đã lưu.');
  return report;
}

// Frozen snapshots remain readable. New pinned inputs cannot replace an older snapshot.
function pinnedResearchSnapshot(coin, value) {
  return withResearchStore('mis-research-snapshots-v1', 'snapshots',
    value === undefined ? 'readonly' : 'readwrite', store => value === undefined
      ? readResearchRecord(store, coin)
      : storageRequest(store.put(value, researchStorageKey(coin))));
}

async function restorePinnedResearch(coin, requestedEnd) {
  const saved = await pinnedResearchSnapshot(coin);
  if (!saved || saved.end !== requestedEnd) throw Error('Snapshot đã ghim không khớp tài sản và ngày kết thúc');
  if (saved.schema === 3 && !MISV190Data.isResearchFearPolicy(saved.fearRetro?.policy)) {
    throw Error('Chính sách Fear & Greed trong snapshot đã ghim không hợp lệ.');
  }
  const evidence = saved.schema === 2 ? {observedRows:saved.observedRows}
    : saved.schema === 3 ? {fearRetro:saved.fearRetro} : null;
  const restored = await researchSnapshot(coin, saved.a, saved.b, saved.fear, saved.end, Date.now(), evidence);
  if (restored.snapshotId !== saved.snapshotId) throw Error('Hash snapshot đã ghim không hợp lệ');
  return restored;
}
