import AssetDTO, { AssetType } from '../domain/AssetDTO';
import PriceService from '../services/PriceService';
import MonobankCurrencyResponse from '../integrations/monobank/MonobankCurrencyResponse';
import { assetSlices, barSegments, changeSegs, chartData, classNet, classSlices, combinedChange, displayScale, heldClasses, searchNames, sidebarGroups, sliceDegrees, sumAmounts, totalUsd, valueAssets, withOthers, type ArcSeg, type Valued } from './portfolio';
import { HEAT } from './palette';

const asset = (currency: string, amount: string, type: AssetType) => new AssetDTO(currency, currency, amount, currency, 8, type);
const rate = (a: number, b: number, cross: number) => ({ currencyCodeA: a, currencyCodeB: b, rateCross: cross, rateBuy: cross, rateSell: cross } as MonobankCurrencyResponse);
// EUR = 50 UAH, USD = 40 UAH; BTC = 50 000 EUR
const fx = [rate(978, 980, 50), rate(840, 980, 40)];
const holdings = [asset('USD', '100', AssetType.fiat), asset('BTC', '1', AssetType.crypto), asset('EUR', '10', AssetType.fiat)];

describe('valueAssets without every price', () => {
  it('marks holdings it can price and counts only those', () => {
    const ps = new PriceService({ BTCEUR: '50000' }, fx, {}, {});
    const v = valueAssets(holdings, ps);
    expect(v.every((h) => h.priced)).toBe(true);
    expect(totalUsd(v)).toBeCloseTo(100 + 62_500 + 12.5);
  });

  it('leaves a holding without a price at 0 and says so, instead of a made-up value', () => {
    // FX rates not fetched yet: only USD itself is known
    const v = valueAssets(holdings, new PriceService({ BTCEUR: '50000' }, [], {}, {}));
    expect(v.map((h) => [h.code, h.priced, h.usd])).toEqual([['USD', true, 100], ['BTC', false, 0], ['EUR', false, 0]]);
    expect(totalUsd(v)).toBe(100);
  });

  it('does not price a coin no source knows', () => {
    const v = valueAssets([asset('NOPE', '5', AssetType.crypto)], new PriceService({ BTCEUR: '50000' }, fx, {}, {}));
    expect(v[0].priced).toBe(false);
    expect(v[0].usd).toBe(0);
  });
});

describe('sidebarGroups without prices', () => {
  it('counts what a group sum leaves out and whether a price may still come', () => {
    const noFx = new PriceService({ BTCEUR: '50000' }, [], {}, {});
    const [g] = sidebarGroups(valueAssets([asset('USD', '5', AssetType.fiat), asset('EUR', '1', AssetType.fiat)], noFx, false, () => true), '');
    expect([g.sum, g.unpriced, g.pending]).toEqual([5, 1, true]);
    const [none] = sidebarGroups(valueAssets([asset('EUR', '1', AssetType.fiat)], noFx, false, () => false), '');
    expect([none.unpriced, none.pending]).toEqual([1, false]);
  });
});

describe('sidebarGroups searched', () => {
  it('finds an exchange\'s holdings by its name or its id, and an address\'s not by the word "address"', () => {
    const fx = new PriceService({}, [], {}, {});
    const held = new AssetDTO('revolutx_EUR SPOT', 'EUR', '1', 'EUR SPOT', 2, AssetType.fiat, false, false, false, true, 'revolutx');
    const there = Object.assign(new AssetDTO('a ETH', 'ETH', '1', 'ETH', 8, AssetType.crypto), { address: '0x00000000000000000000000000000000000000ab' });
    const found = (q: string) => sidebarGroups(valueAssets([held, there], fx, false, () => false), q).map((g) => g.label);
    expect([found('Revolut X'), found('revolutx'), found('address')]).toEqual([['Revolut X'], ['Revolut X'], []]);
  });
});

describe('valueAssets: prices on the way', () => {
  const noFx = new PriceService({}, [], {}, {});
  const mm = (code: string) => Object.assign(asset(code, '3', AssetType.crypto), { isMetaMaskAsset: true });

  it('marks a holding without a price as pending while one may still arrive', () => {
    const [h] = valueAssets([asset('EUR', '1', AssetType.fiat)], noFx, false, () => true);
    expect([h.priced, h.pending]).toEqual([false, true]);
  });

  it('keeps a MetaMask token whose price is loading, and hides one no source prices', () => {
    const loading = valueAssets([mm('REAL')], noFx, true, () => true);
    expect(loading.map((h) => h.code)).toEqual(['REAL']);
    expect(valueAssets([mm('SCAM')], noFx, true, () => false)).toEqual([]);
  });
});

describe('the classes a portfolio holds', () => {
  const h = (kind: string, usd: number, priced = true) => ({ kind, usd, priced }) as unknown as Valued;
  const keys = (v: Valued[]) => heldClasses(classSlices(v.filter((x) => x.usd > 0), totalUsd(v.filter((x) => x.usd > 0))), v).map((c) => c.key);

  it('are the classes with something worth anything, or still waiting for a price', () => {
    expect(keys([h('crypto', 100), h('fiat', 50)])).toEqual(['fiat', 'crypto']);
    expect(keys([h('crypto', 100)])).toEqual(['crypto']);
    expect(keys([h('crypto', 100), h('fiat', 0, false)])).toEqual(['fiat', 'crypto']);
  });

  it('a portfolio of nothing but a debt has that debt\'s class (no empty card for the other)', () => {
    expect(keys([h('fiat', -5000)])).toEqual(['fiat']);
  });

  it('a debt alone makes no class: it only counts in the sums', () => {
    const v = [h('crypto', 100), h('fiat', -40)];
    expect(keys(v)).toEqual(['crypto']);
    expect(totalUsd(v)).toBe(60);
  });

  it("a class's sum counts its debts, as the total does", () => {
    const v = [h('fiat', 500), h('fiat', -200), h('crypto', 100)];
    expect(classNet(v, 'fiat')).toBe(300);
    expect(classNet(v, 'fiat') + classNet(v, 'crypto')).toBe(totalUsd(v));
  });
});

describe("a card's bar", () => {
  const part = (key: string, usd: number) => ({ key, label: key, usd, color: '#' + key });

  it('draws every currency while there are few', () => {
    expect(barSegments([part('A', 5), part('B', 10)]).map((p) => p.key)).toEqual(['B', 'A']);
  });

  it('keeps the biggest and joins the rest into one "other" segment', () => {
    const many = Array.from({ length: 35 }, (_, i) => part('T' + i, 35 - i));
    const bar = barSegments(many);
    expect(bar).toHaveLength(7);
    expect(bar.slice(0, 6).map((p) => p.key)).toEqual(['T0', 'T1', 'T2', 'T3', 'T4', 'T5']);
    expect(bar[6].key).toBe('__other');
    expect(bar[6].usd).toBe(many.slice(6).reduce((s, p) => s + p.usd, 0));
  });
});

describe('sidebarGroups search', () => {
  const noFx = new PriceService({}, [], {}, {});
  const named = (currency: string, name: string) => new AssetDTO(currency + name, currency, '1', name, 2, AssetType.fiat);
  const held = valueAssets([named('UAH', 'UAH fop'), named('UAH', 'UAH Travel jar'), named('BTC', 'BTC')], noFx);
  const found = (q: string, nameOf?: (h: Valued) => string) =>
    sidebarGroups(held, q, nameOf).flatMap((g) => g.items.map((h) => h.asset.name));

  it('finds a holding by its name, as its row shows it', () => {
    expect(found('fop')).toEqual(['UAH fop']);
    expect(found('travel')).toEqual(['UAH Travel jar']);
  });
  it('finds one by the name its row shows in place of a bare code', () => {
    expect(found('bitcoin', (h) => (h.code === 'BTC' ? 'Bitcoin' : h.asset.name))).toEqual(['BTC']);
  });
  it('still finds by currency and by source', () => {
    expect(found('uah')).toHaveLength(2);
    expect(found('manual')).toHaveLength(3);
  });
});

describe('displayScale', () => {
  const priced = (usd: number) => ({ usdOf: (_c: string, _k: string, amount = 1) => amount * usd } as unknown as PriceService);
  const coin = (scale: number) => new AssetDTO('c', 'C', '1', 'C', scale, AssetType.crypto);

  it('shows only decimals worth a cent or more', () => {
    expect(displayScale(coin(8), priced(1))).toBe(2); // a stablecoin
    expect(displayScale(coin(8), priced(90_000))).toBe(6); // BTC
    expect(displayScale(coin(8), priced(0.3))).toBe(1);
  });
  it('none for a coin under 10 cents: its decimals are worth less than a cent', () => {
    expect(displayScale(coin(8), priced(0.05))).toBe(0);
    expect(displayScale(coin(8), priced(0.00001))).toBe(0); // PEPE
  });
  it("never more than the currency's own precision", () => {
    expect(displayScale(coin(4), priced(90_000))).toBe(4);
  });
  it('falls back to that precision without a price', () => {
    expect(displayScale(coin(5), priced(NaN))).toBe(5);
  });
});

describe('searchNames', () => {
  const noFx = new PriceService({}, [], {}, {});
  const coins = { BTC: { name: 'Bitcoin' } };
  const crypto = (name: string) => new AssetDTO('BTC' + name, 'BTC', '1', name, 8, AssetType.crypto);
  const held = valueAssets([crypto('BTC Spot'), crypto('BTC'), new AssetDTO('u', 'UAH', '1', 'UAH fop', 2, AssetType.fiat)], noFx);
  const found = (q: string) => sidebarGroups(held, q, (h) => searchNames(h, coins)).flatMap((g) => g.items.map((h) => h.asset.name));

  it("finds every holding of a currency by the currency's full name", () => {
    expect(found('bitcoin').sort()).toEqual(['BTC', 'BTC Spot']);
    expect(found('hryvnia')).toEqual(['UAH fop']);
  });
  it("finds a coin by CoinGecko's name too where the one shown is another, or has its note left out", () => {
    const list = { ETH: { name: 'Ethereum' }, POL: { name: 'POL (ex-MATIC)' } };
    const coinsHeld = valueAssets([new AssetDTO('e', 'ETH', '1', 'ETH Spot', 8, AssetType.crypto, true), new AssetDTO('p', 'POL', '1', 'POL', 8, AssetType.crypto)], noFx);
    const shownAs = (q: string) => sidebarGroups(coinsHeld, q, (h) => searchNames(h, list)).flatMap((g) => g.items.map((h) => h.asset.name));
    expect(shownAs('ethereum')).toEqual(['ETH Spot']);
    expect(shownAs('ether')).toEqual(['ETH Spot']);
    expect(shownAs('matic')).toEqual(['POL']);
    expect(shownAs('polygon')).toEqual(['POL']);
  });
  it('finds one by the name its row shows', () => {
    expect(searchNames(held[1], coins)).toContain('Bitcoin');
    expect(found('fop')).toEqual(['UAH fop']);
  });
});

describe('a coin whose ticker is a fiat code', () => {
  // the lek: 1 ALL = 0.4 UAH = $0.01; a coin with the ticker ALL: $3
  const ps = new PriceService({ ALLUSDT: '3' }, [...fx, rate(8, 980, 0.4)], {}, {});
  const lek = new AssetDTO('lek', 'ALL', '100', 'Cash', 2, AssetType.fiat);
  const token = new AssetDTO('tok', 'ALL', '100', 'Token', 8, AssetType.crypto, false, false, false, false, null, true);
  const [cash, coin] = valueAssets([lek, token], ps);

  it('is priced as the coin, the fiat as the fiat', () => {
    expect(cash.usd).toBeCloseTo(1);
    expect(coin.usd).toBeCloseTo(300);
    expect(coin.unitUsd).toBeCloseTo(3);
  });

  it("gets its decimals from its own price, not the fiat's", () => {
    expect(displayScale(token, ps)).toBe(2);
    expect(displayScale(new AssetDTO('t2', 'ALL', '1', 'T', 8, AssetType.crypto), new PriceService({ ALLUSDT: '90000' }, [], {}, {}))).toBe(6);
  });

  it('is a currency of its own in the charts', () => {
    const total = cash.usd + coin.usd;
    const slices = assetSlices([cash, coin], total);
    expect(slices.map((a) => [a.label, a.kind])).toEqual([['ALL', 'fiat'], ['ALL', 'crypto']]);
    const chart = chartData([cash, coin], slices, classSlices([cash, coin], total), total);
    expect(chart.curSegs.map((c) => c.key)).toEqual(['cur:fiat:ALL', 'cur:crypto:ALL']);
  });

  it("names a holding on a tile with its ticker and its coin's name, where that is known", () => {
    const total = cash.usd + coin.usd;
    const slices = assetSlices([cash, coin], total);
    const tiles = (coinOf?: (h: typeof cash) => string | undefined) =>
      chartData([cash, coin], slices, classSlices([cash, coin], total), total, undefined, coinOf).leafSegs.map((l) => [l.short, l.tile]);
    // (one with a name of its own keeps it: "Cash"; one its coin names, by its ticker and the coin's name)
    expect(tiles((h) => (h.kind === 'fiat' ? 'Albanian lek' : 'All Token'))).toEqual([['Cash', 'Cash'], ['ALL', 'ALL All Token']]);
    // (its ticker alone where the coin's name isn't known, or is its ticker)
    expect(tiles((h) => (h.kind === 'fiat' ? undefined : 'ALL'))).toEqual([['Cash', 'Cash'], ['ALL', 'ALL']]);
    expect(tiles()).toEqual([['Cash', 'Cash'], ['ALL', 'ALL']]);
  });
});

describe('sumAmounts', () => {
  it('adds amounts up to the decimals they have, without float leftovers', () => {
    expect(sumAmounts(['3651.78', '3444.84'])).toBe('7096.62');
    expect(sumAmounts(['93.714', '74.406'])).toBe('168.120');
    expect(sumAmounts(['5', '2.5'])).toBe('7.5');
    expect(sumAmounts(['1e-7', '0.5'])).toBe('0.5000001');
  });
});

describe('sliceDegrees', () => {
  const sum = (d: number[]) => d.reduce((s, x) => s + x, 0);

  it('is each holding’s share of 360° where every slice is wide enough', () => {
    expect(sliceDegrees([300, 100, 100, 0], 500)).toEqual([216, 72, 72, 0]);
  });

  it('draws a holding too small to be seen 1.5° wide, taken from the others by their shares', () => {
    // 100 EUR among $12,690: 0.86% would be 3.1°, drawn as it is; $5 would be 0.14°
    const d = sliceDegrees([12_000, 685, 5], 12_690);
    expect(d[2]).toBe(1.5);
    expect(sum(d)).toBeCloseTo(360, 9);
    expect(d[0] / d[1]).toBeCloseTo(12_000 / 685, 9);
  });

  it('gives many tiny ones a tenth of the circle together at most', () => {
    const d = sliceDegrees([10_000, ...Array(40).fill(1)], 10_040);
    expect(d[1]).toBeCloseTo(0.9, 9);
    expect(d[0]).toBeCloseTo(324, 9);
  });

  it('widens them so even where there are too many for each to have 1.5°', () => {
    // 250 tokens of $0.10 beside $10,000: 250 × 1.5° is more than the circle
    const d = sliceDegrees([10_000, ...Array(250).fill(0.1)], 10_025);
    expect(d[1]).toBeCloseTo(36 / 250, 9);
    expect(d[0]).toBeCloseTo(324, 9);
  });

  it('never draws a holding wide enough as it is as thin as dust beside it', () => {
    // 1.53° each: wide enough; fifty $0.30 tokens beside them, 0.01° each
    const usd = [...Array(5).fill(1_800), ...Array(10).fill(40), ...Array(50).fill(0.3)];
    const d = sliceDegrees(usd, usd.reduce((s, u) => s + u, 0));
    expect(d[20]).toBeCloseTo(0.6, 9);
    expect(d[5]).toBeGreaterThan(1.4);
    // (scaled with the big ones, which give the dust its room)
    expect(d[5] / d[0]).toBeCloseTo(40 / 1_800, 9);
    expect(sum(d)).toBeCloseTo(360, 9);
  });

  it('draws equal holdings equally', () => {
    const usd = [...Array(5).fill(1_800), ...Array(25).fill(40)];
    const d = sliceDegrees(usd, usd.reduce((s, u) => s + u, 0));
    expect(new Set(d.slice(5).map((x) => x.toFixed(9))).size).toBe(1);
  });

});

describe('withOthers', () => {
  const leaf = (id: string, kind: 'fiat' | 'crypto', pct: number, extra: Partial<ArcSeg> = {}): ArcSeg =>
    ({ a0: 0, a1: 0, key: 'hold:' + id, id, kind, label: id.toUpperCase(), usd: pct * 100, pct, color: '#' + id.padEnd(6, '0'), ...extra });

  it('makes the holdings of a type under 0.5%, two or more, one tile, the biggest first', () => {
    const tiles = withOthers([leaf('a', 'fiat', 60), leaf('b', 'fiat', 0.3), leaf('c', 'crypto', 39), leaf('d', 'crypto', 0.4), leaf('e', 'crypto', 0.2), leaf('f', 'crypto', 0.1)]);
    // (one small fiat holding alone keeps its own tile)
    expect(tiles.map((t) => t.key)).toEqual(['hold:a', 'hold:b', 'hold:c', 'others:crypto']);
    const others = tiles[3];
    expect(others.label).toBe('Other crypto');
    expect(others.pct).toBeCloseTo(0.7, 9);
    expect(others.usd).toBeCloseTo(70, 9);
    expect((others.members as ArcSeg[]).map((m) => m.key)).toEqual(['hold:d', 'hold:e', 'hold:f']);
    expect(others.color).toBe('#d00000');
  });

  it('names it by its type where there is no other of it', () => {
    expect(withOthers([leaf('a', 'fiat', 99.6), leaf('b', 'crypto', 0.3), leaf('c', 'crypto', 0.1)])[1].label).toBe('Crypto');
  });

  it('gives it, in the change view, their change together, colored on the holdings\' scale', () => {
    const d = (change: number, then: number) => ({ change, then, pct: then ? (change / then) * 100 : null, isNew: !then });
    const tiles = withOthers([
      leaf('a', 'fiat', 99, { delta: d(-100, 1_000) }),
      leaf('b', 'fiat', 0.3, { delta: d(6, 20) }), leaf('c', 'fiat', 0.2, { delta: d(-2, 12) }), leaf('e', 'fiat', 0.1, { delta: undefined }),
    ]);
    expect(tiles[1].delta).toEqual({ change: 4, then: 32, pct: 12.5, isNew: false });
    expect(tiles[1].color).not.toBe(HEAT.none);
  });

  it('says, in the change view, that their change isn\'t known as their source hadn\'t loaded then; where only some, neither reason', () => {
    const leaves = [leaf('a', 'fiat', 99.5), leaf('b', 'crypto', 0.3), leaf('c', 'crypto', 0.2)];
    const segs = changeSegs(leaves, new Map(), new Set(['b', 'c']));
    expect(segs.map((l) => !!l.notLoaded)).toEqual([false, true, true]);
    expect(withOthers(segs)[1].notLoaded).toBe(true);
    // one of them had no price then: neither reason alone
    expect(withOthers(changeSegs(leaves, new Map(), new Set(['b'])))[1].notLoaded).toBe('some');
    expect(withOthers(changeSegs(leaves, new Map()))[1].notLoaded).toBeUndefined();
  });

  it('is the holdings as they are where none is that small', () => {
    const leaves = [leaf('a', 'fiat', 60), leaf('b', 'crypto', 40)];
    expect(withOthers(leaves)).toEqual(leaves);
  });
});

describe('combinedChange', () => {
  it('adds up what is known: new ones a gain of their whole worth, no % where none was held then', () => {
    expect(combinedChange([{ change: 10, then: 40, pct: 25, isNew: false }, { change: 5, then: 0, pct: null, isNew: true }, undefined]))
      .toEqual({ change: 15, then: 40, pct: 37.5, isNew: false });
    expect(combinedChange([{ change: 5, then: 0, pct: null, isNew: true }])).toEqual({ change: 5, then: 0, pct: null, isNew: true });
    expect(combinedChange([undefined])).toBeUndefined();
  });
});
