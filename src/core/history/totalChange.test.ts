import { BalanceHistory, HistoryPoint } from './balanceHistory';
import { pctText, shownChange, totalChanges, totalOf } from './totalChange';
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
  ]),
  points,
});

describe('the total of a point', () => {
  it('is its balances at its prices, in the currency asked for', () => {
    const h = history(point(NOW));
    expect(totalOf(h.points[0], h, USD)).toBe(51_250);
    expect(totalOf(h.points[0], h, EUR)).toBe(41_000);
  });

  it('is unknown in a currency the point has no rate for', () => {
    const h = history(point(NOW, { eurRate: false }));
    expect(totalOf(h.points[0], h, EUR)).toBeNull();
  });
});

describe('the change of the total', () => {
  it('is counted for each period there is history for, the shortest first', () => {
    const h = history(point(NOW - 7 * DAY, { btc: 40_000 }), point(NOW - DAY, { btc: 49_000 }));
    const changes = totalChanges(h, 51_250, USD, NOW);
    expect(changes.map((c) => c.period)).toEqual(['24h', '7d']);
    expect(changes[0]).toEqual({ period: '24h', since: NOW - DAY, change: 1_000, pct: 1_000 / 50_250 * 100 });
    expect(changes[1].change).toBe(10_000);
  });

  it('counts what was put in as well as the prices', () => {
    const h = history(point(NOW - DAY, { btcAmount: 0.5 }));
    expect(totalChanges(h, 51_250, USD, NOW)[0].change).toBe(25_000);
  });

  it('is in the currency the sums are shown in, at the rates of then and of now', () => {
    // the dollar total is the same, but the euro was cheaper then
    const h = history(point(NOW - DAY, { eur: 1 }));
    const [c] = totalChanges(h, 41_000, EUR, NOW);
    expect(c.change).toBe(41_000 - 51_000);
  });

  it('takes the point nearest the period\'s start, a complete one before one with something missing', () => {
    const h = history(
      point(NOW - DAY - 2 * HOUR, { btc: 30_000 }),
      point(NOW - DAY + HOUR, { btc: 20_000, complete: false }),
      point(NOW - DAY + 3 * HOUR, { btc: 40_000 }),
    );
    expect(totalChanges(h, 51_250, USD, NOW)[0].since).toBe(NOW - DAY - 2 * HOUR);
  });

  it('isn\'t counted from a point too far from the period\'s start', () => {
    // a wallet first opened 12 hours ago: no 24 hours yet
    expect(totalChanges(history(point(NOW - 12 * HOUR)), 51_250, USD, NOW)).toEqual([]);
    // 20 hours stand for a day
    expect(totalChanges(history(point(NOW - 20 * HOUR)), 51_250, USD, NOW).map((c) => c.period)).toEqual(['24h']);
  });

  it('leaves out a point from the future, and one with no rate for the currency', () => {
    expect(totalChanges(history(point(NOW + 6 * DAY)), 51_250, USD, NOW)).toEqual([]);
    expect(totalChanges(history(point(NOW - DAY, { eurRate: false })), 41_000, EUR, NOW)).toEqual([]);
  });

  it('has no % when the total then wasn\'t above zero', () => {
    const h = history(point(NOW - DAY, { btcAmount: -1, btc: 50_000 }));
    expect(totalChanges(h, 51_250, USD, NOW)[0].pct).toBeNull();
  });

  it('is nothing without a history', () => {
    expect(totalChanges(null, 51_250, USD, NOW)).toEqual([]);
  });
});

describe('the period shown', () => {
  const h = history(point(NOW - DAY), point(NOW - 30 * DAY));
  const changes = totalChanges(h, 51_250, USD, NOW);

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
  });
});
