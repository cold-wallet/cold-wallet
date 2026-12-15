// @vitest-environment node
// Binance as the app asks it: its library → the app's side of the proxy → the proxy as it is → `binance`.
import {createProxy} from '../../../../proxy/handler';
import {CCXT_PROXY_BUSY} from '../ccxt/ccxtErrors';
import {ProxyError} from '../ccxt/exchangeProxy';
import binanceApiClient, {type AccountInfo, type BinanceSection, CORE_SECTIONS, HEAVY_SECTIONS} from './binanceApiClient';
import {ANSWER_MS} from '../answerTime';
import {binanceFailKind, binanceRefusal} from './binanceErrors';

const {createHmac} = process.getBuiltinModule('node:crypto');
const PAGE = 'https://wallet.test';
const PROXY = 'https://proxy.test/';
const ALL = [...CORE_SECTIONS, ...HEAVY_SECTIONS];
const DIRECT: BinanceSection[] = ['futuresUsdM', 'futuresCoinM'];

interface Sent { url: URL, method: string, headers: Record<string, string>, direct: boolean }
let sent: Sent[] = [];
let binance: (asked: Sent) => Response;
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', ...headers}});
const refusal = (code: number, status: number) => () => json({code, msg: 'no'}, status);

beforeEach(() => {
    vi.stubGlobal('window', {location: {hostname: 'wallet.test'}});
    vi.stubGlobal('navigator', {onLine: true});
    vi.stubEnv('VITE_EXCHANGE_PROXY', PROXY);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    sent = [];
    const ask = (direct: boolean) => async (url: string, init: any) => {
        const one = {url: new URL(url), method: init.method, headers: init.headers, direct};
        sent.push(one);
        return binance(one);
    };
    const proxy = createProxy({allowed: (origin) => origin === PAGE, fetch: ask(false) as unknown as typeof fetch});
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        if (url !== PROXY) return ask(true)(url, init);
        const answer = await proxy({method: init.method!, origin: PAGE, ip: '1.1.1.1', body: String(init.body)});
        return new Response(new Uint8Array(answer.body), {status: answer.status, headers: answer.headers});
    });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

/** What came of each section: how many balances, or the error. */
async function load(sections: BinanceSection[] = ALL) {
    const came: Partial<Record<BinanceSection, unknown>> = {};
    await binanceApiClient.getUserInfoAsync('made-up-key', 'made-up-secret', {}, null, new Set(sections),
        (section, info, error) => { came[section] = error ?? (section === 'spot' ? info.account?.balances : info[section as keyof AccountInfo] as unknown[])?.length; },
        {known: () => ({odd: {}, at: Date.now()}), save: () => undefined});
    return came;
}

const ANSWERS: Record<string, unknown> = {
    '/api/v3/account': {accountType: 'SPOT', balances: [{asset: 'BTC', free: '1', locked: '0'}]},
    '/sapi/v1/margin/isolated/account': {assets: []},
    '/sapi/v1/margin/account': {userAssets: []},
    '/fapi/v2/balance': [], '/dapi/v1/balance': [],
    '/sapi/v1/asset/get-funding-asset': [{asset: 'ETH', free: '2', locked: '0', freeze: '0', withdrawing: '0'}],
    '/sapi/v1/staking/position': [{asset: 'SOL', amount: '3'}],
    '/sapi/v1/simple-earn/locked/position': {rows: [], total: 0},
    '/sapi/v1/simple-earn/flexible/position': {rows: [{asset: 'USDT', totalAmount: '4', latestAnnualPercentageRate: '0.1', productId: 'U'}], total: 1},
};

it('balances are asked through the proxy, the futures directly; each is signed, and the secret is in none', async () => {
    binance = ({url}) => json(ANSWERS[url.pathname] ?? {code: -1, msg: url.pathname}, ANSWERS[url.pathname] ? 200 : 404);
    expect(await load()).toEqual({
        spot: 1, marginIsolated: 0, marginCross: 0, futuresUsdM: 0, futuresCoinM: 0, funding: 1,
        lockedDeFiStaking: 1, flexibleDefiStaking: 1, savingsFixed: 0, savingsFlexible: 1,
    });
    expect(sent.filter((s) => s.direct).map((s) => s.url.hostname)).toEqual(['fapi.binance.com', 'dapi.binance.com']);
    expect(sent.filter((s) => !s.direct)).toHaveLength(8);
    for (const {url, headers, direct, method} of sent) {
        if (!direct) expect(url.hostname).toBe('api.binance.com');
        expect(method).toBe(url.pathname.endsWith('get-funding-asset') ? 'POST' : 'GET');
        expect(headers).toMatchObject({'X-MBX-APIKEY': 'made-up-key'});
        const [query, signature] = url.search.slice(1).split('&signature=');
        expect(signature).toBe(createHmac('sha256', 'made-up-secret').update(query).digest('hex'));
        expect(JSON.stringify([url.href, headers])).not.toContain('made-up-secret');
    }
    expect(sent.filter((s) => s.url.pathname === '/sapi/v1/staking/position').map((s) => s.url.searchParams.get('product'))).toEqual(['L_DEFI', 'F_DEFI']);
});

it('a refusal is a refusal in every section: none reads as an empty account', async () => {
    binance = refusal(-2015, 401);
    const came = await load();
    expect(Object.keys(came)).toEqual(ALL);
    for (const section of ALL) expect([section, binanceFailKind(section, came[section])]).toEqual([section, section === 'spot' ? 'fatal' : 'unavailable']);
    expect(binanceRefusal(came.spot)).toBe('rejected');
    // each was asked once: asking again wouldn't change it
    expect(sent).toHaveLength(ALL.length);
});

it.each([['savingsFixed'], ['savingsFlexible']] as BinanceSection[][])('%s: an answer that isn\'t a list of positions is a failure, not an empty one', async (section) => {
    binance = () => json({code: -2015, msg: 'no'}); // (with a status that says it is fine)
    expect(binanceFailKind(section, (await load([section]))[section])).toBe('retry');
});

it.each([
    ['too many requests', refusal(-1003, 429), 'proxy-busy'],
    ['an address banned', refusal(-1003, 418), 'proxy-busy'],
    ['Binance failing, in its own words', refusal(-1001, 500), 'no-answer'],
    ['Binance failing, with a code it may use for anything', refusal(-2015, 503), 'no-answer'],
    ['Binance failing, with a page', () => new Response('<html>', {status: 502}), 'no-answer'],
    ['the address turned away before Binance', () => new Response('<html>', {status: 403}), 'no-answer'],
    ['a place Binance does not serve', () => json({code: 0, msg: 'restricted location'}, 451), 'no-answer'],
    ['the time of this device', refusal(-1021, 400), 'clock'],
    ['Binance failing, with a status that blames the request', refusal(-3000, 400), 'no-answer'],
    ['an address Binance turned away in its own words', refusal(-1011, 403), 'proxy-failed'],
    ['a service taken away', refusal(-1016, 400), 'no-answer'],
    ['keys it does not know', refusal(-2008, 400), 'rejected'],
    ['a wrong secret', refusal(-1022, 400), 'rejected'],
])('%s', async (_what, answer, why) => {
    binance = answer;
    const {spot} = await load(['spot']);
    expect(binanceRefusal(spot)).toBe(why);
    expect(binanceFailKind('spot', spot)).toBe(why === 'rejected' ? 'fatal' : 'retry');
    expect((spot as Error).message).not.toContain('<');
});

it.each([[-3000, 'retry'], [-1011, 'retry'], [-1016, 'unavailable']])('%i on another section: %s', async (code, kind) => {
    binance = refusal(code, 400);
    const came = await load(['funding', 'lockedDeFiStaking']);
    expect(Object.entries(came).map(([section, e]) => binanceFailKind(section as BinanceSection, e))).toEqual([kind, kind]);
});

it.each([['never comes', true], ['stops halfway', false]])('an answer that %s is given up in time, and the rest is asked', async (_what, atOnce) => {
    // (the first two given up at once, as if their time ran out; the rest keep theirs)
    const given: number[] = [];
    const timer = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => {
        if (ms !== ANSWER_MS) return timer(run, ms);
        given.push(ms);
        return timer(run, given.length <= 2 ? 10 : ms);
    }) as typeof setTimeout);
    const answer = globalThis.fetch;
    let asked = 0;
    binance = ({url}) => json(ANSWERS[url.pathname]);
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
        if (++asked > 2) return answer(url, init);
        const failed = new Promise<never>((_, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('browser words', 'TimeoutError'))); });
        if (init.signal!.aborted) return Promise.reject(new DOMException('browser words', 'TimeoutError'));
        return atOnce ? failed : Promise.resolve(new Response(new ReadableStream({start: (c) => { failed.catch((e) => c.error(e)); }}), {headers: {'x-exchange-status': '200'}}));
    });
    // (spot goes through the proxy, the futures don't)
    const came = await load(['spot', 'futuresUsdM', 'funding']);
    expect(given).toEqual([ANSWER_MS, ANSWER_MS, ANSWER_MS]);
    for (const section of ['spot', 'futuresUsdM'] as BinanceSection[]) {
        expect((came[section] as Error).message).toBe('no answer in time');
        expect(binanceFailKind(section, came[section])).toBe('retry');
    }
    expect(binanceRefusal(came.spot)).toBe('no-answer');
    expect(came.funding).toBe(1);
});

it('staking says of the clock what the rest says', async () => {
    binance = refusal(-1021, 400);
    const came = await load(HEAVY_SECTIONS);
    for (const section of HEAVY_SECTIONS) expect([section, binanceFailKind(section, came[section])]).toEqual([section, 'retry']);
});

it('once Binance asks to wait, it is asked no more; the futures, asked from here, still are', async () => {
    binance = ({direct}) => (direct ? json([]) : json({code: -1003, msg: 'no'}, 429, {'retry-after': '30'}));
    const came = await load();
    expect(sent.map((s) => s.url.pathname)).toEqual(['/api/v3/account', '/fapi/v2/balance', '/dapi/v1/balance']);
    for (const section of ALL) expect(DIRECT.includes(section) ? came[section] : binanceFailKind(section, came[section])).toBe(DIRECT.includes(section) ? 0 : 'retry');
});

it('our proxy failing or too busy says nothing of the keys, and which it was', async () => {
    const failing = async (answer: () => Promise<Response>) => {
        vi.stubGlobal('fetch', answer);
        return (await load(['spot'])).spot;
    };
    const broken = await failing(async () => { throw new TypeError('Failed to fetch'); });
    const busy = await failing(async () => json({error: 'too many requests'}, 429));
    const silent = await failing(async () => json({error: 'no answer from the exchange in time'}, 504));
    expect([broken, busy, silent].map(binanceRefusal)).toEqual(['proxy-failed', 'proxy-busy', 'no-answer']);
    expect([broken, busy, silent].map((e) => binanceFailKind('spot', e))).toEqual(['retry', 'retry', 'retry']);
    expect(binanceFailKind('funding', new ProxyError('x', CCXT_PROXY_BUSY))).toBe('retry');
});
