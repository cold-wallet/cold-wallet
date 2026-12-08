import PriceService from '../services/PriceService';
import { isShownCurrency, makeMoney, SHOWN_FIAT, USD, usdMoney } from './money';
import { fmtUSD } from './format';

// 1 EUR = $1.25, 1 UAH = $0.025, 1 JPY = $0.0065, 1 CHF = $1.10, 1 PLN = $0.25, 1 KWD = $3.25; BTC $50 000, ETH $2 000
const prices = new PriceService({ BTCUSDT: '50000', ETHUSDT: '2000' }, [], {}, {},
  { USD: 1, EUR: 1.25, UAH: 0.025, JPY: 0.0065, CHF: 1.1, PLN: 0.25, KWD: 3.25 });
const money = (code: string, kind: 'fiat' | 'crypto' = 'fiat') => makeMoney({ code, kind }, prices);

describe('sums shown in the picked currency', () => {
  it('are in USD as before when USD is picked', () => {
    const usd = money('USD');
    expect(usd).toBe(usdMoney);
    for (const v of [1234.5, 0.004, -5, 0]) expect(usd.fmt(v)).toBe(fmtUSD(v));
    expect(usd.fmt(1234.5, { cents: false })).toBe('$1,235');
  });

  it('turn USD into the currency, with its sign and its decimals', () => {
    expect(money('EUR').fmt(1250)).toBe('€1,000.00');
    expect(money('UAH').fmt(25)).toBe('₴1,000.00');
    expect(money('JPY').fmt(6.5)).toBe('¥1,000');
    expect(money('KWD').fmt(3.25)).toBe('KWD 1.000');
    expect(money('PLN').fmt(25)).toBe('zł 100.00');
    expect(money('CHF').fmt(11)).toBe('CHF 10.00');
    expect(money('EUR').fmt(1250, { cents: false })).toBe('€1,000');
  });

  it('show the code for a currency whose sign others have too, so it can\'t pass for USD', () => {
    const all = new PriceService({}, [], {}, {}, Object.fromEntries(['USD', ...SHOWN_FIAT].map((c) => [c, 1])));
    // (the code is followed by a no-break space)
    const shown = (code: string) => makeMoney({ code, kind: 'fiat' }, all).fmt(1).replace(/\u00A0/g, ' ');
    expect(shown('SGD')).toBe('SGD 1.00');
    expect(shown('ARS')).toBe('ARS 1.00');
    expect(shown('CLP')).toBe('CLP 1');
    expect(shown('BMD')).toBe('BMD 1.00');
    expect(['DKK', 'NOK', 'SEK'].map(shown)).toEqual(['DKK 1.00', 'NOK 1.00', 'SEK 1.00']);
    expect(['LKR', 'PKR'].map(shown)).toEqual(['LKR 1.00', 'PKR 1']);
    // a sign that is its own (or told apart, as A$) stays
    expect(['EUR', 'GBP', 'UAH', 'AUD', 'CAD', 'JPY', 'CNY'].map(shown)).toEqual(['€1.00', '£1.00', '₴1.00', 'A$1.00', 'CA$1.00', '¥1', 'CN¥1.00']);
    // no sign may be any two currencies' among those shown
    const signs = ['USD', ...SHOWN_FIAT].map((c) => shown(c).replace(/[\d.,]/g, '').trim());
    expect(new Set(signs).size).toBe(signs.length);
  });

  it('show a coin with as many decimals as a cent needs (a dollar without cents)', () => {
    expect(money('BTC', 'crypto').fmt(12_345)).toBe('₿0.2469000');
    expect(money('BTC', 'crypto').fmt(12_345, { cents: false })).toBe('₿0.24690');
    expect(money('ETH', 'crypto').fmt(3_000)).toBe('Ξ1.500000');
    expect(money('ETH', 'crypto').fmt(3_000, { cents: false })).toBe('Ξ1.5000');
  });

  it('show a debt with a minus, and dust as the smallest step, as "<$0.01"', () => {
    expect(money('EUR').fmt(-12.5)).toBe('-€10.00');
    expect(money('EUR').fmt(0.001)).toBe('<€0.01');
    expect(money('EUR').fmt(-0.001)).toBe('€0.00');
    expect(money('BTC', 'crypto').fmt(0.0001)).toBe('<₿0.0000001');
    expect(money('EUR').fmt(NaN)).toBe('€0.00');
  });

  it('show what rounds to nothing in whole units as "<1" of them, in USD as in any other', () => {
    for (const [code, sign] of [['USD', '$'], ['EUR', '€'], ['UAH', '₴']]) {
      // not "$0", which reads as nothing at all; under a cent the same, as whole units are shown
      expect(money(code).fmt(0.004, { cents: false })).toBe(`<${sign}1`);
      expect(money(code).fmt(0.01, { cents: false })).toBe(`<${sign}1`);
      // a debt that rounds to nothing has no minus
      expect(money(code).fmt(-0.004, { cents: false })).toBe(`${sign}0`);
    }
    expect(money('USD').fmt(0.35, { cents: false })).toBe('<$1');
    expect(money('USD').fmt(0.6, { cents: false })).toBe('$1');
    expect(money('USD').fmt(-0.3)).toBe('-$0.30');
    expect(money('USD').fmt(-0.004)).toBe('$0.00');
    expect(money('USD').fmt(0.004)).toBe('<$0.01');
  });

  it('are masked when amounts are hidden', () => {
    expect(money('EUR').mask(1250, true)).toBe('*****');
    expect(money('EUR').mask(1250, false)).toBe('€1,000.00');
  });

  it('stay in USD while there is no rate for the currency', () => {
    const noRates = new PriceService({}, [], {}, {});
    const gbp = makeMoney({ code: 'GBP', kind: 'fiat' }, noRates);
    expect(gbp.currency).toEqual(USD);
    expect(gbp.fmt(10)).toBe('$10.00');
  });
});

describe('the currencies sums can be shown in', () => {
  it('are USD, the fiat the history keeps rates of, and BTC and ETH', () => {
    expect(isShownCurrency(USD)).toBe(true);
    expect(isShownCurrency({ code: 'EUR', kind: 'fiat' })).toBe(true);
    expect(isShownCurrency({ code: 'BTC', kind: 'crypto' })).toBe(true);
    expect(SHOWN_FIAT).toHaveLength(44);
  });

  it('aren\'t anything else, nor something broken saved in their place', () => {
    for (const bad of [{ code: 'BTC', kind: 'fiat' }, { code: 'EUR', kind: 'crypto' }, { code: 'DOGE', kind: 'crypto' },
      { code: 'KZT', kind: 'fiat' }, null, 'EUR', {}, { code: 5, kind: 'fiat' }]) {
      expect(isShownCurrency(bad)).toBe(false);
    }
  });
});
