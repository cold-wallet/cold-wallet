// proxy/exchanges.ts — the exchanges asked through the proxy, and the addresses each is asked at.
//
// They answer anyone but a page in a browser: nothing in their answer lets one read it. The proxy asks these
// addresses and no others; the app sends through it only what goes to them (see ccxt/exchangeProxy).
//
// Not here, though closed to browsers: one that turns away the proxy's addresses (latoken: AWS in any region), and
// those sent the secret itself, which must not come here (alpaca, bitteam, luno, probit, timex). Binance.US and Bithumb
// turn away some countries, but not the proxy's: their accounts are only for those they serve (KYC), so the proxy
// lets their own users ask from abroad, and nobody else. Gemini lets a page read its answers where it serves: it is
// asked directly.

/** The ccxt this list, and that of the exchanges asked directly (ccxt/exchangeProxy), were checked with: with made-up
 *  keys, each exchange answered that they are wrong. Another ccxt may ask at other addresses, in another way, or
 *  overlook a refusal: ask them all again (through the proxy in AWS: some turn a home address away), then put the new
 *  version and date here. A test fails until then. And run scripts/currencySigns.ts: it shows what they tell money
 *  from coins by now. */
export const CHECKED_WITH = { ccxt: '4.5.92', on: '2026-12-14' };

export const PROXY_HOSTS: Readonly<Record<string, readonly string[]>> = {
    apex: ['omni.apex.exchange'],
    backpack: ['api.backpack.exchange'],
    bequant: ['api.bequant.io'],
    bigone: ['big.one'],
    binanceus: ['api.binance.us'],
    bingx: ['open-api.bingx.com'],
    bitbank: ['api.bitbank.cc'],
    bitbns: ['bitbns.com', 'api.bitbns.com'],
    bitfinex: ['api-pub.bitfinex.com', 'api.bitfinex.com'],
    bitflyer: ['api.bitflyer.com'],
    bitget: ['api.bitget.com'],
    bithumb: ['api.bithumb.com'],
    bitrue: ['www.bitrue.com', 'fapi.bitrue.com'],
    bitso: ['bitso.com'],
    bitstamp: ['www.bitstamp.net'],
    bittrade: ['api-cloud.bittrade.co.jp'],
    bitvavo: ['api.bitvavo.com'],
    btcbox: ['www.btcbox.co.jp'],
    btcmarkets: ['api.btcmarkets.net'],
    btcturk: ['api.btcturk.com'],
    btse: ['api.btse.com'],
    cex: ['trade.cex.io'],
    coinbase: ['api.coinbase.com'],
    coincheck: ['coincheck.com'],
    coinmate: ['coinmate.io'],
    coinone: ['api.coinone.co.kr'],
    coinsph: ['api.pro.coins.ph'],
    coinspot: ['www.coinspot.com.au'],
    cryptocom: ['api.crypto.com'],
    deepcoin: ['api.deepcoin.com'],
    digifinex: ['openapi.digifinex.com'],
    fmfwio: ['api.fmfw.io'],
    foxbit: ['api.foxbit.com.br'],
    gate: ['api.gateio.ws'],
    gateeu: ['api.gateeu.com'],
    hashkey: ['api-glb.hashkey.com'],
    hitbtc: ['api.hitbtc.com'],
    hollaex: ['api.hollaex.com'],
    htx: ['api.huobi.pro', 'api.hbdm.vn'],
    independentreserve: ['api.independentreserve.com'],
    indodax: ['indodax.com'],
    kraken: ['api.kraken.com'],
    krakenfutures: ['futures.kraken.com'],
    kucoin: ['api.kucoin.com', 'api-futures.kucoin.com'],
    kucoinfutures: ['api.kucoin.com', 'api-futures.kucoin.com'],
    lbank: ['api.lbank.info', 'lbkperp.lbank.com'],
    mexc: ['api.mexc.com'],
    myokx: ['eea.okx.com'],
    okxus: ['us.okx.com'],
    p2b: ['api.p2pb2b.com'],
    phemex: ['api.phemex.com'],
    poloniex: ['api.poloniex.com'],
    revolutx: ['revx.revolut.com'],
    tokocrypto: ['www.tokocrypto.com'],
    toobit: ['api.toobit.com'],
    weex: ['api-spot.weex.com', 'api-contract.weex.com'],
    whitebit: ['whitebit.com'],
    xt: ['sapi.xt.com', 'dapi.xt.com', 'fapi.xt.com'],
    zaif: ['api.zaif.jp'],
};

/** Binance: not read through ccxt, so not in the list (see src/core/integrations/binance). Only its account is asked
 *  for here: `api` has all of it but the options, which are at `eapi` (the app doesn't read them yet). Its prices, and its
 *  futures and unified account (fapi, dapi, papi), answer a page themselves. */
export const BINANCE_HOSTS: readonly string[] = ['api.binance.com', 'eapi.binance.com'];

/** Those that ban an address that goes on after "too many requests", as Binance does (see the proxy's handler). */
export const BAN_HOSTS: readonly string[] = [...BINANCE_HOSTS, 'api.binance.us'];

export const ALLOWED_HOSTS: ReadonlySet<string> = new Set([...Object.values(PROXY_HOSTS).flat(), ...BINANCE_HOSTS]);
