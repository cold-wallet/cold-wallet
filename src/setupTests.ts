// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom';

// A warning or an error logged that the test file doesn't expect fails the test.
import { checkLogs, watchLogs } from './testLogs';
watchLogs();
afterEach(checkLogs);

// Heavy application modules are mocked so that unit tests don't pull
// in their complex dependencies during import.
vi.mock('./core/components/ColdWallet', () => ({ default: () => 'ColdWallet' }));

// This version of @testing-library/react takes `act` from react-dom/test-utils, where it is deprecated and warns: it
// is given React's own. (The library `require`s it: a vi.mock doesn't reach that.)
import React from 'react';
const required = process.getBuiltinModule('node:module').createRequire(import.meta.url);
required('react-dom/test-utils').act = React.act;

// After a waitFor or a findBy…, what the app still does with the answer waited for (its next state updates) is let
// through before the test goes on, as later versions of the library do: else it comes "not wrapped in act(...)".
// (A node environment has no page to test.)
const realTimeout = globalThis.setTimeout; // (a test may have timers of its own)
if (typeof document !== 'undefined') {
  const { configure } = required('@testing-library/react') as typeof import('@testing-library/react');
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  configure({
    asyncWrapper: async (wait) => {
      const was = env.IS_REACT_ACT_ENVIRONMENT;
      env.IS_REACT_ACT_ENVIRONMENT = false;
      try {
        const found = await wait();
        await new Promise((resolve) => { realTimeout(resolve, 0); });
        return found;
      } finally {
        env.IS_REACT_ACT_ENVIRONMENT = was;
      }
    },
  });
}

// jsdom draws nothing: a canvas has no context to draw with, as in a browser that gives none (without jsdom's
// "Not implemented" for each). A test that needs one gives its own.
if (typeof HTMLCanvasElement !== 'undefined') HTMLCanvasElement.prototype.getContext = () => null;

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
