export enum AssetType {
    crypto,
    fiat,
}

export const crypto = AssetType.crypto
export const fiat = AssetType.fiat

export default class AssetDTO {
    normalizedName

    /** For a balance read from an address's tokens (see useMetaMaskLoader): the address, in lower case. Not
     *  counted under MetaMask (isMetaMaskAsset false), it is a source of its own, called `addressName`. */
    address?: string;
    addressName?: string;
    /** For a balance read from an address's tokens: the EVM network it is on (its chain id). */
    chainId?: number;
    /** For a typed-in balance: the group it is listed in instead of Cash / Manual. A source's key ('binance',
     *  'ccxt:kraken', 'metamask', 'address:0x…'), or 'own:' and a name for a group of the user's own. There is
     *  no list of groups: one of the user's own is there while a balance is in it. (A source switched off,
     *  its balances are in Cash / Manual until it is on again, see assetSource.) */
    group?: string;

    constructor(
        public id: string,
        public currency: string,
        public amount: string,
        public name: string,
        public decimalScale: number,
        public type: AssetType,
        public isBinanceAsset: boolean = false,
        public isMonobankAsset: boolean = false,
        public isOkxAsset: boolean = false,
        public isCcxtAsset: boolean = false,
        public ccxtExchangeName: string | null = null,
        public isMetaMaskAsset: boolean = false,
    ) {
        // decimalScale 0 is valid (JPY, KRW and other currencies without minor units). What is
        // owed to a bank (a card spent into its credit line) or an exchange (a loan) is an amount below zero. What
        // is typed in, or held at an address, is never below it, and nothing is zero.
        const mayOwe = isBinanceAsset || isMonobankAsset || isOkxAsset || isCcxtAsset;
        if (!id || !currency || !amount || !name || typeof decimalScale !== 'number' || decimalScale < 0
            || ((+amount) <= 0 && !(mayOwe && (+amount) < 0))) {
            throw new Error(`invalid asset parameters: ${id}, ${currency}, ${amount}, ${name}, ${decimalScale}`)
        }
        this.id = id;
        this.currency = currency;
        this.amount = amount;
        this.name = name;
        this.decimalScale = decimalScale;
        this.type = type;
        this.normalizedName = ((this.name.toUpperCase().indexOf(this.currency.toUpperCase()) !== 0)
            ? `${this.currency} ` : "") + name;
        this.isBinanceAsset = isBinanceAsset;
        this.isMonobankAsset = isMonobankAsset;
        this.isOkxAsset = isOkxAsset;
        this.isCcxtAsset = isCcxtAsset;
        this.ccxtExchangeName = ccxtExchangeName;
        this.isMetaMaskAsset = isMetaMaskAsset;
    }
}

/** A balance read from an address's tokens: under MetaMask, or an address's own. */
export const isAddressAsset = (a: AssetDTO): boolean => a.isMetaMaskAsset || !!a.address;
