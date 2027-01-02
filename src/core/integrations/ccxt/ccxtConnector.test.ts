import {AssetType} from "../../domain/AssetDTO";
import { expectLogs } from '../../../testLogs';

expectLogs(/^could not load (the currencies of )?(fakex|gate|gemini): /, /^could not read the .+ account of (gateio|gemini): /);

// a made-up exchange: the balances it holds, and what it says of its currencies (ccxt's `type`)
const fake = vi.hoisted(() => ({
    balances: {} as Record<string, number>,
    fails: null as string | null,
    needsPass: false,
    needsLogin: false,
    askedForBalances: 0,
    currencies: undefined as Record<string, { type?: string, networks?: object }> | undefined,
}));
vi.mock('ccxt', () => {
    class AuthenticationError extends Error {}
    class NetworkError extends Error {}
    class RequestTimeout extends NetworkError {}
    class InvalidNonce extends NetworkError {}
    class fakex {
        last_request_headers: Record<string, string> = {};
        password?: string;
        apiKey?: string;
        constructor(keys: object) { Object.assign(this, keys); this.last_request_headers = {'X-KEY': String(this.apiKey), 'X-PASS': String(this.password)}; }
        checkRequiredCredentials() { return !fake.needsLogin && (!fake.needsPass || !!this.password); }
        currencies = fake.currencies;
        last_request_url = 'https://api.fakex.test/v1/balance?key=k';
        requiredCredentials = {apiKey: true, secret: true, login: fake.needsLogin, password: true};
        fetchTotalBalance() {
            if (fake.fails) return Promise.reject(fake.fails === 'keys' ? new AuthenticationError() : fake.fails === 'network' ? new NetworkError() : fake.fails === 'timeout' ? new RequestTimeout() : fake.fails === 'clock' ? new InvalidNonce() : new Error(fake.fails));
            // (as ccxt's own: what is public is asked for first, then nothing is signed without all it needs)
            if (!this.checkRequiredCredentials()) return Promise.reject(new AuthenticationError());
            fake.askedForBalances++;
            return Promise.resolve(fake.balances);
        }
    }
    return {default: {exchanges: ['fakex', 'gate', 'gemini'], fakex, gate: fakex, gemini: fakex, AuthenticationError, NetworkError, InvalidNonce}};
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
        expect(await types()).toEqual({ALL: AssetType.crypto, EUR: AssetType.fiat, BTC: AssetType.crypto});
    });

    it('is money for dollars, euros and pounds, whatever ccxt says; a fiat code no exchange holds is a coin', async () => {
        fake.balances = {USD: 1, EUR: 1, GBP: 1, TRY: 1, MNT: 1, RON: 1};
        fake.currencies = {USD: {type: 'crypto'}, EUR: {type: 'crypto'}, GBP: {type: 'crypto'}};
        const {fiat, crypto} = AssetType;
        expect(await types()).toEqual({USD: fiat, EUR: fiat, GBP: fiat, TRY: fiat, MNT: crypto, RON: crypto});
    });

    it('is money for one ccxt has as a coin that is on no network; a coin with such a ticker is on one', async () => {
        fake.balances = {JPY: 1, SGD: 1, CAD: 1, INR: 1, MNT: 1};
        fake.currencies = {
            JPY: {type: 'crypto', networks: {}}, SGD: {type: 'crypto'}, CAD: {type: 'crypto', networks: {ERC20: {}}},
            INR: {type: 'crypto', networks: {BEP20: {}}}, MNT: {type: 'crypto', networks: {}},
        };
        const {fiat, crypto} = AssetType;
        expect(await types()).toEqual({JPY: fiat, SGD: fiat, CAD: crypto, INR: crypto, MNT: crypto});
    });

    it("keeps a coin's decimals for a coin with a fiat ticker, and the fiat's for fiat", async () => {
        fake.balances = {ALL: 0.004, EUR: 5, JPY: 300};
        fake.currencies = {ALL: {type: 'crypto'}, EUR: {type: 'fiat'}, JPY: {type: 'fiat'}};
        const r = await ccxtConnector.loadUserData('fakex', 'k', 's', null, null);
        expect(Object.fromEntries((r.result ?? []).map((a) => [a.currency, a.decimalScale])))
            .toEqual({ALL: 8, EUR: 2, JPY: 0});
    });

    it('goes by the code when the exchange has no currency list', async () => {
        expect(await types()).toEqual({ALL: AssetType.crypto, EUR: AssetType.fiat, BTC: AssetType.crypto});
    });
});

describe('what an exchange is asked with', () => {
    it('is what its API needs; null for one that is not known', async () => {
        expect(await ccxtConnector.getRequiredCredentials('fakex')).toEqual(['apiKey', 'secret', 'password']);
        expect(await ccxtConnector.getRequiredCredentials('AuthenticationError')).toBeNull();
    });

    it('tells keys turned down, no answer, a wrong clock and anything else apart', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const code = async (fails: string) => {
            fake.fails = fails;
            return (await ccxtConnector.loadUserData('fakex', 'k', 's', null, null)).code;
        };
        try {
            expect([await code('keys'), await code('network'), await code('clock'), await code('other')]).toEqual([401, 503, -2, undefined]);
        } finally {
            fake.fails = null;
        }
    });

    it('being connected, one that is there but closed to browsers is told from one that gives no answer', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const server = vi.fn();
        vi.stubGlobal('fetch', server);
        const code = async (fails: string, connecting = true) => {
            fake.fails = fails;
            return (await ccxtConnector.loadUserData('fakex', 'k', 's', null, null, connecting)).code;
        };
        try {
            server.mockResolvedValue(new Response());
            expect(await code('network')).toBe(-1);
            // (the key may be in the address: it is asked without it)
            expect(server.mock.calls.map(([url, how]) => [url, how.mode])).toEqual([['https://api.fakex.test/', 'no-cors']]);
            expect([await code('timeout'), await code('keys'), await code('network', false)]).toEqual([503, 401, 503]);
            expect(server).toHaveBeenCalledTimes(1);
            server.mockRejectedValue(new TypeError('Failed to fetch'));
            expect(await code('network')).toBe(503);
        } finally {
            fake.fails = null;
            vi.unstubAllGlobals();
        }
    });

    it('one that answers only in the countries it serves is looked into each time, though it answered before', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const server = vi.fn().mockResolvedValue(new Response());
        vi.stubGlobal('fetch', server);
        const code = async (name: string) => {
            fake.fails = 'network';
            return (await ccxtConnector.loadUserData(name, 'account-k', 's', null, null, false)).code;
        };
        try {
            expect([await code('gemini'), await code('fakex')]).toEqual([-1, 503]);
            expect(server).toHaveBeenCalledTimes(1);
            server.mockRejectedValue(new TypeError('Failed to fetch'));
            expect(await code('gemini')).toBe(503);
        } finally {
            fake.fails = null;
            vi.unstubAllGlobals();
        }
    });

    it("Gemini's key that isn't an account's is said so, and nothing is asked", async () => {
        const asked = fake.askedForBalances;
        const {code} = await ccxtConnector.loadUserData('gemini', 'master-k', 's', null, null, true);
        expect([code, fake.askedForBalances]).toEqual([-12, asked]);
        expect((await ccxtConnector.loadUserData('gemini', 'account-k', 's', 'p', null, true)).success).toBe(true);
    });

    it('says so where what is saved is not enough, or no request can carry it', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const server = vi.fn().mockResolvedValue(new Response());
        vi.stubGlobal('fetch', server);
        const code = async (key: string, pass: string | null) =>
            (await ccxtConnector.loadUserData('fakex', key, 's', pass, null, true)).code;
        fake.needsPass = true;
        fake.askedForBalances = 0;
        try {
            expect(await code('k', null)).toBe(-4);
            fake.needsLogin = true;
            expect(await code('k', 'p')).toBe(-5); // (there is no field for it)
            fake.fails = 'network';
            expect(await code('k', 'p')).toBe(-5); // (whatever it answers)
            fake.fails = null;
            fake.needsLogin = false;
            expect(fake.askedForBalances).toBe(0);
            expect(await code('k', 'пароль')).toBe(200); // (one that only signs with it)
            fake.fails = 'network';
            expect([await code('k', 'пароль'), await code('••••', 'p')]).toEqual([-3, -3]);
            expect(server).not.toHaveBeenCalled();
            expect(await code('k', 'p')).toBe(-1);
            // closed to browsers: what is missing would be no help
            expect(await code('k', null)).toBe(-1);
            fake.fails = 'keys';
            expect([await code('k', null), await code('k', 'p')]).toEqual([-4, 401]);
        } finally {
            fake.fails = null;
            fake.needsPass = fake.needsLogin = false;
            vi.unstubAllGlobals();
        }
    });

    it('is asked for by its present name where it is saved under one ccxt dropped', async () => {
        const r = await ccxtConnector.loadUserData('gateio', 'k', 's', 'p', null);
        expect(r.result?.map((a) => a.id)).toContain('gateio_BTC SPOT'); // (its holdings stay the same ones)
        expect(await ccxtConnector.getRequiredCredentials('gateio')).toEqual(['apiKey', 'secret', 'password']);
        expect(await ccxtConnector.getRequiredCredentials('gone')).toBeNull();
    });
});

describe('what is said in the console', () => {
    const spied = () => (['log', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));

    it('is nothing when the balances loaded: they would stay there after the wallet is locked', async () => {
        const said = spied();
        fake.balances = {BTC: 1};
        expect((await ccxtConnector.loadUserData('fakex', 'k', 's', null, null)).success).toBe(true);
        said.forEach((level) => expect(level).not.toHaveBeenCalled());
    });

    it('is the kind of error when they did not, not the request: some exchanges take the key in its address', async () => {
        const said = spied();
        fake.fails = 'fakex GET https://api.fakex.test/v1/balance?AccessKeyId=MYKEY&Signature=MYSIGN 500 busy';
        try {
            const answer = await ccxtConnector.loadUserData('fakex', 'MYKEY', 's', null, null);
            expect(answer.error).toBe('fakex GET https://api.fakex.test/v1/balance 500 busy');
            const all = said.flatMap((level) => level.mock.calls).flat();
            expect(all).toEqual(['could not load fakex:', 'Error']);
        } finally {
            fake.fails = null;
        }
    });
});
