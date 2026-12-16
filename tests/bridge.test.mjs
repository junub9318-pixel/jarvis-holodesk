// Run with:  node tests/bridge.test.mjs
// Tests the local bridge client protocol with a mocked fetch (no server needed).
import assert from 'node:assert/strict';
import { BridgeClient, BRIDGE_TARGETS } from '../js/bridge.js';

globalThis.window = { setTimeout, clearTimeout };
let calls = [];
let responder = null;
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
  const r = await responder(String(url), init);
  return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
};

const stats = {
  ok: true, hostname: 'SEIL-LAPTOP', platform: 'Windows', cpu_percent: 24.5, ram_percent: 55.2,
  ram_used_gb: 8.5, ram_total_gb: 15.4, disk_percent: 41.0, battery_present: true,
  battery_percent: 82, battery_plugged: true,
};

// 1. online check emits status + stats
calls = [];
responder = (url) => url.includes('/stats') ? { status: 200, body: stats } : { status: 200, body: { ok: true } };
const events = [];
const client = new BridgeClient({
  base: 'http://127.0.0.1:8765',
  onStatus: (e) => events.push(['status', e.online, e.stats?.hostname || null]),
  onStats: (s) => events.push(['stats', s.cpu_percent]),
});
client.stopped = true; // prevent background scheduling timer from keeping Node alive
const online = await client.check();
assert.equal(online, true);
assert.equal(client.online, true);
assert.equal(client.lastStats.hostname, 'SEIL-LAPTOP');
assert.deepEqual(events[0], ['status', true, 'SEIL-LAPTOP']);
assert.deepEqual(events[1], ['stats', 24.5]);
client.stopped = true;

// 2. open blender sends allow-listed JSON command
calls = [];
responder = (url, init) => {
  if (url.includes('/stats')) return { status: 200, body: stats };
  if (url.includes('/command')) return { status: 200, body: { ok: true, target: 'blender', result: '블렌더 실행 요청 완료', pid: 1234 } };
  return { status: 404, body: { ok: false } };
};
const result = await client.open('blender');
assert.equal(result.target, 'blender');
assert.equal(result.label, '블렌더');
assert.equal(result.detail, '블렌더 실행 요청 완료');
const post = calls.find(c => c.url.includes('/command'));
assert.equal(post.method, 'POST');
assert.equal(post.headers['Content-Type'], 'application/json');
assert.deepEqual(post.body, { action: 'open', target: 'blender' });
client.stopped = true;

// 3. disallowed target never reaches fetch
calls = [];
await assert.rejects(() => client.open('cmd'), /허용되지 않은/);
assert.equal(calls.length, 0);
client.stopped = true;

// 4. offline: check returns false and open gives clear guidance
calls = [];
responder = () => { throw new TypeError('connection refused'); };
const offlineEvents = [];
const offlineClient = new BridgeClient({ onStatus: (e) => offlineEvents.push(e.online) });
offlineClient.stopped = true;
const ok = await offlineClient.check();
assert.equal(ok, false);
assert.equal(offlineClient.online, false);
assert.deepEqual(offlineEvents, [false]);
offlineClient.stopped = true;
await assert.rejects(() => offlineClient.open('youtube'), /로컬 브리지가 연결되어 있지 않습니다/);
offlineClient.stopped = true;

// 5. allow-list surface
assert.deepEqual(Object.keys(BRIDGE_TARGETS).sort(), ['blender', 'calculator', 'chrome', 'explorer', 'github', 'google', 'notepad', 'youtube']);

console.log('ALL BRIDGE CLIENT TESTS PASSED');
