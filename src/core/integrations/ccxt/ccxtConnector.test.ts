import {AssetType} from "../../domain/AssetDTO";

// a made-up exchange: the balances it holds, and what it says of its currencies (ccxt's `type`)
const fake = vi.hoisted(() => ({
    balances: {} as Record<string, number>,
    currencies: undefined as Record<string, { type?: string }> | undefined,
}));
vi.mock('ccxt', () => {
    class AuthenticationError extends Error {}
    class fakex {
        currencies = fake.currencies;
        fetchTotalBalance() { return Promise.resolve(fake.balances); }
    }
    return {default: {exchanges: ['fakex'], fakex, AuthenticationError}};
});

import ccxtConnector from "./ccxtConnector";

const types = async () => {
    const r = await ccxtConnector.loadUserData('fakex', 'k', 's', null, null);
    return Object.fromEntries((r.result ?? []).map((a) => [a.currency, a.type]));
};

beforeEach(() => {
    fake.balances = {ALL: 2, EUR: 5, BTC: 1};
    fake.currencies = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("a ccxt exchange balance's type", () => {
    it('is what the exchange says of the currency: a coin with a fiat ticker is a coin', async () => {
        fake.currencies = {ALL: {type: 'crypto'}, EUR: {type: 'fiat'}, BTC: {type: 'crypto'}};
        expect(await types()).toEqual({ALL: AssetType.crypto, EUR: AssetType.fiat, BTC: AssetType.crypto});
    });

    it("goes by the code where the exchange doesn't say", async () => {
        fake.currencies = {ALL: {}, BTC: {type: 'other'}};
        expect(await types()).toEqual({ALL: AssetType.fiat, EUR: AssetType.fiat, BTC: AssetType.crypto});
    });

    it("keeps a coin's decimals for a coin with a fiat ticker, and the fiat's for fiat", async () => {
        fake.balances = {ALL: 0.004, EUR: 5, JPY: 300};
        fake.currencies = {ALL: {type: 'crypto'}, EUR: {type: 'fiat'}, JPY: {type: 'fiat'}};
        const r = await ccxtConnector.loadUserData('fakex', 'k', 's', null, null);
        expect(Object.fromEntries((r.result ?? []).map((a) => [a.currency, a.decimalScale])))
            .toEqual({ALL: 8, EUR: 2, JPY: 0});
    });

    it('goes by the code when the exchange has no currency list', async () => {
        expect(await types()).toEqual({ALL: AssetType.fiat, EUR: AssetType.fiat, BTC: AssetType.crypto});
    });
});
