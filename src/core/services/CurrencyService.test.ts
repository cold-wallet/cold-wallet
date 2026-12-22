import { CurrencyService } from './CurrencyService';
import type FiatCurrency from '../fiatCurrencies/FiatCurrency';
import type BinanceCurrencyResponse from '../integrations/binance/BinanceCurrencyResponse';
import type CoinGeckoCurrencyResponse from '../integrations/coingecko/CoinGeckoCurrencyResponse';
import type OkxCurrencyResponse from '../integrations/okx/OkxCurrencyResponse';

const service = (binance: string[], monobank: string[], coingecko: { [code: string]: string }) => new CurrencyService(
  Object.fromEntries(binance.map((c) => [c, {} as BinanceCurrencyResponse])),
  Object.fromEntries(monobank.map((c) => [c, { name: c + ' fiat' } as FiatCurrency])),
  {},
  Object.fromEntries(Object.entries(coingecko).map(([c, name]) => [c, { name } as CoinGeckoCurrencyResponse])),
);

describe('CurrencyService choices', () => {
  it('offers a code that is a fiat and a coin twice, the fiat first', () => {
    const choices = service([], ['ALL', 'UAH'], { ALL: 'All Coin', BTC: 'Bitcoin' }).getCurrencyChoices();
    expect(choices).toEqual([
      { code: 'ALL', kind: 'fiat', name: 'ALL fiat' },
      { code: 'ALL', kind: 'crypto', name: 'All Coin' },
      { code: 'BTC', kind: 'crypto', name: 'Bitcoin' },
      { code: 'UAH', kind: 'fiat', name: 'UAH fiat' },
    ]);
  });

  it("takes an exchange's fiat for fiat and its coins for coins", () => {
    const choices = service(['EUR', 'ETH'], [], {}).getCurrencyChoices();
    expect(choices.map((c) => [c.code, c.kind])).toEqual([['ETH', 'crypto'], ['EUR', 'fiat']]);
    expect(choices[1].name).toBe('Euro');
  });

  it('takes each source\'s currencies by its name (CurrencyService.of)', () => {
    const choices = CurrencyService.of({
      binance: { ETH: {} as BinanceCurrencyResponse },
      monobank: { UAH: { name: 'UAH fiat' } as FiatCurrency },
      okx: { DOT: {} as OkxCurrencyResponse },
      coinGecko: { SOL: { name: 'Solana' } as CoinGeckoCurrencyResponse },
    }).getCurrencyChoices();
    expect(choices.map((c) => [c.code, c.kind, c.name])).toEqual([
      ['DOT', 'crypto', undefined], ['ETH', 'crypto', undefined], ['SOL', 'crypto', 'Solana'], ['UAH', 'fiat', 'UAH fiat'],
    ]);
  });
});
