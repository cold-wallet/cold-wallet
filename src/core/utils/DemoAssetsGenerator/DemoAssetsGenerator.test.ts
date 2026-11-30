import { createDemoAssets, createDemoMonobankAssets, createDemoOkxAssets } from './index';
import { AssetType } from '../../domain/AssetDTO';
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
