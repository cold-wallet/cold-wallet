import serverTime from './serverTime';

const NOW = Date.UTC(2026, 11, 7, 12);
type Answer = { status?: number; headers?: Record<string, string>; body?: unknown } | Error;
let answers: Record<string, Answer>;
let asked: string[];

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => NOW);
  answers = {};
  asked = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const host = new URL(url).host;
    asked.push(`${init.method} ${host}`);
    const a = answers[host] ?? new Error('offline');
    if (a instanceof Error) throw a;
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status ?? 200, headers: a.headers });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const site = location.host;

describe("a server's time", () => {
  it("is this site's Date, with the time its CDN kept the answer", async () => {
    answers[site] = { headers: { date: new Date(NOW + 3_600_000).toUTCString(), age: '20' } };
    expect(await serverTime()).toEqual({ server: NOW + 3_600_000 + 20_500, local: NOW });
    expect(asked).toEqual([`HEAD ${site}`]);
  });

  it("is an exchange's when the site doesn't answer: OKX, then Binance", async () => {
    answers['www.okx.com'] = { body: { code: '0', data: [{ ts: String(NOW + 7) }] } };
    expect(await serverTime()).toEqual({ server: NOW + 7, local: NOW });
    delete answers['www.okx.com'];
    answers['api.binance.com'] = { body: { serverTime: NOW + 9 } };
    expect(await serverTime()).toEqual({ server: NOW + 9, local: NOW });
  });

  it("isn't taken from an answer that failed, makes no sense, or took too long", async () => {
    answers[site] = { status: 500, headers: { date: new Date(NOW).toUTCString() } };
    answers['www.okx.com'] = { body: { data: [{ ts: '42' }] } };
    answers['api.binance.com'] = { body: { serverTime: 'soon' } };
    expect(await serverTime()).toBeNull();
    let now = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 6_000)); // each answer takes 6 s
    answers[site] = { headers: { date: new Date(NOW).toUTCString() } };
    expect(await serverTime()).toBeNull();
  });
});
