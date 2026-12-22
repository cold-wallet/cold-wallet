// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom';

// Heavy application modules are mocked so that unit tests don't pull
// in their complex dependencies during import.
vi.mock('./core/components/ColdWallet', () => ({ default: () => 'ColdWallet' }));

// React 19 deprecates `act` from `react-dom/test-utils` in favor of the
// implementation exported directly from `react`. Older versions of
// @testing-library/react still import the deprecated helper, which triggers a
// warning. We shim the module so that any consumers (like the test utilities)
// receive the new `act` implementation instead.
vi.mock('react-dom/test-utils', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom/test-utils');
  const { act } = await vi.importActual<typeof import('react')>('react');
  return { ...actual, act };
});

// Real Argon2id parameters cost ~64 MB and a few hundred ms per key; tests use cheap ones. Data
// sealed this way records its own parameters, so opening it uses the same cheap ones.
import { setKdfParamsForTests } from './core/services/PinVault';
setKdfParamsForTests({ alg: 'argon2id', m: 64, t: 1, p: 1 });

// The lock screen's doors open and close at once in tests (useVault.test covers the animation).
import { setVaultTimingsForTests } from './core/components/vault/useVault';
setVaultTimingsForTests({ checkMin: 0, open: 0, close: 0, latch: 0 });

// jsdom has no IndexedDB: device keys (see DeviceKeyStore) are kept in memory, fresh for each test.
import { memoryDeviceKeyStore, setDeviceKeyStoreForTests } from './core/services/DeviceKeyStore';
beforeEach(() => setDeviceKeyStoreForTests(memoryDeviceKeyStore()));

// CoinGecko's pause after a failure and its pace (see integrations/coingecko/gate) start afresh in each test.
import { resetCoinGeckoGateForTests } from './core/integrations/coingecko/gate';
beforeEach(() => resetCoinGeckoGateForTests());

// No test reaches a real service. The app's API clients (axios) and fetch fail as if offline;
// XMLHttpRequest and WebSocket throw. (Node's own http/https and the `ws` package are not covered:
// the app's code opens no connection through them.) Real requests from every test run add
// up, and services such as Monobank block an address that sends too many. A test that needs an
// answer mocks it.
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
const offline = (config: InternalAxiosRequestConfig) =>
  Promise.reject(new AxiosError('No network in tests', AxiosError.ERR_NETWORK, config));
axios.defaults.adapter = offline;
// (a library that `require`s axios, as OKX's does, has a copy of its own: its defaults are apart)
(process.getBuiltinModule('node:module').createRequire(import.meta.url)('axios') as typeof axios).defaults.adapter = offline;
globalThis.fetch = (() => Promise.reject(new TypeError('No network in tests'))) as typeof fetch;
// (a test file in the node environment has no XMLHttpRequest)
if (typeof XMLHttpRequest !== 'undefined') {
  XMLHttpRequest.prototype.send = function () {
    throw new Error('No network in tests');
  };
}
if (typeof WebSocket !== 'undefined') {
  globalThis.WebSocket = class {
    constructor() {
      throw new Error('No network in tests');
    }
  } as unknown as typeof WebSocket;
}
