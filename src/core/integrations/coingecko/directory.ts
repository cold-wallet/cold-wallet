// integrations/coingecko/directory.ts — the coin directory made from CoinGecko's list: one coin per symbol (see
// coinChoice), the contracts of the coins it leaves out (see tokenIndex), and those coins themselves, so the
// directory can be made again on the device when new market caps come, without downloading the list again.
import CoinGeckoCurrencyResponse from "./CoinGeckoCurrencyResponse";
import {isKeptPlatform} from "./platforms";
import {buildTokenIndex, CoinGeckoTokenIndex} from "./tokenIndex";
import {coinsBySymbol} from "./coinChoice";

/** Market caps in USD, by coin id: of the biggest coins (see apiClient.fetchMarketCaps). */
export type MarketCaps = { [id: string]: number };

/** What of the list the directory needs to be made again, in the list's order: each coin it leaves out, and the
 *  id of each coin it holds whose symbol other coins share (where that order tells which coin a symbol is). */
export type DirectoryRest = (CoinGeckoCurrencyResponse | string)[];

/** The coin directory (one coin per symbol), the contracts of the coins it leaves out, and those coins. */
export interface CoinGeckoDirectory {
    currencies: { [symbol: string]: CoinGeckoCurrencyResponse };
    tokens: CoinGeckoTokenIndex;
    rest: DirectoryRest;
}

// CoinGecko's /coins/list has thousands of symbol collisions (dozens of coins share "ETH",
// "BTC", …) and is NOT ordered by anything useful, so a positional tiebreak picks a random
// impostor (e.g. "the-ticker-is-eth" / "osmosis-allbtc"). Pin the canonical CoinGecko id for
// the symbols that matter; these win over whatever the generic merge picked. Verified against
// the live /coins/list. Anything not listed is the coin of the symbol worth the most (see
// coinChoice), or the first of the list where none of them has a market cap known.
const CANONICAL_IDS: { [symbol: string]: string } = {
    BTC: "bitcoin", ETH: "ethereum", USDT: "tether", BNB: "binancecoin", SOL: "solana",
    USDC: "usd-coin", XRP: "ripple", DOGE: "dogecoin", ADA: "cardano", TRX: "tron",
    AVAX: "avalanche-2", SHIB: "shiba-inu", LINK: "chainlink", DOT: "polkadot", BCH: "bitcoin-cash",
    LTC: "litecoin", NEAR: "near", MATIC: "matic-network", POL: "polygon-ecosystem-token", UNI: "uniswap",
    ICP: "internet-computer", APT: "aptos", XLM: "stellar", ETC: "ethereum-classic", ATOM: "cosmos",
    FIL: "filecoin", HBAR: "hedera-hashgraph", CRO: "crypto-com-chain", ARB: "arbitrum", OP: "optimism",
    VET: "vechain", MKR: "maker", INJ: "injective-protocol", AAVE: "aave", GRT: "the-graph",
    STX: "blockstack", RENDER: "render-token", RNDR: "render-token", IMX: "immutable-x", SUI: "sui",
    SEI: "sei-network", TIA: "celestia", TON: "the-open-network", GRAM: "the-open-network", WBTC: "wrapped-bitcoin", DAI: "dai",
    LDO: "lido-dao", FTM: "fantom", ALGO: "algorand", QNT: "quant-network", FLOW: "flow",
    SAND: "the-sandbox", MANA: "decentraland", AXS: "axie-infinity", XTZ: "tezos", EOS: "eos",
    RUNE: "thorchain", PEPE: "pepe", WIF: "dogwifcoin", BONK: "bonk", FLOKI: "floki",
    JUP: "jupiter-exchange-solana", ENA: "ethena", ONDO: "ondo-finance", KAS: "kaspa", TWT: "trust-wallet-token",
    GALA: "gala", CHZ: "chiliz", SNX: "havven", CRV: "curve-dao-token", FET: "fetch-ai",
    EGLD: "elrond-erd-2", THETA: "theta-token", KAVA: "kava", BUSD: "binance-usd", TUSD: "true-usd",
    FDUSD: "first-digital-usd", USDD: "usdd", WETH: "weth", WSTETH: "wrapped-steth", STETH: "staked-ether",
};

/** A coin as kept: only the platforms whose addresses are read (the EVM chains searched, Tron, TON, Solana;
 *  not Sui/Aptos/… nor testnets), so the saved directory stays small, and copied, so the list isn't changed. */
const trim = (c: CoinGeckoCurrencyResponse): CoinGeckoCurrencyResponse => {
    const platforms: { [p: string]: string } = {};
    if (c.platforms) Object.entries(c.platforms).forEach(([p, addr]) => {
        if (isKeptPlatform(p) && addr) platforms[p] = addr;
    });
    return {id: c.id, symbol: c.symbol, name: c.name, ...(Object.keys(platforms).length ? {platforms} : {})};
};
const symbolOf = (c: CoinGeckoCurrencyResponse) => (typeof c?.symbol === 'string' ? c.symbol.toUpperCase() : '');

/** The directory of CoinGecko's `list`: each symbol's coin the one of `caps` worth the most (see coinChoice: none
 *  known, the first of the list), but for the canonical ones. */
export function makeDirectory(list: CoinGeckoCurrencyResponse[], caps?: MarketCaps | null): CoinGeckoDirectory {
    const byId = new Map<string, CoinGeckoCurrencyResponse>();
    list.forEach((c) => { if (typeof c?.id === 'string') byId.set(c.id, c); });
    // each symbol's coin: the one worth the most (see coinChoice) …
    const currencies = Object.fromEntries(Object.entries(coinsBySymbol(list, new Map(Object.entries(caps ?? {}))))
        .map(([symbol, coin]) => [symbol, trim(coin)]));
    // … then force the canonical coin for well-known symbols, so e.g. ETH is
    // always Ethereum and BTC always Bitcoin regardless of impostor entries.
    Object.entries(CANONICAL_IDS).forEach(([symbol, id]) => {
        const coin = byId.get(id);
        if (coin) currencies[symbol] = trim(coin);
    });
    const held = new Set(Object.values(currencies).map(c => c.id));
    const coinsOf = new Map<string, number>();
    list.forEach((c) => { const s = symbolOf(c); if (s) coinsOf.set(s, (coinsOf.get(s) ?? 0) + 1); });
    const rest: DirectoryRest = [];
    list.forEach((c) => {
        const symbol = symbolOf(c);
        if (!symbol) return;
        if (!held.has(c.id)) rest.push(trim(c));
        else if ((coinsOf.get(symbol) ?? 0) > 1) rest.push(c.id);
    });
    return {currencies, tokens: buildTokenIndex(list.filter(symbolOf), currencies), rest};
}

/** Were `rest` and `currencies` made together? Each id in `rest` names a coin `currencies` holds: a directory and the
 *  coins it leaves out from two different times (the browser kept one of them, not the other) differ in the coin of
 *  some symbol, held in one and an id in the other. */
export function restFits(currencies: { [symbol: string]: CoinGeckoCurrencyResponse }, rest: DirectoryRest): boolean {
    const held = new Set(Object.values(currencies).map(c => c?.id));
    return rest.every((entry) => typeof entry !== 'string' || held.has(entry));
}

/** `directory` made again with `caps`: the same as `makeDirectory` of the list it was made of would give. (Its
 *  list is the coins of `rest`, in their order, then those of the directory that aren't in it: each the only coin
 *  of its symbol, whose place in the list changes nothing.) */
export function remakeDirectory(directory: CoinGeckoDirectory, caps?: MarketCaps | null): CoinGeckoDirectory {
    const held = new Map<string, CoinGeckoCurrencyResponse>();
    Object.values(directory.currencies).forEach((c) => held.set(c.id, c));
    const list: CoinGeckoCurrencyResponse[] = [];
    const listed = new Set<string>();
    directory.rest.forEach((entry) => {
        const coin = typeof entry === 'string' ? held.get(entry) : entry;
        if (coin && !listed.has(coin.id)) {
            list.push(coin);
            listed.add(coin.id);
        }
    });
    held.forEach((coin, id) => { if (!listed.has(id)) list.push(coin); });
    return makeDirectory(list, caps);
}
