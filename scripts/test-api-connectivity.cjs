const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

function load(file, modules, globals = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, {
    exports, URL, Date, AbortController, setTimeout, clearTimeout,
    console: { log() {}, warn() {} },
    require: (name) => {
      assert.ok(name in modules, `Unexpected import ${name}`);
      return modules[name];
    },
    ...globals,
  });
  return exports;
}

const primary = 'https://api.nlbb.co.ke/api';
const alternate = 'https://nlbb-backend.onrender.com/api';
const reply = (status = 200) => new Response('{}', { status });
const routing = (fetch) => load('src/lib/api/baseUrl.ts', {
  '../config': { API_BASE_URLS: [primary, alternate] },
}, { fetch });

function config(env) {
  return load('src/lib/config.ts', {
    'expo-constants': { isDevice: true },
    'react-native': { Platform: { OS: 'android' } },
  }, { process: { env } });
}

test('production uses the two verified HTTPS routes to the same API', () => {
  assert.deepEqual(Array.from(config({ EXPO_PUBLIC_APP_ENV: 'production', EXPO_PUBLIC_API_BASE_URL: primary }).API_BASE_URLS), [primary, alternate]);
  assert.deepEqual(Array.from(config({ EXPO_PUBLIC_APP_ENV: 'production' }).API_BASE_URLS), [primary, alternate]);
});

test('an explicitly configured different API never receives a production alias', () => {
  assert.deepEqual(Array.from(config({ EXPO_PUBLIC_API_BASE_URL: 'https://staging.example/api' }).API_BASE_URLS), ['https://staging.example/api']);
  assert.deepEqual(Array.from(config({ EXPO_PUBLIC_API_BASE_URL: 'http://192.168.1.20:4000/api' }).API_BASE_URLS), ['http://192.168.1.20:4000/api']);
});

test('a safe read can recover through the alternate host after a network failure', async () => {
  const calls = [];
  const api = routing(async (url) => {
    calls.push(url);
    if (url === primary + '/providers') throw Error('Network request failed');
    return reply();
  });
  const result = await api.fetchWithApiBaseUrlFallback('providers', { method: 'GET' });
  assert.equal(result.resolvedBaseUrl, alternate);
  assert.ok(calls.includes(alternate + '/providers'));
});

test('a mutation with an uncertain outcome is never replayed on another host', async () => {
  const writes = [];
  const api = routing(async (url, init) => {
    if (init.method === 'POST') { writes.push(url); throw Error('Lost response'); }
    return reply();
  });
  const result = await api.fetchWithApiBaseUrlFallback('bookings', { method: 'POST', body: '{}' });
  assert.equal(result.response, null);
  assert.deepEqual(writes, [primary + '/bookings']);
});

test('a failing health response is not mistaken for a healthy backend', async () => {
  const api = routing(async (url) => reply(url.startsWith(primary) ? 503 : 200));
  const result = await api.fetchWithApiBaseUrlFallback('auth/login', { method: 'POST', body: '{}' });
  assert.equal(result.resolvedBaseUrl, alternate);
});

test('validation and authentication failures are returned without host retries', async () => {
  const writes = [];
  const api = routing(async (url, init) => {
    if (init.method === 'POST') { writes.push(url); return reply(401); }
    return reply();
  });
  const result = await api.fetchWithApiBaseUrlFallback('auth/login', { method: 'POST', body: '{}' });
  assert.equal(result.response.status, 401);
  assert.equal(writes.length, 1);
});

const ready = load('src/lib/api/backendReady.ts', {
  './baseUrl': { fetchWithApiBaseUrlFallback: () => { throw Error('Use injected readiness request'); } },
});

test('sign-in readiness waits through a sleeping-host response before allowing login', async () => {
  let time = 0;
  let requests = 0;
  await ready.waitForBackendReady({
    now: () => time, sleep: async (ms) => { time += ms; },
    request: async () => ({ response: ++requests === 1 ? reply(503) : new Response(JSON.stringify({ success: true, data: { status: 'ready' } })) }),
  });
  assert.equal(requests, 2);
  assert.equal(time, 2000);
});

test('readiness does not accept an unrelated HTTP 200 page and stops at its deadline', async () => {
  let time = 0;
  let requests = 0;
  await assert.rejects(ready.waitForBackendReady({
    now: () => time, timeoutMs: 5000, sleep: async (ms) => { time += ms; },
    request: async () => { requests++; return { response: new Response('<html>Starting</html>') }; },
  }), /server is taking longer to connect/);
  assert.equal(time, 5000);
  assert.equal(requests, 3);
});
