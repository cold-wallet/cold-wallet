import AssetDTO, {AssetType} from "../../domain/AssetDTO";
import uuidGenerator from "../uuidGenerator";
import UserData, {MetaMaskIntegrationSettingsData, UserSettings} from "../../domain/UserData";
import {AddressBalanceResult, MetaMaskAccount} from "../../integrations/metamask/MetaMaskWallet";
import {initUserDataHolder} from "../../services/storedWallet";
import type {ChainNetwork} from "../../integrations/chains/chainAddresses";
import type {Stock} from "../../integrations/stocks/stocks";
import {ChainBalance, NATIVE} from "../../integrations/chains/readChains";

/** Builds a fresh demo UserDataHolder (random demo assets + demo settings), already in demo mode. */
export function buildDemoUserDataHolder() {
    const userData = new UserData(
        uuidGenerator.generateUUID(),
        createDemoUserSettings(),
        [...createDemoAssets(), ...createDemoStocks()],
    );
    userData.demo = true;
    return initUserDataHolder(userData, true);
}

/** Binance's accounts, named as its holdings are (see BinanceApiService). */
const DEMO_BINANCE_ACCOUNTS = ["SPOT binance", "SPOT binance", "Funding", "Earning Flexible 1.366%", "Margin Cross"];

export function createDemoBinanceAssets() {
    const length = 1 + Math.random() * 5;
    // one balance per coin, as a Binance account has
    const currencies = Array.from(new Set(Array.from({length}, () => getRandomCryptoCurrency())));
    const account = names(DEMO_BINANCE_ACCOUNTS);
    return currencies.map((currency) => {
        return new AssetDTO(
            uuidGenerator.generateUUID(),
            currency,
            getRandomAmount(currency, AssetType.crypto).toString(),
            `${currency} ${account()}`,
            8,
            AssetType.crypto,
            true,
            false,
            false,
            false,
            null,
            false,
        )
    })
}

export function createDemoOkxAssets() {
    const length = 1 + Math.random() * 5;
    // one holding per coin, with the ids real OKX holdings have, so the demo offers the same
    // single-coin refresh
    const currencies = Array.from(new Set(Array.from({length}, () => getRandomCryptoCurrency())));
    return currencies.map((currency) => {
        return new AssetDTO(
            `okx_spot_${currency}`,
            currency,
            getRandomAmount(currency, AssetType.crypto).toString(),
            `${currency} spot OKX`, // as real ones are named, and as its id says (okx_spot_…)
            8,
            AssetType.crypto,
            false,
            false,
            true,
            false,
            null,
            false,
        )
    })
}

export function createDemoMetamaskAssets() {
    const length = 1 + Math.random() * 5;
    const chain = names(DEMO_CHAINS);
    return Array.from({length}, () => {
        const currency = getRandomCryptoCurrency();
        const [chainName, chainId] = chain();
        return Object.assign(new AssetDTO(
            uuidGenerator.generateUUID(),
            currency,
            getRandomAmount(currency, AssetType.crypto).toString(),
            `${currency} ${chainName}`,
            8,
            AssetType.crypto,
            false,
            false,
            false,
            false,
            null,
            true,
        ), {chainId})
    })
}

/** The demo's own address, tracked beside MetaMask's (no one's: a made-up one). */
export const DEMO_ADDRESS = "0xc01dc01dc01dc01dc01dc01dc01dc01dc01dc01d";

/** The coins of a chain of its own (see nativeCoins) an address of the demo holds one of, with that chain's
 *  name as real ones have it. */
const DEMO_NATIVE: [string, string, number][] = [["ETH", "Base", 8453], ["BNB", "BNB Smart Chain", 56], ["AVAX", "Avalanche", 43114]];

/** The tokens of an address, with the ids real ones have (see useMetaMaskLoader): a chain's own coin, and a few
 *  tokens. */
export function createDemoAddressAssets(address: string) {
    const chain = names(DEMO_CHAINS);
    const [native, nativeChain, nativeId] = pick(DEMO_NATIVE);
    const currencies = Array.from(new Set(Array.from({length: 1 + Math.random() * 3}, () => getRandomCryptoCurrency())))
        .filter(c => c !== native);
    const tokens = currencies.map((currency): [string, string, number] => [currency, ...chain()]);
    return [[native, nativeChain, nativeId] as [string, string, number], ...tokens].map(([currency, chainName, chainId]) => {
        const name = `${currency} ${chainName}`;
        const asset = new AssetDTO(`metamask ${name} ${address}`, currency, getRandomAmount(currency, AssetType.crypto).toString(),
            name, 8, AssetType.crypto);
        asset.address = address;
        asset.chainId = chainId;
        return asset;
    });
}

/** The demo's Tron, TON, Bitcoin, Litecoin and Solana addresses (valid ones, of nobody: see chainAddresses; the
 *  Bitcoin and Litecoin ones of a hash of zeros, the Solana one a hash of zeros itself). */
export const DEMO_TRON_ADDRESS = "TTV2NzGd96Wkh1v1tBKZK7UdFoBvhRMwwY";
export const DEMO_TON_ADDRESS = "UQDAHcAdwB3AHcAdwB3AHcAdwB3AHcAdwB3AHcAdwB3AHTM3";
export const DEMO_BITCOIN_ADDRESS = "1111111111111111111114oLvT2";
export const DEMO_LITECOIN_ADDRESS = "LKDxGDJq5fF4FohAB8zJH24mDDNHDNtqsE";
export const DEMO_SOLANA_ADDRESS = "7tkzFg8RHBmMw1ncRJZCCZAizgq4rwCftTKYLce8RU8t";

/** What an address of the demo holds: its network's own coin, and a token or two where it has tokens, as read
 *  (see useChainAddressLoader). */
export function createDemoChainBalances(network: ChainNetwork, address: string): ChainBalance[] {
    if (network === 'bitcoin' || network === 'litecoin') {
        const symbol = NATIVE[network].symbol;
        const formatted = (getRandomAmount(symbol, AssetType.crypto) / (network === 'bitcoin' ? 10 : 1)).toFixed(8);
        return [{network, address, symbol, decimals: 8, value: BigInt(formatted.replace('.', '')).toString(), formatted}];
    }
    const tokens = network === 'tron' ? ["USDT", "JST"] : network === 'solana' ? ["USDC", "JUP"] : ["USDT", "NOT"];
    const symbols = [NATIVE[network].symbol, ...tokens.slice(0, 1 + Math.floor(Math.random() * tokens.length))];
    return symbols.map((symbol, i) => {
        const formatted = getRandomAmount(symbol, AssetType.crypto).toFixed(6);
        return {network, address, symbol, decimals: 6, value: formatted.replace('.', ''), formatted,
            ...(i ? {token: symbol} : {})};
    });
}

export function createDemoMonobankAssets() {
    const length = 1 + Math.random() * 5;
    const jar = names(DEMO_JARS);
    return Array.from({length}, () => {
        const currency = getRandomFiatCurrency();
        return new AssetDTO(
            uuidGenerator.generateUUID(),
            currency,
            getRandomAmount(currency, AssetType.fiat).toString(),
            `${currency} ${jar()}`,
            8,
            AssetType.fiat,
            false,
            true,
            false,
            false,
            null,
            false,
        )
    })
}

/** The demo's own holdings ("Cash / Manual"): typed in by hand, so none belongs to an integration
 *  (those come from the integrations' own samples, and go when one is switched off). */
export function createDemoAssets() {
    const label = names(DEMO_MANUAL);
    function createDemoAsset() {
        const {currency, type} = getRandomCurrency();
        return new AssetDTO(
            uuidGenerator.generateUUID(),
            currency,
            getRandomAmount(currency, type).toString(),
            `${currency} ${label()}`,
            8,
            type,
        )
    }

    const length = 1 + Math.random() * 5;
    return Array.from({length}, createDemoAsset);
}

/** The papers a demo holds some of, with CoinGecko's ids (see stocks): widely traded ones, whose prices can be counted on. */
export const DEMO_STOCKS: Stock[] = [
    {id: "apple", ticker: "AAPL", name: "Apple", type: "stock"},
    {id: "nvidia", ticker: "NVDA", name: "Nvidia", type: "stock"},
    {id: "tesla", ticker: "TSLA", name: "Tesla", type: "stock"},
    {id: "microsoft", ticker: "MSFT", name: "Microsoft", type: "stock"},
    {id: "amazon", ticker: "AMZN", name: "Amazon", type: "stock"},
    {id: "spdr-s-p-500-etf-trust", ticker: "SPY", name: "SPDR S&P 500 ETF Trust", type: "etf"},
    {id: "invesco-qqq-etf", ticker: "QQQ", name: "Invesco QQQ ETF", type: "etf"},
];

/** The demo's stocks and funds: typed in by hand, as real ones are (see EditDialog). */
export function createDemoStocks() {
    const stock = names(DEMO_STOCKS);
    return Array.from({length: 2 + Math.min(2, Math.floor(Math.random() * 3))}, () => {
        const {id, ticker, name, type} = stock();
        const amount = 1 + Math.min(19, Math.floor(Math.random() * 20));
        const asset = new AssetDTO(uuidGenerator.generateUUID(), ticker, amount.toString(), name, 8, AssetType.stock);
        asset.stock = {id, type: type === "etf" ? "etf" : "stock"};
        return asset;
    });
}

// Names as the real sources give them (the currency first, then what tells the holding apart), so
// the list reads as it will with a real wallet: the row shows the part after the currency.
/** The networks the demo's tokens are on, with their names as real ones have them (viem's), and chain ids. */
const DEMO_CHAINS: [string, number][] = [["Ethereum", 1], ["Base", 8453], ["Arbitrum One", 42161], ["OP Mainnet", 10], ["Polygon", 137]];
const DEMO_JARS = ["Black card", "White card", "Savings jar", "Travel jar", "Deposit"];
const DEMO_MANUAL = ["Cash", "Savings", "Ledger", "Emergency fund", "Cold storage"];

/** What is in `list` in a random order, one per call: no two holdings of a group share a name (a
 *  group has at most as many holdings as a list has names; past that, they repeat). */
function names<T>(list: T[]): () => T {
    const order = [...list];
    for (let i = order.length - 1; i > 0; i--) { // Fisher–Yates: every order as likely
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    let i = 0;
    return () => order[i++ % order.length];
}

function getRandomBoolean() {
    return Math.random() < 0.5;
}

function getRandomCurrency() {
    const type = getRandomBoolean() ? AssetType.crypto : AssetType.fiat;
    return {
        currency: type === AssetType.crypto ? getRandomCryptoCurrency() : getRandomFiatCurrency(),
        type: type,
    };
}

/** Any one of `list`, each as likely as the others. */
function pick<T>(list: T[]): T {
    return list[Math.min(list.length - 1, Math.floor(Math.random() * list.length))];
}

/** the coins a demo holds: each with a price at the exchanges. (One that only CoinGecko prices, as DAI, would have none
 *  when the demo opens: CoinGecko answers later, and turns many requests away.) */
export const DEMO_COINS = ["BTC", "ETH", "SOL", "USDT", "USDC", "DOT", "LTC", "BNB", "XRP", "XLM", "ADA"];
/** the fiat currencies a demo holds */
export const DEMO_FIAT = ["UAH", "USD", "EUR", "GBP", "TRY", "PLN"];

function getRandomCryptoCurrency(): string {
    return pick(DEMO_COINS);
}

function getRandomFiatCurrency(): string {
    return pick(DEMO_FIAT);
}

function getRandomAmount(currency: string, type: AssetType = AssetType.crypto): number {
    const amount = Math.random() * (currency === "BTC" ? Math.random()// * Math.random() * 10
            : currency === "ETH" || currency === "BNB" ? 10
                : (type === AssetType.fiat ? 10000 : currency.startsWith("USD") ? 1000 : 100)
    );
    // Fiat currencies can't have more than 2 decimal places. Never zero: a holding has an amount.
    return type === AssetType.fiat ? Math.max(0.01, Number(amount.toFixed(2))) : Math.max(1e-8, amount);
}

export function createDemoUserSettings() {
    const settings = new UserSettings(
        true,
        null,
        true,
        null,
        null,
        true,
        null,
        null,
        null,
        null,
        {},
        {
            enabled: true,
            accounts: {
                "0xdemo0123456789": {
                    "ETH": {
                        0: {
                            chainId: 0,
                            address: '0xdemo0123456789',
                            decimals: 8,
                            formatted: "1.001",
                            symbol: "ETH",
                            value: "1.001",
                        } as AddressBalanceResult
                    }
                }
            } as MetaMaskAccount,
        } as MetaMaskIntegrationSettingsData
    );
    settings.addresses = [{network: 'evm', address: DEMO_ADDRESS, name: 'Savings wallet', addedAt: 0},
        {network: 'tron', address: DEMO_TRON_ADDRESS, name: 'Tron wallet', addedAt: 0},
        {network: 'ton', address: DEMO_TON_ADDRESS, name: 'Telegram wallet', addedAt: 0},
        {network: 'bitcoin', address: DEMO_BITCOIN_ADDRESS, name: 'Bitcoin cold storage', addedAt: 0},
        {network: 'litecoin', address: DEMO_LITECOIN_ADDRESS, name: 'Litecoin wallet', addedAt: 0},
        {network: 'solana', address: DEMO_SOLANA_ADDRESS, name: 'Solana wallet', addedAt: 0}];
    return settings;
}

