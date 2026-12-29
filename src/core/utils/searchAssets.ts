// utils/searchAssets.ts — what the search of Add asset finds: money and coins, and stocks and funds. Several of them have the
// same name or code ("apple" is a company and a little-known coin; T is AT&T and a coin), so what most people look for comes
// first: money and the best-known coins by their own code or name, then stocks by theirs, then the other
// currencies by the word they go by, the other coins by their code, and the rest.
import type { CurrencyChoice } from '../services/CurrencyService';
import type { Stock } from '../integrations/stocks/stocks';

/** a stock or a fund to choose: its code is its ticker */
export interface StockChoice { code: string; kind: 'stock'; name: string; stock: Stock }
export type AssetChoice = CurrencyChoice | StockChoice;

/** Commodities (gold, oil) aren't offered yet: nobody holds "1 oil". */
export const stockChoices = (stocks: Stock[] | null | undefined): StockChoice[] =>
  (stocks ?? []).flatMap((s) => (s.type === 'commodity' ? [] : [{ code: s.ticker, kind: 'stock' as const, name: s.name, stock: s }]));

const WELL_KNOWN = new Set([
  // (of those that go by one word, the one most people mean: another dollar here would stand before the US one)
  'fiat:USD', 'fiat:EUR', 'fiat:UAH', 'fiat:GBP', 'fiat:CHF', 'fiat:KRW', 'fiat:MXN', 'fiat:SAR',
  ...['BTC', 'ETH', 'USDT', 'USDC', 'BNB', 'SOL', 'XRP', 'ADA', 'DOGE', 'TRX', 'TON', 'LTC', 'DOT', 'AVAX', 'BCH', 'LINK', 'XLM'].map((c) => 'crypto:' + c),
]);

/** What people call a currency, where its name in the list says it otherwise ("Pound sterling", "Polish złoty"). */
const ALSO_CALLED: { [code: string]: string[] | undefined } = {
  USD: ['us dollar', 'american dollar'], GBP: ['british pound'], CNY: ['chinese yuan', 'rmb'], PLN: ['polish zloty'],
  VND: ['vietnamese dong'], ILS: ['israeli shekel'], AED: ['uae dirham'],
};

/** a ticker however its class of shares is written: BRK.B, BRK-B, BRK/B */
const plain = (code: string) => code.toLowerCase().replace(/[-/]/g, '.');

/** Where a match stands; -1: none. */
function rankOf(o: AssetChoice, q: string): number {
  const code = plain(o.code), typed = plain(q), name = o.name?.toLowerCase() ?? '';
  const names = [name, ...((o.kind === 'fiat' && ALSO_CALLED[o.code.toUpperCase()]) || [])];
  const isCode = code === typed;
  if (o.kind === 'stock') {
    if (isCode) return 1;
    if (name === q || name.startsWith(q + ' ')) return 2;
    // (a word begun: "tesl"; after a coin of that very code, "uni" is Uniswap's before it is Unilever)
    if (q.length >= 3 && name.startsWith(q)) return 4;
  } else {
    // ("dollar" is the US one's name too, "ethereum" Ether's)
    const isName = names.some((n) => n === q || n.endsWith(' ' + q));
    if ((isCode && o.kind === 'fiat') || (WELL_KNOWN.has(o.kind + ':' + o.code.toUpperCase()) && (isCode || isName))) return 0;
    // ("franc", "yuan": the word a currency goes by; after Dollar General, one of many dollars)
    if (isName && o.kind === 'fiat') return 2;
    if (isCode) return 3;
  }
  if (code.startsWith(typed)) return 5;
  if (code.includes(typed)) return 6;
  return names.some((n) => n.includes(q)) ? 7 : -1;
}

const LIMIT = 60;
/** of those, stocks at most: a letter or two would find nothing else */
const STOCKS_LIMIT = 25;

const ranked = (options: AssetChoice[], q: string) => options
  .map((o) => ({ o, r: rankOf(o, q) }))
  .filter((x) => x.r >= 0)
  .sort((a, b) => a.r - b.r);

/** The best matches first; of those that match alike, stocks before the rest, each in its list's order. */
export default function searchAssets(currencies: CurrencyChoice[], stocks: StockChoice[], query: string): AssetChoice[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return [...ranked(stocks, q).slice(0, STOCKS_LIMIT), ...ranked(currencies, q)]
    .sort((a, b) => a.r - b.r)
    .slice(0, LIMIT)
    .map((x) => x.o);
}
