import { act, renderHook } from '@testing-library/react';
import useOnStartupLoader, { MarketSources, SYNC_GIVE_UP, SYNC_SCREEN_MAX } from './useOnStartupLoader';

const nothingYet: MarketSources = {
  binancePricesAnswered: false, binanceCurrenciesAnswered: false,
  okxPricesAnswered: false, okxCurrenciesAnswered: false,
  fiatRatesFresh: false, pricesMissing: true, stockPricesComing: false, dashboardOpen: true,
};
const allFresh: MarketSources = {
  ...nothingYet,
  binancePricesAnswered: true, binanceCurrenciesAnswered: true,
  okxPricesAnswered: true, okxCurrenciesAnswered: true, fiatRatesFresh: true,
};
const hook = (initialProps: MarketSources) => renderHook((s: MarketSources) => useOnStartupLoader(s), { initialProps });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the market-data screen', () => {
  it('waits while holdings have no price, but not longer than its limit', () => {
    const { result } = hook(nothingYet);
    expect(result.current.loaded).toBe(false);
    act(() => { vi.advanceTimersByTime(SYNC_SCREEN_MAX); });
    expect(result.current.loaded).toBe(true);
    expect(result.current.syncing).toBe(true);
  });

  it('is skipped when every holding already has a price (saved, or from one source)', () => {
    const { result } = hook({ ...nothingYet, pricesMissing: false });
    expect(result.current).toEqual({ loaded: true, syncing: true, waited: false });
  });

  it('gives way as soon as every source answered', () => {
    const { result, rerender } = hook(nothingYet);
    rerender(allFresh);
    expect(result.current).toEqual({ loaded: true, syncing: false, waited: false });
  });

  it('gives way as soon as the missing prices arrive, before every source answered', () => {
    const { result, rerender } = hook(nothingYet);
    rerender({ ...nothingYet, pricesMissing: false });
    expect(result.current.loaded).toBe(true);
  });

  it('starts counting only when the dashboard opens: a PIN screen does not use up its time', () => {
    const { result, rerender } = hook({ ...nothingYet, dashboardOpen: false });
    act(() => { vi.advanceTimersByTime(SYNC_SCREEN_MAX * 3); });
    rerender(nothingYet);
    expect(result.current.loaded).toBe(false);
    act(() => { vi.advanceTimersByTime(SYNC_SCREEN_MAX); });
    expect(result.current.loaded).toBe(true);
  });

  it('waits for the stocks\' prices too, when everything else is here: the total would jump just after it was shown', () => {
    const { result, rerender } = hook({ ...allFresh, stockPricesComing: true });
    expect(result.current).toEqual({ loaded: false, syncing: false, waited: false });
    rerender({ ...allFresh, pricesMissing: false }); // they came
    expect(result.current.loaded).toBe(true);
  });

  it('is not held up by a stock nobody has a price of, nor by a slow source for longer than its limit', () => {
    const { result, rerender } = hook({ ...allFresh, stockPricesComing: true });
    rerender(allFresh); // its sources were asked: still no price
    expect(result.current.loaded).toBe(true);
    const slow = hook({ ...allFresh, stockPricesComing: true });
    act(() => { vi.advanceTimersByTime(SYNC_SCREEN_MAX - 1); });
    expect(slow.result.current.loaded).toBe(false);
    act(() => { vi.advanceTimersByTime(1); });
    expect(slow.result.current.loaded).toBe(true);
  });

  it('does not come back for the first stock added once the dashboard was shown', () => {
    const { result, rerender } = hook({ ...allFresh, pricesMissing: false });
    rerender({ ...allFresh, stockPricesComing: true });
    expect(result.current.loaded).toBe(true);
  });

  it('does not come back once the dashboard was shown', () => {
    const { result, rerender } = hook({ ...nothingYet, pricesMissing: false });
    rerender(nothingYet); // the first holding was just added, its price still on the way
    expect(result.current.loaded).toBe(true);
  });
});

describe('price freshness', () => {
  it('waits for the sources a minute at most, then says the time to wait is over, for good', () => {
    const { result, rerender } = hook({ ...allFresh, fiatRatesFresh: false, pricesMissing: false });
    expect(result.current).toMatchObject({ syncing: true, waited: false });
    act(() => { vi.advanceTimersByTime(SYNC_GIVE_UP); });
    expect(result.current).toMatchObject({ syncing: false, waited: true });
    rerender({ ...allFresh, pricesMissing: false }); // it answers after all
    expect(result.current).toMatchObject({ syncing: false, waited: true });
  });

  it('a source that failed is not waited for: an exchange that turns the device away', () => {
    // (its prices and its market list failed: "answered", with no prices)
    const { result } = hook({ ...allFresh, pricesMissing: false });
    expect(result.current).toMatchObject({ syncing: false, waited: false });
  });
});
