import { BalanceHistory, HistoryPoint } from './balanceHistory';
import { compactSum, holdingChanges, type HoldingNow, pctText, shownChange, totalChanges, totalsOf } from './totalChange';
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
/** a point long ago with `sources` (the history had them then: they were connected), too old to be counted
 *  from */
const longAgo = (...sources: string[]): HistoryPoint => ({ ...point(NOW - 1000 * DAY), sources: ['manual', ...sources] });
/** now: the same 1 BTC at $50 000 and 1 000 EUR at $1.25, $51 250 (41 000 EUR) */
const HELD: HoldingNow[] = [
  { id: 'btc', source: 'manual', usd: 50_000, priced: true },
  { id: 'eur', source: 'manual', usd: 1_250, priced: true },
];

describe('the totals of now and of a point', () => {
  it('are their balances at their prices, in the currency asked for', () => {
    const h = history(point(NOW));
    expect(totalsOf(h.points[0], h, HELD, USD, 1)).toEqual({ now: 51_250, then: 51_250, without: [] });
    expect(totalsOf(h.points[0], h, HELD, EUR, 1.25)).toEqual({ now: 41_000, then: 41_000, without: [] });
  });

  it('are unknown in a currency the point has no rate for', () => {
    const h = history(point(NOW, { eurRate: false }));
    expect(totalsOf(h.points[0], h, HELD, EUR, 1.25)).toBeNull();
  });

  it('count all there was against all there is: a source connected, disconnected or emptied since is a change', () => {
    const h = history(point(NOW - DAY));
    // an exchange connected today, with 3 ETH: not in the point
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    expect(totalsOf(h.points[0], h, more, USD, 1)).toEqual({ now: 60_250, then: 51_250, without: [] });
    // the exchange was in the point; it is gone now, or empty (none of its balances listed)
    const then = { ...point(NOW - DAY), sources: ['manual', 'binance'] };
    then.amounts.set('eth', 3);
    then.prices.set('crypto:ETH', 3_000);
    expect(totalsOf(then, h, HELD, USD, 1)).toEqual({ now: 51_250, then: 60_250, without: [] });
    // its ETH moved to MetaMask: nothing changed
    const moved = [...HELD, { id: 'metamask ETH', source: 'metamask', usd: 9_000, priced: true }];
    expect(totalsOf(then, h, moved, USD, 1)).toEqual({ now: 60_250, then: 60_250, without: [] });
  });

  it('count an address\'s balances whichever source counted them: a point under MetaMask has every address', () => {
    // ETH of an address, priced in the point: before, MetaMask read it ('metamask'); now it is the address's
    // own (MetaMask locked, switched off, not on this device)
    const then = { ...point(NOW - DAY, { complete: false }), sources: ['manual', 'metamask'] };
    then.amounts.set('eth', 3);
    then.prices.set('crypto:ETH', 3_000);
    const h = history(then);
    const held = [...HELD, { id: 'eth', source: 'address:0xa', usd: 9_000, priced: true }];
    expect(totalsOf(then, h, held, USD, 1)).toEqual({ now: 60_250, then: 60_250, without: [] });
    // and back: a point with the address's own, now counted under MetaMask
    const own = { ...then, sources: ['manual', 'address:0xa'] };
    expect(totalsOf(own, h, [...HELD, { id: 'eth', source: 'metamask', usd: 9_000, priced: true }], USD, 1))
      .toEqual({ now: 60_250, then: 60_250, without: [] });
    // an address the point didn't have (taken before it had loaded) is still left out of both
    expect(totalsOf(own, h, [...held, { id: 'usdc', source: 'address:0xb', usd: 500, priced: true }], USD, 1))
      .toEqual({ now: 60_250, then: 60_250, without: ['address:0xb'] });
  });

  it('leave out, then and now, a source of today that a point taken before it had loaded lacks', () => {
    const h = history(longAgo('binance'), point(NOW - DAY, { btc: 40_000, complete: false }));
    const at = h.points[1];
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    // not complete, and without the exchange, which the history had before: it may have held all of that then
    // (an exchange whose keys stopped working never loads, and every point since lacks it)
    expect(totalsOf(at, h, more, USD, 1)).toEqual({ now: 51_250, then: 41_250, without: ['binance'] });
    // complete without it: it was connected since, all of it a gain
    expect(totalsOf({ ...at, complete: true }, h, more, USD, 1)).toEqual({ now: 60_250, then: 41_250, without: [] });
    // not complete for something else (a price still coming), with every source of today in it
    expect(totalsOf({ ...at, sources: ['manual', 'binance'] }, h, more, USD, 1)).toEqual({ now: 60_250, then: 41_250, without: [] });
    // (one with no price now isn't one of today's balances)
    expect(totalsOf(at, h, [...HELD, { ...more[2], usd: 0, priced: false }], USD, 1)).toEqual({ now: 51_250, then: 41_250, without: [] });
  });

  it("count all of a source the history first has after a point that isn't complete as a gain: it was connected since", () => {
    // not complete for something else (a price borrowed, a source kept as last read)
    const then = point(NOW - DAY, { btc: 40_000, complete: false });
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    const since = { ...point(NOW - HOUR), sources: ['manual', 'binance'] };
    since.amounts.set('eth', 3);
    expect(totalsOf(then, history(then, since), more, USD, 1)).toEqual({ now: 60_250, then: 41_250, without: [] });
    // never in the history yet (connected a moment ago, no point since): the same
    expect(totalsOf(then, history(then), more, USD, 1)).toEqual({ now: 60_250, then: 41_250, without: [] });
    // in it before: left out
    expect(totalsOf(then, history(longAgo('binance'), then, since), more, USD, 1)?.without).toEqual(['binance']);
    // a point that says which sources switched on hadn't loaded goes by that, not by the history: one it
    // doesn't name wasn't switched on, though the history had it before (switched off then, on since)
    const says = (unloaded: string[]) => ({ ...then, unloaded });
    expect(totalsOf(says([]), history(longAgo('binance'), says([])), more, USD, 1)).toEqual({ now: 60_250, then: 41_250, without: [] });
    expect(totalsOf(says(['binance']), history(says(['binance'])), more, USD, 1)?.without).toEqual(['binance']);
    expect(totalsOf(says(['metamask']), history(says(['metamask'])), [...HELD, { id: 'u', source: 'address:0xb', usd: 500, priced: true }], USD, 1)?.without)
      .toEqual(['address:0xb']);
    expect(holdingChanges(says(['binance']), history(says(['binance'])), more, USD, 1).has('eth')).toBe(false);
    expect(holdingChanges(says([]), history(longAgo('binance'), says([])), more, USD, 1).get('eth')?.isNew).toBe(true);
    // an address the history first has since, of a wallet whose points were under 'metamask' before: had
    expect(totalsOf(then, history(longAgo('metamask'), then), [...HELD, { id: 'u', source: 'address:0xb', usd: 500, priced: true }], USD, 1)?.without)
      .toEqual(['address:0xb']);
  });

  it('leave out a balance that had no price then, or has none now', () => {
    const h = history(point(NOW - DAY));
    const noEthPrice = { ...point(NOW - DAY), sources: ['manual', 'binance'] };
    noEthPrice.amounts.set('eth', 3);
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    expect(totalsOf(noEthPrice, h, more, USD, 1)).toEqual({ now: 51_250, then: 51_250, without: [] });
    const unpriced = [HELD[0], { ...HELD[1], usd: 0, priced: false }];
    expect(totalsOf(h.points[0], h, unpriced, USD, 1)).toEqual({ now: 50_000, then: 50_000, without: [] });
  });
});

describe('each holding\'s part in the change', () => {
  it('is its worth now less its worth then, in the currency asked for', () => {
    const h = history(point(NOW - DAY, { btc: 40_000, eur: 1.2 }));
    const parts = holdingChanges(h.points[0], h, HELD, USD, 1);
    expect(parts.get('btc')).toEqual({ change: 10_000, pct: 25, isNew: false, then: 40_000 });
    expect(parts.get('eur')?.change).toBeCloseTo(50);
    // in euros, at the rate of then for then and of now for now
    expect(holdingChanges(h.points[0], h, HELD, EUR, 1.25).get('btc')?.change).toBeCloseTo(50_000 / 1.25 - 40_000 / 1.2);
  });

  it('is all of it for a holding that wasn\'t there then, and unknown without a price then or now', () => {
    const h = history(point(NOW - DAY));
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }, { id: 'sol', source: 'binance', usd: 0, priced: false }];
    const parts = holdingChanges(h.points[0], h, more, USD, 1);
    expect(parts.get('eth')).toEqual({ change: 9_000, pct: null, isNew: true, then: 0 });
    expect(parts.has('sol')).toBe(false);
    const noEthPrice = { ...point(NOW - DAY), sources: ['manual', 'binance'] };
    noEthPrice.amounts.set('eth', 3);
    expect(holdingChanges(noEthPrice, h, more, USD, 1).has('eth')).toBe(false);
  });

  it('is unknown for a holding of a source the point may lack (taken before it had loaded), not new', () => {
    const h = history(longAgo('binance'), point(NOW - DAY, { complete: false }));
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    const parts = holdingChanges(h.points[1], h, more, USD, 1);
    expect(parts.has('eth')).toBe(false);
    expect(parts.get('btc')?.isNew).toBe(false);
    // complete without it: connected since, new
    expect(holdingChanges({ ...h.points[1], complete: true }, h, more, USD, 1).get('eth')?.isNew).toBe(true);
    // not complete, but the history first has the exchange after it: connected since, new
    const fresh = history(point(NOW - DAY, { complete: false }));
    expect(holdingChanges(fresh.points[0], fresh, more, USD, 1).get('eth')).toEqual({ change: 9_000, pct: null, isNew: true, then: 0 });
  });

  it('is none in a currency the point has no rate for', () => {
    const h = history(point(NOW - DAY, { eurRate: false }));
    expect(holdingChanges(h.points[0], h, HELD, EUR, 1.25).size).toBe(0);
  });
});

describe('the change of the total', () => {
  it('is counted for each period there is history for, the shortest first', () => {
    const h = history(point(NOW - 7 * DAY, { btc: 40_000 }), point(NOW - DAY, { btc: 49_000 }));
    const changes = totalChanges(h, HELD, USD, 1, NOW);
    expect(changes.map((c) => c.period)).toEqual(['24h', '7d']);
    expect(changes[0]).toEqual({ period: '24h', rung: { key: '24h', ms: DAY, label: '24 hours' }, since: NOW - DAY, point: changes[0].point, change: 1_000, pct: 1_000 / 50_250 * 100, without: [] });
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

  it('is over what there is where the history is shorter than a period: 7 days stands for 2 to 7, 30 days for 2 weeks to 30 days…', () => {
    const over = (...ago: number[]) => totalChanges(history(...ago.map((d) => point(NOW - d * DAY))), HELD, USD, 1, NOW)
      .map((c) => `${c.period}:${c.rung.key}`);
    expect(over(3)).toEqual(['7d:3d']);
    expect(over(1, 2)).toEqual(['24h:24h', '7d:2d']);
    // to the nearest rung, halfway between: 1.5 days is 2, 10 days 7, 11 days 2 weeks
    expect(over(1.5)).toEqual(['7d:2d']);
    expect(over(10)).toEqual(['7d:7d']);
    expect(over(11)).toEqual(['30d:2w']);
    expect(over(25)).toEqual(['30d:3w']);
    expect(over(26)).toEqual(['30d:30d']);
    expect(over(50)).toEqual(['3m:2m']);
    expect(over(240)).toEqual(['1y:8m']);
    // a year and half a month at most
    expect(over(379)).toEqual(['1y:1y']);
    expect(over(381)).toEqual([]);
    expect(over(2, 5, 40, 95, 200, 370)).toEqual(['7d:5d', '30d:30d', '3m:3m', '1y:1y']);
  });

  it('takes a point of the rung nearest the period first, a complete one before one with something missing only in a rung', () => {
    const h = history(point(NOW - 3 * DAY, { btc: 30_000 }), point(NOW - 7 * DAY, { btc: 20_000, complete: false }));
    expect(totalChanges(h, HELD, USD, 1, NOW).map((c) => [c.rung.key, c.since])).toEqual([['7d', NOW - 7 * DAY]]);
    // one that can't be counted from gives way to the next
    const noRate = history(point(NOW - 3 * DAY), point(NOW - 7 * DAY, { eurRate: false }));
    expect(totalChanges(noRate, HELD, EUR, 1.25, NOW).map((c) => c.rung.key)).toEqual(['3d']);
  });

  it('leaves out a point from the future, and one with no rate for the currency', () => {
    expect(totalChanges(history(point(NOW + 6 * DAY)), HELD, USD, 1, NOW)).toEqual([]);
    expect(totalChanges(history(point(NOW - DAY, { eurRate: false })), HELD, EUR, 1.25, NOW)).toEqual([]);
  });

  it('has no % when the total then wasn\'t above zero', () => {
    const h = history(point(NOW - DAY, { btcAmount: -1, btc: 50_000 }));
    expect(totalChanges(h, HELD, USD, 1, NOW)[0].pct).toBeNull();
  });

  it('takes a point of a shorter rung where the nearer one leaves out a source worth 5% or more, not for less; where all leave something out, the one that counts the most', () => {
    // 7 days ago: taken before the exchange had loaded; 6 days ago: complete, the exchange in it (3 ETH)
    const balancesOf = history().balances;
    const early = { ...point(NOW - 7 * DAY, { complete: false }), sources: ['manual'] };
    const full = { ...point(NOW - 6 * DAY, { btc: 40_000 }), sources: ['manual', 'binance'] };
    full.amounts.set('eth', 3);
    full.prices.set('crypto:ETH', 3_000);
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    const long = longAgo('binance');
    expect(totalChanges({ balances: balancesOf, points: [long, early, full] }, more, USD, 1, NOW).map((c) => [c.rung.key, c.change, c.without]))
      .toEqual([['6d', 10_000, []]]);
    // the exchange worth under 5% of the whole: 7 days, without it
    const less = [...HELD, { id: 'eth', source: 'binance', usd: 1_500, priced: true }];
    expect(totalChanges({ balances: balancesOf, points: [long, early, full] }, less, USD, 1, NOW).map((c) => [c.rung.key, c.without]))
      .toEqual([['7d', ['binance']]]);
    // the history's first with the exchange (connected 6 days ago): 7 days, all it holds a gain
    expect(totalChanges({ balances: balancesOf, points: [early, full] }, more, USD, 1, NOW).map((c) => [c.rung.key, c.change, c.without]))
      .toEqual([['7d', 9_000, []]]);
    // only points that leave something out: the one counting the most of what there is now, though farther
    const kraken = [...more, { id: 'k', source: 'ccxt:kraken', usd: 100, priced: true }];
    const lacksOne = { ...point(NOW - 6 * DAY, { complete: false }), sources: ['manual', 'binance'] };
    expect(totalChanges({ balances: balancesOf, points: [longAgo('binance', 'ccxt:kraken'), early, lacksOne] }, kraken, USD, 1, NOW).map((c) => [c.rung.key, c.without]))
      .toEqual([['6d', ['ccxt:kraken']]]);
  });

  it('takes the point that has a price for more of what there is now before a nearer one, but not for a speck of dust', () => {
    // 4 days ago, the history's first point: the ETH (on Binance) had no price yet; 3.6 days ago it had
    const balancesOf = history().balances;
    const first = { ...point(NOW - 4 * DAY, { complete: false }), sources: ['manual', 'binance'] };
    first.amounts.set('eth', 3);
    const later = { ...point(NOW - 3.6 * DAY, { btc: 40_000, complete: false }), sources: ['manual', 'binance'] };
    later.amounts.set('eth', 3);
    later.prices.set('crypto:ETH', 3_000);
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    expect(totalChanges({ balances: balancesOf, points: [first, later] }, more, USD, 1, NOW).map((c) => [c.rung.key, c.since, c.change]))
      .toEqual([['4d', NOW - 3.6 * DAY, 10_000]]);
    // what had no price then is a speck of the whole: the nearer one to the period's start, as before
    const speck = [...HELD, { id: 'eth', source: 'binance', usd: 20, priced: true }];
    expect(totalChanges({ balances: balancesOf, points: [first, later] }, speck, USD, 1, NOW).map((c) => c.since))
      .toEqual([NOW - 4 * DAY]);
  });

  it('counts a debt left out as much missing as a coin: a point without the card isn\'t taken before a complete one', () => {
    const balancesOf = new Map([...history().balances, ['card', { currency: 'UAH', name: 'Card', kind: 'fiat' as const, source: 'monobank' }]]);
    const full = { ...point(NOW - DAY), sources: ['manual', 'monobank'] };
    full.amounts.set('card', -40_000);
    full.prices.set('fiat:UAH', 0.025);
    const noCard = point(NOW - DAY + HOUR, { complete: false });
    const withCard = [...HELD, { id: 'card', source: 'monobank', usd: -1_000, priced: true }];
    expect(totalChanges({ balances: balancesOf, points: [full, noCard] }, withCard, USD, 1, NOW).map((c) => [c.since, c.without]))
      .toEqual([[NOW - DAY, []]]);
  });

  it('keeps to the rung nearest the period unless a shorter one counts much more of what there is now (5%)', () => {
    // a coin priced only lately: no older point has a price for it
    const balancesOf = new Map([...history().balances, ['tok', { currency: 'TOK', name: 'Token', kind: 'crypto' as const, source: 'manual' }]]);
    const at = (days: number, priced: boolean) => {
      const p = point(NOW - days * DAY);
      p.amounts.set('tok', 1);
      if (priced) p.prices.set('crypto:TOK', 1);
      return p;
    };
    const tok = (usd: number) => [...HELD, { id: 'tok', source: 'manual', usd, priced: true }];
    const points = [at(7, false), at(5, false), at(2, true)];
    // worth 2% of the whole: 7 days, without it
    expect(totalChanges({ balances: balancesOf, points }, tok(1_050), USD, 1, NOW).map((c) => c.rung.key)).toEqual(['7d']);
    // worth 10%: the 2 days that have it
    expect(totalChanges({ balances: balancesOf, points }, tok(5_700), USD, 1, NOW).map((c) => c.rung.key)).toEqual(['2d']);
  });

  it('says which sources it leaves out', () => {
    const h = history(longAgo('binance'), point(NOW - DAY, { btc: 40_000, complete: false }));
    const more = [...HELD, { id: 'eth', source: 'binance', usd: 9_000, priced: true }];
    expect(totalChanges(h, more, USD, 1, NOW).map((c) => [c.change, c.without])).toEqual([[10_000, ['binance']]]);
  });

  it('isn\'t there when there is nothing to compare: not "0%"', () => {
    // all fiat, with no rate then and none now
    const h = history({ ...point(NOW - DAY, { eurRate: false }), amounts: new Map([['eur', 1000]]) });
    expect(totalChanges(h, [{ ...HELD[1], usd: 0, priced: false }], USD, 1, NOW)).toEqual([]);
    // the only source left out: nothing is left to compare either
    const lacking = history({ ...longAgo('binance'), amounts: new Map() }, { ...point(NOW - DAY, { complete: false }), amounts: new Map() });
    expect(totalChanges(lacking, [{ id: 'eth', source: 'binance', usd: 9_000, priced: true }], USD, 1, NOW)).toEqual([]);
    // the next point of the rung is taken in its place
    const next = history({ ...point(NOW - DAY - HOUR, { eurRate: false }), amounts: new Map([['eur', 1000]]) }, point(NOW - DAY));
    expect(totalChanges(next, HELD, USD, 1, NOW).map((c) => c.since)).toEqual([NOW - DAY]);
  });

  it('is nothing without a history', () => {
    expect(totalChanges(null, HELD, USD, 1, NOW)).toEqual([]);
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
