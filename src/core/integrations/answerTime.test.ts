// @vitest-environment node
import axios, {AxiosError, type InternalAxiosRequestConfig} from 'axios';
import {ANSWER_MS, fetchInTime, LIST_MS, NO_ANSWER_IN_TIME} from './answerTime';
import binanceApiClient from './binance/binanceApiClient';
import okxApiClient from './okx/okxApiClient';
import monobankApiClient from './monobank/monobankApiClient';
import coinGeckoApi from './coingecko/apiClient';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('every request of the integrations is given up in time: the lists of megabytes later', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const asked: [string, number | undefined][] = [];
    // (OKX's library has its own copy of axios: see setupTests)
    const copies = [axios, process.getBuiltinModule('node:module').createRequire(import.meta.url)('axios') as typeof axios];
    const before = copies.map((a) => a.defaults.adapter);
    const capture = (config: InternalAxiosRequestConfig) => {
        expect(config.timeoutErrorMessage).toBe(NO_ANSWER_IN_TIME);
        asked.push([new URL(config.url!, config.baseURL).pathname, config.timeout]);
        return Promise.reject(new AxiosError('No network in tests', AxiosError.ERR_NETWORK, config));
    };
    copies.forEach((a) => { a.defaults.adapter = capture; });
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
        asked.push([new URL(url).pathname, init.signal ? -1 : undefined]);
        return Promise.reject(new TypeError('No network in tests'));
    });
    const timer = vi.spyOn(globalThis, 'setTimeout');
    try {
        const okx = {apiKey: 'k', apiSecret: 's', apiPass: 'p'};
        await Promise.all([
            binanceApiClient.fetchBinancePrices(), binanceApiClient.fetchBinanceCurrencies(),
            okxApiClient.fetchPrices(), okxApiClient.fetchCurrencies(),
            okxApiClient.fetchSpotBalances(okx, null).catch(() => undefined),
            okxApiClient.fetchSubAccountBalances(okx, 'sub', null).catch(() => undefined),
            monobankApiClient.fetchMonobankRatesAndCurrencies(), monobankApiClient.getUserInfo('t'),
            coinGeckoApi.fetchPrices({BTC: {id: 'bitcoin', symbol: 'btc', name: 'Bitcoin'}}, ['usd']), coinGeckoApi.fetchCurrencies(),
            coinGeckoApi.fetchUsdPricesById(['bitcoin']), coinGeckoApi.fetchFiatRates(), coinGeckoApi.fetchSubCurrencies(),
            coinGeckoApi.fetchMarketCaps(1),
        ]);
    } finally {
        copies.forEach((a, i) => { a.defaults.adapter = before[i]; });
    }
    expect(Object.fromEntries(asked)).toEqual({
        '/api/v3/ticker/price': -1, '/api/v3/exchangeInfo': -1,
        '/api/v5/market/tickers': ANSWER_MS, '/api/v5/public/instruments': LIST_MS,
        '/api/v5/account/balance': ANSWER_MS, '/api/v5/account/subaccount/balances': ANSWER_MS,
        '/bank/currency': ANSWER_MS, '/personal/client-info': ANSWER_MS,
        '/api/v3/simple/price': ANSWER_MS, '/api/v3/coins/list': LIST_MS,
        '/api/v3/exchange_rates': ANSWER_MS, '/api/v3/simple/supported_vs_currencies': ANSWER_MS,
        '/api/v3/coins/markets': ANSWER_MS,
    });
    expect(asked.filter(([path]) => path === '/api/v3/simple/price')).toHaveLength(2);
    // (Binance's: its prices, then its market list, each of api.binance.com and then of its market-data host)
    expect(timer.mock.calls.map(([, ms]) => ms).filter((ms) => ms === ANSWER_MS || ms === LIST_MS).sort())
        .toEqual([ANSWER_MS, ANSWER_MS, LIST_MS, LIST_MS].sort());
});

describe('fetch given up in time', () => {
    // (as fetch: one whose signal is stopped already isn't sent)
    const never = (_url: unknown, init?: RequestInit) => new Promise<Response>((_, fail) => {
        if (init!.signal!.aborted) fail(new DOMException('browser words', 'AbortError'));
        init!.signal!.addEventListener('abort', () => fail(new DOMException('browser words', 'TimeoutError')));
    });
    const halfway = async (_url: unknown, init?: RequestInit) => new Response(new ReadableStream({
        start: (c) => { c.enqueue(new TextEncoder().encode('{"a"')); init!.signal!.addEventListener('abort', () => c.error(new DOMException('browser words', 'AbortError'))); },
    }));

    it.each([['never comes', never], ['stops halfway', halfway]])('an answer that %s: in our words', async (_what, ask) => {
        await expect(fetchInTime(ask as typeof fetch, 20)('https://x.test/')).rejects.toThrow(NO_ANSWER_IN_TIME);
    });

    it('one that comes is the same answer; a failure stays what it was', async () => {
        const answer = await fetchInTime(async () => new Response('{"code":-2015}', {status: 401, headers: {'x-mbx-used-weight': '1'}}), 20)('https://x.test/');
        expect([answer.status, await answer.text(), answer.headers.get('x-mbx-used-weight')]).toEqual([401, '{"code":-2015}', '1']);
        expect((await fetchInTime(async () => new Response(null, {status: 204}), 20)('https://x.test/')).status).toBe(204);
        await expect(fetchInTime(async () => { throw new TypeError('Failed to fetch'); }, 20)('https://x.test/')).rejects.toThrow('Failed to fetch');
    });

    it('works in browsers without AbortSignal.timeout and .any (Safari before 16, as in MetaMask on iOS 15)', async () => {
        const {timeout, any} = AbortSignal;
        Object.assign(AbortSignal, {timeout: undefined, any: undefined});
        try {
            await expect(fetchInTime(never as typeof fetch, 20)('https://x.test/')).rejects.toThrow(NO_ANSWER_IN_TIME);
            const own = new AbortController();
            const asked = fetchInTime(never as typeof fetch, 10_000)('https://x.test/', {signal: own.signal});
            own.abort();
            await expect(asked).rejects.toThrow('browser words');
            expect((await fetchInTime(async () => new Response('1'), 20)('https://x.test/')).status).toBe(200);
        } finally {
            Object.assign(AbortSignal, {timeout, any});
        }
    });

    it('leaves nothing behind once over: its timer, its hold on the caller\'s signal', async () => {
        const cleared = vi.spyOn(globalThis, 'clearTimeout');
        const own = new AbortController();
        const remove = vi.spyOn(own.signal, 'removeEventListener');
        await fetchInTime(async () => new Response('1'), 10_000)('https://x.test/', {signal: own.signal});
        await expect(fetchInTime(async () => { throw new TypeError('Failed to fetch'); }, 10_000)('https://x.test/', {signal: own.signal})).rejects.toThrow();
        expect([cleared.mock.calls.length, remove.mock.calls.length]).toEqual([2, 2]);
    });

    it("the caller's own signal stops it too, and is said as its own", async () => {
        const own = new AbortController();
        const asked = fetchInTime(never as typeof fetch, 10_000)('https://x.test/', {signal: own.signal});
        own.abort();
        await expect(asked).rejects.toThrow('browser words');
        // (and the time still counts where the caller gave one)
        await expect(fetchInTime(never as typeof fetch, 20)('https://x.test/', {signal: new AbortController().signal})).rejects.toThrow(NO_ANSWER_IN_TIME);
        // (and one stopped before it is asked is not asked as if in time)
        const stopped = new AbortController();
        stopped.abort();
        await expect(fetchInTime(never as typeof fetch, 10_000)('https://x.test/', {signal: stopped.signal})).rejects.toThrow('browser words');
    });
});
