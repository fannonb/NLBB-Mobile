const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync('src/lib/push.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function load({ permission = 'granted', initialResponse = null, getToken, platform = 'android', constants = {}, timerDelay } = {}) {
  const calls = { registered: [], prompts: 0, cleared: 0, removed: 0 };
  const listeners = {};
  const subscribe = (name) => (callback) => {
    listeners[name] = callback;
    return { remove: () => calls.removed++ };
  };
  const notifications = {
    setNotificationHandler() {}, setNotificationChannelAsync: async () => {},
    AndroidImportance: { MAX: 5 },
    getPermissionsAsync: async () => ({ status: permission, canAskAgain: true }),
    requestPermissionsAsync: async () => { calls.prompts++; return { status: 'granted' }; },
    getExpoPushTokenAsync: getToken ?? (async () => ({ data: 'ExpoPushToken[test-device]' })),
    addNotificationReceivedListener: subscribe('received'),
    addNotificationResponseReceivedListener: subscribe('response'),
    addPushTokenListener: subscribe('token'),
    getLastNotificationResponse: () => initialResponse,
    clearLastNotificationResponse: () => calls.cleared++,
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports, setTimeout: (callback, delay) => setTimeout(callback, timerDelay ?? delay), clearTimeout, console: { log() {}, warn() {} },
    require(name) {
      if (name === 'react-native') return { Platform: { OS: platform } };
      if (name === 'expo-constants') return { expoConfig: { extra: { eas: { projectId: 'test-project' } } }, ...constants };
      if (name === 'expo-notifications') return notifications;
      if (name === './api/auth') return { authApi: { registerPushToken: async (payload) => calls.registered.push(payload) } };
      throw Error(`Unexpected import: ${name}`);
    },
  });
  return { push: exports, calls, listeners };
}

test('concurrent registration sends one device token and prompts once on first use', async () => {
  const { push, calls } = load({ permission: 'undetermined' });
  await Promise.all([push.registerForPushNotificationsAsync(), push.registerForPushNotificationsAsync()]);
  assert.equal(calls.registered.length, 1);
  assert.equal(calls.prompts, 1);
  assert.equal(push.getRegisteredPushToken(), 'ExpoPushToken[test-device]');
  assert.equal(push.getPushRegistrationStatus().phase, 'ready');
});

test('denied permission is respected across registration retries', async () => {
  const { push, calls } = load({ permission: 'denied' });
  await push.registerForPushNotificationsAsync();
  await push.registerForPushNotificationsAsync();
  assert.equal(calls.prompts, 0);
  assert.equal(calls.registered.length, 0);
  assert.equal(push.getPushRegistrationStatus().phase, 'blocked');
});

test('sign-out during token acquisition prevents backend registration', async () => {
  let finish;
  let currentUser = true;
  const { push, calls } = load({ getToken: () => new Promise((resolve) => { finish = resolve; }) });
  const pending = push.registerForPushNotificationsAsync(() => currentUser);
  for (let attempt = 0; !finish && attempt < 10; attempt++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(finish, 'Token acquisition did not start');
  currentUser = false;
  finish({ data: 'ExpoPushToken[previous-user]' });
  assert.equal(await pending, null);
  assert.equal(calls.registered.length, 0);
});

test('closed-app notification tap is recovered once and can be cleared after navigation', () => {
  const response = { actionIdentifier: 'default', notification: { request: {
    identifier: 'notification-1', content: { data: { type: 'booking', actionType: 'customer_bookings', actionId: 'booking-1' } },
  } } };
  const { push, calls, listeners } = load({ initialResponse: response });
  const received = [];
  const unsubscribe = push.subscribeToPushNotifications({ onResponse: (payload) => received.push(payload) });
  listeners.response(response);
  assert.equal(received.length, 1);
  assert.equal(received[0].actionId, 'booking-1');
  push.clearLastPushNotificationResponse();
  assert.equal(calls.cleared, 1);
  unsubscribe();
  assert.equal(calls.removed, 2);
});

test('native token rotation invalidates cached registration and requests a refresh', async () => {
  const { push, listeners } = load();
  await push.registerForPushNotificationsAsync();
  let changed = 0;
  const unsubscribe = push.subscribeToPushTokenChanges(() => changed++);
  listeners.token({ type: 'android', data: 'rotated-native-token' });
  assert.equal(push.hasRegisteredPushToken(), false);
  assert.equal(changed, 1);
  unsubscribe();
});

test('web skips native push registration', async () => {
  const { push, calls } = load({ platform: 'web' });
  assert.equal(await push.registerForPushNotificationsAsync(), null);
  assert.equal(calls.registered.length, 0);
});

test('installed Android builds register even when expoGoConfig exposes the embedded manifest', async () => {
  const { push, calls } = load({ constants: {
    executionEnvironment: 'bare', appOwnership: null,
    expoGoConfig: { name: 'NLBB', version: '1.0.5' },
  } });
  await push.registerForPushNotificationsAsync();
  assert.equal(calls.registered.length, 1);
});

test('actual Expo Go runtime skips unsupported remote push registration', async () => {
  const { push, calls } = load({ constants: { executionEnvironment: 'storeClient', appOwnership: 'expo' } });
  assert.equal(await push.registerForPushNotificationsAsync(), null);
  assert.equal(calls.registered.length, 0);
});

test('an unresponsive notification service times out and permits another registration attempt', async () => {
  let attempts = 0;
  const { push } = load({ timerDelay: 1, getToken: () => { attempts++; return new Promise(() => {}); } });
  assert.equal(await push.registerForPushNotificationsAsync(), null);
  assert.equal(push.getPushRegistrationStatus().phase, 'error');
  assert.match(push.getPushRegistrationStatus().message, /did not respond/);
  assert.equal(await push.registerForPushNotificationsAsync(), null);
  assert.equal(attempts, 2);
});
