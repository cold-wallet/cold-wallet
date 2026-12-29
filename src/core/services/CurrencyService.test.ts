import { CurrencyService } from './CurrencyService';
import type FiatCurrency from '../fiatCurrencies/FiatCurrency';
import type BinanceCurrencyResponse from '../integrations/binance/BinanceCurrencyResponse';
import type CoinGeckoCurrencyResponse from '../integrations/coingecko/CoinGeckoCurrencyResponse';
import type OkxCurrencyResponse from '../integrations/okx/OkxCurrencyResponse';

const service = (binance: string[], monobank: string[], coingecko: { [code: string]: string }, rated: string[] = []) => new CurrencyService(
  Object.fromEntries(binance.map((c) => [c, {} as BinanceCurrencyResponse])),
  Object.fromEntries(monobank.map((c) => [c, { name: c + ' fiat' } as FiatCurrency])),
  {},
  Object.fromEntries(Object.entries(coingecko).map(([c, name]) => [c, { name } as CoinGeckoCurrencyResponse])),
  rated,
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
      ratedFiat: ['CHF'],
    }).getCurrencyChoices();
    expect(choices.map((c) => [c.code, c.kind, c.name])).toEqual([
      ['CHF', 'fiat', 'Swiss franc'], ['DOT', 'crypto', undefined], ['ETH', 'crypto', undefined], ['SOL', 'crypto', 'Solana'], ['UAH', 'fiat', 'UAH fiat'],
    ]);
  });

  it("offers every state's currency CoinGecko has a rate for, by its full name, with nothing from monobank", () => {
    const choices = service(['EUR', 'ETH'], [], { BOB: 'Build On BNB' }, ['EUR', 'CHF', 'INR', 'BOB']).getCurrencyChoices();
    expect(choices.map((c) => [c.code, c.kind, c.name])).toEqual([
      ['BOB', 'fiat', 'Boliviano'], ['BOB', 'crypto', 'Build On BNB'], ['CHF', 'fiat', 'Swiss franc'],
      ['ETH', 'crypto', undefined], ['EUR', 'fiat', 'Euro'], ['INR', 'fiat', 'Indian rupee'],
    ]);
  });

  it("leaves out what CoinGecko has a rate for and nobody holds, or the code list doesn't know", () => {
    // (VEF gave way to another bolívar in 2018; XDR is what central banks reckon in)
    expect(service([], [], {}, ['VEF', 'XDR', 'ZZZ', 'CHF']).getCurrencyChoices().map((c) => c.code)).toEqual(['CHF']);
  });

  it('keeps a name monobank gives', () => {
    expect(service([], ['CHF'], {}, ['CHF']).getCurrencyChoices()).toEqual([{ code: 'CHF', kind: 'fiat', name: 'CHF fiat' }]);
  });
});
