import serverTime, { TIME_FILE } from './serverTime';

const NOW = Date.UTC(2026, 11, 7, 12);
type Answer = { status?: number; headers?: Record<string, string> } | Error;
let answer: Answer;
let date: number;
let passed: number;
/** how long the answer takes, by the device's clock and by the time that really passed */
let trip: { date: number; passed: number };

beforeEach(() => {
  date = NOW;
  passed = 0;
  trip = { date: 200, passed: 200 };
  vi.spyOn(Date, 'now').mockImplementation(() => date);
  vi.spyOn(performance, 'now').mockImplementation(() => passed);
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    expect(init.method).toBe('HEAD');
    date += trip.date;
    passed += trip.passed;
    if (answer instanceof Error) throw answer;
    return new Response(null, { status: answer.status ?? 200, headers: answer.headers });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const headers = (at: number, age?: number) => ({ date: new Date(at).toUTCString(), ...(age === undefined ? {} : { age: String(age) }) });

describe("the site's time", () => {
  it('is asked of a file the site has (one renamed, and no point would ever be at its time)', () => {
    expect(Object.keys(import.meta.glob('/public/*'))).toContain(`/public/${TIME_FILE}`);
  });

  it('is its Date, with the time its CDN kept the answer, matched with the middle of the trip', async () => {
    answer = { headers: headers(NOW + 3_600_000, 20) };
    expect(await serverTime()).toEqual({ server: NOW + 3_600_000 + 20_500, local: NOW + 100 });
  });

  it('is taken from a slow answer too (the history needs the minute)', async () => {
    answer = { headers: headers(NOW) };
    trip = { date: 15_000, passed: 15_000 };
    expect(await serverTime()).not.toBeNull();
  });

  it("isn't taken when the device's clock was changed during the trip", async () => {
    answer = { headers: headers(NOW) };
    trip = { date: -3_600_000, passed: 200 };
    expect(await serverTime()).toBeNull();
    trip = { date: 3_600_000, passed: 200 };
    expect(await serverTime()).toBeNull();
  });

  it("isn't taken from an answer that failed, makes no sense, or took too long", async () => {
    answer = { status: 500, headers: headers(NOW) };
    expect(await serverTime()).toBeNull();
    answer = { headers: { date: 'soon' } };
    expect(await serverTime()).toBeNull();
    answer = { headers: headers(Date.UTC(2001, 0, 1)) };
    expect(await serverTime()).toBeNull();
    answer = { headers: headers(NOW) };
    trip = { date: 25_000, passed: 25_000 };
    expect(await serverTime()).toBeNull();
    answer = new Error('offline');
    expect(await serverTime()).toBeNull();
  });
});
