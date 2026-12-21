// landing/sources.ts — what the landing says the app reads balances from: the exchanges, as the app has them.
import { PROXY_HOSTS } from '../../../../proxy/exchanges';
import { DIRECT, FIXED_ADDRESS } from '../../integrations/ccxt/exchangeProxy';
import { exchangeTitle } from '../../integrations/ccxt/exchangeNames';

/** Those that can be connected. (Not those whose keys work only from given addresses: the app offers them just to
 *  say why they can't be.) */
export const EXCHANGES: string[] = [...new Set(['binance', ...DIRECT, ...Object.keys(PROXY_HOSTS)])]
    .filter((id) => !FIXED_ADDRESS.has(id));

/** The best known of them, shown with their marks: each has one (see sourceIconUrl). */
export const KNOWN = ['binance', 'coinbase', 'kraken', 'bybit', 'okx', 'kucoin', 'bitget', 'gate', 'mexc', 'cryptocom',
    'gemini', 'bitstamp', 'htx', 'whitebit', 'upbit', 'btcturk', 'hashkey', 'binanceus'];

/** The others, by name. */
export const OTHERS = EXCHANGES.filter((id) => !KNOWN.includes(id)).map(exchangeTitle)
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

/** The EVM networks an address is read on, by chain id (see searchOrder.ts), the best known first. */
export const EVM = [1, 8453, 42161, 10, 137, 56, 43114, 100, 25, 42220, 130, 250];
