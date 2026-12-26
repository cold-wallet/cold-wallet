import { deflateSync, inflateSync } from 'fflate';
import { type BalanceHistory, emptyHistory, HistoryBalance, HistoryPoint, NewerHistoryError, packHistory, pointSources, POINT_EVERY, thin, thinningDue, unpackHistory, withPoint } from './balanceHistory';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 3, 12); // a Thursday
const btc: HistoryBalance = { currency: 'BTC', name: 'Trezor', kind: 'crypto', source: 'manual' };

const point = (at: number, more: Partial<HistoryPoint> = {}): HistoryPoint =>
  ({ at, amounts: new Map([['a', 1]]), prices: new Map([['BTC', 60_000]]), sources: ['manual'], complete: true, ...more });
/** a point every 15 minutes for `days` days before NOW */
const every15 = (days: number) => Array.from({ length: days * 96 }, (_, i) => point(NOW - (days * 96 - 1 - i) * POINT_EVERY));
const ages = (points: HistoryPoint[], from: number, to: number) => points.filter((p) => NOW - p.at >= from && NOW - p.at < to);

describe('how often points are kept', () => {
  it('thins them out with age: 15 minutes, an hour, a day, a week', () => {
    const kept = thin(every15(3 * 365), NOW);
    expect(ages(kept, 0, 2 * DAY)).toHaveLength(2 * 96);
    expect(ages(kept, 2 * DAY, 31 * DAY).length).toBeCloseTo(29 * 24, -1);
    expect(Math.abs(ages(kept, 31 * DAY, 730 * DAY).length - 699)).toBeLessThanOrEqual(1);
    expect(Math.abs(ages(kept, 730 * DAY, 1095 * DAY).length - 52)).toBeLessThanOrEqual(2);
  });

  it('keeps the last point of each day and week, and the newest one always', () => {
    const kept = thin(every15(900), NOW);
    const day = ages(kept, 40 * DAY, 41 * DAY)[0];
    expect(new Date(day.at).toISOString()).toMatch(/T23:45:00/);
    const week = ages(kept, 800 * DAY, 807 * DAY)[0];
    expect(new Date(week.at).toISOString()).toMatch(/T23:45:00/);
    expect(new Date(week.at).getUTCDay()).toBe(0);
    expect(kept[kept.length - 1].at).toBe(NOW);
  });

  it('gives the same whether points are thinned every day or once', () => {
    const all = every15(120);
    let daily: HistoryPoint[] = [];
    for (let d = 119; d >= 0; d--) {
      const until = NOW - d * DAY;
      daily = thin([...daily, ...all.filter((p) => p.at > until - DAY && p.at <= until)], until);
    }
    // (in the day that is turning a month old, another quarter of an hour may be the one left)
    const settled = (points: HistoryPoint[]) => points.map((p) => p.at).filter((at) => Math.abs(NOW - at - 31 * DAY) > DAY);
    expect(settled(daily)).toEqual(settled(thin(all, NOW)));
    expect(settled(daily).length).toBeGreaterThan(900);
  });

  it('keeps the last complete point, not a later one with something missing', () => {
    const at = (h: number, complete: boolean) => point(NOW - 40 * DAY + h * HOUR, { complete });
    // 00:00 the day before to 11:00: one day, then another
    expect(thin([at(1, false), at(2, true), at(3, true), at(4, false), at(5, false)], NOW).map((p) => p.at)).toEqual([at(3, true).at]);
    expect(thin([at(1, false), at(2, false)], NOW).map((p) => p.at)).toEqual([at(2, false).at]); // none is complete
    expect(thin([at(1, true), at(24, false)], NOW)).toHaveLength(2); // each day keeps what it has
  });

  it("thins away a point at the device's time before one at a server's, but not before a complete one", () => {
    const at = (h: number, more: Partial<HistoryPoint> = {}) => point(NOW - 40 * DAY + h * HOUR, more);
    expect(thin([at(1), at(2, { unsure: true })], NOW)).toEqual([at(1)]);
    expect(thin([at(1, { unsure: true }), at(2, { unsure: true })], NOW)).toEqual([at(2, { unsure: true })]);
    expect(thin([at(1, { complete: false }), at(2, { unsure: true })], NOW)).toEqual([at(2, { unsure: true })]);
  });

  it('leaves points from the future alone (the clock went back)', () => {
    const points = every15(1).map((p) => ({ ...p, at: p.at + 400 * DAY }));
    expect(thin(points, NOW)).toHaveLength(96);
  });

  it('knows when a month needs it again', () => {
    const start = Date.UTC(2026, 9, 1), end = Date.UTC(2026, 10, 1); // October
    expect(thinningDue(start, end, Date.UTC(2026, 10, 2), Date.UTC(2026, 10, 2) + HOUR)).toBe(true);  // its last days
    expect(thinningDue(start, end, Date.UTC(2026, 11, 2), Date.UTC(2026, 11, 3))).toBe(false); // all of it daily by now
    expect(thinningDue(start, end, Date.UTC(2026, 11, 2), Date.UTC(2028, 9, 5))).toBe(true);   // two years old
    expect(thinningDue(start, end, Date.UTC(2029, 0, 1), Date.UTC(2040, 0, 1))).toBe(false);   // weekly for good
    // thinned "in 2030", by a clock that was ahead: due when its points come of age, not in 2030
    expect(thinningDue(start, end, Date.UTC(2030, 0, 1), Date.UTC(2028, 9, 5))).toBe(true);
  });
});

describe('adding a point', () => {
  it('takes the place of the one from the same 15 minutes', () => {
    let h = withPoint(emptyHistory(), point(NOW), new Map([['a', btc]]));
    h = withPoint(h, point(NOW + 5 * MIN, { amounts: new Map([['a', 2]]) }), new Map([['a', { ...btc, name: 'Ledger' }]]));
    expect(h.points).toHaveLength(1);
    expect(h.points[0].amounts.get('a')).toBe(2);
    expect(h.balances.get('a')?.name).toBe('Ledger');
    h = withPoint(h, point(NOW + 15 * MIN), new Map());
    expect(h.points).toHaveLength(2);
    expect(h.balances.size).toBe(1);
  });

  it('keeps a complete one when the next has something missing, and takes a complete one for any', () => {
    const complete = withPoint(emptyHistory(), point(NOW), new Map([['a', btc]]));
    expect(withPoint(complete, point(NOW + 5 * MIN, { complete: false }), new Map())).toBe(complete);
    expect(withPoint(complete, point(NOW + 15 * MIN, { complete: false }), new Map()).points).toHaveLength(2);
    const missing = withPoint(emptyHistory(), point(NOW, { complete: false }), new Map());
    expect(withPoint(missing, point(NOW + MIN, { complete: false }), new Map()).points.map((p) => p.at)).toEqual([NOW + MIN]);
    expect(withPoint(missing, point(NOW + MIN), new Map()).points).toEqual([point(NOW + MIN)]);
  });

  it("doesn't take one at the device's time in place of one at a server's, and takes it the other way", () => {
    const sure = withPoint(emptyHistory(), point(NOW), new Map([['a', btc]]));
    expect(withPoint(sure, point(NOW + 5 * MIN, { unsure: true }), new Map())).toBe(sure);
    const unsure = withPoint(emptyHistory(), point(NOW, { unsure: true }), new Map());
    expect(withPoint(unsure, point(NOW + 5 * MIN), new Map()).points).toEqual([point(NOW + 5 * MIN)]);
    // (one with something missing gives way to a complete one, whatever its time)
    const missing = withPoint(emptyHistory(), point(NOW, { complete: false }), new Map());
    expect(withPoint(missing, point(NOW + MIN, { unsure: true }), new Map()).points).toEqual([point(NOW + MIN, { unsure: true })]);
  });

  it('puts an older one where it belongs', () => {
    let h = withPoint(emptyHistory(), point(NOW), new Map());
    h = withPoint(h, point(NOW - HOUR), new Map());
    expect(h.points.map((p) => p.at)).toEqual([NOW - HOUR, NOW]);
  });
});

describe('packing', () => {
  it('gives back what was packed, gone and new balances and unknown prices included', () => {
    const history = {
      balances: new Map<string, HistoryBalance>([
        ['a', btc],
        ['b', { currency: 'UAH', name: 'картка, "чорна"', kind: 'fiat', source: 'monobank' }],
        ['__proto__', { currency: 'constructor', name: 'x', kind: 'crypto', source: 'ccxt:kraken' }],
      ]),
      points: [
        point(NOW - 2 * HOUR, { amounts: new Map([['a', 0.1]]) }),
        point(NOW - HOUR, { amounts: new Map([['a', 0.1], ['b', -1250.55]]), sources: ['manual', 'monobank'], prices: new Map([['BTC', 60_000], ['UAH', 0.0222]]) }),
        point(NOW - 30 * MIN, { amounts: new Map([['b', -1250.55], ['__proto__', 1e-18]]), sources: ['manual', 'monobank', 'ccxt:kraken'], complete: false, prices: new Map([['UAH', 0.0222], ['constructor', 1.5e-9]]) }),
        point(NOW, { amounts: new Map([['a', 0.1]]) }),
      ],
    };
    expect(unpackHistory(packHistory(history))).toEqual(history);
  });

  it("keeps which points are at the device's time, and adds nothing where none is", () => {
    const points = [point(NOW - HOUR), point(NOW - 30 * MIN, { unsure: true }), point(NOW - 15 * MIN, { unsure: true }), point(NOW)];
    const history = { balances: new Map([['a', btc]]), points };
    expect(unpackHistory(packHistory(history))).toEqual(history);
    const sure = { balances: new Map([['a', btc]]), points: [point(NOW)] };
    const packed = JSON.parse(new TextDecoder().decode(inflateSync(packHistory(sure))));
    expect(packed).not.toHaveProperty('u');
  });

  it('keeps which sources a point has as last read, and adds nothing where none has', () => {
    const points = [point(NOW - HOUR), point(NOW - 30 * MIN, { complete: false, sources: ['manual', 'binance'], kept: ['binance'] }),
      point(NOW - 15 * MIN, { complete: false, sources: ['manual', 'binance', 'okx'], kept: ['binance', 'okx'] }), point(NOW)];
    const history = { balances: new Map([['a', btc]]), points };
    expect(unpackHistory(packHistory(history))).toEqual(history);
    const packed = JSON.parse(new TextDecoder().decode(inflateSync(packHistory({ balances: new Map([['a', btc]]), points: [point(NOW)] }))));
    expect(packed).not.toHaveProperty('k');
  });

  it('keeps which sources switched on a point lacks, none told apart from not said (a point from before), and adds nothing where none says', () => {
    const points = [point(NOW - HOUR), point(NOW - 45 * MIN, { complete: false, unloaded: ['binance', 'ccxt:kraken'] }),
      point(NOW - 30 * MIN, { complete: false, unloaded: ['binance', 'ccxt:kraken'] }), point(NOW - 15 * MIN, { unloaded: [] }), point(NOW)];
    const history = { balances: new Map([['a', btc]]), points };
    expect(unpackHistory(packHistory(history))).toEqual(history);
    const none = { balances: new Map([['a', btc]]), points: [point(NOW - HOUR, { unloaded: [] }), point(NOW)] };
    expect(unpackHistory(packHistory(none))).toEqual(none);
    const packed = JSON.parse(new TextDecoder().decode(inflateSync(packHistory({ balances: new Map([['a', btc]]), points: [point(NOW)] }))));
    expect(packed).not.toHaveProperty('w');
    expect(packed).not.toHaveProperty('l');
  });

  it('keeps which prices a point took from an earlier one, and adds nothing where none did', () => {
    const points = [point(NOW - HOUR), point(NOW, { complete: false, borrowed: ['crypto:BTC'] })];
    const history = { balances: new Map([['a', btc]]), points };
    expect(unpackHistory(packHistory(history))).toEqual(history);
    const packed = JSON.parse(new TextDecoder().decode(inflateSync(packHistory({ balances: new Map([['a', btc]]), points: [point(NOW)] }))));
    expect(packed).not.toHaveProperty('o');
  });

  it('keeps an empty wallet and no history at all', () => {
    const empty = { balances: new Map(), points: [point(NOW, { amounts: new Map() })] };
    expect(unpackHistory(packHistory(empty))).toEqual(empty);
    expect(unpackHistory(packHistory(emptyHistory()))).toEqual(emptyHistory());
  });

  it('drops the names of balances no point has any more', () => {
    const history = { balances: new Map([['a', btc], ['gone', btc]]), points: [point(NOW)] };
    expect([...unpackHistory(packHistory(history)).balances.keys()]).toEqual(['a']);
  });

  it('keeps 12 digits of an amount and 7 of a price', () => {
    const p = point(NOW, { amounts: new Map([['a', 123456789.123456]]), prices: new Map([['BTC', 98765.43219]]) });
    const back = unpackHistory(packHistory({ balances: new Map([['a', btc]]), points: [p] })).points[0];
    expect(back.amounts.get('a')).toBe(123456789.123);
    expect(back.prices.get('BTC')).toBe(98765.43);
  });

  it('says when a newer version made it, and refuses damaged data', () => {
    const made = (o: unknown) => deflateSync(new TextEncoder().encode(JSON.stringify(o)));
    expect(() => unpackHistory(made({ v: 3 }))).toThrow(NewerHistoryError);
    expect(() => unpackHistory(made({ v: 1, t: [1, 1], b: [], a: [], p: [['BTC', '1']], s: 'manual,' }))).toThrow(/damaged/);
    expect(() => unpackHistory(new Uint8Array([1, 2, 3]))).toThrow();
  });

  it('reads a history of format 1, whose prices were by code', () => {
    const made = (o: unknown) => deflateSync(new TextEncoder().encode(JSON.stringify(o)));
    const old = unpackHistory(made({ v: 1, t: [1], b: [], a: [], p: [['BTC', '60000'], ['UAH', '0.02'], ['ALL:crypto', '3']], s: 'manual', c: '1' }));
    expect([...old.points[0].prices]).toEqual([['crypto:BTC', 60_000], ['fiat:UAH', 0.02], ['crypto:ALL', 3]]);
  });

  it('reads what is stored on devices now as it was: money and coins (and packs them the same)', () => {
    const history: BalanceHistory = {
      balances: new Map([
        ['a', { currency: 'BTC', name: 'Cold storage', kind: 'crypto', source: 'manual' }],
        ['b', { currency: 'EUR', name: 'Cash', kind: 'fiat', source: 'manual' }],
        ['c', { currency: 'ALL', name: 'A coin', kind: 'crypto', source: 'binance' }],
      ]),
      points: [{
        at: 1_766_000_000_000, amounts: new Map([['a', 0.5], ['b', 120], ['c', 7]]),
        prices: new Map([['crypto:BTC', 90000], ['fiat:EUR', 1.17], ['crypto:ALL', 0.02]]),
        sources: ['manual', 'binance'], complete: true,
      }],
    };
    const STORED = 'VY4xC8IwEIX/SnnzUZKCFrNpceskOpUOaaxaqElpoyDif/eSqmCGN1ze3fc9cYfKCB6qkvlyKeKrCQ0PKmgQNvuCs3D9MZm8G/W5BUnCVdub7lFTxV3C9rALLT1dQOLv1/B8XZYhE+M6G7ebzmprWtSM0oyCSBfckJngzHkPQxQw42PwTs0Oq+AWb5467dWMlKkM/V91RolUZPH4BPWRSb5MYiUFidcb';
    expect(unpackHistory(new Uint8Array(Buffer.from(STORED, 'base64')))).toEqual(history);
    expect(Buffer.from(packHistory(history)).toString('base64')).toBe(STORED);
  });

  it('keeps a stock what it is, with its price apart from a coin\'s of the same code', () => {
    const history: BalanceHistory = {
      balances: new Map([['t', { currency: 'T', name: 'AT&T', kind: 'stock', source: 'manual' }], ['c', { currency: 'T', name: 'Threshold', kind: 'crypto', source: 'manual' }]]),
      points: [{ at: 1_766_000_000_000, amounts: new Map([['t', 10], ['c', 5]]), prices: new Map([['stock:T', 28], ['crypto:T', 0.02]]), sources: ['manual'], complete: true }],
    };
    expect(unpackHistory(packHistory(history))).toEqual(history);
  });

  it('stays small: 50 balances over ten years', () => {
    // prices and rates that change all the time, amounts that change now and then
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const ids = Array.from({ length: 50 }, (_, i) => `balance-${i}`);
    const balances = new Map<string, HistoryBalance>(ids.map((id, i) => [id, { ...btc, currency: `C${i % 25}`, name: id }]));
    const amounts = new Map(ids.map((id) => [id, random() * 1000]));
    const prices = new Map([...Array.from({ length: 25 }, (_, i) => `C${i}`), ...Array.from({ length: 44 }, (_, i) => `F${i}`)].map((c) => [c, random() * 100]));
    const at: number[] = [];
    for (let t = NOW - 3650 * DAY; t < NOW - 730 * DAY; t += 7 * DAY) at.push(t);
    for (let t = NOW - 730 * DAY; t < NOW - 31 * DAY; t += DAY) at.push(t);
    for (let t = NOW - 31 * DAY; t < NOW - 2 * DAY; t += HOUR) at.push(t);
    for (let t = NOW - 2 * DAY; t <= NOW; t += POINT_EVERY) at.push(t);
    const points = at.map((t) => {
      prices.forEach((p, c) => { prices.set(c, p * (1 + (random() - 0.5) / 50)); });
      ids.forEach((id) => { if (random() < 0.02) amounts.set(id, random() * 1000); });
      return point(t, { amounts: new Map(amounts), prices: new Map(prices) });
    });
    const size = packHistory({ balances, points }).length;
    expect(size).toBeLessThan(1024 * 1024);
  });
});

describe('the sources of a point', () => {
  it('are those listed; an address\'s own is in one saved under MetaMask, which read them all, and back', () => {
    const old = pointSources(['manual', 'metamask']);
    expect(['manual', 'metamask', 'address:0xa', 'binance'].map(old.has)).toEqual([true, true, true, false]);
    const now = pointSources(['manual', 'address:0xa']);
    expect(['address:0xa', 'address:0xb', 'metamask'].map(now.has)).toEqual([true, false, true]);
    expect(pointSources(['manual']).has('metamask')).toBe(false);
  });
});
