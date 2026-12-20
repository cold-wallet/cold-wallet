import ccxt from 'ccxt';
import {expect, it} from 'vitest';
import {PROXY_HOSTS} from '../../../../proxy/exchanges';
import {DIRECT} from './exchangeProxy';
import {exchangeMatches, exchangeTitle} from './exchangeNames';

/** Where we call it as it calls itself, not as ccxt does. */
const OURS: Record<string, string> = {
    binanceus: 'Binance.US', btcturk: 'BtcTurk', coinbase: 'Coinbase', coinmate: 'Coinmate', coinone: 'Coinone',
    deepcoin: 'Deepcoin', mexc: 'MEXC', whitebit: 'WhiteBIT',
};

it('every exchange offered is called as ccxt calls it, or as it calls itself', () => {
    const offered = [...new Set([...Object.keys(PROXY_HOSTS), ...DIRECT])];
    const wrong = offered.filter((id) => exchangeTitle(id) !== (OURS[id] ?? new (ccxt as unknown as Record<string, new () => {name: string}>)[id]().name));
    expect(wrong).toEqual([]);
});

it('one saved under an old name is called by its new one', () => {
    expect([exchangeTitle('huobi'), exchangeTitle('coinbaseadvanced'), exchangeTitle('gateio')]).toEqual(['HTX', 'Coinbase', 'Gate']);
});

it('one not named here is called by its id', () => {
    expect(exchangeTitle('somenewexchange')).toBe('Somenewexchange');
});

it('a search finds it by its id or by its name, as it is written or not', () => {
    expect(['revolut x', 'Revolut', 'revolutx', 'REVOLUT-X'].every((typed) => exchangeMatches('revolutx', typed))).toBe(true);
    expect(['binance.us', 'binance us', 'binanceus'].every((typed) => exchangeMatches('binanceus', typed))).toBe(true);
    expect(exchangeMatches('cryptocom', 'crypto.com')).toBe(true);
    expect(exchangeMatches('kraken', 'revolut')).toBe(false);
});
