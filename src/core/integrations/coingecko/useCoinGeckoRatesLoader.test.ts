import axios from 'axios';
import { act, renderHook, waitFor } from '@testing-library/react';
import apiClient from './apiClient';
import useCoinGeckoRatesLoader from './useCoinGeckoRatesLoader';
import useRefreshTracker from '../../refresh/useRefreshTracker';
import ApiResponse from '../../domain/ApiResponse';
import StorageFactory from '../../domain/StorageFactory';
import StorageRepositoryFactory from '../../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../../web/storage/InMemoryStorage';
import { COINGECKO_RATES, COINGECKO_RATES_INTERVAL_MS } from '../../refresh/scopeKeys';
import { stateOf } from '../../refresh/refreshState';
import { coinGeckoFailed } from './gate';
import { COINGECKO_FAILURE_PAUSE_MS } from '../../refresh/scopeKeys';
import { expectLogs } from '../../../testLogs';

expectLogs(/^Error fetching exchange rates from coingecko: /);

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('CoinGecko\'s fiat rates', () => {
  it('are USD for 1 unit of each fiat currency, from rates against Bitcoin', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ status: 200, data: { rates: {
      btc: { value: 1, type: 'crypto' },
      eth: { value: 32, type: 'crypto' },
      usd: { value: 60_000, type: 'fiat' },
      eur: { value: 50_000, type: 'fiat' },
      uah: { value: 2_400_000, type: 'fiat' },
      xau: { value: 15, type: 'commodity' },
      bad: { value: 0, type: 'fiat' },
    } } });
    const r = await apiClient.fetchFiatRates();
    expect(r.success).toBe(true);
    expect(r.result).toEqual({ USD: 1, EUR: 1.2, UAH: 0.025 });
  });

  it('are none without a rate against USD', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ status: 200, data: { rates: { eur: { value: 50_000, type: 'fiat' } } } });
    expect((await apiClient.fetchFiatRates()).success).toBe(false);
  });
});

describe('useCoinGeckoRatesLoader', () => {
  const rates = Object.fromEntries(['USD', 'EUR', 'GBP', 'PLN', 'UAH', 'JPY', 'CHF', 'CAD', 'AUD', 'SEK']
    .map((code, i) => [code, 1 / (i + 1)]));
  const device = (storage = new InMemoryStorage()): StorageFactory => {
    const [repo, nullable] = StorageRepositoryFactory(storage);
    return { createStorage: repo, createStorageNullable: nullable };
  };

  it('loads them at start and keeps them for the next visit', async () => {
    const ask = vi.spyOn(apiClient, 'fetchFiatRates').mockResolvedValue(ApiResponse.success(200, rates));
    const storage = new InMemoryStorage();
    const { result } = renderHook(() => useCoinGeckoRatesLoader(device(storage), useRefreshTracker()));
    expect(result.current.coinGeckoRatesFresh).toBe(false);
    await waitFor(() => expect(result.current.coinGeckoRatesFresh).toBe(true));
    expect(result.current.coinGeckoRates).toEqual(rates);
    expect(Math.abs(Date.now() - result.current.coinGeckoRatesAt)).toBeLessThan(5_000);
    const at = result.current.coinGeckoRatesAt;
    expect(ask).toHaveBeenCalledTimes(1);

    ask.mockReturnValue(new Promise(() => undefined));
    const next = renderHook(() => useCoinGeckoRatesLoader(device(storage), useRefreshTracker()));
    // saved ones at once, with when they came, but not fresh until they come again
    expect(next.result.current.coinGeckoRates).toEqual(rates);
    expect(next.result.current.coinGeckoRatesAt).toBe(at);
    expect(next.result.current.coinGeckoRatesFresh).toBe(false);
  });

  it('saved before their time was kept: it isn\'t known when they came', () => {
    vi.spyOn(apiClient, 'fetchFiatRates').mockReturnValue(new Promise(() => undefined));
    const storage = new InMemoryStorage();
    storage.setItem('coinGeckoFiatRates', JSON.stringify(rates));
    const { result } = renderHook(() => useCoinGeckoRatesLoader(device(storage), useRefreshTracker()));
    expect(result.current.coinGeckoRates).toEqual(rates);
    expect(result.current.coinGeckoRatesAt).toBe(0);
  });

  it('doesn\'t take an answer with hardly any currencies for the rates', async () => {
    vi.spyOn(apiClient, 'fetchFiatRates').mockResolvedValue(ApiResponse.success(200, { USD: 1, EUR: 1.2 }));
    const tracker = renderHook(() => useRefreshTracker()).result;
    const { result } = renderHook(() => useCoinGeckoRatesLoader(device(), tracker.current));
    await waitFor(() => expect(stateOf(tracker.current.current(), COINGECKO_RATES).error?.kind).toBe('retry'));
    expect(result.current.coinGeckoRates).toBeNull();
    expect(result.current.coinGeckoRatesFresh).toBe(false);
  });

  it('asks again every 10 minutes while the wallet is open, not while it is locked', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ask = vi.spyOn(apiClient, 'fetchFiatRates').mockResolvedValue(ApiResponse.success(200, rates));
    const { result, rerender } = renderHook(({ open }) => useCoinGeckoRatesLoader(device(), useRefreshTracker(), open),
      { initialProps: { open: true } });
    await waitFor(() => expect(result.current.coinGeckoRatesFresh).toBe(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(COINGECKO_RATES_INTERVAL_MS); });
    expect(ask).toHaveBeenCalledTimes(2);
    rerender({ open: false });
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * COINGECKO_RATES_INTERVAL_MS); });
    expect(ask).toHaveBeenCalledTimes(2);
    // unlocked after a missed poll: at once
    rerender({ open: true });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(3));
  });

  it('wait while CoinGecko is asked to wait after another request failed: not sent, nor a failure, and asked once it is over', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ask = vi.spyOn(apiClient, 'fetchFiatRates').mockResolvedValue(ApiResponse.success(200, rates));
    // (the prices' request has just failed)
    coinGeckoFailed();
    const tracker = renderHook(() => useRefreshTracker()).result;
    const { result } = renderHook(() => useCoinGeckoRatesLoader(device(), tracker.current));
    await act(async () => { await vi.advanceTimersByTimeAsync(COINGECKO_FAILURE_PAUSE_MS - 1_000); });
    expect(ask).not.toHaveBeenCalled();
    // nothing recorded: no failure, and no attempt a click would have to wait a minute after
    expect(stateOf(tracker.current.current(), COINGECKO_RATES)).toMatchObject({ error: null, failures: 0, lastAttemptAt: 0 });
    // a click meanwhile is held back too, not sent twice after
    await act(async () => { await result.current.refreshCoinGeckoRates(); });
    expect(ask).not.toHaveBeenCalled();

    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    await waitFor(() => expect(result.current.coinGeckoRatesFresh).toBe(true));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('retry 1, 5, then 10 minutes after each of their own failures', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ask = vi.spyOn(apiClient, 'fetchFiatRates').mockResolvedValue(ApiResponse.fail(500, 'Server error'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const start = Date.now();
    const at: number[] = [];
    ask.mockImplementation(() => { at.push(Math.round((Date.now() - start) / 60_000)); return Promise.resolve(ApiResponse.fail(500, 'Server error')); });
    renderHook(() => useCoinGeckoRatesLoader(device(), useRefreshTracker()));
    for (let i = 0; i < 9 * 30; i++) await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(at).toEqual([0, 1, 6]);
  });
});
