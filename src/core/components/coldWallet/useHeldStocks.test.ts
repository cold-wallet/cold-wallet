// What the balance history takes as the price of a stock now: not one that a better one is about to replace.
import { act, renderHook } from '@testing-library/react';
import useHeldStocks from './useHeldStocks';
import coinGecko from '../../integrations/coingecko/apiClient';
import binanceStocks from '../../integrations/stocks/binanceStocks';
import gateStocks from '../../integrations/stocks/gateStocks';
import type { StockPrices } from '../../integrations/stocks/stocks';
import ApiResponse from '../../domain/ApiResponse';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import type StorageFactory from '../../domain/StorageFactory';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';

beforeEach(() => { vi.useFakeTimers({ now: Date.parse('2026-12-26T12:00:00Z') }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1_000); }); };

const held = (id: string, ticker: string) =>
  Object.assign(new AssetDTO('h-' + id, ticker, '1', id, 8, AssetType.stock), { stock: { id, type: 'stock' as const } });
const ASSETS = [held('apple', 'AAPL'), held('pepsico', 'PEP')];
const open = () => {
  const [createStorage, createStorageNullable] = StorageRepositoryFactory(new InMemoryStorage());
  const storage: StorageFactory = { createStorage, createStorageNullable };
  return renderHook(() => useHeldStocks({ assets: ASSETS, storageFactory: storage, active: true, walletStorage: storage, walletStorageRead: true })).result;
};

it.each([['with its price', true], ['without one', false]])('a price of few trades isn\'t recorded until Gate answers, %s; one to count on is at once', async (_, gateHasIt) => {
  // (Apple's is of many trades, PepsiCo's of few)
  vi.spyOn(coinGecko, 'fetchStockPrices').mockImplementation(async (ids) =>
    ApiResponse.success(200, Object.fromEntries(ids.map((id) => [id, { usd: id === 'apple' ? 200 : 136, busy: id === 'apple', at: Date.now() }]))));
  let binanceAnswers: () => void = () => undefined, gateAnswers: () => void = () => undefined;
  vi.spyOn(binanceStocks, 'fetchContracts').mockImplementation(() => new Promise((r) => { binanceAnswers = () => r(ApiResponse.fail(451, 'not here')); }));
  vi.spyOn(gateStocks, 'fetchContracts').mockResolvedValue(ApiResponse.success(200, ['stock:PEP', ...Array.from({ length: 60 }, (_x, i) => 'stock:X' + i)]));
  vi.spyOn(gateStocks, 'fetchPrices').mockImplementation(() => new Promise((r) => {
    gateAnswers = () => r(gateHasIt ? ApiResponse.success(200, { 'stock:PEP': { usd: 142, busy: true, at: Date.now() } }) : ApiResponse.fail<StockPrices>(403, 'not here'));
  }));
  const since = Date.now();
  const result = open();
  const recorded = () => Object.fromEntries(Object.entries(result.current.stockPricesSince(since)).map(([ticker, p]) => [ticker, p.usd]));
  await settle();
  expect(recorded()).toEqual({ AAPL: 200 });
  // (on screen it is what is known, and has come on this visit: nothing there is out of date)
  expect([result.current.heldStockPrices.PEP.usd, result.current.stockVisitPrices.PEP?.usd]).toEqual([136, 136]);
  binanceAnswers();
  await settle();
  expect(recorded()).toEqual({ AAPL: 200 });
  gateAnswers();
  await settle();
  expect(recorded()).toEqual({ AAPL: 200, PEP: gateHasIt ? 142 : 136 });
});
