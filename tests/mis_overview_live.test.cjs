const assert = require('node:assert/strict');
const { test } = require('node:test');
const data = require('../mis_overview_live_data');
const { create } = require('../mis_overview_live');

function harness(start, rest = () => []) {
  let time = start;
  let nextTimer = 0;
  const timers = new Map();
  const sockets = [];
  const requests = [];
  const updates = [];
  class Socket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.events = new Map();
      this.sent = [];
      sockets.push(this);
    }
    addEventListener(name, handler) { this.events.set(name, handler); }
    send(message) { this.sent.push(message); }
    emit(name, event) { this.events.get(name)?.(event); }
    open() { this.readyState = 1; this.emit('open'); }
    close() { this.readyState = 3; this.emit('close'); }
    push(rows, arg = JSON.parse(this.sent[0]).args[0]) {
      this.emit('message', { data: JSON.stringify({ arg, data: rows }) });
    }
  }
  const task = create(update => updates.push(update), {
    data, WebSocket: Socket, now: () => time,
    async fetch(url, options) {
      requests.push({ url: new URL(url), signal: options.signal });
      return { ok: true, json: async () => ({ code: '0', data: await rest(requests.at(-1)) }) };
    },
    setTimeout(callback, delay) {
      const id = ++nextTimer;
      timers.set(id, { at: time + delay, callback });
      return id;
    },
    clearTimeout: id => timers.delete(id)
  });
  const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  async function tick(duration) {
    const target = time + duration;
    for (;;) {
      const entry = [...timers].sort((left, right) => left[1].at - right[1].at)[0];
      if (!entry || entry[1].at > target) break;
      const [id, { at, callback }] = entry;
      timers.delete(id);
      time = at;
      callback();
      await flush();
    }
    time = target;
    await flush();
  }
  return { task, timers, sockets, requests, updates, tick, flush };
}

const DAY = 86400000;
const monday = Date.UTC(2026, 10, 23);
const row = (t, { close = 103, volume = '30', confirmed = false } = {}) =>
  [String(t), '100', '106', '98', String(close), volume, '', '', confirmed ? '1' : '0'];
const subscription = socket => JSON.parse(socket.sent[0]).args[0];

test('WS validates topic, deduplicates equal updates and rejects out-of-order volume', async () => {
  const { task, sockets, requests, updates, tick } = harness(monday + 1000);
  task.start('BTC', 'W');
  const [socket] = sockets;
  assert.equal(socket.url, 'wss://ws.okx.com/ws/v5/business');
  socket.open();
  assert.deepEqual(subscription(socket), { channel: 'candle1Wutc', instId: 'BTC-USDT' });
  socket.push([row(monday)], { channel: 'candle1Wutc', instId: 'ETH-USDT' });
  assert.equal(updates.at(-1).state, 'connecting');
  socket.push([row(monday)]);
  assert.equal(updates.at(-1).state, 'live');
  assert.equal(updates.at(-1).bar.end, monday + 7 * DAY);
  const first = updates.at(-1);
  await tick(1000);
  socket.push([row(monday)]);
  assert.equal(updates.at(-1).bar, first.bar);
  assert.ok(updates.at(-1).updatedAt > first.updatedAt);
  const accepted = updates.at(-1);
  socket.push([row(monday, { close: 101, volume: '29' })]);
  socket.push([row(monday - 7 * DAY)]);
  assert.equal(updates.at(-1), accepted);
  socket.push([row(monday, { close: 104, volume: '' })]);
  assert.equal(updates.at(-1).bar.v, null);
  const withoutVolume = updates.at(-1);
  socket.push([row(monday, { close: 102, volume: '28' })]);
  assert.equal(updates.at(-1), withoutVolume);
  task.start('ETH', 'M');
  assert.equal(JSON.parse(socket.sent.at(-1)).op, 'unsubscribe');
  assert.equal(socket.readyState, 3);
  socket.push([row(monday)]);
  assert.equal(updates.at(-1).asset, 'ETH');
  assert.equal(updates.at(-1).bar, null);
  assert.equal(requests.length, 0);
  sockets.at(-1).open();
  assert.deepEqual(subscription(sockets.at(-1)), { channel: 'candle1Mutc', instId: 'ETH-USDT' });
  task.stop();
  assert.equal(updates.at(-1).state, 'inactive');
});

test('REST fallback uses UTC topic, backs off and yields to reconnected WS', async () => {
  let attempt = 0;
  const { task, sockets, requests, updates, timers, tick } = harness(monday + 1000, () => {
    if (++attempt === 1) throw Error('REST temporary failure');
    return [row(monday), row(monday - DAY, { confirmed: true })];
  });
  task.start('SUI', 'D');
  sockets[0].open();
  sockets[0].close();
  await tick(0);
  assert.equal(updates.at(-1).state, 'stale');
  assert.equal(requests[0].url.pathname, '/api/v5/market/candles');
  assert.equal(requests[0].url.searchParams.get('bar'), '1Dutc');
  assert.equal(requests[0].url.searchParams.get('instId'), 'SUI-USDT');
  task.refresh();
  assert.equal(requests.length, 1);
  await tick(29999);
  assert.equal(requests.length, 1);
  await tick(1);
  assert.equal(updates.at(-1).state, 'fallback');
  assert.equal(updates.at(-1).bar.t, monday);
  const recovered = sockets.at(-1);
  recovered.open();
  recovered.push([row(monday, { close: 104, volume: '31' })]);
  assert.equal(updates.at(-1).state, 'live');
  assert.equal(updates.at(-1).bar.c, 104);
  await tick(16000);
  assert.equal(requests.length, 2);
  task.stop();
  assert.equal(timers.size, 0);
});

test('rollover removes current bar and confirmation or stale packet cannot revive it', async () => {
  const { task, sockets, updates, tick } = harness(monday - 1000);
  task.start('OKB', 'D');
  const socket = sockets[0];
  socket.open();
  socket.push([row(monday - DAY)]);
  assert.equal(updates.at(-1).state, 'live');
  socket.push([row(monday)]);
  assert.equal(updates.at(-1).bar.t, monday - DAY);
  await tick(1000);
  assert.equal(updates.at(-1).state, 'closed');
  assert.equal(updates.at(-1).bar, null);
  socket.push([row(monday - DAY, { confirmed: true }), row(monday - DAY)]);
  assert.equal(updates.at(-1).bar, null);
  socket.push([row(monday, { volume: '' })]);
  assert.equal(updates.at(-1).state, 'live');
  assert.equal(updates.at(-1).bar.v, null);
  task.stop();
});
