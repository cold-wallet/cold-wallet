// @vitest-environment node
import { createProxy, type ProxyRequest, STATUS_HEADER } from './handler';

const PAGE = 'https://wallet.test';
const ASKED = 'https://api.kraken.com/0/private/Balance?a=%2F+x%20y';

/** the exchange's answer, and what it was asked */
const exchange = vi.fn<[string, RequestInit], Promise<Response>>();
let time = 0;
const start = () => createProxy({ allowed: (o) => o === PAGE, fetch: exchange as unknown as typeof fetch, now: () => time });
const request = (asked: unknown, more: Partial<ProxyRequest> = {}): ProxyRequest =>
  ({ method: 'POST', origin: PAGE, ip: '1.1.1.1', userAgent: 'Browser/1', body: JSON.stringify(asked), ...more });
const balance = (key = 'k') => ({ url: ASKED, method: 'POST', headers: { 'API-Key': key, 'API-Sign': 's' }, body: 'nonce=1' });

beforeEach(() => {
  time = 1_000_000;
  exchange.mockReset().mockImplementation(async () =>
    new Response('{"error":[]}', { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'a=1' } }));
});

it('passes a request on letter for letter, and the answer back with its status', async () => {
  exchange.mockResolvedValueOnce(new Response('{"no":1}', { status: 418, headers: { 'content-type': 'application/json', 'set-cookie': 'a=1' } }));
  const answer = await start()(request({ ...balance(), headers: {
    'API-Key': 'k', Authorization: 'Bearer t', Cookie: 'c', Origin: 'https://other.test', 'X-Forwarded-For': '2.2.2.2', 'user-agent': 'Other' } }));
  expect(exchange).toHaveBeenCalledTimes(1);
  const [url, sent] = exchange.mock.calls[0];
  expect(url).toBe(ASKED);
  expect(sent).toMatchObject({ method: 'POST', body: 'nonce=1', redirect: 'manual' });
  expect(sent.headers).toEqual({ 'API-Key': 'k', Authorization: 'Bearer t', 'user-agent': 'Browser/1' });
  expect(answer.status).toBe(200);
  expect(answer.body.toString()).toBe('{"no":1}');
  expect(answer.headers).toEqual({
    [STATUS_HEADER]: '418', 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin',
    'x-content-type-options': 'nosniff', 'access-control-allow-origin': PAGE, 'access-control-expose-headers': STATUS_HEADER,
  });
});

it.each([undefined, '', 'null', 'https://other.test', `${PAGE}.other.test`, 'http://wallet.test'])('asks nothing for another page: %s', async (origin) => {
  for (const method of ['POST', 'OPTIONS', 'GET']) {
    const answer = await start()(request(balance(), { origin, method }));
    expect(answer.status).toBe(403);
    expect(answer.headers).not.toHaveProperty('access-control-allow-origin');
  }
  expect(exchange).not.toHaveBeenCalled();
});

it('lets our page send, and tells the browser to remember that', async () => {
  const { status, headers } = await start()(request('', { method: 'OPTIONS', body: '' }));
  expect(status).toBe(204);
  expect(headers).toMatchObject({
    'access-control-allow-origin': PAGE, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type',
    'access-control-max-age': '7200',
  });
  expect(exchange).not.toHaveBeenCalled();
});

it.each([
  'http://api.kraken.com/', 'https://api.kraken.com:8443/', 'https://user:pass@api.kraken.com/', 'https://api.kraken.com.other.test/',
  'https://other.test/?https://api.kraken.com/', 'https://api.kraken.com@other.test/', 'https://169.254.169.254/latest/meta-data', 'file:///etc/passwd',
])('asks no other address: %s', async (url) => {
  expect((await start()(request({ ...balance(), url }))).status).toBe(403);
  expect(exchange).not.toHaveBeenCalled();
});

it.each([
  null, [], 'text', {}, { ...balance(), url: '/relative' }, { ...balance(), method: 'DELETE' }, { ...balance(), method: 'GET' }, { ...balance(), body: { a: 1 } },
  { ...balance(), headers: { 'API-Key': 1 } }, { ...balance(), headers: { 'bad name': 'a' } }, { ...balance(), headers: { a: 'ключ' } }, { ...balance(), headers: { a: 'b\r\nc: d' } },
])('turns down what is no request to an exchange: %j', async (asked) => {
  expect((await start()(request(asked))).status).toBe(400);
  expect(exchange).not.toHaveBeenCalled();
});

it('turns down a request that is no JSON, too long, or not a POST', async () => {
  const proxy = start();
  expect((await proxy(request('', { body: '{' }))).status).toBe(400);
  expect((await proxy(request({ ...balance(), body: 'x'.repeat(70_000) }))).status).toBe(413);
  expect((await proxy(request(balance(), { method: 'GET' }))).status).toBe(405);
  expect(exchange).not.toHaveBeenCalled();
});

it('an answer that leads elsewhere, is too long or never came is a failure of its own: it says why, and tells no keys', async () => {
  const proxy = start();
  const huge = new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(4 * 1024 * 1024)) });
  const elsewhere = (location?: string) => async () => new Response(null, { status: 302, headers: location ? { location } : {} });
  const failed = (cause?: object) => async () => { throw Object.assign(new TypeError(`could not reach ${ASKED} with SECRET`), { cause }); };
  const late = async () => { throw new DOMException(`SECRET`, 'TimeoutError'); };
  for (const [answer, code, why] of [
    [elsewhere('https://user:SECRET@other.test/a?key=SECRET'), 502, 'the exchange redirects: 302 to other.test'],
    [elsewhere('/login?key=SECRET'), 502, 'the exchange redirects: 302 to api.kraken.com'],
    [elsewhere(), 502, 'the exchange redirects: 302 to nowhere'],
    [async () => new Response(huge), 502, 'the answer is too long'],
    [failed({ code: 'ENOTFOUND', message: 'SECRET' }), 502, 'no answer from the exchange (ENOTFOUND)'],
    [failed({ code: 'https://a.test/?key=SECRET' }), 502, 'no answer from the exchange'],
    [failed(), 502, 'no answer from the exchange'],
    [late, 504, 'no answer from the exchange in time'],
  ] as [() => Promise<Response>, number, string][]) {
    exchange.mockImplementationOnce(answer);
    const { status, headers, body } = await proxy(request(balance()));
    expect(status).toBe(code);
    expect(headers).not.toHaveProperty(STATUS_HEADER);
    // (the page may read it all the same)
    expect(headers).toHaveProperty('access-control-allow-origin', PAGE);
    expect(JSON.parse(body.toString())).toEqual({ error: why });
  }
});

it('writes nothing to the log', async () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name));
  const proxy = start();
  await proxy(request(balance()));
  exchange.mockRejectedValueOnce(new Error('x'));
  await proxy(request(balance()));
  await proxy(request(balance(), { origin: 'https://other.test' }));
  spies.forEach((spy) => { expect(spy).not.toHaveBeenCalled(); spy.mockRestore(); });
});

it('an address that asks too often waits; others are not held up', async () => {
  const proxy = start();
  const ask = async (ip: string) => (await proxy(request(balance(), { ip }))).status;
  for (let i = 0; i < 200; i++) expect(await ask('1.1.1.1')).toBe(200);
  expect(await ask('1.1.1.1')).toBe(429);
  expect(await ask('2.2.2.2')).toBe(200);
  time += 1_000;
  expect([await ask('1.1.1.1'), await ask('1.1.1.1'), await ask('1.1.1.1'), await ask('1.1.1.1')]).toEqual([200, 200, 200, 429]);
});

describe("a key Kraken doesn't know", () => {
  const refusal = () => new Response('{"error":["EAPI:Invalid key"]}', { headers: { 'content-type': 'application/json' } });

  it('is sent three times, then not for 20 minutes: the answer is the same', async () => {
    const proxy = start();
    exchange.mockImplementation(async () => refusal());
    for (let i = 0; i < 5; i++) {
      const answer = await proxy(request(balance('gone')));
      expect([answer.status, answer.headers[STATUS_HEADER], answer.body.toString()]).toEqual([200, '200', '{"error":["EAPI:Invalid key"]}']);
    }
    expect(exchange).toHaveBeenCalledTimes(3);
    // another key is asked about
    await proxy(request(balance('other')));
    expect(exchange).toHaveBeenCalledTimes(4);
    // later once more, and then not again for as long
    time += 20 * 60_000;
    await proxy(request(balance('gone')));
    await proxy(request(balance('gone')));
    expect(exchange).toHaveBeenCalledTimes(5);
  });

  it('an address that sends many of them waits with any key for Kraken; others are not held up', async () => {
    const proxy = start();
    exchange.mockImplementation(async () => refusal());
    for (let i = 0; i < 9; i++) expect((await proxy(request(balance(`gone ${i}`)))).status).toBe(200);
    expect((await proxy(request(balance('right')))).status).toBe(429);
    expect(exchange).toHaveBeenCalledTimes(9);
    expect((await proxy(request(balance('right'), { ip: '2.2.2.2' }))).status).toBe(200);
    // what needs no key, and other exchanges
    expect((await proxy(request({ url: 'https://api.kraken.com/0/public/Assets', method: 'GET' }))).status).toBe(200);
    expect((await proxy(request({ ...balance(), url: 'https://api.bitget.com/a' }))).status).toBe(200);
    time += 20 * 60_000;
    expect((await proxy(request(balance('right')))).status).toBe(200);
  });

  it('is forgotten once Kraken takes it, not when it says something else of it', async () => {
    const proxy = start();
    const ask = async (answer?: string) => {
      exchange.mockImplementationOnce(async () => (answer ? new Response(answer) : refusal()));
      await proxy(request(balance('k')));
    };
    await ask(); await ask();
    await ask('{"error":["EGeneral:Temporary lockout"]}');
    await ask(); // the third
    exchange.mockClear();
    await proxy(request(balance('k')));
    expect(exchange).not.toHaveBeenCalled();
    time += 20 * 60_000;
    await ask('{"error":[],"result":{}}');
    await ask(); await ask();
    exchange.mockClear();
    await proxy(request(balance('k')));
    expect(exchange).toHaveBeenCalledTimes(1);
  });
});

describe('Binance asking to wait', () => {
  const spot = { url: 'https://api.binance.com/api/v3/account?timestamp=1&signature=s', method: 'GET', headers: { 'X-MBX-APIKEY': 'k' } };
  const busy = (status: number, after?: string) => async () => new Response('{"code":-1003}', {
    status, headers: { 'content-type': 'application/json', ...(after ? { 'retry-after': after } : {}) } });
  const said = async (proxy: ReturnType<typeof start>, asked: unknown = spot, more = {}) => {
    const answer = await proxy(request(asked, more));
    return [answer.status, answer.headers[STATUS_HEADER], answer.body.toString()];
  };

  it.each([[429, '7', 7_000], [418, '600', 600_000], [429, undefined, 60_000], [429, 'soon', 60_000], [418, '999999999', 3 * 24 * 3_600_000]])(
    '%s, for %s: nobody asks it until then, with any keys; all hear the same', async (status, after, ms) => {
      const proxy = start();
      exchange.mockImplementationOnce(busy(status, after));
      const refusal = [200, String(status), '{"code":-1003}'];
      expect(await said(proxy)).toEqual(refusal);
      time += ms - 1;
      expect(await said(proxy, { ...spot, headers: { 'X-MBX-APIKEY': 'other' } }, { ip: '2.2.2.2' })).toEqual(refusal);
      expect(exchange).toHaveBeenCalledTimes(1);
      // other exchanges are asked
      expect((await said(proxy, balance()))[1]).toBe('200');
      time += 1;
      expect(await said(proxy)).toEqual([200, '200', '{"error":[]}']);
    });

  it('a shorter wait, told later, does not cut the longer one', async () => {
    const proxy = start();
    let late = () => undefined as void;
    exchange.mockImplementationOnce(() => new Promise((done) => { late = () => void busy(429, '5')().then(done); }));
    exchange.mockImplementationOnce(busy(418, '600'));
    const first = said(proxy);
    await said(proxy);
    late();
    await first;
    time += 10_000;
    expect((await said(proxy))[1]).toBe('418');
    expect(exchange).toHaveBeenCalledTimes(2);
  });

  it.each([['eapi', 'api'], ['api', 'eapi']])('%s asking to wait does not stop %s', async (one, other) => {
    const proxy = start();
    const at = (host: string) => ({ ...spot, url: `https://${host}.binance.com/a` });
    exchange.mockImplementationOnce(busy(429, '60'));
    expect((await said(proxy, at(one)))[1]).toBe('429');
    expect((await said(proxy, at(one)))[1]).toBe('429');
    expect(exchange).toHaveBeenCalledTimes(1);
    expect((await said(proxy, at(other)))[1]).toBe('200');
  });

  it('Binance.US too, apart from Binance', async () => {
    const proxy = start();
    const us = { ...spot, url: 'https://api.binance.us/api/v3/account?timestamp=1&signature=s' };
    exchange.mockImplementationOnce(busy(429, '60'));
    expect((await said(proxy, us))[1]).toBe('429');
    expect((await said(proxy, us, { ip: '2.2.2.2' }))[1]).toBe('429');
    expect(exchange).toHaveBeenCalledTimes(1);
    expect((await said(proxy))[1]).toBe('200');
  });

  it('a page of ours at another address may read it too', async () => {
    const proxy = createProxy({ allowed: () => true, fetch: exchange as unknown as typeof fetch, now: () => time });
    exchange.mockImplementationOnce(busy(429));
    await proxy(request(spot));
    const { headers } = await proxy(request(spot, { origin: 'https://www.wallet.test' }));
    expect(headers).toMatchObject({ 'access-control-allow-origin': 'https://www.wallet.test', [STATUS_HEADER]: '429' });
  });

  it('an ordinary refusal, or another exchange too busy, stops nothing', async () => {
    const proxy = start();
    exchange.mockImplementationOnce(async () => new Response('{"code":-2015}', { status: 401 }));
    await said(proxy);
    exchange.mockImplementationOnce(busy(429, '60'));
    await said(proxy, balance());
    await said(proxy);
    await said(proxy, balance());
    expect(exchange).toHaveBeenCalledTimes(4);
  });
});

it('asks Binance for what a page cannot: not for the futures and the unified account', async () => {
  for (const host of ['papi.binance.com', 'fapi.binance.com', 'dapi.binance.com', 'api1.binance.com', 'www.binance.com']) {
    expect((await start()(request({ url: `https://${host}/a`, method: 'GET' }))).status).toBe(403);
  }
  expect(exchange).not.toHaveBeenCalled();
});
