// integrations/ccxt/exchangeNames.ts — what an exchange is called, where its id alone ("binanceus") won't do.
import {ccxtName} from "./ccxtNames";

/** As ccxt names them (without loading it), but for a few that call themselves otherwise: Binance.US, BtcTurk,
 *  Coinbase, Coinmate, Coinone, Deepcoin, MEXC, WhiteBIT. Every exchange offered is here or is called by its id with a
 *  capital letter (a test holds it to that). */
const NAMES: Readonly<Record<string, string>> = {
    bigone: 'BigONE', binanceus: 'Binance.US', bingx: 'BingX', bitbank: 'bitbank', bitflyer: 'bitFlyer',
    bitopro: 'BitoPro', bittrade: 'BitTrade', blockchaincom: 'Blockchain.com', blofin: 'BloFin', btcbox: 'BtcBox',
    btcmarkets: 'BTC Markets', btcturk: 'BtcTurk', btse: 'BTSE', bybiteu: 'Bybit EU', bybitid: 'Bybit Indonesia',
    cex: 'CEX.IO', coinbase: 'Coinbase', coinmate: 'Coinmate', coinone: 'Coinone', coinsph: 'Coins.ph',
    coinspot: 'CoinSpot', cryptocom: 'Crypto.com', deepcoin: 'Deepcoin', delta: 'Delta Exchange',
    digifinex: 'DigiFinex', fmfwio: 'FMFW.io', gateeu: 'Gate EU', hashkey: 'HashKey Global', hitbtc: 'HitBTC',
    hollaex: 'HollaEx', htx: 'HTX', independentreserve: 'Independent Reserve', indodax: 'INDODAX',
    krakenfutures: 'Kraken Futures', kucoin: 'KuCoin', kucoinfutures: 'KuCoin Futures', lbank: 'LBank', mexc: 'MEXC',
    myokx: 'MyOKX (EEA)', okx: 'OKX', okxus: 'OKX (US)', p2b: 'p2b', revolutx: 'Revolut X', whitebit: 'WhiteBIT',
    woo: 'WOO X', xt: 'XT',
};

/** An exchange's name, by the name it is saved under. */
export function exchangeTitle(exchange: string): string {
    const id = ccxtName(exchange);
    return Object.prototype.hasOwnProperty.call(NAMES, id) ? NAMES[id] : id.charAt(0).toUpperCase() + id.slice(1);
}

/** Whether what is typed in a search names it: "revolut x", "crypto.com", "binance us" or its id. */
export function exchangeMatches(exchange: string, typed: string): boolean {
    const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const asked = plain(typed);
    return [exchange, exchangeTitle(exchange)].some((s) => plain(s).includes(asked));
}
