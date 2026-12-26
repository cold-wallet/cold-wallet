import { BalanceHistory, HistoryPoint } from './balanceHistory';
import { type HeldNow, historyPointsDrawn, historySeries } from './historySeries';
import { USD } from '../ui/money';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 8, 12);
const EUR = { code: 'EUR', kind: 'fiat' as const };

function point(at: number, { btc = 50_000, eth = 3_000, eur = 1.25, complete = true, sources = ['manual', 'binance'],
                             amounts = { btc: 1, eth: 2, eur: 1000 } as Record<string, number> } = {}): HistoryPoint {
  return {
    at, complete, sources,
    prices: new Map([['crypto:BTC', btc], ['crypto:ETH', eth], ['fiat:EUR', eur]]),
    amounts: new Map(Object.entries(amounts)),
  };
}
const history = (...points: HistoryPoint[]): BalanceHistory => ({
  balances: new Map([
    ['btc', { currency: 'BTC', name: 'Cold', kind: 'crypto', source: 'manual' }],
    ['eth', { currency: 'ETH', name: 'Spot', kind: 'crypto', source: 'binance' }],
    ['eur', { currency: 'EUR', name: 'Savings', kind: 'fiat', source: 'manual' }],
  ]),
  points,
});
/** now: 1 BTC at $60 000, 2 ETH at $3 000, 1 000 EUR at $1.25 */
const HELD: HeldNow[] = [
  { id: 'btc', code: 'BTC', kind: 'crypto', usd: 60_000, priced: true },
  { id: 'eth', code: 'ETH', kind: 'crypto', usd: 6_000, priced: true },
  { id: 'eur', code: 'EUR', kind: 'fiat', usd: 1_250, priced: true },
];

describe('the history drawn', () => {
  it('is every point and now, oldest first: the total of each, in the currency shown', () => {
    const s = historySeries(history(point(NOW - 2 * DAY), point(NOW - DAY, { btc: 55_000 })), HELD, USD, 1, NOW, 'total');
    expect(s.times).toEqual([NOW - 2 * DAY, NOW - DAY, NOW]);
    expect(s.totals).toEqual([57_250, 62_250, 67_250]);
    expect(s.layers).toEqual([]);
    // in euros: each at the rate of its own time
    const e = historySeries(history(point(NOW - DAY, { eur: 1.1 })), HELD, EUR, 1.25, NOW, 'total');
    expect(e.totals[0]).toBeCloseTo(56_000 / 1.1 + 1_000);
    expect(e.totals[1]).toBeCloseTo(67_250 / 1.25);
  });

  it('is in layers that add up to the total: by type, by currency, each holding', () => {
    const h = history(point(NOW - DAY));
    const type = historySeries(h, HELD, USD, 1, NOW, 'type');
    // fiat at the bottom, as the donut has it first
    expect(type.layers.map((l) => [l.key, l.label, l.values])).toEqual([
      ['type:fiat', 'Fiat', [1_250, 1_250]],
      ['type:crypto', 'Crypto', [56_000, 66_000]],
    ]);
    const currency = historySeries(h, HELD, USD, 1, NOW, 'currency');
    expect(currency.layers.map((l) => l.key)).toEqual(['cur:fiat:EUR', 'cur:crypto:BTC', 'cur:crypto:ETH']);
    const holding = historySeries(h, HELD, USD, 1, NOW, 'holding');
    expect(holding.layers.map((l) => [l.key, l.label])).toEqual([
      ['hold:eur', 'EUR'], ['hold:btc', 'BTC'], ['hold:eth', 'ETH'],
    ]);
    holding.times.forEach((_, i) => expect(holding.layers.reduce((sum, l) => sum + l.values[i], 0)).toBeCloseTo(holding.totals[i]));
  });

  it('has stocks as a type of their own, above the coins; a stock and a coin of one code are two', () => {
    const p = point(NOW - DAY, { amounts: { btc: 1, eur: 1000, t: 10, coin: 5 } });
    p.prices.set('stock:T', 28).set('crypto:T', 2);
    const h = history(p);
    h.balances.set('t', { currency: 'T', name: 'AT&T', kind: 'stock', source: 'manual' }).set('coin', { currency: 'T', name: 'Threshold', kind: 'crypto', source: 'manual' });
    const now: HeldNow[] = [{ id: 't', code: 'T', kind: 'stock', usd: 300, priced: true }, ...HELD.filter((x) => x.id !== 'eth'), { id: 'coin', code: 'T', kind: 'crypto', usd: 10, priced: true }];
    expect(historySeries(h, now, USD, 1, NOW, 'type').layers.map((l) => [l.key, l.label, l.values])).toEqual([
      ['type:fiat', 'Fiat', [1_250, 1_250]], ['type:crypto', 'Crypto', [50_010, 60_010]], ['type:stock', 'Stocks', [280, 300]],
    ]);
    expect(historySeries(h, now, USD, 1, NOW, 'currency').layers.map((l) => l.key)).toEqual(['cur:fiat:EUR', 'cur:crypto:BTC', 'cur:crypto:T', 'cur:stock:T']);
  });

  it('keeps a holding sold since: worth nothing now', () => {
    const h = history(point(NOW - DAY));
    const s = historySeries(h, HELD.filter((x) => x.id !== 'eth'), USD, 1, NOW, 'holding');
    const eth = s.layers.find((l) => l.key === 'hold:eth');
    expect(eth).toMatchObject({ label: 'ETH', values: [6_000, 0] });
  });

  it('values a balance whose price a point lacks at the last price before it, or not at all', () => {
    const lacking = point(NOW - DAY, { btc: 55_000 });
    lacking.prices.delete('crypto:BTC');
    const s = historySeries(history(point(NOW - 2 * DAY), lacking), HELD, USD, 1, NOW, 'total');
    expect(s.totals[1]).toBe(57_250);
    const first = historySeries(history(lacking), HELD, USD, 1, NOW, 'total');
    expect(first.totals[0]).toBe(7_250);
  });

  it('leaves out a point that lacks a source the points around it have, not one that lacks only a price', () => {
    const before = point(NOW - 3 * DAY);
    const short = point(NOW - 2 * DAY, { complete: false, sources: ['manual'], amounts: { btc: 1, eur: 1000 } });
    const after = point(NOW - DAY);
    expect(historySeries(history(before, short, after), HELD, USD, 1, NOW, 'total').times)
      .toEqual([NOW - 3 * DAY, NOW - DAY, NOW]);
    const priceless = point(NOW - 2 * DAY, { complete: false });
    expect(historySeries(history(before, priceless, after), HELD, USD, 1, NOW, 'total').times).toHaveLength(4);
    // (one at either end: what is beside it is all there is to go by)
    expect(historySeries(history(short, after), HELD, USD, 1, NOW, 'total').times).toEqual([NOW - DAY, NOW]);
  });

  it('leaves out one that lacks an address, after a point saved under MetaMask, which had them all', () => {
    const old = point(NOW - 3 * DAY, { sources: ['manual', 'metamask'] });
    const short = point(NOW - 2 * DAY, { complete: false, sources: ['manual', 'address:0xa'], amounts: { btc: 1, eur: 1000 } });
    const after = point(NOW - DAY, { sources: ['manual', 'address:0xa', 'address:0xb'] });
    expect(historySeries(history(old, short, after), HELD, USD, 1, NOW, 'total').times)
      .toEqual([NOW - 3 * DAY, NOW - DAY, NOW]);
    // with every address, it is drawn
    const all = { ...short, sources: ['manual', 'address:0xa', 'address:0xb'] };
    expect(historySeries(history(old, all, after), HELD, USD, 1, NOW, 'total').times).toHaveLength(4);
  });

  it('starts where there is a rate for the currency, and leaves out what comes after now', () => {
    const noRate = point(NOW - 2 * DAY);
    noRate.prices.delete('fiat:EUR');
    const s = historySeries(history(noRate, point(NOW - DAY), point(NOW + HOUR)), HELD, EUR, 1.25, NOW, 'total');
    expect(s.times).toEqual([NOW - DAY, NOW]);
  });

  it('says which of its times are points of the history, and which sources each taken before they had loaded lacks', () => {
    // (Kraken added since: no point lacks it)
    const held = [...HELD.map((h) => ({ ...h, source: h.id === 'eth' ? 'binance' : 'manual' })),
      { id: 'k', code: 'BTC', kind: 'crypto' as const, usd: 100, priced: true, source: 'kraken' }];
    const early = { complete: false, sources: ['manual'] };
    const s = historySeries(history(point(NOW - 3 * DAY, early), point(NOW - 2 * DAY, early), point(NOW - DAY)), held, USD, 1, NOW, 'total');
    expect(s.recorded).toBe(3);
    expect(s.times).toHaveLength(4);
    expect(s.lacks).toEqual([['binance'], ['binance'], []]);
    // with no complete point after it: those of now it lacks
    const none = historySeries(history(point(NOW - 3 * DAY, early), point(NOW - 2 * DAY, early)), held, USD, 1, NOW, 'total');
    expect(none.lacks).toEqual([['binance', 'kraken'], ['binance', 'kraken']]);
    // a point at now gives way to now: not one of them
    const at = historySeries(history(point(NOW - DAY), point(NOW)), held, USD, 1, NOW, 'total');
    expect([at.recorded, at.gaveWay, at.times.length, at.lacks.length]).toEqual([1, 1, 2, 1]);
    // and so does one from the same 15 minutes, as it is recorded again in place of it: a minute before, of
    // other prices (or not all loaded yet), it is no step beside now; one from the 15 minutes before is a point
    const MINUTE = 60_000;
    for (const [at, drawn] of [[NOW + 14 * MINUTE - 1, false], [NOW + MINUTE, false], [NOW - 1, true], [NOW - 14 * MINUTE, true]] as const) {
      const s = historySeries(history(point(NOW - DAY), point(at, { btc: 61_000 })), held, USD, 1, NOW + 14 * MINUTE, 'total');
      expect([at - NOW, s.times]).toEqual([at - NOW, drawn ? [NOW - DAY, at, NOW + 14 * MINUTE] : [NOW - DAY, NOW + 14 * MINUTE]]);
      expect([s.recorded, s.gaveWay, s.lacks.length, s.leftAfter.length]).toEqual(drawn ? [2, 0, 2, 2] : [1, 1, 1, 1]);
      // (and is counted among those left without the other)
      expect(s.leftAfter[0]).toBe(1);
    }
    // no rate now: all of them are
    expect(historySeries(history(point(NOW - DAY)), held, EUR, NaN, NOW, 'total').recorded).toBe(1);
  });

  it('says how many points would be drawn without each: one next to it may become a dip, or stop being one', () => {
    const lacking = { complete: false, sources: ['manual'] };
    // A and B were taken before Binance had loaded; C after: B is drawn, as A lacks Binance too
    const s = historySeries(history(point(NOW - 3 * DAY, lacking), point(NOW - 2 * DAY, lacking), point(NOW - DAY)), HELD, USD, 1, NOW, 'total');
    expect(s.recorded).toBe(3);
    // without A, B is a dip beside C, and without B so is A: 1 left either way; without C, 2 (lacking the same)
    expect(s.leftAfter).toEqual([1, 1, 2]);
    // a dip between two others is no point drawn, nor is it beside either of them alone: 1 left without one
    const d = historySeries(history(point(NOW - 3 * DAY), point(NOW - 2 * DAY, lacking), point(NOW - DAY)), HELD, USD, 1, NOW, 'total');
    expect(d.times).toHaveLength(3);
    expect(d.leftAfter).toEqual([1, 1]);
    // every mix of 5 points, some lacking Binance, some the rate of the euro, in dollars and in euros: as many
    // as are drawn, and as many as are drawn of the others
    const noRate = (p: HistoryPoint): HistoryPoint => ({ ...p, prices: new Map([...p.prices].filter(([k]) => k !== 'fiat:EUR')) });
    for (let mix = 0; mix < 1024; mix++) {
      const points = [0, 1, 2, 3, 4].map((k) => {
        const p = point(NOW - (5 - k) * DAY, mix & (1 << k) ? lacking : {});
        return mix & (1 << (k + 5)) ? noRate(p) : p;
      });
      for (const currency of [USD, EUR]) {
        const m = historySeries(history(...points), HELD, currency, 1.25, NOW, 'total');
        const drawn = points.filter((p) => m.times.includes(p.at));
        expect(m.recorded).toBe(historyPointsDrawn(history(...points), NOW, currency));
        expect(m.leftAfter).toEqual(drawn.map((p) => historyPointsDrawn(history(...points.filter((q) => q !== p)), NOW, currency)));
      }
    }
    expect(historyPointsDrawn(history(point(NOW - 3 * DAY), point(NOW - 2 * DAY, lacking), point(NOW - DAY)), NOW, USD)).toBe(2);
    expect(historyPointsDrawn(history(point(NOW - DAY), point(NOW + DAY)), NOW, USD)).toBe(1);
    expect(historyPointsDrawn(null, NOW, USD)).toBe(0);
    // in euros, from the first with a rate for it
    expect(historyPointsDrawn(history(noRate(point(NOW - 2 * DAY)), point(NOW - DAY)), NOW, EUR)).toBe(1);
  });

  it('counts a debt in the total but in no layer', () => {
    const held = [...HELD, { id: 'loan', code: 'USDT', kind: 'crypto' as const, usd: -10_000, priced: true }];
    const s = historySeries(history(), held, USD, 1, NOW, 'type');
    expect(s.totals).toEqual([57_250]);
    expect(s.layers.find((l) => l.key === 'type:crypto')?.values).toEqual([66_000]);
  });

  it('is only the history where there is no rate for the currency now, and only now without a history', () => {
    expect(historySeries(history(point(NOW - DAY)), HELD, EUR, NaN, NOW, 'total').times).toEqual([NOW - DAY]);
    expect(historySeries(null, HELD, USD, 1, NOW, 'total')).toEqual({ times: [NOW], totals: [67_250], layers: [], recorded: 0, gaveWay: 0, lacks: [], leftAfter: [] });
  });
});
