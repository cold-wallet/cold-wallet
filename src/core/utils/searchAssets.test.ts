import searchAssets, { stockChoices } from './searchAssets';
import type { CurrencyChoice } from '../services/CurrencyService';
import type { Stock } from '../integrations/stocks/stocks';
import currenciesIso from '../../resources/currencies-iso-4217.json';

const coin = (code: string, name: string): CurrencyChoice => ({ code, kind: 'crypto', name });
const fiat = (code: string, name: string): CurrencyChoice => ({ code, kind: 'fiat', name });
const stock = (ticker: string, name: string, type: Stock['type'] = 'stock'): Stock => ({ id: name.toLowerCase(), ticker, name, type });
const currencies = [
  fiat('ALL', 'Albanian Lek'), coin('ALL', 'Alliance'), coin('APPLE', 'Apple'), coin('AAPLX', 'Apple xStock'), coin('BTC', 'Bitcoin'),
  coin('BTCST', 'BTC Standard'), fiat('CAD', 'Canadian Dollar'), coin('ETH', 'Ethereum'), coin('ETHW', 'EthereumPoW'), coin('T', 'Threshold'), fiat('USD', 'US Dollar'),
];
const stocks = stockChoices([
  stock('AAPL', 'Apple'), stock('T', 'AT&T'), stock('ALL', 'Allstate'), stock('BTC', 'Grayscale Bitcoin Mini Trust', 'etf'), stock('ETHA', 'iShares Ethereum Trust', 'etf'),
  stock('BRK.B', 'Berkshire Hathaway'), stock('DG', 'Dollar General'), stock('TSLA', 'Tesla'), stock('GOLD', 'Gold', 'commodity'), stock('PNPL', 'Pineapple Energy'),
]);
const found = (q: string) => searchAssets(currencies, stocks, q).map((o) => `${o.code} ${o.kind}`);

describe('the search of Add asset', () => {
  it('finds a company before a coin of the same name', () => {
    expect(found('apple')).toEqual(['AAPL stock', 'APPLE crypto', 'PNPL stock', 'AAPLX crypto']);
    expect(found('aapl').slice(0, 2)).toEqual(['AAPL stock', 'AAPLX crypto']);
    expect(found('T').slice(0, 2)).toEqual(['T stock', 'T crypto']);
    expect(found('tesl')).toEqual(['TSLA stock']);
  });

  it('finds money and the best-known coins by their code or name before stocks', () => {
    expect(found('btc').slice(0, 2)).toEqual(['BTC crypto', 'BTC stock']);
    expect(found('bitcoin')[0]).toBe('BTC crypto');
    expect(found('ETH')[0]).toBe('ETH crypto');
    expect(found('dollar').slice(0, 2)).toEqual(['USD fiat', 'DG stock']);
    expect(found('all').slice(0, 3)).toEqual(['ALL fiat', 'ALL stock', 'ALL crypto']);
  });

  it('finds a coin by its exact code before companies whose names only start with the same letters', () => {
    const coins = [coin('CORE', 'Core'), coin('SAND', 'The Sandbox'), coin('UNI', 'Uniswap'), coin('UNIBOT', 'Unibot')];
    const papers = stockChoices([stock('UL', 'Unilever'), stock('UNP', 'Union Pacific'), stock('QURE', 'uniQure'), stock('SNDK', 'Sandisk'), stock('CORZ', 'Core Scientific'), stock('CNXC', 'CoreCivic')]);
    const codes = (q: string) => searchAssets(coins, papers, q).map((o) => o.code);
    expect(codes('uni')).toEqual(['UNI', 'UL', 'UNP', 'QURE', 'UNIBOT']);
    expect(codes('sand')).toEqual(['SAND', 'SNDK']);
    // (a company called by that word stays before the coin)
    expect(codes('core')).toEqual(['CORZ', 'CORE', 'CNXC']);
  });

  it('finds a class of shares however it is written', () => {
    ['brk.b', 'BRK-B', 'brk/b', 'berkshire'].forEach((q) => expect(found(q)).toEqual(['BRK.B stock']));
  });

  it('doesn\'t offer commodities, nor anything for nothing', () => {
    expect(found('gold')).toEqual([]);
    expect(found('  ')).toEqual([]);
    expect(stockChoices(null)).toEqual([]);
  });

  it('leaves room for coins among many stocks', () => {
    const many = stockChoices(Array.from({ length: 200 }, (_, i) => stock('E' + i, 'E ' + i)));
    const kinds = searchAssets(currencies, many, 'e').map((o) => o.kind);
    expect(kinds.filter((k) => k === 'stock')).toHaveLength(25);
    expect(kinds).toContain('crypto');
  });

  it('puts a currency called by its own word before stocks and coins that only begin with it', () => {
    const money = [
      { code: 'CHF', kind: 'fiat' as const, name: 'Swiss franc' }, { code: 'CNY', kind: 'fiat' as const, name: 'Renminbi (Chinese) yuan' },
      { code: 'TANGYUAN', kind: 'crypto' as const, name: 'TangYuan' }, { code: 'YUAN', kind: 'crypto' as const, name: 'Yuan Chain' },
    ];
    const papers = stockChoices([
      { id: 'fnv', ticker: 'FNV', name: 'Franco-Nevada', type: 'stock' }, { id: 'yuanjie', ticker: '688498.SS', name: 'Yuanjie Semiconductor', type: 'stock' },
    ]);
    expect(searchAssets(money, papers, 'franc').map((o) => o.code)).toEqual(['CHF', 'FNV']);
    expect(searchAssets(money, papers, 'yuan').map((o) => o.code)).toEqual(['CNY', 'YUAN', '688498.SS', 'TANGYUAN']);
  });

  it('finds the British pound first by "pound", though its name is "Pound sterling"', () => {
    const money = [
      fiat('EGP', 'Egyptian pound'), fiat('GBP', 'Pound sterling'), fiat('LBP', 'Lebanese pound'), coin('GBPM', 'Mento British Pound'),
      coin('COMP', 'Compound'), fiat('USD', 'United States dollar'), fiat('KRW', 'South Korean won'), fiat('ZAR', 'South African rand'),
    ];
    const papers = stockChoices([stock('UAL', 'United Airlines'), stock('SO', 'Southern'), stock('BTI', 'British American Tobacco'), stock('STRL', 'Sterling Infrastructure')]);
    const codes = (q: string) => searchAssets(money, papers, q).map((o) => o.code);
    expect(codes('pound')).toEqual(['GBP', 'EGP', 'LBP', 'GBPM', 'COMP']);
    expect(codes('british pound')).toEqual(['GBP', 'GBPM']);
    expect(codes('sterling')[0]).toBe('GBP');
    // (the word a name begins with is another matter: a company's comes first)
    expect(codes('british')[0]).toBe('BTI');
    expect(codes('united')).toEqual(['UAL', 'USD']);
    expect(codes('south')[0]).toBe('SO');
  });

  describe('by the words people call the best-known currencies', () => {
    // (every currency of the list the app knows them by, so their names are the real ones)
    const money = Object.values(currenciesIso).map((c) => fiat(c.code, c.name));
    const papers = stockChoices([stock('DG', 'Dollar General'), stock('UAL', 'United Airlines'), stock('AXP', 'American Express'), stock('RMBS', 'Rambus')]);
    const first = (q: string) => searchAssets(money, papers, q)[0]?.code;

    it.each([
      ['franc', 'CHF'], ['won', 'KRW'], ['peso', 'MXN'], ['riyal', 'SAR'], ['pound', 'GBP'], ['dollar', 'USD'], ['yuan', 'CNY'], ['rupee', 'INR'],
    ])('"%s", which several go by, finds %s first', (word, code) => expect(first(word)).toBe(code));

    it.each([
      ['us dollar', 'USD'], ['american dollar', 'USD'], ['chinese yuan', 'CNY'], ['rmb', 'CNY'], ['zloty', 'PLN'], ['polish zloty', 'PLN'],
      ['dong', 'VND'], ['vietnamese dong', 'VND'], ['israeli shekel', 'ILS'], ['uae dirham', 'AED'],
    ])('"%s", as its name isn\'t written, finds %s', (words, code) => expect(first(words)).toBe(code));

    it('leaves the other ones, and companies, where they were', () => {
      expect(searchAssets(money, papers, 'dollar').slice(0, 3).map((o) => o.code)).toEqual(['USD', 'DG', 'AUD']);
      expect(searchAssets(money, papers, 'krone').map((o) => o.code)).toEqual(['DKK', 'NOK']);
      expect(first('american')).toBe('AXP');
      expect(first('united')).toBe('UAL');
    });
  });
});
