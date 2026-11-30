(function (root) {
  'use strict';

  const SOCKET_URL = 'wss://ws.okx.com/ws/v5/business';
  const REST_URL = 'https://www.okx.com/api/v5/market/candles';
  const FRAMES = { D: '1Dutc', W: '1Wutc', M: '1Mutc' };
  const ASSETS = new Set(['BTC', 'ETH', 'BNB', 'SOL', 'LINK', 'AVAX', 'SUI', 'OKB']);
  const REST_INTERVAL = 15000;
  const REST_MIN_GAP = 2000;
  const STALE_AFTER = 35000;

  function create(onUpdate, dependencies = {}) {
    const data = dependencies.data || root.MISOverviewLiveData;
    const WebSocket = dependencies.WebSocket || root.WebSocket;
    const fetch = dependencies.fetch || root.fetch.bind(root);
    const now = dependencies.now || Date.now;
    const after = dependencies.setTimeout || root.setTimeout.bind(root);
    const cancel = dependencies.clearTimeout || root.clearTimeout.bind(root);
    let active;
    let lastRestRequest = -Infinity;
    let lastSocketRequest = -Infinity;

    function publish(session, state, transport = session.transport) {
      if (session !== active) return;
      session.transport = transport;
      onUpdate({ state, asset: session.asset, frame: session.frame, bar: session.bar,
        updatedAt: session.updatedAt, transport });
    }

    function scheduleExpiry(session) {
      cancel(session.expiry);
      if (!session.bar) return;
      const staleAt = session.updatedAt + STALE_AFTER;
      const boundary = session.bar.end;
      const deadline = session.stale ? boundary : Math.min(boundary, staleAt);
      session.expiry = after(() => {
        if (session !== active) return;
        if (now() >= boundary) {
          session.closedThrough = Math.max(session.closedThrough, session.bar.t);
          session.bar = null;
          publish(session, 'closed');
        } else if (!session.stale && now() >= staleAt) {
          session.stale = true;
          if (session.wsHealthy) failSocket(session);
          else publish(session, 'stale');
          scheduleExpiry(session);
        } else {
          scheduleExpiry(session);
        }
      }, Math.max(0, Math.min(2147483647, deadline - now())));
    }

    function processRows(session, rows, transport) {
      const time = now();
      const current = rows.map(row => data.parse(row, session.frame)).filter(Boolean);
      // A confirmed period always wins over a delayed provisional update for that period.
      for (const bar of current) {
        if (bar.confirmed && bar.end <= time) {
          session.closedThrough = Math.max(session.closedThrough, bar.t);
        }
      }
      const previous = session.bar;
      if (previous && (previous.end <= time || previous.t <= session.closedThrough)) {
        session.bar = null;
        cancel(session.expiry);
      }
      let accepted = false;
      for (const bar of current) {
        if (bar.confirmed || bar.t <= session.closedThrough || bar.t > time || bar.end <= time) continue;
        if (session.volumeTime === bar.t && Number.isFinite(bar.v) && bar.v < session.highVolume) continue;
        const next = data.accept(session.bar, bar, time);
        // Unchanged snapshots still prove freshness. A rejected price/volume update does not.
        const identical = next && ['t', 'o', 'h', 'l', 'c', 'v'].every(key => next[key] === bar[key]);
        if (!identical) continue;
        session.bar = next;
        if (session.volumeTime !== bar.t || Number.isFinite(bar.v)) {
          session.volumeTime = bar.t;
          session.highVolume = bar.v ?? -Infinity;
        }
        accepted = true;
      }
      if (!accepted) {
        if (previous && !session.bar) publish(session, 'closed', transport);
        return false;
      }
      session.updatedAt = time;
      session.stale = false;
      publish(session, transport === 'ws' ? 'live' : 'fallback', transport);
      scheduleExpiry(session);
      return true;
    }

    function stopRest(session) {
      cancel(session.restTimer);
      session.restTimer = null;
      session.request?.abort();
      session.request = null;
    }

    function scheduleRest(session, delay) {
      if (session !== active || session.restTimer != null || session.request) return;
      session.restTimer = after(() => {
        session.restTimer = null;
        requestRest(session);
      }, Math.max(delay, lastRestRequest + REST_MIN_GAP - now(), session.nextRest - now()));
    }

    async function requestRest(session, manual = false) {
      if (session !== active || session.request || (session.wsHealthy && !manual)) return;
      if (now() < Math.max(lastRestRequest + REST_MIN_GAP, session.nextRest)) {
        if (!manual) scheduleRest(session, 0);
        return;
      }
      const controller = new AbortController();
      const timeout = after(() => controller.abort(), 8000);
      session.request = controller;
      lastRestRequest = now();
      const query = new URLSearchParams({ instId: session.subscription.instId, bar: FRAMES[session.frame], limit: '3' });
      try {
        const response = await fetch(REST_URL + '?' + query, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw Error('OKX HTTP ' + response.status);
        const payload = await response.json();
        if (payload.code !== '0' || !Array.isArray(payload.data)) throw Error('OKX candle payload');
        if (session !== active || session.request !== controller) return;
        session.restDelay = REST_INTERVAL;
        // An in-flight REST reply must not replace a newer WebSocket update.
        if (!session.wsHealthy) processRows(session, payload.data, 'rest');
      } catch {
        if (session !== active || session.request !== controller) return;
        session.restDelay = Math.min(120000, session.restDelay * 2);
        if (!session.wsHealthy) publish(session, 'stale', 'rest');
      } finally {
        cancel(timeout);
        if (session === active && session.request === controller) {
          session.request = null;
          session.nextRest = now() + session.restDelay;
          if (!session.wsHealthy) scheduleRest(session, session.restDelay);
        }
      }
    }

    function closeSocket(session) {
      cancel(session.watchdog);
      const socket = session.socket;
      session.socket = null;
      if (!socket) return;
      try {
        if (socket.readyState === 1) {
          socket.send(JSON.stringify({ op: 'unsubscribe', args: [session.subscription] }));
        }
      } catch {}
      try { socket.close(); } catch {}
    }

    function failSocket(session) {
      if (session !== active || !session.socket) return;
      closeSocket(session);
      session.wsHealthy = false;
      publish(session, 'stale', 'rest');
      scheduleRest(session, 0);
      const delay = session.retryDelay;
      session.retryDelay = Math.min(60000, delay * 2);
      session.retry = after(() => connect(session), delay);
    }

    function connect(session) {
      if (session !== active) return;
      const gap = lastSocketRequest + 500 - now();
      if (gap > 0) {
        session.retry = after(() => connect(session), gap);
        return;
      }
      let socket;
      try {
        lastSocketRequest = now();
        socket = new WebSocket(SOCKET_URL);
      } catch {
        publish(session, 'stale', 'rest');
        scheduleRest(session, 0);
        if (WebSocket) {
          const delay = session.retryDelay;
          session.retryDelay = Math.min(60000, delay * 2);
          session.retry = after(() => connect(session), delay);
        }
        return;
      }
      session.socket = socket;
      const current = () => session === active && session.socket === socket;
      const watch = (delay, action) => {
        cancel(session.watchdog);
        session.watchdog = after(() => { if (current()) action(); }, delay);
      };
      const disconnect = () => { if (current()) failSocket(session); };
      const heartbeat = () => watch(20000, () => {
        try {
          socket.send('ping');
          watch(5000, disconnect);
        } catch { disconnect(); }
      });
      watch(8000, disconnect);
      socket.addEventListener('open', () => {
        if (!current()) return;
        try {
          socket.send(JSON.stringify({ op: 'subscribe', args: [session.subscription] }));
          watch(8000, disconnect);
        } catch { disconnect(); }
      });
      socket.addEventListener('error', disconnect);
      socket.addEventListener('close', disconnect);
      socket.addEventListener('message', event => {
        if (!current()) return;
        if (event.data === 'pong') {
          heartbeat();
          return;
        }
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.event === 'error') {
          disconnect();
          return;
        }
        if (message.arg?.channel !== session.subscription.channel ||
            message.arg?.instId !== session.subscription.instId || !Array.isArray(message.data)) return;
        const accepted = processRows(session, message.data, 'ws');
        if (!accepted && !session.wsHealthy) return;
        heartbeat();
        if (!accepted) return;
        session.wsHealthy = true;
        session.retryDelay = 2000;
        stopRest(session);
      });
    }

    function stop() {
      if (!active) return;
      const session = active;
      active = null;
      cancel(session.expiry);
      cancel(session.retry);
      closeSocket(session);
      stopRest(session);
      onUpdate({ state: 'inactive', asset: session.asset, frame: session.frame, bar: null,
        updatedAt: null, transport: null });
    }

    function start(asset, frame) {
      if (!ASSETS.has(asset) || !Object.hasOwn(FRAMES, frame)) return;
      if (active?.asset === asset && active.frame === frame) return;
      stop();
      active = { asset, frame, bar: null, updatedAt: null, transport: null, wsHealthy: false,
        closedThrough: -Infinity, volumeTime: null, highVolume: -Infinity,
        retryDelay: 2000, restDelay: REST_INTERVAL, nextRest: 0,
        subscription: { channel: 'candle' + FRAMES[frame], instId: asset + '-USDT' } };
      publish(active, 'connecting');
      connect(active);
    }

    return { start, stop, refresh: () => { if (active) requestRest(active, true); } };
  }

  const api = { create };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MISOverviewLive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
