// The market-data screen on a phone: what a source reports stands under its name, so the longest of them
// ("898 markets · BTC $49,424") doesn't push the card past the screen's edge.
import React from 'react';
import css from '../../../design.css?raw';
import { render } from '@testing-library/react';
import LoadingView, { type LoadingViewProps } from './LoadingView';

/** the rules of the phone's block for this screen */
const phone = css.match(/@media \(max-width: 480px\) \{\n {2}\.lstep__row[\s\S]*?\n\}/)?.[0] ?? '';

it('says what each source reported, beside its name', () => {
  render(<LoadingView props={{
    binancePricesLoaded: true, binanceCurrenciesLoaded: true, binancePrices: { BTCUSDT: '49424' }, binanceCurrencies: { BTC: {}, ETH: {} },
  } as unknown as LoadingViewProps} />);
  const rows = [...document.querySelectorAll('.lstep__row')].map((r) => [...r.children].map((c) => c.textContent));
  expect(rows).toEqual([['Binance', '2 markets · BTC $49,424'], ['OKX', 'Spot prices…'], ['CoinGecko', 'Token directory…'], ['Monobank', 'FX rates…']]);
});

describe('the stocks held', () => {
  const show = (heldStocks: LoadingViewProps['heldStocks']) => {
    const { container } = render(<LoadingView props={{
      binancePricesLoaded: true, binanceCurrenciesLoaded: true, okxPricesLoaded: true, okxCurrenciesLoaded: true,
      coinGeckoPricesLoaded: true, coinGeckoCurrenciesLoaded: true, monobankRates: [], monobankCurrencies: {}, heldStocks,
    } as unknown as LoadingViewProps} />);
    const last = [...container.querySelectorAll('.lstep')].at(-1);
    return [container.querySelectorAll('.lstep').length, last?.querySelector('.lstep__row')?.textContent,
      last?.classList.contains('lstep--done'), container.querySelector('.loading__pct')?.textContent];
  };

  it('none: no step of theirs, and nothing of them in the per cent', () => {
    expect(show(null)).toEqual([4, 'Monobank0 currencies · FX rates', true, '100%']);
  });
  it('their prices are a step of their own, done when all that are to come are here', () => {
    expect(show({ priced: 0, coming: true })).toEqual([5, 'StocksStock prices…', false, '80%']);
    expect(show({ priced: 3, coming: true })).toEqual([5, 'StocksStock prices…', false, '80%']);
    expect(show({ priced: 4, coming: false })).toEqual([5, 'Stocks4 prices', true, '100%']);
    expect(show({ priced: 1, coming: false })).toEqual([5, 'Stocks1 price', true, '100%']);
  });
  it('none of them got a price: that is not said to be done', () => {
    expect(show({ priced: 0, coming: false })).toEqual([5, 'StocksStock prices…', false, '80%']);
  });
});

it('the card is never wider than the screen, whatever a source reports', () => {
  // (a grid's own column grows with its content: 100% of it was 381px on a 390px phone, with 342 to spare)
  expect(css).toMatch(/\.loading \{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
  expect(phone).toMatch(/\.lstep__row \{ flex-direction: column;/);
  expect(phone).toMatch(/\.lstep__status \{ white-space: normal; \}/);
});
