import { changeWait, historyWait } from './viewWait';
import { POINT_EVERY, type BalanceHistory, type HistoryPoint } from '../../history/balanceHistory';
import { USD } from '../../ui/money';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const EUR = { code: 'EUR', kind: 'fiat' as const };
// 10 minutes into a quarter of an hour
const NOW = 1_000 * POINT_EVERY + 10 * MINUTE;

const point = (at: number, eur = true): HistoryPoint => ({
  at, complete: true, sources: ['manual'], amounts: new Map([['a', 1]]),
  prices: new Map<string, number>([['crypto:BTC', 50_000], ...(eur ? [['fiat:EUR', 1.25] as [string, number]] : [])]),
});
const history = (...points: HistoryPoint[]): BalanceHistory => ({
  balances: new Map([['a', { currency: 'BTC', name: 'Bitcoin', kind: 'crypto', source: 'manual' }]]), points,
});

describe('what the History view says while it has no line', () => {
  it('with a point of these 15 minutes: when the next comes, and the line with it', () => {
    expect(historyWait(history(point(NOW - 9 * MINUTE)), NOW, USD)).toEqual([
      'History starts here.', 'A point is saved every 15 minutes while the wallet is open.', 'The line appears in about 5 min.']);
    const late = NOW + 4 * MINUTE + 30_000;
    expect(historyWait(history(point(NOW - 9 * MINUTE)), late, USD)[2]).toBe('The line appears in under a minute.');
  });

  it('without one (none yet, or the last is older): one is being saved', () => {
    for (const h of [history(), history(point(NOW - 3 * HOUR))]) {
      expect(historyWait(h, NOW, USD)[2]).toBe('Saving a point now…');
    }
    // (one from the future isn't one of now)
    expect(historyWait(history(point(NOW + 2_000)), NOW, USD)[2]).toBe('Saving a point now…');
  });

  it('in a currency the history has no rate for, where in USD it has a line: says so', () => {
    const h = history(point(NOW - 3 * HOUR, false), point(NOW - 2 * HOUR, false));
    expect(historyWait(h, NOW, EUR)).toEqual(['No history in EUR yet.', 'Its rate is saved with each point from now on.', 'In USD, the history is all there.']);
  });
});

describe('what the Heatmap view says while there is no change', () => {
  it('nothing where the history already reaches 18 hours back: the view isn\'t offered', () => {
    expect(changeWait(history(point(NOW - 18 * HOUR)), NOW, USD)).toBeNull();
  });

  it('how long until the first point is 18 hours old', () => {
    expect(changeWait(history(point(NOW - 3 * HOUR - 10 * MINUTE)), NOW, USD)).toEqual([
      'The change shows once the history is 18 hours old.', 'A point is saved every 15 minutes while the wallet is open.', 'The change appears in about 15 h.']);
    expect(changeWait(history(point(NOW - 17.5 * HOUR)), NOW, USD)?.[2]).toBe('The change appears in under an hour.');
  });

  it('with no point yet: that the history starts now', () => {
    expect(changeWait(history(), NOW, USD)).toEqual([
      'The change shows once the history is 18 hours old.', 'A point is saved every 15 minutes while the wallet is open.']);
  });

  it('in a currency the history has no rate for back then: says so where USD has one, else counts from its first rate', () => {
    expect(changeWait(history(point(NOW - 20 * HOUR, false)), NOW, EUR)).toEqual([
      'No change in EUR yet.', 'The history has no EUR rate from 18 hours ago or more.', 'In USD, the change is there.']);
    expect(changeWait(history(point(NOW - 5 * HOUR, false), point(NOW - 2 * HOUR)), NOW, EUR)?.[2])
      .toBe('The change appears in about 16 h.');
  });
});
