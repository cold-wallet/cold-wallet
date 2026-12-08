import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import PriceService from '../../services/PriceService';
import { demoHistory } from './demoHistory';
import { totalChanges } from '../../history/totalChange';
import { USD } from '../../ui/money';
import { assetSource } from '../../ui/visual';

const NOW = Date.UTC(2026, 11, 8, 12);
const assets = [
  new AssetDTO('a', 'BTC', '0.1', 'Bitcoin', 8, AssetType.crypto),
  new AssetDTO('b', 'EUR', '4000', 'Savings', 2, AssetType.fiat),
];
// $10 000 now
const held = assets.map((a) => ({ id: a.id, source: assetSource(a).key, usd: 5000, priced: true }));
const prices = new PriceService({ BTCUSDT: '50000', ETHUSDT: '3000' }, [], {}, {}, { USD: 1, EUR: 1.25, UAH: 0.025 });

describe('the demo\'s history', () => {
  it('has a complete point for every period, so the demo shows each change', () => {
    const h = demoHistory(assets, prices, NOW);
    expect(h.points.every((p) => p.complete)).toBe(true);
    expect(totalChanges(h, held, USD, 1, NOW).map((c) => c.period)).toEqual(['24h', '7d', '30d', '3m', '1y']);
  });

  it('has the rates of the currencies a total can be shown in', () => {
    const [p] = demoHistory(assets, prices, NOW).points;
    expect(p.prices.get('crypto:ETH')).toBe(3000);
    expect(p.prices.get('fiat:UAH')).toBe(0.025);
    expect(totalChanges(demoHistory(assets, prices, NOW), held, { code: 'UAH', kind: 'fiat' }, 0.025, NOW)).toHaveLength(5);
  });

  it('is the same for the same holdings', () => {
    expect(demoHistory(assets, prices, NOW)).toEqual(demoHistory(assets, prices, NOW));
  });
});
