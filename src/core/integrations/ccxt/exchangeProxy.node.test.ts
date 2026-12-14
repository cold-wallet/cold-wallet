// @vitest-environment node
import ccxt from 'ccxt';
import {createProxy} from '../../../../proxy/handler';
import {CHECKED_WITH, PROXY_HOSTS} from '../../../../proxy/exchanges';
import {dependencies} from '../../../../package.json';
import {CCXT_LETTERS, CCXT_NO_ANSWER, CCXT_PROXY_BUSY, CCXT_PROXY_FAILED, CCXT_PROXY_STOPPED, CCXT_REJECTED, CCXT_UNSIGNED} from './ccxtErrors';
import ccxtConnector from './ccxtConnector';
import {answersHere, fetchThroughProxy, proxySees, viaProxy} from './exchangeProxy';

const {generateKeyPairSync} = process.getBuiltinModule('node:crypto');
const PAGE = 'https://wallet.test';
const SECRET = Buffer.from('made-up-secret-made-up-secret-32').toString('base64');
const PASS = 'made-up-pass';

/** Everything in what is sent that can be read: as it is, and with what is in base64 decoded (also within another). */
const readable = (text: string, depth = 3): string => depth === 0 ? text : [text, ...(text.match(/[\w+/-]{8,}=*/g) ?? [])
    .map((part) => readable(Buffer.from(part, 'base64').toString('latin1'), depth - 1))].join('\n');

interface Sent { url: string, method: string, headers: Record<string, string>, body?: string }
/** ccxt as it is → the app's side of the proxy → the proxy as it is → `exchange`. */
let exchange: (sent: Sent) => Response | Promise<Response>;
let sent: Sent[] = [];
const json = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});

beforeEach(() => {
    vi.stubGlobal('window', {location: {hostname: 'wallet.test'}});
    vi.stubEnv('VITE_EXCHANGE_PROXY', 'https://proxy.test/');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    sent = [];
    const proxy = createProxy({
        allowed: (origin) => origin === PAGE,
        fetch: (async (url: string, init: any) => {
            const one = {url, method: init.method, headers: init.headers, body: init.body};
            sent.push(one);
            return exchange(one);
        }) as unknown as typeof fetch,
    });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        expect(url).toBe('https://proxy.test/');
        // what the page itself sends says nothing of the keys but in the body
        expect(init.headers).toEqual({'content-type': 'application/json'});
        const answer = await proxy({method: init.method!, origin: PAGE, ip: '1.1.1.1', body: String(init.body)});
        return new Response(new Uint8Array(answer.body), {status: answer.status, headers: answer.headers});
    });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe.each(Object.keys(PROXY_HOSTS))('%s', (name) => {
    it('is asked for balances only at the addresses the proxy knows, and is never sent the secret', async () => {
        // (LBank takes one this long for an RSA key)
        const secret = name === 'lbank' ? 'made-up-secret-made-up-secret-32' : SECRET;
        const instance = new (ccxt as any)[name]({apiKey: 'made-up-key', secret, password: PASS});
        // (its markets are public, and many)
        Object.assign(instance, {loadMarkets: async () => ({}), markets: {}, markets_by_id: {}, currencies: {}, currencies_by_id: {}, throttle: async () => undefined});
        instance.fetchImplementation = fetchThroughProxy(name);
        exchange = () => json({});
        await instance.fetchTotalBalance().catch(() => undefined);
        expect(sent.length).toBeGreaterThan(0);
        for (const one of sent) {
            expect(PROXY_HOSTS[name]).toContain(new URL(one.url).hostname);
            const all = readable(decodeURIComponent(JSON.stringify(one)));
            expect(all).not.toContain(SECRET);
            expect(all).not.toContain('made-up-secret');
            if (all.includes(PASS)) expect(proxySees(name)).toContain('pass-phrase');
        }
    });

    it('is asked at addresses ccxt still has', () => {
        const {urls} = new (ccxt as any)[name]();
        const known = JSON.stringify([urls.api, urls.hostnames]).replaceAll('{hostname}', new (ccxt as any)[name]().hostname);
        PROXY_HOSTS[name].forEach((host) => expect(known).toContain(host));
    });
});

it('the exchanges were checked with the ccxt that is used (if not: check them, see CHECKED_WITH in proxy/exchanges.ts)', () => {
    // (by package.json: ccxt 4.5.92 itself says it is 4.5.91)
    expect(CHECKED_WITH.ccxt).toBe(dependencies.ccxt);
});

it('only exchanges that answer are offered, and those through the proxy only where there is one', async () => {
    const offered = await ccxtConnector.getExchangesAsync();
    expect(offered).toEqual(expect.arrayContaining(['bybit', 'kraken', 'coinbase', ...Object.keys(PROXY_HOSTS)]));
    ['gemini', 'alpaca', 'bitteam', 'hyperliquid', 'binance'].forEach((name) => expect(offered).not.toContain(name));
    expect([viaProxy('huobi'), viaProxy('bybit'), viaProxy('constructor')]).toEqual([true, false, false]);
    vi.stubEnv('VITE_EXCHANGE_PROXY', '');
    vi.stubEnv('DEV', false);
    expect([answersHere('kraken'), answersHere('bybit')]).toEqual([false, true]);
    expect(await ccxtConnector.getExchangesAsync()).not.toContain('kraken');
});

const code = async (name: string, secret = SECRET, key = 'made-up-key') =>
    (await ccxtConnector.loadUserData(name, key, secret, PASS, null, true)).code;

it.each([
    // in ccxt's own words, and in words it doesn't know
    ['bequant', 401, '{"error":{"code":1002,"message":"Authorization is required or has been failed"}}'],
    ['tokocrypto', 200, '{"code":3700,"msg":"Invalid API-key","timestamp":1797199262623}'],
    ['mexc', 400, '{"code":10072,"msg":"Api key info invalid"}'],
    ['coinone', 200, '{"result":"error","errorCode":"12","errorMsg":"Invalid access_token"}'],
])('keys turned down are told as such: %s', async (name, status, body) => {
    exchange = ({headers, url}) => (Object.keys(headers).length || /signature/i.test(url) ? json(body, status) : json({code: 0, data: [], result: 'success', currencies: [], markets: []}));
    expect(await code(name)).toBe(CCXT_REJECTED);
});

it('no answer, from the exchange or the proxy, says nothing of the keys, and which of them it was', async () => {
    vi.stubGlobal('navigator', {onLine: true});
    exchange = () => { throw new TypeError('failed'); };
    expect(await code('bequant')).toBe(CCXT_NO_ANSWER);
    exchange = () => new Response(null, {status: 302, headers: {location: '/'}});
    expect(await code('bequant')).toBe(CCXT_NO_ANSWER);
    const proxySays = (status: number, body: string) => vi.stubGlobal('fetch', async () => new Response(body, {status}));
    for (const [status, body, is] of [
        [429, '{"message":"Too Many Requests"}', CCXT_PROXY_BUSY],
        [429, '{"error":"too many requests"}', CCXT_PROXY_BUSY],
        [504, '{"error":"no answer from the exchange in time"}', CCXT_NO_ANSWER],
        [400, '{"error":"not a request to an exchange"}', CCXT_PROXY_FAILED],
        // the gateway's, with no proxy behind it
        [503, '{"message":"Service Unavailable"}', CCXT_PROXY_FAILED],
        [502, '<html>', CCXT_PROXY_FAILED],
        [200, '{}', CCXT_PROXY_FAILED],
    ] as const) {
        proxySays(status, body);
        expect([status, body, await code('bequant')]).toEqual([status, body, is]);
    }
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    expect(await code('bequant')).toBe(CCXT_PROXY_FAILED);
    vi.stubGlobal('navigator', {onLine: false});
    expect(await code('bequant')).toBe(CCXT_NO_ANSWER);
});

it('too many unknown keys from here are told as such', async () => {
    exchange = ({url}) => json(url.includes('/private/') ? {error: ['EAPI:Invalid key']} : {error: [], result: {}});
    for (let i = 0; i < 9; i++) expect(await code('kraken', SECRET, `made-up-key-${i}`)).toBe(CCXT_REJECTED);
    expect(await code('kraken', SECRET, 'another')).toBe(CCXT_PROXY_STOPPED);
});

it('keys with letters no request can carry stop in the browser', async () => {
    exchange = () => json({});
    expect(await code('kucoin', SECRET, 'ключ')).toBe(CCXT_LETTERS);
    expect(sent.filter(({headers}) => Object.values(headers).includes('ключ'))).toEqual([]);
});

it('a secret nothing can be signed with is told apart, and nothing is signed', async () => {
    exchange = () => json({error: [], result: {}});
    expect(await code('kraken', 'not a secret of Kraken!')).toBe(CCXT_UNSIGNED);
    expect(sent.filter(({url}) => url.includes('/private/'))).toEqual([]);
});

it("Coinbase's secret may be as it stands in its file, its line breaks written as \\n", async () => {
    exchange = ({url}) => json(url.includes('accounts') ? {accounts: [], pagination: {}} : {data: [], products: []});
    const {privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1', privateKeyEncoding: {type: 'sec1', format: 'pem'}, publicKeyEncoding: {type: 'spki', format: 'pem'}});
    for (const secret of [privateKey, privateKey.replace(/\n/g, ''), privateKey.replace(/\n/g, '\\n')]) {
        sent = [];
        expect(await code('coinbase', secret, 'organizations/a/apiKeys/b')).toBe(200);
        expect(sent.some(({headers}) => /^Bearer \w+\.\w+\./.test(headers.Authorization ?? ''))).toBe(true);
    }
});

it("KuCoin's balance is of both its accounts; what is public is asked for once, and kept without the keys", async () => {
    let trading = 'trade';
    const own = (type: string, currency: string, balance: string) => ({currency, type, balance, available: balance, holds: '0'});
    exchange = ({url}) => {
        const {pathname, searchParams} = new URL(url);
        return json({code: '200000', data: pathname === '/api/v1/accounts'
            ? [own('main', 'BTC', '0.2'), own('main', 'ETH', '3'), own(trading, 'BTC', '0.1')].filter(({type}) => type === searchParams.get('type'))
            : pathname.endsWith('/account/mode') ? {selfAccountMode: 'CLASSIC'}
                : pathname.endsWith('/hf/accounts/opened') ? trading === 'trade_hf' : []});
    };
    const load = async () => {
        sent = [];
        const {result} = await ccxtConnector.loadUserData('kucoin', 'made-up-key', SECRET, PASS, null);
        return Object.fromEntries((result ?? []).map((a) => [a.currency, a.amount]));
    };
    expect(await load()).toEqual({BTC: '0.3', ETH: '3'});
    const first = sent.length;
    // (its trading account becomes the other kind meanwhile, or other keys are given)
    for (const type of ['trade', 'trade_hf', 'trade_hf']) {
        trading = type;
        expect(await load()).toEqual({BTC: '0.3', ETH: '3'});
        expect(sent.length).toBeLessThan(first);
        expect(sent.map(({url}) => new URL(url).pathname))
            .toEqual(['/api/v1/hf/accounts/opened', '/api/ua/v1/account/mode', '/api/v1/accounts', '/api/v1/accounts']);
    }
});
