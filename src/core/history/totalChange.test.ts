import { BalanceHistory, HistoryPoint } from './balanceHistory';
import { compactSum, type HoldingNow, lastSeen, pctText, shownChange, totalChanges, totalsOf } from './totalChange';
import { USD } from '../ui/money';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 8, 12);
const EUR = { code: 'EUR', kind: 'fiat' as const };

/** 1 BTC and 1 000 EUR, at `btc` and `eur` dollars */
function point(at: number, { btc = 50_000, eur = 1.25, btcAmount = 1, complete = true, unsure = false, eurRate = true } = {}): HistoryPoint {
  const prices = new Map([['crypto:BTC', btc]]);
  if (eurRate) prices.set('fiat:EUR', eur);
  return {
    at, complete, unsure: unsure || undefined, sources: ['manual'], prices,
    amounts: new Map([['btc', btcAmount], ['eur', 1000]]),
  };
}
const history = (...points: HistoryPoint[]): BalanceHistory => ({
  balances: new Map([
    ['btc', { currency: 'BTC', name: 'Bitcoin', kind: 'crypto', source: 'manual' }],
    ['eur', { currency: 'EUR', name: 'Savings', kind: 'fiat', source: 'manual' }],
    ['eth', { currency: 'ETH', name: 'Ether', kind: 'crypto', source: 'binance' }],
  ]),
  points,
});
/** now: the same 1 BTC at $50 000 and 1 000 EUR at $1.25, $51 250 (41 000 EUR) */
const HELD: HoldingNow[] = [
  { id: 'btc', source: 'manual', usd: 50_000, priced: true },
  { id: 'eur', source: 'manual', usd: 1_250, priced: true },
];

describe('the totals of now and of a point', () => {
  it('are their balances at their prices, in the currency asked for', () => {
    const h = history(point(NOW));
    expect(totalsOf(h.points[0], h, HELD, USD, 1)).toEqual({ now: 51_250, then: 51_250 });
    expect(totalsOf(h.points[0], h, HELD, EUR, 1.25)).toEqual({ now: 41_000, then: 41_000 });
  });

  it('are unknown in a currency the point has no rate for', () => {
    const h = history(point(NOW, { eurRate: false }));
    expect(totalsOf(h.points[0], h, HELD, EUR, 1.25)).toBeNull();
  });

  it('count all there was against all there is: a source connected, disconnected or emptied since is a change', () => {
    const h = history(point(NOW - DAY));
    // an exchange connected today, with 3 ETH: not in the point
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    expect(totalsOf(h.points[0], h, more, USD, 1)).toEqual({ now: 60_250, then: 51_250 });
    // the exchange was in the point; it is gone now, or empty (none of its balances listed)
    const then = { ...point(NOW - DAY), sources: ['manual', 'binance'] };
    then.amounts.set('eth', 3);
    then.prices.set('crypto:ETH', 3_000);
    expect(totalsOf(then, h, HELD, USD, 1)).toEqual({ now: 51_250, then: 60_250 });
    // its ETH moved to MetaMask: nothing changed
    const moved = [...HELD, { id: 'metamask ETH', source: 'metamask', usd: 9_000, priced: true }];
    expect(totalsOf(then, h, moved, USD, 1)).toEqual({ now: 60_250, then: 60_250 });
  });

  it('aren\'t counted from a point taken before a source of today had loaded', () => {
    const h = history(point(NOW - DAY, { complete: false }));
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    // not complete, and without the exchange: it may have held all of that then
    expect(totalsOf(h.points[0], h, more, USD, 1)).toBeNull();
    // not complete for something else (a price still coming), with every source of today in it
    expect(totalsOf({ ...h.points[0], sources: ['manual', 'binance'] }, h, more, USD, 1)).toEqual({ now: 60_250, then: 51_250 });
    // (one with no price now isn't one of today's balances)
    expect(totalsOf(h.points[0], h, [...HELD, { ...more[2], usd: 0, priced: false }], USD, 1)).toEqual({ now: 51_250, then: 51_250 });
  });

  it('leave out a balance that had no price then, or has none now', () => {
    const h = history(point(NOW - DAY));
    const noEthPrice = { ...point(NOW - DAY), sources: ['manual', 'binance'] };
    noEthPrice.amounts.set('eth', 3);
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    expect(totalsOf(noEthPrice, h, more, USD, 1)).toEqual({ now: 51_250, then: 51_250 });
    const unpriced = [HELD[0], { ...HELD[1], usd: 0, priced: false }];
    expect(totalsOf(h.points[0], h, unpriced, USD, 1)).toEqual({ now: 50_000, then: 50_000 });
  });
});

describe('the change of the total', () => {
  it('is counted for each period there is history for, the shortest first', () => {
    const h = history(point(NOW - 7 * DAY, { btc: 40_000 }), point(NOW - DAY, { btc: 49_000 }));
    const changes = totalChanges(h, HELD, USD, 1, NOW);
    expect(changes.map((c) => c.period)).toEqual(['24h', '7d']);
    expect(changes[0]).toEqual({ period: '24h', since: NOW - DAY, change: 1_000, pct: 1_000 / 50_250 * 100 });
    expect(changes[1].change).toBe(10_000);
  });

  it('counts what was put in as well as the prices', () => {
    const h = history(point(NOW - DAY, { btcAmount: 0.5 }));
    expect(totalChanges(h, HELD, USD, 1, NOW)[0].change).toBe(25_000);
  });

  it('is in the currency the sums are shown in, at the rates of then and of now', () => {
    // the dollar total is the same, but the euro was cheaper then
    const h = history(point(NOW - DAY, { eur: 1 }));
    const [c] = totalChanges(h, HELD, EUR, 1.25, NOW);
    expect(c.change).toBe(41_000 - 51_000);
  });

  it('takes the point nearest the period\'s start, a complete one before one with something missing', () => {
    const h = history(
      point(NOW - DAY - 2 * HOUR, { btc: 30_000 }),
      point(NOW - DAY + HOUR, { btc: 20_000, complete: false }),
      point(NOW - DAY + 3 * HOUR, { btc: 40_000 }),
    );
    expect(totalChanges(h, HELD, USD, 1, NOW)[0].since).toBe(NOW - DAY - 2 * HOUR);
  });

  it('isn\'t counted from a point too far from the period\'s start', () => {
    // a wallet first opened 12 hours ago: no 24 hours yet
    expect(totalChanges(history(point(NOW - 12 * HOUR)), HELD, USD, 1, NOW)).toEqual([]);
    // 20 hours stand for a day
    expect(totalChanges(history(point(NOW - 20 * HOUR)), HELD, USD, 1, NOW).map((c) => c.period)).toEqual(['24h']);
  });

  it('leaves out a point from the future, and one with no rate for the currency', () => {
    expect(totalChanges(history(point(NOW + 6 * DAY)), HELD, USD, 1, NOW)).toEqual([]);
    expect(totalChanges(history(point(NOW - DAY, { eurRate: false })), HELD, EUR, 1.25, NOW)).toEqual([]);
  });

  it('has no % when the total then wasn\'t above zero', () => {
    const h = history(point(NOW - DAY, { btcAmount: -1, btc: 50_000 }));
    expect(totalChanges(h, HELD, USD, 1, NOW)[0].pct).toBeNull();
  });

  it('is nothing without a history', () => {
    expect(totalChanges(null, HELD, USD, 1, NOW)).toEqual([]);
  });
});

describe('a source not in yet, while the wallet loads', () => {
  /** the point, with Binance in it: `eth` ETH at `price` */
  const withEth = (p: HistoryPoint, eth = 3, price = 3_000): HistoryPoint => {
    const q = { ...p, sources: ['manual', 'binance'], amounts: new Map(p.amounts), prices: new Map(p.prices) };
    q.amounts.set('eth', eth);
    q.prices.set('crypto:ETH', price);
    return q;
  };

  it('counts as it was when last seen: in the newest point it is in, at the prices of then', () => {
    const h = history(withEth(point(NOW - DAY)), withEth(point(NOW - HOUR), 2, 3_500));
    expect(lastSeen(h, HELD, NOW)).toEqual(new Map([['eth', 7_000]]));
    // $51 250 + its $7 000 when last seen, against $60 250 a day ago: not its $9 000 read as spent
    expect(totalChanges(h, HELD, USD, 1, NOW, true)[0].change).toBe(-2_000);
    // all loaded, and still not there: it was emptied
    expect(totalChanges(h, HELD, USD, 1, NOW)[0].change).toBe(-9_000);
  });

  it('is nothing for a source that is in (a balance, priced or not), never seen, or switched off since', () => {
    const h = history(withEth(point(NOW - DAY)), withEth(point(NOW - HOUR)));
    expect(lastSeen(h, [...HELD, { id: 'eth', source: 'binance', usd: 0, priced: false }], NOW).size).toBe(0);
    expect(lastSeen(history(point(NOW - DAY)), HELD, NOW).size).toBe(0);
    // the newest complete point without it: switched off (a newer one with something missing doesn't say)
    const off = history(withEth(point(NOW - DAY)), point(NOW - 2 * HOUR), withEth(point(NOW - HOUR, { complete: false })));
    expect(lastSeen(off, HELD, NOW).size).toBe(0);
  });

  it('isn\'t compared with a point with something missing that it isn\'t in: it may have held all of it then', () => {
    const h = history(point(NOW - DAY - HOUR, { complete: false }), withEth(point(NOW - HOUR)));
    const standIn = lastSeen(h, HELD, NOW);
    expect(totalsOf(h.points[0], h, HELD, USD, 1, standIn)).toBeNull();
    expect(totalsOf(h.points[0], h, HELD, USD, 1)).toEqual({ now: 51_250, then: 51_250 });
  });
});

describe('the period shown', () => {
  const h = history(point(NOW - DAY), point(NOW - 30 * DAY));
  const changes = totalChanges(h, HELD, USD, 1, NOW);

  it('is the one chosen when there is history for it', () => {
    expect(shownChange(changes, '30d')?.period).toBe('30d');
  });

  it('is the nearest one there is otherwise, a shorter one first', () => {
    expect(shownChange(changes, '7d')?.period).toBe('24h');
    expect(shownChange(changes, '1y')?.period).toBe('30d');
    expect(shownChange([], '24h')).toBeNull();
  });
});

describe('a change in %', () => {
  it('has one decimal under 100%, none above', () => {
    expect(pctText(2.44)).toBe('2.4%');
    expect(pctText(-12.35)).toBe('12.3%');
    expect(pctText(153.4)).toBe('153%');
    expect(pctText(1234.5)).toBe('1,235%');
    // (as shown: just under 100% that rounds to it is "100%", as just over is)
    expect(pctText(99.96)).toBe('100%');
    expect(pctText(99.94)).toBe('99.9%');
  });

  it('is "<0.1%" when too little to show at one decimal, "0.0%" only for none', () => {
    expect(pctText(0.04)).toBe('<0.1%');
    expect(pctText(-0.001)).toBe('<0.1%');
    expect(pctText(0.05)).toBe('0.1%');
    expect(pctText(0)).toBe('0.0%');
  });
});

describe('a sum shortened', () => {
  it('is the same sum in fewer digits, from the size asked for', () => {
    expect(compactSum('+$764,000,182.71', 1000)).toBe('+$764M');
    expect(compactSum('−IDR 1,457,092', 1000)).toBe('−IDR 1.5M');
    expect(compactSum('+$5,460.55', 1000)).toBe('+$5.5K');
    expect(compactSum('+$5,460.55', 1_000_000)).toBe('+$5,460.55');
    expect(compactSum('<$0.01', 0)).toBe('<$0.01');
  });
});
