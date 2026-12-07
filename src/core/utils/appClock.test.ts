import appClock from './appClock';

const HOUR = 3_600_000;
let date: number;
let passed: number;
beforeEach(() => {
  date = Date.UTC(2026, 11, 7, 12);
  passed = 1_000;
  vi.spyOn(Date, 'now').mockImplementation(() => date);
  vi.spyOn(performance, 'now').mockImplementation(() => passed);
});
afterEach(() => { vi.restoreAllMocks(); });
const wait = (ms: number) => { date += ms; passed += ms; };

describe("the app's clock", () => {
  it("is the device's until a server's time is known, then the server's", () => {
    expect(appClock.now()).toBe(date);
    expect(appClock.known()).toBe(false);
    appClock.set({ server: date + HOUR, local: date - 500 }); // the device's clock is behind
    wait(1_000);
    expect(appClock.now()).toBe(date + HOUR + 500);
    expect(appClock.known()).toBe(true);
  });

  it('is no longer known once the device clock jumped, and keeps the old correction meanwhile', () => {
    appClock.set({ server: date + HOUR, local: date });
    appClock.forget();
    expect(appClock.known()).toBe(false);
    expect(appClock.now()).toBe(date + HOUR);
  });

  it('takes the device clock as it is when no server is asked', () => {
    appClock.set({ server: date + HOUR, local: date });
    appClock.trustDevice();
    expect([appClock.now(), appClock.known()]).toEqual([date, true]);
  });
});

describe("the app's steady clock", () => {
  it("is the device's clock while that only goes ahead, the time the device slept included", () => {
    expect(appClock.steady()).toBe(date);
    date += 8 * HOUR; // asleep: performance.now stood still
    expect(appClock.steady()).toBe(date);
  });

  it('never goes back when the device clock is put back, and counts the time that really passed', () => {
    const before = appClock.steady();
    date -= 24 * HOUR;
    passed += 5_000;
    expect(appClock.steady()).toBe(before + 5_000);
    wait(60_000);
    expect(appClock.steady()).toBe(before + 65_000);
  });
});
