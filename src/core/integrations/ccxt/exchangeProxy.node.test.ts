// @vitest-environment node
import ccxt from 'ccxt';
import {createProxy} from '../../../../proxy/handler';
import {CHECKED_WITH, PROXY_HOSTS} from '../../../../proxy/exchanges';
import {dependencies} from '../../../../package.json';
import {
    CCXT_ACCOUNT_KEY, CCXT_LETTERS, CCXT_NO_ANSWER, CCXT_OUR_ADDRESS, CCXT_PROXY_BUSY, CCXT_PROXY_FAILED, CCXT_PROXY_STOPPED, CCXT_REJECTED, CCXT_UNSIGNED,
    CCXT_UNSUPPORTED, CCXT_YOUR_ADDRESS, refusalIn, told,
} from './ccxtErrors';
import {exchangeAccounts} from './exchangeAccounts';
import {AssetType} from '../../domain/AssetDTO';
import ccxtConnector from './ccxtConnector';
import {answersHere, fetchThroughProxy, proxySees, viaProxy} from './exchangeProxy';

const {generateKeyPairSync} = process.getBuiltinModule('node:crypto');
const PAGE = 'https://wallet.test';
const SECRET = Buffer.from('made-up-secret-made-up-secret-32').toString('base64');
const PASS = 'made-up-pass';
/** Revolut X's: an Ed25519 private key the user makes, in place of a secret (see signingKey). */
const OWN_KEY = generateKeyPairSync('ed25519', {privateKeyEncoding: {type: 'pkcs8', format: 'pem'}, publicKeyEncoding: {type: 'spki', format: 'pem'}}).privateKey;
const secretOf = (name: string) => (name === 'revolutx' ? OWN_KEY : SECRET);
/** Coinmate's client ID: the account's number, asked for with the keys. */
const uidOf = (name: string) => (name === 'coinmate' ? '123456' : null);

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
        // (Revolut X is signed for with the user's own private key, which it is never sent either)
        const instance = new (ccxt as any)[name]({apiKey: 'made-up-key', secret, password: PASS, ...(name === 'revolutx' ? {privateKey: OWN_KEY} : {}),
            ...(uidOf(name) ? {uid: uidOf(name)} : {})});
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
            expect(all).not.toContain(OWN_KEY.split('\n')[1]);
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
    expect(offered).toEqual(expect.arrayContaining(['bybit', 'kraken', 'coinbase', 'gemini', ...Object.keys(PROXY_HOSTS)]));
    ['latoken', 'alpaca', 'bitteam', 'hyperliquid', 'binance'].forEach((name) => expect(offered).not.toContain(name));
    expect([viaProxy('huobi'), viaProxy('bybit'), viaProxy('constructor')]).toEqual([true, false, false]);
    vi.stubEnv('VITE_EXCHANGE_PROXY', '');
    vi.stubEnv('DEV', false);
    expect([answersHere('kraken'), answersHere('bybit')]).toEqual([false, true]);
    expect(await ccxtConnector.getExchangesAsync()).not.toContain('kraken');
});

const code = async (name: string, secret = secretOf(name), key = 'made-up-key') =>
    (await ccxtConnector.loadUserData(name, key, secret, PASS, uidOf(name), true)).code;

it.each([
    // in ccxt's own words, and in words it doesn't know
    ['bequant', 401, '{"error":{"code":1002,"message":"Authorization is required or has been failed"}}'],
    ['tokocrypto', 200, '{"code":3700,"msg":"Invalid API-key","timestamp":1797199262623}'],
    ['mexc', 400, '{"code":10072,"msg":"Api key info invalid"}'],
    // (an API key it doesn't know, signed with a private key made as openssl makes it)
    ['revolutx', 401, '{"message":"Unable to resolve API key","error_id":"34529f70-242c-420a-b57e-d7e70d87a381","timestamp":1797764015674}'],
    // (a code ccxt doesn't know, in words about the key)
    ['deepcoin', 401, '{"code":"50113","msg":"Invalid DC-ACCESS-KEY"}'],
    ['btse', 401, '{"code":10002,"msg":"Unauthorized: api header is invalid","time":1797775759028,"data":null,"success":false}'],
    // (its refusal answers 200; signed with the client ID too)
    ['coinmate', 200, '{"error":true,"errorMessage":"Access denied.","data":null}'],
    // (from Frankfurt, 20 December 2026: a key of the right form, which it doesn't know)
    ['binanceus', 401, '{"code":-2015,"msg":"Invalid API-key, IP, or permissions for action."}'],
])('keys turned down are told as such: %s', async (name, status, body) => {
    exchange = ({headers, url}) => (Object.keys(headers).length || /signature/i.test(url) ? json(body, status) : json({code: 0, data: [], result: 'success', currencies: [], markets: []}));
    expect(await code(name)).toBe(CCXT_REJECTED);
});

// (Deepcoin takes every answer that isn't 200 for an error of its own: its status says first what it is)
it.each([
    // (as OKX, whose answers its own are like, says it of a secret or a pass-phrase that isn't the key's)
    [401, '{"code":"50113","msg":"Invalid Sign"}', CCXT_REJECTED],
    [401, '{"code":"50105","msg":"Invalid DC-ACCESS-PASSPHRASE"}', CCXT_REJECTED],
    [503, '{"code":"50001","msg":"Service temporarily unavailable"}', CCXT_NO_ANSWER],
    [502, '<html><body>Bad gateway</body></html>', CCXT_NO_ANSWER],
    [429, '{"code":"50011","msg":"Too Many Requests"}', CCXT_NO_ANSWER],
    // (one of its own, as it says it: not about the keys, nor that it isn't there)
    [400, '{"code":"51000","msg":"Parameter instType error"}', undefined],
])('Deepcoin, by the status first: %s %s', async (status, body, expected) => {
    exchange = ({headers}) => (Object.keys(headers).length ? json(body, status) : json({code: '0', msg: '', data: []}));
    expect(await code('deepcoin')).toBe(expected);
});

it("Coinone's refusal isn't taken for an empty balance; it isn't asked while the proxy has no fixed address", async () => {
    exchange = () => json({result: 'error', errorCode: '12', errorMsg: 'Invalid access_token'});
    const coinone = new ccxt.coinone({apiKey: 'made-up-key', secret: SECRET});
    Object.assign(coinone, {markets: {}, loadMarkets: async () => ({}), fetchImplementation: fetchThroughProxy('coinone')});
    await expect(coinone.fetchTotalBalance()).rejects.toThrow('Invalid access_token');
    sent = [];
    expect(await code('coinone')).toBe(CCXT_UNSUPPORTED);
    expect(sent).toEqual([]);
});

it("Bithumb isn't asked either: its keys work only from addresses given for them", async () => {
    sent = [];
    expect(await code('bithumb')).toBe(CCXT_UNSUPPORTED);
    expect(sent).toEqual([]);
});

it("Revolut X's private key, where it isn't one, is told as such before anything is sent", async () => {
    exchange = () => json({});
    for (const given of [SECRET, generateKeyPairSync('ed25519', {publicKeyEncoding: {type: 'spki', format: 'pem'}, privateKeyEncoding: {type: 'pkcs8', format: 'pem'}}).publicKey]) {
        sent = [];
        expect(await code('revolutx', given)).toBe(CCXT_UNSIGNED);
        expect(sent).toEqual([]);
    }
});

it.each([
    ['kucoin', 200, '{"code":"400006","msg":"The requested ip address is not in the api whitelist"}', CCXT_OUR_ADDRESS],
    ['bitget', 400, '{"code":"40018","msg":"Invalid IP"}', CCXT_OUR_ADDRESS],
    ['phemex', 401, '{"code":"401","msg":"401 Request IP mismatch."}', CCXT_OUR_ADDRESS],
    ['digifinex', 200, '{"code":10007}', CCXT_OUR_ADDRESS],
    ['revolutx', 401, '{"message":"API key can only be used for authentication from whitelisted IP","error_id":"9c5b94b1-35ad-49f6-b5c1-3b7a0e5d8f11","timestamp":1797764015674}', CCXT_OUR_ADDRESS],
    ['xt', 200, '{"rc":1,"mc":"AUTH_104","ma":[],"result":null}', CCXT_OUR_ADDRESS],
    ['xt', 200, '{"rc":1,"mc":"AUTH_103","ma":[],"result":null}', CCXT_REJECTED],
    // (what it may be: as likely the key)
    ['tokocrypto', 200, '{"code":-2015,"msg":"Invalid API-key, IP, or permissions for action."}', CCXT_REJECTED],
] as const)('keys limited to other IP addresses are told as such where the exchange says so: %s', async (name, status, body, is) => {
    exchange = ({headers, url}) => (Object.keys(headers).some((h) => /key|sign|authorization/i.test(h)) || /signature/i.test(url) ? json(body, status)
        : json({code: name === 'bitget' ? '00000' : name === 'kucoin' ? '200000' : 0, data: name === 'phemex' ? {} : []}));
    expect(await code(name)).toBe(is);
});

it("the same for an exchange asked directly, where the address is the user's", async () => {
    // (ccxt in Node has a fetch of its own)
    vi.spyOn(ccxt.upbit.prototype as any, 'loadFetchImplementation').mockImplementation(async function (this: any) {
        this.fetchImplementation = async (url: string) => (url.includes('/v1/accounts')
            ? json({error: {name: 'no_authorization_ip', message: 'This is not a verified IP.'}}, 401) : json([]));
    });
    expect(await code('upbit')).toBe(CCXT_YOUR_ADDRESS);
});

describe('Gemini, asked directly', () => {
    /** Gemini as it answers where it serves: `answers` by the path asked (ccxt in Node has a fetch of its own). */
    const gemini = (answers: Record<string, [unknown, number?]>) => {
        vi.spyOn(ccxt.gemini.prototype as any, 'loadMarkets').mockImplementation(async function (this: any) {
            Object.assign(this, {markets: {}, markets_by_id: {}, currencies: {}, currencies_by_id: {}});
        });
        vi.spyOn(ccxt.gemini.prototype as any, 'loadFetchImplementation').mockImplementation(async function (this: any) {
            this.fetchImplementation = async (url: string) => {
                const [body, status] = answers[new URL(url).pathname] ?? [{result: 'error', reason: 'NotFound', message: 'no such'}, 404];
                return json(body, status);
            };
        });
    };

    it('is asked at its API only: not at the page of its site that no page elsewhere can read', async () => {
        const asked: string[] = [];
        vi.spyOn(ccxt.gemini.prototype as any, 'loadFetchImplementation').mockImplementation(async function (this: any) {
            this.fetchImplementation = async (url: string) => {
                asked.push(new URL(url).hostname);
                return json(new URL(url).pathname === '/v1/symbols' ? [] : [{type: 'exchange', currency: 'BTC', amount: '1'}]);
            };
        });
        const {success} = await ccxtConnector.loadUserData('gemini', 'account-made-up-key', SECRET, null, null);
        expect([success, [...new Set(asked)]]).toEqual([true, ['api.gemini.com']]);
    });

    it("a key that isn't an account's is said so before anything is sent", async () => {
        const asked: string[] = [];
        vi.spyOn(ccxt.gemini.prototype as any, 'loadFetchImplementation').mockImplementation(async function (this: any) {
            this.fetchImplementation = async (url: string) => { asked.push(url); return json([]); };
        });
        expect([await code('gemini', SECRET, 'master-made-up-key'), asked]).toEqual([CCXT_ACCOUNT_KEY, []]);
    });

    it('keys it turns down are told as such', async () => {
        gemini({'/v1/balances': [{result: 'error', reason: 'InvalidApiKey', message: 'Invalid API key'}, 400]});
        expect(await code('gemini', SECRET, 'account-made-up-key')).toBe(CCXT_REJECTED);
    });

    it('has its staked coins in an account of their own, beside its balance', async () => {
        gemini({
            '/v1/balances': [[{type: 'exchange', currency: 'BTC', amount: '0.5', available: '0.5', availableForWithdrawal: '0.5'}]],
            '/v1/balances/staking': [[
                {type: 'Staking', currency: 'SOL', balance: 10, available: 0, availableForWithdrawal: 10, balanceByProvider: {p: {balance: 10}}},
                {type: 'Staking', currency: 'ETH', balance: 0.25, available: 0, availableForWithdrawal: 0.25, balanceByProvider: {p: {balance: 0.25}}},
            ]],
        });
        const {success, result, accounts} = await ccxtConnector.loadUserData('gemini', 'account-made-up-key', SECRET, null, null);
        expect([success, accounts]).toEqual([true, {Staking: 'ok'}]);
        expect(result?.map((a) => [a.name, a.amount])).toEqual([['BTC SPOT', '0.5'], ['SOL Staking', '10'], ['ETH Staking', '0.25']]);
    });

    it('where these keys may not read its staking, the balance is there, and the account said not given', async () => {
        gemini({
            '/v1/balances': [[{type: 'exchange', currency: 'BTC', amount: '0.5'}]],
            '/v1/balances/staking': [{result: 'error', reason: 'MissingRole', message: 'API key is missing the role'}, 403],
        });
        const {success, result, accounts} = await ccxtConnector.loadUserData('gemini', 'account-made-up-key', SECRET, null, null);
        expect([success, accounts, result?.map((a) => a.name)]).toEqual([true, {Staking: 'refused'}, ['BTC SPOT']]);
    });
});

const holdings = async (name: string, secret = SECRET, key = 'made-up-key') => {
    const {success, code: was, result} = await ccxtConnector.loadUserData(name, key, secret, PASS, null);
    return success ? Object.fromEntries((result ?? []).map((a) => [a.currency, a.type === AssetType.fiat ? `${a.amount} money` : a.amount])) : was;
};

describe('a question about the account left without an answer', () => {
    const busy = () => json({label: 'SERVER_ERROR', message: 'busy'}, 503);
    const account = {
        gate: (kind: Response) => ({url}: Sent) => (url.includes('/account/detail') ? kind.clone()
            : url.includes('/unified/accounts') ? json({balances: {BTC: {available: '3', freeze: '0', borrowed: '0', equity: '3'}}})
                : url.includes('/spot/accounts') ? json([{currency: 'ETH', available: '1', locked: '0'}]) : json([])),
        bitget: (kind: Response) => ({url}: Sent) => (url.includes('/account/settings') ? kind.clone()
            : json({code: '00000', data: url.includes('/v3/account/assets') ? {assets: [{coin: 'BTC', equity: '3', balance: '3', available: '3', locked: '0'}]}
                : url.includes('/spot/account/assets') ? [{coin: 'ETH', available: '1', frozen: '0', locked: '0'}] : []})),
    };
    it.each([
        ['gate', json({key: {mode: 2}}), json({label: 'FORBIDDEN', message: 'no permission'}, 403)],
        ['bitget', json({code: '00000', data: {}}), json({code: '40084', msg: 'You are in Classic Account mode'}, 400)],
    ] as const)('is no balance of the other kind of account: %s', async (name, unified, classic) => {
        const of = account[name];
        // (asked first with nothing kept, then with the markets kept)
        exchange = of(busy());
        expect(await holdings(name)).toBe(CCXT_NO_ANSWER);
        exchange = of(unified);
        expect(await holdings(name)).toEqual({BTC: '3'});
        exchange = of(busy());
        expect(await holdings(name)).toBe(CCXT_NO_ANSWER);
        exchange = of(classic);
        expect(await holdings(name)).toEqual({ETH: '1'});
    });
});

it('a public question left without an answer blocks no balance', async () => {
    exchange = ({url}) => (url.includes('/coinInfo') ? json('busy', 503) : json(url.includes('/tickers') ? {BTC_JPY: {last: '1'}} : {btc_balance: '2', btc_lock: '0'}));
    expect(await holdings('btcbox')).toEqual({BTC: '2'});
    expect(sent.some(({url}) => url.includes('/coinInfo'))).toBe(true);
});

it("Kraken's coins that earn, are staked or on hold are the same coins; its money is money", async () => {
    const asset = (altname: string, decimals = 10) => ({aclass: 'currency', altname, decimals, display_decimals: 5, status: 'enabled'});
    const balances = {
        XXBT: '1', 'XBT.F': '0.0000002', ZUSD: '10', 'USD.F': '20', 'USD.HOLD': '5', CHF: '7', 'ETH.F': '5', 'ETH2.S': '0.1', ETH2: '0.2', DOT: '0.1',
        'DOT28.S': '0.2', 'FLOWH.S': '4', MNT: '7', '1INCH': '8', 'AAPL.T': '1', 'ETH.INK': '2', 'NEW.F': '3',
    };
    exchange = ({url}) => json({error: [], result: url.includes('/BalanceEx') ? Object.fromEntries(Object.entries(balances).map(([c, balance]) => [c, {balance, hold_trade: '0'}]))
        : url.includes('/Assets') ? {XXBT: asset('XBT'), ZUSD: asset('USD', 4), CHF: asset('CHF', 4), XETH: asset('ETH'), DOT: asset('DOT'), FLOW: asset('FLOW'), MNT: asset('MNT', 6), '1INCH': asset('1INCH')} : {}});
    expect(await holdings('kraken')).toEqual({
        BTC: '1.0000002', USD: '35 money', CHF: '7 money', ETH: '5.3', DOT: '0.3', FLOW: '4', MNT: '7', '1INCH': '8', 'AAPL.T': '1', 'ETH.INK': '2', 'NEW.F': '3',
    });
});

describe("Coinbase's accounts", () => {
    const {privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1', privateKeyEncoding: {type: 'sec1', format: 'pem'}, publicKeyEncoding: {type: 'spki', format: 'pem'}});
    const all = Array.from({length: 240}, (_, n) => ({id: `id${n}`, type: 'wallet', balance: {amount: n === 0 || n === 239 ? '0.1' : '0', currency: n % 239 ? `C${n}` : 'BTC'}}));
    const pages = () => sent.filter(({url}) => url.includes('/v2/accounts')).map(({url}) => new URL(url).search);

    it('are asked for to the last page', async () => {
        exchange = ({url}) => {
            const {pathname, searchParams} = new URL(url);
            if (pathname !== '/v2/accounts') return json({data: [], products: []});
            const at = all.findIndex(({id}) => id === searchParams.get('starting_after')) + 1;
            return json({data: all.slice(at, at + 100), pagination: {next_uri: at + 100 < all.length ? '/v2/accounts?more' : null}});
        };
        expect(await holdings('coinbase', privateKey, 'organizations/a/apiKeys/b')).toEqual({BTC: '0.2'});
        expect(pages()).toEqual(['?limit=100', '?limit=100&starting_after=id99', '?limit=100&starting_after=id199']);
    });

    it('count once where a page comes again', async () => {
        exchange = ({url}) => json(url.includes('/v2/accounts') ? {data: all.slice(0, 2), pagination: {next_uri: '/v2/accounts?more'}} : {data: [], products: []});
        expect(await holdings('coinbase', privateKey, 'organizations/a/apiKeys/b')).toEqual({BTC: '0.1'});
        expect(pages()).toHaveLength(2);
    });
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

it("KuCoin's balances are those of both its accounts; what is public is asked for once, and kept without the keys", async () => {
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
        return Object.fromEntries((result ?? []).map((a) => [a.name, a.amount]));
    };
    const all = {'BTC SPOT': '0.1', 'BTC Funding': '0.2', 'ETH Funding': '3'};
    expect(await load()).toEqual(all);
    const first = sent.length;
    // (its trading account becomes the other kind meanwhile, or other keys are given)
    for (const type of ['trade', 'trade_hf', 'trade_hf']) {
        trading = type;
        expect(await load()).toEqual(all);
        expect(sent.length).toBeLessThan(first);
        expect(sent.map(({url}) => new URL(url).pathname))
            .toEqual(['/api/v1/hf/accounts/opened', '/api/ua/v1/account/mode', '/api/v1/accounts', '/api/v1/accounts',
                // (futures in USDT, USDC and bitcoin; margin; earning)
                ...Array(3).fill('/api/v1/account-overview'), '/api/v3/margin/accounts', '/api/v3/isolated/accounts', '/api/v1/earn/hold-assets']);
    }
});

/** `answer`: by the whole address asked (see askAt). */
const askAtUrl = (name: string, answer: (url: URL) => Response, skip: string[] = [], noOverview = false) => {
    exchange = ({url}) => answer(new URL(url));
    if (!viaProxy(name)) {
        // (ccxt in Node has a fetch of its own)
        vi.spyOn((ccxt as any)[name].prototype, 'loadFetchImplementation').mockImplementation(async function (this: any) {
            this.fetchImplementation = async (url: string) => answer(new URL(url));
        });
    }
    return ccxtConnector.loadUserData(name, 'made-up-key', SECRET, PASS, null, false, skip, noOverview);
};

const askAt = (name: string, answer: (path: string) => Response, skip: string[] = []) => askAtUrl(name, (url) => answer(url.pathname), skip);

describe('the account coins arrive in, beside the one traded from', () => {
    type Case = [name: string, path: RegExp, given: unknown, is: string, other?: (path: string) => unknown];
    const okx = (path: string) => ({code: '0', data: /account\/balance/.test(path) ? [{details: []}] : []});
    const list = (path: string) => (/spot\/balance/.test(path) ? [] : {});
    const bybit = {retCode: 0, result: {list: [], unifiedMarginStatus: 5}};
    const CASES: Case[] = [
        ['whitebit', /main-account\/balance/, {BTC: {main_balance: '1.5'}}, 'BTC Main', (p) => (/balance-summary/.test(p) ? [] : /account\/balance|assets/.test(p) ? {} : [])],
        ['whitebit', /main-account\/balance/, {'WBT-HOLD': {main_balance: '1.5'}}, 'WBT Hold', (p) => (/balance-summary/.test(p) ? [] : /account\/balance|assets/.test(p) ? {} : [])],
        ['whitebit', /balance-summary/, [{asset: 'BTC', balance: '1.5', borrow: '0', availableWithoutBorrow: '1.5', availableWithBorrow: '3'}], 'BTC Collateral', (p) => (/balance-summary/.test(p) ? [] : /account\/balance|assets/.test(p) ? {} : [])],
        ['bigone', /fund\/accounts/, {code: 0, data: [{asset_symbol: 'BTC', balance: '1.5', locked_balance: '0'}]}, 'BTC Funding', () => ({code: 0, data: []})],
        ['bingx', /fund\/v1\/account\/balance/, {code: 0, data: {assets: [{asset: 'BTC', free: '1.5', locked: '0'}]}}, 'BTC Funding', () => ({code: 0, data: {balances: [], symbols: []}})],
        ['hitbtc', /wallet\/balance/, [{currency: 'BTC', available: '1.5', reserved: '0'}], 'BTC Wallet', list],
        ['bequant', /wallet\/balance/, [{currency: 'BTC', available: '1.5', reserved: '0'}], 'BTC Wallet', list],
        ['fmfwio', /wallet\/balance/, [{currency: 'BTC', available: '1.5', reserved: '0'}], 'BTC Wallet', list],
        ['myokx', /asset\/balances/, {code: '0', data: [{ccy: 'BTC', bal: '1.5', availBal: '1.5', frozenBal: '0'}]}, 'BTC Funding', okx],
        ['okxus', /asset\/balances/, {code: '0', data: [{ccy: 'BTC', bal: '1.5', availBal: '1.5', frozenBal: '0'}]}, 'BTC Funding', okx],
        // (its margin wallet is an account of its own: see "futures and margin")
        ['bitfinex', /auth\/r\/wallets/, [['funding', 'BTC', 1.5, 0, 1.5]], 'BTC Funding', () => []],
        ['bitget', /v2\/account\/funding-assets/, {code: '00000', data: [{coin: 'BTC', available: '1', frozen: '0.5', balance: '1.5'}]}, 'BTC Funding',
            (p) => (/v3\/account\/settings/.test(p) ? {code: '40084', msg: 'classic account'} : {code: '00000', data: []})],
        ['bitget', /v3\/account\/funding-assets/, {code: '00000', data: [{coin: 'BTC', available: '1', frozen: '0.5', balance: '1.5'}]}, 'BTC Funding',
            (p) => ({code: '00000', data: /v3\/account\/(settings|assets)/.test(p) ? {assets: []} : []})],
        ['cex', /get_my_account_status_v3/, {ok: 'ok', data: {balancesPerAccounts: {'': {BTC: {balance: '1', balanceOnHold: '0'}}, mine: {BTC: {balance: '0.5', balanceOnHold: '0'}}}}}, 'BTC Trading',
            (p) => ({ok: 'ok', data: /wallet_balance/.test(p) ? {} : []})],
        // (its overview has them all: see "Bybit's overview")
        ['bybit', /asset-overview/, {retCode: 0, result: {list: [{accountType: 'FundingAccount', coinDetail: [{coin: 'BTC', equity: '1.5'}]}]}}, 'BTC Funding', () => bybit],
        ['bybiteu', /query-account-coins-balance/, {retCode: 0, result: {balance: [{coin: 'BTC', walletBalance: '1.5', transferBalance: '1.5'}]}}, 'BTC Funding', () => bybit],
        ['bybitid', /query-account-coins-balance/, {retCode: 0, result: {balance: [{coin: 'BTC', walletBalance: '1.5', transferBalance: '1.5'}]}}, 'BTC Funding', () => bybit],
    ];
    it.each(CASES)('%s: is asked for too (%s)', async (name, path, given, is, other = () => ({})) => {
        const {success, result, accounts} = await askAt(name, (p) => json(path.test(p) ? given : other(p)));
        expect([success, [...new Set(Object.values(accounts ?? {}))], (result ?? []).map((a) => [a.id, a.amount])]).toEqual([true, ['ok'], [[`${name}_${is}`, '1.5']]]);
    });

    it('has a debt as a balance below zero: WhiteBIT\'s borrowed is taken from the balance; its bonus is no one\'s money', async () => {
        const {result} = await askAt('whitebit', (p) => json(/balance-summary/.test(p)
            ? [{asset: 'BTC', balance: 0.1, borrow: 0}, {asset: 'USDT', balance: '100.1', borrow: '350.6'}, {asset: 'ETH', balance: '0', borrow: '0'},
                {asset: 'USDTB', balance: '100', borrow: '0'}]
            : /account\/balance|assets/.test(p) ? {} : []));
        expect((result ?? []).map((a) => [a.name, a.amount])).toEqual([['BTC Collateral', '0.1'], ['USDT Collateral', '-250.5']]);
    });

    it('keeps an account not to be asked this time as it was, unasked', async () => {
        const asked: string[] = [];
        const {accounts, result} = await askAt('whitebit', (p) => {
            asked.push(p);
            return json(/main-account\/balance/.test(p) ? {USD: {main_balance: '12'}} : /balance-summary/.test(p) ? [{asset: 'BTC', balance: '1', borrow: '0'}]
                : /account\/balance|assets/.test(p) ? {} : []);
        }, ['Collateral']);
        expect([accounts, (result ?? []).map((a) => a.name), asked.some((p) => /collateral/.test(p))])
            .toEqual([{Main: 'ok', Hold: 'ok', Collateral: 'kept'}, ['USD Main'], false]);
    });

    it('has WhiteBIT\'s coins in Hold apart from the rest of its main account, asked for once', async () => {
        let asked = 0;
        const {result, accounts} = await askAt('whitebit', (p) => {
            if (/main-account\/balance/.test(p)) asked++;
            return json(/main-account\/balance/.test(p) ? {USD: {main_balance: '12'}, 'WBT-HOLD': {main_balance: '30'}, WBT: {main_balance: '0'}}
                : /balance-summary/.test(p) ? [] : /account\/balance|assets/.test(p) ? {} : []);
        });
        expect([asked, accounts, (result ?? []).map((a) => [a.name, a.amount])])
            .toEqual([1, {Main: 'ok', Hold: 'ok', Collateral: 'ok'}, [['USD Main', '12'], ['WBT Hold', '30']]]);
    });

    it('is nothing to say where the exchange has none of it', async () => {
        const {success, accounts, result} = await askAt('myokx', (p) => json(/asset\/balances/.test(p)
            ? {code: '51010', msg: 'The current account mode does not support this API interface.', data: []} : {code: '0', data: /account\/balance/.test(p) ? [{details: [{ccy: 'ETH', eq: '2', cashBal: '2'}]}] : []}));
        expect([success, accounts, (result ?? []).map((a) => a.name)]).toEqual([true, {Funding: 'none'}, ['ETH SPOT']]);
    });

    it('is told as not given where the keys may not read it, and as not answered where nothing came; the rest is there', async () => {
        const whitebit = (no: () => Response) => askAt('whitebit', (p) => (/main-account\/balance/.test(p) ? no()
            : json(/trade-account/.test(p) ? {ETH: {available: '2', freeze: '0'}} : /assets/.test(p) ? {} : [])));
        for (const [no, is] of [
            [() => json({code: 10, message: 'This action is unauthorized. Enable your key in API settings', errors: {}}, 403), 'refused'],
            [() => json('<html>', 503), 'no-answer'],
            [() => json('<html>Maintenance</html>'), 'no-answer'],
            [() => json({code: 1, message: 'Something went wrong'}, 400), 'failed'],
            [() => { throw new TypeError('fetch failed'); }, 'no-answer'],
        ] as [() => Response, string][]) {
            const {success, result, accounts} = await whitebit(no);
            expect([success, accounts, (result ?? []).map((a) => a.name)]).toEqual([true, {Main: is, Hold: is, Collateral: 'ok'}, ['ETH SPOT']]);
        }
    });

    it('is not looked for where there is none', async () => {
        expect(await askAt('bitstamp', () => json([]))).not.toHaveProperty('other');
    });
});

describe('an answer that is no data', () => {
    const PAGE_OF_WORDS = '<!DOCTYPE html><html><body>Scheduled maintenance</body></html>';
    // (these say what is wrong in other ways: bithumb and coinone aren't asked, lbank can't sign with such a secret)
    const names = [...Object.keys(PROXY_HOSTS), 'bitopro', 'blockchaincom', 'blofin', 'bybit', 'delta', 'deribit', 'gemini', 'paymium', 'upbit', 'woo']
        .filter((name) => !['bithumb', 'coinone', 'lbank'].includes(name));

    it.each(names)('%s: is no answer, and not an empty account', async (name) => {
        vi.spyOn((ccxt as any)[name].prototype, 'loadMarkets').mockImplementation(async function (this: any) {
            Object.assign(this, {markets: {}, markets_by_id: {}, currencies: {}, currencies_by_id: {}});
        });
        for (const answer of [PAGE_OF_WORDS, '']) {
            exchange = () => json(answer);
            vi.spyOn((ccxt as any)[name].prototype, 'loadFetchImplementation').mockImplementation(async function (this: any) {
                this.fetchImplementation = async () => json(answer);
            });
            // (Gemini's are of an account, and say so: ccxt takes no other)
            const key = name === 'coinbase' ? 'organizations/made-up/apiKeys/made-up' : name === 'gemini' ? 'account-made-up-key' : 'made-up-key';
            const {success, code: was} = await ccxtConnector.loadUserData(name, key, secretOf(name), PASS, uidOf(name));
            // (cex and cryptocom: ccxt itself says it isn't an answer, as an error of the exchange)
            expect([success, was]).toEqual([false, ['cex', 'cryptocom'].includes(name) ? undefined : CCXT_NO_ANSWER]);
        }
    });
});

describe('an answer that says no where ccxt lets it pass', () => {
    it.each([
        ['bitfinex', ['error', 10100, 'apikey: invalid']],
        ['woo', {success: false, code: -1999, message: 'something new'}],
        ['coinspot', {status: 'error', message: 'something new'}],
        ['coinone', {result: 'error', errorCode: '107', errorMsg: 'Parameter error'}],
        // (its futures v5: a code only, which ccxt doesn't know; the older ones say it by `status`)
        ['htx', {code: 4002, message: 'something new', data: null}],
        ['htx', {code: '4002', message: 'something new', data: null}],
        ['hashkey', {code: -1001, msg: 'something new'}],
    ])('%s: %j is a refusal', (name, answer) => {
        expect(refusalIn(name, answer)).not.toBeNull();
    });

    it.each([
        // (when all is well: as each says it, or says nothing)
        ['bitfinex', [['exchange', 'BTC', 1.5, 0, 1.5]]],
        ['woo', {success: true, data: {holding: []}}],
        ['mexc', {success: true, code: 0, data: []}],
        ['coinone', {result: 'success', errorCode: '0', balances: []}],
        ['p2b', {success: true, errorCode: '', message: '', result: {}}],
        ['htx', {code: 200, message: 'Success', data: {details: []}}],
        ['htx', {code: '200', data: {details: []}}],
        ['htx', {status: 'ok', code: 200, data: {list: []}}],
        ['htx', {status: 'ok', data: [{symbol: 'BTC', margin_balance: 1}]}],
        ['hashkey', [{asset: 'USDT', balance: '1'}]],
        ['hashkey', {code: '0000', balances: []}],
        ['hashkey', {balances: [], userId: '1'}],
        // (a code that is no refusal where only HTX's and HashKey's say it so: WhiteBIT's 0 ccxt reads itself)
        ['kucoin', {code: '200000', data: []}],
        ['whitebit', {BTC: {main_balance: '1'}}],
        ['gate', []],
        ['bitstamp', [{currency: 'btc', total: '1'}]],
        ['bybit', {retCode: 0, result: {}}],
        ['okx', {code: '0', data: []}],
        ['digifinex', {code: 200, data: []}],
        ['xt', {rc: 0, mc: 'SUCCESS', result: {assets: []}}],
        ['coinbase', {accounts: [], has_next: false}],
        ['kraken', {error: [], result: {}}],
        ['htx', 'not data'],
        ['htx', null],
    ])('%s: %j is not', (name, answer) => {
        expect(refusalIn(name, answer)).toBeNull();
    });
});

describe('money is told from coins by what the exchange makes known of them', () => {
    const PUBLIC = {
        // (BOB is a coin by its network, CLP money as it is neither sent nor traded, PLN a coin by its name; PEN is what is paid with)
        BOB: {full_name: 'BOB', crypto: true, payin_enabled: true, payout_enabled: true, transfer_enabled: true, precision_transfer: '0.01',
            networks: [{network: 'ETH', payin_enabled: true, payout_enabled: true, default: true, precision_payout: '0.01', payout_fee: '1'}]},
        CLP: {full_name: 'CLP', crypto: false, payin_enabled: true, payout_enabled: true, transfer_enabled: true, precision_transfer: '0.01', networks: []},
        PLN: {full_name: 'Pollen', crypto: true, payin_enabled: true, payout_enabled: true, transfer_enabled: true, precision_transfer: '0.01', networks: []},
    };
    const PEN = {BTCPEN: {type: 'spot', base_currency: 'BTC', quote_currency: 'PEN', status: 'working', quantity_increment: '0.01', tick_size: '0.01', take_rate: '0.001', make_rate: '0.001', fee_currency: 'PEN'}};
    const asked: string[] = [];
    const load = async (listed: boolean, name = 'hitbtc') => {
        asked.length = 0;
        const {success, result} = await askAt(name, (p) => {
            asked.push(p);
            if (/spot\/balance/.test(p)) return json(['BOB', 'CLP', 'PLN', 'PEN', 'BTC'].map((currency) => ({currency, available: '5', reserved: '0'})));
            if (/wallet\/balance/.test(p)) return json([]);
            if (!listed) return json('', 503);
            return json(/currency$/.test(p) ? PUBLIC : /symbol$/.test(p) ? PEN : {});
        });
        return [success, Object.fromEntries((result ?? []).map((a) => [a.currency, a.type === AssetType.fiat ? 'money' : 'coin']))];
    };
    const known = {BOB: 'coin', CLP: 'money', PLN: 'coin', PEN: 'money', BTC: 'coin'};

    it('which is asked for where the balances come without it; where it does not come, by the code, and the balances are there', async () => {
        expect(await load(false)).toEqual([true, {BOB: 'coin', CLP: 'coin', PLN: 'money', PEN: 'coin', BTC: 'coin'}]);
        expect(await load(true)).toEqual([true, known]);
        // (kept: not asked for again)
        expect(await load(true)).toEqual([true, known]);
        expect(asked.filter((p) => /currency|symbol/.test(p))).toEqual([]);
    });

    it('and stays what it was when it is time to ask again and nothing comes', async () => {
        vi.useFakeTimers({now: Date.now() + 7 * 60 * 60_000, toFake: ['Date']});
        try {
            expect(await load(false)).toEqual([true, known]);
            expect(asked.some((p) => /currency/.test(p))).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('is not asked for where nothing is unclear', async () => {
        const paths: string[] = [];
        await askAt('bequant', (p) => { paths.push(p); return json(/spot\/balance/.test(p) ? [{currency: 'USD', available: '5', reserved: '0'}, {currency: 'BTC', available: '5', reserved: '0'}] : []); });
        expect(paths.filter((p) => /currency|symbol/.test(p))).toEqual([]);
    });

    it('Kraken: BOB is a coin and the pesos are money, though it has them all as the same', async () => {
        const asset = (altname: string, decimals: number) => ({aclass: 'currency', altname, decimals, display_decimals: 2, status: 'enabled'});
        const {result} = await askAt('kraken', (p) => json({error: [], result: /Assets/.test(p) ? {BOB: asset('BOB', 4), MXN: asset('MXN', 4), ZUSD: asset('USD', 4)}
            : /AssetPairs/.test(p) ? {BOBUSD: {altname: 'BOBUSD', wsname: 'BOB/USD', aclass_base: 'currency', base: 'BOB', aclass_quote: 'currency', quote: 'ZUSD', pair_decimals: 6, lot_decimals: 4, lot_multiplier: 1, leverage_buy: [], leverage_sell: [], fees: [[0, 0.4]], fees_maker: [[0, 0.25]], ordermin: '1', costmin: '0.5', tick_size: '0.000001', status: 'online'}}
                : /BalanceEx/.test(p) ? Object.fromEntries(['BOB', 'MXN', 'ZUSD'].map((code) => [code, {balance: '5', hold_trade: '0'}])) : {}}));
        expect((result ?? []).map((a) => [a.currency, a.type === AssetType.fiat])).toEqual([['BOB', false], ['MXN', true], ['USD', true]]);
    });
});

it('a tiny amount is written out, not as a number with an exponent; one too small to be written is none', async () => {
    const {result} = await askAt('bequant', (p) => json(/spot\/balance/.test(p) ? [{currency: 'BTC', available: '0.0000001', reserved: '0'},
        {currency: 'ETH', available: '0.000000000000000000004', reserved: '0'}] : []));
    expect((result ?? []).map((a) => [a.name, a.amount])).toEqual([['BTC SPOT', '0.0000001']]);
});

it('what is owed to an exchange is an amount below zero, and the rest is there', async () => {
    const coins = [{coin: 'ETH', walletBalance: '3', equity: '3', locked: '0'}, {coin: 'USDT', walletBalance: '-100', equity: '-100', locked: '0', borrowAmount: '100'}];
    // (Bybit's accounts one by one: its overview isn't for these keys)
    const {result} = await askAt('bybit', (p) => json(/asset-overview/.test(p) ? {retCode: 10005, retMsg: 'Permission denied, please check your API key permissions.', result: {}}
        : /query-account-coins-balance/.test(p) ? {retCode: 0, result: {balance: []}}
        : /wallet-balance/.test(p) ? {retCode: 0, result: {list: [{accountType: 'UNIFIED', coin: coins}]}} : {retCode: 0, result: {list: [], unifiedMarginStatus: 5}}));
    expect((result ?? []).map((a) => [a.name, a.amount])).toEqual([['ETH SPOT', '3'], ['USDT SPOT', '-100']]);
});

describe("Bybit's overview", () => {
    const NONE = {retCode: 0, result: {list: [], unifiedMarginStatus: 5}};
    const coins = (...held: [string, string][]) => held.map(([coin, equity]) => ({coin, equity}));
    // (as Bybit's API documents it)
    const OVERVIEW = {retCode: 0, retMsg: 'Success', result: {totalEquity: '1', list: [
        {accountType: 'UnifiedTradingAccount', categories: [{category: 'crypto', coinDetail: coins(['BTC', '0.5'], ['USDT', '-100'])}, {category: 'stocks', coinDetail: []}]},
        {accountType: 'FundingAccount', coinDetail: coins(['BTC', '0.25'], ['ETH', '0'])},
        {accountType: 'Earn', categories: [{category: 'Easy Earn', coinDetail: coins(['USDT', '0.1'])}, {category: 'On-chain Earn', coinDetail: coins(['USDT', '0.2'])}]},
        {accountType: 'CopyTrading', categories: [{category: 'Copy Trading Classic', coinDetail: coins(['USDT', '1379.2463'])}]},
        {accountType: 'CryptoLoans', coinDetail: coins(['BTC', '-0.00100377'], ['USDT', '50'])},
        {accountType: 'CryptoLoans_legacy', coinDetail: coins(['USDT', '-1000.5547'])},
        {accountType: 'MarginStakedSOL', coinDetail: coins(['SOL', '34.05211088'])},
        {accountType: 'Launchpool', coinDetail: coins(['MNT', '0.0000001'], ['USDT', '10014042.988958415234430699548'])},
        {accountType: 'Alpha', categories: [{category: 'farm', coinDetail: [{coin: 'SOL-USDC', equity: '3.4268', extMap: {equityUnit: 'USD'}}, {coin: 'JLP-USDC', equity: '3.3879', extMap: {equityUnit: 'USD'}}]}]},
    ]}};

    it('has every account of these keys, each by its name, what is owed below zero; nothing else is asked for', async () => {
        const asked: string[] = [];
        const {success, result, accounts} = await askAt('bybit', (p) => { asked.push(p); return json(/asset-overview/.test(p) ? OVERVIEW : NONE); });
        expect([success, accounts]).toEqual([true, {Funding: 'ok'}]);
        expect((result ?? []).map((a) => [a.name, a.amount])).toEqual([
            ['BTC Unified Trading', '0.5'], ['USDT Unified Trading', '-100'], ['BTC Funding', '0.25'], ['USDT Earn', '0.3'],
            ['USDT Copy Trading', '1379.2463'], ['BTC Crypto Loans', '-0.00100377'], ['USDT Crypto Loans', '-950.5547'],
            ['SOL Margin Staked SOL', '34.05211088'], ['MNT Launchpool', '0.0000001'], ['USDT Launchpool', '10014042.988958415234430699548'],
            ['USD Alpha', '6.8147'],
        ]);
        expect(asked.filter((p) => /wallet-balance|query-account-coins-balance/.test(p))).toEqual([]);
    });

    const oneByOne = (asked: string[] = []) => (p: string) => {
        asked.push(p);
        return json(/asset-overview/.test(p) ? {retCode: 10005, retMsg: 'Permission denied', result: {}}
            : /query-account-coins-balance/.test(p) ? {retCode: 0, result: {balance: [{coin: 'BTC', walletBalance: '1.5', transferBalance: '1.5'}]}}
            : /wallet-balance/.test(p) ? {retCode: 0, result: {list: [{accountType: 'UNIFIED', coin: [{coin: 'ETH', walletBalance: '3', equity: '3', locked: '0'}]}]}} : NONE);
    };

    it('where these keys may not read it, has the accounts one by one, and says so', async () => {
        const {success, result, accounts, overview} = await askAt('bybit', oneByOne());
        expect([success, accounts, overview, (result ?? []).map((a) => a.name)]).toEqual([true, {Funding: 'ok'}, 'refused', ['ETH SPOT', 'BTC Funding']]);
    });

    it('is not asked for where it is known these keys may not read it', async () => {
        const asked: string[] = [];
        const {success, result, overview} = await askAtUrl('bybit', (url) => oneByOne(asked)(url.pathname), [], true);
        expect([success, overview, (result ?? []).map((a) => a.name)]).toEqual([true, undefined, ['ETH SPOT', 'BTC Funding']]);
        expect(asked.some((p) => /asset-overview/.test(p))).toBe(false);
    });

    it('where the markets it needs give no answer, is asked again, not read account by account', async () => {
        // (the markets kept from before are old: asked for again, and the first answer is none)
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 7 * 86_400_000);
        let down = true;
        const {success, overview} = await askAt('bybit', (p) => {
            if (/market\//.test(p) && down) {
                down = false;
                return json('busy', 503);
            }
            return json(/asset-overview/.test(p) ? {retCode: 10005, retMsg: 'Permission denied', result: {}} : NONE);
        });
        expect([down, success, overview]).toEqual([false, false, undefined]);
    });

    it.each([[10005, 'Permission denied'], [10017, 'Route not found'], [10001, 'params error']])('where Bybit says no (%s), the accounts one by one', async (retCode, retMsg) => {
        const {success, overview} = await askAt('bybit', (p) => json(/asset-overview/.test(p) ? {retCode, retMsg, result: {}} : NONE));
        expect([success, overview]).toEqual([true, 'refused']);
    });

    it.each([[{}], [{list: null}], [null]])('where it comes without a list of accounts (%j), the accounts one by one', async (result) => {
        const {success, overview, result: held} = await askAt('bybit', (p) => json(/asset-overview/.test(p) ? {retCode: 0, retMsg: 'OK', result}
            : /query-account-coins-balance/.test(p) ? {retCode: 0, result: {balance: [{coin: 'BTC', walletBalance: '1.5', transferBalance: '1.5'}]}} : NONE));
        expect([success, overview, (held ?? []).map((a) => a.name)]).toEqual([true, 'refused', ['BTC Funding']]);
    });

    it.each([[10016, 'System error. Please try again later.'], [5004, 'Server Timeout']])('where it fails for a while (%s), is asked again, not read account by account', async (retCode, retMsg) => {
        const asked: string[] = [];
        const {success, overview} = await askAt('bybit', (p) => { asked.push(p); return json(/asset-overview/.test(p) ? {retCode, retMsg, result: {}} : NONE); });
        expect([success, overview]).toEqual([false, undefined]);
        expect(asked.filter((p) => /wallet-balance|query-account-coins-balance/.test(p))).toEqual([]);
    });

    it('where it gives no answer, is asked again, not read account by account', async () => {
        const asked: string[] = [];
        const {success} = await askAt('bybit', (p) => { asked.push(p); return /asset-overview/.test(p) ? json('busy', 503) : json(NONE); });
        expect(success).toBe(false);
        expect(asked.filter((p) => /wallet-balance|query-account-coins-balance/.test(p))).toEqual([]);
    });

    it('is not asked of its regional sites', async () => {
        const asked: string[] = [];
        await askAt('bybiteu', (p) => { asked.push(p); return json(NONE); });
        expect(asked.some((p) => /asset-overview/.test(p))).toBe(false);
        expect(asked.some((p) => /query-account-coins-balance/.test(p))).toBe(true);
    });
});

describe('futures and margin', () => {
    /** `known`: the currencies of its markets, by their ids, where reading them takes more than these answers (they are public) */
    type Case = [name: string, answer: (url: URL) => unknown, is: [holding: string, amount: string][], known?: string[]];
    const at = (path: RegExp, url: URL) => path.test(url.pathname);
    const CASES: Case[] = [
        // (classic: unified it is read as the main one)
        ['bitget', (u) => (at(/v3\/account\/settings/, u) ? {code: '40084', msg: 'classic account'}
            : {code: '00000', data: at(/mix\/account\/accounts/, u) ? {
                'USDT-FUTURES': [{marginCoin: 'USDT', accountEquity: '120.5', available: '100', maxTransferOut: '100'}],
                'USDC-FUTURES': [{marginCoin: 'USDC', accountEquity: '30', available: '30', maxTransferOut: '30'}],
                'COIN-FUTURES': [{marginCoin: 'BTC', accountEquity: '0.2', available: '0.2', maxTransferOut: '0.2'}]}[u.searchParams.get('productType') ?? ''] ?? []
                : at(/margin\/crossed\/account\/assets/, u) ? [{coin: 'USDT', totalAmount: '500', borrow: '300', interest: '0.25'}, {coin: 'BTC', totalAmount: '0.01', borrow: '0', interest: '0'}]
                    : at(/margin\/isolated\/account\/assets/, u) ? [{symbol: 'BTCUSDT', coin: 'USDT', totalAmount: '100', borrow: '50', interest: '1'},
                        {symbol: 'ETHUSDT', coin: 'USDT', totalAmount: '20', borrow: '0', interest: '0'}, {symbol: 'BTCUSDT', coin: 'BTC', totalAmount: '0.1', borrow: '0', interest: '0'}]
                        : []}),
        [['USDT Futures', '120.5'], ['USDC USDC Futures', '30'], ['BTC Coin Futures', '0.2'], ['USDT Margin', '199.75'], ['BTC Margin', '0.01'],
            ['USDT Isolated Margin', '69'], ['BTC Isolated Margin', '0.1']]],
        // (futures in bitcoin are XBT's)
        ['kucoin', (u) => ({code: '200000', data: at(/account\/mode/, u) ? {selfAccountMode: 'CLASSIC'} : at(/hf\/accounts\/opened/, u) ? false
            : at(/account-overview/, u) ? {USDT: {currency: 'USDT', accountEquity: 105.5}, USDC: {currency: 'USDC', accountEquity: 0}, XBT: {currency: 'XBT', accountEquity: 0.002}}[u.searchParams.get('currency') ?? '']
                // (both kinds of margin account, or none of the faster kind: what is owed has its interest in it)
                : at(/v3\/margin\/accounts/, u) ? (u.searchParams.get('queryType') === 'ALL' ? {debtRatio: '0.6', accounts: [
                    {currency: 'USDT', total: '500', available: '500', hold: '0', liability: '300.5', liabilityPrincipal: '300', liabilityInterest: '0.5'}]} : {accounts: []})
                    : at(/isolated\/accounts/, u) ? (u.searchParams.get('queryType') === 'ALL' ? {assets: [{symbol: 'BTC-USDT',
                        baseAsset: {currency: 'BTC', total: '0.1', liability: '0', liabilityPrincipal: '0', liabilityInterest: '0'},
                        quoteAsset: {currency: 'USDT', total: '100', liability: '50.5', liabilityPrincipal: '50', liabilityInterest: '0.5'}}]} : {assets: []})
                        // (earning, of two pages: what is being redeemed is in what is held; ETH staking's coin is in the balance)
                        : at(/earn\/hold-assets/, u) ? (u.searchParams.get('currentPage') === '1' ? {currentPage: 1, pageSize: 500, totalNum: 3, totalPage: 2, items: [
                            {currency: 'USDT', productCategory: 'DEMAND', holdAmount: '50', redeemingAmount: '0', status: 'LOCKED'},
                            {currency: 'ETH', productCategory: 'ETH2', holdAmount: '1', redeemingAmount: '0', status: 'LOCKED'}]}
                            : {currentPage: 2, pageSize: 500, totalNum: 3, totalPage: 2, items: [{currency: 'USDT', productCategory: 'STAKING', holdAmount: '10.5', redeemingAmount: '10.5', status: 'REDEEMING'}]})
                            : []}),
        [['USDT Futures', '105.5'], ['BTC Futures', '0.002'], ['USDT Margin', '199.5'], ['BTC Isolated Margin', '0.1'], ['USDT Isolated Margin', '49.5'],
            ['USDT Earn', '60.5']]],
        // (equity: the balance and what open positions gain or lose; an account not opened: none)
        ['gate', (u) => (at(/account\/detail/, u) ? {key: {mode: 1}} : at(/unified_mode/, u) ? {mode: 'classic', settings: {}} : at(/futures\/usdt\/accounts/, u) ? {currency: 'USDT', total: '100', unrealised_pnl: '-12.5', available: '80'}
            : at(/futures\/btc\/accounts/, u) ? json({label: 'USER_NOT_FOUND', message: 'please transfer funds first to create futures account'}, 400)
                : at(/margin\/accounts/, u) ? [{currency_pair: 'BTC_USDT', base: {currency: 'BTC', available: '0.1', locked: '0', borrowed: '0', interest: '0'},
                    quote: {currency: 'USDT', available: '300', locked: '20', borrowed: '200', interest: '0.3'}}]
                    // (Simple Earn, what is lent in its amount: a full page of 100, then one not full)
                    : at(/earn\/uni\/lends/, u) ? (u.searchParams.get('page') === '1'
                        ? [{currency: 'USDT', amount: '200', current_amount: '200', lent_amount: '150', frozen_amount: '0'}, ...Array(99).fill({currency: 'BTC', amount: '0.001'})]
                        : u.searchParams.get('page') === '2' ? [{currency: 'BTC', amount: '0.001'}] : [{currency: 'ETH', amount: '1'}])
                        : []),
        [['USDT Futures', '87.5'], ['BTC Isolated Margin', '0.1'], ['USDT Isolated Margin', '119.7'], ['USDT Earn', '200'], ['BTC Earn', '0.1']]],
        ['mexc', (u) => (at(/private\/account\/assets/, u) ? {success: true, code: 0, data: [{currency: 'USDT', equity: 250.75, cashBalance: 240}, {currency: 'BTC', equity: 0}]}
            : at(/v3\/account$/, u) ? {balances: []} : []),
        [['USDT Futures', '250.75']], ['USDT', 'BTC']],
        ['bingx', (u) => ({code: 0, data: at(/swap\/v3\/user\/balance/, u) ? [{asset: 'USDT', balance: '194.8212', equity: '196.7431', unrealizedProfit: '1.9219'}]
            : at(/cswap\/v1\/user\/balance/, u) ? [{asset: 'SOL', balance: '0.35707951', equity: '0.35791051', unrealizedProfit: '0.00083099'}]
                : {balances: [], symbols: []}}),
        [['USDT Futures', '196.7431'], ['SOL Coin Futures', '0.35791051']]],
        // (margin: what is lent and its interest are rows below zero; what may be borrowed or moved out isn't held)
        ['htx', (u) => (at(/v5\/account\/balance/, u) ? {code: 200, data: {equity: '174.25', details: [{currency: 'USDT', equity: '174.25', available: '170'}]}}
            : at(/swap_account_info/, u) ? {status: 'ok', data: [{symbol: 'BTC', margin_balance: 0.05, margin_available: 0.01}]}
                : at(/contract_account_info/, u) ? {status: 'ok', data: [{symbol: 'ETH', margin_balance: 1.2}]}
                    : at(/cross-margin\/accounts\/balance/, u) ? {status: 'ok', data: {list: [
                        {currency: 'usdt', type: 'trade', balance: '100'}, {currency: 'usdt', type: 'loan-available', balance: '200'},
                        {currency: 'btc', type: 'trade', balance: '1.5'}, {currency: 'btc', type: 'frozen', balance: '0.1'}, {currency: 'btc', type: 'loan', balance: '-0.433'},
                        {currency: 'btc', type: 'interest', balance: '-0.000533'}, {currency: 'btc', type: 'transfer-out-available', balance: '1.1'}]}}
                        : at(/v1\/margin\/accounts\/balance/, u) ? {status: 'ok', data: [
                            {symbol: 'btcusdt', list: [{currency: 'btc', type: 'trade', balance: '0.5'}, {currency: 'btc', type: 'loan', balance: '-0.2'},
                                {currency: 'btc', type: 'interest', balance: '-0.001'}, {currency: 'usdt', type: 'trade', balance: '10'}]},
                            {symbol: 'ethusdt', list: [{currency: 'usdt', type: 'trade', balance: '5'}, {currency: 'usdt', type: 'frozen', balance: '1'}]}]}
                            : at(/account\/accounts$/, u) ? {status: 'ok', data: [{id: 1, type: 'spot', state: 'working'}]}
                                : {status: 'ok', data: at(/accounts\/1\/balance/, u) ? {list: []} : []}),
        [['USDT Futures', '174.25'], ['BTC Coin Futures', '0.05'], ['ETH Coin Delivery', '1.2'], ['USDT Margin', '100'], ['BTC Margin', '1.166467'],
            ['BTC Isolated Margin', '0.299'], ['USDT Isolated Margin', '16']], ['usdt', 'btc', 'eth']],
        // (the balance only)
        ['phemex', (u) => ({code: 0, data: at(/g-accounts\/accountPositions/, u) ? {account: {accountBalanceRv: '1000.5', totalUsedBalanceRv: '10', currency: 'USDT'}, positions: []} : []}),
        [['USDT Futures', '1000.5']], ['USDT']],
        ['xt', (u) => (at(/balance\/list/, u) ? {returnCode: 0, msgInfo: 'success', result: [u.hostname.startsWith('dapi')
            ? {coin: 'btc', walletBalance: '0.01', availableBalance: '0.01', openOrderMarginFrozen: '0', isolatedMargin: '0', crossedMargin: '0'}
            : {coin: 'usdt', walletBalance: '300.5', availableBalance: '300', openOrderMarginFrozen: '0', isolatedMargin: '0', crossedMargin: '0.5'}]}
            : {rc: 0, mc: 'SUCCESS', ma: [], result: {assets: []}}),
        [['USDT Futures', '300.5'], ['BTC Coin Futures', '0.01']]],
        ['bitrue', (u) => (at(/fapi\/v2\/account/, u) ? {code: '0', msg: 'Success', data: {account: [{marginCoin: 'USDT', accountNormal: 1000, accountLock: 2, unrealizedAmount: 10.5, totalEquity: 1012.5}]}}
            : {balances: []}),
        [['USDT Futures', '1012.5']]],
        ['poloniex', (u) => (at(/v3\/account\/balance/, u) ? {code: '200', msg: '', data: {eq: '9.98571622', upl: '0.5', details: [{ccy: 'USDT', eq: '9.98571622', avail: '9.48571622', upl: '0.5'}]}}
            : []),
        [['USDT Futures', '9.98571622']], ['USDT']],
        ['digifinex', (u) => ({code: 0, data: at(/swap\/v2\/account\/balance/, u) ? [{currency: 'USDT', equity: '100.25', avail_balance: '90', unrealized_pnl: '0.25'}] : [], list: []}),
        [['USDT Futures', '100.25']]],
        ['toobit', (u) => (at(/futures\/balance/, u) ? [{asset: 'USDT', balance: '100', availableBalance: '95', positionMargin: '5', crossUnRealizedPnl: '-2.5'}] : {balances: []}),
        [['USDT Futures', '97.5']]],
        // (as its API describes it: what open positions gain or lose beside the balance)
        ['weex', (u) => (at(/capi\/v3\/account\/balance/, u) ? [{asset: 'USDT', balance: '100', availableBalance: '95', frozen: '5', unrealizePnl: '-2.5'}]
            : at(/api\/v3\/account/, u) ? {accountType: 'SPOT', balances: [{asset: 'BTC', free: '0.5', locked: '0.25'}]} : []),
        [['BTC SPOT', '0.75'], ['USDT Futures', '97.5']]],
        // (one address for both, by the kind asked: the balance alone)
        ['deepcoin', (u) => ({code: '0', msg: '', data: at(/account\/balances/, u) ? (u.searchParams.get('instType') === 'SWAP'
            ? [{ccy: 'USDT', bal: '100.25', frozenBal: '10', availBal: '90.25'}] : [{ccy: 'BTC', bal: '0.5', frozenBal: '0', availBal: '0.5'}]) : []}),
        [['BTC SPOT', '0.5'], ['USDT Futures', '100.25']]],
        // (as its documentation names the coin)
        ['toobit', (u) => (at(/futures\/balance/, u) ? [{coin: 'USDT', balance: '100', availableBalance: '95', positionMargin: '5', crossUnRealizedPnl: '-2.5', coupon: '0'}] : {balances: []}),
        [['USDT Futures', '97.5']]],
        ['hashkey', (u) => (at(/futures\/balance/, u) ? [{asset: 'USDT', balance: '30.63364672', availableBalance: '28.85635534', positionMargin: '4.3421', orderMargin: '0', crossUnRealizedPnl: '2.5649'}]
            : {balances: []}),
        [['USDT Futures', '33.19854672']], ['USDT']],
        // (staked for a term; Auto Earn is in the balance)
        ['bitvavo', (u) => (at(/stakingBalance/, u) ? [{symbol: 'ETH', amount: '1.5'}] : at(/v2\/balance/, u) ? [{symbol: 'ETH', available: '0.5', inOrder: '0'}] : []),
        [['ETH SPOT', '0.5'], ['ETH Staking', '1.5']], ['ETH']],
        // (staked on chain: not what waits to be staked; one that earns as staked, in its own coin)
        ['cryptocom', (u) => ({code: 0, result: {data: at(/get-staking-position/, u) ? [
            {instrument_name: 'SOL.staked', underlying_inst_name: 'SOL', staked_quantity: '10', pending_staked_quantity: '2', pending_unstaked_quantity: '0', reward_eligible_quantity: '10'},
            {instrument_name: 'TSTON.staked', underlying_inst_name: 'TON', staked_quantity: '5', pending_staked_quantity: '0', pending_unstaked_quantity: '0', reward_eligible_quantity: '5'}]
            : at(/user-balance/, u) ? [{position_balances: [{instrument_name: 'SOL', quantity: '1'}]}] : []}}),
        [['SOL SPOT', '1'], ['SOL Staking', '10'], ['TSTON Staking', '5']], ['SOL', 'TSTON']],
        // (a coin its balance lists as staked is that coin there, and not read again; one it doesn't list is)
        ['cryptocom', (u) => ({code: 0, result: {data: at(/get-staking-position/, u) ? [{instrument_name: 'SOL.staked', staked_quantity: '10'},
            {instrument_name: 'TSTON.staked', staked_quantity: '5'}]
            : at(/user-balance/, u) ? [{position_balances: [{instrument_name: 'SOL', quantity: '1'}, {instrument_name: 'SOL.staked', quantity: '10'}]}] : []}}),
        [['SOL SPOT', '11'], ['TSTON Staking', '5']], ['SOL', 'TSTON']],
        // (one its balance lists with nothing isn't a sign of it there)
        ['cryptocom', (u) => ({code: 0, result: {data: at(/get-staking-position/, u) ? [{instrument_name: 'SOL.staked', staked_quantity: '10'}]
            : at(/user-balance/, u) ? [{position_balances: [{instrument_name: 'SOL', quantity: '1'}, {instrument_name: 'SOL.staked', quantity: '0'}]}] : []}}),
        [['SOL SPOT', '1'], ['SOL Staking', '10']], ['SOL']],
        // (the margin wallet's balance; what derivatives are traded with, BTCF0, is bitcoin)
        ['bitfinex', (u) => (at(/auth\/r\/wallets/, u) ? [['exchange', 'USD', 100, 0, 100], ['margin', 'USD', 500, 0, 400], ['margin', 'BTCF0', 0.1, 0, 0.1],
            ['margin', 'BTC', 0.2, 0, 0.2], ['funding', 'USD', 50, 0, 50]] : []),
        [['USD SPOT', '100'], ['USD Funding', '50'], ['USD Margin', '500'], ['BTC Margin', '0.3']], ['btc', 'usd']],
    ];

    it.each(CASES)('%s: each its own, with what is owed taken away', async (name, answer, is, known) => {
        if (known) {
            // (markets kept from another test are old: asked for again)
            vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 7 * 86_400_000);
            vi.spyOn((ccxt as any)[name].prototype, 'loadMarkets').mockImplementation(async function (this: any) {
                return this.setMarkets({}, Object.fromEntries(known.map((id) => [id.toUpperCase(), {id, code: id.toUpperCase(), valueScale: 8, precision: 0.00000001}])));
            });
        }
        const {success, error, accounts, result} = await askAtUrl(name, (url) => {
            const given = answer(url);
            return given instanceof Response ? given : json(given);
        });
        // (one not opened: none)
        expect([success, error ?? null, Object.entries(accounts ?? {}).filter(([, read]) => read !== 'ok' && read !== 'none'),
            (result ?? []).map((a) => [a.name, a.amount])]).toEqual([true, null, [], is]);
    });

    it.each([
        // (unified of now: ccxt finds only the older kind, by the keys' mode)
        ['multi_currency', {mode: 'multi_currency', settings: {}}, 1, []],
        // (one of the older kind, which ccxt reads as unified, though its mode may say classic)
        ['classic, of keys of the older unified kind', {mode: 'classic', settings: {}}, 2, []],
        ['the older kind, where these keys may not ask the mode', json({label: 'FORBIDDEN', message: 'Forbidden'}, 403), 2, []],
        ['classic, where these keys may not ask the mode', json({label: 'FORBIDDEN', message: 'Forbidden'}, 403), 1, ['/api/v4/futures/usdt/accounts', '/api/v4/futures/btc/accounts', '/api/v4/margin/accounts']],
    ] as const)("Gate's account of mode %s: its futures and margin are read apart only where it isn't unified", async (_, mode, keys, apartAsked) => {
        const asked: string[] = [];
        const {success, accounts} = await askAtUrl('gate', (u) => {
            asked.push(u.pathname);
            const given = /unified_mode/.test(u.pathname) ? mode : /account\/detail/.test(u.pathname) ? {key: {mode: keys}}
                : /unified\/accounts/.test(u.pathname) ? {balances: {USDT: {available: '50', freeze: '0'}}} : /futures\/\w+\/accounts/.test(u.pathname) ? {currency: 'USDT', total: '1'} : [];
            return given instanceof Response ? given : json(given);
        });
        expect([success, asked.filter((p) => /futures\/|margin\//.test(p)), asked.filter((p) => /unified_mode/.test(p)).length, Object.values(accounts ?? {})])
            .toEqual([true, apartAsked, 1, ['ok', 'ok', 'ok', 'ok']]);
    });

    it("Gate's mode not answered: its accounts read apart are no answer, asked again; the main one is read", async () => {
        const {success, accounts, result} = await askAtUrl('gate', (u) => (/unified_mode/.test(u.pathname) ? json({label: 'SERVER_ERROR', message: 'try again'}, 503)
            : json(/account\/detail/.test(u.pathname) ? {key: {mode: 1}} : /spot\/accounts/.test(u.pathname) ? [{currency: 'BTC', available: '1', locked: '0'}] : [])));
        expect([success, accounts, (result ?? []).map((a) => a.name)])
            .toEqual([true, {Futures: 'no-answer', 'BTC Futures': 'no-answer', 'Isolated Margin': 'no-answer', Earn: 'ok'}, ['BTC SPOT']]);
    });

    it("KuCoin's margin not enabled is no margin account, not keys that may not read it", async () => {
        const notEnabled = () => json({code: '101030', msg: "You haven't yet enabled the margin trading"}, 400);
        const {success, accounts} = await askAtUrl('kucoin', (u) => (/margin\/accounts|isolated\/accounts/.test(u.pathname) ? notEnabled()
            : json({code: '200000', data: /account\/mode/.test(u.pathname) ? {selfAccountMode: 'CLASSIC'} : /hf\/accounts\/opened/.test(u.pathname) ? false
                : /account-overview/.test(u.pathname) ? {currency: 'USDT', accountEquity: 0} : []})));
        expect([success, accounts?.Margin, accounts?.['Isolated Margin']]).toEqual([true, 'none', 'none']);
    });

    it("KuCoin's earning is asked of its account as the rest are: a page for an answer is none, and not an account with nothing in it", async () => {
        const {success, accounts} = await askAtUrl('kucoin', (u) => (/earn\/hold-assets/.test(u.pathname)
            ? new Response('<html><body>Service unavailable</body></html>', {status: 200, headers: {'Content-Type': 'text/html'}})
            : json({code: '200000', data: /account\/mode/.test(u.pathname) ? {selfAccountMode: 'CLASSIC'} : /hf\/accounts\/opened/.test(u.pathname) ? false
                : /account-overview/.test(u.pathname) ? {currency: 'USDT', accountEquity: 0} : /margin\/accounts/.test(u.pathname) ? {accounts: []}
                    : /isolated\/accounts/.test(u.pathname) ? {assets: []} : []})));
        expect([success, accounts?.Margin, accounts?.Earn]).toEqual([true, 'ok', 'no-answer']);
    });

    it.each([
        ['a page after the first without rows', (page: number) => (page === 1 ? {currentPage: 1, totalPage: 2, items: [{currency: 'USDT', holdAmount: '50'}]} : {})],
        ['a first page without rows', () => ({})],
        ['more pages than are read', (page: number) => ({currentPage: page, totalPage: 99, items: [{currency: 'USDT', holdAmount: '1'}]})],
    ])("KuCoin's earning with %s isn't read: it would be short of them", async (_, earn) => {
        const {success, accounts, result} = await askAtUrl('kucoin', (u) => json({code: '200000', data: /earn\/hold-assets/.test(u.pathname)
            ? earn(Number(u.searchParams.get('currentPage'))) : /account\/mode/.test(u.pathname) ? {selfAccountMode: 'CLASSIC'}
                : /hf\/accounts\/opened/.test(u.pathname) ? false : /account-overview/.test(u.pathname) ? {currency: 'USDT', accountEquity: 0}
                    : /margin\/accounts/.test(u.pathname) ? {accounts: []} : /isolated\/accounts/.test(u.pathname) ? {assets: []} : []}));
        expect([success, accounts?.Earn, (result ?? []).filter((a) => / Earn$/.test(a.name))]).toEqual([true, 'failed', []]);
    });

    it('an account whose own answer is about the keys, in words ccxt doesn\'t know, is one these keys may not read', async () => {
        const {success, accounts} = await askAtUrl('bitget', (u) => (/margin\/crossed/.test(u.pathname) ? json({code: '49999', msg: 'apikey permission is not enough'}, 400)
            // (a classic account: the unified one's settings aren't there)
            : /v3\/account\/settings/.test(u.pathname) ? json({code: '40085', msg: 'not a unified account'}, 400) : json({code: '00000', data: []})));
        expect([success, accounts?.Margin, accounts?.['Isolated Margin']]).toEqual([true, 'refused', 'ok']);
    });

    it("KuCoin's margin not enabled is told by the answer of its own question only", async () => {
        const isolated = exchangeAccounts('kucoin').find((a) => a.title === 'Isolated Margin')!.ask as (i: unknown, c: unknown) => Promise<unknown>;
        // (another's answer kept by ccxt as the last; this question got none)
        const unanswered = {options: {}, last_http_response: '{"code":"101030"}', privateGetIsolatedAccounts: () => Promise.reject(new ccxt.RequestTimeout('kucoin timed out'))};
        await expect(isolated(unanswered, ccxt)).rejects.toBeInstanceOf(ccxt.RequestTimeout);
        const said = new ccxt.PermissionDenied('kucoin {"code":"101030"}');
        told(said, '{"code":"101030","msg":"You haven\'t yet enabled the margin trading"}');
        await expect(isolated({options: {}, privateGetIsolatedAccounts: () => Promise.reject(said)}, ccxt)).rejects.toBeInstanceOf(ccxt.AccountNotEnabled);
    });

    it('an account whose answer says no is not read, and keeps what it had; the others are read', async () => {
        const [, answer, , known] = CASES.find(([name]) => name === 'htx')!;
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 7 * 86_400_000);
        vi.spyOn((ccxt as any).htx.prototype, 'loadMarkets').mockImplementation(async function (this: any) {
            return this.setMarkets({}, Object.fromEntries(known!.map((id) => [id.toUpperCase(), {id, code: id.toUpperCase(), valueScale: 8, precision: 0.00000001}])));
        });
        // (a code ccxt doesn't know of, and no `status`)
        const {success, accounts, result} = await askAtUrl('htx', (url) => json(/v5\/account\/balance/.test(url.pathname)
            ? {code: 4002, message: 'something new', data: null} : answer(url)));
        expect([success, accounts?.Futures, (result ?? []).some((a) => a.name === 'USDT Futures'), (result ?? []).some((a) => a.name === 'BTC Coin Futures')])
            .toEqual([true, 'failed', false, true]);
    });

    it('a main account whose answer says no is a failure, not an empty account', async () => {
        vi.spyOn((ccxt as any).woo.prototype, 'loadMarkets').mockImplementation(async function (this: any) {
            Object.assign(this, {markets: {}, markets_by_id: {}, currencies: {}, currencies_by_id: {}});
        });
        const {success} = await askAtUrl('woo', () => json({success: false, code: -1999, message: 'something new'}));
        expect(success).toBe(false);
    });

    it.each([
        ['bitget', (u: URL) => ({code: '00000', data: /v3\/account\/(settings|assets)/.test(u.pathname) ? {assets: [{coin: 'USDT', equity: '50', available: '50', locked: '0'}]} : []})],
        ['kucoin', (u: URL) => ({code: '200000', data: /account\/mode/.test(u.pathname) ? {selfAccountMode: 'UNIFIED'} : /hf\/accounts\/opened/.test(u.pathname) ? false
            : /account\/balance/.test(u.pathname) ? {accountType: 'UNIFIED', accounts: [{currencies: [{currency: 'USDT', equity: '50', balance: '50', available: '50', hold: '0', liability: '0'}]}]} : []})],
        ['gate', (u: URL) => (/account\/detail/.test(u.pathname) ? {key: {mode: 2}} : /unified\/accounts/.test(u.pathname) ? {balances: {USDT: {available: '50', freeze: '0'}}} : [])],
    ] as const)('%s: where the account is unified, has its futures and margin in it: they are not asked apart', async (name, answer) => {
        const asked: string[] = [];
        const {success, result} = await askAtUrl(name, (url) => {
            asked.push(url.pathname);
            return json(answer(url));
        });
        expect([success, asked.filter((p) => /mix\/|margin|account-overview|futures\//.test(p))]).toEqual([true, []]);
        expect((result ?? []).map((a) => a.currency)).toContain('USDT');
    });
});

describe("BloFin's accounts", () => {
    const held = (currency: string, balance: string) => ({currency, balance, available: balance, frozen: '0'});
    const blofin = (level: unknown, asked: string[] = []) => askAtUrl('blofin', (url) => {
        const type = url.searchParams.get('accountType') ?? url.searchParams.get('productType');
        asked.push(type ?? url.pathname);
        if (/account\/config/.test(url.pathname)) return json({code: '0', msg: 'success', data: level === undefined ? {} : {accountLevel: level}});
        // (futures: with what open positions gain or lose, `equity`, beside `balance`)
        const futures = (currency: string, equity: string) => json({code: '0', msg: 'success', data: {ts: '1', details: [{currency, equity, balance: '1', available: '1'}]}});
        if (/account\/balance/.test(url.pathname)) return type === 'USDC-FUTURES' ? futures('USDC', '3') : type === 'COIN-FUTURES' ? futures('BTC', '0.5') : futures('USDT', '12.5');
        const coins: Record<string, unknown[]> = {funding: [held('BTC', '1')], spot: [held('ETH', '2')], usdc_contract: [held('USDC', '9')],
            inverse_contract: [held('BTC', '9')], copy_trading: [held('USDT', '4')], earn: [held('USDT', '5')]};
        return json({code: '0', msg: 'success', data: /asset\/balances/.test(url.pathname) ? coins[type ?? ''] ?? [] : []});
    });

    it('has the futures one as the main, and spot and the other futures apart where the account is not unified', async () => {
        const {success, result, accounts} = await blofin('0');
        expect(success).toBe(true);
        expect(new Set(Object.values(accounts ?? {}))).toEqual(new Set(['ok']));
        expect((result ?? []).map((a) => [a.name, a.amount])).toEqual([['USDT Futures', '12.5'], ['BTC Funding', '1'], ['ETH Spot', '2'],
            ['USDC USDC Futures', '3'], ['BTC Inverse Futures', '0.5'], ['USDT Copy Trading', '4'], ['USDT Earn', '5']]);
    });

    it.each([['1'], ['2'], ['3'], [undefined]])('where it is unified (level %s), has its futures one only: spot and the rest of futures are in it', async (level) => {
        const asked: string[] = [];
        const {result, accounts} = await blofin(level, asked);
        expect(accounts).toEqual({Funding: 'ok', Spot: 'ok', 'USDC Futures': 'ok', 'Inverse Futures': 'ok', 'Copy Trading': 'ok', Earn: 'ok'});
        expect((result ?? []).map((a) => a.name)).toEqual(['USDT Futures', 'BTC Funding', 'USDT Copy Trading', 'USDT Earn']);
        expect(asked.filter((type) => ['spot', 'USDC-FUTURES', 'COIN-FUTURES'].includes(type))).toEqual([]);
        expect(asked.filter((p) => /account\/config/.test(p))).toHaveLength(1);
    });
});
