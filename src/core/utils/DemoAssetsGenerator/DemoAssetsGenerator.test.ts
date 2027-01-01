import { buildDemoUserDataHolder, createDemoAssets, createDemoBinanceAssets, createDemoMetamaskAssets, createDemoMonobankAssets, createDemoOkxAssets, createDemoStocks, DEMO_COINS, DEMO_STOCKS } from './index';
import { AssetType } from '../../domain/AssetDTO';
import { paperOf } from '../../components/coldWallet/useHeldStocks';
import { assetSource, isManual } from '../../ui/visual';
import { plainData } from '../../services/storedWallet';
import { okxAssetPart } from '../../integrations/okx/okxApiClient';

describe('demo OKX holdings', () => {
  it('look like real OKX holdings: one per coin, so each offers its single-coin refresh', () => {
    for (let i = 0; i < 50; i++) {
      const assets = createDemoOkxAssets();
      const ids = assets.map((a) => a.id);
      expect(new Set(ids).size).toBe(ids.length);
      assets.forEach((a) => expect(okxAssetPart(a.id)).toEqual({ part: 'spot', ccy: a.currency }));
    }
  });
});

describe('the demo\'s own holdings', () => {
  it('belong to no integration, so switching one off never leaves them behind', () => {
    for (let i = 0; i < 50; i++) {
      createDemoAssets().forEach((a) => {
        expect([a.isBinanceAsset, a.isMonobankAsset, a.isOkxAsset, a.isCcxtAsset, a.isMetaMaskAsset]).toEqual([false, false, false, false, false]);
      });
    }
  });
});

describe('demo Monobank holdings', () => {
  it('are fiat only, as a bank\'s are', () => {
    for (let i = 0; i < 50; i++) {
      createDemoMonobankAssets().forEach((a) => {
        expect(a.type).toBe(AssetType.fiat);
        expect(a.isMonobankAsset).toBe(true);
      });
    }
  });
});

describe('demo Binance holdings', () => {
  it('one balance per coin, as a Binance account has', () => {
    for (let i = 0; i < 50; i++) {
      const coins = createDemoBinanceAssets().map((a) => a.currency);
      expect(new Set(coins).size).toBe(coins.length);
    }
  });
});

describe('demo amounts and coins', () => {
  afterEach(() => vi.restoreAllMocks());

  it('never come out as zero, so a demo always opens', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(() => createDemoAssets()).not.toThrow();
    expect(() => createDemoMonobankAssets()).not.toThrow();
    expect(() => createDemoBinanceAssets()).not.toThrow();
  });

  it('reach the first and the last coin of the list alike', () => {
    // each of the 11 coins gets 1/11 of the range: 0.06 is still the first, 0.93 already the last
    // (rounding gave the two ends half a share each: 0.06 was ETH, 0.93 XLM)
    vi.spyOn(Math, 'random').mockReturnValue(0.06);
    expect(createDemoOkxAssets()[0].currency).toBe('BTC');
    vi.spyOn(Math, 'random').mockReturnValue(0.93);
    expect(createDemoOkxAssets()[0].currency).toBe('ADA');
  });
});

describe('demo holding names', () => {
  it('never repeat within a group, so its rows tell one holding from another', () => {
    for (let i = 0; i < 50; i++) {
      [createDemoAssets(), createDemoMonobankAssets(), createDemoMetamaskAssets()].forEach((group) => {
        const shown = group.map((a) => a.name.slice(a.currency.length + 1));
        expect(new Set(shown).size).toBe(shown.length);
      });
    }
  });
});

describe('the demo\'s stocks', () => {
  it('are a few different papers typed in by hand, each with what its price is asked by', () => {
    for (let i = 0; i < 50; i++) {
      const stocks = createDemoStocks();
      expect(stocks.length).toBeGreaterThanOrEqual(2);
      expect(stocks.length).toBeLessThanOrEqual(4);
      expect(new Set(stocks.map((a) => a.currency)).size).toBe(stocks.length);
      stocks.forEach((a) => {
        expect(isManual(a)).toBe(true);
        expect(assetSource(a).key).toBe(assetSource(createDemoAssets()[0]).key);
        const of = DEMO_STOCKS.find((s) => s.ticker === a.currency);
        expect(paperOf(a)).toEqual({ id: of?.id, ticker: of?.ticker, type: of?.type });
        expect(a.name).toBe(of?.name);
        // whole shares, as most people have them
        expect(+a.amount).toBeGreaterThanOrEqual(1);
        expect(Number.isInteger(+a.amount)).toBe(true);
      });
    }
  });

  it('are in every demo, a fund among those it may have', () => {
    const { assets } = plainData(buildDemoUserDataHolder());
    expect(assets.some((a) => a.type === AssetType.stock)).toBe(true);
    expect(assets.some((a) => a.type !== AssetType.stock)).toBe(true);
    expect(DEMO_STOCKS.some((s) => s.type === 'etf')).toBe(true);
  });
});

it('holds no coin that only CoinGecko prices (the exchanges trade DAI no more): the demo would open without its price', () => {
  expect(DEMO_COINS).not.toContain('DAI');
});
